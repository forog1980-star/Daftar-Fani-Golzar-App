import * as XLSX from 'xlsx';
import {
  ActionItem,
  DocumentItem,
  LetterheadConfig,
  Project,
  ProjectStage,
} from '../../types';
import {
  exportToPdfFile,
  exportToWordDocx,
  ExportDonutChartData,
  ExportTablePayload,
  sanitizeExportFileName,
} from '../../utils/exportEngine';
import {
  formatJalaliDate,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from '../../utils/format';
import { saveBinaryFile, SaveFileOutcome } from '../../utils/platformBridge';
import {
  formatNumberFaSigned,
  formatPercentFa,
  formatRialFaSigned,
  getTrackingModeLabel,
} from './calculations';
import {
  ComputedCostItemMetrics,
  ComputedProjectCostSummary,
  CostControlExportFormat,
  CostControlExportScope,
  IntegratedFinancialBreakdown,
  ProjectControlEntityLink,
  ProjectMetaForCostControl,
  ProjectRelation,
  StageExtendedControl,
} from './types';

export interface ProjectControlExportContext {
  financial?: IntegratedFinancialBreakdown;
  stages?: ProjectStage[];
  stageControls?: StageExtendedControl[];
  actions?: ActionItem[];
  documents?: DocumentItem[];
  relations?: ProjectRelation[];
  allProjects?: Project[];
  entityLinks?: ProjectControlEntityLink[];
}

export const REPORT_SCOPE_META: Array<{
  scope: CostControlExportScope;
  title: string;
  desc: string;
  slug: string;
}> = [
  {
    scope: 'executive-integrated',
    title: 'گزارش مدیریتی یکپارچه پروژه',
    desc: 'نمای کلی پیشرفت مراحل، ۹ شاخص تفکیک‌شده مالی، وضعیت موضوعات، اقدامات باز، مکاتبات و هشدارها.',
    slug: 'گزارش-مدیریتی-یکپارچه',
  },
  {
    scope: 'stages-schedule',
    title: 'گزارش مراحل اجرایی و زمان‌بندی',
    desc: 'جدول کامل مراحل اجرایی به همراه تاریخ‌های برنامه‌ریزی و واقعی، تأخیر، مجری و اقدامات اصلاحی.',
    slug: 'مراحل-اجرایی-و-زمانبندی',
  },
  {
    scope: 'topics-activities',
    title: 'گزارش موضوعات و فعالیت‌ها',
    desc: 'فهرست کامل موضوعات پروژه با واحد اندازه‌گیری، شیوه پایش، پیشرفت اجرایی مستقل و وضعیت.',
    slug: 'موضوعات-و-فعالیتها',
  },
  {
    scope: 'full-project',
    title: 'گزارش کامل کنترل مصرف و هزینه',
    desc: 'داشبورد خلاصه، جدول جمع‌بندی ۱۱ ستونه با فرمول زنده و شیت مستقل دستورکارهای هر موضوع.',
    slug: 'کنترل-مصرف-کامل',
  },
  {
    scope: 'financial-credits',
    title: 'گزارش مالی، اعتبارات و مصرف',
    desc: 'تفکیک کامل اعتبار مصوب، تخصیص‌یافته، برآورد موضوعات، تعهدشده، هزینه دستورکار، صورت‌وضعیت و پرداخت‌شده.',
    slug: 'گزارش-مالی-و-اعتبارات',
  },
  {
    scope: 'work-orders-list',
    title: 'فهرست کامل دستورکارهای پروژه',
    desc: 'تمام دستورکارهای ثبت‌شده پروژه با شماره نامه، تاریخ شمسی، مقدار، هزینه واحد، جمع و پیوندها.',
    slug: 'فهرست-دستورکارها',
  },
  {
    scope: 'correspondence-tracking',
    title: 'گزارش مکاتبات و مستندات مرتبط',
    desc: 'نامه‌ها، صورت‌جلسات و مستندات پرونده به همراه پیوند به مراحل، موضوعات و دستورکارها.',
    slug: 'مکاتبات-و-مستندات-مرتبط',
  },
  {
    scope: 'actions-tracking',
    title: 'گزارش اقدامات و پیگیری‌ها',
    desc: 'فهرست اقدامات و پیگیری‌های پروژه، وضعیت، اولویت، مهلت و ارتباط با مراحل و موضوعات.',
    slug: 'اقدامات-و-پیگیریها',
  },
  {
    scope: 'related-projects',
    title: 'گزارش ارتباط با سایر پروژه‌ها',
    desc: 'ارتباطات دوطرفه با سایر پروژه‌ها بدون ادغام داده یا دوباره‌شماری مالی.',
    slug: 'ارتباط-با-سایر-پروژهها',
  },
];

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
  const rows: Array<{ label: string; value: string }> = [
    { label: 'پروژه', value: `${project.code} — ${project.title}` },
    { label: 'تاریخ تهیه گزارش (شمسی)', value: formatJalaliDate(todayIsoDate()) },
    {
      label: 'تعداد موضوعات فعال / بایگانی‌شده',
      value: `${toPersianDigits(summary.activeItemsCount)} فعال · ${toPersianDigits(summary.archivedItemsCount)} بایگانی`,
    },
    { label: 'تعداد کل دستورکارها', value: toPersianDigits(summary.totalWorkOrdersCount) },
  ];

  if (summary.isSingleQuantityUnit && summary.unitSummaries[0]) {
    const u = summary.unitSummaries[0];
    rows.push(
      {
        label: `مجموع مقدار اولیه (${u.unit})`,
        value: `${formatNumberFaSigned(u.initialQuantity, 2)} ${u.unit}`,
      },
      {
        label: `مجموع مقدار مصرف‌شده (${u.unit})`,
        value: `${formatNumberFaSigned(u.consumedQuantity, 2)} ${u.unit}`,
      },
      {
        label: `مجموع مقدار باقی‌مانده (${u.unit})`,
        value: `${formatNumberFaSigned(u.remainingQuantity, 2)} ${u.unit}`,
      },
      {
        label: 'درصد مصرف / باقی‌مانده تعدادی',
        value: `${formatPercentFa(summary.qtyConsumedPercent)} / ${formatPercentFa(summary.qtyRemainingPercent)}`,
      }
    );
  } else if (summary.hasHeterogeneousUnits) {
    rows.push({
      label: 'وضعیت واحدهای اندازه‌گیری',
      value: `ترکیبی (${summary.unitSummaries.map((u) => u.unit).join('، ')}) — جمع کل واحدهای ناهمگون انجام نمی‌شود`,
    });
  }

  rows.push(
    { label: 'مجموع اعتبار اولیه', value: formatRialFaSigned(summary.totalInitialCost) },
    { label: 'مجموع هزینه واقعی مصرف‌شده', value: formatRialFaSigned(summary.totalConsumedCost) },
    { label: 'مجموع اعتبار باقی‌مانده', value: formatRialFaSigned(summary.totalRemainingCost) },
    {
      label: 'درصد مصرف / باقی‌مانده مالی',
      value: `${formatPercentFa(summary.costConsumedPercent)} / ${formatPercentFa(summary.costRemainingPercent)}`,
    }
  );
  return rows;
}

