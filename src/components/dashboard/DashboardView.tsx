import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Folder,
  Play,
  Plus,
  Star,
} from 'lucide-react';
import { ActionItem, AppRoute, DocumentItem, Project, ProjectStatus } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import { useOnlineStatus } from '../../hooks/usePWAInstall';
import {
  daysUntil,
  formatJalaliDate,
  formatJalaliDateTime,
  isOverdue,
  isUpcomingDeadline,
  todayJalaliFileStamp,
  toPersianDigits,
} from '../../utils/format';
import { ReportType } from '../reports/ReportsView';
import { STATUS_COLORS } from './StatusDonutChart';
import { StatusChartPanel } from './StatusChartPanel';
import { D3AnalyticsOverview, ProjectStatusBucketKey } from './D3AnalyticsOverview';
import { HelpSectionId } from '../help/helpContent';
import { SectionHelpLink } from '../help/SectionHelpLink';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { SectionReportExportBar } from '../layout/SectionReportExportBar';
import { buildDashboardExportPayload } from '../../utils/unifiedExportPayloads';
import { resolveSmartDashboardActionTarget } from '../../utils/smartNavigationMemory';
import {
  COST_CONTROL_UPDATED_EVENT,
  loadAllProjectCostControlLedgers,
  ProjectCostControlLedger,
} from '../../modules/project-cost-control';

interface DashboardViewProps {
  store: AppStore;
  onNavigate: (route: AppRoute) => void;
  onOpenProject: (project: Project) => void;
  onOpenGolzarManager: () => void;
  onOpenReport: (reportType: ReportType) => void;
  onOpenHelp?: (sectionId: HelpSectionId) => void;
  onSmartOpenAction?: (action: ActionItem) => void;
  onOpenDocument?: (doc: DocumentItem) => void;
}

