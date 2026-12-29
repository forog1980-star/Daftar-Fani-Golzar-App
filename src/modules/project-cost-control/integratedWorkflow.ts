import {
  FinancialEvent,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../../types';
import { calculateProjectFinancialLedger } from '../../utils/financialLedger';
import { generateId, toPersianDigits } from '../../utils/format';
import {
  calculateExecutionReportAmount,
  calculateWorkOrderRowTotal,
  compareUnitRatesExact,
  computeProjectCostControlSummary,
  computeProjectExecutionSummary,
  computeProjectReviewLedgerRows,
  computeReviewDossierExpenseDocsTotal,
  computeWorkOrderAllocationForTopic,
  getEffectiveWorkOrderItemIds,
  getEffectiveWorkOrderStageIds,
  getEffectiveWorkOrderStatus,
} from './calculations';
import {
  computeProjectExpenseTotals,
  getUnifiedProjectExpenseDocs,
  ProjectExpenseTotalsSummary,
} from './expenseLedger';
import {
  ComputedIntegratedProjectWorkflowSummary,
  ComputedIntegratedWorkOrderStage,
  ComputedIntegratedWorkOrderSummary,
  ComputedWorkOrderRateVariance,
  CostControlItem,
  CostControlWorkOrder,
  EffectiveConsumptionStatus,
  ExecutionStageExpenseDoc,
  ExpenseOverlapClassification,
  ProjectCostControlLedger,
  ReviewDossierDocument,
  ReviewDossierHistoryEntry,
  SupervisorStatementApproval,
  SupervisorStatementApprovalStatus,
  WorkOrderExecutionReport,
  WorkOrderReviewDossier,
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
  stageUnitCost: number,
  quantity?: number
): ComputedWorkOrderRateVariance {
  const cmp = compareUnitRatesExact({
    baseRate: workOrder.unitCost,
    nextRate: stageUnitCost,
    quantity,
  });
  return {
    initialUnitCost: cmp.initialUnitCost,
    stageUnitCost: cmp.stageUnitCost,
    diffPerUnit: cmp.diffPerUnit,
    hasVariance: cmp.hasVariance,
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
  reportNumber?: string;
  quantity: number;
  unitCost: number;
  rateVarianceReason?: string;
  status?: WorkOrderExecutionReport['status'];
}): ExecutionStageValidationResult {
  const initialQty = safeNum(params.workOrder.quantity);
  const qty = safeNum(params.quantity);
  const unitCost = safeNum(params.unitCost);
  const rateVariance = computeWorkOrderRateVariance(params.workOrder, unitCost, qty);
  const computedAmount = calculateExecutionReportAmount(qty, unitCost);

  const otherReports = (params.existingReports ?? []).filter(
    (r) =>
      r &&
      r.workOrderId === params.workOrder.id &&
      r.projectId === params.workOrder.projectId &&
      r.id !== params.editingReportId
  );

  const normalizedReportNumber = String(params.reportNumber ?? '').trim().toLowerCase();
  if (normalizedReportNumber) {
    const duplicateReport = otherReports.find(
      (r) =>
        r.status !== 'ردشده' &&
        String(r.reportNumber ?? '').trim().toLowerCase() === normalizedReportNumber
    );
    if (duplicateReport) {
      const otherActiveQtyDup = otherReports
        .filter((r) => r.status !== 'برگشت برای اصلاح' && r.status !== 'ردشده')
        .reduce((sum, r) => sum + safeNum(r.quantity), 0);
      const remDup = initialQty - otherActiveQtyDup;
      return {
        valid: false,
        error: `شماره گزارش «${params.reportNumber?.trim()}» قبلاً برای این دستورکار ثبت شده است (جلوگیری از ثبت تکراری).`,
        remainingBefore: remDup,
        remainingAfter: remDup,
        rateVariance,
        computedAmount,
      };
    }
  }

  const otherActiveQty = otherReports
    .filter((r) => r.status !== 'برگشت برای اصلاح' && r.status !== 'ردشده')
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
  const seenProjectWoIds = new Set<string>();
  const projectWos = (ledger.workOrders ?? []).filter((w) => {
    if (!w || w.projectId !== project.id) return false;
    if (w.id) {
      if (seenProjectWoIds.has(w.id)) return false;
      seenProjectWoIds.add(w.id);
    }
    return true;
  });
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

  const unifiedExpenses = computeProjectExpenseTotals(ledger);
  let initialWorkOrdersCommitmentRial = 0;
  let totalCumulativeApprovedCostRial = 0;
  let totalPendingStageCostRial = 0;
  const totalExpenseDocsAmountRial = unifiedExpenses.totalActualExpenseRial;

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

    const seenStageExpenseDocIds = new Set<string>();
    const stages: ComputedIntegratedWorkOrderStage[] = woReports.map((r) => {
      const qty = safeNum(r.quantity);
      const rate = safeNum(r.unitCost);
      const amt = calculateExecutionReportAmount(qty, rate);
      for (const ed of r.expenseDocs ?? []) {
        if (ed && ed.id) seenStageExpenseDocIds.add(ed.id);
      }
      const expAmt = sumStageExpenseDocs(r.expenseDocs);
      const baseRate =
        r.workOrderInitialUnitCost !== undefined
          ? safeNum(r.workOrderInitialUnitCost)
          : initialUnitCost;
      const rateCmp = compareUnitRatesExact({
        baseRate,
        nextRate: rate,
        quantity: qty,
      });
      const variance: ComputedWorkOrderRateVariance = {
        initialUnitCost: rateCmp.initialUnitCost,
        stageUnitCost: rateCmp.stageUnitCost,
        diffPerUnit: rateCmp.diffPerUnit,
        hasVariance: rateCmp.hasVariance,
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

    // Include expense docs from review dossiers for this WO (deduplicated separately — never double-counts stage expense docs!)
    const woDossiers = projectDossiers.filter((d) => d.workOrderId === wo.id);
    let dossierExpenseDocsTotal = 0;
    let reviewedQuantityFromDossiers = 0;
    let acceptedQuantityFromDossiers = 0;
    let woStatementSubmitted = 0;
    let woStatementApproved = 0;
    let woConfirmedPaid = 0;

    const seenDossierDocIds = new Set<string>(seenStageExpenseDocIds);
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

    const expenseDocsTotal = unifiedExpenses.byWorkOrder[wo.id]?.totalAmountRial ?? 0;
    const remainingQuantity = initialQuantity - approvedQuantity;

    if (!isCanceled) {
      totalCumulativeApprovedCostRial += cumulativeStageCost;
      totalPendingStageCostRial += pendingStageCost;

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

  const effectiveConsumption = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: projectWos,
    executionReports: uniqueReports,
    unifiedExpenses,
  });

  const remainingProjectBudgetRial =
    initialBudgetRial - effectiveConsumption.effectiveConsumedCreditRial;
  const remainingBudgetAfterExpensesRial = initialBudgetRial - totalExpenseDocsAmountRial;
  const remainingBudgetAfterApprovedWorkRial =
    initialBudgetRial - totalCumulativeApprovedCostRial;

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
    unlinkedApprovedWorkRial: effectiveConsumption.unlinkedApprovedWorkRial,
    standaloneExpenseDocsRial: effectiveConsumption.independentExpensesRial,
    coveringExpenseDocsRial: effectiveConsumption.coveringExpensesRial,
    ambiguousExpenseDocsRial: effectiveConsumption.ambiguousExpensesRial,
    hasAmbiguousOverlap: effectiveConsumption.hasAmbiguousOverlap,
    effectiveConsumptionStatus: effectiveConsumption.consumptionStatus,
    definiteEffectiveConsumedCreditRial:
      effectiveConsumption.definiteEffectiveConsumedCreditRial,
    definiteRemainingBudgetRial: effectiveConsumption.hasAmbiguousOverlap
      ? null
      : remainingProjectBudgetRial,
    effectiveConsumedCreditRial: effectiveConsumption.effectiveConsumedCreditRial,
    minPossibleConsumedRial: effectiveConsumption.minPossibleConsumedRial,
    maxPossibleConsumedRial: effectiveConsumption.maxPossibleConsumedRial,
    hasMissingFinancialDocsForAcceptedWork:
      effectiveConsumption.hasMissingFinancialDocsForAcceptedWork,
    remainingProjectBudgetRial,
    remainingBudgetAfterExpensesRial,
    remainingBudgetAfterApprovedWorkRial,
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

export interface ClassifiedExpenseDocOverlap {
  category:
    | 'voided'
    | 'covers-approved-work'
    | 'independent'
    | 'partial-overlap'
    | 'unknown';
  amountRial: number;
  coveringAmountRial: number;
  independentAmountRial: number;
  ambiguousAmountRial: number;
  reason: string;
}

/**
 * Single authoritative classifier for how an expense document relates to approved execution work.
 * NEVER guesses with `max()` or blind addition when overlap is unknown.
 */
export function classifyExpenseDocOverlap(params: {
  status: 'فعال' | 'باطل‌شده';
  amount: number;
  workOrderId?: string;
  overlapClassification?: ExpenseOverlapClassification;
  coveredWorkAmountRial?: number;
  isLinkedToActiveWorkOrder: boolean;
  workOrderHasApprovedWork: boolean;
}): ClassifiedExpenseDocOverlap {
  const amountRial = Math.max(0, safeNum(params.amount));
  if (params.status === 'باطل‌شده' || amountRial <= 0) {
    return {
      category: 'voided',
      amountRial: 0,
      coveringAmountRial: 0,
      independentAmountRial: 0,
      ambiguousAmountRial: 0,
      reason: 'سند باطل‌شده یا با مبلغ صفر — در مصرف مؤثر محاسبه نمی‌شود.',
    };
  }

  const explicit = params.overlapClassification;
  if (explicit === 'covers-approved-work') {
    return {
      category: 'covers-approved-work',
      amountRial,
      coveringAmountRial: amountRial,
      independentAmountRial: 0,
      ambiguousAmountRial: 0,
      reason: 'هم‌پوشان کامل با کارکرد تأییدشده — دوباره به مصرف اضافه نمی‌شود.',
    };
  }
  if (explicit === 'independent') {
    return {
      category: 'independent',
      amountRial,
      coveringAmountRial: 0,
      independentAmountRial: amountRial,
      ambiguousAmountRial: 0,
      reason: 'هزینه مستقل — به کارکرد تأییدشده اضافه می‌شود.',
    };
  }
  if (explicit === 'partial-overlap') {
    const cov = params.coveredWorkAmountRial;
    if (cov !== undefined && Number.isFinite(cov) && cov >= 0 && cov <= amountRial) {
      const covering = Math.round(cov);
      const independent = amountRial - covering;
      return {
        category: 'partial-overlap',
        amountRial,
        coveringAmountRial: covering,
        independentAmountRial: independent,
        ambiguousAmountRial: 0,
        reason: 'هم‌پوشانی جزئی مشخص‌شده — فقط بخش مستقل به مصرف اضافه می‌شود.',
      };
    }
    return {
      category: 'unknown',
      amountRial,
      coveringAmountRial: 0,
      independentAmountRial: 0,
      ambiguousAmountRial: amountRial,
      reason: 'تفکیک مبلغ هم‌پوشان در حالت جزئی نامعتبر یا ناقص است — نیازمند بررسی دستی.',
    };
  }
  if (explicit === 'unknown') {
    return {
      category: 'unknown',
      amountRial,
      coveringAmountRial: 0,
      independentAmountRial: 0,
      ambiguousAmountRial: amountRial,
      reason: 'ارتباط هم‌پوشانی این سند با کارکرد نامشخص ثبت شده است — نیازمند بررسی دستی.',
    };
  }

  // Legacy / unclassified documents: infer ONLY when zero ambiguity exists!
  if (!params.isLinkedToActiveWorkOrder) {
    return {
      category: 'independent',
      amountRial,
      coveringAmountRial: 0,
      independentAmountRial: amountRial,
      ambiguousAmountRial: 0,
      reason: 'سند مستقل (بدون اتصال به دستورکار فعال) — به مصرف اضافه می‌شود.',
    };
  }
  if (!params.workOrderHasApprovedWork) {
    return {
      category: 'independent',
      amountRial,
      coveringAmountRial: 0,
      independentAmountRial: amountRial,
      ambiguousAmountRial: 0,
      reason: 'دستورکار فاقد کارکرد تأییدشده است — هم‌پوشانی وجود ندارد و هزینه مستقل محسوب می‌شود.',
    };
  }

  return {
    category: 'unknown',
    amountRial,
    coveringAmountRial: 0,
    independentAmountRial: 0,
    ambiguousAmountRial: amountRial,
    reason:
      'هم کارکرد تأییدشده و هم سند هزینه متصل بدون برچسب هم‌پوشانی وجود دارد — مصرف نهایی قطعی نیست و نیازمند بررسی دستی است.',
  };
}

export interface EffectiveProjectConsumptionBreakdown {
  totalApprovedWorkRial: number;
  totalActiveExpensesRial: number;
  activeWoLinkedExpensesRial: number;
  coveringExpensesRial: number;
  independentExpensesRial: number;
  unlinkedExpensesRial: number;
  unlinkedApprovedWorkRial: number;
  ambiguousExpensesRial: number;
  excessCoveringExpensesRial: number;
  hasAmbiguousOverlap: boolean;
  consumptionStatus: EffectiveConsumptionStatus;
  /** Confirmed base consumption = approvedWork + guaranteed/explicitly independent expenses (NO max() guessing!) */
  effectiveConsumedCreditRial: number;
  /** Definite final effective consumed credit — strictly null when overlap is ambiguous */
  definiteEffectiveConsumedCreditRial: number | null;
  /** Lower bound if every ambiguous doc turns out 100% overlapping with approved work */
  minPossibleConsumedRial: number;
  /** Upper bound if every ambiguous doc turns out 100% independent */
  maxPossibleConsumedRial: number;
  hasMissingFinancialDocsForAcceptedWork: boolean;
  manualReviewDocsCount: number;
  voidedDocsCount: number;
  deduplicatedDocsCount: number;
  byWorkOrder: Record<
    string,
    {
      approvedWorkRial: number;
      linkedExpensesRial: number;
      coveringExpensesRial: number;
      independentExpensesRial: number;
      ambiguousExpensesRial: number;
      excessCoveringExpensesRial: number;
      uncoveredApprovedWorkRial: number;
      hasAmbiguousOverlap: boolean;
      effectiveConsumedRial: number;
      definiteEffectiveConsumedRial: number | null;
    }
  >;
}

/**
 * Single authoritative formula for effective project credit consumption:
 *   1. Approved technical work ('تأیید فنی') is counted ONCE by unique report ID.
 *   2. Covering expense docs ('covers-approved-work' or covered slice of 'partial-overlap')
 *      are NEVER added on top of approved work.
 *   3. Independent expense docs (standalone, topic-only, canceled WO, legacy on WO with 0 approved work,
 *      'independent', or uncovered slice of 'partial-overlap') ALWAYS add cleanly.
 *   4. Voided docs are excluded; duplicate IDs are deduplicated by `computeProjectExpenseTotals`.
 *   5. Ambiguous/unknown overlap docs (or covering amount exceeding approved work) are NEVER
 *      hidden with `max()` or blind addition — `consumptionStatus = 'needs-review'` and
 *      `definiteEffectiveConsumedCreditRial = null` while exposing exact `[min..max]` bounds.
 */
export function computeEffectiveProjectConsumption(params: {
  projectId: string;
  workOrders: CostControlWorkOrder[];
  executionReports: WorkOrderExecutionReport[];
  unifiedExpenses: ProjectExpenseTotalsSummary;
}): EffectiveProjectConsumptionBreakdown {
  const seenWoIds = new Set<string>();
  const activeWorkOrders = (params.workOrders ?? []).filter((wo) => {
    if (!wo || !wo.id || wo.projectId !== params.projectId) return false;
    if (getEffectiveWorkOrderStatus(wo) === 'لغوشده') return false;
    if (seenWoIds.has(wo.id)) return false;
    seenWoIds.add(wo.id);
    return true;
  });
  const activeWoIds = new Set(activeWorkOrders.map((wo) => wo.id));

  // Deduplicate execution reports by ID (same guard as workflow/metrics engines)
  const approvedWorkByWo = new Map<string, number>();
  const seenReportIds = new Set<string>();
  let totalApprovedWorkRial = 0;

  for (const r of params.executionReports ?? []) {
    if (!r || !r.id || r.projectId !== params.projectId || seenReportIds.has(r.id)) continue;
    seenReportIds.add(r.id);
    if (r.status !== 'تأیید فنی') continue;
    if (!activeWoIds.has(r.workOrderId)) continue;
    const amt = calculateExecutionReportAmount(r.quantity, r.unitCost);
    totalApprovedWorkRial += amt;
    approvedWorkByWo.set(r.workOrderId, (approvedWorkByWo.get(r.workOrderId) ?? 0) + amt);
  }

  const woBuckets = new Map<
    string,
    { linked: number; covering: number; independent: number; ambiguous: number }
  >();
  let totalActiveExpensesRial = 0;
  let activeWoLinkedExpensesRial = 0;
  let standaloneCoveringRial = 0;
  let standaloneIndependentRial = 0;
  let standaloneAmbiguousRial = 0;

  for (const doc of params.unifiedExpenses.docs ?? []) {
    if (!doc || doc.projectId !== params.projectId || doc.status !== 'فعال') continue;
    const amt = Math.max(0, safeNum(doc.amount));
    if (amt <= 0) continue;
    totalActiveExpensesRial += amt;

    const isLinkedToActiveWo = Boolean(doc.workOrderId && activeWoIds.has(doc.workOrderId));
    const woHasApprovedWork = isLinkedToActiveWo
      ? (approvedWorkByWo.get(doc.workOrderId!) ?? 0) > 0
      : false;

    const cls = classifyExpenseDocOverlap({
      status: doc.status,
      amount: amt,
      workOrderId: doc.workOrderId,
      overlapClassification: doc.overlapClassification,
      coveredWorkAmountRial: doc.coveredWorkAmountRial,
      isLinkedToActiveWorkOrder: isLinkedToActiveWo,
      workOrderHasApprovedWork: woHasApprovedWork,
    });

    if (isLinkedToActiveWo && doc.workOrderId) {
      activeWoLinkedExpensesRial += amt;
      const b = woBuckets.get(doc.workOrderId) ?? {
        linked: 0,
        covering: 0,
        independent: 0,
        ambiguous: 0,
      };
      b.linked += amt;
      b.covering += cls.coveringAmountRial;
      b.independent += cls.independentAmountRial;
      b.ambiguous += cls.ambiguousAmountRial;
      woBuckets.set(doc.workOrderId, b);
    } else {
      standaloneCoveringRial += cls.coveringAmountRial;
      standaloneIndependentRial += cls.independentAmountRial;
      standaloneAmbiguousRial += cls.ambiguousAmountRial;
    }
  }

  let totalCoveringWoRial = 0;
  let totalIndependentWoRial = 0;
  let totalAmbiguousWoRial = 0;
  let totalExcessCoveringRial = 0;
  let unlinkedApprovedWorkRial = 0;
  let sumEffectiveWoRial = 0;
  const byWorkOrder: EffectiveProjectConsumptionBreakdown['byWorkOrder'] = {};

  for (const wo of activeWorkOrders) {
    const approvedWorkRial = Math.max(0, safeNum(approvedWorkByWo.get(wo.id) ?? 0));
    const b = woBuckets.get(wo.id) ?? { linked: 0, covering: 0, independent: 0, ambiguous: 0 };
    const excessCoveringExpensesRial = Math.max(0, b.covering - approvedWorkRial);
    const uncoveredApprovedWorkRial = Math.max(0, approvedWorkRial - b.covering);
    const woAmbiguous = b.ambiguous + excessCoveringExpensesRial;
    const woHasAmbiguousOverlap = woAmbiguous > 0;
    const effectiveConsumedRial = approvedWorkRial + b.independent;

    totalCoveringWoRial += b.covering;
    totalIndependentWoRial += b.independent;
    totalAmbiguousWoRial += b.ambiguous;
    totalExcessCoveringRial += excessCoveringExpensesRial;
    unlinkedApprovedWorkRial += uncoveredApprovedWorkRial;
    sumEffectiveWoRial += effectiveConsumedRial;

    byWorkOrder[wo.id] = {
      approvedWorkRial,
      linkedExpensesRial: b.linked,
      coveringExpensesRial: b.covering,
      independentExpensesRial: b.independent,
      ambiguousExpensesRial: b.ambiguous,
      excessCoveringExpensesRial,
      uncoveredApprovedWorkRial,
      hasAmbiguousOverlap: woHasAmbiguousOverlap,
      effectiveConsumedRial,
      definiteEffectiveConsumedRial: woHasAmbiguousOverlap ? null : effectiveConsumedRial,
    };
  }

  // Fallback compatibility when a caller passes summary totals without docs array
  if ((params.unifiedExpenses.docs ?? []).length === 0 && safeNum(params.unifiedExpenses.totalActualExpenseRial) > 0) {
    const rawTotal = Math.max(0, safeNum(params.unifiedExpenses.totalActualExpenseRial));
    totalActiveExpensesRial = rawTotal;
    standaloneIndependentRial = rawTotal;
  }

  const coveringExpensesRial = totalCoveringWoRial + standaloneCoveringRial;
  const independentExpensesRial = totalIndependentWoRial + standaloneIndependentRial;
  const ambiguousExpensesRial =
    totalAmbiguousWoRial + standaloneAmbiguousRial + totalExcessCoveringRial;
  const unlinkedExpensesRial = independentExpensesRial;
  const hasAmbiguousOverlap = ambiguousExpensesRial > 0;
  const effectiveConsumedCreditRial = sumEffectiveWoRial + standaloneIndependentRial;
  const consumptionStatus: EffectiveConsumptionStatus = hasAmbiguousOverlap
    ? 'needs-review'
    : 'confirmed';

  return {
    totalApprovedWorkRial,
    totalActiveExpensesRial,
    activeWoLinkedExpensesRial,
    coveringExpensesRial,
    independentExpensesRial,
    unlinkedExpensesRial,
    unlinkedApprovedWorkRial,
    ambiguousExpensesRial,
    excessCoveringExpensesRial: totalExcessCoveringRial,
    hasAmbiguousOverlap,
    consumptionStatus,
    effectiveConsumedCreditRial,
    definiteEffectiveConsumedCreditRial: hasAmbiguousOverlap ? null : effectiveConsumedCreditRial,
    minPossibleConsumedRial: effectiveConsumedCreditRial,
    maxPossibleConsumedRial: effectiveConsumedCreditRial + ambiguousExpensesRial,
    hasMissingFinancialDocsForAcceptedWork:
      totalApprovedWorkRial > 0 && totalActiveExpensesRial === 0,
    manualReviewDocsCount: safeNum(params.unifiedExpenses.manualReviewDocsCount),
    voidedDocsCount: safeNum(params.unifiedExpenses.voidedDocsCount),
    deduplicatedDocsCount: safeNum(params.unifiedExpenses.deduplicatedDocsCount),
    byWorkOrder,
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

export const AUTO_EXECUTION_DOSSIER_PREFIX = 'rdos_auto_';

export function isAutoSyncedExecutionDossier(
  dossier: Pick<WorkOrderReviewDossier, 'id'> | null | undefined
): boolean {
  return Boolean(dossier?.id && dossier.id.startsWith(AUTO_EXECUTION_DOSSIER_PREFIX));
}

function mapStageExpenseKindToDossierKind(
  kind: ExecutionStageExpenseDoc['kind']
): ReviewDossierDocument['kind'] {
  switch (kind) {
    case 'فاکتور':
      return 'فاکتور';
    default:
      return 'سند هزینه';
  }
}

/**
 * Automatically and idempotently synchronizes technical-approved execution stages
 * (`WorkOrderExecutionReport` with `status === 'تأیید فنی'`) into the Work Order's
 * General Ledger review record (`rdos_auto_<workOrderId>`).
 *
 * Strict Invariants:
 * 1. NEVER creates, modifies, or deletes any legacy/manual dossier (e.g. `RD-TF-2026-21-001` or `_r1`).
 * 2. NEVER double-counts execution reports already covered by a finalized/closed manual dossier.
 * 3. NEVER auto-creates any `ProgressStatement` or `PaymentRecord` (submitted/approved/paid stay 0).
 * 4. Supervisor Final Approval (`supervisorApprovals` & `supervisorApproval`) remains completely independent.
 * 5. Removing or returning/rejecting all approved stages cleanly removes only `rdos_auto_<workOrderId>`.
 */
export function syncExecutionReportsToReviewDossier(params: {
  ledger: ProjectCostControlLedger;
  workOrder: CostControlWorkOrder;
  projectTitle?: string;
  items?: CostControlItem[];
  nowIso?: string;
}): ProjectCostControlLedger {
  const { ledger, workOrder } = params;
  const now = params.nowIso || new Date().toISOString();
  const autoDossierId = `${AUTO_EXECUTION_DOSSIER_PREFIX}${workOrder.id}`;
  const currentDossiers = ledger.reviewDossiers ?? [];
  const existingAuto = currentDossiers.find((d) => d && d.id === autoDossierId);

  const manualDossiers = currentDossiers.filter(
    (d) =>
      d &&
      d.id !== autoDossierId &&
      d.projectId === workOrder.projectId &&
      d.workOrderId === workOrder.id
  );

  // Protect legacy / manually finalized dossiers: skip execution reports already linked in them
  const coveredReportIds = new Set<string>();
  for (const d of manualDossiers) {
    if ((d.status === 'نهایی‌شده' || d.status === 'بسته‌شده') && d.ledgerTransfer) {
      for (const rid of d.linkedExecutionReportIds ?? []) {
        if (rid) coveredReportIds.add(rid);
      }
      for (const doc of d.documents ?? []) {
        if (doc?.sourceRefType === 'execution-report' && doc.sourceRefId) {
          coveredReportIds.add(doc.sourceRefId);
        }
      }
    }
  }

  const seenReportIds = new Set<string>();
  const approvedReports = (ledger.executionReports ?? [])
    .filter((r) => {
      if (!r || !r.id || seenReportIds.has(r.id)) return false;
      if (r.projectId !== workOrder.projectId || r.workOrderId !== workOrder.id) return false;
      if (r.status !== 'تأیید فنی') return false;
      if (coveredReportIds.has(r.id)) return false;
      seenReportIds.add(r.id);
      return true;
    })
    .slice()
    .sort((a, b) => {
      const cmp = (a.reportDate || '').localeCompare(b.reportDate || '');
      return cmp !== 0 ? cmp : (a.createdAt || '').localeCompare(b.createdAt || '');
    });

  if (approvedReports.length === 0) {
    if (!existingAuto) return ledger;
    return {
      ...ledger,
      reviewDossiers: currentDossiers.filter((d) => d.id !== autoDossierId),
      updatedAt: now,
    };
  }

  const itemsList = params.items ?? ledger.items ?? [];
  const resolvedTopic = resolveTopicTitleById({
    workOrder,
    items: itemsList,
  });
  const effectiveItemIds = getEffectiveWorkOrderItemIds(workOrder);
  const effectiveStageIds = getEffectiveWorkOrderStageIds(workOrder);

  let totalQty = 0;
  let totalAmount = 0;
  let totalExpenseDocsAmount = 0;
  const seenExpenseDocIds = new Set<string>();
  const seenAttachmentIds = new Set<string>(workOrder.linkedAttachmentIds ?? []);
  const seenStageIds = new Set<string>(effectiveStageIds);
  const documents: ReviewDossierDocument[] = [];
  const startDates: string[] = [];
  const endDates: string[] = [];

  for (const rep of approvedReports) {
    const qty = safeNum(rep.quantity);
    const rate = safeNum(rep.unitCost);
    const amt = calculateExecutionReportAmount(qty, rate);
    totalQty += qty;
    totalAmount += amt;

    if (rep.periodStart) startDates.push(rep.periodStart);
    else if (rep.reportDate) startDates.push(rep.reportDate);
    if (rep.periodEnd) endDates.push(rep.periodEnd);
    else if (rep.reportDate) endDates.push(rep.reportDate);

    for (const sid of rep.linkedStageIds ?? []) {
      if (sid) seenStageIds.add(sid);
    }

    const hasReal = rep.hasRealExecutionReport !== false;
    documents.push({
      id: `rdoc_exec_${rep.id}`,
      kind: 'گزارش انجام کار',
      title: rep.periodLabel ? `${rep.reportNumber} (${rep.periodLabel})` : rep.reportNumber,
      documentNumber: rep.reportNumber,
      documentDate: rep.reportDate || now.slice(0, 10),
      executionDate: rep.reportDate || undefined,
      quantity: qty,
      unitPrice: rate,
      unit: rep.unit || workOrder.unit || 'عدد',
      amount: amt,
      description: rep.description || undefined,
      sourceRefType: hasReal ? 'execution-report' : 'manual',
      sourceRefId: hasReal ? rep.id : undefined,
      addedBy: rep.recordedBy || rep.recorderName || workOrder.responsibleName || 'دفتر فنی',
      addedAt: rep.createdAt || now,
    });

    for (const ed of rep.expenseDocs ?? []) {
      if (!ed || !ed.id || seenExpenseDocIds.has(ed.id)) continue;
      seenExpenseDocIds.add(ed.id);
      const edAmt = Math.max(0, safeNum(ed.amount));
      totalExpenseDocsAmount += edAmt;
      documents.push({
        id: ed.id,
        kind: mapStageExpenseKindToDossierKind(ed.kind),
        title: ed.title,
        documentNumber: ed.documentNumber || undefined,
        documentDate: ed.documentDate || rep.reportDate || now.slice(0, 10),
        executionDate: rep.reportDate || undefined,
        amount: edAmt,
        description: `سند هزینه ثبت‌شده در مرحله ${rep.reportNumber}`,
        sourceRefType: 'manual',
        addedBy: rep.recordedBy || rep.recorderName || 'دفتر فنی',
        addedAt: ed.addedAt || rep.createdAt || now,
      });
    }

    for (const attId of rep.linkedAttachmentIds ?? []) {
      if (!attId || seenAttachmentIds.has(attId)) continue;
      seenAttachmentIds.add(attId);
      documents.push({
        id: `rdoc_att_${attId}`,
        kind: 'پیوست',
        title: `پیوست مرحله ${rep.reportNumber}`,
        documentDate: rep.reportDate || now.slice(0, 10),
        executionDate: rep.reportDate || undefined,
        sourceRefType: 'app-attachment',
        sourceRefId: attId,
        addedBy: rep.recordedBy || rep.recorderName || 'دفتر فنی',
        addedAt: rep.createdAt || now,
      });
    }
  }

  startDates.sort();
  endDates.sort();
  const periodStart = startDates[0] || undefined;
  const periodEnd = endDates[endDates.length - 1] || undefined;

  const lastRep = approvedReports[approvedReports.length - 1];
  const unitLabel = lastRep.unit || workOrder.unit || 'عدد';
  const distinctRates = new Set(approvedReports.map((r) => safeNum(r.unitCost)));
  const effectiveUnitRate =
    distinctRates.size === 1
      ? safeNum(lastRep.unitCost)
      : totalQty > 0
        ? totalAmount / totalQty
        : safeNum(workOrder.unitCost);

  const periodLabel =
    approvedReports.length === 1
      ? lastRep.periodLabel || `مرحله ${lastRep.reportNumber}`
      : `${toPersianDigits(approvedReports.length)} مرحله تأیید فنی`;

  const revision = existingAuto?.revision ?? 1;
  const transferId = `ledger_tx_${autoDossierId}_r${revision}`;
  const responsibleName =
    lastRep.recordedBy ||
    lastRep.recorderName ||
    workOrder.responsibleName ||
    existingAuto?.responsibleName ||
    'دفتر فنی';
  const contractorName =
    lastRep.executorName || workOrder.executorName || existingAuto?.contractorName || '—';
  const woNum = workOrder.letterNumber || workOrder.internalNumber || workOrder.id;
  const caseNumber =
    existingAuto?.caseNumber ||
    `AUTO-${workOrder.internalNumber || workOrder.letterNumber || workOrder.id.slice(-6)}`;

  const syncHistoryEntry: ReviewDossierHistoryEntry = {
    id: existingAuto?.history?.[0]?.id || `rd_hist_auto_${workOrder.id}`,
    timestamp: now,
    actor: responsibleName,
    action: 'همگام‌سازی خودکار کارکرد و هزینه دستورکار',
    toStage: 7,
    toStatus: 'نهایی‌شده',
    summary: `${toPersianDigits(approvedReports.length)} مرحله تأیید فنی (${toPersianDigits(totalQty)} ${unitLabel} · ${toPersianDigits(totalAmount)} ریال) بدون نیاز به ورود مجدد در دفتر کل ثبت شد.`,
  };

  const priorNonAutoHistory = (existingAuto?.history ?? []).filter(
    (h) => h.id !== syncHistoryEntry.id
  );

  const syncedDossier: WorkOrderReviewDossier = {
    id: autoDossierId,
    caseNumber,
    projectId: workOrder.projectId,
    projectTitle: params.projectTitle || existingAuto?.projectTitle || '',
    workOrderId: workOrder.id,
    workOrderNumber: woNum,
    itemId: resolvedTopic.topicId || effectiveItemIds[0],
    linkedItemIds: effectiveItemIds,
    linkedStageIds: Array.from(seenStageIds),
    topicTitle: resolvedTopic.topicTitle,
    contractOrAmendmentRef: workOrder.linkedAmendmentId || existingAuto?.contractOrAmendmentRef,
    contractorName,
    responsibleName,
    createdDate: existingAuto?.createdDate || approvedReports[0].reportDate || now.slice(0, 10),
    periodStart,
    periodEnd,
    periodLabel,
    description:
      workOrder.title ||
      workOrder.occasion ||
      `کارکرد تجمعی خودکار دستورکار ${woNum}`,
    currentStage: 7,
    status: 'نهایی‌شده',
    revision,
    isAmendmentOpen: false,
    documents,
    linkedDocumentIds: [...(workOrder.linkedDocumentIds ?? [])],
    linkedStatementIds: [],
    linkedExecutionReportIds: approvedReports.map((r) => r.id),
    technical: {
      unit: unitLabel,
      reportedQuantity: totalQty,
      reviewedQuantity: totalQty,
      acceptedQuantity: totalQty,
      rejectedQuantity: 0,
      unitRate: effectiveUnitRate,
      computedReportedAmount: totalAmount,
      computedReviewedAmount: totalAmount,
      computedAcceptedAmount: totalAmount,
      computedRejectedAmount: 0,
      technicalOpinion: `تأیید فنی اولیه برای ${toPersianDigits(approvedReports.length)} مرحله اجرا در دستورکار ${woNum}`,
    },
    financial: {
      expenseDocsAmount: totalExpenseDocsAmount,
      reportedWorkAmount: totalAmount,
      reviewedWorkAmount: totalAmount,
      acceptedWorkAmount: totalAmount,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
      paymentOrderStatus: 'صادرنشده',
      technicalOfficeApproval: 'تأیید‌شده',
      supervisorApproval: existingAuto?.financial.supervisorApproval || 'در انتظار',
      financeApproval: existingAuto?.financial.financeApproval || 'در انتظار',
    },
    finalCheck: {
      documentsComplete: true,
      quantitiesAndAmountsReconciled: true,
      discrepanciesResolved: true,
      discrepancyNotes: '',
      financialReferralStatus: 'ارجاع‌نشده',
      finalTechnicalNote: 'همگام‌سازی خودکار از مراحل اجرای دستورکار بدون ایجاد پرداخت خودکار',
    },
    ledgerTransfer: {
      transferId,
      revision,
      transferredAt: existingAuto?.ledgerTransfer?.transferredAt || now,
      transferredBy: responsibleName,
      reviewedQuantity: totalQty,
      acceptedQuantity: totalQty,
      rejectedQuantity: 0,
      unit: unitLabel,
      expenseDocsAmount: totalExpenseDocsAmount,
      reportedWorkAmount: totalAmount,
      reviewedWorkAmount: totalAmount,
      acceptedWorkAmount: totalAmount,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
    previousTransfers: existingAuto?.previousTransfers,
    history: [syncHistoryEntry, ...priorNonAutoHistory].slice(0, 30),
    createdAt: existingAuto?.createdAt || now,
    updatedAt: now,
  };

  const nextDossiers = existingAuto
    ? currentDossiers.map((d) => (d.id === autoDossierId ? syncedDossier : d))
    : [syncedDossier, ...currentDossiers];

  return {
    ...ledger,
    reviewDossiers: nextDossiers,
    updatedAt: now,
  };
}

export interface TopicActualConsumptionItem {
  itemId: string;
  title: string;
  trackingMode: CostControlItem['trackingMode'];
  unitLabel: string;
  initialQuantity: number;
  committedQuantity: number;
  recordedQuantity: number;
  approvedQuantity: number;
  remainingQuantity: number;
  initialVsCommittedQtyDiff: number;
  qtyConsumedPercent: number | null;
  qtyRemainingPercent: number | null;
  initialTotalCost: number;
  committedTotalCost: number;
  recordedAmount: number;
  approvedAmount: number;
  expenseDocsAmountRial: number;
  expenseDocsCount: number;
  standaloneExpenseDocsRial: number;
  coveringExpenseDocsRial?: number;
  unambiguousExpenseOnlyWoRial: number;
  ambiguousWoExpensesRial: number;
  needsOverlapReview: boolean;
  overlapReviewReason?: string;
  consumptionStatus?: EffectiveConsumptionStatus;
  definiteEffectiveConsumedAmountRial?: number | null;
  definiteRemainingAmountRial?: number | null;
  minPossibleConsumedRial?: number;
  maxPossibleConsumedRial?: number;
  /**
   * Confirmed effective consumed amount for this topic (using shared `classifyExpenseDocOverlap`):
   * - Approved work is counted once.
   * - Covering docs ('covers-approved-work' or covered slice of 'partial-overlap') are NOT added again.
   * - Independent docs (standalone, topic-only, canceled WO, legacy on WO with 0 approved work,
   *   'independent', or uncovered slice of 'partial-overlap') are added cleanly.
   * - Ambiguous/unknown overlap docs are NEVER guessed with `max()` — flagged `needsOverlapReview = true`
   *   and `definiteEffectiveConsumedAmountRial = null`.
   */
  effectiveConsumedAmountRial: number;
  remainingAmountAfterApprovedRial: number;
  remainingAmountAfterEffectiveRial: number;
  costConsumedPercent: number | null;
  costRemainingPercent: number | null;
  initialVsCommittedCostDiff: number;
  activeWorkOrdersCount: number;
}

export interface TopicActualUnitSummary {
  unit: string;
  itemsCount: number;
  initialQuantity: number;
  committedQuantity: number;
  recordedQuantity: number;
  approvedQuantity: number;
  remainingQuantity: number;
  initialVsCommittedQtyDiff: number;
  consumedPercent: number | null;
  remainingPercent: number | null;
}

export interface TopicActualConsumptionSummary {
  projectId: string;
  topics: TopicActualConsumptionItem[];
  byTopicId: Record<string, TopicActualConsumptionItem>;
  unitSummaries: TopicActualUnitSummary[];
  isSingleQuantityUnit: boolean;
  hasHeterogeneousUnits: boolean;
  totalInitialCost: number;
  totalCommittedCost: number;
  totalRecordedAmount: number;
  totalApprovedAmount: number;
  totalExpenseDocsAmountRial: number;
  totalEffectiveConsumedAmountRial: number;
  totalRemainingAfterApprovedRial: number;
  totalRemainingAfterEffectiveRial: number;
  costConsumedPercent: number | null;
  costRemainingPercent: number | null;
  anyNeedsOverlapReview: boolean;
  ambiguousTopicsCount: number;
  totalAmbiguousExpensesRial?: number;
  definiteTotalEffectiveConsumedAmountRial?: number | null;
  definiteTotalRemainingAmountRial?: number | null;
}

function safeTopicPercent(part: number, whole: number): number | null {
  if (!(whole > 0)) return null;
  const raw = (part * 100) / whole;
  return Number.isFinite(raw) ? Math.round(raw * 1e6) / 1e6 : null;
}

/**
 * Single authoritative source of truth for Topic quantity & financial consumption
 * used by Dashboard donut charts, Topics Register, and reconciliation tests.
 *
 * Strictly separates:
 * 1. Topic initial baseline (`initialQuantity`, `initialTotalCost`)
 * 2. Active work order commitments (`committedQuantity`, `committedTotalCost`)
 * 3. Unique technically approved execution work (`approvedQuantity`, `approvedAmount`)
 * 4. Active actual expense documents (`expenseDocsAmountRial`)
 *
 * Guarantees:
 * - Zero double-counting of duplicate report IDs or duplicate work order IDs.
 * - Multi-topic work orders allocate quantities & amounts using `computeWorkOrderAllocationForTopic`.
 * - Heterogeneous units are strictly grouped separately and NEVER summed together.
 * - Never fabricates fake expense documents from approved work.
 * - Never silently hides ambiguous overlap between approved work and WO-linked expense docs.
 */
export function computeTopicActualConsumptionSummary(
  projectId: string,
  ledger: ProjectCostControlLedger
): TopicActualConsumptionSummary {
  const safeLedger: ProjectCostControlLedger = {
    ...ledger,
    projectId,
  };
  const costSummary = computeProjectCostControlSummary(
    projectId,
    safeLedger.items ?? [],
    safeLedger.workOrders ?? []
  );
  const execSummary = computeProjectExecutionSummary(
    projectId,
    safeLedger.items ?? [],
    safeLedger.workOrders ?? [],
    safeLedger.executionReports ?? []
  );
  const expenseTotals = computeProjectExpenseTotals(safeLedger);
  const unifiedDocs = getUnifiedProjectExpenseDocs(safeLedger);

  const validItemIds = new Set(
    (safeLedger.items ?? []).filter((i) => i && i.projectId === projectId).map((i) => i.id)
  );
  const activeWorkOrdersById = new Map<string, CostControlWorkOrder>();
  for (const wo of safeLedger.workOrders ?? []) {
    if (!wo || !wo.id || wo.projectId !== projectId) continue;
    if (getEffectiveWorkOrderStatus(wo) === 'لغوشده') continue;
    if (!activeWorkOrdersById.has(wo.id)) activeWorkOrdersById.set(wo.id, wo);
  }

  // Use the exact same classifier as computeEffectiveProjectConsumption for topic parity
  const standaloneExpenseByTopic = new Map<string, number>();
  const standaloneCountByTopic = new Map<string, number>();
  const canceledWoExpenseByTopic = new Map<string, number>();
  const canceledWoCountByTopic = new Map<string, number>();
  const woLinkedClassifiedByWo = new Map<
    string,
    { amount: number; count: number; covering: number; independent: number; ambiguous: number }
  >();

  for (const doc of unifiedDocs) {
    if (!doc || doc.status !== 'فعال' || doc.projectId !== projectId) continue;
    const amt = Math.max(0, safeNum(doc.amount));
    if (amt <= 0) continue;

    const isLinkedToActiveWo = Boolean(doc.workOrderId && activeWorkOrdersById.has(doc.workOrderId));
    const woHasApprovedWork = isLinkedToActiveWo
      ? (execSummary.byWorkOrder[doc.workOrderId!]?.approvedAmount ?? 0) > 0
      : false;

    const cls = classifyExpenseDocOverlap({
      status: doc.status,
      amount: amt,
      workOrderId: doc.workOrderId,
      overlapClassification: doc.overlapClassification,
      coveredWorkAmountRial: doc.coveredWorkAmountRial,
      isLinkedToActiveWorkOrder: isLinkedToActiveWo,
      workOrderHasApprovedWork: woHasApprovedWork,
    });

    if (isLinkedToActiveWo && doc.workOrderId) {
      const prev = woLinkedClassifiedByWo.get(doc.workOrderId) ?? {
        amount: 0,
        count: 0,
        covering: 0,
        independent: 0,
        ambiguous: 0,
      };
      prev.amount += amt;
      prev.count += 1;
      prev.covering += cls.coveringAmountRial;
      prev.independent += cls.independentAmountRial;
      prev.ambiguous += cls.ambiguousAmountRial;
      woLinkedClassifiedByWo.set(doc.workOrderId, prev);
    } else if (doc.itemId && validItemIds.has(doc.itemId)) {
      if (doc.workOrderId && !activeWorkOrdersById.has(doc.workOrderId)) {
        canceledWoExpenseByTopic.set(
          doc.itemId,
          (canceledWoExpenseByTopic.get(doc.itemId) ?? 0) + cls.independentAmountRial
        );
        canceledWoCountByTopic.set(
          doc.itemId,
          (canceledWoCountByTopic.get(doc.itemId) ?? 0) + 1
        );
      } else {
        standaloneExpenseByTopic.set(
          doc.itemId,
          (standaloneExpenseByTopic.get(doc.itemId) ?? 0) + cls.independentAmountRial
        );
        standaloneCountByTopic.set(
          doc.itemId,
          (standaloneCountByTopic.get(doc.itemId) ?? 0) + 1
        );
      }
    }
  }

  // Aggregate per-topic execution & commitment metrics ONLY over active (non-archived) topics
  const topics: TopicActualConsumptionItem[] = [];
  const byTopicId: Record<string, TopicActualConsumptionItem> = {};

  for (const m of costSummary.activeMetrics) {
    const tid = m.item.id;
    const tExec = execSummary.byTopic[tid] ?? {
      recordedAmount: 0,
      approvedAmount: 0,
      recordedQuantity: 0,
      approvedQuantity: 0,
      linkedStatementIds: [],
    };

    const standaloneExpenseDocsRial =
      (standaloneExpenseByTopic.get(tid) ?? 0) + (canceledWoExpenseByTopic.get(tid) ?? 0);
    let expenseDocsCount =
      (standaloneCountByTopic.get(tid) ?? 0) + (canceledWoCountByTopic.get(tid) ?? 0);
    let woAllocatedExpenseRial = 0;
    let coveringExpenseDocsRial = 0;
    let unambiguousExpenseOnlyWoRial = 0;
    let ambiguousWoExpensesRial = 0;
    let needsOverlapReview = false;
    let activeWorkOrdersCount = 0;

    // Inspect each unique active WO allocated to this topic using unified overlap classification
    for (const wo of activeWorkOrdersById.values()) {
      const linkedItems = getEffectiveWorkOrderItemIds(wo).filter((id) => validItemIds.has(id));
      if (!linkedItems.includes(tid)) continue;
      activeWorkOrdersCount += 1;

      const alloc = computeWorkOrderAllocationForTopic(wo, tid, validItemIds);
      const woInitialAmt = calculateWorkOrderRowTotal(wo.quantity, wo.unitCost);
      const ratio =
        woInitialAmt > 0 ? alloc.allocatedCost / woInitialAmt : alloc.sharePercent / 100;
      const woExec = execSummary.byWorkOrder[wo.id];
      const woApprovedForTopic = (woExec?.approvedAmount ?? 0) * ratio;
      const woExpInfo = woLinkedClassifiedByWo.get(wo.id);

      if (woExpInfo && woExpInfo.amount > 0) {
        woAllocatedExpenseRial += woExpInfo.amount * ratio;
        coveringExpenseDocsRial += woExpInfo.covering * ratio;
        unambiguousExpenseOnlyWoRial += woExpInfo.independent * ratio;
        ambiguousWoExpensesRial += woExpInfo.ambiguous * ratio;
        expenseDocsCount += woExpInfo.count;
        const excessCov = Math.max(0, woExpInfo.covering * ratio - woApprovedForTopic);
        if (woExpInfo.ambiguous > 0 || excessCov > 0.5) {
          needsOverlapReview = true;
          ambiguousWoExpensesRial += excessCov;
        }
      }
    }

    const expenseDocsAmountRial = standaloneExpenseDocsRial + woAllocatedExpenseRial;
    const rawTotalTopicDocsEntry = expenseTotals.byTopic[tid];
    const finalDocsCount =
      expenseDocsCount > 0 ? expenseDocsCount : rawTotalTopicDocsEntry?.docsCount ?? 0;

    const approvedAmount = Math.max(0, safeNum(tExec.approvedAmount));
    const recordedAmount = Math.max(0, safeNum(tExec.recordedAmount));
    const approvedQuantity = safeNum(tExec.approvedQuantity);
    const recordedQuantity = safeNum(tExec.recordedQuantity);

    const effectiveConsumedAmountRial =
      approvedAmount + standaloneExpenseDocsRial + unambiguousExpenseOnlyWoRial;
    const remainingQuantity = m.initialQuantity - approvedQuantity;
    const remainingAmountAfterApprovedRial = m.initialTotalCost - approvedAmount;
    const remainingAmountAfterEffectiveRial = m.initialTotalCost - effectiveConsumedAmountRial;
    const isQtyTracked = m.trackingMode === 'quantity';

    const overlapReviewReason = needsOverlapReview
      ? 'در یکی از دستورکارهای این موضوع هم کارکرد تأییدشده و هم سند هزینه متصل با هم‌پوشانی نامشخص (یا مبلغ پوشش‌دهنده بیشتر از کارکرد تأییدشده) ثبت شده است؛ مصرف نهایی قطعی نیست و نیازمند بررسی دستی است.'
      : undefined;

    const itemResult: TopicActualConsumptionItem = {
      itemId: tid,
      title: m.item.title,
      trackingMode: m.trackingMode,
      unitLabel: m.unitLabel,
      initialQuantity: m.initialQuantity,
      committedQuantity: m.consumedQuantity,
      recordedQuantity,
      approvedQuantity,
      remainingQuantity,
      initialVsCommittedQtyDiff: m.initialQuantity - m.consumedQuantity,
      qtyConsumedPercent: isQtyTracked ? safeTopicPercent(approvedQuantity, m.initialQuantity) : null,
      qtyRemainingPercent: isQtyTracked
        ? safeTopicPercent(remainingQuantity, m.initialQuantity)
        : null,
      initialTotalCost: m.initialTotalCost,
      committedTotalCost: m.consumedTotalCost,
      recordedAmount,
      approvedAmount,
      expenseDocsAmountRial,
      expenseDocsCount: finalDocsCount,
      standaloneExpenseDocsRial,
      coveringExpenseDocsRial,
      unambiguousExpenseOnlyWoRial,
      ambiguousWoExpensesRial,
      needsOverlapReview,
      overlapReviewReason,
      consumptionStatus: needsOverlapReview ? 'needs-review' : 'confirmed',
      definiteEffectiveConsumedAmountRial: needsOverlapReview ? null : effectiveConsumedAmountRial,
      definiteRemainingAmountRial: needsOverlapReview ? null : remainingAmountAfterEffectiveRial,
      minPossibleConsumedRial: effectiveConsumedAmountRial,
      maxPossibleConsumedRial: effectiveConsumedAmountRial + ambiguousWoExpensesRial,
      effectiveConsumedAmountRial,
      remainingAmountAfterApprovedRial,
      remainingAmountAfterEffectiveRial,
      costConsumedPercent: safeTopicPercent(effectiveConsumedAmountRial, m.initialTotalCost),
      costRemainingPercent: safeTopicPercent(remainingAmountAfterEffectiveRial, m.initialTotalCost),
      initialVsCommittedCostDiff: m.initialTotalCost - m.consumedTotalCost,
      activeWorkOrdersCount,
    };

    topics.push(itemResult);
    byTopicId[tid] = itemResult;
  }

  // Strictly group quantities by unit so heterogeneous units are NEVER combined
  const unitMap = new Map<
    string,
    { itemsCount: number; init: number; committed: number; recorded: number; approved: number; rem: number }
  >();
  for (const t of topics) {
    if (t.trackingMode !== 'quantity') continue;
    const key = t.unitLabel || 'عدد';
    const prev = unitMap.get(key) ?? {
      itemsCount: 0,
      init: 0,
      committed: 0,
      recorded: 0,
      approved: 0,
      rem: 0,
    };
    prev.itemsCount += 1;
    prev.init += t.initialQuantity;
    prev.committed += t.committedQuantity;
    prev.recorded += t.recordedQuantity;
    prev.approved += t.approvedQuantity;
    prev.rem += t.remainingQuantity;
    unitMap.set(key, prev);
  }

  const unitSummaries: TopicActualUnitSummary[] = Array.from(unitMap.entries()).map(
    ([unit, v]) => ({
      unit,
      itemsCount: v.itemsCount,
      initialQuantity: v.init,
      committedQuantity: v.committed,
      recordedQuantity: v.recorded,
      approvedQuantity: v.approved,
      remainingQuantity: v.rem,
      initialVsCommittedQtyDiff: v.init - v.committed,
      consumedPercent: safeTopicPercent(v.approved, v.init),
      remainingPercent: safeTopicPercent(v.rem, v.init),
    })
  );

  const totalInitialCost = topics.reduce((s, t) => s + t.initialTotalCost, 0);
  const totalCommittedCost = topics.reduce((s, t) => s + t.committedTotalCost, 0);
  const totalRecordedAmount = topics.reduce((s, t) => s + t.recordedAmount, 0);
  const totalApprovedAmount = topics.reduce((s, t) => s + t.approvedAmount, 0);
  const totalExpenseDocsAmountRial = topics.reduce((s, t) => s + t.expenseDocsAmountRial, 0);
  const totalEffectiveConsumedAmountRial = topics.reduce(
    (s, t) => s + t.effectiveConsumedAmountRial,
    0
  );
  const totalAmbiguousExpensesRial = topics.reduce(
    (s, t) => s + t.ambiguousWoExpensesRial,
    0
  );
  const totalRemainingAfterApprovedRial = totalInitialCost - totalApprovedAmount;
  const totalRemainingAfterEffectiveRial = totalInitialCost - totalEffectiveConsumedAmountRial;
  const ambiguousTopicsCount = topics.filter((t) => t.needsOverlapReview).length;
  const anyNeedsOverlapReview = ambiguousTopicsCount > 0;

  return {
    projectId,
    topics,
    byTopicId,
    unitSummaries,
    isSingleQuantityUnit: unitSummaries.length === 1,
    hasHeterogeneousUnits: unitSummaries.length > 1,
    totalInitialCost,
    totalCommittedCost,
    totalRecordedAmount,
    totalApprovedAmount,
    totalExpenseDocsAmountRial,
    totalEffectiveConsumedAmountRial,
    totalRemainingAfterApprovedRial,
    totalRemainingAfterEffectiveRial,
    costConsumedPercent: safeTopicPercent(totalEffectiveConsumedAmountRial, totalInitialCost),
    costRemainingPercent: safeTopicPercent(totalRemainingAfterEffectiveRial, totalInitialCost),
    anyNeedsOverlapReview,
    ambiguousTopicsCount,
    totalAmbiguousExpensesRial,
    definiteTotalEffectiveConsumedAmountRial: anyNeedsOverlapReview
      ? null
      : totalEffectiveConsumedAmountRial,
    definiteTotalRemainingAmountRial: anyNeedsOverlapReview
      ? null
      : totalRemainingAfterEffectiveRial,
  };
}

export interface DashboardLedgerQuantityDiff {
  unit: string;
  workflowApprovedQuantity: number;
  ledgerAcceptedQuantity: number;
  diffQuantity: number; // ledger - workflow
}

export interface ProjectDashboardLedgerReconciliation {
  projectId: string;
  isFullyReconciled: boolean;
  workflowApprovedWorkRial: number;
  ledgerAcceptedWorkRial: number;
  acceptedWorkDiffRial: number; // ledger - workflow
  canonicalExpenseDocsRial: number;
  ledgerExpenseDocsRial: number;
  expenseDocsDiffRial: number; // ledger - canonical
  effectiveConsumedCreditRial: number;
  definiteEffectiveConsumedCreditRial?: number | null;
  effectiveConsumptionStatus?: EffectiveConsumptionStatus;
  hasAmbiguousOverlap?: boolean;
  ambiguousExpenseDocsRial?: number;
  topicApprovedWorkRial: number;
  quantityDiffsByUnit: DashboardLedgerQuantityDiff[];
  hasQuantityDiff: boolean;
  hasAcceptedWorkDiff: boolean;
  hasExpenseDocsDiff: boolean;
}

/**
 * Explicitly reconciles Dashboard overview metrics (unique approved execution reports
 * + canonical deduplicated expense ledger) with the General Ledger (`reviewDossiers`
 * finalized snapshots). Never silently masks or fabricates numbers when snapshots lag
 * behind execution stages or canonical expense documents.
 */
export function reconcileProjectDashboardAndLedger(params: {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  workflowSummary?: ComputedIntegratedProjectWorkflowSummary;
  reviewLedgerSummary?: ReturnType<typeof computeProjectReviewLedgerRows>;
}): ProjectDashboardLedgerReconciliation {
  const { project, budget, ledger } = params;
  const workflow =
    params.workflowSummary ??
    computeIntegratedProjectWorkflowSummary({
      project,
      budget,
      ledger,
    });
  const reviewLedger =
    params.reviewLedgerSummary ??
    computeProjectReviewLedgerRows(
      project.id,
      ledger.reviewDossiers ?? [],
      { preset: 'all' },
      { items: ledger.items, workOrders: ledger.workOrders }
    );
  const topicActual = computeTopicActualConsumptionSummary(project.id, ledger);

  const workflowApprovedWorkRial = safeNum(workflow.totalCumulativeApprovedCostRial);
  const ledgerAcceptedWorkRial = safeNum(reviewLedger.totalAcceptedWorkAmount);
  const acceptedWorkDiffRial = ledgerAcceptedWorkRial - workflowApprovedWorkRial;

  const canonicalExpenseDocsRial = safeNum(workflow.totalExpenseDocsAmountRial);
  const ledgerExpenseDocsRial = safeNum(reviewLedger.totalExpenseDocsAmount);
  const expenseDocsDiffRial = ledgerExpenseDocsRial - canonicalExpenseDocsRial;

  const units = new Set<string>();
  const wfQtyMap = new Map<string, number>();
  for (const u of workflow.quantityByUnit ?? []) {
    const key = String(u.unit || 'عدد').trim() || 'عدد';
    units.add(key);
    wfQtyMap.set(key, (wfQtyMap.get(key) ?? 0) + safeNum(u.approvedQuantity));
  }
  const ledgerQtyMap = new Map<string, number>();
  for (const u of reviewLedger.quantityByUnit ?? []) {
    const key = String(u.unit || 'عدد').trim() || 'عدد';
    units.add(key);
    ledgerQtyMap.set(key, (ledgerQtyMap.get(key) ?? 0) + safeNum(u.acceptedQuantity));
  }

  const quantityDiffsByUnit: DashboardLedgerQuantityDiff[] = [];
  for (const unit of units) {
    const workflowApprovedQuantity = wfQtyMap.get(unit) ?? 0;
    const ledgerAcceptedQuantity = ledgerQtyMap.get(unit) ?? 0;
    const diffQuantity = ledgerAcceptedQuantity - workflowApprovedQuantity;
    if (Math.abs(diffQuantity) > 1e-6) {
      quantityDiffsByUnit.push({
        unit,
        workflowApprovedQuantity,
        ledgerAcceptedQuantity,
        diffQuantity,
      });
    }
  }

  const hasAcceptedWorkDiff = Math.abs(acceptedWorkDiffRial) > 0.5;
  const hasExpenseDocsDiff = Math.abs(expenseDocsDiffRial) > 0.5;
  const hasQuantityDiff = quantityDiffsByUnit.length > 0;

  return {
    projectId: project.id,
    isFullyReconciled: !hasAcceptedWorkDiff && !hasExpenseDocsDiff && !hasQuantityDiff,
    workflowApprovedWorkRial,
    ledgerAcceptedWorkRial,
    acceptedWorkDiffRial,
    canonicalExpenseDocsRial,
    ledgerExpenseDocsRial,
    expenseDocsDiffRial,
    effectiveConsumedCreditRial: safeNum(workflow.effectiveConsumedCreditRial),
    definiteEffectiveConsumedCreditRial: workflow.definiteEffectiveConsumedCreditRial ?? null,
    effectiveConsumptionStatus: workflow.effectiveConsumptionStatus ?? 'confirmed',
    hasAmbiguousOverlap: Boolean(workflow.hasAmbiguousOverlap),
    ambiguousExpenseDocsRial: safeNum(workflow.ambiguousExpenseDocsRial),
    topicApprovedWorkRial: safeNum(topicActual.totalApprovedAmount),
    quantityDiffsByUnit,
    hasQuantityDiff,
    hasAcceptedWorkDiff,
    hasExpenseDocsDiff,
  };
}

