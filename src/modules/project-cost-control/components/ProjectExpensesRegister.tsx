import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Edit2,
  FileText,
  Filter,
  Paperclip,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AttachmentRecord, Project, ProjectBudget } from '../../../types';
import {
  formatJalaliDate,
  formatTomanNumericFromRial,
  todayIsoDate,
  toPersianDigits,
} from '../../../utils/format';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { MoneyInput } from '../../../components/common/FormattedNumberInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import {
  calculateExecutionReportAmount,
  calculateWorkOrderRowTotal,
  formatRialFaSigned,
  getEffectiveWorkOrderStatus,
} from '../calculations';
import {
  computeProjectBudgetSummary,
  computeProjectExpenseTotals,
  getProjectCostCategories,
  upsertExpenseDocument,
  voidOrDeleteExpenseDocument,
  UnifiedExpenseDocView,
} from '../expenseLedger';
import { computeEffectiveProjectConsumption } from '../integratedWorkflow';
import { ProjectCostControlLedger } from '../types';

export interface ProjectExpensesRegisterProps {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  projectAttachments: AttachmentRecord[];
  globalSearchQuery?: string;
  onSaveLedger: (nextLedger: ProjectCostControlLedger) => Promise<void>;
  onUploadAttachment?: (file: File) => Promise<AttachmentRecord>;
  onPreviewAttachment?: (att: AttachmentRecord) => void;
  onOpenWorkOrderDetail?: (woId: string) => void;
  onOpenTopicDetail?: (topicId: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  saveHandlerRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
}

type LinkScope = 'standalone' | 'work-order' | 'topic';

function parseRialInput(raw: string): number {
  const digits = String(raw ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\d.-]/g, '');
  const num = Number(digits);
  return Number.isFinite(num) ? Math.round(num) : 0;
}

