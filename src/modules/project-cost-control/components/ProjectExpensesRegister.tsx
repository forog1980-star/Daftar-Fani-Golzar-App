import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  ChevronDown,
  Edit2,
  FileText,
  Filter,
  Link2,
  Paperclip,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AttachmentRecord,
  DocumentItem,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../../../types';
import {
  formatJalaliDate,
  formatTomanNumericFromRial,
  todayIsoDate,
  toPersianDigits,
} from '../../../utils/format';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { CleanNumericInput, MoneyInput } from '../../../components/common/FormattedNumberInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import {
  calculateExecutionReportAmount,
  calculateWorkOrderRowTotal,
  formatNumberFaSigned,
  formatRialFaSigned,
  getEffectiveWorkOrderStatus,
} from '../calculations';
import {
  addCustomCostCategoryToLedger,
  computeProjectBudgetSummary,
  computeProjectExpenseTotals,
  getUserDefinedCostCategories,
  removeCustomCostCategoryFromLedger,
  upsertExpenseDocument,
  voidOrDeleteExpenseDocument,
  UnifiedExpenseDocView,
} from '../expenseLedger';
import { computeEffectiveProjectConsumption } from '../integratedWorkflow';
import { EXPENSE_DOCUMENT_TYPES, ProjectCostControlLedger } from '../types';

const SAVED_EXPENSE_HEADINGS_STORAGE_KEY = 'daftar_fani_saved_expense_headings_v1';

const COMMON_EXPENSE_UNITS: readonly string[] = [
  'عدد',
  'ریال',
  'کیلوگرم',
  'تن',
  'متر',
  'مترمربع',
  'مترمکعب',
  'ساعت',
  'روز',
  'سرویس',
  'فقره',
  'بسته',
  'جلد',
  'نوبت',
  'دستگاه',
];

function readSavedExpenseHeadings(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined'
      ? localStorage.getItem(SAVED_EXPENSE_HEADINGS_STORAGE_KEY)
      : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function writeSavedExpenseHeadings(items: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const unique = Array.from(new Set(items.map((x) => x.trim()).filter(Boolean)));
    localStorage.setItem(SAVED_EXPENSE_HEADINGS_STORAGE_KEY, JSON.stringify(unique));
  } catch {
    // ignore storage quota errors
  }
}

function parseDecimalInput(raw: string): number {
  const digits = String(raw ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[,٬\s]/g, '');
  const num = Number(digits);
  return Number.isFinite(num) ? num : 0;
}

