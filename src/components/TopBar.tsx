import React, { useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  LogOut,
  Menu,
  Moon,
  Plus,
  Sun,
} from 'lucide-react';
import { PushNotificationItem, formatTimestamp } from '../types/crm';
import { NavSection } from './Sidebar';

interface TopBarProps {
  activeSection: NavSection;
  userEmail: string;
  userName: string;
  roleLabel?: string;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenMobileMenu: () => void;
  onOpenQuickLead: () => void;
  canWriteLeads: boolean;
  notifications: PushNotificationItem[];
  pushPermission: NotificationPermission;
  onRequestPushPermission: () => void;
  onMarkNotificationRead: (id: string) => void;
  onSignOut: () => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  pipeline: 'Deals Pipeline',
  summary: 'Websites & Channel Summary',
  forms: 'Website Forms & Google Ads',
  automations: 'Custom Automation Rules',
  team: 'Team & Access Controls',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeSection,
  userEmail,
  userName,
  roleLabel,
  darkMode,
  onToggleDarkMode,
  onOpenMobileMenu,
  onOpenQuickLead,
  canWriteLeads,
  notifications,
  pushPermission,
  onRequestPushPermission,
  onMarkNotificationRead,
  onSignOut,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0F141F] flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
            CRM
          </span>
          <span className="hidden sm:inline text-slate-400 dark:text-slate-600">/</span>
          <h1 className="font-display font-semibold text-slate-900 dark:text-white truncate">
            {SECTION_TITLES[activeSection]}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {canWriteLeads && (
          <button
            type="button"
            onClick={onOpenQuickLead}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Add Lead</span>
            <span className="sm:hidden">Lead</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
          className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            aria-label="Open notifications"
            className="relative p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded bg-emerald-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl z-50 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Lead Notifications
                </span>
                {pushPermission !== 'granted' && (
                  <button
                    type="button"
                    onClick={onRequestPushPermission}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    Enable Push
                  </button>
                )}
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No notifications yet. New website & Google Ads leads appear here.
                  </div>
                ) : (
                  notifications.slice(0, 12).map((n) => (
                    <div
                      key={n.id}
                      className={`p-3.5 flex items-start justify-between gap-3 ${
                        n.read ? 'opacity-70' : 'bg-emerald-50/40 dark:bg-emerald-500/5'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          {n.title}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-snug">
                          {n.message}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-500">
                          {n.entityId} · {formatTimestamp(n.createdAt)}
                        </p>
                      </div>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationRead(n.id)}
                          aria-label="Mark notification as read"
                          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-emerald-600 dark:text-emerald-400 shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <div className="hidden md:flex flex-col items-end text-right pl-2 border-l border-slate-200 dark:border-slate-800">
          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate max-w-[180px]">
            {userName || userEmail}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
            {roleLabel ? `${roleLabel} · ${userEmail}` : userEmail}
          </span>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          aria-label="Sign out"
          title="Sign out"
          className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
