import {
  AttachmentRecord,
  DocumentItem,
  FinancialEvent,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../../../../types';
import { calculateProjectFinancialLedger } from '../../../../utils/financialLedger';
import { generateId } from '../../../../utils/format';
import {
  calculateExecutionReportAmount,
  calculateWorkOrderRowTotal,
  getEffectiveWorkOrderStatus,
} from '../../calculations';
import {
  computeProjectExpenseTotals,
  getUnifiedProjectExpenseDocs,
} from '../../expenseLedger';
import {
  computeEffectiveProjectConsumption,
  EffectiveProjectConsumptionBreakdown,
  validateExecutionStageEntry,
} from '../../integratedWorkflow';
import {
  CostControlHistoryEntry,
  CostControlWorkOrder,
  ExecutionReportStatus,
  ProjectCostControlLedger,
  ProjectGeneratedStatement,
  WorkOrderExecutionReport,
  WorkOrderStatus,
} from '../../types';
import {
  dedupeIds,
  findMissingAttachmentIds,
  findMissingDocumentIds,
} from './dossierRelations';

export interface ReportStatementReference {
  statementId: string;
  statementNumber: string;
  title: string;
  status: ProjectGeneratedStatement['status'];
  isIssuedOrSent: boolean;
}

export interface DossierWorkOrderSummary {
  workOrder: CostControlWorkOrder;
  effectiveStatus: WorkOrderStatus;
  isOpen: boolean;
  initialQuantity: number;
  initialUnitCost: number;
  initialEstimatedAmount: number;
  reports: WorkOrderExecutionReport[];
  reportsCount: number;
  totalDeclaredQuantity: number;
  totalDeclaredAmount: number;
  pendingQuantity: number;
  pendingAmount: number;
  pendingCount: number;
  approvedQuantity: number;
  approvedAmount: number;
  approvedCount: number;
  returnedOrRejectedCount: number;
  remainingQuantityVsApproved: number;
  remainingAmountVsApproved: number;
  remainingQuantityVsDeclared: number;
  remainingAmountVsDeclared: number;
  independentExpensesRial: number;
  ambiguousExpensesRial: number;
  hasAmbiguousOverlap: boolean;
  needsAmendmentReviewCount: number;
}

export interface DossierFinancialAlert {
  id: string;
  severity: 'warning' | 'danger' | 'info';
  title: string;
  detail: string;
  workOrderId?: string;
  reportId?: string;
  legacyExpenseDocId?: string;
}

export interface LegacyArchivedExpenseRef {
  id: string;
  title: string;
  amount: number;
  documentDate: string;
  workOrderId?: string;
  status: string;
}

export interface DossierFinancialSummary {
  projectId: string;
  approvedBudgetRial: number;
  workOrderCommitmentRial: number;
  /** Strictly unique approved execution reports on non-cancelled work orders of this project */
  effectiveSpentCostRial: number;
  /** approvedBudgetRial - effectiveSpentCostRial (never double-deducts commitments or statements) */
  calculableRemainingBudgetRial: number;
  /** modifiedContractAmountRial - effectiveSpentCostRial */
  workOrderOnlyRemainingContractRial: number;
  /** Preserved read-only historical expense documents (never auto-added to current spent cost) */
  legacyExpenseDocsCount: number;
  legacyUnlinkedExpenseDocsCount: number;
  legacyExpenseDocsTotalRial: number;
  legacyExpenseDocs: LegacyArchivedExpenseRef[];
  missingAttachmentRefsCount: number;
  missingDocumentRefsCount: number;
  reportsWithoutCorrespondenceCount: number;
  /** Actionable alerts strictly for the work-order-only workflow (zero independent-expense overlap noise) */
  workflowAlerts: DossierFinancialAlert[];
  contractBaseRial: number;
  contractAmendmentsRial: number;
  modifiedContractAmountRial: number;
  workOrdersCount: number;
  openWorkOrdersCount: number;
  closedWorkOrdersCount: number;
  cancelledWorkOrdersCount: number;
  totalExecutionReportsCount: number;
  pendingDeclarationsAmountRial: number;
  pendingDeclarationsCount: number;
  approvedUniqueWorkAmountRial: number;
  approvedUniqueWorkCount: number;
  independentExpenseDocsAmountRial: number;
  independentExpenseDocsCount: number;
  ambiguousExpenseDocsAmountRial: number;
  issuedOrSentStatementsTotalRial: number;
  issuedOrSentStatementsCount: number;
  allActiveGeneratedStatementsCount: number;
  /** Strictly null whenever ambiguous/unknown overlap prevents a definite balance (legacy overlap compatibility) */
  calculableRemainingContractRial: number | null;
  minPossibleConsumedRial: number;
  maxPossibleConsumedRial: number;
  confirmedBaseConsumedRial: number;
  hasAmbiguousOverlap: boolean;
  consumptionStatus: EffectiveProjectConsumptionBreakdown['consumptionStatus'];
  needsReviewReason: string | null;
  workOrderSummaries: DossierWorkOrderSummary[];
  reportStatementRefs: Record<string, ReportStatementReference[]>;
  allReportsChronological: WorkOrderExecutionReport[];
  alerts: DossierFinancialAlert[];
  /** Preserves legacy project financials read-only */
  legacyStatementsTotalRial: number;
  legacyPaymentsTotalRial: number;
  expenseBreakdown: EffectiveProjectConsumptionBreakdown;
}

function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isIssuedOrSentStatement(status: ProjectGeneratedStatement['status']): boolean {
  return status === 'صادرشده' || status === 'ارسال‌شده';
}

export function getStatementReferencesForReport(
  ledger: ProjectCostControlLedger,
  reportId: string
): ReportStatementReference[] {
  const refs: ReportStatementReference[] = [];
  const seen = new Set<string>();
  for (const stmt of ledger.projectStatements ?? []) {
    if (!stmt || !stmt.id || seen.has(stmt.id)) continue;
    if (stmt.status === 'لغوشده') continue;
    if ((stmt.includedReportIds ?? []).includes(reportId)) {
      seen.add(stmt.id);
      refs.push({
        statementId: stmt.id,
        statementNumber: stmt.statementNumber || stmt.title || stmt.id,
        title: stmt.title || stmt.statementNumber || 'صورت‌وضعیت',
        status: stmt.status,
        isIssuedOrSent: isIssuedOrSentStatement(stmt.status),
      });
    }
  }
  return refs;
}

export function computeDossierFinancialSummary(params: {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  legacyStatements: ProgressStatement[];
  payments: PaymentRecord[];
  events: FinancialEvent[];
  projectDocs?: DocumentItem[];
  projectAttachments?: AttachmentRecord[];
}): DossierFinancialSummary {
  const {
    project,
    budget,
    ledger,
    legacyStatements,
    payments,
    events,
    projectDocs,
    projectAttachments,
  } = params;

  const fin = calculateProjectFinancialLedger(
    project,
    budget,
    legacyStatements,
    payments,
    events
  );
  const contractBaseRial = fin.contractSummary.initialContractAmount;
  const contractAmendmentsRial = fin.contractSummary.approvedAmendmentsAmount;
  const modifiedContractAmountRial = fin.contractSummary.modifiedContractAmount;

  const unifiedDocs = getUnifiedProjectExpenseDocs(ledger);
  const expenseTotals = computeProjectExpenseTotals(ledger);
  const expenseBreakdown = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders ?? [],
    executionReports: ledger.executionReports ?? [],
    unifiedExpenses: expenseTotals,
  });

  // Map reportId -> statements referencing it
  const reportStatementRefs: Record<string, ReportStatementReference[]> = {};
  const activeStatements = (ledger.projectStatements ?? []).filter(
    (s) => s && s.id && s.projectId === project.id && s.status !== 'لغوشده'
  );
  const issuedStatements = activeStatements.filter((s) => isIssuedOrSentStatement(s.status));
  const issuedOrSentStatementsTotalRial = issuedStatements.reduce(
    (sum, s) => sum + safeNum(s.currentPeriodAmountRial),
    0
  );

  for (const s of activeStatements) {
    for (const rid of s.includedReportIds ?? []) {
      if (!rid) continue;
      if (!reportStatementRefs[rid]) reportStatementRefs[rid] = [];
      reportStatementRefs[rid].push({
        statementId: s.id,
        statementNumber: s.statementNumber || s.title || s.id,
        title: s.title || s.statementNumber || 'صورت‌وضعیت',
        status: s.status,
        isIssuedOrSent: isIssuedOrSentStatement(s.status),
      });
    }
  }

  // Deduplicate execution reports by ID
  const seenReportIds = new Set<string>();
  const allReports: WorkOrderExecutionReport[] = [];
  for (const r of ledger.executionReports ?? []) {
    if (!r || !r.id || r.projectId !== project.id || seenReportIds.has(r.id)) continue;
    seenReportIds.add(r.id);
    allReports.push(r);
  }
  allReports.sort((a, b) =>
    (b.reportDate || '').localeCompare(a.reportDate || '') ||
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );

  const reportsByWo = new Map<string, WorkOrderExecutionReport[]>();
  for (const r of allReports) {
    const arr = reportsByWo.get(r.workOrderId) ?? [];
    arr.push(r);
    reportsByWo.set(r.workOrderId, arr);
  }

  const seenWoIds = new Set<string>();
  const uniqueWorkOrders: CostControlWorkOrder[] = [];
  for (const wo of ledger.workOrders ?? []) {
    if (!wo || !wo.id || wo.projectId !== project.id || seenWoIds.has(wo.id)) continue;
    seenWoIds.add(wo.id);
    uniqueWorkOrders.push(wo);
  }

  let openWorkOrdersCount = 0;
  let closedWorkOrdersCount = 0;
  let cancelledWorkOrdersCount = 0;
  let pendingDeclarationsAmountRial = 0;
  let pendingDeclarationsCount = 0;
  let approvedUniqueWorkAmountRial = 0;
  let approvedUniqueWorkCount = 0;

  const alerts: DossierFinancialAlert[] = [];

  const workOrderSummaries: DossierWorkOrderSummary[] = uniqueWorkOrders.map((wo) => {
    const effectiveStatus = getEffectiveWorkOrderStatus(wo);
    const isCancelled = effectiveStatus === 'لغوشده';
    const isClosed = effectiveStatus === 'خاتمه‌یافته';
    const isOpen = !isCancelled && !isClosed;
    if (isCancelled) cancelledWorkOrdersCount += 1;
    else if (isClosed) closedWorkOrdersCount += 1;
    else openWorkOrdersCount += 1;

    const woReports = (reportsByWo.get(wo.id) ?? []).slice().sort((a, b) =>
      (a.reportDate || '').localeCompare(b.reportDate || '') ||
      (a.createdAt || '').localeCompare(b.createdAt || '')
    );

    const initialQuantity = safeNum(wo.quantity);
    const initialUnitCost = safeNum(wo.unitCost);
    const initialEstimatedAmount = calculateWorkOrderRowTotal(initialQuantity, initialUnitCost);

    let totalDeclaredQuantity = 0;
    let totalDeclaredAmount = 0;
    let pendingQuantity = 0;
    let pendingAmount = 0;
    let pendingCount = 0;
    let approvedQuantity = 0;
    let approvedAmount = 0;
    let approvedCount = 0;
    let returnedOrRejectedCount = 0;
    let needsAmendmentReviewCount = 0;

    for (const r of woReports) {
      const amt = calculateExecutionReportAmount(r.quantity, r.unitCost);
      const qty = safeNum(r.quantity);
      if (r.needsStatementAmendmentReview) {
        needsAmendmentReviewCount += 1;
        alerts.push({
          id: `amend-${r.id}`,
          severity: 'danger',
          title: `نیازمند اصلاحیه صورت‌وضعیت — اعلام «${r.reportNumber}»`,
          detail:
            r.statementAmendmentNote ||
            'این اعلام پس از قرارگرفتن در صورت‌وضعیت صادرشده اصلاح شده و باید بررسی و اصلاحیه ثبت شود.',
          workOrderId: wo.id,
          reportId: r.id,
        });
      }
      if (r.status === 'تأیید فنی') {
        totalDeclaredQuantity += qty;
        totalDeclaredAmount += amt;
        approvedQuantity += qty;
        approvedAmount += amt;
        approvedCount += 1;
        if (!isCancelled) {
          approvedUniqueWorkAmountRial += amt;
          approvedUniqueWorkCount += 1;
        }
      } else if (r.status === 'ثبت اولیه گزارش اجرا' || r.status === 'در انتظار بررسی') {
        totalDeclaredQuantity += qty;
        totalDeclaredAmount += amt;
        pendingQuantity += qty;
        pendingAmount += amt;
        pendingCount += 1;
        if (!isCancelled) {
          pendingDeclarationsAmountRial += amt;
          pendingDeclarationsCount += 1;
        }
      } else {
        returnedOrRejectedCount += 1;
      }
    }

    const woExp = expenseBreakdown.byWorkOrder[wo.id];
    const independentExpensesRial = woExp?.independentExpensesRial ?? 0;
    const ambiguousExpensesRial = woExp?.ambiguousExpensesRial ?? 0;
    const hasAmbiguousOverlap = Boolean(woExp?.hasAmbiguousOverlap);

    if (hasAmbiguousOverlap) {
      alerts.push({
        id: `ambig-${wo.id}`,
        severity: 'warning',
        title: `ابهام هم‌پوشانی در دستورکار «${wo.letterNumber || wo.title || wo.id}»`,
        detail:
          'اسناد هزینه مرتبط با این دستورکار دارای وضعیت هم‌پوشانی نامشخص (unknown) هستند و تا زمان تعیین وضعیت (مستقل یا هم‌پوشان)، مانده قطعی محاسبه نمی‌شود.',
        workOrderId: wo.id,
      });
    }

    return {
      workOrder: wo,
      effectiveStatus,
      isOpen,
      initialQuantity,
      initialUnitCost,
      initialEstimatedAmount,
      reports: woReports,
      reportsCount: woReports.length,
      totalDeclaredQuantity,
      totalDeclaredAmount,
      pendingQuantity,
      pendingAmount,
      pendingCount,
      approvedQuantity,
      approvedAmount,
      approvedCount,
      returnedOrRejectedCount,
      remainingQuantityVsApproved: Math.max(0, initialQuantity - approvedQuantity),
      remainingAmountVsApproved: Math.max(0, initialEstimatedAmount - approvedAmount),
      remainingQuantityVsDeclared: Math.max(0, initialQuantity - totalDeclaredQuantity),
      remainingAmountVsDeclared: Math.max(0, initialEstimatedAmount - totalDeclaredAmount),
      independentExpensesRial,
      ambiguousExpensesRial,
      hasAmbiguousOverlap,
      needsAmendmentReviewCount,
    };
  });

  // Independent expense count (explicitly independent + standalone unlinked project expenses)
  const independentDocs = unifiedDocs.filter((d) => {
    if (d.status !== 'فعال') return false;
    if (!d.workOrderId) return true;
    return d.overlapClassification === 'independent' || d.overlapClassification === 'partial-overlap';
  });
  const independentExpenseDocsAmountRial = expenseBreakdown.independentExpensesRial;

  if (expenseBreakdown.hasAmbiguousOverlap && !alerts.some((a) => a.id.startsWith('ambig-'))) {
    alerts.push({
      id: 'ambig-project',
      severity: 'warning',
      title: 'ابهام هم‌پوشانی اسناد هزینه پروژه',
      detail:
        'برخی اسناد هزینه بدون طبقه‌بندی هم‌پوشانی (unknown) یا دارای پوشش بیش از کارکرد تأییدشده هستند. از جمع/max حدسی جلوگیری شده است.',
    });
  }

  if (expenseBreakdown.hasMissingFinancialDocsForAcceptedWork) {
    alerts.push({
      id: 'missing-docs-accepted-work',
      severity: 'info',
      title: 'کارکرد تأییدشده بدون سند مالی پشتیبان',
      detail:
        'برای بخشی از کارکردهای تأییدشده هنوز نامه/فاکتور/سند پشتیبان متصل نشده است (نیاز به بررسی مستندات).',
    });
  }

  const hasAmbiguousOverlap = expenseBreakdown.hasAmbiguousOverlap;
  const definiteConsumed = expenseBreakdown.definiteEffectiveConsumedCreditRial;
  const calculableRemainingContractRial =
    !hasAmbiguousOverlap && definiteConsumed !== null
      ? modifiedContractAmountRial - definiteConsumed
      : null;

  const needsReviewReason = hasAmbiguousOverlap
    ? 'به دلیل وجود اسناد هزینه با وضعیت هم‌پوشانی نامشخص (unknown) یا پوشش بیشتر از کارکرد تأییدشده، مانده قطعی قابل محاسبه نیست؛ بازه احتمالی مصرف نمایش داده شده است.'
    : null;

  const approvedBudgetRial = safeNum(budget?.approvedCredit);
  const workOrderCommitmentRial = uniqueWorkOrders.reduce((sum, wo) => {
    if (getEffectiveWorkOrderStatus(wo) === 'لغوشده') return sum;
    return sum + calculateWorkOrderRowTotal(wo.quantity, wo.unitCost);
  }, 0);
  const effectiveSpentCostRial = approvedUniqueWorkAmountRial;
  const calculableRemainingBudgetRial = approvedBudgetRial - effectiveSpentCostRial;
  const workOrderOnlyRemainingContractRial = modifiedContractAmountRial - effectiveSpentCostRial;

  // Preserve historical expense documents strictly as read-only archive refs (NEVER added to current spent cost)
  const legacyExpenseDocs: LegacyArchivedExpenseRef[] = unifiedDocs
    .filter((d) => d && d.projectId === project.id)
    .map((d) => ({
      id: d.id,
      title: d.title || 'سند هزینه تاریخی',
      amount: safeNum(d.amount),
      documentDate: d.documentDate || '',
      workOrderId: d.workOrderId || undefined,
      status: d.status,
    }));
  const legacyActiveDocs = legacyExpenseDocs.filter((d) => d.status === 'فعال');
  const legacyUnlinkedDocs = legacyActiveDocs.filter(
    (d) => !d.workOrderId || !seenWoIds.has(d.workOrderId)
  );
  const legacyExpenseDocsTotalRial = legacyActiveDocs.reduce((s, d) => s + d.amount, 0);

  // Build actionable workflowAlerts for the new Work-Order-Only workflow
  const workflowAlerts: DossierFinancialAlert[] = [];
  let missingAttachmentRefsCount = 0;
  let missingDocumentRefsCount = 0;
  let reportsWithoutCorrespondenceCount = 0;

  for (const r of allReports) {
    const parentWo = uniqueWorkOrders.find((w) => w.id === r.workOrderId);
    if (r.needsStatementAmendmentReview) {
      workflowAlerts.push({
        id: `wf-amend-${r.id}`,
        severity: 'danger',
        title: `نیازمند اصلاحیه صورت‌وضعیت — اعلام «${r.reportNumber}»`,
        detail:
          r.statementAmendmentNote ||
          'این اعلام پس از قرارگرفتن در صورت‌وضعیت صادرشده اصلاح شده است.',
        workOrderId: r.workOrderId,
        reportId: r.id,
      });
    }
    if (projectAttachments) {
      const missingAtts = findMissingAttachmentIds(r.linkedAttachmentIds, projectAttachments);
      if (missingAtts.length > 0) {
        missingAttachmentRefsCount += missingAtts.length;
        workflowAlerts.push({
          id: `wf-missing-att-${r.id}`,
          severity: 'danger',
          title: `پیوست مفقود در اعلام کارکرد «${r.reportNumber}»`,
          detail: `${missingAtts.length} پیوست متصل (${missingAtts.join('، ')}) در حافظه پروژه یافت نشد.`,
          workOrderId: r.workOrderId,
          reportId: r.id,
        });
      }
    }
    if (projectDocs) {
      const missingDocs = findMissingDocumentIds(r.linkedDocumentIds, projectDocs);
      if (missingDocs.length > 0) {
        missingDocumentRefsCount += missingDocs.length;
        workflowAlerts.push({
          id: `wf-missing-doc-${r.id}`,
          severity: 'warning',
          title: `ارجاع به نامه نامعتبر در اعلام «${r.reportNumber}»`,
          detail: `${missingDocs.length} نامه متصل (${missingDocs.join('، ')}) در پروژه یافت نشد.`,
          workOrderId: r.workOrderId,
          reportId: r.id,
        });
      }
    }
    const hasAnyCorr =
      dedupeIds(r.linkedDocumentIds).length > 0 ||
      dedupeIds(r.linkedAttachmentIds).length > 0 ||
      dedupeIds(r.linkedActionIds).length > 0;
    if (r.status === 'تأیید فنی' && !hasAnyCorr && parentWo && getEffectiveWorkOrderStatus(parentWo) !== 'لغوشده') {
      reportsWithoutCorrespondenceCount += 1;
      workflowAlerts.push({
        id: `wf-nocorr-${r.id}`,
        severity: 'info',
        title: `اعلام «${r.reportNumber}» بدون نامه یا پیوست مرتبط`,
        detail: `این اعلام کارکرد تأییدشده هنوز به هیچ نامه، ابلاغیه یا فایل پیوستی متصل نشده است.`,
        workOrderId: r.workOrderId,
        reportId: r.id,
      });
    }
  }

  for (const leg of legacyActiveDocs) {
    const isUnlinked = !leg.workOrderId || !seenWoIds.has(leg.workOrderId);
    workflowAlerts.push({
      id: `wf-legacy-exp-${leg.id}`,
      severity: isUnlinked ? 'warning' : 'info',
      title: isUnlinked
        ? `سند هزینه تاریخی بدون اتصال به دستورکار: «${leg.title}»`
        : `سند هزینه تاریخی بایگانی‌شده: «${leg.title}»`,
      detail: `مبلغ: ${leg.amount.toLocaleString('en-US')} ریال${leg.documentDate ? ` | تاریخ: ${leg.documentDate}` : ''} — این رکورد فقط در بایگانی تاریخی نگهداری می‌شود و در مصرف جاری بودجه لحاظ نشده است.`,
      legacyExpenseDocId: leg.id,
    });
  }

  return {
    projectId: project.id,
    approvedBudgetRial,
    workOrderCommitmentRial,
    effectiveSpentCostRial,
    calculableRemainingBudgetRial,
    workOrderOnlyRemainingContractRial,
    legacyExpenseDocsCount: legacyExpenseDocs.length,
    legacyUnlinkedExpenseDocsCount: legacyUnlinkedDocs.length,
    legacyExpenseDocsTotalRial,
    legacyExpenseDocs,
    missingAttachmentRefsCount,
    missingDocumentRefsCount,
    reportsWithoutCorrespondenceCount,
    workflowAlerts,
    contractBaseRial,
    contractAmendmentsRial,
    modifiedContractAmountRial,
    workOrdersCount: uniqueWorkOrders.length,
    openWorkOrdersCount,
    closedWorkOrdersCount,
    cancelledWorkOrdersCount,
    totalExecutionReportsCount: allReports.length,
    pendingDeclarationsAmountRial,
    pendingDeclarationsCount,
    approvedUniqueWorkAmountRial,
    approvedUniqueWorkCount,
    independentExpenseDocsAmountRial,
    independentExpenseDocsCount: independentDocs.length,
    ambiguousExpenseDocsAmountRial: expenseBreakdown.ambiguousExpensesRial,
    issuedOrSentStatementsTotalRial,
    issuedOrSentStatementsCount: issuedStatements.length,
    allActiveGeneratedStatementsCount: activeStatements.length,
    calculableRemainingContractRial,
    minPossibleConsumedRial: expenseBreakdown.minPossibleConsumedRial,
    maxPossibleConsumedRial: expenseBreakdown.maxPossibleConsumedRial,
    confirmedBaseConsumedRial: expenseBreakdown.effectiveConsumedCreditRial,
    hasAmbiguousOverlap,
    consumptionStatus: expenseBreakdown.consumptionStatus,
    needsReviewReason,
    workOrderSummaries,
    reportStatementRefs,
    allReportsChronological: allReports,
    alerts,
    legacyStatementsTotalRial: fin.submittedGrossTotal,
    legacyPaymentsTotalRial: fin.confirmedPaidTotal,
    expenseBreakdown,
  };
}

