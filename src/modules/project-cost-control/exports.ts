import * as XLSX from 'xlsx';
import { LetterheadConfig } from '../../types';
import {
  exportToPdfFile,
  exportToWordDocx,
  ExportDonutChartData,
  ExportTablePayload,
  sanitizeExportFileName,
} from '../../utils/exportEngine';
import { formatJalaliDate, todayIsoDate, todayJalaliFileStamp, toPersianDigits } from '../../utils/format';
import { saveBinaryFile, SaveFileOutcome } from '../../utils/platformBridge';
import {
  formatNumberFaSigned,
  formatPercentFa,
  formatRialFaSigned,
} from './calculations';
import {
  ComputedCostItemMetrics,
  ComputedProjectCostSummary,
  CostControlExportFormat,
  CostControlExportScope,
  ProjectMetaForCostControl,
} from './types';

function makeUniqueSheetName(raw: string, used: Set<string>, fallbackIndex: number): string {
  const cleaned = String(raw || `موضوع-${fallbackIndex}`)
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned || `موضوع-${fallbackIndex}`).slice(0, 27);
  let candidate = base;
  let seq = 2;
  while (used.has(candidate)) {
    const suffix = ` (${seq++})`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate);
  return candidate;
}

function buildFinancialDonutData(
  title: string,
  consumed: number,
  remaining: number,
  consumedPct: number | null,
  remainingPct: number | null
): ExportDonutChartData | undefined {
  const totalBase = consumed + Math.max(0, remaining);
  if (totalBase <= 0 && consumed <= 0) return undefined;
  const safeConsumed = Math.max(0, consumed);
  const safeRemaining = Math.max(0, remaining);
  return {
    title,
    centerLabel: 'مصرف مالی',
    centerValue: formatPercentFa(consumedPct),
    segments: [
      {
        label: 'هزینه مصرف‌شده',
        value: safeConsumed,
        formattedValue: formatRialFaSigned(consumed),
        percentText: formatPercentFa(consumedPct),
        color: consumedPct !== null && consumedPct > 100 ? '#9E3B3B' : '#243B5A',
      },
      {
        label: 'اعتبار باقی‌مانده',
        value: safeRemaining,
        formattedValue: formatRialFaSigned(remaining),
        percentText: formatPercentFa(remainingPct),
        color: '#2D6A4F',
      },
    ],
  };
}

function buildProjectBaseSummaryRows(
  project: ProjectMetaForCostControl,
  summary: ComputedProjectCostSummary
): Array<{ label: string; value: string }> {
  return [
    { label: 'پروژه', value: `${project.code} — ${project.title}` },
    { label: 'تاریخ تهیه گزارش (شمسی)', value: formatJalaliDate(todayIsoDate()) },
    {
      label: 'تعداد موضوعات فعال / بایگانی‌شده',
      value: `${toPersianDigits(summary.activeItemsCount)} فعال · ${toPersianDigits(summary.archivedItemsCount)} بایگانی`,
    },
    { label: 'تعداد کل دستورکارها', value: toPersianDigits(summary.totalWorkOrdersCount) },
    { label: 'مجموع تعداد اولیه', value: formatNumberFaSigned(summary.totalInitialQuantity, 2) },
    { label: 'مجموع تعداد مصرف‌شده', value: formatNumberFaSigned(summary.totalConsumedQuantity, 2) },
    { label: 'مجموع تعداد باقی‌مانده', value: formatNumberFaSigned(summary.totalRemainingQuantity, 2) },
    { label: 'مجموع اعتبار اولیه', value: formatRialFaSigned(summary.totalInitialCost) },
    { label: 'مجموع هزینه واقعی مصرف‌شده', value: formatRialFaSigned(summary.totalConsumedCost) },
    { label: 'مجموع اعتبار باقی‌مانده', value: formatRialFaSigned(summary.totalRemainingCost) },
    {
      label: 'درصد مصرف / باقی‌مانده تعدادی',
      value: `${formatPercentFa(summary.qtyConsumedPercent)} / ${formatPercentFa(summary.qtyRemainingPercent)}`,
    },
    {
      label: 'درصد مصرف / باقی‌مانده مالی',
      value: `${formatPercentFa(summary.costConsumedPercent)} / ${formatPercentFa(summary.costRemainingPercent)}`,
    },
  ];
}

