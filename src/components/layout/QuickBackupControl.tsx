import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  FolderCheck,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import {
  AutoBackupPreferences,
  connectChromeBackupFolder,
  disconnectChromeBackupFolder,
  getConnectedBackupFolderInfo,
  isChromeDirectoryPickerSupported,
} from '../../utils/autoBackupExporter';
import { formatJalaliDateTime, toPersianDigits } from '../../utils/format';

interface QuickBackupControlProps {
  compact?: boolean;
  busy: boolean;
  hasUnexportedChanges: boolean;
  prefs: AutoBackupPreferences;
  storagePersisted: boolean | null;
  lastFeedback: { tone: 'success' | 'error'; message: string } | null;
  onTriggerInstantBackup: () => void;
  onUpdatePrefs: (patch: Partial<AutoBackupPreferences>) => void;
  onOpenBackupCenter: () => void;
}

export const QuickBackupControl: React.FC<QuickBackupControlProps> = ({
  compact = false,
  busy,
  hasUnexportedChanges,
  prefs,
  storagePersisted,
  lastFeedback,
  onTriggerInstantBackup,
  onUpdatePrefs,
  onOpenBackupCenter,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [folderInfo, setFolderInfo] = useState<{
    connected: boolean;
    folderName: string | null;
    permissionState: 'granted' | 'prompt' | 'denied' | 'none';
  }>({ connected: false, folderName: null, permissionState: 'none' });
  const [folderMsg, setFolderMsg] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const supportsFolderPicker = isChromeDirectoryPickerSupported();

  const refreshFolderInfo = async () => {
    const info = await getConnectedBackupFolderInfo();
    setFolderInfo(info);
  };

  useEffect(() => {
    void refreshFolderInfo();
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    void refreshFolderInfo();
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [popoverOpen]);

  const handleConnectFolder = async () => {
    setFolderMsg(null);
    const res = await connectChromeBackupFolder();
    if (res.cancelled) return;
    if (res.ok) {
      setFolderMsg(`پوشه «${res.folderName}» برای ذخیره خودکار JSON و اکسل متصل شد.`);
      await refreshFolderInfo();
    } else if (res.error) {
      setFolderMsg(res.error);
    }
  };

  const handleDisconnectFolder = async () => {
    await disconnectChromeBackupFolder();
    setFolderMsg('اتصال پوشه قطع شد؛ فایل‌ها از پوشه دانلود مرورگر ذخیره می‌شوند.');
    await refreshFolderInfo();
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      {/* Split Button: 1-Click Instant Backup (JSON + Excel) + Settings Popover Trigger */}
      <div className="inline-flex h-10 items-stretch overflow-hidden rounded-[var(--app-radius-inner)] border border-[#B9CBBF] bg-[#F2F7F4] shadow-[0_1px_2px_rgba(29,50,80,0.04)]">
        <button
          type="button"
          disabled={busy}
          onClick={onTriggerInstantBackup}
          title="پشتیبان‌گیری فوری (خروجی هم‌زمان JSON و Excel با تاریخ و ساعت شمسی در پوشه دانلود)"
          aria-label="پشتیبان‌گیری فوری JSON و اکسل"
          className="relative inline-flex items-center gap-1.5 px-2.5 sm:px-3 text-xs font-semibold text-[#1E4D38] transition-colors hover:bg-[#E4EFE8] disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#2D6A4F]" />
          ) : (
            <HardDriveDownload className="h-4 w-4 shrink-0 text-[#2D6A4F]" />
          )}
          <span className={compact ? 'hidden sm:inline' : 'inline'}>
            {busy ? 'در حال ذخیره...' : 'پشتیبان فوری'}
          </span>
          {hasUnexportedChanges && !busy && (
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-[#B9862B]"
              title="تغییرات جدیدی از آخرین خروجی پشتیبان ثبت شده است"
              aria-hidden="true"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setPopoverOpen((v) => !v)}
          aria-expanded={popoverOpen}
          aria-label="تنظیمات پشتیبان‌گیری خودکار"
          title="تنظیمات پشتیبان‌گیری خودکار (هنگام خروج و دوره‌ای)"
          className="inline-flex items-center justify-center border-r border-[#C9D8CE] px-2 text-[#1E4D38] transition-colors hover:bg-[#E4EFE8] cursor-pointer"
        >
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-150 ${
              popoverOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {/* Quick Auto-Backup Popover */}
      {popoverOpen && (
        <div
          role="dialog"
          aria-label="تنظیمات پشتیبان‌گیری فوری و خودکار"
          className="app-overlay-elevation animate-modal-in fixed left-3 right-3 top-[68px] z-50 sm:absolute sm:left-0 sm:right-auto sm:top-[calc(100%+8px)] sm:w-[370px] max-h-[82vh] overflow-y-auto rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] p-4 text-right space-y-3.5"
        >
          {/* Header & Live Status */}
          <div className="flex items-start justify-between gap-2 border-b border-[#ECE7DC] pb-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D3250]">
                <ShieldCheck className="h-4 w-4 text-[#2D6A4F]" />
                <span>محافظت و پشتیبان‌گیری خودکار (JSON + اکسل)</span>
              </div>
              <p className="text-[11px] leading-5 text-[#5B6573]">
                هر بار با تاریخ و ساعت دقیق شمسی خروجی کامل JSON (قابل بازیابی) و اکسل می‌گیرد.
              </p>
            </div>
          </div>

          {/* Last Backup Status Badge */}
          <div
            className={`rounded-lg border px-3 py-2 text-[11px] space-y-1 ${
              hasUnexportedChanges
                ? 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]'
                : 'border-[#C6D5C4] bg-[#F2F7F4] text-[#1E4D38]'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {hasUnexportedChanges ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>تغییرات جدید ثبت شده — آماده پشتیبان‌گیری</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>آخرین نسخه اطلاعات پشتیبان‌گیری شده است</span>
                </>
              )}
            </div>
            <div className="text-[10.5px] opacity-90 tabular-nums">
              آخرین خروجی:{' '}
              {prefs.lastExportedAt
                ? formatJalaliDateTime(prefs.lastExportedAt)
                : 'هنوز خروجی گرفته نشده است'}
            </div>
          </div>

          {/* Primary Instant Export Button inside Popover */}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onTriggerInstantBackup();
            }}
            className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#2D6A4F] bg-[#2D6A4F] px-3.5 py-2 text-xs font-semibold text-[#FAF8F3] transition-colors hover:bg-[#245740] disabled:opacity-60 cursor-pointer"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>
              {busy
                ? 'در حال تولید فایل‌های JSON و اکسل...'
                : 'ذخیره و دانلود فوری پشتیبان (JSON + Excel)'}
            </span>
          </button>

          {lastFeedback && (
            <div
              className={`rounded-lg border px-3 py-2 text-[11px] leading-5 ${
                lastFeedback.tone === 'success'
                  ? 'border-[#C6D5C4] bg-[#E7ECE6]/70 text-[#1E4D38]'
                  : 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
              }`}
            >
              {lastFeedback.message}
            </div>
          )}

          {/* Auto-Backup Toggles */}
          <div className="space-y-2.5 border-t border-[#ECE7DC] pt-3">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#263448]">
              <input
                type="checkbox"
                checked={prefs.autoDownloadOnExit}
                onChange={(e) => onUpdatePrefs({ autoDownloadOnExit: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-[#CEC8BA] accent-[#243B5A]"
              />
              <span className="leading-5">
                <strong className="font-semibold text-[#1D3250]">
                  خروجی خودکار هنگام خروج از نرم‌افزار
                </strong>
                <span className="block text-[10.5px] text-[#5B6573]">
                  در پنجره خروج ایمن، فایل‌های JSON و اکسل به‌صورت خودکار ذخیره می‌شوند.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#263448]">
              <input
                type="checkbox"
                checked={prefs.autoPeriodicEnabled}
                onChange={(e) => onUpdatePrefs({ autoPeriodicEnabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-[#CEC8BA] accent-[#243B5A]"
              />
              <span className="leading-5 flex-1">
                <strong className="font-semibold text-[#1D3250]">
                  پشتیبان خودکار دوره‌ای (در صورت تغییر اطلاعات)
                </strong>
                <span className="block text-[10.5px] text-[#5B6573]">
                  حتی اگر نرم‌افزار باز بماند، در بازه انتخابی خودکار بک‌آپ می‌گیرد.
                </span>
              </span>
            </label>

            {prefs.autoPeriodicEnabled && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-[#5B6573]">
                  <Clock className="h-3.5 w-3.5 text-[#243B5A]" />
                  <span>بازه پشتیبان‌گیری خودکار:</span>
                </span>
                <select
                  value={prefs.intervalMinutes}
                  onChange={(e) =>
                    onUpdatePrefs({
                      intervalMinutes: Number(e.target.value) as 10 | 15 | 30 | 60,
                    })
                  }
                  aria-label="بازه زمانی پشتیبان‌گیری خودکار"
                  className="rounded-md border border-[#CEC8BA] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#243B5A] focus:outline-none"
                >
                  <option value={10}>هر {toPersianDigits(10)} دقیقه</option>
                  <option value={15}>هر {toPersianDigits(15)} دقیقه</option>
                  <option value={30}>هر {toPersianDigits(30)} دقیقه</option>
                  <option value={60}>هر {toPersianDigits(60)} دقیقه</option>
                </select>
              </div>
            )}

            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#263448]">
              <input
                type="checkbox"
                checked={prefs.warnBeforeBrowserClose}
                onChange={(e) => onUpdatePrefs({ warnBeforeBrowserClose: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-[#CEC8BA] accent-[#243B5A]"
              />
              <span className="leading-5">
                <strong className="font-semibold text-[#1D3250]">
                  هشدار پیش از بستن تب کروم یا خاموش شدن سیستم
                </strong>
                <span className="block text-[10.5px] text-[#5B6573]">
                  اگر تغییری ثبت شده و هنوز خروجی گرفته نشده باشد، مرورگر پیش از بستن هشدار می‌دهد.
                </span>
              </span>
            </label>
          </div>

          {/* Chrome Direct Folder Auto-Save (Silent Zero-Click Protection) */}
          {supportsFolderPicker && (
            <div className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#1D3250]">
                {folderInfo.connected && folderInfo.permissionState === 'granted' ? (
                  <FolderCheck className="h-4 w-4 text-[#2D6A4F]" />
                ) : (
                  <FolderOpen className="h-4 w-4 text-[#243B5A]" />
                )}
                <span>ذخیره خودکار بی‌وقفه روی کامپیوتر (ویژه کروم)</span>
              </div>
              <p className="text-[10.5px] leading-5 text-[#526071]">
                {folderInfo.connected && folderInfo.permissionState === 'granted'
                  ? `متصل به پوشه «${folderInfo.folderName}» — با هر تغییر یا هنگام جابه‌جایی تب، فایل‌های JSON و اکسل بی‌سروصدا در این پوشه ذخیره می‌شوند.`
                  : 'با یک‌بار انتخاب پوشه (مثلاً پوشه Downloads یا درایو D)، کروم حتی اگر برنامه باز بماند به‌طور خودکار فایل‌های JSON و اکسل را مستقیماً در آن ذخیره می‌کند.'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleConnectFolder()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-2.5 text-[11px] font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>
                    {folderInfo.connected ? 'تغییر یا تأیید مجدد پوشه' : 'انتخاب پوشه ذخیره خودکار'}
                  </span>
                </button>
                {folderInfo.connected && (
                  <button
                    type="button"
                    onClick={() => void handleDisconnectFolder()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#5B6573] hover:text-[#9E3B3B] cursor-pointer"
                  >
                    <Unlink className="h-3 w-3" />
                    <span>قطع اتصال</span>
                  </button>
                )}
              </div>
              {folderMsg && (
                <div className="text-[10.5px] font-medium text-[#243B5A]">{folderMsg}</div>
              )}
            </div>
          )}

          {/* Footer info & Restore Link */}
          <div className="flex items-center justify-between gap-2 border-t border-[#ECE7DC] pt-2.5 text-[10.5px] text-[#788290]">
            <span>
              حافظه مرورگر:{' '}
              <strong className={storagePersisted ? 'text-[#2D6A4F]' : 'text-[#5B6573]'}>
                {storagePersisted ? 'محافظت‌شده (دائمی)' : 'استاندارد'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setPopoverOpen(false);
                onOpenBackupCenter();
              }}
              className="font-semibold text-[#243B5A] hover:underline cursor-pointer"
            >
              بازیابی از فایل JSON / ZIP ←
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
