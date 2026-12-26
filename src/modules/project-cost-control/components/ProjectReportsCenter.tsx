import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  ActionItem,
  DocumentItem,
  FormSubmission,
  LetterheadConfig,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
  FinancialEvent,
} from '../../../types';
import {
  calculateProjectFinancialLedger,
  ProjectFinancialLedger,
} from '../../../utils/financialLedger';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  todayIsoDate,
  toPersianDigits,
} from '../../../utils/format';
import {
  computeManagementInsights,
  computeProjectCostControlSummary,
  computeProjectExecutionSummary,
  computeProjectReviewLedgerRows,
  computeWorkOrderApprovedProgress,
  formatNumberFaSigned,
  formatPercentFa,
  formatRialFaSigned,
  getEffectiveWorkOrderDocumentIds,
  getEffectiveWorkOrderItemIds,
  getEffectiveWorkOrderStageIds,
  getEffectiveWorkOrderStatus,
  getTrackingModeLabel,
} from '../calculations';
import {
  DOSSIER_REPORTS_CATALOG,
  exportCostControlReport,
  ProjectControlExportContext,
} from '../exports';
import {
  CostControlExportFormat,
  CostControlExportScope,
  IntegratedFinancialBreakdown,
  ProjectCostControlLedger,
  ProjectRelation,
} from '../types';
import {
  applySupervisorStatementApproval,
  computeIntegratedProjectWorkflowSummary,
  revokeSupervisorStatementApproval,
  SUPERVISOR_PENDING_WARNING,
} from '../integratedWorkflow';
import { CostControlDonutChart } from './CostControlDonutChart';

interface ProjectReportsCenterProps {
  project: Project;
  allProjects: Project[];
  ledger: ProjectCostControlLedger;
  budget?: ProjectBudget;
  financialLedger?: ProjectFinancialLedger;
  projectStatements: ProgressStatement[];
  projectForms: FormSubmission[];
  projectPayments: PaymentRecord[];
  projectEvents: FinancialEvent[];
  projectActions: ActionItem[];
  projectDocs: DocumentItem[];
  relations: ProjectRelation[];
  letterhead: LetterheadConfig;
  primaryOnly?: boolean;
  onSaveLedger?: (next: ProjectCostControlLedger) => Promise<void>;
}

const FORMAT_OPTIONS: Array<{
  format: CostControlExportFormat;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    format: 'docx',
    label: 'Word (.docx)',
    desc: 'فایل رسمی قابل ویرایش راست‌چین',
    icon: <FileText className="h-4 w-4 text-[#1D3250]" />,
  },
  {
    format: 'xlsx',
    label: 'Excel (.xlsx)',
    desc: 'جدول ساختاریافته راست‌چین',
    icon: <FileSpreadsheet className="h-4 w-4 text-[#1E4D38]" />,
  },
  {
    format: 'pdf',
    label: 'PDF (.pdf)',
    desc: 'نسخه رسمی آماده چاپ با سربرگ',
    icon: <FileDown className="h-4 w-4 text-[#8E2C2C]" />,
  },
];

function computeLastUpdatedIso(params: {
  project: Project;
  ledger: ProjectCostControlLedger;
  statements: ProgressStatement[];
  forms: FormSubmission[];
  docs: DocumentItem[];
  actions: ActionItem[];
  relations: ProjectRelation[];
}): string {
  const candidates = [
    params.project.updatedAt,
    params.ledger.updatedAt,
    ...params.statements.map((s) => s.updatedAt),
    ...params.forms.map((f) => f.updatedAt),
    ...params.docs.map((d) => d.updatedAt),
    ...params.actions.map((a) => a.updatedAt),
    ...params.relations.map((r) => r.updatedAt),
  ].filter((x): x is string => Boolean(x));
  if (candidates.length === 0) return new Date().toISOString();
  return candidates.sort((a, b) => b.localeCompare(a))[0];
}

