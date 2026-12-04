import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronRight,
  ExternalLink,
  Kanban,
  List,
  Mail,
  Phone,
  Search,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { runMatchingAutomations } from '../lib/automationEngine';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AutomationRule,
  BusinessEntity,
  FIELD_LIMITS,
  Lead,
  LeadStage,
  PIPELINE_STAGES,
  TeamDirectoryMember,
  classifyLeadSource,
  formatAed,
  normalizeLeadStage,
} from '../types/crm';

interface PipelineViewProps {
  entities: BusinessEntity[];
  leads: Lead[];
  automations: AutomationRule[];
  teamMembers: TeamDirectoryMember[];
  selectedEntityId: string;
  onSelectEntity: (entityId: string) => void;
  userUid: string;
  userEmail?: string;
  userName: string;
  canWrite: boolean;
  isAdmin: boolean;
  openCreateModalSignal: number;
  initialSourceFilter?: 'all' | 'google_ads' | 'organic';
  onNotify: (params: { title: string; message: string; type: 'lead' | 'automation' | 'sync'; entityId: string }) => void;
}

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

export const PipelineView: React.FC<PipelineViewProps> = ({
  entities,
  leads,
  automations,
  teamMembers,
  selectedEntityId,
  onSelectEntity,
  userUid,
  userEmail,
  userName,
  canWrite,
  isAdmin,
  openCreateModalSignal,
  initialSourceFilter = 'all',
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'google_ads' | 'organic'>(initialSourceFilter);
  const [activeLead, setActiveLead] = useState<Lead | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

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

  // New lead form state
  const [newEntityId, setNewEntityId] = useState(entities[0]?.id || 'simply-biz');
  const [newSourceType, setNewSourceType] = useState<'organic' | 'google_ads'>('organic');
  const [newPageRef, setNewPageRef] = useState('simply-biz.com/contact');
  const [newStage, setNewStage] = useState<LeadStage>('new_lead');
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+971 50 ');
  const [jurisdiction, setJurisdiction] = useState('Dubai Mainland');
  const [dealValueAed, setDealValueAed] = useState('35000');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (selectedEntityId !== 'all') {
      setNewEntityId(selectedEntityId);
      const ent = entities.find((e) => e.id === selectedEntityId);
      if (ent) {
        setNewPageRef(`${getWebsiteHost(ent, ent.id)}/contact`);
      }
    }
  }, [selectedEntityId, entities]);

  // Active drawer edit state
  const [drawerNotes, setDrawerNotes] = useState('');
  const [drawerFollowUp, setDrawerFollowUp] = useState('');
  const [drawerValue, setDrawerValue] = useState('0');
  const [drawerSaving, setDrawerSaving] = useState(false);

  React.useEffect(() => {
    if (activeLead) {
      setDrawerNotes(activeLead.notes || '');
      setDrawerFollowUp(activeLead.nextFollowUpAt || '');
      setDrawerValue(String(activeLead.dealValueAed || 0));
    }
  }, [activeLead]);

  const entityFilteredLeads = useMemo(() => {
    return leads.filter((l) => selectedEntityId === 'all' || l.entityId === selectedEntityId);
  }, [leads, selectedEntityId]);

  const sourceCounts = useMemo(() => {
    let googleAds = 0;
    let organic = 0;
    for (const l of entityFilteredLeads) {
      if (classifyLeadSource(l.sourceChannel) === 'google_ads') googleAds += 1;
      else organic += 1;
    }
    return { all: entityFilteredLeads.length, googleAds, organic };
  }, [entityFilteredLeads]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entityFilteredLeads.filter((l) => {
      const kind = classifyLeadSource(l.sourceChannel);
      if (sourceFilter !== 'all' && kind !== sourceFilter) return false;
      if (!q) return true;
      return (
        l.companyName.toLowerCase().includes(q) ||
        l.contactName.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        l.entityName.toLowerCase().includes(q) ||
        l.sourceChannel.toLowerCase().includes(q) ||
        (l.notes || '').toLowerCase().includes(q)
      );
    });
  }, [entityFilteredLeads, sourceFilter, searchQuery]);

  const isLeadLocked = (lead: Lead): boolean => {
    const norm = normalizeLeadStage(lead.stage);
    return (norm === 'lead_closed' || norm === 'lead_lost') && !isAdmin;
  };

  const handleMoveStage = async (lead: Lead, nextStage: LeadStage) => {
    if (!canWrite || isLeadLocked(lead)) return;
    if (normalizeLeadStage(lead.stage) === nextStage && lead.stage === nextStage) return;

    try {
      await updateDoc(doc(db, 'leads', lead.id), {
        stage: nextStage,
        updatedAt: serverTimestamp(),
      });
      const updatedLead: Lead = { ...lead, stage: nextStage };
      if (activeLead?.id === lead.id) {
        setActiveLead(updatedLead);
      }
      onNotify({
        title: `Moved: ${lead.companyName}`,
        message: `Stage -> ${PIPELINE_STAGES.find((s) => s.id === nextStage)?.label || nextStage}`,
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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `leads/${lead.id}`);
    }
  };

  const handleSaveDrawerDetails = async () => {
    if (!activeLead || !canWrite || isLeadLocked(activeLead)) return;
    setDrawerSaving(true);
    const nextDealValue = Math.max(0, Number(drawerValue) || 0);
    try {
      await updateDoc(doc(db, 'leads', activeLead.id), {
        notes: drawerNotes.slice(0, FIELD_LIMITS.notesMax),
        nextFollowUpAt: drawerFollowUp.slice(0, 40),
        dealValueAed: nextDealValue,
        updatedAt: serverTimestamp(),
      });
      setActiveLead({
        ...activeLead,
        notes: drawerNotes,
        nextFollowUpAt: drawerFollowUp,
        dealValueAed: nextDealValue,
      });
      onNotify({
        title: `Updated: ${activeLead.companyName}`,
        message: 'Deal details and follow-up date saved.',
        type: 'lead',
        entityId: activeLead.entityId,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `leads/${activeLead.id}`);
    } finally {
      setDrawerSaving(false);
    }
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const entityObj = entities.find((ent) => ent.id === newEntityId) || entities[0];
    if (!entityObj) return;

    const cleanPageRef =
      newPageRef.trim().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') ||
      getWebsiteHost(entityObj, entityObj.id);
    const prefix = newSourceType === 'google_ads' ? 'Google Ads' : 'Organic';
    const sourceChannel = `${prefix} · ${cleanPageRef}`.slice(0, 80);
    const fullPageUrl = cleanPageRef.startsWith('http') ? cleanPageRef : `https://${cleanPageRef}`;
    const channelNote =
      newSourceType === 'google_ads'
        ? `Channel: Google Ads | Form Page: ${fullPageUrl}`
        : `Channel: Organic Website Form | Form Page: ${fullPageUrl}`;
    const combinedNotes = [notes.trim(), channelNote].filter(Boolean).join('\n').slice(0, FIELD_LIMITS.notesMax);

    const leadId = `lead_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const memberUids = Array.from(new Set([...(entityObj.memberUids || []), userUid].filter(Boolean))).slice(0, 30);
    const memberEmails = Array.from(
      new Set(
        [
          ...(entityObj.memberEmails || []),
          userEmail || '',
          userEmail ? userEmail.toLowerCase() : '',
        ].filter(Boolean)
      )
    ).slice(0, 30);
    const trimmedAdvisor = (userName || 'Advisor').trim().slice(0, 120);
    const safeAdvisor = trimmedAdvisor.length >= 2 ? trimmedAdvisor : 'Advisor';
    const newLeadRecord: Lead = {
      id: leadId,
      entityId: entityObj.id,
      entityName: entityObj.name.slice(0, FIELD_LIMITS.entityNameMax),
      companyName: companyName.trim().slice(0, FIELD_LIMITS.companyNameMax),
      contactName: contactName.trim().slice(0, FIELD_LIMITS.contactNameMax),
      email: email.trim().slice(0, FIELD_LIMITS.emailMax),
      phone: phone.trim().slice(0, FIELD_LIMITS.phoneMax),
      stage: newStage,
      dealValueAed: Math.max(0, Number(dealValueAed) || 0),
      jurisdiction: jurisdiction.trim().slice(0, 80) || 'Dubai Mainland',
      serviceType: 'Company Formation',
      sourceChannel,
      assignedToUid: userUid,
      assignedToName: safeAdvisor,
      department: 'Sales & Advisory',
      priority: 'medium',
      nextFollowUpAt: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      notes: combinedNotes,
      memberUids,
      memberEmails,
      ownerId: userUid,
    };

    setSaving(true);
    try {
      await setDoc(doc(db, 'leads', leadId), {
        ...newLeadRecord,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      onNotify({
        title: `New Lead: ${companyName.trim()}`,
        message: `${sourceChannel} · ${entityObj.name}`,
        type: 'lead',
        entityId: entityObj.id,
      });

      runMatchingAutomations({
        trigger: 'lead_created',
        lead: newLeadRecord,
        automations,
        entities,
        actorUid: userUid,
        onNotify,
      });

      setCompanyName('');
      setContactName('');
      setEmail('');
      setNotes('');
      setNewStage('new_lead');
      setCreateOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `leads/${leadId}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Filter & Website Switcher Strip */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* 3-Website Switcher */}
          <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#111827] overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => onSelectEntity('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedEntityId === 'all'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All 3 Websites
            </button>
            {entities.map((ent) => (
              <button
                key={ent.id}
                type="button"
                onClick={() => onSelectEntity(ent.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedEntityId === ent.id
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {ent.name}
              </button>
            ))}
          </div>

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
              placeholder="Search lead, phone, page URL..."
              className="pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-white w-full sm:w-60 focus:outline-none focus:ring-2 focus:ring-emerald-500"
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
              <span>Board</span>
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

      {/* Pipedrive 6-Stage Horizontal Kanban Board */}
      {viewMode === 'board' ? (
        <div className="flex gap-3.5 overflow-x-auto pb-4 items-start">
          {PIPELINE_STAGES.map((stage) => {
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
                className={`min-w-[240px] flex-1 rounded-xl border transition-colors overflow-hidden ${
                  isDropTarget
                    ? 'border-emerald-500 bg-emerald-500/5 dark:bg-emerald-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-[#0F141F]'
                }`}
              >
                {/* Pipedrive-style colored top stage bar */}
                <div className={`h-1 w-full ${stage.accentBar}`} />

                <div className="p-3 space-y-3">
                  <div className="px-0.5 flex items-baseline justify-between gap-2">
                    <h3 className={`text-xs font-bold tracking-tight ${stage.colorClass}`}>
                      {stage.label}
                    </h3>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {stageLeads.length} · {formatAed(stageTotal)}
                    </span>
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
                            onClick={() => setActiveLead(lead)}
                            className={`p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-emerald-500/60 cursor-pointer transition-all space-y-2 ${
                              isDragging ? 'opacity-50' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h4 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug truncate">
                                  {lead.companyName}
                                </h4>
                                <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                                  {lead.contactName} · {lead.phone}
                                </p>
                              </div>
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                            </div>

                            {/* Clear Website + Organic / Google Ads Reference */}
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
                              <div
                                className="font-mono text-slate-500 dark:text-slate-400 truncate"
                                title={ref.fullUrl}
                              >
                                {ref.pageRef}
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800/70 text-xs">
                              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                                {formatAed(lead.dealValueAed)}
                              </span>
                              {lead.nextFollowUpAt ? (
                                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  <Calendar className="w-3 h-3" />
                                  {lead.nextFollowUpAt}
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate max-w-[100px]">
                                  {lead.assignedToName}
                                </span>
                              )}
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
                  <th className="py-3 px-4 font-medium">Lead & Contact</th>
                  <th className="py-3 px-4 font-medium">Website</th>
                  <th className="py-3 px-4 font-medium">Source & Page Reference</th>
                  <th className="py-3 px-4 font-medium">Stage</th>
                  <th className="py-3 px-4 font-medium">Follow-up</th>
                  <th className="py-3 px-4 font-medium text-right">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      No leads match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((lead) => {
                    const normStage = normalizeLeadStage(lead.stage);
                    const stageObj = PIPELINE_STAGES.find((s) => s.id === normStage);
                    const ref = parseLeadReference(lead, entities);

                    return (
                      <tr
                        key={lead.id}
                        onClick={() => setActiveLead(lead)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-white">{lead.companyName}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {lead.contactName} · {lead.phone}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                          {lead.entityName}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div
                            className={`font-semibold ${
                              ref.sourceType === 'google_ads'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {ref.label}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                            {ref.pageRef}
                          </div>
                        </td>
                        <td className={`py-3 px-4 text-xs font-semibold ${stageObj?.colorClass || ''}`}>
                          {stageObj?.label || normStage}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                          {lead.nextFollowUpAt || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatAed(lead.dealValueAed)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pipedrive-Style Lead Slide-Over Drawer */}
      {activeLead && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60">
          <div className="w-full max-w-lg h-full bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 p-6 overflow-y-auto flex flex-col justify-between gap-6">
            <div className="space-y-5">
              {(() => {
                const ref = parseLeadReference(activeLead, entities);
                const currentNormStage = normalizeLeadStage(activeLead.stage);
                const locked = isLeadLocked(activeLead);

                return (
                  <>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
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
                        </div>
                        <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white mt-1">
                          {activeLead.companyName}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveLead(null)}
                        aria-label="Close lead details"
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>

                    {/* Website & Entry Reference Card */}
                    <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Entry Page Reference</span>
                        <a
                          href={ref.fullUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-emerald-600 dark:text-emerald-400 hover:underline truncate max-w-[260px]"
                        >
                          <span className="truncate">{ref.pageRef}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </div>
                      {ref.campaign && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">Google Ads Campaign</span>
                          <span className="font-mono text-slate-800 dark:text-slate-200 truncate max-w-[260px]">
                            {ref.campaign}
                          </span>
                        </div>
                      )}
                      {ref.referrer && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">Referrer</span>
                          <span className="font-mono text-slate-800 dark:text-slate-200 truncate max-w-[260px]">
                            {ref.referrer}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Contact Info */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-y border-slate-200 dark:border-slate-800 text-xs">
                      <div className="space-y-1.5">
                        <span className="text-slate-500 dark:text-slate-400 block">Contact Person</span>
                        <span className="text-sm font-semibold text-slate-900 dark:text-white block">
                          {activeLead.contactName}
                        </span>
                        <a
                          href={`tel:${activeLead.phone}`}
                          className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{activeLead.phone}</span>
                        </a>
                        <a
                          href={`mailto:${activeLead.email}`}
                          className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 truncate"
                        >
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{activeLead.email}</span>
                        </a>
                      </div>

                      <div className="space-y-2">
                        <label className="text-slate-500 dark:text-slate-400 block">
                          Deal Value (AED)
                        </label>
                        <input
                          type="number"
                          min={0}
                          disabled={!canWrite || locked}
                          value={drawerValue}
                          onChange={(e) => setDrawerValue(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-emerald-600 dark:text-emerald-400"
                        />
                        <span className="block text-slate-500 dark:text-slate-400">
                          {activeLead.jurisdiction}
                        </span>
                      </div>
                    </div>

                    {/* 6-Stage Pipedrive Selector */}
                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                        Stage
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {PIPELINE_STAGES.map((s) => {
                          const active = currentNormStage === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              disabled={!canWrite || locked}
                              onClick={() => handleMoveStage(activeLead, s.id)}
                              className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors text-left flex items-center gap-2 ${
                                active
                                  ? 'border-emerald-500 bg-emerald-500/10 text-slate-900 dark:text-white'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                              } disabled:opacity-50`}
                            >
                              <span className={`w-2 h-2 rounded-sm shrink-0 ${s.accentBar}`} />
                              <span className="truncate">{s.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Follow-Up Date
                        </label>
                        <input
                          type="date"
                          value={drawerFollowUp}
                          disabled={!canWrite || locked}
                          onChange={(e) => setDrawerFollowUp(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white font-mono"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Owner / Advisor
                        </label>
                        <select
                          value={activeLead.assignedToName}
                          disabled={!canWrite || locked}
                          onChange={async (e) => {
                            const nextName = e.target.value;
                            const member = teamMembers.find((m) => m.displayName === nextName);
                            const nextUid = member ? member.id : activeLead.assignedToUid;
                            try {
                              await updateDoc(doc(db, 'leads', activeLead.id), {
                                assignedToUid: nextUid,
                                assignedToName: nextName,
                                updatedAt: serverTimestamp(),
                              });
                              setActiveLead({ ...activeLead, assignedToUid: nextUid, assignedToName: nextName });
                            } catch (err) {
                              handleFirestoreError(err, OperationType.UPDATE, `leads/${activeLead.id}`);
                            }
                          }}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                        >
                          <option value={activeLead.assignedToName}>{activeLead.assignedToName}</option>
                          {teamMembers
                            .filter((m) => m.displayName !== activeLead.assignedToName)
                            .map((m) => (
                              <option key={m.id} value={m.displayName}>
                                {m.displayName}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                        Call Notes & Attribution Details
                      </label>
                      <textarea
                        rows={5}
                        value={drawerNotes}
                        disabled={!canWrite || locked}
                        onChange={(e) => setDrawerNotes(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                      />
                    </div>
                  </>
                );
              })()}
            </div>

            {canWrite && (
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveLead(null)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={drawerSaving}
                  onClick={handleSaveDrawerDetails}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-60"
                >
                  {drawerSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Lead Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleCreateLead}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Add Lead to Pipeline
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Website
                </label>
                <select
                  value={newEntityId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setNewEntityId(nextId);
                    const ent = entities.find((item) => item.id === nextId);
                    if (ent) setNewPageRef(`${getWebsiteHost(ent, ent.id)}/contact`);
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  {entities.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      {ent.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Lead Source
                </label>
                <select
                  value={newSourceType}
                  onChange={(e) => setNewSourceType(e.target.value as 'organic' | 'google_ads')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  <option value="organic">Organic Website Form</option>
                  <option value="google_ads">Google Ads</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Page / Form Reference URL
                </label>
                <input
                  type="text"
                  required
                  value={newPageRef}
                  onChange={(e) => setNewPageRef(e.target.value)}
                  placeholder="venturezoneuae.com/contact"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Initial Stage
                </label>
                <select
                  value={newStage}
                  onChange={(e) => setNewStage(e.target.value as LeadStage)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  {PIPELINE_STAGES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Company Name
                </label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Falcon Ventures FZCO"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Contact Person
                </label>
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Amira Al Zaabi"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="amira@falconventures.ae"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Phone / WhatsApp
                </label>
                <input
                  type="text"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Jurisdiction / Zone
                </label>
                <input
                  type="text"
                  required
                  value={jurisdiction}
                  onChange={(e) => setJurisdiction(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Deal Value (AED)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={dealValueAed}
                  onChange={(e) => setDealValueAed(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Inquiry details..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Add Lead'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
