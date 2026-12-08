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

    const matchedMember = teamMembers.find((m) => m.displayName === assignedToName);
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
      assignedToName: (assignedToName || lead.assignedToName).trim().slice(0, 120),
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
            <select
              disabled={disabled}
              value={assignedToName}
              onChange={(e) => setAssignedToName(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value={assignedToName}>{assignedToName}</option>
              {teamMembers
                .filter((m) => m.displayName !== assignedToName)
                .map((m) => (
                  <option key={m.id} value={m.displayName}>{m.displayName}</option>
                ))}
            </select>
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
              Lost Reason {normalizeLeadStage(lead.stage) === 'lead_lost' ? '(Recommended)' : ''}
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
              <select
                value={assigneeName}
                onChange={(e) => setAssigneeName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
              >
                <option value={assigneeName}>{assigneeName}</option>
                {teamMembers
                  .filter((m) => m.displayName !== assigneeName)
                  .map((m) => (
                    <option key={m.id} value={m.displayName}>{m.displayName}</option>
                  ))}
              </select>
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
// 4. DIRECT EMAIL (AS SIMPLY BIZ) & CALL TAB
// ============================================================================
export const LeadCommsTab: React.FC<LeadTabCommonProps> = ({
  lead,
  onLeadUpdated,
  canWrite,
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

  const [fromBrand, setFromBrand] = useState('Simply Biz');
  const [toEmail, setToEmail] = useState(lead.email);
  const [subject, setSubject] = useState(
    `${lead.leadCode ? `[${lead.leadCode}] ` : ''}UAE Company Setup Proposal — ${lead.companyName}`
  );
  const [body, setBody] = useState(
    `Dear ${lead.contactName},\n\nThank you for connecting with Simply Biz regarding ${lead.serviceRequired || lead.serviceType || 'your UAE business setup'} in ${lead.jurisdiction}.\n\nPlease find our initial consultation notes and let us know a convenient time to finalize your setup requirements.\n\nBest regards,\n${userName || 'Advisory Team'}\nSimply Biz Corporate Services\nhttps://www.simply-biz.com/`
  );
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
    setToEmail(lead.email);
    setSubject(`${lead.leadCode ? `[${lead.leadCode}] ` : ''}UAE Company Setup — ${lead.companyName}`);
  }, [lead]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await getAuthBearerHeader();
        const resp = await fetch('/api/communications/status', { headers });
        if (resp.ok && active) {
          setCommStatus(await resp.json());
        }
      } catch {
        // Ignore
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const applyTemplate = (kind: 'proposal' | 'docs' | 'followup') => {
    if (kind === 'proposal') {
      setSubject(`${lead.leadCode ? `[${lead.leadCode}] ` : ''}Business Setup Quotation — ${lead.companyName}`);
      setBody(
        `Dear ${lead.contactName},\n\nFollowing our discussion with Simply Biz, here is your tailored setup summary:\n• Service: ${lead.serviceRequired || lead.serviceType}\n• Jurisdiction: ${lead.jurisdiction}${lead.preferredFreeZone ? ` (${lead.preferredFreeZone})` : ''}\n• Visas Required: ${lead.visasRequired || 'TBD'}\n• Estimated Package: ${formatAed(lead.quotationAmountAed || lead.dealValueAed)}\n\nReply to this email or WhatsApp us so we can reserve your trade name right away.\n\nWarm regards,\n${userName || 'Simply Biz Advisory'}\nSimply Biz`
      );
    } else if (kind === 'docs') {
      setSubject(`${lead.leadCode ? `[${lead.leadCode}] ` : ''}Required Documents Checklist — Simply Biz`);
      setBody(
        `Dear ${lead.contactName},\n\nTo proceed with your ${lead.companyName} formation via Simply Biz, please reply with clear copies of:\n1. Shareholder Passport (valid 6+ months)\n2. UAE Visa / Entry Stamp & Emirates ID (if resident)\n3. Passport-size photo (white background)\n4. 3 Proposed Company Trade Names\n\nBest regards,\n${userName || 'Simply Biz PRO Team'}\nSimply Biz`
      );
    } else {
      setSubject(`Following up on your UAE setup inquiry — ${lead.companyName}`);
      setBody(
        `Dear ${lead.contactName},\n\nChecking in from Simply Biz regarding your ${lead.serviceRequired || 'Company Formation'} inquiry. Would you like to schedule a quick 10-minute call this week?\n\nBest regards,\n${userName || 'Simply Biz Team'}`
      );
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
    setSendingEmail(true);
    setEmailFeedback(null);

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
          replyTo: userEmail,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        sent?: boolean;
        configured?: boolean;
        from?: string;
        mailtoUrl?: string;
        message?: string;
        error?: string;
      };

      if (resp.ok && data.sent) {
        await markLastContactToday();
        await logLeadActivity({
          lead,
          actorUid: userUid,
          actorName: userName,
          actorEmail: userEmail,
          actionType: 'email_sent',
          summary: `Sent email as ${fromBrand} to ${toEmail}`,
          details: `Subject: ${subject}`,
        });
        onNotify({
          title: `Email Sent as ${fromBrand}`,
          message: `To ${toEmail}: ${subject}`,
          type: 'lead',
          entityId: lead.entityId,
        });
        setEmailFeedback({
          type: 'success',
          text: `Email delivered directly via ${data.from || fromBrand} and logged to file history.`,
        });
      } else if (data.configured === false) {
        setEmailFeedback({
          type: 'info',
          text: data.message || 'Direct server email is not configured yet.',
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
          {commStatus && (
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {commStatus.emailConfigured
                ? `Connected (${commStatus.emailProvider.toUpperCase()})`
                : 'Mail App / SMTP Ready'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">Send As Brand</label>
            <select
              value={fromBrand}
              onChange={(e) => setFromBrand(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="Simply Biz">Simply Biz (info@simply-biz.com)</option>
              <option value="SimplyBizNest">SimplyBizNest (info@simplybiznest.com)</option>
              <option value="VentureZone UAE">VentureZone UAE (info@venturezoneuae.com)</option>
            </select>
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
            disabled={!canWrite || sendingEmail}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sendingEmail ? 'Sending...' : `Send as ${fromBrand}`}</span>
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
