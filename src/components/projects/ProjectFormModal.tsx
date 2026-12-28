import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Person, Project, ProjectStatus } from '../../types';
import { buildStagesForProjectType } from '../../db/seedData';
import { findPersonMatch } from '../../utils/dataIntegrity';
import { calculateContractSummary } from '../../utils/financialLedger';
import { formatAmount, generateId, todayIsoDate } from '../../utils/format';
import { FloatingWindow } from '../layout/FloatingWindow';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { CleanNumericInput, MoneyInput } from '../common/FormattedNumberInput';

interface ProjectFormModalProps {
  initial?: Project | null;
  processTemplates: Record<string, string[]>;
  deviceId: string;
  people?: Person[];
  onEnsurePerson?: (
    fullName: string,
    roleTitle: string,
    department?: string
  ) => Promise<Person | null>;
  onSave: (project: Project, isNew: boolean) => Promise<void>;
  onClose: () => void;
}

const PROJECT_STATUSES: ProjectStatus[] = [
  'شروع‌نشده',
  'در حال اجرا',
  'دارای مشکل',
  'متوقف',
  'تکمیل‌شده',
];

export const ProjectFormModal: React.FC<ProjectFormModalProps> = ({
  initial,
  processTemplates,
  deviceId,
  people = [],
  onEnsurePerson,
  onSave,
  onClose,
}) => {
  const isNew = !initial;
  const availableTypes = Array.from(
    new Set(['فرهنگی', 'عمرانی', 'بهسازی', 'مرمت', ...Object.keys(processTemplates)])
  );
  const isInitialCustomType = Boolean(initial?.type && !availableTypes.includes(initial.type));

  const [code, setCode] = useState(
    initial?.code ?? `TF-${new Date().getFullYear()}-${Math.floor(10 + Math.random() * 89)}`
  );
  const [title, setTitle] = useState(initial?.title ?? '');
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  const [type, setType] = useState(initial?.type ?? 'عمرانی');
  const [customTypeMode, setCustomTypeMode] = useState(isInitialCustomType);
  const [serviceScope, setServiceScope] = useState(initial?.serviceScope ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [responsibleDepartment, setResponsibleDepartment] = useState(
    initial?.responsibleDepartment ?? 'دفتر فنی اداره گلزار شهدا'
  );
  const [relatedUnits, setRelatedUnits] = useState(initial?.relatedUnits ?? '');
  const [client, setClient] = useState(initial?.client ?? 'اداره گلزار شهدا');

  const [contractor, setContractor] = useState(initial?.contractor ?? '');
  const [contractorPersonId, setContractorPersonId] = useState(initial?.contractorPersonId ?? '');
  const [contractorRepName, setContractorRepName] = useState(initial?.contractorRepName ?? '');
  const [contactPhone, setContactPhone] = useState(initial?.contactPhone ?? '');
  const [supervisorName, setSupervisorName] = useState(initial?.supervisorName ?? '');
  const [supervisorId, setSupervisorId] = useState(initial?.supervisorId ?? '');
  const [consultantName, setConsultantName] = useState(initial?.consultantName ?? '');
  const [consultantId, setConsultantId] = useState(initial?.consultantId ?? '');
  const [followUpOwner, setFollowUpOwner] = useState(initial?.followUpOwner ?? '');
  const [followUpOwnerId, setFollowUpOwnerId] = useState(initial?.followUpOwnerId ?? '');
  const [autoEnsurePeople, setAutoEnsurePeople] = useState(true);

  const [contractNumber, setContractNumber] = useState(initial?.contractNumber ?? '');
  const [contractDate, setContractDate] = useState(initial?.contractDate ?? '');
  const [initialContractAmount, setInitialContractAmount] = useState(() => {
    const raw = initial?.initialContractAmount ?? initial?.contractAmount ?? 0;
    return raw > 0 ? String(raw) : '';
  });
  const [contractDuration, setContractDuration] = useState(initial?.contractDuration ?? '');
  const [notificationDate, setNotificationDate] = useState(
    initial?.notificationDate ?? todayIsoDate()
  );
  const [plannedStartDate, setPlannedStartDate] = useState(initial?.plannedStartDate ?? '');
  const [plannedEndDate, setPlannedEndDate] = useState(initial?.plannedEndDate ?? '');
  const [has25PercentAuthorization, setHas25PercentAuthorization] = useState(
    Boolean(initial?.has25PercentAuthorization)
  );
  const [authorizationDocRef, setAuthorizationDocRef] = useState(
    initial?.authorizationDocRef ?? ''
  );
  const [fiscalYear, setFiscalYear] = useState(initial?.fiscalYear ?? '');
  const [budgetCode, setBudgetCode] = useState(initial?.budgetCode ?? '');
  const [fundingSource, setFundingSource] = useState(initial?.fundingSource ?? '');

  const [ceoOrderNumber, setCeoOrderNumber] = useState(initial?.ceoOrderNumber ?? '');
  const [ceoOrderDate, setCeoOrderDate] = useState(initial?.ceoOrderDate ?? '');
  const [ceoOrderNotes, setCeoOrderNotes] = useState(initial?.ceoOrderNotes ?? '');
  const [status, setStatus] = useState<ProjectStatus>(initial?.status ?? 'شروع‌نشده');
  const [physicalProgress, setPhysicalProgress] = useState(() => {
    const raw = initial?.physicalProgress ?? 0;
    return raw > 0 ? String(raw) : '';
  });
  const [latestActionSummary, setLatestActionSummary] = useState(
    initial?.latestActionSummary ?? ''
  );
  const [description, setDescription] = useState(initial?.description ?? '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const approvedAmendmentsSum = (initial?.contractAmendments ?? [])
    .filter((a) => a.approved)
    .reduce((sum, a) => sum + Number(a.amountChange || 0), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErr('لطفاً نام و موضوع پروژه را وارد کنید.');
      return;
    }
    const cleanType = type.trim() || 'عمرانی';
    setSaving(true);
    try {
      let resolvedContractorId =
        contractorPersonId || findPersonMatch(people, contractor)?.id || undefined;
      let resolvedSupervisorId =
        supervisorId || findPersonMatch(people, supervisorName)?.id || undefined;
      let resolvedConsultantId =
        consultantId || findPersonMatch(people, consultantName)?.id || undefined;
      let resolvedFollowUpId =
        followUpOwnerId || findPersonMatch(people, followUpOwner)?.id || undefined;

      if (autoEnsurePeople && onEnsurePerson) {
        if (contractor.trim() && !resolvedContractorId) {
          const p = await onEnsurePerson(contractor.trim(), 'پیمانکار / مجری', 'پیمانکاران');
          if (p) resolvedContractorId = p.id;
        }
        if (supervisorName.trim() && !resolvedSupervisorId) {
          const p = await onEnsurePerson(supervisorName.trim(), 'ناظر پروژه', 'دفتر فنی');
          if (p) resolvedSupervisorId = p.id;
        }
        if (consultantName.trim() && !resolvedConsultantId) {
          const p = await onEnsurePerson(consultantName.trim(), 'مشاور پروژه', 'مشاورین');
          if (p) resolvedConsultantId = p.id;
        }
        if (followUpOwner.trim() && !resolvedFollowUpId) {
          const p = await onEnsurePerson(
            followUpOwner.trim(),
            'مسئول پیگیری پروژه',
            responsibleDepartment.trim() || 'دفتر فنی'
          );
          if (p) resolvedFollowUpId = p.id;
        }
      }

      const stages =
        initial?.stages && initial.type === cleanType
          ? initial.stages
          : buildStagesForProjectType(cleanType, processTemplates);

      const initialAmt = Math.max(0, Number(initialContractAmount) || 0);
      const effectiveContractAmount = Math.max(0, initialAmt + approvedAmendmentsSum);
      const now = new Date().toISOString();

      const project: Project = {
        ...initial,
        id: initial?.id ?? generateId('proj'),
        code: code.trim() || generateId('TF'),
        title: title.trim(),
        type: cleanType,
        serviceScope: serviceScope.trim() || undefined,
        location: location.trim(),
        responsibleDepartment: responsibleDepartment.trim(),
        relatedUnits: relatedUnits.trim() || undefined,
        client: client.trim(),
        contractor: contractor.trim(),
        contractorPersonId: resolvedContractorId,
        contractorRepName: contractorRepName.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        supervisorName: supervisorName.trim() || undefined,
        supervisorId: resolvedSupervisorId,
        consultantName: consultantName.trim() || undefined,
        consultantId: resolvedConsultantId,
        followUpOwner: followUpOwner.trim() || undefined,
        followUpOwnerId: resolvedFollowUpId,
        contractNumber: contractNumber.trim(),
        contractDate,
        initialContractAmount: initialAmt,
        contractAmount: effectiveContractAmount,
        contractDuration: contractDuration.trim(),
        notificationDate,
        plannedStartDate: plannedStartDate || undefined,
        plannedEndDate: plannedEndDate || undefined,
        has25PercentAuthorization,
        authorizationDocRef: authorizationDocRef.trim() || undefined,
        fiscalYear: fiscalYear.trim() || undefined,
        budgetCode: budgetCode.trim() || undefined,
        fundingSource: fundingSource.trim() || undefined,
        ceoOrderNumber: ceoOrderNumber.trim(),
        ceoOrderDate,
        ceoOrderNotes: ceoOrderNotes.trim(),
        status,
        physicalProgress: Math.max(0, Math.min(100, Number(physicalProgress) || 0)),
        latestActionSummary: latestActionSummary.trim() || undefined,
        description: description.trim(),
        stages,
        contractAmendments: initial?.contractAmendments ?? [],
        scheduleHistory: initial?.scheduleHistory ?? [],
        overrideLogs: initial?.overrideLogs ?? [],
        isSample: false,
        createdAt: initial?.createdAt ?? now,
        updatedAt: now,
        updatedByDevice: deviceId,
      };
      // Ensure summary matches consistent ledger state
      const summary = calculateContractSummary(project);
      project.contractAmount = summary.modifiedContractAmount;

      await onSave(project, isNew);
      onClose();
    } catch {
      setErr('ذخیره‌سازی پروژه با خطا مواجه شد.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FloatingWindow
      title={isNew ? 'ثبت پرونده پروژه جدید' : `ویرایش پرونده پروژه: ${initial?.title}`}
      onClose={onClose}
      width={860}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && (
          <div className="border border-[#DFC0C0] bg-[#FAF0F0] px-3 py-2 text-xs text-[#B43E3E]">
            {err}
          </div>
        )}

        <datalist id="project-people-suggestions">
          {people
            .filter((p) => p.active)
            .map((p) => (
              <option key={p.id} value={p.fullName}>
                {p.roleTitle}
              </option>
            ))}
        </datalist>

        {/* ۱. مشخصات اصلی پروژه و عوامل اجرایی (پُرکاربرد و ضروری) */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                نام و موضوع پروژه *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                placeholder="مثال: بهسازی و روشنایی قطعه ۱۶"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5B6268]">کد پروژه</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm tabular-nums text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5B6268]">وضعیت پروژه</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
              >
                {PROJECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5B6268]">محل اجرا</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5B6268]">محدوده / شرح خدمات</label>
              <input
                type="text"
                value={serviceScope}
                onChange={(e) => setServiceScope(e.target.value)}
                placeholder="مثال: اجرای جدول‌گذاری، روشنایی و کف‌سازی"
                className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-[#E2DDD0] pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#243B5A]">
                کارفرما، پیمانکار و ناظر
              </div>
              {onEnsurePerson && (
                <label className="flex items-center gap-1.5 text-[11px] text-[#5B6573] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoEnsurePeople}
                    onChange={(e) => setAutoEnsurePeople(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#243B5A]"
                  />
                  <span>ثبت خودکار پیمانکار / ناظر / مسئول در بانک اشخاص</span>
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">کارفرما</label>
                <input
                  type="text"
                  value={client}
                  onChange={(e) => setClient(e.target.value)}
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">پیمانکار یا مجری</label>
                <input
                  type="text"
                  list="project-people-suggestions"
                  value={contractor}
                  onChange={(e) => {
                    const v = e.target.value;
                    setContractor(v);
                    const matched = findPersonMatch(people, v);
                    setContractorPersonId(matched?.id ?? '');
                  }}
                  placeholder="انتخاب یا تایپ نام..."
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">ناظر پروژه</label>
                <input
                  type="text"
                  list="project-people-suggestions"
                  value={supervisorName}
                  onChange={(e) => {
                    setSupervisorName(e.target.value);
                    setSupervisorId(findPersonMatch(people, e.target.value)?.id ?? '');
                  }}
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">مشاور پروژه</label>
                <input
                  type="text"
                  list="project-people-suggestions"
                  value={consultantName}
                  onChange={(e) => {
                    setConsultantName(e.target.value);
                    setConsultantId(findPersonMatch(people, e.target.value)?.id ?? '');
                  }}
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-[#E2DDD0] pt-4 space-y-3">
            <div className="text-xs font-semibold text-[#243B5A]">
              مبلغ اولیه قرارداد و برنامه زمانی اصلی
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                  مبلغ اولیه قرارداد (ریال)
                </label>
                <MoneyInput
                  value={initialContractAmount}
                  onValueChange={(_num, cleanStr) => setInitialContractAmount(cleanStr)}
                  placeholder="مبلغ قرارداد به ریال"
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                />
                {approvedAmendmentsSum !== 0 && (
                  <div className="mt-1 text-[11px] tabular-nums text-[#5B6573]">
                    اصلاح‌شده: {formatAmount(Math.max(0, (Number(initialContractAmount) || 0) + approvedAmendmentsSum))}
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                  تاریخ شروع برنامه‌ای
                </label>
                <JalaliDateInput
                  value={plannedStartDate}
                  onChange={setPlannedStartDate}
                  ariaLabel="تاریخ شروع برنامه‌ای"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">مدت قرارداد</label>
                <input
                  type="text"
                  value={contractDuration}
                  onChange={(e) => setContractDuration(e.target.value)}
                  placeholder="مثال: ۶ ماه شمسی"
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">تاریخ ابلاغ</label>
                <JalaliDateInput
                  value={notificationDate}
                  onChange={setNotificationDate}
                  ariaLabel="تاریخ ابلاغ شمسی"
                />
              </div>
            </div>
          </div>
        </div>

        {/* ۲. اطلاعات تکمیلی (جمع‌شده به‌صورت پیش‌فرض برای سادگی کار روزمره) */}
        <div className="rounded-lg border border-[#E2DDD0] bg-[#FAF8F3]">
          <button
            type="button"
            onClick={() => setShowAdvancedFields((prev) => !prev)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-[#243B5A] hover:bg-[#F3EFE6] cursor-pointer"
          >
            <span>اطلاعات تکمیلی قرارداد، کدهای بودجه، دستور مدیرعامل و سوابق</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5B6573]">
              <span>{showAdvancedFields ? 'بستن بخش تکمیلی' : 'نمایش فیلدهای تکمیلی'}</span>
              {showAdvancedFields ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </span>
          </button>

          {showAdvancedFields && (
            <div className="space-y-4 border-t border-[#E2DDD0] bg-white p-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">نوع پروژه</label>
                  {!customTypeMode ? (
                    <select
                      value={type}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setCustomTypeMode(true);
                          setType('');
                        } else {
                          setType(e.target.value);
                        }
                      }}
                      className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                    >
                      {availableTypes.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                      <option value="__custom__">سایر (ورود نوع دلخواه...)</option>
                    </select>
                  ) : (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={type}
                        onChange={(e) => setType(e.target.value)}
                        placeholder="نوع پروژه دلخواه..."
                        className="flex-1 border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCustomTypeMode(false);
                          setType('عمرانی');
                        }}
                        className="border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 text-xs text-[#5B6573] cursor-pointer"
                      >
                        لیست
                      </button>
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                    پیشرفت فیزیکی (درصد)
                  </label>
                  <CleanNumericInput
                    min={0}
                    max={100}
                    unitLabel="درصد"
                    value={physicalProgress}
                    onValueChange={(_num, cleanStr) => setPhysicalProgress(cleanStr)}
                    placeholder="۰ تا ۱۰۰"
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                    حوزه یا معاونت متولی
                  </label>
                  <input
                    type="text"
                    value={responsibleDepartment}
                    onChange={(e) => setResponsibleDepartment(e.target.value)}
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                    نماینده پیمانکار
                  </label>
                  <input
                    type="text"
                    value={contractorRepName}
                    onChange={(e) => setContractorRepName(e.target.value)}
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">مسئول پیگیری</label>
                  <input
                    type="text"
                    list="project-people-suggestions"
                    value={followUpOwner}
                    onChange={(e) => {
                      setFollowUpOwner(e.target.value);
                      setFollowUpOwnerId(findPersonMatch(people, e.target.value)?.id ?? '');
                    }}
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">تلفن / راه ارتباطی</label>
                  <input
                    type="text"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm tabular-nums text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">واحدهای مرتبط</label>
                  <input
                    type="text"
                    value={relatedUnits}
                    onChange={(e) => setRelatedUnits(e.target.value)}
                    placeholder="اداره گلزار شهدا، معاونت فنی..."
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">شماره قرارداد</label>
                  <input
                    type="text"
                    value={contractNumber}
                    onChange={(e) => setContractNumber(e.target.value)}
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">تاریخ قرارداد</label>
                  <JalaliDateInput
                    value={contractDate}
                    onChange={setContractDate}
                    ariaLabel="تاریخ قرارداد شمسی"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                    تاریخ پایان برنامه‌ای
                  </label>
                  <JalaliDateInput
                    value={plannedEndDate}
                    onChange={setPlannedEndDate}
                    ariaLabel="تاریخ پایان برنامه‌ای"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">سال مالی</label>
                  <input
                    type="text"
                    value={fiscalYear}
                    onChange={(e) => setFiscalYear(e.target.value)}
                    placeholder="مثال: ۱۴۰۵"
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm tabular-nums text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">کد بودجه / ردیف</label>
                  <input
                    type="text"
                    value={budgetCode}
                    onChange={(e) => setBudgetCode(e.target.value)}
                    placeholder="کد بودجه مصوب..."
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm tabular-nums text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5B6268]">محل تأمین اعتبار</label>
                  <input
                    type="text"
                    value={fundingSource}
                    onChange={(e) => setFundingSource(e.target.value)}
                    placeholder="عمرانی / تملک دارایی / جاری..."
                    className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] p-3">
                <label className="flex items-center gap-2 text-xs font-medium text-[#243B5A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={has25PercentAuthorization}
                    onChange={(e) => setHas25PercentAuthorization(e.target.checked)}
                    className="h-4 w-4 accent-[#243B5A]"
                  />
                  <span>دارای مجوز رسمی افزایش ۲۵٪ سقف قرارداد (بدون افزودن خودکار بدون مجوز)</span>
                </label>
                <input
                  type="text"
                  value={authorizationDocRef}
                  onChange={(e) => setAuthorizationDocRef(e.target.value)}
                  disabled={!has25PercentAuthorization}
                  placeholder="شماره و تاریخ نامه مجوز ۲۵٪..."
                  className="w-full border border-[#CEC7B6] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#2B3033] disabled:opacity-50"
                />
              </div>

              <div className="border-t border-[#E2DDD0] pt-3">
                <div className="mb-2.5 text-xs font-semibold text-[#243B5A]">
                  اطلاعات دستور ابلاغ مدیرعامل
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                      شماره دستور مدیرعامل
                    </label>
                    <input
                      type="text"
                      value={ceoOrderNumber}
                      onChange={(e) => setCeoOrderNumber(e.target.value)}
                      className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                      تاریخ دستور مدیرعامل
                    </label>
                    <JalaliDateInput
                      value={ceoOrderDate}
                      onChange={setCeoOrderDate}
                      ariaLabel="تاریخ دستور مدیرعامل شمسی"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                      ملاحظات دستور ابلاغ
                    </label>
                    <input
                      type="text"
                      value={ceoOrderNotes}
                      onChange={(e) => setCeoOrderNotes(e.target.value)}
                      className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">
                  خلاصه آخرین اقدام انجام‌شده (اختیاری)
                </label>
                <input
                  type="text"
                  value={latestActionSummary}
                  onChange={(e) => setLatestActionSummary(e.target.value)}
                  placeholder="مثال: بازدید مشترک ناظر و پیمانکار جهت تطبیق احجام..."
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#5B6268]">توضیحات و سوابق</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#E2DDD0] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="border border-[#CEC7B6] bg-[#FFFFFF] px-4 py-2 text-sm text-[#2B3033] hover:bg-[#F3EFE6] cursor-pointer"
          >
            انصراف
          </button>
          <button
            type="submit"
            disabled={saving}
            className="border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-sm font-medium text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'در حال ذخیره...' : isNew ? 'ثبت پروژه' : 'ذخیره تغییرات'}
          </button>
        </div>
      </form>
    </FloatingWindow>
  );
};
