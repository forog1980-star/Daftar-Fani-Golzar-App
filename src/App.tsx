import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, CloudDownload, RefreshCw, WifiOff, X } from 'lucide-react';
import { ActionItem, AppRoute, DocumentItem, Project } from './types';
import {
  recordSmartNavigationChoice,
  resolveSmartDashboardActionTarget,
} from './utils/smartNavigationMemory';
import { useAppStore } from './hooks/useAppStore';
import { useAppUpdater } from './utils/appUpdater';
import { useUpdateNetworkGuard } from './utils/networkStatus';
import { SplashIntro } from './components/layout/SplashIntro';
import { AppHeader, BreadcrumbItem } from './components/layout/AppHeader';
import { SidebarNav } from './components/layout/SidebarNav';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { CommandPaletteModal } from './components/layout/CommandPaletteModal';
import { ProjectDeepNavigationTarget } from './utils/globalSearchRegistry';
import { ScrollToTopButton } from './components/layout/ScrollToTopButton';
import { OfflineBanner } from './components/layout/PWAInstallButton';
import { GlobalConfirmHost } from './components/layout/GlobalConfirmHost';
import { createConfirmedStore } from './utils/confirmedStore';
import { DashboardView } from './components/dashboard/DashboardView';
import { ProjectsView } from './components/projects/ProjectsView';
import { ProjectDetailTab, ProjectDetailView } from './components/projects/ProjectDetailView';
import { BudgetSubTab, BudgetView } from './components/budget/BudgetView';
import { ActionsView } from './components/actions/ActionsView';
import { DocumentsSectionTab, DocumentsView } from './components/documents/DocumentsView';
import { ReportDisplayMode, ReportType, ReportsView } from './components/reports/ReportsView';
import { SupportTab, SupportView } from './components/support/SupportView';
import { ExitAuthOverlay } from './components/support/ExitAuthOverlay';
import { SafeExitDialog, SafeExitPhase } from './components/support/SafeExitDialog';
import { HelpSectionId } from './components/help/helpContent';
import { formatJalaliDateTime, isOverdue, toPersianDigits } from './utils/format';
import { detectRuntimePlatform } from './utils/platformBridge';
import { shouldInstallBeforeUnloadGuard } from './utils/updateUnloadPolicy';
import {
  AUTO_BACKUP_INTERVAL_MS,
  RollingBackupResult,
  runVerifiedRollingBackup,
} from './utils/rollingBackup';
import {
  AutoBackupExportResult,
  AutoBackupPreferences,
  BACKUP_PREFS_UPDATED_EVENT,
  exportFullJsonAndExcelBackup,
  loadAutoBackupPreferences,
  requestPersistentBrowserStorage,
  saveAutoBackupPreferences,
} from './utils/autoBackupExporter';
import { QuickBackupControl } from './components/layout/QuickBackupControl';
import {
  createInitialHistoryStack,
  getParentLabel,
  HistoryStack,
  isSameHistoryScreen,
  NavigateOptions,
  normalizeAppRoute,
  pushNavigationHistory,
  resolveBrowserPopHistory,
  resolveLogicalBackHistory,
} from './utils/navigationHistory';
import {
  dismissTopLayerForBack,
  hasDismissibleBackLayer,
  useModalLayer,
  useTopBackLayerInfo,
} from './utils/modalStack';

const REPORT_TITLES: Record<ReportType, string> = {
  projects: 'گزارش جامع پروژه‌ها',
  budget: 'گزارش بودجه و اعتبارات',
  statements: 'گزارش وضعیت صورت‌وضعیت‌ها',
  proposals: 'گزارش پیشنهاد بودجه سالانه',
  actions: 'گزارش اقدامات و پیگیری‌ها',
  documents: 'گزارش اسناد و مکاتبات',
  'office-activity': 'گزارش عملکرد و اقدامات دفتر فنی',
  'single-project': 'گزارش تفصیلی پروژه',
};


