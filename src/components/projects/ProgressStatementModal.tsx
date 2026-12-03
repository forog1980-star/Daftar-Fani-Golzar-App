import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  FileSpreadsheet,
  FileText,
  GitBranch,
  History,
  PenTool,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
} from 'lucide-react';
import {
  DefectResolutionStatus,
  OverrideAuditEntry,
  ProgressStatement,
  ProgressStatementStatus,
  Project,
  StatementWorkflowStage,
  StatementWorkflowStageStatus,
  TechnicalReviewResult,
} from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import {
  checkDuplicateStatementNumber,
  createOverrideAuditEntry,
} from '../../utils/dataIntegrity';
import { calculateContractSummary } from '../../utils/financialLedger';
import {
  buildOfficialStatementExportPayload,
  numberToPersianWords,
} from '../../utils/officialStatementForm';
import {
  exportOfficialStatementPdfFile,
  exportOfficialStatementWordDocx,
  printOfficialStatementPdf,
} from '../../utils/officialStatementWordExporter';
import {
  calculateStatementFinancials,
  DEFAULT_STATEMENT_TYPES,
  PROGRESS_STATEMENT_STATUSES,
} from '../../utils/statementCalculations';
import { exportToExcelXlsx } from '../../utils/exportEngine';
import {
  formatJalaliDateTime,
  formatPercent,
  formatRial,
  toPersianDigits,
} from '../../utils/format';
import { MoneyInput } from '../common/FormattedNumberInput';
import { FloatingWindow } from '../layout/FloatingWindow';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { DiscrepancyComparisonPanel } from '../common/DiscrepancyComparisonPanel';
import { SignatureBlockEditor } from '../documents/SignatureBlockEditor';
import {
  CodeTextField,
  LetterNumberInput,
  PersonRolePickerInput,
} from '../forms/orgFormFieldControls';

import { StatementPaperSheetEditor } from './StatementPaperSheetEditor';

type SectionTab =
  | 'sheet'
  | 'basic'
  | 'financial'
  | 'technical'
  | 'workflow'
  | 'signatures'
  | 'history';

const WORKFLOW_STATUS_OPTIONS: StatementWorkflowStageStatus[] = [
  'در انتظار',
  'در حال بررسی',
  'تأییدشده',
  'نیازمند اصلاح',
  'عودت‌شده',
  'متوقف / عودت',
  'عدم نیاز',
];

const TECHNICAL_RESULT_OPTIONS: TechnicalReviewResult[] = [
  'در انتظار بررسی',
  'تأیید فنی',
  'تأیید فنی مشروط',
  'نیازمند رفع نقص',
  'عدم تأیید فنی',
];

const DEFECT_STATUS_OPTIONS: DefectResolutionStatus[] = [
  'فاقد نقص',
  'در دست رفع توسط پیمانکار',
  'رفع‌شده و تأیید مجدد',
  'باقی‌مانده',
];

interface ProgressStatementModalProps {
  project: Project;
  initial: ProgressStatement;
  isNew: boolean;
  store: AppStore;
  onClose: () => void;
  onSaved?: (saved: ProgressStatement) => void;
}

