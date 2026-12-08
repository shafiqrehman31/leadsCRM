import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { FIELD_LIMITS, Lead, LeadActivityType } from '../types/crm';
import { db } from './firebase';

export async function logLeadActivity(params: {
  lead: Pick<Lead, 'id' | 'entityId' | 'memberUids' | 'memberEmails'>;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actionType: LeadActivityType;
  summary: string;
  details?: string;
}): Promise<void> {
  const { lead, actorUid, actorName, actorEmail, actionType, summary, details } = params;
  if (!lead?.id || !actorUid || !actorEmail) return;

  const activityId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const memberUids = Array.from(
    new Set([...(lead.memberUids || []), actorUid].filter((v) => typeof v === 'string' && v.trim().length > 0))
  ).slice(0, 30);
  const memberEmails = Array.from(
    new Set(
      [
        ...(lead.memberEmails || []),
        actorEmail,
        actorEmail.toLowerCase(),
      ].filter((v) => typeof v === 'string' && v.trim().length > 0)
    )
  ).slice(0, 30);

  const safeName = (actorName || actorEmail.split('@')[0] || 'Team Member').trim().slice(0, 120);
  const safeEmail = actorEmail.trim().slice(0, 160);
  const safeSummary = summary.trim().slice(0, FIELD_LIMITS.activitySummaryMax);
  const safeDetails = details?.trim().slice(0, FIELD_LIMITS.activityDetailsMax);

  const payload: Record<string, unknown> = {
    id: activityId,
    leadId: lead.id,
    entityId: lead.entityId,
    actorUid,
    actorName: safeName.length >= 1 ? safeName : 'Advisor',
    actorEmail: safeEmail.length >= 3 ? safeEmail : 'crm@simply-biz.com',
    actionType,
    summary: safeSummary.length >= 2 ? safeSummary : 'Updated lead file',
    memberUids,
    memberEmails,
    ownerId: actorUid,
    createdAt: serverTimestamp(),
  };

  if (safeDetails) {
    payload.details = safeDetails;
  }

  try {
    await setDoc(doc(db, 'lead_activities', activityId), payload);
  } catch (err) {
    console.warn('Lead activity audit log write skipped:', err);
  }
}
