import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Project, ProjectBudget } from '../src/types';
import {
  DEFAULT_COST_EXPENSE_CATEGORIES,
  buildGeneratedStatementDraft,
  computeIntegratedProjectWorkflowSummary,
  computeProjectBudgetSummary,
  computeProjectExpenseTotals,
  computeTechnicalOfficeProjectMetrics,
  createEmptyCostControlLedger,
  exportAllCostControlLedgers,
  getAvailableExecutionReportsForStatement,
  getProjectCostCategories,
  getUnifiedProjectExpenseDocs,
  importAllCostControlLedgers,
  loadProjectCostControlLedger,
  saveProjectCostControlLedger,
  upsertExpenseDocument,
  validateExecutionStageEntry,
  voidOrDeleteExpenseDocument,
} from '../src/modules/project-cost-control';

const PROJECT_ID = 'proj-hataf-shahr';
const TOPIC_ID = 'topic-katibeh-exp';
const WO_ID = 'wo-katibeh-01';

const project: Project = {
  id: PROJECT_ID,
  code: 'TF-2026-21',
  title: 'هاتف شهر',
  location: 'منطقه ۲۱',
  type: 'فرهنگی و عمرانی',
  status: 'در حال اجرا',
  client: 'شهرداری',
  contractor: 'پیمانکار آزمایشی',
  contractNumber: 'CT-2026-21',
  supervisor: 'مهندس ناظر',
  contractAmount: 600_000_000_000,
  contractDate: '2026-04-01',
  startDate: '2026-04-10',
  endDate: '2027-04-10',
  progressPercent: 0,
  stages: [],
  createdAt: '2026-04-01T08:00:00.000Z',
  updatedAt: '2026-04-01T08:00:00.000Z',
};

const budget: ProjectBudget = {
  id: 'bud-hataf',
  projectId: PROJECT_ID,
  fiscalYear: 1405,
  approvedCredit: 600_000_000_000, // 600B Rial
  allocatedCredit: 300_000_000_000,
  fundedCredit: 150_000_000_000,
  notes: 'بودجه آزمایشی هاتف شهر',
  updatedAt: '2026-04-01T08:00:00.000Z',
};

