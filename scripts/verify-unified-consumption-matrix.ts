import assert from 'node:assert/strict';
import type { BudgetRecord, Project } from '../src/types';
import {
  classifyExpenseDocOverlap,
  computeEffectiveProjectConsumption,
  computeIntegratedProjectWorkflowSummary,
  computeProjectExpenseTotals,
  computeTechnicalOfficeProjectMetrics,
  computeTopicActualConsumptionSummary,
  createEmptyCostControlLedger,
  reconcileProjectDashboardAndLedger,
  upsertExpenseDocument,
} from '../src/modules/project-cost-control';
import type {
  CostControlItem,
  CostControlWorkOrder,
  ProjectCostControlLedger,
  WorkOrderExecutionReport,
} from '../src/modules/project-cost-control/types';

function makeBase() {
  const project: Project = {
    id: 'proj-matrix',
    code: 'PRJ-MTX-01',
    title: 'پروژه تست ماتریس مصرف مؤثر',
    category: 'عمرانی',
    status: 'در حال اجرا',
    priority: 'بالا',
    physicalProgress: 0,
    financialProgress: 0,
    startDate: '2026-04-01',
    endDate: '2026-12-29',
    contractAmount: 100_000_000,
    contractor: 'پیمانکار تست',
    supervisorName: 'ناظر تست',
    location: 'گلزار شهدا',
    description: 'داده مصنوعی آزمون',
    stages: [],
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
  };
  const budget: BudgetRecord = {
    id: 'bud-matrix',
    projectId: project.id,
    fiscalYear: '1405',
    approvedCredit: 50_000_000,
    allocatedCredit: 50_000_000,
    paidAmount: 0,
    committedAmount: 0,
    source: 'داخلی',
    notes: '',
    updatedAt: '2026-04-01T08:00:00.000Z',
  };
  const topic: CostControlItem = {
    id: 'topic-1',
    projectId: project.id,
    title: 'سنگ‌فرش آزمایشی',
    activityType: 'اجرایی',
    trackingMode: 'quantity',
    unit: 'متر مربع',
    initialQuantity: 50,
    initialTotalCost: 50_000_000,
    order: 1,
    executionProgress: 0,
    status: 'در حال اجرا',
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
  };
  const wo: CostControlWorkOrder = {
    id: 'wo-1',
    projectId: project.id,
    itemId: topic.id,
    linkedItemIds: [topic.id],
    letterNumber: 'WO-001',
    internalNumber: 'WO-001',
    title: 'دستورکار تست ماتریس',
    occasion: 'تست ماتریس',
    orderDate: '2026-04-02',
    executorName: 'پیمانکار تست',
    responsibleName: 'مهندس تست',
    quantity: 30,
    unit: 'متر مربع',
    unitCost: 1_000_000,
    status: 'در حال اجرا',
    createdAt: '2026-04-02T08:00:00.000Z',
    updatedAt: '2026-04-02T08:00:00.000Z',
  };
  const makeApprovedWork = (amountRial: number, qty = 10): WorkOrderExecutionReport => ({
    id: 'er-1',
    projectId: project.id,
    workOrderId: wo.id,
    reportNumber: 'ER-001',
    reportDate: '2026-04-10',
    periodStart: '2026-04-01',
    periodEnd: '2026-04-10',
    quantity: qty,
    unit: 'متر مربع',
    unitCost: qty > 0 ? amountRial / qty : 0,
    computedAmount: amountRial,
    status: 'تأیید فنی',
    hasRealExecutionReport: true,
    description: 'کارکرد تأییدشده تست',
    linkedItemIds: [topic.id],
    createdAt: '2026-04-10T08:00:00.000Z',
    updatedAt: '2026-04-10T08:00:00.000Z',
  });
  const baseLedger = (reports: WorkOrderExecutionReport[]): ProjectCostControlLedger => ({
    ...createEmptyCostControlLedger(project.id),
    items: [topic],
    workOrders: [wo],
    executionReports: reports,
  });
  return { project, budget, topic, wo, makeApprovedWork, baseLedger };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

// Matrix Row 1: 10M work / 0 doc -> 10M (confirmed)
check('Row 1: 10M approved work / 0 docs -> 10M confirmed', () => {
  const { project, budget, makeApprovedWork, baseLedger } = makeBase();
  const ledger = baseLedger([makeApprovedWork(10_000_000, 10)]);
  const eff = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders,
    executionReports: ledger.executionReports,
    unifiedExpenses: computeProjectExpenseTotals(ledger),
  });
  const topicActual = computeTopicActualConsumptionSummary(project.id, ledger);
  const wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger });
  const metrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(eff.consumptionStatus, 'confirmed');
  assert.equal(eff.definiteEffectiveConsumedCreditRial, 10_000_000);
  assert.equal(eff.effectiveConsumedCreditRial, 10_000_000);
  assert.equal(topicActual.definiteTotalEffectiveConsumedAmountRial, 10_000_000);
  assert.equal(topicActual.definiteTotalRemainingAmountRial, 40_000_000);
  assert.equal(wf.definiteRemainingBudgetRial, 40_000_000);
  assert.equal(metrics.definiteRemainingBudgetRial, 40_000_000);
});

