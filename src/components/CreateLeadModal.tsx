import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { deleteDoc, doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { runMatchingAutomations } from '../lib/automationEngine';
import { auth, db } from '../lib/firebase';
import { logLeadActivity } from '../lib/leadActivity';
import {
  AutomationRule,
  BANK_ACCOUNT_REQUIRED_OPTIONS,
  BUSINESS_ACTIVITY_OPTIONS,
  BankAccountRequiredOption,
  BusinessActivityOption,
  BusinessEntity,
  COUNTRY_OPTIONS,
  CUSTOMER_TYPE_OPTIONS,
  CustomerType,
  FIELD_LIMITS,
  FOLLOW_UP_ACTION_OPTIONS,
  FollowUpActionOption,
  JURISDICTION_OPTIONS,
  LEAD_TEMPERATURE_OPTIONS,
  LICENCE_TYPE_OPTIONS,
  Lead,
  LeadPriority,
  LeadStage,
  LeadTemperature,
  LicenceTypeOption,
  OFFICE_REQUIREMENT_OPTIONS,
  OfficeRequirementOption,
  PIPELINE_STAGES,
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
  TAX_REGISTRATION_REQUIRED_OPTIONS,
  TaxRegistrationRequiredOption,
  TeamDirectoryMember,
  URGENCY_OPTIONS,
  UrgencyOption,
  VISAS_REQUIRED_OPTIONS,
  VisasRequiredOption,
  generateLeadCode,
} from '../types/crm';

interface CreateLeadModalProps {
  open: boolean;
  onClose: () => void;
  entities: BusinessEntity[];
  automations: AutomationRule[];
  teamMembers: TeamDirectoryMember[];
  selectedEntityId: string;
  userUid: string;
  userEmail: string;
  userName: string;
  onLeadCreated?: (lead: Lead) => void;
  onNotify: (params: { title: string; message: string; type: 'lead' | 'automation' | 'sync'; entityId: string }) => void;
}

function getWebsiteHost(entity?: BusinessEntity, fallbackSlug?: string): string {
  if (entity?.websiteUrl) {
    return entity.websiteUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  }
  if (fallbackSlug === 'venturezone') return 'venturezoneuae.com';
  if (fallbackSlug === 'simply-biz') return 'simply-biz.com';
  if (fallbackSlug === 'simplybiznest') return 'simplybiznest.com';
  return 'website';
}

function utf8Len(str: string): number {
  return new TextEncoder().encode(str).length;
}

function clampUtf8(str: string, maxBytes: number): string {
  if (utf8Len(str) <= maxBytes) return str;
  let end = str.length;
  while (end > 0 && utf8Len(str.slice(0, end)) > maxBytes) {
    end -= 1;
  }
  return str.slice(0, end);
}

const REQUIRED_LEAD_KEYS = [
  'id',
  'entityId',
  'entityName',
  'companyName',
  'contactName',
  'email',
  'phone',
  'stage',
  'dealValueAed',
  'jurisdiction',
  'serviceType',
  'sourceChannel',
  'assignedToUid',
  'assignedToName',
  'department',
  'priority',
  'ownerId',
];

const ALLOWED_LEAD_KEYS = new Set([
  'id',
  'leadCode',
  'entityId',
  'entityName',
  'companyName',
  'contactName',
  'email',
  'phone',
  'stage',
  'dealValueAed',
  'jurisdiction',
  'serviceType',
  'sourceChannel',
  'assignedToUid',
  'assignedToName',
  'department',
  'priority',
  'nextFollowUpAt',
  'notes',
  'customerType',
  'countryOfResidence',
  'nationality',
  'preferredContactMethod',
  'preferredContactTime',
  'shareholdersCount',
  'visasRequired',
  'serviceRequired',
  'preferredFreeZone',
  'businessActivity',
  'licenceType',
  'officeRequirement',
  'bankAccountRequired',
  'taxRegistrationRequired',
  'urgency',
  'leadTemperature',
  'lastContactDate',
  'nextFollowUpAction',
  'quotationSent',
  'quotationAmountAed',
  'expectedClosingDate',
  'lostReason',
  'proposedName1',
  'proposedName2',
  'proposedName3',
  'shareCapitalAed',
  'formationStatus',
  'formationNotes',
  'memberUids',
  'memberEmails',
  'ownerId',
  'createdAt',
  'updatedAt',
]);

function diagnoseLeadRuleFailures(record: Lead, leadId: string, authUid?: string): string[] {
  const errs: string[] = [];
  const raw = record as unknown as Record<string, unknown>;
  const idRe = /^[a-zA-Z0-9_-]+$/;

  for (const reqKey of REQUIRED_LEAD_KEYS) {
    if (!(reqKey in raw) || raw[reqKey] === undefined) errs.push(`missing:${reqKey}`);
  }
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_LEAD_KEYS.has(key)) errs.push(`extraKey:${key}`);
    if (raw[key] === undefined) errs.push(`undef:${key}`);
  }

  const checkId = (label: string, val: unknown) => {
    if (typeof val !== 'string' || utf8Len(val) < 2 || utf8Len(val) > 128 || !idRe.test(val)) {
      errs.push(`${label}=${String(val)}`);
    }
  };
  checkId('id', record.id);
  checkId('entityId', record.entityId);
  checkId('assignedToUid', record.assignedToUid);
  checkId('ownerId', record.ownerId);

  if (record.id !== leadId) errs.push('id!=leadId');
  if (authUid && record.ownerId !== authUid) errs.push(`ownerId(${record.ownerId})!=authUid(${authUid})`);

  const checkStr = (label: string, val: unknown, min: number, max: number, optional = false) => {
    if (val === undefined && optional) return;
    if (typeof val !== 'string') {
      errs.push(`${label}:notStr`);
      return;
    }
    const len = utf8Len(val);
    if (len < min || len > max) errs.push(`${label}(bytes=${len},min=${min},max=${max})`);
  };

  checkStr('leadCode', record.leadCode, 0, 40, true);
  checkStr('entityName', record.entityName, 2, 100);
  checkStr('companyName', record.companyName, 1, 140);
  checkStr('contactName', record.contactName, 1, 120);
  checkStr('email', record.email, 3, 160);
  checkStr('phone', record.phone, 3, 40);
  checkStr('jurisdiction', record.jurisdiction, 2, 80);
  checkStr('serviceType', record.serviceType, 2, 120);
  checkStr('sourceChannel', record.sourceChannel, 2, 80);
  checkStr('assignedToName', record.assignedToName, 2, 120);
  checkStr('nextFollowUpAt', record.nextFollowUpAt, 0, 40, true);
  checkStr('notes', record.notes, 0, 2000, true);
  checkStr('countryOfResidence', record.countryOfResidence, 0, 100, true);
  checkStr('nationality', record.nationality, 0, 100, true);
  checkStr('expectedClosingDate', record.expectedClosingDate, 0, 40, true);

  const checkEnum = (label: string, val: unknown, allowed: readonly string[], optional = false) => {
    if (val === undefined && optional) return;
    if (typeof val !== 'string' || !allowed.includes(val)) errs.push(`${label}=${String(val)}`);
  };

  checkEnum('stage', record.stage, [
    'new_lead',
    'contacted',
    'qualified',
    'quotation_sent',
    'negotiation',
    'follow_up',
    'lead_closed',
    'lead_lost',
  ]);
  checkEnum('department', record.department, [
    'Sales & Advisory',
    'PRO & Government',
    'Legal & Licensing',
    'Accounting & Tax',
  ]);
  checkEnum('priority', record.priority, ['high', 'medium', 'low']);
  checkEnum('customerType', record.customerType, CUSTOMER_TYPE_OPTIONS, true);
  checkEnum('preferredContactMethod', record.preferredContactMethod, PREFERRED_CONTACT_METHOD_OPTIONS, true);
  checkEnum('preferredContactTime', record.preferredContactTime, PREFERRED_CONTACT_TIME_OPTIONS, true);
  checkEnum('shareholdersCount', record.shareholdersCount, SHAREHOLDERS_COUNT_OPTIONS, true);
  checkEnum('visasRequired', record.visasRequired, VISAS_REQUIRED_OPTIONS, true);
  checkEnum('serviceRequired', record.serviceRequired, SERVICE_REQUIRED_OPTIONS, true);
  checkEnum('preferredFreeZone', record.preferredFreeZone, PREFERRED_FREE_ZONE_OPTIONS, true);
  checkEnum('businessActivity', record.businessActivity, BUSINESS_ACTIVITY_OPTIONS, true);
  checkEnum('licenceType', record.licenceType, LICENCE_TYPE_OPTIONS, true);
  checkEnum('officeRequirement', record.officeRequirement, OFFICE_REQUIREMENT_OPTIONS, true);
  checkEnum('bankAccountRequired', record.bankAccountRequired, BANK_ACCOUNT_REQUIRED_OPTIONS, true);
  checkEnum('taxRegistrationRequired', record.taxRegistrationRequired, TAX_REGISTRATION_REQUIRED_OPTIONS, true);
  checkEnum('urgency', record.urgency, URGENCY_OPTIONS, true);
  checkEnum('leadTemperature', record.leadTemperature, LEAD_TEMPERATURE_OPTIONS, true);
  checkEnum('nextFollowUpAction', record.nextFollowUpAction, FOLLOW_UP_ACTION_OPTIONS, true);
  checkEnum('quotationSent', record.quotationSent, QUOTATION_SENT_OPTIONS, true);

  if (typeof record.dealValueAed !== 'number' || !Number.isFinite(record.dealValueAed) || record.dealValueAed < 0 || record.dealValueAed > 100000000) {
    errs.push(`dealValueAed=${record.dealValueAed}`);
  }
  if (
    record.quotationAmountAed !== undefined &&
    (typeof record.quotationAmountAed !== 'number' ||
      !Number.isFinite(record.quotationAmountAed) ||
      record.quotationAmountAed < 0 ||
      record.quotationAmountAed > 100000000)
  ) {
    errs.push(`quotationAmountAed=${record.quotationAmountAed}`);
  }

  const checkBoundedList = (label: string, arr: unknown, maxItems: number, maxLen: number) => {
    if (arr === undefined) return;
    if (!Array.isArray(arr) || arr.length > maxItems) {
      errs.push(`${label}:len=${Array.isArray(arr) ? arr.length : 'notArr'}`);
      return;
    }
    if (arr.length > 0 && (typeof arr[0] !== 'string' || utf8Len(arr[0]) < 1 || utf8Len(arr[0]) > maxLen)) {
      errs.push(`${label}[0]=${String(arr[0])}`);
    }
  };
  checkBoundedList('memberUids', record.memberUids, 30, 128);
  checkBoundedList('memberEmails', record.memberEmails, 30, 160);

  return errs;
}