export const ProgressStatementModal: React.FC<ProgressStatementModalProps> = ({
  project,
  initial,
  isNew,
  store,
  onClose,
  onSaved,
}) => {
  const [section, setSection] = useState<SectionTab>('sheet');
  const [showAdvancedTabs, setShowAdvancedTabs] = useState(false);
  const [form, setForm] = useState<ProgressStatement>(initial);
  const [customTypeMode, setCustomTypeMode] = useState(
    !DEFAULT_STATEMENT_TYPES.includes(initial.statementType)
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const currentAmountInputRef = useRef<HTMLInputElement | null>(null);

  const computed = useMemo(() => calculateStatementFinancials(form), [form]);
  const projectContractSummary = useMemo(() => calculateContractSummary(project), [project]);

  const duplicateCheck = useMemo(
    () =>
      checkDuplicateStatementNumber(
        store.progressStatements,
        project.id,
        form.statementNumber,
        isNew ? undefined : form.id
      ),
    [store.progressStatements, project.id, form.statementNumber, isNew, form.id]
  );

  // Detect project dossier vs statement discrepancies
  const dossierDiffs = useMemo(() => {
    const diffs: string[] = [];
    if (project.contractor && form.contractorName.trim() !== project.contractor.trim()) {
      diffs.push('نام پیمانکار با پرونده پروژه متفاوت است');
    }
    if (project.contractNumber && form.contractOrOrderNumber.trim() !== project.contractNumber.trim()) {
      diffs.push('شماره قرارداد با پرونده پروژه متفاوت است');
    }
    if (
      projectContractSummary.initialContractAmount > 0 &&
      Math.abs(form.initialContractAmount - projectContractSummary.initialContractAmount) >= 1
    ) {
      diffs.push('مبلغ اولیه قرارداد با پرونده پروژه متفاوت است');
    }
    if (
      Math.abs(form.contractAdjustmentAmount - projectContractSummary.approvedAmendmentsAmount) >= 1
    ) {
      diffs.push('جمع الحاقیه‌های مصوب پرونده با تعدیل قرارداد صورت‌وضعیت متفاوت است');
    }
    return diffs;
  }, [form, project, projectContractSummary]);

  const patchForm = (patch: Partial<ProgressStatement>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const updateStage = (key: StatementWorkflowStage['key'], patch: Partial<StatementWorkflowStage>) => {
    setForm((prev) => ({
      ...prev,
      workflowStages: prev.workflowStages.map((st) =>
        st.key === key ? { ...st, ...patch } : st
      ),
    }));
  };

  const applyFromProjectDossier = () => {
    const audit = createOverrideAuditEntry({
      fieldKey: 'project_dossier_sync',
      fieldLabel: 'همگام‌سازی مشخصات و قرارداد با پرونده پروژه',
      previousValue: `${form.contractorName} / ${form.initialContractAmount}`,
      newValue: `${project.contractor} / ${projectContractSummary.initialContractAmount}`,
      source: 'پرونده پروژه',
      reason: 'اعمال مقادیر مرجع پرونده پروژه به صورت‌وضعیت',
      confirmer: store.settings.deviceName || 'کاربر دفتر فنی',
    });
    setForm((prev) => ({
      ...prev,
      contractorName: project.contractor || prev.contractorName,
      contractOrOrderNumber: project.contractNumber || prev.contractOrOrderNumber,
      initialContractAmount: projectContractSummary.initialContractAmount,
      contractAdjustmentAmount: projectContractSummary.approvedAmendmentsAmount,
      overrideLogs: [...(prev.overrideLogs ?? []), audit],
    }));
  };

  const buildSnapshotStatement = (): ProgressStatement => ({
    ...form,
    statementNumber: form.statementNumber.trim(),
    statementType: form.statementType.trim() || 'موقت',
    contractOrOrderNumber: form.contractOrOrderNumber.trim(),
    contractorName: form.contractorName.trim(),
    vatAmount: computed.effectiveVatAmount,
    penaltiesAmount: computed.effectivePenaltiesAmount,
    workShortfallAmount: computed.effectiveWorkShortfallAmount,
    penaltiesAndShortfall: computed.effectivePenaltiesAndShortfall,
    modifiedContractAmount: computed.modifiedContractAmount,
    allowedCeilingAmount: computed.allowedCeilingAmount,
    cumulativeAmount: computed.cumulativeAmount,
    netPayableAmount: computed.netPayableAmount,
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.statementNumber.trim()) {
      setSection('sheet');
      setShowAdvancedTabs(false);
      setErrorMsg('وارد کردن «شماره صورت‌وضعیت» در بالای برگه الزامی است.');
      return;
    }
    if (!form.receiptDate.trim()) {
      patchForm({ receiptDate: new Date().toISOString().slice(0, 10) });
    }
    if (duplicateCheck.isDuplicate) {
      if (!form.duplicateOverrideConfirmed || !form.duplicateOverrideReason?.trim()) {
        setSection('sheet');
        setShowAdvancedTabs(false);
        setErrorMsg(
          'شماره صورت‌وضعیت تکراری است. برای جلوگیری از ثبت اشتباه، یا شماره را اصلاح کنید یا تیک تأیید و دلیل صریح را وارد نمایید.'
        );
        return;
      }
    }

    setErrorMsg('');
    setSaving(true);
    try {
      const prepared = buildSnapshotStatement();
      if (duplicateCheck.isDuplicate && prepared.duplicateOverrideConfirmed) {
        const dupAudit: OverrideAuditEntry = createOverrideAuditEntry({
          fieldKey: 'statementNumber',
          fieldLabel: 'شماره صورت‌وضعیت تکراری',
          previousValue: duplicateCheck.existingStatement?.statementNumber ?? '',
          newValue: prepared.statementNumber,
          source: 'ثبت شماره تکراری با تأیید صریح',
          reason: prepared.duplicateOverrideReason?.trim() || 'تأیید کاربر',
          confirmer: store.settings.deviceName || 'کاربر دفتر فنی',
        });
        prepared.overrideLogs = [...(prepared.overrideLogs ?? []), dupAudit];
      }
      const saved = await store.saveProgressStatement(prepared, isNew);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در ذخیره‌سازی صورت‌وضعیت');
    } finally {
      setSaving(false);
    }
  };

  const handleExportWord = async () => {
    setErrorMsg('');
    const outcome = await exportOfficialStatementWordDocx(
      buildSnapshotStatement(),
      `صورت-وضعیت-${project.code}-${form.statementNumber || 'جدید'}`,
      store.settings.statementDefaults
    );
    if (!outcome.ok && !outcome.cancelled) {
      setErrorMsg(outcome.error || 'خروجی Word صورت‌وضعیت ذخیره نشد.');
    }
  };

  const handleExportExcel = async () => {
    setErrorMsg('');
    const payload = buildOfficialStatementExportPayload(
      buildSnapshotStatement(),
      store.settings.letterhead,
      store.settings.statementDefaults
    );
    const outcome = await exportToExcelXlsx(
      payload,
      `صورت-وضعیت-${project.code}-${form.statementNumber || 'جدید'}`
    );
    if (!outcome.ok && !outcome.cancelled) {
      setErrorMsg(outcome.error || 'خروجی Excel صورت‌وضعیت ذخیره نشد.');
    }
  };

  const handleDownloadPdf = async () => {
    setErrorMsg('');
    try {
      const outcome = await exportOfficialStatementPdfFile(
        buildSnapshotStatement(),
        `صورت-وضعیت-${project.code}-${form.statementNumber || 'رسمی'}`,
        store.settings.statementDefaults
      );
      if (!outcome.ok && !outcome.cancelled) {
        setErrorMsg(outcome.error || 'تولید فایل PDF صورت‌وضعیت ناموفق بود.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در تولید فایل PDF صورت‌وضعیت.');
    }
  };

  const handlePrintPdf = async () => {
    setErrorMsg('');
    const outcome = await printOfficialStatementPdf(
      buildSnapshotStatement(),
      store.settings.statementDefaults,
      `صورت-وضعیت-${project.code}-${form.statementNumber || 'چاپ'}`
    );
    if (outcome && !outcome.ok && !outcome.cancelled) {
      setErrorMsg(outcome.error || 'چاپ مستقیم ناموفق بود؛ از دکمه «خروجی PDF» استفاده کنید.');
    }
  };

  const advancedTabs: Array<{
    key: SectionTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'financial', label: 'مالی و کسورات تفصیلی', icon: Calculator },
    { key: 'basic', label: 'تاریخ‌ها و کد پروژه', icon: ClipboardCheck },
    { key: 'technical', label: 'کنترل فنی دفتر فنی', icon: ShieldAlert },
    { key: 'workflow', label: 'گردش ارجاع ۷مرحله‌ای', icon: GitBranch },
    { key: 'signatures', label: 'امضاهای تاریخی', icon: PenTool },
    { key: 'history', label: `تاریخچه (${toPersianDigits(form.history.length)})`, icon: History },
  ];

  const penaltiesVal = form.penaltiesAmount ?? form.penaltiesAndShortfall ?? 0;
  const shortfallVal = form.workShortfallAmount ?? 0;

  return (
    <FloatingWindow
      title={`رسیدگی به صورت‌وضعیت ـ مدیریت اداره گلزار شهدا (${project.code})`}
      onClose={onClose}
      width={980}
    >
      <form onSubmit={handleSave} className="space-y-4">
        {/* Top Summary Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] px-4 py-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-bold text-[#1D3250]">
              {project.code} — {project.title}
            </div>
            <div className="text-[11px] text-[#5B6573]">
              صورت‌وضعیت شماره {toPersianDigits(form.statementNumber || '—')} ({form.statementType}) · وضعیت:{' '}
              <strong className="text-[#243B5A]">{form.status}</strong>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <div>
              <span className="text-[#788290]">مبلغ فعلی: </span>
              <strong className="text-[#243B5A]">{formatRial(form.currentStatementAmount)}</strong>
            </div>
            <div>
              <span className="text-[#788290]">خالص قابل پرداخت: </span>
              <strong className="text-[#2D6A4F]">{formatRial(computed.netPayableAmount)}</strong>
            </div>
          </div>
        </div>

        {/* Strong Duplicate Statement Number Guard Banner */}
        {duplicateCheck.isDuplicate && (
          <div className="rounded-xl border border-[#D4B46A] bg-[#FDF6E3] p-3.5 space-y-2.5 text-xs text-[#785616]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B38834]" />
                <div>
                  <strong>هشدار شماره تکراری صورت‌وضعیت:</strong> {duplicateCheck.message}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  patchForm({
                    statementNumber: duplicateCheck.suggestedNext,
                    duplicateOverrideConfirmed: false,
                    duplicateOverrideReason: '',
                  })
                }
                className="rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
              >
                استفاده از شماره پیشنهادی ({toPersianDigits(duplicateCheck.suggestedNext)})
              </button>
            </div>
            <div className="rounded-lg border border-[#E5D3A3] bg-[#FFFFFF] p-2.5 space-y-2">
              <label className="flex items-center gap-2 font-medium text-[#243B5A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.duplicateOverrideConfirmed)}
                  onChange={(e) => patchForm({ duplicateOverrideConfirmed: e.target.checked })}
                  className="h-4 w-4 accent-[#243B5A]"
                />
                <span>تأیید صریح دارم که ثبت مجدد این شماره تکراری عمدی است</span>
              </label>
              {form.duplicateOverrideConfirmed && (
                <textarea
                  rows={2}
                  value={form.duplicateOverrideReason ?? ''}
                  onChange={(e) => patchForm({ duplicateOverrideReason: e.target.value })}
                  placeholder="دلیل صریح ثبت شماره تکراری (الزامی برای حسابرسی پرونده)..."
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs text-[#263448]"
                />
              )}
            </div>
          </div>
        )}

        {/* Project Dossier Sync Check Banner */}
        {dossierDiffs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-3.5 py-2 text-xs text-[#1D3250]">
            <div>
              <strong>عدم انطباق با پرونده پروژه:</strong> {dossierDiffs.join(' · ')}
            </div>
            <button
              type="button"
              onClick={applyFromProjectDossier}
              className="inline-flex items-center gap-1 rounded border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="h-3 w-3" />
              <span>اعمال از پرونده پروژه</span>
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3.5 py-2.5 text-xs text-[#9E3B3B]">
            {errorMsg}
          </div>
        )}

        {/* Clean Primary View Switcher: Direct Single-Page Sheet (Default) vs Optional Advanced Details */}
        <div className="space-y-2.5 border-b border-[#E2DDD0] pb-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAdvancedTabs(false);
                  setSection('sheet');
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  section === 'sheet'
                    ? 'border border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                    : 'border border-[#E2DDD0] bg-[#FAF8F3] text-[#263448] hover:bg-[#E5EBF2]'
                }`}
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>برگه مستقیم فرم رسیدگی (تکمیل جای خالی‌ها)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAdvancedTabs(true);
                  if (section === 'sheet') setSection('financial');
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  showAdvancedTabs && section !== 'sheet'
                    ? 'border border-[#243B5A] bg-[#E5EBF2] text-[#243B5A]'
                    : 'border border-[#E2DDD0] bg-[#FAF8F3] text-[#5B6573] hover:bg-[#EFECE4]'
                }`}
              >
                <GitBranch className="h-3.5 w-3.5 shrink-0" />
                <span>تنظیمات تکمیلی (فنی، کسورات و گردش کار)</span>
              </button>
            </div>

            {/* Compact Status & Statement Type Quick Controls right on the primary bar */}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <select
                value={DEFAULT_STATEMENT_TYPES.includes(form.statementType) ? form.statementType : 'موقت'}
                onChange={(e) => patchForm({ statementType: e.target.value })}
                aria-label="نوع صورت‌وضعیت"
                className="rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#263448]"
              >
                {DEFAULT_STATEMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    نوع: {t}
                  </option>
                ))}
              </select>
              <select
                value={form.status}
                onChange={(e) => patchForm({ status: e.target.value as ProgressStatementStatus })}
                aria-label="وضعیت صورت‌وضعیت"
                className="rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1 text-xs font-medium text-[#243B5A]"
              >
                {PROGRESS_STATEMENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    وضعیت: {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {showAdvancedTabs && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {advancedTabs.map((t) => {
                const Icon = t.icon;
                const active = section === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setSection(t.key)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                        : 'border border-[#E2DDD0] bg-[#FFFFFF] text-[#263448] hover:bg-[#E5EBF2]'
                    }`}
                  >
                    <Icon className="h-3 w-3 shrink-0" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* PRIMARY DEFAULT VIEW: Direct Single-Page Fill-in-the-Blank Official Sheet */}
        {section === 'sheet' && (
          <div className="space-y-3">
            <StatementPaperSheetEditor
              statement={form}
              onChange={(next) => setForm(next)}
              defaults={store.settings.statementDefaults}
              people={store.people}
            />
          </div>
        )}

        {/* SECTION الف: Basic Information */}
        {section === 'basic' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-[#5B6573]">نام و موضوع پروژه</label>
                <input
                  type="text"
                  value={form.projectTitle}
                  onChange={(e) => patchForm({ projectTitle: e.target.value })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">کد پروژه (متنی)</label>
                <CodeTextField
                  value={form.projectCode}
                  onChange={(v) => patchForm({ projectCode: v })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">شماره قرارداد</label>
                <LetterNumberInput
                  value={form.contractOrOrderNumber}
                  onChange={(v) => patchForm({ contractOrOrderNumber: v })}
                  placeholder="مثال: ۱۴۰۵/ف/۱۲۴"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">تاریخ قرارداد (شمسی)</label>
                <JalaliDateInput
                  value={form.contractDate ?? ''}
                  onChange={(v) => patchForm({ contractDate: v })}
                  placeholder="تاریخ قرارداد (شمسی)"
                  ariaLabel="تاریخ قرارداد"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">
                  براساس دستور نامه (شماره نامه مرکب)
                </label>
                <LetterNumberInput
                  value={form.ceoOrderNumber ?? ''}
                  onChange={(v) => patchForm({ ceoOrderNumber: v })}
                  placeholder="مثال: ۱۱/۱۲/۲۵۲ الف"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">نام پیمانکار / مجری</label>
                <PersonRolePickerInput
                  value={form.contractorName}
                  onChange={(v) => patchForm({ contractorName: v })}
                  people={store.people}
                  placeholder="انتخاب از فهرست یا تایپ دستی نام پیمانکار..."
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">
                  کد بودجه (جهت درج در کادر تأمین اعتبار)
                </label>
                <CodeTextField
                  value={form.budgetCode ?? ''}
                  onChange={(v) => patchForm({ budgetCode: v })}
                  placeholder="مثال: 00301-405-12"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">شماره صورت‌وضعیت *</label>
                <input
                  type="text"
                  required
                  value={toPersianDigits(form.statementNumber)}
                  onChange={(e) => patchForm({ statementNumber: toPersianDigits(e.target.value) })}
                  placeholder="مثال: ۱ یا ۴ یا موقت-۲"
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">نوع صورت‌وضعیت</label>
                {!customTypeMode ? (
                  <select
                    value={form.statementType}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setCustomTypeMode(true);
                        patchForm({ statementType: '' });
                      } else {
                        patchForm({ statementType: e.target.value });
                      }
                    }}
                    className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                  >
                    {DEFAULT_STATEMENT_TYPES.map((t) => (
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
                      value={form.statementType}
                      onChange={(e) => patchForm({ statementType: e.target.value })}
                      placeholder="نوع دلخواه (مثلاً ماقبل قطعی)"
                      className="flex-1 rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setCustomTypeMode(false);
                        patchForm({ statementType: 'موقت' });
                      }}
                      className="rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-[11px] text-[#5B6573] cursor-pointer"
                    >
                      لیست
                    </button>
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">وضعیت پرونده صورت‌وضعیت</label>
                <select
                  value={form.status}
                  onChange={(e) => patchForm({ status: e.target.value as ProgressStatementStatus })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs font-medium text-[#243B5A]"
                >
                  {PROGRESS_STATEMENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">شروع دوره کارکرد</label>
                <JalaliDateInput
                  value={form.workPeriodFrom ?? ''}
                  onChange={(v) => patchForm({ workPeriodFrom: v })}
                  placeholder="از تاریخ (شمسی)"
                  ariaLabel="شروع دوره کارکرد"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">پایان دوره کارکرد</label>
                <JalaliDateInput
                  value={form.workPeriodTo ?? ''}
                  onChange={(v) => patchForm({ workPeriodTo: v })}
                  placeholder="تا تاریخ (شمسی)"
                  ariaLabel="پایان دوره کارکرد"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">شرح دوره کارکرد (اختیاری)</label>
                <input
                  type="text"
                  value={toPersianDigits(form.workPeriodLabel ?? '')}
                  onChange={(e) => patchForm({ workPeriodLabel: toPersianDigits(e.target.value) })}
                  placeholder="مثال: مهر تا آبان ۱۴۰۵"
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">تاریخ دریافت *</label>
                <JalaliDateInput
                  value={form.receiptDate}
                  onChange={(v) => patchForm({ receiptDate: v })}
                  required
                  ariaLabel="تاریخ دریافت صورت‌وضعیت"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">تاریخ تهیه / تنظیم</label>
                <JalaliDateInput
                  value={form.preparationDate ?? ''}
                  onChange={(v) => patchForm({ preparationDate: v })}
                  ariaLabel="تاریخ تهیه صورت‌وضعیت"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">تاریخ ارجاع</label>
                <JalaliDateInput
                  value={form.referralDate ?? ''}
                  onChange={(v) => patchForm({ referralDate: v })}
                  ariaLabel="تاریخ ارجاع صورت‌وضعیت"
                />
              </div>
            </div>
          </div>
        )}

        {/* SECTION ب: Financial Information */}
        {section === 'financial' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">مبلغ اولیه قرارداد (ریال)</label>
                <MoneyInput
                  value={form.initialContractAmount}
                  onValueChange={(num) => patchForm({ initialContractAmount: num })}
                  placeholder="مبلغ اولیه قرارداد"
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">
                  افزایش / کاهش قرارداد (ریال — منفی برای کاهش)
                </label>
                <MoneyInput
                  allowNegative
                  value={form.contractAdjustmentAmount}
                  onValueChange={(num) => patchForm({ contractAdjustmentAmount: num })}
                  placeholder="مثبت برای افزایش، منفی برای کاهش"
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">
                  مبلغ ۲۵٪ افزایش قرارداد (اختیاری — بدون محاسبه خودکار)
                </label>
                <MoneyInput
                  value={form.twentyFivePercentIncreaseAmount ?? 0}
                  onValueChange={(num) =>
                    patchForm({
                      twentyFivePercentIncreaseAmount: num,
                      apply25PercentCeiling: num > 0,
                    })
                  }
                  placeholder="صرفاً در صورت وجود افزایش ۲۵٪ وارد شود"
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">
                  جمع صورت‌وضعیت‌های قبلی (ریال)
                </label>
                <MoneyInput
                  value={form.previousStatementsTotal}
                  onValueChange={(num) => patchForm({ previousStatementsTotal: num })}
                  placeholder="جمع صورت‌وضعیت‌های قبلی"
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1D3250]">
                  مبلغ صورت‌وضعیت فعلی — ناخالص (ریال)
                </label>
                <MoneyInput
                  inputRef={currentAmountInputRef}
                  value={form.currentStatementAmount}
                  onValueChange={(num) => patchForm({ currentStatementAmount: num })}
                  placeholder="مبلغ صورت‌وضعیت فعلی به ریال"
                  className="w-full rounded border border-[#243B5A] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold"
                />
              </div>
            </div>

            {/* Editable Amount in Words (Auto-suggested with optional manual override) */}
            <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#1D3250]">
                  مبلغ صورت‌وضعیت به حروف (درج‌شونده در کادر سوم فرم رسمی)
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-[#5B6573] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.amountInWordsManualOverride)}
                    onChange={(e) =>
                      patchForm({
                        amountInWordsManualOverride: e.target.checked,
                        currentStatementAmountWords: e.target.checked
                          ? form.currentStatementAmountWords?.trim() ||
                            numberToPersianWords(form.currentStatementAmount || 0)
                          : form.currentStatementAmountWords,
                      })
                    }
                    className="h-3.5 w-3.5 accent-[#243B5A]"
                  />
                  <span>ویرایش دستی متن به حروف</span>
                </label>
              </div>
              <input
                type="text"
                disabled={!form.amountInWordsManualOverride}
                value={
                  form.amountInWordsManualOverride
                    ? form.currentStatementAmountWords ?? ''
                    : form.currentStatementAmount > 0
                      ? numberToPersianWords(form.currentStatementAmount)
                      : ''
                }
                onChange={(e) => patchForm({ currentStatementAmountWords: e.target.value })}
                placeholder="پس از ثبت مبلغ صورت‌وضعیت، معادل حروفی پیشنهاد می‌شود یا می‌توانید دستی ویرایش کنید..."
                className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#263448] disabled:bg-[#F3EFE6] disabled:text-[#5B6573]"
              />
            </div>

            {/* Manual-Only VAT Control (No automatic 10% calculation) */}
            <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2">
              <div className="text-xs font-medium text-[#243B5A]">
                مالیات بر ارزش افزوده (اختیاری — ورود دستی بدون محاسبه خودکار ۱۰٪)
              </div>
              <MoneyInput
                value={form.vatEnabled ? form.vatAmount : 0}
                onValueChange={(num) =>
                  patchForm({
                    vatEnabled: num > 0,
                    vatManualOverride: true,
                    vatAmount: num,
                  })
                }
                placeholder="در صورت شمول ارزش افزوده، مبلغ دقیق به ریال وارد شود"
                className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-xs"
              />
            </div>

            {/* Split Deductions: Prepayment, OnAccount, Penalties, Work Shortfall, Legal Deductions, Other */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">کسر پیش‌پرداخت (ریال)</label>
                <MoneyInput
                  value={form.prepaymentDeduction}
                  onValueChange={(num) => patchForm({ prepaymentDeduction: num })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">کسر علی‌الحساب (ریال)</label>
                <MoneyInput
                  value={form.onAccountDeduction}
                  onValueChange={(num) => patchForm({ onAccountDeduction: num })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">
                  کسورات قانونی و قراردادی (ریال)
                </label>
                <MoneyInput
                  value={form.deductionsAmount}
                  onValueChange={(num) => patchForm({ deductionsAmount: num })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={form.deductionsNotes ?? ''}
                  onChange={(e) => patchForm({ deductionsNotes: e.target.value })}
                  placeholder="شرح (بیمه، حسن انجام کار، مالیات...)"
                  className="mt-1.5 w-full rounded border border-[#E2DDD0] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">جریمه (ریال)</label>
                <MoneyInput
                  value={penaltiesVal}
                  onValueChange={(nextPen) => {
                    patchForm({
                      penaltiesAmount: nextPen,
                      workShortfallAmount: shortfallVal,
                      penaltiesAndShortfall: nextPen + shortfallVal,
                    });
                  }}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">کسرکار (ریال)</label>
                <MoneyInput
                  value={shortfallVal}
                  onValueChange={(nextSf) => {
                    patchForm({
                      penaltiesAmount: penaltiesVal,
                      workShortfallAmount: nextSf,
                      penaltiesAndShortfall: penaltiesVal + nextSf,
                    });
                  }}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">سایر کسورات (ریال)</label>
                <MoneyInput
                  value={form.otherDeductions}
                  onValueChange={(num) => patchForm({ otherDeductions: num })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={form.otherDeductionsNotes ?? ''}
                  onChange={(e) => patchForm({ otherDeductionsNotes: e.target.value })}
                  placeholder="شرح سایر کسورات..."
                  className="mt-1.5 w-full rounded border border-[#E2DDD0] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px]"
                />
              </div>
            </div>

            {/* Discrepancy Comparison Panel */}
            <DiscrepancyComparisonPanel
              enteredAmount={form.currentStatementAmount}
              comparison={form.referenceComparison}
              overrideLogs={form.overrideLogs}
              confirmerName={store.settings.deviceName || 'کاربر دفتر فنی'}
              fieldKey="currentStatementAmount"
              fieldLabel="مبلغ صورت‌وضعیت فعلی"
              enteredLabel="مبلغ ناخالص فعلی"
              onFocusEnteredInput={() => currentAmountInputRef.current?.focus()}
              onUpdateComparison={(next) => patchForm({ referenceComparison: next })}
              onAcceptReferenceAmount={(refAmount, audit, updatedComp) =>
                setForm((prev) => ({
                  ...prev,
                  currentStatementAmount: refAmount,
                  referenceComparison: updatedComp,
                  overrideLogs: [...(prev.overrideLogs ?? []), audit],
                }))
              }
              onConfirmOverrideWithReason={(audit, updatedComp) =>
                setForm((prev) => ({
                  ...prev,
                  referenceComparison: updatedComp,
                  overrideLogs: [...(prev.overrideLogs ?? []), audit],
                }))
              }
            />

            {/* Transparent Calculation Breakdown */}
            <div className="rounded-xl border border-[#CAD6E6] bg-[#F5F8FC] p-4 space-y-2.5 text-xs">
              <div className="font-bold text-[#1D3250]">
                جمع‌بندی خودکار و شفاف محاسبات مالی (قابل بررسی و کنترل)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
                <div className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">مبلغ اصلاح‌شده قرارداد</div>
                  <div className="font-semibold text-[#1D3250]">
                    {formatRial(computed.modifiedContractAmount)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">مبلغ ۲۵٪ افزایش قرارداد (محاسباتی مجزا)</div>
                  <div className="font-semibold text-[#243B5A]">
                    {formatRial(computed.twentyFivePercentAmount)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">
                    {form.apply25PercentCeiling
                      ? `سقف مجاز (با ${toPersianDigits(form.ceilingPercent)}٪)`
                      : 'سقف مجاز (بدون افزودن خودکار ۲۵٪)'}
                  </div>
                  <div
                    className={`font-semibold ${computed.exceedsCeiling ? 'text-[#B43E3E]' : 'text-[#1D3250]'}`}
                  >
                    {formatRial(computed.allowedCeilingAmount)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">جمع تجمعی صورت‌وضعیت‌ها</div>
                  <div className="font-semibold text-[#243B5A]">
                    {formatRial(computed.cumulativeAmount)} (
                    {formatPercent(computed.cumulativePercentOfContract.toFixed(1))})
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">مبلغ ناخالص + ارزش افزوده</div>
                  <div className="font-semibold text-[#243B5A]">
                    {formatRial(computed.grossWithVat)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">جمع کل کسورات و جرایم</div>
                  <div className="font-semibold text-[#9E3B3B]">
                    {formatRial(computed.totalDeductions)}
                  </div>
                </div>
                <div className="sm:col-span-2 rounded-lg border border-[#3D6B59] bg-[#E7ECE6] p-2.5">
                  <div className="text-[11px] text-[#2D6A4F]">مبلغ خالص قابل پرداخت</div>
                  <div className="text-sm font-bold text-[#1E4D38]">
                    {formatRial(computed.netPayableAmount)} ({numberToPersianWords(computed.netPayableAmount)} ریال)
                  </div>
                </div>
              </div>

              {computed.exceedsCeiling && (
                <div className="flex items-center gap-2 rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    هشدار مالی: جمع تجمعی صورت‌وضعیت‌ها به میزان{' '}
                    <strong>{formatRial(computed.ceilingExcessAmount)}</strong> از سقف مجاز قرارداد
                    عبور کرده است.
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION ج: Technical, Document Control & HSE Evaluation */}
        {section === 'technical' && (
          <div className="space-y-3.5">
            <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-3.5 py-2 text-[11px] leading-5 text-[#1D3250]">
              توجه: ثبت اطلاعات این بخش صرفاً بیانگر <strong>کنترل فنی و مدارک در دفتر فنی</strong>{' '}
              بوده و مستقل از تأمین اعتبار، تأیید مالی و دستور پرداخت است.
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">نتیجه بررسی فنی دفتر فنی</label>
                <select
                  value={form.technicalReviewResult}
                  onChange={(e) =>
                    patchForm({ technicalReviewResult: e.target.value as TechnicalReviewResult })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs font-medium"
                >
                  {TECHNICAL_RESULT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">وضعیت رفع نقص</label>
                <select
                  value={form.defectResolutionStatus}
                  onChange={(e) =>
                    patchForm({ defectResolutionStatus: e.target.value as DefectResolutionStatus })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                >
                  {DEFECT_STATUS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">ارزیابی ایمنی و بهداشت (HSE)</label>
                <select
                  value={
                    form.hseApproved === true
                      ? 'approved'
                      : form.hseApproved === false
                        ? 'rejected'
                        : 'unset'
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    patchForm({
                      hseApproved: v === 'approved' ? true : v === 'rejected' ? false : null,
                    });
                  }}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                >
                  <option value="unset">در انتظار / عدم نیاز</option>
                  <option value="approved">مورد تأیید می‌باشد</option>
                  <option value="rejected">مورد تأیید نمی‌باشد</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">جریمه پیشنهادی HSE (ریال)</label>
                <MoneyInput
                  value={form.hseFineAmount}
                  onValueChange={(num) => patchForm({ hseFineAmount: num })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">مدارک دریافتی از پیمانکار</label>
                <textarea
                  rows={2}
                  value={form.receivedDocuments}
                  onChange={(e) => patchForm({ receivedDocuments: e.target.value })}
                  placeholder="مثال: ریز متره، صورتجلسات انجام کار، برگ آزمایش مصالح، نامه ارسال..."
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">بررسی مدارک</label>
                <textarea
                  rows={2}
                  value={form.documentReviewNotes}
                  onChange={(e) => patchForm({ documentReviewNotes: e.target.value })}
                  placeholder="نتیجه تطبیق کامل بودن مدارک با مفاد قرارداد..."
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">گزارش ناظر</label>
                <textarea
                  rows={2}
                  value={form.supervisorReport}
                  onChange={(e) => patchForm({ supervisorReport: e.target.value })}
                  placeholder="خلاصه گزارش ناظر مقیم یا کارگاهی..."
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">کنترل مقادیر و احجام کارکرد</label>
                <textarea
                  rows={2}
                  value={form.quantityVerification}
                  onChange={(e) => patchForm({ quantityVerification: e.target.value })}
                  placeholder="انطباق احجام و ردیف‌های فهرست بها با بازدید میدانی..."
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">مغایرت‌ها و نواقص</label>
                <textarea
                  rows={2}
                  value={form.discrepanciesAndDefects}
                  onChange={(e) => patchForm({ discrepanciesAndDefects: e.target.value })}
                  placeholder="درج دقیق مغایرت‌های متراژ، نقص مدارک یا موارد نیازمند اصلاح..."
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">نظر کارشناس دفتر فنی</label>
                <textarea
                  rows={2}
                  value={form.expertOpinion}
                  onChange={(e) => patchForm({ expertOpinion: e.target.value })}
                  placeholder="نظریه کارشناسی فنی دفتر فنی جهت ارجاع به مراحل بعدی..."
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {/* SECTION د: Independent 7-Stage Referral & Review Workflow */}
        {section === 'workflow' && (
          <div className="space-y-3">
            <div className="rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] px-3.5 py-2 text-[11px] leading-5 text-[#5B6573]">
              هر مرحله از گردش ارجاع و بررسی کاملاً مستقل ثبت می‌شود. تأیید فنی دفتر فنی به‌هیچ‌وجه به‌معنای تأیید مالی، تأمین اعتبار یا دستور پرداخت نیست و هر مرحله تاریخ، مسئول، وضعیت، توضیح و علت توقف یا عودت مجزا دارد.
            </div>

            <div className="space-y-2.5">
              {form.workflowStages.map((stage, idx) => {
                const isHoldOrReturn =
                  stage.status === 'متوقف / عودت' ||
                  stage.status === 'نیازمند اصلاح' ||
                  stage.status === 'عودت‌شده';
                return (
                  <div
                    key={stage.key}
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      stage.status === 'تأییدشده'
                        ? 'border-[#C6D5C4] bg-[#F5F9F4]'
                        : isHoldOrReturn
                          ? 'border-[#E6C5C5] bg-[#FDF6F6]'
                          : 'border-[#E2DDD0] bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#1D3250]">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#243B5A] text-[10px] text-[#FAF8F3] tabular-nums">
                          {toPersianDigits(idx + 1)}
                        </span>
                        <span>{stage.title}</span>
                      </div>
                      <select
                        value={stage.status}
                        onChange={(e) =>
                          updateStage(stage.key, {
                            status: e.target.value as StatementWorkflowStageStatus,
                          })
                        }
                        className="rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1 text-xs font-medium text-[#243B5A]"
                      >
                        {WORKFLOW_STATUS_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-[#5B6573]">تاریخ بررسی / ارجاع</label>
                        <JalaliDateInput
                          value={stage.date ?? ''}
                          onChange={(v) => updateStage(stage.key, { date: v })}
                          compact
                          ariaLabel={`تاریخ ${stage.title}`}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#5B6573]">مسئول بررسی / اقدام‌کننده</label>
                        <input
                          type="text"
                          value={stage.responsibleName}
                          onChange={(e) => updateStage(stage.key, { responsibleName: e.target.value })}
                          placeholder="نام و نام خانوادگی مسئول..."
                          className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#5B6573]">سمت / واحد</label>
                        <input
                          type="text"
                          value={stage.responsibleRole ?? ''}
                          onChange={(e) => updateStage(stage.key, { responsibleRole: e.target.value })}
                          className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-[#5B6573]">توضیحات / هامش این مرحله</label>
                        <input
                          type="text"
                          value={stage.notes}
                          onChange={(e) => updateStage(stage.key, { notes: e.target.value })}
                          placeholder="شرح اقدام، شماره ارجاع یا نظر مستقل این مرحله..."
                          className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#5B6573]">
                          علت توقف / عودت (در صورت وجود)
                        </label>
                        <input
                          type="text"
                          value={stage.holdOrReturnReason ?? ''}
                          onChange={(e) =>
                            updateStage(stage.key, { holdOrReturnReason: e.target.value })
                          }
                          placeholder="در صورت توقف یا برگشت پرونده، علت دقیق ثبت شود..."
                          className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Legacy official preview tab replaced by live interactive paper sheet in section === 'sheet' */}

        {/* SECTION هـ: Configurable Signatories with Historical Snapshots */}
        {section === 'signatures' && (
          <div className="space-y-2.5">
            <SignatureBlockEditor
              signatures={form.signatures}
              people={store.people}
              onChange={(next) => patchForm({ signatures: next })}
            />
          </div>
        )}

        {/* History Log */}
        {section === 'history' && (
          <div className="space-y-2.5">
            {form.history.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CEC8BA] bg-[#FAF8F3] p-6 text-center text-xs text-[#788290]">
                با ذخیره این فرم، تاریخچه ثبت، ویرایش‌ها و تغییر وضعیت‌ها به‌صورت خودکار در اینجا نگهداری می‌شود.
              </div>
            ) : (
              <div className="divide-y divide-[#ECE7DA] rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
                {[...form.history].reverse().map((h) => (
                  <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                    <div>
                      <div className="font-medium text-[#1D3250]">{h.summary}</div>
                      <div className="text-[11px] text-[#788290]">
                        ثبت‌کننده: {h.actor}
                        {h.statusAfter ? ` · وضعیت: ${h.statusAfter}` : ''}
                      </div>
                    </div>
                    <span className="text-[11px] tabular-nums text-[#5B6573]">
                      {formatJalaliDateTime(h.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DDD0] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FAF8F3] px-3 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>خروجی PDF</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePrintPdf()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>چاپ</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportWord()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>خروجی Word</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#3D6B59] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#3D6B59] hover:bg-[#E7ECE6] cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>خروجی Excel</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#CEC8BA] px-4 py-2 text-xs text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <CheckCircle2 className="h-3.5 w-3.5 animate-pulse" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{isNew ? 'ذخیره صورت‌وضعیت' : 'ذخیره تغییرات'}</span>
            </button>
          </div>
        </div>
      </form>
    </FloatingWindow>
  );
};
