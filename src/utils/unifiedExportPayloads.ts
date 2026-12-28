import { ActionItem, LetterheadConfig, Project } from '../types';
import { ExportTablePayload } from './exportEngine';
import {
  formatJalaliDate,
  formatRial,
  isOverdue,
  isUpcomingDeadline,
  todayIsoDate,
  toPersianDigits,
} from './format';
import { OfficeActivityReportData } from './officeActivityReport';
import {
  formatTrackingMoney,
  formatTrackingPercent,
  formatTrackingRelationType,
  OrgBudgetTrackingRow,
  OrgBudgetTrackingSheet,
} from './orgBudgetForms';
import {
  summarizeOrgBudgetTrackingSheet,
  TrackingExportSelection,
} from './orgBudgetTrackingReportExporter';

export const DEFAULT_ORG_LETTERHEAD: LetterheadConfig = {
  organizationName: 'سازمان بهشت زهرا (س)',
  unitName: 'اداره گلزار شهدا — دفتر فنی',
  subtitle: 'گزارش رسمی سامانه دفتر فنی',
  showDateAndNumber: true,
  showSignaturesFooter: true,
};

export function buildDashboardExportPayload(params: {
  projects: Project[];
  actions: ActionItem[];
  letterhead: LetterheadConfig;
  overallProgressPct: number;
}): ExportTablePayload {
  const { projects, actions, letterhead, overallProgressPct } = params;
  const activeProjects = projects.filter(
    (p) => p.status !== 'تکمیل‌شده' && p.status !== 'متوقف'
  );
  const inProgressProjects = projects.filter((p) => p.status === 'در حال اجرا');
  const issueProjects = projects.filter((p) => p.status === 'دارای مشکل');
  const completedProjects = projects.filter((p) => p.status === 'تکمیل‌شده');
  const urgentActions = actions.filter(
    (a) =>
      a.status !== 'تکمیل‌شده' &&
      a.status !== 'لغوشده' &&
      (a.priority === 'فوری' || a.status === 'عقب‌افتاده' || isOverdue(a.dueDate, a.status))
  );
  const upcoming7Days = actions.filter((a) => isUpcomingDeadline(a.dueDate, a.status, 7));

  const upcomingText =
    upcoming7Days.length > 0
      ? `اقدامات دارای مهلت نزدیک (۷ روز آینده): ${upcoming7Days
          .slice(0, 6)
          .map((a) => `${a.title} (${formatJalaliDate(a.dueDate)})`)
          .join(' — ')}`
      : 'در ۷ روز آینده مهلت فوری ثبت نشده است.';

  return {
    title: 'گزارش خلاصه مدیریتی داشبورد دفتر فنی',
    subtitle: 'نمای کلی شاخص‌های کلیدی، وضعیت پروژه‌ها و پیگیری‌های فوری',
    documentNumber: `داش-${toPersianDigits(projects.length)}-${toPersianDigits(actions.length)}`,
    date: todayIsoDate(),
    letterhead: { ...letterhead, showDateAndNumber: true },
    narrativeParagraphs: [
      `این گزارش خلاصه وضعیت اجرایی سامانه دفتر فنی اداره گلزار شهدا را بر پایه ${toPersianDigits(projects.length)} پرونده پروژه و ${toPersianDigits(actions.length)} اقدام و پیگیری ارائه می‌دهد.`,
      `در حال حاضر ${toPersianDigits(activeProjects.length)} پرونده فعال (${toPersianDigits(inProgressProjects.length)} پروژه در حال اجرا و ${toPersianDigits(issueProjects.length)} پروژه دارای مشکل)، ${toPersianDigits(completedProjects.length)} پروژه تکمیل‌شده و ${toPersianDigits(urgentActions.length)} اقدام فوری یا عقب‌افتاده ثبت شده است. میانگین پیشرفت فیزیکی کل پروژه‌ها ${toPersianDigits(overallProgressPct)}٪ است.`,
    ],
    summaryRows: [
      { label: 'کل پرونده‌های پروژه', value: `${toPersianDigits(projects.length)} پروژه` },
      { label: 'پرونده‌های فعال', value: `${toPersianDigits(activeProjects.length)} پرونده` },
      { label: 'در حال اجرا', value: `${toPersianDigits(inProgressProjects.length)} پروژه` },
      { label: 'دارای مشکل', value: `${toPersianDigits(issueProjects.length)} پروژه` },
      { label: 'اقدامات فوری / عقب‌افتاده', value: `${toPersianDigits(urgentActions.length)} مورد` },
      { label: 'مهلت‌های نزدیک (۷ روز آینده)', value: `${toPersianDigits(upcoming7Days.length)} مورد` },
      { label: 'میانگین پیشرفت فیزیکی کل', value: `${toPersianDigits(overallProgressPct)}٪` },
    ],
    headers: ['کد پروژه', 'عنوان پروژه', 'نوع', 'وضعیت', 'پیمانکار', 'پیشرفت فیزیکی', 'تاریخ شروع'],
    rows: projects.map((p) => [
      p.code || '—',
      p.title || '—',
      p.type || '—',
      p.status || '—',
      p.contractor || '—',
      `${toPersianDigits(Number(p.physicalProgress) || 0)}٪`,
      p.effectiveStartDate || p.plannedStartDate || p.contractDate
        ? formatJalaliDate(p.effectiveStartDate || p.plannedStartDate || p.contractDate)
        : '—',
    ]),
    notes: upcomingText,
  };
}

