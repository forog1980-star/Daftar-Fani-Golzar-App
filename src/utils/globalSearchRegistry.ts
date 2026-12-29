import { AppRoute, Project } from '../types';
import {
  compactPersianSearchText,
  normalizePersianSearchText,
  prepareSearchQuery,
  tokenMatchesFieldWithTypo,
} from './searchEngine';
import {
  ORG_BUDGET_PROPOSAL_TEMPLATE_ID,
  ORG_BUDGET_TRACKING_TEMPLATE_ID,
} from './orgBudgetForms';

export type GlobalSearchResultType =
  | 'صفحه'
  | 'تب'
  | 'بخش داخلی'
  | 'عملیات'
  | 'گزارش'
  | 'پرونده';

export type ProjectDeepRegisterId =
  | 'dashboard'
  | 'stages'
  | 'topics'
  | 'work-orders'
  | 'expenses'
  | 'review-ledger'
  | 'contracts'
  | 'minutes'
  | 'correspondence'
  | 'actions'
  | 'relations';

export type ReviewDossierSectionKey = 'header' | 'docs' | 'tech' | 'financial' | 'final';

export interface ProjectDeepNavigationTarget {
  window: 'manage' | 'reports' | 'details';
  register?: ProjectDeepRegisterId;
  docMode?: 'letters' | 'attachments';
  reviewSubTab?: 'cases' | 'ledger';
  reviewSectionKey?: ReviewDossierSectionKey;
  openStatementCreator?: boolean;
}

export type GlobalSearchNavigationAction =
  | {
      kind: 'route';
      route: AppRoute;
      subTab?: string;
      supportTab?: 'settings' | 'media' | 'transfer' | 'backup' | 'people' | 'guide';
      reportType?:
        | 'projects'
        | 'budget'
        | 'statements'
        | 'proposals'
        | 'actions'
        | 'documents'
        | 'office-activity'
        | 'single-project';
      reportDisplayMode?: 'table' | 'narrative' | 'chart';
      formTemplateId?: string;
      openFormNew?: boolean;
      mode?: 'sidebar' | 'drill';
    }
  | {
      kind: 'project-deep';
      target: ProjectDeepNavigationTarget;
    };

export interface GlobalSearchRegistryItem {
  id: string;
  title: string;
  aliases: string[];
  keywords: string[];
  parentPath: string[];
  mainSection: string;
  targetId: string;
  resultType: GlobalSearchResultType;
  description: string;
  navigation: GlobalSearchNavigationAction;
  enabled: boolean;
  requiresProject: boolean;
  showWhenEmpty?: boolean;
  defaultPriority?: number;
  /** Numeric rank tier hint: main-section > subsection/tab/internal > action/report */
  hierarchyTier: 'main' | 'subsection' | 'action' | 'internal';
}

export interface GlobalSearchRegistryOptions {
  projectCount?: number;
  documentCount?: number;
  actionCount?: number;
  peopleCount?: number;
  formTemplateCount?: number;
  formSubmissionCount?: number;
  activeProject?: Project | null;
}

export interface GlobalSearchMatch {
  item: GlobalSearchRegistryItem;
  breadcrumbPath: string;
  score: number;
  matchTier:
    | 'exact-title'
    | 'main-section'
    | 'subsection'
    | 'action'
    | 'multi-word'
    | 'partial-synonym-typo';
  usedTypoTolerance: boolean;
}

/**
 * Single source of truth describing real, reachable sections, tabs, panels,
 * reports, ledgers, numbered sections, and actions across Daftar-Fani-Golzar-App.
 * Zero phantom entries: every destination maps to a real route or deep-link target.
 */
