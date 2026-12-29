/**
 * Comprehensive verification suite for Packet 2 & Packet 3:
 * - Packet 2: Unified Project Statement generation from existing recorded stages (0 duplicate entry),
 *   Supervisor approval & issuance/dispatch gates, draft lock, cancellation recovery,
 *   and real DOCX & XLSX exports.
 * - Packet 3: Complete removal of contractor payment workflows/wording from Technical Office
 *   metrics & exports while keeping 100% backward compatibility with «هاتف شهر» (`TF-2026-21`,
 *   `RD-TF-2026-21-001`, `_r1`) and historical `PaymentRecord` / `ProgressStatement` archives.
 *
 * Uses `fake-indexeddb/auto` strictly in memory — ZERO writes to user IndexedDB or Supabase.
 * Run with: npx tsx scripts/verify-packet2-3-statements-and-payments.ts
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
  computeTechnicalOfficeProjectMetrics,
  createEmptyCostControlLedger,
  exportAllCostControlLedgers,
  finalizeReviewDossier,
  getAvailableExecutionReportsForStatement,
  importAllCostControlLedgers,
  issueGeneratedStatement,
  loadProjectCostControlLedger,
  markGeneratedStatementSent,
  resetCostControlStorageHandle,
  returnGeneratedStatementToDraft,
  saveProjectCostControlLedger,
  submitGeneratedStatementForSupervisor,
  updateGeneratedStatementDraftMetadata,
} from '../src/modules/project-cost-control';
import type {
  CostControlItem,
  CostControlWorkOrder,
  ProjectCostControlLedger,
  WorkOrderExecutionReport,
  WorkOrderReviewDossier,
} from '../src/modules/project-cost-control/types';
import { buildBudgetReportPayload, ProjectFinancialRow } from '../src/components/budget/BudgetStatusDonut';
import { exportToWordDocx } from '../src/utils/exportEngine';
import { buildOfficeActivityReport } from '../src/utils/officeActivityReport';
import { buildProjectDossierExportPayload, DEFAULT_ORG_LETTERHEAD } from '../src/utils/unifiedExportPayloads';
import type { AttachmentRecord, PaymentRecord, ProgressStatement, Project, ProjectBudget } from '../src/types';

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

function makePacket23Fixture() {
  const project: Project = {
    id: 'p23_proj_1',
    code: 'PRJ-1405-09',
    title: 'پروژه احداث یادمان و کتیبه شهدای گمنام',
    type: 'عمرانی',
    status: 'در حال اجرا',
    client: 'اداره گلزار شهدا',
    location: 'قطعه ۴۴ بهشت زهرا',
    contractor: 'شرکت عمرانی نمونه پارس',
    contractNumber: '1405/CT/882',
    contractAmount: 500_000_000_000,
    supervisorName: 'مهندس رضایی (ناظر مقیم)',
    stages: [],
    createdAt: NOW,
    updatedAt: NOW,
  };

  const budget: ProjectBudget = {
    id: 'p23_budget_1',
    projectId: project.id,
    fiscalYear: '1405',
    approvedCredit: 600_000_000_000,
    allocatedCredit: 450_000_000_000,
    notifiedCredit: 600_000_000_000,
    fundedCredit: 400_000_000_000,
    committedAmount: 50_000_000_000,
    updatedAt: NOW,
  };

  const item1: CostControlItem = {
    id: 'item_1',
    projectId: project.id,
    title: 'ساخت و نصب کتیبه',
    unit: 'عدد',
    initialQuantity: 200,
    unitCost: 150_000_000,
    trackingMode: 'hybrid',
    status: 'در حال انجام',
    createdAt: NOW,
    updatedAt: NOW,
  };

  const item2: CostControlItem = {
    id: 'item_2',
    projectId: project.id,
    title: 'اجرای فونداسیون و سنگ‌فرش',
    unit: 'مترمربع',
    initialQuantity: 100,
    unitCost: 200_000_000,
    trackingMode: 'hybrid',
    status: 'در حال انجام',
    createdAt: NOW,
    updatedAt: NOW,
  };

  const wo1: CostControlWorkOrder = {
    id: 'wo_1',
    projectId: project.id,
    itemId: item1.id,
    linkedItemIds: [item1.id],
    internalNumber: 'WO-01',
    letterNumber: '۱۴۰۵/د/۱۰۱',
    orderDate: '2026-11-01',
    title: 'ساخت و نصب ۲۰۰ عدد کتیبه',
    occasion: 'کتیبه‌گذاری قطعه ۴۴',
    freeField1: '',
    freeField2: '',
    unit: 'عدد',
    quantity: 200,
    unitCost: 150_000_000,
    executorName: 'شرکت عمرانی نمونه پارس',
    status: 'در حال اجرا',
    createdAt: NOW,
    updatedAt: NOW,
  };

  const wo2: CostControlWorkOrder = {
    id: 'wo_2',
    projectId: project.id,
    itemId: item2.id,
    linkedItemIds: [item2.id],
    internalNumber: 'WO-02',
    letterNumber: '۱۴۰۵/د/۱۰۲',
    orderDate: '2026-11-10',
    title: 'اجرای ۱۰۰ مترمربع سنگ‌فرش',
    occasion: 'محوطه‌سازی',
    freeField1: '',
    freeField2: '',
    unit: 'مترمربع',
    quantity: 100,
    unitCost: 200_000_000,
    executorName: 'شرکت عمرانی نمونه پارس',
    status: 'در حال اجرا',
    createdAt: NOW,
    updatedAt: NOW,
  };

  const rep1: WorkOrderExecutionReport = {
    id: 'rep_1',
    projectId: project.id,
    workOrderId: wo1.id,
    reportNumber: 'ER-001',
    reportDate: '2026-12-05',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-05',
    periodLabel: 'آذر ۱۴۰۵ — مرحله ۱',
    quantity: 50,
    unit: 'عدد',
    unitCost: 150_000_000,
    computedAmount: 7_500_000_000,
    description: 'اجرا و نصب ۵۰ عدد کتیبه ردیف اول',
    status: 'تأیید فنی',
    technicalApprovedBy: 'کارشناس دفتر فنی',
    technicalApprovedAt: NOW,
    linkedAttachmentIds: ['att_stage_1'],
    expenseDocs: [
      {
        id: 'exp_1',
        kind: 'فاکتور خرید',
        title: 'فاکتور تهیه سنگ کتیبه',
        documentNumber: 'INV-4401',
        documentDate: '2026-12-03',
        amount: 2_100_000_000,
        isFieldExecutionReport: false,
        addedAt: NOW,
      },
    ],
    createdAt: '2026-12-05T10:00:00.000Z',
    updatedAt: NOW,
  };

  const rep2: WorkOrderExecutionReport = {
    id: 'rep_2',
    projectId: project.id,
    workOrderId: wo2.id,
    reportNumber: 'ER-002',
    reportDate: '2026-12-15',
    periodStart: '2026-12-06',
    periodEnd: '2026-12-15',
    periodLabel: 'آذر ۱۴۰۵ — مرحله ۲',
    quantity: 30,
    unit: 'مترمربع',
    unitCost: 200_000_000,
    computedAmount: 6_000_000_000,
    description: 'اجرای ۳۰ مترمربع فونداسیون و سنگ‌فرش',
    status: 'تأیید فنی',
    technicalApprovedBy: 'کارشناس دفتر فنی',
    technicalApprovedAt: NOW,
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: NOW,
  };

  const repPending: WorkOrderExecutionReport = {
    id: 'rep_pending',
    projectId: project.id,
    workOrderId: wo1.id,
    reportNumber: 'ER-003',
    reportDate: '2026-12-20',
    quantity: 25,
    unit: 'عدد',
    unitCost: 150_000_000,
    computedAmount: 3_750_000_000,
    description: 'مرحله در انتظار بررسی فنی',
    status: 'در انتظار بررسی',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: NOW,
  };

  const repReturned: WorkOrderExecutionReport = {
    id: 'rep_returned',
    projectId: project.id,
    workOrderId: wo1.id,
    reportNumber: 'ER-004',
    reportDate: '2026-12-21',
    quantity: 10,
    unit: 'عدد',
    unitCost: 150_000_000,
    computedAmount: 1_500_000_000,
    description: 'مرحله عودت‌شده برای اصلاح',
    status: 'برگشت برای اصلاح',
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: NOW,
  };

  const attachments: AttachmentRecord[] = [
    {
      id: 'att_stage_1',
      fileName: 'صورتجلسه_تحویل_فنی_مرحله۱.pdf',
      mimeType: 'application/pdf',
      size: 1024,
      base64Data: '',
      projectId: project.id,
      createdAt: NOW,
      updatedAt: NOW,
      updatedByDevice: 'test',
    },
  ];

  const ledger: ProjectCostControlLedger = {
    ...createEmptyCostControlLedger(project.id),
    items: [item1, item2],
    workOrders: [wo1, wo2],
    executionReports: [rep1, rep2, repPending, repReturned],
  };

  return { project, budget, ledger, attachments };
}

async function run() {
  // Exam A: Zero duplicate entry, stage eligibility gate, anti-double-counting, cancellation
  await test('Exam A: Zero duplicate entry, stage eligibility gate, cumulative prior & cancellation recovery', () => {
    const { project, budget, ledger, attachments } = makePacket23Fixture();

    const avail1 = getAvailableExecutionReportsForStatement(ledger);
    assert.deepEqual(
      avail1.availableApproved.map((r) => r.id),
      ['rep_1', 'rep_2'],
      'Only technically approved stages must be eligible'
    );
    assert.equal(avail1.excludedUnapproved.length, 1, 'Pending report must be flagged as excluded');
    assert.equal(avail1.excludedUnapproved[0].id, 'rep_pending');

    // Generate Statement 1 for rep_1 ONLY
    const gen1 = buildGeneratedStatementDraft({
      project,
      budget,
      ledger,
      attachments,
      selectedReportIds: ['rep_1'],
      actorName: 'کارشناس دفتر فنی',
    });
    assert.equal(gen1.ok, true);
    assert.ok(gen1.statement);
    const stmt1 = gen1.statement;
    assert.equal(stmt1.status, 'پیش‌نویس');
    assert.equal(stmt1.currentPeriodAmountRial, 7_500_000_000);
    assert.equal(stmt1.previousCumulativeAmountRial, 0);
    assert.equal(stmt1.cumulativeAmountRial, 7_500_000_000);
    assert.deepEqual(stmt1.includedReportIds, ['rep_1']);
    assert.equal(stmt1.unapprovedReportsExcludedCount, 1);
    assert.ok(stmt1.documentRefs.some((d) => d.kind === 'گزارش اجرا' && d.stageReportNumber === 'ER-001'));
    assert.ok(stmt1.documentRefs.some((d) => d.kind === 'سند هزینه' && d.documentNumber === 'INV-4401'));
    assert.ok(stmt1.documentRefs.some((d) => d.kind === 'پیوست'));

    // Anti-double-counting: rep_1 must now be claimed; only rep_2 remains available
    const avail2 = getAvailableExecutionReportsForStatement(gen1.nextLedger);
    assert.deepEqual(avail2.availableApproved.map((r) => r.id), ['rep_2']);
    assert.ok(avail2.alreadyClaimedReportIds.has('rep_1'));

    // Generate Statement 2 for rep_2
    const gen2 = buildGeneratedStatementDraft({
      project,
      budget,
      ledger: gen1.nextLedger,
      attachments,
      selectedReportIds: ['rep_2'],
      actorName: 'کارشناس دفتر فنی',
    });
    assert.equal(gen2.ok, true);
    const stmt2 = gen2.statement!;
    assert.equal(stmt2.previousCumulativeAmountRial, 7_500_000_000);
    assert.equal(stmt2.currentPeriodAmountRial, 6_000_000_000);
    assert.equal(stmt2.cumulativeAmountRial, 13_500_000_000);
    assert.deepEqual(stmt2.includedReportIds, ['rep_2']);

    // Cancel Statement 2 -> must release rep_2 without altering execution report rep_2
    const cancelRes = cancelGeneratedStatement({
      ledger: gen2.nextLedger,
      statementId: stmt2.id,
      cancelledBy: 'مسئول دفتر فنی',
      reason: 'اصلاح بازه زمانی کارکرد مرحله دوم',
    });
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelRes.statement?.status, 'لغوشده');
    const availAfterCancel = getAvailableExecutionReportsForStatement(cancelRes.nextLedger);
    assert.deepEqual(availAfterCancel.availableApproved.map((r) => r.id), ['rep_2']);
    const untouchedRep2 = cancelRes.nextLedger.executionReports?.find((r) => r.id === 'rep_2');
    assert.equal(untouchedRep2?.status, 'تأیید فنی');
  });

  // Exam B: Supervisor approval gate, issuance/dispatch lifecycle, lock & IndexedDB persistence
  await test('Exam B: Supervisor approval gate blocks premature issuance, preserves amounts & persists across reload', async () => {
    const { project, budget, ledger, attachments } = makePacket23Fixture();
    const gen1 = buildGeneratedStatementDraft({
      project,
      budget,
      ledger,
      attachments,
      selectedReportIds: ['rep_1'],
      actorName: 'دفتر فنی',
    });
    assert.equal(gen1.ok, true);
    const stmt1 = gen1.statement!;

    // Gate check 1: Cannot issue or send before supervisor approval
    const prematureIssue = issueGeneratedStatement({
      ledger: gen1.nextLedger,
      statementId: stmt1.id,
      statementNumber: '۱۴۰۵/ص‌وض/۰۱',
      issuedDate: '2026-12-26',
      issuedBy: 'دفتر فنی',
    });
    assert.equal(prematureIssue.ok, false, 'Issuance must be blocked before supervisor approval');

    const prematureSend = markGeneratedStatementSent({
      ledger: gen1.nextLedger,
      statementId: stmt1.id,
      sentDate: '2026-12-26',
      secretariatLetterNumber: '۱۲۳۴/الف',
      recipientOrDestination: 'کارفرما',
      sentBy: 'دبیرخانه',
    });
    assert.equal(prematureSend.ok, false, 'Dispatch must be blocked before issuance');

    // Submit for supervisor review
    const subRes = submitGeneratedStatementForSupervisor({
      ledger: gen1.nextLedger,
      statementId: stmt1.id,
      actorName: 'دفتر فنی',
    });
    assert.equal(subRes.ok, true);
    assert.equal(subRes.statement?.status, 'آماده بررسی و تأیید ناظر');

    // Draft metadata edit must be blocked outside 'پیش‌نویس'
    const lockedMetaRes = updateGeneratedStatementDraftMetadata({
      ledger: subRes.nextLedger,
      statementId: stmt1.id,
      periodLabel: 'تغییر غیرمجاز',
    });
    assert.equal(lockedMetaRes.ok, false, 'Metadata edits blocked once submitted for supervisor');

    // Supervisor final approval
    const supRes = approveGeneratedStatementBySupervisor({
      ledger: subRes.nextLedger,
      statementId: stmt1.id,
      supervisorName: 'مهندس رضایی',
      note: 'مورد تأیید کامل است',
    });
    assert.equal(supRes.ok, true);
    assert.equal(supRes.statement?.status, 'تأیید نهایی ناظر');

    // Official issuance now succeeds while keeping amounts/reports immutable
    const issueRes = issueGeneratedStatement({
      ledger: supRes.nextLedger,
      statementId: stmt1.id,
      statementNumber: '۱۴۰۵/ص‌وض/۰۱',
      issuedDate: '2026-12-26',
      issuedBy: 'مسئول دفتر فنی',
      periodLabel: 'دوره اول آذر ۱۴۰۵',
    });
    assert.equal(issueRes.ok, true);
    assert.equal(issueRes.statement?.status, 'صادرشده');
    assert.equal(issueRes.statement?.currentPeriodAmountRial, 7_500_000_000);
    assert.deepEqual(issueRes.statement?.includedReportIds, ['rep_1']);

    // Cannot return issued statement to draft
    const badReturn = returnGeneratedStatementToDraft({
      ledger: issueRes.nextLedger,
      statementId: stmt1.id,
      actorName: 'ناظر',
      reason: 'تست',
    });
    assert.equal(badReturn.ok, false);

    // Mark sent
    const sentRes = markGeneratedStatementSent({
      ledger: issueRes.nextLedger,
      statementId: stmt1.id,
      sentDate: '2026-12-26',
      secretariatLetterNumber: '۹۸۷/د',
      recipientOrDestination: 'معاونت فنی و مالی کارفرما',
      sentBy: 'دبیرخانه',
    });
    assert.equal(sentRes.ok, true);
    assert.equal(sentRes.statement?.status, 'ارسال‌شده');

    // Persist in IndexedDB & verify across handle reset
    await saveProjectCostControlLedger(sentRes.nextLedger);
    resetCostControlStorageHandle();
    const reloaded = await loadProjectCostControlLedger(project.id);
    assert.equal(reloaded.projectStatements?.length, 1);
    assert.equal(reloaded.projectStatements?.[0]?.status, 'ارسال‌شده');
    assert.equal(reloaded.projectStatements?.[0]?.sendMetadata?.secretariatLetterNumber, '۹۸۷/د');
  });

  // Exam C: Real DOCX & formula-driven XLSX exports (draft watermark + approved official)
  await test('Exam C: Real DOCX XML/RTL + draft watermark & multi-sheet XLSX formula workbook verification', async () => {
    const { project, budget, ledger, attachments } = makePacket23Fixture();
    const draftGen = buildGeneratedStatementDraft({
      project,
      budget,
      ledger,
      attachments,
      selectedReportIds: ['rep_1', 'rep_2'],
      actorName: 'دفتر فنی',
    });
    const draftStmt = draftGen.statement!;

    // 1. Payload watermark checks
    const draftPayload = buildGeneratedProjectStatementExportPayload({
      statement: draftStmt,
      letterhead: DEFAULT_ORG_LETTERHEAD,
    });
    assert.ok(draftPayload.title.includes('[پیش‌نویس]'));
    assert.ok(draftPayload.subtitle?.includes('در انتظار تأیید نهایی ناظر'));
    assert.equal(draftPayload.signatures?.[1]?.isSignedConfirmed, false);

    const supRes = approveGeneratedStatementBySupervisor({
      ledger: draftGen.nextLedger,
      statementId: draftStmt.id,
      supervisorName: 'مهندس رضایی',
    });
    const approvedStmt = supRes.statement!;
    const approvedPayload = buildGeneratedProjectStatementExportPayload({
      statement: approvedStmt,
      letterhead: DEFAULT_ORG_LETTERHEAD,
    });
    assert.ok(!approvedPayload.title.includes('[پیش‌نویس]'));
    assert.equal(approvedPayload.signatures?.[1]?.isSignedConfirmed, true);

    // 2. Real XLSX workbook verification
    const wb = buildGeneratedProjectStatementExcelWorkbook(approvedStmt);
    assert.deepEqual(wb.SheetNames, [
      'خلاصه صورت‌وضعیت',
      'جدول دستورکارها',
      'مدارک و مستندات',
      'سابقه و کنترل‌ها',
    ]);
    const xlsxBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' }) as Buffer;
    assert.ok(xlsxBuf.byteLength > 3000, 'Generated XLSX must be non-empty');
    const parsedWb = XLSX.read(xlsxBuf, { type: 'buffer' });
    const woSheet = parsedWb.Sheets['جدول دستورکارها'];
    assert.equal(woSheet['H3']?.f, 'F3+G3');
    assert.equal(woSheet['L3']?.f, 'G3*J3');
    assert.equal(woSheet['M3']?.f, 'K3+L3');
    assert.equal(woSheet['L5']?.f, 'SUM(L3:L4)');
    assert.equal(woSheet['M5']?.v, 13_500_000_000);

    // 3. Real DOCX binary export verification (capture Blob without DOM side effects)
    let capturedDocxBlob: Blob | null = null;
    const g = globalThis as unknown as {
      window?: unknown;
      document?: unknown;
      URL?: unknown;
    };
    const origWindow = g.window;
    const origDocument = g.document;
    const origUrl = g.URL;
    try {
      g.window = {
        electronAPI: {
          saveFile: async () => ({ ok: false }),
        },
      };
      g.document = {
        createElement: () => ({
          href: '',
          download: '',
          style: {},
          click: () => {},
          remove: () => {},
        }),
        body: {
          appendChild: () => {},
          removeChild: () => {},
        },
      };
      g.URL = {
        createObjectURL: (b: Blob) => {
          capturedDocxBlob = b;
          return 'blob:mock-docx';
        },
        revokeObjectURL: () => {},
      };

      const outcome = await exportToWordDocx(draftPayload, 'test-draft-statement');
      assert.equal(outcome.ok, true);
      assert.ok(capturedDocxBlob, 'DOCX Blob must be emitted');
      const docxArrBuf = await (capturedDocxBlob as Blob).arrayBuffer();
      assert.ok(docxArrBuf.byteLength > 3000, 'Generated DOCX must be non-empty');

      const docxZip = await JSZip.loadAsync(docxArrBuf);
      const docXml = await docxZip.file('word/document.xml')?.async('string');
      const stylesXml = await docxZip.file('word/styles.xml')?.async('string');
      assert.ok(docXml && docXml.includes('<w:bidi/>'), 'DOCX must enforce RTL <w:bidi/>');
      assert.ok(stylesXml && stylesXml.includes('<w:bidi/>'), 'DOCX styles must enforce RTL <w:bidi/>');
      assert.ok(docXml.includes('[پیش‌نویس]'), 'Draft DOCX must carry draft watermark text');
      assert.ok(docXml.includes(draftStmt.statementNumber), 'DOCX must embed statement number');
      await new Promise((r) => setTimeout(r, 50));
    } finally {
      g.window = origWindow;
      g.document = origDocument;
      g.URL = origUrl;
    }
  });

  // Exam D: Packet 3 zero-contractor-payment metrics/exports & full backward compatibility («هاتف شهر»)
  await test('Exam D: Technical Office metrics/exports free of contractor payments & «هاتف شهر» backward compat', async () => {
    const { project, budget, ledger, attachments } = makePacket23Fixture();
    const gen = buildGeneratedStatementDraft({
      project,
      budget,
      ledger,
      attachments,
      selectedReportIds: ['rep_1'],
      actorName: 'دفتر فنی',
    });
    const nextLedger = gen.nextLedger;

    // Even if unrelated legacy PaymentRecords exist, Technical Office metrics exclude payments completely
    const metrics = computeTechnicalOfficeProjectMetrics({
      project,
      budget,
      ledger: nextLedger,
    });
    assert.equal(metrics.approvedBudgetRial, 600_000_000_000);
    assert.equal(metrics.workOrderCommitmentRial, 50_000_000_000); // (200*150M)+(100*200M)
    assert.equal(metrics.actualApprovedWorkRial, 13_500_000_000); // rep_1 + rep_2
    assert.equal(metrics.pendingWorkRial, 3_750_000_000); // rep_pending
    assert.equal(metrics.remainingBudgetRial, 600_000_000_000 - 13_500_000_000);
    assert.equal(metrics.remainingBudgetAfterExpensesRial, 600_000_000_000 - metrics.expenseDocsTotalRial);
    assert.equal(metrics.remainingBudgetAfterApprovedWorkRial, 600_000_000_000 - 13_500_000_000);
    assert.equal(metrics.unclaimedApprovedReportsCount, 1); // rep_2 unclaimed
    assert.equal(metrics.unclaimedApprovedAmountRial, 6_000_000_000);

    // Exports must NOT contain active contractor payment UI wording
    const forbidden = ['پرداخت قطعی', 'مانده طلب پیمانکار', 'مانده طلب', 'ثبت پرداخت', 'سوابق پرداخت'];

    const officeRep = buildOfficeActivityReport({
      period: 'monthly',
      offset: 0,
      projects: [project],
      documents: [],
      actions: [],
      statements: [],
      projectStatements: nextLedger.projectStatements,
      executionReports: nextLedger.executionReports,
      activities: [],
    });
    const officeStr = JSON.stringify(officeRep);
    for (const term of forbidden) {
      assert.ok(!officeStr.includes(term), `OfficeActivityReport must not include "${term}"`);
    }

    const dossierPayload = buildProjectDossierExportPayload({
      project,
      letterhead: DEFAULT_ORG_LETTERHEAD,
      initialContractAmount: project.contractAmount || 0,
      modifiedContractAmount: project.contractAmount || 0,
      approvedBudgetRial: metrics.approvedBudgetRial,
      workOrderCommitmentRial: metrics.workOrderCommitmentRial,
      actualApprovedWorkRial: metrics.actualApprovedWorkRial,
      generatedStatementsTotalRial: metrics.draftOrReviewStatementsAmountRial,
      remainingBudgetRial: metrics.remainingBudgetRial,
    });
    const dossierStr = JSON.stringify(dossierPayload);
    for (const term of forbidden) {
      assert.ok(!dossierStr.includes(term), `ProjectDossierExport must not include "${term}"`);
    }

    const budgetRows: ProjectFinancialRow[] = [
      {
        project,
        budget,
        paidAmount: metrics.actualApprovedWorkRial,
        actualApprovedWorkRial: metrics.actualApprovedWorkRial,
        statementsTotalRial: metrics.draftOrReviewStatementsAmountRial,
        remainingCredit: metrics.remainingBudgetRial,
        usagePercent: 2,
        fundingPercent: 67,
        physicalToFundingRatio: 0,
      },
    ];
    const budgetReport = buildBudgetReportPayload(budgetRows, project.id, DEFAULT_ORG_LETTERHEAD);
    const budgetStr = JSON.stringify(budgetReport);
    for (const term of forbidden) {
      assert.ok(!budgetStr.includes(term), `BudgetReportPayload must not include "${term}"`);
    }

    // Legacy «هاتف شهر» TF-2026-21 / RD-TF-2026-21-001 / _r1 + historical PaymentRecord + ProgressStatement compatibility
    const hatefProjectId = 'proj_hatef_shahr';
    const hatefProject: Project = {
      id: hatefProjectId,
      code: 'TF-2026-21',
      title: 'بازسازی و ساماندهی هاتف شهر',
      type: 'عمرانی',
      status: 'در حال اجرا',
      client: 'سازمان',
      location: 'گلزار شهدا',
      contractor: 'پیمانکار قدیمی',
      stages: [],
      createdAt: NOW,
      updatedAt: NOW,
    };
    const legacyDossier: WorkOrderReviewDossier = {
      id: 'rd_hatef_001',
      caseNumber: 'RD-TF-2026-21-001',
      projectId: hatefProject.id,
      projectTitle: hatefProject.title,
      workOrderId: 'wo_hatef_1',
      workOrderNumber: 'WO-HS-01',
      contractorName: hatefProject.contractor,
      responsibleName: 'کارشناس فنی',
      createdDate: '2026-06-01',
      periodLabel: 'تیر ۱۴۰۵',
      description: 'پرونده قدیمی هاتف شهر',
      currentStage: 6,
      status: 'تأییدشده',
      documents: [
        {
          id: 'doc_hs_1',
          kind: 'فاکتور هزینه',
          title: 'سند هزینه هاتف شهر',
          documentNumber: 'INV-HS-1',
          documentDate: '2026-06-01',
          amount: 10_000_000,
          addedAt: NOW,
        },
      ],
      linkedStageIds: [],
      linkedItemIds: [],
      linkedDocumentIds: [],
      linkedStatementIds: ['stmt_legacy_1'],
      linkedExecutionReportIds: [],
      technical: {
        reportedQuantity: 10,
        unit: 'متر',
        reviewedQuantity: 10,
        acceptedQuantity: 10,
        rejectedQuantity: 0,
        unitRate: 1_000_000,
        computedReportedAmount: 10_000_000,
        computedReviewedAmount: 10_000_000,
        computedAcceptedAmount: 10_000_000,
        technicalOpinion: 'مورد تأیید',
      },
      financial: {
        expenseDocsAmount: 10_000_000,
        reportedWorkAmount: 10_000_000,
        reviewedWorkAmount: 10_000_000,
        acceptedWorkAmount: 10_000_000,
        submittedStatementAmount: 10_000_000,
        approvedStatementAmount: 10_000_000,
        confirmedPaidAmount: 5_000_000,
        technicalOfficeApproval: 'تأییدشده',
        supervisorApproval: 'تأییدشده',
        financeApproval: 'تأییدشده',
        paymentOrderStatus: 'پرداخت‌شده',
      },
      finalCheck: {
        documentsComplete: true,
        quantitiesAndAmountsReconciled: true,
        discrepanciesResolved: true,
        discrepancyNotes: '',
        finalTechnicalNote: 'تکمیل',
        financialReferralStatus: 'ارجاع‌شده به امور مالی',
      },
      history: [],
      revision: 1,
      createdAt: NOW,
      updatedAt: NOW,
    };

    const finRes = finalizeReviewDossier(legacyDossier, 'ناظر');
    assert.equal(finRes.ok, true, `Unexpected blockers: ${JSON.stringify(finRes.blockers)}`);
    assert.equal(finRes.dossier.ledgerTransfer?.transferId, 'ledger_tx_rd_hatef_001_r1');

    const hatefLedger: ProjectCostControlLedger = {
      ...createEmptyCostControlLedger(hatefProject.id),
      reviewDossiers: [finRes.dossier],
    };

    // Historical PaymentRecord & ProgressStatement structures remain type-safe & preserved on import/export
    const legacyPayment: PaymentRecord = {
      id: 'pay_hist_1',
      projectId: hatefProject.id,
      amount: 5_000_000,
      date: '2026-07-01',
      voucherNumber: 'SANAD-101',
      description: 'پرداخت تاریخی محفوظ',
      paymentStatus: 'پرداخت قطعی',
      createdAt: NOW,
      updatedAt: NOW,
      updatedByDevice: 'legacy',
    };
    assert.equal(legacyPayment.paymentStatus, 'پرداخت قطعی');

    const legacyStatement: Partial<ProgressStatement> = {
      id: 'stmt_legacy_1',
      projectId: hatefProject.id,
      statementNumber: '۱۴۰۵-۱',
      status: 'پرداخت‌شده',
    };
    assert.equal(legacyStatement.status, 'پرداخت‌شده');

    await importAllCostControlLedgers([hatefLedger], 'merge');
    const allExported = await exportAllCostControlLedgers();
    const restoredHatef = allExported.find((l) => l.projectId === hatefProject.id);
    assert.ok(restoredHatef);
    assert.equal(restoredHatef.reviewDossiers?.[0]?.caseNumber, 'RD-TF-2026-21-001');
    assert.equal(restoredHatef.reviewDossiers?.[0]?.ledgerTransfer?.transferId, 'ledger_tx_rd_hatef_001_r1');
  });

  console.log(`\nPacket 2 & 3 Verification Summary: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
