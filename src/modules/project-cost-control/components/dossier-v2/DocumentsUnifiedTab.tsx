import React, { useMemo, useState } from 'react';
import { Eye, FileText, Paperclip, Search } from 'lucide-react';
import { AttachmentRecord, DocumentItem, ProgressStatement } from '../../../../types';
import { formatJalaliDate, toPersianDigits } from '../../../../utils/format';
import { ProjectCostControlLedger } from '../../types';
import { buildUnifiedDossierDocuments, UnifiedDocCategory } from './dossierCalculations';

export interface DocumentsUnifiedTabProps {
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  ledger: ProjectCostControlLedger;
  legacyStatements: ProgressStatement[];
  initialFilter?: { workOrderId?: string; reportId?: string } | null;
  onClearFilter?: () => void;
  onPreviewAttachment: (att: AttachmentRecord, siblings?: AttachmentRecord[]) => void;
}

const CATEGORIES: Array<'همه' | UnifiedDocCategory> = [
  'همه',
  'قرارداد و الحاقیه',
  'ابلاغ و شروع پروژه',
  'نامه دستورکار',
  'اعلام کارکرد و هزینه',
  'فاکتور و سند مالی',
  'مکاتبات دفتر فنی و پیمانکار',
  'مرتبط با صورت‌وضعیت',
  'پیوست و تصویر',
];

