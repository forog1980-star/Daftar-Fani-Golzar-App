import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronLeft,
  ClipboardCheck,
  ClipboardList,
  Download,
  Edit2,
  Eye,
  FileDown,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  GripVertical,
  History,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Link2,
  ListChecks,
  Paperclip,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  ActionItem,
  AppRoute,
  AttachmentRecord,
  ContractAmendment,
  DocumentCategory,
  DocumentItem,
  ProjectScheduleHistoryEntry,
  ProjectStage,
} from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import { resolveUniqueAttachments } from '../../utils/dataIntegrity';
import { calculateContractSummary, calculateProjectFinancialLedger } from '../../utils/financialLedger';
import {
  formatFileSize,
  formatGroupedNumericString,
  formatJalaliDate,
  formatJalaliDateTime,
  generateId,
  todayIsoDate,
  toPersianDigits,
} from '../../utils/format';
import { generateSystemDocumentNumber } from '../../utils/systemDocNumber';
import {
  extractIndexableValues,
  indexableAmountText,
  indexableDateText,
  matchesPersianSearch,
} from '../../utils/searchEngine';
import { NavigateOptions } from '../../utils/navigationHistory';
import { ProjectFormModal } from './ProjectFormModal';
import { ProjectImageUploader } from './ProjectImageUploader';
import { ProjectPhotoGallerySection } from './ProjectPhotoGallerySection';
import {
  COST_CONTROL_FALLBACK_KEY,
  COST_CONTROL_STORAGE_STATUS_EVENT,
  COST_CONTROL_UPDATED_EVENT,
  CostControlStorageStatus,
  createEmptyCostControlLedger,
  deleteProjectRelation,
  DossierRegisterId,
  formatNumberFaSigned,
  formatRialFaSigned,
  getCostControlStorageStatus,
  getEffectiveWorkOrderStatus,
  loadProjectCostControlLedger,
  loadProjectRelations,
  PROJECT_RELATIONS_FALLBACK_KEY,
  ProjectCostControlLedger,
  ProjectExpensesRegister,
  ProjectOverviewDashboard,
  ProjectRelation,
  ProjectRelationsPanel,
  ProjectReportsCenter,
  ProjectDossierShell,
  ProjectStatementsWorkspace,
  saveProjectCostControlLedger,
  saveProjectRelation,
  TopicsRegister,
  WorkOrderReviewDossierRegister,
  WorkOrdersRegister,
  computeProjectExpenseTotals,
  computeTechnicalOfficeProjectMetrics,
} from '../../modules/project-cost-control';
import { FloatingWindow } from '../layout/FloatingWindow';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import {
  confirmBatch,
  ConfirmCancelledError,
  isConfirmCancelledError,
  requestGlobalConfirm,
  runWithConfirmBypass,
} from '../../utils/globalConfirm';
import { exportToExcelXlsx, exportToPdfFile, exportToWordDocx } from '../../utils/exportEngine';
import { buildProjectDossierExportPayload } from '../../utils/unifiedExportPayloads';
import { saveBinaryFile } from '../../utils/platformBridge';
import { getNeutralProjectImage } from '../../utils/officialAssets';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { CleanNumericInput, MoneyInput } from '../common/FormattedNumberInput';
import { AttachmentPreviewModal } from '../common/AttachmentPreviewModal';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { canPreviewAttachment } from '../../utils/attachmentPreview';
import {
  ProjectDeepNavigationTarget,
  ReviewDossierSectionKey,
} from '../../utils/globalSearchRegistry';

const formatProjectAmount = (amount: number | undefined | null): string =>
  formatGroupedNumericString(String(Math.round(Number(amount) || 0)));

export type ProjectDetailTab =
  | 'overview'
  | 'control-hub'
  | 'stages'
  | 'actions'
  | 'cost-control'
  | 'contracts'
  | 'minutes'
  | 'correspondence'
  | 'attachments';

interface ProjectDetailViewProps {
  projectId: string;
  store: AppStore;
  activeTab?: ProjectDetailTab;
  externalOpenStatementKey?: number;
  externalRegisterTarget?: (ProjectDeepNavigationTarget & { nonce: number }) | null;
  onConsumeExternalRegisterTarget?: (nonce: number) => void;
  onTabChange?: (tab: ProjectDetailTab) => void;
  onNavigate: (route: AppRoute, options?: NavigateOptions) => void;
}

type StageFilterMode = 'همه' | 'فعال' | 'انجام‌شده' | 'در حال انجام' | 'انجام‌نشده';

