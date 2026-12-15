import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  Loader2,
  LogOut,
  Power,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { formatFileSize, formatJalaliDateTime } from '../../utils/format';
import { RollingBackupResult } from '../../utils/rollingBackup';

import { AutoBackupExportResult } from '../../utils/autoBackupExporter';
import { useModalLayer } from '../../utils/modalStack';

export type SafeExitPhase = 'confirm' | 'processing' | 'verified' | 'error';

interface SafeExitDialogProps {
  open: boolean;
  phase: SafeExitPhase;
  hasUnsavedChanges: boolean;
  backupResult: RollingBackupResult | null;
  exportedFiles?: AutoBackupExportResult | null;
  autoExportOnExit: boolean;
  onToggleAutoExportOnExit: (next: boolean) => void;
  errorMessage: string | null;
  isDesktop: boolean;
  onStartSafeExit: () => void;
  onFinalizeExit: () => void;
  onQuitDesktopWindow?: () => void;
  onReturnToApp: () => void;
}

export const SafeExitDialog: React.FC<SafeExitDialogProps> = ({
  open,
  phase,
  hasUnsavedChanges,
  backupResult,
  exportedFiles,
  autoExportOnExit,
  onToggleAutoExportOnExit,
  errorMessage,
  isDesktop,
  onStartSafeExit,
  onFinalizeExit,
  onQuitDesktopWindow,
  onReturnToApp,
}) => {
  const modalRank = useModalLayer(
    open && phase !== 'processing',
    onReturnToApp,
    'بازگشت به برنامه'
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="safe-exit-dialog-title"
      style={{ zIndex: 55 + modalRank * 10 }}
      className="fixed inset-0 flex items-center justify-center bg-[#243B5A]/35 p-4"
    >
      <div className="w-full max-w-lg rounded-[var(--app-radius)] border border-[#D7D2C6] bg-[#FFFFFF] p-6 space-y-4 shadow-lg">
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              phase === 'error'
                ? 'bg-[#FBF1F1] text-[#9E3B3B] border border-[#D8B4B4]'
                : phase === 'verified'
                  ? 'bg-[#E7ECE6] text-[#3D6B59] border border-[#C6D5C4]'
                  : 'bg-[#F2EEE6] text-[#243B5A] border border-[#D5C39E]'
            }`}
          >
            {phase === 'processing' ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : phase === 'verified' ? (
              <ShieldCheck className="h-5 w-5" />
            ) : phase === 'error' ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <LogOut className="h-5 w-5" />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <h3 id="safe-exit-dialog-title" className="text-base font-bold text-[#243B5A]">
              {phase === 'processing'
                ? 'در حال ذخیره نهایی و راستی‌آزمایی پشتیبان...'
                : phase === 'verified'
                  ? 'ذخیره و پشتیبان نهایی با موفقیت تأیید شد'
                  : phase === 'error'
                    ? 'خطا در ذخیره‌سازی یا پشتیبان‌گیری نهایی'
                    : 'خروج ایمن از نرم‌افزار'}
            </h3>
            <p className="text-xs text-[#5B6573]">
              {phase === 'confirm' &&
                'پیش از خروج، وضعیت ذخیره‌سازی محلی بررسی شده و یک نسخه پشتیبان کامل راستی‌آزمایی‌شده ثبت می‌شود.'}
              {phase === 'processing' &&
                'لطفاً تا پایان بررسی پایگاه داده، تولید بسته ZIP و کنترل یکپارچگی SHA-256 صبر کنید.'}
              {phase === 'verified' &&
                'تمامی اطلاعات شما ذخیره شده و نسخه پشتیبان تأییدشده آماده است.'}
              {phase === 'error' &&
                'خروج متوقف شد تا اطلاعات شما از دست نرود. می‌توانید مجدداً تلاش کنید یا به برنامه برگردید.'}
            </p>
          </div>
        </div>

        {phase === 'confirm' && hasUnsavedChanges && (
          <div className="rounded-xl border border-[#D8B4B4] bg-[#FBF1F1] px-4 py-3 text-xs leading-6 text-[#9E3B3B]">
            هشدار: در فرم باز فعلی تغییرات ذخیره‌نشده وجود دارد. توصیه می‌شود پیش از خروج دکمه «بازگشت به برنامه» را بزنید و تغییرات فرم را ذخیره کنید؛ با این حال در ادامه وضعیت فعلی پایگاه داده پشتیبانی خواهد شد.
          </div>
        )}

        {phase === 'confirm' && (
          <label className="flex items-start gap-2.5 rounded-xl border border-[#C6D5C4] bg-[#F2F7F4] px-3.5 py-3 text-xs text-[#1E4D38] cursor-pointer">
            <input
              type="checkbox"
              checked={autoExportOnExit}
              onChange={(e) => onToggleAutoExportOnExit(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#9CB8A7] accent-[#2D6A4F]"
            />
            <span className="leading-5">
              <strong className="font-semibold">
                ذخیره خودکار نسخه پشتیبان کامل (JSON و Excel) با تاریخ و ساعت شمسی روی هارد
              </strong>
              <span className="block text-[11px] text-[#3B6251]">
                پیش از خروج، هر دو فایل JSON (قابل بازیابی) و اکسل تمام اطلاعات به‌صورت خودکار در مسیرهای تعیین‌شده روی هارد ذخیره می‌شوند.
              </span>
            </span>
          </label>
        )}

        {phase === 'processing' && (
          <div className="space-y-2 rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-4 py-3 text-xs text-[#263448]">
            <div className="flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#243B5A]" />
              <span>تکمیل عملیات ذخیره‌سازی و تهیه پشتیبان دو‌نسله (Backup-Latest / Backup-Previous)...</span>
            </div>
          </div>
        )}

        {phase === 'verified' && backupResult && (
          <div className="space-y-2 rounded-xl border border-[#C6D5C4] bg-[#E7ECE6]/70 px-4 py-3 text-xs text-[#263448]">
            <div className="flex items-center gap-2 font-semibold text-[#3D6B59]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>سلامت فایل پشتیبان و یکپارچگی SHA-256 تأیید شد</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 pt-1 text-[11px] sm:grid-cols-2">
              <div>
                <span className="text-[#5B6573]">زمان ثبت: </span>
                <span className="font-semibold tabular-nums text-[#243B5A]">
                  {backupResult.savedAt ? formatJalaliDateTime(backupResult.savedAt) : 'اکنون'}
                </span>
              </div>
              <div>
                <span className="text-[#5B6573]">حجم بسته تأییدشده: </span>
                <span className="font-semibold tabular-nums text-[#243B5A]">
                  {typeof backupResult.sizeBytes === 'number'
                    ? formatFileSize(backupResult.sizeBytes)
                    : 'تأییدشده'}
                </span>
              </div>
            </div>
            {isDesktop && backupResult.latestPath && (
              <div className="space-y-1 border-t border-[#C6D5C4]/70 pt-2 text-[11px]">
                <div className="flex items-center gap-1.5 font-medium text-[#243B5A]">
                  <HardDrive className="h-3.5 w-3.5 text-[#3D6B59]" />
                  <span>نگهداری دو‌نسله در پوشه Backups فعال است:</span>
                </div>
                <div dir="ltr" className="break-all font-mono text-[10px] text-[#263448]">
                  Latest: {backupResult.latestPath}
                </div>
                {backupResult.previousPath && (
                  <div dir="ltr" className="break-all font-mono text-[10px] text-[#5B6573]">
                    Previous: {backupResult.previousPath}
                  </div>
                )}
              </div>
            )}
            {exportedFiles?.ok && (
              <div className="space-y-1.5 border-t border-[#C6D5C4]/70 pt-2 text-[11px] text-[#1E4D38]">
                <div className="font-semibold">
                  فایل‌های پشتیبان JSON و اکسل با موفقیت در{' '}
                  {exportedFiles.savedLocations.length >= 2
                    ? `${exportedFiles.savedLocations.length} مسیر روی هارد`
                    : 'مسیر زیر روی هارد'}{' '}
                  ذخیره شدند:
                </div>
                {exportedFiles.savedLocations.map((loc, idx) => (
                  <div key={idx} className="rounded-md bg-[#FFFFFF]/70 px-2 py-1 text-[10.5px] text-[#1D3250]">
                    <span className="font-semibold">{loc.label}: </span>
                    <span dir="ltr" className="break-all font-mono">
                      {loc.locationPath}
                    </span>
                  </div>
                ))}
                <div className="break-all text-[10.5px] text-[#263448]">
                  • {exportedFiles.jsonFileName}
                </div>
                <div className="break-all text-[10.5px] text-[#263448]">
                  • {exportedFiles.excelFileName}
                </div>
              </div>
            )}
          </div>
        )}

        {phase === 'error' && (
          <div className="rounded-xl border border-[#D8B4B4] bg-[#FBF1F1] px-4 py-3 text-xs leading-6 text-[#9E3B3B]">
            {errorMessage || 'خطای نامشخص در ذخیره‌سازی یا راستی‌آزمایی پشتیبان.'}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          {phase !== 'processing' && (
            <button
              type="button"
              onClick={onReturnToApp}
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-4 py-2 text-xs font-medium text-[#263448] hover:bg-[#E5EBF2] cursor-pointer"
            >
              بازگشت به برنامه
            </button>
          )}

          {phase === 'confirm' && (
            <button
              type="button"
              onClick={onStartSafeExit}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-medium text-[#FAF8F3] cursor-pointer ${
                hasUnsavedChanges
                  ? 'border-[#9E3B3B] bg-[#9E3B3B] hover:bg-[#822E2E]'
                  : 'border-[#243B5A] bg-[#243B5A] hover:bg-[#354F73]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              <span>ذخیره نهایی، پشتیبان‌گیری و خروج</span>
            </button>
          )}

          {phase === 'error' && (
            <button
              type="button"
              onClick={onStartSafeExit}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>تلاش مجدد برای پشتیبان و خروج</span>
            </button>
          )}

          {phase === 'verified' && (
            <>
              <button
                type="button"
                onClick={onFinalizeExit}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>خروج از نشست کاری</span>
              </button>
              {isDesktop && onQuitDesktopWindow && (
                <button
                  type="button"
                  onClick={onQuitDesktopWindow}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#3D6B59] bg-[#3D6B59] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#315849] cursor-pointer"
                >
                  <Power className="h-4 w-4" />
                  <span>بستن کامل نرم‌افزار</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