export function buildExecutionReportHistoryEntry(params: {
  action: string;
  summary: string;
  previousQuantity?: number;
  newQuantity?: number;
  previousUnitCost?: number;
  newUnitCost?: number;
  previousAmount?: number;
  newAmount?: number;
  reason?: string;
  actorName?: string;
  affectedStatementIds?: string[];
}): CostControlHistoryEntry {
  return {
    id: generateId(),
    timestamp: new Date().toISOString(),
    action: params.action,
    summary: params.summary,
    ...(params.previousQuantity !== undefined ? { previousQuantity: params.previousQuantity } : {}),
    ...(params.newQuantity !== undefined ? { newQuantity: params.newQuantity } : {}),
    ...(params.previousUnitCost !== undefined ? { previousUnitCost: params.previousUnitCost } : {}),
    ...(params.newUnitCost !== undefined ? { newUnitCost: params.newUnitCost } : {}),
    ...(params.previousAmount !== undefined ? { previousAmount: params.previousAmount } : {}),
    ...(params.newAmount !== undefined ? { newAmount: params.newAmount } : {}),
    ...(params.reason ? { reason: params.reason } : {}),
    ...(params.actorName ? { actorName: params.actorName } : {}),
    ...(params.affectedStatementIds && params.affectedStatementIds.length > 0
      ? { affectedStatementIds: params.affectedStatementIds }
      : {}),
  };
}

