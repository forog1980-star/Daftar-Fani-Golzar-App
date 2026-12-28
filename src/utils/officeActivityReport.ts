import {
  ActionItem,
  ActivityLog,
  DocumentItem,
  LetterheadConfig,
  PaymentRecord,
  ProgressStatement,
  Project,
} from '../types';
import {
  ProjectGeneratedStatement,
  WorkOrderExecutionReport,
} from '../modules/project-cost-control/types';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  sanitizeCsvOrXml,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from './format';
import {
  gregorianToJalali,
  JALALI_MONTH_NAMES,
  jalaliMonthLength,
  jalaliPartsToIso,
  jalaliToGregorian,
  parseAnyDateToLocalDate,
  todayJalaliParts,
} from './jalali';
import { sanitizeExportFileName } from './exportEngine';
import {
  buildPdfBlobFromRasterPages,
  canvasToRasterPage,
  createHiResCanvas,
  PDF_A4_PORTRAIT_PT,
  PDF_FONT_FAMILY,
  PdfRasterPageInput,
  triggerImmediateIframePrint,
  wrapTextLines,
} from './pdfExporter';
import { detectRuntimePlatform, saveBinaryFile, SaveFileOutcome } from './platformBridge';

export type OfficeActivityPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface OfficeActivityBucket {
  key: string;
  label: string;
  shortLabel: string;
  sentDocs: number;
  otherDocs: number;
  actions: number;
  otherEvents: number;
  total: number;
}

export interface OfficeActivityTimelineRow {
  id: string;
  dateIso: string;
  displayDate: string;
  category: 'نامه صادره' | 'نامه وارده' | 'سایر اسناد' | 'اقدام و پیگیری' | 'صورت‌وضعیت و کارکرد فنی' | 'سایر فعالیت‌ها';
  title: string;
  detail: string;
  status: string;
}

export interface OfficeActivityReportData {
  period: OfficeActivityPeriod;
  periodLabel: string;
  rangeLabel: string;
  startDate: Date;
  endDate: Date;
  totalDocuments: number;
  sentDocuments: DocumentItem[];
  incomingDocuments: DocumentItem[];
  otherDocuments: DocumentItem[];
  documentsInPeriod: DocumentItem[];
  actionsInPeriod: ActionItem[];
  completedActionsInPeriod: ActionItem[];
  importantActionsInPeriod: ActionItem[];
  activeProjects: Project[];
  projectsTouchedInPeriod: Project[];
  statementsInPeriod: ProgressStatement[];
  generatedStatementsInPeriod: ProjectGeneratedStatement[];
  approvedExecutionReportsInPeriod: WorkOrderExecutionReport[];
  paymentsInPeriod: PaymentRecord[];
  activitiesInPeriod: ActivityLog[];
  timelineRows: OfficeActivityTimelineRow[];
  buckets: OfficeActivityBucket[];
  categoryBars: Array<{ label: string; count: number; color: string }>;
}

export interface OfficeActivityExportSelection {
  includeSummaryKpis: boolean;
  includeTimelineBarChart: boolean;
  includeCategoryBreakdown: boolean;
  includeDocumentsTable: boolean;
  includeImportantActions: boolean;
  includeActiveProjects: boolean;
  includeChronologicalLog: boolean;
}

export const DEFAULT_OFFICE_ACTIVITY_EXPORT_SELECTION: OfficeActivityExportSelection = {
  includeSummaryKpis: true,
  includeTimelineBarChart: true,
  includeCategoryBreakdown: true,
  includeDocumentsTable: true,
  includeImportantActions: true,
  includeActiveProjects: true,
  includeChronologicalLog: false,
};

export function hasAnyOfficeActivitySection(sel: OfficeActivityExportSelection): boolean {
  return Boolean(
    sel.includeSummaryKpis ||
      sel.includeTimelineBarChart ||
      sel.includeCategoryBreakdown ||
      sel.includeDocumentsTable ||
      sel.includeImportantActions ||
      sel.includeActiveProjects ||
      sel.includeChronologicalLog
  );
}

const WEEKDAY_FULL = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'] as const;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

function addDays(d: Date, delta: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
}

function getPersianWeekdayIndex(d: Date): number {
  return (d.getDay() + 1) % 7; // 0=Sat .. 6=Fri
}

