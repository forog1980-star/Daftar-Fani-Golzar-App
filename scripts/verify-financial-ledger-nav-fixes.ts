import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Project, ProjectBudget } from '../src/types';
import {
  computeProjectCostControlSummary,
  computeProjectReviewLedgerRows,
  computeWorkOrderApprovedProgress,
  createEmptyCostControlLedger,
} from '../src/modules/project-cost-control/calculations';
import {
  computeProjectExpenseTotals,
  upsertExpenseDocument,
} from '../src/modules/project-cost-control/expenseLedger';
import {
  computeEffectiveProjectConsumption,
  computeIntegratedProjectWorkflowSummary,
  syncExecutionReportsToReviewDossier,
  validateExecutionStageEntry,
} from '../src/modules/project-cost-control/integratedWorkflow';
import {
  approveGeneratedStatementBySupervisor,
  buildGeneratedStatementDraft,
  computeTechnicalOfficeProjectMetrics,
  issueGeneratedStatement,
  submitGeneratedStatementForSupervisor,
} from '../src/modules/project-cost-control/projectStatementsEngine';
import {
  CostControlItem,
  CostControlWorkOrder,
  ProjectCostControlLedger,
  WorkOrderExecutionReport,
} from '../src/modules/project-cost-control/types';

function makeProjectAndBudget(): { project: Project; budget: ProjectBudget } {
  const project: Project = {
    id: 'proj_exec_verify',
    code: 'PRJ-1405-EX',
    title: 'پروژه اعتبارسنجی منطق مالی و دفتر کل',
    category: 'عمرانی',
    type: 'احداث',
    location: 'گلزار شهدای تهران',
    status: 'در حال اجرا',
    priority: 'بالا',
    startDate: '2026-03-21',
    plannedEndDate: '2027-03-20',
    progressPercent: 0,
    contractAmount: 600_000_000_000,
    contractNumber: 'C-1405-99',
    contractor: 'شرکت پیمانکاری نمونه',
    supervisorName: 'مهندس ناظر مقیم',
    stages: [],
    createdAt: '2026-03-21T08:00:00Z',
    updatedAt: '2026-03-21T08:00:00Z',
  };
  const budget: ProjectBudget = {
    id: 'bud_exec_verify',
    projectId: project.id,
    fiscalYear: '1405',
    approvedCredit: 600_000_000_000,
    allocatedCredit: 600_000_000_000,
    notifiedCredit: 600_000_000_000,
    fundedCredit: 300_000_000_000,
    committedAmount: 30_000_000_000,
    notes: '',
    updatedAt: '2026-03-21T08:00:00Z',
  };
  return { project, budget };
}

function makeTopic(id: string, projectId: string, title: string, unit: string, qty: number, total: number, order: number): CostControlItem {
  return {
    id,
    projectId,
    title,
    unit,
    trackingMode: 'quantity',
    initialQuantity: qty,
    initialTotalCost: total,
    order,
    status: 'در حال اجرا',
    executionProgress: 0,
    createdAt: '2026-03-21T08:00:00Z',
    updatedAt: '2026-03-21T08:00:00Z',
  };
}

function makeWo(id: string, projectId: string, topicId: string, letter: string, qty: number, rate: number, unit: string): CostControlWorkOrder {
  return {
    id,
    projectId,
    itemId: topicId,
    linkedItemIds: [topicId],
    letterNumber: letter,
    internalNumber: letter,
    title: `دستورکار ${letter}`,
    occasion: `موضوع ${letter}`,
    orderDate: '2026-04-01',
    executorName: 'شرکت پیمانکاری نمونه',
    responsibleName: 'مهندس فنی',
    unit,
    quantity: qty,
    unitCost: rate,
    status: 'در حال اجرا',
    createdAt: '2026-04-01T08:00:00Z',
    updatedAt: '2026-04-01T08:00:00Z',
  };
}

