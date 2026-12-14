import { Timestamp } from 'firebase/firestore';

export type EntityStatus = 'active' | 'upcoming' | 'archived';

export type LeadStage =
  | 'new_lead'
  | 'contacted'
  | 'quote_sent'
  | 'paid'
  | 'docs_pending'
  | 'pre_approval'
  | 'signing'
  | 'filed_with_authority'
  | 'license_issued';

export type DepartmentName =
  | 'Sales & Advisory'
  | 'PRO & Government'
  | 'Legal & Licensing'
  | 'Accounting & Tax';

export type TeamDepartmentName = DepartmentName | 'Executive';

export type LeadPriority = 'high' | 'medium' | 'low';

export type CustomerType = 'Individual' | 'Existing Company' | 'New Business';
export type PreferredContactMethod = 'WhatsApp' | 'Phone' | 'Email';
export type PreferredContactTime = 'Morning' | 'Afternoon' | 'Evening';
export type ShareholdersCountOption = '1' | '2' | '3' | '4+';
export type VisasRequiredOption = '0' | '1' | '2' | '3' | '4+';

export type ServiceRequiredOption =
  | 'Company Formation'
  | 'Visa'
  | 'Bank Account Assistance'
  | 'Licence Renewal'
  | 'Amendments'
  | 'PRO Services'
  | 'Accounting'
  | 'Tax';

export type JurisdictionOption = 'Dubai' | 'Sharjah' | 'Abu Dhabi' | 'Other Emirates';
export type PreferredFreeZoneOption = 'IFZA' | 'Meydan' | 'SPC' | 'SHAMS' | 'RAKEZ' | 'Other';
export type BusinessActivityOption =
  | 'Consultancy'
  | 'Trading'
  | 'E-commerce'
  | 'General Trading'
  | 'IT'
  | 'Other';
export type LicenceTypeOption = 'Commercial' | 'Professional' | 'Industrial';
export type OfficeRequirementOption = 'Flexi Desk' | 'Shared Office' | 'Private Office' | 'Not Sure';
export type BankAccountRequiredOption = 'Yes' | 'No' | 'Already Have';
export type TaxRegistrationRequiredOption = 'VAT' | 'Corporate Tax' | 'Both' | 'Not Sure';
export type UrgencyOption = 'Immediate' | 'Within 7 Days' | 'Within 30 Days' | 'Researching';

export type LeadTemperature = 'Hot' | 'Warm' | 'Cold';
export type FollowUpActionOption = 'Call' | 'WhatsApp' | 'Email' | 'Meeting';
export type QuotationSentOption = 'Yes' | 'No';
export type LostReasonOption = 'Price' | 'Competitor' | 'No Response' | 'Changed Plans' | 'Other';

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

export type FollowUpChannel = 'email' | 'whatsapp' | 'call' | 'meeting' | 'document_collection';

export type FollowUpStatus = 'scheduled' | 'sent' | 'completed' | 'overdue';

