import JSZip from 'jszip';
import {
  formatGroupedNumericString,
  formatJalaliDate,
  sanitizeCsvOrXml,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from './format';
import {
  ORG_BUDGET_PROPOSAL_COLUMNS,
  ORG_BUDGET_TRACKING_COLUMNS,
  OrgBudgetProposalRow,
  OrgBudgetProposalSheet,
  OrgBudgetTrackingRow,
  OrgBudgetTrackingSheet,
  formatTrackingMoney,
  formatTrackingPercent,
  formatTrackingRelationType,
} from './orgBudgetForms';
import { sanitizeExportFileName } from './exportEngine';
import {
  buildTablePdfBlob,
  orgColumnsToPdfColumns,
  triggerImmediateIframePrint,
} from './pdfExporter';
import { detectRuntimePlatform, saveBinaryFile, SaveFileOutcome } from './platformBridge';

const BZAR_FONT = 'B Zar';
const HEADER_FILL = '2E524E';
const HEADER_BORDER = '223E3B';
const ZEBRA_FILL = 'F9F8F4';
const WHITE_FILL = 'FFFFFF';
const GRID_BORDER = 'D4CFC2';
const TEXT_DARK = '222B35';

function colLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function normalizeDigitsAscii(input: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return input
    .replace(/[۰-۹]/g, (c) => String(persian.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String(arabic.indexOf(c)))
    .replace(/٬|,/g, '')
    .replace(/٫/g, '.')
    .trim();
}

function parsePureNumericForExcel(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = normalizeDigitsAscii(trimmed);
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  // Preserve leading zeros as text if e.g. "0012"
  const unsigned = normalized.startsWith('-') ? normalized.slice(1) : normalized;
  if (unsigned.length > 1 && unsigned.startsWith('0') && !unsigned.startsWith('0.')) {
    return null;
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

type CellKind = 'text' | 'textarea' | 'number' | 'money' | 'code' | 'checkbox' | 'priority' | 'manual_ratio' | 'progress' | 'status';

function buildXlsxStylesXml(): string {
  // Styles index map:
  // 0: default
  // 1: Header cell (dark teal #2E524E, bold white, centered wrap, thin borders)
  // 2: Even row text cell (white, right aligned, wrapText, readingOrder=2)
  // 3: Odd row zebra text cell (#F9F8F4, right aligned, wrapText, readingOrder=2)
  // 4: Even row centered cell (white, center aligned, readingOrder=2) — priorities/checkboxes/counts
  // 5: Odd row centered cell (#F9F8F4, center aligned, readingOrder=2)
  // 6: Even row code text cell (white, numFmtId=49 '@' text format, right aligned)
  // 7: Odd row code text cell (#F9F8F4, numFmtId=49 '@' text format, right aligned)
  // 8: Even row integer/money cell (white, numFmtId=3 '#,##0', right aligned)
  // 9: Odd row integer/money cell (#F9F8F4, numFmtId=3 '#,##0', right aligned)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="11"/><color rgb="FF${TEXT_DARK}"/><name val="${BZAR_FONT}"/><family val="2"/><charset val="178"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="${BZAR_FONT}"/><family val="2"/><charset val="178"/></font>
    <font><sz val="10"/><color rgb="FF${TEXT_DARK}"/><name val="${BZAR_FONT}"/><family val="2"/><charset val="178"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF${HEADER_FILL}"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF${WHITE_FILL}"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF${ZEBRA_FILL}"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF${HEADER_BORDER}"/></left>
      <right style="thin"><color rgb="FF${HEADER_BORDER}"/></right>
      <top style="thin"><color rgb="FF${HEADER_BORDER}"/></top>
      <bottom style="medium"><color rgb="FF${HEADER_BORDER}"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF${GRID_BORDER}"/></left>
      <right style="thin"><color rgb="FF${GRID_BORDER}"/></right>
      <top style="thin"><color rgb="FF${GRID_BORDER}"/></top>
      <bottom style="thin"><color rgb="FF${GRID_BORDER}"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="10">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="49" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="49" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="3" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="3" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
}

interface SheetColumnSpec {
  label: string;
  kind: CellKind;
  excelWidth: number;
}

function resolveCellStyleIdx(kind: CellKind, isOddRow: boolean, isNumericValue: boolean): number {
  if (kind === 'code') return isOddRow ? 7 : 6;
  if (isNumericValue && (kind === 'money' || kind === 'number')) return isOddRow ? 9 : 8;
  if (kind === 'checkbox' || kind === 'priority' || kind === 'number' || kind === 'manual_ratio' || kind === 'progress') {
    return isOddRow ? 5 : 4;
  }
  return isOddRow ? 3 : 2;
}

function buildSpreadsheetCellXml(
  ref: string,
  rawVal: string | boolean,
  kind: CellKind,
  isOddRow: boolean
): string {
  // Boolean checkbox -> ✓ when true, strictly blank cell when false
  if (typeof rawVal === 'boolean') {
    const styleIdx = resolveCellStyleIdx(kind, isOddRow, false);
    if (!rawVal) {
      return `<c r="${ref}" s="${styleIdx}"/>`;
    }
    return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t>✓</t></is></c>`;
  }

  const strVal = String(rawVal ?? '');
  // Empty string stays genuinely empty (<c r="..." s="..."/>), NEVER forced to 0
  if (strVal.trim() === '') {
    const emptyStyle = resolveCellStyleIdx(kind, isOddRow, false);
    return `<c r="${ref}" s="${emptyStyle}"/>`;
  }

  // Codes MUST stay plain text (@) with inlineStr so leading zeros & hyphens stay intact
  if (kind === 'code') {
    const styleIdx = resolveCellStyleIdx(kind, isOddRow, false);
    return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${sanitizeCsvOrXml(strVal)}</t></is></c>`;
  }

  // Pure numeric entries on numeric/money fields can be stored as numeric (<v>) without commas;
  // NEVER write formulas (<f>) for seasonal shares or ratios.
  if (kind === 'money' || kind === 'number') {
    const num = parsePureNumericForExcel(strVal);
    if (num !== null) {
      const styleIdx = resolveCellStyleIdx(kind, isOddRow, true);
      return `<c r="${ref}" t="n" s="${styleIdx}"><v>${num}</v></c>`;
    }
  }

  const styleIdx = resolveCellStyleIdx(kind, isOddRow, false);
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${sanitizeCsvOrXml(strVal)}</t></is></c>`;
}

async function generateLandscapeFormXlsxBlob(options: {
  sheetName: string;
  title: string;
  columns: SheetColumnSpec[];
  rows: Array<Array<string | boolean>>;
  headerHeight?: number;
  minBlankTemplateRows?: number;
}): Promise<Blob> {
  const zip = new JSZip();
  const minRows = options.minBlankTemplateRows ?? 10;
  const colCount = options.columns.length;
  const lastCol = colLetter(colCount - 1);

  const paddedRows: Array<Array<string | boolean>> = [...options.rows];
  while (paddedRows.length < minRows) {
    paddedRows.push(options.columns.map(() => ''));
  }

  const totalRows = 1 + paddedRows.length;

  const colsXml = options.columns
    .map(
      (col, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${col.excelWidth}" customWidth="1"/>`
    )
    .join('');

  const headerCellsXml = options.columns
    .map((col, cIdx) => {
      const ref = `${colLetter(cIdx)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${sanitizeCsvOrXml(col.label)}</t></is></c>`;
    })
    .join('');

  const dataRowsXml = paddedRows
    .map((rowVals, rIdx) => {
      const rowNum = rIdx + 2;
      const isOddRow = rIdx % 2 === 1;
      const maxTextLen = rowVals.reduce<number>(
        (m, v) => Math.max(m, typeof v === 'string' ? v.length : 0),
        0
      );
      const rowHeight = maxTextLen > 120 ? 64 : maxTextLen > 55 ? 42 : 24;
      const cellsXml = options.columns
        .map((col, cIdx) => {
          const ref = `${colLetter(cIdx)}${rowNum}`;
          return buildSpreadsheetCellXml(ref, rowVals[cIdx] ?? '', col.kind, isOddRow);
        })
        .join('');
      return `<row r="${rowNum}" ht="${rowHeight}" customHeight="1">${cellsXml}</row>`;
    })
    .join('');

  const sheetDataXml = `<row r="1" ht="${options.headerHeight ?? 48}" customHeight="1">${headerCellsXml}</row>${dataRowsXml}`;

  const escapedSheetName = options.sheetName.replace(/'/g, "''");
  const isoNow = new Date().toISOString();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`
  );

  zip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${sanitizeCsvOrXml(options.title)}</dc:title>
  <dc:creator>Daftar Fani Golzar</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${isoNow}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${isoNow}</dcterms:modified>
</cp:coreProperties>`
  );

  zip.file(
    'docProps/app.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>Daftar Fani Golzar</Application>
</Properties>`
  );

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews>
    <workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000" activeTab="0"/>
  </bookViews>
  <sheets>
    <sheet name="${sanitizeCsvOrXml(options.sheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
  <definedNames>
    <definedName name="_xlnm.Print_Area" localSheetId="0">'${sanitizeCsvOrXml(escapedSheetName)}'!$A$1:$${lastCol}$${totalRows}</definedName>
    <definedName name="_xlnm.Print_Titles" localSheetId="0">'${sanitizeCsvOrXml(escapedSheetName)}'!$1:$1</definedName>
  </definedNames>
</workbook>`
  );

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file('xl/styles.xml', buildXlsxStylesXml());

  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr>
    <pageSetUpPr fitToPage="1"/>
  </sheetPr>
  <dimension ref="A1:${lastCol}${totalRows}"/>
  <sheetViews>
    <sheetView tabSelected="1" rightToLeft="1" workbookViewId="0" showGridLines="1">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
      <selection activeCell="A2" sqref="A2"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="24"/>
  <cols>${colsXml}</cols>
  <sheetData>${sheetDataXml}</sheetData>
  <autoFilter ref="A1:${lastCol}${totalRows}"/>
  <printOptions horizontalCentered="1"/>
  <pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0" horizontalDpi="300" verticalDpi="300"/>
</worksheet>`
  );

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function proposalRowToExcelValues(row: OrgBudgetProposalRow): Array<string | boolean> {
  return ORG_BUDGET_PROPOSAL_COLUMNS.map((col) => {
    const val = row[col.key];
    return typeof val === 'boolean' ? val : String(val ?? '');
  });
}

function trackingRowToExcelValues(row: OrgBudgetTrackingRow): Array<string | boolean> {
  return ORG_BUDGET_TRACKING_COLUMNS.map((col) => {
    const value = String(row[col.key] ?? '');
    if (col.kind === 'progress' || col.kind === 'manual_ratio') return formatTrackingPercent(value);
    if (col.key === 'relatedEntityType') return formatTrackingRelationType(row.relatedEntityType);
    return value;
  });
}

function trackingRowToPrintValues(row: OrgBudgetTrackingRow): Array<string | boolean> {
  return ORG_BUDGET_TRACKING_COLUMNS.map((col) => {
    const value = String(row[col.key] ?? '');
    if (col.kind === 'money') return formatTrackingMoney(value);
    if (col.kind === 'progress' || col.kind === 'manual_ratio') return formatTrackingPercent(value);
    if (col.key === 'relatedEntityType') return formatTrackingRelationType(row.relatedEntityType);
    return value;
  });
}

export async function buildOrgBudgetProposalXlsxBlob(
  sheet: OrgBudgetProposalSheet
): Promise<Blob> {
  return generateLandscapeFormXlsxBlob({
    sheetName: 'بودجه پیشنهادی',
    title: sheet.sheetTitle || `فرم بودجه پیشنهادی سالانه (${sheet.fiscalYear})`,
    columns: ORG_BUDGET_PROPOSAL_COLUMNS.map((c) => ({
      label: c.label,
      kind: c.kind,
      excelWidth: c.excelWidth,
    })),
    rows: sheet.rows.map(proposalRowToExcelValues),
    headerHeight: 48,
    minBlankTemplateRows: 10,
  });
}

export async function exportOrgBudgetProposalExcel(
  sheet: OrgBudgetProposalSheet,
  fileName?: string
): Promise<SaveFileOutcome> {
  const blob = await buildOrgBudgetProposalXlsxBlob(sheet);
  const name = sanitizeExportFileName(
    fileName || `فرم-بودجه-پیشنهادی-${sheet.fiscalYear || 'جدید'}`,
    '.xlsx'
  );
  return saveBinaryFile(blob, name, 'exports', blob.type);
}

export async function buildOrgBudgetTrackingXlsxBlob(
  sheet: OrgBudgetTrackingSheet
): Promise<Blob> {
  return generateLandscapeFormXlsxBlob({
    sheetName: 'پیگیری بودجه و اجرا',
    title: sheet.sheetTitle || `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${sheet.fiscalYear})`,
    columns: ORG_BUDGET_TRACKING_COLUMNS.map((c) => ({
      label: c.label,
      kind: c.kind,
      excelWidth: c.excelWidth,
    })),
    rows: sheet.rows.map(trackingRowToExcelValues),
    headerHeight: 48,
    minBlankTemplateRows: 10,
  });
}

export async function exportOrgBudgetTrackingExcel(
  sheet: OrgBudgetTrackingSheet,
  fileName?: string
): Promise<SaveFileOutcome> {
  const blob = await buildOrgBudgetTrackingXlsxBlob(sheet);
  const name = sanitizeExportFileName(
    fileName || `فرم-پیگیری-بودجه-${sheet.fiscalYear || 'جدید'}`,
    '.xlsx'
  );
  return saveBinaryFile(blob, name, 'exports', blob.type);
}

export function buildOrgBudgetLandscapePrintHtml(options: {
  title: string;
  fiscalYear: string;
  columns: SheetColumnSpec[];
  rows: Array<Array<string | boolean>>;
  notes?: string;
  minBlankRows?: number;
}): string {
  const esc = sanitizeCsvOrXml;
  const totalWeight = options.columns.reduce((s, c) => s + c.excelWidth, 0) || 1;
  const colWidthsPct = options.columns.map((c) => ((c.excelWidth / totalWeight) * 100).toFixed(2));
  const paddedRows: Array<Array<string | boolean>> = [...options.rows];
  const targetRows = Math.max(options.minBlankRows ?? 8, paddedRows.length);
  while (paddedRows.length < targetRows) {
    paddedRows.push(options.columns.map(() => ''));
  }

  const fontSizePt = options.columns.length >= 18 ? '7.5pt' : '8.5pt';
  const headerFontPt = options.columns.length >= 18 ? '7.5pt' : '8.5pt';

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${esc(options.title)}</title>
  <style>
    @page { size: A4 landscape; margin: 7mm 8mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'B Zar', 'BZar', 'Zar', Tahoma, Arial, sans-serif;
      color: #${TEXT_DARK};
      direction: rtl;
      margin: 0;
      padding: 6px;
      background: #FFFFFF;
    }
    .header-strip {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 6px;
      border-bottom: 1.5px solid #${HEADER_FILL};
      padding-bottom: 4px;
    }
    .header-strip h1 {
      margin: 0;
      font-size: 11.5pt;
      color: #${HEADER_FILL};
    }
    .header-strip .meta {
      font-size: 9pt;
      color: #4A5568;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      direction: rtl;
      font-size: ${fontSizePt};
    }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td {
      border: 1px solid #${GRID_BORDER};
      padding: 3px 3px;
      text-align: center;
      vertical-align: middle;
      overflow-wrap: break-word;
      word-break: break-word;
    }
    th {
      background: #${HEADER_FILL};
      color: #FFFFFF;
      border-color: #${HEADER_BORDER};
      font-weight: bold;
      font-size: ${headerFontPt};
      line-height: 1.3;
    }
    td.text-cell { text-align: right; }
    tbody tr:nth-child(even) td { background: #${ZEBRA_FILL}; }
    .notes {
      margin-top: 6px;
      font-size: 8.5pt;
      color: #4A5568;
      text-align: right;
    }
    @media print {
      body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="header-strip">
    <h1>${esc(options.title)}</h1>
    <div class="meta">سال مالی: ${esc(toPersianDigits(options.fiscalYear || '—'))} &nbsp;|&nbsp; تاریخ چاپ: ${esc(formatJalaliDate(todayIsoDate()))}</div>
  </div>
  <table>
    <colgroup>
      ${colWidthsPct.map((pct) => `<col style="width: ${pct}%" />`).join('')}
    </colgroup>
    <thead>
      <tr>
        ${options.columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}
      </tr>
    </thead>
    <tbody>
      ${paddedRows
        .map(
          (row) =>
            `<tr>${options.columns
              .map((col, idx) => {
                const v = row[idx];
                let txt = typeof v === 'boolean' ? (v ? '✓' : '') : String(v ?? '');
                if (typeof v !== 'boolean' && col.kind === 'money' && txt.trim()) {
                  const parsed = parsePureNumericForExcel(txt);
                  if (parsed !== null) {
                    txt = formatGroupedNumericString(String(parsed));
                  }
                }
                const cls = col.kind === 'text' || col.kind === 'textarea' || col.kind === 'status' ? ' class="text-cell"' : '';
                return `<td${cls}>${esc(txt)}</td>`;
              })
              .join('')}</tr>`
        )
        .join('')}
    </tbody>
  </table>
  ${options.notes ? `<div class="notes"><strong>توضیحات:</strong> ${esc(options.notes)}</div>` : ''}
</body>
</html>`;
}

export async function printOrgBudgetLandscapePdf(options: {
  title: string;
  fiscalYear: string;
  columns: SheetColumnSpec[];
  rows: Array<Array<string | boolean>>;
  notes?: string;
}): Promise<SaveFileOutcome | void> {
  const html = buildOrgBudgetLandscapePrintHtml(options);
  if (detectRuntimePlatform() === 'android') {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(`${options.title}-${todayJalaliFileStamp()}`, '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }

  return triggerImmediateIframePrint(html);
}

export async function exportOrgBudgetProposalPdf(
  sheet: OrgBudgetProposalSheet,
  fileName?: string
): Promise<SaveFileOutcome> {
  const blob = buildTablePdfBlob({
    title: sheet.sheetTitle || `فرم بودجه پیشنهادی سالانه (${sheet.fiscalYear})`,
    fiscalYear: sheet.fiscalYear,
    columns: orgColumnsToPdfColumns(ORG_BUDGET_PROPOSAL_COLUMNS),
    rows: sheet.rows.map(proposalRowToExcelValues),
    notes: sheet.notes,
    orientation: 'landscape',
    blankRowCountWhenEmpty: 10,
    headerColor: `#${HEADER_FILL}`,
  });
  return saveBinaryFile(
    blob,
    sanitizeExportFileName(fileName || `بودجه-پیشنهادی-${sheet.fiscalYear || 'جدید'}`, '.pdf'),
    'exports',
    'application/pdf'
  );
}

export async function exportOrgBudgetTrackingPdf(
  sheet: OrgBudgetTrackingSheet,
  fileName?: string
): Promise<SaveFileOutcome> {
  const blob = buildTablePdfBlob({
    title: sheet.sheetTitle || `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${sheet.fiscalYear})`,
    fiscalYear: sheet.fiscalYear,
    columns: orgColumnsToPdfColumns(ORG_BUDGET_TRACKING_COLUMNS),
    rows: sheet.rows.map(trackingRowToPrintValues),
    notes: sheet.notes,
    orientation: 'landscape',
    blankRowCountWhenEmpty: 10,
    headerColor: `#${HEADER_FILL}`,
  });
  return saveBinaryFile(
    blob,
    sanitizeExportFileName(fileName || `پیگیری-بودجه-و-اجرا-${sheet.fiscalYear || 'جدید'}`, '.pdf'),
    'exports',
    'application/pdf'
  );
}

export async function printOrgBudgetProposalPdf(sheet: OrgBudgetProposalSheet) {
  return printOrgBudgetLandscapePdf({
    title: sheet.sheetTitle || `فرم بودجه پیشنهادی سالانه (${sheet.fiscalYear})`,
    fiscalYear: sheet.fiscalYear,
    columns: ORG_BUDGET_PROPOSAL_COLUMNS,
    rows: sheet.rows.map(proposalRowToExcelValues),
    notes: sheet.notes,
  });
}

export async function printOrgBudgetTrackingPdf(sheet: OrgBudgetTrackingSheet) {
  return printOrgBudgetLandscapePdf({
    title: sheet.sheetTitle || `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${sheet.fiscalYear})`,
    fiscalYear: sheet.fiscalYear,
    columns: ORG_BUDGET_TRACKING_COLUMNS,
    rows: sheet.rows.map(trackingRowToPrintValues),
    notes: sheet.notes,
  });
}
