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
import { FormFieldType, FormSectionBlock, FormSubmission } from '../types';
import { sanitizeExportFileName } from './exportEngine';
import {
  formatAmount,
  formatJalaliDate,
  sanitizeCsvOrXml,
  sanitizeNumericInputString,
  splitRtlTextWithLtrTokens,
  toPersianDigits,
} from './format';
import { triggerImmediateIframePrint } from './pdfExporter';
import { detectRuntimePlatform, saveBinaryFile, SaveFileOutcome } from './platformBridge';

const BLANK_DOTS = '................';

function formatFieldVal(fieldType: FormFieldType | undefined, val: unknown): string {
  if (val === undefined || val === null || val === '') return BLANK_DOTS;
  if (fieldType === 'checkbox') return val ? 'بله (تأییدشده)' : 'خیر';
  if (fieldType === 'date') {
    const f = formatJalaliDate(String(val));
    return f && f !== '—' ? toPersianDigits(f) : BLANK_DOTS;
  }
  if (fieldType === 'currency') {
    const clean = sanitizeNumericInputString(String(val), { allowNegative: true, allowDecimal: false });
    const num = clean ? Number(clean) : NaN;
    return Number.isFinite(num) && num !== 0 ? formatAmount(num) : toPersianDigits(String(val));
  }
  return toPersianDigits(String(val));
}

function interpolateInline(blk: FormSectionBlock, values: Record<string, unknown>): string {
  const tpl = blk.content || '';
  const map = new Map((blk.inlineFields ?? []).map((f) => [f.key, f]));
  return toPersianDigits(
    tpl.replace(/\{\{([^}]+)\}\}/g, (_m, key: string) => {
      const spec = map.get(key);
      return formatFieldVal(spec?.fieldType, values[key]);
    })
  );
}

function getEffectiveTableRows(
  blk: FormSectionBlock,
  values: Record<string, unknown>
): Array<Record<string, string>> {
  if (!blk.fieldKey) return [];
  const entered = values[blk.fieldKey];
  if (Array.isArray(entered) && entered.length > 0) {
    return entered as Array<Record<string, string>>;
  }
  return blk.defaultRows ?? [];
}

function computeTableCurrencyTotal(
  blk: FormSectionBlock,
  rows: Array<Record<string, string>>
): { colIdx: number; total: number } | null {
  if (!blk.columns) return null;
  const currencyIdx = blk.columns.findIndex((c) => c.type === 'currency');
  if (currencyIdx < 0) return null;
  const colKey = blk.columns[currencyIdx].key;
  let total = 0;
  for (const r of rows) {
    const clean = sanitizeNumericInputString(String(r[colKey] ?? ''), {
      allowNegative: false,
      allowDecimal: false,
    });
    const num = clean ? Number(clean) : 0;
    if (Number.isFinite(num) && num > 0) total += num;
  }
  return { colIdx: currencyIdx, total };
}

function formatTableCellValue(colType: 'text' | 'number' | 'currency' | 'date', raw: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return BLANK_DOTS;
  if (colType === 'date') {
    const f = formatJalaliDate(trimmed);
    return f && f !== '—' ? toPersianDigits(f) : toPersianDigits(trimmed);
  }
  if (colType === 'currency') {
    const clean = sanitizeNumericInputString(trimmed, { allowNegative: true, allowDecimal: false });
    const num = clean ? Number(clean) : NaN;
    return Number.isFinite(num) && num !== 0 ? formatAmount(num) : toPersianDigits(trimmed);
  }
  return toPersianDigits(trimmed);
}

/**
 * Checks whether a template has rich structured document blocks (from Word/Excel import)
 * that should be exported in their exact natural document flow instead of a generic summary dump.
 */
export function hasStructuredDocumentBlocks(blocks: FormSectionBlock[]): boolean {
  return blocks.some(
    (b) =>
      b.kind === 'inline-paragraph' ||
      b.kind === 'field-row' ||
      b.kind === 'signature-row' ||
      b.kind === 'table' ||
      b.kind === 'text'
  );
}

