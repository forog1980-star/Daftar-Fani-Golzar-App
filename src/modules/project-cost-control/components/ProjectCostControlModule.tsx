import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  PieChart as PieChartIcon,
  Plus,
  Search,
  TableProperties,
  Trash2,
  X,
} from 'lucide-react';
import {
  ActionItem,
  ContractAmendment,
  DocumentItem,
  LetterheadConfig,
  ProjectStage,
} from '../../../types';
import { formatJalaliDate, generateId, todayIsoDate, toPersianDigits } from '../../../utils/format';
import { indexableDateText, matchesPersianSearch } from '../../../utils/searchEngine';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import {
  requestGlobalConfirm,
  runWithConfirmBypass,
} from '../../../utils/globalConfirm';
import {
  UnifiedExportMenuItem,
  UnifiedReportExportMenu,
} from '../../../components/common/UnifiedReportExportMenu';
import {
  calculateWorkOrderRowTotal,
  computeProjectCostControlSummary,
  createEmptyCostControlLedger,
  DEFAULT_FREE_FIELD_1_LABEL,
  DEFAULT_FREE_FIELD_2_LABEL,
  formatNumberFaSigned,
  formatPercentFa,
  formatRialFaSigned,
  getEffectiveTrackingMode,
  getEffectiveUnit,
  getTrackingModeLabel,
} from '../calculations';
import { computeTopicActualConsumptionSummary } from '../integratedWorkflow';
import { exportCostControlReport, ProjectControlExportContext } from '../exports';
import {
  COST_CONTROL_FALLBACK_KEY,
  COST_CONTROL_STORAGE_STATUS_EVENT,
  COST_CONTROL_UPDATED_EVENT,
  CostControlStorageStatus,
  getCostControlStorageStatus,
  loadProjectCostControlLedger,
  saveProjectCostControlLedger,
} from '../storage';
import {
  COMMON_MEASUREMENT_UNITS,
  CostControlExportFormat,
  CostControlExportScope,
  CostControlItem,
  CostControlItemStatus,
  CostControlSubTab,
  CostControlTrackingMode,
  CostControlWorkOrder,
  ProjectCostControlLedger,
  ProjectMetaForCostControl,
} from '../types';
import { CostControlDonutChart } from './CostControlDonutChart';

interface ProjectCostControlModuleProps {
  project: ProjectMetaForCostControl;
  letterhead: LetterheadConfig;
  searchQuery?: string;
  projectStages?: ProjectStage[];
  projectDocuments?: DocumentItem[];
  projectActions?: ActionItem[];
  projectAmendments?: ContractAmendment[];
  exportContext?: ProjectControlExportContext;
  externalRefreshKey?: number;
  onLedgerChange?: (ledger: ProjectCostControlLedger) => void;
}

type WorkOrderSortKey =
  | 'date-asc'
  | 'date-desc'
  | 'letter'
  | 'qty-desc'
  | 'unit-desc'
  | 'total-desc';

type WorkOrderFilterMode = 'all' | 'warnings' | 'negative';

