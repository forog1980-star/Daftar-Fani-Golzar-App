import React, { useState } from 'react';
import type { DesktopNetworkDiagnosticsResult } from '../../utils/platformBridge';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  FolderCog,
  Link2,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  LocalBundleSource,
  NetworkEndpointRecord,
  resolveVersionManifestUrl,
  UpdateErrorCategory,
  UpdateStage,
  useAppUpdater,
} from '../../utils/appUpdater';
import {
  readNavigatorOnlineStatus,
  useUpdateNetworkGuard,
} from '../../utils/networkStatus';
import { formatJalaliDateTime, toPersianDigits } from '../../utils/format';
import {
  detectRuntimePlatform,
  getPlatformDisplayLabel,
  isNativeInstalledRuntime,
} from '../../utils/platformBridge';
import { PWAInstallButton } from '../layout/PWAInstallButton';
import { ConfirmDialog } from '../layout/ConfirmDialog';

interface AppUpdatePanelProps {
  compact?: boolean;
  embedded?: boolean;
}

const ERROR_CATEGORY_LABELS: Record<Exclude<UpdateErrorCategory, null>, string> = {
  'invalid-url': 'نشانی نامعتبر',
  offline: 'حالت آفلاین',
  network: 'خطای شبکه / زمان انتظار',
  cors: 'خطای شبکه یا محدودیت CORS',
  http: 'خطای پاسخ سرور (HTTP)',
  json: 'قالب نامعتبر JSON',
  sw: 'هشدار Service Worker',
};

const BUNDLE_SOURCE_LABELS: Record<LocalBundleSource, string> = {
  'electron-ota': 'دایرکتوری به‌روزرسانی محلی ویندوز (OTA)',
  'electron-bundled': 'دایرکتوری داخلی بسته ویندوز',
  'android-ota': 'دایرکتوری به‌روزرسانی داخلی اندروید (OTA)',
  'android-bundled': 'دایرکتوری داخلی بسته اندروید',
  web: 'نسخه وب / PWA مرورگر',
};

const UPDATE_STAGE_LABELS: Record<UpdateStage, string> = {
  idle: 'آماده بررسی',
  checking: 'در حال بررسی نسخه',
  'up-to-date': 'نسخه به‌روز است',
  'update-available': 'نسخه جدید موجود است',
  downloading: 'در حال دریافت فایل‌ها',
  'verifying-integrity': 'در حال راستی‌آزمایی SHA-256',
  'ready-to-activate': 'آماده فعال‌سازی و بارگذاری مجدد',
  succeeded: 'به‌روزرسانی انجام شد',
  failed: 'به‌روزرسانی متوقف شد',
};

function getEndpointOutcomeLabel(ep: NetworkEndpointRecord): string {
  switch (ep.outcome) {
    case 'ok':
      return 'موفق';
    case 'timeout':
      return 'عدم پاسخ (زمان انتظار)';
    case 'cors-error':
      return 'محدودیت CORS / شبکه';
    case 'network-error':
      return 'خطای اتصال شبکه';
    case 'invalid-json':
      return 'پاسخ غیرمعتبر (غیر JSON)';
    case 'http-error':
      return ep.httpStatus ? `خطای سرور (HTTP ${toPersianDigits(ep.httpStatus)})` : 'خطای سرور';
  }
}

function getDesktopDiagnosticOutcomeLabel(outcome: DesktopNetworkDiagnosticsResult['endpoints'][number]['outcome'], status?: number): string {
  switch (outcome) {
    case 'ok': return 'موفق (HTTP ' + (status ?? 200) + ')';
    case 'http-error': return 'پاسخ سرور دریافت شد، اما HTTP ' + (status ?? 'نامشخص') + ' برگشت';
    case 'timeout': return 'زمان انتظار به پایان رسید';
    case 'network-error': return 'ارتباط شبکه برقرار نشد';
    case 'route-only': return 'فقط مسیر پروکسی بررسی شد؛ درخواست شبکه ارسال نشد';
  }
  return 'وضعیت نامشخص';
}

