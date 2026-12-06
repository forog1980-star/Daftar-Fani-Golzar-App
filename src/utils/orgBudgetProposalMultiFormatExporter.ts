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
import { sanitizeExportFileName } from './exportEngine';
import {
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  formatJalaliDate,
  formatPercent,
  sanitizeCsvOrXml,
  sanitizeNumericInputString,
  splitRtlTextWithLtrTokens,
  todayIsoDate,
  toPersianDigits,
} from './format';
import {
  computeCostItemTotalMillionRial,
  ORG_BUDGET_SEASONS,
  OrgBudgetProposalRow,
  OrgBudgetProposalSheet,
  parseProposalRowBudgetMillionRial,
  summarizeCostAnalysis,
  summarizeOperationalPlan,
  summarizeOrgBudgetProposalSheet,
} from './orgBudgetForms';
import {
  DEFAULT_SINGLE_ROW_EXPORT_OPTIONS,
  ProposalExportSelection,
  SingleProposalRowExportOptions,
} from './orgBudgetProposalReportExporter';
import { saveBinaryFile, SaveFileOutcome } from './platformBridge';

const WORD_FONT = 'B Zar';
const INK_DARK = '1D3250';
const INK_TEXT = '263448';
const INK_MUTED = '5B6573';
const TEAL_HEADER = '2E524E';
const NAVY_HEADER = '243B5A';
const GOLD_HEADER = '785616';
const SOFT_CREAM = 'FAF8F3';
const SOFT_GOLD = 'FDF8EA';
const SOFT_SAGE = 'F4F8F5';
const BORDER_HEX = 'CFC9BC';

const A4_PORTRAIT_W = 11906;
const A4_PORTRAIT_H = 16838;
const MARGIN_SIDE = 720;
const CONTENT_W = A4_PORTRAIT_W - MARGIN_SIDE * 2; // 10466 twips

function fmtNum(val: number, maxDecimals = 2): string {
  const clean = formatCleanNumericString(val, maxDecimals) || '0';
  return toPersianDigits(formatGroupedNumericString(clean));
}

function fmtRawNumStr(raw: string | undefined | null): string {
  const clean = sanitizeNumericInputString(String(raw ?? ''), { allowDecimal: true });
  if (!clean) return '—';
  return toPersianDigits(formatGroupedNumericString(clean));
}

function fmtDate(iso: string | undefined | null): string {
  if (!iso || !iso.trim()) return '—';
  const j = formatJalaliDate(iso);
  return j && j !== '—' ? toPersianDigits(j) : toPersianDigits(iso);
}

function continuityLabel(row: OrgBudgetProposalRow): string {
  if (row.continuous && row.nonContinuous) return 'مستمر و غیرمستمر';
  if (row.continuous) return 'مستمر';
  if (row.nonContinuous) return 'غیرمستمر';
  return 'مشخص‌نشده';
}

function makeRuns(
  text: string,
  opts?: { bold?: boolean; size?: number; color?: string }
): TextRun[] {
  const content = String(text ?? '');
  return splitRtlTextWithLtrTokens(content).map(
    (seg) =>
      new TextRun({
        text: seg.text,
        font: {
          name: WORD_FONT,
          cs: WORD_FONT,
          ascii: WORD_FONT,
          hAnsi: WORD_FONT,
          eastAsia: WORD_FONT,
        },
        bold: opts?.bold ?? false,
        size: opts?.size ?? 22,
        color: opts?.color ?? INK_TEXT,
        rightToLeft: !seg.isLtr,
        language: { bidirectional: 'fa-IR' },
      })
  );
}

function makePara(
  text: string,
  opts?: {
    bold?: boolean;
    size?: number;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    before?: number;
    after?: number;
  }
): Paragraph {
  return new Paragraph({
    bidirectional: true,
    alignment: opts?.align ?? AlignmentType.RIGHT,
    spacing: {
      before: opts?.before ?? 40,
      after: opts?.after ?? 60,
      line: 280,
    },
    children: makeRuns(text, opts),
  });
}

function makeSectionBanner(title: string, fillHex: string): Table {
  return new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: [CONTENT_W],
    width: { size: CONTENT_W, type: WidthType.DXA },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: fillHex },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: fillHex },
      left: { style: BorderStyle.SINGLE, size: 6, color: fillHex },
      right: { style: BorderStyle.SINGLE, size: 6, color: fillHex },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: CONTENT_W, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, fill: fillHex, color: 'auto' },
            margins: { top: 80, bottom: 80, left: 140, right: 140 },
            children: [
              makePara(title, {
                bold: true,
                size: 24,
                color: 'FFFFFF',
                align: AlignmentType.RIGHT,
                before: 0,
                after: 0,
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

const TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HEX },
};

/**
 * Builds a clean visual-RTL Word table. Columns are passed in logical RTL order (index 0 = rightmost column).
 * Reverses column arrays visually so Microsoft Word & LibreOffice render them strictly right-to-left.
 */
function buildRtlWordTable(opts: {
  headers: string[];
  rows: string[][];
  weights: number[];
  headerFill?: string;
  aligns?: Array<'right' | 'center'>;
  fontSize?: number;
}): Table {
  const headerFill = opts.headerFill ?? TEAL_HEADER;
  const fontSize = opts.fontSize ?? 20;
  const visualHeaders = [...opts.headers].reverse();
  const visualWeights = [...opts.weights].reverse();
  const visualAligns = opts.aligns ? [...opts.aligns].reverse() : visualHeaders.map(() => 'center' as const);
  const sumW = visualWeights.reduce((s, w) => s + w, 0) || 1;
  const colWidths = visualWeights.map((w) => Math.floor((w / sumW) * CONTENT_W));
  // Fix rounding remainder on rightmost column
  const used = colWidths.reduce((s, w) => s + w, 0);
  if (colWidths.length > 0) {
    colWidths[colWidths.length - 1] += CONTENT_W - used;
  }

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: visualHeaders.map(
      (label, idx) =>
        new TableCell({
          width: { size: colWidths[idx], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { type: ShadingType.CLEAR, fill: headerFill, color: 'auto' },
          margins: { top: 70, bottom: 70, left: 70, right: 70 },
          children: [
            makePara(label, {
              bold: true,
              size: fontSize,
              color: 'FFFFFF',
              align: AlignmentType.CENTER,
              before: 0,
              after: 0,
            }),
          ],
        })
    ),
  });

  const dataRows = opts.rows.map((logicalRow, rIdx) => {
    const visualCells = [...logicalRow].reverse();
    const fill = rIdx % 2 === 1 ? SOFT_CREAM : 'FFFFFF';
    return new TableRow({
      cantSplit: true,
      children: visualCells.map(
        (val, cIdx) =>
          new TableCell({
            width: { size: colWidths[cIdx], type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            shading: { type: ShadingType.CLEAR, fill, color: 'auto' },
            margins: { top: 60, bottom: 60, left: 75, right: 75 },
            children: [
              makePara(val || '—', {
                size: fontSize,
                color: INK_TEXT,
                align: visualAligns[cIdx] === 'right' ? AlignmentType.RIGHT : AlignmentType.CENTER,
                before: 0,
                after: 0,
              }),
            ],
          })
      ),
    });
  });

  return new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: colWidths,
    width: { size: CONTENT_W, type: WidthType.DXA },
    borders: TABLE_BORDERS,
    rows: [headerRow, ...dataRows],
  });
}