export function buildOfficeActivityExportPayload(params: {
  reportData: OfficeActivityReportData;
  letterhead: LetterheadConfig;
  reportNumber: string;
}): ExportTablePayload {
  const { reportData, letterhead, reportNumber } = params;
  return {
    title: `گزارش عملکرد دفتر فنی — ${reportData.periodLabel}`,
    subtitle: `بازه گزارش: ${reportData.rangeLabel}`,
    documentNumber: reportNumber,
    date: todayIsoDate(),
    letterhead: { ...letterhead, showDateAndNumber: true },
    narrativeParagraphs: [
      `این گزارش عملکرد دفتر فنی اداره گلزار شهدا را در بازه «${reportData.rangeLabel}» (${reportData.periodLabel}) ارائه می‌دهد.`,
      `در این دوره ${toPersianDigits(reportData.totalDocuments)} سند و مکاتبه (${toPersianDigits(reportData.sentDocuments.length)} نامه صادره)، ${toPersianDigits(reportData.actionsInPeriod.length)} اقدام و پیگیری و ${toPersianDigits(reportData.activeProjects.length)} پروژه در دست اقدام ثبت و پایش شده است.`,
    ],
    summaryRows: [
      { label: 'بازه گزارش', value: reportData.rangeLabel },
      { label: 'کل نامه‌های ثبت‌شده', value: `${toPersianDigits(reportData.totalDocuments)} فقره` },
      { label: 'نامه‌های ارسال‌شده (صادره)', value: `${toPersianDigits(reportData.sentDocuments.length)} فقره` },
      { label: 'اقدامات ثبت و پیگیری‌شده', value: `${toPersianDigits(reportData.actionsInPeriod.length)} مورد` },
      { label: 'پروژه‌های در دست اقدام', value: `${toPersianDigits(reportData.activeProjects.length)} پروژه` },
    ],
    headers: ['زمان', 'دسته فعالیت', 'عنوان / موضوع', 'جزئیات', 'وضعیت'],
    rows: reportData.timelineRows.map((r) => [
      r.displayDate,
      r.category,
      r.title,
      r.detail || '—',
      r.status,
    ]),
    notes:
      reportData.activeProjects.length > 0
        ? `پروژه‌های فعال در این دوره: ${reportData.activeProjects
            .slice(0, 8)
            .map((p) => `${p.code} (${p.title} — ${toPersianDigits(p.physicalProgress || 0)}٪)`)
            .join(' | ')}`
        : undefined,
  };
}