function buildItemSummaryRows(
  project: ProjectMetaForCostControl,
  metric: ComputedCostItemMetrics
): Array<{ label: string; value: string }> {
  return [
    { label: 'پروژه', value: `${project.code} — ${project.title}` },
    { label: 'عنوان موضوع', value: metric.item.title },
    { label: 'تاریخ تهیه گزارش (شمسی)', value: formatJalaliDate(todayIsoDate()) },
    { label: 'توضیحات آنالیز', value: metric.item.analysisNote || '—' },
    { label: 'تعداد اولیه', value: formatNumberFaSigned(metric.initialQuantity, 2) },
    { label: 'قیمت کل اولیه', value: formatRialFaSigned(metric.initialTotalCost) },
    { label: 'قیمت واحد اولیه (خودکار)', value: formatRialFaSigned(metric.initialUnitCost) },
    { label: 'تعداد مصرف‌شده', value: formatNumberFaSigned(metric.consumedQuantity, 2) },
    { label: 'تعداد باقی‌مانده', value: formatNumberFaSigned(metric.remainingQuantity, 2) },
    { label: 'جمع هزینه واقعی مصرف‌شده', value: formatRialFaSigned(metric.consumedTotalCost) },
    { label: 'قیمت باقی‌مانده (تفاضل واقعی)', value: formatRialFaSigned(metric.remainingTotalCost) },
    {
      label: 'درصد مصرف / باقی‌مانده تعدادی',
      value: `${formatPercentFa(metric.qtyConsumedPercent)} / ${formatPercentFa(metric.qtyRemainingPercent)}`,
    },
    {
      label: 'درصد مصرف / باقی‌مانده مالی',
      value: `${formatPercentFa(metric.costConsumedPercent)} / ${formatPercentFa(metric.costRemainingPercent)}`,
    },
  ];
}

