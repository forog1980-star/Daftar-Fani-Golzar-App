import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  PageOrientation,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import JSZip from 'jszip';
import { ProgressStatement, StatementSignatoryDefaults } from '../types';
import { sanitizeExportFileName } from './exportEngine';
import {
  formatAmount,
  formatJalaliDate,
  sanitizeCsvOrXml,
  splitRtlTextWithLtrTokens,
  toPersianDigits,
} from './format';
import {
  numberToPersianWords,
  resolveStatementSignatories,
} from './officialStatementForm';
import {
  buildOfficialStatementPdfBlobFromModel,
  triggerImmediateIframePrint,
} from './pdfExporter';
import { detectRuntimePlatform, saveBinaryFile, SaveFileOutcome } from './platformBridge';
import { calculateStatementFinancials } from './statementCalculations';

const BZAR_FONT = 'B Zar';
const INK_COLOR = '111827';
const BORDER_COLOR = '1F2937';

// ISO A4 Portrait in twips with balanced compact margins so the 7-box official form fits cleanly on 1 A4 page
const A4_WIDTH_TWIP = 11906;
const A4_HEIGHT_TWIP = 16838;
const MARGIN_TOP_TWIP = 480;
const MARGIN_BOTTOM_TWIP = 460;
const MARGIN_SIDE_TWIP = 650;
const CONTENT_WIDTH_TWIP = A4_WIDTH_TWIP - MARGIN_SIDE_TWIP * 2; // 10606 twips

export interface OfficialStatementPdfModel {
  headerLines: [string, string, string];
  isBlankTemplate: boolean;
  box1RightLines: Array<{ label: string; value: string }>;
  box1LeftLines: Array<{ label: string; value: string }>;
  box2: {
    heading: string;
    body: string;
    signatures: Array<{ role: string; nameLine: string }>; // RTL order: [ناظر, مدیریت اداره گلزار شهدا, رئیس دفتر مدیریت سازمان]
  };
  box3: {
    heading: string;
    greeting: string;
    body: string;
    signatoryTitle: string;
    signatorySub: string;
  };
  box4: {
    heading: string;
    bodyBeforeOptions: string;
    approvedMark: string;
    rejectedMark: string;
    bodyAfterOptions: string;
    signatoryTitle: string;
    signatoryName: string;
  };
  box5: {
    recipients: [string, string];
    body: string;
    signatoryTitle: string;
    signatoryName: string;
  };
  box6: {
    heading: string;
    body: string;
    signatures: Array<{ role: string; nameLine: string }>; // RTL order: [رئیس امور بودجه و اعتبارات, معاون برنامه ریزی و سرمایه انسانی]
  };
  box7: {
    heading: string;
    body: string;
    signatoryTitle: string;
    signatoryName: string;
  };
}

const BLANK_DOTS = '....................';
const WIDE_BLANK_DOTS = '...........................................';

function cleanVal(val: string | undefined | null, fallback = BLANK_DOTS): string {
  const trimmed = String(val ?? '').trim();
  return trimmed ? toPersianDigits(trimmed) : fallback;
}

function fmtMoneyField(amount: number | undefined | null, showZeroAsZero: boolean): string {
  const num = Math.round(Number(amount || 0));
  if (num > 0) return formatAmount(num);
  return showZeroAsZero ? '۰' : BLANK_DOTS;
}