export default function App() {
  const store = useAppStore();
  const confirmedStore = useMemo(() => createConfirmedStore(store), [store]);
  const updater = useAppUpdater();
  const updateNetworkGuard = useUpdateNetworkGuard();
  const [showSplash, setShowSplash] = useState(true);
  const [historyStack, setHistoryStack] = useState<HistoryStack>(createInitialHistoryStack);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('daftar_fani_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [statementOpenTarget, setStatementOpenTarget] = useState<{
    projectId: string;
    nonce: number;
  } | null>(null);
  const [projectRegisterTarget, setProjectRegisterTarget] = useState<{
    projectId: string;
    target: ProjectDeepNavigationTarget;
    nonce: number;
  } | null>(null);
  const registerTargetNonceRef = useRef(0);
  const [actionFocusTarget, setActionFocusTarget] = useState<{
    actionId: string;
    nonce: number;
  } | null>(null);
  const [documentFocusTarget, setDocumentFocusTarget] = useState<{
    documentId: string;
    nonce: number;
  } | null>(null);
  const [sessionState, setSessionState] = useState<'active' | 'exited'>('active');
  const [authUnlocked, setAuthUnlocked] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [safeExitPhase, setSafeExitPhase] = useState<SafeExitPhase>('confirm');
  const [safeExitResult, setSafeExitResult] = useState<RollingBackupResult | null>(null);
  const [safeExitExportResult, setSafeExitExportResult] = useState<AutoBackupExportResult | null>(
    null
  );
  const [safeExitError, setSafeExitError] = useState<string | null>(null);
  const [dismissUpdateBanner, setDismissUpdateBanner] = useState(false);
  const [autoBackupPrefs, setAutoBackupPrefs] = useState<AutoBackupPreferences>(() =>
    loadAutoBackupPreferences()
  );
  const [instantBackupBusy, setInstantBackupBusy] = useState(false);
  const [instantBackupFeedback, setInstantBackupFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);

  const historyStackRef = useRef<HistoryStack>(historyStack);
  historyStackRef.current = historyStack;
  const navSessionIdRef = useRef(`df-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  const nextStepIdRef = useRef(1);
  const activeStepIdRef = useRef(1);
  const browserStepIndexRef = useRef(0);
  const pendingUiBackCountRef = useRef(0);
  const showSplashRef = useRef(showSplash);
  showSplashRef.current = showSplash;
  const sessionStateRef = useRef(sessionState);
  sessionStateRef.current = sessionState;
  const mobileMenuOpenRef = useRef(mobileMenuOpen);
  mobileMenuOpenRef.current = mobileMenuOpen;
  const safeExitPhaseRef = useRef<SafeExitPhase>(safeExitPhase);
  safeExitPhaseRef.current = safeExitPhase;
  const bypassBeforeUnloadRef = useRef(false);

  const current = historyStack[historyStack.length - 1];

  const activeExternalRegisterTarget = useMemo(() => {
    if (
      current.route !== 'project-detail' ||
      !current.projectId ||
      !projectRegisterTarget ||
      projectRegisterTarget.projectId !== current.projectId
    ) {
      return null;
    }
    return { ...projectRegisterTarget.target, nonce: projectRegisterTarget.nonce };
  }, [current.route, current.projectId, projectRegisterTarget]);

  const handleConsumeExternalRegisterTarget = useCallback((nonce: number) => {
    setProjectRegisterTarget((prev) => (prev && prev.nonce === nonce ? null : prev));
  }, []);

  useEffect(() => {
    if (!projectRegisterTarget) return;
    if (
      current.route !== 'project-detail' ||
      !current.projectId ||
      projectRegisterTarget.projectId !== current.projectId
    ) {
      setProjectRegisterTarget(null);
    }
  }, [current.route, current.projectId, projectRegisterTarget]);

  const syncBrowserHistoryEntry = useCallback(
    (kind: 'push' | 'replace', stepId: number, index: number, stack: HistoryStack): boolean => {
      if (typeof window === 'undefined') return false;
      try {
        const existingState =
          kind === 'replace' &&
          window.history.state &&
          typeof window.history.state === 'object'
            ? (window.history.state as Record<string, unknown>)
            : {};
        const payload = {
          ...existingState,
          daftarFaniNav: true,
          daftarFaniSessionId: navSessionIdRef.current,
          daftarFaniStepId: stepId,
          daftarFaniIndex: index,
          stack,
        };
        if (kind === 'push') {
          window.history.pushState(payload, '');
        } else {
          window.history.replaceState(payload, '');
        }
        return true;
      } catch {
        // Ignore restricted history environments; logical navigation remains available.
        return false;
      }
    },
    []
  );

  useEffect(() => {
    syncBrowserHistoryEntry('replace', activeStepIdRef.current, 0, historyStackRef.current);
  }, [syncBrowserHistoryEntry]);

  const navigate = useCallback(
    (route: AppRoute, options?: NavigateOptions) => {
      const prevStack = historyStackRef.current;
      const nextStack = pushNavigationHistory(prevStack, route, options);
      const prevTop = prevStack[prevStack.length - 1];
      const nextTop = nextStack[nextStack.length - 1];

      const normalizedTarget = normalizeAppRoute(route);
      const prevTopRoute = prevTop ? normalizeAppRoute(prevTop.route) : 'dashboard';
      const isRootResetFromInner = normalizedTarget === 'dashboard' && prevTopRoute !== 'dashboard';
      const isInPlaceSameRoot = normalizedTarget === 'dashboard' && prevTopRoute === 'dashboard';
      const isSameTopScreen =
        Boolean(prevTop && nextTop) && isSameHistoryScreen(prevTop, nextTop);

      historyStackRef.current = nextStack;
      setHistoryStack(nextStack);

      const shouldPushBrowserEntry =
        options?.mode !== 'replace' &&
        !isInPlaceSameRoot &&
        (isRootResetFromInner || !isSameTopScreen);

      if (shouldPushBrowserEntry) {
        const nextStepId = nextStepIdRef.current + 1;
        const nextIndex = browserStepIndexRef.current + 1;
        if (syncBrowserHistoryEntry('push', nextStepId, nextIndex, nextStack)) {
          nextStepIdRef.current = nextStepId;
          activeStepIdRef.current = nextStepId;
          browserStepIndexRef.current = nextIndex;
        } else {
          syncBrowserHistoryEntry(
            'replace',
            activeStepIdRef.current,
            browserStepIndexRef.current,
            nextStack
          );
        }
      } else {
        syncBrowserHistoryEntry(
          'replace',
          activeStepIdRef.current,
          browserStepIndexRef.current,
          nextStack
        );
      }

      if (options?.scrollToTop !== false) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [syncBrowserHistoryEntry]
  );

  // Steps back strictly one open modal/subview first, otherwise pops one screen in HistoryStack
  const handleBack = useCallback(() => {
    if (dismissTopLayerForBack()) {
      return;
    }

    const prevStack = historyStackRef.current;
    const topEntry = prevStack[prevStack.length - 1];
    const topRoute = topEntry ? normalizeAppRoute(topEntry.route) : 'dashboard';
    if (prevStack.length <= 1 && topRoute === 'dashboard') {
      return;
    }

    const nextStack = resolveLogicalBackHistory(prevStack);
    const nextTop = nextStack[nextStack.length - 1];
    const isReturningWithinBudgetFromOrgForm =
      topRoute === 'budget' &&
      (topEntry?.subTab === 'org-proposal' || topEntry?.subTab === 'org-tracking') &&
      nextTop &&
      normalizeAppRoute(nextTop.route) === 'budget';

    historyStackRef.current = nextStack;
    setHistoryStack(nextStack);
    if (!isReturningWithinBudgetFromOrgForm) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    if (typeof window !== 'undefined') {
      if (browserStepIndexRef.current > 0) {
        browserStepIndexRef.current -= 1;
        pendingUiBackCountRef.current += 1;
        try {
          window.history.back();
        } catch {
          pendingUiBackCountRef.current = Math.max(0, pendingUiBackCountRef.current - 1);
          browserStepIndexRef.current += 1;
        }
      } else {
        syncBrowserHistoryEntry('replace', activeStepIdRef.current, 0, nextStack);
      }
    }
  }, [syncBrowserHistoryEntry]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = (event: PopStateEvent) => {
      const eventState =
        event.state && typeof event.state === 'object'
          ? (event.state as {
              daftarFaniNav?: boolean;
              daftarFaniSessionId?: string;
              daftarFaniStepId?: number;
              daftarFaniIndex?: number;
              stack?: HistoryStack;
            })
          : null;

      if (pendingUiBackCountRef.current > 0) {
        pendingUiBackCountRef.current -= 1;
        if (eventState && eventState.daftarFaniSessionId === navSessionIdRef.current) {
          if (typeof eventState.daftarFaniStepId === 'number') {
            activeStepIdRef.current = eventState.daftarFaniStepId;
          }
          if (typeof eventState.daftarFaniIndex === 'number') {
            browserStepIndexRef.current = Math.max(0, eventState.daftarFaniIndex);
          }
          // The UI already moved the logical stack before calling history.back().
          // Rewrite the landed browser entry so its stored snapshot cannot become stale.
          syncBrowserHistoryEntry(
            'replace',
            activeStepIdRef.current,
            browserStepIndexRef.current,
            historyStackRef.current
          );
        }
        return;
      }

      if (showSplashRef.current || sessionStateRef.current === 'exited') {
        return;
      }

      if (mobileMenuOpenRef.current) {
        setMobileMenuOpen(false);
        const restoredStepId = nextStepIdRef.current + 1;
        nextStepIdRef.current = restoredStepId;
        activeStepIdRef.current = restoredStepId;
        const restoredIndex = Math.max(1, browserStepIndexRef.current);
        browserStepIndexRef.current = restoredIndex;
        syncBrowserHistoryEntry('push', restoredStepId, restoredIndex, historyStackRef.current);
        return;
      }

      if (hasDismissibleBackLayer()) {
        dismissTopLayerForBack();
        const restoredStepId = nextStepIdRef.current + 1;
        nextStepIdRef.current = restoredStepId;
        activeStepIdRef.current = restoredStepId;
        const restoredIndex = Math.max(1, browserStepIndexRef.current);
        browserStepIndexRef.current = restoredIndex;
        syncBrowserHistoryEntry('push', restoredStepId, restoredIndex, historyStackRef.current);
        return;
      }

      const currentBrowserIndex = browserStepIndexRef.current;
      const hasValidAppState =
        Boolean(eventState?.daftarFaniNav) &&
        eventState?.daftarFaniSessionId === navSessionIdRef.current &&
        Array.isArray(eventState?.stack) &&
        eventState.stack.length > 0;

      if (hasValidAppState && eventState) {
        const targetBrowserIndex =
          typeof eventState.daftarFaniIndex === 'number'
            ? Math.max(0, eventState.daftarFaniIndex)
            : Math.max(0, currentBrowserIndex - 1);
        const targetStack = eventState.stack as HistoryStack;
        const nextStack = resolveBrowserPopHistory(
          historyStackRef.current,
          targetStack,
          currentBrowserIndex,
          targetBrowserIndex
        );

        activeStepIdRef.current = eventState.daftarFaniStepId ?? activeStepIdRef.current;
        browserStepIndexRef.current = targetBrowserIndex;
        historyStackRef.current = nextStack;
        setHistoryStack(nextStack);

        // Repair the current browser entry when its saved stack snapshot was stale.
        if (targetBrowserIndex < currentBrowserIndex) {
          syncBrowserHistoryEntry(
            'replace',
            activeStepIdRef.current,
            targetBrowserIndex,
            nextStack
          );
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const previousIndex = browserStepIndexRef.current;
      const nextIndex = Math.max(0, previousIndex - 1);
      const currentStack = historyStackRef.current;
      const nextStack =
        previousIndex > 0
          ? resolveBrowserPopHistory(currentStack, [], previousIndex, nextIndex)
          : resolveLogicalBackHistory(currentStack);

      browserStepIndexRef.current = nextIndex;
      historyStackRef.current = nextStack;
      setHistoryStack(nextStack);
      syncBrowserHistoryEntry('replace', activeStepIdRef.current, nextIndex, nextStack);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [syncBrowserHistoryEntry]);

  const handleOpenProject = useCallback(
    (
      project: Project,
      options?: {
        subTab?: ProjectDetailTab;
        openStatementCreator?: boolean;
        preserveRegisterTarget?: boolean;
      }
    ) => {
      const targetTab = options?.openStatementCreator
        ? 'minutes'
        : (options?.subTab ?? 'overview');
      if (!options?.preserveRegisterTarget) {
        setProjectRegisterTarget(null);
      }
      navigate('project-detail', {
        projectId: project.id,
        subTab: targetTab,
        mode: 'drill',
      });
      if (options?.openStatementCreator) {
        setStatementOpenTarget((prev) => ({
          projectId: project.id,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      } else {
        setStatementOpenTarget(null);
      }
    },
    [navigate]
  );

  const handleOpenHelp = useCallback(
    (sectionId?: HelpSectionId | null) => {
      navigate('support', {
        supportTab: 'guide',
        helpSection: sectionId ?? null,
        mode: 'drill',
      });
    },
    [navigate]
  );

  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);

  const totalUserRecords =
    store.projects.length +
    store.budgets.length +
    store.payments.length +
    store.proposals.length +
    store.actions.length +
    store.documents.length +
    store.progressStatements.length +
    store.people.length +
    store.formSubmissions.length +
    store.attachments.length;

  const liveDataFingerprint = useMemo(
    () =>
      [
        store.projects.length,
        store.budgets.length,
        store.payments.length,
        store.proposals.length,
        store.actions.length,
        store.documents.length,
        store.progressStatements.length,
        store.people.length,
        store.formSubmissions.length,
        store.attachments.length,
        store.settings.lastSavedAt || '',
      ].join('|'),
    [
      store.projects.length,
      store.budgets.length,
      store.payments.length,
      store.proposals.length,
      store.actions.length,
      store.documents.length,
      store.progressStatements.length,
      store.people.length,
      store.formSubmissions.length,
      store.attachments.length,
      store.settings.lastSavedAt,
    ]
  );

  const hasUnexportedChanges =
    totalUserRecords > 0 && liveDataFingerprint !== autoBackupPrefs.lastExportedFingerprint;

  const updateAutoBackupPrefs = useCallback((patch: Partial<AutoBackupPreferences>) => {
    const next = saveAutoBackupPreferences(patch);
    setAutoBackupPrefs(next);
  }, []);

  const handleInstantBackup = useCallback(
    async (trigger: 'manual' | 'periodic' = 'manual') => {
      if (instantBackupBusy) return;
      setInstantBackupBusy(true);
      setInstantBackupFeedback(null);
      try {
        // For periodic background triggers, prefer silent connected Chrome folder first to avoid popup spam
        let res: AutoBackupExportResult;
        if (trigger === 'periodic') {
          const silentTry = await exportFullJsonAndExcelBackup({
            deviceId: store.settings.deviceId,
            deviceName: store.settings.deviceName,
            fingerprint: liveDataFingerprint,
            mode: 'silent-folder-only',
            userGesture: false,
          });
          res = silentTry.ok
            ? silentTry
            : await exportFullJsonAndExcelBackup({
                deviceId: store.settings.deviceId,
                deviceName: store.settings.deviceName,
                fingerprint: liveDataFingerprint,
                mode: 'downloads-and-folder',
                userGesture: false,
              });
        } else {
          res = await exportFullJsonAndExcelBackup({
            deviceId: store.settings.deviceId,
            deviceName: store.settings.deviceName,
            fingerprint: liveDataFingerprint,
            mode: 'downloads-and-folder',
            userGesture: true,
          });
        }

        if (res.ok) {
          setAutoBackupPrefs(loadAutoBackupPreferences());
          store.markBackupVerified(res.exportedAt);
          setInstantBackupFeedback({
            tone: 'success',
            message: `${trigger === 'periodic' ? 'پشتیبان خودکار' : 'پشتیبان فوری'} JSON و اکسل (${res.jalaliDisplayStamp}) با موفقیت ذخیره شد.\n${res.whereSummaryText}`,
          });
        } else {
          setInstantBackupFeedback({
            tone: 'error',
            message: res.error || 'خطا در ذخیره فایل‌های پشتیبان JSON و اکسل.',
          });
        }
      } finally {
        setInstantBackupBusy(false);
      }
    },
    [instantBackupBusy, liveDataFingerprint, store]
  );

  // Auto-dismiss header backup feedback banner after 9 seconds
  useEffect(() => {
    if (!instantBackupFeedback) return;
    const t = window.setTimeout(() => setInstantBackupFeedback(null), 9000);
    return () => window.clearTimeout(t);
  }, [instantBackupFeedback]);

  // Request Chrome/Browser persistent storage so IndexedDB is protected from eviction
  useEffect(() => {
    void requestPersistentBrowserStorage().then((persisted) => {
      setStoragePersisted(persisted);
    });
  }, []);

  // Keep header QuickBackupControl and periodic timer synchronized with Backup Settings tab
  useEffect(() => {
    const syncPrefs = () => {
      setAutoBackupPrefs(loadAutoBackupPreferences());
    };
    window.addEventListener(BACKUP_PREFS_UPDATED_EVENT, syncPrefs);
    return () => {
      window.removeEventListener(BACKUP_PREFS_UPDATED_EVENT, syncPrefs);
    };
  }, []);

  // Periodic automatic JSON + Excel backup whenever data changed
  useEffect(() => {
    if (
      sessionState !== 'active' ||
      showSplash ||
      store.loading ||
      Boolean(store.error) ||
      !autoBackupPrefs.autoPeriodicEnabled ||
      !hasUnexportedChanges
    ) {
      return;
    }
    const intervalMs = autoBackupPrefs.intervalMinutes * 60 * 1000;
    const timer = window.setInterval(() => {
      void handleInstantBackup('periodic');
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    autoBackupPrefs.autoPeriodicEnabled,
    autoBackupPrefs.intervalMinutes,
    handleInstantBackup,
    hasUnexportedChanges,
    sessionState,
    showSplash,
    store.error,
    store.loading,
  ]);

  // Silent disk backup when user switches tabs/minimizes Chrome (only if folder was connected)
  useEffect(() => {
    if (sessionState !== 'active' || store.loading) return;
    const handleVisibility = () => {
      if (document.visibilityState !== 'hidden') return;
      if (!hasUnexportedChanges) return;
      const lastAt = autoBackupPrefs.lastExportedAt
        ? Date.parse(autoBackupPrefs.lastExportedAt)
        : 0;
      if (lastAt && Date.now() - lastAt < 2 * 60 * 1000) return;
      void exportFullJsonAndExcelBackup({
        deviceId: store.settings.deviceId,
        deviceName: store.settings.deviceName,
        fingerprint: liveDataFingerprint,
        mode: 'silent-folder-only',
      }).then((res) => {
        if (res.ok) {
          setAutoBackupPrefs(loadAutoBackupPreferences());
          store.markBackupVerified(res.exportedAt);
        }
      });
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [
    autoBackupPrefs.lastExportedAt,
    hasUnexportedChanges,
    liveDataFingerprint,
    sessionState,
    store,
  ]);

  // Warn before browser exits with unexported changes, but never block a controlled Electron OTA
  // or a verified safe-exit window close.
  useEffect(() => {
    const shouldWarn = shouldInstallBeforeUnloadGuard({
      platform: detectRuntimePlatform(),
      updateInProgress:
        updater.status === 'updating' ||
        updater.updateStage === 'downloading' ||
        updater.updateStage === 'verifying-integrity' ||
        updater.updateStage === 'ready-to-activate',
      sessionActive: sessionState === 'active' && safeExitPhase !== 'verified',
      loading: store.loading,
      warningEnabled: autoBackupPrefs.warnBeforeBrowserClose,
      hasUnexportedChanges,
      hasUnsavedChanges: store.hasUnsavedChanges,
    });
    if (!shouldWarn) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (bypassBeforeUnloadRef.current || safeExitPhaseRef.current === 'verified') {
        return;
      }
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [
    autoBackupPrefs.warnBeforeBrowserClose,
    hasUnexportedChanges,
    safeExitPhase,
    sessionState,
    store.hasUnsavedChanges,
    store.loading,
    updater.status,
    updater.updateStage,
  ]);

  // Confirm a native OTA only after the new renderer and local IndexedDB store are ready.
  // Electron rolls back to the previous bundle automatically if this acknowledgement never arrives.
  useEffect(() => {
    if (
      detectRuntimePlatform() !== 'electron' ||
      sessionState !== 'active' ||
      showSplash ||
      store.loading ||
      Boolean(store.error)
    ) {
      return;
    }
    const bridge = window.desktopBridge;
    if (!bridge?.confirmOtaHealthy) return;
    void bridge.confirmOtaHealthy().catch((error) => {
      const message = error instanceof Error ? error.message : 'OTA health confirmation failed';
      void bridge.appendLog?.('warn', message);
    });
  }, [sessionState, showSplash, store.error, store.loading]);

  const performExit = useCallback(() => {
    setConfirmExitOpen(false);
    setSafeExitPhase('confirm');
    setSafeExitResult(null);
    setSafeExitExportResult(null);
    setSafeExitError(null);
    setMobileMenuOpen(false);
    store.setHasUnsavedChanges(false);
    setAuthUnlocked(false);
    const initial = createInitialHistoryStack();
    historyStackRef.current = initial;
    setHistoryStack(initial);
    setSessionState('exited');
  }, [store]);

  const handleRequestExit = useCallback(() => {
    setSafeExitPhase('confirm');
    setSafeExitResult(null);
    setSafeExitExportResult(null);
    setSafeExitError(null);
    setConfirmExitOpen(true);
  }, []);

  const handleStartSafeExit = useCallback(async () => {
    setSafeExitPhase('processing');
    setSafeExitError(null);
    setSafeExitExportResult(null);
    const res = await runVerifiedRollingBackup({
      deviceId: store.settings.deviceId,
      deviceName: store.settings.deviceName,
      reason: 'exit',
    });
    if (!res.ok) {
      setSafeExitPhase('error');
      setSafeExitError(
        res.error || 'پشتیبان‌گیری و تأیید نهایی داده‌ها ناموفق بود؛ خروج انجام نشد.'
      );
      return;
    }
    if (res.savedAt) {
      store.markBackupVerified(res.savedAt);
    }
    if (autoBackupPrefs.autoDownloadOnExit) {
      const exportRes = await exportFullJsonAndExcelBackup({
        deviceId: store.settings.deviceId,
        deviceName: store.settings.deviceName,
        fingerprint: liveDataFingerprint,
        mode: 'downloads-and-folder',
        userGesture: true,
      });
      setSafeExitExportResult(exportRes);
      if (exportRes.ok) {
        setAutoBackupPrefs(loadAutoBackupPreferences());
        store.markBackupVerified(exportRes.exportedAt);
      }
    }
    setSafeExitResult(res);
    setSafeExitPhase('verified');
  }, [autoBackupPrefs.autoDownloadOnExit, liveDataFingerprint, store]);

  const handleQuitDesktopWindow = useCallback(async () => {
    bypassBeforeUnloadRef.current = true;
    store.setHasUnsavedChanges(false);

    let invokedNativeQuit = false;
    if (typeof window.desktopBridge?.quitApp === 'function') {
      try {
        await window.desktopBridge.quitApp();
        invokedNativeQuit = true;
      } catch {
        invokedNativeQuit = false;
      }
    }

    if (!invokedNativeQuit) {
      try {
        window.close();
      } catch {
        // Ignore browser close restrictions
      }
    }

    // Fallback for older installed Electron wrappers (before quitApp IPC existed) or deferred quits
    window.setTimeout(() => {
      try {
        window.close();
      } catch {
        // Ignore
      }
    }, 300);

    // Last-resort safeguard so the button never appears stuck if the host shell refuses window.close()
    window.setTimeout(() => {
      performExit();
    }, 1000);
  }, [performExit, store]);

  const handleReturnFromSafeExit = useCallback(() => {
    if (safeExitPhase === 'processing') return;
    bypassBeforeUnloadRef.current = false;
    setConfirmExitOpen(false);
    setSafeExitPhase('confirm');
    setSafeExitExportResult(null);
    setSafeExitError(null);
  }, [safeExitPhase]);

  const deviceIdForBackup = store.settings.deviceId;
  const deviceNameForBackup = store.settings.deviceName;
  const markBackupVerified = store.markBackupVerified;

  useEffect(() => {
    if (
      sessionState !== 'active' ||
      showSplash ||
      store.loading ||
      Boolean(store.error) ||
      (store.settings.auth.enabled && !authUnlocked)
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      void runVerifiedRollingBackup({
        deviceId: deviceIdForBackup,
        deviceName: deviceNameForBackup,
        reason: 'auto',
      }).then((res) => {
        if (res.ok && res.savedAt) {
          markBackupVerified(res.savedAt);
        }
      });
    }, AUTO_BACKUP_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [
    authUnlocked,
    deviceIdForBackup,
    deviceNameForBackup,
    markBackupVerified,
    sessionState,
    showSplash,
    store.error,
    store.loading,
    store.settings.auth.enabled,
  ]);

  const handleToggleDesktopSidebar = useCallback(() => {
    setDesktopSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('daftar_fani_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (
      showSplash ||
      sessionState !== 'active' ||
      (store.settings.auth.enabled && !authUnlocked)
    ) {
      return;
    }
    const onGlobalShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onGlobalShortcut);
    return () => window.removeEventListener('keydown', onGlobalShortcut);
  }, [showSplash, sessionState, store.settings.auth.enabled, authUnlocked]);

  const activeProjectsCount = useMemo(
    () =>
      store.projects.filter((p) => p.status !== 'تکمیل‌شده' && p.status !== 'متوقف').length,
    [store.projects]
  );

  const urgentActionsCount = useMemo(
    () =>
      store.actions.filter(
        (a) =>
          a.status !== 'تکمیل‌شده' &&
          a.status !== 'لغوشده' &&
          (a.priority === 'فوری' || a.status === 'عقب‌افتاده' || isOverdue(a.dueDate, a.status))
      ).length,
    [store.actions]
  );

  const headerMeta = useMemo((): {
    title: string;
    subtitle?: string;
    breadcrumbs?: BreadcrumbItem[];
  } => {
    const goDashboard = () => navigate('dashboard', { mode: 'sidebar' });
    switch (current.route) {
      case 'dashboard':
      case 'home':
        return { title: 'داشبورد' };
      case 'projects':
        return {
          title: 'پرونده پروژه‌ها',
          breadcrumbs: [{ label: 'داشبورد', onClick: goDashboard }, { label: 'پرونده پروژه‌ها' }],
        };
      case 'project-detail': {
        const proj = store.projects.find((p) => p.id === current.projectId);
        return {
          title: proj ? proj.title : 'پرونده پروژه',
          subtitle: proj ? `کد ${proj.code} · ${proj.status}` : undefined,
          breadcrumbs: [
            { label: 'داشبورد', onClick: goDashboard },
            {
              label: 'پرونده پروژه‌ها',
              onClick: () => navigate('projects', { mode: 'sidebar' }),
            },
            { label: proj ? proj.code : 'جزئیات پرونده' },
          ],
        };
      }
      case 'budget':
        return {
          title: 'بودجه و اعتبارات',
          breadcrumbs: [{ label: 'داشبورد', onClick: goDashboard }, { label: 'بودجه و اعتبارات' }],
        };
      case 'actions':
        return {
          title: 'اقدامات و پیگیری‌ها',
          breadcrumbs: [
            { label: 'داشبورد', onClick: goDashboard },
            { label: 'اقدامات و پیگیری‌ها' },
          ],
        };
      case 'documents':
        return {
          title: 'اسناد و مکاتبات',
          breadcrumbs: [{ label: 'داشبورد', onClick: goDashboard }, { label: 'اسناد و مکاتبات' }],
        };
      case 'reports':
        return {
          title: 'گزارش‌ها',
          subtitle: current.reportType ? REPORT_TITLES[current.reportType] : undefined,
          breadcrumbs: [{ label: 'داشبورد', onClick: goDashboard }, { label: 'گزارش‌ها' }],
        };
      case 'support':
        return {
          title:
            current.supportTab === 'guide'
              ? 'راهنمای نرم‌افزار و شرح بخش‌ها'
              : 'تنظیمات',
          breadcrumbs: [
            { label: 'داشبورد', onClick: goDashboard },
            { label: current.supportTab === 'guide' ? 'راهنما' : 'تنظیمات' },
          ],
        };
      default:
        return { title: 'دفتر فنی اداره گلزار شهدا' };
    }
  }, [current, store.projects, navigate]);

  const topBackLayer = useTopBackLayerInfo();
  const backTooltip = useMemo(() => {
    if (topBackLayer.hasLayer && topBackLayer.label) {
      return topBackLayer.label;
    }
    return `بازگشت به ${getParentLabel(historyStack)}`;
  }, [historyStack, topBackLayer.hasLayer, topBackLayer.label]);

  const handleClosePreUpdatePrompt = useCallback(() => {
    updater.dismissPreUpdatePrompt();
    setDismissUpdateBanner(true);
  }, [updater]);

  const preUpdateModalOpen = Boolean(
    updater.updatePromptOpen && updater.needRefresh && updater.remoteVersion && updater.remoteBuildId
  );
  const postUpdateModalOpen = Boolean(
    updater.updateCompletedNotice && updater.updateCompletedNotice.notes.length > 0
  );

  useModalLayer(
    preUpdateModalOpen && updater.status !== 'updating',
    handleClosePreUpdatePrompt,
    'بستن پنجره به‌روزرسانی'
  );
  useModalLayer(
    postUpdateModalOpen,
    () => updater.dismissUpdateNotice(),
    'بستن پیام تکمیل به‌روزرسانی'
  );

  useEffect(() => {
    if (!preUpdateModalOpen && !postUpdateModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (preUpdateModalOpen && updater.status !== 'updating') {
        handleClosePreUpdatePrompt();
      } else if (postUpdateModalOpen) {
        updater.dismissUpdateNotice();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClosePreUpdatePrompt, postUpdateModalOpen, preUpdateModalOpen, updater]);

  if (showSplash) {
    return (
      <SplashIntro
        logoUrl={store.settings.officialLogoDataUrl}
        onComplete={handleSplashComplete}
      />
    );
  }

  if (store.loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] text-sm text-[#5B6573]">
        در حال بارگذاری پایگاه داده محلی...
      </div>
    );
  }

  if (store.error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] p-6">
        <div className="max-w-md rounded-xl border border-[#D8B4B4] bg-[#FFFFFF] p-6 text-center space-y-3">
          <div className="text-sm font-semibold text-[#9E3B3B]">خطا در دسترسی به حافظه محلی</div>
          <p className="text-xs text-[#5B6573]">{store.error}</p>
          <button
            type="button"
            onClick={() => store.refresh()}
            className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs text-[#FAF8F3] cursor-pointer"
          >
            تلاش مجدد
          </button>
        </div>
      </div>
    );
  }

  if (sessionState === 'exited') {
    return (
      <ExitAuthOverlay
        mode="exited"
        settings={store.settings}
        onEnterApp={() => {
          setSessionState('active');
          const initial = createInitialHistoryStack();
          const nextStepId = ++nextStepIdRef.current;
          activeStepIdRef.current = nextStepId;
          browserStepIndexRef.current = 0;
          pendingUiBackCountRef.current = 0;
          historyStackRef.current = initial;
          setHistoryStack(initial);
          syncBrowserHistoryEntry('replace', nextStepId, 0, initial);
        }}
      />
    );
  }

  if (store.settings.auth.enabled && !authUnlocked) {
    return (
      <ExitAuthOverlay
        mode="login"
        settings={store.settings}
        onEnterApp={() => setAuthUnlocked(true)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#263448]">
      <OfflineBanner />

      <AppHeader
        route={current.route}
        pageTitle={headerMeta.title}
        pageSubtitle={headerMeta.subtitle}
        breadcrumbs={headerMeta.breadcrumbs}
        canGoBack={
          topBackLayer.hasLayer ||
          historyStack.length > 1 ||
          (current.route !== 'dashboard' && current.route !== 'home')
        }
        backTooltip={backTooltip}
        officialLogoDataUrl={store.settings.officialLogoDataUrl}
        onBack={handleBack}
        onToggleMobileMenu={() => setMobileMenuOpen((v) => !v)}
        onOpenQuickSearch={() => setCommandPaletteOpen(true)}
        quickBackupSlot={
          <QuickBackupControl
            compact={current.route !== 'dashboard' && current.route !== 'home'}
            busy={instantBackupBusy}
            hasUnexportedChanges={hasUnexportedChanges}
            prefs={autoBackupPrefs}
            storagePersisted={storagePersisted}
            lastFeedback={instantBackupFeedback}
            onTriggerInstantBackup={() => void handleInstantBackup('manual')}
            onUpdatePrefs={updateAutoBackupPrefs}
            onOpenBackupCenter={() => navigate('support', { supportTab: 'backup', mode: 'drill' })}
          />
        }
      />

      {/* Main Approved Shell: Persistent Collapsible Right Sidebar + Active Workspace */}
      <div className="mx-auto flex max-w-[1440px]">
        <SidebarNav
          currentRoute={current.route}
          currentSupportTab={current.supportTab}
          mobileOpen={mobileMenuOpen}
          desktopCollapsed={desktopSidebarCollapsed}
          activeProjectsCount={activeProjectsCount}
          urgentActionsCount={urgentActionsCount}
          golzarImages={store.golzarImages}
          onCloseMobile={() => setMobileMenuOpen(false)}
          onToggleDesktopCollapse={handleToggleDesktopSidebar}
          onNavigate={(r, opts) => navigate(r, { ...opts, mode: 'sidebar' })}
          onOpenGolzarManager={() =>
            navigate('support', { supportTab: 'media', mode: 'drill' })
          }
          onExit={handleRequestExit}
        />

        <main className="min-w-0 flex-1 pb-24">
          {/* Palette-Matched Deferred Update Bar — shown only when user explicitly opens from panel/check without host loop */}
          {updater.needRefresh &&
            !updater.updatePromptOpen &&
            !dismissUpdateBanner &&
            !updater.updateHostBlockedReason && (
            <div className="mx-auto max-w-[1280px] px-4 pt-4 sm:px-6">
              <div
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--app-radius)] border border-[#D5C39E] bg-[#F2EEE6] px-4 py-3 text-xs text-[#243B5A]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CloudDownload className="h-4 w-4 shrink-0 text-[#243B5A]" />
                  <span className="font-medium">
                    نسخه جدید نرم‌افزار
                    {updater.remoteVersion
                      ? ` (${toPersianDigits(updater.remoteVersion)})`
                      : ''}{' '}
                    آماده بررسی و تأیید است — تمامی اطلاعات محلی شما بدون تغییر حفظ می‌شود.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={updater.status === 'updating'}
                    onClick={() => updater.openPreUpdatePrompt()}
                    className="inline-flex min-h-[36px] items-center rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 py-1.5 text-xs font-medium text-[#FAF8F3] transition-colors hover:bg-[#354F73] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                  >
                    {updater.status === 'updating' ? 'در حال به‌روزرسانی...' : 'مشاهده تغییرات و تأیید'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissUpdateBanner(true)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6573] hover:bg-[#FFFFFF] hover:text-[#243B5A] cursor-pointer"
                    aria-label="بستن پیام به‌روزرسانی"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {(current.route === 'dashboard' || current.route === 'home') && (
            <DashboardView
              store={confirmedStore}
              onNavigate={(r) => navigate(r, { mode: 'drill' })}
              onOpenProject={handleOpenProject}
              onSmartOpenAction={(action: ActionItem) => {
                const resolved = resolveSmartDashboardActionTarget(action, {
                  documents: store.documents,
                  projects: store.projects,
                });
                recordSmartNavigationChoice({
                  sourceActionId: action.id,
                  sourceText: `${action.title} ${action.description}`,
                  targetKind: resolved.kind,
                  targetId: resolved.id,
                });
                if (resolved.kind === 'document') {
                  setDocumentFocusTarget({ documentId: resolved.id, nonce: Date.now() });
                  navigate('documents', { subTab: 'archive', mode: 'drill' });
                } else if (resolved.kind === 'project' && resolved.linkedProject) {
                  handleOpenProject(resolved.linkedProject);
                } else {
                  setActionFocusTarget({ actionId: action.id, nonce: Date.now() });
                  navigate('actions', { mode: 'drill' });
                }
              }}
              onOpenDocument={(doc: DocumentItem) => {
                setDocumentFocusTarget({ documentId: doc.id, nonce: Date.now() });
                navigate('documents', { subTab: 'archive', mode: 'drill' });
              }}
              onOpenGolzarManager={() =>
                navigate('support', { supportTab: 'media', mode: 'drill' })
              }
              onOpenReport={(reportType) =>
                navigate('reports', {
                  reportType,
                  reportDisplayMode: 'table',
                  mode: 'drill',
                })
              }
              onOpenHelp={handleOpenHelp}
            />
          )}

          {current.route === 'projects' && (
            <ProjectsView
              store={confirmedStore}
              onOpenProject={handleOpenProject}
              onOpenHelp={handleOpenHelp}
            />
          )}

          {current.route === 'project-detail' && current.projectId && (
            <ProjectDetailView
              projectId={current.projectId}
              store={confirmedStore}
              activeTab={(current.subTab as ProjectDetailTab) ?? 'overview'}
              externalOpenStatementKey={
                statementOpenTarget?.projectId === current.projectId
                  ? statementOpenTarget.nonce
                  : 0
              }
              externalRegisterTarget={activeExternalRegisterTarget}
              onConsumeExternalRegisterTarget={handleConsumeExternalRegisterTarget}
              onTabChange={(tab) => {
                const latest = historyStackRef.current[historyStackRef.current.length - 1];
                navigate('project-detail', {
                  projectId: latest?.projectId ?? current.projectId,
                  subTab: tab,
                  mode: 'drill',
                  scrollToTop: false,
                });
              }}
              onNavigate={(r, opts) => navigate(r, { ...opts, mode: 'drill' })}
            />
          )}

          {current.route === 'budget' && (
            <BudgetView
              store={confirmedStore}
              activeTab={(current.subTab as BudgetSubTab) ?? 'credits'}
              onTabChange={(tab) =>
                navigate('budget', {
                  subTab: tab,
                  mode: 'drill',
                  scrollToTop: false,
                })
              }
              onBack={handleBack}
              onOpenProject={handleOpenProject}
              onOpenHelp={handleOpenHelp}
            />
          )}

          {current.route === 'actions' && (
            <ActionsView
              store={confirmedStore}
              onOpenHelp={handleOpenHelp}
              focusTarget={actionFocusTarget}
              onJumpToDocument={(docId) => {
                setDocumentFocusTarget({ documentId: docId, nonce: Date.now() });
                navigate('documents', { subTab: 'archive', mode: 'drill' });
              }}
              onJumpToProject={(project) => handleOpenProject(project)}
            />
          )}

          {current.route === 'documents' && (
            <DocumentsView
              store={confirmedStore}
              activeTab={(current.subTab as DocumentsSectionTab) ?? 'archive'}
              initialTemplateId={current.formTemplateId}
              initialProjectId={current.formProjectId}
              initialStatementId={current.formStatementId}
              openFormNew={current.openFormNew}
              focusDocumentTarget={documentFocusTarget}
              onTabChange={(tab) =>
                navigate('documents', {
                  subTab: tab,
                  mode: 'drill',
                  scrollToTop: false,
                })
              }
              onOpenHelp={handleOpenHelp}
            />
          )}

          {current.route === 'reports' && (
            <ReportsView
              store={confirmedStore}
              initialReportType={current.reportType ?? 'projects'}
              initialDisplayMode={current.reportDisplayMode ?? 'table'}
              onReportTypeChange={(rt) => {
                const latest = historyStackRef.current[historyStackRef.current.length - 1];
                navigate('reports', {
                  reportType: rt,
                  reportDisplayMode: latest?.reportDisplayMode ?? 'table',
                  mode: 'drill',
                  scrollToTop: false,
                });
              }}
              onDisplayModeChange={(mode) => {
                const latest = historyStackRef.current[historyStackRef.current.length - 1];
                navigate('reports', {
                  reportType: latest?.reportType ?? 'projects',
                  reportDisplayMode: mode,
                  mode: 'replace',
                  scrollToTop: false,
                });
              }}
              onOpenHelp={handleOpenHelp}
            />
          )}

          {current.route === 'support' && (
            <SupportView
              store={confirmedStore}
              initialTab={current.supportTab ?? 'settings'}
              initialHelpSection={current.helpSection ?? null}
              onTabChange={(tab) => {
                const latest = historyStackRef.current[historyStackRef.current.length - 1];
                const isGuideTransition = tab === 'guide' || latest?.supportTab === 'guide';
                navigate('support', {
                  supportTab: tab,
                  helpSection: tab === 'guide' ? latest?.helpSection ?? null : null,
                  mode: 'drill',
                  scrollToTop: isGuideTransition,
                });
              }}
              onHelpSectionChange={(sec) =>
                navigate('support', {
                  supportTab: 'guide',
                  helpSection: sec,
                  mode: 'replace',
                  scrollToTop: false,
                })
              }
            />
          )}
        </main>
      </div>

      {/* Mobile & Android Ergonomic Bottom Navigation Bar */}
      <MobileBottomNav
        currentRoute={current.route}
        mobileMenuOpen={mobileMenuOpen}
        urgentActionsCount={urgentActionsCount}
        onNavigate={(r) => {
          setMobileMenuOpen(false);
          navigate(r, { mode: 'sidebar' });
        }}
        onOpenMoreMenu={() => setMobileMenuOpen((v) => !v)}
      />

      {/* Global Quick Search / Command Palette (Ctrl+K) */}
      <CommandPaletteModal
        open={commandPaletteOpen}
        store={store}
        currentProjectId={current.route === 'project-detail' ? current.projectId : undefined}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigate={(r, opts) => navigate(r, { ...opts, mode: opts?.mode ?? 'drill' })}
        onOpenProject={handleOpenProject}
        onOpenProjectDestination={(project, target) => {
          const nonce = Math.max(Date.now(), registerTargetNonceRef.current + 1);
          registerTargetNonceRef.current = nonce;
          setProjectRegisterTarget({ projectId: project.id, target, nonce });
          handleOpenProject(project, {
            preserveRegisterTarget: true,
            subTab:
              target.register === 'minutes'
                ? 'minutes'
                : target.register === 'stages'
                  ? 'stages'
                  : target.register === 'contracts'
                    ? 'contracts'
                    : target.register === 'actions'
                      ? 'actions'
                      : target.register === 'correspondence'
                        ? target.docMode === 'attachments'
                          ? 'attachments'
                          : 'correspondence'
                        : target.register === 'work-orders'
                          ? 'cost-control'
                          : 'control-hub',
            openStatementCreator: target.openStatementCreator,
          });
        }}
      />

      {/* Centered Bottom Scroll-to-Top Button (activates after 420px scroll) */}
      <ScrollToTopButton threshold={420} />

      {/* Verified Local IndexedDB Save Feedback Toast */}
      {store.toast && (
        <div
          role="status"
          aria-live="polite"
          className={`app-overlay-elevation fixed bottom-[76px] left-4 z-40 flex max-w-sm items-start gap-2.5 rounded-[var(--app-radius-inner)] border px-4 py-3 text-xs ${
            store.toast.tone === 'success'
              ? 'border-[#C6D5C4] bg-[#FFFFFF] text-[#263448]'
              : 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
          }`}
        >
          {store.toast.tone === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3D6B59]" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#9E3B3B]" />
          )}
          <div className="min-w-0 flex-1">
            <div className="font-medium">{store.toast.message}</div>
            <div className="mt-0.5 text-[11px] tabular-nums text-[#788290]">
              ثبت محلی: {formatJalaliDateTime(store.toast.savedAt)}
            </div>
          </div>
          <button
            type="button"
            onClick={store.dismissToast}
            className="text-[#788290] hover:text-[#243B5A] cursor-pointer"
            aria-label="بستن اعلان"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Explicit Pre-Update Confirmation Window — visible on Home & all routes BEFORE applying */}
      {updater.updatePromptOpen &&
        updater.needRefresh &&
        updater.remoteVersion &&
        updater.remoteBuildId && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pre-update-confirm-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#243B5A]/40 p-4"
          >
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[var(--app-radius)] border border-[#D5C39E] bg-[#FFFFFF] p-6 space-y-4 shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#243B5A] text-[#FAF8F3]">
                    <CloudDownload className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="text-[11px] font-semibold text-[#9A742B]">
                      نسخه جدید آماده نصب و فعال‌سازی
                    </div>
                    <h3
                      id="pre-update-confirm-title"
                      className="text-base font-bold text-[#243B5A]"
                    >
                      تأیید پیش از به‌روزرسانی نرم‌افزار
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (updater.status === 'updating') {
                      void updater.cancelUpdate();
                    } else {
                      handleClosePreUpdatePrompt();
                    }
                  }}
                  aria-label="بستن پنجره تأیید به‌روزرسانی"
                  title="بستن پنجره"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] text-[#5B6573] transition-colors hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2 rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-4 py-3 text-xs text-[#263448]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#5B6573]">شماره نسخه جدید:</span>
                  <span className="font-bold tabular-nums text-[#243B5A]">
                    {toPersianDigits(updater.remoteVersion)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#5B6573]">شناسه ساخت جدید (Build ID):</span>
                  <code dir="ltr" className="rounded bg-[#FFFFFF] border border-[#E2DDD2] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#243B5A]">
                    {updater.remoteBuildId}
                  </code>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#5B6573]">تاریخ و ساعت ساخت:</span>
                  <span className="font-medium tabular-nums text-[#243B5A]">
                    {updater.remoteBuiltAt
                      ? formatJalaliDateTime(updater.remoteBuiltAt)
                      : 'ثبت‌شده در فایل نسخه'}
                  </span>
                </div>
                <div className="border-t border-[#E5E0D5] pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#5B6573]">نسخه و ساخت فعلی این دستگاه:</span>
                  <span className="tabular-nums text-[#263448]">
                    نسخه {toPersianDigits(updater.currentVersion)} ·{' '}
                    <code dir="ltr" className="font-mono">{updater.currentBuildId}</code>
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-[#243B5A]">
                  فهرست کامل تغییرات نسخه جدید:
                </div>
                {updater.remoteNotes.length > 0 ? (
                  <ul className="max-h-52 overflow-y-auto space-y-1.5 rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-3.5 text-xs leading-6 text-[#263448] list-disc pr-6">
                    {updater.remoteNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] px-3.5 py-2.5 text-xs text-[#5B6573]">
                    توضیح تغییراتی در فایل نسخه ثبت نشده است.
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <p className="text-[11px] leading-5 text-[#3D6B59]">
                  تمامی اطلاعات محلی (IndexedDB)، پرونده‌ها، صورت‌وضعیت‌ها و پیوست‌های شما بدون تغییر حفظ می‌شوند.
                </p>
                <p className="text-[11px] leading-5 text-[#5B6573]">
                  با زدن «فعلاً انجام نشود (بستن پنجره)» یا علامت ×، هیچ تغییری رخ نمی‌دهد و نرم‌افزار روی نسخه فعلی باقی می‌ماند.
                </p>
              </div>

              {!updateNetworkGuard.canTriggerUpdate && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#D8B4B4] bg-[#FBF1F1] px-3.5 py-2.5 text-xs leading-5 text-[#9E3B3B]"
                >
                  <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#9E3B3B]" />
                  <div>
                    <div className="font-semibold">{updateNetworkGuard.disabledReason}</div>
                    <div className="mt-0.5 text-[11px] text-[#7A2D2D]">
                      {updateNetworkGuard.detailedMessage}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (updater.status === 'updating') {
                      void updater.cancelUpdate();
                    } else {
                      handleClosePreUpdatePrompt();
                    }
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#263448] transition-colors hover:bg-[#FAF8F3] cursor-pointer"
                >
                  {updater.status === 'updating' ? 'لغو به‌روزرسانی' : 'فعلاً انجام نشود (بستن پنجره)'}
                </button>
                <button
                  type="button"
                  disabled={updater.status === 'updating' || !updateNetworkGuard.canTriggerUpdate}
                  title={updateNetworkGuard.disabledReason ?? undefined}
                  onClick={() => void updater.confirmAndApplyUpdate()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] transition-colors hover:bg-[#354F73] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                >
                  {!updateNetworkGuard.canTriggerUpdate ? (
                    <WifiOff className="h-4 w-4" />
                  ) : (
                    <CloudDownload className="h-4 w-4" />
                  )}
                  <span>
                    {updater.status === 'updating'
                      ? 'در حال اعمال به‌روزرسانی...'
                      : 'تأیید و اجرای به‌روزرسانی'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Non-Blocking Floating Update Progress Card — lets user keep working seamlessly */}
      {(updater.status === 'checking' || updater.status === 'updating') &&
        !updater.updatePromptOpen && (
          <div
            role="status"
            aria-live="polite"
            className="animate-modal-in app-overlay-elevation fixed bottom-[76px] right-4 z-40 w-[min(350px,calc(100vw-2rem))] rounded-xl border border-[#CAD6E6] bg-[#FFFFFF]/95 p-3.5 backdrop-blur-sm space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#243B5A]">
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#243B5A]" />
                <span>
                  {updater.status === 'updating'
                    ? 'در حال به‌روزرسانی نرم‌افزار...'
                    : 'در حال بررسی نسخه جدید...'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void updater.cancelUpdate()}
                className="inline-flex items-center gap-1 rounded-md border border-[#D8B4B4] bg-[#FBF1F1] px-2 py-0.5 text-[11px] font-medium text-[#9E3B3B] transition-colors hover:bg-[#F5E1E1] cursor-pointer"
              >
                <X className="h-3 w-3" />
                <span>لغو</span>
              </button>
            </div>
            <div
              role="progressbar"
              aria-label="پیشرفت عملیات به‌روزرسانی"
              className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5EBF2]"
            >
              <div className="animate-update-progress h-full w-2/5 rounded-full bg-[#243B5A]" />
            </div>
            <p className="text-[11px] leading-5 text-[#5B6573]">
              {updater.updateProgressText ||
                updater.retryStatusText ||
                'در حال بررسی آخرین تغییرات از گیت‌هاب؛ می‌توانید به کار خود ادامه دهید.'}
            </p>
          </div>
        )}

      {/* Post-Update Confirmation Window — shown ONLY after genuine activation with full approved changelog */}
      {updater.updateCompletedNotice && updater.updateCompletedNotice.notes.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="post-update-notice-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#243B5A]/35 p-4"
        >
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[var(--app-radius)] border border-[#D5C39E] bg-[#FFFFFF] p-6 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#243B5A] text-[#FAF8F3]">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-semibold text-[#9A742B]">
                    توجه به به‌روزرسانی نرم‌افزار
                  </div>
                  <h3
                    id="post-update-notice-title"
                    className="text-base font-bold text-[#243B5A]"
                  >
                    نرم‌افزار شما با موفقیت به‌روزرسانی شد
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => updater.dismissUpdateNotice()}
                aria-label="بستن پیام تکمیل به‌روزرسانی"
                title="بستن پنجره"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] text-[#5B6573] transition-colors hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-4 py-3 text-xs text-[#263448]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#5B6573]">نسخه فعال‌شده:</span>
                <span className="font-bold tabular-nums text-[#243B5A]">
                  {toPersianDigits(updater.updateCompletedNotice.version)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#5B6573]">شناسه ساخت فعال‌شده (Build ID):</span>
                <code dir="ltr" className="rounded bg-[#FFFFFF] border border-[#E2DDD2] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#243B5A]">
                  {updater.updateCompletedNotice.buildId}
                </code>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#5B6573]">زمان واقعی تکمیل به‌روزرسانی:</span>
                <span className="font-semibold tabular-nums text-[#243B5A]">
                  {formatJalaliDateTime(updater.updateCompletedNotice.updatedAt)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-[#243B5A]">
                فهرست تغییرات اعمال‌شده در این نسخه:
              </div>
              <ul className="max-h-52 overflow-y-auto space-y-1.5 rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-3.5 text-xs leading-6 text-[#263448] list-disc pr-6">
                {updater.updateCompletedNotice.notes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>

            <p className="text-xs leading-6 text-[#5B6573]">
              تمامی پرونده‌ها، صورت‌وضعیت‌ها، بودجه‌ها، تصاویر و اطلاعات محلی شما بدون تغییر حفظ شده‌اند.
            </p>

            <div className="flex items-center justify-end pt-1">
              <button
                type="button"
                onClick={() => updater.dismissUpdateNotice()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] transition-colors hover:bg-[#354F73] cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>تأیید (متوجه شدم)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Instant JSON + Excel Backup Feedback Toast */}
      {instantBackupFeedback && (
        <div
          role="status"
          aria-live="polite"
          className={`app-overlay-elevation fixed bottom-[136px] left-4 z-40 flex max-w-md items-start gap-2.5 rounded-[var(--app-radius-inner)] border px-4 py-3 text-xs ${
            instantBackupFeedback.tone === 'success'
              ? 'border-[#B9CBBF] bg-[#F2F7F4] text-[#1E4D38]'
              : 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
          }`}
        >
          {instantBackupFeedback.tone === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2D6A4F]" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#9E3B3B]" />
          )}
          <div className="min-w-0 flex-1 whitespace-pre-line break-words font-medium leading-5">
            {instantBackupFeedback.message}
          </div>
          <button
            type="button"
            onClick={() => setInstantBackupFeedback(null)}
            className="text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
            aria-label="بستن اعلان پشتیبان"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Safe Verified Workspace Exit Dialog (Flush + Two-Generation Backup + JSON/Excel Export Before Exit) */}
      <SafeExitDialog
        open={confirmExitOpen}
        phase={safeExitPhase}
        hasUnsavedChanges={store.hasUnsavedChanges}
        backupResult={safeExitResult}
        exportedFiles={safeExitExportResult}
        autoExportOnExit={autoBackupPrefs.autoDownloadOnExit}
        onToggleAutoExportOnExit={(next) => updateAutoBackupPrefs({ autoDownloadOnExit: next })}
        errorMessage={safeExitError}
        isDesktop={detectRuntimePlatform() === 'electron'}
        onStartSafeExit={() => void handleStartSafeExit()}
        onFinalizeExit={performExit}
        onQuitDesktopWindow={() => void handleQuitDesktopWindow()}
        onReturnToApp={handleReturnFromSafeExit}
      />

      {/* Global Dead-Center Viewport Confirmation Dialog */}
      <GlobalConfirmHost />
    </div>
  );
}
