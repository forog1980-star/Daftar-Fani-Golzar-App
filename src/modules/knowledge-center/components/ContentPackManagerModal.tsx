import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  Package,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../../../utils/format';
import { saveKnowledgeJsonFile } from '../fileTransfer';
import {
  analyzePackDeleteImpact,
  analyzePackReplacementDiff,
  buildEmptyContentPackSchemaTemplate,
  getDomainById,
  validateKnowledgeContentPack,
} from '../registry';
import {
  KnowledgeBookmark,
  KnowledgeContentPack,
  KnowledgeFavorite,
  KnowledgePackDeleteImpact,
  KnowledgePackDiffSummary,
  KnowledgeReadingHistoryEntry,
  KnowledgeUserNote,
} from '../types';

interface ContentPackManagerModalProps {
  open: boolean;
  builtInPacks: KnowledgeContentPack[];
  importedPacks: KnowledgeContentPack[];
  notes: KnowledgeUserNote[];
  favorites: KnowledgeFavorite[];
  bookmarks: KnowledgeBookmark[];
  history: KnowledgeReadingHistoryEntry[];
  onClose: () => void;
  onInstallPack: (pack: KnowledgeContentPack) => Promise<void>;
  onDeleteImportedPack: (packId: string) => Promise<void>;
}

interface PendingReplacement {
  incomingPack: KnowledgeContentPack;
  diff: KnowledgePackDiffSummary;
  warnings: string[];
}

