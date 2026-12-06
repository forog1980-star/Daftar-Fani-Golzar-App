import { FormSubmission } from '../types';
import { formatGroupedNumericString, generateId, sanitizeNumericInputString, toAsciiDigits, toPersianDigits, todayIsoDate } from './format';

export const ORG_BUDGET_PROPOSAL_TEMPLATE_ID = 'org_budget_proposal_sheet';
export const ORG_BUDGET_PROPOSAL_TEMPLATE_CODE = 'ORG-BUDGET-1406';

export const ORG_BUDGET_TRACKING_TEMPLATE_ID = 'org_budget_tracking_sheet';
export const ORG_BUDGET_TRACKING_TEMPLATE_CODE = 'ORG-BUDGET-1405';

export type OrgBudgetSeason = 'بهار' | 'تابستان' | 'پاییز' | 'زمستان';
export const ORG_BUDGET_SEASONS: readonly OrgBudgetSeason[] = [
  'بهار',
  'تابستان',
  'پاییز',
  'زمستان',
] as const;

export type OrgBudgetStepStatus =
  | 'برنامه‌ریزی‌شده'
  | 'آماده اجرا'
  | 'نیازمند هماهنگی'
  | 'اولویت فوری';
export const ORG_BUDGET_STEP_STATUS_OPTIONS: readonly OrgBudgetStepStatus[] = [
  'برنامه‌ریزی‌شده',
  'آماده اجرا',
  'نیازمند هماهنگی',
  'اولویت فوری',
] as const;

export interface OrgBudgetOperationalStep {
  id: string;
  title: string;
  season: OrgBudgetSeason;
  startDate: string; // ISO YYYY-MM-DD (rendered as RTL Jalali)
  endDate: string; // ISO YYYY-MM-DD (rendered as RTL Jalali)
  weightPercent: string; // 0..100 numeric string
  responsible: string;
  deliverable: string;
  status: OrgBudgetStepStatus;
  notes: string;
}

export interface OrgBudgetOperationalPlan {
  objectives: string;
  principles: string;
  prerequisitesAndRisks: string;
  steps: OrgBudgetOperationalStep[];
}

export type OrgBudgetCostCategory =
  | 'عملیات اجرایی'
  | 'مصالح و تجهیزات'
  | 'خدمات فنی و مشاوره'
  | 'نگهداشت و بهره‌برداری'
  | 'هزینه‌های جانبی و متفرقه';
export const ORG_BUDGET_COST_CATEGORIES: readonly OrgBudgetCostCategory[] = [
  'عملیات اجرایی',
  'مصالح و تجهیزات',
  'خدمات فنی و مشاوره',
  'نگهداشت و بهره‌برداری',
  'هزینه‌های جانبی و متفرقه',
] as const;

export type OrgBudgetPricingBasis =
  | 'فهرست بها'
  | 'استعلام بازار'
  | 'قرارداد مشابه'
  | 'برآورد کارشناسی'
  | 'ترکیبی';
export const ORG_BUDGET_PRICING_BASIS_OPTIONS: readonly OrgBudgetPricingBasis[] = [
  'فهرست بها',
  'استعلام بازار',
  'قرارداد مشابه',
  'برآورد کارشناسی',
  'ترکیبی',
] as const;

export interface OrgBudgetCostItem {
  id: string;
  title: string;
  category: OrgBudgetCostCategory;
  unit: string;
  quantity: string;
  unitPriceMillionRial: string;
  manualTotalMillionRial?: string; // optional override if quantity/unitPrice omitted
  priceBasis: string;
  notes: string;
}

export interface OrgBudgetHistoricalRecord {
  id: string;
  fiscalYear: string;
  approvedMillionRial: string;
  actualMillionRial: string;
  referenceDate: string; // ISO YYYY-MM-DD
  inflationOrAdjustmentPercent: string;
  varianceReason: string;
}

export interface OrgBudgetCostAnalysis {
  pricingBasis: OrgBudgetPricingBasis | '';
  analysisDate: string; // ISO YYYY-MM-DD
  costItems: OrgBudgetCostItem[];
  historicalRecords: OrgBudgetHistoricalRecord[];
  justificationNotes: string;
}

export interface OrgBudgetProposalRow {
  id: string;
  prevProjectTitle: string; // ۱. پروژه/اقدام سال قبل (جهت اطلاع)
  prevDescription: string; // ۲. شرح سال قبل (جهت اطلاع)
  department: string; // ۳. معاونت/اداره متولی
  proposedTitle: string; // ۴. عنوان پیشنهادی پروژه/اقدام سال جدید
  proposedDetails: string; // ۵. شرح جزئیات سال جدید
  priority1: string; // ۶. اولویت ۱
  priority2: string; // ۷. اولویت ۲
  priority3: string; // ۸. اولویت ۳
  prevUnit: string; // ۹. واحد سنجش سال قبل
  prevVolume: string; // ۱۰. مقدار/حجم سال قبل
  newUnit: string; // ۱۱. واحد سنجش سال جدید
  newVolume: string; // ۱۲. مقدار/حجم سال جدید
  springShare: string; // ۱۳. سهم بهار (بدون فرض واحد یا فرمول خودکار)
  summerShare: string; // ۱۴. سهم تابستان
  autumnShare: string; // ۱۵. سهم پاییز
  winterShare: string; // ۱۶. سهم زمستان
  estimatedBudgetMillionRial: string; // ۱۷. برآورد بودجه سال جدید (میلیون ریال)
  prevCode: string; // ۱۸. کد سال قبل (ذخیره متنی برای حفظ صفر ابتدایی و خط تیره)
  continuous: boolean; // ۱۹. مستمر
  nonContinuous: boolean; // ۲۰. غیرمستمر
  operationalPlan?: OrgBudgetOperationalPlan;
  costAnalysis?: OrgBudgetCostAnalysis;
}

