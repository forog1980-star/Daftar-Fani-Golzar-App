import { LetterheadConfig } from '../types';
import { ExportTablePayload } from './exportEngine';
import { todayIsoDate } from './format';

export interface SystemChangeLogEntry {
  id: string;
  dateJalali: string;
  version: string;
  category: string;
  title: string;
  details: string;
  reportRef?: string;
}

export const SYSTEM_CHANGE_LOG_ENTRIES: SystemChangeLogEntry[] = [
  {
    id: 'chg-14050911-budget-conversion-visual',
    dateJalali: '۱۴۰۵/۰۹/۱۱',
    version: '1.4.2',
    category: 'بودجه و نمایش بصری اعتبارات',
    title: 'تبدیل خودکار ارقام بزرگ به میلیون ریال با نمایش انحصاری معادل تومانی و نمودار دوناتی/میله‌ای بودجه پیشنهادی',
    details:
      'بازنویسی کامل مکانیزم ورود و تبدیل ارقام در تمامی کادرهای بودجه (تتبع بودجه، پیشنهاد بودجه سال جدید، کنترل‌های فیلد سازمانی و کارت‌های بودجه) به‌طوری که عدد واردشده مستقیماً به واحد میلیون ریال تبدیل و ثبت شده و در زیر کادر صرفاً معادل دقیق تومانی نمایش داده می‌شود و نمایش غیرمرسوم معادل ریالی حذف گردید. همچنین کامپوننت بصری جدید BudgetProposalStatusVisualizer در فرم پیشنهاد بودجه سال جدید با دو نمای قابل تعویض «دوناتی» و «میله‌ای راست‌به‌چپ» برای مشاهده تفکیکی مبلغ و سهم هر کد بودجه پیش از ورود به ویرایش افزوده شد.',
    reportRef: 'docs/reports/TECHNICAL-MANAGEMENT-REPORT-2026-12-02.md',
  },
  {
    id: 'chg-14050911-electron-ota-close-fix',
    dateJalali: '۱۴۰۵/۰۹/۱۱',
    version: '1.4.2',
    category: 'به‌روزرسانی دسکتاپ ویندوز و پایداری پنجره',
    title: 'رفع ریشه‌ای گیرکردن به‌روزرسانی ویندوز و قفل‌شدن بستن پنجره (بی‌نیازی از Task Manager)',
    details:
      'افزودن هندلر will-prevent-unload در Electron برای جلوگیری از قفل‌شدن پنجره هنگام بروزرسانی یا بستن عادی (نمایش دیالوگ فارسی تأیید خروج به‌جای مسدودسازی خاموش)؛ پیاده‌سازی دکمه و IPC لغو فوری به‌روزرسانی (desktop:cancel-bundle-update) همراه با AbortController و قفل هم‌زمانی؛ اعمال محدودیت زمانی سخت شبکه (۳ دقیقه OTA و ۴ دقیقه نصاب) و نگهبان کلاینت (۷۵ ثانیه توقف پیشرفت / ۴ دقیقه کل)؛ بستن فوری پنجره پیش از به‌روزرسانی پس از شروع؛ پاک‌سازی خودکار نشانه ناتمام ota-activation-state.json؛ و افزودن بازیابی خودکار/دستی بارگذاری مجدد پس از فعال‌سازی بسته.',
    reportRef: 'docs/reports/TECHNICAL-MANAGEMENT-REPORT-2026-12-02.md',
  },
  {
    id: 'chg-14050911-network-diag-packaging',
    dateJalali: '۱۴۰۵/۰۹/۱۱',
    version: '1.4.2',
    category: 'عیب‌یابی شبکه، بسته‌بندی و انتشار ویندوز',
    title: 'افزودن عیب‌یاب خواندنی شبکه و پروکسی سازمانی ویندوز، اصلاح بسته‌بندی EXE و شفاف‌سازی لینک GitHub Release',
    details:
      'ادغام و تأیید ماژول خواندنی تشخیص مسیر شبکه و پروکسی ویندوز (electron/networkDiagnostics.cjs و IPC desktop:diagnose-network) در پنل به‌روزرسانی به همراه سیاست یکپارچه خروج حین به‌روزرسانی (updateUnloadPolicy.ts) و چرخه عمر پایدار OTA (otaLifecycle.cjs)؛ کشف و رفع خطای حیاتی بسته‌بندی در electron-builder.yml با افزودن networkDiagnostics.cjs به فهرست فایل‌های نصاب ویندوز؛ و بررسی وضعیت GitHub Releases که نشان داد انتشار فعلی v1.4.2-windows-test.1 به‌عنوان پیش‌انتشار (Prerelease) ثبت شده و برای فعال‌شدن لینک پایدار latest باید خروجی پایدار جدید پس از Push ساخته و منتشر شود.',
    reportRef: 'docs/reports/TECHNICAL-MANAGEMENT-REPORT-2026-12-02.md',
  },
  {
    id: 'chg-14050909-ux-update-budget',
    dateJalali: '۱۴۰۵/۰۹/۰۹',
    version: '1.4.2',
    category: 'رابط کاربری، بودجه و تجربه به‌روزرسانی',
    title: 'نوار پایین دسکتاپ و موبایل، دو پنجره مستقل بودجه، رفع پرش اسکرول تنظیمات و پالت ساده‌شده',
    details:
      'نمایش همیشگی نوار ناوبری ۵گزینه‌ای پایین صفحه روی رایانه و موبایل به همراه بازشدن کشوی «بیشتر»؛ تفکیک کامل بخش بودجه به دو پنجره مستقل عمودی (بررسی وضعیت اعتبارات و سوابق پرداخت‌ها در بالا و پیشنهاد بودجه سال آینده در پایین)؛ ساده‌سازی برچسب کلیدهای جدول فرم‌های بودجه؛ خروج بخش به‌روزرسانی از فرم تنظیمات برای حذف پرش صفحه به پایین و ماندگاری پیام‌های نتیجه تا تأیید کاربر؛ و حذف بخش اضافه انتخاب جداگانه رنگ اصلی از پالت رنگی.',
    reportRef: 'docs/engineering/BUILD-AND-RELEASE-POLICY.md',
  },
  {
    id: 'chg-14050908-ota-clean',
    dateJalali: '۱۴۰۵/۰۹/۰۸',
    version: '1.4.2',
    category: 'به‌روزرسانی، تنظیمات و پاکیزگی داده',
    title: 'رفع حلقه پنجره به‌روزرسانی، چیدمان کشویی تنظیمات و صفر کردن داده‌های آزمایشی',
    details:
      'افزودن دکمه بستن (×)، کلید Escape، ماندگاری تعویق کاربر و مدار قطع در تکرار بیلد یکسان؛ بسته‌بودن پیش‌فرض کشوهای تنظیمات؛ شفاف‌سازی محل ذخیره نسخه وب (IndexedDB)؛ حذف کامل داده‌های نمونه اولیه و مسدودسازی ورود رکوردهای نمونه از JSON قدیمی؛ و رفع نمایش NaN تصویر پس از بازیابی ZIP.',
    reportRef: 'docs/reports/FINAL-WEB-READINESS-REPORT-2026-11-29.md',
  },
  {
    id: 'chg-14050908-dossier',
    dateJalali: '۱۴۰۵/۰۹/۰۸',
    version: '1.4.2',
    category: 'پرونده جامع پروژه و قرارداد',
    title: 'تکمیل شناسنامه پروژه، الحاقیه‌های قرارداد و دسترسی یکپارچه',
    details:
      'افزودن شماره و تاریخ قرارداد، دستور مدیرعامل، نماینده پیمانکار، ناظر، مشاور، محدوده خدمات، کد بودجه و محل تأمین اعتبار؛ تفکیک الحاقیه‌های مصوب از پیشنهادی؛ کنترل مجوز صریح سقف ۲۵٪ بدون افزودن خودکار؛ و ساخت مستقیم صورت‌وضعیت، پرداخت، پیوست و فرم از داخل پرونده پروژه.',
    reportRef: 'docs/reports/DATA-INTEGRITY-DOSSIER-STATEMENT-REPORT-2026-11-29.md',
  },
  {
    id: 'chg-14050908-statement',
    dateJalali: '۱۴۰۵/۰۹/۰۸',
    version: '1.4.2',
    category: 'صورت‌وضعیت رسمی ۸بخشی',
    title: 'صورت‌وضعیت رسمی سازمان، ۷ مرحله مستقل و کنترل شماره تکراری',
    details:
      'پیاده‌سازی قالب چاپی ۸بخشی با تبدیل مبالغ به حروف فارسی و ۹ عنوان امضاکننده قابل تنظیم در تنظیمات؛ جداسازی ۷ مرحله گردش ارجاع (ناظر فنی تا دستور پرداخت)؛ جلوگیری از ثبت شماره تکراری (ارقام فارسی/عربی/انگلیسی) در UI و دیتابیس بدون تأیید و دلیل؛ و آزادی پرش شماره و ذخیره پیش‌نویس ناقص.',
    reportRef: 'docs/reports/DATA-INTEGRITY-DOSSIER-STATEMENT-REPORT-2026-11-29.md',
  },
  {
    id: 'chg-14050908-ledger',
    dateJalali: '۱۴۰۵/۰۹/۰۸',
    version: '1.4.2',
    category: 'دفتر کل مالی و کنترل مغایرت',
    title: 'دفتر کل یکپارچه، پرداخت سنددار، کنترل مغایرت و ابطال غیرمخرب',
    details:
      'ایجاد موتور محاسبات مالی مشترک بین داشبورد، بودجه، پروژه و گزارش‌ها؛ ایزوله‌سازی صورت‌وضعیت تأییدنشده از مانده طلب پیمانکار؛ شرط شماره سند معتبر برای کسر از مانده طلب؛ پنل مقایسه مغایرت با الزام درج دلیل؛ کنترل اضافه‌پرداخت؛ و ابطال/اصلاح غیرمخرب پرداخت همراه با ثبت رویدادهای financialEvents و ارتقای ایمن دیتابیس به نسخه ۴.',
    reportRef: 'docs/reports/DATA-INTEGRITY-DOSSIER-STATEMENT-REPORT-2026-11-29.md',
  },
  {
    id: 'chg-14050908-forms',
    dateJalali: '۱۴۰۵/۰۹/۰۸',
    version: '1.4.2',
    category: 'مدیریت فرم‌ها و دستورالعمل‌ها',
    title: 'اتصال خودکار فیلدها به پرونده پروژه، پیش‌نمایش PDF مرجع و حفظ اسنپ‌شات نسخه',
    details:
      'حفظ مستقل دو فرم مرجع قبلی (رسیدگی به صورت‌وضعیت و صورتجلسه تحویل)؛ افزودن متادیتای حاکمیتی، بارگذاری PDF مرجع با تأیید انسانی، استخراج ساختار Word/Excel، بازخوانی خودکار فیلدها از پرونده پروژه/پیمانکار/بودجه/صورت‌وضعیت/پرداخت/فرمول، ثبت ممیزی تغییرات دستی و حفظ ساختار نسخه قالب (templateSnapshot) روی فرم‌های تکمیل‌شده قبلی.',
    reportRef: 'docs/reference/06-گزارش-های-روزانه/1405-09-08.md',
  },
];

