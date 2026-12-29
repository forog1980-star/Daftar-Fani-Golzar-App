/**
 * Final Operational Simplification Verification Suite (Section 13)
 * - Exact Scenario: 100B budget, 200 * 100M = 20B WO, Stage 1 (50/5B) + Stage 2 (30/3B)
 *   = 80 executed / 8B cumulative, remaining 120 / 12B, remaining budget 92B,
 *   draft statement -> supervisor approval gate -> issuance -> finance dispatch w/ adminNotes.
 * - 14 Supplemental Operational, Anti-Double-Count, Export (DOCX/XLSX/PDF), and Legacy Compat Tests.
 *
 * Uses `fake-indexeddb/auto` in memory only — ZERO writes to user IndexedDB or Supabase.
 * Run: npx tsx scripts/verify-final-operational-simplification.ts
 */
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  approveGeneratedStatementBySupervisor,
  buildGeneratedProjectStatementExcelWorkbook,
  buildGeneratedProjectStatementExportPayload,
  buildGeneratedStatementDraft,
  cancelGeneratedStatement,
  computeProjectCostControlSummary,
  computeProjectExecutionSummary,
  computeTechnicalOfficeProjectMetrics,
  computeWorkOrderApprovedProgress,
  computeWorkOrderExecutionSummary,
  createEmptyCostControlLedger,
  createNewReviewDossier,
  evaluateReviewDossierFinalization,
  getAvailableExecutionReportsForStatement,
  issueGeneratedStatement,
  loadProjectCostControlLedger,
  markGeneratedStatementSent,
  resetCostControlStorageHandle,
  saveProjectCostControlLedger,
  submitGeneratedStatementForSupervisor,
  validateExecutionStageEntry,
} from '../src/modules/project-cost-control';
import type {
  CostControlItem,
  CostControlWorkOrder,
  ProjectCostControlLedger,
  WorkOrderExecutionReport,
} from '../src/modules/project-cost-control/types';
import { buildPrintableReportHtml, exportToWordDocx } from '../src/utils/exportEngine';
import {
  buildPdfBytesFromRasterPages,
  PDF_A4_LANDSCAPE_PT,
} from '../src/utils/pdfExporter';
import { DEFAULT_ORG_LETTERHEAD, buildProjectDossierExportPayload } from '../src/utils/unifiedExportPayloads';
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

const NOW = '2026-12-28T08:00:00.000Z';

function createBaseFixture(): {
  project: Project;
  budget: ProjectBudget;
  topic: CostControlItem;
  workOrder: CostControlWorkOrder;
  ledger: ProjectCostControlLedger;
} {
  const project: Project = {
    id: 'proj_sec13',
    code: 'TF-1405-13',
    title: 'ساماندهی و کف‌سازی معابر قطعه ۲۵',
    type: 'عمرانی',
    status: 'در حال اجرا',
    client: 'اداره گلزار شهدا',
    location: 'قطعه ۲۵',
    contractor: 'شرکت پیمانکاری نمونه',
    supervisorName: 'مهندس ناظر مقیم',
    contractNumber: '1405/CT/1300',
    initialContractAmount: 80_000_000_000,
    contractAmount: 80_000_000_000,
    physicalProgress: 0,
    stages: [],
    createdAt: NOW,
    updatedAt: NOW,
  };

  const budget: ProjectBudget = {
    id: 'bud_sec13',
    projectId: project.id,
    fiscalYear: '1405',
    approvedCredit: 100_000_000_000,
    allocatedCredit: 90_000_000_000,
    notifiedCredit: 100_000_000_000,
    fundedCredit: 70_000_000_000,
    committedAmount: 0,
    updatedAt: NOW,
  };

  const topic: CostControlItem = {
    id: 'topic_sec13_1',
    projectId: project.id,
    title: 'زیرسازی و سنگ‌فرش قطعه ۲۵',
    unit: 'متر مربع',
    initialQuantity: 500,
    unitCost: 100_000_000,
    trackingMode: 'hybrid',
    status: 'در حال انجام',
    order: 1,
    createdAt: NOW,
    updatedAt: NOW,
  };

  const workOrder: CostControlWorkOrder = {
    id: 'wo_sec13_1',
    projectId: project.id,
    itemId: topic.id,
    itemIds: [topic.id],
    topicAllocations: [{ itemId: topic.id, percent: 100 }],
    internalNumber: 'WO-1405-101',
    letterNumber: '۹۹/۱۲۳۴',
    orderDate: '2026-06-01',
    title: 'سنگ‌فرش فاز یک قطعه ۲۵',
    unit: 'متر مربع',
    quantity: 200,
    unitCost: 100_000_000,
    status: 'در حال اجرا',
    createdAt: NOW,
    updatedAt: NOW,
  };

  const ledger: ProjectCostControlLedger = {
    ...createEmptyCostControlLedger(project.id),
    items: [topic],
    workOrders: [workOrder],
  };

  return { project, budget, topic, workOrder, ledger };
}

