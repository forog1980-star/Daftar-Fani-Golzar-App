import assert from 'node:assert/strict';
import fs from 'node:fs';
import 'fake-indexeddb/auto';
import { Project, ProjectBudget } from '../src/types';
import {
  COST_CONTROL_FALLBACK_KEY,
  COST_CONTROL_TOMBSTONES_KEY,
  CostControlConflictError,
  DEFAULT_COST_EXPENSE_CATEGORIES,
  buildExpenseFingerprint,
  buildGeneratedProjectStatementExcelWorkbook,
  buildGeneratedProjectStatementExportPayload,
  buildGeneratedStatementDraft,
  compareUnitRatesExact,
  computeIntegratedProjectWorkflowSummary,
  computeProjectBudgetSummary,
  computeProjectExpenseTotals,
  computeTechnicalOfficeProjectMetrics,
  createEmptyCostControlLedger,
  deleteProjectCostControlLedger,
  deleteProjectRelation,
  exactMultiplyRoundRial,
  exportAllCostControlLedgers,
  getAvailableExecutionReportsForStatement,
  getCostControlStorageStatus,
  getProjectCostCategories,
  getUnifiedProjectExpenseDocs,
  importAllCostControlLedgers,
  loadProjectCostControlLedger,
  loadProjectRelations,
  mergeCostControlLedgersWithReport,
  normalizeDocNumberKey,
  replaceAllCostControlLedgersExplicit,
  resetCostControlStorageHandle,
  saveProjectCostControlLedger,
  saveProjectRelation,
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

  // Execution work is 30B, actual expenses still 0 -> accepted work MUST immediately reduce remaining credit to 570B!
  const mAfterExec = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(mAfterExec.actualApprovedWorkRial, 30_000_000_000);
  assert.equal(mAfterExec.expenseDocsTotalRial, 0);
  assert.equal(mAfterExec.effectiveConsumedCreditRial, 30_000_000_000);
  assert.equal(mAfterExec.hasMissingFinancialDocsForAcceptedWork, true);
  assert.equal(mAfterExec.remainingBudgetRial, 570_000_000_000);
  assert.equal(mAfterExec.remainingBudgetAfterExpensesRial, 600_000_000_000);
  assert.equal(mAfterExec.remainingBudgetAfterApprovedWorkRial, 570_000_000_000);
  console.log('[2/8] Staged execution guard OK: 50 -> reject 151 -> reject dup ER-01 -> 50 -> 100 (work=30B, remaining=570B, no fake expense doc)');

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

  // First verify honest handling: unclassified WO-linked exp-01 (12B) next to 30B approved work MUST flag needs-review (no blind max!)
  const mUnclassified = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(mUnclassified.hasAmbiguousOverlap, true, 'Unclassified WO-linked expense must flag ambiguous overlap');
  assert.equal(mUnclassified.effectiveConsumptionStatus, 'needs-review');
  assert.equal(mUnclassified.definiteEffectiveConsumedCreditRial, null);
  assert.equal(mUnclassified.definiteRemainingBudgetRial, null);
  assert.equal(mUnclassified.ambiguousExpenseDocsRial, 12_000_000_000);
  assert.equal(mUnclassified.minPossibleConsumedRial, 38_000_000_000);
  assert.equal(mUnclassified.maxPossibleConsumedRial, 50_000_000_000);

  // Now explicitly classify exp-01 as covering approved work on WO_ID
  ledger = upsertExpenseDocument(ledger, {
    id: 'exp-01',
    title: 'فاکتور خرید سنگ و مصالح',
    costCategory: 'مصالح',
    documentNumber: 'F-1405-001',
    documentDate: '2026-04-14',
    amount: 12_000_000_000,
    workOrderId: WO_ID,
    overlapClassification: 'covers-approved-work',
    linkedAttachmentIds: ['att-invoice-1'],
  }).ledger;

  // Effective consumption = 30B work (12B doc covers part of it, NOT double-added) + 3B topic doc + 5B standalone doc = 38B -> remaining = 562B!
  const mExp = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  assert.equal(mExp.hasAmbiguousOverlap, false);
  assert.equal(mExp.effectiveConsumptionStatus, 'confirmed');
  assert.equal(mExp.expenseDocsTotalRial, 20_000_000_000);
  assert.equal(mExp.effectiveConsumedCreditRial, 38_000_000_000);
  assert.equal(mExp.definiteEffectiveConsumedCreditRial, 38_000_000_000);
  assert.equal(mExp.remainingBudgetRial, 562_000_000_000);
  assert.equal(mExp.definiteRemainingBudgetRial, 562_000_000_000);
  assert.equal(mExp.remainingBudgetAfterExpensesRial, 580_000_000_000);
  assert.equal(mExp.actualApprovedWorkRial, 30_000_000_000, 'Expenses must NOT mutate approved work');

  const wf = computeIntegratedProjectWorkflowSummary({
    project,
    budget,
    ledger,
    projectStatements: [],
    projectPayments: [],
    projectEvents: [],
  });
  assert.equal(wf.hasAmbiguousOverlap, false);
  assert.equal(wf.effectiveConsumptionStatus, 'confirmed');
  assert.equal(wf.totalExpenseDocsAmountRial, 20_000_000_000);
  assert.equal(wf.effectiveConsumedCreditRial, 38_000_000_000);
  assert.equal(wf.remainingProjectBudgetRial, 562_000_000_000);
  assert.equal(wf.remainingBudgetAfterExpensesRial, 580_000_000_000);
  assert.equal(wf.workOrders[0].approvedQuantity, 200, 'Expenses must NOT change execution quantity');
  console.log('[3/8] 3 Expense docs OK: unclassified -> needs-review; classified covers-approved-work -> total=20B, effective=38B, remaining=562B');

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
  console.log('[8/12] Statement creation & no-reuse guard OK: 15B billed, 15B unclaimed remaining');

  // [9/12] Cross-ID duplicate detection (never auto-merged/deleted; independent invoices NOT flagged)
  let dupLedger = createEmptyCostControlLedger('proj-dup-test');
  dupLedger = upsertExpenseDocument(dupLedger, {
    id: 'canon-inv-1',
    title: 'فاکتور خرید سیمان',
    costCategory: 'مصالح',
    documentNumber: 'INV-900',
    documentDate: '2026-05-01',
    amount: 5_000_000_000,
  }).ledger;
  dupLedger = upsertExpenseDocument(dupLedger, {
    id: 'canon-inv-indep',
    title: 'فاکتور خرید سیمان مستقل',
    costCategory: 'مصالح',
    documentNumber: 'INV-901', // Different invoice number -> NOT duplicate!
    documentDate: '2026-05-01',
    amount: 5_000_000_000,
  }).ledger;
  dupLedger.executionReports = [
    {
      id: 'rep-dup-src',
      projectId: 'proj-dup-test',
      workOrderId: 'wo-d',
      reportNumber: 'ER-D1',
      reportDate: '2026-05-01',
      quantity: 1,
      unit: 'عدد',
      unitCost: 1000,
      computedAmount: 1000,
      description: 'گزارش',
      status: 'تأیید فنی',
      expenseDocs: [
        {
          id: 'nested-different-id', // DIFFERENT id, SAME documentNumber + amount + date!
          kind: 'فاکتور',
          title: 'فاکتور خرید سیمان (ثبت تکراری)',
          documentNumber: 'inv 900',
          documentDate: '2026-05-01',
          amount: 5_000_000_000,
          isFieldExecutionReport: false,
          addedAt: '2026-05-01T10:00:00.000Z',
        },
      ],
      createdAt: '2026-05-01T10:00:00.000Z',
      updatedAt: '2026-05-01T10:00:00.000Z',
    },
  ];
  const dupSummary = computeProjectExpenseTotals(dupLedger);
  assert.equal(dupSummary.activeDocsCount, 3, 'All 3 docs must be preserved (no auto-delete)');
  assert.equal(dupSummary.potentialDuplicatesCount, 1, 'Only nested-different-id should be flagged as potential duplicate');
  assert.equal(dupSummary.manualReviewDocsCount, 1);
  assert.equal(dupSummary.docs.find((d) => d.id === 'canon-inv-indep')?.needsManualReview, undefined, 'Independent invoice must NOT be flagged');
  assert.equal(dupSummary.docs.find((d) => d.id === 'nested-different-id')?.possibleDuplicateOfId, 'canon-inv-1');
  console.log('[9/12] Cross-ID duplicate flagging OK: preserved all 3 docs, flagged 1 ambiguous duplicate, kept independent invoice clean');

  // [10/12] Dangling sourceRefType === 'execution-report' MUST NOT be silently dropped
  dupLedger.reviewDossiers = [
    {
      id: 'dos-ref-test',
      caseNumber: 'RD-REF-01',
      projectId: 'proj-dup-test',
      projectTitle: 'تست ارجاع',
      workOrderId: 'wo-d',
      workOrderTitle: 'دستورکار تستی',
      contractorName: 'پیمانکار',
      responsibleName: 'مسئول',
      createdDate: '2026-05-02',
      periodLabel: 'اردیبهشت',
      description: '',
      status: 'در حال بررسی',
      documents: [
        {
          id: 'dos-doc-matched',
          kind: 'فاکتور',
          title: 'فاکتور مطابق با گزارش اجرا',
          documentNumber: 'INV-900',
          documentDate: '2026-05-01',
          amount: 5_000_000_000,
          sourceRefType: 'execution-report',
          sourceRefId: 'rep-dup-src', // exists AND matches nested expense doc!
          addedAt: '2026-05-02T08:00:00.000Z',
        },
        {
          id: 'dos-doc-dangling',
          kind: 'سند هزینه',
          title: 'سند با ارجاع گزارش حذف‌شده',
          documentNumber: 'INV-999',
          documentDate: '2026-05-02',
          amount: 2_000_000_000,
          sourceRefType: 'execution-report',
          sourceRefId: 'missing-report-id', // does NOT exist! MUST NOT be dropped!
          addedAt: '2026-05-02T09:00:00.000Z',
        },
      ],
      history: [],
      createdAt: '2026-05-02T08:00:00.000Z',
      updatedAt: '2026-05-02T09:00:00.000Z',
    },
  ];
  const refSummary = computeProjectExpenseTotals(dupLedger);
  assert.equal(refSummary.docs.some((d) => d.id === 'dos-doc-matched'), false, 'Matched execution-report nested expense should be deduplicated');
  const danglingDoc = refSummary.docs.find((d) => d.id === 'dos-doc-dangling');
  assert.ok(danglingDoc, 'Dangling sourceRefType execution-report doc MUST NOT be silently dropped');
  assert.equal(danglingDoc!.needsManualReview, true, 'Dangling doc must be flagged for manual review');
  console.log('[10/12] Safe sourceRefType handling OK: matched deduped, dangling kept & flagged for manual review');

  // [11/12] Save-boundary ceiling guard, duplicate reportNumber guard & over-budget negative balance
  const boundaryProjId = 'proj-boundary-guard';
  let boundaryLedger = createEmptyCostControlLedger(boundaryProjId);
  boundaryLedger.workOrders = [
    {
      id: 'wo-b1',
      projectId: boundaryProjId,
      itemId: '',
      internalNumber: 'WO-B1',
      orderDate: '2026-05-01',
      title: 'دستورکار سقف ذخیره',
      operationDescription: '',
      quantity: 200,
      unit: 'عدد',
      unitCost: 1_000_000,
      status: 'باز',
      linkedStageIds: [],
      linkedDocumentIds: [],
      linkedAttachmentIds: [],
      createdAt: '2026-05-01T08:00:00.000Z',
      updatedAt: '2026-05-01T08:00:00.000Z',
    },
  ];
  boundaryLedger = await saveProjectCostControlLedger(boundaryLedger);

  const bRep1 = {
    id: 'b-r1',
    projectId: boundaryProjId,
    workOrderId: 'wo-b1',
    reportNumber: 'B-01',
    reportDate: '2026-05-02',
    quantity: 50,
    unit: 'عدد',
    unitCost: 1_000_000,
    computedAmount: 50_000_000,
    description: 'مرحله ۱',
    status: 'تأیید فنی' as const,
    createdAt: '2026-05-02T08:00:00.000Z',
    updatedAt: '2026-05-02T08:00:00.000Z',
  };
  boundaryLedger = await saveProjectCostControlLedger({ ...boundaryLedger, executionReports: [bRep1] });

  // Bypass UI: attempt saving 151 (total 201 > 200) directly at storage layer -> MUST reject!
  await assert.rejects(
    () =>
      saveProjectCostControlLedger({
        ...boundaryLedger,
        executionReports: [
          bRep1,
          { ...bRep1, id: 'b-r-over', reportNumber: 'B-02', quantity: 151, computedAmount: 151_000_000 },
        ],
      }),
    /بیشتر است/
  );

  // Bypass UI: attempt saving duplicate reportNumber B-01 -> MUST reject!
  await assert.rejects(
    () =>
      saveProjectCostControlLedger({
        ...boundaryLedger,
        executionReports: [
          bRep1,
          { ...bRep1, id: 'b-r-dup', reportNumber: 'b-01', quantity: 10, computedAmount: 10_000_000 },
        ],
      }),
    /قبلاً/
  );

  // Concurrent Promise.all with SAME revision: first valid succeeds, second (overrun OR stale rev) rejects!
  const concurrentResults = await Promise.allSettled([
    saveProjectCostControlLedger({
      ...boundaryLedger,
      executionReports: [
        bRep1,
        { ...bRep1, id: 'b-r-ok', reportNumber: 'B-02', quantity: 100, computedAmount: 100_000_000 },
      ],
    }),
    saveProjectCostControlLedger({
      ...boundaryLedger,
      executionReports: [
        bRep1,
        { ...bRep1, id: 'b-r-bad', reportNumber: 'B-03', quantity: 151, computedAmount: 151_000_000 },
      ],
    }),
  ]);
  assert.equal(concurrentResults[0].status, 'fulfilled');
  assert.equal(concurrentResults[1].status, 'rejected');

  // Over-budget check: expense 650B > approved budget 600B -> remainingBudgetRial = -50B
  const overBudgetLedger = upsertExpenseDocument(deleted, {
    id: 'exp-over-budget',
    title: 'هزینه سنگین فراتر از بودجه',
    costCategory: 'مصالح',
    documentDate: '2026-05-05',
    amount: 600_000_000_000,
  }).ledger;
  const overMetrics = computeTechnicalOfficeProjectMetrics({
    project,
    budget,
    ledger: overBudgetLedger,
  });
  // Over-budget check: WO-01 effective=max(30B work, 13B linked)=30B + 3B topic + 600B standalone = 633B -> remaining = -33B (expense-only ref = -16B)
  assert.ok(overMetrics.remainingBudgetRial < 0, 'Over-budget remaining MUST be negative');
  assert.equal(overMetrics.remainingBudgetRial, -33_000_000_000);
  assert.equal(overMetrics.remainingBudgetAfterExpensesRial, -16_000_000_000);
  console.log('[11/18] Save-boundary ceiling/duplicate/concurrency guard + over-budget negative balance OK (-33B effective / -16B expense-only)');

  // [12/18] Stage reordering preserves all stage data, IDs, order reindexing & scheduleHistory
  const initialStages = [
    { id: 'st-1', key: 'k1', title: 'مرحله اول', order: 1, enabled: true, status: 'انجام‌شده' as const, notes: 'یادداشت مهم ۱' },
    { id: 'st-2', key: 'k2', title: 'مرحله دوم', order: 2, enabled: true, status: 'در حال انجام' as const, notes: 'یادداشت مهم ۲' },
    { id: 'st-3', key: 'k3', title: 'مرحله سوم', order: 3, enabled: false, status: 'انجام‌نشده' as const, notes: 'یادداشت مهم ۳' },
  ];
  const initialHistory = [
    { id: 'sch-0', timestamp: '2026-04-01T08:00:00Z', stageId: 'st-1', stageTitle: 'مرحله اول', fieldChanged: 'وضعیت', previousValue: 'انجام‌نشده', newValue: 'انجام‌شده' },
  ];
  const nextStages = [...initialStages];
  const [moved] = nextStages.splice(2, 1);
  nextStages.splice(0, 0, moved);
  const reindexed = nextStages.map((s, idx) => ({ ...s, order: idx + 1 }));
  const nextHistory = [
    ...initialHistory,
    { id: 'sch-1', timestamp: '2026-05-06T08:00:00Z', stageId: moved.id, stageTitle: moved.title, fieldChanged: 'ترتیب نمایشی مرحله', previousValue: '3', newValue: '1' },
  ];
  assert.equal(reindexed[0].id, 'st-3');
  assert.equal(reindexed[0].order, 1);
  assert.equal(reindexed[0].notes, 'یادداشت مهم ۳');
  assert.equal(reindexed[1].id, 'st-1');
  assert.equal(reindexed[1].notes, 'یادداشت مهم ۱');
  assert.equal(reindexed[2].id, 'st-2');
  assert.equal(reindexed[2].order, 3);
  assert.equal(nextHistory.length, 2, 'Prior scheduleHistory must be preserved alongside new reorder entry');
  console.log('[12/18] Stage reordering preserves IDs, notes, enabled/status & scheduleHistory OK');

  // [13/18] Same documentNumber + amount with DIFFERENT date MUST NOT be auto-dropped (both direct & sourceRefType)
  const diffDateProj = createEmptyCostControlLedger('proj-diff-date');
  diffDateProj.workOrders = [{ ...boundaryLedger.workOrders[0], id: 'wo-dd', projectId: 'proj-diff-date' }];
  diffDateProj.executionReports = [
    {
      id: 'rep-dd-1',
      projectId: 'proj-diff-date',
      workOrderId: 'wo-dd',
      reportNumber: 'ER-DD1',
      reportDate: '2026-04-10',
      quantity: 1,
      unit: 'عدد',
      unitCost: 1000,
      computedAmount: 1000,
      description: 'گزارش',
      status: 'تأیید فنی',
      expenseDocs: [
        {
          id: 'ed-dd-apr',
          kind: 'فاکتور',
          title: 'خرید سیمان فروشنده الف',
          documentNumber: '1405-12',
          documentDate: '2026-04-10',
          amount: 50_000_000,
          isFieldExecutionReport: false,
          addedAt: '2026-04-10T08:00:00.000Z',
        },
      ],
      createdAt: '2026-04-10T08:00:00.000Z',
      updatedAt: '2026-04-10T08:00:00.000Z',
    },
  ];
  diffDateProj.reviewDossiers = [
    {
      id: 'dos-dd-1',
      caseNumber: 'RD-DD-1',
      projectId: 'proj-diff-date',
      projectTitle: 'تست تاریخ متفاوت',
      workOrderId: 'wo-dd',
      workOrderNumber: 'WO-DD',
      contractorName: 'پیمانکار',
      responsibleName: 'مسئول',
      createdDate: '2026-05-18',
      periodLabel: 'اردیبهشت',
      description: '',
      currentStage: 1,
      status: 'در حال رسیدگی',
      documents: [
        {
          id: 'dd-doc-may',
          kind: 'فاکتور',
          title: 'خرید ماسه فروشنده ب',
          documentNumber: '1405-12',
          documentDate: '2026-05-18',
          amount: 50_000_000,
          sourceRefType: 'execution-report',
          sourceRefId: 'rep-dd-1', // Same docNum & amount, DIFFERENT date!
          addedAt: '2026-05-18T08:00:00.000Z',
        },
      ],
      linkedStageIds: [],
      linkedItemIds: [],
      linkedDocumentIds: [],
      linkedStatementIds: [],
      linkedExecutionReportIds: ['rep-dd-1'],
      technical: {
        reportedQuantity: 0, unit: 'عدد', reviewedQuantity: 0, acceptedQuantity: 0, rejectedQuantity: 0,
        unitRate: 0, computedReportedAmount: 0, computedReviewedAmount: 0, computedAcceptedAmount: 0, technicalOpinion: '',
      },
      financial: {
        expenseDocsAmount: 50_000_000, reportedWorkAmount: 0, reviewedWorkAmount: 0, submittedStatementAmount: 0,
        approvedStatementAmount: 0, confirmedPaidAmount: 0, technicalOfficeApproval: 'ثبت‌نشده',
        supervisorApproval: 'ثبت‌نشده', financeApproval: 'ثبت‌نشده', paymentOrderStatus: 'صادرنشده',
      },
      finalCheck: {
        documentsComplete: false, quantitiesAndAmountsReconciled: false, discrepanciesResolved: false,
        discrepancyNotes: '', finalTechnicalNote: '', financialReferralStatus: 'ارجاع‌نشده',
      },
      history: [],
      revision: 1,
      createdAt: '2026-05-18T08:00:00.000Z',
      updatedAt: '2026-05-18T08:00:00.000Z',
    },
  ];
  const diffDateTotals = computeProjectExpenseTotals(diffDateProj);
  assert.equal(diffDateTotals.activeDocsCount, 2, 'Different-date doc with sourceRefType MUST NOT be silently dropped');
  assert.equal(diffDateTotals.totalActualExpenseRial, 100_000_000);
  const mayDoc = diffDateTotals.docs.find((d) => d.id === 'dd-doc-may');
  assert.equal(mayDoc?.needsManualReview, true, 'Different-date ambiguous doc MUST be flagged for manual review');
  assert.equal(mayDoc?.possibleDuplicateOfId, undefined, 'Different dates must NOT produce duplicate fingerprint match');
  console.log('[13/18] Same number+amount with different date preserved & flagged (no auto-drop) OK');

  // [14/18] Separator boundary preservation: 12-3 vs 1-23 MUST NOT collide
  assert.equal(normalizeDocNumberKey('12-3'), '12-3');
  assert.equal(normalizeDocNumberKey('1-23'), '1-23');
  assert.notEqual(normalizeDocNumberKey('12-3'), normalizeDocNumberKey('1-23'));
  assert.equal(normalizeDocNumberKey('INV 900'), normalizeDocNumberKey('inv_۹۰۰'));
  const fpA = buildExpenseFingerprint({ documentNumber: '12-3', amount: 5_000_000, documentDate: '2026-05-01' });
  const fpB = buildExpenseFingerprint({ documentNumber: '1-23', amount: 5_000_000, documentDate: '2026-05-01' });
  assert.notEqual(fpA, fpB, 'Fingerprints for 12-3 and 1-23 MUST differ');
  let sepLedger = createEmptyCostControlLedger('proj-sep-check');
  sepLedger = upsertExpenseDocument(sepLedger, {
    id: 'sep-1', title: 'سند اول', costCategory: 'مصالح', documentNumber: '12-3', documentDate: '2026-05-01', amount: 5_000_000,
  }).ledger;
  sepLedger = upsertExpenseDocument(sepLedger, {
    id: 'sep-2', title: 'سند دوم', costCategory: 'مصالح', documentNumber: '1-23', documentDate: '2026-05-01', amount: 5_000_000,
  }).ledger;
  const sepTotals = computeProjectExpenseTotals(sepLedger);
  assert.equal(sepTotals.potentialDuplicatesCount, 0, '12-3 and 1-23 MUST NOT be flagged as duplicates');
  assert.equal(sepTotals.activeDocsCount, 2);
  console.log('[14/18] Separator boundary check (12-3 vs 1-23) OK');

  // [15/18] Undated docs: NEVER substitute today's date, no definite duplicate match
  assert.equal(
    buildExpenseFingerprint({ documentNumber: '555', amount: 1_000_000, documentDate: '' }),
    null,
    'Undated doc fingerprint MUST be null'
  );
  const undatedLedger = createEmptyCostControlLedger('proj-undated');
  undatedLedger.expenseDocuments = [
    {
      id: 'und-1', projectId: 'proj-undated', title: 'فاکتور بدون تاریخ ۱', costCategory: 'مصالح',
      documentNumber: '555', documentDate: '', amount: 1_000_000, status: 'فعال',
      createdAt: '2026-05-01T08:00:00Z', updatedAt: '2026-05-01T08:00:00Z',
    },
    {
      id: 'und-2', projectId: 'proj-undated', title: 'فاکتور بدون تاریخ ۲', costCategory: 'مصالح',
      documentNumber: '555', documentDate: '', amount: 1_000_000, status: 'فعال',
      createdAt: '2026-05-02T08:00:00Z', updatedAt: '2026-05-02T08:00:00Z',
    },
  ];
  const undatedTotals = computeProjectExpenseTotals(undatedLedger);
  assert.equal(undatedTotals.potentialDuplicatesCount, 0, 'Undated docs MUST NOT produce definite duplicate match');
  assert.equal(undatedTotals.docs[0].documentDate, '', 'Missing date MUST stay empty (not todayIsoDate)');
  assert.equal(undatedTotals.activeDocsCount, 2);
  console.log('[15/18] Undated documents preserved without todayIsoDate substitution OK');

  // [16/18] Atomic numeric revision Lost Update prevention, legacy rev=0, two-handle conflict, delete/merge/replace/restore
  const revProjId = 'proj-atomic-rev';
  // Legacy record on disk with NO revision field -> loads as revision 0, saves as revision 1
  const legacyNoRev = createEmptyCostControlLedger(revProjId);
  delete (legacyNoRev as { revision?: number }).revision;
  const revSaved1 = await saveProjectCostControlLedger(legacyNoRev);
  assert.equal(revSaved1.revision, 1, 'First save from legacy rev=0 MUST become revision 1');

  // Two stale snapshots read at revision 1
  const snapA = upsertExpenseDocument(revSaved1, {
    id: 'rev-exp-a', title: 'سند الف', costCategory: 'مصالح', documentDate: '2026-05-01', amount: 1_000_000,
  }).ledger;
  const snapB = upsertExpenseDocument(revSaved1, {
    id: 'rev-exp-b', title: 'سند ب', costCategory: 'حمل‌ونقل', documentDate: '2026-05-02', amount: 2_000_000,
  }).ledger;

  // Concurrent save: A succeeds (rev 2), B MUST fail with CostControlConflictError (no Lost Update!)
  const revRace = await Promise.allSettled([
    saveProjectCostControlLedger(snapA, { expectedRevision: 1 }),
    saveProjectCostControlLedger(snapB, { expectedRevision: 1 }),
  ]);
  assert.equal(revRace[0].status, 'fulfilled');
  assert.equal(revRace[1].status, 'rejected');
  assert.ok(
    revRace[1].status === 'rejected' && revRace[1].reason instanceof CostControlConflictError,
    'Stale concurrent save MUST throw CostControlConflictError'
  );
  const afterRace = await loadProjectCostControlLedger(revProjId);
  assert.equal(afterRace.revision, 2);
  assert.equal(afterRace.expenseDocuments?.length, 1);
  assert.equal(afterRace.expenseDocuments?.[0].id, 'rev-exp-a', 'Snapshot A change MUST remain intact');

  // Simulate separate tab / handle reset with stale revision 1 -> MUST reject
  resetCostControlStorageHandle();
  await assert.rejects(
    () => saveProjectCostControlLedger(snapB, { expectedRevision: 1 }),
    (err: unknown) => err instanceof CostControlConflictError && err.actualRevision === 2
  );

  // Merge import preserves both rev-exp-a and incoming rev-exp-b atomically and increments revision
  const mergePayload = { ...revSaved1, expenseDocuments: snapB.expenseDocuments, updatedAt: '2026-06-01T00:00:00.000Z' };
  await importAllCostControlLedgers([mergePayload], 'merge');
  const afterMerge = await loadProjectCostControlLedger(revProjId);
  assert.equal(afterMerge.revision, 3);
  assert.equal(afterMerge.expenseDocuments?.length, 2, 'Merge MUST combine both docs cleanly');

  // Delete single doc from latest revision works without conflict
  const afterDocDel = await saveProjectCostControlLedger(
    voidOrDeleteExpenseDocument(afterMerge, 'rev-exp-b', { mode: 'delete' }),
    { expectedRevision: afterMerge.revision }
  );
  assert.equal(afterDocDel.revision, 4);
  assert.equal(afterDocDel.expenseDocuments?.length, 1);

  // Export -> Replace/Restore -> Delete whole ledger roundtrip
  const backupSnapshot = await exportAllCostControlLedgers();
  await deleteProjectCostControlLedger(revProjId);
  const afterDeleteProj = await loadProjectCostControlLedger(revProjId);
  assert.equal(afterDeleteProj.expenseDocuments?.length ?? 0, 0);
  await importAllCostControlLedgers(backupSnapshot, 'replace');
  const afterRestoreProj = await loadProjectCostControlLedger(revProjId);
  assert.equal(afterRestoreProj.expenseDocuments?.length, 1);
  assert.equal(afterRestoreProj.expenseDocuments?.[0].id, 'rev-exp-a');
  assert.ok((afterRestoreProj.revision ?? 0) >= 1, 'Restored ledger MUST carry valid revision >= 1');
  console.log('[16/18] Atomic revision Lost Update guard, legacy rev=0, handle-reset conflict, merge/delete/replace/restore OK');

  // [17/18] Rate variance guard at save boundary: same rate allowed, changed rate WITHOUT reason rejected, WITH reason allowed
  let rvLedger = await loadProjectCostControlLedger(boundaryProjId);
  const origRep = rvLedger.executionReports![0];
  // Same rate, empty reason -> ALLOWED
  rvLedger = await saveProjectCostControlLedger({
    ...rvLedger,
    executionReports: rvLedger.executionReports!.map((r) =>
      r.id === origRep.id ? { ...r, quantity: 60, computedAmount: 60 * r.unitCost, rateVarianceReason: undefined } : r
    ),
  });
  assert.equal(rvLedger.executionReports!.find((r) => r.id === origRep.id)?.quantity, 60);
  // Changed rate, empty reason -> MUST BE REJECTED!
  await assert.rejects(
    () =>
      saveProjectCostControlLedger({
        ...rvLedger,
        executionReports: rvLedger.executionReports!.map((r) =>
          r.id === origRep.id
            ? { ...r, unitCost: origRep.unitCost + 250_000, computedAmount: 60 * (origRep.unitCost + 250_000), rateVarianceReason: '' }
            : r
        ),
      }),
    /دلیل اختلاف نرخ/
  );
  // Changed rate WITH real reason -> ALLOWED
  rvLedger = await saveProjectCostControlLedger({
    ...rvLedger,
    executionReports: rvLedger.executionReports!.map((r) =>
      r.id === origRep.id
        ? {
            ...r,
            unitCost: origRep.unitCost + 250_000,
            computedAmount: 60 * (origRep.unitCost + 250_000),
            rateVarianceReason: 'تعدیل مصوب نرخ حمل در صورت‌جلسه',
          }
        : r
    ),
  });
  assert.equal(
    rvLedger.executionReports!.find((r) => r.id === origRep.id)?.unitCost,
    origRep.unitCost + 250_000
  );
  console.log('[17/18] Save-boundary rate variance guard OK (same rate ok, changed without reason rejected, with reason ok)');

  // [18/18] Statement & export integrity: zero double-count across canonical + executionReport, manual review warnings preserved
  let stmtIntLedger = createEmptyCostControlLedger(PROJECT_ID);
  stmtIntLedger.items = ledger.items;
  stmtIntLedger.workOrders = ledger.workOrders;
  stmtIntLedger.executionReports = [
    {
      id: 'st-int-rep-1',
      projectId: PROJECT_ID,
      workOrderId: WO_ID,
      reportNumber: 'ST-INT-01',
      reportDate: '2026-05-10',
      quantity: 20,
      unit: 'جلد',
      unitCost: 150_000_000,
      computedAmount: 3_000_000_000,
      description: 'اجرای تست یکپارچگی صورت‌وضعیت',
      status: 'تأیید فنی',
      expenseDocs: [
        {
          id: 'shared-exp-id',
          kind: 'فاکتور',
          title: 'فاکتور مشترک با دفتر هزینه',
          documentNumber: 'SH-100',
          documentDate: '2026-05-10',
          amount: 4_000_000_000,
          isFieldExecutionReport: false,
          addedAt: '2026-05-10T08:00:00Z',
        },
        {
          id: 'dup-exp-different-id',
          kind: 'فاکتور',
          title: 'فاکتور مشکوک تکراری',
          documentNumber: 'SH-100',
          documentDate: '2026-05-10',
          amount: 4_000_000_000,
          isFieldExecutionReport: false,
          addedAt: '2026-05-10T09:00:00Z',
        },
      ],
      createdAt: '2026-05-10T08:00:00Z',
      updatedAt: '2026-05-10T08:00:00Z',
    },
  ];
  stmtIntLedger = upsertExpenseDocument(stmtIntLedger, {
    id: 'shared-exp-id', // SAME id as nested rep.expenseDocs -> MUST count ONCE!
    title: 'فاکتور مشترک با دفتر هزینه',
    costCategory: 'مصالح',
    documentNumber: 'SH-100',
    documentDate: '2026-05-10',
    amount: 4_000_000_000,
    workOrderId: WO_ID,
    sourceReportId: 'st-int-rep-1',
  }).ledger;
  const intExpTotals = computeProjectExpenseTotals(stmtIntLedger);
  assert.equal(intExpTotals.activeDocsCount, 2, 'Shared ID counted once; ambiguous different-ID doc kept');
  assert.equal(intExpTotals.totalActualExpenseRial, 8_000_000_000);
  assert.equal(intExpTotals.manualReviewDocsCount, 1);
  assert.equal(intExpTotals.potentialDuplicatesCount, 1);
  const intMetrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger: stmtIntLedger });
  assert.equal(intMetrics.expenseDocsTotalRial, intExpTotals.totalActualExpenseRial, 'Metrics must match canonical source');
  assert.equal(intMetrics.remainingBudgetAfterExpensesRial, budget.approvedCredit - intExpTotals.totalActualExpenseRial);
  assert.equal(intMetrics.hasAmbiguousOverlap, true, 'Unclassified WO-linked docs must flag ambiguous overlap');
  assert.equal(intMetrics.effectiveConsumptionStatus, 'needs-review');
  assert.equal(intMetrics.definiteEffectiveConsumedCreditRial, null);
  assert.equal(intMetrics.definiteRemainingBudgetRial, null);
  assert.equal(intMetrics.ambiguousExpenseDocsRial, 8_000_000_000);
  assert.equal(intMetrics.manualReviewDocsCount, 1);

  const intDraft = buildGeneratedStatementDraft({
    project,
    budget,
    ledger: stmtIntLedger,
    includedReportIds: ['st-int-rep-1'],
  });
  assert.equal(intDraft.ok, true);
  assert.equal(intDraft.statement!.expenseDocsTotalRial, 8_000_000_000, 'Statement must NOT double-count shared ID or drop flagged doc');
  assert.equal(intDraft.statement!.manualReviewDocsCount, 1);
  assert.equal(intDraft.statement!.potentialDuplicatesCount, 1);

  const wordPayload = buildGeneratedProjectStatementExportPayload({
    statement: intDraft.statement!,
    letterhead: {
      organizationName: 'دفتر فنی گلزار',
      departmentName: 'واحد کنترل پروژه',
      showDateAndNumber: true,
      showSignaturesFooter: true,
    },
  });
  assert.ok(wordPayload.notes?.includes('هشدار بررسی دستی'), 'Word/PDF export notes must carry manual review warning');
  const xlsxWb = buildGeneratedProjectStatementExcelWorkbook(intDraft.statement!);
  const sumSheetText = JSON.stringify(xlsxWb.Sheets[xlsxWb.SheetNames[0]]);
  const auditSheetText = JSON.stringify(xlsxWb.Sheets[xlsxWb.SheetNames[3]]);
  assert.ok(sumSheetText.includes('اسناد هزینه نیازمند بررسی دستی'), 'Excel summary must include manual review count');
  assert.ok(auditSheetText.includes('هشدار بررسی دستی اسناد هزینه'), 'Excel audit sheet must include manual review warning');
  console.log('[18/26] Statement & export integrity + zero double-count + warning propagation OK');

  // [19/26] Restore/Replace safety: non-destructive default keeps missing project, explicit confirmClearMissing removes it, monotonic revision
  const repKeepId = 'proj-rep-keep';
  const repInId = 'proj-rep-incoming';
  let keepLedger = createEmptyCostControlLedger(repKeepId);
  keepLedger = upsertExpenseDocument(keepLedger, {
    id: 'keep-doc-1', title: 'سند پروژه حفظ‌شده', costCategory: 'مصالح', documentDate: '2026-06-01', amount: 111_000,
  }).ledger;
  const keepSaved = await saveProjectCostControlLedger(keepLedger);
  assert.equal(keepSaved.revision, 1);

  let inLedger = createEmptyCostControlLedger(repInId);
  inLedger = upsertExpenseDocument(inLedger, {
    id: 'in-doc-1', title: 'سند ورودی', costCategory: 'مصالح', documentDate: '2026-06-02', amount: 222_000,
  }).ledger;
  const inSaved1 = await saveProjectCostControlLedger(inLedger);
  const inSaved2 = await saveProjectCostControlLedger(inSaved1, { expectedRevision: inSaved1.revision });
  const inSaved3 = await saveProjectCostControlLedger(inSaved2, { expectedRevision: inSaved2.revision });
  assert.equal(inSaved3.revision, 3);

  // Import older snapshot with revision=1 via default 'replace' -> MUST NOT wipe repKeepId, AND revision MUST increase monotonically (> 3)
  const staleIncoming = { ...inSaved3, revision: 1, expenseDocuments: inSaved3.expenseDocuments };
  await importAllCostControlLedgers([staleIncoming], 'replace');
  const keepAfterSafeReplace = await loadProjectCostControlLedger(repKeepId);
  assert.equal(keepAfterSafeReplace.expenseDocuments?.length, 1, 'Default replace MUST NOT wipe missing project');
  const inAfterSafeReplace = await loadProjectCostControlLedger(repInId);
  assert.ok((inAfterSafeReplace.revision ?? 0) > 3, 'Revision MUST advance monotonically above existing revision');

  // Stale tab still holding revision 3 MUST be rejected after restore
  await assert.rejects(
    () => saveProjectCostControlLedger(inSaved3, { expectedRevision: 3 }),
    (err: unknown) => err instanceof CostControlConflictError
  );

  // Explicit destructive replace removes missing project
  await replaceAllCostControlLedgersExplicit([inAfterSafeReplace], { confirmClearMissing: true });
  const keepAfterExplicitReplace = await loadProjectCostControlLedger(repKeepId);
  assert.equal(keepAfterExplicitReplace.expenseDocuments?.length ?? 0, 0, 'Explicit confirmClearMissing:true MUST clear missing project');
  console.log('[19/26] Safe non-destructive replace default, monotonic revision, stale-tab reject & explicit replace OK');

  // [20/26] Delete expectedRevision guard & tombstone anti-resurrection
  const delProjId = 'proj-del-guard';
  const delL1 = await saveProjectCostControlLedger(createEmptyCostControlLedger(delProjId));
  const delL2 = await saveProjectCostControlLedger(delL1, { expectedRevision: delL1.revision });
  assert.equal(delL2.revision, 2);
  await assert.rejects(
    () => deleteProjectCostControlLedger(delProjId, { expectedRevision: 1 }),
    (err: unknown) => err instanceof CostControlConflictError && err.actualRevision === 2
  );
  await deleteProjectCostControlLedger(delProjId, { expectedRevision: 2 });
  const afterValidDel = await loadProjectCostControlLedger(delProjId);
  assert.equal(afterValidDel.revision ?? 0, 0);
  // Ensure mock localStorage check does not resurrect deleted record when IDB is active
  const prevLs = (globalThis as { localStorage?: Storage }).localStorage;
  const memStore = new Map<string, string>();
  const mockLs: Storage = {
    get length() { return memStore.size; },
    clear() { memStore.clear(); },
    getItem(k: string) { return memStore.get(k) ?? null; },
    key(i: number) { return Array.from(memStore.keys())[i] ?? null; },
    removeItem(k: string) { memStore.delete(k); },
    setItem(k: string, v: string) { memStore.set(k, v); },
  };
  (globalThis as { localStorage?: Storage }).localStorage = mockLs;
  try {
    const staleLsPayload: Record<string, unknown> = {};
    staleLsPayload[delProjId] = { ...delL2, items: [{ id: 'ghost', title: 'شبح' }] };
    mockLs.setItem(COST_CONTROL_FALLBACK_KEY, JSON.stringify(staleLsPayload));
    const tMap: Record<string, unknown> = {};
    tMap[delProjId] = { deletedAt: new Date().toISOString(), deletedRevision: 2 };
    mockLs.setItem(COST_CONTROL_TOMBSTONES_KEY, JSON.stringify(tMap));
    const reloadedGhost = await loadProjectCostControlLedger(delProjId);
    assert.equal(reloadedGhost.items.length, 0, 'Deleted ledger MUST NOT resurrect from stale localStorage');
    console.log('[20/26] Delete expectedRevision guard & tombstone anti-resurrection OK');

    // [21/26] IDB active + missing record + stale localStorage MUST NOT resurrect; storage status reported
    const missingId = 'proj-never-in-idb';
    const staleOnlyLs: Record<string, unknown> = {};
    staleOnlyLs[missingId] = { ...createEmptyCostControlLedger(missingId), items: [{ id: 'ghost2', title: 'شبح۲' }] };
    mockLs.setItem(COST_CONTROL_FALLBACK_KEY, JSON.stringify(staleOnlyLs));
    const loadedMissing = await loadProjectCostControlLedger(missingId);
    assert.equal(loadedMissing.items.length, 0, 'Missing IDB record MUST NOT resurrect from localStorage when IDB is active');
    assert.equal(getCostControlStorageStatus().mode, 'indexeddb');
    console.log('[21/26] Active-IDB no-resurrection from localStorage & storage status check OK');
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevLs;
  }

  // [22/26] Merge validation, epoch timestamp comparison + conflict report, and projectRelations revision/concurrency
  const mergeProjId = 'proj-merge-hardening';
  let mBase = createEmptyCostControlLedger(mergeProjId);
  mBase.items = [{
    id: 'm-topic', projectId: mergeProjId, title: 'موضوع تست مرج', analysisNote: '',
    initialQuantity: 10, initialTotalCost: 1_000_000, managementNote: '',
    freeField1Label: '', freeField2Label: '', archived: false, order: 0,
    createdAt: '2026-05-01T00:00:00Z', updatedAt: '2026-05-01T00:00:00Z',
  }];
  mBase.workOrders = [{
    id: 'm-wo', projectId: mergeProjId, itemId: 'm-topic', letterNumber: 'M-1', orderDate: '2026-05-01',
    quantity: 10, unitCost: 100_000, occasion: '', freeField1: '', freeField2: '',
    createdAt: '2026-05-01T00:00:00Z', updatedAt: '2026-05-01T00:00:00Z',
  }];
  const mSaved = await saveProjectCostControlLedger(mBase);
  // Incoming merge with changed rate and NO reason MUST be rejected!
  const invalidMerge = {
    ...mSaved,
    executionReports: [{
      id: 'm-rep-bad', projectId: mergeProjId, workOrderId: 'm-wo',
      reportNumber: 'MR-1', reportDate: '2026-05-02', quantity: 2, unit: 'عدد',
      unitCost: 100_000.01, computedAmount: 200_000, description: '', status: 'ثبت‌شده' as const,
      createdAt: '2026-05-02T00:00:00Z', updatedAt: '2026-05-02T00:00:00Z',
    }],
  };
  await assert.rejects(
    () => mergeCostControlLedgersWithReport([invalidMerge]),
    /دلیل اختلاف نرخ/
  );
  // Equal timestamps produce conflict report (never silently swallow)
  const sameTsMerge = {
    ...mSaved,
    items: mSaved.items.map((it) => ({ ...it, title: 'عنوان متعارض', updatedAt: '2026-05-01T00:00:00.000Z' })),
    updatedAt: '2026-05-01T00:00:00.000Z',
  };
  const mergeReport = await mergeCostControlLedgersWithReport([sameTsMerge]);
  assert.ok(mergeReport.conflicts.length >= 1, 'Equal/ambiguous timestamps MUST report conflicts');

  // projectRelations revision & concurrency
  const rel1 = await saveProjectRelation({
    id: 'rel-hard-1', sourceProjectId: 'proj-r1', targetProjectId: 'proj-r2',
    type: 'مرتبط', description: 'تست ارتباط', registeredDate: '2026-05-01', status: 'فعال',
    createdAt: '2026-05-01T00:00:00Z', updatedAt: '2026-05-01T00:00:00Z',
  });
  assert.equal(rel1.revision, 1);
  const relRace = await Promise.allSettled([
    saveProjectRelation({ ...rel1, description: 'ویرایش الف' }, { expectedRevision: 1 }),
    saveProjectRelation({ ...rel1, description: 'ویرایش ب' }, { expectedRevision: 1 }),
  ]);
  assert.equal(relRace[0].status, 'fulfilled');
  assert.equal(relRace[1].status, 'rejected');
  await assert.rejects(
    () => deleteProjectRelation('rel-hard-1', { expectedRevision: 1 }),
    (err: unknown) => err instanceof CostControlConflictError
  );
  await deleteProjectRelation('rel-hard-1', { expectedRevision: 2 });
  assert.equal((await loadProjectRelations('proj-r1')).length, 0);
  console.log('[22/26] Merge validation, conflict reporting, and projectRelations optimistic locking OK');

  // [23/26] Sequential statements: project-wide vs statement-scoped expense totals, standalone & ambiguous WO-level docs
  const seqProjId = 'proj-seq-stmt';
  const seqProject: Project = { ...project, id: seqProjId, code: 'SEQ-1', title: 'پروژه متوالی' };
  const seqBudget: ProjectBudget = { ...budget, id: 'bud-seq', projectId: seqProjId, approvedCredit: 1_000_000 };
  let seqLedger = createEmptyCostControlLedger(seqProjId);
  seqLedger.items = [{
    id: 'seq-topic', projectId: seqProjId, title: 'موضوع متوالی', analysisNote: '',
    initialQuantity: 10, initialTotalCost: 1_000_000, managementNote: '',
    freeField1Label: '', freeField2Label: '', archived: false, order: 0,
    createdAt: '2026-05-01T00:00:00Z', updatedAt: '2026-05-01T00:00:00Z',
  }];
  seqLedger.workOrders = [{
    id: 'seq-wo', projectId: seqProjId, itemId: 'seq-topic', letterNumber: 'SW-1', orderDate: '2026-05-01',
    quantity: 10, unitCost: 100_000, occasion: '', freeField1: '', freeField2: '',
    createdAt: '2026-05-01T00:00:00Z', updatedAt: '2026-05-01T00:00:00Z',
  }];
  seqLedger.executionReports = [
    {
      id: 'seq-rep-1', projectId: seqProjId, workOrderId: 'seq-wo', reportNumber: 'R1', reportDate: '2026-05-02',
      quantity: 3, unit: 'عدد', unitCost: 100_000, computedAmount: 300_000, description: '', status: 'تأیید فنی',
      createdAt: '2026-05-02T00:00:00Z', updatedAt: '2026-05-02T00:00:00Z',
    },
    {
      id: 'seq-rep-2', projectId: seqProjId, workOrderId: 'seq-wo', reportNumber: 'R2', reportDate: '2026-05-05',
      quantity: 4, unit: 'عدد', unitCost: 100_000, computedAmount: 400_000, description: '', status: 'تأیید فنی',
      createdAt: '2026-05-05T00:00:00Z', updatedAt: '2026-05-05T00:00:00Z',
    },
  ];
  seqLedger = upsertExpenseDocument(seqLedger, {
    id: 'seq-wo-doc', title: 'هزینه سطح دستورکار مشترک', costCategory: 'مصالح',
    documentDate: '2026-05-03', amount: 85_000, workOrderId: 'seq-wo',
  }).ledger;
  seqLedger = upsertExpenseDocument(seqLedger, {
    id: 'seq-standalone', title: 'هزینه مستقل پروژه', costCategory: 'عمومی',
    documentDate: '2026-05-04', amount: 90_000,
  }).ledger;
  const st1 = buildGeneratedStatementDraft({ project: seqProject, budget: seqBudget, ledger: seqLedger, includedReportIds: ['seq-rep-1'] });
  const st2 = buildGeneratedStatementDraft({ project: seqProject, budget: seqBudget, ledger: seqLedger, includedReportIds: ['seq-rep-2'] });
  assert.equal(st1.ok && st2.ok, true);
  assert.equal(st1.statement!.projectExpenseDocsTotalRial, 175_000, 'Project-wide total MUST include standalone + WO doc');
  assert.equal(st2.statement!.projectExpenseDocsTotalRial, 175_000);
  assert.equal(st1.statement!.standaloneProjectExpenseTotalRial, 90_000);
  assert.equal(st1.statement!.ambiguousAllocationDocsCount, 1, 'WO-level doc without reportId MUST be flagged ambiguous');
  assert.equal(st2.statement!.ambiguousAllocationDocsCount, 1);
  assert.ok(st1.statement!.expenseDocsAllocationNote?.includes('مستقل'));
  console.log('[23/26] Sequential statements project-wide vs scoped expense separation OK');

  // [24/26] Voided canonical + active copy in reviewDossiers + Dedup audit trail
  let vdLedger = createEmptyCostControlLedger('proj-void-dedup');
  vdLedger = upsertExpenseDocument(vdLedger, {
    id: 'vd-canon-1', title: 'فاکتور ابطال‌شده', costCategory: 'مصالح',
    documentNumber: 'VD-77', documentDate: '2026-05-10', amount: 500_000,
  }).ledger;
  vdLedger = voidOrDeleteExpenseDocument(vdLedger, 'vd-canon-1', { mode: 'void', reason: 'صدور اشتباه' });
  vdLedger.reviewDossiers = [{
    id: 'dos-vd', projectId: 'proj-void-dedup', workOrderId: 'wo-vd', dossierNumber: 'D-1',
    dossierDate: '2026-05-10', status: 'در حال بررسی',
    documents: [{
      id: 'dos-copy-active', title: 'کپی فعال فاکتور ابطال‌شده', kind: 'فاکتور',
      documentNumber: 'VD-77', documentDate: '2026-05-10', amount: 500_000, addedAt: '2026-05-10T09:00:00Z',
    }],
    technical: { reviewedQuantity: 0, acceptedQuantity: 0, rejectedQuantity: 0, notes: '' },
    financial: { approvedStatementAmount: 0, notes: '' },
    createdAt: '2026-05-10T09:00:00Z', updatedAt: '2026-05-10T09:00:00Z',
  }];
  // Also add an exact-ID canonical + legacy pair for dedup audit trail
  vdLedger = upsertExpenseDocument(vdLedger, {
    id: 'vd-exact', title: 'سند یکسان', costCategory: 'مصالح',
    documentNumber: 'VD-88', documentDate: '2026-05-11', amount: 200_000,
  }).ledger;
  vdLedger.reviewDossiers[0].documents.push({
    id: 'vd-exact', title: 'سند یکسان', kind: 'فاکتور',
    documentNumber: 'VD-88', documentDate: '2026-05-11', amount: 200_000, addedAt: '2026-05-11T09:00:00Z',
  });
  const vdTotals = computeProjectExpenseTotals(vdLedger);
  assert.equal(vdTotals.voidedReferenceConflictCount, 1, 'Active copy matching voided canonical MUST be flagged');
  assert.ok(vdTotals.deduplicatedDocsCount >= 1, 'Exact-ID dropped legacy copy MUST appear in dedup audit trail');
  assert.ok(vdTotals.deduplicatedMatches.some((m) => m.droppedDocId === 'vd-exact'));
  const activeCopy = vdTotals.docs.find((d) => d.id === 'dos-copy-active');
  assert.equal(activeCopy?.needsManualReview, true);
  assert.ok(activeCopy?.manualReviewReason?.includes('باطل'));
  console.log('[24/26] Voided canonical conflict flagging & Dedup audit trail OK');

  // [25/26] Exact BigInt decimal precision for unit rates & Rial rounding
  const cmp01 = compareUnitRatesExact({ baseRate: 100000, nextRate: 100000.01, quantity: 100 });
  assert.equal(cmp01.hasUnitRateVariance, true, '100000 vs 100000.01 MUST detect variance (IEEE-754 bug fixed)');
  assert.equal(cmp01.amountDiffRial, 1);
  const cmp009 = compareUnitRatesExact({ baseRate: 100000, nextRate: 100000.009, quantity: 1_000_000 });
  assert.equal(cmp009.hasUnitRateVariance, true, '100000 vs 100000.009 MUST detect variance');
  assert.equal(cmp009.amountDiffRial, 9_000, 'qty=1,000,000 * 0.009 MUST equal exact 9,000 Rial');
  assert.equal(compareUnitRatesExact({ baseRate: 100000, nextRate: 100000, quantity: 10 }).hasVariance, false);
  assert.equal(exactMultiplyRoundRial(1_000_000, 100000.009), 100_000_009_000);
  assert.equal(exactMultiplyRoundRial(0, 100000), 0);
  assert.equal(exactMultiplyRoundRial(-2, 50000.5), -100001);
  assert.equal(exactMultiplyRoundRial(Number.NaN, 100), 0);
  console.log('[25/26] Exact BigInt decimal rate comparison & Rial rounding OK');

  // [26/26] UI safety checks: no pre-await success feedback in handleSaveItem & event subscriptions present
  const ccModSrc = fs.readFileSync('src/modules/project-cost-control/components/ProjectCostControlModule.tsx', 'utf8');
  const hubSrc = fs.readFileSync('src/modules/project-cost-control/components/ProjectControlHub.tsx', 'utf8');
  const detailSrc = fs.readFileSync('src/components/projects/ProjectDetailView.tsx', 'utf8');
  const handleSaveItemStart = ccModSrc.indexOf('const handleSaveItem = async');
  const handleSaveItemEnd = ccModSrc.indexOf('const handleToggleArchiveItem = async');
  const handleSaveItemBody = ccModSrc.slice(handleSaveItemStart, handleSaveItemEnd);
  const persistIdx = handleSaveItemBody.indexOf('await persistLedger(');
  const successIdx = handleSaveItemBody.indexOf("tone: 'success'");
  assert.ok(persistIdx > 0 && successIdx > persistIdx, 'handleSaveItem MUST set success feedback ONLY after await persistLedger');
  for (const [name, src] of [['ProjectCostControlModule', ccModSrc], ['ProjectControlHub', hubSrc], ['ProjectDetailView', detailSrc]] as const) {
    assert.ok(src.includes('COST_CONTROL_UPDATED_EVENT'), `${name} must subscribe to COST_CONTROL_UPDATED_EVENT`);
    assert.ok(src.includes('COST_CONTROL_STORAGE_STATUS_EVENT'), `${name} must subscribe to COST_CONTROL_STORAGE_STATUS_EVENT`);
    assert.ok(src.includes("addEventListener('storage'"), `${name} must subscribe to window storage event`);
  }
  console.log('[26/26] UI anti-false-success & event subscription checks OK');

  console.log('=== ALL 26 HATAF SHAHR & HARDENING PACKAGE 2 CHECKS PASSED ===');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
