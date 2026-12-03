import React, { useMemo, useState } from 'react';
import { Building2, Check, Image as ImageIcon, Layers, Search, Sparkles, X } from 'lucide-react';
import { GolzarImageRecord, MediaLibraryCategory } from '../../types';
import { formatFileSize, toPersianDigits } from '../../utils/format';

export interface MediaLibraryPickedItem {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  caption: string;
  organizationName?: string;
}

interface MediaLibraryPickerModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  images: GolzarImageRecord[];
  multiSelect?: boolean;
  defaultFilter?: 'all' | 'partners' | 'general' | 'rotating';
  onClose: () => void;
  onSelect: (items: MediaLibraryPickedItem[]) => void | Promise<void>;
}

function getEffectiveCategory(img: GolzarImageRecord): MediaLibraryCategory {
  return img.category ?? 'golzar-rotating';
}

function getCategoryLabel(img: GolzarImageRecord): string {
  const cat = getEffectiveCategory(img);
  if (cat === 'partner-logo') return 'لوگوی شرکت / مؤسسه همکار';
  if (cat === 'partner-photo') return 'تصویر شرکت / مؤسسه همکار';
  if (cat === 'general-media') return 'تصویر عمومی / خارج از پروژه';
  return 'تصویر چرخشی گلزار شهدا';
}

