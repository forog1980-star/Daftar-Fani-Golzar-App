import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileJson,
  Package,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../../../utils/format';
import {
  buildEmptyContentPackSchemaTemplate,
  getDomainById,
  validateKnowledgeContentPack,
} from '../registry';
import { KnowledgeContentPack } from '../types';

interface ContentPackManagerModalProps {
  open: boolean;
  builtInPacks: KnowledgeContentPack[];
  importedPacks: KnowledgeContentPack[];
  onClose: () => void;
  onInstallPack: (pack: KnowledgeContentPack) => Promise<void>;
  onDeleteImportedPack: (packId: string) => Promise<void>;
}

export const ContentPackManagerModal: React.FC<ContentPackManagerModalProps> = ({
  open,
  builtInPacks,
  importedPacks,
  onClose,
  onInstallPack,
  onDeleteImportedPack,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  if (!open) return null;

  const handleDownloadTemplate = () => {
    const template = buildEmptyContentPackSchemaTemplate();
    const blob = new Blob([JSON.stringify(template, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'knowledge-content-pack-template-v1.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrors([]);
    setSuccessMessage(null);
    setImporting(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setErrors(['فایل انتخاب‌شده ساختار JSON معتبر ندارد.']);
        return;
      }

      const result = validateKnowledgeContentPack(parsed);
      if (!result.valid || !result.pack) {
        setErrors(result.errors);
        return;
      }

      await onInstallPack(result.pack);
      setSuccessMessage(
        `بسته «${result.pack.packTitle}» با ${toPersianDigits(result.pack.lessons.length)} درس و ${toPersianDigits(result.pack.glossaryTerms?.length ?? 0)} اصطلاح با موفقیت بارگذاری شد.`
      );
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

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
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
            aria-label="بستن پنجره"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <p className="text-xs leading-6 text-[#5B6573]">
            ساختار داده‌ای «مرکز دانش و آموزش دفتر فنی» به‌صورت مستقل از رابط کاربری طراحی شده است. بسته‌های آموزشی تأییدشده آینده را می‌توانید بدون تغییر کد از همین بخش بارگذاری، اعتبارسنجی و بروزرسانی کنید. داده‌ها صرفاً در فضای محلی مستقل مرکز دانش ذخیره می‌شوند.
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
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>{importing ? 'در حال اعتبارسنجی...' : 'بارگذاری بسته محتوایی JSON'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-4 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>دانلود قالب خالی JSON (Schema)</span>
            </button>
          </div>

          {/* Feedback */}
          {successMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-[#C6DFD7] bg-[#F2F8F5] p-3 text-xs text-[#2E524E]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {errors.length > 0 && (
            <div className="rounded-xl border border-[#EAD4D4] bg-[#FDF7F7] p-3.5 space-y-1.5 text-xs text-[#8E3535]">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>خطا در اعتبارسنجی ساختار بسته محتوایی:</span>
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
              بسته‌های محتوایی بارگذاری‌شده ({toPersianDigits(builtInPacks.length + importedPacks.length)})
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
                {[...builtInPacks.map((p) => ({ pack: p, builtIn: true })), ...importedPacks.map((p) => ({ pack: p, builtIn: false }))].map(
                  ({ pack, builtIn }) => {
                    const dom = getDomainById(pack.domainId);
                    return (
                      <div
                        key={pack.packId}
                        className="flex flex-wrap items-center justify-between gap-2 p-3.5"
                      >
                        <div className="space-y-0.5">
                          <div className="text-xs font-bold text-[#1D3250]">{pack.packTitle}</div>
                          <div className="text-[11px] text-[#667180] tabular-nums">
                            {dom?.title ?? pack.domainId} · نسخه {toPersianDigits(pack.contentVersion)} ·{' '}
                            {toPersianDigits(pack.lessons.length)} درس ·{' '}
                            {toPersianDigits(pack.glossaryTerms?.length ?? 0)} اصطلاح · بازبینی:{' '}
                            {toPersianDigits(pack.lastReviewedAt)}
                          </div>
                        </div>

                        {builtIn ? (
                          <span className="text-[11px] font-medium text-[#2E524E]">بسته داخلی</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onDeleteImportedPack(pack.packId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#EAD4D4] px-2.5 py-1 text-[11px] text-[#9B3B3B] hover:bg-[#FDF7F7] cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>حذف بسته</span>
                          </button>
                        )}
                      </div>
                    );
                  }
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