// Matrix Row 2: 0 work / 5M independent doc -> 5M (confirmed)
check('Row 2: 0 work / 5M independent doc -> 5M confirmed', () => {
  const { project, budget, topic, baseLedger } = makeBase();
  const ledger = upsertExpenseDocument(baseLedger([]), {
    id: 'd-ind',
    title: 'خرید مستقل مصالح',
    costCategory: 'مصالح',
    documentNumber: 'IND-1',
    documentDate: '2026-04-12',
    amount: 5_000_000,
    itemId: topic.id,
    overlapClassification: 'independent',
  }).ledger;
  const eff = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders,
    executionReports: ledger.executionReports,
    unifiedExpenses: computeProjectExpenseTotals(ledger),
  });
  const topicActual = computeTopicActualConsumptionSummary(project.id, ledger);
  const wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger });
  assert.equal(eff.consumptionStatus, 'confirmed');
  assert.equal(eff.definiteEffectiveConsumedCreditRial, 5_000_000);
  assert.equal(topicActual.definiteTotalEffectiveConsumedAmountRial, 5_000_000);
  assert.equal(wf.definiteRemainingBudgetRial, 45_000_000);
});

// Matrix Row 3: 10M work / 10M full overlap -> 10M (confirmed)
check('Row 3: 10M work / 10M covers-approved-work -> 10M confirmed (no double count)', () => {
  const { project, budget, wo, makeApprovedWork, baseLedger } = makeBase();
  const ledger = upsertExpenseDocument(baseLedger([makeApprovedWork(10_000_000, 10)]), {
    id: 'd-cov',
    title: 'فاکتور مستند همان کارکرد',
    costCategory: 'مصالح',
    documentNumber: 'COV-1',
    documentDate: '2026-04-12',
    amount: 10_000_000,
    workOrderId: wo.id,
    overlapClassification: 'covers-approved-work',
  }).ledger;
  const eff = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders,
    executionReports: ledger.executionReports,
    unifiedExpenses: computeProjectExpenseTotals(ledger),
  });
  const topicActual = computeTopicActualConsumptionSummary(project.id, ledger);
  const recon = reconcileProjectDashboardAndLedger({
    project,
    budget,
    ledger,
  });
  assert.equal(eff.consumptionStatus, 'confirmed');
  assert.equal(eff.definiteEffectiveConsumedCreditRial, 10_000_000);
  assert.equal(topicActual.definiteTotalEffectiveConsumedAmountRial, 10_000_000);
  assert.equal(recon.definiteEffectiveConsumedCreditRial, 10_000_000);
  assert.equal(recon.effectiveConsumptionStatus, 'confirmed');
  assert.equal(recon.effectiveConsumedCreditRial, 10_000_000);
  assert.equal(recon.topicApprovedWorkRial, 10_000_000);
  assert.equal(recon.hasAmbiguousOverlap, false);
});

// Matrix Row 4: 10M work / 7M partial overlap (5M covering + 2M independent) -> 12M (confirmed)
check('Row 4: 10M work / 7M partial (5M covering + 2M independent) -> 12M confirmed', () => {
  const { project, budget, wo, makeApprovedWork, baseLedger } = makeBase();
  const ledger = upsertExpenseDocument(baseLedger([makeApprovedWork(10_000_000, 10)]), {
    id: 'd-part',
    title: 'فاکتور ترکیبی',
    costCategory: 'مصالح',
    documentNumber: 'PRT-1',
    documentDate: '2026-04-12',
    amount: 7_000_000,
    workOrderId: wo.id,
    overlapClassification: 'partial-overlap',
    coveredWorkAmountRial: 5_000_000,
  }).ledger;
  const eff = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders,
    executionReports: ledger.executionReports,
    unifiedExpenses: computeProjectExpenseTotals(ledger),
  });
  const topicActual = computeTopicActualConsumptionSummary(project.id, ledger);
  const wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger });
  assert.equal(eff.consumptionStatus, 'confirmed');
  assert.equal(eff.coveringExpensesRial, 5_000_000);
  assert.equal(eff.independentExpensesRial, 2_000_000);
  assert.equal(eff.definiteEffectiveConsumedCreditRial, 12_000_000);
  assert.equal(topicActual.definiteTotalEffectiveConsumedAmountRial, 12_000_000);
  assert.equal(topicActual.definiteTotalRemainingAmountRial, 38_000_000);
  assert.equal(wf.definiteRemainingBudgetRial, 38_000_000);
});

