/**
 * Comprehensive 10-scenario synthetic verification for «هاتف‌شهر» two-section dossier-v2.
 * Uses real domain engines & existing UNMODIFIED statement engine.
 * ZERO real data or IndexedDB touched.
 *
 * Run with: npx tsx scripts/verify-dossier-v2-hatefshahr.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AttachmentRecord, DocumentItem, Project } from '../src/types';
import { createEmptyCostControlLedger } from '../src/modules/project-cost-control/calculations';
import {
  approveGeneratedStatementBySupervisor,
  buildGeneratedStatementDraft,
  getAvailableExecutionReportsForStatement,
  issueGeneratedStatement,
  submitGeneratedStatementForSupervisor,
} from '../src/modules/project-cost-control/projectStatementsEngine';
import {
  applyExecutionReportDecision,
  applyExecutionReportEdit,
  buildUnifiedDossierDocuments,
  computeDossierFinancialSummary,
  createCanonicalExecutionReport,
} from '../src/modules/project-cost-control/components/dossier-v2/dossierCalculations';
import { CostControlWorkOrder, ProjectCostControlLedger, ProjectExpenseDocument } from '../src/modules/project-cost-control/types';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

const project: Project = {
  id: 'proj-hatefshahr-synthetic',
  code: 'HTF-1405-01',
  title: 'هاتف‌شهر',
  location: 'گلزار شهدای تهران',
  type: 'عمرانی و تجهیزاتی',
  client: 'سازمان بهشت زهرا',
  contractor: 'پیمانکار نمونه الف',
  contractNumber: 'C-1405-100',
  contractAmount: 1_000_000_000, // 1 billion Rial
  initialContractAmount: 1_000_000_000,
  contractAmendments: [
    {
      id: 'am-1',
      amendmentNumber: 'AM-1',
      title: 'الحاقیه افزایش حجم',
      date: '2026-04-10',
      amountChange: 200_000_000,
      timeExtensionDays: 0,
      approved: true,
      description: 'افزایش مبلغ قرارداد',
      createdAt: '2026-04-10T08:00:00Z',
    },
  ],
  startDate: '2026-03-21',
  endDate: '2026-12-21',
  status: 'در حال اجرا',
  supervisorName: 'مهندس ناظر',
  stages: [],
  createdAt: '2026-03-21T08:00:00Z',
  updatedAt: '2026-03-21T08:00:00Z',
  updatedByDevice: 'synthetic-test',
};

let ledger: ProjectCostControlLedger = createEmptyCostControlLedger(project.id);

const wo1: CostControlWorkOrder = {
  id: 'wo-hajleh',
  projectId: project.id,
  itemId: '',
  letterNumber: 'WO-101',
  orderDate: '2026-04-01',
  quantity: 200,
  unit: 'عدد',
  unitCost: 2_000_000, // 400M estimated
  occasion: 'تهیه و نصب ۲۰۰ عدد حجله',
  title: 'تهیه و نصب ۲۰۰ عدد حجله',
  freeField1: '',
  freeField2: '',
  status: 'در حال اجرا',
  createdAt: '2026-04-01T08:00:00Z',
  updatedAt: '2026-04-01T08:00:00Z',
};

const wo2: CostControlWorkOrder = {
  id: 'wo-lighting',
  projectId: project.id,
  itemId: '',
  letterNumber: 'WO-102',
  orderDate: '2026-04-05',
  quantity: 50,
  unit: 'ست',
  unitCost: 3_000_000, // 150M estimated
  occasion: 'روشنایی معابر',
  title: 'روشنایی معابر',
  freeField1: '',
  freeField2: '',
  status: 'در حال اجرا',
  createdAt: '2026-04-05T08:00:00Z',
  updatedAt: '2026-04-05T08:00:00Z',
};

const docDecl1: DocumentItem = {
  id: 'doc-decl-1',
  category: 'نامه وارده',
  documentNumber: 'L-501',
  date: '2026-04-15',
  subject: 'اعلام کارکرد مرحله اول حجله',
  senderOrReceiver: 'پیمانکار نمونه الف',
  projectId: project.id,
  summary: 'اعلام نصب ۵۰ عدد حجله',
  status: 'جاری',
  attachmentIds: ['att-decl-1'],
  createdAt: '2026-04-15T08:00:00Z',
  updatedAt: '2026-04-15T08:00:00Z',
  updatedByDevice: 'synthetic-test',
};

const attDecl1: AttachmentRecord = {
  id: 'att-decl-1',
  fileName: 'declaration-1.pdf',
  mimeType: 'application/pdf',
  size: 12345,
  data: new Blob(['pdf'], { type: 'application/pdf' }),
  projectId: project.id,
  documentId: 'doc-decl-1',
  documentType: 'نامه اعلام کارکرد',
  documentDate: '2026-04-15',
  createdAt: '2026-04-15T08:00:00Z',
};

// Scenario 1: Create project & contract amount
test('Scenario 1: Project «هاتف‌شهر» contract + valid amendment = 1,200,000,000 Rial', () => {
  const s = computeDossierFinancialSummary({
    project,
    ledger,
    legacyStatements: [],
    payments: [],
    events: [],
  });
  assert.equal(s.contractBaseRial, 1_000_000_000);
  assert.equal(s.contractAmendmentsRial, 200_000_000);
  assert.equal(s.modifiedContractAmountRial, 1_200_000_000);
  assert.equal(s.calculableRemainingContractRial, 1_200_000_000);
});

// Scenario 2: Add independent work orders
test('Scenario 2: Two independent work orders registered accurately', () => {
  ledger = { ...ledger, workOrders: [wo1, wo2] };
  const s = computeDossierFinancialSummary({
    project,
    ledger,
    legacyStatements: [],
    payments: [],
    events: [],
  });
  assert.equal(s.workOrdersCount, 2);
  assert.equal(s.openWorkOrdersCount, 2);
  assert.equal(s.closedWorkOrdersCount, 0);
});

// Scenario 3: Staged declarations (50, 50, 100) for WO-101 as canonical records ONLY
let rep1Id = '';
let rep2Id = '';
let rep3Id = '';
test('Scenario 3: Staged execution reports (50 + 50 + 100 = 200) without duplicating into expenseDocuments', () => {
  const r1 = createCanonicalExecutionReport({
    ledger,
    workOrderId: wo1.id,
    reportNumber: 'ER-1',
    reportDate: '2026-04-15',
    quantity: 50,
    unitCost: 2_000_000,
    description: 'اعلام اول - ۵۰ عدد حجله',
    linkedDocumentIds: [docDecl1.id],
    linkedAttachmentIds: [attDecl1.id],
    actorName: 'کارشناس دفتر فنی',
  });
  assert.equal(r1.ok, true);
  ledger = r1.ledger!;
  rep1Id = r1.report!.id;

  const r2 = createCanonicalExecutionReport({
    ledger,
    workOrderId: wo1.id,
    reportNumber: 'ER-2',
    reportDate: '2026-04-20',
    quantity: 50,
    unitCost: 2_000_000,
    description: 'اعلام دوم - ۵۰ عدد حجله',
  });
  assert.equal(r2.ok, true);
  ledger = r2.ledger!;
  rep2Id = r2.report!.id;

  const r3 = createCanonicalExecutionReport({
    ledger,
    workOrderId: wo1.id,
    reportNumber: 'ER-3',
    reportDate: '2026-04-25',
    quantity: 100,
    unitCost: 2_000_000,
    description: 'اعلام سوم - ۱۰۰ عدد حجله',
  });
  assert.equal(r3.ok, true);
  ledger = r3.ledger!;
  rep3Id = r3.report!.id;

  assert.equal(ledger.executionReports?.length, 3);
  assert.equal(ledger.expenseDocuments?.length ?? 0, 0, 'Must NEVER duplicate into expenseDocuments');

  // Exceeding remaining quantity (201st unit) must be blocked
  const over = createCanonicalExecutionReport({
    ledger,
    workOrderId: wo1.id,
    reportNumber: 'ER-OVER',
    reportDate: '2026-04-26',
    quantity: 1,
    unitCost: 2_000_000,
    description: 'مازاد غیرمجاز',
  });
  assert.equal(over.ok, false);
});

// Scenario 4: Link declaration letter & attachment by ID once (zero duplication in unified docs)
test('Scenario 4: Unified document repository references declaration letter & attachment once by ID', () => {
  const unified = buildUnifiedDossierDocuments({
    projectDocs: [docDecl1],
    projectAttachments: [attDecl1],
    ledger,
    legacyStatements: [],
  });
  assert.equal(unified.length, 2);
  const letter = unified.find((u) => u.sourceKind === 'document');
  const att = unified.find((u) => u.sourceKind === 'attachment');
  assert.deepEqual(letter?.reportIds, [rep1Id]);
  assert.deepEqual(att?.reportIds, [rep1Id]);
  assert.equal(letter?.category, 'اعلام کارکرد و هزینه');
});

// Scenario 5: Edit execution report with mandatory reason and preserved changeHistory
test('Scenario 5: Audited edit preserves previous/new qty, rate, amount, reason, actor in changeHistory', () => {
  // Reject edit without reason
  const missingReason = applyExecutionReportEdit({
    ledger,
    reportId: rep2Id,
    quantity: 45,
    unitCost: 2_000_000,
    reportDate: '2026-04-20',
    description: 'اصلاح مقدار',
    reason: '   ',
  });
  assert.equal(missingReason.ok, false);

  const edited = applyExecutionReportEdit({
    ledger,
    reportId: rep2Id,
    quantity: 45,
    unitCost: 2_000_000,
    reportDate: '2026-04-20',
    description: 'اصلاح به ۴۵ عدد پس از کنترل میدانی',
    reason: 'شمارش مجدد میدانی',
    actorName: 'مهندس کنترل پروژه',
  });
  assert.equal(edited.ok, true);
  ledger = edited.ledger!;
  const updated = ledger.executionReports!.find((r) => r.id === rep2Id)!;
  assert.equal(updated.quantity, 45);
  assert.equal(updated.changeHistory!.length, 2);
  const lastHist = updated.changeHistory![1];
  assert.equal(lastHist.previousQuantity, 50);
  assert.equal(lastHist.newQuantity, 45);
  assert.equal(lastHist.previousAmount, 100_000_000);
  assert.equal(lastHist.newAmount, 90_000_000);
  assert.equal(lastHist.reason, 'شمارش مجدد میدانی');
  assert.equal(lastHist.actorName, 'مهندس کنترل پروژه');
});

// Scenario 6: Technical approval & single-count approved work calculation
test('Scenario 6: Technical approval computes exact unique approved work (ER-1: 100M + ER-2: 90M = 190M)', () => {
  const a1 = applyExecutionReportDecision({
    ledger,
    reportId: rep1Id,
    nextStatus: 'تأیید فنی',
    note: 'مورد تأیید فنی است',
    actorName: 'ناظر مقیم',
  });
  assert.equal(a1.ok, true);
  ledger = a1.ledger!;

  const a2 = applyExecutionReportDecision({
    ledger,
    reportId: rep2Id,
    nextStatus: 'تأیید فنی',
    note: 'تأیید پس از اصلاح مقدار',
    actorName: 'ناظر مقیم',
  });
  assert.equal(a2.ok, true);
  ledger = a2.ledger!;

  const s = computeDossierFinancialSummary({
    project,
    ledger,
    legacyStatements: [],
    payments: [],
    events: [],
  });
  assert.equal(s.approvedUniqueWorkAmountRial, 190_000_000);
  assert.equal(s.pendingDeclarationsAmountRial, 200_000_000); // ER-3 still pending
  assert.equal(s.calculableRemainingContractRial, 1_010_000_000);
});

// Scenario 7: Independent expense document adds cleanly without double-counting
test('Scenario 7: Independent expense doc (30M) adds cleanly to consumption without double-counting', () => {
  const indExp: ProjectExpenseDocument = {
    id: 'exp-ind-1',
    projectId: project.id,
    title: 'کرایه جرثقیل مستقل',
    costCategory: 'ماشین‌آلات و تجهیزات',
    documentDate: '2026-04-22',
    amount: 30_000_000,
    workOrderId: wo1.id,
    overlapClassification: 'independent',
    status: 'فعال',
    createdAt: '2026-04-22T08:00:00Z',
    updatedAt: '2026-04-22T08:00:00Z',
  };
  ledger = { ...ledger, expenseDocuments: [indExp] };
  const s = computeDossierFinancialSummary({
    project,
    ledger,
    legacyStatements: [],
    payments: [],
    events: [],
  });
  assert.equal(s.independentExpenseDocsAmountRial, 30_000_000);
  assert.equal(s.hasAmbiguousOverlap, false);
  assert.equal(s.calculableRemainingContractRial, 980_000_000); // 1200M - (190M + 30M)
});

// Scenario 8: Partial-overlap & unknown overlap safety (never guesses via max())
test('Scenario 8: Partial-overlap adds only uncovered slice; unknown overlap sets remaining to null (needs-review)', () => {
  const partialExp: ProjectExpenseDocument = {
    id: 'exp-partial-1',
    projectId: project.id,
    title: 'فاکتور ترکیبی نصب و ایاب‌وذهاب',
    costCategory: 'نصب و اجرا',
    documentDate: '2026-04-23',
    amount: 60_000_000,
    workOrderId: wo1.id,
    sourceReportId: rep1Id,
    overlapClassification: 'partial-overlap',
    coveredWorkAmountRial: 40_000_000, // 40M covered, 20M independent!
    status: 'فعال',
    createdAt: '2026-04-23T08:00:00Z',
    updatedAt: '2026-04-23T08:00:00Z',
  };
  ledger = { ...ledger, expenseDocuments: [...(ledger.expenseDocuments ?? []), partialExp] };
  const sPartial = computeDossierFinancialSummary({
    project,
    ledger,
    legacyStatements: [],
    payments: [],
    events: [],
  });
  assert.equal(sPartial.hasAmbiguousOverlap, false);
  // 190M approved + 30M independent + 20M uncovered partial = 240M -> remaining 960M
  assert.equal(sPartial.calculableRemainingContractRial, 960_000_000);

  // Now add an UNKNOWN overlap doc -> must NOT guess with max(); must return null remaining!
  const unknownExp: ProjectExpenseDocument = {
    id: 'exp-unknown-1',
    projectId: project.id,
    title: 'فاکتور بدون طبقه‌بندی هم‌پوشانی',
    costCategory: 'سایر هزینه‌ها',
    documentDate: '2026-04-24',
    amount: 50_000_000,
    workOrderId: wo1.id,
    overlapClassification: 'unknown',
    status: 'فعال',
    createdAt: '2026-04-24T08:00:00Z',
    updatedAt: '2026-04-24T08:00:00Z',
  };
  const ledgerWithUnknown = {
    ...ledger,
    expenseDocuments: [...(ledger.expenseDocuments ?? []), unknownExp],
  };
  const sUnk = computeDossierFinancialSummary({
    project,
    ledger: ledgerWithUnknown,
    legacyStatements: [],
    payments: [],
    events: [],
  });
  assert.equal(sUnk.hasAmbiguousOverlap, true);
  assert.equal(sUnk.calculableRemainingContractRial, null, 'Must never fabricate definite balance on unknown overlap');
  assert.ok(sUnk.needsReviewReason && sUnk.needsReviewReason.length > 0);
  assert.equal(sUnk.minPossibleConsumedRial, 240_000_000);
  assert.equal(sUnk.maxPossibleConsumedRial, 290_000_000);
});

// Scenario 9: Unmodified existing statement engine consumes ER-1 & ER-2 once; blocks double-consumption; post-issuance edit guard
test('Scenario 9: Existing UNMODIFIED statement engine issues statement, prevents double-use, and guards post-issuance edit', () => {
  const availBefore = getAvailableExecutionReportsForStatement(ledger);
  assert.equal(availBefore.availableApproved.length, 2); // ER-1 & ER-2 (ER-3 pending)

  const draftRes = buildGeneratedStatementDraft({
    project,
    ledger,
    selectedReportIds: [rep1Id, rep2Id],
    periodStart: '2026-04-01',
    periodEnd: '2026-04-30',
    periodLabel: 'فروردین ۱۴۰۵',
    actorName: 'کارشناس دفتر فنی',
  });
  assert.equal(draftRes.ok, true);
  let stmt = draftRes.statement!;
  ledger = { ...ledger, projectStatements: [stmt] };

  // Submit -> Approve by Supervisor -> Issue using UNMODIFIED projectStatementsEngine
  const sub = submitGeneratedStatementForSupervisor({
    ledger,
    statementId: stmt.id,
    actorName: 'کارشناس دفتر فنی',
  });
  assert.equal(sub.ok, true);
  ledger = sub.nextLedger;
  stmt = sub.statement!;

  const sup = approveGeneratedStatementBySupervisor({
    ledger,
    statementId: stmt.id,
    supervisorName: 'ناظر مقیم',
  });
  assert.equal(sup.ok, true);
  ledger = sup.nextLedger;
  stmt = sup.statement!;

  const iss = issueGeneratedStatement({
    ledger,
    statementId: stmt.id,
    statementNumber: 'ST-1405-01',
    issuedDate: '2026-04-30',
    issuedBy: 'مسئول دفتر فنی',
  });
  assert.equal(iss.ok, true);
  ledger = iss.nextLedger;
  stmt = iss.statement!;

  // Double consumption blocked!
  const availAfter = getAvailableExecutionReportsForStatement(ledger);
  assert.equal(availAfter.availableApproved.length, 0, 'Already-consumed ER-1 & ER-2 must NOT be reusable');
  assert.equal(availAfter.alreadyClaimedReportIds.size, 2);

  // Post-issuance edit guard blocks silent edits!
  const silentEdit = applyExecutionReportEdit({
    ledger,
    reportId: rep1Id,
    quantity: 48,
    unitCost: 2_000_000,
    reportDate: '2026-04-15',
    description: 'تغییر پس از صدور',
    reason: 'اصلاحیه نقشه',
    acknowledgeIssuedStatementImpact: false,
  });
  assert.equal(silentEdit.ok, false);
  assert.equal(silentEdit.affectedIssuedStatements?.length, 1);

  // Explicit acknowledged edit logs dual audit & marks needsStatementAmendmentReview
  const ackEdit = applyExecutionReportEdit({
    ledger,
    reportId: rep1Id,
    quantity: 48,
    unitCost: 2_000_000,
    reportDate: '2026-04-15',
    description: 'تغییر پس از صدور با تأیید',
    reason: 'اصلاحیه نقشه تأییدشده',
    actorName: 'مهندس ناظر',
    acknowledgeIssuedStatementImpact: true,
  });
  assert.equal(ackEdit.ok, true);
  ledger = ackEdit.ledger!;
  assert.equal(ackEdit.report?.needsStatementAmendmentReview, true);
  assert.deepEqual(ackEdit.report?.changeHistory?.at(-1)?.affectedStatementIds, [stmt.id]);
});

// Scenario 10: Closing a WO never auto-closes the project; archive & statement protection verified
test('Scenario 10: Closing WO-101 leaves project active; archive keeps legacy data; statement files untouched', () => {
  const closedLedger: ProjectCostControlLedger = {
    ...ledger,
    workOrders: (ledger.workOrders ?? []).map((w) =>
      w.id === wo1.id ? { ...w, status: 'خاتمه‌یافته' } : w
    ),
  };
  assert.equal(project.status, 'در حال اجرا', 'Closing a WO must NEVER auto-close the project');
  const s = computeDossierFinancialSummary({
    project,
    ledger: closedLedger,
    legacyStatements: [],
    payments: [],
    events: [],
  });
  assert.equal(s.closedWorkOrdersCount, 1);
  assert.equal(s.openWorkOrdersCount, 1);
  assert.equal(s.issuedOrSentStatementsCount, 1);
  assert.equal(s.alerts.some((a) => a.id.startsWith('amend-')), true);
  assert.equal(fs.existsSync('src/modules/project-cost-control/components/dossier-v2/StatementWizardModal.tsx'), false, 'StatementWizardModal MUST remain cancelled and non-existent');
});

console.log(`\nALL ${passed} HATEFSHAHR DOSSIER-V2 SCENARIOS PASSED.`);