export function buildGlobalSearchRegistry(
  options: GlobalSearchRegistryOptions = {}
): GlobalSearchRegistryItem[] {
  const {
    projectCount = 0,
    documentCount = 0,
    actionCount = 0,
    peopleCount = 0,
    formTemplateCount = 0,
    formSubmissionCount = 0,
    activeProject = null,
  } = options;

  const projectBreadcrumbPrefix = activeProject
    ? `مدیریت پروژه‌ها ← ${activeProject.code} (${activeProject.title})`
    : 'مدیریت پروژه‌ها ← پرونده پروژه';

  const items: GlobalSearchRegistryItem[] = [
    // =========================================================================
    // 1. Top-level Main Pages (Sidebar Navigation)
    // =========================================================================
    {
      id: 'reg-nav-dashboard',
      title: 'داشبورد مدیریتی',
      aliases: ['داشبورد', 'صفحه اصلی', 'خانه', 'نمای کلی'],
      keywords: ['جذب اعتبار', 'اقدامات فوری', 'مهلت نزدیک', 'گالری', 'وضعیت کلی'],
      parentPath: [],
      mainSection: 'داشبورد مدیریتی',
      targetId: 'route:dashboard',
      resultType: 'صفحه',
      description: 'نمای کلی وضعیت پروژه‌ها، نمودار بودجه و اقدامات فوری',
      navigation: { kind: 'route', route: 'dashboard', mode: 'sidebar' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 100,
      hierarchyTier: 'main',
    },
    {
      id: 'reg-nav-projects',
      title: 'مدیریت پروژه‌ها',
      aliases: [
        'پرونده پروژه‌ها',
        'پرونده پروژه ها',
        'لیست پروژه‌ها',
        'پروژه‌ها',
        'پروژه ها',
        'فهرست پروژه‌ها',
      ],
      keywords: ['پروژه جدید', 'ثبت پروژه', 'پیمانکار', 'قرارداد', 'پیشرفت فیزیکی', 'پرونده پروژه'],
      parentPath: [],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'route:projects',
      resultType: 'صفحه',
      description: `${projectCount} پرونده ثبت‌شده · مشاهده، ایجاد و ورود به پرونده‌های پروژه`,
      navigation: { kind: 'route', route: 'projects', mode: 'sidebar' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 96,
      hierarchyTier: 'main',
    },
    {
      id: 'reg-nav-budget',
      title: 'بودجه و اعتبارات',
      aliases: ['بودجه', 'اعتبارات', 'مدیریت بودجه', 'وضعیت اعتبارات'],
      keywords: ['اعتبار مصوب', 'ابلاغی', 'تخصیص یافته', 'تامین اعتبار', 'تخصیص ماهانه'],
      parentPath: [],
      mainSection: 'بودجه و اعتبارات',
      targetId: 'route:budget',
      resultType: 'صفحه',
      description: 'بررسی اعتبارات پروژه‌ها، پرداخت‌ها و فرم‌های رسمی بودجه',
      navigation: { kind: 'route', route: 'budget', subTab: 'credits', mode: 'sidebar' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 90,
      hierarchyTier: 'main',
    },
    {
      id: 'reg-nav-actions',
      title: 'اقدامات و پیگیری‌ها',
      aliases: ['اقدامات', 'پیگیری‌ها', 'پیگیری ها', 'کارهای فوری'],
      keywords: ['ثبت اقدام جدید', 'مهلت نزدیک', 'عقب افتاده', 'اولویت', 'گزارش بازدید'],
      parentPath: [],
      mainSection: 'اقدامات و پیگیری‌ها',
      targetId: 'route:actions',
      resultType: 'صفحه',
      description: `${actionCount} اقدام ثبت‌شده · پیگیری‌های فوری و مهلت نزدیک`,
      navigation: { kind: 'route', route: 'actions', mode: 'sidebar' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 86,
      hierarchyTier: 'main',
    },
    {
      id: 'reg-nav-documents',
      title: 'اسناد و مکاتبات',
      aliases: ['بایگانی اسناد', 'مکاتبات', 'نامه‌ها', 'نامه ها', 'دبیرخانه'],
      keywords: ['نامه وارده', 'نامه صادره', 'مکاتبه داخلی', 'صورتجلسه', 'قرارداد', 'پیوست'],
      parentPath: [],
      mainSection: 'اسناد و مکاتبات',
      targetId: 'route:documents',
      resultType: 'صفحه',
      description: `${documentCount} سند بایگانی‌شده · نامه وارده، صادره، صورت‌جلسه و دستورکار`,
      navigation: { kind: 'route', route: 'documents', subTab: 'archive', mode: 'sidebar' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 84,
      hierarchyTier: 'main',
    },
    {
      id: 'reg-nav-reports',
      title: 'گزارش‌ها',
      aliases: ['گزارش‌گیری', 'گزارش گیری', 'گزارشها', 'خروجی‌های رسمی'],
      keywords: ['خروجی', 'اکسل', 'excel', 'word', 'pdf', 'چاپ', 'پرینت', 'نمودار'],
      parentPath: [],
      mainSection: 'گزارش‌ها',
      targetId: 'route:reports',
      resultType: 'صفحه',
      description: 'گزارش پروژه‌ها، بودجه، صورت‌وضعیت‌ها، اقدامات و خروجی Word/Excel/PDF',
      navigation: { kind: 'route', route: 'reports', mode: 'sidebar' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 82,
      hierarchyTier: 'main',
    },
    {
      id: 'reg-nav-settings',
      title: 'تنظیمات',
      aliases: ['تنظیمات نرم‌افزار', 'تنظیمات سیستم', 'تنظیمات و پشتیبانی'],
      keywords: ['پالت رنگی', 'تم', 'سربرگ', 'مسیر ذخیره', 'رمز ورود', 'به‌روزرسانی', 'آپدیت'],
      parentPath: [],
      mainSection: 'تنظیمات',
      targetId: 'route:support:settings',
      resultType: 'صفحه',
      description: 'ظاهر سامانه، سربرگ رسمی، مسیر ذخیره، رمز ورود و بررسی نسخه جدید',
      navigation: { kind: 'route', route: 'support', supportTab: 'settings', mode: 'sidebar' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 78,
      hierarchyTier: 'main',
    },
    {
      id: 'reg-nav-guide',
      title: 'راهنمای نرم‌افزار',
      aliases: ['راهنما', 'آموزش', 'شرح بخش‌ها', 'کمک'],
      keywords: ['مستندات کاربری', 'نحوه کار', 'پرسش و پاسخ'],
      parentPath: [],
      mainSection: 'راهنما',
      targetId: 'route:support:guide',
      resultType: 'صفحه',
      description: 'آموزش کامل کار با بخش‌های دفتر فنی گلزار شهدا',
      navigation: { kind: 'route', route: 'support', supportTab: 'guide', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 75,
      hierarchyTier: 'main',
    },

    // =========================================================================
    // 2. Budget Sub-Tabs
    // =========================================================================
    {
      id: 'reg-budget-credits',
      title: 'وضعیت اعتبارات پروژه‌ها',
      aliases: ['جدول اعتبارات', 'اعتبارات پروژه‌ها', 'بودجه مصوب پروژه‌ها'],
      keywords: ['اعتبار مصوب', 'ابلاغی', 'تخصیص یافته', 'تامین اعتبار', 'پایش کارکرد'],
      parentPath: ['بودجه و اعتبارات'],
      mainSection: 'بودجه و اعتبارات',
      targetId: 'budget:credits',
      resultType: 'تب',
      description: 'جدول اعتبار مصوب، ابلاغی، تخصیص‌یافته و تأمین اعتبار پروژه‌ها',
      navigation: { kind: 'route', route: 'budget', subTab: 'credits', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-budget-payments',
      title: 'پرداخت‌ها و تسویه‌ها',
      aliases: ['ثبت پرداخت', 'پرداختی‌ها', 'دفتر پرداخت'],
      keywords: ['واریزی', 'تسویه حساب', 'پرداخت صورت وضعیت', 'اسناد پرداخت'],
      parentPath: ['بودجه و اعتبارات'],
      mainSection: 'بودجه و اعتبارات',
      targetId: 'budget:payments',
      resultType: 'تب',
      description: 'ثبت و بررسی پرداخت‌های انجام‌شده روی پروژه‌ها و صورت‌وضعیت‌ها',
      navigation: { kind: 'route', route: 'budget', subTab: 'payments', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-budget-proposals',
      title: 'پیشنهاد بودجه سال آینده',
      aliases: ['بودجه پیشنهادی', 'فرم ۲۰ ستونه ۱۴۰۶', 'پیشنهاد بودجه ۱۴۰۶'],
      keywords: ['1406', 'بیست ستونه', 'برآورد هزینه', 'ردیف پیشنهادی', 'اکسل'],
      parentPath: ['بودجه و اعتبارات'],
      mainSection: 'بودجه و اعتبارات',
      targetId: 'budget:proposals',
      resultType: 'تب',
      description: 'مدیریت پیشنهاد بودجه سالانه و برآورد اعتبار پروژه‌ها',
      navigation: { kind: 'route', route: 'budget', subTab: 'proposals', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      showWhenEmpty: true,
      defaultPriority: 88,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-budget-org-proposal',
      title: 'فرم رسمی پیشنهاد بودجه ۲۰ ستونه ۱۴۰۶',
      aliases: ['فرم ۲۰ ستونه', 'فرم بودجه پیشنهادی ۱۴۰۶', 'پیشنهاد بودجه سازمانی'],
      keywords: ['1406', 'بیست ستونه', 'org proposal', 'خروجی اکسل'],
      parentPath: ['بودجه و اعتبارات'],
      mainSection: 'بودجه و اعتبارات',
      targetId: 'budget:org-proposal',
      resultType: 'تب',
      description: 'تکمیل فرم رسمی ۲۰ ستونه پیشنهاد بودجه سال ۱۴۰۶',
      navigation: {
        kind: 'route',
        route: 'budget',
        subTab: 'org-proposal',
        formTemplateId: ORG_BUDGET_PROPOSAL_TEMPLATE_ID,
        mode: 'drill',
      },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-budget-org-tracking',
      title: 'فرم پیگیری بودجه و اجرای پروژه ۱۴ ستونه ۱۴۰۵',
      aliases: ['فرم ۱۴ ستونه', 'پیگیری بودجه ۱۴۰۵', 'فرم پیگیری بودجه'],
      keywords: ['1405', 'چهارده ستونه', 'org tracking', 'پیگیری اعتبار'],
      parentPath: ['بودجه و اعتبارات'],
      mainSection: 'بودجه و اعتبارات',
      targetId: 'budget:org-tracking',
      resultType: 'تب',
      description: 'ثبت ردیف‌های پیگیری اعتبار، قرارداد و پیشرفت پروژه (۱۴ ستونه ۱۴۰۵)',
      navigation: {
        kind: 'route',
        route: 'budget',
        subTab: 'org-tracking',
        formTemplateId: ORG_BUDGET_TRACKING_TEMPLATE_ID,
        mode: 'drill',
      },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },

    // =========================================================================
    // 3. Documents & Forms Tabs
    // =========================================================================
    {
      id: 'reg-docs-archive',
      title: 'بایگانی اسناد و مکاتبات',
      aliases: ['آرشیو اسناد', 'لیست نامه‌ها', 'ثبت نامه جدید'],
      keywords: ['وارده', 'صادره', 'مکاتبه', 'شماره نامه', 'دستورکار'],
      parentPath: ['اسناد و مکاتبات'],
      mainSection: 'اسناد و مکاتبات',
      targetId: 'documents:archive',
      resultType: 'تب',
      description: 'مشاهده، جست‌وجو و ثبت مکاتبات و اسناد بایگانی‌شده',
      navigation: { kind: 'route', route: 'documents', subTab: 'archive', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-docs-forms',
      title: 'فرم‌ساز سازمانی و تکمیل فرم‌های رسمی',
      aliases: ['فرم‌ساز', 'فرم ساز', 'مدیریت فرم‌ها', 'فرم‌های رسمی'],
      keywords: ['تکمیل فرم', 'بخشنامه', 'دستورالعمل', 'قالب فرم'],
      parentPath: ['اسناد و مکاتبات'],
      mainSection: 'اسناد و مکاتبات',
      targetId: 'documents:forms',
      resultType: 'تب',
      description: `${formTemplateCount} قالب فرم · ${formSubmissionCount} فرم تکمیل‌شده`,
      navigation: { kind: 'route', route: 'documents', subTab: 'forms', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-docs-delivery-minutes',
      title: 'تکمیل صورتجلسه تحویل خدمات، کالا و اقلام قرارداد (FRM-TF-02)',
      aliases: ['FRM-TF-02', 'صورتجلسه تحویل', 'فرم تحویل خدمات و کالا'],
      keywords: ['اقلام قرارداد', 'صورت جلسه تحویل', 'تحویل کالا', 'تحویل خدمات'],
      parentPath: ['اسناد و مکاتبات', 'فرم‌ساز سازمانی'],
      mainSection: 'اسناد و مکاتبات',
      targetId: 'documents:forms:ref_form_delivery_minutes',
      resultType: 'عملیات',
      description: 'ورود مستقیم به فرم رسمی تحویل خدمات، کالا و اقلام قرارداد',
      navigation: {
        kind: 'route',
        route: 'documents',
        subTab: 'forms',
        formTemplateId: 'ref_form_delivery_minutes',
        openFormNew: true,
        mode: 'drill',
      },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'action',
    },

    // =========================================================================
    // 4. Reports Center (all 8 real REPORT_CARDS)
    // =========================================================================
    {
      id: 'reg-report-projects',
      title: 'گزارش جامع پروژه‌ها',
      aliases: ['گزارش پروژه‌ها', 'گزارش پروژه ها', 'فهرست پروژه‌ها'],
      keywords: ['خروجی', 'اکسل', 'pdf', 'word', 'وضعیت پروژه‌ها'],
      parentPath: ['گزارش‌ها'],
      mainSection: 'گزارش‌ها',
      targetId: 'reports:projects',
      resultType: 'گزارش',
      description: 'گزارش جدولی و رسمی وضعیت، پیشرفت و قراردادهای پروژه‌ها',
      navigation: { kind: 'route', route: 'reports', reportType: 'projects', reportDisplayMode: 'table', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-report-budget',
      title: 'گزارش بودجه و اعتبارات',
      aliases: ['گزارش بودجه', 'گزارش اعتبارات', 'گزارش جذب اعتبار'],
      keywords: ['مصوب', 'ابلاغی', 'تخصیص', 'تامین', 'مالی'],
      parentPath: ['گزارش‌ها'],
      mainSection: 'گزارش‌ها',
      targetId: 'reports:budget',
      resultType: 'گزارش',
      description: 'گزارش مقایسه‌ای اعتبار مصوب، ابلاغی، تخصیص‌یافته و پرداختی',
      navigation: { kind: 'route', route: 'reports', reportType: 'budget', reportDisplayMode: 'table', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-report-statements',
      title: 'گزارش جامع صورت‌وضعیت‌ها',
      aliases: ['گزارش صورت وضعیت', 'گزارش صورت‌وضعیت', 'گزارش صورت وضعیت ها'],
      keywords: ['صورت‌وضعیت', 'صورت وضعیت', 'کارکرد', 'پرداختی', 'خروجی'],
      parentPath: ['گزارش‌ها'],
      mainSection: 'گزارش‌ها',
      targetId: 'reports:statements',
      resultType: 'گزارش',
      description: 'جدول کامل صورت‌وضعیت‌ها با خروجی Word، Excel و PDF',
      navigation: { kind: 'route', route: 'reports', reportType: 'statements', reportDisplayMode: 'table', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-report-proposals',
      title: 'گزارش پیشنهادهای بودجه',
      aliases: ['گزارش پیشنهاد بودجه', 'گزارش بودجه پیشنهادی'],
      keywords: ['1406', 'برآورد', 'پیشنهادی'],
      parentPath: ['گزارش‌ها'],
      mainSection: 'گزارش‌ها',
      targetId: 'reports:proposals',
      resultType: 'گزارش',
      description: 'گزارش ردیف‌های بودجه پیشنهادی و برآورد سال آینده',
      navigation: { kind: 'route', route: 'reports', reportType: 'proposals', reportDisplayMode: 'table', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-report-actions',
      title: 'گزارش اقدامات و پیگیری‌ها',
      aliases: ['گزارش اقدامات', 'گزارش پیگیری‌ها'],
      keywords: ['مهلت', 'اولویت', 'فوری', 'عقب‌افتاده'],
      parentPath: ['گزارش‌ها'],
      mainSection: 'گزارش‌ها',
      targetId: 'reports:actions',
      resultType: 'گزارش',
      description: 'گزارش وضعیت انجام اقدامات و پیگیری‌های دفتر فنی',
      navigation: { kind: 'route', route: 'reports', reportType: 'actions', reportDisplayMode: 'table', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-report-documents',
      title: 'گزارش اسناد و مکاتبات',
      aliases: ['گزارش اسناد', 'گزارش نامه‌ها', 'گزارش مکاتبات'],
      keywords: ['بایگانی', 'وارده', 'صادره', 'شماره نامه'],
      parentPath: ['گزارش‌ها'],
      mainSection: 'گزارش‌ها',
      targetId: 'reports:documents',
      resultType: 'گزارش',
      description: 'گزارش کامل اسناد، مکاتبات و صورت‌جلسات ثبت‌شده',
      navigation: { kind: 'route', route: 'reports', reportType: 'documents', reportDisplayMode: 'table', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-report-office-activity',
      title: 'گزارش عملکرد دفتر فنی',
      aliases: ['عملکرد دفتر فنی', 'گزارش فعالیت‌ها'],
      keywords: ['آمار کلی', 'خلاصه عملکرد', 'مدیریتی'],
      parentPath: ['گزارش‌ها'],
      mainSection: 'گزارش‌ها',
      targetId: 'reports:office-activity',
      resultType: 'گزارش',
      description: 'جمع‌بندی عملکرد دفتر فنی در بازه انتخابی',
      navigation: { kind: 'route', route: 'reports', reportType: 'office-activity', reportDisplayMode: 'table', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-report-single-project',
      title: 'گزارش تک‌صفحه‌ای پروژه',
      aliases: ['گزارش تک صفحه‌ای', 'گزارش تک پروژه', 'شناسنامه پروژه'],
      keywords: ['چاپ پرونده', 'پرینت پروژه', 'خلاصه پروژه'],
      parentPath: ['گزارش‌ها'],
      mainSection: 'گزارش‌ها',
      targetId: 'reports:single-project',
      resultType: 'گزارش',
      description: 'گزارش جامع و قابل چاپ یک پروژه مشخص',
      navigation: { kind: 'route', route: 'reports', reportType: 'single-project', reportDisplayMode: 'table', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },

    // =========================================================================
    // 5. Support & Settings Tabs
    // =========================================================================
    {
      id: 'reg-support-people',
      title: 'مدیریت اشخاص، پیمانکاران و امضاکنندگان',
      aliases: ['اشخاص', 'پیمانکاران', 'امضاکنندگان', 'ناظران', 'مشاوران'],
      keywords: ['پرسنل', 'همکاران', 'امضا', 'مدیر پروژه'],
      parentPath: ['تنظیمات'],
      mainSection: 'تنظیمات',
      targetId: 'support:people',
      resultType: 'تب',
      description: `${peopleCount} شخص ثبت‌شده · پیمانکاران، ناظران و امضاکنندگان`,
      navigation: { kind: 'route', route: 'support', supportTab: 'people', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-support-media',
      title: 'مدیریت تصاویر گلزار شهدا و لوگوی رسمی',
      aliases: ['تصاویر', 'لوگو', 'نشان رسمی', 'گالری عکس'],
      keywords: ['رسانه', 'سربرگ', 'عکس گلزار'],
      parentPath: ['تنظیمات'],
      mainSection: 'تنظیمات',
      targetId: 'support:media',
      resultType: 'تب',
      description: 'افزودن تصاویر گالری و بارگذاری نشان سازمانی',
      navigation: { kind: 'route', route: 'support', supportTab: 'media', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-support-backup',
      title: 'پشتیبان‌گیری و بازیابی اطلاعات',
      aliases: ['پشتیبان‌گیری', 'بکاپ', 'backup', 'بازیابی', 'restore'],
      keywords: ['zip', 'json', 'نسخه پشتیبان', 'بازیابی اطلاعات'],
      parentPath: ['تنظیمات'],
      mainSection: 'تنظیمات',
      targetId: 'support:backup',
      resultType: 'تب',
      description: 'تهیه نسخه پشتیبان کامل و بازیابی امن اطلاعات محلی',
      navigation: { kind: 'route', route: 'support', supportTab: 'backup', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-support-transfer',
      title: 'انتقال و همگام‌سازی داده',
      aliases: ['انتقال داده', 'ایمپورت', 'اکسپورت', 'import', 'export'],
      keywords: ['ورود اطلاعات', 'خروج اطلاعات', 'json', 'zip'],
      parentPath: ['تنظیمات'],
      mainSection: 'تنظیمات',
      targetId: 'support:transfer',
      resultType: 'تب',
      description: 'خروجی و ورود بسته‌های اطلاعاتی بین دستگاه‌ها',
      navigation: { kind: 'route', route: 'support', supportTab: 'transfer', mode: 'drill' },
      enabled: true,
      requiresProject: false,
      hierarchyTier: 'subsection',
    },

    // =========================================================================
    // 6. Project Dossier Deep Sections — ProjectDetailView MANAGE_GROUPS
    //    & All 11 DossierRegisters (exact labels matching ProjectDetailView.tsx)
    // =========================================================================
    {
      id: 'reg-proj-window-manage',
      title: 'برنامه و کنترل پروژه',
      aliases: ['مدیریت پروژه', 'کنترل پروژه', 'پنجره مدیریت پروژه', 'برنامه ریزی پروژه'],
      keywords: ['داشبورد پروژه', 'مراحل اجرایی', 'موضوعات', 'دفتر کنترل هزینه', 'کنترل پروژه'],
      parentPath: [projectBreadcrumbPrefix],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:manage:planning',
      resultType: 'بخش داخلی',
      description: 'ورود به داشبورد، مراحل اجرایی ۱۸گانه و موضوعات و فعالیت‌های پروژه',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'dashboard' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-dashboard',
      title: 'داشبورد و وضعیت کلی',
      aliases: ['داشبورد پروژه', 'وضعیت کلی پروژه', 'خلاصه پرونده پروژه'],
      keywords: ['نمودار دوناتی', 'مصرف موضوعات', 'مانده اعتبار', 'شاخص‌های پروژه', 'تطبیق دفتر کل'],
      parentPath: [projectBreadcrumbPrefix, 'برنامه و کنترل پروژه'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:dashboard',
      resultType: 'تب',
      description: 'نمای کلی اعتبار، کارکرد تأییدشده، مصرف مؤثر و نمودارهای پرونده پروژه',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'dashboard' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-stages',
      title: 'مراحل اجرایی ۱۸گانه',
      aliases: ['مراحل اجرایی', 'مراحل پروژه', 'چک‌لیست مراحل ۱۸گانه'],
      keywords: ['18 مرحله', 'پیشرفت فیزیکی', 'زمان‌بندی مراحل', 'دلایل تاخیر'],
      parentPath: [projectBreadcrumbPrefix, 'برنامه و کنترل پروژه'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:stages',
      resultType: 'تب',
      description: 'مدیریت و پایش مراحل اجرایی ۱۸گانه پرونده پروژه',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'stages' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-topics',
      title: 'موضوعات و فعالیت‌ها',
      aliases: [
        'موضوعات و فعالیت ها',
        'دفتر موضوعات',
        'موضوعات پروژه',
        'فعالیت‌های پروژه',
        'فهرست موضوعات',
      ],
      keywords: ['مصرف موضوع', 'مقدار اولیه', 'اعتبار موضوع', 'واحد اندازه‌گیری', 'موضوع هزینه'],
      parentPath: [projectBreadcrumbPrefix, 'برنامه و کنترل پروژه'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:topics',
      resultType: 'تب',
      description: 'تعریف موضوعات، مقادیر و اعتبار اولیه و پایش مصرف هر موضوع',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'topics' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-work-orders',
      title: 'دستورکارها',
      aliases: ['دستورکار', 'دستور کار', 'دفتر دستورکارها', 'دستورکارها و عملیات اجرایی'],
      keywords: ['ثبت دستورکار', 'تعهد دستورکار', 'مجری', 'گزارش انجام کار', 'عملیات اجرایی'],
      parentPath: [projectBreadcrumbPrefix, 'دستورکارها و عملیات اجرایی'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:work-orders',
      resultType: 'تب',
      description: 'مدیریت دستورکارهای صادرشده، مقادیر تعهدشده و گزارش‌های انجام کار',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'work-orders' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-expenses',
      title: 'ثبت هزینه و اسناد',
      aliases: [
        'اسناد هزینه',
        'دفتر اسناد هزینه',
        'ثبت هزینه',
        'فاکتورها',
        'هزینه‌های واقعی',
      ],
      keywords: ['سند هزینه', 'فاکتور', 'رسید', 'هم‌پوشانی', 'هزینه مستقل', 'ابطال سند'],
      parentPath: [projectBreadcrumbPrefix, 'کارکرد، هزینه و صورت‌وضعیت'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:expenses',
      resultType: 'تب',
      description: 'ثبت و بررسی اسناد هزینه، فاکتورها و طبقه‌بندی هم‌پوشانی با کارکرد',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'expenses' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-review-ledger',
      title: 'رسیدگی و دفتر کل کارکرد',
      aliases: [
        'رسیدگی',
        'دفتر کل کارکرد',
        'دفتر کل',
        'رسیدگی کارکرد',
        'پرونده‌های رسیدگی',
        'گزارش کارکرد',
        'کارکرد و هزینه',
      ],
      keywords: ['پرونده رسیدگی دستورکار', 'کنترل فنی', 'نهایی‌سازی', 'مبالغ نهایی', 'دفتر کل پروژه'],
      parentPath: [projectBreadcrumbPrefix, 'کارکرد، هزینه و صورت‌وضعیت'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:review-ledger',
      resultType: 'تب',
      description: 'مدیریت پرونده‌های رسیدگی دستورکار و دفتر کل کارکرد و هزینه پروژه',
      navigation: {
        kind: 'project-deep',
        target: { window: 'manage', register: 'review-ledger', reviewSubTab: 'cases' },
      },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-review-ledger-tab',
      title: 'دفتر کل کارکرد و هزینه (تب دفتر کل)',
      aliases: ['دفتر کل کارکرد', 'دفتر کل پروژه', 'نمای دفتر کل', 'جدول دفتر کل'],
      keywords: ['دوره‌ای', 'فیلتر ماهانه', 'فصل', 'خروجی دفتر کل', 'مغایرت‌گیری'],
      parentPath: [projectBreadcrumbPrefix, 'کارکرد، هزینه و صورت‌وضعیت', 'رسیدگی و دفتر کل کارکرد'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:review-ledger:ledger',
      resultType: 'بخش داخلی',
      description: 'مشاهده جدول تجمیعی دفتر کل کارکردهای نهایی‌شده و فیلترهای دوره‌ای',
      navigation: {
        kind: 'project-deep',
        target: { window: 'manage', register: 'review-ledger', reviewSubTab: 'ledger' },
      },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'internal',
    },
    // Numbered internal sections inside WorkOrderReviewDossierRegister
    {
      id: 'reg-proj-review-sec-1',
      title: '۱. مشخصات پرونده',
      aliases: ['شماره ۱', 'شماره 1', 'بخش ۱', 'مشخصات پرونده رسیدگی'],
      keywords: ['شماره پرونده', 'دستورکار مرتبط', 'پیمانکار', 'بازه زمانی'],
      parentPath: [projectBreadcrumbPrefix, 'برنامه و کنترل پروژه', 'رسیدگی و دفتر کل کارکرد'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:review-section:header',
      resultType: 'بخش داخلی',
      description: 'بخش اول پرونده رسیدگی دستورکار: مشخصات پایه و بازه اجرا',
      navigation: {
        kind: 'project-deep',
        target: {
          window: 'manage',
          register: 'review-ledger',
          reviewSubTab: 'cases',
          reviewSectionKey: 'header',
        },
      },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'internal',
    },
    {
      id: 'reg-proj-review-sec-2',
      title: '۲. ثبت هزینه، گزارش انجام کار و مدارک',
      aliases: ['شماره ۲', 'شماره 2', 'بخش ۲', 'مدارک پرونده رسیدگی', 'گزارش انجام کار'],
      keywords: ['بارگذاری مدرک', 'تخصیص موضوع', 'ثبت هزینه در پرونده رسیدگی'],
      parentPath: [projectBreadcrumbPrefix, 'برنامه و کنترل پروژه', 'رسیدگی و دفتر کل کارکرد'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:review-section:docs',
      resultType: 'بخش داخلی',
      description: 'بخش دوم پرونده رسیدگی: ثبت هزینه، گزارش انجام کار و مدارک پشتیبان',
      navigation: {
        kind: 'project-deep',
        target: {
          window: 'manage',
          register: 'review-ledger',
          reviewSubTab: 'cases',
          reviewSectionKey: 'docs',
        },
      },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'internal',
    },
    {
      id: 'reg-proj-review-sec-3',
      title: '۳. کنترل فنی کارکرد',
      aliases: ['شماره ۳', 'شماره 3', 'بخش ۳', 'کنترل فنی', 'نظریه فنی'],
      keywords: ['مقدار بررسی‌شده', 'تایید فنی', 'کارشناسی', 'کسر کارکرد'],
      parentPath: [projectBreadcrumbPrefix, 'برنامه و کنترل پروژه', 'رسیدگی و دفتر کل کارکرد'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:review-section:tech',
      resultType: 'بخش داخلی',
      description: 'بخش سوم پرونده رسیدگی: کنترل فنی مقادیر و نظریه کارشناسی',
      navigation: {
        kind: 'project-deep',
        target: {
          window: 'manage',
          register: 'review-ledger',
          reviewSubTab: 'cases',
          reviewSectionKey: 'tech',
        },
      },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'internal',
    },
    {
      id: 'reg-proj-review-sec-4',
      title: '۴. مبالغ نهایی تفکیک‌شده',
      aliases: [
        'مبالغ نهایی تفکیک‌شده',
        'مبالغ نهایی تفکیک شده',
        'مبالغ نهایی',
        'مبلغ نهایی',
        'تفکیک‌شده',
        'تفکیک شده',
        'شماره ۴',
        'شماره 4',
        'بخش ۴',
        'بخش 4',
        'بند ۴',
        'بند 4',
        '۴. مبالغ نهایی',
      ],
      keywords: [
        'مبلغ اسناد هزینه',
        'کارکرد اعلامی',
        'کارکرد بررسی شده',
        'صورت وضعیت ارسالی',
        'صورت وضعیت تایید شده',
        'تفکیک مبالغ',
        'رسیدگی مالی',
      ],
      parentPath: [projectBreadcrumbPrefix, 'برنامه و کنترل پروژه', 'رسیدگی و دفتر کل کارکرد'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:review-section:financial',
      resultType: 'بخش داخلی',
      description: 'بخش چهارم پرونده رسیدگی: نمایش تفکیک‌شده اسناد هزینه، کارکرد و صورت‌وضعیت',
      navigation: {
        kind: 'project-deep',
        target: {
          window: 'manage',
          register: 'review-ledger',
          reviewSubTab: 'cases',
          reviewSectionKey: 'financial',
        },
      },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'internal',
    },
    {
      id: 'reg-proj-review-sec-5',
      title: '۵. کنترل نهایی و انتقال به دفتر کل پروژه',
      aliases: ['شماره ۵', 'شماره 5', 'بخش ۵', 'کنترل نهایی', 'انتقال به دفتر کل', 'نهایی‌سازی پرونده'],
      keywords: ['چک لیست نهایی', 'تایید نهایی', 'بستن پرونده رسیدگی'],
      parentPath: [projectBreadcrumbPrefix, 'برنامه و کنترل پروژه', 'رسیدگی و دفتر کل کارکرد'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:review-section:final',
      resultType: 'بخش داخلی',
      description: 'بخش پنجم پرونده رسیدگی: چک‌لیست کنترل نهایی و انتقال به دفتر کل',
      navigation: {
        kind: 'project-deep',
        target: {
          window: 'manage',
          register: 'review-ledger',
          reviewSubTab: 'cases',
          reviewSectionKey: 'final',
        },
      },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'internal',
    },
    {
      id: 'reg-proj-statements',
      title: 'صورت‌وضعیت‌ها و صورت‌جلسات',
      aliases: [
        'صورت‌وضعیت',
        'صورت وضعیت',
        'صورتوضعیت',
        'صورت‌وضعیت‌ها',
        'صورت وضعیت ها',
        'تهیه صورت‌وضعیت',
        'تهیه صورت وضعیت',
        'صورت‌جلسات پروژه',
      ],
      keywords: ['موقت', 'قطعی', 'تعدیل', 'کسورات', 'ارزش افزوده', 'رسیدگی صورت وضعیت', 'ثبت صورت وضعیت'],
      parentPath: [projectBreadcrumbPrefix, 'کارکرد، هزینه و صورت‌وضعیت'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:minutes',
      resultType: 'عملیات',
      description: 'مشاهده، تهیه و رسیدگی به صورت‌وضعیت‌ها و صورت‌جلسات پروژه',
      navigation: {
        kind: 'project-deep',
        target: { window: 'manage', register: 'minutes', openStatementCreator: true },
      },
      enabled: true,
      requiresProject: true,
      showWhenEmpty: true,
      defaultPriority: 92,
      hierarchyTier: 'action',
    },
    {
      id: 'reg-proj-contracts',
      title: 'قراردادها و الحاقیه‌ها',
      aliases: ['قرارداد', 'الحاقیه', 'قرارداد پروژه', 'تعدیل مبلغ قرارداد'],
      keywords: ['مبلغ اولیه قرارداد', 'مدت پیمان', 'تمدید', 'پیمانکار'],
      parentPath: [projectBreadcrumbPrefix, 'قراردادها و اسناد پروژه'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:contracts',
      resultType: 'تب',
      description: 'مدیریت قرارداد اصلی، الحاقیه‌ها و تغییرات مبلغ پیمان',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'contracts' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-correspondence',
      title: 'مکاتبات و پیوست‌ها',
      aliases: ['مکاتبات پروژه', 'پیوست‌های پروژه', 'نامه‌های پروژه'],
      keywords: ['آرشیو پیوست', 'فایل‌های پروژه', 'نامه وارده', 'نامه صادره'],
      parentPath: [projectBreadcrumbPrefix, 'قراردادها و اسناد پروژه'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:correspondence',
      resultType: 'تب',
      description: 'آرشیو نامه‌ها، مکاتبات و فایل‌های پیوست مرتبط با پروژه',
      navigation: {
        kind: 'project-deep',
        target: { window: 'manage', register: 'correspondence', docMode: 'letters' },
      },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-actions',
      title: 'اقدامات و پیگیری‌های پروژه',
      aliases: ['پیگیری‌های پروژه', 'اقدامات پروژه'],
      keywords: ['ثبت اقدام پروژه', 'کارهای باز پروژه'],
      parentPath: [projectBreadcrumbPrefix, 'پیگیری و اقدامات'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:actions',
      resultType: 'تب',
      description: 'مدیریت اقدامات و پیگیری‌های اختصاصی این پروژه',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'actions' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-relations',
      title: 'پروژه‌های مرتبط',
      aliases: ['ارتباط بین پروژه‌ها', 'پروژه‌های وابسته'],
      keywords: ['پیش‌نیاز', 'وابسته', 'مرتبط'],
      parentPath: [projectBreadcrumbPrefix, 'پیگیری و اقدامات'],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:register:relations',
      resultType: 'تب',
      description: 'مشاهده و ثبت ارتباط دوطرفه با سایر پرونده‌های پروژه',
      navigation: { kind: 'project-deep', target: { window: 'manage', register: 'relations' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-reports-center',
      title: 'مرکز گزارش‌ها و خروجی‌های پرونده پروژه',
      aliases: ['گزارش‌های پرونده پروژه', 'خروجی پروژه', 'گزارش کنترل هزینه پروژه'],
      keywords: ['پرینت پروژه', 'pdf پروژه', 'excel پروژه', 'تطبیق اعتبار'],
      parentPath: [projectBreadcrumbPrefix],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:window:reports',
      resultType: 'گزارش',
      description: 'گزارش‌های اختصاصی، تطبیق مصرف و خروجی‌های رسمی پرونده پروژه',
      navigation: { kind: 'project-deep', target: { window: 'reports' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
    {
      id: 'reg-proj-details',
      title: 'مشخصات و اطلاعات پایه پروژه',
      aliases: ['مشخصات پروژه', 'اطلاعات پایه پروژه', 'ویرایش پروژه'],
      keywords: ['کد پروژه', 'موقعیت', 'تصویر پروژه', 'توضیحات پروژه'],
      parentPath: [projectBreadcrumbPrefix],
      mainSection: 'مدیریت پروژه‌ها',
      targetId: 'project:window:details',
      resultType: 'بخش داخلی',
      description: 'مشاهده و ویرایش اطلاعات پایه، کد و مشخصات شناسنامه‌ای پروژه',
      navigation: { kind: 'project-deep', target: { window: 'details' } },
      enabled: true,
      requiresProject: true,
      hierarchyTier: 'subsection',
    },
  ];

  // Guarantee strict deduplication by id
  const seen = new Set<string>();
  return items.filter((entry) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
}

function getTierRankBonus(item: GlobalSearchRegistryItem, isExactTitle: boolean, isExactAlias: boolean): number {
  if (isExactTitle) return 10000;
  if (isExactAlias) {
    if (item.hierarchyTier === 'main') return 9200;
    if (item.hierarchyTier === 'subsection') return 8800;
    if (item.hierarchyTier === 'internal') return 8500;
    return 8200;
  }
  if (item.hierarchyTier === 'main') return 4000;
  if (item.hierarchyTier === 'subsection') return 3000;
  if (item.hierarchyTier === 'action') return 2500;
  return 2000;
}

/**
 * Ranks and filters registry items against a Persian/English user query.
 * - Normalizes Arabic/Persian letters, digits, ZWNJ, punctuation, whitespace, and English case.
 * - Supports exact phrase, multi-word, out-of-order, partial, synonym/keyword, and limited typo (edit distance <= 1).
 * - Excludes disabled entries so users can never navigate to disabled targets.
 * - Deduplicates by item ID.
 */
export function searchGlobalRegistry(
  query: string,
  entries: GlobalSearchRegistryItem[]
): GlobalSearchMatch[] {
  const enabledEntries = entries.filter((e) => e.enabled);
  const prepared = prepareSearchQuery(query);

  if (prepared.tokens.length === 0) {
    return enabledEntries
      .filter((e) => e.showWhenEmpty)
      .sort((a, b) => (b.defaultPriority ?? 0) - (a.defaultPriority ?? 0))
      .map((item) => ({
        item,
        breadcrumbPath: [...item.parentPath, item.title].join(' ← '),
        score: item.defaultPriority ?? 0,
        matchTier: item.hierarchyTier === 'main' ? 'main-section' : 'subsection',
        usedTypoTolerance: false,
      }));
  }

  const seenIds = new Set<string>();
  const matches: GlobalSearchMatch[] = [];

  for (const item of enabledEntries) {
    if (seenIds.has(item.id)) continue;

    const normTitle = normalizePersianSearchText(item.title);
    const compactTitle = compactPersianSearchText(normTitle);
    const normAliases = item.aliases.map((a) => normalizePersianSearchText(a));
    const compactAliases = normAliases.map((a) => compactPersianSearchText(a));
    const normKeywords = item.keywords.map((k) => normalizePersianSearchText(k));
    const normBreadcrumb = normalizePersianSearchText([...item.parentPath, item.title].join(' '));
    const normDescription = normalizePersianSearchText(item.description);

    const fullNorm = [
      normTitle,
      ...normAliases,
      ...normKeywords,
      normBreadcrumb,
      normDescription,
    ].join(' ');
    const fullCompact = compactPersianSearchText(fullNorm);

    const isExactTitle =
      normTitle === prepared.normalized ||
      (Boolean(prepared.compact) && compactTitle === prepared.compact);
    const isExactAlias = normAliases.some(
      (a, idx) => a === prepared.normalized || (Boolean(prepared.compact) && compactAliases[idx] === prepared.compact)
    );
    const phraseInTitle =
      normTitle.includes(prepared.normalized) ||
      (Boolean(prepared.compact) && compactTitle.includes(prepared.compact));
    const phraseInAlias = normAliases.some(
      (a, idx) => a.includes(prepared.normalized) || (Boolean(prepared.compact) && compactAliases[idx].includes(prepared.compact))
    );
    const phraseInAny =
      fullNorm.includes(prepared.normalized) ||
      (Boolean(prepared.compact) && fullCompact.includes(prepared.compact));

    let allTokensMatched = true;
    let usedTypoTolerance = false;
    let titleTokenHits = 0;
    let aliasTokenHits = 0;
    let keywordTokenHits = 0;

    if (!phraseInAny) {
      for (let i = 0; i < prepared.tokens.length; i += 1) {
        const tok = prepared.tokens[i];
        const cTok = prepared.compactTokens[i] ?? tok;
        const matchState = tokenMatchesFieldWithTypo(tok, cTok, fullNorm, fullCompact);
        if (matchState === 'none') {
          allTokensMatched = false;
          break;
        }
        if (matchState === 'typo') usedTypoTolerance = true;

        if (tokenMatchesFieldWithTypo(tok, cTok, normTitle, compactTitle) !== 'none') titleTokenHits += 1;
        if (normAliases.some((a, idx) => tokenMatchesFieldWithTypo(tok, cTok, a, compactAliases[idx]) !== 'none')) {
          aliasTokenHits += 1;
        }
        if (normKeywords.some((k) => tokenMatchesFieldWithTypo(tok, cTok, k, compactPersianSearchText(k)) !== 'none')) {
          keywordTokenHits += 1;
        }
      }
      if (!allTokensMatched) continue;
    } else {
      for (let i = 0; i < prepared.tokens.length; i += 1) {
        const tok = prepared.tokens[i];
        const cTok = prepared.compactTokens[i] ?? tok;
        if (normTitle.includes(tok) || compactTitle.includes(cTok)) titleTokenHits += 1;
        if (normAliases.some((a, idx) => a.includes(tok) || compactAliases[idx].includes(cTok))) {
          aliasTokenHits += 1;
        }
        if (normKeywords.some((k) => k.includes(tok) || compactPersianSearchText(k).includes(cTok))) {
          keywordTokenHits += 1;
        }
      }
    }

    let score = getTierRankBonus(item, isExactTitle, isExactAlias);
    let matchTier: GlobalSearchMatch['matchTier'] = 'partial-synonym-typo';

    if (isExactTitle) {
      matchTier = 'exact-title';
      score += 1000;
    } else if (isExactAlias) {
      matchTier =
        item.hierarchyTier === 'main'
          ? 'main-section'
          : item.hierarchyTier === 'action'
            ? 'action'
            : 'subsection';
      score += 650;
    } else if (phraseInTitle) {
      matchTier =
        item.hierarchyTier === 'main'
          ? 'main-section'
          : item.hierarchyTier === 'action'
            ? 'action'
            : 'subsection';
      score += normTitle.startsWith(prepared.normalized) ? 900 : 700;
    } else if (phraseInAlias) {
      matchTier =
        item.hierarchyTier === 'main'
          ? 'main-section'
          : item.hierarchyTier === 'action'
            ? 'action'
            : 'subsection';
      score += 550;
    } else if (prepared.tokens.length > 1 && phraseInAny) {
      matchTier = 'multi-word';
      score += 420;
    } else if (prepared.tokens.length > 1 && !usedTypoTolerance) {
      matchTier = 'multi-word';
      score += 320;
    } else {
      matchTier = 'partial-synonym-typo';
      score += usedTypoTolerance ? 80 : 180;
    }

    score += titleTokenHits * 120 + aliasTokenHits * 75 + keywordTokenHits * 40;
    if (normTitle.length > 0) {
      // Mild preference for concise, directly matching titles over sprawling descriptions
      score += Math.max(0, 60 - normTitle.length);
    }
    if (usedTypoTolerance) {
      score -= 250;
    }

    seenIds.add(item.id);
    matches.push({
      item,
      breadcrumbPath: [...item.parentPath, item.title].join(' ← '),
      score,
      matchTier,
      usedTypoTolerance,
    });
  }

  matches.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title, 'fa'));
  return matches;
}
