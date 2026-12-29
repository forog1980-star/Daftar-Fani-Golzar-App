import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowRight,
  ClipboardList,
  Edit2,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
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
import { calculateProjectFinancialLedger } from '../../../utils/financialLedger';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  formatTomanNumericFromRial,
  generateId,
  toPersianDigits,
} from '../../../utils/format';
import { matchesPersianSearch } from '../../../utils/searchEngine';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { CleanNumericInput, MoneyInput } from '../../../components/common/FormattedNumberInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import { isConfirmCancelledError, runWithConfirmBypass } from '../../../utils/globalConfirm';
import {
  computeProjectCostControlSummary,
  computeProjectExecutionSummary,
  computeWorkOrderAllocationForTopic,
  DEFAULT_FREE_FIELD_1_LABEL,
  DEFAULT_FREE_FIELD_2_LABEL,
  formatNumberFaSigned,
  formatPercentFa,
  formatRialFaSigned,
  getEffectiveItemStatus,
  getEffectiveTrackingMode,
  getEffectiveUnit,
  getEffectiveWorkOrderItemIds,
  getEffectiveWorkOrderStatus,
  getTrackingModeLabel,
} from '../calculations';
import { computeProjectExpenseTotals } from '../expenseLedger';
import { computeTopicActualConsumptionSummary } from '../integratedWorkflow';
import { exportCostControlReport } from '../exports';
import {
  COMMON_MEASUREMENT_UNITS,
  CostControlHistoryEntry,
  CostControlItem,
  CostControlItemStatus,
  CostControlTrackingMode,
  ProjectCostControlLedger,
} from '../types';
import { CostControlDonutChart } from './CostControlDonutChart';

interface TopicsRegisterProps {
  project: Project;
  ledger: ProjectCostControlLedger;
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  projectStatements?: ProgressStatement[];
  projectPayments?: PaymentRecord[];
  letterhead: LetterheadConfig;
  globalSearchQuery?: string;
  initialSelectedTopicId?: string | null;
  onClearInitialTopicId?: () => void;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void>;
  onOpenWorkOrderDetail?: (woId: string) => void;
  onCreateWorkOrderForTopic?: (topicId: string) => void;
  onPreviewAttachment?: (att: AttachmentRecord) => void;
  onDirtyChange?: (dirty: boolean) => void;
  saveHandlerRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
}

type ViewMode = 'list' | 'form' | 'detail';

const ITEM_STATUSES: CostControlItemStatus[] = [
  'برنامه‌ریزی',
  'در حال انجام',
  'متوقف',
  'تکمیل‌شده',
  'بایگانی',
];

function parseOptionalNumber(raw: string): number | null {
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
      id: generateId('topic_hist'),
      timestamp: new Date().toISOString(),
      action,
      summary,
    },
    ...(prev ?? []),
  ].slice(0, 40);
}

function itemStatusBadgeClass(status: CostControlItemStatus): string {
  switch (status) {
    case 'تکمیل‌شده':
      return 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]';
    case 'در حال انجام':
      return 'border-[#CAD6E6] bg-[#EEF3F9] text-[#1D3250]';
    case 'برنامه‌ریزی':
      return 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]';
    case 'متوقف':
      return 'border-[#E4B8B8] bg-[#FDF1F1] text-[#8E2C2C]';
    case 'بایگانی':
    default:
      return 'border-[#D7D2C6] bg-[#F2EEE6] text-[#526071]';
  }
}

interface TopicFormState {
  title: string;
  activityType: string;
  trackingMode: CostControlTrackingMode;
  unit: string;
  initialQuantity: string;
  initialTotalCost: string;
  analysisNote: string;
  managementNote: string;
  responsibleName: string;
  executorName: string;
  expectedStartDate: string;
  expectedEndDate: string;
  executionProgress: string;
  status: CostControlItemStatus;
  freeField1Label: string;
  freeField2Label: string;
  linkedStageIds: string[];
  linkedDocumentIds: string[];
  linkedAttachmentIds: string[];
}

function createEmptyForm(): TopicFormState {
  return {
    title: '',
    activityType: '',
    trackingMode: 'quantity',
    unit: 'عدد',
    initialQuantity: '',
    initialTotalCost: '',
    analysisNote: '',
    managementNote: '',
    responsibleName: '',
    executorName: '',
    expectedStartDate: '',
    expectedEndDate: '',
    executionProgress: '0',
    status: 'در حال انجام',
    freeField1Label: DEFAULT_FREE_FIELD_1_LABEL,
    freeField2Label: DEFAULT_FREE_FIELD_2_LABEL,
    linkedStageIds: [],
    linkedDocumentIds: [],
    linkedAttachmentIds: [],
  };
}

function formFromItem(item: CostControlItem): TopicFormState {
  const mode = getEffectiveTrackingMode(item);
  return {
    title: item.title,
    activityType: item.activityType || '',
    trackingMode: mode,
    unit: getEffectiveUnit(item),
    initialQuantity:
      item.initialQuantity !== null && item.initialQuantity !== undefined
        ? String(item.initialQuantity)
        : '',
    initialTotalCost:
      item.initialTotalCost !== null && item.initialTotalCost !== undefined
        ? String(item.initialTotalCost)
        : '',
    analysisNote: item.analysisNote || '',
    managementNote: item.managementNote || '',
    responsibleName: item.responsibleName || '',
    executorName: item.executorName || '',
    expectedStartDate: item.expectedStartDate || '',
    expectedEndDate: item.expectedEndDate || '',
    executionProgress: String(item.executionProgress ?? 0),
    status: getEffectiveItemStatus(item),
    freeField1Label: item.freeField1Label || DEFAULT_FREE_FIELD_1_LABEL,
    freeField2Label: item.freeField2Label || DEFAULT_FREE_FIELD_2_LABEL,
    linkedStageIds: [...(item.linkedStageIds ?? [])],
    linkedDocumentIds: [...(item.linkedDocumentIds ?? [])],
    linkedAttachmentIds: [...(item.linkedAttachmentIds ?? [])],
  };
}