export const AppUpdatePanel: React.FC<AppUpdatePanelProps> = ({
  compact = false,
  embedded = false,
}) => {
  const updater = useAppUpdater();
  const networkGuard = useUpdateNetworkGuard();
  const isOnline = networkGuard.isOnline;
  const isOfflineBlocked = !networkGuard.canTriggerUpdate;
  const runtimePlatform = detectRuntimePlatform();
  const isNativeRuntime = isNativeInstalledRuntime();
  const platformLabel = getPlatformDisplayLabel(runtimePlatform);

  const [expanded, setExpanded] = useState(false);
  const [showSourceConfig, setShowSourceConfig] = useState(false);
  const [sourceInput, setSourceInput] = useState(updater.versionSourceUrl);
  const [runningUpdate, setRunningUpdate] = useState(false);
  const [dismissedResultKey, setDismissedResultKey] = useState<string | null>(null);
  const [showCurrentVersionNotes, setShowCurrentVersionNotes] = useState(false);
  const [networkDiagnostics, setNetworkDiagnostics] = useState<DesktopNetworkDiagnosticsResult | null>(null);
  const [networkDiagnosticError, setNetworkDiagnosticError] = useState<string | null>(null);
  const [diagnosingNetwork, setDiagnosingNetwork] = useState(false);
  const [recentWarning, setRecentWarning] = useState<{
    open: boolean;
    minutesAgo: number;
    lastUpdatedAt: string;
    overrideSource?: string;
  } | null>(null);

  const isBusy =
    updater.status === 'checking' || updater.status === 'updating' || runningUpdate;

  const resultKey = `${updater.status}|${updater.lastCheckedAt || ''}|${updater.errorMessage || ''}|${updater.statusMessage || ''}|${updater.updateHostBlockedReason || ''}`;
  const hasFinishedFeedback =
    !isBusy &&
    Boolean(
      updater.errorMessage ||
        updater.statusMessage ||
        updater.updateHostBlockedReason ||
        updater.updateProgressText
    );
  const showFinishedFeedback = hasFinishedFeedback && dismissedResultKey !== resultKey;

  const effectiveVersionUrl =
    updater.checkedUrl ||
    (typeof window !== 'undefined' ? resolveVersionManifestUrl(sourceInput) : './version.json');

  const preserveScrollPosition = () => {
    if (typeof window === 'undefined') return;
    const savedY = window.scrollY;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: savedY, behavior: 'auto' });
    });
  };

  const runDesktopNetworkDiagnostics = async () => {
    const diagnose = typeof window !== 'undefined' ? window.desktopBridge?.diagnoseNetwork : undefined;
    if (!diagnose || diagnosingNetwork) return;
    setDiagnosingNetwork(true);
    setNetworkDiagnosticError(null);
    try {
      const result = await diagnose();
      setNetworkDiagnostics(result);
    } catch {
      setNetworkDiagnostics(null);
      setNetworkDiagnosticError('اجرای آزمایش شبکه ویندوز ناموفق بود. برنامه را ببندید و دوباره باز کنید؛ اگر خطا تکرار شد، گزارش را ارسال کنید.');
    } finally {
      setDiagnosingNetwork(false);
    }
  };

  const executeUpdate = async (overrideSource?: string) => {
    if (isBusy || isOfflineBlocked || !readNavigatorOnlineStatus()) return;
    preserveScrollPosition();
    setDismissedResultKey(null);
    setShowCurrentVersionNotes(false);
    const cleaned = (overrideSource !== undefined ? overrideSource : sourceInput).trim();
    if (cleaned !== updater.versionSourceUrl) {
      updater.setCustomSourceUrl(cleaned);
    }

    setRunningUpdate(true);
    try {
      await updater.checkForUpdate(cleaned);
    } finally {
      setRunningUpdate(false);
    }
  };

  const handleOneClickUpdate = async (
    overrideSource?: string,
    options?: { skipDuplicateGuard?: boolean }
  ) => {
    if (isBusy || isOfflineBlocked || !readNavigatorOnlineStatus()) return;
    preserveScrollPosition();
    if (!options?.skipDuplicateGuard) {
      const recent = updater.getRecentUpdateInfo();
      if (recent.isRecent && recent.lastUpdatedAt) {
        const minutesAgo = Math.max(0, Math.floor(recent.elapsedMs / 60000));
        setRecentWarning({
          open: true,
          minutesAgo,
          lastUpdatedAt: recent.lastUpdatedAt,
          overrideSource,
        });
        return;
      }
    }
    await executeUpdate(overrideSource);
  };

  const panelBody = (
    <div
      id={embedded ? undefined : 'app-update-accordion-panel'}
      role={embedded ? undefined : 'region'}
      aria-labelledby={embedded ? undefined : 'app-update-accordion-trigger'}
      className={
        embedded
          ? 'space-y-4 [overflow-anchor:none]'
          : 'border-t border-[#E8E5DE] p-5 space-y-4 [overflow-anchor:none]'
      }
    >
      {/* Primary Action Bar — Pinned at Top with In-Place Animated Progress Bar (zero scroll jump) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isOfflineBlocked}
            aria-disabled={isOfflineBlocked || isBusy}
            aria-busy={isBusy}
            title={networkGuard.disabledReason ?? undefined}
            onClick={() => void handleOneClickUpdate()}
            className={`relative overflow-hidden inline-flex min-h-[40px] flex-col items-center justify-center rounded-lg border px-5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              isOfflineBlocked
                ? 'cursor-not-allowed border-[#D4CEBF] bg-[#EAE6DC] text-[#788290]'
                : isBusy
                  ? 'cursor-wait border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                  : 'cursor-pointer border-[#243B5A] bg-[#243B5A] text-[#FAF8F3] hover:bg-[#354F73]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {isOfflineBlocked ? (
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#9E3B3B]" />
              ) : (
                <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
              )}
              <span>
                {isOfflineBlocked
                  ? 'بررسی نسخه و به‌روزرسانی (آفلاین)'
                  : updater.status === 'updating'
                    ? 'در حال دریافت و اعمال نسخه جدید...'
                    : isBusy
                      ? 'در حال بررسی نسخه...'
                      : 'بررسی نسخه و به‌روزرسانی'}
              </span>
            </span>

            {/* Compact Animated In-Button Progress Bar */}
            {isBusy && !isOfflineBlocked && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1.5 bottom-1 h-1 overflow-hidden rounded-full bg-[#FFFFFF]/25"
              >
                <span className="animate-update-progress block h-full w-1/2 rounded-full bg-[#E5C98B]" />
              </span>
            )}
          </button>

          {!isBusy && updater.updateStage === 'ready-to-activate' && (
            <button
              type="button"
              onClick={() => {
                if (runtimePlatform === 'electron' && window.desktopBridge?.relaunchApp) {
                  void window.desktopBridge.relaunchApp();
                } else {
                  window.location.reload();
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#3D6B59] bg-[#3D6B59] px-4 py-2 text-xs font-medium text-[#FAF8F3] transition-colors hover:bg-[#2E5746] cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>راه‌اندازی مجدد برای فعال‌سازی نسخه جدید</span>
            </button>
          )}

          {updater.needRefresh && updater.remoteVersion && (
            <button
              type="button"
              disabled={isOfflineBlocked}
              aria-disabled={isOfflineBlocked || isBusy}
              title={networkGuard.disabledReason ?? undefined}
              onClick={() => {
                if (isBusy || isOfflineBlocked) return;
                updater.openPreUpdatePrompt();
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                isOfflineBlocked
                  ? 'cursor-not-allowed border-[#D7D2C6] bg-[#F3EFE6] text-[#8B939E]'
                  : isBusy
                    ? 'cursor-wait border-[#D5C39E] bg-[#FAF8F3] text-[#243B5A] opacity-60'
                    : 'cursor-pointer border-[#D5C39E] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#F2EEE6]'
              }`}
            >
              <CloudDownload className="h-3.5 w-3.5" />
              <span>مشاهده فهرست تغییرات و تأیید</span>
            </button>
          )}

          {!compact && (
            <button
              type="button"
              onClick={() => setShowSourceConfig((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-[11px] text-[#5B6573] transition-colors hover:bg-[#FAF8F3] hover:text-[#243B5A] cursor-pointer whitespace-nowrap"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>نشانی مخزن گیت‌هاب</span>
              {showSourceConfig ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        {/* Live Online/Offline Status Readout */}
        <div
          aria-live="polite"
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
            isOnline
              ? 'border-[#C6D5C4] bg-[#EFF5EE] text-[#2E5746]'
              : 'border-[#E5C6C6] bg-[#FBF1F1] text-[#9E3B3B]'
          }`}
        >
          {isOnline ? (
            <Wifi className="h-3.5 w-3.5 shrink-0 text-[#3D6B59]" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#9E3B3B]" />
          )}
          <span>{networkGuard.statusLabel}</span>
        </div>
      </div>

      {/* Live Offline Guard Notice — Shown Immediately When Device Loses Connection */}
      {isOfflineBlocked && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2.5 rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3.5 py-3 text-xs leading-6 text-[#9E3B3B]"
        >
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#9E3B3B]" />
          <div className="min-w-0 space-y-1">
            <div className="font-bold">{networkGuard.disabledReason}</div>
            <p className="text-[#7A2D2D]">{networkGuard.detailedMessage}</p>
            <p className="text-[11px] text-[#5B6573]">
              کار روزانه با پرونده‌ها، صورت‌وضعیت‌ها و اطلاعات محلی در حالت آفلاین بدون اختلال ادامه
              دارد.
            </p>
          </div>
        </div>
      )}

      {/* Non-Blocking Live Progress Bar Card (Appears cleanly in place below the button while busy) */}
      {isBusy && (
        <div
          role="status"
          aria-live="polite"
          className="space-y-2 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-3.5 py-3 text-xs leading-6 text-[#243B5A]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#243B5A]" />
              <span>{UPDATE_STAGE_LABELS[updater.updateStage] || 'در حال بررسی نسخه'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#5B6573]">عملیات پس‌زمینه (بدون توقف کار شما)</span>
              <button
                type="button"
                onClick={() => {
                  setRunningUpdate(false);
                  void updater.cancelUpdate();
                }}
                className="rounded-md border border-[#D8B4B4] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-medium text-[#9E3B3B] transition-colors hover:bg-[#FBF1F1] cursor-pointer"
              >
                لغو به‌روزرسانی
              </button>
            </div>
          </div>
          <div
            role="progressbar"
            aria-label="پیشرفت بررسی و به‌روزرسانی نرم‌افزار"
            className="h-1.5 w-full overflow-hidden rounded-full bg-[#D2DFEE]"
          >
            <div className="animate-update-progress h-full w-2/5 rounded-full bg-[#243B5A]" />
          </div>
          <div className="text-[11px] text-[#354F73]">
            {updater.updateProgressText ||
              updater.retryStatusText ||
              'در حال ارتباط با گیت‌هاب و کنترل فایل‌های آخرین نسخه؛ می‌توانید هم‌زمان به کار خود ادامه دهید...'}
          </div>
        </div>
      )}

      {/* Finished Result Feedback Box — Persists until explicit user confirmation */}
      {showFinishedFeedback && (
        <div
          role={updater.status === 'error' || updater.status === 'offline' ? 'alert' : 'status'}
          aria-live="polite"
          className={`space-y-2.5 rounded-lg border px-3.5 py-3 text-xs leading-6 ${
            updater.status === 'update-available'
              ? 'border-[#D5C39E] bg-[#FAF8F3] text-[#243B5A]'
              : updater.status === 'offline' || updater.status === 'error'
                ? 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
                : updater.updateHostBlockedReason
                  ? 'border-[#D5C39E] bg-[#FFF8EB] text-[#6E5320]'
                  : updater.status === 'up-to-date'
                    ? 'border-[#C6D5C4] bg-[#E7ECE6] text-[#263448]'
                    : 'border-[#E2DDD2] bg-[#FAF8F3] text-[#263448]'
          }`}
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              {updater.status === 'offline' || updater.status === 'error' ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#9E3B3B]" />
              ) : updater.updateHostBlockedReason ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A742B]" />
              ) : updater.status === 'up-to-date' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3D6B59]" />
              ) : (
                <CloudDownload className="mt-0.5 h-4 w-4 shrink-0 text-[#243B5A]" />
              )}
              <div className="space-y-1 min-w-0">
                {updater.updateStage !== 'idle' && (
                  <div className="text-[11px] font-medium text-[#5B6573]">
                    مرحله فعلی:{' '}
                    <span className="text-[#243B5A]">
                      {UPDATE_STAGE_LABELS[updater.updateStage]}
                    </span>
                  </div>
                )}
                {updater.errorCategory && (
                  <div className="text-[11px] font-bold">
                    نوع خطا: {ERROR_CATEGORY_LABELS[updater.errorCategory]}
                    {updater.httpStatus ? ` (${toPersianDigits(updater.httpStatus)})` : ''}
                  </div>
                )}
                <div className="font-medium">
                  {updater.updateProgressText || updater.errorMessage || updater.statusMessage}
                </div>
                {updater.status === 'update-available' && updater.remoteBuiltAt && (
                  <div className="text-[11px] tabular-nums text-[#5B6573]">
                    تاریخ انتشار نسخه جدید: {formatJalaliDateTime(updater.remoteBuiltAt)}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDismissedResultKey(resultKey)}
              className="shrink-0 rounded-lg border border-current/25 bg-[#FFFFFF]/90 px-2.5 py-1 text-[11px] font-semibold text-[#243B5A] transition-colors hover:bg-[#FFFFFF] cursor-pointer whitespace-nowrap"
            >
              تأیید و بستن پیام
            </button>
          </div>

          {updater.usedFallback &&
            (updater.status === 'up-to-date' || updater.status === 'update-available') && (
              <div className="mr-6 rounded border border-[#C6D5C4] bg-[#FFFFFF]/80 px-2.5 py-1.5 text-[11px] text-[#3D6B59]">
                بررسی نسخه با موفقیت از طریق منبع پشتیبان انجام شد
                {updater.fallbackSourceLabel ? ` (${updater.fallbackSourceLabel})` : ''}.
              </div>
            )}

          {updater.swWarning && (
            <div className="mr-6 rounded border border-[#E2DDD2] bg-[#FFFFFF]/80 px-2.5 py-1.5 text-[11px] text-[#5B6573]">
              {updater.swWarning}
            </div>
          )}

          {/* Dedicated Network Error Report & Troubleshooting Guide */}
          {(updater.status === 'error' || updater.status === 'offline') && (
            <div className="mr-6 space-y-2.5 rounded border border-[#E5C6C6] bg-[#FFFFFF]/90 px-3 py-2.5 text-[11px] text-[#263448]">
              <div className="font-semibold text-[#9E3B3B]">
                گزارش وضعیت اتصال و راهنمای رفع مشکل شبکه
              </div>

              {updater.networkReport && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#5B6573]">
                    <span>
                      وضعیت دستگاه:{' '}
                      <strong
                        className={
                          updater.networkReport.onlineFlag ? 'text-[#3D6B59]' : 'text-[#9E3B3B]'
                        }
                      >
                        {updater.networkReport.onlineFlag ? 'متصل به شبکه محلی' : 'آفلاین'}
                      </strong>
                    </span>
                    {updater.networkReport.connectionType && (
                      <span>
                        نوع ارتباط: <strong>{updater.networkReport.connectionType}</strong>
                      </span>
                    )}
                    {updater.networkReport.totalAttempts > 0 && (
                      <span className="tabular-nums">
                        مجموع تلاش‌ها (با توقف نمایی):{' '}
                        <strong>{toPersianDigits(updater.networkReport.totalAttempts)} نوبت</strong>
                      </span>
                    )}
                  </div>

                  <p className="leading-5 text-[#263448]">{updater.networkReport.summaryPersian}</p>

                  {updater.networkReport.endpoints.length > 0 && (
                    <ul className="space-y-1 border-t border-[#ECE7DC] pt-2">
                      {updater.networkReport.endpoints.map((ep, idx) => (
                        <li
                          key={`${ep.url}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="font-medium text-[#243B5A]">{ep.label}</span>
                          <span
                            className={`tabular-nums ${
                              ep.outcome === 'ok' ? 'text-[#3D6B59]' : 'text-[#9E3B3B]'
                            }`}
                          >
                            {getEndpointOutcomeLabel(ep)} ({toPersianDigits(ep.attempts)} تلاش)
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {runtimePlatform === 'electron' && typeof window !== 'undefined' && window.desktopBridge?.diagnoseNetwork && (
                <div className="space-y-2 rounded-lg border border-[#CAD6E6] bg-[#F7F9FC] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[#243B5A]">آزمایش مسیر ارتباطی ویندوز و پروکسی سازمانی</div>
                    <button
                      type="button"
                      disabled={diagnosingNetwork}
                      onClick={() => void runDesktopNetworkDiagnostics()}
                      className="inline-flex items-center gap-1 rounded border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#243B5A] disabled:opacity-50"
                    >
                      <RefreshCw className={'h-3 w-3 ' + (diagnosingNetwork ? 'animate-spin' : '')} />
                      {diagnosingNetwork ? 'در حال آزمایش...' : 'آزمایش شبکه و پروکسی'}
                    </button>
                  </div>
                  <p className="text-[11px] leading-5 text-[#5B6573]">این آزمایش فقط ارتباط را می‌سنجد و هیچ تنظیم شبکه، پروکسی، فایل یا اطلاعاتی را تغییر نمی‌دهد.</p>
                  {networkDiagnosticError && <p role="alert" className="text-[11px] text-[#9E3B3B]">{networkDiagnosticError}</p>}
                  {networkDiagnostics && (
                    <div className="space-y-2 border-t border-[#DCE4EF] pt-2">
                      <div className="text-[10px] text-[#5B6573]">زمان بررسی: {formatJalaliDateTime(networkDiagnostics.checkedAt)} · Electron {networkDiagnostics.electronVersion}</div>
                      {networkDiagnostics.endpoints.map((endpoint, index) => (
                        <div key={endpoint.host + '-' + index} className="rounded border border-[#E2DDD2] bg-[#FFFFFF] p-2 text-[11px]">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <strong className="text-[#243B5A]">{endpoint.label}</strong>
                            <span className={endpoint.outcome === 'ok' ? 'text-[#3D6B59]' : endpoint.outcome === 'route-only' ? 'text-[#5B6573]' : 'text-[#9E3B3B]'}>
                              {getDesktopDiagnosticOutcomeLabel(endpoint.outcome, endpoint.httpStatus)}
                            </span>
                          </div>
                          <div className="mt-1 break-all text-[#5B6573]">مسیر انتخاب‌شده: {endpoint.proxyRoute}</div>
                          <div className="text-[#788290]">زمان پاسخ: {toPersianDigits(endpoint.durationMs)} میلی‌ثانیه</div>
                        </div>
                      ))}
                      <p className="text-[10px] leading-5 text-[#5B6573]">{networkDiagnostics.note}</p>
                    </div>
                  )}
                </div>
              )}

              <ul className="list-disc space-y-1 border-t border-[#ECE7DC] pt-2 pr-4 text-[11px] leading-5 text-[#5B6573]">
                <li>از برقراری اتصال اینترنت پایدار (Wi-Fi یا شبکه اداری) اطمینان حاصل کنید.</li>
                <li>
                  در صورت محدودیت شبکه سازمانی یا فیلترینگ روی دامنه‌های گیت‌هاب، تنظیمات پروکسی یا
                  اتصال جایگزین را بررسی کنید.
                </li>
                <li>
                  پس از برقراری ارتباط، روی «تلاش مجدد» کلیک کنید تا بسته جدید بدون تغییر در
                  اطلاعات شما دریافت شود.
                </li>
              </ul>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isOfflineBlocked}
                  aria-disabled={isOfflineBlocked || isBusy}
                  title={networkGuard.disabledReason ?? undefined}
                  onClick={() => void handleOneClickUpdate(undefined, { skipDuplicateGuard: true })}
                  className="inline-flex items-center gap-1 rounded border border-[#9E3B3B] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#9E3B3B] hover:bg-[#FBF1F1] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>تلاش مجدد</span>
                </button>
                {(updater.versionSourceUrl.trim() || sourceInput.trim()) && (
                  <button
                    type="button"
                    disabled={isOfflineBlocked}
                    aria-disabled={isOfflineBlocked || isBusy}
                    title={networkGuard.disabledReason ?? undefined}
                    onClick={async () => {
                      if (isBusy || isOfflineBlocked) return;
                      setSourceInput('');
                      updater.setCustomSourceUrl('');
                      await handleOneClickUpdate('', { skipDuplicateGuard: true });
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    <Link2 className="h-3 w-3" />
                    <span>بازگشت به نشانی رسمی پیش‌فرض</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {updater.remoteNotes.length > 0 && updater.status === 'update-available' && (
            <div className="mr-6 space-y-1.5 rounded border border-[#E2D6BA] bg-[#FFFFFF]/85 p-2.5">
              <div className="text-[11px] font-bold text-[#243B5A]">
                تغییرات جدید آماده نصب (نسخه {toPersianDigits(updater.remoteVersion || '')}
                {updater.remoteBuildId ? ` · ساخت ${updater.remoteBuildId}` : ''}):
              </div>
              <ul className="mr-4 list-disc space-y-0.5 text-[11px] text-[#263448]">
                {updater.remoteNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          )}

          {updater.status === 'up-to-date' && (
            <div className="mr-6 space-y-2 text-[11px] text-[#4A5564]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="tabular-nums">
                  نسخه نصب‌شده با آخرین انتشار گیت‌هاب (ساخت{' '}
                  <code dir="ltr" className="font-mono text-[#243B5A]">
                    {updater.remoteBuildId || updater.currentBuildId}
                  </code>
                  {updater.remoteBuiltAt
                    ? ` · ${formatJalaliDateTime(updater.remoteBuiltAt)}`
                    : ''}
                  ) کاملاً یکسان است.
                </span>
                {updater.remoteNotes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCurrentVersionNotes((prev) => !prev)}
                    className="inline-flex items-center gap-1 font-medium text-[#243B5A] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <span>
                      {showCurrentVersionNotes
                        ? 'بستن یادداشت‌های نسخه فعلی'
                        : 'مشاهده یادداشت‌های نسخه فعلی'}
                    </span>
                    {showCurrentVersionNotes ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                )}
              </div>

              {showCurrentVersionNotes && updater.remoteNotes.length > 0 && (
                <ul className="mr-4 list-disc space-y-0.5 border-t border-[#C6D5C4]/70 pt-2 text-[11px] text-[#263448]">
                  {updater.remoteNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* Optional Custom GitHub Repository / version.json Source Configuration */}
      {!compact && showSourceConfig && (
        <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3.5 space-y-2">
          <label className="block text-xs font-medium text-[#243B5A]">
            نشانی مخزن گیت‌هاب یا فایل version.json (اختیاری)
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              dir="ltr"
              value={sourceInput}
              onChange={(e) => setSourceInput(e.target.value)}
              placeholder="https://github.com/forog1980-star/Daftar-Fani-Golzar-App"
              className="flex-1 rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-left text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                updater.setCustomSourceUrl(sourceInput.trim());
                setShowSourceConfig(false);
              }}
              className="rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              ذخیره نشانی
            </button>
          </div>
          <p className="text-[11px] leading-5 text-[#788290]">
            در صورت خالی گذاشتن، به‌صورت خودکار نشانی{' '}
            <code dir="ltr" className="text-[#263448]">
              {typeof window !== 'undefined'
                ? resolveVersionManifestUrl(sourceInput)
                : './version.json'}
            </code>{' '}
            همراه با آینه‌های پشتیبان رسمی بررسی می‌شود.
          </p>
        </div>
      )}

      {/* Technical Metadata Row & PWA Install */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3.5 py-2.5 text-xs text-[#5B6573]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{platformLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{BUNDLE_SOURCE_LABELS[updater.localBundleSource]}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            شناسه ساخت:{' '}
            <code
              dir="ltr"
              className="rounded bg-[#FFFFFF] border border-[#E2DDD2] px-1.5 py-0.5 text-[11px] font-mono text-[#243B5A]"
            >
              {updater.currentBuildId}
            </code>
          </span>
          {updater.remoteVersion && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-[#243B5A]">
                نسخه مخزن: {toPersianDigits(updater.remoteVersion)}
              </span>
            </>
          )}
          {updater.lastCheckedAt && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-[#788290]">
                آخرین بررسی: {formatJalaliDateTime(updater.lastCheckedAt)}
              </span>
            </>
          )}
        </div>
        <div className="shrink-0">
          <PWAInstallButton />
        </div>
      </div>

      {/* Native App Directory & Checked Endpoint Transparency */}
      {!compact && (
        <div className="space-y-2 rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3.5 py-2.5 text-[11px] text-[#5B6573]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>نشانی بررسی نسخه در گیت‌هاب:</span>
            <code
              dir="ltr"
              className="break-all rounded bg-[#FFFFFF] border border-[#E2DDD2] px-2 py-0.5 text-[11px] text-[#243B5A]"
            >
              {effectiveVersionUrl}
            </code>
          </div>
          {isNativeRuntime && updater.localBundleDir && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE7DC] pt-2">
              <span className="inline-flex items-center gap-1 font-medium text-[#243B5A]">
                <FolderCog className="h-3.5 w-3.5" />
                <span>مسیر محلی فایل‌های نسخه:</span>
              </span>
              <code
                dir="ltr"
                className="break-all rounded bg-[#FFFFFF] border border-[#E2DDD2] px-2 py-0.5 text-[11px] text-[#263448]"
              >
                {updater.localBundleDir}
              </code>
            </div>
          )}
        </div>
      )}

      {/* Clear Runtime-Aware Guidance */}
      {!compact && (
        <div className="space-y-1.5">
          <p className="text-xs leading-6 text-[#5B6573]">
            با کلیک روی دکمه «بررسی نسخه و به‌روزرسانی»، آخرین نسخه با مکانیزم تلاش مجدد خودکار
            (توقف نمایی) از گیت‌هاب بررسی می‌شود. در صورت وجود نسخه یا Build ID جدیدتر، ابتدا
            پنجره تأیید همراه با فهرست تغییرات به شما نمایش داده می‌شود و بدون تأیید صریح شما
            هیچ جایگزینی یا بارگذاری مجددی انجام نمی‌شود.
          </p>
          {isNativeRuntime && (
            <p className="text-[11px] leading-5 text-[#788290]">
              این به‌روزرسانی خودکار فقط فایل‌های وب برنامه (رابط و منطق اجرایی) را تغییر می‌دهد؛
              تغییرات هسته Electron، فایل APK، مجوزها یا افزونه‌های بومی به نصب نصاب کامل ویندوز
              یا APK جدید از بخش پایین نیاز دارد.
            </p>
          )}
        </div>
      )}

      {/* Data Safety Assurance */}
      <div className="flex items-center gap-2 border-t border-[#ECE7DC] pt-3 text-[11px] text-[#5B6573]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[#3D6B59]" />
        <span>
          {runtimePlatform === 'electron'
            ? 'تمامی پرونده‌ها، صورت‌وضعیت‌ها، بودجه‌ها، تصاویر و پیوست‌های شما در پوشه D:\\Daftar-Fani-Golzar در تمام به‌روزرسانی‌ها کاملاً محفوظ می‌مانند.'
            : runtimePlatform === 'android'
              ? 'تمامی اطلاعات ثبت‌شده در حافظه داخلی اپلیکیشن اندروید هنگام به‌روزرسانی خودکار کاملاً محفوظ می‌مانند.'
              : 'تمامی پرونده‌ها، صورت‌وضعیت‌ها، بودجه‌ها، تصاویر و پیوست‌های ذخیره‌شده در حافظه محلی مرورگر (IndexedDB) کاملاً محفوظ می‌مانند.'}
        </span>
      </div>
    </div>
  );

  return (
    <>
      {embedded ? (
        panelBody
      ) : (
        <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] overflow-hidden">
          {/* Collapsed-First Accordion Header: ONLY Software Version, Internet Connection & Last Update */}
          <button
            type="button"
            id="app-update-accordion-trigger"
            aria-expanded={expanded}
            aria-controls="app-update-accordion-panel"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-right transition-colors hover:bg-[#FAF8F3] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#243B5A] cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl border border-[#D5C39E] bg-[#F7F3E9]">
                <img
                  src="./app-icon.png"
                  alt="آیکون رسمی نرم‌افزار دفتر فنی اداره گلزار شهدا"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h3 className="text-sm font-bold text-[#243B5A]">
                    نسخه نرم‌افزار و به‌روزرسانی خودکار
                  </h3>
                  <span aria-hidden="true" className="text-xs text-[#C8C2B6]">
                    ·
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-[#243B5A]">
                    نسخه {toPersianDigits(updater.currentVersion)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6573]">
                  <span className="inline-flex items-center gap-1">
                    {isOnline ? (
                      <>
                        <Wifi className="h-3.5 w-3.5 text-[#3D6B59]" />
                        <span className="text-[#3D6B59] font-medium">متصل به اینترنت</span>
                      </>
                    ) : (
                      <>
                        <WifiOff className="h-3.5 w-3.5 text-[#9E3B3B]" />
                        <span className="text-[#9E3B3B] font-medium">حالت آفلاین</span>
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
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 text-xs font-medium text-[#243B5A] whitespace-nowrap">
              <span className="hidden sm:inline">
                {expanded ? 'بستن جزئیات' : 'مدیریت به‌روزرسانی'}
              </span>
              <ChevronDown
                className={`h-4 w-4 transition-transform duration-200 ${
                  expanded ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          {expanded && panelBody}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(recentWarning?.open)}
        title="هشدار به‌روزرسانی مجدد نرم‌افزار"
        message={
          recentWarning
            ? recentWarning.minutesAgo < 1
              ? `شما کمتر از ۱ دقیقه پیش (در تاریخ ${formatJalaliDateTime(recentWarning.lastUpdatedAt)}) کلید به‌روزرسانی را زده‌اید و برنامه هم‌اکنون به‌روز است. آیا مطمئن هستید که می‌خواهید بار دیگر به‌روزرسانی را انجام دهید؟`
              : `شما حدود ${toPersianDigits(recentWarning.minutesAgo)} دقیقه پیش (در تاریخ ${formatJalaliDateTime(recentWarning.lastUpdatedAt)}) کلید به‌روزرسانی را زده‌اید و برنامه هم‌اکنون به‌روز است. آیا مطمئن هستید که می‌خواهید بار دیگر به‌روزرسانی را انجام دهید؟`
            : ''
        }
        confirmLabel="بله، دوباره به‌روزرسانی کن"
        cancelLabel="انصراف"
        onCancel={() => setRecentWarning(null)}
        onConfirm={() => {
          const override = recentWarning?.overrideSource;
          setRecentWarning(null);
          void executeUpdate(override);
        }}
      />
    </>
  );
};
