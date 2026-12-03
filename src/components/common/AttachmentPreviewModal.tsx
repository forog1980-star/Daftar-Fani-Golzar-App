import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Paperclip,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AttachmentRecord } from '../../types';
import { FloatingWindow } from '../layout/FloatingWindow';
import { formatFileSize, toPersianDigits } from '../../utils/format';
import { saveBinaryFile } from '../../utils/platformBridge';
import {
  DetectedPreviewKind,
  inspectAttachmentForPreview,
} from '../../utils/attachmentPreview';
import {
  decodeTiffPages,
  RenderedTiffPage,
  renderTiffPageToBlobUrl,
} from '../../utils/tiffDecoder';

interface AttachmentPreviewModalProps {
  attachment: AttachmentRecord;
  /** Optional sibling attachments on the same letter/document for instant switching between letter & الحاقیه‌ها */
  siblings?: AttachmentRecord[];
  onSelectAttachment?: (att: AttachmentRecord) => void;
  onDownload?: (att: AttachmentRecord) => void | Promise<void>;
  onClose: () => void;
}

interface PreviewState {
  loading: boolean;
  kind: DetectedPreviewKind | null;
  detectedMime: string;
  objectUrl?: string;
  textContent?: string;
  tiffPages: RenderedTiffPage[];
  error?: string;
}

