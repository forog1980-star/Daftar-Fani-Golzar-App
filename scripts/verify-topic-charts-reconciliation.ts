import assert from 'node:assert/strict';
import {
  computeProjectExecutionSummary,
  computeWorkOrderApprovedProgress,
  computeWorkOrderExecutionSummary,
  createEmptyCostControlLedger,
} from '../src/modules/project-cost-control/calculations';
import {
  computeTopicActualConsumptionSummary,
  reconcileProjectDashboardAndLedger,
  syncExecutionReportsToReviewDossier,
} from '../src/modules/project-cost-control/integratedWorkflow';
import type { Project, ProjectBudget } from '../src/types';
import type {
  CostControlItem,
  CostControlWorkOrder,
  ProjectCostControlLedger,
  ProjectExpenseDocument,
  WorkOrderExecutionReport,
} from '../src/modules/project-cost-control/types';

const PID = 'test_topic_charts_proj';
const NOW = '2026-12-29T08:00:00.000Z';

function makeTopic(overrides: Partial<CostControlItem> & { id: string; title: string }): CostControlItem {
  return {
    projectId: PID,
    trackingMode: 'quantity',
    unit: 'عدد',
    initialQuantity: 0,
    initialTotalCost: 0,
    initialUnitCost: 0,
    executionProgress: 0,
    status: 'در حال اجرا',
    order: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeWo(
  overrides: Partial<CostControlWorkOrder> & {
    id: string;
    quantity: number;
    unitCost: number;
    linkedItemIds: string[];
  }
): CostControlWorkOrder {
  return {
    projectId: PID,
    letterNumber: `WO-${overrides.id}`,
    letterDate: '2026-12-01',
    subject: overrides.id,
    unit: 'عدد',
    totalCost: overrides.quantity * overrides.unitCost,
    status: 'در حال اجرا',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeReport(
  overrides: Partial<WorkOrderExecutionReport> & {
    id: string;
    workOrderId: string;
    quantity: number;
    unitCost: number;
    status: WorkOrderExecutionReport['status'];
  }
): WorkOrderExecutionReport {
  return {
    projectId: PID,
    reportNumber: `REP-${overrides.id}`,
    reportDate: '2026-12-10',
    unit: 'عدد',
    computedAmount: overrides.quantity * overrides.unitCost,
    description: 'گزارش تستی',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeExpense(
  overrides: Partial<ProjectExpenseDocument> & {
    id: string;
    amount: number;
    title: string;
  }
): ProjectExpenseDocument {
  return {
    projectId: PID,
    costCategory: 'مصالح',
    documentDate: '2026-12-15',
    status: 'فعال',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function buildLedger(partial: Partial<ProjectCostControlLedger>): ProjectCostControlLedger {
  return {
    ...createEmptyCostControlLedger(PID),
    ...partial,
  };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

// Scenario 1: Topic 500, WO1 200, approved 50 (+ unapproved statuses ignored)
check('Scenario 1: qty 500, WO 200, approved 50 => remaining 450 (not 300), WO rem 150', () => {
  const topic = makeTopic({ id: 't1', title: 'موضوع ۱', initialQuantity: 500, initialTotalCost: 500_000_000 });
  const wo1 = makeWo({ id: 'w1', quantity: 200, unitCost: 1_000_000, linkedItemIds: ['t1'] });
  const ledger = buildLedger({
    items: [topic],
    workOrders: [wo1],
    executionReports: [
      makeReport({ id: 'r1', workOrderId: 'w1', quantity: 50, unitCost: 1_000_000, status: 'تأیید فنی' }),
      makeReport({ id: 'r2', workOrderId: 'w1', quantity: 25, unitCost: 1_000_000, status: 'ثبت اولیه گزارش اجرا' }),
      makeReport({ id: 'r3', workOrderId: 'w1', quantity: 20, unitCost: 1_000_000, status: 'در انتظار بررسی' }),
      makeReport({ id: 'r4', workOrderId: 'w1', quantity: 15, unitCost: 1_000_000, status: 'برگشت برای اصلاح' }),
      makeReport({ id: 'r5', workOrderId: 'w1', quantity: 10, unitCost: 1_000_000, status: 'ردشده' }),
    ],
  });

  const summary = computeTopicActualConsumptionSummary(PID, ledger);
  const t = summary.byTopicId['t1'];
  assert.equal(t.initialQuantity, 500);
  assert.equal(t.committedQuantity, 200);
  assert.equal(t.recordedQuantity, 95); // 50 approved + 25 draft + 20 pending
  assert.equal(t.approvedQuantity, 50); // strictly approved only!
  assert.equal(t.remainingQuantity, 450);
  assert.equal(t.initialVsCommittedQtyDiff, 300);
  assert.equal(t.qtyConsumedPercent, 10);
  assert.equal(t.qtyRemainingPercent, 90);

  const prog = computeWorkOrderApprovedProgress(wo1, ledger.executionReports);
  assert.equal(prog.approvedQuantity, 50);
  assert.equal(prog.remainingQuantity, 150);
});

// Scenario 2: Same WO 200 with 3 approved stages: 50 + 50 + 100
check('Scenario 2: 3 stages (50+50+100) approved => approved 200, WO rem 0, topic rem 300', () => {
  const topic = makeTopic({ id: 't1', title: 'موضوع ۱', initialQuantity: 500, initialTotalCost: 500_000_000 });
  const wo1 = makeWo({ id: 'w1', quantity: 200, unitCost: 1_000_000, linkedItemIds: ['t1'] });
  const ledger = buildLedger({
    items: [topic],
    workOrders: [wo1],
    executionReports: [
      makeReport({ id: 'r1', workOrderId: 'w1', quantity: 50, unitCost: 1_000_000, status: 'تأیید فنی' }),
      makeReport({ id: 'r2', workOrderId: 'w1', quantity: 50, unitCost: 1_000_000, status: 'تأیید فنی' }),
      makeReport({ id: 'r3', workOrderId: 'w1', quantity: 100, unitCost: 1_000_000, status: 'تأیید فنی' }),
    ],
  });

  const summary = computeTopicActualConsumptionSummary(PID, ledger);
  const t = summary.byTopicId['t1'];
  assert.equal(t.approvedQuantity, 200);
  assert.equal(t.remainingQuantity, 300);
  assert.equal(t.qtyConsumedPercent, 40);
  assert.equal(t.qtyRemainingPercent, 60);

  const prog = computeWorkOrderApprovedProgress(wo1, ledger.executionReports);
  assert.equal(prog.approvedQuantity, 200);
  assert.equal(prog.remainingQuantity, 0);
});

// Scenario 3: Multiple work orders (200 + 200 = 400 committed, 50 + 50 = 100 approved)
check('Scenario 3: multi-WO (200 + 200 committed, 50 + 50 approved) => topic rem 400, WO rem 300', () => {
  const topic = makeTopic({ id: 't1', title: 'موضوع ۱', initialQuantity: 500, initialTotalCost: 500_000_000 });
  const wo1 = makeWo({ id: 'w1', quantity: 200, unitCost: 1_000_000, linkedItemIds: ['t1'] });
  const wo2 = makeWo({ id: 'w2', quantity: 200, unitCost: 1_000_000, linkedItemIds: ['t1'] });
  const ledger = buildLedger({
    items: [topic],
    workOrders: [wo1, wo2],
    executionReports: [
      makeReport({ id: 'r1', workOrderId: 'w1', quantity: 50, unitCost: 1_000_000, status: 'تأیید فنی' }),
      makeReport({ id: 'r2', workOrderId: 'w2', quantity: 50, unitCost: 1_000_000, status: 'تأیید فنی' }),
    ],
  });

  const summary = computeTopicActualConsumptionSummary(PID, ledger);
  const t = summary.byTopicId['t1'];
  assert.equal(t.committedQuantity, 400);
  assert.equal(t.approvedQuantity, 100);
  assert.equal(t.remainingQuantity, 400);
  assert.equal(t.initialVsCommittedQtyDiff, 100);
  assert.equal(t.qtyConsumedPercent, 20);
  assert.equal(summary.unitSummaries[0].approvedQuantity, 100);
  assert.equal(summary.unitSummaries[0].committedQuantity, 400);
  assert.equal(summary.unitSummaries[0].remainingQuantity, 400);

  const woRemTotal =
    computeWorkOrderApprovedProgress(wo1, ledger.executionReports).remainingQuantity +
    computeWorkOrderApprovedProgress(wo2, ledger.executionReports).remainingQuantity;
  assert.equal(woRemTotal, 300);
});

// Scenario 4: Financial scenario (60B initial, 30B WO commitment, 15M approved, 0 expense docs)
check('Scenario 4: financial 60B initial, 30B WO commitment, 15M approved, 0 expenses => rem 59,985,000,000', () => {
  const topic = makeTopic({
    id: 't_fin',
    title: 'موضوع ریالی',
    trackingMode: 'cost-only',
    initialQuantity: 0,
    initialTotalCost: 60_000_000_000,
  });
  const wo = makeWo({
    id: 'w_fin',
    quantity: 1,
    unitCost: 30_000_000_000,
    linkedItemIds: ['t_fin'],
  });
  const ledger = buildLedger({
    items: [topic],
    workOrders: [wo],
    executionReports: [
      makeReport({
        id: 'r_fin',
        workOrderId: 'w_fin',
        quantity: 1,
        unitCost: 15_000_000,
        status: 'تأیید فنی',
      }),
    ],
    expenseDocuments: [],
  });

  const summary = computeTopicActualConsumptionSummary(PID, ledger);
  const t = summary.byTopicId['t_fin'];
  assert.equal(t.initialTotalCost, 60_000_000_000);
  assert.equal(t.committedTotalCost, 30_000_000_000);
  assert.equal(t.approvedAmount, 15_000_000);
  assert.equal(t.expenseDocsAmountRial, 0);
  assert.equal(t.effectiveConsumedAmountRial, 15_000_000);
  assert.equal(t.remainingAmountAfterEffectiveRial, 59_985_000_000);
  assert.equal(t.needsOverlapReview, false);
  assert.equal(summary.totalRemainingAfterEffectiveRial, 59_985_000_000);
  assert.equal(summary.totalCommittedCost, 30_000_000_000);
  assert.equal(summary.totalApprovedAmount, 15_000_000);
  assert.equal(summary.anyNeedsOverlapReview, false);
});

// Scenario 5: Duplicate report ID & duplicate WO ID deduplication + multi-topic split
check('Scenario 5: duplicate report ID and duplicate WO ID counted once; multi-topic split exact', () => {
  const tA = makeTopic({ id: 'tA', title: 'موضوع الف', initialQuantity: 100, initialTotalCost: 100_000_000 });
  const tB = makeTopic({ id: 'tB', title: 'موضوع ب', initialQuantity: 100, initialTotalCost: 100_000_000 });
  const sharedWo = makeWo({
    id: 'w_shared',
    quantity: 100,
    unitCost: 1_000_000,
    linkedItemIds: ['tA', 'tB'],
    topicAllocations: [
      { itemId: 'tA', percent: 60 },
      { itemId: 'tB', percent: 40 },
    ],
  });
  const dupReport = makeReport({
    id: 'r_dup',
    workOrderId: 'w_shared',
    quantity: 50,
    unitCost: 1_000_000,
    status: 'تأیید فنی',
  });
  const ledger = buildLedger({
    items: [tA, tB],
    workOrders: [sharedWo, { ...sharedWo }], // intentionally duplicated WO entry
    executionReports: [dupReport, { ...dupReport }], // intentionally duplicated report ID
  });

  const woSum = computeWorkOrderExecutionSummary(sharedWo, ledger.executionReports);
  assert.equal(woSum.approvedQuantity, 50);
  assert.equal(woSum.approvedAmount, 50_000_000);
  assert.equal(woSum.totalReportsCount, 1);

  const prog = computeWorkOrderApprovedProgress(sharedWo, ledger.executionReports);
  assert.equal(prog.approvedQuantity, 50);
  assert.equal(prog.remainingQuantity, 50);

  const execSum = computeProjectExecutionSummary(PID, ledger.items, ledger.workOrders, ledger.executionReports);
  assert.equal(execSum.totalApprovedAmount, 50_000_000);
  assert.equal(execSum.byTopic['tA'].approvedQuantity, 30);
  assert.equal(execSum.byTopic['tB'].approvedQuantity, 20);
  assert.equal(execSum.byTopic['tA'].approvedAmount, 30_000_000);
  assert.equal(execSum.byTopic['tB'].approvedAmount, 20_000_000);

  const topicSum = computeTopicActualConsumptionSummary(PID, ledger);
  assert.equal(topicSum.byTopicId['tA'].approvedQuantity, 30);
  assert.equal(topicSum.byTopicId['tA'].remainingQuantity, 70);
  assert.equal(topicSum.byTopicId['tB'].approvedQuantity, 20);
  assert.equal(topicSum.byTopicId['tB'].remainingQuantity, 80);
  assert.equal(topicSum.totalApprovedAmount, 50_000_000);
});

// Scenario 6: Overlap transparency — standalone topic expense vs ambiguous WO-linked expense
check('Scenario 6: standalone topic expense adds cleanly; WO-linked expense + approved work flags overlap review', () => {
  const topic = makeTopic({
    id: 't_ov',
    title: 'موضوع هم‌پوشانی',
    trackingMode: 'cost-only',
    initialTotalCost: 20_000_000_000,
  });
  const wo = makeWo({
    id: 'w_ov',
    quantity: 1,
    unitCost: 15_000_000_000,
    linkedItemIds: ['t_ov'],
  });
  const ledgerStandalone = buildLedger({
    items: [topic],
    workOrders: [wo],
    executionReports: [
      makeReport({ id: 'r_ov1', workOrderId: 'w_ov', quantity: 1, unitCost: 10_000_000_000, status: 'تأیید فنی' }),
    ],
    expenseDocuments: [
      makeExpense({ id: 'e_standalone', title: 'خرید مستقل موضوع', amount: 2_000_000_000, itemId: 't_ov' }),
    ],
  });
  const s1 = computeTopicActualConsumptionSummary(PID, ledgerStandalone);
  assert.equal(s1.byTopicId['t_ov'].needsOverlapReview, false);
  assert.equal(s1.byTopicId['t_ov'].effectiveConsumedAmountRial, 12_000_000_000);
  assert.equal(s1.byTopicId['t_ov'].remainingAmountAfterEffectiveRial, 8_000_000_000);

  const ledgerAmbiguous = buildLedger({
    ...ledgerStandalone,
    expenseDocuments: [
      ...(ledgerStandalone.expenseDocuments ?? []),
      makeExpense({ id: 'e_wo', title: 'فاکتور متصل به دستورکار', amount: 7_000_000_000, workOrderId: 'w_ov', itemId: 't_ov' }),
    ],
  });
  const s2 = computeTopicActualConsumptionSummary(PID, ledgerAmbiguous);
  assert.equal(s2.byTopicId['t_ov'].needsOverlapReview, true);
  assert.equal(s2.anyNeedsOverlapReview, true);
  assert.equal(s2.byTopicId['t_ov'].ambiguousWoExpensesRial, 7_000_000_000);
  assert.equal(s2.byTopicId['t_ov'].expenseDocsAmountRial, 9_000_000_000);
  assert.equal(s2.byTopicId['t_ov'].effectiveConsumedAmountRial, 12_000_000_000);
  assert.ok(s2.byTopicId['t_ov'].overlapReviewReason);
});

// Scenario 7: Heterogeneous units are NEVER combined
check('Scenario 7: heterogeneous units remain strictly separated', () => {
  const t1 = makeTopic({ id: 'u1', title: 'کتاب', unit: 'جلد', initialQuantity: 100, initialTotalCost: 10_000_000 });
  const t2 = makeTopic({ id: 'u2', title: 'کف‌سازی', unit: 'مترمربع', initialQuantity: 250, initialTotalCost: 20_000_000 });
  const w1 = makeWo({ id: 'wu1', quantity: 50, unit: 'جلد', unitCost: 100_000, linkedItemIds: ['u1'] });
  const w2 = makeWo({ id: 'wu2', quantity: 100, unit: 'مترمربع', unitCost: 80_000, linkedItemIds: ['u2'] });
  const ledger = buildLedger({
    items: [t1, t2],
    workOrders: [w1, w2],
    executionReports: [
      makeReport({ id: 'ru1', workOrderId: 'wu1', quantity: 20, unit: 'جلد', unitCost: 100_000, status: 'تأیید فنی' }),
      makeReport({ id: 'ru2', workOrderId: 'wu2', quantity: 40, unit: 'مترمربع', unitCost: 80_000, status: 'تأیید فنی' }),
    ],
  });
  const s = computeTopicActualConsumptionSummary(PID, ledger);
  assert.equal(s.hasHeterogeneousUnits, true);
  assert.equal(s.isSingleQuantityUnit, false);
  assert.equal(s.unitSummaries.length, 2);
  const vol = s.unitSummaries.find((u) => u.unit === 'جلد')!;
  const sqm = s.unitSummaries.find((u) => u.unit === 'مترمربع')!;
  assert.equal(vol.approvedQuantity, 20);
  assert.equal(vol.remainingQuantity, 80);
  assert.equal(sqm.approvedQuantity, 40);
  assert.equal(sqm.remainingQuantity, 210);
});

const mockProject: Project = {
  id: PID,
  code: 'TF-TEST',
  title: 'پروژه آزمون یکپارچگی',
  type: 'اجرایی',
  status: 'در حال اجرا',
  location: 'تهران',
  contractor: 'مجری آزمون',
  supervisorName: 'ناظر آزمون',
  responsibleDepartment: 'دفتر فنی',
  contractAmount: 100_000_000_000,
  contractAmendments: [],
  stages: [],
  createdAt: NOW,
  updatedAt: NOW,
} as unknown as Project;

const mockBudget: ProjectBudget = {
  id: 'b_test',
  projectId: PID,
  approvedCredit: 100_000_000_000,
  allocatedCredit: 100_000_000_000,
  fundedCredit: 100_000_000_000,
} as unknown as ProjectBudget;

// Scenario 8: Auto-synced dossier reconciles cleanly with Dashboard workflow & expense ledger
check('Scenario 8: reconcileProjectDashboardAndLedger passes cleanly when dossier matches approved stages and expenses', () => {
  const topic = makeTopic({ id: 't8', title: 'موضوع ۸', initialQuantity: 500, initialTotalCost: 60_000_000_000 });
  const wo = makeWo({ id: 'w8', quantity: 200, unitCost: 150_000_000, linkedItemIds: ['t8'] });
  const rep = makeReport({ id: 'r8', workOrderId: 'w8', quantity: 50, unitCost: 150_000_000, status: 'تأیید فنی' });
  const baseLedger = buildLedger({
    items: [topic],
    workOrders: [wo],
    executionReports: [rep],
    expenseDocuments: [],
  });
  const syncedLedger = syncExecutionReportsToReviewDossier({
    ledger: baseLedger,
    workOrder: wo,
    projectTitle: mockProject.title,
    items: [topic],
  });
  const recon = reconcileProjectDashboardAndLedger({
    project: mockProject,
    budget: mockBudget,
    ledger: syncedLedger,
  });
  assert.equal(recon.isFullyReconciled, true);
  assert.equal(recon.hasAcceptedWorkDiff, false);
  assert.equal(recon.hasExpenseDocsDiff, false);
  assert.equal(recon.hasQuantityDiff, false);
  assert.equal(recon.workflowApprovedWorkRial, 7_500_000_000);
  assert.equal(recon.ledgerAcceptedWorkRial, 7_500_000_000);
  assert.equal(recon.topicApprovedWorkRial, 7_500_000_000);
});

// Scenario 9: Divergent dossier snapshot & canonical expense doc surface exact signed diffs
check('Scenario 9: reconcileProjectDashboardAndLedger detects exact Rial and per-unit quantity divergence', () => {
  const topic = makeTopic({ id: 't9', title: 'موضوع ۹', initialQuantity: 500, initialTotalCost: 60_000_000_000 });
  const wo = makeWo({ id: 'w9', quantity: 200, unitCost: 150_000_000, linkedItemIds: ['t9'] });
  const rep1 = makeReport({ id: 'r9a', workOrderId: 'w9', quantity: 50, unitCost: 150_000_000, status: 'تأیید فنی' });
  const baseLedger = buildLedger({
    items: [topic],
    workOrders: [wo],
    executionReports: [rep1],
  });
  const syncedLedger = syncExecutionReportsToReviewDossier({
    ledger: baseLedger,
    workOrder: wo,
    projectTitle: mockProject.title,
    items: [topic],
  });
  // Now add a second approved stage + canonical expense doc WITHOUT re-syncing the dossier snapshot
  const rep2 = makeReport({ id: 'r9b', workOrderId: 'w9', quantity: 20, unitCost: 150_000_000, status: 'تأیید فنی' });
  const driftedLedger: ProjectCostControlLedger = {
    ...syncedLedger,
    executionReports: [rep1, rep2],
    expenseDocuments: [
      makeExpense({ id: 'e9', title: 'فاکتور مستقیم دفتر هزینه', amount: 1_000_000_000, itemId: 't9' }),
    ],
  };
  const recon = reconcileProjectDashboardAndLedger({
    project: mockProject,
    budget: mockBudget,
    ledger: driftedLedger,
  });
  assert.equal(recon.isFullyReconciled, false);
  assert.equal(recon.hasAcceptedWorkDiff, true);
  assert.equal(recon.acceptedWorkDiffRial, -3_000_000_000); // ledger 7.5B - workflow 10.5B
  assert.equal(recon.hasExpenseDocsDiff, true);
  assert.equal(recon.expenseDocsDiffRial, -1_000_000_000); // ledger 0 - canonical 1B
  assert.equal(recon.hasQuantityDiff, true);
  assert.equal(recon.quantityDiffsByUnit[0].unit, 'عدد');
  assert.equal(recon.quantityDiffsByUnit[0].diffQuantity, -20);
});

console.log(`\nALL ${passed}/${passed} TOPIC CHARTS RECONCILIATION CHECKS PASSED!`);
