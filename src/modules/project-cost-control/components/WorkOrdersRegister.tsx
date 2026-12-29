import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Edit2,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  History,
  Paperclip,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AttachmentRecord,
  DocumentItem,
  LetterheadConfig,
  PaymentRecord,
  ProgressStatement,
  Project,
} from '../../../types';
import { exportToPdfFile, exportToWordDocx, exportToExcelXlsx } from '../../../utils/exportEngine';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  formatTomanNumericFromRial,
  generateId,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from '../../../utils/format';
import { indexableDateText, matchesPersianSearch } from '../../../utils/searchEngine';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { CleanNumericInput, MoneyInput } from '../../../components/common/FormattedNumberInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import { isConfirmCancelledError, runWithConfirmBypass } from '../../../utils/globalConfirm';
import {
  calculateWorkOrderRowTotal,
  computeReviewDossierExpenseDocsTotal,
  computeWorkOrderAllocationForTopic,
  computeWorkOrderApprovedProgress,
  computeWorkOrderExecutionSummary,
  DEFAULT_FREE_FIELD_1_LABEL,
  DEFAULT_FREE_FIELD_2_LABEL,
  formatNumberFaSigned,
  formatPercentFa,
  formatRialFaSigned,
  getEffectiveUnit,
  getEffectiveWorkOrderDocumentIds,
  getEffectiveWorkOrderItemIds,
  getEffectiveWorkOrderStageIds,
  getEffectiveWorkOrderStatus,
  normalizeLetterKey,
  validateTopicAllocations,
} from '../calculations';
import { computeProjectExpenseTotals } from '../expenseLedger';
import { syncExecutionReportsToReviewDossier } from '../integratedWorkflow';
import {
  COMMON_MEASUREMENT_UNITS,
  CostControlHistoryEntry,
  CostControlItem,
  CostControlWorkOrder,
  ProjectCostControlLedger,
  WORK_ORDER_STATUSES,
  WorkOrderStatus,
  WorkOrderTopicAllocation,
} from '../types';
import { WorkOrderExecutionReportsPanel } from './WorkOrderExecutionReportsPanel';
import { WorkOrderReviewQuickPanel } from './WorkOrderReviewQuickPanel';

interface WorkOrdersRegisterProps {
  project: Project;
  ledger: ProjectCostControlLedger;
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  projectStatements: ProgressStatement[];
  projectPayments: PaymentRecord[];
  letterhead: LetterheadConfig;
  globalSearchQuery?: string;
  initialSelectedWorkOrderId?: string | null;
  initialCreateForTopicId?: string | null;
  onClearInitialTarget?: () => void;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void>;
  onOpenTopicsRegister?: () => void;
  onOpenTopicDetail?: (topicId: string) => void;
  onOpenReviewDossier?: (dossierId: string) => void;
  onCreateReviewDossierForWorkOrder?: (workOrderId: string) => void;
  onOpenStatementsRegister?: () => void;
  onUploadAttachment?: (file: File) => Promise<AttachmentRecord | null>;
  onPreviewAttachment?: (att: AttachmentRecord) => void;
  onDirtyChange?: (dirty: boolean) => void;
  saveHandlerRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
  /** Opens the exact existing Work Order creation form immediately (used by Financial Dossier modal) */
  openCreateImmediately?: boolean;
  onDirectClose?: () => void;
  onDirectSaved?: (workOrderId: string) => void;
}

type ViewMode = 'list' | 'form' | 'detail';
type WoDetailView = 'overview' | 'exec-reports' | 'review-dossiers';

function parseSignedNum(raw: string): number | null {
  const normalized = String(raw ?? '')
    .trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[,٬\s]/g, '')
    .replace(/[−–—]/g, '-');
  if (!normalized || normalized === '-') return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function appendHistory(
  prev: CostControlHistoryEntry[] | undefined,
  action: string,
  summary: string
): CostControlHistoryEntry[] {
  return [
    {
      id: generateId('wo_hist'),
      timestamp: new Date().toISOString(),
      action,
      summary,
    },
    ...(prev ?? []),
  ].slice(0, 40);
}

function statusBadgeClass(status: WorkOrderStatus): string {
  switch (status) {
    case 'خاتمه‌یافته':
      return 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]';
    case 'در حال اجرا':
      return 'border-[#CAD6E6] bg-[#EEF3F9] text-[#1D3250]';
    case 'باز':
      return 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]';
    case 'موقت':
      return 'border-[#D7D2C6] bg-[#F2EEE6] text-[#526071]';
    case 'لغوشده':
      return 'border-[#DFB8B8] bg-[#FBF1F1] text-[#9E3B3B]';
    default:
      return 'border-[#E2DDD2] bg-[#FAF8F3] text-[#5B6573]';
  }
}

// Stable catalog stage excluded from new work-order linking (historical links remain read-only).
const EXCLUDED_WORK_ORDER_STAGE_KEY = 'payment';
const EXCLUDED_WORK_ORDER_STAGE_ID = 'stg_payment';

function isExcludedPaymentStage(stage: Project['stages'][number]): boolean {
  return stage.key === EXCLUDED_WORK_ORDER_STAGE_KEY || stage.id === EXCLUDED_WORK_ORDER_STAGE_ID;
}