export const ProjectExpensesRegister: React.FC<ProjectExpensesRegisterProps> = ({
  project,
  budget,
  ledger,
  projectAttachments,
  globalSearchQuery = '',
  onSaveLedger,
  onUploadAttachment,
  onPreviewAttachment,
  onOpenWorkOrderDetail,
  onOpenTopicDetail,
  onDirtyChange,
  saveHandlerRef,
}) => {
  const savingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'فعال' | 'باطل‌شده' | 'REVIEW'>('ALL');
  const [linkFilter, setLinkFilter] = useState<'ALL' | 'standalone' | 'work-order' | 'topic'>('ALL');

  // Form fields
  const [fTitle, setFTitle] = useState('');
  const [fCategory, setFCategory] = useState('مصالح');
  const [fCustomCategory, setFCustomCategory] = useState('');
  const [fAddingCategory, setFAddingCategory] = useState(false);
  const [fAmount, setFAmount] = useState('');
  const [fDate, setFDate] = useState(todayIsoDate());
  const [fDocNumber, setFDocNumber] = useState('');
  const [fLinkScope, setFLinkScope] = useState<LinkScope>('standalone');
  const [fWorkOrderId, setFWorkOrderId] = useState('');
  const [fTopicId, setFTopicId] = useState('');
  const [fOverlapClass, setFOverlapClass] = useState<
    '' | 'covers-approved-work' | 'independent' | 'partial-overlap' | 'unknown'
  >('');
  const [fCoveredAmount, setFCoveredAmount] = useState('');
  const [fDescription, setFDescription] = useState('');
  const [fAttIds, setFAttIds] = useState<string[]>([]);

  // Void / delete dialogs
  const [voidTarget, setVoidTarget] = useState<UnifiedExpenseDocView | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UnifiedExpenseDocView | null>(null);

  const categories = useMemo(() => getProjectCostCategories(ledger), [ledger]);
  const expenseTotals = useMemo(() => computeProjectExpenseTotals(ledger), [ledger]);

  const workOrderById = useMemo(
    () => new Map(ledger.workOrders.map((w) => [w.id, w])),
    [ledger.workOrders]
  );
  const topicById = useMemo(
    () => new Map(ledger.items.map((i) => [i.id, i])),
    [ledger.items]
  );
  const attById = useMemo(
    () => new Map(projectAttachments.map((a) => [a.id, a])),
    [projectAttachments]
  );

  const budgetSummary = useMemo(() => {
    const totalCommitmentRial = ledger.workOrders
      .filter((w) => getEffectiveWorkOrderStatus(w) !== 'لغوشده')
      .reduce((sum, w) => sum + calculateWorkOrderRowTotal(w.quantity, w.unitCost), 0);
    const totalApprovedWorkRial = (ledger.executionReports ?? [])
      .filter((r) => r && r.projectId === project.id && r.status === 'تأیید فنی')
      .reduce((sum, r) => sum + calculateExecutionReportAmount(r.quantity, r.unitCost), 0);
    const effective = computeEffectiveProjectConsumption({
      projectId: project.id,
      workOrders: ledger.workOrders,
      executionReports: ledger.executionReports ?? [],
      unifiedExpenses: expenseTotals,
    });
    return computeProjectBudgetSummary({
      approvedBudgetRial: Number(budget?.approvedCredit) || 0,
      totalActualExpenseRial: expenseTotals.totalActualExpenseRial,
      totalApprovedWorkRial,
      totalCommitmentRial,
      effectiveConsumedCreditRial: effective.effectiveConsumedCreditRial,
      definiteEffectiveConsumedCreditRial: effective.definiteEffectiveConsumedCreditRial,
      definiteRemainingBudgetRial: effective.hasAmbiguousOverlap
        ? null
        : (Number(budget?.approvedCredit) || 0) - effective.effectiveConsumedCreditRial,
      effectiveConsumptionStatus: effective.consumptionStatus,
      hasAmbiguousOverlap: effective.hasAmbiguousOverlap,
      ambiguousExpenseDocsRial: effective.ambiguousExpensesRial,
      minPossibleConsumedRial: effective.minPossibleConsumedRial,
      maxPossibleConsumedRial: effective.maxPossibleConsumedRial,
      unlinkedApprovedWorkRial: effective.unlinkedApprovedWorkRial,
    });
  }, [budget?.approvedCredit, expenseTotals, ledger.executionReports, ledger.workOrders, project.id]);

  const resetForm = () => {
    setEditingId(null);
    setFTitle('');
    setFCategory(categories[0] || 'مصالح');
    setFCustomCategory('');
    setFAddingCategory(false);
    setFAmount('');
    setFDate(todayIsoDate());
    setFDocNumber('');
    setFLinkScope('standalone');
    setFWorkOrderId('');
    setFTopicId('');
    setFOverlapClass('');
    setFCoveredAmount('');
    setFDescription('');
    setFAttIds([]);
    onDirtyChange?.(false);
  };

  const openCreateForm = () => {
    resetForm();
    setFeedback(null);
    setShowForm(true);
  };

  const openEditForm = (doc: UnifiedExpenseDocView) => {
    if (doc.source !== 'canonical') return;
    setEditingId(doc.id);
    setFTitle(doc.title);
    setFCategory(doc.costCategory || categories[0] || 'مصالح');
    setFCustomCategory('');
    setFAddingCategory(false);
    setFAmount(String(doc.amount || ''));
    setFDate(doc.documentDate || todayIsoDate());
    setFDocNumber(doc.documentNumber || '');
    if (doc.workOrderId) {
      setFLinkScope('work-order');
      setFWorkOrderId(doc.workOrderId);
      setFTopicId(doc.itemId || '');
    } else if (doc.itemId) {
      setFLinkScope('topic');
      setFWorkOrderId('');
      setFTopicId(doc.itemId);
    } else {
      setFLinkScope('standalone');
      setFWorkOrderId('');
      setFTopicId('');
    }
    setFOverlapClass(doc.overlapClassification ?? '');
    setFCoveredAmount(
      doc.coveredWorkAmountRial !== undefined ? String(doc.coveredWorkAmountRial) : ''
    );
    setFDescription(doc.description || '');
    setFAttIds(doc.linkedAttachmentIds || []);
    setFeedback(null);
    setShowForm(true);
    onDirtyChange?.(false);
  };

  const executeSave = async (): Promise<boolean> => {
    if (savingRef.current) return false;
    const finalCategory = fAddingCategory ? fCustomCategory.trim() : fCategory.trim();
    const amountNum = parseRialInput(fAmount);

    savingRef.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      const { ledger: nextLedger, document: savedDoc } = upsertExpenseDocument(ledger, {
        id: editingId || undefined,
        title: fTitle,
        costCategory: finalCategory || 'سایر هزینه‌ها',
        amount: amountNum,
        documentDate: fDate || todayIsoDate(),
        documentNumber: fDocNumber,
        workOrderId: fLinkScope === 'work-order' ? fWorkOrderId || undefined : undefined,
        itemId:
          fLinkScope === 'topic'
            ? fTopicId || undefined
            : fLinkScope === 'work-order'
              ? fTopicId || undefined
              : undefined,
        description: fDescription,
        linkedAttachmentIds: fAttIds,
        overlapClassification:
          fLinkScope === 'work-order' && fOverlapClass ? fOverlapClass : undefined,
        coveredWorkAmountRial:
          fLinkScope === 'work-order' && fOverlapClass === 'partial-overlap'
            ? parseRialInput(fCoveredAmount)
            : undefined,
      });
      await onSaveLedger(nextLedger);
      resetForm();
      setShowForm(false);
      setFeedback({
        tone: 'success',
        text: editingId
          ? `سند هزینه «${savedDoc.title}» با موفقیت به‌روزرسانی شد و مانده بودجه پروژه بازمحاسبه گردید.`
          : `سند هزینه «${savedDoc.title}» ثبت شد و مانده بودجه پروژه به‌صورت خودکار به‌روز شد (بدون تغییر در مقدار کارکرد اجرایی).`,
      });
      return true;
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی سند هزینه.',
      });
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  React.useEffect(() => {
    if (!saveHandlerRef) return;
    saveHandlerRef.current = showForm ? executeSave : null;
    return () => {
      if (saveHandlerRef) saveHandlerRef.current = null;
    };
  });

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadAttachment) return;
    setUploading(true);
    try {
      const att = await onUploadAttachment(file);
      setFAttIds((prev) => Array.from(new Set([...prev, att.id])));
      onDirtyChange?.(true);
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در بارگذاری فایل پیوست.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    try {
      const nextLedger = voidOrDeleteExpenseDocument(ledger, voidTarget.id, {
        mode: 'void',
        reason: voidReason,
      });
      await onSaveLedger(nextLedger);
      const title = voidTarget.title;
      setVoidTarget(null);
      setVoidReason('');
      setFeedback({
        tone: 'success',
        text: `سند «${title}» باطل شد و مبلغ آن از مجموع هزینه واقعی و مانده بودجه کسر/بازگردانده شد (سابقه حفظ گردید).`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در ابطال سند هزینه.',
      });
    }
  };

  const handleRestoreDoc = async (doc: UnifiedExpenseDocView) => {
    try {
      const nextLedger = voidOrDeleteExpenseDocument(ledger, doc.id, { mode: 'restore' });
      await onSaveLedger(nextLedger);
      setFeedback({
        tone: 'success',
        text: `سند «${doc.title}» مجدداً فعال شد.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در فعال‌سازی مجدد سند هزینه.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const nextLedger = voidOrDeleteExpenseDocument(ledger, deleteTarget.id, { mode: 'delete' });
      await onSaveLedger(nextLedger);
      const title = deleteTarget.title;
      setDeleteTarget(null);
      setFeedback({
        tone: 'success',
        text: `سند «${title}» حذف شد و مانده بودجه پروژه بازمحاسبه گردید.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در حذف سند هزینه.',
      });
    }
  };

  const filteredDocs = useMemo(() => {
    const q = [globalSearchQuery.trim(), searchQuery.trim()]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return expenseTotals.docs.filter((doc) => {
      if (categoryFilter !== 'ALL' && doc.costCategory !== categoryFilter) return false;
      if (statusFilter === 'REVIEW' && !doc.needsManualReview) return false;
      if ((statusFilter === 'فعال' || statusFilter === 'باطل‌شده') && doc.status !== statusFilter) return false;
      if (linkFilter === 'standalone' && (doc.workOrderId || doc.itemId)) return false;
      if (linkFilter === 'work-order' && !doc.workOrderId) return false;
      if (linkFilter === 'topic' && !doc.itemId) return false;
      if (!q) return true;
      const wo = doc.workOrderId ? workOrderById.get(doc.workOrderId) : undefined;
      const topic = doc.itemId ? topicById.get(doc.itemId) : undefined;
      const hay = [
        doc.title,
        doc.costCategory,
        doc.documentNumber,
        doc.description,
        doc.sourceLabel,
        wo?.title,
        wo?.internalNumber,
        topic?.title,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [
    categoryFilter,
    expenseTotals.docs,
    globalSearchQuery,
    linkFilter,
    searchQuery,
    statusFilter,
    topicById,
    workOrderById,
  ]);

  const nonZeroCategories = expenseTotals.byCategory.filter((c) => c.docsCount > 0 || c.totalAmountRial > 0);

  return (
    <div className="space-y-4 text-right" dir="rtl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD0] pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
            <Receipt className="h-4 w-4 text-[#2D6A4F]" />
            <span>دفتر یکپارچه ثبت هزینه واقعی و اسناد مالی پروژه</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-[#5B6573]">
            ثبت اسناد هزینه و فاکتورها مستقیماً مانده بودجه پروژه را به‌روز می‌کند و تأثیری بر مقدار کارکرد اجرایی یا تعهد دستورکارها ندارد.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#245740] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>ثبت سند هزینه جدید</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.tone === 'error'
              ? 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
              : 'border-[#A7C4B5] bg-[#EEF6F1] text-[#1E4D38]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {budgetSummary.remainingBudgetRial < 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] px-3.5 py-2.5 text-xs text-[#8A2E2E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-bold">هشدار اضافه‌هزینه پروژه</div>
            <div className="mt-0.5 tabular-nums">
              مصرف مؤثر پروژه ({formatRialFaSigned(budgetSummary.effectiveConsumedCreditRial ?? budgetSummary.totalActualExpenseRial)}) به میزان{' '}
              <strong>{formatRialFaSigned(Math.abs(budgetSummary.remainingBudgetRial))}</strong> از بودجه مصوب پروژه فراتر رفته است.
            </div>
          </div>
        </div>
      )}

      {(expenseTotals.manualReviewDocsCount > 0 || expenseTotals.voidedReferenceConflictCount > 0 || expenseTotals.deduplicatedDocsCount > 0) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#E6C7A8] bg-[#FDF6EE] px-3.5 py-2.5 text-xs text-[#7A4B16]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-0.5">
            {expenseTotals.manualReviewDocsCount > 0 && (
              <div className="font-bold">
                {toPersianDigits(expenseTotals.manualReviewDocsCount)} سند هزینه نیازمند بررسی دستی
              </div>
            )}
            {expenseTotals.voidedReferenceConflictCount > 0 && (
              <div className="font-semibold text-[#8A2E2E]">
                هشدار: {toPersianDigits(expenseTotals.voidedReferenceConflictCount)} نسخه فعال از سابقه قدیمی با یک سند اصلی «باطل‌شده» مطابقت دارد (بدون حذف یا ابطال خودکار).
              </div>
            )}
            <div>
              {expenseTotals.potentialDuplicatesCount > 0
                ? `${toPersianDigits(expenseTotals.potentialDuplicatesCount)} مورد احتمال تکراری بودن با شناسه متفاوت دارد. `
                : ''}
              {expenseTotals.deduplicatedDocsCount > 0
                ? `${toPersianDigits(expenseTotals.deduplicatedDocsCount)} سند تکراری قطعی در ردپای حسابرسی (Dedup) از جمع مالی خارج شده ولی در سوابق اصلی حفظ است. `
                : ''}
              هیچ سندی به‌صورت خودکار حذف یا ادغام نشده است.
            </div>
          </div>
        </div>
      )}

      {/* Separated KPI Cards — Zero Double Deduction */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5 tabular-nums">
        <div className="rounded-xl border border-[#CAD6E6] bg-[#EEF3F9] p-3">
          <div className="text-[10.5px] text-[#526071]">بودجه مصوب پروژه</div>
          <div className="mt-1 text-sm font-bold text-[#1D3250]">
            {formatRialFaSigned(budgetSummary.approvedBudgetRial)}
          </div>
          <div className="text-[10px] text-[#64707D]">
            {formatTomanNumericFromRial(budgetSummary.approvedBudgetRial)}
          </div>
        </div>
        <div className="rounded-xl border border-[#E6C7A8] bg-[#FDF6EE] p-3">
          <div className="text-[10.5px] text-[#7A4B16]">مجموع هزینه واقعی (اسناد فعال)</div>
          <div className="mt-1 text-sm font-bold text-[#7A4B16]">
            {formatRialFaSigned(budgetSummary.totalActualExpenseRial)}
          </div>
          <div className="text-[10px] text-[#7A4B16]">
            {toPersianDigits(expenseTotals.activeDocsCount)} سند فعال
            {expenseTotals.voidedDocsCount > 0
              ? ` · ${toPersianDigits(expenseTotals.voidedDocsCount)} باطل‌شده`
              : ''}
          </div>
        </div>
        <div
          className={`rounded-xl border p-3 ${
            budgetSummary.hasAmbiguousOverlap
              ? 'border-[#E6D3A7] bg-[#FDF8EC]'
              : budgetSummary.remainingBudgetRial < 0
                ? 'border-[#DFB8B8] bg-[#FBF1F1]'
                : 'border-[#B6D1C2] bg-[#EEF6F1]'
          }`}
        >
          <div
            className={`text-[10.5px] ${
              budgetSummary.hasAmbiguousOverlap
                ? 'text-[#7A520D]'
                : budgetSummary.remainingBudgetRial < 0
                  ? 'text-[#8A2E2E]'
                  : 'text-[#1E4D38]'
            }`}
          >
            مانده بودجه پروژه (مصوب − مصرف مؤثر)
          </div>
          <div
            className={`mt-1 text-sm font-bold ${
              budgetSummary.hasAmbiguousOverlap
                ? 'text-[#7A520D]'
                : budgetSummary.remainingBudgetRial < 0
                  ? 'text-[#9E3B3B]'
                  : 'text-[#1E4D38]'
            }`}
          >
            {budgetSummary.hasAmbiguousOverlap
              ? 'نامشخص؛ نیازمند بررسی'
              : formatRialFaSigned(budgetSummary.remainingBudgetRial)}
          </div>
          <div className="text-[10px] text-[#526071]">
            {budgetSummary.hasAmbiguousOverlap
              ? `مبلغ مبهم: ${formatRialFaSigned(budgetSummary.ambiguousExpenseDocsRial ?? 0)} (مصرف قطعی ثبت‌شده: ${formatRialFaSigned(budgetSummary.minPossibleConsumedRial ?? 0)})`
              : budgetSummary.remainingBudgetRial < 0
                ? 'اضافه‌هزینه نسبت به بودجه مصوب'
                : 'بدون دوباره‌شماری کارکرد و اسناد مرتبط'}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2DDD0] bg-white p-3">
          <div className="text-[10.5px] text-[#5B6573]">کارکرد تأییدشده (جدا از هزینه)</div>
          <div className="mt-1 text-sm font-bold text-[#1D3250]">
            {formatRialFaSigned(budgetSummary.totalApprovedWorkRial)}
          </div>
          <div className="text-[10px] text-[#64707D]">
            مبنای صدور صورت‌وضعیت
          </div>
        </div>
        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3">
          <div className="text-[10.5px] text-[#5B6573]">تعهد دستورکارها (جدا از هزینه)</div>
          <div className="mt-1 text-sm font-bold text-[#1D3250]">
            {formatRialFaSigned(budgetSummary.totalCommitmentRial)}
          </div>
          <div className="text-[10px] text-[#64707D]">
            هزینه مستقل پروژه: {formatRialFaSigned(expenseTotals.standaloneTotalRial)}
          </div>
        </div>
      </div>

      {/* Category Breakdown */}
      <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-[#1D3250]">
            تفکیک هزینه‌های واقعی بر اساس سرفصل (بدون بودجه موازی)
          </span>
          <span className="text-[#64707D]">
            برای فیلتر، روی نام سرفصل کلیک کنید
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {expenseTotals.byCategory.map((cat) => {
            const active = categoryFilter === cat.category;
            return (
              <button
                key={cat.category}
                type="button"
                onClick={() =>
                  setCategoryFilter((prev) => (prev === cat.category ? 'ALL' : cat.category))
                }
                className={`rounded-lg border px-2.5 py-2 text-right transition-colors cursor-pointer ${
                  active
                    ? 'border-[#1D3250] bg-[#EEF3F9]'
                    : 'border-[#E2DDD0] bg-white hover:bg-[#F3EFE6]'
                }`}
              >
                <div className="truncate text-[11px] font-semibold text-[#1D3250]">
                  {cat.category}
                </div>
                <div className="mt-0.5 text-[11px] font-bold text-[#2D6A4F] tabular-nums">
                  {formatRialFaSigned(cat.totalAmountRial)}
                </div>
                <div className="text-[10px] text-[#788290] tabular-nums">
                  {toPersianDigits(cat.docsCount)} سند
                </div>
              </button>
            );
          })}
        </div>
        {nonZeroCategories.length === 0 && (
          <p className="mt-2 text-[11px] text-[#788290]">
            هنوز سند هزینه فعالی در هیچ سرفصلی ثبت نشده است.
          </p>
        )}
      </div>

      {/* Create / Edit Form */}
      {showForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeSave();
          }}
          className="rounded-xl border border-[#243B5A]/30 bg-white p-4 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-[#E2DDD0] pb-2">
            <h4 className="text-xs font-bold text-[#1D3250]">
              {editingId ? 'ویرایش سند هزینه' : 'ثبت سند هزینه جدید'}
            </h4>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowForm(false);
              }}
              className="rounded p-1 text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
              aria-label="بستن فرم"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div className="md:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                عنوان سند هزینه *
              </label>
              <input
                type="text"
                required
                value={fTitle}
                onChange={(e) => {
                  setFTitle(e.target.value);
                  onDirtyChange?.(true);
                }}
                placeholder="مثلاً: فاکتور خرید سنگ و مصالح فاز ۱"
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                سرفصل هزینه *
              </label>
              {fAddingCategory ? (
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={fCustomCategory}
                    onChange={(e) => {
                      setFCustomCategory(e.target.value);
                      onDirtyChange?.(true);
                    }}
                    placeholder="نام سرفصل جدید..."
                    className="h-9 min-w-0 flex-1 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setFAddingCategory(false)}
                    className="h-9 rounded-lg border border-[#CEC8BA] px-2 text-[11px] text-[#5B6573] cursor-pointer"
                  >
                    فهرست
                  </button>
                </div>
              ) : (
                <div className="flex gap-1">
                  <select
                    value={fCategory}
                    onChange={(e) => {
                      setFCategory(e.target.value);
                      onDirtyChange?.(true);
                    }}
                    className="h-9 min-w-0 flex-1 rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setFCustomCategory('');
                      setFAddingCategory(true);
                    }}
                    title="افزودن سرفصل جدید"
                    className="h-9 rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-[11px] text-[#1D3250] hover:bg-[#E5EBF2] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                مبلغ (ریال) *
              </label>
              <MoneyInput
                unit="ریال"
                required
                showNumericToman
                value={fAmount}
                onValueChange={(_, clean) => {
                  setFAmount(clean);
                  onDirtyChange?.(true);
                }}
                placeholder="مثلاً: ۱٬۵۰۰٬۰۰۰٬۰۰۰"
                ariaLabel="مبلغ سند هزینه (ریال)"
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                تاریخ سند *
              </label>
              <JalaliDateInput
                value={fDate}
                onChange={(v) => {
                  setFDate(v);
                  onDirtyChange?.(true);
                }}
                compact
                ariaLabel="تاریخ سند هزینه"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                شماره فاکتور / سند
              </label>
              <input
                type="text"
                value={fDocNumber}
                onChange={(e) => {
                  setFDocNumber(e.target.value);
                  onDirtyChange?.(true);
                }}
                placeholder="مثلاً: F-1405-102"
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                نوع ارتباط
              </label>
              <select
                value={fLinkScope}
                onChange={(e) => {
                  const next = e.target.value as LinkScope;
                  setFLinkScope(next);
                  if (next === 'standalone') {
                    setFWorkOrderId('');
                    setFTopicId('');
                  } else if (next === 'topic') {
                    setFWorkOrderId('');
                  }
                  onDirtyChange?.(true);
                }}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs"
              >
                <option value="standalone">مستقل در سطح پروژه</option>
                <option value="work-order">مرتبط با دستورکار</option>
                <option value="topic">مرتبط با موضوع/فعالیت</option>
              </select>
            </div>

            {fLinkScope === 'work-order' && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                  انتخاب دستورکار
                </label>
                <select
                  value={fWorkOrderId}
                  onChange={(e) => {
                    setFWorkOrderId(e.target.value);
                    onDirtyChange?.(true);
                  }}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs"
                >
                  <option value="">انتخاب کنید...</option>
                  {ledger.workOrders.map((wo) => (
                    <option key={wo.id} value={wo.id}>
                      {wo.title || wo.internalNumber || wo.id}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {fLinkScope === 'work-order' && fWorkOrderId && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                  نسبت با کارکرد تأییدشده دستورکار
                </label>
                <select
                  value={fOverlapClass}
                  onChange={(e) => {
                    const v = e.target.value as typeof fOverlapClass;
                    setFOverlapClass(v);
                    if (v !== 'partial-overlap') setFCoveredAmount('');
                    onDirtyChange?.(true);
                  }}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs"
                >
                  <option value="">نامشخص (نیازمند بررسی)</option>
                  <option value="covers-approved-work">پوشش‌دهنده همان کارکرد تأییدشده</option>
                  <option value="independent">هزینه مستقل (افزوده می‌شود)</option>
                  <option value="partial-overlap">هم‌پوشانی جزئی (تفکیک مبلغ)</option>
                  <option value="unknown">ارتباط نامشخص</option>
                </select>
              </div>
            )}

            {fLinkScope === 'work-order' && fWorkOrderId && fOverlapClass === 'partial-overlap' && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                  مبلغ هم‌پوشان با کارکرد (ریال) *
                </label>
                <MoneyInput
                  unit="ریال"
                  required
                  value={fCoveredAmount}
                  onValueChange={(_, clean) => {
                    setFCoveredAmount(clean);
                    onDirtyChange?.(true);
                  }}
                  placeholder="مثلاً: ۵٬۰۰۰٬۰۰۰"
                  ariaLabel="مبلغ هم‌پوشان با کارکرد تأییدشده"
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
                />
              </div>
            )}

            {(fLinkScope === 'topic' || fLinkScope === 'work-order') && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                  موضوع مرتبط {fLinkScope === 'work-order' ? '(اختیاری)' : ''}
                </label>
                <select
                  value={fTopicId}
                  onChange={(e) => {
                    setFTopicId(e.target.value);
                    onDirtyChange?.(true);
                  }}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs"
                >
                  <option value="">بدون موضوع مشخص</option>
                  {ledger.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="md:col-span-2 lg:col-span-4">
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                شرح و توضیحات
              </label>
              <textarea
                rows={2}
                value={fDescription}
                onChange={(e) => {
                  setFDescription(e.target.value);
                  onDirtyChange?.(true);
                }}
                placeholder="توضیحات تکمیلی درباره این فاکتور یا سند هزینه..."
                className="w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] p-2.5 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Attachments */}
            <div className="md:col-span-2 lg:col-span-4 rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1D3250]">
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>پیوست‌های سند هزینه (فاکتور اسکن‌شده، رسید و...)</span>
                </span>
                {onUploadAttachment && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      onChange={(e) => void handleUploadFile(e)}
                    />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md border border-[#1D3250] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1D3250] hover:bg-[#E5EBF2] cursor-pointer disabled:opacity-60"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploading ? 'در حال بارگذاری...' : 'آپلود پیوست جدید'}</span>
                    </button>
                  </>
                )}
              </div>
              {fAttIds.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {fAttIds.map((aid) => {
                    const att = attById.get(aid);
                    return (
                      <span
                        key={aid}
                        className="inline-flex items-center gap-1 rounded-md border border-[#CAD6E6] bg-white px-2 py-1 text-[11px] text-[#1D3250]"
                      >
                        <FileText className="h-3 w-3 shrink-0" />
                        <span className="max-w-[180px] truncate">{att?.fileName || aid}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setFAttIds((prev) => prev.filter((x) => x !== aid));
                            onDirtyChange?.(true);
                          }}
                          className="text-[#8A2E2E] hover:opacity-80 cursor-pointer"
                          aria-label="حذف پیوست"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2DDD0] pt-3">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowForm(false);
              }}
              className="rounded-lg border border-[#CEC8BA] bg-white px-3.5 py-2 text-xs font-medium text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#2D6A4F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#245740] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {saving ? 'در حال ثبت...' : editingId ? 'ذخیره تغییرات سند' : 'ثبت و ذخیره سند هزینه'}
            </button>
          </div>
        </form>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E2DDD0] bg-white p-2.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جست‌وجو در عنوان، شماره سند، سرفصل یا دستورکار..."
            className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] pr-8 pl-2.5 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-[#5B6573]">
          <Filter className="h-3.5 w-3.5" />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8 rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs"
          >
            <option value="ALL">همه سرفصل‌ها</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <select
            value={linkFilter}
            onChange={(e) =>
              setLinkFilter(e.target.value as 'ALL' | 'standalone' | 'work-order' | 'topic')
            }
            className="h-8 rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs"
          >
            <option value="ALL">همه انواع ارتباط</option>
            <option value="standalone">مستقل (پروژه)</option>
            <option value="work-order">مرتبط با دستورکار</option>
            <option value="topic">مرتبط با موضوع</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'فعال' | 'باطل‌شده' | 'REVIEW')}
            className="h-8 rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs"
          >
            <option value="ALL">همه وضعیت‌ها</option>
            <option value="فعال">فعال</option>
            <option value="باطل‌شده">باطل‌شده</option>
            <option value="REVIEW">نیازمند بررسی دستی</option>
          </select>
        </div>
      </div>

      {/* Unified Expenses Table */}
      <div className="overflow-x-auto rounded-xl border border-[#E2DDD0] bg-white">
        {filteredDocs.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#788290]">
            {expenseTotals.totalDocsCount === 0
              ? 'هنوز هیچ سند هزینه‌ای برای این پروژه ثبت نشده است.'
              : 'سندی مطابق با فیلتر انتخاب‌شده یافت نشد.'}
          </div>
        ) : (
          <table className="w-full min-w-[780px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-[#E2DDD0] bg-[#FAF8F3] text-[11px] font-bold text-[#1D3250]">
                <th className="px-3 py-2.5">عنوان و شماره سند</th>
                <th className="px-3 py-2.5">سرفصل</th>
                <th className="px-3 py-2.5">تاریخ</th>
                <th className="px-3 py-2.5">ارتباط</th>
                <th className="px-3 py-2.5">منبع ثبت</th>
                <th className="px-3 py-2.5 text-left">مبلغ (ریال)</th>
                <th className="px-3 py-2.5">وضعیت</th>
                <th className="px-3 py-2.5">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE8DE]">
              {filteredDocs.map((doc) => {
                const wo = doc.workOrderId ? workOrderById.get(doc.workOrderId) : undefined;
                const topic = doc.itemId ? topicById.get(doc.itemId) : undefined;
                const isVoid = doc.status === 'باطل‌شده';
                return (
                  <tr
                    key={`${doc.source}-${doc.id}`}
                    className={isVoid ? 'bg-[#FBF7F7] opacity-75' : 'hover:bg-[#FAF8F3]'}
                  >
                    <td className="px-3 py-2.5">
                      <div className={`font-semibold ${isVoid ? 'line-through text-[#788290]' : 'text-[#1D3250]'}`}>
                        {doc.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px] text-[#64707D]">
                        {doc.documentNumber && (
                          <span className="tabular-nums">شماره: {doc.documentNumber}</span>
                        )}
                        {doc.linkedAttachmentIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const first = attById.get(doc.linkedAttachmentIds[0]);
                              if (first && onPreviewAttachment) onPreviewAttachment(first);
                            }}
                            className="inline-flex items-center gap-0.5 text-[#243B5A] hover:underline cursor-pointer"
                          >
                            <Paperclip className="h-3 w-3" />
                            <span>{toPersianDigits(doc.linkedAttachmentIds.length)} پیوست</span>
                          </button>
                        )}
                      </div>
                      {isVoid && doc.voidReason && (
                        <div className="mt-0.5 text-[10px] text-[#8A2E2E]">
                          علت ابطال: {doc.voidReason}
                        </div>
                      )}
                      {doc.needsManualReview && doc.manualReviewReason && (
                        <div className="mt-1 inline-flex items-start gap-1 rounded border border-[#E6C7A8] bg-[#FDF6EE] px-2 py-0.5 text-[10px] text-[#7A4B16]">
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                          <span>
                            {doc.manualReviewReason}
                            {doc.possibleDuplicateOfId
                              ? ` (مرجع مشابه: ${doc.possibleDuplicateOfId})`
                              : ''}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded border border-[#D7D2C6] bg-[#FAF8F3] px-2 py-0.5 text-[10.5px] text-[#1D3250]">
                        {doc.costCategory}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-[#5B6573]">
                      {formatJalaliDate(doc.documentDate)}
                    </td>
                    <td className="px-3 py-2.5 text-[11px]">
                      {wo ? (
                        <button
                          type="button"
                          onClick={() => onOpenWorkOrderDetail?.(wo.id)}
                          className="text-right font-medium text-[#243B5A] hover:underline cursor-pointer"
                        >
                          دستورکار: {wo.title || wo.internalNumber || wo.id}
                        </button>
                      ) : topic ? (
                        <button
                          type="button"
                          onClick={() => onOpenTopicDetail?.(topic.id)}
                          className="text-right font-medium text-[#243B5A] hover:underline cursor-pointer"
                        >
                          موضوع: {topic.title}
                        </button>
                      ) : (
                        <span className="text-[#788290]">مستقل (سطح پروژه)</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[10.5px] text-[#64707D]">
                      {doc.sourceLabel}
                    </td>
                    <td className={`px-3 py-2.5 text-left font-bold tabular-nums ${isVoid ? 'text-[#788290] line-through' : 'text-[#1D3250]'}`}>
                      {formatRialFaSigned(doc.amount)}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[10.5px] font-semibold ${
                          isVoid
                            ? 'bg-[#FBF1F1] text-[#8A2E2E] border border-[#DFB8B8]'
                            : 'bg-[#EEF6F1] text-[#1E4D38] border border-[#B6D1C2]'
                        }`}
                      >
                        {doc.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {doc.source === 'canonical' ? (
                        <div className="flex items-center gap-1">
                          {!isVoid && (
                            <button
                              type="button"
                              onClick={() => openEditForm(doc)}
                              title="ویرایش"
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-white text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {isVoid ? (
                            <button
                              type="button"
                              onClick={() => void handleRestoreDoc(doc)}
                              title="فعال‌سازی مجدد"
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#B6D1C2] bg-white text-[#1E4D38] hover:bg-[#EEF6F1] cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidTarget(doc);
                                setVoidReason('');
                              }}
                              title="ابطال با حفظ سابقه"
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#E6C7A8] bg-white text-[#7A4B16] hover:bg-[#FDF6EE] cursor-pointer"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(doc)}
                            title="حذف کامل"
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#DFB8B8] bg-white text-[#8A2E2E] hover:bg-[#FBF1F1] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-[#788290]">سابقه قبلی</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Void Dialog */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4" dir="rtl">
          <div className="w-full max-w-md rounded-xl border border-[#E2DDD0] bg-white p-4 space-y-3">
            <h4 className="text-sm font-bold text-[#1D3250]">ابطال سند هزینه (با حفظ سابقه)</h4>
            <p className="text-xs text-[#5B6573]">
              سند «{voidTarget.title}» به مبلغ {formatRialFaSigned(voidTarget.amount)} باطل می‌شود و مبلغ آن از مانده بودجه پروژه بازگردانده خواهد شد.
            </p>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                دلیل ابطال (اختیاری)
              </label>
              <input
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="مثلاً: ثبت اشتباه یا اصلاح فاکتور..."
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="rounded-lg border border-[#CEC8BA] bg-white px-3 py-1.5 text-xs text-[#5B6573] cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmVoid()}
                className="rounded-lg bg-[#9A5B13] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                تأیید ابطال
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Dialog */}
      {deleteTarget && (
        <ConfirmDialog
          open={true}
          title="تأیید حذف سند هزینه"
          message={`آیا از حذف کامل سند هزینه «${deleteTarget.title}» به مبلغ ${formatRialFaSigned(deleteTarget.amount)} مطمئن هستید؟`}
          confirmLabel="بله، حذف شود"
          cancelLabel="انصراف"
          danger
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
};
