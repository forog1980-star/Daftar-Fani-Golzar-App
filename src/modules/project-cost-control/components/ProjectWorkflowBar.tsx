import React from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Receipt,
} from 'lucide-react';
import { PaymentRecord, ProgressStatement } from '../../../types';
import { toPersianDigits } from '../../../utils/format';
import { ProjectCostControlLedger } from '../types';
import { DossierRegisterId } from './DossierOverviewAndRelations';

interface ProjectWorkflowBarProps {
  ledger: ProjectCostControlLedger;
  projectStatements: ProgressStatement[];
  projectPayments?: PaymentRecord[];
  activeRegister: DossierRegisterId;
  onNavigateRegister: (register: DossierRegisterId) => void;
  compact?: boolean;
}

interface WorkflowStepDef {
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  label: string;
  count: number;
  countLabel: string;
  target: DossierRegisterId;
  icon: React.ReactNode;
}

/**
 * Interactive non-blocking visual workflow (A -> G) for a project dossier.
 * Clicking any step opens the real corresponding register directly.
 * Shows 'ثبت‌نشده' whenever a step has zero records — never auto-completes.
 */
export const ProjectWorkflowBar: React.FC<ProjectWorkflowBarProps> = ({
  ledger,
  projectStatements,
  activeRegister,
  onNavigateRegister,
  compact = false,
}) => {
  const workOrdersCount = ledger.workOrders.length;
  const executionReportsCount = (ledger.executionReports ?? []).length;
  const dossiers = ledger.reviewDossiers ?? [];
  const expenseDocsCount = dossiers.reduce(
    (sum, d) =>
      sum +
      (d.documents ?? []).filter((doc) => doc.kind === 'فاکتور' || doc.kind === 'سند هزینه').length,
    0
  );
  const canonicalStatements = (ledger.projectStatements ?? []).filter((s) => s.status !== 'لغوشده');
  const statementsCount =
    canonicalStatements.length > 0 ? canonicalStatements.length : projectStatements.length;
  const reviewCount = dossiers.length;
  const supervisorApprovedOrIssuedCount = canonicalStatements.filter(
    (s) => s.status === 'تأیید نهایی ناظر' || s.status === 'صادرشده' || s.status === 'ارسال‌شده'
  ).length;
  const finalizedLedgerCount = dossiers.filter(
    (d) => (d.status === 'نهایی‌شده' || d.status === 'بسته‌شده') && Boolean(d.ledgerTransfer)
  ).length;

  const steps: WorkflowStepDef[] = [
    {
      code: 'A',
      label: 'ثبت دستورکار',
      count: workOrdersCount,
      countLabel: workOrdersCount > 0 ? `${toPersianDigits(workOrdersCount)} مورد` : 'ثبت‌نشده',
      target: 'work-orders',
      icon: <ClipboardList className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      code: 'B',
      label: 'گزارش انجام کار',
      count: executionReportsCount,
      countLabel: executionReportsCount > 0 ? `${toPersianDigits(executionReportsCount)} گزارش` : 'ثبت‌نشده',
      target: 'work-orders',
      icon: <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      code: 'C',
      label: 'فاکتور و سند هزینه',
      count: expenseDocsCount,
      countLabel: expenseDocsCount > 0 ? `${toPersianDigits(expenseDocsCount)} سند` : 'ثبت‌نشده',
      target: 'review-ledger',
      icon: <Receipt className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      code: 'D',
      label: 'صورت‌وضعیت',
      count: statementsCount,
      countLabel: statementsCount > 0 ? `${toPersianDigits(statementsCount)} فقره` : 'ثبت‌نشده',
      target: 'minutes',
      icon: <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      code: 'E',
      label: 'رسیدگی و کنترل فنی',
      count: reviewCount,
      countLabel: reviewCount > 0 ? `${toPersianDigits(reviewCount)} پرونده` : 'ثبت‌نشده',
      target: 'review-ledger',
      icon: <FileText className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      code: 'F',
      label: 'تأیید ناظر و صدور ص‌وض',
      count: supervisorApprovedOrIssuedCount,
      countLabel:
        supervisorApprovedOrIssuedCount > 0
          ? `${toPersianDigits(supervisorApprovedOrIssuedCount)} فقره`
          : 'ثبت‌نشده',
      target: 'minutes',
      icon: <FileCheck2 className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      code: 'G',
      label: 'دفتر کل پروژه',
      count: finalizedLedgerCount,
      countLabel: finalizedLedgerCount > 0 ? `${toPersianDigits(finalizedLedgerCount)} انتقال` : 'ثبت‌نشده',
      target: 'review-ledger',
      icon: <BookOpenCheck className="h-3.5 w-3.5 shrink-0" />,
    },
  ];

  return (
    <div
      className={`rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FAF8F3] ${compact ? 'p-2.5' : 'p-3'}`}
      dir="rtl"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-bold text-[#1D3250]">مسیر یکپارچه عملیات دفتر فنی (غیرمسدودکننده)</span>
        <span className="text-[#64707D]">
          روی هر مرحله بزنید تا مستقیماً به همان بخش منتقل شوید
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
        {steps.map((step) => {
          const hasData = step.count > 0;
          const isCurrent = activeRegister === step.target;
          return (
            <button
              key={step.code}
              type="button"
              onClick={() => onNavigateRegister(step.target)}
              className={`flex flex-col items-start gap-1 rounded-lg border px-2.5 py-2 text-right transition-colors cursor-pointer ${
                hasData
                  ? isCurrent
                    ? 'border-[#1E4D38] bg-[#EEF6F1] text-[#1E4D38]'
                    : 'border-[#B6D1C2] bg-white text-[#1D3250] hover:bg-[#EEF6F1]'
                  : isCurrent
                    ? 'border-[#243B5A] bg-[#EEF3F9] text-[#1D3250]'
                    : 'border-[#E2DDD2] bg-white text-[#5B6573] hover:bg-[#F2EEE6]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-[#243B5A] text-[10px] font-bold text-white">
                  {step.code}
                </span>
                {hasData ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#2D6A4F]" />
                ) : (
                  step.icon
                )}
              </div>
              <span className="text-[11px] font-semibold leading-4 text-[#1D3250]">
                {step.label}
              </span>
              <span
                className={`text-[10px] tabular-nums ${
                  hasData ? 'font-semibold text-[#1E4D38]' : 'text-[#788290]'
                }`}
              >
                {step.countLabel}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