export const ProjectReportsCenter: React.FC<ProjectReportsCenterProps> = ({
  project,
  allProjects,
  ledger,
  budget,
  financialLedger: externalFinancialLedger,
  projectStatements,
  projectForms,
  projectPayments,
  projectEvents,
  projectActions,
  projectDocs,
  relations,
  letterhead,
  primaryOnly = false,
  onSaveLedger,
}) => {
  const [selectedScope, setSelectedScope] = useState<CostControlExportScope | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<CostControlExportFormat | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [supervisorName, setSupervisorName] = useState(project.supervisorName || '');
  const [supervisorNote, setSupervisorNote] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [showRevokeForm, setShowRevokeForm] = useState(false);
  const [savingSupervisor, setSavingSupervisor] = useState(false);
  const [supervisorFeedback, setSupervisorFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedScope(null);
    setExportMenuOpen(false);
    setFeedback(null);
    setSupervisorName(project.supervisorName || '');
    setSupervisorNote('');
    setRevokeReason('');
    setShowRevokeForm(false);
    setSupervisorFeedback(null);
  }, [project.id, project.supervisorName]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [exportMenuOpen]);

  const summary = useMemo(
    () => computeProjectCostControlSummary(project.id, ledger.items, ledger.workOrders),
    [project.id, ledger.items, ledger.workOrders]
  );

  // Single authoritative financial ledger — NEVER re-sum or duplicate financial totals
  const finLedger = useMemo(
    () =>
      externalFinancialLedger ??
      calculateProjectFinancialLedger(
        project,
        budget,
        projectStatements,
        projectPayments,
        projectEvents
      ),
    [externalFinancialLedger, project, budget, projectStatements, projectPayments, projectEvents]
  );

  const executionSummary = useMemo(
    () =>
      computeProjectExecutionSummary(
        project.id,
        ledger.items,
        ledger.workOrders,
        ledger.executionReports ?? []
      ),
    [project.id, ledger.items, ledger.workOrders, ledger.executionReports]
  );

  const reviewLedgerSummary = useMemo(
    () =>
      computeProjectReviewLedgerRows(
        project.id,
        ledger.reviewDossiers ?? [],
        { preset: 'all' },
        { items: ledger.items, workOrders: ledger.workOrders }
      ),
    [project.id, ledger.reviewDossiers, ledger.items, ledger.workOrders]
  );

  const integratedWorkflow = useMemo(
    () =>
      computeIntegratedProjectWorkflowSummary({
        project,
        budget,
        ledger,
        projectStatements,
        projectPayments,
        projectEvents,
      }),
    [project, budget, ledger, projectStatements, projectPayments, projectEvents]
  );

  const handleApproveSupervisor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveLedger) return;
    setSupervisorFeedback(null);
    const res = applySupervisorStatementApproval({
      ledger,
      summary: integratedWorkflow,
      approverName: supervisorName,
      note: supervisorNote,
    });
    if (!res.ok) {
      setSupervisorFeedback({ ok: false, text: res.error || 'خطا در ثبت تأیید نهایی ناظر.' });
      return;
    }
    setSavingSupervisor(true);
    try {
      await onSaveLedger(res.nextLedger);
      setSupervisorNote('');
      setSupervisorFeedback({
        ok: true,
        text: 'تأیید نهایی ناظر ثبت شد. این تأیید مستقل از تأیید مالی و پرداخت است.',
      });
    } catch (err) {
      setSupervisorFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'خطا در ذخیره تأیید نهایی ناظر.',
      });
    } finally {
      setSavingSupervisor(false);
    }
  };

  const handleRevokeSupervisor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveLedger) return;
    setSupervisorFeedback(null);
    const res = revokeSupervisorStatementApproval({
      ledger,
      projectId: project.id,
      actorName: supervisorName || project.supervisorName || 'کاربر',
      reason: revokeReason,
    });
    if (!res.ok) {
      setSupervisorFeedback({ ok: false, text: res.error || 'ثبت دلیل لغو تأیید ناظر الزامی است.' });
      return;
    }
    setSavingSupervisor(true);
    try {
      await onSaveLedger(res.nextLedger);
      setRevokeReason('');
      setShowRevokeForm(false);
      setSupervisorFeedback({
        ok: true,
        text: 'وضعیت صورت‌وضعیت به «در انتظار تأیید نهایی ناظر» برگشت و سابقه قبلی حفظ شد.',
      });
    } catch (err) {
      setSupervisorFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'خطا در برگشت وضعیت تأیید ناظر.',
      });
    } finally {
      setSavingSupervisor(false);
    }
  };

  const woProgressMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeWorkOrderApprovedProgress>>();
    const reports = ledger.executionReports ?? [];
    for (const wo of summary.allComputedWorkOrders ?? []) {
      map.set(wo.id, computeWorkOrderApprovedProgress(wo, reports));
    }
    return map;
  }, [summary.allComputedWorkOrders, ledger.executionReports]);

  const avgApprovedWoProgress = useMemo(() => {
    const calculable = Array.from(woProgressMap.values()).filter(
      (p) => p.isCalculable && p.percentCapped !== null
    );
    if (calculable.length === 0) return null;
    const total = calculable.reduce((acc, p) => acc + (p.percentCapped ?? 0), 0);
    return { avg: total / calculable.length, count: calculable.length };
  }, [woProgressMap]);

  const hasDossierWorkWithoutExecReports = useMemo(
    () =>
      (ledger.executionReports ?? []).filter((r) => r.projectId === project.id).length === 0 &&
      (ledger.reviewDossiers ?? []).some(
        (d) =>
          d.projectId === project.id &&
          ((d.technical?.acceptedQuantity ?? 0) > 0 || (d.technical?.reviewedQuantity ?? 0) > 0)
      ),
    [project.id, ledger.executionReports, ledger.reviewDossiers]
  );

  const uniqueWoCost = summary.totalUniqueWorkOrdersCost ?? summary.totalConsumedCost;

  const integratedFinancial: IntegratedFinancialBreakdown = useMemo(
    () => ({
      approvedCredit: finLedger.approvedCredit,
      allocatedCredit: finLedger.allocatedCredit,
      estimatedTopicsCredit: summary.totalInitialCost,
      committedAmount: finLedger.committedAmount,
      workOrderActualCost: uniqueWoCost,
      submittedStatementsAmount: finLedger.submittedGrossTotal,
      approvedStatementsAmount: finLedger.approvedPayableTotal,
      confirmedPaidAmount: finLedger.confirmedPaidTotal,
      usableRemainingCredit: finLedger.usableRemainingCredit,
    }),
    [finLedger, summary.totalInitialCost, uniqueWoCost]
  );

  const stageTitleMap = useMemo(
    () => new Map(project.stages.map((s) => [s.id, s.title])),
    [project.stages]
  );
  const stageCtrlMap = useMemo(
    () => new Map((ledger.stageControls ?? []).map((s) => [s.stageId, s])),
    [ledger.stageControls]
  );
  const topicTitleMap = useMemo(
    () => new Map(summary.itemMetrics.map((m) => [m.item.id, m.item.title])),
    [summary.itemMetrics]
  );
  const docLabelMap = useMemo(
    () =>
      new Map(
        projectDocs.map((d) => [
          d.id,
          d.documentNumber ? `${d.documentNumber} — ${d.subject}` : d.subject,
        ])
      ),
    [projectDocs]
  );
  const projLabelMap = useMemo(
    () => new Map(allProjects.map((p) => [p.id, `${p.code} — ${p.title}`])),
    [allProjects]
  );

  const docLinkMap = useMemo(
    () =>
      new Map(
        (ledger.entityLinks ?? [])
          .filter((l) => l.entityType === 'document')
          .map((l) => [l.entityId, l])
      ),
    [ledger.entityLinks]
  );
  const actionLinkMap = useMemo(
    () =>
      new Map(
        (ledger.entityLinks ?? [])
          .filter((l) => l.entityType === 'action')
          .map((l) => [l.entityId, l])
      ),
    [ledger.entityLinks]
  );

  const lastUpdatedIso = useMemo(
    () =>
      computeLastUpdatedIso({
        project,
        ledger,
        statements: projectStatements,
        forms: projectForms,
        docs: projectDocs,
        actions: projectActions,
        relations,
      }),
    [project, ledger, projectStatements, projectForms, projectDocs, projectActions, relations]
  );

  const avgStageProgress = useMemo(() => {
    if (project.stages.length === 0) return 0;
    return Math.round(
      project.stages.reduce((acc, s) => acc + (s.progressPercent ?? 0), 0) / project.stages.length
    );
  }, [project.stages]);

  const delayedStagesCount = useMemo(
    () => project.stages.filter((s) => (s.delayDays ?? 0) > 0).length,
    [project.stages]
  );
  const openActionsCount = useMemo(
    () => projectActions.filter((a) => a.status !== 'تکمیل‌شده' && a.status !== 'لغوشده').length,
    [projectActions]
  );
  const overdueActionsCount = useMemo(
    () =>
      projectActions.filter(
        (a) =>
          a.status === 'عقب‌افتاده' ||
          (a.status !== 'تکمیل‌شده' &&
            a.status !== 'لغوشده' &&
            a.dueDate &&
            a.dueDate < todayIsoDate())
      ).length,
    [projectActions]
  );
  const pendingDocsCount = useMemo(
    () => projectDocs.filter((d) => d.status === 'نیازمند پیگیری').length,
    [projectDocs]
  );

  const insights = useMemo(
    () =>
      computeManagementInsights({
        summary,
        financial: integratedFinancial,
        delayedStagesCount,
        stagesAverageProgress: avgStageProgress,
        overdueActionsCount,
        pendingDocsCount,
      }),
    [
      summary,
      integratedFinancial,
      delayedStagesCount,
      avgStageProgress,
      overdueActionsCount,
      pendingDocsCount,
    ]
  );

  const exportContext: ProjectControlExportContext = useMemo(
    () => ({
      fullProject: project,
      financial: integratedFinancial,
      financialLedger: finLedger,
      stages: project.stages,
      stageControls: ledger.stageControls,
      actions: projectActions,
      documents: projectDocs,
      statements: projectStatements,
      forms: projectForms,
      relations,
      allProjects,
      entityLinks: ledger.entityLinks,
    }),
    [
      project,
      integratedFinancial,
      finLedger,
      ledger.stageControls,
      ledger.entityLinks,
      projectActions,
      projectDocs,
      projectStatements,
      projectForms,
      relations,
      allProjects,
    ]
  );

  const getReportCountHint = (scope: CostControlExportScope): string | null => {
    const hasText = (v?: string | null) => Boolean(String(v ?? '').trim());
    const hasPositiveAmount = (v?: number | null) =>
      typeof v === 'number' && Number.isFinite(v) && v > 0;
    const hasFiniteNonZero = (v?: number | null) =>
      typeof v === 'number' && Number.isFinite(v) && v !== 0;
    const isForProject = (item: { projectId?: string | null }) =>
      !item.projectId || item.projectId === project.id;
    const collectValidIds = <T extends { id?: string | null }>(
      items: readonly T[] | undefined | null,
      isValid: (item: T) => boolean
    ): Set<string> => {
      const seen = new Set<string>();
      if (!Array.isArray(items)) return seen;
      for (const item of items) {
        if (!item) continue;
        const id = String(item.id ?? '').trim();
        if (!id || seen.has(id) || !isValid(item)) continue;
        seen.add(id);
      }
      return seen;
    };

    const computePrimaryCounts = () => {
      const validStageIds = collectValidIds(project.stages, (s) => hasText(s.title));
      const validTopicIds = collectValidIds(
        summary.activeMetrics.map((m) => m.item),
        (item) => isForProject(item) && hasText(item.title)
      );
      const validWorkOrderIds = collectValidIds(
        summary.allComputedWorkOrders ?? [],
        (wo) => isForProject(wo) && getEffectiveWorkOrderStatus(wo) !== 'لغوشده'
      );
      const validActionIds = collectValidIds(
        projectActions,
        (a) => isForProject(a) && hasText(a.title)
      );
      const validDocIds = collectValidIds(
        projectDocs,
        (d) => isForProject(d) && hasText(d.subject)
      );
      const validFormIds = collectValidIds(
        projectForms,
        (f) => isForProject(f)
      );
      const validStatementIds = collectValidIds(
        projectStatements,
        (s) =>
          isForProject(s) &&
          (hasText(s.statementNumber) ||
            hasPositiveAmount(s.currentStatementAmount) ||
            hasPositiveAmount(s.netPayableAmount))
      );
      const validPaymentIds = collectValidIds(
        projectPayments,
        (p) =>
          isForProject(p) &&
          p.paymentStatus !== 'باطل‌شده' &&
          hasPositiveAmount(p.amount)
      );
      // Exclude events that already mirror a counted statement or payment to avoid double-counting
      const validEventIds = collectValidIds(
        projectEvents,
        (e) =>
          isForProject(e) &&
          e.isValid !== false &&
          hasFiniteNonZero(e.amount) &&
          !(e.statementId && validStatementIds.has(e.statementId)) &&
          !(e.paymentId && validPaymentIds.has(e.paymentId))
      );
      const validAmendmentIds = collectValidIds(
        project.contractAmendments ?? [],
        (a) =>
          hasText(a.title) ||
          hasFiniteNonZero(a.amountChange) ||
          hasPositiveAmount(a.timeExtensionDays)
      );
      const hasBudgetRecord =
        Boolean(budget) &&
        (!budget?.projectId || budget.projectId === project.id) &&
        validEventIds.size === 0 &&
        (hasPositiveAmount(budget?.approvedCredit) ||
          hasPositiveAmount(budget?.allocatedCredit) ||
          hasPositiveAmount(budget?.notifiedCredit) ||
          hasPositiveAmount(budget?.fundedCredit));

      const executiveCount =
        validStageIds.size +
        validTopicIds.size +
        validWorkOrderIds.size +
        validActionIds.size +
        validDocIds.size;

      const financialCount =
        validStatementIds.size +
        validPaymentIds.size +
        validEventIds.size +
        validAmendmentIds.size +
        (hasBudgetRecord ? 1 : 0);

      const dossierSectionsWithData = [
        hasText(project.code) ||
          hasText(project.title) ||
          hasText(project.type) ||
          hasText(project.location) ||
          hasText(project.responsibleDepartment) ||
          hasText(project.serviceScope) ||
          hasText(project.plannedStartDate) ||
          hasText(project.plannedEndDate) ||
          hasText(project.description),
        hasText(project.client) ||
          hasText(project.contractor) ||
          hasText(project.contractorRepName) ||
          hasText(project.supervisorName) ||
          hasText(project.consultantName) ||
          hasText(project.relatedUnits),
        hasText(project.contractNumber) ||
          hasText(project.ceoOrderNumber) ||
          hasPositiveAmount(project.contractAmount) ||
          hasPositiveAmount(project.initialContractAmount) ||
          validAmendmentIds.size > 0,
        financialCount > 0 ||
          hasPositiveAmount(finLedger.approvedCredit) ||
          hasPositiveAmount(finLedger.allocatedCredit) ||
          hasPositiveAmount(finLedger.committedAmount),
        validStageIds.size > 0,
        validTopicIds.size > 0,
        validWorkOrderIds.size > 0,
        validStatementIds.size > 0 || validFormIds.size > 0,
        validDocIds.size > 0,
        validActionIds.size > 0,
      ].filter(Boolean).length;

      return { executiveCount, financialCount, dossierSectionsWithData };
    };

    switch (scope) {
      case 'executive-integrated': {
        const { executiveCount } = computePrimaryCounts();
        return executiveCount > 0 ? `${toPersianDigits(executiveCount)} رکورد اجرایی` : null;
      }
      case 'financial-credits': {
        const { financialCount } = computePrimaryCounts();
        return financialCount > 0 ? `${toPersianDigits(financialCount)} رکورد مالی` : null;
      }
      case 'comprehensive-dossier': {
        const { dossierSectionsWithData } = computePrimaryCounts();
        return dossierSectionsWithData > 0
          ? `${toPersianDigits(dossierSectionsWithData)} بخش دارای داده`
          : null;
      }
      case 'stages-schedule':
        return `${toPersianDigits(project.stages.length)} مرحله`;
      case 'topics-activities':
        return `${toPersianDigits(summary.totalItemsCount)} موضوع`;
      case 'full-project':
        return `${toPersianDigits(summary.activeItemsCount)} موضوع فعال`;
      case 'work-orders-list':
        return `${toPersianDigits(summary.totalWorkOrdersCount)} دستورکار`;
      case 'correspondence-tracking':
        return `${toPersianDigits(projectDocs.length)} سند`;
      case 'actions-tracking':
        return `${toPersianDigits(projectActions.length)} اقدام`;
      case 'related-projects':
        return `${toPersianDigits(relations.length)} ارتباط`;
      default:
        return null;
    }
  };

  const handleExportCurrentReport = async (format: CostControlExportFormat) => {
    if (!selectedScope) return;
    setExportMenuOpen(false);
    setExportingFormat(format);
    setFeedback(null);
    try {
      const outcome = await exportCostControlReport({
        project: {
          id: project.id,
          code: project.code,
          title: project.title,
          type: project.type,
          status: project.status,
          location: project.location,
          contractor: project.contractor,
          supervisorName: project.supervisorName,
          responsibleDepartment: project.responsibleDepartment,
        },
        summary,
        letterhead,
        scope: selectedScope,
        format,
        context: exportContext,
      });
      if (outcome.cancelled) return;
      if (outcome.ok) {
        setFeedback({
          ok: true,
          text: outcome.savedPath
            ? `فایل گزارش در مسیر ${outcome.savedPath} ذخیره شد.`
            : `فایل «${outcome.filename}» با موفقیت آماده و دریافت شد.`,
        });
      } else {
        setFeedback({ ok: false, text: outcome.error || 'خطا در تولید فایل خروجی.' });
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'خطای پیش‌بینی‌نشده در تولید خروجی.',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const activeMeta = selectedScope
    ? DOSSIER_REPORTS_CATALOG.find((r) => r.scope === selectedScope) ?? null
    : null;

  const renderCalculatedStatementPanel = () => {
    const latestApproval = integratedWorkflow.latestSupervisorApproval;
    const isApproved = integratedWorkflow.canIssueFinalStatement;

    return (
      <section className="overflow-hidden rounded-xl border border-[#CAD6E6] bg-[#FFFFFF] shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE5F0] bg-[#F4F7FB] px-4 py-3">
          <div className="space-y-0.5">
            <h4 className="flex items-center gap-1.5 text-sm font-bold text-[#1D3250]">
              {isApproved ? (
                <ShieldCheck className="h-4 w-4 text-[#1E4D38]" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-[#7A520D]" />
              )}
              صورت‌وضعیت محاسبه‌شده (بدون ورود دوباره اطلاعات) و تأیید نهایی ناظر
            </h4>
            <p className="text-[11px] text-[#526071]">
              تمامی مقادیر زیر به‌صورت مستقیم از مراحل تأییدشده اجرا، دستورکارها و دفتر کل مالی پروژه استخراج شده‌اند. تأیید ناظر مستقل از تأیید مالی و پرداخت است.
            </p>
          </div>
          <span
            className={`rounded-md border px-2.5 py-1 text-[11px] font-bold ${
              isApproved
                ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
                : 'border-[#E6D3A7] bg-[#FDF8EC] text-[#7A520D]'
            }`}
          >
            {integratedWorkflow.supervisorApprovalStatus}
          </span>
        </div>

        <div className="p-4 space-y-4">
          {!isApproved && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] px-3.5 py-2.5 text-xs font-semibold text-[#7A520D]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{SUPERVISOR_PENDING_WARNING}</span>
            </div>
          )}

          {/* Unified Summary Strip */}
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-7 text-xs tabular-nums">
            {[
              { label: 'بودجه اولیه پروژه', val: integratedWorkflow.initialBudgetRial },
              {
                label: 'تعهد اولیه دستورکارها',
                val: integratedWorkflow.initialWorkOrdersCommitmentRial,
                note: 'مجزا از هزینه واقعی',
              },
              {
                label: 'هزینه تجمعی مراحل تأییدشده',
                val: integratedWorkflow.totalCumulativeApprovedCostRial,
                tone: 'green' as const,
              },
              {
                label: 'اسناد هزینه (جدا از اجرا)',
                val: integratedWorkflow.totalExpenseDocsAmountRial,
                tone: 'amber' as const,
              },
              {
                label: 'مانده بودجه پروژه',
                val: integratedWorkflow.remainingProjectBudgetRial,
                tone: integratedWorkflow.remainingProjectBudgetRial < 0 ? ('red' as const) : ('blue' as const),
              },
              {
                label: 'صورت‌وضعیت ارائه‌شده / تأییدشده',
                val: integratedWorkflow.approvedStatementsAmountRial,
                note: `ارائه‌شده: ${formatRialFaSigned(integratedWorkflow.submittedStatementsAmountRial)}`,
              },
              {
                label: 'پرداخت قطعی با سند',
                val: integratedWorkflow.confirmedPaidAmountRial,
              },
            ].map((item) => (
              <div
                key={item.label}
                className={`rounded-lg border p-2.5 ${
                  item.tone === 'green'
                    ? 'border-[#B6D1C2] bg-[#EEF6F1]'
                    : item.tone === 'amber'
                      ? 'border-[#E6D3A7] bg-[#FDF8EC]'
                      : item.tone === 'red'
                        ? 'border-[#E4B8B8] bg-[#FDF1F1]'
                        : item.tone === 'blue'
                          ? 'border-[#CAD6E6] bg-[#F4F7FB]'
                          : 'border-[#E3DDD1] bg-[#FAF8F3]'
                }`}
              >
                <div className="text-[10.5px] text-[#526071]">{item.label}</div>
                <div
                  className={`mt-1 font-bold ${
                    item.tone === 'green'
                      ? 'text-[#1E4D38]'
                      : item.tone === 'amber'
                        ? 'text-[#7A520D]'
                        : item.tone === 'red'
                          ? 'text-[#9E3B3B]'
                          : item.tone === 'blue'
                            ? 'text-[#1D3250]'
                            : 'text-[#1F2933]'
                  }`}
                >
                  {formatRialFaSigned(item.val)}
                </div>
                {item.note && (
                  <div className="mt-0.5 text-[10px] text-[#64707D]">{item.note}</div>
                )}
              </div>
            ))}
          </div>

          {/* Per-Work-Order Breakdown Table */}
          {integratedWorkflow.workOrders.length === 0 ? (
            <div className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] px-3.5 py-4 text-center text-xs text-[#64707D]">
              هنوز دستورکاری برای این پروژه ثبت نشده است.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[920px] text-right text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-3 py-2 font-semibold">شماره / موضوع</th>
                    <th className="px-3 py-2 font-semibold">مقدار اولیه</th>
                    <th className="px-3 py-2 font-semibold">ثبت‌شده</th>
                    <th className="px-3 py-2 font-semibold">تأییدشده فنی</th>
                    <th className="px-3 py-2 font-semibold">مانده</th>
                    <th className="px-3 py-2 font-semibold">نرخ اولیه</th>
                    <th className="px-3 py-2 font-semibold">هزینه تجمعی</th>
                    <th className="px-3 py-2 font-semibold">اسناد هزینه</th>
                    <th className="px-3 py-2 font-semibold">وضعیت نرخ / اجرا</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {integratedWorkflow.workOrders.map((wo) => (
                    <tr key={wo.workOrderId} className="hover:bg-[#FAF8F3]">
                      <td className="px-3 py-2">
                        <div className="font-bold text-[#1D3250]">{wo.workOrderNumber}</div>
                        <div className="text-[11px] text-[#526071]">{wo.topicTitle}</div>
                      </td>
                      <td className="px-3 py-2">
                        {formatNumberFaSigned(wo.initialQuantity, 2)} {wo.unit}
                      </td>
                      <td className="px-3 py-2">
                        {formatNumberFaSigned(wo.recordedQuantity, 2)} {wo.unit}
                      </td>
                      <td className="px-3 py-2 font-semibold text-[#1E4D38]">
                        {formatNumberFaSigned(wo.approvedQuantity, 2)} {wo.unit}
                      </td>
                      <td
                        className={`px-3 py-2 font-semibold ${
                          wo.remainingQuantity < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'
                        }`}
                      >
                        {formatNumberFaSigned(wo.remainingQuantity, 2)} {wo.unit}
                      </td>
                      <td className="px-3 py-2">{formatRialFaSigned(wo.initialUnitCost)}</td>
                      <td className="px-3 py-2 font-bold text-[#1E4D38]">
                        {formatRialFaSigned(wo.cumulativeStageCost)}
                      </td>
                      <td className="px-3 py-2 text-[#7A520D]">
                        {formatRialFaSigned(wo.expenseDocsTotal)}
                      </td>
                      <td className="px-3 py-2 space-y-0.5 text-[10.5px]">
                        {wo.hasRateVariance && (
                          <div className="font-semibold text-[#7A520D]">دارای اختلاف نرخ</div>
                        )}
                        <div className={wo.hasAnyRealExecutionReport ? 'text-[#1E4D38]' : 'text-[#64707D]'}>
                          {wo.hasAnyRealExecutionReport
                            ? 'دارای گزارش اجرای واقعی'
                            : 'بدون گزارش اجرای واقعی'}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Supervisor Final Approval Gate */}
          <div className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-3.5 space-y-3">
            {supervisorFeedback && (
              <div
                role={supervisorFeedback.ok ? 'status' : 'alert'}
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  supervisorFeedback.ok
                    ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
                    : 'border-[#E4B8B8] bg-[#FDF1F1] text-[#9E3B3B]'
                }`}
              >
                {supervisorFeedback.text}
              </div>
            )}

            {isApproved && latestApproval ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5 text-[#1E4D38]">
                    <div className="font-bold">
                      تأیید نهایی ناظر ثبت شده است — {latestApproval.approvedBy}
                    </div>
                    <div className="text-[11px] text-[#526071] tabular-nums">
                      زمان ثبت: {formatJalaliDateTime(latestApproval.approvedAt)}
                      {latestApproval.note ? ` · یادداشت: ${latestApproval.note}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedScope('comprehensive-dossier');
                        setFeedback(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E4D38] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#173D2C] cursor-pointer"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      صدور صورت‌وضعیت نهایی
                    </button>
                    {onSaveLedger && (
                      <button
                        type="button"
                        onClick={() => setShowRevokeForm((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-white px-2.5 py-1.5 text-xs font-medium text-[#7A520D] hover:bg-[#FDF8EC] cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        برگشت به انتظار تأیید
                      </button>
                    )}
                  </div>
                </div>
                {showRevokeForm && onSaveLedger && (
                  <form onSubmit={(e) => void handleRevokeSupervisor(e)} className="flex flex-wrap items-end gap-2 border-t border-[#E3DDD1] pt-2.5">
                    <div className="min-w-[240px] flex-1">
                      <label className="mb-1 block text-[11px] font-semibold text-[#526071]">
                        دلیل لغو تأیید نهایی ناظر (الزامی)
                      </label>
                      <input
                        type="text"
                        value={revokeReason}
                        onChange={(e) => setRevokeReason(e.target.value)}
                        placeholder="مثلاً: نیاز به بازبینی مقدار مرحله دوم..."
                        className="w-full rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingSupervisor}
                      className="rounded-lg bg-[#9E3B3B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#822E2E] disabled:opacity-60 cursor-pointer"
                    >
                      تأیید برگشت
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-[#526071]">
                    پیش‌نمایش و دریافت خروجی پیش‌نویس مجاز است؛ اما صدور صورت‌وضعیت نهایی فقط پس از ثبت تأیید نهایی ناظر فعال می‌شود.
                  </div>
                  <button
                    type="button"
                    disabled
                    title={SUPERVISOR_PENDING_WARNING}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7D2C6] bg-[#EAE6DE] px-3 py-1.5 text-xs font-semibold text-[#64707D] cursor-not-allowed"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    صدور صورت‌وضعیت نهایی (نیازمند تأیید ناظر)
                  </button>
                </div>

                {onSaveLedger && (
                  <form onSubmit={(e) => void handleApproveSupervisor(e)} className="grid grid-cols-1 gap-2.5 md:grid-cols-3 items-end border-t border-[#E3DDD1] pt-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                        نام و سمت ناظر تأییدکننده (الزامی)
                      </label>
                      <input
                        type="text"
                        value={supervisorName}
                        onChange={(e) => setSupervisorName(e.target.value)}
                        placeholder="مثلاً: مهندس حسینی — ناظر مقیم"
                        className="w-full rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                        توضیح یا شرط تأیید (اختیاری)
                      </label>
                      <input
                        type="text"
                        value={supervisorNote}
                        onChange={(e) => setSupervisorNote(e.target.value)}
                        placeholder="یادداشت کوتاه جهت درج در سابقه..."
                        className="w-full rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingSupervisor}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E4D38] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#173D2C] disabled:opacity-60 cursor-pointer"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {savingSupervisor ? 'در حال ثبت...' : 'ثبت تأیید نهایی ناظر'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {(ledger.supervisorApprovals ?? []).filter((a) => a.projectId === project.id).length > 0 && (
              <div className="border-t border-[#E3DDD1] pt-2 space-y-1">
                <div className="text-[10.5px] font-bold text-[#526071]">
                  سابقه تأییدها و تغییرات ناظر ({toPersianDigits((ledger.supervisorApprovals ?? []).filter((a) => a.projectId === project.id).length)}):
                </div>
                {(ledger.supervisorApprovals ?? [])
                  .filter((a) => a.projectId === project.id)
                  .slice(0, 3)
                  .map((a) => (
                    <div key={a.id} className="text-[10.5px] text-[#64707D] tabular-nums">
                      • <strong className="text-[#1D3250]">{a.status}</strong> — {a.approvedBy} ({formatJalaliDateTime(a.approvedAt)})
                      {a.note ? ` — ${a.note}` : ''}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      </section>
    );
  };

  /* ============================================================================
   * VIEW 1: 3 PRIMARY REPORTS FIRST + SPECIALIZED REPORTS BELOW
   * ============================================================================ */
  if (!selectedScope || !activeMeta) {
    const PRIMARY_ORDER: Array<{ scope: CostControlExportScope; label: string; badge: string }> = [
      {
        scope: 'executive-integrated',
        label: 'گزارش عملکرد اجرایی',
        badge: 'گزارش اصلی ۱',
      },
      {
        scope: 'financial-credits',
        label: 'گزارش مالی پروژه',
        badge: 'گزارش اصلی ۲',
      },
      {
        scope: 'comprehensive-dossier',
        label: 'گزارش جامع پرونده پروژه',
        badge: 'گزارش اصلی ۳',
      },
    ];
    const primaryScopes = new Set<CostControlExportScope>(PRIMARY_ORDER.map((p) => p.scope));
    const primaryReports = PRIMARY_ORDER.map((p) => ({
      ...p,
      meta: DOSSIER_REPORTS_CATALOG.find((r) => r.scope === p.scope),
    })).filter((x): x is { scope: CostControlExportScope; label: string; badge: string; meta: (typeof DOSSIER_REPORTS_CATALOG)[number] } => Boolean(x.meta));
    const secondaryReports = DOSSIER_REPORTS_CATALOG.filter((r) => !primaryScopes.has(r.scope));

    return (
      <div className="space-y-5">
        <div className="border-b border-[#E8E5DE] pb-3.5">
          <h3 className="text-base font-bold text-[#1F2933]">
            {primaryOnly ? 'گزارش‌ها و خروجی پرونده پروژه' : 'مرکز گزارش‌های پرونده پروژه'}
          </h3>
          <p className="mt-1 text-xs text-[#64707D]">
            {primaryOnly
              ? 'یکی از ۳ گزارش اصلی پرونده را انتخاب کرده و محتوای کامل آن را داخل نرم‌افزار بررسی کنید؛ سپس در صورت نیاز از همان صفحه خروجی Word، Excel یا PDF دریافت نمایید. مقادیر خالی به‌صورت «ثبت‌نشده» نمایش داده می‌شوند.'
              : 'ابتدا یکی از ۳ گزارش اصلی (یا گزارش‌های تخصصی پایین صفحه) را انتخاب کرده و محتوای کامل آن را داخل نرم‌افزار بررسی کنید؛ سپس در صورت نیاز از همان صفحه خروجی Word، Excel یا PDF دریافت نمایید. مقادیر خالی به‌صورت «ثبت‌نشده» نمایش داده می‌شوند.'}
          </p>
        </div>

        {/* Zero-Re-Entry Calculated Statement & Independent Supervisor Approval Gate */}
        {renderCalculatedStatementPanel()}

        {/* 3 Primary Highlighted Reports */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {primaryReports.map((item) => {
            const countHint = getReportCountHint(item.scope);
            return (
              <button
                key={item.scope}
                type="button"
                onClick={() => {
                  setSelectedScope(item.scope);
                  setFeedback(null);
                  setExportMenuOpen(false);
                }}
                className="flex flex-col items-start justify-between gap-3 rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-4 text-right transition-colors hover:bg-[#E8EFF8] cursor-pointer"
              >
                <div className="w-full space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-[#243B5A] px-2 py-0.5 text-[10px] font-bold text-white">
                      {item.badge}
                    </span>
                    <span className="rounded border border-[#D7D2C6] bg-white px-2 py-0.5 text-[10.5px] tabular-nums text-[#526071]">
                      {countHint || 'ثبت‌نشده'}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-[#1D3250]">{item.label}</div>
                  <p className="text-xs leading-5 text-[#526071]">{item.meta.desc}</p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-3 py-1.5 text-xs font-semibold text-white">
                  <span>مشاهده و بررسی گزارش</span>
                  <ChevronLeft className="h-3.5 w-3.5" />
                </span>
              </button>
            );
          })}
        </div>

        {/* Remaining Specialized Reports (hidden in focused primaryOnly window) */}
        {!primaryOnly && (
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-[#526071]">گزارش‌های تخصصی تکمیلی</h4>
            <div className="divide-y divide-[#ECE7DD] overflow-hidden rounded-xl border border-[#E3DDD1] bg-[#FFFFFF]">
              {secondaryReports.map((item, idx) => {
                const countHint = getReportCountHint(item.scope);
                return (
                  <button
                    key={item.scope}
                    type="button"
                    onClick={() => {
                      setSelectedScope(item.scope);
                      setFeedback(null);
                      setExportMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-4 px-4 py-3 text-right transition-colors hover:bg-[#FAF8F3] cursor-pointer"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#F6F2EA] text-[11px] font-bold tabular-nums text-[#243B5A]">
                        {toPersianDigits(idx + 1)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[#1D3250]">{item.title}</span>
                          <span className="rounded border border-[#E3DDD1] bg-[#FBF9F5] px-2 py-0.5 text-[10.5px] tabular-nums text-[#526071]">
                            {countHint || 'ثبت‌نشده'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] leading-5 text-[#64707D]">{item.desc}</p>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-2.5 py-1 text-[11px] font-semibold text-[#1D3250]">
                      <span className="hidden sm:inline">مشاهده</span>
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ============================================================================
   * VIEW 2: DEDICATED IN-APP REPORT VIEWER WITH FORMAL LETTERHEAD & SINGLE EXPORT
   * ============================================================================ */
  const uniqueWos = summary.allComputedWorkOrders ?? [];
  const amendments = project.contractAmendments ?? [];
  const finCards = [
    { label: 'اعتبار مصوب', value: integratedFinancial.approvedCredit },
    { label: 'اعتبار تخصیص‌یافته', value: integratedFinancial.allocatedCredit },
    { label: 'اعتبار برآوردی موضوعات', value: integratedFinancial.estimatedTopicsCredit },
    { label: 'مبلغ تعهدشده', value: integratedFinancial.committedAmount },
    { label: 'هزینه واقعی دستورکار (یکتا)', value: integratedFinancial.workOrderActualCost },
    { label: 'صورت‌وضعیت ارائه‌شده', value: integratedFinancial.submittedStatementsAmount },
    { label: 'صورت‌وضعیت تأییدشده', value: integratedFinancial.approvedStatementsAmount },
    { label: 'پرداخت‌شده قطعی با سند', value: integratedFinancial.confirmedPaidAmount },
    { label: 'مانده قابل استفاده', value: integratedFinancial.usableRemainingCredit, highlight: true },
  ];

  const renderReportContent = () => {
    switch (selectedScope) {
      /* 1. COMPREHENSIVE DOSSIER REPORT */
      case 'comprehensive-dossier': {
        const sectionsNav = [
          { id: 'sec-specs', label: 'مشخصات پایه' },
          { id: 'sec-stakeholders', label: 'عوامل اجرایی' },
          { id: 'sec-contract', label: 'قرارداد و الحاقیه‌ها' },
          { id: 'sec-financial', label: 'مالی و اعتبارات' },
          { id: 'sec-stages', label: 'مراحل اجرایی' },
          { id: 'sec-topics', label: 'موضوعات' },
          { id: 'sec-wos', label: 'دستورکارها' },
          { id: 'sec-statements', label: 'صورت‌وضعیت و صورت‌جلسات' },
          { id: 'sec-docs', label: 'مکاتبات' },
          { id: 'sec-actions', label: 'اقدامات' },
        ];
        const cs = finLedger.contractSummary;
        return (
          <div className="space-y-6">
            {/* Section quick jump bar */}
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] p-2.5">
              {sectionsNav.map((nav) => (
                <a
                  key={nav.id}
                  href={`#${nav.id}`}
                  className="rounded-md border border-[#E3DDD1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#EEF3F9]"
                >
                  {nav.label}
                </a>
              ))}
            </div>

            {/* Zero-Re-Entry Calculated Statement & Supervisor Final Approval */}
            {renderCalculatedStatementPanel()}

            {/* 1. Base Specs */}
            <section id="sec-specs" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۱. مشخصات پایه پروژه
              </h4>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {[
                  { label: 'کد پروژه', val: project.code },
                  { label: 'نوع پروژه', val: project.type || '—' },
                  { label: 'وضعیت فعلی', val: project.status || '—' },
                  { label: 'محل اجرا', val: project.location || '—' },
                  { label: 'معاونت / حوزه متولی', val: project.responsibleDepartment || '—' },
                  { label: 'محدوده و شرح خدمات', val: project.serviceScope || '—' },
                  {
                    label: 'برنامه زمانی پروژه',
                    val:
                      project.plannedStartDate || project.plannedEndDate
                        ? `${project.plannedStartDate ? formatJalaliDate(project.plannedStartDate) : '—'} تا ${project.plannedEndDate ? formatJalaliDate(project.plannedEndDate) : '—'}`
                        : '—',
                  },
                  {
                    label: 'کد بودجه / سال مالی / منبع اعتبار',
                    val:
                      [
                        budget?.budgetCode || project.budgetCode,
                        budget?.fiscalYear || project.fiscalYear,
                        budget?.fundingSource || project.fundingSource,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—',
                  },
                  {
                    label: 'پیشرفت فیزیکی ثبت‌شده در پرونده',
                    val: `${toPersianDigits(project.physicalProgress ?? 0)}٪`,
                  },
                ].map((row) => (
                  <div key={row.label} className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                    <div className="text-[11px] text-[#64707D]">{row.label}</div>
                    <div className="mt-1 font-semibold text-[#1F2933] tabular-nums">{row.val}</div>
                  </div>
                ))}
              </div>
              {project.description && (
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FFFFFF] p-3 text-xs leading-6 text-[#425264]">
                  <span className="font-semibold text-[#1D3250]">شرح و سوابق پرونده: </span>
                  {project.description}
                </div>
              )}
            </section>

            {/* 2. Stakeholders */}
            <section id="sec-stakeholders" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۲. عوامل اجرایی، کارفرما، پیمانکار، ناظر و مشاور
              </h4>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {[
                  {
                    label: 'کارفرما / واحدهای مرتبط',
                    val: `${project.client || '—'}${project.relatedUnits ? ` (${project.relatedUnits})` : ''}`,
                  },
                  {
                    label: 'پیمانکار / نماینده پیمانکار',
                    val: `${project.contractor || '—'}${project.contractorRepName ? ` · نماینده: ${project.contractorRepName}` : ''}`,
                  },
                  { label: 'ناظر پروژه', val: project.supervisorName || '—' },
                  { label: 'مشاور پروژه', val: project.consultantName || '—' },
                  {
                    label: 'مسئول پیگیری و تلفن تماس',
                    val: `${project.followUpOwner || '—'}${project.contactPhone ? ` (${project.contactPhone})` : ''}`,
                  },
                ].map((row) => (
                  <div key={row.label} className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                    <div className="text-[11px] text-[#64707D]">{row.label}</div>
                    <div className="mt-1 font-semibold text-[#1F2933]">{row.val}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* 3. Contract & Amendments */}
            <section id="sec-contract" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۳. اطلاعات قرارداد و الحاقیه‌ها
              </h4>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">شماره و تاریخ قرارداد</div>
                  <div className="mt-1 font-semibold text-[#1F2933] tabular-nums">
                    {project.contractNumber || '—'}
                    {project.contractDate ? ` · ${formatJalaliDate(project.contractDate)}` : ''}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">مدت و تاریخ ابلاغ</div>
                  <div className="mt-1 font-semibold text-[#1F2933] tabular-nums">
                    {project.contractDuration || '—'}
                    {project.notificationDate ? ` · ابلاغ ${formatJalaliDate(project.notificationDate)}` : ''}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">دستور ابلاغ مدیرعامل</div>
                  <div className="mt-1 font-semibold text-[#1F2933] tabular-nums">
                    {project.ceoOrderNumber || '—'}
                    {project.ceoOrderDate ? ` (${formatJalaliDate(project.ceoOrderDate)})` : ''}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">مبلغ اولیه / اصلاح‌شده قرارداد</div>
                  <div className="mt-1 font-semibold text-[#1D3250] tabular-nums">
                    {formatRialFaSigned(cs.initialContractAmount)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#526071] tabular-nums">
                    اصلاح‌شده: {formatRialFaSigned(cs.modifiedContractAmount)}
                  </div>
                </div>
              </div>
              {amendments.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                  <table className="w-full min-w-[680px] text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                        <th className="px-3 py-2 font-semibold">ردیف</th>
                        <th className="px-3 py-2 font-semibold">شماره الحاقیه</th>
                        <th className="px-3 py-2 font-semibold">عنوان</th>
                        <th className="px-3 py-2 font-semibold">نوع</th>
                        <th className="px-3 py-2 font-semibold">تاریخ</th>
                        <th className="px-3 py-2 font-semibold">تغییر مبلغ</th>
                        <th className="px-3 py-2 font-semibold">تمدید (روز)</th>
                        <th className="px-3 py-2 font-semibold">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE7DD]">
                      {amendments.map((am, idx) => (
                        <tr key={am.id}>
                          <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                          <td className="px-3 py-2 tabular-nums">{am.amendmentNumber || '—'}</td>
                          <td className="px-3 py-2 font-medium text-[#1F2933]">{am.title}</td>
                          <td className="px-3 py-2">{am.type}</td>
                          <td className="px-3 py-2 tabular-nums">
                            {am.date ? formatJalaliDate(am.date) : '—'}
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {formatRialFaSigned(am.amountChange)}
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {am.timeExtensionDays ? toPersianDigits(am.timeExtensionDays) : '—'}
                          </td>
                          <td className="px-3 py-2">
                            {am.approved ? 'مصوب' : 'در انتظار تصویب'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-[#64707D]">الحاقیه‌ای برای این قرارداد ثبت نشده است.</p>
              )}
            </section>

            {/* 4. Financial Ledger (read directly, zero recomputation) */}
            <section id="sec-financial" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۴. اعتبار و اطلاعات مالی اصلی (مستقیماً از دفتر کل مالی پرونده)
              </h4>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs tabular-nums">
                {[
                  { label: 'مبلغ اصلاح‌شده قرارداد', val: cs.modifiedContractAmount },
                  {
                    label: cs.has25PercentAuthorization
                      ? 'سقف مجاز قرارداد (با مجوز ۲۵٪)'
                      : 'سقف مجاز قرارداد (بدون مجوز ۲۵٪)',
                    val: cs.authorizedCeilingAmount,
                  },
                  { label: 'اعتبار مصوب', val: finLedger.approvedCredit },
                  { label: 'اعتبار تخصیص‌یافته', val: finLedger.allocatedCredit },
                  { label: 'تأمین اعتبار', val: finLedger.fundedCredit },
                  { label: 'صورت‌وضعیت‌های تأییدشده', val: finLedger.approvedPayableTotal },
                  { label: 'پرداخت قطعی با سند', val: finLedger.confirmedPaidTotal },
                  {
                    label: 'مانده طلب قطعی پیمانکار',
                    val: finLedger.confirmedContractorPayableBalance,
                    warn: finLedger.confirmedContractorPayableBalance > 0,
                  },
                  {
                    label: 'مانده اعتبار قابل استفاده',
                    val: finLedger.usableRemainingCredit,
                    highlight: true,
                  },
                ].map((c) => (
                  <div
                    key={c.label}
                    className={`rounded-lg border p-3 ${
                      c.highlight
                        ? c.val < 0
                          ? 'border-[#E4B8B8] bg-[#FDF1F1]'
                          : 'border-[#B6D1C2] bg-[#EEF6F1]'
                        : c.warn
                          ? 'border-[#E6D3A7] bg-[#FDF8EC]'
                          : 'border-[#E8E5DE] bg-[#FAF8F3]'
                    }`}
                  >
                    <div className="text-[11px] text-[#526071]">{c.label}</div>
                    <div
                      className={`mt-1 text-sm font-bold ${
                        c.highlight && c.val < 0
                          ? 'text-[#9E3B3B]'
                          : c.highlight
                            ? 'text-[#1E4D38]'
                            : 'text-[#1F2933]'
                      }`}
                    >
                      {formatRialFaSigned(c.val)}
                    </div>
                  </div>
                ))}
              </div>
              {(finLedger.unvoucheredPaymentsTotal > 0 || finLedger.creditOverrunWarning) && (
                <div className="flex items-start gap-2 rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] p-3 text-xs text-[#8E2C2C]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    {finLedger.unvoucheredPaymentsTotal > 0 && (
                      <p>
                        پرداخت‌های بدون شماره سند معتبر ({formatRialFaSigned(finLedger.unvoucheredPaymentsTotal)}) در جمع پرداخت قطعی منظور نشده‌اند.
                      </p>
                    )}
                    {finLedger.creditOverrunWarning && (
                      <p>
                        هشدار: تعهدات یا پرداخت‌های تأییدشده از سقف اعتبار مصوب/تخصیص فراتر رفته است.
                      </p>
                    )}
                  </div>
                </div>
              )}
              {reviewLedgerSummary.totalRows > 0 && (
                <div className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] p-3 text-xs space-y-2">
                  <div className="font-bold text-[#1D3250]">
                    خلاصه دفتر کل رسیدگی دستورکارها ({toPersianDigits(reviewLedgerSummary.totalRows)} پرونده نهایی‌شده یکتا — مستقل از دفتر مالی اصلی و بدون دوباره‌شماری)
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 tabular-nums">
                    <div>
                      <span className="block text-[10.5px] text-[#526071]">اسناد هزینه</span>
                      <span className="font-bold text-[#1F2933]">{formatRialFaSigned(reviewLedgerSummary.totalExpenseDocsAmount)}</span>
                    </div>
                    <div>
                      <span className="block text-[10.5px] text-[#526071]">کارکرد بررسی‌شده</span>
                      <span className="font-bold text-[#1F2933]">{formatRialFaSigned(reviewLedgerSummary.totalReviewedWorkAmount)}</span>
                    </div>
                    <div>
                      <span className="block text-[10.5px] text-[#1E4D38]">کارکرد قابل‌قبول</span>
                      <span className="font-bold text-[#1E4D38]">{formatRialFaSigned(reviewLedgerSummary.totalAcceptedWorkAmount)}</span>
                    </div>
                    <div>
                      <span className="block text-[10.5px] text-[#526071]">صورت‌وضعیت تأییدشده</span>
                      <span className="font-bold text-[#1D3250]">{formatRialFaSigned(reviewLedgerSummary.totalApprovedStatementAmount)}</span>
                    </div>
                    <div>
                      <span className="block text-[10.5px] text-[#526071]">پرداخت قطعی</span>
                      <span className="font-bold text-[#1F2933]">{formatRialFaSigned(reviewLedgerSummary.totalConfirmedPaidAmount)}</span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 5. Execution Stages (dynamic from real project.stages, exact 6 columns!) */}
            <section id="sec-stages" className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                  ۵. مراحل اجرایی و زمان‌بندی ({toPersianDigits(project.stages.length)} مرحله واقعی ثبت‌شده)
                </h4>
                <span className="text-[11px] text-[#64707D]">
                  میانگین پیشرفت مراحل: {formatPercentFa(avgStageProgress, 0)}
                </span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                <table className="w-full min-w-[680px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                      <th className="px-3 py-2 font-semibold">ردیف</th>
                      <th className="px-3 py-2 font-semibold">مرحله اجرایی</th>
                      <th className="px-3 py-2 font-semibold">وضعیت</th>
                      <th className="px-3 py-2 font-semibold">درصد پیشرفت</th>
                      <th className="px-3 py-2 font-semibold">تاریخ اتمام</th>
                      <th className="px-3 py-2 font-semibold">توضیحات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7DD]">
                    {project.stages.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-[#64707D]">
                          مرحله اجرایی برای این پرونده ثبت نشده است.
                        </td>
                      </tr>
                    ) : (
                      project.stages.map((st, idx) => (
                        <tr key={st.id} className={st.enabled === false ? 'bg-[#FAF8F3]/70 text-[#788290]' : ''}>
                          <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                          <td className="px-3 py-2 font-medium text-[#1F2933]">
                            {st.title}
                            {st.enabled === false && (
                              <span className="mr-1.5 text-[10.5px] text-[#788290]">(غیرفعال)</span>
                            )}
                          </td>
                          <td className="px-3 py-2">{st.status}</td>
                          <td className="px-3 py-2 tabular-nums">
                            {st.progressPercent !== undefined
                              ? `${toPersianDigits(st.progressPercent)}٪`
                              : '—'}
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {st.completedDate ? formatJalaliDate(st.completedDate) : '—'}
                          </td>
                          <td className="px-3 py-2 text-[#526071]">{st.notes || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 6. Topics & Activities */}
            <section id="sec-topics" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۶. موضوعات و فعالیت‌ها ({toPersianDigits(summary.itemMetrics.length)})
              </h4>
              {summary.itemMetrics.length === 0 ? (
                <p className="text-xs text-[#64707D]">موضوعی برای این پرونده ثبت نشده است.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                  <table className="w-full min-w-[700px] text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                        <th className="px-3 py-2 font-semibold">ردیف</th>
                        <th className="px-3 py-2 font-semibold">عنوان موضوع</th>
                        <th className="px-3 py-2 font-semibold">پایش / واحد</th>
                        <th className="px-3 py-2 font-semibold">پیشرفت اجرایی</th>
                        <th className="px-3 py-2 font-semibold">اعتبار اولیه</th>
                        <th className="px-3 py-2 font-semibold">هزینه واقعی</th>
                        <th className="px-3 py-2 font-semibold">مانده</th>
                        <th className="px-3 py-2 font-semibold">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE7DD]">
                      {summary.itemMetrics.map((m, idx) => (
                        <tr key={m.item.id}>
                          <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                          <td className="px-3 py-2 font-medium text-[#1F2933]">{m.item.title}</td>
                          <td className="px-3 py-2">{getTrackingModeLabel(m.trackingMode)} · {m.unitLabel}</td>
                          <td className="px-3 py-2 tabular-nums">{formatPercentFa(m.executionProgress, 0)}</td>
                          <td className="px-3 py-2 tabular-nums">{formatRialFaSigned(m.initialTotalCost)}</td>
                          <td className="px-3 py-2 tabular-nums">{formatRialFaSigned(m.consumedTotalCost)}</td>
                          <td className={`px-3 py-2 tabular-nums font-semibold ${m.remainingTotalCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'}`}>
                            {formatRialFaSigned(m.remainingTotalCost)}
                          </td>
                          <td className="px-3 py-2">{m.statusLabel}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 7. Work Orders */}
            <section id="sec-wos" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۷. دستورکارها و سوابق اجرایی ({toPersianDigits(uniqueWos.length)} یکتا)
              </h4>
              {uniqueWos.length === 0 ? (
                <p className="text-xs text-[#64707D]">دستورکاری برای این پرونده ثبت نشده است.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                  <table className="w-full min-w-[740px] text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                        <th className="px-3 py-2 font-semibold">شماره داخلی / نامه</th>
                        <th className="px-3 py-2 font-semibold">تاریخ</th>
                        <th className="px-3 py-2 font-semibold">موضوعات مرتبط</th>
                        <th className="px-3 py-2 font-semibold">عنوان / مناسبت</th>
                        <th className="px-3 py-2 font-semibold">مبلغ کل</th>
                        <th className="px-3 py-2 font-semibold">پیشرفت تأییدشده فنی</th>
                        <th className="px-3 py-2 font-semibold">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE7DD]">
                      {uniqueWos.map((wo) => {
                        const tIds = getEffectiveWorkOrderItemIds(wo);
                        const prog = woProgressMap.get(wo.id);
                        return (
                          <tr key={wo.id}>
                            <td className="px-3 py-2 font-medium tabular-nums text-[#1F2933]">
                              {wo.internalNumber ? `${wo.internalNumber} / ` : ''}
                              {wo.letterNumber || 'بدون شماره'}
                            </td>
                            <td className="px-3 py-2 tabular-nums">
                              {wo.orderDate ? formatJalaliDate(wo.orderDate) : '—'}
                            </td>
                            <td className="px-3 py-2">
                              {tIds.map((id) => topicTitleMap.get(id)).filter(Boolean).join('، ') ||
                                'مستقل (بدون موضوع)'}
                            </td>
                            <td className="px-3 py-2">{wo.title || wo.occasion || '—'}</td>
                            <td className="px-3 py-2 tabular-nums">{formatRialFaSigned(wo.totalCost)}</td>
                            <td className="px-3 py-2 tabular-nums text-[#1D3250]">
                              {prog ? prog.statusLabel : 'غیرقابل محاسبه مقداری'}
                            </td>
                            <td className="px-3 py-2">{getEffectiveWorkOrderStatus(wo)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 8. Statements & Forms */}
            <section id="sec-statements" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۸. صورت‌وضعیت‌ها و صورت‌جلسات ({toPersianDigits(finLedger.statementLedgers.length + projectForms.length)})
              </h4>
              {finLedger.statementLedgers.length === 0 && projectForms.length === 0 ? (
                <p className="text-xs text-[#64707D]">صورت‌وضعیت یا فرم صورت‌جلسه‌ای ثبت نشده است.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                  <table className="w-full min-w-[660px] text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                        <th className="px-3 py-2 font-semibold">نوع</th>
                        <th className="px-3 py-2 font-semibold">شماره</th>
                        <th className="px-3 py-2 font-semibold">عنوان / نوع صورت‌وضعیت</th>
                        <th className="px-3 py-2 font-semibold">تاریخ</th>
                        <th className="px-3 py-2 font-semibold">مبلغ خالص قابل پرداخت</th>
                        <th className="px-3 py-2 font-semibold">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE7DD]">
                      {finLedger.statementLedgers.map((entry) => (
                        <tr key={entry.statement.id}>
                          <td className="px-3 py-2">صورت‌وضعیت</td>
                          <td className="px-3 py-2 tabular-nums">
                            {toPersianDigits(entry.statement.statementNumber)}
                          </td>
                          <td className="px-3 py-2 font-medium text-[#1F2933]">
                            {entry.statement.statementType}
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {entry.statement.receiptDate
                              ? formatJalaliDate(entry.statement.receiptDate)
                              : '—'}
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {formatRialFaSigned(entry.netPayableAmount)}
                          </td>
                          <td className="px-3 py-2">{entry.statement.status}</td>
                        </tr>
                      ))}
                      {projectForms.map((f) => (
                        <tr key={f.id}>
                          <td className="px-3 py-2">فرم / صورت‌جلسه</td>
                          <td className="px-3 py-2 tabular-nums">{toPersianDigits(f.submissionNumber)}</td>
                          <td className="px-3 py-2 font-medium text-[#1F2933]">{f.templateTitle}</td>
                          <td className="px-3 py-2 tabular-nums">
                            {f.submissionDate ? formatJalaliDate(f.submissionDate) : '—'}
                          </td>
                          <td className="px-3 py-2 text-[#788290]">—</td>
                          <td className="px-3 py-2">{f.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 9. Correspondence & Documents */}
            <section id="sec-docs" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۹. مکاتبات و مستندات ({toPersianDigits(projectDocs.length)})
              </h4>
              {projectDocs.length === 0 ? (
                <p className="text-xs text-[#64707D]">مکاتبه یا سندی ثبت نشده است.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                  <table className="w-full min-w-[680px] text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                        <th className="px-3 py-2 font-semibold">نوع سند</th>
                        <th className="px-3 py-2 font-semibold">شماره</th>
                        <th className="px-3 py-2 font-semibold">تاریخ</th>
                        <th className="px-3 py-2 font-semibold">موضوع</th>
                        <th className="px-3 py-2 font-semibold">فرستنده / گیرنده</th>
                        <th className="px-3 py-2 font-semibold">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE7DD]">
                      {projectDocs.map((d) => (
                        <tr key={d.id}>
                          <td className="px-3 py-2">{d.category}</td>
                          <td className="px-3 py-2 tabular-nums">
                            {d.documentNumber || d.systemDocumentNumber || '—'}
                          </td>
                          <td className="px-3 py-2 tabular-nums">
                            {d.date ? formatJalaliDate(d.date) : '—'}
                          </td>
                          <td className="px-3 py-2 font-medium text-[#1F2933]">{d.subject}</td>
                          <td className="px-3 py-2">{d.senderOrReceiver || '—'}</td>
                          <td className="px-3 py-2">{d.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 10. Actions */}
            <section id="sec-actions" className="space-y-2.5">
              <h4 className="border-r-4 border-[#243B5A] pr-2.5 text-sm font-bold text-[#1D3250]">
                ۱۰. اقدامات و پیگیری‌ها ({toPersianDigits(projectActions.length)})
              </h4>
              {projectActions.length === 0 ? (
                <p className="text-xs text-[#64707D]">اقدامی برای این پرونده ثبت نشده است.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                  <table className="w-full min-w-[660px] text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                        <th className="px-3 py-2 font-semibold">عنوان اقدام</th>
                        <th className="px-3 py-2 font-semibold">اولویت</th>
                        <th className="px-3 py-2 font-semibold">وضعیت</th>
                        <th className="px-3 py-2 font-semibold">مهلت</th>
                        <th className="px-3 py-2 font-semibold">نتیجه پیگیری</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE7DD]">
                      {projectActions.map((a) => (
                        <tr key={a.id}>
                          <td className="px-3 py-2 font-medium text-[#1F2933]">{a.title}</td>
                          <td className="px-3 py-2">{a.priority}</td>
                          <td className="px-3 py-2">{a.status}</td>
                          <td className="px-3 py-2 tabular-nums">
                            {a.dueDate ? formatJalaliDate(a.dueDate) : '—'}
                          </td>
                          <td className="px-3 py-2 text-[#526071]">{a.followUpResult || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        );
      }

      /* 2. EXECUTIVE INTEGRATED */
      case 'executive-integrated':
        return (
          <div className="space-y-5">
            <p className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-3.5 text-xs leading-6 text-[#425264]">
              این گزارش نمای یکپارچه ۵ حوزه اصلی کنترل پروژه شامل مراحل اجرایی، موضوعات و فعالیت‌ها، کنترل مصرف و هزینه، اقدامات و مکاتبات مرتبط را ارائه می‌دهد. ارقام مالی پروژه‌های مرتبط در این گزارش ادغام یا دوباره‌شماری نشده‌اند.
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">مراحل / میانگین پیشرفت</div>
                <div className="mt-1 font-bold text-[#1D3250] tabular-nums">
                  {toPersianDigits(project.stages.length)} مرحله · {formatPercentFa(avgStageProgress, 0)}
                </div>
              </div>
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">موضوعات فعال / تکمیل</div>
                <div className="mt-1 font-bold text-[#1D3250] tabular-nums">
                  {toPersianDigits(summary.activeItemsCount)} / {toPersianDigits(summary.completedItemsCount)}
                </div>
              </div>
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">اقدامات باز / سررسیدگذشته</div>
                <div className="mt-1 font-bold text-[#1D3250] tabular-nums">
                  {toPersianDigits(openActionsCount)} / {toPersianDigits(overdueActionsCount)}
                </div>
              </div>
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">مکاتبات نیازمند پیگیری</div>
                <div className="mt-1 font-bold text-[#785616] tabular-nums">
                  {toPersianDigits(pendingDocsCount)}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs tabular-nums">
              <div className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] p-3">
                <div className="text-[11px] text-[#526071]">کارکرد واقعی ثبت‌شده (گزارش اجرا)</div>
                <div className="mt-1 font-bold text-[#1D3250]">
                  {formatRialFaSigned(executionSummary.totalRecordedAmount)}
                </div>
              </div>
              <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-3">
                <div className="text-[11px] text-[#1E4D38]">کارکرد تأییدشده فنی</div>
                <div className="mt-1 font-bold text-[#1E4D38]">
                  {formatRialFaSigned(executionSummary.totalApprovedAmount)}
                </div>
              </div>
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">میانگین پیشرفت تأییدشده دستورکارها</div>
                <div className="mt-1 font-bold text-[#1D3250]">
                  {avgApprovedWoProgress
                    ? `${formatPercentFa(avgApprovedWoProgress.avg, 1)} (${toPersianDigits(avgApprovedWoProgress.count)} دستورکار)`
                    : 'غیرقابل محاسبه'}
                </div>
              </div>
            </div>
            {hasDossierWorkWithoutExecReports && (
              <div className="flex items-start gap-2 rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-2.5 text-xs text-[#785616]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  در پرونده‌های رسیدگی کارکرد کمی ثبت شده است، اما هنوز هیچ «گزارش انجام کار» تأیید فنی‌شده‌ای برای این پروژه ثبت نشده؛ بنابراین کارکرد تأییدشده فنی و پیشرفت دستورکارها از اسناد هزینه یا مقادیر دستی پرونده رسیدگی محاسبه نمی‌شوند.
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2 grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs tabular-nums">
                {finCards.map((c) => (
                  <div key={c.label} className={`rounded-lg border p-2.5 ${c.highlight ? 'border-[#B6D1C2] bg-[#EEF6F1]' : 'border-[#E8E5DE] bg-[#FAF8F3]'}`}>
                    <div className="text-[11px] text-[#526071]">{c.label}</div>
                    <div className="mt-1 font-bold text-[#1F2933]">{formatRialFaSigned(c.value)}</div>
                  </div>
                ))}
              </div>
              <CostControlDonutChart
                title="مصرف و مانده اعتبار موضوعات (ریال)"
                unit="rial"
                size="sm"
                initialTotal={summary.totalInitialCost}
                consumed={summary.totalConsumedCost}
                remaining={summary.totalRemainingCost}
                consumedPercent={summary.costConsumedPercent}
                remainingPercent={summary.costRemainingPercent}
              />
            </div>
            {insights.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#1D3250]">هشدارها و نکات مدیریتی</h4>
                <div className="space-y-1.5">
                  {insights.map((ins) => (
                    <div key={ins.id} className="flex items-start gap-2 rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-2.5 text-xs text-[#785616]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span><strong>{ins.title}:</strong> {ins.detail}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[700px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-3 py-2 font-semibold">موضوع / سرفصل</th>
                    <th className="px-3 py-2 font-semibold">شیوه پایش</th>
                    <th className="px-3 py-2 font-semibold">واحد</th>
                    <th className="px-3 py-2 font-semibold">پیشرفت اجرایی</th>
                    <th className="px-3 py-2 font-semibold">اعتبار اولیه</th>
                    <th className="px-3 py-2 font-semibold">هزینه واقعی</th>
                    <th className="px-3 py-2 font-semibold">مانده اعتبار</th>
                    <th className="px-3 py-2 font-semibold">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {summary.activeMetrics.length === 0 ? (
                    <tr><td colSpan={8} className="px-3 py-6 text-center text-[#64707D]">هنوز موضوعی ثبت نشده است.</td></tr>
                  ) : summary.activeMetrics.map((m) => (
                    <tr key={m.item.id}>
                      <td className="px-3 py-2 font-medium">{m.item.title}</td>
                      <td className="px-3 py-2">{getTrackingModeLabel(m.trackingMode)}</td>
                      <td className="px-3 py-2">{m.unitLabel}</td>
                      <td className="px-3 py-2 tabular-nums">{formatPercentFa(m.executionProgress, 0)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatRialFaSigned(m.initialTotalCost)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatRialFaSigned(m.consumedTotalCost)}</td>
                      <td className={`px-3 py-2 tabular-nums font-semibold ${m.remainingTotalCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'}`}>{formatRialFaSigned(m.remainingTotalCost)}</td>
                      <td className="px-3 py-2">{m.statusLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );

      /* 3. STAGES SCHEDULE */
      case 'stages-schedule': {
        const completedCount = project.stages.filter((s) => s.status === 'انجام‌شده').length;
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">کل مراحل</div>
                <div className="mt-1 text-base font-bold tabular-nums">{toPersianDigits(project.stages.length)}</div>
              </div>
              <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-3">
                <div className="text-[11px] text-[#1E4D38]">تکمیل‌شده</div>
                <div className="mt-1 text-base font-bold tabular-nums text-[#1E4D38]">{toPersianDigits(completedCount)}</div>
              </div>
              <div className="rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] p-3">
                <div className="text-[11px] text-[#8E2C2C]">دارای تأخیر</div>
                <div className="mt-1 text-base font-bold tabular-nums text-[#8E2C2C]">{toPersianDigits(delayedStagesCount)}</div>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[820px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-3 py-2 font-semibold">ردیف</th>
                    <th className="px-3 py-2 font-semibold">عنوان مرحله</th>
                    <th className="px-3 py-2 font-semibold">وضعیت</th>
                    <th className="px-3 py-2 font-semibold">پیشرفت</th>
                    <th className="px-3 py-2 font-semibold">شروع برنامه / واقعی</th>
                    <th className="px-3 py-2 font-semibold">پایان برنامه / واقعی</th>
                    <th className="px-3 py-2 font-semibold">تأخیر (روز)</th>
                    <th className="px-3 py-2 font-semibold">مسئول / مجری</th>
                    <th className="px-3 py-2 font-semibold">علت تأخیر / اقدام اصلاحی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {project.stages.length === 0 ? (
                    <tr><td colSpan={9} className="px-3 py-6 text-center text-[#64707D]">مرحله‌ای ثبت نشده است.</td></tr>
                  ) : project.stages.map((st, idx) => {
                    const ext = stageCtrlMap.get(st.id);
                    return (
                      <tr key={st.id}>
                        <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                        <td className="px-3 py-2 font-medium text-[#1F2933]">{st.title}</td>
                        <td className="px-3 py-2">{st.status}</td>
                        <td className="px-3 py-2 tabular-nums">{formatPercentFa(st.progressPercent ?? 0, 0)}</td>
                        <td className="px-3 py-2 tabular-nums">
                          {`${st.startDate ? formatJalaliDate(st.startDate) : '—'} / ${ext?.actualStartDate ? formatJalaliDate(ext.actualStartDate) : '—'}`}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {`${st.plannedEndDate ? formatJalaliDate(st.plannedEndDate) : '—'} / ${st.completedDate ? formatJalaliDate(st.completedDate) : '—'}`}
                        </td>
                        <td className={`px-3 py-2 tabular-nums font-semibold ${(st.delayDays ?? 0) > 0 ? 'text-[#9E3B3B]' : ''}`}>
                          {toPersianDigits(st.delayDays ?? 0)}
                        </td>
                        <td className="px-3 py-2">
                          {[st.responsibleName, ext?.executorName].filter(Boolean).join(' / ') || '—'}
                        </td>
                        <td className="px-3 py-2">
                          {[ext?.delayReason || st.delayReason, ext?.correctiveAction || st.correctiveAction]
                            .filter(Boolean)
                            .join(' — ') || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      }

      /* 4. TOPICS & ACTIVITIES */
      case 'topics-activities':
        return (
          <div className="space-y-4">
            <p className="text-xs text-[#64707D]">
              درصد پیشرفت اجرایی هر موضوع مستقل از پیشرفت مراحل اجرایی و درصد مصرف مالی است.
            </p>
            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[820px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-3 py-2 font-semibold">ردیف</th>
                    <th className="px-3 py-2 font-semibold">عنوان موضوع</th>
                    <th className="px-3 py-2 font-semibold">نوع فعالیت</th>
                    <th className="px-3 py-2 font-semibold">شیوه پایش</th>
                    <th className="px-3 py-2 font-semibold">واحد</th>
                    <th className="px-3 py-2 font-semibold">پیشرفت اجرایی</th>
                    <th className="px-3 py-2 font-semibold">مسئول / مجری</th>
                    <th className="px-3 py-2 font-semibold">مراحل مرتبط</th>
                    <th className="px-3 py-2 font-semibold">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {summary.itemMetrics.length === 0 ? (
                    <tr><td colSpan={9} className="px-3 py-6 text-center text-[#64707D]">موضوعی ثبت نشده است.</td></tr>
                  ) : summary.itemMetrics.map((m, idx) => (
                    <tr key={m.item.id}>
                      <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                      <td className="px-3 py-2 font-medium text-[#1F2933]">{m.item.title}</td>
                      <td className="px-3 py-2">{m.item.activityType || '—'}</td>
                      <td className="px-3 py-2">{getTrackingModeLabel(m.trackingMode)}</td>
                      <td className="px-3 py-2">{m.unitLabel}</td>
                      <td className="px-3 py-2 tabular-nums">{formatPercentFa(m.executionProgress, 0)}</td>
                      <td className="px-3 py-2">{[m.item.responsibleName, m.item.executorName].filter(Boolean).join(' / ') || '—'}</td>
                      <td className="px-3 py-2">{(m.item.linkedStageIds ?? []).map((id) => stageTitleMap.get(id)).filter(Boolean).join('، ') || '—'}</td>
                      <td className="px-3 py-2">{m.statusLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );

      /* 5. FULL COST CONTROL */
      case 'full-project':
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2 grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">جمع اعتبار اولیه موضوعات</div>
                  <div className="mt-1 text-sm font-bold">{formatRialFaSigned(summary.totalInitialCost)}</div>
                </div>
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">مبلغ دستورکارهای تخصیص‌یافته</div>
                  <div className="mt-1 text-sm font-bold text-[#1D3250]">{formatRialFaSigned(summary.totalConsumedCost)}</div>
                </div>
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">مانده اعتبار اولیه موضوعات</div>
                  <div className={`mt-1 text-sm font-bold ${summary.totalRemainingCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'}`}>
                    {formatRialFaSigned(summary.totalRemainingCost)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">درصد مصرف مالی موضوعات</div>
                  <div className="mt-1 text-sm font-bold">{formatPercentFa(summary.costConsumedPercent)}</div>
                </div>
              </div>
              {summary.activeMetrics.length === 0 ? (
                <div className="flex items-center justify-center rounded-xl border border-dashed border-[#D7D2C6] bg-[#FAF8F3] p-4 text-center text-xs text-[#64707D]">
                  داده‌ای برای رسم نمودار مصرف و مانده اعتبار ثبت نشده است.
                </div>
              ) : (
                <CostControlDonutChart
                  title="نمودار مصرف و مانده اعتبار موضوعات (ریال)"
                  unit="rial"
                  size="sm"
                  initialTotal={summary.totalInitialCost}
                  consumed={summary.totalConsumedCost}
                  remaining={summary.totalRemainingCost}
                  consumedPercent={summary.costConsumedPercent}
                  remainingPercent={summary.costRemainingPercent}
                />
              )}
            </div>

            {summary.allWarnings.length > 0 && (
              <div className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-3 space-y-1 text-xs text-[#785616]">
                <div className="font-bold">هشدارها و کنترل‌های مغایرت فعال ({toPersianDigits(summary.allWarnings.length)})</div>
                {summary.allWarnings.slice(0, 10).map((w) => (
                  <div key={w.id}>• {w.message}</div>
                ))}
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[1020px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-2.5 py-2 font-semibold">ردیف</th>
                    <th className="px-2.5 py-2 font-semibold">موضوع</th>
                    <th className="px-2.5 py-2 font-semibold">توضیحات آنالیز</th>
                    <th className="px-2.5 py-2 font-semibold">مقدار اولیه موضوع</th>
                    <th className="px-2.5 py-2 font-semibold">اعتبار اولیه موضوع (ریال)</th>
                    <th className="px-2.5 py-2 font-semibold">بهای واحد اولیه (ریال)</th>
                    <th className="px-2.5 py-2 font-semibold">مقدار تخصیص‌یافته دستورکارها</th>
                    <th className="px-2.5 py-2 font-semibold">مانده مقدار موضوع</th>
                    <th className="px-2.5 py-2 font-semibold">مبلغ دستورکارهای تخصیص‌یافته (ریال)</th>
                    <th className="px-2.5 py-2 font-semibold">مانده اعتبار اولیه (ریال)</th>
                    <th className="px-2.5 py-2 font-semibold">توضیحات مدیریتی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {summary.activeMetrics.length === 0 ? (
                    <tr><td colSpan={11} className="px-3 py-6 text-center text-[#64707D]">موضوعی برای کنترل مصرف ثبت نشده است.</td></tr>
                  ) : (
                    <>
                      {summary.activeMetrics.map((m, idx) => (
                        <tr key={m.item.id}>
                          <td className="px-2.5 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                          <td className="px-2.5 py-2 font-medium text-[#1F2933]">{m.item.title}</td>
                          <td className="px-2.5 py-2">{m.item.analysisNote || '—'}</td>
                          <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(m.initialQuantity, 2)} {m.unitLabel}</td>
                          <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(Math.round(m.initialTotalCost), 0)}</td>
                          <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(m.initialUnitCost !== null ? Math.round(m.initialUnitCost) : null, 0)}</td>
                          <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(m.consumedQuantity, 2)}</td>
                          <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(m.remainingQuantity, 2)}</td>
                          <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(Math.round(m.consumedTotalCost), 0)}</td>
                          <td className={`px-2.5 py-2 tabular-nums font-semibold ${m.remainingTotalCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'}`}>
                            {formatNumberFaSigned(Math.round(m.remainingTotalCost), 0)}
                          </td>
                          <td className="px-2.5 py-2">{m.item.managementNote || '—'}</td>
                        </tr>
                      ))}
                      <tr className="bg-[#F6F2EA] font-bold">
                        <td className="px-2.5 py-2"></td>
                        <td className="px-2.5 py-2">جمع کل</td>
                        <td className="px-2.5 py-2">{toPersianDigits(summary.activeItemsCount)} موضوع فعال</td>
                        <td className="px-2.5 py-2 tabular-nums">{summary.hasHeterogeneousUnits ? 'ترکیبی' : formatNumberFaSigned(summary.totalInitialQuantity, 2)}</td>
                        <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(Math.round(summary.totalInitialCost), 0)}</td>
                        <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(summary.weightedAverageUnitCost !== null ? Math.round(summary.weightedAverageUnitCost) : null, 0)}</td>
                        <td className="px-2.5 py-2 tabular-nums">{summary.hasHeterogeneousUnits ? '—' : formatNumberFaSigned(summary.totalConsumedQuantity, 2)}</td>
                        <td className="px-2.5 py-2 tabular-nums">{summary.hasHeterogeneousUnits ? '—' : formatNumberFaSigned(summary.totalRemainingQuantity, 2)}</td>
                        <td className="px-2.5 py-2 tabular-nums">{formatNumberFaSigned(Math.round(summary.totalConsumedCost), 0)}</td>
                        <td className={`px-2.5 py-2 tabular-nums ${summary.totalRemainingCost < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'}`}>
                          {formatNumberFaSigned(Math.round(summary.totalRemainingCost), 0)}
                        </td>
                        <td className="px-2.5 py-2 text-[11px] font-normal">
                          {summary.hasHeterogeneousUnits ? 'جمع واحدهای ناهمگون انجام نشد' : 'قیمت واحد جمع: میانگین وزنی'}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );

      /* 6. FINANCIAL & CREDITS */
      case 'financial-credits':
        return (
          <div className="space-y-4">
            <p className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-3 text-xs text-[#425264]">
              تفکیک کامل ۹ شاخص مالی پروژه بر اساس اعتبار مصوب، تخصیص‌یافته، برآورد موضوعات، تعهدشده، هزینه واقعی دستورکارهای غیرلغو (یکتا)، صورت‌وضعیت‌ها و پرداخت قطعی.
            </p>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2 overflow-x-auto rounded-lg border border-[#E3DDD1]">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                      <th className="px-3 py-2 font-semibold">ردیف</th>
                      <th className="px-3 py-2 font-semibold">شاخص مالی</th>
                      <th className="px-3 py-2 font-semibold">مبلغ (ریال)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7DD]">
                    {finCards.map((c, idx) => (
                      <tr key={c.label} className={c.highlight ? 'bg-[#EEF6F1] font-bold' : ''}>
                        <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                        <td className="px-3 py-2">{c.label}</td>
                        <td className={`px-3 py-2 tabular-nums font-semibold ${c.value < 0 ? 'text-[#9E3B3B]' : ''}`}>
                          {formatRialFaSigned(c.value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <CostControlDonutChart
                title="مصرف دستورکار در برابر اعتبار برآوردی موضوعات"
                unit="rial"
                size="sm"
                initialTotal={summary.totalInitialCost}
                consumed={summary.totalConsumedCost}
                remaining={summary.totalRemainingCost}
                consumedPercent={summary.costConsumedPercent}
                remainingPercent={summary.costRemainingPercent}
              />
            </div>
            <div className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] p-3.5 space-y-2 text-xs">
              <div className="font-bold text-[#1D3250]">
                دفتر کل رسیدگی به کارکرد و هزینه دستورکارها ({toPersianDigits(reviewLedgerSummary.totalRows)} پرونده نهایی‌شده یکتا — مستقل از دفتر کل مالی اصلی و بدون دوباره‌شماری)
              </div>
              {reviewLedgerSummary.totalRows === 0 ? (
                <p className="text-[#526071]">
                  هنوز پرونده رسیدگی نهایی‌شده‌ای برای این پروژه به دفتر کل رسیدگی منتقل نشده است.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 tabular-nums">
                  <div className="rounded-lg border border-[#DCE4EF] bg-white p-2.5">
                    <div className="text-[10.5px] text-[#526071]">اسناد هزینه</div>
                    <div className="mt-0.5 font-bold text-[#1F2933]">{formatRialFaSigned(reviewLedgerSummary.totalExpenseDocsAmount)}</div>
                  </div>
                  <div className="rounded-lg border border-[#DCE4EF] bg-white p-2.5">
                    <div className="text-[10.5px] text-[#526071]">کارکرد بررسی‌شده</div>
                    <div className="mt-0.5 font-bold text-[#1F2933]">{formatRialFaSigned(reviewLedgerSummary.totalReviewedWorkAmount)}</div>
                  </div>
                  <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-2.5">
                    <div className="text-[10.5px] text-[#1E4D38]">کارکرد قابل‌قبول</div>
                    <div className="mt-0.5 font-bold text-[#1E4D38]">{formatRialFaSigned(reviewLedgerSummary.totalAcceptedWorkAmount)}</div>
                  </div>
                  <div className="rounded-lg border border-[#DCE4EF] bg-white p-2.5">
                    <div className="text-[10.5px] text-[#1D3250]">صورت‌وضعیت تأییدشده</div>
                    <div className="mt-0.5 font-bold text-[#1D3250]">{formatRialFaSigned(reviewLedgerSummary.totalApprovedStatementAmount)}</div>
                  </div>
                  <div className="rounded-lg border border-[#DCE4EF] bg-white p-2.5">
                    <div className="text-[10.5px] text-[#526071]">پرداخت قطعی</div>
                    <div className="mt-0.5 font-bold text-[#1F2933]">{formatRialFaSigned(reviewLedgerSummary.totalConfirmedPaidAmount)}</div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );

      /* 7. WORK ORDERS LIST */
      case 'work-orders-list':
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs tabular-nums">
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">تعداد کل دستورکارها (یکتا)</div>
                <div className="mt-1 text-base font-bold">{toPersianDigits(summary.totalWorkOrdersCount)}</div>
              </div>
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">دستورکارهای مستقل (بدون موضوع)</div>
                <div className="mt-1 text-base font-bold">{toPersianDigits(summary.standaloneWorkOrdersCount ?? 0)}</div>
              </div>
              <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] p-3">
                <div className="text-[11px] text-[#1D3250]">جمع کل هزینه دستورکارهای غیرلغو (یکتا)</div>
                <div className="mt-1 text-sm font-bold text-[#1D3250]">{formatRialFaSigned(uniqueWoCost)}</div>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[900px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-3 py-2 font-semibold">موضوعات مرتبط</th>
                    <th className="px-3 py-2 font-semibold">شماره داخلی / نامه</th>
                    <th className="px-3 py-2 font-semibold">تاریخ</th>
                    <th className="px-3 py-2 font-semibold">مقدار</th>
                    <th className="px-3 py-2 font-semibold">هزینه واحد</th>
                    <th className="px-3 py-2 font-semibold">مبلغ کل</th>
                    <th className="px-3 py-2 font-semibold">وضعیت</th>
                    <th className="px-3 py-2 font-semibold">مراحل مرتبط</th>
                    <th className="px-3 py-2 font-semibold">مکاتبات مرتبط</th>
                    <th className="px-3 py-2 font-semibold">عنوان / مناسبت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {uniqueWos.length === 0 ? (
                    <tr><td colSpan={10} className="px-3 py-6 text-center text-[#64707D]">دستورکاری ثبت نشده است.</td></tr>
                  ) : uniqueWos.map((wo) => {
                    const tIds = getEffectiveWorkOrderItemIds(wo);
                    const sIds = getEffectiveWorkOrderStageIds(wo);
                    const dIds = getEffectiveWorkOrderDocumentIds(wo);
                    return (
                      <tr key={wo.id}>
                        <td className="px-3 py-2">{tIds.map((id) => topicTitleMap.get(id)).filter(Boolean).join('، ') || 'مستقل (بدون موضوع)'}</td>
                        <td className="px-3 py-2 tabular-nums font-medium">{wo.internalNumber ? `${wo.internalNumber} / ` : ''}{wo.letterNumber || '—'}</td>
                        <td className="px-3 py-2 tabular-nums">{wo.orderDate ? formatJalaliDate(wo.orderDate) : '—'}</td>
                        <td className="px-3 py-2 tabular-nums">{formatNumberFaSigned(wo.quantity, 2)} {wo.unit || ''}</td>
                        <td className="px-3 py-2 tabular-nums">{formatRialFaSigned(wo.unitCost)}</td>
                        <td className="px-3 py-2 tabular-nums font-semibold">{formatRialFaSigned(wo.totalCost)}</td>
                        <td className="px-3 py-2">{getEffectiveWorkOrderStatus(wo)}</td>
                        <td className="px-3 py-2">{sIds.map((id) => stageTitleMap.get(id)).filter(Boolean).join('، ') || '—'}</td>
                        <td className="px-3 py-2">{dIds.map((id) => docLabelMap.get(id)).filter(Boolean).join('، ') || '—'}</td>
                        <td className="px-3 py-2">{wo.title || wo.occasion || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );

      /* 8. CORRESPONDENCE & DOCS */
      case 'correspondence-tracking':
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">کل مکاتبات و مستندات</div>
                <div className="mt-1 text-base font-bold tabular-nums">{toPersianDigits(projectDocs.length)}</div>
              </div>
              <div className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-3">
                <div className="text-[11px] text-[#785616]">نیازمند پیگیری</div>
                <div className="mt-1 text-base font-bold tabular-nums text-[#785616]">{toPersianDigits(pendingDocsCount)}</div>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[780px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-3 py-2 font-semibold">ردیف</th>
                    <th className="px-3 py-2 font-semibold">نوع سند</th>
                    <th className="px-3 py-2 font-semibold">شماره نامه</th>
                    <th className="px-3 py-2 font-semibold">تاریخ</th>
                    <th className="px-3 py-2 font-semibold">موضوع</th>
                    <th className="px-3 py-2 font-semibold">فرستنده / گیرنده</th>
                    <th className="px-3 py-2 font-semibold">وضعیت</th>
                    <th className="px-3 py-2 font-semibold">پیوندها</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {projectDocs.length === 0 ? (
                    <tr><td colSpan={8} className="px-3 py-6 text-center text-[#64707D]">سندی ثبت نشده است.</td></tr>
                  ) : projectDocs.map((d, idx) => {
                    const lnk = docLinkMap.get(d.id);
                    const linked = [
                      ...(lnk?.stageIds ?? []).map((id) => stageTitleMap.get(id)).filter(Boolean),
                      ...(lnk?.itemIds ?? []).map((id) => topicTitleMap.get(id)).filter(Boolean),
                    ];
                    return (
                      <tr key={d.id}>
                        <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                        <td className="px-3 py-2">{d.category}</td>
                        <td className="px-3 py-2 tabular-nums">{d.documentNumber || d.systemDocumentNumber || '—'}</td>
                        <td className="px-3 py-2 tabular-nums">{d.date ? formatJalaliDate(d.date) : '—'}</td>
                        <td className="px-3 py-2 font-medium text-[#1F2933]">{d.subject}</td>
                        <td className="px-3 py-2">{d.senderOrReceiver || '—'}</td>
                        <td className="px-3 py-2">{d.status}</td>
                        <td className="px-3 py-2">{linked.join('، ') || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );

      /* 9. ACTIONS */
      case 'actions-tracking':
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-[#E8E5DE] bg-[#FAF8F3] p-3">
                <div className="text-[11px] text-[#64707D]">کل اقدامات</div>
                <div className="mt-1 text-base font-bold tabular-nums">{toPersianDigits(projectActions.length)}</div>
              </div>
              <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] p-3">
                <div className="text-[11px] text-[#1D3250]">اقدامات باز</div>
                <div className="mt-1 text-base font-bold tabular-nums text-[#1D3250]">{toPersianDigits(openActionsCount)}</div>
              </div>
              <div className="rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] p-3">
                <div className="text-[11px] text-[#8E2C2C]">سررسیدگذشته</div>
                <div className="mt-1 text-base font-bold tabular-nums text-[#8E2C2C]">{toPersianDigits(overdueActionsCount)}</div>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[740px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-3 py-2 font-semibold">ردیف</th>
                    <th className="px-3 py-2 font-semibold">عنوان اقدام</th>
                    <th className="px-3 py-2 font-semibold">اولویت</th>
                    <th className="px-3 py-2 font-semibold">وضعیت</th>
                    <th className="px-3 py-2 font-semibold">مهلت</th>
                    <th className="px-3 py-2 font-semibold">نتیجه پیگیری</th>
                    <th className="px-3 py-2 font-semibold">پیوندها</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {projectActions.length === 0 ? (
                    <tr><td colSpan={7} className="px-3 py-6 text-center text-[#64707D]">اقدامی ثبت نشده است.</td></tr>
                  ) : projectActions.map((a, idx) => {
                    const lnk = actionLinkMap.get(a.id);
                    const linked = [
                      ...(lnk?.stageIds ?? []).map((id) => stageTitleMap.get(id)).filter(Boolean),
                      ...(lnk?.itemIds ?? []).map((id) => topicTitleMap.get(id)).filter(Boolean),
                    ];
                    return (
                      <tr key={a.id}>
                        <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                        <td className="px-3 py-2 font-medium text-[#1F2933]">{a.title}</td>
                        <td className="px-3 py-2">{a.priority}</td>
                        <td className="px-3 py-2">{a.status}</td>
                        <td className="px-3 py-2 tabular-nums">{a.dueDate ? formatJalaliDate(a.dueDate) : '—'}</td>
                        <td className="px-3 py-2">{a.followUpResult || '—'}</td>
                        <td className="px-3 py-2">{linked.join('، ') || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );

      /* 10. RELATED PROJECTS */
      case 'related-projects':
      default:
        return (
          <div className="space-y-4">
            <p className="rounded-lg border border-[#E3DDD1] bg-[#FAF8F3] p-3 text-xs text-[#425264]">
              ارتباطات ثبت‌شده صرفاً پیوند اطلاعاتی دوطرفه هستند و هیچ ادغام داده یا دوباره‌شماری مالی بین پروژه‌ها ایجاد نمی‌کنند.
            </p>
            <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
              <table className="w-full min-w-[700px] text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                    <th className="px-3 py-2 font-semibold">ردیف</th>
                    <th className="px-3 py-2 font-semibold">پروژه مبدأ</th>
                    <th className="px-3 py-2 font-semibold">نوع ارتباط</th>
                    <th className="px-3 py-2 font-semibold">پروژه مقصد</th>
                    <th className="px-3 py-2 font-semibold">وضعیت</th>
                    <th className="px-3 py-2 font-semibold">تاریخ ثبت</th>
                    <th className="px-3 py-2 font-semibold">شرح</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {relations.length === 0 ? (
                    <tr><td colSpan={7} className="px-3 py-6 text-center text-[#64707D]">ارتباطی با سایر پروژه‌ها ثبت نشده است.</td></tr>
                  ) : relations.map((r, idx) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 tabular-nums">{toPersianDigits(idx + 1)}</td>
                      <td className="px-3 py-2">{projLabelMap.get(r.sourceProjectId) || r.sourceProjectId}</td>
                      <td className="px-3 py-2 font-medium text-[#1D3250]">{r.type}</td>
                      <td className="px-3 py-2">{projLabelMap.get(r.targetProjectId) || r.targetProjectId}</td>
                      <td className="px-3 py-2">{r.status}</td>
                      <td className="px-3 py-2 tabular-nums">{r.registeredDate ? formatJalaliDate(r.registeredDate) : '—'}</td>
                      <td className="px-3 py-2">{r.description || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Return Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setSelectedScope(null);
            setExportMenuOpen(false);
            setFeedback(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3.5 py-2 text-xs font-semibold text-[#243B5A] hover:bg-[#F2EEE6] cursor-pointer"
        >
          <ArrowRight className="h-3.5 w-3.5" />
          بازگشت به فهرست گزارش‌ها
        </button>
        <span className="text-[11px] text-[#64707D]">
          مشاهده مستقیم اطلاعات واقعی پرونده پیش از دریافت خروجی
        </span>
      </div>

      {/* Formal Administrative Report Sheet */}
      <article className="overflow-hidden rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] shadow-xs">
        {/* Official Report Letterhead */}
        <header className="border-b-2 border-[#243B5A] bg-[#FAF8F3] px-5 py-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-bold text-[#243B5A]">
                {letterhead.organizationName || 'اداره گلزار شهدا'}
              </div>
              <div className="text-[11px] font-medium text-[#526071]">
                {letterhead.unitName || 'دفتر فنی و عمرانی'}
              </div>
              <h3 className="pt-1 text-lg font-bold text-[#1F2933]">{activeMeta.title}</h3>
            </div>
            <div className="space-y-1 rounded-lg border border-[#E3DDD1] bg-white px-3.5 py-2.5 text-xs">
              <div>
                <span className="text-[#64707D]">نام پروژه: </span>
                <span className="font-bold text-[#1F2933]">{project.title}</span>
              </div>
              <div>
                <span className="text-[#64707D]">کد پروژه: </span>
                <span className="font-bold tabular-nums text-[#243B5A]">{project.code}</span>
              </div>
              <div>
                <span className="text-[#64707D]">آخرین به‌روزرسانی: </span>
                <span className="tabular-nums text-[#334155]">
                  {formatJalaliDateTime(lastUpdatedIso)}
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* Full In-App Content */}
        <div className="p-5">{renderReportContent()}</div>

        {/* Footer with SINGLE Export Dropdown Button */}
        <footer className="border-t border-[#E3DDD1] bg-[#FAF8F3] px-5 py-4 space-y-3">
          {feedback && (
            <div
              role={feedback.ok ? 'status' : 'alert'}
              className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${
                feedback.ok
                  ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
                  : 'border-[#E4B8B8] bg-[#FDF1F1] text-[#8E2C2C]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedScope(null);
                setExportMenuOpen(false);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#526071] hover:text-[#243B5A] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 rotate-180" />
              بازگشت به فهرست گزارش‌ها
            </button>

            <div className="relative" ref={menuContainerRef}>
              {exportMenuOpen && (
                <div
                  role="menu"
                  aria-label="انتخاب قالب خروجی گزارش"
                  className="absolute bottom-full left-0 mb-2 w-64 overflow-hidden rounded-xl border border-[#D7D2C6] bg-white shadow-lg z-20"
                >
                  <div className="border-b border-[#ECE7DD] bg-[#FAF8F3] px-3.5 py-2 text-[11px] font-semibold text-[#526071]">
                    انتخاب قالب فایل «{activeMeta.title}»
                  </div>
                  <div className="divide-y divide-[#F0ECE2]">
                    {FORMAT_OPTIONS.map((opt) => (
                      <button
                        key={opt.format}
                        type="button"
                        role="menuitem"
                        onClick={() => void handleExportCurrentReport(opt.format)}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-right transition-colors hover:bg-[#EEF3F9] cursor-pointer"
                      >
                        {opt.icon}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#1F2933]">{opt.label}</div>
                          <div className="text-[11px] text-[#64707D]">{opt.desc}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={Boolean(exportingFormat)}
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                onClick={() => setExportMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#243B5A] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#1D3250] disabled:opacity-60 cursor-pointer"
              >
                {exportingFormat ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>در حال تهیه {exportingFormat.toUpperCase()}...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    <span>دریافت خروجی</span>
                    <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
};