function parseSignedNumericInput(raw: string): number | null {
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

export const ProjectCostControlModule: React.FC<ProjectCostControlModuleProps> = ({
  project,
  letterhead,
  searchQuery = '',
  projectStages = [],
  projectDocuments = [],
  projectAmendments = [],
  exportContext,
  externalRefreshKey = 0,
  onLedgerChange,
}) => {
  const [ledger, setLedger] = useState<ProjectCostControlLedger>(() =>
    createEmptyCostControlLedger(project.id)
  );
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<CostControlSubTab>('summary');
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [showArchivedItems, setShowArchivedItems] = useState(false);

  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [storageStatus, setStorageStatus] = useState<CostControlStorageStatus>(() =>
    getCostControlStorageStatus()
  );
  const [staleLedgerWarning, setStaleLedgerWarning] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const lastSavedRevisionRef = React.useRef<number>(0);
  const selfUpdatedAtRef = React.useRef<number>(0);

  // Item form state
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemTitle, setItemTitle] = useState('');
  const [itemAnalysis, setItemAnalysis] = useState('');
  const [itemInitQty, setItemInitQty] = useState('');
  const [itemInitCost, setItemInitCost] = useState('');
  const [itemNote, setItemNote] = useState('');
  const [itemFree1Label, setItemFree1Label] = useState(DEFAULT_FREE_FIELD_1_LABEL);
  const [itemFree2Label, setItemFree2Label] = useState(DEFAULT_FREE_FIELD_2_LABEL);
  const [itemUnit, setItemUnit] = useState('عدد');
  const [itemTrackingMode, setItemTrackingMode] = useState<CostControlTrackingMode>('quantity');
  const [itemProgress, setItemProgress] = useState('0');
  const [itemStatus, setItemStatus] = useState<CostControlItemStatus>('در حال انجام');

  // Work order form state
  const [editingWoId, setEditingWoId] = useState<string | null>(null);
  const [woLetter, setWoLetter] = useState('');
  const [woDate, setWoDate] = useState(todayIsoDate());
  const [woQty, setWoQty] = useState('');
  const [woUnitCost, setWoUnitCost] = useState('');
  const [woOccasion, setWoOccasion] = useState('');
  const [woFree1, setWoFree1] = useState('');
  const [woFree2, setWoFree2] = useState('');
  const [woLinkedStageId, setWoLinkedStageId] = useState('');
  const [woLinkedDocumentId, setWoLinkedDocumentId] = useState('');
  const [woLinkedAmendmentId, setWoLinkedAmendmentId] = useState('');
  const [woExecutorName, setWoExecutorName] = useState('');

  // Inline custom column label editor on Work Orders tab
  const [editingLabels, setEditingLabels] = useState(false);
  const [labelDraft1, setLabelDraft1] = useState(DEFAULT_FREE_FIELD_1_LABEL);
  const [labelDraft2, setLabelDraft2] = useState(DEFAULT_FREE_FIELD_2_LABEL);

  // Search / sort / filter state
  const [woSearch, setWoSearch] = useState('');
  const [woSort, setWoSort] = useState<WorkOrderSortKey>('date-desc');
  const [woFilter, setWoFilter] = useState<WorkOrderFilterMode>('all');
  const [summarySearch, setSummarySearch] = useState('');

  // Confirmation dialogs
  const [deleteWoTarget, setDeleteWoTarget] = useState<CostControlWorkOrder | null>(null);
  const [deleteItemTarget, setDeleteItemTarget] = useState<CostControlItem | null>(null);

  // Report & Export scope state
  const [reportItemId, setReportItemId] = useState<string>('');
  const [exportScope, setExportScope] = useState<CostControlExportScope>('full-project');
  const [showTopicDonutsInDash, setShowTopicDonutsInDash] = useState(false);

  // Strictly reload per-project ledger whenever project.id changes (Zero cross-project leakage!)
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLedger(createEmptyCostControlLedger(project.id));
    setSelectedItemId('');
    setReportItemId('');
    setEditingItemId(null);
    setItemFormOpen(false);
    setEditingWoId(null);
    setFeedback(null);

    void loadProjectCostControlLedger(project.id)
      .then((loaded) => {
        if (!active) return;
        lastSavedRevisionRef.current = loaded.revision ?? 0;
        setLedger(loaded);
        setStaleLedgerWarning(false);
        setStorageStatus(getCostControlStorageStatus());
        const firstActive = loaded.items.find((i) => !i.archived) ?? loaded.items[0];
        if (firstActive) {
          setSelectedItemId(firstActive.id);
          setReportItemId(firstActive.id);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setStorageStatus(getCostControlStorageStatus());
        setFeedback({
          tone: 'error',
          text: err instanceof Error ? err.message : 'خطا در بارگذاری دفتر کنترل هزینه.',
        });
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [project.id, externalRefreshKey, reloadTick]);

  // Listen for cross-tab / cross-view updates and storage mode changes
  useEffect(() => {
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId && detail.projectId !== project.id) return;
      if (Date.now() - selfUpdatedAtRef.current < 300) return;
      setStaleLedgerWarning(true);
    };
    const onStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<CostControlStorageStatus>).detail;
      setStorageStatus(detail ?? getCostControlStorageStatus());
    };
    const onStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key === COST_CONTROL_FALLBACK_KEY) {
        setStaleLedgerWarning(true);
      }
    };
    window.addEventListener(COST_CONTROL_UPDATED_EVENT, onUpdated);
    window.addEventListener(COST_CONTROL_STORAGE_STATUS_EVENT, onStatus);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(COST_CONTROL_UPDATED_EVENT, onUpdated);
      window.removeEventListener(COST_CONTROL_STORAGE_STATUS_EVENT, onStatus);
      window.removeEventListener('storage', onStorage);
    };
  }, [project.id]);

  const summary = useMemo(
    () => computeProjectCostControlSummary(project.id, ledger.items, ledger.workOrders),
    [project.id, ledger.items, ledger.workOrders]
  );

  const topicActual = useMemo(
    () => computeTopicActualConsumptionSummary(project.id, ledger),
    [project.id, ledger]
  );

  const selectedMetric = useMemo(
    () => summary.itemMetrics.find((m) => m.item.id === selectedItemId) ?? null,
    [summary.itemMetrics, selectedItemId]
  );

  const reportMetric = useMemo(
    () =>
      summary.itemMetrics.find((m) => m.item.id === (reportItemId || selectedItemId)) ?? null,
    [summary.itemMetrics, reportItemId, selectedItemId]
  );

  // Keep selected item synchronized if items list changes
  useEffect(() => {
    if (selectedItemId && summary.itemMetrics.some((m) => m.item.id === selectedItemId)) return;
    const first = summary.activeMetrics[0] ?? summary.itemMetrics[0];
    setSelectedItemId(first?.item.id ?? '');
  }, [selectedItemId, summary.activeMetrics, summary.itemMetrics]);

  useEffect(() => {
    if (!selectedMetric) return;
    setLabelDraft1(selectedMetric.item.freeField1Label || DEFAULT_FREE_FIELD_1_LABEL);
    setLabelDraft2(selectedMetric.item.freeField2Label || DEFAULT_FREE_FIELD_2_LABEL);
  }, [selectedMetric]);

  const persistLedger = useCallback(async (next: ProjectCostControlLedger): Promise<ProjectCostControlLedger | null> => {
    const baseRevision = ledger.revision ?? lastSavedRevisionRef.current ?? 0;
    const ok = await requestGlobalConfirm({
      kind: 'update',
      title: 'تأیید ثبت تغییرات کنترل هزینه',
      message: `آیا ذخیره این تغییرات در دفتر کنترل هزینه پروژه «${project.title}» را تأیید می‌کنید؟`,
    });
    if (!ok) return null;
    try {
      selfUpdatedAtRef.current = Date.now();
      const saved = await saveProjectCostControlLedger(
        {
          ...next,
          id: project.id,
          projectId: project.id,
        },
        { expectedRevision: baseRevision }
      );
      lastSavedRevisionRef.current = saved.revision ?? baseRevision + 1;
      setLedger(saved);
      setStaleLedgerWarning(false);
      setStorageStatus(getCostControlStorageStatus());
      onLedgerChange?.(saved);
      return saved;
    } catch (err) {
      setStorageStatus(getCostControlStorageStatus());
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی دفتر کنترل هزینه.',
      });
      throw err;
    }
  }, [project.id, project.title, ledger, onLedgerChange]);

  // Item CRUD
  const openNewItemForm = () => {
    setEditingItemId(null);
    setItemTitle('');
    setItemAnalysis('');
    setItemInitQty('');
    setItemInitCost('');
    setItemNote('');
    setItemFree1Label(DEFAULT_FREE_FIELD_1_LABEL);
    setItemFree2Label(DEFAULT_FREE_FIELD_2_LABEL);
    setItemUnit('عدد');
    setItemTrackingMode('quantity');
    setItemProgress('0');
    setItemStatus('در حال انجام');
    setItemFormOpen(true);
    setSubTab('items');
  };

  const openEditItemForm = (item: CostControlItem) => {
    setEditingItemId(item.id);
    setItemTitle(item.title);
    setItemAnalysis(item.analysisNote);
    setItemInitQty(item.initialQuantity === null ? '' : String(item.initialQuantity));
    setItemInitCost(item.initialTotalCost === null ? '' : String(item.initialTotalCost));
    setItemNote(item.managementNote);
    setItemFree1Label(item.freeField1Label || DEFAULT_FREE_FIELD_1_LABEL);
    setItemFree2Label(item.freeField2Label || DEFAULT_FREE_FIELD_2_LABEL);
    setItemUnit(getEffectiveUnit(item));
    setItemTrackingMode(getEffectiveTrackingMode(item));
    setItemProgress(String(item.executionProgress ?? 0));
    setItemStatus(item.status || 'در حال انجام');
    setItemFormOpen(true);
    setSubTab('items');
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = itemTitle.trim();
    if (!trimmedTitle) {
      setFeedback({ tone: 'error', text: 'وارد کردن عنوان موضوع الزامی است.' });
      return;
    }

    const parsedQty = parseSignedNumericInput(itemInitQty);
    const parsedCost = parseSignedNumericInput(itemInitCost);
    const now = new Date().toISOString();

    let nextItems: CostControlItem[];
    let focusId = editingItemId || '';

    const parsedProgress = Math.max(
      0,
      Math.min(100, parseSignedNumericInput(itemProgress) ?? 0)
    );
    const cleanedUnit = itemUnit.trim() || (itemTrackingMode === 'lump-sum' ? 'مقطوع' : itemTrackingMode === 'milestone' ? 'مرحله' : 'عدد');

    if (editingItemId) {
      nextItems = ledger.items.map((it) =>
        it.id === editingItemId
          ? {
              ...it,
              title: trimmedTitle,
              analysisNote: itemAnalysis.trim(),
              initialQuantity: parsedQty,
              initialTotalCost: parsedCost,
              managementNote: itemNote.trim(),
              freeField1Label: itemFree1Label.trim() || DEFAULT_FREE_FIELD_1_LABEL,
              freeField2Label: itemFree2Label.trim() || DEFAULT_FREE_FIELD_2_LABEL,
              unit: cleanedUnit,
              trackingMode: itemTrackingMode,
              executionProgress: parsedProgress,
              status: itemStatus,
              updatedAt: now,
            }
          : it
      );
    } else {
      const newItem: CostControlItem = {
        id: generateId('cc_item'),
        projectId: project.id,
        title: trimmedTitle,
        analysisNote: itemAnalysis.trim(),
        initialQuantity: parsedQty,
        initialTotalCost: parsedCost,
        managementNote: itemNote.trim(),
        freeField1Label: itemFree1Label.trim() || DEFAULT_FREE_FIELD_1_LABEL,
        freeField2Label: itemFree2Label.trim() || DEFAULT_FREE_FIELD_2_LABEL,
        unit: cleanedUnit,
        trackingMode: itemTrackingMode,
        executionProgress: parsedProgress,
        status: itemStatus,
        archived: false,
        order: ledger.items.length,
        createdAt: now,
        updatedAt: now,
      };
      nextItems = [...ledger.items, newItem];
      focusId = newItem.id;
    }

    try {
      const saved = await persistLedger({ ...ledger, items: nextItems });
      if (!saved) return;
      if (editingItemId) {
        setFeedback({ tone: 'success', text: `اطلاعات موضوع «${trimmedTitle}» به‌روزرسانی شد.` });
      } else {
        setFeedback({
          tone:
            (itemTrackingMode === 'quantity' && parsedQty === null) || parsedCost === null
              ? 'warning'
              : 'success',
          text:
            (itemTrackingMode === 'quantity' && parsedQty === null) || parsedCost === null
              ? `موضوع «${trimmedTitle}» ثبت شد. توجه: مقدار یا اعتبار اولیه خالی است و در محاسبات هشدار نمایش داده می‌شود.`
              : `موضوع «${trimmedTitle}» با موفقیت به دفتر کنترل مصرف این پروژه افزوده شد.`,
        });
      }
      if (focusId) {
        setSelectedItemId(focusId);
        setReportItemId((prev) => prev || focusId);
      }
      setItemFormOpen(false);
      setEditingItemId(null);
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  const handleToggleArchiveItem = async (item: CostControlItem) => {
    const nextArchived = !item.archived;
    const nextItems = ledger.items.map((it) =>
      it.id === item.id
        ? { ...it, archived: nextArchived, updatedAt: new Date().toISOString() }
        : it
    );
    try {
      const saved = await persistLedger({ ...ledger, items: nextItems });
      if (!saved) return;
      setFeedback({
        tone: 'success',
        text: nextArchived
          ? `موضوع «${item.title}» با حفظ کامل سوابق دستورکارها بایگانی شد.`
          : `موضوع «${item.title}» مجدداً فعال شد.`,
      });
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!deleteItemTarget) return;
    const nextItems = ledger.items.filter((i) => i.id !== deleteItemTarget.id);
    const nextWos = ledger.workOrders.filter((w) => w.itemId !== deleteItemTarget.id);
    try {
      const saved = await runWithConfirmBypass(() =>
        persistLedger({ ...ledger, items: nextItems, workOrders: nextWos })
      );
      if (!saved) return;
      setFeedback({
        tone: 'success',
        text: `موضوع «${deleteItemTarget.title}» و دستورکارهای وابسته به آن با تأیید شما حذف دائمی شدند.`,
      });
      setDeleteItemTarget(null);
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  // Work order CRUD
  const resetWoForm = () => {
    setEditingWoId(null);
    setWoLetter('');
    setWoDate(todayIsoDate());
    setWoQty('');
    setWoUnitCost('');
    setWoOccasion('');
    setWoFree1('');
    setWoFree2('');
    setWoLinkedStageId('');
    setWoLinkedDocumentId('');
    setWoLinkedAmendmentId('');
    setWoExecutorName('');
  };

  const handleSaveCustomLabels = async () => {
    if (!selectedMetric) return;
    const nextItems = ledger.items.map((it) =>
      it.id === selectedMetric.item.id
        ? {
            ...it,
            freeField1Label: labelDraft1.trim() || DEFAULT_FREE_FIELD_1_LABEL,
            freeField2Label: labelDraft2.trim() || DEFAULT_FREE_FIELD_2_LABEL,
            updatedAt: new Date().toISOString(),
          }
        : it
    );
    try {
      const saved = await persistLedger({ ...ledger, items: nextItems });
      if (!saved) return;
      setEditingLabels(false);
      setFeedback({ tone: 'success', text: 'عناوین دو ستون آزاد این موضوع ذخیره شد.' });
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  const handleSaveWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMetric) {
      setFeedback({ tone: 'error', text: 'لطفاً ابتدا یک موضوع تعریف یا انتخاب کنید.' });
      return;
    }

    const parsedQty = parseSignedNumericInput(woQty);
    const parsedUnitCost = parseSignedNumericInput(woUnitCost);
    if (parsedQty === null) {
      setFeedback({ tone: 'error', text: 'وارد کردن تعداد مصرفی معتبر الزامی است.' });
      return;
    }
    if (parsedUnitCost === null) {
      setFeedback({ tone: 'error', text: 'وارد کردن هزینه هر عدد (ریال) معتبر الزامی است.' });
      return;
    }

    const now = new Date().toISOString();
    let nextWos: CostControlWorkOrder[];

    if (editingWoId) {
      nextWos = ledger.workOrders.map((wo) =>
        wo.id === editingWoId
          ? {
              ...wo,
              letterNumber: woLetter.trim(),
              orderDate: woDate || todayIsoDate(),
              quantity: parsedQty,
              unitCost: parsedUnitCost,
              occasion: woOccasion.trim(),
              freeField1: woFree1.trim(),
              freeField2: woFree2.trim(),
              linkedStageId: woLinkedStageId || undefined,
              linkedDocumentId: woLinkedDocumentId || undefined,
              linkedAmendmentId: woLinkedAmendmentId || undefined,
              executorName: woExecutorName.trim() || undefined,
              updatedAt: now,
            }
          : wo
      );
    } else {
      const newWo: CostControlWorkOrder = {
        id: generateId('cc_wo'),
        projectId: project.id,
        itemId: selectedMetric.item.id,
        letterNumber: woLetter.trim(),
        orderDate: woDate || todayIsoDate(),
        quantity: parsedQty,
        unitCost: parsedUnitCost,
        occasion: woOccasion.trim(),
        freeField1: woFree1.trim(),
        freeField2: woFree2.trim(),
        linkedStageId: woLinkedStageId || undefined,
        linkedDocumentId: woLinkedDocumentId || undefined,
        linkedAmendmentId: woLinkedAmendmentId || undefined,
        executorName: woExecutorName.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
      nextWos = [...ledger.workOrders, newWo];
    }

    try {
      const saved = await persistLedger({ ...ledger, workOrders: nextWos });
      if (!saved) return;
      const projected = computeProjectCostControlSummary(project.id, ledger.items, nextWos);
      const projectedItem = projected.itemMetrics.find((m) => m.item.id === selectedMetric.item.id);
      const hasWarn = Boolean(projectedItem && projectedItem.warnings.length > 0);
      setFeedback({
        tone: hasWarn ? 'warning' : 'success',
        text: editingWoId
          ? 'دستورکار ویرایش و تمامی جمع‌بندی‌ها و نمودارها به‌روزرسانی شدند.'
          : hasWarn
            ? 'دستورکار ثبت شد؛ لطفاً هشدارهای کنترل مصرف/اعتبار را در پایین بررسی نمایید.'
            : 'دستورکار جدید با موفقیت ثبت و محاسبات به‌روزرسانی شدند.',
      });
      resetWoForm();
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  const startEditWorkOrder = (wo: CostControlWorkOrder) => {
    setEditingWoId(wo.id);
    setWoLetter(wo.letterNumber);
    setWoDate(wo.orderDate || todayIsoDate());
    setWoQty(String(wo.quantity));
    setWoUnitCost(String(wo.unitCost));
    setWoOccasion(wo.occasion);
    setWoFree1(wo.freeField1);
    setWoFree2(wo.freeField2);
    setWoLinkedStageId(wo.linkedStageId || '');
    setWoLinkedDocumentId(wo.linkedDocumentId || '');
    setWoLinkedAmendmentId(wo.linkedAmendmentId || '');
    setWoExecutorName(wo.executorName || '');
  };

  const handleConfirmDeleteWorkOrder = async () => {
    if (!deleteWoTarget) return;
    const nextWos = ledger.workOrders.filter((w) => w.id !== deleteWoTarget.id);
    try {
      const saved = await runWithConfirmBypass(() =>
        persistLedger({ ...ledger, workOrders: nextWos })
      );
      if (!saved) return;
      if (editingWoId === deleteWoTarget.id) resetWoForm();
      setDeleteWoTarget(null);
      setFeedback({
        tone: 'success',
        text: 'دستورکار حذف شد و جمع‌بندی و نمودارها مجدداً محاسبه شدند.',
      });
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  // Filtered summary rows
  const effectiveSummaryQuery = (summarySearch || searchQuery).trim();
  const visibleSummaryMetrics = useMemo(() => {
    const baseList = showArchivedItems ? summary.itemMetrics : summary.activeMetrics;
    if (!effectiveSummaryQuery) return baseList;
    return baseList.filter((m) =>
      matchesPersianSearch(effectiveSummaryQuery, [
        m.item.title,
        m.item.analysisNote,
        m.item.managementNote,
        ...m.workOrders.map((w) => `${w.letterNumber} ${w.occasion} ${indexableDateText(w.orderDate)}`),
      ])
    );
  }, [showArchivedItems, summary.itemMetrics, summary.activeMetrics, effectiveSummaryQuery]);

  // Filtered & sorted work orders for selected item
  const effectiveWoQuery = (woSearch || searchQuery).trim();
  const visibleWorkOrders = useMemo(() => {
    if (!selectedMetric) return [];
    let list = selectedMetric.workOrders.slice();
    if (effectiveWoQuery) {
      list = list.filter((wo) =>
        matchesPersianSearch(effectiveWoQuery, [
          wo.letterNumber,
          wo.occasion,
          wo.freeField1,
          wo.freeField2,
          indexableDateText(wo.orderDate),
          formatJalaliDate(wo.orderDate),
        ])
      );
    }
    if (woFilter === 'warnings') {
      list = list.filter(
        (wo) => wo.isDuplicateLetter || wo.hasNegativeQty || wo.hasNegativeUnitCost
      );
    } else if (woFilter === 'negative') {
      list = list.filter((wo) => wo.hasNegativeQty || wo.hasNegativeUnitCost);
    }
    list.sort((a, b) => {
      switch (woSort) {
        case 'date-asc':
          return (a.orderDate || '').localeCompare(b.orderDate || '');
        case 'date-desc':
          return (b.orderDate || '').localeCompare(a.orderDate || '');
        case 'letter':
          return (a.letterNumber || '').localeCompare(b.letterNumber || '', 'fa');
        case 'qty-desc':
          return b.quantity - a.quantity;
        case 'unit-desc':
          return b.unitCost - a.unitCost;
        case 'total-desc':
          return b.totalCost - a.totalCost;
        default:
          return 0;
      }
    });
    return list;
  }, [selectedMetric, effectiveWoQuery, woFilter, woSort]);

  const handleRunExport = async (
    scope: CostControlExportScope,
    format: CostControlExportFormat,
    metricOverride?: string
  ) => {
    if (exportBusy) return;
    setExportBusy(true);
    setFeedback(null);
    try {
      const targetMetric =
        scope === 'single-item' || scope === 'item-work-orders'
          ? summary.itemMetrics.find((m) => m.item.id === (metricOverride || reportItemId || selectedItemId)) ?? null
          : null;
      const outcome = await exportCostControlReport({
        project,
        summary,
        letterhead,
        scope,
        format,
        selectedMetric: targetMetric,
        context: exportContext,
      });
      if (!outcome.ok) {
        setFeedback({ tone: 'error', text: outcome.error || 'تولید فایل خروجی ناموفق بود.' });
      } else {
        const formatLabel = format === 'xlsx' ? 'Excel' : format === 'docx' ? 'Word' : 'PDF';
        setFeedback({
          tone: 'success',
          text: outcome.savedPath
            ? `خروجی ${formatLabel} کنترل مصرف و هزینه در مسیر ${outcome.savedPath} ذخیره شد.`
            : `خروجی ${formatLabel} کنترل مصرف و هزینه (${outcome.filename}) با موفقیت تولید شد.`,
        });
      }
    } finally {
      setExportBusy(false);
    }
  };

  const quickExportMenuItems: UnifiedExportMenuItem[] = [
    {
      id: 'cc-xlsx',
      label: 'خروجی کامل Excel (.xlsx)',
      description: 'شامل شیت خلاصه، جدول جمع‌بندی با فرمول زنده و شیت مستقل هر موضوع',
      icon: <FileSpreadsheet className="h-4 w-4 text-[#2D6A4F]" />,
      onClick: () => handleRunExport('full-project', 'xlsx'),
    },
    {
      id: 'cc-docx',
      label: 'گزارش رسمی Word (.docx)',
      description: 'راست‌چین با جدول جمع‌بندی، نمودار دوناتی و هشدارهای فعال',
      icon: <FileText className="h-4 w-4 text-[#243B5A]" />,
      onClick: () => handleRunExport('full-project', 'docx'),
    },
    {
      id: 'cc-pdf',
      label: 'گزارش رسمی PDF (.pdf)',
      description: 'مناسب چاپ و آرشیو پرونده پروژه',
      icon: <FileDown className="h-4 w-4 text-[#9E3B3B]" />,
      onClick: () => handleRunExport('full-project', 'pdf'),
    },
  ];

  // Live preview of form calculations
  const previewInitQty = parseSignedNumericInput(itemInitQty);
  const previewInitCost = parseSignedNumericInput(itemInitCost);
  const previewInitUnit =
    previewInitQty !== null && previewInitQty > 0 && previewInitCost !== null
      ? previewInitCost / previewInitQty
      : null;

  const previewWoQty = parseSignedNumericInput(woQty);
  const previewWoUnit = parseSignedNumericInput(woUnitCost);
  const previewWoTotal =
    previewWoQty !== null && previewWoUnit !== null
      ? calculateWorkOrderRowTotal(previewWoQty, previewWoUnit)
      : null;

  const subTabs: Array<{ key: CostControlSubTab; label: string; icon: React.ReactNode }> = [
    { key: 'summary', label: 'جمع‌بندی کل', icon: <TableProperties className="h-3.5 w-3.5" /> },
    {
      key: 'items',
      label: `اطلاعات پایه و موضوعات (${toPersianDigits(summary.activeItemsCount)})`,
      icon: <Layers className="h-3.5 w-3.5" />,
    },
    {
      key: 'work-orders',
      label: `دستورکارها (${toPersianDigits(summary.totalWorkOrdersCount)})`,
      icon: <ClipboardList className="h-3.5 w-3.5" />,
    },
    { key: 'dashboard', label: 'داشبورد', icon: <PieChartIcon className="h-3.5 w-3.5" /> },
    { key: 'report', label: 'گزارش تفصیلی', icon: <BarChart3 className="h-3.5 w-3.5" /> },
    { key: 'exports', label: 'خروجی‌ها', icon: <Download className="h-3.5 w-3.5" /> },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] py-12 text-xs text-[#5B6573]">
        <Loader2 className="h-4 w-4 animate-spin text-[#243B5A]" />
        <span>در حال بارگذاری دفتر مستقل کنترل مصرف و هزینه این پروژه...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-right" dir="rtl">
      {/* Module Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#D7D2C6] bg-[#F2EEE6] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-[#1D3250]">
              دفتر کنترل مصرف و هزینه — {project.title}
            </h3>
            <span className="rounded-md border border-[#CAD6E6] bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-medium text-[#243B5A]">
              کد: {project.code}
            </span>
            {summary.allWarnings.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#DFB8B8] bg-[#FBF1F1] px-2 py-0.5 text-[11px] font-semibold text-[#9E3B3B]">
                <AlertTriangle className="h-3 w-3" />
                {toPersianDigits(summary.allWarnings.length)} هشدار فعال
              </span>
            )}
          </div>
          <p className="text-xs leading-5 text-[#5B6573]">
            دفتر کاملاً مستقل همین پرونده پروژه (مبالغ به ریال). تمام محاسبات و مانده اعتبار از تفاضل
            اعتبار اولیه و هزینه واقعی دستورکارها به‌صورت خودکار استخراج می‌شوند.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openNewItemForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-3 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>افزودن موضوع جدید</span>
          </button>
          <UnifiedReportExportMenu
            label="دریافت خروجی"
            size="sm"
            variant="secondary"
            busy={exportBusy}
            items={quickExportMenuItems}
          />
        </div>
      </div>

      {/* Storage fallback / error warning */}
      {storageStatus.mode !== 'indexeddb' && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] px-3.5 py-2.5 text-xs text-[#8A2E2E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-bold">
              {storageStatus.mode === 'localstorage-fallback'
                ? 'هشدار: حالت ذخیره پشتیبان مرورگر (localStorage)'
                : 'هشدار: خطا در دسترسی به پایگاه داده محلی'}
            </div>
            <div className="mt-0.5">
              {storageStatus.mode === 'localstorage-fallback'
                ? 'پایگاه داده IndexedDB در دسترس نیست؛ ایمنی هم‌زمانی بین تب‌های مرورگر تضمین نمی‌شود.'
                : storageStatus.lastError || 'خطا در برقراری ارتباط با IndexedDB.'}
            </div>
          </div>
        </div>
      )}

      {/* Stale data warning */}
      {staleLedgerWarning && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] px-3.5 py-2.5 text-xs text-[#785616]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              اطلاعات این پروژه در پنجره یا بخش دیگری به‌روزرسانی شده است. پیش از ثبت تغییرات، داده‌ها را بازخوانی کنید.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            className="rounded-lg border border-[#C9A96E] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#785616] hover:bg-[#FAF0D7] cursor-pointer"
          >
            بارگذاری مجدد
          </button>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-5 ${
            feedback.tone === 'success'
              ? 'border-[#A7C4B5] bg-[#EEF6F1] text-[#1E4D38]'
              : feedback.tone === 'warning'
                ? 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]'
                : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2D6A4F]" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="shrink-0 rounded p-0.5 hover:bg-black/5 cursor-pointer"
            aria-label="بستن پیام"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sub-Tabs Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E2DDD2] pb-2.5">
        {subTabs.map((t) => {
          const active = subTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubTab(t.key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'border border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                  : 'border border-[#E2DDD2] bg-[#FAF8F3] text-[#5B6573] hover:bg-[#EFECE4] hover:text-[#1D3250]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Executive Quick KPI Strip (Compact summary before details) */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5 tabular-nums">
        <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
          <div className="text-[11px] text-[#5B6573]">موضوعات فعال</div>
          <div className="mt-1 text-base font-bold text-[#1D3250]">
            {toPersianDigits(summary.activeItemsCount)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#788290]">
            {toPersianDigits(summary.totalWorkOrdersCount)} دستورکار ثبت‌شده
          </div>
        </div>
        <div className="rounded-xl border border-[#CAD6E6] bg-[#EEF3F9] p-3">
          <div className="text-[11px] text-[#526071]">اعتبار اولیه (ریال)</div>
          <div className="mt-1 text-sm font-bold text-[#1D3250]">
            {formatNumberFaSigned(Math.round(summary.totalInitialCost), 0)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#526071]">
            {summary.hasHeterogeneousUnits
              ? `واحدهای ترکیبی (${toPersianDigits(summary.unitSummaries.length)} واحد)`
              : `مقدار اولیه: ${formatNumberFaSigned(summary.totalInitialQuantity, 2)}${summary.unitSummaries[0] ? ` ${summary.unitSummaries[0].unit}` : ''}`}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
          <div className="text-[11px] text-[#5B6573]">هزینه واقعی مصرف‌شده (ریال)</div>
          <div className="mt-1 text-sm font-bold text-[#243B5A]">
            {formatNumberFaSigned(Math.round(summary.totalConsumedCost), 0)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#788290]">
            تعداد مصرف‌شده: {formatNumberFaSigned(summary.totalConsumedQuantity, 2)}
          </div>
        </div>
        <div
          className={`rounded-xl border p-3 ${
            summary.totalRemainingCost < 0
              ? 'border-[#DFB8B8] bg-[#FBF1F1]'
              : 'border-[#B6D1C2] bg-[#EEF6F1]'
          }`}
        >
          <div className="text-[11px] text-[#526071]">اعتبار باقی‌مانده (ریال)</div>
          <div
            className={`mt-1 text-sm font-bold ${
              summary.totalRemainingCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'
            }`}
          >
            {formatNumberFaSigned(Math.round(summary.totalRemainingCost), 0)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#526071]">
            {summary.hasHeterogeneousUnits
              ? 'تفکیک بر اساس واحد در داشبورد'
              : `مانده مقدار: ${formatNumberFaSigned(summary.totalRemainingQuantity, 2)}`}
          </div>
        </div>
        <div className="col-span-2 lg:col-span-1 rounded-xl border border-[#E2DDD2] bg-[#FFFFFF] p-3">
          <div className="text-[11px] text-[#5B6573]">درصد مصرف مالی / تعدادی</div>
          <div
            className={`mt-1 text-sm font-bold ${
              summary.costConsumedPercent !== null && summary.costConsumedPercent > 100
                ? 'text-[#9E3B3B]'
                : 'text-[#1D3250]'
            }`}
          >
            {formatPercentFa(summary.costConsumedPercent)} /{' '}
            {formatPercentFa(summary.qtyConsumedPercent)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#788290]">
            مانده مالی: {formatPercentFa(summary.costRemainingPercent)}
          </div>
        </div>
      </div>

      {/* ================= TAB 1: SUMMARY ================= */}
      {subTab === 'summary' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
              <input
                type="text"
                value={summarySearch}
                onChange={(e) => setSummarySearch(e.target.value)}
                placeholder="جست‌وجو در موضوعات، توضیحات یا شماره نامه..."
                className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] pr-8 pl-3 text-xs focus:border-[#243B5A] focus:outline-none"
              />
            </div>

            {summary.archivedItemsCount > 0 && (
              <label className="inline-flex items-center gap-1.5 text-xs text-[#5B6573] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showArchivedItems}
                  onChange={(e) => setShowArchivedItems(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#243B5A]"
                />
                <span>
                  نمایش موضوعات بایگانی‌شده ({toPersianDigits(summary.archivedItemsCount)})
                </span>
              </label>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-[#FFFFFF]">
            <table className="min-w-[1120px] w-full text-xs text-right border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#D7D2C6] bg-[#243B5A] text-[#FAF8F3]">
                  <th className="px-2.5 py-2.5 font-semibold text-center w-12">ردیف</th>
                  <th className="px-3 py-2.5 font-semibold">موضوع</th>
                  <th className="px-3 py-2.5 font-semibold">توضیحات آنالیز</th>
                  <th className="px-2.5 py-2.5 font-semibold text-center">تعداد موضوع</th>
                  <th className="px-2.5 py-2.5 font-semibold text-center">قیمت کل (ریال)</th>
                  <th className="px-2.5 py-2.5 font-semibold text-center">قیمت هر عدد (ریال)</th>
                  <th className="px-2.5 py-2.5 font-semibold text-center">تعداد مصرف‌شده</th>
                  <th className="px-2.5 py-2.5 font-semibold text-center">تعداد باقی‌مانده</th>
                  <th className="px-2.5 py-2.5 font-semibold text-center">جمع هزینه مصرف‌شده (ریال)</th>
                  <th className="px-2.5 py-2.5 font-semibold text-center">قیمت باقی‌مانده (ریال)</th>
                  <th className="px-3 py-2.5 font-semibold">توضیحات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E5DE]">
                {visibleSummaryMetrics.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-xs text-[#788290]">
                      هنوز موضوعی در دفتر کنترل مصرف و هزینه این پروژه تعریف نشده است. برای شروع،
                      روی دکمه «افزودن موضوع جدید» کلیک کنید.
                    </td>
                  </tr>
                ) : (
                  visibleSummaryMetrics.map((m, idx) => {
                    const hasDanger = m.warnings.some((w) => w.severity === 'danger');
                    return (
                      <tr
                        key={m.item.id}
                        onClick={() => {
                          setSelectedItemId(m.item.id);
                          setSubTab('work-orders');
                        }}
                        title="برای مشاهده و ثبت دستورکارهای این موضوع کلیک کنید"
                        className={`cursor-pointer transition-colors hover:bg-[#F6F3EC] ${
                          m.item.archived ? 'opacity-65 bg-[#F8F7F4]' : ''
                        }`}
                      >
                        <td className="px-2.5 py-2.5 text-center text-[#5B6573]">
                          {toPersianDigits(idx + 1)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-[#1D3250]">
                          <div className="flex items-center gap-1.5">
                            <span>{m.item.title}</span>
                            {m.item.archived && (
                              <span className="rounded bg-[#ECE7DC] px-1.5 py-0.5 text-[10px] font-normal text-[#5B6573]">
                                بایگانی
                              </span>
                            )}
                            {hasDanger && (
                              <AlertTriangle
                                className="h-3.5 w-3.5 shrink-0 text-[#9E3B3B]"
                                aria-label="دارای هشدار مصرف یا اعتبار"
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[#5B6573] max-w-[180px] truncate">
                          {m.item.analysisNote || '—'}
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-medium">
                          {formatNumberFaSigned(m.initialQuantity, 2)}{' '}
                          <span className="text-[10px] text-[#788290]">{m.unitLabel}</span>
                        </td>
                        <td className="px-2.5 py-2.5 text-center bg-[#EDF4F8] font-medium text-[#1D3250]">
                          {formatNumberFaSigned(Math.round(m.initialTotalCost), 0)}
                        </td>
                        <td className="px-2.5 py-2.5 text-center bg-[#F4F2EC] text-[#526071]">
                          {formatNumberFaSigned(
                            m.initialUnitCost !== null ? Math.round(m.initialUnitCost) : null,
                            0
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-center bg-[#F4F2EC] font-medium text-[#243B5A]">
                          {formatNumberFaSigned(m.consumedQuantity, 2)}
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-center bg-[#F4F2EC] font-semibold ${
                            m.remainingQuantity < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'
                          }`}
                        >
                          {formatNumberFaSigned(m.remainingQuantity, 2)}
                        </td>
                        <td className="px-2.5 py-2.5 text-center bg-[#F4F2EC] font-medium text-[#243B5A]">
                          {formatNumberFaSigned(Math.round(m.consumedTotalCost), 0)}
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-center bg-[#EBF1F8] font-bold ${
                            m.remainingTotalCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'
                          }`}
                        >
                          {formatNumberFaSigned(Math.round(m.remainingTotalCost), 0)}
                        </td>
                        <td className="px-3 py-2.5 text-[#5B6573] max-w-[180px] truncate">
                          {m.item.managementNote || '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#243B5A] bg-[#E7F0EA] font-bold text-[#1D3250]">
                  <td colSpan={3} className="px-3 py-2.5 text-center">
                    جمع کل ({toPersianDigits(summary.activeItemsCount)} موضوع فعال)
                  </td>
                  <td className="px-2.5 py-2.5 text-center">
                    {summary.hasHeterogeneousUnits
                      ? 'ترکیبی'
                      : formatNumberFaSigned(summary.totalInitialQuantity, 2)}
                  </td>
                  <td className="px-2.5 py-2.5 text-center">
                    {formatNumberFaSigned(Math.round(summary.totalInitialCost), 0)}
                  </td>
                  <td
                    className="px-2.5 py-2.5 text-center text-[11px]"
                    title="میانگین وزنی قیمت واحد = مجموع اعتبار اولیه ÷ مجموع تعداد اولیه"
                  >
                    {summary.hasHeterogeneousUnits
                      ? '—'
                      : formatNumberFaSigned(
                          summary.weightedAverageUnitCost !== null
                            ? Math.round(summary.weightedAverageUnitCost)
                            : null,
                          0
                        )}
                  </td>
                  <td className="px-2.5 py-2.5 text-center">
                    {summary.hasHeterogeneousUnits
                      ? 'ترکیبی'
                      : formatNumberFaSigned(summary.totalConsumedQuantity, 2)}
                  </td>
                  <td
                    className={`px-2.5 py-2.5 text-center ${
                      !summary.hasHeterogeneousUnits && summary.totalRemainingQuantity < 0
                        ? 'text-[#9E3B3B]'
                        : 'text-[#1E4D38]'
                    }`}
                  >
                    {summary.hasHeterogeneousUnits
                      ? 'ترکیبی'
                      : formatNumberFaSigned(summary.totalRemainingQuantity, 2)}
                  </td>
                  <td className="px-2.5 py-2.5 text-center">
                    {formatNumberFaSigned(Math.round(summary.totalConsumedCost), 0)}
                  </td>
                  <td
                    className={`px-2.5 py-2.5 text-center ${
                      summary.totalRemainingCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'
                    }`}
                  >
                    {formatNumberFaSigned(Math.round(summary.totalRemainingCost), 0)}
                  </td>
                  <td className="px-3 py-2.5 text-[10.5px] font-medium text-[#526071]">
                    قیمت واحد کل: میانگین وزنی
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <p className="text-[11px] text-[#788290]">
            راهنما: سلول‌های آبی و خاکستری ملایم به‌صورت خودکار محاسبه می‌شوند. با کلیک روی هر موضوع،
            فهرست دستورکارهای همان موضوع باز می‌شود.
          </p>
        </div>
      )}

      {/* ================= TAB 2: BASE ITEMS ================= */}
      {subTab === 'items' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#5B6573]">
              موضوعات این پروژه کاملاً توسط کاربر تعریف می‌شوند (هیچ موضوع ثابت یا نمونه از پیش ثبت
              نشده است). تعداد موضوعات نامحدود است.
            </p>
            <button
              type="button"
              onClick={openNewItemForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-3 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>تعریف موضوع جدید</span>
            </button>
          </div>

          {itemFormOpen && (
            <form
              onSubmit={(e) => void handleSaveItem(e)}
              className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#1D3250]">
                  {editingItemId ? 'ویرایش اطلاعات پایه موضوع' : 'تعریف موضوع جدید در پروژه'}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setItemFormOpen(false);
                    setEditingItemId(null);
                  }}
                  className="rounded p-1 text-[#5B6573] hover:bg-[#E5EBF2] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    عنوان موضوع *
                  </label>
                  <input
                    type="text"
                    required
                    value={itemTitle}
                    onChange={(e) => setItemTitle(e.target.value)}
                    placeholder="نام موضوع را وارد کنید..."
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    تعداد اولیه (ورودی کاربر)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={itemInitQty}
                    onChange={(e) => setItemInitQty(e.target.value)}
                    placeholder="مثلاً: 100"
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs text-left font-mono focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    قیمت کل اولیه (ریال)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={itemInitCost}
                    onChange={(e) => setItemInitCost(e.target.value)}
                    placeholder="مثلاً: 100000"
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs text-left font-mono focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    شرح و توضیحات آنالیز
                  </label>
                  <input
                    type="text"
                    value={itemAnalysis}
                    onChange={(e) => setItemAnalysis(e.target.value)}
                    placeholder="مشخصات فنی یا مبنای برآورد..."
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#526071]">
                    قیمت واحد اولیه (محاسبه خودکار)
                  </label>
                  <div className="flex h-9 items-center rounded-lg border border-[#D7DFEA] bg-[#EBF0F5] px-3 text-xs font-bold text-[#1D3250] tabular-nums">
                    {formatRialFaSigned(previewInitUnit)}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    توضیحات مدیریتی
                  </label>
                  <input
                    type="text"
                    value={itemNote}
                    onChange={(e) => setItemNote(e.target.value)}
                    placeholder="یادداشت یا توضیح تکمیلی..."
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    عنوان ستون آزاد اول (در دستورکارها)
                  </label>
                  <input
                    type="text"
                    value={itemFree1Label}
                    onChange={(e) => setItemFree1Label(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    عنوان ستون آزاد دوم (در دستورکارها)
                  </label>
                  <input
                    type="text"
                    value={itemFree2Label}
                    onChange={(e) => setItemFree2Label(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    شیوه پایش موضوع
                  </label>
                  <select
                    value={itemTrackingMode}
                    onChange={(e) => setItemTrackingMode(e.target.value as CostControlTrackingMode)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs focus:border-[#243B5A] focus:outline-none"
                  >
                    <option value="quantity">مقدارمحور</option>
                    <option value="lump-sum">مبلغ مقطوع</option>
                    <option value="milestone">مرحله‌محور</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    واحد اندازه‌گیری (انتخابی یا آزاد)
                  </label>
                  <input
                    type="text"
                    list="cc-common-units-list"
                    value={itemUnit}
                    onChange={(e) => setItemUnit(e.target.value)}
                    placeholder="عدد، جلد، ساعت..."
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs focus:border-[#243B5A] focus:outline-none"
                  />
                  <datalist id="cc-common-units-list">
                    {COMMON_MEASUREMENT_UNITS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    پیشرفت اجرایی مستقل (۰ تا ۱۰۰٪)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    dir="ltr"
                    value={itemProgress}
                    onChange={(e) => setItemProgress(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs text-left font-mono focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                    وضعیت موضوع
                  </label>
                  <select
                    value={itemStatus}
                    onChange={(e) => setItemStatus(e.target.value as CostControlItemStatus)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs focus:border-[#243B5A] focus:outline-none"
                  >
                    <option value="برنامه‌ریزی">برنامه‌ریزی</option>
                    <option value="در حال انجام">در حال انجام</option>
                    <option value="متوقف">متوقف</option>
                    <option value="تکمیل‌شده">تکمیل‌شده</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setItemFormOpen(false);
                    setEditingItemId(null);
                  }}
                  className="rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#2D6A4F] px-4 py-1.5 text-xs font-semibold text-[#FAF8F3] hover:bg-[#245740] cursor-pointer"
                >
                  {editingItemId ? 'ذخیره تغییرات موضوع' : 'ثبت موضوع'}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-[#FFFFFF]">
            <table className="min-w-[820px] w-full text-xs text-right border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#D7D2C6] bg-[#F2EEE6] text-[#1D3250]">
                  <th className="px-3 py-2.5 font-semibold w-12 text-center">#</th>
                  <th className="px-3 py-2.5 font-semibold">عنوان موضوع</th>
                  <th className="px-3 py-2.5 font-semibold text-center">تعداد اولیه</th>
                  <th className="px-3 py-2.5 font-semibold text-center">قیمت کل اولیه (ریال)</th>
                  <th className="px-3 py-2.5 font-semibold text-center">قیمت واحد (خودکار)</th>
                  <th className="px-3 py-2.5 font-semibold text-center">دستورکارها</th>
                  <th className="px-3 py-2.5 font-semibold text-center">وضعیت</th>
                  <th className="px-3 py-2.5 font-semibold text-center w-44">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E5DE]">
                {summary.itemMetrics.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-[#788290]">
                      هنوز موضوعی ثبت نشده است. با دکمه «تعریف موضوع جدید» اولین ردیف پروژه را ایجاد
                      کنید.
                    </td>
                  </tr>
                ) : (
                  summary.itemMetrics.map((m, idx) => (
                    <tr key={m.item.id} className={m.item.archived ? 'bg-[#F7F6F2] opacity-75' : ''}>
                      <td className="px-3 py-2.5 text-center text-[#5B6573]">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#1D3250]">{m.item.title}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#788290]">
                          <span>{getTrackingModeLabel(m.trackingMode)}</span>
                          <span>·</span>
                          <span>واحد: {m.unitLabel}</span>
                          <span>·</span>
                          <span>پیشرفت اجرایی: {formatPercentFa(m.executionProgress, 0)}</span>
                        </div>
                        {m.item.analysisNote && (
                          <div className="text-[11px] text-[#788290]">{m.item.analysisNote}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {formatNumberFaSigned(m.item.initialQuantity, 2)}{' '}
                        <span className="text-[10px] text-[#788290]">{m.unitLabel}</span>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {formatNumberFaSigned(
                          m.item.initialTotalCost !== null ? Math.round(m.item.initialTotalCost) : null,
                          0
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center bg-[#EEF3F9] font-medium text-[#1D3250]">
                        {formatNumberFaSigned(
                          m.initialUnitCost !== null ? Math.round(m.initialUnitCost) : null,
                          0
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedItemId(m.item.id);
                            setSubTab('work-orders');
                          }}
                          className="font-semibold text-[#243B5A] underline-offset-2 hover:underline cursor-pointer"
                        >
                          {toPersianDigits(m.workOrders.length)} مورد
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold ${
                            m.item.archived
                              ? 'bg-[#ECE7DC] text-[#5B6573]'
                              : 'bg-[#EEF6F1] text-[#1E4D38]'
                          }`}
                        >
                          {m.item.archived ? 'بایگانی' : 'فعال'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditItemForm(m.item)}
                            title="ویرایش موضوع"
                            className="rounded-md border border-[#D7D2C6] bg-[#FFFFFF] p-1.5 text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleArchiveItem(m.item)}
                            title={m.item.archived ? 'بازگردانی از بایگانی' : 'بایگانی با حفظ سابقه'}
                            className="rounded-md border border-[#D7D2C6] bg-[#FFFFFF] p-1.5 text-[#785616] hover:bg-[#FDF8EC] cursor-pointer"
                          >
                            {m.item.archived ? (
                              <ArchiveRestore className="h-3.5 w-3.5" />
                            ) : (
                              <Archive className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteItemTarget(m.item)}
                            title="حذف دائمی (نیازمند تأیید)"
                            className="rounded-md border border-[#DFB8B8] bg-[#FFFFFF] p-1.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 3: WORK ORDERS ================= */}
      {subTab === 'work-orders' && (
        <div className="space-y-4">
          {summary.itemMetrics.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D7D2C6] bg-[#FAF8F3] p-8 text-center space-y-3">
              <p className="text-xs text-[#5B6573]">
                برای ثبت دستورکار، ابتدا حداقل یک موضوع در بخش «اطلاعات پایه و موضوعات» ایجاد کنید.
              </p>
              <button
                type="button"
                onClick={openNewItemForm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-3.5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>افزودن موضوع جدید</span>
              </button>
            </div>
          ) : (
            <>
              {/* Topic Selector & Custom Column Labels */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-bold text-[#1D3250]">انتخاب موضوع:</label>
                  <select
                    value={selectedItemId}
                    onChange={(e) => {
                      setSelectedItemId(e.target.value);
                      resetWoForm();
                    }}
                    className="h-9 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs font-medium text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                  >
                    {summary.itemMetrics.map((m) => (
                      <option key={m.item.id} value={m.item.id}>
                        {m.item.title}
                        {m.item.archived ? ' (بایگانی)' : ''} — ({toPersianDigits(m.workOrders.length)}{' '}
                        دستورکار)
                      </option>
                    ))}
                  </select>
                </div>

                {selectedMetric && !editingLabels && (
                  <button
                    type="button"
                    onClick={() => setEditingLabels(true)}
                    className="rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                  >
                    تغییر عنوان دو ستون آزاد
                  </button>
                )}

                {selectedMetric && editingLabels && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      value={labelDraft1}
                      onChange={(e) => setLabelDraft1(e.target.value)}
                      placeholder="عنوان ستون آزاد اول"
                      className="h-8 w-36 rounded-md border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-[11px]"
                    />
                    <input
                      type="text"
                      value={labelDraft2}
                      onChange={(e) => setLabelDraft2(e.target.value)}
                      placeholder="عنوان ستون آزاد دوم"
                      className="h-8 w-36 rounded-md border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveCustomLabels()}
                      className="rounded-md bg-[#2D6A4F] px-2.5 py-1.5 text-[11px] font-medium text-white cursor-pointer"
                    >
                      ذخیره
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingLabels(false)}
                      className="rounded-md border border-[#D7D2C6] bg-white px-2 py-1.5 text-[11px] text-[#5B6573] cursor-pointer"
                    >
                      انصراف
                    </button>
                  </div>
                )}
              </div>

              {/* Active Topic Metrics + Warnings */}
              {selectedMetric && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 lg:grid-cols-6 tabular-nums">
                    <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-2.5">
                      <div className="text-[10.5px] text-[#788290]">تعداد اولیه</div>
                      <div className="text-xs font-bold text-[#1D3250]">
                        {formatNumberFaSigned(selectedMetric.initialQuantity, 2)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-2.5">
                      <div className="text-[10.5px] text-[#788290]">تعداد مصرف‌شده</div>
                      <div className="text-xs font-bold text-[#243B5A]">
                        {formatNumberFaSigned(selectedMetric.consumedQuantity, 2)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-2.5">
                      <div className="text-[10.5px] text-[#788290]">تعداد باقی‌مانده</div>
                      <div
                        className={`text-xs font-bold ${
                          selectedMetric.remainingQuantity < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'
                        }`}
                      >
                        {formatNumberFaSigned(selectedMetric.remainingQuantity, 2)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] p-2.5">
                      <div className="text-[10.5px] text-[#526071]">اعتبار اولیه (ریال)</div>
                      <div className="text-xs font-bold text-[#1D3250]">
                        {formatNumberFaSigned(Math.round(selectedMetric.initialTotalCost), 0)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-2.5">
                      <div className="text-[10.5px] text-[#788290]">هزینه واقعی مصرف‌شده</div>
                      <div className="text-xs font-bold text-[#243B5A]">
                        {formatNumberFaSigned(Math.round(selectedMetric.consumedTotalCost), 0)}
                      </div>
                    </div>
                    <div
                      className={`rounded-lg border p-2.5 ${
                        selectedMetric.remainingTotalCost < 0
                          ? 'border-[#DFB8B8] bg-[#FBF1F1]'
                          : 'border-[#B6D1C2] bg-[#EEF6F1]'
                      }`}
                    >
                      <div className="text-[10.5px] text-[#526071]">اعتبار باقی‌مانده (ریال)</div>
                      <div
                        className={`text-xs font-bold ${
                          selectedMetric.remainingTotalCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'
                        }`}
                      >
                        {formatNumberFaSigned(Math.round(selectedMetric.remainingTotalCost), 0)}
                      </div>
                    </div>
                  </div>

                  {selectedMetric.warnings.length > 0 && (
                    <div className="rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] p-3 space-y-1 text-xs text-[#8A2E2E]">
                      {selectedMetric.warnings.map((w) => (
                        <div key={w.id} className="flex items-start gap-2">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9E3B3B]" />
                          <span>{w.message}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add / Edit Work Order Form */}
                  <form
                    onSubmit={(e) => void handleSaveWorkOrder(e)}
                    className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-[#1D3250]">
                        {editingWoId
                          ? `ویرایش دستورکار در موضوع «${selectedMetric.item.title}»`
                          : `ثبت دستورکار جدید برای «${selectedMetric.item.title}»`}
                      </h4>
                      {editingWoId && (
                        <button
                          type="button"
                          onClick={resetWoForm}
                          className="text-[11px] text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
                        >
                          لغو ویرایش
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-[11px] text-[#263448]">
                          شماره نامه دستور کار
                        </label>
                        <input
                          type="text"
                          value={woLetter}
                          onChange={(e) => setWoLetter(e.target.value)}
                          placeholder="مثلاً: ۱۴۰۵/۱۲۳۴"
                          className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs focus:border-[#243B5A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#263448]">
                          تاریخ دستور کار (شمسی)
                        </label>
                        <JalaliDateInput
                          value={woDate}
                          onChange={setWoDate}
                          compact
                          ariaLabel="تاریخ دستور کار"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#263448]">
                          تعداد مصرفی *
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          required
                          value={woQty}
                          onChange={(e) => setWoQty(e.target.value)}
                          placeholder="مثلاً: 10"
                          className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs text-left font-mono focus:border-[#243B5A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#263448]">
                          هزینه هر عدد (ریال) *
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          required
                          value={woUnitCost}
                          onChange={(e) => setWoUnitCost(e.target.value)}
                          placeholder="مثلاً: 1000"
                          className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs text-left font-mono focus:border-[#243B5A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#526071]">
                          جمع مصرفی (محاسبه خودکار)
                        </label>
                        <div className="flex h-9 items-center rounded-lg border border-[#D7DFEA] bg-[#EBF0F5] px-2.5 text-xs font-bold text-[#1D3250] tabular-nums">
                          {formatRialFaSigned(previewWoTotal)}
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#263448]">مناسبت</label>
                        <input
                          type="text"
                          value={woOccasion}
                          onChange={(e) => setWoOccasion(e.target.value)}
                          placeholder="شرح مناسبت یا برنامه..."
                          className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs focus:border-[#243B5A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#263448]">
                          {selectedMetric.item.freeField1Label || DEFAULT_FREE_FIELD_1_LABEL}
                        </label>
                        <input
                          type="text"
                          value={woFree1}
                          onChange={(e) => setWoFree1(e.target.value)}
                          className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs focus:border-[#243B5A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-[#263448]">
                          {selectedMetric.item.freeField2Label || DEFAULT_FREE_FIELD_2_LABEL}
                        </label>
                        <input
                          type="text"
                          value={woFree2}
                          onChange={(e) => setWoFree2(e.target.value)}
                          className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs focus:border-[#243B5A] focus:outline-none"
                        />
                      </div>
                      {(projectStages.length > 0 || projectDocuments.length > 0 || projectAmendments.length > 0) && (
                        <>
                          <div>
                            <label className="mb-1 block text-[11px] text-[#263448]">
                              پیوند به مرحله اجرایی (اختیاری)
                            </label>
                            <select
                              value={woLinkedStageId}
                              onChange={(e) => setWoLinkedStageId(e.target.value)}
                              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-xs text-[#1D3250]"
                            >
                              <option value="">بدون پیوند</option>
                              {projectStages.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.title}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-[#263448]">
                              پیوند به مکاتبه / سند (اختیاری)
                            </label>
                            <select
                              value={woLinkedDocumentId}
                              onChange={(e) => setWoLinkedDocumentId(e.target.value)}
                              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-xs text-[#1D3250]"
                            >
                              <option value="">بدون پیوند</option>
                              {projectDocuments.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.documentNumber ? `${d.documentNumber} — ` : ''}
                                  {d.subject}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-[#263448]">
                              پیوند به الحاقیه قرارداد (اختیاری)
                            </label>
                            <select
                              value={woLinkedAmendmentId}
                              onChange={(e) => setWoLinkedAmendmentId(e.target.value)}
                              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-xs text-[#1D3250]"
                            >
                              <option value="">بدون پیوند</option>
                              {projectAmendments.map((am) => (
                                <option key={am.id} value={am.id}>
                                  {am.amendmentNumber ? `${am.amendmentNumber} — ` : ''}
                                  {am.title}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-[#263448]">
                              مجری / تحویل‌گیرنده (اختیاری)
                            </label>
                            <input
                              type="text"
                              value={woExecutorName}
                              onChange={(e) => setWoExecutorName(e.target.value)}
                              placeholder="نام مجری یا واحد..."
                              className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs focus:border-[#243B5A] focus:outline-none"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex justify-end gap-2">
                      {editingWoId && (
                        <button
                          type="button"
                          onClick={resetWoForm}
                          className="rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs text-[#5B6573] cursor-pointer"
                        >
                          انصراف
                        </button>
                      )}
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-4 py-1.5 text-xs font-semibold text-[#FAF8F3] hover:bg-[#245740] cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{editingWoId ? 'ذخیره ویرایش دستورکار' : 'افزودن دستورکار'}</span>
                      </button>
                    </div>
                  </form>

                  {/* Search, Sort & Filter Toolbar */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
                      <input
                        type="text"
                        value={woSearch}
                        onChange={(e) => setWoSearch(e.target.value)}
                        placeholder="جست‌وجو بر اساس شماره نامه، تاریخ شمسی یا مناسبت..."
                        className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] pr-8 pl-3 text-xs focus:border-[#243B5A] focus:outline-none"
                      />
                    </div>
                    <select
                      value={woSort}
                      onChange={(e) => setWoSort(e.target.value as WorkOrderSortKey)}
                      aria-label="مرتب‌سازی دستورکارها"
                      className="h-8 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs text-[#1D3250]"
                    >
                      <option value="date-desc">جدیدترین تاریخ</option>
                      <option value="date-asc">قدیمی‌ترین تاریخ</option>
                      <option value="letter">بر اساس شماره نامه</option>
                      <option value="qty-desc">بیشترین تعداد</option>
                      <option value="unit-desc">بالاترین هزینه واحد</option>
                      <option value="total-desc">بیشترین جمع مصرفی</option>
                    </select>
                    <select
                      value={woFilter}
                      onChange={(e) => setWoFilter(e.target.value as WorkOrderFilterMode)}
                      aria-label="فیلتر دستورکارها"
                      className="h-8 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs text-[#1D3250]"
                    >
                      <option value="all">همه دستورکارها</option>
                      <option value="warnings">فقط دارای هشدار</option>
                      <option value="negative">فقط مقادیر منفی</option>
                    </select>
                  </div>

                  {/* Work Orders Table */}
                  <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-[#FFFFFF]">
                    <table className="min-w-[920px] w-full text-xs text-right border-collapse tabular-nums">
                      <thead>
                        <tr className="border-b border-[#D7D2C6] bg-[#243B5A] text-[#FAF8F3]">
                          <th className="px-3 py-2.5 font-semibold">شماره نامه دستور کار</th>
                          <th className="px-3 py-2.5 font-semibold text-center">تاریخ دستور کار</th>
                          <th className="px-3 py-2.5 font-semibold text-center">تعداد مصرفی</th>
                          <th className="px-3 py-2.5 font-semibold text-center">هزینه هر عدد (ریال)</th>
                          <th className="px-3 py-2.5 font-semibold text-center">جمع مصرفی (ریال)</th>
                          <th className="px-3 py-2.5 font-semibold">مناسبت</th>
                          <th className="px-3 py-2.5 font-semibold">
                            {selectedMetric.item.freeField1Label || DEFAULT_FREE_FIELD_1_LABEL}
                          </th>
                          <th className="px-3 py-2.5 font-semibold">
                            {selectedMetric.item.freeField2Label || DEFAULT_FREE_FIELD_2_LABEL}
                          </th>
                          <th className="px-2.5 py-2.5 font-semibold text-center w-24">عملیات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E5DE]">
                        {visibleWorkOrders.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-4 py-8 text-center text-[#788290]">
                              هنوز دستورکاری برای این موضوع ثبت نشده است.
                            </td>
                          </tr>
                        ) : (
                          visibleWorkOrders.map((wo) => (
                            <tr
                              key={wo.id}
                              className={
                                wo.hasNegativeQty || wo.hasNegativeUnitCost
                                  ? 'bg-[#FBF1F1]/70'
                                  : wo.isDuplicateLetter
                                    ? 'bg-[#FDF8EC]/70'
                                    : ''
                              }
                            >
                              <td className="px-3 py-2 font-medium text-[#1D3250]">
                                <div className="flex items-center gap-1.5">
                                  <span>{wo.letterNumber || '—'}</span>
                                  {wo.isDuplicateLetter && (
                                    <span
                                      title="شماره نامه تکراری در این پروژه"
                                      className="rounded bg-[#FDF8EC] border border-[#E6D3A7] px-1 text-[9.5px] text-[#785616]"
                                    >
                                      تکراری
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-2 text-center text-[#5B6573]">
                                {formatJalaliDate(wo.orderDate)}
                              </td>
                              <td
                                className={`px-3 py-2 text-center font-medium ${
                                  wo.hasNegativeQty ? 'text-[#9E3B3B] font-bold' : ''
                                }`}
                              >
                                {formatNumberFaSigned(wo.quantity, 2)}
                              </td>
                              <td
                                className={`px-3 py-2 text-center ${
                                  wo.hasNegativeUnitCost ? 'text-[#9E3B3B] font-bold' : ''
                                }`}
                              >
                                {formatNumberFaSigned(Math.round(wo.unitCost), 0)}
                              </td>
                              <td className="px-3 py-2 text-center bg-[#EEF3F9] font-bold text-[#1D3250]">
                                {formatNumberFaSigned(Math.round(wo.totalCost), 0)}
                              </td>
                              <td className="px-3 py-2 text-[#5B6573]">{wo.occasion || '—'}</td>
                              <td className="px-3 py-2 text-[#5B6573]">{wo.freeField1 || '—'}</td>
                              <td className="px-3 py-2 text-[#5B6573]">{wo.freeField2 || '—'}</td>
                              <td className="px-2.5 py-2">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => startEditWorkOrder(wo)}
                                    title="ویرایش دستورکار"
                                    className="rounded border border-[#D7D2C6] bg-white p-1 text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                                  >
                                    <Edit2 className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteWoTarget(wo)}
                                    title="حذف دستورکار"
                                    className="rounded border border-[#DFB8B8] bg-white p-1 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-[#243B5A] bg-[#E7F0EA] font-bold text-[#1D3250]">
                          <td colSpan={2} className="px-3 py-2.5 text-center">
                            جمع کل دستورکارهای این موضوع ({toPersianDigits(selectedMetric.workOrders.length)})
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            {formatNumberFaSigned(selectedMetric.consumedQuantity, 2)}
                          </td>
                          <td className="px-3 py-2.5 text-center text-[#526071]">—</td>
                          <td className="px-3 py-2.5 text-center">
                            {formatNumberFaSigned(Math.round(selectedMetric.consumedTotalCost), 0)}
                          </td>
                          <td colSpan={4} className="px-3 py-2.5 text-[10.5px] font-medium text-[#526071]">
                            بدون محدودیت تعداد ردیف (نامحدود)
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ================= TAB 4: DASHBOARD ================= */}
      {subTab === 'dashboard' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <CostControlDonutChart
              title="وضعیت مصرف واقعی و مانده اعتبار کل موضوعات (ریال)"
              subtitle="مبنا: کارکرد تأییدشده یکتا + هزینه‌های مستقل (تعهد دستورکار جداگانه نمایش داده می‌شود)"
              unit="rial"
              consumedLabel={
                topicActual.anyNeedsOverlapReview
                  ? 'مبنای تأییدشده (هم‌پوشانی نامشخص)'
                  : topicActual.totalExpenseDocsAmountRial > 0
                    ? 'مصرف مؤثر (بدون دوباره‌شماری)'
                    : 'کارکرد تأییدشده (مصرف واقعی)'
              }
              remainingLabel={
                topicActual.anyNeedsOverlapReview
                  ? 'مانده نهایی: نامشخص؛ نیازمند بررسی'
                  : 'مانده اعتبار موضوعات'
              }
              centerLabel={
                topicActual.anyNeedsOverlapReview
                  ? 'نیازمند بررسی هم‌پوشانی'
                  : 'درصد مصرف واقعی'
              }
              warningBadgeText={
                topicActual.anyNeedsOverlapReview ? 'نامشخص؛ نیازمند بررسی هم‌پوشانی' : undefined
              }
              initialTotal={topicActual.totalInitialCost}
              consumed={topicActual.totalEffectiveConsumedAmountRial}
              remaining={topicActual.totalRemainingAfterEffectiveRial}
              consumedPercent={
                topicActual.anyNeedsOverlapReview ? null : topicActual.costConsumedPercent
              }
              remainingPercent={
                topicActual.anyNeedsOverlapReview ? null : topicActual.costRemainingPercent
              }
              formulaNote={
                topicActual.anyNeedsOverlapReview
                  ? `وضعیت نهایی: نامشخص؛ نیازمند بررسی | اعتبار اولیه: ${formatRialFaSigned(topicActual.totalInitialCost)} | مبنای قطعی مصرف: ${formatRialFaSigned(topicActual.totalEffectiveConsumedAmountRial)} | مبلغ مبهم: ${formatRialFaSigned(topicActual.totalAmbiguousExpensesRial ?? 0)}`
                  : `اعتبار اولیه: ${formatRialFaSigned(topicActual.totalInitialCost)} | تعهد دستورکارها: ${formatRialFaSigned(topicActual.totalCommittedCost)} | کارکرد تأییدشده: ${formatRialFaSigned(topicActual.totalApprovedAmount)} | اسناد هزینه: ${formatRialFaSigned(topicActual.totalExpenseDocsAmountRial)}`
              }
            />
            {topicActual.hasHeterogeneousUnits ? (
              <div className="rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-4 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-[#1D3250]">
                    جمع‌بندی مقداری به تفکیک واحد اندازه‌گیری
                  </h4>
                  <p className="mt-0.5 text-[11px] text-[#5B6573]">
                    چون واحدهای اندازه‌گیری موضوعات متفاوت هستند، از جمع‌زدن نادرست آن‌ها جلوگیری شده است. مبنای مصرف فقط کارکرد تأییدشده یکتا است.
                  </p>
                </div>
                <div className="space-y-2.5">
                  {topicActual.unitSummaries.map((u) => {
                    const pct = Math.max(0, Math.min(100, u.consumedPercent ?? 0));
                    return (
                      <div key={u.unit} className="rounded-lg border border-[#E2DDD2] bg-white p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#1D3250]">
                            واحد «{u.unit}» ({toPersianDigits(u.itemsCount)} موضوع)
                          </span>
                          <span className="font-bold text-[#243B5A] tabular-nums">
                            {formatPercentFa(u.consumedPercent)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECE7DC]">
                          <div
                            className={`h-full rounded-full ${
                              (u.consumedPercent ?? 0) > 100 ? 'bg-[#9E3B3B]' : 'bg-[#243B5A]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-1 text-[10.5px] text-[#5B6573] tabular-nums">
                          <span>تأییدشده: {formatNumberFaSigned(u.approvedQuantity, 2)}</span>
                          <span>تعهد دستورکارها: {formatNumberFaSigned(u.committedQuantity, 2)}</span>
                          <span>مانده موضوع: {formatNumberFaSigned(u.remainingQuantity, 2)}</span>
                          <span>اولیه: {formatNumberFaSigned(u.initialQuantity, 2)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <CostControlDonutChart
                title="وضعیت کارکرد تأییدشده تعدادی موضوعات"
                subtitle={
                  topicActual.unitSummaries[0]
                    ? `واحد: ${topicActual.unitSummaries[0].unit} · تعهد دستورکارها: ${formatNumberFaSigned(topicActual.unitSummaries[0].committedQuantity, 2)} ${topicActual.unitSummaries[0].unit}`
                    : 'مجموع کارکرد تأییدشده یکتا در مقایسه با مقدار اولیه موضوعات فعال'
                }
                unit="qty"
                consumedLabel="کارکرد تأییدشده (مصرف واقعی)"
                remainingLabel="مانده پس از کارکرد تأییدشده"
                centerLabel="درصد کارکرد تأییدشده"
                initialTotal={topicActual.unitSummaries[0]?.initialQuantity ?? 0}
                consumed={topicActual.unitSummaries[0]?.approvedQuantity ?? 0}
                remaining={topicActual.unitSummaries[0]?.remainingQuantity ?? 0}
                consumedPercent={topicActual.unitSummaries[0]?.consumedPercent ?? null}
                remainingPercent={topicActual.unitSummaries[0]?.remainingPercent ?? null}
              />
            )}
          </div>

          {summary.allWarnings.length > 0 && (
            <div className="rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#9E3B3B]">
                <AlertTriangle className="h-4 w-4" />
                <span>هشدارها و کنترل‌های مغایرت پروژه ({toPersianDigits(summary.allWarnings.length)})</span>
              </div>
              <ul className="space-y-1 text-xs leading-5 text-[#8A2E2E] list-disc pr-5">
                {summary.allWarnings.map((w) => (
                  <li key={w.id}>{w.message}</li>
                ))}
              </ul>
            </div>
          )}

          {summary.activeMetrics.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-[#1D3250]">
                  نمودارهای موضوعی (مصرف مالی هر موضوع)
                </h4>
                <button
                  type="button"
                  onClick={() => setShowTopicDonutsInDash((v) => !v)}
                  className="rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#ECE7DC] cursor-pointer"
                >
                  {showTopicDonutsInDash
                    ? 'پنهان کردن نمودارهای موضوعی'
                    : `نمایش نمودار ${toPersianDigits(summary.activeMetrics.length)} موضوع`}
                </button>
              </div>
              {showTopicDonutsInDash && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {summary.activeMetrics.map((m) => (
                    <CostControlDonutChart
                      key={m.item.id}
                      title={m.item.title}
                      subtitle={`${toPersianDigits(m.workOrders.length)} دستورکار ثبت‌شده`}
                      unit="rial"
                      size="sm"
                      initialTotal={m.initialTotalCost}
                      consumed={m.consumedTotalCost}
                      remaining={m.remainingTotalCost}
                      consumedPercent={m.costConsumedPercent}
                      remainingPercent={m.costRemainingPercent}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 5: DETAILED REPORT ================= */}
      {subTab === 'report' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-4">
            <div className="space-y-0.5 text-xs">
              <div className="font-bold text-[#1D3250]">
                گزارش تفصیلی کنترل مصرف و هزینه — {project.title} ({project.code})
              </div>
              <div className="text-[#5B6573]">
                تاریخ تهیه گزارش: {formatJalaliDate(todayIsoDate())}
                {project.contractor ? ` · پیمانکار: ${project.contractor}` : ''}
                {project.supervisorName ? ` · ناظر: ${project.supervisorName}` : ''}
              </div>
            </div>

            {summary.itemMetrics.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-[#5B6573]">گزارش تفصیلی یک موضوع:</label>
                <select
                  value={reportItemId || selectedItemId}
                  onChange={(e) => setReportItemId(e.target.value)}
                  className="h-8 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs text-[#1D3250]"
                >
                  {summary.itemMetrics.map((m) => (
                    <option key={m.item.id} value={m.item.id}>
                      {m.item.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <CostControlDonutChart
              title="نمودار کلی مصرف واقعی و مانده اعتبار موضوعات (ریال)"
              unit="rial"
              consumedLabel={
                topicActual.anyNeedsOverlapReview
                  ? 'مبنای تأییدشده (هم‌پوشانی نامشخص)'
                  : topicActual.totalExpenseDocsAmountRial > 0
                    ? 'مصرف مؤثر (بدون دوباره‌شماری)'
                    : 'کارکرد تأییدشده (مصرف واقعی)'
              }
              remainingLabel={
                topicActual.anyNeedsOverlapReview
                  ? 'مانده نهایی: نامشخص؛ نیازمند بررسی'
                  : 'مانده اعتبار موضوعات'
              }
              centerLabel={
                topicActual.anyNeedsOverlapReview
                  ? 'نیازمند بررسی هم‌پوشانی'
                  : 'درصد مصرف واقعی'
              }
              warningBadgeText={
                topicActual.anyNeedsOverlapReview ? 'نامشخص؛ نیازمند بررسی هم‌پوشانی' : undefined
              }
              initialTotal={topicActual.totalInitialCost}
              consumed={topicActual.totalEffectiveConsumedAmountRial}
              remaining={topicActual.totalRemainingAfterEffectiveRial}
              consumedPercent={
                topicActual.anyNeedsOverlapReview ? null : topicActual.costConsumedPercent
              }
              remainingPercent={
                topicActual.anyNeedsOverlapReview ? null : topicActual.costRemainingPercent
              }
              formulaNote={
                topicActual.anyNeedsOverlapReview
                  ? `وضعیت نهایی: نامشخص؛ نیازمند بررسی | مبلغ مبهم نیازمند تعیین تکلیف: ${formatRialFaSigned(topicActual.totalAmbiguousExpensesRial ?? 0)}`
                  : undefined
              }
            />
            {topicActual.hasHeterogeneousUnits ? (
              <div className="rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-4 space-y-2.5">
                <h4 className="text-xs font-bold text-[#1D3250]">
                  خلاصه مقداری به تفکیک واحد اندازه‌گیری (کارکرد تأییدشده)
                </h4>
                <div className="space-y-2">
                  {topicActual.unitSummaries.map((u) => (
                    <div
                      key={u.unit}
                      className="flex items-center justify-between rounded-lg border border-[#E2DDD2] bg-white px-3 py-2 text-xs tabular-nums"
                    >
                      <span className="font-semibold text-[#1D3250]">{u.unit}</span>
                      <span className="text-[#5B6573]">
                        تأییدشده: {formatNumberFaSigned(u.approvedQuantity, 2)} از{' '}
                        {formatNumberFaSigned(u.initialQuantity, 2)} ({formatPercentFa(u.consumedPercent)})
                        {' · '}تعهد: {formatNumberFaSigned(u.committedQuantity, 2)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <CostControlDonutChart
                title="نمودار کلی کارکرد تأییدشده و مانده تعدادی موضوعات"
                unit="qty"
                consumedLabel="کارکرد تأییدشده (مصرف واقعی)"
                remainingLabel="مانده پس از کارکرد تأییدشده"
                centerLabel="درصد کارکرد تأییدشده"
                initialTotal={topicActual.unitSummaries[0]?.initialQuantity ?? 0}
                consumed={topicActual.unitSummaries[0]?.approvedQuantity ?? 0}
                remaining={topicActual.unitSummaries[0]?.remainingQuantity ?? 0}
                consumedPercent={topicActual.unitSummaries[0]?.consumedPercent ?? null}
                remainingPercent={topicActual.unitSummaries[0]?.remainingPercent ?? null}
              />
            )}
          </div>

          {reportMetric && (
            <div className="rounded-xl border border-[#CAD6E6] bg-[#FFFFFF] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE7DC] pb-3">
                <div>
                  <h4 className="text-sm font-bold text-[#1D3250]">
                    گزارش تفصیلی موضوع: «{reportMetric.item.title}»
                  </h4>
                  <p className="text-xs text-[#5B6573]">
                    {reportMetric.item.analysisNote || 'بدون توضیح آنالیز'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleRunExport('single-item', 'xlsx', reportMetric.item.id)}
                    className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-2.5 py-1 text-[11px] font-medium text-[#1E4D38] cursor-pointer"
                  >
                    Excel موضوع
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleRunExport('single-item', 'docx', reportMetric.item.id)}
                    className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] cursor-pointer"
                  >
                    Word موضوع
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleRunExport('single-item', 'pdf', reportMetric.item.id)}
                    className="rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-2.5 py-1 text-[11px] font-medium text-[#9E3B3B] cursor-pointer"
                  >
                    PDF موضوع
                  </button>
                </div>
              </div>

              {(() => {
                const rt = topicActual.byTopicId[reportMetric.item.id];
                const hasExp = (rt?.expenseDocsAmountRial ?? 0) > 0;
                return (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <CostControlDonutChart
                      title={`مصرف واقعی مالی — ${reportMetric.item.title}`}
                      unit="rial"
                      size="sm"
                      consumedLabel={
                        rt?.needsOverlapReview
                          ? 'مبنای تأییدشده (هم‌پوشانی نامشخص)'
                          : hasExp
                            ? 'مصرف مؤثر (بدون دوباره‌شماری)'
                            : 'کارکرد تأییدشده (مصرف واقعی)'
                      }
                      remainingLabel={
                        rt?.needsOverlapReview
                          ? 'مانده نهایی: نامشخص؛ نیازمند بررسی'
                          : 'مانده اعتبار موضوع'
                      }
                      centerLabel={
                        rt?.needsOverlapReview ? 'نیازمند بررسی هم‌پوشانی' : 'درصد مصرف واقعی'
                      }
                      warningBadgeText={
                        rt?.needsOverlapReview ? 'نامشخص؛ نیازمند بررسی هم‌پوشانی' : undefined
                      }
                      initialTotal={rt?.initialTotalCost ?? reportMetric.initialTotalCost}
                      consumed={rt?.effectiveConsumedAmountRial ?? 0}
                      remaining={rt?.remainingAmountAfterEffectiveRial ?? reportMetric.initialTotalCost}
                      consumedPercent={rt?.needsOverlapReview ? null : (rt?.costConsumedPercent ?? null)}
                      remainingPercent={rt?.needsOverlapReview ? null : (rt?.costRemainingPercent ?? null)}
                      formulaNote={
                        rt?.needsOverlapReview
                          ? `وضعیت نهایی: نامشخص؛ نیازمند بررسی | بازه محتمل: ${formatRialFaSigned(rt.minPossibleConsumedRial ?? rt.effectiveConsumedAmountRial)} تا ${formatRialFaSigned(rt.maxPossibleConsumedRial ?? rt.effectiveConsumedAmountRial)}`
                          : undefined
                      }
                    />
                    <CostControlDonutChart
                      title={`کارکرد تأییدشده تعدادی — ${reportMetric.item.title}`}
                      unit="qty"
                      size="sm"
                      consumedLabel="کارکرد تأییدشده"
                      remainingLabel="مانده موضوع"
                      centerLabel="درصد کارکرد تأییدشده"
                      initialTotal={rt?.initialQuantity ?? reportMetric.initialQuantity}
                      consumed={rt?.approvedQuantity ?? 0}
                      remaining={rt?.remainingQuantity ?? reportMetric.initialQuantity}
                      consumedPercent={rt?.qtyConsumedPercent ?? null}
                      remainingPercent={rt?.qtyRemainingPercent ?? null}
                    />
                  </div>
                );
              })()}

              {reportMetric.warnings.length > 0 && (
                <div className="rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] p-3 text-xs text-[#8A2E2E] space-y-1">
                  {reportMetric.warnings.map((w) => (
                    <div key={w.id}>• {w.message}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 6: EXPORTS ================= */}
      {subTab === 'exports' && (
        <div className="rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] p-5 space-y-4">
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-[#1D3250]">
              مرکز خروجی‌های رسمی کنترل مصرف و هزینه ({project.code})
            </h4>
            <p className="text-xs leading-5 text-[#5B6573]">
              تمام خروجی‌ها منحصراً از اطلاعات همین پروژه تولید می‌شوند. فایل Excel شامل فرمول‌های
              زنده جمع و تفاضل و شیت مستقل برای هر موضوع است؛ خروجی‌های Word و PDF رسمی، راست‌چین و
              دارای نمودار دوناتی و هشدارهای فعال هستند.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(
              [
                {
                  scope: 'full-project' as CostControlExportScope,
                  title: 'گزارش کامل کنترل مصرف و هزینه پروژه',
                  desc: 'شامل داشبورد خلاصه، جدول جمع‌بندی ۱۱ ستونه و تمام دستورکارهای هر موضوع (در Excel هر موضوع شیت مجزا دارد).',
                },
                {
                  scope: 'executive-summary' as CostControlExportScope,
                  title: 'گزارش خلاصه مدیریتی پروژه',
                  desc: 'شاخص‌های کلیدی مصرف، مانده تعدادی و مالی، نمودار دوناتی کل پروژه و فهرست هشدارهای فعال.',
                },
                {
                  scope: 'single-item' as CostControlExportScope,
                  title: 'گزارش تفصیلی یک موضوع',
                  desc: 'وضعیت تعدادی و ریالی، نمودار دوناتی و فهرست دستورکارهای موضوع انتخاب‌شده.',
                },
                {
                  scope: 'item-work-orders' as CostControlExportScope,
                  title: 'فهرست دستورکارهای یک موضوع',
                  desc: 'جدول ۸ ستونه دستورکارها با ستون‌های آزاد قابل ویرایش و ردیف جمع کل.',
                },
              ]
            ).map((card) => {
              const needsTopic = card.scope === 'single-item' || card.scope === 'item-work-orders';
              const isSelected = exportScope === card.scope;
              return (
                <div
                  key={card.scope}
                  onClick={() => setExportScope(card.scope)}
                  className={`rounded-xl border p-4 space-y-3 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[#243B5A] bg-[#F4F7FB]'
                      : 'border-[#E2DDD2] bg-[#FAF8F3] hover:bg-[#F2EEE6]'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-[#1D3250]">{card.title}</div>
                    <p className="text-[11px] leading-5 text-[#5B6573]">{card.desc}</p>
                  </div>

                  {needsTopic && (
                    <select
                      value={reportItemId || selectedItemId}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setReportItemId(e.target.value)}
                      className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-xs text-[#1D3250]"
                    >
                      {summary.itemMetrics.length === 0 ? (
                        <option value="">موضوعی ثبت نشده است</option>
                      ) : (
                        summary.itemMetrics.map((m) => (
                          <option key={m.item.id} value={m.item.id}>
                            {m.item.title}
                          </option>
                        ))
                      )}
                    </select>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={exportBusy || (needsTopic && !reportMetric)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRunExport(card.scope, 'xlsx');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#2D6A4F] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#245740] disabled:opacity-50 cursor-pointer"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      <span>Excel (.xlsx)</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportBusy || (needsTopic && !reportMetric)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRunExport(card.scope, 'docx');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#354F73] disabled:opacity-50 cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Word (.docx)</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportBusy || (needsTopic && !reportMetric)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRunExport(card.scope, 'pdf');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#9E3B3B] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-medium text-[#9E3B3B] hover:bg-[#FBF1F1] disabled:opacity-50 cursor-pointer"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      <span>PDF (.pdf)</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Confirm Delete Work Order */}
      {deleteWoTarget && (
        <ConfirmDialog
          open={true}
          title="تأیید حذف دستورکار"
          message={`آیا از حذف دستورکار «${deleteWoTarget.letterNumber || 'بدون شماره'}» با تعداد ${formatNumberFaSigned(deleteWoTarget.quantity, 2)} و جمع مصرفی ${formatRialFaSigned(calculateWorkOrderRowTotal(deleteWoTarget.quantity, deleteWoTarget.unitCost))} مطمئن هستید؟`}
          confirmLabel="بله، حذف دستورکار"
          cancelLabel="انصراف"
          danger
          requireAcknowledge
          onConfirm={() => void handleConfirmDeleteWorkOrder()}
          onCancel={() => setDeleteWoTarget(null)}
        />
      )}

      {/* Confirm Permanent Delete Item */}
      {deleteItemTarget && (
        <ConfirmDialog
          open={true}
          title="تأیید حذف دائمی موضوع"
          message={
            ledger.workOrders.some((w) => w.itemId === deleteItemTarget.id)
              ? `موضوع «${deleteItemTarget.title}» دارای سابقه دستورکار است. برای حفظ سوابق، توصیه می‌شود به‌جای حذف، از گزینه «بایگانی» استفاده کنید. آیا همچنان مایل به حذف دائمی این موضوع و تمام دستورکارهای آن هستید؟`
              : `آیا از حذف دائمی موضوع «${deleteItemTarget.title}» مطمئن هستید؟`
          }
          confirmLabel="بله، حذف دائمی"
          cancelLabel="انصراف"
          danger
          requireAcknowledge
          onConfirm={() => void handleConfirmDeleteItem()}
          onCancel={() => setDeleteItemTarget(null)}
        />
      )}
    </div>
  );
};