export const TopicsRegister: React.FC<TopicsRegisterProps> = ({
  project,
  ledger,
  projectDocs,
  projectAttachments,
  projectStatements,
  projectPayments,
  letterhead,
  globalSearchQuery = '',
  initialSelectedTopicId,
  onClearInitialTopicId,
  onSaveLedger,
  onOpenWorkOrderDetail,
  onCreateWorkOrderForTopic,
  onPreviewAttachment,
  onDirtyChange,
  saveHandlerRef,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [form, setForm] = useState<TopicFormState>(createEmptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const formSnapshotRef = useRef<string>('');
  const [pendingBackAction, setPendingBackAction] = useState<(() => void) | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [modeFilter, setModeFilter] = useState<string>('ALL');
  const [showArchived, setShowArchived] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CostControlItem | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const summary = useMemo(
    () => computeProjectCostControlSummary(project.id, ledger.items, ledger.workOrders),
    [project.id, ledger.items, ledger.workOrders]
  );

  const validItemIds = useMemo(() => new Set(ledger.items.map((i) => i.id)), [ledger.items]);

  const stageTitleMap = useMemo(
    () => new Map(project.stages.map((s) => [s.id, s.title])),
    [project.stages]
  );

  const docMap = useMemo(
    () => new Map(projectDocs.map((d) => [d.id, d])),
    [projectDocs]
  );

  const attachmentMap = useMemo(
    () => new Map(projectAttachments.map((a) => [a.id, a])),
    [projectAttachments]
  );

  useEffect(() => {
    if (!initialSelectedTopicId) return;
    if (ledger.items.some((i) => i.id === initialSelectedTopicId)) {
      setSelectedTopicId(initialSelectedTopicId);
      setViewMode('detail');
    }
    onClearInitialTopicId?.();
  }, [initialSelectedTopicId, ledger.items, onClearInitialTopicId]);

  const notify = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast((prev) => (prev === msg ? null : prev)), 3600);
  };

  const effectiveSearch = (searchQuery || globalSearchQuery).trim();

  const filteredMetrics = useMemo(() => {
    return summary.itemMetrics.filter((m) => {
      if (!showArchived && m.item.archived) return false;
      if (statusFilter !== 'ALL' && m.statusLabel !== statusFilter) return false;
      if (modeFilter !== 'ALL' && m.trackingMode !== modeFilter) return false;
      if (effectiveSearch) {
        if (
          !matchesPersianSearch(effectiveSearch, [
            m.item.title,
            m.item.activityType,
            m.unitLabel,
            m.item.responsibleName,
            m.item.executorName,
            m.item.analysisNote,
            m.item.managementNote,
          ])
        ) {
          return false;
        }
      }
      return true;
    });
  }, [summary.itemMetrics, showArchived, statusFilter, modeFilter, effectiveSearch]);

  const selectedMetric = useMemo(
    () =>
      selectedTopicId
        ? summary.itemMetrics.find((m) => m.item.id === selectedTopicId) ?? null
        : null,
    [summary.itemMetrics, selectedTopicId]
  );

  const projectExecutionSummary = useMemo(
    () =>
      computeProjectExecutionSummary(
        project.id,
        ledger.items,
        ledger.workOrders,
        ledger.executionReports ?? []
      ),
    [project.id, ledger.items, ledger.workOrders, ledger.executionReports]
  );
  const selectedExecution = selectedMetric
    ? projectExecutionSummary.byTopic[selectedMetric.item.id] ?? {
        recordedAmount: 0,
        approvedAmount: 0,
        recordedQuantity: 0,
        approvedQuantity: 0,
        linkedStatementIds: [],
      }
    : null;
  const topicActualSummary = useMemo(
    () => computeTopicActualConsumptionSummary(project.id, ledger),
    [project.id, ledger]
  );
  const selectedTopicActual = selectedMetric
    ? topicActualSummary.byTopicId[selectedMetric.item.id] ?? null
    : null;
  const actualConsumedCost =
    selectedTopicActual?.effectiveConsumedAmountRial ?? selectedExecution?.approvedAmount ?? 0;
  const actualRemainingCost =
    selectedTopicActual?.remainingAmountAfterEffectiveRial ??
    ((selectedMetric?.initialTotalCost ?? 0) - actualConsumedCost);
  const actualCostConsumedPercent =
    selectedTopicActual?.costConsumedPercent ??
    ((selectedMetric?.initialTotalCost ?? 0) > 0
      ? (actualConsumedCost / (selectedMetric?.initialTotalCost ?? 1)) * 100
      : null);
  const actualConsumedQuantity =
    selectedTopicActual?.approvedQuantity ?? selectedExecution?.approvedQuantity ?? 0;
  const actualRemainingQuantity =
    selectedTopicActual?.remainingQuantity ??
    ((selectedMetric?.initialQuantity ?? 0) - actualConsumedQuantity);
  const actualQtyConsumedPercent =
    selectedTopicActual?.qtyConsumedPercent ??
    ((selectedMetric?.initialQuantity ?? 0) > 0
      ? (actualConsumedQuantity / (selectedMetric?.initialQuantity ?? 1)) * 100
      : null);

  const noWoTopicsCount = useMemo(
    () => summary.activeMetrics.filter((m) => m.workOrders.length === 0).length,
    [summary.activeMetrics]
  );

  const openCreateForm = () => {
    const empty = createEmptyForm();
    setEditingTopicId(null);
    setForm(empty);
    formSnapshotRef.current = JSON.stringify(empty);
    setFormError('');
    setViewMode('form');
  };

  const openEditForm = (item: CostControlItem) => {
    const loaded = formFromItem(item);
    setEditingTopicId(item.id);
    setForm(loaded);
    formSnapshotRef.current = JSON.stringify(loaded);
    setFormError('');
    setViewMode('form');
  };

  const isFormDirty =
    viewMode === 'form' &&
    Boolean(formSnapshotRef.current) &&
    JSON.stringify(form) !== formSnapshotRef.current;

  useEffect(() => {
    onDirtyChange?.(isFormDirty);
  }, [isFormDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requestGuardedCancel = (action: () => void) => {
    if (isFormDirty) {
      setPendingBackAction(() => action);
      return;
    }
    action();
  };

  const openDetail = (itemId: string) => {
    setSelectedTopicId(itemId);
    setViewMode('detail');
  };

  const handleToggleId = (
    field: 'linkedStageIds' | 'linkedDocumentIds' | 'linkedAttachmentIds',
    id: string
  ) => {
    setForm((prev) => {
      const exists = prev[field].includes(id);
      return {
        ...prev,
        [field]: exists ? prev[field].filter((x) => x !== id) : [...prev[field], id],
      };
    });
  };

  const executeSaveTopic = async (): Promise<boolean> => {
    const title = form.title.trim();
    if (!title) {
      setFormError('عنوان موضوع یا فعالیت الزامی است.');
      return false;
    }

    const parsedQty = parseOptionalNumber(form.initialQuantity);
    const parsedCost = parseOptionalNumber(form.initialTotalCost);
    const progressRaw = parseOptionalNumber(form.executionProgress) ?? 0;
    const progress = Math.max(0, Math.min(100, Math.round(progressRaw)));
    const isArchived = form.status === 'بایگانی';
    const now = new Date().toISOString();

    setSaving(true);
    setFormError('');
    try {
      let savedId = editingTopicId || generateId('cc_item');
      let nextItems: CostControlItem[];
      if (editingTopicId) {
        nextItems = ledger.items.map((item) => {
          if (item.id !== editingTopicId) return item;
          return {
            ...item,
            title,
            activityType: form.activityType.trim(),
            trackingMode: form.trackingMode,
            unit:
              form.unit.trim() ||
              (form.trackingMode === 'lump-sum'
                ? 'مقطوع'
                : form.trackingMode === 'milestone'
                  ? 'مرحله'
                  : 'عدد'),
            initialQuantity: parsedQty,
            initialTotalCost: parsedCost,
            analysisNote: form.analysisNote.trim(),
            managementNote: form.managementNote.trim(),
            responsibleName: form.responsibleName.trim(),
            executorName: form.executorName.trim(),
            expectedStartDate: form.expectedStartDate,
            expectedEndDate: form.expectedEndDate,
            executionProgress: progress,
            status: form.status,
            archived: isArchived,
            freeField1Label: form.freeField1Label.trim() || DEFAULT_FREE_FIELD_1_LABEL,
            freeField2Label: form.freeField2Label.trim() || DEFAULT_FREE_FIELD_2_LABEL,
            linkedStageIds: form.linkedStageIds,
            linkedDocumentIds: form.linkedDocumentIds,
            linkedAttachmentIds: form.linkedAttachmentIds,
            updatedAt: now,
            changeHistory: appendHistory(
              item.changeHistory,
              'ویرایش موضوع',
              `به‌روزرسانی مشخصات «${title}» (پیشرفت: ${toPersianDigits(progress)}٪، وضعیت: ${form.status})`
            ),
          };
        });
      } else {
        const nextOrder =
          ledger.items.reduce((max, i) => Math.max(max, i.order), 0) + 1;
        const newItem: CostControlItem = {
          id: savedId,
          projectId: project.id,
          title,
          activityType: form.activityType.trim(),
          trackingMode: form.trackingMode,
          unit:
            form.unit.trim() ||
            (form.trackingMode === 'lump-sum'
              ? 'مقطوع'
              : form.trackingMode === 'milestone'
                ? 'مرحله'
                : 'عدد'),
          initialQuantity: parsedQty,
          initialTotalCost: parsedCost,
          analysisNote: form.analysisNote.trim(),
          managementNote: form.managementNote.trim(),
          responsibleName: form.responsibleName.trim(),
          executorName: form.executorName.trim(),
          expectedStartDate: form.expectedStartDate,
          expectedEndDate: form.expectedEndDate,
          executionProgress: progress,
          status: form.status,
          archived: isArchived,
          order: nextOrder,
          freeField1Label: form.freeField1Label.trim() || DEFAULT_FREE_FIELD_1_LABEL,
          freeField2Label: form.freeField2Label.trim() || DEFAULT_FREE_FIELD_2_LABEL,
          linkedStageIds: form.linkedStageIds,
          linkedDocumentIds: form.linkedDocumentIds,
          linkedAttachmentIds: form.linkedAttachmentIds,
          createdAt: now,
          updatedAt: now,
          changeHistory: appendHistory(
            undefined,
            'ایجاد موضوع',
            `ثبت موضوع جدید «${title}» (${getTrackingModeLabel(form.trackingMode)})`
          ),
        };
        nextItems = [...ledger.items, newItem];
      }

      await onSaveLedger({
        ...ledger,
        items: nextItems,
        updatedAt: now,
      });
      formSnapshotRef.current = '';
      setSelectedTopicId(savedId);
      setViewMode('detail');
      notify(editingTopicId ? 'تغییرات موضوع ذخیره شد.' : 'موضوع جدید با موفقیت ثبت شد.');
      return true;
    } catch (err) {
      if (isConfirmCancelledError(err)) {
        return false;
      }
      setFormError(
        err instanceof Error ? err.message : 'خطا در ذخیره‌سازی موضوع.'
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSaveTopic();
  };

  useEffect(() => {
    if (!saveHandlerRef) return;
    saveHandlerRef.current = isFormDirty ? executeSaveTopic : null;
    return () => {
      if (saveHandlerRef) saveHandlerRef.current = null;
    };
  });

  const handleToggleArchive = async (item: CostControlItem) => {
    const nextArchived = !item.archived;
    const now = new Date().toISOString();
    const nextItems = ledger.items.map((x) =>
      x.id === item.id
        ? {
            ...x,
            archived: nextArchived,
            status: nextArchived ? ('بایگانی' as CostControlItemStatus) : ('در حال انجام' as CostControlItemStatus),
            updatedAt: now,
            changeHistory: appendHistory(
              x.changeHistory,
              nextArchived ? 'بایگانی' : 'بازیابی از بایگانی',
              nextArchived ? 'موضوع بایگانی شد.' : 'موضوع دوباره فعال شد.'
            ),
          }
        : x
    );
    await onSaveLedger({ ...ledger, items: nextItems, updatedAt: now });
    notify(nextArchived ? 'موضوع بایگانی شد.' : 'موضوع از بایگانی خارج شد.');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    const now = new Date().toISOString();
    // Preserve ALL work orders! Unlink deleted topic instead of deleting work orders.
    const nextWos = ledger.workOrders.map((wo) => {
      const linked = getEffectiveWorkOrderItemIds(wo);
      if (!linked.includes(targetId)) return wo;
      const remaining = linked.filter((id) => id !== targetId);
      const nextAllocs = (wo.topicAllocations ?? []).filter((a) => a.itemId !== targetId);
      return {
        ...wo,
        itemId: remaining[0] ?? '',
        linkedItemIds: remaining,
        topicAllocations: nextAllocs.length > 0 ? nextAllocs : undefined,
        updatedAt: now,
        changeHistory: appendHistory(
          wo.changeHistory,
          'قطع ارتباط موضوع',
          `موضوع «${deleteTarget.title}» حذف شد؛ این دستورکار حفظ شده است.`
        ),
      };
    });
    const nextItems = ledger.items.filter((i) => i.id !== targetId);
    await runWithConfirmBypass(() =>
      onSaveLedger({
        ...ledger,
        items: nextItems,
        workOrders: nextWos,
        updatedAt: now,
      })
    );
    setDeleteTarget(null);
    if (selectedTopicId === targetId) {
      setSelectedTopicId(null);
      setViewMode('list');
    }
    notify('موضوع حذف شد و دستورکارهای مرتبط به‌صورت مستقل حفظ شدند.');
  };

  const handleExportSingleTopic = async (format: 'xlsx' | 'docx' | 'pdf') => {
    if (!selectedMetric) return;
    const key = `${selectedMetric.item.id}-${format}`;
    setExportingKey(key);
    try {
      const outcome = await exportCostControlReport({
        project: {
          id: project.id,
          code: project.code,
          title: project.title,
          type: project.type,
          status: project.status,
          location: project.location,
          contractor: project.contractor,
          supervisorName: project.supervisorName,
          responsibleDepartment: project.responsibleDepartment,
        },
        summary,
        letterhead,
        scope: 'single-item',
        format,
        selectedMetric,
      });
      if (outcome.ok) {
        notify(`گزارش ${format.toUpperCase()} موضوع ذخیره شد.`);
      } else {
        notify(outcome.error || 'خطا در تهیه خروجی.');
      }
    } finally {
      setExportingKey(null);
    }
  };

  const previewInitUnitCost = useMemo(() => {
    const q = parseOptionalNumber(form.initialQuantity);
    const c = parseOptionalNumber(form.initialTotalCost);
    if (form.trackingMode !== 'quantity' || q === null || !(q > 0) || c === null) {
      return null;
    }
    return c / q;
  }, [form.trackingMode, form.initialQuantity, form.initialTotalCost]);

  return (
    <div className="space-y-4">
      {statusToast && (
        <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-4 py-2.5 text-sm font-medium text-[#1E4D38]">
          {statusToast}
        </div>
      )}

      {/* VIEW: FORM */}
      {viewMode === 'form' && (
        <form
          onSubmit={handleSaveTopic}
          className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-5 shadow-xs space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECE7DD] pb-3.5">
            <div>
              <h3 className="text-base font-bold text-[#1F2933]">
                {editingTopicId ? 'ویرایش موضوع / فعالیت پروژه' : 'ثبت موضوع / فعالیت جدید'}
              </h3>
              <p className="mt-0.5 text-xs text-[#64707D]">
                پیشرفت اجرایی موضوع مستقل از پیشرفت مراحل ۱۸گانه و درصد مصرف مالی است.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                requestGuardedCancel(() => {
                  formSnapshotRef.current = '';
                  setViewMode(selectedTopicId && editingTopicId ? 'detail' : 'list');
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7D2C6] bg-[#FBF9F5] px-3 py-1.5 text-xs font-medium text-[#425264] hover:bg-[#F2EEE6]"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              انصراف و بازگشت
            </button>
          </div>

          {formError && (
            <div className="flex items-center gap-2 rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] px-3.5 py-2.5 text-xs font-medium text-[#8E2C2C]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                عنوان موضوع / فعالیت <span className="text-[#9E3B3B]">*</span>
              </label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="مثال: طراحی و چاپ کتابچه یادواره"
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                نوع فعالیت / دسته‌بندی
              </label>
              <input
                type="text"
                value={form.activityType}
                onChange={(e) => setForm((p) => ({ ...p, activityType: e.target.value }))}
                placeholder="فرهنگی، عمرانی، تأمین، خدمات..."
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                شیوه پایش
              </label>
              <select
                value={form.trackingMode}
                onChange={(e) => {
                  const nextMode = e.target.value as CostControlTrackingMode;
                  setForm((p) => ({
                    ...p,
                    trackingMode: nextMode,
                    unit:
                      nextMode === 'lump-sum'
                        ? 'مقطوع'
                        : nextMode === 'milestone'
                          ? 'مرحله'
                          : p.unit === 'مقطوع' || p.unit === 'مرحله'
                            ? 'عدد'
                            : p.unit,
                  }));
                }}
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              >
                <option value="quantity">مقدارمحور (تعداد × قیمت واحد)</option>
                <option value="lump-sum">مبلغ مقطوع</option>
                <option value="milestone">مرحله‌محور</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                واحد اندازه‌گیری
              </label>
              <input
                type="text"
                list="topic-unit-datalist"
                value={form.unit}
                onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}
                placeholder="عدد، جلد، ساعت، مترمربع..."
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
              <datalist id="topic-unit-datalist">
                {COMMON_MEASUREMENT_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
                <option value="مقطوع" />
                <option value="مرحله" />
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                وضعیت موضوع
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm((p) => ({ ...p, status: e.target.value as CostControlItemStatus }))
                }
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              >
                {ITEM_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                مقدار / تعداد اولیه ({form.unit || 'واحد'})
              </label>
              <CleanNumericInput
                allowDecimal
                showWords={false}
                value={form.initialQuantity}
                onValueChange={(_, clean) => setForm((p) => ({ ...p, initialQuantity: clean }))}
                placeholder="اختیاری (مثلاً ۵۰۰)"
                ariaLabel="مقدار اولیه موضوع"
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                اعتبار / قیمت کل اولیه (ریال)
              </label>
              <MoneyInput
                unit="ریال"
                showNumericToman
                value={form.initialTotalCost}
                onValueChange={(_, clean) => setForm((p) => ({ ...p, initialTotalCost: clean }))}
                placeholder="مثلاً: ۵۰۰٬۰۰۰٬۰۰۰"
                ariaLabel="اعتبار یا قیمت کل اولیه (ریال)"
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
            </div>

            <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] px-3 py-2">
              <div className="text-[11px] font-medium text-[#64707D]">
                قیمت واحد اولیه (محاسبه خودکار)
              </div>
              <div className="mt-1 text-sm font-bold tabular-nums text-[#1D3250]">
                {previewInitUnitCost !== null
                  ? formatRialFaSigned(previewInitUnitCost)
                  : form.trackingMode === 'quantity'
                    ? 'نیازمند مقدار و اعتبار اولیه'
                    : 'غیرقابل اعمال در این شیوه'}
              </div>
              {previewInitUnitCost !== null && (
                <div className="mt-0.5 text-[11px] font-semibold text-[#2D6A4F] tabular-nums">
                  معادل: {formatTomanNumericFromRial(previewInitUnitCost)}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                مسئول پیگیری
              </label>
              <input
                type="text"
                value={form.responsibleName}
                onChange={(e) => setForm((p) => ({ ...p, responsibleName: e.target.value }))}
                placeholder="نام مسئول موضوع"
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                مجری / پیمانکار موضوع
              </label>
              <input
                type="text"
                value={form.executorName}
                onChange={(e) => setForm((p) => ({ ...p, executorName: e.target.value }))}
                placeholder="نام مجری"
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                درصد پیشرفت اجرایی مستقل: {toPersianDigits(form.executionProgress)}٪
              </label>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.max(0, Math.min(100, Number(form.executionProgress) || 0))}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, executionProgress: e.target.value }))
                  }
                  className="flex-1 accent-[#243B5A]"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.executionProgress}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, executionProgress: e.target.value }))
                  }
                  className="w-16 rounded-lg border border-[#D7D2C6] px-2 py-1 text-center text-xs tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                تاریخ شروع برنامه‌ریزی‌شده
              </label>
              <JalaliDateInput
                ariaLabel="تاریخ شروع برنامه‌ریزی‌شده"
                value={form.expectedStartDate}
                onChange={(val) => setForm((p) => ({ ...p, expectedStartDate: val }))}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                تاریخ پایان برنامه‌ریزی‌شده
              </label>
              <JalaliDateInput
                ariaLabel="تاریخ پایان برنامه‌ریزی‌شده"
                value={form.expectedEndDate}
                onChange={(val) => setForm((p) => ({ ...p, expectedEndDate: val }))}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#334155]">
                  ستون آزاد ۱ دستورکار
                </label>
                <input
                  type="text"
                  value={form.freeField1Label}
                  onChange={(e) => setForm((p) => ({ ...p, freeField1Label: e.target.value }))}
                  className="w-full rounded-lg border border-[#D7D2C6] px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#334155]">
                  ستون آزاد ۲ دستورکار
                </label>
                <input
                  type="text"
                  value={form.freeField2Label}
                  onChange={(e) => setForm((p) => ({ ...p, freeField2Label: e.target.value }))}
                  className="w-full rounded-lg border border-[#D7D2C6] px-2.5 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                توضیحات فنی و آنالیز برآورد
              </label>
              <textarea
                rows={3}
                value={form.analysisNote}
                onChange={(e) => setForm((p) => ({ ...p, analysisNote: e.target.value }))}
                placeholder="شرح مشخصات فنی، مبنای برآورد یا جزئیات اجرایی..."
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                توضیحات مدیریتی و یادداشت‌ها
              </label>
              <textarea
                rows={3}
                value={form.managementNote}
                onChange={(e) => setForm((p) => ({ ...p, managementNote: e.target.value }))}
                placeholder="ملاحظات مدیریتی، ریسک‌ها یا توضیحات کنترلی..."
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
          </div>

          {/* Linked stages / documents / attachments */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
              <div className="mb-2 text-xs font-semibold text-[#334155]">
                مراحل اجرایی مرتبط ({toPersianDigits(form.linkedStageIds.length)})
              </div>
              <div className="max-h-36 space-y-1.5 overflow-y-auto pl-1">
                {project.stages.length === 0 ? (
                  <div className="text-xs text-[#64707D]">مرحله‌ای ثبت نشده است.</div>
                ) : (
                  project.stages.map((st) => (
                    <label
                      key={st.id}
                      className="flex cursor-pointer items-center gap-2 text-xs text-[#334155]"
                    >
                      <input
                        type="checkbox"
                        checked={form.linkedStageIds.includes(st.id)}
                        onChange={() => handleToggleId('linkedStageIds', st.id)}
                        className="accent-[#243B5A]"
                      />
                      <span className="truncate">{st.title}</span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
              <div className="mb-2 text-xs font-semibold text-[#334155]">
                مکاتبات و اسناد مرتبط ({toPersianDigits(form.linkedDocumentIds.length)})
              </div>
              <div className="max-h-36 space-y-1.5 overflow-y-auto pl-1">
                {projectDocs.length === 0 ? (
                  <div className="text-xs text-[#64707D]">سندی برای این پروژه ثبت نشده است.</div>
                ) : (
                  projectDocs.map((doc) => (
                    <label
                      key={doc.id}
                      className="flex cursor-pointer items-center gap-2 text-xs text-[#334155]"
                    >
                      <input
                        type="checkbox"
                        checked={form.linkedDocumentIds.includes(doc.id)}
                        onChange={() => handleToggleId('linkedDocumentIds', doc.id)}
                        className="accent-[#243B5A]"
                      />
                      <span className="truncate">
                        {doc.documentNumber ? `${doc.documentNumber} — ` : ''}
                        {doc.subject}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
              <div className="mb-2 text-xs font-semibold text-[#334155]">
                پیوست‌های مرتبط ({toPersianDigits(form.linkedAttachmentIds.length)})
              </div>
              <div className="max-h-36 space-y-1.5 overflow-y-auto pl-1">
                {projectAttachments.length === 0 ? (
                  <div className="text-xs text-[#64707D]">پیوستی موجود نیست.</div>
                ) : (
                  projectAttachments.map((att) => (
                    <label
                      key={att.id}
                      className="flex cursor-pointer items-center gap-2 text-xs text-[#334155]"
                    >
                      <input
                        type="checkbox"
                        checked={form.linkedAttachmentIds.includes(att.id)}
                        onChange={() => handleToggleId('linkedAttachmentIds', att.id)}
                        className="accent-[#243B5A]"
                      />
                      <span className="truncate">{att.fileName}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#ECE7DD] pt-4">
            <button
              type="button"
              onClick={() =>
                requestGuardedCancel(() => {
                  formSnapshotRef.current = '';
                  setViewMode(selectedTopicId && editingTopicId ? 'detail' : 'list');
                })
              }
              className="rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#425264] hover:bg-[#F2EEE6]"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D3250] disabled:opacity-60"
            >
              {saving ? 'در حال ذخیره...' : editingTopicId ? 'ذخیره تغییرات موضوع' : 'ثبت موضوع جدید'}
            </button>
          </div>
        </form>
      )}

      {/* VIEW: DEDICATED DETAIL PAGE */}
      {viewMode === 'detail' && selectedMetric && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#ECE7DD] pb-4">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-[#243B5A] hover:underline"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  بازگشت به فهرست موضوعات و فعالیت‌ها
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-[#1F2933]">
                    {selectedMetric.item.title}
                  </h3>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${itemStatusBadgeClass(selectedMetric.statusLabel)}`}
                  >
                    {selectedMetric.statusLabel}
                  </span>
                  <span className="rounded-md border border-[#E3DDD1] bg-[#FBF9F5] px-2 py-0.5 text-xs text-[#526071]">
                    {getTrackingModeLabel(selectedMetric.trackingMode)} · {selectedMetric.unitLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#64707D]">
                  شناسه سیستمی: <span className="font-mono">{selectedMetric.item.id}</span>
                  {selectedMetric.item.activityType ? ` · نوع فعالیت: ${selectedMetric.item.activityType}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onCreateWorkOrderForTopic && (
                  <button
                    type="button"
                    onClick={() => onCreateWorkOrderForTopic(selectedMetric.item.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#23543E]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    ثبت دستورکار مرتبط
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEditForm(selectedMetric.item)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#F6F2EA]"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  ویرایش
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleArchive(selectedMetric.item)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#526071] hover:bg-[#F6F2EA]"
                >
                  {selectedMetric.item.archived ? (
                    <>
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      فعال‌سازی مجدد
                    </>
                  ) : (
                    <>
                      <Archive className="h-3.5 w-3.5" />
                      بایگانی
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(selectedMetric.item)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] px-3 py-1.5 text-xs font-medium text-[#8E2C2C] hover:bg-[#FBE2E2]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  حذف
                </button>
              </div>
            </div>

            {/* Progress independence bar */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] p-3">
                <div className="flex items-center justify-between text-xs font-semibold text-[#1D3250]">
                  <span>پیشرفت اجرایی مستقل موضوع</span>
                  <span className="tabular-nums">{formatPercentFa(selectedMetric.executionProgress, 0)}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/80">
                  <div
                    className="h-full rounded-full bg-[#243B5A]"
                    style={{ width: `${Math.min(100, selectedMetric.executionProgress)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-[#526071]">
                  مستقل از پیشرفت مراحل ۱۸گانه و هزینه مصرف‌شده
                </p>
              </div>
              <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
                <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
                  <span>درصد مصرف واقعی تأییدشده</span>
                  <span
                    className={`tabular-nums ${
                      actualCostConsumedPercent !== null &&
                      actualCostConsumedPercent > 100
                        ? 'text-[#9E3B3B]'
                        : 'text-[#2D6A4F]'
                    }`}
                  >
                    {formatPercentFa(actualCostConsumedPercent)}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8E2D7]">
                  <div
                    className={`h-full rounded-full ${
                      actualCostConsumedPercent !== null &&
                      actualCostConsumedPercent > 100
                        ? 'bg-[#9E3B3B]'
                        : 'bg-[#2D6A4F]'
                    }`}
                    style={{
                      width: `${Math.max(0, Math.min(100, actualCostConsumedPercent ?? 0))}%`,
                    }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-[#64707D]">
                  کارکرد تأییدشده: {formatRialFaSigned(actualConsumedCost)}
                </p>
              </div>
              <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
                <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
                  <span>مانده اعتبار پس از کارکرد تأییدشده</span>
                  <span
                    className={`tabular-nums ${
                      actualRemainingCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'
                    }`}
                  >
                    {formatRialFaSigned(actualRemainingCost)}
                  </span>
                </div>
                <p className="mt-2 text-[11px] text-[#64707D]">
                  اعتبار اولیه: {formatRialFaSigned(selectedMetric.initialTotalCost)}
                </p>
                {selectedMetric.trackingMode === 'quantity' && (
                  <p className="mt-0.5 text-[11px] text-[#64707D]">
                    مانده مقداری پس از کارکرد تأییدشده: {formatNumberFaSigned(actualRemainingQuantity, 2)} {selectedMetric.unitLabel}
                  </p>
                )}
              </div>
            </div>

            {/* 8 Source-Derived Financial Indicators (Read-only, zero duplicate manual entry) */}
            {(() => {
              const execSummary = computeProjectExecutionSummary(
                project.id,
                ledger.items,
                ledger.workOrders,
                ledger.executionReports ?? []
              );
              const tExec = execSummary.byTopic[selectedMetric.item.id] ?? {
                recordedAmount: 0,
                approvedAmount: 0,
                recordedQuantity: 0,
                approvedQuantity: 0,
                linkedStatementIds: [] as string[],
              };
              const finLedger = calculateProjectFinancialLedger(
                project,
                undefined,
                projectStatements ?? [],
                projectPayments ?? [],
                []
              );
              const linkedStEntries = finLedger.statementLedgers.filter((e) =>
                tExec.linkedStatementIds.includes(e.statement.id)
              );
              const linkedSubmittedSt = linkedStEntries.reduce(
                (s, e) => s + Number(e.statement.currentStatementAmount ?? e.cumulativeAmount ?? 0),
                0
              );
              const linkedApprovedSt = linkedStEntries
                .filter((e) => e.isApprovedPayable)
                .reduce((s, e) => s + e.netPayableAmount, 0);
              const pendingExecAmount = Math.max(0, tExec.recordedAmount - tExec.approvedAmount);
              const topicExpenseEntry = computeProjectExpenseTotals(ledger).byTopic[
                selectedMetric.item.id
              ] ?? { totalAmountRial: 0, docsCount: 0 };
              const remainingAfterExpenses =
                selectedMetric.initialTotalCost - topicExpenseEntry.totalAmountRial;
              return (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs tabular-nums">
                    <div className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-2.5">
                      <div className="text-[10.5px] text-[#64707D]">برآورد / اعتبار اولیه موضوع</div>
                      <div className="mt-0.5 font-bold text-[#1D3250]">{formatRialFaSigned(selectedMetric.initialTotalCost)}</div>
                    </div>
                    <div className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-2.5">
                      <div className="text-[10.5px] text-[#64707D]">تعهد دستورکارهای مرتبط</div>
                      <div className="mt-0.5 font-bold text-[#1D3250]">{formatRialFaSigned(selectedMetric.consumedTotalCost)}</div>
                    </div>
                    <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-2.5 sm:col-span-2">
                      <div className="text-[10.5px] text-[#1E4D38]">
                        کارکرد تأییدشده فنی (ثبت کارکرد مسئول فنی = تأیید فنی)
                      </div>
                      <div className="mt-0.5 font-bold text-[#1E4D38]">{formatRialFaSigned(tExec.approvedAmount)}</div>
                      {pendingExecAmount > 0 && (
                        <div className="mt-0.5 text-[10px] text-[#7A520D]">
                          سوابق در انتظار تأیید / پیش‌نویس قدیمی: {formatRialFaSigned(pendingExecAmount)}
                        </div>
                      )}
                    </div>
                    <div className="rounded-lg border border-[#E6C7A8] bg-[#FDF6EE] p-2.5">
                      <div className="text-[10.5px] text-[#7A4B16]">
                        هزینه واقعی اسناد مرتبط ({toPersianDigits(topicExpenseEntry.docsCount)} سند)
                      </div>
                      <div className="mt-0.5 font-bold text-[#7A4B16]">
                        {formatRialFaSigned(topicExpenseEntry.totalAmountRial)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#E3DDD1] bg-white p-2.5">
                      <div className="text-[10.5px] text-[#64707D]">صورت‌وضعیت ارائه‌شده مرتبط</div>
                      <div className="mt-0.5 font-bold text-[#1F2933]">{formatRialFaSigned(linkedSubmittedSt)}</div>
                    </div>
                    <div className="rounded-lg border border-[#E3DDD1] bg-white p-2.5">
                      <div className="text-[10.5px] text-[#64707D]">صورت‌وضعیت تأییدشده مرتبط</div>
                      <div className="mt-0.5 font-bold text-[#1E4D38]">{formatRialFaSigned(linkedApprovedSt)}</div>
                    </div>
                    <div className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-2.5 sm:col-span-2">
                      <div className="text-[10.5px] text-[#64707D]">مانده برآورد موضوع (برآورد − هزینه واقعی اسناد)</div>
                      <div className={`mt-0.5 font-bold ${remainingAfterExpenses < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'}`}>
                        {formatRialFaSigned(remainingAfterExpenses)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-2.5 sm:col-span-2">
                      <div className="text-[10.5px] text-[#64707D]">مانده برآورد نسبت به کارکرد تأییدشده (مرجع)</div>
                      <div className={`mt-0.5 font-bold ${actualRemainingCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'}`}>
                        {formatRialFaSigned(actualRemainingCost)}
                      </div>
                    </div>
                  </div>
                  <p className="text-[10.5px] text-[#64707D]">
                    یادداشت: برآورد موضوع یک شاخص کنترلی است و بودجه موازی پروژه محسوب نمی‌شود. مبنای مانده بودجه پروژه «بودجه مصوب − مصرف مؤثر (بدون دوباره‌شماری کارکرد تأییدشده و اسناد هزینه فعال)» است.
                  </p>
                </div>
              );
            })()}

            {/* Metadata + Charts */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2 grid grid-cols-2 gap-3 rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-4 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] text-[#64707D]">مسئول پیگیری</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#1F2933]">
                    {selectedMetric.item.responsibleName || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64707D]">مجری</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#1F2933]">
                    {selectedMetric.item.executorName || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64707D]">قیمت واحد اولیه</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[#1F2933]">
                    {formatRialFaSigned(selectedMetric.initialUnitCost)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64707D]">شروع برنامه‌ریزی</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#1F2933]">
                    {selectedMetric.item.expectedStartDate
                      ? formatJalaliDate(selectedMetric.item.expectedStartDate)
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64707D]">پایان برنامه‌ریزی</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#1F2933]">
                    {selectedMetric.item.expectedEndDate
                      ? formatJalaliDate(selectedMetric.item.expectedEndDate)
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64707D]">دستورکارهای مرتبط</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[#1F2933]">
                    {toPersianDigits(selectedMetric.workOrders.length)} مورد
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-3 border-t border-[#E6E0D5] pt-2.5">
                  <div className="text-[11px] text-[#64707D]">توضیحات فنی و آنالیز</div>
                  <div className="mt-0.5 text-xs leading-6 text-[#334155]">
                    {selectedMetric.item.analysisNote || 'ثبت نشده است.'}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <div className="text-[11px] text-[#64707D]">توضیحات مدیریتی</div>
                  <div className="mt-0.5 text-xs leading-6 text-[#334155]">
                    {selectedMetric.item.managementNote || 'ثبت نشده است.'}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <CostControlDonutChart
                  title="نمودار کارکرد واقعی و مانده اعتبار"
                  unit="rial"
                  size="sm"
                  consumedLabel={
                    selectedTopicActual?.needsOverlapReview
                      ? 'مقدار مبنای تأییدشده (هم‌پوشانی نامشخص)'
                      : (selectedTopicActual?.expenseDocsAmountRial ?? 0) > 0
                        ? 'مصرف مؤثر (بدون دوباره‌شماری)'
                        : 'کارکرد تأییدشده (مصرف واقعی)'
                  }
                  remainingLabel={
                    selectedTopicActual?.needsOverlapReview
                      ? 'مانده نهایی: نامشخص؛ نیازمند بررسی'
                      : 'مانده اعتبار موضوع'
                  }
                  centerLabel={
                    selectedTopicActual?.needsOverlapReview
                      ? 'نیازمند بررسی هم‌پوشانی'
                      : 'درصد مصرف واقعی'
                  }
                  warningBadgeText={
                    selectedTopicActual?.needsOverlapReview
                      ? 'نامشخص؛ نیازمند بررسی هم‌پوشانی'
                      : undefined
                  }
                  initialTotal={selectedMetric.initialTotalCost}
                  consumed={actualConsumedCost}
                  remaining={actualRemainingCost}
                  consumedPercent={
                    selectedTopicActual?.needsOverlapReview ? null : actualCostConsumedPercent
                  }
                  remainingPercent={
                    selectedTopicActual?.needsOverlapReview
                      ? null
                      : selectedMetric.initialTotalCost > 0
                        ? (actualRemainingCost / selectedMetric.initialTotalCost) * 100
                        : null
                  }
                  formulaNote={
                    selectedTopicActual?.needsOverlapReview
                      ? `وضعیت مصرف نهایی: نامشخص؛ نیازمند بررسی. بازه محتمل مصرف مؤثر: ${formatRialFaSigned(selectedTopicActual.minPossibleConsumedRial ?? selectedTopicActual.effectiveConsumedAmountRial)} تا ${formatRialFaSigned(selectedTopicActual.maxPossibleConsumedRial ?? selectedTopicActual.effectiveConsumedAmountRial)} | مبلغ مبهم: ${formatRialFaSigned(selectedTopicActual.ambiguousWoExpensesRial ?? 0)}`
                      : undefined
                  }
                />
                {selectedMetric.trackingMode === 'quantity' &&
                  selectedMetric.initialQuantity > 0 && (
                    <CostControlDonutChart
                      title={`نمودار کارکرد تأییدشده مقداری (${selectedMetric.unitLabel})`}
                      unit="qty"
                      size="sm"
                      consumedLabel="کارکرد تأییدشده"
                      remainingLabel="مانده موضوع"
                      centerLabel="درصد کارکرد تأییدشده"
                      initialTotal={selectedMetric.initialQuantity}
                      consumed={actualConsumedQuantity}
                      remaining={actualRemainingQuantity}
                      consumedPercent={actualQtyConsumedPercent}
                      remainingPercent={
                        selectedMetric.initialQuantity > 0
                          ? (actualRemainingQuantity / selectedMetric.initialQuantity) * 100
                          : null
                      }
                    />
                  )}
              </div>
            </div>

            {/* Warnings */}
            {selectedMetric.warnings.length > 0 && (
              <div className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#785616]">
                  <AlertTriangle className="h-4 w-4" />
                  هشدارها و کنترل‌های مغایرت این موضوع
                </div>
                {selectedMetric.warnings.map((w) => (
                  <div key={w.id} className="text-xs text-[#6B4E16]">
                    • {w.message}
                  </div>
                ))}
              </div>
            )}

            {/* Single-topic exports */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE7DD] pt-3">
              <span className="text-xs font-semibold text-[#526071]">
                خروجی اختصاصی این موضوع:
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => void handleExportSingleTopic('xlsx')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-3 py-1.5 text-xs font-semibold text-[#1E4D38] hover:bg-[#DFEFE5]"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  اکسل
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => void handleExportSingleTopic('docx')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-3 py-1.5 text-xs font-semibold text-[#1D3250] hover:bg-[#E0EAF5]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  ورد
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => void handleExportSingleTopic('pdf')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] px-3 py-1.5 text-xs font-semibold text-[#8E2C2C] hover:bg-[#FBE2E2]"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  PDF
                </button>
              </div>
            </div>
          </div>

          {/* Linked Work Orders Table (exact allocated share!) */}
          <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="flex items-center gap-1.5 text-sm font-bold text-[#1F2933]">
                  <ClipboardList className="h-4 w-4 text-[#243B5A]" />
                  دستورکارهای مرتبط با این موضوع ({toPersianDigits(selectedMetric.workOrders.length)})
                </h4>
                <p className="text-[11px] text-[#64707D]">
                  در دستورکارهای مشترک بین چند موضوع، تنها سهم تخصیص‌یافته به همین موضوع در جمع هزینه لحاظ می‌شود (جلوگیری از دوباره‌شماری).
                </p>
              </div>
            </div>

            {selectedMetric.workOrders.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#D7D2C6] bg-[#FBF9F5] py-6 text-center text-xs text-[#64707D]">
                هنوز دستورکاری به این موضوع متصل نشده است.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                      <th className="px-3 py-2 font-semibold">شماره داخلی / نامه</th>
                      <th className="px-3 py-2 font-semibold">عنوان / مناسبت</th>
                      <th className="px-3 py-2 font-semibold">تاریخ</th>
                      <th className="px-3 py-2 font-semibold">وضعیت</th>
                      <th className="px-3 py-2 font-semibold">کل مبلغ دستورکار</th>
                      <th className="px-3 py-2 font-semibold">سهم این موضوع</th>
                      <th className="px-3 py-2 font-semibold">مقدار سهم</th>
                      <th className="px-3 py-2 font-semibold">جزئیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7DD]">
                    {selectedMetric.workOrders.map((wo) => {
                      const alloc = computeWorkOrderAllocationForTopic(
                        wo,
                        selectedMetric.item.id,
                        validItemIds
                      );
                      const st = getEffectiveWorkOrderStatus(wo);
                      return (
                        <tr key={wo.id} className="hover:bg-[#FBF9F5]">
                          <td className="px-3 py-2 font-medium text-[#1F2933]">
                            {wo.internalNumber ? `${wo.internalNumber} / ` : ''}
                            {wo.letterNumber || 'بدون شماره'}
                          </td>
                          <td className="px-3 py-2 text-[#334155]">
                            {wo.title || wo.occasion || '—'}
                          </td>
                          <td className="px-3 py-2 text-[#526071]">
                            {wo.orderDate ? formatJalaliDate(wo.orderDate) : '—'}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                                st === 'لغوشده'
                                  ? 'border-[#E4B8B8] bg-[#FDF1F1] text-[#8E2C2C]'
                                  : 'border-[#E3DDD1] bg-[#FBF9F5] text-[#425264]'
                              }`}
                            >
                              {st}
                            </span>
                          </td>
                          <td className="px-3 py-2 tabular-nums text-[#526071]">
                            {formatRialFaSigned(wo.totalCost)}
                          </td>
                          <td className="px-3 py-2 tabular-nums font-semibold text-[#1D3250]">
                            {formatRialFaSigned(alloc.allocatedCost)}
                            <span className="mr-1 text-[10px] font-normal text-[#64707D]">
                              ({formatPercentFa(alloc.sharePercent, 0)})
                            </span>
                          </td>
                          <td className="px-3 py-2 tabular-nums text-[#334155]">
                            {formatNumberFaSigned(alloc.allocatedQty, 2)} {selectedMetric.unitLabel}
                          </td>
                          <td className="px-3 py-2">
                            {onOpenWorkOrderDetail && (
                              <button
                                type="button"
                                onClick={() => onOpenWorkOrderDetail(wo.id)}
                                className="inline-flex items-center gap-1 rounded border border-[#CAD6E6] bg-[#EEF3F9] px-2 py-1 text-[11px] font-semibold text-[#1D3250] hover:bg-[#E0EAF5]"
                              >
                                <Eye className="h-3 w-3" />
                                مشاهده
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Linked Stages, Docs, Attachments */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 space-y-2">
              <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#1F2933]">
                <Layers className="h-3.5 w-3.5 text-[#243B5A]" />
                مراحل مرتبط ({toPersianDigits((selectedMetric.item.linkedStageIds ?? []).length)})
              </h4>
              {(selectedMetric.item.linkedStageIds ?? []).length === 0 ? (
                <p className="text-xs text-[#64707D]">مرحله‌ای متصل نشده است.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-[#334155]">
                  {(selectedMetric.item.linkedStageIds ?? []).map((id) => (
                    <li key={id} className="rounded bg-[#FBF9F5] px-2.5 py-1.5">
                      {stageTitleMap.get(id) || id}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 space-y-2">
              <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#1F2933]">
                <FileText className="h-3.5 w-3.5 text-[#243B5A]" />
                مکاتبات مرتبط ({toPersianDigits((selectedMetric.item.linkedDocumentIds ?? []).length)})
              </h4>
              {(selectedMetric.item.linkedDocumentIds ?? []).length === 0 ? (
                <p className="text-xs text-[#64707D]">سندی متصل نشده است.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-[#334155]">
                  {(selectedMetric.item.linkedDocumentIds ?? []).map((id) => {
                    const doc = docMap.get(id);
                    return (
                      <li key={id} className="rounded bg-[#FBF9F5] px-2.5 py-1.5">
                        {doc
                          ? `${doc.documentNumber ? `${doc.documentNumber} — ` : ''}${doc.subject}`
                          : id}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 space-y-2">
              <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#1F2933]">
                <Paperclip className="h-3.5 w-3.5 text-[#243B5A]" />
                پیوست‌ها ({toPersianDigits((selectedMetric.item.linkedAttachmentIds ?? []).length)})
              </h4>
              {(selectedMetric.item.linkedAttachmentIds ?? []).length === 0 ? (
                <p className="text-xs text-[#64707D]">پیوستی متصل نشده است.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-[#334155]">
                  {(selectedMetric.item.linkedAttachmentIds ?? []).map((id) => {
                    const att = attachmentMap.get(id);
                    return (
                      <li
                        key={id}
                        className="flex items-center justify-between gap-2 rounded bg-[#FBF9F5] px-2.5 py-1.5"
                      >
                        <span className="truncate">{att ? att.fileName : id}</span>
                        {att && onPreviewAttachment && (
                          <button
                            type="button"
                            onClick={() => onPreviewAttachment(att)}
                            className="shrink-0 text-[11px] font-semibold text-[#243B5A] hover:underline"
                          >
                            مشاهده
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Change History */}
          <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 space-y-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#1F2933]">
              <History className="h-3.5 w-3.5 text-[#243B5A]" />
              تاریخچه تغییرات موضوع
            </h4>
            {(selectedMetric.item.changeHistory ?? []).length === 0 ? (
              <p className="text-xs text-[#64707D]">هنوز تاریخچه‌ای ثبت نشده است.</p>
            ) : (
              <div className="space-y-1.5">
                {(selectedMetric.item.changeHistory ?? []).map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FBF9F5] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#1D3250]">{h.action}: </span>
                      <span className="text-[#425264]">{h.summary}</span>
                    </div>
                    <span className="text-[11px] text-[#64707D]">
                      {formatJalaliDateTime(h.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW: LIST */}
      {viewMode === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 shadow-xs">
            <h3 className="text-base font-bold text-[#1F2933]">
              دفتر موضوعات و فعالیت‌های پروژه
            </h3>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D3250]"
            >
              <Plus className="h-4 w-4" />
              ثبت موضوع جدید
            </button>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3">
              <div className="text-[11px] text-[#64707D]">کل موضوعات</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[#1F2933]">
                {toPersianDigits(summary.totalItemsCount)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3">
              <div className="text-[11px] text-[#64707D]">فعال / تکمیل‌شده</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[#1D3250]">
                {toPersianDigits(summary.activeItemsCount)}
                <span className="mr-1 text-xs font-normal text-[#2D6A4F]">
                  ({toPersianDigits(summary.completedItemsCount)} تکمیل)
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3">
              <div className="text-[11px] text-[#64707D]">بدون دستورکار</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[#785616]">
                {toPersianDigits(noWoTopicsCount)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3">
              <div className="text-[11px] text-[#64707D]">اعتبار اولیه موضوعات</div>
              <div className="mt-1 text-sm font-bold tabular-nums text-[#1F2933]">
                {formatRialFaSigned(summary.totalInitialCost)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3">
              <div className="text-[11px] text-[#64707D]">مبلغ دستورکارهای مرتبط (تعهد)</div>
              <div className="mt-1 text-sm font-bold tabular-nums text-[#1D3250]">
                {formatRialFaSigned(summary.totalConsumedCost)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3">
              <div className="text-[11px] text-[#64707D]">مانده اعتبار پس از تعهد دستورکارها</div>
              <div
                className={`mt-1 text-sm font-bold tabular-nums ${
                  summary.totalRemainingCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'
                }`}
              >
                {formatRialFaSigned(summary.totalRemainingCost)}
              </div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E3DDD1] bg-[#FBF9F5] p-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#64707D]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجو در عنوان، واحد، مسئول، مجری..."
                className="w-full rounded-lg border border-[#D7D2C6] bg-white py-1.5 pr-8 pl-7 text-xs text-[#1F2933] focus:border-[#243B5A] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2 top-2 text-[#64707D] hover:text-[#1F2933]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="rounded-lg border border-[#D7D2C6] bg-white px-2.5 py-1.5 text-xs text-[#334155]"
            >
              <option value="ALL">همه شیوه‌های پایش</option>
              <option value="quantity">مقدارمحور</option>
              <option value="lump-sum">مبلغ مقطوع</option>
              <option value="milestone">مرحله‌محور</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-[#D7D2C6] bg-white px-2.5 py-1.5 text-xs text-[#334155]"
            >
              <option value="ALL">همه وضعیت‌ها</option>
              {ITEM_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 px-2 text-xs text-[#526071]">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="accent-[#243B5A]"
              />
              نمایش بایگانی ({toPersianDigits(summary.archivedItemsCount)})
            </label>
          </div>

          {/* Topics Table */}
          <div className="overflow-hidden rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] shadow-xs">
            {filteredMetrics.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm font-medium text-[#526071]">
                  {summary.totalItemsCount === 0
                    ? 'هنوز موضوع یا فعالیتی برای این پروژه ثبت نشده است.'
                    : 'موضوعی با فیلترهای انتخاب‌شده پیدا نشد.'}
                </p>
                <p className="text-xs text-[#64707D]">
                  می‌توانید موضوعات را اینجا ثبت کنید و همچنین بدون نیاز به موضوع، مستقیم در بخش «دستورکارها» دستورکار مستقل بسازید.
                </p>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D3250]"
                >
                  <Plus className="h-4 w-4" />
                  ثبت اولین موضوع
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                      <th className="px-3 py-2.5 font-semibold">#</th>
                      <th className="px-3 py-2.5 font-semibold">عنوان موضوع / فعالیت</th>
                      <th className="px-3 py-2.5 font-semibold">پایش / واحد</th>
                      <th className="px-3 py-2.5 font-semibold">پیشرفت اجرایی</th>
                      <th className="px-3 py-2.5 font-semibold">اعتبار اولیه</th>
                      <th className="px-3 py-2.5 font-semibold">مبلغ دستورکارهای مرتبط</th>
                      <th className="px-3 py-2.5 font-semibold">مانده پس از تعهد</th>
                      <th className="px-3 py-2.5 font-semibold">دستورکار</th>
                      <th className="px-3 py-2.5 font-semibold">وضعیت</th>
                      <th className="px-3 py-2.5 font-semibold">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7DD]">
                    {filteredMetrics.map((m, idx) => (
                      <tr key={m.item.id} className="hover:bg-[#FBF9F5]">
                        <td className="px-3 py-2.5 tabular-nums text-[#64707D]">
                          {toPersianDigits(idx + 1)}
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => openDetail(m.item.id)}
                            className="text-right font-semibold text-[#1D3250] hover:underline"
                          >
                            {m.item.title}
                          </button>
                          {(m.item.activityType || m.item.responsibleName) && (
                            <div className="mt-0.5 text-[11px] text-[#64707D]">
                              {[m.item.activityType, m.item.responsibleName]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-[#526071]">
                          <div>{getTrackingModeLabel(m.trackingMode)}</div>
                          <div className="text-[11px] text-[#64707D]">{m.unitLabel}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#E8E2D7]">
                              <div
                                className="h-full rounded-full bg-[#243B5A]"
                                style={{ width: `${Math.min(100, m.executionProgress)}%` }}
                              />
                            </div>
                            <span className="tabular-nums font-medium text-[#1F2933]">
                              {formatPercentFa(m.executionProgress, 0)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[#334155]">
                          {formatRialFaSigned(m.initialTotalCost)}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[#1D3250]">
                          {formatRialFaSigned(m.consumedTotalCost)}
                        </td>
                        <td
                          className={`px-3 py-2.5 tabular-nums font-semibold ${
                            m.remainingTotalCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'
                          }`}
                        >
                          {formatRialFaSigned(m.remainingTotalCost)}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[#425264]">
                          {toPersianDigits(m.workOrders.length)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${itemStatusBadgeClass(m.statusLabel)}`}
                          >
                            {m.statusLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openDetail(m.item.id)}
                              title="مشاهده جزئیات موضوع"
                              className="rounded border border-[#CAD6E6] bg-[#EEF3F9] p-1.5 text-[#1D3250] hover:bg-[#E0EAF5]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditForm(m.item)}
                              title="ویرایش"
                              className="rounded border border-[#D7D2C6] bg-white p-1.5 text-[#425264] hover:bg-[#F2EEE6]"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(m.item)}
                              title="حذف"
                              className="rounded border border-[#E4B8B8] bg-[#FDF1F1] p-1.5 text-[#8E2C2C] hover:bg-[#FBE2E2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="حذف موضوع پروژه"
        message={
          deleteTarget
            ? `آیا از حذف موضوع «${deleteTarget.title}» اطمینان دارید؟ دستورکارهای متصل به این موضوع حذف نمی‌شوند و به‌صورت مستقل در دفتر دستورکارها حفظ خواهند شد.`
            : ''
        }
        confirmLabel="حذف موضوع"
        danger
        requireAcknowledge
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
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
            const ok = await executeSaveTopic();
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
    </div>
  );
};