export const ContentPackManagerModal: React.FC<ContentPackManagerModalProps> = ({
  open,
  builtInPacks,
  importedPacks,
  notes,
  favorites,
  bookmarks,
  history,
  onClose,
  onInstallPack,
  onDeleteImportedPack,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingReplacement, setPendingReplacement] = useState<PendingReplacement | null>(null);
  const [pendingDeleteImpact, setPendingDeleteImpact] = useState<KnowledgePackDeleteImpact | null>(
    null
  );

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        if (pendingReplacement) {
          setPendingReplacement(null);
        } else if (pendingDeleteImpact) {
          setPendingDeleteImpact(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, pendingReplacement, pendingDeleteImpact, onClose]);

  if (!open) return null;

  const clearFeedback = () => {
    setErrors([]);
    setWarnings([]);
    setSuccessMessage(null);
  };

  const handleDownloadTemplate = async () => {
    clearFeedback();
    const template = buildEmptyContentPackSchemaTemplate();
    const outcome = await saveKnowledgeJsonFile(
      'knowledge-content-pack-template-v1.json',
      template,
      'exports'
    );
    if (outcome.cancelled) return;
    if (outcome.ok) {
      setSuccessMessage(
        outcome.savedPath
          ? `قالب استاندارد JSON با موفقیت در مسیر «${outcome.savedPath}» ذخیره شد.`
          : `قالب استاندارد JSON با نام «${outcome.filename}» دانلود شد.`
      );
    } else {
      setErrors([outcome.error || 'دانلود قالب استاندارد JSON ناموفق بود.']);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    clearFeedback();
    setPendingReplacement(null);
    setPendingDeleteImpact(null);
    setBusy(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setErrors(['فایل انتخاب‌شده ساختار JSON معتبر ندارد.']);
        return;
      }

      const result = validateKnowledgeContentPack(parsed, {
        existingPacks: importedPacks,
        builtInPacks,
        allowSamePackIdUpdate: true,
      });

      if (!result.valid || !result.pack) {
        setErrors(result.errors);
        if (result.warnings && result.warnings.length > 0) {
          setWarnings(result.warnings);
        }
        return;
      }

      const existingSamePack = importedPacks.find((p) => p.packId === result.pack!.packId);
      if (existingSamePack) {
        // Explicit version diff & confirmation required — never overwrite silently (Section D)
        const diff = analyzePackReplacementDiff(existingSamePack, result.pack, {
          notes,
          favorites,
          bookmarks,
          history,
        });
        setPendingReplacement({
          incomingPack: result.pack,
          diff,
          warnings: result.warnings ?? [],
        });
        return;
      }

      await onInstallPack(result.pack);
      if (result.warnings && result.warnings.length > 0) {
        setWarnings(result.warnings);
      }
      setSuccessMessage(
        `بسته «${result.pack.packTitle}» (نسخه ${toPersianDigits(result.pack.contentVersion)}) با ${toPersianDigits(result.pack.lessons.length)} درس و ${toPersianDigits(result.pack.glossaryTerms?.length ?? 0)} اصطلاح با موفقیت بارگذاری شد.`
      );
    } catch (err) {
      setErrors([
        err instanceof Error
          ? err.message
          : 'ذخیره بسته محتوایی در حافظه محلی با خطا مواجه شد.',
      ]);
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmReplacement = async () => {
    if (!pendingReplacement) return;
    clearFeedback();
    setBusy(true);
    try {
      const pack = pendingReplacement.incomingPack;
      await onInstallPack(pack);
      if (pendingReplacement.warnings.length > 0) {
        setWarnings(pendingReplacement.warnings);
      }
      setSuccessMessage(
        `بسته «${pack.packTitle}» با موفقیت به نسخه ${toPersianDigits(pack.contentVersion)} جایگزین شد. یادداشت‌های شخصی شما بدون تغییر حفظ شدند.`
      );
      setPendingReplacement(null);
    } catch (err) {
      setErrors([
        err instanceof Error ? err.message : 'جایگزینی بسته محتوایی با خطا مواجه شد.',
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestDeletePack = (pack: KnowledgeContentPack) => {
    clearFeedback();
    setPendingReplacement(null);
    const impact = analyzePackDeleteImpact(pack, {
      notes,
      favorites,
      bookmarks,
      history,
    });
    setPendingDeleteImpact(impact);
  };

  const handleConfirmDeletePack = async () => {
    if (!pendingDeleteImpact) return;
    clearFeedback();
    setBusy(true);
    try {
      const title = pendingDeleteImpact.packTitle;
      await onDeleteImportedPack(pendingDeleteImpact.packId);
      setPendingDeleteImpact(null);
      setSuccessMessage(
        `بسته «${title}» حذف شد. یادداشت‌های شخصی و سوابق مطالعه شما حفظ شده‌اند و در صورت بارگذاری مجدد بسته دوباره متصل خواهند شد.`
      );
    } catch (err) {
      setErrors([
        err instanceof Error ? err.message : 'حذف بسته محتوایی با خطا مواجه شد.',
      ]);
    } finally {
      setBusy(false);
    }
  };

  const totalAffectedReplace = pendingReplacement
    ? pendingReplacement.diff.affectedNotesCount +
      pendingReplacement.diff.affectedFavoritesCount +
      pendingReplacement.diff.affectedBookmarksCount +
      pendingReplacement.diff.affectedHistoryCount
    : 0;

  const totalAffectedDelete = pendingDeleteImpact
    ? pendingDeleteImpact.affectedNotesCount +
      pendingDeleteImpact.affectedFavoritesCount +
      pendingDeleteImpact.affectedBookmarksCount +
      pendingDeleteImpact.affectedHistoryCount
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D3250]/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kc-pack-modal-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] shadow-xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#EFECE4] bg-[#FAF8F3] px-5 py-4">
          <div className="flex items-center gap-2">
            <Package className="h-4.5 w-4.5 text-[#2E524E]" />
            <h3 id="kc-pack-modal-title" className="text-sm sm:text-base font-bold text-[#1D3250]">
              مدیریت بسته‌های محتوایی استاندارد (JSON)
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] text-[#5B6573] hover:text-[#1D3250] disabled:opacity-50 cursor-pointer"
            aria-label="بستن پنجره"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <p className="text-xs leading-6 text-[#5B6573]">
            ساختار داده‌ای «مرکز دانش و آموزش دفتر فنی» به‌صورت مستقل از رابط کاربری طراحی شده است. بسته‌های آموزشی تأییدشده آینده را می‌توانید بدون تغییر کد از همین بخش بارگذاری، اعتبارسنجی دقیق، مقایسه و بروزرسانی کنید. داده‌ها صرفاً در پایگاه محلی مستقل مرکز دانش ذخیره می‌شوند و به پایگاه داده اصلی نرم‌افزار یا Supabase متصل نیستند.
          </p>

          {/* Actions Row */}
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>{busy ? 'در حال پردازش...' : 'بارگذاری بسته محتوایی JSON'}</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadTemplate}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-4 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>دانلود قالب خالی JSON (Schema)</span>
            </button>
          </div>

          {/* Explicit Replacement Diff & Confirmation Panel (Section D) */}
          {pendingReplacement && (
            <div className="rounded-xl border border-[#C8B07B] bg-[#FBF7EE] p-4 space-y-3 text-xs">
              <div className="flex items-start gap-2">
                <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-[#8A6D2D]" />
                <div className="space-y-1">
                  <div className="font-bold text-[#1D3250]">
                    بسته با شناسه «
                    <span dir="ltr" className="inline-block [unicode-bidi:isolate] font-mono">
                      {pendingReplacement.diff.packId}
                    </span>
                    » از قبل نصب است — تأیید جایگزینی
                  </div>
                  <div className="text-[#5B6573] leading-6">
                    نسخه فعلی:{' '}
                    <span dir="ltr" className="inline-block [unicode-bidi:isolate] font-mono font-bold text-[#1D3250]">
                      {pendingReplacement.diff.existingVersion}
                    </span>{' '}
                    ← نسخه جدید:{' '}
                    <span dir="ltr" className="inline-block [unicode-bidi:isolate] font-mono font-bold text-[#2E524E]">
                      {pendingReplacement.diff.incomingVersion}
                    </span>
                  </div>
                </div>
              </div>

              {pendingReplacement.diff.isDowngrade && (
                <div className="flex items-start gap-2 rounded-lg border border-[#E6C2C2] bg-[#FDF4F4] p-2.5 text-[#8E3535]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    هشدار بازگشت نسخه (Downgrade): نسخه فایل انتخاب‌شده قدیمی‌تر از نسخه فعلی نصب‌شده است.
                  </span>
                </div>
              )}

              {pendingReplacement.diff.isSameVersion && (
                <div className="rounded-lg border border-[#E5DEC9] bg-[#FFFFFF] px-3 py-2 text-[11px] text-[#5B6573]">
                  شماره نسخه بسته جدید با نسخه فعلی یکسان است.
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 tabular-nums">
                <div className="rounded-lg border border-[#E5DEC9] bg-[#FFFFFF] p-2 text-center">
                  <div className="text-[11px] text-[#667180]">درس جدید</div>
                  <div className="text-sm font-bold text-[#2E524E]">
                    {toPersianDigits(pendingReplacement.diff.addedLessonIds.length)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E5DEC9] bg-[#FFFFFF] p-2 text-center">
                  <div className="text-[11px] text-[#667180]">درس ویرایش‌شده</div>
                  <div className="text-sm font-bold text-[#243B5A]">
                    {toPersianDigits(pendingReplacement.diff.updatedLessonIds.length)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E5DEC9] bg-[#FFFFFF] p-2 text-center">
                  <div className="text-[11px] text-[#667180]">درس حذف‌شده</div>
                  <div className="text-sm font-bold text-[#8E3535]">
                    {toPersianDigits(pendingReplacement.diff.removedLessonIds.length)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E5DEC9] bg-[#FFFFFF] p-2 text-center">
                  <div className="text-[11px] text-[#667180]">اصطلاحات (قبل ← بعد)</div>
                  <div className="text-sm font-bold text-[#1D3250]">
                    {toPersianDigits(pendingReplacement.diff.existingGlossaryCount)} ←{' '}
                    {toPersianDigits(pendingReplacement.diff.incomingGlossaryCount)}
                  </div>
                </div>
              </div>

              {totalAffectedReplace > 0 && (
                <div className="rounded-lg border border-[#E5DEC9] bg-[#FFFFFF] p-2.5 text-[11px] leading-6 text-[#5B6573] tabular-nums">
                  تأثیر بر داده‌های مطالعه شخصی در درس‌های حذف‌شده:{' '}
                  {toPersianDigits(pendingReplacement.diff.affectedNotesCount)} یادداشت ·{' '}
                  {toPersianDigits(pendingReplacement.diff.affectedFavoritesCount)} علاقه‌مندی ·{' '}
                  {toPersianDigits(pendingReplacement.diff.affectedBookmarksCount)} نشانه ·{' '}
                  {toPersianDigits(pendingReplacement.diff.affectedHistoryCount)} سابقه مطالعه.
                  <strong className="block text-[#2E524E] mt-0.5">
                    هیچ یادداشت یا سابقه شخصی حذف نخواهد شد و صرفاً وضعیت ارجاع آن‌ها نشان داده می‌شود.
                  </strong>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmReplacement}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>تأیید و جایگزینی بسته</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingReplacement(null)}
                  className="h-9 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-3.5 text-xs text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
                >
                  انصراف
                </button>
              </div>
            </div>
          )}

          {/* Explicit Delete Confirmation Panel (Section D) */}
          {pendingDeleteImpact && (
            <div className="rounded-xl border border-[#E6C2C2] bg-[#FDF7F7] p-4 space-y-3 text-xs">
              <div className="flex items-start gap-2 text-[#8E3535]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <div className="font-bold">
                    آیا از حذف بسته «{pendingDeleteImpact.packTitle}» مطمئن هستید؟
                  </div>
                  <p className="text-[11px] leading-6 text-[#6B3B3B] tabular-nums">
                    این بسته شامل {toPersianDigits(pendingDeleteImpact.lessonCount)} درس و{' '}
                    {toPersianDigits(pendingDeleteImpact.glossaryCount)} اصطلاح واژه‌نامه است.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-[#EFE0E0] bg-[#FFFFFF] p-2.5 text-[11px] leading-6 text-[#5B6573] tabular-nums">
                {totalAffectedDelete > 0 ? (
                  <>
                    داده‌های شخصی مرتبط با این بسته:{' '}
                    {toPersianDigits(pendingDeleteImpact.affectedNotesCount)} یادداشت ·{' '}
                    {toPersianDigits(pendingDeleteImpact.affectedFavoritesCount)} علاقه‌مندی ·{' '}
                    {toPersianDigits(pendingDeleteImpact.affectedBookmarksCount)} نشانه ·{' '}
                    {toPersianDigits(pendingDeleteImpact.affectedHistoryCount)} سابقه مطالعه.
                  </>
                ) : (
                  <>هیچ یادداشت یا نشانه‌ای به درس‌های این بسته متصل نیست.</>
                )}
                <strong className="block text-[#2E524E] mt-0.5">
                  یادداشت‌های شخصی، علاقه‌مندی‌ها، نشانه‌ها و سوابق شما هرگز حذف نمی‌شوند و در صورت بارگذاری مجدد بسته دوباره به درس‌ها متصل خواهند شد.
                </strong>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmDeletePack}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#9B3B3B] px-4 text-xs font-medium text-[#FFFFFF] hover:bg-[#7F2E2E] disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>تأیید حذف بسته</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingDeleteImpact(null)}
                  className="h-9 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-3.5 text-xs text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
                >
                  انصراف
                </button>
              </div>
            </div>
          )}

          {/* Feedback */}
          {successMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-[#C6DFD7] bg-[#F2F8F5] p-3 text-xs text-[#2E524E]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-xl border border-[#E5D5A8] bg-[#FBF7EE] p-3.5 space-y-1.5 text-xs text-[#7A5E21]">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>هشدارهای ساختاری (غیرمسدودکننده):</span>
              </div>
              <ul className="list-disc list-inside space-y-1 pr-1">
                {warnings.map((warn, i) => (
                  <li key={i}>{warn}</li>
                ))}
              </ul>
            </div>
          )}

          {errors.length > 0 && (
            <div className="rounded-xl border border-[#EAD4D4] bg-[#FDF7F7] p-3.5 space-y-1.5 text-xs text-[#8E3535]">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>خطا در اعتبارسنجی یا ذخیره بسته محتوایی:</span>
              </div>
              <ul className="list-disc list-inside space-y-1 pr-1">
                {errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Installed Packs List */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-bold text-[#1D3250]">
              بسته‌های محتوایی بارگذاری‌شده (
              {toPersianDigits(builtInPacks.length + importedPacks.length)})
            </h4>

            {builtInPacks.length + importedPacks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D7D2C6] bg-[#FAF8F3] p-5 text-center space-y-1.5">
                <FileJson className="mx-auto h-6 w-6 text-[#B99A62]" />
                <div className="text-xs font-semibold text-[#1D3250]">
                  هنوز بسته آموزشی بارگذاری نشده است
                </div>
                <p className="text-[11px] leading-5 text-[#667180]">
                  ساختار فنی برای دریافت بسته‌های تأییدشده «آموزش بودجه» و «آموزش برنامه‌ریزی» کاملاً آماده است.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EFECE4] rounded-xl border border-[#E2DDD2]">
                {[
                  ...builtInPacks.map((p) => ({ pack: p, builtIn: true })),
                  ...importedPacks.map((p) => ({ pack: p, builtIn: false })),
                ].map(({ pack, builtIn }) => {
                  const dom = getDomainById(pack.domainId);
                  return (
                    <div
                      key={pack.packId}
                      className="flex flex-wrap items-center justify-between gap-2 p-3.5"
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-[#1D3250]">{pack.packTitle}</div>
                        <div className="text-[11px] text-[#667180] tabular-nums">
                          {dom?.title ?? pack.domainId} · نسخه{' '}
                          <span dir="ltr" className="inline-block [unicode-bidi:isolate]">
                            {toPersianDigits(pack.contentVersion)}
                          </span>{' '}
                          · {toPersianDigits(pack.lessons.length)} درس ·{' '}
                          {toPersianDigits(pack.glossaryTerms?.length ?? 0)} اصطلاح · بازبینی:{' '}
                          <span dir="ltr" className="inline-block [unicode-bidi:isolate]">
                            {toPersianDigits(pack.lastReviewedAt)}
                          </span>
                        </div>
                      </div>

                      {builtIn ? (
                        <span className="text-[11px] font-medium text-[#2E524E]">بسته داخلی</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRequestDeletePack(pack)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#EAD4D4] px-2.5 py-1 text-[11px] text-[#9B3B3B] hover:bg-[#FDF7F7] disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>حذف بسته</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
