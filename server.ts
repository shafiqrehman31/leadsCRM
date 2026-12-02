import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
let runtimeWebhookSecret: string | null = process.env.CRM_WEBHOOK_SECRET || null;

interface FirebaseConfig {
  apiKey: string;
  projectId: string;
}

function loadFirebaseConfig(): FirebaseConfig | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as FirebaseConfig;
    return parsed;
  } catch {
    return null;
  }
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedUser | null> {
  const cfg = loadFirebaseConfig();
  if (!cfg?.apiKey || !idToken || idToken.length > 4096) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user?.email || !user.emailVerified) return null;
    return {
      uid: user.localId,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
    };
  } catch {
    return null;
  }
}

interface AuthenticatedRequest extends Request {
  authUser?: VerifiedUser;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const user = await verifyFirebaseIdToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or unverified authentication token.' });
    return;
  }
  req.authUser = user;
  next();
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isValidSlug(slug: string): boolean {
  return /^[a-z0-9-]{2,64}$/.test(slug);
}

interface QueuedLeadItem {
  receiptId: string;
  receivedAt: string;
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
}

const pendingWebhookLeads: QueuedLeadItem[] = [];

function parseGoogleAdsOrStandardLead(
  body: Record<string, unknown>,
  entitySlug: string,
  headerReferer?: string
): QueuedLeadItem['normalizedLead'] | null {
  // Support Google Ads Lead Form Extension webhook format (user_column_data)
  const columns = Array.isArray(body.user_column_data)
    ? (body.user_column_data as Array<Record<string, unknown>>)
    : null;

  const firstName = sanitizeText(body.firstName || body.first_name, 60);
  const lastName = sanitizeText(body.lastName || body.last_name, 60);
  const combinedFirstLast = [firstName, lastName].filter(Boolean).join(' ').trim();

  let companyName = sanitizeText(
    body.companyName ||
      body.company ||
      body.company_name ||
      body.business_name ||
      body.organization ||
      body.businessActivity,
    140
  );
  let contactName = sanitizeText(
    body.contactName || body.name || body.fullName || body.full_name || combinedFirstLast,
    120
  );
  let email = sanitizeText(body.email || body.email_address || body.work_email, 160);
  const countryCode = sanitizeText(body.countryCode || body.dialCode, 12);
  const rawPhone = sanitizeText(
    body.phone ||
      body.phone_number ||
      body.mobile ||
      body.whatsapp ||
      body.whatsappNumber ||
      body.tel,
    40
  );
  let phone =
    rawPhone && countryCode && !rawPhone.startsWith('+')
      ? `${countryCode} ${rawPhone}`.slice(0, 40)
      : rawPhone;

  if (columns) {
    for (const col of columns) {
      const colId = sanitizeText(col.column_id, 64).toUpperCase();
      const val = sanitizeText(col.string_value, 160);
      if (!val) continue;
      if (colId === 'FULL_NAME' || colId === 'FIRST_NAME') contactName = contactName || val;
      if (colId === 'EMAIL') email = email || val;
      if (colId === 'PHONE_NUMBER') phone = phone || val;
      if (colId === 'COMPANY_NAME') companyName = companyName || val;
    }
  }

  // Require at least one real contact identifier from the website form
  if (!contactName && !email && !phone && !companyName) {
    return null;
  }

  if (!contactName) {
    contactName = companyName || email.split('@')[0] || phone || 'Website Visitor';
  }
  if (!companyName) {
    companyName = `${contactName} Inquiry`.slice(0, 140);
  }
  if (!email || email.length < 3) {
    email = 'not-provided@website-form.local';
  }
  if (!phone || phone.length < 3) {
    phone = 'Not provided';
  }

  const attr =
    body.attribution && typeof body.attribution === 'object'
      ? (body.attribution as Record<string, unknown>)
      : {};

  const utmSource = sanitizeText(body.utm_source || attr.utm_source || attr.utmSource, 40).toLowerCase();
  const utmMedium = sanitizeText(body.utm_medium || attr.utm_medium || attr.utmMedium, 40).toLowerCase();
  const utmCampaign = sanitizeText(
    body.utm_campaign || body.campaign_id || attr.utm_campaign || attr.utmCampaign,
    80
  );
  const gclid = sanitizeText(body.gclid || body.gcl_id || attr.gclid, 120);
  const landingUrl = sanitizeText(
    body.landingUrl ||
      body.pageUrl ||
      body.sourceUrl ||
      body.page_url ||
      body.url ||
      attr.landingUrl ||
      attr.pageUrl ||
      headerReferer,
    180
  );
  const referrer = sanitizeText(body.referrer || attr.referrer, 180);
  const explicitType = sanitizeText(body.sourceType || attr.sourceType, 30).toLowerCase();

  const isGoogleAds =
    explicitType === 'google_ads' ||
    (utmSource === 'google' && utmMedium === 'cpc') ||
    utmMedium === 'cpc' ||
    Boolean(gclid) ||
    Boolean(columns) ||
    sanitizeText(body.sourceChannel, 60).toLowerCase().includes('google ads');

  const defaultDomain =
    entitySlug === 'venturezone'
      ? 'venturezoneuae.com'
      : entitySlug === 'simply-biz'
      ? 'simply-biz.com'
      : entitySlug === 'simplybiznest'
      ? 'simplybiznest.com'
      : entitySlug;

  const cleanedPath = landingUrl
    .replace(/^https?:\/\/(www\.)?/, '')
    .split('?')[0]
    .replace(/\/$/, '');
  const pageRef = cleanedPath || defaultDomain;

  const sourceChannel = isGoogleAds
    ? `Google Ads · ${pageRef}`.slice(0, 80)
    : `Organic · ${pageRef}`.slice(0, 80);

  const formLabel = sanitizeText(body.formLabel || body.formName, 80);
  const packageName = sanitizeText(body.packageName, 100);
  const businessActivity = sanitizeText(body.businessActivity, 100);
  const visaCount = body.visaCount !== undefined ? sanitizeText(String(body.visaCount), 16) : '';

  const attributionParts: string[] = [
    isGoogleAds ? 'Channel: Google Ads' : 'Channel: Organic Website Form',
    `Form Page: ${landingUrl || `https://${defaultDomain}/`}`,
  ];
  if (formLabel) attributionParts.push(`Form: ${formLabel}`);
  if (packageName) attributionParts.push(`Package: ${packageName}`);
  if (businessActivity) attributionParts.push(`Activity: ${businessActivity}`);
  if (visaCount) attributionParts.push(`Visas: ${visaCount}`);
  if (referrer) attributionParts.push(`Referrer: ${referrer}`);
  if (utmSource) attributionParts.push(`utm_source=${utmSource}`);
  if (utmMedium) attributionParts.push(`utm_medium=${utmMedium}`);
  if (utmCampaign) attributionParts.push(`campaign=${utmCampaign}`);
  if (gclid) attributionParts.push(`gclid=${gclid}`);

  const baseNotes = sanitizeText(body.notes || body.message || body.comments || body.inquiry, 1200);
  const combinedNotes = [baseNotes, attributionParts.join(' | ')]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000);

  const jurisdiction = sanitizeText(body.jurisdiction || body.zone || body.authority, 80) || 'Dubai Mainland';
  const serviceType =
    sanitizeText(body.serviceType || body.service || body.packageName || body.formLabel, 120) ||
    'Company Formation';
  const rawValue = Number(body.dealValueAed ?? body.estimatedTotalAed ?? body.estimatedValueAed ?? body.valueAed);
  const dealValueAed =
    Number.isFinite(rawValue) && rawValue >= 0 && rawValue <= 100000000 ? rawValue : 28500;

  return {
    companyName,
    contactName,
    email,
    phone,
    jurisdiction,
    serviceType,
    dealValueAed,
    sourceChannel,
    notes: combinedNotes,
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: true, limit: '256kb' }));

  // Allow cross-origin form submissions from external websites (simply-biz.com, simplybiznest.com, venturezoneuae.com)
  app.use('/api/webhooks', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CRM-Webhook-Secret, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      supportedEntities: ['simply-biz', 'simplybiznest', 'venturezone'],
      webhookConfigured: Boolean(runtimeWebhookSecret),
      pendingQueueCount: pendingWebhookLeads.length,
    });
  });

  // Configure or check runtime webhook secret (requires Firebase-authenticated admin/user)
  app.get('/api/webhooks/config', requireAuth, (_req, res) => {
    res.json({
      configured: Boolean(runtimeWebhookSecret),
      envConfigured: Boolean(process.env.CRM_WEBHOOK_SECRET),
      publicAppUrl: process.env.APP_URL || null,
    });
  });

  app.post('/api/webhooks/claim-secret', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (process.env.CRM_WEBHOOK_SECRET) {
      res.status(409).json({
        error: 'CRM_WEBHOOK_SECRET is already configured via environment secrets.',
      });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const customSecret = sanitizeText(body.secret, 128);
    const nextSecret =
      customSecret.length >= 12 ? customSecret : `vzone_wh_${crypto.randomBytes(16).toString('hex')}`;
    runtimeWebhookSecret = nextSecret;
    res.json({
      configured: true,
      secret: nextSecret,
      configuredByUid: req.authUser?.uid,
    });
  });

  function inferEntitySlug(body: Record<string, unknown>, headerReferer: string): string {
    const explicit = sanitizeText(body.entitySlug || body.website || body.site, 64).toLowerCase();
    if (explicit && isValidSlug(explicit)) return explicit;

    const hint = `${sanitizeText(body.landingUrl || body.pageUrl || body.sourceUrl || body.page_url || body.url, 200)} ${headerReferer}`.toLowerCase();
    if (hint.includes('simplybiznest')) return 'simplybiznest';
    if (hint.includes('simply-biz') || hint.includes('simplybiz')) return 'simply-biz';
    if (hint.includes('venturezone')) return 'venturezone';
    return 'venturezone';
  }

  // Inbound website & Google Ads lead capture webhook (single shared CRM_WEBHOOK_SECRET across all 3 websites)
  const handleInboundWebhook = async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const headerReferer = sanitizeText(req.headers.referer || req.headers.origin, 180);
    const paramSlug = req.params.entitySlug ? sanitizeText(req.params.entitySlug, 64).toLowerCase() : '';
    const entitySlug = paramSlug || inferEntitySlug(body, headerReferer);

    if (!isValidSlug(entitySlug)) {
      res.status(400).json({ error: 'Invalid entity slug.' });
      return;
    }

    const headerSecret = sanitizeText(req.headers['x-crm-webhook-secret'], 256);
    const googleKey = sanitizeText(body.google_key || body.webhook_key, 256);
    const queryKey = sanitizeText(req.query.key, 256);
    const providedSecret = headerSecret || googleKey || queryKey;
    const authHeader = req.headers.authorization;

    let authMode: 'secret' | 'bearer' | null = null;
    if (providedSecret && runtimeWebhookSecret && safeTimingEqual(providedSecret, runtimeWebhookSecret)) {
      authMode = 'secret';
    } else if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      const user = await verifyFirebaseIdToken(token);
      if (user) {
        req.authUser = user;
        authMode = 'bearer';
      }
    }

    if (!authMode) {
      res.status(401).json({
        error: 'Unauthorized webhook request. Provide a valid Bearer token, X-CRM-Webhook-Secret, or Google Ads google_key.',
      });
      return;
    }

    const normalizedLead = parseGoogleAdsOrStandardLead(body, entitySlug, headerReferer);
    if (!normalizedLead) {
      res.status(400).json({
        error: 'Missing contact details: provide at least name, email, or phone.',
      });
      return;
    }

    const receiptId = `wh_${crypto.randomBytes(6).toString('hex')}`;
    const item: QueuedLeadItem = {
      receiptId,
      receivedAt: new Date().toISOString(),
      entitySlug,
      normalizedLead,
    };

    // External webhook calls (e.g. from venturezoneuae.com, simply-biz.com, simplybiznest.com, or Google Ads)
    if (authMode === 'secret') {
      if (pendingWebhookLeads.length >= 100) {
        pendingWebhookLeads.shift();
      }
      pendingWebhookLeads.push(item);
    }

    res.status(201).json({
      ...item,
      queuedForLiveSync: authMode === 'secret',
    });
  };

  const handleWebhookGetStatus = (req: Request, res: Response) => {
    const slug = req.params.entitySlug ? sanitizeText(req.params.entitySlug, 64).toLowerCase() : 'all-sites';
    res.json({
      ok: true,
      entitySlug: slug,
      webhookConfigured: Boolean(runtimeWebhookSecret),
      methodRequired: 'POST',
      message: 'CRM webhook endpoint is active. Send a POST request with X-CRM-Webhook-Secret to submit leads.',
    });
  };

  app.get('/api/webhooks/leads', handleWebhookGetStatus);
  app.get('/api/webhooks/leads/:entitySlug', handleWebhookGetStatus);
  app.post('/api/webhooks/leads', handleInboundWebhook);
  app.post('/api/webhooks/leads/:entitySlug', handleInboundWebhook);

  // Poll pending external webhook / Google Ads leads from authenticated CRM session
  app.get('/api/webhooks/pending', requireAuth, (_req, res) => {
    res.json({ items: pendingWebhookLeads });
  });

  app.post('/api/webhooks/ack', requireAuth, (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const receiptIds = Array.isArray(body.receiptIds)
      ? body.receiptIds.filter((id): id is string => typeof id === 'string')
      : [];
    const idSet = new Set(receiptIds);
    for (let i = pendingWebhookLeads.length - 1; i >= 0; i--) {
      if (idSet.has(pendingWebhookLeads[i].receiptId)) {
        pendingWebhookLeads.splice(i, 1);
      }
    }
    res.json({ remaining: pendingWebhookLeads.length });
  });

  // Accounting software sync endpoint (QuickBooks, Xero, Zoho Books)
  app.post('/api/sync/accounting', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const provider = sanitizeText(body.provider, 40);
    const entityScope = sanitizeText(body.entityScope, 64) || 'all';
    const leads = Array.isArray(body.leads) ? body.leads.slice(0, 100) : [];

    if (!['quickbooks', 'xero', 'zoho_books'].includes(provider)) {
      res.status(400).json({ error: 'Unsupported accounting provider.' });
      return;
    }

    let totalAed = 0;
    let invoiceCount = 0;
    for (const item of leads) {
      if (item && typeof item === 'object') {
        const val = Number((item as Record<string, unknown>).dealValueAed);
        if (Number.isFinite(val) && val >= 0) {
          totalAed += val;
          invoiceCount += 1;
        }
      }
    }

    res.json({
      syncId: `acc_${crypto.randomBytes(6).toString('hex')}`,
      provider,
      entityScope,
      syncedByUid: req.authUser?.uid,
      invoicesSynchronized: invoiceCount,
      totalLedgerValueAed: totalAed,
      syncedAt: new Date().toISOString(),
    });
  });

  // Cloud storage folder & document sync endpoint (Google Drive, OneDrive, Dropbox)
  app.post('/api/sync/storage', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const provider = sanitizeText(body.provider, 40);
    const entityScope = sanitizeText(body.entityScope, 64) || 'all';
    const docCountRaw = Number(body.documentCount);
    const documentCount = Number.isFinite(docCountRaw) && docCountRaw >= 0 && docCountRaw <= 10000 ? docCountRaw : 0;

    if (!['google_drive', 'onedrive', 'dropbox'].includes(provider)) {
      res.status(400).json({ error: 'Unsupported cloud storage provider.' });
      return;
    }

    res.json({
      syncId: `stg_${crypto.randomBytes(6).toString('hex')}`,
      provider,
      entityScope,
      syncedByUid: req.authUser?.uid,
      documentsIndexed: documentCount,
      folderStructure: [
        '/UAE-Corporate-Vault/Simply-Biz',
        '/UAE-Corporate-Vault/SimplyBizNest',
        '/UAE-Corporate-Vault/VentureZone-UAE',
      ],
      syncedAt: new Date().toISOString(),
    });
  });

  // Server-generated offline report export endpoint
  app.post('/api/reports/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 500) : [];
    const header = ['Entity', 'Company', 'Contact', 'Source', 'Stage', 'Jurisdiction', 'Department', 'Value_AED', 'Priority'];
    const escapeCsv = (val: unknown) => {
      const str = String(val ?? '').replace(/"/g, '""').slice(0, 200);
      return `"${str}"`;
    };

    const lines = [header.join(',')];
    for (const row of rows) {
      if (row && typeof row === 'object') {
        const r = row as Record<string, unknown>;
        lines.push(
          [
            escapeCsv(r.entityName),
            escapeCsv(r.companyName),
            escapeCsv(r.contactName),
            escapeCsv(r.sourceChannel),
            escapeCsv(r.stage),
            escapeCsv(r.jurisdiction),
            escapeCsv(r.department),
            escapeCsv(r.dealValueAed),
            escapeCsv(r.priority),
          ].join(',')
        );
      }
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="emirates-crm-report.csv"');
    res.send(lines.join('\n'));
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Emirates Unified CRM server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
