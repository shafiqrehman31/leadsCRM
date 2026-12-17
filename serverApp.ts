import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import { createRequire } from 'module';
import nodemailer from 'nodemailer';
import path from 'path';

dotenv.config();

const require = createRequire(import.meta.url);

const BOOTSTRAPPED_ADMIN_EMAIL = 'shafiq.rehman31@gmail.com';
let runtimeWebhookSecret: string | null = process.env.CRM_WEBHOOK_SECRET || null;

interface FirebaseConfig {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId?: string;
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
  authToken?: string;
}

function sanitizeDocId(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 96) || 'item'
  );
}

function getFirestoreDbBaseUrl(dbId?: string): string | null {
  const cfg = loadFirebaseConfig();
  if (!cfg?.projectId) return null;
  const resolvedDb = dbId || cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(resolvedDb)}/documents`;
}

function getFirestoreDocUrl(docPath: string, dbId?: string): string | null {
  const base = getFirestoreDbBaseUrl(dbId);
  if (!base) return null;
  return `${base}/${docPath}`;
}

type FirestoreFieldValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  arrayValue?: { values?: Array<FirestoreFieldValue> };
};

interface FirestoreDocResponse {
  name?: string;
  fields?: Record<string, FirestoreFieldValue>;
}

async function fetchFirestoreDoc(
  docPath: string,
  idToken?: string,
  dbId?: string
): Promise<FirestoreDocResponse | null> {
  const url = getFirestoreDocUrl(docPath, dbId);
  if (!url) return null;
  try {
    const resp = await fetch(url, {
      headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
    });
    if (!resp.ok) return null;
    return (await resp.json()) as FirestoreDocResponse;
  } catch {
    return null;
  }
}

async function queryFirestoreCollection(
  collectionId: string,
  fieldPath: string,
  stringValue: string,
  idToken: string,
  dbId?: string
): Promise<FirestoreDocResponse[]> {
  const base = getFirestoreDbBaseUrl(dbId);
  if (!base || !idToken || !stringValue) return [];
  try {
    const resp = await fetch(`${base}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: { stringValue },
            },
          },
          limit: 10,
        },
      }),
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{ document?: FirestoreDocResponse }>;
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => r.document).filter((d): d is FirestoreDocResponse => Boolean(d?.name));
  } catch {
    return [];
  }
}