export const DocumentsUnifiedTab: React.FC<DocumentsUnifiedTabProps> = ({
  projectDocs,
  projectAttachments,
  ledger,
  legacyStatements,
  initialFilter = null,
  onClearFilter,
  onPreviewAttachment,
}) => {
  const unified = useMemo(
    () =>
      buildUnifiedDossierDocuments({
        projectDocs,
        projectAttachments,
        ledger,
        legacyStatements,
      }),
    [projectDocs, projectAttachments, ledger, legacyStatements]
  );

  const [category, setCategory] = useState<'همه' | UnifiedDocCategory>('همه');
  const [search, setSearch] = useState('');
  const [letterNo, setLetterNo] = useState('');
  const [woFilter, setWoFilter] = useState(initialFilter?.workOrderId ?? '');
  const [reportFilter, setReportFilter] = useState(initialFilter?.reportId ?? '');
  const [statementFilter, setStatementFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const statuses = useMemo(
    () => Array.from(new Set(unified.map((u) => u.status).filter(Boolean))),
    [unified]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const ln = letterNo.trim().toLowerCase();
    return unified.filter((item) => {
      if (category !== 'همه' && item.category !== category) return false;
      if (woFilter && !item.workOrderIds.includes(woFilter)) return false;
      if (reportFilter && !item.reportIds.includes(reportFilter)) return false;
      if (statementFilter && !item.statementIds.includes(statementFilter)) return false;
      if (statusFilter && item.status !== statusFilter) return false;
      if (dateFrom && item.date && item.date < dateFrom) return false;
      if (dateTo && item.date && item.date > dateTo) return false;
      if (ln && !item.letterNumber.toLowerCase().includes(ln)) return false;
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q) &&
        !item.letterNumber.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [unified, category, woFilter, reportFilter, statementFilter, statusFilter, dateFrom, dateTo, letterNo, search]);

  const woMap = useMemo(
    () => new Map((ledger.workOrders ?? []).map((w) => [w.id, w])),
    [ledger.workOrders]
  );
  const repMap = useMemo(
    () => new Map((ledger.executionReports ?? []).map((r) => [r.id, r])),
    [ledger.executionReports]
  );
  const stmtMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of ledger.projectStatements ?? []) m.set(s.id, s.statementNumber || s.title);
    for (const s of legacyStatements) m.set(s.id, s.statementNumber || s.projectTitle || s.id);
    return m;
  }, [ledger.projectStatements, legacyStatements]);

  const resetFilters = () => {
    setCategory('همه');
    setSearch('');
    setLetterNo('');
    setWoFilter('');
    setReportFilter('');
    setStatementFilter('');
    setStatusFilter('');
    setDateFrom('');
    setDateTo('');
    onClearFilter?.();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-[#1D3250]">
              مخزن یکپارچه مکاتبات و اسناد ({toPersianDigits(filtered.length)} از{' '}
              {toPersianDigits(unified.length)})
            </h4>
            <p className="text-[11px] text-[#5B6573]">
              هر نامه و پیوست فقط یک بار ذخیره می‌شود و در دستورکارها، اعلام‌ها و صورت‌وضعیت‌ها با
              شناسه مرجع نمایش داده می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-lg border border-[#D4CEBF] bg-white px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#F5F3EE] cursor-pointer"
          >
            پاک‌کردن فیلترها
          </button>
        </div>

        {/* All 7 required filters */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#64707D]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو در عنوان یا شرح..."
              className="w-full rounded-lg border border-[#D4CEBF] bg-white py-2 pl-2 pr-8 text-xs"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as 'همه' | UnifiedDocCategory)}
            className="rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-2 text-xs"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                نوع سند: {c}
              </option>
            ))}
          </select>
          <input
            value={letterNo}
            onChange={(e) => setLetterNo(e.target.value)}
            placeholder="شماره نامه..."
            className="rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-2 text-xs"
          />
          <select
            value={woFilter}
            onChange={(e) => setWoFilter(e.target.value)}
            className="rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-2 text-xs"
          >
            <option value="">همه دستورکارها</option>
            {(ledger.workOrders ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.letterNumber || w.title || w.id}
              </option>
            ))}
          </select>
          <select
            value={reportFilter}
            onChange={(e) => setReportFilter(e.target.value)}
            className="rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-2 text-xs"
          >
            <option value="">همه اعلام‌های کارکرد</option>
            {(ledger.executionReports ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.reportNumber}
              </option>
            ))}
          </select>
          <select
            value={statementFilter}
            onChange={(e) => setStatementFilter(e.target.value)}
            className="rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-2 text-xs"
          >
            <option value="">همه صورت‌وضعیت‌ها</option>
            {(ledger.projectStatements ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.statementNumber || s.title}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-2 text-xs"
          >
            <option value="">همه وضعیت‌ها</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-1/2 rounded-lg border border-[#D4CEBF] bg-white px-2 py-2 text-[11px]"
              title="از تاریخ"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-1/2 rounded-lg border border-[#D4CEBF] bg-white px-2 py-2 text-[11px]"
              title="تا تاریخ"
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D4CEBF] bg-white py-10 text-center text-xs text-[#64707D]">
          سند یا پیوستی مطابق فیلترهای انتخاب‌شده یافت نشد.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#E2DDD2] bg-white p-3.5 text-xs"
            >
              <div className="space-y-1 min-w-[220px] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {item.sourceKind === 'document' ? (
                    <FileText className="h-4 w-4 text-[#243B5A]" />
                  ) : (
                    <Paperclip className="h-4 w-4 text-[#1E4D38]" />
                  )}
                  <strong className="text-[#1D3250]">{item.title}</strong>
                  <span className="rounded-full border border-[#D4CEBF] bg-[#FAF8F3] px-2 py-0.5 text-[10px] font-semibold text-[#243B5A]">
                    {item.category}
                  </span>
                  <span className="rounded-full bg-[#F0EDE6] px-2 py-0.5 text-[10px] text-[#4B5563]">
                    {item.status}
                  </span>
                </div>
                <div className="text-[11px] text-[#5B6573]">
                  {item.letterNumber ? `شماره نامه: ${toPersianDigits(item.letterNumber)} | ` : ''}
                  تاریخ: {item.date ? formatJalaliDate(item.date) : 'نامشخص'}
                </div>
                {item.description && (
                  <p className="text-[11px] text-[#4B5563]">{item.description}</p>
                )}
                {(item.workOrderIds.length > 0 ||
                  item.reportIds.length > 0 ||
                  item.statementIds.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
                    {item.workOrderIds.map((wid) => (
                      <span
                        key={wid}
                        className="rounded bg-[#EEF4FA] px-2 py-0.5 text-[#1D4E89]"
                      >
                        دستورکار: {woMap.get(wid)?.letterNumber || wid}
                      </span>
                    ))}
                    {item.reportIds.map((rid) => (
                      <span
                        key={rid}
                        className="rounded bg-[#EEF6F1] px-2 py-0.5 text-[#1E4D38]"
                      >
                        اعلام: {repMap.get(rid)?.reportNumber || rid}
                      </span>
                    ))}
                    {item.statementIds.map((sid) => (
                      <span
                        key={sid}
                        className="rounded bg-[#FDF8EC] px-2 py-0.5 text-[#785616]"
                      >
                        صورت‌وضعیت: {stmtMap.get(sid) || sid}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {item.attachmentRef && (
                <button
                  type="button"
                  onClick={() => onPreviewAttachment(item.attachmentRef!)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A]/30 bg-[#FAF8F3] px-3 py-1.5 text-[11px] font-semibold text-[#243B5A] hover:bg-[#EFECE4] cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  پیش‌نمایش
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
