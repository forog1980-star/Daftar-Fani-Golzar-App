import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlignRight,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Download,
  Eye,
  FileDown,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Image as ImageIcon,
  Lightbulb,
  PenLine,
  Printer,
  Settings2,
  Star,
  Table as TableIcon,
  Wallet,
  X,
} from 'lucide-react';
import { LetterheadConfig, ProjectStatus, SignatureSnapshot } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import {
  formatAmount,
  formatJalaliDate,
  formatPercent,
  formatRial,
  isOverdue,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from '../../utils/format';
import {
  buildPrintableReportHtml,
  downloadPrintableReportHtml,
  exportToExcelXlsx,
  exportToJson,
  exportToPdfFile,
  exportToPdfPrint,
  exportToWordDocx,
  ExportTablePayload,
} from '../../utils/exportEngine';
import {
  detectRuntimePlatform,
  openSavedDesktopFile,
  revealSavedDesktopFile,
  SaveFileOutcome,
} from '../../utils/platformBridge';
import { FloatingWindow } from '../layout/FloatingWindow';
import { SignatureBlockEditor } from '../documents/SignatureBlockEditor';
import {
  UnifiedExportMenuItem,
  UnifiedReportExportMenu,
} from '../common/UnifiedReportExportMenu';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { STATUS_COLORS } from '../dashboard/StatusDonutChart';
import { StatusChartPanel } from '../dashboard/StatusChartPanel';
import { getNeutralProjectImage } from '../../utils/officialAssets';
import { HelpSectionId } from '../help/helpContent';
import { SectionHelpLink } from '../help/SectionHelpLink';
import { calculateStatementFinancials } from '../../utils/statementCalculations';
import {
  calculateContractSummary,
  calculateGlobalFinancialLedger,
} from '../../utils/financialLedger';
import {
  computeTechnicalOfficeProjectMetrics,
  COST_CONTROL_UPDATED_EVENT,
  createEmptyCostControlLedger,
  loadAllProjectCostControlLedgers,
  ProjectCostControlLedger,
  ProjectGeneratedStatement,
} from '../../modules/project-cost-control';
import { OfficeActivityReportPanel } from './OfficeActivityReportPanel';

export type ReportType =
  | 'projects'
  | 'budget'
  | 'statements'
  | 'proposals'
  | 'actions'
  | 'documents'
  | 'office-activity'
  | 'single-project';
export type ReportDisplayMode = 'table' | 'narrative' | 'chart';

interface ReportsViewProps {
  store: AppStore;
  initialReportType?: ReportType;
  initialDisplayMode?: ReportDisplayMode;
  onReportTypeChange?: (reportType: ReportType) => void;
  onDisplayModeChange?: (mode: ReportDisplayMode) => void;
  onOpenHelp?: (sectionId: HelpSectionId) => void;
}

interface SingleProjectReportSections {
  includeLetterhead: boolean;
  includeTechnicalOfficeTitle: boolean;
  includeDateAndNumber: boolean;
  includeBasicIdentity: boolean;
  includeContractInfo: boolean;
  includeStages: boolean;
  includeActions: boolean;
  includeBudget: boolean;
  includePayments: boolean;
  includeDocuments: boolean;
  includeImagesAndAttachments: boolean;
  includeSignatures: boolean;
}

const REPORT_CARDS: Array<{
  key: ReportType;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'projects', title: 'گزارش جامع پروژه‌ها', icon: FolderKanban },
  { key: 'budget', title: 'گزارش بودجه و اعتبارات', icon: Wallet },
  { key: 'statements', title: 'گزارش وضعیت صورت‌وضعیت‌ها', icon: ClipboardCheck },
  { key: 'proposals', title: 'گزارش پیشنهاد بودجه سالانه', icon: Lightbulb },
  { key: 'actions', title: 'گزارش اقدامات و پیگیری‌ها', icon: CheckSquare },
  { key: 'documents', title: 'گزارش اسناد و مکاتبات', icon: FileText },
  { key: 'office-activity', title: 'گزارش عملکرد دفتر فنی', icon: Activity },
  { key: 'single-project', title: 'گزارش تفصیلی پروژه', icon: Star },
];

const ORDERED_STATUSES: ProjectStatus[] = [
  'در حال اجرا',
  'شروع‌نشده',
  'دارای مشکل',
  'متوقف',
  'تکمیل‌شده',
];

