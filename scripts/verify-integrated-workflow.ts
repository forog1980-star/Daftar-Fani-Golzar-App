import assert from 'node:assert/strict';
import {
  computeProjectExecutionSummary,
  computeProjectReviewLedgerRows,
  createNewReviewDossier,
  evaluateReviewDossierFinalization,
  finalizeReviewDossier,
} from '../src/modules/project-cost-control/calculations';
import { syncFinancialsFromTechnicalAndDocs } from '../src/modules/project-cost-control/integratedWorkflow';
import {
  CostControlItem,
  CostControlWorkOrder,
  ReviewDossierDocument,
  WorkOrderExecutionReport,
} from '../src/modules/project-cost-control/types';

const PROJECT_ID = 'project-integrated-test';
const TOPIC_ID = 'topic-ketibe-test';
const WORK_ORDER_ID = 'wo-ketibe-test';
const UNIT_RATE = 150_000_000;

const topic = {
  id: TOPIC_ID,
  projectId: PROJECT_ID,
  title: 'تأمین و نصب کتیبه شهدا',
} as CostControlItem;

const workOrder: CostControlWorkOrder = {
  id: WORK_ORDER_ID,
  projectId: PROJECT_ID,
  itemId: TOPIC_ID,
  letterNumber: 'WO-TEST-001',
  internalNumber: 'INT-TEST-001',
  title: 'تأمین و نصب کتیبه',
  orderDate: '2026-12-01',
  quantity: 200,
  unit: 'عدد',
  unitCost: UNIT_RATE,
  occasion: 'آزمایش یکپارچگی',
  freeField1: '',
  freeField2: '',
  executorName: 'پیمانکار آزمایشی',
  responsibleName: 'کارشناس دفتر فنی',
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
};

function report(
  id: string,
  quantity: number,
  status: WorkOrderExecutionReport['status'] = 'تأیید فنی'
): WorkOrderExecutionReport {
  return {
    id,
    projectId: PROJECT_ID,
    workOrderId: WORK_ORDER_ID,
    reportNumber: id,
    reportDate: '2026-12-10',
    quantity,
    unit: 'عدد',
    unitCost: UNIT_RATE,
    computedAmount: quantity * UNIT_RATE,
    description: 'گزارش اجرای آزمایشی',
    status,
    linkedItemIds: [TOPIC_ID],
    createdAt: '2026-12-10T08:00:00.000Z',
    updatedAt: '2026-12-10T08:00:00.000Z',
  };
}

function document(
  id: string,
  kind: ReviewDossierDocument['kind'],
  amount: number,
  sourceRefId?: string
): ReviewDossierDocument {
  return {
    id,
    kind,
    title: id,
    documentDate: '2026-12-10',
    amount,
    quantity: kind === 'گزارش انجام کار' ? amount / UNIT_RATE : undefined,
    unit: kind === 'گزارش انجام کار' ? 'عدد' : undefined,
    sourceRefType: sourceRefId ? 'execution-report' : 'manual',
    sourceRefId,
    addedAt: '2026-12-10T08:00:00.000Z',
  };
}

function dossierBase() {
  const dossier = createNewReviewDossier({
    id: 'dossier-integrated-test',
    caseNumber: 'RD-TEST-001',
    projectId: PROJECT_ID,
    projectTitle: 'پروژه آزمایشی کنترل کتیبه',
    workOrder,
    itemId: TOPIC_ID,
    topicTitle: topic.title,
    contractorName: 'پیمانکار آزمایشی',
    responsibleName: 'کارشناس دفتر فنی',
    createdDate: '2026-12-10',
    periodLabel: 'آذر ۱۴۰۵',
    description: 'رسیدگی آزمایشی کارکرد کتیبه',
    actor: 'کارشناس دفتر فنی',
  });
  dossier.currentStage = 6;
  dossier.status = 'آماده نهایی‌سازی';
  dossier.technical.technicalOpinion = 'کنترل فنی انجام شد.';
  dossier.finalCheck = {
    documentsComplete: true,
    quantitiesAndAmountsReconciled: true,
    discrepanciesResolved: true,
    discrepancyNotes: '',
    finalTechnicalNote: 'آماده بررسی نهایی',
    financialReferralStatus: 'ارجاع‌نشده',
  };
  return dossier;
}