export const WorkOrdersRegister: React.FC<WorkOrdersRegisterProps> = ({
  project,
  ledger,
  projectDocs,
  projectAttachments,
  projectStatements,
  projectPayments,
  letterhead,
  globalSearchQuery = '',
  initialSelectedWorkOrderId,
  initialCreateForTopicId,
  onClearInitialTarget,
  onSaveLedger,
  onOpenTopicsRegister,
  onOpenTopicDetail,
  onOpenReviewDossier,
  onCreateReviewDossierForWorkOrder,
  onOpenStatementsRegister,
  onUploadAttachment,
  onPreviewAttachment,
  onDirtyChange,
  saveHandlerRef,
  openCreateImmediately = false,
  onDirectClose,
  onDirectSaved,
}) => {
  const [mode, setMode] = useState<ViewMode>('list');
  const [detailView, setDetailView] = useState<WoDetailView>('overview');
  const [execReportAutoOpenKey, setExecReportAutoOpenKey] = useState(0);
  const [execReportDirty, setExecReportDirty] = useState(false);
  const execSaveHandlerRef = useRef<(() => Promise<boolean>) | null>(null);
  const [pendingBackAction, setPendingBackAction] = useState<(() => void) | null>(null);
  const [activeWoId, setActiveWoId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | WorkOrderStatus>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [deleteTarget, setDeleteTarget] = useState<CostControlWorkOrder | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const formSnapshotRef = useRef<string>('');

  // Form fields
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fInternalNumber, setFInternalNumber] = useState('');
  const [fLetterNumber, setFLetterNumber] = useState('');
  const [fOrderDate, setFOrderDate] = useState(todayIsoDate());
  const [fTitle, setFTitle] = useState('');
  const [fDescription, setFDescription] = useState('');
  const [fLinkedItemIds, setFLinkedItemIds] = useState<string[]>([]);
  const [fAllocationMode, setFAllocationMode] = useState<'equal' | 'custom'>('equal');
  const [fAllocPercents, setFAllocPercents] = useState<Record<string, string>>({});
  const [fLinkedStageIds, setFLinkedStageIds] = useState<string[]>([]);
  const [fLinkedAmendmentId, setFLinkedAmendmentId] = useState('');
  const [fUnit, setFUnit] = useState('عدد');
  const [fQty, setFQty] = useState('');
  const [fUnitCost, setFUnitCost] = useState('');
  const [fResponsible, setFResponsible] = useState('');
  const [fExecutor, setFExecutor] = useState('');
  const [fStartDate, setFStartDate] = useState('');
  const [fEndDate, setFEndDate] = useState('');
  const [fStatus, setFStatus] = useState<WorkOrderStatus>('باز');
  const [fNotes, setFNotes] = useState('');
  const [fLinkedDocIds, setFLinkedDocIds] = useState<string[]>([]);
  const [fLinkedAttIds, setFLinkedAttIds] = useState<string[]>([]);

  // Inline quick topic creator inside the Work Order form (never loses form state!)
  const [quickTopicOpen, setQuickTopicOpen] = useState(false);
  const [qtTitle, setQtTitle] = useState('');
  const [qtUnit, setQtUnit] = useState('عدد');
  const [qtBudget, setQtBudget] = useState('');

  const itemById = useMemo(() => new Map(ledger.items.map((i) => [i.id, i])), [ledger.items]);
  const validItemIds = useMemo(() => new Set(ledger.items.map((i) => i.id)), [ledger.items]);
  const stageById = useMemo(() => new Map(project.stages.map((s) => [s.id, s])), [project.stages]);
  const docById = useMemo(() => new Map(projectDocs.map((d) => [d.id, d])), [projectDocs]);
  const attById = useMemo(() => new Map(projectAttachments.map((a) => [a.id, a])), [projectAttachments]);
  const amendments = project.contractAmendments ?? [];

  const duplicateLetterKeys = useMemo(() => {
    const counts = new Map<string, number>();
    for (const wo of ledger.workOrders) {
      const k = normalizeLetterKey(wo.letterNumber);
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return new Set(
      Array.from(counts.entries())
        .filter(([, c]) => c > 1)
        .map(([k]) => k)
    );
  }, [ledger.workOrders]);

  const sortedWorkOrders = useMemo(
    () =>
      ledger.workOrders.slice().sort((a, b) => {
        const d = (b.orderDate || '').localeCompare(a.orderDate || '');
        if (d !== 0) return d;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      }),
    [ledger.workOrders]
  );

  // KPIs strictly computed by unique workOrder ID (zero double-counting!)
  const stats = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let closed = 0;
    let canceled = 0;
    let totalActiveAmount = 0;
    const unitSet = new Set<string>();
    let totalActiveQty = 0;

    for (const wo of sortedWorkOrders) {
      const st = getEffectiveWorkOrderStatus(wo);
      if (st === 'باز' || st === 'پیش‌نویس') open++;
      else if (st === 'در حال اجرا' || st === 'موقت') inProgress++;
      else if (st === 'خاتمه‌یافته') closed++;
      else if (st === 'لغوشده') canceled++;

      if (st !== 'لغوشده') {
        totalActiveAmount += calculateWorkOrderRowTotal(wo.quantity, wo.unitCost);
        totalActiveQty += Number(wo.quantity || 0);
        const primaryItem = itemById.get(getEffectiveWorkOrderItemIds(wo)[0] ?? '');
        const u = (wo.unit || (primaryItem ? getEffectiveUnit(primaryItem) : 'عدد')).trim();
        unitSet.add(u || 'عدد');
      }
    }

    return {
      total: sortedWorkOrders.length,
      open,
      inProgress,
      closed,
      canceled,
      totalActiveAmount,
      canSumQty: unitSet.size === 1,
      singleUnit: unitSet.size === 1 ? Array.from(unitSet)[0] : '',
      totalActiveQty,
    };
  }, [sortedWorkOrders, itemById]);

  const effectiveQuery = (search || globalSearchQuery).trim();
  const visibleWorkOrders = useMemo(() => {
    return sortedWorkOrders.filter((wo) => {
      const st = getEffectiveWorkOrderStatus(wo);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      const linkedItems = getEffectiveWorkOrderItemIds(wo);
      if (topicFilter === '__standalone__' && linkedItems.length > 0) return false;
      if (topicFilter !== 'all' && topicFilter !== '__standalone__' && !linkedItems.includes(topicFilter)) {
        return false;
      }
      if (!effectiveQuery) return true;
      const topicTitles = linkedItems.map((id) => itemById.get(id)?.title ?? '').join(' ');
      return matchesPersianSearch(effectiveQuery, [
        wo.internalNumber,
        wo.letterNumber,
        wo.title,
        wo.operationDescription,
        wo.occasion,
        wo.responsibleName,
        wo.executorName,
        wo.notes,
        topicTitles,
        indexableDateText(wo.orderDate),
        formatJalaliDate(wo.orderDate),
      ]);
    });
  }, [sortedWorkOrders, statusFilter, topicFilter, effectiveQuery, itemById]);

  const activeWo = useMemo(
    () => (activeWoId ? ledger.workOrders.find((w) => w.id === activeWoId) ?? null : null),
    [activeWoId, ledger.workOrders]
  );

  const openNewForm = () => {
    const nextSeq = ledger.workOrders.length + 1;
    setEditingId(null);
    setFInternalNumber(`WO-${project.code}-${toPersianDigits(String(nextSeq).padStart(3, '0'))}`);
    setFLetterNumber('');
    setFOrderDate(todayIsoDate());
    setFTitle('');
    setFDescription('');
    setFLinkedItemIds([]);
    setFAllocationMode('equal');
    setFAllocPercents({});
    setFLinkedStageIds([]);
    setFLinkedAmendmentId('');
    setFUnit('عدد');
    setFQty('');
    setFUnitCost('');
    setFResponsible('');
    setFExecutor('');
    setFStartDate('');
    setFEndDate('');
    setFStatus('باز');
    setFNotes('');
    setFLinkedDocIds([]);
    setFLinkedAttIds([]);
    setQuickTopicOpen(false);
    setDetailView('overview');
    formSnapshotRef.current = JSON.stringify({
      internalNumber: `WO-${project.code}-${toPersianDigits(String(nextSeq).padStart(3, '0'))}`,
      letterNumber: '',
      orderDate: todayIsoDate(),
      title: '',
      description: '',
      linkedItemIds: [],
      allocationMode: 'equal',
      allocPercents: {},
      linkedStageIds: [],
      linkedAmendmentId: '',
      unit: 'عدد',
      qty: '',
      unitCost: '',
      responsible: '',
      executor: '',
      startDate: '',
      endDate: '',
      status: 'باز',
      notes: '',
      linkedDocIds: [],
      linkedAttIds: [],
    });
    setMode('form');
    setFeedback(null);
  };

  useEffect(() => {
    if (initialSelectedWorkOrderId) {
      if (ledger.workOrders.some((w) => w.id === initialSelectedWorkOrderId)) {
        setActiveWoId(initialSelectedWorkOrderId);
        setDetailView('overview');
        setMode('detail');
      }
      onClearInitialTarget?.();
      return;
    }
    if (initialCreateForTopicId) {
      openNewForm();
      setFLinkedItemIds([initialCreateForTopicId]);
      const topic = itemById.get(initialCreateForTopicId);
      if (topic) {
        setFUnit(getEffectiveUnit(topic));
      }
      onClearInitialTarget?.();
    }
    if (openCreateImmediately) {
      openNewForm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSelectedWorkOrderId, initialCreateForTopicId, openCreateImmediately]);

  const openEditForm = (wo: CostControlWorkOrder) => {
    const items = getEffectiveWorkOrderItemIds(wo);
    const stages = getEffectiveWorkOrderStageIds(wo);
    const docs = getEffectiveWorkOrderDocumentIds(wo);
    const hasCustomAlloc = Array.isArray(wo.topicAllocations) && wo.topicAllocations.length > 0;
    const allocDraft: Record<string, string> = {};
    for (const a of wo.topicAllocations ?? []) {
      allocDraft[a.itemId] = String(a.percent ?? '');
    }
    setEditingId(wo.id);
    setFInternalNumber(wo.internalNumber || '');
    setFLetterNumber(wo.letterNumber || '');
    setFOrderDate(wo.orderDate || todayIsoDate());
    setFTitle(wo.title || wo.occasion || '');
    setFDescription(wo.operationDescription || wo.occasion || '');
    setFLinkedItemIds(items);
    setFAllocationMode(hasCustomAlloc ? 'custom' : 'equal');
    setFAllocPercents(allocDraft);
    setFLinkedStageIds(stages);
    setFLinkedAmendmentId(wo.linkedAmendmentId || '');
    const primaryItem = itemById.get(items[0] ?? '');
    setFUnit(wo.unit || (primaryItem ? getEffectiveUnit(primaryItem) : 'عدد'));
    setFQty(String(wo.quantity ?? ''));
    setFUnitCost(String(wo.unitCost ?? ''));
    setFResponsible(wo.responsibleName || '');
    setFExecutor(wo.executorName || '');
    setFStartDate(wo.expectedStartDate || '');
    setFEndDate(wo.expectedEndDate || '');
    setFStatus(getEffectiveWorkOrderStatus(wo));
    setFNotes(wo.notes || '');
    setFLinkedDocIds(docs);
    setFLinkedAttIds(wo.linkedAttachmentIds ?? []);
    setQuickTopicOpen(false);
    formSnapshotRef.current = JSON.stringify({
      internalNumber: wo.internalNumber || '',
      letterNumber: wo.letterNumber || '',
      orderDate: wo.orderDate || todayIsoDate(),
      title: wo.title || wo.occasion || '',
      description: wo.operationDescription || wo.occasion || '',
      linkedItemIds: items,
      allocationMode: hasCustomAlloc ? 'custom' : 'equal',
      allocPercents: allocDraft,
      linkedStageIds: stages,
      linkedAmendmentId: wo.linkedAmendmentId || '',
      unit: wo.unit || (primaryItem ? getEffectiveUnit(primaryItem) : 'عدد'),
      qty: String(wo.quantity ?? ''),
      unitCost: String(wo.unitCost ?? ''),
      responsible: wo.responsibleName || '',
      executor: wo.executorName || '',
      startDate: wo.expectedStartDate || '',
      endDate: wo.expectedEndDate || '',
      status: getEffectiveWorkOrderStatus(wo),
      notes: wo.notes || '',
      linkedDocIds: docs,
      linkedAttIds: wo.linkedAttachmentIds ?? [],
    });
    setMode('form');
    setFeedback(null);
  };

  const currentFormSnapshot = useMemo(
    () =>
      JSON.stringify({
        internalNumber: fInternalNumber,
        letterNumber: fLetterNumber,
        orderDate: fOrderDate,
        title: fTitle,
        description: fDescription,
        linkedItemIds: fLinkedItemIds,
        allocationMode: fAllocationMode,
        allocPercents: fAllocPercents,
        linkedStageIds: fLinkedStageIds,
        linkedAmendmentId: fLinkedAmendmentId,
        unit: fUnit,
        qty: fQty,
        unitCost: fUnitCost,
        responsible: fResponsible,
        executor: fExecutor,
        startDate: fStartDate,
        endDate: fEndDate,
        status: fStatus,
        notes: fNotes,
        linkedDocIds: fLinkedDocIds,
        linkedAttIds: fLinkedAttIds,
      }),
    [
      fInternalNumber,
      fLetterNumber,
      fOrderDate,
      fTitle,
      fDescription,
      fLinkedItemIds,
      fAllocationMode,
      fAllocPercents,
      fLinkedStageIds,
      fLinkedAmendmentId,
      fUnit,
      fQty,
      fUnitCost,
      fResponsible,
      fExecutor,
      fStartDate,
      fEndDate,
      fStatus,
      fNotes,
      fLinkedDocIds,
      fLinkedAttIds,
    ]
  );

  const isFormDirty =
    mode === 'form' && Boolean(formSnapshotRef.current) && currentFormSnapshot !== formSnapshotRef.current;

  useEffect(() => {
    onDirtyChange?.(isFormDirty || execReportDirty);
  }, [isFormDirty, execReportDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requestGuardedAction = (dirty: boolean, action: () => void) => {
    if (dirty) {
      setPendingBackAction(() => action);
      return;
    }
    action();
  };

  const toggleId = (arr: string[], id: string) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  const handleQuickCreateTopic = async () => {
    const title = qtTitle.trim();
    if (!title) {
      setFeedback({ tone: 'error', text: 'وارد کردن عنوان موضوع جدید الزامی است.' });
      return;
    }
    const now = new Date().toISOString();
    const newTopic: CostControlItem = {
      id: generateId('cc_item'),
      projectId: project.id,
      title,
      analysisNote: '',
      initialQuantity: null,
      initialTotalCost: parseSignedNum(qtBudget),
      managementNote: '',
      freeField1Label: DEFAULT_FREE_FIELD_1_LABEL,
      freeField2Label: DEFAULT_FREE_FIELD_2_LABEL,
      archived: false,
      order: ledger.items.length,
      trackingMode: 'quantity',
      unit: qtUnit.trim() || 'عدد',
      executionProgress: 0,
      status: 'در حال انجام',
      createdAt: now,
      updatedAt: now,
    };
    try {
      await onSaveLedger({ ...ledger, items: [...ledger.items, newTopic] });
    } catch (err) {
      if (isConfirmCancelledError(err)) return;
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در ثبت موضوع جدید.',
      });
      return;
    }
    setFLinkedItemIds((prev) => [...prev, newTopic.id]);
    if (!fUnit.trim() || fUnit === 'عدد') setFUnit(newTopic.unit || 'عدد');
    setQtTitle('');
    setQtBudget('');
    setQuickTopicOpen(false);
    setFeedback({
      tone: 'success',
      text: `موضوع «${title}» ایجاد شد و به این دستورکار متصل گردید.`,
    });
  };

  const previewQty = parseSignedNum(fQty);
  const previewUnitCost = parseSignedNum(fUnitCost);
  const previewTotal =
    previewQty !== null && previewUnitCost !== null
      ? calculateWorkOrderRowTotal(previewQty, previewUnitCost)
      : null;

  const executeSave = async (): Promise<boolean> => {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    try {
      const qty = parseSignedNum(fQty);
      const unitCost = parseSignedNum(fUnitCost);
      if (qty === null || unitCost === null) {
        setFeedback({ tone: 'error', text: 'وارد کردن مقدار و بهای واحد عددی معتبر الزامی است.' });
        return false;
      }

    let topicAllocations: WorkOrderTopicAllocation[] | undefined;
    if (fLinkedItemIds.length > 1 && fAllocationMode === 'custom') {
      const allocs = fLinkedItemIds.map((tid) => ({
        itemId: tid,
        percent: Math.max(0, parseSignedNum(fAllocPercents[tid] ?? '') ?? 0),
      }));
      const totalCalc = calculateWorkOrderRowTotal(qty, unitCost);
      const check = validateTopicAllocations(totalCalc, allocs);
      if (!check.valid) {
        setFeedback({ tone: 'error', text: check.error || 'خطا در تخصیص سهم موضوعات.' });
        return false;
      }
      if (Math.abs(check.totalPercent - 100) > 0.01) {
        setFeedback({
          tone: 'error',
          text: `مجموع درصد تخصیص بین موضوعات نباید از ۱۰۰٪ بیشتر باشد و باید جمعاً ۱۰۰٪ گردد (فعلی: ${toPersianDigits(check.totalPercent)}٪).`,
        });
        return false;
      }
      topicAllocations = allocs;
    }

    const now = new Date().toISOString();
    const primaryItemId = fLinkedItemIds[0] ?? '';
    const primaryStageId = fLinkedStageIds[0] || undefined;
    const primaryDocId = fLinkedDocIds[0] || undefined;
    const titleFinal = fTitle.trim() || fDescription.trim() || fLetterNumber.trim() || fInternalNumber.trim() || 'دستورکار';

    let savedId = editingId || generateId('cc_wo');
    let nextWorkOrders: CostControlWorkOrder[];

    if (editingId) {
      nextWorkOrders = ledger.workOrders.map((wo) =>
        wo.id === editingId
          ? {
              ...wo,
              itemId: primaryItemId,
              internalNumber: fInternalNumber.trim() || undefined,
              letterNumber: fLetterNumber.trim(),
              orderDate: fOrderDate || todayIsoDate(),
              title: titleFinal,
              operationDescription: fDescription.trim() || undefined,
              occasion: fDescription.trim() || titleFinal,
              linkedItemIds: fLinkedItemIds,
              topicAllocations,
              linkedStageId: primaryStageId,
              linkedStageIds: fLinkedStageIds,
              linkedAmendmentId: fLinkedAmendmentId || undefined,
              linkedDocumentId: primaryDocId,
              linkedDocumentIds: fLinkedDocIds,
              linkedAttachmentIds: fLinkedAttIds,
              unit: fUnit.trim() || 'عدد',
              quantity: qty,
              unitCost,
              responsibleName: fResponsible.trim() || undefined,
              executorName: fExecutor.trim() || undefined,
              expectedStartDate: fStartDate || undefined,
              expectedEndDate: fEndDate || undefined,
              status: fStatus,
              notes: fNotes.trim() || undefined,
              changeHistory: appendHistory(
                wo.changeHistory,
                'ویرایش دستورکار',
                `وضعیت: ${fStatus} · مبلغ محاسباتی: ${formatRialFaSigned(calculateWorkOrderRowTotal(qty, unitCost))}`
              ),
              updatedAt: now,
            }
          : wo
      );
    } else {
      const created: CostControlWorkOrder = {
        id: savedId,
        projectId: project.id,
        itemId: primaryItemId,
        internalNumber: fInternalNumber.trim() || undefined,
        letterNumber: fLetterNumber.trim(),
        orderDate: fOrderDate || todayIsoDate(),
        title: titleFinal,
        operationDescription: fDescription.trim() || undefined,
        occasion: fDescription.trim() || titleFinal,
        freeField1: '',
        freeField2: '',
        linkedItemIds: fLinkedItemIds,
        topicAllocations,
        linkedStageId: primaryStageId,
        linkedStageIds: fLinkedStageIds,
        linkedAmendmentId: fLinkedAmendmentId || undefined,
        linkedDocumentId: primaryDocId,
        linkedDocumentIds: fLinkedDocIds,
        linkedAttachmentIds: fLinkedAttIds,
        unit: fUnit.trim() || 'عدد',
        quantity: qty,
        unitCost,
        responsibleName: fResponsible.trim() || undefined,
        executorName: fExecutor.trim() || undefined,
        expectedStartDate: fStartDate || undefined,
        expectedEndDate: fEndDate || undefined,
        status: fStatus,
        notes: fNotes.trim() || undefined,
        changeHistory: appendHistory(
          [],
          'ثبت دستورکار',
          `ثبت دستورکار «${titleFinal}» (${fLinkedItemIds.length > 0 ? `${toPersianDigits(fLinkedItemIds.length)} موضوع` : 'مستقل بدون موضوع'})`
        ),
        createdAt: now,
        updatedAt: now,
      };
      nextWorkOrders = [...ledger.workOrders, created];
    }

    let nextLedger: ProjectCostControlLedger = { ...ledger, workOrders: nextWorkOrders };
    const editedWo = nextWorkOrders.find((w) => w.id === savedId);
    if (
      editingId &&
      editedWo &&
      (ledger.executionReports ?? []).some((r) => r.workOrderId === editingId)
    ) {
      nextLedger = syncExecutionReportsToReviewDossier({
        ledger: nextLedger,
        workOrder: editedWo,
        projectTitle: project.title,
        nowIso: now,
      });
    }

    try {
      await onSaveLedger(nextLedger);
    } catch (err) {
      if (isConfirmCancelledError(err)) {
        return false;
      }
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی دستورکار.',
      });
      return false;
    }
    formSnapshotRef.current = '';
    if (onDirectSaved) {
      onDirectSaved(savedId);
      return true;
    }
    setActiveWoId(savedId);
    setDetailView('overview');
    setMode('detail');
      setFeedback({
        tone: 'success',
        text: editingId
          ? 'تغییرات دستورکار با موفقیت ذخیره شد.'
          : 'دستورکار جدید با موفقیت ثبت شد و در محاسبات مالی و گزارش‌ها منظور گردید.',
      });
      return true;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSave();
  };

  useEffect(() => {
    if (!saveHandlerRef) return;
    if (mode === 'form' && isFormDirty) {
      saveHandlerRef.current = executeSave;
    } else if (mode === 'detail' && detailView === 'exec-reports' && execReportDirty) {
      saveHandlerRef.current = () =>
        execSaveHandlerRef.current ? execSaveHandlerRef.current() : Promise.resolve(false);
    } else {
      saveHandlerRef.current = null;
    }
    return () => {
      if (saveHandlerRef) saveHandlerRef.current = null;
    };
  });

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const nextWos = ledger.workOrders.filter((w) => w.id !== deleteTarget.id);
    await runWithConfirmBypass(() => onSaveLedger({ ...ledger, workOrders: nextWos }));
    setDeleteTarget(null);
    if (activeWoId === deleteTarget.id) {
      setActiveWoId(null);
      setMode('list');
    }
    setFeedback({ tone: 'success', text: 'دستورکار با تأیید شما حذف شد.' });
  };

  const handleExportSingleWo = async (wo: CostControlWorkOrder, fmt: 'pdf' | 'docx' | 'xlsx') => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const total = calculateWorkOrderRowTotal(wo.quantity, wo.unitCost);
      const linkedTopics = getEffectiveWorkOrderItemIds(wo)
        .map((id) => itemById.get(id)?.title)
        .filter(Boolean)
        .join('، ');
      const linkedStages = getEffectiveWorkOrderStageIds(wo)
        .map((id) => stageById.get(id)?.title)
        .filter(Boolean)
        .join('، ');
      const execSum = computeWorkOrderExecutionSummary(wo, ledger.executionReports ?? []);
      const approvedProgress = computeWorkOrderApprovedProgress(wo, ledger.executionReports ?? []);
      const payload = {
        title: `برگه جزئیات دستورکار — ${wo.title || wo.internalNumber || wo.letterNumber || 'دستورکار'}`,
        subtitle: `پروژه: ${project.code} — ${project.title}`,
        documentNumber: wo.internalNumber || wo.letterNumber || `WO-${project.code}`,
        date: wo.orderDate || todayIsoDate(),
        letterhead,
        summaryRows: [
          { label: 'شماره داخلی دستورکار', value: wo.internalNumber || '—' },
          { label: 'شماره نامه رسمی', value: wo.letterNumber || '—' },
          { label: 'تاریخ دستورکار', value: formatJalaliDate(wo.orderDate) },
          { label: 'وضعیت / پیشرفت محاسباتی تأییدشده فنی', value: `${getEffectiveWorkOrderStatus(wo)} · ${approvedProgress.statusLabel}` },
          { label: 'موضوعات مرتبط', value: linkedTopics || 'ثبت مستقل (بدون موضوع)' },
          { label: 'مراحل مرتبط', value: linkedStages || '—' },
          { label: 'مسئول / مجری', value: [wo.responsibleName, wo.executorName].filter(Boolean).join(' / ') || '—' },
          { label: 'مقدار و واحد', value: `${formatNumberFaSigned(wo.quantity, 2)} ${wo.unit || 'عدد'}` },
          { label: 'بهای واحد', value: formatRialFaSigned(wo.unitCost) },
          { label: 'مبلغ کل اولیه دستورکار', value: formatRialFaSigned(total) },
          { label: 'تعداد گزارش‌های اجرا', value: `${toPersianDigits(execSum.totalReportsCount)} (تأیید فنی: ${toPersianDigits(execSum.approvedCount)} · در انتظار: ${toPersianDigits(execSum.pendingCount)})` },
          { label: 'کارکرد ثبت‌شده (شامل در انتظار بررسی)', value: formatRialFaSigned(execSum.totalRecordedAmount) },
          { label: 'کارکرد تأییدشده فنی', value: formatRialFaSigned(execSum.approvedAmount) },
          { label: 'مانده مقدار نسبت به تأیید فنی', value: `${formatNumberFaSigned(approvedProgress.remainingQuantity, 2)} ${wo.unit || 'عدد'}` },
          { label: 'مانده مبلغ نسبت به تأیید فنی', value: formatRialFaSigned(execSum.remainingAmountVsApproved) },
        ],
        headers: ['شرح عملیات', 'توضیحات'],
        rows: [[wo.operationDescription || wo.occasion || '—', wo.notes || '—']],
      };
      const baseName = `دستورکار-${wo.internalNumber || project.code}-${todayJalaliFileStamp()}`;
      if (fmt === 'docx') await exportToWordDocx(payload, baseName);
      else if (fmt === 'xlsx') await exportToExcelXlsx(payload, baseName);
      else await exportToPdfFile(payload, baseName);
      setFeedback({ tone: 'success', text: `خروجی ${fmt.toUpperCase()} دستورکار با موفقیت تولید شد.` });
    } finally {
      setExportBusy(false);
    }
  };

  // ==================== VIEW: DETAIL PAGE ====================
  if (mode === 'detail' && activeWo) {
    const total = calculateWorkOrderRowTotal(activeWo.quantity, activeWo.unitCost);
    const linkedItemIds = getEffectiveWorkOrderItemIds(activeWo).filter((id) => validItemIds.has(id));
    const linkedStageIds = getEffectiveWorkOrderStageIds(activeWo);
    const linkedDocIds = getEffectiveWorkOrderDocumentIds(activeWo);
    const linkedAtts = (activeWo.linkedAttachmentIds ?? [])
      .map((id) => attById.get(id))
      .filter(Boolean) as AttachmentRecord[];
    const linkedAmendment = amendments.find((a) => a.id === activeWo.linkedAmendmentId);
    const status = getEffectiveWorkOrderStatus(activeWo);
    const execSum = computeWorkOrderExecutionSummary(activeWo, ledger.executionReports ?? []);
    const approvedProg = computeWorkOrderApprovedProgress(activeWo, ledger.executionReports ?? []);
    const linkedDossiers = (ledger.reviewDossiers ?? []).filter((d) => d.workOrderId === activeWo.id);
    const woExpenseEntry = computeProjectExpenseTotals(ledger).byWorkOrder[activeWo.id] ?? {
      totalAmountRial: 0,
      docsCount: 0,
    };
    const expenseDocsAmount = woExpenseEntry.totalAmountRial;
    const linkedStmtIds = new Set<string>();
    for (const rep of execSum.reports) {
      if (rep.linkedStatementId) linkedStmtIds.add(rep.linkedStatementId);
    }
    for (const d of linkedDossiers) {
      for (const sid of d.linkedStatementIds ?? []) linkedStmtIds.add(sid);
    }
    const generatedStmts = (ledger.projectStatements ?? []).filter((s) => s.status !== 'لغوشده');
    const woDisplayTitle = activeWo.title || activeWo.internalNumber || activeWo.letterNumber || 'دستورکار';

    if (detailView === 'exec-reports') {
      return (
        <div className="space-y-4 text-right" dir="rtl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD2] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  requestGuardedAction(execReportDirty, () => {
                    setExecReportDirty(false);
                    setDetailView('overview');
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 py-1.5 text-xs font-medium text-[#1D3250] hover:bg-[#EFECE4] cursor-pointer"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                <span>بازگشت به پرونده دستورکار</span>
              </button>
              <span className="text-[11px] text-[#64707D]">
                دفتر دستورکارها ← {woDisplayTitle} ← <strong className="text-[#1D3250]">گزارش‌های انجام کار</strong>
              </span>
            </div>
            <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(status)}`}>
              {status}
            </span>
          </div>

          <WorkOrderExecutionReportsPanel
            project={project}
            workOrder={activeWo}
            ledger={ledger}
            projectStatements={projectStatements}
            projectAttachments={projectAttachments}
            onSaveLedger={onSaveLedger}
            onUploadAttachment={onUploadAttachment}
            onPreviewAttachment={onPreviewAttachment}
            autoOpenCreateKey={execReportAutoOpenKey}
            onDirtyChange={setExecReportDirty}
            saveHandlerRef={execSaveHandlerRef}
          />

          <ConfirmDialog
            open={Boolean(pendingBackAction)}
            title="تغییرات ذخیره‌نشده"
            message="تغییرات شما هنوز ثبت نشده‌اند. مایل هستید چه کاری انجام دهید؟"
            confirmLabel="خروج بدون ذخیره"
            cancelLabel="ادامه ویرایش"
            danger
            secondaryAction={
              execSaveHandlerRef.current
                ? {
                    label: 'ذخیره و خروج',
                    onClick: async () => {
                      const fn = pendingBackAction;
                      const ok = await execSaveHandlerRef.current?.();
                      setPendingBackAction(null);
                      if (ok) {
                        fn?.();
                      }
                    },
                  }
                : undefined
            }
            onCancel={() => setPendingBackAction(null)}
            onConfirm={() => {
              const fn = pendingBackAction;
              setPendingBackAction(null);
              fn?.();
            }}
          />
        </div>
      );
    }

    if (detailView === 'review-dossiers') {
      return (
        <div className="space-y-4 text-right" dir="rtl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD2] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDetailView('overview')}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 py-1.5 text-xs font-medium text-[#1D3250] hover:bg-[#EFECE4] cursor-pointer"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                <span>بازگشت به پرونده دستورکار</span>
              </button>
              <span className="text-[11px] text-[#64707D]">
                دفتر دستورکارها ← {woDisplayTitle} ← <strong className="text-[#1D3250]">سوابق و پرونده‌های رسیدگی</strong>
              </span>
            </div>
            <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(status)}`}>
              {status}
            </span>
          </div>

          {onOpenReviewDossier && onCreateReviewDossierForWorkOrder ? (
            <WorkOrderReviewQuickPanel
              workOrder={activeWo}
              ledger={ledger}
              onCreateNewForWorkOrder={onCreateReviewDossierForWorkOrder}
              onOpenDossier={onOpenReviewDossier}
            />
          ) : (
            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 text-xs text-[#64707D]">
              بخش پرونده‌های رسیدگی برای این نما در دسترس نیست.
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-4 text-right" dir="rtl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD2] pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDetailView('overview');
                setMode('list');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 py-1.5 text-xs font-medium text-[#1D3250] hover:bg-[#EFECE4] cursor-pointer"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>بازگشت به دفتر دستورکارها</span>
            </button>
            <span className="hidden text-[11px] text-[#64707D] sm:inline">
              دفتر دستورکارها ← <strong className="text-[#1D3250]">{woDisplayTitle}</strong>
            </span>
            <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(status)}`}>
              {status}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExportSingleWo(activeWo, 'xlsx')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-2.5 py-1.5 text-[11px] font-medium text-[#1E4D38] cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExportSingleWo(activeWo, 'docx')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-2.5 py-1.5 text-[11px] font-medium text-[#243B5A] cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Word</span>
            </button>
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExportSingleWo(activeWo, 'pdf')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-2.5 py-1.5 text-[11px] font-medium text-[#9E3B3B] cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => openEditForm(activeWo)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#354F73] cursor-pointer"
            >
              <Edit2 className="h-3.5 w-3.5" />
              <span>ویرایش</span>
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget(activeWo)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#DFB8B8] bg-white px-2.5 py-1.5 text-xs text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {feedback && (
          <div className="rounded-xl border border-[#A7C4B5] bg-[#EEF6F1] px-3.5 py-2 text-xs text-[#1E4D38]">
            {feedback.text}
          </div>
        )}

        <div className="rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B6573]">
            <span className="font-semibold text-[#1D3250]">
              شماره داخلی: {activeWo.internalNumber || '—'}
            </span>
            <span>·</span>
            <span>شماره نامه: {activeWo.letterNumber || '—'}</span>
            <span>·</span>
            <span>تاریخ: {formatJalaliDate(activeWo.orderDate)}</span>
          </div>
          <h3 className="text-base font-bold text-[#1D3250]">
            {activeWo.title || activeWo.occasion || 'دستورکار'}
          </h3>
          {(activeWo.operationDescription || activeWo.occasion) && (
            <p className="text-xs leading-6 text-[#263448]">
              {activeWo.operationDescription || activeWo.occasion}
            </p>
          )}
        </div>

        {/* Single Primary Action Entry Point */}
        <div className="rounded-xl border border-[#243B5A]/25 bg-[#F4F7FB] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-[#1D3250]">ثبت مرحله جدید انجام کار و هزینه</h4>
              <p className="text-[11px] text-[#526071]">
                با یک ثبت، مانده دستورکار، هزینه تجمعی پروژه و دفتر کل کارکرد و هزینه به‌صورت خودکار به‌روز می‌شوند (بدون نیاز به تشکیل دستی پرونده رسیدگی یا ورود مجدد).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setExecReportAutoOpenKey((k) => k + 1);
                setDetailView('exec-reports');
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#245740] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>ثبت کارکرد و هزینه جدید</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-[#DCE4EE] pt-2.5 text-[11px]">
            <button
              type="button"
              onClick={() => setDetailView('exec-reports')}
              className="rounded-lg border border-[#B6D1C2] bg-white px-3 py-1.5 font-semibold text-[#1E4D38] hover:bg-[#EEF6F1] cursor-pointer"
            >
              مشاهده سوابق کارکرد و هزینه ({toPersianDigits(execSum.totalReportsCount)})
            </button>
            <button
              type="button"
              onClick={() => setDetailView('review-dossiers')}
              className="rounded-lg border border-[#CAD6E6] bg-white px-3 py-1.5 font-semibold text-[#1D3250] hover:bg-[#EEF3F9] cursor-pointer"
            >
              سوابق رسیدگی و دفتر کل ({toPersianDigits(linkedDossiers.length)})
            </button>
            <button
              type="button"
              onClick={() => onOpenStatementsRegister?.()}
              className="rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 font-medium text-[#526071] hover:bg-[#FAF8F3] cursor-pointer"
            >
              مشاهده / تولید صورت‌وضعیت
            </button>
          </div>
        </div>

        {/* Separated Financial & Execution Summary Cards */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 tabular-nums">
          <div className="rounded-xl border border-[#CAD6E6] bg-[#EEF3F9] p-3">
            <div className="text-[10.5px] text-[#526071]">مبلغ اولیه دستورکار</div>
            <div className={`mt-1 text-sm font-bold ${total < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'}`}>
              {formatRialFaSigned(total)}
            </div>
            <div className="text-[10px] font-medium text-[#2D6A4F]">
              معادل: {formatTomanNumericFromRial(total)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#64707D]">
              نرخ واحد: {formatRialFaSigned(activeWo.unitCost)} ({formatTomanNumericFromRial(activeWo.unitCost)})
            </div>
          </div>
          <div className="rounded-xl border border-[#E2DDD2] bg-white p-3">
            <div className="text-[10.5px] text-[#5B6573]">مقدار اولیه</div>
            <div className="mt-1 text-sm font-bold text-[#1D3250]">
              {formatNumberFaSigned(activeWo.quantity, 2)} {activeWo.unit || 'عدد'}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
            <div className="text-[10.5px] text-[#5B6573]">گزارش‌های ثبت‌شده (کل فعال)</div>
            <div className="mt-1 text-sm font-bold text-[#1D3250]">
              {formatNumberFaSigned(approvedProg.recordedQuantity, 2)} {activeWo.unit || 'عدد'}
            </div>
            <div className="text-[10px] text-[#64707D]">
              {toPersianDigits(execSum.totalReportsCount)} گزارش · {formatRialFaSigned(execSum.totalRecordedAmount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] p-3">
            <div className="text-[10.5px] text-[#785616]">در انتظار بررسی فنی</div>
            <div className="mt-1 text-sm font-bold text-[#785616]">
              {formatNumberFaSigned(approvedProg.pendingQuantity + approvedProg.draftQuantity, 2)} {activeWo.unit || 'عدد'}
            </div>
            <div className="text-[10px] text-[#785616]">
              {toPersianDigits(execSum.pendingCount)} گزارش · {formatRialFaSigned(execSum.pendingAmount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#B6D1C2] bg-[#EEF6F1] p-3">
            <div className="text-[10.5px] text-[#1E4D38]">کارکرد تأییدشده فنی</div>
            <div className="mt-1 text-sm font-bold text-[#1E4D38]">
              {formatNumberFaSigned(approvedProg.approvedQuantity, 2)} {activeWo.unit || 'عدد'}
            </div>
            <div className="text-[10px] text-[#2D6A4F]">
              {toPersianDigits(execSum.approvedCount)} گزارش · {formatRialFaSigned(execSum.approvedAmount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2DDD2] bg-white p-3">
            <div className="text-[10.5px] text-[#5B6573]">مانده دستورکار (مقدار و مبلغ)</div>
            <div className={`mt-1 text-sm font-bold ${approvedProg.remainingQuantity < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'}`}>
              {formatNumberFaSigned(approvedProg.remainingQuantity, 2)} {activeWo.unit || 'عدد'}
            </div>
            <div
              className={`text-[10px] font-semibold tabular-nums ${
                total - execSum.approvedAmount < 0 ? 'text-[#9E3B3B]' : 'text-[#526071]'
              }`}
            >
              مانده ریالی: {formatRialFaSigned(total - execSum.approvedAmount)}
            </div>
            {approvedProg.overageQuantity > 0 && (
              <div className="text-[10px] font-semibold text-[#9E3B3B]">
                مازاد اجرا: {formatNumberFaSigned(approvedProg.overageQuantity, 2)} {activeWo.unit || 'عدد'}
              </div>
            )}
          </div>
          <div className="rounded-xl border border-[#CAD6E6] bg-white p-3 space-y-1.5">
            <div className="flex justify-between gap-1 text-[10.5px] text-[#5B6573]">
              <span>درصد پیشرفت تأییدشده</span>
              <span className="font-bold text-[#1D3250]">
                {approvedProg.isCalculable && approvedProg.percentCapped !== null
                  ? formatPercentFa(approvedProg.percentCapped, 1)
                  : 'غیرقابل محاسبه'}
              </span>
            </div>
            {approvedProg.isCalculable && approvedProg.percentCapped !== null ? (
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECE7DC]">
                <div
                  className={`h-full rounded-full ${approvedProg.overageQuantity > 0 ? 'bg-[#B45309]' : 'bg-[#2D6A4F]'}`}
                  style={{ width: `${approvedProg.percentCapped}%` }}
                />
              </div>
            ) : (
              <div className="text-[10px] text-[#785616]">{approvedProg.statusLabel}</div>
            )}
            <div className="text-[9.5px] text-[#64707D]">
              محاسبه خودکار از گزارش‌های «تأیید فنی»
              {typeof activeWo.executionProgress === 'number' &&
              activeWo.executionProgress > 0 &&
              approvedProg.approvedReportsCount === 0
                ? ` · مقدار دستی قدیمی (سابقه): ${formatPercentFa(activeWo.executionProgress, 0)}`
                : ''}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2DDD2] bg-white p-3">
            <div className="text-[10.5px] text-[#5B6573]">اسناد هزینه / پرونده‌های رسیدگی</div>
            <div className="mt-1 text-sm font-bold text-[#1D3250]">
              {expenseDocsAmount > 0 ? formatRialFaSigned(expenseDocsAmount) : 'ثبت‌نشده'}
            </div>
            <div className="text-[10px] text-[#64707D]">
              سوابق رسیدگی: {toPersianDigits(linkedDossiers.length)} پرونده · صورت‌وضعیت‌های پروژه: {toPersianDigits(generatedStmts.length)} فقره
            </div>
          </div>
        </div>

        {/* Details Grid */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-[#E2DDD2] bg-white p-4 space-y-3">
            <h4 className="text-xs font-bold text-[#1D3250]">موضوعات مرتبط و سهم تخصیص هزینه</h4>
            {linkedItemIds.length === 0 ? (
              <p className="text-xs text-[#788290]">
                این دستورکار به‌صورت مستقل (بدون اتصال به موضوع قبلی) ثبت شده است.
              </p>
            ) : (
              <div className="space-y-2">
                {linkedItemIds.map((tid) => {
                  const topic = itemById.get(tid);
                  const alloc = computeWorkOrderAllocationForTopic(activeWo, tid, validItemIds);
                  return (
                    <div key={tid} className="flex items-center justify-between rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] px-3 py-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenTopicDetail?.(tid)}
                        className="font-semibold text-[#243B5A] hover:underline cursor-pointer"
                      >
                        {topic?.title || tid}
                      </button>
                      <span className="tabular-nums text-[#526071]">
                        سهم: {formatPercentFa(alloc.sharePercent, 1)} ({formatRialFaSigned(alloc.allocatedCost)})
                      </span>
                    </div>
                  );
                })}
                {linkedItemIds.length > 1 && (
                  <p className="text-[10.5px] text-[#788290]">
                    مبلغ کل این دستورکار در گزارش‌های مالی پروژه فقط یک‌بار منظور می‌شود (بدون دوباره‌شماری).
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E2DDD2] bg-white p-4 space-y-2.5 text-xs">
            <h4 className="text-xs font-bold text-[#1D3250]">مشخصات اجرایی و زمانی</h4>
            <div className="grid grid-cols-2 gap-2">
              <div><span className="text-[#788290]">مسئول: </span>{activeWo.responsibleName || '—'}</div>
              <div><span className="text-[#788290]">مجری: </span>{activeWo.executorName || '—'}</div>
              <div><span className="text-[#788290]">شروع پیش‌بینی: </span>{activeWo.expectedStartDate ? formatJalaliDate(activeWo.expectedStartDate) : '—'}</div>
              <div><span className="text-[#788290]">پایان پیش‌بینی: </span>{activeWo.expectedEndDate ? formatJalaliDate(activeWo.expectedEndDate) : '—'}</div>
              <div className="col-span-2">
                <span className="text-[#788290]">قرارداد / الحاقیه مرتبط: </span>
                {linkedAmendment
                  ? `${linkedAmendment.amendmentNumber ? `${linkedAmendment.amendmentNumber} — ` : ''}${linkedAmendment.title}`
                  : '—'}
              </div>
            </div>
            {activeWo.notes && (
              <div className="border-t border-[#E8E5DE] pt-2 text-[#5B6573]">
                <span className="font-semibold text-[#1D3250]">توضیحات: </span>
                {activeWo.notes}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E2DDD2] bg-white p-4 space-y-2 text-xs">
            <h4 className="text-xs font-bold text-[#1D3250]">مراحل اجرایی مرتبط</h4>
            {linkedStageIds.length === 0 ? (
              <p className="text-[#788290]">مرحله‌ای متصل نشده است.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {linkedStageIds.map((sid) => {
                  const st = stageById.get(sid);
                  const isLegacyPayment = st ? isExcludedPaymentStage(st) : sid === EXCLUDED_WORK_ORDER_STAGE_ID;
                  return (
                    <span key={sid} className="rounded-md border border-[#CAD6E6] bg-[#F4F7FB] px-2.5 py-1 text-[11px] text-[#1D3250]">
                      {st?.title || sid}
                      {isLegacyPayment ? ' (سابقه قدیمی)' : ''}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E2DDD2] bg-white p-4 space-y-2 text-xs">
            <h4 className="text-xs font-bold text-[#1D3250]">مکاتبات، مستندات و پیوست‌ها</h4>
            {linkedDocIds.length === 0 && linkedAtts.length === 0 ? (
              <p className="text-[#788290]">مکاتبه یا پیوستی به این دستورکار متصل نشده است.</p>
            ) : (
              <div className="space-y-1.5">
                {linkedDocIds.map((did) => {
                  const d = docById.get(did);
                  return (
                    <div key={did} className="rounded-md border border-[#E8E5DE] bg-[#FAF8F3] px-2.5 py-1.5">
                      {d ? `${d.category} — ${d.documentNumber ? `${d.documentNumber} · ` : ''}${d.subject}` : did}
                    </div>
                  );
                })}
                {linkedAtts.map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => onPreviewAttachment?.(att)}
                    className="flex w-full items-center gap-1.5 rounded-md border border-[#CAD6E6] bg-[#F4F7FB] px-2.5 py-1.5 text-right text-[#1D3250] hover:bg-[#E5EBF2] cursor-pointer"
                  >
                    <Paperclip className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{att.fileName}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quick Entry Cards to Separated Operational Subviews (No Stacked Inline Panels) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setDetailView('exec-reports')}
            className="flex items-center justify-between gap-3 rounded-xl border border-[#B6D1C2] bg-[#FAFDFB] p-3.5 text-right transition-colors hover:bg-[#EEF6F1] cursor-pointer"
          >
            <div>
              <div className="text-xs font-bold text-[#1E4D38]">
                گزارش‌های انجام کار ({toPersianDigits(execSum.totalReportsCount)})
              </div>
              <div className="mt-0.5 text-[11px] text-[#526071]">
                تأیید فنی: {toPersianDigits(execSum.approvedCount)} · در انتظار: {toPersianDigits(execSum.pendingCount)}
              </div>
            </div>
            <span className="shrink-0 rounded-lg border border-[#B6D1C2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1E4D38]">
              مشاهده مستقل
            </span>
          </button>
          <button
            type="button"
            onClick={() => setDetailView('review-dossiers')}
            className="flex items-center justify-between gap-3 rounded-xl border border-[#CAD6E6] bg-[#F8FAFD] p-3.5 text-right transition-colors hover:bg-[#EEF3F9] cursor-pointer"
          >
            <div>
              <div className="text-xs font-bold text-[#1D3250]">
                پرونده‌های رسیدگی و کنترل فنی ({toPersianDigits(linkedDossiers.length)})
              </div>
              <div className="mt-0.5 text-[11px] text-[#526071]">
                اسناد هزینه: {expenseDocsAmount > 0 ? formatRialFaSigned(expenseDocsAmount) : 'ثبت‌نشده'}
              </div>
            </div>
            <span className="shrink-0 rounded-lg border border-[#CAD6E6] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1D3250]">
              مشاهده مستقل
            </span>
          </button>
        </div>

        {/* Linked Project Statements Context (No Payment Claims) */}
        {(generatedStmts.length > 0 || projectStatements.length > 0) && (
          <div className="rounded-xl border border-[#E2DDD2] bg-white p-4 space-y-2 text-xs">
            <h4 className="text-xs font-bold text-[#1D3250]">
              صورت‌وضعیت‌های پروژه و سوابق قدیمی (بدون ورود تکراری)
            </h4>
            <p className="text-[11px] text-[#788290]">
              {toPersianDigits(generatedStmts.length)} صورت‌وضعیت فعال از مراحل «تأیید فنی» این پروژه تولید شده و{' '}
              {toPersianDigits(projectStatements.length)} سابقه در بایگانی قدیمی موجود است. تولید یا صدور صورت‌وضعیت هرگز کارکرد یا هزینه پروژه را دوباره ثبت یا افزایش نمی‌دهد.
            </p>
          </div>
        )}

        {/* Change History */}
        <div className="rounded-xl border border-[#E2DDD2] bg-white p-4 space-y-2 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-[#1D3250]">
            <History className="h-3.5 w-3.5" />
            <span>تاریخچه تغییرات</span>
          </div>
          {(activeWo.changeHistory ?? []).length === 0 ? (
            <p className="text-[#788290]">تاریخچه‌ای برای این دستورکار ثبت نشده است.</p>
          ) : (
            <div className="space-y-1.5">
              {(activeWo.changeHistory ?? []).map((h) => (
                <div key={h.id} className="flex flex-wrap justify-between gap-2 rounded-md border border-[#E8E5DE] bg-[#FAF8F3] px-3 py-1.5">
                  <span className="font-medium text-[#1D3250]">{h.action}: {h.summary}</span>
                  <span className="text-[10.5px] text-[#788290] tabular-nums">
                    {formatJalaliDateTime(h.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {deleteTarget && (
          <ConfirmDialog
            open={true}
            title="تأیید حذف دستورکار"
            message={`آیا از حذف دستورکار «${deleteTarget.title || deleteTarget.internalNumber || deleteTarget.letterNumber || 'بدون عنوان'}» مطمئن هستید؟`}
            confirmLabel="بله، حذف شود"
            cancelLabel="انصراف"
            danger
            onConfirm={() => void handleConfirmDelete()}
            onCancel={() => setDeleteTarget(null)}
          />
        )}
      </div>
    );
  }

  // ==================== VIEW: CREATE / EDIT FORM ====================
  if (mode === 'form') {
    return (
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-right" dir="rtl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD2] pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                requestGuardedAction(isFormDirty, () => {
                  formSnapshotRef.current = '';
                  if (onDirectClose) {
                    onDirectClose();
                    return;
                  }
                  setDetailView('overview');
                  setMode(activeWoId && editingId ? 'detail' : 'list');
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 py-1.5 text-xs font-medium text-[#1D3250] cursor-pointer"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>انصراف و بازگشت</span>
            </button>
            <h3 className="text-sm font-bold text-[#1D3250]">
              {editingId ? 'ویرایش دستورکار' : 'ثبت دستورکار جدید'}
            </h3>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#2D6A4F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#245740] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {saving
              ? 'در حال ثبت...'
              : editingId
                ? 'ذخیره تغییرات دستورکار'
                : 'ثبت و ذخیره دستورکار'}
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-xl border px-3.5 py-2 text-xs ${
              feedback.tone === 'error'
                ? 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                : 'border-[#A7C4B5] bg-[#EEF6F1] text-[#1E4D38]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Section 1: Core Identifiers & Description */}
        <div className="rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">شماره داخلی دستورکار</label>
            <input
              type="text"
              value={fInternalNumber}
              onChange={(e) => setFInternalNumber(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">شماره نامه / سند رسمی (در صورت وجود)</label>
            <input
              type="text"
              value={fLetterNumber}
              onChange={(e) => setFLetterNumber(e.target.value)}
              placeholder="مثلاً: ۱۴۰۵/۱۲۳۴"
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">تاریخ دستورکار</label>
            <JalaliDateInput value={fOrderDate} onChange={setFOrderDate} compact ariaLabel="تاریخ دستورکار" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">وضعیت</label>
            <select
              value={fStatus}
              onChange={(e) => setFStatus(e.target.value as WorkOrderStatus)}
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            >
              {WORK_ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 lg:col-span-4">
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">عنوان دستورکار *</label>
            <input
              type="text"
              required
              value={fTitle}
              onChange={(e) => setFTitle(e.target.value)}
              placeholder="عنوان کوتاه و گویا برای دستورکار..."
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
          </div>
          <div className="md:col-span-2 lg:col-span-4">
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">شرح کامل عملیات</label>
            <textarea
              rows={2}
              value={fDescription}
              onChange={(e) => setFDescription(e.target.value)}
              placeholder="جزئیات اجرای عملیات و مناسبت..."
              className="w-full rounded-lg border border-[#CEC8BA] bg-white p-2.5 text-xs"
            />
          </div>
        </div>

        {/* Section 2: Financial Calculation (strictly computed total!) */}
        <div className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">واحد اندازه‌گیری</label>
            <input
              type="text"
              list="wo-common-units"
              value={fUnit}
              onChange={(e) => setFUnit(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
            <datalist id="wo-common-units">
              {COMMON_MEASUREMENT_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">مقدار *</label>
            <CleanNumericInput
              allowDecimal
              allowNegative
              required
              showWords={false}
              value={fQty}
              onValueChange={(_, clean) => setFQty(clean)}
              placeholder="مثلاً: ۱۰"
              ariaLabel="مقدار دستورکار"
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#263448]">بهای واحد (ریال) *</label>
            <MoneyInput
              unit="ریال"
              allowNegative
              required
              showNumericToman
              value={fUnitCost}
              onValueChange={(_, clean) => setFUnitCost(clean)}
              placeholder="مثلاً: ۱۵۰٬۰۰۰٬۰۰۰"
              ariaLabel="بهای واحد (ریال)"
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#526071]">
              مبلغ کل محاسباتی (فقط محاسبه خودکار)
            </label>
            <div className="flex h-9 items-center rounded-lg border border-[#B9C8DC] bg-[#E5EBF2] px-3 text-xs font-bold text-[#1D3250] tabular-nums">
              {formatRialFaSigned(previewTotal)}
            </div>
            <div className="mt-1 text-[11px] font-semibold text-[#2D6A4F] tabular-nums">
              معادل: {formatTomanNumericFromRial(previewTotal)}
            </div>
          </div>
        </div>

        {/* Section 3: Linked Topics (OPTIONAL — zero prerequisite!) + Quick Create */}
        <div className="rounded-xl border border-[#D7D2C6] bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-[#1D3250]">
                موضوع یا موضوعات مرتبط (اختیاری)
              </h4>
              <p className="text-[11px] text-[#788290]">
                ثبت دستورکار به وجود موضوع قبلی وابسته نیست. می‌توانید هم‌اکنون موضوع جدید تعریف کنید یا دستورکار را مستقل ذخیره نمایید.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setQuickTopicOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#2D6A4F] bg-[#EEF6F1] px-2.5 py-1.5 text-[11px] font-medium text-[#1E4D38] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>تعریف سریع موضوع</span>
              </button>
              {onOpenTopicsRegister && (
                <button
                  type="button"
                  onClick={onOpenTopicsRegister}
                  className="rounded-lg border border-[#D7D2C6] bg-white px-2.5 py-1.5 text-[11px] text-[#243B5A] cursor-pointer"
                >
                  رفتن به دفتر موضوعات
                </button>
              )}
            </div>
          </div>

          {quickTopicOpen && (
            <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input
                type="text"
                value={qtTitle}
                onChange={(e) => setQtTitle(e.target.value)}
                placeholder="عنوان موضوع جدید..."
                className="h-8 rounded-md border border-[#A7C4B5] bg-white px-2 text-xs sm:col-span-2"
              />
              <input
                type="text"
                value={qtUnit}
                onChange={(e) => setQtUnit(e.target.value)}
                placeholder="واحد (عدد، جلد...)"
                className="h-8 rounded-md border border-[#A7C4B5] bg-white px-2 text-xs"
              />
              <div className="flex gap-1.5 items-start">
                <div className="flex-1 min-w-0">
                  <MoneyInput
                    unit="ریال"
                    compact
                    showWords={false}
                    showNumericToman
                    value={qtBudget}
                    onValueChange={(_, clean) => setQtBudget(clean)}
                    placeholder="برآورد (ریال)"
                    ariaLabel="برآورد موضوع جدید (ریال)"
                    className="h-8 w-full rounded-md border border-[#A7C4B5] bg-white px-2 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleQuickCreateTopic()}
                  className="h-8 rounded-md bg-[#2D6A4F] px-3 text-xs font-medium text-white cursor-pointer"
                >
                  افزودن
                </button>
              </div>
            </div>
          )}

          {ledger.items.length === 0 ? (
            <p className="text-xs text-[#788290]">
              هنوز موضوعی در دفتر موضوعات تعریف نشده است — می‌توانید بدون انتخاب موضوع، دستورکار را مستقل ثبت کنید.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2 rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-2.5 max-h-36 overflow-y-auto">
              {ledger.items.map((it) => (
                <label key={it.id} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fLinkedItemIds.includes(it.id)}
                    onChange={() => setFLinkedItemIds((prev) => toggleId(prev, it.id))}
                    className="h-3.5 w-3.5 accent-[#243B5A]"
                  />
                  <span>{it.title} ({getEffectiveUnit(it)})</span>
                </label>
              ))}
            </div>
          )}

          {fLinkedItemIds.length > 1 && (
            <div className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#1D3250]">
                  قاعده تخصیص هزینه بین {toPersianDigits(fLinkedItemIds.length)} موضوع (جلوگیری از دوباره‌شماری)
                </span>
                <select
                  value={fAllocationMode}
                  onChange={(e) => setFAllocationMode(e.target.value as 'equal' | 'custom')}
                  className="h-7 rounded border border-[#CEC8BA] bg-white px-2 text-[11px]"
                >
                  <option value="equal">تقسیم مساوی بین موضوعات</option>
                  <option value="custom">درصد تخصیص دستی (جمع ۱۰۰٪)</option>
                </select>
              </div>
              {fAllocationMode === 'custom' && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {fLinkedItemIds.map((tid) => (
                    <div key={tid} className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1 border border-[#D7DFEA]">
                      <span className="truncate">{itemById.get(tid)?.title || tid}</span>
                      <input
                        type="text"
                        dir="ltr"
                        value={fAllocPercents[tid] ?? ''}
                        onChange={(e) =>
                          setFAllocPercents((prev) => ({ ...prev, [tid]: e.target.value }))
                        }
                        placeholder="%"
                        className="h-7 w-16 rounded border border-[#CEC8BA] px-1.5 text-left font-mono text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Collapsible Section: Supplementary Fields (preserves all data & fields cleanly) */}
        <details open={Boolean(editingId)} className="rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-3.5 space-y-3">
          <summary className="cursor-pointer select-none text-xs font-bold text-[#1D3250]">
            اطلاعات تکمیلی (شماره نامه، تاریخ‌ها، مسئول، مجری، قرارداد/الحاقیه، مراحل، مکاتبات و پیوست‌ها)
          </summary>
          <div className="mt-3 space-y-3">
        {/* Section 4: Responsibility, Dates, Progress & Links */}
        <div className="rounded-xl border border-[#D7D2C6] bg-white p-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-medium">مسئول</label>
            <input
              type="text"
              value={fResponsible}
              onChange={(e) => setFResponsible(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium">مجری</label>
            <input
              type="text"
              value={fExecutor}
              onChange={(e) => setFExecutor(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium">شروع پیش‌بینی‌شده</label>
            <JalaliDateInput value={fStartDate} onChange={setFStartDate} compact ariaLabel="تاریخ شروع دستورکار" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium">پایان پیش‌بینی‌شده</label>
            <JalaliDateInput value={fEndDate} onChange={setFEndDate} compact ariaLabel="تاریخ پایان دستورکار" />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-medium">قرارداد یا الحاقیه مرتبط</label>
            <select
              value={fLinkedAmendmentId}
              onChange={(e) => setFLinkedAmendmentId(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            >
              <option value="">قرارداد اصلی / نامشخص</option>
              {amendments.map((am) => (
                <option key={am.id} value={am.id}>
                  {am.amendmentNumber ? `${am.amendmentNumber} — ` : ''}{am.title}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-3 py-2 text-[11px] text-[#1D3250]">
            <div className="font-semibold">پیشرفت دستورکار به‌صورت خودکار محاسبه می‌شود</div>
            <div className="mt-0.5 text-[10.5px] text-[#526071]">
              درصد پیشرفت فقط از نسبت «مقدار تأییدشده فنی» به «مقدار اولیه» محاسبه می‌شود و ورود دستی ندارد.
              {editingId &&
              (() => {
                const existingWo = ledger.workOrders.find((w) => w.id === editingId);
                if (!existingWo) return null;
                const calc = computeWorkOrderApprovedProgress(existingWo, ledger.executionReports ?? []);
                return (
                  <span className="mr-1 font-semibold">
                    (مقدار فعلی: {calc.statusLabel}
                    {typeof existingWo.executionProgress === 'number' &&
                    existingWo.executionProgress > 0 &&
                    calc.approvedReportsCount === 0
                      ? ` · سابقه دستی قدیمی: ${formatPercentFa(existingWo.executionProgress, 0)}`
                      : ''}
                    )
                  </span>
                );
              })()}
            </div>
          </div>
          <div className="md:col-span-2 lg:col-span-4">
            <label className="mb-1 block text-[11px] font-medium">توضیحات تکمیلی</label>
            <input
              type="text"
              value={fNotes}
              onChange={(e) => setFNotes(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
            />
          </div>
        </div>

        {/* Stages, Docs & Attachments Multi-Links */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="rounded-xl border border-[#E2DDD2] bg-white p-3 space-y-2">
            <div className="text-xs font-bold text-[#1D3250]">مراحل اجرایی مرتبط</div>
            <div className="max-h-36 overflow-y-auto space-y-1">
              {project.stages
                .filter((st) => !isExcludedPaymentStage(st))
                .map((st) => (
                  <label key={st.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fLinkedStageIds.includes(st.id)}
                      onChange={() => setFLinkedStageIds((prev) => toggleId(prev, st.id))}
                      className="h-3.5 w-3.5 accent-[#243B5A]"
                    />
                    <span className="truncate">{st.title}</span>
                  </label>
                ))}
              {project.stages
                .filter((st) => isExcludedPaymentStage(st) && fLinkedStageIds.includes(st.id))
                .map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center gap-1.5 rounded border border-[#E2DDD2] bg-[#FAF8F3] px-2 py-1 text-[11px] text-[#64707D]"
                  >
                    <span className="truncate">{st.title}</span>
                    <span className="shrink-0 text-[10px] text-[#788290]">(سابقه قدیمی — فقط‌خواندنی)</span>
                  </div>
                ))}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2DDD2] bg-white p-3 space-y-2">
            <div className="text-xs font-bold text-[#1D3250]">مکاتبات و مستندات مرتبط</div>
            <div className="max-h-36 overflow-y-auto space-y-1">
              {projectDocs.length === 0 ? (
                <span className="text-[11px] text-[#788290]">مکاتبه یا سندی ثبت نشده است.</span>
              ) : (
                projectDocs.map((d) => (
                  <label key={d.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fLinkedDocIds.includes(d.id)}
                      onChange={() => setFLinkedDocIds((prev) => toggleId(prev, d.id))}
                      className="h-3.5 w-3.5 accent-[#243B5A]"
                    />
                    <span className="truncate">{d.documentNumber ? `${d.documentNumber} — ` : ''}{d.subject}</span>
                  </label>
                ))
              )}
            </div>
          </div>
          <div className="rounded-xl border border-[#E2DDD2] bg-white p-3 space-y-2">
            <div className="text-xs font-bold text-[#1D3250]">پیوست‌های پرونده</div>
            <div className="max-h-36 overflow-y-auto space-y-1">
              {projectAttachments.length === 0 ? (
                <span className="text-[11px] text-[#788290]">پیوستی در پرونده پروژه وجود ندارد.</span>
              ) : (
                projectAttachments.map((att) => (
                  <label key={att.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fLinkedAttIds.includes(att.id)}
                      onChange={() => setFLinkedAttIds((prev) => toggleId(prev, att.id))}
                      className="h-3.5 w-3.5 accent-[#243B5A]"
                    />
                    <span className="truncate">{att.fileName}</span>
                  </label>
                ))
              )}
            </div>
          </div>
        </div>
          </div>
        </details>
        <ConfirmDialog
          open={Boolean(pendingBackAction)}
          title="تغییرات ذخیره‌نشده"
          message="تغییرات شما هنوز ثبت نشده‌اند. مایل هستید چه کاری انجام دهید؟"
          confirmLabel="خروج بدون ذخیره"
          cancelLabel="ادامه ویرایش"
          danger
          secondaryAction={{
            label: 'ذخیره و خروج',
            onClick: async () => {
              const fn = pendingBackAction;
              const ok = await executeSave();
              setPendingBackAction(null);
              if (ok) fn?.();
            },
          }}
          onCancel={() => setPendingBackAction(null)}
          onConfirm={() => {
            const fn = pendingBackAction;
            setPendingBackAction(null);
            fn?.();
          }}
        />
      </form>
    );
  }

  // ==================== VIEW: MAIN REGISTER LIST ====================
  return (
    <div className="space-y-4 text-right" dir="rtl">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="text-base font-bold text-[#1D3250]">دفتر دستورکارهای پروژه</h3>
        <button
          type="button"
          onClick={openNewForm}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#2D6A4F] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[#245740] cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>ثبت دستورکار جدید</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
            feedback.tone === 'success'
              ? 'border-[#A7C4B5] bg-[#EEF6F1] text-[#1E4D38]'
              : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
          }`}
        >
          <div className="flex items-center gap-1.5">
            {feedback.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <AlertTriangle className="h-4 w-4" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5 tabular-nums">
        <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
          <div className="text-[11px] text-[#5B6573]">تعداد کل دستورکارها</div>
          <div className="mt-1 text-lg font-bold text-[#1D3250]">{toPersianDigits(stats.total)}</div>
        </div>
        <div className="rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] p-3">
          <div className="text-[11px] text-[#785616]">باز / پیش‌نویس</div>
          <div className="mt-1 text-lg font-bold text-[#785616]">{toPersianDigits(stats.open)}</div>
        </div>
        <div className="rounded-xl border border-[#CAD6E6] bg-[#EEF3F9] p-3">
          <div className="text-[11px] text-[#526071]">در حال اجرا / موقت</div>
          <div className="mt-1 text-lg font-bold text-[#1D3250]">{toPersianDigits(stats.inProgress)}</div>
        </div>
        <div className="rounded-xl border border-[#B6D1C2] bg-[#EEF6F1] p-3">
          <div className="text-[11px] text-[#1E4D38]">خاتمه‌یافته</div>
          <div className="mt-1 text-lg font-bold text-[#1E4D38]">{toPersianDigits(stats.closed)}</div>
        </div>
        <div className="col-span-2 lg:col-span-1 rounded-xl border border-[#D7D2C6] bg-white p-3">
          <div className="text-[11px] text-[#5B6573]">جمع مبالغ (یکتا، غیرلغوشده)</div>
          <div className="mt-1 text-sm font-bold text-[#1D3250]">
            {formatRialFaSigned(stats.totalActiveAmount)}
          </div>
          <div className="text-[10.5px] text-[#788290]">
            {stats.canSumQty
              ? `جمع مقدار: ${formatNumberFaSigned(stats.totalActiveQty, 2)} ${stats.singleUnit}`
              : stats.total > 0
                ? 'مقادیر دارای واحدهای ترکیبی'
                : '—'}
          </div>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جست‌وجو بر اساس شماره، تاریخ، عنوان، موضوع یا مجری..."
            className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white pr-8 pl-3 text-xs focus:border-[#243B5A] focus:outline-none"
          />
        </div>
        <select
          value={topicFilter}
          onChange={(e) => setTopicFilter(e.target.value)}
          className="h-9 rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs text-[#1D3250]"
        >
          <option value="all">همه موضوعات</option>
          <option value="__standalone__">فقط دستورکارهای مستقل (بدون موضوع)</option>
          {ledger.items.map((it) => (
            <option key={it.id} value={it.id}>{it.title}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | WorkOrderStatus)}
          className="h-9 rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs text-[#1D3250]"
        >
          <option value="all">همه وضعیت‌ها</option>
          {WORK_ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-white">
        <table className="min-w-[1040px] w-full text-xs text-right border-collapse tabular-nums">
          <thead>
            <tr className="border-b border-[#D7D2C6] bg-[#243B5A] text-[#FAF8F3]">
              <th className="px-2.5 py-2.5 text-center w-12">ردیف</th>
              <th className="px-3 py-2.5">شماره دستورکار</th>
              <th className="px-2.5 py-2.5 text-center">تاریخ</th>
              <th className="px-3 py-2.5">عنوان و شرح کوتاه</th>
              <th className="px-3 py-2.5">موضوع مرتبط</th>
              <th className="px-2.5 py-2.5 text-center">واحد</th>
              <th className="px-2.5 py-2.5 text-center">مقدار</th>
              <th className="px-2.5 py-2.5 text-center">مبلغ (ریال)</th>
              <th className="px-2.5 py-2.5 text-center">پیشرفت تأییدشده</th>
              <th className="px-2.5 py-2.5 text-center">مسئول / مجری</th>
              <th className="px-2.5 py-2.5 text-center">وضعیت</th>
              <th className="px-2.5 py-2.5 text-center w-24">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E8E5DE]">
            {visibleWorkOrders.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-4 py-12 text-center">
                  <ClipboardList className="mx-auto mb-2 h-8 w-8 text-[#9CA3AF]" />
                  <div className="text-xs text-[#5B6573]">
                    {ledger.workOrders.length === 0
                      ? 'هنوز دستورکاری در این پروژه ثبت نشده است. برای ثبت از دکمه «ثبت دستورکار جدید» در بالای دفتر استفاده کنید.'
                      : 'هیچ دستورکاری با فیلترهای انتخاب‌شده یافت نشد.'}
                  </div>
                </td>
              </tr>
            ) : (
              visibleWorkOrders.map((wo, idx) => {
                const total = calculateWorkOrderRowTotal(wo.quantity, wo.unitCost);
                const linkedItems = getEffectiveWorkOrderItemIds(wo).filter((id) => validItemIds.has(id));
                const primaryItem = itemById.get(linkedItems[0] ?? '');
                const unitLabel = wo.unit || (primaryItem ? getEffectiveUnit(primaryItem) : 'عدد');
                const status = getEffectiveWorkOrderStatus(wo);
                const isDup = Boolean(normalizeLetterKey(wo.letterNumber)) && duplicateLetterKeys.has(normalizeLetterKey(wo.letterNumber));
                return (
                  <tr
                    key={wo.id}
                    onClick={() => {
                      setActiveWoId(wo.id);
                      setMode('detail');
                    }}
                    className="cursor-pointer transition-colors hover:bg-[#F6F3EC]"
                  >
                    <td className="px-2.5 py-2.5 text-center text-[#5B6573]">{toPersianDigits(idx + 1)}</td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[#1D3250]">{wo.internalNumber || wo.letterNumber || '—'}</div>
                      {wo.internalNumber && wo.letterNumber && (
                        <div className="flex items-center gap-1 text-[10.5px] text-[#788290]">
                          <span>نامه: {wo.letterNumber}</span>
                          {isDup && (
                            <span className="rounded bg-[#FDF8EC] px-1 text-[9.5px] text-[#785616]">تکراری</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-[#5B6573]">{formatJalaliDate(wo.orderDate)}</td>
                    <td className="px-3 py-2.5 max-w-[240px]">
                      <div className="font-semibold text-[#1D3250] truncate">
                        {wo.title || wo.occasion || 'بدون عنوان'}
                      </div>
                      {(wo.operationDescription || wo.occasion) && (
                        <div className="text-[10.5px] text-[#788290] truncate">
                          {wo.operationDescription || wo.occasion}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {linkedItems.length === 0 ? (
                        <span className="rounded bg-[#F2EEE6] px-1.5 py-0.5 text-[10.5px] text-[#526071]">
                          مستقل
                        </span>
                      ) : (
                        <span className="text-[#263448]">
                          {linkedItems.map((id) => itemById.get(id)?.title).filter(Boolean).join('، ')}
                        </span>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-[#5B6573]">{unitLabel}</td>
                    <td className={`px-2.5 py-2.5 text-center font-medium ${wo.quantity < 0 ? 'text-[#9E3B3B]' : ''}`}>
                      {formatNumberFaSigned(wo.quantity, 2)}
                    </td>
                    <td className={`px-2.5 py-2.5 text-center font-bold ${total < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'}`}>
                      {formatNumberFaSigned(Math.round(total), 0)}
                    </td>
                    <td className="px-2.5 py-2.5 text-center">
                      {(() => {
                        const prog = computeWorkOrderApprovedProgress(wo, ledger.executionReports ?? []);
                        if (!prog.isCalculable || prog.percentCapped === null) {
                          return <span className="text-[10.5px] text-[#785616]">غیرقابل محاسبه</span>;
                        }
                        return (
                          <div className="space-y-0.5">
                            <span
                              className={`text-[11px] font-semibold ${
                                prog.overageQuantity > 0
                                  ? 'text-[#B45309]'
                                  : prog.percentCapped > 0
                                    ? 'text-[#1E4D38]'
                                    : 'text-[#64707D]'
                              }`}
                            >
                              {formatPercentFa(prog.percentCapped, 0)}
                            </span>
                            {prog.overageQuantity > 0 && (
                              <div className="text-[9.5px] text-[#B45309]">مازاد</div>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-[#5B6573]">
                      {[wo.responsibleName, wo.executorName].filter(Boolean).join(' / ') || '—'}
                    </td>
                    <td className="px-2.5 py-2.5 text-center">
                      <span className={`inline-block rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${statusBadgeClass(status)}`}>
                        {status}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveWoId(wo.id);
                            setMode('detail');
                          }}
                          title="مشاهده جزئیات"
                          className="rounded border border-[#D7D2C6] bg-white p-1.5 text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(wo)}
                          title="ویرایش"
                          className="rounded border border-[#D7D2C6] bg-white p-1.5 text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {deleteTarget && (
        <ConfirmDialog
          open={true}
          title="تأیید حذف دستورکار"
          message={`آیا از حذف دستورکار «${deleteTarget.title || deleteTarget.internalNumber || deleteTarget.letterNumber || 'بدون عنوان'}» مطمئن هستید؟`}
          confirmLabel="بله، حذف شود"
          cancelLabel="انصراف"
          danger
          requireAcknowledge
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
};
