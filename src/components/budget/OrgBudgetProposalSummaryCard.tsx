import React from 'react';
import { Edit2 } from 'lucide-react';
import { formatJalaliDate, toPersianDigits } from '../../utils/format';
import { OrgBudgetProposalSheet } from '../../utils/orgBudgetForms';
import { BudgetProposalStatusVisualizer } from './BudgetProposalStatusVisualizer';

interface OrgBudgetProposalSummaryCardProps {
  sheet: OrgBudgetProposalSheet;
  onEdit: () => void;
}

export const OrgBudgetProposalSummaryCard: React.FC<OrgBudgetProposalSummaryCardProps> = ({
  sheet,
  onEdit,
}) => {
  return (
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

        <button
          type="button"
          onClick={onEdit}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
        >
          <Edit2 className="h-3.5 w-3.5 shrink-0" />
          <span>مشاهده و ویرایش ردیف‌ها</span>
        </button>
      </header>

      <BudgetProposalStatusVisualizer
        sheet={sheet}
        embedded
        onAddFirstRow={onEdit}
        addFirstRowLabel="ورود به فرم و ثبت اولین ردیف بودجه"
      />
    </article>
  );
};