export interface MutationOutcome {
  ok: boolean;
  error?: string;
  ledger?: ProjectCostControlLedger;
  report?: WorkOrderExecutionReport;
  affectedIssuedStatements?: ReportStatementReference[];
}

/**
 * Creates a single canonical contractor execution report.
 * NEVER duplicates amounts into `ledger.expenseDocuments`.
 */
export function createCanonicalExecutionReport(params: {
  ledger: ProjectCostControlLedger;
  workOrderId: string;
  reportNumber: string;
  reportDate: string;
  quantity: number;
  unitCost: number;
  description: string;
  rateVarianceReason?: string;
  linkedDocumentIds?: string[];
  linkedAttachmentIds?: string[];
  linkedWorkOrderIds?: string[];
  linkedReportIds?: string[];
  linkedActionIds?: string[];
  linkedStatementIds?: string[];
  linkedProjectStatementIds?: string[];
  linkedTopicIds?: string[];
  linkedReviewDossierIds?: string[];
  linkedFormSubmissionIds?: string[];
  actorName?: string;
}): MutationOutcome {
  const workOrder = (params.ledger.workOrders ?? []).find((w) => w.id === params.workOrderId);
  if (!workOrder) {
    return { ok: false, error: 'دستورکار مورد نظر یافت نشد.' };
  }
  const cleanNum = params.reportNumber.trim();
  if (!cleanNum) {
    return { ok: false, error: 'شماره یا عنوان اعلام کارکرد الزامی است.' };
  }

  const validation = validateExecutionStageEntry({
    workOrder,
    existingReports: params.ledger.executionReports ?? [],
    reportNumber: cleanNum,
    quantity: params.quantity,
    unitCost: params.unitCost,
    rateVarianceReason: params.rateVarianceReason,
    status: 'در انتظار بررسی',
  });
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }

  const now = new Date().toISOString();
  const actor = (params.actorName || 'کارشناس دفتر فنی').trim();
  const report: WorkOrderExecutionReport = {
    id: generateId(),
    projectId: params.ledger.projectId,
    workOrderId: workOrder.id,
    reportNumber: cleanNum,
    reportDate: params.reportDate,
    quantity: safeNum(params.quantity),
    unit: workOrder.unit || 'عدد',
    unitCost: safeNum(params.unitCost),
    computedAmount: validation.computedAmount,
    description: params.description.trim(),
    recorderName: actor,
    executorName: workOrder.executorName || '',
    status: 'در انتظار بررسی',
    linkedDocumentIds: dedupeIds(params.linkedDocumentIds),
    linkedAttachmentIds: dedupeIds(params.linkedAttachmentIds),
    linkedWorkOrderIds: dedupeIds(params.linkedWorkOrderIds),
    linkedReportIds: dedupeIds(params.linkedReportIds),
    linkedActionIds: dedupeIds(params.linkedActionIds),
    linkedStatementIds: dedupeIds(params.linkedStatementIds),
    linkedProjectStatementIds: dedupeIds(params.linkedProjectStatementIds),
    linkedTopicIds: dedupeIds(params.linkedTopicIds),
    linkedReviewDossierIds: dedupeIds(params.linkedReviewDossierIds),
    linkedFormSubmissionIds: dedupeIds(params.linkedFormSubmissionIds),
    workOrderInitialUnitCost: safeNum(workOrder.unitCost),
    rateVarianceReason: params.rateVarianceReason?.trim() || undefined,
    hasRealExecutionReport: true,
    recordedBy: actor,
    recordedAt: now,
    changeHistory: [
      buildExecutionReportHistoryEntry({
        action: 'ثبت اعلام کارکرد',
        summary: `ثبت اولیه اعلام «${cleanNum}» به مقدار ${params.quantity} ${workOrder.unit || 'عدد'} با نرخ ${params.unitCost.toLocaleString('en-US')} ریال.`,
        newQuantity: safeNum(params.quantity),
        newUnitCost: safeNum(params.unitCost),
        newAmount: validation.computedAmount,
        actorName: actor,
      }),
    ],
    createdAt: now,
    updatedAt: now,
  };

  return {
    ok: true,
    report,
    ledger: {
      ...params.ledger,
      executionReports: [...(params.ledger.executionReports ?? []), report],
      updatedAt: now,
    },
  };
}