export function buildProjectDossierExportPayload(params: {
  project: Project;
  letterhead: LetterheadConfig;
  initialContractAmount?: number;
  modifiedContractAmount?: number;
  approvedBudgetRial?: number;
  workOrderCommitmentRial?: number;
  actualApprovedWorkRial?: number;
  generatedStatementsTotalRial?: number;
  remainingBudgetRial?: number;
  approvedPayableTotal?: number;
  confirmedPaidTotal?: number;
  confirmedContractorPayableBalance?: number;
  formatProjectAmount?: (amount: number) => string;
}): ExportTablePayload {
  const {
    project,
    letterhead,
    initialContractAmount = Number(project.contractAmount) || 0,
    modifiedContractAmount = Number(project.contractAmount) || 0,
    approvedBudgetRial,
    workOrderCommitmentRial,
    actualApprovedWorkRial,
    generatedStatementsTotalRial,
    remainingBudgetRial,
    approvedPayableTotal,
    formatProjectAmount = formatRial,
  } = params;

  const approvedWork = actualApprovedWorkRial ?? approvedPayableTotal ?? 0;
  const statementsTotal = generatedStatementsTotalRial ?? approvedPayableTotal ?? 0;
  const effectiveApprovedBudget = approvedBudgetRial ?? 0;
  const effectiveRemainingBudget =
    remainingBudgetRial ?? Math.max(0, effectiveApprovedBudget - approvedWork);
  const enabledStages = project.stages.filter((s) => s.enabled);

  return {
    title: `گزارش پرونده پروژه: ${project.title}`,
    subtitle: `کد پروژه: ${project.code} — ${project.type} (${project.status})`,
    documentNumber: project.code,
    date: todayIsoDate(),
    letterhead: { ...letterhead, showDateAndNumber: true },
    narrativeParagraphs: [
      `گزارش کامل پرونده فنی و اعتباری پروژه «${project.title}» با کد ${project.code}، وضعیت «${project.status}» و پیشرفت فیزیکی ${toPersianDigits(project.physicalProgress || 0)}٪.`,
    ],
    summaryRows: [
      { label: 'کد پروژه', value: project.code },
      { label: 'نوع و وضعیت', value: `${project.type} — ${project.status}` },
      { label: 'محل اجرا', value: project.location || '—' },
      { label: 'معاونت متولی', value: project.responsibleDepartment || '—' },
      { label: 'کارفرما / پیمانکار', value: `${project.client || '—'} / ${project.contractor || '—'}` },
      {
        label: 'ناظر / مشاور / مسئول پیگیری',
        value: `${project.supervisorName || '—'} / ${project.consultantName || '—'} / ${project.followUpOwner || '—'}`,
      },
      { label: 'شماره قرارداد', value: project.contractNumber || '—' },
      {
        label: 'مبلغ اولیه / اصلاح‌شده قرارداد (ریال)',
        value: `${formatProjectAmount(initialContractAmount)} / ${formatProjectAmount(modifiedContractAmount)}`,
      },
      {
        label: 'دستور ابلاغ مدیرعامل',
        value: `${project.ceoOrderNumber || '—'} (${formatJalaliDate(project.ceoOrderDate)})`,
      },
      {
        label: 'اعتبار مصوب / تعهد دستورکارها (ریال)',
        value: `${formatProjectAmount(effectiveApprovedBudget)} / ${formatProjectAmount(workOrderCommitmentRial ?? 0)}`,
      },
      {
        label: 'کارکرد تأییدشده فنی / صورت‌وضعیت‌ها (ریال)',
        value: `${formatProjectAmount(approvedWork)} / ${formatProjectAmount(statementsTotal)}`,
      },
      {
        label: 'مانده اعتبار پروژه (ریال)',
        value: formatProjectAmount(effectiveRemainingBudget),
      },
    ],
    headers: ['ردیف', 'مرحله اجرایی', 'وضعیت', 'درصد', 'تاریخ اتمام', 'توضیحات'],
    rows: enabledStages.map((s, idx) => [
      toPersianDigits(idx + 1),
      s.title,
      s.status,
      s.progressPercent !== undefined ? `${toPersianDigits(s.progressPercent)}٪` : '—',
      s.completedDate ? formatJalaliDate(s.completedDate) : '—',
      s.notes || '—',
    ]),
    notes: project.description || undefined,
  };
}

