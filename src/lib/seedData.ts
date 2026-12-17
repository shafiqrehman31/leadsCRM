import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AccessGrant,
  BusinessEntity,
  TeamDepartmentName,
  UserPrivateProfile,
  UserRole,
  sanitizeId,
} from '../types/crm';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';

function listsEqual(a?: string[], b?: string[]): boolean {
  const arrA = Array.isArray(a) ? [...a].sort() : [];
  const arrB = Array.isArray(b) ? [...b].sort() : [];
  if (arrA.length !== arrB.length) return false;
  return arrA.every((val, idx) => val === arrB[idx]);
}

function uniqueStrings(values: Array<string | undefined | null>, max = 30): string[] {
  const seen = new Set<string>();
  for (const v of values) {
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
      }
    }
    if (seen.size >= max) break;
  }
  return Array.from(seen);
}

export async function ensureUserAndWorkspaceSeed(
  uid: string,
  displayName: string,
  email: string
): Promise<void> {
  const isBootAdmin = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

  // 1. Ensure private user profile exists using direct document get (never blanket list)
  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      let grantedRole: UserRole = isBootAdmin ? 'super_admin' : 'viewer';
      let grantedDept: TeamDepartmentName = isBootAdmin ? 'Executive' : 'Sales & Advisory';
      let grantedEntities: string[] = isBootAdmin ? ['all'] : [];

      if (!isBootAdmin && email) {
        try {
          const grantId = `grant_${sanitizeId(email.toLowerCase())}`;
          const grantSnap = await getDoc(doc(db, 'access_grants', grantId));
          if (grantSnap.exists()) {
            const g = grantSnap.data() as AccessGrant;
            if (g.status !== 'suspended') {
              grantedRole = g.role;
              grantedDept = g.department;
              grantedEntities =
                g.role === 'super_admin' || !g.allowedEntityIds?.length
                  ? ['all']
                  : g.allowedEntityIds;
            }
          }
        } catch (grantErr) {
          console.warn('Access grant lookup during user seed skipped:', grantErr);
        }
      }

      await setDoc(userRef, {
        uid,
        displayName: (displayName || email.split('@')[0] || 'Team Member').slice(0, 120),
        email: email.slice(0, 160),
        role: grantedRole,
        department: grantedDept,
        allowedEntityIds: grantedEntities,
        pushEnabled: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  // Non-admin users never run initial workspace seeding (avoids overwriting owner-locked docs)
  if (!isBootAdmin) return;

  // 2. Check if entities already exist
  let hasEntities = false;
  try {
    const entSnap = await getDocs(query(collection(db, 'entities'), limit(1)));
    hasEntities = !entSnap.empty;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'entities');
  }

  if (hasEntities) return;

  const defaultMembers = {
    memberUids: [uid],
    memberEmails: [email.toLowerCase()],
  };

  // 3. Seed entities first so parent existence checks in Firestore rules pass cleanly
  const entityBatch = writeBatch(db);

  const entities = [
    {
      id: 'simply-biz',
      name: 'Simply Biz',
      slug: 'simply-biz',
      websiteUrl: 'https://www.simply-biz.com/',
      tagline: 'UAE Business Setup & Corporate Services',
      jurisdictionFocus: 'Dubai Mainland & IFZA',
      status: 'active',
      monthlyTargetAed: 280000,
    },
    {
      id: 'simplybiznest',
      name: 'SimplyBizNest',
      slug: 'simplybiznest',
      websiteUrl: 'https://simplybiznest.com/',
      tagline: 'UAE Company Formation & Advisory',
      jurisdictionFocus: 'Shams, RAKEZ & Meydan',
      status: 'active',
      monthlyTargetAed: 220000,
    },
    {
      id: 'venturezone',
      name: 'VentureZone UAE',
      slug: 'venturezone',
      websiteUrl: 'https://venturezoneuae.com/',
      tagline: 'Meridian Setup — Dubai Company Formation',
      jurisdictionFocus: 'DMCC, DIFC & ADGM',
      status: 'active',
      monthlyTargetAed: 360000,
    },
  ];

  for (const ent of entities) {
    entityBatch.set(doc(db, 'entities', ent.id), {
      ...ent,
      ...defaultMembers,
      superAdminEmails: [email.toLowerCase()],
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await entityBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'entities');
  }

  // 4. Seed leads next (depends on entities existing)
  const leadsBatch = writeBatch(db);
  const leads = [
    {
      id: 'lead_sb_01',
      entityId: 'simply-biz',
      entityName: 'Simply Biz',
      companyName: 'Al Noor Logistics LLC',
      contactName: 'Tariq Al Mansoori',
      email: 'tariq@alnoorlogistics.ae',
      phone: '+971 50 482 1920',
      stage: 'pre_approval',
      dealValueAed: 48500,
      jurisdiction: 'Dubai Mainland',
      serviceType: 'LLC Formation & 4 Visas',
      sourceChannel: 'Organic · simply-biz.com/contact',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'PRO & Government',
      priority: 'high',
      nextFollowUpAt: '2026-12-03',
      notes: 'Channel: Organic Website Form | Form Page: https://www.simply-biz.com/contact\nDED initial approval cleared. Pending Ejari attestation.',
    },
    {
      id: 'lead_sb_02',
      entityId: 'simply-biz',
      entityName: 'Simply Biz',
      companyName: 'Crescent Tech Solutions',
      contactName: 'Priya Menon',
      email: 'priya@crescenttech.io',
      phone: '+971 52 910 3312',
      stage: 'quote_sent',
      dealValueAed: 32000,
      jurisdiction: 'IFZA Dubai',
      serviceType: 'Software Consultancy License',
      sourceChannel: 'Google Ads · simply-biz.com/ifza-setup',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'Sales & Advisory',
      priority: 'medium',
      nextFollowUpAt: '2026-12-04',
      notes: 'Channel: Google Ads | campaign=dubai-ifza-freezone | Form Page: https://www.simply-biz.com/ifza-setup\nRequested corporate bank account bundle.',
    },
    {
      id: 'lead_sb_03',
      entityId: 'simply-biz',
      entityName: 'Simply Biz',
      companyName: 'Harbor Marine Supplies',
      contactName: 'Faisal Qureshi',
      email: 'faisal@harbormarine.ae',
      phone: '+971 55 741 8890',
      stage: 'license_issued',
      dealValueAed: 76000,
      jurisdiction: 'Dubai Mainland',
      serviceType: 'Industrial License & PRO Retainer',
      sourceChannel: 'Organic · simply-biz.com/quote',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'Sales & Advisory',
      priority: 'high',
      nextFollowUpAt: '2026-12-10',
      notes: 'Channel: Organic Website Form | Form Page: https://www.simply-biz.com/quote\nPaid in full. Annual PRO retainer activated.',
    },
    {
      id: 'lead_sbn_01',
      entityId: 'simplybiznest',
      entityName: 'SimplyBizNest',
      companyName: 'Oasis E-Commerce FZCO',
      contactName: 'Elena Petrova',
      email: 'elena@oasisecom.com',
      phone: '+971 58 214 7701',
      stage: 'docs_pending',
      dealValueAed: 21500,
      jurisdiction: 'Meydan Free Zone',
      serviceType: 'E-Commerce Formation & VAT',
      sourceChannel: 'Organic · simplybiznest.com/inquiry',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'Sales & Advisory',
      priority: 'high',
      nextFollowUpAt: '2026-12-03',
      notes: 'Channel: Organic Website Form | Form Page: https://simplybiznest.com/inquiry\nAwaiting passport copy & 3 proposed trade names.',
    },
    {
      id: 'lead_sbn_02',
      entityId: 'simplybiznest',
      entityName: 'SimplyBizNest',
      companyName: 'Cedar Advisory Group',
      contactName: 'Karim Nassar',
      email: 'karim@cedaradvisory.co',
      phone: '+971 50 612 4409',
      stage: 'license_issued',
      dealValueAed: 44000,
      jurisdiction: 'Shams Free Zone',
      serviceType: 'Holding Company & Tax Advisory',
      sourceChannel: 'Google Ads · simplybiznest.com/shams',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'Accounting & Tax',
      priority: 'medium',
      nextFollowUpAt: '2026-12-15',
      notes: 'Channel: Google Ads | campaign=uae-holding-company | Form Page: https://simplybiznest.com/shams',
    },
    {
      id: 'lead_vz_01',
      entityId: 'venturezone',
      entityName: 'VentureZone UAE',
      companyName: 'Meridian Capital Partners',
      contactName: 'Henrik Lindqvist',
      email: 'henrik@meridiancap.eu',
      phone: '+971 56 883 1024',
      stage: 'paid',
      dealValueAed: 118000,
      jurisdiction: 'DMCC Dubai',
      serviceType: 'SPV Holding & Multi-Visa Suite',
      sourceChannel: 'Google Ads · venturezoneuae.com/dmcc',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'Legal & Licensing',
      priority: 'high',
      nextFollowUpAt: '2026-12-02',
      notes: 'Channel: Google Ads | campaign=dmcc-company-formation | Form Page: https://venturezoneuae.com/dmcc',
    },
    {
      id: 'lead_vz_02',
      entityId: 'venturezone',
      entityName: 'VentureZone UAE',
      companyName: 'Atlas FinTech Labs',
      contactName: 'Zara Al Hashimi',
      email: 'zara@atlasfintech.ae',
      phone: '+971 54 329 9012',
      stage: 'new_lead',
      dealValueAed: 92000,
      jurisdiction: 'ADGM Abu Dhabi',
      serviceType: 'FinTech Licensing & Bank KYC',
      sourceChannel: 'Google Ads · venturezoneuae.com/adgm',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'Legal & Licensing',
      priority: 'high',
      nextFollowUpAt: '2026-12-03',
      notes: 'Channel: Google Ads | campaign=venturezone-adgm-search | Form Page: https://venturezoneuae.com/adgm',
    },
    {
      id: 'lead_vz_03',
      entityId: 'venturezone',
      entityName: 'VentureZone UAE',
      companyName: 'Dune Hospitality Holdings',
      contactName: 'Rami Khoury',
      email: 'rami@duneholdings.ae',
      phone: '+971 50 901 6621',
      stage: 'contacted',
      dealValueAed: 45000,
      jurisdiction: 'DMCC Dubai',
      serviceType: 'Corporate Restructuring',
      sourceChannel: 'Organic · venturezoneuae.com/contact',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'PRO & Government',
      priority: 'medium',
      nextFollowUpAt: '2026-12-18',
      notes: 'Channel: Organic Website Form | Form Page: https://venturezoneuae.com/contact\nInitial consultation completed.',
    },
  ];

  for (const lead of leads) {
    leadsBatch.set(doc(db, 'leads', lead.id), {
      ...lead,
      ...defaultMembers,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await leadsBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'leads');
  }

  // 5. Seed automations, followups, team directory, notifications
  const opsBatch = writeBatch(db);

  const automations = [
    {
      id: 'auto_01',
      name: 'Instant Website Lead Welcome Alert',
      entityId: 'simply-biz',
      trigger: 'lead_created',
      action: 'send_followup',
      channel: 'whatsapp',
      delayHours: 0,
      targetStage: 'all',
      sourceFilter: 'all',
      templateText: 'Marhaba {{contactName}}, thank you for contacting {{website}} regarding {{companyName}}.',
      enabled: true,
      executionCount: 142,
      lastRunAt: '2026-12-02 01:40',
    },
    {
      id: 'auto_02',
      name: 'Quote Sent Follow-Up Scheduler',
      entityId: 'all',
      trigger: 'stage_changed',
      action: 'send_followup',
      channel: 'push',
      delayHours: 24,
      targetStage: 'quote_sent',
      sourceFilter: 'all',
      templateText: 'Follow up with {{contactName}} ({{companyName}}) after sending {{website}} quotation.',
      enabled: true,
      executionCount: 38,
      lastRunAt: '2026-12-01 18:15',
    },
    {
      id: 'auto_03',
      name: 'License Issued -> Accounting Ledger Sync',
      entityId: 'simplybiznest',
      trigger: 'deal_won',
      action: 'sync_accounting',
      channel: 'webhook',
      delayHours: 0,
      targetStage: 'license_issued',
      sourceFilter: 'all',
      templateText: 'Sync issued license {{companyName}} ({{dealValueAed}}) to connected accounting ledger.',
      enabled: true,
      executionCount: 64,
      lastRunAt: '2026-12-01 14:22',
    },
    {
      id: 'auto_04',
      name: 'VentureZone Google Ads Priority Alert',
      entityId: 'venturezone',
      trigger: 'lead_created',
      action: 'push_alert',
      channel: 'push',
      delayHours: 0,
      targetStage: 'all',
      sourceFilter: 'google_ads',
      templateText: 'High-priority Google Ads lead from {{contactName}} ({{companyName}}) on VentureZone UAE.',
      enabled: true,
      executionCount: 89,
      lastRunAt: '2026-12-02 00:50',
    },
  ];

  for (const rule of automations) {
    opsBatch.set(doc(db, 'automations', rule.id), {
      ...rule,
      ...defaultMembers,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const followups = [
    {
      id: 'fu_01',
      leadId: 'lead_sb_01',
      companyName: 'Al Noor Logistics LLC',
      entityId: 'simply-biz',
      channel: 'whatsapp',
      subject: 'Confirm Ejari tenancy signature for DED filing',
      dueAt: '2026-12-03 10:00',
      status: 'scheduled',
      automated: true,
      assignedToUid: uid,
    },
    {
      id: 'fu_02',
      leadId: 'lead_vz_02',
      companyName: 'Atlas FinTech Labs',
      entityId: 'venturezone',
      channel: 'call',
      subject: 'ADGM regulatory licensing scope call',
      dueAt: '2026-12-02 15:00',
      status: 'overdue',
      automated: false,
      assignedToUid: uid,
    },
    {
      id: 'fu_03',
      leadId: 'lead_sbn_01',
      companyName: 'Oasis E-Commerce FZCO',
      entityId: 'simplybiznest',
      channel: 'email',
      subject: 'Send Meydan Free Zone fee schedule & VAT checklist',
      dueAt: '2026-12-04 11:30',
      status: 'scheduled',
      automated: true,
      assignedToUid: uid,
    },
  ];

  for (const fu of followups) {
    opsBatch.set(doc(db, 'followups', fu.id), {
      ...fu,
      memberUids: [uid],
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const teamMembers = [
    {
      id: `tm_${sanitizeId(uid)}`,
      displayName: (displayName || 'Shafiq Rehman').slice(0, 120),
      role: isBootAdmin ? 'super_admin' : 'entity_manager',
      department: 'Executive',
      primaryEntityId: 'venturezone',
      activeDealsCount: 9,
      closedRevenueAed: 221000,
      conversionRatePct: 44,
      avgResponseHours: 0.8,
      docsVerifiedCount: 34,
      active: true,
    },
  ];

  for (const tm of teamMembers) {
    opsBatch.set(doc(db, 'team_directory', tm.id), {
      ...tm,
      memberUids: [uid],
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  opsBatch.set(doc(db, 'notifications', 'notif_welcome_01'), {
    id: 'notif_welcome_01',
    recipientUid: uid,
    title: 'Multi-Entity CRM Synchronized',
    message: 'Simply Biz, SimplyBizNest, and VentureZone UAE pipelines and automations are live.',
    type: 'system',
    entityId: 'venturezone',
    read: false,
    ownerId: uid,
    createdAt: serverTimestamp(),
  });

  try {
    await opsBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'workspace_seed');
  }
}

export interface WorkspaceSyncResult {
  updatedDocs: number;
  failedDocs: number;
  totalEntities: number;
  totalLeads: number;
  lastError?: string;
}

const VALID_STAGES = new Set([
  'new_lead',
  'contacted',
  'quote_sent',
  'paid',
  'docs_pending',
  'pre_approval',
  'signing',
  'filed_with_authority',
  'license_issued',
  'qualified',
  'quotation_sent',
  'negotiation',
  'follow_up',
  'lead_closed',
  'lead_lost',
  'not_answered',
  'call_back',
  'new_inquiry',
  'discovery_kyc',
  'proposal_sent',
  'license_processing',
  'closed_won',
  'closed_lost',
]);

const VALID_DEPARTMENTS = new Set([
  'Sales & Advisory',
  'PRO & Government',
  'Legal & Licensing',
  'Accounting & Tax',
]);

const VALID_PRIORITIES = new Set(['high', 'medium', 'low']);

function safeBoundStr(val: unknown, fallback: string, minLen: number, maxLen: number): string {
  const s = typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
  return s.length >= minLen ? s : fallback;
}

function safeValidIdStr(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim().slice(0, 128);
    if (trimmed.length >= 2 && /^[a-zA-Z0-9_-]+$/.test(trimmed)) {
      return trimmed;
    }
  }
  return fallback;
}

function buildSanitizedLeadPayload(
  raw: Record<string, unknown>,
  docId: string,
  nextUids: string[],
  nextEmails: string[],
  fallbackUid: string
): Record<string, unknown> {
  const dealRaw = Number(raw.dealValueAed);
  const dealValueAed =
    Number.isFinite(dealRaw) && dealRaw >= 0 && dealRaw <= 100000000 ? dealRaw : 0;

  const payload: Record<string, unknown> = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : docId,
    entityId: typeof raw.entityId === 'string' && raw.entityId ? raw.entityId : 'venturezone',
    entityName: safeBoundStr(raw.entityName, 'VentureZone UAE', 2, 100),
    companyName: safeBoundStr(raw.companyName, 'Website Inquiry', 1, 140),
    contactName: safeBoundStr(raw.contactName, 'Website Visitor', 1, 120),
    email: safeBoundStr(raw.email, 'not-provided@website-form.local', 3, 160),
    phone: safeBoundStr(raw.phone, 'Not provided', 3, 40),
    stage: typeof raw.stage === 'string' && VALID_STAGES.has(raw.stage) ? raw.stage : 'new_lead',
    dealValueAed,
    jurisdiction: safeBoundStr(raw.jurisdiction, 'Dubai Mainland', 2, 80),
    serviceType: safeBoundStr(raw.serviceType, 'Company Formation', 2, 120),
    sourceChannel: safeBoundStr(raw.sourceChannel, 'Organic · Website', 2, 80),
    assignedToUid: safeValidIdStr(raw.assignedToUid, fallbackUid),
    assignedToName: safeBoundStr(raw.assignedToName, 'Advisor', 2, 120),
    department:
      typeof raw.department === 'string' && VALID_DEPARTMENTS.has(raw.department)
        ? raw.department
        : 'Sales & Advisory',
    priority:
      typeof raw.priority === 'string' && VALID_PRIORITIES.has(raw.priority)
        ? raw.priority
        : 'medium',
    memberUids: nextUids,
    memberEmails: nextEmails,
    ownerId: typeof raw.ownerId === 'string' && raw.ownerId ? raw.ownerId : fallbackUid,
    createdAt: raw.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (typeof raw.leadCode === 'string' && raw.leadCode) {
    payload.leadCode = raw.leadCode.slice(0, 40);
  }
  if (typeof raw.nextFollowUpAt === 'string') {
    payload.nextFollowUpAt = raw.nextFollowUpAt.slice(0, 40);
  }
  if (typeof raw.notes === 'string') {
    payload.notes = raw.notes.slice(0, 2000);
  }
  const optionalStringMax: Array<[string, number]> = [
    ['countryOfResidence', 100],
    ['nationality', 100],
    ['lastContactDate', 40],
    ['expectedClosingDate', 40],
    ['proposedName1', 140],
    ['proposedName2', 140],
    ['proposedName3', 140],
    ['shareCapitalAed', 60],
    ['formationStatus', 80],
    ['formationNotes', 1500],
  ];
  for (const [key, max] of optionalStringMax) {
    if (typeof raw[key] === 'string' && (raw[key] as string).trim()) {
      payload[key] = (raw[key] as string).trim().slice(0, max);
    }
  }
  const optionalEnums: Record<string, Set<string>> = {
    customerType: new Set(['Individual', 'Existing Company', 'New Business']),
    preferredContactMethod: new Set(['WhatsApp', 'Phone', 'Email']),
    preferredContactTime: new Set(['Morning', 'Afternoon', 'Evening']),
    shareholdersCount: new Set(['1', '2', '3', '4+']),
    visasRequired: new Set(['0', '1', '2', '3', '4+']),
    serviceRequired: new Set(['Company Formation', 'Visa', 'Bank Account Assistance', 'Licence Renewal', 'Amendments', 'PRO Services', 'Accounting', 'Tax']),
    preferredFreeZone: new Set(['IFZA', 'Meydan', 'SPC', 'SHAMS', 'RAKEZ', 'Other']),
    businessActivity: new Set(['Consultancy', 'Trading', 'E-commerce', 'General Trading', 'IT', 'Other']),
    licenceType: new Set(['Commercial', 'Professional', 'Industrial']),
    officeRequirement: new Set(['Flexi Desk', 'Shared Office', 'Private Office', 'Not Sure']),
    bankAccountRequired: new Set(['Yes', 'No', 'Already Have']),
    taxRegistrationRequired: new Set(['VAT', 'Corporate Tax', 'Both', 'Not Sure']),
    urgency: new Set(['Immediate', 'Within 7 Days', 'Within 30 Days', 'Researching']),
    leadTemperature: new Set(['Hot', 'Warm', 'Cold']),
    nextFollowUpAction: new Set(['Call', 'WhatsApp', 'Email', 'Meeting']),
    quotationSent: new Set(['Yes', 'No']),
    lostReason: new Set(['Price', 'Competitor', 'No Response', 'Changed Plans', 'Other']),
  };
  for (const [key, allowed] of Object.entries(optionalEnums)) {
    if (typeof raw[key] === 'string' && allowed.has(raw[key] as string)) {
      payload[key] = raw[key];
    }
  }
  if (raw.quotationAmountAed !== undefined) {
    const qAmt = Number(raw.quotationAmountAed);
    if (Number.isFinite(qAmt) && qAmt >= 0 && qAmt <= 100000000) {
      payload.quotationAmountAed = qAmt;
    }
  }

  return payload;
}

/**
 * Synchronizes memberUids and memberEmails across workspace collections
 * based on /users, /admins, and /access_grants.
 * Ensures users granted access (via Team UI or Firebase Console) immediately see data.
 */
export async function syncWorkspaceAccessPermissionsDetailed(
  adminUid: string,
  adminEmail: string
): Promise<WorkspaceSyncResult> {
  const [usersSnap, adminsSnap, grantsSnap, entitiesSnap, leadsSnap, autoSnap, fuSnap, teamSnap, docsSnap, intSnap, actSnap] =
    await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'admins')),
      getDocs(collection(db, 'access_grants')),
      getDocs(collection(db, 'entities')),
      getDocs(collection(db, 'leads')),
      getDocs(collection(db, 'automations')),
      getDocs(collection(db, 'followups')),
      getDocs(collection(db, 'team_directory')),
      getDocs(collection(db, 'documents')).catch(() => null),
      getDocs(collection(db, 'integrations')).catch(() => null),
      getDocs(collection(db, 'lead_activities')).catch(() => null),
    ]);

  const usersByUid = new Map<string, UserPrivateProfile>();
  const usersByEmail = new Map<string, UserPrivateProfile>();
  usersSnap.forEach((d) => {
    const u = d.data() as UserPrivateProfile;
    usersByUid.set(u.uid, u);
    if (u.email) usersByEmail.set(u.email.toLowerCase(), u);
  });

  const adminUidSet = new Set<string>([adminUid]);
  adminsSnap.forEach((d) => adminUidSet.add(d.id));
  for (const u of usersByUid.values()) {
    if (u.role === 'super_admin') {
      adminUidSet.add(u.uid);
    }
  }

  const grants = grantsSnap.docs.map((d) => d.data() as AccessGrant);

  // Promote any signed-in users matching an active/invited access_grant
  const promotionWrites: Array<Promise<void>> = [];
  for (const grant of grants) {
    if (grant.status === 'suspended') continue;
    const matchedUser = usersByEmail.get(grant.email.toLowerCase());
    if (matchedUser) {
      const targetEntities =
        grant.role === 'super_admin' || !grant.allowedEntityIds?.length
          ? ['all']
          : grant.allowedEntityIds;
      const needsUserUpdate =
        matchedUser.role !== grant.role ||
        matchedUser.department !== grant.department ||
        !listsEqual(matchedUser.allowedEntityIds, targetEntities);
      if (needsUserUpdate) {
        matchedUser.role = grant.role;
        matchedUser.department = grant.department;
        matchedUser.allowedEntityIds = targetEntities;
        promotionWrites.push(
          setDoc(
            doc(db, 'users', matchedUser.uid),
            {
              ...matchedUser,
              role: grant.role,
              department: grant.department,
              allowedEntityIds: targetEntities,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          ).catch((err) => console.warn('User profile sync skipped:', matchedUser.uid, err))
        );
      }
      if (grant.status !== 'active' || grant.userUid !== matchedUser.uid) {
        promotionWrites.push(
          setDoc(
            doc(db, 'access_grants', grant.id),
            {
              status: 'active',
              userUid: matchedUser.uid,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          ).catch((err) => console.warn('Grant status sync skipped:', grant.id, err))
        );
      }
      if (grant.role === 'super_admin' && !adminUidSet.has(matchedUser.uid)) {
        adminUidSet.add(matchedUser.uid);
      }
    }
  }

  // Ensure every super_admin has an /admins/{uid} record
  for (const aUid of adminUidSet) {
    if (!adminsSnap.docs.some((d) => d.id === aUid)) {
      promotionWrites.push(
        setDoc(doc(db, 'admins', aUid), {
          uid: aUid,
          grantedBy: adminUid,
          createdAt: serverTimestamp(),
        }).catch((err) => console.warn('Admin record sync skipped:', aUid, err))
      );
    }
  }

  if (promotionWrites.length > 0) {
    await Promise.all(promotionWrites);
  }

  // Build entity -> authorized UIDs & emails map
  const allEntityDocs = entitiesSnap.docs.map((d) => d.data() as BusinessEntity);
  const allEntityIds = allEntityDocs.map((e) => e.id);

  const entityUids = new Map<string, Set<string>>();
  const entityEmails = new Map<string, Set<string>>();
  for (const entId of allEntityIds) {
    entityUids.set(entId, new Set([adminUid]));
    entityEmails.set(entId, new Set([adminEmail.toLowerCase()]));
  }

  const addMemberToEntities = (targetIds: string[], memberUid?: string, memberEmail?: string) => {
    const resolvedIds = targetIds.includes('all') || targetIds.length === 0 ? allEntityIds : targetIds;
    for (const entId of resolvedIds) {
      if (!entityUids.has(entId)) continue;
      if (memberUid) entityUids.get(entId)!.add(memberUid);
      if (memberEmail) {
        entityEmails.get(entId)!.add(memberEmail.toLowerCase());
        entityEmails.get(entId)!.add(memberEmail);
      }
    }
  };

  // Include anyone in /admins
  for (const aUid of adminUidSet) {
    const u = usersByUid.get(aUid);
    addMemberToEntities(['all'], aUid, u?.email);
  }

  // Include anyone in /users with an elevated role (or explicit allowedEntityIds)
  for (const u of usersByUid.values()) {
    const hasExplicitEntities = Array.isArray(u.allowedEntityIds) && u.allowedEntityIds.length > 0;
    if (u.role === 'super_admin') {
      addMemberToEntities(['all'], u.uid, u.email);
    } else if (u.role !== 'viewer' || hasExplicitEntities) {
      addMemberToEntities(u.allowedEntityIds || ['all'], u.uid, u.email);
    }
  }

  // Include anyone in /access_grants unless suspended
  for (const g of grants) {
    if (g.status === 'suspended') continue;
    const matchedUser = g.userUid ? usersByUid.get(g.userUid) : usersByEmail.get(g.email.toLowerCase());
    const targetIds = g.role === 'super_admin' || !g.allowedEntityIds?.length ? ['all'] : g.allowedEntityIds;
    addMemberToEntities(targetIds, matchedUser?.uid || g.userUid, g.email);
  }

  // Global union of all active workspace UIDs/emails (for shared team_directory and 'all' automations)
  const globalUids = new Set<string>([adminUid]);
  const globalEmails = new Set<string>([adminEmail.toLowerCase()]);
  for (const set of entityUids.values()) set.forEach((v) => globalUids.add(v));
  for (const set of entityEmails.values()) set.forEach((v) => globalEmails.add(v));

  const globalUidArr = uniqueStrings(Array.from(globalUids), 30);
  const globalEmailArr = uniqueStrings(Array.from(globalEmails), 30);

  const superAdminEmailSet = new Set<string>([BOOTSTRAPPED_ADMIN_EMAIL, adminEmail.toLowerCase()]);
  for (const aUid of adminUidSet) {
    const u = usersByUid.get(aUid);
    if (u?.email) superAdminEmailSet.add(u.email.toLowerCase());
  }
  for (const u of usersByUid.values()) {
    if (u.role === 'super_admin' || u.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
      if (u.email) superAdminEmailSet.add(u.email.toLowerCase());
      adminUidSet.add(u.uid);
    }
  }
  for (const g of grants) {
    if (g.status !== 'suspended' && g.role === 'super_admin' && g.email) {
      superAdminEmailSet.add(g.email.toLowerCase());
    }
  }
  const superAdminEmailArr = uniqueStrings(Array.from(superAdminEmailSet), 20);

  let updatedDocs = 0;
  let failedDocs = 0;
  let lastError: string | undefined;

  const safeUpdateDoc = async (
    ref: ReturnType<typeof doc>,
    label: string,
    payload: Record<string, unknown>,
    fallbackHeal?: () => Promise<void>
  ) => {
    try {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
      updatedDocs += 1;
    } catch (err) {
      if (fallbackHeal) {
        try {
          await fallbackHeal();
          updatedDocs += 1;
          return;
        } catch (healErr) {
          failedDocs += 1;
          lastError = healErr instanceof Error ? healErr.message : String(healErr);
          console.warn(`Permission sync + heal failed on ${label}:`, healErr);
          return;
        }
      }
      failedDocs += 1;
      lastError = err instanceof Error ? err.message : String(err);
      console.warn(`Skipped permission sync on ${label}:`, err);
    }
  };

  const pendingOps: Array<() => Promise<void>> = [];

  for (const d of entitiesSnap.docs) {
    const data = d.data() as BusinessEntity;
    const nextUids = uniqueStrings(Array.from(entityUids.get(data.id) || globalUids), 30);
    const nextEmails = uniqueStrings(Array.from(entityEmails.get(data.id) || globalEmails), 30);
    if (
      !listsEqual(data.memberUids, nextUids) ||
      !listsEqual(data.memberEmails, nextEmails) ||
      !listsEqual(data.superAdminEmails, superAdminEmailArr)
    ) {
      pendingOps.push(() =>
        safeUpdateDoc(d.ref, `entities/${d.id}`, {
          memberUids: nextUids,
          memberEmails: nextEmails,
          superAdminEmails: superAdminEmailArr,
        })
      );
    }
  }

  for (const d of leadsSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const entityId = typeof raw.entityId === 'string' ? raw.entityId : '';
    const memberUids = Array.isArray(raw.memberUids) ? (raw.memberUids as string[]) : undefined;
    const memberEmails = Array.isArray(raw.memberEmails) ? (raw.memberEmails as string[]) : undefined;
    const nextUids = uniqueStrings(Array.from(entityUids.get(entityId) || globalUids), 30);
    const nextEmails = uniqueStrings(Array.from(entityEmails.get(entityId) || globalEmails), 30);
    if (!listsEqual(memberUids, nextUids) || !listsEqual(memberEmails, nextEmails)) {
      pendingOps.push(() =>
        safeUpdateDoc(
          d.ref,
          `leads/${d.id}`,
          { memberUids: nextUids, memberEmails: nextEmails },
          async () => {
            const repaired = buildSanitizedLeadPayload(raw, d.id, nextUids, nextEmails, adminUid);
            await setDoc(d.ref, repaired);
          }
        )
      );
    }
  }

  for (const d of autoSnap.docs) {
    const data = d.data() as { entityId: string; memberUids?: string[]; memberEmails?: string[] };
    const nextUids =
      data.entityId === 'all'
        ? globalUidArr
        : uniqueStrings(Array.from(entityUids.get(data.entityId) || globalUids), 30);
    const nextEmails =
      data.entityId === 'all'
        ? globalEmailArr
        : uniqueStrings(Array.from(entityEmails.get(data.entityId) || globalEmails), 30);
    if (!listsEqual(data.memberUids, nextUids) || !listsEqual(data.memberEmails, nextEmails)) {
      pendingOps.push(() => safeUpdateDoc(d.ref, `automations/${d.id}`, { memberUids: nextUids, memberEmails: nextEmails }));
    }
  }

  for (const d of fuSnap.docs) {
    const data = d.data() as { entityId: string; memberUids?: string[] };
    const nextUids = uniqueStrings(Array.from(entityUids.get(data.entityId) || globalUids), 30);
    if (!listsEqual(data.memberUids, nextUids)) {
      pendingOps.push(() => safeUpdateDoc(d.ref, `followups/${d.id}`, { memberUids: nextUids }));
    }
  }

  const dummyNames = new Set(['nadia haddad', 'omar farooq']);
  const expectedByEmail = new Map<
    string,
    {
      tmId: string;
      name: string;
      role: UserRole;
      department: TeamDepartmentName;
      allowedEntities?: string[];
    }
  >();

  for (const u of usersByUid.values()) {
    const emailKey = (u.email || '').trim().toLowerCase();
    if (!emailKey) continue;
    const hasEntities = Array.isArray(u.allowedEntityIds) && u.allowedEntityIds.length > 0;
    if (u.role === 'viewer' && !hasEntities && !adminUidSet.has(u.uid) && emailKey !== BOOTSTRAPPED_ADMIN_EMAIL) {
      continue;
    }
    const cleanName = (u.displayName || emailKey.split('@')[0] || 'Team Member').trim().slice(0, 120);
    if (dummyNames.has(cleanName.toLowerCase())) continue;
    expectedByEmail.set(emailKey, {
      tmId: `tm_${sanitizeId(u.uid)}`,
      name: cleanName,
      role: u.role,
      department: u.department,
      allowedEntities: u.allowedEntityIds,
    });
  }

  for (const g of grants) {
    const emailKey = (g.email || '').trim().toLowerCase();
    if (!emailKey) continue;
    if (g.status === 'suspended') {
      expectedByEmail.delete(emailKey);
      continue;
    }
    const existing = expectedByEmail.get(emailKey);
    const matchedUser = g.userUid ? usersByUid.get(g.userUid) : usersByEmail.get(emailKey);
    const tmId = existing?.tmId || (matchedUser ? `tm_${sanitizeId(matchedUser.uid)}` : `tm_grant_${sanitizeId(emailKey)}`);
    const cleanName = (existing?.name || g.displayName || emailKey.split('@')[0] || 'Advisor').trim().slice(0, 120);
    if (dummyNames.has(cleanName.toLowerCase())) continue;
    expectedByEmail.set(emailKey, {
      tmId,
      name: cleanName,
      role: g.role,
      department: g.department,
      allowedEntities: g.allowedEntityIds,
    });
  }

  const expectedByTmId = new Map<
    string,
    {
      tmId: string;
      name: string;
      role: UserRole;
      department: TeamDepartmentName;
      allowedEntities?: string[];
    }
  >();
  for (const entry of expectedByEmail.values()) {
    expectedByTmId.set(entry.tmId, entry);
  }

  const existingTeamById = new Map<string, { displayName?: string; role?: string; department?: string; active?: boolean; memberUids?: string[] }>();
  for (const d of teamSnap.docs) {
    const data = d.data() as { displayName?: string; role?: string; department?: string; active?: boolean; memberUids?: string[] };
    if (!expectedByTmId.has(d.id)) {
      pendingOps.push(() =>
        deleteDoc(d.ref)
          .then(() => {
            updatedDocs += 1;
          })
          .catch(() => {})
      );
      continue;
    }
    existingTeamById.set(d.id, data);
  }

  for (const entry of expectedByTmId.values()) {
    const existing = existingTeamById.get(entry.tmId);
    const safeName = entry.name.trim().slice(0, 120);
    if (safeName.length < 2) continue;
    const primaryEnt =
      entry.allowedEntities && entry.allowedEntities[0] && entry.allowedEntities[0] !== 'all'
        ? entry.allowedEntities[0]
        : 'venturezone';

    if (!existing) {
      pendingOps.push(() =>
        setDoc(
          doc(db, 'team_directory', entry.tmId),
          {
            id: entry.tmId,
            displayName: safeName,
            role: entry.role,
            department: entry.department,
            primaryEntityId: primaryEnt,
            activeDealsCount: 0,
            closedRevenueAed: 0,
            conversionRatePct: 0,
            avgResponseHours: 1,
            docsVerifiedCount: 0,
            active: true,
            memberUids: globalUidArr,
            ownerId: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        )
          .then(() => {
            updatedDocs += 1;
          })
          .catch(() => {})
      );
    } else if (
      existing.displayName !== safeName ||
      existing.role !== entry.role ||
      existing.department !== entry.department ||
      existing.active !== true ||
      !listsEqual(existing.memberUids, globalUidArr)
    ) {
      pendingOps.push(() =>
        safeUpdateDoc(doc(db, 'team_directory', entry.tmId), `team_directory/${entry.tmId}`, {
          displayName: safeName,
          role: entry.role,
          department: entry.department,
          active: true,
          memberUids: globalUidArr,
        })
      );
    }
  }

  if (docsSnap) {
    for (const d of docsSnap.docs) {
      const data = d.data() as { entityId: string; memberUids?: string[] };
      const nextUids = uniqueStrings(Array.from(entityUids.get(data.entityId) || globalUids), 30);
      if (!listsEqual(data.memberUids, nextUids)) {
        pendingOps.push(() => safeUpdateDoc(d.ref, `documents/${d.id}`, { memberUids: nextUids }));
      }
    }
  }

  if (intSnap) {
    for (const d of intSnap.docs) {
      const data = d.data() as { entityScope?: string; memberUids?: string[] };
      const nextUids =
        !data.entityScope || data.entityScope === 'all'
          ? globalUidArr
          : uniqueStrings(Array.from(entityUids.get(data.entityScope) || globalUids), 30);
      if (!listsEqual(data.memberUids, nextUids)) {
        pendingOps.push(() => safeUpdateDoc(d.ref, `integrations/${d.id}`, { memberUids: nextUids }));
      }
    }
  }

  if (actSnap) {
    for (const d of actSnap.docs) {
      const data = d.data() as { entityId: string; memberUids?: string[]; memberEmails?: string[] };
      const nextUids = uniqueStrings(Array.from(entityUids.get(data.entityId) || globalUids), 30);
      const nextEmails = uniqueStrings(Array.from(entityEmails.get(data.entityId) || globalEmails), 30);
      if (!listsEqual(data.memberUids, nextUids) || !listsEqual(data.memberEmails, nextEmails)) {
        pendingOps.push(() =>
          updateDoc(d.ref, { memberUids: nextUids, memberEmails: nextEmails })
            .then(() => {
              updatedDocs += 1;
            })
            .catch((err) => {
              failedDocs += 1;
              lastError = err instanceof Error ? err.message : String(err);
            })
        );
      }
    }
  }

  // Execute in parallel batches of 20 so one bad document never rolls back others
  for (let i = 0; i < pendingOps.length; i += 20) {
    await Promise.all(pendingOps.slice(i, i + 20).map((fn) => fn()));
  }

  return {
    updatedDocs,
    failedDocs,
    totalEntities: entitiesSnap.size,
    totalLeads: leadsSnap.size,
    lastError,
  };
}

export async function syncWorkspaceAccessPermissions(adminUid: string, adminEmail: string): Promise<number> {
  const result = await syncWorkspaceAccessPermissionsDetailed(adminUid, adminEmail);
  return result.updatedDocs;
}

export async function saveUserAccessGrant(params: {
  adminUid: string;
  adminEmail: string;
  targetEmail: string;
  displayName: string;
  role: UserRole;
  department: TeamDepartmentName;
  allowedEntityIds: string[];
  status: 'invited' | 'active' | 'suspended';
  existingUserUid?: string;
}): Promise<void> {
  const cleanEmail = params.targetEmail.trim().toLowerCase();
  const grantId = `grant_${sanitizeId(cleanEmail)}`;
  const normalizedEntities =
    params.role === 'super_admin' || params.allowedEntityIds.length === 0
      ? ['all']
      : params.allowedEntityIds;
  const rawName = (params.displayName.trim() || cleanEmail.split('@')[0] || 'Member').slice(0, 120);
  const safeDisplayName = rawName.length >= 2 ? rawName : `${rawName} User`.slice(0, 120);

  // Check if a signed-in user exists with this email
  let resolvedUid = params.existingUserUid || '';
  if (!resolvedUid) {
    const usersSnap = await getDocs(collection(db, 'users'));
    usersSnap.forEach((d) => {
      const u = d.data() as UserPrivateProfile;
      if (u.email.toLowerCase() === cleanEmail) {
        resolvedUid = u.uid;
      }
    });
  }

  const grantStatus =
    params.status === 'suspended'
      ? 'suspended'
      : resolvedUid
      ? 'active'
      : 'invited';

  const existingGrant = await getDoc(doc(db, 'access_grants', grantId));
  const existingAdminUids =
    existingGrant.exists() && Array.isArray(existingGrant.data().adminUids)
      ? (existingGrant.data().adminUids as string[])
      : [];
  const nextAdminUids = uniqueStrings([...existingAdminUids, params.adminUid], 30);

  await setDoc(
    doc(db, 'access_grants', grantId),
    {
      id: grantId,
      email: cleanEmail,
      displayName: safeDisplayName,
      role: params.role,
      department: params.department,
      allowedEntityIds: normalizedEntities,
      status: grantStatus,
      ...(resolvedUid ? { userUid: resolvedUid } : {}),
      adminUids: nextAdminUids,
      ownerId: existingGrant.exists() ? existingGrant.data().ownerId : params.adminUid,
      createdAt: existingGrant.exists() ? existingGrant.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  if (resolvedUid) {
    const effectiveRole = grantStatus === 'suspended' ? 'viewer' : params.role;
    const effectiveEntities = grantStatus === 'suspended' ? [] : normalizedEntities;
    const existingUserDoc = await getDoc(doc(db, 'users', resolvedUid));
    if (existingUserDoc.exists()) {
      await setDoc(
        doc(db, 'users', resolvedUid),
        {
          role: effectiveRole,
          department: params.department,
          allowedEntityIds: effectiveEntities,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    const adminRef = doc(db, 'admins', resolvedUid);
    if (effectiveRole === 'super_admin' && grantStatus !== 'suspended') {
      await setDoc(adminRef, {
        uid: resolvedUid,
        grantedBy: params.adminUid,
        createdAt: serverTimestamp(),
      });
    } else if (resolvedUid !== params.adminUid && cleanEmail !== BOOTSTRAPPED_ADMIN_EMAIL) {
      const existingAdm = await getDoc(adminRef);
      if (existingAdm.exists()) {
        await deleteDoc(adminRef);
      }
    }

    // Add to team_directory so they appear in Lead Owner / Advisor assignment dropdowns
    const tmId = `tm_${sanitizeId(resolvedUid)}`;
    const grantTmId = `tm_grant_${sanitizeId(cleanEmail)}`;
    const existingGrantTm = await getDoc(doc(db, 'team_directory', grantTmId));
    if (existingGrantTm.exists()) {
      await deleteDoc(doc(db, 'team_directory', grantTmId)).catch(() => {});
    }

    if (grantStatus === 'suspended') {
      const existingTm = await getDoc(doc(db, 'team_directory', tmId));
      if (existingTm.exists()) {
        await deleteDoc(doc(db, 'team_directory', tmId)).catch(() => {});
      }
    } else {
      const existingTm = await getDoc(doc(db, 'team_directory', tmId));
      await setDoc(
        doc(db, 'team_directory', tmId),
        {
          id: tmId,
          displayName: safeDisplayName,
          role: effectiveRole,
          department: params.department,
          primaryEntityId:
            normalizedEntities[0] && normalizedEntities[0] !== 'all' ? normalizedEntities[0] : 'venturezone',
          activeDealsCount: existingTm.exists() ? existingTm.data().activeDealsCount || 0 : 0,
          closedRevenueAed: existingTm.exists() ? existingTm.data().closedRevenueAed || 0 : 0,
          conversionRatePct: existingTm.exists() ? existingTm.data().conversionRatePct || 0 : 0,
          avgResponseHours: existingTm.exists() ? existingTm.data().avgResponseHours || 1 : 1,
          docsVerifiedCount: existingTm.exists() ? existingTm.data().docsVerifiedCount || 0 : 0,
          active: true,
          memberUids: [params.adminUid, resolvedUid],
          ownerId: existingTm.exists() ? existingTm.data().ownerId : params.adminUid,
          createdAt: existingTm.exists() ? existingTm.data().createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } else {
    const grantTmId = `tm_grant_${sanitizeId(cleanEmail)}`;
    if (grantStatus === 'suspended') {
      const existingGrantTm = await getDoc(doc(db, 'team_directory', grantTmId));
      if (existingGrantTm.exists()) {
        await deleteDoc(doc(db, 'team_directory', grantTmId)).catch(() => {});
      }
    } else {
      const existingGrantTm = await getDoc(doc(db, 'team_directory', grantTmId));
      await setDoc(
        doc(db, 'team_directory', grantTmId),
        {
          id: grantTmId,
          displayName: safeDisplayName,
          role: params.role,
          department: params.department,
          primaryEntityId:
            normalizedEntities[0] && normalizedEntities[0] !== 'all' ? normalizedEntities[0] : 'venturezone',
          activeDealsCount: 0,
          closedRevenueAed: 0,
          conversionRatePct: 0,
          avgResponseHours: 1,
          docsVerifiedCount: 0,
          active: true,
          memberUids: [params.adminUid],
          ownerId: existingGrantTm.exists() ? existingGrantTm.data().ownerId : params.adminUid,
          createdAt: existingGrantTm.exists() ? existingGrantTm.data().createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  await syncWorkspaceAccessPermissions(params.adminUid, params.adminEmail);
}
