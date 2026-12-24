import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  Camera,
  Check,
  Edit2,
  Eye,
  FolderHeart,
  FolderKanban,
  Image as ImageIcon,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { GolzarImageRecord, MediaLibraryCategory } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import { compressImageFile } from '../../utils/imageMedia';
import { formatFileSize, generateId, toPersianDigits } from '../../utils/format';
import { confirmBatch } from '../../utils/globalConfirm';
import { BUILTIN_GOLZAR_GALLERY, OFFICIAL_GOLZAR_LOGO } from '../../utils/officialAssets';
import { ProjectImageUploader } from '../projects/ProjectImageUploader';
import { ProjectPhotoGallerySection } from '../projects/ProjectPhotoGallerySection';
import { MediaLibraryPickerModal } from '../common/MediaLibraryPickerModal';

interface MediaManagerViewProps {
  store: AppStore;
}

type MediaSectionTab = 'partners' | 'general' | 'rotating' | 'projects' | 'official-logo';

function effectiveCategory(img: GolzarImageRecord): MediaLibraryCategory {
  return img.category ?? 'golzar-rotating';
}

function isRotatingEnabled(img: GolzarImageRecord): boolean {
  return effectiveCategory(img) === 'golzar-rotating' || img.showInRotatingGallery === true;
}