export const MediaLibraryPickerModal: React.FC<MediaLibraryPickerModalProps> = ({
  open,
  title = 'انتخاب از بانک تصاویر و لوگوهای همکاران',
  subtitle = 'تصاویر و لوگوهای ذخیره‌شده در بانک رسانه سامانه را انتخاب و در این بخش استفاده کنید.',
  images,
  multiSelect = false,
  defaultFilter = 'all',
  onClose,
  onSelect,
}) => {
  const [filter, setFilter] = useState<'all' | 'partners' | 'general' | 'rotating'>(defaultFilter);
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return images.filter((img) => {
      const cat = getEffectiveCategory(img);
      if (filter === 'partners' && cat !== 'partner-logo' && cat !== 'partner-photo') return false;
      if (filter === 'general' && cat !== 'general-media') return false;
      if (filter === 'rotating' && cat !== 'golzar-rotating' && !img.showInRotatingGallery) {
        return false;
      }
      if (!q) return true;
      const hay = [
        img.caption,
        img.organizationName,
        img.organizationRole,
        img.tags,
        img.fileName,
        getCategoryLabel(img),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [images, filter, query]);

  if (!open) return null;

  const toPicked = (img: GolzarImageRecord): MediaLibraryPickedItem => {
    const labelParts = [img.organizationName, img.caption].filter((s) => s && s.trim());
    return {
      id: img.id,
      fileName: img.fileName,
      mimeType: img.mimeType,
      sizeBytes: img.sizeBytes,
      dataUrl: img.dataUrl,
      caption: labelParts.join(' — ') || 'تصویر انتخاب‌شده از بانک رسانه',
      organizationName: img.organizationName,
    };
  };

  const handleCardClick = async (img: GolzarImageRecord) => {
    if (!multiSelect) {
      setSubmitting(true);
      try {
        await onSelect([toPicked(img)]);
        onClose();
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSelectedIds((prev) =>
      prev.includes(img.id) ? prev.filter((id) => id !== img.id) : [...prev, img.id]
    );
  };

  const handleConfirmMulti = async () => {
    if (selectedIds.length === 0) return;
    setSubmitting(true);
    try {
      const picked = images
        .filter((img) => selectedIds.includes(img.id))
        .map(toPicked);
      await onSelect(picked);
      setSelectedIds([]);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const partnerCount = images.filter((i) => {
    const c = getEffectiveCategory(i);
    return c === 'partner-logo' || c === 'partner-photo';
  }).length;
  const generalCount = images.filter((i) => getEffectiveCategory(i) === 'general-media').length;
  const rotatingCount = images.filter(
    (i) => getEffectiveCategory(i) === 'golzar-rotating' || i.showInRotatingGallery
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D3250]/45 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="animate-modal-in flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#DFD8CA] bg-[#FFFFFF] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E8E5DE] bg-[#FAF8F3] px-5 py-4">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#1D3250]">{title}</h3>
            <p className="mt-0.5 text-xs text-[#5B6573]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DFD8CA] bg-[#FFFFFF] text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#ECE7DC] bg-[#FFFFFF] px-5 py-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] p-1">
            {(
              [
                { key: 'all', label: `همه (${toPersianDigits(images.length)})`, icon: Layers },
                {
                  key: 'partners',
                  label: `شرکت‌ها و مؤسسات (${toPersianDigits(partnerCount)})`,
                  icon: Building2,
                },
                {
                  key: 'general',
                  label: `عمومی و خارج از پروژه (${toPersianDigits(generalCount)})`,
                  icon: ImageIcon,
                },
                {
                  key: 'rotating',
                  label: `تصاویر چرخشی (${toPersianDigits(rotatingCount)})`,
                  icon: Sparkles,
                },
              ] as const
            ).map((tabItem) => {
              const Icon = tabItem.icon;
              const active = filter === tabItem.key;
              return (
                <button
                  key={tabItem.key}
                  type="button"
                  onClick={() => setFilter(tabItem.key)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#243B5A] text-[#FAF8F3]'
                      : 'text-[#5B6573] hover:bg-[#FFFFFF] hover:text-[#243B5A]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tabItem.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[200px] flex-1 sm:max-w-[260px]">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#788290]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جست‌وجو نام شرکت، عنوان یا برچسب..."
              className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] py-1.5 pr-8 pl-3 text-xs text-[#263448] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>
        </div>

        {/* Grid Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#D7D2C6] bg-[#FAF8F3] py-12 text-center">
              <ImageIcon className="h-7 w-7 text-[#9BA3AE]" />
              <div className="text-xs font-medium text-[#243B5A]">
                {images.length === 0
                  ? 'هنوز تصویری در بانک تصاویر و لوگوهای همکاران ثبت نشده است.'
                  : 'تصویری مطابق فیلتر یا جست‌وجوی فعلی یافت نشد.'}
              </div>
              <p className="max-w-md text-[11px] text-[#788290]">
                از بخش «پشتیبانی و تنظیمات ← مدیریت تصاویر و بانک رسانه» می‌توانید لوگوهای شرکت‌ها و
                مؤسسات همکار و تصاویر عمومی را یک‌بار ثبت کرده و در همه جای نرم‌افزار استفاده کنید.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filtered.map((img) => {
                const isSelected = selectedIds.includes(img.id);
                const cat = getEffectiveCategory(img);
                const isLogo = cat === 'partner-logo';
                const displayTitle =
                  img.organizationName && img.caption
                    ? `${img.organizationName} — ${img.caption}`
                    : img.organizationName || img.caption || 'تصویر بدون عنوان';

                return (
                  <button
                    key={img.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCardClick(img)}
                    className={`group relative flex flex-col overflow-hidden rounded-xl border text-right transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#243B5A] bg-[#E5EBF2]/45 ring-2 ring-[#243B5A]/25'
                        : 'border-[#E2DDD2] bg-[#FAF8F3] hover:border-[#243B5A]/60 hover:bg-[#FFFFFF]'
                    }`}
                  >
                    <div
                      className={`relative aspect-[4/3] w-full overflow-hidden ${
                        isLogo ? 'bg-[#FFFFFF] p-3 flex items-center justify-center' : 'bg-[#ECE8DF]'
                      }`}
                    >
                      <img
                        src={img.dataUrl}
                        alt={displayTitle}
                        referrerPolicy="no-referrer"
                        className={
                          isLogo
                            ? 'max-h-full max-w-full object-contain'
                            : 'h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]'
                        }
                      />
                      {isSelected && (
                        <span className="absolute top-2 left-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#243B5A] text-white shadow">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-1 p-2.5">
                      <div className="line-clamp-2 text-xs font-medium text-[#1D3250]">
                        {displayTitle}
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#788290]">
                        <span className="truncate">{getCategoryLabel(img)}</span>
                        <span className="shrink-0 tabular-nums">{formatFileSize(img.sizeBytes)}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E8E5DE] bg-[#FAF8F3] px-5 py-3">
          <span className="text-xs text-[#5B6573]">
            {multiSelect
              ? selectedIds.length > 0
                ? `${toPersianDigits(selectedIds.length)} تصویر انتخاب شده است`
                : 'یک یا چند تصویر را انتخاب کنید'
              : 'روی تصویر مورد نظر کلیک کنید تا فوراً جای‌گذاری شود'}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#263448] hover:bg-[#F2EEE6] cursor-pointer"
            >
              انصراف
            </button>
            {multiSelect && (
              <button
                type="button"
                disabled={selectedIds.length === 0 || submitting}
                onClick={() => void handleConfirmMulti()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-45 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>
                  افزودن {selectedIds.length > 0 ? `(${toPersianDigits(selectedIds.length)})` : ''}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