/**
 * Audited edit of an existing execution report:
 * - Preserves full previous/new values in `changeHistory`.
 * - Enforces post-issuance statement guard: if referenced in an issued/sent statement,
 *   a mandatory amendment `reason` is required, `affectedStatementIds` are logged,
 *   and `needsStatementAmendmentReview` is set to true.
 * - NEVER modifies parent work order initial quantity/rate.
 * - NEVER modifies any protected statement file or `ledger.projectStatements`.
 */
export function applyExecutionReportEdit(params: {
  ledger: ProjectCostControlLedger;
  reportId: string;
  quantity: number;
  unitCost: number;
  reportDate: string;
  description: string;
  rateVarianceReason?: string;
  reason: string;
  linkedDocumentIds?: string[];
  linkedAttachmentIds?: string[];
  linkedWorkOrderIds?: string[];
  linkedReportIds?: string[];
  linkedActionIds?: string[];
  linkedStatementIds?: string[];
  linkedProjectStatementIds?: string[];
  linkedTopicIds?: string[];
  linkedReviewDossierIds?: string[];
  linkedFormSubmissionIds?: string[];
  actorName?: string;
  acknowledgeIssuedStatementImpact?: boolean;
}): MutationOutcome {
  const existing = (params.ledger.executionReports ?? []).find((r) => r.id === params.reportId);
  if (!existing) {
    return { ok: false, error: 'رکورد اعلام کارکرد یافت نشد.' };
  }
  const workOrder = (params.ledger.workOrders ?? []).find((w) => w.id === existing.workOrderId);
  if (!workOrder) {
    return { ok: false, error: 'دستورکار والد یافت نشد.' };
  }
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    return { ok: false, error: 'ثبت دلیل اصلاح اعلام کارکرد الزامی است.' };
  }

  const refs = getStatementReferencesForReport(params.ledger, existing.id);
  const issuedRefs = refs.filter((r) => r.isIssuedOrSent);

  if (issuedRefs.length > 0 && !params.acknowledgeIssuedStatementImpact) {
    return {
      ok: false,
      error: `این اعلام در صورت‌وضعیت صادرشده (${issuedRefs.map((s) => s.statementNumber).join('، ')}) مصرف شده است. برای اصلاح، باید هشدار تأثیر بر صورت‌وضعیت را تأیید کنید.`,
      affectedIssuedStatements: issuedRefs,
    };
  }

  const validation = validateExecutionStageEntry({
    workOrder,
    existingReports: params.ledger.executionReports ?? [],
    editingReportId: existing.id,
    reportNumber: existing.reportNumber,
    quantity: params.quantity,
    unitCost: params.unitCost,
    rateVarianceReason: params.rateVarianceReason ?? existing.rateVarianceReason,
    status: existing.status,
  });
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }

  const now = new Date().toISOString();
  const actor = (params.actorName || 'کارشناس دفتر فنی').trim();
  const prevAmount = calculateExecutionReportAmount(existing.quantity, existing.unitCost);
  const newAmount = validation.computedAmount;
  const affectedIds = issuedRefs.map((s) => s.statementId);

  const historyEntry = buildExecutionReportHistoryEntry({
    action: issuedRefs.length > 0 ? 'اصلاح اعلام استفاده‌شده در صورت‌وضعیت صادرشده' : 'اصلاح اعلام کارکرد',
    summary: `مقدار: ${existing.quantity} → ${params.quantity} | نرخ: ${existing.unitCost.toLocaleString('en-US')} → ${params.unitCost.toLocaleString('en-US')} | مبلغ: ${prevAmount.toLocaleString('en-US')} → ${newAmount.toLocaleString('en-US')} | دلیل: ${cleanReason}`,
    previousQuantity: safeNum(existing.quantity),
    newQuantity: safeNum(params.quantity),
    previousUnitCost: safeNum(existing.unitCost),
    newUnitCost: safeNum(params.unitCost),
    previousAmount: prevAmount,
    newAmount,
    reason: cleanReason,
    actorName: actor,
    affectedStatementIds: affectedIds,
  });

  const updatedReport: WorkOrderExecutionReport = {
    ...existing,
    quantity: safeNum(params.quantity),
    unitCost: safeNum(params.unitCost),
    computedAmount: newAmount,
    reportDate: params.reportDate,
    description: params.description.trim(),
    rateVarianceReason: params.rateVarianceReason?.trim() || existing.rateVarianceReason,
    linkedDocumentIds:
      params.linkedDocumentIds !== undefined
        ? dedupeIds(params.linkedDocumentIds)
        : existing.linkedDocumentIds,
    linkedAttachmentIds:
      params.linkedAttachmentIds !== undefined
        ? dedupeIds(params.linkedAttachmentIds)
        : existing.linkedAttachmentIds,
    linkedWorkOrderIds:
      params.linkedWorkOrderIds !== undefined
        ? dedupeIds(params.linkedWorkOrderIds)
        : existing.linkedWorkOrderIds,
    linkedReportIds:
      params.linkedReportIds !== undefined
        ? dedupeIds(params.linkedReportIds).filter((id) => id !== existing.id)
        : existing.linkedReportIds,
    linkedActionIds:
      params.linkedActionIds !== undefined
        ? dedupeIds(params.linkedActionIds)
        : existing.linkedActionIds,
    linkedStatementIds:
      params.linkedStatementIds !== undefined
        ? dedupeIds(params.linkedStatementIds)
        : existing.linkedStatementIds,
    linkedProjectStatementIds:
      params.linkedProjectStatementIds !== undefined
        ? dedupeIds(params.linkedProjectStatementIds)
        : existing.linkedProjectStatementIds,
    linkedTopicIds:
      params.linkedTopicIds !== undefined
        ? dedupeIds(params.linkedTopicIds)
        : existing.linkedTopicIds,
    linkedReviewDossierIds:
      params.linkedReviewDossierIds !== undefined
        ? dedupeIds(params.linkedReviewDossierIds)
        : existing.linkedReviewDossierIds,
    linkedFormSubmissionIds:
      params.linkedFormSubmissionIds !== undefined
        ? dedupeIds(params.linkedFormSubmissionIds)
        : existing.linkedFormSubmissionIds,
    needsStatementAmendmentReview:
      issuedRefs.length > 0 ? true : existing.needsStatementAmendmentReview,
    statementAmendmentNote:
      issuedRefs.length > 0
        ? `اصلاح‌شده پس از صدور صورت‌وضعیت (${issuedRefs.map((s) => s.statementNumber).join('، ')}) — دلیل: ${cleanReason}`
        : existing.statementAmendmentNote,
    changeHistory: [...(existing.changeHistory ?? []), historyEntry],
    updatedAt: now,
  };

  return {
    ok: true,
    report: updatedReport,
    affectedIssuedStatements: issuedRefs,
    ledger: {
      ...params.ledger,
      executionReports: (params.ledger.executionReports ?? []).map((r) =>
        r.id === existing.id ? updatedReport : r
      ),
      updatedAt: now,
    },
  };
}

