import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';

dotenv.config();

const require = createRequire(import.meta.url);

let runtimeWebhookSecret: string | null = process.env.CRM_WEBHOOK_SECRET || null;

interface FirebaseConfig {
  apiKey: string;
  projectId: string;
}

let cachedFirebaseConfig: FirebaseConfig | null | undefined;

function loadFirebaseConfig(): FirebaseConfig | null {
  if (cachedFirebaseConfig !== undefined) return cachedFirebaseConfig;
  try {
    const loaded = require('./firebase-applet-config.json') as FirebaseConfig;
    if (loaded?.apiKey) {
      cachedFirebaseConfig = loaded;
      return cachedFirebaseConfig;
    }
  } catch {
    // Fallback to filesystem lookup if running from a different directory layout
  }
  try {
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(import.meta.dirname || '.', 'firebase-applet-config.json'),
      path.resolve(import.meta.dirname || '.', '..', 'firebase-applet-config.json'),
    ];
    for (const configPath of candidates) {
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, 'utf-8');
        cachedFirebaseConfig = JSON.parse(raw) as FirebaseConfig;
        return cachedFirebaseConfig;
      }
    }
    cachedFirebaseConfig = null;
    return null;
  } catch {
    cachedFirebaseConfig = null;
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

const TMP_QUEUE_PATH = '/tmp/emirates_crm_pending_leads.json';
const KV_HASH_KEY = 'emirates_crm:pending_leads';
const pendingWebhookLeads: QueuedLeadItem[] = [];
const recentLeadFingerprints = new Map<string, number>();

function getKvRestConfig(): { url: string; token: string } | null {
  const rawUrl = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!rawUrl || !token) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    return { url: rawUrl.replace(/\/$/, ''), token };
  } catch {
    return null;
  }
}

