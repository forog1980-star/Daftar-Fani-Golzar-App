import React, { useMemo } from 'react';
import { ClipboardCheck, ExternalLink, FilePlus2, Lock } from 'lucide-react';
import { toPersianDigits } from '../../../utils/format';
import { formatRialFaSigned } from '../calculations';
import {
  CostControlWorkOrder,
  ProjectCostControlLedger,
  ReviewDossierStatus,
} from '../types';

interface WorkOrderReviewQuickPanelProps {
  workOrder: CostControlWorkOrder;
  ledger: ProjectCostControlLedger;
  onCreateNewForWorkOrder: (workOrderId: string) => void;
  onOpenDossier: (dossierId: string) => void;
}

function badgeClass(status: ReviewDossierStatus): string {
  switch (status) {
    case 'نهایی‌شده':
      return 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]';
    case 'بسته‌شده':
      return 'border-[#C5D0DA] bg-[#EDF2F7] text-[#1D3250]';
    case 'آماده نهایی‌سازی':
      return 'border-[#B6C8DF] bg-[#EEF3F9] text-[#1D3250]';
    case 'برگشت برای اصلاح':
    case 'متوقف':
      return 'border-[#DFB8B8] bg-[#FBF1F1] text-[#9E3B3B]';
    case 'در انتظار دریافت مدرک':
    case 'در انتظار بررسی فنی':
    case 'در انتظار تکمیل اطلاعات مالی':
      return 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]';
    default:
      return 'border-[#E2DDD2] bg-[#FAF8F3] text-[#5B6573]';
  }
}

/**
 * Embedded inside Work Order Detail view.
 * STRICTLY reads from the exact same `ledger.reviewDossiers` single source of truth
 * and routes directly into the shared WorkOrderReviewDossierRegister workspace.
 */
export const WorkOrderReviewQuickPanel: React.FC<WorkOrderReviewQuickPanelProps> = ({
  workOrder,
  ledger,
  onCreateNewForWorkOrder,
  onOpenDossier,
}) => {
  const relatedDossiers = useMemo(
    () =>
      (ledger.reviewDossiers ?? [])
        .filter((d) => d.workOrderId === workOrder.id)
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')),
    [ledger.reviewDossiers, workOrder.id]
  );

  return (
    <div className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-[#1D3250]">
          <ClipboardCheck className="h-4 w-4 text-[#243B5A]" />
          <span>
            رسیدگی به کارکرد و هزینه ({toPersianDigits(relatedDossiers.length)} پرونده)
          </span>
        </div>
        <button
          type="button"
          onClick={() => onCreateNewForWorkOrder(workOrder.id)}
          className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          تشکیل پرونده رسیدگی جدید
        </button>
      </div>

      {relatedDossiers.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#CAD6E6] bg-white px-3 py-4 text-center text-[#64707D]">
          هنوز پرونده رسیدگی برای این دستورکار تشکیل نشده است. برای ثبت تدریجی گزارش کار، فاکتورها، کنترل فنی و انتقال به دفتر کل، پرونده جدید تشکیل دهید.
        </div>
      ) : (
        <div className="space-y-2">
          {relatedDossiers.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#DCD6C8] bg-white px-3 py-2.5"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#1D3250] tabular-nums">{toPersianDigits(d.caseNumber)}</span>
                    <span className="text-[11px] text-[#526071]">{toPersianDigits(d.periodLabel)}</span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10.5px] font-semibold ${badgeClass(
                        d.status
                      )}`}
                    >
                      {d.status}
                    </span>
                    {d.ledgerTransfer && (
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#1E4D38]">
                        <Lock className="h-3 w-3" />
                        در دفتر کل
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-[#64707D] tabular-nums">
                    <span>اسناد: {toPersianDigits(d.documents.length)}</span>
                    <span>اسناد هزینه: {formatRialFaSigned(d.financial.expenseDocsAmount)}</span>
                    <span>
                      تأییدشده: {formatRialFaSigned(d.financial.approvedStatementAmount)}
                    </span>
                    <span>پرداخت قطعی: {formatRialFaSigned(d.financial.confirmedPaidAmount)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenDossier(d.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {d.status === 'نهایی‌شده' || d.status === 'بسته‌شده'
                    ? 'مشاهده پرونده'
                    : 'ادامه رسیدگی'}
                </button>
              </div>
          ))}
        </div>
      )}
    </div>
  );
};
