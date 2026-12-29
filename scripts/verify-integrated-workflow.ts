/**
 * Isolated in-memory verification script for the integrated project cost control workflow.
 * ZERO writes to IndexedDB, Supabase, or any real project data.
 *
 * Run with: npx tsx scripts/verify-integrated-workflow.ts
 */
import assert from 'node:assert/strict';
import {
  applySupervisorStatementApproval,
  computeIntegratedProjectWorkflowSummary,
  computeProjectReviewLedgerRows,
  computeWorkOrderRateVariance,
  createEmptyCostControlLedger,
  evaluateReviewDossierFinalization,
  finalizeReviewDossier,
  openReviewDossierAmendment,
  recomputeTechnicalControlAmounts,
  resolveTopicTitleById,
  revokeSupervisorStatementApproval,
  SUPERVISOR_PENDING_WARNING,
  syncFinancialsFromTechnicalAndDocs,
  validateExecutionStageEntry,
} from '../src/modules/project-cost-control';
import type {
  CostControlItem,
  CostControlWorkOrder,
  ProjectCostControlLedger,
  WorkOrderExecutionReport,
  WorkOrderReviewDossier,
} from '../src/modules/project-cost-control/types';
import type { PaymentRecord, ProgressStatement, Project, ProjectBudget } from '../src/types';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

const NOW = '2026-12-26T10:00:00.000Z';