export const CreateLeadModal: React.FC<CreateLeadModalProps> = ({
  open,
  onClose,
  entities,
  automations,
  teamMembers,
  selectedEntityId,
  userUid,
  userEmail,
  userName,
  onLeadCreated,
  onNotify,
}) => {
  const defaultEntityId =
    selectedEntityId !== 'all' ? selectedEntityId : entities[0]?.id || 'simply-biz';

  const [newEntityId, setNewEntityId] = useState(defaultEntityId);
  const [leadCode, setLeadCode] = useState(() => generateLeadCode(defaultEntityId));
  const [newSourceType, setNewSourceType] = useState<'organic' | 'google_ads'>('organic');
  const [newPageRef, setNewPageRef] = useState('simply-biz.com/contact');
  const [newStage, setNewStage] = useState<LeadStage>('new_lead');

  // Core contact
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+971 50 ');
  const [dealValueAed, setDealValueAed] = useState('35000');
  const [notes, setNotes] = useState('');

  // Section A: Lead and customer info
  const [customerType, setCustomerType] = useState<CustomerType>('New Business');
  const [countryOfResidence, setCountryOfResidence] = useState('United Arab Emirates');
  const [nationality, setNationality] = useState('United Arab Emirates');
  const [preferredContactMethod, setPreferredContactMethod] = useState<PreferredContactMethod>('WhatsApp');
  const [preferredContactTime, setPreferredContactTime] = useState<PreferredContactTime>('Morning');
  const [shareholdersCount, setShareholdersCount] = useState<ShareholdersCountOption>('1');
  const [visasRequired, setVisasRequired] = useState<VisasRequiredOption>('1');

  // Section B: Business requirements
  const [serviceRequired, setServiceRequired] = useState<ServiceRequiredOption>('Company Formation');
  const [jurisdiction, setJurisdiction] = useState('Dubai');
  const [preferredFreeZone, setPreferredFreeZone] = useState<PreferredFreeZoneOption>('IFZA');
  const [businessActivity, setBusinessActivity] = useState<BusinessActivityOption>('Consultancy');
  const [licenceType, setLicenceType] = useState<LicenceTypeOption>('Commercial');
  const [officeRequirement, setOfficeRequirement] = useState<OfficeRequirementOption>('Flexi Desk');
  const [bankAccountRequired, setBankAccountRequired] = useState<BankAccountRequiredOption>('Yes');
  const [taxRegistrationRequired, setTaxRegistrationRequired] = useState<TaxRegistrationRequiredOption>('Not Sure');
  const [urgency, setUrgency] = useState<UrgencyOption>('Immediate');

  // Section C: Sales & follow-up
  const [assignedToName, setAssignedToName] = useState(userName || 'Advisor');
  const [priority, setPriority] = useState<LeadPriority>('medium');
  const [leadTemperature, setLeadTemperature] = useState<LeadTemperature>('Warm');
  const [nextFollowUpAt, setNextFollowUpAt] = useState(
    () => new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [nextFollowUpAction, setNextFollowUpAction] = useState<FollowUpActionOption>('Call');
  const [quotationSent, setQuotationSent] = useState<QuotationSentOption>('No');
  const [quotationAmountAed, setQuotationAmountAed] = useState('');
  const [expectedClosingDate, setExpectedClosingDate] = useState('');

  const [showExtended, setShowExtended] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const wasOpenRef = React.useRef(false);
  const formRef = React.useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setFormError(null);
      const targetId =
        selectedEntityId !== 'all' ? selectedEntityId : entities[0]?.id || 'simply-biz';
      setNewEntityId(targetId);
      setLeadCode(generateLeadCode(targetId));
      const ent = entities.find((e) => e.id === targetId);
      if (ent) setNewPageRef(`${getWebsiteHost(ent, ent.id)}/contact`);
      setAssignedToName(userName || teamMembers[0]?.displayName || 'Advisor');
    }
  }, [open, selectedEntityId, entities, userName, teamMembers]);

  if (!open) return null;

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);

    const entityObj = entities.find((ent) => ent.id === newEntityId) || entities[0];
    if (!entityObj) {
      setFormError('No active website entity found. Please refresh and try again.');
      return;
    }

    const rawCompany = companyName.trim();
    const rawContact = contactName.trim();
    const rawEmail = email.trim();
    const rawPhone = phone.trim();
    const meaningfulPhone = rawPhone === '+971 50' || rawPhone === '+971' ? '' : rawPhone;

    if (!rawCompany && !rawContact && !rawEmail && !meaningfulPhone) {
      setFormError('Please enter at least a Company / Trade Name, Contact Person, Email, or Phone number.');
      formRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const safeContactName = clampUtf8(
      rawContact ||
      rawCompany ||
      (rawEmail ? rawEmail.split('@')[0] : '') ||
      meaningfulPhone ||
      'Website Visitor',
      FIELD_LIMITS.contactNameMax
    );

    const safeCompanyName = clampUtf8(
      rawCompany || `${safeContactName} Inquiry`,
      FIELD_LIMITS.companyNameMax
    );

    const safeEmail = clampUtf8(
      rawEmail.length >= 3 ? rawEmail : 'not-provided@website-form.local',
      FIELD_LIMITS.emailMax
    );

    const safePhone = clampUtf8(
      meaningfulPhone.length >= 3 ? meaningfulPhone : 'Not provided',
      FIELD_LIMITS.phoneMax
    );

    const cleanPageRef =
      newPageRef.trim().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') ||
      getWebsiteHost(entityObj, entityObj.id);
    const prefix = newSourceType === 'google_ads' ? 'Google Ads' : 'Organic';
    const sourceChannel = clampUtf8(`${prefix} · ${cleanPageRef}`, 80);
    const fullPageUrl = cleanPageRef.startsWith('http') ? cleanPageRef : `https://${cleanPageRef}`;
    const channelNote =
      newSourceType === 'google_ads'
        ? `Channel: Google Ads | Form Page: ${fullPageUrl}`
        : `Channel: Organic Website Form | Form Page: ${fullPageUrl}`;
    const combinedNotes = clampUtf8([notes.trim(), channelNote].filter(Boolean).join('\n'), FIELD_LIMITS.notesMax);

    const leadId = `lead_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const effectiveUid = auth.currentUser?.uid || userUid;
    const memberUids = Array.from(
      new Set(
        [...(entityObj.memberUids || []), effectiveUid]
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v) => clampUtf8(v.trim(), 128))
      )
    ).slice(0, 30);
    const memberEmails = Array.from(
      new Set(
        [
          ...(entityObj.memberEmails || []),
          userEmail || '',
          userEmail ? userEmail.toLowerCase() : '',
        ]
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v) => clampUtf8(v.trim(), 160))
      )
    ).slice(0, 30);

    const matchedAssignee = teamMembers.find((m) => m.displayName === assignedToName);
    const resolvedAssigneeUid =
      matchedAssignee?.id?.replace(/^tm_/, '') || effectiveUid;
    const safeAssigneeName = clampUtf8((assignedToName || userName || 'Advisor').trim(), 120) || 'Advisor';
    const safeCode = clampUtf8(leadCode.trim() || generateLeadCode(entityObj.id), 40);

    const rawDealNum = Number(dealValueAed);
    const safeDealValue =
      Number.isFinite(rawDealNum) && rawDealNum >= 0 ? Math.min(100000000, rawDealNum) : 0;

    const parsedQuote = Number(quotationAmountAed);
    const hasValidQuote =
      quotationAmountAed.trim() !== '' && Number.isFinite(parsedQuote) && parsedQuote >= 0;

    const newLeadRecord: Lead = {
      id: leadId,
      leadCode: safeCode,
      entityId: entityObj.id,
      entityName: clampUtf8((entityObj.name || 'Simply Biz').trim(), FIELD_LIMITS.entityNameMax),
      companyName: safeCompanyName,
      contactName: safeContactName,
      email: safeEmail,
      phone: safePhone,
      stage: newStage,
      dealValueAed: safeDealValue,
      jurisdiction: clampUtf8(jurisdiction.trim() || 'Dubai', 80),
      serviceType: serviceRequired,
      sourceChannel,
      assignedToUid: /^[a-zA-Z0-9_-]{2,128}$/.test(resolvedAssigneeUid) ? resolvedAssigneeUid : effectiveUid,
      assignedToName: utf8Len(safeAssigneeName) >= 2 ? safeAssigneeName : 'Advisor',
      department: 'Sales & Advisory',
      priority,
      nextFollowUpAt: nextFollowUpAt.slice(0, 40),
      notes: combinedNotes,
      customerType,
      countryOfResidence,
      nationality,
      preferredContactMethod,
      preferredContactTime,
      shareholdersCount,
      visasRequired,
      serviceRequired,
      preferredFreeZone,
      businessActivity,
      licenceType,
      officeRequirement,
      bankAccountRequired,
      taxRegistrationRequired,
      urgency,
      leadTemperature,
      nextFollowUpAction,
      quotationSent,
      ...(hasValidQuote ? { quotationAmountAed: Math.min(100000000, parsedQuote) } : {}),
      ...(expectedClosingDate ? { expectedClosingDate: expectedClosingDate.slice(0, 40) } : {}),
      memberUids,
      memberEmails,
      ownerId: effectiveUid,
    };

    setSaving(true);
    try {
      await setDoc(doc(db, 'leads', leadId), {
        ...newLeadRecord,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logLeadActivity({
        lead: newLeadRecord,
        actorUid: effectiveUid,
        actorName: userName,
        actorEmail: userEmail,
        actionType: 'lead_created',
        summary: `Created lead ${safeCode} (${newLeadRecord.companyName})`,
        details: `Service: ${serviceRequired} · Jurisdiction: ${jurisdiction} · Value: AED ${newLeadRecord.dealValueAed}`,
      });

      Promise.resolve(
        onNotify({
          title: `New Lead (${safeCode}): ${safeCompanyName}`,
          message: `${sourceChannel} · ${entityObj.name}`,
          type: 'lead',
          entityId: entityObj.id,
        })
      ).catch((notifyErr) => console.warn('Notification dispatch skipped:', notifyErr));

      runMatchingAutomations({
        trigger: 'lead_created',
        lead: newLeadRecord,
        automations,
        entities,
        actorUid: effectiveUid,
        onNotify,
      }).catch((autoErr) => console.warn('Automation skipped:', autoErr));

      onLeadCreated?.(newLeadRecord);

      setCompanyName('');
      setContactName('');
      setEmail('');
      setPhone('+971 50 ');
      setNotes('');
      setQuotationAmountAed('');
      setExpectedClosingDate('');
      setNewStage('new_lead');
      onClose();
    } catch (err) {
      console.error('Failed creating lead in Firestore:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      let diagDetail = '';
      try {
        const currentUid = auth.currentUser?.uid || effectiveUid;
        const [entCheck, userDocCheck, adminDocCheck, tokenRes] = await Promise.all([
          getDocFromServer(doc(db, 'entities', entityObj.id)).catch((e) => e),
          currentUid ? getDocFromServer(doc(db, 'users', currentUid)).catch((e) => e) : Promise.resolve(null),
          currentUid ? getDocFromServer(doc(db, 'admins', currentUid)).catch((e) => e) : Promise.resolve(null),
          auth.currentUser?.getIdTokenResult().catch(() => null),
        ]);
        const entExists =
          entCheck && typeof entCheck === 'object' && 'exists' in entCheck
            ? (entCheck as { exists: () => boolean }).exists()
            : `err:${entCheck instanceof Error ? entCheck.message : String(entCheck)}`;
        const userRole =
          userDocCheck && typeof userDocCheck === 'object' && 'exists' in userDocCheck && (userDocCheck as { exists: () => boolean }).exists()
            ? String((userDocCheck as { data: () => { role?: string } }).data()?.role || 'none')
            : 'missing';
        const adminExists =
          adminDocCheck && typeof adminDocCheck === 'object' && 'exists' in adminDocCheck
            ? (adminDocCheck as { exists: () => boolean }).exists()
            : 'err';
        const emailVerified = tokenRes?.claims?.email_verified;
        const tokenEmail = tokenRes?.claims?.email;
        const localFailures = diagnoseLeadRuleFailures(newLeadRecord, leadId, auth.currentUser?.uid);

        let splitDiag = '';
        if (currentUid) {
          const optEntries = Object.entries(newLeadRecord).filter(
            ([k]) =>
              ![
                'id',
                'entityId',
                'entityName',
                'companyName',
                'contactName',
                'email',
                'phone',
                'stage',
                'dealValueAed',
                'jurisdiction',
                'serviceType',
                'sourceChannel',
                'assignedToUid',
                'assignedToName',
                'department',
                'priority',
                'memberUids',
                'memberEmails',
                'ownerId',
              ].includes(k)
          );
          const baseOnly: Record<string, unknown> = {
            entityId: newLeadRecord.entityId,
            entityName: newLeadRecord.entityName,
            companyName: newLeadRecord.companyName,
            contactName: newLeadRecord.contactName,
            email: newLeadRecord.email,
            phone: newLeadRecord.phone,
            stage: newLeadRecord.stage,
            dealValueAed: newLeadRecord.dealValueAed,
            jurisdiction: newLeadRecord.jurisdiction,
            serviceType: newLeadRecord.serviceType,
            sourceChannel: newLeadRecord.sourceChannel,
            assignedToUid: newLeadRecord.assignedToUid,
            assignedToName: newLeadRecord.assignedToName,
            department: newLeadRecord.department,
            priority: newLeadRecord.priority,
            memberUids: newLeadRecord.memberUids,
            memberEmails: newLeadRecord.memberEmails,
            ownerId: currentUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          const testPrefix = async (count: number, label: string) => {
            const pId = `probe_${label}_${Date.now()}`;
            const subset = Object.fromEntries(optEntries.slice(0, count));
            try {
              await setDoc(doc(db, 'leads', pId), { ...baseOnly, ...subset, id: pId });
              await deleteDoc(doc(db, 'leads', pId)).catch(() => {});
              return `${label}(+${count}):OK`;
            } catch (e) {
              return `${label}(+${count}):${(e as { code?: string })?.code || 'err'}`;
            }
          };
          const r0 = await testPrefix(0, 'B');
          const rHalf = await testPrefix(Math.ceil(optEntries.length / 2), 'H');
          const rFull = await testPrefix(optEntries.length, 'F');
          splitDiag = ` | Keys=${Object.keys(newLeadRecord).length + 2} | Split=${r0},${rHalf},${rFull}`;
        }

        diagDetail = ` | EntityDoc=${String(entExists)} | AdminDoc=${String(adminExists)} | Verified=${String(emailVerified)} | TokenEmail=${String(tokenEmail || 'none')} | UserRole=${userRole}${splitDiag} | RuleDiag=${
          localFailures.length
            ? localFailures.join(',')
            : `ok(stage=${newLeadRecord.stage},svc=${newLeadRecord.serviceRequired},uid=${newLeadRecord.assignedToUid})`
        }`;
      } catch {
        // Ignore diagnostic error
      }
      setFormError(
        `Could not save lead to Firebase: ${errMsg} (Signed in: ${userEmail || 'unknown'}, Entity: ${entityObj.id}${diagDetail}). Please check Team & Roles access or refresh.`
      );
      formRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form
        ref={formRef}
        noValidate
        onSubmit={handleCreateLead}
        className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Add New Lead to Pipeline
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Auto-generated Lead ID: <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">{leadCode}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {formError && (
          <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs font-medium text-rose-700 dark:text-rose-300">
            {formError}
          </div>
        )}

        {/* Source & Website */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Website</label>
            <select
              value={newEntityId}
              onChange={(e) => {
                const nextId = e.target.value;
                setNewEntityId(nextId);
                setLeadCode(generateLeadCode(nextId));
                const ent = entities.find((item) => item.id === nextId);
                if (ent) setNewPageRef(`${getWebsiteHost(ent, ent.id)}/contact`);
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              {entities.map((ent) => (
                <option key={ent.id} value={ent.id}>
                  {ent.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Lead Source</label>
            <select
              value={newSourceType}
              onChange={(e) => setNewSourceType(e.target.value as 'organic' | 'google_ads')}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              <option value="organic">Organic Website Form</option>
              <option value="google_ads">Google Ads</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Initial Stage</label>
            <select
              value={newStage}
              onChange={(e) => setNewStage(e.target.value as LeadStage)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            >
              {PIPELINE_STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} — {s.description}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Core Client Contact */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Company / Trade Name</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Falcon Ventures FZCO"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Contact Person</label>
            <input
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Amira Al Zaabi"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="amira@falconventures.ae"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Phone / WhatsApp</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Deal Value (AED)</label>
            <input
              type="number"
              min={0}
              value={dealValueAed}
              onChange={(e) => setDealValueAed(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white font-mono"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Page Reference URL</label>
            <input
              type="text"
              value={newPageRef}
              onChange={(e) => setNewPageRef(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white font-mono"
            />
          </div>
        </div>

        {/* Toggle Extended Sections A / B / C */}
        <button
          type="button"
          onClick={() => setShowExtended((p) => !p)}
          className="w-full flex items-center justify-between px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F141F] text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          <span>Lead &amp; Customer Info, Business Requirements (Simply Biz), Sales Details</span>
          {showExtended ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showExtended && (
          <div className="space-y-5">
            {/* A. Lead and customer information */}
            <div className="space-y-2.5 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F141F]">
              <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                A. Lead &amp; Customer Information
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Lead ID</label>
                  <input
                    type="text"
                    readOnly
                    value={leadCode}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#161E2E] text-slate-700 dark:text-slate-300"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Customer Type</label>
                  <select
                    value={customerType}
                    onChange={(e) => setCustomerType(e.target.value as CustomerType)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {CUSTOMER_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Country of Residence</label>
                  <select
                    value={countryOfResidence}
                    onChange={(e) => setCountryOfResidence(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Nationality</label>
                  <select
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Preferred Contact Method</label>
                  <select
                    value={preferredContactMethod}
                    onChange={(e) => setPreferredContactMethod(e.target.value as PreferredContactMethod)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {PREFERRED_CONTACT_METHOD_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Preferred Contact Time</label>
                  <select
                    value={preferredContactTime}
                    onChange={(e) => setPreferredContactTime(e.target.value as PreferredContactTime)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {PREFERRED_CONTACT_TIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Shareholders</label>
                  <select
                    value={shareholdersCount}
                    onChange={(e) => setShareholdersCount(e.target.value as ShareholdersCountOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {SHAREHOLDERS_COUNT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Visas Required</label>
                  <select
                    value={visasRequired}
                    onChange={(e) => setVisasRequired(e.target.value as VisasRequiredOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {VISAS_REQUIRED_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* B. Business requirements */}
            <div className="space-y-2.5 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F141F]">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                B. Business Requirements
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Service Required</label>
                  <select
                    value={serviceRequired}
                    onChange={(e) => setServiceRequired(e.target.value as ServiceRequiredOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {SERVICE_REQUIRED_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Jurisdiction</label>
                  <select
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
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Preferred Free Zone</label>
                  <select
                    value={preferredFreeZone}
                    onChange={(e) => setPreferredFreeZone(e.target.value as PreferredFreeZoneOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {PREFERRED_FREE_ZONE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Business Activity</label>
                  <select
                    value={businessActivity}
                    onChange={(e) => setBusinessActivity(e.target.value as BusinessActivityOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {BUSINESS_ACTIVITY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Licence Type</label>
                  <select
                    value={licenceType}
                    onChange={(e) => setLicenceType(e.target.value as LicenceTypeOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {LICENCE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Office Requirement</label>
                  <select
                    value={officeRequirement}
                    onChange={(e) => setOfficeRequirement(e.target.value as OfficeRequirementOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {OFFICE_REQUIREMENT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Bank Account Required</label>
                  <select
                    value={bankAccountRequired}
                    onChange={(e) => setBankAccountRequired(e.target.value as BankAccountRequiredOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {BANK_ACCOUNT_REQUIRED_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Tax Registration Required</label>
                  <select
                    value={taxRegistrationRequired}
                    onChange={(e) => setTaxRegistrationRequired(e.target.value as TaxRegistrationRequiredOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {TAX_REGISTRATION_REQUIRED_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Urgency</label>
                  <select
                    value={urgency}
                    onChange={(e) => setUrgency(e.target.value as UrgencyOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {URGENCY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* C. Sales & follow-up */}
            <div className="space-y-2.5 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F141F]">
              <h4 className="text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                C. Sales &amp; Follow-Up Information
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Assigned Salesperson</label>
                  <select
                    value={assignedToName}
                    onChange={(e) => setAssignedToName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    <option value={userName || 'Advisor'}>{userName || 'Advisor'}</option>
                    {teamMembers
                      .filter((m) => m.displayName !== userName)
                      .map((m) => (
                        <option key={m.id} value={m.displayName}>
                          {m.displayName}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Lead Priority</label>
                  <select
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
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Lead Temperature</label>
                  <select
                    value={leadTemperature}
                    onChange={(e) => setLeadTemperature(e.target.value as LeadTemperature)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {LEAD_TEMPERATURE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Next Follow-up Date</label>
                  <input
                    type="date"
                    value={nextFollowUpAt}
                    onChange={(e) => setNextFollowUpAt(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Next Follow-up Action</label>
                  <select
                    value={nextFollowUpAction}
                    onChange={(e) => setNextFollowUpAction(e.target.value as FollowUpActionOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {FOLLOW_UP_ACTION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Quotation Sent</label>
                  <select
                    value={quotationSent}
                    onChange={(e) => setQuotationSent(e.target.value as QuotationSentOption)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  >
                    {QUOTATION_SENT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Quotation Amount (AED)</label>
                  <input
                    type="number"
                    min={0}
                    value={quotationAmountAed}
                    onChange={(e) => setQuotationAmountAed(e.target.value)}
                    placeholder="e.g. 28500"
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Expected Closing Date</label>
                  <input
                    type="date"
                    value={expectedClosingDate}
                    onChange={(e) => setExpectedClosingDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Inquiry details..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161E2E] text-slate-900 dark:text-white"
          />
        </div>

        {formError && (
          <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs font-medium text-rose-700 dark:text-rose-300">
            {formError}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-60"
          >
            {saving ? 'Saving Lead...' : 'Save Lead'}
          </button>
        </div>
      </form>
    </div>
  );
};