function makeStage(
  id: string,
  projectId: string,
  wo: CostControlWorkOrder,
  qty: number,
  rate: number,
  date: string,
  status: WorkOrderExecutionReport['status'] = 'تأیید فنی'
): WorkOrderExecutionReport {
  return {
    id,
    projectId,
    workOrderId: wo.id,
    reportNumber: id.toUpperCase(),
    reportDate: date,
    periodStart: date,
    periodEnd: date,
    quantity: qty,
    unit: wo.unit || 'عدد',
    unitCost: rate,
    computedAmount: qty * rate,
    description: `مرحله ${id}`,
    status,
    hasRealExecutionReport: true,
    linkedItemIds: wo.linkedItemIds,
    createdAt: `${date}T08:00:00Z`,
    updatedAt: `${date}T08:00:00Z`,
  };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS [${passed}]: ${name}`);
}

// Scenario 1: 600B contract, 200 katibeh x 150M (30B), stages 50 + 50 + 100
check('Scenario 1: 600B contract, 200x150M WO, stages 50/50/100 -> remaining 592.5B / 585B / 570B without fake expense docs', () => {
  const { project, budget } = makeProjectAndBudget();
  const topic = makeTopic('t1', project.id, 'تأمین و نصب کتیبه', 'عدد', 200, 30_000_000_000, 1);
  const wo = makeWo('wo1', project.id, topic.id, 'WO-101', 200, 150_000_000, 'عدد');
  let ledger: ProjectCostControlLedger = {
    ...createEmptyCostControlLedger(project.id),
    items: [topic],
    workOrders: [wo],
  };

  // Stage 1: 50
  const r1 = makeStage('er-1', project.id, wo, 50, 150_000_000, '2026-04-10');
  ledger = syncExecutionReportsToReviewDossier({
    ledger: { ...ledger, executionReports: [r1] },
    workOrder: wo,
    projectTitle: project.title,
  });
  let wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger });
  let metrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  let gl = computeProjectReviewLedgerRows(project.id, ledger.reviewDossiers, { preset: 'all' }, { items: ledger.items, workOrders: ledger.workOrders });
  assert.equal(wf.totalCumulativeApprovedCostRial, 7_500_000_000);
  assert.equal(wf.totalExpenseDocsAmountRial, 0, 'Must NOT fabricate fake expense docs');
  assert.equal(wf.hasMissingFinancialDocsForAcceptedWork, true);
  assert.equal(wf.remainingProjectBudgetRial, 592_500_000_000);
  assert.equal(metrics.remainingBudgetRial, 592_500_000_000);
  assert.equal(gl.totalRows, 1);
  assert.equal(gl.totalAcceptedWorkAmount, 7_500_000_000);
  assert.equal(gl.totalExpenseDocsAmount, 0);
  assert.equal(gl.totalSubmittedStatementAmount, 0);
  assert.equal(gl.totalApprovedStatementAmount, 0);

  // Stage 2: +50 (cum 100)
  const r2 = makeStage('er-2', project.id, wo, 50, 150_000_000, '2026-04-20');
  ledger = syncExecutionReportsToReviewDossier({
    ledger: { ...ledger, executionReports: [r1, r2] },
    workOrder: wo,
    projectTitle: project.title,
  });
  wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger });
  metrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(wf.workOrders[0].approvedQuantity, 100);
  assert.equal(wf.workOrders[0].remainingQuantity, 100);
  assert.equal(wf.remainingProjectBudgetRial, 585_000_000_000);
  assert.equal(metrics.remainingBudgetRial, 585_000_000_000);

  // Stage 3: +100 (cum 200, remaining 0)
  const r3 = makeStage('er-3', project.id, wo, 100, 150_000_000, '2026-05-01');
  ledger = syncExecutionReportsToReviewDossier({
    ledger: { ...ledger, executionReports: [r1, r2, r3] },
    workOrder: wo,
    projectTitle: project.title,
  });
  wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger });
  metrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  gl = computeProjectReviewLedgerRows(project.id, ledger.reviewDossiers, { preset: 'all' }, { items: ledger.items, workOrders: ledger.workOrders });
  assert.equal(wf.workOrders[0].approvedQuantity, 200);
  assert.equal(wf.workOrders[0].remainingQuantity, 0);
  assert.equal(wf.totalCumulativeApprovedCostRial, 30_000_000_000);
  assert.equal(wf.remainingProjectBudgetRial, 570_000_000_000);
  assert.equal(metrics.remainingBudgetRial, 570_000_000_000);
  assert.equal(gl.totalRows, 1, 'Multiple stages must consolidate into 1 auto ledger row without duplication');
  assert.equal(gl.totalAcceptedWorkAmount, 30_000_000_000);

  // Reject extra stage beyond 200
  const extra = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: ledger.executionReports,
    quantity: 1,
    unitCost: 150_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(extra.valid, false);
});

// Scenario 2: Multi-WO + linked vs standalone expense docs (zero double-counting!)
check('Scenario 2: Multi-WO + linked expenses + standalone expenses deduct with zero double-count', () => {
  const { project, budget } = makeProjectAndBudget();
  const t1 = makeTopic('t1', project.id, 'کتیبه', 'عدد', 200, 30_000_000_000, 1);
  const t2 = makeTopic('t2', project.id, 'روشنایی', 'عدد', 100, 20_000_000_000, 2);
  const wo1 = makeWo('wo1', project.id, t1.id, 'WO-1', 200, 150_000_000, 'عدد'); // 30B
  const wo2 = makeWo('wo2', project.id, t2.id, 'WO-2', 100, 200_000_000, 'عدد'); // 20B

  let ledger: ProjectCostControlLedger = {
    ...createEmptyCostControlLedger(project.id),
    items: [t1, t2],
    workOrders: [wo1, wo2],
    executionReports: [
      makeStage('r1', project.id, wo1, 100, 150_000_000, '2026-04-10'), // 15B approved work on wo1
      makeStage('r2', project.id, wo2, 40, 200_000_000, '2026-04-12'),  // 8B approved work on wo2
    ],
  };

  // Linked expense on wo1 = 10B (<= 15B work -> effective(wo1) = 15B, NO double-deduct!)
  ledger = upsertExpenseDocument(ledger, {
    id: 'e1',
    title: 'فاکتور مرحله ۱ کتیبه',
    costCategory: 'مصالح',
    documentNumber: 'INV-1',
    documentDate: '2026-04-10',
    amount: 10_000_000_000,
    workOrderId: wo1.id,
  }).ledger;

  // Linked expense on wo2 = 12B (> 8B work -> effective(wo2) = 12B, actual billed cost captured!)
  ledger = upsertExpenseDocument(ledger, {
    id: 'e2',
    title: 'پیش‌خرید تجهیزات روشنایی',
    costCategory: 'مصالح',
    documentNumber: 'INV-2',
    documentDate: '2026-04-12',
    amount: 12_000_000_000,
    workOrderId: wo2.id,
  }).ledger;

  // Standalone project-level expense = 4B (always adds separately!)
  ledger = upsertExpenseDocument(ledger, {
    id: 'e3',
    title: 'هزینه تجهیز کارگاه عمومی',
    costCategory: 'نصب و اجرا',
    documentNumber: 'INV-3',
    documentDate: '2026-04-15',
    amount: 4_000_000_000,
  }).ledger;

  // First check unclassified honesty: NO blind max()!
  const totalsUnclassified = computeProjectExpenseTotals(ledger);
  const effUnclassified = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders,
    executionReports: ledger.executionReports,
    unifiedExpenses: totalsUnclassified,
  });
  assert.equal(effUnclassified.hasAmbiguousOverlap, true);
  assert.equal(effUnclassified.consumptionStatus, 'needs-review');
  assert.equal(effUnclassified.definiteEffectiveConsumedCreditRial, null);
  assert.equal(effUnclassified.ambiguousExpensesRial, 22_000_000_000);

  // Now explicitly classify:
  // e1 (10B) fully covers part of wo1's 15B approved work -> contributes 0 extra
  ledger = upsertExpenseDocument(ledger, {
    id: 'e1',
    title: 'فاکتور مرحله ۱ کتیبه',
    costCategory: 'مصالح',
    documentNumber: 'INV-1',
    documentDate: '2026-04-10',
    amount: 10_000_000_000,
    workOrderId: wo1.id,
    overlapClassification: 'covers-approved-work',
  }).ledger;

  // e2 (12B) on wo2 (8B approved work) has 8B covering + 4B independent -> contributes 4B extra
  ledger = upsertExpenseDocument(ledger, {
    id: 'e2',
    title: 'پیش‌خرید تجهیزات روشنایی',
    costCategory: 'مصالح',
    documentNumber: 'INV-2',
    documentDate: '2026-04-12',
    amount: 12_000_000_000,
    workOrderId: wo2.id,
    overlapClassification: 'partial-overlap',
    coveredWorkAmountRial: 8_000_000_000,
  }).ledger;

  const totals = computeProjectExpenseTotals(ledger);
  const eff = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders,
    executionReports: ledger.executionReports,
    unifiedExpenses: totals,
  });
  // Expected: 15B (wo1 work) + 8B (wo2 work) + 4B (independent part of e2) + 4B (standalone e3) = 31B -> remaining = 569B
  assert.equal(eff.hasAmbiguousOverlap, false);
  assert.equal(eff.consumptionStatus, 'confirmed');
  assert.equal(totals.totalActualExpenseRial, 26_000_000_000);
  assert.equal(eff.totalApprovedWorkRial, 23_000_000_000);
  assert.equal(eff.coveringExpensesRial, 18_000_000_000);
  assert.equal(eff.independentExpensesRial, 8_000_000_000);
  assert.equal(eff.effectiveConsumedCreditRial, 31_000_000_000);
  assert.equal(eff.definiteEffectiveConsumedCreditRial, 31_000_000_000);

  const wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger });
  const metrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(wf.remainingProjectBudgetRial, 569_000_000_000);
  assert.equal(metrics.remainingBudgetRial, 569_000_000_000);
});

// Scenario 3: Sequential statements never re-deduct or inflate remaining credit
check('Scenario 3: Sequential statements carry cumulative totals without re-deducting credit', () => {
  const { project, budget } = makeProjectAndBudget();
  const t1 = makeTopic('t1', project.id, 'کتیبه', 'عدد', 200, 30_000_000_000, 1);
  const wo1 = makeWo('wo1', project.id, t1.id, 'WO-1', 200, 150_000_000, 'عدد');
  const r1 = makeStage('s1', project.id, wo1, 50, 150_000_000, '2026-04-10');
  const r2 = makeStage('s2', project.id, wo1, 50, 150_000_000, '2026-04-20');
  let ledger: ProjectCostControlLedger = {
    ...createEmptyCostControlLedger(project.id),
    items: [t1],
    workOrders: [wo1],
    executionReports: [r1, r2],
  };

  const d1 = buildGeneratedStatementDraft({ project, budget, ledger, attachments: [], selectedReportIds: ['s1'], actorName: 'فنی' });
  assert.equal(d1.ok, true);
  ledger = submitGeneratedStatementForSupervisor({ ledger: d1.nextLedger, statementId: d1.statement!.id, actorName: 'فنی' }).nextLedger;
  ledger = approveGeneratedStatementBySupervisor({ ledger, statementId: d1.statement!.id, supervisorName: 'ناظر' }).nextLedger;
  ledger = issueGeneratedStatement({ ledger, statementId: d1.statement!.id, statementNumber: 'ST-1', issuedDate: '2026-04-12', issuedBy: 'فنی' }).nextLedger;

  const d2 = buildGeneratedStatementDraft({ project, budget, ledger, attachments: [], selectedReportIds: ['s2'], actorName: 'فنی' });
  assert.equal(d2.ok, true);
  assert.equal(d2.statement!.previousCumulativeAmountRial, 7_500_000_000);
  assert.equal(d2.statement!.currentPeriodAmountRial, 7_500_000_000);
  assert.equal(d2.statement!.cumulativeAmountRial, 15_000_000_000);

  const metrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger: d2.nextLedger });
  assert.equal(metrics.remainingBudgetRial, 585_000_000_000);
  assert.equal(d2.statement!.remainingBudgetRial, 585_000_000_000);
});

// Scenario 4 & 5: Dashboard, Ledger & Topic Charts heterogeneous unit safety
check('Scenario 4 & 5: Dashboard/Ledger parity & heterogeneous topic units never mixed', () => {
  const { project, budget } = makeProjectAndBudget();
  const t1 = makeTopic('t1', project.id, 'کتیبه', 'عدد', 200, 30_000_000_000, 1);
  const t2 = makeTopic('t2', project.id, 'سنگ‌کاری', 'مترمربع', 500, 25_000_000_000, 2);
  const wo1 = makeWo('wo1', project.id, t1.id, 'WO-1', 200, 150_000_000, 'عدد');
  const wo2 = makeWo('wo2', project.id, t2.id, 'WO-2', 500, 50_000_000, 'مترمربع');
  const ledger: ProjectCostControlLedger = {
    ...createEmptyCostControlLedger(project.id),
    items: [t1, t2],
    workOrders: [wo1, wo2],
    executionReports: [
      makeStage('r1', project.id, wo1, 50, 150_000_000, '2026-04-10'),
    ],
  };

  const summary = computeProjectCostControlSummary(project.id, ledger.items, ledger.workOrders);
  assert.equal(summary.isSingleQuantityUnit, false, 'عدد and مترمربع must NOT be combined');
  assert.equal(summary.unitSummaries.length, 2);
  const p1 = computeWorkOrderApprovedProgress(wo1, ledger.executionReports);
  assert.equal(p1.approvedQuantity, 50);
  assert.equal(p1.remainingQuantity, 150);
});

// Scenario 6: Static verification of UI labels, missing-doc badge, and single-step return routing
check('Scenario 6: UI source checks (no سود و زیان wording, ledger returnSubTab, status column, breakdown slot)', () => {
  const dashSrc = fs.readFileSync('src/modules/project-cost-control/components/DossierOverviewAndRelations.tsx', 'utf8');
  assert.ok(!dashSrc.includes('سود و زیان'), 'Dashboard must NOT use سود و زیان wording for remaining credit');
  assert.ok(dashSrc.includes('مانده نهایی پروژه / اعتبار باقی‌مانده'));
  assert.ok(dashSrc.includes('سند مالی ثبت نشده'));
  assert.ok(dashSrc.includes('formulaNote='));
  assert.ok(dashSrc.includes('breakdownContent='));

  const regSrc = fs.readFileSync('src/modules/project-cost-control/components/WorkOrderReviewDossierRegister.tsx', 'utf8');
  assert.ok(regSrc.includes('const [returnSubTab, setReturnSubTab]'));
  assert.ok(regSrc.includes("openDossierWorkspace(found, 'ledger')"));
  assert.ok(regSrc.includes('بازگشت به دفتر کل'));
  assert.ok(regSrc.includes('وضعیت پرونده'));
  assert.ok(regSrc.includes('سند مالی ثبت نشده'));

  const detailSrc = fs.readFileSync('src/components/projects/ProjectDetailView.tsx', 'utf8');
  assert.ok(detailSrc.includes('const popRegisterReturn = (targetIndex?: number)'));
  assert.ok(detailSrc.includes('pushReturnFromWorkOrders: true'));
});

console.log(`\nALL ${passed}/${passed} FINANCIAL, LEDGER & NAVIGATION VERIFICATION CHECKS PASSED.`);
