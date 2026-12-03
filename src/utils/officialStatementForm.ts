import {
  LetterheadConfig,
  ProgressStatement,
  StatementSignatoryDefaults,
} from '../types';
import { ExportTablePayload } from './exportEngine';
import {
  formatAmount,
  formatJalaliDate,
  formatRial,
  numberToPersianWords,
  todayIsoDate,
  toPersianDigits,
} from './format';
import { calculateStatementFinancials } from './statementCalculations';

export { numberToPersianWords };

export const DEFAULT_STATEMENT_SIGNATORY_DEFAULTS: StatementSignatoryDefaults = {
  ceoFullName: 'محمدجواد تاجیک',
  ceoRoleTitle: 'مدیرعامل سازمان بهشت زهرا(س)',
  managementManagerTitle: 'مدیریت اداره گلزار شهدا',
  officeChiefTitle: 'رئیس دفتر مدیریت سازمان',
  hseChiefTitle: 'سرپرست اداره سلامت، ایمنی و محیط زیست',
  planningDeputyTitle: 'معاون محترم برنامه‌ریزی و سرمایه انسانی',
  budgetChiefTitle: 'رئیس امور بودجه و اعتبارات',
  financeDeputyTitle: 'معاون محترم مالی و اقتصادی',
  accountingOfficerTitle: 'مسئول امور رسیدگی اسناد',
};

export interface OfficialStatementSectionBlock {
  sectionNumber: number;
  title: string;
  bodyText: string;
  signatories: string[];
  stageKey?: string;
}

export interface OfficialStatementDocument {
  title: string;
  subtitle: string;
  ceoSignatoryFullLabel: string;
  sections: OfficialStatementSectionBlock[];
}

export function resolveStatementSignatories(
  statement: ProgressStatement,
  defaults?: StatementSignatoryDefaults
): StatementSignatoryDefaults {
  const base = {
    ...DEFAULT_STATEMENT_SIGNATORY_DEFAULTS,
    ...(defaults ?? {}),
  };
  const overrides = statement.stageSignatoryOverrides ?? {};
  return {
    ceoFullName: overrides.ceoFullName?.trim() || base.ceoFullName,
    ceoRoleTitle: overrides.ceoRoleTitle?.trim() || base.ceoRoleTitle,
    managementManagerTitle:
      overrides.managementManagerTitle?.trim() || base.managementManagerTitle,
    officeChiefTitle: overrides.officeChiefTitle?.trim() || base.officeChiefTitle,
    hseChiefTitle: overrides.hseChiefTitle?.trim() || base.hseChiefTitle,
    planningDeputyTitle: overrides.planningDeputyTitle?.trim() || base.planningDeputyTitle,
    budgetChiefTitle: overrides.budgetChiefTitle?.trim() || base.budgetChiefTitle,
    financeDeputyTitle: overrides.financeDeputyTitle?.trim() || base.financeDeputyTitle,
    accountingOfficerTitle:
      overrides.accountingOfficerTitle?.trim() || base.accountingOfficerTitle,
  };
}