export interface OrgBudgetProposalSheet {
  id: string;
  fiscalYear: string;
  sheetTitle: string;
  rows: OrgBudgetProposalRow[];
  notes: string;
  status: 'پیش‌نویس' | 'تکمیل‌شده' | 'تأییدشده';
  createdAt: string;
  updatedAt: string;
}

export const ORG_BUDGET_PROPOSAL_COLUMNS: Array<{
  key: Exclude<keyof OrgBudgetProposalRow, 'id' | 'operationalPlan' | 'costAnalysis'>;
  label: string;
  kind: 'text' | 'textarea' | 'number' | 'money' | 'code' | 'checkbox' | 'priority';
  excelWidth: number;
}> = [
  { key: 'prevProjectTitle', label: 'پروژه/اقدام سال قبل (جهت اطلاع)', kind: 'text', excelWidth: 16 },
  { key: 'prevDescription', label: 'شرح سال قبل (جهت اطلاع)', kind: 'textarea', excelWidth: 22 },
  { key: 'department', label: 'معاونت/اداره متولی', kind: 'text', excelWidth: 11 },
  { key: 'proposedTitle', label: 'عنوان پیشنهادی پروژه/اقدام سال جدید', kind: 'text', excelWidth: 16 },
  { key: 'proposedDetails', label: 'شرح جزئیات سال جدید', kind: 'textarea', excelWidth: 22 },
  { key: 'priority1', label: 'اولویت ۱', kind: 'priority', excelWidth: 6 },
  { key: 'priority2', label: 'اولویت ۲', kind: 'priority', excelWidth: 6 },
  { key: 'priority3', label: 'اولویت ۳', kind: 'priority', excelWidth: 6 },
  { key: 'prevUnit', label: 'واحد سنجش سال قبل', kind: 'text', excelWidth: 8 },
  { key: 'prevVolume', label: 'مقدار/حجم سال قبل', kind: 'number', excelWidth: 8 },
  { key: 'newUnit', label: 'واحد سنجش سال جدید', kind: 'text', excelWidth: 8 },
  { key: 'newVolume', label: 'مقدار/حجم سال جدید', kind: 'number', excelWidth: 8 },
  { key: 'springShare', label: 'سهم بهار', kind: 'text', excelWidth: 7 },
  { key: 'summerShare', label: 'سهم تابستان', kind: 'text', excelWidth: 7 },
  { key: 'autumnShare', label: 'سهم پاییز', kind: 'text', excelWidth: 7 },
  { key: 'winterShare', label: 'سهم زمستان', kind: 'text', excelWidth: 7 },
  { key: 'estimatedBudgetMillionRial', label: 'برآورد بودجه سال جدید (میلیون ریال)', kind: 'money', excelWidth: 11 },
  { key: 'prevCode', label: 'کد سال قبل', kind: 'code', excelWidth: 11 },
  { key: 'continuous', label: 'مستمر', kind: 'checkbox', excelWidth: 6 },
  { key: 'nonContinuous', label: 'غیرمستمر', kind: 'checkbox', excelWidth: 6 },
];

/**
 * Formats numeric cells in the annual budget proposal for Persian UI display.
 * Stored values remain untouched; only the rendered value is normalized.
 */
export function formatOrgBudgetProposalNumericValue(
  value: string | undefined | null,
  kind: 'number' | 'money' | 'priority' | 'share'
): string {
  const raw = String(value ?? '');
  if (!raw) return '';
  if (kind === 'priority' || kind === 'share') return toPersianDigits(raw);

  const clean = sanitizeNumericInputString(raw, { allowNegative: true, allowDecimal: true });
  return clean ? formatGroupedNumericString(clean) : toPersianDigits(raw);
}

export const ORG_BUDGET_PROPOSAL_CHART_COLORS = [
  '#243B5A',
  '#2D6A4F',
  '#B38834',
  '#9E473B',
  '#3B6E8C',
  '#6B7B3A',
  '#6D4C7D',
  '#C47D2B',
  '#2F6F6D',
  '#7A5440',
  '#4A5E8A',
  '#8C4A5E',
] as const;

