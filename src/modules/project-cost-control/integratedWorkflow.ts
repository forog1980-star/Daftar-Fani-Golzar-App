import {
  FinancialEvent,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../../types';
import { calculateProjectFinancialLedger } from '../../utils/financialLedger';
import { generateId } from '../../utils/format';
import {
  calculateExecutionReportAmount,
  calculateWorkOrderRowTotal,
  computeReviewDossierExpenseDocsTotal,
  getEffectiveWorkOrderItemIds,
  getEffectiveWorkOrderStatus,
} from './calculations';
import {
  ComputedIntegratedProjectWorkflowSummary,
  ComputedIntegratedWorkOrderStage,
  ComputedIntegratedWorkOrderSummary,
  ComputedWorkOrderRateVariance,
  CostControlItem,
  CostControlWorkOrder,
  ExecutionStageExpenseDoc,
  ProjectCostControlLedger,
  SupervisorStatementApproval,
  SupervisorStatementApprovalStatus,
  WorkOrderExecutionReport,
} from './types';

export const SUPERVISOR_PENDING_WARNING =
  'این صورت‌وضعیت هنوز به تأیید نهایی ناظر نرسیده است.';

function safeNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Resolves a human-readable topic title STRICTLY by real ID from `items`
 * (never fabricates titles, never overwrites historical snapshots).
 */
export function resolveTopicTitleById(params: {
  explicitTitle?: string;
  itemId?: string;
  linkedItemIds?: string[];
  workOrder?: CostControlWorkOrder;
  items?: CostControlItem[];
}): { topicId?: string; topicTitle: string } {
  const cleanExplicit = String(params.explicitTitle || '').trim();
  const itemMap = new Map<string, CostControlItem>();
  for (const it of params.items ?? []) {
    if (it && it.id) itemMap.set(it.id, it);
  }

  const candidateIds: string[] = [];
  if (params.itemId && params.itemId.trim()) candidateIds.push(params.itemId.trim());
  for (const id of params.linkedItemIds ?? []) {
    if (id && id.trim()) candidateIds.push(id.trim());
  }
  if (params.workOrder) {
    for (const id of getEffectiveWorkOrderItemIds(params.workOrder)) {
      if (id && id.trim()) candidateIds.push(id.trim());
    }
  }

  for (const id of candidateIds) {
    const found = itemMap.get(id);
    if (found && found.title.trim()) {
      return { topicId: found.id, topicTitle: found.title.trim() };
    }
  }

  if (cleanExplicit) {
    return { topicId: candidateIds[0], topicTitle: cleanExplicit };
  }

  return { topicId: candidateIds[0], topicTitle: 'بدون موضوع مشخص' };
}

/**
 * Computes rate variance between parent work order initial rate and a stage's unit rate.
 * NEVER modifies the parent work order's initial rate.
 */
export function computeWorkOrderRateVariance(
  workOrder: CostControlWorkOrder,
  stageUnitCost: number
): ComputedWorkOrderRateVariance {
  const initialUnitCost = safeNum(workOrder.unitCost);
  const stageRate = safeNum(stageUnitCost);
  const diffPerUnit = stageRate - initialUnitCost;
  const hasVariance = Math.abs(diffPerUnit) >= 0.01;
  return {
    initialUnitCost,
    stageUnitCost: stageRate,
    diffPerUnit,
    hasVariance,
  };
}

export interface ExecutionStageValidationResult {
  valid: boolean;
  error?: string;
  remainingBefore: number;
  remainingAfter: number;
  rateVariance: ComputedWorkOrderRateVariance;
  computedAmount: number;
}

/**
 * Validates a staged execution entry before saving:
 * - Blocks negative/zero quantity or negative rate.
 * - Blocks exceeding parent work order remaining quantity (counts active 'تأیید فنی' + pending stages).
 * - Preserves parent work order initial quantity & rate completely intact.
 * - Requires explicit `rateVarianceReason` whenever stage rate differs from work order initial rate.
 */
export function validateExecutionStageEntry(params: {
  workOrder: CostControlWorkOrder;
  existingReports: WorkOrderExecutionReport[];
  editingReportId?: string | null;
  quantity: number;
  unitCost: number;
  rateVarianceReason?: string;
  status?: WorkOrderExecutionReport['status'];
}): ExecutionStageValidationResult {
  const initialQty = safeNum(params.workOrder.quantity);
  const qty = safeNum(params.quantity);
  const unitCost = safeNum(params.unitCost);
  const rateVariance = computeWorkOrderRateVariance(params.workOrder, unitCost);
  const computedAmount = calculateExecutionReportAmount(qty, unitCost);

  const otherActiveQty = (params.existingReports ?? [])
    .filter(
      (r) =>
        r &&
        r.workOrderId === params.workOrder.id &&
        r.projectId === params.workOrder.projectId &&
        r.id !== params.editingReportId &&
        r.status !== 'برگشت برای اصلاح' &&
        r.status !== 'ردشده'
    )
    .reduce((sum, r) => sum + safeNum(r.quantity), 0);

  const remainingBefore = initialQty - otherActiveQty;
  const countsAsActive =
    params.status !== 'برگشت برای اصلاح' && params.status !== 'ردشده';
  const remainingAfter = countsAsActive ? remainingBefore - qty : remainingBefore;

  if (qty <= 0) {
    return {
      valid: false,
      error: 'مقدار کارکرد مرحله باید بزرگ‌تر از صفر باشد.',
      remainingBefore,
      remainingAfter,
      rateVariance,
      computedAmount,
    };
  }
  if (unitCost < 0) {
    return {
      valid: false,
      error: 'نرخ واحد مرحله نمی‌تواند منفی باشد.',
      remainingBefore,
      remainingAfter,
      rateVariance,
      computedAmount,
    };
  }
  if (countsAsActive && initialQty > 0 && qty > remainingBefore + 1e-6) {
    return {
      valid: false,
      error: `مقدار واردشده از مانده دستورکار (${Math.max(0, remainingBefore)} ${params.workOrder.unit || 'عدد'}) بیشتر است.`,
      remainingBefore,
      remainingAfter,
      rateVariance,
      computedAmount,
    };
  }
  if (rateVariance.hasVariance && !String(params.rateVarianceReason || '').trim()) {
    return {
      valid: false,
      error: 'نرخ واحد این مرحله با نرخ اولیه دستورکار متفاوت است؛ ثبت دلیل اختلاف نرخ الزامی است.',
      remainingBefore,
      remainingAfter,
      rateVariance,
      computedAmount,
    };
  }

  return {
    valid: true,
    remainingBefore,
    remainingAfter,
    rateVariance,
    computedAmount,
  };
}

function sumStageExpenseDocs(docs?: ExecutionStageExpenseDoc[]): number {
  if (!Array.isArray(docs) || docs.length === 0) return 0;
  const seen = new Set<string>();
  let total = 0;
  for (const d of docs) {
    if (!d || !d.id || seen.has(d.id)) continue;
    seen.add(d.id);
    const amt = safeNum(d.amount);
    if (amt >= 0) total += amt;
  }
  return total;
}

/**
 * SINGLE PURE SOURCE OF TRUTH for integrated Project → Work Order → Execution Stages → Budget → Statement.
 * - Reads locked `calculateProjectFinancialLedger` strictly read-only for budget/statements/payments.
 * - NEVER writes to IndexedDB or mutates any source record.
 * - Keeps `initialWorkOrdersCommitmentRial` strictly separate from `totalCumulativeApprovedCostRial`.
 * - Keeps expense docs strictly separate from real execution reports.
 * - Keeps supervisor final approval strictly separate from finance approval & payment.
 * - Zero double-counting by unique report ID and unique dossier/doc ID.
 */
export function computeIntegratedProjectWorkflowSummary(params: {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  projectStatements?: ProgressStatement[];
  projectPayments?: PaymentRecord[];
  projectEvents?: FinancialEvent[];
}): ComputedIntegratedProjectWorkflowSummary {
  const {
    project,
    budget,
    ledger,
    projectStatements = [],
    projectPayments = [],
    projectEvents = [],
  } = params;

  const finLedger = calculateProjectFinancialLedger(
    project,
    budget,
    projectStatements,
    projectPayments,
    projectEvents
  );

  const initialBudgetRial = safeNum(finLedger.approvedCredit);
  const projectWos = (ledger.workOrders ?? []).filter((w) => w && w.projectId === project.id);
  const projectItems = (ledger.items ?? []).filter((i) => i && i.projectId === project.id);
  const projectReports = (ledger.executionReports ?? []).filter(
    (r) => r && r.projectId === project.id
  );
  const projectDossiers = (ledger.reviewDossiers ?? []).filter(
    (d) => d && d.projectId === project.id
  );

  // Deduplicate reports by unique ID
  const uniqueReportsById = new Map<string, WorkOrderExecutionReport>();
  for (const r of projectReports) {
    if (r.id) uniqueReportsById.set(r.id, r);
  }
  const uniqueReports = Array.from(uniqueReportsById.values());

  let initialWorkOrdersCommitmentRial = 0;
  let totalCumulativeApprovedCostRial = 0;
  let totalPendingStageCostRial = 0;
  let totalExpenseDocsAmountRial = 0;

  const unitMap = new Map<
    string,
    { unit: string; initialQuantity: number; recordedQuantity: number; approvedQuantity: number; remainingQuantity: number }
  >();

  const workOrderSummaries: ComputedIntegratedWorkOrderSummary[] = [];

  for (const wo of projectWos) {
    const status = getEffectiveWorkOrderStatus(wo);
    const isCanceled = status === 'لغوشده';
    const initialQuantity = safeNum(wo.quantity);
    const initialUnitCost = safeNum(wo.unitCost);
    const initialTotalCost = calculateWorkOrderRowTotal(initialQuantity, initialUnitCost);
    if (!isCanceled) {
      initialWorkOrdersCommitmentRial += initialTotalCost;
    }

    const unit = String(wo.unit || 'عدد').trim() || 'عدد';
    const resolvedTopic = resolveTopicTitleById({
      workOrder: wo,
      items: projectItems,
    });

    const woReports = uniqueReports
      .filter((r) => r.workOrderId === wo.id)
      .slice()
      .sort((a, b) => {
        const cmp = (a.reportDate || '').localeCompare(b.reportDate || '');
        return cmp !== 0 ? cmp : (a.createdAt || '').localeCompare(b.createdAt || '');
      });

    let recordedQuantity = 0;
    let approvedQuantity = 0;
    let pendingQuantity = 0;
    let returnedQuantity = 0;
    let rejectedQuantity = 0;
    let cumulativeStageCost = 0;
    let pendingStageCost = 0;
    let stageExpenseDocsTotal = 0;
    let hasRateVariance = false;
    let hasAnyRealExecutionReport = false;

    const stages: ComputedIntegratedWorkOrderStage[] = woReports.map((r) => {
      const qty = safeNum(r.quantity);
      const rate = safeNum(r.unitCost);
      const amt = calculateExecutionReportAmount(qty, rate);
      const expAmt = sumStageExpenseDocs(r.expenseDocs);
      const baseRate =
        r.workOrderInitialUnitCost !== undefined
          ? safeNum(r.workOrderInitialUnitCost)
          : initialUnitCost;
      const variance: ComputedWorkOrderRateVariance = {
        initialUnitCost: baseRate,
        stageUnitCost: rate,
        diffPerUnit: rate - baseRate,
        hasVariance: Math.abs(rate - baseRate) >= 0.01,
      };
      if (variance.hasVariance) hasRateVariance = true;

      const hasRealExec = r.hasRealExecutionReport !== false;
      if (hasRealExec) hasAnyRealExecutionReport = true;

      const isApproved = r.status === 'تأیید فنی';
      if (isApproved) {
        approvedQuantity += qty;
        recordedQuantity += qty;
        cumulativeStageCost += amt;
      } else if (r.status === 'برگشت برای اصلاح') {
        returnedQuantity += qty;
      } else if (r.status === 'ردشده') {
        rejectedQuantity += qty;
      } else {
        pendingQuantity += qty;
        recordedQuantity += qty;
        pendingStageCost += amt;
      }
      stageExpenseDocsTotal += expAmt;

      return {
        reportId: r.id,
        reportNumber: r.reportNumber,
        reportDate: r.reportDate,
        periodLabel: r.periodLabel,
        quantity: qty,
        unit: r.unit || unit,
        unitCost: rate,
        initialUnitCost: baseRate,
        rateVariance: variance,
        rateVarianceReason: r.rateVarianceReason,
        computedAmount: amt,
        expenseDocsAmount: expAmt,
        expenseDocsCount: (r.expenseDocs ?? []).length,
        hasRealExecutionReport: hasRealExec,
        status: r.status,
        isApprovedForCalculations: isApproved,
        recorderName: r.recordedBy || r.recorderName,
        technicalApprovedBy: r.technicalApprovedBy,
        technicalApprovedAt: r.technicalApprovedAt,
      };
    });

    // Include expense docs from review dossiers for this WO (deduplicated separately — never merged into execution qty!)
    const woDossiers = projectDossiers.filter((d) => d.workOrderId === wo.id);
    let dossierExpenseDocsTotal = 0;
    let reviewedQuantityFromDossiers = 0;
    let acceptedQuantityFromDossiers = 0;
    let woStatementSubmitted = 0;
    let woStatementApproved = 0;
    let woConfirmedPaid = 0;

    const seenDossierDocIds = new Set<string>();
    const seenDossierIds = new Set<string>();
    for (const d of woDossiers) {
      if (!d.id || seenDossierIds.has(d.id)) continue;
      seenDossierIds.add(d.id);
      const uniqueDocs = (d.documents ?? []).filter((doc) => {
        if (!doc || !doc.id || seenDossierDocIds.has(doc.id)) return false;
        seenDossierDocIds.add(doc.id);
        return true;
      });
      dossierExpenseDocsTotal += computeReviewDossierExpenseDocsTotal(uniqueDocs);
      reviewedQuantityFromDossiers += safeNum(d.technical?.reviewedQuantity);
      acceptedQuantityFromDossiers += safeNum(d.technical?.acceptedQuantity);
      if (d.ledgerTransfer && (d.status === 'نهایی‌شده' || d.status === 'بسته‌شده')) {
        woStatementSubmitted += safeNum(d.ledgerTransfer.submittedStatementAmount);
        woStatementApproved += safeNum(d.ledgerTransfer.approvedStatementAmount);
        woConfirmedPaid += safeNum(d.ledgerTransfer.confirmedPaidAmount);
      }
    }

    const expenseDocsTotal = stageExpenseDocsTotal + dossierExpenseDocsTotal;
    const remainingQuantity = initialQuantity - approvedQuantity;

    if (!isCanceled) {
      totalCumulativeApprovedCostRial += cumulativeStageCost;
      totalPendingStageCostRial += pendingStageCost;
      totalExpenseDocsAmountRial += expenseDocsTotal;

      const uEntry = unitMap.get(unit) ?? {
        unit,
        initialQuantity: 0,
        recordedQuantity: 0,
        approvedQuantity: 0,
        remainingQuantity: 0,
      };
      uEntry.initialQuantity += initialQuantity;
      uEntry.recordedQuantity += recordedQuantity;
      uEntry.approvedQuantity += approvedQuantity;
      uEntry.remainingQuantity += remainingQuantity;
      unitMap.set(unit, uEntry);
    }

    workOrderSummaries.push({
      workOrderId: wo.id,
      workOrderNumber: wo.letterNumber || wo.internalNumber || wo.id,
      title: wo.title || wo.occasion || resolvedTopic.topicTitle,
      topicId: resolvedTopic.topicId,
      topicTitle: resolvedTopic.topicTitle,
      unit,
      contractorName: wo.executorName || '—',
      initialQuantity,
      initialUnitCost,
      initialTotalCost,
      recordedQuantity,
      approvedQuantity,
      pendingQuantity,
      returnedQuantity,
      rejectedQuantity,
      remainingQuantity,
      cumulativeStageCost,
      pendingStageCost,
      expenseDocsTotal,
      reviewedQuantityFromDossiers,
      acceptedQuantityFromDossiers,
      hasRateVariance,
      hasAnyRealExecutionReport,
      stages,
      statementSubmittedAmount: woStatementSubmitted,
      statementApprovedAmount: woStatementApproved,
      confirmedPaidAmount: woConfirmedPaid,
    });
  }

  const remainingProjectBudgetRial = initialBudgetRial - totalCumulativeApprovedCostRial;

  // Latest supervisor final approval for this project (never alters finance/payment!)
  const projectSupervisorApprovals = (ledger.supervisorApprovals ?? [])
    .filter((a) => a && a.projectId === project.id && !a.workOrderId)
    .slice()
    .sort((a, b) => (b.approvedAt || '').localeCompare(a.approvedAt || ''));
  const latestSupervisorApproval = projectSupervisorApprovals[0] ?? null;
  const supervisorApprovalStatus: SupervisorStatementApprovalStatus =
    latestSupervisorApproval?.status === 'تأیید نهایی ناظر'
      ? 'تأیید نهایی ناظر'
      : 'در انتظار تأیید نهایی ناظر';
  const canIssueFinalStatement = supervisorApprovalStatus === 'تأیید نهایی ناظر';

  return {
    projectId: project.id,
    projectTitle: project.title,
    projectCode: project.code,
    initialBudgetRial,
    initialWorkOrdersCommitmentRial,
    totalCumulativeApprovedCostRial,
    totalPendingStageCostRial,
    totalExpenseDocsAmountRial,
    remainingProjectBudgetRial,
    submittedStatementsAmountRial: safeNum(finLedger.submittedGrossTotal),
    approvedStatementsAmountRial: safeNum(finLedger.approvedPayableTotal),
    confirmedPaidAmountRial: safeNum(finLedger.confirmedPaidTotal),
    quantityByUnit: Array.from(unitMap.values()),
    workOrders: workOrderSummaries,
    supervisorApprovalStatus,
    latestSupervisorApproval,
    canIssueFinalStatement,
    supervisorWarningMessage: canIssueFinalStatement ? null : SUPERVISOR_PENDING_WARNING,
  };
}

/**
 * Applies an independent Supervisor Final Approval to the project's calculated statement.
 * - Preserves full audit trail (`approvedBy`, `approvedAt`, `note`, `history`).
 * - NEVER alters `financeApproval`, `ProgressStatement`, or `PaymentRecord`.
 */
export function applySupervisorStatementApproval(params: {
  ledger: ProjectCostControlLedger;
  summary: ComputedIntegratedProjectWorkflowSummary;
  approverName: string;
  note?: string;
  workOrderId?: string;
  nowIso?: string;
}): { ok: boolean; error?: string; approval?: SupervisorStatementApproval; nextLedger: ProjectCostControlLedger } {
  const cleanName = String(params.approverName || '').trim();
  if (!cleanName) {
    return {
      ok: false,
      error: 'ثبت نام و سمت ناظر تأییدکننده الزامی است.',
      nextLedger: params.ledger,
    };
  }
  const now = params.nowIso || new Date().toISOString();
  const approval: SupervisorStatementApproval = {
    id: generateId('sup_appr'),
    projectId: params.summary.projectId,
    workOrderId: params.workOrderId,
    status: 'تأیید نهایی ناظر',
    approvedBy: cleanName,
    approvedAt: now,
    note: String(params.note || '').trim() || undefined,
    snapshotTotals: {
      approvedQuantityByUnit: params.summary.quantityByUnit.map((u) => ({
        unit: u.unit,
        quantity: u.approvedQuantity,
      })),
      cumulativeApprovedCost: params.summary.totalCumulativeApprovedCostRial,
      remainingProjectBudget: params.summary.remainingProjectBudgetRial,
      statementCalculatedAmount: params.summary.totalCumulativeApprovedCostRial,
    },
    history: [
      {
        id: generateId('sup_h'),
        timestamp: now,
        action: 'تأیید نهایی ناظر',
        summary: `تأیید نهایی صورت‌وضعیت محاسبه‌شده توسط «${cleanName}»${params.note ? ` — ${String(params.note).trim()}` : ''} (تأیید ناظر به معنی تأیید مالی یا پرداخت نیست).`,
      },
    ],
  };

  const existing = params.ledger.supervisorApprovals ?? [];
  return {
    ok: true,
    approval,
    nextLedger: {
      ...params.ledger,
      supervisorApprovals: [approval, ...existing],
      updatedAt: now,
    },
  };
}

/**
 * Revokes supervisor approval (returns status to 'در انتظار تأیید نهایی ناظر') with mandatory reason
 * while preserving full prior history.
 */
export function revokeSupervisorStatementApproval(params: {
  ledger: ProjectCostControlLedger;
  projectId: string;
  actorName: string;
  reason: string;
  nowIso?: string;
}): { ok: boolean; error?: string; nextLedger: ProjectCostControlLedger } {
  const cleanReason = String(params.reason || '').trim();
  if (!cleanReason) {
    return {
      ok: false,
      error: 'ثبت دلیل لغو تأیید ناظر الزامی است.',
      nextLedger: params.ledger,
    };
  }
  const now = params.nowIso || new Date().toISOString();
  const existing = params.ledger.supervisorApprovals ?? [];
  const revocation: SupervisorStatementApproval = {
    id: generateId('sup_rev'),
    projectId: params.projectId,
    status: 'در انتظار تأیید نهایی ناظر',
    approvedBy: String(params.actorName || '').trim() || 'کاربر',
    approvedAt: now,
    note: cleanReason,
    snapshotTotals: existing[0]?.snapshotTotals ?? {
      approvedQuantityByUnit: [],
      cumulativeApprovedCost: 0,
      remainingProjectBudget: 0,
      statementCalculatedAmount: 0,
    },
    history: [
      {
        id: generateId('sup_h'),
        timestamp: now,
        action: 'برگشت به انتظار تأیید ناظر',
        summary: `دلیل: ${cleanReason}`,
      },
    ],
  };
  return {
    ok: true,
    nextLedger: {
      ...params.ledger,
      supervisorApprovals: [revocation, ...existing],
      updatedAt: now,
    },
  };
}
