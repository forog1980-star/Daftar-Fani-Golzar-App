import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileDown,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react';
import { ProgressStatement, Project } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import { buildOfficialStatementExportPayload } from '../../utils/officialStatementForm';
import {
  exportOfficialStatementPdfFile,
  exportOfficialStatementWordDocx,
  printOfficialStatementPdf,
} from '../../utils/officialStatementWordExporter';
import { calculateStatementFinancials } from '../../utils/statementCalculations';
import { exportToExcelXlsx } from '../../utils/exportEngine';
import { formatAmount, formatJalaliDate, toPersianDigits } from '../../utils/format';
import { matchesPersianSearch } from '../../utils/searchEngine';

interface ProjectProgressStatementsSectionProps {
  project: Project;
  store: AppStore;
  autoOpenCreateKey?: number;
  searchQuery?: string;
}

/**
 * Legacy ProgressStatement Viewer — Strictly Read-Only Archive.
 * Statement creation/lifecycle now lives exclusively in `ProjectStatementsWorkspace`.
 */
export const ProjectProgressStatementsSection: React.FC<
  ProjectProgressStatementsSectionProps
> = ({ project, store, searchQuery = '' }) => {
  const [expanded, setExpanded] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const projectStatements = useMemo(
    () =>
      store.progressStatements
        .filter((s) => s.projectId === project.id)
        .sort((a, b) => (b.receiptDate || b.createdAt).localeCompare(a.receiptDate || a.createdAt)),
    [store.progressStatements, project.id]
  );

  const visibleStatements = useMemo(() => {
    if (!searchQuery.trim()) return projectStatements;
    return projectStatements.filter((st) =>
      matchesPersianSearch(searchQuery, [
        st.statementNumber,
        st.statementType,
        st.status,
        st.contractorName,
        st.workPeriodLabel,
      ])
    );
  }, [projectStatements, searchQuery]);

  if (projectStatements.length === 0) {
    return null;
  }

  const handlePdf = async (st: ProgressStatement) => {
    setExportFeedback(null);
    const out = await exportOfficialStatementPdfFile(
      st,
      `بایگانی-صورت-وضعیت-${project.code}-${st.statementNumber}`,
      store.settings.statementDefaults
    );
    if (!out.ok && !out.cancelled) {
      setExportFeedback(out.error || 'خروجی PDF ذخیره نشد.');
    }
  };

  const handlePrint = async (st: ProgressStatement) => {
    setExportFeedback(null);
    const out = await printOfficialStatementPdf(
      st,
      store.settings.statementDefaults,
      `بایگانی-صورت-وضعیت-${project.code}-${st.statementNumber}`
    );
    if (out && !out.ok && !out.cancelled) {
      setExportFeedback(out.error || 'چاپ مستقیم ناموفق بود.');
    }
  };

  const handleWord = async (st: ProgressStatement) => {
    setExportFeedback(null);
    const out = await exportOfficialStatementWordDocx(
      st,
      `بایگانی-صورت-وضعیت-${project.code}-${st.statementNumber}`,
      store.settings.statementDefaults
    );
    if (!out.ok && !out.cancelled) {
      setExportFeedback(out.error || 'خروجی Word ذخیره نشد.');
    }
  };

  const handleExcel = async (st: ProgressStatement) => {
    setExportFeedback(null);
    const payload = buildOfficialStatementExportPayload(
      st,
      store.settings.letterhead,
      store.settings.statementDefaults
    );
    const out = await exportToExcelXlsx(
      payload,
      `بایگانی-صورت-وضعیت-${project.code}-${st.statementNumber}`
    );
    if (!out.ok && !out.cancelled) {
      setExportFeedback(out.error || 'خروجی Excel ذخیره نشد.');
    }
  };

  return (
    <div className="rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right text-xs font-semibold text-[#1D3250] hover:bg-[#F2EEE6] cursor-pointer"
      >
        <span className="inline-flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-[#243B5A]" />
          <span>
            بایگانی صورت‌وضعیت‌های قدیمی (فقط‌خواندنی) — {toPersianDigits(visibleStatements.length)} فقره
          </span>
        </span>
        {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {expanded && (
        <div className="border-t border-[#E2DDD0] bg-white p-4 space-y-3">
          {exportFeedback && (
            <div role="alert" className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]">
              {exportFeedback}
            </div>
          )}
          <div className="overflow-x-auto rounded-lg border border-[#E2DDD0]">
            <table className="w-full text-right text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-[11px] text-[#5B6268]">
                  <th className="px-3 py-2 font-medium">شماره / نوع</th>
                  <th className="px-3 py-2 font-medium">تاریخ / دوره</th>
                  <th className="px-3 py-2 font-medium">مبلغ فعلی / تجمعی (ریال)</th>
                  <th className="px-3 py-2 font-medium">وضعیت تاریخی</th>
                  <th className="px-3 py-2 font-medium">خروجی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE7DA]">
                {visibleStatements.map((st) => {
                  const calc = calculateStatementFinancials(st);
                  return (
                    <tr key={st.id} className="hover:bg-[#FAF8F3]">
                      <td className="px-3 py-2">
                        <div className="font-bold text-[#1D3250]">{toPersianDigits(st.statementNumber)}</div>
                        <div className="text-[11px] text-[#5B6573]">{st.statementType}</div>
                      </td>
                      <td className="px-3 py-2">
                        <div>{formatJalaliDate(st.receiptDate)}</div>
                        <div className="text-[11px] text-[#788290]">{st.workPeriodLabel || '—'}</div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#243B5A]">{formatAmount(st.currentStatementAmount)}</div>
                        <div className="text-[11px] text-[#788290]">تجمعی: {formatAmount(calc.cumulativeAmount)}</div>
                      </td>
                      <td className="px-3 py-2">{st.status}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1">
                          <button type="button" onClick={() => void handlePdf(st)} title="PDF" className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] cursor-pointer"><FileDown className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => void handlePrint(st)} title="چاپ" className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] cursor-pointer"><Printer className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => void handleWord(st)} title="Word" className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] cursor-pointer"><FileText className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => void handleExcel(st)} title="Excel" className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] cursor-pointer"><FileSpreadsheet className="h-3.5 w-3.5" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