export const MediaManagerView: React.FC<MediaManagerViewProps> = ({ store }) => {
  const [activeTab, setActiveTab] = useState<MediaSectionTab>('partners');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Partner Companies & Institutions form state
  const [partnerOrgName, setPartnerOrgName] = useState('');
  const [partnerOrgRole, setPartnerOrgRole] = useState('');
  const [partnerKind, setPartnerKind] = useState<'partner-logo' | 'partner-photo'>('partner-logo');
  const [partnerCaption, setPartnerCaption] = useState('');
  const [partnerShowRotating, setPartnerShowRotating] = useState(false);
  const [partnerSearch, setPartnerSearch] = useState('');

  // General / Off-Project Media Bank form state
  const [generalCaption, setGeneralCaption] = useState('');
  const [generalTags, setGeneralTags] = useState('');
  const [generalShowRotating, setGeneralShowRotating] = useState(false);
  const [generalSearch, setGeneralSearch] = useState('');

  // Rotating Gallery form state
  const [rotatingCaption, setRotatingCaption] = useState('');
  const [rotatingPickerOpen, setRotatingPickerOpen] = useState(false);

  // Project Images & Gallery selector
  const [selectedProjectId, setSelectedProjectId] = useState(store.projects[0]?.id ?? '');

  // Official Logo picker
  const [officialLogoPickerOpen, setOfficialLogoPickerOpen] = useState(false);

  // Lightbox & inline metadata editor
  const [lightboxImage, setLightboxImage] = useState<GolzarImageRecord | null>(null);
  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [editOrgName, setEditOrgName] = useState('');
  const [editOrgRole, setEditOrgRole] = useState('');
  const [editCaption, setEditCaption] = useState('');
  const [editTags, setEditTags] = useState('');

  const partnerImages = useMemo(
    () =>
      store.golzarImages.filter((img) => {
        const cat = effectiveCategory(img);
        return cat === 'partner-logo' || cat === 'partner-photo';
      }),
    [store.golzarImages]
  );

  const generalImages = useMemo(
    () => store.golzarImages.filter((img) => effectiveCategory(img) === 'general-media'),
    [store.golzarImages]
  );

  const rotatingImages = useMemo(
    () =>
      store.golzarImages
        .filter((img) => isRotatingEnabled(img))
        .sort((a, b) => a.order - b.order),
    [store.golzarImages]
  );

  const nonRotatingLibraryImages = useMemo(
    () => store.golzarImages.filter((img) => !isRotatingEnabled(img)),
    [store.golzarImages]
  );

  const filteredPartnerImages = useMemo(() => {
    const q = partnerSearch.trim().toLowerCase();
    if (!q) return partnerImages;
    return partnerImages.filter((img) =>
      `${img.organizationName ?? ''} ${img.organizationRole ?? ''} ${img.caption ?? ''} ${img.fileName}`
        .toLowerCase()
        .includes(q)
    );
  }, [partnerImages, partnerSearch]);

  const filteredGeneralImages = useMemo(() => {
    const q = generalSearch.trim().toLowerCase();
    if (!q) return generalImages;
    return generalImages.filter((img) =>
      `${img.caption ?? ''} ${img.tags ?? ''} ${img.fileName}`.toLowerCase().includes(q)
    );
  }, [generalImages, generalSearch]);

  const nextOrderValue = () =>
    store.golzarImages.length > 0
      ? Math.max(...store.golzarImages.map((g) => g.order)) + 1
      : 1;

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === msg ? '' : prev));
    }, 3500);
  };

  const handleUploadPartnerImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError('');
    setBusy(true);
    try {
      let nextOrder = nextOrderValue();
      const maxDim = partnerKind === 'partner-logo' ? 900 : 1400;
      const quality = partnerKind === 'partner-logo' ? 0.9 : 0.84;

      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImageFile(file, maxDim, quality);
        const now = new Date().toISOString();
        const record: GolzarImageRecord = {
          id: generateId('partner'),
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          dataUrl: compressed.dataUrl,
          caption: partnerCaption.trim(),
          category: partnerKind,
          organizationName: partnerOrgName.trim() || undefined,
          organizationRole: partnerOrgRole.trim() || undefined,
          showInRotatingGallery: partnerShowRotating,
          order: nextOrder++,
          sizeBytes: compressed.sizeBytes,
          createdAt: now,
          updatedAt: now,
          updatedByDevice: store.settings.deviceId,
        };
        await store.saveGolzarImage(record, true);
      }
      setPartnerCaption('');
      showTempFeedback('لوگو / تصویر شرکت یا مؤسسه همکار با موفقیت ثبت شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت تصویر شرکت همکار با خطا مواجه شد.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleUploadGeneralImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError('');
    setBusy(true);
    try {
      let nextOrder = nextOrderValue();
      const parsedTags = generalTags
        .split(/[،,]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImageFile(file, 1400, 0.84);
        const now = new Date().toISOString();
        const record: GolzarImageRecord = {
          id: generateId('media'),
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          dataUrl: compressed.dataUrl,
          caption: generalCaption.trim(),
          category: 'general-media',
          tags: parsedTags.length > 0 ? parsedTags.join('، ') : undefined,
          showInRotatingGallery: generalShowRotating,
          order: nextOrder++,
          sizeBytes: compressed.sizeBytes,
          createdAt: now,
          updatedAt: now,
          updatedByDevice: store.settings.deviceId,
        };
        await store.saveGolzarImage(record, true);
      }
      setGeneralCaption('');
      setGeneralTags('');
      showTempFeedback('تصویر عمومی با موفقیت به بانک رسانه اضافه شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'افزودن تصویر عمومی با خطا مواجه شد.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleAddGolzarImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError('');
    setBusy(true);
    try {
      let nextOrder = nextOrderValue();

      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImageFile(file, 1400, 0.84);
        const now = new Date().toISOString();
        const record: GolzarImageRecord = {
          id: generateId('golzar'),
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          dataUrl: compressed.dataUrl,
          caption: rotatingCaption.trim(),
          category: 'golzar-rotating',
          showInRotatingGallery: true,
          order: nextOrder++,
          sizeBytes: compressed.sizeBytes,
          createdAt: now,
          updatedAt: now,
          updatedByDevice: store.settings.deviceId,
        };
        await store.saveGolzarImage(record, true);
      }
      setRotatingCaption('');
      showTempFeedback('تصویر با موفقیت به نمایش چرخشی اضافه شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'افزودن تصویر چرخشی با خطا مواجه شد.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleReplaceImageFile = async (
    target: GolzarImageRecord,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const maxDim = effectiveCategory(target) === 'partner-logo' ? 900 : 1400;
      const compressed = await compressImageFile(file, maxDim, 0.86);
      await store.saveGolzarImage(
        {
          ...target,
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          dataUrl: compressed.dataUrl,
          sizeBytes: compressed.sizeBytes,
        },
        false
      );
      showTempFeedback('فایل تصویر با موفقیت جایگزین شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'جایگزینی تصویر با خطا مواجه شد.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleToggleRotating = async (img: GolzarImageRecord) => {
    const nextVal = !isRotatingEnabled(img);
    await store.saveGolzarImage(
      {
        ...img,
        showInRotatingGallery: nextVal,
      },
      false
    );
    showTempFeedback(
      nextVal
        ? 'این تصویر به نمایش چرخشی پایین صفحه اضافه شد.'
        : 'این تصویر از نمایش چرخشی پایین صفحه خارج شد.'
    );
  };

  const handleMoveRotatingOrder = async (index: number, delta: -1 | 1) => {
    const list = [...rotatingImages];
    const swapIdx = index + delta;
    if (swapIdx < 0 || swapIdx >= list.length) return;
    const current = list[index];
    const other = list[swapIdx];
    await confirmBatch(
      {
        kind: 'update',
        title: 'تأیید تغییر ترتیب نمایش تصاویر',
        message: 'آیا جابه‌جایی ترتیب نمایش این دو تصویر را تأیید می‌کنید؟',
      },
      async () => {
        await store.saveGolzarImage({ ...current, order: other.order }, false);
        await store.saveGolzarImage({ ...other, order: current.order }, false);
      }
    );
  };

  const beginEditMeta = (img: GolzarImageRecord) => {
    setEditingMetaId(img.id);
    setEditOrgName(img.organizationName ?? '');
    setEditOrgRole(img.organizationRole ?? '');
    setEditCaption(img.caption ?? '');
    setEditTags(img.tags ?? '');
  };

  const saveEditMeta = async (img: GolzarImageRecord) => {
    const parsedTags = editTags
      .split(/[،,]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    await store.saveGolzarImage(
      {
        ...img,
        organizationName: editOrgName.trim() || undefined,
        organizationRole: editOrgRole.trim() || undefined,
        caption: editCaption.trim(),
        tags: parsedTags.length > 0 ? parsedTags.join('، ') : undefined,
      },
      false
    );
    setEditingMetaId(null);
    showTempFeedback('مشخصات تصویر به‌روزرسانی شد.');
  };

  const handleUploadOfficialLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const compressed = await compressImageFile(file, 512, 0.9);
      await store.saveSettings({
        ...store.settings,
        officialLogoDataUrl: compressed.dataUrl,
      });
      showTempFeedback('آرم رسمی با موفقیت به‌روزرسانی شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'بارگذاری آرم رسمی با خطا مواجه شد.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleRemoveOfficialLogo = async () => {
    await store.saveSettings({
      ...store.settings,
      officialLogoDataUrl: undefined,
    });
  };

  const selectedProject =
    store.projects.find((p) => p.id === selectedProjectId) ?? store.projects[0];
  const selectedProjectImage = selectedProject
    ? store.projectImages.find(
        (img) => img.projectId === selectedProject.id && img.role !== 'gallery'
      )
    : undefined;
  const selectedProjectGallery = useMemo(
    () =>
      selectedProject
        ? store.projectImages
            .filter((img) => img.projectId === selectedProject.id && img.role === 'gallery')
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.updatedAt.localeCompare(b.updatedAt))
        : [],
    [store.projectImages, selectedProject]
  );

  const totalProjectPhotos = store.projectImages.length;

  const tabs: Array<{
    id: MediaSectionTab;
    label: string;
    count?: number;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'partners',
      label: 'شرکت‌ها و مؤسسات همکار',
      count: partnerImages.length,
      icon: Building2,
    },
    {
      id: 'general',
      label: 'بانک تصاویر عمومی / خارج از پروژه',
      count: generalImages.length,
      icon: Layers,
    },
    {
      id: 'rotating',
      label: 'نمایش چرخشی پایین صفحه',
      count: rotatingImages.length,
      icon: Sparkles,
    },
    {
      id: 'projects',
      label: 'تصاویر و گالری پروژه‌ها',
      count: totalProjectPhotos,
      icon: FolderKanban,
    },
    {
      id: 'official-logo',
      label: 'آرم رسمی دفتر فنی',
      icon: Shield,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Unified Media Library Navigation Strip */}
      <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#1D3250]">
              <FolderHeart className="h-5 w-5 text-[#B99A62]" />
              <span>بانک تصاویر، لوگوهای همکاران و مدیریت رسانه</span>
            </h2>
            <p className="mt-1 text-xs text-[#5B6573]">
              لوگو و تصاویر شرکت‌ها و مؤسسات همکار، تصاویر عمومی خارج از پروژه و اسلایدهای نمایش چرخشی را یک‌جا ذخیره کنید و در تمام پروژه‌ها، پیشنهادهای بودجه و بخش‌های سامانه از آن‌ها استفاده نمایید.
            </p>
          </div>
          <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] px-3 py-1.5 text-xs tabular-nums text-[#243B5A]">
            کل اقلام بانک رسانه: <strong className="font-bold">{toPersianDigits(store.golzarImages.length)}</strong>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-[#EFECE4] pt-3">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                    : 'border-[#E2DDD2] bg-[#FAF8F3] text-[#263448] hover:bg-[#EFECE4]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#E3C88E]' : 'text-[#5B6573]'}`} />
                <span>{t.label}</span>
                {typeof t.count === 'number' && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] tabular-nums ${
                      active ? 'bg-[#354F73] text-[#FAF8F3]' : 'bg-[#FFFFFF] text-[#5B6573]'
                    }`}
                  >
                    {toPersianDigits(t.count)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-4 py-3 text-xs text-[#9E3B3B]">
          {error}
        </div>
      )}

      {feedback && (
        <div className="rounded-lg border border-[#C6D5C4] bg-[#E7ECE6] px-4 py-2.5 text-xs font-medium text-[#2F5E41]">
          {feedback}
        </div>
      )}

      {/* TAB 1: Partner Companies & Institutions Logos / Photos */}
      {activeTab === 'partners' && (
        <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E5DE] pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#243B5A]">
                <Building2 className="h-4 w-4 text-[#B99A62]" />
                <span>لوگوها و تصاویر شرکت‌ها و مؤسسات همکار</span>
              </h3>
              <p className="mt-1 text-xs text-[#5B6573]">
                آرم، لوگو یا تصاویر مرتبط با شرکت‌های پیمانکار، مشاور، نهادها و مؤسسات همکار را اینجا ثبت کنید تا در هر پروژه یا پیشنهاد بودجه بدون بارگذاری مجدد قابل انتخاب باشند.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
              <input
                type="text"
                value={partnerSearch}
                onChange={(e) => setPartnerSearch(e.target.value)}
                placeholder="جستجوی نام شرکت، نقش یا توضیح..."
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] py-2 pr-8 pl-3 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
          </div>

          {/* Partner upload panel */}
          <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#354F73]">
                  نام شرکت یا مؤسسه همکار
                </label>
                <input
                  type="text"
                  value={partnerOrgName}
                  onChange={(e) => setPartnerOrgName(e.target.value)}
                  placeholder="مثال: شرکت مهندسان مشاور طرح و بنا"
                  className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#354F73]">
                  نقش یا زمینه همکاری (اختیاری)
                </label>
                <input
                  type="text"
                  value={partnerOrgRole}
                  onChange={(e) => setPartnerOrgRole(e.target.value)}
                  placeholder="پیمانکار، مشاور، نهاد همکار، تأمین‌کننده..."
                  className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#354F73]">
                  نوع فایل تصویری
                </label>
                <select
                  value={partnerKind}
                  onChange={(e) =>
                    setPartnerKind(e.target.value as 'partner-logo' | 'partner-photo')
                  }
                  className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                >
                  <option value="partner-logo">لوگو / نشان تجاری شرکت یا مؤسسه</option>
                  <option value="partner-photo">تصویر همکاری / پروژه / مستندات شرکت</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#354F73]">
                  توضیح کوتاه (اختیاری)
                </label>
                <input
                  type="text"
                  value={partnerCaption}
                  onChange={(e) => setPartnerCaption(e.target.value)}
                  placeholder="توضیح کاربرد در پروژه‌ها..."
                  className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#263448] cursor-pointer">
                <input
                  type="checkbox"
                  checked={partnerShowRotating}
                  onChange={(e) => setPartnerShowRotating(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CEC8BA] text-[#243B5A]"
                />
                <span>در نمایش چرخشی پایین صفحه نیز نشان داده شود</span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{busy ? 'در حال ثبت...' : 'بارگذاری لوگو / تصویر همکار'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={busy}
                    onChange={handleUploadPartnerImages}
                    className="hidden"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#263448] hover:bg-[#F2EEE6] cursor-pointer">
                  <Camera className="h-3.5 w-3.5 text-[#354F73]" />
                  <span>ثبت با دوربین</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={busy}
                    onChange={handleUploadPartnerImages}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          {filteredPartnerImages.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#CEC8BA] bg-[#FAF8F3] py-10 text-center">
              <Building2 className="h-7 w-7 text-[#9BA3AE]" />
              <div className="text-xs font-medium text-[#5B6573]">
                {partnerImages.length === 0
                  ? 'هنوز لوگو یا تصویری برای شرکت‌ها و مؤسسات همکار ثبت نشده است.'
                  : 'موردی با عبارت جستجو یافت نشد.'}
              </div>
              <p className="max-w-md text-[11px] text-[#788290]">
                با ثبت لوگو و تصاویر مؤسسات همکار در این بخش، هنگام ثبت پروژه یا پیشنهاد بودجه می‌توانید مستقیماً از همین بانک انتخاب کنید.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPartnerImages.map((img) => {
                const isLogo = effectiveCategory(img) === 'partner-logo';
                const inRotating = isRotatingEnabled(img);
                const isEditing = editingMetaId === img.id;
                return (
                  <div
                    key={img.id}
                    className="flex flex-col overflow-hidden rounded-xl border border-[#E2DDD2] bg-[#FAF8F3]"
                  >
                    <div
                      className={`relative aspect-[16/10] w-full cursor-pointer overflow-hidden border-b border-[#EFECE4] ${
                        isLogo ? 'bg-[#FFFFFF] p-3' : 'bg-[#ECE8DF]'
                      }`}
                      onClick={() => setLightboxImage(img)}
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.organizationName || img.caption || img.fileName}
                        className={`h-full w-full ${isLogo ? 'object-contain' : 'object-cover'}`}
                      />
                      <span className="absolute top-2 right-2 rounded border border-[#E2DDD2] bg-[#FFFFFF]/95 px-2 py-0.5 text-[10px] font-medium text-[#243B5A]">
                        {isLogo ? 'لوگو / آرم همکار' : 'تصویر همکار'}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-3 space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editOrgName}
                            onChange={(e) => setEditOrgName(e.target.value)}
                            placeholder="نام شرکت یا مؤسسه"
                            className="w-full rounded border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
                          />
                          <input
                            type="text"
                            value={editOrgRole}
                            onChange={(e) => setEditOrgRole(e.target.value)}
                            placeholder="نقش / زمینه همکاری"
                            className="w-full rounded border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
                          />
                          <input
                            type="text"
                            value={editCaption}
                            onChange={(e) => setEditCaption(e.target.value)}
                            placeholder="توضیح کوتاه"
                            className="w-full rounded border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingMetaId(null)}
                              className="rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1 text-[11px] text-[#5B6573] cursor-pointer"
                            >
                              انصراف
                            </button>
                            <button
                              type="button"
                              onClick={() => saveEditMeta(img)}
                              className="inline-flex items-center gap-1 rounded border border-[#243B5A] bg-[#243B5A] px-2.5 py-1 text-[11px] text-[#FAF8F3] cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                              <span>ذخیره</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="truncate text-xs font-semibold text-[#1D3250]">
                            {img.organizationName || img.caption || 'شرکت / مؤسسه همکار'}
                          </div>
                          {img.organizationRole && (
                            <div className="text-[11px] font-medium text-[#6B511B]">
                              {img.organizationRole}
                            </div>
                          )}
                          {img.caption && img.organizationName && (
                            <div className="line-clamp-2 text-[11px] text-[#5B6573]">
                              {img.caption}
                            </div>
                          )}
                          <div className="text-[10px] tabular-nums text-[#788290]">
                            حجم: {formatFileSize(img.sizeBytes)}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#E8E5DE] pt-2">
                        <button
                          type="button"
                          onClick={() => handleToggleRotating(img)}
                          className={`rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                            inRotating
                              ? 'border-[#C6D5C4] bg-[#E7ECE6] text-[#2F5E41]'
                              : 'border-[#D7D2C6] bg-[#FFFFFF] text-[#5B6573] hover:bg-[#F2EEE6]'
                          }`}
                          title="نمایش یا عدم نمایش در گالری چرخشی پایین صفحه"
                        >
                          {inRotating ? 'فعال در چرخشی' : '+ افزودن به چرخشی'}
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setLightboxImage(img)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            title="نمایش بزرگ"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => beginEditMeta(img)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            title="ویرایش نام و توضیح"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <label
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            title="جایگزینی فایل تصویر"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleReplaceImageFile(img, e)}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => store.deleteGolzarImage(img)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D8B4B4] bg-[#FFFFFF] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: General / Off-Project Media Bank */}
      {activeTab === 'general' && (
        <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E5DE] pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#243B5A]">
                <Layers className="h-4 w-4 text-[#B99A62]" />
                <span>بانک تصاویر عمومی و خارج از پروژه</span>
              </h3>
              <p className="mt-1 text-xs text-[#5B6573]">
                تصاویر عمومی محوطه، بازدیدها، نقشه‌ها و مستندات مستقل از یک پروژه خاص را اینجا بارگذاری کنید تا هر جا نیاز بود (پروژه‌ها، پیشنهادهای بودجه یا نمایش چرخشی) از آن‌ها استفاده کنید.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
              <input
                type="text"
                value={generalSearch}
                onChange={(e) => setGeneralSearch(e.target.value)}
                placeholder="جستجوی عنوان یا برچسب تصویر..."
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] py-2 pr-8 pl-3 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#354F73]">
                  عنوان یا شرح تصویر
                </label>
                <input
                  type="text"
                  value={generalCaption}
                  onChange={(e) => setGeneralCaption(e.target.value)}
                  placeholder="مثال: نمای هوایی قطعات گلزار — نقشه کلی محوطه"
                  className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#354F73]">
                  برچسب‌ها (اختیاری — با کاما جدا کنید)
                </label>
                <input
                  type="text"
                  value={generalTags}
                  onChange={(e) => setGeneralTags(e.target.value)}
                  placeholder="مثال: محوطه‌سازی، نقشه، بازدید میدانی"
                  className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-3 py-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#263448] cursor-pointer">
                <input
                  type="checkbox"
                  checked={generalShowRotating}
                  onChange={(e) => setGeneralShowRotating(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CEC8BA] text-[#243B5A]"
                />
                <span>در نمایش چرخشی پایین صفحه نیز نشان داده شود</span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer">
                  <Plus className="h-3.5 w-3.5" />
                  <span>{busy ? 'در حال ثبت...' : 'افزودن تصویر به بانک عمومی'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={busy}
                    onChange={handleUploadGeneralImages}
                    className="hidden"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#263448] hover:bg-[#F2EEE6] cursor-pointer">
                  <Camera className="h-3.5 w-3.5 text-[#354F73]" />
                  <span>ثبت با دوربین</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={busy}
                    onChange={handleUploadGeneralImages}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          {filteredGeneralImages.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#CEC8BA] bg-[#FAF8F3] py-10 text-center">
              <Layers className="h-7 w-7 text-[#9BA3AE]" />
              <div className="text-xs font-medium text-[#5B6573]">
                {generalImages.length === 0
                  ? 'هنوز تصویر عمومی یا خارج از پروژه‌ای ثبت نشده است.'
                  : 'تصویری مطابق عبارت جستجو یافت نشد.'}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredGeneralImages.map((img, idx) => {
                const inRotating = isRotatingEnabled(img);
                const isEditing = editingMetaId === img.id;
                return (
                  <div
                    key={img.id}
                    className="flex flex-col overflow-hidden rounded-xl border border-[#E2DDD2] bg-[#FAF8F3]"
                  >
                    <div
                      className="aspect-[16/10] w-full cursor-pointer overflow-hidden bg-[#ECE8DF]"
                      onClick={() => setLightboxImage(img)}
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.caption || `تصویر عمومی ${toPersianDigits(idx + 1)}`}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-3 space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editCaption}
                            onChange={(e) => setEditCaption(e.target.value)}
                            placeholder="عنوان یا شرح تصویر"
                            className="w-full rounded border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
                          />
                          <input
                            type="text"
                            value={editTags}
                            onChange={(e) => setEditTags(e.target.value)}
                            placeholder="برچسب‌ها (با کاما جدا کنید)"
                            className="w-full rounded border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingMetaId(null)}
                              className="rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1 text-[11px] text-[#5B6573] cursor-pointer"
                            >
                              انصراف
                            </button>
                            <button
                              type="button"
                              onClick={() => saveEditMeta(img)}
                              className="inline-flex items-center gap-1 rounded border border-[#243B5A] bg-[#243B5A] px-2.5 py-1 text-[11px] text-[#FAF8F3] cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                              <span>ذخیره</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="truncate text-xs font-semibold text-[#1D3250]">
                            {img.caption || `تصویر عمومی (${toPersianDigits(idx + 1)})`}
                          </div>
                          {img.tags && img.tags.trim() && (
                            <div className="text-[11px] text-[#5B6573]">
                              برچسب‌ها: {img.tags}
                            </div>
                          )}
                          <div className="text-[10px] tabular-nums text-[#788290]">
                            حجم: {formatFileSize(img.sizeBytes)}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#E8E5DE] pt-2">
                        <button
                          type="button"
                          onClick={() => handleToggleRotating(img)}
                          className={`rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                            inRotating
                              ? 'border-[#C6D5C4] bg-[#E7ECE6] text-[#2F5E41]'
                              : 'border-[#D7D2C6] bg-[#FFFFFF] text-[#5B6573] hover:bg-[#F2EEE6]'
                          }`}
                        >
                          {inRotating ? 'فعال در چرخشی' : '+ افزودن به چرخشی'}
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setLightboxImage(img)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            title="نمایش بزرگ"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => beginEditMeta(img)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            title="ویرایش عنوان و برچسب"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <label
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            title="جایگزینی فایل تصویر"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleReplaceImageFile(img, e)}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => store.deleteGolzarImage(img)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D8B4B4] bg-[#FFFFFF] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Rotating Gallery (Bottom Sidebar & Home Slideshow) */}
      {activeTab === 'rotating' && (
        <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E5DE] pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#243B5A]">
                <ImageIcon className="h-4 w-4 text-[#B99A62]" />
                <span>مدیریت تصاویر نمایش چرخشی (نوار پایین و صفحه اصلی)</span>
              </h3>
              <p className="mt-1 text-xs text-[#5B6573]">
                تصاویر اختصاصی گلزار شهدا یا هر تصویر دلخواه از بانک رسانه را برای چرخش خودکار در کادر پایین فهرست سمت راست مدیریت و مرتب‌سازی کنید.
              </p>
            </div>
            <span className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] px-3 py-1 text-xs tabular-nums text-[#243B5A]">
              {toPersianDigits(rotatingImages.length)} تصویر فعال
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label className="mb-1 block text-xs text-[#5B6573]">
                عنوان یا شرح کوتاه تصویر جدید (اختیاری)
              </label>
              <input
                type="text"
                value={rotatingCaption}
                onChange={(e) => setRotatingCaption(e.target.value)}
                placeholder="مثال: نمای قطعه شهدای گمنام — پاییز ۱۴۰۵"
                className="w-full rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-end gap-2 sm:col-span-6">
              <label className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer">
                <Plus className="h-4 w-4" />
                <span>{busy ? 'در حال پردازش...' : 'افزودن تصویر از حافظه'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={busy}
                  onChange={handleAddGolzarImages}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                disabled={nonRotatingLibraryImages.length === 0}
                onClick={() => setRotatingPickerOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#B99A62] bg-[#FFFDF8] px-3.5 py-2 text-xs font-medium text-[#6B511B] hover:bg-[#F7F1E1] disabled:opacity-45 cursor-pointer"
                title={
                  nonRotatingLibraryImages.length === 0
                    ? 'همه تصاویر موجود در بانک رسانه هم‌اکنون در نمایش چرخشی فعال هستند'
                    : 'انتخاب از لوگوها و تصاویر ثبت‌شده در بانک رسانه'
                }
              >
                <FolderHeart className="h-3.5 w-3.5 text-[#B99A62]" />
                <span>افزودن از بانک تصاویر</span>
              </button>
            </div>
          </div>

          {rotatingImages.length === 0 ? (
            <div className="space-y-3 rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-4">
              <div className="text-xs font-medium text-[#243B5A]">
                تصاویر پیش‌فرض رسمی گلزار شهدا ({toPersianDigits(BUILTIN_GOLZAR_GALLERY.length)} تصویر فعال در نمایش چرخشی):
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {BUILTIN_GOLZAR_GALLERY.map((item) => (
                  <div
                    key={item.id}
                    className="overflow-hidden rounded-lg border border-[#E2DDD2] bg-[#FFFFFF]"
                  >
                    <div className="aspect-[16/10] w-full">
                      <img src={item.src} alt={item.caption} className="h-full w-full object-cover" />
                    </div>
                    <div className="truncate px-2 py-1.5 text-[11px] text-[#5B6573]">
                      {item.caption}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-[#788290]">
                با افزودن تصاویر جدید یا فعال‌سازی تصاویر از بانک رسانه، تصاویر دلخواه شما جایگزین فهرست نمایش چرخشی می‌شوند.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rotatingImages.map((img, index) => {
                const cat = effectiveCategory(img);
                const isDedicatedRotating = cat === 'golzar-rotating';
                const rawCaption = (img.caption || '').trim();
                const isRawFileName = /\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(rawCaption);
                const displayLabel =
                  img.organizationName ||
                  (rawCaption && !isRawFileName
                    ? rawCaption
                    : `تصویر نمایش چرخشی (${toPersianDigits(index + 1)})`);
                return (
                  <div
                    key={img.id}
                    className="overflow-hidden rounded-lg border border-[#E2DDD2] bg-[#FAF8F3]"
                  >
                    <div
                      className={`aspect-[16/10] w-full cursor-pointer ${
                        cat === 'partner-logo' ? 'bg-[#FFFFFF] p-2.5' : 'bg-[#ECE8DF]'
                      }`}
                      onClick={() => setLightboxImage(img)}
                    >
                      <img
                        src={img.dataUrl}
                        alt={displayLabel}
                        className={`h-full w-full ${
                          cat === 'partner-logo' ? 'object-contain' : 'object-cover'
                        }`}
                      />
                    </div>
                    <div className="p-3 space-y-2">
                      <div className="truncate text-xs font-medium text-[#263448]">
                        {displayLabel}
                      </div>
                      <div className="text-[11px] tabular-nums text-[#788290]">
                        ترتیب نمایش: {toPersianDigits(index + 1)} · {formatFileSize(img.sizeBytes)}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[#E8E5DE]">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => handleMoveRotatingOrder(index, -1)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] disabled:opacity-35 cursor-pointer"
                            title="انتقال به جلو"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === rotatingImages.length - 1}
                            onClick={() => handleMoveRotatingOrder(index, 1)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] disabled:opacity-35 cursor-pointer"
                            title="انتقال به عقب"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <label className="inline-flex items-center gap-1 rounded border border-[#D7D2C6] bg-[#FFFFFF] px-2 py-1 text-[11px] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer">
                            <RefreshCw className="h-3 w-3" />
                            <span>جایگزینی</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleReplaceImageFile(img, e)}
                              className="hidden"
                            />
                          </label>
                          {isDedicatedRotating ? (
                            <button
                              type="button"
                              onClick={() => store.deleteGolzarImage(img)}
                              className="inline-flex items-center gap-1 rounded border border-[#D8B4B4] bg-[#FFFFFF] px-2 py-1 text-[11px] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>حذف</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleToggleRotating(img)}
                              className="inline-flex items-center gap-1 rounded border border-[#D8B4B4] bg-[#FFFFFF] px-2 py-1 text-[11px] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                              title="خارج کردن از نمایش چرخشی بدون حذف از بانک رسانه"
                            >
                              <X className="h-3 w-3" />
                              <span>خروج از چرخشی</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {rotatingPickerOpen && (
            <MediaLibraryPickerModal
              open={rotatingPickerOpen}
              title="افزودن تصویر از بانک رسانه به نمایش چرخشی"
              subtitle="یک یا چند تصویر یا لوگو انتخاب کنید تا در کادر نمایش چرخشی پایین صفحه نیز نمایش داده شوند."
              images={nonRotatingLibraryImages}
              multiSelect={true}
              defaultFilter="all"
              onClose={() => setRotatingPickerOpen(false)}
              onSelect={async (picked) => {
                for (const item of picked) {
                  const rec = store.golzarImages.find((g) => g.id === item.id);
                  if (rec) {
                    await store.saveGolzarImage(
                      { ...rec, showInRotatingGallery: true },
                      false
                    );
                  }
                }
                setRotatingPickerOpen(false);
                showTempFeedback('تصاویر انتخاب‌شده به نمایش چرخشی اضافه شدند.');
              }}
            />
          )}
        </section>
      )}

      {/* TAB 4: Per-Project Logo & Additional Photo Gallery */}
      {activeTab === 'projects' && (
        <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-4">
          <div className="border-b border-[#E8E5DE] pb-3">
            <h3 className="text-sm font-semibold text-[#243B5A]">
              مدیریت لوگو و گالری تصاویر تکمیلی پروژه‌ها
            </h3>
            <p className="mt-1 text-xs text-[#5B6573]">
              علاوه بر لوگوی ویژه هر پروژه، می‌توانید تصاویر تکمیلی، عکس‌های پیشرفت اجرا و لوگوهای شرکت‌های همکار را برای هر پروژه به‌صورت جداگانه ثبت و مدیریت کنید.
            </p>
          </div>

          {store.projects.length === 0 ? (
            <div className="text-xs text-[#788290]">هنوز پرونده پروژه‌ای ثبت نشده است.</div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs text-[#5B6573]">انتخاب پروژه</label>
                <select
                  value={selectedProject?.id ?? ''}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="w-full max-w-lg rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                >
                  {store.projects.map((p) => {
                    const hasLogo = store.projectImages.some(
                      (i) => i.projectId === p.id && i.role !== 'gallery'
                    );
                    const galleryCount = store.projectImages.filter(
                      (i) => i.projectId === p.id && i.role === 'gallery'
                    ).length;
                    return (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.title} ({hasLogo ? 'دارای لوگو' : 'بدون لوگو'} ·{' '}
                        {toPersianDigits(galleryCount)} عکس تکمیلی)
                      </option>
                    );
                  })}
                </select>
              </div>

              {selectedProject && (
                <div className="space-y-4">
                  <ProjectImageUploader
                    projectTitle={selectedProject.title}
                    currentImage={selectedProjectImage}
                    libraryImages={store.golzarImages}
                    onSaveImage={async (img) => {
                      await store.saveProjectImage(selectedProject.id, selectedProject.title, img);
                    }}
                    onDeleteImage={async () => {
                      await store.deleteProjectImage(selectedProject.id, selectedProject.title);
                    }}
                  />

                  <ProjectPhotoGallerySection
                    projectTitle={selectedProject.title}
                    photos={selectedProjectGallery}
                    libraryImages={store.golzarImages}
                    onAddPhoto={async (photo) =>
                      store.saveProjectGalleryImage(
                        selectedProject.id,
                        selectedProject.title,
                        photo
                      )
                    }
                    onUpdateCaption={async (photo, nextCaption) =>
                      store.updateProjectGalleryImage(photo, { caption: nextCaption })
                    }
                    onDeletePhoto={async (photo) => {
                      await store.deleteProjectGalleryImage(photo, selectedProject.title);
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 5: Official Logo Upload / Replace */}
      {activeTab === 'official-logo' && (
        <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-4">
          <div className="border-b border-[#E8E5DE] pb-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#243B5A]">
              <Shield className="h-4 w-4 text-[#B99A62]" />
              <span>آرم رسمی دفتر فنی اداره گلزار شهدا</span>
            </h3>
            <p className="mt-1 text-xs text-[#5B6573]">
              آرم رسمی نمایش‌داده‌شده در سربرگ برنامه، گزارش‌ها و صفحه خروج.
            </p>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex h-20 min-w-[200px] max-w-[280px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-4 py-2">
              <img
                src={store.settings.officialLogoDataUrl || OFFICIAL_GOLZAR_LOGO}
                alt="آرم رسمی گلزار شهدای تهران"
                className="h-full w-full object-contain"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {store.settings.officialLogoDataUrl ? 'تعویض آرم رسمی' : 'بارگذاری آرم رسمی'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={busy}
                  onChange={handleUploadOfficialLogo}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => setOfficialLogoPickerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#B99A62] bg-[#FFFDF8] px-3.5 py-2 text-xs font-medium text-[#6B511B] hover:bg-[#F7F1E1] cursor-pointer"
              >
                <FolderHeart className="h-3.5 w-3.5 text-[#B99A62]" />
                <span>انتخاب از بانک تصاویر و لوگوها</span>
              </button>

              {store.settings.officialLogoDataUrl && (
                <button
                  type="button"
                  onClick={handleRemoveOfficialLogo}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8B4B4] bg-[#FFFFFF] px-3.5 py-2 text-xs text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>حذف و بازگشت به نشان پیش‌فرض</span>
                </button>
              )}
            </div>
          </div>

          {officialLogoPickerOpen && (
            <MediaLibraryPickerModal
              open={officialLogoPickerOpen}
              title="انتخاب آرم رسمی از بانک تصاویر و لوگوها"
              subtitle="یک تصویر یا لوگو انتخاب کنید تا به‌عنوان آرم رسمی دفتر فنی تنظیم شود."
              images={store.golzarImages}
              multiSelect={false}
              defaultFilter="partners"
              onClose={() => setOfficialLogoPickerOpen(false)}
              onSelect={async (picked) => {
                const first = picked[0];
                if (!first) return;
                await store.saveSettings({
                  ...store.settings,
                  officialLogoDataUrl: first.dataUrl,
                });
                setOfficialLogoPickerOpen(false);
                showTempFeedback('آرم رسمی از بانک تصاویر انتخاب و ذخیره شد.');
              }}
            />
          )}
        </section>
      )}

      {/* Fullscreen Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/75 p-4 backdrop-blur-[2px]"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-[#E2DDD2] bg-[#FFFFFF] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#E8E5DE] bg-[#FAF8F3] px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#1D3250]">
                  {lightboxImage.organizationName || lightboxImage.caption || lightboxImage.fileName}
                </div>
                {lightboxImage.organizationRole && (
                  <div className="text-[11px] text-[#6B511B]">{lightboxImage.organizationRole}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#F2EEE6] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex max-h-[72vh] items-center justify-center bg-[#F4F1EA] p-4">
              <img
                src={lightboxImage.dataUrl}
                alt={lightboxImage.caption || lightboxImage.organizationName || lightboxImage.fileName}
                className="max-h-[66vh] w-auto max-w-full rounded-lg object-contain"
              />
            </div>
            {lightboxImage.caption && lightboxImage.organizationName && (
              <div className="border-t border-[#E8E5DE] bg-[#FAF8F3] px-4 py-2.5 text-xs text-[#263448]">
                {lightboxImage.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
