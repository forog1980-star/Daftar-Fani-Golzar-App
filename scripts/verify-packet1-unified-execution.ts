/**
 * Isolated verification suite for Packet 1:
 * «یکپارچه‌سازی ثبت کارکرد، هزینه و دفتر کل»
 *
 * Uses `fake-indexeddb/auto` strictly in memory — ZERO writes to user IndexedDB,
 * Supabase, or any real project («هاتف شهر»).
 *
 * Run with: npx tsx scripts/verify-packet1-unified-execution.ts
 */
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import {
  applySupervisorStatementApproval,
  computeIntegratedProjectWorkflowSummary,
  computeProjectReviewLedgerRows,
  computeWorkOrderApprovedProgress,
  computeWorkOrderExecutionSummary,
  createEmptyCostControlLedger,
  exportAllCostControlLedgers,
  finalizeReviewDossier,
  importAllCostControlLedgers,
  isAutoSyncedExecutionDossier,
  loadProjectCostControlLedger,
  openReviewDossierAmendment,
  resetCostControlStorageHandle,
  revokeSupervisorStatementApproval,
  saveProjectCostControlLedger,
  syncExecutionReportsToReviewDossier,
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

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

const NOW = '2026-12-26T12:00:00.000Z';

function makeDemoSetup(): {
  project: Project;
  budget: ProjectBudget;
  ledger: ProjectCostControlLedger;
  workOrder: CostControlWorkOrder;
} {
  const project: Project = {
    id: 'demo_kt_01_proj',
    code: 'DEMO-KT-01',
    title: 'پروژه آزمایشی کتیبه (ایزوله بسته ۱)',
    type: 'عمرانی',
    status: 'در حال اجرا',
    client: 'دفتر فنی آزمایشی',
    location: 'محیط آزمون ایزوله',
    contractor: 'پیمانکار آزمایشی',
    supervisorName: 'مهندس ناظر آزمایشی',
    stages: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
  const budget: ProjectBudget = {
    id: 'demo_kt_01_budget',
    projectId: project.id,
    fiscalYear: '1405',
    approvedCredit: 600_000_000_000,
    allocatedCredit: 600_000_000_000,
    notifiedCredit: 600_000_000_000,
    fundedCredit: 600_000_000_000,
    committedAmount: 30_000_000_000,
    updatedAt: NOW,
  };
  const topic: CostControlItem = {
    id: 'topic_kt_01',
    projectId: project.id,
    title: 'تأمین و نصب کتیبه شهدا',
    unit: 'عدد',
    initialQuantity: 200,
    unitCost: 150_000_000,
    trackingMode: 'hybrid',
    status: 'در حال انجام',
    createdAt: NOW,
    updatedAt: NOW,
  };
  const workOrder: CostControlWorkOrder = {
    id: 'wo_kt_01',
    projectId: project.id,
    itemId: topic.id,
    linkedItemIds: [topic.id],
    internalNumber: 'WO-DEMO-01',
    letterNumber: '۱۴۰۵/آزمایشی/۱',
    orderDate: '2026-12-01',
    title: 'ساخت و نصب کتیبه ۲۰۰ عددی',
    occasion: 'ساخت و نصب کتیبه ۲۰۰ عددی',
    freeField1: '',
    freeField2: '',
    unit: 'عدد',
    quantity: 200,
    unitCost: 150_000_000,
    executorName: 'پیمانکار آزمایشی',
    responsibleName: 'کارشناس دفتر فنی',
    status: 'در حال اجرا',
    createdAt: NOW,
    updatedAt: NOW,
  };
  const ledger: ProjectCostControlLedger = {
    ...createEmptyCostControlLedger(project.id),
    items: [topic],
    workOrders: [workOrder],
    executionReports: [],
    reviewDossiers: [],
    supervisorApprovals: [],
  };
  return { project, budget, ledger, workOrder };
}

function makeStageReport(
  workOrder: CostControlWorkOrder,
  id: string,
  reportNumber: string,
  quantity: number,
  unitCost: number,
  opts?: Partial<WorkOrderExecutionReport>
): WorkOrderExecutionReport {
  return {
    id,
    projectId: workOrder.projectId,
    workOrderId: workOrder.id,
    reportNumber,
    reportDate: '2026-12-10',
    periodLabel: `دوره ${reportNumber}`,
    quantity,
    unit: workOrder.unit || 'عدد',
    unitCost,
    computedAmount: quantity * unitCost,
    description: `اجرای مرحله ${reportNumber}`,
    recorderName: 'مهندس ثبت‌کننده',
    recordedBy: 'مهندس ثبت‌کننده',
    recordedAt: NOW,
    technicalApprovedBy: 'دفتر فنی',
    technicalApprovedAt: NOW,
    executorName: workOrder.executorName,
    status: 'تأیید فنی',
    workOrderInitialUnitCost: workOrder.unitCost,
    hasRealExecutionReport: true,
    linkedItemIds: workOrder.linkedItemIds,
    linkedStageIds: [],
    linkedAttachmentIds: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...opts,
  };
}

async function run() {
  // 1. Stage 1 save -> remaining 150, cumulative 7.5B, automatic General Ledger sync without 7-stage form
  await test('1-3. Stage 1 (50) and Stage 2 (+50) auto-update remaining qty, project cost, and General Ledger with zero duplicate re-entry', () => {
    const { project, budget, ledger, workOrder } = makeDemoSetup();
    const statements: ProgressStatement[] = [];
    const payments: PaymentRecord[] = [];

    // Stage 1: 50 @ 150M + inline expense doc 120M + attachment
    const stage1Check = validateExecutionStageEntry({
      workOrder,
      existingReports: [],
      quantity: 50,
      unitCost: 150_000_000,
      status: 'تأیید فنی',
    });
    assert.equal(stage1Check.valid, true);
    assert.equal(stage1Check.remainingAfter, 150);

    const rep1 = makeStageReport(workOrder, 'rep_1', 'ER-DEMO-1', 50, 150_000_000, {
      linkedAttachmentIds: ['att_1'],
      expenseDocs: [
        {
          id: 'exp_1',
          kind: 'فاکتور',
          title: 'فاکتور حمل کتیبه مرحله ۱',
          documentNumber: 'INV-101',
          documentDate: '2026-12-10',
          amount: 120_000_000,
          isFieldExecutionReport: false,
          addedAt: NOW,
        },
      ],
    });

    const ledgerAfterS1 = syncExecutionReportsToReviewDossier({
      ledger: { ...ledger, executionReports: [rep1] },
      workOrder,
      nowIso: NOW,
    });

    const woProg1 = computeWorkOrderApprovedProgress(workOrder, ledgerAfterS1.executionReports);
    assert.equal(woProg1.approvedQuantity, 50);
    assert.equal(woProg1.remainingQuantity, 150);
    assert.equal(woProg1.percentCapped, 25);

    const wf1 = computeIntegratedProjectWorkflowSummary({
      project,
      budget,
      ledger: ledgerAfterS1,
      projectStatements: statements,
      projectPayments: payments,
    });
    assert.equal(wf1.totalCumulativeApprovedCostRial, 7_500_000_000);
    assert.equal(wf1.remainingProjectBudgetRial, 592_500_000_000);
    assert.equal(wf1.remainingBudgetAfterExpensesRial, 600_000_000_000 - 120_000_000);
    assert.equal(wf1.remainingBudgetAfterApprovedWorkRial, 592_500_000_000);
    // Expense doc NOT double counted between stage.expenseDocs and auto dossier documents!
    assert.equal(wf1.totalExpenseDocsAmountRial, 120_000_000);

    // Check General Ledger automatically shows Stage 1 without manual 7-stage creation
    const gl1 = computeProjectReviewLedgerRows(
      project.id,
      ledgerAfterS1.reviewDossiers ?? [],
      { preset: 'all' },
      { items: ledgerAfterS1.items, workOrders: ledgerAfterS1.workOrders }
    );
    assert.equal(gl1.totalRows, 1);
    assert.equal(gl1.rows[0].acceptedQuantity, 50);
    assert.equal(gl1.rows[0].acceptedWorkAmount, 7_500_000_000);
    assert.equal(gl1.rows[0].expenseDocsAmount, 120_000_000);
    assert.equal(gl1.rows[0].submittedStatementAmount, 0);
    assert.equal(gl1.rows[0].approvedStatementAmount, 0);
    assert.equal(gl1.rows[0].confirmedPaidAmount, 0);
    assert.equal(gl1.rows[0].topicTitle, 'تأمین و نصب کتیبه شهدا');
    assert.equal(isAutoSyncedExecutionDossier({ id: gl1.rows[0].dossierId }), true);

    // Stage 2: +50 @ 150M
    const stage2Check = validateExecutionStageEntry({
      workOrder,
      existingReports: ledgerAfterS1.executionReports ?? [],
      quantity: 50,
      unitCost: 150_000_000,
      status: 'تأیید فنی',
    });
    assert.equal(stage2Check.valid, true);
    assert.equal(stage2Check.remainingAfter, 100);

    const rep2 = makeStageReport(workOrder, 'rep_2', 'ER-DEMO-2', 50, 150_000_000, {
      reportDate: '2026-12-15',
    });

    const ledgerAfterS2 = syncExecutionReportsToReviewDossier({
      ledger: {
        ...ledgerAfterS1,
        executionReports: [...(ledgerAfterS1.executionReports ?? []), rep2],
      },
      workOrder,
      nowIso: NOW,
    });

    const woProg2 = computeWorkOrderApprovedProgress(workOrder, ledgerAfterS2.executionReports);
    assert.equal(woProg2.approvedQuantity, 100);
    assert.equal(woProg2.remainingQuantity, 100);
    assert.equal(woProg2.percentCapped, 50);

    const wf2 = computeIntegratedProjectWorkflowSummary({
      project,
      budget,
      ledger: ledgerAfterS2,
    });
    assert.equal(wf2.totalCumulativeApprovedCostRial, 15_000_000_000);
    assert.equal(wf2.remainingProjectBudgetRial, 585_000_000_000);
    assert.equal(wf2.remainingBudgetAfterExpensesRial, 600_000_000_000 - 120_000_000);
    assert.equal(wf2.remainingBudgetAfterApprovedWorkRial, 585_000_000_000);
    assert.equal(wf2.totalExpenseDocsAmountRial, 120_000_000);

    const gl2 = computeProjectReviewLedgerRows(
      project.id,
      ledgerAfterS2.reviewDossiers ?? [],
      { preset: 'all' },
      { items: ledgerAfterS2.items, workOrders: ledgerAfterS2.workOrders }
    );
    // Strictly 1 consolidated auto-synced row for this WO — zero duplicates!
    assert.equal(gl2.totalRows, 1);
    assert.equal(gl2.totalAcceptedWorkAmount, 15_000_000_000);
    assert.equal(gl2.rows[0].acceptedQuantity, 100);
    assert.equal(gl2.rows[0].expenseDocsAmount, 120_000_000);
    // Auto-synced attachments preserved as typed ReviewDossierDocument entries
    assert.ok(
      (ledgerAfterS2.reviewDossiers?.[0].documents ?? []).some(
        (doc) => doc.kind === 'پیوست' && doc.sourceRefType === 'app-attachment' && doc.sourceRefId === 'att_1'
      )
    );
    // Statements and payments never created
    assert.equal(statements.length, 0);
    assert.equal(payments.length, 0);
  });

  // 4. IndexedDB persistence, reload & idempotency + SupervisorApproval roundtrip
  await test('4. IndexedDB save + reload idempotency + supervisorApprovals persistence', async () => {
    resetCostControlStorageHandle();
    const { project, budget, ledger, workOrder } = makeDemoSetup();
    const rep1 = makeStageReport(workOrder, 'rep_1', 'ER-1', 50, 150_000_000);
    const rep2 = makeStageReport(workOrder, 'rep_2', 'ER-2', 50, 150_000_000);
    let current = syncExecutionReportsToReviewDossier({
      ledger: { ...ledger, executionReports: [rep1, rep2] },
      workOrder,
      nowIso: NOW,
    });

    // Apply Supervisor Final Approval cleanly (must persist across IndexedDB reload!)
    const wf = computeIntegratedProjectWorkflowSummary({ project, budget, ledger: current });
    const supRes = applySupervisorStatementApproval({
      ledger: current,
      summary: wf,
      approverName: 'مهندس ناظر کل',
      note: 'تأیید فنی مرحله اول و دوم',
      nowIso: NOW,
    });
    assert.equal(supRes.ok, true);
    current = supRes.nextLedger;

    await saveProjectCostControlLedger(current);
    resetCostControlStorageHandle();

    // Reload from IndexedDB
    const reloaded = await loadProjectCostControlLedger(project.id);
    assert.equal((reloaded.executionReports ?? []).length, 2);
    assert.equal((reloaded.reviewDossiers ?? []).length, 1);
    assert.equal((reloaded.supervisorApprovals ?? []).length, 1);

    // Re-sync repeatedly (idempotency test)
    const resynced1 = syncExecutionReportsToReviewDossier({ ledger: reloaded, workOrder, nowIso: NOW });
    const resynced2 = syncExecutionReportsToReviewDossier({ ledger: resynced1, workOrder, nowIso: NOW });
    assert.equal((resynced2.reviewDossiers ?? []).length, 1);

    const glReloaded = computeProjectReviewLedgerRows(
      project.id,
      resynced2.reviewDossiers ?? [],
      { preset: 'all' },
      { items: resynced2.items, workOrders: resynced2.workOrders }
    );
    assert.equal(glReloaded.totalRows, 1);
    assert.equal(glReloaded.totalAcceptedWorkAmount, 15_000_000_000);

    // Export / Import round-trip check
    const exported = await exportAllCostControlLedgers();
    assert.equal(exported.some((l) => l.projectId === project.id), true);
    await importAllCostControlLedgers(exported, 'merge');
    const afterImport = await loadProjectCostControlLedger(project.id);
    assert.equal((afterImport.supervisorApprovals ?? []).length, 1);

    // Revoke supervisor approval still preserves audit trail
    const revRes = revokeSupervisorStatementApproval({
      ledger: afterImport,
      projectId: project.id,
      actorName: 'ناظر مقیم',
      reason: 'بازبینی مجدد',
      nowIso: '2026-12-27T10:00:00.000Z',
    });
    assert.equal(revRes.ok, true);
    const wfAfterRev = computeIntegratedProjectWorkflowSummary({
      project,
      budget,
      ledger: revRes.nextLedger,
    });
    assert.equal(wfAfterRev.supervisorApprovalStatus, 'در انتظار تأیید نهایی ناظر');
  });

  // 5-6. Edit stage, status change to returned/rejected, overrun prevention, and delete cleanup
  await test('5-8. Stage edit, overrun block, rate variance rule, and delete cleanly recalculate ledger', () => {
    const { project, budget, ledger, workOrder } = makeDemoSetup();
    const rep1 = makeStageReport(workOrder, 'rep_1', 'ER-1', 50, 150_000_000);
    const rep2 = makeStageReport(workOrder, 'rep_2', 'ER-2', 50, 150_000_000);

    // Edit Stage 2: 50 -> 40
    const rep2Edited = { ...rep2, quantity: 40, computedAmount: 40 * 150_000_000 };
    const afterEdit = syncExecutionReportsToReviewDossier({
      ledger: { ...ledger, executionReports: [rep1, rep2Edited] },
      workOrder,
    });
    const execSumEdit = computeWorkOrderExecutionSummary(workOrder, afterEdit.executionReports);
    assert.equal(execSumEdit.approvedQuantity, 90);
    assert.equal(execSumEdit.remainingQuantityVsApproved, 110);
    const glEdit = computeProjectReviewLedgerRows(project.id, afterEdit.reviewDossiers ?? []);
    assert.equal(glEdit.totalRows, 1);
    assert.equal(glEdit.totalAcceptedWorkAmount, 13_500_000_000);

    // Overrun block: remaining is 110, trying 120 fails
    const overrun = validateExecutionStageEntry({
      workOrder,
      existingReports: afterEdit.executionReports ?? [],
      quantity: 120,
      unitCost: 150_000_000,
      status: 'تأیید فنی',
    });
    assert.equal(overrun.valid, false);
    assert.ok(overrun.error?.includes('بیشتر'));

    // Rate variance: changing unitRate to 160M blocked without reason, allowed with reason, parent WO unchanged
    const noReason = validateExecutionStageEntry({
      workOrder,
      existingReports: afterEdit.executionReports ?? [],
      quantity: 10,
      unitCost: 160_000_000,
      rateVarianceReason: '',
      status: 'تأیید فنی',
    });
    assert.equal(noReason.valid, false);

    const withReason = validateExecutionStageEntry({
      workOrder,
      existingReports: afterEdit.executionReports ?? [],
      quantity: 10,
      unitCost: 160_000_000,
      rateVarianceReason: 'تعدیل مصالح مرحله سوم',
      status: 'تأیید فنی',
    });
    assert.equal(withReason.valid, true);
    assert.equal(workOrder.unitCost, 150_000_000);

    const rep3 = makeStageReport(workOrder, 'rep_3', 'ER-3', 10, 160_000_000, {
      rateVarianceReason: 'تعدیل مصالح مرحله سوم',
    });
    const afterS3 = syncExecutionReportsToReviewDossier({
      ledger: {
        ...afterEdit,
        executionReports: [...(afterEdit.executionReports ?? []), rep3],
      },
      workOrder,
    });
    const glS3 = computeProjectReviewLedgerRows(project.id, afterS3.reviewDossiers ?? []);
    assert.equal(glS3.totalRows, 1);
    assert.equal(glS3.rows[0].acceptedQuantity, 100);
    assert.equal(glS3.rows[0].acceptedWorkAmount, 15_100_000_000); // 13.5B + 1.6B

    // Delete all approved execution reports -> auto-dossier removed cleanly from General Ledger
    const afterDeleteAll = syncExecutionReportsToReviewDossier({
      ledger: { ...afterS3, executionReports: [] },
      workOrder,
    });
    assert.equal((afterDeleteAll.reviewDossiers ?? []).length, 0);
    const glEmpty = computeProjectReviewLedgerRows(project.id, afterDeleteAll.reviewDossiers ?? []);
    assert.equal(glEmpty.totalRows, 0);
    const wfEmpty = computeIntegratedProjectWorkflowSummary({
      project,
      budget,
      ledger: afterDeleteAll,
    });
    assert.equal(wfEmpty.totalCumulativeApprovedCostRial, 0);
  });

  // 12. Legacy RD-TF-2026-21-001 & _r1 & «هاتف شهر» (TF-2026-21) non-interference
  await test('9-12. Preserves legacy finalized dossier RD-TF-2026-21-001 & _r1 with zero double-counting', () => {
    const projectId = 'proj_hatef_shahr_test';
    const wo: CostControlWorkOrder = {
      id: 'wo_hatef_1',
      projectId,
      itemId: 'item_hatef_1',
      linkedItemIds: ['item_hatef_1'],
      internalNumber: '1',
      letterNumber: 'TF-2026-21',
      orderDate: '2026-06-01',
      title: 'خدمات اجرایی هاتف شهر',
      occasion: 'خدمات اجرایی هاتف شهر',
      freeField1: '',
      freeField2: '',
      unit: 'متر مربع',
      quantity: 100,
      unitCost: 5_000_000,
      executorName: 'هاتف شهر',
      status: 'در حال اجرا',
      createdAt: NOW,
      updatedAt: NOW,
    };
    const linkedRep = makeStageReport(wo, 'rep_hatef_1', 'ER-TF-01', 40, 5_000_000);
    const legacyDossier: WorkOrderReviewDossier = {
      id: 'rdos_legacy_hatef_1',
      caseNumber: 'RD-TF-2026-21-001',
      projectId,
      projectTitle: 'پروژه هاتف شهر (آزمایشی)',
      workOrderId: wo.id,
      workOrderNumber: 'TF-2026-21',
      itemId: 'item_hatef_1',
      linkedItemIds: ['item_hatef_1'],
      linkedStageIds: [],
      topicTitle: 'عملیات عمرانی',
      contractorName: 'هاتف شهر',
      responsibleName: 'کارشناس دفتر فنی',
      createdDate: '2026-06-15',
      periodLabel: 'نوبت اول',
      description: 'پرونده نهایی‌شده قبلی',
      currentStage: 7,
      status: 'نهایی‌شده',
      revision: 1,
      documents: [
        {
          id: 'doc_hatef_exec_1',
          kind: 'گزارش انجام کار',
          title: 'ER-TF-01',
          documentDate: '2026-06-10',
          quantity: 40,
          unitPrice: 5_000_000,
          amount: 200_000_000,
          sourceRefType: 'execution-report',
          sourceRefId: linkedRep.id,
          addedAt: NOW,
        },
      ],
      linkedDocumentIds: [],
      linkedStatementIds: [],
      linkedExecutionReportIds: [linkedRep.id],
      technical: {
        unit: 'متر مربع',
        reportedQuantity: 40,
        reviewedQuantity: 40,
        acceptedQuantity: 40,
        rejectedQuantity: 0,
        unitRate: 5_000_000,
        computedReportedAmount: 200_000_000,
        computedReviewedAmount: 200_000_000,
        computedAcceptedAmount: 200_000_000,
        computedRejectedAmount: 0,
        technicalOpinion: 'مورد تأیید است.',
      },
      financial: {
        expenseDocsAmount: 0,
        reportedWorkAmount: 200_000_000,
        reviewedWorkAmount: 200_000_000,
        acceptedWorkAmount: 200_000_000,
        submittedStatementAmount: 0,
        approvedStatementAmount: 0,
        confirmedPaidAmount: 0,
        paymentOrderStatus: 'صادرنشده',
        technicalOfficeApproval: 'تأیید‌شده',
        supervisorApproval: 'در انتظار',
        financeApproval: 'در انتظار',
      },
      finalCheck: {
        documentsComplete: true,
        quantitiesAndAmountsReconciled: true,
        discrepanciesResolved: true,
        discrepancyNotes: '',
        financialReferralStatus: 'آماده ارجاع',
        finalTechnicalNote: 'تطبیق کامل',
      },
      ledgerTransfer: {
        transferId: 'ledger_tx_rdos_legacy_hatef_1_r1',
        revision: 1,
        transferredAt: NOW,
        reviewedQuantity: 40,
        acceptedQuantity: 40,
        rejectedQuantity: 0,
        unit: 'متر مربع',
        expenseDocsAmount: 0,
        reportedWorkAmount: 200_000_000,
        reviewedWorkAmount: 200_000_000,
        acceptedWorkAmount: 200_000_000,
        submittedStatementAmount: 0,
        approvedStatementAmount: 0,
        confirmedPaidAmount: 0,
      },
      history: [],
      createdAt: NOW,
      updatedAt: NOW,
    };

    // Open controlled amendment & re-finalize -> _r2 active with _r1 in previousTransfers
    const amend = openReviewDossierAmendment(legacyDossier, 'اصلاح شماره صورتجلسه', 'ناظر');
    assert.equal(amend.ok, true);
    const fin = finalizeReviewDossier(amend.dossier, 'ناظر');
    assert.equal(fin.ok, true);
    assert.equal((fin.dossier.previousTransfers ?? []).length, 1);

    const legacyLedger: ProjectCostControlLedger = {
      ...createEmptyCostControlLedger(projectId),
      workOrders: [wo],
      executionReports: [linkedRep],
      reviewDossiers: [fin.dossier],
    };

    // Running auto-sync MUST preserve legacy dossier and NOT create a duplicate auto dossier for `linkedRep`!
    const afterSync = syncExecutionReportsToReviewDossier({
      ledger: legacyLedger,
      workOrder: wo,
    });
    assert.equal((afterSync.reviewDossiers ?? []).length, 1);
    assert.equal(afterSync.reviewDossiers?.[0].caseNumber, 'RD-TF-2026-21-001');
    assert.equal((afterSync.reviewDossiers?.[0].previousTransfers ?? []).length, 1);

    const glLegacy = computeProjectReviewLedgerRows(projectId, afterSync.reviewDossiers ?? []);
    assert.equal(glLegacy.totalRows, 1);
    assert.equal(glLegacy.totalAcceptedWorkAmount, 200_000_000);

    // Adding a NEW unlinked stage (rep_hatef_2: +20) auto-syncs ONLY the unlinked +20 stage!
    const newRep2 = makeStageReport(wo, 'rep_hatef_2', 'ER-TF-02', 20, 5_000_000);
    const afterNewRep = syncExecutionReportsToReviewDossier({
      ledger: {
        ...afterSync,
        executionReports: [linkedRep, newRep2],
      },
      workOrder: wo,
    });
    assert.equal((afterNewRep.reviewDossiers ?? []).length, 2);
    const glCombined = computeProjectReviewLedgerRows(projectId, afterNewRep.reviewDossiers ?? []);
    assert.equal(glCombined.totalRows, 2);
    assert.equal(glCombined.totalAcceptedWorkAmount, 300_000_000); // 200M legacy + 100M new (zero double-counting!)
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
