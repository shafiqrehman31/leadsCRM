import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { WifiOff } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IntegrationsView } from './components/IntegrationsView';
import { PipelineView } from './components/PipelineView';
import { NavSection, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { usePushNotifications } from './hooks/useNotifications';
import { useOnlineStatus } from './hooks/useOnlineStatus';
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
import { ensureUserAndWorkspaceSeed } from './lib/seedData';
import {
  BusinessEntity,
  Lead,
  PushNotificationItem,
  ROLE_PERMISSIONS,
  TeamDirectoryMember,
  UserPrivateProfile,
  UserRole,
} from './types/crm';

function WorkspaceApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [darkMode, setDarkMode] = useState(true);
  const [activeSection, setActiveSection] = useState<NavSection>('pipeline');
  const [selectedEntityId, setSelectedEntityId] = useState<string>('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickLeadSignal, setQuickLeadSignal] = useState(0);
  const [pipelineSourceFilter, setPipelineSourceFilter] = useState<'all' | 'google_ads' | 'organic'>('all');

  // Live Firestore collections (lean 3-website CRM)
  const [userProfile, setUserProfile] = useState<UserPrivateProfile | null>(null);
  const [entities, setEntities] = useState<BusinessEntity[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamDirectoryMember[]>([]);
  const [notifications, setNotifications] = useState<PushNotificationItem[]>([]);

  const isOnline = useOnlineStatus();
  const { permission, requestPermission, dispatchNotification, markAsRead } = usePushNotifications(
    user?.uid || null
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

  // Attach real-time Firestore listeners once authenticated and workspace seeded
  useEffect(() => {
    if (!authReady || !user || seeding) return;

    const isBootAdmin = (user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

    const scopedQuery = (colName: string, extraField?: string) => {
      const colRef = collection(db, colName);
      if (isBootAdmin) return colRef;
      if (extraField) {
        return query(colRef, where(extraField, '==', user.uid));
      }
      return query(colRef, where('ownerId', '==', user.uid));
    };

    const unsubs = [
      onSnapshot(
        doc(db, 'users', user.uid),
        (snap) => {
          if (snap.exists()) {
            setUserProfile(snap.data() as UserPrivateProfile);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}`)
      ),
      onSnapshot(
        scopedQuery('entities'),
        (snap) => {
          setEntities(snap.docs.map((d) => d.data() as BusinessEntity));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'entities')
      ),
      onSnapshot(
        scopedQuery('leads'),
        (snap) => {
          setLeads(snap.docs.map((d) => d.data() as Lead));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'leads')
      ),
      onSnapshot(
        scopedQuery('team_directory'),
        (snap) => {
          setTeamMembers(snap.docs.map((d) => d.data() as TeamDirectoryMember));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'team_directory')
      ),
      onSnapshot(
        scopedQuery('notifications', isBootAdmin ? undefined : 'recipientUid'),
        (snap) => {
          const items = snap.docs.map((d) => d.data() as PushNotificationItem);
          items.sort((a, b) => (a.read === b.read ? 0 : a.read ? 1 : -1));
          setNotifications(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      ),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, seeding]);

  // Drain pending external website / Google Ads webhook leads into Firestore
  useEffect(() => {
    if (!authReady || !user || seeding || entities.length === 0) return;

    let cancelled = false;
    const drainPending = async () => {
      try {
        const headers = await getAuthBearerHeader();
        const resp = await fetch('/api/webhooks/pending', { headers });
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as {
          items?: Array<{
            receiptId: string;
            entitySlug: string;
            normalizedLead: {
              companyName: string;
              contactName: string;
              email: string;
              phone: string;
              jurisdiction: string;
              serviceType: string;
              dealValueAed: number;
              sourceChannel: string;
              notes: string;
            };
          }>;
        };
        const items = data.items || [];
        if (items.length === 0) return;

        const ackIds: string[] = [];
        for (const item of items) {
          const entityObj = entities.find((e) => e.slug === item.entitySlug) || entities[0];
          if (!entityObj) continue;
          const leadId = `lead_${item.receiptId}`;
          await setDoc(doc(db, 'leads', leadId), {
            id: leadId,
            entityId: entityObj.id,
            entityName: entityObj.name,
            companyName: item.normalizedLead.companyName,
            contactName: item.normalizedLead.contactName,
            email: item.normalizedLead.email,
            phone: item.normalizedLead.phone,
            stage: 'new_lead',
            dealValueAed: item.normalizedLead.dealValueAed,
            jurisdiction: item.normalizedLead.jurisdiction,
            serviceType: item.normalizedLead.serviceType,
            sourceChannel: item.normalizedLead.sourceChannel,
            assignedToUid: user.uid,
            assignedToName: user.displayName || user.email || 'Advisor',
            department: 'Sales & Advisory',
            priority: 'high',
            nextFollowUpAt: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
            notes: item.normalizedLead.notes,
            ownerId: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          ackIds.push(item.receiptId);
          dispatchNotification({
            title: `New Website Lead: ${item.normalizedLead.companyName}`,
            message: `${item.normalizedLead.sourceChannel} -> ${entityObj.name}`,
            type: 'lead',
            entityId: entityObj.id,
          });
        }

        if (ackIds.length > 0) {
          await fetch('/api/webhooks/ack', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({ receiptIds: ackIds }),
          });
        }
      } catch {
        // Ignore transient network failures when offline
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
  }, [authReady, user, seeding, entities, dispatchNotification]);

  const effectiveRole: UserRole = useMemo(() => {
    if ((user?.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return 'super_admin';
    if (userProfile?.role && userProfile.role !== 'viewer') return userProfile.role;
    if (user && entities.some((e) => e.ownerId === user.uid)) return 'entity_manager';
    return userProfile?.role || 'viewer';
  }, [user, userProfile, entities]);

  const permissions = ROLE_PERMISSIONS[effectiveRole];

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
        entities={entities}
        selectedEntityId={selectedEntityId}
        onSelectEntity={setSelectedEntityId}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeSection={activeSection}
          userEmail={user.email || ''}
          userName={user.displayName || userProfile?.displayName || ''}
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

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto overflow-y-auto">
          {seeding && entities.length === 0 ? (
            <div className="space-y-4">
              <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800/60 animate-pulse" />
              <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800/60 animate-pulse" />
            </div>
          ) : (
            <>
              {activeSection === 'pipeline' && (
                <PipelineView
                  entities={entities}
                  leads={leads}
                  teamMembers={teamMembers}
                  selectedEntityId={selectedEntityId}
                  onSelectEntity={setSelectedEntityId}
                  userUid={user.uid}
                  userName={user.displayName || user.email || 'Advisor'}
                  canWrite={permissions.writeLeads}
                  isAdmin={effectiveRole === 'super_admin' || effectiveRole === 'entity_manager'}
                  openCreateModalSignal={quickLeadSignal}
                  initialSourceFilter={pipelineSourceFilter}
                  onNotify={dispatchNotification}
                />
              )}

              {activeSection === 'summary' && (
                <DashboardView
                  entities={entities}
                  leads={leads}
                  selectedEntityId={selectedEntityId}
                  onSelectEntity={setSelectedEntityId}
                  onOpenPipeline={(source) => {
                    setPipelineSourceFilter(source || 'all');
                    setActiveSection('pipeline');
                  }}
                  canExport={permissions.exportReports}
                />
              )}

              {activeSection === 'forms' && (
                <IntegrationsView
                  entities={entities}
                  leads={leads}
                  userUid={user.uid}
                  userName={user.displayName || user.email || 'Advisor'}
                  canManageIntegrations={permissions.manageIntegrations}
                  onNotify={dispatchNotification}
                  onOpenPipelineLeads={(entityId, source) => {
                    setSelectedEntityId(entityId);
                    setPipelineSourceFilter(source);
                    setActiveSection('pipeline');
                  }}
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