export const TODAY_VERIFICATION_SUMMARY = [
  'بررسی TypeScript (tsc --noEmit)، compile_applet و lint_applet: موفق با صفر خطا.',
  'آزمون عیب‌یابی مسیر شبکه و پروکسی ویندوز (verify-network-diagnostics.cjs): موفق.',
  'آزمون چرخه عمر پایدار و بازگشت خودکار OTA ویندوز (test:ota-lifecycle): موفق.',
  'آزمون OTA، خروجی‌ها، مدیریت will-prevent-unload، لغو فوری، نگهبان توقف و پاک‌سازی نشانه ناتمام (test:ota-exports): ۸ از ۸ مجموعه موفق.',
  'آزمون فرم‌های سازمانی بودجه و صورت‌وضعیت (verify-three-org-forms.ts): ۶ از ۶ بررسی موفق.',
  'آزمون پیگیری بودجه و تبدیل ارقام (test:budget-tracking): موفق.',
  'آزمون جامع یکپارچگی، پرونده پروژه، صورت‌وضعیت و Migration نسخه ۳ به ۴ دیتابیس (test:integrity-dossier): ۷ از ۷ موفق.',
  'آزمون ناوبری بازگشت (test:navigation): ۱۱ از ۱۱ سناریو موفق.',
  'آزمون ذخیره‌سازی دسکتاپ، پشتیبان دوتایی و کنترل هش فایل قفل‌شده storagePolicy.cjs (test:storage-backup): ۷ از ۷ موفق.',
];