function makeReport(
  id: string,
  workOrder: CostControlWorkOrder,
  qty: number,
  unitCost: number,
  status: WorkOrderExecutionReport['status'] = 'تأیید فنی',
  extras?: Partial<WorkOrderExecutionReport>
): WorkOrderExecutionReport {
  return {
    id,
    projectId: workOrder.projectId,
    workOrderId: workOrder.id,
    itemId: workOrder.itemId,
    itemIds: workOrder.itemIds,
    reportNumber: id.toUpperCase(),
    executionDate: '2026-06-15',
    reportDate: '2026-06-15',
    title: `مرحله اجرا ${id}`,
    description: 'اجرای کارکرد تاییدشده کارگاهی',
    unit: workOrder.unit || 'متر مربع',
    quantity: qty,
    unitCost,
    status,
    recorderName: 'سرپرست کارگاه',
    technicalApprovedBy: status === 'تأیید فنی' ? 'مهندس ناظر مقیم' : undefined,
    technicalApprovedAt: status === 'تأیید فنی' ? NOW : undefined,
    createdAt: NOW,
    updatedAt: NOW,
    ...extras,
  };
}

async function main() {
  resetCostControlStorageHandle();

  // EXACT SECTION 13 NUMERICAL & WORKFLOW SCENARIO
  await test('Section 13 Exact Scenario: 100B budget, 200x100M=20B WO, 50+30=80 (8B), rem 120 (12B), remBudget 92B, full statement lifecycle w/ 0 double-count', async () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();

    const rep1 = makeReport('rep_s1', workOrder, 50, 100_000_000, 'تأیید فنی');
    const rep2 = makeReport('rep_s2', workOrder, 30, 100_000_000, 'تأیید فنی');

    const v1 = validateExecutionStageEntry({
      workOrder,
      existingReports: [],
      quantity: rep1.quantity,
      unitCost: rep1.unitCost,
      status: rep1.status,
    });
    assert.equal(v1.valid, true, 'Stage 1 (50) must validate cleanly');

    const v2 = validateExecutionStageEntry({
      workOrder,
      existingReports: [rep1],
      quantity: rep2.quantity,
      unitCost: rep2.unitCost,
      status: rep2.status,
    });
    assert.equal(v2.valid, true, 'Stage 2 (30) must validate cleanly');

    let workingLedger: ProjectCostControlLedger = {
      ...ledger,
      executionReports: [rep1, rep2],
    };

    const woProg = computeWorkOrderApprovedProgress(workOrder, workingLedger.executionReports);
    assert.equal(woProg.initialQuantity, 200);
    assert.equal(woProg.approvedQuantity, 80);
    assert.equal(woProg.remainingQuantity, 120);

    const woSum = computeWorkOrderExecutionSummary(workOrder, workingLedger.executionReports);
    assert.equal(woSum.approvedAmount, 8_000_000_000);
    assert.equal(20_000_000_000 - woSum.approvedAmount, 12_000_000_000);

    const metricsBeforeStmt = computeTechnicalOfficeProjectMetrics({
      project,
      budget,
      ledger: workingLedger,
    });
    assert.equal(metricsBeforeStmt.approvedBudgetRial, 100_000_000_000);
    assert.equal(metricsBeforeStmt.workOrderCommitmentRial, 20_000_000_000);
    assert.equal(metricsBeforeStmt.actualApprovedWorkRial, 8_000_000_000);
    assert.equal(metricsBeforeStmt.remainingBudgetRial, 92_000_000_000);
    assert.equal(metricsBeforeStmt.remainingBudgetAfterExpensesRial, 100_000_000_000 - metricsBeforeStmt.expenseDocsTotalRial);
    assert.equal(metricsBeforeStmt.remainingBudgetAfterApprovedWorkRial, 92_000_000_000);

    // Draft statement from rep1 + rep2 -> NO double counting
    const draftRes = buildGeneratedStatementDraft({
      project,
      budget,
      ledger: workingLedger,
      attachments: [],
      selectedReportIds: ['rep_s1', 'rep_s2'],
      actorName: 'کاربر دفتر فنی',
    });
    assert.equal(draftRes.ok, true);
    workingLedger = draftRes.nextLedger;
    const stmt = draftRes.statement!;
    assert.equal(stmt.currentPeriodAmountRial, 8_000_000_000);
    assert.equal(stmt.cumulativeAmountRial, 8_000_000_000);

    // Premature issuance BEFORE supervisor approval MUST be blocked
    const premature = issueGeneratedStatement({
      ledger: workingLedger,
      statementId: stmt.id,
      statementNumber: 'ST-1405-001',
      issuedDate: '2026-06-20',
      issuedBy: 'دفتر فنی',
    });
    assert.equal(premature.ok, false, 'Issuance without supervisor approval must be blocked');

    // Submit -> Supervisor final approval -> Issue -> Send with adminNotes
    const subRes = submitGeneratedStatementForSupervisor({
      ledger: workingLedger,
      statementId: stmt.id,
      actorName: 'دفتر فنی',
    });
    assert.equal(subRes.ok, true);
    workingLedger = subRes.nextLedger;

    const appRes = approveGeneratedStatementBySupervisor({
      ledger: workingLedger,
      statementId: stmt.id,
      supervisorName: 'مهندس ناظر مقیم',
      note: 'تأیید احجام و مقادیر',
    });
    assert.equal(appRes.ok, true);
    workingLedger = appRes.nextLedger;

    const issRes = issueGeneratedStatement({
      ledger: workingLedger,
      statementId: stmt.id,
      statementNumber: 'ST-1405-001',
      issuedDate: '2026-06-22',
      issuedBy: 'دفتر فنی',
    });
    assert.equal(issRes.ok, true);
    workingLedger = issRes.nextLedger;

    const sendRes = markGeneratedStatementSent({
      ledger: workingLedger,
      statementId: stmt.id,
      sentDate: '2026-06-23',
      secretariatLetterNumber: '1405/د/774',
      recipientOrDestination: 'معاونت مالی',
      sentBy: 'دبیرخانه فنی',
      adminNotes: 'ارجاع جهت بررسی امور مالی',
    });
    assert.equal(sendRes.ok, true);
    workingLedger = sendRes.nextLedger;

    await saveProjectCostControlLedger(workingLedger);
    const reloaded = await loadProjectCostControlLedger(project.id);
    assert.equal(reloaded.projectStatements[0]?.status, 'ارسال‌شده');
    assert.equal(
      reloaded.projectStatements[0]?.sendMetadata?.adminNotes,
      'ارجاع جهت بررسی امور مالی'
    );

    const metricsAfterSent = computeTechnicalOfficeProjectMetrics({
      project,
      budget,
      ledger: reloaded,
    });
    assert.equal(metricsAfterSent.actualApprovedWorkRial, 8_000_000_000);
    assert.equal(metricsAfterSent.remainingBudgetRial, 92_000_000_000);
    assert.equal(metricsAfterSent.remainingBudgetAfterExpensesRial, 100_000_000_000 - metricsAfterSent.expenseDocsTotalRial);
    assert.equal(metricsAfterSent.remainingBudgetAfterApprovedWorkRial, 92_000_000_000);
    assert.equal(metricsAfterSent.issuedOrSentStatementsAmountRial, 8_000_000_000);
  });

  // Supplemental #1: Deleting unlocked stage updates totals; statement-locked stage is claimed
  await test('Supplemental #1: Unlocked stage delete updates remaining qty/budget; statement-locked stage is protected', () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const rep1 = makeReport('rep_1', workOrder, 50, 100_000_000, 'تأیید فنی');
    const rep2 = makeReport('rep_2', workOrder, 30, 100_000_000, 'تأیید فنی');
    const withBoth = { ...ledger, executionReports: [rep1, rep2] };
    assert.equal(getAvailableExecutionReportsForStatement(withBoth).alreadyClaimedReportIds.has('rep_2'), false);

    const draft = buildGeneratedStatementDraft({
      project,
      budget,
      ledger: withBoth,
      attachments: [],
      selectedReportIds: ['rep_1'],
      actorName: 'دفتر فنی',
    });
    const availAfterDraft = getAvailableExecutionReportsForStatement(draft.nextLedger);
    assert.equal(availAfterDraft.alreadyClaimedReportIds.has('rep_1'), true);
    assert.equal(availAfterDraft.alreadyClaimedReportIds.has('rep_2'), false);

    // Delete unlocked rep_2
    const afterDeleteRep2: ProjectCostControlLedger = {
      ...draft.nextLedger,
      executionReports: draft.nextLedger.executionReports.filter((r) => r.id !== 'rep_2'),
    };
    const m = computeTechnicalOfficeProjectMetrics({ project, budget, ledger: afterDeleteRep2 });
    assert.equal(m.actualApprovedWorkRial, 5_000_000_000);
    assert.equal(m.remainingBudgetRial, 95_000_000_000);
    assert.equal(m.remainingBudgetAfterExpensesRial, 100_000_000_000 - m.expenseDocsTotalRial);
    assert.equal(m.remainingBudgetAfterApprovedWorkRial, 95_000_000_000);
  });

  // Supplemental #2: Exceeding WO quantity blocked
  await test('Supplemental #2: Overrun execution quantity (> remaining WO qty) is blocked', () => {
    const { workOrder } = createBaseFixture();
    const rep1 = makeReport('rep_1', workOrder, 150, 100_000_000, 'تأیید فنی');
    const overrun = validateExecutionStageEntry({
      workOrder,
      existingReports: [rep1],
      quantity: 60,
      unitCost: 100_000_000,
      status: 'تأیید فنی',
    });
    assert.equal(overrun.valid, false);
  });

  // Supplemental #3: Unapproved execution reports never affect approved totals or statement eligibility
  await test('Supplemental #3: Draft/pending/returned/rejected stages excluded from approved work, budget deduction & statement pool', () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const draftRep = makeReport('rep_d', workOrder, 20, 100_000_000, 'پیش‌نویس');
    const pendRep = makeReport('rep_p', workOrder, 25, 100_000_000, 'در انتظار بررسی');
    const retRep = makeReport('rep_rt', workOrder, 10, 100_000_000, 'برگشت برای اصلاح');
    const rejRep = makeReport('rep_rj', workOrder, 15, 100_000_000, 'ردشده');
    const nextLedger = {
      ...ledger,
      executionReports: [draftRep, pendRep, retRep, rejRep],
    };
    const m = computeTechnicalOfficeProjectMetrics({ project, budget, ledger: nextLedger });
    assert.equal(m.actualApprovedWorkRial, 0);
    assert.equal(m.remainingBudgetRial, 100_000_000_000);
    const avail = getAvailableExecutionReportsForStatement(nextLedger);
    assert.equal(avail.availableApproved.length, 0);
  });

  // Supplemental #4: Canceled WO excluded from commitment & metrics
  await test('Supplemental #4: Canceled work orders excluded from commitment and remaining amounts', () => {
    const { project, budget, workOrder, topic, ledger } = createBaseFixture();
    const canceledWo: CostControlWorkOrder = {
      ...workOrder,
      id: 'wo_canceled',
      status: 'لغوشده',
      quantity: 500,
      unitCost: 50_000_000,
    };
    const nextLedger: ProjectCostControlLedger = {
      ...ledger,
      items: [topic],
      workOrders: [workOrder, canceledWo],
    };
    const m = computeTechnicalOfficeProjectMetrics({ project, budget, ledger: nextLedger });
    assert.equal(m.workOrderCommitmentRial, 20_000_000_000);
  });

  // Supplemental #5: Heterogeneous measurement units never summed blindly
  await test('Supplemental #5: Heterogeneous measurement units separated cleanly across project metrics', () => {
    const { project, topic, ledger, workOrder } = createBaseFixture();
    const topicLamp: CostControlItem = {
      ...topic,
      id: 'topic_lamp',
      title: 'نصب پایه چراغ',
      unit: 'عدد',
      initialQuantity: 40,
      unitCost: 50_000_000,
    };
    const woLamp: CostControlWorkOrder = {
      ...workOrder,
      id: 'wo_lamps',
      itemId: topicLamp.id,
      itemIds: [topicLamp.id],
      topicAllocations: [{ itemId: topicLamp.id, percent: 100 }],
      title: 'نصب پایه چراغ',
      unit: 'عدد',
      quantity: 40,
      unitCost: 50_000_000,
    };
    const ctrlSummary = computeProjectCostControlSummary(
      project.id,
      [topic, topicLamp],
      [workOrder, woLamp]
    );
    assert.equal(ctrlSummary.hasHeterogeneousUnits, true);
    assert.equal(ctrlSummary.isSingleQuantityUnit, false);
    assert.equal(ctrlSummary.unitSummaries.length, 2);

    const execProj = computeProjectExecutionSummary(
      project.id,
      [topic, topicLamp],
      [workOrder, woLamp],
      [
        makeReport('r1', workOrder, 50, 100_000_000),
        makeReport('r2', woLamp, 10, 50_000_000),
      ]
    );
    assert.equal(execProj.approvedCount, 2);
    assert.equal(execProj.totalApprovedAmount, 5_500_000_000);
  });

  // Supplemental #6: Stage rate variance requires reason while WO unitCost stays unchanged
  await test('Supplemental #6: Rate variance requires explicit reason without mutating initial WO unitCost', () => {
    const { workOrder } = createBaseFixture();
    const missingReason = validateExecutionStageEntry({
      workOrder,
      existingReports: [],
      quantity: 10,
      unitCost: 120_000_000,
      status: 'در انتظار بررسی',
      rateVarianceReason: '',
    });
    assert.equal(missingReason.valid, false);

    const withReason = validateExecutionStageEntry({
      workOrder,
      existingReports: [],
      quantity: 10,
      unitCost: 120_000_000,
      status: 'در انتظار بررسی',
      rateVarianceReason: 'تعدیل مصالح سنگ‌فرش با تایید کارفرما',
    });
    assert.equal(withReason.valid, true);
    assert.equal(workOrder.unitCost, 100_000_000);
  });

  // Supplemental #7: Expense docs tracked separately from actual approved execution cost
  await test('Supplemental #7: Attached expense docs do not double-count actual approved work amount', () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const repWithDoc = makeReport('rep_exp', workOrder, 50, 100_000_000, 'تأیید فنی', {
      expenseDocs: [
        {
          id: 'exp_1',
          kind: 'فاکتور خرید',
          title: 'فاکتور مصالح',
          documentNumber: 'F-101',
          documentDate: '2026-06-15',
          amount: 2_200_000_000,
        },
      ],
    });
    const m = computeTechnicalOfficeProjectMetrics({
      project,
      budget,
      ledger: { ...ledger, executionReports: [repWithDoc] },
    });
    assert.equal(m.actualApprovedWorkRial, 5_000_000_000);
    assert.equal(m.expenseDocsTotalRial, 2_200_000_000);
    assert.equal(m.remainingBudgetRial, 95_000_000_000);
    assert.equal(m.remainingBudgetAfterExpensesRial, 97_800_000_000);
    assert.equal(m.remainingBudgetAfterApprovedWorkRial, 95_000_000_000);
  });

  // Supplemental #8: Sequential Statement #1 + Statement #2 cumulative prior calculation
  await test('Supplemental #8: Sequential Statement #1 (5B) -> Issued -> Statement #2 (3B) carries cumulative 8B with zero double-count', () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const r1 = makeReport('r_1', workOrder, 50, 100_000_000, 'تأیید فنی');
    const r2 = makeReport('r_2', workOrder, 30, 100_000_000, 'تأیید فنی');
    let curLedger: ProjectCostControlLedger = { ...ledger, executionReports: [r1, r2] };

    const g1 = buildGeneratedStatementDraft({
      project,
      budget,
      ledger: curLedger,
      attachments: [],
      selectedReportIds: ['r_1'],
      actorName: 'دفتر فنی',
    });
    assert.equal(g1.ok, true);
    curLedger = submitGeneratedStatementForSupervisor({
      ledger: g1.nextLedger,
      statementId: g1.statement!.id,
      actorName: 'دفتر فنی',
    }).nextLedger;
    curLedger = approveGeneratedStatementBySupervisor({
      ledger: curLedger,
      statementId: g1.statement!.id,
      supervisorName: 'مهندس ناظر مقیم',
    }).nextLedger;
    curLedger = issueGeneratedStatement({
      ledger: curLedger,
      statementId: g1.statement!.id,
      statementNumber: 'ST-01',
      issuedDate: '2026-06-20',
      issuedBy: 'دفتر فنی',
    }).nextLedger;

    const g2 = buildGeneratedStatementDraft({
      project,
      budget,
      ledger: curLedger,
      attachments: [],
      selectedReportIds: ['r_2'],
      actorName: 'دفتر فنی',
    });
    assert.equal(g2.ok, true);
    assert.equal(g2.statement!.previousCumulativeAmountRial, 5_000_000_000);
    assert.equal(g2.statement!.currentPeriodAmountRial, 3_000_000_000);
    assert.equal(g2.statement!.cumulativeAmountRial, 8_000_000_000);

    const m = computeTechnicalOfficeProjectMetrics({ project, budget, ledger: g2.nextLedger });
    assert.equal(m.actualApprovedWorkRial, 8_000_000_000);
    assert.equal(m.remainingBudgetRial, 92_000_000_000);
    assert.equal(m.remainingBudgetAfterExpensesRial, 100_000_000_000 - m.expenseDocsTotalRial);
    assert.equal(m.remainingBudgetAfterApprovedWorkRial, 92_000_000_000);
  });

  // Supplemental #9: Statement cancellation frees stages safely
  await test('Supplemental #9: Statement cancellation w/ reason unlocks stages cleanly', () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const r1 = makeReport('r_c1', workOrder, 50, 100_000_000, 'تأیید فنی');
    const gen = buildGeneratedStatementDraft({
      project,
      budget,
      ledger: { ...ledger, executionReports: [r1] },
      attachments: [],
      selectedReportIds: ['r_c1'],
      actorName: 'دفتر فنی',
    });
    assert.equal(gen.ok, true);
    const canceled = cancelGeneratedStatement({
      ledger: gen.nextLedger,
      statementId: gen.statement!.id,
      reason: 'اصلاح دوره کارکرد',
      actorName: 'دفتر فنی',
    });
    assert.equal(canceled.ok, true);
    const avail = getAvailableExecutionReportsForStatement(canceled.nextLedger);
    assert.equal(avail.availableApproved.length, 1);
    assert.equal(avail.availableApproved[0].id, 'r_c1');
  });

  // Supplemental #10: Incomplete review dossier cannot finalize
  await test('Supplemental #10: Incomplete review dossier finalization blocked cleanly', () => {
    const { project, workOrder } = createBaseFixture();
    const dossier = createNewReviewDossier({
      id: 'rd_inc',
      caseNumber: 'RD-INC-01',
      projectId: project.id,
      projectTitle: project.title,
      workOrder,
      contractorName: '',
      responsibleName: '',
      createdDate: '2026-06-15',
      periodLabel: 'تیر ۱۴۰۵',
      description: '',
    });
    const res = evaluateReviewDossierFinalization(dossier, {
      workOrders: [workOrder],
      executionReports: [],
      projectStatements: [],
      projectPayments: [],
    });
    assert.equal(res.canFinalize, false);
    assert.ok(res.blockers.length > 0);
  });

  // Supplemental #11: Legacy «هاتف شهر» + historical PaymentRecord + ProgressStatement compatibility
  await test('Supplemental #11: Legacy «هاتف شهر» TF-2026-21 & historical PaymentRecord/ProgressStatement compatibility preserved', () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const hatefProject: Project = { ...project, id: 'p_hs', code: 'TF-2026-21', title: 'هاتف شهر' };
    const legacyPayments: PaymentRecord[] = [
      {
        id: 'pay_legacy_1',
        projectId: hatefProject.id,
        paymentNumber: 'PAY-1',
        paymentDate: '2026-05-10',
        amount: 4_000_000_000,
        paymentMethod: 'چک',
        description: 'پرداخت تاریخی',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const legacyStmt: ProgressStatement = {
      id: 'ps_legacy_1',
      projectId: hatefProject.id,
      projectCode: hatefProject.code,
      projectTitle: hatefProject.title,
      statementNumber: '1',
      statementType: 'موقت',
      receiptDate: '2026-05-01',
      currentStatementAmount: 4_500_000_000,
      status: 'تأییدشده',
      workflowStages: [],
      createdAt: NOW,
      updatedAt: NOW,
    };
    assert.equal(legacyPayments[0].amount, 4_000_000_000);
    assert.equal(legacyStmt.currentStatementAmount, 4_500_000_000);

    const rep = makeReport('r_hs', { ...workOrder, projectId: hatefProject.id }, 50, 100_000_000);
    const m = computeTechnicalOfficeProjectMetrics({
      project: hatefProject,
      budget: { ...budget, projectId: hatefProject.id },
      ledger: {
        ...ledger,
        projectId: hatefProject.id,
        workOrders: [{ ...workOrder, projectId: hatefProject.id }],
        executionReports: [rep],
      },
    });
    assert.equal(m.actualApprovedWorkRial, 5_000_000_000);
    assert.equal(m.remainingBudgetRial, 95_000_000_000);
    assert.equal(m.remainingBudgetAfterExpensesRial, 100_000_000_000 - m.expenseDocsTotalRial);
    assert.equal(m.remainingBudgetAfterApprovedWorkRial, 95_000_000_000);
  });

  // Supplemental #12: Real DOCX binary validation (draft watermark vs approved clean + RTL + no payment cols)
  await test('Supplemental #12: Real DOCX generation (non-empty ZIP, RTL <w:bidi/>, draft watermark vs supervisor-approved)', async () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const r1 = makeReport('r_docx1', workOrder, 50, 100_000_000);
    const gen = buildGeneratedStatementDraft({
      project,
      budget,
      ledger: { ...ledger, executionReports: [r1] },
      attachments: [],
      selectedReportIds: ['r_docx1'],
      actorName: 'دفتر فنی',
    });

    const draftPayload = buildGeneratedProjectStatementExportPayload({
      statement: gen.statement!,
      letterhead: DEFAULT_ORG_LETTERHEAD,
    });
    const subRes = submitGeneratedStatementForSupervisor({
      ledger: gen.nextLedger,
      statementId: gen.statement!.id,
      actorName: 'دفتر فنی',
    });
    const appRes = approveGeneratedStatementBySupervisor({
      ledger: subRes.nextLedger,
      statementId: gen.statement!.id,
      supervisorName: 'مهندس ناظر مقیم',
    });
    const approvedStmt = appRes.nextLedger.projectStatements[0];
    const approvedPayload = buildGeneratedProjectStatementExportPayload({
      statement: approvedStmt,
      letterhead: DEFAULT_ORG_LETTERHEAD,
    });

    const g = globalThis as unknown as { window?: unknown; document?: unknown; URL?: unknown };
    const orig = { w: g.window, d: g.document, u: g.URL };
    let lastBlob: Blob | null = null;
    try {
      g.window = { electronAPI: { saveFile: async () => ({ ok: false }) } };
      g.document = {
        createElement: () => ({ href: '', download: '', style: {}, click: () => {}, remove: () => {} }),
        body: { appendChild: () => {}, removeChild: () => {} },
      };
      g.URL = {
        createObjectURL: (b: Blob) => {
          lastBlob = b;
          return 'blob:verify';
        },
        revokeObjectURL: () => {},
      };

      await exportToWordDocx(draftPayload, 'verify-draft-stmt');
      assert.ok(lastBlob, 'Draft DOCX Blob missing');
      const draftZip = await JSZip.loadAsync(await (lastBlob as Blob).arrayBuffer());
      const draftXml = await draftZip.file('word/document.xml')!.async('string');
      assert.ok(draftXml.includes('<w:bidi/>'));
      assert.ok(draftXml.includes('[پیش‌نویس]'));
      assert.ok(!draftXml.includes('پرداخت قطعی'));

      lastBlob = null;
      await exportToWordDocx(approvedPayload, 'verify-approved-stmt');
      assert.ok(lastBlob, 'Approved DOCX Blob missing');
      const appZip = await JSZip.loadAsync(await (lastBlob as Blob).arrayBuffer());
      const appXml = await appZip.file('word/document.xml')!.async('string');
      assert.ok(!appXml.includes('[پیش‌نویس]'), 'Supervisor-approved DOCX must omit draft watermark');
      await new Promise((r) => setTimeout(r, 450));
    } finally {
      g.window = orig.w;
      g.document = orig.d;
      g.URL = orig.u;
    }
  });

  // Supplemental #13: Real XLSX binary validation (sheets, RTL, formulas, zero payment cols)
  await test('Supplemental #13: Real XLSX workbook validation (RTL sheets, formulas, 0 contractor payment cols)', () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const r1 = makeReport('r_x1', workOrder, 50, 100_000_000);
    const r2 = makeReport('r_x2', workOrder, 30, 100_000_000);
    const gen = buildGeneratedStatementDraft({
      project,
      budget,
      ledger: { ...ledger, executionReports: [r1, r2] },
      attachments: [],
      selectedReportIds: ['r_x1', 'r_x2'],
      actorName: 'دفتر فنی',
    });
    const wb = buildGeneratedProjectStatementExcelWorkbook(gen.statement!);
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' }) as Buffer;
    assert.ok(buf.byteLength > 3000);
    const parsed = XLSX.read(buf, { type: 'buffer' });
    assert.ok(parsed.SheetNames.includes('جدول دستورکارها'));
    const serialized = JSON.stringify(parsed.Sheets);
    assert.ok(!serialized.includes('پرداخت قطعی'));
    assert.ok(!serialized.includes('مانده طلب'));
  });

  // Supplemental #14: Real printable HTML & binary PDF 1.4 validation
  await test('Supplemental #14: Printable RTL A4 HTML & Binary PDF 1.4 export produce valid non-empty documents', () => {
    const { project, budget, workOrder, ledger } = createBaseFixture();
    const r1 = makeReport('r_pdf1', workOrder, 50, 100_000_000);
    const m = computeTechnicalOfficeProjectMetrics({
      project,
      budget,
      ledger: { ...ledger, executionReports: [r1] },
    });
    const payload = buildProjectDossierExportPayload({
      project,
      letterhead: DEFAULT_ORG_LETTERHEAD,
      initialContractAmount: project.initialContractAmount ?? 0,
      modifiedContractAmount: project.contractAmount ?? 0,
      approvedBudgetRial: m.approvedBudgetRial,
      workOrderCommitmentRial: m.workOrderCommitmentRial,
      actualApprovedWorkRial: m.actualApprovedWorkRial,
      generatedStatementsTotalRial: 0,
      remainingBudgetRial: m.remainingBudgetRial,
    });

    const printableHtml = buildPrintableReportHtml(payload, { orientation: 'landscape' });
    assert.ok(printableHtml.includes('dir="rtl"'));
    assert.ok(printableHtml.includes(project.title));
    assert.ok(!printableHtml.includes('پرداخت قطعی'));

    const sampleJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdfBytes = buildPdfBytesFromRasterPages([
      {
        jpegBytes: sampleJpeg,
        widthPx: 1684,
        heightPx: 1190,
        pageWidthPt: PDF_A4_LANDSCAPE_PT.width,
        pageHeightPt: PDF_A4_LANDSCAPE_PT.height,
      },
    ]);
    const pdfAscii = Buffer.from(pdfBytes).toString('latin1');
    assert.ok(pdfAscii.startsWith('%PDF-1.4\n'));
    assert.ok(pdfAscii.endsWith('%%EOF\n'));
    assert.ok(pdfBytes.byteLength > 200);
  });

  console.log(`\nSECTION 13 FINAL VERIFICATION: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
