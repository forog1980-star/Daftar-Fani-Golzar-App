import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  FileText,
  Image as ImageIcon,
  Link2,
  Paperclip,
  Trash2,
} from 'lucide-react';
import {
  ActionItem,
  AttachmentRecord,
  DocumentItem,
  FormSubmission,
  ProgressStatement,
} from '../../../../types';
import { formatFileSize, formatJalaliDate, toPersianDigits } from '../../../../utils/format';
import {
  CostControlItem,
  CostControlWorkOrder,
  ProjectGeneratedStatement,
  WorkOrderExecutionReport,
  WorkOrderReviewDossier,
} from '../../types';
import {
  dedupeIds,
  hasReadableBlob,
  isImageAttachment,
  isPdfAttachment,
} from './dossierRelations';

const RealImageThumbnail: React.FC<{
  attachment: AttachmentRecord;
  onClick: () => void;
}> = ({ attachment, onClick }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!hasReadableBlob(attachment)) {
      setUrl(null);
      setFailed(true);
      return;
    }
    const objUrl = URL.createObjectURL(attachment.data);
    setUrl(objUrl);
    return () => {
      try {
        URL.revokeObjectURL(objUrl);
      } catch {
        // ignore
      }
    };
  }, [attachment]);

  if (failed || !url) {
    return (
      <div className="flex h-24 w-full flex-col items-center justify-center gap-1 rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-2 text-center text-[10px] text-[#8A2E2E]">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>فایل تصویر قابل‌خواندن نیست یا مفقود است</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative block h-24 w-full overflow-hidden rounded-lg border border-[#D4CEBF] bg-[#F5F3EE] cursor-pointer"
      title={`مشاهده و بزرگ‌نمایی «${attachment.fileName}»`}
    >
      <img
        src={url}
        alt={attachment.fileName}
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
      />
      <span className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
        <Eye className="h-2.5 w-2.5" />
        بزرگ‌نمایی
      </span>
    </button>
  );
};

export interface ExecutionReportDocumentsPanelProps {
  linkedDocumentIds?: string[];
  linkedAttachmentIds?: string[];
  linkedWorkOrderIds?: string[];
  linkedReportIds?: string[];
  linkedActionIds?: string[];
  linkedStatementIds?: string[];
  linkedProjectStatementIds?: string[];
  linkedTopicIds?: string[];
  linkedReviewDossierIds?: string[];
  linkedFormSubmissionIds?: string[];
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  workOrders: CostControlWorkOrder[];
  executionReports: WorkOrderExecutionReport[];
  projectActions: ActionItem[];
  projectStatements?: ProgressStatement[];
  ledgerProjectStatements?: ProjectGeneratedStatement[];
  ledgerTopics?: CostControlItem[];
  ledgerReviewDossiers?: WorkOrderReviewDossier[];
  projectFormSubmissions?: FormSubmission[];
  editable?: boolean;
  onRemoveDocument?: (id: string) => void;
  onRemoveAttachment?: (id: string) => void;
  onRemoveWorkOrder?: (id: string) => void;
  onRemoveReport?: (id: string) => void;
  onRemoveAction?: (id: string) => void;
  onRemoveStatement?: (id: string) => void;
  onRemoveProjectStatement?: (id: string) => void;
  onRemoveTopic?: (id: string) => void;
  onRemoveReviewDossier?: (id: string) => void;
  onRemoveFormSubmission?: (id: string) => void;
  onPreviewAttachment: (att: AttachmentRecord, siblings: AttachmentRecord[]) => void;
}

/**
 * Displays all real documents, letters, directives, work orders, actions, and
 * real image/PDF/file attachments connected to an execution report.
 * - Real Blob thumbnails (never placeholder/fake images)
 * - Full AttachmentPreviewModal launch with siblings for multi-image switching & zoom
 * - Explicit missing/unreadable file alerts (never hidden)
 * - Unlinking never deletes the underlying file or record
 */
export const ExecutionReportDocumentsPanel: React.FC<ExecutionReportDocumentsPanelProps> = ({
  linkedDocumentIds,
  linkedAttachmentIds,
  linkedWorkOrderIds,
  linkedReportIds,
  linkedActionIds,
  linkedStatementIds,
  linkedProjectStatementIds,
  linkedTopicIds,
  linkedReviewDossierIds,
  linkedFormSubmissionIds,
  projectDocs,
  projectAttachments,
  workOrders,
  executionReports,
  projectActions,
  projectStatements = [],
  ledgerProjectStatements = [],
  ledgerTopics = [],
  ledgerReviewDossiers = [],
  projectFormSubmissions = [],
  editable = false,
  onRemoveDocument,
  onRemoveAttachment,
  onRemoveWorkOrder,
  onRemoveReport,
  onRemoveAction,
  onRemoveStatement,
  onRemoveProjectStatement,
  onRemoveTopic,
  onRemoveReviewDossier,
  onRemoveFormSubmission,
  onPreviewAttachment,
}) => {
  const docById = useMemo(() => new Map(projectDocs.map((d) => [d.id, d])), [projectDocs]);
  const attById = useMemo(
    () => new Map(projectAttachments.map((a) => [a.id, a])),
    [projectAttachments]
  );
  const woById = useMemo(() => new Map(workOrders.map((w) => [w.id, w])), [workOrders]);
  const repById = useMemo(
    () => new Map(executionReports.map((r) => [r.id, r])),
    [executionReports]
  );
  const actById = useMemo(() => new Map(projectActions.map((a) => [a.id, a])), [projectActions]);
  const stmtById = useMemo(
    () => new Map(projectStatements.map((s) => [s.id, s])),
    [projectStatements]
  );
  const projStmtById = useMemo(
    () => new Map(ledgerProjectStatements.map((s) => [s.id, s])),
    [ledgerProjectStatements]
  );
  const topicById = useMemo(() => new Map(ledgerTopics.map((t) => [t.id, t])), [ledgerTopics]);
  const revById = useMemo(
    () => new Map(ledgerReviewDossiers.map((rd) => [rd.id, rd])),
    [ledgerReviewDossiers]
  );
  const formById = useMemo(
    () => new Map(projectFormSubmissions.map((f) => [f.id, f])),
    [projectFormSubmissions]
  );

  const uniqueDocIds = useMemo(() => dedupeIds(linkedDocumentIds), [linkedDocumentIds]);
  const uniqueAttIds = useMemo(() => dedupeIds(linkedAttachmentIds), [linkedAttachmentIds]);
  const uniqueWoIds = useMemo(() => dedupeIds(linkedWorkOrderIds), [linkedWorkOrderIds]);
  const uniqueRepIds = useMemo(() => dedupeIds(linkedReportIds), [linkedReportIds]);
  const uniqueActIds = useMemo(() => dedupeIds(linkedActionIds), [linkedActionIds]);
  const uniqueStmtIds = useMemo(() => dedupeIds(linkedStatementIds), [linkedStatementIds]);
  const uniqueProjStmtIds = useMemo(
    () => dedupeIds(linkedProjectStatementIds),
    [linkedProjectStatementIds]
  );
  const uniqueTopicIds = useMemo(() => dedupeIds(linkedTopicIds), [linkedTopicIds]);
  const uniqueRevIds = useMemo(() => dedupeIds(linkedReviewDossierIds), [linkedReviewDossierIds]);
  const uniqueFormIds = useMemo(
    () => dedupeIds(linkedFormSubmissionIds),
    [linkedFormSubmissionIds]
  );

  const resolvedAttachments = useMemo(
    () => uniqueAttIds.map((id) => attById.get(id)).filter(Boolean) as AttachmentRecord[],
    [uniqueAttIds, attById]
  );

  // Also include attachments directly attached to linked letters so the user sees them immediately!
  const siblingDocsAttachments = useMemo(() => {
    const ids = new Set(resolvedAttachments.map((a) => a.id));
    const extras: Array<{ att: AttachmentRecord; fromDocSubject: string }> = [];
    for (const did of uniqueDocIds) {
      const doc = docById.get(did);
      if (!doc) continue;
      for (const aid of doc.attachmentIds ?? []) {
        if (ids.has(aid)) continue;
        const att = attById.get(aid);
        if (att) {
          ids.add(att.id);
          extras.push({ att, fromDocSubject: doc.subject || doc.documentNumber || did });
        }
      }
    }
    return extras;
  }, [uniqueDocIds, docById, attById, resolvedAttachments]);

  const allPreviewSiblings = useMemo(
    () => [...resolvedAttachments, ...siblingDocsAttachments.map((x) => x.att)],
    [resolvedAttachments, siblingDocsAttachments]
  );

  const totalNonAttachmentRefs =
    uniqueDocIds.length +
    uniqueWoIds.length +
    uniqueRepIds.length +
    uniqueActIds.length +
    uniqueStmtIds.length +
    uniqueProjStmtIds.length +
    uniqueTopicIds.length +
    uniqueRevIds.length +
    uniqueFormIds.length;
  const totalRefs = totalNonAttachmentRefs + uniqueAttIds.length;

  return (
    <div className="space-y-3">
      {/* Real Attachments & Images Grid */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="flex items-center gap-1.5 text-[11px] font-bold text-[#1D3250]">
            <Paperclip className="h-3.5 w-3.5 text-[#1E4D38]" />
            <span>
              تصاویر و فایل‌های متصل ({toPersianDigits(uniqueAttIds.length)} مستقیم
              {siblingDocsAttachments.length > 0
                ? ` · ${toPersianDigits(siblingDocsAttachments.length)} از نامه‌های مرتبط`
                : ''}
              )
            </span>
          </h5>
        </div>

        {uniqueAttIds.length === 0 && siblingDocsAttachments.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D4CEBF] bg-[#FAF8F3] px-3 py-3 text-[11px] text-[#64707D]">
            فایل یا تصویری به این اعلام کارکرد متصل نشده است.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {uniqueAttIds.map((id) => {
              const att = attById.get(id);
              if (!att) {
                return (
                  <div
                    key={`missing-att-${id}`}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] p-3 text-[11px] text-[#8A2E2E]"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 font-bold">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>فایل مفقود یا نامعتبر</span>
                      </div>
                      <div className="text-[10px] break-all">شناسه مرجع: {id}</div>
                      <div className="text-[10px]">
                        این پیوست در حافظه محلی پروژه یافت نشد.
                      </div>
                    </div>
                    {editable && onRemoveAttachment && (
                      <button
                        type="button"
                        onClick={() => onRemoveAttachment(id)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] font-semibold text-[#8A2E2E] hover:bg-[#F5E0E0] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        حذف ارتباط معیوب
                      </button>
                    )}
                  </div>
                );
              }

              const isImg = isImageAttachment(att);
              const isPdf = isPdfAttachment(att);
              const readable = hasReadableBlob(att);

              return (
                <div
                  key={att.id}
                  className={`flex flex-col justify-between gap-2 rounded-xl border p-2.5 text-[11px] ${
                    readable
                      ? 'border-[#D4CEBF] bg-white'
                      : 'border-[#DFB8B8] bg-[#FBF1F1]'
                  }`}
                >
                  <div className="space-y-2">
                    {isImg ? (
                      <RealImageThumbnail
                        attachment={att}
                        onClick={() => onPreviewAttachment(att, allPreviewSiblings)}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => onPreviewAttachment(att, allPreviewSiblings)}
                        className="flex h-20 w-full flex-col items-center justify-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-2 text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                      >
                        {isPdf ? (
                          <FileText className="h-6 w-6 text-[#8A2E2E]" />
                        ) : (
                          <Paperclip className="h-6 w-6 text-[#243B5A]" />
                        )}
                        <span className="text-[10px] font-semibold">
                          {readable
                            ? isPdf
                              ? 'پیش‌نمایش PDF'
                              : 'بازکردن / پیش‌نمایش فایل'
                            : 'فایل غیرقابل‌خواندن / مفقود'}
                        </span>
                      </button>
                    )}

                    <div className="space-y-0.5">
                      <div
                        className="font-bold text-[#1D3250] break-words"
                        title={att.fileName}
                      >
                        {att.fileName}
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[10px] text-[#5B6573]">
                        <span className="rounded bg-[#EEF6F1] px-1.5 py-0.25 font-medium text-[#1E4D38]">
                          {att.documentType || 'پیوست'}
                        </span>
                        {att.documentNumber && (
                          <span>شماره: {toPersianDigits(att.documentNumber)}</span>
                        )}
                        <span>
                          تاریخ: {att.documentDate ? formatJalaliDate(att.documentDate) : '—'}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#64707D] break-all">
                        نوع: {att.mimeType || 'نامشخص'} · حجم: {formatFileSize(att.size || 0)} · شناسه: {att.id}
                      </div>
                      {!readable && (
                        <div className="flex items-center gap-1 text-[10px] font-semibold text-[#8A2E2E]">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span>محتوای فایل در حافظه موجود نیست.</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[#ECE8DE] pt-2">
                    <button
                      type="button"
                      onClick={() => onPreviewAttachment(att, allPreviewSiblings)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#243B5A] px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
                    >
                      {isImg ? <ImageIcon className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      مشاهده کامل
                    </button>
                    {editable && onRemoveAttachment && (
                      <button
                        type="button"
                        onClick={() => onRemoveAttachment(att.id)}
                        title="حذف ارتباط (فایل اصلی حذف نمی‌شود)"
                        className="inline-flex items-center justify-center rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10.5px] text-[#8A2E2E] hover:bg-[#FBF1F1] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {siblingDocsAttachments.map(({ att, fromDocSubject }) => (
              <div
                key={`doc-att-${att.id}`}
                className="flex flex-col justify-between gap-2 rounded-xl border border-[#C6D5E6] bg-[#F7FAFD] p-2.5 text-[11px]"
              >
                <div className="space-y-2">
                  {isImageAttachment(att) ? (
                    <RealImageThumbnail
                      attachment={att}
                      onClick={() => onPreviewAttachment(att, allPreviewSiblings)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onPreviewAttachment(att, allPreviewSiblings)}
                      className="flex h-20 w-full flex-col items-center justify-center gap-1 rounded-lg border border-[#C6D5E6] bg-white px-2 text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                    >
                      <FileText className="h-6 w-6 text-[#243B5A]" />
                      <span className="text-[10px] font-semibold">مشاهده فایل نامه مرتبط</span>
                    </button>
                  )}
                  <div className="space-y-0.5">
                    <div className="font-bold text-[#1D3250] break-words" title={att.fileName}>
                      {att.fileName}
                    </div>
                    <div className="text-[10px] text-[#1D4E89] break-words">
                      از نامه: {fromDocSubject}
                    </div>
                    <div className="text-[10px] text-[#64707D] break-all">
                      {att.mimeType || 'نامشخص'} · {formatFileSize(att.size || 0)} · شناسه: {att.id}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onPreviewAttachment(att, allPreviewSiblings)}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[#243B5A]/40 bg-white px-2 py-1 text-[10.5px] font-semibold text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                >
                  <Eye className="h-3 w-3" />
                  مشاهده کامل
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Connected Letters, Directives, Work Orders, Execution Reports & Actions */}
      <div className="space-y-2">
        <h5 className="flex items-center gap-1.5 text-[11px] font-bold text-[#1D3250]">
          <Link2 className="h-3.5 w-3.5 text-[#243B5A]" />
          <span>
            نامه‌ها، ابلاغیه‌ها، صورت‌وضعیت‌ها و ارتباطات ثبت‌شده ({toPersianDigits(totalNonAttachmentRefs)})
          </span>
        </h5>

        {totalRefs === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D4CEBF] bg-[#FAF8F3] px-3 py-2.5 text-[11px] text-[#64707D]">
            هیچ ارتباطی (نامه، ابلاغیه، دستورکار یا اقدام) برای این اعلام ثبت نشده است.
          </div>
        ) : (
          <div className="space-y-1.5">
            {uniqueDocIds.map((id) => {
              const d = docById.get(id);
              if (!d) {
                return (
                  <div
                    key={`missing-doc-${id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-3 py-2 text-[11px] text-[#8A2E2E]"
                  >
                    <span className="flex items-center gap-1.5 break-all">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      سند/نامه مفقود یا حذف‌شده (شناسه: {id})
                    </span>
                    {editable && onRemoveDocument && (
                      <button
                        type="button"
                        onClick={() => onRemoveDocument(id)}
                        className="rounded border border-[#DFB8B8] bg-white px-2 py-0.5 text-[10px] font-semibold cursor-pointer"
                      >
                        حذف ارتباط معیوب
                      </button>
                    )}
                  </div>
                );
              }
              return (
                <div
                  key={`doc-${d.id}`}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-[11px]"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#243B5A]" />
                      <span className="rounded bg-[#EEF3F9] px-1.5 py-0.25 text-[10px] font-semibold text-[#243B5A]">
                        {d.category || 'سند / نامه'}
                      </span>
                      <strong className="text-[#1D3250] break-words" title={d.subject}>
                        {d.subject || d.documentNumber || d.id}
                      </strong>
                    </div>
                    <div className="text-[10.5px] text-[#5B6573]">
                      {d.documentNumber ? `شماره: ${toPersianDigits(d.documentNumber)} · ` : ''}
                      تاریخ: {d.date ? formatJalaliDate(d.date) : 'نامشخص'} · وضعیت: متصل · شناسه: {d.id}
                    </div>
                    {d.summary && (
                      <div className="text-[10.5px] text-[#4B5563] break-words" title={d.summary}>
                        {d.summary}
                      </div>
                    )}
                  </div>
                  {editable && onRemoveDocument && (
                    <button
                      type="button"
                      onClick={() => onRemoveDocument(d.id)}
                      title="حذف ارتباط (سند اصلی حذف نمی‌شود)"
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] hover:bg-[#FBF1F1] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}

            {uniqueWoIds.map((id) => {
              const wo = woById.get(id);
              return (
                <div
                  key={`wo-${id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                    wo ? 'border-[#C6D5E6] bg-[#F7FAFD]' : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="ml-1.5 rounded bg-[#EEF4FA] px-1.5 py-0.25 text-[10px] font-semibold text-[#1D4E89]">
                      دستورکار
                    </span>
                    {wo ? (
                      <strong className="text-[#1D3250] break-words">
                        {wo.letterNumber ? `${toPersianDigits(wo.letterNumber)} — ` : ''}
                        {wo.title || wo.occasion || wo.id}
                      </strong>
                    ) : (
                      <span>دستورکار مفقود (شناسه: {id})</span>
                    )}
                  </div>
                  {editable && onRemoveWorkOrder && (
                    <button
                      type="button"
                      onClick={() => onRemoveWorkOrder(id)}
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}

            {uniqueRepIds.map((id) => {
              const rep = repById.get(id);
              return (
                <div
                  key={`rep-${id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                    rep ? 'border-[#B6D1C2] bg-[#F4FAF6]' : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="ml-1.5 rounded bg-[#EEF6F1] px-1.5 py-0.25 text-[10px] font-semibold text-[#1E4D38]">
                      اعلام کارکرد
                    </span>
                    {rep ? (
                      <strong className="text-[#1D3250] break-words">
                        {rep.reportNumber} — {formatJalaliDate(rep.reportDate)} ({rep.status})
                      </strong>
                    ) : (
                      <span>اعلام کارکرد مفقود (شناسه: {id})</span>
                    )}
                  </div>
                  {editable && onRemoveReport && (
                    <button
                      type="button"
                      onClick={() => onRemoveReport(id)}
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}

            {uniqueActIds.map((id) => {
              const act = actById.get(id);
              return (
                <div
                  key={`act-${id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                    act ? 'border-[#E6D3A7] bg-[#FDF8EC]' : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="ml-1.5 rounded bg-white px-1.5 py-0.25 text-[10px] font-semibold text-[#785616]">
                      اقدام پرونده
                    </span>
                    {act ? (
                      <strong className="text-[#1D3250] break-words" title={act.description}>
                        {act.title} ({formatJalaliDate(act.registeredDate)})
                      </strong>
                    ) : (
                      <span>اقدام مفقود (شناسه: {id})</span>
                    )}
                  </div>
                  {editable && onRemoveAction && (
                    <button
                      type="button"
                      onClick={() => onRemoveAction(id)}
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}

            {uniqueStmtIds.map((id) => {
              const st = stmtById.get(id);
              return (
                <div
                  key={`stmt-${id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                    st ? 'border-[#C6D5E6] bg-[#EEF4FA]' : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="ml-1.5 rounded bg-white px-1.5 py-0.25 text-[10px] font-semibold text-[#1D4E89]">
                      صورت‌وضعیت (فقط‌خواندنی)
                    </span>
                    {st ? (
                      <strong className="text-[#1D3250] break-words">
                        {st.statementType} شماره {toPersianDigits(st.statementNumber || st.id)} ({st.status})
                      </strong>
                    ) : (
                      <span>صورت‌وضعیت مفقود (شناسه: {id})</span>
                    )}
                  </div>
                  {editable && onRemoveStatement && (
                    <button
                      type="button"
                      onClick={() => onRemoveStatement(id)}
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}

            {uniqueProjStmtIds.map((id) => {
              const ps = projStmtById.get(id);
              return (
                <div
                  key={`pstmt-${id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                    ps ? 'border-[#C6D5E6] bg-[#F7FAFD]' : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="ml-1.5 rounded bg-white px-1.5 py-0.25 text-[10px] font-semibold text-[#243B5A]">
                      صورت‌وضعیت سیستمی (فقط‌خواندنی)
                    </span>
                    {ps ? (
                      <strong className="text-[#1D3250] break-words">
                        {ps.title || ps.statementNumber} ({ps.status})
                      </strong>
                    ) : (
                      <span>صورت‌وضعیت سیستمی مفقود (شناسه: {id})</span>
                    )}
                  </div>
                  {editable && onRemoveProjectStatement && (
                    <button
                      type="button"
                      onClick={() => onRemoveProjectStatement(id)}
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}

            {uniqueRevIds.map((id) => {
              const rd = revById.get(id);
              return (
                <div
                  key={`rev-${id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                    rd ? 'border-[#D4CEBF] bg-[#FAF8F3]' : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="ml-1.5 rounded bg-white px-1.5 py-0.25 text-[10px] font-semibold text-[#243B5A]">
                      پرونده رسیدگی
                    </span>
                    {rd ? (
                      <strong className="text-[#1D3250] break-words">
                        {rd.caseNumber}{rd.periodLabel ? ` — ${rd.periodLabel}` : ''} ({rd.status})
                      </strong>
                    ) : (
                      <span>پرونده رسیدگی مفقود (شناسه: {id})</span>
                    )}
                  </div>
                  {editable && onRemoveReviewDossier && (
                    <button
                      type="button"
                      onClick={() => onRemoveReviewDossier(id)}
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}

            {uniqueTopicIds.map((id) => {
              const tp = topicById.get(id);
              return (
                <div
                  key={`topic-${id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                    tp ? 'border-[#B6D1C2] bg-[#F4FAF6]' : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="ml-1.5 rounded bg-white px-1.5 py-0.25 text-[10px] font-semibold text-[#1E4D38]">
                      موضوع / فعالیت
                    </span>
                    {tp ? (
                      <strong className="text-[#1D3250] break-words">{tp.title}</strong>
                    ) : (
                      <span>موضوع مفقود (شناسه: {id})</span>
                    )}
                  </div>
                  {editable && onRemoveTopic && (
                    <button
                      type="button"
                      onClick={() => onRemoveTopic(id)}
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}

            {uniqueFormIds.map((id) => {
              const fm = formById.get(id);
              return (
                <div
                  key={`form-${id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                    fm ? 'border-[#D4CEBF] bg-white' : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="ml-1.5 rounded bg-[#EEF3F9] px-1.5 py-0.25 text-[10px] font-semibold text-[#243B5A]">
                      فرم ثبت‌شده
                    </span>
                    {fm ? (
                      <strong className="text-[#1D3250] break-words">
                        {fm.templateTitle}{fm.submissionNumber ? ` — شماره ${toPersianDigits(fm.submissionNumber)}` : ''} ({fm.status})
                      </strong>
                    ) : (
                      <span>فرم مفقود (شناسه: {id})</span>
                    )}
                  </div>
                  {editable && onRemoveFormSubmission && (
                    <button
                      type="button"
                      onClick={() => onRemoveFormSubmission(id)}
                      className="rounded-lg border border-[#DFB8B8] bg-white px-2 py-1 text-[10px] text-[#8A2E2E] cursor-pointer"
                    >
                      حذف ارتباط
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