function makeDemoProjectAndBudget(): { project: Project; budget: ProjectBudget } {
  const project: Project = {
    id: 'demo_katibeh_proj',
    code: 'DEMO-KT-01',
    title: 'پروژه آزمایشی کنترل کتیبه',
    type: 'عمرانی',
    status: 'در حال اجرا',
    client: 'اداره گلزار شهدا (آزمایشی)',
    location: 'محیط ایزوله آزمون',
    contractor: 'پیمانکار آزمایشی',
    supervisorName: 'مهندس ناظر آزمایشی',
    stages: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
  const budget: ProjectBudget = {
    id: 'demo_katibeh_budget',
    projectId: project.id,
    fiscalYear: '1405',
    approvedCredit: 600_000_000_000, // 60 میلیارد تومان = 600 میلیارد ریال
    allocatedCredit: 600_000_000_000,
    notifiedCredit: 600_000_000_000,
    fundedCredit: 600_000_000_000,
    committedAmount: 30_000_000_000,
    updatedAt: NOW,
  };
  return { project, budget };
}

function makeDemoBaseLedger(projectId: string): ProjectCostControlLedger {
  const topic: CostControlItem = {
    id: 'topic_katibeh',
    projectId,
    title: 'تأمین و نصب کتیبه شهدا',
    unit: 'عدد',
    initialQuantity: 200,
    unitCost: 150_000_000,
    trackingMode: 'hybrid',
    status: 'فعال',
    createdAt: NOW,
    updatedAt: NOW,
  };

  const wo: CostControlWorkOrder = {
    id: 'wo_katibeh_1',
    projectId,
    itemId: topic.id,
    linkedItemIds: [topic.id],
    letterNumber: 'WO-DEMO-001',
    title: 'دستورکار کتیبه آزمایشی',
    executorName: 'پیمانکار آزمایشی',
    unit: 'عدد',
    quantity: 200,
    unitCost: 150_000_000, // 150 میلیون ریال
    status: 'در حال اجرا',
    issueDate: '2026-12-01',
    createdAt: NOW,
    updatedAt: NOW,
  };

  return {
    ...createEmptyCostControlLedger(projectId),
    items: [topic],
    workOrders: [wo],
    executionReports: [],
    reviewDossiers: [],
    supervisorApprovals: [],
  };
}

function makeStage(
  id: string,
  projectId: string,
  workOrderId: string,
  qty: number,
  unitCost: number,
  date: string,
  overrides: Partial<WorkOrderExecutionReport> = {}
): WorkOrderExecutionReport {
  return {
    id,
    projectId,
    workOrderId,
    reportNumber: `EX-${id}`,
    reportDate: date,
    periodLabel: `دوره ${date}`,
    quantity: qty,
    unit: 'عدد',
    unitCost,
    workOrderInitialUnitCost: 150_000_000,
    status: 'تأیید فنی',
    hasRealExecutionReport: true,
    recordedBy: 'کارشناس دفتر فنی',
    recordedAt: NOW,
    technicalApprovedBy: 'کارشناس دفتر فنی',
    technicalApprovedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

// 1-4. Full 50 + 50 + 100 = 200 scenario
test('1. نمونه کامل ۵۰ + ۵۰ + ۱۰۰ کتیبه با بودجه ۶۰۰ میلیارد ریال', () => {
  const { project, budget } = makeDemoProjectAndBudget();
  const baseLedger = makeDemoBaseLedger(project.id);
  const statements: ProgressStatement[] = [];
  const payments: PaymentRecord[] = [];

  // Stage 0 (no execution yet)
  const s0 = computeIntegratedProjectWorkflowSummary({
    project,
    budget,
    ledger: baseLedger,
    projectStatements: statements,
    projectPayments: payments,
  });
  assert.equal(s0.initialBudgetRial, 600_000_000_000);
  assert.equal(s0.initialWorkOrdersCommitmentRial, 30_000_000_000);
  assert.equal(s0.totalCumulativeApprovedCostRial, 0);
  assert.equal(s0.remainingProjectBudgetRial, 600_000_000_000);
  assert.equal(s0.workOrders[0].remainingQuantity, 200);
  assert.equal(s0.supervisorApprovalStatus, 'در انتظار تأیید نهایی ناظر');
  assert.equal(s0.canIssueFinalStatement, false);
  assert.equal(s0.supervisorWarningMessage, SUPERVISOR_PENDING_WARNING);

  // Stage 1: 50 qty
  const st1 = makeStage('s1', project.id, 'wo_katibeh_1', 50, 150_000_000, '2026-12-05');
  const l1: ProjectCostControlLedger = { ...baseLedger, executionReports: [st1] };
  const s1 = computeIntegratedProjectWorkflowSummary({ project, budget, ledger: l1 });
  assert.equal(s1.workOrders[0].approvedQuantity, 50);
  assert.equal(s1.workOrders[0].remainingQuantity, 150);
  assert.equal(s1.totalCumulativeApprovedCostRial, 7_500_000_000);
  assert.equal(s1.totalExpenseDocsAmountRial, 0);
  assert.equal(s1.hasMissingFinancialDocsForAcceptedWork, true);
  assert.equal(s1.remainingProjectBudgetRial, 592_500_000_000);
  assert.equal(s1.remainingBudgetAfterExpensesRial, 600_000_000_000);
  assert.equal(s1.remainingBudgetAfterApprovedWorkRial, 592_500_000_000);
  assert.equal(s1.initialWorkOrdersCommitmentRial, 30_000_000_000);

  // Stage 2: +50 qty (cum 100)
  const st2 = makeStage('s2', project.id, 'wo_katibeh_1', 50, 150_000_000, '2026-12-10');
  const l2: ProjectCostControlLedger = { ...baseLedger, executionReports: [st1, st2] };
  const s2 = computeIntegratedProjectWorkflowSummary({ project, budget, ledger: l2 });
  assert.equal(s2.workOrders[0].approvedQuantity, 100);
  assert.equal(s2.workOrders[0].remainingQuantity, 100);
  assert.equal(s2.totalCumulativeApprovedCostRial, 15_000_000_000);
  assert.equal(s2.remainingProjectBudgetRial, 585_000_000_000);
  assert.equal(s2.remainingBudgetAfterApprovedWorkRial, 585_000_000_000);

  // Stage 3: +100 qty (cum 200, remaining 0)
  const st3 = makeStage('s3', project.id, 'wo_katibeh_1', 100, 150_000_000, '2026-12-15');
  const l3: ProjectCostControlLedger = { ...baseLedger, executionReports: [st1, st2, st3] };
  const s3 = computeIntegratedProjectWorkflowSummary({ project, budget, ledger: l3 });
  assert.equal(s3.workOrders[0].approvedQuantity, 200);
  assert.equal(s3.workOrders[0].remainingQuantity, 0);
  assert.equal(s3.totalCumulativeApprovedCostRial, 30_000_000_000);
  assert.equal(s3.remainingProjectBudgetRial, 570_000_000_000);
  assert.equal(s3.remainingBudgetAfterApprovedWorkRial, 570_000_000_000);
  assert.equal(s3.workOrders[0].initialUnitCost, 150_000_000);
});

// 2. Over-remaining quantity blocked
test('2. جلوگیری از ثبت مقدار بیش از مانده دستورکار', () => {
  const { project } = makeDemoProjectAndBudget();
  const baseLedger = makeDemoBaseLedger(project.id);
  const wo = baseLedger.workOrders[0];
  const st1 = makeStage('s1', project.id, wo.id, 150, 150_000_000, '2026-12-05');

  const check = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: [st1],
    quantity: 51,
    unitCost: 150_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(check.valid, false);
  assert.equal(check.remainingBefore, 50);

  const okCheck = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: [st1],
    quantity: 50,
    unitCost: 150_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.remainingAfter, 0);
});

// 3. Zero double-counting on duplicate report IDs
test('3. عدم دوبارشماری گزارش‌های تکراری و تفکیک تعهد اولیه از هزینه واقعی', () => {
  const { project, budget } = makeDemoProjectAndBudget();
  const baseLedger = makeDemoBaseLedger(project.id);
  const st1 = makeStage('dup_s1', project.id, 'wo_katibeh_1', 50, 150_000_000, '2026-12-05');
  const l: ProjectCostControlLedger = { ...baseLedger, executionReports: [st1, { ...st1 }] };

  const s = computeIntegratedProjectWorkflowSummary({ project, budget, ledger: l });
  assert.equal(s.workOrders[0].approvedQuantity, 50);
  assert.equal(s.totalCumulativeApprovedCostRial, 7_500_000_000);
  assert.equal(s.initialWorkOrdersCommitmentRial, 30_000_000_000);
});

// 4. Rate variance requires mandatory reason & preserves WO rate
test('4. اختلاف نرخ نیاز به دلیل دارد و نرخ اولیه دستورکار تغییر نمی‌کند', () => {
  const { project } = makeDemoProjectAndBudget();
  const baseLedger = makeDemoBaseLedger(project.id);
  const wo = baseLedger.workOrders[0];
  const originalRate = wo.unitCost;

  const varCheck = computeWorkOrderRateVariance(wo, 165_000_000);
  assert.equal(varCheck.hasVariance, true);
  assert.equal(varCheck.diffPerUnit, 15_000_000);

  const missingReason = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: [],
    quantity: 10,
    unitCost: 165_000_000,
    status: 'تأیید فنی',
  });
  assert.equal(missingReason.valid, false);

  const withReason = validateExecutionStageEntry({
    workOrder: wo,
    existingReports: [],
    quantity: 10,
    unitCost: 165_000_000,
    rateVarianceReason: 'تعدیل مصالح سنگ کتیبه',
    status: 'تأیید فنی',
  });
  assert.equal(withReason.valid, true);
  assert.equal(wo.unitCost, originalRate);
});