async function commitFirestoreWrite(
  dbId: string | undefined,
  idToken: string,
  writes: Array<Record<string, unknown>>
): Promise<{ ok: boolean; status: number; error?: string }> {
  const base = getFirestoreDbBaseUrl(dbId);
  if (!base || !idToken) {
    return { ok: false, status: 0, error: 'Missing Firebase config or auth token' };
  }
  try {
    const resp = await fetch(`${base}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    });
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return {
        ok: false,
        status: resp.status,
        error: errBody.slice(0, 240) || `HTTP ${resp.status}`,
      };
    }
    return { ok: true, status: resp.status };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

function getFirestoreDocName(dbId: string | undefined, docPath: string): string | null {
  const cfg = loadFirebaseConfig();
  if (!cfg?.projectId) return null;
  const resolvedDb = dbId || cfg.firestoreDatabaseId || '(default)';
  return `projects/${cfg.projectId}/databases/${resolvedDb}/documents/${docPath}`;
}

async function isVerifiedSuperAdmin(token: string, user: VerifiedUser): Promise<boolean> {
  if (user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return true;
  if (!token) return false;

  const [adminDoc, userDoc, grantDoc] = await Promise.all([
    fetchFirestoreDoc(`admins/${encodeURIComponent(user.uid)}`, token),
    fetchFirestoreDoc(`users/${encodeURIComponent(user.uid)}`, token),
    fetchFirestoreDoc(`access_grants/${encodeURIComponent(`grant_${sanitizeDocId(user.email)}`)}`, token),
  ]);

  if (adminDoc?.fields) return true;
  if (userDoc?.fields?.role?.stringValue === 'super_admin') return true;
  if (
    grantDoc?.fields?.role?.stringValue === 'super_admin' &&
    grantDoc?.fields?.status?.stringValue !== 'suspended'
  ) {
    return true;
  }
  return false;
}

async function fetchEntitySuperAdminEmails(token: string, entityId: string): Promise<string[]> {
  if (!entityId || !/^[a-zA-Z0-9_-]{2,64}$/.test(entityId)) return [];
  const entityDoc = await fetchFirestoreDoc(`entities/${encodeURIComponent(entityId)}`, token);
  const rawValues = entityDoc?.fields?.superAdminEmails?.arrayValue?.values;
  if (!Array.isArray(rawValues)) return [];
  return rawValues
    .map((v) => sanitizeText(v?.stringValue, 160).toLowerCase())
    .filter((em) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em));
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
  req.authToken = token;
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
    leadCode?: string;
    companyName: string;
    contactName: string;
    email: string;
    phone: string;
    jurisdiction: string;
    serviceType: string;
    dealValueAed: number;
    sourceChannel: string;
    notes: string;
    visasRequired?: string;
    preferredFreeZone?: string;
    businessActivity?: string;
    serviceRequired?: string;
  };
}

const TMP_QUEUE_PATH = '/tmp/emirates_crm_pending_leads.json';
const TMP_DOCS_DIR = '/tmp/emirates_crm_docs';
const TMP_SIGNATURES_DIR = '/tmp/emirates_crm_signatures';
const TMP_COMPANY_PROFILE_PATH = '/tmp/emirates_crm_company_profile.json';
const TMP_TRACKER_PATH = '/tmp/emirates_crm_tracker.json';
const KV_HASH_KEY = 'emirates_crm:pending_leads';
const KV_DOCS_HASH_KEY = 'emirates_crm:doc_files';
const KV_SIGNATURES_HASH_KEY = 'emirates_crm:email_signatures';
const KV_COMPANY_PROFILE_HASH_KEY = 'emirates_crm:company_profile_pdf';
const KV_TRACKER_HASH_KEY = 'emirates_crm:tracker_status';
const pendingWebhookLeads: QueuedLeadItem[] = [];
const recentLeadFingerprints = new Map<string, number>();

const TRACKER_STAGES = [
  { id: 'new_lead', label: 'New Lead' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'quote_sent', label: 'Quote Sent' },
  { id: 'paid', label: 'Paid' },
  { id: 'docs_pending', label: 'Docs Pending' },
  { id: 'pre_approval', label: 'Pre-Approval' },
  { id: 'signing', label: 'Signing' },
  { id: 'filed_with_authority', label: 'Filed with Authority' },
  { id: 'license_issued', label: 'License Issued' },
] as const;

interface TrackerSnapshot {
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
  formationStatus?: string;
  websiteTrackingCode?: string;
  websiteSynced?: boolean;
  updatedAt: string;
}

interface TrackerSyncInput {
  snapshot: TrackerSnapshot;
  email?: string;
  dealValueAed?: number;
}

interface WebsiteSyncResult {
  trackingCode: string;
  entityId: string;
  website: string;
  synced: boolean;
  websiteTrackingCode?: string;
  statusWritten?: string;
  error?: string;
}

const EXTERNAL_WEBSITE_DBS = {
  venturezone: 'ai-studio-56bd9610-c650-4b62-9aa3-842b3e20cf69',
  simplybiznest: 'ai-studio-7a89b093-f436-4807-846a-72d152360c26',
  simplyBiz: 'ai-studio-simplybizuaebusi-afb444d5-3b85-4505-b1a1-a7ccad68a04b',
} as const;

const VZ_STEP_MAP: Record<(typeof TRACKER_STAGES)[number]['id'], { step: number; status: string }> = {
  new_lead: { step: 1, status: 'New Lead' },
  contacted: { step: 1, status: 'New Lead' },
  quote_sent: { step: 1, status: 'New Lead' },
  paid: { step: 2, status: 'KYC Submitted' },
  docs_pending: { step: 2, status: 'KYC Submitted' },
  pre_approval: { step: 3, status: 'Trade Name Approved' },
  signing: { step: 3, status: 'Trade Name Approved' },
  filed_with_authority: { step: 4, status: 'E-License Issued' },
  license_issued: { step: 6, status: 'Completed' },
};

const SBN_MILESTONE_MAP: Record<(typeof TRACKER_STAGES)[number]['id'], { index: number; status: string }> = {
  new_lead: { index: 0, status: 'Form Submitted' },
  contacted: { index: 0, status: 'Form Submitted' },
  quote_sent: { index: 1, status: 'Quote Locked' },
  paid: { index: 2, status: 'Passport KYC' },
  docs_pending: { index: 2, status: 'Passport KYC' },
  pre_approval: { index: 3, status: 'Trade Name' },
  signing: { index: 3, status: 'Trade Name' },
  filed_with_authority: { index: 4, status: 'E-License Issued' },
  license_issued: { index: 6, status: 'Active Company' },
};

const trackerMemoryStore = new Map<string, TrackerSnapshot>();

function normalizeStageForTracker(rawStage: string): (typeof TRACKER_STAGES)[number]['id'] {
  switch (rawStage) {
    case 'new_lead':
    case 'new_inquiry':
      return 'new_lead';
    case 'contacted':
    case 'not_answered':
    case 'qualified':
    case 'discovery_kyc':
    case 'lead_lost':
    case 'closed_lost':
      return 'contacted';
    case 'quote_sent':
    case 'quotation_sent':
    case 'proposal_sent':
    case 'follow_up':
    case 'call_back':
      return 'quote_sent';
    case 'paid':
      return 'paid';
    case 'docs_pending':
      return 'docs_pending';
    case 'pre_approval':
      return 'pre_approval';
    case 'signing':
      return 'signing';
    case 'filed_with_authority':
    case 'negotiation':
    case 'license_processing':
      return 'filed_with_authority';
    case 'license_issued':
    case 'lead_closed':
    case 'closed_won':
      return 'license_issued';
    default:
      return 'new_lead';
  }
}

function getEntityWebsiteUrl(entityId: string): string {
  const lower = (entityId || '').toLowerCase();
  if (lower.includes('simplybiznest')) return 'https://simplybiznest.com/';
  if (lower.includes('simply-biz') || lower.includes('simplybiz')) return 'https://simply-biz.com/';
  return 'https://venturezoneuae.com/';
}

function getEntityDisplayName(entityId: string, fallback?: string): string {
  if (fallback && fallback.trim().length >= 2) return fallback.trim().slice(0, 100);
  const lower = (entityId || '').toLowerCase();
  if (lower.includes('simplybiznest')) return 'SimplyBizNest';
  if (lower.includes('simply-biz') || lower.includes('simplybiz')) return 'Simply Biz';
  return 'VentureZone UAE';
}

function buildTrackerSnapshot(raw: Record<string, unknown>): TrackerSnapshot | null {
  const rawCode = sanitizeText(raw.trackingCode || raw.leadCode, 40).toUpperCase();
  if (!rawCode || rawCode.length < 2) return null;
  const entityId = sanitizeText(raw.entityId || raw.entitySlug, 64) || 'venturezone';
  const normStage = normalizeStageForTracker(sanitizeText(raw.stage, 60));
  const stageIdx = Math.max(
    0,
    TRACKER_STAGES.findIndex((s) => s.id === normStage)
  );
  const stageObj = TRACKER_STAGES[stageIdx] || TRACKER_STAGES[0];
  const progressPct = Math.round(((stageIdx + 1) / TRACKER_STAGES.length) * 100);

  return {
    trackingCode: rawCode,
    leadId: sanitizeText(raw.leadId || raw.id, 128) || rawCode,
    entityId,
    entityName: getEntityDisplayName(entityId, sanitizeText(raw.entityName, 100)),
    websiteUrl: sanitizeText(raw.websiteUrl, 200) || getEntityWebsiteUrl(entityId),
    companyName: sanitizeText(raw.companyName, 140) || 'Corporate Setup Application',
    serviceRequired: sanitizeText(raw.serviceRequired || raw.serviceType, 120) || 'Company Formation',
    jurisdiction: sanitizeText(raw.jurisdiction, 80) || 'Dubai, UAE',
    stage: stageObj.id,
    stageLabel: stageObj.label,
    stageIndex: stageIdx,
    progressPct,
    formationStatus: sanitizeText(raw.formationStatus, 100) || undefined,
    websiteTrackingCode: sanitizeText(raw.websiteTrackingCode, 60) || undefined,
    websiteSynced: typeof raw.websiteSynced === 'boolean' ? raw.websiteSynced : undefined,
    updatedAt: sanitizeText(raw.updatedAt, 60) || new Date().toISOString(),
  };
}

function trackerDocToSnapshot(docItem: FirestoreDocResponse): TrackerSnapshot | null {
  const f = docItem.fields;
  if (!f?.trackingCode?.stringValue) return null;
  const stage = normalizeStageForTracker(f.stage?.stringValue || 'new_lead');
  const stageIdxParsed = f.stageIndex?.integerValue !== undefined ? Number(f.stageIndex.integerValue) : -1;
  const stageIdx =
    Number.isFinite(stageIdxParsed) && stageIdxParsed >= 0 && stageIdxParsed <= 8
      ? stageIdxParsed
      : Math.max(0, TRACKER_STAGES.findIndex((s) => s.id === stage));
  const stageObj = TRACKER_STAGES[stageIdx] || TRACKER_STAGES[0];
  const pctParsed = f.progressPct?.integerValue !== undefined ? Number(f.progressPct.integerValue) : -1;
  const progressPct =
    Number.isFinite(pctParsed) && pctParsed >= 0 && pctParsed <= 100
      ? pctParsed
      : Math.round(((stageIdx + 1) / TRACKER_STAGES.length) * 100);

  return {
    trackingCode: f.trackingCode.stringValue.toUpperCase(),
    leadId: f.leadId?.stringValue || f.trackingCode.stringValue,
    entityId: f.entityId?.stringValue || 'venturezone',
    entityName: f.entityName?.stringValue || 'VentureZone UAE',
    websiteUrl: f.websiteUrl?.stringValue || getEntityWebsiteUrl(f.entityId?.stringValue || 'venturezone'),
    companyName: f.companyName?.stringValue || 'Corporate Setup Application',
    serviceRequired: f.serviceRequired?.stringValue || 'Company Formation',
    jurisdiction: f.jurisdiction?.stringValue || 'Dubai, UAE',
    stage,
    stageLabel: f.stageLabel?.stringValue || stageObj.label,
    stageIndex: stageIdx,
    progressPct,
    formationStatus: f.formationStatus?.stringValue || undefined,
    websiteTrackingCode: f.websiteTrackingCode?.stringValue || undefined,
    websiteSynced: f.websiteSynced?.booleanValue,
    updatedAt: f.updatedAt?.timestampValue || f.updatedAt?.stringValue || new Date().toISOString(),
  };
}

async function persistTrackerSnapshotToFirestore(
  item: TrackerSnapshot,
  authToken?: string,
  ownerUid?: string
): Promise<boolean> {
  if (!authToken || !ownerUid) return false;
  const safeCode = item.trackingCode.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64).toUpperCase();
  if (safeCode.length < 2) return false;

  const docName = getFirestoreDocName(undefined, `tracker_status/${safeCode}`);
  if (!docName) return false;

  const existingDoc = await fetchFirestoreDoc(`tracker_status/${encodeURIComponent(safeCode)}`, authToken);
  const existingCreatedAt = existingDoc?.fields?.createdAt;

  const fields: Record<string, FirestoreFieldValue> = {
    trackingCode: { stringValue: safeCode },
    leadId: { stringValue: item.leadId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128) || safeCode },
    entityId: { stringValue: item.entityId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || 'venturezone' },
    entityName: { stringValue: item.entityName.slice(0, 100) },
    websiteUrl: { stringValue: item.websiteUrl.slice(0, 200) },
    companyName: { stringValue: item.companyName.slice(0, 140) },
    serviceRequired: { stringValue: item.serviceRequired.slice(0, 120) },
    jurisdiction: { stringValue: item.jurisdiction.slice(0, 80) },
    stage: { stringValue: item.stage },
    stageLabel: { stringValue: item.stageLabel.slice(0, 60) },
    stageIndex: { integerValue: String(item.stageIndex) },
    progressPct: { integerValue: String(item.progressPct) },
    ownerId: { stringValue: (existingDoc?.fields?.ownerId?.stringValue || ownerUid).slice(0, 128) },
  };
  if (item.formationStatus) {
    fields.formationStatus = { stringValue: item.formationStatus.slice(0, 100) };
  }
  if (item.websiteTrackingCode) {
    fields.websiteTrackingCode = { stringValue: item.websiteTrackingCode.slice(0, 60) };
  }
  if (typeof item.websiteSynced === 'boolean') {
    fields.websiteSynced = { booleanValue: item.websiteSynced };
  }
  if (existingCreatedAt) {
    fields.createdAt = existingCreatedAt;
  }

  const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = existingCreatedAt
    ? [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }]
    : [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ];

  const writePayload: Record<string, unknown> = {
    update: { name: docName, fields },
    updateTransforms,
    currentDocument: existingCreatedAt ? { exists: true } : { exists: false },
  };

  const result = await commitFirestoreWrite(undefined, authToken, [writePayload]);
  return result.ok;
}

const SB_STATUS_MAP: Record<(typeof TRACKER_STAGES)[number]['id'], string> = {
  new_lead: 'New',
  contacted: 'Contacted',
  quote_sent: 'In Progress',
  paid: 'In Progress',
  docs_pending: 'In Progress',
  pre_approval: 'In Progress',
  signing: 'In Progress',
  filed_with_authority: 'In Progress',
  license_issued: 'Converted',
};

const ensuredExternalAdmins = new Set<string>();

async function ensureExternalAdminRecord(
  dbId: string,
  token: string,
  user?: VerifiedUser
): Promise<void> {
  if (!user?.uid || !user?.email) return;
  const cacheKey = `${dbId}:${user.uid}`;
  if (ensuredExternalAdmins.has(cacheKey)) return;

  const existing = await fetchFirestoreDoc(`admins/${encodeURIComponent(user.uid)}`, token, dbId);
  if (existing?.fields) {
    ensuredExternalAdmins.add(cacheKey);
    return;
  }

  const docName = getFirestoreDocName(dbId, `admins/${user.uid}`);
  if (!docName) return;

  const res = await commitFirestoreWrite(dbId, token, [
    {
      update: {
        name: docName,
        fields: {
          uid: { stringValue: user.uid },
          email: { stringValue: user.email },
          displayName: { stringValue: 'Operations Admin' },
          role: { stringValue: 'super_admin' },
        },
      },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    },
  ]);

  if (res.ok || res.status === 409) {
    ensuredExternalAdmins.add(cacheKey);
  }
}

function toValidMrdCode(seed: string): string {
  const clean = seed.trim().toUpperCase();
  if (/^MRD-[0-9]{4}-[A-Z0-9]{4}$/.test(clean)) return clean;
  if (/^MRD-[A-Z0-9-]{4,24}$/.test(clean)) return clean;
  const hash = crypto.createHash('sha1').update(clean || 'crm').digest('hex').toUpperCase();
  const digits = String((parseInt(hash.slice(0, 6), 16) % 9000) + 1000);
  const suffix = hash.slice(6, 10).replace(/[^A-Z0-9]/g, 'A');
  return `MRD-${digits}-${suffix}`;
}

function formatExternalJurisdiction(raw: string): 'Mainland' | 'Free Zone' {
  return /mainland|\bdet\b|\bded\b/i.test(raw || '') ? 'Mainland' : 'Free Zone';
}

async function patchExternalStatusDoc(params: {
  dbId: string;
  docPath: string;
  token: string;
  fields: Record<string, FirestoreFieldValue>;
  includeUpdatedAtTransform?: boolean;
}): Promise<{ ok: boolean; status: number; error?: string }> {
  const docName = getFirestoreDocName(params.dbId, params.docPath);
  if (!docName) return { ok: false, status: 0, error: 'Invalid external doc path' };

  const fieldPaths = Object.keys(params.fields);
  const writeObj: Record<string, unknown> = {
    update: {
      name: docName,
      fields: params.fields,
    },
    updateMask: { fieldPaths },
    currentDocument: { exists: true },
  };
  if (params.includeUpdatedAtTransform) {
    writeObj.updateTransforms = [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }];
  }

  return commitFirestoreWrite(params.dbId, params.token, [writeObj]);
}

async function createExternalOrderStatusDoc(params: {
  dbId: string;
  trackingCode: string;
  token: string;
  fields: Record<string, FirestoreFieldValue>;
}): Promise<{ ok: boolean; status: number; error?: string }> {
  const docName = getFirestoreDocName(params.dbId, `orderStatus/${params.trackingCode}`);
  if (!docName) return { ok: false, status: 0, error: 'Invalid external doc path' };
  return commitFirestoreWrite(params.dbId, params.token, [
    {
      update: {
        name: docName,
        fields: params.fields,
      },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
      currentDocument: { exists: false },
    },
  ]);
}

async function syncLeadToLiveWebsiteDb(params: {
  token: string;
  user?: VerifiedUser;
  snapshot: TrackerSnapshot;
  email?: string;
  dealValueAed?: number;
}): Promise<WebsiteSyncResult> {
  const { token, user, snapshot, email, dealValueAed } = params;
  const normStage = normalizeStageForTracker(snapshot.stage);
  const cleanEmail = sanitizeText(email, 160);
  const lowerEmail = cleanEmail.toLowerCase();
  const isRealEmail =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lowerEmail) && !lowerEmail.endsWith('@website-form.local');
  const extJurisdiction = formatExternalJurisdiction(snapshot.jurisdiction);

  // 1. VentureZone UAE
  if (snapshot.entityId === 'venturezone') {
    const dbId = EXTERNAL_WEBSITE_DBS.venturezone;
    await ensureExternalAdminRecord(dbId, token, user);
    const vzMap = VZ_STEP_MAP[normStage];
    const isNativeCode = /^MRD-/i.test(snapshot.trackingCode);

    const matchedOrders: FirestoreDocResponse[] = [];
    if (isNativeCode) {
      const byCode = await queryFirestoreCollection('orders', 'trackingCode', snapshot.trackingCode, token, dbId);
      matchedOrders.push(...byCode);
    }
    if (matchedOrders.length === 0 && isRealEmail) {
      const byLower = await queryFirestoreCollection('orders', 'email', lowerEmail, token, dbId);
      matchedOrders.push(...byLower);
      if (matchedOrders.length === 0 && cleanEmail !== lowerEmail) {
        const byRaw = await queryFirestoreCollection('orders', 'email', cleanEmail, token, dbId);
        matchedOrders.push(...byRaw);
      }
    }

    const discoveredCode = matchedOrders[0]?.fields?.trackingCode?.stringValue?.toUpperCase();
    let targetCode = discoveredCode || snapshot.trackingCode;
    let existingStatusDoc = await fetchFirestoreDoc(`orderStatus/${encodeURIComponent(targetCode)}`, token, dbId);
    if (!existingStatusDoc && !/^MRD-/i.test(targetCode)) {
      const mrdCandidate = toValidMrdCode(`${snapshot.leadId}-${snapshot.trackingCode}`);
      const mrdExisting = await fetchFirestoreDoc(`orderStatus/${encodeURIComponent(mrdCandidate)}`, token, dbId);
      targetCode = mrdCandidate;
      existingStatusDoc = mrdExisting;
    }

    if (!existingStatusDoc) {
      const createRes = await createExternalOrderStatusDoc({
        dbId,
        trackingCode: targetCode,
        token,
        fields: {
          trackingCode: { stringValue: targetCode },
          jurisdiction: { stringValue: extJurisdiction },
          authority: {
            stringValue:
              extJurisdiction === 'Mainland'
                ? 'Dubai Economy & Tourism (DET)'
                : 'All UAE Free Zone Authorities',
          },
          packageName: { stringValue: snapshot.serviceRequired.slice(0, 120) || '1-Visa Free Zone (All-Inclusive)' },
          visaCount: { integerValue: '1' },
          estimatedTotalAed: { integerValue: String(Math.max(5000, Math.round(dealValueAed || 18500))) },
          status: { stringValue: 'New Lead' },
          currentStep: { integerValue: '1' },
        },
      });
      if (!createRes.ok) {
        return {
          trackingCode: snapshot.trackingCode,
          entityId: snapshot.entityId,
          website: 'VentureZone UAE',
          synced: false,
          websiteTrackingCode: targetCode,
          error: `[VentureZone create orderStatus/${targetCode}] ${createRes.error}`,
        };
      }
    }

    const attemptUpdate = async (
      statusVal: string
    ): Promise<{ ok: boolean; status: number; error?: string }> => {
      if (existingStatusDoc || vzMap.step !== 1 || statusVal !== 'New Lead') {
        const res = await patchExternalStatusDoc({
          dbId,
          docPath: `orderStatus/${targetCode}`,
          token,
          fields: {
            status: { stringValue: statusVal },
            currentStep: { integerValue: String(vzMap.step) },
          },
          includeUpdatedAtTransform: true,
        });
        if (!res.ok) {
          return { ...res, error: `[VentureZone update orderStatus/${targetCode}] ${res.error}` };
        }
      }

      for (const ord of matchedOrders) {
        const ordId = ord.name?.split('/').pop();
        if (!ordId) continue;
        await patchExternalStatusDoc({
          dbId,
          docPath: `orders/${ordId}`,
          token,
          fields: {
            status: { stringValue: statusVal },
            currentStep: { integerValue: String(vzMap.step) },
          },
          includeUpdatedAtTransform: true,
        });
      }
      return { ok: true, status: 200 };
    };

    let syncRes = await attemptUpdate(snapshot.stageLabel);
    let finalStatusWritten = snapshot.stageLabel;
    if (!syncRes.ok && (syncRes.status === 400 || syncRes.status === 403) && snapshot.stageLabel !== vzMap.status) {
      syncRes = await attemptUpdate(vzMap.status);
      finalStatusWritten = vzMap.status;
    }

    return {
      trackingCode: snapshot.trackingCode,
      entityId: snapshot.entityId,
      website: 'VentureZone UAE',
      synced: syncRes.ok,
      websiteTrackingCode: targetCode,
      statusWritten: syncRes.ok ? finalStatusWritten : undefined,
      error: syncRes.ok ? undefined : syncRes.error,
    };
  }

  // 2. SimplyBizNest
  if (snapshot.entityId === 'simplybiznest') {
    const dbId = EXTERNAL_WEBSITE_DBS.simplybiznest;
    await ensureExternalAdminRecord(dbId, token, user);
    const sbnMap = SBN_MILESTONE_MAP[normStage];
    const isNativeCode = /^SBN-[A-Z0-9]{6,10}$/i.test(snapshot.trackingCode);

    const matchedOrders: FirestoreDocResponse[] = [];
    if (isNativeCode) {
      const byCode = await queryFirestoreCollection('orders', 'trackingCode', snapshot.trackingCode, token, dbId);
      matchedOrders.push(...byCode);
    }
    if (matchedOrders.length === 0 && isRealEmail) {
      const byLower = await queryFirestoreCollection('orders', 'email', lowerEmail, token, dbId);
      matchedOrders.push(...byLower);
      if (matchedOrders.length === 0 && cleanEmail !== lowerEmail) {
        const byRaw = await queryFirestoreCollection('orders', 'email', cleanEmail, token, dbId);
        matchedOrders.push(...byRaw);
      }
    }

    const discoveredCode = matchedOrders[0]?.fields?.trackingCode?.stringValue?.toUpperCase();
    const candidateCode = discoveredCode || snapshot.trackingCode;
    const validSbnCode = /^SBN-[A-Z0-9]{6,10}$/.test(candidateCode)
      ? candidateCode
      : `SBN-${candidateCode.replace(/[^A-Z0-9]/g, '').slice(-8).padStart(6, '0')}`;
    const existingStatusDoc = await fetchFirestoreDoc(`orderStatus/${encodeURIComponent(validSbnCode)}`, token, dbId);
    const noteText = `CRM Stage: ${snapshot.stageLabel} (Step ${snapshot.stageIndex + 1} of 9)`.slice(0, 240);

    if (!existingStatusDoc) {
      const createRes = await createExternalOrderStatusDoc({
        dbId,
        trackingCode: validSbnCode,
        token,
        fields: {
          trackingCode: { stringValue: validSbnCode },
          jurisdiction: { stringValue: extJurisdiction },
          activity: { stringValue: snapshot.serviceRequired.slice(0, 120) || 'Management & Strategy Consultancy' },
          visaCount: { integerValue: '1' },
          estimatedAed: {
            integerValue: String(Math.max(3000, Math.min(500000, Math.round(dealValueAed || 18500)))),
          },
          status: { stringValue: 'Form Submitted' },
          milestoneIndex: { integerValue: '0' },
          note: { stringValue: noteText },
        },
      });
      if (!createRes.ok) {
        return {
          trackingCode: snapshot.trackingCode,
          entityId: snapshot.entityId,
          website: 'SimplyBizNest',
          synced: false,
          websiteTrackingCode: validSbnCode,
          error: `[SimplyBizNest create orderStatus/${validSbnCode}] ${createRes.error}`,
        };
      }
    }

    const attemptUpdate = async (
      statusVal: string
    ): Promise<{ ok: boolean; status: number; error?: string }> => {
      if (existingStatusDoc || sbnMap.index !== 0 || statusVal !== 'Form Submitted') {
        const res = await patchExternalStatusDoc({
          dbId,
          docPath: `orderStatus/${validSbnCode}`,
          token,
          fields: {
            status: { stringValue: statusVal },
            milestoneIndex: { integerValue: String(sbnMap.index) },
            note: { stringValue: noteText },
          },
          includeUpdatedAtTransform: true,
        });
        if (!res.ok) {
          return { ...res, error: `[SimplyBizNest update orderStatus/${validSbnCode}] ${res.error}` };
        }
      }

      for (const ord of matchedOrders) {
        const ordId = ord.name?.split('/').pop();
        if (!ordId) continue;
        await patchExternalStatusDoc({
          dbId,
          docPath: `orders/${ordId}`,
          token,
          fields: {
            status: { stringValue: statusVal },
          },
          includeUpdatedAtTransform: true,
        });
      }
      return { ok: true, status: 200 };
    };

    let syncRes = await attemptUpdate(snapshot.stageLabel);
    let finalStatusWritten = snapshot.stageLabel;
    if (!syncRes.ok && (syncRes.status === 400 || syncRes.status === 403) && snapshot.stageLabel !== sbnMap.status) {
      syncRes = await attemptUpdate(sbnMap.status);
      finalStatusWritten = sbnMap.status;
    }

    return {
      trackingCode: snapshot.trackingCode,
      entityId: snapshot.entityId,
      website: 'SimplyBizNest',
      synced: syncRes.ok,
      websiteTrackingCode: validSbnCode,
      statusWritten: syncRes.ok ? finalStatusWritten : undefined,
      error: syncRes.ok ? undefined : syncRes.error,
    };
  }

  // 3. Simply Biz
  const dbId = EXTERNAL_WEBSITE_DBS.simplyBiz;
  const matchedLeads: FirestoreDocResponse[] = [];
  const byDirectDoc = await fetchFirestoreDoc(`leads/${encodeURIComponent(snapshot.trackingCode.toLowerCase())}`, token, dbId);
  if (byDirectDoc?.name) {
    matchedLeads.push(byDirectDoc);
  } else if (isRealEmail) {
    const byLower = await queryFirestoreCollection('leads', 'email', lowerEmail, token, dbId);
    matchedLeads.push(...byLower);
    if (matchedLeads.length === 0 && cleanEmail !== lowerEmail) {
      const byRaw = await queryFirestoreCollection('leads', 'email', cleanEmail, token, dbId);
      matchedLeads.push(...byRaw);
    }
  }

  if (matchedLeads.length === 0) {
    return {
      trackingCode: snapshot.trackingCode,
      entityId: snapshot.entityId,
      website: 'Simply Biz',
      synced: true,
      websiteTrackingCode: snapshot.trackingCode,
      statusWritten: `${snapshot.stageLabel} (CRM Tracker Active)`,
    };
  }

  let anySynced = false;
  let lastError: string | undefined;
  let finalStatusWritten = snapshot.stageLabel;
  let foundLeadDocId: string | undefined;
  const fallbackSbStatus = SB_STATUS_MAP[normStage] || 'In Progress';

  for (const lDoc of matchedLeads) {
    const docId = lDoc.name?.split('/').pop();
    if (!docId) continue;
    foundLeadDocId = foundLeadDocId || docId;
    let res = await patchExternalStatusDoc({
      dbId,
      docPath: `leads/${docId}`,
      token,
      fields: {
        status: { stringValue: snapshot.stageLabel },
      },
      includeUpdatedAtTransform: false,
    });
    if (!res.ok && (res.status === 400 || res.status === 403) && snapshot.stageLabel !== fallbackSbStatus) {
      res = await patchExternalStatusDoc({
        dbId,
        docPath: `leads/${docId}`,
        token,
        fields: {
          status: { stringValue: fallbackSbStatus },
        },
        includeUpdatedAtTransform: false,
      });
      if (res.ok) finalStatusWritten = fallbackSbStatus;
    }
    if (res.ok) {
      anySynced = true;
    } else {
      lastError = `[Simply Biz update leads/${docId}] ${res.error}`;
    }
  }

  return {
    trackingCode: snapshot.trackingCode,
    entityId: snapshot.entityId,
    website: 'Simply Biz',
    synced: anySynced,
    websiteTrackingCode: foundLeadDocId || snapshot.trackingCode,
    statusWritten: anySynced ? finalStatusWritten : undefined,
    error: anySynced ? undefined : lastError,
  };
}

function hydrateTrackerFromTmp() {
  if (trackerMemoryStore.size > 0) return;
  try {
    if (!fs.existsSync(TMP_TRACKER_PATH)) return;
    const parsed = JSON.parse(fs.readFileSync(TMP_TRACKER_PATH, 'utf-8')) as Record<string, TrackerSnapshot>;
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (v?.trackingCode) trackerMemoryStore.set(k.toUpperCase(), v);
      }
    }
  } catch {
    // Ignore malformed file
  }
}

function persistTrackerToTmp() {
  try {
    const obj: Record<string, TrackerSnapshot> = {};
    for (const [k, v] of trackerMemoryStore.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(TMP_TRACKER_PATH, JSON.stringify(obj), 'utf-8');
  } catch {
    // Ignore read-only fs
  }
}

async function upsertTrackerSnapshots(
  items: TrackerSnapshot[],
  authToken?: string,
  ownerUid?: string
): Promise<number> {
  if (items.length === 0) return 0;
  hydrateTrackerFromTmp();
  for (const item of items) {
    const code = item.trackingCode.toUpperCase();
    trackerMemoryStore.set(code, item);
    if (getKvRestConfig()) {
      await runKvCommand(['HSET', KV_TRACKER_HASH_KEY, code, JSON.stringify(item)]);
    }
  }
  persistTrackerToTmp();

  if (authToken && ownerUid) {
    await Promise.allSettled(
      items.map((item) => persistTrackerSnapshotToFirestore(item, authToken, ownerUid))
    );
  }
  return items.length;
}

async function getTrackerSnapshotByCode(code: string): Promise<TrackerSnapshot | null> {
  const cleanCode = sanitizeText(code, 48).toUpperCase();
  if (!cleanCode) return null;

  if (getKvRestConfig()) {
    const raw = await runKvCommand<string>(['HGET', KV_TRACKER_HASH_KEY, cleanCode]);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as TrackerSnapshot;
        if (parsed?.trackingCode) return parsed;
      } catch {
        // Fallback to CRM Firestore / memory
      }
    }
  }

  // Persistent CRM Firestore lookup (public non-PII collection)
  const fsDoc = await fetchFirestoreDoc(`tracker_status/${encodeURIComponent(cleanCode)}`);
  if (fsDoc) {
    const converted = trackerDocToSnapshot(fsDoc);
    if (converted) return converted;
  }

  // Fallback directly to VentureZone / SimplyBizNest public orderStatus doc
  const [vzDoc, sbnDoc] = await Promise.all([
    fetchFirestoreDoc(`orderStatus/${encodeURIComponent(cleanCode)}`, undefined, EXTERNAL_WEBSITE_DBS.venturezone),
    fetchFirestoreDoc(`orderStatus/${encodeURIComponent(cleanCode)}`, undefined, EXTERNAL_WEBSITE_DBS.simplybiznest),
  ]);
  if (vzDoc?.fields) {
    const statusStr = vzDoc.fields.status?.stringValue || 'New Lead';
    const stepNum = Number(vzDoc.fields.currentStep?.integerValue || '1');
    const inferredStage =
      stepNum >= 6 ? 'license_issued' : stepNum === 4 ? 'filed_with_authority' : stepNum === 3 ? 'pre_approval' : stepNum === 2 ? 'docs_pending' : 'new_lead';
    return buildTrackerSnapshot({
      trackingCode: cleanCode,
      entityId: 'venturezone',
      entityName: 'VentureZone UAE',
      companyName: vzDoc.fields.packageName?.stringValue || 'VentureZone Application',
      serviceRequired: vzDoc.fields.packageName?.stringValue || 'Company Formation',
      jurisdiction: vzDoc.fields.jurisdiction?.stringValue || vzDoc.fields.authority?.stringValue || 'Dubai, UAE',
      stage: TRACKER_STAGES.find((s) => s.label.toLowerCase() === statusStr.toLowerCase())?.id || inferredStage,
      formationStatus: statusStr,
      websiteTrackingCode: cleanCode,
      websiteSynced: true,
      updatedAt: vzDoc.fields.updatedAt?.timestampValue || new Date().toISOString(),
    });
  }
  if (sbnDoc?.fields) {
    const statusStr = sbnDoc.fields.status?.stringValue || 'Form Submitted';
    const mIdx = Number(sbnDoc.fields.milestoneIndex?.integerValue || '0');
    const inferredStage =
      mIdx >= 6 ? 'license_issued' : mIdx === 4 ? 'filed_with_authority' : mIdx === 3 ? 'pre_approval' : mIdx === 2 ? 'docs_pending' : mIdx === 1 ? 'quote_sent' : 'new_lead';
    return buildTrackerSnapshot({
      trackingCode: cleanCode,
      entityId: 'simplybiznest',
      entityName: 'SimplyBizNest',
      companyName: sbnDoc.fields.packageName?.stringValue || 'SimplyBizNest Application',
      serviceRequired: sbnDoc.fields.packageName?.stringValue || 'Company Formation',
      jurisdiction: sbnDoc.fields.jurisdiction?.stringValue || sbnDoc.fields.authority?.stringValue || 'Dubai, UAE',
      stage: TRACKER_STAGES.find((s) => s.label.toLowerCase() === statusStr.toLowerCase())?.id || inferredStage,
      formationStatus: sbnDoc.fields.note?.stringValue || statusStr,
      websiteTrackingCode: cleanCode,
      websiteSynced: true,
      updatedAt: sbnDoc.fields.updatedAt?.timestampValue || new Date().toISOString(),
    });
  }

  hydrateTrackerFromTmp();
  return trackerMemoryStore.get(cleanCode) || null;
}

async function listTrackerSnapshots(authToken?: string): Promise<TrackerSnapshot[]> {
  const byCode = new Map<string, TrackerSnapshot>();

  hydrateTrackerFromTmp();
  for (const item of trackerMemoryStore.values()) {
    byCode.set(item.trackingCode.toUpperCase(), item);
  }

  if (getKvRestConfig()) {
    const kvRaw = await runKvCommand<string[]>(['HGETALL', KV_TRACKER_HASH_KEY]);
    if (Array.isArray(kvRaw)) {
      for (let i = 1; i < kvRaw.length; i += 2) {
        try {
          const parsed = JSON.parse(kvRaw[i]) as TrackerSnapshot;
          if (parsed?.trackingCode) byCode.set(parsed.trackingCode.toUpperCase(), parsed);
        } catch {
          // Ignore malformed entry
        }
      }
    }
  }

  if (authToken) {
    const base = getFirestoreDbBaseUrl();
    if (base) {
      try {
        const resp = await fetch(`${base}/tracker_status?pageSize=200`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (resp.ok) {
          const data = (await resp.json()) as { documents?: FirestoreDocResponse[] };
          for (const d of data.documents || []) {
            const snap = trackerDocToSnapshot(d);
            if (snap) byCode.set(snap.trackingCode.toUpperCase(), snap);
          }
        }
      } catch {
        // Non-blocking fallback
      }
    }
  }

  return Array.from(byCode.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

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

function mapVisasBucket(raw: string): string | undefined {
  if (!raw) return undefined;
  const num = parseInt(raw, 10);
  if (Number.isNaN(num) || num < 0) return undefined;
  if (num >= 4) return '4+';
  return String(num);
}

function mapPreferredFreeZone(raw: string): string | undefined {
  const lower = raw.toLowerCase();
  if (!lower) return undefined;
  if (lower.includes('ifza')) return 'IFZA';
  if (lower.includes('meydan')) return 'Meydan';
  if (lower.includes('spc')) return 'SPC';
  if (lower.includes('shams')) return 'SHAMS';
  if (lower.includes('rakez')) return 'RAKEZ';
  if (lower.includes('free zone') || lower.includes('freezone')) return 'Other';
  return undefined;
}

function mapBusinessActivity(raw: string): string | undefined {
  const lower = raw.toLowerCase();
  if (!lower) return undefined;
  if (lower.includes('general trading')) return 'General Trading';
  if (lower.includes('e-commerce') || lower.includes('ecommerce')) return 'E-commerce';
  if (lower.includes('trading')) return 'Trading';
  if (lower.includes('consult')) return 'Consultancy';
  if (lower.includes('it') || lower.includes('software') || lower.includes('tech')) return 'IT';
  return 'Other';
}

function mapServiceRequired(raw: string): string | undefined {
  const lower = raw.toLowerCase();
  if (!lower) return undefined;
  if (lower.includes('bank')) return 'Bank Account Assistance';
  if (lower.includes('renewal')) return 'Licence Renewal';
  if (lower.includes('amend')) return 'Amendments';
  if (lower.includes('pro')) return 'PRO Services';
  if (lower.includes('account')) return 'Accounting';
  if (lower.includes('tax') || lower.includes('vat')) return 'Tax';
  if (lower.includes('visa')) return 'Visa';
  if (lower.includes('formation') || lower.includes('setup') || lower.includes('license') || lower.includes('licence') || lower.includes('company')) {
    return 'Company Formation';
  }
  return undefined;
}

function unwrapContactPayload(rawBody: Record<string, unknown>): Record<string, unknown> {
  const nestedCandidates = [rawBody.formData, rawBody.data, rawBody.fields, rawBody.submission, rawBody.payload];
  for (const candidate of nestedCandidates) {
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      return { ...(candidate as Record<string, unknown>), ...rawBody };
    }
  }
  return rawBody;
}

function parseGoogleAdsOrStandardLead(
  rawBody: Record<string, unknown>,
  entitySlug: string,
  headerReferer?: string
): QueuedLeadItem['normalizedLead'] | null {
  const body = unwrapContactPayload(rawBody);
  const columns = Array.isArray(body.user_column_data)
    ? (body.user_column_data as Array<Record<string, unknown>>)
    : null;

  const firstName = sanitizeText(body.firstName || body.first_name || body.fname, 60);
  const lastName = sanitizeText(body.lastName || body.last_name || body.lname, 60);
  const combinedFirstLast = [firstName, lastName].filter(Boolean).join(' ').trim();

  let companyName = sanitizeText(
    body.companyName ||
      body['Company Name'] ||
      body.company ||
      body.company_name ||
      body.business_name ||
      body.organization ||
      body['your-company'] ||
      body.businessActivity ||
      body.activity,
    140
  );
  let contactName = sanitizeText(
    body.contactName ||
      body['Client Name'] ||
      body.clientName ||
      body.customerName ||
      body.senderName ||
      body.name ||
      body.fullName ||
      body.full_name ||
      body['your-name'] ||
      body.user_name ||
      combinedFirstLast,
    120
  );
  let email = sanitizeText(
    body.email ||
      body['Client Email'] ||
      body.clientEmail ||
      body.senderEmail ||
      body.workEmail ||
      body.email_address ||
      body.work_email ||
      body['your-email'] ||
      body.user_email ||
      body.replyTo ||
      body.replyto,
    160
  );
  const countryCode = sanitizeText(body.countryCode || body.dialCode, 12);
  const rawPhone = sanitizeText(
    body.phone ||
      body['Phone / WhatsApp'] ||
      body.phoneNumber ||
      body.contactNumber ||
      body.mobileNumber ||
      body.telephone ||
      body.phone_number ||
      body.mobile ||
      body.whatsapp ||
      body.whatsappNumber ||
      body.whatsapp_number ||
      body['your-phone'] ||
      body['your-tel'] ||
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

  const formLabel = sanitizeText(body.formLabel || body.formName || body.setupLabel || body.subject || body['your-subject'], 80);
  const rawBodyId = typeof body.id === 'string' && /^(MRD|SBN|SB|VZ|lead)-/i.test(body.id) ? body.id : '';
  const refCode = sanitizeText(
    body.trackingCode || body.leadRef || body.inquiryId || body.orderCode || body.ref || body['Lead ID'] || rawBodyId,
    40
  );
  const packageName = sanitizeText(body.packageName || body.setupLabel, 100);
  const businessActivity = sanitizeText(body.businessActivity || body.activity, 100);
  const serviceInterest = sanitizeText(body.serviceInterest || body.inquiryType || body.topic || body.subject || body['your-subject'], 120);
  const visaCount = body.visaCount !== undefined ? sanitizeText(String(body.visaCount), 16) : '';
  const countryInfo = sanitizeText(body.country || body.countryOfResidence || body.nationality, 80);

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
  if (countryInfo) attributionParts.push(`Country: ${countryInfo}`);
  if (referrer) attributionParts.push(`Referrer: ${referrer}`);
  if (utmSource) attributionParts.push(`utm_source=${utmSource}`);
  if (utmMedium) attributionParts.push(`utm_medium=${utmMedium}`);
  if (utmCampaign) attributionParts.push(`campaign=${utmCampaign}`);
  if (gclid) attributionParts.push(`gclid=${gclid}`);

  const baseNotes = sanitizeText(
    body.notes ||
      body.message ||
      body['your-message'] ||
      body.comments ||
      body.inquiry ||
      body.enquiry ||
      body.details ||
      body.description ||
      body.text,
    1200
  );
  const combinedNotes = [baseNotes, attributionParts.join(' | ')]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2000);

  const rawJurisdiction = sanitizeText(body.jurisdiction || body.zone || body.authority || body.emirate, 80);
  const jurisdiction = rawJurisdiction.length >= 2 ? rawJurisdiction : 'Dubai Mainland';
  const rawServiceType = sanitizeText(
    body.serviceType || body.serviceInterest || body.setupLabel || body.service || body.packageName || body.activity || body.subject || body['your-subject'] || body.formLabel,
    120
  );
  const serviceType = rawServiceType.length >= 2 ? rawServiceType : 'Company Formation';
  const rawValue = Number(
    body.dealValueAed ?? body.estimatedTotalAed ?? body.estimatedValueAed ?? body.estimatedAed ?? body.valueAed
  );
  const dealValueAed =
    Number.isFinite(rawValue) && rawValue >= 0 && rawValue <= 100000000 ? rawValue : 28500;

  return {
    leadCode: refCode || undefined,
    companyName,
    contactName,
    email,
    phone,
    jurisdiction,
    serviceType,
    dealValueAed,
    sourceChannel,
    notes: combinedNotes,
    visasRequired: mapVisasBucket(visaCount),
    preferredFreeZone: mapPreferredFreeZone(`${rawJurisdiction} ${packageName} ${landingUrl}`),
    businessActivity: mapBusinessActivity(`${businessActivity} ${serviceType}`),
    serviceRequired: mapServiceRequired(`${serviceType} ${serviceInterest} ${formLabel}`),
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

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isSimplyBizDomainEmail(email: string): boolean {
  return /^[a-zA-Z0-9._+-]+@simply-biz\.com$/i.test((email || '').trim());
}

function extractBareEmail(raw: string): string {
  const match = raw.match(/<([^>]+)>/);
  return (match ? match[1] : raw).trim();
}

function sanitizeDisplayName(name: string): string {
  return name.replace(/[\r\n<>",;]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function resolveBrandEmailIdentity(
  brand?: string,
  senderEmailOverride?: string,
  loggedInEmail?: string,
  senderDisplayName?: string
) {
  const cleanBrand = sanitizeDisplayName(sanitizeText(brand, 80)) || 'Simply Biz';
  const loggedInBare = extractBareEmail(sanitizeText(loggedInEmail, 160)).toLowerCase();
  const loggedInIsSimplyBiz = isSimplyBizDomainEmail(loggedInBare);

  const overrideBare = extractBareEmail(sanitizeText(senderEmailOverride, 160)).toLowerCase();
  const overrideIsGenericInfo = overrideBare === 'info@simply-biz.com';

  let resolvedEmail = '';
  if (overrideBare && isSimplyBizDomainEmail(overrideBare) && !(overrideIsGenericInfo && loggedInIsSimplyBiz && loggedInBare !== 'info@simply-biz.com')) {
    resolvedEmail = overrideBare;
  } else if (loggedInIsSimplyBiz) {
    resolvedEmail = loggedInBare;
  } else {
    const configuredFrom = sanitizeText(process.env.SIMPLY_BIZ_FROM_EMAIL, 160);
    const extracted = configuredFrom ? extractBareEmail(configuredFrom).toLowerCase() : '';
    const smtpUser = sanitizeText(process.env.SMTP_USER, 160).toLowerCase();
    if (extracted && isSimplyBizDomainEmail(extracted)) {
      resolvedEmail = extracted;
    } else if (smtpUser && isSimplyBizDomainEmail(smtpUser)) {
      resolvedEmail = smtpUser;
    } else {
      resolvedEmail = 'info@simply-biz.com';
    }
  }

  const cleanPersonName = sanitizeDisplayName(sanitizeText(senderDisplayName, 80));
  const displayLabel =
    cleanPersonName &&
    resolvedEmail !== 'info@simply-biz.com' &&
    !cleanBrand.toLowerCase().includes(cleanPersonName.toLowerCase())
      ? `${cleanPersonName} - ${cleanBrand}`
      : cleanBrand;

  return {
    fromName: displayLabel,
    fromEmail: resolvedEmail,
    formattedFrom: `${displayLabel} <${resolvedEmail}>`,
  };
}

function buildEmailHtmlBody(text: string, options?: { hasInlineImage?: boolean; textNote?: string }): string {
  const paragraphs = text
    .split(/\r?\n/)
    .map((line) => (line.trim() === '' ? '<br />' : escapeXml(line)))
    .join('<br />\n');

  const noteHtml = options?.textNote
    ? `<div style="margin-top: 14px; font-size: 13px; color: #334155; white-space: pre-line;">${escapeXml(options.textNote)}</div>`
    : '';

  const imgHtml = options?.hasInlineImage
    ? `<div style="margin-top: 16px;"><img src="cid:simplybiz-email-signature" alt="Email Signature" style="max-width: 520px; width: auto; height: auto; display: block; border: 0;" /></div>`
    : '';

  return `<div style="font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.6; color: #0f172a;">
  <div>${paragraphs}</div>
  ${noteHtml}
  ${imgHtml}
</div>`;
}

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api/documents/upload', express.json({ limit: '5mb' }));
  app.use('/api/communications/signature', express.json({ limit: '4mb' }));
  app.use('/api/communications/email', express.json({ limit: '12mb' }));
  app.use(express.json({ limit: '512kb' }));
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

  app.use('/api/tracker', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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

    const receiptId = `wh_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const item: QueuedLeadItem = {
      receiptId,
      receivedAt: new Date().toISOString(),
      entitySlug,
      normalizedLead,
    };

    if (authMode === 'secret') {
      recentLeadFingerprints.set(dedupeSig, nowMs);
      await enqueuePendingLead(item);
      if (normalizedLead.leadCode) {
        const snap = buildTrackerSnapshot({
          trackingCode: normalizedLead.leadCode,
          leadId: receiptId,
          entityId: entitySlug,
          companyName: normalizedLead.companyName,
          serviceRequired: normalizedLead.serviceRequired || normalizedLead.serviceType,
          jurisdiction: normalizedLead.jurisdiction,
          stage: 'new_lead',
          updatedAt: item.receivedAt,
        });
        if (snap) await upsertTrackerSnapshots([snap]);
      }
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

  // --- Live Application Progress Tracker API (Simply Biz, SimplyBizNest, VentureZone UAE) ---
  app.post('/api/tracker/sync', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 250) : [];
    const syncWebsites = body.syncWebsites === true;
    const inputs: TrackerSyncInput[] = [];

    for (const raw of rawItems) {
      if (raw && typeof raw === 'object') {
        const obj = raw as Record<string, unknown>;
        const snap = buildTrackerSnapshot(obj);
        if (snap) {
          const dealRaw = Number(obj.dealValueAed);
          inputs.push({
            snapshot: snap,
            email: sanitizeText(obj.email, 160) || undefined,
            dealValueAed: Number.isFinite(dealRaw) ? dealRaw : undefined,
          });
        }
      }
    }

    let websiteSyncResults: WebsiteSyncResult[] = [];
    if (syncWebsites && req.authToken) {
      websiteSyncResults = await Promise.all(
        inputs.slice(0, 40).map(async (item) => {
          const result = await syncLeadToLiveWebsiteDb({
            token: req.authToken!,
            user: req.authUser,
            snapshot: item.snapshot,
            email: item.email,
            dealValueAed: item.dealValueAed,
          });
          if (result.websiteTrackingCode) {
            item.snapshot.websiteTrackingCode = result.websiteTrackingCode;
          }
          item.snapshot.websiteSynced = result.synced;
          return result;
        })
      );
    }

    const snapshots = inputs.map((i) => i.snapshot);
    const syncedCount = await upsertTrackerSnapshots(snapshots, req.authToken, req.authUser?.uid);

    // If website sync discovered a native MRD-/SBN- code, also alias that code in tracker_status
    if (websiteSyncResults.length > 0) {
      const aliasSnapshots: TrackerSnapshot[] = [];
      for (const item of inputs) {
        const wCode = item.snapshot.websiteTrackingCode?.toUpperCase();
        if (wCode && wCode !== item.snapshot.trackingCode.toUpperCase()) {
          aliasSnapshots.push({
            ...item.snapshot,
            trackingCode: wCode,
          });
        }
      }
      if (aliasSnapshots.length > 0) {
        await upsertTrackerSnapshots(aliasSnapshots, req.authToken, req.authUser?.uid);
      }
    }

    res.json({
      syncedCount,
      websiteSyncResults,
      stages: TRACKER_STAGES,
    });
  });

  app.get('/api/tracker/list', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const items = await listTrackerSnapshots(req.authToken);
    res.json({
      items,
      stages: TRACKER_STAGES,
    });
  });

  const handleTrackerStatusLookup = async (req: Request, res: Response) => {
    const code = sanitizeText(req.params.code || req.query.code || req.query.ref || req.query.leadCode, 48).toUpperCase();
    if (!code || code.length < 2) {
      res.status(400).json({
        found: false,
        error: 'Please enter a valid application tracking code (e.g. SB-..., SBN-..., VZ-...).',
        stages: TRACKER_STAGES,
      });
      return;
    }

    const tracking = await getTrackerSnapshotByCode(code);
    if (!tracking) {
      res.status(404).json({
        found: false,
        code,
        error: `No live application found for tracking code "${code}".`,
        stages: TRACKER_STAGES,
      });
      return;
    }

    res.json({
      found: true,
      tracking,
      stages: TRACKER_STAGES,
    });
  };

  app.get('/api/tracker/status', handleTrackerStatusLookup);
  app.get('/api/tracker/status/:code', handleTrackerStatusLookup);

  // --- Company Formation Document Upload & Secure Download ---
  app.post('/api/documents/upload', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawFileName = sanitizeText(body.fileName, 200);
    const mimeType = sanitizeText(body.mimeType, 120) || 'application/octet-stream';
    const base64Input = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';

    if (!rawFileName || !base64Input) {
      res.status(400).json({ error: 'File name and file contents are required.' });
      return;
    }

    const baseName = path.basename(rawFileName).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 160);
    const cleanedB64 = base64Input.includes('base64,') ? base64Input.split('base64,')[1] : base64Input;
    const buffer = Buffer.from(cleanedB64, 'base64');
    if (buffer.length === 0 || buffer.length > 3 * 1024 * 1024) {
      res.status(400).json({ error: 'Uploaded file must be between 1 byte and 3 MB.' });
      return;
    }

    const docFileId = `df_${crypto.randomBytes(8).toString('hex')}`;
    const storedRecord = {
      docFileId,
      fileName: baseName,
      mimeType,
      fileSizeBytes: buffer.length,
      uploadedByUid: req.authUser?.uid || '',
      base64: cleanedB64,
      createdAt: new Date().toISOString(),
    };

    let saved = false;
    if (getKvRestConfig()) {
      await runKvCommand(['HSET', KV_DOCS_HASH_KEY, docFileId, JSON.stringify(storedRecord)]);
      saved = true;
    }

    try {
      if (!fs.existsSync(TMP_DOCS_DIR)) {
        fs.mkdirSync(TMP_DOCS_DIR, { recursive: true });
      }
      const targetPath = path.resolve(TMP_DOCS_DIR, `${docFileId}.json`);
      if (targetPath.startsWith(TMP_DOCS_DIR + path.sep)) {
        fs.writeFileSync(targetPath, JSON.stringify(storedRecord), 'utf-8');
        saved = true;
      }
    } catch {
      // Ignore read-only fs if KV already saved
    }

    if (!saved) {
      res.status(500).json({ error: 'Document storage unavailable in current server environment.' });
      return;
    }

    res.status(201).json({
      docFileId,
      fileName: baseName,
      mimeType,
      fileSizeBytes: buffer.length,
      storageUrl: `/api/documents/file/${docFileId}`,
    });
  });

  app.get('/api/documents/file/:fileId', requireAuth, async (req: Request, res: Response) => {
    const fileId = sanitizeText(req.params.fileId, 64);
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid document file identifier.' });
      return;
    }

    let record: {
      fileName: string;
      mimeType: string;
      base64: string;
    } | null = null;

    if (getKvRestConfig()) {
      const rawKv = await runKvCommand<string>(['HGET', KV_DOCS_HASH_KEY, fileId]);
      if (rawKv) {
        try {
          record = JSON.parse(rawKv);
        } catch {
          record = null;
        }
      }
    }

    if (!record) {
      try {
        const targetPath = path.resolve(TMP_DOCS_DIR, `${fileId}.json`);
        if (targetPath.startsWith(TMP_DOCS_DIR + path.sep) && fs.existsSync(targetPath)) {
          record = JSON.parse(fs.readFileSync(targetPath, 'utf-8'));
        }
      } catch {
        record = null;
      }
    }

    if (!record?.base64) {
      res.status(404).json({ error: 'Document file not found or expired in temporary storage.' });
      return;
    }

    const buf = Buffer.from(record.base64, 'base64');
    res.setHeader('Content-Type', record.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${record.fileName || 'document'}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
  });

  // --- Direct Email (as Simply Biz) & Call Communications ---
  app.get('/api/communications/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const hasResend = Boolean((process.env.RESEND_API_KEY || '').trim());
    const hasSmtp = Boolean(
      (process.env.SMTP_HOST || '').trim() &&
        (process.env.SMTP_USER || '').trim() &&
        (process.env.SMTP_PASS || '').trim()
    );
    const hasTwilio = Boolean(
      (process.env.TWILIO_ACCOUNT_SID || '').trim() &&
        (process.env.TWILIO_AUTH_TOKEN || '').trim() &&
        (process.env.TWILIO_FROM_NUMBER || '').trim()
    );
    const identity = resolveBrandEmailIdentity('Simply Biz', undefined, req.authUser?.email);

    res.json({
      emailConfigured: hasResend || hasSmtp,
      emailProvider: hasResend ? 'resend' : hasSmtp ? 'smtp' : 'none',
      defaultFromName: identity.fromName,
      defaultFromEmail: identity.fromEmail,
      loggedInUserEmail: req.authUser?.email || '',
      callConfigured: hasTwilio,
      callProvider: hasTwilio ? 'twilio' : 'tel_dialer',
    });
  });

  async function loadStoredDocumentFile(fileId: string): Promise<{
    fileName: string;
    mimeType: string;
    base64: string;
  } | null> {
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(fileId)) return null;
    if (getKvRestConfig()) {
      const rawKv = await runKvCommand<string>(['HGET', KV_DOCS_HASH_KEY, fileId]);
      if (rawKv) {
        try {
          const parsed = JSON.parse(rawKv) as { fileName?: string; mimeType?: string; base64?: string };
          if (parsed?.base64) {
            return {
              fileName: parsed.fileName || 'attachment',
              mimeType: parsed.mimeType || 'application/octet-stream',
              base64: parsed.base64,
            };
          }
        } catch {
          // Ignore malformed entry
        }
      }
    }
    try {
      const targetPath = path.resolve(TMP_DOCS_DIR, `${fileId}.json`);
      if (targetPath.startsWith(TMP_DOCS_DIR + path.sep) && fs.existsSync(targetPath)) {
        const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8')) as {
          fileName?: string;
          mimeType?: string;
          base64?: string;
        };
        if (parsed?.base64) {
          return {
            fileName: parsed.fileName || 'attachment',
            mimeType: parsed.mimeType || 'application/octet-stream',
            base64: parsed.base64,
          };
        }
      }
    } catch {
      // Ignore read failure
    }
    return null;
  }

  interface StoredEmailSignature {
    senderEmail?: string;
    fileName?: string;
    mimeType?: string;
    base64Data?: string;
    textNote?: string;
    updatedAt: string;
    updatedByUid?: string;
  }

  async function saveStoredSignature(key: string, sig: StoredEmailSignature): Promise<boolean> {
    const safeKey = sanitizeDocId(key);
    let saved = false;
    if (getKvRestConfig()) {
      await runKvCommand(['HSET', KV_SIGNATURES_HASH_KEY, safeKey, JSON.stringify(sig)]);
      saved = true;
    }
    try {
      if (!fs.existsSync(TMP_SIGNATURES_DIR)) {
        fs.mkdirSync(TMP_SIGNATURES_DIR, { recursive: true });
      }
      const targetPath = path.resolve(TMP_SIGNATURES_DIR, `${safeKey}.json`);
      if (targetPath.startsWith(TMP_SIGNATURES_DIR + path.sep)) {
        fs.writeFileSync(targetPath, JSON.stringify(sig), 'utf-8');
        saved = true;
      }
    } catch {
      // Ignore read-only fs if KV succeeded
    }
    return saved;
  }

  async function loadStoredSignature(keys: string[]): Promise<StoredEmailSignature | null> {
    for (const key of keys) {
      const safeKey = sanitizeDocId(key);
      if (getKvRestConfig()) {
        const rawKv = await runKvCommand<string>(['HGET', KV_SIGNATURES_HASH_KEY, safeKey]);
        if (rawKv) {
          try {
            const parsed = JSON.parse(rawKv) as StoredEmailSignature;
            if (parsed && (parsed.base64Data || parsed.senderEmail || parsed.textNote)) {
              return parsed;
            }
          } catch {
            // Ignore malformed entry
          }
        }
      }
      try {
        const targetPath = path.resolve(TMP_SIGNATURES_DIR, `${safeKey}.json`);
        if (targetPath.startsWith(TMP_SIGNATURES_DIR + path.sep) && fs.existsSync(targetPath)) {
          const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8')) as StoredEmailSignature;
          if (parsed && (parsed.base64Data || parsed.senderEmail || parsed.textNote)) {
            return parsed;
          }
        }
      } catch {
        // Ignore read error
      }
    }
    return null;
  }

  async function deleteStoredSignature(keys: string[]): Promise<void> {
    const safeKeys = keys.map(sanitizeDocId);
    if (safeKeys.length > 0 && getKvRestConfig()) {
      await runKvCommand(['HDEL', KV_SIGNATURES_HASH_KEY, ...safeKeys]);
    }
    for (const safeKey of safeKeys) {
      try {
        const targetPath = path.resolve(TMP_SIGNATURES_DIR, `${safeKey}.json`);
        if (targetPath.startsWith(TMP_SIGNATURES_DIR + path.sep) && fs.existsSync(targetPath)) {
          fs.unlinkSync(targetPath);
        }
      } catch {
        // Ignore
      }
    }
  }

  app.get('/api/communications/signature', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.authUser?.uid || '';
    const sig = uid ? await loadStoredSignature([`user_${uid}`]) : null;
    res.json({ signature: sig });
  });

  app.post('/api/communications/signature', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawSenderEmail = sanitizeText(body.senderEmail, 160);
    if (rawSenderEmail && !isSimplyBizDomainEmail(rawSenderEmail)) {
      res.status(400).json({ error: 'Sender email must be a @simply-biz.com address (e.g. ali.dabran@simply-biz.com).' });
      return;
    }

    const rawFileName = sanitizeText(body.fileName, 160);
    const rawMime = sanitizeText(body.mimeType, 80).toLowerCase();
    const rawB64 = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
    const textNote = sanitizeText(body.textNote, 600);

    let cleanedBase64 = '';
    if (rawB64) {
      const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
      if (rawMime && !allowedMimes.includes(rawMime)) {
        res.status(400).json({ error: 'Signature image must be a JPG, PNG, WebP, or GIF file.' });
        return;
      }
      cleanedBase64 = rawB64.includes('base64,') ? rawB64.split('base64,')[1] : rawB64;
      const buf = Buffer.from(cleanedBase64, 'base64');
      if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
        res.status(400).json({ error: 'Signature image must be between 1 byte and 2 MB.' });
        return;
      }
    }

    const uid = req.authUser?.uid || 'default';
    const sigRecord: StoredEmailSignature = {
      senderEmail: rawSenderEmail ? rawSenderEmail.toLowerCase() : undefined,
      fileName: cleanedBase64
        ? path.basename(rawFileName || 'signature.jpg').replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120)
        : undefined,
      mimeType: cleanedBase64 ? (rawMime === 'image/jpg' ? 'image/jpeg' : rawMime || 'image/jpeg') : undefined,
      base64Data: cleanedBase64 || undefined,
      textNote: textNote || undefined,
      updatedAt: new Date().toISOString(),
      updatedByUid: uid,
    };

    await saveStoredSignature(`user_${uid}`, sigRecord);
    if (body.shareWithTeam === true) {
      await saveStoredSignature('shared_simply_biz', sigRecord);
    }

    res.json({ saved: true, signature: sigRecord });
  });

  app.delete('/api/communications/signature', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.authUser?.uid || 'default';
    await deleteStoredSignature([`user_${uid}`]);
    res.json({ deleted: true });
  });

  interface StoredCompanyProfilePdf {
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    base64Data: string;
    updatedAt: string;
    updatedByUid?: string;
    updatedByName?: string;
  }

  async function saveStoredCompanyProfilePdf(profile: StoredCompanyProfilePdf): Promise<boolean> {
    let saved = false;
    if (getKvRestConfig()) {
      await runKvCommand(['HSET', KV_COMPANY_PROFILE_HASH_KEY, 'default', JSON.stringify(profile)]);
      saved = true;
    }
    try {
      fs.writeFileSync(TMP_COMPANY_PROFILE_PATH, JSON.stringify(profile), 'utf-8');
      saved = true;
    } catch {
      // Ignore read-only fs if KV succeeded
    }
    return saved;
  }

  async function loadStoredCompanyProfilePdf(): Promise<StoredCompanyProfilePdf | null> {
    if (getKvRestConfig()) {
      const rawKv = await runKvCommand<string>(['HGET', KV_COMPANY_PROFILE_HASH_KEY, 'default']);
      if (rawKv) {
        try {
          const parsed = JSON.parse(rawKv) as StoredCompanyProfilePdf;
          if (parsed?.base64Data) return parsed;
        } catch {
          // Ignore malformed entry
        }
      }
    }
    try {
      if (fs.existsSync(TMP_COMPANY_PROFILE_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(TMP_COMPANY_PROFILE_PATH, 'utf-8')) as StoredCompanyProfilePdf;
        if (parsed?.base64Data) return parsed;
      }
    } catch {
      // Ignore read error
    }
    return null;
  }

  async function deleteStoredCompanyProfilePdf(): Promise<void> {
    if (getKvRestConfig()) {
      await runKvCommand(['HDEL', KV_COMPANY_PROFILE_HASH_KEY, 'default']);
    }
    try {
      if (fs.existsSync(TMP_COMPANY_PROFILE_PATH)) {
        fs.unlinkSync(TMP_COMPANY_PROFILE_PATH);
      }
    } catch {
      // Ignore unlink failure
    }
  }

  app.get('/api/communications/company-profile', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    const profile = await loadStoredCompanyProfilePdf();
    if (!profile) {
      res.json({ exists: false });
      return;
    }
    res.json({
      exists: true,
      fileName: profile.fileName,
      mimeType: profile.mimeType,
      fileSizeBytes: profile.fileSizeBytes,
      updatedAt: profile.updatedAt,
      updatedByName: profile.updatedByName || '',
    });
  });

  app.get('/api/communications/company-profile/file', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    const profile = await loadStoredCompanyProfilePdf();
    if (!profile?.base64Data) {
      res.status(404).json({ error: 'Company Profile PDF has not been uploaded yet.' });
      return;
    }
    const buf = Buffer.from(profile.base64Data, 'base64');
    const safeName = path.basename(profile.fileName || 'SimplyBiz-Company-Profile.pdf').replace(/[^a-zA-Z0-9._ -]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
  });

  app.post('/api/communications/company-profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawFileName = sanitizeText(body.fileName, 160) || 'SimplyBiz-Company-Profile.pdf';
    const rawMime = sanitizeText(body.mimeType, 80).toLowerCase();
    const rawB64 = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';

    const looksLikePdf = rawMime === 'application/pdf' || /\.pdf$/i.test(rawFileName);
    if (!looksLikePdf) {
      res.status(400).json({ error: 'Company Profile must be a PDF file (.pdf).' });
      return;
    }
    const cleanedBase64 = rawB64.includes('base64,') ? rawB64.split('base64,')[1] : rawB64;
    if (!cleanedBase64) {
      res.status(400).json({ error: 'Missing PDF file data.' });
      return;
    }
    const buf = Buffer.from(cleanedBase64, 'base64');
    const maxBytes = Math.floor(3.2 * 1024 * 1024);
    if (buf.length === 0 || buf.length > maxBytes) {
      res.status(400).json({ error: 'Company Profile PDF must be between 1 byte and 3.2 MB.' });
      return;
    }

    const safeFileName = path.basename(rawFileName).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'SimplyBiz-Company-Profile.pdf';
    const profileRecord: StoredCompanyProfilePdf = {
      fileName: safeFileName.toLowerCase().endsWith('.pdf') ? safeFileName : `${safeFileName}.pdf`,
      mimeType: 'application/pdf',
      fileSizeBytes: buf.length,
      base64Data: cleanedBase64,
      updatedAt: new Date().toISOString(),
      updatedByUid: req.authUser?.uid || 'default',
      updatedByName: sanitizeText(body.updatedByName, 120) || req.authUser?.email || 'Admin',
    };

    const saved = await saveStoredCompanyProfilePdf(profileRecord);
    if (!saved) {
      res.status(500).json({ error: 'Could not save Company Profile PDF on the server.' });
      return;
    }

    res.json({
      saved: true,
      profile: {
        exists: true,
        fileName: profileRecord.fileName,
        mimeType: profileRecord.mimeType,
        fileSizeBytes: profileRecord.fileSizeBytes,
        updatedAt: profileRecord.updatedAt,
        updatedByName: profileRecord.updatedByName,
      },
    });
  });

  app.delete('/api/communications/company-profile', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    await deleteStoredCompanyProfilePdf();
    res.json({ deleted: true });
  });

  interface EmailAttachmentPayload {
    fileName: string;
    mimeType: string;
    base64: string;
  }

  interface InlineSignaturePayload {
    fileName: string;
    mimeType: string;
    base64: string;
    textNote?: string;
  }

  async function sendServerEmail(params: {
    to: string[];
    subject: string;
    text: string;
    fromBrand?: string;
    fromEmail?: string;
    loggedInEmail?: string;
    senderName?: string;
    replyTo?: string;
    attachments?: EmailAttachmentPayload[];
    inlineSignature?: InlineSignaturePayload;
  }): Promise<{
    sent: boolean;
    configured: boolean;
    provider: 'resend' | 'smtp' | 'none';
    from: string;
    messageId?: string;
    error?: string;
    statusCode?: number;
  }> {
    const identity = resolveBrandEmailIdentity(
      params.fromBrand,
      params.fromEmail,
      params.loggedInEmail,
      params.senderName
    );
    const emailAttachments = params.attachments || [];
    const hasInlineImg = Boolean(params.inlineSignature?.base64);
    const plainTextOut = params.inlineSignature?.textNote
      ? `${params.text}\n\n--\n${params.inlineSignature.textNote}`
      : params.text;
    const htmlOut =
      hasInlineImg || params.inlineSignature?.textNote
        ? buildEmailHtmlBody(params.text, {
            hasInlineImage: hasInlineImg,
            textNote: params.inlineSignature?.textNote,
          })
        : undefined;

    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    if (resendKey) {
      try {
        const resendAttachments: Array<{
          filename: string;
          content: string;
          content_type?: string;
          content_id?: string;
        }> = emailAttachments.map((att) => ({
          filename: att.fileName,
          content: att.base64,
          content_type: att.mimeType,
        }));

        if (params.inlineSignature?.base64) {
          resendAttachments.push({
            filename: params.inlineSignature.fileName || 'signature.jpg',
            content: params.inlineSignature.base64,
            content_type: params.inlineSignature.mimeType || 'image/jpeg',
            content_id: 'simplybiz-email-signature',
          });
        }

        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: identity.formattedFrom,
            to: params.to,
            subject: params.subject,
            text: plainTextOut,
            ...(htmlOut ? { html: htmlOut } : {}),
            ...(params.replyTo ? { reply_to: params.replyTo } : {}),
            ...(resendAttachments.length > 0 ? { attachments: resendAttachments } : {}),
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { id?: string; message?: string };
        if (!resp.ok) {
          return {
            sent: false,
            configured: true,
            provider: 'resend',
            from: identity.formattedFrom,
            error: data.message || `Resend delivery failed (${resp.status}).`,
            statusCode: 502,
          };
        }
        return {
          sent: true,
          configured: true,
          provider: 'resend',
          from: identity.formattedFrom,
          messageId: data.id || `res_${crypto.randomBytes(4).toString('hex')}`,
        };
      } catch (err) {
        return {
          sent: false,
          configured: true,
          provider: 'resend',
          from: identity.formattedFrom,
          error: err instanceof Error ? err.message : 'Resend request error.',
          statusCode: 502,
        };
      }
    }

    const smtpHost = (process.env.SMTP_HOST || '').trim();
    const smtpUser = (process.env.SMTP_USER || '').trim();
    const smtpPass = (process.env.SMTP_PASS || '').trim();
    if (smtpHost && smtpUser && smtpPass) {
      try {
        const smtpPort = Number(process.env.SMTP_PORT || 587);
        const smtpSecure =
          String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || smtpPort === 465;
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: Number.isFinite(smtpPort) ? smtpPort : 587,
          secure: smtpSecure,
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
        });

        const smtpAttachments: Array<{
          filename: string;
          content: Buffer;
          contentType?: string;
          cid?: string;
          contentDisposition?: 'inline' | 'attachment';
        }> = emailAttachments.map((att) => ({
          filename: att.fileName,
          content: Buffer.from(att.base64, 'base64'),
          contentType: att.mimeType,
        }));

        if (params.inlineSignature?.base64) {
          smtpAttachments.push({
            filename: params.inlineSignature.fileName || 'signature.jpg',
            content: Buffer.from(params.inlineSignature.base64, 'base64'),
            contentType: params.inlineSignature.mimeType || 'image/jpeg',
            cid: 'simplybiz-email-signature',
            contentDisposition: 'inline',
          });
        }

        const info = await transporter.sendMail({
          from: identity.formattedFrom,
          to: params.to.join(', '),
          subject: params.subject,
          text: plainTextOut,
          ...(htmlOut ? { html: htmlOut } : {}),
          replyTo: params.replyTo || identity.fromEmail,
          ...(smtpAttachments.length > 0 ? { attachments: smtpAttachments } : {}),
        });
        return {
          sent: true,
          configured: true,
          provider: 'smtp',
          from: identity.formattedFrom,
          messageId: info.messageId,
        };
      } catch (err) {
        return {
          sent: false,
          configured: true,
          provider: 'smtp',
          from: identity.formattedFrom,
          error: err instanceof Error ? err.message : 'SMTP delivery failed.',
          statusCode: 502,
        };
      }
    }

    return {
      sent: false,
      configured: false,
      provider: 'none',
      from: identity.formattedFrom,
    };
  }

  app.post('/api/communications/email', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const to = sanitizeText(body.to, 160);
    const subject = sanitizeText(body.subject, 240);
    const messageText = sanitizeText(body.body, 8000);
    const senderBrand = sanitizeText(body.fromBrand, 80) || 'Simply Biz';
    const rawFromEmail = sanitizeText(body.fromEmail, 160);
    const senderName = sanitizeText(body.senderName, 80);
    const replyTo = sanitizeText(
      body.replyTo || (isSimplyBizDomainEmail(req.authUser?.email || '') ? req.authUser?.email : ''),
      160
    );

    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      res.status(400).json({ error: 'Please provide a valid recipient email address.' });
      return;
    }
    if (!subject || !messageText) {
      res.status(400).json({ error: 'Email subject and message body are required.' });
      return;
    }

    const rawAttachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : [];
    const resolvedAttachments: EmailAttachmentPayload[] = [];
    for (const rawAtt of rawAttachments) {
      if (!rawAtt || typeof rawAtt !== 'object') continue;
      const attObj = rawAtt as Record<string, unknown>;
      const docFileId = sanitizeText(attObj.docFileId, 64);
      const isCompanyProfile = attObj.companyProfile === true || docFileId === 'company_profile_pdf';
      const rawName = sanitizeText(attObj.fileName, 200);
      const rawMime = sanitizeText(attObj.mimeType, 120) || 'application/octet-stream';
      const rawB64 = typeof attObj.base64Data === 'string' ? attObj.base64Data.trim() : '';

      if (isCompanyProfile && !rawB64) {
        const storedProfile = await loadStoredCompanyProfilePdf();
        if (!storedProfile) {
          res.status(404).json({
            error: 'Company Profile PDF was not found on the server. Please upload it in Email & Call first.',
          });
          return;
        }
        resolvedAttachments.push({
          fileName: rawName || storedProfile.fileName || 'SimplyBiz-Company-Profile.pdf',
          mimeType: storedProfile.mimeType || 'application/pdf',
          base64: storedProfile.base64Data,
        });
      } else if (rawB64) {
        const cleaned = rawB64.includes('base64,') ? rawB64.split('base64,')[1] : rawB64;
        const buf = Buffer.from(cleaned, 'base64');
        if (buf.length > 0 && buf.length <= 3.5 * 1024 * 1024) {
          resolvedAttachments.push({
            fileName: path.basename(rawName || 'attachment').replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 160),
            mimeType: rawMime,
            base64: cleaned,
          });
        }
      } else if (docFileId) {
        const stored = await loadStoredDocumentFile(docFileId);
        if (!stored) {
          res.status(404).json({
            error: `Attached file "${rawName || docFileId}" was not found on the server (configure KV storage or re-upload the file).`,
          });
          return;
        }
        resolvedAttachments.push({
          fileName: rawName || stored.fileName,
          mimeType: stored.mimeType || rawMime,
          base64: stored.base64,
        });
      }
    }

    // Resolve optional inline email signature (JPG/PNG uploaded or stored)
    let inlineSignature: InlineSignaturePayload | undefined;
    const rawSig = body.signature && typeof body.signature === 'object' ? (body.signature as Record<string, unknown>) : null;
    if (rawSig && typeof rawSig.base64Data === 'string' && rawSig.base64Data.trim()) {
      const rawSigB64 = rawSig.base64Data.trim();
      const cleanedSig = rawSigB64.includes('base64,') ? rawSigB64.split('base64,')[1] : rawSigB64;
      const sigBuf = Buffer.from(cleanedSig, 'base64');
      if (sigBuf.length > 0 && sigBuf.length <= 2 * 1024 * 1024) {
        const sigMimeRaw = sanitizeText(rawSig.mimeType, 80).toLowerCase();
        inlineSignature = {
          fileName: path.basename(sanitizeText(rawSig.fileName, 120) || 'signature.jpg').replace(/[^a-zA-Z0-9._ -]/g, '_'),
          mimeType: sigMimeRaw === 'image/jpg' ? 'image/jpeg' : sigMimeRaw || 'image/jpeg',
          base64: cleanedSig,
          textNote: sanitizeText(rawSig.textNote, 600) || undefined,
        };
      }
    } else if (rawSig && sanitizeText(rawSig.textNote, 600)) {
      inlineSignature = {
        fileName: 'signature.txt',
        mimeType: 'text/plain',
        base64: '',
        textNote: sanitizeText(rawSig.textNote, 600),
      };
    } else if (body.useSavedSignature === true && req.authUser?.uid) {
      const saved = await loadStoredSignature([`user_${req.authUser.uid}`]);
      if (saved && (saved.base64Data || saved.textNote)) {
        inlineSignature = {
          fileName: saved.fileName || 'signature.jpg',
          mimeType: saved.mimeType || 'image/jpeg',
          base64: saved.base64Data || '',
          textNote: saved.textNote,
        };
      }
    }

    const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;
    const result = await sendServerEmail({
      to: [to],
      subject,
      text: messageText,
      fromBrand: senderBrand,
      fromEmail: isSimplyBizDomainEmail(rawFromEmail) ? rawFromEmail : undefined,
      loggedInEmail: req.authUser?.email,
      senderName: senderName || undefined,
      replyTo: replyTo || undefined,
      attachments: resolvedAttachments,
      inlineSignature,
    });

    if (!result.configured) {
      res.json({
        sent: false,
        configured: false,
        provider: 'none',
        from: result.from,
        mailtoUrl,
        attachmentCount: resolvedAttachments.length,
        signatureIncluded: Boolean(inlineSignature?.base64 || inlineSignature?.textNote),
        message:
          'Direct server email is not configured yet. Add RESEND_API_KEY (or SMTP_HOST, SMTP_USER, SMTP_PASS) and SIMPLY_BIZ_FROM_EMAIL in Vercel Environment Variables, or click "Open in Mail App" to send and log immediately.',
      });
      return;
    }

    if (!result.sent) {
      res.status(result.statusCode || 502).json({
        sent: false,
        configured: true,
        provider: result.provider,
        error: result.error || 'Email delivery failed.',
        mailtoUrl,
      });
      return;
    }

    res.json({
      sent: true,
      configured: true,
      provider: result.provider,
      messageId: result.messageId,
      from: result.from,
      attachmentCount: resolvedAttachments.length,
      signatureIncluded: Boolean(inlineSignature?.base64 || inlineSignature?.textNote),
    });
  });

  app.post('/api/notifications/stage-change', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const companyName = sanitizeText(body.companyName, 140);
    const toStage = sanitizeText(body.toStage, 80);

    if (!companyName || !toStage) {
      res.status(400).json({ error: 'Company name and destination pipeline stage are required.' });
      return;
    }

    // Pipeline status updates are now delivered exclusively as in-CRM notifications to admins (no emails sent).
    res.json({
      sent: false,
      configured: true,
      skippedEmail: true,
      inAppOnly: true,
      recipients: [],
      message: 'Stage-change alert emails are disabled; admins receive updates inside CRM notifications.',
    });
  });

  app.post('/api/communications/call', requireAuth, async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const toPhone = sanitizeText(body.toPhone, 40).replace(/[^+\d]/g, '');
    const agentPhone = sanitizeText(body.agentPhone, 40).replace(/[^+\d]/g, '');

    if (!toPhone || toPhone.length < 5) {
      res.status(400).json({ error: 'A valid client phone number is required.' });
      return;
    }

    const telUrl = `tel:${toPhone}`;
    const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
    const token = (process.env.TWILIO_AUTH_TOKEN || '').trim();
    const fromNumber = (process.env.TWILIO_FROM_NUMBER || '').trim();

    if (sid && token && fromNumber && agentPhone && agentPhone.length >= 5) {
      try {
        const twiml = `<Response><Dial callerId="${escapeXml(fromNumber)}">${escapeXml(toPhone)}</Dial></Response>`;
        const form = new URLSearchParams({
          To: agentPhone,
          From: fromNumber,
          Twiml: twiml,
        });
        const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        });
        const data = (await resp.json().catch(() => ({}))) as { sid?: string; message?: string };
        if (!resp.ok) {
          res.status(502).json({
            initiated: false,
            configured: true,
            mode: 'tel_dialer',
            telUrl,
            error: data.message || `Twilio call initiation failed (${resp.status}).`,
          });
          return;
        }
        res.json({
          initiated: true,
          configured: true,
          mode: 'twilio',
          callSid: data.sid,
          telUrl,
        });
        return;
      } catch (err) {
        res.status(502).json({
          initiated: false,
          configured: true,
          mode: 'tel_dialer',
          telUrl,
          error: err instanceof Error ? err.message : 'Twilio request failed.',
        });
        return;
      }
    }

    res.json({
      initiated: false,
      configured: Boolean(sid && token && fromNumber),
      mode: 'tel_dialer',
      telUrl,
      message: sid && token && fromNumber
        ? 'Enter your advisor phone number to bridge via Twilio, or use your device dialer.'
        : 'Using device phone dialer (add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER in Vercel to bridge calls automatically).',
    });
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

  app.post('/api/reports/export', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const allowed =
      req.authUser && req.authToken
        ? await isVerifiedSuperAdmin(req.authToken, req.authUser)
        : false;
    if (!allowed) {
      res.status(403).json({
        error: 'CSV export is restricted to Super Admins only.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 500) : [];
    const header = [
      'Lead_ID',
      'Entity',
      'Company',
      'Contact',
      'Email',
      'Phone',
      'Customer_Type',
      'Nationality',
      'Service_Required',
      'Jurisdiction',
      'Free_Zone',
      'Activity',
      'Stage',
      'Priority',
      'Temperature',
      'Quotation_Sent',
      'Quotation_AED',
      'Value_AED',
      'Salesperson',
    ];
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
            escapeCsv(r.leadCode || r.id),
            escapeCsv(r.entityName),
            escapeCsv(r.companyName),
            escapeCsv(r.contactName),
            escapeCsv(r.email),
            escapeCsv(r.phone),
            escapeCsv(r.customerType),
            escapeCsv(r.nationality),
            escapeCsv(r.serviceRequired || r.serviceType),
            escapeCsv(r.jurisdiction),
            escapeCsv(r.preferredFreeZone),
            escapeCsv(r.businessActivity),
            escapeCsv(r.stage),
            escapeCsv(r.priority),
            escapeCsv(r.leadTemperature),
            escapeCsv(r.quotationSent),
            escapeCsv(r.quotationAmountAed),
            escapeCsv(r.dealValueAed),
            escapeCsv(r.assignedToName),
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