export function applyExecutionReportDecision(params: {
  ledger: ProjectCostControlLedger;
  reportId: string;
  nextStatus: ExecutionReportStatus;
  note: string;
  actorName?: string;
}): MutationOutcome {
  const existing = (params.ledger.executionReports ?? []).find((r) => r.id === params.reportId);
  if (!existing) {
    return { ok: false, error: 'اعلام کارکرد یافت نشد.' };
  }
  const cleanNote = params.note.trim();
  if ((params.nextStatus === 'برگشت برای اصلاح' || params.nextStatus === 'ردشده') && !cleanNote) {
    return { ok: false, error: 'برای برگشت یا رد اعلام کارکرد، ثبت دلیل الزامی است.' };
  }

  const refs = getStatementReferencesForReport(params.ledger, existing.id);
  const issuedRefs = refs.filter((r) => r.isIssuedOrSent);
  const now = new Date().toISOString();
  const actor = (params.actorName || 'کارشناس دفتر فنی').trim();
  const amt = calculateExecutionReportAmount(existing.quantity, existing.unitCost);

  const updatedReport: WorkOrderExecutionReport = {
    ...existing,
    status: params.nextStatus,
    supervisorNote: cleanNote || existing.supervisorNote,
    technicalApprovedBy: params.nextStatus === 'تأیید فنی' ? actor : existing.technicalApprovedBy,
    technicalApprovedAt: params.nextStatus === 'تأیید فنی' ? now : existing.technicalApprovedAt,
    needsStatementAmendmentReview:
      issuedRefs.length > 0 && params.nextStatus !== 'تأیید فنی'
        ? true
        : existing.needsStatementAmendmentReview,
    statementAmendmentNote:
      issuedRefs.length > 0 && params.nextStatus !== 'تأیید فنی'
        ? `تغییر وضعیت به «${params.nextStatus}» پس از صدور صورت‌وضعیت (${issuedRefs.map((s) => s.statementNumber).join('، ')}) — دلیل: ${cleanNote}`
        : existing.statementAmendmentNote,
    changeHistory: [
      ...(existing.changeHistory ?? []),
      buildExecutionReportHistoryEntry({
        action: `تغییر وضعیت به «${params.nextStatus}»`,
        summary: `تغییر وضعیت از «${existing.status}» به «${params.nextStatus}»${cleanNote ? ` — توضیح: ${cleanNote}` : ''}`,
        previousQuantity: safeNum(existing.quantity),
        newQuantity: safeNum(existing.quantity),
        previousUnitCost: safeNum(existing.unitCost),
        newUnitCost: safeNum(existing.unitCost),
        previousAmount: amt,
        newAmount: amt,
        reason: cleanNote || undefined,
        actorName: actor,
        affectedStatementIds: issuedRefs.map((s) => s.statementId),
      }),
    ],
    updatedAt: now,
  };

  return {
    ok: true,
    report: updatedReport,
    affectedIssuedStatements: issuedRefs,
    ledger: {
      ...params.ledger,
      executionReports: (params.ledger.executionReports ?? []).map((r) =>
        r.id === existing.id ? updatedReport : r
      ),
      updatedAt: now,
    },
  };
}

