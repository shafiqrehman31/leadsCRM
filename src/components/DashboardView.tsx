import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  FileSpreadsheet,
  Printer,
} from 'lucide-react';
import { getAuthBearerHeader } from '../lib/firebase';
import {
  BusinessEntity,
  Lead,
  PIPELINE_STAGES,
  classifyLeadSource,
  formatAed,
  normalizeLeadStage,
} from '../types/crm';

interface DashboardViewProps {
  entities: BusinessEntity[];
  leads: Lead[];
  selectedEntityId: string;
  onSelectEntity: (id: string) => void;
  onOpenPipeline: (source?: 'all' | 'google_ads' | 'organic') => void;
  canExport: boolean;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  entities,
  leads,
  selectedEntityId,
  onSelectEntity,
  onOpenPipeline,
  canExport,
}) => {
  const [exporting, setExporting] = useState(false);

  const filteredLeads = useMemo(
    () => (selectedEntityId === 'all' ? leads : leads.filter((l) => l.entityId === selectedEntityId)),
    [leads, selectedEntityId]
  );

  const metrics = useMemo(() => {
    const googleAdsLeads = filteredLeads.filter((l) => classifyLeadSource(l.sourceChannel) === 'google_ads');
    const organicLeads = filteredLeads.filter((l) => classifyLeadSource(l.sourceChannel) === 'organic');
    const closedLeads = filteredLeads.filter((l) => normalizeLeadStage(l.stage) === 'lead_closed');
    const lostLeads = filteredLeads.filter((l) => normalizeLeadStage(l.stage) === 'lead_lost');
    const activeLeads = filteredLeads.filter((l) => {
      const s = normalizeLeadStage(l.stage);
      return s !== 'lead_closed' && s !== 'lead_lost';
    });

    const closedAed = closedLeads.reduce((sum, l) => sum + (l.dealValueAed || 0), 0);
    const activeAed = activeLeads.reduce((sum, l) => sum + (l.dealValueAed || 0), 0);
    const googleAdsAed = googleAdsLeads.reduce((sum, l) => sum + (l.dealValueAed || 0), 0);
    const organicAed = organicLeads.reduce((sum, l) => sum + (l.dealValueAed || 0), 0);
    const decided = closedLeads.length + lostLeads.length;
    const closeRate = decided > 0 ? Math.round((closedLeads.length / decided) * 100) : 0;

    return {
      totalCount: filteredLeads.length,
      activeCount: activeLeads.length,
      activeAed,
      googleAdsCount: googleAdsLeads.length,
      googleAdsAed,
      organicCount: organicLeads.length,
      organicAed,
      closedCount: closedLeads.length,
      closedAed,
      lostCount: lostLeads.length,
      closeRate,
    };
  }, [filteredLeads]);

  const websiteRows = useMemo(() => {
    return entities.map((ent) => {
      const entLeads = leads.filter((l) => l.entityId === ent.id);
      const googleAdsCount = entLeads.filter((l) => classifyLeadSource(l.sourceChannel) === 'google_ads').length;
      const organicCount = entLeads.filter((l) => classifyLeadSource(l.sourceChannel) === 'organic').length;
      const callbackCount = entLeads.filter((l) => normalizeLeadStage(l.stage) === 'follow_up').length;
      const closedList = entLeads.filter((l) => normalizeLeadStage(l.stage) === 'lead_closed');
      const lostCount = entLeads.filter((l) => normalizeLeadStage(l.stage) === 'lead_lost').length;
      const closedAed = closedList.reduce((sum, l) => sum + (l.dealValueAed || 0), 0);
      const cleanHost = ent.websiteUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

      return {
        entity: ent,
        cleanHost,
        totalCount: entLeads.length,
        googleAdsCount,
        organicCount,
        callbackCount,
        closedCount: closedList.length,
        lostCount,
        closedAed,
      };
    });
  }, [entities, leads]);

  const stageFunnel = useMemo(() => {
    const maxCount = Math.max(
      1,
      ...PIPELINE_STAGES.map((s) => filteredLeads.filter((l) => normalizeLeadStage(l.stage) === s.id).length)
    );
    return PIPELINE_STAGES.map((stage) => {
      const items = filteredLeads.filter((l) => normalizeLeadStage(l.stage) === stage.id);
      const valueAed = items.reduce((sum, l) => sum + (l.dealValueAed || 0), 0);
      return {
        ...stage,
        count: items.length,
        valueAed,
        pctWidth: items.length === 0 ? 0 : Math.max(6, Math.round((items.length / maxCount) * 100)),
      };
    });
  }, [filteredLeads]);

  const handleExportCsv = async () => {
    if (!canExport) return;
    setExporting(true);
    try {
      const headers = await getAuthBearerHeader();
      const response = await fetch('/api/reports/export', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ rows: filteredLeads }),
      });

      let csvText = '';
      if (response.ok) {
        csvText = await response.text();
      } else {
        const cols = ['Website', 'Company', 'Contact', 'Phone', 'Source_Reference', 'Stage', 'Value_AED'];
        const lines = [
          cols.join(','),
          ...filteredLeads.map((l) =>
            [
              l.entityName,
              l.companyName,
              l.contactName,
              l.phone,
              l.sourceChannel,
              normalizeLeadStage(l.stage),
              l.dealValueAed,
            ]
              .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
              .join(',')
          ),
        ];
        csvText = lines.join('\n');
      }

      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `emirates-crm-${selectedEntityId}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Website Scope Tabs + Export */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#111827] overflow-x-auto">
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

        {canExport && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        )}
      </div>

      {/* 4 Clean KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onOpenPipeline('all')}
          className="text-left p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-emerald-500/50 transition-colors space-y-2"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Pipeline</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {formatAed(metrics.activeAed)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.activeCount} active · {metrics.totalCount} total leads
          </p>
        </button>

        <button
          type="button"
          onClick={() => onOpenPipeline('google_ads')}
          className="text-left p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-sky-500/50 transition-colors space-y-2"
        >
          <p className="text-xs font-medium text-sky-600 dark:text-sky-400">Google Ads Leads</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {metrics.googleAdsCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formatAed(metrics.googleAdsAed)} attributed pipeline
          </p>
        </button>

        <button
          type="button"
          onClick={() => onOpenPipeline('organic')}
          className="text-left p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-emerald-500/50 transition-colors space-y-2"
        >
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Organic Website Leads</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {metrics.organicCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formatAed(metrics.organicAed)} organic form value
          </p>
        </button>

        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Lead Closed</p>
          <p className="font-mono text-2xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatAed(metrics.closedAed)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.closedCount} closed · {metrics.lostCount} lost ({metrics.closeRate}% win rate)
          </p>
        </div>
      </div>

      {/* 3-Website Breakdown + 6-Stage Distribution */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Leads by Website
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Organic form entries vs Google Ads leads across your 3 websites
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenPipeline('all')}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Open Board</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5 font-medium">Website</th>
                  <th className="py-3 px-3 font-medium text-right">Google Ads</th>
                  <th className="py-3 px-3 font-medium text-right">Organic</th>
                  <th className="py-3 px-3 font-medium text-right">Follow-up</th>
                  <th className="py-3 px-3 font-medium text-right">Won / Closed</th>
                  <th className="py-3 px-5 font-medium text-right">Closed AED</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {websiteRows.map((row) => (
                  <tr
                    key={row.entity.id}
                    onClick={() => {
                      onSelectEntity(row.entity.id);
                      onOpenPipeline('all');
                    }}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-5">
                      <div className="font-medium text-slate-900 dark:text-white">{row.entity.name}</div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {row.cleanHost}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                      {row.googleAdsCount}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {row.organicCount}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      {row.callbackCount}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200">
                      {row.closedCount} / {row.totalCount}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatAed(row.closedAed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 6-Stage Breakdown */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Deals by Stage
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current count and AED value across all 8 pipeline stages
            </p>
          </div>

          <div className="space-y-3 pt-1">
            {stageFunnel.map((stage) => (
              <div key={stage.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className={`font-semibold ${stage.colorClass}`}>
                    {stage.label}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {stage.count} · {formatAed(stage.valueAed)}
                  </span>
                </div>
                <div className="w-full h-2 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full ${stage.accentBar}`}
                    style={{ width: `${stage.pctWidth}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
