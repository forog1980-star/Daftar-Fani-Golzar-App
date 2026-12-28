import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Printer,
  Send,
  Square,
  X,
} from 'lucide-react';
import { AppStore } from '../../hooks/useAppStore';
import { LetterheadConfig } from '../../types';
import {
  formatJalaliDate,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from '../../utils/format';
import { exportToExcelXlsx, exportToWordDocx } from '../../utils/exportEngine';
import { buildOfficeActivityExportPayload } from '../../utils/unifiedExportPayloads';
import {
  buildOfficeActivityPrintHtml,
  buildOfficeActivityReport,
  DEFAULT_OFFICE_ACTIVITY_EXPORT_SELECTION,
  exportOfficeActivityPdf,
  hasAnyOfficeActivitySection,
  OfficeActivityExportSelection,
  OfficeActivityPeriod,
  printOfficeActivityReport,
} from '../../utils/officeActivityReport';
import { FloatingWindow } from '../layout/FloatingWindow';
import {
  UnifiedExportMenuItem,
  UnifiedReportExportMenu,
} from '../common/UnifiedReportExportMenu';
import { CollapsibleSection } from '../common/CollapsibleSection';
import {
  COST_CONTROL_UPDATED_EVENT,
  loadAllProjectCostControlLedgers,
  ProjectCostControlLedger,
} from '../../modules/project-cost-control';

interface OfficeActivityReportPanelProps {
  store: AppStore;
  letterhead: LetterheadConfig;
  reportNumber: string;
}

const PERIOD_TABS: Array<{ key: OfficeActivityPeriod; label: string }> = [
  { key: 'daily', label: 'روزانه' },
  { key: 'weekly', label: 'هفتگی' },
  { key: 'monthly', label: 'ماهانه' },
  { key: 'yearly', label: 'سالانه' },
];

export const OfficeActivityReportPanel: React.FC<OfficeActivityReportPanelProps> = ({
  store,
  letterhead,
  reportNumber,
}) => {
  const [period, setPeriod] = useState<OfficeActivityPeriod>('monthly');
  const [offset, setOffset] = useState(0);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [selection, setSelection] = useState<OfficeActivityExportSelection>(
    DEFAULT_OFFICE_ACTIVITY_EXPORT_SELECTION
  );
  const [showPreview, setShowPreview] = useState(false);
  const [busy, setBusy] = useState<'print' | 'pdf' | 'word' | 'excel' | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [ledgersByProject, setLedgersByProject] = useState<
    Record<string, ProjectCostControlLedger>
  >({});

  useEffect(() => {
    let active = true;
    const loadLedgers = () => {
      void loadAllProjectCostControlLedgers().then((map) => {
        if (!active) return;
        setLedgersByProject(map);
      });
    };
    loadLedgers();
    const handler = () => loadLedgers();
    window.addEventListener(COST_CONTROL_UPDATED_EVENT, handler);
    return () => {
      active = false;
      window.removeEventListener(COST_CONTROL_UPDATED_EVENT, handler);
    };
  }, []);

  const allGeneratedStatements = useMemo(
    () =>
      Object.values(ledgersByProject).flatMap((l) => l.projectStatements ?? []),
    [ledgersByProject]
  );

  const allExecutionReports = useMemo(
    () =>
      Object.values(ledgersByProject).flatMap((l) => l.executionReports ?? []),
    [ledgersByProject]
  );

  const reportData = useMemo(
    () =>
      buildOfficeActivityReport({
        period,
        offset,
        projects: store.projects,
        documents: store.documents,
        actions: store.actions,
        statements: store.progressStatements,
        projectStatements: allGeneratedStatements,
        executionReports: allExecutionReports,
        activities: store.activities,
      }),
    [
      period,
      offset,
      store.projects,
      store.documents,
      store.actions,
      store.progressStatements,
      allGeneratedStatements,
      allExecutionReports,
      store.activities,
    ]
  );

  const maxBucketTotal = useMemo(
    () => Math.max(1, ...reportData.buckets.map((b) => b.total)),
    [reportData.buckets]
  );

  const maxCategoryCount = useMemo(
    () => Math.max(1, ...reportData.categoryBars.map((c) => c.count)),
    [reportData.categoryBars]
  );

  const anySelected = hasAnyOfficeActivitySection(selection);
  const previewHtml = useMemo(() => {
    if (!showPreview || !anySelected) return '';
    return buildOfficeActivityPrintHtml(reportData, selection, letterhead, reportNumber);
  }, [showPreview, anySelected, reportData, selection, letterhead, reportNumber]);

  const handleChangePeriod = (next: OfficeActivityPeriod) => {
    setPeriod(next);
    setOffset(0);
  };

  const handlePrint = async () => {
    if (!anySelected) return;
    setBusy('print');
    setNotice(null);
    try {
      const outcome = await printOfficeActivityReport(reportData, selection, letterhead, reportNumber);
      if (outcome && !outcome.ok && !outcome.cancelled) {
        setNotice({ type: 'err', text: outcome.error || 'چاپ مستقیم ناموفق بود.' });
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در چاپ گزارش عملکرد دفتر فنی.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (!anySelected) return;
    setBusy('pdf');
    setNotice(null);
    try {
      const outcome = await exportOfficeActivityPdf(reportData, selection, letterhead, reportNumber);
      if (outcome.ok) {
        setNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل PDF گزارش عملکرد دفتر فنی ذخیره شد: ${outcome.savedPath}`
              : `فایل PDF گزارش عملکرد دفتر فنی (${outcome.filename}) با موفقیت بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        setNotice({ type: 'err', text: outcome.error || 'تولید PDF ناموفق بود.' });
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ساخت فایل PDF.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleExportWord = async () => {
    setBusy('word');
    setNotice(null);
    try {
      const payload = buildOfficeActivityExportPayload({
        reportData,
        letterhead,
        reportNumber,
      });
      const outcome = await exportToWordDocx(
        payload,
        `office-activity-${period}-${todayJalaliFileStamp()}`
      );
      if (outcome.ok) {
        setNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل Word گزارش عملکرد دفتر فنی ذخیره شد: ${outcome.savedPath}`
              : `فایل Word (${outcome.filename}) با موفقیت بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        setNotice({ type: 'err', text: outcome.error || 'خروجی Word ناموفق بود.' });
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ساخت فایل Word.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleExportExcel = async () => {
    setBusy('excel');
    setNotice(null);
    try {
      const payload = buildOfficeActivityExportPayload({
        reportData,
        letterhead,
        reportNumber,
      });
      const outcome = await exportToExcelXlsx(
        payload,
        `office-activity-${period}-${todayJalaliFileStamp()}`
      );
      if (outcome.ok) {
        setNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل اکسل گزارش عملکرد دفتر فنی ذخیره شد: ${outcome.savedPath}`
              : `فایل اکسل (${outcome.filename}) با موفقیت بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        setNotice({ type: 'err', text: outcome.error || 'خروجی اکسل ناموفق بود.' });
      }
    } finally {
      setBusy(null);
    }
  };

  const toggleExportSection = (key: keyof OfficeActivityExportSelection) => {
    setSelection((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const exportSectionsList: Array<{
    key: keyof OfficeActivityExportSelection;
    title: string;
    desc: string;
  }> = [
    {
      key: 'includeSummaryKpis',
      title: 'خلاصه آماری عملکرد دفتر فنی',
      desc: 'تعداد نامه‌های ثبت‌شده و ارسال‌شده، اقدامات تکمیل‌شده و پروژه‌های در دست اقدام',
    },
    {
      key: 'includeTimelineBarChart',
      title: 'نمودار میله‌ای کامل روند کارها در بازه انتخابی',
      desc: 'مقایسه روزانه، هفتگی، ماهانه یا ۱۲ ماه سال به تفکیک نامه‌ها و اقدامات',
    },
    {
      key: 'includeCategoryBreakdown',
      title: 'نمودار تفکیک حجم کار به تفکیک موضوع',
      desc: 'مقایسه نامه‌های صادره، وارده، اقدامات تکمیل‌شده و پروژه‌های در دست اقدام',
    },
    {
      key: 'includeDocumentsTable',
      title: 'فهرست نامه‌های ثبت‌شده و ارسال‌شده',
      desc: 'جدول مکاتبات و اسناد ثبت‌شده در بازه زمانی انتخابی',
    },
    {
      key: 'includeImportantActions',
      title: 'اقدامات مهم و پیگیری‌های انجام‌شده',
      desc: 'فهرست اقدامات ثبت‌شده، فوری و تکمیل‌شده دفتر فنی',
    },
    {
      key: 'includeActiveProjects',
      title: 'فهرست پروژه‌های در دست اقدام',
      desc: 'پروژه‌های فعال دفتر فنی همراه با کد، وضعیت و درصد پیشرفت',
    },
    {
      key: 'includeChronologicalLog',
      title: 'ریز تاریخچه زمانی کارها (کی چه کاری انجام شد)',
      desc: 'گزارش خط‌به‌خط همه فعالیت‌ها به ترتیب تاریخ و ساعت',
    },
  ];

  const openPreviewModal = () => {
    setShowPreview(true);
    setExportModalOpen(true);
  };

  const officeExportMenuItems: UnifiedExportMenuItem[] = [
    {
      id: 'word-export',
      label: 'خروجی Word (.docx)',
      description: 'گزارش رسمی قابل ویرایش با سربرگ و جدول فعالیت‌ها',
      icon: <FileText className="h-3.5 w-3.5" />,
      tone: 'primary',
      onClick: () => void handleExportWord(),
    },
    {
      id: 'excel-export',
      label: 'خروجی Excel (.xlsx)',
      description: 'خلاصه آماری و ریز تاریخچه زمانی فعالیت‌ها',
      icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
      tone: 'success',
      onClick: () => void handleExportExcel(),
    },
    {
      id: 'pdf-export',
      label: 'خروجی PDF (.pdf)',
      description: 'مشاهده پیش‌نمایش و سپس ذخیره فایل PDF رسمی گزارش عملکرد',
      icon: <FileDown className="h-3.5 w-3.5" />,
      tone: 'primary',
      disabled: !anySelected,
      onClick: openPreviewModal,
    },
    {
      id: 'direct-print',
      label: 'چاپ مستقیم گزارش',
      description: 'چاپ فوری با بخش‌های انتخاب‌شده فعلی',
      icon: <Printer className="h-3.5 w-3.5" />,
      disabled: !anySelected,
      onClick: () => void handlePrint(),
    },
  ];

  const busyLabel =
    busy === 'print'
      ? 'در حال چاپ...'
      : busy === 'pdf'
        ? 'در حال ساخت PDF...'
        : busy === 'word'
          ? 'در حال ساخت Word...'
          : 'در حال ساخت Excel...';

  return (
    <div className="space-y-4">
      {/* Period Selector & Unified Export Bar */}
      <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#243B5A]" />
              <h2 className="text-sm font-bold text-[#1D3250]">
                گزارش عملکرد و اقدامات دفتر فنی
              </h2>
            </div>
            <p className="text-xs text-[#5B6573]">
              خلاصه آماری مکاتبات، اقدامات مهم و پروژه‌های فعال؛ جزئیات نمودارها، جداول و تاریخچه در بخش‌های قابل باز شدن زیر در دسترس است.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openPreviewModal}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5 shrink-0" />
              <span>پیش‌نمایش</span>
            </button>

            <UnifiedReportExportMenu
              label="خروجی گزارش"
              items={officeExportMenuItems}
              busy={busy !== null}
              busyLabel={busyLabel}
              size="sm"
              variant="secondary"
              align="left"
              menuTitle={`خروجی عملکرد دفتر (${reportData.rangeLabel})`}
              className="shrink-0"
            />
          </div>
        </div>

        {/* Daily / Weekly / Monthly / Yearly Period Controls */}
        <div className="flex flex-col gap-3 border-t border-[#EFECE4] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid grid-cols-4 gap-1.5 sm:inline-flex">
            {PERIOD_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleChangePeriod(tab.key)}
                className={`inline-flex h-9 items-center justify-center rounded-xl px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  period === tab.key
                    ? 'border border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                    : 'border border-[#E2DDD2] bg-[#FAF8F3] text-[#263448] hover:bg-[#E5EBF2]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOffset((o) => o - 1)}
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
              title="دوره قبلی"
            >
              <ChevronRight className="h-3.5 w-3.5" />
              <span>دوره قبل</span>
            </button>

            <div className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D4CEBF] bg-[#FFFFFF] px-3.5 text-xs font-bold tabular-nums text-[#1D3250]">
              <Calendar className="h-3.5 w-3.5 text-[#354F73]" />
              <span>{reportData.rangeLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => setOffset((o) => o + 1)}
              disabled={offset >= 0}
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-45 cursor-pointer"
              title="دوره بعدی"
            >
              <span>دوره بعد</span>
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>

            {offset !== 0 && (
              <button
                type="button"
                onClick={() => setOffset(0)}
                className="inline-flex h-9 items-center rounded-xl border border-[#243B5A]/40 bg-[#E5EBF2] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#D5E0EE] cursor-pointer"
              >
                بازه جاری
              </button>
            )}
          </div>
        </div>

        {notice && !exportModalOpen && (
          <div
            role={notice.type === 'err' ? 'alert' : 'status'}
            className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              notice.type === 'err'
                ? 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
                : 'border-[#C6D5C4] bg-[#E7ECE6] text-[#1E4D38]'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="بستن پیام"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[#5B6573]">
            <span>کل نامه‌ها و اسناد ثبت‌شده</span>
            <FileText className="h-4 w-4 text-[#243B5A]" />
          </div>
          <div className="mt-2 text-xl font-bold tabular-nums text-[#1D3250]">
            {toPersianDigits(reportData.totalDocuments)}{' '}
            <span className="text-xs font-medium text-[#5B6573]">فقره</span>
          </div>
          <div className="mt-1 text-[11px] text-[#354F73] tabular-nums">
            صادره: {toPersianDigits(reportData.sentDocuments.length)} · وارده:{' '}
            {toPersianDigits(reportData.incomingDocuments.length)} · سایر:{' '}
            {toPersianDigits(reportData.otherDocuments.length)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[#5B6573]">
            <span>نامه‌های ارسال‌شده (صادره)</span>
            <Send className="h-4 w-4 text-[#2D6A4F]" />
          </div>
          <div className="mt-2 text-xl font-bold tabular-nums text-[#2D6A4F]">
            {toPersianDigits(reportData.sentDocuments.length)}{' '}
            <span className="text-xs font-medium text-[#5B6573]">نامه</span>
          </div>
          <div className="mt-1 text-[11px] text-[#5B6573]">
            ثبت‌شده در بازه {reportData.rangeLabel}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[#5B6573]">
            <span>اقدامات و پیگیری‌های دفتر</span>
            <CheckCircle2 className="h-4 w-4 text-[#B38834]" />
          </div>
          <div className="mt-2 text-xl font-bold tabular-nums text-[#1D3250]">
            {toPersianDigits(reportData.actionsInPeriod.length)}{' '}
            <span className="text-xs font-medium text-[#5B6573]">مورد</span>
          </div>
          <div className="mt-1 text-[11px] text-[#2D6A4F] tabular-nums">
            تکمیل‌شده: {toPersianDigits(reportData.completedActionsInPeriod.length)} · مهم و فوری:{' '}
            {toPersianDigits(reportData.importantActionsInPeriod.length)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[#5B6573]">
            <span>پروژه‌های در دست اقدام</span>
            <FolderKanban className="h-4 w-4 text-[#2E524E]" />
          </div>
          <div className="mt-2 text-xl font-bold tabular-nums text-[#2E524E]">
            {toPersianDigits(reportData.activeProjects.length)}{' '}
            <span className="text-xs font-medium text-[#5B6573]">پروژه</span>
          </div>
          <div className="mt-1 text-[11px] text-[#5B6573] tabular-nums">
            صورت‌وضعیت/کارکرد بازه:{' '}
            {toPersianDigits(
              reportData.generatedStatementsInPeriod.length +
                reportData.approvedExecutionReportsInPeriod.length +
                reportData.statementsInPeriod.length
            )}{' '}
            مورد
          </div>
        </div>
      </section>

      {/* Collapsible Detail 1: Time Series + Category Breakdown Charts */}
      <CollapsibleSection
        title="نمودارهای روند کارها و تفکیک حجم کار"
        subtitle={`نمودار میله‌ای اقدامات و مکاتبات به همراه توزیع موضوعی در بازه ${reportData.rangeLabel}`}
        summary={`${toPersianDigits(reportData.buckets.length)} بازه`}
        icon={<BarChart3 className="h-4 w-4" />}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="rounded-xl border border-[#E8E5DE] bg-[#FAF8F3]/60 p-4 space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#243B5A]" />
              <h3 className="text-xs font-bold text-[#1D3250]">
                نمودار میله‌ای کامل اقدامات و مکاتبات ({reportData.rangeLabel})
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[#5B6573]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#243B5A]" /> نامه‌های صادره
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#5B7A9E]" /> سایر اسناد
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#2D6A4F]" /> اقدامات و پیگیری‌ها
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#B38834]" /> فنی / سایر
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {reportData.buckets.map((bucket) => {
              const totalPct =
                bucket.total > 0 ? Math.max(4, Math.round((bucket.total / maxBucketTotal) * 100)) : 0;
              const sentW = bucket.total > 0 ? (bucket.sentDocs / bucket.total) * 100 : 0;
              const otherDocW = bucket.total > 0 ? (bucket.otherDocs / bucket.total) * 100 : 0;
              const actW = bucket.total > 0 ? (bucket.actions / bucket.total) * 100 : 0;
              const otherEvW = Math.max(0, 100 - sentW - otherDocW - actW);

              return (
                <div key={bucket.key} className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#263448]">{bucket.label}</span>
                    <span className="tabular-nums text-[11px] text-[#5B6573]">
                      <strong className="text-[#1D3250]">{toPersianDigits(bucket.total)}</strong> مورد
                      {bucket.total > 0 && (
                        <>
                          {' '}
                          (صادره {toPersianDigits(bucket.sentDocs)} · اسناد{' '}
                          {toPersianDigits(bucket.otherDocs)} · اقدام {toPersianDigits(bucket.actions)})
                        </>
                      )}
                    </span>
                  </div>
                  <div className="h-3.5 w-full overflow-hidden rounded-md bg-[#EFECE4]">
                    {bucket.total > 0 && (
                      <div
                        className="flex h-full overflow-hidden rounded-md transition-all duration-300"
                        style={{ width: `${totalPct}%` }}
                      >
                        {sentW > 0 && <div style={{ width: `${sentW}%` }} className="bg-[#243B5A]" />}
                        {otherDocW > 0 && <div style={{ width: `${otherDocW}%` }} className="bg-[#5B7A9E]" />}
                        {actW > 0 && <div style={{ width: `${actW}%` }} className="bg-[#2D6A4F]" />}
                        {otherEvW > 0 && <div style={{ width: `${otherEvW}%` }} className="bg-[#B38834]" />}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Category Totals Bar Chart */}
        <div className="rounded-xl border border-[#E8E5DE] bg-[#FAF8F3]/60 p-4 space-y-4 lg:col-span-5">
          <div className="border-b border-[#EFECE4] pb-3">
            <h3 className="text-xs font-bold text-[#1D3250]">
              توزیع کارهای دفتر فنی به تفکیک بخش
            </h3>
          </div>
          <div className="space-y-3">
            {reportData.categoryBars.map((cat) => {
              const pct =
                cat.count > 0 ? Math.max(5, Math.round((cat.count / maxCategoryCount) * 100)) : 0;
              return (
                <div key={cat.label} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#263448]">{cat.label}</span>
                    <span className="font-bold tabular-nums text-[#1D3250]">
                      {toPersianDigits(cat.count)} مورد
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-md bg-[#EFECE4]">
                    <div
                      className="h-full rounded-md transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: cat.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        </div>
      </CollapsibleSection>

      {/* Collapsible Detail 2: Registered/Sent Letters & Important Actions */}
      <CollapsibleSection
        title="فهرست نامه‌ها و اقدامات مهم"
        subtitle="جدول مکاتبات ثبت‌شده و ارسال‌شده به همراه پیگیری‌ها و اقدامات بازه"
        summary={`${toPersianDigits(reportData.documentsInPeriod.length)} نامه · ${toPersianDigits(reportData.actionsInPeriod.length)} اقدام`}
        icon={<FileText className="h-4 w-4" />}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Documents / Letters Registered & Sent */}
          <div className="overflow-hidden rounded-xl border border-[#E2DDD2] bg-[#FFFFFF]">
          <div className="flex items-center justify-between border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-3">
            <h3 className="text-xs font-bold text-[#1D3250]">
              نامه‌های ثبت‌شده و ارسال‌شده ({toPersianDigits(reportData.documentsInPeriod.length)} فقره)
            </h3>
            <span className="text-[11px] tabular-nums text-[#2D6A4F] font-medium">
              {toPersianDigits(reportData.sentDocuments.length)} نامه صادره
            </span>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {reportData.documentsInPeriod.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#788290]">
                در بازه «{reportData.rangeLabel}» نامه‌ای ثبت نشده است.
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#ECE7DA] bg-[#F7F5EF] text-[11px] text-[#5B6573]">
                    <th className="px-3 py-2 font-medium">تاریخ</th>
                    <th className="px-3 py-2 font-medium">نوع و موضوع</th>
                    <th className="px-3 py-2 font-medium">فرستنده / گیرنده</th>
                    <th className="px-3 py-2 font-medium">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {reportData.documentsInPeriod.map((doc) => (
                    <tr key={doc.id} className="hover:bg-[#FAF8F3]">
                      <td className="px-3 py-2 tabular-nums whitespace-nowrap text-[#5B6573]">
                        {formatJalaliDate(doc.date)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#1D3250]">{doc.subject}</div>
                        <div className="text-[10.5px] text-[#66717E]">
                          {doc.category}
                          {doc.documentNumber ? ` · شماره ${doc.documentNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-[#5B6573]">{doc.senderOrReceiver || '—'}</td>
                      <td className="px-3 py-2 whitespace-nowrap font-medium text-[#243B5A]">
                        {doc.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Important Actions & Follow-ups */}
        <div className="overflow-hidden rounded-2xl border border-[#E2DDD2] bg-[#FFFFFF]">
          <div className="flex items-center justify-between border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-3">
            <h3 className="text-xs font-bold text-[#1D3250]">
              اقدامات مهم و پیگیری‌ها ({toPersianDigits(reportData.actionsInPeriod.length)} مورد)
            </h3>
            <span className="text-[11px] tabular-nums text-[#2D6A4F] font-medium">
              {toPersianDigits(reportData.completedActionsInPeriod.length)} تکمیل‌شده
            </span>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {reportData.actionsInPeriod.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#788290]">
                در بازه «{reportData.rangeLabel}» اقدامی ثبت یا تکمیل نشده است.
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#ECE7DA] bg-[#F7F5EF] text-[11px] text-[#5B6573]">
                    <th className="px-3 py-2 font-medium">تاریخ</th>
                    <th className="px-3 py-2 font-medium">شرح اقدام و نتیجه</th>
                    <th className="px-3 py-2 font-medium">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {reportData.actionsInPeriod.map((act) => (
                    <tr key={act.id} className="hover:bg-[#FAF8F3]">
                      <td className="px-3 py-2 tabular-nums whitespace-nowrap text-[#5B6573]">
                        {formatJalaliDate(act.completedDate || act.registeredDate)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#1D3250]">{act.title}</div>
                        {(act.followUpResult || act.description) && (
                          <div className="mt-0.5 text-[10.5px] text-[#5B6573]">
                            {act.followUpResult || act.description}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="font-medium text-[#243B5A]">{act.status}</div>
                        <div className="text-[10.5px] text-[#788290]">{act.priority}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
        </div>
      </CollapsibleSection>

      {/* Collapsible Detail 3: Active Projects + Chronological Timeline */}
      <CollapsibleSection
        title="پروژه‌های در دست اقدام و تاریخچه زمانی کارها"
        subtitle="پروژه‌های فعال دفتر فنی به همراه ریز تاریخچه خط‌به‌خط فعالیت‌ها"
        summary={`${toPersianDigits(reportData.activeProjects.length)} پروژه · ${toPersianDigits(reportData.timelineRows.length)} رخداد`}
        icon={<Clock className="h-4 w-4" />}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="overflow-hidden rounded-xl border border-[#E2DDD2] bg-[#FFFFFF] lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-3">
            <h3 className="text-xs font-bold text-[#1D3250]">
              پروژه‌های در دست اقدام ({toPersianDigits(reportData.activeProjects.length)} پروژه)
            </h3>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#EFECE4]">
            {reportData.activeProjects.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#788290]">
                پروژه فعالی در دست اقدام ثبت نشده است.
              </div>
            ) : (
              reportData.activeProjects.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#1D3250]">{p.title}</div>
                    <div className="text-[10.5px] text-[#66717E] tabular-nums">
                      {p.code} · {p.status}
                    </div>
                  </div>
                  <div className="shrink-0 font-bold tabular-nums text-[#2E524E]">
                    {toPersianDigits(p.physicalProgress)}٪
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#E2DDD2] bg-[#FFFFFF] lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-3">
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#243B5A]" />
              <h3 className="text-xs font-bold text-[#1D3250]">
                تاریخچه زمانی کارهای انجام‌شده در این بازه ({toPersianDigits(reportData.timelineRows.length)} رخداد)
              </h3>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#EFECE4]">
            {reportData.timelineRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#788290]">
                رخدادی برای نمایش در این بازه زمانی یافت نشد.
              </div>
            ) : (
              reportData.timelineRows.slice(0, 40).map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[#1D3250]">
                      <span className="text-[#354F73]">{item.category}</span> · {item.title}
                    </div>
                    {item.detail && (
                      <div className="mt-0.5 text-[10.5px] text-[#66717E]">{item.detail}</div>
                    )}
                  </div>
                  <div className="shrink-0 text-left text-[10.5px] tabular-nums text-[#5B6573]">
                    <div>{item.displayDate}</div>
                    <div className="text-[#2D6A4F]">{item.status}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        </div>
      </CollapsibleSection>

      {/* Selective Print & Export Modal */}
      {exportModalOpen && (
        <FloatingWindow
          title={`انتخاب بخش‌های چاپ و خروجی — گزارش عملکرد دفتر فنی (${reportData.rangeLabel})`}
          onClose={() => setExportModalOpen(false)}
          width={showPreview ? 1020 : 720}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] px-3.5 py-2.5 text-xs">
              <span className="font-medium text-[#243B5A]">
                بخش‌های دلخواه گزارش عملکرد دفتر فنی را انتخاب کنید:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setSelection({
                      includeSummaryKpis: true,
                      includeTimelineBarChart: true,
                      includeCategoryBreakdown: true,
                      includeDocumentsTable: false,
                      includeImportantActions: false,
                      includeActiveProjects: false,
                      includeChronologicalLog: false,
                    })
                  }
                  className="rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                >
                  فقط خلاصه و نمودارها
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelection({
                      includeSummaryKpis: true,
                      includeTimelineBarChart: true,
                      includeCategoryBreakdown: true,
                      includeDocumentsTable: true,
                      includeImportantActions: true,
                      includeActiveProjects: true,
                      includeChronologicalLog: true,
                    })
                  }
                  className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-2.5 py-1 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#354F73] cursor-pointer"
                >
                  انتخاب همه بخش‌ها
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {exportSectionsList.map((sec) => {
                const checked = selection[sec.key];
                return (
                  <button
                    key={sec.key}
                    type="button"
                    onClick={() => toggleExportSection(sec.key)}
                    className={`flex w-full items-start gap-2.5 rounded-xl border p-3 text-right transition-colors cursor-pointer ${
                      checked
                        ? 'border-[#243B5A] bg-[#EEF3F9]/70'
                        : 'border-[#E2DDD0] bg-[#FFFFFF] hover:bg-[#FAF8F3]'
                    }`}
                  >
                    <span className="mt-0.5 shrink-0 text-[#243B5A]">
                      {checked ? (
                        <CheckSquare className="h-4 w-4" />
                      ) : (
                        <Square className="h-4 w-4 text-[#9AA3AE]" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#1D3250]">{sec.title}</div>
                      <div className="mt-0.5 text-[11px] text-[#5B6573]">{sec.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {notice && (
              <div
                role={notice.type === 'err' ? 'alert' : 'status'}
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  notice.type === 'err'
                    ? 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
                    : 'border-[#C6D5C4] bg-[#E7ECE6] text-[#1E4D38]'
                }`}
              >
                {notice.text}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DDD0] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!anySelected}
                  onClick={() => setShowPreview((v) => !v)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>{showPreview ? 'بستن پیش‌نمایش' : 'پیش‌نمایش چاپ'}</span>
                </button>
                <button
                  type="button"
                  disabled={!anySelected || busy !== null}
                  onClick={() => void handlePrint()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{busy === 'print' ? 'در حال چاپ...' : 'چاپ مستقیم'}</span>
                </button>
                <button
                  type="button"
                  disabled={!anySelected || busy !== null}
                  onClick={() => void handleDownloadPdf()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#354F73] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>{busy === 'pdf' ? 'در حال ساخت PDF...' : 'دانلود PDF تفکیکی'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleExportWord()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>{busy === 'word' ? 'در حال ساخت Word...' : 'خروجی Word'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleExportExcel()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#3D6B59] bg-[#FFFFFF] px-3 text-xs font-medium text-[#2D6A4F] hover:bg-[#E7ECE6] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>{busy === 'excel' ? 'در حال ساخت Excel...' : 'خروجی Excel'}</span>
                </button>
              </div>
            </div>

            {showPreview && anySelected && (
              <div className="overflow-hidden rounded-xl border border-[#D4CEBF] bg-[#FFFFFF]">
                <iframe
                  title="پیش‌نمایش چاپ گزارش عملکرد دفتر فنی"
                  srcDoc={previewHtml}
                  className="h-[58vh] w-full bg-[#FFFFFF]"
                />
              </div>
            )}
          </div>
        </FloatingWindow>
      )}
    </div>
  );
};
