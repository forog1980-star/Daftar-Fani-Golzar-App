import * as XLSX from 'xlsx';
import {
  ActionItem,
  DocumentItem,
  FormSubmission,
  LetterheadConfig,
  ProgressStatement,
  Project,
  ProjectStage,
  SignatureSnapshot,
} from '../../types';
import { ProjectFinancialLedger } from '../../utils/financialLedger';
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
  ProjectGeneratedStatement,
  ProjectMetaForCostControl,
  ProjectRelation,
  StageExtendedControl,
} from './types';
import {
  getGeneratedStatementEffectiveDate,
  isStatementSupervisorApproved,
} from './projectStatementsEngine';

export interface ProjectControlExportContext {
  fullProject?: Project;
  financial?: IntegratedFinancialBreakdown;
  financialLedger?: ProjectFinancialLedger;
  stages?: ProjectStage[];
  stageControls?: StageExtendedControl[];
  actions?: ActionItem[];
  documents?: DocumentItem[];
  statements?: ProgressStatement[];
  forms?: FormSubmission[];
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
    title: 'گزارش اعتبارات، کارکرد واقعی و صورت‌وضعیت',
    desc: 'تفکیک کامل اعتبار مصوب، تخصیص‌یافته، برآورد موضوعات، تعهد دستورکار، کارکرد واقعی و صورت‌وضعیت‌ها.',
    slug: 'گزارش-اعتبارات-و-کارکرد',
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

export const DOSSIER_REPORTS_CATALOG: Array<{
  scope: CostControlExportScope;
  title: string;
  desc: string;
  slug: string;
}> = [
  {
    scope: 'comprehensive-dossier',
    title: 'گزارش جامع پرونده پروژه',
    desc: 'مشخصات پایه، عوامل اجرایی، قرارداد و الحاقیه‌ها، دفتر کل مالی، مراحل اجرایی، موضوعات، دستورکارها، صورت‌وضعیت‌ها، مکاتبات و اقدامات.',
    slug: 'گزارش-جامع-پرونده',
  },
  ...REPORT_SCOPE_META,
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
    { label: 'تعهد اولیه دستورکارها', value: formatRialFaSigned(f.workOrderInitialTotal ?? f.committedAmount) },
    { label: 'کارکرد واقعی ثبت‌شده', value: formatRialFaSigned(f.executionRecordedTotal ?? f.workOrderActualCost) },
    { label: 'کارکرد تأییدشده فنی', value: formatRialFaSigned(f.executionApprovedTotal ?? f.workOrderActualCost) },
    { label: 'جمع صورت‌وضعیت ارائه‌شده', value: formatRialFaSigned(f.submittedStatementsAmount) },
    { label: 'جمع صورت‌وضعیت تأییدشده', value: formatRialFaSigned(f.approvedStatementsAmount) },
    { label: 'مانده بودجه قابل استفاده', value: formatRialFaSigned(f.usableRemainingCredit) },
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
      'نمودار دوناتی مصرف و مانده اعتبار موضوعات (ریال)',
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
      'مقدار اولیه موضوع',
      'اعتبار اولیه موضوع (ریال)',
      'بهای واحد اولیه (ریال)',
      'مقدار تخصیص‌یافته دستورکارها',
      'مانده مقدار موضوع',
      'مبلغ دستورکارهای تخصیص‌یافته (ریال)',
      'مانده اعتبار اولیه (ریال)',
      'توضیحات مدیریتی',
    ],
    rows,
    notes:
      scope === 'full-project' && summary.totalWorkOrdersCount > 0
        ? `مبلغ دستورکارهای تخصیص‌یافته صرفاً بر مبنای سهم یکتای هر موضوع محاسبه شده و مانده اعتبار برابر (اعتبار اولیه موضوع − مبلغ دستورکارهای تخصیص‌یافته) است. جزئیات ${toPersianDigits(summary.totalWorkOrdersCount)} دستورکار در شیت‌های مستقل Excel و گزارش فهرست دستورکارها موجود است.`
        : 'مبالغ به ریال و تاریخ‌ها به تقویم شمسی درج شده‌اند. مانده اعتبار برابر تفاضل اعتبار اولیه موضوع و هزینه واقعی تخصیص‌یافته است.',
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