export type LeadActivityType =
  | 'lead_created'
  | 'stage_changed'
  | 'field_updated'
  | 'assignee_changed'
  | 'task_added'
  | 'task_completed'
  | 'document_uploaded'
  | 'document_updated'
  | 'email_sent'
  | 'call_logged'
  | 'formation_updated'
  | 'automation_run';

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
  superAdminEmails?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface Lead {
  id: string;
  leadCode?: string;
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

  // A. Lead and customer information
  customerType?: CustomerType;
  countryOfResidence?: string;
  nationality?: string;
  preferredContactMethod?: PreferredContactMethod;
  preferredContactTime?: PreferredContactTime;
  shareholdersCount?: ShareholdersCountOption;
  visasRequired?: VisasRequiredOption;

  // B. Business requirements
  serviceRequired?: ServiceRequiredOption;
  preferredFreeZone?: PreferredFreeZoneOption;
  businessActivity?: BusinessActivityOption;
  licenceType?: LicenceTypeOption;
  officeRequirement?: OfficeRequirementOption;
  bankAccountRequired?: BankAccountRequiredOption;
  taxRegistrationRequired?: TaxRegistrationRequiredOption;
  urgency?: UrgencyOption;

  // C. Sales and follow-up information
  leadTemperature?: LeadTemperature;
  lastContactDate?: string;
  nextFollowUpAction?: FollowUpActionOption;
  quotationSent?: QuotationSentOption;
  quotationAmountAed?: number;
  expectedClosingDate?: string;
  lostReason?: LostReasonOption;

  // Company Formation section
  proposedName1?: string;
  proposedName2?: string;
  proposedName3?: string;
  shareCapitalAed?: string;
  formationStatus?: string;
  formationNotes?: string;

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
  fileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  uploadedByUid?: string;
  uploadedByName?: string;
  expiryDate?: string;
  verifiedByUid?: string;
  notes?: string;
  memberUids?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface LeadActivity {
  id: string;
  leadId: string;
  entityId: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actionType: LeadActivityType;
  summary: string;
  details?: string;
  memberUids?: string[];
  memberEmails?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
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
  assignedToName?: string;
  notes?: string;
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

export interface EmailTemplateAttachment {
  docFileId: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  storageUrl: string;
}

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  fromBrand?: string;
  attachments?: EmailTemplateAttachment[];
  createdByUid: string;
  createdByName: string;
  memberUids?: string[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export const PIPELINE_STAGES: Array<{
  id: LeadStage;
  label: string;
  shortLabel: string;
  description: string;
  accentBar: string;
  colorClass: string;
}> = [
  {
    id: 'new_lead',
    label: 'New Lead',
    shortLabel: 'New Lead',
    description: 'Received from website or manual entry.',
    accentBar: 'bg-sky-500',
    colorClass: 'text-sky-600 dark:text-sky-400',
  },
  {
    id: 'contacted',
    label: 'Contacted',
    shortLabel: 'Contacted',
    description: 'Initial conversation completed.',
    accentBar: 'bg-indigo-500',
    colorClass: 'text-indigo-600 dark:text-indigo-400',
  },
  {
    id: 'quote_sent',
    label: 'Quote Sent',
    shortLabel: 'Quote Sent',
    description: 'Proposal and setup cost estimate shared.',
    accentBar: 'bg-violet-500',
    colorClass: 'text-violet-600 dark:text-violet-400',
  },
  {
    id: 'paid',
    label: 'Paid',
    shortLabel: 'Paid',
    description: 'Client confirmed and payment received.',
    accentBar: 'bg-teal-500',
    colorClass: 'text-teal-600 dark:text-teal-400',
  },
  {
    id: 'docs_pending',
    label: 'Docs Pending',
    shortLabel: 'Docs Pending',
    description: 'Awaiting KYC, passport, or visa documents.',
    accentBar: 'bg-amber-500',
    colorClass: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'pre_approval',
    label: 'Pre-Approval',
    shortLabel: 'Pre-Approval',
    description: 'Trade name and initial approval in progress.',
    accentBar: 'bg-orange-500',
    colorClass: 'text-orange-600 dark:text-orange-400',
  },
  {
    id: 'signing',
    label: 'Signing',
    shortLabel: 'Signing',
    description: 'MOA / AOA and incorporation forms signing.',
    accentBar: 'bg-cyan-500',
    colorClass: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'filed_with_authority',
    label: 'Filed with Authority',
    shortLabel: 'Filed',
    description: 'Submitted to DED or Free Zone authority.',
    accentBar: 'bg-blue-500',
    colorClass: 'text-blue-600 dark:text-blue-400',
  },
  {
    id: 'license_issued',
    label: 'License Issued',
    shortLabel: 'License Issued',
    description: 'Trade license issued and setup complete.',
    accentBar: 'bg-emerald-500',
    colorClass: 'text-emerald-600 dark:text-emerald-400',
  },
];

export function normalizeLeadStage(rawStage: string): LeadStage {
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

export function classifyLeadSource(sourceChannel: string): 'google_ads' | 'organic' {
  const lower = (sourceChannel || '').toLowerCase();
  if (lower.includes('google ads') || lower.includes('gclid') || lower.includes('cpc')) {
    return 'google_ads';
  }
  return 'organic';
}

export const CUSTOMER_TYPE_OPTIONS: CustomerType[] = ['Individual', 'Existing Company', 'New Business'];
export const PREFERRED_CONTACT_METHOD_OPTIONS: PreferredContactMethod[] = ['WhatsApp', 'Phone', 'Email'];
export const PREFERRED_CONTACT_TIME_OPTIONS: PreferredContactTime[] = ['Morning', 'Afternoon', 'Evening'];
export const SHAREHOLDERS_COUNT_OPTIONS: ShareholdersCountOption[] = ['1', '2', '3', '4+'];
export const VISAS_REQUIRED_OPTIONS: VisasRequiredOption[] = ['0', '1', '2', '3', '4+'];

export const SERVICE_REQUIRED_OPTIONS: ServiceRequiredOption[] = [
  'Company Formation',
  'Visa',
  'Bank Account Assistance',
  'Licence Renewal',
  'Amendments',
  'PRO Services',
  'Accounting',
  'Tax',
];

export const JURISDICTION_OPTIONS: JurisdictionOption[] = [
  'Dubai',
  'Sharjah',
  'Abu Dhabi',
  'Other Emirates',
];

export const PREFERRED_FREE_ZONE_OPTIONS: PreferredFreeZoneOption[] = [
  'IFZA',
  'Meydan',
  'SPC',
  'SHAMS',
  'RAKEZ',
  'Other',
];

export const BUSINESS_ACTIVITY_OPTIONS: BusinessActivityOption[] = [
  'Consultancy',
  'Trading',
  'E-commerce',
  'General Trading',
  'IT',
  'Other',
];

export const LICENCE_TYPE_OPTIONS: LicenceTypeOption[] = ['Commercial', 'Professional', 'Industrial'];
export const OFFICE_REQUIREMENT_OPTIONS: OfficeRequirementOption[] = [
  'Flexi Desk',
  'Shared Office',
  'Private Office',
  'Not Sure',
];
export const BANK_ACCOUNT_REQUIRED_OPTIONS: BankAccountRequiredOption[] = ['Yes', 'No', 'Already Have'];
export const TAX_REGISTRATION_REQUIRED_OPTIONS: TaxRegistrationRequiredOption[] = [
  'VAT',
  'Corporate Tax',
  'Both',
  'Not Sure',
];
export const URGENCY_OPTIONS: UrgencyOption[] = [
  'Immediate',
  'Within 7 Days',
  'Within 30 Days',
  'Researching',
];
export const LEAD_TEMPERATURE_OPTIONS: LeadTemperature[] = ['Hot', 'Warm', 'Cold'];
export const FOLLOW_UP_ACTION_OPTIONS: FollowUpActionOption[] = ['Call', 'WhatsApp', 'Email', 'Meeting'];
export const QUOTATION_SENT_OPTIONS: QuotationSentOption[] = ['Yes', 'No'];
export const LOST_REASON_OPTIONS: LostReasonOption[] = [
  'Price',
  'Competitor',
  'No Response',
  'Changed Plans',
  'Other',
];

export const TASK_CHANNEL_OPTIONS: Array<{ id: FollowUpChannel; label: string }> = [
  { id: 'call', label: 'Call' },
  { id: 'email', label: 'Email' },
  { id: 'meeting', label: 'Meeting' },
  { id: 'document_collection', label: 'Document collection' },
  { id: 'whatsapp', label: 'WhatsApp' },
];

export const COUNTRY_OPTIONS: string[] = [
  'United Arab Emirates',
  'Saudi Arabia',
  'United Kingdom',
  'United States',
  'India',
  'Pakistan',
  'Egypt',
  'Jordan',
  'Lebanon',
  'Kuwait',
  'Qatar',
  'Bahrain',
  'Oman',
  'Afghanistan',
  'Albania',
  'Algeria',
  'Argentina',
  'Armenia',
  'Australia',
  'Austria',
  'Azerbaijan',
  'Bangladesh',
  'Belarus',
  'Belgium',
  'Brazil',
  'Bulgaria',
  'Canada',
  'China',
  'Colombia',
  'Croatia',
  'Cyprus',
  'Czech Republic',
  'Denmark',
  'Estonia',
  'Ethiopia',
  'Finland',
  'France',
  'Georgia',
  'Germany',
  'Ghana',
  'Greece',
  'Hong Kong',
  'Hungary',
  'Indonesia',
  'Iran',
  'Iraq',
  'Ireland',
  'Israel',
  'Italy',
  'Japan',
  'Kazakhstan',
  'Kenya',
  'Latvia',
  'Libya',
  'Lithuania',
  'Luxembourg',
  'Malaysia',
  'Maldives',
  'Malta',
  'Mauritius',
  'Mexico',
  'Morocco',
  'Nepal',
  'Netherlands',
  'New Zealand',
  'Nigeria',
  'Norway',
  'Palestine',
  'Philippines',
  'Poland',
  'Portugal',
  'Romania',
  'Russia',
  'Serbia',
  'Singapore',
  'Slovakia',
  'South Africa',
  'South Korea',
  'Spain',
  'Sri Lanka',
  'Sudan',
  'Sweden',
  'Switzerland',
  'Syria',
  'Taiwan',
  'Thailand',
  'Tunisia',
  'Turkey',
  'Ukraine',
  'Uzbekistan',
  'Vietnam',
  'Yemen',
  'Zimbabwe',
  'Other',
];

export function generateLeadCode(entityId: string, uniqueSeed?: string): string {
  const prefix =
    entityId === 'simply-biz'
      ? 'SB'
      : entityId === 'simplybiznest'
      ? 'SBN'
      : entityId === 'venturezone'
      ? 'VZ'
      : 'LD';
  const base = (uniqueSeed || `${Date.now()}${Math.floor(Math.random() * 1000)}`)
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-5)
    .toUpperCase();
  return `${prefix}-${base || Math.floor(10000 + Math.random() * 90000)}`;
}

export function resolveLeadTrackingCode(lead: {
  id: string;
  entityId: string;
  leadCode?: string;
  notes?: string;
}): string {
  const explicit = (lead.leadCode || '').trim();
  if (explicit && !/^auto$/i.test(explicit)) {
    return explicit.slice(0, 40).toUpperCase();
  }
  const refMatch = (lead.notes || '').match(/Ref:\s*([A-Za-z0-9_-]{4,40})/i);
  if (refMatch?.[1]) {
    return refMatch[1].trim().toUpperCase();
  }
  return generateLeadCode(lead.entityId, lead.id);
}

export function normalizeJurisdictionForForm(raw: string | undefined): JurisdictionOption {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('sharjah') || lower.includes('shams') || lower.includes('spc')) return 'Sharjah';
  if (lower.includes('abu dhabi') || lower.includes('adgm') || lower.includes('khalifa')) return 'Abu Dhabi';
  if (lower.includes('dubai') || lower.includes('ifza') || lower.includes('meydan') || lower.includes('dmcc') || lower.includes('difc') || lower.includes('mainland')) {
    return 'Dubai';
  }
  if (lower.includes('other') || lower.includes('rakez') || lower.includes('ajman') || lower.includes('fujairah') || lower.includes('rak')) {
    return 'Other Emirates';
  }
  return 'Dubai';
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
    exportReports: false,
  },
  sales_advisor: {
    manageEntities: false,
    writeLeads: true,
    verifyDocuments: false,
    manageAutomations: false,
    manageIntegrations: false,
    manageTeamRoles: false,
    exportReports: false,
  },
  pro_officer: {
    manageEntities: false,
    writeLeads: true,
    verifyDocuments: true,
    manageAutomations: false,
    manageIntegrations: false,
    manageTeamRoles: false,
    exportReports: false,
  },
  accountant: {
    manageEntities: false,
    writeLeads: false,
    verifyDocuments: false,
    manageAutomations: false,
    manageIntegrations: true,
    manageTeamRoles: false,
    exportReports: false,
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
  activitySummaryMax: 240,
  activityDetailsMax: 1000,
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
    return Number.isNaN(d.getTime())
      ? value
      : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  return 'Just now';
}

export function formatDateTime(value: unknown): string {
  if (!value) return 'Just now';
  let date: Date | null = null;
  if (typeof value === 'string') {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) date = d;
  } else if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    date = (value as { toDate: () => Date }).toDate();
  }
  if (!date) return 'Just now';
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
