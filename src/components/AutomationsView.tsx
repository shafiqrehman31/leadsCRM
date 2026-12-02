import React, { useMemo, useState } from 'react';
import {
  Check,
  Edit2,
  Play,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { runMatchingAutomations } from '../lib/automationEngine';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AutomationAction,
  AutomationChannel,
  AutomationRule,
  AutomationTrigger,
  BusinessEntity,
  FIELD_LIMITS,
  Lead,
  PIPELINE_STAGES,
  TeamDirectoryMember,
} from '../types/crm';

interface AutomationsViewProps {
  entities: BusinessEntity[];
  automations: AutomationRule[];
  leads: Lead[];
  teamMembers: TeamDirectoryMember[];
  selectedEntityId: string;
  userUid: string;
  canManageAutomations: boolean;
  onNotify: (params: {
    title: string;
    message: string;
    type: 'automation' | 'lead' | 'sync';
    entityId: string;
  }) => void;
}

const TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  lead_created: 'When New Lead Arrives',
  stage_changed: 'When Pipeline Stage Changes',
  deal_won: 'When Lead Closed',
  followup_overdue: 'When Follow-Up Is Overdue',
  doc_expiring: 'When KYC / Document Expires',
};

const ACTION_LABELS: Record<AutomationAction, string> = {
  push_alert: 'Send Push & In-App Alert',
  send_followup: 'Schedule Follow-Up Task & Date',
  assign_advisor: 'Auto-Assign Lead Advisor',
  sync_accounting: 'Sync Deal to Accounting Ledger',
  provision_drive: 'Provision Client Drive Vault',
};

const CHANNEL_LABELS: Record<AutomationChannel, string> = {
  push: 'In-App & Push',
  whatsapp: 'WhatsApp',
  email: 'Email',
  webhook: 'Webhook / Ledger',
};