// 5. Topic ID resolution works even when d.topicTitle is empty
test('5. بازیابی عنوان موضوع از روی شناسه واقعی در دفتر کل حتی بدون topicTitle', () => {
  const { project } = makeDemoProjectAndBudget();
  const baseLedger = makeDemoBaseLedger(project.id);

  const resolved = resolveTopicTitleById({
    explicitTitle: '',
    workOrder: baseLedger.workOrders[0],
    items: baseLedger.items,
  });
  assert.equal(resolved.topicId, 'topic_katibeh');
  assert.equal(resolved.topicTitle, 'تأمین و نصب کتیبه شهدا');

  const dossier: WorkOrderReviewDossier = {
    id: 'rdos_topic_test',
    projectId: project.id,
    workOrderId: baseLedger.workOrders[0].id,
    workOrderNumber: 'WO-DEMO-001',
    caseNumber: 'RD-DEMO-001',
    title: 'پرونده آزمایشی',
    createdDate: '2026-12-05',
    periodLabel: 'آذر ۱۴۰۵',
    description: 'بررسی کارکرد آزمایشی',
    responsibleName: 'کارشناس دفتر فنی',
    revision: 1,
    currentStage: 7,
    status: 'نهایی‌شده',
    topicTitle: '',
    documents: [],
    technical: {
      unit: 'عدد',
      unitRate: 150_000_000,
      reportedQuantity: 50,
      reviewedQuantity: 50,
      acceptedQuantity: 50,
      rejectedQuantity: 0,
      technicalOpinion: 'مورد تأیید است',
      computedReportedAmount: 7_500_000_000,
      computedReviewedAmount: 7_500_000_000,
      computedAcceptedAmount: 7_500_000_000,
      computedRejectedAmount: 0,
    },
    financial: {
      expenseDocsAmount: 0,
      reportedWorkAmount: 7_500_000_000,
      reviewedWorkAmount: 7_500_000_000,
      acceptedWorkAmount: 7_500_000_000,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
    finalCheck: {
      documentsComplete: true,
      quantitiesAndAmountsReconciled: true,
      discrepanciesResolved: true,
    },
    ledgerTransfer: {
      transferId: 'tx_r1',
      transferredAt: NOW,
      revision: 1,
      reviewedQuantity: 50,
      acceptedQuantity: 50,
      rejectedQuantity: 0,
      unit: 'عدد',
      expenseDocsAmount: 0,
      reportedWorkAmount: 7_500_000_000,
      reviewedWorkAmount: 7_500_000_000,
      acceptedWorkAmount: 7_500_000_000,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
    history: [],
    createdAt: NOW,
    updatedAt: NOW,
  };

  const rows = computeProjectReviewLedgerRows(
    project.id,
    [dossier],
    { preset: 'all' },
    { items: baseLedger.items, workOrders: baseLedger.workOrders }
  );
  assert.equal(rows.rows.length, 1);
  assert.equal(rows.rows[0].topicTitle, 'تأمین و نصب کتیبه شهدا');
});

// 6. Expense doc is NOT treated as real execution report
test('6. تفکیک سند هزینه از گزارش اجرای واقعی', () => {
  const { project, budget } = makeDemoProjectAndBudget();
  const baseLedger = makeDemoBaseLedger(project.id);
  const stWithExpenseOnly = makeStage('s_exp', project.id, 'wo_katibeh_1', 20, 150_000_000, '2026-12-06', {
    hasRealExecutionReport: false,
    expenseDocs: [
      {
        id: 'exp_1',
        kind: 'فاکتور',
        number: 'INV-101',
        date: '2026-12-06',
        amount: 450_000_000,
        title: 'فاکتور خرید مصالح',
        isFieldExecutionReport: false,
      },
    ],
  });

  const s = computeIntegratedProjectWorkflowSummary({
    project,
    budget,
    ledger: { ...baseLedger, executionReports: [stWithExpenseOnly] },
  });
  assert.equal(s.totalExpenseDocsAmountRial, 450_000_000);
  assert.equal(s.workOrders[0].hasAnyRealExecutionReport, false);
});

// 7. syncFinancialsFromTechnicalAndDocs avoids explicit 0; explicit 0 blocked vs undefined allowed
test('7. محافظت در برابر صفر ناخواسته در مبلغ قابل‌قبول و حفظ سازگاری undefined', () => {
  const baseDossier: WorkOrderReviewDossier = {
    id: 'rdos_zero_guard',
    projectId: 'p1',
    workOrderId: 'w1',
    workOrderNumber: 'WO-Z-1',
    caseNumber: 'RD-Z-1',
    title: 'تست صفر',
    createdDate: '2026-12-05',
    periodLabel: 'آذر ۱۴۰۵',
    description: 'بررسی عدم ثبت صفر ناخواسته',
    responsibleName: 'کارشناس دفتر فنی',
    revision: 1,
    currentStage: 6,
    status: 'در حال بررسی',
    documents: [
      {
        id: 'doc_z_1',
        kind: 'گزارش انجام کار',
        title: 'گزارش کار آزمایشی',
        documentDate: '2026-12-05',
        sourceRefType: 'execution-report',
        sourceRefId: 'ex_1',
      },
    ],
    technical: {
      unit: 'عدد',
      unitRate: 1_000,
      reportedQuantity: 10,
      reviewedQuantity: 10,
      acceptedQuantity: 0,
      rejectedQuantity: 0,
      technicalOpinion: 'در حال بررسی',
      computedReportedAmount: 10_000,
      computedReviewedAmount: 10_000,
      computedAcceptedAmount: 0,
      computedRejectedAmount: 0,
    },
    financial: {
      expenseDocsAmount: 0,
      reportedWorkAmount: 0,
      reviewedWorkAmount: 0,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
    finalCheck: {
      documentsComplete: true,
      quantitiesAndAmountsReconciled: true,
      discrepanciesResolved: true,
    },
    history: [],
    createdAt: NOW,
    updatedAt: NOW,
  };

  const synced = syncFinancialsFromTechnicalAndDocs(baseDossier);
  assert.equal(synced.financial.acceptedWorkAmount, undefined);

  const tech10 = recomputeTechnicalControlAmounts({
    ...baseDossier.technical,
    acceptedQuantity: 10,
    technicalOpinion: 'تأیید کامل',
  });
  const explicitZeroDossier: WorkOrderReviewDossier = {
    ...baseDossier,
    technical: tech10,
    financial: {
      expenseDocsAmount: 0,
      reportedWorkAmount: 10_000,
      reviewedWorkAmount: 10_000,
      acceptedWorkAmount: 0,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
  };
  const zeroEval = evaluateReviewDossierFinalization(explicitZeroDossier);
  assert.equal(zeroEval.canFinalize, false);

  const undefDossier: WorkOrderReviewDossier = {
    ...baseDossier,
    technical: tech10,
    financial: {
      expenseDocsAmount: 0,
      reportedWorkAmount: 10_000,
      reviewedWorkAmount: 10_000,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
  };
  const undefEval = evaluateReviewDossierFinalization(undefDossier);
  assert.equal(undefEval.canFinalize, true);
  const finalized = finalizeReviewDossier(undefDossier, 'کاربر آزمون');
  assert.equal(finalized.ok, true);
  assert.equal(finalized.dossier.ledgerTransfer?.acceptedWorkAmount, 10_000);
});

// 8. Amendment deduplicates previousTransfers & preserves _r1 while active row moves to _r2
test('8. اصلاح پرونده رسیدگی ضمن حفظ _r1 و انتقال یکتای ردیف فعال به _r2 بدون تکرار', () => {
  const { project } = makeDemoProjectAndBudget();
  const baseLedger = makeDemoBaseLedger(project.id);
  const dossier: WorkOrderReviewDossier = {
    id: 'rdos_amend',
    projectId: project.id,
    workOrderId: baseLedger.workOrders[0].id,
    workOrderNumber: 'WO-DEMO-001',
    caseNumber: 'RD-AM-001',
    title: 'پرونده قابل اصلاح',
    createdDate: '2026-12-05',
    periodLabel: 'آذر ۱۴۰۵',
    description: 'پرونده آزمایشی جهت اصلاحیه',
    responsibleName: 'کارشناس دفتر فنی',
    revision: 1,
    currentStage: 7,
    status: 'نهایی‌شده',
    topicTitle: 'تأمین و نصب کتیبه شهدا',
    documents: [
      {
        id: 'doc_am_1',
        kind: 'گزارش انجام کار',
        title: 'گزارش کار مرحله اول',
        documentDate: '2026-12-05',
        sourceRefType: 'execution-report',
        sourceRefId: 's1',
      },
    ],
    technical: recomputeTechnicalControlAmounts({
      unit: 'عدد',
      unitRate: 150_000_000,
      reportedQuantity: 50,
      reviewedQuantity: 50,
      acceptedQuantity: 50,
      rejectedQuantity: 0,
      technicalOpinion: 'تأیید فنی مرحله اول',
      computedReportedAmount: 0,
      computedReviewedAmount: 0,
      computedAcceptedAmount: 0,
      computedRejectedAmount: 0,
    }),
    financial: {
      expenseDocsAmount: 0,
      reportedWorkAmount: 7_500_000_000,
      reviewedWorkAmount: 7_500_000_000,
      acceptedWorkAmount: 7_500_000_000,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
    finalCheck: {
      documentsComplete: true,
      quantitiesAndAmountsReconciled: true,
      discrepanciesResolved: true,
    },
    ledgerTransfer: {
      transferId: 'ledger_tx_rdos_amend_r1',
      transferredAt: NOW,
      revision: 1,
      reviewedQuantity: 50,
      acceptedQuantity: 50,
      rejectedQuantity: 0,
      unit: 'عدد',
      expenseDocsAmount: 0,
      reportedWorkAmount: 7_500_000_000,
      reviewedWorkAmount: 7_500_000_000,
      acceptedWorkAmount: 7_500_000_000,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
    history: [],
    createdAt: NOW,
    updatedAt: NOW,
  };

  const amended1 = openReviewDossierAmendment(dossier, 'بازبینی فنی مرحله اول', 'کاربر آزمون');
  assert.equal(amended1.ok, true);
  assert.equal(amended1.dossier.previousTransfers?.length, 1);
  assert.equal(amended1.dossier.previousTransfers?.[0].transferId, 'ledger_tx_rdos_amend_r1');

  const finalized2 = finalizeReviewDossier(
    {
      ...amended1.dossier,
      currentStage: 6,
      finalCheck: {
        documentsComplete: true,
        quantitiesAndAmountsReconciled: true,
        discrepanciesResolved: true,
      },
    },
    'کاربر آزمون'
  );
  assert.equal(finalized2.ok, true);
  assert.equal(finalized2.dossier.ledgerTransfer?.revision, 2);
  assert.equal(finalized2.dossier.previousTransfers?.length, 1);
  assert.equal(finalized2.dossier.previousTransfers?.[0].transferId, 'ledger_tx_rdos_amend_r1');

  // Open a second amendment and ensure _r1 + _r2 are deduplicated properly
  const amended2 = openReviewDossierAmendment(finalized2.dossier, 'بازبینی مجدد', 'کاربر آزمون');
  assert.equal(amended2.ok, true);
  const prevIds = (amended2.dossier.previousTransfers ?? []).map((t) => t.transferId);
  assert.equal(new Set(prevIds).size, prevIds.length);
  assert.equal(prevIds.includes('ledger_tx_rdos_amend_r1'), true);

  const rows = computeProjectReviewLedgerRows(
    project.id,
    [finalized2.dossier],
    { preset: 'all' },
    { items: baseLedger.items, workOrders: baseLedger.workOrders }
  );
  assert.equal(rows.rows.length, 1);
  assert.equal(rows.rows[0].revision, 2);
});

// 9. Supervisor Final Approval workflow & independence from finance/payment
test('9. چرخه تأیید نهایی ناظر، هشدار پیش از تأیید، استقلال از پرداخت و لغو با دلیل', () => {
  const { project, budget } = makeDemoProjectAndBudget();
  const baseLedger = makeDemoBaseLedger(project.id);
  const st1 = makeStage('s1', project.id, 'wo_katibeh_1', 50, 150_000_000, '2026-12-05');
  const l1: ProjectCostControlLedger = { ...baseLedger, executionReports: [st1] };
  const sBefore = computeIntegratedProjectWorkflowSummary({ project, budget, ledger: l1 });

  assert.equal(sBefore.canIssueFinalStatement, false);
  assert.equal(sBefore.supervisorWarningMessage, 'این صورت‌وضعیت هنوز به تأیید نهایی ناظر نرسیده است.');

  const failNoName = applySupervisorStatementApproval({
    ledger: l1,
    summary: sBefore,
    approverName: '   ',
  });
  assert.equal(failNoName.ok, false);

  const approvedRes = applySupervisorStatementApproval({
    ledger: l1,
    summary: sBefore,
    approverName: 'مهندس حسینی — ناظر مقیم',
    note: 'مطابق بازدید میدانی',
    nowIso: '2026-12-26T11:00:00.000Z',
  });
  assert.equal(approvedRes.ok, true);

  const sAfter = computeIntegratedProjectWorkflowSummary({
    project,
    budget,
    ledger: approvedRes.nextLedger,
  });
  assert.equal(sAfter.supervisorApprovalStatus, 'تأیید نهایی ناظر');
  assert.equal(sAfter.canIssueFinalStatement, true);
  assert.equal(sAfter.supervisorWarningMessage, null);
  assert.equal(sAfter.approvedStatementsAmountRial, 0);
  assert.equal(sAfter.confirmedPaidAmountRial, 0);

  const failNoReason = revokeSupervisorStatementApproval({
    ledger: approvedRes.nextLedger,
    projectId: project.id,
    actorName: 'مدیر فنی',
    reason: '',
  });
  assert.equal(failNoReason.ok, false);

  const revokedRes = revokeSupervisorStatementApproval({
    ledger: approvedRes.nextLedger,
    projectId: project.id,
    actorName: 'مدیر فنی',
    reason: 'نیاز به بازبینی مستندات',
    nowIso: '2026-12-26T12:00:00.000Z',
  });
  assert.equal(revokedRes.ok, true);
  assert.equal((revokedRes.nextLedger.supervisorApprovals ?? []).length, 2);

  const sRevoked = computeIntegratedProjectWorkflowSummary({
    project,
    budget,
    ledger: revokedRes.nextLedger,
  });
  assert.equal(sRevoked.supervisorApprovalStatus, 'در انتظار تأیید نهایی ناظر');
  assert.equal(sRevoked.canIssueFinalStatement, false);
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