export function resolveOfficeActivityWindow(
  period: OfficeActivityPeriod,
  offset: number
): {
  startDate: Date;
  endDate: Date;
  periodLabel: string;
  rangeLabel: string;
  jalaliYear: number;
  jalaliMonth: number;
} {
  const now = new Date();
  const today = startOfDay(now);

  if (period === 'daily') {
    const target = addDays(today, offset);
    const jp = gregorianToJalali(target.getFullYear(), target.getMonth() + 1, target.getDate());
    const wd = WEEKDAY_FULL[getPersianWeekdayIndex(target)];
    const formatted = `${wd} ${toPersianDigits(jp.jd)} ${JALALI_MONTH_NAMES[jp.jm - 1]} ${toPersianDigits(jp.jy)}`;
    return {
      startDate: startOfDay(target),
      endDate: endOfDay(target),
      periodLabel: `گزارش روزانه — ${formatted}`,
      rangeLabel: formatted,
      jalaliYear: jp.jy,
      jalaliMonth: jp.jm,
    };
  }

  if (period === 'weekly') {
    const currentWd = getPersianWeekdayIndex(today);
    const saturday = addDays(today, -currentWd + offset * 7);
    const friday = addDays(saturday, 6);
    const sJp = gregorianToJalali(saturday.getFullYear(), saturday.getMonth() + 1, saturday.getDate());
    const eJp = gregorianToJalali(friday.getFullYear(), friday.getMonth() + 1, friday.getDate());
    const rangeLabel = `${toPersianDigits(sJp.jd)} ${JALALI_MONTH_NAMES[sJp.jm - 1]} تا ${toPersianDigits(eJp.jd)} ${JALALI_MONTH_NAMES[eJp.jm - 1]} ${toPersianDigits(eJp.jy)}`;
    return {
      startDate: startOfDay(saturday),
      endDate: endOfDay(friday),
      periodLabel: `گزارش هفتگی — ${rangeLabel}`,
      rangeLabel,
      jalaliYear: sJp.jy,
      jalaliMonth: sJp.jm,
    };
  }

  if (period === 'monthly') {
    const tJp = todayJalaliParts();
    const totalMonths = tJp.jy * 12 + (tJp.jm - 1) + offset;
    const jy = Math.floor(totalMonths / 12);
    const jm = ((totalMonths % 12) + 12) % 12 + 1;
    const monthLen = jalaliMonthLength(jy, jm);
    const gStart = jalaliToGregorian(jy, jm, 1);
    const gEnd = jalaliToGregorian(jy, jm, monthLen);
    const startDate = startOfDay(new Date(gStart.gy, gStart.gm - 1, gStart.gd));
    const endDate = endOfDay(new Date(gEnd.gy, gEnd.gm - 1, gEnd.gd));
    const rangeLabel = `${JALALI_MONTH_NAMES[jm - 1]} ${toPersianDigits(jy)}`;
    return {
      startDate,
      endDate,
      periodLabel: `گزارش ماهانه — ${rangeLabel}`,
      rangeLabel,
      jalaliYear: jy,
      jalaliMonth: jm,
    };
  }

  // yearly
  const tJp = todayJalaliParts();
  const jy = tJp.jy + offset;
  const gStart = jalaliToGregorian(jy, 1, 1);
  const lastDay = jalaliMonthLength(jy, 12);
  const gEnd = jalaliToGregorian(jy, 12, lastDay);
  const startDate = startOfDay(new Date(gStart.gy, gStart.gm - 1, gStart.gd));
  const endDate = endOfDay(new Date(gEnd.gy, gEnd.gm - 1, gEnd.gd));
  const rangeLabel = `سال ${toPersianDigits(jy)}`;
  return {
    startDate,
    endDate,
    periodLabel: `گزارش سالانه — ${rangeLabel}`,
    rangeLabel,
    jalaliYear: jy,
    jalaliMonth: 1,
  };
}

function isSentDocument(doc: DocumentItem): boolean {
  return doc.category === 'نامه صادره' || doc.partyRole === 'گیرنده';
}

function isIncomingDocument(doc: DocumentItem): boolean {
  return doc.category === 'نامه وارده' || doc.partyRole === 'فرستنده';
}

function inRange(dateStr: string | undefined, start: Date, end: Date): Date | null {
  const parsed = parseAnyDateToLocalDate(dateStr);
  if (!parsed) return null;
  if (parsed.getTime() >= start.getTime() && parsed.getTime() <= end.getTime()) {
    return parsed;
  }
  return null;
}

