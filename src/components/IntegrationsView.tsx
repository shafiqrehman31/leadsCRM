import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  RefreshCw,
  Search,
  Send,
  Webhook,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, getAuthBearerHeader } from '../lib/firebase';
import {
  BusinessEntity,
  Lead,
  PIPELINE_STAGES,
  classifyLeadSource,
  normalizeLeadStage,
  resolveLeadTrackingCode,
} from '../types/crm';

interface IntegrationsViewProps {
  entities: BusinessEntity[];
  leads: Lead[];
  userUid: string;
  userEmail?: string;
  userName: string;
  canManageIntegrations: boolean;
  onNotify: (params: { title: string; message: string; type: 'sync' | 'lead'; entityId: string }) => void;
  onOpenPipelineLeads?: (entityId: string, source: 'all' | 'google_ads' | 'organic') => void;
}

const DEFAULT_URLS: Record<string, string> = {
  'simply-biz': 'https://www.simply-biz.com/contact',
  simplybiznest: 'https://simplybiznest.com/inquiry',
  venturezone: 'https://venturezoneuae.com/contact',
};

export const IntegrationsView: React.FC<IntegrationsViewProps> = ({
  entities,
  leads,
  userUid,
  userEmail,
  userName,
  canManageIntegrations,
  onNotify,
  onOpenPipelineLeads,
}) => {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lastTestedTarget, setLastTestedTarget] = useState<{
    entityId: string;
    source: 'organic' | 'google_ads';
  } | null>(null);

  // Webhook key setup state
  const [whConfigured, setWhConfigured] = useState(false);
  const [envConfigured, setEnvConfigured] = useState(false);
  const [durableQueueMode, setDurableQueueMode] = useState<'kv' | 'memory'>('memory');
  const [firebaseConfigLoaded, setFirebaseConfigLoaded] = useState(true);
  const [publicAppUrl, setPublicAppUrl] = useState<string | null>(null);
  const [customPublicUrl, setCustomPublicUrl] = useState('https://leadscrm-one.vercel.app');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<'js' | 'html' | 'curl'>('html');
  const [useUniversalEndpoint, setUseUniversalEndpoint] = useState(true);

  // Inbound website form & Google Ads tester state
  const [sourceMode, setSourceMode] = useState<'organic' | 'google_ads'>('organic');
  const [whEntitySlug, setWhEntitySlug] = useState('venturezone');
  const [whCompany, setWhCompany] = useState('Horizon Real Estate FZCO');
  const [whContact, setWhContact] = useState('Rashid Al Nuaimi');
  const [whEmail, setWhEmail] = useState('rashid@horizonre.ae');
  const [whPhone, setWhPhone] = useState('+971 50 778 2104');
  const [whJurisdiction, setWhJurisdiction] = useState('DMCC Dubai');
  const [whValue, setWhValue] = useState('42000');
  const [whLandingUrl, setWhLandingUrl] = useState('https://venturezoneuae.com/contact');
  const [whReferrer, setWhReferrer] = useState('https://www.google.com/');
  const [whCampaign, setWhCampaign] = useState('dubai-company-formation-search');
  const [whGclid, setWhGclid] = useState('Cj0KCQiA-test-gclid-9842');
  const [testingWh, setTestingWh] = useState(false);

  // Live Application Progress Tracker state (Simply Biz, SimplyBizNest, VentureZone UAE)
  const [trackerCodeInput, setTrackerCodeInput] = useState('');
  const [trackerLoading, setTrackerLoading] = useState(false);
  const [trackerBulkSyncing, setTrackerBulkSyncing] = useState(false);
  const [trackerBulkFeedback, setTrackerBulkFeedback] = useState<string | null>(null);
  const [trackerError, setTrackerError] = useState<string | null>(null);
  const [trackerResult, setTrackerResult] = useState<{
    trackingCode: string;
    leadId: string;
    entityId: string;
    entityName: string;
    websiteUrl: string;
    companyName: string;
    serviceRequired: string;
    jurisdiction: string;
    stage: string;
    stageLabel: string;
    stageIndex: number;
    progressPct: number;
    formationStatus: string;
    updatedAt: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await getAuthBearerHeader();
        const resp = await fetch('/api/webhooks/config', { headers });
        if (resp.ok && active) {
          const data = (await resp.json()) as {
            configured: boolean;
            envConfigured: boolean;
            firebaseConfigLoaded?: boolean;
            durableQueue?: 'kv' | 'memory';
            publicAppUrl?: string | null;
          };
          setWhConfigured(data.configured);
          setEnvConfigured(data.envConfigured);
          if (typeof data.firebaseConfigLoaded === 'boolean') {
            setFirebaseConfigLoaded(data.firebaseConfigLoaded);
          }
          if (data.durableQueue) {
            setDurableQueueMode(data.durableQueue);
          }
          setPublicAppUrl(data.publicAppUrl || null);
        }
      } catch {
        // Ignore offline state
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleGenerateWebhookSecret = async () => {
    if (!canManageIntegrations) return;
    try {
      const headers = await getAuthBearerHeader();
      const resp = await fetch('/api/webhooks/claim-secret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({}),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { secret: string };
        setRevealedSecret(data.secret);
        setWhConfigured(true);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to generate webhook key.');
    }
  };

  const copyValue = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const currentOrigin =
    publicAppUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const isDevPreview = currentOrigin.includes('ais-dev-') || currentOrigin.includes('localhost');
  const externalOrigin = (customPublicUrl.trim() || (isDevPreview ? 'https://leadscrm-one.vercel.app' : currentOrigin)).replace(/\/$/, '');
  const webhookBaseUrl = useUniversalEndpoint
    ? `${externalOrigin}/api/webhooks/leads`
    : `${externalOrigin}/api/webhooks/leads/${whEntitySlug}`;
  const trackerApiUrl = `${externalOrigin}/api/tracker/status`;
  const secretPlaceholder = revealedSecret || 'YOUR_CRM_WEBHOOK_SECRET';

  const TRACKED_PORTALS = [
    { id: 'simply-biz', label: '1- Simply Biz', url: 'https://simply-biz.com/' },
    { id: 'simplybiznest', label: '2- SimplyBizNest', url: 'https://simplybiznest.com/' },
    { id: 'venturezone', label: '3- VentureZone UAE', url: 'https://venturezoneuae.com/' },
  ];

  const recentTrackedLeads = leads.slice(0, 6).map((l) => ({
    code: resolveLeadTrackingCode(l),
    companyName: l.companyName,
    entityName: l.entityName,
    stage: normalizeLeadStage(l.stage),
  }));

  const handleSyncAllToWebsites = async () => {
    if (trackerBulkSyncing || leads.length === 0) return;
    setTrackerBulkSyncing(true);
    setTrackerBulkFeedback(null);
    try {
      const headers = await getAuthBearerHeader();
      const items = leads.slice(0, 40).map((l) => ({
        id: l.id,
        leadCode: resolveLeadTrackingCode(l),
        entityId: l.entityId,
        entityName: l.entityName,
        companyName: l.companyName,
        serviceRequired: l.serviceRequired || l.serviceType || 'Company Formation',
        jurisdiction: l.jurisdiction,
        stage: l.stage,
        formationStatus: l.formationStatus || '',
        email: l.email,
        dealValueAed: l.dealValueAed,
      }));
      const resp = await fetch('/api/tracker/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ syncWebsites: true, items }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        syncedCount?: number;
        websiteSyncResults?: Array<{
          website: string;
          synced: boolean;
          error?: string;
        }>;
        error?: string;
      };
      if (!resp.ok) {
        setTrackerBulkFeedback(data.error || `Sync failed (HTTP ${resp.status}).`);
        return;
      }
      const results = data.websiteSyncResults || [];
      const okCount = results.filter((r) => r.synced).length;
      const failCount = results.length - okCount;
      const firstErr = results.find((r) => !r.synced && r.error)?.error;
      setTrackerBulkFeedback(
        `Synced ${data.syncedCount || items.length} CRM tracker records and pushed ${okCount} live website updates` +
          (failCount > 0 ? ` (${failCount} reported warnings${firstErr ? `: ${firstErr}` : ''}).` : '.')
      );
    } catch (err) {
      setTrackerBulkFeedback(err instanceof Error ? err.message : 'Unable to sync leads to live websites.');
    } finally {
      setTrackerBulkSyncing(false);
    }
  };

  const handleLookupTracker = async (rawCode?: string) => {
    const code = (rawCode ?? trackerCodeInput).trim().toUpperCase();
    if (!code) {
      setTrackerError('Enter an application tracking code (e.g. SB-..., SBN-..., VZ-...).');
      setTrackerResult(null);
      return;
    }
    setTrackerCodeInput(code);
    setTrackerLoading(true);
    setTrackerError(null);
    try {
      let resp = await fetch(`/api/tracker/status?code=${encodeURIComponent(code)}`);
      if (resp.status === 404) {
        const localLead = leads.find(
          (l) => resolveLeadTrackingCode(l).toUpperCase() === code
        );
        if (localLead) {
          const headers = await getAuthBearerHeader();
          await fetch('/api/tracker/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({
              syncWebsites: true,
              items: [
                {
                  id: localLead.id,
                  leadCode: code,
                  entityId: localLead.entityId,
                  entityName: localLead.entityName,
                  companyName: localLead.companyName,
                  serviceRequired: localLead.serviceRequired || localLead.serviceType || 'Company Formation',
                  jurisdiction: localLead.jurisdiction,
                  stage: localLead.stage,
                  formationStatus: localLead.formationStatus || '',
                  email: localLead.email,
                  dealValueAed: localLead.dealValueAed,
                },
              ],
            }),
          });
          resp = await fetch(`/api/tracker/status?code=${encodeURIComponent(code)}`);
        }
      }
      const data = (await resp.json().catch(() => ({}))) as {
        found?: boolean;
        tracking?: typeof trackerResult;
        error?: string;
      };
      if (resp.ok && data.found && data.tracking) {
        setTrackerResult(data.tracking);
      } else {
        setTrackerResult(null);
        setTrackerError(data.error || `No application found for "${code}".`);
      }
    } catch (err) {
      setTrackerResult(null);
      setTrackerError(err instanceof Error ? err.message : 'Unable to reach Live Application Progress Tracker API.');
    } finally {
      setTrackerLoading(false);
    }
  };

  const trackerWidgetSnippet = `<!-- Live Application Progress Tracker Widget for Simply Biz, SimplyBizNest & VentureZone UAE -->
<div id="crm-app-tracker" style="max-width:720px;font-family:system-ui,sans-serif;border:1px solid #e2e8f0;border-radius:12px;padding:16px">
  <form id="crm-tracker-form" style="display:flex;gap:8px;flex-wrap:wrap">
    <input id="crm-tracker-code" placeholder="Enter Tracking Code (e.g. SB-..., SBN-..., VZ-...)" required style="flex:1;min-width:220px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px" />
    <button type="submit" style="padding:10px 16px;background:#059669;color:#fff;border:0;border-radius:8px;font-weight:600;cursor:pointer">Track Status</button>
  </form>
  <div id="crm-tracker-result" style="margin-top:14px;font-size:13px;color:#334155"></div>
</div>
<script>
(function () {
  var API_BASE = "${trackerApiUrl}";
  var form = document.getElementById("crm-tracker-form");
  var input = document.getElementById("crm-tracker-code");
  var out = document.getElementById("crm-tracker-result");
  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    var code = (input.value || "").trim().toUpperCase();
    if (!code) return;
    out.textContent = "Checking live pipeline status...";
    try {
      var res = await fetch(API_BASE + "?code=" + encodeURIComponent(code));
      var data = await res.json();
      if (!res.ok || !data.found) {
        out.textContent = data.error || "Tracking code not found.";
        return;
      }
      var t = data.tracking;
      var steps = (data.stages || []).map(function (st, idx) {
        var done = idx <= t.stageIndex;
        return '<li style="padding:4px 0;color:' + (done ? "#047857" : "#94a3b8") + ';font-weight:' + (idx === t.stageIndex ? "700" : "500") + '">' +
          (idx + 1) + ". " + st.label + (idx === t.stageIndex ? " (Current)" : "") + "</li>";
      }).join("");
      out.innerHTML = '<div><strong>' + t.companyName + '</strong> · ' + t.entityName + ' (' + t.progressPct + '%)</div>' +
        '<div style="margin:6px 0">Current Stage: <strong>' + t.stageLabel + '</strong>' + (t.formationStatus ? ' · ' + t.formationStatus : '') + '</div>' +
        '<ol style="margin:8px 0 0 18px;padding:0">' + steps + '</ol>';
    } catch (err) {
      out.textContent = "Unable to connect to tracker service.";
    }
  });
})();
</script>`;

  const jsFormSnippet = `<!-- Paste before </body> on ${useUniversalEndpoint ? 'all 3 websites (auto-detects site)' : whEntitySlug} -->
<script>
(function() {
  var q = new URLSearchParams(window.location.search);
  if (q.get("gclid")) sessionStorage.setItem("crm_gclid", q.get("gclid"));
  if (q.get("utm_source")) sessionStorage.setItem("crm_utm_source", q.get("utm_source"));
  if (q.get("utm_medium")) sessionStorage.setItem("crm_utm_medium", q.get("utm_medium"));
  if (q.get("utm_campaign")) sessionStorage.setItem("crm_utm_campaign", q.get("utm_campaign"));
})();

// Call sendLeadToCRM(formData) inside your website's form submit handler (Contact page or Cost Calculator):
async function sendLeadToCRM(form) {
  var full = [form.firstName || form.first_name || "", form.lastName || form.last_name || ""].join(" ").trim();
  await fetch("${webhookBaseUrl}", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CRM-Webhook-Secret": "${secretPlaceholder}"
    },
    body: JSON.stringify({
      companyName: form.companyName || form.company || "",
      contactName: form.contactName || form.name || form.fullName || full || "",
      email: form.email || form.workEmail || "",
      phone: form.phone || form.phoneNumber || form.whatsappNumber || form.mobile || "",
      serviceType: form.serviceType || form.service || form.subject || "",
      jurisdiction: form.jurisdiction || "",
      notes: form.message || form.notes || form.enquiry || "",
      formLabel: form.formLabel || document.title || window.location.pathname,
      landingUrl: window.location.href,
      referrer: document.referrer || "Direct",
      utm_source: sessionStorage.getItem("crm_utm_source") || "",
      utm_medium: sessionStorage.getItem("crm_utm_medium") || "",
      utm_campaign: sessionStorage.getItem("crm_utm_campaign") || "",
      gclid: sessionStorage.getItem("crm_gclid") || ""
    })
  });
}
</script>`;

  const htmlFormSnippet = `<!-- Paste right before </body> on ${useUniversalEndpoint ? 'all 3 websites (auto-detects site & works on /contact + Cost Calculator)' : whEntitySlug} -->
<script>
(function () {
  var CRM_URL = "${webhookBaseUrl}";
  var CRM_SECRET = "${secretPlaceholder}";

  var q = new URLSearchParams(window.location.search);
  ["gclid", "utm_source", "utm_medium", "utm_campaign"].forEach(function (k) {
    if (q.get(k)) sessionStorage.setItem("crm_" + k, q.get(k));
  });

  function unwrapObj(raw) {
    if (!raw || typeof raw !== "object") return null;
    var nested = raw.formData || raw.data || raw.fields || raw.submission || raw.payload;
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      return Object.assign({}, nested, raw);
    }
    return raw;
  }

  function parseBodyAny(body) {
    if (!body) return null;
    try {
      if (typeof body === "string") {
        var trimmed = body.trim();
        if (trimmed.charAt(0) === "{") return JSON.parse(trimmed);
        if (trimmed.indexOf("=") !== -1) {
          var usp = new URLSearchParams(trimmed);
          var out = {};
          usp.forEach(function (v, k) { if (v && !out[k]) out[k] = v; });
          return out;
        }
      } else if (typeof FormData !== "undefined" && body instanceof FormData) {
        var fdOut = {};
        body.forEach(function (v, k) { if (typeof v === "string" && v.trim() && !fdOut[k]) fdOut[k] = v.trim(); });
        return fdOut;
      } else if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
        var spOut = {};
        body.forEach(function (v, k) { if (v && !spOut[k]) spOut[k] = v; });
        return spOut;
      }
    } catch (e) {}
    return null;
  }

  var recentKeys = {};
  function sendToCRM(rawData) {
    var data = unwrapObj(rawData);
    if (!data) return;
    var hasContact = data.contactName || data.name || data.fullName || data.full_name ||
      data.firstName || data.first_name || data.clientName || data.senderName ||
      data["your-name"] || data["Client Name"] || data.email || data["Client Email"] ||
      data.clientEmail || data.senderEmail || data["your-email"] || data.replyTo || data.replyto ||
      data.phone || data.phoneNumber || data.contactNumber || data["Phone / WhatsApp"] ||
      data.whatsappNumber || data["your-phone"] || data.mobile || data.tel;
    if (!hasContact) return;

    var dedupeKey = String(
      data.trackingCode || data.leadRef || data.inquiryId || data["Lead ID"] ||
      ((data.email || data["Client Email"] || data["your-email"] || data.replyTo || data.replyto || "") + "|" +
       (data.whatsappNumber || data.phone || data.phoneNumber || data["Phone / WhatsApp"] || data["your-phone"] || ""))
    ).toLowerCase();
    var now = Date.now();
    if (dedupeKey && dedupeKey !== "|" && recentKeys[dedupeKey] && now - recentKeys[dedupeKey] < 8000) return;
    if (dedupeKey && dedupeKey !== "|") recentKeys[dedupeKey] = now;

    var payload = Object.assign({}, data, {
      formLabel: data.formLabel || document.title || window.location.pathname,
      landingUrl: data.landingUrl || window.location.href,
      referrer: data.referrer || document.referrer || "Direct",
      utm_source: data.utm_source || sessionStorage.getItem("crm_utm_source") || "",
      utm_medium: data.utm_medium || sessionStorage.getItem("crm_utm_medium") || "",
      utm_campaign: data.utm_campaign || sessionStorage.getItem("crm_utm_campaign") || "",
      gclid: data.gclid || sessionStorage.getItem("crm_gclid") || ""
    });
    fetch(CRM_URL, {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        "X-CRM-Webhook-Secret": CRM_SECRET
      },
      body: JSON.stringify(payload)
    }).catch(function () {});
  }

  function isFormSubmitEndpoint(url) {
    if (!url || url.indexOf("/api/webhooks/leads") !== -1 || url.indexOf("/api/leads/key-event") !== -1) return false;
    var u = url.toLowerCase();
    return u.indexOf("/api/leads") !== -1 ||
      u.indexOf("/api/contact") !== -1 ||
      u.indexOf("/api/inquiry") !== -1 ||
      u.indexOf("/api/enquiry") !== -1 ||
      u.indexOf("/api/inquiries") !== -1 ||
      u.indexOf("/api/pipedrive") !== -1 ||
      u.indexOf("/api/send-") !== -1 ||
      u.indexOf("/api/email") !== -1 ||
      u.indexOf("/api/mail") !== -1 ||
      u.indexOf("/api/form") !== -1 ||
      u.indexOf("/api/submit") !== -1 ||
      u.indexOf("/api/quote") !== -1 ||
      u.indexOf("/api/proposal") !== -1 ||
      u.indexOf("/api/calculator") !== -1 ||
      u.indexOf("admin-ajax.php") !== -1 ||
      u.indexOf("wp-json/") !== -1 ||
      u.indexOf("api.web3forms.com/submit") !== -1 ||
      u.indexOf("formsubmit.co/ajax") !== -1 ||
      u.indexOf("formspree.io") !== -1;
  }

  function isIgnoredAnalyticsUrl(url) {
    var u = (url || "").toLowerCase();
    return !u || u.indexOf("/api/webhooks/leads") !== -1 || u.indexOf("/api/leads/key-event") !== -1 ||
      u.indexOf("google-analytics") !== -1 || u.indexOf("googletagmanager") !== -1 ||
      u.indexOf("facebook.com") !== -1 || u.indexOf("doubleclick") !== -1;
  }

  var origFetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      var url = typeof input === "string" ? input : (input && input.url) || "";
      var method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
      if (method === "POST" && !isIgnoredAnalyticsUrl(url) && init && init.body) {
        var parsed = parseBodyAny(init.body);
        if (parsed && (isFormSubmitEndpoint(url) || parsed.email || parsed.phone || parsed.phoneNumber || parsed.contactName || parsed["your-email"])) {
          sendToCRM(parsed);
        }
      }
    } catch (e) {}
    return origFetch.apply(this, arguments);
  };

  if (typeof XMLHttpRequest !== "undefined") {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this._crmMethod = String(method || "GET").toUpperCase();
      this._crmUrl = String(url || "");
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      try {
        if (this._crmMethod === "POST" && !isIgnoredAnalyticsUrl(this._crmUrl) && body) {
          var parsedXhr = parseBodyAny(body);
          if (parsedXhr && (isFormSubmitEndpoint(this._crmUrl) || parsedXhr.email || parsedXhr.phone || parsedXhr.phoneNumber || parsedXhr.contactName || parsedXhr["your-email"])) {
            sendToCRM(parsedXhr);
          }
        }
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
  }

  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form || form.tagName !== "FORM") return;
    var fd = new FormData(form);
    var first = fd.get("firstName") || fd.get("first_name") || "";
    var last = fd.get("lastName") || fd.get("last_name") || "";
    var full = [first, last].join(" ").trim();
    var contactName = fd.get("name") || fd.get("fullName") || fd.get("full_name") || fd.get("your-name") || fd.get("clientName") || full || "";
    var companyName = fd.get("company") || fd.get("companyName") || fd.get("your-company") || "";
    var email = fd.get("email") || fd.get("your-email") || fd.get("workEmail") || "";
    var phone = fd.get("phone") || fd.get("phoneNumber") || fd.get("contactNumber") || fd.get("whatsappNumber") || fd.get("your-phone") || fd.get("mobile") || fd.get("tel") || "";
    var serviceType = fd.get("serviceType") || fd.get("service") || fd.get("subject") || fd.get("your-subject") || "";
    var jurisdiction = fd.get("jurisdiction") || fd.get("emirate") || "";
    var notes = fd.get("message") || fd.get("your-message") || fd.get("notes") || fd.get("enquiry") || "";

    if (!contactName || !email || !phone) {
      var fields = form.querySelectorAll("input, textarea, select");
      fields.forEach(function (el) {
        var val = (el.value || "").trim();
        if (!val || el.type === "hidden" || el.type === "submit") return;
        var hint = ((el.type || "") + " " + (el.name || "") + " " + (el.id || "") + " " + (el.placeholder || "")).toLowerCase();
        if (!email && (el.type === "email" || hint.indexOf("email") !== -1)) email = val;
        else if (!phone && (el.type === "tel" || hint.indexOf("phone") !== -1 || hint.indexOf("whatsapp") !== -1 || hint.indexOf("mobile") !== -1)) phone = val;
        else if (!companyName && hint.indexOf("company") !== -1) companyName = val;
        else if (!serviceType && (el.tagName === "SELECT" || hint.indexOf("service") !== -1 || hint.indexOf("subject") !== -1)) serviceType = val;
        else if (!contactName && el.tagName === "INPUT" && (hint.indexOf("name") !== -1 || el.type === "text")) contactName = val;
        else if (!notes && el.tagName === "TEXTAREA") notes = val;
      });
    }

    sendToCRM({
      contactName: contactName,
      companyName: companyName,
      email: email,
      phone: phone,
      serviceType: serviceType,
      jurisdiction: jurisdiction,
      notes: notes
    });
  }, true);
})();
</script>`;

  const curlSnippet = `curl -X POST "${webhookBaseUrl}" \\
  -H "Content-Type: application/json" \\
  -H "X-CRM-Webhook-Secret: ${secretPlaceholder}" \\
  -d '{
    "companyName": "${whCompany}",
    "contactName": "${whContact}",
    "email": "${whEmail}",
    "phone": "${whPhone}",
    "jurisdiction": "${whJurisdiction}",
    "dealValueAed": ${Number(whValue) || 35000},
    "sourceType": "${sourceMode}",
    "landingUrl": "${whLandingUrl}",${
      sourceMode === 'google_ads'
        ? `\n    "utm_source": "google",\n    "utm_medium": "cpc",\n    "utm_campaign": "${whCampaign}",\n    "gclid": "${whGclid}"`
        : `\n    "referrer": "${whReferrer}"`
    }
  }'`;

  const handleSimulateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageIntegrations) return;
    setTestingWh(true);
    setFeedback(null);
    try {
      const headers = await getAuthBearerHeader();
      const payload =
        sourceMode === 'google_ads'
          ? {
              companyName: whCompany,
              contactName: whContact,
              email: whEmail,
              phone: whPhone,
              jurisdiction: whJurisdiction,
              serviceType: 'Google Ads Inquiry',
              dealValueAed: Number(whValue) || 35000,
              sourceType: 'google_ads',
              utm_source: 'google',
              utm_medium: 'cpc',
              utm_campaign: whCampaign,
              gclid: whGclid,
              landingUrl: whLandingUrl,
            }
          : {
              companyName: whCompany,
              contactName: whContact,
              email: whEmail,
              phone: whPhone,
              jurisdiction: whJurisdiction,
              serviceType: 'Organic Website Form',
              dealValueAed: Number(whValue) || 35000,
              sourceType: 'organic',
              landingUrl: whLandingUrl,
              referrer: whReferrer,
            };

      const resp = await fetch(`/api/webhooks/leads/${encodeURIComponent(whEntitySlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const errBody = (await resp.json()) as { error?: string };
        throw new Error(errBody.error || 'Webhook test failed.');
      }
      const data = (await resp.json()) as {
        receiptId: string;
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
      };

      const entityObj = entities.find((ent) => ent.slug === whEntitySlug) || entities[0];
      const leadId = `lead_web_${Date.now()}`;
      await setDoc(doc(db, 'leads', leadId), {
        id: leadId,
        entityId: entityObj.id,
        entityName: entityObj.name,
        companyName: data.normalizedLead.companyName,
        contactName: data.normalizedLead.contactName,
        email: data.normalizedLead.email,
        phone: data.normalizedLead.phone,
        stage: 'new_lead',
        dealValueAed: data.normalizedLead.dealValueAed,
        jurisdiction: data.normalizedLead.jurisdiction,
        serviceType: data.normalizedLead.serviceType,
        sourceChannel: data.normalizedLead.sourceChannel,
        assignedToUid: userUid,
        assignedToName: (userName || 'Advisor').trim().length >= 2 ? (userName || 'Advisor').trim().slice(0, 120) : 'Advisor',
        department: 'Sales & Advisory',
        priority: 'high',
        nextFollowUpAt: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        notes: `${data.normalizedLead.notes}\nReceipt: ${data.receiptId}`.slice(0, 2000),
        memberUids: Array.from(new Set([...(entityObj.memberUids || []), userUid].filter(Boolean))).slice(0, 30),
        memberEmails: Array.from(
          new Set(
            [
              ...(entityObj.memberEmails || []),
              userEmail || '',
              userEmail ? userEmail.toLowerCase() : '',
            ].filter(Boolean)
          )
        ).slice(0, 30),
        ownerId: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setLastTestedTarget({ entityId: entityObj.id, source: sourceMode });
      setFeedback(
        `Saved to "New Lead" for ${entityObj.name} (${data.normalizedLead.sourceChannel}).`
      );
      onNotify({
        title: `New ${sourceMode === 'google_ads' ? 'Google Ads' : 'Organic'} Lead`,
        message: `${data.normalizedLead.companyName} · ${data.normalizedLead.sourceChannel}`,
        type: 'lead',
        entityId: entityObj.id,
      });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Test submission failed.');
    } finally {
      setTestingWh(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Setup Checklist Banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
          <div className="space-y-2 text-xs flex-1 min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Public Webhook Setup (One Shared CRM_WEBHOOK_SECRET for All 3 Websites)
            </h2>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              Status:{' '}
              <span className={`font-semibold ${whConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {envConfigured
                  ? 'CRM_WEBHOOK_SECRET active via Environment Secrets'
                  : whConfigured
                  ? 'Active for this session (save CRM_WEBHOOK_SECRET in Vercel / AI Studio Environment Variables)'
                  : 'Not configured yet — click Generate Webhook Key below'}
              </span>
              {' · '}Queue Mode:{' '}
              <span className={`font-semibold ${durableQueueMode === 'kv' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {durableQueueMode === 'kv'
                  ? 'Durable Redis KV (persists 24/7 across cold starts)'
                  : 'Server Memory (keep CRM tab open or add KV_REST_API_URL + KV_REST_API_TOKEN on Vercel)'}
              </span>
              {!firebaseConfigLoaded && (
                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                  {' · '}Warning: Server Firebase config missing
                </span>
              )}
            </p>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              For Vercel (<code className="font-mono text-[11px]">leadscrm-one.vercel.app</code>): add <code className="font-mono text-[11px]">CRM_WEBHOOK_SECRET</code> (and optional Upstash/Vercel <code className="font-mono text-[11px]">KV_REST_API_URL</code> + <code className="font-mono text-[11px]">KV_REST_API_TOKEN</code> so leads persist even when no CRM tab is open), redeploy with the latest code, and paste the updated HTML Auto-Capture snippet below into your website&apos;s <code className="font-mono text-[11px]">index.html</code> (covering both the Instant Setup Cost Calculator and <code className="font-mono text-[11px]">venturezoneuae.com/contact</code> via <code className="font-mono text-[11px]">fetch</code>, <code className="font-mono text-[11px]">XMLHttpRequest</code>, <code className="font-mono text-[11px]">FormData</code>, and HTML form submits).
            </p>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
              <label htmlFor="public-crm-url" className="text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
                Live CRM URL:
              </label>
              <input
                id="public-crm-url"
                type="url"
                value={customPublicUrl}
                onChange={(e) => setCustomPublicUrl(e.target.value)}
                placeholder="https://leadscrm-one.vercel.app"
                className="flex-1 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <span>{feedback}</span>
          {onOpenPipelineLeads && lastTestedTarget && (
            <button
              type="button"
              onClick={() => onOpenPipelineLeads(lastTestedTarget.entityId, lastTestedTarget.source)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap self-start sm:self-auto"
            >
              View in Pipeline
            </button>
          )}
        </div>
      )}

      {/* 3 Connected Website Webhook Endpoints */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {entities.map((ent) => {
          const entLeads = leads.filter((l) => l.entityId === ent.id);
          const gadsCount = entLeads.filter((l) => classifyLeadSource(l.sourceChannel) === 'google_ads').length;
          const orgCount = entLeads.filter((l) => classifyLeadSource(l.sourceChannel) === 'organic').length;
          const endpointUrl = `${externalOrigin}/api/webhooks/leads/${ent.slug}`;
          const host = ent.websiteUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

          return (
            <div
              key={ent.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Globe className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {ent.name}
                    </h3>
                  </div>
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {host}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue(ent.id, endpointUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                >
                  {copiedKey === ent.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copy URL</span>
                </button>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0F141F] font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {endpointUrl}
              </div>

              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                <span className="text-sky-600 dark:text-sky-400 font-medium">
                  {gadsCount} Google Ads
                </span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {orgCount} Organic
                </span>
                {onOpenPipelineLeads && (
                  <button
                    type="button"
                    onClick={() => onOpenPipelineLeads(ent.id, 'all')}
                    className="text-slate-600 dark:text-slate-300 hover:underline font-medium"
                  >
                    Open
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Organic & Google Ads Test Simulator + Form Code */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-2.5">
            <Webhook className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Test Website Form &amp; Get Live Embed Snippet
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Test an Organic form or Google Ads lead locally, and copy the embed snippet onto your website.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0F141F]">
              <button
                type="button"
                onClick={() => setSourceMode('organic')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  sourceMode === 'organic'
                    ? 'bg-white dark:bg-[#1E293B] text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Organic Form
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('google_ads')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  sourceMode === 'google_ads'
                    ? 'bg-white dark:bg-[#1E293B] text-sky-600 dark:text-sky-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Google Ads
              </button>
            </div>

            {canManageIntegrations && !envConfigured && (
              <button
                type="button"
                onClick={handleGenerateWebhookSecret}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <KeyRound className="w-3.5 h-3.5 text-emerald-500" />
                <span>{whConfigured ? 'Rotate Webhook Key' : 'Generate Webhook Key'}</span>
              </button>
            )}
          </div>
        </div>

        {revealedSecret && (
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 min-w-0">
              <span className="text-slate-500 dark:text-slate-400 block">
                Active Webhook Secret Key (already inserted into the code snippets below):
              </span>
              <code className="font-mono text-emerald-600 dark:text-emerald-400 break-all">
                {revealedSecret}
              </code>
            </div>
            <button
              type="button"
              onClick={() => copyValue('secret', revealedSecret)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium shrink-0 self-start sm:self-auto"
            >
              {copiedKey === 'secret' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>Copy Key</span>
            </button>
          </div>
        )}

        <form onSubmit={handleSimulateLead} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              value={whEntitySlug}
              onChange={(e) => {
                const slug = e.target.value;
                setWhEntitySlug(slug);
                if (DEFAULT_URLS[slug]) setWhLandingUrl(DEFAULT_URLS[slug]);
              }}
              aria-label="Target website"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              {entities.map((ent) => (
                <option key={ent.id} value={ent.slug}>
                  {ent.name}
                </option>
              ))}
            </select>

            <input
              type="url"
              required
              value={whLandingUrl}
              onChange={(e) => setWhLandingUrl(e.target.value)}
              placeholder="Form Page URL"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white font-mono"
            />

            {sourceMode === 'google_ads' ? (
              <>
                <input
                  type="text"
                  required
                  value={whCampaign}
                  onChange={(e) => setWhCampaign(e.target.value)}
                  placeholder="Google Ads Campaign"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={whGclid}
                  onChange={(e) => setWhGclid(e.target.value)}
                  placeholder="Google Click ID (gclid)"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white font-mono"
                />
              </>
            ) : (
              <>
                <input
                  type="text"
                  value={whReferrer}
                  onChange={(e) => setWhReferrer(e.target.value)}
                  placeholder="Referrer (e.g. google.com or Direct)"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={whJurisdiction}
                  onChange={(e) => setWhJurisdiction(e.target.value)}
                  placeholder="Jurisdiction"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
              </>
            )}

            <input
              type="text"
              required
              value={whCompany}
              onChange={(e) => setWhCompany(e.target.value)}
              placeholder="Company Name"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />

            <input
              type="text"
              required
              value={whContact}
              onChange={(e) => setWhContact(e.target.value)}
              placeholder="Contact Name"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />

            <input
              type="email"
              required
              value={whEmail}
              onChange={(e) => setWhEmail(e.target.value)}
              placeholder="Email"
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />

            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                required
                value={whValue}
                onChange={(e) => setWhValue(e.target.value)}
                placeholder="AED"
                className="w-24 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white font-mono"
              />
              <button
                type="submit"
                disabled={testingWh || !canManageIntegrations}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-medium disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {testingWh
                    ? 'Sending...'
                    : sourceMode === 'google_ads'
                    ? 'Send Test Ad Lead'
                    : 'Send Test Organic Lead'}
                </span>
              </button>
            </div>
          </div>
        </form>

        {/* Form Integration Snippet */}
        <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-slate-500" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Website Embed Snippet ({useUniversalEndpoint ? 'All 3 Websites' : whEntitySlug})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0F141F] text-xs">
                <button
                  type="button"
                  onClick={() => setUseUniversalEndpoint(true)}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    useUniversalEndpoint
                      ? 'bg-white dark:bg-[#1E293B] text-emerald-600 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  Universal (All 3 Sites)
                </button>
                <button
                  type="button"
                  onClick={() => setUseUniversalEndpoint(false)}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    !useUniversalEndpoint
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {whEntitySlug} Only
                </button>
              </div>
              <div className="flex items-center gap-1 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0F141F] text-xs">
                <button
                  type="button"
                  onClick={() => setSnippetTab('js')}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    snippetTab === 'js'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  JS Handler
                </button>
                <button
                  type="button"
                  onClick={() => setSnippetTab('html')}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    snippetTab === 'html'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  HTML Auto-Capture
                </button>
                <button
                  type="button"
                  onClick={() => setSnippetTab('curl')}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    snippetTab === 'curl'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  cURL
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyValue(
                    'snippet',
                    snippetTab === 'js'
                      ? jsFormSnippet
                      : snippetTab === 'html'
                      ? htmlFormSnippet
                      : curlSnippet
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                {copiedKey === 'snippet' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'snippet' ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>
          </div>

          <pre className="p-3.5 rounded-lg bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto leading-relaxed">
            {snippetTab === 'js'
              ? jsFormSnippet
              : snippetTab === 'html'
              ? htmlFormSnippet
              : curlSnippet}
          </pre>
        </div>
      </div>

      {/* Live Application Progress Tracker (Simply Biz, SimplyBizNest, VentureZone UAE) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-2.5">
            <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Live Application Progress Tracker (9 Stages)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time application milestone tracker synced to your pipeline for Simply Biz, SimplyBizNest, and VentureZone UAE (excluding Qualified).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
            <button
              type="button"
              disabled={trackerBulkSyncing || leads.length === 0}
              onClick={handleSyncAllToWebsites}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${trackerBulkSyncing ? 'animate-spin' : ''}`} />
              <span>{trackerBulkSyncing ? 'Syncing Websites...' : 'Sync All to Live Websites'}</span>
            </button>
            <button
              type="button"
              onClick={() => copyValue('tracker-api', `${trackerApiUrl}?code=TRACKING_CODE`)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {copiedKey === 'tracker-api' ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedKey === 'tracker-api' ? 'Copied API URL' : 'Copy Tracker API URL'}</span>
            </button>
          </div>
        </div>

        {trackerBulkFeedback && (
          <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            {trackerBulkFeedback}
          </div>
        )}

        {/* Connected Portals */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {TRACKED_PORTALS.map((portal) => {
            const count = leads.filter((l) => l.entityId === portal.id).length;
            return (
              <a
                key={portal.id}
                href={portal.url}
                target="_blank"
                rel="noreferrer"
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] hover:border-emerald-500/60 transition-colors flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {portal.label}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {portal.url} · {count} tracked
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              </a>
            );
          })}
        </div>

        {/* Live Tracking Code Lookup */}
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleLookupTracker();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={trackerCodeInput}
                onChange={(e) => setTrackerCodeInput(e.target.value)}
                placeholder="Enter Tracking Code (e.g. SB-..., SBN-..., VZ-...)"
                className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={trackerLoading}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-60 shrink-0"
            >
              {trackerLoading ? 'Checking...' : 'Check Live Status'}
            </button>
          </form>

          {recentTrackedLeads.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Quick preview:</span>
              {recentTrackedLeads.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => handleLookupTracker(item.code)}
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] text-[11px] font-mono text-slate-700 dark:text-slate-300 hover:border-emerald-500"
                >
                  {item.code} · {item.companyName}
                </button>
              ))}
            </div>
          )}

          {trackerError && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
              {trackerError}
            </div>
          )}

          {trackerResult && (
            <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {trackerResult.trackingCode}
                    </span>
                    <span className="text-slate-400">·</span>
                    <a
                      href={trackerResult.websiteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                    >
                      {trackerResult.entityName}
                    </a>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                    {trackerResult.companyName} — {trackerResult.serviceRequired} ({trackerResult.jurisdiction})
                  </h3>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    {trackerResult.stageLabel}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Step {trackerResult.stageIndex + 1} / {PIPELINE_STAGES.length} · {trackerResult.progressPct}%
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-9 gap-2">
                {PIPELINE_STAGES.map((st, idx) => {
                  const completed = idx < trackerResult.stageIndex;
                  const current = idx === trackerResult.stageIndex;
                  return (
                    <div
                      key={st.id}
                      className={`p-2 rounded-lg border text-[11px] space-y-1 ${
                        current
                          ? 'border-emerald-500 bg-emerald-500/15 text-slate-900 dark:text-white font-semibold'
                          : completed
                          ? 'border-emerald-500/40 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono">{idx + 1}</span>
                        {(completed || current) && (
                          <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                        )}
                      </div>
                      <div className="truncate">{st.shortLabel}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Embeddable Live Tracker Widget Snippet */}
        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-slate-500" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Website Tracker Embed Widget (for Simply Biz, SimplyBizNest &amp; VentureZone UAE)
              </span>
            </div>
            <button
              type="button"
              onClick={() => copyValue('tracker-widget', trackerWidgetSnippet)}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              {copiedKey === 'tracker-widget' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'tracker-widget' ? 'Copied' : 'Copy Tracker Widget'}</span>
            </button>
          </div>
          <pre className="p-3.5 rounded-lg bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto leading-relaxed">
            {trackerWidgetSnippet}
          </pre>
        </div>
      </div>
    </div>
  );
};
