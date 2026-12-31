import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  Info,
  Link2,
  Search,
  X,
} from 'lucide-react';
import {
  ActionItem,
  AttachmentRecord,
  DocumentItem,
  FormSubmission,
  ProgressStatement,
} from '../../../../types';
import { formatJalaliDate, toPersianDigits } from '../../../../utils/format';
import {
  CostControlItem,
  CostControlWorkOrder,
  ProjectGeneratedStatement,
  WorkOrderExecutionReport,
  WorkOrderReviewDossier,
} from '../../types';
import {
  buildGroupedRelationCatalog,
  ExecutionReportLinkSelection,
  RELATION_GROUPS,
  RelationCatalogEntry,
  RelationGroupKey,
  removeSelectionBySource,
  toggleSelectionBySource,
} from './dossierRelations';

export interface ExecutionReportRelationsPickerProps {
  projectId: string;
  workOrders: CostControlWorkOrder[];
  executionReports: WorkOrderExecutionReport[];
  projectDocs: DocumentItem[];
  projectActions: ActionItem[];
  projectAttachments: AttachmentRecord[];
  projectStatements?: ProgressStatement[];
  ledgerProjectStatements?: ProjectGeneratedStatement[];
  ledgerTopics?: CostControlItem[];
  ledgerReviewDossiers?: WorkOrderReviewDossier[];
  projectFormSubmissions?: FormSubmission[];
  selection: ExecutionReportLinkSelection;
  onChangeSelection: (next: ExecutionReportLinkSelection) => void;
  onPreviewAttachment: (att: AttachmentRecord, siblings: AttachmentRecord[]) => void;
  excludeReportId?: string;
}

/**
 * Compact collapsible grouped selector for linking ALL real project records
 * (work orders, directives, execution reports, letters, actions, attachments)
 * to an execution report.
 * - Closed by default to keep forms clean & compact
 * - Searchable with internal scroll
 * - Grouped strictly by real record type
 * - Full title visible via wrapping, Tooltip (`title`), and expandable detail view
 * - Duplicate-safe ID-based links; removing a link never deletes the source file/record
 */
