import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Building2,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ClipboardList,
  Download,
  ExternalLink,
  FileDown,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HelpCircle,
  History,
  KeyRound,
  Lock,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { AppearanceConfig, StatementSignatoryDefaults } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_PROCESS_TEMPLATES,
  MASTER_STAGE_CATALOG,
} from '../../db/seedData';
import { DEFAULT_STATEMENT_SIGNATORY_DEFAULTS } from '../../utils/officialStatementForm';
import { LOCAL_APP_VERSION, useAppUpdater } from '../../utils/appUpdater';
import { createFullZipBackup, restoreFullZipBackup } from '../../utils/backupSync';
import {
  exportToExcelXlsx,
  exportToJson,
  exportToPdfFile,
  exportToWordDocx,
} from '../../utils/exportEngine';
import {
  buildSystemDailyReportPayload,
  SYSTEM_CHANGE_LOG_ENTRIES,
  TODAY_VERIFICATION_SUMMARY,
} from '../../utils/systemChangeLog';
import { formatJalaliDateTime, toPersianDigits } from '../../utils/format';
import {
  detectRuntimePlatform,
  getPlatformDisplayLabel,
  openSavedDesktopFile,
  revealSavedDesktopFile,
  SaveFileOutcome,
} from '../../utils/platformBridge';
import { useOnlineStatus } from '../../hooks/usePWAInstall';
import {
  applyAppearanceToDocument,
  resolveAppearance,
  THEME_PRESETS,
} from '../../utils/themeEngine';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import { runWithConfirmBypass } from '../../utils/globalConfirm';
import { PeopleManager } from './PeopleManager';
import { MediaManagerView } from './MediaManagerView';
import { JsonExportWindow, JsonImportWindow } from './JsonTransferWindows';
import { HelpCenterView } from '../help/HelpCenterView';
import { HelpSectionId } from '../help/helpContent';
import { AppearanceSettingsPanel } from './AppearanceSettingsPanel';
import { AppUpdatePanel } from './AppUpdatePanel';
import { NativeInstallerActions } from './NativeInstallerActions';
import { StorageLocationPanel } from './StorageLocationPanel';
import { DataCleanupPanel } from './DataCleanupPanel';
import { DualBackupFolderManager } from './DualBackupFolderManager';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { UnifiedReportExportMenu } from '../common/UnifiedReportExportMenu';

export type SupportTab = 'settings' | 'media' | 'transfer' | 'backup' | 'people' | 'guide';

const PROJECT_PROCESS_TYPES = ['عمرانی', 'بهسازی', 'مرمت', 'فرهنگی'] as const;

interface SupportViewProps {
  store: AppStore;
  initialTab?: SupportTab;
  initialHelpSection?: HelpSectionId | null;
  onTabChange?: (tab: SupportTab) => void;
  onHelpSectionChange?: (section: HelpSectionId | null) => void;
}

interface SettingsAccordionProps {
  id: string;
  title: React.ReactNode;
  summary?: React.ReactNode;
  icon: React.ReactNode;
  actionLabelCollapsed?: string;
  actionLabelExpanded?: string;
  expanded?: boolean;
  onToggle?: () => void;
  children: React.ReactNode;
}