export function buildBudgetTrackingSheetExportPayload(
  sheet: OrgBudgetTrackingSheet,
  selection?: Partial<TrackingExportSelection>,
  letterhead: LetterheadConfig = DEFAULT_ORG_LETTERHEAD
): ExportTablePayload {
  const summary = summarizeOrgBudgetTrackingSheet(sheet, selection?.metricKey ?? 'notifiedCredit');
  const includeTable = selection?.includeTrackingTable ?? true;
  const includeSummary = selection?.includeSummaryKpis ?? true;
  const includeBreakdown = selection?.includeCodeBreakdown ?? true;

  const summaryRows = includeSummary
    ? [
        { label: 'سال مالی', value: toPersianDigits(sheet.fiscalYear || '—') },
        { label: 'تعداد ردیف‌های کد پروژه', value: `${toPersianDigits(sheet.rows.length)} ردیف` },
        { label: 'جمع اعتبار ابلاغی', value: formatRial(summary.totalNotifiedRial) },
        { label: 'جمع اعتبار تخصیص‌یافته', value: formatRial(summary.totalAllocatedRial) },
        { label: 'جمع تأمین اعتبار سال جاری', value: formatRial(summary.totalFundedRial) },
        { label: 'جمع صورت‌وضعیت', value: formatRial(summary.totalStatementRial) },
        { label: 'جمع هزینه قطعی', value: formatRial(summary.totalFinalCostRial) },
      ]
    : [];

  const narrativeParagraphs: string[] = [
    `گزارش فرم پیگیری وضعیت بودجه و اجرای کد پروژه‌های سال مالی ${toPersianDigits(sheet.fiscalYear || '—')} شامل ${toPersianDigits(sheet.rows.length)} ردیف ثبت‌شده.`,
  ];

  if (includeBreakdown && summary.entries.length > 0) {
    narrativeParagraphs.push(
      `تفکیک وضعیت کدها: ${summary.entries
        .slice(0, 10)
        .map(
          (e) =>
            `${e.code || `ردیف ${toPersianDigits(e.index)}`} (${e.title} — ${e.status}، پیشرفت ${e.physicalProgress})`
        )
        .join(' | ')}`
    );
  }

  const headers = includeTable
    ? [
        'ردیف',
        'کد پروژه',
        'عنوان پروژه',
        'معاونت',
        'وضعیت',
        'پیشرفت فیزیکی',
        'اعتبار ابلاغی (ریال)',
        'اعتبار تخصیصی (ریال)',
        'تأمین سال جاری (ریال)',
        'صورت‌وضعیت (ریال)',
        'هزینه قطعی (ریال)',
        'نسبت تأمین / صورت‌وضعیت / هزینه',
      ]
    : ['ردیف', 'کد پروژه', 'عنوان پروژه', 'وضعیت', 'پیشرفت فیزیکی', 'اعتبار ابلاغی (ریال)'];

  const rows = includeTable
    ? sheet.rows.map((row, idx) => [
        toPersianDigits(idx + 1),
        row.projectCode || '—',
        row.delayedOrUnstartedTitle || '—',
        row.department || '—',
        row.status || '—',
        formatTrackingPercent(row.physicalProgress) || '—',
        formatTrackingMoney(row.notifiedCredit) || '—',
        formatTrackingMoney(row.allocatedCredit) || '—',
        formatTrackingMoney(row.currentYearFundedAmount) || '—',
        formatTrackingMoney(row.statementAmount) || '—',
        formatTrackingMoney(row.finalCost) || '—',
        `${formatTrackingPercent(row.fundingRatio) || '—'} / ${formatTrackingPercent(row.statementRegistrationRatio) || '—'} / ${formatTrackingPercent(row.costRegistrationRatio) || '—'}`,
      ])
    : sheet.rows.map((row, idx) => [
        toPersianDigits(idx + 1),
        row.projectCode || '—',
        row.delayedOrUnstartedTitle || '—',
        row.status || '—',
        formatTrackingPercent(row.physicalProgress) || '—',
        formatTrackingMoney(row.notifiedCredit) || '—',
      ]);

  return {
    title: `گزارش پیگیری بودجه و اجرای کد پروژه‌های سال جاری (${toPersianDigits(sheet.fiscalYear || '—')})`,
    subtitle: sheet.sheetTitle || 'فرم رسمی پیگیری وضعیت بودجه و اجرای پروژه‌ها',
    documentNumber: `پب-${toPersianDigits(sheet.fiscalYear || '1405')}`,
    date: todayIsoDate(),
    letterhead: { ...letterhead, showDateAndNumber: true },
    narrativeParagraphs,
    summaryRows,
    headers,
    rows,
    notes: sheet.notes || undefined,
  };
}