function buildKeyValueTable(
  pairs: Array<{ label: string; value: string }>,
  labelFill = SOFT_CREAM
): Table {
  const valueW = Math.round(CONTENT_W * 0.72);
  const labelW = CONTENT_W - valueW;
  const colWidths = [valueW, labelW]; // visual left = value, visual right = label

  return new Table({
    layout: TableLayoutType.FIXED,
    columnWidths: colWidths,
    width: { size: CONTENT_W, type: WidthType.DXA },
    borders: TABLE_BORDERS,
    rows: pairs.map(
      (p) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: valueW, type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: { type: ShadingType.CLEAR, fill: 'FFFFFF', color: 'auto' },
              margins: { top: 65, bottom: 65, left: 100, right: 100 },
              children: [
                makePara(p.value || '—', {
                  size: 21,
                  color: INK_TEXT,
                  align: AlignmentType.RIGHT,
                  before: 0,
                  after: 0,
                }),
              ],
            }),
            new TableCell({
              width: { size: labelW, type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              shading: { type: ShadingType.CLEAR, fill: labelFill, color: 'auto' },
              margins: { top: 65, bottom: 65, left: 100, right: 100 },
              children: [
                makePara(p.label, {
                  bold: true,
                  size: 21,
                  color: INK_DARK,
                  align: AlignmentType.RIGHT,
                  before: 0,
                  after: 0,
                }),
              ],
            }),
          ],
        })
    ),
  });
}