export function buildOfficialStatementPdfModel(
  statement: ProgressStatement,
  defaults?: StatementSignatoryDefaults
): OfficialStatementPdfModel {
  const calc = calculateStatementFinancials(statement);
  const sig = resolveStatementSignatories(statement, defaults);
  const stageMap = new Map((statement.workflowStages ?? []).map((s) => [s.key, s]));

  const hasAnyEnteredValue = Boolean(
    statement.statementNumber?.trim() ||
      statement.projectTitle?.trim() ||
      statement.contractorName?.trim() ||
      statement.contractOrOrderNumber?.trim() ||
      statement.ceoOrderNumber?.trim() ||
      statement.currentStatementAmount > 0 ||
      statement.initialContractAmount > 0
  );

  const workPeriodFromText = statement.workPeriodFrom
    ? formatJalaliDate(statement.workPeriodFrom)
    : '';
  const workPeriodToText = statement.workPeriodTo
    ? formatJalaliDate(statement.workPeriodTo)
    : '';
  const workPeriodDisplay = statement.workPeriodLabel?.trim()
    ? toPersianDigits(statement.workPeriodLabel.trim())
    : workPeriodFromText || workPeriodToText
      ? `${workPeriodFromText || BLANK_DOTS} تا ${workPeriodToText || BLANK_DOTS}`
      : `${BLANK_DOTS} تا ${BLANK_DOTS}`;

  const contractDateDisplay = statement.contractDate
    ? formatJalaliDate(statement.contractDate)
    : BLANK_DOTS;

  const contractAmountDisplay =
    calc.modifiedContractAmount > 0
      ? `${formatAmount(calc.modifiedContractAmount)} ریال`
      : BLANK_DOTS;
  const twentyFivePercentDisplay =
    calc.twentyFivePercentAmount > 0
      ? `${formatAmount(calc.twentyFivePercentAmount)} ریال`
      : BLANK_DOTS;
  const previousTotalDisplay =
    statement.previousStatementsTotal > 0 || hasAnyEnteredValue
      ? `${formatAmount(statement.previousStatementsTotal)} ریال`
      : BLANK_DOTS;
  const currentAmountDisplay =
    statement.currentStatementAmount > 0 || hasAnyEnteredValue
      ? `${formatAmount(statement.currentStatementAmount)} ریال`
      : BLANK_DOTS;
  const cumulativeAmountDisplay =
    calc.cumulativeAmount > 0 || hasAnyEnteredValue
      ? `${formatAmount(calc.cumulativeAmount)} ریال`
      : BLANK_DOTS;

  const currentAmountNumText = fmtMoneyField(statement.currentStatementAmount, hasAnyEnteredValue);
  const vatNumText = fmtMoneyField(calc.effectiveVatAmount, hasAnyEnteredValue);
  const penaltyNumText = fmtMoneyField(calc.effectivePenaltiesAmount, hasAnyEnteredValue);
  const shortfallNumText = fmtMoneyField(calc.effectiveWorkShortfallAmount, hasAnyEnteredValue);

  const currentWordsText =
    statement.amountInWordsManualOverride && statement.currentStatementAmountWords?.trim()
      ? statement.currentStatementAmountWords.trim()
      : statement.currentStatementAmount > 0
        ? numberToPersianWords(statement.currentStatementAmount)
        : statement.currentStatementAmountWords?.trim() || WIDE_BLANK_DOTS;

  const hseFineValue = Math.max(
    0,
    Number(statement.hseFineAmount ?? calc.effectivePenaltiesAmount ?? 0)
  );
  const hseFineText =
    hseFineValue > 0 ? formatAmount(hseFineValue) : hasAnyEnteredValue ? '۰' : BLANK_DOTS;

  const supervisorName = stageMap.get('supervisor')?.responsibleName?.trim() || '';
  const managementName = stageMap.get('management')?.responsibleName?.trim() || '';
  const officeChiefOverride = statement.stageSignatoryOverrides?.officeChiefName?.trim() || '';
  const hseName = stageMap.get('hse')?.responsibleName?.trim() || '';
  const budgetChiefName = stageMap.get('funding')?.responsibleName?.trim() || '';
  const planningDeputyName = statement.stageSignatoryOverrides?.planningDeputyName?.trim() || '';
  const financeDeputyName = stageMap.get('finance_referral')?.responsibleName?.trim() || '';

  return {
    headerLines: [
      'بسمه تعالی',
      'فرم رسیدگی به صورت وضعیت',
      sig.managementManagerTitle || 'مدیریت اداره گلزار شهدا',
    ],
    isBlankTemplate: !hasAnyEnteredValue,
    box1RightLines: [
      {
        label: 'صورت وضعیت شماره:',
        value: statement.statementNumber?.trim()
          ? toPersianDigits(statement.statementNumber.trim())
          : BLANK_DOTS,
      },
      {
        label: 'براساس دستور نامه:',
        value: cleanVal(statement.ceoOrderNumber),
      },
      {
        label: 'نام پروژه:',
        value: cleanVal(statement.projectTitle),
      },
      {
        label: 'پیمانکار:',
        value: cleanVal(statement.contractorName),
      },
      {
        label: 'شماره قرارداد:',
        value: cleanVal(statement.contractOrOrderNumber),
      },
      {
        label: 'دوره کارکرد:',
        value: workPeriodDisplay,
      },
    ],
    box1LeftLines: [
      {
        label: 'تاریخ قرارداد:',
        value: contractDateDisplay,
      },
      {
        label: 'مبلغ قرارداد:',
        value: contractAmountDisplay,
      },
      {
        label: 'مبلغ ۲۵٪ افزایش قرارداد:',
        value: twentyFivePercentDisplay,
      },
      {
        label: 'مبلغ صورت وضعیت تجمعی قبل:',
        value: previousTotalDisplay,
      },
      {
        label: 'مبلغ صورت وضعیت ارائه شده فعلی ( دوره ):',
        value: currentAmountDisplay,
      },
      {
        label: 'مبلغ صورت وضعیت تجمعی:',
        value: cumulativeAmountDisplay,
      },
    ],
    box2: {
      heading: sig.officeChiefTitle || 'رئیس دفتر مدیریت سازمان',
      body: `با توجه به بررسی بعمل آمده در خصوص صورت وضعیت پیوست پرداخت مبلغ ${currentAmountNumText} ریال به‌علاوه مبلغ ${vatNumText} ریال ارزش افزوده پس از کسر مبلغ ${penaltyNumText} ریال جریمه و مبلغ ${shortfallNumText} ریال کسر کار مورد تائید می باشد.`,
      signatures: [
        { role: 'ناظر', nameLine: supervisorName || 'اسم و امضاء' },
        {
          role: sig.managementManagerTitle || 'مدیریت اداره گلزار شهدا',
          nameLine: managementName || 'اسم و امضاء',
        },
        {
          role: sig.officeChiefTitle || 'رئیس دفتر مدیریت سازمان',
          nameLine: officeChiefOverride || 'اسم و امضاء',
        },
      ],
    },
    box3: {
      heading: 'مدیر عامل محترم سازمان',
      greeting: 'با سلام و احترام؛',
      body: `به پیوست یک نسخه صورت وضعیت به مبلغ ${currentAmountNumText} ریال به حروف ${currentWordsText} ریال مورد تائید این معاونت می باشد. جهت پرداخت پس از کسر جریمه، کسرکار و کلیه کسورات قانونی، علی الحساب و پیش پرداخت ارسال می گردد، خواهشمند است دستور فرمائید ضمن تعهد اعتبار وفق ضوابط و مقررات اقدام نمایند.`,
      signatoryTitle: 'دفتر مدیریت',
      signatorySub: managementName || 'اسم و امضاء',
    },
    box4: {
      heading: 'مدیرعامل محترم سازمان',
      bodyBeforeOptions:
        'با سلام و احترام عملکرد پیمانکار فوق الذکر به لحاظ رعایت موازین سیستم مدیریت HSE',
      approvedMark: statement.hseApproved === true ? '◉' : '○',
      rejectedMark: statement.hseApproved === false ? '◉' : '○',
      bodyAfterOptions: `و با توجه به ارزیابی و مشکلات موجود مبلغ ${hseFineText} ریال به عنوان جریمه از صورت وضعیت پیمانکار کسر می گردد.`,
      signatoryTitle: sig.hseChiefTitle || 'سرپرست اداره سلامت، ایمنی و محیط زیست',
      signatoryName: hseName || BLANK_DOTS,
    },
    box5: {
      recipients: [
        sig.planningDeputyTitle || 'معاون محترم برنامه ریزی و سرمایه انسانی',
        sig.financeDeputyTitle || 'معاون محترم مالی و اقتصادی',
      ],
      body: 'با عنایت به مراتب فوق الذکر مقتضی است بررسی و اقدام لازم وفق مقررات قانونی معمول گردد.',
      signatoryTitle: sig.ceoRoleTitle || 'مدیرعامل سازمان بهشت زهرا(س)',
      signatoryName: sig.ceoFullName || 'محمد جواد تاجیک',
    },
    box6: {
      heading: sig.financeDeputyTitle || 'معاون محترم مالی و اقتصادی',
      body: `با سلام، احتراماً با عنایت به بررسی بعمل آمده تامین اعتبار صورت وضعیت مذکور از محل کد بودجه ${statement.budgetCode?.trim() || WIDE_BLANK_DOTS} انجام گردید لذا دستور فرمائید اقدام لازم با رعایت ضوابط و مقررات قانونی معمول شود.`,
      signatures: [
        {
          role: sig.budgetChiefTitle || 'رئیس امور بودجه و اعتبارات',
          nameLine: budgetChiefName || BLANK_DOTS,
        },
        {
          role: (sig.planningDeputyTitle || 'معاون برنامه ریزی و سرمایه انسانی').replace(
            'محترم ',
            ''
          ),
          nameLine: planningDeputyName || BLANK_DOTS,
        },
      ],
    },
    box7: {
      heading: sig.accountingOfficerTitle || 'مسئول امور رسیدگی اسناد',
      body: 'مقتضی است وفق مقررات و ضوابط اقدام نمائید.',
      signatoryTitle: (sig.financeDeputyTitle || 'معاون مالی و اقتصادی').replace('محترم ', ''),
      signatoryName: financeDeputyName || BLANK_DOTS,
    },
  };
}

