import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { ShieldAlert, WifiOff } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { AutomationsView } from './components/AutomationsView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IntegrationsView } from './components/IntegrationsView';
import { PipelineView } from './components/PipelineView';
import { NavSection, Sidebar } from './components/Sidebar';
import { TeamRBACView } from './components/TeamRBACView';
import { TopBar } from './components/TopBar';
import { usePushNotifications } from './hooks/useNotifications';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { runMatchingAutomations } from './lib/automationEngine';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  getAuthBearerHeader,
  handleFirestoreError,
  OperationType,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  ensureUserAndWorkspaceSeed,
  syncWorkspaceAccessPermissionsDetailed,
} from './lib/seedData';
import {
  AccessGrant,
  AutomationRule,
  BusinessEntity,
  BusinessActivityOption,
  ComplianceDocument,
  EmailTemplate,
  FollowUpTask,
  Lead,
  LeadActivity,
  PreferredFreeZoneOption,
  PushNotificationItem,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  ServiceRequiredOption,
  TeamDirectoryMember,
  UserPrivateProfile,
  UserRole,
  VisasRequiredOption,
  generateLeadCode,
  normalizeJurisdictionForForm,
  resolveLeadTrackingCode,
  sanitizeId,
} from './types/crm';
import { logLeadActivity } from './lib/leadActivity';

function WorkspaceApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [darkMode, setDarkMode] = useState(true);
  const [activeSection, setActiveSection] = useState<NavSection>('pipeline');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickLeadSignal, setQuickLeadSignal] = useState(0);
  const [pipelineSourceFilter, setPipelineSourceFilter] = useState<'all' | 'google_ads' | 'organic'>('all');

  // Live Firestore collections
  const [userProfile, setUserProfile] = useState<UserPrivateProfile | null>(null);
  const [hasAdminRecord, setHasAdminRecord] = useState(false);
  const [myAccessGrant, setMyAccessGrant] = useState<AccessGrant | null>(null);
  const [entities, setEntities] = useState<BusinessEntity[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [automations, setAutomations] = useState<AutomationRule[]>([]);
  const [followups, setFollowups] = useState<FollowUpTask[]>([]);
  const [documents, setDocuments] = useState<ComplianceDocument[]>([]);
  const [leadActivities, setLeadActivities] = useState<LeadActivity[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamDirectoryMember[]>([]);
  const [notifications, setNotifications] = useState<PushNotificationItem[]>([]);
  const [usersList, setUsersList] = useState<UserPrivateProfile[]>([]);
  const [accessGrants, setAccessGrants] = useState<AccessGrant[]>([]);
  const [emailTemplates, setEmailTemplates] = useState<EmailTemplate[]>([]);
  const [webhookSyncError, setWebhookSyncError] = useState<string | null>(null);
  const [firestoreWarning, setFirestoreWarning] = useState<string | null>(null);
  const [leadsListenerSettled, setLeadsListenerSettled] = useState(false);

  const lastSyncSigRef = useRef<string>('');
  const lastTrackerSigRef = useRef<string>('');
  const drainingRef = useRef(false);
  const isBootAdmin = (user?.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
  const isSuperAdmin =
    isBootAdmin ||
    hasAdminRecord ||
    userProfile?.role === 'super_admin' ||
    (myAccessGrant?.role === 'super_admin' && myAccessGrant.status !== 'suspended');

  const isOnline = useOnlineStatus();
  const { permission, requestPermission, dispatchNotification, markAsRead } = usePushNotifications(
    user?.uid || null,
    isSuperAdmin
  );

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      lastSyncSigRef.current = '';
      setFirestoreWarning(null);
      setLeadsListenerSettled(false);
      setEntities([]);
      setLeads([]);
      setEmailTemplates([]);
      setUserProfile(null);
      setMyAccessGrant(null);
      setHasAdminRecord(false);
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && nextUser.email) {
        setSeeding(true);
        try {
          await ensureUserAndWorkspaceSeed(
            nextUser.uid,
            nextUser.displayName || nextUser.email.split('@')[0],
            nextUser.email
          );
        } finally {
          setSeeding(false);
        }
      }
    });
    return () => unsub();
  }, []);

  // Step 1: Subscribe to caller's own identity profile, admin record, and personal grant
  useEffect(() => {
    if (!authReady || !user || seeding) return;
    const uid = user.uid;
    const userEmail = user.email || '';
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            setUserProfile(snap.data() as UserPrivateProfile);
          }
        },
        (err) => {
          console.error('Firestore users GET error:', err);
          setFirestoreWarning(`Unable to read your user profile (${err.message}).`);
        }
      ),
      onSnapshot(
        doc(db, 'admins', uid),
        (snap) => {
          setHasAdminRecord(snap.exists());
        },
        () => {
          setHasAdminRecord(false);
        }
      )
    );

    if (userEmail) {
      const grantId = `grant_${sanitizeId(userEmail.toLowerCase())}`;
      unsubs.push(
        onSnapshot(
          doc(db, 'access_grants', grantId),
          (snap) => {
            if (snap.exists()) {
              setMyAccessGrant(snap.data() as AccessGrant);
            }
          },
          () => {}
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, seeding]);

  // Step 2: Attach real-time Firestore listeners once authenticated and role resolved
  useEffect(() => {
    if (!authReady || !user || seeding) return;

    const uid = user.uid;
    const userEmail = user.email || '';

    const mergeMaps = <T extends { id: string }>(
      setList: React.Dispatch<React.SetStateAction<T[]>>,
      ...maps: Array<Map<string, T>>
    ) => {
      const merged = new Map<string, T>();
      for (const m of maps) {
        m.forEach((v, k) => merged.set(k, v));
      }
      setList(Array.from(merged.values()));
    };

    const unsubs: Array<() => void> = [];

    if (isSuperAdmin) {
      unsubs.push(
        onSnapshot(
          collection(db, 'entities'),
          (snap) => setEntities(snap.docs.map((d) => ({ ...(d.data() as BusinessEntity), id: d.id }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'entities')
        ),
        onSnapshot(
          collection(db, 'leads'),
          (snap) => {
            setLeads(snap.docs.map((d) => d.data() as Lead));
            setLeadsListenerSettled(true);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'leads')
        ),
        onSnapshot(
          collection(db, 'automations'),
          (snap) => setAutomations(snap.docs.map((d) => d.data() as AutomationRule)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'automations')
        ),
        onSnapshot(
          collection(db, 'followups'),
          (snap) => setFollowups(snap.docs.map((d) => d.data() as FollowUpTask)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'followups')
        ),
        onSnapshot(
          collection(db, 'documents'),
          (snap) => setDocuments(snap.docs.map((d) => d.data() as ComplianceDocument)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'documents')
        ),
        onSnapshot(
          collection(db, 'lead_activities'),
          (snap) => setLeadActivities(snap.docs.map((d) => d.data() as LeadActivity)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'lead_activities')
        ),
        onSnapshot(
          collection(db, 'team_directory'),
          (snap) => setTeamMembers(snap.docs.map((d) => d.data() as TeamDirectoryMember)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'team_directory')
        ),
        onSnapshot(
          collection(db, 'notifications'),
          (snap) => {
            const items = snap.docs.map((d) => d.data() as PushNotificationItem);
            items.sort((a, b) => {
              if (a.read !== b.read) return a.read ? 1 : -1;
              const getMs = (n: PushNotificationItem) => {
                const ts = n.createdAt as unknown as { toMillis?: () => number; seconds?: number } | undefined;
                if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
                if (ts && typeof ts.seconds === 'number') return ts.seconds * 1000;
                const m = n.id.match(/(\d{12,14})/);
                return m?.[1] ? Number(m[1]) : 0;
              };
              return getMs(b) - getMs(a);
            });
            setNotifications(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
        ),
        onSnapshot(
          collection(db, 'users'),
          (snap) => setUsersList(snap.docs.map((d) => d.data() as UserPrivateProfile)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'users')
        ),
        onSnapshot(
          collection(db, 'access_grants'),
          (snap) => setAccessGrants(snap.docs.map((d) => d.data() as AccessGrant)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'access_grants')
        )
      );
    } else {
      // Authorized team members query via memberUids + memberEmails + ownerId + assignedToUid
      const entUidMap = new Map<string, BusinessEntity>();
      const entEmailMap = new Map<string, BusinessEntity>();
      const entOwnerMap = new Map<string, BusinessEntity>();
      const leadUidMap = new Map<string, Lead>();
      const leadEmailMap = new Map<string, Lead>();
      const leadAssignedMap = new Map<string, Lead>();
      const leadOwnerMap = new Map<string, Lead>();
      const autoUidMap = new Map<string, AutomationRule>();
      const autoEmailMap = new Map<string, AutomationRule>();
      const fuUidMap = new Map<string, FollowUpTask>();
      const fuAssignedMap = new Map<string, FollowUpTask>();
      const docUidMap = new Map<string, ComplianceDocument>();
      const docOwnerMap = new Map<string, ComplianceDocument>();
      const actUidMap = new Map<string, LeadActivity>();
      const actEmailMap = new Map<string, LeadActivity>();

      const syncLeadsMerged = () => {
        mergeMaps(setLeads, leadUidMap, leadEmailMap, leadAssignedMap, leadOwnerMap);
        setLeadsListenerSettled(true);
      };

      const onListenerError = (label: string) => (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`Firestore LIST warning (${label}):`, msg);
        setFirestoreWarning(`Firestore access check on "${label}": ${msg}`);
        if (label.startsWith('leads')) {
          setLeadsListenerSettled(true);
        }
      };

      unsubs.push(
        onSnapshot(
          query(collection(db, 'entities'), where('memberUids', 'array-contains', uid)),
          (snap) => {
            entUidMap.clear();
            snap.docs.forEach((d) => entUidMap.set(d.id, { ...(d.data() as BusinessEntity), id: d.id }));
            mergeMaps(setEntities, entUidMap, entEmailMap, entOwnerMap);
          },
          onListenerError('entities (memberUids)')
        ),
        onSnapshot(
          query(collection(db, 'entities'), where('ownerId', '==', uid)),
          (snap) => {
            entOwnerMap.clear();
            snap.docs.forEach((d) => entOwnerMap.set(d.id, { ...(d.data() as BusinessEntity), id: d.id }));
            mergeMaps(setEntities, entUidMap, entEmailMap, entOwnerMap);
          },
          onListenerError('entities (ownerId)')
        ),
        onSnapshot(
          query(collection(db, 'leads'), where('memberUids', 'array-contains', uid)),
          (snap) => {
            leadUidMap.clear();
            snap.docs.forEach((d) => leadUidMap.set(d.id, d.data() as Lead));
            syncLeadsMerged();
          },
          onListenerError('leads (memberUids)')
        ),
        onSnapshot(
          query(collection(db, 'leads'), where('assignedToUid', '==', uid)),
          (snap) => {
            leadAssignedMap.clear();
            snap.docs.forEach((d) => leadAssignedMap.set(d.id, d.data() as Lead));
            syncLeadsMerged();
          },
          onListenerError('leads (assignedToUid)')
        ),
        onSnapshot(
          query(collection(db, 'leads'), where('ownerId', '==', uid)),
          (snap) => {
            leadOwnerMap.clear();
            snap.docs.forEach((d) => leadOwnerMap.set(d.id, d.data() as Lead));
            syncLeadsMerged();
          },
          onListenerError('leads (ownerId)')
        ),
        onSnapshot(
          query(collection(db, 'automations'), where('memberUids', 'array-contains', uid)),
          (snap) => {
            autoUidMap.clear();
            snap.docs.forEach((d) => autoUidMap.set(d.id, d.data() as AutomationRule));
            mergeMaps(setAutomations, autoUidMap, autoEmailMap);
          },
          onListenerError('automations (memberUids)')
        ),
        onSnapshot(
          query(collection(db, 'team_directory'), where('memberUids', 'array-contains', uid)),
          (snap) => setTeamMembers(snap.docs.map((d) => d.data() as TeamDirectoryMember)),
          onListenerError('team_directory (memberUids)')
        ),
        onSnapshot(
          query(collection(db, 'followups'), where('memberUids', 'array-contains', uid)),
          (snap) => {
            fuUidMap.clear();
            snap.docs.forEach((d) => fuUidMap.set(d.id, d.data() as FollowUpTask));
            mergeMaps(setFollowups, fuUidMap, fuAssignedMap);
          },
          onListenerError('followups (memberUids)')
        ),
        onSnapshot(
          query(collection(db, 'followups'), where('assignedToUid', '==', uid)),
          (snap) => {
            fuAssignedMap.clear();
            snap.docs.forEach((d) => fuAssignedMap.set(d.id, d.data() as FollowUpTask));
            mergeMaps(setFollowups, fuUidMap, fuAssignedMap);
          },
          onListenerError('followups (assignedToUid)')
        ),
        onSnapshot(
          query(collection(db, 'documents'), where('memberUids', 'array-contains', uid)),
          (snap) => {
            docUidMap.clear();
            snap.docs.forEach((d) => docUidMap.set(d.id, d.data() as ComplianceDocument));
            mergeMaps(setDocuments, docUidMap, docOwnerMap);
          },
          onListenerError('documents (memberUids)')
        ),
        onSnapshot(
          query(collection(db, 'documents'), where('ownerId', '==', uid)),
          (snap) => {
            docOwnerMap.clear();
            snap.docs.forEach((d) => docOwnerMap.set(d.id, d.data() as ComplianceDocument));
            mergeMaps(setDocuments, docUidMap, docOwnerMap);
          },
          onListenerError('documents (ownerId)')
        ),
        onSnapshot(
          query(collection(db, 'lead_activities'), where('memberUids', 'array-contains', uid)),
          (snap) => {
            actUidMap.clear();
            snap.docs.forEach((d) => actUidMap.set(d.id, d.data() as LeadActivity));
            mergeMaps(setLeadActivities, actUidMap, actEmailMap);
          },
          onListenerError('lead_activities (memberUids)')
        ),
        onSnapshot(
          query(collection(db, 'notifications'), where('recipientUid', '==', uid)),
          (snap) => {
            const items = snap.docs.map((d) => d.data() as PushNotificationItem);
            items.sort((a, b) => {
              if (a.read !== b.read) return a.read ? 1 : -1;
              const getMs = (n: PushNotificationItem) => {
                const ts = n.createdAt as unknown as { toMillis?: () => number; seconds?: number } | undefined;
                if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
                if (ts && typeof ts.seconds === 'number') return ts.seconds * 1000;
                const m = n.id.match(/(\d{12,14})/);
                return m?.[1] ? Number(m[1]) : 0;
              };
              return getMs(b) - getMs(a);
            });
            setNotifications(items);
          },
          () => {}
        )
      );

      if (userEmail) {
        unsubs.push(
          onSnapshot(
            query(collection(db, 'access_grants'), where('email', '==', userEmail)),
            (snap) => {
              if (!snap.empty) {
                setMyAccessGrant(snap.docs[0].data() as AccessGrant);
              }
            },
            () => {}
          ),
          onSnapshot(
            query(collection(db, 'entities'), where('memberEmails', 'array-contains', userEmail)),
            (snap) => {
              entEmailMap.clear();
              snap.docs.forEach((d) => entEmailMap.set(d.id, { ...(d.data() as BusinessEntity), id: d.id }));
              mergeMaps(setEntities, entUidMap, entEmailMap, entOwnerMap);
            },
            onListenerError('entities (memberEmails)')
          ),
          onSnapshot(
            query(collection(db, 'leads'), where('memberEmails', 'array-contains', userEmail)),
            (snap) => {
              leadEmailMap.clear();
              snap.docs.forEach((d) => leadEmailMap.set(d.id, d.data() as Lead));
              syncLeadsMerged();
            },
            onListenerError('leads (memberEmails)')
          ),
          onSnapshot(
            query(collection(db, 'automations'), where('memberEmails', 'array-contains', userEmail)),
            (snap) => {
              autoEmailMap.clear();
              snap.docs.forEach((d) => autoEmailMap.set(d.id, d.data() as AutomationRule));
              mergeMaps(setAutomations, autoUidMap, autoEmailMap);
            },
            onListenerError('automations (memberEmails)')
          ),
          onSnapshot(
            query(collection(db, 'lead_activities'), where('memberEmails', 'array-contains', userEmail)),
            (snap) => {
              actEmailMap.clear();
              snap.docs.forEach((d) => actEmailMap.set(d.id, d.data() as LeadActivity));
              mergeMaps(setLeadActivities, actUidMap, actEmailMap);
            },
            onListenerError('lead_activities (memberEmails)')
          )
        );
      }
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, seeding, isSuperAdmin]);

  // Fallback for promoted Super Admins: allow direct doc(get) on known entities even before primary admin syncs
  const isPromotedAdmin = !isBootAdmin && isSuperAdmin;

  useEffect(() => {
    if (!authReady || !user || seeding || !isPromotedAdmin) return;
    const knownEntityIds = ['simply-biz', 'simplybiznest', 'venturezone'];
    const fallbackMap = new Map<string, BusinessEntity>();
    const unsubs = knownEntityIds.map((entId) =>
      onSnapshot(
        doc(db, 'entities', entId),
        (snap) => {
          if (snap.exists()) {
            fallbackMap.set(snap.id, { ...(snap.data() as BusinessEntity), id: snap.id });
            setEntities((prev) => {
              const merged = new Map<string, BusinessEntity>();
              prev.forEach((e) => merged.set(e.id, e));
              fallbackMap.forEach((e, id) => merged.set(id, e));
              return Array.from(merged.values());
            });
          }
        },
        () => {}
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, seeding, isPromotedAdmin]);

  // Auto-sync workspace permissions whenever a Super Admin opens CRM or users/grants update
  const triggerWorkspaceSync = useCallback(async () => {
    if (!user || !user.email || !isSuperAdmin) return;
    try {
      const res = await syncWorkspaceAccessPermissionsDetailed(user.uid, user.email);
      if (res.failedDocs > 0) {
        setFirestoreWarning(
          `Workspace sync updated ${res.updatedDocs} records, but ${res.failedDocs} failed (${res.lastError || 'check Firestore rules'}).`
        );
      }
    } catch (err) {
      console.error('Workspace access sync warning:', err);
    }
  }, [user, isSuperAdmin]);

  const adminSyncSignature = useMemo(() => {
    if (!isSuperAdmin || entities.length === 0) return '';
    const uSig = usersList
      .map((u) => `${u.uid}:${u.role}:${(u.allowedEntityIds || []).join(',')}`)
      .sort()
      .join(';');
    const gSig = accessGrants
      .map((g) => `${g.id}:${g.status}:${g.role}:${g.userUid || ''}:${(g.allowedEntityIds || []).join(',')}`)
      .sort()
      .join(';');
    return `${entities.length}|${leads.length}|${uSig}|${gSig}`;
  }, [isSuperAdmin, entities.length, leads.length, usersList, accessGrants]);

  useEffect(() => {
    if (!authReady || !user || seeding || !adminSyncSignature) return;
    if (lastSyncSigRef.current === adminSyncSignature) return;
    lastSyncSigRef.current = adminSyncSignature;
    const timer = setTimeout(() => {
      triggerWorkspaceSync();
    }, 500);
    return () => clearTimeout(timer);
  }, [authReady, user, seeding, adminSyncSignature, triggerWorkspaceSync]);

  const effectiveRole: UserRole = useMemo(() => {
    if (isSuperAdmin) return 'super_admin';
    if (userProfile?.role && userProfile.role !== 'viewer') return userProfile.role;
    if (myAccessGrant && myAccessGrant.status !== 'suspended') return myAccessGrant.role;
    if (user && entities.some((e) => e.ownerId === user.uid)) return 'entity_manager';
    return userProfile?.role || 'viewer';
  }, [isSuperAdmin, userProfile, myAccessGrant, user, entities]);

  const allowedEntityIds: string[] = useMemo(() => {
    if (effectiveRole === 'super_admin') return ['all'];
    if (userProfile?.allowedEntityIds && userProfile.allowedEntityIds.length > 0) {
      return userProfile.allowedEntityIds;
    }
    if (myAccessGrant?.allowedEntityIds && myAccessGrant.allowedEntityIds.length > 0) {
      return myAccessGrant.allowedEntityIds;
    }
    return entities.length > 0 ? ['all'] : [];
  }, [effectiveRole, userProfile, myAccessGrant, entities.length]);

  const scopedEntities = useMemo(() => {
    if (allowedEntityIds.includes('all') || allowedEntityIds.length === 0) return entities;
    return entities.filter((e) => allowedEntityIds.includes(e.id));
  }, [entities, allowedEntityIds]);

  const scopedLeads = useMemo(() => {
    if (allowedEntityIds.includes('all') || allowedEntityIds.length === 0) return leads;
    return leads.filter((l) => allowedEntityIds.includes(l.entityId));
  }, [leads, allowedEntityIds]);

  const permissions = ROLE_PERMISSIONS[effectiveRole];

  const superAdminEmails = useMemo(() => {
    const set = new Set<string>([BOOTSTRAPPED_ADMIN_EMAIL]);
    for (const ent of entities) {
      for (const em of ent.superAdminEmails || []) {
        if (em) set.add(em.toLowerCase());
      }
    }
    for (const u of usersList) {
      if (u.role === 'super_admin' && u.email) {
        set.add(u.email.toLowerCase());
      }
    }
    for (const g of accessGrants) {
      if (g.status !== 'suspended' && g.role === 'super_admin' && g.email) {
        set.add(g.email.toLowerCase());
      }
    }
    if (effectiveRole === 'super_admin' && user?.email) {
      set.add(user.email.toLowerCase());
    }
    return Array.from(set);
  }, [entities, usersList, accessGrants, effectiveRole, user?.email]);

  const realTeamMembers = useMemo(() => {
    const dummyIds = new Set(['tm_nadia_02', 'tm_omar_03', 'adv_nadia_02', 'adv_omar_03']);
    const dummyNames = new Set(['nadia haddad', 'omar farooq']);

    // Build canonical list by email from Team & Role (users + access_grants)
    const byEmail = new Map<string, TeamDirectoryMember>();

    for (const u of usersList) {
      const emailKey = (u.email || '').trim().toLowerCase();
      if (!emailKey) continue;
      const hasEntities = Array.isArray(u.allowedEntityIds) && u.allowedEntityIds.length > 0;
      if (u.role === 'viewer' && !hasEntities && emailKey !== BOOTSTRAPPED_ADMIN_EMAIL) continue;
      const cleanName = (u.displayName || emailKey.split('@')[0] || '').trim();
      if (!cleanName || dummyNames.has(cleanName.toLowerCase())) continue;

      byEmail.set(emailKey, {
        id: `tm_${sanitizeId(u.uid)}`,
        displayName: cleanName,
        role: u.role,
        department: u.department,
        primaryEntityId: u.allowedEntityIds?.[0] && u.allowedEntityIds[0] !== 'all' ? u.allowedEntityIds[0] : 'venturezone',
        activeDealsCount: 0,
        closedRevenueAed: 0,
        conversionRatePct: 0,
        avgResponseHours: 1,
        docsVerifiedCount: 0,
        active: true,
        ownerId: u.uid,
      });
    }

    for (const g of accessGrants) {
      const emailKey = (g.email || '').trim().toLowerCase();
      if (!emailKey) continue;
      if (g.status === 'suspended') {
        byEmail.delete(emailKey);
        continue;
      }
      const existing = byEmail.get(emailKey);
      const cleanName = (existing?.displayName || g.displayName || emailKey.split('@')[0] || '').trim();
      if (!cleanName || dummyNames.has(cleanName.toLowerCase())) continue;

      byEmail.set(emailKey, {
        id: existing?.id || (g.userUid ? `tm_${sanitizeId(g.userUid)}` : `tm_grant_${sanitizeId(emailKey)}`),
        displayName: cleanName,
        role: g.role,
        department: g.department,
        primaryEntityId: g.allowedEntityIds?.[0] && g.allowedEntityIds[0] !== 'all' ? g.allowedEntityIds[0] : 'venturezone',
        activeDealsCount: 0,
        closedRevenueAed: 0,
        conversionRatePct: 0,
        avgResponseHours: 1,
        docsVerifiedCount: 0,
        active: true,
        ownerId: existing?.ownerId || g.ownerId,
      });
    }

    if (byEmail.size > 0) {
      const selfEmailKey = (user?.email || '').trim().toLowerCase();
      if (user && selfEmailKey && !byEmail.has(selfEmailKey)) {
        const selfName = (userProfile?.displayName || user.displayName || selfEmailKey.split('@')[0] || '').trim();
        if (selfName && !dummyNames.has(selfName.toLowerCase())) {
          byEmail.set(selfEmailKey, {
            id: `tm_${sanitizeId(user.uid)}`,
            displayName: selfName,
            role: effectiveRole,
            department: userProfile?.department || 'Sales & Advisory',
            primaryEntityId: 'venturezone',
            activeDealsCount: 0,
            closedRevenueAed: 0,
            conversionRatePct: 0,
            avgResponseHours: 1,
            docsVerifiedCount: 0,
            active: true,
            ownerId: user.uid,
          });
        }
      }

      const byName = new Map<string, TeamDirectoryMember>();
      for (const m of byEmail.values()) {
        const nameKey = m.displayName.trim().toLowerCase();
        if (!byName.has(nameKey)) {
          byName.set(nameKey, m);
        }
      }
      return Array.from(byName.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
    }

    // Fallback for non-admin sessions where users/access_grants collections aren't listed:
    // rely on synced team_directory entries only (excluding legacy dummy entries)
    const fallbackByName = new Map<string, TeamDirectoryMember>();
    for (const tm of teamMembers) {
      if (!tm.active) continue;
      const cleanName = (tm.displayName || '').trim();
      const nameKey = cleanName.toLowerCase();
      if (!cleanName || dummyIds.has(tm.id) || dummyNames.has(nameKey)) continue;
      if (!fallbackByName.has(nameKey)) {
        fallbackByName.set(nameKey, { ...tm, displayName: cleanName });
      }
    }

    if (user) {
      const selfName = (userProfile?.displayName || user.displayName || user.email?.split('@')[0] || '').trim();
      const selfKey = selfName.toLowerCase();
      if (selfName && !dummyNames.has(selfKey) && !fallbackByName.has(selfKey)) {
        fallbackByName.set(selfKey, {
          id: `tm_${sanitizeId(user.uid)}`,
          displayName: selfName,
          role: effectiveRole,
          department: userProfile?.department || 'Sales & Advisory',
          primaryEntityId: 'venturezone',
          activeDealsCount: 0,
          closedRevenueAed: 0,
          conversionRatePct: 0,
          avgResponseHours: 1,
          docsVerifiedCount: 0,
          active: true,
          ownerId: user.uid,
        });
      }
    }

    return Array.from(fallbackByName.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [teamMembers, usersList, accessGrants, user, userProfile, effectiveRole]);

  // Subscribe to custom email templates
  useEffect(() => {
    if (!authReady || !user || seeding) return;
    if (isSuperAdmin || permissions.writeLeads) {
      const unsub = onSnapshot(
        collection(db, 'email_templates'),
        (snap) => setEmailTemplates(snap.docs.map((d) => d.data() as EmailTemplate)),
        () => {}
      );
      return () => unsub();
    }
    const unsub = onSnapshot(
      query(collection(db, 'email_templates'), where('memberUids', 'array-contains', user.uid)),
      (snap) => setEmailTemplates(snap.docs.map((d) => d.data() as EmailTemplate)),
      () => {}
    );
    return () => unsub();
  }, [authReady, user, seeding, isSuperAdmin, permissions.writeLeads]);

  // Sync lead pipeline stages to Live Application Progress Tracker API (debounced)
  useEffect(() => {
    if (!authReady || !user || seeding || scopedLeads.length === 0) return;

    const payloadItems = scopedLeads.slice(0, 250).map((l) => ({
      id: l.id,
      leadCode: resolveLeadTrackingCode(l),
      entityId: l.entityId,
      entityName: l.entityName,
      companyName: l.companyName,
      serviceRequired: l.serviceRequired || l.serviceType || 'Company Formation',
      jurisdiction: l.jurisdiction,
      stage: l.stage,
      formationStatus: l.formationStatus || '',
      dealValueAed: l.dealValueAed,
    }));
    const sig = JSON.stringify(payloadItems.map((i) => `${i.leadCode}:${i.stage}:${i.formationStatus}`));
    if (sig === lastTrackerSigRef.current) return;

    const timer = setTimeout(async () => {
      try {
        const headers = await getAuthBearerHeader();
        const resp = await fetch('/api/tracker/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ syncWebsites: false, items: payloadItems }),
        });
        if (resp.ok) {
          lastTrackerSigRef.current = sig;
        }
      } catch {
        // Non-blocking background sync
      }
    }, 900);

    return () => clearTimeout(timer);
  }, [authReady, user, seeding, scopedLeads]);

  // Drain pending external website / Google Ads webhook leads into Firestore + execute automations
  useEffect(() => {
    if (!authReady || !user || seeding || scopedEntities.length === 0 || !permissions.writeLeads) return;

    let cancelled = false;
    const drainPending = async () => {
      if (drainingRef.current) return;
      drainingRef.current = true;
      try {
        const headers = await getAuthBearerHeader();
        const resp = await fetch('/api/webhooks/pending', { headers });
        if (!resp.ok) {
          if (!cancelled && resp.status === 401) {
            setWebhookSyncError('Webhook queue auth check returned 401 — verify Vercel deployment & Firebase config.');
          }
          return;
        }
        if (cancelled) return;
        setWebhookSyncError(null);
        const data = (await resp.json()) as {
          items?: Array<{
            receiptId: string;
            receivedAt?: string;
            entitySlug: string;
            normalizedLead: {
              leadCode?: string;
              companyName: string;
              contactName: string;
              email: string;
              phone: string;
              jurisdiction: string;
              serviceType: string;
              dealValueAed: number;
              sourceChannel: string;
              notes: string;
              visasRequired?: string;
              preferredFreeZone?: string;
              businessActivity?: string;
              serviceRequired?: string;
            };
          }>;
        };
        const items = data.items || [];
        if (items.length === 0) return;

        const ackIds: string[] = [];
        const safeStr = (val: unknown, fallback: string, minLen: number, maxLen: number) => {
          const s = typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
          return s.length >= minLen ? s : fallback;
        };

        for (const item of items) {
          try {
            const entityObj =
              scopedEntities.find((e) => e.slug === item.entitySlug) || scopedEntities[0];
            if (!entityObj) continue;
            const parsedReceivedMs = item.receivedAt ? Date.parse(item.receivedAt) : NaN;
            const fallbackTs = Number.isFinite(parsedReceivedMs) ? parsedReceivedMs : Date.now();
            const leadId = /\d{12,14}/.test(item.receiptId)
              ? `lead_${item.receiptId}`
              : `lead_${fallbackTs}_${item.receiptId}`;
            const memberUids = Array.from(
              new Set([...(entityObj.memberUids || []), user.uid].filter((v) => typeof v === 'string' && v.trim().length > 0))
            )
              .map((v) => v.trim().slice(0, 128))
              .slice(0, 30);
            const memberEmails = Array.from(
              new Set(
                [
                  ...(entityObj.memberEmails || []),
                  user.email || '',
                  user.email ? user.email.toLowerCase() : '',
                ].filter((v) => typeof v === 'string' && v.trim().length > 0)
              )
            )
              .map((v) => v.trim().slice(0, 160))
              .slice(0, 30);

            const assigneeName = safeStr(user.displayName || user.email, 'Advisor', 2, 120);
            const dealNum = Number(item.normalizedLead.dealValueAed);
            const leadCode =
              item.normalizedLead.leadCode?.slice(0, 40) ||
              generateLeadCode(entityObj.id, item.receiptId);

            const newLead: Lead = {
              id: leadId,
              leadCode,
              entityId: entityObj.id,
              entityName: safeStr(entityObj.name, 'VentureZone UAE', 2, 100),
              companyName: safeStr(item.normalizedLead.companyName, 'Website Inquiry', 1, 140),
              contactName: safeStr(item.normalizedLead.contactName, 'Website Visitor', 1, 120),
              email: safeStr(item.normalizedLead.email, 'not-provided@website-form.local', 3, 160),
              phone: safeStr(item.normalizedLead.phone, 'Not provided', 3, 40),
              stage: 'new_lead',
              dealValueAed: Number.isFinite(dealNum) && dealNum >= 0 && dealNum <= 100000000 ? dealNum : 28500,
              jurisdiction: normalizeJurisdictionForForm(item.normalizedLead.jurisdiction),
              serviceType: safeStr(item.normalizedLead.serviceType, 'Company Formation', 2, 120),
              sourceChannel: safeStr(item.normalizedLead.sourceChannel, 'Organic · Website', 2, 80),
              assignedToUid: user.uid,
              assignedToName: assigneeName,
              department: 'Sales & Advisory',
              priority: 'high',
              leadTemperature: 'Warm',
              nextFollowUpAt: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
              notes: (item.normalizedLead.notes || '').slice(0, 2000),
              ...(item.normalizedLead.visasRequired
                ? { visasRequired: item.normalizedLead.visasRequired as VisasRequiredOption }
                : {}),
              ...(item.normalizedLead.preferredFreeZone
                ? { preferredFreeZone: item.normalizedLead.preferredFreeZone as PreferredFreeZoneOption }
                : {}),
              ...(item.normalizedLead.businessActivity
                ? { businessActivity: item.normalizedLead.businessActivity as BusinessActivityOption }
                : {}),
              ...(item.normalizedLead.serviceRequired
                ? { serviceRequired: item.normalizedLead.serviceRequired as ServiceRequiredOption }
                : {}),
              memberUids,
              memberEmails,
              ownerId: user.uid,
            };

            await setDoc(doc(db, 'leads', leadId), {
              ...newLead,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await logLeadActivity({
              lead: newLead,
              actorUid: user.uid,
              actorName: assigneeName,
              actorEmail: user.email || 'crm@simply-biz.com',
              actionType: 'lead_created',
              summary: `Captured web lead ${leadCode} from ${entityObj.name}`,
              details: `Source: ${newLead.sourceChannel}`,
            });
            ackIds.push(item.receiptId);
            dispatchNotification({
              title: `New Website Lead (${leadCode}): ${newLead.contactName}`,
              message: `${newLead.companyName} · ${newLead.sourceChannel} -> ${entityObj.name}`,
              type: 'lead',
              entityId: entityObj.id,
            });

            runMatchingAutomations({
              trigger: 'lead_created',
              lead: newLead,
              automations,
              entities: scopedEntities,
              actorUid: user.uid,
              onNotify: dispatchNotification,
            });
          } catch (itemErr) {
            console.error('Failed saving pending webhook lead to Firestore:', item.receiptId, itemErr);
            if (!cancelled) {
              setWebhookSyncError(
                `Lead ${item.receiptId} could not be saved to Firestore (${itemErr instanceof Error ? itemErr.message : 'permission or validation error'}).`
              );
            }
          }
        }

        if (ackIds.length > 0) {
          await fetch('/api/webhooks/ack', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({ receiptIds: ackIds }),
          });
        }
      } catch (err) {
        console.error('Webhook pending drain error:', err);
      } finally {
        drainingRef.current = false;
      }
    };

    drainPending();
    const timer = setInterval(drainPending, 5000);
    const onFocus = () => {
      drainPending();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [authReady, user, seeding, scopedEntities, permissions.writeLeads, automations, dispatchNotification]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] flex items-center justify-center">
        <div className="text-sm text-slate-500 dark:text-slate-400">Loading Emirates CRM...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeSection={activeSection}
          userEmail={user.email || ''}
          userName={user.displayName || userProfile?.displayName || ''}
          roleLabel={ROLE_LABELS[effectiveRole]}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenQuickLead={() => {
            setActiveSection('pipeline');
            setQuickLeadSignal((n) => n + 1);
          }}
          canWriteLeads={permissions.writeLeads}
          notifications={notifications}
          pushPermission={permission}
          onRequestPushPermission={requestPermission}
          onMarkNotificationRead={markAsRead}
          onSignOut={signOutUser}
        />

        {!isOnline && (
          <div className="px-6 py-2 bg-amber-500/15 border-b border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-medium flex items-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>Offline Mode — Displaying cached deals. Updates sync automatically on reconnect.</span>
          </div>
        )}

        {webhookSyncError && (
          <div className="px-6 py-2 bg-rose-500/15 border-b border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{webhookSyncError}</span>
            </div>
            <button
              type="button"
              onClick={() => setWebhookSyncError(null)}
              className="text-xs underline hover:no-underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {firestoreWarning && (
          <div className="px-6 py-2 bg-amber-500/15 border-b border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{firestoreWarning}</span>
            </div>
            <button
              type="button"
              onClick={() => setFirestoreWarning(null)}
              className="text-xs underline hover:no-underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {!isSuperAdmin && leadsListenerSettled && scopedEntities.length > 0 && scopedLeads.length === 0 && !firestoreWarning && (
          <div className="px-6 py-2 bg-sky-500/10 border-b border-sky-500/30 text-sky-800 dark:text-sky-300 text-xs flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>
              Websites loaded for <span className="font-mono font-semibold">{user.email}</span>, and 0 leads are currently synced to your account. Ask a Super Admin to open <strong>Team &amp; Roles</strong> and click <strong>Sync Firebase Permissions</strong> to share all existing leads.
            </span>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto overflow-y-auto">
          {seeding && scopedEntities.length === 0 ? (
            <div className="space-y-4">
              <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800/60 animate-pulse" />
              <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800/60 animate-pulse" />
            </div>
          ) : !isSuperAdmin && scopedEntities.length === 0 ? (
            <div className="max-w-xl mx-auto mt-10 rounded-xl border border-amber-500/40 bg-white dark:bg-[#111827] p-6 space-y-3">
              <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <h2 className="text-base font-semibold">Workspace Access Sync Required</h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Signed in as <span className="font-mono font-semibold">{user.email}</span> (Role:{' '}
                <span className="font-semibold">{ROLE_LABELS[effectiveRole]}</span>). No websites or leads are synced to your account yet.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Ask a Super Admin to open <strong>Team &amp; Roles</strong> and assign your website access (or click{' '}
                <strong>Sync Firebase Permissions</strong>). Data will appear here immediately once synced.
              </p>
            </div>
          ) : (
            <>
              {activeSection === 'pipeline' && (
                <PipelineView
                  entities={scopedEntities}
                  leads={scopedLeads}
                  automations={automations}
                  teamMembers={realTeamMembers}
                  followups={followups}
                  documents={documents}
                  leadActivities={leadActivities}
                  emailTemplates={emailTemplates}
                  userUid={user.uid}
                  userEmail={user.email || ''}
                  userName={user.displayName || user.email || 'Advisor'}
                  canWrite={permissions.writeLeads}
                  isAdmin={effectiveRole === 'super_admin' || effectiveRole === 'entity_manager'}
                  isSuperAdmin={effectiveRole === 'super_admin'}
                  superAdminEmails={superAdminEmails}
                  openCreateModalSignal={quickLeadSignal}
                  initialSourceFilter={pipelineSourceFilter}
                  onNotify={dispatchNotification}
                />
              )}

              {activeSection === 'summary' && (
                <DashboardView
                  entities={scopedEntities}
                  leads={scopedLeads}
                  onOpenPipeline={(source) => {
                    setPipelineSourceFilter(source || 'all');
                    setActiveSection('pipeline');
                  }}
                  canExport={effectiveRole === 'super_admin' && permissions.exportReports}
                />
              )}

              {activeSection === 'forms' && (
                <IntegrationsView
                  entities={scopedEntities}
                  leads={scopedLeads}
                  userUid={user.uid}
                  userEmail={user.email || ''}
                  userName={user.displayName || user.email || 'Advisor'}
                  canManageIntegrations={permissions.manageIntegrations}
                  onNotify={dispatchNotification}
                  onOpenPipelineLeads={(_entityId, source) => {
                    setPipelineSourceFilter(source);
                    setActiveSection('pipeline');
                  }}
                />
              )}

              {activeSection === 'automations' && (
                <AutomationsView
                  entities={scopedEntities}
                  automations={automations}
                  leads={scopedLeads}
                  teamMembers={realTeamMembers}
                  selectedEntityId="all"
                  userUid={user.uid}
                  canManageAutomations={permissions.manageAutomations}
                  onNotify={dispatchNotification}
                />
              )}

              {activeSection === 'team' && (
                <TeamRBACView
                  entities={scopedEntities}
                  currentUserUid={user.uid}
                  currentUserEmail={user.email || ''}
                  currentUserName={user.displayName || userProfile?.displayName || ''}
                  effectiveRole={effectiveRole}
                  allowedEntityIds={allowedEntityIds}
                  canManageTeamRoles={permissions.manageTeamRoles && isSuperAdmin}
                  isBootstrappedAdmin={isBootAdmin}
                  usersList={usersList}
                  accessGrants={accessGrants}
                  teamMembers={realTeamMembers}
                  onRefreshWorkspace={triggerWorkspaceSync}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