export function buildOfficialStatementDocument(
  statement: ProgressStatement,
  defaults?: StatementSignatoryDefaults
): OfficialStatementDocument {
  const calc = calculateStatementFinancials(statement);
  const sig = resolveStatementSignatories(statement, defaults);
  const ceoSignatoryFullLabel = `${sig.ceoRoleTitle}، ${sig.ceoFullName}`.trim();

  const workPeriodText =
    statement.workPeriodLabel?.trim() ||
    (statement.workPeriodFrom || statement.workPeriodTo
      ? `از ${statement.workPeriodFrom ? formatJalaliDate(statement.workPeriodFrom) : '—'} تا ${statement.workPeriodTo ? formatJalaliDate(statement.workPeriodTo) : '—'}`
      : '—');

  const stageMap = new Map((statement.workflowStages ?? []).map((s) => [s.key, s]));
  const supervisorName = stageMap.get('supervisor')?.responsibleName?.trim() || 'ناظر';
  const managementName =
    stageMap.get('management')?.responsibleName?.trim() || sig.managementManagerTitle;
  const hseStage = stageMap.get('hse');
  const hseName = hseStage?.responsibleName?.trim() || sig.hseChiefTitle;
  const fundingName = stageMap.get('funding')?.responsibleName?.trim() || sig.budgetChiefTitle;
  const financeName =
    stageMap.get('finance_referral')?.responsibleName?.trim() || sig.financeDeputyTitle;

  const hseFine = Math.max(
    0,
    Number(statement.hseFineAmount ?? calc.effectivePenaltiesAmount ?? 0)
  );
  const hseStatusText =
    hseStage?.status === 'عدم نیاز'
      ? 'برای این صورت‌وضعیت بررسی HSE در وضعیت «عدم نیاز» ثبت شده است.'
      : statement.hseApproved === false
        ? `عملکرد پیمانکار فوق‌الذکر به لحاظ رعایت موازین سیستم مدیریت HSE مورد تأیید نمی‌باشد و با توجه به ارزیابی و مشکلات موجود مبلغ ${formatAmount(hseFine)} ریال به عنوان جریمه از صورت‌وضعیت پیمانکار کسر می‌گردد.`
        : `عملکرد پیمانکار فوق‌الذکر به لحاظ رعایت موازین سیستم مدیریت HSE مورد تأیید می‌باشد و با توجه به ارزیابی و مشکلات موجود مبلغ ${formatAmount(hseFine)} ریال به عنوان جریمه از صورت‌وضعیت پیمانکار کسر می‌گردد.`;

  const currentWords =
    statement.amountInWordsManualOverride && statement.currentStatementAmountWords?.trim()
      ? statement.currentStatementAmountWords.trim()
      : numberToPersianWords(statement.currentStatementAmount || 0);
  const netWords = numberToPersianWords(calc.netPayableAmount || 0);

  const section1Body = [
    `نام و کد پروژه: ${toPersianDigits(statement.projectTitle)} (${toPersianDigits(statement.projectCode || '—')})`,
    `شماره قرارداد / دستورکار: ${toPersianDigits(statement.contractOrOrderNumber || '—')}${statement.contractDate ? ` (تاریخ: ${formatJalaliDate(statement.contractDate)})` : ''}`,
    `مبلغ اولیه قرارداد: ${formatRial(statement.initialContractAmount)}`,
    `تعدیل / الحاقیه‌های مصوب قرارداد: ${formatRial(statement.contractAdjustmentAmount)} | مبلغ اصلاح‌شده قرارداد: ${formatRial(calc.modifiedContractAmount)}`,
    `مبلغ ۲۵٪ افزایش قرارداد (در صورت ثبت دستی): ${calc.twentyFivePercentAmount > 0 ? formatRial(calc.twentyFivePercentAmount) : 'ثبت نشده'}`,
    `پیمانکار / مجری: ${toPersianDigits(statement.contractorName || '—')}`,
    `شماره و نوع صورت‌وضعیت: شماره ${toPersianDigits(statement.statementNumber || '—')} (${statement.statementType})`,
    `دوره کارکرد: ${toPersianDigits(workPeriodText)}`,
    `جمع صورت‌وضعیت‌های قبلی: ${formatRial(statement.previousStatementsTotal)} | صورت‌وضعیت فعلی: ${formatRial(statement.currentStatementAmount)} | جمع تجمعی تا کنون: ${formatRial(calc.cumulativeAmount)}`,
  ].join(' | ');

  const section2Body = [
    `پیش‌پرداخت: ${formatRial(calc.effectivePrepaymentDeduction)}`,
    `علی‌الحساب: ${formatRial(calc.effectiveOnAccountDeduction)}`,
    `جریمه: ${formatRial(calc.effectivePenaltiesAmount)}`,
    `کسرکار: ${formatRial(calc.effectiveWorkShortfallAmount)}`,
    `کسورات قانونی و قراردادی: ${formatRial(statement.deductionsAmount)}`,
    `سایر کسورات: ${formatRial(statement.otherDeductions)}`,
    `ارزش افزوده: ${statement.vatEnabled ? formatRial(calc.effectiveVatAmount) : '۰ ریال (مشمول نیست)'}`,
    `جمع کل کسورات: ${formatRial(calc.totalDeductions)}`,
    `مبلغ خالص قابل پرداخت: ${formatRial(calc.netPayableAmount)} (به حروف: ${netWords} ریال)`,
  ].join(' | ');

  const section3Body = `با توجه به بررسی بعمل آمده در خصوص صورت وضعیت پیوست پرداخت مبلغ ${formatAmount(statement.currentStatementAmount)} ریال به‌علاوه مبلغ ${formatAmount(calc.effectiveVatAmount)} ریال ارزش افزوده پس از کسر مبلغ ${formatAmount(calc.effectivePenaltiesAmount)} ریال جریمه و مبلغ ${formatAmount(calc.effectiveWorkShortfallAmount)} ریال کسر کار مورد تأیید می‌باشد.`;

  const section4Body = `خطاب به مدیرعامل محترم سازمان:\nبه پیوست یک نسخه صورت وضعیت به مبلغ ${formatAmount(statement.currentStatementAmount)} ریال به حروف ${currentWords} ریال مورد تأیید این معاونت می‌باشد. جهت پرداخت پس از کسر جریمه، کسرکار و کلیه کسورات قانونی، علی‌الحساب و پیش‌پرداخت ارسال می‌گردد، خواهشمند است دستور فرمایید ضمن تعهد اعتبار وفق ضوابط و مقررات اقدام نمایند.`;

  const section5Body = hseStatusText;

  const section6Body = `خطاب به ${sig.planningDeputyTitle} / ${sig.financeDeputyTitle}:\nبا عنایت به مراتب فوق‌الذکر مقتضی است بررسی و اقدام لازم وفق مقررات قانونی معمول گردد.`;

  const section7Body = `خطاب به ${sig.financeDeputyTitle}:\nبا سلام، احتراماً با عنایت به بررسی بعمل آمده تأمین اعتبار صورت‌وضعیت مذکور از محل کد بودجه ${statement.budgetCode || '……………'} انجام گردید لذا دستور فرمایید اقدام لازم با رعایت ضوابط و مقررات قانونی معمول شود.`;

  const section8Body = `خطاب به ${sig.accountingOfficerTitle}:\nمقتضی است وفق مقررات و ضوابط اقدام نمایید.`;

  const sections: OfficialStatementSectionBlock[] = [
    {
      sectionNumber: 1,
      title: 'بخش ۱ ـ مشخصات پایه پروژه، قرارداد و دوره کارکرد',
      bodyText: section1Body,
      signatories: [],
    },
    {
      sectionNumber: 2,
      title: 'بخش ۲ ـ ریز مبالغ مالی، کسورات، ارزش افزوده و خالص قابل پرداخت',
      bodyText: section2Body,
      signatories: [],
    },
    {
      sectionNumber: 3,
      title: 'بخش ۳ ـ تأیید فنی و مدیریتی اداره گلزار شهدا',
      bodyText: section3Body,
      signatories: [
        `ناظر: ${supervisorName}`,
        sig.managementManagerTitle === managementName
          ? sig.managementManagerTitle
          : `${sig.managementManagerTitle} (${managementName})`,
        sig.officeChiefTitle,
      ],
      stageKey: 'supervisor',
    },
    {
      sectionNumber: 4,
      title: 'بخش ۴ ـ درخواست تأیید و تعهد اعتبار خطاب به مدیرعامل محترم سازمان',
      bodyText: section4Body,
      signatories: [`دفتر مدیریت (${managementName}) — نام و امضا`],
      stageKey: 'management',
    },
    {
      sectionNumber: 5,
      title: 'بخش ۵ ـ ارزیابی عملکرد پیمانکار از نظر سیستم مدیریت ایمنی و بهداشت (HSE)',
      bodyText: section5Body,
      signatories: [
        hseName === sig.hseChiefTitle ? sig.hseChiefTitle : `${sig.hseChiefTitle} (${hseName})`,
      ],
      stageKey: 'hse',
    },
    {
      sectionNumber: 6,
      title: 'بخش ۶ ـ ارجاع مدیرعامل محترم سازمان بهشت زهرا(س)',
      bodyText: section6Body,
      signatories: [ceoSignatoryFullLabel],
      stageKey: 'ceo_referral',
    },
    {
      sectionNumber: 7,
      title: 'بخش ۷ ـ گواهی تأمین اعتبار و کد بودجه',
      bodyText: section7Body,
      signatories: [
        fundingName === sig.budgetChiefTitle
          ? sig.budgetChiefTitle
          : `${sig.budgetChiefTitle} (${fundingName})`,
        sig.planningDeputyTitle,
      ],
      stageKey: 'funding',
    },
    {
      sectionNumber: 8,
      title: 'بخش ۸ ـ دستور ارجاع مالی و رسیدگی اسناد',
      bodyText: section8Body,
      signatories: [
        `${financeName === sig.financeDeputyTitle ? sig.financeDeputyTitle : `${sig.financeDeputyTitle} (${financeName})`} — نام و امضا`,
      ],
      stageKey: 'finance_referral',
    },
  ];

  return {
    title: 'رسیدگی به صورت‌وضعیت ـ مدیریت اداره گلزار شهدا',
    subtitle: `پروژه: ${statement.projectTitle} (${statement.projectCode || '—'}) | صورت‌وضعیت شماره ${toPersianDigits(statement.statementNumber)} (${statement.statementType})`,
    ceoSignatoryFullLabel,
    sections,
  };
}