export function buildOfficeActivityReport(params: {
  period: OfficeActivityPeriod;
  offset: number;
  projects: Project[];
  documents: DocumentItem[];
  actions: ActionItem[];
  statements: ProgressStatement[];
  projectStatements?: ProjectGeneratedStatement[];
  executionReports?: WorkOrderExecutionReport[];
  payments?: PaymentRecord[];
  activities: ActivityLog[];
}): OfficeActivityReportData {
  const win = resolveOfficeActivityWindow(params.period, params.offset);
  const { startDate, endDate } = win;

  const projectMap = new Map(params.projects.map((p) => [p.id, p]));

  const documentsInPeriod = params.documents
    .filter((d) => Boolean(inRange(d.date || d.createdAt, startDate, endDate)))
    .sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));

  const sentDocuments = documentsInPeriod.filter(isSentDocument);
  const incomingDocuments = documentsInPeriod.filter((d) => !isSentDocument(d) && isIncomingDocument(d));
  const otherDocuments = documentsInPeriod.filter((d) => !isSentDocument(d) && !isIncomingDocument(d));

  const actionsInPeriod = params.actions
    .filter((a) =>
      Boolean(
        inRange(a.completedDate, startDate, endDate) ||
          inRange(a.registeredDate, startDate, endDate) ||
          inRange(a.updatedAt, startDate, endDate)
      )
    )
    .sort((a, b) => (b.updatedAt || b.registeredDate).localeCompare(a.updatedAt || a.registeredDate));

  const completedActionsInPeriod = actionsInPeriod.filter((a) => a.status === 'تکمیل‌شده');
  const importantActionsInPeriod = actionsInPeriod.filter(
    (a) => a.priority === 'فوری' || a.status === 'عقب‌افتاده' || a.status === 'تکمیل‌شده'
  );

  const activeProjects = params.projects.filter(
    (p) => p.status !== 'تکمیل‌شده' && p.status !== 'متوقف'
  );

  const projectsTouchedInPeriod = params.projects.filter((p) =>
    Boolean(inRange(p.updatedAt || p.createdAt, startDate, endDate))
  );

  const statementsInPeriod = params.statements.filter((s) =>
    Boolean(inRange(s.receiptDate || s.createdAt, startDate, endDate))
  );

  const generatedStatementsInPeriod = (params.projectStatements ?? []).filter(
    (s) =>
      s &&
      s.status !== 'لغوشده' &&
      Boolean(inRange(s.issuanceMetadata?.issuedDate || s.periodEnd || s.createdAt, startDate, endDate))
  );

  const approvedExecutionReportsInPeriod = (params.executionReports ?? []).filter(
    (r) =>
      r &&
      r.status === 'تأیید فنی' &&
      Boolean(inRange(r.reportDate || r.createdAt, startDate, endDate))
  );

  const paymentsInPeriod: PaymentRecord[] = [];

  const activitiesInPeriod = params.activities
    .filter((act) => Boolean(inRange(act.timestamp, startDate, endDate)))
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  // Build period buckets for full bar chart
  const buckets: OfficeActivityBucket[] = [];

  if (params.period === 'daily') {
    const defs = [
      { key: 'sent', label: 'نامه‌های صادره و ارسال‌شده', shortLabel: 'صادره', sentDocs: sentDocuments.length, otherDocs: 0, actions: 0, otherEvents: 0 },
      { key: 'incoming', label: 'نامه‌های وارده', shortLabel: 'وارده', sentDocs: 0, otherDocs: incomingDocuments.length, actions: 0, otherEvents: 0 },
      { key: 'otherDocs', label: 'سایر اسناد و صورتجلسات', shortLabel: 'سایر اسناد', sentDocs: 0, otherDocs: otherDocuments.length, actions: 0, otherEvents: 0 },
      { key: 'actionsDone', label: 'اقدامات تکمیل‌شده', shortLabel: 'اقدام تکمیل', sentDocs: 0, otherDocs: 0, actions: completedActionsInPeriod.length, otherEvents: 0 },
      { key: 'actionsOpen', label: 'اقدامات ثبت‌شده / در پیگیری', shortLabel: 'در پیگیری', sentDocs: 0, otherDocs: 0, actions: Math.max(0, actionsInPeriod.length - completedActionsInPeriod.length), otherEvents: 0 },
      { key: 'financial', label: 'صورت‌وضعیت و کارکرد فنی', shortLabel: 'فنی/ص‌وض', sentDocs: 0, otherDocs: 0, actions: 0, otherEvents: generatedStatementsInPeriod.length + approvedExecutionReportsInPeriod.length + statementsInPeriod.length },
      { key: 'logs', label: 'سایر رخدادهای ثبت‌شده', shortLabel: 'رخدادها', sentDocs: 0, otherDocs: 0, actions: 0, otherEvents: activitiesInPeriod.length },
    ];
    for (const d of defs) {
      buckets.push({
        ...d,
        total: d.sentDocs + d.otherDocs + d.actions + d.otherEvents,
      });
    }
  } else if (params.period === 'weekly') {
    for (let i = 0; i < 7; i += 1) {
      const day = addDays(startDate, i);
      const dayStart = startOfDay(day);
      const dayEnd = endOfDay(day);
      const jp = gregorianToJalali(day.getFullYear(), day.getMonth() + 1, day.getDate());
      const sentDocs = sentDocuments.filter((d) => Boolean(inRange(d.date || d.createdAt, dayStart, dayEnd))).length;
      const otherDocs = documentsInPeriod.filter((d) => !isSentDocument(d) && Boolean(inRange(d.date || d.createdAt, dayStart, dayEnd))).length;
      const acts = actionsInPeriod.filter((a) => Boolean(inRange(a.completedDate || a.registeredDate || a.updatedAt, dayStart, dayEnd))).length;
      const others =
        generatedStatementsInPeriod.filter((s) =>
          Boolean(inRange(s.issuanceMetadata?.issuedDate || s.periodEnd || s.createdAt, dayStart, dayEnd))
        ).length +
        approvedExecutionReportsInPeriod.filter((r) => Boolean(inRange(r.reportDate || r.createdAt, dayStart, dayEnd))).length +
        statementsInPeriod.filter((s) => Boolean(inRange(s.receiptDate || s.createdAt, dayStart, dayEnd))).length;
      buckets.push({
        key: `w-${i}`,
        label: `${WEEKDAY_FULL[i]} (${toPersianDigits(jp.jd)} ${JALALI_MONTH_NAMES[jp.jm - 1]})`,
        shortLabel: WEEKDAY_FULL[i],
        sentDocs,
        otherDocs,
        actions: acts,
        otherEvents: others,
        total: sentDocs + otherDocs + acts + others,
      });
    }
  } else if (params.period === 'monthly') {
    const monthLen = jalaliMonthLength(win.jalaliYear, win.jalaliMonth);
    const weekSpans: Array<[number, number, string]> = [
      [1, 7, 'هفته اول (۱ تا ۷)'],
      [8, 14, 'هفته دوم (۸ تا ۱۴)'],
      [15, 21, 'هفته سوم (۱۵ تا ۲۱)'],
      [22, 28, 'هفته چهارم (۲۲ تا ۲۸)'],
    ];
    if (monthLen > 28) {
      weekSpans.push([29, monthLen, `روزهای پایانی (۲۹ تا ${toPersianDigits(monthLen)})`]);
    }
    for (let i = 0; i < weekSpans.length; i += 1) {
      const [dFrom, dTo, label] = weekSpans[i];
      const gs = jalaliToGregorian(win.jalaliYear, win.jalaliMonth, dFrom);
      const ge = jalaliToGregorian(win.jalaliYear, win.jalaliMonth, dTo);
      const wStart = startOfDay(new Date(gs.gy, gs.gm - 1, gs.gd));
      const wEnd = endOfDay(new Date(ge.gy, ge.gm - 1, ge.gd));
      const sentDocs = sentDocuments.filter((d) => Boolean(inRange(d.date || d.createdAt, wStart, wEnd))).length;
      const otherDocs = documentsInPeriod.filter((d) => !isSentDocument(d) && Boolean(inRange(d.date || d.createdAt, wStart, wEnd))).length;
      const acts = actionsInPeriod.filter((a) => Boolean(inRange(a.completedDate || a.registeredDate || a.updatedAt, wStart, wEnd))).length;
      const others =
        generatedStatementsInPeriod.filter((s) =>
          Boolean(inRange(s.issuanceMetadata?.issuedDate || s.periodEnd || s.createdAt, wStart, wEnd))
        ).length +
        approvedExecutionReportsInPeriod.filter((r) => Boolean(inRange(r.reportDate || r.createdAt, wStart, wEnd))).length +
        statementsInPeriod.filter((s) => Boolean(inRange(s.receiptDate || s.createdAt, wStart, wEnd))).length;
      buckets.push({
        key: `m-${i}`,
        label,
        shortLabel: `هفته ${toPersianDigits(i + 1)}`,
        sentDocs,
        otherDocs,
        actions: acts,
        otherEvents: others,
        total: sentDocs + otherDocs + acts + others,
      });
    }
  } else {
    // yearly -> 12 Jalali months
    for (let m = 1; m <= 12; m += 1) {
      const mLen = jalaliMonthLength(win.jalaliYear, m);
      const gs = jalaliToGregorian(win.jalaliYear, m, 1);
      const ge = jalaliToGregorian(win.jalaliYear, m, mLen);
      const mStart = startOfDay(new Date(gs.gy, gs.gm - 1, gs.gd));
      const mEnd = endOfDay(new Date(ge.gy, ge.gm - 1, ge.gd));
      const sentDocs = sentDocuments.filter((d) => Boolean(inRange(d.date || d.createdAt, mStart, mEnd))).length;
      const otherDocs = documentsInPeriod.filter((d) => !isSentDocument(d) && Boolean(inRange(d.date || d.createdAt, mStart, mEnd))).length;
      const acts = actionsInPeriod.filter((a) => Boolean(inRange(a.completedDate || a.registeredDate || a.updatedAt, mStart, mEnd))).length;
      const others =
        generatedStatementsInPeriod.filter((s) =>
          Boolean(inRange(s.issuanceMetadata?.issuedDate || s.periodEnd || s.createdAt, mStart, mEnd))
        ).length +
        approvedExecutionReportsInPeriod.filter((r) => Boolean(inRange(r.reportDate || r.createdAt, mStart, mEnd))).length +
        statementsInPeriod.filter((s) => Boolean(inRange(s.receiptDate || s.createdAt, mStart, mEnd))).length;
      buckets.push({
        key: `y-${m}`,
        label: JALALI_MONTH_NAMES[m - 1],
        shortLabel: JALALI_MONTH_NAMES[m - 1],
        sentDocs,
        otherDocs,
        actions: acts,
        otherEvents: others,
        total: sentDocs + otherDocs + acts + others,
      });
    }
  }

  // Chronological unified timeline rows ("کی چه کاری انجام دادیم")
  const timelineRows: OfficeActivityTimelineRow[] = [];

  for (const doc of documentsInPeriod) {
    const proj = doc.projectId ? projectMap.get(doc.projectId) : undefined;
    const cat: OfficeActivityTimelineRow['category'] = isSentDocument(doc)
      ? 'نامه صادره'
      : isIncomingDocument(doc)
        ? 'نامه وارده'
        : 'سایر اسناد';
    const dStr = doc.date || doc.createdAt;
    timelineRows.push({
      id: `doc-${doc.id}`,
      dateIso: dStr,
      displayDate: formatJalaliDate(dStr),
      category: cat,
      title: `${doc.category}: ${doc.subject}`,
      detail: [
        doc.documentNumber ? `شماره ${doc.documentNumber}` : '',
        doc.senderOrReceiver ? `${doc.partyRole || 'طرف مکاتبه'}: ${doc.senderOrReceiver}` : '',
        proj ? `پروژه: ${proj.title}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      status: doc.status,
    });
  }

  for (const act of actionsInPeriod) {
    const proj = act.projectId ? projectMap.get(act.projectId) : undefined;
    const dStr = act.completedDate || act.registeredDate || act.updatedAt;
    timelineRows.push({
      id: `act-${act.id}`,
      dateIso: dStr,
      displayDate: formatJalaliDate(dStr),
      category: 'اقدام و پیگیری',
      title: act.title,
      detail: [
        act.followUpResult || act.description,
        proj ? `پروژه: ${proj.title}` : 'عمومی دفتر فنی',
      ]
        .filter(Boolean)
        .join(' · '),
      status: `${act.status} (${act.priority})`,
    });
  }

  for (const st of generatedStatementsInPeriod) {
    const proj = projectMap.get(st.projectId);
    const dStr = st.issuanceMetadata?.issuedDate || st.periodEnd || st.createdAt;
    timelineRows.push({
      id: `gst-${st.id}`,
      dateIso: dStr,
      displayDate: formatJalaliDate(dStr),
      category: 'صورت‌وضعیت و کارکرد فنی',
      title: `صورت‌وضعیت ${st.statementNumber} — ${proj?.title || st.projectSnapshot?.title || 'پروژه'}`,
      detail: `دوره: ${st.periodLabel || '—'} · ناظر: ${st.supervisorName || '—'}`,
      status: st.status,
    });
  }

  for (const rep of approvedExecutionReportsInPeriod) {
    const proj = projectMap.get(rep.projectId);
    const dStr = rep.reportDate || rep.createdAt;
    timelineRows.push({
      id: `exec-${rep.id}`,
      dateIso: dStr,
      displayDate: formatJalaliDate(dStr),
      category: 'صورت‌وضعیت و کارکرد فنی',
      title: `کارکرد فنی مرحله ${rep.reportNumber || ''} — ${proj?.title || 'پروژه'}`,
      detail: rep.description || 'گزارش اجرای تأییدشده فنی',
      status: rep.status,
    });
  }

  for (const st of statementsInPeriod) {
    const dStr = st.receiptDate || st.createdAt;
    timelineRows.push({
      id: `st-${st.id}`,
      dateIso: dStr,
      displayDate: formatJalaliDate(dStr),
      category: 'صورت‌وضعیت و کارکرد فنی',
      title: `صورت‌وضعیت بایگانی شماره ${st.statementNumber} — ${st.projectTitle}`,
      detail: `پیمانکار: ${st.contractorName || '—'} · نوع: ${st.statementType}`,
      status: st.status,
    });
  }

  // Also include recent non-redundant activity logs if timeline is sparse
  for (const log of activitiesInPeriod.slice(0, 40)) {
    timelineRows.push({
      id: `log-${log.id}`,
      dateIso: log.timestamp,
      displayDate: formatJalaliDateTime(log.timestamp),
      category: 'سایر فعالیت‌ها',
      title: `${log.action}: ${log.summary}`,
      detail: `بخش: ${log.entityType}`,
      status: 'ثبت‌شده',
    });
  }

  timelineRows.sort((a, b) => (b.dateIso || '').localeCompare(a.dateIso || ''));

  const categoryBars = [
    { label: 'نامه‌های صادره (ارسال‌شده)', count: sentDocuments.length, color: '#243B5A' },
    { label: 'نامه‌های وارده', count: incomingDocuments.length, color: '#354F73' },
    { label: 'سایر اسناد و مکاتبات', count: otherDocuments.length, color: '#647996' },
    { label: 'اقدامات تکمیل‌شده', count: completedActionsInPeriod.length, color: '#2D6A4F' },
    {
      label: 'سایر اقدامات و پیگیری‌ها',
      count: Math.max(0, actionsInPeriod.length - completedActionsInPeriod.length),
      color: '#B38834',
    },
    {
      label: 'صورت‌وضعیت‌ها و کارکردهای فنی',
      count: generatedStatementsInPeriod.length + approvedExecutionReportsInPeriod.length + statementsInPeriod.length,
      color: '#7D5A2A',
    },
    { label: 'پروژه‌های در دست اقدام', count: activeProjects.length, color: '#2E524E' },
  ];

  return {
    period: params.period,
    periodLabel: win.periodLabel,
    rangeLabel: win.rangeLabel,
    startDate,
    endDate,
    totalDocuments: documentsInPeriod.length,
    sentDocuments,
    incomingDocuments,
    otherDocuments,
    documentsInPeriod,
    actionsInPeriod,
    completedActionsInPeriod,
    importantActionsInPeriod,
    activeProjects,
    projectsTouchedInPeriod,
    statementsInPeriod,
    generatedStatementsInPeriod,
    approvedExecutionReportsInPeriod,
    paymentsInPeriod,
    activitiesInPeriod,
    timelineRows,
    buckets,
    categoryBars,
  };
}

export function buildOfficeActivityPrintHtml(
  data: OfficeActivityReportData,
  selection: OfficeActivityExportSelection,
  letterhead: LetterheadConfig,
  reportNumber: string
): string {
  const maxBucket = Math.max(1, ...data.buckets.map((b) => b.total));
  const maxCat = Math.max(1, ...data.categoryBars.map((c) => c.count));

  const kpiHtml = selection.includeSummaryKpis
    ? `
      <div class="section">
        <div class="sec-title">خلاصه آماری عملکرد دفتر فنی (${sanitizeCsvOrXml(data.rangeLabel)})</div>
        <div class="kpi-grid">
          <div class="kpi"><div class="k-lbl">کل نامه‌ها و اسناد ثبت‌شده</div><div class="k-val">${sanitizeCsvOrXml(toPersianDigits(data.totalDocuments))} فقره</div><div class="k-sub">صادره: ${sanitizeCsvOrXml(toPersianDigits(data.sentDocuments.length))} · وارده: ${sanitizeCsvOrXml(toPersianDigits(data.incomingDocuments.length))}</div></div>
          <div class="kpi"><div class="k-lbl">اقدامات و پیگیری‌ها</div><div class="k-val">${sanitizeCsvOrXml(toPersianDigits(data.actionsInPeriod.length))} مورد</div><div class="k-sub">تکمیل‌شده: ${sanitizeCsvOrXml(toPersianDigits(data.completedActionsInPeriod.length))} · مهم: ${sanitizeCsvOrXml(toPersianDigits(data.importantActionsInPeriod.length))}</div></div>
          <div class="kpi"><div class="k-lbl">پروژه‌های در دست اقدام</div><div class="k-val">${sanitizeCsvOrXml(toPersianDigits(data.activeProjects.length))} پروژه</div><div class="k-sub">به‌روزشده در بازه: ${sanitizeCsvOrXml(toPersianDigits(data.projectsTouchedInPeriod.length))}</div></div>
          <div class="kpi"><div class="k-lbl">صورت‌وضعیت و کارکرد فنی</div><div class="k-val">${sanitizeCsvOrXml(toPersianDigits(data.generatedStatementsInPeriod.length + data.approvedExecutionReportsInPeriod.length + data.statementsInPeriod.length))} مورد</div><div class="k-sub">ص‌وض: ${sanitizeCsvOrXml(toPersianDigits(data.generatedStatementsInPeriod.length + data.statementsInPeriod.length))} · کارکرد فنی: ${sanitizeCsvOrXml(toPersianDigits(data.approvedExecutionReportsInPeriod.length))}</div></div>
        </div>
      </div>
    `
    : '';

  const timelineChartHtml = selection.includeTimelineBarChart
    ? `
      <div class="section">
        <div class="sec-title">نمودار میله‌ای کامل فعالیت‌ها در بازه (${sanitizeCsvOrXml(data.rangeLabel)})</div>
        <div class="box">
          ${data.buckets
            .map((b) => {
              const pct = b.total > 0 ? Math.max(4, Math.round((b.total / maxBucket) * 100)) : 0;
              return `
                <div class="bar-row">
                  <div class="bar-head">
                    <span><strong>${sanitizeCsvOrXml(b.label)}</strong></span>
                    <span class="num">${sanitizeCsvOrXml(toPersianDigits(b.total))} مورد (صادره: ${sanitizeCsvOrXml(toPersianDigits(b.sentDocs))} · سایر اسناد: ${sanitizeCsvOrXml(toPersianDigits(b.otherDocs))} · اقدامات: ${sanitizeCsvOrXml(toPersianDigits(b.actions))})</span>
                  </div>
                  <div class="track"><div class="fill" style="width:${pct}%;background:#243B5A;"></div></div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `
    : '';

  const categoryHtml = selection.includeCategoryBreakdown
    ? `
      <div class="section">
        <div class="sec-title">تفکیک حجم کار به تفکیک نوع فعالیت</div>
        <div class="box">
          ${data.categoryBars
            .map((c) => {
              const pct = c.count > 0 ? Math.max(4, Math.round((c.count / maxCat) * 100)) : 0;
              return `
                <div class="bar-row">
                  <div class="bar-head">
                    <span>${sanitizeCsvOrXml(c.label)}</span>
                    <span class="num">${sanitizeCsvOrXml(toPersianDigits(c.count))} مورد</span>
                  </div>
                  <div class="track"><div class="fill" style="width:${pct}%;background:${c.color};"></div></div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `
    : '';

  const docsHtml = selection.includeDocumentsTable
    ? `
      <div class="section">
        <div class="sec-title">فهرست نامه‌های ثبت‌شده و ارسال‌شده (${sanitizeCsvOrXml(toPersianDigits(data.documentsInPeriod.length))} فقره)</div>
        ${
          data.documentsInPeriod.length === 0
            ? '<div class="empty">در این بازه زمانی نامه‌ای ثبت نشده است.</div>'
            : `<table class="tbl">
                <thead><tr><th>تاریخ</th><th>نوع سند</th><th>شماره</th><th>موضوع</th><th>فرستنده / گیرنده</th><th>وضعیت</th></tr></thead>
                <tbody>
                  ${data.documentsInPeriod
                    .map(
                      (d) => `<tr>
                        <td>${sanitizeCsvOrXml(formatJalaliDate(d.date))}</td>
                        <td>${sanitizeCsvOrXml(d.category)}</td>
                        <td>${sanitizeCsvOrXml(d.documentNumber || d.systemDocumentNumber || '—')}</td>
                        <td>${sanitizeCsvOrXml(d.subject)}</td>
                        <td>${sanitizeCsvOrXml(d.senderOrReceiver || '—')}</td>
                        <td>${sanitizeCsvOrXml(d.status)}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
        }
      </div>
    `
    : '';

  const actionsHtml = selection.includeImportantActions
    ? `
      <div class="section">
        <div class="sec-title">اقدامات مهم و پیگیری‌های بازه (${sanitizeCsvOrXml(toPersianDigits(data.actionsInPeriod.length))} مورد)</div>
        ${
          data.actionsInPeriod.length === 0
            ? '<div class="empty">در این بازه زمانی اقدامی ثبت یا تکمیل نشده است.</div>'
            : `<table class="tbl">
                <thead><tr><th>تاریخ ثبت / انجام</th><th>عنوان اقدام</th><th>اولویت</th><th>وضعیت</th><th>نتیجه پیگیری</th></tr></thead>
                <tbody>
                  ${data.actionsInPeriod
                    .map(
                      (a) => `<tr>
                        <td>${sanitizeCsvOrXml(formatJalaliDate(a.completedDate || a.registeredDate))}</td>
                        <td>${sanitizeCsvOrXml(a.title)}</td>
                        <td>${sanitizeCsvOrXml(a.priority)}</td>
                        <td>${sanitizeCsvOrXml(a.status)}</td>
                        <td>${sanitizeCsvOrXml(a.followUpResult || a.description || '—')}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
        }
      </div>
    `
    : '';

  const projectsHtml = selection.includeActiveProjects
    ? `
      <div class="section">
        <div class="sec-title">پروژه‌های در دست اقدام دفتر فنی (${sanitizeCsvOrXml(toPersianDigits(data.activeProjects.length))} پروژه)</div>
        ${
          data.activeProjects.length === 0
            ? '<div class="empty">پروژه فعالی در دست اقدام ثبت نشده است.</div>'
            : `<table class="tbl">
                <thead><tr><th>کد پروژه</th><th>عنوان پروژه</th><th>نوع</th><th>وضعیت</th><th>پیشرفت فیزیکی</th></tr></thead>
                <tbody>
                  ${data.activeProjects
                    .map(
                      (p) => `<tr>
                        <td>${sanitizeCsvOrXml(p.code)}</td>
                        <td>${sanitizeCsvOrXml(p.title)}</td>
                        <td>${sanitizeCsvOrXml(p.type)}</td>
                        <td>${sanitizeCsvOrXml(p.status)}</td>
                        <td>${sanitizeCsvOrXml(toPersianDigits(p.physicalProgress))}٪</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
        }
      </div>
    `
    : '';

  const logHtml = selection.includeChronologicalLog
    ? `
      <div class="section">
        <div class="sec-title">تاریخچه زمانی کارهای انجام‌شده (کی چه کاری انجام شد)</div>
        ${
          data.timelineRows.length === 0
            ? '<div class="empty">رخدادی در این بازه ثبت نشده است.</div>'
            : `<table class="tbl">
                <thead><tr><th>زمان</th><th>دسته</th><th>شرح فعالیت</th><th>جزئیات</th><th>وضعیت</th></tr></thead>
                <tbody>
                  ${data.timelineRows
                    .slice(0, 60)
                    .map(
                      (r) => `<tr>
                        <td>${sanitizeCsvOrXml(r.displayDate)}</td>
                        <td>${sanitizeCsvOrXml(r.category)}</td>
                        <td>${sanitizeCsvOrXml(r.title)}</td>
                        <td>${sanitizeCsvOrXml(r.detail || '—')}</td>
                        <td>${sanitizeCsvOrXml(r.status)}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
        }
      </div>
    `
    : '';

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${sanitizeCsvOrXml(data.periodLabel)}</title>
  <style>
    @page { size: A4 portrait; margin: 11mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Tahoma, Vazirmatn, Arial, sans-serif; color: #1D3250; background: #FFFFFF; font-size: 10.5px; line-height: 1.65; }
    .head { border-bottom: 2px solid #243B5A; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
    .org { font-size: 13px; font-weight: 800; color: #243B5A; }
    .unit { font-size: 10.5px; color: #354F73; }
    .title { font-size: 14px; font-weight: 800; color: #1D3250; margin-top: 4px; }
    .meta { text-align: left; font-size: 9.5px; color: #5B6573; }
    .section { margin-bottom: 13px; }
    .sec-title { font-size: 11.5px; font-weight: 800; color: #243B5A; border-right: 3px solid #243B5A; padding-right: 7px; margin-bottom: 7px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 7px; }
    .kpi { border: 1px solid #DFD9CA; background: #FAF8F3; border-radius: 7px; padding: 7px 9px; }
    .k-lbl { font-size: 9px; color: #5B6573; }
    .k-val { font-size: 13px; font-weight: 800; color: #1D3250; margin-top: 2px; }
    .k-sub { font-size: 8.5px; color: #2D6A4F; margin-top: 2px; }
    .box { border: 1px solid #E2DDD0; border-radius: 7px; padding: 9px 10px; }
    .bar-row { margin-bottom: 7px; }
    .bar-head { display: flex; justify-content: space-between; gap: 8px; font-size: 9.5px; margin-bottom: 3px; }
    .track { height: 9px; background: #EFECE4; border-radius: 4px; overflow: hidden; }
    .fill { height: 100%; border-radius: 4px; }
    .num { font-weight: 700; white-space: nowrap; }
    .tbl { width: 100%; border-collapse: collapse; font-size: 9.5px; }
    .tbl th { background: #243B5A; color: #FFFFFF; border: 1px solid #1D3250; padding: 5px 6px; text-align: right; }
    .tbl td { border: 1px solid #DFD9CA; padding: 5px 6px; vertical-align: top; }
    .tbl tbody tr:nth-child(even) { background: #FAF8F3; }
    .empty { border: 1px dashed #D4CEBF; border-radius: 6px; padding: 10px; text-align: center; color: #788290; }
  </style>
</head>
<body>
  <div class="head">
    <div>
      <div class="org">${sanitizeCsvOrXml(letterhead.organizationName || 'دفتر فنی اداره گلزار شهدا')}</div>
      <div class="unit">${sanitizeCsvOrXml(letterhead.unitName || '')}</div>
      <div class="title">گزارش عملکرد و اقدامات دفتر فنی — ${sanitizeCsvOrXml(data.periodLabel)}</div>
    </div>
    <div class="meta">
      <div>تاریخ تهیه: ${sanitizeCsvOrXml(formatJalaliDate(todayIsoDate()))}</div>
      <div>شماره گزارش: ${sanitizeCsvOrXml(reportNumber)}</div>
    </div>
  </div>
  ${kpiHtml}
  ${timelineChartHtml}
  ${categoryHtml}
  ${docsHtml}
  ${actionsHtml}
  ${projectsHtml}
  ${logHtml}
</body>
</html>`;
}

export async function exportOfficeActivityPdf(
  data: OfficeActivityReportData,
  selection: OfficeActivityExportSelection,
  letterhead: LetterheadConfig,
  reportNumber: string
): Promise<SaveFileOutcome> {
  const pages: PdfRasterPageInput[] = [];
  const pageW = 1240;
  const pageH = 1754;
  const marginX = 64;
  const contentW = pageW - marginX * 2;
  const maxY = pageH - 72;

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

    ctx.fillStyle = '#243B5A';
    ctx.fillRect(0, 0, pageW, 110);
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 26px ${PDF_FONT_FAMILY}`;
    ctx.fillText(
      continued
        ? `گزارش عملکرد دفتر فنی — ${data.rangeLabel} (ادامه)`
        : `گزارش عملکرد و اقدامات دفتر فنی — ${data.rangeLabel}`,
      pageW - marginX,
      48
    );

    ctx.fillStyle = '#D6E2F0';
    ctx.font = `500 16px ${PDF_FONT_FAMILY}`;
    ctx.fillText(
      `${letterhead.organizationName || 'دفتر فنی اداره گلزار شهدا'} · شماره: ${reportNumber} · تاریخ: ${formatJalaliDate(todayIsoDate())}`,
      pageW - marginX,
      84
    );

    y = 142;
  };

  const ensureSpace = (needed: number) => {
    if (!hasPage || y + needed > maxY) startNewPage(hasPage);
  };

  const drawHeading = (text: string) => {
    ensureSpace(54);
    ctx.fillStyle = '#243B5A';
    ctx.fillRect(pageW - marginX - 6, y, 6, 28);
    ctx.textAlign = 'right';
    ctx.font = `700 21px ${PDF_FONT_FAMILY}`;
    ctx.fillText(text, pageW - marginX - 18, y + 22);
    y += 44;
  };

  startNewPage(false);

  if (selection.includeSummaryKpis) {
    drawHeading(`خلاصه آماری عملکرد دفتر فنی (${data.rangeLabel})`);
    const cardW = (contentW - 36) / 4;
    const cardH = 104;
    const cards = [
      {
        label: 'کل نامه‌های ثبت‌شده',
        val: `${toPersianDigits(data.totalDocuments)} فقره`,
        sub: `صادره: ${toPersianDigits(data.sentDocuments.length)} · وارده: ${toPersianDigits(data.incomingDocuments.length)}`,
      },
      {
        label: 'اقدامات و پیگیری‌ها',
        val: `${toPersianDigits(data.actionsInPeriod.length)} مورد`,
        sub: `تکمیل‌شده: ${toPersianDigits(data.completedActionsInPeriod.length)}`,
      },
      {
        label: 'پروژه‌های در دست اقدام',
        val: `${toPersianDigits(data.activeProjects.length)} پروژه`,
        sub: `به‌روزشده در بازه: ${toPersianDigits(data.projectsTouchedInPeriod.length)}`,
      },
      {
        label: 'صورت‌وضعیت و کارکرد فنی',
        val: `${toPersianDigits(data.generatedStatementsInPeriod.length + data.approvedExecutionReportsInPeriod.length + data.statementsInPeriod.length)} مورد`,
        sub: `ص‌وض: ${toPersianDigits(data.generatedStatementsInPeriod.length + data.statementsInPeriod.length)} · کارکرد فنی: ${toPersianDigits(data.approvedExecutionReportsInPeriod.length)}`,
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
      ctx.font = `600 14px ${PDF_FONT_FAMILY}`;
      ctx.fillText(c.label, x + cardW - 14, y + 28);

      ctx.fillStyle = '#1D3250';
      ctx.font = `700 22px ${PDF_FONT_FAMILY}`;
      ctx.fillText(c.val, x + cardW - 14, y + 62);

      ctx.fillStyle = '#2D6A4F';
      ctx.font = `500 13px ${PDF_FONT_FAMILY}`;
      ctx.fillText(c.sub, x + cardW - 14, y + 88);
    });
    y += cardH + 34;
  }

  if (selection.includeTimelineBarChart) {
    drawHeading(`نمودار میله‌ای کامل فعالیت‌ها (${data.rangeLabel})`);
    const maxVal = Math.max(1, ...data.buckets.map((b) => b.total));
    for (const b of data.buckets) {
      ensureSpace(56);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#1D3250';
      ctx.font = `600 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(b.label, pageW - marginX, y + 18);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#243B5A';
      ctx.font = `700 14px ${PDF_FONT_FAMILY}`;
      ctx.fillText(
        `${toPersianDigits(b.total)} مورد (صادره ${toPersianDigits(b.sentDocs)} · سایر اسناد ${toPersianDigits(b.otherDocs)} · اقدامات ${toPersianDigits(b.actions)})`,
        marginX,
        y + 18
      );

      ctx.fillStyle = '#EFECE4';
      ctx.fillRect(marginX, y + 26, contentW, 16);
      if (b.total > 0) {
        const w = Math.max(10, Math.round((b.total / maxVal) * contentW));
        ctx.fillStyle = '#243B5A';
        ctx.fillRect(pageW - marginX - w, y + 26, w, 16);
      }
      y += 54;
    }
    y += 16;
  }

  if (selection.includeCategoryBreakdown) {
    drawHeading('تفکیک فعالیت‌ها به تفکیک موضوع');
    const maxVal = Math.max(1, ...data.categoryBars.map((c) => c.count));
    for (const c of data.categoryBars) {
      ensureSpace(52);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#1D3250';
      ctx.font = `600 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(c.label, pageW - marginX, y + 17);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#2E524E';
      ctx.font = `700 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(`${toPersianDigits(c.count)} مورد`, marginX, y + 17);

      ctx.fillStyle = '#EFECE4';
      ctx.fillRect(marginX, y + 25, contentW, 14);
      if (c.count > 0) {
        const w = Math.max(10, Math.round((c.count / maxVal) * contentW));
        ctx.fillStyle = c.color;
        ctx.fillRect(pageW - marginX - w, y + 25, w, 14);
      }
      y += 50;
    }
    y += 16;
  }

  const drawSimpleList = (title: string, rows: Array<{ right: string; sub: string; left: string }>) => {
    drawHeading(title);
    if (rows.length === 0) {
      ensureSpace(44);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#788290';
      ctx.font = `500 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText('موردی در این بازه ثبت نشده است.', pageW / 2, y + 24);
      y += 48;
      return;
    }
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      ctx.font = `700 15px ${PDF_FONT_FAMILY}`;
      const titleLines = wrapTextLines(ctx, r.right, contentW - 260);
      const rowH = Math.max(54, titleLines.length * 22 + 30);
      ensureSpace(rowH + 6);
      ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#FAF8F3';
      ctx.strokeStyle = '#E5E0D5';
      ctx.lineWidth = 1;
      ctx.fillRect(marginX, y, contentW, rowH);
      ctx.strokeRect(marginX, y, contentW, rowH);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#1D3250';
      ctx.font = `700 15px ${PDF_FONT_FAMILY}`;
      ctx.fillText(titleLines[0] || '', pageW - marginX - 14, y + 24);

      ctx.fillStyle = '#5B6573';
      ctx.font = `500 13px ${PDF_FONT_FAMILY}`;
      const subText = r.sub.length > 78 ? `${r.sub.slice(0, 78)}…` : r.sub;
      ctx.fillText(subText, pageW - marginX - 14, y + 46);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#243B5A';
      ctx.font = `600 13px ${PDF_FONT_FAMILY}`;
      ctx.fillText(r.left, marginX + 14, y + 32);

      y += rowH;
    }
    y += 22;
  };

  if (selection.includeDocumentsTable) {
    drawSimpleList(
      `نامه‌های ثبت‌شده و ارسال‌شده (${toPersianDigits(data.documentsInPeriod.length)} فقره)`,
      data.documentsInPeriod.map((d) => ({
        right: `${d.category}: ${d.subject}`,
        sub: `${d.documentNumber ? `شماره ${d.documentNumber} · ` : ''}${d.senderOrReceiver || '—'}`,
        left: `${formatJalaliDate(d.date)} · ${d.status}`,
      }))
    );
  }

  if (selection.includeImportantActions) {
    drawSimpleList(
      `اقدامات و پیگیری‌های بازه (${toPersianDigits(data.actionsInPeriod.length)} مورد)`,
      data.actionsInPeriod.map((a) => ({
        right: a.title,
        sub: a.followUpResult || a.description || '—',
        left: `${formatJalaliDate(a.completedDate || a.registeredDate)} · ${a.status}`,
      }))
    );
  }

  if (selection.includeActiveProjects) {
    drawSimpleList(
      `پروژه‌های در دست اقدام (${toPersianDigits(data.activeProjects.length)} پروژه)`,
      data.activeProjects.map((p) => ({
        right: `${p.code} — ${p.title}`,
        sub: `${p.type} · ${p.location || p.responsibleDepartment || 'دفتر فنی'}`,
        left: `${p.status} · ${toPersianDigits(p.physicalProgress)}٪`,
      }))
    );
  }

  if (selection.includeChronologicalLog) {
    drawSimpleList(
      'تاریخچه زمانی کارهای انجام‌شده',
      data.timelineRows.slice(0, 40).map((r) => ({
        right: `${r.category} — ${r.title}`,
        sub: r.detail || '—',
        left: r.displayDate,
      }))
    );
  }

  if (hasPage) {
    pages.push(canvasToRasterPage(currentCanvas, PDF_A4_PORTRAIT_PT));
  }

  const blob = buildPdfBlobFromRasterPages(pages);
  const safeName = sanitizeExportFileName(
    `گزارش-عملکرد-دفتر-فنی-${data.period}-${todayJalaliFileStamp()}`,
    '.pdf'
  );
  return saveBinaryFile(blob, safeName, 'exports', 'application/pdf');
}

export async function printOfficeActivityReport(
  data: OfficeActivityReportData,
  selection: OfficeActivityExportSelection,
  letterhead: LetterheadConfig,
  reportNumber: string
): Promise<SaveFileOutcome | void> {
  const html = buildOfficeActivityPrintHtml(data, selection, letterhead, reportNumber);
  if (detectRuntimePlatform() === 'android') {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return saveBinaryFile(
      blob,
      sanitizeExportFileName(`گزارش-عملکرد-دفتر-فنی-${data.period}-${todayJalaliFileStamp()}`, '.html'),
      'exports',
      'text/html;charset=utf-8'
    );
  }
  return triggerImmediateIframePrint(html);
}