export const AttachmentPreviewModal: React.FC<AttachmentPreviewModalProps> = ({
  attachment,
  siblings,
  onSelectAttachment,
  onDownload,
  onClose,
}) => {
  const [state, setState] = useState<PreviewState>({
    loading: true,
    kind: null,
    detectedMime: attachment.mimeType || '',
    tiffPages: [],
  });
  const [zoom, setZoom] = useState<number>(100);
  const [rotation, setRotation] = useState<number>(0);
  const [activePageIdx, setActivePageIdx] = useState<number>(0);
  const [showAllPages, setShowAllPages] = useState<boolean>(true);
  const [imgLoadFailed, setImgLoadFailed] = useState<boolean>(false);
  const createdUrlsRef = useRef<string[]>([]);

  const revokeAllCreatedUrls = () => {
    for (const u of createdUrlsRef.current) {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // ignore
      }
    }
    createdUrlsRef.current = [];
  };

  useEffect(() => {
    let cancelled = false;
    revokeAllCreatedUrls();
    setZoom(100);
    setRotation(0);
    setActivePageIdx(0);
    setShowAllPages(true);
    setImgLoadFailed(false);
    setState({
      loading: true,
      kind: null,
      detectedMime: attachment.mimeType || '',
      tiffPages: [],
    });

    const run = async () => {
      try {
        const inspected = await inspectAttachmentForPreview(attachment);
        if (cancelled) return;
        if (!inspected) {
          setState({
            loading: false,
            kind: null,
            detectedMime: attachment.mimeType || '',
            tiffPages: [],
            error:
              'محتوای باینری این پیوست در حافظه محلی یافت نشد یا فایل خالی است. می‌توانید فایل را مجدداً پیوست کنید.',
          });
          return;
        }

        if (inspected.kind === 'tiff') {
          const decodedPages = await decodeTiffPages(inspected.buffer);
          if (cancelled) return;
          if (decodedPages.length === 0) {
            setState({
              loading: false,
              kind: 'tiff',
              detectedMime: 'image/tiff',
              tiffPages: [],
              error: 'هیچ صفحه قابل خواندنی در این فایل TIFF یافت نشد.',
            });
            return;
          }

          const rendered: RenderedTiffPage[] = [];
          for (const page of decodedPages) {
            if (cancelled) return;
            const r = await renderTiffPageToBlobUrl(page);
            if (cancelled) {
              if (r.blobUrl) URL.revokeObjectURL(r.blobUrl);
              return;
            }
            if (r.blobUrl) createdUrlsRef.current.push(r.blobUrl);
            rendered.push(r);
          }

          setState({
            loading: false,
            kind: 'tiff',
            detectedMime: 'image/tiff',
            tiffPages: rendered,
          });
          return;
        }

        if (inspected.kind === 'native-image' || inspected.kind === 'pdf') {
          const url = URL.createObjectURL(inspected.blob);
          createdUrlsRef.current.push(url);
          setState({
            loading: false,
            kind: inspected.kind,
            detectedMime: inspected.detectedMime,
            objectUrl: url,
            tiffPages: [],
          });
          return;
        }

        if (inspected.kind === 'text') {
          const text = new TextDecoder('utf-8', { fatal: false }).decode(
            new Uint8Array(inspected.buffer).subarray(0, 200_000)
          );
          setState({
            loading: false,
            kind: 'text',
            detectedMime: inspected.detectedMime,
            textContent: text,
            tiffPages: [],
          });
          return;
        }

        setState({
          loading: false,
          kind: 'unsupported',
          detectedMime: inspected.detectedMime,
          tiffPages: [],
        });
      } catch (err) {
        if (cancelled) return;
        setState({
          loading: false,
          kind: null,
          detectedMime: attachment.mimeType || '',
          tiffPages: [],
          error:
            err instanceof Error
              ? err.message
              : 'خواندن و نمایش این پیوست با خطا مواجه شد. لطفاً فایل را دانلود کنید.',
        });
      }
    };

    void run();

    return () => {
      cancelled = true;
      revokeAllCreatedUrls();
    };
  }, [attachment]);

  const handleDownloadOriginal = async () => {
    if (onDownload) {
      await onDownload(attachment);
      return;
    }
    await saveBinaryFile(attachment.data, attachment.fileName, 'attachments', attachment.mimeType);
  };

  const handleDownloadTiffPagePng = async (page: RenderedTiffPage) => {
    if (!page.pngBlob) return;
    const baseName = attachment.fileName.replace(/\.[^.]+$/, '') || 'attachment';
    const suffix = state.tiffPages.length > 1 ? `-page-${page.pageIndex + 1}` : '';
    await saveBinaryFile(page.pngBlob, `${baseName}${suffix}.png`, 'attachments', 'image/png');
  };

  const isVisualPreview = state.kind === 'tiff' || state.kind === 'native-image';
  const totalTiffPages = state.tiffPages.length;
  const currentTiffPage = state.tiffPages[activePageIdx];

  const siblingList = siblings && siblings.length > 1 ? siblings : [];

  return (
    <FloatingWindow
      title={`پیش‌نمایش پیوست: ${attachment.fileName}`}
      onClose={onClose}
      width={880}
      maxHeightClass="max-h-[86vh]"
    >
      <div className="space-y-3">
        {/* Sibling attachments switcher (when letter has multiple attachments / الحاقیه‌ها) */}
        {siblingList.length > 1 && onSelectAttachment && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2">
            <span className="text-[11px] font-semibold text-[#243B5A] ml-1">
              پیوست‌ها و الحاقیه‌های این نامه ({toPersianDigits(siblingList.length)}):
            </span>
            {siblingList.map((sib, idx) => {
              const isActive = sib.id === attachment.id;
              return (
                <button
                  key={sib.id}
                  type="button"
                  onClick={() => onSelectAttachment(sib)}
                  className={`inline-flex max-w-[200px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[#243B5A] bg-[#243B5A] font-semibold text-[#FAF8F3]'
                      : 'border-[#CAD6E6] bg-[#FFFFFF] text-[#263448] hover:bg-[#E5EBF2]'
                  }`}
                  title={sib.fileName}
                >
                  <Paperclip className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {toPersianDigits(idx + 1)}. {sib.fileName}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[#5B6573]">
            <span className="font-medium text-[#243B5A]">{formatFileSize(attachment.size)}</span>
            {state.kind === 'tiff' && totalTiffPages > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-[#CAD6E6] bg-[#EEF3F9] px-2 py-0.5 text-[11px] font-semibold text-[#1D3250]">
                <Layers className="h-3 w-3" />
                <span>
                  فایل TIFF · {toPersianDigits(totalTiffPages)} صفحه
                </span>
              </span>
            )}
            {state.kind === 'native-image' && (
              <span className="inline-flex items-center gap-1 rounded border border-[#D4CEBF] bg-[#FFFFFF] px-2 py-0.5 text-[11px] text-[#5B6573]">
                <ImageIcon className="h-3 w-3" />
                <span>تصویر ({state.detectedMime.replace('image/', '').toUpperCase()})</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isVisualPreview && !state.loading && !state.error && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(40, z - 20))}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-[#263448] hover:bg-[#E5EBF2] cursor-pointer"
                  title="کوچک‌نمایی"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(100)}
                  className="inline-flex h-8 items-center rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-[11px] font-medium tabular-nums text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                  title="بازنشانی بزرگ‌نمایی"
                >
                  {toPersianDigits(zoom)}٪
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(260, z + 20))}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-[#263448] hover:bg-[#E5EBF2] cursor-pointer"
                  title="بزرگ‌نمایی"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-[#263448] hover:bg-[#E5EBF2] cursor-pointer"
                  title="چرخش ۹۰ درجه"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">چرخش</span>
                </button>
              </>
            )}

            {state.kind === 'tiff' && totalTiffPages > 1 && (
              <button
                type="button"
                onClick={() => setShowAllPages((v) => !v)}
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium cursor-pointer ${
                  showAllPages
                    ? 'border-[#243B5A] bg-[#E5EBF2] text-[#243B5A]'
                    : 'border-[#CEC8BA] bg-[#FFFFFF] text-[#263448] hover:bg-[#E5EBF2]'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{showAllPages ? 'نمایش تک‌صفحه‌ای' : 'نمایش همه صفحات'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleDownloadOriginal()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 text-[11px] font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>دانلود فایل</span>
            </button>
          </div>
        </div>

        {/* Multi-page TIFF page navigation bar when in single-page mode */}
        {state.kind === 'tiff' && totalTiffPages > 1 && !showAllPages && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] px-3 py-2 text-xs">
            <button
              type="button"
              disabled={activePageIdx <= 0}
              onClick={() => setActivePageIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#CEC8BA] px-2.5 py-1 text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight className="h-3.5 w-3.5" />
              <span>صفحه قبلی</span>
            </button>
            <div className="flex flex-wrap items-center gap-1">
              {state.tiffPages.map((p, idx) => (
                <button
                  key={p.pageIndex}
                  type="button"
                  onClick={() => setActivePageIdx(idx)}
                  className={`h-7 min-w-[28px] rounded border px-2 text-[11px] font-medium tabular-nums cursor-pointer ${
                    idx === activePageIdx
                      ? 'border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                      : 'border-[#D4CEBF] bg-[#FAF8F3] text-[#263448] hover:bg-[#E5EBF2]'
                  }`}
                >
                  {toPersianDigits(idx + 1)}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={activePageIdx >= totalTiffPages - 1}
              onClick={() => setActivePageIdx((i) => Math.min(totalTiffPages - 1, i + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#CEC8BA] px-2.5 py-1 text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <span>صفحه بعدی</span>
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Main Viewport */}
        {state.loading ? (
          <div className="flex h-[52vh] flex-col items-center justify-center gap-3 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] text-[#5B6573]">
            <Loader2 className="h-7 w-7 animate-spin text-[#243B5A]" />
            <div className="text-xs font-medium">در حال پردازش و آماده‌سازی پیش‌نمایش پیوست...</div>
          </div>
        ) : state.error ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[#D8B4B4] bg-[#FBF1F1] p-6 text-center">
            <AlertTriangle className="h-7 w-7 text-[#9E3B3B]" />
            <div className="text-sm font-semibold text-[#9E3B3B]">
              امکان پیش‌نمایش مستقیم این پیوست وجود ندارد
            </div>
            <p className="max-w-md text-xs leading-6 text-[#5B6573]">{state.error}</p>
            <button
              type="button"
              onClick={() => void handleDownloadOriginal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>دانلود و مشاهده در سیستم</span>
            </button>
          </div>
        ) : state.kind === 'tiff' ? (
          <div className="max-h-[64vh] overflow-auto rounded-xl border border-[#E2DDD0] bg-[#ECE8DF] p-4 space-y-4">
            {(showAllPages ? state.tiffPages : currentTiffPage ? [currentTiffPage] : []).map(
              (page) => (
                <div
                  key={page.pageIndex}
                  className="mx-auto overflow-hidden rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] shadow-sm"
                  style={{ width: zoom === 100 ? '100%' : `${zoom}%`, maxWidth: zoom <= 100 ? '100%' : 'none' }}
                >
                  <div className="flex items-center justify-between border-b border-[#ECE7DA] bg-[#FAF8F3] px-3 py-1.5 text-[11px] text-[#5B6573]">
                    <span className="font-semibold text-[#243B5A]">
                      صفحه {toPersianDigits(page.pageIndex + 1)} از {toPersianDigits(totalTiffPages)}
                      {page.width > 0 && page.height > 0
                        ? ` (${toPersianDigits(page.width)} × ${toPersianDigits(page.height)})`
                        : ''}
                    </span>
                    {page.pngBlob && (
                      <button
                        type="button"
                        onClick={() => void handleDownloadTiffPagePng(page)}
                        className="inline-flex items-center gap-1 text-[#243B5A] hover:underline cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                        <span>ذخیره تصویر PNG</span>
                      </button>
                    )}
                  </div>
                  {page.error || !page.blobUrl ? (
                    <div className="p-6 text-center text-xs text-[#9E3B3B]">
                      {page.error || 'نمایش این صفحه ناموفق بود.'}
                    </div>
                  ) : (
                    <div className="flex justify-center overflow-auto bg-[#FFFFFF] p-2">
                      <img
                        src={page.blobUrl}
                        alt={`${attachment.fileName} - صفحه ${page.pageIndex + 1}`}
                        className="h-auto max-w-full object-contain transition-transform duration-150"
                        style={{
                          transform: rotation ? `rotate(${rotation}deg)` : undefined,
                        }}
                      />
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        ) : state.kind === 'native-image' && state.objectUrl ? (
          imgLoadFailed ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[#D8B4B4] bg-[#FBF1F1] p-6 text-center">
              <AlertTriangle className="h-7 w-7 text-[#9E3B3B]" />
              <div className="text-sm font-semibold text-[#9E3B3B]">
                مرورگر نتوانست ساختار این تصویر را نمایش دهد
              </div>
              <p className="text-xs text-[#5B6573]">
                احتمالاً فایل با فرمت غیرمتداول ذخیره شده است. می‌توانید نسخه اصلی را دانلود و باز کنید.
              </p>
              <button
                type="button"
                onClick={() => void handleDownloadOriginal()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>دانلود فایل اصلی</span>
              </button>
            </div>
          ) : (
            <div className="flex max-h-[64vh] justify-center overflow-auto rounded-xl border border-[#E2DDD0] bg-[#ECE8DF] p-4">
              <img
                src={state.objectUrl}
                alt={attachment.fileName}
                onError={() => setImgLoadFailed(true)}
                className="h-auto rounded border border-[#D4CEBF] bg-[#FFFFFF] object-contain shadow-sm transition-transform duration-150"
                style={{
                  width: zoom === 100 ? 'auto' : `${zoom}%`,
                  maxWidth: zoom <= 100 ? '100%' : 'none',
                  maxHeight: zoom <= 100 ? '60vh' : 'none',
                  transform: rotation ? `rotate(${rotation}deg)` : undefined,
                }}
              />
            </div>
          )
        ) : state.kind === 'pdf' && state.objectUrl ? (
          <div className="space-y-2">
            <iframe
              src={state.objectUrl}
              title={attachment.fileName}
              className="h-[64vh] w-full rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]"
            />
            <div className="text-[11px] text-[#788290]">
              اگر مرورگر فایل PDF را داخل کادر نمایش نداد، از دکمه «دانلود فایل» در بالا استفاده کنید.
            </div>
          </div>
        ) : state.kind === 'text' ? (
          <pre
            dir="auto"
            className="max-h-[64vh] overflow-auto rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-4 text-xs leading-6 text-[#263448] whitespace-pre-wrap"
          >
            {state.textContent}
          </pre>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-8 text-center">
            <FileText className="h-9 w-9 text-[#243B5A]" />
            <div className="text-sm font-semibold text-[#263448]">{attachment.fileName}</div>
            <p className="max-w-md text-xs leading-6 text-[#5B6573]">
              پیش‌نمایش مستقیم برای این نوع فایل ({state.detectedMime || 'سند اداری'}) در مرورگر فعال
              نیست. برای مشاهده فایل، روی دکمه دانلود کلیک کنید.
            </p>
            <button
              type="button"
              onClick={() => void handleDownloadOriginal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>دانلود فایل پیوست</span>
            </button>
          </div>
        )}
      </div>
    </FloatingWindow>
  );
};