function log(name: string) {
  console.log(`✓ ${name}`);
}

async function run() {
  const reports = [
    report('exec-50-a', 50),
    report('exec-50-b', 50),
    report('exec-100-c', 100),
  ];
  let dossier = dossierBase();
  dossier.documents = [
    document('invoice-7.5b', 'فاکتور', 7_500_000_000),
    document('report-doc-a', 'گزارش انجام کار', 7_500_000_000, 'exec-50-a'),
    document('report-doc-b', 'گزارش انجام کار', 7_500_000_000, 'exec-50-b'),
    document('report-doc-c', 'گزارش انجام کار', 15_000_000_000, 'exec-100-c'),
  ];
  dossier.linkedExecutionReportIds = ['exec-50-a', 'exec-50-b', 'exec-100-c', 'exec-50-a'];

  // 1. Source reconciliation deduplicates linked reports and resolves topic by ID.
  const synced = syncFinancialsFromTechnicalAndDocs(
    dossier,
    reports,
    [topic],
    [workOrder]
  );
  dossier = synced.dossier;
  assert.equal(synced.linkedReportsCount, 3);
  assert.equal(dossier.topicTitle, topic.title);
  assert.equal(dossier.technical.reportedQuantity, 200);
  assert.equal(dossier.technical.reviewedQuantity, 200);
  assert.equal(dossier.technical.acceptedQuantity, 200);
  assert.equal(dossier.technical.computedReportedAmount, 30_000_000_000);
  assert.equal(dossier.financial.expenseDocsAmount, 7_500_000_000);
  assert.equal(dossier.financial.reportedWorkAmount, 30_000_000_000);
  assert.equal(dossier.financial.reviewedWorkAmount, 30_000_000_000);
  assert.equal(dossier.financial.acceptedWorkAmount, 30_000_000_000);
  log('linked execution reports, expense documents and topic identity reconcile without duplication');

  // 2. Pending and draft work is reported, but is not treated as technically accepted.
  const mixed = syncFinancialsFromTechnicalAndDocs(
    {
      ...dossierBase(),
      linkedExecutionReportIds: ['approved-50', 'pending-50', 'draft-100'],
    },
    [
      report('approved-50', 50, 'تأیید فنی'),
      report('pending-50', 50, 'در انتظار بررسی'),
      report('draft-100', 100, 'ثبت اولیه گزارش اجرا'),
    ],
    [topic],
    [workOrder]
  ).dossier;
  assert.equal(mixed.technical.reportedQuantity, 200);
  assert.equal(mixed.technical.reviewedQuantity, 50);
  assert.equal(mixed.technical.acceptedQuantity, 50);
  assert.equal(mixed.financial.acceptedWorkAmount, 7_500_000_000);
  log('draft and pending execution never inflate technically accepted work');

  // 3. Missing source IDs are reported and not silently fabricated.
  const missing = syncFinancialsFromTechnicalAndDocs(
    { ...dossierBase(), linkedExecutionReportIds: ['missing-execution-id'] },
    reports,
    [topic],
    [workOrder]
  );
  assert.equal(missing.linkedReportsCount, 0);
  assert.ok(missing.warnings.some((warning) => warning.includes('پیدا نشد')));
  log('missing execution source references remain visible');

  // 4. A dossier with work quantities but no linked execution report cannot be finalized.
  const noSource = dossierBase();
  noSource.technical.reportedQuantity = 50;
  noSource.technical.reviewedQuantity = 50;
  noSource.technical.acceptedQuantity = 50;
  noSource.technical.unitRate = UNIT_RATE;
  noSource.technical.computedReportedAmount = 7_500_000_000;
  noSource.technical.computedReviewedAmount = 7_500_000_000;
  noSource.technical.computedAcceptedAmount = 7_500_000_000;
  noSource.documents = [document('invoice-only', 'فاکتور', 7_500_000_000)];
  noSource.financial.expenseDocsAmount = 7_500_000_000;
  noSource.financial.reportedWorkAmount = 7_500_000_000;
  noSource.financial.reviewedWorkAmount = 7_500_000_000;
  noSource.financial.acceptedWorkAmount = 7_500_000_000;
  const noSourceCheck = evaluateReviewDossierFinalization(noSource, { executionReports: [] });
  assert.equal(noSourceCheck.canFinalize, false);
  assert.ok(noSourceCheck.blockers.some((blocker) => blocker.includes('گزارش اجرای واقعی')));
  log('expense documents alone cannot substitute for execution reports');

  // 5. A reconciled dossier can be finalized, with zero financial approval/payment kept separate.
  const finalized = finalizeReviewDossier(dossier, 'کارشناس دفتر فنی', {
    executionReports: reports,
    projectStatements: [],
    projectPayments: [],
  });
  assert.equal(finalized.ok, true);
  assert.equal(finalized.dossier.status, 'نهایی‌شده');
  assert.equal(finalized.dossier.ledgerTransfer?.acceptedWorkAmount, 30_000_000_000);
  assert.equal(finalized.dossier.ledgerTransfer?.confirmedPaidAmount, 0);
  assert.equal(finalized.dossier.financial.financeApproval, 'ثبت‌نشده');
  log('finalization transfers accepted work without creating finance approval or payment');

  // 6. Legacy zero snapshots are read using source-backed dossier values and topic IDs.
  const legacy = {
    ...dossierBase(),
    id: 'legacy-dossier',
    caseNumber: 'RD-LEGACY-001',
    status: 'نهایی‌شده' as const,
    technical: {
      ...dossierBase().technical,
      reportedQuantity: 50,
      reviewedQuantity: 50,
      acceptedQuantity: 50,
      unitRate: UNIT_RATE,
      computedReportedAmount: 0,
      computedReviewedAmount: 0,
      computedAcceptedAmount: 0,
    },
    topicTitle: '',
    itemId: undefined,
    linkedItemIds: [],
    documents: [document('legacy-invoice', 'فاکتور', 7_500_000_000)],
    ledgerTransfer: {
      transferId: 'ledger-legacy-r1',
      revision: 1,
      transferredAt: '2026-12-10T10:00:00.000Z',
      reviewedQuantity: 50,
      acceptedQuantity: 50,
      rejectedQuantity: 0,
      unit: 'عدد',
      expenseDocsAmount: 0,
      reportedWorkAmount: 0,
      reviewedWorkAmount: 0,
      acceptedWorkAmount: 0,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
    },
  };
  const legacyLedger = computeProjectReviewLedgerRows(
    PROJECT_ID,
    [legacy, legacy],
    { preset: 'all' },
    [topic],
    [workOrder]
  );
  assert.equal(legacyLedger.totalRows, 1);
  assert.equal(legacyLedger.rows[0].topicTitle, topic.title);
  assert.equal(legacyLedger.rows[0].expenseDocsAmount, 7_500_000_000);
  assert.equal(legacyLedger.rows[0].acceptedWorkAmount, 7_500_000_000);
  log('legacy zero ledger snapshots recover amounts and topic labels from preserved source records');

  // 7. The cost basket uses approved execution amounts, not the full work-order commitment.
  const partialExecution = computeProjectExecutionSummary(
    PROJECT_ID,
    [topic],
    [workOrder],
    [report('exec-partial-50', 50)]
  );
  assert.equal(partialExecution.totalApprovedAmount, 7_500_000_000);
  assert.equal(partialExecution.byTopic[TOPIC_ID].approvedAmount, 7_500_000_000);
  assert.equal(workOrder.quantity * workOrder.unitCost, 30_000_000_000);
  log('cost basket execution amount remains separate from the full work-order commitment');

  console.log('Integrated workflow verification: 7/7 scenarios passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