function appendSingleRowWordChildren(
  children: Array<Paragraph | Table>,
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  options: SingleProposalRowExportOptions
) {
  const numBudget = parseProposalRowBudgetMillionRial(row.estimatedBudgetMillionRial);
  const sheetSummary = summarizeOrgBudgetProposalSheet(sheet);
  const sharePercent =
    sheetSummary.totalMillionRial > 0 && numBudget > 0
      ? Number(((numBudget / sheetSummary.totalMillionRial) * 100).toFixed(1))
      : 0;
  const tomanWords = numBudget > 0 ? formatCurrencyWordsHelper(numBudget, 'میلیون ریال') : '—';
  const codeText = row.prevCode.trim() ? toPersianDigits(row.prevCode.trim()) : 'ثبت‌نشده';
  const titleText = row.proposedTitle || row.prevProjectTitle || 'عنوان پیشنهادی ثبت نشده';

  children.push(
    makePara(`پرونده کامل کد بودجه — ${titleText}`, {
      bold: true,
      size: 28,
      color: NAVY_HEADER,
      align: AlignmentType.RIGHT,
      before: 40,
      after: 40,
    }),
    makePara(
      `ردیف ${toPersianDigits(rowIndex + 1)}  |  کد بودجه: ${codeText}  |  سال مالی: ${toPersianDigits(
        sheet.fiscalYear || '—'
      )}  |  معاونت متولی: ${row.department || '—'}  |  تاریخ خروجی: ${formatJalaliDate(todayIsoDate())}`,
      {
        size: 20,
        color: INK_MUTED,
        align: AlignmentType.RIGHT,
        before: 0,
        after: 140,
      }
    )
  );

  // Section 1: Base Info
  if (options.includeBaseInfo) {
    children.push(
      makeSectionBanner('۱. اطلاعات پایه و مشخصات کد بودجه', NAVY_HEADER),
      makePara('', { before: 40, after: 20 }),
      buildKeyValueTable(
        [
          {
            label: 'برآورد بودجه سال جدید',
            value:
              numBudget > 0
                ? `${fmtNum(numBudget)} میلیون ریال (${tomanWords})`
                : 'ثبت‌نشده',
          },
          {
            label: 'سهم از کل بودجه فرم',
            value: numBudget > 0 ? formatPercent(sharePercent) : '—',
          },
          { label: 'وضعیت استمرار', value: continuityLabel(row) },
          { label: 'پروژه / اقدام سال قبل', value: row.prevProjectTitle || '—' },
          { label: 'کد سال قبل', value: codeText },
          { label: 'شرح سال قبل', value: row.prevDescription || '—' },
          { label: 'عنوان پیشنهادی سال جدید', value: row.proposedTitle || '—' },
          { label: 'معاونت / اداره متولی', value: row.department || '—' },
          { label: 'شرح جزئیات سال جدید', value: row.proposedDetails || '—' },
          {
            label: 'اولویت‌ها (۱ / ۲ / ۳)',
            value: `اولویت ۱: ${row.priority1 ? toPersianDigits(row.priority1) : '—'}   |   اولویت ۲: ${
              row.priority2 ? toPersianDigits(row.priority2) : '—'
            }   |   اولویت ۳: ${row.priority3 ? toPersianDigits(row.priority3) : '—'}`,
          },
          {
            label: 'واحد و حجم سال قبل',
            value: `${row.prevUnit || '—'}  —  مقدار: ${row.prevVolume ? toPersianDigits(row.prevVolume) : '—'}`,
          },
          {
            label: 'واحد و حجم سال جدید',
            value: `${row.newUnit || '—'}  —  مقدار: ${row.newVolume ? toPersianDigits(row.newVolume) : '—'}`,
          },
        ],
        SOFT_CREAM
      ),
      makePara('', { before: 60, after: 40 }),
      buildRtlWordTable({
        headers: ['سهم بهار', 'سهم تابستان', 'سهم پاییز', 'سهم زمستان'],
        rows: [
          [
            row.springShare ? toPersianDigits(row.springShare) : '—',
            row.summerShare ? toPersianDigits(row.summerShare) : '—',
            row.autumnShare ? toPersianDigits(row.autumnShare) : '—',
            row.winterShare ? toPersianDigits(row.winterShare) : '—',
          ],
        ],
        weights: [1, 1, 1, 1],
        headerFill: NAVY_HEADER,
      }),
      makePara('', { before: 120, after: 60 })
    );
  }

  // Section 2: Operational Plan & Principles
  if (options.includeOperationalPlan) {
    const plan = row.operationalPlan;
    const opSummary = summarizeOperationalPlan(plan);
    children.push(
      makeSectionBanner('۲. برنامه عملیاتی و اصول اجرایی', TEAL_HEADER),
      makePara('', { before: 40, after: 20 })
    );

    if (!opSummary.hasContent) {
      children.push(
        makePara('هنوز برنامه عملیاتی یا اصول اجرایی برای این کد بودجه ثبت نشده است.', {
          color: INK_MUTED,
          size: 21,
          before: 40,
          after: 120,
        })
      );
    } else {
      const seasonSummaryText = ORG_BUDGET_SEASONS.map(
        (s) =>
          `${s}: ${toPersianDigits(opSummary.bySeason[s].count)} گام (${toPersianDigits(
            opSummary.bySeason[s].weight
          )}٪)`
      ).join('   |   ');

      children.push(
        buildKeyValueTable(
          [
            {
              label: 'خلاصه برنامه عملیاتی',
              value: `${toPersianDigits(opSummary.stepCount)} گام اجرایی  |  جمع وزن‌ها: ${toPersianDigits(
                opSummary.totalWeight
              )}٪ ${opSummary.isWeightBalanced ? '(متوازن ۱۰۰٪)' : ''}`,
            },
            { label: 'توزیع فصلی گام‌ها', value: seasonSummaryText },
            { label: 'اهداف و خروجی‌های کلان', value: plan?.objectives?.trim() || '—' },
            { label: 'اصول، ضوابط و استانداردهای اجرایی', value: plan?.principles?.trim() || '—' },
            {
              label: 'پیش‌نیازها، وابستگی‌ها و ریسک‌ها',
              value: plan?.prerequisitesAndRisks?.trim() || '—',
            },
          ],
          SOFT_SAGE
        ),
        makePara('', { before: 80, after: 40 })
      );

      if (plan && plan.steps.length > 0) {
        children.push(
          buildRtlWordTable({
            headers: [
              'ردیف',
              'شرح گام اجرایی',
              'فصل',
              'تاریخ شروع',
              'تاریخ پایان',
              'وزن ٪',
              'مسئول اجرا',
              'خروجی / مستند',
              'وضعیت',
            ],
            rows: plan.steps.map((st, sIdx) => [
              toPersianDigits(sIdx + 1),
              st.title || '—',
              st.season || '—',
              fmtDate(st.startDate),
              fmtDate(st.endDate),
              st.weightPercent ? `${toPersianDigits(st.weightPercent)}٪` : '—',
              st.responsible || '—',
              st.deliverable || '—',
              st.status || '—',
            ]),
            weights: [0.6, 2.3, 0.9, 1.1, 1.1, 0.8, 1.3, 1.8, 1.2],
            aligns: ['center', 'right', 'center', 'center', 'center', 'center', 'right', 'right', 'center'],
            headerFill: TEAL_HEADER,
            fontSize: 18,
          })
        );
      }
      children.push(makePara('', { before: 120, after: 60 }));
    }
  }

  // Section 3: Cost & Historical Analysis
  if (options.includeCostAnalysis) {
    const analysis = row.costAnalysis;
    const costSummary = summarizeCostAnalysis(analysis, row.estimatedBudgetMillionRial);
    children.push(
      makeSectionBanner('۳. آنالیز هزینه‌ای و سوابق تاریخی', GOLD_HEADER),
      makePara('', { before: 40, after: 20 })
    );

    if (!costSummary.hasContent) {
      children.push(
        makePara('هنوز آنالیز هزینه‌ای یا سابقه تاریخی برای این کد بودجه ثبت نشده است.', {
          color: INK_MUTED,
          size: 21,
          before: 40,
          after: 120,
        })
      );
    } else {
      const varianceText =
        costSummary.budgetEstimateMillionRial > 0
          ? `${costSummary.varianceMillionRial > 0 ? '+' : ''}${fmtNum(
              costSummary.varianceMillionRial
            )} میلیون ریال${
              costSummary.variancePercent !== null
                ? ` (${costSummary.variancePercent > 0 ? '+' : ''}${toPersianDigits(
                    costSummary.variancePercent
                  )}٪)`
                : ''
            }`
          : '—';

      children.push(
        buildKeyValueTable(
          [
            {
              label: 'جمع کل ریزهزینه‌های آنالیز',
              value:
                costSummary.totalMillionRial > 0
                  ? `${fmtNum(costSummary.totalMillionRial)} میلیون ریال (${formatCurrencyWordsHelper(
                      costSummary.totalMillionRial,
                      'میلیون ریال'
                    )})`
                  : '۰ میلیون ریال',
            },
            {
              label: 'مقایسه با برآورد بودجه کد',
              value: `برآورد کد: ${fmtNum(costSummary.budgetEstimateMillionRial)} میلیون ریال  |  اختلاف: ${varianceText}`,
            },
            {
              label: 'مبنای قیمت‌گذاری و تاریخ آنالیز',
              value: `${analysis?.pricingBasis || 'مشخص‌نشده'}  |  تاریخ آنالیز: ${fmtDate(
                analysis?.analysisDate
              )}`,
            },
            {
              label: 'توضیحات توجیهی هزینه‌ای و تاریخی',
              value: analysis?.justificationNotes?.trim() || '—',
            },
          ],
          SOFT_GOLD
        ),
        makePara('', { before: 80, after: 40 })
      );

      if (analysis && analysis.costItems.length > 0) {
        children.push(
          makePara('جدول ریز اقلام هزینه‌ای (میلیون ریال):', {
            bold: true,
            size: 22,
            color: GOLD_HEADER,
            before: 40,
            after: 40,
          }),
          buildRtlWordTable({
            headers: [
              'ردیف',
              'شرح قلم هزینه',
              'دسته هزینه',
              'واحد',
              'تعداد / مقدار',
              'نرخ واحد (م.ر)',
              'جمع کل (م.ر)',
              'سهم ٪',
              'مرجع قیمت',
            ],
            rows: analysis.costItems.map((item, idx) => {
              const total = computeCostItemTotalMillionRial(item);
              const share =
                costSummary.totalMillionRial > 0 && total > 0
                  ? formatPercent(Number(((total / costSummary.totalMillionRial) * 100).toFixed(1)))
                  : '—';
              return [
                toPersianDigits(idx + 1),
                item.title || '—',
                item.category || '—',
                item.unit || '—',
                fmtRawNumStr(item.quantity),
                fmtRawNumStr(item.unitPriceMillionRial),
                total > 0 ? fmtNum(total) : '—',
                share,
                item.priceBasis || '—',
              ];
            }),
            weights: [0.55, 2.2, 1.5, 0.8, 0.9, 1.15, 1.2, 0.75, 1.3],
            aligns: ['center', 'right', 'center', 'center', 'center', 'center', 'center', 'center', 'right'],
            headerFill: GOLD_HEADER,
            fontSize: 18,
          }),
          makePara('', { before: 80, after: 40 })
        );
      }

      if (analysis && analysis.historicalRecords.length > 0) {
        children.push(
          makePara('سوابق تاریخی بودجه و عملکرد سال‌های قبل (میلیون ریال):', {
            bold: true,
            size: 22,
            color: NAVY_HEADER,
            before: 40,
            after: 40,
          }),
          buildRtlWordTable({
            headers: [
              'سال مالی',
              'بودجه مصوب (م.ر)',
              'عملکرد واقعی (م.ر)',
              'تحقق ٪',
              'تاریخ مرجع',
              'تورم / تعدیل ٪',
              'علت تغییر / انحراف',
            ],
            rows: analysis.historicalRecords.map((rec) => {
              const app = parseProposalRowBudgetMillionRial(rec.approvedMillionRial);
              const act = parseProposalRowBudgetMillionRial(rec.actualMillionRial);
              const realPct =
                app > 0 && act > 0 ? formatPercent(Number(((act / app) * 100).toFixed(1))) : '—';
              return [
                rec.fiscalYear ? toPersianDigits(rec.fiscalYear) : '—',
                fmtRawNumStr(rec.approvedMillionRial),
                fmtRawNumStr(rec.actualMillionRial),
                realPct,
                fmtDate(rec.referenceDate),
                rec.inflationOrAdjustmentPercent
                  ? `${toPersianDigits(rec.inflationOrAdjustmentPercent)}٪`
                  : '—',
                rec.varianceReason || '—',
              ];
            }),
            weights: [0.9, 1.3, 1.3, 0.9, 1.15, 1.0, 2.5],
            aligns: ['center', 'center', 'center', 'center', 'center', 'center', 'right'],
            headerFill: NAVY_HEADER,
            fontSize: 18,
          })
        );
      }
    }
  }
}

