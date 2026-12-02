import { Timestamp } from 'firebase/firestore';

export type EntityStatus = 'active' | 'upcoming' | 'archived';

export type LeadStage =
  | 'new_lead'
  | 'contacted'
  | 'not_answered'
  | 'call_back'
  | 'lead_closed'
  | 'lead_lost';

export type DepartmentName =
  | 'Sales & Advisory'
  | 'PRO & Government'
  | 'Legal & Licensing'
  | 'Accounting & Tax';

export type TeamDepartmentName = DepartmentName | 'Executive';

export type LeadPriority = 'high' | 'medium' | 'low';

export type DocumentCategory =
  | 'passport'
  | 'emirates_id'
  | 'visa_permit'
  | 'trade_name'
  | 'initial_approval'
  | 'moa_aoa'
  | 'ejari_lease'
  | 'tax_vat'
  | 'bank_kyc';

export type DocumentStatus =
  | 'missing'
  | 'pending_review'
  | 'verified'
  | 'expiring_soon'
  | 'rejected';

export type StorageProvider = 'google_drive' | 'onedrive' | 'dropbox' | 'internal';

export type AutomationTrigger =
  | 'lead_created'
  | 'stage_changed'
  | 'doc_expiring'
  | 'followup_overdue'
  | 'deal_won';

export type AutomationAction =
  | 'send_followup'
  | 'push_alert'
  | 'sync_accounting'
  | 'provision_drive'
  | 'assign_advisor';

export type AutomationChannel = 'email' | 'whatsapp' | 'push' | 'webhook';

export type FollowUpChannel = 'email' | 'whatsapp' | 'call' | 'meeting';

export type FollowUpStatus = 'scheduled' | 'sent' | 'completed' | 'overdue';

export type IntegrationProvider =
  | 'quickbooks'
  | 'xero'
  | 'zoho_books'
  | 'google_drive'
  | 'onedrive'
  | 'dropbox'
  | 'webhook';

export type IntegrationCategory = 'accounting' | 'storage' | 'webhook';

export type IntegrationStatus = 'connected' | 'disconnected' | 'syncing' | 'error';

export type UserRole =
  | 'super_admin'
  | 'entity_manager'
  | 'sales_advisor'
  | 'pro_officer'
  | 'accountant'
  | 'viewer';

export type NotificationType = 'lead' | 'document' | 'automation' | 'sync' | 'system';