export function parseProposalRowBudgetMillionRial(raw: string | undefined | null): number {
  const clean = sanitizeNumericInputString(String(raw ?? ''), { allowDecimal: true });
  if (!clean) return 0;
  const num = Number(clean);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export interface OrgBudgetProposalItemMetric {
  id: string;
  index: number;
  title: string;
  code: string;
  department: string;
  amountMillionRial: number;
  amountBillionRial: number;
  amountToman: number;
  sharePercent: number;
  continuous: boolean;
  nonContinuous: boolean;
  priority1: string;
  color: string;
}

export interface OrgBudgetProposalCodeMetric {
  id: string;
  index: number;
  code: string;
  hasExplicitCode: boolean;
  label: string;
  titles: string[];
  departments: string[];
  rowIds: string[];
  rowCount: number;
  pricedRowCount: number;
  amountMillionRial: number;
  amountBillionRial: number;
  amountToman: number;
  sharePercent: number;
  color: string;
}

export interface OrgBudgetProposalSheetSummary {
  totalRows: number;
  pricedRowsCount: number;
  unpricedRowsCount: number;
  totalMillionRial: number;
  totalBillionRial: number;
  totalToman: number;
  items: OrgBudgetProposalItemMetric[];
  pricedItemsSorted: OrgBudgetProposalItemMetric[];
  largestItem: OrgBudgetProposalItemMetric | null;
  codeGroups: OrgBudgetProposalCodeMetric[];
  pricedCodeGroupsSorted: OrgBudgetProposalCodeMetric[];
  hasMergedCodeGroups: boolean;
}

export function summarizeOrgBudgetProposalSheet(
  sheet: OrgBudgetProposalSheet
): OrgBudgetProposalSheetSummary {
  const rawItems = sheet.rows.map((row, idx) => {
    const amountMillionRial = parseProposalRowBudgetMillionRial(row.estimatedBudgetMillionRial);
    const title =
      row.proposedTitle.trim() ||
      row.prevProjectTitle.trim() ||
      `ردیف ${toPersianDigits(idx + 1)}`;
    return {
      id: row.id,
      index: idx + 1,
      title,
      code: row.prevCode.trim(),
      department: row.department.trim(),
      amountMillionRial,
      amountBillionRial: Number((amountMillionRial / 1000).toFixed(4)),
      amountToman: Math.round(amountMillionRial * 100_000),
      continuous: row.continuous,
      nonContinuous: row.nonContinuous,
      priority1: row.priority1.trim(),
      color: ORG_BUDGET_PROPOSAL_CHART_COLORS[idx % ORG_BUDGET_PROPOSAL_CHART_COLORS.length],
    };
  });

  const totalMillionRial = Number(
    rawItems.reduce((sum, item) => sum + item.amountMillionRial, 0).toFixed(6)
  );
  const totalBillionRial = Number((totalMillionRial / 1000).toFixed(4));
  const totalToman = Math.round(totalMillionRial * 100_000);

  const items: OrgBudgetProposalItemMetric[] = rawItems.map((item) => ({
    ...item,
    sharePercent:
      totalMillionRial > 0 ? Number(((item.amountMillionRial / totalMillionRial) * 100).toFixed(1)) : 0,
  }));

  const pricedItemsSorted = items
    .filter((item) => item.amountMillionRial > 0)
    .sort((a, b) => b.amountMillionRial - a.amountMillionRial);

  const pricedRowsCount = pricedItemsSorted.length;
  const unpricedRowsCount = items.length - pricedRowsCount;

  // Group items by budget code (`prevCode`) when code is present; rows without code remain distinct entries
  const codeMap = new Map<
    string,
    {
      code: string;
      hasExplicitCode: boolean;
      titles: string[];
      departments: string[];
      rowIds: string[];
      pricedRowCount: number;
      amountMillionRial: number;
    }
  >();

  for (const item of items) {
    const normalizedCode = item.code ? toAsciiDigits(item.code).replace(/\s+/g, '') : '';
    const mapKey = normalizedCode ? `code:${normalizedCode}` : `row:${item.id}`;
    const existing = codeMap.get(mapKey);
    if (existing) {
      existing.titles.push(item.title);
      if (item.department && !existing.departments.includes(item.department)) {
        existing.departments.push(item.department);
      }
      existing.rowIds.push(item.id);
      if (item.amountMillionRial > 0) existing.pricedRowCount += 1;
      existing.amountMillionRial = Number(
        (existing.amountMillionRial + item.amountMillionRial).toFixed(6)
      );
    } else {
      codeMap.set(mapKey, {
        code: item.code,
        hasExplicitCode: Boolean(item.code),
        titles: [item.title],
        departments: item.department ? [item.department] : [],
        rowIds: [item.id],
        pricedRowCount: item.amountMillionRial > 0 ? 1 : 0,
        amountMillionRial: item.amountMillionRial,
      });
    }
  }

  const codeGroups: OrgBudgetProposalCodeMetric[] = Array.from(codeMap.entries()).map(
    ([key, entry], idx) => ({
      id: key,
      index: idx + 1,
      code: entry.code,
      hasExplicitCode: entry.hasExplicitCode,
      label: entry.hasExplicitCode
        ? `کد ${toPersianDigits(entry.code)}`
        : entry.titles[0] || `ردیف ${toPersianDigits(idx + 1)}`,
      titles: entry.titles,
      departments: entry.departments,
      rowIds: entry.rowIds,
      rowCount: entry.rowIds.length,
      pricedRowCount: entry.pricedRowCount,
      amountMillionRial: entry.amountMillionRial,
      amountBillionRial: Number((entry.amountMillionRial / 1000).toFixed(4)),
      amountToman: Math.round(entry.amountMillionRial * 100_000),
      sharePercent:
        totalMillionRial > 0
          ? Number(((entry.amountMillionRial / totalMillionRial) * 100).toFixed(1))
          : 0,
      color: ORG_BUDGET_PROPOSAL_CHART_COLORS[idx % ORG_BUDGET_PROPOSAL_CHART_COLORS.length],
    })
  );

  const pricedCodeGroupsSorted = codeGroups
    .filter((group) => group.amountMillionRial > 0)
    .sort((a, b) => b.amountMillionRial - a.amountMillionRial);

  return {
    totalRows: items.length,
    pricedRowsCount,
    unpricedRowsCount,
    totalMillionRial,
    totalBillionRial,
    totalToman,
    items,
    pricedItemsSorted,
    largestItem: pricedItemsSorted[0] ?? null,
    codeGroups,
    pricedCodeGroupsSorted,
    hasMergedCodeGroups: codeGroups.some((group) => group.rowCount > 1),
  };
}

export const ORG_BUDGET_TRACKING_STATUS_OPTIONS = ['شروع‌نشده', 'در حال اجرا', 'دارای مشکل', 'متوقف', 'بحرانی', 'تکمیل‌شده'] as const;

export type OrgBudgetTrackingRelationType = 'company' | 'person' | 'department' | 'contract' | '';

/** Normalize manually entered percentage values without deriving any ratios. */
export function normalizeTrackingPercent(value: string, max?: number): string {
  const ascii = toAsciiDigits(String(value ?? '').replace(/[٪%]/g, '')).replace(/[٬, _'’‘ʼ]/g, '').replace(/٫/g, '.').replace(/ /g, '');
  const raw = ascii.replace(/[^0-9.]/g, '');
  if (!raw) return '';
  const dot = raw.indexOf('.');
  const clean = dot < 0 ? raw : `${raw.slice(0, dot)}.${raw.slice(dot + 1).replace(/[.]/g, '')}`;
  const numeric = Number(clean);
  if (!Number.isFinite(numeric)) return '';
  return typeof max === 'number' && numeric > max ? String(max) : clean;
}

export function formatTrackingPercent(value: string): string {
  const raw = String(value ?? '').trim();
  const ascii = toAsciiDigits(raw);
  const match = ascii.match(/^ *([0-9][0-9 ,٬,_'’‘ʼ]*(?:[.٫][0-9]+)?) *[%٪]?(.*)$/);
  const clean = normalizeTrackingPercent(match?.[1] ?? raw);
  if (!clean) return raw;
  const note = match?.[2]?.trim();
  return `${formatGroupedNumericString(clean)}٪${note ? ` ${note}` : ''}`;
}

export function formatTrackingMoney(value: string): string {
  const clean = sanitizeNumericInputString(String(value ?? ''), { allowDecimal: true });
  return clean ? formatGroupedNumericString(clean) : '';
}

export function formatTrackingRelationType(value: OrgBudgetTrackingRelationType): string {
  const labels: Record<Exclude<OrgBudgetTrackingRelationType, ''>, string> = {
    company: 'شرکت / مؤسسه', person: 'شخص', department: 'معاونت / واحد سازمانی', contract: 'قرارداد',
  };
  return value ? labels[value] : '';
}

export interface OrgBudgetTrackingRow {
  id: string;
  projectCode: string; // ۱. کد پروژه (متنی برای حفظ صفر ابتدایی و خط تیره)
  delayedOrUnstartedTitle: string; // ۲. عنوان پروژه‌های دارای تأخیر / شروع‌نشده از منابع عمومی
  department: string; // ۳. معاونت
  subprojectCount: string; // ۴. تعداد زیرپروژه
  notifiedCredit: string; // ۵. اعتبار ابلاغی
  allocatedCredit: string; // ۶. اعتبار تخصیص‌یافته
  currentYearFundedAmount: string; // ۷. مبلغ تأمین اعتبار سال جاری
  fundingRatio: string; // ۸. نسبت تأمین اعتبار (ورود دستی — بدون فرمول خودکار)
  physicalProgress: string; // ۹. پیشرفت فیزیکی
  statementAmount: string; // ۱۰. مبلغ صورت‌وضعیت
  statementRegistrationRatio: string; // ۱۱. نسبت ثبت صورت‌وضعیت (ورود دستی — بدون فرمول خودکار)
  finalCost: string; // ۱۲. هزینه قطعی
  costRegistrationRatio: string; // ۱۳. نسبت ثبت هزینه (ورود دستی — بدون فرمول خودکار)
  status: string; // ۱۴. وضعیت
  relatedEntityType: OrgBudgetTrackingRelationType;
  relatedEntityId: string;
  relatedEntityName: string;
}

export interface OrgBudgetTrackingSheet {
  id: string;
  fiscalYear: string;
  sheetTitle: string;
  rows: OrgBudgetTrackingRow[];
  notes: string;
  status: 'پیش‌نویس' | 'تکمیل‌شده' | 'تأییدشده';
  createdAt: string;
  updatedAt: string;
}

export const ORG_BUDGET_TRACKING_COLUMNS: Array<{
  key: keyof OrgBudgetTrackingRow;
  label: string;
  kind: 'code' | 'text' | 'number' | 'money' | 'manual_ratio' | 'progress' | 'status';
  excelWidth: number;
}> = [
  { key: 'projectCode', label: 'کد پروژه', kind: 'code', excelWidth: 12 },
  {
    key: 'delayedOrUnstartedTitle',
    label: 'عنوان پروژه‌های دارای تأخیر / شروع‌نشده از منابع عمومی',
    kind: 'text',
    excelWidth: 24,
  },
  { key: 'department', label: 'معاونت', kind: 'text', excelWidth: 12 },
  { key: 'subprojectCount', label: 'تعداد زیرپروژه', kind: 'number', excelWidth: 8 },
  { key: 'notifiedCredit', label: 'اعتبار ابلاغی', kind: 'money', excelWidth: 12 },
  { key: 'allocatedCredit', label: 'اعتبار تخصیص‌یافته', kind: 'money', excelWidth: 12 },
  { key: 'currentYearFundedAmount', label: 'مبلغ تأمین اعتبار سال جاری', kind: 'money', excelWidth: 12 },
  { key: 'fundingRatio', label: 'نسبت تأمین اعتبار', kind: 'manual_ratio', excelWidth: 9 },
  { key: 'physicalProgress', label: 'پیشرفت فیزیکی', kind: 'progress', excelWidth: 9 },
  { key: 'statementAmount', label: 'مبلغ صورت‌وضعیت', kind: 'money', excelWidth: 12 },
  { key: 'statementRegistrationRatio', label: 'نسبت ثبت صورت‌وضعیت', kind: 'manual_ratio', excelWidth: 9 },
  { key: 'finalCost', label: 'هزینه قطعی', kind: 'money', excelWidth: 12 },
  { key: 'costRegistrationRatio', label: 'نسبت ثبت هزینه', kind: 'manual_ratio', excelWidth: 9 },
  { key: 'status', label: 'وضعیت', kind: 'status', excelWidth: 12 },
  { key: 'relatedEntityType', label: 'نوع ارتباط', kind: 'text', excelWidth: 11 },
  { key: 'relatedEntityName', label: 'شرکت / شخص / معاونت / قرارداد مرتبط', kind: 'text', excelWidth: 22 },
];

export function createEmptyOperationalStep(
  season: OrgBudgetSeason = 'بهار'
): OrgBudgetOperationalStep {
  return {
    id: generateId('obp_step'),
    title: '',
    season,
    startDate: '',
    endDate: '',
    weightPercent: '',
    responsible: '',
    deliverable: '',
    status: 'برنامه‌ریزی‌شده',
    notes: '',
  };
}

export function createDefaultOperationalPlan(): OrgBudgetOperationalPlan {
  return {
    objectives: '',
    principles: '',
    prerequisitesAndRisks: '',
    steps: [],
  };
}

export function createStandardOperationalStepsTemplate(
  defaultResponsible = ''
): OrgBudgetOperationalStep[] {
  return [
    {
      id: generateId('obp_step'),
      title: 'مطالعه، برداشت میدانی، برآورد و تهیه اسناد فنی',
      season: 'بهار',
      startDate: '',
      endDate: '',
      weightPercent: '15',
      responsible: defaultResponsible,
      deliverable: 'اسناد برآورد و مشخصات فنی تأییدشده',
      status: 'برنامه‌ریزی‌شده',
      notes: '',
    },
    {
      id: generateId('obp_step'),
      title: 'برگزاری مناقصه / استعلام بها، انتخاب پیمانکار و عقد قرارداد',
      season: 'تابستان',
      startDate: '',
      endDate: '',
      weightPercent: '20',
      responsible: defaultResponsible,
      deliverable: 'قرارداد مبادله‌شده و تحویل زمین',
      status: 'برنامه‌ریزی‌شده',
      notes: '',
    },
    {
      id: generateId('obp_step'),
      title: 'اجرای عملیات اصلی و نظارت مستمر کارگاهی',
      season: 'پاییز',
      startDate: '',
      endDate: '',
      weightPercent: '50',
      responsible: defaultResponsible,
      deliverable: 'صورت‌وضعیت‌های موقت و گزارش پیشرفت فیزیکی',
      status: 'برنامه‌ریزی‌شده',
      notes: '',
    },
    {
      id: generateId('obp_step'),
      title: 'تحویل موقت، رفع نواقص، صورت‌وضعیت قطعی و بهره‌برداری',
      season: 'زمستان',
      startDate: '',
      endDate: '',
      weightPercent: '15',
      responsible: defaultResponsible,
      deliverable: 'صورتجلسه تحویل و تسویه حساب نهایی',
      status: 'برنامه‌ریزی‌شده',
      notes: '',
    },
  ];
}

export function createEmptyCostItem(): OrgBudgetCostItem {
  return {
    id: generateId('obp_cost'),
    title: '',
    category: 'عملیات اجرایی',
    unit: '',
    quantity: '',
    unitPriceMillionRial: '',
    manualTotalMillionRial: '',
    priceBasis: '',
    notes: '',
  };
}

export function createEmptyHistoricalRecord(fiscalYear = ''): OrgBudgetHistoricalRecord {
  return {
    id: generateId('obp_hist'),
    fiscalYear,
    approvedMillionRial: '',
    actualMillionRial: '',
    referenceDate: '',
    inflationOrAdjustmentPercent: '',
    varianceReason: '',
  };
}

export function createDefaultCostAnalysis(): OrgBudgetCostAnalysis {
  return {
    pricingBasis: '',
    analysisDate: '',
    costItems: [],
    historicalRecords: [],
    justificationNotes: '',
  };
}

export function normalizeOperationalPlan(raw: unknown): OrgBudgetOperationalPlan | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const steps: OrgBudgetOperationalStep[] = rawSteps.map((st) => {
    const s = (st ?? {}) as Record<string, unknown>;
    const seasonVal = String(s.season ?? 'بهار');
    const season: OrgBudgetSeason = (ORG_BUDGET_SEASONS as readonly string[]).includes(seasonVal)
      ? (seasonVal as OrgBudgetSeason)
      : 'بهار';
    const statusVal = String(s.status ?? 'برنامه‌ریزی‌شده');
    const status: OrgBudgetStepStatus = (ORG_BUDGET_STEP_STATUS_OPTIONS as readonly string[]).includes(
      statusVal
    )
      ? (statusVal as OrgBudgetStepStatus)
      : 'برنامه‌ریزی‌شده';
    return {
      id: typeof s.id === 'string' && s.id ? s.id : generateId('obp_step'),
      title: String(s.title ?? ''),
      season,
      startDate: String(s.startDate ?? ''),
      endDate: String(s.endDate ?? ''),
      weightPercent: String(s.weightPercent ?? ''),
      responsible: String(s.responsible ?? ''),
      deliverable: String(s.deliverable ?? ''),
      status,
      notes: String(s.notes ?? ''),
    };
  });
  const plan: OrgBudgetOperationalPlan = {
    objectives: String(obj.objectives ?? ''),
    principles: String(obj.principles ?? ''),
    prerequisitesAndRisks: String(obj.prerequisitesAndRisks ?? ''),
    steps,
  };
  if (
    !plan.objectives.trim() &&
    !plan.principles.trim() &&
    !plan.prerequisitesAndRisks.trim() &&
    plan.steps.length === 0
  ) {
    return undefined;
  }
  return plan;
}

export function normalizeCostAnalysis(raw: unknown): OrgBudgetCostAnalysis | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const basisVal = String(obj.pricingBasis ?? '');
  const pricingBasis: OrgBudgetPricingBasis | '' = (
    ORG_BUDGET_PRICING_BASIS_OPTIONS as readonly string[]
  ).includes(basisVal)
    ? (basisVal as OrgBudgetPricingBasis)
    : '';
  const rawItems = Array.isArray(obj.costItems) ? obj.costItems : [];
  const costItems: OrgBudgetCostItem[] = rawItems.map((it) => {
    const c = (it ?? {}) as Record<string, unknown>;
    const catVal = String(c.category ?? 'عملیات اجرایی');
    const category: OrgBudgetCostCategory = (
      ORG_BUDGET_COST_CATEGORIES as readonly string[]
    ).includes(catVal)
      ? (catVal as OrgBudgetCostCategory)
      : 'عملیات اجرایی';
    return {
      id: typeof c.id === 'string' && c.id ? c.id : generateId('obp_cost'),
      title: String(c.title ?? ''),
      category,
      unit: String(c.unit ?? ''),
      quantity: String(c.quantity ?? ''),
      unitPriceMillionRial: String(c.unitPriceMillionRial ?? ''),
      manualTotalMillionRial: String(c.manualTotalMillionRial ?? ''),
      priceBasis: String(c.priceBasis ?? ''),
      notes: String(c.notes ?? ''),
    };
  });
  const rawHist = Array.isArray(obj.historicalRecords) ? obj.historicalRecords : [];
  const historicalRecords: OrgBudgetHistoricalRecord[] = rawHist.map((hr) => {
    const h = (hr ?? {}) as Record<string, unknown>;
    return {
      id: typeof h.id === 'string' && h.id ? h.id : generateId('obp_hist'),
      fiscalYear: String(h.fiscalYear ?? ''),
      approvedMillionRial: String(h.approvedMillionRial ?? ''),
      actualMillionRial: String(h.actualMillionRial ?? ''),
      referenceDate: String(h.referenceDate ?? ''),
      inflationOrAdjustmentPercent: String(h.inflationOrAdjustmentPercent ?? ''),
      varianceReason: String(h.varianceReason ?? ''),
    };
  });
  const analysis: OrgBudgetCostAnalysis = {
    pricingBasis,
    analysisDate: String(obj.analysisDate ?? ''),
    costItems,
    historicalRecords,
    justificationNotes: String(obj.justificationNotes ?? ''),
  };
  if (
    !analysis.pricingBasis &&
    !analysis.analysisDate.trim() &&
    !analysis.justificationNotes.trim() &&
    analysis.costItems.length === 0 &&
    analysis.historicalRecords.length === 0
  ) {
    return undefined;
  }
  return analysis;
}

export function cloneProposalRowSubData(row: OrgBudgetProposalRow): {
  operationalPlan?: OrgBudgetOperationalPlan;
  costAnalysis?: OrgBudgetCostAnalysis;
} {
  return {
    operationalPlan: row.operationalPlan
      ? {
          ...row.operationalPlan,
          steps: row.operationalPlan.steps.map((s) => ({ ...s, id: generateId('obp_step') })),
        }
      : undefined,
    costAnalysis: row.costAnalysis
      ? {
          ...row.costAnalysis,
          costItems: row.costAnalysis.costItems.map((c) => ({
            ...c,
            id: generateId('obp_cost'),
          })),
          historicalRecords: row.costAnalysis.historicalRecords.map((h) => ({
            ...h,
            id: generateId('obp_hist'),
          })),
        }
      : undefined,
  };
}

function parsePositiveFloat(raw: string | undefined | null): number {
  const clean = sanitizeNumericInputString(String(raw ?? ''), { allowDecimal: true });
  if (!clean) return 0;
  const num = Number(clean);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export function computeCostItemTotalMillionRial(item: OrgBudgetCostItem): number {
  const qty = parsePositiveFloat(item.quantity);
  const unitPrice = parsePositiveFloat(item.unitPriceMillionRial);
  if (qty > 0 && unitPrice > 0) {
    return Number((qty * unitPrice).toFixed(4));
  }
  const manual = parsePositiveFloat(item.manualTotalMillionRial);
  if (manual > 0) return Number(manual.toFixed(4));
  if (unitPrice > 0 && !item.quantity.trim()) return Number(unitPrice.toFixed(4));
  return 0;
}

export interface OperationalPlanSummary {
  stepCount: number;
  totalWeight: number;
  isWeightBalanced: boolean;
  hasTextFields: boolean;
  hasContent: boolean;
  bySeason: Record<OrgBudgetSeason, { count: number; weight: number }>;
}

export function summarizeOperationalPlan(
  plan?: OrgBudgetOperationalPlan
): OperationalPlanSummary {
  const bySeason: Record<OrgBudgetSeason, { count: number; weight: number }> = {
    بهار: { count: 0, weight: 0 },
    تابستان: { count: 0, weight: 0 },
    پاییز: { count: 0, weight: 0 },
    زمستان: { count: 0, weight: 0 },
  };
  const steps = plan?.steps ?? [];
  let totalWeight = 0;
  for (const step of steps) {
    const w = parsePositiveFloat(step.weightPercent);
    totalWeight += w;
    if (bySeason[step.season]) {
      bySeason[step.season].count += 1;
      bySeason[step.season].weight = Number((bySeason[step.season].weight + w).toFixed(2));
    }
  }
  totalWeight = Number(totalWeight.toFixed(2));
  const hasTextFields = Boolean(
    plan?.objectives.trim() || plan?.principles.trim() || plan?.prerequisitesAndRisks.trim()
  );
  return {
    stepCount: steps.length,
    totalWeight,
    isWeightBalanced: steps.length > 0 && Math.abs(totalWeight - 100) < 0.05,
    hasTextFields,
    hasContent: steps.length > 0 || hasTextFields,
    bySeason,
  };
}

export interface CostAnalysisSummary {
  itemCount: number;
  historicalCount: number;
  totalMillionRial: number;
  budgetEstimateMillionRial: number;
  varianceMillionRial: number;
  variancePercent: number | null;
  categoryTotals: Array<{
    category: OrgBudgetCostCategory;
    amountMillionRial: number;
    sharePercent: number;
  }>;
  latestHistorical: OrgBudgetHistoricalRecord | null;
  latestHistoricalActualMillionRial: number;
  growthVsLatestActualPercent: number | null;
  hasContent: boolean;
}

export function summarizeCostAnalysis(
  analysis?: OrgBudgetCostAnalysis,
  estimatedBudgetMillionRial?: string
): CostAnalysisSummary {
  const items = analysis?.costItems ?? [];
  const hist = analysis?.historicalRecords ?? [];
  const catMap = new Map<OrgBudgetCostCategory, number>();

  let totalMillionRial = 0;
  for (const item of items) {
    const rowSum = computeCostItemTotalMillionRial(item);
    totalMillionRial += rowSum;
    catMap.set(item.category, Number(((catMap.get(item.category) ?? 0) + rowSum).toFixed(4)));
  }
  totalMillionRial = Number(totalMillionRial.toFixed(4));

  const budgetEstimateMillionRial = parseProposalRowBudgetMillionRial(estimatedBudgetMillionRial);
  const varianceMillionRial = Number((totalMillionRial - budgetEstimateMillionRial).toFixed(4));
  const variancePercent =
    budgetEstimateMillionRial > 0 && totalMillionRial > 0
      ? Number(((varianceMillionRial / budgetEstimateMillionRial) * 100).toFixed(1))
      : null;

  const categoryTotals = ORG_BUDGET_COST_CATEGORIES.map((category) => {
    const amountMillionRial = catMap.get(category) ?? 0;
    return {
      category,
      amountMillionRial,
      sharePercent:
        totalMillionRial > 0 ? Number(((amountMillionRial / totalMillionRial) * 100).toFixed(1)) : 0,
    };
  }).filter((entry) => entry.amountMillionRial > 0);

  // Determine latest historical record by fiscalYear descending (numeric comparison)
  const sortedHist = [...hist].sort((a, b) => {
    const ya = Number(toAsciiDigits(a.fiscalYear).replace(/[^0-9]/g, '')) || 0;
    const yb = Number(toAsciiDigits(b.fiscalYear).replace(/[^0-9]/g, '')) || 0;
    return yb - ya;
  });
  const latestHistorical = sortedHist[0] ?? null;
  const latestHistoricalActualMillionRial = latestHistorical
    ? parsePositiveFloat(latestHistorical.actualMillionRial) ||
      parsePositiveFloat(latestHistorical.approvedMillionRial)
    : 0;

  const baseForGrowth = totalMillionRial > 0 ? totalMillionRial : budgetEstimateMillionRial;
  const growthVsLatestActualPercent =
    latestHistoricalActualMillionRial > 0 && baseForGrowth > 0
      ? Number(
          (
            ((baseForGrowth - latestHistoricalActualMillionRial) /
              latestHistoricalActualMillionRial) *
            100
          ).toFixed(1)
        )
      : null;

  const hasContent = Boolean(
    items.length > 0 ||
      hist.length > 0 ||
      analysis?.pricingBasis ||
      analysis?.analysisDate.trim() ||
      analysis?.justificationNotes.trim()
  );

  return {
    itemCount: items.length,
    historicalCount: hist.length,
    totalMillionRial,
    budgetEstimateMillionRial,
    varianceMillionRial,
    variancePercent,
    categoryTotals,
    latestHistorical,
    latestHistoricalActualMillionRial,
    growthVsLatestActualPercent,
    hasContent,
  };
}

export function createEmptyBudgetProposalRow(): OrgBudgetProposalRow {
  return {
    id: generateId('obp_row'),
    prevProjectTitle: '',
    prevDescription: '',
    department: '',
    proposedTitle: '',
    proposedDetails: '',
    priority1: '',
    priority2: '',
    priority3: '',
    prevUnit: '',
    prevVolume: '',
    newUnit: '',
    newVolume: '',
    springShare: '',
    summerShare: '',
    autumnShare: '',
    winterShare: '',
    estimatedBudgetMillionRial: '',
    prevCode: '',
    continuous: false,
    nonContinuous: false,
  };
}

export function createEmptyBudgetProposalSheet(fiscalYear = '۱۴۰۶'): OrgBudgetProposalSheet {
  const now = new Date().toISOString();
  return {
    id: generateId('sub_obp'),
    fiscalYear,
    sheetTitle: `فرم بودجه پیشنهادی سالانه (${fiscalYear})`,
    rows: [],
    notes: '',
    status: 'پیش‌نویس',
    createdAt: now,
    updatedAt: now,
  };
}

export function createEmptyBudgetTrackingRow(): OrgBudgetTrackingRow {
  return {
    id: generateId('obt_row'),
    projectCode: '',
    delayedOrUnstartedTitle: '',
    department: '',
    subprojectCount: '',
    notifiedCredit: '',
    allocatedCredit: '',
    currentYearFundedAmount: '',
    fundingRatio: '',
    physicalProgress: '',
    statementAmount: '',
    statementRegistrationRatio: '',
    finalCost: '',
    costRegistrationRatio: '',
    status: '',
    relatedEntityType: '',
    relatedEntityId: '',
    relatedEntityName: '',
  };
}

export function createEmptyBudgetTrackingSheet(fiscalYear = '۱۴۰۵'): OrgBudgetTrackingSheet {
  const now = new Date().toISOString();
  return {
    id: generateId('sub_obt'),
    fiscalYear,
    sheetTitle: `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${fiscalYear})`,
    rows: [],
    notes: '',
    status: 'پیش‌نویس',
    createdAt: now,
    updatedAt: now,
  };
}

export function proposalSheetToFormSubmission(
  sheet: OrgBudgetProposalSheet,
  deviceId: string
): FormSubmission {
  const now = new Date().toISOString();
  return {
    id: sheet.id,
    templateId: ORG_BUDGET_PROPOSAL_TEMPLATE_ID,
    templateCode: ORG_BUDGET_PROPOSAL_TEMPLATE_CODE,
    templateTitle: sheet.sheetTitle || `فرم بودجه پیشنهادی سالانه (${sheet.fiscalYear})`,
    templateVersion: 1,
    submissionNumber: `BP-${sheet.fiscalYear || 'sheet'}`,
    submissionDate: todayIsoDate(),
    values: {
      formKind: 'org_budget_proposal',
      fiscalYear: sheet.fiscalYear,
      sheetTitle: sheet.sheetTitle,
      notes: sheet.notes,
      rows: sheet.rows,
    },
    signatures: [],
    status: sheet.status,
    createdAt: sheet.createdAt || now,
    updatedAt: now,
    updatedByDevice: deviceId,
  };
}

export function formSubmissionToProposalSheet(sub: FormSubmission): OrgBudgetProposalSheet {
  const vals = (sub.values ?? {}) as Record<string, unknown>;
  const rawRows = Array.isArray(vals.rows) ? vals.rows : [];
  const rows: OrgBudgetProposalRow[] = rawRows.map((item) => {
    const r = (item ?? {}) as Record<string, unknown>;
    return {
      id: typeof r.id === 'string' && r.id ? r.id : generateId('obp_row'),
      prevProjectTitle: String(r.prevProjectTitle ?? ''),
      prevDescription: String(r.prevDescription ?? ''),
      department: String(r.department ?? ''),
      proposedTitle: String(r.proposedTitle ?? ''),
      proposedDetails: String(r.proposedDetails ?? ''),
      priority1: String(r.priority1 ?? ''),
      priority2: String(r.priority2 ?? ''),
      priority3: String(r.priority3 ?? ''),
      prevUnit: String(r.prevUnit ?? ''),
      prevVolume: String(r.prevVolume ?? ''),
      newUnit: String(r.newUnit ?? ''),
      newVolume: String(r.newVolume ?? ''),
      springShare: String(r.springShare ?? ''),
      summerShare: String(r.summerShare ?? ''),
      autumnShare: String(r.autumnShare ?? ''),
      winterShare: String(r.winterShare ?? ''),
      estimatedBudgetMillionRial: String(r.estimatedBudgetMillionRial ?? ''),
      prevCode: String(r.prevCode ?? ''),
      continuous: Boolean(r.continuous),
      nonContinuous: Boolean(r.nonContinuous),
      operationalPlan: normalizeOperationalPlan(r.operationalPlan),
      costAnalysis: normalizeCostAnalysis(r.costAnalysis),
    };
  });
  return {
    id: sub.id,
    fiscalYear: String(vals.fiscalYear ?? '۱۴۰۶'),
    sheetTitle: String(vals.sheetTitle ?? sub.templateTitle ?? 'فرم بودجه پیشنهادی سالانه'),
    rows,
    notes: String(vals.notes ?? ''),
    status: sub.status,
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
  };
}

export function trackingSheetToFormSubmission(
  sheet: OrgBudgetTrackingSheet,
  deviceId: string
): FormSubmission {
  const now = new Date().toISOString();
  return {
    id: sheet.id,
    templateId: ORG_BUDGET_TRACKING_TEMPLATE_ID,
    templateCode: ORG_BUDGET_TRACKING_TEMPLATE_CODE,
    templateTitle: sheet.sheetTitle || `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${sheet.fiscalYear})`,
    templateVersion: 1,
    submissionNumber: `BT-${sheet.fiscalYear || 'sheet'}`,
    submissionDate: todayIsoDate(),
    values: {
      formKind: 'org_budget_tracking',
      fiscalYear: sheet.fiscalYear,
      sheetTitle: sheet.sheetTitle,
      notes: sheet.notes,
      rows: sheet.rows,
    },
    signatures: [],
    status: sheet.status,
    createdAt: sheet.createdAt || now,
    updatedAt: now,
    updatedByDevice: deviceId,
  };
}

export function formSubmissionToTrackingSheet(sub: FormSubmission): OrgBudgetTrackingSheet {
  const vals = (sub.values ?? {}) as Record<string, unknown>;
  const rawRows = Array.isArray(vals.rows) ? vals.rows : [];
  const rows: OrgBudgetTrackingRow[] = rawRows.map((item) => {
    const r = (item ?? {}) as Record<string, unknown>;
    return {
      id: typeof r.id === 'string' && r.id ? r.id : generateId('obt_row'),
      projectCode: String(r.projectCode ?? ''),
      delayedOrUnstartedTitle: String(r.delayedOrUnstartedTitle ?? ''),
      department: String(r.department ?? ''),
      subprojectCount: String(r.subprojectCount ?? ''),
      notifiedCredit: String(r.notifiedCredit ?? ''),
      allocatedCredit: String(r.allocatedCredit ?? ''),
      currentYearFundedAmount: String(r.currentYearFundedAmount ?? ''),
      fundingRatio: String(r.fundingRatio ?? ''),
      physicalProgress: String(r.physicalProgress ?? ''),
      statementAmount: String(r.statementAmount ?? ''),
      statementRegistrationRatio: String(r.statementRegistrationRatio ?? ''),
      finalCost: String(r.finalCost ?? ''),
      costRegistrationRatio: String(r.costRegistrationRatio ?? ''),
      status: String(r.status ?? ''),
      relatedEntityType: String(r.relatedEntityType ?? '') as OrgBudgetTrackingRelationType,
      relatedEntityId: String(r.relatedEntityId ?? ''),
      relatedEntityName: String(r.relatedEntityName ?? ''),
    };
  });
  return {
    id: sub.id,
    fiscalYear: String(vals.fiscalYear ?? '۱۴۰۵'),
    sheetTitle: String(vals.sheetTitle ?? sub.templateTitle ?? 'فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها'),
    rows,
    notes: String(vals.notes ?? ''),
    status: sub.status,
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
  };
}