const SettingsAccordion: React.FC<SettingsAccordionProps> = ({
  id,
  title,
  summary,
  icon,
  actionLabelCollapsed = 'مشاهده و تنظیم',
  actionLabelExpanded = 'بستن',
  expanded: controlledExpanded,
  onToggle,
  children,
}) => {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const handleToggle = () => {
    if (onToggle) onToggle();
    else setInternalExpanded((prev) => !prev);
  };

  const triggerId = `${id}-trigger`;
  const panelId = `${id}-panel`;

  return (
    <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] overflow-hidden">
      <button
        type="button"
        id={triggerId}
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onClick={handleToggle}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-right transition-colors hover:bg-[#FAF8F3] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#243B5A] cursor-pointer"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          {icon}
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-2">{title}</div>
            {summary && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6573]">{summary}</div>}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-xs font-medium text-[#243B5A] whitespace-nowrap">
          <span className="hidden sm:inline">
            {isExpanded ? actionLabelExpanded : actionLabelCollapsed}
          </span>
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-200 ${
              isExpanded ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {isExpanded && (
        <div
          id={panelId}
          role="region"
          aria-labelledby={triggerId}
          className="border-t border-[#E8E5DE] p-5"
        >
          {children}
        </div>
      )}
    </div>
  );
};

export const SupportView: React.FC<SupportViewProps> = ({
  store,
  initialTab = 'settings',
  initialHelpSection = null,
  onTabChange,
  onHelpSectionChange,
}) => {
  const updater = useAppUpdater();
  const isOnline = useOnlineStatus();
  const platformLabel = getPlatformDisplayLabel(detectRuntimePlatform());
  const activeAppVersion = updater.currentVersion || LOCAL_APP_VERSION;

  const [tab, setTab] = useState<SupportTab>(initialTab);
  const [deviceName, setDeviceName] = useState(store.settings.deviceName);
  const [orgName, setOrgName] = useState(store.settings.letterhead.organizationName);
  const [unitName, setUnitName] = useState(store.settings.letterhead.unitName);
  const [subtitle, setSubtitle] = useState(store.settings.letterhead.subtitle);
  const [authEnabled, setAuthEnabled] = useState(store.settings.auth.enabled);
  const [selectedProcessType, setSelectedProcessType] = useState<string>('عمرانی');
  const [processTemplates, setProcessTemplates] = useState(store.settings.processTemplates);
  const [stagesAccordionOpen, setStagesAccordionOpen] = useState(false);
  const [identityAccordionOpen, setIdentityAccordionOpen] = useState(false);
  const [authAccordionOpen, setAuthAccordionOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceConfig>(() =>
    resolveAppearance(store.settings.appearance)
  );
  const [statementDefaults, setStatementDefaults] = useState<StatementSignatoryDefaults>(() => ({
    ...DEFAULT_STATEMENT_SIGNATORY_DEFAULTS,
    ...(store.settings.statementDefaults ?? {}),
  }));

  const [openExportWindow, setOpenExportWindow] = useState(false);
  const [openImportWindow, setOpenImportWindow] = useState(false);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmClearSamples, setConfirmClearSamples] = useState(false);
  const [rollbackTargetId, setRollbackTargetId] = useState<string | null>(null);
  const [zipBackupBusy, setZipBackupBusy] = useState(false);
  const [zipBackupResult, setZipBackupResult] = useState<{
    filename: string;
    savedPath?: string;
    method: SaveFileOutcome['method'];
    createdAt: string;
    locationLabel: string;
  } | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const savedAppearanceRef = useRef(store.settings.appearance);
  savedAppearanceRef.current = store.settings.appearance;

  // Live preview of appearance changes immediately across the entire application
  useEffect(() => {
    applyAppearanceToDocument(appearance);
  }, [appearance]);

  // Restore persisted theme if the user navigates away without saving preview changes
  useEffect(() => {
    return () => {
      applyAppearanceToDocument(savedAppearanceRef.current);
    };
  }, []);

  const handleSaveAppearanceNow = async (nextAppearance: AppearanceConfig) => {
    const resolved = resolveAppearance(nextAppearance);
    setAppearance(resolved);
    await store.saveSettings({
      ...store.settings,
      appearance: resolved,
    });
    setNotice('پالت رنگی و تنظیمات ظاهری با موفقیت روی کل نرم‌افزار ذخیره شد.');
    setError('');
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await store.saveSettings({
      ...store.settings,
      deviceName: deviceName.trim() || store.settings.deviceName,
      auth: {
        ...store.settings.auth,
        enabled: authEnabled,
      },
      letterhead: {
        ...store.settings.letterhead,
        organizationName: orgName.trim(),
        unitName: unitName.trim(),
        subtitle: subtitle.trim(),
      },
      statementDefaults,
      processTemplates,
      appearance: resolveAppearance(appearance),
    });
    setNotice('تنظیمات ظاهری، سازمانی، امضاکنندگان فرم و الگوی مراحل با موفقیت در حافظه محلی دستگاه ذخیره شد.');
    setError('');
  };

  const handleResetAppearance = async () => {
    const resetVal = { ...DEFAULT_APPEARANCE };
    setAppearance(resetVal);
    await store.saveSettings({
      ...store.settings,
      appearance: resetVal,
    });
    setNotice('ظاهر نرم‌افزار به پالت پیش‌فرض سرمه‌ای و طلایی بازگردانده شد.');
  };

  const toggleStageInTemplate = (type: string, stageKey: string) => {
    const current = new Set(processTemplates[type] ?? []);
    if (current.has(stageKey)) current.delete(stageKey);
    else current.add(stageKey);
    setProcessTemplates((prev) => ({
      ...prev,
      [type]: Array.from(current),
    }));
  };

  const selectAllStagesForType = (type: string) => {
    setProcessTemplates((prev) => ({
      ...prev,
      [type]: MASTER_STAGE_CATALOG.map((st) => st.key),
    }));
  };

  const resetStagesForType = (type: string) => {
    const fallback = DEFAULT_PROCESS_TEMPLATES[type] ?? MASTER_STAGE_CATALOG.map((st) => st.key);
    setProcessTemplates((prev) => ({
      ...prev,
      [type]: [...fallback],
    }));
  };

  const handleFullBackup = async () => {
    setError('');
    setNotice('');
    setZipBackupBusy(true);
    try {
      const outcome = await createFullZipBackup(store.settings.deviceId, store.settings.deviceName);
      if (outcome.cancelled) return;
      if (!outcome.ok) {
        setError(outcome.error || 'ایجاد یا ذخیره فایل پشتیبان کامل زیپ با خطا مواجه شد.');
        return;
      }
      const now = new Date().toISOString();
      await store.saveSettings({
        ...store.settings,
        lastBackupAt: now,
      });

      const locationLabel =
        outcome.savedPath
          ? outcome.savedPath
          : outcome.method === 'android-native'
            ? 'حافظه داخلی دستگاه — پوشه Documents/DaftarFaniGolzar'
            : 'پوشه دانلودهای مرورگر (Downloads)';

      setZipBackupResult({
        filename: outcome.filename,
        savedPath: outcome.savedPath,
        method: outcome.method,
        createdAt: now,
        locationLabel,
      });

      setNotice(
        `فایل پشتیبان کامل زیپ (${outcome.filename}) با موفقیت تولید و در «${locationLabel}» ذخیره شد.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تولید فایل پشتیبان کامل زیپ با خطا مواجه شد.'
      );
    } finally {
      setZipBackupBusy(false);
    }
  };

  const handleRestoreZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    try {
      const res = await restoreFullZipBackup(file, store.settings.deviceId);
      await store.refresh();
      setNotice(
        `بازیابی کامل با موفقیت انجام شد (${toPersianDigits(res.restoredCounts.projects)} پروژه، ${toPersianDigits(res.restoredCounts.documents)} سند، ${toPersianDigits(res.restoredCounts.attachments)} پیوست، ${toPersianDigits(res.restoredCounts.images ?? 0)} تصویر). یک نقطه بازگشت خودکار ذخیره شد.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بازیابی نسخه پشتیبان');
    } finally {
      e.target.value = '';
    }
  };

  const updateStateLabel =
    updater.status === 'update-available'
      ? `نسخه جدید ${toPersianDigits(updater.remoteVersion || '')} در دسترس`
      : updater.status === 'up-to-date'
        ? 'به‌روز'
        : isOnline
          ? 'متصل'
          : 'آفلاین';

  const activeStageCountForSelected = (processTemplates[selectedProcessType] ?? []).length;
  const resolvedAppearance = resolveAppearance(appearance);
  const activePaletteName =
    THEME_PRESETS.find(
      (p) =>
        p.primaryColor.toUpperCase() === resolvedAppearance.primaryColor.toUpperCase() &&
        p.canvasColor.toUpperCase() === resolvedAppearance.canvasColor.toUpperCase() &&
        p.cardSurface.toUpperCase() === resolvedAppearance.cardSurface.toUpperCase()
    )?.name ?? 'پالت رنگی سفارشی';

  return (
    <div className="animate-page-in mx-auto max-w-[1320px] space-y-5 px-3.5 py-4 sm:px-6">
      {/* Unified Support Header with Top-Left Corner App Version Readout */}
      <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] px-5 py-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-bold text-[#243B5A]">
              {tab === 'guide' ? 'مرکز راهنما و پشتیبانی سامانه' : 'پشتیبانی، تنظیمات و نگهداری سامانه'}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6573]">
              <span>{platformLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                آخرین پشتیبان:{' '}
                {store.settings.lastBackupAt
                  ? formatJalaliDateTime(store.settings.lastBackupAt)
                  : 'ثبت نشده'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {toPersianDigits(store.people.length)} شخص و امضا
              </span>
            </div>
          </div>

          {/* Corner Active Version & Runtime Status Readout */}
          <button
            type="button"
            onClick={() => {
              if (tab !== 'settings') {
                setTab('settings');
                setNotice('');
                setError('');
                onTabChange?.('settings');
              }
            }}
            title="مشاهده وضعیت نسخه و به‌روزرسانی نرم‌افزار"
            className="shrink-0 text-left border-r border-[#E8E5DE] pr-4 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#243B5A] cursor-pointer"
          >
            <div className="text-[11px] text-[#788290]">نسخه فعلی برنامه</div>
            <div className="mt-0.5 flex items-baseline justify-end gap-2">
              <span className="text-sm font-bold tabular-nums text-[#243B5A]">
                {toPersianDigits(activeAppVersion)}
              </span>
              <span aria-hidden="true" className="text-[#C8C2B6]">
                /
              </span>
              <span
                className={`text-[11px] font-medium whitespace-nowrap ${
                  updater.status === 'update-available'
                    ? 'text-[#9A742B]'
                    : isOnline
                      ? 'text-[#3D6B59]'
                      : 'text-[#9E3B3B]'
                }`}
              >
                {updateStateLabel}
              </span>
            </div>
          </button>
        </div>

        {/* Segmented Support Navigation — hidden on Help page so no duplicate top navigation appears */}
        {tab !== 'guide' && (
          <nav
            aria-label="بخش‌های پنل پشتیبانی"
            className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#FAF8F3] p-1.5 border border-[#ECE7DC] sm:grid-cols-3 lg:grid-cols-5"
          >
            {(
              [
                { key: 'settings', label: 'تنظیمات و به‌روزرسانی' },
                { key: 'media', label: 'بانک تصاویر و لوگوها' },
                { key: 'transfer', label: 'ورودی و خروجی JSON' },
                { key: 'backup', label: 'پشتیبان و بازیابی (ZIP)' },
                { key: 'people', label: `اشخاص و امضاها (${toPersianDigits(store.people.length)})` },
              ] as Array<{ key: SupportTab; label: string }>
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setTab(t.key);
                  setNotice('');
                  setError('');
                  onTabChange?.(t.key);
                }}
                className={`inline-flex min-h-[40px] items-center justify-center rounded-lg px-3 py-2 text-center text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#243B5A] cursor-pointer ${
                  tab === t.key
                    ? 'bg-[#243B5A] text-[#FAF8F3]'
                    : 'text-[#263448] hover:bg-[#FFFFFF] hover:text-[#243B5A]'
                }`}
              >
                <span className="truncate">{t.label}</span>
              </button>
            ))}
          </nav>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-[#C6D5C4] bg-[#E7ECE6] px-4 py-3 text-xs text-[#263448]"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="shrink-0 rounded-md border border-[#9BB59A] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#2E5746] hover:bg-[#F4F7F3] cursor-pointer"
          >
            تأیید
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-4 py-3 text-xs text-[#9E3B3B]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="shrink-0 rounded-md border border-[#D8B4B4] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#9E3B3B] hover:bg-[#FFF5F5] cursor-pointer"
          >
            تأیید
          </button>
        </div>
      )}

      {/* Tab 1: Software Update, Storage Location, Data Cleanup, Multi-Palette Appearance & Org Settings */}
      {tab === 'settings' && (
        <div className="space-y-6">
          {/* Group 1: Kept OUTSIDE <form> so Update/Tools buttons never trigger form focus/scroll jumps */}
          <section className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-bold text-[#5B6573]">
                ۱. وضعیت سامانه، به‌روزرسانی و نگهداری حافظه محلی
              </h3>
            </div>

            <SettingsAccordion
              id="system-update-accordion"
              icon={
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-2xl border border-[#D5C39E] bg-[#F7F3E9]">
                  <img
                    src="./app-icon.png"
                    alt="آیکون رسمی نرم‌افزار دفتر فنی اداره گلزار شهدا"
                    className="h-full w-full object-contain"
                  />
                </div>
              }
              title={
                <>
                  <h4 className="text-sm font-bold text-[#243B5A]">
                    نسخه نرم‌افزار و به‌روزرسانی خودکار
                  </h4>
                  <span aria-hidden="true" className="text-xs text-[#C8C2B6]">
                    ·
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-[#243B5A]">
                    نسخه {toPersianDigits(activeAppVersion)}
                  </span>
                </>
              }
              summary={
                <>
                  <span className="inline-flex items-center gap-1">
                    {isOnline ? (
                      <>
                        <Wifi className="h-3.5 w-3.5 text-[#3D6B59]" />
                        <span className="font-medium text-[#3D6B59]">متصل به اینترنت</span>
                      </>
                    ) : (
                      <>
                        <WifiOff className="h-3.5 w-3.5 text-[#9E3B3B]" />
                        <span className="font-medium text-[#9E3B3B]">حالت آفلاین</span>
                      </>
                    )}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums text-[#788290]">
                    آخرین به‌روزرسانی:{' '}
                    {updater.lastUpdateActionAt
                      ? formatJalaliDateTime(updater.lastUpdateActionAt)
                      : 'ثبت نشده'}
                  </span>
                </>
              }
              actionLabelCollapsed="مدیریت به‌روزرسانی"
              actionLabelExpanded="بستن جزئیات"
            >
              <AppUpdatePanel embedded />
            </SettingsAccordion>

            <SettingsAccordion
              id="system-tools-accordion"
              icon={<Wrench className="h-4.5 w-4.5 shrink-0 text-[#B88A2E]" />}
              title={
                <h4 className="text-sm font-bold text-[#243B5A]">
                  نصب‌کننده‌ها، محل ذخیره و پاکسازی اطلاعات
                </h4>
              }
              summary={<span>دریافت نصاب‌های ویندوز/اندروید، مدیریت مسیر ذخیره‌سازی و پاکسازی داده‌ها</span>}
              actionLabelCollapsed="باز کردن بخش‌های نگهداری"
              actionLabelExpanded="بستن"
            >
              <div className="space-y-6">
                <NativeInstallerActions embedded />

                <div className="border-t border-[#E8E5DE] pt-5">
                  <StorageLocationPanel
                    store={store}
                    embedded
                    onNotice={(msg) => {
                      setNotice(msg);
                      if (msg) setError('');
                    }}
                    onError={(msg) => {
                      setError(msg);
                      if (msg) setNotice('');
                    }}
                  />
                </div>

                <div className="border-t border-[#E8E5DE] pt-5">
                  <DataCleanupPanel
                    store={store}
                    embedded
                    onNotice={(msg) => {
                      setNotice(msg);
                      if (msg) setError('');
                    }}
                    onError={(msg) => {
                      setError(msg);
                      if (msg) setNotice('');
                    }}
                  />
                </div>
              </div>
            </SettingsAccordion>

            <SettingsAccordion
              id="system-daily-report-accordion"
              icon={<ClipboardList className="h-4.5 w-4.5 shrink-0 text-[#243B5A]" />}
              title={
                <h4 className="text-sm font-bold text-[#243B5A]">
                  گزارش اقدامات و تغییرات ثبت‌شده سامانه ({toPersianDigits(SYSTEM_CHANGE_LOG_ENTRIES[0]?.dateJalali || '۱۴۰۵/۰۹/۱۸')})
                </h4>
              }
              summary={
                <span>
                  ثبت گزارش فنی و مدیریتی امروز در نسخه {toPersianDigits(activeAppVersion)} با خروجی رسمی Word، Excel، PDF و JSON
                </span>
              }
              actionLabelCollapsed="مشاهده گزارش اقدامات"
              actionLabelExpanded="بستن"
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3.5 py-2.5 text-xs text-[#263448]">
                  <span>
                    تمامی تغییرات و گزارش‌های فنی و مدیریتی امروز ({toPersianDigits(SYSTEM_CHANGE_LOG_ENTRIES[0]?.dateJalali || '۱۴۰۵/۰۹/۱۸')}) در نسخه{' '}
                    <strong className="font-bold text-[#243B5A]">
                      {toPersianDigits(activeAppVersion)}
                    </strong>{' '}
                    (پایگاه داده نسخه {toPersianDigits(4)}) ثبت و در محیط ایزوله آزمایش شده‌اند.
                  </span>
                  <UnifiedReportExportMenu
                    label="خروجی گزارش"
                    menuTitle="دریافت گزارش فنی سامانه"
                    size="sm"
                    variant="primary"
                    align="left"
                    items={[
                      {
                        id: 'pdf',
                        label: 'دریافت گزارش PDF (.pdf)',
                        description: 'نسخه رسمی آماده چاپ و اشتراک‌گذاری A4',
                        icon: <FileDown className="h-3.5 w-3.5" />,
                        tone: 'primary',
                        onClick: async () => {
                          const payload = buildSystemDailyReportPayload(store.settings.letterhead);
                          const outcome = await exportToPdfFile(
                            payload,
                            'gozaresh-eghdamat-samane-1405-09-18'
                          );
                          if (outcome.ok) {
                            setNotice('گزارش فنی و مدیریتی سامانه در قالب PDF ذخیره شد.');
                          } else if (!outcome.cancelled) {
                            setError(outcome.error || 'خروجی PDF گزارش ذخیره نشد.');
                          }
                        },
                      },
                      {
                        id: 'word',
                        label: 'دریافت گزارش Word (.docx)',
                        description: 'گزارش رسمی فنی و مدیریتی با سربرگ',
                        icon: <FileText className="h-3.5 w-3.5" />,
                        tone: 'primary',
                        onClick: async () => {
                          const payload = buildSystemDailyReportPayload(store.settings.letterhead);
                          const outcome = await exportToWordDocx(
                            payload,
                            'gozaresh-eghdamat-samane-1405-09-18.docx'
                          );
                          if (outcome.ok) {
                            setNotice('گزارش فنی و مدیریتی سامانه در قالب Word ذخیره شد.');
                          } else if (!outcome.cancelled) {
                            setError(outcome.error || 'خروجی Word گزارش ذخیره نشد.');
                          }
                        },
                      },
                      {
                        id: 'excel',
                        label: 'دریافت گزارش Excel (.xlsx)',
                        description: 'جدول ساختاریافته تغییرات و سوابق سامانه',
                        icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
                        tone: 'success',
                        onClick: async () => {
                          const payload = buildSystemDailyReportPayload(store.settings.letterhead);
                          const outcome = await exportToExcelXlsx(
                            payload,
                            'gozaresh-eghdamat-samane-1405-09-18'
                          );
                          if (outcome.ok) {
                            setNotice('گزارش فنی و مدیریتی سامانه در قالب Excel ذخیره شد.');
                          } else if (!outcome.cancelled) {
                            setError(outcome.error || 'خروجی Excel گزارش ذخیره نشد.');
                          }
                        },
                      },
                      {
                        id: 'json',
                        label: 'دریافت فایل JSON',
                        description: 'خروجی ساختاریافته سوابق و آزمون‌ها',
                        icon: <FileJson className="h-3.5 w-3.5" />,
                        tone: 'default',
                        onClick: async () => {
                          const payload = buildSystemDailyReportPayload(store.settings.letterhead);
                          const outcome = await exportToJson(
                            payload,
                            'gozaresh-eghdamat-samane-1405-09-18.json'
                          );
                          if (outcome.ok) {
                            setNotice('گزارش فنی و مدیریتی سامانه در قالب JSON ذخیره شد.');
                          } else if (!outcome.cancelled) {
                            setError(outcome.error || 'خروجی JSON گزارش ذخیره نشد.');
                          }
                        },
                      },
                    ]}
                  />
                </div>

                <div className="space-y-2.5">
                  {SYSTEM_CHANGE_LOG_ENTRIES.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-3.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#243B5A]">
                          {toPersianDigits(idx + 1)}. {entry.title}
                        </span>
                        <span className="text-[11px] text-[#5B6573]">
                          {entry.category} · {entry.dateJalali}
                        </span>
                      </div>
                      <p className="text-xs leading-6 text-[#394657]">{entry.details}</p>
                      {entry.reportRef && (
                        <div className="text-[11px] text-[#788290]" dir="ltr">
                          {entry.reportRef}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-[#C6D5C4] bg-[#F4F7F3] p-3.5 space-y-1.5">
                  <div className="text-xs font-bold text-[#2E5746]">
                    نتایج آزمون‌ها و کنترل‌های فنی ثبت‌شده
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-xs leading-6 text-[#263448]">
                    {TODAY_VERIFICATION_SUMMARY.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </SettingsAccordion>
          </section>

          <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* Group 2: Appearance & Organization Identity Accordions */}
          <section className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-bold text-[#5B6573]">
                ۲. ظاهر نرم‌افزار، هویت دستگاه و سربرگ رسمی
              </h3>
            </div>

            <SettingsAccordion
              id="appearance-accordion"
              icon={<Palette className="h-4.5 w-4.5 shrink-0 text-[#B99A62]" />}
              title={
                <h4 className="text-sm font-bold text-[#243B5A]">ظاهر نرم‌افزار و پالت رنگی</h4>
              }
              summary={
                <>
                  <span>پالت فعال کنونی:</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#243B5A]">
                    <span>{activePaletteName}</span>
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span
                        className="h-3 w-3 rounded-full border border-[#D7D2C6]"
                        style={{ backgroundColor: resolvedAppearance.primaryColor }}
                      />
                      <span
                        className="h-3 w-3 rounded-full border border-[#D7D2C6]"
                        style={{ backgroundColor: resolvedAppearance.accentColor }}
                      />
                      <span
                        className="h-3 w-3 rounded-full border border-[#D7D2C6]"
                        style={{ backgroundColor: resolvedAppearance.canvasColor }}
                      />
                    </span>
                  </span>
                </>
              }
              actionLabelCollapsed="تغییر پالت و ظاهر"
              actionLabelExpanded="بستن"
            >
              <AppearanceSettingsPanel
                embedded
                value={appearance}
                savedValue={store.settings.appearance}
                onChange={setAppearance}
                onSaveNow={handleSaveAppearanceNow}
                onReset={handleResetAppearance}
              />
            </SettingsAccordion>

            <SettingsAccordion
              id="identity-accordion"
              expanded={identityAccordionOpen}
              onToggle={() => setIdentityAccordionOpen((prev) => !prev)}
              icon={<Building2 className="h-4.5 w-4.5 shrink-0 text-[#B99A62]" />}
              title={
                <h4 className="text-sm font-bold text-[#243B5A]">
                  هویت دستگاه و سربرگ پیش‌فرض گزارش‌ها و فرم‌ها
                </h4>
              }
              summary={
                <>
                  <span>دستگاه: {deviceName || store.settings.deviceName}</span>
                  {orgName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{orgName}</span>
                    </>
                  )}
                </>
              }
              actionLabelCollapsed="مشاهده و ویرایش"
              actionLabelExpanded="بستن"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[#5B6573]">
                    نام این دستگاه (درج‌شده در فایل خروجی JSON)
                  </label>
                  <input
                    type="text"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#263448] focus:border-[#243B5A] focus:outline-none"
                  />
                  <div className="mt-1 text-[11px] tabular-nums text-[#788290]">
                    شناسه محلی دستگاه: {store.settings.deviceId}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#5B6573]">عنوان سازمان در سربرگ</label>
                  <input
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#263448] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#5B6573]">واحد / اداره</label>
                  <input
                    type="text"
                    value={unitName}
                    onChange={(e) => setUnitName(e.target.value)}
                    className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#263448] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#5B6573]">زیرعنوان سربرگ</label>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#263448] focus:border-[#243B5A] focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-5 border-t border-[#E8E5DE] pt-4 space-y-3">
                <div className="text-xs font-semibold text-[#243B5A]">
                  سمت‌ها و امضاکنندگان پیش‌فرض فرم ۸بخشی رسیدگی به صورت‌وضعیت
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(
                    [
                      { key: 'ceoFullName', label: 'نام و نام خانوادگی مدیرعامل' },
                      { key: 'ceoRoleTitle', label: 'عنوان سمت مدیرعامل' },
                      { key: 'managementManagerTitle', label: 'عنوان مدیریت اداره گلزار شهدا' },
                      { key: 'officeChiefTitle', label: 'عنوان رئیس دفتر مدیریت سازمان' },
                      { key: 'hseChiefTitle', label: 'عنوان سرپرست اداره HSE' },
                      { key: 'planningDeputyTitle', label: 'عنوان معاون برنامه‌ریزی و سرمایه انسانی' },
                      { key: 'budgetChiefTitle', label: 'عنوان رئیس امور بودجه و اعتبارات' },
                      { key: 'financeDeputyTitle', label: 'عنوان معاون مالی و اقتصادی' },
                      { key: 'accountingOfficerTitle', label: 'عنوان مسئول امور رسیدگی اسناد' },
                    ] as Array<{ key: keyof StatementSignatoryDefaults; label: string }>
                  ).map((item) => (
                    <div key={item.key}>
                      <label className="mb-1 block text-[11px] text-[#5B6573]">{item.label}</label>
                      <input
                        type="text"
                        value={statementDefaults[item.key]}
                        onChange={(e) =>
                          setStatementDefaults((prev) => ({
                            ...prev,
                            [item.key]: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </SettingsAccordion>
          </section>

          {/* Group 3: Project Process 18-Stage Accordion & Advanced Settings */}
          <section className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-bold text-[#5B6573]">
                ۳. الگوی مراحل اجرایی پروژه‌ها و تنظیمات ورود
              </h3>
            </div>

            <SettingsAccordion
              id="stages-accordion"
              expanded={stagesAccordionOpen}
              onToggle={() => setStagesAccordionOpen((prev) => !prev)}
              icon={<SlidersHorizontal className="h-4 w-4 shrink-0 text-[#B99A62]" />}
              title={
                <h4 className="text-sm font-semibold text-[#243B5A]">
                  الگوی مراحل ۱۸گانه اجرای پروژه بر اساس نوع پروژه
                </h4>
              }
              summary={
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                  {PROJECT_PROCESS_TYPES.map((type, idx) => (
                    <React.Fragment key={type}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span>
                        {type}: {toPersianDigits((processTemplates[type] ?? []).length)} از{' '}
                        {toPersianDigits(MASTER_STAGE_CATALOG.length)}
                      </span>
                    </React.Fragment>
                  ))}
                </span>
              }
              actionLabelCollapsed="مشاهده و ویرایش ۱۸ مرحله"
              actionLabelExpanded="بستن فهرست"
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] p-1">
                    {PROJECT_PROCESS_TYPES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setSelectedProcessType(t)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                          selectedProcessType === t
                            ? 'bg-[#243B5A] text-[#FAF8F3]'
                            : 'text-[#263448] hover:bg-[#FFFFFF]'
                        }`}
                      >
                        {t} ({toPersianDigits((processTemplates[t] ?? []).length)})
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs tabular-nums text-[#5B6573]">
                      {toPersianDigits(activeStageCountForSelected)} از{' '}
                      {toPersianDigits(MASTER_STAGE_CATALOG.length)} مرحله فعال
                    </span>
                    <span aria-hidden="true" className="text-[#D7D2C6]">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => selectAllStagesForType(selectedProcessType)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#243B5A] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      <span>انتخاب همه</span>
                    </button>
                    <span aria-hidden="true" className="text-[#D7D2C6]">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => resetStagesForType(selectedProcessType)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#5B6573] hover:text-[#243B5A] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>پیش‌فرض این نوع</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {MASTER_STAGE_CATALOG.map((st, idx) => {
                    const checked = (processTemplates[selectedProcessType] ?? []).includes(st.key);
                    return (
                      <label
                        key={st.key}
                        className={`flex min-h-[42px] items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors cursor-pointer ${
                          checked
                            ? 'border-[#243B5A]/30 bg-[#FAF8F3] text-[#243B5A] font-medium'
                            : 'border-[#E8E5DE] bg-[#FFFFFF] text-[#5B6573] hover:bg-[#FAF8F3]/60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleStageInTemplate(selectedProcessType, st.key)}
                          className="h-4 w-4 shrink-0 accent-[#243B5A]"
                        />
                        <span className="tabular-nums">
                          {toPersianDigits(idx + 1)}. {st.title}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </SettingsAccordion>

            <SettingsAccordion
              id="auth-accordion"
              expanded={authAccordionOpen}
              onToggle={() => setAuthAccordionOpen((prev) => !prev)}
              icon={<KeyRound className="h-4 w-4 shrink-0 text-[#B99A62]" />}
              title={
                <h4 className="text-sm font-semibold text-[#243B5A]">
                  معماری ورود و خروج (پیش‌فرض غیرفعال)
                </h4>
              }
              summary={
                <>
                  <span>وضعیت فعلی:</span>
                  <span className="font-medium text-[#243B5A]">
                    {authEnabled ? 'فعال (نیاز به ورود)' : 'غیرفعال (ورود مستقیم)'}
                  </span>
                </>
              }
              actionLabelCollapsed="تنظیمات ورود"
              actionLabelExpanded="بستن"
            >
              <div className="space-y-3">
                <label className="flex items-center gap-2.5 text-xs text-[#263448] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={authEnabled}
                    onChange={(e) => setAuthEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#243B5A]"
                  />
                  <span>فعال‌سازی صفحه ورود آزمایشی هنگام آغاز برنامه (auth.enabled)</span>
                </label>
                <p className="text-xs leading-6 text-[#788290]">
                  در حالت استاندارد مقدار <code>auth.enabled = false</code> است و برنامه مستقیماً باز
                  می‌شود.
                </p>
              </div>
            </SettingsAccordion>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E8E5DE] pt-4">
            <span className="text-xs text-[#788290] tabular-nums">
              ذخیره در حافظه محلی دستگاه · نسخه {toPersianDigits(activeAppVersion)}
            </span>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-5 py-2.5 text-xs font-medium text-[#FAF8F3] transition-colors hover:bg-[#354F73] whitespace-nowrap cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>ذخیره تنظیمات</span>
            </button>
          </div>
          </form>
        </div>
      )}

      {/* Tab 2: Media Manager (Golzar Gallery + Project Images + Official Logo) */}
      {tab === 'media' && <MediaManagerView store={store} />}

      {/* Tab 3: JSON Data Transfer ONLY (Section 8 — Two Dedicated Windows, Zero WebRTC) */}
      {tab === 'transfer' && (
        <div className="space-y-5">
          <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#243B5A]">
                <FileJson className="h-4 w-4 text-[#B99A62]" />
                <span>انتقال اطلاعات بین دستگاه‌ها (فایل JSON)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTab('guide');
                  onTabChange?.('guide');
                }}
                aria-label="راهنمای انتقال اطلاعات"
                title="راهنمای انتقال اطلاعات"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-6 text-[#5B6573]">
              خروجی JSON از دستگاه مبدأ، انتقال فایل (ایتا یا USB) و ورود تأییدشده در دستگاه مقصد.
            </p>
            <div className="text-xs text-[#788290]">
              آخرین همگام‌سازی JSON ثبت‌شده:{' '}
              {store.settings.lastSyncAt
                ? formatJalaliDateTime(store.settings.lastSyncAt)
                : 'هنوز انتقالی ثبت نشده است'}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Export JSON Card */}
            <div className="flex flex-col justify-between rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#243B5A]">
                  <Download className="h-4 w-4 text-[#243B5A]" />
                  <span>خروجی JSON</span>
                </div>
                <p className="text-xs leading-6 text-[#5B6573]">
                  تولید فایل JSON شامل داده‌ها، تصاویر و پیوست‌ها پس از مشاهده خلاصه و تأیید کاربر.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenExportWindow(true)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>گشودن پنجره خروجی JSON</span>
              </button>
            </div>

            {/* Import JSON Card */}
            <div className="flex flex-col justify-between rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#243B5A]">
                  <Upload className="h-4 w-4 text-[#243B5A]" />
                  <span>ورودی JSON</span>
                </div>
                <p className="text-xs leading-6 text-[#5B6573]">
                  پیش‌بررسی ساختار فایل، مدیریت تعارض‌ها و ثبت امن در حافظه محلی صرفاً پس از تأیید.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenImportWindow(true)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#243B5A] bg-[#E5EBF2] px-4 py-2.5 text-xs font-medium text-[#243B5A] hover:bg-[#243B5A] hover:text-[#FAF8F3] cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                <span>گشودن پنجره ورودی JSON</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Full Backup & Restore (ZIP Primary + Chrome JSON/Excel Disabled) + Rollback */}
      {tab === 'backup' && (
        <div className="space-y-5">
          {/* Primary Full ZIP Backup & Restore Card */}
          <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#243B5A]">
                <Archive className="h-4 w-4 text-[#B91C1C]" />
                <span>پشتیبان‌گیری و بازیابی کامل زیپ (کل اطلاعات نرم‌افزار)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTab('guide');
                  onTabChange?.('guide');
                }}
                aria-label="راهنمای پشتیبان‌گیری"
                title="راهنمای پشتیبان‌گیری"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-6 text-[#5B6573]">
              با تولید فایل پشتیبان کامل زیپ (<code>.zip</code>)، یک نسخه یکپارچه از{' '}
              <strong className="text-[#1D3250]">تمام اطلاعات نرم‌افزار</strong> (پروژه‌ها، بودجه و
              پرداخت‌ها، اسناد و مکاتبات، اقدامات، صورت‌وضعیت‌ها، بانک تصاویر و لوگوهای همکاران،
              پیوست‌ها و تنظیمات) با تاریخ شمسی تولید می‌شود. پیش از هر بازیابی، یک نقطه بازگشت
              خودکار ذخیره می‌گردد.
            </p>

            <div className="text-xs text-[#788290]">
              آخرین پشتیبان‌گیری ثبت‌شده:{' '}
              {store.settings.lastBackupAt
                ? formatJalaliDateTime(store.settings.lastBackupAt)
                : 'هنوز پشتیبان‌گیری انجام نشده است'}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={zipBackupBusy}
                onClick={handleFullBackup}
                className="inline-flex items-center gap-2 rounded-lg border border-[#B91C1C] bg-[#B91C1C] px-4 py-2.5 text-xs font-semibold text-[#FFFFFF] shadow-sm transition-colors hover:bg-[#991B1B] disabled:opacity-60 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>
                  {zipBackupBusy
                    ? 'در حال تولید فایل پشتیبان کامل زیپ...'
                    : 'تولید فایل پشتیبان کامل زیپ'}
                </span>
              </button>

              <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-4 py-2.5 text-xs font-medium text-[#263448] hover:bg-[#E5EBF2] cursor-pointer">
                <Upload className="h-3.5 w-3.5 text-[#243B5A]" />
                <span>بازیابی از فایل پشتیبان کامل زیپ</span>
                <input type="file" accept=".zip" onChange={handleRestoreZip} className="hidden" />
              </label>
            </div>

            {zipBackupResult && (
              <div
                role="status"
                className="rounded-xl border border-[#A7C4B5] bg-[#EEF6F1] p-4 space-y-2.5 text-xs text-[#1E3A2F]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-[#1E4D38]">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2D6A4F]" />
                    <span>فایل پشتیبان کامل زیپ با موفقیت تولید و ذخیره شد</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setZipBackupResult(null)}
                    className="rounded border border-[#A7C4B5] bg-[#FFFFFF] px-2 py-0.5 text-[11px] text-[#1E4D38] hover:bg-[#F4F9F6] cursor-pointer"
                  >
                    بستن
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#CFE2D7] bg-[#FFFFFF] p-3 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] text-[#5B6573]">نام فایل تولیدشده:</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-[#1D3250]" dir="ltr">
                      {zipBackupResult.filename}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#5B6573]">زمان تولید (شمسی):</div>
                    <div className="mt-0.5 font-semibold text-[#1D3250]">
                      {formatJalaliDateTime(zipBackupResult.createdAt)}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <div className="text-[11px] text-[#5B6573]">مسیر و محل ذخیره‌سازی فایل:</div>
                    <div
                      className="mt-0.5 break-all rounded bg-[#FAF8F3] px-2.5 py-1.5 font-medium text-[#1D3250]"
                      dir={zipBackupResult.savedPath ? 'ltr' : 'rtl'}
                    >
                      {zipBackupResult.locationLabel}
                    </div>
                  </div>
                </div>

                {zipBackupResult.method === 'electron-disk' && zipBackupResult.savedPath && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => void revealSavedDesktopFile(zipBackupResult.savedPath!)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D6A4F] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-medium text-[#1E4D38] hover:bg-[#E7F2EC] cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>نمایش فایل در پوشه</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void openSavedDesktopFile(zipBackupResult.savedPath!)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFE2D7] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#F2F6FA] cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>باز کردن فایل</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Advanced Dual Local Hard-Drive Backup Folders Manager */}
          <DualBackupFolderManager
            deviceId={store.settings.deviceId}
            deviceName={store.settings.deviceName}
            onBackupVerified={(exportedAt) => store.markBackupVerified(exportedAt)}
            onNotice={(msg) => {
              setError('');
              setNotice(msg);
            }}
            onError={(msg) => {
              setNotice('');
              setError(msg);
            }}
          />

          {/* Rollback Snapshots (Collapsible when empty to reduce clutter) */}
          <CollapsibleSection
            title="نقاط بازگشت به وضعیت قبلی"
            subtitle="نسخه‌های خودکار ذخیره‌شده پیش از هر بازیابی پشتیبان"
            summary={`${toPersianDigits(store.snapshots.length)} نقطه بازگشت`}
            icon={<History className="h-4 w-4 text-[#354F73]" />}
            defaultOpen={store.snapshots.length > 0}
          >
            {store.snapshots.length === 0 ? (
              <div className="text-xs text-[#788290]">
                هنوز نقطه بازگشتی ثبت نشده است. هنگام اجرای اولین بازیابی نسخه پشتیبان، وضعیت قبلی
                به‌صورت خودکار اینجا نگهداری می‌شود.
              </div>
            ) : (
              <div className="divide-y divide-[#E8E5DE] rounded-lg border border-[#E2DDD2]">
                {store.snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                  >
                    <div>
                      <div className="font-medium text-[#263448]">{snap.reason}</div>
                      <div className="mt-0.5 text-[#788290]">
                        زمان ثبت: {formatJalaliDateTime(snap.createdAt)} · پروژه‌ها:{' '}
                        {toPersianDigits(snap.data.projects.length)} · اسناد:{' '}
                        {toPersianDigits(snap.data.documents.length)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRollbackTargetId(snap.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#FAF8F3] px-3 py-1.5 text-xs text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>بازگشت به این وضعیت</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </CollapsibleSection>

          {/* Chrome Instant JSON + Excel Backup Card — Explicitly Disabled Per User Request (Collapsed by default) */}
          <CollapsibleSection
            title="پشتیبان فوری، بازیابی و خروجی اکسل (مخصوص مرورگر کروم)"
            subtitle="این بخش به‌صورت موقت غیرفعال است؛ از پشتیبان کامل زیپ در بالا استفاده کنید"
            summary="فعلاً غیرفعال"
            icon={<Lock className="h-4 w-4 text-[#788290]" />}
            tone="subtle"
            defaultOpen={false}
          >
            <div aria-disabled="true" className="space-y-3 opacity-75">
              <p className="text-xs leading-6 text-[#6B7280]">
                این بخش (پشتیبان فوری و خروجی اکسل مخصوص مرورگر کروم) در حال حاضر غیرفعال شده است. برای
                پشتیبان‌گیری و بازیابی کامل کل اطلاعات نرم‌افزار از بخش «تولید فایل پشتیبان کامل زیپ» در
                بالا و برای انتقال داده‌ها بین دستگاه‌ها از تب «ورودی و خروجی JSON» استفاده نمایید.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#EAE6DC] px-4 py-2 text-xs font-medium text-[#788290] cursor-not-allowed"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>دریافت فوری پشتیبان JSON + اکسل (غیرفعال)</span>
                </button>
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#EAE6DC] px-4 py-2 text-xs font-medium text-[#788290] cursor-not-allowed"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>بازیابی از فایل پشتیبان کروم (غیرفعال)</span>
                </button>
              </div>
            </div>
          </CollapsibleSection>
        </div>
      )}

      {/* Tab 5: People & Signatures */}
      {tab === 'people' && <PeopleManager store={store} />}

      {/* Tab 6: Unified Help Center + Collapsible Software Version, PWA Install & Sample Data Controls */}
      {tab === 'guide' && (
        <div className="space-y-5">
          <HelpCenterView
            initialSection={initialHelpSection}
            onSectionChange={onHelpSectionChange}
          />

          <CollapsibleSection
            title="وضعیت نسخه نرم‌افزار، به‌روزرسانی و پاکیزگی داده‌ها"
            subtitle="بررسی نسخه جدید، وضعیت نصب و مدیریت داده‌های آزمایشی"
            summary={`نسخه ${toPersianDigits(activeAppVersion)} · ${updateStateLabel}`}
            icon={<Wrench className="h-4 w-4 text-[#243B5A]" />}
            defaultOpen={store.hasSampleData || updater.status === 'update-available'}
          >
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <AppUpdatePanel compact />

              <div className="flex flex-col justify-between rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FAF8F3] p-5 space-y-3">
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-[#243B5A]">وضعیت پاکیزگی داده‌های سامانه</h3>
                  <p className="text-xs leading-6 text-[#5B6573]">
                    نرم‌افزار بدون داده‌های آزمایشی اولیه راه‌اندازی می‌شود تا هنگام به‌روزرسانی یا
                    انتقال فایل JSON بین دستگاه‌ها، هیچ رکورد قدیمی روی اطلاعات شما ننشیند.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {store.hasSampleData ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearSamples(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#9E3B3B] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف تمام داده‌های نمونه آزمایشی</span>
                    </button>
                  ) : (
                    <div className="rounded-lg border border-[#C6D5C4] bg-[#E7ECE6] px-3.5 py-2 text-xs font-medium text-[#263448]">
                      هیچ داده آزمایشی در این دستگاه وجود ندارد و سامانه برای ثبت و انتقال واقعی آماده است.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </CollapsibleSection>
        </div>
      )}

      {/* Independent Floating Windows for JSON Export & Import (Section 8) */}
      {openExportWindow && (
        <JsonExportWindow store={store} onClose={() => setOpenExportWindow(false)} />
      )}
      {openImportWindow && (
        <JsonImportWindow store={store} onClose={() => setOpenImportWindow(false)} />
      )}

      <ConfirmDialog
        open={confirmClearSamples}
        title="حذف داده‌های نمونه آزمایشی"
        message="آیا می‌خواهید تمام رکوردهای نمونه آزمایشی حذف شوند؟ داده‌های واقعی ثبت‌شده توسط شما دست‌نخورده باقی می‌مانند."
        confirmLabel="حذف داده‌های نمونه"
        danger
        requireAcknowledge
        onCancel={() => setConfirmClearSamples(false)}
        onConfirm={async () => {
          const removed = await runWithConfirmBypass(() => store.removeSampleDataNow());
          setConfirmClearSamples(false);
          setNotice(`${toPersianDigits(removed)} رکورد نمونه آزمایشی با موفقیت حذف شد.`);
        }}
      />

      <ConfirmDialog
        open={Boolean(rollbackTargetId)}
        title="بازگشت به وضعیت قبلی"
        message="آیا مطمئن هستید که می‌خواهید داده‌های فعلی به وضعیت ذخیره‌شده در این نقطه بازگشت برگردانده شوند؟"
        confirmLabel="تأیید بازگشت"
        danger
        requireAcknowledge
        onCancel={() => setRollbackTargetId(null)}
        onConfirm={async () => {
          if (rollbackTargetId) {
            await runWithConfirmBypass(() => store.rollbackToSnapshot(rollbackTargetId));
            setRollbackTargetId(null);
            setNotice('بازگشت به وضعیت قبلی با موفقیت انجام شد.');
          }
        }}
      />
    </div>
  );
};