export function buildSingleBudgetTrackingRowExportPayload(
  sheet: OrgBudgetTrackingSheet,
  row: OrgBudgetTrackingRow,
  rowIndex: number,
  letterhead: LetterheadConfig = DEFAULT_ORG_LETTERHEAD
): ExportTablePayload {
  const codeLabel = row.projectCode || `ردیف ${toPersianDigits(rowIndex + 1)}`;
  const relationLabel = row.relatedEntityName
    ? `${formatTrackingRelationType(row.relatedEntityType)}: ${row.relatedEntityName}`
    : 'بدون ارتباط ثبت‌شده';

  const fieldRows: string[][] = [
    ['ردیف در فرم', toPersianDigits(rowIndex + 1)],
    ['کد پروژه', row.projectCode || 'ثبت‌نشده'],
    ['عنوان پروژه / اقدام', row.delayedOrUnstartedTitle || 'ثبت‌نشده'],
    ['معاونت', row.department || 'ثبت‌نشده'],
    ['تعداد زیرپروژه', toPersianDigits(row.subprojectCount || '') || 'ثبت‌نشده'],
    ['وضعیت اجرایی', row.status || 'ثبت‌نشده'],
    ['ارتباط سازمانی مرتبط', relationLabel],
    ['اعتبار ابلاغی (ریال)', formatTrackingMoney(row.notifiedCredit) || 'ثبت‌نشده'],
    ['اعتبار تخصیص‌یافته (ریال)', formatTrackingMoney(row.allocatedCredit) || 'ثبت‌نشده'],
    ['مبلغ تأمین اعتبار سال جاری (ریال)', formatTrackingMoney(row.currentYearFundedAmount) || 'ثبت‌نشده'],
    ['پیشرفت فیزیکی', formatTrackingPercent(row.physicalProgress) || 'ثبت‌نشده'],
    ['مبلغ صورت‌وضعیت (ریال)', formatTrackingMoney(row.statementAmount) || 'ثبت‌نشده'],
    ['هزینه قطعی (ریال)', formatTrackingMoney(row.finalCost) || 'ثبت‌نشده'],
    ['نسبت تأمین اعتبار (ورود دستی)', formatTrackingPercent(row.fundingRatio) || 'ثبت‌نشده'],
    ['نسبت ثبت صورت‌وضعیت (ورود دستی)', formatTrackingPercent(row.statementRegistrationRatio) || 'ثبت‌نشده'],
    ['نسبت ثبت هزینه (ورود دستی)', formatTrackingPercent(row.costRegistrationRatio) || 'ثبت‌نشده'],
  ];

  return {
    title: `شناسنامه کد پروژه سال جاری — ${codeLabel}`,
    subtitle: `سال مالی ${toPersianDigits(sheet.fiscalYear || '—')} — ${row.delayedOrUnstartedTitle || 'بدون عنوان'}`,
    documentNumber: codeLabel,
    date: todayIsoDate(),
    letterhead: { ...letterhead, showDateAndNumber: true },
    summaryRows: [
      { label: 'کد پروژه', value: codeLabel },
      { label: 'معاونت', value: row.department || 'ثبت‌نشده' },
      { label: 'وضعیت اجرایی', value: row.status || 'ثبت‌نشده' },
      { label: 'پیشرفت فیزیکی', value: formatTrackingPercent(row.physicalProgress) || 'ثبت‌نشده' },
      { label: 'اعتبار ابلاغی (ریال)', value: formatTrackingMoney(row.notifiedCredit) || 'ثبت‌نشده' },
      { label: 'هزینه قطعی (ریال)', value: formatTrackingMoney(row.finalCost) || 'ثبت‌نشده' },
    ],
    headers: ['شرح فیلد', 'مقدار ثبت‌شده'],
    rows: fieldRows,
    notes: sheet.notes || undefined,
  };
}