async function runKvCommand<T = unknown>(command: Array<string>): Promise<T | null> {
  const kv = getKvRestConfig();
  if (!kv) return null;
  try {
    const resp = await fetch(kv.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kv.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { result?: T };
    return data.result ?? null;
  } catch {
    return null;
  }
}

function readTmpQueue(): QueuedLeadItem[] {
  try {
    if (!fs.existsSync(TMP_QUEUE_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(TMP_QUEUE_PATH, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as QueuedLeadItem[]) : [];
  } catch {
    return [];
  }
}

function writeTmpQueue(items: QueuedLeadItem[]) {
  try {
    fs.writeFileSync(TMP_QUEUE_PATH, JSON.stringify(items.slice(-100)), 'utf-8');
  } catch {
    // Ignore read-only filesystem environments
  }
}

function hydrateMemoryFromTmp() {
  if (pendingWebhookLeads.length > 0) return;
  const fromTmp = readTmpQueue();
  if (fromTmp.length > 0) {
    pendingWebhookLeads.push(...fromTmp.slice(-100));
  }
}

async function enqueuePendingLead(item: QueuedLeadItem): Promise<void> {
  if (getKvRestConfig()) {
    await runKvCommand(['HSET', KV_HASH_KEY, item.receiptId, JSON.stringify(item)]);
  }
  hydrateMemoryFromTmp();
  if (pendingWebhookLeads.length >= 100) {
    pendingWebhookLeads.shift();
  }
  pendingWebhookLeads.push(item);
  writeTmpQueue(pendingWebhookLeads);
}

async function listPendingLeads(): Promise<QueuedLeadItem[]> {
  if (getKvRestConfig()) {
    const kvRaw = await runKvCommand<string[]>(['HGETALL', KV_HASH_KEY]);
    if (Array.isArray(kvRaw)) {
      const items: QueuedLeadItem[] = [];
      for (let i = 1; i < kvRaw.length; i += 2) {
        try {
          const parsed = JSON.parse(kvRaw[i]) as QueuedLeadItem;
          if (parsed?.receiptId && parsed?.normalizedLead) {
            items.push(parsed);
          }
        } catch {
          // Ignore malformed entry
        }
      }
      items.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
      return items;
    }
  }
  hydrateMemoryFromTmp();
  return [...pendingWebhookLeads];
}

async function ackPendingLeads(receiptIds: string[]): Promise<number> {
  if (receiptIds.length > 0 && getKvRestConfig()) {
    await runKvCommand(['HDEL', KV_HASH_KEY, ...receiptIds]);
  }
  hydrateMemoryFromTmp();
  const idSet = new Set(receiptIds);
  for (let i = pendingWebhookLeads.length - 1; i >= 0; i--) {
    if (idSet.has(pendingWebhookLeads[i].receiptId)) {
      pendingWebhookLeads.splice(i, 1);
    }
  }
  writeTmpQueue(pendingWebhookLeads);
  if (getKvRestConfig()) {
    const remainingKv = await listPendingLeads();
    return remainingKv.length;
  }
  return pendingWebhookLeads.length;
}

function parseGoogleAdsOrStandardLead(
  body: Record<string, unknown>,
  entitySlug: string,
  headerReferer?: string
): QueuedLeadItem['normalizedLead'] | null {
  const columns = Array.isArray(body.user_column_data)
    ? (body.user_column_data as Array<Record<string, unknown>>)
    : null;

  const firstName = sanitizeText(body.firstName || body.first_name, 60);
  const lastName = sanitizeText(body.lastName || body.last_name, 60);
  const combinedFirstLast = [firstName, lastName].filter(Boolean).join(' ').trim();

  let companyName = sanitizeText(
    body.companyName ||
      body['Company Name'] ||
      body.company ||
      body.company_name ||
      body.business_name ||
      body.organization ||
      body.businessActivity ||
      body.activity,
    140
  );
  let contactName = sanitizeText(
    body.contactName ||
      body['Client Name'] ||
      body.name ||
      body.fullName ||
      body.full_name ||
      combinedFirstLast,
    120
  );
  let email = sanitizeText(
    body.email ||
      body['Client Email'] ||
      body.email_address ||
      body.work_email ||
      body.replyTo ||
      body.replyto,
    160
  );
  const countryCode = sanitizeText(body.countryCode || body.dialCode, 12);
  const rawPhone = sanitizeText(
    body.phone ||
      body['Phone / WhatsApp'] ||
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

  const utmSource = sanitizeText(
    body.utm_source || body.utmSource || attr.utm_source || attr.utmSource,
    40
  ).toLowerCase();
  const utmMedium = sanitizeText(
    body.utm_medium || body.utmMedium || attr.utm_medium || attr.utmMedium,
    40
  ).toLowerCase();
  const utmCampaign = sanitizeText(
    body.utm_campaign || body.utmCampaign || body.campaign_id || attr.utm_campaign || attr.utmCampaign,
    80
  );
  const gclid = sanitizeText(body.gclid || body.gcl_id || attr.gclid, 120);
  const landingUrl = sanitizeText(
    body.landingUrl ||
      body.pageUrl ||
      body.sourceUrl ||
      body.page_url ||
      body.url ||
      body.appUrl ||
      attr.landingUrl ||
      attr.pageUrl ||
      headerReferer,
    180
  );
  const referrer = sanitizeText(body.referrer || attr.referrer, 180);
  const explicitType = sanitizeText(body.sourceType || attr.sourceType, 30).toLowerCase();

  const isGoogleAds =
    body.isGoogleAds === true ||
    explicitType === 'google_ads' ||
    (utmSource === 'google' && utmMedium === 'cpc') ||
    utmMedium === 'cpc' ||
    Boolean(gclid) ||
    Boolean(columns) ||
    sanitizeText(body.sourceChannel || body.leadChannel, 60).toLowerCase().includes('google ads');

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

  const formLabel = sanitizeText(body.formLabel || body.formName || body.setupLabel, 80);
  const refCode = sanitizeText(body.trackingCode || body.leadRef || body.inquiryId || body['Lead ID'], 60);
  const packageName = sanitizeText(body.packageName || body.setupLabel, 100);
  const businessActivity = sanitizeText(body.businessActivity || body.activity, 100);
  const serviceInterest = sanitizeText(body.serviceInterest, 120);
  const visaCount = body.visaCount !== undefined ? sanitizeText(String(body.visaCount), 16) : '';

  const attributionParts: string[] = [
    isGoogleAds ? 'Channel: Google Ads' : 'Channel: Organic Website Form',
    `Form Page: ${landingUrl || `https://${defaultDomain}/`}`,
  ];
  if (refCode) attributionParts.push(`Ref: ${refCode}`);
  if (formLabel) attributionParts.push(`Form: ${formLabel}`);
  if (serviceInterest) attributionParts.push(`Interest: ${serviceInterest}`);
  if (packageName) attributionParts.push(`Package: ${packageName}`);
  if (businessActivity) attributionParts.push(`Activity: ${businessActivity}`);
  if (visaCount) attributionParts.push(`Visas: ${visaCount}`);
  if (referrer) attributionParts.push(`Referrer: ${referrer}`);
  if (utmSource) attributionParts.push(`utm_source=${utmSource}`);
  if (utmMedium) attributionParts.push(`utm_medium=${utmMedium}`);
  if (utmCampaign) attributionParts.push(`campaign=${utmCampaign}`);
  if (gclid) attributionParts.push(`gclid=${gclid}`);

  const baseNotes = sanitizeText(body.notes || body.message || body.comments || body.inquiry || body.text, 1200);
  const combinedNotes = [baseNotes, attributionParts.join(' | ')]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000);

  const rawJurisdiction = sanitizeText(body.jurisdiction || body.zone || body.authority, 80);
  const jurisdiction = rawJurisdiction.length >= 2 ? rawJurisdiction : 'Dubai Mainland';
  const rawServiceType = sanitizeText(
    body.serviceType || body.serviceInterest || body.setupLabel || body.service || body.packageName || body.activity || body.formLabel,
    120
  );
  const serviceType = rawServiceType.length >= 2 ? rawServiceType : 'Company Formation';
  const rawValue = Number(
    body.dealValueAed ?? body.estimatedTotalAed ?? body.estimatedValueAed ?? body.estimatedAed ?? body.valueAed
  );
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

function inferEntitySlug(body: Record<string, unknown>, headerReferer: string): string {
  const explicit = sanitizeText(body.entitySlug || body.website || body.site, 64).toLowerCase();
  if (explicit && isValidSlug(explicit)) return explicit;

  const hint = `${sanitizeText(body.landingUrl || body.pageUrl || body.sourceUrl || body.page_url || body.url || body.appUrl, 200)} ${headerReferer}`.toLowerCase();
  if (hint.includes('simplybiznest')) return 'simplybiznest';
  if (hint.includes('simply-biz') || hint.includes('simplybiz')) return 'simply-biz';
  if (hint.includes('venturezone')) return 'venturezone';
  return 'venturezone';
}

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: true, limit: '256kb' }));

  // Allow cross-origin requests from external websites (simply-biz.com, simplybiznest.com, venturezoneuae.com)
  app.use('/api/webhooks', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CRM-Webhook-Secret, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', async (_req, res) => {
    const items = await listPendingLeads();
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      supportedEntities: ['simply-biz', 'simplybiznest', 'venturezone'],
      webhookConfigured: Boolean(runtimeWebhookSecret),
      firebaseConfigLoaded: Boolean(loadFirebaseConfig()?.apiKey),
      durableQueue: getKvRestConfig() ? 'kv' : 'memory',
      pendingQueueCount: items.length,
    });
  });

  app.get('/api/webhooks/config', requireAuth, async (_req, res) => {
    const items = await listPendingLeads();
    res.json({
      configured: Boolean(runtimeWebhookSecret),
      envConfigured: Boolean(process.env.CRM_WEBHOOK_SECRET),
      firebaseConfigLoaded: Boolean(loadFirebaseConfig()?.apiKey),
      durableQueue: getKvRestConfig() ? 'kv' : 'memory',
      pendingQueueCount: items.length,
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

    const refCode = sanitizeText(body.trackingCode || body.leadRef || body.inquiryId, 60);
    const dedupeSig = `${entitySlug}|${refCode || `${normalizedLead.email}|${normalizedLead.phone}`}`.toLowerCase();
    const nowMs = Date.now();
    for (const [k, ts] of recentLeadFingerprints.entries()) {
      if (nowMs - ts > 15000) recentLeadFingerprints.delete(k);
    }

    if (authMode === 'secret' && recentLeadFingerprints.has(dedupeSig)) {
      res.status(200).json({
        duplicateIgnored: true,
        queuedForLiveSync: false,
        entitySlug,
        normalizedLead,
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

    if (authMode === 'secret') {
      recentLeadFingerprints.set(dedupeSig, nowMs);
      await enqueuePendingLead(item);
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
      firebaseConfigLoaded: Boolean(loadFirebaseConfig()?.apiKey),
      durableQueue: getKvRestConfig() ? 'kv' : 'memory',
      methodRequired: 'POST',
      message: 'CRM webhook endpoint is active. Send a POST request with X-CRM-Webhook-Secret to submit leads.',
    });
  };

  app.get('/api/webhooks/leads', handleWebhookGetStatus);
  app.get('/api/webhooks/leads/:entitySlug', handleWebhookGetStatus);
  app.post('/api/webhooks/leads', handleInboundWebhook);
  app.post('/api/webhooks/leads/:entitySlug', handleInboundWebhook);

  app.get('/api/webhooks/pending', requireAuth, async (_req, res) => {
    const items = await listPendingLeads();
    res.json({ items });
  });

  app.post('/api/webhooks/ack', requireAuth, async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const receiptIds = Array.isArray(body.receiptIds)
      ? body.receiptIds.filter((id): id is string => typeof id === 'string')
      : [];
    const remaining = await ackPendingLeads(receiptIds);
    res.json({ remaining });
  });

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

  return app;
}
