import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  FlaskConical,
  FolderCheck,
  FolderOpen,
  HardDrive,
  HardDriveDownload,
  Loader2,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import {
  authorizeBackupFolder,
  AutoBackupPreferences,
  BACKUP_PREFS_UPDATED_EVENT,
  BackupFolderSlot,
  BackupSlotStatus,
  connectBackupFolder,
  disconnectBackupFolder,
  DualBackupFoldersStatus,
  getDualBackupFoldersStatus,
  openDesktopBackupFolder,
  saveBackupFolderPathDisplayNote,
  verifyBackupFolderWritable,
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
  const [dualStatus, setDualStatus] = useState<DualBackupFoldersStatus | null>(null);
  const [folderMsg, setFolderMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(
    null
  );
  const [editingNoteSlot, setEditingNoteSlot] = useState<BackupFolderSlot | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [testingSlot, setTestingSlot] = useState<BackupFolderSlot | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const refreshFolders = async () => {
    const next = await getDualBackupFoldersStatus();
    setDualStatus(next);
  };

  useEffect(() => {
    void refreshFolders();
    const handlePrefsSync = () => {
      void refreshFolders();
    };
    window.addEventListener(BACKUP_PREFS_UPDATED_EVENT, handlePrefsSync);
    return () => {
      window.removeEventListener(BACKUP_PREFS_UPDATED_EVENT, handlePrefsSync);
    };
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    void refreshFolders();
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

  const isDesktop = dualStatus?.platform === 'electron';
  const supportsPicker = dualStatus?.supportsFolderPicker ?? true;

  const handleConnectSlot = async (slot: BackupFolderSlot) => {
    setFolderMsg(null);
    const res = await connectBackupFolder(slot);
    if (res.cancelled) return;
    if (res.ok) {
      const slotLabel = slot === 'primary' ? 'مسیر اول' : 'مسیر دوم';
      const shownPath = res.folderPath || res.folderName || 'پوشه انتخاب‌شده';
      setFolderMsg({
        tone: 'info',
        text: `${slotLabel} روی هارد متصل و نوشتن واقعی در آن تأیید شد: ${shownPath}`,
      });
      onUpdatePrefs({});
      await refreshFolders();
    } else if (res.error) {
      setFolderMsg({ tone: 'error', text: res.error });
      await refreshFolders();
    }
  };

  const handleVerifySlot = async (slot: BackupFolderSlot) => {
    setFolderMsg(null);
    setTestingSlot(slot);
    try {
      const res = await verifyBackupFolderWritable(slot);
      if (res.ok) {
        setFolderMsg({
          tone: 'info',
          text: `آزمایش نوشتن واقعی در ${slot === 'primary' ? 'مکان ۱' : 'مکان ۲'} (${res.folderPath || 'پوشه متصل'}) با موفقیت تأیید شد.`,
        });
      } else {
        setFolderMsg({
          tone: 'error',
          text: res.error || 'آزمایش نوشتن در این پوشه ناموفق بود.',
        });
      }
      await refreshFolders();
    } finally {
      setTestingSlot(null);
    }
  };

  const handleAuthorizeSlot = async (slot: BackupFolderSlot) => {
    setFolderMsg(null);
    const res = await authorizeBackupFolder(slot);
    if (res.cancelled) return;
    if (res.ok) {
      setFolderMsg({
        tone: 'info',
        text: `دسترسی نوشتن در پوشه «${res.folderPath || res.folderName}» تأیید شد.`,
      });
      await refreshFolders();
    } else if (res.error) {
      setFolderMsg({ tone: 'error', text: res.error });
    }
  };

  const handleDisconnectSlot = async (slot: BackupFolderSlot) => {
    await disconnectBackupFolder(slot);
    if (editingNoteSlot === slot) setEditingNoteSlot(null);
    onUpdatePrefs({});
    setFolderMsg({
      tone: 'info',
      text:
        slot === 'primary'
          ? 'اتصال مسیر اول قطع شد.'
          : 'اتصال مسیر دوم روی هارد قطع شد.',
    });
    await refreshFolders();
  };

  const handleOpenFolder = async (folderPath: string) => {
    const res = await openDesktopBackupFolder(folderPath);
    if (!res.ok && res.error) {
      setFolderMsg({ tone: 'error', text: res.error });
    }
  };

  const handleStartEditPathNote = (slot: BackupFolderSlot, currentPath: string | null) => {
    setEditingNoteSlot(slot);
    setNoteDraft(currentPath || '');
  };

  const handleSavePathNote = async (slot: BackupFolderSlot) => {
    saveBackupFolderPathDisplayNote(slot, noteDraft);
    onUpdatePrefs({});
    setEditingNoteSlot(null);
    await refreshFolders();
  };

  const renderSlotCard = (slotInfo: BackupSlotStatus | undefined, title: string, hint: string) => {
    const slot = slotInfo?.slot ?? (title.includes('۱') ? 'primary' : 'secondary');
    const connected = Boolean(slotInfo?.connected);
    const perm = slotInfo?.permissionState ?? 'none';
    const hasVerifyError = Boolean(slotInfo?.verifyError);
    const isReadonlySystem = Boolean(slotInfo?.readonlySystemRoot);
    const isEditingNote = editingNoteSlot === slot;
    const isTesting = testingSlot === slot;

    return (
      <div className="rounded-lg border border-[#D4DFEC] bg-[#FFFFFF] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1D3250]">
            {connected && perm === 'granted' && !hasVerifyError ? (
              <FolderCheck className="h-3.5 w-3.5 shrink-0 text-[#2D6A4F]" />
            ) : hasVerifyError ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#9E3B3B]" />
            ) : (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#243B5A]" />
            )}
            <span>{title}</span>
          </span>
          <span
            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
              !connected
                ? 'bg-[#F2F0EA] text-[#6B7280]'
                : hasVerifyError || perm === 'denied'
                  ? 'bg-[#FBF1F1] text-[#9E3B3B]'
                  : perm === 'granted'
                    ? 'bg-[#E7F2EC] text-[#1E4D38]'
                    : 'bg-[#FDF8EC] text-[#785616]'
            }`}
          >
            {!connected
              ? 'انتخاب‌نشده'
              : hasVerifyError
                ? 'خطای نوشتن'
                : perm === 'granted'
                  ? 'تأییدشده و فعال'
                  : perm === 'denied'
                    ? 'نیازمند مجوز'
                    : 'نیازمند تأیید دسترسی'}
          </span>
        </div>

        {connected && slotInfo?.displayPath ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1.5 rounded-md border border-[#E6E2D8] bg-[#FAF8F3] px-2 py-1.5">
              <code
                dir="ltr"
                className="min-w-0 flex-1 break-all font-mono text-[10.5px] font-medium text-[#1D3250] text-left"
              >
                {slotInfo.displayPath}
              </code>
              {slotInfo.usesBrowserHandle && (
                <button
                  type="button"
                  onClick={() =>
                    handleStartEditPathNote(
                      slot,
                      slotInfo.hasUserPathNote ? slotInfo.displayPath : ''
                    )
                  }
                  title="ثبت یا ویرایش نشانی کامل ویندوزی این پوشه برای نمایش دقیق‌تر"
                  className="shrink-0 rounded p-1 text-[#5B6573] hover:bg-[#EAE5DA] hover:text-[#1D3250] cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
            {slotInfo.usesBrowserHandle && slotInfo.hasUserPathNote && slotInfo.folderName && (
              <div className="text-[10px] text-[#5B6573]">
                نام پوشه تأییدشده:{' '}
                <span dir="ltr" className="font-mono font-semibold">
                  {slotInfo.folderName}
                </span>
              </div>
            )}
            {isEditingNote && slotInfo.usesBrowserHandle && (
              <div className="flex items-center gap-1.5 pt-0.5">
                <input
                  type="text"
                  dir="ltr"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="مثلاً: D:\Backups\Daftar-Fani"
                  className="min-w-0 flex-1 rounded-md border border-[#CEC8BA] bg-[#FFFFFF] px-2 py-1 font-mono text-[10.5px] text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleSavePathNote(slot)}
                  className="rounded-md bg-[#243B5A] px-2 py-1 text-[10px] font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                >
                  ثبت
                </button>
                <button
                  type="button"
                  onClick={() => setEditingNoteSlot(null)}
                  className="rounded-md border border-[#D7D2C6] bg-[#FAF8F3] px-2 py-1 text-[10px] text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
                >
                  انصراف
                </button>
              </div>
            )}
          </div>
        ) : (
          <p className="text-[10.5px] leading-4 text-[#6B7280]">{hint}</p>
        )}

        {hasVerifyError && slotInfo?.verifyError && (
          <div className="rounded-md border border-[#DFB8B8] bg-[#FBF1F1] px-2 py-1.5 text-[10px] leading-4 text-[#8A2E2E]">
            {slotInfo.verifyError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {isDesktop && isReadonlySystem && slotInfo?.displayPath ? (
            <>
              <button
                type="button"
                onClick={() => void handleOpenFolder(slotInfo.displayPath!)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#243B5A] bg-[#243B5A] px-2 text-[10.5px] font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
              >
                <FolderOpen className="h-3 w-3" />
                <span>باز کردن پوشه</span>
              </button>
              <button
                type="button"
                disabled={isTesting}
                onClick={() => void handleVerifySlot(slot)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#2D6A4F] bg-[#FFFFFF] px-2 text-[10.5px] font-medium text-[#1E4D38] hover:bg-[#EEF6F1] disabled:opacity-60 cursor-pointer"
              >
                {isTesting ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <FlaskConical className="h-3 w-3" />
                )}
                <span>آزمایش نوشتن</span>
              </button>
            </>
          ) : (
            <>
              {connected && perm !== 'granted' && (
                <button
                  type="button"
                  onClick={() => void handleAuthorizeSlot(slot)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#2D6A4F] bg-[#2D6A4F] px-2 text-[10.5px] font-medium text-[#FAF8F3] hover:bg-[#245740] cursor-pointer"
                >
                  <FolderCheck className="h-3 w-3" />
                  <span>تأیید دسترسی</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleConnectSlot(slot)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#243B5A] bg-[#243B5A] px-2 text-[10.5px] font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
              >
                <FolderOpen className="h-3 w-3" />
                <span>{connected ? 'تغییر پوشه' : 'انتخاب پوشه روی هارد'}</span>
              </button>
              {connected && (
                <button
                  type="button"
                  disabled={isTesting}
                  onClick={() => void handleVerifySlot(slot)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#2D6A4F] bg-[#FFFFFF] px-2 text-[10.5px] font-medium text-[#1E4D38] hover:bg-[#EEF6F1] disabled:opacity-60 cursor-pointer"
                >
                  {isTesting ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <FlaskConical className="h-3 w-3" />
                  )}
                  <span>تست نوشتن</span>
                </button>
              )}
              {isDesktop && connected && slotInfo?.hasNativeOsPath && slotInfo?.displayPath && (
                <button
                  type="button"
                  onClick={() => void handleOpenFolder(slotInfo.displayPath!)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D7D2C6] bg-[#FAF8F3] px-2 text-[10.5px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                >
                  <span>باز کردن</span>
                </button>
              )}
              {connected && (
                <button
                  type="button"
                  onClick={() => void handleDisconnectSlot(slot)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D7D2C6] bg-[#FFFFFF] px-2 text-[10.5px] font-medium text-[#5B6573] hover:text-[#9E3B3B] cursor-pointer"
                >
                  <Unlink className="h-3 w-3" />
                  <span>قطع اتصال</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      {/* Split Button: 1-Click Instant Backup (JSON + Excel) + Settings Popover Trigger */}
      <div className="inline-flex h-10 items-stretch overflow-hidden rounded-[var(--app-radius-inner)] border border-[#B9CBBF] bg-[#F2F7F4] shadow-[0_1px_2px_rgba(29,50,80,0.04)]">
        <button
          type="button"
          disabled={busy}
          onClick={onTriggerInstantBackup}
          title="پشتیبان‌گیری فوری روی هارد (ذخیره هم‌زمان JSON و Excel با تاریخ و ساعت شمسی)"
          aria-label="پشتیبان‌گیری فوری JSON و اکسل روی هارد"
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
              title="تغییرات جدیدی از آخرین پشتیبان ثبت شده است"
              aria-hidden="true"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setPopoverOpen((v) => !v)}
          aria-expanded={popoverOpen}
          aria-label="تنظیمات پشتیبان‌گیری خودکار"
          title="تنظیمات مسیرهای ذخیره روی هارد و پشتیبان‌گیری خودکار"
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
          className="app-overlay-elevation animate-modal-in fixed left-3 right-3 top-[68px] z-50 sm:absolute sm:left-0 sm:right-auto sm:top-[calc(100%+8px)] sm:w-[410px] max-h-[82vh] overflow-y-auto rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] p-4 text-right space-y-3"
        >
          {/* Header */}
          <div className="border-b border-[#ECE7DC] pb-2.5 space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D3250]">
              <ShieldCheck className="h-4 w-4 text-[#2D6A4F]" />
              <span>پشتیبان فوری و ذخیره خودکار روی هارد (JSON + اکسل)</span>
            </div>
            <p className="text-[11px] leading-5 text-[#5B6573]">
              نسخه کامل JSON (قابل بازیابی) و اکسل را با تاریخ و ساعت شمسی به‌صورت هم‌زمان در دو مسیر روی هارد ذخیره می‌کند.
            </p>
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
            {prefs.lastSavedLocations && prefs.lastSavedLocations.length > 0 && (
              <div className="border-t border-current/15 pt-1 text-[10px] space-y-0.5">
                <div className="font-semibold">مسیر آخرین ذخیره:</div>
                {prefs.lastSavedLocations.map((loc, idx) => (
                  <div key={idx} dir="ltr" className="break-all font-mono text-left opacity-95">
                    {toPersianDigits(idx + 1)}) {loc}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Primary Instant Export Button */}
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
              <HardDriveDownload className="h-4 w-4" />
            )}
            <span>
              {busy
                ? 'در حال ذخیره فایل‌های JSON و اکسل...'
                : 'ذخیره فوری پشتیبان روی هارد (JSON + اکسل)'}
            </span>
          </button>

          {lastFeedback && (
            <div
              className={`rounded-lg border px-3 py-2 text-[11px] leading-5 whitespace-pre-line ${
                lastFeedback.tone === 'success'
                  ? 'border-[#C6D5C4] bg-[#E7ECE6]/70 text-[#1E4D38]'
                  : 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
              }`}
            >
              {lastFeedback.message}
            </div>
          )}

          {/* Dual Hard-Drive Backup Folders */}
          {supportsPicker && (
            <div className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-[#1D3250]">
                  <HardDrive className="h-4 w-4 text-[#243B5A]" />
                  <span>مسیرهای ذخیره خودکار روی هارد (۲ مکان هم‌زمان)</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    onOpenBackupCenter();
                  }}
                  className="text-[10.5px] font-semibold text-[#243B5A] hover:underline cursor-pointer whitespace-nowrap"
                >
                  تنظیمات پیشرفته ←
                </button>
              </div>
              <p className="text-[10.5px] leading-5 text-[#526071]">
                {isDesktop
                  ? 'مسیر اول پوشه اصلی پشتیبان روی هارد است. با انتخاب مسیر دوم، هر پشتیبان به‌طور هم‌زمان در دو پوشه مختلف ذخیره می‌شود.'
                  : 'می‌توانید دو پوشه روی هارد (مثلاً در دو درایو مجزا) انتخاب کنید تا فایل‌های JSON و اکسل بدون پنجره دانلود مرورگر مستقیماً در هر دو مسیر ذخیره شوند.'}
              </p>

              <div className="space-y-2">
                {renderSlotCard(
                  dualStatus?.primary,
                  isDesktop ? 'مکان ۱ — مسیر اصلی برنامه روی هارد' : 'مکان ۱ — پوشه اول روی هارد',
                  'پوشه اول برای ذخیره مستقیم روی هارد را انتخاب کنید.'
                )}
                {renderSlotCard(
                  dualStatus?.secondary,
                  'مکان ۲ — پوشه پشتیبان دوم روی هارد',
                  'اختیاری ولی توصیه‌شده: یک مسیر دوم (مثلاً روی درایو دیگر یا حافظه جانبی) انتخاب کنید.'
                )}
              </div>

              {folderMsg && (
                <div
                  className={`rounded-md px-2.5 py-1.5 text-[10.5px] font-medium ${
                    folderMsg.tone === 'error'
                      ? 'bg-[#FBF1F1] text-[#9E3B3B]'
                      : 'bg-[#E8EFF7] text-[#1D3250]'
                  }`}
                >
                  {folderMsg.text}
                </div>
              )}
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
                  خروجی خودکار هنگام خروج ایمن از نرم‌افزار
                </strong>
                <span className="block text-[10.5px] text-[#5B6573]">
                  پیش از خروج، فایل‌های JSON و اکسل به‌صورت خودکار در مسیرهای هارد ذخیره می‌شوند.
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
                  در صورت باز ماندن برنامه، در بازه تعیین‌شده خودکار پشتیبان تهیه می‌شود.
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
                  {isDesktop
                    ? 'هشدار پیش از بستن پنجره نرم‌افزار'
                    : 'هشدار پیش از بستن مرورگر یا خاموش شدن سیستم'}
                </strong>
                <span className="block text-[10.5px] text-[#5B6573]">
                  {isDesktop
                    ? 'اگر تغییری پشتیبان‌گیری نشده باشد، پیش از بستن پنجره ویندوز هشدار داده می‌شود.'
                    : 'اگر تغییری ثبت شده و هنوز خروجی گرفته نشده باشد، مرورگر پیش از بستن هشدار می‌دهد.'}
                </span>
              </span>
            </label>
          </div>

          {/* Footer info & Restore Link */}
          <div className="flex items-center justify-between gap-2 border-t border-[#ECE7DC] pt-2.5 text-[10.5px] text-[#788290]">
            <span>
              {isDesktop ? (
                <>
                  ذخیره‌سازی:{' '}
                  <strong className="text-[#2D6A4F]">پوشه محلی ویندوز</strong>
                </>
              ) : (
                <>
                  حافظه مرورگر:{' '}
                  <strong className={storagePersisted ? 'text-[#2D6A4F]' : 'text-[#5B6573]'}>
                    {storagePersisted ? 'محافظت‌شده (دائمی)' : 'استاندارد'}
                  </strong>
                </>
              )}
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
