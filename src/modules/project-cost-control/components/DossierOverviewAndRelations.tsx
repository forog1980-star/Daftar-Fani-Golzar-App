import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ClipboardList,
  Edit2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Info,
  Layers,
  Link2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  ActionItem,
  DocumentItem,
  FinancialEvent,
  LetterheadConfig,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../../../types';
import { calculateProjectFinancialLedger } from '../../../utils/financialLedger';
import {
  formatJalaliDate,
  generateId,
  todayIsoDate,
  toPersianDigits,
} from '../../../utils/format';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import { runWithConfirmBypass } from '../../../utils/globalConfirm';
import {
  computeManagementInsights,
  computeProjectCostControlSummary,
  computeProjectExecutionSummary,
  computeProjectReviewLedgerRows,
  computeWorkOrderApprovedProgress,
  formatNumberFaSigned,
  formatPercentFa,
  formatRialFaSigned,
  getEffectiveWorkOrderStatus,
} from '../calculations';
import {
  exportCostControlReport,
  ProjectControlExportContext,
  REPORT_SCOPE_META,
} from '../exports';
import {
  CostControlExportFormat,
  CostControlExportScope,
  IntegratedFinancialBreakdown,
  PROJECT_RELATION_TYPES,
  ProjectCostControlLedger,
  ProjectRelation,
  ProjectRelationType,
} from '../types';
import {
  computeIntegratedProjectWorkflowSummary,
  computeTopicActualConsumptionSummary,
  reconcileProjectDashboardAndLedger,
  SUPERVISOR_PENDING_WARNING,
} from '../integratedWorkflow';
import { CostControlDonutChart } from './CostControlDonutChart';

export type DossierRegisterId =
  | 'dashboard'
  | 'stages'
  | 'topics'
  | 'work-orders'
  | 'expenses'
  | 'review-ledger'
  | 'contracts'
  | 'minutes'
  | 'correspondence'
  | 'actions'
  | 'relations';

function computeFinancialBreakdown(params: {
  project: Project;
  budget: ProjectBudget | undefined;
  projectStatements: ProgressStatement[];
  projectPayments: PaymentRecord[];
  projectEvents: FinancialEvent[];
  estimatedTopicsCredit: number;
  workOrderActualCost: number;
  executionRecordedTotal: number;
  executionApprovedTotal: number;
}): IntegratedFinancialBreakdown {
  const fin = calculateProjectFinancialLedger(
    params.project,
    params.budget,
    params.projectStatements,
    params.projectPayments,
    params.projectEvents
  );
  const committedOrContract =
    fin.committedAmount > 0 ? fin.committedAmount : fin.contractSummary.modifiedContractAmount;
  return {
    approvedCredit: fin.approvedCredit,
    allocatedCredit: fin.allocatedCredit,
    estimatedTopicsCredit: params.estimatedTopicsCredit,
    committedAmount: fin.committedAmount,
    workOrderActualCost: params.workOrderActualCost,
    workOrderInitialTotal: params.workOrderActualCost,
    executionRecordedTotal: params.executionRecordedTotal,
    executionApprovedTotal: params.executionApprovedTotal,
    submittedStatementsAmount: fin.submittedGrossTotal,
    approvedStatementsAmount: fin.approvedPayableTotal,
    confirmedPaidAmount: fin.confirmedPaidTotal,
    remainingCommitmentAmount: committedOrContract - fin.approvedPayableTotal,
    usableRemainingCredit: fin.usableRemainingCredit,
    notifiedCredit: fin.notifiedCredit,
    fundedCredit: fin.fundedCredit,
  };
}

/* ============================================================================
 * 1. UNIFIED EXECUTIVE DASHBOARD
 * ============================================================================ */

interface ProjectOverviewDashboardProps {
  project: Project;
  ledger: ProjectCostControlLedger;
  budget?: ProjectBudget;
  projectStatements: ProgressStatement[];
  projectPayments: PaymentRecord[];
  projectEvents: FinancialEvent[];
  projectActions: ActionItem[];
  projectDocs: DocumentItem[];
  relations: ProjectRelation[];
  onJumpRegister: (registerId: DossierRegisterId) => void;
  onJumpExports: () => void;
}

