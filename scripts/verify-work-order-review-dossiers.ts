import assert from 'node:assert/strict';
import {
  computeProjectReviewLedgerRows,
  computeReviewDossierExpenseDocsTotal,
  computeReviewDossierReportedDocsTotal,
  createEmptyCostControlLedger,
  createNewReviewDossier,
  detectDuplicateReviewDocuments,
  evaluateReviewDossierFinalization,
  finalizeReviewDossier,
  nextReviewDossierCaseNumber,
  openReviewDossierAmendment,
  recomputeTechnicalControlAmounts,
  returnReviewDossierToStage,
  validateReviewDocumentTopicAllocations,
} from '../src/modules/project-cost-control/calculations';
import {
  COST_CONTROL_FALLBACK_KEY,
  exportAllCostControlLedgers,
  importAllCostControlLedgers,
  loadProjectCostControlLedger,
  resetCostControlStorageHandle,
  saveProjectCostControlLedger,
} from '../src/modules/project-cost-control/storage';
import {
  CostControlWorkOrder,
  ProjectCostControlLedger,
  ReviewDossierDocument,
} from '../src/modules/project-cost-control/types';

// Minimal isolated in-memory localStorage shim (never touches real user IndexedDB or TF-2026-21)
const memStorage = new Map<string, string>();
(globalThis as unknown as { window?: unknown }).window = {
  localStorage: {
    getItem: (k: string) => memStorage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memStorage.set(k, String(v));
    },
    removeItem: (k: string) => {
      memStorage.delete(k);
    },
    clear: () => {
      memStorage.clear();
    },
  },
  dispatchEvent: () => true,
};