function makeRun(text: string, opts?: { bold?: boolean; size?: number }): TextRun[] {
  return splitRtlTextWithLtrTokens(text).map(
    (seg) =>
      new TextRun({
        text: seg.text,
        font: {
          name: BZAR_FONT,
          cs: BZAR_FONT,
          ascii: BZAR_FONT,
          hAnsi: BZAR_FONT,
          eastAsia: BZAR_FONT,
        },
        bold: opts?.bold ?? false,
        size: opts?.size ?? 20, // 10pt in half-points so 7 boxes fit comfortably on 1 A4 Portrait page
        color: INK_COLOR,
        rightToLeft: !seg.isLtr,
        language: { bidirectional: 'fa-IR' },
      })
  );
}

function makePara(
  runs: Array<TextRun | TextRun[]>,
  opts?: {
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    before?: number;
    after?: number;
    line?: number;
  }
) {
  return new Paragraph({
    bidirectional: true,
    alignment: opts?.align ?? AlignmentType.RIGHT,
    spacing: {
      before: opts?.before ?? 15,
      after: opts?.after ?? 20,
      line: opts?.line ?? 240,
    },
    children: runs.flat(),
  });
}

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

// Universal Visual-RTL horizontal signatory strip inside a box:
// Places columns in Left-to-Right order (so reversing RTL array puts first logical item on far right).
function buildSignatureStripTable(
  rtlItems: Array<{ role: string; nameLine: string }>,
  totalWidth = CONTENT_WIDTH_TWIP - 240
): Table {
  const visualItems = [...rtlItems].reverse();
  const colW = Math.floor(totalWidth / visualItems.length);
  const widths = visualItems.map((_, idx) =>
    idx === 0 ? totalWidth - colW * (visualItems.length - 1) : colW
  );

  return new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: widths,
    width: { size: totalWidth, type: WidthType.DXA },
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: visualItems.map(
          (item, idx) =>
            new TableCell({
              width: { size: widths[idx], type: WidthType.DXA },
              margins: { top: 20, bottom: 10, left: 40, right: 40 },
              children: [
                makePara([makeRun(item.role, { bold: true, size: 19 })], {
                  align: AlignmentType.CENTER,
                  before: 10,
                  after: 15,
                }),
                makePara([makeRun(item.nameLine, { size: 19 })], {
                  align: AlignmentType.CENTER,
                  before: 0,
                  after: 10,
                }),
              ],
            })
        ),
      }),
    ],
  });
}