export async function buildSingleProposalRowWordBlob(
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  options: SingleProposalRowExportOptions = DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
): Promise<Blob> {
  const children: Array<Paragraph | Table> = [];
  appendSingleRowWordChildren(children, sheet, row, rowIndex, options);

  const doc = new Document({
    creator: 'دفتر فنی اداره گلزار شهدا',
    title: row.proposedTitle || `پرونده کد بودجه ${row.prevCode || rowIndex + 1}`,
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_PORTRAIT_W,
              height: A4_PORTRAIT_H,
              orientation: PageOrientation.PORTRAIT,
            },
            margin: {
              top: 640,
              bottom: 640,
              left: MARGIN_SIDE,
              right: MARGIN_SIDE,
            },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function exportSingleProposalRowWord(
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  options: SingleProposalRowExportOptions = DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
): Promise<SaveFileOutcome> {
  const blob = await buildSingleProposalRowWordBlob(sheet, row, rowIndex, options);
  const codePart = row.prevCode.trim() || `ردیف-${rowIndex + 1}`;
  const name = sanitizeExportFileName(
    `پرونده-کد-بودجه-${codePart}-${sheet.fiscalYear || 'جدید'}`,
    '.docx'
  );
  return saveBinaryFile(
    blob,
    name,
    'exports',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

/**
 * Selective full-sheet Word (.docx) export honoring ProposalExportSelection.
 */
export async function buildSelectiveProposalWordBlob(
  sheet: OrgBudgetProposalSheet,
  selection: ProposalExportSelection
): Promise<Blob> {
  const summary = summarizeOrgBudgetProposalSheet(sheet);
  const children: Array<Paragraph | Table> = [
    makePara(sheet.sheetTitle || `گزارش بودجه پیشنهادی سالانه (${sheet.fiscalYear})`, {
      bold: true,
      size: 28,
      color: NAVY_HEADER,
      before: 20,
      after: 40,
    }),
    makePara(
      `سال مالی: ${toPersianDigits(sheet.fiscalYear || '—')}  |  تعداد کل ردیف‌ها: ${toPersianDigits(
        sheet.rows.length
      )}  |  تاریخ خروجی: ${formatJalaliDate(todayIsoDate())}`,
      { size: 20, color: INK_MUTED, before: 0, after: 140 }
    ),
  ];

  if (selection.includeSummaryKpis) {
    children.push(
      makeSectionBanner('خلاصه آماری بودجه پیشنهادی', NAVY_HEADER),
      makePara('', { before: 40, after: 20 }),
      buildKeyValueTable([
        {
          label: 'جمع کل بودجه پیشنهادی',
          value: `${fmtNum(summary.totalMillionRial)} میلیون ریال (${formatCurrencyWordsHelper(
            summary.totalMillionRial,
            'میلیون ریال'
          )})`,
        },
        {
          label: 'تعداد ردیف‌ها و کدهای فعال',
          value: `${toPersianDigits(summary.totalRows)} ردیف (${toPersianDigits(
            summary.pricedRowsCount
          )} ردیف دارای مبلغ)  |  ${toPersianDigits(summary.codeGroups.length)} کد بودجه`,
        },
      ]),
      makePara('', { before: 100, after: 40 })
    );
  }

  if (selection.includeCodeBreakdown || selection.includeDonutChart || selection.includeBarChart) {
    children.push(
      makeSectionBanner('وضعیت بودجه به تفکیک کد پروژه', TEAL_HEADER),
      makePara('', { before: 40, after: 20 }),
      buildRtlWordTable({
        headers: ['ردیف', 'کد بودجه', 'عنوان پروژه / اقدام', 'معاونت متولی', 'مبلغ (میلیون ریال)', 'سهم ٪'],
        rows: sheet.rows.map((r, idx) => {
          const val = parseProposalRowBudgetMillionRial(r.estimatedBudgetMillionRial);
          const pct =
            summary.totalMillionRial > 0 && val > 0
              ? formatPercent(Number(((val / summary.totalMillionRial) * 100).toFixed(1)))
              : '—';
          return [
            toPersianDigits(idx + 1),
            r.prevCode.trim() ? toPersianDigits(r.prevCode.trim()) : '—',
            r.proposedTitle || r.prevProjectTitle || '—',
            r.department || '—',
            val > 0 ? fmtNum(val) : '—',
            pct,
          ];
        }),
        weights: [0.6, 1.2, 2.8, 1.6, 1.5, 0.9],
        aligns: ['center', 'center', 'right', 'right', 'center', 'center'],
        headerFill: TEAL_HEADER,
        fontSize: 19,
      }),
      makePara('', { before: 100, after: 40 })
    );
  }

  if (selection.includeProposalTable) {
    children.push(
      makeSectionBanner('فهرست کامل مشخصات ردیف‌های بودجه پیشنهادی', NAVY_HEADER),
      makePara('', { before: 40, after: 20 }),
      buildRtlWordTable({
        headers: [
          'ردیف',
          'کد',
          'عنوان پیشنهادی',
          'معاونت',
          'اولویت ۱',
          'واحد/حجم جدید',
          'توزیع فصلی (ب/ت/پ/ز)',
          'برآورد (م.ر)',
          'استمرار',
        ],
        rows: sheet.rows.map((r, idx) => [
          toPersianDigits(idx + 1),
          r.prevCode.trim() ? toPersianDigits(r.prevCode.trim()) : '—',
          r.proposedTitle || r.prevProjectTitle || '—',
          r.department || '—',
          r.priority1 ? toPersianDigits(r.priority1) : '—',
          `${r.newUnit || '—'} (${r.newVolume ? toPersianDigits(r.newVolume) : '—'})`,
          `${r.springShare || '—'} / ${r.summerShare || '—'} / ${r.autumnShare || '—'} / ${
            r.winterShare || '—'
          }`,
          fmtRawNumStr(r.estimatedBudgetMillionRial),
          continuityLabel(r),
        ]),
        weights: [0.55, 1.0, 2.2, 1.3, 0.7, 1.2, 1.4, 1.15, 0.9],
        aligns: ['center', 'center', 'right', 'right', 'center', 'center', 'center', 'center', 'center'],
        headerFill: NAVY_HEADER,
        fontSize: 17,
      }),
      makePara('', { before: 100, after: 40 })
    );
  }

  if (selection.includeOperationalPlans || selection.includeCostAnalyses) {
    sheet.rows.forEach((row, idx) => {
      const hasOp =
        Boolean(selection.includeOperationalPlans) &&
        summarizeOperationalPlan(row.operationalPlan).hasContent;
      const hasCost =
        Boolean(selection.includeCostAnalyses) &&
        summarizeCostAnalysis(row.costAnalysis, row.estimatedBudgetMillionRial).hasContent;
      if (!hasOp && !hasCost) return;
      appendSingleRowWordChildren(children, sheet, row, idx, {
        includeBaseInfo: false,
        includeOperationalPlan: hasOp,
        includeCostAnalysis: hasCost,
      });
    });
  }

  if (sheet.notes.trim()) {
    children.push(
      makePara(`ملاحظات فرم: ${sheet.notes.trim()}`, {
        size: 20,
        color: INK_MUTED,
        before: 80,
        after: 40,
      })
    );
  }

  const doc = new Document({
    creator: 'دفتر فنی اداره گلزار شهدا',
    title: sheet.sheetTitle || 'گزارش بودجه پیشنهادی',
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_PORTRAIT_W,
              height: A4_PORTRAIT_H,
              orientation: PageOrientation.PORTRAIT,
            },
            margin: {
              top: 640,
              bottom: 640,
              left: MARGIN_SIDE,
              right: MARGIN_SIDE,
            },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function exportSelectiveProposalWord(
  sheet: OrgBudgetProposalSheet,
  selection: ProposalExportSelection
): Promise<SaveFileOutcome> {
  const blob = await buildSelectiveProposalWordBlob(sheet, selection);
  const name = sanitizeExportFileName(
    `گزارش-بودجه-پیشنهادی-${sheet.fiscalYear || 'جدید'}`,
    '.docx'
  );
  return saveBinaryFile(
    blob,
    name,
    'exports',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

// ============================================================================
// Multi-Sheet RTL Excel (.xlsx) Exporter for Single Budget Code Dossier
// ============================================================================

function excelColLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

interface ExcelCellSpec {
  value: string | number;
  style?: number; // 1=header, 2=text-even, 3=text-odd, 4=center-even, 5=center-odd, 6=num-even, 7=num-odd, 8=banner
}

interface ExcelWorksheetSpec {
  name: string;
  colWidths: number[];
  rows: Array<{ height?: number; cells: ExcelCellSpec[] }>;
}

function buildMultiSheetXlsxStyles(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="11"/><color rgb="FF222B35"/><name val="B Zar"/><family val="2"/><charset val="178"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="B Zar"/><family val="2"/><charset val="178"/></font>
    <font><sz val="10"/><color rgb="FF222B35"/><name val="B Zar"/><family val="2"/><charset val="178"/></font>
    <font><b/><sz val="12"/><color rgb="FF1D3250"/><name val="B Zar"/><family val="2"/><charset val="178"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF2E524E"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF9F8F4"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFDF8EA"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF223E3B"/></left>
      <right style="thin"><color rgb="FF223E3B"/></right>
      <top style="thin"><color rgb="FF223E3B"/></top>
      <bottom style="medium"><color rgb="FF223E3B"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFD4CFC2"/></left>
      <right style="thin"><color rgb="FFD4CFC2"/></right>
      <top style="thin"><color rgb="FFD4CFC2"/></top>
      <bottom style="thin"><color rgb="FFD4CFC2"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="9">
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
    <xf numFmtId="4" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="4" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="3" fillId="5" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/>
    </xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
}

function buildWorksheetXml(spec: ExcelWorksheetSpec): string {
  const colCount = Math.max(1, spec.colWidths.length);
  const rowCount = Math.max(1, spec.rows.length);
  const lastCol = excelColLetter(colCount - 1);

  const colsXml = spec.colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const rowsXml = spec.rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const ht = row.height ?? 26;
      const cellsXml = row.cells
        .map((cell, cIdx) => {
          const ref = `${excelColLetter(cIdx)}${rowNum}`;
          const st = cell.style ?? 2;
          if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
            return `<c r="${ref}" t="n" s="${st}"><v>${cell.value}</v></c>`;
          }
          const txt = String(cell.value ?? '');
          if (!txt) {
            return `<c r="${ref}" s="${st}"/>`;
          }
          return `<c r="${ref}" t="inlineStr" s="${st}"><is><t xml:space="preserve">${sanitizeCsvOrXml(
            txt
          )}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}" ht="${ht}" customHeight="1">${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:${lastCol}${rowCount}"/>
  <sheetViews>
    <sheetView rightToLeft="1" workbookViewId="0" showGridLines="1"/>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="24"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
  <pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

async function packMultiSheetXlsx(title: string, sheets: ExcelWorksheetSpec[]): Promise<Blob> {
  const zip = new JSZip();
  const isoNow = new Date().toISOString();

  const sheetOverrides = sheets
    .map(
      (_, i) =>
        `  <Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${sheetOverrides}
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
  <dc:title>${sanitizeCsvOrXml(title)}</dc:title>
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

  const sheetsTags = sheets
    .map((s, i) => {
      const safeName = s.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `برگه ${i + 1}`;
      return `    <sheet name="${sanitizeCsvOrXml(safeName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`;
    })
    .join('\n');

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews>
    <workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000" activeTab="0"/>
  </bookViews>
  <sheets>
${sheetsTags}
  </sheets>
</workbook>`
  );

  const sheetRels = sheets
    .map(
      (_, i) =>
        `  <Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n');

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
${sheetRels}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file('xl/styles.xml', buildMultiSheetXlsxStyles());
  sheets.forEach((s, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, buildWorksheetXml(s));
  });

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function parseExcelNumOrStr(raw: string | undefined | null): string | number {
  const clean = sanitizeNumericInputString(String(raw ?? ''), { allowDecimal: true });
  if (!clean) return String(raw ?? '').trim() || '';
  const n = Number(clean);
  return Number.isFinite(n) ? n : clean;
}

export async function buildSingleProposalRowExcelBlob(
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  options: SingleProposalRowExportOptions = DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
): Promise<Blob> {
  const worksheets: ExcelWorksheetSpec[] = [];
  const numBudget = parseProposalRowBudgetMillionRial(row.estimatedBudgetMillionRial);
  const sheetSummary = summarizeOrgBudgetProposalSheet(sheet);
  const sharePercent =
    sheetSummary.totalMillionRial > 0 && numBudget > 0
      ? Number(((numBudget / sheetSummary.totalMillionRial) * 100).toFixed(1))
      : 0;
  const codeText = row.prevCode.trim() || `ردیف ${rowIndex + 1}`;
  const titleText = row.proposedTitle || row.prevProjectTitle || 'عنوان پیشنهادی ثبت نشده';

  if (options.includeBaseInfo) {
    const kvRows: Array<[string, string | number, boolean?]> = [
      ['عنوان پیشنهادی پروژه / اقدام', titleText],
      ['کد سال قبل', row.prevCode.trim() || '—'],
      ['سال مالی', sheet.fiscalYear || '—'],
      ['معاونت / اداره متولی', row.department || '—'],
      ['برآورد بودجه سال جدید (میلیون ریال)', numBudget > 0 ? numBudget : '—', numBudget > 0],
      ['معادل تومانی به حروف', numBudget > 0 ? formatCurrencyWordsHelper(numBudget, 'میلیون ریال') : '—'],
      ['سهم از کل بودجه فرم', numBudget > 0 ? `${sharePercent}%` : '—'],
      ['وضعیت استمرار', continuityLabel(row)],
      ['پروژه / اقدام سال قبل', row.prevProjectTitle || '—'],
      ['شرح سال قبل', row.prevDescription || '—'],
      ['شرح جزئیات سال جدید', row.proposedDetails || '—'],
      ['اولویت ۱', row.priority1 || '—'],
      ['اولویت ۲', row.priority2 || '—'],
      ['اولویت ۳', row.priority3 || '—'],
      ['واحد سنجش سال قبل', row.prevUnit || '—'],
      ['مقدار / حجم سال قبل', row.prevVolume || '—'],
      ['واحد سنجش سال جدید', row.newUnit || '—'],
      ['مقدار / حجم سال جدید', row.newVolume || '—'],
      ['سهم بهار', row.springShare || '—'],
      ['سهم تابستان', row.summerShare || '—'],
      ['سهم پاییز', row.autumnShare || '—'],
      ['سهم زمستان', row.winterShare || '—'],
    ];

    worksheets.push({
      name: 'اطلاعات پایه کد',
      colWidths: [34, 62],
      rows: [
        {
          height: 34,
          cells: [
            { value: 'عنوان فیلد', style: 1 },
            { value: `مقدار ثبت‌شده — کد ${codeText}`, style: 1 },
          ],
        },
        ...kvRows.map(([k, v, isNum], idx) => ({
          height: String(v).length > 80 ? 48 : 26,
          cells: [
            { value: k, style: idx % 2 === 1 ? 3 : 2 },
            { value: v, style: isNum ? (idx % 2 === 1 ? 7 : 6) : idx % 2 === 1 ? 3 : 2 },
          ],
        })),
      ],
    });
  }

  if (options.includeOperationalPlan) {
    const plan = row.operationalPlan;
    const opSummary = summarizeOperationalPlan(plan);
    const rows: ExcelWorksheetSpec['rows'] = [
      {
        height: 32,
        cells: [
          { value: `برنامه عملیاتی و اصول اجرایی — ${titleText} (کد ${codeText})`, style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
        ],
      },
      {
        height: 36,
        cells: [
          { value: 'اهداف کلان:', style: 3 },
          { value: plan?.objectives?.trim() || '—', style: 2 },
          { value: 'اصول اجرایی:', style: 3 },
          { value: plan?.principles?.trim() || '—', style: 2 },
          { value: 'پیش‌نیاز و ریسک:', style: 3 },
          { value: plan?.prerequisitesAndRisks?.trim() || '—', style: 2 },
          { value: 'جمع وزن گام‌ها:', style: 3 },
          { value: `${opSummary.totalWeight}%`, style: 4 },
          { value: 'تعداد گام:', style: 3 },
          { value: opSummary.stepCount, style: 4 },
        ],
      },
      {
        height: 36,
        cells: [
          { value: 'ردیف', style: 1 },
          { value: 'شرح گام اجرایی', style: 1 },
          { value: 'فصل اجرا', style: 1 },
          { value: 'تاریخ شروع (شمسی)', style: 1 },
          { value: 'تاریخ پایان (شمسی)', style: 1 },
          { value: 'وزن ٪', style: 1 },
          { value: 'مسئول اجرا', style: 1 },
          { value: 'خروجی / مستند تحویلی', style: 1 },
          { value: 'وضعیت', style: 1 },
          { value: 'توضیحات', style: 1 },
        ],
      },
    ];

    const steps = plan?.steps ?? [];
    if (steps.length === 0) {
      rows.push({
        height: 28,
        cells: [{ value: 'گامی ثبت نشده است', style: 4 }],
      });
    } else {
      steps.forEach((st, idx) => {
        const odd = idx % 2 === 1;
        rows.push({
          height: 30,
          cells: [
            { value: idx + 1, style: odd ? 5 : 4 },
            { value: st.title || '', style: odd ? 3 : 2 },
            { value: st.season || '', style: odd ? 5 : 4 },
            { value: fmtDate(st.startDate), style: odd ? 5 : 4 },
            { value: fmtDate(st.endDate), style: odd ? 5 : 4 },
            { value: parseExcelNumOrStr(st.weightPercent), style: odd ? 5 : 4 },
            { value: st.responsible || '', style: odd ? 3 : 2 },
            { value: st.deliverable || '', style: odd ? 3 : 2 },
            { value: st.status || '', style: odd ? 5 : 4 },
            { value: st.notes || '', style: odd ? 3 : 2 },
          ],
        });
      });
    }

    worksheets.push({
      name: 'برنامه عملیاتی',
      colWidths: [8, 30, 12, 15, 15, 10, 18, 24, 15, 22],
      rows,
    });
  }

  if (options.includeCostAnalysis) {
    const analysis = row.costAnalysis;
    const costSummary = summarizeCostAnalysis(analysis, row.estimatedBudgetMillionRial);

    // Sheet 3a: Itemized Costs
    const costRows: ExcelWorksheetSpec['rows'] = [
      {
        height: 32,
        cells: [
          {
            value: `آنالیز هزینه‌ای — ${titleText} | مبنا: ${analysis?.pricingBasis || '—'} | تاریخ: ${fmtDate(
              analysis?.analysisDate
            )}`,
            style: 8,
          },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
        ],
      },
      {
        height: 36,
        cells: [
          { value: 'ردیف', style: 1 },
          { value: 'شرح قلم هزینه', style: 1 },
          { value: 'دسته هزینه', style: 1 },
          { value: 'واحد', style: 1 },
          { value: 'مقدار / تعداد', style: 1 },
          { value: 'نرخ واحد (میلیون ریال)', style: 1 },
          { value: 'جمع قلم (میلیون ریال)', style: 1 },
          { value: 'سهم ٪', style: 1 },
          { value: 'مرجع قیمت', style: 1 },
          { value: 'توضیحات', style: 1 },
        ],
      },
    ];

    const items = analysis?.costItems ?? [];
    items.forEach((item, idx) => {
      const odd = idx % 2 === 1;
      const total = computeCostItemTotalMillionRial(item);
      const share =
        costSummary.totalMillionRial > 0 && total > 0
          ? Number(((total / costSummary.totalMillionRial) * 100).toFixed(1))
          : 0;
      costRows.push({
        height: 28,
        cells: [
          { value: idx + 1, style: odd ? 5 : 4 },
          { value: item.title || '', style: odd ? 3 : 2 },
          { value: item.category || '', style: odd ? 5 : 4 },
          { value: item.unit || '', style: odd ? 5 : 4 },
          { value: parseExcelNumOrStr(item.quantity), style: odd ? 7 : 6 },
          { value: parseExcelNumOrStr(item.unitPriceMillionRial), style: odd ? 7 : 6 },
          { value: total, style: odd ? 7 : 6 },
          { value: share > 0 ? `${share}%` : '—', style: odd ? 5 : 4 },
          { value: item.priceBasis || '', style: odd ? 3 : 2 },
          { value: item.notes || '', style: odd ? 3 : 2 },
        ],
      });
    });

    costRows.push({
      height: 30,
      cells: [
        { value: '', style: 8 },
        { value: 'جمع کل آنالیز هزینه‌ای (میلیون ریال)', style: 8 },
        { value: '', style: 8 },
        { value: '', style: 8 },
        { value: '', style: 8 },
        { value: 'برآورد کد:', style: 8 },
        { value: costSummary.totalMillionRial, style: 6 },
        { value: '۱۰۰٪', style: 8 },
        { value: `برآورد فعلی: ${costSummary.budgetEstimateMillionRial}`, style: 8 },
        { value: `اختلاف: ${costSummary.varianceMillionRial}`, style: 8 },
      ],
    });

    worksheets.push({
      name: 'آنالیز هزینه‌ای',
      colWidths: [8, 28, 20, 11, 13, 18, 18, 10, 18, 24],
      rows: costRows,
    });

    // Sheet 3b: Historical Records
    const histRows: ExcelWorksheetSpec['rows'] = [
      {
        height: 32,
        cells: [
          { value: `سوابق تاریخی بودجه و عملکرد — ${titleText} (کد ${codeText})`, style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
          { value: '', style: 8 },
        ],
      },
      {
        height: 36,
        cells: [
          { value: 'سال مالی', style: 1 },
          { value: 'بودجه مصوب (میلیون ریال)', style: 1 },
          { value: 'عملکرد واقعی (میلیون ریال)', style: 1 },
          { value: 'درصد تحقق', style: 1 },
          { value: 'تاریخ مرجع (شمسی)', style: 1 },
          { value: 'نرخ تورم / تعدیل ٪', style: 1 },
          { value: 'علت تغییر / انحراف', style: 1 },
        ],
      },
    ];

    (analysis?.historicalRecords ?? []).forEach((rec, idx) => {
      const odd = idx % 2 === 1;
      const app = parseProposalRowBudgetMillionRial(rec.approvedMillionRial);
      const act = parseProposalRowBudgetMillionRial(rec.actualMillionRial);
      const realPct = app > 0 && act > 0 ? `${((act / app) * 100).toFixed(1)}%` : '—';
      histRows.push({
        height: 28,
        cells: [
          { value: rec.fiscalYear || '', style: odd ? 5 : 4 },
          { value: parseExcelNumOrStr(rec.approvedMillionRial), style: odd ? 7 : 6 },
          { value: parseExcelNumOrStr(rec.actualMillionRial), style: odd ? 7 : 6 },
          { value: realPct, style: odd ? 5 : 4 },
          { value: fmtDate(rec.referenceDate), style: odd ? 5 : 4 },
          { value: parseExcelNumOrStr(rec.inflationOrAdjustmentPercent), style: odd ? 5 : 4 },
          { value: rec.varianceReason || '', style: odd ? 3 : 2 },
        ],
      });
    });

    if (analysis?.justificationNotes?.trim()) {
      histRows.push({
        height: 44,
        cells: [
          { value: 'توضیحات توجیهی:', style: 8 },
          { value: analysis.justificationNotes.trim(), style: 2 },
        ],
      });
    }

    worksheets.push({
      name: 'سوابق تاریخی',
      colWidths: [14, 20, 20, 14, 16, 16, 40],
      rows: histRows,
    });
  }

  if (worksheets.length === 0) {
    return buildSingleProposalRowExcelBlob(sheet, row, rowIndex, {
      includeBaseInfo: true,
      includeOperationalPlan: false,
      includeCostAnalysis: false,
    });
  }

  return packMultiSheetXlsx(`پرونده کد بودجه ${codeText}`, worksheets);
}

export async function exportSingleProposalRowExcel(
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  options: SingleProposalRowExportOptions = DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
): Promise<SaveFileOutcome> {
  const blob = await buildSingleProposalRowExcelBlob(sheet, row, rowIndex, options);
  const codePart = row.prevCode.trim() || `ردیف-${rowIndex + 1}`;
  const name = sanitizeExportFileName(
    `پرونده-کد-بودجه-${codePart}-${sheet.fiscalYear || 'جدید'}`,
    '.xlsx'
  );
  return saveBinaryFile(
    blob,
    name,
    'exports',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}
