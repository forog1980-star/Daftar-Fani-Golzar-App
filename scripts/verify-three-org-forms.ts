import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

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

import { initializeDatabase, loadAllData, putEntity } from '../src/db/database';
import { createDefaultSettings } from '../src/db/seedData';
import type { Project } from '../src/types';
import {
  buildOrgBudgetLandscapePrintHtml,
  buildOrgBudgetProposalXlsxBlob,
  buildOrgBudgetTrackingXlsxBlob,
} from '../src/utils/orgBudgetExcelExporter';
import {
  createEmptyBudgetProposalRow,
  createEmptyBudgetProposalSheet,
  createEmptyBudgetTrackingRow,
  createEmptyBudgetTrackingSheet,
  formSubmissionToProposalSheet,
  formSubmissionToTrackingSheet,
  ORG_BUDGET_PROPOSAL_COLUMNS,
  ORG_BUDGET_TRACKING_COLUMNS,
  proposalSheetToFormSubmission,
  trackingSheetToFormSubmission,
} from '../src/utils/orgBudgetForms';
import {
  buildOfficialStatementPdfModel,
  buildOfficialStatementPrintHtml,
  buildOfficialStatementWordBlob,
} from '../src/utils/officialStatementWordExporter';
import {
  buildPdfBytesFromRasterPages,
  PDF_A4_LANDSCAPE_PT,
  PDF_A4_PORTRAIT_PT,
} from '../src/utils/pdfExporter';
import { createNewStatementDraft } from '../src/utils/statementCalculations';

function makeBlankProjectFixture(): Project {
  const now = new Date().toISOString();
  return {
    id: 'proj_test_blank',
    code: '',
    title: '',
    type: 'عمرانی',
    location: '',
    responsibleDepartment: '',
    client: '',
    contractor: '',
    contractNumber: '',
    contractDate: '',
    contractAmount: 0,
    contractDuration: '',
    notificationDate: '',
    ceoOrderNumber: '',
    ceoOrderDate: '',
    ceoOrderNotes: '',
    status: 'شروع‌نشده',
    physicalProgress: 0,
    description: '',
    stages: [],
    createdAt: now,
    updatedAt: now,
    updatedByDevice: 'dev_test',
  };
}

