import {
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  formatJalaliDate,
  formatPercent,
  formatTomanEquivalentFromMillionRial,
  sanitizeCsvOrXml,
  sanitizeNumericInputString,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from './format';
import {
  computeCostItemTotalMillionRial,
  ORG_BUDGET_PROPOSAL_COLUMNS,
  OrgBudgetProposalRow,
  OrgBudgetProposalSheet,
  parseProposalRowBudgetMillionRial,
  summarizeCostAnalysis,
  summarizeOperationalPlan,
  summarizeOrgBudgetProposalSheet,
} from './orgBudgetForms';
import {
  formatScaledBudgetAmount,
  ProposalBreakdownScope,
  ProposalBudgetUnitScale,
} from '../components/budget/BudgetProposalStatusVisualizer';
import { sanitizeExportFileName } from './exportEngine';
import {
  buildPdfBlobFromRasterPages,
  buildTablePdfRasterPages,
  canvasToRasterPage,
  createHiResCanvas,
  orgColumnsToPdfColumns,
  PDF_A4_PORTRAIT_PT,
  PDF_FONT_FAMILY,
  PdfRasterPageInput,
  triggerImmediateIframePrint,
  wrapTextLines,
} from './pdfExporter';
import { detectRuntimePlatform, saveBinaryFile, SaveFileOutcome } from './platformBridge';

export interface ProposalExportSelection {
  includeSummaryKpis: boolean;
  includeDonutChart: boolean;
  includeCodeBreakdown: boolean;
  includeBarChart: boolean;
  includeProposalTable: boolean;
  includeOperationalPlans?: boolean;
  includeCostAnalyses?: boolean;
  unitScale: ProposalBudgetUnitScale;
  breakdownScope: ProposalBreakdownScope;
}

export const DEFAULT_PROPOSAL_EXPORT_SELECTION: ProposalExportSelection = {
  includeSummaryKpis: true,
  includeDonutChart: true,
  includeCodeBreakdown: true,
  includeBarChart: true,
  includeProposalTable: false,
  includeOperationalPlans: false,
  includeCostAnalyses: false,
  unitScale: 'million_rial',
  breakdownScope: 'by_row',
};

export interface SingleProposalRowExportOptions {
  includeBaseInfo: boolean;
  includeOperationalPlan: boolean;
  includeCostAnalysis: boolean;
}

export const DEFAULT_SINGLE_ROW_EXPORT_OPTIONS: SingleProposalRowExportOptions = {
  includeBaseInfo: true,
  includeOperationalPlan: true,
  includeCostAnalysis: true,
};

export function hasAnyProposalExportSection(selection: ProposalExportSelection): boolean {
  return Boolean(
    selection.includeSummaryKpis ||
      selection.includeDonutChart ||
      selection.includeCodeBreakdown ||
      selection.includeBarChart ||
      selection.includeProposalTable ||
      selection.includeOperationalPlans ||
      selection.includeCostAnalyses
  );
}

interface ReportVisualEntry {
  index: number;
  code: string;
  hasExplicitCode: boolean;
  primaryTitle: string;
  subtitle: string;
  rowCount: number;
  amountMillionRial: number;
  sharePercent: number;
  color: string;
  statusText: string;
}

function buildVisualEntries(
  sheet: OrgBudgetProposalSheet,
  _requestedScope?: ProposalBreakdownScope
): {
  summary: ReturnType<typeof summarizeOrgBudgetProposalSheet>;
  effectiveScope: ProposalBreakdownScope;
  entries: ReportVisualEntry[];
  pricedEntriesSorted: ReportVisualEntry[];
  largestEntry: ReportVisualEntry | null;
  explicitCodesCount: number;
} {
  const summary = summarizeOrgBudgetProposalSheet(sheet);
  const effectiveScope: ProposalBreakdownScope = 'by_row';

  const entries: ReportVisualEntry[] = summary.items.map((item) => {
    const continuity = item.continuous
      ? 'مستمر'
      : item.nonContinuous
        ? 'غیرمستمر'
        : '';
    const subtitleParts = [
      item.department,
      continuity,
      item.priority1 ? `اولویت ${toPersianDigits(item.priority1)}` : '',
    ].filter(Boolean);
    return {
      index: item.index,
      code: item.code,
      hasExplicitCode: Boolean(item.code),
      primaryTitle: item.title,
      subtitle: subtitleParts.join(' · '),
      rowCount: 1,
      amountMillionRial: item.amountMillionRial,
      sharePercent: item.sharePercent,
      color: item.color,
      statusText: item.amountMillionRial > 0 ? 'دارای برآورد' : 'بدون مبلغ برآورد',
    };
  });

  const pricedEntriesSorted = entries
    .filter((entry) => entry.amountMillionRial > 0)
    .sort((a, b) => b.amountMillionRial - a.amountMillionRial);

  const explicitCodesCount = summary.codeGroups.filter((g) => g.hasExplicitCode).length;

  return {
    summary,
    effectiveScope,
    entries,
    pricedEntriesSorted,
    largestEntry: pricedEntriesSorted[0] ?? null,
    explicitCodesCount,
  };
}

export interface RenderedChartPng {
  pngBytes: Uint8Array;
  logicalWidthPx: number;
  logicalHeightPx: number;
}

function canvasToPngUint8Array(canvas: HTMLCanvasElement): Uint8Array {
  const dataUrl = canvas.toDataURL('image/png');
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Renders the Proposal Donut Chart + complete per-row legend onto a crisp 2x high-DPI PNG
 * for lossless embedding inside Word (.docx) and Excel (.xlsx) exports.
 */
export function renderProposalDonutChartPng(
  sheet: OrgBudgetProposalSheet,
  unitScale: ProposalBudgetUnitScale
): RenderedChartPng {
  const { summary, pricedEntriesSorted } = buildVisualEntries(sheet, 'by_row');
  const totalFormatted = formatScaledBudgetAmount(summary.totalMillionRial, unitScale);

  const width = 1080;
  const padX = 28;
  const headerH = 54;
  const legendRowH = 34;
  const legendCount = Math.max(1, pricedEntriesSorted.length);
  const bodyH = Math.max(330, legendCount * legendRowH + 40);
  const height = headerH + bodyH + 24;

  const { canvas, ctx } = createHiResCanvas(width, height, 2);
  ctx.direction = 'rtl';

  // Outer card frame
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#DFD6C2';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // Header strip
  ctx.fillStyle = '#FAF8F3';
  ctx.fillRect(2, 2, width - 4, headerH - 2);
  ctx.strokeStyle = '#E6E1D6';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(2, headerH);
  ctx.lineTo(width - 2, headerH);
  ctx.stroke();

  ctx.fillStyle = '#1D3250';
  ctx.font = `bold 20px ${PDF_FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `نمودار دوناتی وضعیت بودجه سال ${toPersianDigits(sheet.fiscalYear || '—')} (تفکیک همه ردیف‌ها)`,
    width - padX,
    headerH / 2
  );

  ctx.fillStyle = '#5B6573';
  ctx.font = `14px ${PDF_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText(`شاخص: ${totalFormatted.unitText}  ·  جمع کل: ${totalFormatted.fullText}`, padX, headerH / 2);

  // Donut Ring on Right Side
  const cx = width - 195;
  const cy = headerH + Math.min(bodyH / 2, 185);
  const outerR = 132;
  const innerR = 82;

  if (summary.totalMillionRial <= 0 || pricedEntriesSorted.length === 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, (outerR + innerR) / 2, 0, Math.PI * 2);
    ctx.strokeStyle = '#E8E4DA';
    ctx.lineWidth = outerR - innerR;
    ctx.stroke();
  } else if (pricedEntriesSorted.length === 1) {
    ctx.beginPath();
    ctx.arc(cx, cy, (outerR + innerR) / 2, 0, Math.PI * 2);
    ctx.strokeStyle = pricedEntriesSorted[0].color;
    ctx.lineWidth = outerR - innerR;
    ctx.stroke();
  } else {
    let angle = -Math.PI / 2;
    for (const entry of pricedEntriesSorted) {
      const fraction = entry.amountMillionRial / summary.totalMillionRial;
      const sweep = Math.max(fraction * Math.PI * 2, 0.035);
      const startAngle = angle;
      const endAngle = Math.min(startAngle + sweep, -Math.PI / 2 + Math.PI * 2);
      angle = endAngle;

      ctx.beginPath();
      ctx.arc(cx, cy, outerR, startAngle, endAngle);
      ctx.arc(cx, cy, innerR, endAngle, startAngle, true);
      ctx.closePath();
      ctx.fillStyle = entry.color;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }

  // Donut Center Readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#5B6573';
  ctx.font = `14px ${PDF_FONT_FAMILY}`;
  ctx.fillText('جمع کل بودجه', cx, cy - 30);
  ctx.fillStyle = '#1D3250';
  ctx.font = `bold 21px ${PDF_FONT_FAMILY}`;
  ctx.fillText(totalFormatted.numberText, cx, cy - 2, innerR * 1.85);
  ctx.fillStyle = '#2E524E';
  ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
  ctx.fillText(totalFormatted.unitText, cx, cy + 22);
  ctx.fillStyle = '#788290';
  ctx.font = `13px ${PDF_FONT_FAMILY}`;
  ctx.fillText(`${toPersianDigits(pricedEntriesSorted.length)} ردیف`, cx, cy + 44);

  // Full Legend on Left Side (RTL)
  const legendRight = width - 385;
  const legendLeft = padX;
  const legendMaxW = legendRight - legendLeft;
  let ly = headerH + 20;

  if (pricedEntriesSorted.length === 0) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#788290';
    ctx.font = `15px ${PDF_FONT_FAMILY}`;
    ctx.fillText('هنوز ردیف دارای مبلغی ثبت نشده است.', legendRight, ly + 40);
  } else {
    for (const entry of pricedEntriesSorted) {
      const scaled = formatScaledBudgetAmount(entry.amountMillionRial, unitScale);
      ctx.fillStyle = entry.color;
      ctx.fillRect(legendRight - 14, ly + 6, 12, 12);

      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#1D3250';
      ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
      const labelText = `${toPersianDigits(entry.index)}. ${entry.primaryTitle}${
        entry.hasExplicitCode ? ` (کد ${toPersianDigits(entry.code)})` : ''
      }`;
      ctx.fillText(labelText, legendRight - 22, ly + 1, legendMaxW - 235);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#243B5A';
      ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
      ctx.fillText(
        `${scaled.fullText} (${formatPercent(entry.sharePercent)})`,
        legendLeft,
        ly + 2
      );

      ly += legendRowH;
      ctx.strokeStyle = '#EFECE4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(legendLeft, ly - 5);
      ctx.lineTo(legendRight, ly - 5);
      ctx.stroke();
    }
  }

  return {
    pngBytes: canvasToPngUint8Array(canvas),
    logicalWidthPx: width,
    logicalHeightPx: height,
  };
}

/**
 * Renders the RTL Horizontal Bar Chart onto a crisp high-DPI PNG
 * for lossless embedding inside Word (.docx) and Excel (.xlsx) exports.
 */
export function renderProposalBarChartPng(
  sheet: OrgBudgetProposalSheet,
  unitScale: ProposalBudgetUnitScale
): RenderedChartPng {
  const { summary, entries, largestEntry } = buildVisualEntries(sheet, 'by_row');
  const totalFormatted = formatScaledBudgetAmount(summary.totalMillionRial, unitScale);
  const maxBarAmount = largestEntry?.amountMillionRial ?? 0;

  const width = 1080;
  const padX = 28;
  const headerH = 54;
  const rowH = 74;
  const bodyH = Math.max(120, entries.length * (rowH + 6) + 20);
  const height = headerH + bodyH + 12;

  const { canvas, ctx } = createHiResCanvas(width, height, 2);
  ctx.direction = 'rtl';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#DFD6C2';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // Header strip
  ctx.fillStyle = '#FAF8F3';
  ctx.fillRect(2, 2, width - 4, headerH - 2);
  ctx.strokeStyle = '#E6E1D6';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(2, headerH);
  ctx.lineTo(width - 2, headerH);
  ctx.stroke();

  ctx.fillStyle = '#1D3250';
  ctx.font = `bold 20px ${PDF_FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `نمودار میله‌ای مقایسه ردیف‌های بودجه سال ${toPersianDigits(sheet.fiscalYear || '—')}`,
    width - padX,
    headerH / 2
  );

  ctx.fillStyle = '#5B6573';
  ctx.font = `14px ${PDF_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText(`شاخص: ${totalFormatted.unitText}  ·  جمع کل: ${totalFormatted.fullText}`, padX, headerH / 2);

  let y = headerH + 14;
  const innerW = width - padX * 2;

  if (entries.length === 0) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#788290';
    ctx.font = `16px ${PDF_FONT_FAMILY}`;
    ctx.fillText('ردیفی برای نمایش در نمودار میله‌ای ثبت نشده است.', width / 2, y + 40);
  } else {
    for (const entry of entries) {
      const scaled = formatScaledBudgetAmount(entry.amountMillionRial, unitScale);
      const toman =
        entry.amountMillionRial > 0
          ? formatTomanEquivalentFromMillionRial(entry.amountMillionRial)
          : 'مبلغی ثبت نشده است';

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(padX, y, innerW, rowH);
      ctx.strokeStyle = '#EFECE4';
      ctx.lineWidth = 1;
      ctx.strokeRect(padX, y, innerW, rowH);

      // Swatch + Title on right
      ctx.fillStyle = entry.amountMillionRial > 0 ? entry.color : '#CBD1D6';
      ctx.fillRect(width - padX - 20, y + 12, 11, 11);

      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#1D3250';
      ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
      const codeTag = entry.hasExplicitCode ? ` (کد ${toPersianDigits(entry.code)})` : '';
      ctx.fillText(
        `${toPersianDigits(entry.index)}. ${entry.primaryTitle}${codeTag}`,
        width - padX - 28,
        y + 8,
        innerW - 280
      );

      // Amount + share on left
      ctx.textAlign = 'left';
      ctx.fillStyle = entry.amountMillionRial > 0 ? '#1D3250' : '#8E959C';
      ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
      const amountLabel =
        entry.amountMillionRial > 0
          ? `${scaled.fullText}  ·  ${formatPercent(entry.sharePercent)}`
          : 'برآورد ثبت‌نشده';
      ctx.fillText(amountLabel, padX + 12, y + 9);

      // RTL bar track + fill (anchored right!)
      const trackX = padX + 12;
      const trackY = y + 34;
      const trackW = innerW - 24;
      const trackH = 14;
      ctx.fillStyle = '#EFECE4';
      ctx.fillRect(trackX, trackY, trackW, trackH);

      if (maxBarAmount > 0 && entry.amountMillionRial > 0) {
        const fillW = Math.max((entry.amountMillionRial / maxBarAmount) * trackW, 18);
        ctx.fillStyle = entry.color;
        ctx.fillRect(trackX + trackW - fillW, trackY, fillW, trackH);
      }

      // Toman equivalent line below bar
      ctx.textAlign = 'right';
      ctx.fillStyle = entry.amountMillionRial > 0 ? '#2D6A4F' : '#788290';
      ctx.font = `12.5px ${PDF_FONT_FAMILY}`;
      ctx.fillText(toman, width - padX - 12, y + 53, innerW - 24);

      y += rowH + 6;
    }
  }

  return {
    pngBytes: canvasToPngUint8Array(canvas),
    logicalWidthPx: width,
    logicalHeightPx: height,
  };
}

function buildDonutArcSvgPath(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number
): string {
  const x1 = cx + outerRadius * Math.cos(startAngle);
  const y1 = cy + outerRadius * Math.sin(startAngle);
  const x2 = cx + outerRadius * Math.cos(endAngle);
  const y2 = cy + outerRadius * Math.sin(endAngle);
  const x3 = cx + innerRadius * Math.cos(endAngle);
  const y3 = cy + innerRadius * Math.sin(endAngle);
  const x4 = cx + innerRadius * Math.cos(startAngle);
  const y4 = cy + innerRadius * Math.sin(startAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function buildInlineDonutSvg(
  pricedEntriesSorted: ReportVisualEntry[],
  totalMillionRial: number,
  unitScale: ProposalBudgetUnitScale,
  effectiveScope: ProposalBreakdownScope
): string {
  const esc = sanitizeCsvOrXml;
  const totalFormatted = formatScaledBudgetAmount(totalMillionRial, unitScale);

  let slicesSvg = '';
  if (totalMillionRial <= 0 || pricedEntriesSorted.length === 0) {
    slicesSvg = `<circle cx="120" cy="120" r="75" fill="none" stroke="#E8E4DA" stroke-width="34" />`;
  } else if (pricedEntriesSorted.length === 1) {
    slicesSvg = `<circle cx="120" cy="120" r="75" fill="none" stroke="${esc(pricedEntriesSorted[0].color)}" stroke-width="34" />`;
  } else {
    let angle = -Math.PI / 2;
    slicesSvg = pricedEntriesSorted
      .map((entry) => {
        const fraction = entry.amountMillionRial / totalMillionRial;
        const sweep = Math.max(fraction * Math.PI * 2, 0.035);
        const startAngle = angle;
        const endAngle = Math.min(startAngle + sweep, -Math.PI / 2 + Math.PI * 2);
        angle = endAngle;
        const d = buildDonutArcSvgPath(120, 120, 92, 58, startAngle, endAngle);
        return `<path d="${d}" fill="${esc(entry.color)}" stroke="#FFFFFF" stroke-width="2" />`;
      })
      .join('');
  }

  return `<svg viewBox="0 0 240 240" width="210" height="210" xmlns="http://www.w3.org/2000/svg" role="img">
    ${slicesSvg}
    <text x="120" y="98" text-anchor="middle" font-size="10.5" fill="#5B6573">جمع کل بودجه</text>
    <text x="120" y="119" text-anchor="middle" font-size="14" font-weight="bold" fill="#1D3250">${esc(totalFormatted.numberText)}</text>
    <text x="120" y="135" text-anchor="middle" font-size="10.5" font-weight="bold" fill="#2E524E">${esc(totalFormatted.unitText)}</text>
    <text x="120" y="152" text-anchor="middle" font-size="9.5" fill="#788290">${esc(toPersianDigits(pricedEntriesSorted.length))} ${effectiveScope === 'by_code' ? 'کد دارای برآورد' : 'ردیف دارای برآورد'}</text>
  </svg>`;
}

/**
 * Builds crisp RTL printable HTML containing ONLY the sections chosen by the user.
 */
export function buildSelectiveProposalPrintHtml(
  sheet: OrgBudgetProposalSheet,
  selection: ProposalExportSelection
): string {
  const esc = sanitizeCsvOrXml;
  const {
    summary,
    effectiveScope,
    entries,
    pricedEntriesSorted,
    largestEntry,
    explicitCodesCount,
  } = buildVisualEntries(sheet, selection.breakdownScope);

  const pageOrientation = selection.includeProposalTable ? 'landscape' : 'portrait';
  const title = sheet.sheetTitle || `فرم بودجه پیشنهادی سالانه (${sheet.fiscalYear})`;
  const totalFormatted = formatScaledBudgetAmount(summary.totalMillionRial, selection.unitScale);
  const totalMillionFormatted = formatScaledBudgetAmount(summary.totalMillionRial, 'million_rial');
  const totalBillionFormatted = formatScaledBudgetAmount(summary.totalMillionRial, 'billion_rial');
  const totalTomanWords =
    summary.totalMillionRial > 0
      ? formatTomanEquivalentFromMillionRial(summary.totalMillionRial)
      : 'هنوز مبلغی ثبت نشده است';

  const maxBarAmount = largestEntry?.amountMillionRial ?? 0;

  const sectionsHtml: string[] = [];

  if (selection.includeSummaryKpis) {
    const largestTitle = largestEntry
      ? largestEntry.hasExplicitCode
        ? `کد ${toPersianDigits(largestEntry.code)} · ${largestEntry.primaryTitle}`
        : largestEntry.primaryTitle
      : 'پس از ثبت مبلغ نمایش داده می‌شود';
    const largestSub = largestEntry
      ? `${formatScaledBudgetAmount(largestEntry.amountMillionRial, selection.unitScale).fullText} · ${formatPercent(largestEntry.sharePercent)} از کل`
      : '';

    sectionsHtml.push(`
      <section class="block kpi-grid">
        <div class="kpi-cell">
          <div class="kpi-label">جمع کل بودجه پیشنهادی سال ${esc(toPersianDigits(sheet.fiscalYear))}</div>
          <div class="kpi-value">${esc(totalFormatted.fullText)}</div>
          <div class="kpi-toman">${esc(totalTomanWords)}</div>
          ${
            summary.totalMillionRial > 0
              ? `<div class="kpi-meta">${esc(totalMillionFormatted.fullText)} · ${esc(totalBillionFormatted.fullText)}</div>`
              : ''
          }
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">وضعیت کدها و ردیف‌های بودجه</div>
          <div class="kpi-value">${esc(toPersianDigits(summary.totalRows))} ردیف${
            explicitCodesCount > 0
              ? ` <span class="kpi-sub">· ${esc(toPersianDigits(explicitCodesCount))} کد بودجه مشخص</span>`
              : ''
          }</div>
          <div class="kpi-meta">${
            summary.totalRows === 0
              ? 'بدون ردیف ثبت‌شده'
              : summary.unpricedRowsCount > 0
                ? `${esc(toPersianDigits(summary.pricedRowsCount))} دارای برآورد · ${esc(toPersianDigits(summary.unpricedRowsCount))} بدون مبلغ`
                : 'همه ردیف‌ها دارای برآورد بودجه هستند'
          }</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label kpi-gold">بیشترین سهم بودجه</div>
          <div class="kpi-title">${esc(largestTitle)}</div>
          ${largestSub ? `<div class="kpi-meta kpi-strong">${esc(largestSub)}</div>` : ''}
        </div>
      </section>
    `);
  }

  if (selection.includeDonutChart && selection.includeCodeBreakdown) {
    const donutSvg = buildInlineDonutSvg(
      pricedEntriesSorted,
      summary.totalMillionRial,
      selection.unitScale,
      effectiveScope
    );
    const breakdownRows = entries
      .map((entry) => {
        const scaled = formatScaledBudgetAmount(entry.amountMillionRial, selection.unitScale);
        const toman =
          entry.amountMillionRial > 0
            ? formatTomanEquivalentFromMillionRial(entry.amountMillionRial)
            : '';
        const meta = [
          entry.hasExplicitCode ? `کد ${toPersianDigits(entry.code)}` : 'بدون کد',
          entry.rowCount > 1 ? `${toPersianDigits(entry.rowCount)} ردیف` : '',
          entry.subtitle,
        ]
          .filter(Boolean)
          .join(' · ');
        return `
          <tr>
            <td class="code-name">
              <span class="swatch" style="background:${esc(entry.amountMillionRial > 0 ? entry.color : '#CBD1D6')}"></span>
              <div class="code-text">
                <div class="code-title">${esc(toPersianDigits(entry.index))}. ${esc(entry.primaryTitle)}</div>
                <div class="code-sub">${esc(meta || entry.statusText)}</div>
              </div>
            </td>
            <td class="num-cell">
              ${
                entry.amountMillionRial > 0
                  ? `<div class="amt-main">${esc(scaled.fullText)}</div><div class="amt-toman">${esc(toman)}</div>`
                  : `<span class="muted">ثبت‌نشده</span>`
              }
            </td>
            <td class="pct-cell">${entry.amountMillionRial > 0 ? esc(formatPercent(entry.sharePercent)) : '—'}</td>
          </tr>
        `;
      })
      .join('');

    sectionsHtml.push(`
      <section class="block donut-breakdown">
        <div class="block-header">
          <h2>نمودار دوناتی و وضعیت بودجه به تفکیک هر کد (${esc(toPersianDigits(entries.length))} مورد)</h2>
          <span class="block-meta">شاخص: ${esc(totalFormatted.unitText)}</span>
        </div>
        <div class="donut-layout">
          <div class="donut-box">${donutSvg}</div>
          <div class="breakdown-box">
            <table class="summary-table">
              <thead>
                <tr>
                  <th style="text-align:right">کد و عنوان پروژه</th>
                  <th style="width:32%">مبلغ برآورد</th>
                  <th style="width:14%">سهم</th>
                </tr>
              </thead>
              <tbody>${
                breakdownRows ||
                `<tr><td colspan="3" class="empty-cell">ردیفی ثبت نشده است.</td></tr>`
              }</tbody>
            </table>
          </div>
        </div>
      </section>
    `);
  } else if (selection.includeDonutChart) {
    const donutSvg = buildInlineDonutSvg(
      pricedEntriesSorted,
      summary.totalMillionRial,
      selection.unitScale,
      effectiveScope
    );
    const legendHtml = pricedEntriesSorted
      .map((entry) => {
        const scaled = formatScaledBudgetAmount(entry.amountMillionRial, selection.unitScale);
        return `
          <div class="legend-item">
            <span class="swatch" style="background:${esc(entry.color)}"></span>
            <span class="legend-label">${esc(entry.hasExplicitCode ? `کد ${toPersianDigits(entry.code)} — ` : '')}${esc(entry.primaryTitle)}</span>
            <span class="legend-val">${esc(scaled.fullText)} (${esc(formatPercent(entry.sharePercent))})</span>
          </div>
        `;
      })
      .join('');

    sectionsHtml.push(`
      <section class="block">
        <div class="block-header">
          <h2>نمودار دوناتی وضعیت بودجه سال ${esc(toPersianDigits(sheet.fiscalYear))}</h2>
          <span class="block-meta">شاخص: ${esc(totalFormatted.unitText)}</span>
        </div>
        <div class="donut-only-layout">
          <div class="donut-box">${donutSvg}</div>
          <div class="legend-grid">${legendHtml || '<div class="muted">مبلغی ثبت نشده است.</div>'}</div>
        </div>
      </section>
    `);
  } else if (selection.includeCodeBreakdown) {
    const breakdownRows = entries
      .map((entry) => {
        const scaled = formatScaledBudgetAmount(entry.amountMillionRial, selection.unitScale);
        const toman =
          entry.amountMillionRial > 0
            ? formatTomanEquivalentFromMillionRial(entry.amountMillionRial)
            : '';
        return `
          <tr>
            <td style="width:6%">${esc(toPersianDigits(entry.index))}</td>
            <td style="width:14%">${esc(entry.hasExplicitCode ? toPersianDigits(entry.code) : '—')}</td>
            <td style="text-align:right">
              <div class="code-title">${esc(entry.primaryTitle)}</div>
              ${entry.subtitle ? `<div class="code-sub">${esc(entry.subtitle)}</div>` : ''}
            </td>
            <td style="width:24%">
              ${
                entry.amountMillionRial > 0
                  ? `<div class="amt-main">${esc(scaled.fullText)}</div><div class="amt-toman">${esc(toman)}</div>`
                  : `<span class="muted">برآورد ثبت‌نشده</span>`
              }
            </td>
            <td style="width:12%;font-weight:bold;color:#243B5A">${
              entry.amountMillionRial > 0 ? esc(formatPercent(entry.sharePercent)) : '—'
            }</td>
          </tr>
        `;
      })
      .join('');

    sectionsHtml.push(`
      <section class="block">
        <div class="block-header">
          <h2>خلاصه وضعیت بودجه به تفکیک هر کد (${esc(toPersianDigits(entries.length))} مورد)</h2>
          <span class="block-meta">جمع کل: ${esc(totalFormatted.fullText)}</span>
        </div>
        <table class="summary-table">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>کد بودجه</th>
              <th style="text-align:right">عنوان پروژه / اقدام</th>
              <th>مبلغ برآورد</th>
              <th>سهم از کل</th>
            </tr>
          </thead>
          <tbody>${
            breakdownRows ||
            `<tr><td colspan="5" class="empty-cell">ردیفی ثبت نشده است.</td></tr>`
          }</tbody>
        </table>
      </section>
    `);
  }

  if (selection.includeBarChart) {
    const barsHtml = entries
      .map((entry) => {
        const widthPct =
          maxBarAmount > 0 && entry.amountMillionRial > 0
            ? Math.max((entry.amountMillionRial / maxBarAmount) * 100, 2.5)
            : 0;
        const scaled = formatScaledBudgetAmount(entry.amountMillionRial, selection.unitScale);
        const toman =
          entry.amountMillionRial > 0
            ? formatTomanEquivalentFromMillionRial(entry.amountMillionRial)
            : 'مبلغی ثبت نشده است';
        const codeTag = entry.hasExplicitCode ? `کد ${toPersianDigits(entry.code)}` : 'بدون کد';
        return `
          <div class="bar-row">
            <div class="bar-top">
              <div class="bar-title-wrap">
                <span class="swatch" style="background:${esc(entry.amountMillionRial > 0 ? entry.color : '#CBD1D6')}"></span>
                <span class="bar-title">${esc(toPersianDigits(entry.index))}. ${esc(entry.primaryTitle)}</span>
                <span class="bar-code">(${esc(codeTag)})</span>
              </div>
              <div class="bar-metrics">
                ${
                  entry.amountMillionRial > 0
                    ? `<strong>${esc(scaled.fullText)}</strong> · <span class="bar-pct">${esc(formatPercent(entry.sharePercent))}</span>`
                    : `<span class="muted">برآورد ثبت‌نشده</span>`
                }
              </div>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width:${widthPct.toFixed(1)}%;background:${esc(entry.color)}"></div>
            </div>
            <div class="bar-foot">
              <span class="amt-toman">${esc(toman)}</span>
              ${
                entry.amountMillionRial > 0
                  ? `<span class="muted">${esc(formatScaledBudgetAmount(entry.amountMillionRial, 'million_rial').fullText)} · ${esc(formatScaledBudgetAmount(entry.amountMillionRial, 'billion_rial').fullText)}</span>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');

    sectionsHtml.push(`
      <section class="block">
        <div class="block-header">
          <h2>نمودار میله‌ای مقایسه کدهای بودجه سال ${esc(toPersianDigits(sheet.fiscalYear))}</h2>
          <span class="block-meta">شاخص: ${esc(totalFormatted.unitText)} · جمع کل: ${esc(totalFormatted.fullText)}</span>
        </div>
        <div class="bar-list">${barsHtml || '<div class="empty-cell">ردیفی ثبت نشده است.</div>'}</div>
      </section>
    `);
  }

  if (selection.includeProposalTable) {
    const totalWeight = ORG_BUDGET_PROPOSAL_COLUMNS.reduce((s, c) => s + c.excelWidth, 0) || 1;
    const colWidthsPct = ORG_BUDGET_PROPOSAL_COLUMNS.map((c) =>
      ((c.excelWidth / totalWeight) * 100).toFixed(2)
    );
    const paddedRows = sheet.rows.map((r) => ORG_BUDGET_PROPOSAL_COLUMNS.map((c) => r[c.key]));
    while (paddedRows.length < Math.max(6, sheet.rows.length)) {
      paddedRows.push(ORG_BUDGET_PROPOSAL_COLUMNS.map(() => ''));
    }

    const pageBreakClass = sectionsHtml.length > 0 ? ' page-break-before' : '';
    sectionsHtml.push(`
      <section class="block table-block${pageBreakClass}">
        <div class="block-header">
          <h2>جدول کامل ۲۰ ستونه ردیف‌های بودجه پیشنهادی (${esc(toPersianDigits(sheet.rows.length))} ردیف)</h2>
          <span class="block-meta">سال مالی ${esc(toPersianDigits(sheet.fiscalYear || '—'))}</span>
        </div>
        <table class="full-org-table">
          <colgroup>
            ${colWidthsPct.map((pct) => `<col style="width:${pct}%" />`).join('')}
          </colgroup>
          <thead>
            <tr>${ORG_BUDGET_PROPOSAL_COLUMNS.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${paddedRows
              .map(
                (row) =>
                  `<tr>${ORG_BUDGET_PROPOSAL_COLUMNS.map((col, idx) => {
                    const v = row[idx];
                    let txt = typeof v === 'boolean' ? (v ? '✓' : '') : String(v ?? '');
                    if (typeof v !== 'boolean' && col.kind === 'money' && txt.trim()) {
                      const clean = sanitizeNumericInputString(txt, { allowDecimal: true });
                      if (clean) txt = formatGroupedNumericString(clean);
                    }
                    const cls =
                      col.kind === 'text' || col.kind === 'textarea' ? ' class="text-cell"' : '';
                    return `<td${cls}>${esc(txt)}</td>`;
                  }).join('')}</tr>`
              )
              .join('')}
          </tbody>
        </table>
        ${sheet.notes ? `<div class="notes-box"><strong>ملاحظات:</strong> ${esc(sheet.notes)}</div>` : ''}
      </section>
    `);
  }

  if (selection.includeOperationalPlans) {
    const rowsWithPlans = sheet.rows
      .map((r, idx) => ({ row: r, idx }))
      .filter(({ row }) => summarizeOperationalPlan(row.operationalPlan).hasContent);
    const pageBreakClass = sectionsHtml.length > 0 ? ' page-break-before' : '';
    const innerHtml =
      rowsWithPlans.length === 0
        ? '<div class="empty-cell">برای هیچ‌یک از کدهای این فرم هنوز برنامه عملیاتی ثبت نشده است.</div>'
        : rowsWithPlans
            .map(({ row, idx }) => {
              const label = `${toPersianDigits(idx + 1)}. ${row.proposedTitle || row.prevProjectTitle || 'بدون عنوان'}${row.prevCode.trim() ? ` (کد ${toPersianDigits(row.prevCode.trim())})` : ''}`;
              return `<div style="padding:8px 10px;border-bottom:1px solid #EFECE4">${buildOperationalPlanHtmlInner(row, label)}</div>`;
            })
            .join('');
    sectionsHtml.push(`
      <section class="block${pageBreakClass}">
        <div class="block-header">
          <h2>پیوست برنامه‌های عملیاتی و اصول اجرایی کدهای بودجه (${esc(toPersianDigits(rowsWithPlans.length))} کد)</h2>
          <span class="block-meta">سال مالی ${esc(toPersianDigits(sheet.fiscalYear || '—'))}</span>
        </div>
        ${innerHtml}
      </section>
    `);
  }

  if (selection.includeCostAnalyses) {
    const rowsWithCost = sheet.rows
      .map((r, idx) => ({ row: r, idx }))
      .filter(({ row }) => summarizeCostAnalysis(row.costAnalysis, row.estimatedBudgetMillionRial).hasContent);
    const pageBreakClass = sectionsHtml.length > 0 ? ' page-break-before' : '';
    const innerHtml =
      rowsWithCost.length === 0
        ? '<div class="empty-cell">برای هیچ‌یک از کدهای این فرم هنوز آنالیز هزینه‌ای یا تاریخی ثبت نشده است.</div>'
        : rowsWithCost
            .map(({ row, idx }) => {
              const label = `${toPersianDigits(idx + 1)}. ${row.proposedTitle || row.prevProjectTitle || 'بدون عنوان'}${row.prevCode.trim() ? ` (کد ${toPersianDigits(row.prevCode.trim())})` : ''}`;
              return `<div style="padding:8px 10px;border-bottom:1px solid #EFECE4">${buildCostAnalysisHtmlInner(row, label)}</div>`;
            })
            .join('');
    sectionsHtml.push(`
      <section class="block${pageBreakClass}">
        <div class="block-header">
          <h2>پیوست آنالیز هزینه‌ای و تاریخی کدهای بودجه (${esc(toPersianDigits(rowsWithCost.length))} کد)</h2>
          <span class="block-meta">سال مالی ${esc(toPersianDigits(sheet.fiscalYear || '—'))}</span>
        </div>
        ${innerHtml}
      </section>
    `);
  }

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>
    @page { size: A4 ${pageOrientation}; margin: 9mm 9mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'B Zar', 'BZar', 'Zar', Tahoma, Arial, sans-serif;
      color: #1F2937;
      direction: rtl;
      margin: 0;
      padding: 10px;
      background: #FFFFFF;
      font-size: 10pt;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #2E524E;
      padding-bottom: 6px;
      margin-bottom: 12px;
    }
    .doc-header h1 { margin: 0; font-size: 13pt; color: #1D3250; }
    .doc-header .doc-meta { font-size: 9pt; color: #4B5563; }
    .block {
      border: 1px solid #DFD6C2;
      border-radius: 8px;
      margin-bottom: 12px;
      background: #FFFFFF;
      overflow: hidden;
    }
    .block-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 7px 11px;
      background: #FAF8F3;
      border-bottom: 1px solid #EAE4D6;
    }
    .block-header h2 { margin: 0; font-size: 10.5pt; color: #1D3250; }
    .block-meta { font-size: 8.5pt; color: #5B6573; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      border-collapse: collapse;
    }
    .kpi-cell {
      padding: 9px 11px;
      border-left: 1px solid #EFECE4;
    }
    .kpi-cell:last-child { border-left: 0; }
    .kpi-label { font-size: 8.5pt; color: #5B6573; margin-bottom: 3px; }
    .kpi-gold { color: #785616; font-weight: bold; }
    .kpi-value { font-size: 12pt; font-weight: bold; color: #1D3250; }
    .kpi-title { font-size: 9.5pt; font-weight: bold; color: #1D3250; line-height: 1.4; }
    .kpi-sub { font-size: 9pt; font-weight: normal; color: #5B6573; }
    .kpi-toman { font-size: 8.5pt; color: #2D6A4F; font-weight: bold; margin-top: 2px; }
    .kpi-meta { font-size: 8pt; color: #5B6573; margin-top: 3px; }
    .kpi-strong { color: #243B5A; font-weight: bold; }
    .donut-layout {
      display: grid;
      grid-template-columns: 225px 1fr;
      gap: 12px;
      padding: 10px;
      align-items: start;
    }
    .donut-only-layout {
      display: grid;
      grid-template-columns: 230px 1fr;
      gap: 14px;
      padding: 12px;
      align-items: center;
    }
    .donut-box { display: flex; justify-content: center; align-items: center; }
    .legend-grid { display: flex; flex-direction: column; gap: 6px; }
    .legend-item {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 9pt;
      border-bottom: 1px dashed #EFECE4;
      padding-bottom: 4px;
    }
    .legend-label { flex: 1; color: #1D3250; font-weight: bold; }
    .legend-val { color: #243B5A; font-size: 8.5pt; white-space: nowrap; }
    .swatch {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 2px;
      flex-shrink: 0;
    }
    table.summary-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.5pt;
    }
    table.summary-table th {
      background: #2E524E;
      color: #FFFFFF;
      padding: 5px 6px;
      border: 1px solid #223E3B;
      text-align: center;
    }
    table.summary-table td {
      padding: 5px 6px;
      border: 1px solid #E2DDD0;
      text-align: center;
      vertical-align: middle;
    }
    table.summary-table tbody tr:nth-child(even) td { background: #FAF8F3; }
    .code-name {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      text-align: right;
    }
    .code-title { font-weight: bold; color: #1D3250; font-size: 8.8pt; }
    .code-sub { font-size: 7.8pt; color: #5B6573; margin-top: 1px; }
    .amt-main { font-weight: bold; color: #1D3250; font-size: 8.6pt; }
    .amt-toman { font-size: 7.8pt; color: #2D6A4F; }
    .pct-cell { font-weight: bold; color: #243B5A; white-space: nowrap; }
    .muted { color: #788290; font-size: 8pt; }
    .empty-cell { text-align: center; padding: 14px; color: #788290; }
    .bar-list { padding: 8px 11px; }
    .bar-row {
      padding: 6px 0;
      border-bottom: 1px solid #EFECE4;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .bar-row:last-child { border-bottom: 0; }
    .bar-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      font-size: 8.8pt;
    }
    .bar-title-wrap { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .bar-title { font-weight: bold; color: #1D3250; }
    .bar-code { font-size: 8pt; color: #5B6573; }
    .bar-metrics { white-space: nowrap; font-size: 8.6pt; color: #1D3250; }
    .bar-pct { color: #243B5A; font-weight: bold; }
    .bar-track {
      width: 100%;
      height: 9px;
      border-radius: 999px;
      background: #EFECE4;
      overflow: hidden;
      margin: 4px 0;
    }
    .bar-fill { height: 100%; border-radius: 999px; }
    .bar-foot { display: flex; justify-content: space-between; gap: 8px; font-size: 7.8pt; }
    .page-break-before { break-before: page; page-break-before: always; }
    table.full-org-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 7.3pt;
    }
    table.full-org-table thead { display: table-header-group; }
    table.full-org-table tr { break-inside: avoid; page-break-inside: avoid; }
    table.full-org-table th, table.full-org-table td {
      border: 1px solid #D4CFC2;
      padding: 3px 2px;
      text-align: center;
      vertical-align: middle;
      overflow-wrap: break-word;
      word-break: break-word;
    }
    table.full-org-table th {
      background: #2E524E;
      color: #FFFFFF;
      border-color: #223E3B;
      font-weight: bold;
    }
    table.full-org-table td.text-cell { text-align: right; }
    table.full-org-table tbody tr:nth-child(even) td { background: #F9F8F4; }
    .notes-box {
      padding: 6px 10px;
      font-size: 8.5pt;
      color: #4A5568;
      border-top: 1px solid #EFECE4;
      background: #FAF8F3;
    }
    .doc-footer {
      margin-top: 8px;
      padding-top: 5px;
      border-top: 1px solid #E2DDD0;
      display: flex;
      justify-content: space-between;
      font-size: 8pt;
      color: #64748B;
    }
    @media print {
      body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <header class="doc-header">
    <h1>${esc(title)}</h1>
    <div class="doc-meta">سال مالی: ${esc(toPersianDigits(sheet.fiscalYear || '—'))} &nbsp;|&nbsp; وضعیت: ${esc(sheet.status)} &nbsp;|&nbsp; تاریخ چاپ: ${esc(formatJalaliDate(todayIsoDate()))}</div>
  </header>
  ${sectionsHtml.join('\n')}
  <footer class="doc-footer">
    <span>مدیریت اداره گلزار شهدا — گزارش تفکیکی بودجه پیشنهادی</span>
    <span>تعداد کل ردیف‌ها: ${esc(toPersianDigits(sheet.rows.length))}</span>
  </footer>
</body>
</html>`;
}

/**
 * Generates a genuine high-DPI multi-page PDF 1.4 Blob containing ONLY the user's selected sections.
 * Summary/charts render cleanly on A4 Portrait pages; if the 20-column table is also selected,
 * it appends on crisp A4 Landscape pages in the same PDF file.
 */
export function buildSelectiveProposalPdfBlob(
  sheet: OrgBudgetProposalSheet,
  selection: ProposalExportSelection
): Blob {
  if (!hasAnyProposalExportSection(selection)) {
    throw new Error('لطفاً حداقل یک بخش را برای خروجی انتخاب کنید.');
  }

  const pages: PdfRasterPageInput[] = [];
  const hasVisualSection = Boolean(
    selection.includeSummaryKpis ||
      selection.includeDonutChart ||
      selection.includeCodeBreakdown ||
      selection.includeBarChart
  );

  if (hasVisualSection) {
    const {
      summary,
      effectiveScope,
      entries,
      pricedEntriesSorted,
      largestEntry,
      explicitCodesCount,
    } = buildVisualEntries(sheet, selection.breakdownScope);

    const pageW = 1190;
    const pageH = 1684;
    const marginX = 52;
    const marginY = 48;
    const contentW = pageW - marginX * 2;
    const footerReserve = 48;
    const maxY = pageH - marginY - footerReserve;

    const title = sheet.sheetTitle || `فرم بودجه پیشنهادی سالانه (${sheet.fiscalYear})`;
    const totalFormatted = formatScaledBudgetAmount(summary.totalMillionRial, selection.unitScale);
    const totalMillionFormatted = formatScaledBudgetAmount(summary.totalMillionRial, 'million_rial');
    const totalBillionFormatted = formatScaledBudgetAmount(summary.totalMillionRial, 'billion_rial');
    const totalTomanWords =
      summary.totalMillionRial > 0
        ? formatTomanEquivalentFromMillionRial(summary.totalMillionRial)
        : 'هنوز مبلغی ثبت نشده است';

    let currentCanvas!: HTMLCanvasElement;
    let ctx!: CanvasRenderingContext2D;
    let hasPage = false;
    let y = marginY;
    let pageNum = 0;

    const finalizePage = () => {
      if (!hasPage) return;
      ctx.fillStyle = '#64748B';
      ctx.font = `14px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        'مدیریت اداره گلزار شهدا — گزارش تفکیکی بودجه پیشنهادی',
        pageW - marginX,
        pageH - 22
      );
      ctx.textAlign = 'left';
      ctx.fillText(`صفحه ${toPersianDigits(pageNum)}`, marginX, pageH - 22);
      pages.push(canvasToRasterPage(currentCanvas, PDF_A4_PORTRAIT_PT));
    };

    const startNewPage = () => {
      if (hasPage) finalizePage();
      pageNum += 1;
      const created = createHiResCanvas(pageW, pageH);
      currentCanvas = created.canvas;
      ctx = created.ctx;
      hasPage = true;
      y = marginY;

      ctx.direction = 'rtl';
      ctx.fillStyle = '#1D3250';
      ctx.font = `bold 24px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(title, pageW - marginX, y);

      ctx.fillStyle = '#4B5563';
      ctx.font = `16px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'left';
      const meta = [
        `سال مالی: ${toPersianDigits(sheet.fiscalYear || '—')}`,
        `تاریخ: ${formatJalaliDate(todayIsoDate())}`,
      ].join('  |  ');
      ctx.fillText(meta, marginX, y + 5);

      y += 38;
      ctx.strokeStyle = '#2E524E';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(marginX, y);
      ctx.lineTo(pageW - marginX, y);
      ctx.stroke();
      y += 18;
    };

    const ensureSpace = (neededH: number) => {
      if (!ctx || y + neededH > maxY) {
        startNewPage();
      }
    };

    const drawSectionHeaderBar = (heading: string, metaText: string) => {
      ensureSpace(44);
      if (!ctx) return;
      ctx.fillStyle = '#FAF8F3';
      ctx.fillRect(marginX, y, contentW, 38);
      ctx.strokeStyle = '#DFD6C2';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(marginX, y, contentW, 38);

      ctx.fillStyle = '#1D3250';
      ctx.font = `bold 18px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(heading, pageW - marginX - 14, y + 19);

      if (metaText) {
        ctx.fillStyle = '#5B6573';
        ctx.font = `14px ${PDF_FONT_FAMILY}`;
        ctx.textAlign = 'left';
        ctx.fillText(metaText, marginX + 14, y + 19);
      }
      y += 46;
    };

    startNewPage();

    // 1. Summary KPIs
    if (selection.includeSummaryKpis && ctx) {
      const boxH = 128;
      ensureSpace(boxH + 16);
      const colW = contentW / 3;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(marginX, y, contentW, boxH);
      ctx.strokeStyle = '#DFD6C2';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(marginX, y, contentW, boxH);

      for (let i = 1; i < 3; i += 1) {
        ctx.strokeStyle = '#EFECE4';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(marginX + colW * i, y);
        ctx.lineTo(marginX + colW * i, y + boxH);
        ctx.stroke();
      }

      // Right column (KPI 1): Total budget
      const r1 = pageW - marginX - 16;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#5B6573';
      ctx.font = `14px ${PDF_FONT_FAMILY}`;
      ctx.fillText(`جمع کل بودجه پیشنهادی سال ${toPersianDigits(sheet.fiscalYear)}`, r1, y + 14);
      ctx.fillStyle = '#1D3250';
      ctx.font = `bold 21px ${PDF_FONT_FAMILY}`;
      ctx.fillText(totalFormatted.fullText, r1, y + 38, colW - 28);
      ctx.fillStyle = '#2D6A4F';
      ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
      ctx.fillText(totalTomanWords, r1, y + 68, colW - 28);
      if (summary.totalMillionRial > 0) {
        ctx.fillStyle = '#5B6573';
        ctx.font = `13px ${PDF_FONT_FAMILY}`;
        ctx.fillText(
          `${totalMillionFormatted.fullText} · ${totalBillionFormatted.fullText}`,
          r1,
          y + 94,
          colW - 28
        );
      }

      // Middle column (KPI 2): Counts
      const r2 = pageW - marginX - colW - 16;
      ctx.fillStyle = '#5B6573';
      ctx.font = `14px ${PDF_FONT_FAMILY}`;
      ctx.fillText('وضعیت کدها و ردیف‌های بودجه', r2, y + 14);
      ctx.fillStyle = '#1D3250';
      ctx.font = `bold 21px ${PDF_FONT_FAMILY}`;
      const countHead =
        explicitCodesCount > 0
          ? `${toPersianDigits(summary.totalRows)} ردیف · ${toPersianDigits(explicitCodesCount)} کد`
          : `${toPersianDigits(summary.totalRows)} ردیف`;
      ctx.fillText(countHead, r2, y + 38, colW - 28);
      ctx.fillStyle = '#5B6573';
      ctx.font = `14px ${PDF_FONT_FAMILY}`;
      const countDetail =
        summary.totalRows === 0
          ? 'بدون ردیف ثبت‌شده'
          : summary.unpricedRowsCount > 0
            ? `${toPersianDigits(summary.pricedRowsCount)} دارای برآورد · ${toPersianDigits(summary.unpricedRowsCount)} بدون مبلغ`
            : 'همه ردیف‌ها دارای برآورد بودجه هستند';
      ctx.fillText(countDetail, r2, y + 72, colW - 28);

      // Left column (KPI 3): Largest share
      const r3 = marginX + colW - 16;
      ctx.fillStyle = '#785616';
      ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
      ctx.fillText('بیشترین سهم بودجه', r3, y + 14);
      if (largestEntry) {
        ctx.fillStyle = '#1D3250';
        ctx.font = `bold 16px ${PDF_FONT_FAMILY}`;
        const lTitle = largestEntry.hasExplicitCode
          ? `کد ${toPersianDigits(largestEntry.code)} · ${largestEntry.primaryTitle}`
          : largestEntry.primaryTitle;
        const lLines = wrapTextLines(ctx, lTitle, colW - 28).slice(0, 2);
        lLines.forEach((ln, idx) => ctx!.fillText(ln, r3, y + 38 + idx * 22));
        ctx.fillStyle = '#243B5A';
        ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
        ctx.fillText(
          `${formatScaledBudgetAmount(largestEntry.amountMillionRial, selection.unitScale).fullText} · ${formatPercent(largestEntry.sharePercent)} از کل`,
          r3,
          y + 92,
          colW - 28
        );
      } else {
        ctx.fillStyle = '#788290';
        ctx.font = `14px ${PDF_FONT_FAMILY}`;
        ctx.fillText('پس از ثبت مبلغ نمایش داده می‌شود', r3, y + 46);
      }

      y += boxH + 20;
    }

    // 2. Donut Chart section (with top legend beside it)
    if (selection.includeDonutChart && ctx) {
      const donutBlockH = 360;
      ensureSpace(donutBlockH + 54);
      drawSectionHeaderBar(
        `نمودار دوناتی وضعیت بودجه سال ${toPersianDigits(sheet.fiscalYear)}`,
        `شاخص: ${totalFormatted.unitText}`
      );

      const boxTop = y;
      const cx = pageW - marginX - 185;
      const cy = boxTop + 170;
      const outerR = 132;
      const innerR = 82;

      if (summary.totalMillionRial <= 0 || pricedEntriesSorted.length === 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, (outerR + innerR) / 2, 0, Math.PI * 2);
        ctx.strokeStyle = '#E8E4DA';
        ctx.lineWidth = outerR - innerR;
        ctx.stroke();
      } else if (pricedEntriesSorted.length === 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, (outerR + innerR) / 2, 0, Math.PI * 2);
        ctx.strokeStyle = pricedEntriesSorted[0].color;
        ctx.lineWidth = outerR - innerR;
        ctx.stroke();
      } else {
        let angle = -Math.PI / 2;
        for (const entry of pricedEntriesSorted) {
          const fraction = entry.amountMillionRial / summary.totalMillionRial;
          const sweep = Math.max(fraction * Math.PI * 2, 0.035);
          const startAngle = angle;
          const endAngle = Math.min(startAngle + sweep, -Math.PI / 2 + Math.PI * 2);
          angle = endAngle;

          ctx.beginPath();
          ctx.arc(cx, cy, outerR, startAngle, endAngle);
          ctx.arc(cx, cy, innerR, endAngle, startAngle, true);
          ctx.closePath();
          ctx.fillStyle = entry.color;
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      }

      // Donut center text
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#5B6573';
      ctx.font = `14px ${PDF_FONT_FAMILY}`;
      ctx.fillText('جمع کل بودجه', cx, cy - 30);
      ctx.fillStyle = '#1D3250';
      ctx.font = `bold 21px ${PDF_FONT_FAMILY}`;
      ctx.fillText(totalFormatted.numberText, cx, cy - 2, innerR * 1.8);
      ctx.fillStyle = '#2E524E';
      ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
      ctx.fillText(totalFormatted.unitText, cx, cy + 22);
      ctx.fillStyle = '#788290';
      ctx.font = `13px ${PDF_FONT_FAMILY}`;
      ctx.fillText(
        `${toPersianDigits(pricedEntriesSorted.length)} ${effectiveScope === 'by_code' ? 'کد' : 'ردیف'}`,
        cx,
        cy + 44
      );

      // Legend beside donut (left side in RTL)
      const legendRight = pageW - marginX - 365;
      const legendLeft = marginX + 12;
      const legendMaxW = legendRight - legendLeft;
      let ly = boxTop + 14;
      const shownLegend = pricedEntriesSorted.slice(0, 10);
      for (const entry of shownLegend) {
        const scaled = formatScaledBudgetAmount(entry.amountMillionRial, selection.unitScale);
        ctx.fillStyle = entry.color;
        ctx.fillRect(legendRight - 14, ly + 5, 12, 12);

        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#1D3250';
        ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
        const labelText = `${entry.hasExplicitCode ? `کد ${toPersianDigits(entry.code)} · ` : ''}${entry.primaryTitle}`;
        ctx.fillText(labelText, legendRight - 22, ly, legendMaxW - 210);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#243B5A';
        ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
        ctx.fillText(
          `${scaled.fullText} (${formatPercent(entry.sharePercent)})`,
          legendLeft,
          ly + 1
        );

        ly += 31;
        ctx.strokeStyle = '#EFECE4';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(legendLeft, ly - 5);
        ctx.lineTo(legendRight, ly - 5);
        ctx.stroke();
      }
      if (pricedEntriesSorted.length > shownLegend.length) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#5B6573';
        ctx.font = `13px ${PDF_FONT_FAMILY}`;
        ctx.fillText(
          `و ${toPersianDigits(pricedEntriesSorted.length - shownLegend.length)} مورد دیگر...`,
          legendRight,
          ly + 2
        );
      }

      ctx.strokeStyle = '#E6E1D6';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(marginX, boxTop - 4, contentW, Math.max(donutBlockH, ly - boxTop + 20));
      y = boxTop + Math.max(donutBlockH, ly - boxTop + 20) + 18;
    }

    // 3. Code Breakdown Summary Table
    if (selection.includeCodeBreakdown && ctx) {
      drawSectionHeaderBar(
        `وضعیت بودجه به تفکیک هر ردیف (${toPersianDigits(entries.length)} ردیف)`,
        `جمع کل: ${totalFormatted.fullText}`
      );

      const cols = [
        { label: 'ردیف', w: contentW * 0.07, align: 'center' as const },
        { label: 'کد بودجه', w: contentW * 0.14, align: 'center' as const },
        { label: 'عنوان پروژه / اقدام', w: contentW * 0.41, align: 'right' as const },
        { label: `مبلغ (${totalFormatted.unitText})`, w: contentW * 0.26, align: 'center' as const },
        { label: 'سهم', w: contentW * 0.12, align: 'center' as const },
      ];

      const drawBreakdownHeader = () => {
        ensureSpace(44);
        if (!ctx) return;
        let rx = pageW - marginX;
        for (const col of cols) {
          const cx0 = rx - col.w;
          ctx.fillStyle = '#2E524E';
          ctx.fillRect(cx0, y, col.w, 36);
          ctx.strokeStyle = '#223E3B';
          ctx.lineWidth = 1;
          ctx.strokeRect(cx0, y, col.w, 36);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(col.label, cx0 + col.w / 2, y + 18);
          rx = cx0;
        }
        y += 36;
      };

      drawBreakdownHeader();

      entries.forEach((entry, idx) => {
        if (!ctx) return;
        ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
        const titleLines = wrapTextLines(ctx, entry.primaryTitle, cols[2].w - 28).slice(0, 2);
        const rowH = Math.max(46, titleLines.length * 20 + 22);
        if (y + rowH > maxY) {
          startNewPage();
          drawBreakdownHeader();
        }
        const scaled = formatScaledBudgetAmount(entry.amountMillionRial, selection.unitScale);
        const toman =
          entry.amountMillionRial > 0
            ? formatTomanEquivalentFromMillionRial(entry.amountMillionRial)
            : '';

        let rx = pageW - marginX;
        const cells = [
          toPersianDigits(entry.index),
          entry.hasExplicitCode ? toPersianDigits(entry.code) : '—',
          entry.primaryTitle,
          entry.amountMillionRial > 0 ? scaled.fullText : 'ثبت‌نشده',
          entry.amountMillionRial > 0 ? formatPercent(entry.sharePercent) : '—',
        ];

        cols.forEach((col, cIdx) => {
          const cx0 = rx - col.w;
          ctx!.fillStyle = idx % 2 === 1 ? '#FAF8F3' : '#FFFFFF';
          ctx!.fillRect(cx0, y, col.w, rowH);
          ctx!.strokeStyle = '#DFD6C2';
          ctx!.lineWidth = 1;
          ctx!.strokeRect(cx0, y, col.w, rowH);

          if (cIdx === 2) {
            ctx!.fillStyle = entry.amountMillionRial > 0 ? entry.color : '#CBD1D6';
            ctx!.fillRect(cx0 + col.w - 18, y + 14, 10, 10);
            ctx!.textAlign = 'right';
            ctx!.textBaseline = 'top';
            ctx!.fillStyle = '#1D3250';
            ctx!.font = `bold 14px ${PDF_FONT_FAMILY}`;
            titleLines.forEach((ln, lIdx) =>
              ctx!.fillText(ln, cx0 + col.w - 24, y + 8 + lIdx * 20)
            );
            if (entry.subtitle) {
              ctx!.fillStyle = '#5B6573';
              ctx!.font = `12px ${PDF_FONT_FAMILY}`;
              ctx!.fillText(entry.subtitle, cx0 + col.w - 24, y + rowH - 17, col.w - 30);
            }
          } else if (cIdx === 3) {
            ctx!.textAlign = 'center';
            ctx!.textBaseline = 'top';
            ctx!.fillStyle = entry.amountMillionRial > 0 ? '#1D3250' : '#788290';
            ctx!.font = `bold 14px ${PDF_FONT_FAMILY}`;
            ctx!.fillText(cells[cIdx], cx0 + col.w / 2, y + 8, col.w - 10);
            if (toman) {
              ctx!.fillStyle = '#2D6A4F';
              ctx!.font = `12px ${PDF_FONT_FAMILY}`;
              ctx!.fillText(toman, cx0 + col.w / 2, y + 27, col.w - 10);
            }
          } else {
            ctx!.textAlign = 'center';
            ctx!.textBaseline = 'middle';
            ctx!.fillStyle = cIdx === 4 ? '#243B5A' : '#1D3250';
            ctx!.font = `${cIdx === 4 ? 'bold ' : ''}14px ${PDF_FONT_FAMILY}`;
            ctx!.fillText(cells[cIdx], cx0 + col.w / 2, y + rowH / 2, col.w - 10);
          }

          rx = cx0;
        });

        y += rowH;
      });
      y += 20;
    }

    // 4. RTL Horizontal Bar Chart
    if (selection.includeBarChart && ctx) {
      drawSectionHeaderBar(
        `نمودار میله‌ای مقایسه ردیف‌های بودجه سال ${toPersianDigits(sheet.fiscalYear)}`,
        `شاخص: ${totalFormatted.unitText} · جمع کل: ${totalFormatted.fullText}`
      );
      const maxBarAmount = largestEntry?.amountMillionRial ?? 0;

      for (const entry of entries) {
        const itemH = 74;
        ensureSpace(itemH + 8);
        if (!ctx) break;
        const scaled = formatScaledBudgetAmount(entry.amountMillionRial, selection.unitScale);
        const toman =
          entry.amountMillionRial > 0
            ? formatTomanEquivalentFromMillionRial(entry.amountMillionRial)
            : 'مبلغی ثبت نشده است';

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(marginX, y, contentW, itemH);
        ctx.strokeStyle = '#EFECE4';
        ctx.lineWidth = 1;
        ctx.strokeRect(marginX, y, contentW, itemH);

        // Swatch + Title on right
        ctx.fillStyle = entry.amountMillionRial > 0 ? entry.color : '#CBD1D6';
        ctx.fillRect(pageW - marginX - 24, y + 12, 11, 11);

        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#1D3250';
        ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
        const codeTag = entry.hasExplicitCode ? ` (کد ${toPersianDigits(entry.code)})` : '';
        ctx.fillText(
          `${toPersianDigits(entry.index)}. ${entry.primaryTitle}${codeTag}`,
          pageW - marginX - 32,
          y + 8,
          contentW - 260
        );

        // Amount + share on left
        ctx.textAlign = 'left';
        ctx.fillStyle = '#1D3250';
        ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
        ctx.fillText(
          entry.amountMillionRial > 0
            ? `${scaled.fullText} · ${formatPercent(entry.sharePercent)}`
            : 'برآورد ثبت‌نشده',
          marginX + 14,
          y + 8
        );

        // RTL Bar track
        const barX = marginX + 14;
        const barW = contentW - 28;
        const barY = y + 34;
        const barH = 14;
        ctx.fillStyle = '#EFECE4';
        ctx.fillRect(barX, barY, barW, barH);

        if (maxBarAmount > 0 && entry.amountMillionRial > 0) {
          const fillW = Math.max((entry.amountMillionRial / maxBarAmount) * barW, 10);
          ctx.fillStyle = entry.color;
          ctx.fillRect(barX + barW - fillW, barY, fillW, barH);
        }

        // Toman words below bar
        ctx.textAlign = 'right';
        ctx.fillStyle = '#2D6A4F';
        ctx.font = `13px ${PDF_FONT_FAMILY}`;
        ctx.fillText(toman, pageW - marginX - 14, y + 53, contentW - 28);

        y += itemH + 6;
      }
    }

    finalizePage();
  }

  // 5. Optional 20-column official landscape table pages
  if (selection.includeProposalTable) {
    const tablePages = buildTablePdfRasterPages({
      title: sheet.sheetTitle || `فرم بودجه پیشنهادی سالانه (${sheet.fiscalYear})`,
      fiscalYear: sheet.fiscalYear,
      columns: orgColumnsToPdfColumns(ORG_BUDGET_PROPOSAL_COLUMNS),
      rows: sheet.rows.map((row) =>
        ORG_BUDGET_PROPOSAL_COLUMNS.map((col) => {
          const val = row[col.key];
          return typeof val === 'boolean' ? val : String(val ?? '');
        })
      ),
      notes: sheet.notes,
      orientation: 'landscape',
      blankRowCountWhenEmpty: 10,
      headerColor: '#2E524E',
    });
    pages.push(...tablePages);
  }

  // 6. Optional Operational Plans Appendix PDF pages
  if (selection.includeOperationalPlans) {
    const rowsWithPlans = sheet.rows
      .map((r, idx) => ({ row: r, idx }))
      .filter(({ row }) => summarizeOperationalPlan(row.operationalPlan).hasContent);
    for (const { row, idx } of rowsWithPlans) {
      const heading = `${row.proposedTitle || row.prevProjectTitle || `ردیف ${toPersianDigits(idx + 1)}`}${row.prevCode.trim() ? ` (کد ${toPersianDigits(row.prevCode.trim())})` : ''}`;
      appendOperationalPlanPdfPages(row, heading, sheet.fiscalYear, pages);
    }
  }

  // 7. Optional Cost & Historical Analysis Appendix PDF pages
  if (selection.includeCostAnalyses) {
    const rowsWithCost = sheet.rows
      .map((r, idx) => ({ row: r, idx }))
      .filter(({ row }) =>
        summarizeCostAnalysis(row.costAnalysis, row.estimatedBudgetMillionRial).hasContent
      );
    for (const { row, idx } of rowsWithCost) {
      const heading = `${row.proposedTitle || row.prevProjectTitle || `ردیف ${toPersianDigits(idx + 1)}`}${row.prevCode.trim() ? ` (کد ${toPersianDigits(row.prevCode.trim())})` : ''}`;
      appendCostAnalysisPdfPages(row, heading, sheet.fiscalYear, pages);
    }
  }

  return buildPdfBlobFromRasterPages(pages);
}

export async function exportSelectiveProposalPdf(
  sheet: OrgBudgetProposalSheet,
  selection: ProposalExportSelection,
  fileName?: string
): Promise<SaveFileOutcome> {
  const blob = buildSelectiveProposalPdfBlob(sheet, selection);
  const suffix = selection.includeProposalTable
    ? selection.includeDonutChart || selection.includeBarChart || selection.includeSummaryKpis
      ? 'گزارش-کامل-بودجه-پیشنهادی'
      : 'جدول-بودجه-پیشنهادی'
    : 'خلاصه-و-نمودار-بودجه-پیشنهادی';
  const name = sanitizeExportFileName(
    fileName || `${suffix}-${sheet.fiscalYear || 'جدید'}`,
    '.pdf'
  );
  return saveBinaryFile(blob, name, 'exports', 'application/pdf');
}

export async function printSelectiveProposalReport(
  sheet: OrgBudgetProposalSheet,
  selection: ProposalExportSelection
): Promise<SaveFileOutcome | void> {
  const html = buildSelectiveProposalPrintHtml(sheet, selection);
  if (detectRuntimePlatform() === 'android') {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(`گزارش-بودجه-پیشنهادی-${sheet.fiscalYear || todayJalaliFileStamp()}`, '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }
  return triggerImmediateIframePrint(html);
}

/* ============================================================================
 * SINGLE BUDGET CODE DOSSIER — DEDICATED PRINT & PDF EXPORTER
 * ============================================================================ */

function resolveRowBudgetReadout(sheet: OrgBudgetProposalSheet, row: OrgBudgetProposalRow) {
  const cleanVal = sanitizeNumericInputString(row.estimatedBudgetMillionRial, {
    allowDecimal: true,
  });
  const numVal = parseProposalRowBudgetMillionRial(row.estimatedBudgetMillionRial);
  const formattedMillion = cleanVal
    ? `${formatGroupedNumericString(cleanVal)} میلیون ریال`
    : 'ثبت‌نشده';
  const tomanWords =
    numVal > 0 ? formatCurrencyWordsHelper(numVal, 'میلیون ریال') : '';
  const summary = summarizeOrgBudgetProposalSheet(sheet);
  const sharePercent =
    summary.totalMillionRial > 0 && numVal > 0
      ? Number(((numVal / summary.totalMillionRial) * 100).toFixed(1))
      : 0;
  return {
    numVal,
    formattedMillion,
    tomanWords,
    sharePercent,
    totalSheetMillionRial: summary.totalMillionRial,
  };
}

function formatMrValue(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '۰';
  return formatGroupedNumericString(formatCleanNumericString(val, 2));
}

function buildOperationalPlanHtmlInner(row: OrgBudgetProposalRow, customHeading?: string): string {
  const esc = sanitizeCsvOrXml;
  const plan = row.operationalPlan;
  const summary = summarizeOperationalPlan(plan);
  if (!plan || !summary.hasContent) {
    return `<div style="padding:10px;text-align:center;color:#788290;font-size:9pt">برنامه عملیاتی برای این کد بودجه ثبت نشده است.</div>`;
  }

  const stepsRowsHtml =
    plan.steps.length === 0
      ? `<tr><td colspan="7" style="text-align:center;padding:8px;color:#788290">گام عملیاتی ثبت نشده است.</td></tr>`
      : plan.steps
          .map(
            (st, i) => `
          <tr>
            <td style="text-align:center">${esc(toPersianDigits(i + 1))}</td>
            <td style="text-align:right;font-weight:bold;color:#1D3250">${esc(st.title || '—')}</td>
            <td style="text-align:center">${esc(st.season)}</td>
            <td style="text-align:center;white-space:nowrap">${esc(st.startDate ? formatJalaliDate(st.startDate) : '—')} تا ${esc(st.endDate ? formatJalaliDate(st.endDate) : '—')}</td>
            <td style="text-align:center;font-weight:bold;color:#2E524E">${esc(st.weightPercent ? `${toPersianDigits(st.weightPercent)}٪` : '—')}</td>
            <td style="text-align:right">${esc(st.responsible || '—')}</td>
            <td style="text-align:right">${esc(st.deliverable || st.status || '—')}</td>
          </tr>`
          )
          .join('');

  return `
    ${customHeading ? `<div style="font-weight:bold;color:#1D3250;font-size:10pt;margin-bottom:6px">${esc(customHeading)}</div>` : ''}
    ${
      plan.objectives || plan.principles || plan.prerequisitesAndRisks
        ? `<div style="display:grid;grid-template-columns:1fr;gap:6px;margin-bottom:8px">
            ${plan.objectives ? `<div><span style="font-size:8.5pt;color:#5B6573;font-weight:bold">اهداف کلان: </span><span style="font-size:9.2pt;color:#1D3250;white-space:pre-wrap">${esc(plan.objectives)}</span></div>` : ''}
            ${plan.principles ? `<div><span style="font-size:8.5pt;color:#5B6573;font-weight:bold">اصول و ضوابط اجرایی: </span><span style="font-size:9.2pt;color:#1D3250;white-space:pre-wrap">${esc(plan.principles)}</span></div>` : ''}
            ${plan.prerequisitesAndRisks ? `<div><span style="font-size:8.5pt;color:#5B6573;font-weight:bold">پیش‌نیازها و ریسک‌ها: </span><span style="font-size:9.2pt;color:#1D3250;white-space:pre-wrap">${esc(plan.prerequisitesAndRisks)}</span></div>` : ''}
          </div>`
        : ''
    }
    <table class="summary-table" style="width:100%;border-collapse:collapse;font-size:8.3pt">
      <thead>
        <tr>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:6%">ردیف</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:27%">عنوان گام عملیاتی</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:9%">فصل</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:19%">بازه زمانی (شمسی)</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:8%">وزن</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:14%">مسئول</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:17%">خروجی / وضعیت</th>
        </tr>
      </thead>
      <tbody>${stepsRowsHtml}</tbody>
      <tfoot>
        <tr style="background:#FAF8F3;font-weight:bold">
          <td colspan="4" style="padding:5px;border:1px solid #E2DDD0;text-align:left">جمع وزن گام‌ها (${esc(toPersianDigits(summary.stepCount))} گام):</td>
          <td style="padding:5px;border:1px solid #E2DDD0;text-align:center;color:#2E524E">${esc(formatPercent(summary.totalWeight))}</td>
          <td colspan="2" style="padding:5px;border:1px solid #E2DDD0;text-align:right;font-weight:normal;color:#5B6573">
            بهار: ${esc(formatPercent(summary.bySeason['بهار'].weight))} · تابستان: ${esc(formatPercent(summary.bySeason['تابستان'].weight))} · پاییز: ${esc(formatPercent(summary.bySeason['پاییز'].weight))} · زمستان: ${esc(formatPercent(summary.bySeason['زمستان'].weight))}
          </td>
        </tr>
      </tfoot>
    </table>
  `;
}

function buildCostAnalysisHtmlInner(row: OrgBudgetProposalRow, customHeading?: string): string {
  const esc = sanitizeCsvOrXml;
  const analysis = row.costAnalysis;
  const summary = summarizeCostAnalysis(analysis, row.estimatedBudgetMillionRial);
  if (!analysis || !summary.hasContent) {
    return `<div style="padding:10px;text-align:center;color:#788290;font-size:9pt">آنالیز هزینه‌ای و تاریخی برای این کد بودجه ثبت نشده است.</div>`;
  }

  const tomanWords =
    summary.totalMillionRial > 0
      ? formatCurrencyWordsHelper(summary.totalMillionRial, 'میلیون ریال')
      : '';

  const costRowsHtml =
    analysis.costItems.length === 0
      ? `<tr><td colspan="7" style="text-align:center;padding:8px;color:#788290">قلم هزینه‌ای ثبت نشده است.</td></tr>`
      : analysis.costItems
          .map((item, i) => {
            const total = computeCostItemTotalMillionRial(item);
            const share =
              summary.totalMillionRial > 0 && total > 0
                ? Number(((total / summary.totalMillionRial) * 100).toFixed(1))
                : 0;
            return `
              <tr>
                <td style="text-align:center">${esc(toPersianDigits(i + 1))}</td>
                <td style="text-align:right;font-weight:bold;color:#1D3250">${esc(item.title || '—')}</td>
                <td style="text-align:center">${esc(item.category)}</td>
                <td style="text-align:center">${esc(item.quantity ? toPersianDigits(item.quantity) : '—')} ${esc(item.unit || '')}</td>
                <td style="text-align:center">${esc(item.unitPriceMillionRial ? formatGroupedNumericString(item.unitPriceMillionRial) : '—')}</td>
                <td style="text-align:center;font-weight:bold;color:#1D3250">${esc(formatMrValue(total))} ${share > 0 ? `<span style="color:#2D6A4F;font-size:7.5pt">(${esc(formatPercent(share))})</span>` : ''}</td>
                <td style="text-align:right">${esc(item.priceBasis || '—')}</td>
              </tr>`;
          })
          .join('');

  const histRowsHtml =
    analysis.historicalRecords.length > 0
      ? `
        <div style="margin-top:8px;font-weight:bold;color:#243B5A;font-size:8.8pt;margin-bottom:4px">سوابق تاریخی سال‌های قبل</div>
        <table class="summary-table" style="width:100%;border-collapse:collapse;font-size:8.2pt">
          <thead>
            <tr>
              <th style="background:#243B5A;color:#fff;padding:4px 5px;border:1px solid #1B2D46;width:12%">سال مالی</th>
              <th style="background:#243B5A;color:#fff;padding:4px 5px;border:1px solid #1B2D46;width:16%">مصوب (میلیون ریال)</th>
              <th style="background:#243B5A;color:#fff;padding:4px 5px;border:1px solid #1B2D46;width:16%">عملکرد (میلیون ریال)</th>
              <th style="background:#243B5A;color:#fff;padding:4px 5px;border:1px solid #1B2D46;width:16%">تاریخ مرجع (شمسی)</th>
              <th style="background:#243B5A;color:#fff;padding:4px 5px;border:1px solid #1B2D46;width:12%">تعدیل/تورم</th>
              <th style="background:#243B5A;color:#fff;padding:4px 5px;border:1px solid #1B2D46;width:28%">توضیح / علت انحراف</th>
            </tr>
          </thead>
          <tbody>
            ${analysis.historicalRecords
              .map(
                (h) => `
              <tr>
                <td style="text-align:center;font-weight:bold">${esc(toPersianDigits(h.fiscalYear || '—'))}</td>
                <td style="text-align:center">${esc(h.approvedMillionRial ? formatGroupedNumericString(h.approvedMillionRial) : '—')}</td>
                <td style="text-align:center;font-weight:bold;color:#2D6A4F">${esc(h.actualMillionRial ? formatGroupedNumericString(h.actualMillionRial) : '—')}</td>
                <td style="text-align:center">${esc(h.referenceDate ? formatJalaliDate(h.referenceDate) : '—')}</td>
                <td style="text-align:center">${esc(h.inflationOrAdjustmentPercent ? `${toPersianDigits(h.inflationOrAdjustmentPercent)}٪` : '—')}</td>
                <td style="text-align:right">${esc(h.varianceReason || '—')}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  return `
    ${customHeading ? `<div style="font-weight:bold;color:#1D3250;font-size:10pt;margin-bottom:6px">${esc(customHeading)}</div>` : ''}
    <div style="display:flex;flex-wrap:wrap;gap:10px;font-size:8.5pt;color:#5B6573;margin-bottom:6px">
      <span><strong>مبنای قیمت‌گذاری:</strong> ${esc(analysis.pricingBasis || 'ثبت‌نشده')}</span>
      <span>·</span>
      <span><strong>تاریخ تنظیم آنالیز:</strong> ${esc(analysis.analysisDate ? formatJalaliDate(analysis.analysisDate) : 'ثبت‌نشده')}</span>
      <span>·</span>
      <span><strong>جمع کل آنالیز:</strong> <strong style="color:#1D3250">${esc(formatMrValue(summary.totalMillionRial))} میلیون ریال</strong>${tomanWords ? ` (${esc(tomanWords)})` : ''}</span>
      ${summary.growthVsLatestActualPercent !== null && summary.latestHistorical ? `<span>·</span><span><strong>تغییر نسبت به سال ${esc(toPersianDigits(summary.latestHistorical.fiscalYear))}:</strong> ${summary.growthVsLatestActualPercent > 0 ? '+' : ''}${esc(formatPercent(summary.growthVsLatestActualPercent))}</span>` : ''}
    </div>
    <table class="summary-table" style="width:100%;border-collapse:collapse;font-size:8.2pt">
      <thead>
        <tr>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:6%">ردیف</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:27%">شرح قلم هزینه</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:16%">دسته‌بندی</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:12%">مقدار / واحد</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:12%">بهای واحد</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:15%">جمع (میلیون ریال)</th>
          <th style="background:#2E524E;color:#fff;padding:5px;border:1px solid #223E3B;width:12%">مبنای قیمت</th>
        </tr>
      </thead>
      <tbody>${costRowsHtml}</tbody>
      <tfoot>
        <tr style="background:#FAF8F3;font-weight:bold">
          <td colspan="5" style="padding:5px;border:1px solid #E2DDD0;text-align:left">جمع کل آنالیز هزینه‌ای:</td>
          <td colspan="2" style="padding:5px;border:1px solid #E2DDD0;text-align:center;color:#1D3250">
            ${esc(formatMrValue(summary.totalMillionRial))} میلیون ریال ${tomanWords ? `(${esc(tomanWords)})` : ''}
          </td>
        </tr>
      </tfoot>
    </table>
    ${histRowsHtml}
    ${analysis.justificationNotes ? `<div style="margin-top:6px;padding:6px 8px;background:#FAF8F3;border:1px solid #E2DDD0;border-radius:6px;font-size:8.5pt;color:#263448"><strong>جمع‌بندی و توجیه تغییر بودجه:</strong> ${esc(analysis.justificationNotes)}</div>` : ''}
  `;
}

function appendOperationalPlanPdfPages(
  row: OrgBudgetProposalRow,
  headingTitle: string,
  fiscalYear: string,
  pages: PdfRasterPageInput[]
): void {
  const plan = row.operationalPlan;
  const summary = summarizeOperationalPlan(plan);
  if (!plan || !summary.hasContent) return;

  const pageW = 1190;
  const pageH = 1684;
  const marginX = 54;
  const marginY = 48;
  const contentW = pageW - marginX * 2;
  const maxY = pageH - marginY - 46;

  let currentCanvas!: HTMLCanvasElement;
  let ctx!: CanvasRenderingContext2D;
  let hasPage = false;
  let y = marginY;

  const finish = () => {
    if (!hasPage) return;
    ctx.fillStyle = '#64748B';
    ctx.font = `14px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('مدیریت اداره گلزار شهدا — برنامه عملیاتی کد بودجه پیشنهادی', pageW - marginX, pageH - 22);
    pages.push(canvasToRasterPage(currentCanvas, PDF_A4_PORTRAIT_PT));
  };

  const start = () => {
    if (hasPage) finish();
    const created = createHiResCanvas(pageW, pageH);
    currentCanvas = created.canvas;
    ctx = created.ctx;
    hasPage = true;
    y = marginY;
    ctx.direction = 'rtl';
    ctx.fillStyle = '#1D3250';
    ctx.font = `bold 21px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`برنامه عملیاتی — ${headingTitle}`, pageW - marginX, y, contentW - 220);
    ctx.fillStyle = '#5B6573';
    ctx.font = `14px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.fillText(`سال مالی ${toPersianDigits(fiscalYear || '—')} | ${formatJalaliDate(todayIsoDate())}`, marginX, y + 4);
    y += 38;
    ctx.strokeStyle = '#2E524E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, y);
    ctx.lineTo(pageW - marginX, y);
    ctx.stroke();
    y += 16;
  };

  const ensure = (h: number) => {
    if (!hasPage || y + h > maxY) start();
  };

  start();

  const drawTextBlock = (label: string, body: string) => {
    if (!body.trim()) return;
    ctx.font = `15px ${PDF_FONT_FAMILY}`;
    const lines = wrapTextLines(ctx, body, contentW - 28);
    const boxH = 34 + lines.length * 24 + 14;
    ensure(boxH + 10);
    ctx.fillStyle = '#FAF8F3';
    ctx.fillRect(marginX, y, contentW, boxH);
    ctx.strokeStyle = '#DFD6C2';
    ctx.lineWidth = 1;
    ctx.strokeRect(marginX, y, contentW, boxH);
    ctx.fillStyle = '#2E524E';
    ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(label, pageW - marginX - 14, y + 10);
    ctx.fillStyle = '#1D3250';
    ctx.font = `15px ${PDF_FONT_FAMILY}`;
    lines.forEach((ln, idx) => ctx.fillText(ln, pageW - marginX - 14, y + 34 + idx * 24));
    y += boxH + 10;
  };

  drawTextBlock('اهداف کلان و دستاورد مورد انتظار', plan.objectives);
  drawTextBlock('اصول و ضوابط اجرایی حاکم', plan.principles);
  drawTextBlock('پیش‌نیازها و ریسک‌های اجرایی', plan.prerequisitesAndRisks);

  if (plan.steps.length > 0) {
    const cols = [
      { label: 'ردیف', w: contentW * 0.06 },
      { label: 'عنوان گام عملیاتی', w: contentW * 0.30 },
      { label: 'فصل', w: contentW * 0.09 },
      { label: 'بازه زمانی شمسی', w: contentW * 0.21 },
      { label: 'وزن', w: contentW * 0.08 },
      { label: 'مسئول', w: contentW * 0.13 },
      { label: 'خروجی / وضعیت', w: contentW * 0.13 },
    ];
    const drawHead = () => {
      ensure(42);
      let rx = pageW - marginX;
      cols.forEach((col) => {
        const cx = rx - col.w;
        ctx.fillStyle = '#2E524E';
        ctx.fillRect(cx, y, col.w, 34);
        ctx.strokeStyle = '#223E3B';
        ctx.strokeRect(cx, y, col.w, 34);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold 13.5px ${PDF_FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(col.label, cx + col.w / 2, y + 17, col.w - 6);
        rx = cx;
      });
      y += 34;
    };
    drawHead();

    plan.steps.forEach((st, idx) => {
      ctx.font = `13.5px ${PDF_FONT_FAMILY}`;
      const titleLines = wrapTextLines(ctx, st.title || '—', cols[1].w - 12).slice(0, 3);
      const rowH = Math.max(40, titleLines.length * 20 + 16);
      if (y + rowH > maxY) {
        start();
        drawHead();
      }
      const dateStr = `${st.startDate ? formatJalaliDate(st.startDate) : '—'} تا ${st.endDate ? formatJalaliDate(st.endDate) : '—'}`;
      const cells = [
        toPersianDigits(idx + 1),
        st.title || '—',
        st.season,
        dateStr,
        st.weightPercent ? `${toPersianDigits(st.weightPercent)}٪` : '—',
        st.responsible || '—',
        st.deliverable || st.status || '—',
      ];
      let rx = pageW - marginX;
      cols.forEach((col, cIdx) => {
        const cx = rx - col.w;
        ctx.fillStyle = idx % 2 === 1 ? '#FAF8F3' : '#FFFFFF';
        ctx.fillRect(cx, y, col.w, rowH);
        ctx.strokeStyle = '#DFD6C2';
        ctx.strokeRect(cx, y, col.w, rowH);
        ctx.fillStyle = cIdx === 4 ? '#2E524E' : '#1D3250';
        ctx.font = `${cIdx === 1 || cIdx === 4 ? 'bold ' : ''}13px ${PDF_FONT_FAMILY}`;
        if (cIdx === 1) {
          ctx.textAlign = 'right';
          ctx.textBaseline = 'top';
          titleLines.forEach((ln, li) => ctx.fillText(ln, cx + col.w - 8, y + 8 + li * 20));
        } else {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(cells[cIdx], cx + col.w / 2, y + rowH / 2, col.w - 8);
        }
        rx = cx;
      });
      y += rowH;
    });

    ensure(36);
    ctx.fillStyle = '#F4F1E8';
    ctx.fillRect(marginX, y, contentW, 34);
    ctx.strokeStyle = '#DFD6C2';
    ctx.strokeRect(marginX, y, contentW, 34);
    ctx.fillStyle = '#1D3250';
    ctx.font = `bold 14px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `جمع وزن گام‌ها (${toPersianDigits(summary.stepCount)} گام): ${formatPercent(summary.totalWeight)}  ·  بهار ${formatPercent(summary.bySeason['بهار'].weight)} · تابستان ${formatPercent(summary.bySeason['تابستان'].weight)} · پاییز ${formatPercent(summary.bySeason['پاییز'].weight)} · زمستان ${formatPercent(summary.bySeason['زمستان'].weight)}`,
      pageW - marginX - 14,
      y + 17,
      contentW - 28
    );
  }

  finish();
}

function appendCostAnalysisPdfPages(
  row: OrgBudgetProposalRow,
  headingTitle: string,
  fiscalYear: string,
  pages: PdfRasterPageInput[]
): void {
  const analysis = row.costAnalysis;
  const summary = summarizeCostAnalysis(analysis, row.estimatedBudgetMillionRial);
  if (!analysis || !summary.hasContent) return;

  const pageW = 1190;
  const pageH = 1684;
  const marginX = 54;
  const marginY = 48;
  const contentW = pageW - marginX * 2;
  const maxY = pageH - marginY - 46;

  let currentCanvas!: HTMLCanvasElement;
  let ctx!: CanvasRenderingContext2D;
  let hasPage = false;
  let y = marginY;

  const finish = () => {
    if (!hasPage) return;
    ctx.fillStyle = '#64748B';
    ctx.font = `14px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('مدیریت اداره گلزار شهدا — آنالیز هزینه‌ای و تاریخی کد بودجه پیشنهادی', pageW - marginX, pageH - 22);
    pages.push(canvasToRasterPage(currentCanvas, PDF_A4_PORTRAIT_PT));
  };

  const start = () => {
    if (hasPage) finish();
    const created = createHiResCanvas(pageW, pageH);
    currentCanvas = created.canvas;
    ctx = created.ctx;
    hasPage = true;
    y = marginY;
    ctx.direction = 'rtl';
    ctx.fillStyle = '#1D3250';
    ctx.font = `bold 21px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`آنالیز هزینه‌ای و تاریخی — ${headingTitle}`, pageW - marginX, y, contentW - 220);
    ctx.fillStyle = '#5B6573';
    ctx.font = `14px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.fillText(`سال مالی ${toPersianDigits(fiscalYear || '—')} | ${formatJalaliDate(todayIsoDate())}`, marginX, y + 4);
    y += 38;
    ctx.strokeStyle = '#B38834';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, y);
    ctx.lineTo(pageW - marginX, y);
    ctx.stroke();
    y += 16;
  };

  const ensure = (h: number) => {
    if (!hasPage || y + h > maxY) start();
  };

  start();

  // Summary strip
  const tomanWords =
    summary.totalMillionRial > 0
      ? formatCurrencyWordsHelper(summary.totalMillionRial, 'میلیون ریال')
      : '';
  ctx.fillStyle = '#FDF8EA';
  ctx.fillRect(marginX, y, contentW, 56);
  ctx.strokeStyle = '#D4B46A';
  ctx.strokeRect(marginX, y, contentW, 56);
  ctx.fillStyle = '#1D3250';
  ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `جمع آنالیز: ${formatMrValue(summary.totalMillionRial)} میلیون ریال${tomanWords ? ` (${tomanWords})` : ''}  ·  مبنا: ${analysis.pricingBasis || '—'}  ·  تاریخ آنالیز: ${analysis.analysisDate ? formatJalaliDate(analysis.analysisDate) : '—'}`,
    pageW - marginX - 14,
    y + 28,
    contentW - 28
  );
  y += 72;

  // Cost Items Table
  if (analysis.costItems.length > 0) {
    const cols = [
      { label: 'ردیف', w: contentW * 0.06 },
      { label: 'شرح قلم هزینه', w: contentW * 0.30 },
      { label: 'دسته‌بندی', w: contentW * 0.16 },
      { label: 'مقدار / واحد', w: contentW * 0.12 },
      { label: 'بهای واحد', w: contentW * 0.11 },
      { label: 'جمع (میلیون ریال)', w: contentW * 0.14 },
      { label: 'مبنای قیمت', w: contentW * 0.11 },
    ];
    const drawHead = () => {
      ensure(40);
      let rx = pageW - marginX;
      cols.forEach((col) => {
        const cx = rx - col.w;
        ctx.fillStyle = '#2E524E';
        ctx.fillRect(cx, y, col.w, 34);
        ctx.strokeStyle = '#223E3B';
        ctx.strokeRect(cx, y, col.w, 34);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold 13px ${PDF_FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(col.label, cx + col.w / 2, y + 17, col.w - 6);
        rx = cx;
      });
      y += 34;
    };
    drawHead();

    analysis.costItems.forEach((item, idx) => {
      ctx.font = `13px ${PDF_FONT_FAMILY}`;
      const titleLines = wrapTextLines(ctx, item.title || '—', cols[1].w - 12).slice(0, 2);
      const rowH = Math.max(38, titleLines.length * 20 + 14);
      if (y + rowH > maxY) {
        start();
        drawHead();
      }
      const total = computeCostItemTotalMillionRial(item);
      const cells = [
        toPersianDigits(idx + 1),
        item.title || '—',
        item.category,
        `${item.quantity ? toPersianDigits(item.quantity) : '—'} ${item.unit || ''}`.trim(),
        item.unitPriceMillionRial ? formatGroupedNumericString(item.unitPriceMillionRial) : '—',
        formatMrValue(total),
        item.priceBasis || '—',
      ];
      let rx = pageW - marginX;
      cols.forEach((col, cIdx) => {
        const cx = rx - col.w;
        ctx.fillStyle = idx % 2 === 1 ? '#FAF8F3' : '#FFFFFF';
        ctx.fillRect(cx, y, col.w, rowH);
        ctx.strokeStyle = '#DFD6C2';
        ctx.strokeRect(cx, y, col.w, rowH);
        ctx.fillStyle = cIdx === 5 ? '#1D3250' : '#263448';
        ctx.font = `${cIdx === 1 || cIdx === 5 ? 'bold ' : ''}13px ${PDF_FONT_FAMILY}`;
        if (cIdx === 1) {
          ctx.textAlign = 'right';
          ctx.textBaseline = 'top';
          titleLines.forEach((ln, li) => ctx.fillText(ln, cx + col.w - 8, y + 8 + li * 20));
        } else {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(cells[cIdx], cx + col.w / 2, y + rowH / 2, col.w - 8);
        }
        rx = cx;
      });
      y += rowH;
    });
    y += 18;
  }

  // Historical Records Table
  if (analysis.historicalRecords.length > 0) {
    ensure(80);
    ctx.fillStyle = '#243B5A';
    ctx.font = `bold 16px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('سوابق تاریخی سال‌های گذشته', pageW - marginX, y);
    y += 28;

    const hCols = [
      { label: 'سال مالی', w: contentW * 0.12 },
      { label: 'مصوب (میلیون ریال)', w: contentW * 0.16 },
      { label: 'عملکرد (میلیون ریال)', w: contentW * 0.16 },
      { label: 'تاریخ مرجع', w: contentW * 0.16 },
      { label: 'تعدیل ٪', w: contentW * 0.10 },
      { label: 'توضیح / علت تغییر', w: contentW * 0.30 },
    ];
    let rx = pageW - marginX;
    hCols.forEach((col) => {
      const cx = rx - col.w;
      ctx.fillStyle = '#243B5A';
      ctx.fillRect(cx, y, col.w, 34);
      ctx.strokeStyle = '#1B2D46';
      ctx.strokeRect(cx, y, col.w, 34);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold 13px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(col.label, cx + col.w / 2, y + 17, col.w - 6);
      rx = cx;
    });
    y += 34;

    analysis.historicalRecords.forEach((h, idx) => {
      ensure(42);
      const rowH = 38;
      const cells = [
        toPersianDigits(h.fiscalYear || '—'),
        h.approvedMillionRial ? formatGroupedNumericString(h.approvedMillionRial) : '—',
        h.actualMillionRial ? formatGroupedNumericString(h.actualMillionRial) : '—',
        h.referenceDate ? formatJalaliDate(h.referenceDate) : '—',
        h.inflationOrAdjustmentPercent ? `${toPersianDigits(h.inflationOrAdjustmentPercent)}٪` : '—',
        h.varianceReason || '—',
      ];
      let rxx = pageW - marginX;
      hCols.forEach((col, cIdx) => {
        const cx = rxx - col.w;
        ctx.fillStyle = idx % 2 === 1 ? '#FAF8F3' : '#FFFFFF';
        ctx.fillRect(cx, y, col.w, rowH);
        ctx.strokeStyle = '#DFD6C2';
        ctx.strokeRect(cx, y, col.w, rowH);
        ctx.fillStyle = cIdx === 2 ? '#2D6A4F' : '#1D3250';
        ctx.font = `${cIdx === 0 || cIdx === 2 ? 'bold ' : ''}13px ${PDF_FONT_FAMILY}`;
        ctx.textAlign = cIdx === 5 ? 'right' : 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cells[cIdx], cIdx === 5 ? cx + col.w - 8 : cx + col.w / 2, y + rowH / 2, col.w - 10);
        rxx = cx;
      });
      y += rowH;
    });
    y += 16;
  }

  if (analysis.justificationNotes.trim()) {
    ctx.font = `15px ${PDF_FONT_FAMILY}`;
    const lines = wrapTextLines(ctx, analysis.justificationNotes, contentW - 28);
    const boxH = 34 + lines.length * 24 + 14;
    ensure(boxH + 10);
    ctx.fillStyle = '#FAF8F3';
    ctx.fillRect(marginX, y, contentW, boxH);
    ctx.strokeStyle = '#DFD6C2';
    ctx.strokeRect(marginX, y, contentW, boxH);
    ctx.fillStyle = '#243B5A';
    ctx.font = `bold 15px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('جمع‌بندی و توجیه تغییر بودجه نسبت به سوابق تاریخی', pageW - marginX - 14, y + 10);
    ctx.fillStyle = '#1D3250';
    ctx.font = `15px ${PDF_FONT_FAMILY}`;
    lines.forEach((ln, idx) => ctx.fillText(ln, pageW - marginX - 14, y + 34 + idx * 24));
  }

  finish();
}

export function buildSingleProposalRowPrintHtml(
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  options: SingleProposalRowExportOptions = DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
): string {
  const esc = sanitizeCsvOrXml;
  const readout = resolveRowBudgetReadout(sheet, row);
  const continuityLabel =
    row.continuous && row.nonContinuous
      ? 'مستمر و غیرمستمر'
      : row.continuous
        ? 'مستمر'
        : row.nonContinuous
          ? 'غیرمستمر'
          : 'مشخص‌نشده';

  const headingTitle = row.proposedTitle || row.prevProjectTitle || `ردیف ${toPersianDigits(rowIndex + 1)}`;
  const opSummary = summarizeOperationalPlan(row.operationalPlan);
  const costSummary = summarizeCostAnalysis(row.costAnalysis, row.estimatedBudgetMillionRial);

  const baseSectionsHtml = options.includeBaseInfo
    ? `
  <section class="highlight-strip">
    <div class="hl-cell">
      <div class="hl-label">برآورد بودجه سال جدید</div>
      <div class="hl-val">${esc(readout.formattedMillion)}</div>
      ${readout.tomanWords ? `<div class="hl-sub">${esc(readout.tomanWords)}</div>` : ''}
    </div>
    <div class="hl-cell">
      <div class="hl-label">سهم از کل بودجه فرم</div>
      <div class="hl-val">${readout.numVal > 0 ? esc(formatPercent(readout.sharePercent)) : '—'}</div>
      <div class="hl-sub" style="color:#5B6573;font-weight:normal">کد بودجه: ${esc(row.prevCode ? toPersianDigits(row.prevCode) : '—')}</div>
    </div>
    <div class="hl-cell">
      <div class="hl-label">نوع استمرار</div>
      <div class="hl-val">${esc(continuityLabel)}</div>
      <div class="hl-sub" style="color:#5B6573;font-weight:normal">${row.continuous ? '✓ مستمر' : '□ مستمر'} · ${row.nonContinuous ? '✓ غیرمستمر' : '□ غیرمستمر'}</div>
    </div>
  </section>

  <section class="section">
    <div class="section-title">۱. سوابق سال قبل</div>
    <div class="section-body">
      <div class="grid-2">
        <div class="field">
          <div class="field-label">پروژه / اقدام سال قبل</div>
          <div class="field-value">${esc(row.prevProjectTitle || '—')}</div>
        </div>
        <div class="field">
          <div class="field-label">کد سال قبل</div>
          <div class="field-value">${esc(row.prevCode ? toPersianDigits(row.prevCode) : '—')}</div>
        </div>
      </div>
      <div class="field" style="margin-top:6px">
        <div class="field-label">شرح سال قبل</div>
        <div class="field-value normal">${esc(row.prevDescription || '—')}</div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-title">۲. پیشنهاد سال جدید و اولویت‌ها</div>
    <div class="section-body">
      <div class="grid-2">
        <div class="field">
          <div class="field-label">عنوان پیشنهادی پروژه / اقدام سال جدید</div>
          <div class="field-value">${esc(row.proposedTitle || '—')}</div>
        </div>
        <div class="field">
          <div class="field-label">معاونت / اداره متولی</div>
          <div class="field-value">${esc(row.department || '—')}</div>
        </div>
      </div>
      <div class="field" style="margin-top:6px">
        <div class="field-label">شرح جزئیات سال جدید</div>
        <div class="field-value normal">${esc(row.proposedDetails || '—')}</div>
      </div>
      <div class="grid-3" style="margin-top:8px">
        <div class="box-cell">
          <div class="field-label">اولویت ۱</div>
          <div class="field-value">${esc(row.priority1 ? toPersianDigits(row.priority1) : '—')}</div>
        </div>
        <div class="box-cell">
          <div class="field-label">اولویت ۲</div>
          <div class="field-value">${esc(row.priority2 ? toPersianDigits(row.priority2) : '—')}</div>
        </div>
        <div class="box-cell">
          <div class="field-label">اولویت ۳</div>
          <div class="field-value">${esc(row.priority3 ? toPersianDigits(row.priority3) : '—')}</div>
        </div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-title">۳. واحد و مقدار سنجش</div>
    <div class="section-body">
      <div class="grid-4">
        <div class="box-cell">
          <div class="field-label">واحد سنجش سال قبل</div>
          <div class="field-value">${esc(row.prevUnit || '—')}</div>
        </div>
        <div class="box-cell">
          <div class="field-label">مقدار / حجم سال قبل</div>
          <div class="field-value">${esc(row.prevVolume ? toPersianDigits(row.prevVolume) : '—')}</div>
        </div>
        <div class="box-cell">
          <div class="field-label">واحد سنجش سال جدید</div>
          <div class="field-value">${esc(row.newUnit || '—')}</div>
        </div>
        <div class="box-cell">
          <div class="field-label">مقدار / حجم سال جدید</div>
          <div class="field-value">${esc(row.newVolume ? toPersianDigits(row.newVolume) : '—')}</div>
        </div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="section-title">۴. توزیع فصلی</div>
    <div class="section-body">
      <div class="grid-4">
        <div class="box-cell">
          <div class="field-label">سهم بهار</div>
          <div class="field-value">${esc(row.springShare ? toPersianDigits(row.springShare) : '—')}</div>
        </div>
        <div class="box-cell">
          <div class="field-label">سهم تابستان</div>
          <div class="field-value">${esc(row.summerShare ? toPersianDigits(row.summerShare) : '—')}</div>
        </div>
        <div class="box-cell">
          <div class="field-label">سهم پاییز</div>
          <div class="field-value">${esc(row.autumnShare ? toPersianDigits(row.autumnShare) : '—')}</div>
        </div>
        <div class="box-cell">
          <div class="field-label">سهم زمستان</div>
          <div class="field-value">${esc(row.winterShare ? toPersianDigits(row.winterShare) : '—')}</div>
        </div>
      </div>
    </div>
  </section>`
    : '';

  const operationalSectionHtml =
    options.includeOperationalPlan && (opSummary.hasContent || !options.includeBaseInfo)
      ? `
  <section class="section">
    <div class="section-title">${options.includeBaseInfo ? '۵. ' : ''}برنامه عملیاتی و اصول اجرایی</div>
    <div class="section-body">${buildOperationalPlanHtmlInner(row)}</div>
  </section>`
      : '';

  const costSectionHtml =
    options.includeCostAnalysis && (costSummary.hasContent || !options.includeBaseInfo)
      ? `
  <section class="section">
    <div class="section-title">${options.includeBaseInfo ? (operationalSectionHtml ? '۶. ' : '۵. ') : ''}آنالیز هزینه‌ای و تاریخی</div>
    <div class="section-body">${buildCostAnalysisHtmlInner(row)}</div>
  </section>`
      : '';

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>شناسنامه کد پروژه بودجه پیشنهادی — ${esc(headingTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 11mm 11mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'B Zar', 'BZar', 'Zar', Tahoma, Arial, sans-serif;
      color: #1F2937;
      direction: rtl;
      margin: 0;
      padding: 10px;
      background: #FFFFFF;
      font-size: 10.5pt;
      line-height: 1.55;
    }
    .header {
      border-bottom: 2px solid #2E524E;
      padding-bottom: 8px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .header h1 { margin: 0 0 4px 0; font-size: 14pt; color: #1D3250; }
    .header .sub { font-size: 9.5pt; color: #5B6573; }
    .header .meta { font-size: 9pt; color: #4B5563; text-align: left; white-space: nowrap; }
    .highlight-strip {
      display: grid;
      grid-template-columns: 1.5fr 1fr 1fr;
      border: 1.5px solid #D4B46A;
      border-radius: 8px;
      background: #FDF8EA;
      margin-bottom: 14px;
      overflow: hidden;
    }
    .hl-cell { padding: 10px 12px; border-left: 1px solid #E8D9B0; }
    .hl-cell:last-child { border-left: 0; }
    .hl-label { font-size: 8.5pt; color: #785616; }
    .hl-val { font-size: 12.5pt; font-weight: bold; color: #1D3250; margin-top: 2px; }
    .hl-sub { font-size: 9pt; color: #2D6A4F; font-weight: bold; margin-top: 2px; }
    .section {
      border: 1px solid #DFD6C2;
      border-radius: 8px;
      margin-bottom: 12px;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .section-title {
      background: #F4F1E8;
      border-bottom: 1px solid #E2DDD0;
      padding: 6px 12px;
      font-size: 10.5pt;
      font-weight: bold;
      color: #2E524E;
    }
    .section-body { padding: 10px 12px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px 14px; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .field { margin-bottom: 6px; }
    .field-label { font-size: 8.5pt; color: #5B6573; margin-bottom: 2px; }
    .field-value {
      font-size: 10pt;
      color: #1D3250;
      font-weight: bold;
      white-space: pre-wrap;
    }
    .field-value.normal { font-weight: normal; }
    .box-cell {
      border: 1px solid #E6E1D6;
      border-radius: 6px;
      padding: 7px 9px;
      text-align: center;
      background: #FAF8F3;
    }
    table.summary-table td { padding: 5px 6px; border: 1px solid #E2DDD0; }
    table.summary-table tbody tr:nth-child(even) td { background: #FAF8F3; }
    .footer {
      margin-top: 16px;
      padding-top: 8px;
      border-top: 1px solid #E2DDD0;
      display: flex;
      justify-content: space-between;
      font-size: 8.5pt;
      color: #64748B;
    }
    @media print {
      body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <header class="header">
    <div>
      <h1>${esc(headingTitle)}</h1>
      <div class="sub">
        ${esc(sheet.sheetTitle)} · ردیف ${esc(toPersianDigits(rowIndex + 1))} · کد سال قبل: ${esc(row.prevCode ? toPersianDigits(row.prevCode) : 'ثبت‌نشده')} · متولی: ${esc(row.department || 'ثبت‌نشده')}
      </div>
    </div>
    <div class="meta">
      <div>سال مالی: ${esc(toPersianDigits(sheet.fiscalYear || '—'))}</div>
      <div>تاریخ چاپ: ${esc(formatJalaliDate(todayIsoDate()))}</div>
    </div>
  </header>

  ${baseSectionsHtml}
  ${operationalSectionHtml}
  ${costSectionHtml}

  <footer class="footer">
    <span>مدیریت اداره گلزار شهدا — شناسنامه اختصاصی کد بودجه پیشنهادی</span>
    <span>ردیف ${esc(toPersianDigits(rowIndex + 1))} از ${esc(toPersianDigits(sheet.rows.length))}</span>
  </footer>
</body>
</html>`;
}

export function buildSingleProposalRowPdfBlob(
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  options: SingleProposalRowExportOptions = DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
): Blob {
  const pageW = 1190;
  const pageH = 1684;
  const marginX = 56;
  const marginY = 48;
  const contentW = pageW - marginX * 2;
  const maxY = pageH - marginY - 46;

  const readout = resolveRowBudgetReadout(sheet, row);
  const headingTitle =
    row.proposedTitle || row.prevProjectTitle || `ردیف ${toPersianDigits(rowIndex + 1)}`;
  const continuityLabel =
    row.continuous && row.nonContinuous
      ? 'مستمر و غیرمستمر'
      : row.continuous
        ? 'مستمر'
        : row.nonContinuous
          ? 'غیرمستمر'
          : 'مشخص‌نشده';

  const pages: PdfRasterPageInput[] = [];

  if (options.includeBaseInfo) {
    let currentCanvas!: HTMLCanvasElement;
    let ctx!: CanvasRenderingContext2D;
    let hasPage = false;
    let y = marginY;
    let pageNum = 0;

    const finishPage = () => {
      if (!hasPage) return;
      ctx.fillStyle = '#64748B';
      ctx.font = `14px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        'مدیریت اداره گلزار شهدا — شناسنامه اختصاصی کد بودجه پیشنهادی',
        pageW - marginX,
        pageH - 22
      );
      ctx.textAlign = 'left';
      ctx.fillText(`صفحه ${toPersianDigits(pageNum)}`, marginX, pageH - 22);
      pages.push(canvasToRasterPage(currentCanvas, PDF_A4_PORTRAIT_PT));
    };

    const newPage = () => {
      if (hasPage) finishPage();
      pageNum += 1;
      const created = createHiResCanvas(pageW, pageH);
      currentCanvas = created.canvas;
      ctx = created.ctx;
      hasPage = true;
      y = marginY;

      ctx.direction = 'rtl';
      ctx.fillStyle = '#1D3250';
      ctx.font = `bold 24px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(headingTitle, pageW - marginX, y, contentW - 240);

      ctx.fillStyle = '#4B5563';
      ctx.font = `15px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillText(
        `سال مالی: ${toPersianDigits(sheet.fiscalYear || '—')} | تاریخ: ${formatJalaliDate(todayIsoDate())}`,
        marginX,
        y + 5
      );

      y += 36;
      ctx.fillStyle = '#5B6573';
      ctx.font = `15px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.fillText(
        `${sheet.sheetTitle} · ردیف ${toPersianDigits(rowIndex + 1)} · کد سال قبل: ${row.prevCode ? toPersianDigits(row.prevCode) : 'ثبت‌نشده'} · متولی: ${row.department || 'ثبت‌نشده'}`,
        pageW - marginX,
        y,
        contentW
      );
      y += 28;
      ctx.strokeStyle = '#2E524E';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(marginX, y);
      ctx.lineTo(pageW - marginX, y);
      ctx.stroke();
      y += 18;
    };

    const ensureSpace = (needed: number) => {
      if (!ctx || y + needed > maxY) newPage();
    };

    newPage();

    if (ctx) {
      const stripH = 114;
      const colW = contentW / 3;
      ctx.fillStyle = '#FDF8EA';
      ctx.fillRect(marginX, y, contentW, stripH);
      ctx.strokeStyle = '#D4B46A';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(marginX, y, contentW, stripH);

      for (let i = 1; i < 3; i += 1) {
        ctx.strokeStyle = '#E8D9B0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(marginX + colW * i, y);
        ctx.lineTo(marginX + colW * i, y + stripH);
        ctx.stroke();
      }

      const drawHl = (
        colIndexFromRight: number,
        label: string,
        val: string,
        sub: string,
        subColor: string
      ) => {
        const rx = pageW - marginX - colIndexFromRight * colW - 16;
        ctx!.textAlign = 'right';
        ctx!.textBaseline = 'top';
        ctx!.fillStyle = '#785616';
        ctx!.font = `14px ${PDF_FONT_FAMILY}`;
        ctx!.fillText(label, rx, y + 14);
        ctx!.fillStyle = '#1D3250';
        ctx!.font = `bold 20px ${PDF_FONT_FAMILY}`;
        ctx!.fillText(val, rx, y + 40, colW - 28);
        if (sub) {
          ctx!.fillStyle = subColor;
          ctx!.font = `bold 14px ${PDF_FONT_FAMILY}`;
          ctx!.fillText(sub, rx, y + 76, colW - 28);
        }
      };

      drawHl(0, 'برآورد بودجه سال جدید', readout.formattedMillion, readout.tomanWords, '#2D6A4F');
      drawHl(
        1,
        'سهم از کل بودجه فرم',
        readout.numVal > 0 ? formatPercent(readout.sharePercent) : '—',
        `کد بودجه: ${row.prevCode ? toPersianDigits(row.prevCode) : '—'}`,
        '#5B6573'
      );
      drawHl(
        2,
        'نوع استمرار',
        continuityLabel,
        `${row.continuous ? '✓ مستمر' : '□ مستمر'} · ${row.nonContinuous ? '✓ غیرمستمر' : '□ غیرمستمر'}`,
        '#5B6573'
      );

      y += stripH + 20;
    }

    const drawKeyValSection = (
      sectionTitle: string,
      pairs: Array<{ label: string; value: string; fullWidth?: boolean }>,
      gridBoxes?: Array<{ label: string; value: string }>
    ) => {
      if (!ctx) return;
      ctx.font = `16px ${PDF_FONT_FAMILY}`;
      const fullWidthItems = pairs.filter((p) => p.fullWidth);
      const halfItems = pairs.filter((p) => !p.fullWidth);
      const halfRows = Math.ceil(halfItems.length / 2);

      let bodyH = 16 + halfRows * 58;
      for (const fw of fullWidthItems) {
        const lines = wrapTextLines(ctx, fw.value || '—', contentW - 32);
        bodyH += 30 + Math.max(1, lines.length) * 26 + 12;
      }
      if (gridBoxes && gridBoxes.length > 0) {
        bodyH += 86;
      }
      const totalH = 40 + bodyH;
      ensureSpace(totalH + 14);
      if (!ctx) return;

      const topY = y;
      ctx.fillStyle = '#F4F1E8';
      ctx.fillRect(marginX, topY, contentW, 38);
      ctx.strokeStyle = '#DFD6C2';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(marginX, topY, contentW, 38);
      ctx.fillStyle = '#2E524E';
      ctx.font = `bold 17px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(sectionTitle, pageW - marginX - 16, topY + 19);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(marginX, topY + 38, contentW, bodyH);
      ctx.strokeStyle = '#DFD6C2';
      ctx.strokeRect(marginX, topY + 38, contentW, bodyH);

      let cy = topY + 52;
      const halfW = (contentW - 48) / 2;
      for (let i = 0; i < halfItems.length; i += 2) {
        const rightItem = halfItems[i];
        const leftItem = halfItems[i + 1];
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';

        if (rightItem) {
          ctx.fillStyle = '#5B6573';
          ctx.font = `13.5px ${PDF_FONT_FAMILY}`;
          ctx.fillText(rightItem.label, pageW - marginX - 16, cy);
          ctx.fillStyle = '#1D3250';
          ctx.font = `bold 16px ${PDF_FONT_FAMILY}`;
          ctx.fillText(rightItem.value || '—', pageW - marginX - 16, cy + 22, halfW);
        }
        if (leftItem) {
          const lx = pageW - marginX - 32 - halfW;
          ctx.fillStyle = '#5B6573';
          ctx.font = `13.5px ${PDF_FONT_FAMILY}`;
          ctx.fillText(leftItem.label, lx, cy);
          ctx.fillStyle = '#1D3250';
          ctx.font = `bold 16px ${PDF_FONT_FAMILY}`;
          ctx.fillText(leftItem.value || '—', lx, cy + 22, halfW);
        }
        cy += 58;
      }

      for (const fw of fullWidthItems) {
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#5B6573';
        ctx.font = `13.5px ${PDF_FONT_FAMILY}`;
        ctx.fillText(fw.label, pageW - marginX - 16, cy);
        cy += 24;
        ctx.fillStyle = '#1D3250';
        ctx.font = `16px ${PDF_FONT_FAMILY}`;
        const lines = wrapTextLines(ctx, fw.value || '—', contentW - 32);
        const safeLines = lines.length > 0 ? lines : ['—'];
        safeLines.forEach((ln, idx) => ctx!.fillText(ln, pageW - marginX - 16, cy + idx * 26));
        cy += safeLines.length * 26 + 14;
      }

      if (gridBoxes && gridBoxes.length > 0) {
        const gap = 14;
        const boxW = (contentW - 32 - gap * (gridBoxes.length - 1)) / gridBoxes.length;
        gridBoxes.forEach((box, idx) => {
          const bx = pageW - marginX - 16 - boxW - idx * (boxW + gap);
          ctx!.fillStyle = '#FAF8F3';
          ctx!.fillRect(bx, cy, boxW, 66);
          ctx!.strokeStyle = '#E6E1D6';
          ctx!.strokeRect(bx, cy, boxW, 66);
          ctx!.textAlign = 'center';
          ctx!.textBaseline = 'top';
          ctx!.fillStyle = '#5B6573';
          ctx!.font = `13px ${PDF_FONT_FAMILY}`;
          ctx!.fillText(box.label, bx + boxW / 2, cy + 10, boxW - 12);
          ctx!.fillStyle = '#1D3250';
          ctx!.font = `bold 16px ${PDF_FONT_FAMILY}`;
          ctx!.fillText(box.value || '—', bx + boxW / 2, cy + 34, boxW - 12);
        });
      }

      y = topY + totalH + 16;
    };

    drawKeyValSection('۱. سوابق سال قبل', [
      { label: 'پروژه / اقدام سال قبل', value: row.prevProjectTitle || '—' },
      { label: 'کد سال قبل', value: row.prevCode ? toPersianDigits(row.prevCode) : '—' },
      { label: 'شرح سال قبل', value: row.prevDescription || '—', fullWidth: true },
    ]);

    drawKeyValSection(
      '۲. پیشنهاد سال جدید و اولویت‌ها',
      [
        { label: 'عنوان پیشنهادی پروژه / اقدام سال جدید', value: row.proposedTitle || '—' },
        { label: 'معاونت / اداره متولی', value: row.department || '—' },
        { label: 'شرح جزئیات سال جدید', value: row.proposedDetails || '—', fullWidth: true },
      ],
      [
        { label: 'اولویت ۱', value: row.priority1 ? toPersianDigits(row.priority1) : '—' },
        { label: 'اولویت ۲', value: row.priority2 ? toPersianDigits(row.priority2) : '—' },
        { label: 'اولویت ۳', value: row.priority3 ? toPersianDigits(row.priority3) : '—' },
      ]
    );

    drawKeyValSection('۳. واحد و مقدار سنجش', [], [
      { label: 'واحد سنجش سال قبل', value: row.prevUnit || '—' },
      { label: 'مقدار / حجم سال قبل', value: row.prevVolume ? toPersianDigits(row.prevVolume) : '—' },
      { label: 'واحد سنجش سال جدید', value: row.newUnit || '—' },
      { label: 'مقدار / حجم سال جدید', value: row.newVolume ? toPersianDigits(row.newVolume) : '—' },
    ]);

    drawKeyValSection('۴. توزیع فصلی', [], [
      { label: 'سهم بهار', value: row.springShare ? toPersianDigits(row.springShare) : '—' },
      { label: 'سهم تابستان', value: row.summerShare ? toPersianDigits(row.summerShare) : '—' },
      { label: 'سهم پاییز', value: row.autumnShare ? toPersianDigits(row.autumnShare) : '—' },
      { label: 'سهم زمستان', value: row.winterShare ? toPersianDigits(row.winterShare) : '—' },
    ]);

    finishPage();
  }

  if (options.includeOperationalPlan) {
    appendOperationalPlanPdfPages(row, headingTitle, sheet.fiscalYear, pages);
  }

  if (options.includeCostAnalysis) {
    appendCostAnalysisPdfPages(row, headingTitle, sheet.fiscalYear, pages);
  }

  if (pages.length === 0) {
    // Fallback to base info if user selected only empty tabs
    return buildSingleProposalRowPdfBlob(sheet, row, rowIndex, {
      includeBaseInfo: true,
      includeOperationalPlan: false,
      includeCostAnalysis: false,
    });
  }

  return buildPdfBlobFromRasterPages(pages);
}

export async function exportSingleProposalRowPdf(
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  fileName?: string,
  options: SingleProposalRowExportOptions = DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
): Promise<SaveFileOutcome> {
  const blob = buildSingleProposalRowPdfBlob(sheet, row, rowIndex, options);
  const codePart = row.prevCode.trim() || `ردیف-${rowIndex + 1}`;
  const name = sanitizeExportFileName(
    fileName || `شناسنامه-کد-بودجه-${codePart}-${sheet.fiscalYear || 'جدید'}`,
    '.pdf'
  );
  return saveBinaryFile(blob, name, 'exports', 'application/pdf');
}

export async function printSingleProposalRow(
  sheet: OrgBudgetProposalSheet,
  row: OrgBudgetProposalRow,
  rowIndex: number,
  options: SingleProposalRowExportOptions = DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
): Promise<SaveFileOutcome | void> {
  const html = buildSingleProposalRowPrintHtml(sheet, row, rowIndex, options);
  if (detectRuntimePlatform() === 'android') {
    const codePart = row.prevCode.trim() || `row-${rowIndex + 1}`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(`شناسنامه-کد-بودجه-${codePart}`, '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }
  return triggerImmediateIframePrint(html);
}