async function run() {
  console.log('Starting Work Order Review Dossier & General Ledger verification (15 scenarios)...');
  resetCostControlStorageHandle();
  memStorage.clear();

  const PROJECT_ID = 'proj_iso_review_test_001';
  const PROJECT_CODE = 'TST-RV-01';
  const PROJECT_TITLE = 'پروژه آزمایشی مستقل رسیدگی کارکرد';

  const wo1: CostControlWorkOrder = {
    id: 'wo_iso_1',
    projectId: PROJECT_ID,
    itemId: 'topic_iso_1',
    letterNumber: 'WO-1405-101',
    internalNumber: 'INT-101',
    title: 'تأمین و نصب تجهیزات روشنایی آزمایشی',
    orderDate: '2026-04-01',
    quantity: 100,
    unit: 'عدد',
    unitCost: 1_000_000,
    occasion: 'فاز آزمایشی',
    freeField1: '',
    freeField2: '',
    executorName: 'پیمانکار الف',
    responsibleName: 'کارشناس فنی تست',
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
  };

  const wo2: CostControlWorkOrder = {
    id: 'wo_iso_2',
    projectId: PROJECT_ID,
    itemId: 'topic_iso_2',
    letterNumber: 'WO-1405-202',
    title: 'عملیات خاکبرداری آزمایشی',
    orderDate: '2026-08-01',
    quantity: 50,
    unit: 'مترمکعب',
    unitCost: 2_000_000,
    occasion: 'فاز دوم آزمایشی',
    freeField1: '',
    freeField2: '',
    executorName: 'پیمانکار ب',
    responsibleName: 'کارشناس فنی دوم',
    createdAt: '2026-08-01T08:00:00.000Z',
    updatedAt: '2026-08-01T08:00:00.000Z',
  };

  let ledger = createEmptyCostControlLedger(PROJECT_ID);
  ledger.workOrders = [wo1, wo2];
  ledger = await saveProjectCostControlLedger(ledger);

  // [1/15] Create new dossier from Project Register
  const caseNo1 = nextReviewDossierCaseNumber(ledger.reviewDossiers ?? [], PROJECT_CODE);
  let dossier1 = createNewReviewDossier({
    id: 'rdos_test_1',
    caseNumber: caseNo1,
    projectId: PROJECT_ID,
    projectTitle: PROJECT_TITLE,
    workOrder: wo1,
    itemId: 'topic_iso_1',
    topicTitle: 'تجهیزات روشنایی',
    contractorName: 'پیمانکار الف',
    responsibleName: 'کارشناس فنی تست',
    createdDate: '2026-04-10',
    periodStart: '2026-04-01',
    periodEnd: '2026-04-30',
    periodLabel: 'فروردین ۱۴۰۵ — نوبت اول',
    description: 'رسیدگی دوره اول دستورکار روشنایی آزمایشی',
    actor: 'کارشناس فنی تست',
  });
  assert.equal(dossier1.caseNumber, 'RD-TST-RV-01-001');
  assert.equal(dossier1.currentStage, 1);
  assert.equal(dossier1.status, 'پیش‌نویس');

  ledger = await saveProjectCostControlLedger({
    ...ledger,
    reviewDossiers: [dossier1],
  });
  console.log('[1/15] Create dossier from Project Register passed.');

  // [2/15] Create second dossier from Work Order Detail view
  const caseNo2 = nextReviewDossierCaseNumber(ledger.reviewDossiers ?? [], PROJECT_CODE);
  let dossier2 = createNewReviewDossier({
    id: 'rdos_test_2',
    caseNumber: caseNo2,
    projectId: PROJECT_ID,
    projectTitle: PROJECT_TITLE,
    workOrder: wo2,
    itemId: 'topic_iso_2',
    topicTitle: 'خاکبرداری',
    contractorName: 'پیمانکار ب',
    responsibleName: 'کارشناس فنی دوم',
    createdDate: '2026-08-15',
    periodStart: '2026-08-01',
    periodEnd: '2026-08-31',
    periodLabel: 'مرداد ۱۴۰۵ — نوبت اول',
    description: 'رسیدگی دوره مرداد دستورکار خاکبرداری',
    actor: 'کارشناس فنی دوم',
  });
  assert.equal(dossier2.caseNumber, 'RD-TST-RV-01-002');
  ledger = await saveProjectCostControlLedger({
    ...ledger,
    reviewDossiers: [dossier1, dossier2],
  });
  console.log('[2/15] Create dossier from Work Order Detail passed.');

  // [3/15] Both paths read from the EXACT SAME stored single source of truth
  const reloaded = await loadProjectCostControlLedger(PROJECT_ID);
  assert.equal((reloaded.reviewDossiers ?? []).length, 2);
  const fromProject = (reloaded.reviewDossiers ?? []).find((d) => d.id === 'rdos_test_1');
  const fromWorkOrder = (reloaded.reviewDossiers ?? []).filter((d) => d.workOrderId === wo1.id);
  assert.equal(fromWorkOrder.length, 1);
  assert.strictEqual(fromProject?.id, fromWorkOrder[0].id);
  assert.equal(fromProject?.caseNumber, fromWorkOrder[0].caseNumber);
  console.log('[3/15] Shared single source of truth verified across both routes.');

  // [4/15] Progressive multi-round execution reports added to same dossier
  const repDoc1: ReviewDossierDocument = {
    id: 'rdoc_rep_1',
    kind: 'گزارش انجام کار',
    title: 'گزارش کار نوبت اول',
    documentNumber: 'REP-1',
    documentDate: '2026-04-12',
    quantity: 20,
    unit: 'عدد',
    amount: 20_000_000,
    sourceRefType: 'manual',
    addedAt: '2026-04-12T10:00:00.000Z',
  };
  const repDoc2: ReviewDossierDocument = {
    id: 'rdoc_rep_2',
    kind: 'گزارش انجام کار',
    title: 'گزارش کار نوبت دوم',
    documentNumber: 'REP-2',
    documentDate: '2026-04-20',
    quantity: 25,
    unit: 'عدد',
    amount: 25_000_000,
    sourceRefType: 'manual',
    addedAt: '2026-04-20T10:00:00.000Z',
  };
  dossier1 = {
    ...dossier1,
    currentStage: 2,
    status: 'در حال رسیدگی',
    documents: [repDoc1, repDoc2],
  };
  const repTotals = computeReviewDossierReportedDocsTotal(dossier1.documents);
  assert.equal(repTotals.count, 2);
  assert.equal(repTotals.totalQuantity, 45);
  assert.equal(repTotals.totalAmount, 45_000_000);
  console.log('[4/15] Multi-round execution reports verified.');

  // [5/15] Progressive multi-round invoices & expense docs
  const inv1: ReviewDossierDocument = {
    id: 'rdoc_inv_1',
    kind: 'فاکتور',
    title: 'فاکتور خرید لامپ نوبت اول',
    documentNumber: 'INV-501',
    documentDate: '2026-04-14',
    amount: 12_000_000,
    sourceRefType: 'manual',
    topicAllocations: [
      { itemId: 'topic_iso_1', percent: 40 },
      { itemId: 'topic_iso_2', percent: 60 },
    ],
    addedAt: '2026-04-14T10:00:00.000Z',
  };
  const inv2: ReviewDossierDocument = {
    id: 'rdoc_inv_2',
    kind: 'سند هزینه',
    title: 'سند هزینه حمل نوبت دوم',
    documentNumber: 'EXP-502',
    documentDate: '2026-04-22',
    amount: 3_000_000,
    sourceRefType: 'manual',
    addedAt: '2026-04-22T10:00:00.000Z',
  };
  // Verify allocation cap validation (40/60 valid, 70/60 rejected!)
  assert.equal(
    validateReviewDocumentTopicAllocations(inv1.topicAllocations, inv1.amount).valid,
    true
  );
  assert.equal(
    validateReviewDocumentTopicAllocations(
      [
        { itemId: 'topic_iso_1', percent: 70 },
        { itemId: 'topic_iso_2', percent: 60 },
      ],
      10_000_000
    ).valid,
    false
  );
  dossier1 = { ...dossier1, documents: [...dossier1.documents, inv1, inv2] };
  assert.equal(computeReviewDossierExpenseDocsTotal(dossier1.documents), 15_000_000);
  console.log('[5/15] Multi-round invoices/expense docs & allocation cap passed.');

  // [6/15] Invoice entered BEFORE progress statement, statement linked later to SAME dossier
  const stDoc: ReviewDossierDocument = {
    id: 'rdoc_st_1',
    kind: 'صورت‌وضعیت',
    title: 'صورت‌وضعیت موقت شماره ۱',
    documentNumber: 'ST-001',
    documentDate: '2026-04-29',
    amount: 40_000_000,
    sourceRefType: 'progress-statement',
    sourceRefId: 'stmt_real_id_1',
    addedAt: '2026-04-29T12:00:00.000Z',
  };
  dossier1 = {
    ...dossier1,
    documents: [...dossier1.documents, stDoc],
    linkedStatementIds: ['stmt_real_id_1'],
  };
  // Expense total must NOT include progress statement amount!
  assert.equal(computeReviewDossierExpenseDocsTotal(dossier1.documents), 15_000_000);
  console.log('[6/15] Invoice before statement & later linkage passed (no mixing).');

  // [7/15] Duplicate detection on existing reference ID, number, and date+amount
  const exactRefDup = detectDuplicateReviewDocuments(dossier1.documents, {
    kind: 'صورت‌وضعیت',
    title: 'صورت‌وضعیت موقت شماره ۱ (دوباره)',
    documentDate: '2026-04-29',
    sourceRefType: 'progress-statement',
    sourceRefId: 'stmt_real_id_1',
  });
  assert.equal(exactRefDup.length, 1);
  assert.equal(exactRefDup[0].severity, 'exact');

  const probDup = detectDuplicateReviewDocuments(dossier1.documents, {
    kind: 'فاکتور',
    title: 'خرید تجهیزات مشابه',
    documentDate: '2026-04-14',
    amount: 12_000_000,
  });
  assert.equal(probDup.length, 1);
  assert.equal(probDup[0].severity, 'probable');
  console.log('[7/15] Exact & probable duplicate document detection passed.');

  // [8/15] Return from Stage 4 to Stage 2 with mandatory reason & history preserved
  dossier1 = { ...dossier1, currentStage: 4, status: 'در انتظار بررسی فنی' };
  const badReturn = returnReviewDossierToStage(dossier1, 2, '   ', 'کارشناس');
  assert.equal(badReturn.ok, false);
  const okReturn = returnReviewDossierToStage(
    dossier1,
    2,
    'نقص پیوست صورت‌جلسه تحویل کالا',
    'مسئول دفتر فنی'
  );
  assert.equal(okReturn.ok, true);
  assert.equal(okReturn.dossier.currentStage, 2);
  assert.equal(okReturn.dossier.status, 'برگشت برای اصلاح');
  assert.equal(okReturn.dossier.documents.length, 5);
  assert.ok(okReturn.dossier.history.some((h) => h.reason?.includes('نقص پیوست')));
  dossier1 = okReturn.dossier;
  console.log('[8/15] Controlled return Stage 4 -> Stage 2 with reason & history passed.');

  // [9/15] Block finalization of incomplete dossier
  const incompleteCheck = evaluateReviewDossierFinalization(dossier1);
  assert.equal(incompleteCheck.canFinalize, false);
  assert.ok(incompleteCheck.blockers.length >= 2);
  const blockedFinal = finalizeReviewDossier(dossier1, 'کارشناس');
  assert.equal(blockedFinal.ok, false);
  console.log('[9/15] Incomplete dossier finalization blocked cleanly.');

  // [10/15] Complete Stage 4/5/6 & explicitly finalize dossier1 (with non-zero payment)
  dossier1 = {
    ...dossier1,
    currentStage: 6,
    status: 'آماده نهایی‌سازی',
    technical: recomputeTechnicalControlAmounts({
      reportedQuantity: 45,
      unit: 'عدد',
      reviewedQuantity: 42,
      acceptedQuantity: 40,
      rejectedQuantity: 2,
      unitRate: 1_000_000,
      computedReportedAmount: 0,
      computedReviewedAmount: 0,
      computedAcceptedAmount: 0,
      technicalOpinion: '۴۰ عدد منطبق با مشخصات فنی تحویل شده و ۲ عدد نیاز به تعویض دارد.',
      reviewedBy: 'کارشناس فنی تست',
    }),
    financial: {
      expenseDocsAmount: 15_000_000,
      reportedWorkAmount: 45_000_000,
      reviewedWorkAmount: 42_000_000,
      submittedStatementAmount: 40_000_000,
      approvedStatementAmount: 38_000_000,
      confirmedPaidAmount: 20_000_000,
      technicalOfficeApproval: 'تأیید‌شده',
      supervisorApproval: 'تأیید‌شده',
      financeApproval: 'در انتظار',
      paymentOrderStatus: 'در دست اقدام',
    },
    finalCheck: {
      documentsComplete: true,
      quantitiesAndAmountsReconciled: true,
      discrepanciesResolved: true,
      discrepancyNotes: 'اختلاف ۲ عدد در بخش مردود ثبت شد.',
      finalTechnicalNote: 'آماده انتقال به دفتر کل.',
      financialReferralStatus: 'آماده ارجاع',
    },
  };
  assert.equal(dossier1.technical.computedReportedAmount, 45_000_000);
  assert.equal(dossier1.technical.computedReviewedAmount, 42_000_000);
  assert.equal(dossier1.technical.computedAcceptedAmount, 40_000_000);

  const finalized1 = finalizeReviewDossier(dossier1, 'کارشناس فنی تست');
  assert.equal(finalized1.ok, true);
  assert.equal(finalized1.alreadyFinalized, false);
  assert.equal(finalized1.dossier.currentStage, 7);
  assert.equal(finalized1.dossier.status, 'نهایی‌شده');
  assert.ok(finalized1.dossier.ledgerTransfer?.transferId);
  dossier1 = finalized1.dossier;
  console.log('[10/15] Complete dossier finalization & ledger transfer passed.');

  // [11/15] Re-running finalization is IDEMPOTENT (zero double-counting!)
  const reFinal = finalizeReviewDossier(dossier1, 'کارشناس فنی تست');
  assert.equal(reFinal.ok, true);
  assert.equal(reFinal.alreadyFinalized, true);
  assert.equal(
    reFinal.dossier.ledgerTransfer?.transferId,
    dossier1.ledgerTransfer?.transferId
  );
  // Even if duplicated in input array, ledger deduplicates by dossier.id!
  const dupLedgerCheck = computeProjectReviewLedgerRows(PROJECT_ID, [dossier1, dossier1]);
  assert.equal(dupLedgerCheck.totalRows, 1);
  assert.equal(dupLedgerCheck.totalApprovedStatementAmount, 38_000_000);
  console.log('[11/15] Idempotent re-finalization & zero double-counting passed.');

  // [12/15] Finalized dossier with confirmedPaidAmount === 0
  dossier2 = {
    ...dossier2,
    currentStage: 6,
    status: 'آماده نهایی‌سازی',
    documents: [
      {
        id: 'rdoc_d2_1',
        kind: 'گزارش انجام کار',
        title: 'گزارش خاکبرداری دوره مرداد',
        documentDate: '2026-08-25',
        quantity: 20,
        unit: 'مترمکعب',
        amount: 40_000_000,
        addedAt: '2026-08-25T10:00:00.000Z',
      },
    ],
    technical: recomputeTechnicalControlAmounts({
      reportedQuantity: 20,
      unit: 'مترمکعب',
      reviewedQuantity: 20,
      acceptedQuantity: 20,
      rejectedQuantity: 0,
      unitRate: 2_000_000,
      computedReportedAmount: 0,
      computedReviewedAmount: 0,
      computedAcceptedAmount: 0,
      technicalOpinion: 'خاکبرداری کامل و منطبق با تراز انجام شده است.',
    }),
    financial: {
      expenseDocsAmount: 5_000_000,
      reportedWorkAmount: 40_000_000,
      reviewedWorkAmount: 40_000_000,
      submittedStatementAmount: 35_000_000,
      approvedStatementAmount: 35_000_000,
      confirmedPaidAmount: 0, // Zero payment MUST be allowed!
      technicalOfficeApproval: 'تأیید‌شده',
      supervisorApproval: 'در انتظار',
      financeApproval: 'ثبت‌نشده',
      paymentOrderStatus: 'صادرنشده',
    },
    finalCheck: {
      documentsComplete: true,
      quantitiesAndAmountsReconciled: true,
      discrepanciesResolved: true,
      discrepancyNotes: 'بدون مغایرت.',
      finalTechnicalNote: 'تأیید فنی بدون پرداخت قطعی.',
      financialReferralStatus: 'ارجاع‌نشده',
    },
  };
  const finalized2 = finalizeReviewDossier(dossier2, 'کارشناس فنی دوم');
  assert.equal(finalized2.ok, true);
  assert.equal(finalized2.dossier.ledgerTransfer?.confirmedPaidAmount, 0);
  dossier2 = finalized2.dossier;
  console.log('[12/15] Finalized dossier with zero confirmed payment passed.');

  // Save both finalized dossiers
  ledger = await saveProjectCostControlLedger({
    ...ledger,
    reviewDossiers: [dossier1, dossier2],
  });

  // [13/15] General Ledger accuracy, unit isolation & period filters
  const draftOnly: typeof dossier1 = {
    ...createNewReviewDossier({
      id: 'rdos_draft_excluded',
      caseNumber: 'RD-TST-RV-01-003',
      projectId: PROJECT_ID,
      projectTitle: PROJECT_TITLE,
      workOrder: wo1,
      createdDate: '2026-09-01',
      periodLabel: 'پیش‌نویس شهریور',
      description: 'نباید در دفتر کل بیاید',
    }),
  };
  const allRows = computeProjectReviewLedgerRows(PROJECT_ID, [dossier1, dossier2, draftOnly], {
    preset: 'all',
  });
  assert.equal(allRows.totalRows, 2); // Draft strictly excluded!
  assert.equal(allRows.totalExpenseDocsAmount, 20_000_000);
  assert.equal(allRows.totalReportedWorkAmount, 85_000_000);
  assert.equal(allRows.totalReviewedWorkAmount, 82_000_000);
  assert.equal(allRows.totalSubmittedStatementAmount, 75_000_000);
  assert.equal(allRows.totalApprovedStatementAmount, 73_000_000);
  assert.equal(allRows.totalConfirmedPaidAmount, 20_000_000);
  // Heterogeneous units ('عدد' and 'مترمکعب') MUST NOT be mixed!
  assert.equal(allRows.quantityByUnit.length, 2);

  const q1Rows = computeProjectReviewLedgerRows(PROJECT_ID, [dossier1, dossier2], {
    preset: 'quarterly',
    jalaliYear: '1405',
    jalaliQuarter: 1,
  });
  assert.equal(q1Rows.totalRows, 1);
  assert.equal(q1Rows.rows[0].caseNumber, 'RD-TST-RV-01-001');

  const h1Rows = computeProjectReviewLedgerRows(PROJECT_ID, [dossier1, dossier2], {
    preset: 'semi-annual',
    jalaliYear: '1405',
    jalaliHalf: 1,
  });
  assert.equal(h1Rows.totalRows, 2);

  const customRows = computeProjectReviewLedgerRows(PROJECT_ID, [dossier1, dossier2], {
    preset: 'custom',
    fromDate: '2026-07-01',
    toDate: '2026-09-30',
  });
  assert.equal(customRows.totalRows, 1);
  assert.equal(customRows.rows[0].caseNumber, 'RD-TST-RV-01-002');
  console.log('[13/15] General Ledger sums, unit isolation & period filters passed.');

  // [14/15] Full Backup & Restore round-trip (JSON export -> clear -> restore)
  const exported = await exportAllCostControlLedgers();
  assert.equal(exported.length, 1);
  assert.equal((exported[0].reviewDossiers ?? []).length, 2);
  const backupJson = JSON.stringify(exported);

  memStorage.delete(COST_CONTROL_FALLBACK_KEY);
  const afterClear = await loadProjectCostControlLedger(PROJECT_ID);
  assert.equal((afterClear.reviewDossiers ?? []).length, 0);

  const restoredParsed = JSON.parse(backupJson) as ProjectCostControlLedger[];
  await importAllCostControlLedgers(restoredParsed, 'replace');
  const afterRestore = await loadProjectCostControlLedger(PROJECT_ID);
  assert.equal((afterRestore.reviewDossiers ?? []).length, 2);
  assert.equal(
    afterRestore.reviewDossiers?.[0].ledgerTransfer?.transferId,
    dossier1.ledgerTransfer?.transferId
  );
  assert.equal(afterRestore.reviewDossiers?.[0].documents.length, 5);
  console.log('[14/15] Backup & Restore round-trip passed.');

  // [15/15] Legacy ledger compatibility (no reviewDossiers field) + Controlled Amendment preserving history
  const legacyRaw = {
    id: 'proj_legacy_no_review',
    projectId: 'proj_legacy_no_review',
    schemaVersion: 1,
    items: [],
    workOrders: [],
    updatedAt: '2025-10-01T00:00:00.000Z',
  } as unknown as ProjectCostControlLedger;
  await importAllCostControlLedgers([legacyRaw], 'merge');
  const legacyLoaded = await loadProjectCostControlLedger('proj_legacy_no_review');
  assert.deepEqual(legacyLoaded.reviewDossiers, []);

  // Controlled amendment keeps previous transfer snapshot intact!
  const amendRes = openReviewDossierAmendment(
    dossier1,
    'تعدیل مبلغ صورت‌وضعیت تأییدشده طبق مصوبه جدید',
    'مدیر دفتر فنی'
  );
  assert.equal(amendRes.ok, true);
  assert.equal(amendRes.dossier.revision, 2);
  assert.equal(amendRes.dossier.isAmendmentOpen, true);
  assert.equal((amendRes.dossier.previousTransfers ?? []).length, 1);
  assert.equal(
    amendRes.dossier.previousTransfers?.[0].transferId,
    dossier1.ledgerTransfer?.transferId
  );
  console.log('[15/15] Legacy compatibility & controlled amendment history preservation passed.');

  console.log('ALL WORK ORDER REVIEW DOSSIER & LEDGER CHECKS PASSED (15/15).');
}

run().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