async function main() {
  console.log('=== Verifying Three Organizational Forms (1406 Proposal, 1405 Tracking, Statement PDF-Replica) ===');

  // -------------------------------------------------------------------------
  // 1. Form 1 (20 Columns) Empty Template + OOXML Landscape + Roundtrip
  // -------------------------------------------------------------------------
  const expectedProposalLabels = [
    'پروژه/اقدام سال قبل (جهت اطلاع)',
    'شرح سال قبل (جهت اطلاع)',
    'معاونت/اداره متولی',
    'عنوان پیشنهادی پروژه/اقدام سال جدید',
    'شرح جزئیات سال جدید',
    'اولویت ۱',
    'اولویت ۲',
    'اولویت ۳',
    'واحد سنجش سال قبل',
    'مقدار/حجم سال قبل',
    'واحد سنجش سال جدید',
    'مقدار/حجم سال جدید',
    'سهم بهار',
    'سهم تابستان',
    'سهم پاییز',
    'سهم زمستان',
    'برآورد بودجه سال جدید (میلیون ریال)',
    'کد سال قبل',
    'مستمر',
    'غیرمستمر',
  ];
  assert.equal(ORG_BUDGET_PROPOSAL_COLUMNS.length, 20);
  assert.deepEqual(
    ORG_BUDGET_PROPOSAL_COLUMNS.map((c) => c.label),
    expectedProposalLabels
  );

  const emptyProposalSheet = createEmptyBudgetProposalSheet('۱۴۰۶');
  assert.equal(emptyProposalSheet.rows.length, 0);
  const emptyPropBlob = await buildOrgBudgetProposalXlsxBlob(emptyProposalSheet);
  const emptyPropZip = await JSZip.loadAsync(await emptyPropBlob.arrayBuffer());
  const propWorkbookXml = await emptyPropZip.file('xl/workbook.xml')!.async('string');
  const propSheetXml = await emptyPropZip.file('xl/worksheets/sheet1.xml')!.async('string');

  assert.ok(propWorkbookXml.includes('name="_xlnm.Print_Area"'));
  assert.ok(propWorkbookXml.includes('name="_xlnm.Print_Titles"'));
  assert.ok(propWorkbookXml.includes('$1:$1'));
  assert.ok(propWorkbookXml.includes('$A$1:$T$11'));
  assert.ok(propSheetXml.includes('rightToLeft="1"'));
  assert.ok(propSheetXml.includes('orientation="landscape"'));
  assert.ok(propSheetXml.includes('fitToWidth="1"'));
  assert.ok(propSheetXml.includes('fitToHeight="0"'));
  assert.ok(!propSheetXml.includes('<f>'), 'Proposal XLSX must NOT contain auto-formulas');

  const wbEmptyProp = XLSX.read(await emptyPropBlob.arrayBuffer(), { type: 'array' });
  const wsEmptyProp = wbEmptyProp.Sheets[wbEmptyProp.SheetNames[0]];
  const parsedEmptyPropRows = XLSX.utils.sheet_to_json<string[]>(wsEmptyProp, { header: 1, defval: '' });
  assert.deepEqual(parsedEmptyPropRows[0], expectedProposalLabels);
  for (let r = 1; r < parsedEmptyPropRows.length; r += 1) {
    assert.ok(
      parsedEmptyPropRows[r].every((cell) => cell === ''),
      `Empty proposal template row ${r + 1} must be completely blank`
    );
  }

  const filledProposalSheet = createEmptyBudgetProposalSheet('۱۴۰۶');
  const pRow = createEmptyBudgetProposalRow();
  pRow.proposedTitle = 'بهسازی مسیر شهدای گمنام';
  pRow.prevCode = '0045-21';
  pRow.springShare = '25%';
  pRow.summerShare = 'دستی-بدون فرمول';
  pRow.estimatedBudgetMillionRial = '15000';
  pRow.continuous = true;
  pRow.nonContinuous = false;
  filledProposalSheet.rows.push(pRow);

  const filledPropBlob = await buildOrgBudgetProposalXlsxBlob(filledProposalSheet);
  const wbFilledProp = XLSX.read(await filledPropBlob.arrayBuffer(), { type: 'array' });
  const wsFilledProp = wbFilledProp.Sheets[wbFilledProp.SheetNames[0]];
  assert.equal(wsFilledProp['R2']?.v, '0045-21', 'Code col (R) must preserve leading zero & hyphen');
  assert.equal(wsFilledProp['M2']?.v, '25%', 'Spring share must stay verbatim');
  assert.equal(wsFilledProp['N2']?.v, 'دستی-بدون فرمول');
  assert.equal(wsFilledProp['O2'], undefined, 'Blank autumn share must stay blank');
  assert.equal(wsFilledProp['S2']?.v, '✓', 'Continuous checkbox must show check mark');
  assert.equal(wsFilledProp['T2'], undefined, 'Unchecked nonContinuous must stay blank');

  const propHtml = buildOrgBudgetLandscapePrintHtml({
    title: filledProposalSheet.sheetTitle,
    fiscalYear: filledProposalSheet.fiscalYear,
    columns: ORG_BUDGET_PROPOSAL_COLUMNS,
    rows: [ORG_BUDGET_PROPOSAL_COLUMNS.map((c) => pRow[c.key])],
  });
  assert.ok(propHtml.includes('@page { size: A4 landscape;'));
  assert.ok(propHtml.includes('0045-21'));
  console.log('[1/5] Form 1 (20-col Budget Proposal 1406) XLSX, Landscape print, text code & blank checks passed.');

  // -------------------------------------------------------------------------
  // 2. Form 2 (14 Columns) Empty Template + OOXML Landscape + No-Formula Ratios
  // -------------------------------------------------------------------------
  const expectedTrackingLabels = [
    'کد پروژه',
    'عنوان پروژه‌های دارای تأخیر / شروع‌نشده از منابع عمومی',
    'معاونت',
    'تعداد زیرپروژه',
    'اعتبار ابلاغی',
    'اعتبار تخصیص‌یافته',
    'مبلغ تأمین اعتبار سال جاری',
    'نسبت تأمین اعتبار',
    'پیشرفت فیزیکی',
    'مبلغ صورت‌وضعیت',
    'نسبت ثبت صورت‌وضعیت',
    'هزینه قطعی',
    'نسبت ثبت هزینه',
    'وضعیت',
    'نوع ارتباط',
    'شرکت / شخص / معاونت / قرارداد مرتبط',
  ];
  assert.equal(ORG_BUDGET_TRACKING_COLUMNS.length, 16);
  assert.deepEqual(
    ORG_BUDGET_TRACKING_COLUMNS.map((c) => c.label),
    expectedTrackingLabels
  );

  const emptyTrackingSheet = createEmptyBudgetTrackingSheet('۱۴۰۵');
  assert.equal(emptyTrackingSheet.rows.length, 0);
  const emptyTrackBlob = await buildOrgBudgetTrackingXlsxBlob(emptyTrackingSheet);
  const emptyTrackZip = await JSZip.loadAsync(await emptyTrackBlob.arrayBuffer());
  const trackWorkbookXml = await emptyTrackZip.file('xl/workbook.xml')!.async('string');
  const trackSheetXml = await emptyTrackZip.file('xl/worksheets/sheet1.xml')!.async('string');

  assert.ok(trackWorkbookXml.includes('name="_xlnm.Print_Area"'));
  assert.ok(trackWorkbookXml.includes('$A$1:$P$11'));
  assert.ok(trackWorkbookXml.includes('name="_xlnm.Print_Titles"'));
  assert.ok(trackSheetXml.includes('rightToLeft="1"'));
  assert.ok(trackSheetXml.includes('orientation="landscape"'));
  assert.ok(trackSheetXml.includes('fitToWidth="1"'));
  assert.ok(!trackSheetXml.includes('<f>'), 'Tracking XLSX must NOT contain auto-formulas on ratios');

  const filledTrackSheet = createEmptyBudgetTrackingSheet('۱۴۰۵');
  const tRow = createEmptyBudgetTrackingRow();
  tRow.projectCode = '003040131-21';
  tRow.delayedOrUnstartedTitle = 'بازسازی قطعه شهدا';
  tRow.allocatedCredit = '500000000';
  tRow.fundingRatio = '۶۲٪ دستی';
  tRow.relatedEntityType = 'contract';
  tRow.relatedEntityId = 'project-123';
  tRow.relatedEntityName = '۴۵۶/الف — پروژه نمونه';
  tRow.statementRegistrationRatio = '';
  tRow.costRegistrationRatio = '';
  filledTrackSheet.rows.push(tRow);

  const filledTrackBlob = await buildOrgBudgetTrackingXlsxBlob(filledTrackSheet);
  const wbTrack = XLSX.read(await filledTrackBlob.arrayBuffer(), { type: 'array' });
  const wsTrack = wbTrack.Sheets[wbTrack.SheetNames[0]];
  assert.equal(wsTrack['A2']?.v, '003040131-21');
  assert.equal(wsTrack['H2']?.v, '۶۲٪ دستی');
  assert.equal(wsTrack['O2']?.v, 'قرارداد');
  assert.equal(wsTrack['P2']?.v, '۴۵۶/الف — پروژه نمونه');
  assert.equal(wsTrack['K2'], undefined, 'Blank statement ratio must remain empty (never 0)');
  assert.equal(wsTrack['M2'], undefined, 'Blank cost ratio must remain empty (never 0)');
  console.log('[2/5] Form 2 (14-col Budget Tracking 1405) XLSX, Landscape print, text code & manual ratios passed.');

  // -------------------------------------------------------------------------
  // 3. IndexedDB FormSubmission Roundtrip Persistence
  // -------------------------------------------------------------------------
  await initializeDatabase();
  const propSub = proposalSheetToFormSubmission(filledProposalSheet, 'test_dev');
  const trackSub = trackingSheetToFormSubmission(filledTrackSheet, 'test_dev');
  await putEntity('formSubmissions', propSub);
  await putEntity('formSubmissions', trackSub);
  const loaded = await loadAllData();
  const reloadedProp = formSubmissionToProposalSheet(
    loaded.formSubmissions.find((s) => s.id === propSub.id)!
  );
  const reloadedTrack = formSubmissionToTrackingSheet(
    loaded.formSubmissions.find((s) => s.id === trackSub.id)!
  );
  assert.equal(reloadedProp.rows[0].prevCode, '0045-21');
  assert.equal(reloadedProp.rows[0].continuous, true);
  assert.equal(reloadedProp.rows[0].nonContinuous, false);
  assert.equal(reloadedTrack.rows[0].projectCode, '003040131-21');
  assert.equal(reloadedTrack.rows[0].fundingRatio, '۶۲٪ دستی');
  assert.equal(reloadedTrack.rows[0].relatedEntityType, 'contract');
  assert.equal(reloadedTrack.rows[0].relatedEntityId, 'project-123');
  assert.equal(reloadedTrack.rows[0].relatedEntityName, '۴۵۶/الف — پروژه نمونه');
  assert.equal(reloadedTrack.rows[0].statementRegistrationRatio, '');
  console.log('[3/5] IndexedDB formSubmissions persistence roundtrip passed.');

  // -------------------------------------------------------------------------
  // 4. Form 3: Blank Official Statement Word (.docx) & Print HTML PDF-Replica
  // -------------------------------------------------------------------------
  const settings = createDefaultSettings();
  const blankProject = makeBlankProjectFixture();
  const blankStmt = createNewStatementDraft(blankProject, [], 'dev_test');
  blankStmt.statementNumber = '';

  const blankWordBlob = await buildOfficialStatementWordBlob(blankStmt, settings.statementDefaults);
  const blankDocxZip = await JSZip.loadAsync(await blankWordBlob.arrayBuffer());
  const blankDocXml = await blankDocxZip.file('word/document.xml')!.async('string');

  assert.ok(!blankDocXml.includes('؟؟؟'), 'Word DOCX must NEVER contain ؟؟؟');
  assert.ok(!blankDocXml.includes('ربعلاوه'), 'Word DOCX must NEVER contain typo ربعلاوه');
  assert.ok(blankDocXml.includes('بسمه تعالی'));
  assert.ok(blankDocXml.includes('فرم رسیدگی به صورت وضعیت'));
  assert.ok(blankDocXml.includes('رئیس دفتر مدیریت سازمان'));
  assert.ok(blankDocXml.includes('مدیر عامل محترم سازمان'));
  assert.ok(blankDocXml.includes('HSE'));
  assert.ok(blankDocXml.includes('سرپرست اداره سلامت، ایمنی و محیط زیست'));
  assert.ok(blankDocXml.includes('محمدجواد تاجیک'));
  assert.ok(blankDocXml.includes('رئیس امور بودجه و اعتبارات'));
  assert.ok(blankDocXml.includes('مسئول امور رسیدگی اسناد'));
  assert.ok(blankDocXml.includes('<w:bidi/>'), 'Word DOCX must carry RTL <w:bidi/>');

  // -------------------------------------------------------------------------
  // 5. Filled Official Statement Word (.docx) & HTML Checks
  // -------------------------------------------------------------------------
  const filledStmt = createNewStatementDraft(blankProject, [], 'dev_test');
  filledStmt.projectCode = '0045-21';
  filledStmt.projectTitle = 'بازسازی قطعه ۲۴';
  filledStmt.contractorName = 'شرکت عمرانی نمونه';
  filledStmt.contractOrOrderNumber = '۱۴۰۵/ق/۸۸';
  filledStmt.contractDate = '2026-05-02';
  filledStmt.ceoOrderNumber = '۱۱/۱۲/۲۵۲ الف';
  filledStmt.budgetCode = '00301-405-12';
  filledStmt.statementNumber = '۳';
  filledStmt.initialContractAmount = 500_000_000;
  filledStmt.currentStatementAmount = 120_000_000;
  filledStmt.currentStatementAmountWords = 'یکصد و بیست میلیون (اصلاح دستی)';
  filledStmt.amountInWordsManualOverride = true;
  filledStmt.hseApproved = false;
  filledStmt.hseFineAmount = 5_000_000;
  filledStmt.penaltiesAmount = 5_000_000;

  const filledWordBlob = await buildOfficialStatementWordBlob(filledStmt, settings.statementDefaults);
  const filledDocxZip = await JSZip.loadAsync(await filledWordBlob.arrayBuffer());
  const filledDocXml = await filledDocxZip.file('word/document.xml')!.async('string');

  assert.ok(!filledDocXml.includes('؟؟؟'));
  assert.ok(filledDocXml.includes('۱۱/۱۲/۲۵۲ الف'), 'Composite letter number must be preserved verbatim');
  assert.ok(filledDocXml.includes('00301-405-12'), 'Leading-zero budget code must be preserved verbatim');
  assert.ok(filledDocXml.includes('یکصد و بیست میلیون (اصلاح دستی)'), 'Manual amount-in-words must appear');
  assert.ok(filledDocXml.includes('به‌علاوه'), 'Official statement must use the corrected Persian conjunction');
  assert.ok(!filledDocXml.includes('بعلاوه'), 'Official statement must not retain the old conjunction spelling');

  const printHtml = buildOfficialStatementPrintHtml(filledStmt, settings.statementDefaults);
  assert.ok(printHtml.includes('@page { size: A4 portrait;'));
  assert.ok(printHtml.includes('۱۱/۱۲/۲۵۲ الف'));
  assert.ok(printHtml.includes('00301-405-12'));
  assert.ok(!printHtml.includes('؟؟؟'));
  assert.ok(printHtml.includes('به‌علاوه'));
  assert.ok(!printHtml.includes('بعلاوه'));

  const pdfModel = buildOfficialStatementPdfModel(filledStmt, settings.statementDefaults);
  assert.equal(pdfModel.box4.rejectedMark, '◉');
  assert.equal(pdfModel.box4.approvedMark, '○');

  console.log('[4/6] & [5/6] Official Statement Word (.docx) & Print HTML PDF-replica checks passed.');

  // -------------------------------------------------------------------------
  // 6. Real Binary PDF 1.4 Generator, Portal Modal, Dev SW Disable & Budget Placement
  // -------------------------------------------------------------------------
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdfBytes = buildPdfBytesFromRasterPages([
    {
      jpegBytes: fakeJpeg,
      widthPx: 1684,
      heightPx: 1190,
      pageWidthPt: PDF_A4_LANDSCAPE_PT.width,
      pageHeightPt: PDF_A4_LANDSCAPE_PT.height,
    },
    {
      jpegBytes: fakeJpeg,
      widthPx: 1190,
      heightPx: 1684,
      pageWidthPt: PDF_A4_PORTRAIT_PT.width,
      pageHeightPt: PDF_A4_PORTRAIT_PT.height,
    },
  ]);
  const pdfAscii = Buffer.from(pdfBytes).toString('latin1');
  assert.ok(pdfAscii.startsWith('%PDF-1.4\n'), 'PDF binary must start with %PDF-1.4');
  assert.ok(pdfAscii.includes('/Count 2'), 'PDF catalog must contain 2 pages');
  assert.ok(pdfAscii.includes('/Filter /DCTDecode'), 'PDF must embed DCTDecode raster image pages');
  assert.ok(pdfAscii.includes('/MediaBox [0 0 841.89 595.28]'), 'PDF must support A4 Landscape');
  assert.ok(pdfAscii.includes('/MediaBox [0 0 595.28 841.89]'), 'PDF must support A4 Portrait');
  assert.ok(pdfAscii.endsWith('%%EOF\n'), 'PDF must end with %%EOF');

  const rootDir = path.resolve(import.meta.dirname, '..');
  const viteSrc = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
  assert.ok(
    /devOptions:\s*\{[\s\S]*enabled:\s*false/.test(viteSrc),
    'vite.config.ts must keep devOptions.enabled = false so AI Studio Preview never caches stale SW modules'
  );

  const floatingSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/layout/FloatingWindow.tsx'),
    'utf8'
  );
  assert.ok(
    floatingSrc.includes('createPortal'),
    'FloatingWindow must portal into document.body to avoid transformed container displacement'
  );

  const budgetViewSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/budget/BudgetView.tsx'),
    'utf8'
  );
  const proposalFormBlock = budgetViewSrc.match(
    /\{subTab === 'org-proposal' && \([\s\S]*?<OrgBudgetProposalFormView[\s\S]*?\/>\s*\)\}/
  )?.[0] ?? '';
  const trackingFormBlock = budgetViewSrc.match(
    /\{subTab === 'org-tracking' && \([\s\S]*?<OrgBudgetTrackingFormView[\s\S]*?\/>\s*\)\}/
  )?.[0] ?? '';

  assert.ok(
    budgetViewSrc.includes("handleSelectSubTab('org-proposal')") &&
      budgetViewSrc.includes("handleSelectSubTab('org-tracking')") &&
      proposalFormBlock.includes('onBack=') &&
      /onBack\s*=\s*\{\(\)\s*=>\s*\(onBack\s*\?\s*onBack\(\)\s*:\s*handleSelectSubTab\('proposals'\)\)\}/.test(proposalFormBlock) &&
      trackingFormBlock.includes('onBack=') &&
      /onBack\s*=\s*\{\(\)\s*=>\s*\(onBack\s*\?\s*onBack\(\)\s*:\s*handleSelectSubTab\('credits'\)\)\}/.test(trackingFormBlock),
    'BudgetView must render each organizational form under its matching subtab and provide a working return callback to proposals/credits'
  );

  console.log('[6/6] Binary PDF 1.4, FloatingWindow portal, Vite dev SW off, and Budget tab placement checks passed.');
  const proposalViewSource = fs.readFileSync(path.join(process.cwd(), 'src/components/budget/OrgBudgetProposalFormView.tsx'), 'utf8');
  const trackingViewSource = fs.readFileSync(path.join(process.cwd(), 'src/components/budget/OrgBudgetTrackingFormView.tsx'), 'utf8');
  assert.ok(proposalViewSource.includes('نمایش جدول'), 'Proposal form must expose its official full table view');
  assert.ok(trackingViewSource.includes('نمایش کامل جدول اطلاعات'), 'Tracking form must expose its official full table view');

  // The proposal summary intentionally keeps two concise panels; operational
  // planning and cost analysis open in their own dossier views. Seasonal shares
  // and estimated budget remain available in the row editor, not as card titles.
  assert.ok(
    proposalViewSource.includes('سوابق سال قبل') &&
      proposalViewSource.includes('پیشنهاد سال جدید و اولویت‌ها') &&
      proposalViewSource.includes('برنامه عملیاتی') &&
      proposalViewSource.includes('آنالیز هزینه‌ای و تاریخی') &&
      proposalViewSource.includes('سهم‌های فصلی (۱۳ تا ۱۶)') &&
      proposalViewSource.includes('۱۷. برآورد بودجه سال جدید'),
    'Proposal summary, dossier entry points, seasonal shares, and estimated-budget fields must remain available'
  );

  // Tracking ratios are manually entered in the edit form; they are not a
  // separate summary-card heading and must never be auto-calculated.
  assert.ok(
    trackingViewSource.includes('اعتبارات و تأمین اعتبار') &&
      trackingViewSource.includes('فیلدهای نسبت (۸، ۱۱، ۱۳)') &&
      trackingViewSource.includes('۸. نسبت تأمین اعتبار') &&
      trackingViewSource.includes('۱۱. نسبت ثبت صورت‌وضعیت') &&
      trackingViewSource.includes('۱۳. نسبت ثبت هزینه'),
    'Tracking credit section and all three manually entered ratio fields must remain available'
  );
  console.log('=== ALL THREE ORGANIZATIONAL FORMS & RUNTIME FIXES VERIFIED SUCCESSFULLY ===');
}

main().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
