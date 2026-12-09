import React, { useState } from 'react';
import { FolderOpen, ListChecks, Plus, Printer } from 'lucide-react';
import { formatJalaliDate, toPersianDigits } from '../../utils/format';
import { OrgBudgetProposalSheet } from '../../utils/orgBudgetForms';
import { BudgetProposalStatusVisualizer } from './BudgetProposalStatusVisualizer';
import { ProposalExportSelectorModal } from './ProposalExportSelectorModal';
import {
  UnifiedExportMenuItem,
  UnifiedReportExportMenu,
} from '../common/UnifiedReportExportMenu';

interface OrgBudgetProposalSummaryCardProps {
  sheet: OrgBudgetProposalSheet;
  onEdit: () => void;
  onAddRow?: () => void;
  onBulkManage?: () => void;
}

export const OrgBudgetProposalSummaryCard: React.FC<OrgBudgetProposalSummaryCardProps> = ({
  sheet,
  onEdit,
  onAddRow,
  onBulkManage,
}) => {
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const manageItems: UnifiedExportMenuItem[] = [
    ...(onAddRow
      ? [
          {
            id: 'add-row',
            label: 'افزودن کد بودجه جدید',
            description: 'ثبت مستقیم یک ردیف جدید در این فرم',
            icon: <Plus className="h-3.5 w-3.5" />,
            tone: 'success' as const,
            onClick: onAddRow,
          },
        ]
      : []),
    ...(onBulkManage
      ? [
          {
            id: 'bulk-manage',
            label: 'ویرایش کلی ردیف‌ها',
            description: 'ویرایش گروهی، حذف یا مرتب‌سازی ردیف‌ها',
            icon: <ListChecks className="h-3.5 w-3.5" />,
            tone: 'primary' as const,
            onClick: onBulkManage,
          },
        ]
      : []),
    {
      id: 'selective-export',
      label: 'چاپ و خروجی تفکیکی',
      description: 'انتخاب بخش‌ها، پیش‌نمایش چاپ و PDF/Excel',
      icon: <Printer className="h-3.5 w-3.5" />,
      onClick: () => setExportModalOpen(true),
    },
  ];

  return (
    <>
      <article className="w-full rounded-2xl border border-[#DFD6C2] bg-[#FFFFFF]">
        {/* Full-Width Card Header (Calm Hierarchy) */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-[#EAE4D6] bg-[#FAF8F3] px-4 py-3.5 sm:px-5">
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
            <UnifiedReportExportMenu
              label="عملیات و خروجی"
              items={manageItems}
              variant="secondary"
              size="sm"
              align="left"
              menuTitle="مدیریت و خروجی فرم پیشنهاد"
            />

            <button
              type="button"
              onClick={onEdit}
              title="باز کردن فهرست تک‌تک کد پروژه‌ها برای مشاهده، افزودن و ویرایش ردیف‌ها"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#1D3250] cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span>ورود به فهرست کد پروژه‌ها</span>
            </button>
          </div>
        </header>

        <BudgetProposalStatusVisualizer
          sheet={sheet}
          embedded
          onAddFirstRow={onAddRow ?? onEdit}
          addFirstRowLabel="افزودن اولین کد بودجه پیشنهادی"
        />
      </article>

      {exportModalOpen && (
        <ProposalExportSelectorModal
          sheet={sheet}
          onClose={() => setExportModalOpen(false)}
        />
      )}
    </>
  );
};