function buildItemSummaryRows(
  project: ProjectMetaForCostControl,
  metric: ComputedCostItemMetrics
): Array<{ label: string; value: string }> {
  return [
    { label: 'پروژه', value: `${project.code} — ${project.title}` },
    { label: 'عنوان موضوع', value: metric.item.title },
    { label: 'شیوه پایش / واحد', value: `${getTrackingModeLabel(metric.trackingMode)} · ${metric.unitLabel}` },
    { label: 'پیشرفت اجرایی مستقل', value: formatPercentFa(metric.executionProgress, 0) },
    { label: 'تاریخ تهیه گزارش (شمسی)', value: formatJalaliDate(todayIsoDate()) },
    { label: 'توضیحات آنالیز', value: metric.item.analysisNote || '—' },
    {
      label: `مقدار اولیه (${metric.unitLabel})`,
      value: formatNumberFaSigned(metric.initialQuantity, 2),
    },
    { label: 'قیمت کل اولیه', value: formatRialFaSigned(metric.initialTotalCost) },
    { label: 'قیمت واحد اولیه (خودکار)', value: formatRialFaSigned(metric.initialUnitCost) },
    { label: 'مقدار مصرف‌شده', value: formatNumberFaSigned(metric.consumedQuantity, 2) },
    { label: 'مقدار باقی‌مانده', value: formatNumberFaSigned(metric.remainingQuantity, 2) },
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

function getStageTitleMap(stages?: ProjectStage[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const s of stages ?? []) m.set(s.id, s.title);
  return m;
}

function getDocLabelMap(docs?: DocumentItem[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const d of docs ?? []) {
    m.set(d.id, d.documentNumber ? `${d.documentNumber} — ${d.subject}` : d.subject);
  }
  return m;
}

function getProjectLabelMap(projects?: Project[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of projects ?? []) m.set(p.id, `${p.code} — ${p.title}`);
  return m;
}

function buildFinancialSummaryRows(f: IntegratedFinancialBreakdown): Array<{ label: string; value: string }> {
  return [
    { label: 'اعتبار مصوب', value: formatRialFaSigned(f.approvedCredit) },
    { label: 'اعتبار تخصیص‌یافته', value: formatRialFaSigned(f.allocatedCredit) },
    { label: 'اعتبار برآوردی موضوعات', value: formatRialFaSigned(f.estimatedTopicsCredit) },
    { label: 'مبلغ تعهدشده', value: formatRialFaSigned(f.committedAmount) },
    { label: 'هزینه واقعی دستورکار', value: formatRialFaSigned(f.workOrderActualCost) },
    { label: 'صورت‌وضعیت ارائه‌شده', value: formatRialFaSigned(f.submittedStatementsAmount) },
    { label: 'صورت‌وضعیت تأییدشده', value: formatRialFaSigned(f.approvedStatementsAmount) },
    { label: 'پرداخت‌شده قطعی', value: formatRialFaSigned(f.confirmedPaidAmount) },
    { label: 'مانده قابل استفاده', value: formatRialFaSigned(f.usableRemainingCredit) },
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
    `${formatNumberFaSigned(m.initialQuantity, 2)} ${m.unitLabel}`,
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
    summary.hasHeterogeneousUnits
      ? 'واحدهای ترکیبی'
      : formatNumberFaSigned(summary.totalInitialQuantity, 2),
    formatNumberFaSigned(Math.round(summary.totalInitialCost), 0),
    formatNumberFaSigned(
      summary.weightedAverageUnitCost !== null ? Math.round(summary.weightedAverageUnitCost) : null,
      0
    ),
    summary.hasHeterogeneousUnits ? '—' : formatNumberFaSigned(summary.totalConsumedQuantity, 2),
    summary.hasHeterogeneousUnits ? '—' : formatNumberFaSigned(summary.totalRemainingQuantity, 2),
    formatNumberFaSigned(Math.round(summary.totalConsumedCost), 0),
    formatNumberFaSigned(Math.round(summary.totalRemainingCost), 0),
    summary.hasHeterogeneousUnits ? 'جمع واحدهای ناهمگون انجام نشد' : 'میانگین وزنی قیمت واحد',
  ]);

  const narrative: string[] = [];
  if (summary.activeMetrics.length === 0) {
    narrative.push('هنوز موضوعی در دفتر کنترل مصرف و هزینه این پروژه ثبت نشده است.');
  } else {
    narrative.push(
      `این گزارش وضعیت مصرف و هزینه پروژه «${project.title}» (کد ${project.code}) را بر اساس دستورکارهای ثبت‌شده در دفتر مستقل همین پروژه نشان می‌دهد. مانده اعتبار منحصراً از تفاضل اعتبار اولیه و هزینه واقعی مصرف‌شده محاسبه شده است.`
    );
  }
  if (summary.allWarnings.length > 0) {
    narrative.push('هشدارها و کنترل‌های مغایرت فعال:');
    summary.allWarnings.slice(0, 12).forEach((w, i) => {
      narrative.push(`${toPersianDigits(i + 1)}. ${w.message}`);
    });
    if (summary.allWarnings.length > 12) {
      narrative.push(`و ${toPersianDigits(summary.allWarnings.length - 12)} هشدار دیگر در نرم‌افزار.`);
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
      'مقدار موضوع',
      'قیمت کل (ریال)',
      'قیمت هر واحد (ریال)',
      'مقدار مصرف‌شده',
      'مقدار باقی‌مانده',
      'جمع هزینه مصرف‌شده (ریال)',
      'قیمت باقی‌مانده (ریال)',
      'توضیحات',
    ],
    rows,
    notes:
      scope === 'full-project' && summary.totalWorkOrdersCount > 0
        ? `جزئیات تمام ${toPersianDigits(summary.totalWorkOrdersCount)} دستورکار در خروجی Excel (به‌تفکیک شیت هر موضوع) و گزارش فهرست دستورکارها قابل مشاهده است.`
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
      `این گزارش تفصیلی وضعیت مصرف موضوع «${metric.item.title}» (${metric.unitLabel}) در پروژه «${project.title}» را نمایش می‌دهد. مانده اعتبار (${formatRialFaSigned(metric.remainingTotalCost)}) برابر با تفاضل اعتبار اولیه و هزینه واقعی ثبت‌شده در دستورکارها است.`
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
      'مقدار مصرفی',
      'هزینه هر واحد (ریال)',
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
 * Unified payload builder covering ALL 9 integrated report scopes + 3 legacy scopes.
 */
export function buildProjectControlExportPayload(options: {
  project: ProjectMetaForCostControl;
  summary: ComputedProjectCostSummary;
  letterhead: LetterheadConfig;
  scope: CostControlExportScope;
  selectedMetric?: ComputedCostItemMetrics | null;
  context?: ProjectControlExportContext;
}): ExportTablePayload {
  const { project, summary, letterhead, scope, selectedMetric, context } = options;
  const stages = context?.stages ?? [];
  const stageCtrlMap = new Map((context?.stageControls ?? []).map((s) => [s.stageId, s]));
  const actions = context?.actions ?? [];
  const docs = context?.documents ?? [];
  const relations = context?.relations ?? [];
  const links = context?.entityLinks ?? [];
  const stageTitleMap = getStageTitleMap(stages);
  const docLabelMap = getDocLabelMap(docs);
  const projLabelMap = getProjectLabelMap(context?.allProjects);
  const docNum = `PC-${project.code}-${todayJalaliFileStamp()}`;
  const baseSubtitle = `کد پروژه: ${project.code}${project.contractor ? ` · پیمانکار: ${project.contractor}` : ''} · مبالغ به ریال`;

  if ((scope === 'single-item' || scope === 'item-work-orders') && selectedMetric) {
    return buildItemReportPayload(project, selectedMetric, letterhead, scope);
  }
  if (scope === 'full-project' || scope === 'executive-summary') {
    return buildSummaryTablePayload(project, summary, letterhead, scope);
  }

  if (scope === 'executive-integrated') {
    const delayedStages = stages.filter((s) => (s.delayDays ?? 0) > 0).length;
    const avgStageProgress =
      stages.length > 0
        ? Math.round(stages.reduce((acc, s) => acc + (s.progressPercent ?? 0), 0) / stages.length)
        : 0;
    const openActions = actions.filter(
      (a) => a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده'
    ).length;
    const overdueActions = actions.filter(
      (a) =>
        a.status === 'عقب‌افتاده' ||
        (a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده' && a.dueDate && a.dueDate < todayIsoDate())
    ).length;
    const pendingDocs = docs.filter((d) => d.status === 'نیازمند پیگیری').length;

    const summaryRows: Array<{ label: string; value: string }> = [
      { label: 'پروژه', value: `${project.code} — ${project.title}` },
      { label: 'وضعیت پروژه', value: project.status || '—' },
      { label: 'تعداد مراحل / میانگین پیشرفت مراحل', value: `${toPersianDigits(stages.length)} مرحله · ${formatPercentFa(avgStageProgress, 0)}` },
      { label: 'مراحل دارای تأخیر', value: toPersianDigits(delayedStages) },
      { label: 'موضوعات فعال / تکمیل‌شده', value: `${toPersianDigits(summary.activeItemsCount)} فعال · ${toPersianDigits(summary.completedItemsCount)} تکمیل‌شده` },
      { label: 'تعداد دستورکارها', value: toPersianDigits(summary.totalWorkOrdersCount) },
      { label: 'اقدامات باز / سررسیدگذشته', value: `${toPersianDigits(openActions)} باز · ${toPersianDigits(overdueActions)} سررسیدگذشته` },
      { label: 'مکاتبات نیازمند پیگیری', value: toPersianDigits(pendingDocs) },
      { label: 'پروژه‌های مرتبط', value: toPersianDigits(relations.length) },
    ];
    if (context?.financial) {
      summaryRows.push(...buildFinancialSummaryRows(context.financial));
    }

    return {
      title: `گزارش مدیریتی یکپارچه کنترل پروژه — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      narrativeParagraphs: [
        `این گزارش نمای یکپارچه ۵ حوزه اصلی کنترل پروژه شامل مراحل اجرایی، موضوعات و فعالیت‌ها، کنترل مصرف و هزینه، اقدامات و مکاتبات مرتبط را برای پرونده «${project.title}» ارائه می‌دهد.`,
        ...(summary.allWarnings.length > 0
          ? [`تعداد هشدارهای فعال کنترل هزینه: ${toPersianDigits(summary.allWarnings.length)} مورد.`]
          : ['هیچ هشدار مغایرت مالی یا تعدادی فعال نیست.']),
      ],
      donutChartData: buildFinancialDonutData(
        'وضعیت مصرف و مانده اعتبار موضوعات (ریال)',
        summary.totalConsumedCost,
        summary.totalRemainingCost,
        summary.costConsumedPercent,
        summary.costRemainingPercent
      ),
      summaryRows,
      headers: [
        'موضوع / سرفصل',
        'شیوه پایش',
        'واحد',
        'پیشرفت اجرایی',
        'اعتبار اولیه (ریال)',
        'هزینه واقعی (ریال)',
        'مانده اعتبار (ریال)',
        'وضعیت',
      ],
      rows:
        summary.activeMetrics.length > 0
          ? summary.activeMetrics.map((m) => [
              m.item.title,
              getTrackingModeLabel(m.trackingMode),
              m.unitLabel,
              formatPercentFa(m.executionProgress, 0),
              formatNumberFaSigned(Math.round(m.initialTotalCost), 0),
              formatNumberFaSigned(Math.round(m.consumedTotalCost), 0),
              formatNumberFaSigned(Math.round(m.remainingTotalCost), 0),
              m.statusLabel,
            ])
          : [['هنوز موضوعی ثبت نشده است', '—', '—', '—', '۰', '۰', '۰', '—']],
      notes: 'مقادیر مالی پروژه‌های مرتبط در این گزارش ادغام یا دوباره‌شماری نشده‌اند.',
    };
  }

  if (scope === 'stages-schedule') {
    const delayedCount = stages.filter((s) => (s.delayDays ?? 0) > 0).length;
    const completedCount = stages.filter((s) => s.status === 'انجام‌شده').length;
    return {
      title: `گزارش مراحل اجرایی و زمان‌بندی — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      summaryRows: [
        { label: 'پروژه', value: `${project.code} — ${project.title}` },
        { label: 'تعداد کل مراحل', value: toPersianDigits(stages.length) },
        { label: 'تکمیل‌شده', value: toPersianDigits(completedCount) },
        { label: 'دارای تأخیر', value: toPersianDigits(delayedCount) },
      ],
      headers: [
        'ردیف',
        'عنوان مرحله',
        'وضعیت',
        'پیشرفت',
        'شروع برنامه / واقعی',
        'پایان برنامه / واقعی',
        'تأخیر (روز)',
        'مسئول / مجری',
        'علت تأخیر / اقدام اصلاحی',
      ],
      rows:
        stages.length > 0
          ? stages.map((st, idx) => {
              const ext = stageCtrlMap.get(st.id);
              const startText = `${st.startDate ? formatJalaliDate(st.startDate) : '—'} / ${ext?.actualStartDate ? formatJalaliDate(ext.actualStartDate) : '—'}`;
              const endText = `${st.plannedEndDate ? formatJalaliDate(st.plannedEndDate) : '—'} / ${st.completedDate ? formatJalaliDate(st.completedDate) : '—'}`;
              return [
                toPersianDigits(idx + 1),
                st.title,
                st.status,
                formatPercentFa(st.progressPercent ?? 0, 0),
                startText,
                endText,
                toPersianDigits(st.delayDays ?? 0),
                [st.responsibleName, ext?.executorName].filter(Boolean).join(' / ') || '—',
                [ext?.delayReason || st.delayReason, ext?.correctiveAction || st.correctiveAction]
                  .filter(Boolean)
                  .join(' — ') || '—',
              ];
            })
          : [['—', 'مرحله‌ای ثبت نشده است', '—', '—', '—', '—', '۰', '—', '—']],
    };
  }

  if (scope === 'topics-activities') {
    return {
      title: `گزارش موضوعات و فعالیت‌ها — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      summaryRows: buildProjectBaseSummaryRows(project, summary),
      headers: [
        'ردیف',
        'عنوان موضوع',
        'نوع فعالیت',
        'شیوه پایش',
        'واحد',
        'پیشرفت اجرایی',
        'مسئول / مجری',
        'مراحل مرتبط',
        'وضعیت',
      ],
      rows:
        summary.itemMetrics.length > 0
          ? summary.itemMetrics.map((m, idx) => [
              toPersianDigits(idx + 1),
              m.item.title,
              m.item.activityType || '—',
              getTrackingModeLabel(m.trackingMode),
              m.unitLabel,
              formatPercentFa(m.executionProgress, 0),
              [m.item.responsibleName, m.item.executorName].filter(Boolean).join(' / ') || '—',
              (m.item.linkedStageIds ?? []).map((id) => stageTitleMap.get(id)).filter(Boolean).join('، ') || '—',
              m.statusLabel,
            ])
          : [['—', 'موضوعی ثبت نشده است', '—', '—', '—', '—', '—', '—', '—']],
      notes: 'درصد پیشرفت اجرایی هر موضوع مستقل از پیشرفت مراحل و درصد مصرف مالی است.',
    };
  }

  if (scope === 'financial-credits') {
    const fin = context?.financial;
    const rows: string[][] = fin
      ? buildFinancialSummaryRows(fin).map((r, i) => [toPersianDigits(i + 1), r.label, r.value])
      : [];
    return {
      title: `گزارش مالی، اعتبارات و مصرف — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      narrativeParagraphs: [
        'این گزارش بر مبنای تفکیک اصولی ۹ شاخص مالی تهیه شده است و اعتبار مصوب، تخصیص‌یافته، تعهدشده، هزینه واقعی دستورکار، صورت‌وضعیت‌ها و پرداخت قطعی را جداگانه نمایش می‌دهد.',
      ],
      donutChartData: buildFinancialDonutData(
        'مصرف دستورکار در برابر اعتبار برآوردی موضوعات (ریال)',
        summary.totalConsumedCost,
        summary.totalRemainingCost,
        summary.costConsumedPercent,
        summary.costRemainingPercent
      ),
      summaryRows: fin ? buildFinancialSummaryRows(fin) : buildProjectBaseSummaryRows(project, summary),
      headers: ['ردیف', 'شاخص مالی', 'مبلغ (ریال)'],
      rows:
        rows.length > 0
          ? rows
          : [['۱', 'اطلاعات مالی تفصیلی موجود نیست', formatRialFaSigned(summary.totalInitialCost)]],
    };
  }

  if (scope === 'work-orders-list') {
    const allRows: string[][] = [];
    for (const m of summary.itemMetrics) {
      for (const wo of m.workOrders) {
        allRows.push([
          m.item.title,
          wo.letterNumber || '—',
          formatJalaliDate(wo.orderDate),
          `${formatNumberFaSigned(wo.quantity, 2)} ${m.unitLabel}`,
          formatNumberFaSigned(Math.round(wo.unitCost), 0),
          formatNumberFaSigned(Math.round(wo.totalCost), 0),
          (wo.linkedStageId && stageTitleMap.get(wo.linkedStageId)) || '—',
          (wo.linkedDocumentId && docLabelMap.get(wo.linkedDocumentId)) || '—',
          wo.occasion || '—',
        ]);
      }
    }
    return {
      title: `فهرست کامل دستورکارهای پروژه — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      summaryRows: [
        { label: 'پروژه', value: `${project.code} — ${project.title}` },
        { label: 'تعداد کل دستورکارها', value: toPersianDigits(summary.totalWorkOrdersCount) },
        { label: 'جمع کل هزینه واقعی دستورکارها', value: formatRialFaSigned(summary.totalConsumedCost) },
      ],
      headers: [
        'موضوع',
        'شماره نامه',
        'تاریخ',
        'مقدار',
        'هزینه واحد (ریال)',
        'جمع (ریال)',
        'مرحله مرتبط',
        'مکاتبه مرتبط',
        'مناسبت',
      ],
      rows:
        allRows.length > 0
          ? allRows
          : [['دستورکاری ثبت نشده است', '—', '—', '—', '۰', '۰', '—', '—', '—']],
    };
  }

  if (scope === 'correspondence-tracking') {
    const docLinkMap = new Map(
      links.filter((l) => l.entityType === 'document').map((l) => [l.entityId, l])
    );
    const topicTitleMap = new Map(summary.itemMetrics.map((m) => [m.item.id, m.item.title]));
    return {
      title: `گزارش مکاتبات و مستندات مرتبط — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      summaryRows: [
        { label: 'پروژه', value: `${project.code} — ${project.title}` },
        { label: 'تعداد کل اسناد و مکاتبات', value: toPersianDigits(docs.length) },
        {
          label: 'نیازمند پیگیری / پاسخ',
          value: toPersianDigits(
            docs.filter((d) => d.status === 'نیازمند پیگیری').length
          ),
        },
      ],
      headers: ['ردیف', 'نوع سند', 'شماره نامه', 'تاریخ', 'موضوع', 'فرستنده / گیرنده', 'وضعیت', 'پیوندها'],
      rows:
        docs.length > 0
          ? docs.map((d, idx) => {
              const lnk = docLinkMap.get(d.id);
              const linkedParts = [
                ...(lnk?.stageIds ?? []).map((id) => stageTitleMap.get(id)).filter(Boolean),
                ...(lnk?.itemIds ?? []).map((id) => topicTitleMap.get(id)).filter(Boolean),
              ];
              return [
                toPersianDigits(idx + 1),
                d.category,
                d.documentNumber || d.systemDocumentNumber || '—',
                d.date ? formatJalaliDate(d.date) : '—',
                d.subject,
                d.senderOrReceiver || '—',
                d.status,
                linkedParts.join('، ') || '—',
              ];
            })
          : [['—', '—', '—', '—', 'سندی ثبت نشده است', '—', '—', '—']],
    };
  }

  if (scope === 'actions-tracking') {
    const actLinkMap = new Map(
      links.filter((l) => l.entityType === 'action').map((l) => [l.entityId, l])
    );
    const topicTitleMap = new Map(summary.itemMetrics.map((m) => [m.item.id, m.item.title]));
    return {
      title: `گزارش اقدامات و پیگیری‌ها — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      summaryRows: [
        { label: 'پروژه', value: `${project.code} — ${project.title}` },
        { label: 'تعداد کل اقدامات', value: toPersianDigits(actions.length) },
        {
          label: 'اقدامات انجام‌نشده / باز',
          value: toPersianDigits(
            actions.filter((a) => a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده').length
          ),
        },
        {
          label: 'اقدامات سررسیدگذشته',
          value: toPersianDigits(
            actions.filter(
              (a) =>
                a.status === 'عقب‌افتاده' ||
                (a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده' && a.dueDate && a.dueDate < todayIsoDate())
            ).length
          ),
        },
      ],
      headers: ['ردیف', 'عنوان اقدام', 'اولویت', 'وضعیت', 'مهلت', 'نتیجه پیگیری', 'پیوندها'],
      rows:
        actions.length > 0
          ? actions.map((a, idx) => {
              const lnk = actLinkMap.get(a.id);
              const linkedParts = [
                ...(lnk?.stageIds ?? []).map((id) => stageTitleMap.get(id)).filter(Boolean),
                ...(lnk?.itemIds ?? []).map((id) => topicTitleMap.get(id)).filter(Boolean),
              ];
              return [
                toPersianDigits(idx + 1),
                a.title,
                a.priority,
                a.status,
                a.dueDate ? formatJalaliDate(a.dueDate) : '—',
                a.followUpResult || '—',
                linkedParts.join('، ') || '—',
              ];
            })
          : [['—', 'اقدامی ثبت نشده است', '—', '—', '—', '—', '—']],
    };
  }

  // scope === 'related-projects'
  return {
    title: `گزارش ارتباط با سایر پروژه‌ها — ${project.title}`,
    subtitle: baseSubtitle,
    documentNumber: docNum,
    date: todayIsoDate(),
    letterhead,
    summaryRows: [
      { label: 'پروژه مرجع', value: `${project.code} — ${project.title}` },
      { label: 'تعداد ارتباطات ثبت‌شده', value: toPersianDigits(relations.length) },
    ],
    headers: ['ردیف', 'پروژه مبدأ', 'نوع ارتباط', 'پروژه مقصد', 'وضعیت', 'تاریخ ثبت', 'شرح'],
    rows:
      relations.length > 0
        ? relations.map((r, idx) => [
            toPersianDigits(idx + 1),
            projLabelMap.get(r.sourceProjectId) || r.sourceProjectId,
            r.type,
            projLabelMap.get(r.targetProjectId) || r.targetProjectId,
            r.status,
            r.registeredDate ? formatJalaliDate(r.registeredDate) : '—',
            r.description || '—',
          ])
        : [['—', '—', '—', 'ارتباطی ثبت نشده است', '—', '—', '—']],
    notes: 'ارتباطات ثبت‌شده صرفاً پیوند اطلاعاتی دوطرفه هستند و هیچ ادغام یا دوباره‌شماری مالی ایجاد نمی‌کنند.',
  };
}

/**
 * Pure workbook builder (backwards-compatible with 4 args!).
 * Produces RTL sheets with live Excel formulas matching the reference workbook.
 */
export function buildCostControlExcelWorkbook(
  project: ProjectMetaForCostControl,
  summary: ComputedProjectCostSummary,
  scope: CostControlExportScope,
  selectedMetric?: ComputedCostItemMetrics | null,
  context?: ProjectControlExportContext
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const usedNames = new Set<string>();

  const appendSimplePayloadSheet = (sheetName: string, payload: ExportTablePayload) => {
    const aoa: Array<Array<string | number>> = [
      [payload.title],
      [payload.subtitle || ''],
    ];
    if (payload.summaryRows && payload.summaryRows.length > 0) {
      aoa.push(['شاخص', 'مقدار']);
      payload.summaryRows.forEach((r) => aoa.push([r.label, r.value]));
      aoa.push([]);
    }
    aoa.push(payload.headers);
    payload.rows.forEach((r) => aoa.push(r));
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!views'] = [{ rightToLeft: true }];
    ws['!cols'] = payload.headers.map((h) => ({ wch: Math.max(14, Math.min(34, h.length + 10)) }));
    XLSX.utils.book_append_sheet(wb, ws, makeUniqueSheetName(sheetName, usedNames, 1));
  };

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
        `مقدار مصرفی (${metric.unitLabel})`,
        'هزینه هر واحد (ریال)',
        'جمع مصرفی (ریال)',
        'مناسبت',
        f1,
        f2,
      ],
    ];

    const startRow = 4;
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
      { wch: 16 },
      { wch: 18 },
      { wch: 20 },
      { wch: 26 },
      { wch: 20 },
      { wch: 20 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    return { sheetName, sumRow: endRow + 1 };
  };

  // Single-item / item-work-orders
  if ((scope === 'single-item' || scope === 'item-work-orders') && selectedMetric) {
    buildItemSheet(selectedMetric, 0);
    return wb;
  }

  // Dedicated integrated report scopes (except full-project & executive-summary which use the formula-rich multi-sheet workbook)
  if (
    scope !== 'full-project' &&
    scope !== 'executive-summary'
  ) {
    const dummyLh: LetterheadConfig = {
      organizationName: 'دفتر فنی گلزار شهدای تهران',
      unitName: 'کنترل پروژه',
      subtitle: '',
      showDateAndNumber: true,
      showSignaturesFooter: true,
    };
    const payload = buildProjectControlExportPayload({
      project,
      summary,
      letterhead: dummyLh,
      scope,
      selectedMetric,
      context,
    });
    const meta = REPORT_SCOPE_META.find((m) => m.scope === scope);
    appendSimplePayloadSheet(meta?.title || 'گزارش کنترل پروژه', payload);

    // For executive-integrated, also attach financial credits & summary sheet with live formulas!
    if (scope === 'executive-integrated' && context?.financial) {
      const f = context.financial;
      const finAoa: Array<Array<string | number>> = [
        ['۹ شاخص تفکیک‌شده مالی پروژه (ریال)'],
        ['شاخص', 'مبلغ (ریال)'],
        ['اعتبار مصوب', f.approvedCredit],
        ['اعتبار تخصیص‌یافته', f.allocatedCredit],
        ['اعتبار برآوردی موضوعات', f.estimatedTopicsCredit],
        ['مبلغ تعهدشده', f.committedAmount],
        ['هزینه واقعی دستورکار', f.workOrderActualCost],
        ['صورت‌وضعیت ارائه‌شده', f.submittedStatementsAmount],
        ['صورت‌وضعیت تأییدشده', f.approvedStatementsAmount],
        ['پرداخت‌شده قطعی', f.confirmedPaidAmount],
        ['مانده قابل استفاده', f.usableRemainingCredit],
      ];
      const fws = XLSX.utils.aoa_to_sheet(finAoa);
      fws['!views'] = [{ rightToLeft: true }];
      fws['!cols'] = [{ wch: 32 }, { wch: 24 }];
      XLSX.utils.book_append_sheet(wb, fws, makeUniqueSheetName('تفکیک مالی', usedNames, 2));
    }
    if (scope === 'financial-credits' && context?.financial) {
      const finRows: Array<Array<string | number | { t: 'n'; f: string; v: number }>> = [
        ['مقایسه اعتبار و هزینه واقعی موضوعات'],
        ['موضوع', 'اعتبار اولیه (ریال)', 'هزینه واقعی دستورکار (ریال)', 'مانده اعتبار (ریال)'],
      ];
      summary.activeMetrics.forEach((m, i) => {
        const r = 3 + i;
        finRows.push([
          m.item.title,
          m.initialTotalCost,
          m.consumedTotalCost,
          { t: 'n', f: `B${r}-C${r}`, v: m.remainingTotalCost },
        ]);
      });
      const rEnd = Math.max(3, 3 + summary.activeMetrics.length - 1);
      finRows.push([
        'جمع کل',
        { t: 'n', f: `SUM(B3:B${rEnd})`, v: summary.totalInitialCost },
        { t: 'n', f: `SUM(C3:C${rEnd})`, v: summary.totalConsumedCost },
        { t: 'n', f: `SUM(D3:D${rEnd})`, v: summary.totalRemainingCost },
      ]);
      const ws2 = XLSX.utils.aoa_to_sheet(finRows);
      ws2['!views'] = [{ rightToLeft: true }];
      ws2['!cols'] = [{ wch: 28 }, { wch: 20 }, { wch: 24 }, { wch: 20 }];
      XLSX.utils.book_append_sheet(wb, ws2, makeUniqueSheetName('مانده موضوعات', usedNames, 2));
    }
    return wb;
  }

  // Reserve item sheet names first so Summary sheet formulas can reference them cleanly
  const itemSheetRefs = new Map<string, { sheetName: string; sumRow: number }>();
  if (scope === 'full-project') {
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
    ['مجموع تعداد اولیه', summary.hasHeterogeneousUnits ? 'واحدهای ترکیبی' : summary.totalInitialQuantity],
    ['مجموع تعداد مصرف‌شده', summary.hasHeterogeneousUnits ? 'واحدهای ترکیبی' : summary.totalConsumedQuantity],
    ['مجموع تعداد باقی‌مانده', summary.hasHeterogeneousUnits ? 'واحدهای ترکیبی' : summary.totalRemainingQuantity],
    ['مجموع اعتبار اولیه (ریال)', summary.totalInitialCost],
    ['مجموع هزینه واقعی مصرف‌شده (ریال)', summary.totalConsumedCost],
    ['مجموع اعتبار باقی‌مانده (ریال)', summary.totalRemainingCost],
    ['درصد مصرف تعدادی', formatPercentFa(summary.qtyConsumedPercent)],
    ['درصد باقی‌مانده تعدادی', formatPercentFa(summary.qtyRemainingPercent)],
    ['درصد مصرف مالی', formatPercentFa(summary.costConsumedPercent)],
    ['درصد باقی‌مانده مالی', formatPercentFa(summary.costRemainingPercent)],
  ];
  if (summary.unitSummaries.length > 0) {
    kpiAoa.push([]);
    kpiAoa.push(['جمع‌بندی تعدادی به تفکیک واحد اندازه‌گیری', '']);
    summary.unitSummaries.forEach((u) => {
      kpiAoa.push([
        `واحد ${u.unit} (${toPersianDigits(u.itemsCount)} موضوع)`,
        `اولیه: ${u.initialQuantity} | مصرف: ${u.consumedQuantity} | مانده: ${u.remainingQuantity}`,
      ]);
    });
  }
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
      m.item.managementNote || (m.unitLabel ? `واحد: ${m.unitLabel}` : ''),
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
    summary.hasHeterogeneousUnits
      ? 'ترکیبی'
      : { t: 'n', f: `SUM(D${startRow}:D${endRow})`, v: summary.totalInitialQuantity },
    { t: 'n', f: `SUM(E${startRow}:E${endRow})`, v: summary.totalInitialCost },
    summary.hasHeterogeneousUnits
      ? '—'
      : {
          t: 'n',
          f: `IF(D${totalRow}>0,E${totalRow}/D${totalRow},0)`,
          v: summary.weightedAverageUnitCost ?? 0,
        },
    summary.hasHeterogeneousUnits
      ? 'ترکیبی'
      : { t: 'n', f: `SUM(G${startRow}:G${endRow})`, v: summary.totalConsumedQuantity },
    summary.hasHeterogeneousUnits
      ? 'ترکیبی'
      : { t: 'n', f: `SUM(H${startRow}:H${endRow})`, v: summary.totalRemainingQuantity },
    { t: 'n', f: `SUM(I${startRow}:I${endRow})`, v: summary.totalConsumedCost },
    { t: 'n', f: `SUM(J${startRow}:J${endRow})`, v: summary.totalRemainingCost },
    summary.hasHeterogeneousUnits
      ? 'جمع واحدهای ناهمگون انجام نشد'
      : 'قیمت واحد جمع کل: میانگین وزنی',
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

  // Append per-item work-order sheets referenced by Summary formulas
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
  context?: ProjectControlExportContext;
}): Promise<SaveFileOutcome> {
  const { project, summary, letterhead, scope, format, selectedMetric, context } = options;

  if ((scope === 'single-item' || scope === 'item-work-orders') && !selectedMetric) {
    return {
      ok: false,
      method: 'browser-download',
      filename: '',
      error: 'لطفاً ابتدا یک موضوع را انتخاب کنید.',
    };
  }

  const meta = REPORT_SCOPE_META.find((m) => m.scope === scope);
  const scopeSlug = meta
    ? meta.slug
    : scope === 'executive-summary'
      ? 'خلاصه-مدیریتی-مصرف'
      : scope === 'single-item'
        ? `گزارش-موضوع-${selectedMetric?.item.title || 'موضوع'}`
        : `دستورکارها-${selectedMetric?.item.title || 'موضوع'}`;

  const baseName = `${scopeSlug}-${project.code}-${todayJalaliFileStamp()}`;

  if (format === 'xlsx') {
    const wb = buildCostControlExcelWorkbook(project, summary, scope, selectedMetric, context);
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

  const payload = buildProjectControlExportPayload({
    project,
    summary,
    letterhead,
    scope,
    selectedMetric,
    context,
  });

  if (format === 'docx') {
    return exportToWordDocx(payload, baseName);
  }
  return exportToPdfFile(payload, baseName);
}
