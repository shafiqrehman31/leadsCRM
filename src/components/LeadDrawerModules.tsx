import React, { useEffect, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Download,
  ExternalLink,
  FileText,
  History,
  Image as ImageIcon,
  Mail,
  MessageSquare,
  Paperclip,
  Phone,
  PhoneCall,
  Plus,
  Send,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, getAuthBearerHeader } from '../lib/firebase';
import { logLeadActivity } from '../lib/leadActivity';
import {
  BANK_ACCOUNT_REQUIRED_OPTIONS,
  BUSINESS_ACTIVITY_OPTIONS,
  BankAccountRequiredOption,
  BusinessActivityOption,
  COUNTRY_OPTIONS,
  CUSTOMER_TYPE_OPTIONS,
  ComplianceDocument,
  CustomerType,
  DOC_CATEGORIES,
  DocumentCategory,
  DocumentStatus,
  EmailTemplate,
  EmailTemplateAttachment,
  FIELD_LIMITS,
  FOLLOW_UP_ACTION_OPTIONS,
  FollowUpActionOption,
  FollowUpChannel,
  FollowUpTask,
  JURISDICTION_OPTIONS,
  LEAD_TEMPERATURE_OPTIONS,
  LICENCE_TYPE_OPTIONS,
  LOST_REASON_OPTIONS,
  Lead,
  LeadActivity,
  LeadPriority,
  LeadTemperature,
  LicenceTypeOption,
  LostReasonOption,
  OFFICE_REQUIREMENT_OPTIONS,
  OfficeRequirementOption,
  PREFERRED_CONTACT_METHOD_OPTIONS,
  PREFERRED_CONTACT_TIME_OPTIONS,
  PREFERRED_FREE_ZONE_OPTIONS,
  PreferredContactMethod,
  PreferredContactTime,
  PreferredFreeZoneOption,
  QUOTATION_SENT_OPTIONS,
  QuotationSentOption,
  SERVICE_REQUIRED_OPTIONS,
  SHAREHOLDERS_COUNT_OPTIONS,
  ServiceRequiredOption,
  ShareholdersCountOption,
  StorageProvider,
  TASK_CHANNEL_OPTIONS,
  TAX_REGISTRATION_REQUIRED_OPTIONS,
  TaxRegistrationRequiredOption,
  TeamDirectoryMember,
  URGENCY_OPTIONS,
  UrgencyOption,
  VISAS_REQUIRED_OPTIONS,
  VisasRequiredOption,
  formatAed,
  formatDateTime,
  generateLeadCode,
  normalizeJurisdictionForForm,
  normalizeLeadStage,
} from '../types/crm';

export interface LeadTabCommonProps {
  lead: Lead;
  onLeadUpdated: (updated: Lead) => void;
  canWrite: boolean;
  isAdmin: boolean;
  locked: boolean;
  userUid: string;
  userEmail: string;
  userName: string;
  teamMembers: TeamDirectoryMember[];
  onNotify: (params: { title: string; message: string; type: 'lead' | 'automation' | 'sync' | 'document'; entityId: string }) => void;
}

const DUMMY_SALESPERSON_NAMES = new Set(['nadia haddad', 'omar farooq']);
const DUMMY_SALESPERSON_IDS = new Set(['tm_nadia_02', 'tm_omar_03', 'adv_nadia_02', 'adv_omar_03']);

function filterRealTeamMembers(members: TeamDirectoryMember[]): TeamDirectoryMember[] {
  const seen = new Set<string>();
  const result: TeamDirectoryMember[] = [];
  for (const m of members) {
    const idLower = (m.id || '').trim().toLowerCase();
    const nameLower = (m.displayName || '').trim().toLowerCase();
    if (!nameLower || DUMMY_SALESPERSON_IDS.has(idLower) || DUMMY_SALESPERSON_NAMES.has(nameLower)) continue;
    if (seen.has(nameLower)) continue;
    seen.add(nameLower);
    result.push(m);
  }
  return result;
}