function buildSummaryTablePayload(
  project: ProjectMetaForCostControl,
  summary: ComputedProjectCostSummary,
  letterhead: LetterheadConfig,
  scope: 'full-project' | 'executive-summary'
): ExportTablePayload {
  const rows = summary.activeMetrics.map((m, idx) => [
    toPersianDigits(idx + 1),
    m.item.title,
    m.item.analysisNote || '—',
    formatNumberFaSigned(m.initialQuantity, 2),
    formatNumberFaSigned(Math.round(m.initialTotalCost), 0),
    formatNumberFaSigned(m.initialUnitCost !== null ? Math.round(m.initialUnitCost) : null, 0),
    formatNumberFaSigned(m.consumedQuantity, 2),
    formatNumberFaSigned(m.remainingQuantity, 2),
    formatNumberFaSigned(Math.round(m.consumedTotalCost), 0),
    formatNumberFaSigned(Math.round(m.remainingTotalCost), 0),
    m.item.managementNote || '—',
  ]);

  rows.push([
    '',
    'جمع کل',
    `${toPersianDigits(summary.activeItemsCount)} موضوع فعال`,
    formatNumberFaSigned(summary.totalInitialQuantity, 2),
    formatNumberFaSigned(Math.round(summary.totalInitialCost), 0),
    formatNumberFaSigned(
      summary.weightedAverageUnitCost !== null ? Math.round(summary.weightedAverageUnitCost) : null,
      0
    ),
    formatNumberFaSigned(summary.totalConsumedQuantity, 2),
    formatNumberFaSigned(summary.totalRemainingQuantity, 2),
    formatNumberFaSigned(Math.round(summary.totalConsumedCost), 0),
    formatNumberFaSigned(Math.round(summary.totalRemainingCost), 0),
    'میانگین وزنی قیمت واحد',
  ]);

  const narrative: string[] = [];
  if (summary.activeMetrics.length === 0) {
    narrative.push('هنوز موضوعی در دفتر کنترل مصرف و هزینه این پروژه ثبت نشده است.');
  } else {
    narrative.push(
      `این گزارش وضعیت مصرف تعدادی و مالی پروژه «${project.title}» (کد ${project.code}) را بر اساس دستورکارهای ثبت‌شده در دفتر مستقل همین پروژه نشان می‌دهد. مانده اعتبار منحصراً از تفاضل اعتبار اولیه و هزینه واقعی مصرف‌شده محاسبه شده است.`
    );
  }
  if (summary.allWarnings.length > 0) {
    narrative.push('هشدارها و کنترل‌های مغایرت فعال:');
    summary.allWarnings.slice(0, 12).forEach((w, i) => {
      narrative.push(`${toPersianDigits(i + 1)}. ${w.message}`);
    });
    if (summary.allWarnings.length > 12) {
      narrative.push(
        `و ${toPersianDigits(summary.allWarnings.length - 12)} هشدار دیگر در نرم‌افزار.`
      );
    }
  }

  return {
    title:
      scope === 'executive-summary'
        ? `گزارش خلاصه مدیریتی کنترل مصرف و هزینه — ${project.title}`
        : `گزارش کامل کنترل مصرف و هزینه پروژه — ${project.title}`,
    subtitle: `کد پروژه: ${project.code}${project.contractor ? ` · پیمانکار: ${project.contractor}` : ''} · مبالغ به ریال`,
    documentNumber: `CC-${project.code}-${todayJalaliFileStamp()}`,
    date: todayIsoDate(),
    letterhead,
    narrativeParagraphs: narrative,
    donutChartData: buildFinancialDonutData(
      'نمودار دوناتی مصرف و مانده اعتبار کل پروژه (ریال)',
      summary.totalConsumedCost,
      summary.totalRemainingCost,
      summary.costConsumedPercent,
      summary.costRemainingPercent
    ),
    summaryRows: buildProjectBaseSummaryRows(project, summary),
    headers: [
      'ردیف',
      'موضوع',
      'توضیحات آنالیز',
      'تعداد موضوع',
      'قیمت کل (ریال)',
      'قیمت هر عدد (ریال)',
      'تعداد مصرف‌شده',
      'تعداد باقی‌مانده',
      'جمع هزینه مصرف‌شده (ریال)',
      'قیمت باقی‌مانده (ریال)',
      'توضیحات',
    ],
    rows,
    notes:
      scope === 'full-project' && summary.totalWorkOrdersCount > 0
        ? `جزئیات تمام ${toPersianDigits(summary.totalWorkOrdersCount)} دستورکار در خروجی Excel (به‌تفکیک شیت هر موضوع) و بخش دستورکارهای پروژه قابل مشاهده است.`
        : 'مبالغ به ریال و تاریخ‌ها به تقویم شمسی درج شده‌اند.',
  };
}

