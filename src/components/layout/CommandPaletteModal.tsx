import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpLeft,
  BarChart3,
  CheckSquare,
  ClipboardCheck,
  Database,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Paperclip,
  Receipt,
  Search,
  Settings,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AppRoute, Project } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import { NavigateOptions } from '../../utils/navigationHistory';
import { ProjectDetailTab } from '../projects/ProjectDetailView';
import { HELP_SECTIONS } from '../help/helpContent';
import {
  ORG_BUDGET_PROPOSAL_TEMPLATE_ID,
  ORG_BUDGET_TRACKING_TEMPLATE_ID,
} from '../../utils/orgBudgetForms';
import { formatAmount, formatJalaliDate, formatRial, toPersianDigits } from '../../utils/format';
import {
  extractIndexableValues,
  indexableAmountText,
  indexableDateText,
  prepareSearchQuery,
  scoreSearchBuckets,
  SearchFieldBucket,
} from '../../utils/searchEngine';
import { useModalLayer } from '../../utils/modalStack';

interface CommandPaletteModalProps {
  open: boolean;
  store: AppStore;
  onClose: () => void;
  onNavigate: (route: AppRoute, options?: NavigateOptions) => void;
  onOpenProject: (
    project: Project,
    options?: { subTab?: ProjectDetailTab; openStatementCreator?: boolean }
  ) => void;
}

type SearchResultGroup =
  | 'اقدامات سریع و بخش‌ها'
  | 'پروژه‌ها'
  | 'صورت‌وضعیت‌ها'
  | 'اقدامات و پیگیری‌ها'
  | 'اسناد و مکاتبات'
  | 'بودجه، پرداخت و پیشنهادها'
  | 'اشخاص و امضاکنندگان'
  | 'فرم‌های سازمانی'
  | 'پیوست‌ها و فایل‌ها'
  | 'راهنمای نرم‌افزار';

