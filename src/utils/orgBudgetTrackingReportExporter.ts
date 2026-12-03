import {
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  formatJalaliDate,
  formatPercent,
  sanitizeCsvOrXml,
  sanitizeNumericInputString,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from './format';
import {
  formatTrackingMoney,
  formatTrackingPercent,
  formatTrackingRelationType,
  ORG_BUDGET_TRACKING_COLUMNS,
  OrgBudgetTrackingRow,
  OrgBudgetTrackingSheet,
} from './orgBudgetForms';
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

export type TrackingMetricKey =
  | 'notifiedCredit'
  | 'allocatedCredit'
  | 'currentYearFundedAmount'
  | 'statementAmount'
  | 'finalCost';

export type TrackingUnitScale = 'rial' | 'million_rial' | 'billion_rial' | 'toman';

export interface TrackingExportSelection {
  includeSummaryKpis: boolean;
  includeDonutChart: boolean;
  includeCodeBreakdown: boolean;
  includeBarChart: boolean;
  includeTrackingTable: boolean;
  metricKey: TrackingMetricKey;
  unitScale: TrackingUnitScale;
}

export const TRACKING_METRIC_LABELS: Record<TrackingMetricKey, string> = {
  notifiedCredit: 'اعتبار ابلاغی',
  allocatedCredit: 'اعتبار تخصیص‌یافته',
  currentYearFundedAmount: 'تأمین اعتبار سال جاری',
  statementAmount: 'مبلغ صورت‌وضعیت',
  finalCost: 'هزینه قطعی',
};

export const TRACKING_CHART_COLORS = [
  '#2E524E',
  '#243B5A',
  '#B38834',
  '#3D6B59',
  '#4C6B8A',
  '#8C6239',
  '#5A4D7C',
  '#2F7A73',
  '#9A5B47',
  '#355E7E',
] as const;

export const DEFAULT_TRACKING_EXPORT_SELECTION: TrackingExportSelection = {
  includeSummaryKpis: true,
  includeDonutChart: true,
  includeCodeBreakdown: true,
  includeBarChart: true,
  includeTrackingTable: false,
  metricKey: 'notifiedCredit',
  unitScale: 'million_rial',
};

export function hasAnyTrackingExportSection(selection: TrackingExportSelection): boolean {
  return Boolean(
    selection.includeSummaryKpis ||
      selection.includeDonutChart ||
      selection.includeCodeBreakdown ||
      selection.includeBarChart ||
      selection.includeTrackingTable
  );
}

export function parseTrackingMoneyRial(raw?: string): number {
  const clean = sanitizeNumericInputString(String(raw ?? ''), { allowDecimal: true });
  if (!clean) return 0;
  const parsed = Number(clean);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function formatScaledTrackingRial(
  amountRial: number,
  scale: TrackingUnitScale
): { numberText: string; unitText: string; fullText: string } {
  if (!Number.isFinite(amountRial) || amountRial <= 0) {
    const unitText =
      scale === 'rial'
        ? 'ریال'
        : scale === 'million_rial'
          ? 'میلیون ریال'
          : scale === 'billion_rial'
            ? 'میلیارد ریال'
            : 'تومان';
    return { numberText: '۰', unitText, fullText: `۰ ${unitText}` };
  }

  if (scale === 'rial') {
    const numberText = formatGroupedNumericString(String(Math.round(amountRial)));
    return { numberText, unitText: 'ریال', fullText: `${numberText} ریال` };
  }

  if (scale === 'million_rial') {
    const millionRial = amountRial / 1_000_000;
    const clean = formatCleanNumericString(millionRial, millionRial >= 100 ? 1 : 2);
    const numberText = clean ? formatGroupedNumericString(clean) : '۰';
    return { numberText, unitText: 'میلیون ریال', fullText: `${numberText} میلیون ریال` };
  }

  if (scale === 'billion_rial') {
    const billionRial = amountRial / 1_000_000_000;
    const clean = formatCleanNumericString(billionRial, billionRial >= 100 ? 1 : 2);
    const numberText = clean ? formatGroupedNumericString(clean) : '۰';
    return { numberText, unitText: 'میلیارد ریال', fullText: `${numberText} میلیارد ریال` };
  }

  const toman = amountRial / 10;
  if (toman >= 1_000_000_000) {
    const b = toman / 1_000_000_000;
    const clean = formatCleanNumericString(b, b >= 100 ? 1 : 2);
    const numberText = clean ? formatGroupedNumericString(clean) : '۰';
    return { numberText, unitText: 'میلیارد تومان', fullText: `${numberText} میلیارد تومان` };
  }
  if (toman >= 1_000_000) {
    const m = toman / 1_000_000;
    const clean = formatCleanNumericString(m, m >= 100 ? 1 : 2);
    const numberText = clean ? formatGroupedNumericString(clean) : '۰';
    return { numberText, unitText: 'میلیون تومان', fullText: `${numberText} میلیون تومان` };
  }
  const numberText = formatGroupedNumericString(String(Math.round(toman)));
  return { numberText, unitText: 'تومان', fullText: `${numberText} تومان` };
}

export interface TrackingRowVisualMetric {
  id: string;
  index: number;
  code: string;
  title: string;
  department: string;
  status: string;
  physicalProgress: string;
  notifiedRial: number;
  allocatedRial: number;
  fundedRial: number;
  statementRial: number;
  finalCostRial: number;
  selectedRial: number;
  sharePercent: number;
  color: string;
}

export interface TrackingSheetSummary {
  totalRows: number;
  codedRowsCount: number;
  totalNotifiedRial: number;
  totalAllocatedRial: number;
  totalFundedRial: number;
  totalStatementRial: number;
  totalFinalCostRial: number;
  selectedMetricTotalRial: number;
  statusCounts: Record<string, number>;
  entries: TrackingRowVisualMetric[];
  pricedEntriesSorted: TrackingRowVisualMetric[];
  largestEntry: TrackingRowVisualMetric | null;
}

export function summarizeOrgBudgetTrackingSheet(
  sheet: OrgBudgetTrackingSheet,
  metricKey: TrackingMetricKey = 'notifiedCredit'
): TrackingSheetSummary {
  let totalNotifiedRial = 0;
  let totalAllocatedRial = 0;
  let totalFundedRial = 0;
  let totalStatementRial = 0;
  let totalFinalCostRial = 0;
  let codedRowsCount = 0;
  const statusCounts: Record<string, number> = {};

  const rawEntries = sheet.rows.map((row, idx) => {
    const notifiedRial = parseTrackingMoneyRial(row.notifiedCredit);
    const allocatedRial = parseTrackingMoneyRial(row.allocatedCredit);
    const fundedRial = parseTrackingMoneyRial(row.currentYearFundedAmount);
    const statementRial = parseTrackingMoneyRial(row.statementAmount);
    const finalCostRial = parseTrackingMoneyRial(row.finalCost);

    totalNotifiedRial += notifiedRial;
    totalAllocatedRial += allocatedRial;
    totalFundedRial += fundedRial;
    totalStatementRial += statementRial;
    totalFinalCostRial += finalCostRial;

    if (row.projectCode.trim()) codedRowsCount += 1;
    const statusLabel = row.status.trim() || 'ثبت‌نشده';
    statusCounts[statusLabel] = (statusCounts[statusLabel] ?? 0) + 1;

    const selectedRial =
      metricKey === 'notifiedCredit'
        ? notifiedRial
        : metricKey === 'allocatedCredit'
          ? allocatedRial
          : metricKey === 'currentYearFundedAmount'
            ? fundedRial
            : metricKey === 'statementAmount'
              ? statementRial
              : finalCostRial;

    return {
      id: row.id,
      index: idx + 1,
      code: row.projectCode.trim(),
      title: row.delayedOrUnstartedTitle.trim() || `پروژه ردیف ${toPersianDigits(idx + 1)}`,
      department: row.department.trim() || 'معاونت ثبت‌نشده',
      status: statusLabel,
      physicalProgress: formatTrackingPercent(row.physicalProgress) || '—',
      notifiedRial,
      allocatedRial,
      fundedRial,
      statementRial,
      finalCostRial,
      selectedRial,
      sharePercent: 0,
      color: TRACKING_CHART_COLORS[idx % TRACKING_CHART_COLORS.length],
    };
  });

  const selectedMetricTotalRial = rawEntries.reduce((sum, e) => sum + e.selectedRial, 0);
  const entries: TrackingRowVisualMetric[] = rawEntries.map((entry) => ({
    ...entry,
    sharePercent:
      selectedMetricTotalRial > 0
        ? Number(((entry.selectedRial / selectedMetricTotalRial) * 100).toFixed(1))
        : 0,
  }));

  const pricedEntriesSorted = entries
    .filter((e) => e.selectedRial > 0)
    .sort((a, b) => b.selectedRial - a.selectedRial);

  return {
    totalRows: sheet.rows.length,
    codedRowsCount,
    totalNotifiedRial,
    totalAllocatedRial,
    totalFundedRial,
    totalStatementRial,
    totalFinalCostRial,
    selectedMetricTotalRial,
    statusCounts,
    entries,
    pricedEntriesSorted,
    largestEntry: pricedEntriesSorted[0] ?? null,
  };
}

function buildDonutSvgMarkup(
  pricedEntries: TrackingRowVisualMetric[],
  totalRial: number,
  metricLabel: string,
  unitScale: TrackingUnitScale
): string {
  const cx = 110;
  const cy = 110;
  const outerR = 92;
  const innerR = 58;
  const formattedTotal = formatScaledTrackingRial(totalRial, unitScale);

  let paths = '';
  if (pricedEntries.length === 0 || totalRial <= 0) {
    paths = `<circle cx="${cx}" cy="${cy}" r="${(outerR + innerR) / 2}" fill="none" stroke="#E5E0D5" stroke-width="${outerR - innerR}" />`;
  } else if (pricedEntries.length === 1) {
    paths = `<circle cx="${cx}" cy="${cy}" r="${(outerR + innerR) / 2}" fill="none" stroke="${pricedEntries[0].color}" stroke-width="${outerR - innerR}" />`;
  } else {
    let angle = -Math.PI / 2;
    for (const item of pricedEntries) {
      const sweep = (item.selectedRial / totalRial) * Math.PI * 2;
      const start = angle;
      const end = angle + sweep;
      angle = end;
      if (sweep <= 0.002) continue;
      const largeArc = sweep > Math.PI ? 1 : 0;
      const x1 = cx + outerR * Math.cos(start);
      const y1 = cy + outerR * Math.sin(start);
      const x2 = cx + outerR * Math.cos(end);
      const y2 = cy + outerR * Math.sin(end);
      const x3 = cx + innerR * Math.cos(end);
      const y3 = cy + innerR * Math.sin(end);
      const x4 = cx + innerR * Math.cos(start);
      const y4 = cy + innerR * Math.sin(start);
      const d = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;
      paths += `<path d="${d}" fill="${item.color}" stroke="#FFFFFF" stroke-width="1.5" />`;
    }
  }

  return `
    <svg viewBox="0 0 220 220" width="205" height="205" style="display:block;margin:0 auto;">
      ${paths}
      <text x="${cx}" y="${cy - 14}" text-anchor="middle" fill="#5B6573" font-size="9.5" font-weight="600">${sanitizeCsvOrXml(metricLabel)}</text>
      <text x="${cx}" y="${cy + 7}" text-anchor="middle" fill="#1D3250" font-size="14" font-weight="800">${sanitizeCsvOrXml(formattedTotal.numberText)}</text>
      <text x="${cx}" y="${cy + 24}" text-anchor="middle" fill="#2E524E" font-size="9.5" font-weight="700">${sanitizeCsvOrXml(formattedTotal.unitText)}</text>
    </svg>
  `;
}

function formatTrackingCellForTable(row: OrgBudgetTrackingRow, colKey: keyof OrgBudgetTrackingRow, kind: string): string {
  if (colKey === 'relatedEntityType') return formatTrackingRelationType(row.relatedEntityType);
  if (kind === 'money') return formatTrackingMoney(String(row[colKey] ?? ''));
  if (kind === 'progress' || kind === 'manual_ratio') return formatTrackingPercent(String(row[colKey] ?? ''));
  if (kind === 'number') return toPersianDigits(String(row[colKey] ?? ''));
  return String(row[colKey] ?? '');
}

export function buildSelectiveTrackingPrintHtml(
  sheet: OrgBudgetTrackingSheet,
  selection: TrackingExportSelection
): string {
  const summary = summarizeOrgBudgetTrackingSheet(sheet, selection.metricKey);
  const metricLabel = TRACKING_METRIC_LABELS[selection.metricKey];
  const title =
    sheet.sheetTitle || `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${sheet.fiscalYear || 'سال جاری'})`;
  const isLandscape = selection.includeTrackingTable;

  const kpiBlock = selection.includeSummaryKpis
    ? `
      <div class="section">
        <div class="section-title">خلاصه آماری اعتبارات و کد پروژه‌های سال جاری</div>
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">اعتبار ابلاغی کل</div>
            <div class="kpi-value">${sanitizeCsvOrXml(formatScaledTrackingRial(summary.totalNotifiedRial, selection.unitScale).fullText)}</div>
            <div class="kpi-sub">${sanitizeCsvOrXml(formatCurrencyWordsHelper(summary.totalNotifiedRial, 'ریال') || '—')}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">اعتبار تخصیص‌یافته کل</div>
            <div class="kpi-value">${sanitizeCsvOrXml(formatScaledTrackingRial(summary.totalAllocatedRial, selection.unitScale).fullText)}</div>
            <div class="kpi-sub">${sanitizeCsvOrXml(formatCurrencyWordsHelper(summary.totalAllocatedRial, 'ریال') || '—')}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">تأمین اعتبار سال جاری</div>
            <div class="kpi-value">${sanitizeCsvOrXml(formatScaledTrackingRial(summary.totalFundedRial, selection.unitScale).fullText)}</div>
            <div class="kpi-sub">${sanitizeCsvOrXml(formatCurrencyWordsHelper(summary.totalFundedRial, 'ریال') || '—')}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">هزینه قطعی کل · تعداد کدها</div>
            <div class="kpi-value">${sanitizeCsvOrXml(formatScaledTrackingRial(summary.totalFinalCostRial, selection.unitScale).fullText)}</div>
            <div class="kpi-sub">${sanitizeCsvOrXml(toPersianDigits(summary.totalRows))} ردیف (${sanitizeCsvOrXml(toPersianDigits(summary.codedRowsCount))} کد ثبت‌شده)</div>
          </div>
        </div>
      </div>
    `
    : '';

  const donutAndBreakdownBlock =
    selection.includeDonutChart || selection.includeCodeBreakdown
      ? `
      <div class="section">
        <div class="section-title">تحلیل و وضعیت به تفکیک هر کد پروژه — شاخص: ${sanitizeCsvOrXml(metricLabel)}</div>
        <div class="${selection.includeDonutChart && selection.includeCodeBreakdown ? 'two-col' : 'one-col'}">
          ${
            selection.includeDonutChart
              ? `<div class="panel center-panel">
                  <div class="panel-title">نمودار دوناتی سهم هر کد پروژه (${sanitizeCsvOrXml(metricLabel)})</div>
                  ${buildDonutSvgMarkup(summary.pricedEntriesSorted, summary.selectedMetricTotalRial, metricLabel, selection.unitScale)}
                </div>`
              : ''
          }
          ${
            selection.includeCodeBreakdown
              ? `<div class="panel">
                  <div class="panel-title">فهرست وضعیت به تفکیک هر کد پروژه</div>
                  ${
                    summary.entries.length === 0
                      ? '<div class="empty">ردیفی ثبت نشده است.</div>'
                      : `<table class="mini-table">
                          <thead>
                            <tr>
                              <th>کد / پروژه</th>
                              <th>وضعیت</th>
                              <th>پیشرفت</th>
                              <th>${sanitizeCsvOrXml(metricLabel)}</th>
                              <th>سهم</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${summary.entries
                              .map(
                                (entry) => `
                              <tr>
                                <td>
                                  <span class="dot" style="background:${entry.color};"></span>
                                  <strong>${sanitizeCsvOrXml(entry.code || `ردیف ${toPersianDigits(entry.index)}`)}</strong>
                                  <div class="muted">${sanitizeCsvOrXml(entry.title)}</div>
                                </td>
                                <td>${sanitizeCsvOrXml(entry.status)}</td>
                                <td>${sanitizeCsvOrXml(entry.physicalProgress)}</td>
                                <td class="num">${sanitizeCsvOrXml(formatScaledTrackingRial(entry.selectedRial, selection.unitScale).fullText)}</td>
                                <td class="num">${sanitizeCsvOrXml(formatPercent(entry.sharePercent.toFixed(1)))}</td>
                              </tr>
                            `
                              )
                              .join('')}
                          </tbody>
                        </table>`
                  }
                </div>`
              : ''
          }
        </div>
      </div>
    `
      : '';

  const barChartBlock = selection.includeBarChart
    ? `
      <div class="section">
        <div class="section-title">نمودار میله‌ای مقایسه کدهای پروژه — ${sanitizeCsvOrXml(metricLabel)}</div>
        <div class="panel">
          ${
            summary.pricedEntriesSorted.length === 0
              ? '<div class="empty">مبلغی برای ترسیم نمودار میله‌ای در این شاخص ثبت نشده است.</div>'
              : (() => {
                  const maxVal = summary.pricedEntriesSorted[0]?.selectedRial || 1;
                  return summary.pricedEntriesSorted
                    .map((entry) => {
                      const pct = Math.max(2, Math.round((entry.selectedRial / maxVal) * 100));
                      return `
                        <div class="bar-row">
                          <div class="bar-head">
                            <span><strong>${sanitizeCsvOrXml(entry.code || `ردیف ${toPersianDigits(entry.index)}`)}</strong> — ${sanitizeCsvOrXml(entry.title)}</span>
                            <span class="num">${sanitizeCsvOrXml(formatScaledTrackingRial(entry.selectedRial, selection.unitScale).fullText)} (${sanitizeCsvOrXml(formatPercent(entry.sharePercent.toFixed(1)))})</span>
                          </div>
                          <div class="bar-track">
                            <div class="bar-fill" style="width:${pct}%;background:${entry.color};"></div>
                          </div>
                        </div>
                      `;
                    })
                    .join('');
                })()
          }
        </div>
      </div>
    `
    : '';

  const tableBlock = selection.includeTrackingTable
    ? `
      <div class="section page-break-before">
        <div class="section-title">جدول کامل پیگیری وضعیت بودجه و اجرای پروژه‌ها</div>
        <table class="full-table">
          <thead>
            <tr>
              <th>ردیف</th>
              ${ORG_BUDGET_TRACKING_COLUMNS.map((c) => `<th>${sanitizeCsvOrXml(c.label)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${
              sheet.rows.length === 0
                ? `<tr><td colspan="${ORG_BUDGET_TRACKING_COLUMNS.length + 1}" class="empty">ردیفی ثبت نشده است.</td></tr>`
                : sheet.rows
                    .map(
                      (row, i) => `
                  <tr>
                    <td>${sanitizeCsvOrXml(toPersianDigits(i + 1))}</td>
                    ${ORG_BUDGET_TRACKING_COLUMNS.map(
                      (c) =>
                        `<td>${sanitizeCsvOrXml(formatTrackingCellForTable(row, c.key, c.kind))}</td>`
                    ).join('')}
                  </tr>
                `
                    )
                    .join('')
            }
          </tbody>
        </table>
        ${
          sheet.notes.trim()
            ? `<div class="notes-box"><strong>ملاحظات فرم:</strong> ${sanitizeCsvOrXml(sheet.notes)}</div>`
            : ''
        }
      </div>
    `
    : '';

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${sanitizeCsvOrXml(title)}</title>
  <style>
    @page { size: A4 ${isLandscape ? 'landscape' : 'portrait'}; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Tahoma, Vazirmatn, Arial, sans-serif; color: #1D3250; background: #FFFFFF; font-size: 11px; line-height: 1.65; }
    .doc-header { border-bottom: 2px solid #2E524E; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
    .doc-title { font-size: 15px; font-weight: 800; color: #1D3250; margin: 0; }
    .doc-sub { font-size: 10.5px; color: #5B6573; margin-top: 3px; }
    .doc-meta { text-align: left; font-size: 10px; color: #5B6573; }
    .section { margin-bottom: 14px; }
    .section-title { font-size: 12px; font-weight: 800; color: #2E524E; border-right: 3px solid #2E524E; padding-right: 7px; margin-bottom: 8px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    .kpi-card { border: 1px solid #DFD9CA; background: #FAF8F3; border-radius: 8px; padding: 8px 10px; }
    .kpi-label { font-size: 9.5px; color: #5B6573; }
    .kpi-value { font-size: 12.5px; font-weight: 800; color: #1D3250; margin-top: 3px; }
    .kpi-sub { font-size: 9px; color: #3D6B59; margin-top: 2px; }
    .two-col { display: grid; grid-template-columns: 240px 1fr; gap: 10px; align-items: start; }
    .one-col { display: block; }
    .panel { border: 1px solid #E2DDD0; border-radius: 8px; padding: 10px; background: #FFFFFF; }
    .center-panel { text-align: center; background: #FAF8F3; }
    .panel-title { font-size: 10.5px; font-weight: 700; color: #243B5A; margin-bottom: 8px; }
    .mini-table { width: 100%; border-collapse: collapse; font-size: 10px; }
    .mini-table th { background: #F3EFE6; color: #243B5A; border: 1px solid #E2DDD0; padding: 5px 6px; text-align: right; }
    .mini-table td { border: 1px solid #ECE7DA; padding: 5px 6px; vertical-align: top; }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-left: 5px; vertical-align: middle; }
    .muted { font-size: 9px; color: #66717E; margin-top: 2px; }
    .num { white-space: nowrap; font-weight: 700; }
    .bar-row { margin-bottom: 8px; }
    .bar-head { display: flex; justify-content: space-between; gap: 8px; font-size: 10px; margin-bottom: 3px; }
    .bar-track { height: 10px; background: #EFECE4; border-radius: 5px; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 5px; }
    .full-table { width: 100%; border-collapse: collapse; font-size: 8.5px; table-layout: fixed; }
    .full-table th { background: #2E524E; color: #FFFFFF; border: 1px solid #223E3B; padding: 4px 3px; text-align: center; word-wrap: break-word; }
    .full-table td { border: 1px solid #D9D3C4; padding: 4px 3px; text-align: center; word-wrap: break-word; }
    .full-table tbody tr:nth-child(even) { background: #FAF8F3; }
    .notes-box { margin-top: 8px; border: 1px solid #E2DDD0; background: #FAF8F3; border-radius: 6px; padding: 7px 10px; font-size: 10px; }
    .empty { text-align: center; color: #788290; padding: 14px; }
    .page-break-before { page-break-before: auto; }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <h1 class="doc-title">${sanitizeCsvOrXml(title)}</h1>
      <div class="doc-sub">دفتر فنی اداره گلزار شهدا · گزارش تفکیکی کد پروژه‌های سال جاری (سال ${sanitizeCsvOrXml(toPersianDigits(sheet.fiscalYear || '—'))})</div>
    </div>
    <div class="doc-meta">
      <div>تاریخ تهیه: ${sanitizeCsvOrXml(formatJalaliDate(todayIsoDate()))}</div>
      <div>وضعیت فرم: ${sanitizeCsvOrXml(sheet.status)}</div>
    </div>
  </div>
  ${kpiBlock}
  ${donutAndBreakdownBlock}
  ${barChartBlock}
  ${tableBlock}
</body>
</html>`;
}

export function buildSingleTrackingRowPrintHtml(
  sheet: OrgBudgetTrackingSheet,
  row: OrgBudgetTrackingRow,
  rowIndex: number
): string {
  const title = row.delayedOrUnstartedTitle.trim() || `کد پروژه ردیف ${toPersianDigits(rowIndex + 1)}`;
  const code = row.projectCode.trim() || 'ثبت‌نشده';
  const notified = parseTrackingMoneyRial(row.notifiedCredit);
  const allocated = parseTrackingMoneyRial(row.allocatedCredit);
  const funded = parseTrackingMoneyRial(row.currentYearFundedAmount);
  const stmt = parseTrackingMoneyRial(row.statementAmount);
  const finalCost = parseTrackingMoneyRial(row.finalCost);

  const moneyLine = (rial: number, raw: string) => {
    const formatted = formatTrackingMoney(raw);
    if (!formatted) return 'ثبت‌نشده';
    const words = rial > 0 ? formatCurrencyWordsHelper(rial, 'ریال') : '';
    return `${formatted} ریال${words ? ` (${words})` : ''}`;
  };

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>شناسنامه کد پروژه ${sanitizeCsvOrXml(code)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Tahoma, Vazirmatn, Arial, sans-serif; color: #1D3250; background: #FFFFFF; font-size: 11.5px; line-height: 1.7; }
    .header { border-bottom: 2px solid #2E524E; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
    .title { font-size: 15px; font-weight: 800; color: #1D3250; margin: 0; }
    .sub { font-size: 10.5px; color: #5B6573; margin-top: 3px; }
    .meta { text-align: left; font-size: 10px; color: #5B6573; }
    .group { border: 1px solid #DFD9CA; border-radius: 9px; margin-bottom: 12px; overflow: hidden; }
    .group-head { background: #F3EFE6; color: #2E524E; font-weight: 800; font-size: 11.5px; padding: 7px 12px; border-bottom: 1px solid #E2DDD0; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .cell { padding: 8px 12px; border-bottom: 1px solid #EFECE4; border-left: 1px solid #EFECE4; }
    .cell.full { grid-column: 1 / -1; }
    .label { font-size: 9.5px; color: #66717E; margin-bottom: 2px; }
    .val { font-size: 11.5px; font-weight: 700; color: #1D3250; }
    .footer { margin-top: 16px; border-top: 1px dashed #CEC8BA; padding-top: 8px; font-size: 10px; color: #66717E; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">شناسنامه کامل کد پروژه — ${sanitizeCsvOrXml(code)}</h1>
      <div class="sub">${sanitizeCsvOrXml(sheet.sheetTitle || 'فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها')} · سال ${sanitizeCsvOrXml(toPersianDigits(sheet.fiscalYear || '—'))}</div>
    </div>
    <div class="meta">
      <div>ردیف شماره ${sanitizeCsvOrXml(toPersianDigits(rowIndex + 1))}</div>
      <div>تاریخ چاپ: ${sanitizeCsvOrXml(formatJalaliDate(todayIsoDate()))}</div>
    </div>
  </div>

  <div class="group">
    <div class="group-head">۱. مشخصات و دامنه پروژه</div>
    <div class="grid">
      <div class="cell"><div class="label">کد پروژه</div><div class="val">${sanitizeCsvOrXml(code)}</div></div>
      <div class="cell"><div class="label">معاونت</div><div class="val">${sanitizeCsvOrXml(row.department || 'ثبت‌نشده')}</div></div>
      <div class="cell full"><div class="label">عنوان پروژه دارای تأخیر / شروع‌نشده از منابع عمومی</div><div class="val">${sanitizeCsvOrXml(title)}</div></div>
      <div class="cell"><div class="label">تعداد زیرپروژه</div><div class="val">${sanitizeCsvOrXml(toPersianDigits(row.subprojectCount || '') || 'ثبت‌نشده')}</div></div>
      <div class="cell"><div class="label">وضعیت اجرایی</div><div class="val">${sanitizeCsvOrXml(row.status || 'ثبت‌نشده')}</div></div>
      <div class="cell"><div class="label">نوع ارتباط سازمانی</div><div class="val">${sanitizeCsvOrXml(formatTrackingRelationType(row.relatedEntityType) || 'بدون ارتباط')}</div></div>
      <div class="cell"><div class="label">نام یا شناسه مرتبط</div><div class="val">${sanitizeCsvOrXml(row.relatedEntityName || '—')}</div></div>
    </div>
  </div>

  <div class="group">
    <div class="group-head">۲. اعتبارات و تأمین اعتبار</div>
    <div class="grid">
      <div class="cell full"><div class="label">اعتبار ابلاغی</div><div class="val">${sanitizeCsvOrXml(moneyLine(notified, row.notifiedCredit))}</div></div>
      <div class="cell full"><div class="label">اعتبار تخصیص‌یافته</div><div class="val">${sanitizeCsvOrXml(moneyLine(allocated, row.allocatedCredit))}</div></div>
      <div class="cell full"><div class="label">مبلغ تأمین اعتبار سال جاری</div><div class="val">${sanitizeCsvOrXml(moneyLine(funded, row.currentYearFundedAmount))}</div></div>
    </div>
  </div>

  <div class="group">
    <div class="group-head">۳. پیشرفت، صورت‌وضعیت و هزینه قطعی</div>
    <div class="grid">
      <div class="cell"><div class="label">پیشرفت فیزیکی</div><div class="val">${sanitizeCsvOrXml(formatTrackingPercent(row.physicalProgress) || 'ثبت‌نشده')}</div></div>
      <div class="cell"><div class="label">مبلغ صورت‌وضعیت</div><div class="val">${sanitizeCsvOrXml(moneyLine(stmt, row.statementAmount))}</div></div>
      <div class="cell full"><div class="label">هزینه قطعی</div><div class="val">${sanitizeCsvOrXml(moneyLine(finalCost, row.finalCost))}</div></div>
    </div>
  </div>

  <div class="group">
    <div class="group-head">۴. نسبت‌های ثبت‌شده (ورود دستی)</div>
    <div class="grid">
      <div class="cell"><div class="label">نسبت تأمین اعتبار</div><div class="val">${sanitizeCsvOrXml(formatTrackingPercent(row.fundingRatio) || 'ثبت‌نشده')}</div></div>
      <div class="cell"><div class="label">نسبت ثبت صورت‌وضعیت</div><div class="val">${sanitizeCsvOrXml(formatTrackingPercent(row.statementRegistrationRatio) || 'ثبت‌نشده')}</div></div>
      <div class="cell full"><div class="label">نسبت ثبت هزینه</div><div class="val">${sanitizeCsvOrXml(formatTrackingPercent(row.costRegistrationRatio) || 'ثبت‌نشده')}</div></div>
    </div>
  </div>

  <div class="footer">
    <span>دفتر فنی اداره گلزار شهدا</span>
    <span>گزارش اختصاصی یک کد پروژه (کد ${sanitizeCsvOrXml(code)})</span>
  </div>
</body>
</html>`;
}

function renderTrackingVisualCanvasPages(
  sheet: OrgBudgetTrackingSheet,
  selection: TrackingExportSelection
): PdfRasterPageInput[] {
  const summary = summarizeOrgBudgetTrackingSheet(sheet, selection.metricKey);
  const metricLabel = TRACKING_METRIC_LABELS[selection.metricKey];
  const pages: PdfRasterPageInput[] = [];

  const pageW = 1240;
  const pageH = 1754;
  const marginX = 64;
  const contentW = pageW - marginX * 2;
  const maxY = pageH - 70;

  let currentCanvas!: HTMLCanvasElement;
  let ctx!: CanvasRenderingContext2D;
  let hasPage = false;
  let y = 0;

  const startNewPage = (continued = false) => {
    if (hasPage) {
      pages.push(canvasToRasterPage(currentCanvas, PDF_A4_PORTRAIT_PT));
    }
    const created = createHiResCanvas(pageW, pageH);
    currentCanvas = created.canvas;
    ctx = created.ctx;
    hasPage = true;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pageW, pageH);

    // Header band
    ctx.fillStyle = '#2E524E';
    ctx.fillRect(0, 0, pageW, 108);
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 28px ${PDF_FONT_FAMILY}`;
    const mainTitle =
      sheet.sheetTitle || `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${sheet.fiscalYear || 'سال جاری'})`;
    ctx.fillText(continued ? `${mainTitle} (ادامه)` : mainTitle, pageW - marginX, 50);

    ctx.fillStyle = '#DCE8E5';
    ctx.font = `500 17px ${PDF_FONT_FAMILY}`;
    ctx.fillText(
      `گزارش تفکیکی کد پروژه‌های سال جاری · شاخص: ${metricLabel} · تاریخ: ${formatJalaliDate(todayIsoDate())}`,
      pageW - marginX,
      84
    );

    y = 140;
  };

  const ensureSpace = (needed: number) => {
    if (!hasPage || y + needed > maxY) {
      startNewPage(hasPage);
    }
  };

  const drawSectionHeading = (label: string) => {
    ensureSpace(56);
    ctx.fillStyle = '#2E524E';
    ctx.fillRect(pageW - marginX - 6, y, 6, 30);
    ctx.textAlign = 'right';
    ctx.font = `700 22px ${PDF_FONT_FAMILY}`;
    ctx.fillText(label, pageW - marginX - 18, y + 23);
    y += 46;
  };

  startNewPage(false);

  if (selection.includeSummaryKpis) {
    drawSectionHeading('خلاصه آماری اعتبارات و کد پروژه‌های سال جاری');
    const cardW = (contentW - 36) / 4;
    const cardH = 112;
    const cards = [
      {
        label: 'اعتبار ابلاغی کل',
        val: formatScaledTrackingRial(summary.totalNotifiedRial, selection.unitScale).fullText,
        sub: formatCurrencyWordsHelper(summary.totalNotifiedRial, 'ریال') || '—',
      },
      {
        label: 'اعتبار تخصیص‌یافته',
        val: formatScaledTrackingRial(summary.totalAllocatedRial, selection.unitScale).fullText,
        sub: formatCurrencyWordsHelper(summary.totalAllocatedRial, 'ریال') || '—',
      },
      {
        label: 'تأمین سال جاری',
        val: formatScaledTrackingRial(summary.totalFundedRial, selection.unitScale).fullText,
        sub: formatCurrencyWordsHelper(summary.totalFundedRial, 'ریال') || '—',
      },
      {
        label: 'هزینه قطعی · تعداد کدها',
        val: formatScaledTrackingRial(summary.totalFinalCostRial, selection.unitScale).fullText,
        sub: `${toPersianDigits(summary.totalRows)} ردیف (${toPersianDigits(summary.codedRowsCount)} کد)`,
      },
    ];
    cards.forEach((c, idx) => {
      const x = pageW - marginX - (idx + 1) * cardW - idx * 12;
      ctx.fillStyle = '#FAF8F3';
      ctx.strokeStyle = '#DFD9CA';
      ctx.lineWidth = 1.5;
      ctx.fillRect(x, y, cardW, cardH);
      ctx.strokeRect(x, y, cardW, cardH);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#5B6573';
      ctx.font = `600 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(c.label, x + cardW - 14, y + 28);

      ctx.fillStyle = '#1D3250';
      ctx.font = `700 20px ${PDF_FONT_FAMILY}`;
      ctx.fillText(c.val, x + cardW - 14, y + 64);

      ctx.fillStyle = '#3D6B59';
      ctx.font = `500 13px ${PDF_FONT_FAMILY}`;
      const subLines = wrapTextLines(ctx, c.sub, cardW - 24);
      ctx.fillText(subLines[0] || '', x + cardW - 14, y + 94);
    });
    y += cardH + 34;
  }

  if (selection.includeDonutChart) {
    drawSectionHeading(`نمودار دوناتی سهم کدهای پروژه (${metricLabel})`);
    ensureSpace(320);
    const boxH = 290;
    ctx.fillStyle = '#FAF8F3';
    ctx.strokeStyle = '#E2DDD0';
    ctx.lineWidth = 1.5;
    ctx.fillRect(marginX, y, contentW, boxH);
    ctx.strokeRect(marginX, y, contentW, boxH);

    const cx = pageW - marginX - 175;
    const cy = y + boxH / 2;
    const outerR = 112;
    const innerR = 68;
    if (summary.pricedEntriesSorted.length === 0 || summary.selectedMetricTotalRial <= 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, (outerR + innerR) / 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#E2DDD0';
      ctx.lineWidth = outerR - innerR;
      ctx.stroke();
    } else {
      let start = -Math.PI / 2;
      for (const item of summary.pricedEntriesSorted) {
        const sweep = (item.selectedRial / summary.selectedMetricTotalRial) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, start, start + sweep);
        ctx.arc(cx, cy, innerR, start + sweep, start, true);
        ctx.closePath();
        ctx.fillStyle = item.color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
        start += sweep;
      }
    }

    const totalScaled = formatScaledTrackingRial(summary.selectedMetricTotalRial, selection.unitScale);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#5B6573';
    ctx.font = `600 14px ${PDF_FONT_FAMILY}`;
    ctx.fillText(metricLabel, cx, cy - 16);
    ctx.fillStyle = '#1D3250';
    ctx.font = `700 22px ${PDF_FONT_FAMILY}`;
    ctx.fillText(totalScaled.numberText, cx, cy + 12);
    ctx.fillStyle = '#2E524E';
    ctx.font = `600 14px ${PDF_FONT_FAMILY}`;
    ctx.fillText(totalScaled.unitText, cx, cy + 36);

    // Legend on the left side of the donut box
    const legendRightX = cx - outerR - 44;
    let ly = y + 38;
    const topLegend = summary.pricedEntriesSorted.slice(0, 7);
    for (const item of topLegend) {
      ctx.fillStyle = item.color;
      ctx.fillRect(legendRightX - 14, ly - 12, 14, 14);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#1D3250';
      ctx.font = `600 16px ${PDF_FONT_FAMILY}`;
      const lbl = `${item.code || `ردیف ${toPersianDigits(item.index)}`} — ${item.title}`;
      const trimmed = lbl.length > 44 ? `${lbl.slice(0, 44)}…` : lbl;
      ctx.fillText(trimmed, legendRightX - 24, ly);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#2E524E';
      ctx.font = `700 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(
        `${formatScaledTrackingRial(item.selectedRial, selection.unitScale).fullText} (${formatPercent(item.sharePercent.toFixed(1))})`,
        marginX + 24,
        ly
      );
      ly += 34;
    }

    y += boxH + 34;
  }

  if (selection.includeCodeBreakdown) {
    drawSectionHeading(`وضعیت به تفکیک هر کد پروژه (${metricLabel})`);
    const rowH = 44;
    for (const entry of summary.entries) {
      ensureSpace(rowH + 8);
      ctx.fillStyle = entry.index % 2 === 0 ? '#FAF8F3' : '#FFFFFF';
      ctx.strokeStyle = '#E5E0D5';
      ctx.lineWidth = 1;
      ctx.fillRect(marginX, y, contentW, rowH);
      ctx.strokeRect(marginX, y, contentW, rowH);

      ctx.fillStyle = entry.color;
      ctx.fillRect(pageW - marginX - 18, y + 14, 10, 16);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#1D3250';
      ctx.font = `700 15px ${PDF_FONT_FAMILY}`;
      const titleText = `${entry.code || `ردیف ${toPersianDigits(entry.index)}`} — ${entry.title}`;
      ctx.fillText(titleText.length > 52 ? `${titleText.slice(0, 52)}…` : titleText, pageW - marginX - 30, y + 28);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#2E524E';
      ctx.font = `700 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(
        `${formatScaledTrackingRial(entry.selectedRial, selection.unitScale).fullText}  ·  ${formatPercent(entry.sharePercent.toFixed(1))}  ·  ${entry.status}`,
        marginX + 14,
        y + 28
      );
      y += rowH;
    }
    y += 28;
  }

  if (selection.includeBarChart && summary.pricedEntriesSorted.length > 0) {
    drawSectionHeading(`نمودار میله‌ای مقایسه کدهای پروژه (${metricLabel})`);
    const maxVal = summary.pricedEntriesSorted[0]?.selectedRial || 1;
    for (const entry of summary.pricedEntriesSorted) {
      ensureSpace(64);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#1D3250';
      ctx.font = `600 15px ${PDF_FONT_FAMILY}`;
      const lbl = `${entry.code || `ردیف ${toPersianDigits(entry.index)}`} — ${entry.title}`;
      ctx.fillText(lbl.length > 56 ? `${lbl.slice(0, 56)}…` : lbl, pageW - marginX, y + 18);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#2E524E';
      ctx.font = `700 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(
        `${formatScaledTrackingRial(entry.selectedRial, selection.unitScale).fullText} (${formatPercent(entry.sharePercent.toFixed(1))})`,
        marginX,
        y + 18
      );

      const trackY = y + 28;
      ctx.fillStyle = '#EFECE4';
      ctx.fillRect(marginX, trackY, contentW, 18);
      const fillW = Math.max(10, Math.round((entry.selectedRial / maxVal) * contentW));
      ctx.fillStyle = entry.color;
      ctx.fillRect(pageW - marginX - fillW, trackY, fillW, 18);
      y += 60;
    }
  }

  if (hasPage) {
    pages.push(canvasToRasterPage(currentCanvas, PDF_A4_PORTRAIT_PT));
  }
  return pages;
}

export async function exportSelectiveTrackingPdf(
  sheet: OrgBudgetTrackingSheet,
  selection: TrackingExportSelection
): Promise<SaveFileOutcome> {
  const pages: PdfRasterPageInput[] = [];
  const hasVisual = Boolean(
    selection.includeSummaryKpis ||
      selection.includeDonutChart ||
      selection.includeCodeBreakdown ||
      selection.includeBarChart
  );

  if (hasVisual) {
    pages.push(...renderTrackingVisualCanvasPages(sheet, selection));
  }

  if (selection.includeTrackingTable) {
    const tablePages = buildTablePdfRasterPages({
      title:
        sheet.sheetTitle ||
        `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${sheet.fiscalYear || 'سال جاری'})`,
      subtitle: `سال مالی ${toPersianDigits(sheet.fiscalYear || '—')} · وضعیت: ${sheet.status}`,
      orientation: 'landscape',
      headerColor: '#2E524E',
      columns: orgColumnsToPdfColumns(ORG_BUDGET_TRACKING_COLUMNS),
      rows: sheet.rows.map((r) =>
        ORG_BUDGET_TRACKING_COLUMNS.map((c) => formatTrackingCellForTable(r, c.key, c.kind))
      ),
      notes: sheet.notes,
    });
    pages.push(...tablePages);
  }

  const blob = buildPdfBlobFromRasterPages(pages);
  const safeName = sanitizeExportFileName(
    `گزارش-کد-پروژه-سال-جاری-${sheet.fiscalYear || todayJalaliFileStamp()}`,
    '.pdf'
  );
  return saveBinaryFile(blob, safeName, 'exports', 'application/pdf');
}

export async function printSelectiveTrackingReport(
  sheet: OrgBudgetTrackingSheet,
  selection: TrackingExportSelection
): Promise<SaveFileOutcome | void> {
  const html = buildSelectiveTrackingPrintHtml(sheet, selection);
  if (detectRuntimePlatform() === 'android') {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(`گزارش-کد-پروژه-سال-جاری-${sheet.fiscalYear || todayJalaliFileStamp()}`, '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }
  return triggerImmediateIframePrint(html);
}

export async function exportSingleTrackingRowPdf(
  sheet: OrgBudgetTrackingSheet,
  row: OrgBudgetTrackingRow,
  rowIndex: number
): Promise<SaveFileOutcome> {
  const pageW = 1240;
  const pageH = 1754;
  const marginX = 68;
  const contentW = pageW - marginX * 2;
  const { canvas, ctx } = createHiResCanvas(pageW, pageH);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, pageW, pageH);

  ctx.fillStyle = '#2E524E';
  ctx.fillRect(0, 0, pageW, 114);
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 28px ${PDF_FONT_FAMILY}`;
  const codeLabel = row.projectCode.trim() || `ردیف ${toPersianDigits(rowIndex + 1)}`;
  ctx.fillText(`شناسنامه کامل کد پروژه: ${codeLabel}`, pageW - marginX, 52);

  ctx.fillStyle = '#DCE8E5';
  ctx.font = `500 17px ${PDF_FONT_FAMILY}`;
  ctx.fillText(
    `${sheet.sheetTitle || 'کد پروژه‌های سال جاری'} · سال ${toPersianDigits(sheet.fiscalYear || '—')} · تاریخ: ${formatJalaliDate(todayIsoDate())}`,
    pageW - marginX,
    88
  );

  let y = 148;

  const drawGroup = (heading: string, pairs: Array<{ label: string; value: string }>) => {
    ctx.fillStyle = '#F3EFE6';
    ctx.strokeStyle = '#DFD9CA';
    ctx.lineWidth = 1.5;
    ctx.fillRect(marginX, y, contentW, 42);
    ctx.strokeRect(marginX, y, contentW, 42);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#2E524E';
    ctx.font = `700 19px ${PDF_FONT_FAMILY}`;
    ctx.fillText(heading, pageW - marginX - 16, y + 28);
    y += 42;

    for (const pair of pairs) {
      ctx.font = `600 16px ${PDF_FONT_FAMILY}`;
      const valLines = wrapTextLines(ctx, pair.value || 'ثبت‌نشده', contentW - 310);
      const rowH = Math.max(46, valLines.length * 26 + 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#E8E3D8';
      ctx.fillRect(marginX, y, contentW, rowH);
      ctx.strokeRect(marginX, y, contentW, rowH);

      ctx.fillStyle = '#5B6573';
      ctx.font = `600 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(pair.label, pageW - marginX - 16, y + 29);

      ctx.fillStyle = '#1D3250';
      ctx.font = `700 16px ${PDF_FONT_FAMILY}`;
      valLines.forEach((line, i) => {
        ctx.fillText(line, pageW - marginX - 290, y + 29 + i * 26);
      });
      y += rowH;
    }
    y += 24;
  };

  const formatMoneyWithWords = (raw: string) => {
    const formatted = formatTrackingMoney(raw);
    if (!formatted) return 'ثبت‌نشده';
    const rial = parseTrackingMoneyRial(raw);
    const words = rial > 0 ? formatCurrencyWordsHelper(rial, 'ریال') : '';
    return `${formatted} ریال${words ? ` (${words})` : ''}`;
  };

  drawGroup('۱. مشخصات و دامنه پروژه', [
    { label: 'کد پروژه', value: row.projectCode || 'ثبت‌نشده' },
    { label: 'عنوان پروژه', value: row.delayedOrUnstartedTitle || 'ثبت‌نشده' },
    { label: 'معاونت', value: row.department || 'ثبت‌نشده' },
    { label: 'تعداد زیرپروژه', value: toPersianDigits(row.subprojectCount || '') || 'ثبت‌نشده' },
    { label: 'وضعیت اجرایی', value: row.status || 'ثبت‌نشده' },
    {
      label: 'ارتباط سازمانی',
      value: row.relatedEntityName
        ? `${formatTrackingRelationType(row.relatedEntityType)}: ${row.relatedEntityName}`
        : 'ثبت‌نشده',
    },
  ]);

  drawGroup('۲. اعتبارات و تأمین اعتبار', [
    { label: 'اعتبار ابلاغی', value: formatMoneyWithWords(row.notifiedCredit) },
    { label: 'اعتبار تخصیص‌یافته', value: formatMoneyWithWords(row.allocatedCredit) },
    { label: 'مبلغ تأمین اعتبار سال جاری', value: formatMoneyWithWords(row.currentYearFundedAmount) },
  ]);

  drawGroup('۳. پیشرفت، صورت‌وضعیت و هزینه قطعی', [
    { label: 'پیشرفت فیزیکی', value: formatTrackingPercent(row.physicalProgress) || 'ثبت‌نشده' },
    { label: 'مبلغ صورت‌وضعیت', value: formatMoneyWithWords(row.statementAmount) },
    { label: 'هزینه قطعی', value: formatMoneyWithWords(row.finalCost) },
  ]);

  drawGroup('۴. نسبت‌های ثبت‌شده (ورود دستی)', [
    { label: 'نسبت تأمین اعتبار', value: formatTrackingPercent(row.fundingRatio) || 'ثبت‌نشده' },
    {
      label: 'نسبت ثبت صورت‌وضعیت',
      value: formatTrackingPercent(row.statementRegistrationRatio) || 'ثبت‌نشده',
    },
    {
      label: 'نسبت ثبت هزینه',
      value: formatTrackingPercent(row.costRegistrationRatio) || 'ثبت‌نشده',
    },
  ]);

  const page = canvasToRasterPage(canvas, PDF_A4_PORTRAIT_PT);
  const blob = buildPdfBlobFromRasterPages([page]);
  const safeName = sanitizeExportFileName(
    `کد-پروژه-${codeLabel}-${sheet.fiscalYear || todayJalaliFileStamp()}`,
    '.pdf'
  );
  return saveBinaryFile(blob, safeName, 'exports', 'application/pdf');
}

export async function printSingleTrackingRow(
  sheet: OrgBudgetTrackingSheet,
  row: OrgBudgetTrackingRow,
  rowIndex: number
): Promise<SaveFileOutcome | void> {
  const html = buildSingleTrackingRowPrintHtml(sheet, row, rowIndex);
  if (detectRuntimePlatform() === 'android') {
    const codeLabel = row.projectCode.trim() || `row-${rowIndex + 1}`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(`کد-پروژه-${codeLabel}`, '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }
  return triggerImmediateIframePrint(html);
}
