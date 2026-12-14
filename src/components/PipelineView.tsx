import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  History,
  Kanban,
  List,
  Mail,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { runMatchingAutomations } from '../lib/automationEngine';
import { db, getAuthBearerHeader, handleFirestoreError, OperationType } from '../lib/firebase';
import { logLeadActivity } from '../lib/leadActivity';
import {
  AutomationRule,
  BusinessEntity,
  ComplianceDocument,
  EmailTemplate,
  FollowUpTask,
  Lead,
  LeadActivity,
  LeadStage,
  PIPELINE_STAGES,
  TeamDirectoryMember,
  classifyLeadSource,
  formatAed,
  normalizeLeadStage,
  resolveLeadTrackingCode,
} from '../types/crm';
import { CreateLeadModal } from './CreateLeadModal';
import {
  LeadCommsTab,
  LeadDetailsFormTab,
  LeadFormationDocsTab,
  LeadHistoryTab,
  LeadTasksTab,
} from './LeadDrawerModules';

interface PipelineViewProps {
  entities: BusinessEntity[];
  leads: Lead[];
  automations: AutomationRule[];
  teamMembers: TeamDirectoryMember[];
  followups: FollowUpTask[];
  documents: ComplianceDocument[];
  leadActivities: LeadActivity[];
  emailTemplates?: EmailTemplate[];
  userUid: string;
  userEmail?: string;
  userName: string;
  canWrite: boolean;
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  superAdminEmails?: string[];
  openCreateModalSignal: number;
  initialSourceFilter?: 'all' | 'google_ads' | 'organic';
  onNotify: (params: { title: string; message: string; type: 'lead' | 'automation' | 'sync' | 'document'; entityId: string }) => void;
}

type DrawerTab = 'details' | 'tasks' | 'docs' | 'comms' | 'history';

function getWebsiteHost(entity?: BusinessEntity, fallbackSlug?: string): string {
  if (entity?.websiteUrl) {
    return entity.websiteUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  }
  if (fallbackSlug === 'venturezone') return 'venturezoneuae.com';
  if (fallbackSlug === 'simply-biz') return 'simply-biz.com';
  if (fallbackSlug === 'simplybiznest') return 'simplybiznest.com';
  return 'website';
}

function parseLeadReference(lead: Lead, entities: BusinessEntity[]): {
  sourceType: 'google_ads' | 'organic';
  label: string;
  pageRef: string;
  fullUrl: string;
  campaign: string;
  referrer: string;
} {
  const sourceType = classifyLeadSource(lead.sourceChannel);
  const entity = entities.find((e) => e.id === lead.entityId);
  const fallbackHost = getWebsiteHost(entity, lead.entityId);

  const notes = lead.notes || '';
  const formPageMatch = notes.match(/Form Page:\s*(https?:\/\/[^\s|\n]+)/i);
  const campaignMatch = notes.match(/campaign=([^\s|\n]+)/i);
  const referrerMatch = notes.match(/Referrer:\s*([^\s|\n]+)/i);

  let pageRef = '';
  if (lead.sourceChannel && lead.sourceChannel.includes('·')) {
    pageRef = lead.sourceChannel.split('·').slice(1).join('·').trim();
  } else if (formPageMatch?.[1]) {
    pageRef = formPageMatch[1].replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  } else {
    pageRef = fallbackHost;
  }

  const fullUrl =
    formPageMatch?.[1] ||
    (pageRef.startsWith('http') ? pageRef : `https://${pageRef}`);

  return {
    sourceType,
    label: sourceType === 'google_ads' ? 'Google Ads' : 'Organic',
    pageRef,
    fullUrl,
    campaign: campaignMatch?.[1] || '',
    referrer: referrerMatch?.[1] || '',
  };
}

