import React, { useMemo, useState } from 'react';
import {
  Check,
  RefreshCw,
  Shield,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';
import {
  saveUserAccessGrant,
  syncWorkspaceAccessPermissionsDetailed,
} from '../lib/seedData';
import {
  AccessGrant,
  BusinessEntity,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  TeamDepartmentName,
  TeamDirectoryMember,
  UserPrivateProfile,
  UserRole,
} from '../types/crm';

interface TeamRBACViewProps {
  entities: BusinessEntity[];
  currentUserUid: string;
  currentUserEmail: string;
  currentUserName: string;
  effectiveRole: UserRole;
  allowedEntityIds: string[];
  canManageTeamRoles: boolean;
  isBootstrappedAdmin: boolean;
  usersList: UserPrivateProfile[];
  accessGrants: AccessGrant[];
  teamMembers: TeamDirectoryMember[];
  onRefreshWorkspace?: () => void;
}

const ROLE_OPTIONS: UserRole[] = [
  'super_admin',
  'entity_manager',
  'sales_advisor',
  'pro_officer',
  'accountant',
  'viewer',
];

const DEPARTMENT_OPTIONS: TeamDepartmentName[] = [
  'Executive',
  'Sales & Advisory',
  'PRO & Government',
  'Legal & Licensing',
  'Accounting & Tax',
];

export const TeamRBACView: React.FC<TeamRBACViewProps> = ({
  entities,
  currentUserUid,
  currentUserEmail,
  currentUserName,
  effectiveRole,
  allowedEntityIds,
  canManageTeamRoles,
  isBootstrappedAdmin,
  usersList,
  accessGrants,
  teamMembers,
  onRefreshWorkspace,
}) => {
  const [targetEmail, setTargetEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('sales_advisor');
  const [department, setDepartment] = useState<TeamDepartmentName>('Sales & Advisory');
  const [scopeAll, setScopeAll] = useState(true);
  const [selectedWebsites, setSelectedWebsites] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const combinedDirectory = useMemo(() => {
    const byEmail = new Map<
      string,
      {
        email: string;
        uid?: string;
        displayName: string;
        role: UserRole;
        department: TeamDepartmentName;
        allowedEntityIds: string[];
        status: 'active' | 'invited' | 'suspended' | 'unassigned';
      }
    >();

    for (const u of usersList) {
      const key = u.email.toLowerCase();
      const hasAccess =
        u.role !== 'viewer' || (Array.isArray(u.allowedEntityIds) && u.allowedEntityIds.length > 0);
      byEmail.set(key, {
        email: u.email,
        uid: u.uid,
        displayName: u.displayName,
        role: u.role,
        department: u.department,
        allowedEntityIds: u.allowedEntityIds || (u.role === 'super_admin' ? ['all'] : []),
        status: hasAccess ? 'active' : 'unassigned',
      });
    }

    for (const g of accessGrants) {
      const key = g.email.toLowerCase();
      const existing = byEmail.get(key);
      byEmail.set(key, {
        email: g.email,
        uid: existing?.uid || g.userUid,
        displayName: existing?.displayName || g.displayName,
        role: g.role,
        department: g.department,
        allowedEntityIds: g.allowedEntityIds,
        status: g.status === 'suspended' ? 'suspended' : existing?.uid || g.userUid ? 'active' : 'invited',
      });
    }

    return Array.from(byEmail.values());
  }, [usersList, accessGrants]);

  const handleToggleWebsite = (entId: string) => {
    setScopeAll(false);
    setSelectedWebsites((prev) =>
      prev.includes(entId) ? prev.filter((id) => id !== entId) : [...prev, entId]
    );
  };

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageTeamRoles) return;
    setSaving(true);
    setFeedback(null);
    try {
      const websites = scopeAll || selectedWebsites.length === 0 ? ['all'] : selectedWebsites;
      await saveUserAccessGrant({
        adminUid: currentUserUid,
        adminEmail: currentUserEmail,
        targetEmail,
        displayName,
        role,
        department,
        allowedEntityIds: websites,
        status: 'active',
      });
      setFeedback(
        `Access granted to ${targetEmail.trim().toLowerCase()} (${ROLE_LABELS[role]}). Existing leads and websites were synced automatically.`
      );
      setTargetEmail('');
      setDisplayName('');
      onRefreshWorkspace?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save access grant.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickRowUpdate = async (row: {
    email: string;
    uid?: string;
    displayName: string;
    role: UserRole;
    department: TeamDepartmentName;
    allowedEntityIds: string[];
    status: 'active' | 'invited' | 'suspended' | 'unassigned';
  }, nextRole: UserRole, nextEntities: string[], suspend?: boolean) => {
    if (!canManageTeamRoles) return;
    setSyncing(true);
    setFeedback(null);
    try {
      await saveUserAccessGrant({
        adminUid: currentUserUid,
        adminEmail: currentUserEmail,
        targetEmail: row.email,
        displayName: row.displayName,
        role: nextRole,
        department: row.department,
        allowedEntityIds: nextEntities,
        status: suspend ? 'suspended' : 'active',
        existingUserUid: row.uid,
      });
      setFeedback(
        suspend
          ? `Revoked CRM data access for ${row.email}.`
          : `Updated ${row.email} -> ${ROLE_LABELS[nextRole]} and synced workspace permissions.`
      );
      onRefreshWorkspace?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to update user role.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncAll = async () => {
    if (!canManageTeamRoles) return;
    setSyncing(true);
    setFeedback(null);
    try {
      const res = await syncWorkspaceAccessPermissionsDetailed(currentUserUid, currentUserEmail);
      if (res.failedDocs > 0) {
        setFeedback(
          `Synced ${res.updatedDocs} records, but ${res.failedDocs} record(s) failed (${res.lastError || 'permission/schema error'}).`
        );
      } else if (res.updatedDocs > 0) {
        setFeedback(
          `Synced permissions across ${res.updatedDocs} workspace records (${res.totalLeads} leads, ${res.totalEntities} websites). All authorized users can now view their assigned data.`
        );
      } else {
        setFeedback(
          `All ${res.totalLeads} leads and ${res.totalEntities} websites are already synchronized.`
        );
      }
      onRefreshWorkspace?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const myScopeLabel =
    allowedEntityIds.includes('all') || allowedEntityIds.length === 0
      ? 'All 3 Websites'
      : allowedEntityIds
          .map((id) => entities.find((e) => e.id === id)?.name || id)
          .join(', ');

  return (
    <div className="space-y-6">
      {/* Current User Access Summary */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Multi-Role Access Control (RBAC)
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Signed in as <span className="font-mono font-medium">{currentUserEmail}</span> ({currentUserName}) · Role:{' '}
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              {ROLE_LABELS[effectiveRole]}
            </span>{' '}
            · Scope: <span className="font-medium">{myScopeLabel}</span>
          </p>
        </div>

        {canManageTeamRoles && (
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Firebase Permissions'}</span>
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

      {/* Grant Access / Invite User Form (Super Admin Only) */}
      {canManageTeamRoles && (
        <form
          onSubmit={handleGrantSubmit}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Grant CRM Access &amp; Assign Role
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Enter a team member&apos;s Google email (whether they have signed in yet or not) and choose their role and website access. All matching leads and pipelines sync immediately.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="email"
              required
              value={targetEmail}
              onChange={(e) => setTargetEmail(e.target.value)}
              placeholder="teammate@company.com"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Full Name (e.g. Nadia Haddad)"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              aria-label="User role"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value as TeamDepartmentName)}
              aria-label="Department"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              {DEPARTMENT_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Website Access:</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scopeAll}
                  onChange={(e) => {
                    setScopeAll(e.target.checked);
                    if (e.target.checked) setSelectedWebsites([]);
                  }}
                  className="rounded border-slate-300 text-emerald-600"
                />
                <span className="text-slate-800 dark:text-slate-200 font-medium">All 3 Websites</span>
              </label>

              {entities.map((ent) => (
                <label key={ent.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!scopeAll && selectedWebsites.includes(ent.id)}
                    onChange={() => handleToggleWebsite(ent.id)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span className="text-slate-700 dark:text-slate-300">{ent.name}</span>
                </label>
              ))}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-medium disabled:opacity-60 whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Granting...' : 'Grant Access & Sync'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Signed-In Users & Access Grants Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {canManageTeamRoles ? 'Registered Users & Access Grants' : 'Team Directory & Advisors'}
            </h3>
          </div>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {canManageTeamRoles ? combinedDirectory.length : teamMembers.length} members
          </span>
        </div>

        {canManageTeamRoles ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">User</th>
                  <th className="py-3 px-4 font-medium">Access Status</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Websites</th>
                  {canManageTeamRoles && <th className="py-3 px-4 font-medium text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {combinedDirectory.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                      No users found yet.
                    </td>
                  </tr>
                ) : (
                  combinedDirectory.map((row) => {
                    const isSelf = row.email.toLowerCase() === currentUserEmail.toLowerCase();
                    const isRootOwner = row.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
                    const rowProtected = isSelf || (isRootOwner && !isBootstrappedAdmin);
                    const websiteLabel =
                      row.allowedEntityIds.includes('all')
                        ? 'All 3 Websites'
                        : row.allowedEntityIds.length === 0
                        ? 'None assigned'
                        : row.allowedEntityIds
                            .map((id) => entities.find((e) => e.id === id)?.name || id)
                            .join(', ');

                    return (
                      <tr key={row.email} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {row.displayName}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {row.email}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-semibold ${
                              row.status === 'active'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : row.status === 'invited'
                                ? 'text-sky-600 dark:text-sky-400'
                                : row.status === 'unassigned'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {row.status === 'active'
                              ? 'Active Data Access'
                              : row.status === 'invited'
                              ? 'Invited (Pending Login)'
                              : row.status === 'unassigned'
                              ? 'Signed In (No Data Access Yet)'
                              : 'Suspended'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {canManageTeamRoles && !rowProtected ? (
                            <select
                              value={row.role}
                              disabled={syncing}
                              onChange={(e) =>
                                handleQuickRowUpdate(
                                  row,
                                  e.target.value as UserRole,
                                  row.allowedEntityIds.length > 0 ? row.allowedEntityIds : ['all']
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white text-xs"
                            >
                              {ROLE_OPTIONS.map((r) => (
                                <option key={r} value={r}>
                                  {ROLE_LABELS[r]}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {ROLE_LABELS[row.role]}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {canManageTeamRoles && !rowProtected ? (
                            <select
                              value={
                                row.allowedEntityIds.includes('all')
                                  ? 'all'
                                  : row.allowedEntityIds[0] || 'none'
                              }
                              disabled={syncing}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === 'none') {
                                  handleQuickRowUpdate(row, 'viewer', [], true);
                                } else {
                                  handleQuickRowUpdate(
                                    row,
                                    row.role === 'viewer' ? 'sales_advisor' : row.role,
                                    [val]
                                  );
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white text-xs"
                            >
                              <option value="none">No Access (Assign Website...)</option>
                              <option value="all">All 3 Websites</option>
                              {entities.map((ent) => (
                                <option key={ent.id} value={ent.id}>
                                  {ent.name} Only
                                </option>
                              ))}
                            </select>
                          ) : (
                            websiteLabel
                          )}
                        </td>
                        {canManageTeamRoles && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {rowProtected ? (
                              <span className="text-[11px] text-slate-400">
                                {isRootOwner ? 'Primary Admin' : 'Current User'}
                              </span>
                            ) : row.status === 'unassigned' || row.status === 'suspended' ? (
                              <button
                                type="button"
                                disabled={syncing}
                                onClick={() =>
                                  handleQuickRowUpdate(
                                    row,
                                    row.role === 'viewer' ? 'sales_advisor' : row.role,
                                    row.allowedEntityIds.length > 0 ? row.allowedEntityIds : ['all']
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                              >
                                Grant Access
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={syncing}
                                onClick={() => handleQuickRowUpdate(row, 'viewer', [], true)}
                                className="px-2.5 py-1.5 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-medium"
                              >
                                Revoke
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
            {teamMembers.map((m) => (
              <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{m.displayName}</div>
                  <div className="text-slate-500 dark:text-slate-400">{m.department}</div>
                </div>
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {ROLE_LABELS[m.role]}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Role Permissions Matrix */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Role Permissions Matrix
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">Role</th>
                <th className="py-2.5 px-4 font-medium text-center">Edit Pipeline</th>
                <th className="py-2.5 px-4 font-medium text-center">Automations</th>
                <th className="py-2.5 px-4 font-medium text-center">Webhooks / Forms</th>
                <th className="py-2.5 px-4 font-medium text-center">Export CSV</th>
                <th className="py-2.5 px-4 font-medium text-center">Manage Roles</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {ROLE_OPTIONS.map((r) => {
                const p = ROLE_PERMISSIONS[r];
                const mark = (yes: boolean) => (
                  <span className={yes ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-400'}>
                    {yes ? 'Yes' : '—'}
                  </span>
                );
                return (
                  <tr key={r}>
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                      {ROLE_LABELS[r]}
                    </td>
                    <td className="py-2.5 px-4 text-center">{mark(p.writeLeads)}</td>
                    <td className="py-2.5 px-4 text-center">{mark(p.manageAutomations)}</td>
                    <td className="py-2.5 px-4 text-center">{mark(p.manageIntegrations)}</td>
                    <td className="py-2.5 px-4 text-center">{mark(p.exportReports)}</td>
                    <td className="py-2.5 px-4 text-center">{mark(p.manageTeamRoles)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