function buildItemReportPayload(
  project: ProjectMetaForCostControl,
  metric: ComputedCostItemMetrics,
  letterhead: LetterheadConfig,
  scope: 'single-item' | 'item-work-orders'
): ExportTablePayload {
  const f1 = metric.item.freeField1Label || 'ستون آزاد اول';
  const f2 = metric.item.freeField2Label || 'ستون آزاد دوم';

  const rows = metric.workOrders.map((wo) => [
    wo.letterNumber || '—',
    formatJalaliDate(wo.orderDate),
    formatNumberFaSigned(wo.quantity, 2),
    formatNumberFaSigned(Math.round(wo.unitCost), 0),
    formatNumberFaSigned(Math.round(wo.totalCost), 0),
    wo.occasion || '—',
    wo.freeField1 || '—',
    wo.freeField2 || '—',
  ]);

  rows.push([
    'جمع',
    `${toPersianDigits(metric.workOrders.length)} دستورکار`,
    formatNumberFaSigned(metric.consumedQuantity, 2),
    '—',
    formatNumberFaSigned(Math.round(metric.consumedTotalCost), 0),
    '',
    '',
    '',
  ]);

  const narrative: string[] = [];
  if (scope === 'single-item') {
    narrative.push(
      `این گزارش تفصیلی وضعیت مصرف تعدادی و ریالی موضوع «${metric.item.title}» در پروژه «${project.title}» را نمایش می‌دهد. مانده اعتبار (${formatRialFaSigned(metric.remainingTotalCost)}) برابر با تفاضل اعتبار اولیه و هزینه واقعی ثبت‌شده در دستورکارها است.`
    );
    if (metric.warnings.length > 0) {
      narrative.push('هشدارهای این موضوع:');
      metric.warnings.forEach((w, i) => {
        narrative.push(`${toPersianDigits(i + 1)}. ${w.message}`);
      });
    }
  }

  return {
    title:
      scope === 'item-work-orders'
        ? `فهرست دستورکارهای موضوع «${metric.item.title}»`
        : `گزارش تفصیلی مصرف موضوع «${metric.item.title}»`,
    subtitle: `پروژه: ${project.code} — ${project.title} · مبالغ به ریال`,
    documentNumber: `CC-ITEM-${project.code}-${todayJalaliFileStamp()}`,
    date: todayIsoDate(),
    letterhead,
    narrativeParagraphs: narrative.length > 0 ? narrative : undefined,
    donutChartData:
      scope === 'single-item'
        ? buildFinancialDonutData(
            `نمودار دوناتی مصرف و مانده اعتبار — ${metric.item.title}`,
            metric.consumedTotalCost,
            metric.remainingTotalCost,
            metric.costConsumedPercent,
            metric.costRemainingPercent
          )
        : undefined,
    summaryRows: buildItemSummaryRows(project, metric),
    headers: [
      'شماره نامه دستور کار',
      'تاریخ دستور کار',
      'تعداد مصرفی',
      'هزینه هر عدد (ریال)',
      'جمع مصرفی (ریال)',
      'مناسبت',
      f1,
      f2,
    ],
    rows,
    notes: metric.item.managementNote || 'مبالغ به ریال و تاریخ‌ها به تقویم شمسی درج شده‌اند.',
  };
}

/**
 * Pure workbook builder (exportable for automated Bun/Node verification of live Excel formulas!).
 * Mirrors the attached reference Excel workbook:
 * - RTL workbook and sheets
 * - Live Excel formulas (unit cost, row total = qty * unitCost, remaining = initial - consumed, SUM totals, weighted avg)
 * - Strictly scoped to the single active project
 */