  if (scope === 'comprehensive-dossier') {
    const fp = context?.fullProject;
    const finL = context?.financialLedger;
    const realStages = fp?.stages ?? stages;
    const amendments = fp?.contractAmendments ?? [];
    const forms = context?.forms ?? [];
    const uniqueWos = summary.allComputedWorkOrders ?? [];
    const summaryRows: Array<{ label: string; value: string }> = [
      { label: 'کد پروژه', value: project.code },
      { label: 'عنوان پروژه', value: project.title },
      { label: 'نوع و وضعیت', value: `${fp?.type || project.type || '—'} — ${fp?.status || project.status || '—'}` },
      { label: 'محل اجرا', value: fp?.location || project.location || '—' },
      { label: 'معاونت / حوزه متولی', value: fp?.responsibleDepartment || project.responsibleDepartment || '—' },
      { label: 'کارفرما / واحدهای مرتبط', value: `${fp?.client || '—'}${fp?.relatedUnits ? ` (${fp.relatedUnits})` : ''}` },
      { label: 'پیمانکار / نماینده', value: `${fp?.contractor || project.contractor || '—'}${fp?.contractorRepName ? ` · نماینده: ${fp.contractorRepName}` : ''}` },
      { label: 'ناظر / مشاور / مسئول پیگیری', value: `${fp?.supervisorName || project.supervisorName || '—'} / ${fp?.consultantName || '—'} / ${fp?.followUpOwner || '—'}` },
      { label: 'شماره و تاریخ قرارداد', value: `${fp?.contractNumber || '—'}${fp?.contractDate ? ` · ${formatJalaliDate(fp.contractDate)}` : ''}` },
      { label: 'مدت و تاریخ ابلاغ قرارداد', value: `${fp?.contractDuration || '—'}${fp?.notificationDate ? ` · ابلاغ ${formatJalaliDate(fp.notificationDate)}` : ''}` },
      {
        label: 'دستور ابلاغ مدیرعامل',
        value: fp?.ceoOrderNumber
          ? `${fp.ceoOrderNumber}${fp.ceoOrderDate ? ` (${formatJalaliDate(fp.ceoOrderDate)})` : ''}`
          : '—',
      },
    ];
    if (finL) {
      summaryRows.push(
        { label: 'مبلغ اولیه قرارداد', value: formatRialFaSigned(finL.contractSummary.initialContractAmount) },
        { label: 'جمع الحاقیه‌های مصوب', value: formatRialFaSigned(finL.contractSummary.approvedAmendmentsAmount) },
        { label: 'مبلغ اصلاح‌شده قرارداد', value: formatRialFaSigned(finL.contractSummary.modifiedContractAmount) },
        { label: 'سقف مجاز قرارداد', value: formatRialFaSigned(finL.contractSummary.authorizedCeilingAmount) },
        { label: 'اعتبار مصوب / تخصیص‌یافته', value: `${formatRialFaSigned(finL.approvedCredit)} / ${formatRialFaSigned(finL.allocatedCredit)}` },
        { label: 'صورت‌وضعیت تأییدشده', value: formatRialFaSigned(finL.approvedPayableTotal) },
        { label: 'مانده اعتبار قابل استفاده', value: formatRialFaSigned(finL.usableRemainingCredit) }
      );
    }
    const narrative: string[] = [
      `گزارش جامع پرونده پروژه «${project.title}» (کد ${project.code}) بر پایه اطلاعات واقعی و ثبت‌شده سامانه در تاریخ ${formatJalaliDate(todayIsoDate())} تهیه شده است.`,
      `این پرونده شامل ${toPersianDigits(realStages.length)} مرحله اجرایی، ${toPersianDigits(amendments.length)} الحاقیه قرارداد، ${toPersianDigits(summary.activeItemsCount)} موضوع فعال، ${toPersianDigits(uniqueWos.length)} دستورکار یکتا، ${toPersianDigits(finL?.statementLedgers.length ?? context?.statements?.length ?? 0)} صورت‌وضعیت، ${toPersianDigits(forms.length)} فرم/صورت‌جلسه، ${toPersianDigits(docs.length)} مکاتبه و سند و ${toPersianDigits(actions.length)} اقدام و پیگیری است.`,
    ];
    if (finL?.creditOverrunWarning) {
      narrative.push('هشدار: تعهدات یا صورت‌وضعیت‌های تأییدشده از سقف اعتبار مصوب/تخصیص فراتر رفته است.');
    }
    const notesParts: string[] = [];
    if (fp?.description) notesParts.push(fp.description);
    notesParts.push('مبالغ به ریال و تاریخ‌ها به تقویم شمسی درج شده‌اند. ارقام بر اساس ثبت کارکرد دفتر فنی و بدون دوباره‌شماری ارائه گردیده‌اند.');

    return {
      title: `گزارش جامع پرونده پروژه — ${project.title}`,
      subtitle: `کد پروژه: ${project.code}${fp?.type ? ` · ${fp.type}` : ''}${fp?.status ? ` (${fp.status})` : ''}`,
      documentNumber: project.code,
      date: todayIsoDate(),
      letterhead: { ...letterhead, showDateAndNumber: true },
      narrativeParagraphs: narrative,
      summaryRows,
      headers: ['ردیف', 'مرحله اجرایی', 'وضعیت', 'درصد پیشرفت', 'تاریخ اتمام', 'توضیحات'],
      rows:
        realStages.length > 0
          ? realStages.map((s, idx) => [
              toPersianDigits(idx + 1),
              s.enabled === false ? `${s.title} (غیرفعال)` : s.title,
              s.status,
              s.progressPercent !== undefined ? `${toPersianDigits(s.progressPercent)}٪` : '—',
              s.completedDate ? formatJalaliDate(s.completedDate) : '—',
              s.notes || '—',
            ])
          : [['—', 'مرحله‌ای برای این پرونده ثبت نشده است', '—', '—', '—', '—']],
      notes: notesParts.join(' | '),
    };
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
      title: `گزارش اعتبارات، کارکرد واقعی و صورت‌وضعیت — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      narrativeParagraphs: [
        'این گزارش بر مبنای تفکیک اصولی شاخص‌های دفتر فنی تهیه شده است و اعتبار مصوب، تخصیص‌یافته، تعهد اولیه دستورکارها، کارکرد واقعی و صورت‌وضعیت‌ها را جداگانه نمایش می‌دهد.',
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
    const topicTitleMap = new Map(summary.itemMetrics.map((m) => [m.item.id, m.item.title]));
    const uniqueWos =
      summary.allComputedWorkOrders ??
      summary.itemMetrics.flatMap((m) => m.workOrders);
    const allRows: string[][] = uniqueWos.map((wo) => {
      const linkedIds = Array.from(
        new Set([...(wo.linkedItemIds ?? []), ...(wo.itemId ? [wo.itemId] : [])].filter(Boolean))
      );
      const topicLabels = linkedIds
        .map((id) => topicTitleMap.get(id))
        .filter(Boolean)
        .join('، ');
      const stageIds = Array.from(
        new Set([...(wo.linkedStageIds ?? []), ...(wo.linkedStageId ? [wo.linkedStageId] : [])].filter(Boolean))
      );
      const docIds = Array.from(
        new Set([...(wo.linkedDocumentIds ?? []), ...(wo.linkedDocumentId ? [wo.linkedDocumentId] : [])].filter(Boolean))
      );
      return [
        topicLabels || 'مستقل (بدون موضوع)',
        wo.internalNumber ? `${wo.internalNumber} / ${wo.letterNumber || '—'}` : wo.letterNumber || '—',
        formatJalaliDate(wo.orderDate),
        `${formatNumberFaSigned(wo.quantity, 2)} ${wo.unit || ''}`.trim(),
        formatNumberFaSigned(Math.round(wo.unitCost), 0),
        formatNumberFaSigned(Math.round(wo.totalCost), 0),
        wo.status || 'باز',
        stageIds.map((id) => stageTitleMap.get(id)).filter(Boolean).join('، ') || '—',
        docIds.map((id) => docLabelMap.get(id)).filter(Boolean).join('، ') || '—',
        wo.title || wo.occasion || '—',
      ];
    });
    const totalUniqueCost =
      summary.totalUniqueWorkOrdersCost ?? summary.totalConsumedCost;
    return {
      title: `فهرست کامل دستورکارهای پروژه — ${project.title}`,
      subtitle: baseSubtitle,
      documentNumber: docNum,
      date: todayIsoDate(),
      letterhead,
      summaryRows: [
        { label: 'پروژه', value: `${project.code} — ${project.title}` },
        { label: 'تعداد کل دستورکارها (یکتا)', value: toPersianDigits(summary.totalWorkOrdersCount) },
        {
          label: 'تعداد دستورکارهای مستقل (بدون موضوع)',
          value: toPersianDigits(summary.standaloneWorkOrdersCount ?? 0),
        },
        { label: 'جمع کل هزینه دستورکارهای غیرلغو (یکتا)', value: formatRialFaSigned(totalUniqueCost) },
      ],
      headers: [
        'موضوعات مرتبط',
        'شماره داخلی / نامه',
        'تاریخ',
        'مقدار',
        'هزینه واحد (ریال)',
        'جمع (ریال)',
        'وضعیت',
        'مراحل مرتبط',
        'مکاتبات مرتبط',
        'عنوان / مناسبت',
      ],
      rows:
        allRows.length > 0
          ? allRows
          : [['دستورکاری ثبت نشده است', '—', '—', '—', '۰', '۰', '—', '—', '—', '—']],
      notes: 'هر دستورکار دقیقاً یک‌بار شمارش و جمع زده شده است (جلوگیری از دوباره‌شماری).',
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

  // Comprehensive dossier multi-sheet RTL workbook (strictly this dossier's real data!)
  if (scope === 'comprehensive-dossier') {
    const fp = context?.fullProject;
    const finL = context?.financialLedger;
    const realStages = fp?.stages ?? context?.stages ?? [];
    const amendments = fp?.contractAmendments ?? [];
    const stLedgers = finL?.statementLedgers ?? [];
    const forms = context?.forms ?? [];
    const docs = context?.documents ?? [];
    const actions = context?.actions ?? [];
    const uniqueWos = summary.allComputedWorkOrders ?? [];
    const topicTitleMap = new Map(summary.itemMetrics.map((m) => [m.item.id, m.item.title]));
    const stageTitleMap = getStageTitleMap(realStages);
    const dummyLh: LetterheadConfig = {
      organizationName: 'اداره گلزار شهدا',
      unitName: 'دفتر فنی و عمرانی',
      subtitle: '',
      showDateAndNumber: true,
      showSignaturesFooter: true,
    };
    const basePayload = buildProjectControlExportPayload({
      project,
      summary,
      letterhead: dummyLh,
      scope: 'comprehensive-dossier',
      context,
    });
    appendSimplePayloadSheet('مشخصات و مراحل', basePayload);

    if (amendments.length > 0) {
      const amAoa: Array<Array<string | number>> = [
        ['الحاقیه‌ها و تغییرات قرارداد'],
        ['ردیف', 'شماره الحاقیه', 'عنوان', 'نوع', 'تاریخ', 'تغییر مبلغ (ریال)', 'تمدید (روز)', 'وضعیت تصویب', 'توضیحات'],
        ...amendments.map((am, i) => [
          i + 1,
          am.amendmentNumber || '—',
          am.title,
          am.type,
          am.date ? formatJalaliDate(am.date) : '—',
          Number(am.amountChange || 0),
          Number(am.timeExtensionDays || 0),
          am.approved ? 'مصوب' : 'در انتظار تصویب',
          am.reason || am.basisDocument || '—',
        ]),
      ];
      const amWs = XLSX.utils.aoa_to_sheet(amAoa);
      amWs['!views'] = [{ rightToLeft: true }];
      amWs['!cols'] = [{ wch: 7 }, { wch: 16 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 12 }, { wch: 16 }, { wch: 28 }];
      XLSX.utils.book_append_sheet(wb, amWs, makeUniqueSheetName('الحاقیه‌های قرارداد', usedNames, 2));
    }

    if (summary.itemMetrics.length > 0) {
      const tAoa: Array<Array<string | number>> = [
        ['موضوعات و فعالیت‌های پروژه'],
        ['ردیف', 'عنوان موضوع', 'شیوه پایش', 'واحد', 'پیشرفت اجرایی', 'اعتبار اولیه (ریال)', 'هزینه واقعی (ریال)', 'مانده (ریال)', 'وضعیت'],
        ...summary.itemMetrics.map((m, i) => [
          i + 1,
          m.item.title,
          getTrackingModeLabel(m.trackingMode),
          m.unitLabel,
          `${m.executionProgress}٪`,
          m.initialTotalCost,
          m.consumedTotalCost,
          m.remainingTotalCost,
          m.statusLabel,
        ]),
      ];
      const tWs = XLSX.utils.aoa_to_sheet(tAoa);
      tWs['!views'] = [{ rightToLeft: true }];
      tWs['!cols'] = [{ wch: 7 }, { wch: 28 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 14 }];
      XLSX.utils.book_append_sheet(wb, tWs, makeUniqueSheetName('موضوعات و فعالیت‌ها', usedNames, 3));
    }

    if (uniqueWos.length > 0) {
      const wAoa: Array<Array<string | number>> = [
        ['دستورکارهای پروژه (یکتا)'],
        ['ردیف', 'شماره داخلی', 'شماره نامه', 'تاریخ', 'موضوعات مرتبط', 'مقدار', 'هزینه واحد (ریال)', 'مبلغ کل (ریال)', 'وضعیت', 'مراحل مرتبط', 'عنوان / مناسبت'],
        ...uniqueWos.map((wo, i) => {
          const tIds = Array.from(new Set([...(wo.linkedItemIds ?? []), ...(wo.itemId ? [wo.itemId] : [])].filter(Boolean)));
          const sIds = Array.from(new Set([...(wo.linkedStageIds ?? []), ...(wo.linkedStageId ? [wo.linkedStageId] : [])].filter(Boolean)));
          return [
            i + 1,
            wo.internalNumber || '—',
            wo.letterNumber || '—',
            wo.orderDate ? formatJalaliDate(wo.orderDate) : '—',
            tIds.map((id) => topicTitleMap.get(id)).filter(Boolean).join('، ') || 'مستقل (بدون موضوع)',
            Number(wo.quantity || 0),
            Number(wo.unitCost || 0),
            wo.totalCost,
            wo.status || 'باز',
            sIds.map((id) => stageTitleMap.get(id)).filter(Boolean).join('، ') || '—',
            wo.title || wo.occasion || '—',
          ];
        }),
      ];
      const wWs = XLSX.utils.aoa_to_sheet(wAoa);
      wWs['!views'] = [{ rightToLeft: true }];
      wWs['!cols'] = [{ wch: 7 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 24 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 14 }, { wch: 22 }, { wch: 26 }];
      XLSX.utils.book_append_sheet(wb, wWs, makeUniqueSheetName('دستورکارها', usedNames, 4));
    }

    if (stLedgers.length > 0 || forms.length > 0) {
      const sAoa: Array<Array<string | number>> = [
        ['صورت‌وضعیت‌ها و فرم‌های رسمی پروژه'],
        ['نوع', 'شماره', 'عنوان / نوع صورت‌وضعیت', 'تاریخ', 'مبلغ تجمیعی / دوره (ریال)', 'وضعیت'],
        ...stLedgers.map((entry) => [
          'صورت‌وضعیت قدیمی',
          entry.statement.statementNumber,
          entry.statement.statementType,
          entry.statement.receiptDate ? formatJalaliDate(entry.statement.receiptDate) : '—',
          entry.netPayableAmount,
          entry.statement.status,
        ]),
        ...forms.map((f) => [
          'فرم / صورت‌جلسه',
          f.submissionNumber,
          f.templateTitle,
          f.submissionDate ? formatJalaliDate(f.submissionDate) : '—',
          '',
          f.status,
        ]),
      ];
      const sWs = XLSX.utils.aoa_to_sheet(sAoa);
      sWs['!views'] = [{ rightToLeft: true }];
      sWs['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 28 }, { wch: 14 }, { wch: 22 }, { wch: 18 }];
      XLSX.utils.book_append_sheet(wb, sWs, makeUniqueSheetName('صورت‌وضعیت و فرم‌ها', usedNames, 5));
    }

    if (docs.length > 0) {
      const dAoa: Array<Array<string | number>> = [
        ['مکاتبات و مستندات پرونده'],
        ['ردیف', 'نوع سند', 'شماره نامه', 'تاریخ', 'موضوع', 'فرستنده / گیرنده', 'وضعیت'],
        ...docs.map((d, i) => [
          i + 1,
          d.category,
          d.documentNumber || d.systemDocumentNumber || '—',
          d.date ? formatJalaliDate(d.date) : '—',
          d.subject,
          d.senderOrReceiver || '—',
          d.status,
        ]),
      ];
      const dWs = XLSX.utils.aoa_to_sheet(dAoa);
      dWs['!views'] = [{ rightToLeft: true }];
      dWs['!cols'] = [{ wch: 7 }, { wch: 16 }, { wch: 18 }, { wch: 14 }, { wch: 30 }, { wch: 22 }, { wch: 16 }];
      XLSX.utils.book_append_sheet(wb, dWs, makeUniqueSheetName('مکاتبات و اسناد', usedNames, 6));
    }

    if (actions.length > 0) {
      const aAoa: Array<Array<string | number>> = [
        ['اقدامات و پیگیری‌ها'],
        ['ردیف', 'عنوان اقدام', 'اولویت', 'وضعیت', 'مهلت', 'نتیجه پیگیری'],
        ...actions.map((a, i) => [
          i + 1,
          a.title,
          a.priority,
          a.status,
          a.dueDate ? formatJalaliDate(a.dueDate) : '—',
          a.followUpResult || '—',
        ]),
      ];
      const aWs = XLSX.utils.aoa_to_sheet(aAoa);
      aWs['!views'] = [{ rightToLeft: true }];
      aWs['!cols'] = [{ wch: 7 }, { wch: 28 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, aWs, makeUniqueSheetName('اقدامات و پیگیری‌ها', usedNames, 7));
    }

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

    // For executive-integrated, also attach technical office budget & work metrics sheet!
    if (scope === 'executive-integrated' && context?.financial) {
      const f = context.financial;
      const finAoa: Array<Array<string | number>> = [
        ['شاخص‌های تفکیک‌شده اعتبارات و کارکرد دفتر فنی (ریال)'],
        ['شاخص', 'مبلغ (ریال)'],
        ['اعتبار مصوب', f.approvedCredit],
        ['اعتبار تخصیص‌یافته', f.allocatedCredit],
        ['اعتبار برآوردی موضوعات', f.estimatedTopicsCredit],
        ['تعهد اولیه دستورکارها', f.workOrderInitialTotal ?? f.committedAmount],
        ['کارکرد واقعی ثبت‌شده', f.executionRecordedTotal ?? f.workOrderActualCost],
        ['کارکرد تأییدشده فنی', f.executionApprovedTotal ?? f.workOrderActualCost],
        ['جمع صورت‌وضعیت ارائه‌شده', f.submittedStatementsAmount],
        ['جمع صورت‌وضعیت تأییدشده', f.approvedStatementsAmount],
        ['مانده قابل استفاده', f.usableRemainingCredit],
      ];
      const fws = XLSX.utils.aoa_to_sheet(finAoa);
      fws['!views'] = [{ rightToLeft: true }];
      fws['!cols'] = [{ wch: 32 }, { wch: 24 }];
      XLSX.utils.book_append_sheet(wb, fws, makeUniqueSheetName('شاخص‌های دفتر فنی', usedNames, 2));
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

  const meta = DOSSIER_REPORTS_CATALOG.find((m) => m.scope === scope);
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

// ==================== GENERATED PROJECT STATEMENT REAL EXPORTS (PACKET 2) ====================

export function buildGeneratedProjectStatementExportPayload(options: {
  statement: ProjectGeneratedStatement;
  letterhead: LetterheadConfig;
}): ExportTablePayload {
  const { statement, letterhead } = options;
  const approved = isStatementSupervisorApproved(statement);
  const isCancelled = statement.status === 'لغوشده';

  const watermarkBanner = isCancelled
    ? `وضعیت سند: لغوشده (فاقد اعتبار رسمی) — دلیل لغو: ${statement.cancellation?.reason || 'ثبت‌نشده'}`
    : !approved
      ? 'پیش‌نویس — در انتظار تأیید نهایی ناظر (این نسخه صرفاً جهت بررسی فنی و کنترل پیش‌نویس تهیه شده و مجوز صدور/ارسال رسمی ندارد)'
      : `تأیید نهایی ناظر: ${statement.supervisorApproval?.approvedBy || statement.supervisorName} (${statement.supervisorApproval?.approvedAt ? formatJalaliDate(statement.supervisorApproval.approvedAt.slice(0, 10)) : 'ثبت‌شده'})`;

  const narrativeParagraphs: string[] = [
    watermarkBanner,
    `این صورت‌وضعیت از ${toPersianDigits(statement.includedReportIds.length)} مرحله کارکرد «تأیید فنی» در ${toPersianDigits(statement.workOrderLines.length)} دستورکار به‌صورت خودکار و بدون ورود تکراری اطلاعات تولید شده است.`,
  ];

  if (statement.unapprovedReportsExcludedCount > 0) {
    narrativeParagraphs.push(
      `هشدار مراحل بررسی‌نشده: ${toPersianDigits(statement.unapprovedReportsExcludedCount)} مرحله کارکرد غیرتأییدشده (${statement.excludedUnapprovedReportNumbers.join('، ')}) طبق قواعد کنترل فنی از محاسبه این صورت‌وضعیت کنار گذاشته شده است.`
    );
  }

  if (statement.missingFields.length > 0) {
    narrativeParagraphs.push(
      `نواقص اطلاعاتی پرونده: ${statement.missingFields.map((m) => `${m.label} (${m.message})`).join(' | ')}`
    );
  }

  const periodRangeText =
    statement.periodStart || statement.periodEnd
      ? `${statement.periodStart ? formatJalaliDate(statement.periodStart) : 'ثبت‌نشده'} تا ${statement.periodEnd ? formatJalaliDate(statement.periodEnd) : 'ثبت‌نشده'}`
      : 'ثبت‌نشده';

  const summaryRows: Array<{ label: string; value: string }> = [
    { label: 'کد و عنوان پروژه', value: `${statement.projectSnapshot.code} — ${statement.projectSnapshot.title}` },
    { label: 'شماره صورت‌وضعیت و وضعیت', value: `${statement.statementNumber} (${statement.status})` },
    { label: 'شماره قرارداد', value: statement.contractNumber || 'ثبت‌نشده' },
    { label: 'پیمانکار / مجری', value: statement.contractorName || 'ثبت‌نشده' },
    { label: 'ناظر پروژه', value: statement.supervisorName || 'ثبت‌نشده' },
    { label: 'محل اجرا / کارفرما', value: `${statement.projectSnapshot.location} — ${statement.projectSnapshot.client}` },
    { label: 'دوره صورت‌وضعیت و بازه زمانی', value: `${statement.periodLabel} (${periodRangeText})` },
    { label: 'بودجه مصوب / تخصیص‌یافته پروژه', value: `${formatRialFaSigned(statement.projectSnapshot.approvedBudgetRial)} / ${formatRialFaSigned(statement.projectSnapshot.allocatedBudgetRial)}` },
    { label: 'جمع دوره قبل (ریال)', value: formatRialFaSigned(statement.previousCumulativeAmountRial) },
    { label: 'جمع کارکرد دوره فعلی (ریال)', value: formatRialFaSigned(statement.currentPeriodAmountRial) },
    { label: 'جمع تجمیعی تا این صورت‌وضعیت (ریال)', value: formatRialFaSigned(statement.cumulativeAmountRial) },
    { label: 'مانده بودجه پروژه (ریال)', value: formatRialFaSigned(statement.remainingBudgetRial) },
    { label: 'جمع هزینه واقعی کل پروژه (یکتا و مؤثر بر بودجه)', value: formatRialFaSigned(statement.projectExpenseDocsTotalRial ?? statement.expenseDocsTotalRial) },
    ...(typeof statement.standaloneProjectExpenseTotalRial === 'number' && statement.standaloneProjectExpenseTotalRial > 0
      ? [{ label: 'اسناد هزینه مستقل سطح پروژه (خارج از ارجاعات این دوره)', value: formatRialFaSigned(statement.standaloneProjectExpenseTotalRial) }]
      : []),
    { label: 'اسناد هزینه و مدارک ارجاع‌شده در این صورت‌وضعیت (مرجع)', value: `${toPersianDigits(statement.documentRefs.length)} مدرک · جمع ارجاعات هزینه: ${formatRialFaSigned(statement.expenseDocsTotalRial)}` },
  ];

  if (statement.expenseDocsAllocationNote) {
    summaryRows.push({ label: 'توضیح تفکیک دامنه اسناد هزینه', value: statement.expenseDocsAllocationNote });
  }

  const manualReviewWarningText =
    (statement.manualReviewDocsCount ?? 0) > 0 || (statement.statementManualReviewDocsCount ?? 0) > 0
      ? `هشدار بررسی دستی: ${toPersianDigits(statement.manualReviewDocsCount ?? 0)} سند در کل پروژه (${toPersianDigits(statement.statementManualReviewDocsCount ?? statement.manualReviewDocsCount ?? 0)} مورد در ارجاعات همین صورت‌وضعیت) نیازمند بررسی دستی است${(statement.potentialDuplicatesCount ?? 0) > 0 ? ` (${toPersianDigits(statement.potentialDuplicatesCount ?? 0)} مورد احتمال تکراری بودن با شناسه متفاوت در کل پروژه)` : ''}. هیچ سندی خودکار حذف یا از جمع هزینه‌ها خارج نشده است.`
      : '';
  if (manualReviewWarningText) {
    summaryRows.push({ label: 'وضعیت بررسی دستی اسناد هزینه', value: manualReviewWarningText });
  }

  if (statement.issuanceMetadata) {
    summaryRows.push({
      label: 'مشخصات صدور رسمی',
      value: `شماره ${statement.issuanceMetadata.statementNumber} · تاریخ ${formatJalaliDate(statement.issuanceMetadata.issuedDate)} · صادرکننده: ${statement.issuanceMetadata.issuedBy}`,
    });
  }
  if (statement.sendMetadata) {
    summaryRows.push({
      label: 'مشخصات ارسال اداری',
      value: `تاریخ ${formatJalaliDate(statement.sendMetadata.sentDate)} · نامه دبیرخانه: ${statement.sendMetadata.secretariatLetterNumber} · گیرنده: ${statement.sendMetadata.recipientOrDestination}`,
    });
  }

  const headers = [
    'ردیف',
    'شماره دستورکار',
    'موضوع / شرح دستورکار',
    'واحد',
    'مقدار اولیه',
    'مقدار قبلی',
    'مقدار این دوره',
    'مقدار تجمیعی',
    'نرخ واحد (ریال)',
    'مبلغ این دوره (ریال)',
    'مبلغ تجمیعی (ریال)',
    'مراحل مبنا',
  ];

  const rows: string[][] =
    statement.workOrderLines.length > 0
      ? statement.workOrderLines.map((line, idx) => [
          toPersianDigits(idx + 1),
          line.workOrderNumber,
          `${line.topicTitle} — ${line.workOrderTitle}`,
          line.unit,
          formatNumberFaSigned(line.initialQuantity, 2),
          formatNumberFaSigned(line.previousPeriodQuantity, 2),
          formatNumberFaSigned(line.currentPeriodQuantity, 2),
          formatNumberFaSigned(line.cumulativeQuantity, 2),
          formatNumberFaSigned(Math.round(line.unitCost), 0),
          formatNumberFaSigned(Math.round(line.currentPeriodAmount), 0),
          formatNumberFaSigned(Math.round(line.cumulativeAmount), 0),
          line.stageReportNumbers.join('، ') || '—',
        ])
      : [['—', '—', 'سطر کارکردی ثبت نشده است', '—', '۰', '۰', '۰', '۰', '۰', '۰', '۰', '—']];

  rows.push([
    '',
    'جمع کل',
    `${toPersianDigits(statement.workOrderLines.length)} دستورکار`,
    '',
    '',
    '',
    '',
    '',
    '—',
    formatNumberFaSigned(Math.round(statement.currentPeriodAmountRial), 0),
    formatNumberFaSigned(Math.round(statement.cumulativeAmountRial), 0),
    `${toPersianDigits(statement.includedReportIds.length)} مرحله تأیید فنی`,
  ]);

  const docRefsSummary =
    statement.documentRefs.length > 0
      ? `مدارک مستند: ${statement.documentRefs
          .slice(0, 8)
          .map(
            (d) =>
              `${d.kind} «${d.title}»${d.documentNumber && d.documentNumber !== 'ثبت‌نشده' ? ` (${d.documentNumber})` : ''}`
          )
          .join(' | ')}${statement.documentRefs.length > 8 ? ` و ${toPersianDigits(statement.documentRefs.length - 8)} مورد دیگر` : ''}`
      : 'مدارک پیوست / سند هزینه ثبت‌نشده است.';

  const signatures: SignatureSnapshot[] = [
    {
      id: `sig-tech-office-${statement.id}`,
      snapshotFullName: statement.issuanceMetadata?.issuedBy || 'دفتر فنی پروژه',
      snapshotRoleTitle: 'تهیه و کنترل فنی صورت‌وضعیت',
      isSignedConfirmed: true,
      signedDate: getGeneratedStatementEffectiveDate(statement),
      comment: `تولید از ${toPersianDigits(statement.includedReportIds.length)} مرحله تأیید فنی`,
    },
    {
      id: `sig-supervisor-${statement.id}`,
      snapshotFullName:
        statement.supervisorApproval?.approvedBy ||
        (statement.supervisorName !== 'ثبت‌نشده' ? statement.supervisorName : 'ناظر پروژه (ثبت‌نشده)'),
      snapshotRoleTitle: 'ناظر مقیم / تأیید نهایی ناظر',
      isSignedConfirmed: Boolean(approved && statement.supervisorApproval),
      signedDate: statement.supervisorApproval?.approvedAt
        ? statement.supervisorApproval.approvedAt.slice(0, 10)
        : undefined,
      comment:
        statement.supervisorApproval?.note ||
        (approved ? 'تأیید نهایی ناظر ثبت شد' : 'پیش‌نویس — در انتظار تأیید نهایی ناظر'),
    },
  ];

  return {
    title: !approved
      ? `[پیش‌نویس] ${statement.title} — ${statement.projectSnapshot.title}`
      : `${statement.title} — ${statement.projectSnapshot.title}`,
    subtitle: `${watermarkBanner} | پروژه: ${statement.projectSnapshot.code} · پیمانکار: ${statement.contractorName}`,
    documentNumber: statement.statementNumber,
    date: getGeneratedStatementEffectiveDate(statement),
    letterhead: { ...letterhead, showDateAndNumber: true, showSignaturesFooter: true },
    narrativeParagraphs,
    summaryRows,
    headers,
    rows,
    notes: `${docRefsSummary}${manualReviewWarningText ? ` | ${manualReviewWarningText}` : ''} | توجه: صدور یا ارسال صورت‌وضعیت تجمیع رسمی اطلاعات دفتر فنی است و مجدداً هزینه یا کارکرد پروژه را افزایش نمی‌دهد.`,
    signatures,
  };
}

export function buildGeneratedProjectStatementExcelWorkbook(
  statement: ProjectGeneratedStatement
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const used = new Set<string>();
  const approved = isStatementSupervisorApproved(statement);

  // Sheet 1: Summary
  const sumAoa: Array<Array<string | number | { t: 'n'; f: string; v: number }>> = [
    [
      !approved
        ? `پیش‌نویس صورت‌وضعیت — در انتظار تأیید نهایی ناظر (${statement.statementNumber})`
        : `صورت‌وضعیت رسمی پروژه (${statement.statementNumber})`,
    ],
    [`پروژه: ${statement.projectSnapshot.code} — ${statement.projectSnapshot.title}`],
    ['عنوان مشخصه', 'مقدار'],
    ['وضعیت صورت‌وضعیت', statement.status],
    ['شماره صورت‌وضعیت', statement.statementNumber],
    ['دوره و بازه زمانی', `${statement.periodLabel} (${statement.periodStart ? formatJalaliDate(statement.periodStart) : 'ثبت‌نشده'} تا ${statement.periodEnd ? formatJalaliDate(statement.periodEnd) : 'ثبت‌نشده'})`],
    ['شماره قرارداد', statement.contractNumber || 'ثبت‌نشده'],
    ['پیمانکار / مجری', statement.contractorName || 'ثبت‌نشده'],
    ['ناظر پروژه', statement.supervisorName || 'ثبت‌نشده'],
    ['بودجه مصوب پروژه (ریال)', statement.projectSnapshot.approvedBudgetRial],
    ['جمع دوره قبل (ریال)', statement.previousCumulativeAmountRial],
    ['مبلغ کارکرد این دوره (ریال)', statement.currentPeriodAmountRial],
    ['جمع تجمیعی تا این صورت‌وضعیت (ریال)', statement.cumulativeAmountRial],
    ['مانده بودجه پروژه (ریال)', statement.remainingBudgetRial],
    ['جمع هزینه واقعی کل پروژه (یکتا و مؤثر بر بودجه - ریال)', statement.projectExpenseDocsTotalRial ?? statement.expenseDocsTotalRial],
    ['اسناد هزینه مستقل سطح پروژه (ریال)', statement.standaloneProjectExpenseTotalRial ?? 0],
    ['جمع اسناد هزینه ارجاع‌شده در این صورت‌وضعیت (مرجع - غیرتجمیعی بین دوره‌ها - ریال)', statement.expenseDocsTotalRial],
    ['اسناد سطح دستورکار بدون اتصال به مرحله خاص (تخصیص مشترک)', statement.ambiguousAllocationDocsCount ?? 0],
    ['تعداد مراحل تأیید فنی مشمول', statement.includedReportIds.length],
    ['تعداد مراحل غیرتأییدشده کنارگذاشته‌شده', statement.unapprovedReportsExcludedCount],
    ['اسناد هزینه نیازمند بررسی دستی (کل پروژه)', statement.manualReviewDocsCount ?? 0],
    ['اسناد هزینه نیازمند بررسی دستی (این صورت‌وضعیت)', statement.statementManualReviewDocsCount ?? statement.manualReviewDocsCount ?? 0],
    ['موارد احتمال تکراری بودن با شناسه متفاوت (کل پروژه)', statement.potentialDuplicatesCount ?? 0],
    ['موارد احتمال تکراری بودن با شناسه متفاوت (این صورت‌وضعیت)', statement.statementPotentialDuplicatesCount ?? statement.potentialDuplicatesCount ?? 0],
  ];
  const wsSum = XLSX.utils.aoa_to_sheet(sumAoa);
  wsSum['!views'] = [{ rightToLeft: true }];
  wsSum['!cols'] = [{ wch: 36 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsSum, makeUniqueSheetName('خلاصه صورت‌وضعیت', used, 1));

  // Sheet 2: Work Order Lines with live formulas
  const woAoa: Array<Array<string | number | { t: 'n'; f: string; v: number }>> = [
    [`جدول ریز دستورکارها و کارکرد — ${statement.statementNumber}`],
    [
      'ردیف',
      'شماره دستورکار',
      'موضوع / شرح کار',
      'واحد',
      'مقدار اولیه',
      'مقدار دوره قبل',
      'مقدار این دوره',
      'مقدار تجمیعی',
      'مانده دستورکار',
      'نرخ واحد (ریال)',
      'مبلغ دوره قبل (ریال)',
      'مبلغ این دوره (ریال)',
      'مبلغ تجمیعی (ریال)',
      'شماره مراحل مبنا',
    ],
  ];
  const startRow = 3;
  statement.workOrderLines.forEach((line, idx) => {
    const r = startRow + idx;
    woAoa.push([
      idx + 1,
      line.workOrderNumber,
      `${line.topicTitle} — ${line.workOrderTitle}`,
      line.unit,
      line.initialQuantity,
      line.previousPeriodQuantity,
      line.currentPeriodQuantity,
      { t: 'n', f: `F${r}+G${r}`, v: line.cumulativeQuantity },
      line.remainingQuantity,
      line.unitCost,
      line.previousPeriodAmount,
      { t: 'n', f: `G${r}*J${r}`, v: line.currentPeriodAmount },
      { t: 'n', f: `K${r}+L${r}`, v: line.cumulativeAmount },
      line.stageReportNumbers.join('، '),
    ]);
  });
  const endRow = Math.max(startRow, startRow + statement.workOrderLines.length - 1);
  woAoa.push([
    '',
    'جمع کل',
    `${statement.workOrderLines.length} دستورکار`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    { t: 'n', f: `SUM(K${startRow}:K${endRow})`, v: statement.previousCumulativeAmountRial },
    { t: 'n', f: `SUM(L${startRow}:L${endRow})`, v: statement.currentPeriodAmountRial },
    { t: 'n', f: `SUM(M${startRow}:M${endRow})`, v: statement.cumulativeAmountRial },
    '',
  ]);
  const wsWo = XLSX.utils.aoa_to_sheet(woAoa);
  wsWo['!views'] = [{ rightToLeft: true }];
  wsWo['!cols'] = [
    { wch: 7 },
    { wch: 18 },
    { wch: 28 },
    { wch: 10 },
    { wch: 13 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsWo, makeUniqueSheetName('جدول دستورکارها', used, 2));

  // Sheet 3: Documents & Attachments
  const docAoa: Array<Array<string | number>> = [
    ['مستندات، گزارش‌های اجرا و اسناد هزینه مرتبط'],
    ['ردیف', 'نوع مدرک', 'شماره مدرک', 'عنوان', 'تاریخ', 'دستورکار / مرحله', 'مبلغ (ریال)'],
    ...(statement.documentRefs.length > 0
      ? statement.documentRefs.map((d, idx) => [
          idx + 1,
          d.kind,
          d.documentNumber || 'ثبت‌نشده',
          d.title,
          d.documentDate ? formatJalaliDate(d.documentDate) : 'ثبت‌نشده',
          `${d.workOrderNumber || '—'} / ${d.stageReportNumber || '—'}`,
          d.amountRial ?? '',
        ])
      : [['—', '—', '—', 'مدرک پیوست یا سند هزینه ثبت نشده است', '—', '—', '']]),
  ];
  const wsDocs = XLSX.utils.aoa_to_sheet(docAoa);
  wsDocs['!views'] = [{ rightToLeft: true }];
  wsDocs['!cols'] = [{ wch: 7 }, { wch: 14 }, { wch: 18 }, { wch: 30 }, { wch: 14 }, { wch: 22 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, wsDocs, makeUniqueSheetName('مدارک و مستندات', used, 3));

  // Sheet 4: Audit History & Missing Diagnostics
  const auditAoa: Array<Array<string | number>> = [
    ['نواقص اطلاعاتی و سابقه تغییرات صورت‌وضعیت'],
    ['نوع ردیف', 'زمان / فیلد', 'اقدام‌کننده / برچسب', 'جزئیات'],
    ...statement.missingFields.map((m) => ['کمبود اطلاعات پرونده', m.label, 'ثبت‌نشده', m.message]),
    ...((statement.manualReviewDocsCount ?? 0) > 0
      ? [
          [
            'هشدار بررسی دستی اسناد هزینه',
            'اسناد هزینه',
            `${statement.manualReviewDocsCount ?? 0} مورد`,
            `${statement.potentialDuplicatesCount ?? 0} مورد احتمال تکراری بودن با شناسه متفاوت دارد؛ هیچ سندی به‌صورت خودکار حذف یا از جمع هزینه‌ها خارج نشده است.`,
          ],
        ]
      : []),
    ...statement.history.map((h) => [
      'رویداد تاریخچه',
      h.timestamp ? formatJalaliDate(h.timestamp.slice(0, 10)) : '—',
      `${h.actor} — ${h.action}`,
      h.summary,
    ]),
  ];
  const wsAudit = XLSX.utils.aoa_to_sheet(auditAoa);
  wsAudit['!views'] = [{ rightToLeft: true }];
  wsAudit['!cols'] = [{ wch: 20 }, { wch: 22 }, { wch: 26 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsAudit, makeUniqueSheetName('سابقه و کنترل‌ها', used, 4));

  return wb;
}

export async function exportGeneratedProjectStatement(options: {
  statement: ProjectGeneratedStatement;
  letterhead: LetterheadConfig;
  format: CostControlExportFormat;
}): Promise<SaveFileOutcome> {
  const { statement, letterhead, format } = options;
  const approved = isStatementSupervisorApproved(statement);
  const statusPrefix = approved ? 'صورت-وضعیت' : 'پیش-نویس-صورت-وضعیت';
  const baseName = `${statusPrefix}-${statement.statementNumber}-${todayJalaliFileStamp()}`;

  if (format === 'xlsx') {
    const wb = buildGeneratedProjectStatementExcelWorkbook(statement);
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

  const payload = buildGeneratedProjectStatementExportPayload({ statement, letterhead });
  if (format === 'docx') {
    return exportToWordDocx(payload, baseName);
  }
  return exportToPdfFile(payload, baseName, { orientation: 'landscape' });
}