async function run() {
  console.log('=== Verify Cost Control Unified Model: Hataf Shahr (TF-2026-21) ===');

  // 1) Initial empty ledger + topic (60B) + work order (200 x 150M = 30B)
  let ledger = createEmptyCostControlLedger(PROJECT_ID);
  ledger = {
    ...ledger,
    items: [
      {
        id: TOPIC_ID,
        projectId: PROJECT_ID,
        title: 'کتیبه و المان ورودی',
        activityType: 'ساخت و نصب',
        trackingMode: 'quantity',
        unit: 'عدد',
        initialQuantity: 400,
        initialTotalCost: 60_000_000_000, // 60B estimate
        executionProgress: 0,
        linkedStageIds: [],
        linkedDocumentIds: [],
        linkedAttachmentIds: [],
        archived: false,
        createdAt: '2026-04-05T08:00:00.000Z',
        updatedAt: '2026-04-05T08:00:00.000Z',
      },
    ],
    workOrders: [
      {
        id: WO_ID,
        projectId: PROJECT_ID,
        itemId: TOPIC_ID,
        linkedItemIds: [TOPIC_ID],
        internalNumber: 'WO-1405-01',
        letterNumber: '1405/201',
        orderDate: '2026-04-06',
        title: 'تأمین و نصب کتیبه آزمایشی',
        operationDescription: 'ساخت، حمل و نصب ۲۰۰ عدد کتیبه',
        quantity: 200,
        unit: 'عدد',
        unitCost: 150_000_000, // 150M
        status: 'باز',
        linkedStageIds: [],
        linkedDocumentIds: [],
        linkedAttachmentIds: [],
        createdAt: '2026-04-06T08:00:00.000Z',
        updatedAt: '2026-04-06T08:00:00.000Z',
      },
    ],
  };

  // [1] Baseline budget check
  const m0 = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(m0.approvedBudgetRial, 600_000_000_000);
  assert.equal(m0.workOrderCommitmentRial, 30_000_000_000);
  assert.equal(m0.actualApprovedWorkRial, 0);
  assert.equal(m0.expenseDocsTotalRial, 0);
  assert.equal(m0.remainingBudgetRial, 600_000_000_000);
  console.log('[1/8] Baseline OK: budget=600B, commitment=30B, work=0, expenses=0, remaining=600B');

  // [2] Staged execution: 50 -> reject 151 -> reject duplicate reportNumber -> 50 -> 100
  const wo = ledger.workOrders[0];
  const v1 = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: [],
    reportNumber: 'ER-01',
    quantity: 50,
    unitCost: 150_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(v1.valid, true);
  assert.equal(v1.computedAmount, 7_500_000_000);
  assert.equal(v1.remainingAfter, 150);

  ledger.executionReports = [
    {
      id: 'rep-01',
      projectId: PROJECT_ID,
      workOrderId: WO_ID,
      reportNumber: 'ER-01',
      reportDate: '2026-04-12',
      quantity: 50,
      unit: 'عدد',
      unitCost: 150_000_000,
      computedAmount: 7_500_000_000,
      description: 'مرحله اول',
      status: 'تأیید فنی',
      hasRealExecutionReport: true,
      linkedItemIds: [TOPIC_ID],
      createdAt: '2026-04-12T08:00:00.000Z',
      updatedAt: '2026-04-12T08:00:00.000Z',
    },
  ];

  // Attempt 151 (exceeds remaining 150) -> MUST reject
  const vOver = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: ledger.executionReports,
    reportNumber: 'ER-02',
    quantity: 151,
    unitCost: 150_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(vOver.valid, false, '151 must be rejected when remaining is 150');

  // Attempt duplicate reportNumber ER-01 -> MUST reject
  const vDup = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: ledger.executionReports,
    reportNumber: 'er-01',
    quantity: 10,
    unitCost: 150_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(vDup.valid, false, 'Duplicate reportNumber must be rejected');

  // Stage 2: 50 (remaining 100)
  const v2 = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: ledger.executionReports,
    reportNumber: 'ER-02',
    quantity: 50,
    unitCost: 150_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(v2.valid, true);
  assert.equal(v2.remainingAfter, 100);
  ledger.executionReports.push({
    id: 'rep-02',
    projectId: PROJECT_ID,
    workOrderId: WO_ID,
    reportNumber: 'ER-02',
    reportDate: '2026-04-15',
    quantity: 50,
    unit: 'عدد',
    unitCost: 150_000_000,
    computedAmount: 7_500_000_000,
    description: 'مرحله دوم',
    status: 'تأیید فنی',
    hasRealExecutionReport: true,
    linkedItemIds: [TOPIC_ID],
    createdAt: '2026-04-15T08:00:00.000Z',
    updatedAt: '2026-04-15T08:00:00.000Z',
  });

  // Stage 3: 100 (remaining 0)
  const v3 = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: ledger.executionReports,
    reportNumber: 'ER-03',
    quantity: 100,
    unitCost: 150_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(v3.valid, true);
  assert.equal(v3.remainingAfter, 0);
  ledger.executionReports.push({
    id: 'rep-03',
    projectId: PROJECT_ID,
    workOrderId: WO_ID,
    reportNumber: 'ER-03',
    reportDate: '2026-04-20',
    quantity: 100,
    unit: 'عدد',
    unitCost: 150_000_000,
    computedAmount: 15_000_000_000,
    description: 'مرحله سوم',
    status: 'تأیید فنی',
    hasRealExecutionReport: true,
    linkedItemIds: [TOPIC_ID],
    createdAt: '2026-04-20T08:00:00.000Z',
    updatedAt: '2026-04-20T08:00:00.000Z',
  });

  // Execution work is 30B, actual expenses still 0 -> remaining budget MUST stay 600B!
  const mAfterExec = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(mAfterExec.actualApprovedWorkRial, 30_000_000_000);
  assert.equal(mAfterExec.expenseDocsTotalRial, 0);
  assert.equal(mAfterExec.remainingBudgetRial, 600_000_000_000);
  assert.equal(mAfterExec.remainingBudgetAfterApprovedWorkRial, 570_000_000_000);
  console.log('[2/8] Staged execution guard OK: 50 -> reject 151 -> reject dup ER-01 -> 50 -> 100 (work=30B, budget still 600B)');

  // [3] Register 3 actual expense documents across categories & link scopes
  const defaults = getProjectCostCategories(ledger);
  for (const cat of DEFAULT_COST_EXPENSE_CATEGORIES) {
    assert.ok(defaults.includes(cat), `Default category missing: ${cat}`);
  }

  // Doc 1: WO-linked (مصالح) = 12B + attachment ref
  const res1 = upsertExpenseDocument(ledger, {
    id: 'exp-01',
    title: 'فاکتور خرید سنگ و مصالح',
    costCategory: 'مصالح',
    documentNumber: 'F-1405-001',
    documentDate: '2026-04-14',
    amount: 12_000_000_000,
    workOrderId: WO_ID,
    linkedAttachmentIds: ['att-invoice-1'],
  });
  ledger = res1.ledger;

  // Doc 2: Topic-linked (حمل‌ونقل) = 3B
  const res2 = upsertExpenseDocument(ledger, {
    id: 'exp-02',
    title: 'حمل و جابه‌جایی مصالح',
    costCategory: 'حمل‌ونقل',
    documentNumber: 'F-1405-002',
    documentDate: '2026-04-16',
    amount: 3_000_000_000,
    itemId: TOPIC_ID,
  });
  ledger = res2.ledger;

  // Doc 3: Standalone project-level (نصب و اجرا) = 5B
  const res3 = upsertExpenseDocument(ledger, {
    id: 'exp-03',
    title: 'هزینه نصب عمومی کارگاه',
    costCategory: 'نصب و اجرا',
    documentNumber: 'F-1405-003',
    documentDate: '2026-04-18',
    amount: 5_000_000_000,
  });
  ledger = res3.ledger;

  // Total actual expenses = 12B + 3B + 5B = 20B
  // Remaining budget = 600B - 20B = 580B (NOT 600B - 30B - 20B = 550B!)
  const expTotals = computeProjectExpenseTotals(ledger);
  assert.equal(expTotals.totalActualExpenseRial, 20_000_000_000);
  assert.equal(expTotals.activeDocsCount, 3);
  assert.equal(expTotals.standaloneTotalRial, 5_000_000_000);
  assert.equal(expTotals.byWorkOrder[WO_ID].totalAmountRial, 12_000_000_000);
  assert.equal(expTotals.byTopic[TOPIC_ID].totalAmountRial, 15_000_000_000); // 12B (from WO) + 3B (direct topic)

  const mExp = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(mExp.expenseDocsTotalRial, 20_000_000_000);
  assert.equal(mExp.remainingBudgetRial, 580_000_000_000);
  assert.equal(mExp.actualApprovedWorkRial, 30_000_000_000, 'Expenses must NOT mutate approved work');

  const wf = computeIntegratedProjectWorkflowSummary({
    project,
    budget,
    ledger,
    projectStatements: [],
    projectPayments: [],
    projectEvents: [],
  });
  assert.equal(wf.totalExpenseDocsAmountRial, 20_000_000_000);
  assert.equal(wf.remainingProjectBudgetRial, 580_000_000_000);
  assert.equal(wf.workOrders[0].approvedQuantity, 200, 'Expenses must NOT change execution quantity');
  console.log('[3/8] 3 Expense docs OK: total=20B, remaining=580B (zero double deduction, zero qty change)');

  // [4] Deduplication check: legacy doc with same ID MUST NOT double count
  ledger.executionReports[0].expenseDocs = [
    {
      id: 'exp-01', // same ID as canonical!
      kind: 'فاکتور',
      title: 'نسخه قدیمی فاکتور مصالح',
      amount: 12_000_000_000,
      isFieldExecutionReport: false,
      addedAt: '2026-04-14T09:00:00.000Z',
    },
    {
      id: 'legacy-exp-99',
      kind: 'سند هزینه',
      title: 'سند قدیمی پیوست گزارش اجرا',
      costCategory: 'دستمزد',
      amount: 1_000_000_000,
      isFieldExecutionReport: false,
      addedAt: '2026-04-14T10:00:00.000Z',
    },
  ];
  const dedupView = getUnifiedProjectExpenseDocs(ledger);
  assert.equal(dedupView.length, 4, 'Canonical exp-01 + legacy-exp-99 + exp-02 + exp-03 = 4');
  assert.equal(computeProjectExpenseTotals(ledger).totalActualExpenseRial, 21_000_000_000);
  console.log('[4/8] Deduplication with legacy executionReport.expenseDocs OK: 21B (no double count)');

  // [5] Persistence roundtrip (save -> load -> export -> import replace -> verify attachments & custom category)
  const customRes = upsertExpenseDocument(ledger, {
    id: 'exp-04-custom',
    title: 'تست سرفصل سفارشی',
    costCategory: 'آزمایشگاه و کنترل کیفیت',
    documentDate: '2026-04-19',
    amount: 2_000_000_000,
  });
  ledger = customRes.ledger;
  await saveProjectCostControlLedger(ledger);
  const reloaded = await loadProjectCostControlLedger(PROJECT_ID);
  assert.equal(reloaded.expenseDocuments?.length, 4);
  assert.ok(reloaded.customCostCategories?.includes('آزمایشگاه و کنترل کیفیت'));
  assert.deepEqual(reloaded.expenseDocuments?.[0].linkedAttachmentIds, ['att-invoice-1']);

  const exported = await exportAllCostControlLedgers();
  assert.ok(exported.some((l) => l.projectId === PROJECT_ID));
  await importAllCostControlLedgers(exported, 'replace');
  const afterRestore = await loadProjectCostControlLedger(PROJECT_ID);
  assert.equal(computeProjectExpenseTotals(afterRestore).totalActualExpenseRial, 23_000_000_000);
  console.log('[5/8] IndexedDB persistence + export/import backup roundtrip OK');

  // [6] Edit expense doc -> updates remaining budget immediately
  const edited = upsertExpenseDocument(afterRestore, {
    id: 'exp-03',
    title: 'هزینه نصب عمومی کارگاه (اصلاح‌شده)',
    costCategory: 'نصب و اجرا',
    documentDate: '2026-04-18',
    amount: 8_000_000_000, // +3B
  }).ledger;
  assert.equal(computeProjectExpenseTotals(edited).totalActualExpenseRial, 26_000_000_000);
  const budgetAfterEdit = computeProjectBudgetSummary({
    approvedBudgetRial: budget.approvedCredit,
    totalActualExpenseRial: computeProjectExpenseTotals(edited).totalActualExpenseRial,
    totalApprovedWorkRial: 30_000_000_000,
    totalCommitmentRial: 30_000_000_000,
  });
  assert.equal(budgetAfterEdit.remainingBudgetRial, 574_000_000_000);
  console.log('[6/8] Edit expense doc OK: 26B total, 574B remaining');

  // [7] Void & Delete restore budget cleanly while preserving history on void
  const voided = voidOrDeleteExpenseDocument(edited, 'exp-03', {
    mode: 'void',
    reason: 'ثبت اشتباه مبلغ',
  });
  const expVoided = computeProjectExpenseTotals(voided);
  assert.equal(expVoided.totalActualExpenseRial, 18_000_000_000);
  assert.equal(expVoided.voidedDocsCount, 1);
  assert.equal(expVoided.docs.find((d) => d.id === 'exp-03')?.voidReason, 'ثبت اشتباه مبلغ');

  const deleted = voidOrDeleteExpenseDocument(voided, 'exp-04-custom', { mode: 'delete' });
  assert.equal(computeProjectExpenseTotals(deleted).totalActualExpenseRial, 16_000_000_000);
  console.log('[7/8] Void & delete expense doc OK: history preserved on void, budget restored');

  // [8] Statement creation strictly from approved execution reports & prevents reuse
  const stmtResult = buildGeneratedStatementDraft({
    project,
    budget,
    ledger: deleted,
    selectedReportIds: ['rep-01', 'rep-02'],
    periodStart: '2026-04-01',
    periodEnd: '2026-04-16',
    periodLabel: 'دوره اول',
  });
  assert.equal(stmtResult.ok, true);
  assert.ok(stmtResult.statement);
  assert.equal(stmtResult.statement!.currentPeriodAmountRial, 15_000_000_000);
  const availAfter = getAvailableExecutionReportsForStatement(stmtResult.nextLedger);
  assert.equal(availAfter.availableApproved.length, 1);
  assert.equal(availAfter.availableApproved[0].id, 'rep-03', 'Only unclaimed report rep-03 remains available');

  // Attempting to reuse already-billed rep-01 must fail
  const reuseAttempt = buildGeneratedStatementDraft({
    project,
    budget,
    ledger: stmtResult.nextLedger,
    selectedReportIds: ['rep-01'],
    periodStart: '2026-04-17',
    periodEnd: '2026-04-25',
  });
  assert.equal(reuseAttempt.ok, false, 'Reusing already billed execution report must be blocked');
  console.log('[8/8] Statement creation & no-reuse guard OK: 15B billed, 15B unclaimed remaining');

  console.log('=== ALL 8 HATAF SHAHR CHECKS PASSED ===');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
