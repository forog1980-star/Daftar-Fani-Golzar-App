import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import JSZip from 'jszip';
import { LetterheadConfig, ProgressStatement, Project } from '../types';
import { ExportTablePayload, sanitizeExportFileName } from './exportEngine';
import {
  formatAmount,
  formatJalaliDate,
  generateId,
  sanitizeCsvOrXml,
  splitRtlTextWithLtrTokens,
  todayIsoDate,
  toPersianDigits,
} from './format';
import {
  buildPdfBlobFromRasterPages,
  PDF_A4_PORTRAIT_PT,
  triggerImmediateIframePrint,
} from './pdfExporter';
import { detectRuntimePlatform, saveBinaryFile, SaveFileOutcome } from './platformBridge';

export interface CumulativeStatementRow {
  id: string;
  statementLabel: string;
  amount: number;
  submissionDate: string;
}

export interface CumulativeStatementDraft {
  letterNumber: string;
  letterDate: string;
  attachmentText: string;
  recipientName: string;
  subjectProjectName: string;
  subjectExecutor: string;
  orderLetterNumber: string;
  contractNumber: string;
  contractTopic: string;
  executorName: string;
  rows: CumulativeStatementRow[];
  totalOverride?: number | null;
}

export function createBlankCumulativeStatementDraft(): CumulativeStatementDraft {
  return {
    letterNumber: '',
    letterDate: '',
    attachmentText: '',
    recipientName: '',
    subjectProjectName: '',
    subjectExecutor: '',
    orderLetterNumber: '',
    contractNumber: '',
    contractTopic: '',
    executorName: '',
    rows: [
      { id: generateId('crow'), statementLabel: 'صورت وضعیت ۱', amount: 0, submissionDate: '' },
      { id: generateId('crow'), statementLabel: 'صورت وضعیت ۲', amount: 0, submissionDate: '' },
      { id: generateId('crow'), statementLabel: 'صورت وضعیت قطعی', amount: 0, submissionDate: '' },
    ],
    totalOverride: null,
  };
}

export function createCumulativeStatementFromProject(
  project: Project,
  projectStatements: ProgressStatement[]
): CumulativeStatementDraft {
  const sorted = [...projectStatements]
    .filter((s) => s.status !== 'متوقف')
    .sort((a, b) => (a.receiptDate || a.createdAt).localeCompare(b.receiptDate || b.createdAt));

  const rows: CumulativeStatementRow[] =
    sorted.length > 0
      ? sorted.map((st) => ({
          id: generateId('crow'),
          statementLabel:
            st.statementType === 'قطعی'
              ? 'صورت وضعیت قطعی'
              : `صورت وضعیت ${toPersianDigits(st.statementNumber || '')}`.trim(),
          amount: Math.max(0, Math.round(Number(st.currentStatementAmount || 0))),
          submissionDate: st.receiptDate || st.preparationDate || '',
        }))
      : createBlankCumulativeStatementDraft().rows;

  return {
    letterNumber: '',
    letterDate: todayIsoDate(),
    attachmentText: 'دارد',
    recipientName: '',
    subjectProjectName: toPersianDigits(project.title || ''),
    subjectExecutor: toPersianDigits(project.contractor || ''),
    orderLetterNumber: toPersianDigits(project.ceoOrderNumber || ''),
    contractNumber: toPersianDigits(project.contractNumber || ''),
    contractTopic: toPersianDigits(project.title || ''),
    executorName: toPersianDigits(project.contractor || ''),
    rows,
    totalOverride: null,
  };
}

export function computeCumulativeStatementTotal(draft: CumulativeStatementDraft): number {
  if (
    draft.totalOverride !== undefined &&
    draft.totalOverride !== null &&
    Number.isFinite(Number(draft.totalOverride)) &&
    Number(draft.totalOverride) > 0
  ) {
    return Math.round(Number(draft.totalOverride));
  }
  return (draft.rows ?? []).reduce(
    (sum, r) => sum + Math.max(0, Math.round(Number(r.amount || 0))),
    0
  );
}

const BLANK_DOTS = '................';
const SHORT_BLANK_DOTS = '............';

