import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit2,
  FileDown,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Layers,
  LayoutDashboard,
  Link2,
  Loader2,
  MailCheck,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  ActionItem,
  DocumentItem,
  FinancialEvent,
  LetterheadConfig,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../../../types';
import { calculateProjectFinancialLedger } from '../../../utils/financialLedger';
import {
  formatJalaliDate,
  generateId,
  todayIsoDate,
  toPersianDigits,
} from '../../../utils/format';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import {
  requestGlobalConfirm,
  runWithConfirmBypass,
} from '../../../utils/globalConfirm';
import {
  computeManagementInsights,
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
import {
  exportCostControlReport,
  ProjectControlExportContext,
  REPORT_SCOPE_META,
} from '../exports';
import {
  COST_CONTROL_FALLBACK_KEY,
  COST_CONTROL_STORAGE_STATUS_EVENT,
  COST_CONTROL_UPDATED_EVENT,
  CostControlStorageStatus,
  deleteProjectRelation,
  getCostControlStorageStatus,
  loadProjectCostControlLedger,
  loadProjectRelations,
  PROJECT_RELATIONS_FALLBACK_KEY,
  saveProjectCostControlLedger,
  saveProjectRelation,
} from '../storage';
import {
  COMMON_MEASUREMENT_UNITS,
  CostControlExportFormat,
  CostControlExportScope,
  CostControlHistoryEntry,
  CostControlItem,
  CostControlItemStatus,
  CostControlTrackingMode,
  IntegratedFinancialBreakdown,
  PROJECT_RELATION_TYPES,
  ProjectControlEntityLink,
  ProjectControlHubTab,
  ProjectCostControlLedger,
  ProjectRelation,
  ProjectRelationType,
  StageExtendedControl,
} from '../types';
import { CostControlDonutChart } from './CostControlDonutChart';
import { ProjectCostControlModule } from './ProjectCostControlModule';

interface ProjectControlHubProps {
  project: Project;
  allProjects: Project[];
  budget?: ProjectBudget;
  payments?: PaymentRecord[];
  statements: ProgressStatement[];
  financialEvents: FinancialEvent[];
  projectActions: ActionItem[];
  projectDocs: DocumentItem[];
  letterhead: LetterheadConfig;
  searchQuery?: string;
  onOpenStagesEditor?: () => void;
  onOpenActionsTab?: () => void;
  onOpenProject?: (projectId: string) => void;
}

function parseSignedNumber(raw: string): number | null {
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
  const entry: CostControlHistoryEntry = {
    id: generateId('hist'),
    timestamp: new Date().toISOString(),
    action,
    summary,
  };
  return [entry, ...(prev ?? [])].slice(0, 30);
}

export const ProjectControlHub: React.FC<ProjectControlHubProps> = ({
  project,
  allProjects,
  budget,
  payments = [],
  statements,
  financialEvents,
  projectActions,
  projectDocs,
  letterhead,
  searchQuery = '',
  onOpenStagesEditor,
  onOpenActionsTab,
  onOpenProject,
}) => {
  const [hubTab, setHubTab] = useState<ProjectControlHubTab>('dashboard');
  const [ledger, setLedger] = useState<ProjectCostControlLedger>(() =>
    createEmptyCostControlLedger(project.id)
  );
  const [relations, setRelations] = useState<ProjectRelation[]>([]);
  const [loading, setLoading] = useState(true);
  const [childRefreshKey, setChildRefreshKey] = useState(0);
  const [exportBusy, setExportBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [storageStatus, setStorageStatus] = useState<CostControlStorageStatus>(() =>
    getCostControlStorageStatus()
  );
  const [staleWarning, setStaleWarning] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const lastRevisionRef = React.useRef<number>(0);
  const selfUpdatedAtRef = React.useRef<number>(0);

  // Stage extended control inline editor
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [stageActualStart, setStageActualStart] = useState('');
  const [stageExecutor, setStageExecutor] = useState('');
  const [stageDelayReason, setStageDelayReason] = useState('');
  const [stageCorrective, setStageCorrective] = useState('');
  const [stageNotes, setStageNotes] = useState('');

  // Topic editor state
  const [topicFormOpen, setTopicFormOpen] = useState(false);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [tTitle, setTTitle] = useState('');
  const [tActivityType, setTActivityType] = useState('');
  const [tTrackingMode, setTTrackingMode] = useState<CostControlTrackingMode>('quantity');
  const [tUnit, setTUnit] = useState('عدد');
  const [tInitQty, setTInitQty] = useState('');
  const [tInitCost, setTInitCost] = useState('');
  const [tProgress, setTProgress] = useState(0);
  const [tStatus, setTStatus] = useState<CostControlItemStatus>('در حال انجام');
  const [tResponsible, setTResponsible] = useState('');
  const [tExecutor, setTExecutor] = useState('');
  const [tStartDate, setTStartDate] = useState('');
  const [tEndDate, setTEndDate] = useState('');
  const [tStageIds, setTStageIds] = useState<string[]>([]);
  const [tNote, setTNote] = useState('');
  const [deleteTopicTarget, setDeleteTopicTarget] = useState<CostControlItem | null>(null);

  // Entity link editor (for existing Actions / Documents)
  const [linkingEntity, setLinkingEntity] = useState<{
    entityType: 'action' | 'document';
    entityId: string;
    label: string;
  } | null>(null);
  const [linkStageIds, setLinkStageIds] = useState<string[]>([]);
  const [linkItemIds, setLinkItemIds] = useState<string[]>([]);
  const [linkWoIds, setLinkWoIds] = useState<string[]>([]);
  const [linkNotes, setLinkNotes] = useState('');
  const [docPendingOnly, setDocPendingOnly] = useState(false);

  // Cross-project relation form state
  const [relTargetId, setRelTargetId] = useState('');
  const [relType, setRelType] = useState<ProjectRelationType>('مرتبط');
  const [relDesc, setRelDesc] = useState('');
  const [relStatus, setRelStatus] = useState<ProjectRelation['status']>('فعال');
  const [relDate, setRelDate] = useState(todayIsoDate());
  const [relDocId, setRelDocId] = useState('');
  const [deleteRelTarget, setDeleteRelTarget] = useState<ProjectRelation | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFeedback(null);
    setEditingStageId(null);
    setTopicFormOpen(false);
    setLinkingEntity(null);

    void Promise.all([
      loadProjectCostControlLedger(project.id),
      loadProjectRelations(project.id),
    ])
      .then(([loadedLedger, loadedRelations]) => {
        if (!active) return;
        lastRevisionRef.current = loadedLedger.revision ?? 0;
        setLedger(loadedLedger);
        setRelations(loadedRelations);
        setStaleWarning(false);
        setStorageStatus(getCostControlStorageStatus());
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setStorageStatus(getCostControlStorageStatus());
        setFeedback({
          tone: 'error',
          text: err instanceof Error ? err.message : 'خطا در بارگذاری اطلاعات کنترل پروژه.',
        });
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [project.id, reloadTick]);

  useEffect(() => {
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId && detail.projectId !== project.id) return;
      if (Date.now() - selfUpdatedAtRef.current < 300) return;
      setStaleWarning(true);
    };
    const onStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<CostControlStorageStatus>).detail;
      setStorageStatus(detail ?? getCostControlStorageStatus());
    };
    const onStorage = (ev: StorageEvent) => {
      if (
        !ev.key ||
        ev.key === COST_CONTROL_FALLBACK_KEY ||
        ev.key === PROJECT_RELATIONS_FALLBACK_KEY
      ) {
        setStaleWarning(true);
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

  const persistLedger = useCallback(
    async (
      next: ProjectCostControlLedger,
      notifyChild = true
    ): Promise<ProjectCostControlLedger | null> => {
      const baseRevision = ledger.revision ?? lastRevisionRef.current ?? 0;
      const ok = await requestGlobalConfirm({
        kind: 'update',
        title: 'تأیید ثبت تغییرات کنترل پروژه',
        message: `آیا ذخیره این تغییرات در دفتر کنترل پروژه «${project.title}» را تأیید می‌کنید؟`,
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
        lastRevisionRef.current = saved.revision ?? baseRevision + 1;
        setLedger(saved);
        setStaleWarning(false);
        setStorageStatus(getCostControlStorageStatus());
        if (notifyChild) setChildRefreshKey((k) => k + 1);
        return saved;
      } catch (err) {
        setStorageStatus(getCostControlStorageStatus());
        setFeedback({
          tone: 'error',
          text: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی دفتر کنترل پروژه.',
        });
        throw err;
      }
    },
    [project.id, project.title, ledger]
  );

  const summary = useMemo(
    () => computeProjectCostControlSummary(project.id, ledger.items, ledger.workOrders),
    [project.id, ledger.items, ledger.workOrders]
  );

  const topicActual = useMemo(
    () => computeTopicActualConsumptionSummary(project.id, ledger),
    [project.id, ledger]
  );

  // Real financial ledger powered by existing repo single-source-of-truth engine
  const projectFinLedger = useMemo(
    () =>
      calculateProjectFinancialLedger(
        project,
        budget,
        statements,
        payments,
        financialEvents
      ),
    [project, budget, payments, statements, financialEvents]
  );

  // Strictly separated 9 financial indicators (no mixing or double-counting!)
  const financial: IntegratedFinancialBreakdown = useMemo(
    () => ({
      approvedCredit: projectFinLedger.approvedCredit,
      allocatedCredit: projectFinLedger.allocatedCredit,
      estimatedTopicsCredit: summary.totalInitialCost,
      committedAmount: projectFinLedger.committedAmount,
      workOrderActualCost: summary.totalConsumedCost,
      submittedStatementsAmount: projectFinLedger.submittedGrossTotal,
      approvedStatementsAmount: projectFinLedger.approvedPayableTotal,
      confirmedPaidAmount: projectFinLedger.confirmedPaidTotal,
      usableRemainingCredit: projectFinLedger.usableRemainingCredit,
    }),
    [projectFinLedger, summary.totalInitialCost, summary.totalConsumedCost]
  );

  const today = todayIsoDate();
  const delayedStagesCount = useMemo(
    () => project.stages.filter((s) => (s.delayDays ?? 0) > 0).length,
    [project.stages]
  );
  const stagesAverageProgress = useMemo(() => {
    if (project.stages.length === 0) return 0;
    return Math.round(
      project.stages.reduce((acc, s) => acc + (s.progressPercent ?? 0), 0) /
        project.stages.length
    );
  }, [project.stages]);
  const openActionsCount = useMemo(
    () =>
      projectActions.filter(
        (a) => a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده'
      ).length,
    [projectActions]
  );
  const overdueActionsCount = useMemo(
    () =>
      projectActions.filter(
        (a) =>
          (a.status === 'عقب‌افتاده') ||
          (a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده' && a.dueDate && a.dueDate < today)
      ).length,
    [projectActions, today]
  );
  const pendingDocsCount = useMemo(
    () => projectDocs.filter((d) => d.status === 'نیازمند پیگیری').length,
    [projectDocs]
  );

  const insights = useMemo(
    () =>
      computeManagementInsights({
        summary,
        financial,
        delayedStagesCount,
        stagesAverageProgress,
        overdueActionsCount,
        pendingDocsCount,
      }),
    [
      summary,
      financial,
      delayedStagesCount,
      stagesAverageProgress,
      overdueActionsCount,
      pendingDocsCount,
    ]
  );

  const exportContext: ProjectControlExportContext = useMemo(
    () => ({
      financial,
      stages: project.stages,
      stageControls: ledger.stageControls ?? [],
      actions: projectActions,
      documents: projectDocs,
      relations,
      allProjects,
      entityLinks: ledger.entityLinks ?? [],
    }),
    [financial, project.stages, ledger.stageControls, ledger.entityLinks, projectActions, projectDocs, relations, allProjects]
  );

  const projectMeta = useMemo(
    () => ({
      id: project.id,
      code: project.code,
      title: project.title,
      type: project.type,
      status: project.status,
      location: project.location,
      contractor: project.contractor,
      supervisorName: project.supervisorName,
      responsibleDepartment: project.responsibleDepartment,
    }),
    [project]
  );

  const stageCtrlMap = useMemo(
    () => new Map((ledger.stageControls ?? []).map((s) => [s.stageId, s])),
    [ledger.stageControls]
  );

  const otherProjects = useMemo(
    () => allProjects.filter((p) => p.id !== project.id),
    [allProjects, project.id]
  );

  const projectById = useMemo(
    () => new Map(allProjects.map((p) => [p.id, p])),
    [allProjects]
  );

  // ==================== STAGE EXTENDED CONTROL HANDLERS ====================
  const openStageEditor = (stageId: string) => {
    const existing = stageCtrlMap.get(stageId);
    const base = project.stages.find((s) => s.id === stageId);
    setEditingStageId(stageId);
    setStageActualStart(existing?.actualStartDate || '');
    setStageExecutor(existing?.executorName || '');
    setStageDelayReason(existing?.delayReason || base?.delayReason || '');
    setStageCorrective(existing?.correctiveAction || base?.correctiveAction || '');
    setStageNotes(existing?.notes || base?.notes || '');
  };

  const handleSaveStageControl = async () => {
    if (!editingStageId) return;
    const updatedCtrl: StageExtendedControl = {
      stageId: editingStageId,
      actualStartDate: stageActualStart || undefined,
      executorName: stageExecutor.trim() || undefined,
      delayReason: stageDelayReason.trim() || undefined,
      correctiveAction: stageCorrective.trim() || undefined,
      notes: stageNotes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    const nextList = [
      ...(ledger.stageControls ?? []).filter((s) => s.stageId !== editingStageId),
      updatedCtrl,
    ];
    try {
      const saved = await persistLedger({ ...ledger, stageControls: nextList });
      if (!saved) return;
      setEditingStageId(null);
      setFeedback({ tone: 'success', text: 'اطلاعات کنترلی مرحله ذخیره شد.' });
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  // ==================== TOPIC CRUD HANDLERS ====================
  const openNewTopicForm = () => {
    setEditingTopicId(null);
    setTTitle('');
    setTActivityType('');
    setTTrackingMode('quantity');
    setTUnit('عدد');
    setTInitQty('');
    setTInitCost('');
    setTProgress(0);
    setTStatus('در حال انجام');
    setTResponsible('');
    setTExecutor('');
    setTStartDate('');
    setTEndDate('');
    setTStageIds([]);
    setTNote('');
    setTopicFormOpen(true);
  };

  const openEditTopicForm = (item: CostControlItem) => {
    setEditingTopicId(item.id);
    setTTitle(item.title);
    setTActivityType(item.activityType || '');
    setTTrackingMode(getEffectiveTrackingMode(item));
    setTUnit(getEffectiveUnit(item));
    setTInitQty(item.initialQuantity === null ? '' : String(item.initialQuantity));
    setTInitCost(item.initialTotalCost === null ? '' : String(item.initialTotalCost));
    setTProgress(item.executionProgress ?? 0);
    setTStatus(item.status || 'در حال انجام');
    setTResponsible(item.responsibleName || '');
    setTExecutor(item.executorName || '');
    setTStartDate(item.expectedStartDate || '');
    setTEndDate(item.expectedEndDate || '');
    setTStageIds(item.linkedStageIds ?? []);
    setTNote(item.managementNote || '');
    setTopicFormOpen(true);
  };

  const handleSaveTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = tTitle.trim();
    if (!title) {
      setFeedback({ tone: 'error', text: 'وارد کردن عنوان موضوع الزامی است.' });
      return;
    }
    const parsedQty = parseSignedNumber(tInitQty);
    const parsedCost = parseSignedNumber(tInitCost);
    const clampedProgress = Math.max(0, Math.min(100, Math.round(tProgress)));
    const cleanedUnit =
      tUnit.trim() ||
      (tTrackingMode === 'lump-sum'
        ? 'مقطوع'
        : tTrackingMode === 'milestone'
          ? 'مرحله'
          : 'عدد');
    const now = new Date().toISOString();

    let nextItems: CostControlItem[];
    if (editingTopicId) {
      nextItems = ledger.items.map((it) =>
        it.id === editingTopicId
          ? {
              ...it,
              title,
              activityType: tActivityType.trim() || undefined,
              trackingMode: tTrackingMode,
              unit: cleanedUnit,
              initialQuantity: parsedQty,
              initialTotalCost: parsedCost,
              executionProgress: clampedProgress,
              status: tStatus,
              responsibleName: tResponsible.trim() || undefined,
              executorName: tExecutor.trim() || undefined,
              expectedStartDate: tStartDate || undefined,
              expectedEndDate: tEndDate || undefined,
              linkedStageIds: tStageIds,
              managementNote: tNote.trim(),
              changeHistory: appendHistory(
                it.changeHistory,
                'ویرایش موضوع',
                `وضعیت: ${tStatus} · پیشرفت اجرایی: ${toPersianDigits(clampedProgress)}٪`
              ),
              updatedAt: now,
            }
          : it
      );
    } else {
      const created: CostControlItem = {
        id: generateId('cc_item'),
        projectId: project.id,
        title,
        analysisNote: '',
        initialQuantity: parsedQty,
        initialTotalCost: parsedCost,
        managementNote: tNote.trim(),
        freeField1Label: DEFAULT_FREE_FIELD_1_LABEL,
        freeField2Label: DEFAULT_FREE_FIELD_2_LABEL,
        archived: false,
        order: ledger.items.length,
        activityType: tActivityType.trim() || undefined,
        trackingMode: tTrackingMode,
        unit: cleanedUnit,
        executionProgress: clampedProgress,
        status: tStatus,
        responsibleName: tResponsible.trim() || undefined,
        executorName: tExecutor.trim() || undefined,
        expectedStartDate: tStartDate || undefined,
        expectedEndDate: tEndDate || undefined,
        linkedStageIds: tStageIds,
        changeHistory: appendHistory([], 'ایجاد موضوع', `تعریف موضوع «${title}» (${cleanedUnit})`),
        createdAt: now,
        updatedAt: now,
      };
      nextItems = [...ledger.items, created];
    }

    try {
      const saved = await persistLedger({ ...ledger, items: nextItems });
      if (!saved) return;
      setTopicFormOpen(false);
      setEditingTopicId(null);
      setFeedback({
        tone: 'success',
        text: editingTopicId
          ? `موضوع «${title}» به‌روزرسانی شد.`
          : `موضوع «${title}» با موفقیت ثبت شد.`,
      });
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  const handleConfirmDeleteTopic = async () => {
    if (!deleteTopicTarget) return;
    const nextItems = ledger.items.filter((i) => i.id !== deleteTopicTarget.id);
    const nextWos = ledger.workOrders.filter((w) => w.itemId !== deleteTopicTarget.id);
    try {
      const saved = await runWithConfirmBypass(() =>
        persistLedger({ ...ledger, items: nextItems, workOrders: nextWos })
      );
      if (!saved) return;
      setDeleteTopicTarget(null);
      setFeedback({ tone: 'success', text: 'موضوع و دستورکارهای وابسته حذف شدند.' });
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  // ==================== ENTITY LINK HANDLERS ====================
  const openLinkEditor = (
    entityType: 'action' | 'document',
    entityId: string,
    label: string
  ) => {
    const existing = (ledger.entityLinks ?? []).find(
      (l) => l.entityType === entityType && l.entityId === entityId
    );
    setLinkingEntity({ entityType, entityId, label });
    setLinkStageIds(existing?.stageIds ?? []);
    setLinkItemIds(existing?.itemIds ?? []);
    setLinkWoIds(existing?.workOrderIds ?? []);
    setLinkNotes(existing?.notes ?? '');
  };

  const handleSaveEntityLink = async () => {
    if (!linkingEntity) return;
    const existing = (ledger.entityLinks ?? []).find(
      (l) =>
        l.entityType === linkingEntity.entityType &&
        l.entityId === linkingEntity.entityId
    );
    const nextLink: ProjectControlEntityLink = {
      id: existing?.id || generateId('pc_link'),
      projectId: project.id,
      entityType: linkingEntity.entityType,
      entityId: linkingEntity.entityId,
      stageIds: linkStageIds,
      itemIds: linkItemIds,
      workOrderIds: linkWoIds,
      notes: linkNotes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    const nextLinks = [
      ...(ledger.entityLinks ?? []).filter(
        (l) =>
          !(
            l.entityType === linkingEntity.entityType &&
            l.entityId === linkingEntity.entityId
          )
      ),
      nextLink,
    ];
    try {
      const saved = await persistLedger({ ...ledger, entityLinks: nextLinks });
      if (!saved) return;
      setLinkingEntity(null);
      setFeedback({ tone: 'success', text: 'پیوند ارجاعی بدون تکرار داده ثبت شد.' });
    } catch {
      // error feedback is already set in persistLedger
    }
  };

  // ==================== CROSS-PROJECT RELATION HANDLERS ====================
  const handleAddRelation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!relTargetId) {
      setFeedback({ tone: 'error', text: 'لطفاً پروژه مقصد را انتخاب کنید.' });
      return;
    }
    const now = new Date().toISOString();
    const created: ProjectRelation = {
      id: generateId('proj_rel'),
      sourceProjectId: project.id,
      targetProjectId: relTargetId,
      type: relType,
      description: relDesc.trim(),
      registeredDate: relDate || todayIsoDate(),
      status: relStatus,
      referenceDocumentId: relDocId || undefined,
      createdAt: now,
      updatedAt: now,
    };
    const ok = await requestGlobalConfirm({
      kind: 'create',
      title: 'تأیید ثبت ارتباط بین دو پروژه',
      message: 'آیا ثبت این ارتباط دوطرفه بین پروژه‌ها را تأیید می‌کنید؟',
    });
    if (!ok) return;
    try {
      selfUpdatedAtRef.current = Date.now();
      await saveProjectRelation(created);
      const reloaded = await loadProjectRelations(project.id);
      setRelations(reloaded);
      setStaleWarning(false);
      setStorageStatus(getCostControlStorageStatus());
      setRelTargetId('');
      setRelDesc('');
      setRelDocId('');
      setFeedback({
        tone: 'success',
        text: 'ارتباط دوطرفه با پروژه منتخب ثبت شد (بدون ادغام یا دوباره‌شماری مالی).',
      });
    } catch (err) {
      setStorageStatus(getCostControlStorageStatus());
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در ثبت ارتباط بین دو پروژه.',
      });
    }
  };

  const handleConfirmDeleteRelation = async () => {
    if (!deleteRelTarget) return;
    try {
      selfUpdatedAtRef.current = Date.now();
      await runWithConfirmBypass(() =>
        deleteProjectRelation(deleteRelTarget.id, {
          expectedRevision: deleteRelTarget.revision,
        })
      );
      const reloaded = await loadProjectRelations(project.id);
      setRelations(reloaded);
      setStaleWarning(false);
      setStorageStatus(getCostControlStorageStatus());
      setDeleteRelTarget(null);
      setFeedback({ tone: 'success', text: 'ارتباط بین دو پروژه حذف شد.' });
    } catch (err) {
      setStorageStatus(getCostControlStorageStatus());
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در حذف ارتباط بین دو پروژه.',
      });
    }
  };

  // ==================== EXPORT HANDLER ====================
  const handleRunExport = async (
    scope: CostControlExportScope,
    format: CostControlExportFormat
  ) => {
    if (exportBusy) return;
    setExportBusy(true);
    setFeedback(null);
    try {
      const outcome = await exportCostControlReport({
        project: projectMeta,
        summary,
        letterhead,
        scope,
        format,
        context: exportContext,
      });
      if (!outcome.ok) {
        setFeedback({ tone: 'error', text: outcome.error || 'تولید فایل خروجی ناموفق بود.' });
      } else {
        const formatLabel = format === 'xlsx' ? 'Excel' : format === 'docx' ? 'Word' : 'PDF';
        setFeedback({
          tone: 'success',
          text: outcome.savedPath
            ? `خروجی ${formatLabel} در مسیر ${outcome.savedPath} ذخیره شد.`
            : `خروجی ${formatLabel} (${outcome.filename}) با موفقیت تولید شد.`,
        });
      }
    } finally {
      setExportBusy(false);
    }
  };

  const toggleId = (arr: string[], id: string) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  const allWorkOrdersFlat = useMemo(
    () =>
      summary.itemMetrics.flatMap((m) =>
        m.workOrders.map((wo) => ({
          id: wo.id,
          label: `${m.item.title} — ${wo.letterNumber || 'بدون شماره'}`,
        }))
      ),
    [summary.itemMetrics]
  );

  const tabs: Array<{ key: ProjectControlHubTab; label: string; icon: React.ReactNode }> = [
    { key: 'dashboard', label: 'داشبورد مدیریتی', icon: <LayoutDashboard className="h-3.5 w-3.5" /> },
    {
      key: 'stages',
      label: `مراحل اجرایی (${toPersianDigits(project.stages.length)})`,
      icon: <CalendarClock className="h-3.5 w-3.5" />,
    },
    {
      key: 'topics',
      label: `موضوعات و فعالیت‌ها (${toPersianDigits(summary.activeItemsCount)})`,
      icon: <Layers className="h-3.5 w-3.5" />,
    },
    {
      key: 'cost-control',
      label: `کنترل مصرف و هزینه (${toPersianDigits(summary.totalWorkOrdersCount)})`,
      icon: <Wallet className="h-3.5 w-3.5" />,
    },
    {
      key: 'actions',
      label: `اقدامات و پیگیری‌ها (${toPersianDigits(projectActions.length)})`,
      icon: <ClipboardCheck className="h-3.5 w-3.5" />,
    },
    {
      key: 'correspondence',
      label: `مکاتبات مرتبط (${toPersianDigits(projectDocs.length)})`,
      icon: <MailCheck className="h-3.5 w-3.5" />,
    },
    {
      key: 'relations',
      label: `پروژه‌های مرتبط (${toPersianDigits(relations.length)})`,
      icon: <GitBranch className="h-3.5 w-3.5" />,
    },
    { key: 'exports', label: 'گزارش‌ها و خروجی‌ها', icon: <Download className="h-3.5 w-3.5" /> },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] py-12 text-xs text-[#5B6573]">
        <Loader2 className="h-4 w-4 animate-spin text-[#243B5A]" />
        <span>در حال بارگذاری مرکز یکپارچه کنترل پروژه...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-right" dir="rtl">
      {/* Header */}
      <div className="rounded-xl border border-[#D7D2C6] bg-[#F2EEE6] p-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-[#1D3250]">
              مرکز یکپارچه کنترل پروژه — {project.title}
            </h3>
            <span className="rounded-md border border-[#CAD6E6] bg-white px-2 py-0.5 text-[11px] font-medium text-[#243B5A]">
              کد: {project.code}
            </span>
            {insights.some((i) => i.severity === 'danger') && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#DFB8B8] bg-[#FBF1F1] px-2 py-0.5 text-[11px] font-semibold text-[#9E3B3B]">
                <AlertTriangle className="h-3 w-3" />
                {toPersianDigits(insights.filter((i) => i.severity === 'danger').length)} هشدار مهم
              </span>
            )}
          </div>
          <p className="text-xs leading-5 text-[#5B6573]">
            اتصال بدون تکرار مراحل اجرایی، موضوعات و فعالیت‌ها، کنترل مصرف و هزینه، اقدامات، مکاتبات و پروژه‌های مرتبط.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportBusy}
            onClick={() => void handleRunExport('executive-integrated', 'pdf')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#9E3B3B] bg-white px-3 py-1.5 text-xs font-medium text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>گزارش یکپارچه PDF</span>
          </button>
          <button
            type="button"
            disabled={exportBusy}
            onClick={() => void handleRunExport('executive-integrated', 'xlsx')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#245740] cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>خروجی Excel</span>
          </button>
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
      {staleWarning && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] px-3.5 py-2.5 text-xs text-[#785616]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              اطلاعات این پروژه یا ارتباطات آن در تب یا بخش دیگری تغییر کرده است. پیش از ویرایش، داده‌ها را بازخوانی کنید.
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
          className={`flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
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
            className="rounded p-0.5 hover:bg-black/5 cursor-pointer"
            aria-label="بستن"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Hub Tab Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E2DDD2] pb-2.5">
        {tabs.map((t) => {
          const active = hubTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setHubTab(t.key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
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

      {/* ================= TAB 1: EXECUTIVE DASHBOARD ================= */}
      {hubTab === 'dashboard' && (
        <div className="space-y-5">
          {/* General KPI Strip */}
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6 tabular-nums">
            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-[#5B6573]">میانگین پیشرفت مراحل</div>
              <div className="mt-1 text-base font-bold text-[#1D3250]">
                {formatPercentFa(stagesAverageProgress, 0)}
              </div>
              <div className="text-[10.5px] text-[#788290]">
                {toPersianDigits(delayedStagesCount)} مرحله دارای تأخیر
              </div>
            </div>
            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-[#5B6573]">موضوعات فعال / تکمیل</div>
              <div className="mt-1 text-base font-bold text-[#1D3250]">
                {toPersianDigits(summary.activeItemsCount)} / {toPersianDigits(summary.completedItemsCount)}
              </div>
              <div className="text-[10.5px] text-[#788290]">
                {toPersianDigits(summary.totalWorkOrdersCount)} دستورکار ثبت‌شده
              </div>
            </div>
            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-[#5B6573]">اقدامات باز</div>
              <div className={`mt-1 text-base font-bold ${overdueActionsCount > 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'}`}>
                {toPersianDigits(openActionsCount)}
              </div>
              <div className="text-[10.5px] text-[#788290]">
                {toPersianDigits(overdueActionsCount)} سررسیدگذشته
              </div>
            </div>
            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-[#5B6573]">مکاتبات نیازمند پیگیری</div>
              <div className="mt-1 text-base font-bold text-[#1D3250]">
                {toPersianDigits(pendingDocsCount)}
              </div>
              <div className="text-[10.5px] text-[#788290]">
                از کل {toPersianDigits(projectDocs.length)} سند
              </div>
            </div>
            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-[#5B6573]">درصد مصرف مالی موضوعات</div>
              <div className={`mt-1 text-base font-bold ${(summary.costConsumedPercent ?? 0) > 100 ? 'text-[#9E3B3B]' : 'text-[#243B5A]'}`}>
                {formatPercentFa(summary.costConsumedPercent)}
              </div>
              <div className="text-[10.5px] text-[#788290]">
                مانده: {formatPercentFa(summary.costRemainingPercent)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-[#5B6573]">پروژه‌های مرتبط</div>
              <div className="mt-1 text-base font-bold text-[#1D3250]">
                {toPersianDigits(relations.length)}
              </div>
              <div className="text-[10.5px] text-[#788290]">بدون ادغام مالی</div>
            </div>
          </div>

          {/* 8 Strictly Separated Technical & Budget Indicators */}
          <div className="rounded-xl border border-[#D7D2C6] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-[#1D3250]">
                ۸ شاخص تفکیک‌شده اعتباری و فنی پروژه (بدون اختلاط یا دوباره‌شماری)
              </h4>
              <span className="text-[10.5px] text-[#788290]">مبالغ به ریال</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 tabular-nums">
              {[
                { label: '۱. اعتبار مصوب', value: financial.approvedCredit, tone: 'bg-[#F4F7FB] border-[#CAD6E6]' },
                { label: '۲. اعتبار تخصیص‌یافته', value: financial.allocatedCredit, tone: 'bg-[#F4F7FB] border-[#CAD6E6]' },
                { label: '۳. اعتبار برآوردی موضوعات', value: financial.estimatedTopicsCredit, tone: 'bg-[#FAF8F3] border-[#E2DDD2]' },
                { label: '۴. مبلغ تعهدشده', value: financial.committedAmount, tone: 'bg-[#FAF8F3] border-[#E2DDD2]' },
                { label: '۵. هزینه واقعی دستورکار', value: financial.workOrderActualCost, tone: 'bg-[#FAF8F3] border-[#E2DDD2]' },
                { label: '۶. صورت‌وضعیت ارائه‌شده', value: financial.submittedStatementsAmount, tone: 'bg-[#FDF8EC] border-[#E6D3A7]' },
                { label: '۷. صورت‌وضعیت تأییدشده', value: financial.approvedStatementsAmount, tone: 'bg-[#EEF6F1] border-[#B6D1C2]' },
                {
                  label: '۸. مانده قابل استفاده',
                  value: financial.usableRemainingCredit,
                  tone:
                    financial.usableRemainingCredit < 0
                      ? 'bg-[#FBF1F1] border-[#DFB8B8]'
                      : 'bg-[#E7F0EA] border-[#9EC0AD]',
                },
              ].map((card) => (
                <div key={card.label} className={`rounded-lg border p-3 ${card.tone}`}>
                  <div className="text-[11px] text-[#526071]">{card.label}</div>
                  <div
                    className={`mt-1 text-sm font-bold ${
                      card.value < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'
                    }`}
                  >
                    {formatRialFaSigned(card.value)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Charts: Financial Donut + Per-Unit Quantity Summary (Never Mixes Incompatible Units!) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <CostControlDonutChart
              title="مصرف واقعی و مانده اعتبار موضوعات (ریال)"
              subtitle="مبنا: کارکرد تأییدشده یکتا + هزینه‌های مستقل (تعهد دستورکار جداگانه نگهداری می‌شود)"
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
                  ? `وضعیت نهایی: نامشخص؛ نیازمند بررسی | اعتبار اولیه: ${formatRialFaSigned(topicActual.totalInitialCost)} | مبنای قطعی مصرف: ${formatRialFaSigned(topicActual.totalEffectiveConsumedAmountRial)} | مبلغ مبهم نیازمند تعیین تکلیف: ${formatRialFaSigned(topicActual.totalAmbiguousExpensesRial ?? 0)}`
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
                    برای جلوگیری از خطای محاسباتی، واحدهای متفاوت با یکدیگر جمع نشده‌اند. مبنای مصرف فقط کارکرد تأییدشده یکتا است.
                  </p>
                </div>
                <div className="space-y-2">
                  {topicActual.unitSummaries.map((u) => (
                    <div key={u.unit} className="rounded-lg border border-[#E2DDD2] bg-white p-2.5 space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-[#1D3250]">
                          {u.unit} ({toPersianDigits(u.itemsCount)} موضوع)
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
                          style={{ width: `${Math.max(0, Math.min(100, u.consumedPercent ?? 0))}%` }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[10.5px] text-[#5B6573] tabular-nums">
                        <span>تأییدشده: {formatNumberFaSigned(u.approvedQuantity, 2)}</span>
                        <span>تعهد دستورکارها: {formatNumberFaSigned(u.committedQuantity, 2)}</span>
                        <span>مانده موضوع: {formatNumberFaSigned(u.remainingQuantity, 2)}</span>
                        <span>اولیه: {formatNumberFaSigned(u.initialQuantity, 2)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <CostControlDonutChart
                title="وضعیت کارکرد تأییدشده مقداری موضوعات"
                subtitle={
                  topicActual.unitSummaries[0]
                    ? `واحد اندازه‌گیری: ${topicActual.unitSummaries[0].unit} · تعهد دستورکارها: ${formatNumberFaSigned(topicActual.unitSummaries[0].committedQuantity, 2)} ${topicActual.unitSummaries[0].unit}`
                    : 'هنوز موضوع مقدارمحور ثبت نشده است'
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

          {/* Management Insights (Strictly Real Data) */}
          <div className="rounded-xl border border-[#D7D2C6] bg-white p-4 space-y-2.5">
            <h4 className="text-xs font-bold text-[#1D3250]">تحلیل و هشدارهای مدیریتی (مبتنی بر داده واقعی)</h4>
            {insights.length === 0 ? (
              <p className="text-xs text-[#2D6A4F]">
                در حال حاضر هیچ مغایرت، تأخیر یا هشدار مهمی در داده‌های ثبت‌شده این پروژه شناسایی نشده است.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {insights.map((ins) => (
                  <button
                    key={ins.id}
                    type="button"
                    onClick={() => ins.targetTab && setHubTab(ins.targetTab)}
                    className={`rounded-lg border p-3 text-right transition-colors cursor-pointer ${
                      ins.severity === 'danger'
                        ? 'border-[#DFB8B8] bg-[#FBF1F1] hover:bg-[#F7E5E5]'
                        : ins.severity === 'warning'
                          ? 'border-[#E6D3A7] bg-[#FDF8EC] hover:bg-[#FAF0D7]'
                          : 'border-[#CAD6E6] bg-[#F4F7FB] hover:bg-[#E9EFF7]'
                    }`}
                  >
                    <div className="text-xs font-bold text-[#1D3250]">{ins.title}</div>
                    <div className="mt-0.5 text-[11px] text-[#5B6573]">{ins.detail}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: EXECUTION STAGES ================= */}
      {hubTab === 'stages' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#5B6573]">
              مراحل اجرایی اصلی پروژه بدون تغییر حفظ شده‌اند. در این بخش پیوند هر مرحله با موضوعات، دستورکارها، اقدامات و اسناد نمایش داده می‌شود و متادیتای کنترلی تکمیلی ذخیره می‌گردد.
            </p>
            {onOpenStagesEditor && (
              <button
                type="button"
                onClick={onOpenStagesEditor}
                className="rounded-lg border border-[#243B5A] bg-white px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
              >
                باز کردن جدول کامل ویرایش مراحل
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-white">
            <table className="min-w-[960px] w-full text-xs text-right border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#D7D2C6] bg-[#243B5A] text-[#FAF8F3]">
                  <th className="px-3 py-2.5 text-center w-12">#</th>
                  <th className="px-3 py-2.5">عنوان مرحله</th>
                  <th className="px-3 py-2.5 text-center">وضعیت</th>
                  <th className="px-3 py-2.5 text-center">پیشرفت</th>
                  <th className="px-3 py-2.5 text-center">تأخیر</th>
                  <th className="px-3 py-2.5 text-center">شروع واقعی / مجری</th>
                  <th className="px-3 py-2.5 text-center">پیوندها</th>
                  <th className="px-3 py-2.5 text-center w-24">کنترل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E5DE]">
                {project.stages.map((st, idx) => {
                  const ext = stageCtrlMap.get(st.id);
                  const linkedTopics = ledger.items.filter((i) =>
                    (i.linkedStageIds ?? []).includes(st.id)
                  ).length;
                  const linkedWos = ledger.workOrders.filter(
                    (w) => w.linkedStageId === st.id
                  ).length;
                  const linkedActs = (ledger.entityLinks ?? []).filter(
                    (l) => l.entityType === 'action' && l.stageIds.includes(st.id)
                  ).length;
                  const linkedDocs = (ledger.entityLinks ?? []).filter(
                    (l) => l.entityType === 'document' && l.stageIds.includes(st.id)
                  ).length;

                  return (
                    <React.Fragment key={st.id}>
                      <tr className={(st.delayDays ?? 0) > 0 ? 'bg-[#FBF1F1]/50' : ''}>
                        <td className="px-3 py-2.5 text-center text-[#5B6573]">
                          {toPersianDigits(idx + 1)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#1D3250]">{st.title}</div>
                          {(ext?.delayReason || st.delayReason) && (
                            <div className="text-[10.5px] text-[#9E3B3B]">
                              علت تأخیر: {ext?.delayReason || st.delayReason}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">{st.status}</td>
                        <td className="px-3 py-2.5 text-center font-semibold">
                          {formatPercentFa(st.progressPercent ?? 0, 0)}
                        </td>
                        <td className={`px-3 py-2.5 text-center ${(st.delayDays ?? 0) > 0 ? 'font-bold text-[#9E3B3B]' : 'text-[#5B6573]'}`}>
                          {toPersianDigits(st.delayDays ?? 0)} روز
                        </td>
                        <td className="px-3 py-2.5 text-center text-[#5B6573]">
                          <div>{ext?.actualStartDate ? formatJalaliDate(ext.actualStartDate) : '—'}</div>
                          <div className="text-[10.5px]">{ext?.executorName || st.responsibleName || '—'}</div>
                        </td>
                        <td className="px-3 py-2.5 text-center text-[10.5px] text-[#526071]">
                          {toPersianDigits(linkedTopics)} موضوع · {toPersianDigits(linkedWos)} دستورکار ·{' '}
                          {toPersianDigits(linkedActs)} اقدام · {toPersianDigits(linkedDocs)} سند
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => openStageEditor(st.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#D7D2C6] bg-white px-2 py-1 text-[11px] text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                          >
                            <Edit2 className="h-3 w-3" />
                            <span>ویرایش</span>
                          </button>
                        </td>
                      </tr>
                      {editingStageId === st.id && (
                        <tr className="bg-[#F4F7FB]">
                          <td colSpan={8} className="p-4">
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                              <div>
                                <label className="mb-1 block text-[11px] text-[#263448]">تاریخ شروع واقعی</label>
                                <JalaliDateInput
                                  value={stageActualStart}
                                  onChange={setStageActualStart}
                                  compact
                                  ariaLabel="تاریخ شروع واقعی مرحله"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-[11px] text-[#263448]">مجری مرحله</label>
                                <input
                                  type="text"
                                  value={stageExecutor}
                                  onChange={(e) => setStageExecutor(e.target.value)}
                                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-[11px] text-[#263448]">علت تأخیر</label>
                                <input
                                  type="text"
                                  value={stageDelayReason}
                                  onChange={(e) => setStageDelayReason(e.target.value)}
                                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-[11px] text-[#263448]">اقدام اصلاحی</label>
                                <input
                                  type="text"
                                  value={stageCorrective}
                                  onChange={(e) => setStageCorrective(e.target.value)}
                                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                                />
                              </div>
                              <div className="md:col-span-4">
                                <label className="mb-1 block text-[11px] text-[#263448]">یادداشت کنترلی</label>
                                <input
                                  type="text"
                                  value={stageNotes}
                                  onChange={(e) => setStageNotes(e.target.value)}
                                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                                />
                              </div>
                            </div>
                            <div className="mt-3 flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingStageId(null)}
                                className="rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs text-[#5B6573] cursor-pointer"
                              >
                                انصراف
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveStageControl()}
                                className="rounded-lg bg-[#2D6A4F] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                              >
                                ذخیره اطلاعات مرحله
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 3: TOPICS & ACTIVITIES ================= */}
      {hubTab === 'topics' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#5B6573]">
              موضوعات کاملاً باز و قابل تعریف توسط کاربر هستند. پیشرفت اجرایی هر موضوع مستقل از پیشرفت مراحل و مصرف مالی ثبت می‌شود.
            </p>
            <button
              type="button"
              onClick={openNewTopicForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-3 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>افزودن موضوع / فعالیت</span>
            </button>
          </div>

          {topicFormOpen && (
            <form
              onSubmit={(e) => void handleSaveTopic(e)}
              className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#1D3250]">
                  {editingTopicId ? 'ویرایش موضوع / فعالیت' : 'تعریف موضوع / فعالیت جدید'}
                </h4>
                <button
                  type="button"
                  onClick={() => setTopicFormOpen(false)}
                  className="rounded p-1 hover:bg-[#E5EBF2] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium">عنوان موضوع *</label>
                  <input
                    type="text"
                    required
                    value={tTitle}
                    onChange={(e) => setTTitle(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">نوع فعالیت</label>
                  <input
                    type="text"
                    value={tActivityType}
                    onChange={(e) => setTActivityType(e.target.value)}
                    placeholder="تأمین، اجرا، چاپ، خدمت..."
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">شیوه پایش</label>
                  <select
                    value={tTrackingMode}
                    onChange={(e) => setTTrackingMode(e.target.value as CostControlTrackingMode)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  >
                    <option value="quantity">مقدارمحور</option>
                    <option value="lump-sum">مبلغ مقطوع</option>
                    <option value="milestone">مرحله‌محور</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">واحد اندازه‌گیری</label>
                  <input
                    type="text"
                    list="hub-common-units"
                    value={tUnit}
                    onChange={(e) => setTUnit(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  />
                  <datalist id="hub-common-units">
                    {COMMON_MEASUREMENT_UNITS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">مقدار اولیه</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={tInitQty}
                    onChange={(e) => setTInitQty(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs text-left font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">اعتبار برآوردی اولیه (ریال)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={tInitCost}
                    onChange={(e) => setTInitCost(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs text-left font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">وضعیت</label>
                  <select
                    value={tStatus}
                    onChange={(e) => setTStatus(e.target.value as CostControlItemStatus)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  >
                    <option value="برنامه‌ریزی">برنامه‌ریزی</option>
                    <option value="در حال انجام">در حال انجام</option>
                    <option value="متوقف">متوقف</option>
                    <option value="تکمیل‌شده">تکمیل‌شده</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium">
                    پیشرفت اجرایی مستقل: {formatPercentFa(tProgress, 0)}
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={tProgress}
                    onChange={(e) => setTProgress(Number(e.target.value))}
                    className="w-full accent-[#243B5A]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">مسئول</label>
                  <input
                    type="text"
                    value={tResponsible}
                    onChange={(e) => setTResponsible(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">مجری</label>
                  <input
                    type="text"
                    value={tExecutor}
                    onChange={(e) => setTExecutor(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">تاریخ شروع پیش‌بینی</label>
                  <JalaliDateInput value={tStartDate} onChange={setTStartDate} compact ariaLabel="تاریخ شروع موضوع" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">تاریخ پایان پیش‌بینی</label>
                  <JalaliDateInput value={tEndDate} onChange={setTEndDate} compact ariaLabel="تاریخ پایان موضوع" />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium">توضیحات</label>
                  <input
                    type="text"
                    value={tNote}
                    onChange={(e) => setTNote(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  />
                </div>
              </div>
              {project.stages.length > 0 && (
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium">
                    اتصال به مراحل اجرایی (بدون تکرار هزینه در جمع کل)
                  </label>
                  <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto rounded-lg border border-[#D7D2C6] bg-white p-2">
                    {project.stages.map((st) => (
                      <label key={st.id} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tStageIds.includes(st.id)}
                          onChange={() => setTStageIds((prev) => toggleId(prev, st.id))}
                          className="h-3.5 w-3.5 accent-[#243B5A]"
                        />
                        <span>{st.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTopicFormOpen(false)}
                  className="rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#2D6A4F] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {editingTopicId ? 'ذخیره تغییرات' : 'ثبت موضوع'}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-white">
            <table className="min-w-[920px] w-full text-xs text-right border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#D7D2C6] bg-[#243B5A] text-[#FAF8F3]">
                  <th className="px-3 py-2.5">عنوان موضوع</th>
                  <th className="px-3 py-2.5 text-center">شیوه / واحد</th>
                  <th className="px-3 py-2.5 text-center">پیشرفت اجرایی</th>
                  <th className="px-3 py-2.5 text-center">مصرف مالی</th>
                  <th className="px-3 py-2.5 text-center">مسئول / مجری</th>
                  <th className="px-3 py-2.5 text-center">وضعیت</th>
                  <th className="px-3 py-2.5 text-center w-28">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E5DE]">
                {summary.itemMetrics.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[#788290]">
                      هنوز موضوع یا فعالیتی برای این پروژه تعریف نشده است.
                    </td>
                  </tr>
                ) : (
                  summary.itemMetrics.map((m) => (
                    <tr key={m.item.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#1D3250]">{m.item.title}</div>
                        <div className="text-[10.5px] text-[#788290]">
                          {m.item.activityType || 'فعالیت پروژه'}
                          {(m.item.linkedStageIds?.length ?? 0) > 0 &&
                            ` · ${toPersianDigits(m.item.linkedStageIds!.length)} مرحله مرتبط`}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div>{getTrackingModeLabel(m.trackingMode)}</div>
                        <div className="text-[10.5px] text-[#788290]">{m.unitLabel}</div>
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-[#243B5A]">
                        {formatPercentFa(m.executionProgress, 0)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div>{formatPercentFa(m.costConsumedPercent)}</div>
                        <div className="text-[10.5px] text-[#788290]">
                          {formatRialFaSigned(m.consumedTotalCost)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center text-[#5B6573]">
                        {[m.item.responsibleName, m.item.executorName].filter(Boolean).join(' / ') || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center">{m.statusLabel}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditTopicForm(m.item)}
                            className="rounded border border-[#D7D2C6] bg-white p-1.5 text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                            title="ویرایش"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTopicTarget(m.item)}
                            className="rounded border border-[#DFB8B8] bg-white p-1.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                            title="حذف"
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

      {/* ================= TAB 4: EMBEDDED COST CONTROL MODULE ================= */}
      {hubTab === 'cost-control' && (
        <ProjectCostControlModule
          project={projectMeta}
          letterhead={letterhead}
          searchQuery={searchQuery}
          projectStages={project.stages}
          projectDocuments={projectDocs}
          projectActions={projectActions}
          projectAmendments={project.contractAmendments ?? []}
          exportContext={exportContext}
          externalRefreshKey={childRefreshKey}
          onLedgerChange={(updated) => setLedger(updated)}
        />
      )}

      {/* ================= TAB 5: LINKED ACTIONS ================= */}
      {hubTab === 'actions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2 text-xs tabular-nums">
              <span className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] px-2.5 py-1">
                کل: {toPersianDigits(projectActions.length)}
              </span>
              <span className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] px-2.5 py-1">
                باز: {toPersianDigits(openActionsCount)}
              </span>
              <span className="rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-2.5 py-1 text-[#9E3B3B]">
                سررسیدگذشته: {toPersianDigits(overdueActionsCount)}
              </span>
            </div>
            {onOpenActionsTab && (
              <button
                type="button"
                onClick={onOpenActionsTab}
                className="rounded-lg border border-[#243B5A] bg-white px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
              >
                ثبت / مدیریت در بخش اقدامات
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-white">
            <table className="min-w-[820px] w-full text-xs text-right border-collapse">
              <thead>
                <tr className="border-b border-[#D7D2C6] bg-[#243B5A] text-[#FAF8F3]">
                  <th className="px-3 py-2.5">عنوان اقدام</th>
                  <th className="px-3 py-2.5 text-center">اولویت</th>
                  <th className="px-3 py-2.5 text-center">وضعیت</th>
                  <th className="px-3 py-2.5 text-center">مهلت</th>
                  <th className="px-3 py-2.5 text-center">پیوندها (ارجاعی)</th>
                  <th className="px-3 py-2.5 text-center w-28">اتصال</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E5DE]">
                {projectActions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#788290]">
                      هنوز اقدامی برای این پروژه ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  projectActions.map((act) => {
                    const lnk = (ledger.entityLinks ?? []).find(
                      (l) => l.entityType === 'action' && l.entityId === act.id
                    );
                    const isOverdue =
                      act.status === 'عقب‌افتاده' ||
                      (act.status !== 'تکمیل‌شده' && act.status !== 'لغوشده' && act.dueDate && act.dueDate < today);
                    return (
                      <tr key={act.id} className={isOverdue ? 'bg-[#FBF1F1]/50' : ''}>
                        <td className="px-3 py-2.5 font-semibold text-[#1D3250]">{act.title}</td>
                        <td className="px-3 py-2.5 text-center">{act.priority}</td>
                        <td className="px-3 py-2.5 text-center">{act.status}</td>
                        <td className={`px-3 py-2.5 text-center ${isOverdue ? 'font-bold text-[#9E3B3B]' : ''}`}>
                          {act.dueDate ? formatJalaliDate(act.dueDate) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center text-[10.5px] text-[#5B6573]">
                          {lnk
                            ? `${toPersianDigits(lnk.stageIds.length)} مرحله · ${toPersianDigits(lnk.itemIds.length)} موضوع · ${toPersianDigits(lnk.workOrderIds.length)} دستورکار`
                            : 'بدون پیوند'}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => openLinkEditor('action', act.id, act.title)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#D7D2C6] bg-white px-2 py-1 text-[11px] text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                          >
                            <Link2 className="h-3 w-3" />
                            <span>پیوند</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 6: LINKED CORRESPONDENCE ================= */}
      {hubTab === 'correspondence' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-[#5B6573] cursor-pointer">
              <input
                type="checkbox"
                checked={docPendingOnly}
                onChange={(e) => setDocPendingOnly(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#243B5A]"
              />
              <span>فقط مکاتبات در انتظار پاسخ / در حال پیگیری ({toPersianDigits(pendingDocsCount)})</span>
            </label>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-white">
            <table className="min-w-[860px] w-full text-xs text-right border-collapse">
              <thead>
                <tr className="border-b border-[#D7D2C6] bg-[#243B5A] text-[#FAF8F3]">
                  <th className="px-3 py-2.5">نوع / شماره</th>
                  <th className="px-3 py-2.5">موضوع</th>
                  <th className="px-3 py-2.5 text-center">تاریخ</th>
                  <th className="px-3 py-2.5 text-center">وضعیت</th>
                  <th className="px-3 py-2.5 text-center">پیوندها</th>
                  <th className="px-3 py-2.5 text-center w-28">اتصال</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E5DE]">
                {projectDocs
                  .filter(
                    (d) => !docPendingOnly || d.status === 'نیازمند پیگیری'
                  )
                  .map((doc) => {
                    const lnk = (ledger.entityLinks ?? []).find(
                      (l) => l.entityType === 'document' && l.entityId === doc.id
                    );
                    const reverseWoCount = ledger.workOrders.filter(
                      (w) => w.linkedDocumentId === doc.id
                    ).length;
                    return (
                      <tr key={doc.id}>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-[#1D3250]">{doc.category}</div>
                          <div className="text-[10.5px] text-[#788290]">
                            {doc.documentNumber || doc.systemDocumentNumber || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-[#1D3250]">{doc.subject}</td>
                        <td className="px-3 py-2.5 text-center">
                          {doc.date ? formatJalaliDate(doc.date) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center">{doc.status}</td>
                        <td className="px-3 py-2.5 text-center text-[10.5px] text-[#5B6573]">
                          {toPersianDigits(lnk?.stageIds.length ?? 0)} مرحله ·{' '}
                          {toPersianDigits(lnk?.itemIds.length ?? 0)} موضوع ·{' '}
                          {toPersianDigits((lnk?.workOrderIds.length ?? 0) + reverseWoCount)} دستورکار
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => openLinkEditor('document', doc.id, doc.subject)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#D7D2C6] bg-white px-2 py-1 text-[11px] text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                          >
                            <Link2 className="h-3 w-3" />
                            <span>پیوند</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                {projectDocs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#788290]">
                      هنوز مکاتبه یا سندی برای این پروژه ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 7: CROSS-PROJECT RELATIONS ================= */}
      {hubTab === 'relations' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-3.5 text-xs text-[#1D3250]">
            ارتباطات ثبت‌شده دوطرفه هستند و در پرونده هر دو پروژه نمایش داده می‌شوند، اما هیچ اطلاعاتی ادغام نمی‌شود و اعتبار یا هزینه هیچ‌گاه دوباره‌شماری نمی‌گردد.
          </div>

          <form
            onSubmit={(e) => void handleAddRelation(e)}
            className="rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5"
          >
            <div className="lg:col-span-2">
              <label className="mb-1 block text-[11px] font-medium">پروژه مرتبط *</label>
              <select
                value={relTargetId}
                onChange={(e) => setRelTargetId(e.target.value)}
                required
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              >
                <option value="">انتخاب پروژه...</option>
                {otherProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">نوع ارتباط</label>
              <select
                value={relType}
                onChange={(e) => setRelType(e.target.value as ProjectRelationType)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              >
                {PROJECT_RELATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">وضعیت</label>
              <select
                value={relStatus}
                onChange={(e) => setRelStatus(e.target.value as ProjectRelation['status'])}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              >
                <option value="فعال">فعال</option>
                <option value="متوقف">متوقف</option>
                <option value="تکمیل‌شده">تکمیل‌شده</option>
                <option value="بایگانی">بایگانی</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">تاریخ ثبت</label>
              <JalaliDateInput value={relDate} onChange={setRelDate} compact ariaLabel="تاریخ ثبت ارتباط" />
            </div>
            <div className="lg:col-span-3">
              <label className="mb-1 block text-[11px] font-medium">شرح ارتباط</label>
              <input
                type="text"
                value={relDesc}
                onChange={(e) => setRelDesc(e.target.value)}
                placeholder="علت وابستگی یا نوع تعامل بین دو پروژه..."
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">سند مرجع (اختیاری)</label>
              <select
                value={relDocId}
                onChange={(e) => setRelDocId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
              >
                <option value="">بدون سند</option>
                {projectDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.subject}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="h-9 w-full rounded-lg bg-[#243B5A] px-3 text-xs font-semibold text-white hover:bg-[#354F73] cursor-pointer"
              >
                ثبت ارتباط دوطرفه
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-[#D7D2C6] bg-white">
            <table className="min-w-[780px] w-full text-xs text-right border-collapse">
              <thead>
                <tr className="border-b border-[#D7D2C6] bg-[#243B5A] text-[#FAF8F3]">
                  <th className="px-3 py-2.5">پروژه مرتبط</th>
                  <th className="px-3 py-2.5 text-center">نوع ارتباط</th>
                  <th className="px-3 py-2.5 text-center">جهت</th>
                  <th className="px-3 py-2.5 text-center">وضعیت</th>
                  <th className="px-3 py-2.5">شرح</th>
                  <th className="px-3 py-2.5 text-center w-24">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E5DE]">
                {relations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#788290]">
                      هنوز ارتباطی با سایر پروژه‌ها ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  relations.map((rel) => {
                    const isOutgoing = rel.sourceProjectId === project.id;
                    const peerId = isOutgoing ? rel.targetProjectId : rel.sourceProjectId;
                    const peer = projectById.get(peerId);
                    return (
                      <tr key={rel.id}>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => onOpenProject?.(peerId)}
                            className="font-semibold text-[#243B5A] hover:underline cursor-pointer"
                          >
                            {peer ? `${peer.code} — ${peer.title}` : peerId}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-center">{rel.type}</td>
                        <td className="px-3 py-2.5 text-center text-[#5B6573]">
                          <span className="inline-flex items-center gap-1">
                            <ArrowLeftRight className="h-3 w-3" />
                            {isOutgoing ? 'مبدأ: این پروژه' : 'مقصد: این پروژه'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center">{rel.status}</td>
                        <td className="px-3 py-2.5 text-[#5B6573]">{rel.description || '—'}</td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setDeleteRelTarget(rel)}
                            className="rounded border border-[#DFB8B8] bg-white p-1.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                            title="حذف ارتباط"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 8: 9 REPORTS × 3 FORMATS EXPORT CENTER ================= */}
      {hubTab === 'exports' && (
        <div className="space-y-4">
          <p className="text-xs text-[#5B6573]">
            تمامی ۹ گزارش تخصصی این پروژه در سه قالب رسمی Excel (دارای فرمول زنده)، Word و PDF تولید می‌شوند. هیچ داده‌ای از پروژه‌های مرتبط در گزارش این پروژه ادغام نمی‌شود.
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {REPORT_SCOPE_META.map((card) => (
              <div
                key={card.scope}
                className="rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-xs font-bold text-[#1D3250]">{card.title}</div>
                  <p className="text-[11px] leading-5 text-[#5B6573]">{card.desc}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleRunExport(card.scope, 'xlsx')}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2D6A4F] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#245740] disabled:opacity-50 cursor-pointer"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleRunExport(card.scope, 'docx')}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#354F73] disabled:opacity-50 cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Word</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportBusy}
                    onClick={() => void handleRunExport(card.scope, 'pdf')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#9E3B3B] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#9E3B3B] hover:bg-[#FBF1F1] disabled:opacity-50 cursor-pointer"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Entity Link Editor Modal */}
      {linkingEntity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-5 space-y-4 text-right" dir="rtl">
            <div className="flex items-center justify-between border-b border-[#E2DDD2] pb-2">
              <h4 className="text-sm font-bold text-[#1D3250]">
                پیوند ارجاعی {linkingEntity.entityType === 'action' ? 'اقدام' : 'مکاتبه'}: {linkingEntity.label}
              </h4>
              <button
                type="button"
                onClick={() => setLinkingEntity(null)}
                className="rounded p-1 hover:bg-[#ECE7DC] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 max-h-[60vh] overflow-y-auto">
              <div>
                <div className="mb-1 text-xs font-semibold text-[#263448]">مراحل مرتبط</div>
                <div className="flex flex-wrap gap-2 rounded-lg border border-[#E2DDD2] bg-white p-2.5">
                  {project.stages.length === 0 ? (
                    <span className="text-[11px] text-[#788290]">مرحله‌ای ثبت نشده است.</span>
                  ) : (
                    project.stages.map((st) => (
                      <label key={st.id} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={linkStageIds.includes(st.id)}
                          onChange={() => setLinkStageIds((prev) => toggleId(prev, st.id))}
                          className="h-3.5 w-3.5 accent-[#243B5A]"
                        />
                        <span>{st.title}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold text-[#263448]">موضوعات مرتبط</div>
                <div className="flex flex-wrap gap-2 rounded-lg border border-[#E2DDD2] bg-white p-2.5">
                  {ledger.items.length === 0 ? (
                    <span className="text-[11px] text-[#788290]">موضوعی ثبت نشده است.</span>
                  ) : (
                    ledger.items.map((it) => (
                      <label key={it.id} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={linkItemIds.includes(it.id)}
                          onChange={() => setLinkItemIds((prev) => toggleId(prev, it.id))}
                          className="h-3.5 w-3.5 accent-[#243B5A]"
                        />
                        <span>{it.title}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold text-[#263448]">دستورکارهای مرتبط</div>
                <div className="flex flex-wrap gap-2 rounded-lg border border-[#E2DDD2] bg-white p-2.5">
                  {allWorkOrdersFlat.length === 0 ? (
                    <span className="text-[11px] text-[#788290]">دستورکاری ثبت نشده است.</span>
                  ) : (
                    allWorkOrdersFlat.map((wo) => (
                      <label key={wo.id} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={linkWoIds.includes(wo.id)}
                          onChange={() => setLinkWoIds((prev) => toggleId(prev, wo.id))}
                          className="h-3.5 w-3.5 accent-[#243B5A]"
                        />
                        <span>{wo.label}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#263448]">یادداشت پیوند</label>
                <input
                  type="text"
                  value={linkNotes}
                  onChange={(e) => setLinkNotes(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLinkingEntity(null)}
                className="rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => void handleSaveEntityLink()}
                className="rounded-lg bg-[#2D6A4F] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                ذخیره پیوند
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Topic */}
      {deleteTopicTarget && (
        <ConfirmDialog
          open={true}
          title="تأیید حذف موضوع"
          message={`آیا از حذف دائمی موضوع «${deleteTopicTarget.title}» و تمام دستورکارهای وابسته به آن مطمئن هستید؟`}
          confirmLabel="بله، حذف شود"
          cancelLabel="انصراف"
          danger
          requireAcknowledge
          onConfirm={() => void handleConfirmDeleteTopic()}
          onCancel={() => setDeleteTopicTarget(null)}
        />
      )}

      {/* Confirm Delete Relation */}
      {deleteRelTarget && (
        <ConfirmDialog
          open={true}
          title="تأیید حذف ارتباط پروژه"
          message="آیا از حذف ارتباط دوطرفه ثبت‌شده بین این دو پروژه مطمئن هستید؟ هیچ اطلاعاتی از خود پروژه‌ها حذف نخواهد شد."
          confirmLabel="بله، حذف ارتباط"
          cancelLabel="انصراف"
          danger
          requireAcknowledge
          onConfirm={() => void handleConfirmDeleteRelation()}
          onCancel={() => setDeleteRelTarget(null)}
        />
      )}
    </div>
  );
};