// Left-positioned signature block matching PDF boxes 3, 4, 5, 7 (empty spacer on right half, centered sig on left half)
function buildLeftSignatureBlock(
  role: string,
  nameLine: string,
  totalWidth = CONTENT_WIDTH_TWIP - 240
): Table {
  const leftW = Math.round(totalWidth * 0.44);
  const rightW = totalWidth - leftW;
  return new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: [leftW, rightW], // Visual order: Left cell first, Right spacer second
    width: { size: totalWidth, type: WidthType.DXA },
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: leftW, type: WidthType.DXA },
            margins: { top: 20, bottom: 10, left: 20, right: 20 },
            children: [
              makePara([makeRun(role, { bold: true, size: 19 })], {
                align: AlignmentType.CENTER,
                before: 10,
                after: 15,
              }),
              makePara([makeRun(nameLine, { size: 19 })], {
                align: AlignmentType.CENTER,
                before: 0,
                after: 10,
              }),
            ],
          }),
          new TableCell({
            width: { size: rightW, type: WidthType.DXA },
            children: [makePara([makeRun('')], { before: 0, after: 0 })],
          }),
        ],
      }),
    ],
  });
}

async function enforcePdfReplicaRtlXml(blob: Blob): Promise<Blob> {
  const zip = await JSZip.loadAsync(blob);

  const docXmlFile = zip.file('word/document.xml');
  if (docXmlFile) {
    let docXml = await docXmlFile.async('string');
    if (docXml.includes('<w:sectPr>') && !docXml.includes('<w:sectPr><w:bidi/>')) {
      docXml = docXml.replace('<w:sectPr>', '<w:sectPr><w:bidi/>');
    }
    docXml = docXml.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, (pPr) => {
      let next = pPr;
      if (!next.includes('<w:bidi/>') && !next.includes('<w:bidi ')) {
        next = next.replace('<w:pPr>', '<w:pPr><w:bidi/>');
      }
      // Preserve explicit CENTER / LEFT alignment on headers and signatures; default RIGHT
      if (!next.includes('<w:jc ')) {
        next = next.replace('</w:pPr>', '<w:jc w:val="right"/></w:pPr>');
      }
      return next;
    });
    zip.file('word/document.xml', docXml);
  }

  const stylesXmlFile = zip.file('word/styles.xml');
  if (stylesXmlFile) {
    let stylesXml = await stylesXmlFile.async('string');
    if (stylesXml.includes('<w:pPrDefault><w:pPr>')) {
      stylesXml = stylesXml.replace(
        /<w:pPrDefault><w:pPr>[\s\S]*?<\/w:pPr><\/w:pPrDefault>/,
        (blk) => {
          let next = blk;
          if (!next.includes('<w:bidi/>')) next = next.replace('<w:pPr>', '<w:pPr><w:bidi/>');
          if (!next.includes('<w:jc ')) next = next.replace('</w:pPr>', '<w:jc w:val="right"/></w:pPr>');
          return next;
        }
      );
    } else if (stylesXml.includes('<w:pPrDefault/>')) {
      stylesXml = stylesXml.replace(
        '<w:pPrDefault/>',
        '<w:pPrDefault><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr></w:pPrDefault>'
      );
    }
    zip.file('word/styles.xml', stylesXml);
  }

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export async function buildOfficialStatementWordBlob(
  statement: ProgressStatement,
  defaults?: StatementSignatoryDefaults
): Promise<Blob> {
  const model = buildOfficialStatementPdfModel(statement, defaults);
  const halfW = Math.floor(CONTENT_WIDTH_TWIP / 2);
  const innerW = CONTENT_WIDTH_TWIP - 240;

  // Box 1 internal 2-column borderless table (Visual order: Left column first, Right column second!)
  const box1Table = new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: [halfW - 120, CONTENT_WIDTH_TWIP - (halfW - 120) - 240],
    width: { size: innerW, type: WidthType.DXA },
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: halfW - 120, type: WidthType.DXA },
            margins: { top: 20, bottom: 20, left: 40, right: 60 },
            children: model.box1LeftLines.map((line) =>
              makePara(
                [
                  makeRun(`${line.label} `, { bold: true, size: 19 }),
                  makeRun(line.value, { size: 19 }),
                ],
                { before: 15, after: 20, line: 230 }
              )
            ),
          }),
          new TableCell({
            width: { size: CONTENT_WIDTH_TWIP - (halfW - 120) - 240, type: WidthType.DXA },
            margins: { top: 20, bottom: 20, left: 60, right: 40 },
            children: model.box1RightLines.map((line) =>
              makePara(
                [
                  makeRun(`${line.label} `, { bold: true, size: 19 }),
                  makeRun(line.value, { size: 19 }),
                ],
                { before: 15, after: 20, line: 230 }
              )
            ),
          }),
        ],
      }),
    ],
  });

  const makeBoxRow = (children: Array<Paragraph | Table>) =>
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: CONTENT_WIDTH_TWIP, type: WidthType.DXA },
          margins: { top: 70, bottom: 70, left: 120, right: 120 },
          children,
        }),
      ],
    });

  const mainFrameTable = new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: [CONTENT_WIDTH_TWIP],
    width: { size: CONTENT_WIDTH_TWIP, type: WidthType.DXA },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 8, color: BORDER_COLOR },
      bottom: { style: BorderStyle.SINGLE, size: 8, color: BORDER_COLOR },
      left: { style: BorderStyle.SINGLE, size: 8, color: BORDER_COLOR },
      right: { style: BorderStyle.SINGLE, size: 8, color: BORDER_COLOR },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 6, color: BORDER_COLOR },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    rows: [
      // Box 1
      makeBoxRow([box1Table]),
      // Box 2
      makeBoxRow([
        makePara([makeRun(model.box2.heading, { bold: true, size: 20 })], { before: 10, after: 20 }),
        makePara([makeRun(model.box2.body, { size: 19 })], { before: 10, after: 45, line: 240 }),
        buildSignatureStripTable(model.box2.signatures, innerW),
      ]),
      // Box 3
      makeBoxRow([
        makePara([makeRun(model.box3.heading, { bold: true, size: 20 })], { before: 10, after: 15 }),
        makePara([makeRun(model.box3.greeting, { size: 19 })], { before: 5, after: 15 }),
        makePara([makeRun(model.box3.body, { size: 19 })], { before: 5, after: 35, line: 240 }),
        buildLeftSignatureBlock(model.box3.signatoryTitle, model.box3.signatorySub, innerW),
      ]),
      // Box 4 (HSE)
      makeBoxRow([
        makePara([makeRun(model.box4.heading, { bold: true, size: 20 })], { before: 10, after: 15 }),
        makePara(
          [
            makeRun(
              `${model.box4.bodyBeforeOptions}  مورد تائید می باشد ${model.box4.approvedMark}   مورد تائید نمی باشد ${model.box4.rejectedMark}  ${model.box4.bodyAfterOptions}`,
              { size: 19 }
            ),
          ],
          { before: 5, after: 35, line: 240 }
        ),
        buildLeftSignatureBlock(model.box4.signatoryTitle, model.box4.signatoryName, innerW),
      ]),
      // Box 5 (CEO Referral)
      makeBoxRow([
        makePara([makeRun(model.box5.recipients[0], { bold: true, size: 20 })], {
          before: 10,
          after: 10,
        }),
        makePara([makeRun(model.box5.recipients[1], { bold: true, size: 20 })], {
          before: 0,
          after: 20,
        }),
        makePara([makeRun(model.box5.body, { size: 19 })], { before: 5, after: 35 }),
        buildLeftSignatureBlock(model.box5.signatoryTitle, model.box5.signatoryName, innerW),
      ]),
      // Box 6 (Funding / Budget Code)
      makeBoxRow([
        makePara([makeRun(model.box6.heading, { bold: true, size: 20 })], { before: 10, after: 15 }),
        makePara([makeRun(model.box6.body, { size: 19 })], { before: 5, after: 40, line: 240 }),
        buildSignatureStripTable(model.box6.signatures, innerW),
      ]),
      // Box 7 (Accounting Officer)
      makeBoxRow([
        makePara([makeRun(model.box7.heading, { bold: true, size: 20 })], { before: 10, after: 15 }),
        makePara([makeRun(model.box7.body, { size: 19 })], { before: 5, after: 35 }),
        buildLeftSignatureBlock(model.box7.signatoryTitle, model.box7.signatoryName, innerW),
      ]),
    ],
  });

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: {
              name: BZAR_FONT,
              cs: BZAR_FONT,
              ascii: BZAR_FONT,
              hAnsi: BZAR_FONT,
              eastAsia: BZAR_FONT,
            },
            size: 20,
            color: INK_COLOR,
            rightToLeft: true,
            language: { bidirectional: 'fa-IR' },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_WIDTH_TWIP,
              height: A4_HEIGHT_TWIP,
              orientation: PageOrientation.PORTRAIT,
            },
            margin: {
              top: MARGIN_TOP_TWIP,
              bottom: MARGIN_BOTTOM_TWIP,
              left: MARGIN_SIDE_TWIP,
              right: MARGIN_SIDE_TWIP,
            },
          },
        },
        children: [
          makePara([makeRun(model.headerLines[0], { bold: true, size: 22 })], {
            align: AlignmentType.CENTER,
            before: 0,
            after: 20,
          }),
          makePara([makeRun(model.headerLines[1], { bold: true, size: 24 })], {
            align: AlignmentType.CENTER,
            before: 0,
            after: 20,
          }),
          makePara([makeRun(model.headerLines[2], { bold: true, size: 21 })], {
            align: AlignmentType.CENTER,
            before: 0,
            after: 80,
          }),
          mainFrameTable,
        ],
      },
    ],
  });

  const rawBlob = await Packer.toBlob(doc);
  return enforcePdfReplicaRtlXml(rawBlob);
}

