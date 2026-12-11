import { doc, increment, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  AutomationRule,
  AutomationTrigger,
  BusinessEntity,
  Lead,
  PIPELINE_STAGES,
  classifyLeadSource,
  formatAed,
  normalizeLeadStage,
} from '../types/crm';
import { db, getAuthBearerHeader } from './firebase';

function renderTemplate(
  template: string | undefined,
  lead: Lead,
  entityName: string,
  stageLabel: string
): string {
  const base =
    template?.trim() ||
    'Rule executed for {{contactName}} ({{companyName}}) on {{website}} · Stage: {{stage}}.';
  return base
    .replace(/\{\{contactName\}\}/g, lead.contactName || 'Client')
    .replace(/\{\{companyName\}\}/g, lead.companyName || 'Lead')
    .replace(/\{\{website\}\}/g, entityName || lead.entityName)
    .replace(/\{\{stage\}\}/g, stageLabel)
    .replace(/\{\{dealValueAed\}\}/g, formatAed(lead.dealValueAed))
    .replace(/\{\{serviceType\}\}/g, lead.serviceType || 'Company Formation')
    .replace(/\{\{assignee\}\}/g, lead.assignedToName || 'Advisor');
}

export async function runMatchingAutomations(params: {
  trigger: AutomationTrigger;
  lead: Lead;
  automations: AutomationRule[];
  entities: BusinessEntity[];
  actorUid: string;
  onNotify: (n: {
    title: string;
    message: string;
    type: 'automation' | 'lead' | 'sync';
    entityId: string;
  }) => void;
  forceRuleId?: string;
}): Promise<number> {
  const { trigger, lead, automations, entities, actorUid, onNotify, forceRuleId } = params;
  const normStage = normalizeLeadStage(lead.stage);
  const leadSource = classifyLeadSource(lead.sourceChannel);
  const entityObj = entities.find((e) => e.id === lead.entityId);
  const entityName = entityObj?.name || lead.entityName;
  const stageLabel = PIPELINE_STAGES.find((s) => s.id === normStage)?.label || normStage;

  const matching = automations.filter((rule) => {
    if (forceRuleId) return rule.id === forceRuleId;
    if (!rule.enabled) return false;
    if (rule.entityId !== 'all' && rule.entityId !== lead.entityId) return false;

    const triggerMatches =
      rule.trigger === trigger ||
      (trigger === 'stage_changed' && normStage === 'license_issued' && rule.trigger === 'deal_won');
    if (!triggerMatches) return false;

    if (rule.targetStage && rule.targetStage !== 'all' && rule.targetStage !== normStage) {
      return false;
    }

    if (rule.sourceFilter && rule.sourceFilter !== 'all' && rule.sourceFilter !== leadSource) {
      return false;
    }

    return true;
  });

  if (matching.length === 0) return 0;

  let executed = 0;
  const nowLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');

  for (const rule of matching) {
    try {
      const renderedMessage = renderTemplate(rule.templateText, lead, entityName, stageLabel);

      if (rule.action === 'assign_advisor' && rule.targetAssigneeName) {
        const nextUid = rule.targetAssigneeUid || lead.assignedToUid;
        await updateDoc(doc(db, 'leads', lead.id), {
          assignedToUid: nextUid,
          assignedToName: rule.targetAssigneeName.slice(0, 120),
          updatedAt: serverTimestamp(),
        });
        onNotify({
          title: `Auto-Assigned (${rule.name})`,
          message: `${lead.companyName} -> ${rule.targetAssigneeName}`,
          type: 'automation',
          entityId: lead.entityId,
        });
      } else if (rule.action === 'send_followup') {
        const delayMs = Math.max(0, Number(rule.delayHours) || 0) * 3600000;
        const dueDate = new Date(Date.now() + delayMs);
        const dueDateIso = dueDate.toISOString().slice(0, 10);
        const dueDateTime = dueDate.toISOString().slice(0, 16).replace('T', ' ');

        await updateDoc(doc(db, 'leads', lead.id), {
          nextFollowUpAt: dueDateIso,
          updatedAt: serverTimestamp(),
        });

        const fuId = `fu_auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const fuChannel =
          rule.channel === 'whatsapp' || rule.channel === 'email' ? rule.channel : 'call';
        await setDoc(doc(db, 'followups', fuId), {
          id: fuId,
          leadId: lead.id,
          companyName: lead.companyName.slice(0, 140),
          entityId: lead.entityId,
          channel: fuChannel,
          subject: renderedMessage.slice(0, 200),
          dueAt: dueDateTime,
          status: 'scheduled',
          automated: true,
          assignedToUid: lead.assignedToUid || actorUid,
          assignedToName: (lead.assignedToName || 'Advisor').slice(0, 120),
          memberUids: Array.from(new Set([...(lead.memberUids || []), actorUid])),
          ownerId: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        onNotify({
          title: `Follow-up Scheduled (${rule.name})`,
          message: `${lead.companyName} · Due ${dueDateIso} (${fuChannel.toUpperCase()})`,
          type: 'automation',
          entityId: lead.entityId,
        });
      } else if (rule.action === 'sync_accounting') {
        try {
          const headers = await getAuthBearerHeader();
          await fetch('/api/sync/accounting', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({
              provider: 'xero',
              entityScope: lead.entityId,
              leads: [{ dealValueAed: lead.dealValueAed }],
            }),
          });
        } catch {
          // Non-blocking external sync
        }
        onNotify({
          title: `Accounting Sync (${rule.name})`,
          message: `${lead.companyName} (${formatAed(lead.dealValueAed)}) synced to ledger.`,
          type: 'sync',
          entityId: lead.entityId,
        });
      } else if (rule.action === 'provision_drive') {
        try {
          const headers = await getAuthBearerHeader();
          await fetch('/api/sync/storage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({
              provider: 'google_drive',
              entityScope: lead.entityId,
              documentCount: 1,
            }),
          });
        } catch {
          // Non-blocking storage sync
        }
        onNotify({
          title: `Vault Provisioned (${rule.name})`,
          message: `Client folder initialized for ${lead.companyName} (${entityName}).`,
          type: 'automation',
          entityId: lead.entityId,
        });
      } else {
        onNotify({
          title: rule.name,
          message: renderedMessage.slice(0, 380),
          type: 'automation',
          entityId: lead.entityId,
        });
      }

      await updateDoc(doc(db, 'automations', rule.id), {
        executionCount: increment(1),
        lastRunAt: nowLabel,
        updatedAt: serverTimestamp(),
      });
      executed += 1;
    } catch (err) {
      console.error('Automation execution warning:', err);
    }
  }

  return executed;
}