// Matrix Row 5: 10M work / 7M unknown overlap -> needs-review, definite=null, min=10M, max=17M
check('Row 5: 10M work / 7M unknown overlap -> needs-review, definite=null (NO blind max!)', () => {
  const { project, budget, wo, makeApprovedWork, baseLedger } = makeBase();
  const ledger = upsertExpenseDocument(baseLedger([makeApprovedWork(10_000_000, 10)]), {
    id: 'd-unk',
    title: 'فاکتور نامشخص هم‌پوشانی',
    costCategory: 'مصالح',
    documentNumber: 'UNK-1',
    documentDate: '2026-04-12',
    amount: 7_000_000,
    workOrderId: wo.id,
    // overlapClassification omitted -> unknown
  }).ledger;
  const eff = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders,
    executionReports: ledger.executionReports,
    unifiedExpenses: computeProjectExpenseTotals(ledger),
  });
  const topicActual = computeTopicActualConsumptionSummary(project.id, ledger);
  const wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger });
  const metrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  const recon = reconcileProjectDashboardAndLedger({
    project,
    budget,
    ledger,
    workflowSummary: wf,
  });

  assert.equal(eff.hasAmbiguousOverlap, true);
  assert.equal(eff.consumptionStatus, 'needs-review');
  assert.equal(eff.definiteEffectiveConsumedCreditRial, null);
  assert.equal(eff.minPossibleConsumedRial, 10_000_000);
  assert.equal(eff.maxPossibleConsumedRial, 17_000_000);
  assert.equal(topicActual.anyNeedsOverlapReview, true);
  assert.equal(topicActual.definiteTotalEffectiveConsumedAmountRial, null);
  assert.equal(topicActual.definiteTotalRemainingAmountRial, null);
  assert.equal(wf.definiteEffectiveConsumedCreditRial, null);
  assert.equal(wf.definiteRemainingBudgetRial, null);
  assert.equal(metrics.definiteRemainingBudgetRial, null);
  assert.equal(recon.effectiveConsumptionStatus, 'needs-review');
  assert.equal(recon.definiteEffectiveConsumedCreditRial, null);
});

// Edge cases: voided doc excluded, excess covering doc flagged, direct classifier sanity
check('Edge cases: voided doc excluded & excess covering amount flagged', () => {
  const { project, wo, makeApprovedWork, baseLedger } = makeBase();
  let ledger = upsertExpenseDocument(baseLedger([makeApprovedWork(10_000_000, 10)]), {
    id: 'd-void',
    title: 'سند باطل‌شده',
    costCategory: 'مصالح',
    documentNumber: 'VOID-1',
    documentDate: '2026-04-12',
    amount: 9_000_000,
    workOrderId: wo.id,
    status: 'باطل‌شده',
  }).ledger;
  const effVoid = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders,
    executionReports: ledger.executionReports,
    unifiedExpenses: computeProjectExpenseTotals(ledger),
  });
  assert.equal(effVoid.consumptionStatus, 'confirmed');
  assert.equal(effVoid.definiteEffectiveConsumedCreditRial, 10_000_000);

  // Direct classifier sanity
  const covRes = classifyExpenseDocOverlap({
    status: 'فعال',
    amount: 10_000_000,
    workOrderId: wo.id,
    overlapClassification: 'covers-approved-work',
    isLinkedToActiveWorkOrder: true,
    workOrderHasApprovedWork: true,
  });
  assert.equal(covRes.coveringAmountRial, 10_000_000);
  assert.equal(covRes.ambiguousAmountRial, 0);

  // Excess covering: 15M covers-approved-work vs 10M approved work -> 5M excess flagged ambiguous!
  const ledgerExcess = upsertExpenseDocument(baseLedger([makeApprovedWork(10_000_000, 10)]), {
    id: 'd-excess',
    title: 'فاکتور پوشش مازاد بر کارکرد',
    costCategory: 'مصالح',
    documentNumber: 'EXC-1',
    documentDate: '2026-04-12',
    amount: 15_000_000,
    workOrderId: wo.id,
    overlapClassification: 'covers-approved-work',
  }).ledger;
  const effExcess = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledgerExcess.workOrders,
    executionReports: ledgerExcess.executionReports,
    unifiedExpenses: computeProjectExpenseTotals(ledgerExcess),
  });
  assert.equal(effExcess.hasAmbiguousOverlap, true);
  assert.equal(effExcess.consumptionStatus, 'needs-review');
  assert.equal(effExcess.ambiguousExpensesRial, 5_000_000);
  assert.equal(effExcess.definiteEffectiveConsumedCreditRial, null);
});

console.log(`\nALL ${passed} UNIFIED CONSUMPTION MATRIX TESTS PASSED.`);