export const ProjectOverviewDashboard: React.FC<ProjectOverviewDashboardProps> = ({
  project,
  ledger,
  budget,
  projectStatements,
  projectPayments,
  projectEvents,
  projectActions,
  projectDocs,
  relations,
  onJumpRegister,
  onJumpExports,
}) => {
  const summary = useMemo(
    () => computeProjectCostControlSummary(project.id, ledger.items, ledger.workOrders),
    [project.id, ledger.items, ledger.workOrders]
  );

  const execSummary = useMemo(
    () =>
      computeProjectExecutionSummary(
        project.id,
        ledger.items,
        ledger.workOrders,
        ledger.executionReports ?? []
      ),
    [project.id, ledger.items, ledger.workOrders, ledger.executionReports]
  );

  const topicActual = useMemo(
    () => computeTopicActualConsumptionSummary(project.id, ledger),
    [project.id, ledger]
  );

  const reviewLedgerSummary = useMemo(
    () =>
      computeProjectReviewLedgerRows(
        project.id,
        ledger.reviewDossiers ?? [],
        { preset: 'all' },
        { items: ledger.items, workOrders: ledger.workOrders }
      ),
    [project.id, ledger.reviewDossiers, ledger.items, ledger.workOrders]
  );

  const integratedWorkflow = useMemo(
    () =>
      computeIntegratedProjectWorkflowSummary({
        project,
        budget,
        ledger,
        projectStatements,
        projectPayments,
        projectEvents,
      }),
    [project, budget, ledger, projectStatements, projectPayments, projectEvents]
  );

  const dashboardLedgerRecon = useMemo(
    () =>
      reconcileProjectDashboardAndLedger({
        project,
        budget,
        ledger,
        workflowSummary: integratedWorkflow,
        reviewLedgerSummary,
      }),
    [project, budget, ledger, integratedWorkflow, reviewLedgerSummary]
  );

  const uniqueWoCost = summary.totalUniqueWorkOrdersCost ?? summary.totalConsumedCost;

  const financial = useMemo(
    () =>
      computeFinancialBreakdown({
        project,
        budget,
        projectStatements,
        projectPayments,
        projectEvents,
        estimatedTopicsCredit: summary.totalInitialCost,
        workOrderActualCost: uniqueWoCost,
        executionRecordedTotal: execSummary.totalRecordedAmount,
        executionApprovedTotal: execSummary.totalApprovedAmount,
      }),
    [
      project,
      budget,
      projectStatements,
      projectPayments,
      projectEvents,
      summary.totalInitialCost,
      uniqueWoCost,
      execSummary.totalRecordedAmount,
      execSummary.totalApprovedAmount,
    ]
  );

  const avgStageProgress = useMemo(() => {
    if (project.stages.length === 0) return 0;
    return Math.round(
      project.stages.reduce((acc, s) => acc + (s.progressPercent ?? 0), 0) / project.stages.length
    );
  }, [project.stages]);

  const avgTopicProgress = useMemo(() => {
    if (summary.activeMetrics.length === 0) return 0;
    return Math.round(
      summary.activeMetrics.reduce((acc, m) => acc + m.executionProgress, 0) /
        summary.activeMetrics.length
    );
  }, [summary.activeMetrics]);

  const workOrderProgressStats = useMemo(() => {
    const seenIds = new Set<string>();
    const activeWos = (summary.allComputedWorkOrders ?? []).filter((wo) => {
      if (!wo || !wo.id || seenIds.has(wo.id)) return false;
      seenIds.add(wo.id);
      return getEffectiveWorkOrderStatus(wo) !== 'لغوشده';
    });
    const reports = ledger.executionReports ?? [];
    let sumPercent = 0;
    let calculableCount = 0;
    let nonCalculableCount = 0;
    let overageCount = 0;
    for (const wo of activeWos) {
      const prog = computeWorkOrderApprovedProgress(wo, reports);
      if (prog.isCalculable && prog.percentCapped !== null) {
        sumPercent += prog.percentCapped;
        calculableCount++;
        if (prog.overageQuantity > 0) overageCount++;
      } else {
        nonCalculableCount++;
      }
    }
    return {
      average: calculableCount > 0 ? sumPercent / calculableCount : null,
      calculableCount,
      nonCalculableCount,
      overageCount,
    };
  }, [summary.allComputedWorkOrders, ledger.executionReports]);

  const delayedStagesCount = useMemo(
    () => project.stages.filter((s) => (s.delayDays ?? 0) > 0).length,
    [project.stages]
  );
  const completedStagesCount = useMemo(
    () => project.stages.filter((s) => s.status === 'انجام‌شده').length,
    [project.stages]
  );
  const openActionsCount = useMemo(
    () =>
      projectActions.filter((a) => a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده').length,
    [projectActions]
  );
  const overdueActionsCount = useMemo(
    () =>
      projectActions.filter(
        (a) =>
          a.status === 'عقب‌افتاده' ||
          (a.status !== 'تکمیل‌شده' &&
            a.status !== 'لغوشده' &&
            a.dueDate &&
            a.dueDate < todayIsoDate())
      ).length,
    [projectActions]
  );
  const pendingDocsCount = useMemo(
    () => projectDocs.filter((d) => d.status === 'نیازمند پیگیری').length,
    [projectDocs]
  );

  const insights = useMemo(
    () =>
      computeManagementInsights({
        summary,
        financial,
        delayedStagesCount,
        stagesAverageProgress: avgStageProgress,
        overdueActionsCount,
        pendingDocsCount,
      }),
    [summary, financial, delayedStagesCount, avgStageProgress, overdueActionsCount, pendingDocsCount]
  );

  const mapInsightTarget = (targetTab?: string): DossierRegisterId => {
    switch (targetTab) {
      case 'stages':
        return 'stages';
      case 'topics':
        return 'topics';
      case 'cost-control':
        return 'work-orders';
      case 'actions':
        return 'actions';
      case 'correspondence':
        return 'correspondence';
      default:
        return 'dashboard';
    }
  };

  const hasMissingExpenseDocs =
    integratedWorkflow.totalCumulativeApprovedCostRial > 0 &&
    integratedWorkflow.totalExpenseDocsAmountRial === 0;
  const effectiveConsumedRial = integratedWorkflow.effectiveConsumedCreditRial ?? 0;
  const hasAmbiguousOverlap = Boolean(integratedWorkflow.hasAmbiguousOverlap);
  const ambiguousExpenseDocsRial = integratedWorkflow.ambiguousExpenseDocsRial ?? 0;

  const financialCards = [
    { label: 'اعتبار مصوب', source: 'بودجه مصوب پروژه', value: financial.approvedCredit },
    { label: 'کارکرد ثبت‌شده', source: 'جمع مراحل دستورکارها', value: financial.executionRecordedTotal ?? 0 },
    {
      label: 'جمع هزینه‌های واقعی اسناد',
      source: hasMissingExpenseDocs ? 'سند مالی ثبت نشده' : 'اسناد هزینه فعال',
      value: integratedWorkflow.totalExpenseDocsAmountRial,
      hint: hasMissingExpenseDocs ? 'کارکرد تأییدشده بدون سند مالی مستقل' : undefined,
    },
    { label: 'صورت‌وضعیت ارائه‌شده', source: 'دفتر صورت‌وضعیت‌ها', value: financial.submittedStatementsAmount },
    {
      label: 'مانده نهایی پروژه / اعتبار باقی‌مانده',
      source: hasAmbiguousOverlap
        ? 'نامشخص؛ نیازمند بررسی هم‌پوشانی'
        : 'مصوب − مصرف مؤثر',
      value: integratedWorkflow.remainingProjectBudgetRial,
      highlight: true,
    },
  ];

  const woStats = summary.workOrdersByStatus ?? {
    draft: 0,
    open: 0,
    inProgress: 0,
    temp: 0,
    closed: 0,
    canceled: 0,
  };

  return (
    <div className="space-y-4">
      {/* Quick Jump Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3.5 shadow-xs">
        <div className="text-xs font-bold text-[#1F2933]">
          داشبورد وضعیت کلی پروژه
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onJumpRegister('work-orders')}
            className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
          >
            <ClipboardList className="h-3.5 w-3.5" />
            دفتر دستورکارها
          </button>
          <button
            type="button"
            onClick={() => onJumpRegister('review-ledger')}
            className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#EEF3F9] px-3 py-1.5 text-xs font-semibold text-[#1D3250] hover:bg-[#E0E9F4] cursor-pointer"
          >
            رسیدگی و دفتر کل کارکرد ({toPersianDigits((ledger.reviewDossiers ?? []).length)})
          </button>
          <button
            type="button"
            onClick={() => onJumpRegister('topics')}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FBF9F5] px-3 py-1.5 text-xs font-semibold text-[#243B5A] hover:bg-[#F2EEE6] cursor-pointer"
          >
            موضوعات و فعالیت‌ها
          </button>
          <button
            type="button"
            onClick={() => onJumpRegister('stages')}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FBF9F5] px-3 py-1.5 text-xs font-semibold text-[#243B5A] hover:bg-[#F2EEE6] cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5" />
            مراحل ({toPersianDigits(project.stages.length)})
          </button>
          <button
            type="button"
            onClick={onJumpExports}
            className="inline-flex items-center gap-1 rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-3 py-1.5 text-xs font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] cursor-pointer"
          >
            <FileDown className="h-3.5 w-3.5" />
            مرکز گزارش‌ها
          </button>
        </div>
      </div>

      {/* Unified Project -> Work Order -> Execution -> Budget -> Supervisor Summary */}
      <div className="rounded-xl border border-[#CAD6E6] bg-[#FFFFFF] p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-xs font-bold text-[#1D3250]">
              خلاصه یکپارچه بودجه، تعهد دستورکارها، اجرای واقعی و تأیید ناظر
            </h3>
            <p className="text-[11px] text-[#64707D]">
              تعهد اولیه دستورکارها از هزینه واقعی مراحل تأییدشده تفکیک شده است؛ ثبت فنی مراحل بلافاصله از مانده دستورکار و بودجه پروژه کسر می‌شود.
            </p>
          </div>
          <span
            className={`rounded-md border px-2.5 py-1 text-[11px] font-bold ${
              integratedWorkflow.canIssueFinalStatement
                ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
                : 'border-[#E6D3A7] bg-[#FDF8EC] text-[#7A520D]'
            }`}
          >
            {integratedWorkflow.supervisorApprovalStatus}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs tabular-nums">
          <div className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-2.5">
            <div className="text-[10.5px] text-[#64707D]">بودجه اولیه پروژه</div>
            <div className="mt-1 font-bold text-[#1F2933]">
              {formatRialFaSigned(integratedWorkflow.initialBudgetRial)}
            </div>
          </div>
          <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-2.5">
            <div className="text-[10.5px] text-[#1E4D38]">هزینه تجمعی مراحل دستورکار</div>
            <div className="mt-1 font-bold text-[#1E4D38]">
              {formatRialFaSigned(integratedWorkflow.totalCumulativeApprovedCostRial)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#1E4D38]/80">
              {integratedWorkflow.quantityByUnit.length > 0
                ? integratedWorkflow.quantityByUnit
                    .map(
                      (u) =>
                        `تأییدشده: ${formatNumberFaSigned(u.approvedQuantity, 2)} · مانده دستورکار: ${formatNumberFaSigned(u.remainingQuantity, 2)} ${u.unit}`
                    )
                    .join(' | ')
                : 'بدون مقدار'}
            </div>
          </div>
          <div className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-2.5">
            <div className="text-[10.5px] text-[#64707D]">هزینه واقعی اسناد (مؤثر بر بودجه)</div>
            <div className="mt-1 font-bold text-[#7A520D]">
              {formatRialFaSigned(integratedWorkflow.totalExpenseDocsAmountRial)}
            </div>
            {hasMissingExpenseDocs && (
              <div className="mt-0.5 text-[10px] font-semibold text-[#7A520D]">
                سند مالی ثبت نشده
              </div>
            )}
          </div>
          <div
            className={`rounded-lg border p-2.5 ${
              hasAmbiguousOverlap
                ? 'border-[#E6D3A7] bg-[#FDF8EC]'
                : integratedWorkflow.remainingProjectBudgetRial < 0
                  ? 'border-[#E4B8B8] bg-[#FDF1F1]'
                  : 'border-[#CAD6E6] bg-[#F4F7FB]'
            }`}
          >
            <div className="text-[10.5px] text-[#526071]">مانده بودجه پروژه</div>
            <div
              className={`mt-1 font-bold ${
                hasAmbiguousOverlap
                  ? 'text-[#7A520D]'
                  : integratedWorkflow.remainingProjectBudgetRial < 0
                    ? 'text-[#9E3B3B]'
                    : 'text-[#1D3250]'
              }`}
            >
              {hasAmbiguousOverlap
                ? 'نامشخص؛ نیازمند بررسی'
                : formatRialFaSigned(integratedWorkflow.remainingProjectBudgetRial)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#788290]">
              {hasAmbiguousOverlap
                ? `مبنای قطعی: ${formatRialFaSigned(effectiveConsumedRial)} | مبلغ مبهم: ${formatRialFaSigned(ambiguousExpenseDocsRial)}`
                : `مصوب − مصرف مؤثر (${formatRialFaSigned(effectiveConsumedRial)})`}
            </div>
          </div>
        </div>

        {!integratedWorkflow.canIssueFinalStatement && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] px-3 py-2 text-[11px] text-[#7A520D]">
            <span className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {SUPERVISOR_PENDING_WARNING}
            </span>
            <button
              type="button"
              onClick={onJumpExports}
              className="font-semibold text-[#1D3250] underline hover:text-[#243B5A] cursor-pointer"
            >
              مشاهده صورت‌وضعیت و ثبت تأیید ناظر
            </button>
          </div>
        )}
      </div>

      {/* Finalized Review Ledger Summary Strip (read-only, zero double-counting) */}
      {(ledger.reviewDossiers ?? []).length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] px-3.5 py-2.5 text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#1D3250]">
              <span className="font-bold">
                دفتر کل کارکرد و هزینه ({toPersianDigits(reviewLedgerSummary.totalRows)} پرونده نهایی‌شده از {toPersianDigits((ledger.reviewDossiers ?? []).length)}):
              </span>
              <span>
                اسناد هزینه معتبر:{' '}
                <strong>{formatRialFaSigned(reviewLedgerSummary.totalExpenseDocsAmount)}</strong>
                {reviewLedgerSummary.totalAcceptedWorkAmount > 0 &&
                  reviewLedgerSummary.totalExpenseDocsAmount === 0 && (
                    <span className="mr-1 rounded border border-[#E6D3A7] bg-[#FDF8EC] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#7A520D]">
                      سند مالی ثبت نشده
                    </span>
                  )}
              </span>
              <span>کارکرد بررسی‌شده: <strong>{formatRialFaSigned(reviewLedgerSummary.totalReviewedWorkAmount)}</strong></span>
              <span className="text-[#1E4D38]">کارکرد قابل‌قبول: <strong>{formatRialFaSigned(reviewLedgerSummary.totalAcceptedWorkAmount)}</strong></span>
              <span>صورت‌وضعیت ارائه‌شده: <strong>{formatRialFaSigned(reviewLedgerSummary.totalSubmittedStatementAmount)}</strong></span>
              <span className="text-[#1E4D38]">صورت‌وضعیت تأییدشده: <strong>{formatRialFaSigned(reviewLedgerSummary.totalApprovedStatementAmount)}</strong></span>
            </div>
            <button
              type="button"
              onClick={() => onJumpRegister('review-ledger')}
              className="font-semibold text-[#243B5A] underline hover:text-[#1D3250] cursor-pointer"
            >
              مشاهده دفتر کل
            </button>
          </div>
          {dashboardLedgerRecon.isFullyReconciled ? (
            <div className="text-[10.5px] font-medium text-[#1E4D38]">
              هم‌تراز با مراحل تأییدشده و دفتر اسناد هزینه مؤثر پروژه (بدون اختلاف مقداری یا ریالی).
            </div>
          ) : (
            <div className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] px-2.5 py-2 text-[10.5px] text-[#7A520D] space-y-1">
              <div className="font-semibold">
                مغایرت تطبیق بین دفتر کل (پرونده‌های نهایی‌شده) و مراحل تأییدشده / اسناد هزینه مؤثر:
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {dashboardLedgerRecon.hasAcceptedWorkDiff && (
                  <span>
                    کارکرد قابل‌قبول: دفتر کل{' '}
                    <strong>{formatRialFaSigned(dashboardLedgerRecon.ledgerAcceptedWorkRial)}</strong>{' '}
                    vs مراحل تأییدشده{' '}
                    <strong>{formatRialFaSigned(dashboardLedgerRecon.workflowApprovedWorkRial)}</strong>{' '}
                    (اختلاف: <strong>{formatRialFaSigned(dashboardLedgerRecon.acceptedWorkDiffRial)}</strong>)
                  </span>
                )}
                {dashboardLedgerRecon.hasExpenseDocsDiff && (
                  <span>
                    اسناد هزینه: دفتر کل{' '}
                    <strong>{formatRialFaSigned(dashboardLedgerRecon.ledgerExpenseDocsRial)}</strong>{' '}
                    vs دفتر مؤثر اسناد{' '}
                    <strong>{formatRialFaSigned(dashboardLedgerRecon.canonicalExpenseDocsRial)}</strong>{' '}
                    (اختلاف: <strong>{formatRialFaSigned(dashboardLedgerRecon.expenseDocsDiffRial)}</strong>)
                  </span>
                )}
                {dashboardLedgerRecon.quantityDiffsByUnit.map((qd) => (
                  <span key={qd.unit}>
                    مقدار ({qd.unit}): دفتر کل{' '}
                    <strong>{formatNumberFaSigned(qd.ledgerAcceptedQuantity, 2)}</strong> vs مراحل تأییدشده{' '}
                    <strong>{formatNumberFaSigned(qd.workflowApprovedQuantity, 2)}</strong>{' '}
                    (اختلاف: <strong>{formatNumberFaSigned(qd.diffQuantity, 2)} {qd.unit}</strong>)
                  </span>
                ))}
              </div>
            </div>
          )}
          {reviewLedgerSummary.totalAcceptedWorkAmount > 0 &&
            reviewLedgerSummary.totalExpenseDocsAmount === 0 && (
              <div className="text-[10.5px] text-[#7A520D]">
                کارکرد قابل‌قبول در مانده اعتبار پروژه اعمال شده است؛ اما هنوز سند هزینه/فاکتور مستقلی برای آن ثبت نشده است (هیچ سند هزینه‌ای به‌صورت صوری ساخته نشده است).
              </div>
            )}
          {(ledger.executionReports ?? []).length === 0 &&
            (ledger.reviewDossiers ?? []).some(
              (d) => (d.technical.acceptedQuantity || 0) > 0 || (d.technical.reviewedQuantity || 0) > 0
            ) && (
              <div className="text-[10.5px] text-[#7A520D]">
                توجه: هنوز گزارش اجرای واقعی در دفتر گزارش‌های دستورکار ثبت نشده است؛ به همین دلیل شاخص‌های کارکرد و پیشرفت تأییدشده بالا صفر مانده‌اند.
              </div>
            )}
        </div>
      )}

      {/* Top Executive KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <button
          type="button"
          onClick={() => onJumpRegister('stages')}
          className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3.5 text-right transition hover:border-[#243B5A]"
        >
          <div className="text-[11px] text-[#64707D]">مراحل اجرایی</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[#1F2933]">
            {toPersianDigits(completedStagesCount)} / {toPersianDigits(project.stages.length)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#64707D]">
            {delayedStagesCount > 0 ? (
              <span className="text-[#9E3B3B]">{toPersianDigits(delayedStagesCount)} دارای تأخیر</span>
            ) : (
              'بدون تأخیر'
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onJumpRegister('topics')}
          className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3.5 text-right transition hover:border-[#243B5A]"
        >
          <div className="text-[11px] text-[#64707D]">موضوعات فعال</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[#1D3250]">
            {toPersianDigits(summary.activeItemsCount)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#2D6A4F]">
            {toPersianDigits(summary.completedItemsCount)} تکمیل‌شده
          </div>
        </button>

        <button
          type="button"
          onClick={() => onJumpRegister('work-orders')}
          className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3.5 text-right transition hover:border-[#243B5A]"
        >
          <div className="text-[11px] text-[#64707D]">کل دستورکارها</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[#1F2933]">
            {toPersianDigits(summary.totalWorkOrdersCount)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#64707D]">
            {toPersianDigits(summary.standaloneWorkOrdersCount ?? 0)} مستقل · {toPersianDigits(woStats.open + woStats.inProgress)} فعال
          </div>
        </button>

        <button
          type="button"
          onClick={() => onJumpRegister('actions')}
          className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3.5 text-right transition hover:border-[#243B5A]"
        >
          <div className="text-[11px] text-[#64707D]">اقدامات باز</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[#1F2933]">
            {toPersianDigits(openActionsCount)}
          </div>
          <div className="mt-0.5 text-[11px]">
            {overdueActionsCount > 0 ? (
              <span className="text-[#9E3B3B]">{toPersianDigits(overdueActionsCount)} سررسیدگذشته</span>
            ) : (
              <span className="text-[#64707D]">همه در مهلت</span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onJumpRegister('correspondence')}
          className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3.5 text-right transition hover:border-[#243B5A]"
        >
          <div className="text-[11px] text-[#64707D]">مکاتبات و اسناد</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[#1F2933]">
            {toPersianDigits(projectDocs.length)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#785616]">
            {toPersianDigits(pendingDocsCount)} نیازمند پیگیری
          </div>
        </button>

        <button
          type="button"
          onClick={() => onJumpRegister('relations')}
          className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-3.5 text-right transition hover:border-[#243B5A]"
        >
          <div className="text-[11px] text-[#64707D]">پروژه‌های مرتبط</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[#1F2933]">
            {toPersianDigits(relations.length)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#64707D]">دوطرفه و مستقل</div>
        </button>
      </div>

      {/* Three Independent Progress Indicators + Financial Consumption */}
      <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 shadow-xs space-y-3">
        <h3 className="text-sm font-bold text-[#1F2933]">
          شاخص‌های مستقل پیشرفت
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
              <span>میانگین پیشرفت مراحل ({toPersianDigits(project.stages.length)})</span>
              <span className="tabular-nums text-[#1D3250]">{formatPercentFa(avgStageProgress, 0)}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8E2D7]">
              <div
                className="h-full rounded-full bg-[#243B5A]"
                style={{ width: `${Math.max(0, Math.min(100, avgStageProgress))}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
              <span>میانگین پیشرفت موضوعات</span>
              <span className="tabular-nums text-[#1E4D38]">{formatPercentFa(avgTopicProgress, 0)}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8E2D7]">
              <div
                className="h-full rounded-full bg-[#2D6A4F]"
                style={{ width: `${Math.max(0, Math.min(100, avgTopicProgress))}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#334155]">
              <span>میانگین پیشرفت دستورکارها</span>
              <span className="tabular-nums text-[#785616]">
                {workOrderProgressStats.average !== null
                  ? formatPercentFa(workOrderProgressStats.average, 1)
                  : 'غیرقابل محاسبه'}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8E2D7]">
              <div
                className="h-full rounded-full bg-[#B47B2B]"
                style={{
                  width: `${
                    workOrderProgressStats.average !== null
                      ? Math.max(0, Math.min(100, workOrderProgressStats.average))
                      : 0
                  }%`,
                }}
              />
            </div>
            {(workOrderProgressStats.calculableCount > 0 ||
              workOrderProgressStats.nonCalculableCount > 0 ||
              workOrderProgressStats.overageCount > 0) && (
              <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-[#64707D]">
                {workOrderProgressStats.calculableCount > 0 && (
                  <span>
                    مبنا: {toPersianDigits(workOrderProgressStats.calculableCount)} مورد قابل محاسبه
                  </span>
                )}
                {workOrderProgressStats.nonCalculableCount > 0 && (
                  <span>
                    غیرقابل محاسبه: {toPersianDigits(workOrderProgressStats.nonCalculableCount)}
                  </span>
                )}
                {workOrderProgressStats.overageCount > 0 && (
                  <span className="text-[#8A2E2E]">
                    دارای مازاد: {toPersianDigits(workOrderProgressStats.overageCount)}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
              <span>درصد مصرف واقعی مالی موضوعات</span>
              <span
                className={`tabular-nums ${
                  topicActual.costConsumedPercent !== null && topicActual.costConsumedPercent > 100
                    ? 'text-[#9E3B3B]'
                    : 'text-[#1D3250]'
                }`}
              >
                {formatPercentFa(topicActual.costConsumedPercent)}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8E2D7]">
              <div
                className={`h-full rounded-full ${
                  topicActual.costConsumedPercent !== null && topicActual.costConsumedPercent > 100
                    ? 'bg-[#9E3B3B]'
                    : 'bg-[#3B6291]'
                }`}
                style={{
                  width: `${Math.max(0, Math.min(100, topicActual.costConsumedPercent ?? 0))}%`,
                }}
              />
            </div>
            <div className="mt-1.5 flex flex-wrap justify-between gap-1 text-[10px] text-[#64707D] tabular-nums">
              <span>تعهد دستورکارها: {formatRialFaSigned(topicActual.totalCommittedCost)}</span>
              {topicActual.anyNeedsOverlapReview && (
                <span className="font-semibold text-[#7A520D]">نیازمند بررسی هم‌پوشانی</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 5 Key Financial Indicators with Explicit Source Labels */}
      <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 shadow-xs space-y-3">
        <h3 className="text-sm font-bold text-[#1F2933]">خلاصه کلیدی مالی پروژه</h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {financialCards.map((card) => (
            <div
              key={card.label}
              className={`rounded-lg border p-3 ${
                card.highlight
                  ? card.value < 0
                    ? 'border-[#E4B8B8] bg-[#FDF1F1]'
                    : 'border-[#B6D1C2] bg-[#EEF6F1]'
                  : 'border-[#E3DDD1] bg-[#FBF9F5]'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] text-[#526071]">
                <span>{card.label}</span>
                <span className="text-[9.5px] text-[#788290]">{card.source}</span>
              </div>
              <div
                className={`mt-1 text-sm font-bold tabular-nums ${
                  card.highlight && card.value < 0
                    ? 'text-[#9E3B3B]'
                    : card.highlight
                      ? 'text-[#1E4D38]'
                      : 'text-[#1F2933]'
                }`}
              >
                {formatRialFaSigned(card.value)}
              </div>
              {card.hint && (
                <div className="mt-0.5 text-[9.5px] font-semibold text-[#7A520D]">
                  {card.hint}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Charts + Insights */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <CostControlDonutChart
          title="مصرف واقعی و مانده اعتبار موضوعات (ریال)"
          subtitle={`${toPersianDigits(topicActual.topics.length)} موضوع فعال · مبنا: کارکرد تأییدشده یکتا + هزینه‌های مستقل`}
          unit="rial"
          consumedLabel={
            topicActual.totalExpenseDocsAmountRial > 0
              ? 'مصرف مؤثر (بدون دوباره‌شماری)'
              : 'کارکرد تأییدشده (مصرف واقعی)'
          }
          remainingLabel="مانده اعتبار موضوعات"
          centerLabel="درصد مصرف واقعی"
          warningBadgeText={
            topicActual.anyNeedsOverlapReview ? 'نیازمند بررسی هم‌پوشانی' : undefined
          }
          initialTotal={topicActual.totalInitialCost}
          consumed={topicActual.totalEffectiveConsumedAmountRial}
          remaining={topicActual.totalRemainingAfterEffectiveRial}
          consumedPercent={topicActual.costConsumedPercent}
          remainingPercent={topicActual.costRemainingPercent}
          formulaNote={
            topicActual.totalExpenseDocsAmountRial === 0
              ? `مأخذ: اعتبار اولیه (${formatRialFaSigned(topicActual.totalInitialCost)}) − کارکرد تأییدشده (${formatRialFaSigned(topicActual.totalApprovedAmount)}) = مانده (${formatRialFaSigned(topicActual.totalRemainingAfterEffectiveRial)}) | تعهد دستورکارها (مستقل): ${formatRialFaSigned(topicActual.totalCommittedCost)} | اسناد هزینه واقعی: ${formatRialFaSigned(0)}`
              : `مأخذ: اعتبار اولیه (${formatRialFaSigned(topicActual.totalInitialCost)}) − مصرف مؤثر (${formatRialFaSigned(topicActual.totalEffectiveConsumedAmountRial)}) = مانده (${formatRialFaSigned(topicActual.totalRemainingAfterEffectiveRial)}) | کارکرد تأییدشده: ${formatRialFaSigned(topicActual.totalApprovedAmount)} | اسناد هزینه واقعی: ${formatRialFaSigned(topicActual.totalExpenseDocsAmountRial)} | تعهد دستورکارها: ${formatRialFaSigned(topicActual.totalCommittedCost)}${topicActual.anyNeedsOverlapReview ? ' — هم‌پوشانی اسناد دستورکار نیازمند بررسی دستی است' : ''}`
          }
          breakdownTitle={`جزئیات موضوعات، تعهد و کارکرد واقعی (${toPersianDigits(topicActual.topics.length)})`}
          breakdownContent={
            topicActual.topics.length === 0 ? (
              <p className="text-[#64707D]">موضوع فعالی ثبت نشده است.</p>
            ) : (
              <div className="space-y-2 tabular-nums">
                {topicActual.topics.map((t) => {
                  const m = summary.activeMetrics.find((x) => x.item.id === t.itemId);
                  return (
                    <div
                      key={t.itemId}
                      className="rounded-md border border-[#E6E1D6] bg-white p-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 font-bold text-[#1D3250]">
                        <span className="truncate">{t.title}</span>
                        <span>{formatPercentFa(t.costConsumedPercent)}</span>
                      </div>
                      <div className="grid grid-cols-1 gap-0.5 text-[10px] text-[#526071] sm:grid-cols-2">
                        <span>اعتبار اولیه موضوع: {formatRialFaSigned(t.initialTotalCost)}</span>
                        <span>مبلغ تعهد دستورکارها: {formatRialFaSigned(t.committedTotalCost)}</span>
                        <span className="text-[#1E4D38]">
                          کارکرد تأییدشده: {formatRialFaSigned(t.approvedAmount)}
                        </span>
                        <span className="text-[#7A4B16]">
                          اسناد هزینه واقعی: {formatRialFaSigned(t.expenseDocsAmountRial)}
                          {t.expenseDocsCount > 0 ? ` (${toPersianDigits(t.expenseDocsCount)} سند)` : ''}
                        </span>
                        <span className="font-semibold text-[#1D3250]">
                          مصرف مؤثر: {formatRialFaSigned(t.effectiveConsumedAmountRial)}
                        </span>
                        <span
                          className={
                            t.remainingAmountAfterEffectiveRial < 0
                              ? 'font-semibold text-[#9E3B3B]'
                              : 'font-semibold text-[#1E4D38]'
                          }
                        >
                          مانده موضوع: {formatRialFaSigned(t.remainingAmountAfterEffectiveRial)}
                        </span>
                      </div>
                      {t.initialVsCommittedCostDiff !== 0 && (
                        <div className="text-[9.5px] text-[#64707D]">
                          {t.initialVsCommittedCostDiff > 0
                            ? `اختلاف اعتبار اولیه و تعهد دستورکارها: ${formatRialFaSigned(t.initialVsCommittedCostDiff)} هنوز دستورکاری برایش صادر نشده است.`
                            : `تعهد دستورکارها ${formatRialFaSigned(Math.abs(t.initialVsCommittedCostDiff))} بیش از اعتبار اولیه موضوع است.`}
                        </div>
                      )}
                      {t.needsOverlapReview && t.overlapReviewReason && (
                        <div className="rounded border border-[#E6D3A7] bg-[#FDF8EC] px-2 py-1 text-[9.5px] text-[#7A520D]">
                          نیازمند بررسی هم‌پوشانی: {t.overlapReviewReason}
                        </div>
                      )}
                      {m && m.workOrders.length > 0 && (
                        <div className="border-t border-dashed border-[#ECE7DC] pt-1 space-y-0.5 text-[10px] text-[#526071]">
                          {m.workOrders.map((wo) => (
                            <div key={wo.id} className="flex items-center justify-between gap-2">
                              <span className="truncate">
                                تعهد دستورکار {toPersianDigits(wo.letterNumber || wo.internalNumber || wo.id)}
                                {getEffectiveWorkOrderStatus(wo) === 'لغوشده' ? ' (لغوشده)' : ''}
                              </span>
                              <span>{formatRialFaSigned(wo.totalCost)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          }
        />

        {topicActual.isSingleQuantityUnit && topicActual.unitSummaries[0] ? (
          <CostControlDonutChart
            title={`وضعیت مقداری موضوعات (${topicActual.unitSummaries[0].unit})`}
            subtitle={`جمع ${toPersianDigits(topicActual.unitSummaries[0].itemsCount)} موضوع هم‌واحد · مبنا: کارکرد تأییدشده فنی یکتا`}
            unit="qty"
            consumedLabel="کارکرد تأییدشده (مصرف واقعی)"
            remainingLabel="مانده پس از کارکرد تأییدشده"
            centerLabel="درصد کارکرد تأییدشده"
            initialTotal={topicActual.unitSummaries[0].initialQuantity}
            consumed={topicActual.unitSummaries[0].approvedQuantity}
            remaining={topicActual.unitSummaries[0].remainingQuantity}
            consumedPercent={topicActual.unitSummaries[0].consumedPercent}
            remainingPercent={topicActual.unitSummaries[0].remainingPercent}
            formulaNote={`مأخذ: مقدار اولیه (${formatNumberFaSigned(topicActual.unitSummaries[0].initialQuantity, 2)}) − کارکرد تأییدشده (${formatNumberFaSigned(topicActual.unitSummaries[0].approvedQuantity, 2)}) = مانده (${formatNumberFaSigned(topicActual.unitSummaries[0].remainingQuantity, 2)} ${topicActual.unitSummaries[0].unit}) | تعهد دستورکارها (مستقل): ${formatNumberFaSigned(topicActual.unitSummaries[0].committedQuantity, 2)} ${topicActual.unitSummaries[0].unit}${topicActual.unitSummaries[0].initialVsCommittedQtyDiff !== 0 ? ` | اختلاف مقدار اولیه با تعهد: ${formatNumberFaSigned(topicActual.unitSummaries[0].initialVsCommittedQtyDiff, 2)} ${topicActual.unitSummaries[0].unit}` : ''}`}
            breakdownTitle="تفکیک موضوعات و دستورکارها (مقدار اولیه، تعهد و کارکرد واقعی)"
            breakdownContent={
              <div className="space-y-2 tabular-nums">
                {topicActual.topics
                  .filter((t) => t.trackingMode === 'quantity')
                  .map((t) => {
                    const m = summary.activeMetrics.find((x) => x.item.id === t.itemId);
                    return (
                      <div
                        key={t.itemId}
                        className="rounded-md border border-[#E6E1D6] bg-white p-2 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 font-bold text-[#1D3250]">
                          <span className="truncate">{t.title}</span>
                          <span>{formatPercentFa(t.qtyConsumedPercent)}</span>
                        </div>
                        <div className="grid grid-cols-1 gap-0.5 text-[10px] text-[#526071] sm:grid-cols-2">
                          <span>مقدار اولیه موضوع: {formatNumberFaSigned(t.initialQuantity, 2)} {t.unitLabel}</span>
                          <span>تعهد دستورکارها: {formatNumberFaSigned(t.committedQuantity, 2)} {t.unitLabel}</span>
                          <span>مقدار ثبت‌شده: {formatNumberFaSigned(t.recordedQuantity, 2)} {t.unitLabel}</span>
                          <span className="text-[#1E4D38] font-semibold">
                            کارکرد تأییدشده: {formatNumberFaSigned(t.approvedQuantity, 2)} {t.unitLabel}
                          </span>
                          <span
                            className={`sm:col-span-2 font-semibold ${
                              t.remainingQuantity < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'
                            }`}
                          >
                            مانده موضوع پس از کارکرد تأییدشده: {formatNumberFaSigned(t.remainingQuantity, 2)} {t.unitLabel}
                          </span>
                        </div>
                        {t.initialVsCommittedQtyDiff !== 0 && (
                          <div className="text-[9.5px] text-[#64707D]">
                            {t.initialVsCommittedQtyDiff > 0
                              ? `${formatNumberFaSigned(t.initialVsCommittedQtyDiff, 2)} ${t.unitLabel} از مقدار اولیه موضوع هنوز دستورکاری برایش صادر نشده است.`
                              : `مجموع تعهد دستورکارها ${formatNumberFaSigned(Math.abs(t.initialVsCommittedQtyDiff), 2)} ${t.unitLabel} بیش از مقدار اولیه موضوع است.`}
                          </div>
                        )}
                        {m && m.workOrders.length > 0 && (
                          <div className="border-t border-dashed border-[#ECE7DC] pt-1 space-y-0.5 text-[10px] text-[#526071]">
                            {m.workOrders.map((wo) => {
                              const prog = computeWorkOrderApprovedProgress(
                                wo,
                                ledger.executionReports ?? []
                              );
                              return (
                                <div key={wo.id} className="flex flex-wrap items-center justify-between gap-1">
                                  <span>
                                    دستورکار {toPersianDigits(wo.letterNumber || wo.internalNumber || wo.id)}
                                  </span>
                                  <span>
                                    تعهد: {formatNumberFaSigned(wo.quantity, 2)} · تأییدشده: {formatNumberFaSigned(prog.approvedQuantity, 2)} · مانده: {formatNumberFaSigned(prog.remainingQuantity, 2)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            }
          />
        ) : (
          <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#1F2933]">
              وضعیت مقداری موضوعات (تفکیک واحدها)
            </div>
            {topicActual.unitSummaries.length === 0 ? (
              <p className="text-xs text-[#64707D]">
                موضوع مقدارمحور فعالی برای نمایش نمودار تعدادی وجود ندارد.
              </p>
            ) : (
              <>
                <p className="text-[11px] text-[#64707D]">
                  به‌دلیل تنوع واحدها، مقادیر ناهمگون با یکدیگر جمع نشده‌اند. مبنای مصرف در هر واحد فقط کارکرد تأییدشده فنی یکتا است.
                </p>
                <div className="max-h-72 space-y-2 overflow-y-auto tabular-nums">
                  {topicActual.unitSummaries.map((u) => {
                    const unitTopics = topicActual.topics.filter(
                      (t) => t.trackingMode === 'quantity' && t.unitLabel === u.unit
                    );
                    return (
                      <div key={u.unit} className="rounded-lg border border-[#E6E1D6] bg-[#FBF9F5] p-2.5 text-xs space-y-1.5">
                        <div className="flex items-center justify-between font-semibold text-[#1F2933]">
                          <span>
                            {u.unit} ({toPersianDigits(u.itemsCount)} موضوع)
                          </span>
                          <span className="text-[#243B5A]">
                            {formatPercentFa(u.consumedPercent)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1 text-[10.5px] text-[#64707D]">
                          <span>مقدار اولیه: {formatNumberFaSigned(u.initialQuantity, 2)}</span>
                          <span>تعهد دستورکارها: {formatNumberFaSigned(u.committedQuantity, 2)}</span>
                          <span className="text-[#1E4D38]">تأییدشده: {formatNumberFaSigned(u.approvedQuantity, 2)}</span>
                          <span>مانده: {formatNumberFaSigned(u.remainingQuantity, 2)}</span>
                        </div>
                        {u.initialVsCommittedQtyDiff !== 0 && (
                          <div className="text-[9.5px] text-[#64707D]">
                            اختلاف مقدار اولیه و تعهد دستورکارها: {formatNumberFaSigned(u.initialVsCommittedQtyDiff, 2)} {u.unit}
                          </div>
                        )}
                        {unitTopics.length > 0 && (
                          <div className="space-y-1 border-t border-dashed border-[#DFD9CC] pt-1.5 text-[10px] text-[#526071]">
                            {unitTopics.map((t) => {
                              const m = summary.activeMetrics.find((x) => x.item.id === t.itemId);
                              return (
                                <div key={t.itemId} className="space-y-0.5">
                                  <div className="flex justify-between font-semibold text-[#1D3250]">
                                    <span className="truncate">{t.title}</span>
                                    <span>
                                      تأییدشده: {formatNumberFaSigned(t.approvedQuantity, 2)} / {formatNumberFaSigned(t.initialQuantity, 2)} {u.unit}
                                    </span>
                                  </div>
                                  <div className="text-[9.5px] text-[#64707D]">
                                    تعهد: {formatNumberFaSigned(t.committedQuantity, 2)} · ثبت‌شده: {formatNumberFaSigned(t.recordedQuantity, 2)} · مانده موضوع: {formatNumberFaSigned(t.remainingQuantity, 2)} {u.unit}
                                  </div>
                                  {m?.workOrders.map((wo) => {
                                    const prog = computeWorkOrderApprovedProgress(
                                      wo,
                                      ledger.executionReports ?? []
                                    );
                                    return (
                                      <div key={wo.id} className="flex flex-wrap justify-between gap-1 pr-2 text-[#64707D]">
                                        <span>دستورکار {toPersianDigits(wo.letterNumber || wo.internalNumber || wo.id)}</span>
                                        <span>
                                          تعهد: {formatNumberFaSigned(wo.quantity, 2)} · تأییدشده: {formatNumberFaSigned(prog.approvedQuantity, 2)} · مانده: {formatNumberFaSigned(prog.remainingQuantity, 2)}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[#1F2933]">
              هشدارها و بینش‌های مدیریتی (داده واقعی)
            </h4>
            <span className="text-[11px] text-[#64707D]">
              {toPersianDigits(insights.length)} مورد
            </span>
          </div>
          {insights.length === 0 ? (
            <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-3 text-xs text-[#1E4D38]">
              در حال حاضر هیچ مغایرت، تأخیر یا اقدام سررسیدگذشته‌ای در این پروژه شناسایی نشده است.
            </div>
          ) : (
            <div className="space-y-2">
              {insights.map((ins) => (
                <button
                  key={ins.id}
                  type="button"
                  onClick={() => onJumpRegister(mapInsightTarget(ins.targetTab))}
                  className={`flex w-full items-start gap-2 rounded-lg border p-2.5 text-right transition hover:brightness-95 ${
                    ins.severity === 'danger'
                      ? 'border-[#E4B8B8] bg-[#FDF1F1] text-[#8E2C2C]'
                      : ins.severity === 'warning'
                        ? 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]'
                        : 'border-[#CAD6E6] bg-[#EEF3F9] text-[#1D3250]'
                  }`}
                >
                  {ins.severity === 'info' ? (
                    <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold">{ins.title}</div>
                    <div className="mt-0.5 text-[11px] opacity-90">{ins.detail}</div>
                  </div>
                  <ArrowLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. BIDIRECTIONAL PROJECT RELATIONS PANEL
 * ============================================================================ */

interface ProjectRelationsPanelProps {
  project: Project;
  allProjects: Project[];
  projectDocs: DocumentItem[];
  relations: ProjectRelation[];
  onSaveRelation: (rel: ProjectRelation) => Promise<void>;
  onDeleteRelation: (relId: string) => Promise<void>;
  onOpenProject: (projectId: string) => void;
}

export const ProjectRelationsPanel: React.FC<ProjectRelationsPanelProps> = ({
  project,
  allProjects,
  projectDocs,
  relations,
  onSaveRelation,
  onDeleteRelation,
  onOpenProject,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [targetProjectId, setTargetProjectId] = useState('');
  const [type, setType] = useState<ProjectRelationType>('مرتبط');
  const [status, setStatus] = useState<ProjectRelation['status']>('فعال');
  const [registeredDate, setRegisteredDate] = useState(todayIsoDate());
  const [description, setDescription] = useState('');
  const [referenceDocumentId, setReferenceDocumentId] = useState('');
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ProjectRelation | null>(null);

  const otherProjects = useMemo(
    () => allProjects.filter((p) => p.id !== project.id),
    [allProjects, project.id]
  );

  const projectMap = useMemo(
    () => new Map(allProjects.map((p) => [p.id, p])),
    [allProjects]
  );

  const resetForm = () => {
    setEditingId(null);
    setTargetProjectId(otherProjects[0]?.id || '');
    setType('مرتبط');
    setStatus('فعال');
    setRegisteredDate(todayIsoDate());
    setDescription('');
    setReferenceDocumentId('');
    setError('');
    setShowForm(false);
  };

  const openEdit = (rel: ProjectRelation) => {
    setEditingId(rel.id);
    setTargetProjectId(
      rel.sourceProjectId === project.id ? rel.targetProjectId : rel.sourceProjectId
    );
    setType(rel.type);
    setStatus(rel.status);
    setRegisteredDate(rel.registeredDate || todayIsoDate());
    setDescription(rel.description || '');
    setReferenceDocumentId(rel.referenceDocumentId || '');
    setError('');
    setShowForm(true);
  };

  const isDirectionalType = (t: ProjectRelationType) =>
    t === 'مادر و زیرپروژه' || t === 'وابسته' || t === 'ادامه‌دهنده / فاز بعدی';

  const wouldCreateCycle = (src: string, tgt: string, relType: ProjectRelationType): boolean => {
    if (!isDirectionalType(relType)) return false;
    // Check if there is already a directed path tgt -> ... -> src among relations of this type
    const adj = new Map<string, string[]>();
    for (const r of relations) {
      if (editingId && r.id === editingId) continue;
      if (r.type !== relType) continue;
      const list = adj.get(r.sourceProjectId) ?? [];
      list.push(r.targetProjectId);
      adj.set(r.sourceProjectId, list);
    }
    const visited = new Set<string>();
    const stack = [tgt];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === src) return true;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) stack.push(nxt);
      }
    }
    return false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetProjectId) {
      setError('انتخاب پروژه مقصد الزامی است.');
      return;
    }
    if (targetProjectId === project.id) {
      setError('پروژه نمی‌تواند با خودش ارتباط داشته باشد.');
      return;
    }

    const existing = editingId ? relations.find((r) => r.id === editingId) : undefined;
    const finalSource = existing ? existing.sourceProjectId : project.id;
    const finalTarget = existing
      ? existing.sourceProjectId === project.id
        ? targetProjectId
        : existing.targetProjectId
      : targetProjectId;

    // Duplicate guard (unordered pair + same relation type)
    const duplicate = relations.find((r) => {
      if (existing && r.id === existing.id) return false;
      const samePair =
        (r.sourceProjectId === finalSource && r.targetProjectId === finalTarget) ||
        (r.sourceProjectId === finalTarget && r.targetProjectId === finalSource);
      return samePair && r.type === type;
    });
    if (duplicate) {
      setError('این ارتباط با همین نوع بین دو پروژه قبلاً ثبت شده است.');
      return;
    }

    if (wouldCreateCycle(finalSource, finalTarget, type)) {
      setError('ثبت این ارتباط موجب ایجاد حلقه نامعتبر در زنجیره پروژه‌ها می‌شود.');
      return;
    }

    const now = new Date().toISOString();
    const record: ProjectRelation = {
      id: existing?.id || generateId('proj_rel'),
      sourceProjectId: finalSource,
      targetProjectId: finalTarget,
      type,
      status,
      registeredDate: registeredDate || todayIsoDate(),
      description: description.trim(),
      referenceDocumentId: referenceDocumentId || undefined,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    await onSaveRelation(record);
    resetForm();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 shadow-xs">
        <h3 className="flex items-center gap-1.5 text-base font-bold text-[#1F2933]">
          <Link2 className="h-4 w-4 text-[#243B5A]" />
          پروژه‌های مرتبط ({toPersianDigits(relations.length)})
        </h3>
        <button
          type="button"
          onClick={() => {
            setEditingId(null);
            setError('');
            if (otherProjects.length === 0) {
              setError('برای ایجاد ارتباط جدید، لازم است حداقل یک پروژه دیگر در سامانه ثبت شده باشد.');
              setShowForm(false);
              return;
            }
            setTargetProjectId(otherProjects[0]?.id || '');
            setShowForm(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          ثبت ارتباط جدید
        </button>
      </div>

      {!showForm && error && (
        <div className="rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] px-4 py-3 text-xs text-[#785616]">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-xl border border-[#CAD6E6] bg-[#FBF9F5] p-4 space-y-3"
        >
          <div className="text-sm font-bold text-[#1D3250]">
            {editingId ? 'ویرایش ارتباط پروژه' : 'ثبت ارتباط دوطرفه با پروژه دیگر'}
          </div>
          {error && (
            <div className="rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] px-3 py-2 text-xs text-[#8E2C2C]">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">پروژه مرتبط</label>
              <select
                value={targetProjectId}
                onChange={(e) => setTargetProjectId(e.target.value)}
                disabled={Boolean(editingId)}
                className="w-full rounded-lg border border-[#D7D2C6] bg-white px-3 py-2 text-xs"
              >
                {otherProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">نوع ارتباط</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as ProjectRelationType)}
                className="w-full rounded-lg border border-[#D7D2C6] bg-white px-3 py-2 text-xs"
              >
                {PROJECT_RELATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">وضعیت ارتباط</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectRelation['status'])}
                className="w-full rounded-lg border border-[#D7D2C6] bg-white px-3 py-2 text-xs"
              >
                <option value="فعال">فعال</option>
                <option value="متوقف">متوقف</option>
                <option value="تکمیل‌شده">تکمیل‌شده</option>
                <option value="بایگانی">بایگانی</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">تاریخ ثبت</label>
              <JalaliDateInput
                ariaLabel="تاریخ ثبت"
                value={registeredDate}
                onChange={setRegisteredDate}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">مکاتبه مبنا (اختیاری)</label>
              <select
                value={referenceDocumentId}
                onChange={(e) => setReferenceDocumentId(e.target.value)}
                className="w-full rounded-lg border border-[#D7D2C6] bg-white px-3 py-2 text-xs"
              >
                <option value="">— بدون مکاتبه —</option>
                {projectDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.documentNumber ? `${d.documentNumber} — ` : ''}
                    {d.subject}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">شرح ارتباط</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="توضیح کوتاه نحوه وابستگی یا ارتباط..."
                className="w-full rounded-lg border border-[#D7D2C6] bg-white px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs font-medium text-[#425264]"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#243B5A] px-4 py-1.5 text-xs font-semibold text-white"
            >
              ذخیره ارتباط
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 shadow-xs">
        {relations.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#64707D]">
            هنوز ارتباطی با سایر پروژه‌ها ثبت نشده است.
          </p>
        ) : (
          <div className="space-y-2.5">
            {relations.map((rel) => {
              const isOutgoing = rel.sourceProjectId === project.id;
              const otherId = isOutgoing ? rel.targetProjectId : rel.sourceProjectId;
              const other = projectMap.get(otherId);
              return (
                <div
                  key={rel.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E3DDD1] bg-[#FBF9F5] p-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-[#CAD6E6] bg-[#EEF3F9] px-2 py-0.5 text-[11px] font-semibold text-[#1D3250]">
                        {rel.type}
                      </span>
                      <span className="text-[11px] text-[#64707D]">
                        {isOutgoing ? 'خروجی (ثبت‌شده از این پرونده)' : 'ورودی (ثبت‌شده از پروژه مقابل)'}
                      </span>
                      <span className="rounded border border-[#E3DDD1] bg-white px-2 py-0.5 text-[11px] text-[#526071]">
                        {rel.status}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenProject(otherId)}
                      className="text-right text-sm font-bold text-[#1D3250] hover:underline"
                    >
                      {other ? `${other.code} — ${other.title}` : otherId}
                    </button>
                    {rel.description && (
                      <p className="text-xs text-[#526071]">{rel.description}</p>
                    )}
                    <div className="text-[11px] text-[#64707D]">
                      تاریخ ثبت: {rel.registeredDate ? formatJalaliDate(rel.registeredDate) : '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenProject(otherId)}
                      className="rounded-lg border border-[#CAD6E6] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1D3250] hover:bg-[#EEF3F9]"
                    >
                      باز کردن پرونده
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(rel)}
                      className="rounded-lg border border-[#D7D2C6] bg-white p-1.5 text-[#425264] hover:bg-[#F2EEE6]"
                      title="ویرایش"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(rel)}
                      className="rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] p-1.5 text-[#8E2C2C] hover:bg-[#FBE2E2]"
                      title="حذف"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="حذف ارتباط بین پروژه‌ها"
        message="آیا از حذف این ارتباط دوطرفه اطمینان دارید؟ هیچ داده‌ای از پرونده‌های پروژه حذف نخواهد شد."
        confirmLabel="حذف ارتباط"
        danger
        requireAcknowledge
        onConfirm={() => {
          if (deleteTarget) {
            const targetId = deleteTarget.id;
            setDeleteTarget(null);
            void runWithConfirmBypass(() => onDeleteRelation(targetId));
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

/* ============================================================================
 * 3. UNIFIED EXPORTS CENTER (DOSSIER + 9 INTEGRATED REPORTS)
 * ============================================================================ */

interface UnifiedDossierExportsPanelProps {
  project: Project;
  allProjects: Project[];
  ledger: ProjectCostControlLedger;
  budget?: ProjectBudget;
  projectStatements: ProgressStatement[];
  projectPayments: PaymentRecord[];
  projectEvents: FinancialEvent[];
  projectActions: ActionItem[];
  projectDocs: DocumentItem[];
  relations: ProjectRelation[];
  letterhead: LetterheadConfig;
  isExportingDossier: boolean;
  onExportDossierWord: () => void;
  onExportDossierExcel: () => void;
  onExportDossierPdf: () => void;
}

export const UnifiedDossierExportsPanel: React.FC<UnifiedDossierExportsPanelProps> = ({
  project,
  allProjects,
  ledger,
  budget,
  projectStatements,
  projectPayments,
  projectEvents,
  projectActions,
  projectDocs,
  relations,
  letterhead,
  isExportingDossier,
  onExportDossierWord,
  onExportDossierExcel,
  onExportDossierPdf,
}) => {
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const summary = useMemo(
    () => computeProjectCostControlSummary(project.id, ledger.items, ledger.workOrders),
    [project.id, ledger.items, ledger.workOrders]
  );

  const executionSummary = useMemo(
    () =>
      computeProjectExecutionSummary(
        project.id,
        ledger.items,
        ledger.workOrders,
        ledger.executionReports ?? []
      ),
    [project.id, ledger.items, ledger.workOrders, ledger.executionReports]
  );

  const financial = useMemo(
    () =>
      computeFinancialBreakdown({
        project,
        budget,
        projectStatements,
        projectPayments,
        projectEvents,
        estimatedTopicsCredit: summary.totalInitialCost,
        workOrderActualCost: summary.totalUniqueWorkOrdersCost ?? summary.totalConsumedCost,
        executionRecordedTotal: executionSummary.totalRecordedAmount,
        executionApprovedTotal: executionSummary.totalApprovedAmount,
      }),
    [project, budget, projectStatements, projectPayments, projectEvents, summary, executionSummary]
  );

  const exportContext: ProjectControlExportContext = useMemo(
    () => ({
      financial,
      stages: project.stages,
      stageControls: ledger.stageControls,
      actions: projectActions,
      documents: projectDocs,
      relations,
      allProjects,
      entityLinks: ledger.entityLinks,
    }),
    [financial, project.stages, ledger.stageControls, ledger.entityLinks, projectActions, projectDocs, relations, allProjects]
  );

  const handleExportScope = async (
    scope: CostControlExportScope,
    format: CostControlExportFormat,
    topicId?: string
  ) => {
    const key = `${scope}-${topicId || 'all'}-${format}`;
    setExportingKey(key);
    setFeedback(null);
    try {
      const selectedMetric = topicId
        ? summary.itemMetrics.find((m) => m.item.id === topicId) ?? null
        : null;
      const outcome = await exportCostControlReport({
        project: {
          id: project.id,
          code: project.code,
          title: project.title,
          type: project.type,
          status: project.status,
          location: project.location,
          contractor: project.contractor,
          supervisorName: project.supervisorName,
          responsibleDepartment: project.responsibleDepartment,
        },
        summary,
        letterhead,
        scope,
        format,
        selectedMetric,
        context: exportContext,
      });
      if (outcome.ok) {
        setFeedback({
          ok: true,
          text: `فایل «${outcome.filename}» با موفقیت آماده و ذخیره شد.`,
        });
      } else {
        setFeedback({ ok: false, text: outcome.error || 'خطا در تهیه خروجی.' });
      }
    } finally {
      setExportingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.ok
              ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
              : 'border-[#E4B8B8] bg-[#FDF1F1] text-[#8E2C2C]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Full Dossier Export Card */}
      <div className="rounded-xl border border-[#CAD6E6] bg-[#FFFFFF] p-5 shadow-xs space-y-3">
        <div>
          <h3 className="text-base font-bold text-[#1F2933]">
            گزارش جامع پرونده پروژه (مشخصات، قرارداد، مراحل و سوابق اصلی)
          </h3>
          <p className="mt-0.5 text-xs text-[#64707D]">
            تنها مرجع متمرکز خروجی پرونده در سه قالب رسمی Word، Excel و PDF.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={isExportingDossier}
            onClick={onExportDossierWord}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-4 py-2 text-xs font-semibold text-[#1D3250] hover:bg-[#E0EAF5] disabled:opacity-60"
          >
            <FileText className="h-4 w-4" />
            خروجی Word پرونده
          </button>
          <button
            type="button"
            disabled={isExportingDossier}
            onClick={onExportDossierExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-4 py-2 text-xs font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] disabled:opacity-60"
          >
            <FileSpreadsheet className="h-4 w-4" />
            خروجی Excel پرونده
          </button>
          <button
            type="button"
            disabled={isExportingDossier}
            onClick={onExportDossierPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] px-4 py-2 text-xs font-semibold text-[#8E2C2C] hover:bg-[#FBE2E2] disabled:opacity-60"
          >
            <FileDown className="h-4 w-4" />
            خروجی PDF پرونده
          </button>
        </div>
      </div>

      {/* 9 Specialized Reports */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#1F2933]">
            گزارش‌های ۹گانه تخصصی کنترل پروژه (Excel / Word / PDF)
          </h3>
          <span className="text-[11px] text-[#64707D]">
            شامل دستورکارهای مستقل، تفکیک ۹ شاخص مالی و فرمول‌های زنده اکسل
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {REPORT_SCOPE_META.map((item) => (
            <div
              key={item.scope}
              className="flex flex-col justify-between rounded-xl border border-[#E3DDD1] bg-[#FFFFFF] p-4 shadow-xs"
            >
              <div>
                <h4 className="text-sm font-bold text-[#1F2933]">{item.title}</h4>
                <p className="mt-1 text-xs leading-5 text-[#64707D]">{item.desc}</p>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#ECE7DD] pt-3">
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => void handleExportScope(item.scope, 'xlsx')}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-2.5 py-1.5 text-[11px] font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] disabled:opacity-60"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => void handleExportScope(item.scope, 'docx')}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-2.5 py-1.5 text-[11px] font-semibold text-[#1D3250] hover:bg-[#E0EAF5] disabled:opacity-60"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Word
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => void handleExportScope(item.scope, 'pdf')}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] px-2.5 py-1.5 text-[11px] font-semibold text-[#8E2C2C] hover:bg-[#FBE2E2] disabled:opacity-60"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  PDF
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Single Topic Dedicated Export */}
      {summary.itemMetrics.length > 0 && (
        <div className="rounded-xl border border-[#E3DDD1] bg-[#FBF9F5] p-4 space-y-3">
          <div className="text-xs font-bold text-[#1F2933]">
            خروجی اختصاصی یک موضوع انتخابی
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedTopicId || summary.itemMetrics[0].item.id}
              onChange={(e) => setSelectedTopicId(e.target.value)}
              className="min-w-[220px] flex-1 rounded-lg border border-[#D7D2C6] bg-white px-3 py-2 text-xs"
            >
              {summary.itemMetrics.map((m) => (
                <option key={m.item.id} value={m.item.id}>
                  {m.item.title} ({toPersianDigits(m.workOrders.length)} دستورکار)
                </option>
              ))}
            </select>
            {(['xlsx', 'docx', 'pdf'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                disabled={Boolean(exportingKey)}
                onClick={() =>
                  void handleExportScope(
                    'single-item',
                    fmt,
                    selectedTopicId || summary.itemMetrics[0].item.id
                  )
                }
                className="rounded-lg border border-[#D7D2C6] bg-white px-3 py-2 text-xs font-semibold text-[#243B5A] hover:bg-[#F2EEE6] disabled:opacity-60"
              >
                {fmt.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