function getLeadSortTimeMs(lead: Lead): number {
  const parseTs = (val: unknown): number => {
    if (!val) return 0;
    if (val instanceof Date) {
      const ms = val.getTime();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
    if (typeof val === 'object' && val !== null) {
      const maybe = val as { toMillis?: () => number; seconds?: number; _seconds?: number };
      if (typeof maybe.toMillis === 'function') {
        const ms = maybe.toMillis();
        if (Number.isFinite(ms)) return ms;
      }
      const secs = typeof maybe.seconds === 'number' ? maybe.seconds : maybe._seconds;
      if (typeof secs === 'number' && Number.isFinite(secs)) {
        return secs * 1000;
      }
    }
    if (typeof val === 'string') {
      const parsed = Date.parse(val);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  };

  const created = parseTs(lead.createdAt);
  if (created > 0) return created;
  const updated = parseTs(lead.updatedAt);
  if (updated > 0) return updated;

  const idMatch = lead.id.match(/(\d{12,14})/);
  if (idMatch?.[1]) {
    const num = Number(idMatch[1]);
    if (Number.isFinite(num)) return num;
  }
  return 0;
}

function formatLeadSecondaryLabel(lead: Lead): string {
  const activity = (lead.businessActivity || '').trim();
  const company = (lead.companyName || '').trim();
  const contact = (lead.contactName || '').trim().toLowerCase();
  const genericInquiry = contact ? `${contact} inquiry` : '';

  if (company && (!genericInquiry || company.toLowerCase() !== genericInquiry)) {
    if (activity && !company.toLowerCase().includes(activity.toLowerCase())) {
      return `${company} · ${activity}`;
    }
    return company;
  }
  return activity || company || 'Website Inquiry';
}

export const PipelineView: React.FC<PipelineViewProps> = ({
  entities,
  leads,
  automations,
  teamMembers,
  followups,
  documents,
  leadActivities,
  emailTemplates = [],
  userUid,
  userEmail = '',
  userName,
  canWrite,
  isAdmin,
  isSuperAdmin = false,
  superAdminEmails = [],
  openCreateModalSignal,
  initialSourceFilter = 'all',
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'google_ads' | 'organic'>(initialSourceFilter);
  const [activeLead, setActiveLead] = useState<Lead | null>(null);
  const [activeTab, setActiveTab] = useState<DrawerTab>('details');
  const [createOpen, setCreateOpen] = useState(false);
  const [savedBanner, setSavedBanner] = useState<Lead | null>(null);
  const [leadToDelete, setLeadToDelete] = useState<Lead | null>(null);
  const [deletingLead, setDeletingLead] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pipelineBanner, setPipelineBanner] = useState<string | null>(null);
  const [copiedTrackingCode, setCopiedTrackingCode] = useState(false);
  const [syncingTrackerLead, setSyncingTrackerLead] = useState(false);
  const [trackerSyncNote, setTrackerSyncNote] = useState<string | null>(null);

  // Drag & drop state
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<LeadStage | null>(null);

  React.useEffect(() => {
    setSourceFilter(initialSourceFilter);
  }, [initialSourceFilter]);

  React.useEffect(() => {
    if (openCreateModalSignal > 0 && canWrite) {
      setCreateOpen(true);
    }
  }, [openCreateModalSignal, canWrite]);

  // Keep activeLead synced if Firestore updates externally
  React.useEffect(() => {
    if (!activeLead) return;
    const latest = leads.find((l) => l.id === activeLead.id);
    if (latest) {
      setActiveLead(latest);
    }
  }, [leads, activeLead?.id]);

  const sourceCounts = useMemo(() => {
    let googleAds = 0;
    let organic = 0;
    for (const l of leads) {
      if (classifyLeadSource(l.sourceChannel) === 'google_ads') googleAds += 1;
      else organic += 1;
    }
    return { all: leads.length, googleAds, organic };
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = leads.filter((l) => {
      const kind = classifyLeadSource(l.sourceChannel);
      if (sourceFilter !== 'all' && kind !== sourceFilter) return false;
      if (!q) return true;
      return (
        (l.leadCode || '').toLowerCase().includes(q) ||
        l.companyName.toLowerCase().includes(q) ||
        l.contactName.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        l.entityName.toLowerCase().includes(q) ||
        l.sourceChannel.toLowerCase().includes(q) ||
        (l.serviceRequired || '').toLowerCase().includes(q) ||
        (l.notes || '').toLowerCase().includes(q)
      );
    });
    return [...matched].sort((a, b) => {
      const diff = getLeadSortTimeMs(b) - getLeadSortTimeMs(a);
      if (diff !== 0) return diff;
      return b.id.localeCompare(a.id);
    });
  }, [leads, sourceFilter, searchQuery]);

  const isLeadLocked = (lead: Lead): boolean => {
    const norm = normalizeLeadStage(lead.stage);
    return norm === 'license_issued' && !isAdmin;
  };

  const handleOpenLead = (lead: Lead, tab: DrawerTab = 'details') => {
    setActiveLead(lead);
    setActiveTab(tab);
    setTrackerSyncNote(null);
  };

  const syncLeadWithLiveWebsite = async (
    targetLead: Lead,
    stageToSync: LeadStage,
    headers: Record<string, string>
  ): Promise<string> => {
    const trackingCode = resolveLeadTrackingCode(targetLead);
    const stageLabel = PIPELINE_STAGES.find((s) => s.id === stageToSync)?.label || stageToSync;

    try {
      const resp = await fetch('/api/tracker/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          syncWebsites: true,
          items: [
            {
              id: targetLead.id,
              leadCode: trackingCode,
              entityId: targetLead.entityId,
              entityName: targetLead.entityName,
              companyName: targetLead.companyName,
              serviceRequired: targetLead.serviceRequired || targetLead.serviceType || 'Company Formation',
              jurisdiction: targetLead.jurisdiction,
              stage: stageToSync,
              formationStatus: targetLead.formationStatus || '',
              email: targetLead.email,
              dealValueAed: targetLead.dealValueAed,
            },
          ],
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        websiteSyncResults?: Array<{
          website?: string;
          synced?: boolean;
          websiteTrackingCode?: string;
          statusWritten?: string;
          error?: string;
        }>;
        error?: string;
      };

      if (!resp.ok) {
        return `Tracker sync failed (${data.error || `HTTP ${resp.status}`}).`;
      }

      const wRes = data.websiteSyncResults?.[0];
      if (
        wRes?.websiteTrackingCode &&
        wRes.websiteTrackingCode !== targetLead.leadCode &&
        /^[a-zA-Z0-9_-]{2,40}$/.test(wRes.websiteTrackingCode)
      ) {
        await updateDoc(doc(db, 'leads', targetLead.id), {
          leadCode: wRes.websiteTrackingCode,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        const updatedWithCode: Lead = { ...targetLead, stage: stageToSync, leadCode: wRes.websiteTrackingCode };
        if (activeLead?.id === targetLead.id) {
          setActiveLead(updatedWithCode);
        }
      }

      if (wRes?.synced) {
        const finalCode = wRes.websiteTrackingCode || trackingCode;
        return `Live tracker synced to ${wRes.website || targetLead.entityName} (${finalCode} -> "${wRes.statusWritten || stageLabel}").`;
      }
      if (wRes?.error) {
        return `CRM tracker updated, but live website sync reported: ${wRes.error}`;
      }
      return `CRM tracker updated for ${trackingCode} (${stageLabel}).`;
    } catch (syncErr) {
      return syncErr instanceof Error ? `Tracker sync failed: ${syncErr.message}` : 'Tracker sync failed.';
    }
  };

  const handleManualTrackerSync = async (lead: Lead) => {
    if (syncingTrackerLead) return;
    setSyncingTrackerLead(true);
    setTrackerSyncNote(null);
    try {
      const headers = await getAuthBearerHeader();
      const normStage = normalizeLeadStage(lead.stage);
      const summary = await syncLeadWithLiveWebsite(lead, normStage, headers);
      setTrackerSyncNote(summary);
    } finally {
      setSyncingTrackerLead(false);
    }
  };

  const handleMoveStage = async (lead: Lead, nextStage: LeadStage) => {
    if (!canWrite || isLeadLocked(lead)) return;
    const prevStage = normalizeLeadStage(lead.stage);
    if (prevStage === nextStage && lead.stage === nextStage) return;

    const prevLabel = PIPELINE_STAGES.find((s) => s.id === prevStage)?.label || prevStage;
    const nextLabel = PIPELINE_STAGES.find((s) => s.id === nextStage)?.label || nextStage;

    try {
      await updateDoc(doc(db, 'leads', lead.id), {
        stage: nextStage,
        updatedAt: serverTimestamp(),
      });
      const updatedLead: Lead = { ...lead, stage: nextStage };
      if (activeLead?.id === lead.id) {
        setActiveLead(updatedLead);
      }

      await logLeadActivity({
        lead: updatedLead,
        actorUid: userUid,
        actorName: userName,
        actorEmail: userEmail,
        actionType: 'stage_changed',
        summary: `Moved stage: ${prevLabel} -> ${nextLabel}`,
      });

      onNotify({
        title: `Moved: ${lead.companyName}`,
        message: `Stage -> ${nextLabel}`,
        type: 'lead',
        entityId: lead.entityId,
      });

      runMatchingAutomations({
        trigger: 'stage_changed',
        lead: updatedLead,
        automations,
        entities,
        actorUid: userUid,
        onNotify,
      });

      // Sync stage immediately to Live Application Progress Tracker & live website + notify Super Admins
      (async () => {
        try {
          const headers = await getAuthBearerHeader();
          const trackingCode = resolveLeadTrackingCode(lead);
          const syncSummary = await syncLeadWithLiveWebsite(updatedLead, nextStage, headers);
          if (activeLead?.id === lead.id) {
            setTrackerSyncNote(syncSummary);
          }

          const entityAdmins = entities.find((ent) => ent.id === lead.entityId)?.superAdminEmails || [];
          const mergedAdmins = Array.from(new Set([...superAdminEmails, ...entityAdmins]));
          const resp = await fetch('/api/notifications/stage-change', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...headers,
            },
            body: JSON.stringify({
              leadId: lead.id,
              leadCode: trackingCode,
              entityId: lead.entityId,
              entityName: lead.entityName,
              companyName: lead.companyName,
              contactName: lead.contactName,
              contactEmail: lead.email,
              contactPhone: lead.phone,
              fromStage: prevLabel,
              toStage: nextLabel,
              dealValueAed: lead.dealValueAed,
              changedByName: userName,
              changedByEmail: userEmail,
              superAdminEmails: mergedAdmins,
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            sent?: boolean;
            configured?: boolean;
            recipients?: string[];
            message?: string;
            error?: string;
          };
          if (data.sent) {
            setPipelineBanner(
              `${syncSummary} Alert email sent to Super Admin(s): ${(data.recipients || []).join(', ')}.`
            );
          } else if (data.configured === false && data.message) {
            setPipelineBanner(`${syncSummary} (${data.message})`);
          } else if (!resp.ok && data.error) {
            setPipelineBanner(`${syncSummary} Super Admin alert email failed: ${data.error}`);
          } else {
            setPipelineBanner(syncSummary);
          }
        } catch (emailErr) {
          console.warn('Super Admin stage notification warning:', emailErr);
        }
      })();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `leads/${lead.id}`);
    }
  };

  const handleConfirmDeleteLead = async () => {
    if (!isSuperAdmin || !leadToDelete || deletingLead) return;
    setDeletingLead(true);
    setDeleteError(null);
    const target = leadToDelete;
    const displayCode = resolveLeadTrackingCode(target);
    try {
      await deleteDoc(doc(db, 'leads', target.id));

      const relatedFollowups = followups.filter((f) => f.leadId === target.id);
      const relatedDocs = documents.filter((d) => d.leadId === target.id);
      const relatedActivities = leadActivities.filter((a) => a.leadId === target.id);
      await Promise.allSettled([
        ...relatedFollowups.map((f) => deleteDoc(doc(db, 'followups', f.id))),
        ...relatedDocs.map((d) => deleteDoc(doc(db, 'documents', d.id))),
        ...relatedActivities.map((a) => deleteDoc(doc(db, 'lead_activities', a.id))),
      ]);

      if (activeLead?.id === target.id) {
        setActiveLead(null);
      }
      if (savedBanner?.id === target.id) {
        setSavedBanner(null);
      }
      setLeadToDelete(null);
      setPipelineBanner(`Lead ${displayCode} (${target.companyName}) was permanently deleted from the pipeline.`);
      onNotify({
        title: `Deleted Lead: ${target.companyName}`,
        message: `${displayCode} removed from ${target.entityName}`,
        type: 'lead',
        entityId: target.entityId,
      });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete lead from Firebase.');
    } finally {
      setDeletingLead(false);
    }
  };

  return (
    <div className="space-y-4">
      {pipelineBanner && (
        <div className="px-4 py-2.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-xs text-sky-800 dark:text-sky-300 flex flex-wrap items-center justify-between gap-2">
          <span>{pipelineBanner}</span>
          <button
            type="button"
            onClick={() => setPipelineBanner(null)}
            className="text-slate-500 hover:text-slate-800 dark:hover:text-white px-1 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      {savedBanner && (
        <div className="px-4 py-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
          <span>
            Lead <strong className="font-mono">{savedBanner.leadCode}</strong> —{' '}
            <strong>{savedBanner.contactName}</strong> ({formatLeadSecondaryLabel(savedBanner)}) saved to{' '}
            <strong>{savedBanner.entityName}</strong>.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                handleOpenLead(savedBanner);
                setSavedBanner(null);
              }}
              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
            >
              Open Lead File
            </button>
            <button
              type="button"
              onClick={() => setSavedBanner(null)}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-white px-1"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Top Filter Strip */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Source Filter: All / Google Ads / Organic */}
          <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#111827]">
            <button
              type="button"
              onClick={() => setSourceFilter('all')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                sourceFilter === 'all'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All ({sourceCounts.all})
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter('google_ads')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                sourceFilter === 'google_ads'
                  ? 'bg-white dark:bg-[#1E293B] text-sky-600 dark:text-sky-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Google Ads ({sourceCounts.googleAds})
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter('organic')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                sourceFilter === 'organic'
                  ? 'bg-white dark:bg-[#1E293B] text-emerald-600 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Organic ({sourceCounts.organic})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Lead ID, name, phone, service..."
              className="pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-white w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#111827] shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'board'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              <span>Board (8)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
          </div>
        </div>
      </div>

      {/* 8-Stage Horizontal Kanban Board */}
      {viewMode === 'board' ? (
        <div className="flex gap-3.5 overflow-x-auto pb-4 items-start">
          {PIPELINE_STAGES.map((stage, idx) => {
            const stageLeads = filteredLeads.filter((l) => normalizeLeadStage(l.stage) === stage.id);
            const stageTotal = stageLeads.reduce((s, l) => s + (l.dealValueAed || 0), 0);
            const isDropTarget = dragOverStage === stage.id;

            return (
              <div
                key={stage.id}
                onDragOver={(e) => {
                  if (!canWrite) return;
                  e.preventDefault();
                  if (dragOverStage !== stage.id) setDragOverStage(stage.id);
                }}
                onDragLeave={() => {
                  if (dragOverStage === stage.id) setDragOverStage(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverStage(null);
                  const droppedId = e.dataTransfer.getData('text/plain') || draggedLeadId;
                  setDraggedLeadId(null);
                  if (!droppedId) return;
                  const found = leads.find((l) => l.id === droppedId);
                  if (found) handleMoveStage(found, stage.id);
                }}
                className={`min-w-[255px] flex-1 rounded-xl border transition-colors overflow-hidden ${
                  isDropTarget
                    ? 'border-emerald-500 bg-emerald-500/5 dark:bg-emerald-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-[#0F141F]'
                }`}
              >
                <div className={`h-1 w-full ${stage.accentBar}`} />

                <div className="p-3 space-y-3">
                  <div className="px-0.5 space-y-0.5" title={stage.description}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className={`text-xs font-bold tracking-tight ${stage.colorClass}`}>
                        {idx + 1}. {stage.label}
                      </h3>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {stageLeads.length} · {formatAed(stageTotal)}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {stage.description}
                    </p>
                  </div>

                  <div className="space-y-2.5 min-h-[120px]">
                    {stageLeads.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-600 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                        Drop lead here
                      </div>
                    ) : (
                      stageLeads.map((lead) => {
                        const ref = parseLeadReference(lead, entities);
                        const locked = isLeadLocked(lead);
                        const isDragging = draggedLeadId === lead.id;
                        const isNewLead = stage.id === 'new_lead';
                        const secondaryLabel = formatLeadSecondaryLabel(lead);
                        const displayCode = resolveLeadTrackingCode(lead);
                        const openTaskCount = followups.filter(
                          (f) => f.leadId === lead.id && f.status !== 'completed'
                        ).length;
                        const docCount = documents.filter((d) => d.leadId === lead.id).length;

                        return (
                          <div
                            key={lead.id}
                            draggable={canWrite && !locked}
                            onDragStart={(e) => {
                              setDraggedLeadId(lead.id);
                              e.dataTransfer.setData('text/plain', lead.id);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDraggedLeadId(null);
                              setDragOverStage(null);
                            }}
                            onClick={() => handleOpenLead(lead)}
                            className={`p-3.5 rounded-lg border cursor-pointer transition-all space-y-2 ${
                              isNewLead
                                ? 'border-emerald-500/40 dark:border-emerald-500/35 border-l-4 border-l-emerald-500 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06] hover:border-emerald-500'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-emerald-500/60'
                            } ${isDragging ? 'opacity-50' : ''}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                  <span>{displayCode}</span>
                                  {lead.leadTemperature && (
                                    <span
                                      className={`inline-flex items-center gap-0.5 font-semibold ${
                                        lead.leadTemperature === 'Hot'
                                          ? 'text-rose-500'
                                          : lead.leadTemperature === 'Warm'
                                          ? 'text-amber-500'
                                          : 'text-sky-500'
                                      }`}
                                    >
                                      · <Flame className="w-2.5 h-2.5" />
                                      {lead.leadTemperature}
                                    </span>
                                  )}
                                </div>
                                <h4
                                  className={`leading-snug truncate ${
                                    isNewLead
                                      ? 'inline-block max-w-full px-1.5 py-0.5 -mx-1.5 rounded bg-emerald-500/15 dark:bg-emerald-400/15 text-sm font-bold text-emerald-800 dark:text-emerald-200'
                                      : 'text-sm font-semibold text-slate-900 dark:text-white'
                                  }`}
                                >
                                  {lead.contactName}
                                </h4>
                                <p className="text-xs font-normal text-slate-400 dark:text-slate-500 leading-snug truncate">
                                  {secondaryLabel}
                                </p>
                                <p className="text-[11px] font-normal text-slate-400 dark:text-slate-500 truncate">
                                  {lead.phone}
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {isSuperAdmin && (
                                  <button
                                    type="button"
                                    title="Delete lead (Super Admin)"
                                    aria-label={`Delete ${lead.contactName}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDeleteError(null);
                                      setLeadToDelete(lead);
                                    }}
                                    className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                              </div>
                            </div>

                            <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800/70 space-y-0.5 text-[11px]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                                  {lead.entityName}
                                </span>
                                <span
                                  className={`font-semibold whitespace-nowrap ${
                                    ref.sourceType === 'google_ads'
                                      ? 'text-sky-600 dark:text-sky-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {ref.label}
                                </span>
                              </div>
                              <div className="text-slate-500 dark:text-slate-400 truncate">
                                {lead.serviceRequired || lead.serviceType} · {lead.jurisdiction}
                                {lead.preferredFreeZone ? ` (${lead.preferredFreeZone})` : ''}
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800/70 text-xs">
                              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                                {formatAed(lead.dealValueAed)}
                              </span>
                              <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {openTaskCount > 0 && (
                                  <span title="Open tasks" className="inline-flex items-center gap-0.5">
                                    <CheckSquare className="w-3 h-3 text-amber-500" />
                                    {openTaskCount}
                                  </span>
                                )}
                                {docCount > 0 && (
                                  <span title="Documents on file" className="inline-flex items-center gap-0.5">
                                    <FileText className="w-3 h-3 text-sky-500" />
                                    {docCount}
                                  </span>
                                )}
                                {lead.nextFollowUpAt && (
                                  <span className="inline-flex items-center gap-0.5 tabular-nums">
                                    <Calendar className="w-3 h-3" />
                                    {lead.nextFollowUpAt.slice(5)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Clean List View */
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Lead ID &amp; Contact</th>
                  <th className="py-3 px-4 font-medium">Website &amp; Source</th>
                  <th className="py-3 px-4 font-medium">Business Requirement</th>
                  <th className="py-3 px-4 font-medium">Stage</th>
                  <th className="py-3 px-4 font-medium">Salesperson / Next</th>
                  <th className="py-3 px-4 font-medium text-right">Value</th>
                  {isSuperAdmin && <th className="py-3 px-4 font-medium text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td colSpan={isSuperAdmin ? 7 : 6} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      No leads match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((lead) => {
                    const normStage = normalizeLeadStage(lead.stage);
                    const isNewLead = normStage === 'new_lead';
                    const secondaryLabel = formatLeadSecondaryLabel(lead);
                    const stageObj = PIPELINE_STAGES.find((s) => s.id === normStage);
                    const ref = parseLeadReference(lead, entities);
                    const displayCode = resolveLeadTrackingCode(lead);

                    return (
                      <tr
                        key={lead.id}
                        onClick={() => handleOpenLead(lead)}
                        className={`cursor-pointer transition-colors ${
                          isNewLead
                            ? 'bg-emerald-500/[0.03] dark:bg-emerald-500/[0.04] hover:bg-emerald-500/[0.07] dark:hover:bg-emerald-500/[0.08]'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className={`py-3 px-4 ${isNewLead ? 'border-l-2 border-l-emerald-500' : ''}`}>
                          <div className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                            {displayCode}
                          </div>
                          <div
                            className={
                              isNewLead
                                ? 'inline-block px-1.5 py-0.5 -mx-1.5 rounded bg-emerald-500/15 dark:bg-emerald-400/15 font-bold text-emerald-800 dark:text-emerald-200'
                                : 'font-semibold text-slate-900 dark:text-white'
                            }
                          >
                            {lead.contactName}
                          </div>
                          <div className="text-xs font-normal text-slate-400 dark:text-slate-500">
                            {secondaryLabel} · {lead.phone}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-medium text-slate-700 dark:text-slate-300">{lead.entityName}</div>
                          <div
                            className={`font-semibold ${
                              ref.sourceType === 'google_ads'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {ref.label}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          <div>{lead.serviceRequired || lead.serviceType}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {lead.jurisdiction}
                            {lead.preferredFreeZone ? ` · ${lead.preferredFreeZone}` : ''}
                            {lead.visasRequired ? ` · ${lead.visasRequired} Visas` : ''}
                          </div>
                        </td>
                        <td className={`py-3 px-4 text-xs font-semibold ${stageObj?.colorClass || ''}`}>
                          {stageObj?.label || normStage}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="text-slate-700 dark:text-slate-300">{lead.assignedToName}</div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {lead.nextFollowUpAt || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatAed(lead.dealValueAed)}
                        </td>
                        {isSuperAdmin && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              title="Delete lead (Super Admin)"
                              aria-label={`Delete ${lead.companyName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteError(null);
                                setLeadToDelete(lead);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-medium transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Enhanced Slide-Over Lead File Drawer */}
      {activeLead && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60">
          <div className="w-full max-w-3xl h-full bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 flex flex-col">
            {(() => {
              const ref = parseLeadReference(activeLead, entities);
              const currentNormStage = normalizeLeadStage(activeLead.stage);
              const locked = isLeadLocked(activeLead);
              const displayCode = resolveLeadTrackingCode(activeLead);
              const taskCount = followups.filter((f) => f.leadId === activeLead.id).length;
              const docCount = documents.filter((d) => d.leadId === activeLead.id).length;
              const actCount = leadActivities.filter((a) => a.leadId === activeLead.id).length;

              return (
                <>
                  {/* Drawer Header */}
                  <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-4 shrink-0">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                            {displayCode}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {activeLead.entityName}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span
                            className={`font-semibold ${
                              ref.sourceType === 'google_ads'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {ref.label}
                          </span>
                          <a
                            href={ref.fullUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 hover:text-emerald-500 truncate max-w-[220px]"
                          >
                            <span className="truncate">{ref.pageRef}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        </div>

                        <h3
                          className={`font-display text-xl font-bold truncate ${
                            normalizeLeadStage(activeLead.stage) === 'new_lead'
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {activeLead.contactName}
                        </h3>
                        <p className="text-sm font-normal text-slate-400 dark:text-slate-500 truncate">
                          {formatLeadSecondaryLabel(activeLead)}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            {activeLead.phone}
                          </span>
                          <span className="inline-flex items-center gap-1 truncate">
                            <Mail className="w-3 h-3" />
                            {activeLead.email}
                          </span>
                          <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                            {formatAed(activeLead.dealValueAed)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setLeadToDelete(activeLead);
                            }}
                            aria-label="Delete lead"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-medium"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete Lead</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveLead(null)}
                          aria-label="Close lead file"
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                    </div>

                    {/* Live Application Progress Tracker Bar */}
                    {(() => {
                      const stageIdx = Math.max(
                        0,
                        PIPELINE_STAGES.findIndex((s) => s.id === currentNormStage)
                      );
                      const progressPct = Math.round(((stageIdx + 1) / PIPELINE_STAGES.length) * 100);
                      const activeStageMeta = PIPELINE_STAGES[stageIdx] || PIPELINE_STAGES[0];
                      const entitySiteUrl =
                        entities.find((e) => e.id === activeLead.entityId)?.websiteUrl ||
                        (activeLead.entityId === 'simply-biz'
                          ? 'https://simply-biz.com/'
                          : activeLead.entityId === 'simplybiznest'
                          ? 'https://simplybiznest.com/'
                          : 'https://venturezoneuae.com/');

                      return (
                        <div className="p-2.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                                Live Application Progress Tracker
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                {activeStageMeta.label} ({stageIdx + 1}/{PIPELINE_STAGES.length} · {progressPct}%)
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={syncingTrackerLead}
                                onClick={() => handleManualTrackerSync(activeLead)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium disabled:opacity-60"
                              >
                                <RefreshCw className={`w-3 h-3 ${syncingTrackerLead ? 'animate-spin' : ''}`} />
                                <span>{syncingTrackerLead ? 'Syncing...' : 'Sync to Live Website'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(displayCode);
                                  setCopiedTrackingCode(true);
                                  setTimeout(() => setCopiedTrackingCode(false), 1600);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] font-mono text-[11px] text-slate-700 dark:text-slate-200 hover:border-emerald-500"
                              >
                                {copiedTrackingCode ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedTrackingCode ? 'Copied Code' : `Code: ${displayCode}`}</span>
                              </button>
                              <a
                                href={entitySiteUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
                              >
                                <span>{activeLead.entityName}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                          {trackerSyncNote && (
                            <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                              {trackerSyncNote}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {/* 9-Stage Selector */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {PIPELINE_STAGES.map((s, idx) => {
                        const active = currentNormStage === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            title={s.description}
                            disabled={!canWrite || locked}
                            onClick={() => handleMoveStage(activeLead, s.id)}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors text-left flex items-center gap-1.5 ${
                              active
                                ? 'border-emerald-500 bg-emerald-500/15 text-slate-900 dark:text-white'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                            } disabled:opacity-50`}
                          >
                            <span className={`w-2 h-2 rounded-sm shrink-0 ${s.accentBar}`} />
                            <span className="truncate">
                              {idx + 1}. {s.shortLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Drawer Navigation Tabs */}
                    <div className="flex items-center gap-1 overflow-x-auto pt-1">
                      {(
                        [
                          { id: 'details', label: 'Lead Details (A/B/C)', icon: UserCheck },
                          { id: 'tasks', label: `Tasks (${taskCount})`, icon: CheckSquare },
                          { id: 'docs', label: `Formation & Docs (${docCount})`, icon: FileText },
                          { id: 'comms', label: 'Email & Call', icon: Mail },
                          { id: 'history', label: `Activity (${actCount})`, icon: History },
                        ] as const
                      ).map((tab) => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                              active
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{tab.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Drawer Scrollable Body */}
                  <div className="flex-1 overflow-y-auto p-5">
                    {locked && (
                      <div className="mb-4 p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
                        This application has reached License Issued. Only Super Admins or Entity Managers can reopen or edit it.
                      </div>
                    )}

                    {activeTab === 'details' && (
                      <LeadDetailsFormTab
                        lead={activeLead}
                        onLeadUpdated={setActiveLead}
                        canWrite={canWrite}
                        isAdmin={isAdmin}
                        locked={locked}
                        userUid={userUid}
                        userEmail={userEmail}
                        userName={userName}
                        teamMembers={teamMembers}
                        onNotify={onNotify}
                      />
                    )}

                    {activeTab === 'tasks' && (
                      <LeadTasksTab
                        lead={activeLead}
                        onLeadUpdated={setActiveLead}
                        tasks={followups}
                        canWrite={canWrite}
                        isAdmin={isAdmin}
                        locked={locked}
                        userUid={userUid}
                        userEmail={userEmail}
                        userName={userName}
                        teamMembers={teamMembers}
                        onNotify={onNotify}
                      />
                    )}

                    {activeTab === 'docs' && (
                      <LeadFormationDocsTab
                        lead={activeLead}
                        onLeadUpdated={setActiveLead}
                        documents={documents}
                        canWrite={canWrite}
                        isAdmin={isAdmin}
                        locked={locked}
                        userUid={userUid}
                        userEmail={userEmail}
                        userName={userName}
                        teamMembers={teamMembers}
                        onNotify={onNotify}
                      />
                    )}

                    {activeTab === 'comms' && (
                      <LeadCommsTab
                        lead={activeLead}
                        onLeadUpdated={setActiveLead}
                        documents={documents}
                        emailTemplates={emailTemplates}
                        canWrite={canWrite}
                        isAdmin={isAdmin}
                        locked={locked}
                        userUid={userUid}
                        userEmail={userEmail}
                        userName={userName}
                        teamMembers={teamMembers}
                        onNotify={onNotify}
                      />
                    )}

                    {activeTab === 'history' && (
                      <LeadHistoryTab lead={activeLead} activities={leadActivities} />
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Expanded Create Lead Modal */}
      <CreateLeadModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        entities={entities}
        automations={automations}
        teamMembers={teamMembers}
        selectedEntityId="all"
        userUid={userUid}
        userEmail={userEmail}
        userName={userName}
        onLeadCreated={(created) => {
          setSearchQuery('');
          const createdSource = classifyLeadSource(created.sourceChannel);
          if (sourceFilter !== 'all' && sourceFilter !== createdSource) {
            setSourceFilter('all');
          }
          setSavedBanner(created);
        }}
        onNotify={onNotify}
      />

      {/* Super Admin Lead Deletion Confirmation Modal */}
      {leadToDelete && isSuperAdmin && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Delete Lead from Pipeline?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  This permanently deletes{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {leadToDelete.contactName}
                  </strong>{' '}
                  ({formatLeadSecondaryLabel(leadToDelete)} · {resolveLeadTrackingCode(leadToDelete)}) from{' '}
                  <strong>{leadToDelete.entityName}</strong>.
                </p>
              </div>
              <button
                type="button"
                disabled={deletingLead}
                onClick={() => setLeadToDelete(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {deleteError && (
              <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs font-medium text-rose-700 dark:text-rose-300">
                {deleteError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={deletingLead}
                onClick={() => setLeadToDelete(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingLead}
                onClick={handleConfirmDeleteLead}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingLead ? 'Deleting...' : 'Delete Lead Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