function valOrBlank(v: string | undefined | null, fallback = BLANK_DOTS): string {
  const trimmed = String(v ?? '').trim();
  return trimmed ? toPersianDigits(trimmed) : fallback;
}

function dateOrBlank(v: string | undefined | null, fallback = SHORT_BLANK_DOTS): string {
  const trimmed = String(v ?? '').trim();
  if (!trimmed) return fallback;
  const formatted = formatJalaliDate(trimmed);
  return formatted && formatted !== '—' ? toPersianDigits(formatted) : toPersianDigits(trimmed);
}

function amountOrBlank(amount: number | undefined | null, fallback = SHORT_BLANK_DOTS): string {
  const num = Math.max(0, Math.round(Number(amount || 0)));
  return num > 0 ? formatAmount(num) : fallback;
}

export function buildCumulativeStatementLines(draft: CumulativeStatementDraft) {
  const totalAmount = computeCumulativeStatementTotal(draft);
  const openingParagraph = `پیرو دستور نامه شماره ${valOrBlank(draft.orderLetterNumber, SHORT_BLANK_DOTS)} و عطف به قرارداد شماره ${valOrBlank(draft.contractNumber, SHORT_BLANK_DOTS)} با موضوع «${valOrBlank(draft.contractTopic || draft.subjectProjectName)}» که اجرای آن بر عهده ${valOrBlank(draft.executorName || draft.subjectExecutor)} (به عنوان مجری طرح) می‌باشد، به پیوست صورت وضعیت تجمیعی خدمات ارائه‌شده مطابق با مشخصات جدول ذیل جهت بررسی، تأیید و طی مراحل اداری و مالی تقدیم حضور می‌گردد:`;
  const closingParagraph =
    'خواهشمند است دستور فرمایید ضمن بررسی اسناد و مدارک پیوست، اقدامات مقتضی جهت تأیید و پرداخت صورت وضعیت تجمیعی مذکور مبذول گردد. پیشاپیش از حسن توجه و همکاری جنابعالی سپاسگزاری می‌نماید.';

  return {
    bismillah: 'بسمه تعالی',
    letterNumber: valOrBlank(draft.letterNumber, SHORT_BLANK_DOTS),
    letterDate: dateOrBlank(draft.letterDate, SHORT_BLANK_DOTS),
    attachmentText: valOrBlank(draft.attachmentText, SHORT_BLANK_DOTS),
    title: 'صورت وضعیت تجمیعی',
    recipientLine: `جناب آقای ${valOrBlank(draft.recipientName)}`,
    subjectLine: `موضوع: ارسال صورت وضعیت تجمیعی پروژه «${valOrBlank(draft.subjectProjectName)}» مجری طرح: ${valOrBlank(draft.subjectExecutor)}`,
    greeting: 'با سلام و احترام؛',
    openingParagraph,
    rows: (draft.rows ?? []).map((r, idx) => ({
      index: toPersianDigits(idx + 1),
      statementLabel: valOrBlank(r.statementLabel, `صورت وضعیت ${toPersianDigits(idx + 1)}`),
      amountText: amountOrBlank(r.amount),
      dateText: dateOrBlank(r.submissionDate),
    })),
    totalLabel: 'جمع کل مبلغ تجمیع',
    totalAmountText: amountOrBlank(totalAmount),
    totalDateMark: '—',
    closingParagraph,
  };
}