export const ReportsView: React.FC<ReportsViewProps> = ({
  store,
  initialReportType = 'projects',
  initialDisplayMode = 'table',
  onReportTypeChange,
  onDisplayModeChange,
  onOpenHelp,
}) => {
  const [reportType, setReportType] = useState<ReportType>(initialReportType);
  const [displayMode, setDisplayMode] = useState<ReportDisplayMode>(initialDisplayMode);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [previewHighlightFormat, setPreviewHighlightFormat] = useState<'pdf' | 'all'>('all');

  const reportWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const printIframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    setReportType(initialReportType);
  }, [initialReportType]);

  useEffect(() => {
    setDisplayMode(initialDisplayMode);
  }, [initialDisplayMode]);

  const handleSelectReportType = (next: ReportType, openSettings = false) => {
    setReportType(next);
    onReportTypeChange?.(next);
    setPrintPreviewOpen(false);
    if (openSettings) {
      setSettingsModalOpen(true);
      return;
    }
    setTimeout(() => {
      reportWorkspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleSelectDisplayMode = (next: ReportDisplayMode) => {
    setDisplayMode(next);
    onDisplayModeChange?.(next);
  };
  const [selectedProjectId, setSelectedProjectId] = useState(store.projects[0]?.id ?? '');
  const [reportNumber, setReportNumber] = useState(`گ-${Math.floor(100 + Math.random() * 899)}`);
  const [letterhead, setLetterhead] = useState<LetterheadConfig>(store.settings.letterhead);
  const [signatures, setSignatures] = useState<SignatureSnapshot[]>([]);
  const [exportNotice, setExportNotice] = useState<{
    kind?: 'success' | 'error';
    title: string;
    detail: string;
    savedPath?: string;
    canOpenDesktop?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!exportNotice) return;
    const timer = window.setTimeout(
      () => setExportNotice(null),
      exportNotice.canOpenDesktop ? 9000 : 5500
    );
    return () => window.clearTimeout(timer);
  }, [exportNotice]);

  const [singleSections, setSingleSections] = useState<SingleProjectReportSections>({
    includeLetterhead: true,
    includeTechnicalOfficeTitle: true,
    includeDateAndNumber: true,
    includeBasicIdentity: true,
    includeContractInfo: true,
    includeStages: true,
    includeActions: true,
    includeBudget: true,
    includePayments: true,
    includeDocuments: true,
    includeImagesAndAttachments: true,
    includeSignatures: true,
  });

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

  const projectMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p])),
    [store.projects]
  );

  const globalLedger = useMemo(
    () =>
      calculateGlobalFinancialLedger({
        projects: store.projects,
        budgets: store.budgets,
        statements: store.progressStatements,
        payments: [],
        events: store.financialEvents,
      }),
    [
      store.projects,
      store.budgets,
      store.progressStatements,
      store.financialEvents,
    ]
  );

  const techMetricsByProject = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeTechnicalOfficeProjectMetrics>> = {};
    for (const p of store.projects) {
      const bud = store.budgets.find((b) => b.projectId === p.id);
      const ledger = ledgersByProject[p.id] ?? createEmptyCostControlLedger(p.id);
      map[p.id] = computeTechnicalOfficeProjectMetrics({
        project: p,
        budget: bud,
        ledger,
      });
    }
    return map;
  }, [store.projects, store.budgets, ledgersByProject]);

  const allActiveGeneratedStatements = useMemo<ProjectGeneratedStatement[]>(
    () =>
      Object.values(ledgersByProject)
        .flatMap((l) => l.projectStatements ?? [])
        .filter((s) => s && s.status !== 'لغوشده'),
    [ledgersByProject]
  );

  const technicalOfficeTotals = useMemo(() => {
    const list = Object.values(techMetricsByProject);
    const totalApprovedBudget = list.reduce((s, m) => s + m.approvedBudgetRial, 0);
    const totalAllocatedBudget = list.reduce((s, m) => s + m.allocatedBudgetRial, 0);
    const totalFundedBudget = list.reduce((s, m) => s + m.fundedBudgetRial, 0);
    const totalCommitment = list.reduce((s, m) => s + m.workOrderCommitmentRial, 0);
    const totalApprovedWork = list.reduce((s, m) => s + m.actualApprovedWorkRial, 0);
    const totalPendingWork = list.reduce((s, m) => s + m.pendingWorkRial, 0);
    const totalDraftOrReviewStatements = list.reduce(
      (s, m) => s + m.draftOrReviewStatementsAmountRial,
      0
    );
    const totalSupervisorApprovedStatements = list.reduce(
      (s, m) => s + m.supervisorApprovedStatementsAmountRial,
      0
    );
    const totalIssuedOrSentStatements = list.reduce(
      (s, m) => s + m.issuedOrSentStatementsAmountRial,
      0
    );
    const totalStatementsAmount =
      totalDraftOrReviewStatements +
      totalSupervisorApprovedStatements +
      totalIssuedOrSentStatements;
    const totalSupervisorReadyStatements =
      totalSupervisorApprovedStatements + totalIssuedOrSentStatements;
    const totalRemaining = list.reduce((s, m) => s + m.remainingBudgetRial, 0);
    return {
      totalApprovedBudget,
      totalAllocatedBudget,
      totalFundedBudget,
      totalCommitment,
      totalApprovedWork,
      totalPendingWork,
      totalDraftOrReviewStatements,
      totalSupervisorApprovedStatements,
      totalIssuedOrSentStatements,
      totalStatementsAmount,
      totalSupervisorReadyStatements,
      totalRemaining,
    };
  }, [techMetricsByProject]);

  const selectedProject = useMemo(
    () => store.projects.find((p) => p.id === selectedProjectId) ?? store.projects[0],
    [store.projects, selectedProjectId]
  );

  const selectedProjectImage = selectedProject
    ? store.projectImages.find(
        (img) => img.projectId === selectedProject.id && img.role !== 'gallery'
      )
    : undefined;

  const selectedProjectActions = useMemo(
    () => (selectedProject ? store.actions.filter((a) => a.projectId === selectedProject.id) : []),
    [selectedProject, store.actions]
  );

  const selectedProjectDocuments = useMemo(
    () => (selectedProject ? store.documents.filter((d) => d.projectId === selectedProject.id) : []),
    [selectedProject, store.documents]
  );

  const selectedProjectAttachments = useMemo(
    () =>
      selectedProject
        ? store.attachments.filter((att) => att.projectId === selectedProject.id)
        : [],
    [selectedProject, store.attachments]
  );

  const effectiveLetterhead = useMemo<LetterheadConfig>(() => {
    if (reportType !== 'single-project') return letterhead;
    return {
      organizationName: singleSections.includeLetterhead ? letterhead.organizationName : '',
      unitName: singleSections.includeTechnicalOfficeTitle ? letterhead.unitName : '',
      subtitle: singleSections.includeLetterhead ? letterhead.subtitle : '',
      showDateAndNumber: singleSections.includeDateAndNumber,
      showSignaturesFooter: singleSections.includeSignatures,
    };
  }, [letterhead, reportType, singleSections]);

  const reportPayload = useMemo<ExportTablePayload>(() => {
    const base = {
      documentNumber: reportNumber,
      date: todayIsoDate(),
      letterhead: effectiveLetterhead,
      signatures:
        effectiveLetterhead.showSignaturesFooter && signatures.length > 0 ? signatures : undefined,
    };

    if (reportType === 'projects') {
      const totalContract = globalLedger.totalContractModifiedAmount;
      const avgProgress =
        store.projects.length > 0
          ? Math.round(
              store.projects.reduce((s, p) => s + (p.physicalProgress || 0), 0) /
                store.projects.length
            )
          : 0;
      return {
        ...base,
        title: 'گزارش جامع وضعیت پروژه‌های دفتر فنی اداره گلزار شهدا',
        summaryRows: [
          { label: 'تعداد کل پروژه‌ها', value: toPersianDigits(store.projects.length) },
          {
            label: 'در حال اجرا / دارای مشکل',
            value: `${toPersianDigits(store.projects.filter((p) => p.status === 'در حال اجرا').length)} / ${toPersianDigits(store.projects.filter((p) => p.status === 'دارای مشکل').length)}`,
          },
          { label: 'میانگین پیشرفت فیزیکی', value: `${toPersianDigits(avgProgress)} درصد` },
          { label: 'مجموع مبلغ قراردادهای اصلاح‌شده (ریال)', value: formatAmount(totalContract) },
        ],
        headers: ['کد', 'نام پروژه', 'نوع', 'وضعیت', 'پیمانکار', 'مبلغ قرارداد اصلاح‌شده (ریال)', 'پیشرفت فیزیکی'],
        rows: store.projects.map((p) => [
          p.code,
          p.title,
          p.type,
          p.status,
          p.contractor || '—',
          formatAmount(calculateContractSummary(p).modifiedContractAmount),
          `${toPersianDigits(p.physicalProgress)}٪`,
        ]),
      };
    }

    if (reportType === 'budget') {
      const totalApproved = technicalOfficeTotals.totalApprovedBudget;
      const totalAllocated = technicalOfficeTotals.totalAllocatedBudget;
      const totalFunded = technicalOfficeTotals.totalFundedBudget;
      const totalApprovedWork = technicalOfficeTotals.totalApprovedWork;
      const effectiveAllocated =
        totalAllocated > 0 ? totalAllocated : totalFunded > 0 ? totalFunded : totalApproved;
      const baseTotal =
        totalFunded > 0 ? totalFunded : totalApproved > 0 ? totalApproved : effectiveAllocated;
      const totalRemaining =
        baseTotal > 0 ? baseTotal - totalApprovedWork : technicalOfficeTotals.totalRemaining;
      const usagePct = baseTotal > 0 ? Math.round((totalApprovedWork / baseTotal) * 100) : 0;
      const allocPct = totalApproved > 0 ? Math.round((effectiveAllocated / totalApproved) * 100) : 0;
      const remPct =
        baseTotal > 0 ? Math.max(0, Math.round((Math.max(0, totalRemaining) / baseTotal) * 100)) : 0;

      const rows = store.projects.map((p) => {
        const b = store.budgets.find((x) => x.projectId === p.id);
        const tech = techMetricsByProject[p.id];
        const approvedWork = tech?.actualApprovedWorkRial ?? 0;
        const baseCredit = b?.fundedCredit || b?.allocatedCredit || b?.approvedCredit || 0;
        const remaining = baseCredit > 0 ? baseCredit - approvedWork : tech?.remainingBudgetRial ?? 0;
        const usage = baseCredit > 0 ? ((approvedWork / baseCredit) * 100).toFixed(1) : '0';
        return [
          p.code,
          p.title,
          formatAmount(b?.approvedCredit),
          formatAmount(b?.allocatedCredit),
          formatAmount(b?.fundedCredit),
          formatAmount(approvedWork),
          formatAmount(remaining),
          formatPercent(usage),
        ];
      });
      const budgetSummaryRows: Array<{ label: string; value: string }> = [
        { label: 'جمع اعتبار مصوب (ریال)', value: formatAmount(totalApproved) },
        { label: 'بودجه تخصیص‌یافته (ریال)', value: formatAmount(effectiveAllocated) },
        { label: 'جمع تأمین اعتبار (ریال)', value: formatAmount(totalFunded) },
        { label: 'تعهد دستورکارها (ریال)', value: formatAmount(technicalOfficeTotals.totalCommitment) },
        { label: 'کارکرد تأییدشده فنی (ریال)', value: formatAmount(totalApprovedWork) },
        {
          label: 'صورت‌وضعیت‌های تأیید/صادرشده (ریال)',
          value: formatAmount(technicalOfficeTotals.totalSupervisorReadyStatements),
        },
        { label: 'مانده اعتبار پروژه (ریال)', value: formatAmount(totalRemaining) },
      ];
      return {
        ...base,
        title: 'گزارش بودجه، اعتبارات و کارکرد فنی پروژه‌ها',
        narrativeParagraphs: [
          `مجموع اعتبار مصوب پروژه‌های ثبت‌شده معادل ${formatRial(totalApproved)}، بودجه تخصیص‌یافته معادل ${formatRial(effectiveAllocated)} (${toPersianDigits(allocPct)} درصد مصوب) و مجموع تأمین اعتبار معادل ${formatRial(totalFunded)} است.`,
          `تا تاریخ تهیه این گزارش، مجموع تعهد دستورکارها معادل ${formatRial(technicalOfficeTotals.totalCommitment)}، جمع کارکرد تأییدشده فنی معادل ${formatRial(totalApprovedWork)} (${toPersianDigits(usagePct)} درصد اعتبار مبنا) و مانده اعتبار پروژه‌ها برابر با ${formatRial(totalRemaining)} محاسبه شده است.`,
        ],
        donutChartData: {
          title: 'نمودار دوناتی وضعیت بودجه (تخصیص‌یافته، کارکرد تأییدشده و مانده — مبالغ به ریال)',
          centerLabel: 'درصد جذب فنی بودجه',
          centerValue: formatPercent(usagePct),
          segments: [
            {
              label: 'کارکرد تأییدشده فنی',
              value: totalApprovedWork,
              formattedValue: formatAmount(totalApprovedWork),
              percentText: formatPercent(usagePct),
              color: '#2D6A4F',
            },
            {
              label: 'بودجه مانده قابل مصرف',
              value: Math.max(0, totalRemaining),
              formattedValue: formatAmount(totalRemaining),
              percentText: formatPercent(remPct),
              color: '#243B5A',
            },
            {
              label: 'بودجه تخصیص‌یافته',
              value: effectiveAllocated,
              formattedValue: formatAmount(effectiveAllocated),
              percentText: formatPercent(allocPct),
              color: '#B99A62',
            },
          ],
        },
        summaryRows: budgetSummaryRows,
        headers: [
          'کد',
          'پروژه',
          'اعتبار مصوب (ریال)',
          'تخصیص‌یافته (ریال)',
          'تأمین اعتبار (ریال)',
          'کارکرد تأییدشده فنی (ریال)',
          'مانده اعتبار (ریال)',
          'درصد جذب فنی',
        ],
        rows,
      };
    }

    if (reportType === 'statements') {
      const genStmts = allActiveGeneratedStatements;
      const legacyStmts = store.progressStatements;
      const totalCurrentGen = genStmts.reduce((s, st) => s + (st.currentPeriodAmountRial || 0), 0);
      const draftOrWaitCount = genStmts.filter(
        (st) => st.status === 'پیش‌نویس' || st.status === 'آماده بررسی و تأیید ناظر'
      ).length;
      const supervisorApprovedOrIssuedCount = genStmts.filter(
        (st) =>
          st.status === 'تأیید نهایی ناظر' || st.status === 'صادرشده' || st.status === 'ارسال‌شده'
      ).length;
      const rows: string[][] = [
        ...genStmts.map((st) => {
          const proj = projectMap.get(st.projectId);
          const stDate = st.issuanceMetadata?.issuedDate || st.periodEnd || st.createdAt;
          return [
            proj?.code || st.projectSnapshot?.code || '—',
            proj?.title || st.projectSnapshot?.title || '—',
            `${toPersianDigits(st.statementNumber)} (یکپارچه)`,
            formatJalaliDate(stDate),
            formatAmount(st.currentPeriodAmountRial),
            formatAmount(st.cumulativeAmountRial),
            st.supervisorName || 'ثبت‌نشده',
            st.status,
          ];
        }),
        ...legacyStmts.map((st) => {
          const calc = calculateStatementFinancials(st);
          const supervisorName =
            st.workflowStages?.find((w) => w.key === 'supervisor')?.responsibleName ||
            st.contractorName ||
            '—';
          return [
            st.projectCode || projectMap.get(st.projectId)?.code || '—',
            st.projectTitle || projectMap.get(st.projectId)?.title || '—',
            `${toPersianDigits(st.statementNumber)} (${st.statementType} — بایگانی قدیمی)`,
            formatJalaliDate(st.receiptDate),
            formatAmount(st.currentStatementAmount),
            formatAmount(calc.cumulativeAmount),
            supervisorName,
            `${st.technicalReviewResult} · ${st.status}`,
          ];
        }),
      ];
      return {
        ...base,
        title: 'گزارش وضعیت صورت‌وضعیت‌های پروژه‌های اداره گلزار شهدا',
        summaryRows: [
          {
            label: 'تعداد کل صورت‌وضعیت‌های یکپارچه فعال',
            value: `${toPersianDigits(genStmts.length)} فقره`,
          },
          {
            label: 'مجموع مبلغ دوره صورت‌وضعیت‌های یکپارچه (ریال)',
            value: formatAmount(totalCurrentGen),
          },
          {
            label: 'صورت‌وضعیت‌های تأیید ناظر / صادرشده / ارسال‌شده (ریال)',
            value: formatAmount(technicalOfficeTotals.totalSupervisorReadyStatements),
          },
          {
            label: 'صورت‌وضعیت‌های پیش‌نویس / در انتظار ناظر (ریال)',
            value: formatAmount(technicalOfficeTotals.totalDraftOrReviewStatements),
          },
          {
            label: 'پیش‌نویس و در انتظار ناظر / تأیید نهایی و صادرشده',
            value: `${toPersianDigits(draftOrWaitCount)} / ${toPersianDigits(supervisorApprovedOrIssuedCount)}`,
          },
          ...(legacyStmts.length > 0
            ? [
                {
                  label: 'سوابق بایگانی قدیمی صورت‌وضعیت‌ها',
                  value: `${toPersianDigits(legacyStmts.length)} فقره`,
                },
              ]
            : []),
        ],
        headers: [
          'کد پروژه',
          'نام پروژه',
          'شماره / نوع',
          'تاریخ صورت‌وضعیت',
          'مبلغ دوره (ریال)',
          'جمع تجمعی (ریال)',
          'ناظر / مرجع بررسی',
          'وضعیت',
        ],
        rows,
      };
    }

    if (reportType === 'proposals') {
      const totalEstimated = store.proposals.reduce((s, p) => s + (p.estimatedAmount || 0), 0);
      const itemizedCount = store.proposals.filter((p) => (p.estimateItems?.length ?? 0) > 0).length;
      const imageCount = store.proposals.reduce((s, p) => s + (p.images?.length ?? 0), 0);
      return {
        ...base,
        title: 'گزارش جامع پیشنهاد بودجه سال آینده',
        summaryRows: [
          { label: 'تعداد پرونده‌های پیشنهادی', value: toPersianDigits(store.proposals.length) },
          { label: 'جمع برآورد اعتبار پیشنهادی (ریال)', value: formatAmount(totalEstimated) },
          { label: 'دارای جزئیات برآورد', value: `${toPersianDigits(itemizedCount)} مورد` },
          { label: 'مستندات تصویری پیوست', value: `${toPersianDigits(imageCount)} تصویر` },
        ],
        headers: [
          'کد پروژه',
          'سال',
          'عنوان پیشنهاد',
          'محل / حوزه',
          'شروع تا پایان',
          'مبنای برآورد',
          'اولویت / وضعیت',
          'برآورد مبلغ (ریال)',
        ],
        rows: store.proposals.map((pr) => [
          pr.projectCode || '—',
          pr.fiscalYear,
          pr.title,
          [pr.location, pr.department].filter(Boolean).join(' · ') || '—',
          pr.startDate || pr.endDate
            ? `${pr.startDate ? formatJalaliDate(pr.startDate) : '؟'} تا ${pr.endDate ? formatJalaliDate(pr.endDate) : '؟'}`
            : '—',
          pr.estimateBasis
            ? `${pr.estimateBasis}${pr.estimateItems?.length ? ` (${toPersianDigits(pr.estimateItems.length)} ردیف)` : ''}`
            : 'برآورد کارشناسی',
          `${pr.priority} · ${pr.proposalStatus ?? 'پیش‌نویس'}`,
          formatAmount(pr.estimatedAmount),
        ]),
      };
    }

    if (reportType === 'actions') {
      const overdueCount = store.actions.filter(
        (a) => a.status === 'عقب‌افتاده' || isOverdue(a.dueDate, a.status)
      ).length;
      const doneCount = store.actions.filter((a) => a.status === 'تکمیل‌شده').length;
      return {
        ...base,
        title: 'گزارش اقدامات و پیگیری‌های دفتر فنی',
        summaryRows: [
          { label: 'تعداد کل اقدامات', value: toPersianDigits(store.actions.length) },
          { label: 'تکمیل‌شده', value: toPersianDigits(doneCount) },
          { label: 'اقدامات عقب‌افتاده', value: toPersianDigits(overdueCount) },
        ],
        headers: ['عنوان اقدام', 'پروژه مرتبط', 'اولویت', 'وضعیت', 'مهلت', 'نتیجه پیگیری'],
        rows: store.actions.map((a) => [
          a.title,
          a.projectId ? projectMap.get(a.projectId)?.title ?? '—' : 'عمومی',
          a.priority,
          a.status,
          formatJalaliDate(a.dueDate),
          a.followUpResult || '—',
        ]),
      };
    }

    if (reportType === 'documents') {
      return {
        ...base,
        title: 'گزارش اسناد، مکاتبات و صورتجلسات دفتر فنی',
        summaryRows: [
          { label: 'تعداد کل اسناد', value: toPersianDigits(store.documents.length) },
          { label: 'تعداد پیوست‌های محلی', value: toPersianDigits(store.attachments.length) },
        ],
        headers: [
          'نوع سند',
          'شماره',
          'تاریخ',
          'موضوع',
          'فرستنده / گیرنده / طرف سند',
          'پروژه مرتبط',
          'کد بودجه',
          'وضعیت',
        ],
        rows: store.documents.map((d) => {
          const role =
            d.partyRole ||
            (d.category === 'نامه وارده'
              ? 'فرستنده'
              : d.category === 'نامه صادره'
                ? 'گیرنده'
                : 'طرف سند');
          const proj = d.projectId ? projectMap.get(d.projectId) : undefined;
          const bud = d.projectId ? store.budgets.find((b) => b.projectId === d.projectId) : undefined;
          return [
            d.category,
            d.documentNumber || '—',
            formatJalaliDate(d.date),
            d.subject,
            d.senderOrReceiver ? `${role}: ${d.senderOrReceiver}` : '—',
            proj?.title ?? 'عمومی',
            d.budgetCode || bud?.budgetCode || proj?.budgetCode || '—',
            d.status,
          ];
        }),
      };
    }

    // Single-project customizable comprehensive dossier report
    const proj = selectedProject;
    if (!proj) {
      return {
        ...base,
        title: 'گزارش تکمیلی و تفصیلی پروژه',
        headers: ['شرح', 'مقدار'],
        rows: [],
      };
    }

    const bud = store.budgets.find((b) => b.projectId === proj.id);
    const projTech = techMetricsByProject[proj.id];
    const projLedgerCost = ledgersByProject[proj.id] ?? createEmptyCostControlLedger(proj.id);
    const approvedWork = projTech?.actualApprovedWorkRial ?? 0;

    const summaryRows: Array<{ label: string; value: string }> = [];
    if (singleSections.includeBasicIdentity) {
      summaryRows.push(
        { label: 'کد و عنوان پروژه', value: `${proj.code} — ${proj.title}` },
        {
          label: 'نوع، محل اجرا و واحد متولی',
          value: `${proj.type} · ${proj.location || '—'} · ${proj.responsibleDepartment || '—'}`,
        }
      );
    }
    if (singleSections.includeContractInfo) {
      summaryRows.push(
        {
          label: 'پیمانکار و شماره قرارداد',
          value: `${proj.contractor || '—'} (${proj.contractNumber || '—'})`,
        },
        {
          label: 'مبلغ قرارداد اصلاح‌شده (ریال)',
          value: formatAmount(calculateContractSummary(proj).modifiedContractAmount),
        },
        {
          label: 'مدت قرارداد',
          value: proj.contractDuration || '—',
        }
      );
    }
    if (singleSections.includeBudget) {
      summaryRows.push(
        {
          label: 'اعتبار مصوب / تخصیصی (ریال)',
          value: `${formatAmount(bud?.approvedCredit)} / ${formatAmount(bud?.allocatedCredit)}`,
        },
        {
          label: 'تأمین اعتبار / تعهد دستورکارها / کارکرد تأییدشده فنی (ریال)',
          value: `${formatAmount(bud?.fundedCredit)} / ${formatAmount(projTech?.workOrderCommitmentRial ?? 0)} / ${formatAmount(approvedWork)}`,
        },
        {
          label: 'مانده اعتبار پروژه (ریال)',
          value: formatAmount(projTech?.remainingBudgetRial ?? 0),
        }
      );
    }
    summaryRows.push({
      label: 'وضعیت و پیشرفت فیزیکی',
      value: `${proj.status} — ${toPersianDigits(proj.physicalProgress)} درصد`,
    });

    const rows: string[][] = [];
    if (singleSections.includeStages) {
      proj.stages
        .filter((s) => s.enabled)
        .forEach((s, idx) => {
          rows.push([
            `مرحله ${toPersianDigits(idx + 1)}`,
            s.title,
            s.status,
            s.completedDate ? formatJalaliDate(s.completedDate) : '—',
            s.notes || '—',
          ]);
        });
    }
    if (singleSections.includeActions) {
      selectedProjectActions.forEach((act) => {
        rows.push([
          'اقدام و پیگیری',
          act.title,
          `${act.status} (${act.priority})`,
          formatJalaliDate(act.dueDate),
          act.followUpResult || act.notes || '—',
        ]);
      });
    }
    if (singleSections.includePayments) {
      (projLedgerCost.projectStatements ?? [])
        .filter((st) => st && st.status !== 'لغوشده')
        .forEach((st) => {
          const stDate = st.issuanceMetadata?.issuedDate || st.periodEnd || st.createdAt;
          rows.push([
            'صورت‌وضعیت یکپارچه',
            `${toPersianDigits(st.statementNumber)} — دوره: ${formatRial(st.currentPeriodAmountRial)}`,
            `${st.status} (تجمعی: ${formatRial(st.cumulativeAmountRial)})`,
            formatJalaliDate(stDate),
            st.supervisorName ? `ناظر: ${st.supervisorName}` : st.periodLabel || '—',
          ]);
        });
      (projLedgerCost.executionReports ?? [])
        .filter((r) => r && r.status === 'تأیید فنی')
        .forEach((r) => {
          const amt = Number(r.quantity || 0) * Number(r.unitCost || 0);
          rows.push([
            'کارکرد تأییدشده فنی',
            `${r.description || r.reportNumber} — ${formatRial(amt)}`,
            `${toPersianDigits(r.quantity)} ${r.unit || ''}`,
            formatJalaliDate(r.reportDate),
            r.supervisorNote || 'تأیید فنی دفتر فنی',
          ]);
        });
    }
    if (singleSections.includeDocuments) {
      store.progressStatements
        .filter((st) => st.projectId === proj.id)
        .forEach((st) => {
          const calc = calculateStatementFinancials(st);
          rows.push([
            'رسیدگی صورت‌وضعیت',
            `شماره ${toPersianDigits(st.statementNumber)} (${st.statementType}) — خالص: ${formatRial(calc.netPayableAmount)}`,
            `${st.status} (${st.technicalReviewResult})`,
            formatJalaliDate(st.receiptDate),
            `تجمعی: ${formatRial(calc.cumulativeAmount)}`,
          ]);
        });
      selectedProjectDocuments.forEach((doc) => {
        rows.push([
          doc.category,
          doc.subject,
          doc.status,
          formatJalaliDate(doc.date),
          `${doc.documentNumber || 'بدون شماره'} — ${doc.senderOrReceiver || '—'}`,
        ]);
      });
    }
    if (singleSections.includeImagesAndAttachments) {
      if (selectedProjectImage) {
        rows.push([
          'تصویر اختصاصی پروژه',
          'تصویر ثبت‌شده در پرونده پروژه',
          'ثبت‌شده در پرونده',
          formatJalaliDate(selectedProjectImage.updatedAt),
          'متصل به همین پروژه',
        ]);
      }
      selectedProjectAttachments.forEach((att) => {
        rows.push([
          'پیوست محلی',
          att.fileName,
          att.mimeType,
          formatJalaliDate(att.createdAt),
          'ذخیره‌شده در IndexedDB',
        ]);
      });
    }

    return {
      ...base,
      title: `گزارش تکمیلی و تفصیلی پروژه: ${proj.title}`,
      summaryRows,
      headers: ['بخش', 'عنوان / شرح', 'وضعیت / مقدار', 'تاریخ', 'توضیحات'],
      rows,
      notes: proj.description,
    };
  }, [
    reportType,
    reportNumber,
    effectiveLetterhead,
    signatures,
    store.projects,
    store.budgets,
    store.proposals,
    store.actions,
    store.documents,
    store.progressStatements,
    store.attachments,
    projectMap,
    selectedProject,
    selectedProjectImage,
    selectedProjectActions,
    selectedProjectDocuments,
    selectedProjectAttachments,
    singleSections,
    ledgersByProject,
    techMetricsByProject,
    technicalOfficeTotals,
    allActiveGeneratedStatements,
  ]);

  // Narrative paragraphs generated from real IndexedDB data (Mode 1: گزارش متنی)
  const narrativeParagraphs = useMemo<string[]>(() => {
    if (reportType === 'projects') {
      const total = store.projects.length;
      const inProg = store.projects.filter((p) => p.status === 'در حال اجرا').length;
      const issue = store.projects.filter((p) => p.status === 'دارای مشکل').length;
      const done = store.projects.filter((p) => p.status === 'تکمیل‌شده').length;
      const totalAmt = globalLedger.totalContractModifiedAmount;
      return [
        `در حال حاضر تعداد ${toPersianDigits(total)} پرونده پروژه در پایگاه داده محلی دفتر فنی اداره گلزار شهدا ثبت شده است که از این میان ${toPersianDigits(inProg)} پروژه در حال اجرا، ${toPersianDigits(issue)} پروژه دارای مشکل و ${toPersianDigits(done)} پروژه تکمیل‌شده هستند.`,
        `جمع کل مبلغ قراردادهای اصلاح‌شده برابر با ${formatRial(totalAmt)} است. جزئیات پیشرفت فیزیکی و پیمانکار هر پروژه در نمای جدولی و خروجی‌های Word و Excel قابل ارائه است.`,
      ];
    }
    if (reportType === 'budget') {
      const approved = technicalOfficeTotals.totalApprovedBudget;
      const funded = technicalOfficeTotals.totalFundedBudget;
      const approvedWork = technicalOfficeTotals.totalApprovedWork;
      const baseBudget = funded > 0 ? funded : approved;
      const pct = baseBudget > 0 ? Math.round((approvedWork / baseBudget) * 100) : 0;
      return [
        `مجموع اعتبار مصوب پروژه‌های ثبت‌شده معادل ${formatRial(approved)}، مجموع تأمین اعتبار معادل ${formatRial(funded)} و تعهد دستورکارها معادل ${formatRial(technicalOfficeTotals.totalCommitment)} است.`,
        `تا تاریخ تهیه این گزارش، مجموع کارکردهای تأییدشده فنی معادل ${formatRial(approvedWork)} (${toPersianDigits(pct)} درصد اعتبار مبنا)، جمع صورت‌وضعیت‌های تأیید/صادرشده ${formatRial(technicalOfficeTotals.totalSupervisorReadyStatements)} و مانده اعتبار پروژه‌ها برابر با ${formatRial(technicalOfficeTotals.totalRemaining)} محاسبه شده است.`,
      ];
    }
    if (reportType === 'statements') {
      const genStmts = allActiveGeneratedStatements;
      const approvedCount = genStmts.filter(
        (st) =>
          st.status === 'تأیید نهایی ناظر' || st.status === 'صادرشده' || st.status === 'ارسال‌شده'
      ).length;
      const waitingCount = genStmts.filter(
        (st) => st.status === 'پیش‌نویس' || st.status === 'آماده بررسی و تأیید ناظر'
      ).length;
      return [
        `در مجموع تعداد ${toPersianDigits(genStmts.length)} فقره صورت‌وضعیت یکپارچه فعال ثبت شده است که جمع مبالغ تأییدشده ناظر و صادرشده معادل ${formatRial(technicalOfficeTotals.totalSupervisorReadyStatements)} و جمع صورت‌وضعیت‌های پیش‌نویس و در انتظار تأیید معادل ${formatRial(technicalOfficeTotals.totalDraftOrReviewStatements)} است.`,
        `از این تعداد، ${toPersianDigits(approvedCount)} فقره دارای تأیید نهایی ناظر/صادرشده و ${toPersianDigits(waitingCount)} فقره در وضعیت پیش‌نویس یا آماده بررسی ناظر است${store.progressStatements.length > 0 ? ` (به‌همراه ${toPersianDigits(store.progressStatements.length)} فقره سابقه بایگانی قدیمی)` : ''}.`,
      ];
    }
    if (reportType === 'proposals') {
      const sum = store.proposals.reduce((s, p) => s + (p.estimatedAmount || 0), 0);
      const itemizedCount = store.proposals.filter((p) => (p.estimateItems?.length ?? 0) > 0).length;
      const imgCount = store.proposals.reduce((s, p) => s + (p.images?.length ?? 0), 0);
      return [
        `تعداد ${toPersianDigits(store.proposals.length)} پرونده پیشنهاد بودجه برای سال مالی آتی با جمع برآورد مالی ${formatRial(sum)} در دفتر فنی ثبت و اولویت‌بندی شده است.`,
        `از این میان ${toPersianDigits(itemizedCount)} پیشنهاد دارای ریز ردیف‌های برآورد مالی بوده و در مجموع ${toPersianDigits(imgCount)} مستند تصویری جهت بررسی و تصویب پیوست گردیده است.`,
      ];
    }
    if (reportType === 'actions') {
      const overdue = store.actions.filter(
        (a) => a.status === 'عقب‌افتاده' || isOverdue(a.dueDate, a.status)
      ).length;
      const urgent = store.actions.filter((a) => a.priority === 'فوری').length;
      return [
        `در مجموع ${toPersianDigits(store.actions.length)} اقدام و پیگیری اداری-فنی ثبت شده است که ${toPersianDigits(urgent)} مورد دارای اولویت فوری و ${toPersianDigits(overdue)} مورد عقب‌افتاده از مهلت مقرر است.`,
      ];
    }
    if (reportType === 'documents') {
      return [
        `در بایگانی محلی اسناد و مکاتبات، تعداد ${toPersianDigits(store.documents.length)} سند/مکاتبه و ${toPersianDigits(store.attachments.length)} فایل پیوست نگهداری می‌شود.`,
      ];
    }
    if (!selectedProject) return ['پروژه‌ای برای تهیه گزارش تفصیلی انتخاب نشده است.'];
    const bud = store.budgets.find((b) => b.projectId === selectedProject.id);
    const projTech = techMetricsByProject[selectedProject.id];
    const approvedWork = projTech?.actualApprovedWorkRial ?? 0;
    const completedStages = selectedProject.stages.filter(
      (s) => s.enabled && s.status === 'انجام‌شده'
    ).length;
    const totalStages = selectedProject.stages.filter((s) => s.enabled).length;
    return [
      `پرونده پروژه «${selectedProject.title}» با کد ${selectedProject.code} (نوع: ${selectedProject.type}) در محل «${selectedProject.location || 'ثبت‌نشده'}» به متولی‌گری «${selectedProject.responsibleDepartment || 'دفتر فنی'}» و پیمانکاری «${selectedProject.contractor || 'ثبت‌نشده'}» تعریف شده است.`,
      `وضعیت فعلی پروژه «${selectedProject.status}» با پیشرفت فیزیکی ${toPersianDigits(selectedProject.physicalProgress)} درصد است و از ${toPersianDigits(totalStages)} مرحله اجرایی فعال، تعداد ${toPersianDigits(completedStages)} مرحله تکمیل گردیده است.`,
      `اعتبار مصوب این پروژه ${formatRial(bud?.approvedCredit)}، تأمین اعتبار ${formatRial(bud?.fundedCredit)}، تعهد دستورکارها ${formatRial(projTech?.workOrderCommitmentRial ?? 0)}، کارکرد تأییدشده فنی ${formatRial(approvedWork)} و مانده اعتبار پروژه ${formatRial(projTech?.remainingBudgetRial ?? 0)} است. تعداد ${toPersianDigits(selectedProjectActions.length)} اقدام پیگیری و ${toPersianDigits(selectedProjectDocuments.length)} سند و مکاتبه به این پرونده متصل شده است.`,
    ];
  }, [
    reportType,
    store.projects,
    store.budgets,
    store.proposals,
    store.actions,
    store.documents,
    store.progressStatements,
    store.attachments,
    selectedProject,
    selectedProjectActions,
    selectedProjectDocuments,
    techMetricsByProject,
    technicalOfficeTotals,
    allActiveGeneratedStatements,
  ]);

  // Chart data derived directly from IndexedDB (Mode 3: گزارش نموداری)
  const donutSegments = useMemo(
    () =>
      ORDERED_STATUSES.map((status) => ({
        status,
        count: store.projects.filter((p) => p.status === status).length,
        color: STATUS_COLORS[status],
      })),
    [store.projects]
  );

  const barChartItems = useMemo<
    Array<{ label: string; value: number; display: string; pct: number; color?: string }>
  >(() => {
    if (reportType === 'projects') {
      return store.projects.map((p) => ({
        label: `${p.code} — ${p.title}`,
        value: p.physicalProgress,
        display: `${toPersianDigits(p.physicalProgress)}٪`,
        pct: Math.max(0, Math.min(100, p.physicalProgress)),
        color: STATUS_COLORS[p.status],
      }));
    }
    if (reportType === 'budget') {
      const maxVal = Math.max(
        1,
        ...store.budgets.map((b) => Math.max(b.approvedCredit || 0, b.fundedCredit || 0))
      );
      return store.projects.map((p) => {
        const b = store.budgets.find((x) => x.projectId === p.id);
        const approvedWork = techMetricsByProject[p.id]?.actualApprovedWorkRial ?? 0;
        const approved = b?.approvedCredit || 0;
        return {
          label: `${p.code} — ${p.title}`,
          value: approvedWork,
          display: `${formatAmount(approvedWork)} از ${formatAmount(approved)}`,
          pct: Math.round((approvedWork / maxVal) * 100),
        };
      });
    }
    if (reportType === 'statements') {
      const statuses = [
        'پیش‌نویس',
        'آماده بررسی و تأیید ناظر',
        'تأیید نهایی ناظر',
        'صادرشده',
        'ارسال‌شده',
      ];
      const total = Math.max(1, allActiveGeneratedStatements.length);
      return statuses.map((st) => {
        const c = allActiveGeneratedStatements.filter((item) => item.status === st).length;
        return {
          label: st,
          value: c,
          display: `${toPersianDigits(c)} فقره`,
          pct: Math.round((c / total) * 100),
        };
      });
    }
    if (reportType === 'proposals') {
      const maxVal = Math.max(1, ...store.proposals.map((pr) => pr.estimatedAmount || 0));
      return store.proposals.map((pr) => ({
        label: pr.title,
        value: pr.estimatedAmount,
        display: formatAmount(pr.estimatedAmount),
        pct: Math.round((pr.estimatedAmount / maxVal) * 100),
      }));
    }
    if (reportType === 'actions') {
      const statuses = ['در انتظار', 'در حال پیگیری', 'تکمیل‌شده', 'عقب‌افتاده', 'لغوشده'];
      const total = Math.max(1, store.actions.length);
      return statuses.map((st) => {
        const c = store.actions.filter((a) => a.status === st).length;
        return {
          label: st,
          value: c,
          display: `${toPersianDigits(c)} مورد`,
          pct: Math.round((c / total) * 100),
        };
      });
    }
    if (reportType === 'documents') {
      const cats = Array.from(new Set(store.documents.map((d) => d.category)));
      const total = Math.max(1, store.documents.length);
      return cats.map((cat) => {
        const c = store.documents.filter((d) => d.category === cat).length;
        return {
          label: cat,
          value: c,
          display: `${toPersianDigits(c)} سند`,
          pct: Math.round((c / total) * 100),
        };
      });
    }
    // Single project stages & financial progress
    if (!selectedProject) return [];
    const enabled = selectedProject.stages.filter((s) => s.enabled);
    const done = enabled.filter((s) => s.status === 'انجام‌شده').length;
    const inProg = enabled.filter((s) => s.status === 'در حال انجام').length;
    const pending = enabled.filter((s) => s.status === 'انجام‌نشده').length;
    const bud = store.budgets.find((b) => b.projectId === selectedProject.id);
    const approvedWork = techMetricsByProject[selectedProject.id]?.actualApprovedWorkRial ?? 0;
    const financialPct =
      bud && bud.approvedCredit > 0 ? Math.min(100, Math.round((approvedWork / bud.approvedCredit) * 100)) : 0;

    return [
      {
        label: 'پیشرفت فیزیکی کل پروژه',
        value: selectedProject.physicalProgress,
        display: `${toPersianDigits(selectedProject.physicalProgress)}٪`,
        pct: selectedProject.physicalProgress,
      },
      {
        label: 'جذب اعتبار مصوب (کارکرد تأییدشده فنی)',
        value: financialPct,
        display: `${toPersianDigits(financialPct)}٪ (${formatRial(approvedWork)})`,
        pct: financialPct,
      },
      {
        label: 'مراحل اجرایی انجام‌شده',
        value: done,
        display: `${toPersianDigits(done)} از ${toPersianDigits(enabled.length)}`,
        pct: enabled.length > 0 ? Math.round((done / enabled.length) * 100) : 0,
      },
      {
        label: 'مراحل در حال انجام / انجام‌نشده',
        value: inProg + pending,
        display: `${toPersianDigits(inProg)} جاری · ${toPersianDigits(pending)} باقی‌مانده`,
        pct: enabled.length > 0 ? Math.round(((inProg + pending) / enabled.length) * 100) : 0,
      },
    ];
  }, [
    reportType,
    store.projects,
    store.budgets,
    store.proposals,
    store.actions,
    store.documents,
    store.progressStatements,
    selectedProject,
    globalLedger,
  ]);

  const reportOutcomeToNotice = (label: string, outcome: SaveFileOutcome) => {
    if (outcome.cancelled) return;
    if (!outcome.ok) {
      setExportNotice({
        kind: 'error',
        title: `خطا در ذخیره فایل ${label}`,
        detail: outcome.error || `ذخیره فایل ${label} ناموفق بود.`,
      });
      return;
    }
    if (outcome.method === 'electron-disk' && outcome.savedPath) {
      setExportNotice({
        kind: 'success',
        title: `خروجی ${label} ذخیره شد`,
        detail: `فایل در مسیر زیر ذخیره شد: ${outcome.savedPath}`,
        savedPath: outcome.savedPath,
        canOpenDesktop: true,
      });
      return;
    }
    if (outcome.method === 'android-native') {
      setExportNotice({
        kind: 'success',
        title: `خروجی ${label} روی گوشی ذخیره شد`,
        detail: outcome.savedPath
          ? `فایل در ${outcome.savedPath} ذخیره و پنجره اشتراک‌گذاری اندروید باز شد.`
          : `فایل ${outcome.filename} برای باز کردن/اشتراک‌گذاری روی اندروید آماده شد.`,
      });
      return;
    }
    setExportNotice({
      kind: 'success',
      title: `خروجی ${label} آماده شد`,
      detail: `فایل ${label} (${outcome.filename}) با موفقیت روی دستگاه بارگیری شد.`,
    });
  };

  const effectiveExportPayload = useMemo<ExportTablePayload>(
    () => ({
      ...reportPayload,
      narrativeParagraphs:
        displayMode === 'narrative'
          ? reportPayload.narrativeParagraphs && reportPayload.narrativeParagraphs.length > 0
            ? reportPayload.narrativeParagraphs
            : narrativeParagraphs
          : reportPayload.narrativeParagraphs,
    }),
    [displayMode, narrativeParagraphs, reportPayload]
  );

  const handleExport = async (format: 'word' | 'excel' | 'pdf' | 'pdf-file' | 'json') => {
    const slug = `report-${reportType}-${todayJalaliFileStamp()}`;
    try {
      if (format === 'word') {
        const outcome = await exportToWordDocx(effectiveExportPayload, slug);
        reportOutcomeToNotice('Word', outcome);
      } else if (format === 'excel') {
        const outcome = await exportToExcelXlsx(effectiveExportPayload, slug);
        reportOutcomeToNotice('Excel', outcome);
      } else if (format === 'pdf-file') {
        const outcome = await exportToPdfFile(effectiveExportPayload, slug);
        reportOutcomeToNotice('PDF', outcome);
      } else if (format === 'pdf') {
        setPreviewHighlightFormat('pdf');
        setPrintPreviewOpen(true);
      } else {
        const outcome = await exportToJson(effectiveExportPayload, slug);
        reportOutcomeToNotice('JSON', outcome);
      }
    } catch (err) {
      setExportNotice({
        kind: 'error',
        title: 'خطا در تولید فایل خروجی',
        detail: err instanceof Error ? err.message : 'عملیات تولید خروجی با خطا مواجه شد.',
      });
    }
  };

  const handleLandscapePrint = async () => {
    if (detectRuntimePlatform() === 'android') {
      const outcome = await downloadPrintableReportHtml(
        effectiveExportPayload,
        `report-${reportType}-landscape-${todayJalaliFileStamp()}`,
        { orientation: 'landscape' }
      );
      reportOutcomeToNotice('چاپ افقی', outcome);
      return;
    }

    await exportToPdfPrint(effectiveExportPayload, { orientation: 'landscape' });
  };

  const handleTriggerVisiblePrint = async () => {
    if (detectRuntimePlatform() === 'android') {
      const outcome = await downloadPrintableReportHtml(
        effectiveExportPayload,
        `report-${reportType}-${todayJalaliFileStamp()}`
      );
      reportOutcomeToNotice('نسخه قابل چاپ', outcome);
      return;
    }
    const win = printIframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
    } else {
      window.print();
    }
  };

  const printableHtml = useMemo(
    () => (printPreviewOpen ? buildPrintableReportHtml(effectiveExportPayload) : ''),
    [printPreviewOpen, effectiveExportPayload]
  );

  const toggleSingleSection = (key: keyof SingleProjectReportSections) => {
    setSingleSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activeCard = REPORT_CARDS.find((c) => c.key === reportType) ?? REPORT_CARDS[0];
  const ActiveCardIcon = activeCard.icon;

  const cardCounts: Record<ReportType, string> = {
    projects: `${toPersianDigits(store.projects.length)} پروژه`,
    budget: `${toPersianDigits(store.budgets.length)} ردیف`,
    statements: `${toPersianDigits(allActiveGeneratedStatements.length || store.progressStatements.length)} فقره`,
    proposals: `${toPersianDigits(store.proposals.length)} پیشنهاد`,
    actions: `${toPersianDigits(store.actions.length)} اقدام`,
    documents: `${toPersianDigits(store.documents.length)} سند`,
    'office-activity': `${toPersianDigits(store.documents.length + store.actions.length)} فعالیت`,
    'single-project': selectedProject ? selectedProject.code : 'تک‌پروژه',
  };

  const displayModeOptions: Array<{
    key: ReportDisplayMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'table', label: 'جدولی', icon: TableIcon },
    { key: 'narrative', label: 'متنی', icon: AlignRight },
    { key: 'chart', label: 'نموداری', icon: BarChart3 },
  ];

  const activeDisplayModeLabel =
    displayModeOptions.find((m) => m.key === displayMode)?.label ?? 'جدولی';

  const exportMenuItems: UnifiedExportMenuItem[] = [
    {
      id: 'word',
      label: 'خروجی Word (.docx)',
      description: 'فایل قابل ویرایش (.docx) با سربرگ رسمی',
      icon: <Download className="h-3.5 w-3.5" />,
      tone: 'primary',
      onClick: () => void handleExport('word'),
    },
    {
      id: 'excel',
      label: 'خروجی Excel (.xlsx)',
      description: 'فایل صفحه‌گسترده (.xlsx) برای تحلیل و بایگانی',
      icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
      tone: 'success',
      onClick: () => void handleExport('excel'),
    },
    {
      id: 'pdf-file',
      label: 'خروجی PDF (.pdf)',
      description: 'مشاهده پیش‌نمایش A4 و سپس ذخیره یا چاپ فایل PDF رسمی',
      icon: <FileDown className="h-3.5 w-3.5" />,
      tone: 'primary',
      onClick: () => void handleExport('pdf'),
    },
    {
      id: 'landscape-print',
      label: 'چاپ مستقیم (A4 افقی)',
      description: 'چاپ مستقیم گزارش در قالب افقی منظم',
      icon: <Printer className="h-3.5 w-3.5" />,
      onClick: () => void handleLandscapePrint(),
    },
    {
      id: 'json',
      label: 'خروجی JSON',
      description: 'داده ساختاریافته برای پشتیبان‌گیری فنی',
      icon: <FileJson className="h-3.5 w-3.5" />,
      onClick: () => void handleExport('json'),
    },
  ];

  return (
    <div className="animate-page-in mx-auto max-w-[1320px] space-y-4 px-3.5 py-4 sm:px-6">
      {/* 1. Compact Report Selector */}
      <section
        aria-label="انتخاب نوع گزارش"
        className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-bold text-[#1D3250]">مرکز گزارش‌گیری دفتر فنی</h1>
            <span className="rounded-lg border border-[#E6E0D4] bg-[#F5F2EB] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[#526071]">
              {toPersianDigits(REPORT_CARDS.length)} گزارش
            </span>
          </div>
          {onOpenHelp && <SectionHelpLink sectionId="reports" onOpenHelp={onOpenHelp} />}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex-1 min-w-0">
            <label htmlFor="report-type-selector" className="sr-only">
              انتخاب گزارش مورد نظر
            </label>
            <select
              id="report-type-selector"
              value={reportType}
              onChange={(e) => handleSelectReportType(e.target.value as ReportType, false)}
              className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3.5 text-xs sm:text-sm font-semibold text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none cursor-pointer"
            >
              {REPORT_CARDS.map((card) => (
                <option key={card.key} value={card.key}>
                  {card.title} ({cardCounts[card.key]})
                </option>
              ))}
            </select>
          </div>

          {reportType === 'single-project' && (
            <div className="sm:w-72 shrink-0">
              <label htmlFor="single-project-selector" className="sr-only">
                انتخاب پروژه
              </label>
              <select
                id="single-project-selector"
                value={selectedProject?.id ?? ''}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                aria-label="انتخاب پروژه"
                className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#263448] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none cursor-pointer"
              >
                {store.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {reportType === 'office-activity' && (
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3.5 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="h-3.5 w-3.5 shrink-0" />
              <span>تنظیمات سربرگ</span>
            </button>
          )}
        </div>
      </section>

      {/* 2. Active Report Workspace (Opens directly inline upon selecting any report) */}
      <div ref={reportWorkspaceRef} className="scroll-mt-20 space-y-4">
        {reportType === 'office-activity' ? (
          <OfficeActivityReportPanel
            store={store}
            letterhead={effectiveLetterhead}
            reportNumber={reportNumber}
          />
        ) : (
          <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-6 space-y-4">
            {/* Compact Report Header & Inline Controls */}
            <div className="flex flex-col gap-3 border-b border-[#EFECE4] pb-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3 min-w-0">
                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E6E0D4] bg-[#FAF8F3] text-[#243B5A]">
                  <ActiveCardIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-[#1D3250]">{activeCard.title}</h2>
                    <span className="rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#243B5A]">
                      {cardCounts[reportType]}
                    </span>
                    {store.hasSampleData && (
                      <span className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] px-2 py-0.5 text-[11px] text-[#788290]">
                        شامل داده‌های نمونه آزمایشی
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#667282] tabular-nums">
                    <span>قالب نمایش: {activeDisplayModeLabel}</span>
                    <span>·</span>
                    <span>شماره گزارش: {reportNumber}</span>
                    <span>·</span>
                    <span>امضاکنندگان: {toPersianDigits(signatures.length)} ردیف</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center gap-1 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-1">
                  {displayModeOptions.map((mode) => {
                    const Icon = mode.icon;
                    return (
                      <button
                        key={mode.key}
                        type="button"
                        onClick={() => handleSelectDisplayMode(mode.key)}
                        className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          displayMode === mode.key
                            ? 'bg-[#243B5A] text-[#FAF8F3]'
                            : 'text-[#263448] hover:bg-[#E5EBF2]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{mode.label}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setPreviewHighlightFormat('all');
                    setPrintPreviewOpen(true);
                  }}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5 shrink-0" />
                  <span>پیش‌نمایش</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(true)}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-3 text-xs font-medium text-[#1D3250] hover:border-[#243B5A] hover:bg-[#FAF8F3] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Settings2 className="h-3.5 w-3.5 shrink-0" />
                  <span>تنظیمات گزارش</span>
                </button>

                <UnifiedReportExportMenu
                  label="خروجی گزارش"
                  items={exportMenuItems}
                  size="sm"
                  variant="secondary"
                  align="left"
                  menuTitle={`خروجی — ${activeCard.title}`}
                />
              </div>
            </div>

            {/* Official Report Sheet Displayed Directly Inline */}
            <div className="rounded-xl border border-[#E8E5DE] bg-[#FFFFFF] p-4 sm:p-5 space-y-5">
              {(effectiveLetterhead.organizationName ||
                effectiveLetterhead.unitName ||
                effectiveLetterhead.showDateAndNumber) && (
                <div className="border-b border-[#E2DDD2] pb-4 text-center">
                  {effectiveLetterhead.organizationName && (
                    <div className="text-base font-semibold text-[#243B5A]">
                      {effectiveLetterhead.organizationName}
                    </div>
                  )}
                  {effectiveLetterhead.unitName && (
                    <div className="text-sm text-[#354F73]">{effectiveLetterhead.unitName}</div>
                  )}
                  {effectiveLetterhead.subtitle && (
                    <div className="mt-0.5 text-xs text-[#788290]">
                      {effectiveLetterhead.subtitle}
                    </div>
                  )}
                  {effectiveLetterhead.showDateAndNumber && (
                    <div className="mt-3 flex justify-between text-xs tabular-nums text-[#788290]">
                      <span>تاریخ: {formatJalaliDate(todayIsoDate())}</span>
                      <span>شماره: {reportNumber}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#243B5A]">{reportPayload.title}</h3>
              </div>

              {/* Dedicated Project Image inside Single-Project Report */}
              {reportType === 'single-project' &&
                selectedProject &&
                singleSections.includeImagesAndAttachments && (
                  <div className="flex flex-col gap-3 rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3.5 sm:flex-row sm:items-center">
                    <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] sm:w-44">
                      <img
                        src={
                          selectedProjectImage
                            ? selectedProjectImage.dataUrl
                            : getNeutralProjectImage(selectedProject.id)
                        }
                        alt={
                          selectedProjectImage
                            ? selectedProject.title
                            : `تصویر پیش‌فرض گلزار — ${selectedProject.title}`
                        }
                        className="h-full w-full object-cover"
                      />
                      {!selectedProjectImage && (
                        <div className="absolute inset-x-0 bottom-0 bg-[#1D3250]/75 px-2 py-1 text-[10px] text-[#FAF8F3] flex items-center gap-1">
                          <ImageIcon className="h-3 w-3 shrink-0" />
                          <span>تصویر پیش‌فرض گلزار</span>
                        </div>
                      )}
                    </div>
                    <div className="text-xs leading-6 text-[#5B6573]">
                      <div className="font-semibold text-[#243B5A]">
                        تصویر و پیوست‌های پرونده «{selectedProject.title}»
                      </div>
                      <div>
                        تصویر اختصاصی:{' '}
                        {selectedProjectImage
                          ? 'ثبت شده در پرونده پروژه'
                          : 'ثبت نشده (تصویر پیش‌فرض گلزار نمایش داده می‌شود)'}
                      </div>
                      <div>
                        تعداد پیوست‌های فایل محلی:{' '}
                        {toPersianDigits(selectedProjectAttachments.length)} فایل
                      </div>
                    </div>
                  </div>
                )}

              {/* Summary KPI Strip */}
              {reportPayload.summaryRows && reportPayload.summaryRows.length > 0 && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {reportPayload.summaryRows.map((s) => (
                    <div
                      key={s.label}
                      className="rounded-lg border border-[#E8E5DE] bg-[#F2EEE6]/70 px-3.5 py-2.5"
                    >
                      <div className="text-[11px] text-[#5B6573]">{s.label}</div>
                      <div className="mt-0.5 text-xs font-semibold tabular-nums text-[#243B5A]">
                        {s.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Display Mode 1: Narrative Report */}
              {displayMode === 'narrative' && (
                <div className="space-y-3 rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-5 text-sm leading-8 text-[#263448]">
                  {narrativeParagraphs.map((para, idx) => (
                    <p key={idx}>{para}</p>
                  ))}
                  {reportPayload.notes && (
                    <p className="border-t border-[#E2DDD2] pt-3 text-xs leading-7 text-[#5B6573]">
                      <strong>توضیحات تکمیلی پرونده:</strong> {reportPayload.notes}
                    </p>
                  )}
                </div>
              )}

              {/* Display Mode 2: Tabular Report */}
              {displayMode === 'table' && (
                <div className="overflow-x-auto rounded-lg border border-[#E2DDD2]">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#E2DDD2] bg-[#F2EEE6] text-[#243B5A]">
                        {reportPayload.headers.map((h) => (
                          <th key={h} className="px-3 py-2.5 font-semibold whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8E5DE]">
                      {reportPayload.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(1, reportPayload.headers.length)}
                            className="p-6 text-center text-[#788290]"
                          >
                            داده‌ای برای نمایش در این گزارش وجود ندارد.
                          </td>
                        </tr>
                      ) : (
                        reportPayload.rows.map((r, i) => (
                          <tr key={i} className="hover:bg-[#FAF8F3]">
                            {r.map((cell, ci) => (
                              <td key={ci} className="px-3 py-2.5 text-[#263448]">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Display Mode 3: Chart Report */}
              {displayMode === 'chart' && (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  {reportType === 'projects' && (
                    <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-5 lg:col-span-5">
                      <StatusChartPanel
                        title="توزیع وضعیت پروژه‌ها"
                        segments={donutSegments}
                        total={store.projects.length}
                        selectedStatus="همه"
                        onSelectStatus={() => {}}
                        interactive={false}
                      />
                    </div>
                  )}

                  <div
                    className={`rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-5 space-y-3 ${
                      reportType === 'projects' ? 'lg:col-span-7' : 'lg:col-span-12'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#243B5A]">
                      {reportType === 'projects'
                        ? 'پیشرفت فیزیکی هر پروژه (نمودار میله‌ای)'
                        : reportType === 'budget' || reportType === 'proposals'
                          ? 'نمودار مقایسه‌ای بر مبنای داده‌های واقعی دستگاه (مبالغ به ریال)'
                          : 'نمودار مقایسه‌ای بر مبنای داده‌های واقعی دستگاه'}
                    </div>
                    {barChartItems.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[#788290]">
                        داده‌ای برای ترسیم نمودار وجود ندارد.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {barChartItems.map((item, idx) => (
                          <div key={`${item.label}-${idx}`} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="truncate font-medium text-[#263448]">
                                {item.label}
                              </span>
                              <span className="shrink-0 tabular-nums text-[#354F73]">
                                {item.display}
                              </span>
                            </div>
                            <div className="h-3 w-full overflow-hidden rounded-md bg-[#E8E5DE]">
                              <div
                                className="h-full rounded-md transition-all duration-300"
                                style={{
                                  width: `${Math.max(item.pct > 0 ? 3 : 0, Math.min(100, item.pct))}%`,
                                  backgroundColor: item.color ?? '#243B5A',
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Signatories Collapsible Block */}
              {effectiveLetterhead.showSignaturesFooter && (
                <CollapsibleSection
                  title="امضاکنندگان گزارش"
                  subtitle="افزودن، ویرایش یا حذف ردیف‌های امضا در ذیل گزارش رسمی"
                  summary={`${toPersianDigits(signatures.length)} ردیف`}
                  icon={<PenLine className="h-4 w-4" />}
                  defaultOpen={signatures.length > 0}
                  tone="subtle"
                >
                  <SignatureBlockEditor
                    signatures={signatures}
                    people={store.people}
                    onChange={setSignatures}
                  />
                </CollapsibleSection>
              )}
            </div>
          </section>
        )}
      </div>

      {/* 4. Centralized Report Settings Modal (Display Mode, Sections, Letterhead, Signatories) */}
      {settingsModalOpen && (
        <FloatingWindow
          title={`تنظیمات گزارش — ${activeCard.title}`}
          onClose={() => setSettingsModalOpen(false)}
          width={740}
        >
          <div className="space-y-4">
            {reportType !== 'office-activity' && (
              <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-4 space-y-2.5">
                <div className="text-xs font-semibold text-[#243B5A]">
                  تنظیمات نمایش گزارش
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {displayModeOptions.map((mode) => {
                    const Icon = mode.icon;
                    return (
                      <button
                        key={mode.key}
                        type="button"
                        onClick={() => handleSelectDisplayMode(mode.key)}
                        className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          displayMode === mode.key
                            ? 'border border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                            : 'border border-[#D7D2C6] bg-[#FFFFFF] text-[#263448] hover:bg-[#E5EBF2]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{mode.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {reportType === 'single-project' && (
              <div className="space-y-3 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#243B5A]">
                    پروژه مورد نظر برای گزارش تفصیلی
                  </label>
                  <select
                    value={selectedProject?.id ?? ''}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                    className="w-full rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-3 py-2 text-xs text-[#263448]"
                  >
                    {store.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-xs font-semibold text-[#243B5A] pt-1">
                  بخش‌های قابل نمایش در گزارش
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-xs text-[#263448]">
                  {(
                    [
                      ['includeLetterhead', 'سربرگ انتخابی سازمان'],
                      ['includeTechnicalOfficeTitle', 'عنوان دفتر فنی'],
                      ['includeDateAndNumber', 'شماره و تاریخ گزارش'],
                      ['includeBasicIdentity', 'کد، عنوان و محل اجرا'],
                      ['includeContractInfo', 'اطلاعات قرارداد و مبلغ'],
                      ['includeStages', 'وضعیت و مراحل اجرایی'],
                      ['includeActions', 'اقدامات و پیگیری‌ها'],
                      ['includeBudget', 'بودجه و اعتبارات'],
                      ['includePayments', 'صورت‌وضعیت‌ها و کارکرد فنی'],
                      ['includeDocuments', 'اسناد و مکاتبات'],
                      ['includeImagesAndAttachments', 'تصویر پروژه و پیوست‌ها'],
                      ['includeSignatures', 'اشخاص و امضاکنندگان'],
                    ] as Array<[keyof SingleProjectReportSections, string]>
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={singleSections[key]}
                        onChange={() => toggleSingleSection(key)}
                        className="h-4 w-4 accent-[#243B5A]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-4 space-y-3">
              <div className="text-xs font-semibold text-[#243B5A]">سربرگ و مشخصات گزارش رسمی</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">عنوان سازمانی سربرگ</label>
                  <input
                    type="text"
                    value={letterhead.organizationName}
                    onChange={(e) =>
                      setLetterhead((l) => ({ ...l, organizationName: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-2 text-xs text-[#263448]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">واحد / اداره</label>
                  <input
                    type="text"
                    value={letterhead.unitName}
                    onChange={(e) => setLetterhead((l) => ({ ...l, unitName: e.target.value }))}
                    className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-2 text-xs text-[#263448]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">زیرعنوان سربرگ</label>
                  <input
                    type="text"
                    value={letterhead.subtitle}
                    onChange={(e) => setLetterhead((l) => ({ ...l, subtitle: e.target.value }))}
                    className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-2 text-xs text-[#263448]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">شماره گزارش</label>
                  <input
                    type="text"
                    value={reportNumber}
                    onChange={(e) => setReportNumber(e.target.value)}
                    className="w-full rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 py-2 text-xs text-[#263448]"
                  />
                </div>
              </div>

              {reportType !== 'single-project' && (
                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#263448]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={letterhead.showDateAndNumber}
                      onChange={(e) =>
                        setLetterhead((l) => ({ ...l, showDateAndNumber: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#243B5A]"
                    />
                    <span>نمایش تاریخ و شماره در سربرگ</span>
                  </label>
                  {reportType !== 'office-activity' && (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={letterhead.showSignaturesFooter}
                        onChange={(e) =>
                          setLetterhead((l) => ({ ...l, showSignaturesFooter: e.target.checked }))
                        }
                        className="h-4 w-4 accent-[#243B5A]"
                      />
                      <span>نمایش بخش امضاکنندگان در ذیل گزارش</span>
                    </label>
                  )}
                </div>
              )}
            </div>

            {reportType !== 'office-activity' && effectiveLetterhead.showSignaturesFooter && (
              <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-4 space-y-2">
                <SignatureBlockEditor
                  signatures={signatures}
                  people={store.people}
                  onChange={setSignatures}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-3">
              <div>
                {reportType !== 'office-activity' && !printPreviewOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsModalOpen(false);
                      setPreviewHighlightFormat('all');
                      setPrintPreviewOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3.5 py-2 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>پیش‌نمایش خروجی</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] cursor-pointer"
                >
                  <span>{printPreviewOpen ? 'اعمال و بازگشت به پیش‌نمایش' : 'اعمال و بازگشت به گزارش'}</span>
                </button>
              </div>
            </div>
          </div>
        </FloatingWindow>
      )}

      {/* Unified Output Preview Modal (Preview before producing Word, Excel, PDF or Print) */}
      {printPreviewOpen && reportType !== 'office-activity' && (
        <FloatingWindow
          title={`پیش‌نمایش خروجی و چاپ — ${activeCard.title}`}
          onClose={() => setPrintPreviewOpen(false)}
          width={960}
        >
          <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#1D3250]">
                  {previewHighlightFormat === 'pdf'
                    ? 'پیش‌نمایش برگه رسمی A4 پیش از ذخیره PDF یا چاپ'
                    : 'پیش‌نمایش نهایی گزارش پیش از تولید خروجی (Word / Excel / PDF / چاپ)'}
                </div>
                <div className="text-[11px] text-[#5B6573]">
                  پس از بررسی متن، جدول و سربرگ زیر، فرمت دلخواه را برای تولید یا چاپ انتخاب کنید.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleExport('pdf-file')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-3 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>تولید PDF (.pdf)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('word')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#FFFFFF] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تولید Word (.docx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('excel')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#3D6B59] bg-[#FFFFFF] px-3 text-xs font-medium text-[#2D6A4F] hover:bg-[#E7ECE6] cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>تولید Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleTriggerVisiblePrint()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-3 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>چاپ A4</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-3 text-xs font-medium text-[#526071] hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer whitespace-nowrap"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>تنظیمات</span>
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#D7D2C6] bg-[#FFFFFF]">
              <iframe
                ref={printIframeRef}
                title="پیش‌نمایش چاپ و خروجی گزارش"
                srcDoc={printableHtml}
                className="h-[62vh] w-full bg-[#FFFFFF]"
              />
            </div>

            <div className="flex items-center justify-end border-t border-[#EFECE4] pt-2.5">
              <button
                type="button"
                onClick={() => setPrintPreviewOpen(false)}
                className="rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#FAF8F3] cursor-pointer"
              >
                بازگشت به گزارش
              </button>
            </div>
          </div>
        </FloatingWindow>
      )}

      {/* Standard Themed Export Notification Window */}
      {exportNotice && (
        <div
          role={exportNotice.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`fixed bottom-6 left-1/2 z-50 w-[min(92vw,460px)] -translate-x-1/2 rounded-2xl border bg-[#FFFFFF] p-4 shadow-[0_14px_34px_rgba(29,50,80,0.18)] ${
            exportNotice.kind === 'error' ? 'border-[#D8B4B4]' : 'border-[#C6D5C4]'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                exportNotice.kind === 'error'
                  ? 'bg-[#FBF1F1] text-[#9E3B3B]'
                  : 'bg-[#E7ECE6] text-[#2D6A4F]'
              }`}
            >
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div
                className={`text-xs font-bold ${
                  exportNotice.kind === 'error' ? 'text-[#9E3B3B]' : 'text-[#1D3250]'
                }`}
              >
                {exportNotice.title}
              </div>
              <p className="text-xs leading-5 text-[#5B6573] break-words">{exportNotice.detail}</p>
              {exportNotice.canOpenDesktop && exportNotice.savedPath && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void openSavedDesktopFile(exportNotice.savedPath!)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#243B5A] px-2.5 py-1 text-[11px] font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                  >
                    <span>باز کردن فایل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void revealSavedDesktopFile(exportNotice.savedPath!)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                  >
                    <span>نمایش در پوشه</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              aria-label="بستن اعلان"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] text-[#5B6573] hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
