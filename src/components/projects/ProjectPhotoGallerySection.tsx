import React, { useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Eye,
  FolderHeart,
  Image as ImageIcon,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { GolzarImageRecord, ProjectImageRecord } from '../../types';
import { compressImageFile } from '../../utils/imageMedia';
import { formatFileSize, formatJalaliDate, toPersianDigits } from '../../utils/format';
import {
  MediaLibraryPickedItem,
  MediaLibraryPickerModal,
} from '../common/MediaLibraryPickerModal';

interface ProjectPhotoGallerySectionProps {
  projectTitle: string;
  photos: ProjectImageRecord[];
  libraryImages: GolzarImageRecord[];
  onAddPhoto: (photo: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    dataUrl: string;
    caption?: string;
    sourceLibraryId?: string;
  }) => Promise<boolean>;
  onUpdateCaption: (photo: ProjectImageRecord, caption: string) => Promise<boolean>;
  onDeletePhoto: (photo: ProjectImageRecord) => Promise<void>;
}

export const ProjectPhotoGallerySection: React.FC<ProjectPhotoGallerySectionProps> = ({
  projectTitle,
  photos,
  libraryImages,
  onAddPhoto,
  onUpdateCaption,
  onDeletePhoto,
}) => {
  const [captionInput, setCaptionInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCaption, setEditingCaption] = useState('');

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError('');
    setBusy(true);
    try {
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const processed = await compressImageFile(file, 1400, 0.82);
        await onAddPhoto({
          fileName: processed.fileName,
          mimeType: processed.mimeType,
          sizeBytes: processed.sizeBytes,
          dataUrl: processed.dataUrl,
          caption: captionInput.trim(),
        });
      }
      setCaptionInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'افزودن تصویر به گالری پروژه با خطا مواجه شد.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleSelectFromLibrary = async (picked: MediaLibraryPickedItem[]) => {
    setError('');
    setBusy(true);
    try {
      for (const item of picked) {
        await onAddPhoto({
          fileName: item.fileName,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
          dataUrl: item.dataUrl,
          caption: captionInput.trim() || item.caption,
          sourceLibraryId: item.id,
        });
      }
      setCaptionInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'افزودن تصویر از بانک رسانه با خطا مواجه شد.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditedCaption = async (photo: ProjectImageRecord) => {
    await onUpdateCaption(photo, editingCaption.trim());
    setEditingId(null);
    setEditingCaption('');
  };

  const activeLightboxPhoto =
    lightboxIndex !== null && photos[lightboxIndex] ? photos[lightboxIndex] : null;

  return (
    <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-[#E8E5DE] pb-3">
        <div>
          <h4 className="text-sm font-semibold text-[#243B5A]">
            گالری تصاویر تکمیلی پروژه (غیر از لوگو)
          </h4>
          <p className="mt-0.5 text-[11px] text-[#5B6573]">
            افزودن عکس‌های کارگاهی، پیشرفت اجرا، قبل و بعد، نقشه‌ها و تصاویر شرکت‌های همکار برای «
            {projectTitle}» — {toPersianDigits(photos.length)} تصویر ثبت‌شده
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B99A62] bg-[#FFFDF8] px-3 py-1.5 text-xs font-medium text-[#6B511B] hover:bg-[#F7F1E1] cursor-pointer whitespace-nowrap"
          >
            <FolderHeart className="h-3.5 w-3.5 text-[#B99A62]" />
            <span>انتخاب از بانک تصاویر و لوگوها</span>
          </button>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer whitespace-nowrap">
            <Plus className="h-3.5 w-3.5" />
            <span>{busy ? 'در حال ثبت...' : 'افزودن عکس از حافظه'}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={busy}
              onChange={handleUploadFiles}
              className="hidden"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#263448] hover:bg-[#F2EEE6] cursor-pointer whitespace-nowrap">
            <Camera className="h-3.5 w-3.5 text-[#354F73]" />
            <span>عکاسی</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={busy}
              onChange={handleUploadFiles}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Optional caption bar for incoming upload */}
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
        <label className="shrink-0 text-[11px] text-[#5B6573]">شرح یا عنوان عکس جدید (اختیاری):</label>
        <input
          type="text"
          value={captionInput}
          onChange={(e) => setCaptionInput(e.target.value)}
          placeholder="مثال: بازدید کارگاهی فاز اول، وضعیت سنگ‌فرش، لوگوی پیمانکار اجرا..."
          className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]">
          {error}
        </div>
      )}

      {photos.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#CEC8BA] bg-[#FFFFFF] py-7 text-center text-[#788290]">
          <ImageIcon className="h-6 w-6 text-[#9BA3AE]" />
          <div className="text-xs font-medium text-[#263448]">
            هنوز عکس تکمیلی (غیر از لوگو) برای این پروژه ثبت نشده است.
          </div>
          <div className="text-[11px] text-[#788290]">
            می‌توانید چند عکس هم‌زمان از حافظه دستگاه اضافه کنید یا از بانک تصاویر و لوگوهای همکاران انتخاب نمایید.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {photos.map((photo, idx) => {
            const label = photo.caption?.trim() || `تصویر تکمیلی ${toPersianDigits(idx + 1)}`;
            const isEditing = editingId === photo.id;

            return (
              <div
                key={photo.id}
                className="overflow-hidden rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] flex flex-col"
              >
                <div className="relative aspect-[16/10] w-full bg-[#ECE8DF] overflow-hidden group">
                  <img
                    src={photo.dataUrl}
                    alt={label}
                    referrerPolicy="no-referrer"
                    onClick={() => setLightboxIndex(idx)}
                    className="h-full w-full object-cover cursor-pointer transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className="absolute top-2 left-2 inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E2DDD2] bg-[#FFFFFF]/90 text-[#243B5A] hover:bg-[#FFFFFF] cursor-pointer"
                    title="نمایش بزرگ تصویر"
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={editingCaption}
                        onChange={(e) => setEditingCaption(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveEditedCaption(photo);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                        className="min-w-0 flex-1 rounded border border-[#243B5A] bg-[#FAF8F3] px-2 py-1 text-xs text-[#263448] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveEditedCaption(photo)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#243B5A] text-white cursor-pointer"
                        title="ذخیره عنوان"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs font-medium text-[#1D3250] line-clamp-2">{label}</div>
                  )}

                  <div className="flex items-center justify-between gap-2 border-t border-[#F0ECE4] pt-2 text-[11px] text-[#788290]">
                    <span className="tabular-nums">
                      {formatJalaliDate(photo.createdAt)} · {formatFileSize(photo.sizeBytes)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(photo.id);
                          setEditingCaption(photo.caption || '');
                        }}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#E2DDD2] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        title="ویرایش عنوان تصویر"
                      >
                        <Edit2 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeletePhoto(photo)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#E8C8C8] bg-[#FFF8F8] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                        title="حذف تصویر"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox Fullscreen Preview */}
      {activeLightboxPhoto && lightboxIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-[#111827] text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 text-xs">
              <div className="truncate font-medium">
                {activeLightboxPhoto.caption?.trim() ||
                  `تصویر تکمیلی ${toPersianDigits(lightboxIndex + 1)} از ${toPersianDigits(photos.length)}`}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-white/70 tabular-nums">
                  {toPersianDigits(lightboxIndex + 1)} / {toPersianDigits(photos.length)}
                </span>
                <button
                  type="button"
                  onClick={() => setLightboxIndex(null)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                  aria-label="بستن پیش‌نمایش"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="relative flex flex-1 items-center justify-center bg-black/50 p-4 overflow-hidden">
              <img
                src={activeLightboxPhoto.dataUrl}
                alt={activeLightboxPhoto.caption || projectTitle}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] max-w-full object-contain rounded"
              />
              {photos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((prev) =>
                        prev === null ? 0 : (prev - 1 + photos.length) % photos.length
                      )
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                    aria-label="تصویر قبلی"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((prev) => (prev === null ? 0 : (prev + 1) % photos.length))
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                    aria-label="تصویر بعدی"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Shared Media Library Picker */}
      <MediaLibraryPickerModal
        open={pickerOpen}
        title={`افزودن تصویر از بانک رسانه به پروژه «${projectTitle}»`}
        subtitle="یک یا چند تصویر یا لوگوی همکار را انتخاب کنید تا به گالری تصاویر این پروژه افزوده شوند."
        images={libraryImages}
        multiSelect
        onClose={() => setPickerOpen(false)}
        onSelect={handleSelectFromLibrary}
      />
    </div>
  );
};