// ============================================================================
// 1. DETAILS TAB (Sections A, B, C + Notes)
// ============================================================================
export const LeadDetailsFormTab: React.FC<LeadTabCommonProps> = ({
  lead,
  onLeadUpdated,
  canWrite,
  locked,
  userUid,
  userEmail,
  userName,
  teamMembers,
  onNotify,
}) => {
  const [companyName, setCompanyName] = useState(lead.companyName);
  const [contactName, setContactName] = useState(lead.contactName);
  const [email, setEmail] = useState(lead.email);
  const [phone, setPhone] = useState(lead.phone);
  const [leadCode, setLeadCode] = useState(lead.leadCode || generateLeadCode(lead.entityId, lead.id));

  // A
  const [customerType, setCustomerType] = useState<string>(lead.customerType || '');
  const [countryOfResidence, setCountryOfResidence] = useState(lead.countryOfResidence || '');
  const [nationality, setNationality] = useState(lead.nationality || '');
  const [preferredContactMethod, setPreferredContactMethod] = useState<string>(lead.preferredContactMethod || '');
  const [preferredContactTime, setPreferredContactTime] = useState<string>(lead.preferredContactTime || '');
  const [shareholdersCount, setShareholdersCount] = useState<string>(lead.shareholdersCount || '');
  const [visasRequired, setVisasRequired] = useState<string>(lead.visasRequired || '');

  // B
  const [serviceRequired, setServiceRequired] = useState<string>(lead.serviceRequired || 'Company Formation');
  const [jurisdiction, setJurisdiction] = useState<string>(
    JURISDICTION_OPTIONS.includes(lead.jurisdiction as typeof JURISDICTION_OPTIONS[number])
      ? lead.jurisdiction
      : normalizeJurisdictionForForm(lead.jurisdiction)
  );
  const [preferredFreeZone, setPreferredFreeZone] = useState<string>(lead.preferredFreeZone || '');
  const [businessActivity, setBusinessActivity] = useState<string>(lead.businessActivity || '');
  const [licenceType, setLicenceType] = useState<string>(lead.licenceType || '');
  const [officeRequirement, setOfficeRequirement] = useState<string>(lead.officeRequirement || '');
  const [bankAccountRequired, setBankAccountRequired] = useState<string>(lead.bankAccountRequired || '');
  const [taxRegistrationRequired, setTaxRegistrationRequired] = useState<string>(lead.taxRegistrationRequired || '');
  const [urgency, setUrgency] = useState<string>(lead.urgency || '');

  // C
  const [assignedToName, setAssignedToName] = useState(lead.assignedToName);
  const [priority, setPriority] = useState<LeadPriority>(lead.priority || 'medium');
  const [leadTemperature, setLeadTemperature] = useState<string>(lead.leadTemperature || '');
  const [lastContactDate, setLastContactDate] = useState(lead.lastContactDate || '');
  const [nextFollowUpAt, setNextFollowUpAt] = useState(lead.nextFollowUpAt || '');
  const [nextFollowUpAction, setNextFollowUpAction] = useState<string>(lead.nextFollowUpAction || '');
  const [quotationSent, setQuotationSent] = useState<string>(lead.quotationSent || '');
  const [quotationAmountAed, setQuotationAmountAed] = useState(
    lead.quotationAmountAed !== undefined ? String(lead.quotationAmountAed) : ''
  );
  const [dealValueAed, setDealValueAed] = useState(String(lead.dealValueAed || 0));
  const [expectedClosingDate, setExpectedClosingDate] = useState(lead.expectedClosingDate || '');
  const [lostReason, setLostReason] = useState<string>(lead.lostReason || '');
  const [notes, setNotes] = useState(lead.notes || '');
  const [saving, setSaving] = useState(false);
  const [detailsFeedback, setDetailsFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setCompanyName(lead.companyName);
    setContactName(lead.contactName);
    setEmail(lead.email);
    setPhone(lead.phone);
    setLeadCode(lead.leadCode || generateLeadCode(lead.entityId, lead.id));
    setCustomerType(lead.customerType || '');
    setCountryOfResidence(lead.countryOfResidence || '');
    setNationality(lead.nationality || '');
    setPreferredContactMethod(lead.preferredContactMethod || '');
    setPreferredContactTime(lead.preferredContactTime || '');
    setShareholdersCount(lead.shareholdersCount || '');
    setVisasRequired(lead.visasRequired || '');
    setServiceRequired(lead.serviceRequired || 'Company Formation');
    setJurisdiction(
      JURISDICTION_OPTIONS.includes(lead.jurisdiction as typeof JURISDICTION_OPTIONS[number])
        ? lead.jurisdiction
        : normalizeJurisdictionForForm(lead.jurisdiction)
    );
    setPreferredFreeZone(lead.preferredFreeZone || '');
    setBusinessActivity(lead.businessActivity || '');
    setLicenceType(lead.licenceType || '');
    setOfficeRequirement(lead.officeRequirement || '');
    setBankAccountRequired(lead.bankAccountRequired || '');
    setTaxRegistrationRequired(lead.taxRegistrationRequired || '');
    setUrgency(lead.urgency || '');
    setAssignedToName(lead.assignedToName);
    setPriority(lead.priority || 'medium');
    setLeadTemperature(lead.leadTemperature || '');
    setLastContactDate(lead.lastContactDate || '');
    setNextFollowUpAt(lead.nextFollowUpAt || '');
    setNextFollowUpAction(lead.nextFollowUpAction || '');
    setQuotationSent(lead.quotationSent || '');
    setQuotationAmountAed(lead.quotationAmountAed !== undefined ? String(lead.quotationAmountAed) : '');
    setDealValueAed(String(lead.dealValueAed || 0));
    setExpectedClosingDate(lead.expectedClosingDate || '');
    setLostReason(lead.lostReason || '');
    setNotes(lead.notes || '');
    setDetailsFeedback(null);
  }, [lead.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || locked || saving) return;
    setSaving(true);
    setDetailsFeedback(null);

    const matchedMember = teamMembers.find(
      (m) => m.displayName.trim().toLowerCase() === assignedToName.trim().toLowerCase()
    );
    const resolvedAssignedName = matchedMember?.displayName || (assignedToName || lead.assignedToName).trim();
    const candidateUid = matchedMember?.id?.replace(/^tm_/, '') || lead.assignedToUid;
    const nextAssignedUid = /^[a-zA-Z0-9_-]{2,128}$/.test(candidateUid) ? candidateUid : lead.assignedToUid;
    const nextDealValue = Math.max(0, Number(dealValueAed) || 0);
    const parsedQuote = quotationAmountAed.trim() !== '' ? Math.max(0, Number(quotationAmountAed) || 0) : undefined;

    const updatePayload: Record<string, unknown> = {
      leadCode: leadCode.trim().slice(0, 40) || generateLeadCode(lead.entityId, lead.id),
      companyName: companyName.trim().slice(0, FIELD_LIMITS.companyNameMax) || lead.companyName,
      contactName: contactName.trim().slice(0, FIELD_LIMITS.contactNameMax) || lead.contactName,
      email: email.trim().slice(0, FIELD_LIMITS.emailMax) || lead.email,
      phone: phone.trim().slice(0, FIELD_LIMITS.phoneMax) || lead.phone,
      dealValueAed: nextDealValue,
      jurisdiction: jurisdiction.trim().slice(0, 80) || 'Dubai',
      serviceType: serviceRequired || lead.serviceType || 'Company Formation',
      assignedToUid: nextAssignedUid,
      assignedToName: resolvedAssignedName.slice(0, 120),
      priority,
      nextFollowUpAt: nextFollowUpAt.slice(0, 40),
      notes: notes.slice(0, FIELD_LIMITS.notesMax),
      updatedAt: serverTimestamp(),
    };

    const assignIfSet = (key: string, val: string) => {
      if (val && val.trim()) {
        updatePayload[key] = val.trim();
      }
    };

    assignIfSet('customerType', customerType);
    assignIfSet('countryOfResidence', countryOfResidence);
    assignIfSet('nationality', nationality);
    assignIfSet('preferredContactMethod', preferredContactMethod);
    assignIfSet('preferredContactTime', preferredContactTime);
    assignIfSet('shareholdersCount', shareholdersCount);
    assignIfSet('visasRequired', visasRequired);
    assignIfSet('serviceRequired', serviceRequired);
    assignIfSet('preferredFreeZone', preferredFreeZone);
    assignIfSet('businessActivity', businessActivity);
    assignIfSet('licenceType', licenceType);
    assignIfSet('officeRequirement', officeRequirement);
    assignIfSet('bankAccountRequired', bankAccountRequired);
    assignIfSet('taxRegistrationRequired', taxRegistrationRequired);
    assignIfSet('urgency', urgency);
    assignIfSet('leadTemperature', leadTemperature);
    assignIfSet('lastContactDate', lastContactDate);
    assignIfSet('nextFollowUpAction', nextFollowUpAction);
    assignIfSet('quotationSent', quotationSent);
    assignIfSet('expectedClosingDate', expectedClosingDate);
    assignIfSet('lostReason', lostReason);
    if (parsedQuote !== undefined) {
      updatePayload.quotationAmountAed = parsedQuote;
    }

    const changedParts: string[] = [];
    if (lead.assignedToName !== updatePayload.assignedToName) {
      changedParts.push(`Salesperson: ${lead.assignedToName} -> ${updatePayload.assignedToName}`);
    }
    if (lead.dealValueAed !== nextDealValue) {
      changedParts.push(`Value: ${formatAed(lead.dealValueAed)} -> ${formatAed(nextDealValue)}`);
    }
    if ((lead.quotationSent || '') !== quotationSent && quotationSent) {
      changedParts.push(`Quotation Sent: ${quotationSent}`);
    }
    if ((lead.serviceRequired || '') !== serviceRequired && serviceRequired) {
      changedParts.push(`Service: ${serviceRequired}`);
    }
    if ((lead.leadTemperature || '') !== leadTemperature && leadTemperature) {
      changedParts.push(`Temp: ${leadTemperature}`);
    }
    if ((lead.nextFollowUpAt || '') !== nextFollowUpAt && nextFollowUpAt) {
      changedParts.push(`Next Follow-up: ${nextFollowUpAt}`);
    }

    try {
      await updateDoc(doc(db, 'leads', lead.id), updatePayload);
      const updatedLead: Lead = {
        ...lead,
        leadCode: updatePayload.leadCode as string,
        companyName: updatePayload.companyName as string,
        contactName: updatePayload.contactName as string,
        email: updatePayload.email as string,
        phone: updatePayload.phone as string,
        dealValueAed: nextDealValue,
        jurisdiction: updatePayload.jurisdiction as string,
        serviceType: updatePayload.serviceType as string,
        assignedToUid: nextAssignedUid,
        assignedToName: updatePayload.assignedToName as string,
        priority,
        nextFollowUpAt,
        notes,
        customerType: (customerType || undefined) as CustomerType | undefined,
        countryOfResidence: countryOfResidence || undefined,
        nationality: nationality || undefined,
        preferredContactMethod: (preferredContactMethod || undefined) as PreferredContactMethod | undefined,
        preferredContactTime: (preferredContactTime || undefined) as PreferredContactTime | undefined,
        shareholdersCount: (shareholdersCount || undefined) as ShareholdersCountOption | undefined,
        visasRequired: (visasRequired || undefined) as VisasRequiredOption | undefined,
        serviceRequired: (serviceRequired || undefined) as ServiceRequiredOption | undefined,
        preferredFreeZone: (preferredFreeZone || undefined) as PreferredFreeZoneOption | undefined,
        businessActivity: (businessActivity || undefined) as BusinessActivityOption | undefined,
        licenceType: (licenceType || undefined) as LicenceTypeOption | undefined,
        officeRequirement: (officeRequirement || undefined) as OfficeRequirementOption | undefined,
        bankAccountRequired: (bankAccountRequired || undefined) as BankAccountRequiredOption | undefined,
        taxRegistrationRequired: (taxRegistrationRequired || undefined) as TaxRegistrationRequiredOption | undefined,
        urgency: (urgency || undefined) as UrgencyOption | undefined,
        leadTemperature: (leadTemperature || undefined) as LeadTemperature | undefined,
        lastContactDate: lastContactDate || undefined,
        nextFollowUpAction: (nextFollowUpAction || undefined) as FollowUpActionOption | undefined,
        quotationSent: (quotationSent || undefined) as QuotationSentOption | undefined,
        quotationAmountAed: parsedQuote,
        expectedClosingDate: expectedClosingDate || undefined,
        lostReason: (lostReason || undefined) as LostReasonOption | undefined,
      };
      onLeadUpdated(updatedLead);

      await logLeadActivity({
        lead: updatedLead,
        actorUid: userUid,
        actorName: userName,
        actorEmail: userEmail,
        actionType: lead.assignedToName !== updatedLead.assignedToName ? 'assignee_changed' : 'field_updated',
        summary:
          changedParts.length > 0
            ? `Updated lead details (${changedParts[0]})`
            : 'Saved updated lead details & requirements',
        details: changedParts.join(' | ') || undefined,
      });

      Promise.resolve(
        onNotify({
          title: `Updated: ${updatedLead.companyName}`,
          message: 'Lead customer info, business requirements, and sales details saved.',
          type: 'lead',
          entityId: lead.entityId,
        })
      ).catch(() => {});

      setDetailsFeedback({
        type: 'success',
        text: 'Lead details saved to database.',
      });
    } catch (err) {
      console.error('Lead details update failed:', err);
      const msg = err instanceof Error ? err.message : String(err);
      setDetailsFeedback({
        type: 'error',
        text: `Failed saving lead details: ${msg}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const disabled = !canWrite || locked;

  return (
    <form onSubmit={handleSave} className="space-y-5">
      {/* Core Contact */}
      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Primary Contact &amp; Value
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Company / Trade Name</label>
            <input
              type="text"
              disabled={disabled}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Contact Person</label>
            <input
              type="text"
              disabled={disabled}
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Email</label>
            <input
              type="email"
              disabled={disabled}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Phone / WhatsApp</label>
            <input
              type="text"
              disabled={disabled}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* A. Lead and customer information */}
      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
          A. Lead &amp; Customer Information
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Lead ID (Auto-generated)</label>
            <input
              type="text"
              readOnly
              value={leadCode}
              className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#161E2E] text-emerald-600 dark:text-emerald-400"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Customer Type</label>
            <select
              disabled={disabled}
              value={customerType}
              onChange={(e) => setCustomerType(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {CUSTOMER_TYPE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Country of Residence</label>
            <select
              disabled={disabled}
              value={countryOfResidence}
              onChange={(e) => setCountryOfResidence(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select country...</option>
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Nationality</label>
            <select
              disabled={disabled}
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select nationality...</option>
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Preferred Contact Method</label>
            <select
              disabled={disabled}
              value={preferredContactMethod}
              onChange={(e) => setPreferredContactMethod(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {PREFERRED_CONTACT_METHOD_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Preferred Contact Time</label>
            <select
              disabled={disabled}
              value={preferredContactTime}
              onChange={(e) => setPreferredContactTime(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {PREFERRED_CONTACT_TIME_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Number of Shareholders</label>
            <select
              disabled={disabled}
              value={shareholdersCount}
              onChange={(e) => setShareholdersCount(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {SHAREHOLDERS_COUNT_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Number of Visas Required</label>
            <select
              disabled={disabled}
              value={visasRequired}
              onChange={(e) => setVisasRequired(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {VISAS_REQUIRED_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* B. Business requirements */}
      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
          B. Business Requirements (Simply Biz)
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Service Required</label>
            <select
              disabled={disabled}
              value={serviceRequired}
              onChange={(e) => setServiceRequired(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              {SERVICE_REQUIRED_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Jurisdiction</label>
            <select
              disabled={disabled}
              value={jurisdiction}
              onChange={(e) => setJurisdiction(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              {JURISDICTION_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Preferred Free Zone</label>
            <select
              disabled={disabled}
              value={preferredFreeZone}
              onChange={(e) => setPreferredFreeZone(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {PREFERRED_FREE_ZONE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Business Activity</label>
            <select
              disabled={disabled}
              value={businessActivity}
              onChange={(e) => setBusinessActivity(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {BUSINESS_ACTIVITY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Licence Type</label>
            <select
              disabled={disabled}
              value={licenceType}
              onChange={(e) => setLicenceType(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {LICENCE_TYPE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Office Requirement</label>
            <select
              disabled={disabled}
              value={officeRequirement}
              onChange={(e) => setOfficeRequirement(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {OFFICE_REQUIREMENT_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Bank Account Required</label>
            <select
              disabled={disabled}
              value={bankAccountRequired}
              onChange={(e) => setBankAccountRequired(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {BANK_ACCOUNT_REQUIRED_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Tax Registration Required</label>
            <select
              disabled={disabled}
              value={taxRegistrationRequired}
              onChange={(e) => setTaxRegistrationRequired(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {TAX_REGISTRATION_REQUIRED_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Urgency</label>
            <select
              disabled={disabled}
              value={urgency}
              onChange={(e) => setUrgency(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {URGENCY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* C. Sales & follow-up */}
      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">
          C. Sales &amp; Follow-Up Information
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Assigned Salesperson</label>
            {(() => {
              const selectableMembers = filterRealTeamMembers(teamMembers);
              const normalizedVal = assignedToName.trim().toLowerCase();
              const matchedMember = selectableMembers.find(
                (m) => m.displayName.trim().toLowerCase() === normalizedVal
              );
              const selectValue = matchedMember ? matchedMember.displayName : assignedToName;
              return (
                <select
                  disabled={disabled}
                  value={selectValue}
                  onChange={(e) => setAssignedToName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                >
                  {!matchedMember && (
                    <option value={assignedToName}>Select Salesperson...</option>
                  )}
                  {selectableMembers.map((m) => (
                    <option key={m.id} value={m.displayName}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              );
            })()}
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Lead Priority</label>
            <select
              disabled={disabled}
              value={priority}
              onChange={(e) => setPriority(e.target.value as LeadPriority)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Lead Temperature</label>
            <select
              disabled={disabled}
              value={leadTemperature}
              onChange={(e) => setLeadTemperature(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {LEAD_TEMPERATURE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Last Contact Date</label>
            <input
              type="date"
              disabled={disabled}
              value={lastContactDate}
              onChange={(e) => setLastContactDate(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Next Follow-up Date</label>
            <input
              type="date"
              disabled={disabled}
              value={nextFollowUpAt}
              onChange={(e) => setNextFollowUpAt(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Next Follow-up Action</label>
            <select
              disabled={disabled}
              value={nextFollowUpAction}
              onChange={(e) => setNextFollowUpAction(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {FOLLOW_UP_ACTION_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Quotation Sent</label>
            <select
              disabled={disabled}
              value={quotationSent}
              onChange={(e) => setQuotationSent(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">Select...</option>
              {QUOTATION_SENT_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Quotation Amount (AED)</label>
            <input
              type="number"
              min={0}
              disabled={disabled}
              value={quotationAmountAed}
              onChange={(e) => setQuotationAmountAed(e.target.value)}
              placeholder="0"
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Deal Value (AED)</label>
            <input
              type="number"
              min={0}
              disabled={disabled}
              value={dealValueAed}
              onChange={(e) => setDealValueAed(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-emerald-600 dark:text-emerald-400"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Expected Closing Date</label>
            <input
              type="date"
              disabled={disabled}
              value={expectedClosingDate}
              onChange={(e) => setExpectedClosingDate(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">
              Lost / Hold Reason
            </label>
            <select
              disabled={disabled}
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="">None / Not Lost</option>
              {LOST_REASON_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Notes */}
      <div className="space-y-1.5">
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
          Call Notes &amp; Web Attribution
        </label>
        <textarea
          rows={4}
          disabled={disabled}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
        />
      </div>

      {detailsFeedback && (
        <div
          className={`p-3 rounded-lg border text-xs font-medium ${
            detailsFeedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          {detailsFeedback.text}
        </div>
      )}

      {canWrite && (
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving || locked}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Lead Details'}
          </button>
        </div>
      )}
    </form>
  );
};

// ============================================================================
// 2. TASKS TAB (Call, Email, Meeting, Document collection, WhatsApp)
// ============================================================================
export const LeadTasksTab: React.FC<
  LeadTabCommonProps & { tasks: FollowUpTask[] }
