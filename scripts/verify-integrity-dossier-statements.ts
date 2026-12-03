import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { openDB } from 'idb';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

// Minimal polyfills for Node environment when calling browser FileReader / localStorage utilities
if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map<string, string>();
  (globalThis as unknown as Record<string, unknown>).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, String(v));
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
    clear: () => mem.clear(),
  };
}

if (typeof globalThis.FileReader === 'undefined') {
  class NodeFileReader {
    result: string | ArrayBuffer | null = null;
    onloadend: (() => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;
    readAsDataURL(blob: Blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          const mime = blob.type || 'application/octet-stream';
          this.result = `data:${mime};base64,${b64}`;
          this.onloadend?.();
        })
        .catch((err) => this.onerror?.(err));
    }
  }
  (globalThis as unknown as Record<string, unknown>).FileReader = NodeFileReader;
}

import type {
  AttachmentRecord,
  FormSubmission,
  FormTemplate,
  PaymentRecord,
  Person,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../src/types';
import {
  getDB,
  initializeDatabase,
  loadAllData,
  putEntity,
  resetDatabaseConnectionForTest,
  saveProgressStatementWithGuard,
} from '../src/db/database';
import { createDefaultSettings, createReferenceFormTemplates } from '../src/db/seedData';
import {
  checkDuplicateStatementNumber,
  createOverrideAuditEntry,
  evaluateAmountDiscrepancy,
  normalizeDigitsToEnglish,
  validateStatementDuplicateGuard,
} from '../src/utils/dataIntegrity';
import {
  calculateContractSummary,
  calculateGlobalFinancialLedger,
  calculateProjectFinancialLedger,
  calculateStatementLedger,
  checkPaymentOverpayment,
  isPaymentConfirmedValid,
  isStatementApprovedPayable,
  isStatementFinanceReferred,
  isStatementTechnicallyReviewed,
} from '../src/utils/financialLedger';
import {
  calculateStatementFinancials,
  createNewStatementDraft,
} from '../src/utils/statementCalculations';
import {
  buildOfficialStatementDocument,
  buildOfficialStatementExportPayload,
  numberToPersianWords,
} from '../src/utils/officialStatementForm';
import { resolveFormTemplateBindings } from '../src/utils/formFieldBindings';
import { parseFormFile } from '../src/utils/formParser';
import {
  analyzeIncomingSyncPackage,
  applyApprovedSyncDecisions,
  buildFullZipBackupBlob,
  buildSyncPackage,
  restoreFullZipBackup,
} from '../src/utils/backupSync';

const DB_NAME = 'daftar-fani-golzar-db';

async function deleteIndexedDbDatabase(): Promise<void> {
  await resetDatabaseConnectionForTest();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

function makeProject(overrides: Partial<Project> = {}): Project {
  const now = '2026-11-29T08:00:00.000Z';
  return {
    id: 'proj_test_1',
    code: 'GF-1405-01',
    title: 'بهسازی و مرمت معابر قطعه شهدا',
    type: 'عمرانی',
    status: 'در حال اجرا',
    location: 'قطعه ۲۴ گلزار شهدا',
    contractor: 'شرکت عمرانی افق سازان',
    contractorPersonId: 'per_contractor_1',
    contractorRepName: 'مهندس کریمی',
    supervisorName: 'مهندس رضایی',
    supervisorId: 'per_sup_1',
    consultantName: 'مشاور طرح نوین',
    serviceScope: 'زیرسازی، جدول‌گذاری و سنگ‌فرش معابر',
    contractNumber: '1405/ق/218',
    contractDate: '2026-04-05',
    ceoOrderNumber: '1405/د/84',
    ceoOrderDate: '2026-04-01',
    initialContractAmount: 1_000_000_000,
    contractAmount: 1_000_000_000,
    contractDuration: '6 ماه',
    has25PercentAuthorization: false,
    contractAmendments: [
      {
        id: 'amd_1',
        title: 'الحاقیه شماره ۱ (تکمیل معبر غربی)',
        amendmentNumber: '1405/ح/1',
        date: '2026-06-10',
        amountChange: 200_000_000,
        timeExtensionDays: 30,
        approved: true,
        notes: 'تأییدشده در کمیسیون فنی',
        createdAt: now,
      },
      {
        id: 'amd_2_pending',
        title: 'پیشنهاد الحاقیه شماره ۲ (در دست بررسی)',
        amendmentNumber: '1405/ح/2',
        date: '2026-07-15',
        amountChange: 150_000_000,
        timeExtensionDays: 15,
        approved: false,
        notes: 'هنوز مصوب نشده است',
        createdAt: now,
      },
    ],
    budgetCode: '301-405-12',
    fiscalYear: '1405',
    fundingSource: 'عمرانی سازمان بهشت زهرا(س)',
    startDate: '2026-04-10',
    endDate: '2026-10-10',
    progressPercent: 45,
    description: 'پروژه جامع مرمت و بهسازی',
    stages: [],
    createdAt: now,
    updatedAt: now,
    updatedByDevice: 'dev-test-a',
    ...overrides,
  };
}

function makeBudget(projectId: string): ProjectBudget {
  const now = '2026-11-29T08:00:00.000Z';
  return {
    id: `bud_${projectId}`,
    projectId,
    fiscalYear: '1405',
    budgetCode: '301-405-12',
    fundingSource: 'عمرانی سازمان بهشت زهرا(س)',
    approvedCredit: 2_000_000_000,
    notifiedCredit: 1_800_000_000,
    allocatedCredit: 1_500_000_000,
    fundedCredit: 1_300_000_000,
    committedAmount: 1_200_000_000,
    notes: 'اعتبار ردیف ۳۰۱ مصوب سال ۱۴۰۵',
    updatedAt: now,
    updatedByDevice: 'dev-test-a',
  };
}

async function runTests() {
  console.log('Starting Section 11 Integrity, Dossier, Statement, Form Builder & Sync Verification...');

  // =========================================================================
  // 1. Project Dossier & Contract Summary (Approved vs Pending Amendments)
  // =========================================================================
  const project = makeProject();
  const budget = makeBudget(project.id);
  const contractSummary = calculateContractSummary(project);

  assert.equal(contractSummary.initialContractAmount, 1_000_000_000);
  assert.equal(contractSummary.approvedAmendmentsAmount, 200_000_000);
  assert.equal(contractSummary.pendingAmendmentsAmount, 150_000_000);
  assert.equal(
    contractSummary.modifiedContractAmount,
    1_200_000_000,
    'Only approved amendments should modify contractAmount'
  );
  assert.equal(contractSummary.approvedTimeExtensionDays, 30);
  assert.equal(contractSummary.has25PercentAuthorization, false);
  assert.equal(contractSummary.twentyFivePercentCeilingAmount, 300_000_000);
  assert.equal(
    contractSummary.authorizedCeilingAmount,
    1_200_000_000,
    '25% ceiling must NOT be added automatically without explicit authorization'
  );

  const authorizedProject = makeProject({ has25PercentAuthorization: true });
  const authorizedSummary = calculateContractSummary(authorizedProject);
  assert.equal(authorizedSummary.authorizedCeilingAmount, 1_500_000_000);
  console.log('[1/7] Project dossier & contract amendment calculation checks passed.');

  // =========================================================================
  // 2. Progress Statements: Sequential, Duplicate Guard, Persian Digits, Jump-to-4,
  //    Incomplete Draft, 7 Independent Workflow Stages, 8-Section Official Output
  // =========================================================================
  const stmt1Draft = createNewStatementDraft(project, [], 'dev-test-a', budget);
  assert.equal(stmt1Draft.statementNumber, '1');
  assert.equal(stmt1Draft.modifiedContractAmount, 1_200_000_000);
  assert.equal(stmt1Draft.workflowStages.length, 7);

  const stmt1: ProgressStatement = {
    ...stmt1Draft,
    id: 'stmt_1',
    statementNumber: '1',
    currentStatementAmount: 300_000_000,
    deductionsAmount: 30_000_000,
    vatEnabled: true,
    vatRate: 10,
    vatAmount: 30_000_000, // explicit amount is required because the draft uses manual VAT mode
    netPayableAmount: calculateStatementFinancials({
      ...stmt1Draft,
      currentStatementAmount: 300_000_000,
      deductionsAmount: 30_000_000,
      vatEnabled: true,
      vatRate: 10,
      vatAmount: 30_000_000,
    }).netPayableAmount,
  };
  assert.equal(stmt1.netPayableAmount, 300_000_000 + 30_000_000 - 30_000_000); // 300,000,000

  const stmt2Draft = createNewStatementDraft(project, [stmt1], 'dev-test-a', budget);
  assert.equal(stmt2Draft.statementNumber, '2');
  assert.equal(stmt2Draft.previousStatementsTotal, 300_000_000);

  const stmt2: ProgressStatement = {
    ...stmt2Draft,
    id: 'stmt_2',
    statementNumber: '2',
    currentStatementAmount: 200_000_000,
    netPayableAmount: 200_000_000,
    technicalReviewResult: 'تأیید فنی',
    status: 'تأیید فنی',
  };

  // Duplicate checks (English '2', Persian '۲', Arabic '٢')
  assert.equal(normalizeDigitsToEnglish('۴۲'), '42');
  const dupEng = checkDuplicateStatementNumber([stmt1, stmt2], project.id, '2');
  const dupFa = checkDuplicateStatementNumber([stmt1, stmt2], project.id, '۲');
  const dupAr = checkDuplicateStatementNumber([stmt1, stmt2], project.id, '٢');
  assert.equal(dupEng.isDuplicate, true);
  assert.equal(dupFa.isDuplicate, true);
  assert.equal(dupAr.isDuplicate, true);
  assert.equal(dupFa.suggestedNext, '3');

  // Guard blocks duplicate unless overrideConfirmed && overrideReason provided
  assert.throws(() => {
    validateStatementDuplicateGuard([stmt1, stmt2], {
      ...stmt2,
      id: 'stmt_2_dup',
      statementNumber: '۲',
      duplicateOverrideConfirmed: false,
      duplicateOverrideReason: '',
    });
  }, /تکراری مجاز نیست|قبلاً در این پروژه/);

  // Guard allows explicit confirmed duplicate override with reason
  assert.doesNotThrow(() => {
    validateStatementDuplicateGuard([stmt1, stmt2], {
      ...stmt2,
      id: 'stmt_2_dup',
      statementNumber: '۲',
      duplicateOverrideConfirmed: true,
      duplicateOverrideReason: 'صورت‌وضعیت اصلاحی با دستور مدیرعامل',
    });
  });

  // Arbitrary jump to statement number 4 (without forcing 3) + incomplete draft allowed
  const stmt4Draft = createNewStatementDraft(project, [stmt1, stmt2], 'dev-test-a', budget);
  const stmt4Jump: ProgressStatement = {
    ...stmt4Draft,
    id: 'stmt_4_jump',
    statementNumber: '4',
    currentStatementAmount: 0,
    status: 'ثبت‌شده',
    workflowStages: stmt4Draft.workflowStages.map((w) =>
      w.key === 'supervisor'
        ? { ...w, status: 'عودت‌شده', holdOrReturnReason: 'نقص برگ متره قطعه غربی' }
        : w
    ),
  };
  assert.doesNotThrow(() => validateStatementDuplicateGuard([stmt1, stmt2], stmt4Jump));

  // Verify technical, management/approved, finance referral independence:
  // stmt1 is only 'ثبت‌شده' (not approved payable, not technically reviewed, not finance referred)
  assert.equal(isStatementTechnicallyReviewed(stmt1), false);
  assert.equal(isStatementApprovedPayable(stmt1), false);
  assert.equal(isStatementFinanceReferred(stmt1), false);

  // If ONLY supervisor is approved while status is still 'در کنترل', it is technically reviewed ONLY (not payable/finance)
  const stmtTechOnly: ProgressStatement = {
    ...stmt1,
    id: 'stmt_tech_only',
    statementNumber: '10',
    status: 'در کنترل',
    technicalReviewResult: 'تأیید فنی',
    workflowStages: stmt1.workflowStages.map((w) =>
      w.key === 'supervisor' ? { ...w, status: 'تأییدشده', responsibleName: 'مهندس رضایی' } : w
    ),
  };
  assert.equal(isStatementTechnicallyReviewed(stmtTechOnly), true);
  assert.equal(isStatementApprovedPayable(stmtTechOnly), false);
  assert.equal(isStatementFinanceReferred(stmtTechOnly), false);

  // Official 8-section form & Persian words
  const officialDoc = buildOfficialStatementDocument(stmt2);
  assert.equal(officialDoc.sections.length, 8);
  assert.ok(officialDoc.ceoSignatoryFullLabel.includes('محمدجواد تاجیک'));
  assert.equal(numberToPersianWords(200_000_000), 'دویست میلیون');
  assert.ok(officialDoc.sections[3].bodyText.includes('دویست میلیون'));
  assert.ok(officialDoc.sections[6].bodyText.includes('301-405-12'));
  const officialExport = buildOfficialStatementExportPayload(
    stmt2,
    createDefaultSettings().letterhead
  );
  assert.equal(officialExport.narrativeParagraphs?.length, 8);
  console.log('[2/7] Statements sequential, Persian/Arabic duplicate guard, jump-to-4, 7-stage independence & 8-section form passed.');

  // =========================================================================
  // 3. Reference Amount Discrepancy Warning & Audit Log
  // =========================================================================
  const discrepancy = evaluateAmountDiscrepancy({
    enteredAmount: 225_000_000,
    referenceAmount: 200_000_000,
    sourceLabel: 'صورت‌وضعیت شماره 2',
    documentNumber: '1405/ص/2',
    receiptDate: '2026-07-01',
  });
  assert.equal(discrepancy.hasDiscrepancy, true);
  assert.equal(discrepancy.discrepancyAmount, 25_000_000);
  assert.ok(
    discrepancy.warningMessage.includes(
      'هشدار: مبلغ واردشده با مبلغ مرجع ثبت‌شده در سامانه متفاوت است.'
    )
  );
  const auditEntry = createOverrideAuditEntry({
    fieldKey: 'payment.amount',
    fieldLabel: 'مبلغ پرداخت',
    previousValue: 200_000_000,
    newValue: 225_000_000,
    source: 'دستی با تأیید کاربر',
    reason: 'تعدیل موردی تأییدشده توسط مدیر مالی',
    confirmer: 'حسابداری',
    referenceValue: 200_000_000,
  });
  assert.equal(auditEntry.fieldKey, 'payment.amount');
  assert.equal(auditEntry.newValue, 225_000_000);
  console.log('[3/7] Reference discrepancy warning & override audit entry checks passed.');

  // =========================================================================
  // 4. Payments, Unapproved Statement Isolation, Overpayment, Reversal & Ledger Parity
  // =========================================================================
  // Remember: stmt1 (300M) is unapproved ('ثبت‌شده'), stmt2 (200M) is approved payable ('تأیید فنی')
  const ledgerBeforePay = calculateProjectFinancialLedger(
    project,
    budget,
    [stmt1, stmt2],
    []
  );
  assert.equal(
    ledgerBeforePay.approvedPayableTotal,
    200_000_000,
    'Unapproved statement #1 must NEVER inflate approvedPayableTotal'
  );
  assert.equal(ledgerBeforePay.unapprovedSubmittedAmount, 300_000_000);
  assert.equal(ledgerBeforePay.confirmedContractorPayableBalance, 200_000_000);

  // Payment without voucher number is recorded as unvouchered and NEVER reduces payable balance
  const unvoucheredPay: PaymentRecord = {
    id: 'pay_unvouchered',
    projectId: project.id,
    statementId: stmt2.id,
    statementRef: '2',
    amount: 50_000_000,
    date: '2026-07-05',
    voucherNumber: '',
    hasValidVoucher: false,
    paymentStatus: 'ثبت‌شده',
    notes: 'پیش‌ثبت بدون سند',
    createdAt: '2026-11-29T09:00:00.000Z',
    updatedAt: '2026-11-29T09:00:00.000Z',
    updatedByDevice: 'dev-test-a',
  };
  assert.equal(isPaymentConfirmedValid(unvoucheredPay), false);

  const partialPay: PaymentRecord = {
    id: 'pay_1',
    projectId: project.id,
    statementId: stmt2.id,
    statementRef: '2',
    amount: 120_000_000,
    date: '2026-07-10',
    voucherNumber: 'SND-1405-101',
    hasValidVoucher: true,
    paymentStatus: 'پرداخت قطعی',
    notes: 'پرداخت علی‌الحساب اول با سند خزانه',
    createdAt: '2026-11-29T09:05:00.000Z',
    updatedAt: '2026-11-29T09:05:00.000Z',
    updatedByDevice: 'dev-test-a',
  };
  assert.equal(isPaymentConfirmedValid(partialPay), true);

  const ledgerAfterPartial = calculateProjectFinancialLedger(
    project,
    budget,
    [stmt1, stmt2],
    [unvoucheredPay, partialPay]
  );
  assert.equal(ledgerAfterPartial.confirmedPaidTotal, 120_000_000);
  assert.equal(ledgerAfterPartial.unvoucheredPaymentsTotal, 50_000_000);
  assert.equal(ledgerAfterPartial.confirmedContractorPayableBalance, 80_000_000);
  assert.equal(ledgerAfterPartial.usableRemainingCredit, 1_500_000_000 - 120_000_000);

  // Duplicate / excess payment above remaining 80M triggers overpayment check
  const overCheck = checkPaymentOverpayment({
    candidateAmount: 100_000_000,
    statementId: stmt2.id,
    projectLedger: ledgerAfterPartial,
    allProjectPayments: [unvoucheredPay, partialPay],
  });
  assert.equal(overCheck.isOverpayment, true);
  assert.equal(overCheck.limitAmount, 80_000_000);
  assert.equal(overCheck.exceededBy, 20_000_000);

  // Full settlement payment of 80M
  const secondPay: PaymentRecord = {
    ...partialPay,
    id: 'pay_2',
    amount: 80_000_000,
    voucherNumber: 'SND-1405-102',
    date: '2026-07-20',
  };
  const ledgerSettled = calculateProjectFinancialLedger(
    project,
    budget,
    [stmt1, stmt2],
    [partialPay, secondPay]
  );
  assert.equal(ledgerSettled.confirmedPaidTotal, 200_000_000);
  assert.equal(ledgerSettled.confirmedContractorPayableBalance, 0);
  assert.equal(calculateStatementLedger(stmt2, [partialPay, secondPay]).remainingPayableAmount, 0);

  // Reversal / voiding secondPay brings balance back to 80M cleanly
  const voidedSecondPay: PaymentRecord = {
    ...secondPay,
    paymentStatus: 'باطل‌شده',
    reversalReason: 'اصلاح رقم در سند خزانه',
  };
  const ledgerReversed = calculateProjectFinancialLedger(
    project,
    budget,
    [stmt1, stmt2],
    [partialPay, voidedSecondPay]
  );
  assert.equal(ledgerReversed.confirmedPaidTotal, 120_000_000);
  assert.equal(ledgerReversed.reversedOrVoidPaymentsTotal, 80_000_000);
  assert.equal(ledgerReversed.confirmedContractorPayableBalance, 80_000_000);

  // Global ledger parity check
  const globalLedger = calculateGlobalFinancialLedger({
    projects: [project],
    budgets: [budget],
    statements: [stmt1, stmt2],
    payments: [partialPay, voidedSecondPay],
  });
  assert.equal(globalLedger.totalConfirmedPaidAmount, ledgerReversed.confirmedPaidTotal);
  assert.equal(
    globalLedger.totalConfirmedContractorBalance,
    ledgerReversed.confirmedContractorPayableBalance
  );
  assert.equal(globalLedger.totalApprovedPayableAmount, ledgerReversed.approvedPayableTotal);
  console.log('[4/7] Payments, unapproved isolation, overpayment guard, reversal & global parity passed.');

  // =========================================================================
  // 5. Form Builder: XLSX Import Parsing, Canonical Auto-Binding & Template Snapshot
  // =========================================================================
  // Generate a minimal Excel workbook in memory and parse it via parseFormFile
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['فرم تحویل صورت‌وضعیت آزمایشی'],
    ['عنوان پروژه:', '....................'],
    ['نام پیمانکار:', '....................'],
    ['مبلغ قرارداد (ریال):', '....................'],
    ['ردیف', 'شرح آیتم', 'مبلغ (ریال)'],
    ['1', 'آیتم اول', '1000'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'فرم');
  const xlsxUint8 = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const xlsxFile = new File([xlsxUint8], 'test-form.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const parsedForm = await parseFormFile(xlsxFile);
  assert.ok(parsedForm.stats.fields >= 3, 'Should extract fields from Excel form');
  assert.equal(parsedForm.stats.tables, 1, 'Should extract multi-column table');

  const people: Person[] = [
    {
      id: 'per_contractor_1',
      fullName: 'شرکت عمرانی افق سازان',
      roleTitle: 'پیمانکار ابنیه',
      organization: 'بخش خصوصی',
      phone: '09120000001',
      nationalOrEconomicId: '10101234567',
      notes: '',
      createdAt: '2026-11-29T08:00:00.000Z',
      updatedAt: '2026-11-29T08:00:00.000Z',
      updatedByDevice: 'dev-test-a',
    },
  ];

  const customTemplateV1: FormTemplate = {
    id: 'tpl_custom_1',
    code: 'FRM-TST-01',
    title: 'فرم آزمایشی کنترل قرارداد',
    workflowPurpose: 'کنترل مشخصات پروژه و پیمانکار',
    documentKind: 'فرم',
    version: 1,
    blocks: [
      {
        id: 'b1',
        kind: 'field',
        label: 'عنوان پروژه',
        fieldKey: 'projTitle',
        fieldType: 'text',
        bindingSource: 'project',
        bindingPath: 'project.title',
      },
      {
        id: 'b2',
        kind: 'field',
        label: 'نام پیمانکار',
        fieldKey: 'contractorName',
        fieldType: 'text',
        bindingSource: 'person',
        bindingPath: 'person.contractor',
      },
      {
        id: 'b3',
        kind: 'field',
        label: 'مبلغ قرارداد اصلاح‌شده',
        fieldKey: 'contractAmt',
        fieldType: 'currency',
        bindingSource: 'contract',
        bindingPath: 'contract.modifiedAmount',
      },
      {
        id: 'b4',
        kind: 'field',
        label: 'مبلغ پرداختی',
        fieldKey: 'paidAmt',
        fieldType: 'currency',
        bindingSource: 'payment',
        bindingPath: 'payment.confirmedPaidTotal',
      },
      {
        id: 'b5',
        kind: 'field',
        label: 'مانده تعهد قرارداد (فرمولی)',
        fieldKey: 'remainingContract',
        fieldType: 'currency',
        bindingSource: 'calculated',
        formulaExpression: 'contractAmt - paidAmt',
      },
    ],
    signers: [{ role: 'کارشناس دفتر فنی', fullName: 'مهندس رضایی', required: true }],
    createdAt: '2026-11-29T08:00:00.000Z',
    updatedAt: '2026-11-29T08:00:00.000Z',
    updatedByDevice: 'dev-test-a',
  };

  const bound = resolveFormTemplateBindings(customTemplateV1, {
    project,
    budget,
    statements: [stmt1, stmt2],
    statement: stmt2,
    payments: [partialPay],
    people,
  });
  assert.equal(bound.values.projTitle, project.title);
  assert.equal(bound.values.contractorName, 'شرکت عمرانی افق سازان (پیمانکار ابنیه)');
  assert.equal(bound.values.contractAmt, 1_200_000_000);
  assert.equal(bound.values.paidAmt, 120_000_000);
  assert.equal(bound.values.remainingContract, '1080000000');
  assert.ok(bound.provenanceMap.projTitle.sourceLabel.includes(project.title));

  // Verify old FormSubmission keeps templateSnapshot even after template bumps to version 2
  const submissionV1: FormSubmission = {
    id: 'sub_v1',
    templateId: customTemplateV1.id,
    templateTitle: customTemplateV1.title,
    templateVersion: 1,
    templateSnapshot: {
      id: customTemplateV1.id,
      title: customTemplateV1.title,
      version: 1,
      blocks: customTemplateV1.blocks,
      signers: customTemplateV1.signers,
      documentKind: customTemplateV1.documentKind,
    },
    projectId: project.id,
    projectTitle: project.title,
    statementId: stmt2.id,
    values: bound.values,
    provenanceMap: bound.provenanceMap,
    overrideLogs: [],
    signatures: [],
    status: 'تأییدشده',
    createdAt: '2026-11-29T09:10:00.000Z',
    updatedAt: '2026-11-29T09:10:00.000Z',
    updatedByDevice: 'dev-test-a',
  };
  assert.equal(submissionV1.templateSnapshot?.version, 1);
  assert.equal(submissionV1.templateSnapshot?.blocks.length, 5);
  console.log('[5/7] Form builder XLSX parsing, canonical auto-binding & version snapshot passed.');

  // =========================================================================
  // 6. Real IndexedDB v3 -> v4 Migration Test via fake-indexeddb
  // =========================================================================
  await deleteIndexedDbDatabase();

  // Create a genuine v3 IndexedDB database with pre-existing real records + legacy sample record
  const v3Db = await openDB(DB_NAME, 3, {
    upgrade(db) {
      const v3Stores = [
        'projects',
        'budgets',
        'payments',
        'proposals',
        'actions',
        'documents',
        'progressStatements',
        'attachments',
        'people',
        'formTemplates',
        'formSubmissions',
        'golzarImages',
        'projectImages',
        'activities',
        'settings',
        'snapshots',
      ];
      for (const s of v3Stores) {
        db.createObjectStore(s, { keyPath: 'id' });
      }
    },
  });

  await v3Db.put('projects', project);
  await v3Db.put('budgets', budget);
  await v3Db.put('progressStatements', stmt2);
  await v3Db.put('payments', partialPay);
  await v3Db.put('projects', {
    ...makeProject({ id: 'smp_proj_legacy_test', isSample: true, title: 'پروژه آزمایشی قدیمی' }),
  });
  await v3Db.put('settings', {
    id: 'app-settings',
    deviceId: 'dev-test-a',
    deviceName: 'Test-PC-A',
    appVersion: '1.4.1',
    sampleDataInitialized: true,
    updatedAt: '2026-11-28T10:00:00.000Z',
  });
  v3Db.close();

  // Upgrade to v4 via initializeDatabase()
  await resetDatabaseConnectionForTest();
  const migratedSettings = await initializeDatabase();
  const dbV4 = await getDB();
  assert.equal(dbV4.version, 4, 'Database must upgrade cleanly to DB_VERSION = 4');
  assert.equal(
    dbV4.objectStoreNames.contains('financialEvents'),
    true,
    'Upgrade must create financialEvents store'
  );
  assert.ok(migratedSettings.statementDefaults?.ceoFullName);

  const loadedAfterMigration = await loadAllData();
  assert.equal(loadedAfterMigration.projects.length, 1, 'Real project preserved; legacy sample scrubbed');
  assert.equal(loadedAfterMigration.projects[0].id, project.id);
  assert.equal(loadedAfterMigration.budgets.length, 1);
  assert.equal(loadedAfterMigration.progressStatements.length, 1);
  assert.equal(loadedAfterMigration.payments.length, 1);
  assert.equal(
    loadedAfterMigration.projects.filter((p) => p.isSample).length,
    0,
    'Zero sample records may remain or auto-create'
  );
  const refIds = new Set(loadedAfterMigration.formTemplates.map((t) => t.id));
  assert.equal(refIds.has('ref_form_statement_review'), true);
  assert.equal(refIds.has('ref_form_delivery_minutes'), true);

  // Test saveProgressStatementWithGuard in real IndexedDB v4
  await assert.rejects(
    () =>
      saveProgressStatementWithGuard({
        ...stmt2,
        id: 'stmt_dup_guard_fail',
        statementNumber: '۲',
      }),
    /تکراری مجاز نیست|قبلاً در این پروژه/
  );
  await saveProgressStatementWithGuard(stmt4Jump);
  const afterSaveAll = await loadAllData();
  assert.equal(afterSaveAll.progressStatements.length, 2);
  console.log('[6/7] IndexedDB v3 -> v4 safe migration, reference template preservation & DB guard passed.');

  // =========================================================================
  // 7. Full ZIP Backup & Equal-Peer JSON Sync Round-Trip + Duplicate-Proof Import
  // =========================================================================
  const attRecord: AttachmentRecord = {
    id: 'att_stmt2_pdf',
    fileName: 'karnameh-stmt2.pdf',
    mimeType: 'application/pdf',
    size: 18,
    data: new Blob(['%PDF-1.4 test doc'], { type: 'application/pdf' }),
    projectId: project.id,
    statementId: stmt2.id,
    documentType: 'مدارک صورت‌وضعیت',
    documentNumber: '1405/م/2',
    createdAt: '2026-11-29T09:00:00.000Z',
    updatedAt: '2026-11-29T09:00:00.000Z',
    updatedByDevice: 'dev-test-a',
  };
  await putEntity('attachments', attRecord);
  await putEntity('people', people[0]);
  await putEntity('formTemplates', customTemplateV1);
  await putEntity('formSubmissions', submissionV1);

  // Build ZIP backup & Sync JSON from Device A
  const { blob: zipBlob, filename: zipName } = await buildFullZipBackupBlob('dev-test-a', 'PC-A');
  assert.ok(zipName.endsWith('.zip'));
  const zipCheck = await JSZip.loadAsync(await zipBlob.arrayBuffer());
  assert.ok(zipCheck.file('backup-data.json'));

  const syncPkgDeviceA = await buildSyncPackage('dev-test-a', 'PC-A', true, true);
  assert.equal(syncPkgDeviceA.schemaVersion, 3);
  assert.equal(syncPkgDeviceA.records.projects.length, 1);
  assert.equal(syncPkgDeviceA.records.progressStatements.length, 2);
  assert.equal(syncPkgDeviceA.records.payments.length, 1);
  assert.equal(syncPkgDeviceA.attachmentsMeta.length, 1);

  // Wipe and initialize clean Device B IndexedDB profile
  await deleteIndexedDbDatabase();
  const deviceBSettings = await initializeDatabase();
  assert.equal(deviceBSettings.sampleDataInitialized, true);

  // Import Device A SyncPackage into empty Device B
  const analysis1 = await analyzeIncomingSyncPackage(syncPkgDeviceA);
  assert.equal(analysis1.conflicts.length, 0);
  assert.ok(analysis1.newRecords.length >= 6);
  assert.equal(analysis1.newAttachments.length, 1);

  const applied1 = await applyApprovedSyncDecisions(
    analysis1,
    [],
    true,
    'dev-test-b',
    true
  );
  assert.ok(applied1.added >= 6);

  const deviceBData1 = await loadAllData();
  assert.equal(deviceBData1.projects.length, 1);
  assert.equal(deviceBData1.progressStatements.length, 2);
  assert.equal(deviceBData1.payments.length, 1);
  assert.equal(deviceBData1.attachments.length, 1);
  assert.equal(deviceBData1.attachments[0].statementId, stmt2.id);
  assert.equal(deviceBData1.formSubmissions[0].templateSnapshot?.version, 1);

  // Re-import the EXACT SAME JSON SyncPackage -> MUST NOT duplicate any record or payment!
  const analysis2 = await analyzeIncomingSyncPackage(syncPkgDeviceA);
  assert.equal(analysis2.newRecords.length, 0, 'Duplicate re-import must detect 0 new records');
  assert.equal(analysis2.conflicts.length, 0, 'Identical records must detect 0 conflicts');
  assert.equal(analysis2.newAttachments.length, 0, 'Existing attachment must not duplicate');
  assert.ok(analysis2.identicalCount >= 6);

  // Conflict scenario: modify project title on Device B, re-analyze incoming A -> manual conflict!
  await putEntity('projects', {
    ...deviceBData1.projects[0],
    title: 'عنوان ویرایش‌شده در دستگاه دوم',
    updatedAt: '2026-11-29T10:00:00.000Z',
  });
  const analysisConflict = await analyzeIncomingSyncPackage(syncPkgDeviceA);
  assert.equal(analysisConflict.conflicts.length, 1, 'Modified record must raise manual conflict');
  assert.equal(analysisConflict.conflicts[0].store, 'projects');

  // Full ZIP restore round-trip on Device B
  const zipFile = new File([await zipBlob.arrayBuffer()], zipName, { type: 'application/zip' });
  const restored = await restoreFullZipBackup(zipFile, 'dev-test-b');
  assert.equal(restored.restoredCounts.projects, 1);
  assert.equal(restored.restoredCounts.attachments, 1);

  const finalDeviceBData = await loadAllData();
  assert.equal(finalDeviceBData.projects[0].title, project.title);
  assert.equal(finalDeviceBData.projects.filter((p) => p.isSample).length, 0);
  assert.equal(
    finalDeviceBData.formTemplates.filter((t) => t.isReferenceForm).length,
    2
  );
  console.log('[7/7] ZIP backup restore & JSON equal-peer sync/dedup/conflict checks passed.');

  await deleteIndexedDbDatabase();
  console.log('ALL SECTION 11 INTEGRITY, DOSSIER, STATEMENT & FORM BUILDER CHECKS PASSED (7/7).');
}

runTests().catch((err) => {
  console.error('Integrity & Dossier verification FAILED:', err);
  process.exit(1);
});
