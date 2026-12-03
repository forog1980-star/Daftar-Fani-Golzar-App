import { FormSubmission } from '../types';
import { formatGroupedNumericString, generateId, sanitizeNumericInputString, toAsciiDigits, toPersianDigits, todayIsoDate } from './format';

export const ORG_BUDGET_PROPOSAL_TEMPLATE_ID = 'org_budget_proposal_sheet';
export const ORG_BUDGET_PROPOSAL_TEMPLATE_CODE = 'ORG-BUDGET-1406';

export const ORG_BUDGET_TRACKING_TEMPLATE_ID = 'org_budget_tracking_sheet';
export const ORG_BUDGET_TRACKING_TEMPLATE_CODE = 'ORG-BUDGET-1405';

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
  key: keyof OrgBudgetProposalRow;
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