export function buildCostControlExcelWorkbook(
  project: ProjectMetaForCostControl,
  summary: ComputedProjectCostSummary,
  scope: CostControlExportScope,
  selectedMetric?: ComputedCostItemMetrics | null
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const usedNames = new Set<string>();

  const buildItemSheet = (metric: ComputedCostItemMetrics, idx: number) => {
    const sheetName = makeUniqueSheetName(metric.item.title, usedNames, idx + 1);
    const f1 = metric.item.freeField1Label || 'ستون آزاد اول';
    const f2 = metric.item.freeField2Label || 'ستون آزاد دوم';

    const aoa: Array<Array<string | number | { t: 'n'; f: string; v: number }>> = [
      [`ثبت دستورکارها و سوابق مصرف — ${metric.item.title}`],
      [`پروژه: ${project.code} — ${project.title} | تاریخ گزارش: ${formatJalaliDate(todayIsoDate())} | مبالغ به ریال`],
      [
        'شماره نامه دستور کار',
        'تاریخ دستور کار',
        'تعداد مصرفی',
        'هزینه هر عدد (ریال)',
        'جمع مصرفی (ریال)',
        'مناسبت',
        f1,
        f2,
      ],
    ];

    const startRow = 4; // 1-indexed Excel row for first work order
    if (metric.workOrders.length === 0) {
      aoa.push(['', '', 0, 0, { t: 'n', f: `C${startRow}*D${startRow}`, v: 0 }, 'دستورکاری ثبت نشده است', '', '']);
    } else {
      metric.workOrders.forEach((wo, i) => {
        const r = startRow + i;
        aoa.push([
          wo.letterNumber || '',
          formatJalaliDate(wo.orderDate),
          Number(wo.quantity || 0),
          Number(wo.unitCost || 0),
          { t: 'n', f: `C${r}*D${r}`, v: wo.totalCost },
          wo.occasion || '',
          wo.freeField1 || '',
          wo.freeField2 || '',
        ]);
      });
    }

    const endRow = Math.max(startRow, startRow + metric.workOrders.length - 1);
    aoa.push([
      'جمع',
      '',
      { t: 'n', f: `SUM(C${startRow}:C${endRow})`, v: metric.consumedQuantity },
      '',
      { t: 'n', f: `SUM(E${startRow}:E${endRow})`, v: metric.consumedTotalCost },
      '',
      '',
      '',
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!views'] = [{ rightToLeft: true }];
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } },
    ];
    ws['!cols'] = [
      { wch: 20 },
      { wch: 15 },
      { wch: 14 },
      { wch: 18 },
      { wch: 20 },
      { wch: 26 },
      { wch: 20 },
      { wch: 20 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    return { sheetName, sumRow: endRow + 1 };
  };

  if ((scope === 'single-item' || scope === 'item-work-orders') && selectedMetric) {
    buildItemSheet(selectedMetric, 0);
    return wb;
  }

  // First append item sheets only when full-project scope is selected so summary formulas can link cleanly
  const itemSheetRefs = new Map<string, { sheetName: string; sumRow: number }>();
  if (scope === 'full-project') {
    // We build sheet names first so the Summary sheet appears as Sheet 1/2
    const tempEntries = summary.activeMetrics.map((m, idx) => {
      const sheetName = makeUniqueSheetName(m.item.title, usedNames, idx + 1);
      const startRow = 4;
      const endRow = Math.max(startRow, startRow + m.workOrders.length - 1);
      return { metric: m, sheetName, sumRow: endRow + 1 };
    });
    for (const entry of tempEntries) {
      itemSheetRefs.set(entry.metric.item.id, {
        sheetName: entry.sheetName,
        sumRow: entry.sumRow,
      });
    }
  }

  // Sheet 1: Dashboard KPIs
  const kpiSheetName = 'داشبورد و خلاصه';
  const kpiAoa: Array<Array<string | number>> = [
    [`داشبورد کنترل مصرف و هزینه — ${project.title}`],
    ['عنوان شاخص', 'مقدار'],
    ['کد پروژه', project.code],
    ['عنوان پروژه', project.title],
    ['تاریخ تهیه گزارش (شمسی)', formatJalaliDate(todayIsoDate())],
    ['تعداد موضوعات فعال', summary.activeItemsCount],
    ['تعداد موضوعات بایگانی‌شده', summary.archivedItemsCount],
    ['تعداد کل دستورکارها', summary.totalWorkOrdersCount],
    ['مجموع تعداد اولیه', summary.totalInitialQuantity],
    ['مجموع تعداد مصرف‌شده', summary.totalConsumedQuantity],
    ['مجموع تعداد باقی‌مانده', summary.totalRemainingQuantity],
    ['مجموع اعتبار اولیه (ریال)', summary.totalInitialCost],
    ['مجموع هزینه واقعی مصرف‌شده (ریال)', summary.totalConsumedCost],
    ['مجموع اعتبار باقی‌مانده (ریال)', summary.totalRemainingCost],
    ['درصد مصرف تعدادی', formatPercentFa(summary.qtyConsumedPercent)],
    ['درصد باقی‌مانده تعدادی', formatPercentFa(summary.qtyRemainingPercent)],
    ['درصد مصرف مالی', formatPercentFa(summary.costConsumedPercent)],
    ['درصد باقی‌مانده مالی', formatPercentFa(summary.costRemainingPercent)],
  ];
  if (summary.allWarnings.length > 0) {
    kpiAoa.push([]);
    kpiAoa.push(['هشدارها و کنترل‌های مغایرت فعال', '']);
    summary.allWarnings.forEach((w, idx) => {
      kpiAoa.push([`هشدار ${toPersianDigits(idx + 1)}`, w.message]);
    });
  }
  const kpiWs = XLSX.utils.aoa_to_sheet(kpiAoa);
  kpiWs['!views'] = [{ rightToLeft: true }];
  kpiWs['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
  kpiWs['!cols'] = [{ wch: 36 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, kpiWs, kpiSheetName);

  // Sheet 2: Exact 11-column Summary Sheet mirroring reference Excel workbook
  const sumAoa: Array<Array<string | number | { t: 'n'; f: string; v: number }>> = [
    [`جمع‌بندی کنترل مصرف و هزینه پروژه — ${project.title} (مبالغ به ریال)`],
    [
      'ردیف',
      'موضوع',
      'توضیحات آنالیز',
      'تعداد موضوع',
      'قیمت کل (ریال)',
      'قیمت هر عدد (ریال)',
      'تعداد مصرف‌شده',
      'تعداد باقی‌مانده',
      'جمع هزینه مصرف‌شده (ریال)',
      'قیمت باقی‌مانده (ریال)',
      'توضیحات',
    ],
  ];

  const startRow = 3;
  summary.activeMetrics.forEach((m, idx) => {
    const r = startRow + idx;
    const sheetRef = itemSheetRefs.get(m.item.id);
    const quotedSheet = sheetRef ? `'${sheetRef.sheetName.replace(/'/g, "''")}'` : null;

    sumAoa.push([
      idx + 1,
      m.item.title,
      m.item.analysisNote || '',
      m.initialQuantity,
      m.initialTotalCost,
      {
        t: 'n',
        f: `IF(D${r}>0,E${r}/D${r},0)`,
        v: m.initialUnitCost ?? 0,
      },
      quotedSheet
        ? { t: 'n', f: `${quotedSheet}!C${sheetRef!.sumRow}`, v: m.consumedQuantity }
        : m.consumedQuantity,
      { t: 'n', f: `D${r}-G${r}`, v: m.remainingQuantity },
      quotedSheet
        ? { t: 'n', f: `${quotedSheet}!E${sheetRef!.sumRow}`, v: m.consumedTotalCost }
        : m.consumedTotalCost,
      { t: 'n', f: `E${r}-I${r}`, v: m.remainingTotalCost },
      m.item.managementNote || '',
    ]);
  });

  if (summary.activeMetrics.length === 0) {
    sumAoa.push([1, 'موضوعی ثبت نشده است', '', 0, 0, 0, 0, 0, 0, 0, '']);
  }

  const endRow = Math.max(startRow, startRow + summary.activeMetrics.length - 1);
  const totalRow = endRow + 1;
  sumAoa.push([
    '',
    'جمع کل',
    '',
    { t: 'n', f: `SUM(D${startRow}:D${endRow})`, v: summary.totalInitialQuantity },
    { t: 'n', f: `SUM(E${startRow}:E${endRow})`, v: summary.totalInitialCost },
    {
      t: 'n',
      f: `IF(D${totalRow}>0,E${totalRow}/D${totalRow},0)`,
      v: summary.weightedAverageUnitCost ?? 0,
    },
    { t: 'n', f: `SUM(G${startRow}:G${endRow})`, v: summary.totalConsumedQuantity },
    { t: 'n', f: `SUM(H${startRow}:H${endRow})`, v: summary.totalRemainingQuantity },
    { t: 'n', f: `SUM(I${startRow}:I${endRow})`, v: summary.totalConsumedCost },
    { t: 'n', f: `SUM(J${startRow}:J${endRow})`, v: summary.totalRemainingCost },
    'قیمت واحد جمع کل: میانگین وزنی',
  ]);

  const sumWs = XLSX.utils.aoa_to_sheet(sumAoa);
  sumWs['!views'] = [{ rightToLeft: true }];
  sumWs['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }];
  sumWs['!cols'] = [
    { wch: 7 },
    { wch: 24 },
    { wch: 28 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
    { wch: 15 },
    { wch: 15 },
    { wch: 22 },
    { wch: 20 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, sumWs, 'جمع‌بندی کنترل پروژه');

  // Now actually append the per-item work-order sheets referenced by the Summary formulas
  if (scope === 'full-project') {
    summary.activeMetrics.forEach((m) => {
      const ref = itemSheetRefs.get(m.item.id);
      if (!ref) return;
      const f1 = m.item.freeField1Label || 'ستون آزاد اول';
      const f2 = m.item.freeField2Label || 'ستون آزاد دوم';
      const aoa: Array<Array<string | number | { t: 'n'; f: string; v: number }>> = [
        [`ثبت دستورکارها و سوابق مصرف — ${m.item.title}`],
        [`پروژه: ${project.code} — ${project.title} | تاریخ گزارش: ${formatJalaliDate(todayIsoDate())} | مبالغ به ریال`],
        [
          'شماره نامه دستور کار',
          'تاریخ دستور کار',
          'تعداد مصرفی',
          'هزینه هر عدد (ریال)',
          'جمع مصرفی (ریال)',
          'مناسبت',
          f1,
          f2,
        ],
      ];
      const rStart = 4;
      if (m.workOrders.length === 0) {
        aoa.push(['', '', 0, 0, { t: 'n', f: `C${rStart}*D${rStart}`, v: 0 }, 'دستورکاری ثبت نشده است', '', '']);
      } else {
        m.workOrders.forEach((wo, i) => {
          const r = rStart + i;
          aoa.push([
            wo.letterNumber || '',
            formatJalaliDate(wo.orderDate),
            Number(wo.quantity || 0),
            Number(wo.unitCost || 0),
            { t: 'n', f: `C${r}*D${r}`, v: wo.totalCost },
            wo.occasion || '',
            wo.freeField1 || '',
            wo.freeField2 || '',
          ]);
        });
      }
      const rEnd = Math.max(rStart, rStart + m.workOrders.length - 1);
      aoa.push([
        'جمع',
        '',
        { t: 'n', f: `SUM(C${rStart}:C${rEnd})`, v: m.consumedQuantity },
        '',
        { t: 'n', f: `SUM(E${rStart}:E${rEnd})`, v: m.consumedTotalCost },
        '',
        '',
        '',
      ]);
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!views'] = [{ rightToLeft: true }];
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } },
      ];
      ws['!cols'] = [
        { wch: 20 },
        { wch: 15 },
        { wch: 14 },
        { wch: 18 },
        { wch: 20 },
        { wch: 26 },
        { wch: 20 },
        { wch: 20 },
      ];
      XLSX.utils.book_append_sheet(wb, ws, ref.sheetName);
    });
  }

  return wb;
}

export async function exportCostControlReport(options: {
  project: ProjectMetaForCostControl;
  summary: ComputedProjectCostSummary;
  letterhead: LetterheadConfig;
  scope: CostControlExportScope;
  format: CostControlExportFormat;
  selectedMetric?: ComputedCostItemMetrics | null;
}): Promise<SaveFileOutcome> {
  const { project, summary, letterhead, scope, format, selectedMetric } = options;

  if ((scope === 'single-item' || scope === 'item-work-orders') && !selectedMetric) {
    return { ok: false, method: 'browser-download', filename: '', error: 'لطفاً ابتدا یک موضوع را انتخاب کنید.' };
  }

  const scopeSlug =
    scope === 'full-project'
      ? 'کنترل-مصرف-کامل'
      : scope === 'executive-summary'
        ? 'خلاصه-مدیریتی-مصرف'
        : scope === 'single-item'
          ? `گزارش-موضوع-${selectedMetric?.item.title || 'موضوع'}`
          : `دستورکارها-${selectedMetric?.item.title || 'موضوع'}`;

  const baseName = `${scopeSlug}-${project.code}-${todayJalaliFileStamp()}`;

  if (format === 'xlsx') {
    const wb = buildCostControlExcelWorkbook(project, summary, scope, selectedMetric);
    const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const blob = new Blob([arrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const filename = sanitizeExportFileName(baseName, 'xlsx');
    return saveBinaryFile(
      blob,
      filename,
      'exports',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }

  const payload =
    scope === 'single-item' || scope === 'item-work-orders'
      ? buildItemReportPayload(project, selectedMetric!, letterhead, scope)
      : buildSummaryTablePayload(project, summary, letterhead, scope);

  if (format === 'docx') {
    return exportToWordDocx(payload, baseName);
  }
  return exportToPdfFile(payload, baseName);
}
