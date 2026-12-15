import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FlaskConical,
  FolderCheck,
  FolderOpen,
  HardDrive,
  HardDriveDownload,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import {
  authorizeBackupFolder,
  AutoBackupExportResult,
  AutoBackupPreferences,
  BACKUP_PREFS_UPDATED_EVENT,
  BackupFolderSlot,
  BackupSlotStatus,
  connectBackupFolder,
  disconnectBackupFolder,
  DualBackupFoldersStatus,
  exportFullJsonAndExcelBackup,
  getDualBackupFoldersStatus,
  loadAutoBackupPreferences,
  openDesktopBackupFolder,
  saveAutoBackupPreferences,
  saveBackupFolderPathDisplayNote,
  verifyBackupFolderWritable,
} from '../../utils/autoBackupExporter';
import { formatJalaliDateTime, toPersianDigits } from '../../utils/format';

interface DualBackupFolderManagerProps {
  deviceId: string;
  deviceName: string;
  onBackupVerified?: (exportedAt: string) => void;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
}

export const DualBackupFolderManager: React.FC<DualBackupFolderManagerProps> = ({
  deviceId,
  deviceName,
  onBackupVerified,
  onNotice,
  onError,
}) => {
  const [dualStatus, setDualStatus] = useState<DualBackupFoldersStatus | null>(null);
  const [prefs, setPrefs] = useState<AutoBackupPreferences>(() => loadAutoBackupPreferences());
  const [busySlot, setBusySlot] = useState<BackupFolderSlot | null>(null);
  const [testingSlot, setTestingSlot] = useState<BackupFolderSlot | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [lastExportResult, setLastExportResult] = useState<AutoBackupExportResult | null>(null);
  const [slotFeedback, setSlotFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [editingNoteSlot, setEditingNoteSlot] = useState<BackupFolderSlot | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const refreshState = useCallback(async () => {
    setPrefs(loadAutoBackupPreferences());
    const status = await getDualBackupFoldersStatus();
    setDualStatus(status);
  }, []);

  useEffect(() => {
    void refreshState();
    const handleSync = () => {
      void refreshState();
    };
    window.addEventListener(BACKUP_PREFS_UPDATED_EVENT, handleSync);
    return () => {
      window.removeEventListener(BACKUP_PREFS_UPDATED_EVENT, handleSync);
    };
  }, [refreshState]);

  const isDesktop = dualStatus?.platform === 'electron';
  const hasNativeSecondaryIpc = Boolean(dualStatus?.hasNativeSecondaryIpc);

  const handleUpdatePrefs = (patch: Partial<AutoBackupPreferences>) => {
    const next = saveAutoBackupPreferences(patch);
    setPrefs(next);
  };

  const handleConnectSlot = async (slot: BackupFolderSlot) => {
    setSlotFeedback(null);
    setBusySlot(slot);
    try {
      const res = await connectBackupFolder(slot);
      if (res.cancelled) return;
      if (res.ok) {
        const slotLabel = slot === 'primary' ? 'مکان ۱ (مسیر اصلی)' : 'مکان ۲ (پوشه پشتیبان دوم)';
        const shownPath = res.folderPath || res.folderName || 'پوشه انتخاب‌شده';
        const msg = `${slotLabel} متصل شد و نوشتن واقعی فایل در آن با موفقیت آزمایش و تأیید شد: ${shownPath}`;
        setSlotFeedback({ tone: 'success', text: msg });
        onNotice?.(msg);
      } else if (res.error) {
        setSlotFeedback({ tone: 'error', text: res.error });
        onError?.(res.error);
      }
      await refreshState();
    } finally {
      setBusySlot(null);
    }
  };

  const handleAuthorizeSlot = async (slot: BackupFolderSlot) => {
    setSlotFeedback(null);
    setBusySlot(slot);
    try {
      const res = await authorizeBackupFolder(slot);
      if (res.cancelled) return;
      if (res.ok) {
        const msg = `دسترسی نوشتن در پوشه «${res.folderPath || res.folderName}» تأیید و آزمایش شد.`;
        setSlotFeedback({ tone: 'success', text: msg });
        onNotice?.(msg);
      } else if (res.error) {
        setSlotFeedback({ tone: 'error', text: res.error });
        onError?.(res.error);
      }
      await refreshState();
    } finally {
      setBusySlot(null);
    }
  };

  const handleVerifySlot = async (slot: BackupFolderSlot) => {
    setSlotFeedback(null);
    setTestingSlot(slot);
    try {
      const res = await verifyBackupFolderWritable(slot);
      if (res.ok) {
        const slotLabel = slot === 'primary' ? 'مکان ۱' : 'مکان ۲';
        const msg = `آزمایش نوشتن واقعی در ${slotLabel} (${res.folderPath || 'پوشه متصل'}) با موفقیت انجام شد — نوشتن، بازخوانی و پاک‌سازی فایل آزمایشی تأیید گردید.`;
        setSlotFeedback({ tone: 'success', text: msg });
        onNotice?.(msg);
      } else {
        const msg = res.error || 'آزمایش نوشتن در این پوشه ناموفق بود.';
        setSlotFeedback({ tone: 'error', text: msg });
        onError?.(msg);
      }
      await refreshState();
    } finally {
      setTestingSlot(null);
    }
  };

  const handleDisconnectSlot = async (slot: BackupFolderSlot) => {
    setSlotFeedback(null);
    setBusySlot(slot);
    try {
      await disconnectBackupFolder(slot);
      if (editingNoteSlot === slot) setEditingNoteSlot(null);
      const msg =
        slot === 'primary'
          ? 'اتصال مسیر اول روی هارد قطع شد.'
          : 'اتصال پوشه پشتیبان دوم روی هارد قطع شد.';
      setSlotFeedback({ tone: 'warning', text: msg });
      await refreshState();
    } finally {
      setBusySlot(null);
    }
  };

  const handleOpenFolder = async (folderPath: string) => {
    const res = await openDesktopBackupFolder(folderPath);
    if (!res.ok && res.error) {
      setSlotFeedback({ tone: 'error', text: res.error });
    }
  };

  const handleSavePathNote = async (slot: BackupFolderSlot) => {
    saveBackupFolderPathDisplayNote(slot, noteDraft);
    setEditingNoteSlot(null);
    await refreshState();
  };

  const handleRunDualBackupNow = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    setSlotFeedback(null);
    try {
      const res = await exportFullJsonAndExcelBackup({
        deviceId,
        deviceName,
        mode: 'downloads-and-folder',
        userGesture: true,
      });
      setLastExportResult(res);
      await refreshState();
      if (res.ok) {
        onBackupVerified?.(res.exportedAt);
        if (res.warning) {
          setSlotFeedback({
            tone: 'warning',
            text: `پشتیبان فوری (${res.jalaliDisplayStamp}) ذخیره شد، اما در مسیر دوم هشدار ثبت شد: ${res.warning}`,
          });
        } else {
          const msg = `پشتیبان فوری JSON و اکسل (${res.jalaliDisplayStamp}) با موفقیت در ${toPersianDigits(res.savedLocations.length)} مسیر ذخیره و تأیید شد.`;
          setSlotFeedback({ tone: 'success', text: msg });
          onNotice?.(msg);
        }
      } else {
        const errText = res.error || 'خطا در ذخیره فایل‌های پشتیبان JSON و اکسل روی هارد.';
        setSlotFeedback({ tone: 'error', text: errText });
        onError?.(errText);
      }
    } finally {
      setExportBusy(false);
    }
  };

  const renderSlotCard = (
    slotInfo: BackupSlotStatus | undefined,
    title: string,
    description: string
  ) => {
    const slot: BackupFolderSlot = slotInfo?.slot ?? (title.includes('۱') ? 'primary' : 'secondary');
    const connected = Boolean(slotInfo?.connected);
    const perm = slotInfo?.permissionState ?? 'none';
    const hasError = Boolean(slotInfo?.verifyError);
    const isReadonlySystem = Boolean(slotInfo?.readonlySystemRoot);
    const isEditing = editingNoteSlot === slot;
    const isBusy = busySlot === slot;
    const isTesting = testingSlot === slot;

    const statusBadgeClass = !connected
      ? 'border-[#DCD7CC] bg-[#F4F2EC] text-[#5B6573]'
      : hasError || perm === 'denied'
        ? 'border-[#DFB8B8] bg-[#FBF1F1] text-[#9E3B3B]'
        : perm === 'granted'
          ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
          : 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]';

    const statusBadgeText = !connected
      ? 'انتخاب‌نشده'
      : hasError
        ? 'خطای نوشتن فایل'
        : perm === 'granted'
          ? 'تأییدشده و قابل نوشتن'
          : perm === 'denied'
            ? 'مجوز مسدودشده'
            : 'نیازمند تأیید دسترسی';

    return (
      <div className="flex flex-col justify-between rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-4 space-y-3">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#1D3250]">
              {connected && perm === 'granted' && !hasError ? (
                <FolderCheck className="h-4 w-4 shrink-0 text-[#2D6A4F]" />
              ) : hasError ? (
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#9E3B3B]" />
              ) : (
                <FolderOpen className="h-4 w-4 shrink-0 text-[#243B5A]" />
              )}
              <span>{title}</span>
            </div>
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass}`}
            >
              {statusBadgeText}
            </span>
          </div>

          <p className="text-[11.5px] leading-5 text-[#5B6573]">{description}</p>

          {connected && slotInfo?.displayPath ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#DCD7CC] bg-[#FFFFFF] px-3 py-2">
                <code
                  dir="ltr"
                  className="min-w-0 flex-1 break-all font-mono text-[11px] font-medium text-[#1D3250] text-left"
                >
                  {slotInfo.displayPath}
                </code>
                {slotInfo.usesBrowserHandle && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNoteSlot(slot);
                      setNoteDraft(slotInfo.hasUserPathNote ? slotInfo.displayPath || '' : '');
                    }}
                    title="ثبت یا ویرایش نشانی کامل ویندوزی این پوشه برای نمایش دقیق‌تر"
                    className="shrink-0 rounded-md p-1 text-[#5B6573] hover:bg-[#F2EFE8] hover:text-[#1D3250] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {slotInfo.usesBrowserHandle && slotInfo.hasUserPathNote && slotInfo.folderName && (
                <div className="text-[11px] text-[#5B6573]">
                  نام پوشه متصل‌شده:{' '}
                  <span dir="ltr" className="font-mono font-semibold text-[#1D3250]">
                    {slotInfo.folderName}
                  </span>
                </div>
              )}

              {slotInfo.verifiedAt && !hasError && (
                <div className="inline-flex items-center gap-1.5 text-[11px] text-[#1E4D38]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2D6A4F]" />
                  <span>
                    آخرین آزمایش موفق نوشتن: {formatJalaliDateTime(slotInfo.verifiedAt)}
                  </span>
                </div>
              )}

              {isEditing && slotInfo.usesBrowserHandle && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    dir="ltr"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="مثلاً: D:\Backups\Daftar-Fani"
                    className="min-w-[180px] flex-1 rounded-md border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-[11px] text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSavePathNote(slot)}
                    className="rounded-md bg-[#243B5A] px-2.5 py-1.5 text-[11px] font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                  >
                    ذخیره نشانی
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingNoteSlot(null)}
                    className="rounded-md border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
                  >
                    انصراف
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-[#D7D2C6] bg-[#FFFFFF]/70 px-3 py-2.5 text-[11px] text-[#788290]">
              هنوز مسیری برای این جایگاه انتخاب نشده است. با انتخاب پوشه، آزمایش واقعی نوشتن فایل
              به‌صورت خودکار انجام می‌شود.
            </div>
          )}

          {hasError && slotInfo?.verifyError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-3 py-2 text-[11px] leading-5 text-[#8A2E2E]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9E3B3B]" />
              <span>{slotInfo.verifyError}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#E6E2D8] pt-3">
          {!isReadonlySystem && (
            <button
              type="button"
              disabled={isBusy || isTesting}
              onClick={() => void handleConnectSlot(slot)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-3 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-60 cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5" />
              )}
              <span>{connected ? 'تغییر پوشه روی هارد' : 'انتخاب پوشه روی هارد'}</span>
            </button>
          )}

          {connected && perm !== 'granted' && !isReadonlySystem && (
            <button
              type="button"
              disabled={isBusy || isTesting}
              onClick={() => void handleAuthorizeSlot(slot)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-3 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#245740] disabled:opacity-60 cursor-pointer"
            >
              <FolderCheck className="h-3.5 w-3.5" />
              <span>تأیید مجدد دسترسی</span>
            </button>
          )}

          {connected && (
            <button
              type="button"
              disabled={isBusy || isTesting}
              onClick={() => void handleVerifySlot(slot)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D6A4F] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#1E4D38] hover:bg-[#EEF6F1] disabled:opacity-60 cursor-pointer"
            >
              {isTesting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FlaskConical className="h-3.5 w-3.5" />
              )}
              <span>{isTesting ? 'در حال آزمایش...' : 'آزمایش نوشتن واقعی'}</span>
            </button>
          )}

          {isDesktop && connected && slotInfo?.hasNativeOsPath && slotInfo.displayPath && (
            <button
              type="button"
              onClick={() => void handleOpenFolder(slotInfo.displayPath!)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#EEF2F7] cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>باز کردن پوشه</span>
            </button>
          )}

          {connected && !isReadonlySystem && (
            <button
              type="button"
              disabled={isBusy || isTesting}
              onClick={() => void handleDisconnectSlot(slot)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#5B6573] hover:border-[#D8B4B4] hover:text-[#9E3B3B] disabled:opacity-60 cursor-pointer"
            >
              <Unlink className="h-3.5 w-3.5" />
              <span>قطع اتصال</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] p-5 space-y-5">
      {/* Header & Engine Status */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#ECE7DC] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-[#243B5A]" />
            <h3 className="text-sm font-bold text-[#1D3250]">
              تنظیمات پیشرفته مسیرهای پشتیبان محلی (ذخیره دوگانه روی هارد)
            </h3>
          </div>
          <p className="text-xs leading-5 text-[#5B6573]">
            هر بار پشتیبان فوری یا خودکار (JSON قابل بازیابی + اکسل جامع) را به‌طور هم‌زمان در مسیر
            اصلی و پوشه پشتیبان دوم روی هارد ذخیره و صحت نوشتن واقعی آن را بررسی کنید.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
              isDesktop && hasNativeSecondaryIpc
                ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
                : isDesktop
                  ? 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]'
                  : 'border-[#CAD6E6] bg-[#F4F7FB] text-[#243B5A]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isDesktop && hasNativeSecondaryIpc
                ? 'موتور بومی ویندوز فعال'
                : isDesktop
                  ? 'حالت سازگاری OTA ویندوز'
                  : 'دسترسی مستقیم پوشه مرورگر'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void refreshState()}
            title="به‌روزرسانی وضعیت مسیرها"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#ECE7DC] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Honest OTA-vs-Native Guidance when running older Electron .exe shell */}
      {isDesktop && !hasNativeSecondaryIpc && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] p-3.5 text-xs leading-6 text-[#6B4B12]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B9862B]" />
          <div className="space-y-1">
            <div className="font-bold">نکته مهم درباره انتخاب پوشه دوم در نسخه به‌روزرسانی آنلاین (OTA):</div>
            <p>
              پوسته نصب‌شده فعلی ویندوز هنوز شامل رابط بومی انتخابگر پوشه دوم نیست و از موتور داخلی
              مرورگر استفاده می‌کند. هنگام انتخاب پوشه، برنامه بلافاصله یک فایل آزمایشی می‌نویسد و
              بازخوانی می‌کند؛ اگر پوشه‌ای در درایو سیستمی یا پوشه‌های محافظت‌شده محدودیت نوشتن داشته
              باشد، خطای دقیق همان لحظه اعلام می‌شود. برای نوشتن مستقیم و بدون محدودیت در هر پوشه روی
              ویندوز (از جمله درایوهای خارجی و مسیرهای فارسی)، نصب نسخه جدید نصاب ویندوز (.exe)
              توصیه می‌شود.
            </p>
          </div>
        </div>
      )}

      {/* Dual Folder Slot Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {renderSlotCard(
          dualStatus?.primary,
          isDesktop ? 'مکان ۱ — مسیر اصلی برنامه روی هارد' : 'مکان ۱ — پوشه اصلی پشتیبان روی هارد',
          isDesktop
            ? 'پوشه رسمی و دائمی پشتیبان‌های برنامه روی هارد ویندوز (همیشه فعال و آماده نوشتن).'
            : 'مسیر اول ذخیره مستقیم فایل‌های JSON و اکسل روی هارد بدون نیاز به پنجره دانلود مرورگر.'
        )}
        {renderSlotCard(
          dualStatus?.secondary,
          'مکان ۲ — پوشه پشتیبان دوم روی هارد',
          'توصیه‌شده برای ایمنی مضاعف: یک مسیر مجزا روی درایو دیگر، فلش یا هارد اکسترنال انتخاب کنید تا هر پشتیبان در هر دو مکان ذخیره شود.'
        )}
      </div>

      {/* Live Feedback Banner */}
      {slotFeedback && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs leading-6 ${
            slotFeedback.tone === 'success'
              ? 'border-[#A7C4B5] bg-[#EEF6F1] text-[#1E4D38]'
              : slotFeedback.tone === 'warning'
                ? 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]'
                : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
          }`}
        >
          {slotFeedback.tone === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2D6A4F]" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span className="flex-1">{slotFeedback.text}</span>
          <button
            type="button"
            onClick={() => setSlotFeedback(null)}
            className="shrink-0 rounded border border-current/25 px-2 py-0.5 text-[11px] hover:bg-black/5 cursor-pointer"
          >
            بستن
          </button>
        </div>
      )}

      {/* Instant Dual Backup Action & Last Saved Details */}
      <div className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-[#1D3250]">
              اجرای آزمایشی و ذخیره فوری JSON + اکسل در مسیرهای متصل
            </div>
            <div className="text-[11px] text-[#526071]">
              {prefs.lastExportedAt ? (
                <>
                  آخرین پشتیبان فوری ثبت‌شده:{' '}
                  <strong className="text-[#1D3250]">
                    {formatJalaliDateTime(prefs.lastExportedAt)}
                  </strong>
                </>
              ) : (
                'هنوز پشتیبان فوری JSON + اکسل در این دستگاه اجرا نشده است.'
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={exportBusy}
            onClick={() => void handleRunDualBackupNow()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2D6A4F] px-4 py-2 text-xs font-semibold text-[#FAF8F3] hover:bg-[#245740] disabled:opacity-60 cursor-pointer"
          >
            {exportBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <HardDriveDownload className="h-4 w-4" />
            )}
            <span>
              {exportBusy
                ? 'در حال تولید و ذخیره روی هارد...'
                : 'ذخیره فوری JSON + اکسل در مسیرهای متصل'}
            </span>
          </button>
        </div>

        {(lastExportResult?.ok || (prefs.lastSavedLocations && prefs.lastSavedLocations.length > 0)) && (
          <div className="rounded-lg border border-[#D4DFEC] bg-[#FFFFFF] p-3 text-[11px] space-y-1.5">
            <div className="font-semibold text-[#1D3250]">مسیرهای تأییدشده آخرین ذخیره:</div>
            {(lastExportResult?.savedLocations.map((l) => l.locationPath) ??
              prefs.lastSavedLocations ??
              []
            ).map((loc, idx) => (
              <div
                key={`${loc}-${idx}`}
                dir="ltr"
                className="break-all rounded bg-[#FAF8F3] px-2.5 py-1 font-mono text-[10.5px] text-[#1D3250] text-left"
              >
                {toPersianDigits(idx + 1)}) {loc}
              </div>
            ))}
            {lastExportResult?.ok && (
              <div className="pt-1 text-[10.5px] text-[#5B6573]">
                فایل‌ها:{' '}
                <span dir="ltr" className="font-mono text-[#1D3250]">
                  {lastExportResult.jsonFileName}
                </span>{' '}
                و{' '}
                <span dir="ltr" className="font-mono text-[#1D3250]">
                  {lastExportResult.excelFileName}
                </span>
              </div>
            )}
            {(lastExportResult?.warning || prefs.lastExportWarning) && (
              <div className="mt-1 rounded-md border border-[#E6D3A7] bg-[#FDF8EC] px-2.5 py-1.5 text-[11px] text-[#785616]">
                هشدار مسیر دوم: {lastExportResult?.warning || prefs.lastExportWarning}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Synchronized Auto-Backup Schedule Controls */}
      <div className="rounded-xl border border-[#E8E5DE] bg-[#FAF8F3] p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-[#1D3250]">
          <Clock className="h-4 w-4 text-[#243B5A]" />
          <span>تنظیمات پشتیبان‌گیری خودکار و خروج ایمن (همگام با کلید بالای صفحه)</span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="flex items-start gap-2.5 rounded-lg border border-[#E6E2D8] bg-[#FFFFFF] p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={prefs.autoDownloadOnExit}
              onChange={(e) => handleUpdatePrefs({ autoDownloadOnExit: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-[#CEC8BA] accent-[#243B5A]"
            />
            <span className="leading-5">
              <strong className="block font-semibold text-[#1D3250]">
                ذخیره خودکار هنگام خروج ایمن
              </strong>
              <span className="text-[11px] text-[#5B6573]">
                پیش از خروج، فایل‌های JSON و اکسل به‌طور خودکار در مسیرهای متصل ذخیره می‌شوند.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 rounded-lg border border-[#E6E2D8] bg-[#FFFFFF] p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={prefs.warnBeforeBrowserClose}
              onChange={(e) => handleUpdatePrefs({ warnBeforeBrowserClose: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-[#CEC8BA] accent-[#243B5A]"
            />
            <span className="leading-5">
              <strong className="block font-semibold text-[#1D3250]">
                هشدار پیش از بستن نرم‌افزار در صورت وجود تغییر جدید
              </strong>
              <span className="text-[11px] text-[#5B6573]">
                اگر تغییری پس از آخرین پشتیبان ثبت شده باشد، پیش از بستن پنجره یادآوری می‌شود.
              </span>
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E6E2D8] bg-[#FFFFFF] p-3 text-xs md:col-span-2">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.autoPeriodicEnabled}
                onChange={(e) => handleUpdatePrefs({ autoPeriodicEnabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-[#CEC8BA] accent-[#243B5A]"
              />
              <span className="leading-5">
                <strong className="block font-semibold text-[#1D3250]">
                  پشتیبان‌گیری خودکار دوره‌ای (در صورت تغییر اطلاعات)
                </strong>
                <span className="text-[11px] text-[#5B6573]">
                  در صورت باز بودن برنامه، در بازه انتخابی به‌طور خودکار در مسیرهای هارد ذخیره می‌شود.
                </span>
              </span>
            </label>

            {prefs.autoPeriodicEnabled && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#5B6573]">بازه زمانی:</span>
                <select
                  value={prefs.intervalMinutes}
                  onChange={(e) =>
                    handleUpdatePrefs({
                      intervalMinutes: Number(e.target.value) as 10 | 15 | 30 | 60,
                    })
                  }
                  aria-label="بازه زمانی پشتیبان‌گیری خودکار دوره‌ای"
                  className="rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs font-medium text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                >
                  <option value={10}>هر {toPersianDigits(10)} دقیقه</option>
                  <option value={15}>هر {toPersianDigits(15)} دقیقه</option>
                  <option value={30}>هر {toPersianDigits(30)} دقیقه</option>
                  <option value={60}>هر {toPersianDigits(60)} دقیقه</option>
                </select>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