export async function exportOfficialStatementWordDocx(
  statement: ProgressStatement,
  fileName: string,
  defaults?: StatementSignatoryDefaults
): Promise<SaveFileOutcome> {
  const blob = await buildOfficialStatementWordBlob(statement, defaults);
  return saveBinaryFile(
    blob,
    sanitizeExportFileName(fileName, '.docx'),
    'exports',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

export function buildOfficialStatementPrintHtml(
  statement: ProgressStatement,
  defaults?: StatementSignatoryDefaults
): string {
  const esc = sanitizeCsvOrXml;
  const model = buildOfficialStatementPdfModel(statement, defaults);

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${esc(model.headerLines[1])}</title>
  <style>
    @page { size: A4 portrait; margin: 9mm 11mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'B Zar', 'BZar', 'Zar', 'Vazirmatn', Tahoma, Arial, sans-serif;
      color: #111827;
      direction: rtl;
      margin: 0;
      padding: 6px;
      background: #FFFFFF;
      font-size: 10pt;
      line-height: 1.55;
    }
    .top-header {
      text-align: center;
      margin-bottom: 6px;
      line-height: 1.45;
    }
    .top-header .line1 { font-size: 11pt; font-weight: bold; }
    .top-header .line2 { font-size: 12pt; font-weight: bold; }
    .top-header .line3 { font-size: 10.5pt; font-weight: bold; }
    .outer-frame {
      border: 1.4px solid #1F2937;
      width: 100%;
    }
    .box {
      border-bottom: 1px solid #1F2937;
      padding: 6px 10px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .box:last-child { border-bottom: none; }
    .box1-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 2px 18px;
      font-size: 9.5pt;
    }
    .kv-line { line-height: 1.55; }
    .kv-label { font-weight: bold; margin-left: 4px; }
    .box-heading { font-weight: bold; font-size: 10pt; margin-bottom: 2px; }
    .box-body { text-align: justify; margin: 2px 0 6px; font-size: 9.5pt; line-height: 1.55; }
    .sig-row-3 {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      text-align: center;
      font-size: 9.5pt;
      margin-top: 8px;
      padding-bottom: 6px;
    }
    .sig-row-2 {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      text-align: center;
      font-size: 9.5pt;
      margin-top: 8px;
      padding-bottom: 6px;
    }
    .sig-left-wrap {
      display: flex;
      justify-content: flex-end;
      margin-top: 6px;
      padding-bottom: 4px;
    }
    .sig-left-box {
      width: 44%;
      text-align: center;
      font-size: 9.5pt;
    }
    .sig-role { font-weight: bold; }
    .sig-name { margin-top: 2px; min-height: 16px; }
    .hse-circle {
      display: inline-block;
      margin: 0 3px;
      font-size: 11pt;
      vertical-align: middle;
    }
    @media print {
      body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="top-header">
    <div class="line1">${esc(model.headerLines[0])}</div>
    <div class="line2">${esc(model.headerLines[1])}</div>
    <div class="line3">${esc(model.headerLines[2])}</div>
  </div>

  <div class="outer-frame">
    <!-- Box 1 -->
    <div class="box">
      <div class="box1-grid">
        <div>
          ${model.box1RightLines
            .map(
              (l) =>
                `<div class="kv-line"><span class="kv-label">${esc(l.label)}</span><span>${esc(l.value)}</span></div>`
            )
            .join('')}
        </div>
        <div>
          ${model.box1LeftLines
            .map(
              (l) =>
                `<div class="kv-line"><span class="kv-label">${esc(l.label)}</span><span>${esc(l.value)}</span></div>`
            )
            .join('')}
        </div>
      </div>
    </div>

    <!-- Box 2 -->
    <div class="box">
      <div class="box-heading">${esc(model.box2.heading)}</div>
      <div class="box-body">${esc(model.box2.body)}</div>
      <div class="sig-row-3">
        ${model.box2.signatures
          .map(
            (s) =>
              `<div><div class="sig-role">${esc(s.role)}</div><div class="sig-name">${esc(s.nameLine)}</div></div>`
          )
          .join('')}
      </div>
    </div>

    <!-- Box 3 -->
    <div class="box">
      <div class="box-heading">${esc(model.box3.heading)}</div>
      <div class="box-body">${esc(model.box3.greeting)}<br/>${esc(model.box3.body)}</div>
      <div class="sig-left-wrap">
        <div class="sig-left-box">
          <div class="sig-role">${esc(model.box3.signatoryTitle)}</div>
          <div class="sig-name">${esc(model.box3.signatorySub)}</div>
        </div>
      </div>
    </div>

    <!-- Box 4 -->
    <div class="box">
      <div class="box-heading">${esc(model.box4.heading)}</div>
      <div class="box-body">
        ${esc(model.box4.bodyBeforeOptions)}
        مورد تائید می باشد <span class="hse-circle">${esc(model.box4.approvedMark)}</span>
        مورد تائید نمی باشد <span class="hse-circle">${esc(model.box4.rejectedMark)}</span>
        ${esc(model.box4.bodyAfterOptions)}
      </div>
      <div class="sig-left-wrap">
        <div class="sig-left-box">
          <div class="sig-role">${esc(model.box4.signatoryTitle)}</div>
          <div class="sig-name">${esc(model.box4.signatoryName)}</div>
        </div>
      </div>
    </div>

    <!-- Box 5 -->
    <div class="box">
      <div class="box-heading">${esc(model.box5.recipients[0])}</div>
      <div class="box-heading">${esc(model.box5.recipients[1])}</div>
      <div class="box-body">${esc(model.box5.body)}</div>
      <div class="sig-left-wrap">
        <div class="sig-left-box">
          <div class="sig-role">${esc(model.box5.signatoryTitle)}</div>
          <div class="sig-name">${esc(model.box5.signatoryName)}</div>
        </div>
      </div>
    </div>

    <!-- Box 6 -->
    <div class="box">
      <div class="box-heading">${esc(model.box6.heading)}</div>
      <div class="box-body">${esc(model.box6.body)}</div>
      <div class="sig-row-2">
        ${model.box6.signatures
          .map(
            (s) =>
              `<div><div class="sig-role">${esc(s.role)}</div><div class="sig-name">${esc(s.nameLine)}</div></div>`
          )
          .join('')}
      </div>
    </div>

    <!-- Box 7 -->
    <div class="box">
      <div class="box-heading">${esc(model.box7.heading)}</div>
      <div class="box-body">${esc(model.box7.body)}</div>
      <div class="sig-left-wrap">
        <div class="sig-left-box">
          <div class="sig-role">${esc(model.box7.signatoryTitle)}</div>
          <div class="sig-name">${esc(model.box7.signatoryName)}</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export async function printOfficialStatementPdf(
  statement: ProgressStatement,
  defaults?: StatementSignatoryDefaults,
  fileNameHint?: string
): Promise<SaveFileOutcome | void> {
  const html = buildOfficialStatementPrintHtml(statement, defaults);
  if (detectRuntimePlatform() === 'android') {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(fileNameHint || `فرم-صورت-وضعیت-${statement.statementNumber || 'چاپ'}`, '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }

  return triggerImmediateIframePrint(html);
}

export async function exportOfficialStatementPdfFile(
  statement: ProgressStatement,
  fileName?: string,
  defaults?: StatementSignatoryDefaults
): Promise<SaveFileOutcome> {
  const model = buildOfficialStatementPdfModel(statement, defaults);
  const blob = buildOfficialStatementPdfBlobFromModel(model);
  return saveBinaryFile(
    blob,
    sanitizeExportFileName(fileName || `صورت-وضعیت-${statement.statementNumber || 'رسمی'}`, '.pdf'),
    'exports',
    'application/pdf'
  );
}