export interface BusinessEntity {
  id: string;
  name: string;
  slug: string;
  websiteUrl: string;
  tagline: string;
  jurisdictionFocus: string;
  status: EntityStatus;
  monthlyTargetAed: number;
  memberUids?: string[];
  memberEmails?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface Lead {
  id: string;
  entityId: string;
  entityName: string;
  companyName: string;
  contactName: string;
  email: string;
  phone: string;
  stage: LeadStage;
  dealValueAed: number;
  jurisdiction: string;
  serviceType: string;
  sourceChannel: string;
  assignedToUid: string;
  assignedToName: string;
  department: DepartmentName;
  priority: LeadPriority;
  nextFollowUpAt?: string;
  notes?: string;
  memberUids?: string[];
  memberEmails?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface ComplianceDocument {
  id: string;
  leadId: string;
  companyName: string;
  entityId: string;
  title: string;
  category: DocumentCategory;
  status: DocumentStatus;
  storageProvider: StorageProvider;
  storageUrl?: string;
  expiryDate?: string;
  verifiedByUid?: string;
  notes?: string;
  memberUids?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AutomationRule {
  id: string;
  name: string;
  entityId: string;
  trigger: AutomationTrigger;
  action: AutomationAction;
  channel: AutomationChannel;
  delayHours: number;
  templateText?: string;
  targetStage?: string;
  sourceFilter?: 'all' | 'google_ads' | 'organic';
  targetAssigneeUid?: string;
  targetAssigneeName?: string;
  enabled: boolean;
  executionCount: number;
  lastRunAt?: string;
  memberUids?: string[];
  memberEmails?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface FollowUpTask {
  id: string;
  leadId: string;
  companyName: string;
  entityId: string;
  channel: FollowUpChannel;
  subject: string;
  dueAt: string;
  status: FollowUpStatus;
  automated: boolean;
  assignedToUid: string;
  memberUids?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface IntegrationConnection {
  id: string;
  name: string;
  provider: IntegrationProvider;
  category: IntegrationCategory;
  entityScope: string;
  status: IntegrationStatus;
  endpointUrl?: string;
  lastSyncAt?: string;
  recordsSynced: number;
  memberUids?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface TeamDirectoryMember {
  id: string;
  displayName: string;
  role: UserRole;
  department: TeamDepartmentName;
  primaryEntityId: string;
  activeDealsCount: number;
  closedRevenueAed: number;
  conversionRatePct: number;
  avgResponseHours: number;
  docsVerifiedCount: number;
  active: boolean;
  memberUids?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface UserPrivateProfile {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  department: TeamDepartmentName;
  allowedEntityIds?: string[];
  pushEnabled: boolean;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AccessGrant {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  department: TeamDepartmentName;
  allowedEntityIds: string[];
  status: 'invited' | 'active' | 'suspended';
  userUid?: string;
  adminUids?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface PushNotificationItem {
  id: string;
  recipientUid: string;
  title: string;
  message: string;
  type: NotificationType;
  entityId: string;
  read: boolean;
  ownerId: string;
  createdAt?: Timestamp | string;
}

export const PIPELINE_STAGES: Array<{
  id: LeadStage;
  label: string;
  shortLabel: string;
  accentBar: string;
  colorClass: string;
}> = [
  { id: 'new_lead', label: 'New Lead', shortLabel: 'New Lead', accentBar: 'bg-sky-500', colorClass: 'text-sky-600 dark:text-sky-400' },
  { id: 'contacted', label: 'Contacted', shortLabel: 'Contacted', accentBar: 'bg-indigo-500', colorClass: 'text-indigo-600 dark:text-indigo-400' },
  { id: 'not_answered', label: 'Not Answered', shortLabel: 'Not Answered', accentBar: 'bg-amber-500', colorClass: 'text-amber-600 dark:text-amber-400' },
  { id: 'call_back', label: 'Call back', shortLabel: 'Call back', accentBar: 'bg-violet-500', colorClass: 'text-violet-600 dark:text-violet-400' },
  { id: 'lead_closed', label: 'Lead Closed', shortLabel: 'Lead Closed', accentBar: 'bg-emerald-500', colorClass: 'text-emerald-600 dark:text-emerald-400' },
  { id: 'lead_lost', label: 'Lead Lost', shortLabel: 'Lead Lost', accentBar: 'bg-rose-500', colorClass: 'text-rose-600 dark:text-rose-400' },
];

export function normalizeLeadStage(rawStage: string): LeadStage {
  switch (rawStage) {
    case 'new_lead':
    case 'new_inquiry':
      return 'new_lead';
    case 'contacted':
    case 'discovery_kyc':
    case 'license_processing':
      return 'contacted';
    case 'not_answered':
      return 'not_answered';
    case 'call_back':
    case 'proposal_sent':
      return 'call_back';
    case 'lead_closed':
    case 'closed_won':
      return 'lead_closed';
    case 'lead_lost':
    case 'closed_lost':
      return 'lead_lost';
    default:
      return 'new_lead';
  }
}

export function classifyLeadSource(sourceChannel: string): 'google_ads' | 'organic' {
  const lower = (sourceChannel || '').toLowerCase();
  if (lower.includes('google ads') || lower.includes('gclid') || lower.includes('cpc')) {
    return 'google_ads';
  }
  return 'organic';
}

export const DOC_CATEGORIES: Array<{ id: DocumentCategory; label: string }> = [
  { id: 'passport', label: 'Shareholder Passport' },
  { id: 'emirates_id', label: 'Emirates ID' },
  { id: 'visa_permit', label: 'UAE Residence Visa' },
  { id: 'trade_name', label: 'Trade Name Reservation' },
  { id: 'initial_approval', label: 'Initial Approval' },
  { id: 'moa_aoa', label: 'MOA / AOA Notarized' },
  { id: 'ejari_lease', label: 'Ejari / Office Lease' },
  { id: 'tax_vat', label: 'Corporate Tax / VAT' },
  { id: 'bank_kyc', label: 'Corporate Bank KYC' },
];

export const DEPARTMENTS: DepartmentName[] = [
  'Sales & Advisory',
  'PRO & Government',
  'Legal & Licensing',
  'Accounting & Tax',
];

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  entity_manager: 'Entity Manager',
  sales_advisor: 'Sales Advisor',
  pro_officer: 'PRO / Compliance Officer',
  accountant: 'Accountant',
  viewer: 'Viewer',
};

export interface RolePermissionSet {
  manageEntities: boolean;
  writeLeads: boolean;
  verifyDocuments: boolean;
  manageAutomations: boolean;
  manageIntegrations: boolean;
  manageTeamRoles: boolean;
  exportReports: boolean;
}

export const ROLE_PERMISSIONS: Record<UserRole, RolePermissionSet> = {
  super_admin: {
    manageEntities: true,
    writeLeads: true,
    verifyDocuments: true,
    manageAutomations: true,
    manageIntegrations: true,
    manageTeamRoles: true,
    exportReports: true,
  },
  entity_manager: {
    manageEntities: true,
    writeLeads: true,
    verifyDocuments: true,
    manageAutomations: true,
    manageIntegrations: true,
    manageTeamRoles: false,
    exportReports: true,
  },
  sales_advisor: {
    manageEntities: false,
    writeLeads: true,
    verifyDocuments: false,
    manageAutomations: false,
    manageIntegrations: false,
    manageTeamRoles: false,
    exportReports: true,
  },
  pro_officer: {
    manageEntities: false,
    writeLeads: true,
    verifyDocuments: true,
    manageAutomations: false,
    manageIntegrations: false,
    manageTeamRoles: false,
    exportReports: true,
  },
  accountant: {
    manageEntities: false,
    writeLeads: false,
    verifyDocuments: false,
    manageAutomations: false,
    manageIntegrations: true,
    manageTeamRoles: false,
    exportReports: true,
  },
  viewer: {
    manageEntities: false,
    writeLeads: false,
    verifyDocuments: false,
    manageAutomations: false,
    manageIntegrations: false,
    manageTeamRoles: false,
    exportReports: false,
  },
};

export const FIELD_LIMITS = {
  idRegex: /^[a-zA-Z0-9_-]+$/,
  slugRegex: /^[a-z0-9-]+$/,
  entityNameMax: 100,
  websiteUrlMax: 200,
  taglineMax: 180,
  companyNameMax: 140,
  contactNameMax: 120,
  emailMax: 160,
  phoneMax: 40,
  notesMax: 2000,
  docTitleMax: 160,
  docNotesMax: 1000,
  ruleNameMax: 140,
  templateMax: 1000,
  subjectMax: 200,
};

export function sanitizeId(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function formatAed(amount: number): string {
  return `AED ${new Intl.NumberFormat('en-AE', { maximumFractionDigits: 0 }).format(amount || 0)}`;
}

export function formatTimestamp(value: unknown): string {
  if (!value) return 'Just now';
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  return 'Just now';
}