interface SearchResultItem {
  id: string;
  group: SearchResultGroup;
  title: string;
  meta: string;
  matchedHint?: string;
  score: number;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface IndexedEntry {
  id: string;
  group: SearchResultGroup;
  title: string;
  meta: string;
  icon: React.ComponentType<{ className?: string }>;
  buckets: SearchFieldBucket[];
  showWhenEmpty?: boolean;
  defaultPriority?: number;
  onSelect: () => void;
}

const DEFAULT_GROUP_ORDER: SearchResultGroup[] = [
  'اقدامات سریع و بخش‌ها',
  'پروژه‌ها',
  'صورت‌وضعیت‌ها',
  'اقدامات و پیگیری‌ها',
  'اسناد و مکاتبات',
  'بودجه، پرداخت و پیشنهادها',
  'اشخاص و امضاکنندگان',
  'فرم‌های سازمانی',
  'پیوست‌ها و فایل‌ها',
  'راهنمای نرم‌افزار',
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  store,
  onClose,
  onNavigate,
  onOpenProject,
}) => {
  const modalRank = useModalLayer(open, onClose, 'بستن جست‌وجوی سریع');
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<'همه' | SearchResultGroup>('همه');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedGroup('همه');
    setActiveIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(id);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const projectById = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p])),
    [store.projects]
  );

  // Build comprehensive word-by-word search index across EVERY module, action, and record in the software
  const allIndexedEntries = useMemo<IndexedEntry[]>(() => {
    const entries: IndexedEntry[] = [];

    // 1. Core Navigation, Sub-sections, Reports & Direct Workflow Actions
    const staticShortcuts: IndexedEntry[] = [
      {
        id: 'nav-dashboard',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'داشبورد مدیریتی',
        meta: 'نمای کلی وضعیت پروژه‌ها، نمودار بودجه و اقدامات فوری',
        icon: Home,
        showWhenEmpty: true,
        defaultPriority: 100,
        buckets: [
          { text: 'داشبورد مدیریتی صفحه اصلی خانه', weight: 30 },
          { text: 'نمای کلی وضعیت پروژه‌ها جذب اعتبار اقدامات فوری مهلت نزدیک گالری', weight: 12 },
        ],
        onSelect: () => onNavigate('dashboard', { mode: 'sidebar' }),
      },
      {
        id: 'nav-projects',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'پرونده پروژه‌ها',
        meta: `${toPersianDigits(store.projects.length)} پرونده ثبت‌شده · ایجاد و مدیریت پرونده‌های پروژه`,
        icon: FolderKanban,
        showWhenEmpty: true,
        defaultPriority: 95,
        buckets: [
          { text: 'پرونده پروژه‌ها لیست پروژه‌ها پروژه جدید ثبت پروژه', weight: 30 },
          { text: 'قرارداد پیمانکار پیشرفت فیزیکی مراحل پروژه اقدامات مستقیم پرونده', weight: 12 },
        ],
        onSelect: () => onNavigate('projects', { mode: 'sidebar' }),
      },
      {
        id: 'action-statements-hub',
        group: 'اقدامات سریع و بخش‌ها',
        title:
          store.projects.length === 1
            ? `تهیه صورت‌وضعیت — ${store.projects[0].title}`
            : 'تهیه صورت‌وضعیت و رسیدگی فنی صورت‌وضعیت‌ها',
        meta:
          store.projects.length === 1
            ? `باز کردن مستقیم فرم تهیه صورت‌وضعیت برای پروژه ${store.projects[0].code}`
            : store.projects.length > 1
              ? 'ورود به پرونده پروژه‌ها یا انتخاب مستقیم پروژه از نتایج پایین برای تهیه صورت‌وضعیت'
              : 'برای تهیه صورت‌وضعیت ابتدا از بخش پرونده پروژه‌ها یک پروژه ایجاد کنید',
        icon: ClipboardCheck,
        showWhenEmpty: true,
        defaultPriority: 92,
        buckets: [
          {
            text: 'تهیه صورت‌وضعیت تهیه صورت وضعیت صورت وضعیت صورت‌وضعیت ثبت صورت وضعیت جدید',
            weight: 42,
          },
          {
            text: 'اقدامات مستقیم روی پرونده پروژه فرم رسیدگی صورت وضعیت موقت قطعی تعدیل کسورات ارزش افزوده',
            weight: 18,
          },
        ],
        onSelect: () => {
          if (store.projects.length === 1) {
            onOpenProject(store.projects[0], { openStatementCreator: true });
          } else {
            onNavigate('projects', { mode: 'drill' });
          }
        },
      },
      {
        id: 'nav-budget-credits',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'بودجه و اعتبارات — وضعیت اعتبارات و سوابق پرداخت‌ها',
        meta: 'اعتبار مصوب، ابلاغی، تخصیص‌یافته، تأمین اعتبار و ثبت پرداخت',
        icon: Wallet,
        showWhenEmpty: true,
        defaultPriority: 90,
        buckets: [
          {
            text: 'بودجه و اعتبارات بررسی وضعیت اعتبارات سوابق پرداخت‌ها ثبت پرداخت جدید تخصیص ماهانه',
            weight: 32,
          },
          { text: 'اعتبار مصوب ابلاغی تخصیص یافته تامین اعتبار سند مالی پرداختی', weight: 16 },
        ],
        onSelect: () => onNavigate('budget', { subTab: 'credits', mode: 'sidebar' }),
      },
      {
        id: 'nav-budget-proposals',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'پیشنهاد بودجه سال آینده (فرم رسمی ۲۰ ستونه ۱۴۰۶)',
        meta: 'تکمیل فرم بودجه پیشنهادی سالانه، برآورد هزینه و خروجی Excel',
        icon: FileSpreadsheet,
        showWhenEmpty: true,
        defaultPriority: 88,
        buckets: [
          {
            text: 'پیشنهاد بودجه سال آینده فرم بودجه پیشنهادی سالانه 1406 بودجه پیشنهادی',
            weight: 34,
          },
          { text: 'برآورد هزینه ردیف پیشنهادی بیست ستونه اکسل چاپ بودجه', weight: 14 },
        ],
        onSelect: () => onNavigate('budget', { subTab: 'proposals', mode: 'drill' }),
      },
      {
        id: 'nav-budget-tracking-1405',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'فرم پیگیری بودجه و اجرای پروژه (۱۴ ستونه ۱۴۰۵)',
        meta: 'ثبت ردیف‌های پیگیری اعتبار، قرارداد و پیشرفت پروژه',
        icon: FileSpreadsheet,
        buckets: [
          { text: 'فرم پیگیری بودجه و اجرای پروژه 1405 پیگیری بودجه چهارده ستونه', weight: 34 },
          { text: 'بودجه اعتبار پروژه خروجی اکسل جدول اطلاعات', weight: 14 },
        ],
        onSelect: () => onNavigate('budget', { subTab: 'org-tracking', mode: 'drill' }),
      },
      {
        id: 'nav-actions',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'اقدامات و پیگیری‌ها',
        meta: `${toPersianDigits(store.actions.length)} اقدام ثبت‌شده · پیگیری‌های فوری و مهلت نزدیک`,
        icon: CheckSquare,
        showWhenEmpty: true,
        defaultPriority: 86,
        buckets: [
          { text: 'اقدامات و پیگیری‌ها ثبت اقدام جدید کارهای فوری مهلت نزدیک عقب افتاده', weight: 30 },
          { text: 'پیگیری اولویت عادی فوری کم گزارش بازدید', weight: 14 },
        ],
        onSelect: () => onNavigate('actions', { mode: 'sidebar' }),
      },
      {
        id: 'nav-documents',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'اسناد و مکاتبات (نامه وارده، صادره، صورتجلسه، دستورکار)',
        meta: `${toPersianDigits(store.documents.length)} سند بایگانی‌شده`,
        icon: FileText,
        showWhenEmpty: true,
        defaultPriority: 84,
        buckets: [
          { text: 'اسناد و مکاتبات نامه وارده نامه صادره مکاتبه داخلی صورتجلسه قرارداد دستورکار', weight: 30 },
          { text: 'ثبت نامه جدید بایگانی اسناد شماره نامه پیوست', weight: 14 },
        ],
        onSelect: () => onNavigate('documents', { subTab: 'archive', mode: 'sidebar' }),
      },
      {
        id: 'nav-forms-builder',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'فرم‌ساز سازمانی و تکمیل فرم‌های رسمی',
        meta: `${toPersianDigits(store.formTemplates.length)} قالب فرم · ${toPersianDigits(store.formSubmissions.length)} فرم تکمیل‌شده`,
        icon: FilePlus2,
        buckets: [
          { text: 'فرم‌ساز فرم ساز مدیریت فرم‌ها دستورالعمل‌ها بخشنامه تکمیل فرم', weight: 32 },
          { text: 'صورتجلسه تحویل خدمات کالا اقلام قرارداد FRM-TF-02', weight: 20 },
        ],
        onSelect: () => onNavigate('documents', { subTab: 'forms', mode: 'drill' }),
      },
      {
        id: 'nav-delivery-minutes-form',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'تکمیل صورتجلسه تحویل خدمات، کالا و اقلام قرارداد (FRM-TF-02)',
        meta: 'ورود مستقیم به فرم رسمی تحویل خدمات و اقلام',
        icon: FilePlus2,
        buckets: [
          { text: 'تکمیل صورتجلسه تحویل خدمات کالا اقلام موضوع قرارداد FRM-TF-02 صورت جلسه', weight: 36 },
        ],
        onSelect: () =>
          onNavigate('documents', {
            subTab: 'forms',
            formTemplateId: 'ref_form_delivery_minutes',
            openFormNew: true,
            mode: 'drill',
          }),
      },
      {
        id: 'nav-reports-statements',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'گزارش جامع صورت‌وضعیت‌ها',
        meta: 'جدول کامل صورت‌وضعیت‌ها با خروجی Word، Excel و PDF',
        icon: BarChart3,
        buckets: [
          { text: 'گزارش جامع صورت‌وضعیت‌ها گزارش صورت وضعیت صورت وضعیت ها خروجی', weight: 36 },
          { text: 'چاپ pdf word excel گزارش گیری مالی', weight: 14 },
        ],
        onSelect: () =>
          onNavigate('reports', {
            reportType: 'statements',
            reportDisplayMode: 'table',
            mode: 'drill',
          }),
      },
      {
        id: 'nav-reports',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'گزارش‌گیری و خروجی‌های رسمی',
        meta: 'گزارش پروژه‌ها، بودجه، صورت‌وضعیت‌ها، اقدامات، اسناد · Word / Excel / PDF',
        icon: BarChart3,
        showWhenEmpty: true,
        defaultPriority: 82,
        buckets: [
          { text: 'گزارش‌گیری خروجی رسمی گزارش پروژه‌ها گزارش بودجه گزارش اقدامات گزارش اسناد', weight: 30 },
          { text: 'گزارش تک صفحه‌ای پروژه چاپ پرینت word excel pdf json نمودار', weight: 14 },
        ],
        onSelect: () => onNavigate('reports', { mode: 'sidebar' }),
      },
      {
        id: 'nav-people',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'مدیریت اشخاص، پیمانکاران و امضاکنندگان',
        meta: `${toPersianDigits(store.people.length)} شخص ثبت‌شده`,
        icon: Users,
        buckets: [
          { text: 'اشخاص پیمانکاران ناظران مشاوران امضاکنندگان پرسنل همکاران امضا', weight: 34 },
        ],
        onSelect: () => onNavigate('support', { supportTab: 'people', mode: 'drill' }),
      },
      {
        id: 'nav-media',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'مدیریت تصاویر گلزار شهدا و لوگوی رسمی',
        meta: 'افزودن تصاویر گالری و بارگذاری نشان سازمانی',
        icon: ImageIcon,
        buckets: [
          { text: 'مدیریت تصاویر عکس گلزار شهدا گالری لوگو نشان رسمی رسانه', weight: 32 },
        ],
        onSelect: () => onNavigate('support', { supportTab: 'media', mode: 'drill' }),
      },
      {
        id: 'nav-backup',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'پشتیبان‌گیری، بازیابی و انتقال داده (ZIP / JSON)',
        meta: 'تهیه نسخه پشتیبان کامل و بازیابی اطلاعات محلی',
        icon: Database,
        buckets: [
          { text: 'پشتیبان‌گیری بکاپ backup بازیابی restore zip json انتقال داده همگام‌سازی', weight: 32 },
        ],
        onSelect: () => onNavigate('support', { supportTab: 'backup', mode: 'drill' }),
      },
      {
        id: 'nav-settings',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'تنظیمات، پالت رنگی و به‌روزرسانی نرم‌افزار',
        meta: 'ظاهر سامانه، سربرگ، مسیر ذخیره، رمز ورود و بررسی نسخه جدید',
        icon: Settings,
        showWhenEmpty: true,
        defaultPriority: 78,
        buckets: [
          { text: 'تنظیمات پالت رنگی تم رنگ ظاهر به‌روزرسانی آپدیت بروزرسانی نسخه جدید', weight: 30 },
          { text: 'سربرگ مسیر ذخیره رمز عبور ورود اطلاعات پیش‌فرض امضاها', weight: 14 },
        ],
        onSelect: () => onNavigate('support', { supportTab: 'settings', mode: 'sidebar' }),
      },
      {
        id: 'nav-guide',
        group: 'اقدامات سریع و بخش‌ها',
        title: 'راهنمای نرم‌افزار و شرح بخش‌ها',
        meta: 'آموزش کامل کار با بخش‌های دفتر فنی',
        icon: HelpCircle,
        showWhenEmpty: true,
        defaultPriority: 75,
        buckets: [
          { text: 'راهنما آموزش شرح بخش‌ها راهنمای نرم‌افزار کمک', weight: 30 },
        ],
        onSelect: () => onNavigate('support', { supportTab: 'guide', mode: 'drill' }),
      },
    ];
    entries.push(...staticShortcuts);

    // 1b. Per-Project Direct Workflow Actions (e.g., "تهیه صورت‌وضعیت — [نام پروژه]")
    for (const project of store.projects) {
      entries.push({
        id: `quick-stmt-${project.id}`,
        group: 'اقدامات سریع و بخش‌ها',
        title: `تهیه صورت‌وضعیت — ${project.title}`,
        meta: `اقدام مستقیم روی پرونده ${project.code}${project.contractor ? ` · پیمانکار: ${project.contractor}` : ''}`,
        icon: ClipboardCheck,
        buckets: [
          {
            label: 'اقدام مستقیم',
            text: `تهیه صورت‌وضعیت تهیه صورت وضعیت ثبت صورت وضعیت صورت وضعیت جدید اقدامات مستقیم پرونده پروژه`,
            weight: 38,
          },
          {
            label: 'پروژه',
            text: `${project.title} ${project.code} ${project.contractor} ${project.contractNumber} ${project.location}`,
            weight: 26,
          },
        ],
        onSelect: () => onOpenProject(project, { openStatementCreator: true }),
      });
    }

    // 2. Projects (ALL fields + stages + contract amendments!)
    for (const project of store.projects) {
      const stagesText = (project.stages ?? [])
        .map((st) =>
          [
            st.title,
            st.status,
            st.responsibleName,
            st.notes,
            st.delayReason,
            st.correctiveAction,
            indexableDateText(st.startDate),
            indexableDateText(st.plannedEndDate),
            indexableDateText(st.completedDate),
          ]
            .filter(Boolean)
            .join(' ')
        )
        .join(' ');

      const amendmentsText = (project.contractAmendments ?? [])
        .map((am) =>
          [
            am.title,
            am.amendmentNumber,
            am.type,
            am.basisDocument,
            am.reason,
            am.approvedBy,
            indexableDateText(am.date),
            indexableDateText(am.newEndDate),
            indexableAmountText(am.amountChange),
          ]
            .filter(Boolean)
            .join(' ')
        )
        .join(' ');

      entries.push({
        id: `proj-${project.id}`,
        group: 'پروژه‌ها',
        title: project.title,
        meta: `کد ${project.code} · ${project.status} · پیشرفت ${toPersianDigits(project.physicalProgress)}٪${project.contractor ? ` · ${project.contractor}` : ''}`,
        icon: FolderKanban,
        showWhenEmpty: true,
        defaultPriority: 85,
        buckets: [
          { text: `${project.title} ${project.code}`, weight: 40 },
          {
            label: 'پیمانکار و عوامل',
            text: [
              project.contractor,
              project.contractorRepName,
              project.supervisorName,
              project.consultantName,
              project.client,
              project.responsibleDepartment,
              project.followUpOwner,
              project.relatedUnits,
              project.contactPhone,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 24,
          },
          {
            label: 'قرارداد و اعتبار',
            text: [
              project.contractNumber,
              project.ceoOrderNumber,
              project.ceoOrderNotes,
              project.budgetCode,
              project.fiscalYear,
              project.fundingSource,
              project.contractDuration,
              project.authorizationDocRef,
              indexableAmountText(project.contractAmount),
              indexableAmountText(project.initialContractAmount),
            ]
              .filter(Boolean)
              .join(' '),
            weight: 22,
          },
          {
            label: 'تاریخ‌ها',
            text: [
              indexableDateText(project.contractDate),
              indexableDateText(project.notificationDate),
              indexableDateText(project.ceoOrderDate),
              indexableDateText(project.plannedStartDate),
              indexableDateText(project.plannedEndDate),
              indexableDateText(project.effectiveStartDate),
              indexableDateText(project.effectiveEndDate),
            ]
              .filter(Boolean)
              .join(' '),
            weight: 20,
          },
          {
            label: 'موقعیت و شرح',
            text: [
              project.location,
              project.type,
              project.status,
              project.serviceScope,
              project.description,
              project.latestActionSummary,
              `${project.physicalProgress}%`,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 18,
          },
          { label: 'مراحل پروژه', text: stagesText, weight: 14 },
          { label: 'الحاقیه‌ها', text: amendmentsText, weight: 16 },
        ],
        onSelect: () => onOpenProject(project, { subTab: 'overview' }),
      });
    }

    // 3. Progress Statements (صورت‌وضعیت‌ها — every single field indexed!)
    for (const stmt of store.progressStatements) {
      const linkedProj = projectById.get(stmt.projectId);
      const workflowText = (stmt.workflowStages ?? [])
        .map((wf) =>
          [
            wf.title,
            wf.status,
            wf.responsibleName,
            wf.responsibleRole,
            wf.notes,
            wf.holdOrReturnReason,
            indexableDateText(wf.date),
          ]
            .filter(Boolean)
            .join(' ')
        )
        .join(' ');
      const sigText = (stmt.signatures ?? [])
        .map((sg) => `${sg.snapshotFullName} ${sg.snapshotRoleTitle} ${sg.comment}`)
        .join(' ');
      const historyText = (stmt.history ?? [])
        .map((h) => `${h.actor} ${h.summary}`)
        .join(' ');

      entries.push({
        id: `stmt-${stmt.id}`,
        group: 'صورت‌وضعیت‌ها',
        title: `صورت‌وضعیت ${stmt.statementNumber} (${stmt.statementType}) — ${stmt.projectTitle || linkedProj?.title || ''}`,
        meta: `${stmt.status} · مبلغ دوره: ${formatRial(stmt.currentStatementAmount)} · قابل پرداخت: ${formatRial(stmt.netPayableAmount)}${stmt.receiptDate ? ` · ${formatJalaliDate(stmt.receiptDate)}` : ''}`,
        icon: Receipt,
        buckets: [
          {
            text: `صورت‌وضعیت صورت وضعیت ${stmt.statementNumber} ${stmt.statementType} ${stmt.projectTitle} ${stmt.projectCode}`,
            weight: 42,
          },
          {
            label: 'پیمانکار و قرارداد',
            text: [
              stmt.contractorName,
              stmt.contractOrOrderNumber,
              stmt.ceoOrderNumber,
              stmt.budgetCode,
              stmt.fiscalYear,
              stmt.fundingSource,
              stmt.workPeriodLabel,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 24,
          },
          {
            label: 'مبالغ',
            text: [
              indexableAmountText(stmt.currentStatementAmount),
              indexableAmountText(stmt.netPayableAmount),
              indexableAmountText(stmt.cumulativeAmount),
              indexableAmountText(stmt.modifiedContractAmount),
              indexableAmountText(stmt.initialContractAmount),
              indexableAmountText(stmt.vatAmount),
              indexableAmountText(stmt.deductionsAmount),
              stmt.currentStatementAmountWords,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 24,
          },
          {
            label: 'تاریخ‌ها',
            text: [
              indexableDateText(stmt.receiptDate),
              indexableDateText(stmt.preparationDate),
              indexableDateText(stmt.referralDate),
              indexableDateText(stmt.contractDate),
              indexableDateText(stmt.workPeriodFrom),
              indexableDateText(stmt.workPeriodTo),
            ]
              .filter(Boolean)
              .join(' '),
            weight: 20,
          },
          {
            label: 'کنترل فنی و شرح',
            text: [
              stmt.status,
              stmt.technicalReviewResult,
              stmt.defectResolutionStatus,
              stmt.receivedDocuments,
              stmt.documentReviewNotes,
              stmt.supervisorReport,
              stmt.quantityVerification,
              stmt.discrepanciesAndDefects,
              stmt.expertOpinion,
              stmt.deductionsNotes,
              stmt.otherDeductionsNotes,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 16,
          },
          { label: 'گردش ارجاع و امضا', text: `${workflowText} ${sigText} ${historyText}`, weight: 14 },
        ],
        onSelect: () => {
          if (linkedProj) {
            onOpenProject(linkedProj, { subTab: 'minutes' });
          } else {
            onNavigate('reports', { reportType: 'statements', mode: 'drill' });
          }
        },
      });
    }

    // 4. Actions & Follow-ups
    for (const act of store.actions) {
      const linkedProj = act.projectId ? projectById.get(act.projectId) : undefined;
      entries.push({
        id: `act-${act.id}`,
        group: 'اقدامات و پیگیری‌ها',
        title: act.title,
        meta: `اولویت ${act.priority} · ${act.status}${linkedProj ? ` · ${linkedProj.title}` : ''}${act.dueDate ? ` · مهلت ${formatJalaliDate(act.dueDate)}` : ''}`,
        icon: CheckSquare,
        buckets: [
          { text: act.title, weight: 38 },
          {
            label: 'شرح و نتیجه پیگیری',
            text: [act.description, act.followUpResult, act.notes, act.priority, act.status]
              .filter(Boolean)
              .join(' '),
            weight: 22,
          },
          {
            label: 'تاریخ‌ها',
            text: [
              indexableDateText(act.registeredDate),
              indexableDateText(act.dueDate),
              indexableDateText(act.completedDate),
            ]
              .filter(Boolean)
              .join(' '),
            weight: 20,
          },
          {
            label: 'پروژه مرتبط',
            text: linkedProj ? `${linkedProj.title} ${linkedProj.code} ${linkedProj.contractor}` : '',
            weight: 18,
          },
        ],
        onSelect: () => onNavigate('actions', { mode: 'drill' }),
      });
    }

    // 5. Documents & Correspondence
    for (const doc of store.documents) {
      const linkedProj = doc.projectId ? projectById.get(doc.projectId) : undefined;
      const sigText = (doc.signatures ?? [])
        .map((s) => `${s.snapshotFullName} ${s.snapshotRoleTitle} ${s.comment}`)
        .join(' ');
      const roleLabel =
        doc.partyRole ||
        (doc.category === 'نامه وارده'
          ? 'فرستنده'
          : doc.category === 'نامه صادره'
            ? 'گیرنده'
            : 'طرف سند');
      entries.push({
        id: `doc-${doc.id}`,
        group: 'اسناد و مکاتبات',
        title: doc.subject,
        meta: `${doc.category}${doc.systemDocumentNumber ? ` · کد سامانه ${doc.systemDocumentNumber}` : ''}${doc.documentNumber ? ` · شماره ${doc.documentNumber}` : ''} · ${formatJalaliDate(doc.date)}${doc.senderOrReceiver ? ` · ${roleLabel}: ${doc.senderOrReceiver}` : ''}${doc.budgetCode ? ` · کد بودجه ${doc.budgetCode}` : ''}`,
        icon: FileText,
        buckets: [
          {
            text: `${doc.subject} ${doc.systemDocumentNumber ?? ''} ${doc.documentNumber} ${doc.category} ${doc.budgetCode ?? ''}`,
            weight: 42,
          },
          {
            label: 'فرستنده/گیرنده و خلاصه',
            text: [roleLabel, doc.senderOrReceiver, doc.summary, doc.status, sigText].filter(Boolean).join(' '),
            weight: 22,
          },
          { label: 'تاریخ', text: indexableDateText(doc.date), weight: 20 },
          {
            label: 'پروژه مرتبط',
            text: linkedProj ? `${linkedProj.title} ${linkedProj.code} ${linkedProj.budgetCode ?? ''}` : '',
            weight: 18,
          },
        ],
        onSelect: () => onNavigate('documents', { subTab: 'archive', mode: 'drill' }),
      });
    }

    // 6a. Payments
    for (const pay of store.payments) {
      const linkedProj = projectById.get(pay.projectId);
      entries.push({
        id: `pay-${pay.id}`,
        group: 'بودجه، پرداخت و پیشنهادها',
        title: `پرداخت ${formatRial(pay.amount)}${linkedProj ? ` — ${linkedProj.title}` : ''}`,
        meta: `${pay.paymentStatus ?? 'پرداخت قطعی'}${pay.voucherNumber ? ` · سند ${pay.voucherNumber}` : ''} · ${formatJalaliDate(pay.date)}${pay.contractorName ? ` · ${pay.contractorName}` : ''}`,
        icon: Wallet,
        buckets: [
          {
            text: `پرداخت پرداختی سند مالی ${pay.voucherNumber} ${pay.statementRef} ${linkedProj?.title ?? ''} ${linkedProj?.code ?? ''}`,
            weight: 34,
          },
          {
            label: 'مبلغ پرداخت',
            text: indexableAmountText(pay.amount),
            weight: 30,
          },
          {
            label: 'جزئیات پرداخت',
            text: [
              pay.contractorName,
              pay.contractNumber,
              pay.paymentStatus,
              pay.description,
              pay.reversalReason,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 20,
          },
          { label: 'تاریخ پرداخت', text: indexableDateText(pay.date), weight: 20 },
        ],
        onSelect: () => onNavigate('budget', { subTab: 'credits', mode: 'drill' }),
      });
    }

    // 6b. Budgets
    for (const bud of store.budgets) {
      const linkedProj = projectById.get(bud.projectId);
      entries.push({
        id: `bud-${bud.id}`,
        group: 'بودجه، پرداخت و پیشنهادها',
        title: `اعتبار بودجه — ${linkedProj?.title ?? bud.projectId}`,
        meta: `مصوب: ${formatAmount(bud.approvedCredit)} · تأمین‌شده: ${formatAmount(bud.fundedCredit)} ریال${bud.budgetCode ? ` · کد ${bud.budgetCode}` : ''}`,
        icon: Wallet,
        buckets: [
          {
            text: `بودجه اعتبار مصوب ابلاغی تخصیص تامین اعتبار ${linkedProj?.title ?? ''} ${linkedProj?.code ?? ''} ${bud.budgetCode ?? ''}`,
            weight: 30,
          },
          {
            label: 'مبالغ اعتبار',
            text: [
              indexableAmountText(bud.approvedCredit),
              indexableAmountText(bud.notifiedCredit),
              indexableAmountText(bud.allocatedCredit),
              indexableAmountText(bud.fundedCredit),
              indexableAmountText(bud.committedAmount),
              indexableAmountText(bud.submittedStatementAmount),
              indexableAmountText(bud.approvedStatementAmount),
            ]
              .filter(Boolean)
              .join(' '),
            weight: 26,
          },
          {
            label: 'مشخصات بودجه',
            text: [
              bud.fiscalYear,
              bud.fundingSource,
              bud.notes,
              indexableDateText(bud.allocationDate),
              linkedProj?.contractor,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 18,
          },
        ],
        onSelect: () => onNavigate('budget', { subTab: 'credits', mode: 'drill' }),
      });
    }

    // 6c. Budget Proposals
    for (const pr of store.proposals) {
      const itemsText = (pr.estimateItems ?? [])
        .map((it) => `${it.title} ${it.unit ?? ''} ${it.note ?? ''} ${indexableAmountText(it.amount)}`)
        .join(' ');
      entries.push({
        id: `prop-${pr.id}`,
        group: 'بودجه، پرداخت و پیشنهادها',
        title: `پیشنهاد بودجه: ${pr.title}`,
        meta: `سال ${pr.fiscalYear} · برآورد ${formatRial(pr.estimatedAmount)} · ${pr.proposalStatus ?? 'پیش‌نویس'}`,
        icon: FileSpreadsheet,
        buckets: [
          { text: `پیشنهاد بودجه ${pr.title} ${pr.projectCode ?? ''} ${pr.fiscalYear}`, weight: 36 },
          { label: 'مبلغ برآورد', text: indexableAmountText(pr.estimatedAmount), weight: 28 },
          {
            label: 'جزئیات پیشنهاد',
            text: [
              pr.location,
              pr.responsiblePerson,
              pr.department,
              pr.projectType,
              pr.fundingSource,
              pr.proposalStatus,
              pr.priority,
              pr.estimateBasis,
              pr.estimateSummary,
              pr.description,
              indexableDateText(pr.startDate),
              indexableDateText(pr.endDate),
              itemsText,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 18,
          },
        ],
        onSelect: () => onNavigate('budget', { subTab: 'proposals', mode: 'drill' }),
      });
    }

    // 7. People & Signatories
    for (const person of store.people) {
      entries.push({
        id: `person-${person.id}`,
        group: 'اشخاص و امضاکنندگان',
        title: person.fullName,
        meta: `${person.roleTitle || 'سمت ثبت‌نشده'}${person.department ? ` · ${person.department}` : ''}${person.personnelCode ? ` · کد ${person.personnelCode}` : ''}`,
        icon: Users,
        buckets: [
          { text: person.fullName, weight: 42 },
          {
            label: 'سمت و واحد',
            text: [
              person.roleTitle,
              person.department,
              person.personnelCode,
              person.active ? 'فعال' : 'غیرفعال',
              'شخص اشخاص امضا پیمانکار ناظر',
            ]
              .filter(Boolean)
              .join(' '),
            weight: 22,
          },
        ],
        onSelect: () => onNavigate('support', { supportTab: 'people', mode: 'drill' }),
      });
    }

    // 8a. Form Templates
    for (const tpl of store.formTemplates) {
      const blocksText = (tpl.blocks ?? [])
        .map((b) => `${b.label} ${b.content ?? ''}`)
        .join(' ');
      entries.push({
        id: `ftpl-${tpl.id}`,
        group: 'فرم‌های سازمانی',
        title: `${tpl.title}${tpl.code ? ` (${tpl.code})` : ''}`,
        meta: `${tpl.documentKind ?? 'قالب فرم'}${tpl.workflowPurpose ? ` · ${tpl.workflowPurpose}` : ''}`,
        icon: FilePlus2,
        buckets: [
          { text: `${tpl.title} ${tpl.code} ${tpl.documentKind ?? ''}`, weight: 36 },
          {
            label: 'محتوای فرم',
            text: [
              tpl.workflowPurpose,
              tpl.description,
              tpl.destinationModule,
              tpl.usageLocation,
              tpl.workflowNotes,
              blocksText,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 16,
          },
        ],
        onSelect: () =>
          onNavigate('documents', {
            subTab: 'forms',
            formTemplateId: tpl.id,
            mode: 'drill',
          }),
      });
    }

    // 8b. Form Submissions (including 1406 Budget Proposal sheets, 1405 Tracking sheets, Delivery Minutes, custom forms!)
    for (const sub of store.formSubmissions) {
      const linkedProj = sub.projectId ? projectById.get(sub.projectId) : undefined;
      const valuesText = extractIndexableValues(sub.values, 5);
      const sigText = (sub.signatures ?? [])
        .map((s) => `${s.snapshotFullName} ${s.snapshotRoleTitle} ${s.comment}`)
        .join(' ');
      entries.push({
        id: `fsub-${sub.id}`,
        group: 'فرم‌های سازمانی',
        title: `${sub.templateTitle}${sub.submissionNumber ? ` — شماره ${sub.submissionNumber}` : ''}`,
        meta: `${sub.status}${sub.systemDocumentNumber ? ` · کد سامانه ${sub.systemDocumentNumber}` : ''} · ${formatJalaliDate(sub.submissionDate)}${linkedProj ? ` · ${linkedProj.title}` : ''}`,
        icon: FileSpreadsheet,
        buckets: [
          {
            text: `${sub.templateTitle} ${sub.templateCode ?? ''} ${sub.systemDocumentNumber ?? ''} ${sub.submissionNumber}`,
            weight: 40,
          },
          { label: 'تاریخ و وضعیت', text: `${indexableDateText(sub.submissionDate)} ${sub.status}`, weight: 20 },
          {
            label: 'پروژه مرتبط',
            text: linkedProj ? `${linkedProj.title} ${linkedProj.code}` : '',
            weight: 18,
          },
          { label: 'مقادیر ثبت‌شده فرم', text: `${valuesText} ${sigText}`, weight: 18 },
        ],
        onSelect: () => {
          if (sub.templateId === ORG_BUDGET_PROPOSAL_TEMPLATE_ID) {
            onNavigate('budget', { subTab: 'proposals', mode: 'drill' });
          } else if (sub.templateId === ORG_BUDGET_TRACKING_TEMPLATE_ID) {
            onNavigate('budget', { subTab: 'org-tracking', mode: 'drill' });
          } else {
            onNavigate('documents', {
              subTab: 'forms',
              formTemplateId: sub.templateId,
              formProjectId: sub.projectId,
              mode: 'drill',
            });
          }
        },
      });
    }

    // 9. Attachments & Files
    for (const att of store.attachments) {
      const linkedProj = att.projectId ? projectById.get(att.projectId) : undefined;
      entries.push({
        id: `att-${att.id}`,
        group: 'پیوست‌ها و فایل‌ها',
        title: att.fileName,
        meta: `${att.documentType || 'فایل پیوست'}${att.documentNumber ? ` · شماره ${att.documentNumber}` : ''}${linkedProj ? ` · ${linkedProj.title}` : ''}`,
        icon: Paperclip,
        buckets: [
          { text: `${att.fileName} ${att.documentNumber ?? ''} ${att.documentType ?? ''}`, weight: 34 },
          {
            label: 'جزئیات پیوست',
            text: [
              att.senderOrIssuer,
              att.notes,
              att.reviewStatus,
              indexableDateText(att.documentDate),
              indexableDateText(att.receivedDate),
              linkedProj?.title,
              linkedProj?.code,
            ]
              .filter(Boolean)
              .join(' '),
            weight: 18,
          },
        ],
        onSelect: () => {
          if (linkedProj) {
            onOpenProject(linkedProj, { subTab: 'attachments' });
          } else if (att.actionId) {
            onNavigate('actions', { mode: 'drill' });
          } else {
            onNavigate('documents', { subTab: 'archive', mode: 'drill' });
          }
        },
      });
    }

    // 10. Help Guide Sections (searchable when user types a keyword)
    for (const sec of HELP_SECTIONS) {
      const subText = sec.subsections.map((s) => `${s.title} ${s.detail}`).join(' ');
      entries.push({
        id: `help-${sec.id}`,
        group: 'راهنمای نرم‌افزار',
        title: `راهنمای بخش ${sec.title}`,
        meta: sec.shortSummary,
        icon: HelpCircle,
        buckets: [
          { text: `راهنما آموزش ${sec.title} ${sec.shortSummary}`, weight: 22 },
          {
            label: 'متن راهنما',
            text: `${sec.purpose} ${sec.whatItDoes} ${subText} ${sec.outputs.join(' ')}`,
            weight: 10,
          },
        ],
        onSelect: () =>
          onNavigate('support', {
            supportTab: 'guide',
            helpSection: sec.id,
            mode: 'drill',
          }),
      });
    }

    return entries;
  }, [
    store.projects,
    store.progressStatements,
    store.actions,
    store.documents,
    store.payments,
    store.budgets,
    store.proposals,
    store.people,
    store.formTemplates,
    store.formSubmissions,
    store.attachments,
    projectById,
    onNavigate,
    onOpenProject,
  ]);

  const allMatchedResults = useMemo<SearchResultItem[]>(() => {
    const prepared = prepareSearchQuery(query);

    if (prepared.tokens.length === 0) {
      return allIndexedEntries
        .filter((entry) => entry.showWhenEmpty)
        .sort((a, b) => (b.defaultPriority ?? 0) - (a.defaultPriority ?? 0))
        .slice(0, 14)
        .map((entry) => ({
          id: entry.id,
          group: entry.group,
          title: entry.title,
          meta: entry.meta,
          score: entry.defaultPriority ?? 0,
          icon: entry.icon,
          onSelect: entry.onSelect,
        }));
    }

    const matched: SearchResultItem[] = [];
    for (const entry of allIndexedEntries) {
      const result = scoreSearchBuckets(prepared, entry.buckets);
      if (!result.matched) continue;
      matched.push({
        id: entry.id,
        group: entry.group,
        title: entry.title,
        meta: entry.meta,
        matchedHint:
          result.matchedLabels.length > 0
            ? `تطابق در: ${result.matchedLabels.slice(0, 3).join('، ')}`
            : undefined,
        score: result.score,
        icon: entry.icon,
        onSelect: entry.onSelect,
      });
    }

    matched.sort((a, b) => b.score - a.score);
    return matched;
  }, [allIndexedEntries, query]);

  const groupCounts = useMemo(() => {
    const counts = new Map<SearchResultGroup, number>();
    for (const item of allMatchedResults) {
      counts.set(item.group, (counts.get(item.group) ?? 0) + 1);
    }
    return counts;
  }, [allMatchedResults]);

  const availableGroups = useMemo(() => {
    const groups = DEFAULT_GROUP_ORDER.filter((g) => (groupCounts.get(g) ?? 0) > 0);
    if (!query.trim()) return groups;
    // Order groups by highest top score so the most relevant section floats to the top
    const maxScoreByGroup = new Map<SearchResultGroup, number>();
    for (const item of allMatchedResults) {
      const prev = maxScoreByGroup.get(item.group) ?? -1;
      if (item.score > prev) maxScoreByGroup.set(item.group, item.score);
    }
    return [...groups].sort(
      (a, b) => (maxScoreByGroup.get(b) ?? 0) - (maxScoreByGroup.get(a) ?? 0)
    );
  }, [allMatchedResults, groupCounts, query]);

  const visibleResults = useMemo(() => {
    const filtered =
      selectedGroup === 'همه'
        ? allMatchedResults
        : allMatchedResults.filter((r) => r.group === selectedGroup);

    // Build flat list ordered by group order so keyboard ArrowUp/ArrowDown matches visual order
    const ordered: SearchResultItem[] = [];
    const groupsToRender =
      selectedGroup === 'همه' ? availableGroups : [selectedGroup];
    for (const g of groupsToRender) {
      const cap = selectedGroup === 'همه' && query.trim() ? 10 : 40;
      const inGroup = filtered.filter((r) => r.group === g).slice(0, cap);
      ordered.push(...inGroup);
    }
    return ordered;
  }, [allMatchedResults, availableGroups, selectedGroup, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, selectedGroup]);

  useEffect(() => {
    if (selectedGroup !== 'همه' && (groupCounts.get(selectedGroup) ?? 0) === 0) {
      setSelectedGroup('همه');
    }
  }, [groupCounts, selectedGroup]);

  useEffect(() => {
    const currentItem = visibleResults[activeIndex];
    if (!currentItem) return;
    const el = itemRefs.current[currentItem.id];
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, visibleResults]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) =>
          visibleResults.length > 0 ? (prev + 1) % visibleResults.length : 0
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          visibleResults.length > 0
            ? (prev - 1 + visibleResults.length) % visibleResults.length
            : 0
        );
      } else if (e.key === 'Enter' && visibleResults[activeIndex]) {
        e.preventDefault();
        const chosen = visibleResults[activeIndex];
        onClose();
        chosen.onSelect();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, visibleResults, activeIndex, onClose]);

  if (!open) return null;

  const groupsToRender =
    selectedGroup === 'همه' ? availableGroups : [selectedGroup];

  const modalContent = (
    <div
      className="fixed inset-0 flex items-end justify-center bg-[#1D3250]/35 backdrop-blur-[2px] p-0 sm:items-start sm:p-4 sm:pt-[8vh]"
      style={{ zIndex: 55 + modalRank * 10 }}
      role="dialog"
      aria-modal="true"
      aria-label="جست‌وجوی جامع در کل سامانه"
      onClick={onClose}
    >
      <div
        className="app-overlay-elevation animate-sheet-up sm:animate-modal-in flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#D7D2C6] bg-[#FFFFFF] sm:rounded-[var(--app-radius)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[#D7D2C6]" />
        </div>

        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 border-b border-[#E8E5DE] px-4 py-3">
          <Search className="h-4.5 w-4.5 shrink-0 text-[#243B5A]" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جست‌وجوی همه‌چیز: صورت‌وضعیت، پروژه، شخص، پیمانکار، مبلغ، تاریخ، شماره نامه، فرم..."
            className="min-h-[36px] flex-1 bg-transparent text-sm text-[#263448] placeholder:text-[#788290] focus:outline-none"
            aria-label="عبارت جست‌وجوی جامع"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5B6573] hover:bg-[#F2EEE6] hover:text-[#243B5A] cursor-pointer"
              aria-label="پاک کردن متن جست‌وجو"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[36px] shrink-0 items-center justify-center rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] px-2.5 text-xs font-medium text-[#5B6573] hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer"
          >
            بستن
          </button>
        </div>

        {/* Category Filter Bar when searching across multiple groups */}
        {query.trim() && availableGroups.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#EFECE4] bg-[#FAF8F3] px-3 py-2">
            <button
              type="button"
              onClick={() => setSelectedGroup('همه')}
              className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                selectedGroup === 'همه'
                  ? 'border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                  : 'border-[#E2DDD2] bg-[#FFFFFF] text-[#5B6573] hover:border-[#243B5A]/40'
              }`}
            >
              همه ({toPersianDigits(allMatchedResults.length)})
            </button>
            {availableGroups.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGroup(g)}
                className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  selectedGroup === g
                    ? 'border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                    : 'border-[#E2DDD2] bg-[#FFFFFF] text-[#5B6573] hover:border-[#243B5A]/40'
                }`}
              >
                {g} ({toPersianDigits(groupCounts.get(g) ?? 0)})
              </button>
            ))}
          </div>
        )}

        {/* Results Body */}
        <div className="flex-1 overflow-y-auto p-2.5 pb-safe space-y-3">
          {visibleResults.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#243B5A]">موردی یافت نشد</p>
              <p className="text-xs text-[#788290]">
                می‌توانید هر کلیدواژه‌ای مانند «تهیه صورت وضعیت»، نام پروژه، نام شخص، مبلغ، تاریخ شمسی یا شماره نامه را جست‌وجو کنید.
              </p>
            </div>
          ) : (
            groupsToRender.map((groupName) => {
              const itemsInGroup = visibleResults.filter((r) => r.group === groupName);
              if (itemsInGroup.length === 0) return null;
              const totalInGroup = groupCounts.get(groupName) ?? itemsInGroup.length;
              return (
                <div key={groupName} className="space-y-1">
                  <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-semibold text-[#788290]">
                    <span>{groupName}</span>
                    {query.trim() && totalInGroup > itemsInGroup.length && (
                      <button
                        type="button"
                        onClick={() => setSelectedGroup(groupName)}
                        className="text-[10.5px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                      >
                        مشاهده همه ({toPersianDigits(totalInGroup)})
                      </button>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {itemsInGroup.map((item) => {
                      const flatIndex = visibleResults.findIndex((r) => r.id === item.id);
                      const isActive = flatIndex === activeIndex;
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            itemRefs.current[item.id] = el;
                          }}
                          type="button"
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={() => {
                            onClose();
                            item.onSelect();
                          }}
                          className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[var(--app-radius-inner)] px-3 py-2 text-right transition-colors duration-100 cursor-pointer ${
                            isActive
                              ? 'bg-[#E5EBF2] text-[#1D3250]'
                              : 'text-[#263448] hover:bg-[#FAF8F3]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                                isActive
                                  ? 'border-[#243B5A]/25 bg-[#FFFFFF] text-[#243B5A]'
                                  : 'border-[#EAE5DC] bg-[#FAF8F3] text-[#5B6573]'
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold sm:text-sm">
                                {item.title}
                              </div>
                              <div className="truncate text-[11px] text-[#5B6573] tabular-nums">
                                {item.meta}
                              </div>
                              {item.matchedHint && (
                                <div className="truncate text-[10px] text-[#2D6A4F]">
                                  {item.matchedHint}
                                </div>
                              )}
                            </div>
                          </div>
                          <ArrowUpLeft
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? 'text-[#243B5A]' : 'text-[#A0A8B3]'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Quiet Desktop Keyboard Hint Footer */}
        <div className="hidden items-center justify-between border-t border-[#ECE8DF] bg-[#FAF8F3] px-4 py-2 text-[11px] text-[#788290] sm:flex">
          <span>جست‌وجوی کلمه‌به‌کلمه در کل نرم‌افزار · Enter برای ورود · Esc برای بستن</span>
          <span className="tabular-nums">
            {toPersianDigits(allMatchedResults.length)} نتیجه
          </span>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