export interface ProjectExpensesRegisterProps {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  projectAttachments: AttachmentRecord[];
  allProjects?: Project[];
  projectDocuments?: DocumentItem[];
  projectStatements?: ProgressStatement[];
  globalSearchQuery?: string;
  onSaveLedger: (nextLedger: ProjectCostControlLedger) => Promise<void>;
  onUploadAttachment?: (file: File) => Promise<AttachmentRecord>;
  onPreviewAttachment?: (att: AttachmentRecord, siblings?: AttachmentRecord[]) => void;
  onOpenWorkOrderDetail?: (woId: string) => void;
  onOpenTopicDetail?: (topicId: string) => void;
  onOpenStatement?: (statementId: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  saveHandlerRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
  /** When true, hides all create/edit/void/delete controls and displays preserved historical records read-only */
  readOnlyArchive?: boolean;
  /** Highlights and scrolls to the specified historical expense document ID */
  highlightDocId?: string | null;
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
  allProjects = [],
  projectDocuments = [],
  projectStatements = [],
  globalSearchQuery = '',
  onSaveLedger,
  onUploadAttachment,
  onPreviewAttachment,
  onOpenWorkOrderDetail,
  onOpenTopicDetail,
  onOpenStatement,
  onDirtyChange,
  saveHandlerRef,
  readOnlyArchive = true,
  highlightDocId = null,
}) => {
  const savingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  React.useEffect(() => {
    if (!highlightDocId) return;
    const el = rowRefs.current[highlightDocId];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightDocId]);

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

  // Smart user-defined headings memory (cross-project localStorage + ledger)
  const [savedHeadings, setSavedHeadings] = useState<string[]>(() => readSavedExpenseHeadings());
  const [showHeadingsManager, setShowHeadingsManager] = useState(false);
  const [newHeadingInput, setNewHeadingInput] = useState('');
  const [headingDropdownOpen, setHeadingDropdownOpen] = useState(false);

  // Form fields
  const [fTitle, setFTitle] = useState('');
  const [fCategory, setFCategory] = useState('');
  const [fDocType, setFDocType] = useState('فاکتور رسمی');
  const [fUnit, setFUnit] = useState('عدد');
  const [fQuantity, setFQuantity] = useState('1');
  const [fUnitPrice, setFUnitPrice] = useState('');
  const [fDate, setFDate] = useState(todayIsoDate());
  const [fDocNumber, setFDocNumber] = useState('');
  const [fLinkScope, setFLinkScope] = useState<LinkScope>('standalone');
  const [fWorkOrderId, setFWorkOrderId] = useState('');
  const [fTopicId, setFTopicId] = useState('');
  const [fLinkedProjectIds, setFLinkedProjectIds] = useState<string[]>([]);
  const [fLinkedDocumentIds, setFLinkedDocumentIds] = useState<string[]>([]);
  const [fLinkedStatementIds, setFLinkedStatementIds] = useState<string[]>([]);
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

  const userCategories = useMemo(
    () => getUserDefinedCostCategories(ledger, savedHeadings),
    [ledger, savedHeadings]
  );
  const expenseTotals = useMemo(() => computeProjectExpenseTotals(ledger), [ledger]);
  const usedCategoryTotals = useMemo(
    () => expenseTotals.byCategory.filter((c) => c.docsCount > 0 || (ledger.customCostCategories ?? []).includes(c.category)),
    [expenseTotals.byCategory, ledger.customCostCategories]
  );

  const otherProjects = useMemo(
    () => allProjects.filter((p) => p.id !== project.id),
    [allProjects, project.id]
  );

  const projectById = useMemo(() => new Map(allProjects.map((p) => [p.id, p])), [allProjects]);
  const docById = useMemo(() => new Map(projectDocuments.map((d) => [d.id, d])), [projectDocuments]);
  const stmtById = useMemo(() => new Map(projectStatements.map((s) => [s.id, s])), [projectStatements]);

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

  const computedTotalRial = useMemo(() => {
    const qty = parseDecimalInput(fQuantity);
    const price = parseRialInput(fUnitPrice);
    if (qty > 0 && price > 0) return Math.round(qty * price);
    return 0;
  }, [fQuantity, fUnitPrice]);

  const filteredHeadingSuggestions = useMemo(() => {
    const q = fCategory.trim().toLowerCase();
    if (!q) return userCategories;
    return userCategories.filter((c) => c.toLowerCase().includes(q));
  }, [fCategory, userCategories]);

  React.useEffect(() => {
    if (!readOnlyArchive) return;
    setShowForm(false);
    setShowHeadingsManager(false);
    setVoidTarget(null);
    setDeleteTarget(null);
    onDirtyChange?.(false);
  }, [readOnlyArchive, onDirtyChange]);

  const rememberHeading = async (raw: string, alsoSaveToLedger = false) => {
    if (readOnlyArchive) return;
    const clean = raw.trim();
    if (!clean) return;
    if (!savedHeadings.includes(clean)) {
      const nextSaved = [...savedHeadings, clean];
      setSavedHeadings(nextSaved);
      writeSavedExpenseHeadings(nextSaved);
    }
    if (alsoSaveToLedger && !(ledger.customCostCategories ?? []).includes(clean)) {
      try {
        await onSaveLedger(addCustomCostCategoryToLedger(ledger, clean));
      } catch {
        // already reflected in local state
      }
    }
  };

  const forgetHeading = async (raw: string) => {
    if (readOnlyArchive) return;
    const clean = raw.trim();
    const nextSaved = savedHeadings.filter((h) => h !== clean);
    setSavedHeadings(nextSaved);
    writeSavedExpenseHeadings(nextSaved);
    if ((ledger.customCostCategories ?? []).includes(clean)) {
      try {
        await onSaveLedger(removeCustomCostCategoryFromLedger(ledger, clean));
      } catch {
        // non-blocking
      }
    }
  };

  const toggleArrId = (arr: string[], id: string) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  const scopedWorkOrders = useMemo(() => {
    const seen = new Set<string>();
    const list: ProjectCostControlLedger['workOrders'] = [];
    for (const w of ledger.workOrders ?? []) {
      if (!w || !w.id || w.projectId !== project.id || seen.has(w.id)) continue;
      seen.add(w.id);
      list.push(w);
    }
    return list;
  }, [ledger.workOrders, project.id]);

  const budgetSummary = useMemo(() => {
    const totalCommitmentRial = scopedWorkOrders
      .filter((w) => getEffectiveWorkOrderStatus(w) !== 'لغوشده')
      .reduce((sum, w) => sum + calculateWorkOrderRowTotal(w.quantity, w.unitCost), 0);
    const seenRep = new Set<string>();
    let totalApprovedWorkRial = 0;
    for (const r of ledger.executionReports ?? []) {
      if (!r || !r.id || r.projectId !== project.id || r.status !== 'تأیید فنی' || seenRep.has(r.id)) {
        continue;
      }
      seenRep.add(r.id);
      const parentWo = scopedWorkOrders.find((w) => w.id === r.workOrderId);
      if (parentWo && getEffectiveWorkOrderStatus(parentWo) === 'لغوشده') continue;
      totalApprovedWorkRial += calculateExecutionReportAmount(r.quantity, r.unitCost);
    }
    if (readOnlyArchive) {
      const approvedBudgetRial = Number(budget?.approvedCredit) || 0;
      return computeProjectBudgetSummary({
        approvedBudgetRial,
        totalActualExpenseRial: expenseTotals.totalActualExpenseRial,
        totalApprovedWorkRial,
        totalCommitmentRial,
        effectiveConsumedCreditRial: totalApprovedWorkRial,
        definiteEffectiveConsumedCreditRial: totalApprovedWorkRial,
        definiteRemainingBudgetRial: approvedBudgetRial - totalApprovedWorkRial,
        effectiveConsumptionStatus: 'confirmed',
        hasAmbiguousOverlap: false,
        ambiguousExpenseDocsRial: 0,
        minPossibleConsumedRial: totalApprovedWorkRial,
        maxPossibleConsumedRial: totalApprovedWorkRial,
        unlinkedApprovedWorkRial: totalApprovedWorkRial,
      });
    }
    const effective = computeEffectiveProjectConsumption({
      projectId: project.id,
      workOrders: scopedWorkOrders,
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
  }, [budget?.approvedCredit, expenseTotals, ledger.executionReports, project.id, readOnlyArchive, scopedWorkOrders]);

  const resetForm = () => {
    setEditingId(null);
    setFTitle('');
    setFCategory('');
    setFDocType('فاکتور رسمی');
    setFUnit('عدد');
    setFQuantity('1');
    setFUnitPrice('');
    setFDate(todayIsoDate());
    setFDocNumber('');
    setFLinkScope('standalone');
    setFWorkOrderId('');
    setFTopicId('');
    setFLinkedProjectIds([]);
    setFLinkedDocumentIds([]);
    setFLinkedStatementIds([]);
    setFOverlapClass('');
    setFCoveredAmount('');
    setFDescription('');
    setFAttIds([]);
    setHeadingDropdownOpen(false);
    onDirtyChange?.(false);
  };

  const openCreateForm = () => {
    if (readOnlyArchive) return;
    resetForm();
    setFeedback(null);
    setShowForm(true);
  };

  const openEditForm = (doc: UnifiedExpenseDocView) => {
    if (readOnlyArchive) return;
    if (doc.source !== 'canonical') return;
    setEditingId(doc.id);
    setFTitle(doc.title);
    setFCategory(doc.costCategory || '');
    setFDocType(doc.documentType || 'سند هزینه');
    setFUnit(doc.unit || 'فقره');
    setFQuantity(String(doc.quantity && doc.quantity > 0 ? doc.quantity : 1));
    setFUnitPrice(
      String(
        doc.unitPrice !== undefined && doc.unitPrice >= 0
          ? doc.unitPrice
          : doc.amount || ''
      )
    );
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
    setFLinkedProjectIds(doc.linkedProjectIds || []);
    setFLinkedDocumentIds(doc.linkedDocumentIds || []);
    setFLinkedStatementIds(doc.linkedStatementIds || []);
    setFOverlapClass(doc.overlapClassification ?? '');
    setFCoveredAmount(
      doc.coveredWorkAmountRial !== undefined ? String(doc.coveredWorkAmountRial) : ''
    );
    setFDescription(doc.description || '');
    setFAttIds(doc.linkedAttachmentIds || []);
    setHeadingDropdownOpen(false);
    setFeedback(null);
    setShowForm(true);
    onDirtyChange?.(false);
  };

  const executeSave = async (): Promise<boolean> => {
    if (readOnlyArchive) return false;
    if (savingRef.current) return false;
    const finalCategory = fCategory.trim();
    if (!finalCategory) {
      setFeedback({ tone: 'error', text: 'لطفاً سرفصل هزینه را انتخاب کنید یا نام سرفصل جدید را وارد نمایید.' });
      return false;
    }
    const qtyNum = parseDecimalInput(fQuantity);
    const unitPriceNum = parseRialInput(fUnitPrice);
    if (qtyNum <= 0) {
      setFeedback({ tone: 'error', text: 'مقدار / تعداد باید عددی بزرگ‌تر از صفر باشد.' });
      return false;
    }
    if (unitPriceNum <= 0) {
      setFeedback({ tone: 'error', text: 'قیمت واحد / مبلغ هر واحد باید بزرگ‌تر از صفر باشد.' });
      return false;
    }
    const amountNum = Math.round(qtyNum * unitPriceNum);

    savingRef.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      const { ledger: nextLedgerRaw, document: savedDoc } = upsertExpenseDocument(ledger, {
        id: editingId || undefined,
        title: fTitle,
        costCategory: finalCategory,
        documentType: fDocType.trim() || 'سند هزینه',
        unit: fUnit.trim() || 'عدد',
        quantity: qtyNum,
        unitPrice: unitPriceNum,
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
        linkedProjectIds: fLinkedProjectIds,
        linkedDocumentIds: fLinkedDocumentIds,
        linkedStatementIds: fLinkedStatementIds,
        description: fDescription,
        linkedAttachmentIds: fAttIds,
        overlapClassification:
          fLinkScope === 'work-order' && fOverlapClass ? fOverlapClass : undefined,
        coveredWorkAmountRial:
          fLinkScope === 'work-order' && fOverlapClass === 'partial-overlap'
            ? parseRialInput(fCoveredAmount)
            : undefined,
      });
      // Smartly remember every user-defined heading in both ledger & localStorage
      const nextLedger = addCustomCostCategoryToLedger(nextLedgerRaw, finalCategory);
      await onSaveLedger(nextLedger);
      if (!savedHeadings.includes(finalCategory)) {
        const nextSaved = [...savedHeadings, finalCategory];
        setSavedHeadings(nextSaved);
        writeSavedExpenseHeadings(nextSaved);
      }
      resetForm();
      setShowForm(false);
      setFeedback({
        tone: 'success',
        text: editingId
          ? `سند هزینه «${savedDoc.title}» با موفقیت به‌روزرسانی شد و مانده بودجه پروژه بازمحاسبه گردید.`
          : `سند هزینه «${savedDoc.title}» ثبت شد و سرفصل «${finalCategory}» برای استفاده‌های بعدی ذخیره گردید.`,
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
    saveHandlerRef.current = !readOnlyArchive && showForm ? executeSave : null;
    return () => {
      if (saveHandlerRef) saveHandlerRef.current = null;
    };
  });

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnlyArchive) {
      e.target.value = '';
      return;
    }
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
    if (readOnlyArchive) return;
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
        text: `سند «${title}» باطل شد و مبلغ آن از مجموع هزینه‌های انجام‌شده و مانده بودجه بازگردانده شد (سابقه حفظ گردید).`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در ابطال سند هزینه.',
      });
    }
  };

  const handleRestoreDoc = async (doc: UnifiedExpenseDocView) => {
    if (readOnlyArchive) return;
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
    if (readOnlyArchive) return;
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

  const nonZeroCategories = usedCategoryTotals.filter((c) => c.docsCount > 0 || c.totalAmountRial > 0);

  return (
    <div className="space-y-4 text-right" dir="rtl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD0] pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
            <Receipt className="h-4 w-4 text-[#2D6A4F]" />
            <span>
              {readOnlyArchive
                ? 'بایگانی اسناد هزینه قدیمی پروژه (فقط‌خواندنی)'
                : 'دفتر یکپارچه ثبت هزینه و اسناد مالی پروژه'}
            </span>
          </h3>
          <p className="mt-0.5 text-[11px] text-[#5B6573]">
            {readOnlyArchive
              ? 'ثبت هزینه مستقیم غیرفعال شده است. اسناد تاریخی این بخش بدون حذف و صرفاً جهت مشاهده حفظ شده‌اند و در مصرف جاری بودجه (مبتنی بر اعلام‌های تأییدشده دستورکارها) لحاظ نمی‌شوند.'
              : 'مانده بودجه پروژه از تفاضل بودجه مصوب و مجموع هزینه‌های انجام‌شده (مصرف مؤثر بدون دوباره‌شماری) نمایش داده می‌شود و تعهد دستورکارها مستقل از بودجه است.'}
          </p>
        </div>
        {!readOnlyArchive && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#245740] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>ثبت سند هزینه جدید</span>
          </button>
        )}
      </div>

      {readOnlyArchive && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#C6D5E6] bg-[#EEF4FA] px-3.5 py-2.5 text-xs text-[#1D4E89]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>حالت بایگانی فقط‌خواندنی فعال است.</strong> برای ثبت هر هزینه یا کارکرد جدید، از بخش{' '}
            <strong>«پرونده مالی ← دستورکارها ← ثبت اعلام کارکرد جدید»</strong> اقدام کنید. هیچ سند قدیمی به‌صورت خودکار حذف یا با دستورکارها ادغام نشده است.
          </div>
        </div>
      )}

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

      {/* Four Authoritative Summary Cards — Bound to Canonical Effective Consumption */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
        <div className="rounded-xl border border-[#CAD6E6] bg-[#EEF3F9] p-3.5">
          <div className="text-[11px] font-medium text-[#526071]">بودجه مصوب پروژه</div>
          <div className="mt-1.5 text-sm font-bold text-[#1D3250]">
            {formatRialFaSigned(budgetSummary.approvedBudgetRial)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#64707D]">
            {formatTomanNumericFromRial(budgetSummary.approvedBudgetRial)}
          </div>
        </div>

        <div
          className={`rounded-xl border p-3.5 ${
            budgetSummary.hasAmbiguousOverlap
              ? 'border-[#E6D3A7] bg-[#FDF8EC]'
              : 'border-[#E6C7A8] bg-[#FDF6EE]'
          }`}
        >
          <div
            className={`text-[11px] font-medium ${
              budgetSummary.hasAmbiguousOverlap ? 'text-[#7A520D]' : 'text-[#7A4B16]'
            }`}
          >
            مجموع هزینه‌های انجام‌شده
          </div>
          <div
            className={`mt-1.5 text-sm font-bold ${
              budgetSummary.hasAmbiguousOverlap ? 'text-[#7A520D]' : 'text-[#7A4B16]'
            }`}
          >
            {budgetSummary.hasAmbiguousOverlap
              ? 'نامشخص؛ نیازمند بررسی'
              : formatRialFaSigned(
                  budgetSummary.effectiveConsumedCreditRial ?? budgetSummary.totalActualExpenseRial
                )}
          </div>
          <div
            className={`mt-0.5 text-[10.5px] ${
              budgetSummary.hasAmbiguousOverlap ? 'text-[#7A520D]' : 'text-[#7A4B16]'
            }`}
          >
            {budgetSummary.hasAmbiguousOverlap
              ? `مصرف قطعی: ${formatRialFaSigned(budgetSummary.minPossibleConsumedRial ?? 0)} · مبلغ مبهم: ${formatRialFaSigned(budgetSummary.ambiguousExpenseDocsRial ?? 0)}`
              : formatTomanNumericFromRial(
                  budgetSummary.effectiveConsumedCreditRial ?? budgetSummary.totalActualExpenseRial
                )}
          </div>
        </div>

        <div
          className={`rounded-xl border p-3.5 ${
            budgetSummary.hasAmbiguousOverlap
              ? 'border-[#E6D3A7] bg-[#FDF8EC]'
              : budgetSummary.remainingBudgetRial < 0
                ? 'border-[#DFB8B8] bg-[#FBF1F1]'
                : 'border-[#B6D1C2] bg-[#EEF6F1]'
          }`}
        >
          <div
            className={`text-[11px] font-medium ${
              budgetSummary.hasAmbiguousOverlap
                ? 'text-[#7A520D]'
                : budgetSummary.remainingBudgetRial < 0
                  ? 'text-[#8A2E2E]'
                  : 'text-[#1E4D38]'
            }`}
          >
            مانده بودجه پروژه
          </div>
          <div
            className={`mt-1.5 text-sm font-bold ${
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
          <div className="mt-0.5 text-[10.5px] text-[#526071]">
            {budgetSummary.hasAmbiguousOverlap
              ? `بازه مصرف احتمالی: ${formatRialFaSigned(budgetSummary.minPossibleConsumedRial ?? 0)} تا ${formatRialFaSigned(budgetSummary.maxPossibleConsumedRial ?? 0)}`
              : budgetSummary.remainingBudgetRial < 0
                ? 'اضافه‌هزینه نسبت به بودجه مصوب'
                : 'بودجه مصوب − مجموع هزینه‌های انجام‌شده'}
          </div>
        </div>

        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5">
          <div className="text-[11px] font-medium text-[#5B6573]">تعهد دستورکارها</div>
          <div className="mt-1.5 text-sm font-bold text-[#1D3250]">
            {formatRialFaSigned(budgetSummary.totalCommitmentRial)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#64707D]">
            مستقل از هزینه و بدون کسر مجدد از بودجه
          </div>
        </div>
      </div>

      {/* User-Defined Category Breakdown (zero rigid defaults) */}
      <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-[#1D3250]">
            سرفصل‌های هزینه تعریف‌شده توسط شما
          </span>
          {!readOnlyArchive && (
            <button
              type="button"
              onClick={() => setShowHeadingsManager((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>{showHeadingsManager ? 'بستن مدیریت سرفصل‌ها' : 'تعریف / مدیریت سرفصل‌ها'}</span>
            </button>
          )}
        </div>

        {!readOnlyArchive && showHeadingsManager && (
          <div className="rounded-lg border border-[#CAD6E6] bg-white p-3 space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={newHeadingInput}
                onChange={(e) => setNewHeadingInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const v = newHeadingInput.trim();
                    if (v) {
                      void rememberHeading(v, true);
                      setNewHeadingInput('');
                    }
                  }
                }}
                placeholder="نام سرفصل دلخواه (مثلاً: تدارکات مراسم، خرید سنگ، حمل‌ونقل...)"
                className="h-8 min-w-0 flex-1 rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const v = newHeadingInput.trim();
                  if (!v) return;
                  void rememberHeading(v, true);
                  setNewHeadingInput('');
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#243B5A] px-3 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>افزودن</span>
              </button>
            </div>
            {userCategories.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {userCategories.map((cat) => (
                  <span
                    key={cat}
                    className="inline-flex items-center gap-1 rounded-full border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 py-0.5 text-[11px] text-[#1D3250]"
                  >
                    <span>{cat}</span>
                    <button
                      type="button"
                      onClick={() => void forgetHeading(cat)}
                      className="text-[#8A2E2E] hover:opacity-75 cursor-pointer"
                      title="حذف از فهرست پیشنهادها"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <p className="text-[10.5px] text-[#64707D]">
              سرفصل‌هایی که تعریف می‌کنید ذخیره می‌شوند و هنگام ثبت اسناد هزینه بعدی در فهرست کشویی پیشنهاد می‌شوند.
            </p>
          </div>
        )}

        {usedCategoryTotals.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {usedCategoryTotals.map((cat) => {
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
        ) : (
          <p className="text-[11px] text-[#788290]">
            هنوز سرفصل اختصاصی تعریف یا استفاده نشده است. می‌توانید از دکمه «تعریف / مدیریت سرفصل‌ها» یا هنگام ثبت سند هزینه جدید، سرفصل‌های دلخواه خود را اضافه کنید.
          </p>
        )}
        {usedCategoryTotals.length > 0 && nonZeroCategories.length === 0 && (
          <p className="text-[11px] text-[#788290]">
            هنوز سند هزینه فعالی در هیچ سرفصلی ثبت نشده است.
          </p>
        )}
      </div>

      {/* Create / Edit Form in centered viewport portal */}
      {!readOnlyArchive && showForm &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-[#1D3250]/40 backdrop-blur-[1px] p-3 sm:p-5"
            dir="rtl"
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? 'ویرایش سند هزینه' : 'ثبت سند هزینه جدید'}
            onClick={() => {
              resetForm();
              setShowForm(false);
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeSave();
              }}
              onClick={(e) => e.stopPropagation()}
              className="animate-modal-in max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#CFCAC0] bg-white p-5 shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between border-b border-[#E2DDD0] pb-2.5">
                <h4 className="text-sm font-bold text-[#1D3250]">
                  {editingId ? 'ویرایش سند هزینه' : 'ثبت سند هزینه جدید'}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setShowForm(false);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] text-[#5B6573] hover:border-[#9E3B3B] hover:text-[#9E3B3B] cursor-pointer"
                  aria-label="بستن فرم"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            {/* Title */}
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

            {/* Smart user-defined heading combobox */}
            <div className="relative">
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                سرفصل هزینه (قابل تعریف) *
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={fCategory}
                  onFocus={() => setHeadingDropdownOpen(true)}
                  onChange={(e) => {
                    setFCategory(e.target.value);
                    setHeadingDropdownOpen(true);
                    onDirtyChange?.(true);
                  }}
                  placeholder="انتخاب یا تایپ سرفصل جدید..."
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] pl-8 pr-2.5 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setHeadingDropdownOpen((v) => !v)}
                  className="absolute left-1 top-1 inline-flex h-7 w-7 items-center justify-center rounded text-[#5B6573] hover:bg-[#E5EBF2] cursor-pointer"
                  aria-label="باز کردن فهرست سرفصل‌ها"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </div>
              {headingDropdownOpen && (
                <div className="absolute right-0 left-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#CFCAC0] bg-white p-1.5 shadow-lg space-y-1">
                  {fCategory.trim() && !userCategories.includes(fCategory.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        void rememberHeading(fCategory.trim(), true);
                        setHeadingDropdownOpen(false);
                      }}
                      className="flex w-full items-center gap-1.5 rounded-lg bg-[#EEF6F1] px-2.5 py-1.5 text-right text-[11px] font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span>افزودن و ذخیره سرفصل «{fCategory.trim()}»</span>
                    </button>
                  )}
                  {filteredHeadingSuggestions.length === 0 ? (
                    <div className="px-2 py-2 text-[11px] text-[#788290]">
                      سرفصل ذخیره‌شده‌ای وجود ندارد — نام دلخواه خود را تایپ کنید تا ذخیره شود.
                    </div>
                  ) : (
                    filteredHeadingSuggestions.map((cat) => (
                      <div
                        key={cat}
                        className="flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs hover:bg-[#EEF3F9]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setFCategory(cat);
                            setHeadingDropdownOpen(false);
                            onDirtyChange?.(true);
                          }}
                          className="flex-1 text-right text-[#1D3250] cursor-pointer"
                        >
                          {cat}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void forgetHeading(cat);
                          }}
                          className="rounded p-0.5 text-[#8A2E2E] hover:bg-[#FBF1F1] cursor-pointer"
                          title="حذف از پیشنهادها"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  )}
                  <button
                    type="button"
                    onClick={() => setHeadingDropdownOpen(false)}
                    className="w-full rounded-lg border-t border-[#ECE8DE] pt-1 text-center text-[10.5px] text-[#64707D] hover:text-[#1D3250] cursor-pointer"
                  >
                    بستن فهرست
                  </button>
                </div>
              )}
            </div>

            {/* Document type */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                نوع سند
              </label>
              <select
                value={fDocType}
                onChange={(e) => {
                  setFDocType(e.target.value);
                  onDirtyChange?.(true);
                }}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-xs focus:border-[#1D3250] focus:bg-white focus:outline-none"
              >
                {EXPENSE_DOCUMENT_TYPES.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt}
                  </option>
                ))}
              </select>
            </div>

            {/* Unit-based auto-calculated amount panel */}
            <div className="md:col-span-2 lg:col-span-4 rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                  واحد شمارش *
                </label>
                <input
                  type="text"
                  list="expense-common-units"
                  value={fUnit}
                  onChange={(e) => {
                    setFUnit(e.target.value);
                    onDirtyChange?.(true);
                  }}
                  placeholder="عدد، کیلوگرم، ریال..."
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs focus:border-[#1D3250] focus:outline-none"
                />
                <datalist id="expense-common-units">
                  {COMMON_EXPENSE_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                  مقدار / تعداد *
                </label>
                <CleanNumericInput
                  allowDecimal
                  required
                  showWords={false}
                  value={fQuantity}
                  onValueChange={(_, clean) => {
                    setFQuantity(clean);
                    onDirtyChange?.(true);
                  }}
                  placeholder="مثلاً: ۱۰"
                  ariaLabel="مقدار یا تعداد سند هزینه"
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs focus:border-[#1D3250] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                  قیمت واحد / مبلغ هر واحد (ریال) *
                </label>
                <MoneyInput
                  unit="ریال"
                  required
                  showNumericToman
                  value={fUnitPrice}
                  onValueChange={(_, clean) => {
                    setFUnitPrice(clean);
                    onDirtyChange?.(true);
                  }}
                  placeholder="مثلاً: ۱۵۰٬۰۰۰٬۰۰۰"
                  ariaLabel="قیمت واحد سند هزینه (ریال)"
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs focus:border-[#1D3250] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#526071]">
                  جمع کل (محاسبه خودکار)
                </label>
                <div className="flex h-9 items-center rounded-lg border border-[#B9C8DC] bg-[#E5EBF2] px-3 text-xs font-bold text-[#1D3250] tabular-nums">
                  {formatRialFaSigned(computedTotalRial)}
                </div>
                <div className="mt-1 text-[10.5px] font-semibold text-[#2D6A4F] tabular-nums">
                  معادل: {formatTomanNumericFromRial(computedTotalRial)}
                </div>
              </div>
            </div>

            {/* Date & Invoice Number */}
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
                نوع ارتباط اصلی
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
                  {scopedWorkOrders.map((wo) => (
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

            {/* Cross-record links: Projects, Letters/Documents, Statements */}
            <div className="md:col-span-2 lg:col-span-4 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1D3250]">
                <Link2 className="h-3.5 w-3.5" />
                <span>اتصال اختیاری به پروژه دیگر، نامه / مکاتبه، یا صورت‌وضعیت</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                <div className="rounded-lg border border-[#E2DDD0] bg-white p-2.5 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#243B5A]">
                    پروژه‌های مرتبط ({toPersianDigits(fLinkedProjectIds.length)})
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {otherProjects.length === 0 ? (
                      <div className="text-[10.5px] text-[#788290]">پروژه دیگری ثبت نشده است.</div>
                    ) : (
                      otherProjects.map((p) => (
                        <label key={p.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={fLinkedProjectIds.includes(p.id)}
                            onChange={() => {
                              setFLinkedProjectIds((prev) => toggleArrId(prev, p.id));
                              onDirtyChange?.(true);
                            }}
                            className="h-3.5 w-3.5 accent-[#243B5A]"
                          />
                          <span className="truncate">{p.code ? `${p.code} — ` : ''}{p.title}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-[#E2DDD0] bg-white p-2.5 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#243B5A]">
                    نامه‌ها و مکاتبات ({toPersianDigits(fLinkedDocumentIds.length)})
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {projectDocuments.length === 0 ? (
                      <div className="text-[10.5px] text-[#788290]">نامه یا مکاتبه‌ای در این پروژه نیست.</div>
                    ) : (
                      projectDocuments.map((d) => (
                        <label key={d.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={fLinkedDocumentIds.includes(d.id)}
                            onChange={() => {
                              setFLinkedDocumentIds((prev) => toggleArrId(prev, d.id));
                              onDirtyChange?.(true);
                            }}
                            className="h-3.5 w-3.5 accent-[#243B5A]"
                          />
                          <span className="truncate">{d.documentNumber ? `${d.documentNumber} — ` : ''}{d.subject}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-[#E2DDD0] bg-white p-2.5 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#243B5A]">
                    صورت‌وضعیت‌ها ({toPersianDigits(fLinkedStatementIds.length)})
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {projectStatements.length === 0 ? (
                      <div className="text-[10.5px] text-[#788290]">صورت‌وضعیتی در این پروژه ثبت نشده است.</div>
                    ) : (
                      projectStatements.map((st) => (
                        <label key={st.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={fLinkedStatementIds.includes(st.id)}
                            onChange={() => {
                              setFLinkedStatementIds((prev) => toggleArrId(prev, st.id));
                              onDirtyChange?.(true);
                            }}
                            className="h-3.5 w-3.5 accent-[#243B5A]"
                          />
                          <span className="truncate">
                            صورت‌وضعیت {toPersianDigits(st.statementNumber || '—')} ({st.statementType})
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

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
          </div>,
          document.body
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
            {userCategories.map((cat) => (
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
                const isHighlighted = Boolean(highlightDocId && doc.id === highlightDocId);
                return (
                  <tr
                    key={`${doc.source}-${doc.id}`}
                    ref={(el) => {
                      rowRefs.current[doc.id] = el;
                    }}
                    data-expense-doc-id={doc.id}
                    className={
                      isHighlighted
                        ? 'bg-[#FDF8EC] ring-2 ring-inset ring-[#C58A1E]'
                        : isVoid
                          ? 'bg-[#FBF7F7] opacity-75'
                          : 'hover:bg-[#FAF8F3]'
                    }
                  >
                    <td className="px-3 py-2.5">
                      <div className={`font-semibold ${isVoid ? 'line-through text-[#788290]' : 'text-[#1D3250]'}`}>
                        {doc.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px] text-[#64707D]">
                        {doc.documentType && (
                          <span className="rounded bg-[#EEF3F9] px-1.5 py-0.25 text-[10px] font-medium text-[#243B5A]">
                            {doc.documentType}
                          </span>
                        )}
                        {doc.documentNumber && (
                          <span className="tabular-nums">شماره: {doc.documentNumber}</span>
                        )}
                        {doc.quantity && doc.quantity > 0 && doc.unitPrice !== undefined && (
                          <span className="tabular-nums">
                            {formatNumberFaSigned(doc.quantity, 2)} {doc.unit || 'عدد'} × {formatRialFaSigned(doc.unitPrice)}
                          </span>
                        )}
                        {doc.linkedAttachmentIds.length > 0 && (() => {
                          const docAtts = Array.from(new Set(doc.linkedAttachmentIds))
                            .map((aid) => attById.get(aid))
                            .filter(Boolean) as AttachmentRecord[];
                          const first = docAtts[0];
                          const hasMissing = docAtts.length < new Set(doc.linkedAttachmentIds).size;
                          return (
                            <button
                              type="button"
                              disabled={!first || !onPreviewAttachment}
                              onClick={() => {
                                if (first && onPreviewAttachment) {
                                  onPreviewAttachment(first, docAtts);
                                }
                              }}
                              title={
                                first
                                  ? `پیش‌نمایش ${toPersianDigits(docAtts.length)} پیوست معتبر این سند`
                                  : 'فایل پیوست در حافظه پروژه یافت نشد'
                              }
                              className="inline-flex items-center gap-0.5 text-[#243B5A] hover:underline cursor-pointer disabled:opacity-60 disabled:cursor-default"
                            >
                              <Paperclip className="h-3 w-3" />
                              <span>
                                {toPersianDigits(doc.linkedAttachmentIds.length)} پیوست
                                {hasMissing ? ' (برخی مفقود)' : ''}
                              </span>
                            </button>
                          );
                        })()}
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
                    <td className="px-3 py-2.5 text-[11px] space-y-0.5">
                      {wo ? (
                        <button
                          type="button"
                          onClick={() => onOpenWorkOrderDetail?.(wo.id)}
                          className="block text-right font-medium text-[#243B5A] hover:underline cursor-pointer"
                        >
                          دستورکار: {wo.title || wo.internalNumber || wo.id}
                        </button>
                      ) : topic ? (
                        <button
                          type="button"
                          onClick={() => onOpenTopicDetail?.(topic.id)}
                          className="block text-right font-medium text-[#243B5A] hover:underline cursor-pointer"
                        >
                          موضوع: {topic.title}
                        </button>
                      ) : (
                        <span className="block text-[#788290]">مستقل (سطح پروژه)</span>
                      )}
                      {(doc.linkedProjectIds?.length ?? 0) > 0 && (
                        <div className="text-[10px] text-[#5B6573]">
                          پروژه: {doc.linkedProjectIds!.map((id) => projectById.get(id)?.title || id).join('، ')}
                        </div>
                      )}
                      {(doc.linkedDocumentIds?.length ?? 0) > 0 && (
                        <div className="text-[10px] text-[#5B6573]">
                          نامه: {doc.linkedDocumentIds!.map((id) => docById.get(id)?.documentNumber || docById.get(id)?.subject || id).join('، ')}
                        </div>
                      )}
                      {(doc.linkedStatementIds?.length ?? 0) > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {doc.linkedStatementIds!.map((sid) => {
                            const st = stmtById.get(sid);
                            const label = st ? `ص‌وض ${toPersianDigits(st.statementNumber || '—')}` : sid;
                            return onOpenStatement ? (
                              <button
                                key={sid}
                                type="button"
                                onClick={() => onOpenStatement(sid)}
                                className="rounded bg-[#EEF4FA] px-1.5 py-0.25 text-[10px] font-medium text-[#1D4E89] hover:underline cursor-pointer"
                              >
                                {label}
                              </button>
                            ) : (
                              <span key={sid} className="text-[10px] text-[#1D4E89]">{label}</span>
                            );
                          })}
                        </div>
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
                      {readOnlyArchive ? (
                        <span className="text-[10.5px] font-medium text-[#5B6573]">
                          بایگانی فقط‌خواندنی
                        </span>
                      ) : doc.source === 'canonical' ? (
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
      {!readOnlyArchive && voidTarget &&
        createPortal(
          <div
            className="fixed inset-0 z-[85] flex items-center justify-center bg-[#1D3250]/40 p-4"
            dir="rtl"
            onClick={() => setVoidTarget(null)}
          >
            <div
              className="w-full max-w-md rounded-xl border border-[#E2DDD0] bg-white p-4 shadow-2xl space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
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
          </div>,
          document.body
        )}

      {/* Delete Confirm Dialog */}
      {!readOnlyArchive && deleteTarget && (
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