export function buildOfficialStatementExportPayload(
  statement: ProgressStatement,
  letterhead: LetterheadConfig,
  defaults?: StatementSignatoryDefaults
): ExportTablePayload {
  const basePayload = buildBasePayloadFromOfficial(statement, letterhead, defaults);
  return basePayload;
}

function buildBasePayloadFromOfficial(
  statement: ProgressStatement,
  letterhead: LetterheadConfig,
  defaults?: StatementSignatoryDefaults
): ExportTablePayload {
  const calc = calculateStatementFinancials(statement);
  const official = buildOfficialStatementDocument(statement, defaults);

  const summaryRows: Array<{ label: string; value: string }> = [
    { label: 'پروژه و کد', value: `${statement.projectTitle} (${statement.projectCode || '—'})` },
    { label: 'پیمانکار / مجری', value: statement.contractorName || '—' },
    { label: 'شماره قرارداد / دستورکار', value: statement.contractOrOrderNumber || '—' },
    {
      label: 'شماره و نوع صورت‌وضعیت',
      value: `شماره ${toPersianDigits(statement.statementNumber)} — ${statement.statementType}`,
    },
    { label: 'کد بودجه و سال مالی', value: [statement.budgetCode, statement.fiscalYear].filter(Boolean).join(' — ') || '—' },
    { label: 'مبلغ اولیه قرارداد', value: formatRial(statement.initialContractAmount) },
    { label: 'الحاقیه‌های مصوب قرارداد', value: formatRial(statement.contractAdjustmentAmount) },
    { label: 'مبلغ اصلاح‌شده قرارداد', value: formatRial(calc.modifiedContractAmount) },
    {
      label: 'مبلغ ۲۵٪ افزایش قرارداد (در صورت ثبت دستی)',
      value: calc.twentyFivePercentAmount > 0 ? formatRial(calc.twentyFivePercentAmount) : 'ثبت نشده',
    },
    { label: 'سقف مجاز محاسبه‌شده', value: formatRial(calc.allowedCeilingAmount) },
    { label: 'جمع صورت‌وضعیت‌های قبلی', value: formatRial(statement.previousStatementsTotal) },
    { label: 'مبلغ صورت‌وضعیت فعلی', value: formatRial(statement.currentStatementAmount) },
    { label: 'جمع تجمعی تا این مرحله', value: formatRial(calc.cumulativeAmount) },
    { label: 'پیش‌پرداخت / علی‌الحساب', value: `${formatRial(calc.effectivePrepaymentDeduction)} / ${formatRial(calc.effectiveOnAccountDeduction)}` },
    { label: 'جریمه و کسرکار', value: `${formatRial(calc.effectivePenaltiesAmount)} / ${formatRial(calc.effectiveWorkShortfallAmount)}` },
    { label: 'کسورات قانونی و سایر', value: formatRial(statement.deductionsAmount + statement.otherDeductions) },
    { label: 'ارزش افزوده', value: formatRial(calc.effectiveVatAmount) },
    { label: 'مبلغ خالص قابل پرداخت', value: `${formatRial(calc.netPayableAmount)} (${numberToPersianWords(calc.netPayableAmount)} ریال)` },
  ];

  const narrativeParagraphs = official.sections.map((sec) => {
    const sigLine =
      sec.signatories.length > 0 ? `\nامضاکنندگان / مسئولین بخش: ${sec.signatories.join(' | ')}` : '';
    return `【${sec.title}】\n${sec.bodyText}${sigLine}`;
  });

  if (statement.expertOpinion?.trim()) {
    narrativeParagraphs.push(`نظریه کارشناس دفتر فنی: ${statement.expertOpinion.trim()}`);
  }

  const rows: string[][] = (statement.workflowStages ?? []).map((stage, idx) => [
    toPersianDigits(idx + 1),
    stage.title,
    stage.status,
    stage.date ? formatJalaliDate(stage.date) : '—',
    [stage.responsibleName, stage.responsibleRole].filter(Boolean).join(' — ') || '—',
    [stage.notes, stage.holdOrReturnReason ? `علت عودت/توقف: ${stage.holdOrReturnReason}` : '']
      .filter(Boolean)
      .join(' | ') || '—',
  ]);

  return {
    title: official.title,
    subtitle: official.subtitle,
    documentNumber: `ص‌وض-${statement.projectCode || ''}-${statement.statementNumber || ''}`,
    date: statement.receiptDate || todayIsoDate(),
    letterhead,
    summaryRows,
    narrativeParagraphs,
    headers: ['ردیف', 'مرحله گردش ارجاع ۸بخشی', 'وضعیت', 'تاریخ', 'مسئول / سمت', 'توضیحات'],
    rows,
    notes:
      'ثبت سیستمی صرفاً ابزار درج، محاسبه، پیگیری و مستندسازی است و جایگزین امضای فیزیکی یا اختیار قانونی مقامات مجاز نمی‌باشد.',
    signatures: statement.signatures,
  };
}