export const ProjectDetailView: React.FC<ProjectDetailViewProps> = ({
  projectId,
  store,
  activeTab,
  externalOpenStatementKey = 0,
  externalRegisterTarget = null,
  onConsumeExternalRegisterTarget,
  onTabChange,
  onNavigate,
}) => {
  const project = store.projects.find((p) => p.id === projectId);
  const projectImage = store.projectImages.find(
    (img) => img.projectId === projectId && img.role !== 'gallery'
  );
  const projectGalleryImages = useMemo(
    () =>
      store.projectImages
        .filter((img) => img.projectId === projectId && img.role === 'gallery')
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.updatedAt.localeCompare(b.updatedAt)),
    [store.projectImages, projectId]
  );

  type PrimaryDossierSection = 'manage' | 'reports' | 'details';
  type ManageGroupId = 'planning' | 'work-orders' | 'finance' | 'contracts-docs' | 'follow-up';

  const MANAGE_GROUPS: Array<{
    id: ManageGroupId;
    title: string;
    subtitle: string;
    ids: DossierRegisterId[];
  }> = [
    {
      id: 'planning',
      title: 'برنامه و کنترل پروژه',
      subtitle: 'داشبورد، مراحل اجرایی و موضوعات پروژه',
      ids: ['dashboard', 'stages', 'topics'],
    },
    {
      id: 'work-orders',
      title: 'دستورکارها و عملیات اجرایی',
      subtitle: 'دفتر دستورکارها، گزارش‌های انجام کار و سوابق اجرایی',
      ids: ['work-orders'],
    },
    {
      id: 'finance',
      title: 'کارکرد، هزینه و صورت‌وضعیت',
      subtitle: 'ثبت هزینه واقعی، دفتر کل و رسیدگی، و صورت‌وضعیت‌های پروژه',
      ids: ['expenses', 'review-ledger', 'minutes'],
    },
    {
      id: 'contracts-docs',
      title: 'قراردادها و اسناد پروژه',
      subtitle: 'قرارداد، الحاقیه‌ها، مکاتبات و آرشیو پیوست‌ها',
      ids: ['contracts', 'correspondence'],
    },
    {
      id: 'follow-up',
      title: 'پیگیری و اقدامات',
      subtitle: 'اقدامات، پیگیری‌ها و پروژه‌های مرتبط',
      ids: ['actions', 'relations'],
    },
  ];

  const getGroupForRegister = (reg: DossierRegisterId): ManageGroupId => {
    for (const g of MANAGE_GROUPS) {
      if (g.ids.includes(reg)) return g.id;
    }
    return 'planning';
  };

  const mapLegacyTabToSectionAndRegister = (
    incoming?: ProjectDetailTab
  ): {
    section: PrimaryDossierSection;
    register: DossierRegisterId;
    legacyTab: ProjectDetailTab;
    openWindow: PrimaryDossierSection | null;
    group: ManageGroupId | null;
    subOpen: boolean;
  } => {
    switch (incoming) {
      case 'stages':
        return {
          section: 'manage',
          register: 'stages',
          legacyTab: 'stages',
          openWindow: 'manage',
          group: 'planning',
          subOpen: true,
        };
      case 'cost-control':
        return {
          section: 'manage',
          register: 'work-orders',
          legacyTab: 'cost-control',
          openWindow: 'manage',
          group: 'work-orders',
          subOpen: true,
        };
      case 'contracts':
        return {
          section: 'manage',
          register: 'contracts',
          legacyTab: 'contracts',
          openWindow: 'manage',
          group: 'contracts-docs',
          subOpen: true,
        };
      case 'minutes':
        return {
          section: 'manage',
          register: 'minutes',
          legacyTab: 'minutes',
          openWindow: 'manage',
          group: 'finance',
          subOpen: true,
        };
      case 'correspondence':
        return {
          section: 'manage',
          register: 'correspondence',
          legacyTab: 'correspondence',
          openWindow: 'manage',
          group: 'contracts-docs',
          subOpen: true,
        };
      case 'attachments':
        return {
          section: 'manage',
          register: 'correspondence',
          legacyTab: 'attachments',
          openWindow: 'manage',
          group: 'contracts-docs',
          subOpen: true,
        };
      case 'actions':
        return {
          section: 'manage',
          register: 'actions',
          legacyTab: 'actions',
          openWindow: 'manage',
          group: 'follow-up',
          subOpen: true,
        };
      case 'control-hub':
      case 'overview':
      default:
        return {
          section: 'manage',
          register: 'dashboard',
          legacyTab: 'control-hub',
          openWindow: null,
          group: null,
          subOpen: false,
        };
    }
  };

  const initialNav = mapLegacyTabToSectionAndRegister(activeTab);
  const [activeWindow, setActiveWindow] = useState<PrimaryDossierSection | null>(
    initialNav.openWindow
  );
  const [manageGroup, setManageGroup] = useState<ManageGroupId | null>(initialNav.group);
  const [manageSubViewOpen, setManageSubViewOpen] = useState<boolean>(initialNav.subOpen);
  const [activeRegister, setActiveRegister] = useState<DossierRegisterId>(initialNav.register);
  const [tab, setTab] = useState<ProjectDetailTab>(initialNav.legacyTab);
  const [autoOpenStatementKey, setAutoOpenStatementKey] = useState(externalOpenStatementKey);
  const [woDirty, setWoDirty] = useState(false);
  const [topicsDirty, setTopicsDirty] = useState(false);
  const [reviewDirty, setReviewDirty] = useState(false);
  const [expensesDirty, setExpensesDirty] = useState(false);
  const woSaveHandlerRef = useRef<(() => Promise<boolean>) | null>(null);
  const topicsSaveHandlerRef = useRef<(() => Promise<boolean>) | null>(null);
  const reviewSaveHandlerRef = useRef<(() => Promise<boolean>) | null>(null);
  const expensesSaveHandlerRef = useRef<(() => Promise<boolean>) | null>(null);
  const [registerReturnStack, setRegisterReturnStack] = useState<
    Array<{
      manageGroup: ManageGroupId | null;
      manageSubViewOpen: boolean;
      activeRegister: DossierRegisterId;
      tab: ProjectDetailTab;
      preserveWorkOrders?: boolean;
    }>
  >([]);
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);
  const [pendingNavSaveFn, setPendingNavSaveFn] = useState<(() => Promise<boolean>) | null>(null);

  // Single shared source of truth for Project Control ledger & bidirectional relations
  const [costLedger, setCostLedger] = useState<ProjectCostControlLedger>(() =>
    createEmptyCostControlLedger(projectId)
  );
  const [relations, setRelations] = useState<ProjectRelation[]>([]);
  const [costLedgerLoaded, setCostLedgerLoaded] = useState(false);

  // Cross-register deep link targets (Topic Detail <-> Work Order Detail <-> Review Dossier)
  const [jumpTopicId, setJumpTopicId] = useState<string | null>(null);
  const [jumpWoId, setJumpWoId] = useState<string | null>(null);
  const [jumpCreateWoTopicId, setJumpCreateWoTopicId] = useState<string | null>(null);
  const [jumpReviewDossierId, setJumpReviewDossierId] = useState<string | null>(null);
  const [jumpCreateReviewWoId, setJumpCreateReviewWoId] = useState<string | null>(null);
  const [jumpReviewSubTab, setJumpReviewSubTab] = useState<'cases' | 'ledger' | undefined>(undefined);
  const [jumpReviewSectionKey, setJumpReviewSectionKey] = useState<
    ReviewDossierSectionKey | undefined
  >(undefined);
  const [jumpReviewSectionNonce, setJumpReviewSectionNonce] = useState<number>(0);

  const lastConsumedRegisterNonceRef = useRef<number>(0);
  const latestCostLedgerRevisionRef = useRef<number>(0);
  const selfCostUpdateAtRef = useRef<number>(0);
  const [costStorageStatus, setCostStorageStatus] = useState<CostControlStorageStatus>(() =>
    getCostControlStorageStatus()
  );
  const [staleCostLedgerWarning, setStaleCostLedgerWarning] = useState(false);
  const [costReloadTick, setCostReloadTick] = useState(0);

  useEffect(() => {
    latestCostLedgerRevisionRef.current = costLedger.revision ?? 0;
  }, [costLedger.revision]);

  useEffect(() => {
    let active = true;
    setCostLedgerLoaded(false);
    void Promise.all([
      loadProjectCostControlLedger(projectId),
      loadProjectRelations(projectId),
    ])
      .then(([loadedLedger, loadedRelations]) => {
        if (!active) return;
        latestCostLedgerRevisionRef.current = loadedLedger.revision ?? 0;
        setCostLedger(loadedLedger);
        setRelations(loadedRelations);
        setStaleCostLedgerWarning(false);
        setCostStorageStatus(getCostControlStorageStatus());
        setCostLedgerLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setCostStorageStatus(getCostControlStorageStatus());
        setExportFeedback({
          kind: 'error',
          message: err instanceof Error ? err.message : 'خطا در بارگذاری دفتر کنترل پروژه.',
        });
        setCostLedgerLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [projectId, costReloadTick]);

  useEffect(() => {
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId && detail.projectId !== projectId) return;
      if (Date.now() - selfCostUpdateAtRef.current < 300) return;
      setStaleCostLedgerWarning(true);
    };
    const onStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<CostControlStorageStatus>).detail;
      setCostStorageStatus(detail ?? getCostControlStorageStatus());
    };
    const onStorage = (ev: StorageEvent) => {
      if (
        !ev.key ||
        ev.key === COST_CONTROL_FALLBACK_KEY ||
        ev.key === PROJECT_RELATIONS_FALLBACK_KEY
      ) {
        setStaleCostLedgerWarning(true);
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
  }, [projectId]);

  const handleSaveCostLedger = async (next: ProjectCostControlLedger) => {
    const baseRevision = latestCostLedgerRevisionRef.current;
    const ok = await requestGlobalConfirm({
      kind: 'update',
      title: 'تأیید ثبت تغییرات دفتر کنترل پروژه',
      message: `آیا اعمال و ثبت این تغییرات در دفتر کنترل پروژه «${project?.title ?? ''}» را تأیید می‌کنید؟`,
    });
    if (!ok) {
      throw new ConfirmCancelledError();
    }
    try {
      selfCostUpdateAtRef.current = Date.now();
      const saved = await saveProjectCostControlLedger(next, { expectedRevision: baseRevision });
      latestCostLedgerRevisionRef.current = saved.revision ?? baseRevision + 1;
      setCostLedger(saved);
      setStaleCostLedgerWarning(false);
      setCostStorageStatus(getCostControlStorageStatus());
    } catch (err) {
      setCostStorageStatus(getCostControlStorageStatus());
      setExportFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی دفتر کنترل پروژه.',
      });
      throw err;
    }
  };

  const handleSaveRelation = async (rel: ProjectRelation) => {
    const ok = await requestGlobalConfirm({
      kind: 'create',
      title: 'تأیید ثبت ارتباط پروژه',
      message: 'آیا ثبت ارتباط بین این دو پروژه را تأیید می‌کنید؟',
    });
    if (!ok) return;
    try {
      selfCostUpdateAtRef.current = Date.now();
      await saveProjectRelation(rel, { expectedRevision: rel.revision });
      const updated = await loadProjectRelations(projectId);
      setRelations(updated);
      setStaleCostLedgerWarning(false);
      setCostStorageStatus(getCostControlStorageStatus());
    } catch (err) {
      setCostStorageStatus(getCostControlStorageStatus());
      setExportFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'خطا در ثبت ارتباط پروژه.',
      });
      throw err;
    }
  };

  const handleDeleteRelation = async (relId: string) => {
    const ok = await requestGlobalConfirm({
      kind: 'delete',
      title: 'تأیید حذف ارتباط پروژه',
      message: 'آیا از حذف ارتباط ثبت‌شده بین این دو پروژه اطمینان دارید؟',
      danger: true,
    });
    if (!ok) return;
    const targetRel = relations.find((r) => r.id === relId);
    try {
      selfCostUpdateAtRef.current = Date.now();
      await deleteProjectRelation(relId, { expectedRevision: targetRel?.revision });
      const updated = await loadProjectRelations(projectId);
      setRelations(updated);
      setStaleCostLedgerWarning(false);
      setCostStorageStatus(getCostControlStorageStatus());
    } catch (err) {
      setCostStorageStatus(getCostControlStorageStatus());
      setExportFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'خطا در حذف ارتباط پروژه.',
      });
      throw err;
    }
  };

  // Guard against parent activeTab echo overwriting internal registers (root-cause fix for 1st-click bug!)
  const prevProjectIdRef = useRef<string>(projectId);
  const lastSelfEmittedTabRef = useRef<ProjectDetailTab | undefined>(activeTab);

  useEffect(() => {
    const projectChanged = prevProjectIdRef.current !== projectId;
    prevProjectIdRef.current = projectId;
    if (!projectChanged && activeTab === lastSelfEmittedTabRef.current) {
      return;
    }
    lastSelfEmittedTabRef.current = activeTab;
    const mapped = mapLegacyTabToSectionAndRegister(activeTab);
    setActiveWindow(mapped.openWindow);
    setManageGroup(mapped.group);
    setManageSubViewOpen(mapped.subOpen);
    setActiveRegister(mapped.register);
    setTab(mapped.legacyTab);
  }, [activeTab, projectId]);

  useEffect(() => {
    if (externalOpenStatementKey > 0) {
      lastSelfEmittedTabRef.current = 'minutes';
      setRegisterReturnStack([]);
      setActiveWindow('manage');
      setManageGroup('finance');
      setManageSubViewOpen(true);
      setActiveRegister('minutes');
      setTab('minutes');
      setAutoOpenStatementKey(externalOpenStatementKey);
    }
  }, [externalOpenStatementKey]);

  // Apply deep navigation targets emitted by Global Search (strictly once per nonce)
  useEffect(() => {
    const nonce = externalRegisterTarget?.nonce ?? 0;
    if (!externalRegisterTarget || !nonce) return;
    if (lastConsumedRegisterNonceRef.current === nonce) return;
    lastConsumedRegisterNonceRef.current = nonce;

    setRegisterReturnStack([]);
    if (externalRegisterTarget.window === 'reports') {
      setActiveWindow('reports');
      setManageSubViewOpen(false);
      onConsumeExternalRegisterTarget?.(nonce);
      return;
    }
    if (externalRegisterTarget.window === 'details') {
      setActiveWindow('details');
      setManageSubViewOpen(false);
      onConsumeExternalRegisterTarget?.(nonce);
      return;
    }
    const targetReg = externalRegisterTarget.register ?? 'dashboard';
    setActiveWindow('manage');
    setManageGroup(getGroupForRegister(targetReg));
    setManageSubViewOpen(true);
    setActiveRegister(targetReg);

    let legacy: ProjectDetailTab = 'control-hub';
    if (targetReg === 'correspondence') {
      legacy = externalRegisterTarget.docMode === 'attachments' ? 'attachments' : 'correspondence';
    } else if (targetReg === 'stages') {
      legacy = 'stages';
    } else if (targetReg === 'contracts') {
      legacy = 'contracts';
    } else if (targetReg === 'minutes') {
      legacy = 'minutes';
    } else if (targetReg === 'actions') {
      legacy = 'actions';
    } else if (targetReg === 'work-orders') {
      legacy = 'cost-control';
    }
    lastSelfEmittedTabRef.current = legacy;
    setTab(legacy);

    if (externalRegisterTarget.openStatementCreator && targetReg === 'minutes') {
      setAutoOpenStatementKey(nonce);
    }
    if (targetReg === 'review-ledger') {
      setJumpReviewDossierId(null);
      setJumpCreateReviewWoId(null);
      setJumpReviewSubTab(externalRegisterTarget.reviewSubTab);
      setJumpReviewSectionKey(externalRegisterTarget.reviewSectionKey);
      setJumpReviewSectionNonce(nonce);
    }
    onConsumeExternalRegisterTarget?.(nonce);
  }, [externalRegisterTarget, onConsumeExternalRegisterTarget]);

  const handleSelectRegister = (
    next: DossierRegisterId,
    docMode?: 'letters' | 'attachments',
    options?: { pushReturnFromWorkOrders?: boolean }
  ) => {
    if (options?.pushReturnFromWorkOrders) {
      setRegisterReturnStack((prev) => [
        ...prev,
        {
          manageGroup,
          manageSubViewOpen,
          activeRegister,
          tab,
          preserveWorkOrders: activeRegister === 'work-orders',
        },
      ]);
    } else if (next !== activeRegister) {
      setRegisterReturnStack([]);
    }
    setActiveWindow('manage');
    setManageGroup(getGroupForRegister(next));
    setManageSubViewOpen(true);
    setActiveRegister(next);
    let legacy: ProjectDetailTab = 'control-hub';
    if (next === 'correspondence') {
      legacy = docMode === 'attachments' ? 'attachments' : 'correspondence';
    } else if (next === 'stages') {
      legacy = 'stages';
    } else if (next === 'contracts') {
      legacy = 'contracts';
    } else if (next === 'minutes') {
      legacy = 'minutes';
    } else if (next === 'actions') {
      legacy = 'actions';
    } else if (next === 'work-orders') {
      legacy = 'cost-control';
    }
    setTab(legacy);
    if (legacy !== lastSelfEmittedTabRef.current) {
      lastSelfEmittedTabRef.current = legacy;
      onTabChange?.(legacy);
    }
  };

  const handleSelectTab = (next: ProjectDetailTab) => {
    const mapped = mapLegacyTabToSectionAndRegister(next);
    setActiveWindow(mapped.openWindow ?? 'manage');
    setManageGroup(mapped.group ?? getGroupForRegister(mapped.register));
    setManageSubViewOpen(true);
    setActiveRegister(mapped.register);
    setTab(next);
    lastSelfEmittedTabRef.current = next;
    onTabChange?.(next);
  };

  const [stageFilter, setStageFilter] = useState<StageFilterMode>('همه');
  const [stageSelectKey, setStageSelectKey] = useState<string>('همه');
  const [draggingStageId, setDraggingStageId] = useState<string | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);
  const topStageScrollRef = useRef<HTMLDivElement | null>(null);
  const tableStageScrollRef = useRef<HTMLDivElement | null>(null);
  const stageScrollSyncingRef = useRef<'top' | 'table' | null>(null);
  const [stageTableScrollWidth, setStageTableScrollWidth] = useState<number>(1300);

  useEffect(() => {
    if (activeWindow !== 'manage' || !manageSubViewOpen || activeRegister !== 'stages') return;
    const tableEl = tableStageScrollRef.current;
    if (!tableEl) return;
    const updateWidth = () => {
      setStageTableScrollWidth(tableEl.scrollWidth);
    };
    updateWidth();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateWidth) : null;
    if (ro) ro.observe(tableEl);
    window.addEventListener('resize', updateWidth);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, [activeWindow, manageSubViewOpen, activeRegister, project?.stages.length ?? 0, stageFilter, stageSelectKey]);

  const handleStageScrollSync = (source: 'top' | 'table') => {
    if (stageScrollSyncingRef.current && stageScrollSyncingRef.current !== source) return;
    const from = source === 'top' ? topStageScrollRef.current : tableStageScrollRef.current;
    const to = source === 'top' ? tableStageScrollRef.current : topStageScrollRef.current;
    if (!from || !to) return;
    stageScrollSyncingRef.current = source;
    if (Math.abs(to.scrollLeft - from.scrollLeft) > 1) {
      to.scrollLeft = from.scrollLeft;
    }
    requestAnimationFrame(() => {
      stageScrollSyncingRef.current = null;
    });
  };

  const [editingProject, setEditingProject] = useState(false);
  const [newStageTitle, setNewStageTitle] = useState('');
  const [showScheduleHistory, setShowScheduleHistory] = useState(false);

  const [quickDocCat, setQuickDocCat] = useState<DocumentCategory | null>(null);
  const [editingQuickDoc, setEditingQuickDoc] = useState<DocumentItem | null>(null);
  const [viewingDossierDocId, setViewingDossierDocId] = useState<string | null>(null);
  const [viewingDossierActionId, setViewingDossierActionId] = useState<string | null>(null);
  const viewingDossierDoc = useMemo(
    () =>
      viewingDossierDocId
        ? store.documents.find((d) => d.id === viewingDossierDocId) ?? null
        : null,
    [viewingDossierDocId, store.documents]
  );
  const viewingDossierAction = useMemo(
    () =>
      viewingDossierActionId
        ? store.actions.find((a) => a.id === viewingDossierActionId) ?? null
        : null,
    [viewingDossierActionId, store.actions]
  );
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [previewState, setPreviewState] = useState<{
    att: AttachmentRecord;
    siblings?: AttachmentRecord[];
  } | null>(null);
  const [deletingAtt, setDeletingAtt] = useState<AttachmentRecord | null>(null);
  const [editingAttMeta, setEditingAttMeta] = useState<AttachmentRecord | null>(null);
  const quickDocSnapshotRef = useRef<string>('');
  const [exportFeedback, setExportFeedback] = useState<{
    kind: 'error' | 'info';
    message: string;
  } | null>(null);

  // Amendment form state
  const [amendTitle, setAmendTitle] = useState('');
  const [amendNumber, setAmendNumber] = useState('');
  const [amendDate, setAmendDate] = useState(todayIsoDate());
  const [amendType, setAmendType] = useState<ContractAmendment['type']>('افزایش');
  const [amendAmount, setAmendAmount] = useState('');
  const [amendDays, setAmendDays] = useState('');
  const [amendBasis, setAmendBasis] = useState('');
  const [amendReason, setAmendReason] = useState('');
  const [amendApproved, setAmendApproved] = useState(true);

  // Attachment upload metadata & filters
  const [attFilterType, setAttFilterType] = useState('همه');
  const [attLinkFilter, setAttLinkFilter] = useState<'همه' | 'صورت‌وضعیت' | 'بدون‌صورت‌وضعیت'>('همه');
  const [upDocType, setUpDocType] = useState('سند / پیوست پروژه');
  const [upDocNumber, setUpDocNumber] = useState('');
  const [upDocDate, setUpDocDate] = useState(todayIsoDate());
  const [upSender, setUpSender] = useState('');
  const [upReceivedDate, setUpReceivedDate] = useState(todayIsoDate());
  const [upReviewStatus, setUpReviewStatus] =
    useState<NonNullable<AttachmentRecord['reviewStatus']>>('در انتظار بررسی');
  const [upStatementId, setUpStatementId] = useState('');
  const [upNotes, setUpNotes] = useState('');
  const [linkExistingAttId, setLinkExistingAttId] = useState('');

  // Quick document modal state (unified with system code & inline attachments)
  const [docSystemNumber, setDocSystemNumber] = useState('');
  const [docSystemCodeManual, setDocSystemCodeManual] = useState(false);
  const [docNumber, setDocNumber] = useState('');
  const [docDate, setDocDate] = useState(todayIsoDate());
  const [docSubject, setDocSubject] = useState('');
  const [docParty, setDocParty] = useState('');
  const [docSummary, setDocSummary] = useState('');
  const [docPendingFiles, setDocPendingFiles] = useState<File[]>([]);
  const [docExistingAttIds, setDocExistingAttIds] = useState<string[]>([]);
  const [docSearchQuery, setDocSearchQuery] = useState('');
  const [dossierSearch, setDossierSearch] = useState('');

  // Quick action modal state
  const [actTitle, setActTitle] = useState('');
  const [actDesc, setActDesc] = useState('');
  const [actRegDate, setActRegDate] = useState(todayIsoDate());
  const [actDue, setActDue] = useState('');
  const [actPriority, setActPriority] = useState<'فوری' | 'عادی' | 'کم'>('عادی');
  const [actPendingFiles, setActPendingFiles] = useState<File[]>([]);
  const [actError, setActError] = useState('');

  const projectDocs = useMemo(
    () => store.documents.filter((d) => d.projectId === projectId),
    [store.documents, projectId]
  );
  const projectActions = useMemo(
    () => store.actions.filter((a) => a.projectId === projectId),
    [store.actions, projectId]
  );
  const projectStatements = useMemo(
    () => store.progressStatements.filter((s) => s.projectId === projectId),
    [store.progressStatements, projectId]
  );
  const projectForms = useMemo(
    () => store.formSubmissions.filter((s) => s.projectId === projectId),
    [store.formSubmissions, projectId]
  );
  const projectAttachments = useMemo(
    () =>
      resolveUniqueAttachments(store.attachments, {
        projectId,
        extraIds: [
          ...projectDocs.flatMap((d) => d.attachmentIds ?? []),
          ...projectActions.flatMap((a) => a.attachmentIds ?? []),
          ...projectStatements.flatMap((s) => s.attachmentIds ?? []),
          ...projectForms.flatMap((f) => f.attachmentIds ?? []),
        ],
      }),
    [store.attachments, projectId, projectDocs, projectActions, projectStatements, projectForms]
  );
  const unlinkedGlobalAttachments = useMemo(() => {
    const existingIds = new Set(projectAttachments.map((a) => a.id));
    return store.attachments.filter((a) => !existingIds.has(a.id));
  }, [store.attachments, projectAttachments]);
  const budget = store.budgets.find((b) => b.projectId === projectId);
  const payments = useMemo(
    () => store.payments.filter((p) => p.projectId === projectId),
    [store.payments, projectId]
  );
  const projectEvents = useMemo(
    () => store.financialEvents.filter((e) => e.projectId === projectId),
    [store.financialEvents, projectId]
  );

  const ledger = useMemo(() => {
    if (!project) return null;
    return calculateProjectFinancialLedger(
      project,
      budget,
      projectStatements,
      payments,
      projectEvents
    );
  }, [project, budget, projectStatements, payments, projectEvents]);

  if (!project || !ledger) {
    return (
      <div className="mx-auto max-w-5xl p-8 text-center text-sm text-[#5B6573]">
        پرونده پروژه مورد نظر یافت نشد.
      </div>
    );
  }

  const contractSummary = ledger.contractSummary;

  const activeDossierQuery = dossierSearch.trim();

  const filteredStages = project.stages.filter((st) => {
    if (stageSelectKey !== 'همه' && st.id !== stageSelectKey) return false;
    if (stageFilter === 'فعال' && !st.enabled) return false;
    if (stageFilter === 'انجام‌شده' && !(st.enabled && st.status === 'انجام‌شده')) return false;
    if (stageFilter === 'در حال انجام' && !(st.enabled && st.status === 'در حال انجام')) return false;
    if (stageFilter === 'انجام‌نشده' && !(st.enabled && st.status === 'انجام‌نشده')) return false;
    if (!activeDossierQuery) return true;
    return matchesPersianSearch(activeDossierQuery, [
      st.title,
      st.status,
      st.responsibleName,
      st.delayReason,
      st.correctiveAction,
      st.notes,
      indexableDateText(st.startDate),
      indexableDateText(st.plannedEndDate),
      indexableDateText(st.completedDate),
    ]);
  });

  const filteredActions = activeDossierQuery
    ? projectActions.filter((a) => {
        const actAtts = store.attachments.filter(
          (att) => att.actionId === a.id || (a.attachmentIds ?? []).includes(att.id)
        );
        return matchesPersianSearch(activeDossierQuery, [
          a.title,
          a.description,
          a.followUpResult,
          a.notes,
          a.priority,
          a.status,
          indexableDateText(a.registeredDate),
          indexableDateText(a.dueDate),
          indexableDateText(a.completedDate),
          ...actAtts.map((att) => `${att.fileName} ${att.documentNumber ?? ''} ${att.notes ?? ''}`),
        ]);
      })
    : projectActions;

  const filteredAmendments = activeDossierQuery
    ? (project.contractAmendments ?? []).filter((am) =>
        matchesPersianSearch(activeDossierQuery, [
          am.title,
          am.amendmentNumber,
          am.type,
          am.basisDocument,
          am.reason,
          am.approved ? 'مصوب' : 'در انتظار تصویب',
          indexableAmountText(am.amountChange),
          indexableDateText(am.date),
        ])
      )
    : project.contractAmendments ?? [];

  const filteredStatementsCount = activeDossierQuery
    ? projectStatements.filter((st) =>
        matchesPersianSearch(activeDossierQuery, [
          'صورت وضعیت',
          st.statementNumber,
          st.statementType,
          st.status,
          st.projectCode,
          st.projectTitle,
          st.contractorName,
          st.contractOrOrderNumber,
          st.ceoOrderNumber,
          st.budgetCode,
          st.fiscalYear,
          st.fundingSource,
          st.workPeriodLabel,
          st.technicalReviewResult,
          st.documentReviewNotes,
          st.supervisorReport,
          st.discrepanciesAndDefects,
          st.expertOpinion,
          indexableDateText(st.receiptDate),
          indexableAmountText(st.currentStatementAmount),
          indexableAmountText(st.netPayableAmount),
          ...(st.workflowStages ?? []).map(
            (w) => `${w.title} ${w.responsibleName} ${w.notes} ${w.status}`
          ),
        ])
      ).length
    : projectStatements.length;

  const filteredForms = activeDossierQuery
    ? projectForms.filter((sub) => {
        const subAtts = store.attachments.filter(
          (a) => a.formSubmissionId === sub.id || (sub.attachmentIds ?? []).includes(a.id)
        );
        return matchesPersianSearch(activeDossierQuery, [
          sub.templateTitle,
          sub.templateCode,
          sub.systemDocumentNumber,
          sub.submissionNumber,
          sub.status,
          indexableDateText(sub.submissionDate),
          extractIndexableValues(sub.values),
          ...sub.signatures.map((s) => `${s.snapshotFullName} ${s.snapshotRoleTitle} ${s.comment}`),
          ...subAtts.map((a) => `${a.fileName} ${a.documentNumber ?? ''} ${a.notes ?? ''}`),
        ]);
      })
    : projectForms;

  const updateStage = async (stageId: string, patch: Partial<ProjectStage>) => {
    const prevStage = project.stages.find((s) => s.id === stageId);
    const updatedStages = project.stages.map((s) =>
      s.id === stageId ? { ...s, ...patch } : s
    );

    const historyEntries: ProjectScheduleHistoryEntry[] = [];
    if (prevStage) {
      const now = new Date().toISOString();
      const trackFields: Array<{ key: keyof ProjectStage; label: string }> = [
        { key: 'status', label: 'وضعیت اجرا' },
        { key: 'startDate', label: 'تاریخ شروع' },
        { key: 'plannedEndDate', label: 'تاریخ پایان برنامه‌ای' },
        { key: 'completedDate', label: 'تاریخ اتمام واقعی' },
        { key: 'responsibleName', label: 'مسئول مرحله' },
        { key: 'progressPercent', label: 'درصد پیشرفت' },
        { key: 'delayDays', label: 'تاخیر (روز)' },
      ];
      for (const tf of trackFields) {
        if (patch[tf.key] !== undefined && String(patch[tf.key] ?? '') !== String(prevStage[tf.key] ?? '')) {
          historyEntries.push({
            id: generateId('sch'),
            timestamp: now,
            stageId: prevStage.id,
            stageTitle: prevStage.title,
            fieldChanged: tf.label,
            previousValue: String(prevStage[tf.key] ?? '—'),
            newValue: String(patch[tf.key] ?? '—'),
          });
        }
      }
    }

    await store.saveProject(
      {
        ...project,
        stages: updatedStages,
        scheduleHistory: [...(project.scheduleHistory ?? []), ...historyEntries].slice(-120),
      },
      false
    );
  };

  const reorderStagesArray = async (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= project.stages.length ||
      toIndex >= project.stages.length
    ) {
      return;
    }
    const next = [...project.stages];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    const reindexed = next.map((s, idx) => ({ ...s, order: idx + 1 }));
    const entry: ProjectScheduleHistoryEntry = {
      id: generateId('sch'),
      timestamp: new Date().toISOString(),
      stageId: moved.id,
      stageTitle: moved.title,
      fieldChanged: 'ترتیب نمایشی مرحله',
      previousValue: String(fromIndex + 1),
      newValue: String(toIndex + 1),
    };
    await store.saveProject(
      {
        ...project,
        stages: reindexed,
        scheduleHistory: [...(project.scheduleHistory ?? []), entry].slice(-120),
      },
      false
    );
  };

  const handleMoveStage = async (stageId: string, direction: 'up' | 'down') => {
    const fromIdx = project.stages.findIndex((s) => s.id === stageId);
    if (fromIdx < 0) return;
    const toIdx = direction === 'up' ? fromIdx - 1 : fromIdx + 1;
    await reorderStagesArray(fromIdx, toIdx);
  };

  const handleReorderStageByIds = async (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const fromIdx = project.stages.findIndex((s) => s.id === fromId);
    const toIdx = project.stages.findIndex((s) => s.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    await reorderStagesArray(fromIdx, toIdx);
  };

  const addCustomStage = async () => {
    if (!newStageTitle.trim()) return;
    const nextStage: ProjectStage = {
      id: generateId('stg'),
      key: generateId('custom'),
      title: newStageTitle.trim(),
      order: project.stages.length + 1,
      enabled: true,
      status: 'انجام‌نشده',
    };
    await store.saveProject({ ...project, stages: [...project.stages, nextStage] }, false);
    setNewStageTitle('');
  };

  const handleAddAmendment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amendTitle.trim()) return;
    const rawAmt = Number(amendAmount) || 0;
    const signedAmt =
      amendType === 'کاهش' ? -Math.abs(rawAmt) : amendType === 'افزایش' ? Math.abs(rawAmt) : rawAmt;

    const newAmendment: ContractAmendment = {
      id: generateId('amd'),
      title: amendTitle.trim(),
      amendmentNumber: amendNumber.trim() || undefined,
      date: amendDate || todayIsoDate(),
      type: amendType,
      amountChange: signedAmt,
      timeExtensionDays: Number(amendDays) || 0,
      basisDocument: amendBasis.trim() || undefined,
      reason: amendReason.trim() || undefined,
      approved: amendApproved,
      approvedDate: amendApproved ? amendDate || todayIsoDate() : undefined,
    };

    const nextAmendments = [...(project.contractAmendments ?? []), newAmendment];
    const baseInitial = project.initialContractAmount ?? project.contractAmount ?? 0;
    const candidate: typeof project = {
      ...project,
      initialContractAmount: baseInitial,
      contractAmendments: nextAmendments,
    };
    const nextSummary = calculateContractSummary(candidate);
    candidate.contractAmount = nextSummary.modifiedContractAmount;

    await store.saveProject(candidate, false);
    setAmendTitle('');
    setAmendNumber('');
    setAmendAmount('');
    setAmendDays('');
    setAmendBasis('');
    setAmendReason('');
  };

  const handleToggleAmendmentApproved = async (amendmentId: string) => {
    const nextAmendments = (project.contractAmendments ?? []).map((a) =>
      a.id === amendmentId
        ? {
            ...a,
            approved: !a.approved,
            approvedDate: !a.approved ? todayIsoDate() : undefined,
          }
        : a
    );
    const baseInitial = project.initialContractAmount ?? project.contractAmount ?? 0;
    const candidate = {
      ...project,
      initialContractAmount: baseInitial,
      contractAmendments: nextAmendments,
    };
    candidate.contractAmount = calculateContractSummary(candidate).modifiedContractAmount;
    await store.saveProject(candidate, false);
  };

  const handleRemoveAmendment = async (amendmentId: string) => {
    const nextAmendments = (project.contractAmendments ?? []).filter((a) => a.id !== amendmentId);
    const baseInitial = project.initialContractAmount ?? project.contractAmount ?? 0;
    const candidate = {
      ...project,
      initialContractAmount: baseInitial,
      contractAmendments: nextAmendments,
    };
    candidate.contractAmount = calculateContractSummary(candidate).modifiedContractAmount;
    await store.saveProject(candidate, false);
  };

  const computeQuickDocAutoCode = (cat: DocumentCategory, excludeDocId?: string) =>
    generateSystemDocumentNumber({
      project,
      categoryOrCode: cat,
      existingDocuments: store.documents,
      existingFormSubmissions: store.formSubmissions,
      excludeId: excludeDocId,
    });

  const openQuickDocModal = (cat: DocumentCategory, existing?: DocumentItem) => {
    setEditingQuickDoc(existing ?? null);
    setQuickDocCat(existing?.category ?? cat);
    if (existing) {
      setDocSystemNumber(
        existing.systemDocumentNumber || computeQuickDocAutoCode(existing.category, existing.id)
      );
      setDocSystemCodeManual(Boolean(existing.systemDocumentNumber));
      setDocNumber(existing.documentNumber ?? '');
      setDocDate(existing.date || todayIsoDate());
      setDocSubject(existing.subject ?? '');
      setDocParty(existing.senderOrReceiver ?? '');
      setDocSummary(existing.summary ?? '');
      setDocExistingAttIds(existing.attachmentIds ?? []);
      quickDocSnapshotRef.current = JSON.stringify({
        cat,
        docNumber: existing.documentNumber ?? '',
        docDate: existing.date || todayIsoDate(),
        docSubject: existing.subject ?? '',
        docParty: existing.senderOrReceiver ?? '',
        docSummary: existing.summary ?? '',
        attIds: existing.attachmentIds ?? [],
      });
    } else {
      setDocSystemNumber(computeQuickDocAutoCode(cat));
      setDocSystemCodeManual(false);
      setDocNumber('');
      setDocDate(todayIsoDate());
      setDocSubject('');
      setDocParty('');
      setDocSummary('');
      setDocExistingAttIds([]);
      quickDocSnapshotRef.current = JSON.stringify({
        cat,
        docNumber: '',
        docDate: todayIsoDate(),
        docSubject: '',
        docParty: '',
        docSummary: '',
        attIds: [],
      });
    }
    setDocPendingFiles([]);
  };

  const closeQuickDocModal = () => {
    quickDocSnapshotRef.current = '';
    setQuickDocCat(null);
    setEditingQuickDoc(null);
    setDocPendingFiles([]);
    setDocExistingAttIds([]);
  };

  const isQuickDocDirty =
    Boolean(quickDocCat) &&
    Boolean(quickDocSnapshotRef.current) &&
    (docPendingFiles.length > 0 ||
      JSON.stringify({
        cat: quickDocCat,
        docNumber,
        docDate,
        docSubject,
        docParty,
        docSummary,
        attIds: docExistingAttIds,
      }) !== quickDocSnapshotRef.current);

  const requestCloseQuickDoc = () => {
    if (isQuickDocDirty) {
      setPendingNavSaveFn(() => () => executeQuickDocSave());
      setPendingNavAction(() => () => closeQuickDocModal());
      return;
    }
    closeQuickDocModal();
  };

  const executeQuickDocSave = async (): Promise<boolean> => {
    if (!quickDocCat || !docSubject.trim()) return false;
    const isNewDoc = !editingQuickDoc;
    const batch = await confirmBatch(
      {
        kind: isNewDoc ? 'create' : 'update',
        title: isNewDoc ? 'تأیید ثبت سند یا مکاتبه' : 'تأیید ویرایش سند یا مکاتبه',
        message: isNewDoc
          ? `آیا ثبت سند «${docSubject.trim()}»${docPendingFiles.length > 0 ? ` همراه با ${toPersianDigits(docPendingFiles.length)} فایل پیوست` : ''} را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات روی سند «${docSubject.trim()}» را تأیید می‌کنید؟`,
      },
      async () => {
        const now = new Date().toISOString();
        const docId = editingQuickDoc?.id ?? generateId('doc');
        const finalSystemCode =
          docSystemNumber.trim() || computeQuickDocAutoCode(quickDocCat, docId);

        const nextAttIds = new Set<string>(docExistingAttIds);
        for (const file of docPendingFiles) {
          const savedAtt = await store.addAttachment(file, {
            projectId: project.id,
            documentId: docId,
            documentType: quickDocCat,
            documentNumber: finalSystemCode || docNumber.trim() || undefined,
            documentDate: docDate,
            senderOrIssuer: docParty.trim() || undefined,
          });
          nextAttIds.add(savedAtt.id);
        }

        const doc: DocumentItem = {
          id: docId,
          category: quickDocCat,
          systemDocumentNumber: finalSystemCode,
          documentNumber: docNumber.trim(),
          date: docDate,
          subject: docSubject.trim(),
          senderOrReceiver: docParty.trim(),
          projectId: project.id,
          formSubmissionId: editingQuickDoc?.formSubmissionId,
          summary: docSummary.trim(),
          status: editingQuickDoc?.status ?? 'جاری',
          attachmentIds: Array.from(nextAttIds),
          signatures: editingQuickDoc?.signatures,
          isSample: false,
          createdAt: editingQuickDoc?.createdAt ?? now,
          updatedAt: now,
          updatedByDevice: store.settings.deviceId,
        };
        await store.saveDocument(doc, isNewDoc);
      }
    );
    if (!batch.confirmed) return false;
    closeQuickDocModal();
    setDocNumber('');
    setDocSubject('');
    setDocParty('');
    setDocSummary('');
    return true;
  };

  const handleQuickDocSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeQuickDocSave();
  };

  const executeQuickActionSave = async (): Promise<boolean> => {
    if (!actTitle.trim()) {
      setActError('وارد کردن «عنوان اقدام» الزامی است.');
      return false;
    }
    if (!actRegDate.trim()) {
      setActError('انتخاب «تاریخ ثبت» الزامی است.');
      return false;
    }
    if (!actDesc.trim()) {
      setActError('وارد کردن «شرح اقدام» الزامی است.');
      return false;
    }
    setActError('');
    const batch = await confirmBatch(
      {
        kind: 'create',
        title: 'تأیید ثبت اقدام جدید',
        message: `آیا ثبت اقدام «${actTitle.trim()}»${actPendingFiles.length > 0 ? ` همراه با ${toPersianDigits(actPendingFiles.length)} فایل پیوست` : ''} را تأیید می‌کنید؟`,
      },
      async () => {
        const now = new Date().toISOString();
        const actionId = generateId('act');
        const attachmentIds: string[] = [];
        for (const file of actPendingFiles) {
          const savedAtt = await store.addAttachment(file, {
            projectId: project.id,
            actionId,
          });
          attachmentIds.push(savedAtt.id);
        }
        const item: ActionItem = {
          id: actionId,
          title: actTitle.trim(),
          description: actDesc.trim(),
          projectId: project.id,
          registeredDate: actRegDate.trim(),
          dueDate: actDue.trim() || undefined,
          priority: actPriority,
          status: 'در انتظار',
          followUpResult: '',
          notes: '',
          attachmentIds,
          createdAt: now,
          updatedAt: now,
          updatedByDevice: store.settings.deviceId,
        };
        await store.saveAction(item, true);
      }
    );
    if (!batch.confirmed) return false;
    setQuickActionOpen(false);
    setActTitle('');
    setActDesc('');
    setActRegDate(todayIsoDate());
    setActDue('');
    setActPendingFiles([]);
    setActError('');
    return true;
  };

  const handleQuickActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeQuickActionSave();
  };

  const isQuickActionDirty =
    quickActionOpen &&
    Boolean(actTitle.trim() || actDesc.trim() || actDue.trim() || actPendingFiles.length > 0);

  const requestCloseQuickAction = () => {
    if (isQuickActionDirty) {
      setPendingNavSaveFn(() => () => executeQuickActionSave());
      setPendingNavAction(() => () => {
        setQuickActionOpen(false);
        setActTitle('');
        setActDesc('');
        setActDue('');
        setActPendingFiles([]);
        setActError('');
      });
      return;
    }
    setQuickActionOpen(false);
  };

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    try {
      await confirmBatch(
        {
          kind: 'create',
          title: 'تأیید بارگذاری پیوست‌های پروژه',
          message: `آیا بارگذاری و ثبت ${toPersianDigits(files.length)} فایل پیوست در پرونده پروژه «${project.title}» را تأیید می‌کنید؟`,
        },
        async () => {
          for (const file of files) {
            await store.addAttachment(file, {
              projectId: project.id,
              documentType: upDocType.trim() || undefined,
              documentNumber: upDocNumber.trim() || undefined,
              documentDate: upDocDate || undefined,
              senderOrIssuer: upSender.trim() || undefined,
              receivedDate: upReceivedDate || undefined,
              reviewStatus: upReviewStatus,
              statementId: upStatementId || undefined,
              notes: upNotes.trim() || undefined,
            });
          }
        }
      );
    } catch (err) {
      if (!isConfirmCancelledError(err)) throw err;
    }
  };

  const handleLinkExistingToProject = async () => {
    if (!linkExistingAttId) return;
    await store.linkExistingAttachment(linkExistingAttId, {
      projectId: project.id,
      statementId: upStatementId || undefined,
    });
    setLinkExistingAttId('');
  };

  const filteredAttachments = projectAttachments.filter((att) => {
    if (attFilterType !== 'همه' && (att.documentType || 'سند / پیوست پروژه') !== attFilterType) {
      return false;
    }
    if (attLinkFilter === 'صورت‌وضعیت' && !att.statementId) return false;
    if (attLinkFilter === 'بدون‌صورت‌وضعیت' && Boolean(att.statementId)) return false;
    if (!activeDossierQuery) return true;
    const linkedStmt = att.statementId
      ? projectStatements.find((s) => s.id === att.statementId)
      : undefined;
    return matchesPersianSearch(activeDossierQuery, [
      att.fileName,
      att.documentType,
      att.documentNumber,
      att.senderOrIssuer,
      att.reviewStatus,
      att.notes,
      indexableDateText(att.documentDate),
      indexableDateText(att.receivedDate),
      linkedStmt ? `صورت وضعیت ${linkedStmt.statementNumber} ${linkedStmt.statementType}` : '',
    ]);
  });

  const attTypes = Array.from(
    new Set(['همه', ...projectAttachments.map((a) => a.documentType || 'سند / پیوست پروژه')])
  );

  const openAttachmentPreview = (att: AttachmentRecord, siblings?: AttachmentRecord[]) => {
    setPreviewState({ att, siblings });
  };

  const downloadAttachment = async (att: AttachmentRecord) => {
    setExportFeedback(null);
    const outcome = await saveBinaryFile(att.data, att.fileName, 'attachments', att.mimeType);
    if (outcome.cancelled) return;
    if (!outcome.ok) {
      setExportFeedback({
        kind: 'error',
        message: outcome.error || `ذخیره پیوست «${att.fileName}» ناموفق بود.`,
      });
      return;
    }
    if (outcome.savedPath) {
      setExportFeedback({
        kind: 'info',
        message: `فایل «${att.fileName}» در مسیر ${outcome.savedPath} ذخیره شد.`,
      });
    }
  };

  const exportSingleProject = async (format: 'word' | 'excel' | 'pdf') => {
    setExportFeedback(null);
    const techMetrics = computeTechnicalOfficeProjectMetrics({
      project,
      budget,
      ledger: costLedger,
    });
    const generatedStatementsTotalRial =
      techMetrics.draftOrReviewStatementsAmountRial +
      techMetrics.supervisorApprovedStatementsAmountRial +
      techMetrics.issuedOrSentStatementsAmountRial;
    const payload = buildProjectDossierExportPayload({
      project,
      letterhead: store.settings.letterhead,
      initialContractAmount: contractSummary.initialContractAmount,
      modifiedContractAmount: contractSummary.modifiedContractAmount,
      approvedBudgetRial: techMetrics.approvedBudgetRial,
      workOrderCommitmentRial: techMetrics.workOrderCommitmentRial,
      actualApprovedWorkRial: techMetrics.actualApprovedWorkRial,
      generatedStatementsTotalRial,
      remainingBudgetRial: techMetrics.remainingBudgetRial,
      formatProjectAmount,
    });
    const baseName = `project-${project.code}`;
    const formatLabel = format === 'word' ? 'Word' : format === 'excel' ? 'Excel' : 'PDF';
    const outcome =
      format === 'word'
        ? await exportToWordDocx(payload, baseName)
        : format === 'excel'
          ? await exportToExcelXlsx(payload, baseName)
          : await exportToPdfFile(payload, baseName);
    if (outcome.cancelled) return;
    if (!outcome.ok) {
      setExportFeedback({
        kind: 'error',
        message: outcome.error || `خروجی ${formatLabel} پرونده پروژه ذخیره نشد.`,
      });
      return;
    }
    setExportFeedback({
      kind: 'info',
      message: outcome.savedPath
        ? `گزارش ${formatLabel} پروژه در مسیر ${outcome.savedPath} ذخیره شد.`
        : `گزارش ${formatLabel} پروژه (${outcome.filename}) با موفقیت تولید و بارگیری شد.`,
    });
  };

  const correspondenceDocsCount = projectDocs.filter((d) =>
    ['نامه وارده', 'نامه صادره', 'مکاتبه داخلی', 'پیوست'].includes(d.category)
  ).length;

  const dossierRegisters: Array<{
    id: DossierRegisterId;
    label: string;
    count?: number;
    icon: React.ReactNode;
  }> = [
    {
      id: 'dashboard',
      label: 'داشبورد و وضعیت کلی',
      icon: <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'stages',
      label: 'مراحل اجرایی ۱۸گانه',
      count: project.stages.length,
      icon: <Layers className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'topics',
      label: 'موضوعات و فعالیت‌ها',
      count: costLedger.items.filter((i) => !i.archived).length,
      icon: <ListChecks className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'work-orders',
      label: 'دستورکارها',
      count: costLedger.workOrders.length,
      icon: <ClipboardList className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'expenses',
      label: 'بایگانی اسناد هزینه قدیمی (فقط‌خواندنی)',
      count: computeProjectExpenseTotals(costLedger).activeDocsCount,
      icon: <Wallet className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'review-ledger',
      label: 'رسیدگی و دفتر کل کارکرد',
      count: (costLedger.reviewDossiers ?? []).length,
      icon: <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'contracts',
      label: 'قراردادها و الحاقیه‌ها',
      count: (project.contractAmendments ?? []).length,
      icon: <ScrollText className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'minutes',
      label: 'صورت‌وضعیت‌ها و صورت‌جلسات',
      count: (costLedger.projectStatements?.length ?? 0) + projectStatements.length + projectForms.length,
      icon: <Wallet className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'correspondence',
      label: 'مکاتبات و پیوست‌ها',
      count: correspondenceDocsCount + projectAttachments.length,
      icon: <Paperclip className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'actions',
      label: 'اقدامات و پیگیری‌ها',
      count: projectActions.length,
      icon: <Check className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'relations',
      label: 'پروژه‌های مرتبط',
      count: relations.length,
      icon: <Link2 className="h-3.5 w-3.5 shrink-0" />,
    },
  ];

  const docMatchesQuery = (d: DocumentItem, query: string) => {
    const docAtts = store.attachments.filter(
      (a) => a.documentId === d.id || (d.attachmentIds ?? []).includes(a.id)
    );
    return matchesPersianSearch(query, [
      d.subject,
      d.category,
      d.systemDocumentNumber,
      d.documentNumber,
      d.senderOrReceiver,
      d.summary,
      d.status,
      indexableDateText(d.date),
      ...(d.signatures ?? []).map(
        (s) => `${s.snapshotFullName} ${s.snapshotRoleTitle} ${s.comment}`
      ),
      ...docAtts.map((a) => `${a.fileName} ${a.documentNumber ?? ''} ${a.notes ?? ''}`),
    ]);
  };

  const correspondenceMatchingCount = activeDossierQuery
    ? projectDocs.filter(
        (d) =>
          ['نامه وارده', 'نامه صادره', 'مکاتبه داخلی', 'پیوست'].includes(d.category) &&
          docMatchesQuery(d, activeDossierQuery)
      ).length
    : correspondenceDocsCount;

  const contractDocsMatchingCount = activeDossierQuery
    ? projectDocs.filter(
        (d) =>
          ['قرارداد', 'دستورکار'].includes(d.category) &&
          docMatchesQuery(d, activeDossierQuery)
      ).length
    : projectDocs.filter((d) => ['قرارداد', 'دستورکار'].includes(d.category)).length;

  const minutesDocsMatchingCount = activeDossierQuery
    ? projectDocs.filter(
        (d) =>
          ['صورتجلسه', 'صورت‌وضعیت'].includes(d.category) &&
          docMatchesQuery(d, activeDossierQuery)
      ).length
    : projectDocs.filter((d) => ['صورتجلسه', 'صورت‌وضعیت'].includes(d.category)).length;

  const renderDocList = (
    categories: DocumentCategory[],
    emptyMsg: string,
    createCategories: DocumentCategory[] = categories
  ) => {
    const rawList = projectDocs.filter((d) => categories.includes(d.category));
    const combinedQuery = [activeDossierQuery, docSearchQuery.trim()].filter(Boolean).join(' ');
    const list = combinedQuery
      ? rawList.filter((d) => docMatchesQuery(d, combinedQuery))
      : rawList;

    return (
      <div className="space-y-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {createCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => openQuickDocModal(cat)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>ثبت {cat}</span>
              </button>
            ))}
          </div>
          {rawList.length > 0 && (
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
              <input
                type="text"
                value={docSearchQuery}
                onChange={(e) => setDocSearchQuery(e.target.value)}
                placeholder="جست‌وجو با کد سامانه، شماره یا موضوع..."
                className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] pr-8 pl-2.5 text-xs focus:border-[#243B5A] focus:outline-none"
              />
            </div>
          )}
        </div>

        {list.length === 0 ? (
          <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-6 text-center text-sm text-[#788290]">
            {combinedQuery ? 'سندی مطابق با عبارت جست‌وجو یافت نشد.' : emptyMsg}
          </div>
        ) : (
          <div className="divide-y divide-[#E8E5DE] rounded-lg border border-[#E2DDD2] bg-[#FFFFFF]">
            {list.map((doc) => {
              const docAtts = store.attachments.filter(
                (a) => a.documentId === doc.id || (doc.attachmentIds ?? []).includes(a.id)
              );
              const displayCode = doc.documentNumber || doc.systemDocumentNumber || '—';
              return (
                <div
                  key={doc.id}
                  onClick={() => setViewingDossierDocId(doc.id)}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-[#FAF8F3] transition-colors cursor-pointer"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="shrink-0 rounded border border-[#E2DDD0] bg-[#FAF8F3] px-1.5 py-0.5 text-[10.5px] font-medium text-[#243B5A]">
                      {doc.category}
                    </span>
                    <span
                      dir="ltr"
                      className="shrink-0 text-[11px] font-medium tabular-nums text-[#5B6573]"
                    >
                      {toPersianDigits(displayCode)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewingDossierDocId(doc.id);
                      }}
                      className="min-w-0 truncate text-right text-sm font-medium text-[#1D3250] hover:text-[#243B5A] hover:underline cursor-pointer"
                      title={`مشاهده کامل: ${doc.subject}`}
                    >
                      {doc.subject}
                    </button>
                    {docAtts.length > 0 && (
                      <span
                        className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#F3EFE6] px-1.5 py-0.5 text-[10.5px] text-[#526071] tabular-nums"
                        title={`${toPersianDigits(docAtts.length)} پیوست`}
                      >
                        <Paperclip className="h-3 w-3" />
                        {toPersianDigits(docAtts.length)}
                      </span>
                    )}
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-[11px] tabular-nums text-[#788290]">
                      {formatJalaliDate(doc.date)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewingDossierDocId(doc.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                      title="مشاهده کامل سند"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openQuickDocModal(doc.category, doc)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573] hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer"
                      title="ویرایش / پیوست"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const isAmendmentDraftDirty =
    activeWindow === 'manage' &&
    manageSubViewOpen &&
    activeRegister === 'contracts' &&
    Boolean(
      amendTitle.trim() ||
        amendNumber.trim() ||
        amendAmount.trim() ||
        amendDays.trim() ||
        amendBasis.trim() ||
        amendReason.trim()
    );

  const activeRegisterDirty =
    activeRegister === 'work-orders'
      ? woDirty
      : activeRegister === 'topics'
        ? topicsDirty
        : activeRegister === 'expenses'
          ? expensesDirty
          : activeRegister === 'review-ledger'
            ? reviewDirty
            : false;

  const getActiveRegisterSaveFn = (): (() => Promise<boolean>) | null => {
    if (activeRegister === 'work-orders') return woSaveHandlerRef.current;
    if (activeRegister === 'topics') return topicsSaveHandlerRef.current;
    if (activeRegister === 'expenses') return expensesSaveHandlerRef.current;
    if (activeRegister === 'review-ledger') return reviewSaveHandlerRef.current;
    return null;
  };

  const hasUnsavedChanges =
    activeRegisterDirty ||
    isAmendmentDraftDirty ||
    woDirty;

  const getCloseSaveFn = (): (() => Promise<boolean>) | null => {
    if (activeRegisterDirty) return getActiveRegisterSaveFn();
    if (woDirty) return woSaveHandlerRef.current;
    return null;
  };

  const clearActiveRegisterDirty = () => {
    if (activeRegister === 'work-orders') setWoDirty(false);
    else if (activeRegister === 'topics') setTopicsDirty(false);
    else if (activeRegister === 'expenses') setExpensesDirty(false);
    else if (activeRegister === 'review-ledger') setReviewDirty(false);
  };

  const runGuardedNavigation = (action: () => void, includeHiddenWorkOrder = true) => {
    const dirty = includeHiddenWorkOrder
      ? hasUnsavedChanges
      : activeRegisterDirty || isAmendmentDraftDirty;
    if (dirty) {
      const saveFn = includeHiddenWorkOrder ? getCloseSaveFn() : getActiveRegisterSaveFn();
      setPendingNavSaveFn(saveFn ? () => saveFn : null);
      setPendingNavAction(() => action);
      return;
    }
    action();
  };

  const closeActiveWindow = () => {
    runGuardedNavigation(() => {
      setWoDirty(false);
      setTopicsDirty(false);
      setReviewDirty(false);
      setRegisterReturnStack([]);
      setActiveWindow(null);
      setManageGroup(null);
      setManageSubViewOpen(false);
      lastSelfEmittedTabRef.current = 'overview';
      onTabChange?.('overview');
    }, true);
  };

  const popRegisterReturn = (targetIndex?: number) => {
    const idx =
      targetIndex !== undefined &&
      targetIndex >= 0 &&
      targetIndex < registerReturnStack.length
        ? targetIndex
        : registerReturnStack.length - 1;
    const prevSnap = registerReturnStack[idx];
    if (!prevSnap) return false;
    setRegisterReturnStack((prev) => prev.slice(0, idx));
    setManageGroup(prevSnap.manageGroup);
    setManageSubViewOpen(prevSnap.manageSubViewOpen);
    setActiveRegister(prevSnap.activeRegister);
    setTab(prevSnap.tab);
    lastSelfEmittedTabRef.current = prevSnap.tab;
    onTabChange?.(prevSnap.tab);
    return true;
  };

  const handleManageBack = () => {
    if (registerReturnStack.length > 0) {
      if (activeRegisterDirty) {
        const saveFn = getActiveRegisterSaveFn();
        setPendingNavSaveFn(saveFn ? () => saveFn : null);
        setPendingNavAction(() => () => {
          clearActiveRegisterDirty();
          popRegisterReturn();
        });
        return;
      }
      popRegisterReturn();
      return;
    }
    runGuardedNavigation(() => {
      setWoDirty(false);
      setTopicsDirty(false);
      setReviewDirty(false);
      if (manageSubViewOpen) {
        const grp = manageGroup ? MANAGE_GROUPS.find((g) => g.id === manageGroup) : null;
        if (grp && grp.ids.length > 1) {
          setManageSubViewOpen(false);
        } else {
          setManageSubViewOpen(false);
          setManageGroup(null);
        }
      } else if (manageGroup) {
        setManageGroup(null);
      } else {
        setActiveWindow(null);
      }
    }, true);
  };

  const handleWindowDismiss = () => {
    if (activeWindow === 'manage' && registerReturnStack.length > 0) {
      handleManageBack();
      return;
    }
    closeActiveWindow();
  };

  const activeGroupMeta = manageGroup
    ? MANAGE_GROUPS.find((g) => g.id === manageGroup) ?? null
    : null;
  const activeRegisterMeta = dossierRegisters.find((r) => r.id === activeRegister) ?? null;

  const activeWindowTitle = (() => {
    if (activeWindow === 'reports') {
      return `گزارش‌ها و خروجی پرونده — ${project.code}`;
    }
    if (activeWindow === 'details') {
      return `ویرایش و مشخصات پرونده — ${project.code}`;
    }
    if (activeWindow === 'manage') {
      if (manageSubViewOpen && activeRegisterMeta) {
        return `${activeRegisterMeta.label} — ${project.code}`;
      }
      if (activeGroupMeta) {
        return `${activeGroupMeta.title} — ${project.code}`;
      }
      return `مدیریت پروژه — ${project.code}`;
    }
    return project.title;
  })();

  const renderDossierSearchBar = () => (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-[#788290]" />
        <input
          type="search"
          value={dossierSearch}
          onChange={(e) => setDossierSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && dossierSearch) setDossierSearch('');
          }}
          placeholder="جست‌وجوی بلادرنگ کلمه‌به‌کلمه در کل پرونده (مراحل، موضوعات، دستورکارها، اقدامات، الحاقیه‌ها، صورت‌وضعیت‌ها، مکاتبات و پیوست‌ها)..."
          aria-label="جست‌وجوی بلادرنگ در پرونده پروژه"
          className="h-9 w-full rounded-xl border border-[#CEC8BA] bg-[#FAF8F3] pr-9 pl-9 text-xs text-[#263448] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none transition-colors"
        />
        {dossierSearch && (
          <button
            type="button"
            onClick={() => setDossierSearch('')}
            className="absolute left-2 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[#788290] hover:bg-[#E8E5DE] hover:text-[#243B5A] cursor-pointer"
            title="پاک کردن جست‌وجوی پرونده"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {activeDossierQuery && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#CAD6E6] bg-[#EEF3F9] px-3 py-2 text-[11px]">
          <span className="font-semibold text-[#1D3250] ml-1">نتایج بلادرنگ در این پرونده:</span>
          {(
            [
              { target: 'stages' as DossierRegisterId, label: 'مراحل', count: filteredStages.length },
              { target: 'actions' as DossierRegisterId, label: 'اقدامات', count: filteredActions.length },
              {
                target: 'contracts' as DossierRegisterId,
                label: 'قرارداد و الحاقیه',
                count: filteredAmendments.length + contractDocsMatchingCount,
              },
              {
                target: 'minutes' as DossierRegisterId,
                label: 'صورت‌وضعیت و فرم‌ها',
                count: filteredStatementsCount + filteredForms.length + minutesDocsMatchingCount,
              },
              {
                target: 'correspondence' as DossierRegisterId,
                label: 'مکاتبات',
                count: correspondenceMatchingCount,
              },
              {
                target: 'correspondence' as DossierRegisterId,
                label: 'پیوست‌ها',
                count: filteredAttachments.length,
                docMode: 'attachments' as const,
              },
            ]
          ).map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => handleSelectRegister(chip.target, chip.docMode)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 transition-colors cursor-pointer ${
                chip.count > 0
                  ? 'border-[#243B5A] bg-[#FFFFFF] font-semibold text-[#1D3250] hover:bg-[#E5EBF2]'
                  : 'border-[#D7DFEA] bg-[#F7F9FC] text-[#8B95A3]'
              }`}
            >
              <span>{chip.label}:</span>
              <span className="tabular-nums">{toPersianDigits(chip.count)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="animate-page-in mx-auto max-w-[1160px] px-3.5 py-5 sm:px-6 space-y-5">
      {/* Clean Project Dossier Entry Screen: Metadata + ONLY 3 Primary Action Buttons */}
      <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-6 space-y-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] sm:w-40">
            <img
              src={projectImage ? projectImage.dataUrl : getNeutralProjectImage(project.id)}
              alt={projectImage ? project.title : `تصویر پیش‌فرض گلزار — ${project.title}`}
              className="h-full w-full object-cover"
            />
            {!projectImage && (
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-[#1D3250]/75 px-1.5 py-0.5 text-[10px] text-[#FAF8F3]">
                <ImageIcon className="h-2.5 w-2.5 shrink-0" />
                <span>تصویر پیش‌فرض</span>
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B6573]">
              <span className="rounded-md border border-[#CAD6E6] bg-[#EEF3F9] px-2 py-0.5 font-semibold text-[#1D3250] tabular-nums">
                کد موضوع: {project.code}
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 font-semibold ${
                  project.status === 'دارای مشکل'
                    ? 'border-[#DFB8B8] bg-[#FBF1F1] text-[#9E3B3B]'
                    : 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
                }`}
              >
                {project.status}
              </span>
              <span
                className={`rounded-md border px-2.5 py-0.5 font-semibold ${
                  project.type === 'فرهنگی'
                    ? 'border-[#C9B3E6] bg-[#F4EEFD] text-[#6B21A8]'
                    : project.type === 'عمرانی'
                      ? 'border-[#F0C896] bg-[#FDF5EA] text-[#9A4E10]'
                      : project.type === 'بهسازی'
                        ? 'border-[#A9D6D2] bg-[#EDF9F8] text-[#115E59]'
                        : project.type === 'مرمت'
                          ? 'border-[#DFB9A8] bg-[#FBF2EE] text-[#8B3A22]'
                          : project.type === 'تأسیساتی'
                            ? 'border-[#B6CBEB] bg-[#EEF5FD] text-[#1E40AF]'
                            : project.type === 'تجهیزاتی'
                              ? 'border-[#B7D7C3] bg-[#EFFAF3] text-[#166534]'
                              : 'border-[#D5CFC2] bg-[#F5F2EC] text-[#475569]'
                }`}
              >
                {project.type}
              </span>
            </div>

            <h2 className="text-xl font-bold text-[#1D3250] leading-8">{project.title}</h2>

            <div className="grid grid-cols-1 gap-2.5 pt-1 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-2">
                <div className="text-[10.5px] text-[#788290]">محل اجرا</div>
                <div className="mt-0.5 font-medium text-[#263448]">
                  {project.location || 'ثبت‌نشده'}
                </div>
              </div>
              <div className="rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-2">
                <div className="text-[10.5px] text-[#788290]">پیمانکار</div>
                <div className="mt-0.5 font-medium text-[#263448]">
                  {project.contractor || 'ثبت‌نشده'}
                </div>
              </div>
              <div className="rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-2">
                <div className="text-[10.5px] text-[#788290]">ناظر</div>
                <div className="mt-0.5 font-medium text-[#263448]">
                  {project.supervisorName || 'ثبت‌نشده'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* خلاصه ۹ شاخص کلیدی پرونده (مبتنی بر داده واقعی؛ بدون اختلاط واحدها) */}
        {(() => {
          const loadingText = 'در حال بارگذاری...';
          if (!costLedgerLoaded) {
            const approvedBudget = budget?.approvedCredit ?? 0;
            const pendingTiles = [
              {
                label: 'اعتبار / بودجه مصوب پروژه',
                value: approvedBudget > 0 ? formatRialFaSigned(approvedBudget) : 'ثبت‌نشده',
              },
              { label: 'جمع مبلغ دستورکارهای ثبت‌شده', value: loadingText },
              { label: 'تعداد دستورکارهای فعال', value: loadingText },
              { label: 'مبلغ کل کارکرد تأییدشده فنی', value: loadingText },
              { label: 'مقدار کل کارکرد ثبت‌شده', value: loadingText },
              { label: 'جمع مبلغ صورت‌وضعیت‌های تولیدشده', value: loadingText },
              { label: 'مانده مقداری دستورکارها', value: loadingText },
              { label: 'مانده ریالی دستورکارها', value: loadingText },
              { label: 'مانده اعتبار / بودجه پروژه', value: loadingText },
            ];
            return (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {pendingTiles.map((tile) => (
                  <div
                    key={tile.label}
                    className="rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-2"
                  >
                    <div className="text-[10.5px] text-[#788290]">{tile.label}</div>
                    <div className="mt-0.5 text-xs font-semibold tabular-nums text-[#263448]">
                      {tile.value}
                    </div>
                  </div>
                ))}
              </div>
            );
          }

          const techMetrics = computeTechnicalOfficeProjectMetrics({
            project,
            budget,
            ledger: costLedger,
          });
          const activeWos = (costLedger.workOrders ?? []).filter(
            (w) => w && w.projectId === project.id && getEffectiveWorkOrderStatus(w) !== 'لغوشده'
          );
          const woUnitById = new Map(activeWos.map((w) => [w.id, (w.unit || 'عدد').trim() || 'عدد']));
          const approvedReps = (costLedger.executionReports ?? []).filter(
            (r) => r && r.projectId === project.id && r.status === 'تأیید فنی'
          );
          const activeRecordedReps = (costLedger.executionReports ?? []).filter(
            (r) =>
              r &&
              r.projectId === project.id &&
              r.status !== 'برگشت برای اصلاح' &&
              r.status !== 'ردشده'
          );

          const recordedQtyByUnit = new Map<string, number>();
          for (const rep of activeRecordedReps) {
            const unit = (rep.unit || woUnitById.get(rep.workOrderId) || 'عدد').trim() || 'عدد';
            const qty = Number(rep.quantity);
            if (Number.isFinite(qty) && qty !== 0) {
              recordedQtyByUnit.set(unit, (recordedQtyByUnit.get(unit) ?? 0) + qty);
            }
          }
          const recordedQtyLabel =
            recordedQtyByUnit.size === 0
              ? 'ثبت‌نشده'
              : Array.from(recordedQtyByUnit.entries())
                  .map(([unit, qty]) => `${formatNumberFaSigned(qty, 2)} ${unit}`)
                  .join(' · ');

          const approvedQtyByWo = new Map<string, number>();
          for (const rep of approvedReps) {
            const qty = Number(rep.quantity);
            if (Number.isFinite(qty)) {
              approvedQtyByWo.set(rep.workOrderId, (approvedQtyByWo.get(rep.workOrderId) ?? 0) + qty);
            }
          }
          const remainingQtyByUnit = new Map<string, number>();
          for (const wo of activeWos) {
            const woQty = Number(wo.quantity);
            if (!Number.isFinite(woQty) || woQty === 0) continue;
            const unit = (wo.unit || 'عدد').trim() || 'عدد';
            const rem = woQty - (approvedQtyByWo.get(wo.id) ?? 0);
            remainingQtyByUnit.set(unit, (remainingQtyByUnit.get(unit) ?? 0) + rem);
          }
          const remainingQtyLabel =
            remainingQtyByUnit.size === 0
              ? 'ثبت‌نشده'
              : Array.from(remainingQtyByUnit.entries())
                  .map(([unit, qty]) => `${formatNumberFaSigned(qty, 2)} ${unit}`)
                  .join(' · ');

          const generatedStatementsTotalRial =
            techMetrics.draftOrReviewStatementsAmountRial +
            techMetrics.supervisorApprovedStatementsAmountRial +
            techMetrics.issuedOrSentStatementsAmountRial;
          const remainingWorkOrdersRial =
            techMetrics.workOrderCommitmentRial - techMetrics.actualApprovedWorkRial;

          const kpiTiles: Array<{ label: string; value: string; tone?: 'neutral' | 'good' | 'warn' }> = [
            {
              label: 'اعتبار / بودجه مصوب پروژه',
              value:
                techMetrics.approvedBudgetRial > 0
                  ? formatRialFaSigned(techMetrics.approvedBudgetRial)
                  : 'ثبت‌نشده',
            },
            {
              label: 'جمع مبلغ دستورکارهای ثبت‌شده',
              value:
                activeWos.length > 0
                  ? formatRialFaSigned(techMetrics.workOrderCommitmentRial)
                  : 'ثبت‌نشده',
            },
            {
              label: 'تعداد دستورکارهای فعال',
              value:
                activeWos.length > 0 ? `${toPersianDigits(activeWos.length)} دستورکار` : 'ثبت‌نشده',
            },
            {
              label: 'مبلغ کل کارکرد تأییدشده فنی',
              value:
                approvedReps.length > 0
                  ? formatRialFaSigned(techMetrics.actualApprovedWorkRial)
                  : 'ثبت‌نشده',
              tone: approvedReps.length > 0 ? 'good' : 'neutral',
            },
            {
              label: 'مقدار کل کارکرد ثبت‌شده',
              value: recordedQtyLabel,
            },
            {
              label: 'جمع مبلغ صورت‌وضعیت‌های تولیدشده',
              value:
                techMetrics.activeGeneratedStatementsCount > 0
                  ? `${formatRialFaSigned(generatedStatementsTotalRial)} (${toPersianDigits(techMetrics.activeGeneratedStatementsCount)} فقره)`
                  : 'ثبت‌نشده',
            },
            {
              label: 'مانده مقداری دستورکارها',
              value: remainingQtyLabel,
            },
            {
              label: 'مانده ریالی دستورکارها',
              value: activeWos.length > 0 ? formatRialFaSigned(remainingWorkOrdersRial) : 'ثبت‌نشده',
              tone: activeWos.length > 0 && remainingWorkOrdersRial < 0 ? 'warn' : 'neutral',
            },
            {
              label: 'مانده اعتبار / بودجه پروژه',
              value:
                techMetrics.approvedBudgetRial > 0
                  ? formatRialFaSigned(techMetrics.remainingBudgetRial)
                  : 'ثبت‌نشده',
              tone:
                techMetrics.approvedBudgetRial > 0 && techMetrics.remainingBudgetRial < 0
                  ? 'warn'
                  : 'neutral',
            },
          ];

          return (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {kpiTiles.map((tile) => (
                <div
                  key={tile.label}
                  className={`rounded-lg border px-3 py-2 ${
                    tile.tone === 'good'
                      ? 'border-[#B6D1C2] bg-[#F4FAF6]'
                      : tile.tone === 'warn'
                        ? 'border-[#DFB8B8] bg-[#FBF1F1]'
                        : 'border-[#ECE7DC] bg-[#FAF8F3]'
                  }`}
                >
                  <div className="text-[10.5px] text-[#788290]">{tile.label}</div>
                  <div
                    className={`mt-0.5 text-xs font-semibold tabular-nums ${
                      tile.tone === 'good'
                        ? 'text-[#1E4D38]'
                        : tile.tone === 'warn'
                          ? 'text-[#9E3B3B]'
                          : 'text-[#263448]'
                    }`}
                  >
                    {tile.value}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        {costStorageStatus.mode !== 'indexeddb' && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] px-3.5 py-2.5 text-xs text-[#8A2E2E]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <span className="font-bold">
                {costStorageStatus.mode === 'localstorage-fallback'
                  ? 'هشدار: حالت ذخیره پشتیبان مرورگر (localStorage) — '
                  : 'هشدار: خطای پایگاه داده کنترل پروژه — '}
              </span>
              <span>
                {costStorageStatus.mode === 'localstorage-fallback'
                  ? 'پایگاه داده IndexedDB در دسترس نیست؛ ایمنی هم‌زمانی بین تب‌های مرورگر تضمین نمی‌شود.'
                  : costStorageStatus.lastError || 'خطا در برقراری ارتباط با IndexedDB.'}
              </span>
            </div>
          </div>
        )}

        {staleCostLedgerWarning && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] px-3.5 py-2.5 text-xs text-[#785616]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                داده‌های کنترل پروژه در پنجره یا بخش دیگری به‌روزرسانی شده‌اند. برای جلوگیری از تداخل، بازخوانی کنید.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCostReloadTick((n) => n + 1)}
              className="rounded-lg border border-[#C9A96E] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#785616] hover:bg-[#FAF0D7] cursor-pointer"
            >
              بارگذاری مجدد
            </button>
          </div>
        )}

        {exportFeedback && (
          <div
            role={exportFeedback.kind === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              exportFeedback.kind === 'error'
                ? 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
                : 'border-[#C6D5C4] bg-[#E7ECE6] text-[#263448]'
            }`}
          >
            {exportFeedback.message}
          </div>
        )}

        {/* Streamlined Two-Section Project Dossier: پرونده مالی + مکاتبات و اسناد (Reports shared, Legacy preserved) */}
        {!costLedgerLoaded ? (
          <div className="border-t border-[#E8E5DE] py-10 text-center text-xs text-[#64707D]">
            در حال بارگذاری پرونده مالی و اسناد پروژه...
          </div>
        ) : (
          <ProjectDossierShell
            project={project}
            budget={budget}
            store={store}
            ledger={costLedger}
            projectDocs={projectDocs}
            projectAttachments={projectAttachments}
            legacyStatements={projectStatements}
            payments={payments}
            events={projectEvents}
            letterhead={store.settings.letterhead}
            statementDefaults={store.settings.statementDefaults}
            autoOpenStatementKey={autoOpenStatementKey}
            searchQuery={activeDossierQuery}
            onSaveLedger={handleSaveCostLedger}
            onUploadExpenseAttachment={async (file) =>
              store.addAttachment(file, {
                projectId: project.id,
                documentType: 'سند هزینه / فاکتور',
                documentDate: todayIsoDate(),
              })
            }
            onPreviewAttachment={(att, siblings) => openAttachmentPreview(att, siblings ?? projectAttachments)}
            onOpenReports={() => setActiveWindow('reports')}
            onOpenProjectDetails={() => setActiveWindow('details')}
            onOpenLegacyArchive={(target) => {
              setActiveWindow('manage');
              setManageGroup(getGroupForRegister(target));
              setManageSubViewOpen(true);
              handleSelectRegister(target);
            }}
          />
        )}
      </div>

      {/* SINGLE ACTIVE HIERARCHICAL PROJECT WINDOW (Reuses FloatingWindow + modalStack.ts) */}
      {activeWindow !== null && (
        <FloatingWindow
          title={activeWindowTitle}
          onClose={handleWindowDismiss}
          width={activeWindow === 'details' ? 920 : 1240}
          maxHeightClass="max-h-[84vh]"
        >
          {/* Persistent Breadcrumb + Back / Close Controls */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD2] pb-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#64707D]">
              <button
                type="button"
                onClick={closeActiveWindow}
                className="font-medium text-[#243B5A] hover:underline cursor-pointer"
              >
                پرونده پروژه
              </button>
              <span aria-hidden="true">←</span>
              {activeWindow === 'reports' && (
                <span className="font-bold text-[#1D3250]">گزارش‌ها و خروجی پرونده</span>
              )}
              {activeWindow === 'details' && (
                <span className="font-bold text-[#1D3250]">ویرایش و مشخصات پرونده</span>
              )}
              {activeWindow === 'manage' && (
                <>
                  {manageGroup ? (
                    <button
                      type="button"
                      onClick={() =>
                        runGuardedNavigation(() => {
                          setWoDirty(false);
                          setTopicsDirty(false);
                          setReviewDirty(false);
                          setRegisterReturnStack([]);
                          setManageSubViewOpen(false);
                          setManageGroup(null);
                        })
                      }
                      className="font-medium text-[#243B5A] hover:underline cursor-pointer"
                    >
                      مدیریت پروژه
                    </button>
                  ) : (
                    <span className="font-bold text-[#1D3250]">مدیریت پروژه</span>
                  )}
                  {registerReturnStack.length > 0 && activeRegisterMeta ? (
                    <>
                      {registerReturnStack.map((snap, idx) => {
                        const meta = dossierRegisters.find((r) => r.id === snap.activeRegister);
                        return (
                          <React.Fragment key={`${snap.activeRegister}-${idx}`}>
                            <span aria-hidden="true">←</span>
                            <button
                              type="button"
                              onClick={() => {
                                if (activeRegisterDirty) {
                                  const saveFn = getActiveRegisterSaveFn();
                                  setPendingNavSaveFn(saveFn ? () => saveFn : null);
                                  setPendingNavAction(() => () => {
                                    clearActiveRegisterDirty();
                                    popRegisterReturn(idx);
                                  });
                                  return;
                                }
                                popRegisterReturn(idx);
                              }}
                              className="font-medium text-[#243B5A] hover:underline cursor-pointer"
                            >
                              {meta?.label || snap.activeRegister}
                            </button>
                          </React.Fragment>
                        );
                      })}
                      <span aria-hidden="true">←</span>
                      <span className="font-bold text-[#1D3250]">{activeRegisterMeta.label}</span>
                    </>
                  ) : (
                    <>
                      {activeGroupMeta && (
                        <>
                          <span aria-hidden="true">←</span>
                          {manageSubViewOpen && activeGroupMeta.ids.length > 1 ? (
                            <button
                              type="button"
                              onClick={() =>
                                runGuardedNavigation(() => {
                                  setWoDirty(false);
                                  setTopicsDirty(false);
                                  setReviewDirty(false);
                                  setManageSubViewOpen(false);
                                })
                              }
                              className="font-medium text-[#243B5A] hover:underline cursor-pointer"
                            >
                              {activeGroupMeta.title}
                            </button>
                          ) : (
                            <span className="font-bold text-[#1D3250]">{activeGroupMeta.title}</span>
                          )}
                        </>
                      )}
                      {manageSubViewOpen && activeGroupMeta && activeGroupMeta.ids.length > 1 && activeRegisterMeta && (
                        <>
                          <span aria-hidden="true">←</span>
                          <span className="font-bold text-[#1D3250]">{activeRegisterMeta.label}</span>
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeWindow === 'manage' && (manageGroup || manageSubViewOpen) && (
                <button
                  type="button"
                  onClick={handleManageBack}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-1.5 text-xs font-medium text-[#1D3250] hover:bg-[#EFECE4] cursor-pointer"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>بازگشت</span>
                </button>
              )}
              <button
                type="button"
                onClick={closeActiveWindow}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs font-medium text-[#526071] hover:bg-[#F5F2EB] hover:text-[#1D3250] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>بستن</span>
              </button>
            </div>
          </div>

          {/* WINDOW 2: REPORTS (ONLY 3 MAIN REPORTS) */}
          {activeWindow === 'reports' && (
            !costLedgerLoaded ? (
              <div className="py-12 text-center text-xs text-[#64707D]">
                در حال بارگذاری اطلاعات پرونده برای تهیه گزارش‌ها...
              </div>
            ) : (
              <ProjectReportsCenter
                project={project}
                allProjects={store.projects}
                ledger={costLedger}
                budget={budget}
                financialLedger={ledger}
                projectStatements={projectStatements}
                projectForms={projectForms}
                projectPayments={payments}
                projectEvents={projectEvents}
                projectActions={projectActions}
                projectDocs={projectDocs}
                projectAttachments={projectAttachments}
                relations={relations}
                letterhead={store.settings.letterhead}
                statementDefaults={store.settings.statementDefaults}
                primaryOnly
                onSaveLedger={handleSaveCostLedger}
              />
            )
          )}

          {/* WINDOW 3: BASE PROFILE & EDIT ONLY (NO financial ledger dump or duplicated management links) */}
          {activeWindow === 'details' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E5DE] pb-4">
                <h3 className="text-base font-bold text-[#1D3250]">مشخصات پایه پرونده</h3>
                <button
                  type="button"
                  onClick={() => setEditingProject(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>ویرایش کامل مشخصات پرونده</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { label: 'کد موضوع', val: project.code || '—' },
                  { label: 'نوع پروژه', val: project.type || '—' },
                  { label: 'وضعیت', val: project.status || '—' },
                  { label: 'حوزه / معاونت متولی', val: project.responsibleDepartment || '—' },
                  { label: 'کارفرما / واحدهای مرتبط', val: `${project.client || '—'}${project.relatedUnits ? ` (${project.relatedUnits})` : ''}` },
                  { label: 'محل اجرا', val: project.location || '—' },
                  { label: 'پیمانکار / نماینده پیمانکار', val: `${project.contractor || '—'}${project.contractorRepName ? ` · نماینده: ${project.contractorRepName}` : ''}` },
                  { label: 'ناظر / مشاور پروژه', val: `${project.supervisorName || '—'} / ${project.consultantName || '—'}` },
                  { label: 'مسئول پیگیری و تماس', val: `${project.followUpOwner || '—'}${project.contactPhone ? ` (${project.contactPhone})` : ''}` },
                  { label: 'محدوده و شرح خدمات', val: project.serviceScope || '—' },
                  { label: 'شماره و تاریخ قرارداد', val: `${project.contractNumber || '—'} · ${formatJalaliDate(project.contractDate)}` },
                  { label: 'مدت و ابلاغ قرارداد', val: `${project.contractDuration || '—'} · ابلاغ ${formatJalaliDate(project.notificationDate)}` },
                  { label: 'برنامه زمانی پروژه', val: `${formatJalaliDate(project.plannedStartDate)} تا ${formatJalaliDate(project.plannedEndDate)}` },
                  { label: 'کد بودجه، سال مالی و منبع اعتبار', val: [budget?.budgetCode || project.budgetCode, budget?.fiscalYear || project.fiscalYear, budget?.fundingSource || project.fundingSource].filter(Boolean).join(' · ') || '—' },
                  { label: 'دستور مدیرعامل', val: `${project.ceoOrderNumber || '—'} (${formatJalaliDate(project.ceoOrderDate)})` },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                    <div className="text-[11px] text-[#788290]">{item.label}</div>
                    <div className="mt-1 text-xs font-medium text-[#263448] tabular-nums">
                      {item.val}
                    </div>
                  </div>
                ))}
              </div>

              {project.description && (
                <div className="rounded-xl border border-[#E8E5DE] bg-[#FAF8F3] p-4">
                  <h4 className="text-xs font-bold text-[#1D3250]">توضیحات و سوابق پایه</h4>
                  <p className="mt-1.5 text-xs leading-6 text-[#5B6573] whitespace-pre-wrap">
                    {project.description}
                  </p>
                </div>
              )}

              <CollapsibleSection
                title="تصویر شاخص و گالری تصاویر پروژه"
                subtitle="مدیریت تصویر اصلی پروژه و افزودن تصاویر مستندسازی اجرا"
                summary={`${projectImage ? 'تصویر اختصاصی ثبت‌شده' : 'تصویر پیش‌فرض'} · ${toPersianDigits(projectGalleryImages.length)} عکس گالری`}
                icon={<ImageIcon className="h-4 w-4" />}
                defaultOpen={false}
              >
                <div className="space-y-5">
                  <ProjectImageUploader
                    projectTitle={project.title}
                    currentImage={projectImage}
                    libraryImages={store.golzarImages}
                    onSaveImage={async (processed) => {
                      await store.saveProjectImage(project.id, project.title, {
                        fileName: processed.fileName,
                        mimeType: processed.mimeType,
                        sizeBytes: processed.sizeBytes,
                        dataUrl: processed.dataUrl,
                      });
                    }}
                    onDeleteImage={async () => {
                      await store.deleteProjectImage(project.id, project.title);
                    }}
                  />

                  <ProjectPhotoGallerySection
                    projectTitle={project.title}
                    photos={projectGalleryImages}
                    libraryImages={store.golzarImages}
                    onAddPhoto={async (photo) =>
                      store.saveProjectGalleryImage(project.id, project.title, photo)
                    }
                    onUpdateCaption={async (photo, caption) =>
                      store.updateProjectGalleryImage(photo, { caption })
                    }
                    onDeletePhoto={async (photo) => {
                      await store.deleteProjectGalleryImage(photo, project.title);
                    }}
                  />
                </div>
              </CollapsibleSection>
            </div>
          )}

          {/* WINDOW 1: PROJECT MANAGEMENT — 5 GROUPS MENU → SUB-REGISTER PICKER → ACTIVE REGISTER */}
          {activeWindow === 'manage' && !manageGroup && (
            <div className="space-y-5">
              {renderDossierSearchBar()}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {MANAGE_GROUPS.map((group) => {
                  const regById = new Map(dossierRegisters.map((r) => [r.id, r]));
                  const totalItems = group.ids.reduce((sum, id) => {
                    const c = regById.get(id)?.count;
                    return sum + (typeof c === 'number' ? c : 0);
                  }, 0);
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => {
                        setManageGroup(group.id);
                        if (group.ids.length === 1) {
                          handleSelectRegister(group.ids[0]);
                        } else {
                          setManageSubViewOpen(false);
                        }
                      }}
                      className="flex flex-col items-start justify-between gap-3 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 text-right transition-colors hover:border-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                    >
                      <div className="w-full space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#1D3250]">{group.title}</span>
                          {totalItems > 0 && (
                            <span className="rounded bg-white border border-[#D7D2C6] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#526071]">
                              {toPersianDigits(totalItems)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-5 text-[#64707D]">{group.subtitle}</p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#243B5A]">
                        <span>ورود به بخش</span>
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeWindow === 'manage' && manageGroup && !manageSubViewOpen && activeGroupMeta && (
            <div className="space-y-4">
              {renderDossierSearchBar()}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {activeGroupMeta.ids.map((id) => {
                  const reg = dossierRegisters.find((r) => r.id === id);
                  if (!reg) return null;
                  return (
                    <button
                      key={reg.id}
                      type="button"
                      onClick={() => handleSelectRegister(reg.id)}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 text-right transition-colors hover:border-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#CAD6E6] bg-white text-[#243B5A]">
                          {reg.icon}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[#1D3250]">{reg.label}</div>
                          {typeof reg.count === 'number' && (
                            <div className="mt-0.5 text-[11px] tabular-nums text-[#64707D]">
                              تعداد ثبت‌شده: {toPersianDigits(reg.count)}
                            </div>
                          )}
                        </div>
                      </div>
                      <ChevronLeft className="h-4 w-4 shrink-0 text-[#243B5A]" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeWindow === 'manage' && manageGroup && manageSubViewOpen && (
            <div className="space-y-4">
              {!costLedgerLoaded &&
                (activeRegister === 'dashboard' ||
                  activeRegister === 'topics' ||
                  activeRegister === 'work-orders' ||
                  activeRegister === 'expenses' ||
                  activeRegister === 'review-ledger') && (
                  <div className="py-10 text-center text-xs text-[#64707D]">
                    در حال بارگذاری اطلاعات کنترل پروژه...
                  </div>
                )}

            {costLedgerLoaded && activeRegister === 'dashboard' && (
              <ProjectOverviewDashboard
                project={project}
                ledger={costLedger}
                budget={budget}
                projectStatements={projectStatements}
                projectPayments={payments}
                projectEvents={projectEvents}
                projectActions={projectActions}
                projectDocs={projectDocs}
                relations={relations}
                onJumpRegister={(reg) => handleSelectRegister(reg)}
                onJumpExports={() => setActiveWindow('reports')}
              />
            )}

            {costLedgerLoaded && activeRegister === 'topics' && (
              <TopicsRegister
                project={project}
                ledger={costLedger}
                projectDocs={projectDocs}
                projectAttachments={projectAttachments}
                projectStatements={projectStatements}
                projectPayments={payments}
                letterhead={store.settings.letterhead}
                globalSearchQuery={activeDossierQuery}
                initialSelectedTopicId={jumpTopicId}
                onClearInitialTopicId={() => setJumpTopicId(null)}
                onSaveLedger={handleSaveCostLedger}
                onOpenWorkOrderDetail={(woId) => {
                  setJumpWoId(woId);
                  handleSelectRegister('work-orders');
                }}
                onCreateWorkOrderForTopic={(topicId) => {
                  setJumpCreateWoTopicId(topicId);
                  handleSelectRegister('work-orders');
                }}
                onPreviewAttachment={(att) => openAttachmentPreview(att, projectAttachments)}
                onDirtyChange={setTopicsDirty}
                saveHandlerRef={topicsSaveHandlerRef}
              />
            )}

            {costLedgerLoaded &&
              (activeRegister === 'work-orders' ||
                registerReturnStack.some((s) => s.preserveWorkOrders)) && (
                <div className={activeRegister === 'work-orders' ? '' : 'hidden'}>
                  <WorkOrdersRegister
                    project={project}
                    ledger={costLedger}
                    projectDocs={projectDocs}
                    projectAttachments={projectAttachments}
                    projectStatements={projectStatements}
                    projectPayments={payments}
                    letterhead={store.settings.letterhead}
                    globalSearchQuery={activeDossierQuery}
                    initialSelectedWorkOrderId={jumpWoId}
                    initialCreateForTopicId={jumpCreateWoTopicId}
                    onClearInitialTarget={() => {
                      setJumpWoId(null);
                      setJumpCreateWoTopicId(null);
                    }}
                    onSaveLedger={handleSaveCostLedger}
                    onOpenTopicsRegister={() =>
                      handleSelectRegister('topics', undefined, { pushReturnFromWorkOrders: true })
                    }
                    onOpenTopicDetail={(topicId) => {
                      setJumpTopicId(topicId);
                      handleSelectRegister('topics', undefined, { pushReturnFromWorkOrders: true });
                    }}
                    onOpenReviewDossier={(dossierId) => {
                      setJumpReviewDossierId(dossierId);
                      setJumpCreateReviewWoId(null);
                      handleSelectRegister('review-ledger', undefined, {
                        pushReturnFromWorkOrders: true,
                      });
                    }}
                    onCreateReviewDossierForWorkOrder={(woId) => {
                      setJumpCreateReviewWoId(woId);
                      setJumpReviewDossierId(null);
                      handleSelectRegister('review-ledger', undefined, {
                        pushReturnFromWorkOrders: true,
                      });
                    }}
                    onOpenStatementsRegister={() =>
                      handleSelectRegister('minutes', undefined, { pushReturnFromWorkOrders: true })
                    }
                    onUploadAttachment={async (file) =>
                      store.addAttachment(file, {
                        projectId: project.id,
                        documentType: 'مستند کارکرد دستورکار',
                        documentDate: todayIsoDate(),
                      })
                    }
                    onPreviewAttachment={(att) => openAttachmentPreview(att, projectAttachments)}
                    onDirtyChange={setWoDirty}
                    saveHandlerRef={woSaveHandlerRef}
                  />
                </div>
              )}

            {costLedgerLoaded && activeRegister === 'expenses' && (
              <ProjectExpensesRegister
                project={project}
                budget={budget}
                ledger={costLedger}
                projectAttachments={projectAttachments}
                globalSearchQuery={activeDossierQuery}
                readOnlyArchive
                onSaveLedger={handleSaveCostLedger}
                onUploadAttachment={async (file) =>
                  store.addAttachment(file, {
                    projectId: project.id,
                    documentType: 'سند هزینه / فاکتور',
                    documentDate: todayIsoDate(),
                  })
                }
                onPreviewAttachment={(att, siblings) => openAttachmentPreview(att, siblings ?? projectAttachments)}
                onOpenWorkOrderDetail={(woId) => {
                  setJumpWoId(woId);
                  handleSelectRegister('work-orders', undefined, {
                    pushReturnFromWorkOrders: true,
                  });
                }}
                onOpenTopicDetail={(topicId) => {
                  setJumpTopicId(topicId);
                  handleSelectRegister('topics', undefined, {
                    pushReturnFromWorkOrders: true,
                  });
                }}
                onDirtyChange={setExpensesDirty}
                saveHandlerRef={expensesSaveHandlerRef}
              />
            )}

            {costLedgerLoaded && activeRegister === 'review-ledger' && (
              <WorkOrderReviewDossierRegister
                project={project}
                ledger={costLedger}
                projectDocs={projectDocs}
                projectAttachments={projectAttachments}
                projectStatements={projectStatements}
                projectPayments={payments}
                globalSearchQuery={activeDossierQuery}
                initialOpenDossierId={jumpReviewDossierId}
                initialCreateForWorkOrderId={jumpCreateReviewWoId}
                initialSubTab={jumpReviewSubTab}
                initialSectionKey={jumpReviewSectionKey}
                initialSectionNonce={jumpReviewSectionNonce}
                onClearInitialTarget={() => {
                  setJumpReviewDossierId(null);
                  setJumpCreateReviewWoId(null);
                  setJumpReviewSubTab(undefined);
                  setJumpReviewSectionKey(undefined);
                  setJumpReviewSectionNonce(0);
                }}
                onSaveLedger={handleSaveCostLedger}
                onOpenWorkOrderDetail={(woId) => {
                  setJumpWoId(woId);
                  handleSelectRegister('work-orders', undefined, {
                    pushReturnFromWorkOrders: true,
                  });
                }}
                onDirtyChange={setReviewDirty}
                saveHandlerRef={reviewSaveHandlerRef}
              />
            )}

            {activeRegister === 'relations' && (
              <ProjectRelationsPanel
                project={project}
                allProjects={store.projects}
                projectDocs={projectDocs}
                relations={relations}
                onSaveRelation={handleSaveRelation}
                onDeleteRelation={handleDeleteRelation}
                onOpenProject={(pid) => onNavigate('project-detail', { projectId: pid })}
              />
            )}

        {/* Sub-Switcher for Correspondence & Attachments Group */}
        {(tab === 'correspondence' || tab === 'attachments') && (
          <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-[#ECE7DC] pb-3">
            <button
              type="button"
              onClick={() => handleSelectTab('correspondence')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                tab === 'correspondence'
                  ? 'border border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                  : 'border border-[#E2DDD0] bg-[#FAF8F3] text-[#5B6573] hover:bg-[#EFECE4]'
              }`}
            >
              نامه‌ها و مکاتبات ({toPersianDigits(correspondenceDocsCount)})
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab('attachments')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                tab === 'attachments'
                  ? 'border border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                  : 'border border-[#E2DDD0] bg-[#FAF8F3] text-[#5B6573] hover:bg-[#EFECE4]'
              }`}
            >
              آرشیو فایل‌ها و پیوست‌ها ({toPersianDigits(projectAttachments.length)})
            </button>
          </div>
        )}

        {/* Fixed Project Execution Stages Table with Schedule Fields & History */}
        {tab === 'stages' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#E2DDD2] bg-[#F2EEE6] p-3.5 space-y-3">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#243B5A]">
                    جدول مراحل اجرایی و زمان‌بندی پروژه ({project.type})
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={stageSelectKey}
                    onChange={(e) => setStageSelectKey(e.target.value)}
                    className="max-w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                    aria-label="انتخاب مستقیم مرحله اجرایی"
                  >
                    <option value="همه">همه مراحل ({toPersianDigits(project.stages.length)})</option>
                    {project.stages.map((st, idx) => (
                      <option key={st.id} value={st.id}>
                        {toPersianDigits(idx + 1)}. {st.title}
                      </option>
                    ))}
                  </select>

                  <select
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value as StageFilterMode)}
                    className="rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                    aria-label="فیلتر وضعیت مراحل"
                  >
                    <option value="همه">فیلتر: همه وضعیت‌ها</option>
                    <option value="فعال">فقط مراحل فعال</option>
                    <option value="انجام‌شده">انجام‌شده</option>
                    <option value="در حال انجام">در حال انجام</option>
                    <option value="انجام‌نشده">انجام‌نشده</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setShowScheduleHistory((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5" />
                    <span>
                      تاریخچه تغییرات ({toPersianDigits(project.scheduleHistory?.length ?? 0)})
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DDD2] pt-2.5">
                <input
                  type="text"
                  value={newStageTitle}
                  onChange={(e) => setNewStageTitle(e.target.value)}
                  placeholder="افزودن مرحله اختصاصی جدید به این پروژه..."
                  className="flex-1 min-w-[200px] rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addCustomStage}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 py-1.5 text-xs text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>افزودن مرحله</span>
                </button>
              </div>
            </div>

            {/* Top Synchronized Horizontal Scrollbar */}
            <div
              ref={topStageScrollRef}
              onScroll={() => handleStageScrollSync('top')}
              className="w-full overflow-x-auto rounded-t-lg border border-b-0 border-[#E2DDD2] bg-[#FAF8F3]"
              aria-label="نوار پیمایش افقی بالای جدول مراحل"
            >
              <div style={{ width: `${stageTableScrollWidth}px`, height: '14px' }} />
            </div>

            <div
              ref={tableStageScrollRef}
              onScroll={() => handleStageScrollSync('table')}
              className="w-full overflow-x-auto rounded-b-lg border border-[#E2DDD2]"
            >
              <table className="w-full min-w-[1280px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E2DDD2] bg-[#FAF8F3] text-[#5B6573]">
                    <th className="sticky right-0 z-10 w-[290px] min-w-[260px] border-l border-[#E2DDD2] bg-[#FAF8F3] px-3 py-3 font-semibold text-[#243B5A]">
                      ترتیب و مرحله اجرایی
                    </th>
                    <th className="w-[56px] px-2 py-3 text-center font-medium">فعال</th>
                    <th className="w-[130px] px-2 py-3 font-medium">وضعیت اجرا</th>
                    <th className="w-[140px] px-2 py-3 font-medium">شروع</th>
                    <th className="w-[140px] px-2 py-3 font-medium">پایان برنامه‌ای</th>
                    <th className="w-[140px] px-2 py-3 font-medium">اتمام واقعی</th>
                    <th className="w-[135px] px-2 py-3 font-medium">مسئول</th>
                    <th className="w-[75px] px-2 py-3 font-medium">پیشرفت٪</th>
                    <th className="w-[75px] px-2 py-3 font-medium">تاخیر(روز)</th>
                    <th className="min-w-[160px] px-2 py-3 font-medium">علت تاخیر</th>
                    <th className="min-w-[160px] px-2 py-3 font-medium">اقدام جبرانی / یادداشت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E5DE]">
                  {filteredStages.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="p-6 text-center text-[#788290]">
                        مرحله‌ای با فیلتر انتخاب‌شده یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    filteredStages.map((st) => {
                      const originalIndex = project.stages.findIndex((x) => x.id === st.id);
                      const isFirst = originalIndex <= 0;
                      const isLast = originalIndex >= project.stages.length - 1;
                      const isDragOver = dragOverStageId === st.id && draggingStageId !== st.id;
                      return (
                        <tr
                          key={st.id}
                          draggable
                          onDragStart={(e) => {
                            const tag = (e.target as HTMLElement)?.tagName;
                            if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') {
                              e.preventDefault();
                              return;
                            }
                            setDraggingStageId(st.id);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', st.id);
                          }}
                          onDragOver={(e) => {
                            if (!draggingStageId) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverStageId !== st.id) setDragOverStageId(st.id);
                          }}
                          onDragLeave={() => {
                            if (dragOverStageId === st.id) setDragOverStageId(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const sourceId = e.dataTransfer.getData('text/plain') || draggingStageId;
                            setDraggingStageId(null);
                            setDragOverStageId(null);
                            if (sourceId && sourceId !== st.id) {
                              void handleReorderStageByIds(sourceId, st.id);
                            }
                          }}
                          onDragEnd={() => {
                            setDraggingStageId(null);
                            setDragOverStageId(null);
                          }}
                          className={`${
                            st.enabled ? 'bg-[#FFFFFF] hover:bg-[#FAF8F3]' : 'bg-[#FAF8F3] opacity-65'
                          } ${isDragOver ? 'ring-2 ring-inset ring-[#243B5A] bg-[#EEF3F9]' : ''}`}
                        >
                          <td className="sticky right-0 z-10 border-l border-[#E2DDD2] bg-inherit px-2.5 py-2.5 font-medium text-[#263448]">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1 min-w-0">
                                <span
                                  className="cursor-grab text-[#94A3B8] hover:text-[#243B5A]"
                                  title="برای تغییر ترتیب بکشید و رها کنید"
                                >
                                  <GripVertical className="h-3.5 w-3.5 shrink-0" />
                                </span>
                                <span className="truncate">
                                  {toPersianDigits(originalIndex + 1)}. {st.title}
                                </span>
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                {st.enabled && st.status === 'انجام‌شده' && (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-[#4F7765] ml-0.5" />
                                )}
                                <button
                                  type="button"
                                  disabled={isFirst}
                                  onClick={() => void handleMoveStage(st.id, 'up')}
                                  title="انتقال به بالا"
                                  aria-label={`انتقال مرحله ${st.title} به بالا`}
                                  className="rounded border border-[#D7D2C6] bg-white p-0.5 text-[#243B5A] hover:bg-[#EEF3F9] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isLast}
                                  onClick={() => void handleMoveStage(st.id, 'down')}
                                  title="انتقال به پایین"
                                  aria-label={`انتقال مرحله ${st.title} به پایین`}
                                  className="rounded border border-[#D7D2C6] bg-white p-0.5 text-[#243B5A] hover:bg-[#EEF3F9] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </td>
                          <td className="px-2 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={st.enabled}
                              onChange={(e) => updateStage(st.id, { enabled: e.target.checked })}
                              className="h-4 w-4 accent-[#243B5A] cursor-pointer"
                              aria-label={`فعال بودن مرحله ${st.title}`}
                            />
                          </td>
                          <td className="px-2 py-3">
                            <select
                              disabled={!st.enabled}
                              value={st.status}
                              onChange={(e) => {
                                const nextStatus = e.target.value as ProjectStage['status'];
                                updateStage(st.id, {
                                  status: nextStatus,
                                  progressPercent:
                                    nextStatus === 'انجام‌شده'
                                      ? 100
                                      : st.progressPercent,
                                  completedDate:
                                    nextStatus === 'انجام‌شده'
                                      ? st.completedDate || todayIsoDate()
                                      : st.completedDate,
                                });
                              }}
                              className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2 py-1.5 text-xs text-[#263448] disabled:opacity-50"
                            >
                              <option value="انجام‌نشده">انجام‌نشده</option>
                              <option value="در حال انجام">در حال انجام</option>
                              <option value="انجام‌شده">انجام‌شده</option>
                            </select>
                          </td>
                          <td className="px-2 py-3">
                            <JalaliDateInput
                              disabled={!st.enabled}
                              value={st.startDate ?? ''}
                              onChange={(val) => updateStage(st.id, { startDate: val })}
                              compact
                              placeholder="شروع"
                              ariaLabel={`تاریخ شروع ${st.title}`}
                            />
                          </td>
                          <td className="px-2 py-3">
                            <JalaliDateInput
                              disabled={!st.enabled}
                              value={st.plannedEndDate ?? ''}
                              onChange={(val) => updateStage(st.id, { plannedEndDate: val })}
                              compact
                              placeholder="برنامه‌ای"
                              ariaLabel={`تاریخ پایان برنامه‌ای ${st.title}`}
                            />
                          </td>
                          <td className="px-2 py-3">
                            <JalaliDateInput
                              disabled={!st.enabled}
                              value={st.completedDate ?? ''}
                              onChange={(val) => updateStage(st.id, { completedDate: val })}
                              compact
                              placeholder="انجام واقعی"
                              ariaLabel={`تاریخ انجام مرحله ${st.title}`}
                            />
                          </td>
                          <td className="px-2 py-3">
                            <input
                              type="text"
                              disabled={!st.enabled}
                              value={st.responsibleName ?? ''}
                              onChange={(e) => updateStage(st.id, { responsibleName: e.target.value })}
                              placeholder="نام مسئول..."
                              className="w-full rounded border border-[#E2DDD2] bg-[#FAF8F3] px-2 py-1.5 text-xs disabled:opacity-50"
                            />
                          </td>
                          <td className="px-2 py-3">
                            <CleanNumericInput
                              compact
                              min={0}
                              max={100}
                              unitLabel="درصد"
                              disabled={!st.enabled}
                              value={st.progressPercent}
                              onValueChange={(num) =>
                                updateStage(st.id, {
                                  progressPercent: num,
                                })
                              }
                              className="w-full rounded border border-[#E2DDD2] bg-[#FAF8F3] px-2 py-1.5 text-xs disabled:opacity-50"
                            />
                          </td>
                          <td className="px-2 py-3">
                            <CleanNumericInput
                              compact
                              min={0}
                              unitLabel="روز"
                              disabled={!st.enabled}
                              value={st.delayDays}
                              onValueChange={(num) =>
                                updateStage(st.id, {
                                  delayDays: num,
                                })
                              }
                              className="w-full rounded border border-[#E2DDD2] bg-[#FAF8F3] px-2 py-1.5 text-xs disabled:opacity-50"
                            />
                          </td>
                          <td className="px-2 py-3">
                            <input
                              type="text"
                              disabled={!st.enabled}
                              value={st.delayReason ?? ''}
                              onChange={(e) => updateStage(st.id, { delayReason: e.target.value })}
                              placeholder="علت تاخیر..."
                              className="w-full rounded border border-[#E2DDD2] bg-[#FAF8F3] px-2 py-1.5 text-xs disabled:opacity-50"
                            />
                          </td>
                          <td className="px-2 py-3 space-y-1">
                            <input
                              type="text"
                              disabled={!st.enabled}
                              value={st.correctiveAction ?? ''}
                              onChange={(e) => updateStage(st.id, { correctiveAction: e.target.value })}
                              placeholder="اقدام جبرانی..."
                              className="w-full rounded border border-[#E2DDD2] bg-[#FAF8F3] px-2 py-1 text-xs disabled:opacity-50"
                            />
                            <input
                              type="text"
                              disabled={!st.enabled}
                              value={st.notes ?? ''}
                              onChange={(e) => updateStage(st.id, { notes: e.target.value })}
                              placeholder="یادداشت مرحله..."
                              className="w-full rounded border border-[#E2DDD2] bg-[#FAF8F3] px-2 py-1 text-xs disabled:opacity-50"
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {showScheduleHistory && (
              <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-2.5">
                <div className="text-xs font-semibold text-[#243B5A]">
                  تاریخچه تغییرات برنامه زمانی و مراحل پروژه
                </div>
                {(project.scheduleHistory ?? []).length === 0 ? (
                  <div className="text-xs text-[#788290]">هنوز تغییری ثبت نشده است.</div>
                ) : (
                  <div className="divide-y divide-[#E2DDD2] rounded-lg border border-[#E2DDD2] bg-[#FFFFFF]">
                    {[...(project.scheduleHistory ?? [])].reverse().map((entry) => (
                      <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div>
                          <span className="font-medium text-[#243B5A]">{entry.stageTitle}</span> ·{' '}
                          <span className="text-[#5B6573]">{entry.fieldChanged}:</span>{' '}
                          <span className="tabular-nums">{entry.previousValue} → {entry.newValue}</span>
                        </div>
                        <span className="text-[11px] tabular-nums text-[#788290]">
                          {formatJalaliDateTime(entry.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Contracts + Contract Amendments Management */}
        {tab === 'contracts' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#243B5A]">
                  مدیریت الحاقیه‌ها، افزایش/کاهش مبلغ و تمدید مدت قرارداد
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs tabular-nums">
                <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">مبلغ اولیه قرارداد</div>
                  <div className="mt-0.5 font-semibold text-[#243B5A]">
                    {formatProjectAmount(contractSummary.initialContractAmount)} ریال
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">جمع الحاقیه‌های مصوب</div>
                  <div className="mt-0.5 font-semibold text-[#243B5A]">
                    {formatProjectAmount(contractSummary.approvedAmendmentsAmount)} ریال
                  </div>
                </div>
                <div className="rounded-lg border border-[#C6D5C4] bg-[#E7ECE6] p-2.5">
                  <div className="text-[11px] text-[#2D6A4F]">مبلغ اصلاح‌شده قرارداد</div>
                  <div className="mt-0.5 font-bold text-[#1E4D38]">
                    {formatProjectAmount(contractSummary.modifiedContractAmount)} ریال
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">افزایش مدت مصوب</div>
                  <div className="mt-0.5 font-semibold text-[#243B5A]">
                    {toPersianDigits(contractSummary.approvedTimeExtensionDays)} روز
                  </div>
                </div>
                <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-2.5">
                  <div className="text-[11px] text-[#788290]">
                    {contractSummary.has25PercentAuthorization
                      ? 'سقف مجاز (با مجوز ۲۵٪)'
                      : 'سقف مجاز (بدون مجوز ۲۵٪)'}
                  </div>
                  <div className="mt-0.5 font-semibold text-[#243B5A]">
                    {formatProjectAmount(contractSummary.authorizedCeilingAmount)} ریال
                  </div>
                </div>
              </div>

              {/* Add Amendment Form */}
              <form onSubmit={handleAddAmendment} className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-3.5 space-y-3">
                <div className="text-xs font-semibold text-[#243B5A]">ثبت الحاقیه یا اصلاحیه جدید</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-[#5B6573]">عنوان الحاقیه *</label>
                    <input
                      type="text"
                      required
                      value={amendTitle}
                      onChange={(e) => setAmendTitle(e.target.value)}
                      placeholder="مثال: الحاقیه شماره ۱ — افزایش کار"
                      className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#5B6573]">شماره الحاقیه</label>
                    <input
                      type="text"
                      value={amendNumber}
                      onChange={(e) => setAmendNumber(e.target.value)}
                      className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#5B6573]">نوع تغییر</label>
                    <select
                      value={amendType}
                      onChange={(e) => setAmendType(e.target.value as ContractAmendment['type'])}
                      className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                    >
                      <option value="افزایش">افزایش مبلغ</option>
                      <option value="کاهش">کاهش مبلغ</option>
                      <option value="تمدید مدت">تمدید مدت</option>
                      <option value="اصلاح مشخصات">اصلاح مشخصات</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] text-[#5B6573]">تاریخ الحاقیه</label>
                    <JalaliDateInput
                      value={amendDate}
                      onChange={setAmendDate}
                      compact
                      ariaLabel="تاریخ الحاقیه"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#5B6573]">مبلغ تغییر (ریال)</label>
                    <MoneyInput
                      compact
                      value={amendAmount}
                      onValueChange={(_num, cleanStr) => setAmendAmount(cleanStr)}
                      placeholder=""
                      className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#5B6573]">افزایش مدت (روز)</label>
                    <CleanNumericInput
                      compact
                      min={0}
                      unitLabel="روز"
                      value={amendDays}
                      onValueChange={(_num, cleanStr) => setAmendDays(cleanStr)}
                      placeholder=""
                      className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#5B6573]">سند مبنا / مجوز</label>
                    <input
                      type="text"
                      value={amendBasis}
                      onChange={(e) => setAmendBasis(e.target.value)}
                      placeholder="شماره مصوبه یا صورتجلسه"
                      className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="text"
                    value={amendReason}
                    onChange={(e) => setAmendReason(e.target.value)}
                    placeholder="علت الحاقیه یا شرح تغییرات..."
                    className="flex-1 min-w-[220px] rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-[#243B5A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={amendApproved}
                      onChange={(e) => setAmendApproved(e.target.checked)}
                      className="h-4 w-4 accent-[#243B5A]"
                    />
                    <span>تصویب و اعمال در مبلغ اصلاح‌شده قرارداد</span>
                  </label>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>ثبت الحاقیه</span>
                  </button>
                </div>
              </form>

              {filteredAmendments.length > 0 && (
                <div className="divide-y divide-[#E2DDD2] rounded-lg border border-[#E2DDD2] bg-[#FFFFFF]">
                  {filteredAmendments.map((am) => (
                    <div key={am.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-[#243B5A]">
                          {am.title} {am.amendmentNumber ? `(شماره ${am.amendmentNumber})` : ''} · {am.type}
                        </div>
                        <div className="text-[11px] tabular-nums text-[#5B6573]">
                          تاریخ: {formatJalaliDate(am.date)} · تغییر مبلغ: {formatProjectAmount(am.amountChange)} ریال
                          {am.timeExtensionDays ? ` · تمدید: ${toPersianDigits(am.timeExtensionDays)} روز` : ''}
                          {am.basisDocument ? ` · سند مبنا: ${am.basisDocument}` : ''}
                        </div>
                        {am.reason && <div className="text-[11px] text-[#788290]">علت: {am.reason}</div>}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleAmendmentApproved(am.id)}
                          className={`rounded border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                            am.approved
                              ? 'border-[#C6D5C4] bg-[#E7ECE6] text-[#1E4D38]'
                              : 'border-[#D4B46A] bg-[#FDF6E3] text-[#785616]'
                          }`}
                        >
                          {am.approved ? 'مصوب (تأثیرگذار)' : 'در انتظار تصویب'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveAmendment(am.id)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] text-[#5B6573] hover:border-[#9E3B3B] hover:text-[#9E3B3B] cursor-pointer"
                          title="حذف الحاقیه"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {renderDocList(
              ['قرارداد', 'دستورکار'],
              'هنوز قرارداد یا دستورکاری برای این پروژه ثبت نشده است.'
            )}
          </div>
        )}

        {tab === 'minutes' && (
          <div className="space-y-5">
            {!costLedgerLoaded ? (
              <div className="py-10 text-center text-xs text-[#64707D]">
                در حال بارگذاری اطلاعات صورت‌وضعیت‌های پروژه...
              </div>
            ) : (
              <ProjectStatementsWorkspace
                project={project}
                budget={budget}
                ledger={costLedger}
                projectAttachments={projectAttachments}
                legacyStatements={projectStatements}
                letterhead={store.settings.letterhead}
                statementDefaults={store.settings.statementDefaults}
                autoOpenCreateKey={autoOpenStatementKey}
                searchQuery={activeDossierQuery}
                onSaveLedger={handleSaveCostLedger}
                onNavigateToWorkOrders={() => handleSelectRegister('work-orders')}
              />
            )}

            {/* Completed Organizational Forms for this Project (e.g. Delivery Minutes FRM-TF-02) */}
            <div className="space-y-2.5 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[#243B5A]">
                  فرم‌های رسمی تکمیل‌شده این پروژه ({toPersianDigits(filteredForms.length)})
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('documents', {
                      subTab: 'forms',
                      formTemplateId: 'ref_form_delivery_minutes',
                      formProjectId: project.id,
                      openFormNew: true,
                      mode: 'drill',
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#B99A62] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#F2EEE6] cursor-pointer"
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-[#9A742B]" />
                  <span>تکمیل فرم تحویل خدمات/کالا</span>
                </button>
              </div>
              {filteredForms.length === 0 ? (
                <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-4 text-center text-xs text-[#788290]">
                  {activeDossierQuery
                    ? `فرم رسمی مطابق با عبارت «${dossierSearch}» یافت نشد.`
                    : 'هنوز فرم رسمی (مانند صورتجلسه تحویل خدمات و کالا) برای این پروژه تکمیل نشده است.'}
                </div>
              ) : (
                <div className="divide-y divide-[#E8E5DE] rounded-lg border border-[#E2DDD2] bg-[#FFFFFF]">
                  {filteredForms.map((sub) => {
                    const subAtts = store.attachments.filter(
                      (a) =>
                        a.formSubmissionId === sub.id ||
                        (sub.attachmentIds ?? []).includes(a.id)
                    );
                    return (
                      <div
                        key={sub.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-[#263448]">{sub.templateTitle}</span>
                            {sub.systemDocumentNumber && (
                              <span
                                dir="ltr"
                                className="rounded border border-[#CAD6E6] bg-[#EEF3F9] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D3250]"
                              >
                                {toPersianDigits(sub.systemDocumentNumber)}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#5B6573]">
                            شماره فرم: {sub.submissionNumber || '—'} · تاریخ{' '}
                            {formatJalaliDate(sub.submissionDate)} · {sub.status}
                            {subAtts.length > 0
                              ? ` · ${toPersianDigits(subAtts.length)} فایل پیوست`
                              : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate('documents', {
                              subTab: 'forms',
                              formTemplateId: sub.templateId,
                              formProjectId: project.id,
                              mode: 'drill',
                            })
                          }
                          className="rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        >
                          مشاهده در فرم‌ساز
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#5B6573]">
                بایگانی صورتجلسات و اسناد ثبت‌شده این پروژه
              </h4>
              {renderDocList(
                ['صورتجلسه', 'صورت‌وضعیت'],
                'هنوز صورتجلسه یا سند صورت‌وضعیتی در بایگانی این پروژه ثبت نشده است.',
                ['صورتجلسه']
              )}
            </div>
          </div>
        )}

        {tab === 'correspondence' &&
          renderDocList(
            ['نامه وارده', 'نامه صادره', 'مکاتبه داخلی', 'پیوست'],
            'هنوز مکاتبه‌ای برای این پروژه ثبت نشده است.',
            ['نامه وارده', 'نامه صادره', 'مکاتبه داخلی']
          )}

        {tab === 'actions' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#243B5A]">اقدامات و پیگیری‌های این پروژه</h3>
              <button
                type="button"
                onClick={() => setQuickActionOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 py-1.5 text-xs text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>ثبت اقدام برای این پروژه</span>
              </button>
            </div>
            {filteredActions.length === 0 ? (
              <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-6 text-center text-sm text-[#788290]">
                {activeDossierQuery
                  ? `اقدامی مطابق با عبارت «${dossierSearch}» یافت نشد.`
                  : 'اقدامی به این پروژه متصل نشده است.'}
              </div>
            ) : (
              <div className="divide-y divide-[#E8E5DE] rounded-lg border border-[#E2DDD2] bg-[#FFFFFF]">
                {filteredActions.map((a) => (
                  <div
                    key={a.id}
                    onClick={() => setViewingDossierActionId(a.id)}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-[#FAF8F3] transition-colors cursor-pointer"
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewingDossierActionId(a.id);
                      }}
                      className="min-w-0 flex-1 truncate text-right text-sm font-medium text-[#1D3250] hover:text-[#243B5A] hover:underline cursor-pointer"
                      title={`مشاهده کامل: ${a.title}`}
                    >
                      {a.title}
                    </button>
                    <div
                      className="flex shrink-0 items-center gap-2 text-xs"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="tabular-nums text-[#5B6573]">
                        {a.dueDate ? formatJalaliDate(a.dueDate) : '—'}
                      </span>
                      <span
                        className={`font-medium ${
                          a.status === 'تکمیل‌شده'
                            ? 'text-[#2D6A4F]'
                            : a.priority === 'فوری'
                              ? 'text-[#B43E3E]'
                              : 'text-[#243B5A]'
                        }`}
                      >
                        {a.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => setViewingDossierActionId(a.id)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        title="مشاهده کامل اقدام"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Attachments with Full Document Metadata, Filters & Linking Without Duplicate Blobs */}
        {tab === 'attachments' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[#243B5A]">
                  بارگذاری و شناسنامه‌دار کردن فایل‌های پیوست پرونده
                </h3>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>افزودن فایل پیوست</span>
                  <input
                    type="file"
                    multiple
                    onChange={handleAttachmentUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 text-xs">
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">نوع سند</label>
                  <input
                    type="text"
                    value={upDocType}
                    onChange={(e) => setUpDocType(e.target.value)}
                    placeholder="مثال: نامه پیمانکار، ریز متره، صورتجلسه"
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">شماره سند</label>
                  <input
                    type="text"
                    value={upDocNumber}
                    onChange={(e) => setUpDocNumber(e.target.value)}
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">تاریخ سند</label>
                  <JalaliDateInput value={upDocDate} onChange={setUpDocDate} compact ariaLabel="تاریخ سند پیوست" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">تاریخ دریافت</label>
                  <JalaliDateInput value={upReceivedDate} onChange={setUpReceivedDate} compact ariaLabel="تاریخ دریافت پیوست" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">ارسال‌کننده / مرجع صادرکننده</label>
                  <input
                    type="text"
                    value={upSender}
                    onChange={(e) => setUpSender(e.target.value)}
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">وضعیت بررسی</label>
                  <select
                    value={upReviewStatus}
                    onChange={(e) =>
                      setUpReviewStatus(e.target.value as NonNullable<AttachmentRecord['reviewStatus']>)
                    }
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                  >
                    <option value="در انتظار بررسی">در انتظار بررسی</option>
                    <option value="تأییدشده">تأییدشده</option>
                    <option value="نیازمند اصلاح">نیازمند اصلاح</option>
                    <option value="بایگانی‌شده">بایگانی‌شده</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">اتصال به صورت‌وضعیت</label>
                  <select
                    value={upStatementId}
                    onChange={(e) => setUpStatementId(e.target.value)}
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">بدون اتصال خاص به صورت‌وضعیت</option>
                    {projectStatements.map((st) => (
                      <option key={st.id} value={st.id}>
                        صورت‌وضعیت شماره {toPersianDigits(st.statementNumber)} ({st.statementType})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">توضیحات</label>
                  <input
                    type="text"
                    value={upNotes}
                    onChange={(e) => setUpNotes(e.target.value)}
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              {unlinkedGlobalAttachments.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DDD2] pt-2.5 text-xs">
                  <Link2 className="h-3.5 w-3.5 text-[#243B5A]" />
                  <span className="text-[#5B6573]">اتصال فایل موجود در حافظه به این پروژه (بدون تکرار):</span>
                  <select
                    value={linkExistingAttId}
                    onChange={(e) => setLinkExistingAttId(e.target.value)}
                    className="rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1 text-xs"
                  >
                    <option value="">انتخاب فایل موجود...</option>
                    {unlinkedGlobalAttachments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fileName} ({formatFileSize(a.size)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!linkExistingAttId}
                    onClick={() => void handleLinkExistingToProject()}
                    className="rounded border border-[#243B5A] bg-[#FFFFFF] px-3 py-1 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer"
                  >
                    اتصال به پرونده
                  </button>
                </div>
              )}
            </div>

            {/* Filters */}
            {projectAttachments.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={attFilterType}
                  onChange={(e) => setAttFilterType(e.target.value)}
                  className="rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-1.5 text-xs"
                >
                  {attTypes.map((t) => (
                    <option key={t} value={t}>
                      نوع سند: {t}
                    </option>
                  ))}
                </select>
                <select
                  value={attLinkFilter}
                  onChange={(e) =>
                    setAttLinkFilter(e.target.value as 'همه' | 'صورت‌وضعیت' | 'بدون‌صورت‌وضعیت')
                  }
                  className="rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-1.5 text-xs"
                >
                  <option value="همه">همه پیوست‌ها</option>
                  <option value="صورت‌وضعیت">فقط متصل به صورت‌وضعیت</option>
                  <option value="بدون‌صورت‌وضعیت">فقط پیوست‌های عمومی پرونده</option>
                </select>
              </div>
            )}

            {filteredAttachments.length === 0 ? (
              <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-6 text-center text-sm text-[#788290]">
                فایل پیوستی با این شرایط یافت نشد.
              </div>
            ) : (
              <div className="divide-y divide-[#E8E5DE] rounded-lg border border-[#E2DDD2]">
                {filteredAttachments.map((att) => {
                  const linkedStmt = att.statementId
                    ? projectStatements.find((s) => s.id === att.statementId)
                    : undefined;
                  return (
                    <div key={att.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0 space-y-0.5">
                        <div className="truncate text-sm font-medium text-[#263448]">{att.fileName}</div>
                        <div className="text-xs text-[#788290]">
                          {att.documentType || 'سند عمومی'}
                          {att.documentNumber ? ` · شماره ${att.documentNumber}` : ''}
                          {att.documentDate ? ` · تاریخ ${formatJalaliDate(att.documentDate)}` : ''}
                          {att.senderOrIssuer ? ` · مرجع: ${att.senderOrIssuer}` : ''}
                          {att.reviewStatus ? ` · ${att.reviewStatus}` : ''}
                          {linkedStmt ? ` · متصل به ص‌وض ${toPersianDigits(linkedStmt.statementNumber)}` : ''}
                          {` · ${formatFileSize(att.size)}`}
                        </div>
                        {att.notes && <div className="text-[11px] text-[#5B6573]">{att.notes}</div>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingAttMeta(att)}
                          className="inline-flex items-center gap-1 rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>مشخصات / اتصال</span>
                        </button>
                        {canPreviewAttachment(att) && (
                          <button
                            type="button"
                            onClick={() => openAttachmentPreview(att, filteredAttachments)}
                            className="inline-flex items-center gap-1 rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#263448] hover:bg-[#E5EBF2] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>مشاهده</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => downloadAttachment(att)}
                          className="inline-flex items-center gap-1 rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#263448] hover:bg-[#E5EBF2] cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>دریافت</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingAtt(att)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] text-[#5B6573] hover:border-[#9E3B3B] hover:text-[#9E3B3B] cursor-pointer"
                          title="حذف پیوست"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
            </div>
          )}
        </FloatingWindow>
      )}

      <ConfirmDialog
        open={Boolean(pendingNavAction)}
        title="تغییرات ذخیره‌نشده"
        message="تغییرات شما هنوز ثبت نشده‌اند. مایل هستید چه کاری انجام دهید؟"
        confirmLabel="خروج بدون ذخیره"
        cancelLabel="ادامه ویرایش"
        danger
        secondaryAction={
          pendingNavSaveFn
            ? {
                label: 'ذخیره و خروج',
                onClick: async () => {
                  const fn = pendingNavAction;
                  const ok = await pendingNavSaveFn();
                  setPendingNavAction(null);
                  setPendingNavSaveFn(null);
                  if (ok) {
                    fn?.();
                  } else if (
                    !activeRegisterDirty &&
                    woDirty &&
                    registerReturnStack.some((s) => s.preserveWorkOrders)
                  ) {
                    popRegisterReturn();
                  }
                },
              }
            : undefined
        }
        onCancel={() => {
          setPendingNavAction(null);
          setPendingNavSaveFn(null);
        }}
        onConfirm={() => {
          const fn = pendingNavAction;
          setPendingNavAction(null);
          setPendingNavSaveFn(null);
          fn?.();
        }}
      />

      {editingProject && (
        <ProjectFormModal
          initial={project}
          processTemplates={store.settings.processTemplates}
          deviceId={store.settings.deviceId}
          people={store.people}
          onEnsurePerson={store.findOrCreatePerson}
          onSave={async (proj, isNew) => {
            await store.saveProject(proj, isNew);
          }}
          onClose={() => setEditingProject(false)}
        />
      )}

      {editingAttMeta && (
        <FloatingWindow
          title={`ویرایش مشخصات و اتصال پیوست: ${editingAttMeta.fileName}`}
          onClose={() => {
            const orig = store.attachments.find((a) => a.id === editingAttMeta.id);
            const dirty =
              orig &&
              JSON.stringify({
                documentType: editingAttMeta.documentType ?? '',
                documentNumber: editingAttMeta.documentNumber ?? '',
                documentDate: editingAttMeta.documentDate ?? '',
                reviewStatus: editingAttMeta.reviewStatus ?? 'در انتظار بررسی',
                statementId: editingAttMeta.statementId ?? '',
                notes: editingAttMeta.notes ?? '',
              }) !==
                JSON.stringify({
                  documentType: orig.documentType ?? '',
                  documentNumber: orig.documentNumber ?? '',
                  documentDate: orig.documentDate ?? '',
                  reviewStatus: orig.reviewStatus ?? 'در انتظار بررسی',
                  statementId: orig.statementId ?? '',
                  notes: orig.notes ?? '',
                });
            if (dirty) {
              setPendingNavSaveFn(() => async () => {
                await store.linkExistingAttachment(editingAttMeta.id, {
                  documentType: editingAttMeta.documentType,
                  documentNumber: editingAttMeta.documentNumber,
                  documentDate: editingAttMeta.documentDate,
                  senderOrIssuer: editingAttMeta.senderOrIssuer,
                  receivedDate: editingAttMeta.receivedDate,
                  reviewStatus: editingAttMeta.reviewStatus,
                  statementId: editingAttMeta.statementId || undefined,
                  notes: editingAttMeta.notes,
                });
                return true;
              });
              setPendingNavAction(() => () => setEditingAttMeta(null));
              return;
            }
            setEditingAttMeta(null);
          }}
          width={560}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await store.linkExistingAttachment(editingAttMeta.id, {
                documentType: editingAttMeta.documentType,
                documentNumber: editingAttMeta.documentNumber,
                documentDate: editingAttMeta.documentDate,
                senderOrIssuer: editingAttMeta.senderOrIssuer,
                receivedDate: editingAttMeta.receivedDate,
                reviewStatus: editingAttMeta.reviewStatus,
                statementId: editingAttMeta.statementId || undefined,
                notes: editingAttMeta.notes,
              });
              setEditingAttMeta(null);
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[#5B6573]">نوع سند</label>
                <input
                  type="text"
                  value={editingAttMeta.documentType ?? ''}
                  onChange={(e) => setEditingAttMeta({ ...editingAttMeta, documentType: e.target.value })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">شماره سند</label>
                <input
                  type="text"
                  value={editingAttMeta.documentNumber ?? ''}
                  onChange={(e) => setEditingAttMeta({ ...editingAttMeta, documentNumber: e.target.value })}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">تاریخ سند</label>
                <JalaliDateInput
                  value={editingAttMeta.documentDate ?? ''}
                  onChange={(v) => setEditingAttMeta({ ...editingAttMeta, documentDate: v })}
                  compact
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">وضعیت بررسی</label>
                <select
                  value={editingAttMeta.reviewStatus ?? 'در انتظار بررسی'}
                  onChange={(e) =>
                    setEditingAttMeta({
                      ...editingAttMeta,
                      reviewStatus: e.target.value as AttachmentRecord['reviewStatus'],
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
                >
                  <option value="در انتظار بررسی">در انتظار بررسی</option>
                  <option value="تأییدشده">تأییدشده</option>
                  <option value="نیازمند اصلاح">نیازمند اصلاح</option>
                  <option value="بایگانی‌شده">بایگانی‌شده</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[#5B6573]">اتصال به صورت‌وضعیت</label>
              <select
                value={editingAttMeta.statementId ?? ''}
                onChange={(e) => setEditingAttMeta({ ...editingAttMeta, statementId: e.target.value || undefined })}
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
              >
                <option value="">بدون اتصال به صورت‌وضعیت خاص</option>
                {projectStatements.map((st) => (
                  <option key={st.id} value={st.id}>
                    صورت‌وضعیت شماره {toPersianDigits(st.statementNumber)} ({st.statementType})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[#5B6573]">توضیحات</label>
              <textarea
                rows={2}
                value={editingAttMeta.notes ?? ''}
                onChange={(e) => setEditingAttMeta({ ...editingAttMeta, notes: e.target.value })}
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const orig = store.attachments.find((a) => a.id === editingAttMeta.id);
                  const dirty =
                    orig &&
                    JSON.stringify({
                      documentType: editingAttMeta.documentType ?? '',
                      documentNumber: editingAttMeta.documentNumber ?? '',
                      documentDate: editingAttMeta.documentDate ?? '',
                      reviewStatus: editingAttMeta.reviewStatus ?? 'در انتظار بررسی',
                      statementId: editingAttMeta.statementId ?? '',
                      notes: editingAttMeta.notes ?? '',
                    }) !==
                      JSON.stringify({
                        documentType: orig.documentType ?? '',
                        documentNumber: orig.documentNumber ?? '',
                        documentDate: orig.documentDate ?? '',
                        reviewStatus: orig.reviewStatus ?? 'در انتظار بررسی',
                        statementId: orig.statementId ?? '',
                        notes: orig.notes ?? '',
                      });
                  if (dirty) {
                    setPendingNavSaveFn(() => async () => {
                      await store.linkExistingAttachment(editingAttMeta.id, {
                        documentType: editingAttMeta.documentType,
                        documentNumber: editingAttMeta.documentNumber,
                        documentDate: editingAttMeta.documentDate,
                        senderOrIssuer: editingAttMeta.senderOrIssuer,
                        receivedDate: editingAttMeta.receivedDate,
                        reviewStatus: editingAttMeta.reviewStatus,
                        statementId: editingAttMeta.statementId || undefined,
                        notes: editingAttMeta.notes,
                      });
                      return true;
                    });
                    setPendingNavAction(() => () => setEditingAttMeta(null));
                    return;
                  }
                  setEditingAttMeta(null);
                }}
                className="rounded border border-[#CEC8BA] px-4 py-1.5 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="rounded border border-[#243B5A] bg-[#243B5A] px-4 py-1.5 text-xs text-[#FAF8F3] cursor-pointer"
              >
                ذخیره مشخصات
              </button>
            </div>
          </form>
        </FloatingWindow>
      )}

      {quickDocCat && (
        <FloatingWindow
          title={
            editingQuickDoc
              ? `ویرایش ${quickDocCat} — پروژه ${project.code}`
              : `ثبت ${quickDocCat} برای پروژه ${project.code}`
          }
          onClose={requestCloseQuickDoc}
          width={680}
        >
          <form onSubmit={handleQuickDocSubmit} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">نوع سند / مکاتبه</label>
                <select
                  value={quickDocCat}
                  onChange={(e) => {
                    const nextCat = e.target.value as DocumentCategory;
                    setQuickDocCat(nextCat);
                    if (!editingQuickDoc && !docSystemCodeManual) {
                      setDocSystemNumber(computeQuickDocAutoCode(nextCat));
                    }
                  }}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-sm"
                >
                  {(
                    [
                      'نامه وارده',
                      'نامه صادره',
                      'مکاتبه داخلی',
                      'صورتجلسه',
                      'قرارداد',
                      'دستورکار',
                    ] as DocumentCategory[]
                  ).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  {editingQuickDoc?.category === 'پیوست' && (
                    <option value="پیوست">پیوست</option>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">تاریخ</label>
                <JalaliDateInput
                  value={docDate}
                  onChange={setDocDate}
                  required
                  className="rounded border-[#CEC8BA]"
                  ariaLabel="تاریخ سند شمسی"
                />
              </div>
            </div>

            {/* Dual Document Numbers: Internal App Code (from Project) + External Automation Number */}
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] p-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label className="text-xs font-semibold text-[#1D3250]">
                    شماره ثبت اختصاصی سامانه (خودکار)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setDocSystemCodeManual(false);
                      setDocSystemNumber(computeQuickDocAutoCode(quickDocCat, editingQuickDoc?.id));
                    }}
                    className="inline-flex items-center gap-0.5 text-[10.5px] text-[#243B5A] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>تولید مجدد</span>
                  </button>
                </div>
                <input
                  type="text"
                  dir="ltr"
                  value={docSystemNumber}
                  onChange={(e) => {
                    setDocSystemCodeManual(true);
                    setDocSystemNumber(e.target.value);
                  }}
                  className="w-full rounded border border-[#BAC9DC] bg-[#FFFFFF] px-3 py-1.5 text-right text-xs font-semibold tabular-nums text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                />
                <div className="mt-1 text-[10px] text-[#5B6573]">
                  ملهم از کد و نوع این پرونده برای جست‌وجو و ردیابی سریع در سامانه
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">
                  شماره نامه / اتوماسیون اداری (اختیاری)
                </label>
                <input
                  type="text"
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  placeholder="شماره روی نامه یا سامانه اتوماسیون..."
                  className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-xs tabular-nums focus:border-[#243B5A] focus:outline-none"
                />
                <div className="mt-1 text-[10px] text-[#788290]">
                  در صورت داشتن شماره اتوماسیون بیرونی اینجا ثبت کنید
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#5B6573]">موضوع *</label>
              <input
                type="text"
                required
                value={docSubject}
                onChange={(e) => setDocSubject(e.target.value)}
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#5B6573]">فرستنده / گیرنده / طرف سند</label>
              <input
                type="text"
                value={docParty}
                onChange={(e) => setDocParty(e.target.value)}
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#5B6573]">شرح و خلاصه</label>
              <textarea
                rows={3}
                value={docSummary}
                onChange={(e) => setDocSummary(e.target.value)}
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-sm"
              />
            </div>

            {/* Inline Multi-File Attachments Directly Inside Letter/Minute/Document Window */}
            <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#243B5A]">
                    پیوست‌های سند (عکس، Word، Excel، PDF یا هر فایل دیگر)
                  </div>
                  <div className="text-[10.5px] text-[#5B6573]">
                    فایل‌های انتخاب‌شده مستقیماً به همین نامه/سند و آرشیو پروژه الحاق می‌شوند.
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>الحاق فایل پیوست</span>
                  <input
                    type="file"
                    multiple
                    onChange={(e) => {
                      const list = e.target.files ? Array.from(e.target.files) : [];
                      if (list.length > 0) setDocPendingFiles((prev) => [...prev, ...list]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {(() => {
                const currentDocAtts = editingQuickDoc
                  ? store.attachments.filter(
                      (a) =>
                        a.documentId === editingQuickDoc.id || docExistingAttIds.includes(a.id)
                    )
                  : [];
                if (currentDocAtts.length === 0 && docPendingFiles.length === 0) {
                  return (
                    <div className="text-[11px] text-[#788290]">
                      هنوز فایلی برای پیوست انتخاب نشده است (اختیاری).
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-[#E2DDD0] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
                    {currentDocAtts.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#243B5A]" />
                          <span className="truncate font-medium text-[#263448]">
                            {att.fileName}
                          </span>
                          <span className="text-[10.5px] text-[#788290]">
                            ({formatFileSize(att.size)})
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {canPreviewAttachment(att) && (
                            <button
                              type="button"
                              onClick={() => openAttachmentPreview(att, currentDocAtts)}
                              className="rounded p-0.5 text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                              title="مشاهده پیوست"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              setDocExistingAttIds((prev) => prev.filter((id) => id !== att.id));
                              await store.deleteAttachment(att);
                            }}
                            className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                            title="حذف پیوست"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {docPendingFiles.map((file, idx) => (
                      <div
                        key={`${file.name}-${idx}`}
                        className="flex items-center justify-between gap-2 bg-[#F5F8FC] px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#2D6A4F]" />
                          <span className="truncate font-medium text-[#1D3250]">{file.name}</span>
                          <span className="text-[10.5px] text-[#2D6A4F]">
                            ({formatFileSize(file.size)} · جدید)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDocPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                          title="حذف از فهرست"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={requestCloseQuickDoc}
                className="rounded-lg border border-[#CEC8BA] px-4 py-2 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
              >
                {editingQuickDoc ? 'ذخیره تغییرات سند' : 'ثبت در پرونده'}
              </button>
            </div>
          </form>
        </FloatingWindow>
      )}

      {quickActionOpen && (
        <FloatingWindow
          title={`ثبت اقدام جدید برای ${project.code}`}
          onClose={requestCloseQuickAction}
          width={560}
        >
          <form onSubmit={handleQuickActionSubmit} className="space-y-3.5">
            {actError && (
              <div className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]">
                {actError}
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs text-[#5B6573]">عنوان اقدام *</label>
              <input
                type="text"
                required
                value={actTitle}
                onChange={(e) => setActTitle(e.target.value)}
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#5B6573]">شرح اقدام *</label>
              <textarea
                rows={3}
                required
                value={actDesc}
                onChange={(e) => setActDesc(e.target.value)}
                placeholder="شرح تماس، جلسه، بازدید یا پیگیری انجام‌شده..."
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">تاریخ ثبت *</label>
                <JalaliDateInput
                  value={actRegDate}
                  onChange={setActRegDate}
                  required
                  className="rounded border-[#CEC8BA]"
                  ariaLabel="تاریخ ثبت شمسی"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">مهلت انجام (اختیاری)</label>
                <JalaliDateInput
                  value={actDue}
                  onChange={setActDue}
                  placeholder="بدون مهلت اجباری"
                  className="rounded border-[#CEC8BA]"
                  ariaLabel="مهلت انجام شمسی"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">اولویت</label>
                <select
                  value={actPriority}
                  onChange={(e) => setActPriority(e.target.value as 'فوری' | 'عادی' | 'کم')}
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-sm"
                >
                  <option value="فوری">فوری</option>
                  <option value="عادی">عادی</option>
                  <option value="کم">کم</option>
                </select>
              </div>
            </div>
            <div className="rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[#5B6573]">
                  پیوست فایل (اختیاری — ثبت بدون پیوست مجاز است)
                </span>
                <label className="inline-flex items-center gap-1 rounded border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1 text-[11px] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer">
                  <Upload className="h-3 w-3" />
                  <span>انتخاب فایل</span>
                  <input
                    type="file"
                    multiple
                    onChange={(e) => {
                      const list = e.target.files ? Array.from(e.target.files) : [];
                      if (list.length > 0) setActPendingFiles((prev) => [...prev, ...list]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
              {actPendingFiles.length > 0 && (
                <div className="space-y-1 text-[11px] text-[#263448]">
                  {actPendingFiles.map((f, i) => (
                    <div key={`${f.name}-${i}`} className="flex items-center justify-between rounded bg-[#FFFFFF] px-2 py-1 border border-[#E2DDD0]">
                      <span className="truncate">{f.name}</span>
                      <button
                        type="button"
                        onClick={() => setActPendingFiles((prev) => prev.filter((_, idx) => idx !== i))}
                        className="text-[#B43E3E] hover:underline cursor-pointer"
                      >
                        حذف
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={requestCloseQuickAction}
                className="rounded border border-[#CEC8BA] px-4 py-2 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="rounded border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs text-[#FAF8F3] cursor-pointer"
              >
                ثبت اقدام
              </button>
            </div>
          </form>
        </FloatingWindow>
      )}

      {viewingDossierDoc && (
        <FloatingWindow
          title={`${viewingDossierDoc.category}: ${viewingDossierDoc.subject}`}
          onClose={() => setViewingDossierDocId(null)}
          width={640}
        >
          {(() => {
            const docAtts = store.attachments.filter(
              (a) =>
                a.documentId === viewingDossierDoc.id ||
                (viewingDossierDoc.attachmentIds ?? []).includes(a.id)
            );
            const partyLabel =
              viewingDossierDoc.partyRole ||
              (viewingDossierDoc.category === 'نامه وارده'
                ? 'فرستنده'
                : viewingDossierDoc.category === 'نامه صادره'
                  ? 'گیرنده'
                  : 'طرف سند');
            return (
              <div className="space-y-3.5 text-xs">
                <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#788290]">موضوع کامل سند / نامه</div>
                  <div className="mt-1 text-sm font-semibold text-[#1D3250]">
                    {viewingDossierDoc.subject}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-2.5">
                    <div className="text-[11px] text-[#788290]">شماره اتوماسیون</div>
                    <div className="mt-0.5 font-semibold text-[#263448] tabular-nums">
                      {viewingDossierDoc.documentNumber
                        ? toPersianDigits(viewingDossierDoc.documentNumber)
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-2.5">
                    <div className="text-[11px] text-[#788290]">شماره اختصاصی سامانه</div>
                    <div dir="ltr" className="mt-0.5 text-right font-semibold text-[#1D3250] tabular-nums">
                      {viewingDossierDoc.systemDocumentNumber
                        ? toPersianDigits(viewingDossierDoc.systemDocumentNumber)
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-2.5">
                    <div className="text-[11px] text-[#788290]">تاریخ سند</div>
                    <div className="mt-0.5 font-medium text-[#263448] tabular-nums">
                      {formatJalaliDate(viewingDossierDoc.date)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-2.5">
                    <div className="text-[11px] text-[#788290]">{partyLabel}</div>
                    <div className="mt-0.5 font-medium text-[#263448]">
                      {viewingDossierDoc.senderOrReceiver || '—'}
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3">
                  <div className="font-semibold text-[#243B5A]">متن و خلاصه</div>
                  <p className="mt-1 whitespace-pre-wrap leading-6 text-[#374250]">
                    {viewingDossierDoc.summary?.trim() || 'توضیحی ثبت نشده است.'}
                  </p>
                </div>
                {docAtts.length > 0 && (
                  <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-1.5">
                    <div className="font-semibold text-[#243B5A]">
                      پیوست‌ها ({toPersianDigits(docAtts.length)})
                    </div>
                    <div className="divide-y divide-[#ECE7DC] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
                      {docAtts.map((att) => (
                        <div key={att.id} className="flex items-center justify-between gap-2 px-2.5 py-2">
                          <span className="truncate font-medium text-[#263448]">{att.fileName}</span>
                          <div className="flex shrink-0 items-center gap-1">
                            {canPreviewAttachment(att) && (
                              <button
                                type="button"
                                onClick={() => openAttachmentPreview(att, docAtts)}
                                className="inline-flex h-7 items-center gap-1 rounded border border-[#D4CEBF] bg-[#FAF8F3] px-2 text-[11px] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>مشاهده</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => downloadAttachment(att)}
                              className="inline-flex h-7 items-center gap-1 rounded border border-[#D4CEBF] bg-[#FFFFFF] px-2 text-[11px] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>دانلود</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex justify-end gap-2 border-t border-[#E6E2D8] pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      openQuickDocModal(viewingDossierDoc.category, viewingDossierDoc);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    <span>ویرایش / پیوست</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingDossierDocId(null)}
                    className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                  >
                    بستن
                  </button>
                </div>
              </div>
            );
          })()}
        </FloatingWindow>
      )}

      {viewingDossierAction && (
        <FloatingWindow
          title={`جزئیات اقدام: ${viewingDossierAction.title}`}
          onClose={() => setViewingDossierActionId(null)}
          width={620}
        >
          <div className="space-y-3.5 text-xs">
            <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3">
              <div className="text-[11px] text-[#788290]">عنوان اقدام</div>
              <div className="mt-1 text-sm font-semibold text-[#1D3250]">
                {viewingDossierAction.title}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-2.5">
                <div className="text-[11px] text-[#788290]">وضعیت</div>
                <div className="mt-0.5 font-semibold text-[#243B5A]">{viewingDossierAction.status}</div>
              </div>
              <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-2.5">
                <div className="text-[11px] text-[#788290]">اولویت</div>
                <div className="mt-0.5 font-semibold text-[#263448]">{viewingDossierAction.priority}</div>
              </div>
              <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-2.5">
                <div className="text-[11px] text-[#788290]">تاریخ ثبت</div>
                <div className="mt-0.5 font-medium tabular-nums text-[#263448]">
                  {formatJalaliDate(viewingDossierAction.registeredDate)}
                </div>
              </div>
              <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-2.5">
                <div className="text-[11px] text-[#788290]">مهلت انجام</div>
                <div className="mt-0.5 font-medium tabular-nums text-[#263448]">
                  {viewingDossierAction.dueDate ? formatJalaliDate(viewingDossierAction.dueDate) : 'تعیین‌نشده'}
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3">
              <div className="font-semibold text-[#243B5A]">شرح اقدام</div>
              <p className="mt-1 whitespace-pre-wrap leading-6 text-[#374250]">
                {viewingDossierAction.description?.trim() || 'شرحی ثبت نشده است.'}
              </p>
            </div>
            {viewingDossierAction.followUpResult && (
              <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3">
                <div className="font-semibold text-[#243B5A]">نتیجه پیگیری</div>
                <p className="mt-1 whitespace-pre-wrap leading-6 text-[#374250]">
                  {viewingDossierAction.followUpResult}
                </p>
              </div>
            )}
            <div className="flex justify-end gap-2 border-t border-[#E6E2D8] pt-3">
              <button
                type="button"
                onClick={() => setViewingDossierActionId(null)}
                className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
              >
                بستن
              </button>
            </div>
          </div>
        </FloatingWindow>
      )}

      {previewState && (
        <AttachmentPreviewModal
          attachment={previewState.att}
          siblings={previewState.siblings}
          onSelectAttachment={(next) =>
            setPreviewState((prev) => (prev ? { ...prev, att: next } : null))
          }
          onDownload={downloadAttachment}
          onClose={() => setPreviewState(null)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deletingAtt)}
        title="حذف فایل پیوست"
        message={`آیا از حذف فایل «${deletingAtt?.fileName ?? ''}» از حافظه محلی اطمینان دارید؟`}
        confirmLabel="حذف فایل"
        danger
        requireAcknowledge
        onCancel={() => setDeletingAtt(null)}
        onConfirm={async () => {
          if (deletingAtt) {
            await runWithConfirmBypass(() => store.deleteAttachment(deletingAtt));
            setDeletingAtt(null);
          }
        }}
      />
    </div>
  );
};
