import React from 'react';
import {
  BarChart3,
  Download,
  Globe,
  Kanban,
  Shield,
  X,
  Zap,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { BusinessEntity } from '../types/crm';

export type NavSection = 'pipeline' | 'summary' | 'forms' | 'automations' | 'team';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  entities: BusinessEntity[];
  selectedEntityId: string;
  onSelectEntity: (entityId: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'pipeline', label: 'Pipeline', icon: Kanban },
  { id: 'summary', label: 'Websites Summary', icon: BarChart3 },
  { id: 'forms', label: 'Website Forms & Ads', icon: Globe },
  { id: 'automations', label: 'Automations', icon: Zap },
  { id: 'team', label: 'Team & Roles', icon: Shield },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  entities,
  selectedEntityId,
  onSelectEntity,
  mobileOpen,
  onCloseMobile,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSModal, setShowIOSModal] = React.useState(false);

  const navContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#0F141F] border-r border-slate-200 dark:border-slate-800/90 w-60">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/90">
        <div className="min-w-0">
          <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap block">
            Emirates CRM
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
            3-Website Deal Pipeline
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-4 pt-5 pb-3">
        <label
          htmlFor="sidebar-entity-scope"
          className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
        >
          Website Filter
        </label>
        <select
          id="sidebar-entity-scope"
          value={selectedEntityId}
          onChange={(e) => onSelectEntity(e.target.value)}
          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        >
          <option value="all">All 3 Websites</option>
          {entities.map((ent) => (
            <option key={ent.id} value={ent.id}>
              {ent.name}
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto" aria-label="Primary CRM navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <div className="pt-5 px-2 space-y-2">
          <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Connected Websites
          </p>
          <div className="space-y-1">
            {entities.map((ent) => {
              const selected = selectedEntityId === ent.id;
              const cleanHost = ent.websiteUrl
                .replace(/^https?:\/\/(www\.)?/, '')
                .replace(/\/$/, '');
              return (
                <button
                  key={ent.id}
                  type="button"
                  onClick={() => {
                    onSelectEntity(selected ? 'all' : ent.id);
                    onSelectSection('pipeline');
                    onCloseMobile();
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors ${
                    selected
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {ent.name}
                  </div>
                  <div className="truncate text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {cleanHost}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800/90 space-y-2.5">
        {!isInstalled && isInstallable && (
          <button
            type="button"
            onClick={install}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Install Mobile App</span>
          </button>
        )}

        {!isInstalled && !isInstallable && isIOS && (
          <button
            type="button"
            onClick={() => setShowIOSModal(true)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Install on iOS</span>
          </button>
        )}

        <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
          Simply Biz · SimplyBizNest · VentureZone UAE
        </div>
      </div>

      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Install Emirates CRM on iOS
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              1. Tap the Share button in Safari.<br />
              2. Select Add to Home Screen for offline field access.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  );
};