export function buildCumulativeStatementPrintHtml(draft: CumulativeStatementDraft): string {
  const esc = sanitizeCsvOrXml;
  const m = buildCumulativeStatementLines(draft);

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${esc(m.title)}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm 18mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #FFFFFF;
      color: #000000;
      direction: rtl;
      font-family: 'B Zar', 'BZar', 'Zar', 'Vazirmatn', Tahoma, Arial, sans-serif;
      font-size: 13pt;
      line-height: 1.85;
    }
    .sheet {
      width: 100%;
      max-width: 174mm;
      margin: 0 auto;
    }
    .bismillah {
      text-align: center;
      font-weight: 700;
      font-size: 13.5pt;
      margin-bottom: 6px;
    }
    .meta-wrap {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 10px;
    }
    .meta-box {
      width: 185px;
      text-align: right;
      font-weight: 700;
      font-size: 11.5pt;
      line-height: 1.7;
    }
    .doc-title {
      text-align: center;
      font-weight: 700;
      font-size: 15pt;
      margin: 6px 0 18px;
    }
    .bold-line {
      font-weight: 700;
      font-size: 12.5pt;
      margin-bottom: 8px;
      text-align: right;
    }
    .body-para {
      text-align: justify;
      font-size: 12.5pt;
      line-height: 2;
      margin: 8px 0 16px;
    }
    table.cum-table {
      width: 100%;
      border-collapse: collapse;
      margin: 10px 0 18px;
      font-size: 12pt;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    table.cum-table th,
    table.cum-table td {
      border: 1px solid #1F2937;
      padding: 7px 10px;
      vertical-align: middle;
    }
    table.cum-table thead th {
      background: #D9D9D9;
      font-weight: 700;
      text-align: center;
      color: #000000;
    }
    table.cum-table tbody td {
      text-align: center;
      background: #FFFFFF;
    }
    table.cum-table tbody td.col-label {
      text-align: right;
      padding-right: 12px;
    }
    table.cum-table tfoot td {
      font-weight: 700;
      text-align: center;
      background: #FFFFFF;
    }
    .closing-para {
      text-align: justify;
      font-size: 12.5pt;
      line-height: 2;
      margin-top: 14px;
    }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="bismillah">${esc(m.bismillah)}</div>
    <div class="meta-wrap">
      <div class="meta-box">
        <div>شماره: ${esc(m.letterNumber)}</div>
        <div>تاریخ: ${esc(m.letterDate)}</div>
        <div>پیوست: ${esc(m.attachmentText)}</div>
      </div>
    </div>
    <div class="doc-title">${esc(m.title)}</div>
    <div class="bold-line">${esc(m.recipientLine)}</div>
    <div class="bold-line">${esc(m.subjectLine)}</div>
    <div class="bold-line">${esc(m.greeting)}</div>
    <p class="body-para">${esc(m.openingParagraph)}</p>

    <table class="cum-table">
      <thead>
        <tr>
          <th style="width: 10%;">ردیف</th>
          <th style="width: 34%;">شماره صورت وضعیت</th>
          <th style="width: 28%;">مبلغ (ریال)</th>
          <th style="width: 28%;">تاریخ ارسال صورت وضعیت</th>
        </tr>
      </thead>
      <tbody>
        ${m.rows
          .map(
            (r) => `<tr>
          <td>${esc(r.index)}</td>
          <td class="col-label">${esc(r.statementLabel)}</td>
          <td>${esc(r.amountText)}</td>
          <td>${esc(r.dateText)}</td>
        </tr>`
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="2">${esc(m.totalLabel)}</td>
          <td>${esc(m.totalAmountText)}</td>
          <td>${esc(m.totalDateMark)}</td>
        </tr>
      </tfoot>
    </table>

    <p class="closing-para">${esc(m.closingParagraph)}</p>
  </div>
</body>
</html>`;
}

// ============================================================================
// Word (.docx) 1:1 RTL Exporter matching «تجمیع صورت وضعیت» PDF Template
// ============================================================================
const BZAR_FONT = 'B Zar';
const INK_COLOR = '000000';
const BORDER_COLOR = '1F2937';
const A4_WIDTH_TWIP = 11906;
const A4_HEIGHT_TWIP = 16838;
const MARGIN_TB_TWIP = 960;
const MARGIN_LR_TWIP = 1080;
const CONTENT_WIDTH_TWIP = A4_WIDTH_TWIP - MARGIN_LR_TWIP * 2; // 9746 twips

function makeRun(text: string, opts?: { bold?: boolean; size?: number }): TextRun[] {
  return splitRtlTextWithLtrTokens(toPersianDigits(text)).map(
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
        size: opts?.size ?? 26, // 13pt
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
      before: opts?.before ?? 40,
      after: opts?.after ?? 80,
      line: opts?.line ?? 360,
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

const SOLID_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 6, color: BORDER_COLOR },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: BORDER_COLOR },
  left: { style: BorderStyle.SINGLE, size: 6, color: BORDER_COLOR },
  right: { style: BorderStyle.SINGLE, size: 6, color: BORDER_COLOR },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 6, color: BORDER_COLOR },
  insideVertical: { style: BorderStyle.SINGLE, size: 6, color: BORDER_COLOR },
};

async function enforceRtlXml(blob: Blob): Promise<Blob> {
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
          if (!next.includes('<w:jc ')) {
            next = next.replace('</w:pPr>', '<w:jc w:val="right"/></w:pPr>');
          }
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

export async function buildCumulativeStatementWordBlob(
  draft: CumulativeStatementDraft
): Promise<Blob> {
  const m = buildCumulativeStatementLines(draft);

  // Header metadata block on visual left side (Word table visual order: Left cell first, Right spacer second)
  const metaLeftW = 2800;
  const metaRightW = CONTENT_WIDTH_TWIP - metaLeftW;
  const metaTable = new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: [metaLeftW, metaRightW],
    width: { size: CONTENT_WIDTH_TWIP, type: WidthType.DXA },
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: metaLeftW, type: WidthType.DXA },
            margins: { top: 20, bottom: 20, left: 20, right: 20 },
            children: [
              makePara([makeRun(`شماره: ${m.letterNumber}`, { bold: true, size: 23 })], {
                align: AlignmentType.RIGHT,
                before: 0,
                after: 40,
                line: 280,
              }),
              makePara([makeRun(`تاریخ: ${m.letterDate}`, { bold: true, size: 23 })], {
                align: AlignmentType.RIGHT,
                before: 0,
                after: 40,
                line: 280,
              }),
              makePara([makeRun(`پیوست: ${m.attachmentText}`, { bold: true, size: 23 })], {
                align: AlignmentType.RIGHT,
                before: 0,
                after: 20,
                line: 280,
              }),
            ],
          }),
          new TableCell({
            width: { size: metaRightW, type: WidthType.DXA },
            children: [makePara([makeRun('')], { before: 0, after: 0 })],
          }),
        ],
      }),
    ],
  });

  // 4-column RTL data table (Visual LTR order so Word/LibreOffice show ردیف on far right!):
  // [تاریخ ارسال صورت وضعیت (28%), مبلغ (ریال) (28%), شماره صورت وضعیت (34%), ردیف (10%)]
  const wDate = Math.round(CONTENT_WIDTH_TWIP * 0.28);
  const wAmt = Math.round(CONTENT_WIDTH_TWIP * 0.28);
  const wLabel = Math.round(CONTENT_WIDTH_TWIP * 0.34);
  const wIdx = CONTENT_WIDTH_TWIP - wDate - wAmt - wLabel;

  const headerCells = [
    { text: 'تاریخ ارسال صورت وضعیت', w: wDate },
    { text: 'مبلغ (ریال)', w: wAmt },
    { text: 'شماره صورت وضعیت', w: wLabel },
    { text: 'ردیف', w: wIdx },
  ].map(
    (h) =>
      new TableCell({
        width: { size: h.w, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'D9D9D9' },
        margins: { top: 100, bottom: 100, left: 80, right: 80 },
        children: [
          makePara([makeRun(h.text, { bold: true, size: 24 })], {
            align: AlignmentType.CENTER,
            before: 0,
            after: 0,
            line: 280,
          }),
        ],
      })
  );

  const dataRows = m.rows.map(
    (r) =>
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: wDate, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 90, bottom: 90, left: 80, right: 80 },
            children: [
              makePara([makeRun(r.dateText, { size: 24 })], {
                align: AlignmentType.CENTER,
                before: 0,
                after: 0,
                line: 280,
              }),
            ],
          }),
          new TableCell({
            width: { size: wAmt, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 90, bottom: 90, left: 80, right: 80 },
            children: [
              makePara([makeRun(r.amountText, { size: 24 })], {
                align: AlignmentType.CENTER,
                before: 0,
                after: 0,
                line: 280,
              }),
            ],
          }),
          new TableCell({
            width: { size: wLabel, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 90, bottom: 90, left: 80, right: 110 },
            children: [
              makePara([makeRun(r.statementLabel, { size: 24 })], {
                align: AlignmentType.RIGHT,
                before: 0,
                after: 0,
                line: 280,
              }),
            ],
          }),
          new TableCell({
            width: { size: wIdx, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 90, bottom: 90, left: 60, right: 60 },
            children: [
              makePara([makeRun(r.index, { size: 24 })], {
                align: AlignmentType.CENTER,
                before: 0,
                after: 0,
                line: 280,
              }),
            ],
          }),
        ],
      })
  );

  // Total row: visual left [—] | [totalAmount] | [merged 2 cols: جمع کل مبلغ تجمیع]
  const totalRow = new TableRow({
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: wDate, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 100, bottom: 100, left: 80, right: 80 },
        children: [
          makePara([makeRun(m.totalDateMark, { bold: true, size: 24 })], {
            align: AlignmentType.CENTER,
            before: 0,
            after: 0,
            line: 280,
          }),
        ],
      }),
      new TableCell({
        width: { size: wAmt, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 100, bottom: 100, left: 80, right: 80 },
        children: [
          makePara([makeRun(m.totalAmountText, { bold: true, size: 24 })], {
            align: AlignmentType.CENTER,
            before: 0,
            after: 0,
            line: 280,
          }),
        ],
      }),
      new TableCell({
        columnSpan: 2,
        width: { size: wLabel + wIdx, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 100, bottom: 100, left: 80, right: 80 },
        children: [
          makePara([makeRun(m.totalLabel, { bold: true, size: 25 })], {
            align: AlignmentType.CENTER,
            before: 0,
            after: 0,
            line: 280,
          }),
        ],
      }),
    ],
  });

  const mainTable = new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: [wDate, wAmt, wLabel, wIdx],
    width: { size: CONTENT_WIDTH_TWIP, type: WidthType.DXA },
    borders: SOLID_BORDERS,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headerCells }),
      ...dataRows,
      totalRow,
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
            size: 26,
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
              top: MARGIN_TB_TWIP,
              bottom: MARGIN_TB_TWIP,
              left: MARGIN_LR_TWIP,
              right: MARGIN_LR_TWIP,
            },
          },
        },
        children: [
          makePara([makeRun(m.bismillah, { bold: true, size: 27 })], {
            align: AlignmentType.CENTER,
            before: 0,
            after: 80,
          }),
          metaTable,
          makePara([makeRun(m.title, { bold: true, size: 30 })], {
            align: AlignmentType.CENTER,
            before: 120,
            after: 220,
          }),
          makePara([makeRun(m.recipientLine, { bold: true, size: 25 })], {
            align: AlignmentType.RIGHT,
            before: 40,
            after: 90,
          }),
          makePara([makeRun(m.subjectLine, { bold: true, size: 25 })], {
            align: AlignmentType.RIGHT,
            before: 20,
            after: 100,
          }),
          makePara([makeRun(m.greeting, { bold: true, size: 25 })], {
            align: AlignmentType.RIGHT,
            before: 20,
            after: 100,
          }),
          makePara([makeRun(m.openingParagraph, { size: 25 })], {
            align: AlignmentType.BOTH,
            before: 20,
            after: 200,
            line: 380,
          }),
          mainTable,
          makePara([makeRun(m.closingParagraph, { size: 25 })], {
            align: AlignmentType.BOTH,
            before: 240,
            after: 120,
            line: 380,
          }),
        ],
      },
    ],
  });

  const rawBlob = await Packer.toBlob(doc);
  return enforceRtlXml(rawBlob);
}

export async function exportCumulativeStatementWordDocx(
  draft: CumulativeStatementDraft,
  fileName: string
): Promise<SaveFileOutcome> {
  const blob = await buildCumulativeStatementWordBlob(draft);
  return saveBinaryFile(
    blob,
    sanitizeExportFileName(fileName, '.docx'),
    'exports',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

export async function printCumulativeStatementPdf(
  draft: CumulativeStatementDraft,
  fileNameHint?: string
): Promise<SaveFileOutcome | void> {
  const html = buildCumulativeStatementPrintHtml(draft);
  if (detectRuntimePlatform() === 'android') {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(fileNameHint || 'صورت-وضعیت-تجمیعی', '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }
  return triggerImmediateIframePrint(html);
}

// ============================================================================
// Direct Single-Page A4 Binary PDF Generator (1:1 Canvas Replica)
// ============================================================================
function wrapCanvasLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function buildCumulativeStatementPdfBlob(draft: CumulativeStatementDraft): Blob {
  if (typeof document === 'undefined') {
    throw new Error('ساخت PDF گرافیکی فقط در محیط مرورگر یا اپ پشتیبانی می‌شود.');
  }
  const m = buildCumulativeStatementLines(draft);
  const W = 1240;
  const H = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('بستر رسم Canvas برای تولید PDF در دسترس نیست.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  ctx.direction = 'rtl';
  ctx.fillStyle = '#000000';

  const fontStack = '"B Zar", "Vazirmatn", Tahoma, Arial, sans-serif';
  const marginX = 95;
  const contentW = W - marginX * 2;
  const rightEdge = W - marginX;
  let y = 115;

  // 1. بسمه تعالی
  ctx.textAlign = 'center';
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillText(m.bismillah, W / 2, y);
  y += 52;

  // 2. Left-aligned header metadata (شماره / تاریخ / پیوست)
  ctx.textAlign = 'right';
  ctx.font = `700 23px ${fontStack}`;
  const metaRight = marginX + 275;
  ctx.fillText(`شماره: ${m.letterNumber}`, metaRight, y);
  y += 38;
  ctx.fillText(`تاریخ: ${m.letterDate}`, metaRight, y);
  y += 38;
  ctx.fillText(`پیوست: ${m.attachmentText}`, metaRight, y);
  y += 62;

  // 3. Centered bold title
  ctx.textAlign = 'center';
  ctx.font = `700 32px ${fontStack}`;
  ctx.fillText(m.title, W / 2, y);
  y += 74;

  // 4. Addressee, Subject, Greeting
  ctx.textAlign = 'right';
  ctx.font = `700 25px ${fontStack}`;
  ctx.fillText(m.recipientLine, rightEdge, y);
  y += 48;

  for (const line of wrapCanvasLines(ctx, m.subjectLine, contentW)) {
    ctx.fillText(line, rightEdge, y);
    y += 42;
  }
  y += 12;
  ctx.fillText(m.greeting, rightEdge, y);
  y += 50;

  // 5. Opening paragraph
  ctx.font = `400 25px ${fontStack}`;
  for (const line of wrapCanvasLines(ctx, m.openingParagraph, contentW)) {
    ctx.fillText(line, rightEdge, y);
    y += 44;
  }
  y += 28;

  // 6. 4-Column RTL Table (Drawn Right-to-Left visually)
  const wIdx = Math.round(contentW * 0.1);
  const wLabel = Math.round(contentW * 0.34);
  const wAmt = Math.round(contentW * 0.28);
  const wDate = contentW - wIdx - wLabel - wAmt;
  const colWidths = [wDate, wAmt, wLabel, wIdx]; // visual left-to-right x offsets
  const colX: number[] = [];
  let cursorX = marginX;
  for (const cw of colWidths) {
    colX.push(cursorX);
    cursorX += cw;
  }

  const rowH = 58;
  // Header row
  ctx.fillStyle = '#D9D9D9';
  ctx.fillRect(marginX, y, contentW, rowH);
  ctx.strokeStyle = '#1F2937';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(marginX, y, contentW, rowH);
  const headerTexts = ['تاریخ ارسال صورت وضعیت', 'مبلغ (ریال)', 'شماره صورت وضعیت', 'ردیف'];
  ctx.fillStyle = '#000000';
  ctx.font = `700 23px ${fontStack}`;
  ctx.textAlign = 'center';
  for (let c = 0; c < 4; c += 1) {
    if (c > 0) {
      ctx.beginPath();
      ctx.moveTo(colX[c], y);
      ctx.lineTo(colX[c], y + rowH);
      ctx.stroke();
    }
    ctx.fillText(headerTexts[c], colX[c] + colWidths[c] / 2, y + 37);
  }
  y += rowH;

  // Data rows
  ctx.font = `400 23px ${fontStack}`;
  for (const r of m.rows) {
    ctx.strokeRect(marginX, y, contentW, rowH);
    const cells = [r.dateText, r.amountText, r.statementLabel, r.index];
    for (let c = 0; c < 4; c += 1) {
      if (c > 0) {
        ctx.beginPath();
        ctx.moveTo(colX[c], y);
        ctx.lineTo(colX[c], y + rowH);
        ctx.stroke();
      }
      if (c === 2) {
        ctx.textAlign = 'right';
        ctx.fillText(cells[c], colX[c] + colWidths[c] - 14, y + 37);
      } else {
        ctx.textAlign = 'center';
        ctx.fillText(cells[c], colX[c] + colWidths[c] / 2, y + 37);
      }
    }
    y += rowH;
  }

  // Total footer row (merged right 2 columns)
  ctx.strokeRect(marginX, y, contentW, rowH);
  ctx.beginPath();
  ctx.moveTo(colX[1], y);
  ctx.lineTo(colX[1], y + rowH);
  ctx.moveTo(colX[2], y);
  ctx.lineTo(colX[2], y + rowH);
  ctx.stroke();

  ctx.font = `700 24px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.fillText(m.totalDateMark, colX[0] + colWidths[0] / 2, y + 37);
  ctx.fillText(m.totalAmountText, colX[1] + colWidths[1] / 2, y + 37);
  ctx.fillText(m.totalLabel, colX[2] + (colWidths[2] + colWidths[3]) / 2, y + 37);
  y += rowH + 64;

  // 7. Closing paragraph
  ctx.textAlign = 'right';
  ctx.font = `400 25px ${fontStack}`;
  for (const line of wrapCanvasLines(ctx, m.closingParagraph, contentW)) {
    ctx.fillText(line, rightEdge, y);
    y += 44;
  }

  const jpegBytes = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.94));
  return buildPdfBlobFromRasterPages([
    {
      jpegBytes,
      widthPx: W,
      heightPx: H,
      pageWidthPt: PDF_A4_PORTRAIT_PT.width,
      pageHeightPt: PDF_A4_PORTRAIT_PT.height,
    },
  ]);
}