export function buildSystemDailyReportPayload(letterhead: LetterheadConfig): ExportTablePayload {
  return {
    title: 'گزارش فنی و مدیریتی اقدامات ثبت‌شده سامانه دفتر فنی اداره گلزار شهدا',
    subtitle: 'نسخه ۱.۴.۲ — تاریخ گزارش: چهارشنبه ۱۴۰۵/۰۹/۱۱ (۲۰۲۶-۱۲-۰۲)',
    documentNumber: 'گزارش-فنی-مدیریتی-۱۴۰۵۰۹۱۱',
    date: todayIsoDate(),
    letterhead,
    summaryRows: [
      { label: 'نسخه نرم‌افزار', value: '۱.۴.۲ (DB_VERSION = 4)' },
      { label: 'تاریخ ثبت گزارش در سامانه', value: 'چهارشنبه ۱۴۰۵/۰۹/۱۱ (۲۰۲۶-۱۲-۰۲)' },
      { label: 'وضعیت داده‌های آزمایشی', value: 'صفر (آماده و امن برای داده‌های واقعی)' },
      { label: 'سلامت سیاست ذخیره دسکتاپ', value: 'electron/storagePolicy.cjs بدون تغییر (SHA-256 تأییدشده)' },
      { label: 'وضعیت آزمون‌های خودکار ایزوله', value: 'همه ۸ مجموعه آزمون + کامپایل و لینت — ۱۰۰٪ موفق' },
      { label: 'گزارش جامع فنی و مدیریتی', value: 'docs/reports/TECHNICAL-MANAGEMENT-REPORT-2026-12-02.md' },
    ],
    narrativeParagraphs: [
      ...SYSTEM_CHANGE_LOG_ENTRIES.map(
        (item, idx) => `${idx + 1}. 【${item.category}】 ${item.title}\n${item.details}`
      ),
      `خلاصه نتایج آزمون‌های ایزوله امروز:\n- ${TODAY_VERIFICATION_SUMMARY.join('\n- ')}`,
    ],
    headers: ['ردیف', 'تاریخ', 'حوزه تغییر', 'عنوان اقدام', 'گزارش مرجع'],
    rows: SYSTEM_CHANGE_LOG_ENTRIES.map((item, idx) => [
      String(idx + 1),
      item.dateJalali,
      item.category,
      item.title,
      item.reportRef || '—',
    ]),
    notes:
      'این گزارش مستقیماً از سوابق تغییرات ثبت‌شده در نسخه ۱.۴.۲ سامانه تولید شده است. تفکیک وضعیت تأیید: تمامی تغییرات در محیط ایزوله آزمایش و تأیید شده‌اند؛ ساخت و انتشار نسخه پایدار Setup.exe ویندوز روی GitHub Releases و آزمون میدانی روی رایانه ویندوز کاربر به‌عنوان گام استقرار بعدی باقی مانده است.',
  };
}
