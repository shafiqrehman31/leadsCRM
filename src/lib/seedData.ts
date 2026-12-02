import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';

export async function ensureUserAndWorkspaceSeed(
  uid: string,
  displayName: string,
  email: string
): Promise<void> {
  const isBootAdmin = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

  // 1. Ensure private user profile exists
  try {
    const userRef = doc(db, 'users', uid);
    const existingUsers = await getDocs(query(collection(db, 'users'), where('uid', '==', uid), limit(1)));
    if (existingUsers.empty) {
      await setDoc(userRef, {
        uid,
        displayName: (displayName || email.split('@')[0] || 'Team Member').slice(0, 120),
        email: email.slice(0, 160),
        role: isBootAdmin ? 'super_admin' : 'viewer',
        department: isBootAdmin ? 'Executive' : 'Sales & Advisory',
        pushEnabled: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  // 2. Check if entities already exist for this workspace
  let hasEntities = false;
  try {
    const entSnap = isBootAdmin
      ? await getDocs(query(collection(db, 'entities'), limit(1)))
      : await getDocs(query(collection(db, 'entities'), where('ownerId', '==', uid), limit(1)));
    hasEntities = !entSnap.empty;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'entities');
  }

  if (hasEntities) return;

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
      stage: 'contacted',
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
      stage: 'call_back',
      dealValueAed: 32000,
      jurisdiction: 'IFZA Dubai',
      serviceType: 'Software Consultancy License',
      sourceChannel: 'Google Ads · simply-biz.com/ifza-setup',
      assignedToUid: 'adv_nadia_02',
      assignedToName: 'Nadia Haddad',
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
      stage: 'lead_closed',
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
      stage: 'not_answered',
      dealValueAed: 21500,
      jurisdiction: 'Meydan Free Zone',
      serviceType: 'E-Commerce Formation & VAT',
      sourceChannel: 'Organic · simplybiznest.com/inquiry',
      assignedToUid: 'adv_omar_03',
      assignedToName: 'Omar Farooq',
      department: 'Sales & Advisory',
      priority: 'high',
      nextFollowUpAt: '2026-12-03',
      notes: 'Channel: Organic Website Form | Form Page: https://simplybiznest.com/inquiry\nTried calling twice; send WhatsApp follow-up.',
    },
    {
      id: 'lead_sbn_02',
      entityId: 'simplybiznest',
      entityName: 'SimplyBizNest',
      companyName: 'Cedar Advisory Group',
      contactName: 'Karim Nassar',
      email: 'karim@cedaradvisory.co',
      phone: '+971 50 612 4409',
      stage: 'lead_closed',
      dealValueAed: 44000,
      jurisdiction: 'Shams Free Zone',
      serviceType: 'Holding Company & Tax Advisory',
      sourceChannel: 'Google Ads · simplybiznest.com/shams',
      assignedToUid: 'adv_omar_03',
      assignedToName: 'Omar Farooq',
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
      stage: 'call_back',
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
      assignedToUid: 'adv_nadia_02',
      assignedToName: 'Nadia Haddad',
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
      stage: 'lead_lost',
      dealValueAed: 45000,
      jurisdiction: 'DMCC Dubai',
      serviceType: 'Corporate Restructuring',
      sourceChannel: 'Organic · venturezoneuae.com/contact',
      assignedToUid: uid,
      assignedToName: displayName || 'Shafiq Rehman',
      department: 'PRO & Government',
      priority: 'medium',
      nextFollowUpAt: '2026-12-18',
      notes: 'Channel: Organic Website Form | Form Page: https://venturezoneuae.com/contact\nClient postponed launch to Q2.',
    },
  ];

  for (const lead of leads) {
    leadsBatch.set(doc(db, 'leads', lead.id), {
      ...lead,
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

  // 5. Seed documents, automations, followups, integrations, team directory, notifications
  const opsBatch = writeBatch(db);

  const docs = [
    {
      id: 'doc_01',
      leadId: 'lead_sb_01',
      companyName: 'Al Noor Logistics LLC',
      entityId: 'simply-biz',
      title: 'DED Initial Approval Certificate',
      category: 'initial_approval',
      status: 'verified',
      storageProvider: 'google_drive',
      storageUrl: 'https://drive.google.com/drive/folders/uae-simplybiz-alnoor',
      expiryDate: '2027-06-15',
      verifiedByUid: uid,
      notes: 'Verified against Dubai Economy portal.',
    },
    {
      id: 'doc_02',
      leadId: 'lead_sb_01',
      companyName: 'Al Noor Logistics LLC',
      entityId: 'simply-biz',
      title: 'Ejari Office Tenancy Contract',
      category: 'ejari_lease',
      status: 'pending_review',
      storageProvider: 'google_drive',
      storageUrl: 'https://drive.google.com/drive/folders/uae-simplybiz-alnoor',
      expiryDate: '2027-11-30',
      notes: 'Awaiting landlord signature page upload.',
    },
    {
      id: 'doc_03',
      leadId: 'lead_sbn_01',
      companyName: 'Oasis E-Commerce FZCO',
      entityId: 'simplybiznest',
      title: 'Shareholder Passport & Entry Stamp',
      category: 'passport',
      status: 'verified',
      storageProvider: 'onedrive',
      storageUrl: 'https://onedrive.live.com/simplybiznest-oasis',
      expiryDate: '2030-04-12',
      verifiedByUid: uid,
      notes: 'High-resolution scan verified.',
    },
    {
      id: 'doc_04',
      leadId: 'lead_vz_01',
      companyName: 'Meridian Capital Partners',
      entityId: 'venturezone',
      title: 'Notarized Memorandum of Association',
      category: 'moa_aoa',
      status: 'verified',
      storageProvider: 'dropbox',
      storageUrl: 'https://dropbox.com/home/VentureZone/MeridianCapital',
      expiryDate: '2028-01-20',
      verifiedByUid: uid,
      notes: 'Dubai Courts e-notary seal confirmed.',
    },
    {
      id: 'doc_05',
      leadId: 'lead_vz_03',
      companyName: 'Dune Hospitality Holdings',
      entityId: 'venturezone',
      title: 'Corporate Bank KYC Compliance Pack',
      category: 'bank_kyc',
      status: 'expiring_soon',
      storageProvider: 'google_drive',
      storageUrl: 'https://drive.google.com/drive/folders/venturezone-dune',
      expiryDate: '2026-12-28',
      notes: 'Annual UBO refresh required within 26 days.',
    },
    {
      id: 'doc_06',
      leadId: 'lead_sbn_02',
      companyName: 'Cedar Advisory Group',
      entityId: 'simplybiznest',
      title: 'FTA Corporate Tax Registration',
      category: 'tax_vat',
      status: 'pending_review',
      storageProvider: 'onedrive',
      storageUrl: 'https://onedrive.live.com/simplybiznest-cedar',
      expiryDate: '2027-12-31',
      notes: 'TRN application queued with Accounting & Tax team.',
    },
  ];

  for (const d of docs) {
    opsBatch.set(doc(db, 'documents', d.id), {
      ...d,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const automations = [
    {
      id: 'auto_01',
      name: 'Instant Website Lead Welcome Sequence',
      entityId: 'simply-biz',
      trigger: 'lead_created',
      action: 'send_followup',
      channel: 'whatsapp',
      delayHours: 0,
      templateText: 'Marhaba {{contactName}}, thank you for contacting Simply Biz regarding {{serviceType}}.',
      enabled: true,
      executionCount: 142,
      lastRunAt: '2026-12-02 01:40',
    },
    {
      id: 'auto_02',
      name: 'KYC & Trade License Expiry Alert',
      entityId: 'venturezone',
      trigger: 'doc_expiring',
      action: 'push_alert',
      channel: 'push',
      delayHours: 1,
      templateText: 'Document expiring within 30 days for {{companyName}}. Assign PRO officer immediately.',
      enabled: true,
      executionCount: 38,
      lastRunAt: '2026-12-01 18:15',
    },
    {
      id: 'auto_03',
      name: 'Closed Won -> Xero & QuickBooks Sync',
      entityId: 'simplybiznest',
      trigger: 'deal_won',
      action: 'sync_accounting',
      channel: 'webhook',
      delayHours: 0,
      templateText: 'Automatically push closed deal invoice and VAT split to connected ledger.',
      enabled: true,
      executionCount: 64,
      lastRunAt: '2026-12-01 14:22',
    },
    {
      id: 'auto_04',
      name: 'Auto-Provision Client Vault Folder',
      entityId: 'venturezone',
      trigger: 'stage_changed',
      action: 'provision_drive',
      channel: 'webhook',
      delayHours: 0,
      templateText: 'Create Google Drive / Dropbox compliance folder when deal enters Discovery & KYC.',
      enabled: true,
      executionCount: 89,
      lastRunAt: '2026-12-02 00:50',
    },
  ];

  for (const rule of automations) {
    opsBatch.set(doc(db, 'automations', rule.id), {
      ...rule,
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
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const integrations = [
    {
      id: 'int_qb',
      name: 'QuickBooks Online UAE',
      provider: 'quickbooks',
      category: 'accounting',
      entityScope: 'simply-biz',
      status: 'connected',
      endpointUrl: '/api/sync/accounting',
      lastSyncAt: '2026-12-02 01:30',
      recordsSynced: 318,
    },
    {
      id: 'int_xero',
      name: 'Xero Multi-Entity Ledger',
      provider: 'xero',
      category: 'accounting',
      entityScope: 'venturezone',
      status: 'connected',
      endpointUrl: '/api/sync/accounting',
      lastSyncAt: '2026-12-02 01:12',
      recordsSynced: 204,
    },
    {
      id: 'int_zoho',
      name: 'Zoho Books FTA VAT',
      provider: 'zoho_books',
      category: 'accounting',
      entityScope: 'simplybiznest',
      status: 'connected',
      endpointUrl: '/api/sync/accounting',
      lastSyncAt: '2026-12-01 22:45',
      recordsSynced: 149,
    },
    {
      id: 'int_gdrive',
      name: 'Google Drive Compliance Vault',
      provider: 'google_drive',
      category: 'storage',
      entityScope: 'all',
      status: 'connected',
      endpointUrl: '/api/sync/storage',
      lastSyncAt: '2026-12-02 01:55',
      recordsSynced: 942,
    },
    {
      id: 'int_onedrive',
      name: 'Microsoft OneDrive Business',
      provider: 'onedrive',
      category: 'storage',
      entityScope: 'simplybiznest',
      status: 'connected',
      endpointUrl: '/api/sync/storage',
      lastSyncAt: '2026-12-01 19:20',
      recordsSynced: 410,
    },
    {
      id: 'int_dropbox',
      name: 'Dropbox Corporate Archive',
      provider: 'dropbox',
      category: 'storage',
      entityScope: 'venturezone',
      status: 'connected',
      endpointUrl: '/api/sync/storage',
      lastSyncAt: '2026-12-01 21:05',
      recordsSynced: 276,
    },
    {
      id: 'int_wh_sb',
      name: 'Simply Biz Website Lead Webhook',
      provider: 'webhook',
      category: 'webhook',
      entityScope: 'simply-biz',
      status: 'connected',
      endpointUrl: '/api/webhooks/leads/simply-biz',
      lastSyncAt: '2026-12-02 01:40',
      recordsSynced: 184,
    },
    {
      id: 'int_wh_sbn',
      name: 'SimplyBizNest Form Webhook',
      provider: 'webhook',
      category: 'webhook',
      entityScope: 'simplybiznest',
      status: 'connected',
      endpointUrl: '/api/webhooks/leads/simplybiznest',
      lastSyncAt: '2026-12-02 00:15',
      recordsSynced: 129,
    },
    {
      id: 'int_wh_vz',
      name: 'VentureZone UAE Inquiry Webhook',
      provider: 'webhook',
      category: 'webhook',
      entityScope: 'venturezone',
      status: 'connected',
      endpointUrl: '/api/webhooks/leads/venturezone',
      lastSyncAt: '2026-12-02 01:50',
      recordsSynced: 215,
    },
  ];

  for (const integ of integrations) {
    opsBatch.set(doc(db, 'integrations', integ.id), {
      ...integ,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const teamMembers = [
    {
      id: 'tm_owner_01',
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
    {
      id: 'tm_nadia_02',
      displayName: 'Nadia Haddad',
      role: 'entity_manager',
      department: 'Sales & Advisory',
      primaryEntityId: 'simply-biz',
      activeDealsCount: 14,
      closedRevenueAed: 164000,
      conversionRatePct: 38,
      avgResponseHours: 1.2,
      docsVerifiedCount: 28,
      active: true,
    },
    {
      id: 'tm_omar_03',
      displayName: 'Omar Farooq',
      role: 'sales_advisor',
      department: 'Sales & Advisory',
      primaryEntityId: 'simplybiznest',
      activeDealsCount: 11,
      closedRevenueAed: 112500,
      conversionRatePct: 35,
      avgResponseHours: 1.6,
      docsVerifiedCount: 19,
      active: true,
    },
    {
      id: 'tm_layla_04',
      displayName: 'Layla Al Suwaidi',
      role: 'pro_officer',
      department: 'PRO & Government',
      primaryEntityId: 'simply-biz',
      activeDealsCount: 16,
      closedRevenueAed: 89000,
      conversionRatePct: 52,
      avgResponseHours: 0.9,
      docsVerifiedCount: 74,
      active: true,
    },
    {
      id: 'tm_vikram_05',
      displayName: 'Vikram Nair',
      role: 'accountant',
      department: 'Accounting & Tax',
      primaryEntityId: 'simplybiznest',
      activeDealsCount: 7,
      closedRevenueAed: 78000,
      conversionRatePct: 49,
      avgResponseHours: 2.1,
      docsVerifiedCount: 41,
      active: true,
    },
  ];

  for (const tm of teamMembers) {
    opsBatch.set(doc(db, 'team_directory', tm.id), {
      ...tm,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  opsBatch.set(doc(db, 'notifications', 'notif_welcome_01'), {
    id: 'notif_welcome_01',
    recipientUid: uid,
    title: 'Multi-Entity CRM Synchronized',
    message: 'Simply Biz, SimplyBizNest, and VentureZone UAE pipelines and compliance vaults are live.',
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