export const AutomationsView: React.FC<AutomationsViewProps> = ({
  entities,
  automations,
  leads,
  teamMembers,
  selectedEntityId,
  userUid,
  canManageAutomations,
  onNotify,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AutomationRule | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingRuleId, setTestingRuleId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Rule form fields
  const [name, setName] = useState('');
  const [entityId, setEntityId] = useState<string>('all');
  const [trigger, setTrigger] = useState<AutomationTrigger>('lead_created');
  const [targetStage, setTargetStage] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'google_ads' | 'organic'>('all');
  const [action, setAction] = useState<AutomationAction>('push_alert');
  const [channel, setChannel] = useState<AutomationChannel>('push');
  const [delayHours, setDelayHours] = useState('0');
  const [targetAssigneeName, setTargetAssigneeName] = useState('');
  const [templateText, setTemplateText] = useState(
    'New {{website}} inquiry from {{contactName}} ({{companyName}}) — {{dealValueAed}}.'
  );

  const visibleRules = useMemo(() => {
    return automations.filter(
      (r) => selectedEntityId === 'all' || r.entityId === 'all' || r.entityId === selectedEntityId
    );
  }, [automations, selectedEntityId]);

  const openCreateModal = () => {
    setEditingRule(null);
    setName('');
    setEntityId(selectedEntityId !== 'all' ? selectedEntityId : 'all');
    setTrigger('lead_created');
    setTargetStage('all');
    setSourceFilter('all');
    setAction('push_alert');
    setChannel('push');
    setDelayHours('0');
    setTargetAssigneeName(teamMembers[0]?.displayName || '');
    setTemplateText('New {{website}} inquiry from {{contactName}} ({{companyName}}) — {{dealValueAed}}.');
    setModalOpen(true);
  };

  const openEditModal = (rule: AutomationRule) => {
    setEditingRule(rule);
    setName(rule.name);
    setEntityId(rule.entityId);
    setTrigger(rule.trigger);
    setTargetStage(rule.targetStage || 'all');
    setSourceFilter(rule.sourceFilter || 'all');
    setAction(rule.action);
    setChannel(rule.channel);
    setDelayHours(String(rule.delayHours ?? 0));
    setTargetAssigneeName(rule.targetAssigneeName || teamMembers[0]?.displayName || '');
    setTemplateText(rule.templateText || '');
    setModalOpen(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAutomations) return;
    setSaving(true);
    setFeedback(null);

    const matchedAdvisor = teamMembers.find((m) => m.displayName === targetAssigneeName);
    const entityObj = entities.find((ent) => ent.id === entityId);
    const memberUids = Array.from(
      new Set([
        userUid,
        ...(entityObj?.memberUids || entities.flatMap((ent) => ent.memberUids || [])),
      ])
    ).slice(0, 30);
    const memberEmails = Array.from(
      new Set(entityObj?.memberEmails || entities.flatMap((ent) => ent.memberEmails || []))
    ).slice(0, 30);

    const payload = {
      name: name.trim().slice(0, FIELD_LIMITS.ruleNameMax),
      entityId: entityId || 'all',
      trigger,
      action,
      channel,
      delayHours: Math.min(720, Math.max(0, Number(delayHours) || 0)),
      templateText: templateText.trim().slice(0, FIELD_LIMITS.templateMax),
      targetStage: trigger === 'stage_changed' ? targetStage : 'all',
      sourceFilter,
      ...(action === 'assign_advisor' && targetAssigneeName
        ? {
            targetAssigneeName: targetAssigneeName.slice(0, 120),
            targetAssigneeUid: (matchedAdvisor?.id || userUid).slice(0, 128),
          }
        : {}),
      enabled: editingRule ? editingRule.enabled : true,
      executionCount: editingRule ? editingRule.executionCount : 0,
      lastRunAt: editingRule?.lastRunAt || 'Never',
      memberUids,
      memberEmails,
    };

    try {
      if (editingRule) {
        await updateDoc(doc(db, 'automations', editingRule.id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        setFeedback(`Updated automation rule "${payload.name}".`);
      } else {
        const ruleId = `auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'automations', ruleId), {
          id: ruleId,
          ...payload,
          ownerId: userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFeedback(`Created custom automation rule "${payload.name}".`);
      }
      setModalOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'automations');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: AutomationRule) => {
    if (!canManageAutomations) return;
    try {
      await updateDoc(doc(db, 'automations', rule.id), {
        enabled: !rule.enabled,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `automations/${rule.id}`);
    }
  };

  const handleDeleteRule = async (rule: AutomationRule) => {
    if (!canManageAutomations) return;
    try {
      await deleteDoc(doc(db, 'automations', rule.id));
      setFeedback(`Deleted rule "${rule.name}".`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `automations/${rule.id}`);
    }
  };

  const handleTestRule = async (rule: AutomationRule) => {
    if (!canManageAutomations) return;
    const sampleLead =
      leads.find((l) => rule.entityId === 'all' || l.entityId === rule.entityId) || leads[0];
    if (!sampleLead) {
      setFeedback('Add at least one lead in the pipeline first to test-run this automation.');
      return;
    }
    setTestingRuleId(rule.id);
    try {
      await runMatchingAutomations({
        trigger: rule.trigger,
        lead: sampleLead,
        automations,
        entities,
        actorUid: userUid,
        onNotify,
        forceRuleId: rule.id,
      });
      setFeedback(`Test run completed for "${rule.name}" using ${sampleLead.companyName}.`);
    } finally {
      setTestingRuleId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Custom Automation Rules ({visibleRules.filter((r) => r.enabled).length} Active)
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Rules execute automatically when new Organic / Google Ads leads arrive or when deals move across your 6 Pipedrive stages.
          </p>
        </div>

        {canManageAutomations && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-medium whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>New Automation Rule</span>
          </button>
        )}
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!canManageAutomations && (
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] text-xs text-slate-600 dark:text-slate-400">
          View-only mode: Super Admins and Entity Managers can create, edit, pause, or delete automation rules.
        </div>
      )}

      {/* Rules Grid */}
      {visibleRules.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No automation rules configured for this website filter yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleRules.map((rule) => {
            const entName =
              rule.entityId === 'all'
                ? 'All 3 Websites'
                : entities.find((e) => e.id === rule.entityId)?.name || rule.entityId;
            const stageLabel =
              rule.targetStage && rule.targetStage !== 'all'
                ? PIPELINE_STAGES.find((s) => s.id === rule.targetStage)?.label || rule.targetStage
                : null;

            return (
              <div
                key={rule.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            rule.enabled
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {rule.enabled ? 'Active' : 'Paused'}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-slate-600 dark:text-slate-400 truncate">
                          {entName}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                        {rule.name}
                      </h3>
                    </div>

                    {canManageAutomations && (
                      <button
                        type="button"
                        onClick={() => handleToggleRule(rule)}
                        aria-label={rule.enabled ? 'Pause rule' : 'Enable rule'}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors shrink-0 ${
                          rule.enabled
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {rule.enabled ? 'Enabled' : 'Paused'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-[#0F141F] border border-slate-100 dark:border-slate-800/80 text-xs">
                    <div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        Trigger Condition
                      </span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {TRIGGER_LABELS[rule.trigger]}
                      </span>
                      {(stageLabel || (rule.sourceFilter && rule.sourceFilter !== 'all')) && (
                        <span className="block text-[11px] font-mono text-sky-600 dark:text-sky-400 mt-0.5">
                          {[
                            stageLabel ? `Stage: ${stageLabel}` : null,
                            rule.sourceFilter === 'google_ads'
                              ? 'Google Ads only'
                              : rule.sourceFilter === 'organic'
                              ? 'Organic only'
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </div>

                    <div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        Action &amp; Channel
                      </span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {ACTION_LABELS[rule.action]}
                      </span>
                      <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {CHANNEL_LABELS[rule.channel]} ·{' '}
                        {rule.delayHours === 0 ? 'Instant' : `+${rule.delayHours}h delay`}
                      </span>
                    </div>
                  </div>

                  {rule.templateText && (
                    <p className="text-xs font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0F17] p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 leading-relaxed">
                      {rule.templateText}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {rule.executionCount} runs · Last: {rule.lastRunAt || 'Never'}
                  </div>

                  {canManageAutomations && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={testingRuleId === rule.id}
                        onClick={() => handleTestRule(rule)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        <Play className="w-3 h-3" />
                        <span>{testingRuleId === rule.id ? 'Running...' : 'Test Run'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(rule)}
                        aria-label={`Edit ${rule.name}`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule)}
                        aria-label={`Delete ${rule.name}`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Rule Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveRule}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {editingRule ? 'Edit Automation Rule' : 'Create Custom Automation Rule'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Rule Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Auto-assign VentureZone Google Ads leads"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Website Scope
                </label>
                <select
                  value={entityId}
                  onChange={(e) => setEntityId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  <option value="all">All 3 Websites</option>
                  {entities.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      {ent.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Lead Source Filter
                </label>
                <select
                  value={sourceFilter}
                  onChange={(e) =>
                    setSourceFilter(e.target.value as 'all' | 'google_ads' | 'organic')
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  <option value="all">All Sources (Organic + Ads)</option>
                  <option value="google_ads">Google Ads Only</option>
                  <option value="organic">Organic Forms Only</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Trigger Event
                </label>
                <select
                  value={trigger}
                  onChange={(e) => setTrigger(e.target.value as AutomationTrigger)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  <option value="lead_created">When New Lead Arrives</option>
                  <option value="stage_changed">When Pipeline Stage Changes</option>
                  <option value="deal_won">When Lead Closed</option>
                  <option value="followup_overdue">When Follow-Up Is Overdue</option>
                </select>
              </div>

              {trigger === 'stage_changed' ? (
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Target Stage
                  </label>
                  <select
                    value={targetStage}
                    onChange={(e) => setTargetStage(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    <option value="all">Any Stage Change</option>
                    {PIPELINE_STAGES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Delay (Hours)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={720}
                    value={delayHours}
                    onChange={(e) => setDelayHours(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Automated Action
                </label>
                <select
                  value={action}
                  onChange={(e) => setAction(e.target.value as AutomationAction)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  <option value="push_alert">Send Push & In-App Alert</option>
                  <option value="send_followup">Schedule Follow-Up Task & Date</option>
                  <option value="assign_advisor">Auto-Assign Lead Advisor</option>
                  <option value="sync_accounting">Sync Deal to Accounting Ledger</option>
                  <option value="provision_drive">Provision Client Drive Vault</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Delivery Channel
                </label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as AutomationChannel)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  <option value="push">In-App & Push</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                  <option value="webhook">Webhook / Ledger</option>
                </select>
              </div>
            </div>

            {action === 'assign_advisor' && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Assign To Team Member
                </label>
                <select
                  value={targetAssigneeName}
                  onChange={(e) => setTargetAssigneeName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.displayName}>
                      {m.displayName} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Message / Task Template
              </label>
              <textarea
                rows={3}
                value={templateText}
                onChange={(e) => setTemplateText(e.target.value)}
                placeholder="Variables: {{contactName}}, {{companyName}}, {{website}}, {{stage}}, {{dealValueAed}}"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
              />
              <p className="text-[11px] text-slate-400">
                Placeholders: {'{{contactName}}'}, {'{{companyName}}'}, {'{{website}}'}, {'{{stage}}'}, {'{{dealValueAed}}'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-60"
              >
                <Check className="w-4 h-4" />
                <span>{saving ? 'Saving...' : editingRule ? 'Save Rule' : 'Create Rule'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