const ORDERED_STATUSES: ProjectStatus[] = [
  'در حال اجرا',
  'تکمیل‌شده',
  'دارای مشکل',
  'متوقف',
  'شروع‌نشده',
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  store,
  onNavigate,
  onOpenProject,
  onOpenHelp,
  onSmartOpenAction,
  onOpenDocument,
}) => {
  const isOnline = useOnlineStatus();
  const {
    projects,
    budgets,
    progressStatements,
    financialEvents,
    actions,
    activities,
    settings,
  } = store;

  const [statusFilter, setStatusFilter] = useState<ProjectStatus | 'همه'>('همه');
  const [bucketFilter, setBucketFilter] = useState<ProjectStatusBucketKey | null>(null);
  const [statsPanelOpen, setStatsPanelOpen] = useState(false);
  const [showAllActivities, setShowAllActivities] = useState(false);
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

  const activeProjects = projects.filter(
    (p) => p.status !== 'تکمیل‌شده' && p.status !== 'متوقف'
  );
  const inProgressProjects = projects.filter((p) => p.status === 'در حال اجرا');
  const issueProjects = projects.filter((p) => p.status === 'دارای مشکل');

  const urgentActions = actions.filter(
    (a) =>
      a.status !== 'تکمیل‌شده' &&
      a.status !== 'لغوشده' &&
      (a.priority === 'فوری' || a.status === 'عقب‌افتاده' || isOverdue(a.dueDate, a.status))
  );
  const upcoming7Days = actions.filter((a) => isUpcomingDeadline(a.dueDate, a.status, 7));
  const upcomingList = actions.filter((a) => isUpcomingDeadline(a.dueDate, a.status, 14));

  const overallProgressPct = useMemo(() => {
    if (projects.length === 0) return 0;
    const sum = projects.reduce((acc, p) => acc + (Number(p.physicalProgress) || 0), 0);
    return Math.round(sum / projects.length);
  }, [projects]);

  // 5 Top KPI Cards — balanced calm administrative tints with tabular numbers and comfortable touch targets
  const topStatCards = [
    {
      label: 'پرونده‌های فعال',
      value: toPersianDigits(activeProjects.length),
      bg: 'bg-[#EEF4FB] border-[#D7E4F3] hover:border-[#243B5A]/45',
      iconColor: 'text-[#2D6EC4]',
      icon: Folder,
      route: 'projects' as AppRoute,
    },
    {
      label: 'در حال اجرا',
      value: toPersianDigits(inProgressProjects.length),
      bg: 'bg-[#EFF6EE] border-[#D8E7D6] hover:border-[#2B6B40]/45',
      iconColor: 'text-[#3B8246]',
      icon: Play,
      route: 'projects' as AppRoute,
    },
    {
      label: 'دارای مشکل',
      value: toPersianDigits(issueProjects.length),
      bg: 'bg-[#FCF2E8] border-[#EFE0CE] hover:border-[#B96221]/45',
      iconColor: 'text-[#C66B27]',
      icon: AlertTriangle,
      route: 'projects' as AppRoute,
    },
    {
      label: 'اقدامات فوری',
      value: toPersianDigits(urgentActions.length),
      bg: 'bg-[#F4F0FA] border-[#E3DCF2] hover:border-[#6D55B3]/45',
      iconColor: 'text-[#7259B8]',
      icon: Bell,
      route: 'actions' as AppRoute,
    },
    {
      label: 'مهلت‌های نزدیک',
      subLabel: '۷ روز آینده',
      value: toPersianDigits(upcoming7Days.length),
      bg: 'bg-[#ECF6F2] border-[#D4E9E0] hover:border-[#26846D]/45',
      iconColor: 'text-[#298C74]',
      icon: CalendarDays,
      route: 'actions' as AppRoute,
      spanMobileFull: true,
    },
  ];

  const donutSegments = useMemo(
    () =>
      ORDERED_STATUSES.map((status) => ({
        status,
        count: projects.filter((p) => p.status === status).length,
        color: STATUS_COLORS[status],
      })),
    [projects]
  );

  const filteredProjects = useMemo(() => {
    if (bucketFilter === 'active') {
      return projects.filter((p) => p.status !== 'تکمیل‌شده' && p.status !== 'متوقف');
    }
    if (bucketFilter === 'stopped') {
      return projects.filter((p) => p.status === 'متوقف');
    }
    if (bucketFilter === 'completed') {
      return projects.filter((p) => p.status === 'تکمیل‌شده');
    }
    if (statusFilter === 'همه') return projects;
    return projects.filter((p) => p.status === statusFilter);
  }, [projects, statusFilter, bucketFilter]);

  const activeFilterLabel = useMemo(() => {
    if (bucketFilter === 'active') return 'فعال';
    if (bucketFilter === 'stopped') return 'متوقف';
    if (bucketFilter === 'completed') return 'تکمیل‌شده';
    if (statusFilter !== 'همه') return statusFilter;
    return null;
  }, [bucketFilter, statusFilter]);

  const handleSelectBucket = (bucket: ProjectStatusBucketKey | null) => {
    setBucketFilter(bucket);
    if (bucket !== null) {
      setStatusFilter('همه');
      setStatsPanelOpen(true);
    }
  };

  const handleSelectStatus = (st: ProjectStatus | 'همه') => {
    setStatusFilter(st);
    setBucketFilter(null);
    if (st !== 'همه') {
      setStatsPanelOpen(true);
    }
  };

  const importantActionsTable = useMemo(() => {
    const activeOnly = actions.filter((a) => a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده');
    const rank = { فوری: 0, عادی: 1, کم: 2 } as const;
    return [...activeOnly].sort((a, b) => rank[a.priority] - rank[b.priority]).slice(0, 5);
  }, [actions]);

  const latestActivity = activities[0] ?? null;

  const priorityIndicator = (priority: string) => {
    if (priority === 'فوری') return { label: 'فوری', cls: 'text-[#9E3B3B] font-bold' };
    if (priority === 'عادی') return { label: 'عادی', cls: 'text-[#8C5B1A] font-semibold' };
    return { label: 'کم', cls: 'text-[#2C6840] font-medium' };
  };

  const daysTextClass = (diff: number | null) => {
    if (diff === null || diff <= 3) return 'text-[#9E3B3B] font-bold';
    if (diff <= 7) return 'text-[#8C5B1A] font-semibold';
    return 'text-[#2C6840] font-medium';
  };

  return (
    <div className="animate-page-in mx-auto max-w-[1320px] space-y-5 px-3.5 py-4 sm:px-6">
      {/* Row 1: Five Top KPI Cards */}
      <section aria-label="شاخص‌های کلیدی دفتر فنی">
        <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {topStatCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.label}
                type="button"
                onClick={() => onNavigate(card.route)}
                className={`flex min-h-[88px] items-center justify-between gap-2.5 rounded-[var(--app-radius)] border px-4 py-3 text-right transition-colors duration-150 cursor-pointer ${card.bg} ${
                  card.spanMobileFull ? 'col-span-2 sm:col-span-1' : ''
                }`}
              >
                <div className="flex min-w-0 flex-1 flex-col items-start justify-center">
                  <span className="text-xs font-semibold leading-5 text-[#243B5A]">
                    {card.label}
                  </span>
                  {card.subLabel && (
                    <span className="text-[10.5px] leading-4 text-[#5B6573]">
                      {card.subLabel}
                    </span>
                  )}
                  <span className="mt-1.5 text-2xl font-bold leading-none tabular-nums text-[#1D3250]">
                    {card.value}
                  </span>
                </div>
                <Icon className={`h-8 w-8 shrink-0 opacity-90 sm:h-9 sm:w-9 ${card.iconColor}`} />
              </button>
            );
          })}
        </div>
      </section>

      {/* Row 2: D3 Project Status Distribution & Budget Utilization Analytics */}
      <D3AnalyticsOverview
        projects={projects}
        budgets={budgets}
        progressStatements={progressStatements}
        ledgersByProject={ledgersByProject}
        financialEvents={financialEvents}
        selectedBucket={bucketFilter}
        onSelectBucket={handleSelectBucket}
        onOpenProject={onOpenProject}
        onNavigate={onNavigate}
      />

      {/* Row 3: Collapsible Detailed «گزارش آماری پروژه‌ها» Section (auto-opens on chart filter selection) */}
      <CollapsibleSection
        title="گزارش آماری و تفکیک وضعیت پروژه‌ها"
        subtitle="نمودار تفصیلی وضعیت، درصد پیشرفت کلی و فهرست فیلترشده پروژه‌ها"
        summary={`${toPersianDigits(filteredProjects.length)} پروژه · پیشرفت کلی ${toPersianDigits(overallProgressPct)}٪`}
        icon={<BarChart3 className="h-4 w-4 text-[#243B5A]" />}
        open={statsPanelOpen || Boolean(activeFilterLabel)}
        onToggle={(next) => {
          setStatsPanelOpen(next);
          if (!next && activeFilterLabel) {
            setStatusFilter('همه');
            setBucketFilter(null);
          }
        }}
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            {activeFilterLabel && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('همه');
                  setBucketFilter(null);
                }}
                className="inline-flex h-8 items-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
              >
                حذف فیلتر ({activeFilterLabel})
              </button>
            )}
            {onOpenHelp && <SectionHelpLink sectionId="dashboard" onOpenHelp={onOpenHelp} />}
          </div>
        }
      >
        <StatusChartPanel
          title="توزیع تفصیلی وضعیت و پیشرفت پروژه‌ها"
          segments={donutSegments}
          total={projects.length}
          selectedStatus={statusFilter}
          onSelectStatus={handleSelectStatus}
          centerValue={`${toPersianDigits(overallProgressPct)}٪`}
          centerLabel="پیشرفت کلی"
          projects={filteredProjects}
          onSelectProject={(id) => {
            const target = projects.find((p) => p.id === id);
            if (target) onOpenProject(target);
          }}
        />
      </CollapsibleSection>

      {/* Row 3: Two Structured Table Cards («اقدامات مهم» & «مهلت نزدیک») */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Right Card: اقدامات مهم */}
        <div className="overflow-hidden rounded-[var(--app-radius)] border border-[#E5E0D5] bg-[#FFFFFF]">
          <div className="flex min-h-[44px] items-center justify-between bg-[#243B5A] px-4 py-2.5 text-[#FAF8F3]">
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-[#FAF8F3]" />
              <h3 className="text-sm font-semibold">اقدامات مهم</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('actions')}
              className="inline-flex min-h-[32px] items-center px-1.5 text-xs text-[#DCE6F5] hover:text-[#FFFFFF] hover:underline cursor-pointer"
            >
              مشاهده همه
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#EAE5DC] bg-[#F6F8FB] text-[#4E5B6B]">
                  <th className="px-4 py-2.5 font-semibold">شرح اقدام</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">مهلت</th>
                  <th className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">اولویت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {importantActionsTable.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-7 text-center text-[#788290]">
                      <div className="space-y-2">
                        <p>اقدام فعالی ثبت نشده است.</p>
                        <button
                          type="button"
                          onClick={() => onNavigate('actions')}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>ثبت اقدام جدید</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  importantActionsTable.map((act) => {
                    const pr = priorityIndicator(act.priority);
                    const resolved = resolveSmartDashboardActionTarget(act, {
                      documents: store.documents,
                      projects,
                    });
                    return (
                      <tr
                        key={act.id}
                        onClick={() =>
                          onSmartOpenAction ? onSmartOpenAction(act) : onNavigate('actions')
                        }
                        title={resolved.label}
                        className="cursor-pointer transition-colors hover:bg-[#FAF8F3]"
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#263448]">{act.title}</div>
                          <div className="mt-0.5 text-[10.5px] text-[#66717E]">
                            {resolved.label}
                          </div>
                        </td>
                        <td className="px-3 py-3 tabular-nums text-[#354F73] whitespace-nowrap">
                          {formatJalaliDate(act.dueDate)}
                        </td>
                        <td className={`px-3 py-3 text-left whitespace-nowrap ${pr.cls}`}>
                          {pr.label}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {store.documents.some((d) => d.status === 'نیازمند پیگیری') && onOpenDocument && (
            <div className="border-t border-[#EAE5DC] bg-[#FAF8F3] px-4 py-2.5 space-y-1.5">
              <div className="text-[11px] font-semibold text-[#243B5A]">
                مکاتبات نیازمند پیگیری (ورود مستقیم به نامه):
              </div>
              <div className="divide-y divide-[#ECE7DA]">
                {store.documents
                  .filter((d) => d.status === 'نیازمند پیگیری')
                  .slice(0, 3)
                  .map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onOpenDocument(doc)}
                      className="flex w-full items-center justify-between gap-2 py-1.5 text-right text-[11.5px] text-[#263448] hover:text-[#243B5A] hover:underline cursor-pointer"
                    >
                      <span className="truncate font-medium">
                        {doc.category}: {doc.subject}
                      </span>
                      <span className="shrink-0 text-[10.5px] tabular-nums text-[#5B6573]">
                        {formatJalaliDate(doc.date)}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Left Card: مهلت نزدیک */}
        <div className="overflow-hidden rounded-[var(--app-radius)] border border-[#E5E0D5] bg-[#FFFFFF]">
          <div className="flex min-h-[44px] items-center justify-between bg-[#243B5A] px-4 py-2.5 text-[#FAF8F3]">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#FAF8F3]" />
              <h3 className="text-sm font-semibold">مهلت نزدیک</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('actions')}
              className="inline-flex min-h-[32px] items-center px-1.5 text-xs text-[#DCE6F5] hover:text-[#FFFFFF] hover:underline cursor-pointer"
            >
              مدیریت مهلت‌ها
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#EAE5DC] bg-[#F6F8FB] text-[#4E5B6B]">
                  <th className="px-4 py-2.5 font-semibold">عنوان</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">مهلت</th>
                  <th className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">زمان باقی‌مانده</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {upcomingList.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-7 text-center text-[#788290]">
                      مهلت نزدیکی در ۱۴ روز آینده ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  upcomingList.slice(0, 5).map((act) => {
                    const diff = daysUntil(act.dueDate);
                    const resolved = resolveSmartDashboardActionTarget(act, {
                      documents: store.documents,
                      projects,
                    });
                    return (
                      <tr
                        key={act.id}
                        onClick={() =>
                          onSmartOpenAction ? onSmartOpenAction(act) : onNavigate('actions')
                        }
                        title={resolved.label}
                        className="cursor-pointer transition-colors hover:bg-[#FAF8F3]"
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#263448]">{act.title}</div>
                          <div className="mt-0.5 text-[10.5px] text-[#66717E]">
                            {resolved.label}
                          </div>
                        </td>
                        <td className="px-3 py-3 tabular-nums text-[#354F73] whitespace-nowrap">
                          {formatJalaliDate(act.dueDate)}
                        </td>
                        <td
                          className={`px-3 py-3 text-left tabular-nums whitespace-nowrap ${daysTextClass(
                            diff
                          )}`}
                        >
                          {diff === 0 ? 'امروز' : `${toPersianDigits(diff ?? 0)} روز دیگر`}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Row 4: Single-Elevation Footer Status Strip (Hairline-divided, zero nested cards) */}
      <footer
        aria-label="نوار وضعیت سامانه"
        className="overflow-hidden rounded-[var(--app-radius)] border border-[#E5E0D5] bg-[#FFFFFF]"
      >
        <div className="grid grid-cols-1 divide-y divide-[#ECE8DF] text-xs md:grid-cols-3 md:divide-x md:divide-x-reverse md:divide-y-0">
          {/* Slot 1: Last Backup */}
          <button
            type="button"
            onClick={() => onNavigate('support')}
            className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-right transition-colors hover:bg-[#FAF8F3] cursor-pointer"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E8EEF6] text-[#243B5A]">
              <Database className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold text-[#1D3250]">آخرین پشتیبان‌گیری</div>
              <div className="mt-0.5 truncate text-xs tabular-nums text-[#5B6573]">
                {settings.lastBackupAt ? formatJalaliDateTime(settings.lastBackupAt) : 'انجام نشده'}
              </div>
            </div>
          </button>

          {/* Slot 2: Offline Local Storage Indicator */}
          <div className="flex min-h-[64px] w-full items-center gap-3 bg-[#F6FBF7] px-4 py-3 text-right">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E0F0E3] text-[#2E7D32]">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold text-[#1F5624]">
                {isOnline ? 'وضعیت آفلاین آماده' : 'حالت آفلاین (بدون اینترنت)'}
              </div>
              <div className="mt-0.5 truncate text-xs text-[#3C5A40]">
                داده‌ها به‌صورت محلی روی دستگاه ذخیره می‌شوند
              </div>
            </div>
          </div>

          {/* Slot 3: Real Recent Changes */}
          <button
            type="button"
            onClick={() => setShowAllActivities((v) => !v)}
            className={`flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-right transition-colors cursor-pointer ${
              showAllActivities ? 'bg-[#EEF3F9]' : 'hover:bg-[#FAF8F3]'
            }`}
            title={
              latestActivity
                ? `${formatJalaliDateTime(latestActivity.timestamp)} — ${latestActivity.summary}`
                : 'مشاهده فهرست آخرین تغییرات'
            }
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E8EEF6] text-[#243B5A]">
                <Clock className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-[#1D3250]">آخرین تغییرات</div>
                <div className="mt-0.5 truncate text-xs tabular-nums text-[#5B6573]">
                  {latestActivity
                    ? formatJalaliDateTime(latestActivity.timestamp)
                    : 'تغییری ثبت نشده'}
                </div>
              </div>
            </div>
            {activities.length > 0 && (
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] text-[#243B5A]">
                {showAllActivities ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </span>
            )}
          </button>
        </div>

        {/* Expandable Real Recent Changes Log Table */}
        {showAllActivities && (
          <div className="overflow-x-auto border-t border-[#E8E5DE]">
            {activities.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#788290]">
                هنوز رویداد واقعی ثبت نشده است.
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E8E5DE] bg-[#F6F8FB] text-[#4E5B6B]">
                    <th className="px-4 py-2 font-semibold">عملیات</th>
                    <th className="px-4 py-2 font-semibold">شرح رویداد</th>
                    <th className="px-4 py-2 font-semibold whitespace-nowrap">تاریخ و ساعت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {activities.slice(0, 10).map((log) => (
                    <tr key={log.id} className="hover:bg-[#FAF8F3]">
                      <td className="px-4 py-2.5 font-semibold text-[#243B5A] whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="px-4 py-2.5 text-[#263448]">{log.summary}</td>
                      <td className="px-4 py-2.5 tabular-nums text-[#788290] whitespace-nowrap">
                        {formatJalaliDateTime(log.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </footer>

      {/* Unified Dashboard Report Export (Word, Excel, PDF) */}
      <SectionReportExportBar
        buildExport={() => ({
          slug: `dashboard-report-${todayJalaliFileStamp()}`,
          payload: buildDashboardExportPayload({
            projects,
            actions,
            letterhead: settings.letterhead,
            overallProgressPct,
          }),
        })}
      />
    </div>
  );
};