export type UnifiedDocCategory =
  | 'قرارداد و الحاقیه'
  | 'ابلاغ و شروع پروژه'
  | 'نامه دستورکار'
  | 'اعلام کارکرد و هزینه'
  | 'فاکتور و سند مالی'
  | 'مکاتبات دفتر فنی و پیمانکار'
  | 'مرتبط با صورت‌وضعیت'
  | 'پیوست و تصویر';

export interface UnifiedDossierDocumentItem {
  id: string;
  sourceKind: 'document' | 'attachment';
  category: UnifiedDocCategory;
  title: string;
  letterNumber: string;
  date: string;
  status: string;
  description: string;
  workOrderIds: string[];
  reportIds: string[];
  statementIds: string[];
  documentRef?: DocumentItem;
  attachmentRef?: AttachmentRecord;
}

export function buildUnifiedDossierDocuments(params: {
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  ledger: ProjectCostControlLedger;
  legacyStatements: ProgressStatement[];
}): UnifiedDossierDocumentItem[] {
  const { projectDocs, projectAttachments, ledger, legacyStatements } = params;
  const items: UnifiedDossierDocumentItem[] = [];
  const docById = new Map(projectDocs.map((d) => [d.id, d]));

  // Map document/attachment IDs -> workOrders, executionReports, statements
  const woByDoc = new Map<string, Set<string>>();
  const woByAtt = new Map<string, Set<string>>();
  const repByDoc = new Map<string, Set<string>>();
  const repByAtt = new Map<string, Set<string>>();
  const stmtByAtt = new Map<string, Set<string>>();
  const stmtByDoc = new Map<string, Set<string>>();

  const add = (map: Map<string, Set<string>>, key: string | undefined, val: string) => {
    if (!key) return;
    const s = map.get(key) ?? new Set<string>();
    s.add(val);
    map.set(key, s);
  };

  for (const wo of ledger.workOrders ?? []) {
    add(woByDoc, wo.linkedDocumentId, wo.id);
    for (const did of wo.linkedDocumentIds ?? []) add(woByDoc, did, wo.id);
    for (const aid of wo.linkedAttachmentIds ?? []) add(woByAtt, aid, wo.id);
  }
  for (const rep of ledger.executionReports ?? []) {
    for (const did of rep.linkedDocumentIds ?? []) add(repByDoc, did, rep.id);
    for (const aid of rep.linkedAttachmentIds ?? []) add(repByAtt, aid, rep.id);
  }
  for (const st of ledger.projectStatements ?? []) {
    for (const ref of st.documentRefs ?? []) {
      if (ref.kind === 'پیوست') add(stmtByAtt, ref.id, st.id);
      if (ref.kind === 'گزارش اجرا') {
        const rep = (ledger.executionReports ?? []).find((r) => r.id === ref.id);
        for (const aid of rep?.linkedAttachmentIds ?? []) add(stmtByAtt, aid, st.id);
        for (const did of rep?.linkedDocumentIds ?? []) add(stmtByDoc, did, st.id);
      }
    }
  }
  for (const ls of legacyStatements) {
    for (const aid of ls.attachmentIds ?? []) add(stmtByAtt, aid, ls.id);
  }

  for (const d of projectDocs) {
    const woIds = Array.from(woByDoc.get(d.id) ?? []);
    const repIds = Array.from(repByDoc.get(d.id) ?? []);
    const stIds = Array.from(stmtByDoc.get(d.id) ?? []);
    const subjectText = d.subject || d.category || 'سند / نامه';
    let category: UnifiedDocCategory = 'مکاتبات دفتر فنی و پیمانکار';
    if (d.category === 'قرارداد') category = 'قرارداد و الحاقیه';
    else if (d.category === 'دستورکار' || woIds.length > 0) category = 'نامه دستورکار';
    else if (repIds.length > 0) category = 'اعلام کارکرد و هزینه';
    else if (stIds.length > 0) category = 'مرتبط با صورت‌وضعیت';
    else if (subjectText.includes('شروع') || subjectText.includes('ابلاغ'))
      category = 'ابلاغ و شروع پروژه';
    else if (subjectText.includes('فاکتور') || subjectText.includes('هزینه'))
      category = 'فاکتور و سند مالی';

    items.push({
      id: `doc:${d.id}`,
      sourceKind: 'document',
      category,
      title: subjectText,
      letterNumber: d.documentNumber || '',
      date: d.date || '',
      status: d.status || 'جاری',
      description: d.summary || '',
      workOrderIds: woIds,
      reportIds: repIds,
      statementIds: stIds,
      documentRef: d,
    });
  }

  const seenAttIds = new Set<string>();
  for (const att of projectAttachments) {
    if (!att || !att.id || seenAttIds.has(att.id)) continue;
    seenAttIds.add(att.id);
    const woIds = Array.from(woByAtt.get(att.id) ?? []);
    const repIds = Array.from(repByAtt.get(att.id) ?? []);
    const stIds = Array.from(stmtByAtt.get(att.id) ?? []);
    const linkedDoc = att.documentId ? docById.get(att.documentId) : undefined;
    let category: UnifiedDocCategory = 'پیوست و تصویر';
    if (repIds.length > 0) category = 'اعلام کارکرد و هزینه';
    else if (stIds.length > 0) category = 'مرتبط با صورت‌وضعیت';
    else if (woIds.length > 0) category = 'نامه دستورکار';
    else if ((att.documentType || '').includes('فاکتور') || (att.documentType || '').includes('هزینه'))
      category = 'فاکتور و سند مالی';
    else if ((att.documentType || '').includes('قرارداد')) category = 'قرارداد و الحاقیه';

    items.push({
      id: `att:${att.id}`,
      sourceKind: 'attachment',
      category,
      title: att.fileName || att.documentType || 'پیوست',
      letterNumber: att.documentNumber || linkedDoc?.documentNumber || '',
      date: att.documentDate || linkedDoc?.date || (att.createdAt ? att.createdAt.slice(0, 10) : ''),
      status: att.reviewStatus || att.documentType || 'پیوست‌شده',
      description: att.notes || '',
      workOrderIds: woIds,
      reportIds: repIds,
      statementIds: stIds,
      attachmentRef: att,
    });
  }

  items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return items;
}