> = ({
  lead,
  tasks,
  canWrite,
  isAdmin,
  locked,
  userUid,
  userEmail,
  userName,
  teamMembers,
  onNotify,
}) => {
  const [channel, setChannel] = useState<FollowUpChannel>('call');
  const [subject, setSubject] = useState('');
  const [dueAt, setDueAt] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  const [assigneeName, setAssigneeName] = useState(lead.assignedToName || userName || 'Advisor');
  const [taskNotes, setTaskNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);

  const leadTasks = [...tasks]
    .filter((t) => t.leadId === lead.id)
    .sort((a, b) => (a.status === 'completed' ? 1 : 0) - (b.status === 'completed' ? 1 : 0));

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || locked || !subject.trim()) return;
    setSaving(true);
    setTaskError(null);
    const fuId = `fu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const matched = teamMembers.find((m) => m.displayName === assigneeName);
    const candidateUid = matched?.id?.replace(/^tm_/, '') || lead.assignedToUid || userUid;
    const assignedToUid = /^[a-zA-Z0-9_-]{2,128}$/.test(candidateUid) ? candidateUid : userUid;
    const memberUids = Array.from(new Set([...(lead.memberUids || []), userUid, assignedToUid])).slice(0, 30);

    try {
      await setDoc(doc(db, 'followups', fuId), {
        id: fuId,
        leadId: lead.id,
        companyName: lead.companyName.slice(0, 140),
        entityId: lead.entityId,
        channel,
        subject: subject.trim().slice(0, FIELD_LIMITS.subjectMax),
        dueAt: dueAt.replace('T', ' ').slice(0, 40),
        status: 'scheduled',
        automated: false,
        assignedToUid,
        assignedToName: assigneeName.slice(0, 120),
        ...(taskNotes.trim() ? { notes: taskNotes.trim().slice(0, 1000) } : {}),
        memberUids,
        ownerId: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const chLabel = TASK_CHANNEL_OPTIONS.find((c) => c.id === channel)?.label || channel;
      await logLeadActivity({
        lead,
        actorUid: userUid,
        actorName: userName,
        actorEmail: userEmail,
        actionType: 'task_added',
        summary: `Added ${chLabel} task: ${subject.trim()}`,
        details: `Due: ${dueAt.replace('T', ' ')} · Assigned to: ${assigneeName}`,
      });

      onNotify({
        title: `Task Added: ${lead.companyName}`,
        message: `${chLabel} — ${subject.trim()}`,
        type: 'lead',
        entityId: lead.entityId,
      });

      setSubject('');
      setTaskNotes('');
    } catch (err) {
      console.error('Failed creating follow-up task:', err);
      setTaskError(`Could not add task: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTask = async (task: FollowUpTask) => {
    if (!canWrite || locked) return;
    if (task.status === 'completed' && !isAdmin) return;
    setTaskError(null);
    const nextStatus = task.status === 'completed' ? 'scheduled' : 'completed';
    try {
      await updateDoc(doc(db, 'followups', task.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await logLeadActivity({
        lead,
        actorUid: userUid,
        actorName: userName,
        actorEmail: userEmail,
        actionType: 'task_completed',
        summary:
          nextStatus === 'completed'
            ? `Completed task: ${task.subject}`
            : `Reopened task: ${task.subject}`,
      });
    } catch (err) {
      console.error('Failed updating task:', err);
      setTaskError(`Could not update task: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteTask = async (task: FollowUpTask) => {
    if (!canWrite || (!isAdmin && task.ownerId !== userUid)) return;
    setTaskError(null);
    try {
      await deleteDoc(doc(db, 'followups', task.id));
    } catch (err) {
      console.error('Failed deleting task:', err);
      setTaskError(`Could not delete task: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="space-y-5">
      {canWrite && !locked && (
        <form
          onSubmit={handleAddTask}
          className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3"
        >
          <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Add Task to Lead File
          </h4>
          {taskError && (
            <div className="p-2.5 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
              {taskError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">Task Type</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as FollowUpChannel)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
              >
                {TASK_CHANNEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">Due Date &amp; Time</label>
              <input
                type="datetime-local"
                required
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">Task Title / Action</label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Collect passport & Emirates ID copies"
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">Assignee</label>
              {(() => {
                const selectableMembers = filterRealTeamMembers(teamMembers);
                const normalizedVal = assigneeName.trim().toLowerCase();
                const matchedMember = selectableMembers.find(
                  (m) => m.displayName.trim().toLowerCase() === normalizedVal
                );
                const selectValue = matchedMember ? matchedMember.displayName : assigneeName;
                return (
                  <select
                    value={selectValue}
                    onChange={(e) => setAssigneeName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {!matchedMember && (
                      <option value={assigneeName}>Select Assignee...</option>
                    )}
                    {selectableMembers.map((m) => (
                      <option key={m.id} value={m.displayName}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                );
              })()}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={taskNotes}
              onChange={(e) => setTaskNotes(e.target.value)}
              placeholder="Optional notes or checklist items..."
              className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-60 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{saving ? 'Adding...' : 'Add Task'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2.5">
        <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          Scheduled &amp; Completed Tasks ({leadTasks.length})
        </h4>
        {leadTasks.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
            No tasks on this lead file yet. Add a Call, Email, Meeting, or Document collection task above.
          </div>
        ) : (
          leadTasks.map((t) => {
            const done = t.status === 'completed';
            const typeLabel = TASK_CHANNEL_OPTIONS.find((c) => c.id === t.channel)?.label || t.channel;
            return (
              <div
                key={t.id}
                className={`p-3 rounded-lg border flex items-start justify-between gap-3 ${
                  done
                    ? 'border-slate-200 dark:border-slate-800/60 bg-slate-50/50 dark:bg-[#0F141F]/50 opacity-75'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F141F]'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    disabled={!canWrite || locked || (done && !isAdmin)}
                    onClick={() => handleToggleTask(t)}
                    className="mt-0.5 text-emerald-600 dark:text-emerald-400 disabled:opacity-40 shrink-0"
                    title={done ? 'Completed' : 'Mark complete'}
                  >
                    {done ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                  </button>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-semibold text-sky-600 dark:text-sky-400">{typeLabel}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {t.dueAt}
                      </span>
                      {t.assignedToName && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600 dark:text-slate-300">{t.assignedToName}</span>
                        </>
                      )}
                    </div>
                    <p className={`text-xs font-medium ${done ? 'line-through text-slate-500' : 'text-slate-900 dark:text-white'}`}>
                      {t.subject}
                    </p>
                    {t.notes && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.notes}</p>
                    )}
                  </div>
                </div>

                {canWrite && (isAdmin || t.ownerId === userUid) && (
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(t)}
                    aria-label="Delete task"
                    className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 3. FORMATION & DOCUMENTS TAB (Company Formation Info + File Upload)
// ============================================================================
export const LeadFormationDocsTab: React.FC<
  LeadTabCommonProps & { documents: ComplianceDocument[] }
> = ({
  lead,
  onLeadUpdated,
  documents,
  canWrite,
  isAdmin,
  locked,
  userUid,
  userEmail,
  userName,
  onNotify,
}) => {
  // Company formation info fields
  const [proposedName1, setProposedName1] = useState(lead.proposedName1 || '');
  const [proposedName2, setProposedName2] = useState(lead.proposedName2 || '');
  const [proposedName3, setProposedName3] = useState(lead.proposedName3 || '');
  const [shareCapitalAed, setShareCapitalAed] = useState(lead.shareCapitalAed || '');
  const [formationStatus, setFormationStatus] = useState(lead.formationStatus || 'Collecting KYC Documents');
  const [formationNotes, setFormationNotes] = useState(lead.formationNotes || '');
  const [savingFormation, setSavingFormation] = useState(false);
  const [formationFeedback, setFormationFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Document upload fields
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<DocumentCategory>('passport');
  const [docStatus, setDocStatus] = useState<DocumentStatus>('pending_review');
  const [storageProvider, setStorageProvider] = useState<StorageProvider>('internal');
  const [externalUrl, setExternalUrl] = useState('');
  const [docNotes, setDocNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  useEffect(() => {
    setProposedName1(lead.proposedName1 || '');
    setProposedName2(lead.proposedName2 || '');
    setProposedName3(lead.proposedName3 || '');
    setShareCapitalAed(lead.shareCapitalAed || '');
    setFormationStatus(lead.formationStatus || 'Collecting KYC Documents');
    setFormationNotes(lead.formationNotes || '');
  }, [lead]);

  const leadDocs = documents.filter((d) => d.leadId === lead.id);

  const handleSaveFormationInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || locked) return;
    setSavingFormation(true);
    setFormationFeedback(null);
    const payload: Record<string, unknown> = {
      formationStatus: formationStatus.slice(0, 80),
      updatedAt: serverTimestamp(),
    };
    if (proposedName1.trim()) payload.proposedName1 = proposedName1.trim().slice(0, 140);
    if (proposedName2.trim()) payload.proposedName2 = proposedName2.trim().slice(0, 140);
    if (proposedName3.trim()) payload.proposedName3 = proposedName3.trim().slice(0, 140);
    if (shareCapitalAed.trim()) payload.shareCapitalAed = shareCapitalAed.trim().slice(0, 60);
    if (formationNotes.trim()) payload.formationNotes = formationNotes.trim().slice(0, 1500);

    try {
      await updateDoc(doc(db, 'leads', lead.id), payload);
      const updatedLead: Lead = {
        ...lead,
        proposedName1: proposedName1.trim() || undefined,
        proposedName2: proposedName2.trim() || undefined,
        proposedName3: proposedName3.trim() || undefined,
        shareCapitalAed: shareCapitalAed.trim() || undefined,
        formationStatus,
        formationNotes: formationNotes.trim() || undefined,
      };
      onLeadUpdated(updatedLead);

      await logLeadActivity({
        lead: updatedLead,
        actorUid: userUid,
        actorName: userName,
        actorEmail: userEmail,
        actionType: 'formation_updated',
        summary: `Updated company formation info (${formationStatus})`,
        details: [proposedName1, proposedName2, proposedName3].filter(Boolean).join(' / ') || undefined,
      });

      onNotify({
        title: `Formation Updated: ${lead.companyName}`,
        message: `Status: ${formationStatus}`,
        type: 'document',
        entityId: lead.entityId,
      });
      setFormationFeedback({ type: 'success', text: 'Formation details saved.' });
    } catch (err) {
      console.error('Formation update failed:', err);
      setFormationFeedback({
        type: 'error',
        text: `Could not save formation info: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setSavingFormation(false);
    }
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || locked) return;
    setDocError(null);
    const title =
      docTitle.trim() ||
      selectedFile?.name ||
      DOC_CATEGORIES.find((c) => c.id === docCategory)?.label ||
      'Required Document';

    setUploadingDoc(true);
    try {
      let storageUrl = externalUrl.trim().slice(0, 500);
      let fileName = selectedFile?.name.slice(0, 200);
      let mimeType = selectedFile?.type.slice(0, 120);
      let fileSizeBytes = selectedFile?.size;

      if (selectedFile) {
        if (selectedFile.size > 3 * 1024 * 1024) {
          setDocError('File exceeds 3 MB upload limit. Please compress or link Google Drive / OneDrive URL.');
          setUploadingDoc(false);
          return;
        }
        const base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read selected file.'));
          reader.readAsDataURL(selectedFile);
        });
        const headers = await getAuthBearerHeader();
        const resp = await fetch('/api/documents/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            fileName: selectedFile.name,
            mimeType: selectedFile.type || 'application/octet-stream',
            base64Data,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          storageUrl?: string;
          fileName?: string;
          mimeType?: string;
          fileSizeBytes?: number;
          error?: string;
        };
        if (!resp.ok || !data.storageUrl) {
          setDocError(data.error || 'Document file upload failed.');
          setUploadingDoc(false);
          return;
        }
        storageUrl = data.storageUrl;
        fileName = data.fileName || fileName;
        mimeType = data.mimeType || mimeType;
        fileSizeBytes = data.fileSizeBytes ?? fileSizeBytes;
      }

      const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const memberUids = Array.from(new Set([...(lead.memberUids || []), userUid])).slice(0, 30);

      await setDoc(doc(db, 'documents', docId), {
        id: docId,
        leadId: lead.id,
        companyName: lead.companyName.slice(0, 140),
        entityId: lead.entityId,
        title: title.slice(0, FIELD_LIMITS.docTitleMax),
        category: docCategory,
        status: docStatus,
        storageProvider,
        ...(storageUrl ? { storageUrl } : {}),
        ...(fileName ? { fileName } : {}),
        ...(mimeType ? { mimeType } : {}),
        ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
        uploadedByUid: userUid,
        uploadedByName: (userName || userEmail).slice(0, 120),
        ...(docNotes.trim() ? { notes: docNotes.trim().slice(0, FIELD_LIMITS.docNotesMax) } : {}),
        memberUids,
        ownerId: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logLeadActivity({
        lead,
        actorUid: userUid,
        actorName: userName,
        actorEmail: userEmail,
        actionType: 'document_uploaded',
        summary: `Uploaded document: ${title}`,
        details: `Category: ${docCategory} · Status: ${docStatus}${fileName ? ` · File: ${fileName}` : ''}`,
      });

      onNotify({
        title: `Document Uploaded: ${lead.companyName}`,
        message: title,
        type: 'document',
        entityId: lead.entityId,
      });

      setDocTitle('');
      setExternalUrl('');
      setDocNotes('');
      setSelectedFile(null);
    } catch (err) {
      console.error('Document upload save failed:', err);
      setDocError(`Could not save document: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDownloadFile = async (docItem: ComplianceDocument) => {
    if (!docItem.storageUrl) return;
    if (docItem.storageUrl.startsWith('/api/documents/file/')) {
      try {
        const headers = await getAuthBearerHeader();
        const resp = await fetch(docItem.storageUrl, { headers });
        if (!resp.ok) {
          setDocError('Uploaded file could not be downloaded (may have expired on temporary server storage).');
          return;
        }
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = docItem.fileName || `${docItem.title}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch {
        setDocError('Network error downloading file.');
      }
    } else if (/^https?:\/\//i.test(docItem.storageUrl)) {
      window.open(docItem.storageUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleUpdateDocStatus = async (docItem: ComplianceDocument, nextStatus: DocumentStatus) => {
    if (!canWrite || locked) return;
    try {
      await updateDoc(doc(db, 'documents', docItem.id), {
        status: nextStatus,
        ...(nextStatus === 'verified' ? { verifiedByUid: userUid } : {}),
        updatedAt: serverTimestamp(),
      });
      await logLeadActivity({
        lead,
        actorUid: userUid,
        actorName: userName,
        actorEmail: userEmail,
        actionType: 'document_updated',
        summary: `Marked "${docItem.title}" as ${nextStatus.replace('_', ' ')}`,
      });
    } catch (err) {
      console.error('Document status update failed:', err);
      setDocError(`Could not update document status: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteDoc = async (docItem: ComplianceDocument) => {
    if (!canWrite || (!isAdmin && docItem.ownerId !== userUid)) return;
    setDocError(null);
    try {
      await deleteDoc(doc(db, 'documents', docItem.id));
    } catch (err) {
      console.error('Document delete failed:', err);
      setDocError(`Could not delete document: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="space-y-5">
      {/* Company Formation Information */}
      <form
        onSubmit={handleSaveFormationInfo}
        className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3"
      >
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Company Formation Information
          </h4>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Proposed Trade Name 1</label>
            <input
              type="text"
              disabled={!canWrite || locked}
              value={proposedName1}
              onChange={(e) => setProposedName1(e.target.value)}
              placeholder="1st choice"
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Proposed Trade Name 2</label>
            <input
              type="text"
              disabled={!canWrite || locked}
              value={proposedName2}
              onChange={(e) => setProposedName2(e.target.value)}
              placeholder="2nd choice"
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Proposed Trade Name 3</label>
            <input
              type="text"
              disabled={!canWrite || locked}
              value={proposedName3}
              onChange={(e) => setProposedName3(e.target.value)}
              placeholder="3rd choice"
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Share Capital (AED)</label>
            <input
              type="text"
              disabled={!canWrite || locked}
              value={shareCapitalAed}
              onChange={(e) => setShareCapitalAed(e.target.value)}
              placeholder="e.g. AED 100,000 (100 shares)"
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Formation Filing Stage</label>
            <select
              disabled={!canWrite || locked}
              value={formationStatus}
              onChange={(e) => setFormationStatus(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="Collecting KYC Documents">Collecting KYC Documents</option>
              <option value="Name Reservation Submitted">Name Reservation Submitted</option>
              <option value="Initial Approval Issued">Initial Approval Issued</option>
              <option value="MOA / AOA Signing">MOA / AOA Signing</option>
              <option value="Trade License Issued">Trade License Issued</option>
              <option value="Establishment Card & Visas">Establishment Card &amp; Visas</option>
              <option value="Corporate Bank & Tax">Corporate Bank &amp; Tax</option>
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] text-slate-500 dark:text-slate-400">
            Shareholders, UBO &amp; Formation Requirements Notes
          </label>
          <textarea
            rows={2}
            disabled={!canWrite || locked}
            value={formationNotes}
            onChange={(e) => setFormationNotes(e.target.value)}
            placeholder="Shareholder split %, passport/visa details, license activity codes, special approvals..."
            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
          />
        </div>

        {formationFeedback && (
          <div
            className={`p-2.5 rounded-md border text-xs ${
              formationFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            {formationFeedback.text}
          </div>
        )}

        {canWrite && !locked && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingFormation}
              className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-60"
            >
              {savingFormation ? 'Saving...' : 'Save Formation Info'}
            </button>
          </div>
        )}
      </form>

      {/* Upload Document Form */}
      {canWrite && !locked && (
        <form
          onSubmit={handleUploadDocument}
          className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3"
        >
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
              Upload Required Documents
            </h4>
          </div>

          {docError && (
            <div className="p-2.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
              {docError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">Document Category</label>
              <select
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value as DocumentCategory)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
              >
                {DOC_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.label}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">Document Title</label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="e.g. Tariq Passport Copy (Color)"
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">Review Status</label>
              <select
                value={docStatus}
                onChange={(e) => setDocStatus(e.target.value as DocumentStatus)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
              >
                <option value="pending_review">Pending Review</option>
                <option value="verified">Verified</option>
                <option value="missing">Missing / Requested</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">Source</label>
              <select
                value={storageProvider}
                onChange={(e) => setStorageProvider(e.target.value as StorageProvider)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
              >
                <option value="internal">Upload File (CRM Vault)</option>
                <option value="google_drive">Google Drive Link</option>
                <option value="onedrive">OneDrive Link</option>
                <option value="dropbox">Dropbox Link</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                {storageProvider === 'internal' ? 'Attach File (max 3 MB)' : 'Cloud File URL'}
              </label>
              {storageProvider === 'internal' ? (
                <input
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="w-full text-[11px] text-slate-600 dark:text-slate-300 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:bg-emerald-600 file:text-white"
                />
              ) : (
                <input
                  type="url"
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                />
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={docNotes}
              onChange={(e) => setDocNotes(e.target.value)}
              placeholder="Document remarks (e.g. expiry date, attestation needed)..."
              className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={uploadingDoc}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium disabled:opacity-60 shrink-0"
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span>{uploadingDoc ? 'Uploading...' : 'Attach Document'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Documents List */}
      <div className="space-y-2.5">
        <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          Formation Documents on File ({leadDocs.length})
        </h4>
        {leadDocs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
            No documents uploaded yet. Attach Passports, Emirates ID, Trade Name reservations, or MOA copies above.
          </div>
        ) : (
          leadDocs.map((d) => {
            const catLabel = DOC_CATEGORIES.find((c) => c.id === d.category)?.label || d.category;
            return (
              <div
                key={d.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F141F] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 text-xs">
                    <FileText className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-white truncate">{d.title}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-1.5">
                    <span>{catLabel}</span>
                    {d.fileName && <span>· {d.fileName}</span>}
                    {d.uploadedByName && <span>· By {d.uploadedByName}</span>}
                  </div>
                  {d.notes && <p className="text-[11px] text-slate-500 dark:text-slate-400">{d.notes}</p>}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    disabled={!canWrite || locked}
                    value={d.status}
                    onChange={(e) => handleUpdateDocStatus(d, e.target.value as DocumentStatus)}
                    className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-800 dark:text-slate-200"
                  >
                    <option value="missing">Missing</option>
                    <option value="pending_review">Pending Review</option>
                    <option value="verified">Verified</option>
                    <option value="expiring_soon">Expiring Soon</option>
                    <option value="rejected">Rejected</option>
                  </select>

                  {d.storageUrl && (
                    <button
                      type="button"
                      onClick={() => handleDownloadFile(d)}
                      title="Download / Open Document"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-emerald-600 dark:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {d.storageUrl.startsWith('/api/') ? (
                        <Download className="w-3 h-3" />
                      ) : (
                        <ExternalLink className="w-3 h-3" />
                      )}
                      <span>Open</span>
                    </button>
                  )}

                  {canWrite && (isAdmin || d.ownerId === userUid) && (
                    <button
                      type="button"
                      onClick={() => handleDeleteDoc(d)}
                      aria-label="Delete document"
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 4. DIRECT EMAIL (WITH UPLOAD, ATTACHMENTS & TEMPLATES) & CALL TAB
// ============================================================================
interface EmailComposerAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes?: number;
  base64Data?: string;
  docFileId?: string;
  companyProfile?: boolean;
  sourceLabel: 'Upload' | 'Lead Doc' | 'Template' | 'Company Profile';
}

interface CompanyProfilePdfMeta {
  exists: boolean;
  fileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  updatedAt?: string;
  updatedByName?: string;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const cleaned = result.includes('base64,') ? result.split('base64,')[1] : result;
      if (!cleaned) {
        reject(new Error('Could not read file contents.'));
        return;
      }
      resolve(cleaned);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function formatAttachmentBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface EmailSignatureConfig {
  senderEmail?: string;
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  textNote?: string;
  updatedAt?: string;
}

function getLocalSigKey(uid: string): string {
  return `emirates_crm_email_signature_v1:${uid || 'anon'}`;
}

function loadLocalSignature(uid: string): EmailSignatureConfig | null {
  try {
    if (!uid) return null;
    const raw = localStorage.getItem(getLocalSigKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EmailSignatureConfig;
    return parsed && (parsed.base64Data || parsed.senderEmail || parsed.textNote) ? parsed : null;
  } catch {
    return null;
  }
}

function saveLocalSignature(uid: string, sig: EmailSignatureConfig | null) {
  try {
    if (!uid) return;
    if (!sig || (!sig.base64Data && !sig.senderEmail && !sig.textNote)) {
      localStorage.removeItem(getLocalSigKey(uid));
      return;
    }
    localStorage.setItem(getLocalSigKey(uid), JSON.stringify(sig));
  } catch {
    // Ignore storage quota errors
  }
}

function isSimplyBizEmailInput(val: string): boolean {
  return /^[a-zA-Z0-9._+-]+@simply-biz\.com$/i.test((val || '').trim());
}

async function prepareSignatureImage(file: File): Promise<{
  fileName: string;
  mimeType: string;
  base64Data: string;
}> {
  const rawBase64 = await readFileAsBase64(file);
  const rawMime = (file.type || 'image/jpeg').toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type || 'image/jpeg';

  // Keep small JPGs as-is; optimize large images via canvas so email + storage stay fast & reliable
  if (file.size <= 380 * 1024 && rawMime === 'image/jpeg') {
    return {
      fileName: file.name,
      mimeType: 'image/jpeg',
      base64Data: rawBase64,
    };
  }

  try {
    const dataUrl = `data:${rawMime};base64,${rawBase64}`;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file.'));
      el.src = dataUrl;
    });

    const maxWidth = 720;
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { fileName: file.name, mimeType: rawMime, base64Data: rawBase64 };
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const outUrl = canvas.toDataURL('image/jpeg', 0.88);
    const outB64 = outUrl.includes('base64,') ? outUrl.split('base64,')[1] : outUrl;
    const jpgName = file.name.replace(/\.(png|webp|gif|jpeg|jpg)$/i, '') + '.jpg';
    return {
      fileName: jpgName,
      mimeType: 'image/jpeg',
      base64Data: outB64,
    };
  } catch {
    return { fileName: file.name, mimeType: rawMime, base64Data: rawBase64 };
  }
}

export const LeadCommsTab: React.FC<
  LeadTabCommonProps & {
    documents?: ComplianceDocument[];
    emailTemplates?: EmailTemplate[];
  }
> = ({
  lead,
  onLeadUpdated,
  documents = [],
  emailTemplates = [],
  canWrite,
  isAdmin,
  locked,
  userUid,
  userEmail,
  userName,
  onNotify,
}) => {
  const [commStatus, setCommStatus] = useState<{
    emailConfigured: boolean;
    emailProvider: string;
    defaultFromEmail: string;
    callConfigured: boolean;
  } | null>(null);

  // All pipeline leads (venturezoneuae.com, simplybiznest.com, simply-biz.com) always send from simply-biz.com
  const defaultBrandFromLead = 'Simply Biz';
  const leadInquirySourceName =
    lead.entityId === 'simplybiznest'
      ? 'SimplyBizNest'
      : lead.entityId === 'venturezone'
      ? 'VentureZone UAE'
      : 'Simply Biz';

  const initialLocalSig = loadLocalSignature(userUid);
  const loggedInSimplyBizEmail = isSimplyBizEmailInput(userEmail) ? userEmail.trim().toLowerCase() : '';
  const initialResolvedSender =
    loggedInSimplyBizEmail && (!initialLocalSig?.senderEmail || initialLocalSig.senderEmail === 'info@simply-biz.com')
      ? loggedInSimplyBizEmail
      : initialLocalSig?.senderEmail || loggedInSimplyBizEmail || 'info@simply-biz.com';

  const [fromBrand, setFromBrand] = useState(defaultBrandFromLead);
  const [senderEmail, setSenderEmail] = useState<string>(initialResolvedSender);
  const [toEmail, setToEmail] = useState(lead.email);
  const [subject, setSubject] = useState(
    `${lead.leadCode ? `[${lead.leadCode}] ` : ''}UAE Company Setup Proposal — ${lead.companyName}`
  );
  const [body, setBody] = useState(
    `Dear ${lead.contactName},\n\nThank you for connecting with ${leadInquirySourceName} regarding ${lead.serviceRequired || lead.serviceType || 'your UAE business setup'} in ${lead.jurisdiction}.\n\nPlease find our initial consultation notes and let us know a convenient time to finalize your setup requirements.\n\nBest regards,\n${userName || 'Advisory Team'}\nSimply Biz Corporate Services`
  );

  // Email Signature state (JPG/image + optional note)
  const [signatureConfig, setSignatureConfig] = useState<EmailSignatureConfig | null>(initialLocalSig);
  const [includeSignature, setIncludeSignature] = useState<boolean>(
    Boolean(initialLocalSig?.base64Data || initialLocalSig?.textNote)
  );
  const [uploadingSignature, setUploadingSignature] = useState(false);
  const [signatureFeedback, setSignatureFeedback] = useState<string | null>(null);

  // Direct email attachments state
  const [attachments, setAttachments] = useState<EmailComposerAttachment[]>([]);
  const [saveUploadsToLeadDocs, setSaveUploadsToLeadDocs] = useState(true);
  const [uploadingEmailFile, setUploadingEmailFile] = useState(false);

  // Company Profile PDF (shared Company Proposal) state
  const [companyProfileMeta, setCompanyProfileMeta] = useState<CompanyProfilePdfMeta | null>(null);
  const [uploadingCompanyProfile, setUploadingCompanyProfile] = useState(false);
  const [downloadingCompanyProfile, setDownloadingCompanyProfile] = useState(false);
  const [companyProfileFeedback, setCompanyProfileFeedback] = useState<string | null>(null);

  // Custom Email Template builder state
  const [showAddTemplate, setShowAddTemplate] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplBrand, setTplBrand] = useState(defaultBrandFromLead);
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplAttachments, setTplAttachments] = useState<EmailTemplateAttachment[]>([]);
  const [uploadingTplFile, setUploadingTplFile] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);

  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
    mailtoUrl?: string;
  } | null>(null);

  // Call state
  const [agentPhone, setAgentPhone] = useState('');
  const [callOutcome, setCallOutcome] = useState('Answered — Discussed Requirements');
  const [callDurationMin, setCallDurationMin] = useState('5');
  const [callNotes, setCallNotes] = useState('');
  const [calling, setCalling] = useState(false);
  const [callFeedback, setCallFeedback] = useState<string | null>(null);

  useEffect(() => {
    setFromBrand('Simply Biz');
    setToEmail(lead.email);
    setSubject(`${lead.leadCode ? `[${lead.leadCode}] ` : ''}UAE Company Setup — ${lead.companyName}`);
    const srcName =
      lead.entityId === 'simplybiznest'
        ? 'SimplyBizNest'
        : lead.entityId === 'venturezone'
        ? 'VentureZone UAE'
        : 'Simply Biz';
    setBody(
      `Dear ${lead.contactName},\n\nThank you for connecting with ${srcName} regarding ${lead.serviceRequired || lead.serviceType || 'your UAE business setup'} in ${lead.jurisdiction}.\n\nPlease find our initial consultation notes and let us know a convenient time to finalize your setup requirements.\n\nBest regards,\n${userName || 'Advisory Team'}\nSimply Biz Corporate Services`
    );
    setAttachments([]);
    setEmailFeedback(null);
  }, [lead.id]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await getAuthBearerHeader();
        const [statusResp, sigResp, profileResp] = await Promise.all([
          fetch('/api/communications/status', { headers }),
          fetch('/api/communications/signature', { headers }),
          fetch('/api/communications/company-profile', { headers }),
        ]);

        let serverDefaultFrom = 'info@simply-biz.com';
        if (statusResp.ok && active) {
          const statusData = (await statusResp.json()) as {
            emailConfigured: boolean;
            emailProvider: string;
            defaultFromEmail: string;
            callConfigured: boolean;
          };
          setCommStatus(statusData);
          if (statusData.defaultFromEmail && isSimplyBizEmailInput(statusData.defaultFromEmail)) {
            serverDefaultFrom = statusData.defaultFromEmail;
          }
        }

        if (sigResp.ok && active) {
          const sigData = (await sigResp.json()) as { signature?: EmailSignatureConfig | null };
          const currentLoggedInSb = isSimplyBizEmailInput(userEmail) ? userEmail.trim().toLowerCase() : '';
          if (sigData.signature && (sigData.signature.base64Data || sigData.signature.senderEmail || sigData.signature.textNote)) {
            setSignatureConfig(sigData.signature);
            saveLocalSignature(userUid, sigData.signature);
            if (sigData.signature.base64Data || sigData.signature.textNote) {
              setIncludeSignature(true);
            }
            const savedEmail = sigData.signature.senderEmail?.trim().toLowerCase() || '';
            if (currentLoggedInSb && (!savedEmail || savedEmail === 'info@simply-biz.com')) {
              setSenderEmail(currentLoggedInSb);
            } else if (savedEmail && isSimplyBizEmailInput(savedEmail)) {
              setSenderEmail(savedEmail);
            }
          } else {
            const localSaved = loadLocalSignature(userUid)?.senderEmail?.trim().toLowerCase() || '';
            if (currentLoggedInSb && (!localSaved || localSaved === 'info@simply-biz.com')) {
              setSenderEmail(currentLoggedInSb);
            } else if (!localSaved) {
              setSenderEmail(serverDefaultFrom);
            }
          }
        }

        if (profileResp.ok && active) {
          const profileData = (await profileResp.json()) as CompanyProfilePdfMeta;
          setCompanyProfileMeta(profileData);
        }
      } catch {
        // Ignore non-fatal status/signature/profile load failure
      }
    })();
    return () => {
      active = false;
    };
  }, [userUid, userEmail]);

  const leadVaultDocs = documents.filter(
    (d) => d.leadId === lead.id && typeof d.storageUrl === 'string' && d.storageUrl.startsWith('/api/documents/file/')
  );

  const substitutePlaceholders = (raw: string): string => {
    const code = lead.leadCode || generateLeadCode(lead.entityId, lead.id);
    return raw
      .replace(/\{\{\s*contactName\s*\}\}/gi, lead.contactName || 'Client')
      .replace(/\{\{\s*companyName\s*\}\}/gi, lead.companyName || '')
      .replace(/\{\{\s*leadCode\s*\}\}/gi, code)
      .replace(/\{\{\s*service\s*\}\}/gi, lead.serviceRequired || lead.serviceType || 'Company Formation')
      .replace(/\{\{\s*jurisdiction\s*\}\}/gi, lead.jurisdiction || 'UAE')
      .replace(/\{\{\s*entityName\s*\}\}/gi, lead.entityName || fromBrand);
  };

  const applyTemplate = (kind: 'proposal' | 'docs' | 'followup') => {
    if (kind === 'proposal') {
      setSubject(`${lead.leadCode ? `[${lead.leadCode}] ` : ''}Business Setup Quotation — ${lead.companyName}`);
      setBody(
        `Dear ${lead.contactName},\n\nFollowing our discussion with ${fromBrand}, here is your tailored setup summary:\n• Service: ${lead.serviceRequired || lead.serviceType}\n• Jurisdiction: ${lead.jurisdiction}${lead.preferredFreeZone ? ` (${lead.preferredFreeZone})` : ''}\n• Visas Required: ${lead.visasRequired || 'TBD'}\n• Estimated Package: ${formatAed(lead.quotationAmountAed || lead.dealValueAed)}\n\nReply to this email or WhatsApp us so we can reserve your trade name right away.\n\nWarm regards,\n${userName || 'Advisory Team'}\n${fromBrand}`
      );
    } else if (kind === 'docs') {
      setSubject(`${lead.leadCode ? `[${lead.leadCode}] ` : ''}Required Documents Checklist — ${fromBrand}`);
      setBody(
        `Dear ${lead.contactName},\n\nTo proceed with your ${lead.companyName} formation via ${fromBrand}, please reply with clear copies of:\n1. Shareholder Passport (valid 6+ months)\n2. UAE Visa / Entry Stamp & Emirates ID (if resident)\n3. Passport-size photo (white background)\n4. 3 Proposed Company Trade Names\n\nBest regards,\n${userName || 'PRO Team'}\n${fromBrand}`
      );
    } else {
      setSubject(`Following up on your UAE setup inquiry — ${lead.companyName}`);
      setBody(
        `Dear ${lead.contactName},\n\nChecking in from ${fromBrand} regarding your ${lead.serviceRequired || 'Company Formation'} inquiry. Would you like to schedule a quick 10-minute call this week?\n\nBest regards,\n${userName || 'Advisory Team'}\n${fromBrand}`
      );
    }
  };

  const applyCustomTemplate = (tpl: EmailTemplate) => {
    // Keep sending identity under simply-biz.com even if a template mentions another entity
    setFromBrand('Simply Biz');
    setSubject(substitutePlaceholders(tpl.subject));
    setBody(substitutePlaceholders(tpl.body));

    if (tpl.attachments && tpl.attachments.length > 0) {
      setAttachments((prev) => {
        const next = [...prev];
        for (const att of tpl.attachments || []) {
          if (next.length >= 5) break;
          if (next.some((item) => item.docFileId && item.docFileId === att.docFileId)) continue;
          next.push({
            id: `tpl_att_${att.docFileId}`,
            fileName: att.fileName,
            mimeType: att.mimeType,
            fileSizeBytes: att.fileSizeBytes,
            docFileId: att.docFileId,
            sourceLabel: 'Template',
          });
        }
        return next;
      });
    }
  };

  const persistSignatureConfig = async (nextSig: EmailSignatureConfig | null) => {
    saveLocalSignature(userUid, nextSig);
    setSignatureConfig(nextSig);
    try {
      const headers = await getAuthBearerHeader();
      if (!nextSig || (!nextSig.base64Data && !nextSig.senderEmail && !nextSig.textNote)) {
        await fetch('/api/communications/signature', {
          method: 'DELETE',
          headers,
        });
        return;
      }
      await fetch('/api/communications/signature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          ...nextSig,
          shareWithTeam: false,
        }),
      });
    } catch {
      // Local persistence already succeeded
    }
  };

  const handleUploadSignatureImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validMime = /^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type) || /\.(jpg|jpeg|png|webp|gif)$/i.test(file.name);
    if (!validMime) {
      setSignatureFeedback('Please select a JPG, PNG, or WebP signature image.');
      return;
    }
    if (file.size === 0 || file.size > 3 * 1024 * 1024) {
      setSignatureFeedback('Signature image must be under 3 MB.');
      return;
    }

    setUploadingSignature(true);
    setSignatureFeedback(null);
    try {
      const prepared = await prepareSignatureImage(file);
      const cleanSender = isSimplyBizEmailInput(senderEmail) ? senderEmail.trim().toLowerCase() : undefined;
      const nextSig: EmailSignatureConfig = {
        ...signatureConfig,
        senderEmail: cleanSender || signatureConfig?.senderEmail,
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        base64Data: prepared.base64Data,
        updatedAt: new Date().toISOString(),
      };
      await persistSignatureConfig(nextSig);
      setIncludeSignature(true);
      setSignatureFeedback(`Signature "${prepared.fileName}" uploaded and saved for outgoing emails.`);
    } catch (err) {
      setSignatureFeedback(err instanceof Error ? err.message : 'Unable to process signature image.');
    } finally {
      setUploadingSignature(false);
    }
  };

  const handleRemoveSignatureImage = async () => {
    setSignatureFeedback(null);
    const cleanSender = isSimplyBizEmailInput(senderEmail) ? senderEmail.trim().toLowerCase() : undefined;
    const nextSig: EmailSignatureConfig | null =
      cleanSender || signatureConfig?.textNote
        ? {
            senderEmail: cleanSender,
            textNote: signatureConfig?.textNote,
            updatedAt: new Date().toISOString(),
          }
        : null;
    await persistSignatureConfig(nextSig);
    setIncludeSignature(Boolean(nextSig?.textNote));
    setSignatureFeedback('Uploaded signature image removed.');
  };

  const handleSenderEmailBlur = async () => {
    const clean = senderEmail.trim().toLowerCase();
    if (!clean) {
      const fallback = commStatus?.defaultFromEmail || 'info@simply-biz.com';
      setSenderEmail(fallback);
      return;
    }
    if (!isSimplyBizEmailInput(clean)) {
      setSignatureFeedback('Sender email must end with @simply-biz.com (e.g. ali.dabran@simply-biz.com).');
      return;
    }
    setSignatureFeedback(null);
    const nextSig: EmailSignatureConfig = {
      ...signatureConfig,
      senderEmail: clean,
      updatedAt: new Date().toISOString(),
    };
    await persistSignatureConfig(nextSig);
  };

  const isCompanyProfileAttached = attachments.some(
    (att) => att.companyProfile === true || att.docFileId === 'company_profile_pdf'
  );

  const handleToggleCompanyProfileAttachment = () => {
    if (!companyProfileMeta?.exists || !companyProfileMeta.fileName) return;
    setCompanyProfileFeedback(null);
    if (isCompanyProfileAttached) {
      setAttachments((prev) =>
        prev.filter((att) => !(att.companyProfile === true || att.docFileId === 'company_profile_pdf'))
      );
      return;
    }
    if (attachments.length >= 5) {
      setEmailFeedback({ type: 'info', text: 'Maximum 5 attachments allowed per email.' });
      return;
    }
    setAttachments((prev) => [
      ...prev,
      {
        id: 'company_profile_pdf',
        docFileId: 'company_profile_pdf',
        companyProfile: true,
        fileName: companyProfileMeta.fileName || 'SimplyBiz-Company-Profile.pdf',
        mimeType: companyProfileMeta.mimeType || 'application/pdf',
        fileSizeBytes: companyProfileMeta.fileSizeBytes,
        sourceLabel: 'Company Profile',
      },
    ]);
  };

  const handleUploadCompanyProfilePdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      setCompanyProfileFeedback('Please select a PDF file (.pdf) for the Company Profile.');
      return;
    }
    const maxBytes = Math.floor(3.2 * 1024 * 1024);
    if (file.size === 0 || file.size > maxBytes) {
      setCompanyProfileFeedback('Company Profile PDF must be under 3.2 MB.');
      return;
    }

    setUploadingCompanyProfile(true);
    setCompanyProfileFeedback(null);
    try {
      const base64Data = await readFileAsBase64(file);
      const headers = await getAuthBearerHeader();
      const resp = await fetch('/api/communications/company-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: 'application/pdf',
          base64Data,
          updatedByName: userName || userEmail || 'Admin',
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        saved?: boolean;
        profile?: CompanyProfilePdfMeta;
        error?: string;
      };
      if (!resp.ok || !data.profile) {
        setCompanyProfileFeedback(data.error || 'Could not upload Company Profile PDF.');
        return;
      }
      setCompanyProfileMeta(data.profile);
      setCompanyProfileFeedback(`"${data.profile.fileName}" saved and ready to attach to client proposals.`);

      // Automatically attach or update the attachment in current email draft
      setAttachments((prev) => {
        const withoutOld = prev.filter((att) => !(att.companyProfile === true || att.docFileId === 'company_profile_pdf'));
        if (withoutOld.length >= 5) return withoutOld;
        return [
          ...withoutOld,
          {
            id: 'company_profile_pdf',
            docFileId: 'company_profile_pdf',
            companyProfile: true,
            fileName: data.profile!.fileName || file.name,
            mimeType: 'application/pdf',
            fileSizeBytes: data.profile!.fileSizeBytes || file.size,
            sourceLabel: 'Company Profile',
          },
        ];
      });
    } catch (err) {
      setCompanyProfileFeedback(err instanceof Error ? err.message : 'Unable to upload Company Profile PDF.');
    } finally {
      setUploadingCompanyProfile(false);
    }
  };

  const handleDownloadCompanyProfilePdf = async () => {
    if (!companyProfileMeta?.exists) return;
    setDownloadingCompanyProfile(true);
    setCompanyProfileFeedback(null);
    try {
      const headers = await getAuthBearerHeader();
      const resp = await fetch('/api/communications/company-profile/file', { headers });
      if (!resp.ok) {
        setCompanyProfileFeedback('Company Profile PDF could not be downloaded from server.');
        return;
      }
      const blob = await resp.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = companyProfileMeta.fileName || 'SimplyBiz-Company-Profile.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      setCompanyProfileFeedback('Failed to download Company Profile PDF.');
    } finally {
      setDownloadingCompanyProfile(false);
    }
  };

  const handleRemoveCompanyProfilePdf = async () => {
    setCompanyProfileFeedback(null);
    try {
      const headers = await getAuthBearerHeader();
      const resp = await fetch('/api/communications/company-profile', {
        method: 'DELETE',
        headers,
      });
      if (resp.ok) {
        setCompanyProfileMeta({ exists: false });
        setAttachments((prev) =>
          prev.filter((att) => !(att.companyProfile === true || att.docFileId === 'company_profile_pdf'))
        );
        setCompanyProfileFeedback('Company Profile PDF removed.');
      }
    } catch {
      setCompanyProfileFeedback('Could not remove Company Profile PDF.');
    }
  };

  const handleUploadEmailAttachments = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploadingEmailFile(true);
    setEmailFeedback(null);
    try {
      const headers = await getAuthBearerHeader();
      const added: EmailComposerAttachment[] = [];

      for (const file of files) {
        if (attachments.length + added.length >= 5) {
          setEmailFeedback({ type: 'info', text: 'Maximum 5 attachments allowed per email.' });
          break;
        }
        if (file.size === 0 || file.size > 3 * 1024 * 1024) {
          setEmailFeedback({
            type: 'error',
            text: `"${file.name}" exceeds the 3 MB per-file attachment limit.`,
          });
          continue;
        }

        const base64Data = await readFileAsBase64(file);
        let docFileId: string | undefined;

        if (saveUploadsToLeadDocs && !locked) {
          const uploadResp = await fetch('/api/documents/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({
              fileName: file.name,
              mimeType: file.type || 'application/octet-stream',
              base64Data,
            }),
          });
          if (uploadResp.ok) {
            const up = (await uploadResp.json()) as {
              docFileId: string;
              fileName: string;
              mimeType: string;
              fileSizeBytes: number;
              storageUrl: string;
            };
            docFileId = up.docFileId;
            const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            await setDoc(doc(db, 'documents', docId), {
              id: docId,
              leadId: lead.id,
              companyName: lead.companyName,
              entityId: lead.entityId,
              title: file.name.slice(0, 160),
              category: 'trade_name',
              status: 'pending_review',
              storageProvider: 'internal',
              storageUrl: up.storageUrl,
              fileName: up.fileName,
              mimeType: up.mimeType,
              fileSizeBytes: up.fileSizeBytes,
              uploadedByUid: userUid,
              uploadedByName: userName,
              notes: 'Uploaded & attached via Direct Email composer',
              memberUids: lead.memberUids || [userUid],
              ownerId: userUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }

        added.push({
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSizeBytes: file.size,
          base64Data,
          docFileId,
          sourceLabel: 'Upload',
        });
      }

      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added].slice(0, 5));
      }
    } catch (err) {
      setEmailFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to attach file.',
      });
    } finally {
      setUploadingEmailFile(false);
    }
  };

  const handleAttachExistingLeadDoc = (docId: string) => {
    if (!docId) return;
    const found = leadVaultDocs.find((d) => d.id === docId);
    if (!found || !found.storageUrl) return;
    const docFileId = found.storageUrl.split('/').pop() || '';
    if (!docFileId) return;

    if (attachments.length >= 5) {
      setEmailFeedback({ type: 'info', text: 'Maximum 5 attachments allowed per email.' });
      return;
    }
    if (attachments.some((a) => a.docFileId === docFileId)) return;

    setAttachments((prev) => [
      ...prev,
      {
        id: `doc_att_${found.id}`,
        fileName: found.fileName || found.title,
        mimeType: found.mimeType || 'application/octet-stream',
        fileSizeBytes: found.fileSizeBytes,
        docFileId,
        sourceLabel: 'Lead Doc',
      },
    ]);
  };

  const handleUploadTemplateAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploadingTplFile(true);
    setTemplateError(null);
    try {
      const headers = await getAuthBearerHeader();
      const uploaded: EmailTemplateAttachment[] = [];
      for (const file of files) {
        if (tplAttachments.length + uploaded.length >= 5) {
          setTemplateError('Maximum 5 attachments allowed per template.');
          break;
        }
        if (file.size === 0 || file.size > 3 * 1024 * 1024) {
          setTemplateError(`"${file.name}" exceeds the 3 MB per-file limit.`);
          continue;
        }
        const base64Data = await readFileAsBase64(file);
        const resp = await fetch('/api/documents/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            base64Data,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          docFileId?: string;
          fileName?: string;
          mimeType?: string;
          fileSizeBytes?: number;
          storageUrl?: string;
          error?: string;
        };
        if (!resp.ok || !data.docFileId || !data.storageUrl) {
          setTemplateError(data.error || `Failed to upload "${file.name}".`);
          continue;
        }
        uploaded.push({
          docFileId: data.docFileId,
          fileName: data.fileName || file.name,
          mimeType: data.mimeType || file.type || 'application/octet-stream',
          fileSizeBytes: data.fileSizeBytes ?? file.size,
          storageUrl: data.storageUrl,
        });
      }
      if (uploaded.length > 0) {
        setTplAttachments((prev) => [...prev, ...uploaded].slice(0, 5));
      }
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : 'Unable to upload template attachment.');
    } finally {
      setUploadingTplFile(false);
    }
  };

  const openNewTemplateEditor = () => {
    setEditingTemplateId(null);
    setTplName('');
    setTplBrand(fromBrand);
    setTplSubject(subject);
    setTplBody(body);
    setTplAttachments([]);
    setTemplateError(null);
    setShowAddTemplate(true);
  };

  const openEditTemplateEditor = (tpl: EmailTemplate) => {
    setEditingTemplateId(tpl.id);
    setTplName(tpl.name);
    setTplBrand(tpl.fromBrand || fromBrand);
    setTplSubject(tpl.subject);
    setTplBody(tpl.body);
    setTplAttachments(tpl.attachments || []);
    setTemplateError(null);
    setShowAddTemplate(true);
  };

  const handleSaveTemplate = async () => {
    if (!canWrite) return;
    const cleanName = tplName.trim();
    const cleanSubject = tplSubject.trim();
    const cleanBody = tplBody.trim();
    if (cleanName.length < 2 || cleanSubject.length < 2 || cleanBody.length < 2) {
      setTemplateError('Template name, subject, and message body must each be at least 2 characters.');
      return;
    }

    setSavingTemplate(true);
    setTemplateError(null);
    try {
      const normalizedAttachments: EmailTemplateAttachment[] = tplAttachments.slice(0, 5).map((a) => ({
        docFileId: a.docFileId,
        fileName: a.fileName,
        mimeType: a.mimeType,
        fileSizeBytes: a.fileSizeBytes,
        storageUrl: a.storageUrl,
      }));

      if (editingTemplateId) {
        await updateDoc(doc(db, 'email_templates', editingTemplateId), {
          name: cleanName.slice(0, 100),
          subject: cleanSubject.slice(0, 240),
          body: cleanBody.slice(0, 8000),
          fromBrand: tplBrand.slice(0, 80),
          attachments: normalizedAttachments,
          updatedAt: serverTimestamp(),
        });
      } else {
        const templateId = `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'email_templates', templateId), {
          id: templateId,
          name: cleanName.slice(0, 100),
          subject: cleanSubject.slice(0, 240),
          body: cleanBody.slice(0, 8000),
          fromBrand: tplBrand.slice(0, 80),
          attachments: normalizedAttachments,
          createdByUid: userUid,
          createdByName: (userName || userEmail || 'Team Member').slice(0, 120),
          memberUids: [userUid],
          ownerId: userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      setShowAddTemplate(false);
      setEditingTemplateId(null);
      setEmailFeedback({
        type: 'success',
        text: `Template "${cleanName}" saved${normalizedAttachments.length > 0 ? ` with ${normalizedAttachments.length} attachment(s)` : ''}.`,
      });
    } catch (err) {
      setTemplateError(err instanceof Error ? err.message : 'Unable to save template to Firebase.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (tpl: EmailTemplate) => {
    if (!canWrite) return;
    try {
      await deleteDoc(doc(db, 'email_templates', tpl.id));
    } catch (err) {
      setEmailFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete template.',
      });
    }
  };

  const markLastContactToday = async () => {
    const today = new Date().toISOString().slice(0, 10);
    try {
      await updateDoc(doc(db, 'leads', lead.id), {
        lastContactDate: today,
        updatedAt: serverTimestamp(),
      });
      onLeadUpdated({ ...lead, lastContactDate: today });
    } catch {
      // Non-blocking
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const cleanSender = senderEmail.trim().toLowerCase();
    if (cleanSender && !isSimplyBizEmailInput(cleanSender)) {
      setEmailFeedback({
        type: 'error',
        text: 'Pipeline emails must be sent from a @simply-biz.com address (e.g. ali.dabran@simply-biz.com or info@simply-biz.com).',
      });
      return;
    }

    setSendingEmail(true);
    setEmailFeedback(null);

    const activeSignature =
      includeSignature && signatureConfig && (signatureConfig.base64Data || signatureConfig.textNote)
        ? {
            fileName: signatureConfig.fileName || 'signature.jpg',
            mimeType: signatureConfig.mimeType || 'image/jpeg',
            base64Data: signatureConfig.base64Data,
            textNote: signatureConfig.textNote,
          }
        : undefined;

    try {
      const headers = await getAuthBearerHeader();
      const resp = await fetch('/api/communications/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          to: toEmail.trim(),
          subject: subject.trim(),
          body,
          fromBrand,
          fromEmail: cleanSender || undefined,
          senderName: userName || undefined,
          replyTo: cleanSender || userEmail,
          useSavedSignature: includeSignature,
          signature: activeSignature,
          attachments: attachments.map((att) => ({
            docFileId: att.docFileId,
            companyProfile: att.companyProfile,
            fileName: att.fileName,
            mimeType: att.mimeType,
            base64Data: att.base64Data,
          })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        sent?: boolean;
        configured?: boolean;
        from?: string;
        mailtoUrl?: string;
        attachmentCount?: number;
        signatureIncluded?: boolean;
        message?: string;
        error?: string;
      };

      const attNames = attachments.map((a) => a.fileName).join(', ');
      if (resp.ok && data.sent) {
        await markLastContactToday();
        await logLeadActivity({
          lead,
          actorUid: userUid,
          actorName: userName,
          actorEmail: userEmail,
          actionType: 'email_sent',
          summary: `Sent email from ${data.from || cleanSender || 'simply-biz.com'} to ${toEmail}${attachments.length > 0 ? ` (${attachments.length} attachment${attachments.length > 1 ? 's' : ''})` : ''}${data.signatureIncluded ? ' + JPG signature' : ''}`,
          details: `Subject: ${subject}${attNames ? ` | Attachments: ${attNames}` : ''}`,
        });
        onNotify({
          title: `Email Sent via Simply Biz`,
          message: `To ${toEmail}: ${subject}`,
          type: 'lead',
          entityId: lead.entityId,
        });
        setAttachments([]);
        setEmailFeedback({
          type: 'success',
          text: `Email delivered directly from ${data.from || cleanSender || 'simply-biz.com'}${data.signatureIncluded ? ' with signature' : ''}${data.attachmentCount ? ` and ${data.attachmentCount} attachment(s)` : ''} — logged to file history.`,
        });
      } else if (data.configured === false) {
        setEmailFeedback({
          type: 'info',
          text:
            (data.message || 'Direct server email is not configured yet.') +
            (activeSignature?.base64Data || attachments.length > 0
              ? ' Note: Browser Mail App links cannot embed JPG signatures or file attachments; add RESEND_API_KEY or SMTP credentials in Vercel to deliver them directly.'
              : ''),
          mailtoUrl: data.mailtoUrl,
        });
      } else {
        setEmailFeedback({
          type: 'error',
          text: data.error || 'Could not send email via server.',
          mailtoUrl: data.mailtoUrl,
        });
      }
    } finally {
      setSendingEmail(false);
    }
  };

  const handleOpenMailtoAndLog = async (mailtoUrl: string) => {
    window.location.href = mailtoUrl;
    await markLastContactToday();
    await logLeadActivity({
      lead,
      actorUid: userUid,
      actorName: userName,
      actorEmail: userEmail,
      actionType: 'email_sent',
      summary: `Opened email draft (${fromBrand}) to ${toEmail}`,
      details: `Subject: ${subject}`,
    });
    setEmailFeedback({
      type: 'success',
      text: 'Mail client opened and email activity recorded in file history.',
    });
  };

  const handleInitiateCall = async () => {
    if (!canWrite) return;
    setCalling(true);
    setCallFeedback(null);
    try {
      const headers = await getAuthBearerHeader();
      const resp = await fetch('/api/communications/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          toPhone: lead.phone,
          agentPhone: agentPhone.trim(),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        initiated?: boolean;
        telUrl?: string;
        message?: string;
        error?: string;
      };
      if (resp.ok && data.initiated) {
        setCallFeedback('Twilio call bridge initiated! Ringing your phone now — log the outcome below once finished.');
      } else {
        if (data.telUrl) {
          window.location.href = data.telUrl;
        }
        setCallFeedback(data.message || data.error || 'Opened phone dialer. Record the call outcome below.');
      }
    } finally {
      setCalling(false);
    }
  };

  const handleLogCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || locked) return;
    await markLastContactToday();
    await logLeadActivity({
      lead,
      actorUid: userUid,
      actorName: userName,
      actorEmail: userEmail,
      actionType: 'call_logged',
      summary: `Call logged (${callOutcome} · ${callDurationMin || '0'} min)`,
      details: callNotes.trim() || `Client phone: ${lead.phone}`,
    });
    onNotify({
      title: `Call Logged: ${lead.companyName}`,
      message: callOutcome,
      type: 'lead',
      entityId: lead.entityId,
    });
    setCallNotes('');
    setCallFeedback('Call outcome saved to file activity history & Last Contact Date updated.');
  };

  const cleanWaPhone = lead.phone.replace(/[^\d]/g, '');

  return (
    <div className="space-y-5">
      {/* Direct Email Composer */}
      <form
        onSubmit={handleSendEmail}
        className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Send Direct Email from CRM
            </h4>
          </div>
          <div className="flex items-center gap-2">
            {commStatus && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {commStatus.emailConfigured
                  ? `Connected (${commStatus.emailProvider.toUpperCase()})`
                  : 'Mail App / SMTP Ready'}
              </span>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={openNewTemplateEditor}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium"
              >
                <Plus className="w-3 h-3" />
                <span>Add Template</span>
              </button>
            )}
          </div>
        </div>

        {/* Built-in + Custom Saved Templates */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyTemplate('proposal')}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-[11px] text-slate-700 dark:text-slate-200 hover:border-emerald-500"
          >
            Template: Quotation
          </button>
          <button
            type="button"
            onClick={() => applyTemplate('docs')}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-[11px] text-slate-700 dark:text-slate-200 hover:border-emerald-500"
          >
            Template: Docs Checklist
          </button>
          <button
            type="button"
            onClick={() => applyTemplate('followup')}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-[11px] text-slate-700 dark:text-slate-200 hover:border-emerald-500"
          >
            Template: Follow-up
          </button>

          {emailTemplates.map((tpl) => (
            <div
              key={tpl.id}
              className="inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/10 text-[11px] text-emerald-800 dark:text-emerald-200 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => applyCustomTemplate(tpl)}
                className="px-2 py-1 inline-flex items-center gap-1 hover:bg-emerald-500/15"
              >
                <span>{tpl.name}</span>
                {tpl.attachments && tpl.attachments.length > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-300">
                    <Paperclip className="w-2.5 h-2.5" />
                    {tpl.attachments.length}
                  </span>
                )}
              </button>
              {canWrite && (isAdmin || tpl.ownerId === userUid) && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditTemplateEditor(tpl)}
                    title="Edit template"
                    className="px-1.5 py-1 border-l border-emerald-500/30 hover:bg-emerald-500/20 text-[10px]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTemplate(tpl)}
                    title="Delete template"
                    className="px-1.5 py-1 border-l border-emerald-500/30 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>

        {/* Custom Template Creator / Editor with Attachment Option */}
        {showAddTemplate && (
          <div className="p-3 rounded-lg border border-emerald-500/40 bg-white dark:bg-[#161E2E] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                {editingTemplateId ? 'Edit Email Template' : 'Create Reusable Email Template (with Attachments)'}
              </span>
              <button
                type="button"
                onClick={() => setShowAddTemplate(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {templateError && (
              <div className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300">
                {templateError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Template Name (e.g. Dubai Freezone Brochure)"
                className="px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] text-slate-900 dark:text-white"
              />
              <select
                value={tplBrand}
                onChange={(e) => setTplBrand(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] text-slate-900 dark:text-white"
              >
                <option value="Simply Biz">Simply Biz (@simply-biz.com)</option>
                <option value="SimplyBizNest via Simply Biz">SimplyBizNest via Simply Biz (@simply-biz.com)</option>
                <option value="VentureZone UAE via Simply Biz">VentureZone UAE via Simply Biz (@simply-biz.com)</option>
              </select>
            </div>

            <input
              type="text"
              value={tplSubject}
              onChange={(e) => setTplSubject(e.target.value)}
              placeholder="Template Subject (supports {{companyName}}, {{leadCode}})"
              className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] text-slate-900 dark:text-white"
            />

            <textarea
              rows={3}
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              placeholder="Template message body (supports {{contactName}}, {{companyName}}, {{service}}, {{jurisdiction}})..."
              className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] text-slate-900 dark:text-white"
            />

            {/* Template Attachment Uploader */}
            <div className="space-y-1.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Template Attachments ({tplAttachments.length}/5 · max 3 MB each)
                </span>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[11px] font-medium cursor-pointer hover:bg-sky-500/20">
                  <Paperclip className="w-3 h-3" />
                  <span>{uploadingTplFile ? 'Uploading...' : 'Add Template Attachment'}</span>
                  <input
                    type="file"
                    multiple
                    disabled={uploadingTplFile || tplAttachments.length >= 5}
                    onChange={handleUploadTemplateAttachment}
                    className="hidden"
                  />
                </label>
              </div>
              {tplAttachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {tplAttachments.map((att) => (
                    <span
                      key={att.docFileId}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-100 dark:bg-[#0F141F] border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200"
                    >
                      <FileText className="w-3 h-3 text-sky-500 shrink-0" />
                      <span className="truncate max-w-[180px]">{att.fileName}</span>
                      <span className="text-[10px] text-slate-400">{formatAttachmentBytes(att.fileSizeBytes)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setTplAttachments((prev) => prev.filter((item) => item.docFileId !== att.docFileId))
                        }
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddTemplate(false)}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingTemplate || uploadingTplFile}
                onClick={handleSaveTemplate}
                className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium disabled:opacity-60"
              >
                {savingTemplate ? 'Saving...' : editingTemplateId ? 'Update Template' : 'Save Template'}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">
              Send As (All sites send via simply-biz.com)
            </label>
            <select
              value={fromBrand}
              onChange={(e) => setFromBrand(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="Simply Biz">Simply Biz (@simply-biz.com)</option>
              <option value="SimplyBizNest via Simply Biz">SimplyBizNest via Simply Biz (@simply-biz.com)</option>
              <option value="VentureZone UAE via Simply Biz">VentureZone UAE via Simply Biz (@simply-biz.com)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">
              From Email (@simply-biz.com)
            </label>
            <input
              type="email"
              value={senderEmail}
              onChange={(e) => setSenderEmail(e.target.value)}
              onBlur={handleSenderEmailBlur}
              placeholder="ali.dabran@simply-biz.com"
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Client Email</label>
            <input
              type="email"
              required
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] text-slate-500 dark:text-slate-400">Subject</label>
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] text-slate-500 dark:text-slate-400">Message</label>
          <textarea
            rows={5}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
          />
        </div>

        {/* Upload & Preview Email Signature (JPG / PNG) */}
        <div className="p-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer">
                <ImageIcon className="w-3 h-3" />
                <span>
                  {uploadingSignature
                    ? 'Uploading Signature...'
                    : signatureConfig?.base64Data
                    ? 'Replace JPG Signature'
                    : 'Upload Email Signature (JPG)'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  disabled={!canWrite || uploadingSignature}
                  onChange={handleUploadSignatureImage}
                  className="hidden"
                />
              </label>

              {signatureConfig?.base64Data && (
                <button
                  type="button"
                  onClick={handleRemoveSignatureImage}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-[11px]"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Remove</span>
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSignature}
                disabled={!signatureConfig?.base64Data && !signatureConfig?.textNote}
                onChange={(e) => setIncludeSignature(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Include signature in outgoing emails</span>
            </label>
          </div>

          {signatureConfig?.base64Data ? (
            <div className="p-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                <span className="truncate font-mono">
                  {signatureConfig.fileName || 'signature.jpg'}
                  {senderEmail ? ` · Sender: ${senderEmail}` : ''}
                </span>
                <span>{includeSignature ? 'Active on send' : 'Paused'}</span>
              </div>
              <img
                src={`data:${signatureConfig.mimeType || 'image/jpeg'};base64,${signatureConfig.base64Data}`}
                alt="Uploaded email signature"
                className="max-h-32 w-auto rounded border border-slate-200 dark:border-slate-800 bg-white object-contain"
              />
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              Upload a JPG/PNG email signature for <span className="font-mono">{senderEmail || 'ali.dabran@simply-biz.com'}</span> to embed inline at the bottom of every email.
            </p>
          )}

          {signatureFeedback && (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{signatureFeedback}</p>
          )}
        </div>

        {/* Company Profile PDF (Company Proposal) */}
        <div className="p-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                  Company Profile PDF (Company Proposal)
                </p>
                {companyProfileMeta?.exists ? (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {companyProfileMeta.fileName}
                    {companyProfileMeta.fileSizeBytes
                      ? ` · ${formatAttachmentBytes(companyProfileMeta.fileSizeBytes)}`
                      : ''}
                    {companyProfileMeta.updatedByName ? ` · Uploaded by ${companyProfileMeta.updatedByName}` : ''}
                  </p>
                ) : (
                  <p className="text-[10px] text-slate-400">
                    Upload the Simply Biz Company Profile PDF once so any team member can attach it to client proposals.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {companyProfileMeta?.exists && (
                <>
                  <button
                    type="button"
                    disabled={!canWrite || (!isCompanyProfileAttached && attachments.length >= 5)}
                    onClick={handleToggleCompanyProfileAttachment}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border transition-colors ${
                      isCompanyProfileAttached
                        ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                    } disabled:opacity-50`}
                  >
                    <Paperclip className="w-3 h-3" />
                    <span>{isCompanyProfileAttached ? 'Company Profile Attached' : 'Attach Company Profile'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={downloadingCompanyProfile}
                    onClick={handleDownloadCompanyProfilePdf}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px]"
                    title="Download Company Profile PDF"
                  >
                    <Download className="w-3 h-3" />
                    <span>{downloadingCompanyProfile ? '...' : 'PDF'}</span>
                  </button>
                </>
              )}

              {(isAdmin || !companyProfileMeta?.exists) && canWrite && (
                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-[11px] font-medium cursor-pointer">
                  <Upload className="w-3 h-3" />
                  <span>
                    {uploadingCompanyProfile
                      ? 'Uploading...'
                      : companyProfileMeta?.exists
                      ? 'Replace PDF'
                      : 'Upload Company Profile PDF'}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    disabled={!canWrite || uploadingCompanyProfile}
                    onChange={handleUploadCompanyProfilePdf}
                    className="hidden"
                  />
                </label>
              )}

              {isAdmin && companyProfileMeta?.exists && (
                <button
                  type="button"
                  onClick={handleRemoveCompanyProfilePdf}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-[11px]"
                  title="Remove stored Company Profile PDF"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {companyProfileFeedback && (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{companyProfileFeedback}</p>
          )}
        </div>

        {/* Upload & Attach Documents Section */}
        <div className="p-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-medium cursor-pointer">
                <Upload className="w-3 h-3" />
                <span>{uploadingEmailFile ? 'Uploading...' : 'Upload & Attach Document'}</span>
                <input
                  type="file"
                  multiple
                  disabled={!canWrite || uploadingEmailFile || attachments.length >= 5}
                  onChange={handleUploadEmailAttachments}
                  className="hidden"
                />
              </label>

              {leadVaultDocs.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    handleAttachExistingLeadDoc(e.target.value);
                    e.target.value = '';
                  }}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0F141F] text-[11px] text-slate-700 dark:text-slate-200"
                >
                  <option value="">+ Attach from Lead Docs ({leadVaultDocs.length})</option>
                  {leadVaultDocs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fileName || d.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={saveUploadsToLeadDocs}
                onChange={(e) => setSaveUploadsToLeadDocs(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Also save upload to Formation &amp; Docs</span>
            </label>
          </div>

          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-50 dark:bg-[#0F141F] border border-slate-200 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200"
                >
                  <Paperclip className="w-3 h-3 text-emerald-500 shrink-0" />
                  <span className="truncate max-w-[180px]">{att.fileName}</span>
                  <span className="text-[10px] text-slate-400">
                    {att.sourceLabel}
                    {att.fileSizeBytes ? ` · ${formatAttachmentBytes(att.fileSizeBytes)}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                    className="text-slate-400 hover:text-rose-500"
                    aria-label={`Remove ${att.fileName}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              Attach proposals, KYC checklists, brochures, or trade license copies (up to 5 files, 3 MB each).
            </p>
          )}
        </div>

        {emailFeedback && (
          <div
            className={`p-2.5 rounded-md text-xs space-y-2 border ${
              emailFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : emailFeedback.type === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
            }`}
          >
            <p>{emailFeedback.text}</p>
            {emailFeedback.mailtoUrl && (
              <button
                type="button"
                onClick={() => handleOpenMailtoAndLog(emailFeedback.mailtoUrl!)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open in Mail App &amp; Log Email</span>
              </button>
            )}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!canWrite || sendingEmail || uploadingEmailFile}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {sendingEmail
                ? 'Sending...'
                : `Send via ${senderEmail || 'simply-biz.com'}${attachments.length > 0 ? ` (${attachments.length} file${attachments.length > 1 ? 's' : ''})` : ''}`}
            </span>
          </button>
        </div>
      </form>

      {/* Call Client & Call Logger */}
      <form
        onSubmit={handleLogCall}
        className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
              Call Client &amp; Log Call Outcome
            </h4>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
            {lead.phone}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canWrite || calling}
            onClick={handleInitiateCall}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium disabled:opacity-60"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>{calling ? 'Dialing...' : 'Call Now'}</span>
          </button>

          {cleanWaPhone.length >= 6 && (
            <a
              href={`https://wa.me/${cleanWaPhone}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-500/20"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Open WhatsApp</span>
            </a>
          )}

          {commStatus?.callConfigured && (
            <input
              type="text"
              value={agentPhone}
              onChange={(e) => setAgentPhone(e.target.value)}
              placeholder="Your phone (+971...) for Twilio bridge"
              className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          )}
        </div>

        {callFeedback && (
          <div className="p-2 rounded bg-sky-500/10 border border-sky-500/30 text-xs text-sky-700 dark:text-sky-300">
            {callFeedback}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Call Outcome</label>
            <select
              value={callOutcome}
              onChange={(e) => setCallOutcome(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="Answered — Discussed Requirements">Answered — Discussed Requirements</option>
              <option value="No Answer">No Answer</option>
              <option value="Busy / Voicemail">Busy / Voicemail</option>
              <option value="Callback Requested">Callback Requested</option>
              <option value="Qualified & Quotation Agreed">Qualified &amp; Quotation Agreed</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Duration (Minutes)</label>
            <input
              type="number"
              min={0}
              max={240}
              value={callDurationMin}
              onChange={(e) => setCallDurationMin(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={callNotes}
            onChange={(e) => setCallNotes(e.target.value)}
            placeholder="Call summary notes..."
            className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
          />
          <button
            type="submit"
            disabled={!canWrite || locked}
            className="px-3.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-medium shrink-0"
          >
            Log Call
          </button>
        </div>
      </form>
    </div>
  );
};

// ============================================================================
// 5. ACTIVITY HISTORY / AUDIT TRAIL TAB ("Who has done what")
// ============================================================================
export const LeadHistoryTab: React.FC<{
  lead: Lead;
  activities: LeadActivity[];
}> = ({ lead, activities }) => {
  const toMillis = (val: unknown): number => {
    if (!val) return 0;
    if (typeof val === 'string') return new Date(val).getTime() || 0;
    if (typeof val === 'object' && val !== null && 'toDate' in val) {
      return (val as { toDate: () => Date }).toDate().getTime();
    }
    return 0;
  };

  const leadActivities = [...activities]
    .filter((a) => a.leadId === lead.id)
    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            File Activity &amp; Audit History ({leadActivities.length})
          </h4>
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Shows every agent action on this file
        </span>
      </div>

      {leadActivities.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
          No activity logged yet on this file. Updates, stage moves, tasks, uploads, emails, and calls will appear here automatically.
        </div>
      ) : (
        <div className="space-y-2.5">
          {leadActivities.map((act) => (
            <div
              key={act.id}
              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F141F] space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="font-semibold text-slate-900 dark:text-white">{act.actorName}</span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">({act.actorEmail})</span>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-slate-500 dark:text-slate-400">
                  <Clock className="w-3 h-3" />
                  {formatDateTime(act.createdAt)}
                </span>
              </div>
              <p className="text-xs font-medium text-slate-800 dark:text-slate-100">{act.summary}</p>
              {act.details && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{act.details}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