export async function exportCumulativeStatementPdfFile(
  draft: CumulativeStatementDraft,
  fileName?: string
): Promise<SaveFileOutcome> {
  const blob = buildCumulativeStatementPdfBlob(draft);
  return saveBinaryFile(
    blob,
    sanitizeExportFileName(fileName || 'صورت-وضعیت-تجمیعی', '.pdf'),
    'exports',
    'application/pdf'
  );
}

export function buildCumulativeStatementExcelPayload(
  draft: CumulativeStatementDraft,
  letterhead: LetterheadConfig
): ExportTablePayload {
  const m = buildCumulativeStatementLines(draft);
  return {
    title: m.title,
    documentNumber: draft.letterNumber || '',
    date: draft.letterDate || todayIsoDate(),
    letterhead,
    summaryRows: [
      { label: 'شماره', value: m.letterNumber },
      { label: 'تاریخ', value: m.letterDate },
      { label: 'پیوست', value: m.attachmentText },
      { label: 'گیرنده', value: m.recipientLine },
      { label: 'موضوع', value: m.subjectLine },
      { label: 'شماره دستور نامه', value: valOrBlank(draft.orderLetterNumber) },
      { label: 'شماره قرارداد', value: valOrBlank(draft.contractNumber) },
      { label: 'مجری طرح', value: valOrBlank(draft.executorName || draft.subjectExecutor) },
    ],
    narrativeParagraphs: [m.openingParagraph, m.closingParagraph],
    headers: ['ردیف', 'شماره صورت وضعیت', 'مبلغ (ریال)', 'تاریخ ارسال صورت وضعیت'],
    rows: [
      ...m.rows.map((r) => [r.index, r.statementLabel, r.amountText, r.dateText]),
      ['', m.totalLabel, m.totalAmountText, m.totalDateMark],
    ],
  };
}
