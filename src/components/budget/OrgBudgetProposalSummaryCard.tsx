import React, { useState } from 'react';
import { FolderOpen, Printer } from 'lucide-react';
import { formatJalaliDate, toPersianDigits } from '../../utils/format';
import { exportOrgBudgetProposalExcel } from '../../utils/orgBudgetExcelExporter';
import { OrgBudgetProposalSheet } from '../../utils/orgBudgetForms';
import { BudgetProposalStatusVisualizer } from './BudgetProposalStatusVisualizer';
import { ProposalExportSelectorModal } from './ProposalExportSelectorModal';

interface OrgBudgetProposalSummaryCardProps {
  sheet: OrgBudgetProposalSheet;
  onEdit: () => void;
}

export const OrgBudgetProposalSummaryCard: React.FC<OrgBudgetProposalSummaryCardProps> = ({
  sheet,
  onEdit,
}) => {
  const [exportModalOpen, setExportModalOpen] = useState(false);

  return (
    <>
      <article className="w-full overflow-hidden rounded-2xl border border-[#DFD6C2] bg-[#FFFFFF]">
        {/* Full-Width Card Header (Zero-Pill Clean Metadata) */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE4D6] bg-[#FAF8F3] px-4 py-3.5 sm:px-5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5B6573] tabular-nums">
              <span className="font-semibold text-[#243B5A]">
                سال {toPersianDigits(sheet.fiscalYear)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#785616]">{sheet.status}</span>
              <span aria-hidden="true">·</span>
              <span>{toPersianDigits(sheet.rows.length)} ردیف بودجه</span>
              <span aria-hidden="true">·</span>
              <span>آخرین ویرایش: {formatJalaliDate(sheet.updatedAt || sheet.createdAt)}</span>
            </div>
            <h4 className="text-sm font-bold text-[#1D3250]">{sheet.sheetTitle}</h4>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#D4CEBF] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#243B5A] transition-colors hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span>چاپ و خروجی تفکیکی</span>
            </button>

            <button
              type="button"
              onClick={onEdit}
              title="باز کردن فهرست تک‌تک کد پروژه‌ها برای مشاهده، افزودن و ویرایش ردیف‌ها"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span>ورود به فهرست کد پروژه‌ها</span>
            </button>
          </div>
        </header>

        <BudgetProposalStatusVisualizer
          sheet={sheet}
          embedded
          onAddFirstRow={onEdit}
          addFirstRowLabel="ورود به فرم و ثبت اولین ردیف بودجه"
        />
      </article>

      {exportModalOpen && (
        <ProposalExportSelectorModal
          sheet={sheet}
          onClose={() => setExportModalOpen(false)}
          onExportExcel={async () => {
            await exportOrgBudgetProposalExcel(
              sheet,
              `بودجه-پیشنهادی-${sheet.fiscalYear || 'جدید'}`
            );
          }}
        />
      )}
    </>
  );
};