/**
 * Builds faithful, block-order-preserving single-flow A4 Print/PDF HTML for any imported
 * Word/Excel form template: preserves exact order of headings, header fields, paragraphs,
 * tables (including pre-filled rows & total row), closing text AFTER tables, and signatures.
 */
export function buildOrderedFormPrintHtml(
  title: string,
  blocks: FormSectionBlock[],
  submission: FormSubmission
): string {
  const esc = sanitizeCsvOrXml;
  const values = submission.values ?? {};
  const parts: string[] = [];

  // Group consecutive left-aligned short header fields (e.g., شماره / تاریخ / پیوست) into a clean left header block
  let i = 0;
  while (i < blocks.length) {
    const blk = blocks[i];

    if (
      blk.kind === 'field' &&
      blk.fieldKey &&
      blk.align === 'left' &&
      /^(شماره|تاریخ|پیوست)/.test(blk.label.trim())
    ) {
      const headerItems: FormSectionBlock[] = [];
      while (
        i < blocks.length &&
        blocks[i].kind === 'field' &&
        blocks[i].fieldKey &&
        /^(شماره|تاریخ|پیوست)/.test(blocks[i].label.trim())
      ) {
        headerItems.push(blocks[i]);
        i += 1;
      }
      parts.push(
        `<div class="meta-wrap"><div class="meta-box">${headerItems
          .map(
            (item) =>
              `<div>${esc(toPersianDigits(item.label))}: ${esc(
                formatFieldVal(item.fieldType, values[item.fieldKey!])
              )}</div>`
          )
          .join('')}</div></div>`
      );
      continue;
    }

    if (blk.kind === 'heading') {
      const cls =
        blk.align === 'center'
          ? 'doc-heading-center'
          : blk.align === 'left'
            ? 'doc-heading-left'
            : 'doc-heading-right';
      parts.push(`<div class="${cls}">${esc(toPersianDigits(blk.label))}</div>`);
    } else if (blk.kind === 'divider') {
      parts.push('<hr class="doc-divider" />');
    } else if (blk.kind === 'text') {
      const alignCls =
        blk.align === 'center'
          ? 'text-center'
          : blk.align === 'left'
            ? 'text-left'
            : 'text-justify';
      const boldCls = blk.isBold ? ' font-bold' : '';
      parts.push(
        `<p class="doc-para ${alignCls}${boldCls}">${esc(toPersianDigits(blk.content || blk.label))}</p>`
      );
    } else if (blk.kind === 'inline-paragraph') {
      const boldCls = blk.isBold ? ' font-bold' : '';
      const text = interpolateInline(blk, values);
      parts.push(`<p class="doc-para text-justify${boldCls}">${esc(text)}</p>`);
    } else if (blk.kind === 'field-row' && blk.rowFields) {
      const cells = blk.rowFields
        .map((rf) => {
          const valText = rf.rangeEndKey
            ? `${formatFieldVal(rf.fieldType, values[rf.key])} ${rf.rangeEndLabel || 'تا'} ${formatFieldVal(
                rf.fieldType,
                values[rf.rangeEndKey]
              )}`
            : formatFieldVal(rf.fieldType, values[rf.key]);
          return `<div class="kv-cell"><span class="kv-label">${esc(
            toPersianDigits(rf.label)
          )}:</span> <span>${esc(valText)}</span></div>`;
        })
        .join('');
      parts.push(`<div class="kv-row">${cells}</div>`);
    } else if (blk.kind === 'field' && blk.fieldKey) {
      const valText = formatFieldVal(blk.fieldType, values[blk.fieldKey]);
      const alignCls = blk.align === 'left' ? 'text-left' : 'text-right';
      parts.push(
        `<div class="kv-single ${alignCls}"><span class="kv-label">${esc(
          toPersianDigits(blk.label)
        )}:</span> <span>${esc(valText)}</span></div>`
      );
    } else if (blk.kind === 'table' && blk.columns && blk.columns.length > 0) {
      const rows = getEffectiveTableRows(blk, values);
      const totalInfo = blk.totalRowLabel ? computeTableCurrencyTotal(blk, rows) : null;
      const thead = `<thead><tr>${blk.columns
        .map((c) => `<th>${esc(toPersianDigits(c.label))}</th>`)
        .join('')}</tr></thead>`;
      const tbodyRows =
        rows.length > 0
          ? rows
              .map(
                (r) =>
                  `<tr>${blk.columns!
                    .map(
                      (c) => `<td>${esc(formatTableCellValue(c.type, r[c.key] ?? ''))}</td>`
                    )
                    .join('')}</tr>`
              )
              .join('')
          : `<tr>${blk.columns.map(() => `<td>${BLANK_DOTS}</td>`).join('')}</tr>`;

      let tfoot = '';
      if (blk.totalRowLabel && blk.columns.length >= 2) {
        const mergeCount = totalInfo && totalInfo.colIdx >= 2 ? totalInfo.colIdx : Math.min(2, blk.columns.length - 1);
        const remainingCols = blk.columns.length - mergeCount;
        const tailCells: string[] = [];
        for (let c = 0; c < remainingCols; c += 1) {
          const absIdx = mergeCount + c;
          if (totalInfo && absIdx === totalInfo.colIdx) {
            tailCells.push(
              `<td>${esc(totalInfo.total > 0 ? formatAmount(totalInfo.total) : BLANK_DOTS)}</td>`
            );
          } else {
            tailCells.push('<td>—</td>');
          }
        }
        tfoot = `<tfoot><tr><td colspan="${mergeCount}">${esc(
          toPersianDigits(blk.totalRowLabel)
        )}</td>${tailCells.join('')}</tr></tfoot>`;
      }

      parts.push(`<table class="doc-table">${thead}<tbody>${tbodyRows}</tbody>${tfoot}</table>`);
    } else if (blk.kind === 'signature-row' && blk.signatureColumns) {
      const cols = blk.signatureColumns;
      parts.push(
        `<div class="sig-grid" style="grid-template-columns: repeat(${cols.length}, 1fr);">${cols
          .map((sc) => {
            const name = toPersianDigits(
              String(values[sc.key] ?? sc.defaultName ?? '').trim() || sc.subtitle || 'اسم و امضاء'
            );
            return `<div class="sig-item"><div class="sig-role">${esc(
              toPersianDigits(sc.roleTitle)
            )}</div><div class="sig-name">${esc(name)}</div></div>`;
          })
          .join('')}</div>`
      );
    }
    i += 1;
  }

  if (submission.signatures && submission.signatures.length > 0) {
    parts.push(
      `<div class="sig-grid" style="grid-template-columns: repeat(${Math.min(
        4,
        submission.signatures.length
      )}, 1fr);">${submission.signatures
        .map(
          (s) =>
            `<div class="sig-item"><div class="sig-role">${esc(
              toPersianDigits(s.snapshotRoleTitle)
            )}</div><div class="sig-name">${esc(
              toPersianDigits(s.snapshotFullName || 'اسم و امضاء')
            )}</div></div>`
        )
        .join('')}</div>`
    );
  }

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${esc(toPersianDigits(title))}</title>
  <style>
    @page { size: A4 portrait; margin: 15mm 17mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #FFFFFF;
      color: #000000;
      direction: rtl;
      font-family: 'B Zar', 'BZar', 'Zar', 'Vazirmatn', Tahoma, Arial, sans-serif;
      font-size: 12.5pt;
      line-height: 1.85;
    }
    .sheet { width: 100%; max-width: 176mm; margin: 0 auto; }
    .meta-wrap { display: flex; justify-content: flex-end; margin-bottom: 10px; }
    .meta-box { width: 190px; text-align: right; font-weight: 700; font-size: 11.5pt; line-height: 1.7; }
    .doc-heading-center { text-align: center; font-weight: 700; font-size: 14pt; margin: 6px 0 10px; }
    .doc-heading-right { text-align: right; font-weight: 700; font-size: 12.5pt; margin: 8px 0 6px; }
    .doc-heading-left { text-align: left; font-weight: 700; font-size: 12pt; margin: 6px 0; }
    .doc-para { margin: 6px 0 12px; font-size: 12pt; line-height: 1.95; }
    .text-justify { text-align: justify; }
    .text-center { text-align: center; }
    .text-left { text-align: left; }
    .text-right { text-align: right; }
    .font-bold { font-weight: 700; }
    .doc-divider { border: none; border-top: 1px solid #374151; margin: 10px 0; }
    .kv-row { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 18px; margin: 4px 0; font-size: 11.5pt; }
    .kv-single { margin: 4px 0; font-size: 12pt; }
    .kv-label { font-weight: 700; }
    table.doc-table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0 16px;
      font-size: 11.5pt;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    table.doc-table th, table.doc-table td {
      border: 1px solid #1F2937;
      padding: 6px 9px;
      text-align: center;
      vertical-align: middle;
    }
    table.doc-table thead th { background: #D9D9D9; font-weight: 700; }
    table.doc-table tfoot td { font-weight: 700; background: #FFFFFF; }
    .sig-grid {
      display: grid;
      gap: 12px;
      margin-top: 24px;
      text-align: center;
      font-size: 11.5pt;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .sig-role { font-weight: 700; margin-bottom: 16px; }
    .sig-name { color: #1F2937; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="sheet">${parts.join('\n')}</div>
</body>
</html>`;
}

export async function printOrderedFormPdf(
  title: string,
  blocks: FormSectionBlock[],
  submission: FormSubmission,
  fileNameHint?: string
): Promise<SaveFileOutcome | void> {
  const html = buildOrderedFormPrintHtml(title, blocks, submission);
  if (detectRuntimePlatform() === 'android') {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(fileNameHint || title || 'فرم-رسمی', '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }
  return triggerImmediateIframePrint(html);
}

// ============================================================================
// Block-Order-Preserving Word (.docx) Exporter for General Imported Forms
// ============================================================================
const BZAR = 'B Zar';
const A4_W = 11906;
const A4_H = 16838;
const MARGIN_TB = 900;
const MARGIN_LR = 1020;
const CONTENT_W = A4_W - MARGIN_LR * 2;

function run(text: string, opts?: { bold?: boolean; size?: number }): TextRun[] {
  return splitRtlTextWithLtrTokens(toPersianDigits(text)).map(
    (seg) =>
      new TextRun({
        text: seg.text,
        font: { name: BZAR, cs: BZAR, ascii: BZAR, hAnsi: BZAR, eastAsia: BZAR },
        bold: opts?.bold ?? false,
        size: opts?.size ?? 25,
        color: '000000',
        rightToLeft: !seg.isLtr,
        language: { bidirectional: 'fa-IR' },
      })
  );
}

function para(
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
      line: opts?.line ?? 340,
    },
    children: runs.flat(),
  });
}

const SOLID_TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
  left: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
  right: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
  insideVertical: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
};

const BORDERLESS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

export async function buildOrderedFormWordBlob(
  _title: string,
  blocks: FormSectionBlock[],
  submission: FormSubmission
): Promise<Blob> {
  const values = submission.values ?? {};
  const children: Array<Paragraph | Table> = [];

  for (const blk of blocks) {
    if (blk.kind === 'heading') {
      const align =
        blk.align === 'center'
          ? AlignmentType.CENTER
          : blk.align === 'left'
            ? AlignmentType.LEFT
            : AlignmentType.RIGHT;
      children.push(para([run(blk.label, { bold: true, size: blk.align === 'center' ? 28 : 25 })], { align, before: 80, after: 100 }));
    } else if (blk.kind === 'text') {
      const align =
        blk.align === 'center'
          ? AlignmentType.CENTER
          : blk.align === 'left'
            ? AlignmentType.LEFT
            : AlignmentType.BOTH;
      children.push(para([run(blk.content || blk.label, { bold: blk.isBold, size: 24 })], { align, before: 40, after: 110 }));
    } else if (blk.kind === 'inline-paragraph') {
      children.push(
        para([run(interpolateInline(blk, values), { bold: blk.isBold, size: 24 })], {
          align: AlignmentType.BOTH,
          before: 40,
          after: 120,
        })
      );
    } else if (blk.kind === 'field-row' && blk.rowFields && blk.rowFields.length > 0) {
      const visualFields = [...blk.rowFields].reverse();
      const colW = Math.floor(CONTENT_W / visualFields.length);
      const widths = visualFields.map((_, idx) =>
        idx === 0 ? CONTENT_W - colW * (visualFields.length - 1) : colW
      );
      children.push(
        new Table({
          layout: TableLayoutType.FIXED,
          columnWidths: widths,
          width: { size: CONTENT_W, type: WidthType.DXA },
          borders: BORDERLESS,
          rows: [
            new TableRow({
              cantSplit: true,
              children: visualFields.map((rf, idx) => {
                const valText = rf.rangeEndKey
                  ? `${formatFieldVal(rf.fieldType, values[rf.key])} ${rf.rangeEndLabel || 'تا'} ${formatFieldVal(
                      rf.fieldType,
                      values[rf.rangeEndKey]
                    )}`
                  : formatFieldVal(rf.fieldType, values[rf.key]);
                return new TableCell({
                  width: { size: widths[idx], type: WidthType.DXA },
                  margins: { top: 30, bottom: 30, left: 60, right: 60 },
                  children: [
                    para([run(`${rf.label}: `, { bold: true, size: 23 }), run(valText, { size: 23 })], {
                      before: 10,
                      after: 20,
                    }),
                  ],
                });
              }),
            }),
          ],
        })
      );
    } else if (blk.kind === 'field' && blk.fieldKey) {
      const valText = formatFieldVal(blk.fieldType, values[blk.fieldKey]);
      const align = blk.align === 'left' ? AlignmentType.LEFT : AlignmentType.RIGHT;
      children.push(
        para([run(`${blk.label}: `, { bold: true, size: 24 }), run(valText, { size: 24 })], {
          align,
          before: 20,
          after: 50,
        })
      );
    } else if (blk.kind === 'table' && blk.columns && blk.columns.length > 0) {
      // Visual LTR reversed order for universal RTL rendering in Word/LibreOffice
      const visualCols = [...blk.columns].reverse();
      const colW = Math.floor(CONTENT_W / visualCols.length);
      const widths = visualCols.map((_, idx) =>
        idx === 0 ? CONTENT_W - colW * (visualCols.length - 1) : colW
      );
      const rows = getEffectiveTableRows(blk, values);
      const totalInfo = blk.totalRowLabel ? computeTableCurrencyTotal(blk, rows) : null;

      const headerRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: visualCols.map(
          (col, idx) =>
            new TableCell({
              width: { size: widths[idx], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'D9D9D9' },
              margins: { top: 80, bottom: 80, left: 60, right: 60 },
              children: [
                para([run(col.label, { bold: true, size: 23 })], {
                  align: AlignmentType.CENTER,
                  before: 0,
                  after: 0,
                  line: 260,
                }),
              ],
            })
        ),
      });

      const bodyRows = (rows.length > 0 ? rows : [{} as Record<string, string>]).map(
        (r) =>
          new TableRow({
            cantSplit: true,
            children: visualCols.map(
              (col, idx) =>
                new TableCell({
                  width: { size: widths[idx], type: WidthType.DXA },
                  verticalAlign: VerticalAlign.CENTER,
                  margins: { top: 75, bottom: 75, left: 60, right: 60 },
                  children: [
                    para([run(formatTableCellValue(col.type, r[col.key] ?? ''), { size: 23 })], {
                      align: AlignmentType.CENTER,
                      before: 0,
                      after: 0,
                      line: 260,
                    }),
                  ],
                })
            ),
          })
      );

      const extraRows: TableRow[] = [];
      if (blk.totalRowLabel && blk.columns.length >= 2) {
        const mergeCount =
          totalInfo && totalInfo.colIdx >= 2 ? totalInfo.colIdx : Math.min(2, blk.columns.length - 1);
        const remainingCount = blk.columns.length - mergeCount;
        // In visual LTR order, merged logical right cols appear at the END!
        const leftCells: TableCell[] = [];
        for (let vIdx = 0; vIdx < remainingCount; vIdx += 1) {
          const logicalIdx = blk.columns.length - 1 - vIdx;
          const cellText =
            totalInfo && logicalIdx === totalInfo.colIdx
              ? totalInfo.total > 0
                ? formatAmount(totalInfo.total)
                : BLANK_DOTS
              : '—';
          leftCells.push(
            new TableCell({
              width: { size: widths[vIdx], type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 80, bottom: 80, left: 60, right: 60 },
              children: [
                para([run(cellText, { bold: true, size: 23 })], {
                  align: AlignmentType.CENTER,
                  before: 0,
                  after: 0,
                  line: 260,
                }),
              ],
            })
          );
        }
        const mergedW = widths.slice(remainingCount).reduce((s, w) => s + w, 0);
        extraRows.push(
          new TableRow({
            cantSplit: true,
            children: [
              ...leftCells,
              new TableCell({
                columnSpan: mergeCount,
                width: { size: mergedW, type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                margins: { top: 80, bottom: 80, left: 60, right: 60 },
                children: [
                  para([run(blk.totalRowLabel, { bold: true, size: 24 })], {
                    align: AlignmentType.CENTER,
                    before: 0,
                    after: 0,
                    line: 260,
                  }),
                ],
              }),
            ],
          })
        );
      }

      children.push(
        new Table({
          layout: TableLayoutType.FIXED,
          columnWidths: widths,
          width: { size: CONTENT_W, type: WidthType.DXA },
          borders: SOLID_TABLE_BORDERS,
          rows: [headerRow, ...bodyRows, ...extraRows],
        })
      );
    } else if (blk.kind === 'signature-row' && blk.signatureColumns && blk.signatureColumns.length > 0) {
      const visualSigs = [...blk.signatureColumns].reverse();
      const colW = Math.floor(CONTENT_W / visualSigs.length);
      const widths = visualSigs.map((_, idx) =>
        idx === 0 ? CONTENT_W - colW * (visualSigs.length - 1) : colW
      );
      children.push(
        new Table({
          layout: TableLayoutType.FIXED,
          columnWidths: widths,
          width: { size: CONTENT_W, type: WidthType.DXA },
          borders: BORDERLESS,
          rows: [
            new TableRow({
              cantSplit: true,
              children: visualSigs.map((sc, idx) => {
                const name =
                  String(values[sc.key] ?? sc.defaultName ?? '').trim() ||
                  sc.subtitle ||
                  'اسم و امضاء';
                return new TableCell({
                  width: { size: widths[idx], type: WidthType.DXA },
                  margins: { top: 120, bottom: 60, left: 40, right: 40 },
                  children: [
                    para([run(sc.roleTitle, { bold: true, size: 23 })], {
                      align: AlignmentType.CENTER,
                      before: 20,
                      after: 40,
                    }),
                    para([run(name, { size: 22 })], {
                      align: AlignmentType.CENTER,
                      before: 0,
                      after: 20,
                    }),
                  ],
                });
              }),
            }),
          ],
        })
      );
    }
  }

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: { name: BZAR, cs: BZAR, ascii: BZAR, hAnsi: BZAR, eastAsia: BZAR },
            size: 25,
            color: '000000',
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
            size: { width: A4_W, height: A4_H, orientation: PageOrientation.PORTRAIT },
            margin: { top: MARGIN_TB, bottom: MARGIN_TB, left: MARGIN_LR, right: MARGIN_LR },
          },
        },
        children,
      },
    ],
  });

  const rawBlob = await Packer.toBlob(doc);
  const zip = await JSZip.loadAsync(rawBlob);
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
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export async function exportOrderedFormWordDocx(
  title: string,
  blocks: FormSectionBlock[],
  submission: FormSubmission,
  fileName: string
): Promise<SaveFileOutcome> {
  const blob = await buildOrderedFormWordBlob(title, blocks, submission);
  return saveBinaryFile(
    blob,
    sanitizeExportFileName(fileName, '.docx'),
    'exports',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}
