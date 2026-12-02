import React, { useState } from 'react';
import { ArrowRight, Building2, FileCheck2, ShieldCheck, Workflow } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';

export const AuthGate: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to complete sign-in. Please allow popups and try again.'
      );
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col justify-between">
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8 border-b border-slate-200 dark:border-slate-800/80">
        <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          Emirates Unified CRM
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-600 dark:text-slate-400">
          <a href="#platforms" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
            Platforms
          </a>
          <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
            Capabilities
          </a>
        </nav>
        <button
          type="button"
          onClick={handleSignIn}
          disabled={loading}
          className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          {loading ? 'Signing In...' : 'Sign In'}
        </button>
      </header>

      <main className="w-full max-w-6xl mx-auto px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-medium tracking-wide text-emerald-600 dark:text-emerald-400">
            UAE Corporate Services Ecosystem
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-tight text-slate-900 dark:text-white">
            One Command Center for Simply Biz, SimplyBizNest & VentureZone UAE
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
            Unify inbound company formation leads, UAE licensing and KYC documents, automated WhatsApp and email follow-ups, accounting ledger sync, and supervisor analytics across every current and upcoming venture.
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={handleSignIn}
              disabled={loading}
              className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60"
            >
              <span>{loading ? 'Authenticating Workspace...' : 'Continue with Google Workspace'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {errorMsg && (
            <p className="text-sm text-rose-600 dark:text-rose-400" role="alert">
              {errorMsg}
            </p>
          )}
        </div>

        <div id="platforms" className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Connected Live Entities</p>
            <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
              Multi-Platform Lead & Vault Sync
            </h2>
          </div>

          <div className="p-5 space-y-1">
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-sm text-slate-900 dark:text-white">Simply Biz</span>
              <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">simply-biz.com</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              UAE Business Setup & Corporate Services · Mainland & IFZA
            </p>
          </div>

          <div className="p-5 space-y-1">
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-sm text-slate-900 dark:text-white">SimplyBizNest</span>
              <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">simplybiznest.com</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              UAE Company Formation & Advisory · Shams, RAKEZ & Meydan
            </p>
          </div>

          <div className="p-5 space-y-1">
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-sm text-slate-900 dark:text-white">VentureZone UAE</span>
              <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">venturezone.ae</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Meridian Setup — Dubai Company Formation · DMCC & ADGM
            </p>
          </div>
        </div>
      </main>

      <section id="capabilities" className="w-full max-w-6xl mx-auto px-6 pb-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 border-t border-slate-200 dark:border-slate-800 pt-8">
          <div className="space-y-1.5">
            <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold">Pipedrive + Salesforce Pipeline</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Multi-stage Kanban and tabular views with AED valuation and advisor routing.
            </p>
          </div>
          <div className="space-y-1.5">
            <FileCheck2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold">UAE KYC & Document Vault</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Track MOA, Ejari, visas, and tax registrations with Google Drive and OneDrive sync.
            </p>
          </div>
          <div className="space-y-1.5">
            <Workflow className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold">Zapier-Style Automation Rules</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Trigger automated follow-ups, push alerts, and QuickBooks/Xero accounting syncs.
            </p>
          </div>
          <div className="space-y-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold">RBAC & Offline Mobile PWA</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Role-scoped team access, supervisor KPIs, and offline Firestore cache for field PROs.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