export const ExecutionReportRelationsPicker: React.FC<ExecutionReportRelationsPickerProps> = ({
  projectId,
  workOrders,
  executionReports,
  projectDocs,
  projectActions,
  projectAttachments,
  projectStatements = [],
  ledgerProjectStatements = [],
  ledgerTopics = [],
  ledgerReviewDossiers = [],
  projectFormSubmissions = [],
  selection,
  onChangeSelection,
  onPreviewAttachment,
  excludeReportId,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | RelationGroupKey>('all');
  const [expandedDetailKey, setExpandedDetailKey] = useState<string | null>(null);

  const catalog = useMemo(
    () =>
      buildGroupedRelationCatalog({
        projectId,
        workOrders,
        executionReports,
        projectDocs,
        projectActions,
        projectAttachments,
        projectStatements,
        ledgerProjectStatements,
        ledgerTopics,
        ledgerReviewDossiers,
        projectFormSubmissions,
        selection,
        excludeReportId,
      }),
    [
      projectId,
      workOrders,
      executionReports,
      projectDocs,
      projectActions,
      projectAttachments,
      projectStatements,
      ledgerProjectStatements,
      ledgerTopics,
      ledgerReviewDossiers,
      projectFormSubmissions,
      selection,
      excludeReportId,
    ]
  );

  const allAttachmentRefs = useMemo(
    () => catalog.map((e) => e.attachmentRef).filter(Boolean) as AttachmentRecord[],
    [catalog]
  );

  const selectedEntries = useMemo(
    () => catalog.filter((e) => e.isSelected),
    [catalog]
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((e) => {
      if (groupFilter !== 'all' && e.group !== groupFilter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.number.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.typeLabel.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q)
      );
    });
  }, [catalog, groupFilter, search]);

  const groupedSections = useMemo(() => {
    return RELATION_GROUPS.map((g) => ({
      ...g,
      items: filteredCatalog.filter((e) => e.group === g.key),
    })).filter((g) => g.items.length > 0);
  }, [filteredCatalog]);

  const handleToggle = (entry: RelationCatalogEntry) => {
    onChangeSelection(toggleSelectionBySource(selection, entry.sourceKind, entry.id));
  };

  const handleRemove = (entry: RelationCatalogEntry) => {
    onChangeSelection(removeSelectionBySource(selection, entry.sourceKind, entry.id));
  };

  const totalSelectedCount =
    selection.linkedWorkOrderIds.length +
    selection.linkedDocumentIds.length +
    selection.linkedReportIds.length +
    selection.linkedActionIds.length +
    selection.linkedAttachmentIds.length +
    selection.linkedStatementIds.length +
    selection.linkedProjectStatementIds.length +
    selection.linkedTopicIds.length +
    selection.linkedReviewDossierIds.length +
    selection.linkedFormSubmissionIds.length;

  return (
    <div className="rounded-xl border border-[#D4CEBF] bg-white p-3 space-y-2.5">
      {/* Compact Header / Dropdown Toggle (closed by default) */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 py-2 text-right text-xs transition-colors hover:border-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
        aria-expanded={open}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Link2 className="h-4 w-4 shrink-0 text-[#243B5A]" />
          <div className="min-w-0">
            <div className="font-bold text-[#1D3250]">
              انتخاب و مدیریت ارتباطات، مکاتبات، ابلاغیه‌ها و پیوست‌ها (
              {toPersianDigits(totalSelectedCount)} متصل · {toPersianDigits(catalog.length)} مورد موجود)
            </div>
            <div className="text-[10.5px] text-[#5B6573]">
              فقط ارجاع با شناسه اصلی ذخیره می‌شود — بدون ایجاد فایل یا هزینه تکراری
            </div>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#D4CEBF] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#243B5A]">
          {open ? (
            <>
              بستن فهرست
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              باز کردن فهرست
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </span>
      </button>

      {/* Selected Pills / Chips with Full Readable Title & Remove */}
      {selectedEntries.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedEntries.map((entry) => (
            <div
              key={`sel-${entry.key}`}
              className="flex max-w-full items-start gap-1.5 rounded-lg border border-[#C6D5E6] bg-[#EEF4FA] px-2.5 py-1 text-[10.5px] text-[#1D3250]"
              title={`${entry.typeLabel}${entry.number ? ` (${entry.number})` : ''} — ${entry.title}${entry.description ? `\n${entry.description}` : ''}`}
            >
              <span className="font-semibold text-[#1D4E89] shrink-0">[{entry.typeLabel}]</span>
              <span className="break-words">{entry.title}</span>
              {entry.attachmentRef && (
                <button
                  type="button"
                  onClick={() => onPreviewAttachment(entry.attachmentRef!, allAttachmentRefs)}
                  title="پیش‌نمایش فایل واقعی"
                  className="shrink-0 text-[#1E4D38] hover:underline cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleRemove(entry)}
                title="حذف این ارتباط"
                className="shrink-0 text-[#8A2E2E] hover:opacity-75 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Collapsible Searchable Grouped Panel */}
      {open && (
        <div className="space-y-2.5 rounded-xl border border-[#C6D5E6] bg-[#FAF8F3] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute right-2.5 top-2 h-3.5 w-3.5 text-[#64707D]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجو در عنوان، شماره، نوع مدرک یا توضیح..."
                className="w-full rounded-lg border border-[#D4CEBF] bg-white py-1.5 pl-2.5 pr-8 text-xs focus:border-[#243B5A] focus:outline-none"
              />
            </div>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value as 'all' | RelationGroupKey)}
              className="rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">همه دسته‌ها ({toPersianDigits(catalog.length)})</option>
              {RELATION_GROUPS.map((g) => {
                const count = catalog.filter((e) => e.group === g.key).length;
                return (
                  <option key={g.key} value={g.key}>
                    {g.label} ({toPersianDigits(count)})
                  </option>
                );
              })}
            </select>
          </div>

          {groupedSections.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D4CEBF] bg-white py-6 text-center text-xs text-[#64707D]">
              موردی با این جستجو در پرونده یافت نشد.
            </div>
          ) : (
            <div className="max-h-72 space-y-3 overflow-y-auto pl-1">
              {groupedSections.map((sec) => (
                <div key={sec.key} className="space-y-1.5">
                  <div className="sticky top-0 z-10 rounded bg-[#E9E4D8] px-2.5 py-1 text-[11px] font-bold text-[#1D3250]">
                    {sec.label} ({toPersianDigits(sec.items.length)})
                  </div>
                  <div className="space-y-1">
                    {sec.items.map((entry) => {
                      const isExpanded = expandedDetailKey === entry.key;
                      const fullTooltip = `${entry.typeLabel}${entry.number ? ` | شماره: ${entry.number}` : ''}${entry.date ? ` | تاریخ: ${formatJalaliDate(entry.date)}` : ''}\n${entry.title}${entry.description ? `\n${entry.description}` : ''}`;
                      return (
                        <div
                          key={entry.key}
                          className={`rounded-lg border px-2.5 py-2 text-[11px] transition-colors ${
                            entry.isSelected
                              ? 'border-[#243B5A] bg-[#EEF4FA]'
                              : 'border-[#E2DDD2] bg-white hover:border-[#243B5A]/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <label
                              className="flex min-w-0 flex-1 items-start gap-2 cursor-pointer"
                              title={fullTooltip}
                            >
                              <input
                                type="checkbox"
                                checked={entry.isSelected}
                                onChange={() => handleToggle(entry)}
                                className="mt-0.5 shrink-0"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded bg-[#F0EDE6] px-1.5 py-0.25 text-[10px] font-semibold text-[#243B5A]">
                                    {entry.typeLabel}
                                  </span>
                                  {entry.isSelected && (
                                    <span className="inline-flex items-center gap-0.5 rounded bg-[#1E4D38] px-1.5 py-0.25 text-[10px] font-medium text-white">
                                      <Check className="h-2.5 w-2.5" />
                                      متصل
                                    </span>
                                  )}
                                  <span className="font-bold text-[#1D3250] break-words">
                                    {entry.title}
                                  </span>
                                </div>
                                <div className="text-[10px] text-[#5B6573]">
                                  {entry.number ? `شماره: ${toPersianDigits(entry.number)} · ` : ''}
                                  تاریخ: {entry.date ? formatJalaliDate(entry.date) : 'نامشخص'}
                                </div>
                              </div>
                            </label>
                            <div className="flex shrink-0 items-center gap-1">
                              {(entry.description || entry.title.length > 40) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedDetailKey(isExpanded ? null : entry.key)
                                  }
                                  title="مشاهده عنوان و متن کامل رکورد"
                                  className="inline-flex items-center gap-0.5 rounded border border-[#D4CEBF] bg-white px-1.5 py-0.5 text-[10px] text-[#243B5A] hover:bg-[#EFECE4] cursor-pointer"
                                >
                                  <Info className="h-3 w-3" />
                                  متن کامل
                                </button>
                              )}
                              {entry.attachmentRef && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onPreviewAttachment(entry.attachmentRef!, allAttachmentRefs)
                                  }
                                  title="پیش‌نمایش فایل واقعی"
                                  className="inline-flex items-center gap-0.5 rounded border border-[#B6D1C2] bg-[#EEF6F1] px-1.5 py-0.5 text-[10px] font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] cursor-pointer"
                                >
                                  <Eye className="h-3 w-3" />
                                  نمایش
                                </button>
                              )}
                            </div>
                          </div>
                          {isExpanded && (
                            <div className="mt-1.5 rounded border border-[#E2DDD2] bg-[#FAF8F3] px-2.5 py-1.5 text-[10.5px] text-[#374151] whitespace-pre-wrap break-words">
                              <div>
                                <strong>عنوان کامل:</strong> {entry.title}
                              </div>
                              {entry.description && (
                                <div className="mt-0.5">
                                  <strong>جزئیات:</strong> {entry.description}
                                </div>
                              )}
                              <div className="mt-0.5 text-[10px] text-[#64707D] break-all">
                                شناسه رکورد: {entry.id}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
