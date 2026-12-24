import assert from 'node:assert/strict';
import {
  computeWorkOrderApprovedProgress,
  computeWorkOrderExecutionSummary,
  computeReviewDossierFinancialDiscrepancies,
  createNewReviewDossier,
  recomputeTechnicalControlAmounts,
  finalizeReviewDossier,
  computeProjectReviewLedgerRows,
} from '../src/modules/project-cost-control/calculations';
import {
  CostControlWorkOrder,
  WorkOrderExecutionReport,
} from '../src/modules/project-cost-control/types';
import { PaymentRecord, ProgressStatement } from '../src/types';

function makeWo(overrides: Partial<CostControlWorkOrder> = {}): CostControlWorkOrder {
  return {
    id: 'wo_test_1',
    projectId: 'prj_test',
    itemId: '',
    letterNumber: '۱۴۰۵/۱۰۰',
    orderDate: '2026-12-01',
    quantity: 100,
    unitCost: 10_000,
    unit: 'مترمربع',
    occasion: 'تست',
    freeField1: '',
    freeField2: '',
    executionProgress: 85, // Legacy manual value — MUST be ignored by formula!
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function makeReport(overrides: Partial<WorkOrderExecutionReport> = {}): WorkOrderExecutionReport {
  return {
    id: 'rep_1',
    projectId: 'prj_test',
    workOrderId: 'wo_test_1',
    reportNumber: 'ER-1',
    reportDate: '2026-12-02',
    quantity: 20,
    unit: 'مترمربع',
    unitCost: 10_000,
    computedAmount: 200_000,
    description: 'گزارش',
    status: 'ثبت اولیه گزارش اجرا',
    createdAt: '2026-12-02T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
    ...overrides,
  };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS [${passed}]: ${name}`);
}

// 1. Legacy manual executionProgress MUST be ignored when no approved reports exist
check('No approved reports => 0% (legacy manual executionProgress=85 ignored)', () => {
  const wo = makeWo({ executionProgress: 85 });
  const p = computeWorkOrderApprovedProgress(wo, []);
  assert.equal(p.isCalculable, true);
  assert.equal(p.approvedQuantity, 0);
  assert.equal(p.percentCapped, 0);
  assert.equal(p.remainingQuantity, 100);
});

// 2. Draft, pending, returned, rejected reports NEVER count in approved progress
check('Draft/pending/returned/rejected NEVER count in approved progress', () => {
  const wo = makeWo({ quantity: 100 });
  const reps: WorkOrderExecutionReport[] = [
    makeReport({ id: 'r1', quantity: 20, status: 'ثبت اولیه گزارش اجرا' }),
    makeReport({ id: 'r2', quantity: 25, status: 'در انتظار بررسی' }),
    makeReport({ id: 'r3', quantity: 15, status: 'برگشت برای اصلاح' }),
    makeReport({ id: 'r4', quantity: 10, status: 'ردشده' }),
  ];
  const p = computeWorkOrderApprovedProgress(wo, reps);
  assert.equal(p.approvedQuantity, 0);
  assert.equal(p.draftQuantity, 20);
  assert.equal(p.pendingQuantity, 25);
  assert.equal(p.returnedQuantity, 15);
  assert.equal(p.rejectedQuantity, 10);
  assert.equal(p.recordedQuantity, 45);
  assert.equal(p.percentCapped, 0);
  const sum = computeWorkOrderExecutionSummary(wo, reps);
  assert.equal(sum.approvedAmount, 0);
  assert.equal(sum.pendingAmount, 450_000);
  assert.equal(sum.returnedAmount, 150_000);
  assert.equal(sum.rejectedAmount, 100_000);
});

// 3. Strictly approved reports accumulate accurately
check('Approved reports accumulate accurately (30 + 20 = 50% of 100)', () => {
  const wo = makeWo({ quantity: 100 });
  const reps: WorkOrderExecutionReport[] = [
    makeReport({ id: 'r1', quantity: 30, status: 'تأیید فنی' }),
    makeReport({ id: 'r2', quantity: 20, status: 'تأیید فنی' }),
    makeReport({ id: 'r3', quantity: 40, status: 'در انتظار بررسی' }),
  ];
  const p = computeWorkOrderApprovedProgress(wo, reps);
  assert.equal(p.approvedQuantity, 50);
  assert.equal(p.percentCapped, 50);
  assert.equal(p.remainingQuantity, 50);
  assert.equal(p.overageQuantity, 0);
  assert.equal(p.recordedQuantity, 90);
});

// 4. Editing an approved report updates progress without double-counting
check('Replacing/editing approved report produces no double-count', () => {
  const wo = makeWo({ quantity: 100 });
  const repsEdited: WorkOrderExecutionReport[] = [
    makeReport({ id: 'r1', quantity: 35, status: 'تأیید فنی' }),
  ];
  const p = computeWorkOrderApprovedProgress(wo, repsEdited);
  assert.equal(p.approvedQuantity, 35);
  assert.equal(p.percentCapped, 35);
});

// 5. Over-100% execution caps percent at 100 and surfaces overageQuantity
check('Over-100% approved work caps at 100% and flags overage separately', () => {
  const wo = makeWo({ quantity: 50, unit: 'عدد' });
  const reps: WorkOrderExecutionReport[] = [
    makeReport({ id: 'r1', quantity: 65, status: 'تأیید فنی' }),
  ];
  const p = computeWorkOrderApprovedProgress(wo, reps);
  assert.equal(p.isCalculable, true);
  assert.equal(p.percentCapped, 100);
  assert.equal(p.overageQuantity, 15);
  assert.equal(p.remainingQuantity, -15);
  assert.ok(p.statusLabel.includes('مازاد'));
});

// 6. Zero initial quantity or missing unit => non-calculable
check('initialQuantity <= 0 or missing unit => غیرقابل محاسبه مقداری', () => {
  const pZero = computeWorkOrderApprovedProgress(makeWo({ quantity: 0 }), [
    makeReport({ status: 'تأیید فنی', quantity: 10 }),
  ]);
  assert.equal(pZero.isCalculable, false);
  assert.equal(pZero.percentCapped, null);
  assert.equal(pZero.statusLabel, 'غیرقابل محاسبه مقداری');

  const pNoUnit = computeWorkOrderApprovedProgress(makeWo({ quantity: 50, unit: '' }), []);
  assert.equal(pNoUnit.isCalculable, false);
  assert.equal(pNoUnit.percentCapped, null);
  assert.equal(pNoUnit.statusLabel, 'غیرقابل محاسبه مقداری');
});

// 7. Reconcile Review Dossier vs financialLedger (ProgressStatement + PaymentRecord)
check('Detects financial discrepancy vs linked ProgressStatement & PaymentRecord without mutating either', () => {
  const wo = makeWo();
  const dossier = createNewReviewDossier({
    id: 'rd_1',
    caseNumber: 'RD-001',
    projectId: 'prj_test',
    projectTitle: 'پروژه تست',
    workOrder: wo,
    createdDate: '2026-12-01',
    periodLabel: 'آذر ۱۴۰۵',
    description: 'تست تطبیق',
    responsibleName: 'کارشناس',
  });
  dossier.linkedStatementIds = ['st_1'];
  dossier.financial.submittedStatementAmount = 500_000;
  dossier.financial.approvedStatementAmount = 500_000;
  dossier.financial.confirmedPaidAmount = 100_000;

  const statement: ProgressStatement = {
    id: 'st_1',
    projectId: 'prj_test',
    statementNumber: '۱',
    title: 'صورت‌وضعیت اول',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    submissionDate: '2026-12-01',
    currentStatementAmount: 1_000_000,
    previousCumulativeAmount: 0,
    hasVat: false,
    vatRate: 0,
    vatAmount: 0,
    insuranceDeduction: 0,
    goodPerformanceDeduction: 0,
    taxDeduction: 0,
    advanceRecovery: 0,
    otherDeductions: 0,
    netPayableAmount: 1_000_000,
    status: 'تأیید فنی',
    technicalReviewResult: 'تأیید فنی',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const payments: PaymentRecord[] = [
    {
      id: 'pay_1',
      projectId: 'prj_test',
      statementId: 'st_1',
      paymentDate: '2026-12-05',
      amount: 300_000,
      paymentType: 'چک',
      voucherNumber: 'V-101',
      hasValidVoucher: true,
      paymentStatus: 'پرداخت‌شده',
      description: 'پرداخت معتبر',
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
    {
      id: 'pay_unvouchered',
      projectId: 'prj_test',
      statementId: 'st_1',
      paymentDate: '2026-12-06',
      amount: 200_000,
      paymentType: 'حواله',
      voucherNumber: '',
      hasValidVoucher: false,
      paymentStatus: 'پرداخت‌شده',
      description: 'فاقد سند معتبر',
      createdAt: '2026-12-06T00:00:00Z',
      updatedAt: '2026-12-06T00:00:00Z',
    },
  ];

  const discs = computeReviewDossierFinancialDiscrepancies(dossier, [statement], payments);
  assert.equal(discs.length, 3);
  assert.equal(discs.find((d) => d.field === 'submittedStatementAmount')?.ledgerAmount, 1_000_000);
  assert.equal(discs.find((d) => d.field === 'approvedStatementAmount')?.ledgerAmount, 1_000_000);
  assert.equal(discs.find((d) => d.field === 'confirmedPaidAmount')?.ledgerAmount, 300_000);
  // Original dossier values remain untouched
  assert.equal(dossier.financial.submittedStatementAmount, 500_000);
  assert.equal(dossier.financial.confirmedPaidAmount, 100_000);
});

// 8. Idempotent finalization & ledger transfer with zero confirmed payment
check('Idempotent finalization permits confirmedPaidAmount=0 and never double-counts in ledger', () => {
  const wo = makeWo();
  const dossier = createNewReviewDossier({
    id: 'rd_idem',
    caseNumber: 'RD-002',
    projectId: 'prj_test',
    projectTitle: 'پروژه تست',
    workOrder: wo,
    createdDate: '2026-12-01',
    periodLabel: 'آذر ۱۴۰۵',
    description: 'تست نهایی‌سازی',
    responsibleName: 'کارشناس',
  });
  dossier.currentStage = 6;
  dossier.documents = [
    {
      id: 'd1',
      kind: 'گزارش انجام کار',
      title: 'گزارش ۱',
      documentDate: '2026-12-02',
      quantity: 10,
      amount: 100_000,
      addedAt: '2026-12-02T00:00:00Z',
    },
  ];
  dossier.technical = recomputeTechnicalControlAmounts({
    ...dossier.technical,
    reportedQuantity: 10,
    reviewedQuantity: 10,
    acceptedQuantity: 10,
    rejectedQuantity: 0,
    technicalOpinion: 'مورد تأیید فنی',
  });
  dossier.financial.reportedWorkAmount = 100_000;
  dossier.financial.reviewedWorkAmount = 100_000;
  dossier.financial.acceptedWorkAmount = 100_000;
  dossier.financial.confirmedPaidAmount = 0;
  dossier.finalCheck.documentsComplete = true;
  dossier.finalCheck.quantitiesAndAmountsReconciled = true;
  dossier.finalCheck.discrepanciesResolved = true;

  const r1 = finalizeReviewDossier(dossier, 'کارشناس');
  assert.equal(r1.ok, true);
  assert.equal(r1.alreadyFinalized, false);
  const r2 = finalizeReviewDossier(r1.dossier, 'کارشناس');
  assert.equal(r2.ok, true);
  assert.equal(r2.alreadyFinalized, true);

  const ledgerRows = computeProjectReviewLedgerRows('prj_test', [r1.dossier, r2.dossier]);
  assert.equal(ledgerRows.totalRows, 1);
  assert.equal(ledgerRows.totalConfirmedPaidAmount, 0);
});

console.log(`\nALL ${passed}/${passed} FINAL INTEGRATION CHECKS PASSED!`);
