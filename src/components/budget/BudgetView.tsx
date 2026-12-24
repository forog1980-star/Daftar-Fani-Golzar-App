import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  Edit2,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Lightbulb,
  ListChecks,
  MapPin,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import {
  BudgetProposal,
  DiscrepancyComparison,
  OverrideAuditEntry,
  PaymentRecord,
  Project,
  ProjectBudget,
  ProposalImageItem,
} from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import {
  formatAmount,
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatPercent,
  formatFileSize,
  formatGroupedNumericString,
  formatJalaliDate,
  formatRial,
  generateId,
  todayIsoDate,
  toPersianDigits,
} from '../../utils/format';
import { FloatingWindow } from '../layout/FloatingWindow';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import { runWithConfirmBypass } from '../../utils/globalConfirm';
import { HelpSectionId } from '../help/helpContent';
import { SectionHelpLink } from '../help/SectionHelpLink';
import { BudgetProposalEditor } from './BudgetProposalEditor';
import { BudgetStatusDonut, buildBudgetReportPayload } from './BudgetStatusDonut';
import { MonthlyAllocatedBarChart } from './MonthlyAllocatedBarChart';
import { SectionReportExportBar } from '../layout/SectionReportExportBar';
import { CollapsibleSection } from '../common/CollapsibleSection';
import {
  UnifiedExportMenuItem,
  UnifiedReportExportMenu,
} from '../common/UnifiedReportExportMenu';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { MoneyInput } from '../common/FormattedNumberInput';
import { DiscrepancyComparisonPanel } from '../common/DiscrepancyComparisonPanel';
import { summarizeProjectStatements } from '../../utils/statementCalculations';
import {
  calculateProjectFinancialLedger,
  checkPaymentOverpayment,
  isPaymentConfirmedValid,
} from '../../utils/financialLedger';
import { dataUrlToBlob, saveBinaryFile } from '../../utils/platformBridge';
import { JALALI_MONTH_NAMES, todayJalaliParts } from '../../utils/jalali';
import { OrgBudgetProposalFormView } from './OrgBudgetProposalFormView';
import { OrgBudgetProposalSummaryCard } from './OrgBudgetProposalSummaryCard';
import { OrgBudgetTrackingFormView } from './OrgBudgetTrackingFormView';
import {
  formSubmissionToProposalSheet,
  ORG_BUDGET_PROPOSAL_TEMPLATE_ID,
  summarizeOrgBudgetProposalSheet,
} from '../../utils/orgBudgetForms';
import {
  indexableAmountText,
  indexableDateText,
  matchesPersianSearch,
} from '../../utils/searchEngine';

export type BudgetSubTab = 'credits' | 'payments' | 'proposals' | 'org-proposal' | 'org-tracking';

interface BudgetViewProps {
  store: AppStore;
  activeTab?: BudgetSubTab;
  onTabChange?: (tab: BudgetSubTab) => void;
  onBack?: () => void;
  onOpenProject: (project: Project) => void;
  onOpenHelp?: (sectionId: HelpSectionId) => void;
}

export const BudgetView: React.FC<BudgetViewProps> = ({
  store,
  activeTab,
  onTabChange,
  onBack,
  onOpenProject,
  onOpenHelp,
}) => {
  const [subTab, setSubTab] = useState<BudgetSubTab>(activeTab ?? 'credits');
  const [creditsSubView, setCreditsSubView] = useState<'credits' | 'payments'>(() =>
    activeTab === 'payments' ? 'payments' : 'credits'
  );
  const [creditsWindowOpen, setCreditsWindowOpen] = useState<boolean>(
    () => activeTab === 'payments'
  );
  const [proposalsWindowOpen, setProposalsWindowOpen] = useState<boolean>(
    () => activeTab === 'proposals'
  );

  const creditsSectionRef = useRef<HTMLElement | null>(null);
  const proposalsSectionRef = useRef<HTMLElement | null>(null);
  const prevSubTabRef = useRef<BudgetSubTab>(activeTab ?? 'credits');
  const savedReturnScrollRef = useRef<Record<'credits' | 'proposals', number | null>>({
    credits: null,
    proposals: null,
  });

  const isOrgFormSubTab = (tab: BudgetSubTab) =>
    tab === 'org-proposal' || tab === 'org-tracking';

  const captureScrollBeforeOrgForm = (targetFormTab: 'org-proposal' | 'org-tracking') => {
    if (typeof window === 'undefined') return;
    const originKey: 'credits' | 'proposals' =
      targetFormTab === 'org-proposal' ? 'proposals' : 'credits';
    const currentY = Math.round(window.scrollY);
    savedReturnScrollRef.current[originKey] = currentY;
    try {
      window.sessionStorage.setItem(`daftar_fani_budget_scroll_${originKey}`, String(currentY));
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    const resolved = activeTab ?? 'credits';
    const prev = prevSubTabRef.current;

    if (!isOrgFormSubTab(prev) && isOrgFormSubTab(resolved) && typeof window !== 'undefined') {
      const originKey: 'credits' | 'proposals' =
        resolved === 'org-proposal' ? 'proposals' : 'credits';
      if (savedReturnScrollRef.current[originKey] === null) {
        captureScrollBeforeOrgForm(resolved);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    setSubTab(resolved);

    if (resolved === 'payments') {
      setCreditsSubView('payments');
      setCreditsWindowOpen(true);
    } else if (resolved === 'proposals') {
      setProposalsWindowOpen(true);
    } else if (resolved === 'credits' && prev === 'org-tracking') {
      setCreditsWindowOpen(true);
    }

    if (isOrgFormSubTab(prev) && !isOrgFormSubTab(resolved) && typeof window !== 'undefined') {
      const originKey: 'credits' | 'proposals' =
        prev === 'org-proposal' ? 'proposals' : 'credits';
      let targetY = savedReturnScrollRef.current[originKey];
      savedReturnScrollRef.current[originKey] = null;
      if (targetY === null) {
        try {
          const raw = window.sessionStorage.getItem(`daftar_fani_budget_scroll_${originKey}`);
          if (raw !== null && Number.isFinite(Number(raw))) {
            targetY = Number(raw);
          }
        } catch {
          // ignore
        }
      }
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (typeof targetY === 'number' && targetY > 40) {
            window.scrollTo({ top: targetY, behavior: 'auto' });
          } else {
            const targetEl =
              originKey === 'proposals'
                ? proposalsSectionRef.current
                : creditsSectionRef.current;
            targetEl?.scrollIntoView({ behavior: 'auto', block: 'start' });
          }
        });
      });
    }

    prevSubTabRef.current = resolved;
  }, [activeTab]);

  const handleSelectSubTab = (next: BudgetSubTab) => {
    const prev = subTab;
    if (!isOrgFormSubTab(prev) && (next === 'org-proposal' || next === 'org-tracking')) {
      captureScrollBeforeOrgForm(next);
    }

    setSubTab(next);
    if (next === 'credits') {
      setCreditsSubView('credits');
      setCreditsWindowOpen(true);
    } else if (next === 'payments') {
      setCreditsSubView('payments');
      setCreditsWindowOpen(true);
    } else if (next === 'proposals') {
      setProposalsWindowOpen(true);
    }
    onTabChange?.(next);
  };
  const [selectedProjectId, setSelectedProjectId] = useState<string>('همه');
  const [donutScopeProjectId, setDonutScopeProjectId] = useState<string>('همه');
  const [budgetProjectSearch, setBudgetProjectSearch] = useState('');
  const [paymentsSearch, setPaymentsSearch] = useState('');
  const [editingBudget, setEditingBudget] = useState<{ project: Project; budget: ProjectBudget } | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [proposalEditing, setProposalEditing] = useState<BudgetProposal | null | undefined>(undefined);
  const [deletingProposal, setDeletingProposal] = useState<BudgetProposal | null>(null);
  const [reversingPayment, setReversingPayment] = useState<PaymentRecord | null>(null);

  // Payment form state
  const [payProjectId, setPayProjectId] = useState(store.projects[0]?.id ?? '');
  const [payStatementId, setPayStatementId] = useState('');
  const [payDate, setPayDate] = useState(todayIsoDate());
  const [payAmount, setPayAmount] = useState('');
  const [payVoucher, setPayVoucher] = useState('');
  const [payStatementRef, setPayStatementRef] = useState('');
  const [payDesc, setPayDesc] = useState('');
  const [payOverpaymentReason, setPayOverpaymentReason] = useState('');
  const [payFormError, setPayFormError] = useState('');
  const [payComparison, setPayComparison] = useState<DiscrepancyComparison | undefined>(undefined);
  const [payOverrideLogs, setPayOverrideLogs] = useState<OverrideAuditEntry[]>([]);

  // Reverse / Amend modal state
  const [revMode, setRevMode] = useState<'reverse' | 'amend'>('amend');
  const [revReason, setRevReason] = useState('');
  const [revAmount, setRevAmount] = useState('');
  const [revVoucher, setRevVoucher] = useState('');
  const [revDate, setRevDate] = useState(todayIsoDate());
  const [revError, setRevError] = useState('');

  // Proposal tab UI state
  const [selectedOrgProposalId, setSelectedOrgProposalId] = useState<string | undefined>(undefined);
  const [pendingOrgFormAction, setPendingOrgFormAction] = useState<'add-row' | 'bulk-edit' | null>(null);
  const [proposalSearch, setProposalSearch] = useState('');
  const [proposalStatusFilter, setProposalStatusFilter] = useState<string>('همه');
  const [expandedProposalId, setExpandedProposalId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<ProposalImageItem | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  const savedOrgProposalSheets = useMemo(
    () =>
      store.formSubmissions
        .filter((s) => s.templateId === ORG_BUDGET_PROPOSAL_TEMPLATE_ID)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
        .map(formSubmissionToProposalSheet),
    [store.formSubmissions]
  );

  const orgProposalDrawerSummary = useMemo(() => {
    let totalMillionRial = 0;
    let totalRows = 0;
    for (const sheet of savedOrgProposalSheets) {
      const summary = summarizeOrgBudgetProposalSheet(sheet);
      totalMillionRial += summary.totalMillionRial;
      totalRows += summary.totalRows;
    }
    const cleanMillionRial = formatCleanNumericString(totalMillionRial, 2);
    return {
      totalMillionRial,
      totalRows,
      formattedMillionRial: cleanMillionRial ? formatGroupedNumericString(cleanMillionRial) : '۰',
      tomanWords: formatCurrencyWordsHelper(totalMillionRial, 'میلیون ریال'),
    };
  }, [savedOrgProposalSheets]);

  const projectFinancialRows = useMemo(() => {
    return store.projects.map((project) => {
      const budget: ProjectBudget =
        store.budgets.find((b) => b.projectId === project.id) ?? {
          id: `bud_${project.id}`,
          projectId: project.id,
          fiscalYear: project.fiscalYear,
          budgetCode: project.budgetCode,
          fundingSource: project.fundingSource,
          approvedCredit: 0,
          notifiedCredit: 0,
          allocatedCredit: 0,
          fundedCredit: 0,
          committedAmount: project.contractAmount || 0,
          submittedStatementAmount: 0,
          approvedStatementAmount: 0,
          notes: '',
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
          updatedByDevice: store.settings.deviceId,
        };
      const pStmts = store.progressStatements.filter((s) => s.projectId === project.id);
      const pPays = store.payments.filter((p) => p.projectId === project.id);
      const pEvents = store.financialEvents.filter((ev) => ev.projectId === project.id);
      const ledger = calculateProjectFinancialLedger(project, budget, pStmts, pPays, pEvents);

      const paidAmount = ledger.confirmedPaidTotal;
      const baseCredit =
        budget.fundedCredit > 0
          ? budget.fundedCredit
          : budget.allocatedCredit > 0
            ? budget.allocatedCredit
            : budget.approvedCredit;
      const remainingCredit = ledger.usableRemainingCredit;
      const usagePercent = baseCredit > 0 ? (paidAmount / baseCredit) * 100 : 0;

      // نسبت پیشرفت فیزیکی به تأمین اعتبار (درصد تأمین اعتبار نسبت به اعتبار مصوب)
      const fundingPercent =
        budget.approvedCredit > 0 ? (budget.fundedCredit / budget.approvedCredit) * 100 : 0;
      const physicalToFundingRatio =
        fundingPercent > 0 ? project.physicalProgress / fundingPercent : 0;
      const statementSummary = summarizeProjectStatements(store.progressStatements, project.id);

      return {
        project,
        budget,
        paidAmount,
        remainingCredit,
        usagePercent,
        fundingPercent,
        physicalToFundingRatio,
        statementSummary,
        ledger,
      };
    });
  }, [
    store.projects,
    store.budgets,
    store.payments,
    store.progressStatements,
    store.financialEvents,
    store.settings.deviceId,
  ]);

  const validConfirmedPayments = useMemo(
    () => store.payments.filter(isPaymentConfirmedValid),
    [store.payments]
  );

  const selectedPayProject = useMemo(
    () => store.projects.find((p) => p.id === payProjectId),
    [store.projects, payProjectId]
  );

  const selectedPayRow = useMemo(
    () => projectFinancialRows.find((r) => r.project.id === payProjectId),
    [projectFinancialRows, payProjectId]
  );

  const selectedPayProjectPayments = useMemo(
    () => store.payments.filter((p) => p.projectId === payProjectId),
    [store.payments, payProjectId]
  );

  const liveOverpaymentCheck = useMemo(() => {
    if (!selectedPayRow) return null;
    return checkPaymentOverpayment({
      candidateAmount: Number(payAmount) || 0,
      statementId: payStatementId || undefined,
      projectLedger: selectedPayRow.ledger,
      allProjectPayments: selectedPayProjectPayments,
    });
  }, [selectedPayRow, payAmount, payStatementId, selectedPayProjectPayments]);

  const resetPaymentForm = (defaultProjectId?: string) => {
    setPayProjectId(defaultProjectId ?? store.projects[0]?.id ?? '');
    setPayStatementId('');
    setPayDate(todayIsoDate());
    setPayAmount('');
    setPayVoucher('');
    setPayStatementRef('');
    setPayDesc('');
    setPayOverpaymentReason('');
    setPayFormError('');
    setPayComparison(undefined);
    setPayOverrideLogs([]);
  };

  const openReverseModal = (pay: PaymentRecord) => {
    setReversingPayment(pay);
    setRevMode('amend');
    setRevReason('');
    setRevAmount(String(pay.amount || ''));
    setRevVoucher(pay.voucherNumber || '');
    setRevDate(pay.date || todayIsoDate());
    setRevError('');
  };

  const openProposalEditor = (prop: BudgetProposal | null) => {
    setProposalEditing(prop);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayFormError('');
    const targetProj = store.projects.find((p) => p.id === payProjectId);
    if (!targetProj || !(Number(payAmount) > 0)) {
      setPayFormError('انتخاب پروژه و ثبت مبلغ پرداختی مثبت الزامی است.');
      return;
    }
    if (liveOverpaymentCheck?.isOverpayment && !payOverpaymentReason.trim()) {
      setPayFormError('برای ثبت پرداخت مازاد بر مانده مجاز، درج دلیل صریح الزامی است.');
      return;
    }
    const now = new Date().toISOString();
    const trimmedVoucher = payVoucher.trim();
    await store.savePayment(
      {
        id: generateId('pay'),
        projectId: targetProj.id,
        contractorName: targetProj.contractor || undefined,
        contractNumber: targetProj.contractNumber || undefined,
        statementId: payStatementId || undefined,
        date: payDate,
        amount: Number(payAmount),
        voucherNumber: trimmedVoucher,
        hasValidVoucher: Boolean(trimmedVoucher),
        paymentStatus: trimmedVoucher ? 'پرداخت قطعی' : 'ثبت‌شده',
        statementRef: payStatementRef.trim(),
        description: payDesc.trim(),
        overpaymentOverrideReason: liveOverpaymentCheck?.isOverpayment
          ? payOverpaymentReason.trim()
          : undefined,
        referenceComparison: payComparison,
        overrideLogs: payOverrideLogs.length > 0 ? payOverrideLogs : undefined,
        createdAt: now,
        updatedAt: now,
        updatedByDevice: store.settings.deviceId,
      },
      true,
      targetProj.title
    );
    setPaymentModalOpen(false);
    resetPaymentForm();
  };

  const handleConfirmReverseOrAmend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingPayment) return;
    setRevError('');
    const trimmedReason = revReason.trim();
    if (!trimmedReason) {
      setRevError('ثبت علت ابطال یا اصلاح پرداخت الزامی است.');
      return;
    }
    if (revMode === 'amend' && !(Number(revAmount) > 0)) {
      setRevError('برای ثبت سند اصلاحی، مبلغ جدید باید بزرگ‌تر از صفر باشد.');
      return;
    }
    const projTitle = projectMap.get(reversingPayment.projectId)?.title ?? 'پروژه';
    try {
      await store.reverseOrAmendPayment(reversingPayment, {
        mode: revMode,
        reason: trimmedReason,
        projectTitle: projTitle,
        replacement:
          revMode === 'amend'
            ? {
                projectId: reversingPayment.projectId,
                contractorName: reversingPayment.contractorName,
                contractNumber: reversingPayment.contractNumber,
                statementId: reversingPayment.statementId,
                date: revDate,
                amount: Number(revAmount),
                voucherNumber: revVoucher.trim(),
                hasValidVoucher: Boolean(revVoucher.trim()),
                statementRef: reversingPayment.statementRef,
                description: reversingPayment.description,
                reversalReason: trimmedReason,
              }
            : undefined,
      });
      setReversingPayment(null);
    } catch (err) {
      setRevError(err instanceof Error ? err.message : 'خطا در ابطال/اصلاح پرداخت');
    }
  };

  const filteredProposals = useMemo(() => {
    return store.proposals.filter((pr) => {
      const statusVal = pr.proposalStatus ?? 'پیش‌نویس';
      if (proposalStatusFilter !== 'همه' && statusVal !== proposalStatusFilter) {
        return false;
      }
      if (!proposalSearch.trim()) return true;
      return matchesPersianSearch(proposalSearch, [
        pr.projectCode,
        pr.title,
        pr.fiscalYear,
        pr.location,
        pr.responsiblePerson,
        pr.department,
        pr.projectType,
        pr.fundingSource,
        pr.priority,
        pr.proposalStatus,
        pr.estimateBasis,
        pr.estimateSummary,
        pr.description,
        indexableAmountText(pr.estimatedAmount),
        indexableDateText(pr.startDate),
        indexableDateText(pr.endDate),
        ...(pr.estimateItems ?? []).map(
          (it) => `${it.title} ${it.unit ?? ''} ${it.note ?? ''} ${indexableAmountText(it.amount)}`
        ),
      ]);
    });
  }, [store.proposals, proposalSearch, proposalStatusFilter]);

  const proposalStats = useMemo(() => {
    const totalEstimated = store.proposals.reduce((s, p) => s + (p.estimatedAmount || 0), 0);
    const withImages = store.proposals.filter((p) => (p.images?.length ?? 0) > 0).length;
    const withItems = store.proposals.filter((p) => (p.estimateItems?.length ?? 0) > 0).length;
    return {
      count: store.proposals.length,
      totalEstimated,
      withImages,
      withItems,
    };
  }, [store.proposals]);

  const projectMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p])),
    [store.projects]
  );

  const filteredFinancialRows = useMemo(() => {
    if (!budgetProjectSearch.trim()) return projectFinancialRows;
    return projectFinancialRows.filter((row) =>
      matchesPersianSearch(budgetProjectSearch, [
        row.project.title,
        row.project.code,
        row.project.type,
        row.project.status,
        row.project.contractor,
        row.project.location,
        row.project.contractNumber,
        row.budget.budgetCode,
        row.budget.fiscalYear,
        row.budget.fundingSource,
        row.budget.notes,
        indexableAmountText(row.budget.approvedCredit),
        indexableAmountText(row.budget.notifiedCredit),
        indexableAmountText(row.budget.allocatedCredit),
        indexableAmountText(row.budget.fundedCredit),
        indexableAmountText(row.paidAmount),
        indexableAmountText(row.remainingCredit),
      ])
    );
  }, [projectFinancialRows, budgetProjectSearch]);

  const filteredPayments = useMemo(() => {
    return store.payments.filter((p) => {
      if (selectedProjectId !== 'همه' && p.projectId !== selectedProjectId) return false;
      if (!paymentsSearch.trim()) return true;
      const proj = projectMap.get(p.projectId);
      return matchesPersianSearch(paymentsSearch, [
        proj?.title,
        proj?.code,
        p.contractorName,
        p.contractNumber,
        p.voucherNumber,
        p.statementRef,
        p.description,
        p.paymentStatus,
        p.reversalReason,
        indexableDateText(p.date),
        indexableAmountText(p.amount),
      ]);
    });
  }, [store.payments, selectedProjectId, paymentsSearch, projectMap]);

  return (
    <div className="animate-page-in mx-auto max-w-[1320px] px-3.5 py-4 sm:px-6 space-y-5">
      {/* Interactive Budget Status Donut & Monthly Bar Chart (hidden while working inside wide 14/20-column org forms to avoid top scroll jumps) */}
      {subTab !== 'org-proposal' && subTab !== 'org-tracking' && (
        <>
          <BudgetStatusDonut
            rows={projectFinancialRows}
            scopeProjectId={donutScopeProjectId}
            onScopeChange={setDonutScopeProjectId}
          />

          <CollapsibleSection
            title="نمودار ماهانه اعتبارات تخصیصی و پرداخت‌ها"
            subtitle="مقایسه روند ماهانه تأمین اعتبار و پرداخت‌های قطعی پروژه‌ها"
            summary={`${toPersianDigits(validConfirmedPayments.length)} پرداخت قطعی`}
            icon={<Calendar className="h-4 w-4" />}
            defaultOpen={false}
          >
            <MonthlyAllocatedBarChart
              rows={projectFinancialRows}
              payments={validConfirmedPayments}
              scopeProjectId={donutScopeProjectId}
            />
          </CollapsibleSection>
        </>
      )}

      {/* Two Completely Independent Vertically Stacked Windows (Hidden inside full-width official forms) */}
      {subTab !== 'org-proposal' && subTab !== 'org-tracking' && (
        <div className="space-y-4">
          {onOpenHelp && (
            <div className="flex items-center justify-end">
              <SectionHelpLink sectionId="budget" onOpenHelp={onOpenHelp} />
            </div>
          )}

          {/* Independent Top Window 1: Project Credits, Execution Tracking & Payment History */}
          <section
            ref={creditsSectionRef}
            className="scroll-mt-20 rounded-2xl border border-[#D4CEBF] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(29,50,80,0.05)]"
          >
            <button
              type="button"
              aria-expanded={creditsWindowOpen}
              onClick={() => setCreditsWindowOpen((prev) => !prev)}
              className={`flex w-full items-center justify-between gap-3 bg-[#FAF8F3] px-4 py-4 text-right transition-colors hover:bg-[#F3EFE6] cursor-pointer sm:px-5 ${
                creditsWindowOpen ? 'rounded-t-2xl' : 'rounded-2xl'
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#CAD6E6] bg-[#E5EBF2] text-[#243B5A]">
                  <Calculator className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[#1D3250]">
                    بررسی وضعیت اعتبارات و سوابق پرداخت‌ها
                  </h2>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5B6573] tabular-nums">
                    <span>{toPersianDigits(projectFinancialRows.length)} پروژه مالی</span>
                    <span aria-hidden="true">·</span>
                    <span>{toPersianDigits(store.payments.length)} سابقه پرداخت</span>
                    <span aria-hidden="true">·</span>
                    <span>کد پروژه‌های سال جاری</span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] whitespace-nowrap">
                <span>{creditsWindowOpen ? 'بستن پنجره' : 'باز کردن پنجره'}</span>
                {creditsWindowOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </div>
            </button>

            {creditsWindowOpen && (
              <div className="border-t border-[#E2DDD0]">
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EFECE4] bg-[#FAF8F3]/70 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectSubTab('credits')}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer ${
                        creditsSubView === 'credits'
                          ? 'border border-[#243B5A] bg-[#243B5A] text-[#FFFFFF]'
                          : 'border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#F3EFE6]'
                      }`}
                    >
                      <span>جدول اعتبارات پروژه‌ها</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectSubTab('payments')}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer ${
                        creditsSubView === 'payments'
                          ? 'border border-[#243B5A] bg-[#243B5A] text-[#FFFFFF]'
                          : 'border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#F3EFE6]'
                      }`}
                    >
                      <span>سوابق پرداخت‌ها ({toPersianDigits(store.payments.length)})</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <UnifiedReportExportMenu
                      label="کد پروژه‌های سال جاری"
                      variant="secondary"
                      size="sm"
                      align="left"
                      menuTitle="فرم رسمی پیگیری بودجه سال جاری"
                      items={
                        [
                          {
                            id: 'open-org-tracking',
                            label: 'مشاهده فرم کد پروژه‌های سال جاری',
                            description: 'جدول رسمی ۱۴ ستونه پیگیری اعتبارات و اجرا',
                            icon: <Table2 className="h-3.5 w-3.5" />,
                            tone: 'primary',
                            onClick: () => {
                              setPendingOrgFormAction(null);
                              handleSelectSubTab('org-tracking');
                            },
                          },
                          {
                            id: 'add-org-tracking-row',
                            label: 'افزودن کد بودجه سال جاری',
                            description: 'ثبت مستقیم یک ردیف جدید در فهرست سال جاری',
                            icon: <Plus className="h-3.5 w-3.5" />,
                            tone: 'success',
                            onClick: () => {
                              setPendingOrgFormAction('add-row');
                              handleSelectSubTab('org-tracking');
                            },
                          },
                          {
                            id: 'bulk-org-tracking',
                            label: 'ویرایش کلی سال جاری',
                            description: 'ویرایش گروهی، افزودن و مدیریت ردیف‌ها',
                            icon: <ListChecks className="h-3.5 w-3.5" />,
                            onClick: () => {
                              setPendingOrgFormAction('bulk-edit');
                              handleSelectSubTab('org-tracking');
                            },
                          },
                        ] as UnifiedExportMenuItem[]
                      }
                    />

                    {creditsSubView === 'payments' && (
                      <button
                        type="button"
                        onClick={() => {
                          resetPaymentForm(store.projects[0]?.id ?? '');
                          setPaymentModalOpen(true);
                        }}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span>ثبت پرداخت جدید</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Sub-view 1A: Per-Project Financial Matrix */}
                {creditsSubView === 'credits' && (
                  <div className="overflow-x-auto">
                    {projectFinancialRows.length > 0 && (
                      <div className="border-b border-[#EFECE4] bg-[#FFFFFF] px-4 py-2.5">
                        <div className="relative max-w-md">
                          <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-[#788290]" />
                          <input
                            type="search"
                            value={budgetProjectSearch}
                            onChange={(e) => setBudgetProjectSearch(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape' && budgetProjectSearch) setBudgetProjectSearch('');
                            }}
                            placeholder="جست‌وجوی بلادرنگ کلمه‌به‌کلمه در پروژه، کد بودجه، پیمانکار، محل اعتبار و مبالغ..."
                            className="h-8 w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] pr-8 pl-7 text-xs text-[#2B3033] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                          />
                          {budgetProjectSearch && (
                            <button
                              type="button"
                              onClick={() => setBudgetProjectSearch('')}
                              className="absolute left-1.5 top-1 inline-flex h-6 w-6 items-center justify-center rounded text-[#788290] hover:bg-[#E8E5DE] cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {filteredFinancialRows.length === 0 ? (
                      <div className="p-8 text-center text-sm text-[#7C8287]">
                        {budgetProjectSearch.trim()
                          ? `پروژه‌ای مطابق با عبارت «${budgetProjectSearch}» یافت نشد.`
                          : 'ابتدا از بخش پرونده پروژه‌ها یک پروژه ثبت کنید تا جدول اعتبارات آن نمایش داده شود.'}
                      </div>
                    ) : (
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-[#5B6268]">
                  <th className="px-3 py-3 font-medium">پروژه</th>
                  <th className="px-3 py-3 font-medium">مصوب / ابلاغی (ریال)</th>
                  <th className="px-3 py-3 font-medium">تخصیص / تأمین (ریال)</th>
                  <th className="px-3 py-3 font-medium">تعهدشده (ریال)</th>
                  <th className="px-3 py-3 font-medium">ص‌وض ارائه‌شده / تأییدشده (ریال)</th>
                  <th className="px-3 py-3 font-medium">پرداخت‌شده (ریال)</th>
                  <th className="px-3 py-3 font-medium">مانده اعتبار (ریال)</th>
                  <th className="px-3 py-3 font-medium">مصرف / نسبت فیزیکی به تأمین</th>
                  <th className="px-3 py-3 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE7DA]">
                {filteredFinancialRows.map((row) => (
                  <tr key={row.project.id} className="hover:bg-[#FAF8F3]">
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => onOpenProject(row.project)}
                        className="text-right font-medium text-[#2B3033] hover:text-[#243B5A] hover:underline cursor-pointer"
                      >
                        {row.project.title}
                      </button>
                      <div className="mt-0.5 text-[11px] text-[#7C8287]">
                        {row.project.code} · پیشرفت فیزیکی {toPersianDigits(row.project.physicalProgress)}٪
                      </div>
                      {(row.budget.fiscalYear || row.budget.budgetCode || row.budget.fundingSource) && (
                        <div className="mt-0.5 text-[10.5px] text-[#5B6573]">
                          {[
                            row.budget.fiscalYear ? `سال ${row.budget.fiscalYear}` : '',
                            row.budget.budgetCode ? `کد بودجه: ${row.budget.budgetCode}` : '',
                            row.budget.fundingSource ? `محل: ${row.budget.fundingSource}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      <div>{formatAmount(row.budget.approvedCredit)}</div>
                      <div className="text-[11px] text-[#7C8287]">{formatAmount(row.budget.notifiedCredit)}</div>
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      <div>{formatAmount(row.budget.allocatedCredit)}</div>
                      <div className="text-[11px] text-[#243B5A]">{formatAmount(row.budget.fundedCredit)}</div>
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      {formatAmount(row.budget.committedAmount)}
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      <div>
                        {formatAmount(
                          row.statementSummary.count > 0
                            ? row.ledger.submittedGrossTotal
                            : row.budget.submittedStatementAmount
                        )}
                      </div>
                      <div className="text-[11px] text-[#2D6A4F]">
                        {formatAmount(
                          row.statementSummary.count > 0
                            ? row.ledger.approvedPayableTotal
                            : row.budget.approvedStatementAmount
                        )}
                      </div>
                      {row.ledger.unapprovedSubmittedAmount > 0 && (
                        <div className="text-[10px] text-[#8B6B2E]">
                          در انتظار تأیید: {formatAmount(row.ledger.unapprovedSubmittedAmount)}
                        </div>
                      )}
                      {row.statementSummary.count > 0 && (
                        <div className="text-[10px] text-[#5B6573]">
                          {toPersianDigits(row.statementSummary.count)} فقره فرم رسیدگی
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-[#2D6A4F]">
                        {formatAmount(row.paidAmount)}
                      </div>
                      {row.ledger.confirmedContractorPayableBalance > 0 && (
                        <div className="text-[10.5px] text-[#243B5A]">
                          مانده پیمانکار: {formatAmount(row.ledger.confirmedContractorPayableBalance)}
                        </div>
                      )}
                      {row.ledger.unvoucheredPaymentsTotal > 0 && (
                        <div className="text-[10px] text-[#B43E3E]">
                          فاقد سند معتبر: {formatAmount(row.ledger.unvoucheredPaymentsTotal)}
                        </div>
                      )}
                    </td>
                    <td
                      className={`px-3 py-3 font-semibold tabular-nums whitespace-nowrap ${
                        row.remainingCredit < 0 ? 'text-[#B43E3E]' : 'text-[#2B3033]'
                      }`}
                    >
                      <div>{formatAmount(row.remainingCredit)}</div>
                      {row.ledger.approvedPayableTotal > row.paidAmount && (
                        <div className="text-[10px] font-normal text-[#5B6573]">
                          پس از تأییدها: {formatAmount(row.ledger.remainingCreditAfterApproved)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      <div>مصرف: {formatPercent(row.usagePercent.toFixed(1))}</div>
                      <div className="text-[11px] text-[#5B6268]">
                        نسبت فیزیکی/تأمین: {toPersianDigits(row.physicalToFundingRatio.toFixed(2))}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingBudget({ project: row.project, budget: row.budget })}
                          className="inline-flex items-center gap-1 border border-[#243B5A] bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        >
                          <Edit2 className="h-3 w-3" />
                          <span>ویرایش مالی</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            resetPaymentForm(row.project.id);
                            setPaymentModalOpen(true);
                          }}
                          className="border border-[#CEC7B6] bg-[#FFFFFF] px-2 py-1 text-xs text-[#2B3033] hover:bg-[#F3EFE6] cursor-pointer"
                          title="ثبت پرداخت برای این پروژه"
                        >
                          + پرداخت
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenProject(row.project)}
                          className="inline-flex h-7 w-7 items-center justify-center border border-[#D4CEBF] text-[#5B6268] hover:text-[#243B5A] cursor-pointer"
                          title="گشودن پرونده پروژه"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
            </div>
          )}

          {/* Sub-view 1B: Payments History */}
          {creditsSubView === 'payments' && (
            <div className="p-4 space-y-3.5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative min-w-[220px] flex-1 max-w-md">
                  <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-[#788290]" />
                  <input
                    type="search"
                    value={paymentsSearch}
                    onChange={(e) => setPaymentsSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && paymentsSearch) setPaymentsSearch('');
                    }}
                    placeholder="جست‌وجوی بلادرنگ در شماره سند، پروژه، پیمانکار، صورت‌وضعیت و مبلغ..."
                    className="h-9 w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] pr-8 pl-7 text-xs text-[#2B3033] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                  {paymentsSearch && (
                    <button
                      type="button"
                      onClick={() => setPaymentsSearch('')}
                      className="absolute left-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded text-[#788290] hover:bg-[#E8E5DE] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <select
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="h-9 rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 text-xs text-[#2B3033]"
                >
                  <option value="همه">همه پروژه‌ها</option>
                  {store.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-[#7C8287]">
                  هر پرداخت به‌صورت خودکار از مانده اعتبار پروژه کسر و در سوابق مالی حفظ می‌شود.
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
                {filteredPayments.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#7C8287]">
                    سابقه پرداختی ثبت نشده است.
                  </div>
                ) : (
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-xs text-[#5B6268]">
                    <th className="px-4 py-3 font-medium">پروژه</th>
                    <th className="px-4 py-3 font-medium">تاریخ پرداخت</th>
                    <th className="px-4 py-3 font-medium">شماره سند</th>
                    <th className="px-4 py-3 font-medium">وضعیت سند</th>
                    <th className="px-4 py-3 font-medium">بابت / صورت‌وضعیت</th>
                    <th className="px-4 py-3 font-medium">مبلغ پرداختی (ریال)</th>
                    <th className="px-4 py-3 font-medium">عملیات حسابرسی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DA]">
                  {filteredPayments.map((pay) => {
                    const isConfirmed = isPaymentConfirmedValid(pay);
                    const statusLabel =
                      pay.paymentStatus === 'باطل‌شده'
                        ? 'باطل‌شده'
                        : !isConfirmed
                          ? 'ثبت‌شده (فاقد سند معتبر)'
                          : pay.paymentStatus === 'اصلاح‌شده'
                            ? 'اصلاح‌شده'
                            : 'پرداخت قطعی';
                    const statusCls =
                      pay.paymentStatus === 'باطل‌شده'
                        ? 'border-[#E6C5C5] bg-[#FBF1F1] text-[#9E3B3B]'
                        : !isConfirmed
                          ? 'border-[#D4B46A] bg-[#FDF6E3] text-[#785616]'
                          : pay.paymentStatus === 'اصلاح‌شده'
                            ? 'border-[#CAD6E6] bg-[#EEF3F9] text-[#243B5A]'
                            : 'border-[#C6D5C4] bg-[#E7ECE6] text-[#2D6A4F]';
                    return (
                      <tr
                        key={pay.id}
                        className={pay.paymentStatus === 'باطل‌شده' ? 'bg-[#FAF8F3]/60 opacity-80' : 'hover:bg-[#FAF8F3]'}
                      >
                        <td className="px-4 py-3 text-xs font-medium text-[#2B3033]">
                          <div>{projectMap.get(pay.projectId)?.title ?? 'پروژه حذف‌شده'}</div>
                          {pay.contractorName && (
                            <div className="mt-0.5 text-[11px] text-[#7C8287]">
                              پیمانکار: {pay.contractorName}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums text-[#5B6268] whitespace-nowrap">
                          {formatJalaliDate(pay.date)}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#2B3033] whitespace-nowrap">
                          {pay.voucherNumber || 'بدون شماره سند'}
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-medium ${statusCls}`}>
                            {statusLabel}
                          </span>
                          {pay.reversalReason && (
                            <div className="mt-0.5 max-w-[200px] truncate text-[10.5px] text-[#7C8287]" title={pay.reversalReason}>
                              علت: {pay.reversalReason}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#5B6268]">
                          <div>{pay.statementRef || '—'}</div>
                          {pay.description && (
                            <div className="text-[11px] text-[#7C8287]">{pay.description}</div>
                          )}
                          {pay.overpaymentOverrideReason && (
                            <div className="text-[10.5px] text-[#785616]">
                              تأیید مازاد: {pay.overpaymentOverrideReason}
                            </div>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 text-xs font-semibold tabular-nums whitespace-nowrap ${
                            pay.paymentStatus === 'باطل‌شده'
                              ? 'line-through text-[#9E3B3B]'
                              : isConfirmed
                                ? 'text-[#2D6A4F]'
                                : 'text-[#785616]'
                          }`}
                        >
                          {formatAmount(pay.amount)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {pay.paymentStatus !== 'باطل‌شده' ? (
                            <button
                              type="button"
                              onClick={() => openReverseModal(pay)}
                              className="inline-flex items-center gap-1 rounded border border-[#243B5A]/40 bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                              title="ابطال یا اصلاح سند با حفظ سابقه مالی"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>ابطال / اصلاح</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#7C8287]">سابقه محفوظ</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
              </div>
            </div>
          )}
              </div>
            )}
          </section>

          {/* Independent Bottom Window 2: Next-Year Budget Proposal */}
          <section
            ref={proposalsSectionRef}
            className="scroll-mt-20 overflow-hidden rounded-2xl border-2 border-[#D4B46A] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(179,136,52,0.08)]"
          >
            <button
              type="button"
              aria-expanded={proposalsWindowOpen}
              onClick={() => setProposalsWindowOpen((prev) => !prev)}
              className="flex w-full items-center justify-between gap-3 bg-[#FDF8EA] px-4 py-4 text-right transition-colors hover:bg-[#F9EED1] cursor-pointer sm:px-5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4B46A] bg-[#B38834] text-[#FFFFFF]">
                  <Lightbulb className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[#6E4F12]">پیشنهاد بودجه سال آینده</h2>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#785616] tabular-nums">
                    {savedOrgProposalSheets.length > 0 ? (
                      <>
                        <span>
                          {toPersianDigits(savedOrgProposalSheets.length)} فرم (
                          {toPersianDigits(orgProposalDrawerSummary.totalRows)} ردیف)
                        </span>
                        {orgProposalDrawerSummary.totalMillionRial > 0 && (
                          <>
                            <span className="text-[#B38834]">·</span>
                            <span className="font-bold text-[#1D3250]">
                              جمع کل: {orgProposalDrawerSummary.formattedMillionRial} میلیون ریال
                            </span>
                            {orgProposalDrawerSummary.tomanWords && (
                              <span className="text-[#2D6A4F] font-semibold">
                                ({orgProposalDrawerSummary.tomanWords})
                              </span>
                            )}
                          </>
                        )}
                      </>
                    ) : (
                      <span>ثبت و مدیریت بودجه پیشنهادی سال جدید</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#D4B46A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#785616] whitespace-nowrap">
                <span>{proposalsWindowOpen ? 'بستن پنجره' : 'باز کردن پنجره'}</span>
                {proposalsWindowOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </div>
            </button>

            {proposalsWindowOpen && (
              <div className="border-t border-[#E5D7B3] p-4 sm:p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#EFECE4] pb-3.5">
                  <div>
                    <h3 className="text-sm font-bold text-[#1D3250]">
                      فهرست و ثبت پیشنهاد بودجه سال آینده
                    </h3>
                    {savedOrgProposalSheets.length > 0 && (
                      <p className="mt-1 text-xs text-[#5B6573]">
                        {toPersianDigits(savedOrgProposalSheets.length)} فرم بودجه پیشنهادی در
                        سامانه ذخیره شده است.
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOrgProposalId(undefined);
                      setPendingOrgFormAction(null);
                      handleSelectSubTab('org-proposal');
                    }}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#967023] bg-[#B38834] px-4 text-xs font-semibold text-[#FFFFFF] hover:bg-[#967023] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span>ثبت پیشنهاد بودجه سال آینده</span>
                  </button>
                </div>

            {savedOrgProposalSheets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D4CEBF] bg-[#FAF8F3] px-6 py-10 text-center">
                <FileSpreadsheet className="mx-auto h-8 w-8 text-[#967023]/75" />
                <p className="mt-3 text-sm font-semibold text-[#243B5A]">
                  هنوز فرم پیشنهاد بودجه سال آینده ثبت نشده است
                </p>
                <p className="mt-1 text-xs text-[#788290]">
                  برای تکمیل و ثبت بودجه پیشنهادی سال جدید، روی دکمه «ثبت پیشنهاد بودجه سال آینده»
                  کلیک کنید.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {savedOrgProposalSheets.map((item) => (
                  <OrgBudgetProposalSummaryCard
                    key={item.id}
                    sheet={item}
                    onEdit={() => {
                      setSelectedOrgProposalId(item.id);
                      setPendingOrgFormAction(null);
                      handleSelectSubTab('org-proposal');
                    }}
                    onAddRow={() => {
                      setSelectedOrgProposalId(item.id);
                      setPendingOrgFormAction('add-row');
                      handleSelectSubTab('org-proposal');
                    }}
                    onBulkManage={() => {
                      setSelectedOrgProposalId(item.id);
                      setPendingOrgFormAction('bulk-edit');
                      handleSelectSubTab('org-proposal');
                    }}
                  />
                ))}
              </div>
            )}

          {/* Quietly preserve legacy detailed proposals ONLY when existing records are present */}
          {store.proposals.length > 0 && (
            <details className="rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] p-4 shadow-[0_2px_8px_rgba(29,50,80,0.04)]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-[#243B5A]">
                <span>
                  پرونده‌های پیشنهادی تفصیلی پیشین ({toPersianDigits(proposalStats.count)} مورد —
                  جمع برآورد: {formatAmount(proposalStats.totalEstimated)} ریال)
                </span>
                <span className="text-[11px] font-normal text-[#788290]">باز کردن فهرست</span>
              </summary>

              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative sm:w-56">
                      <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#788290]" />
                      <input
                        type="text"
                        value={proposalSearch}
                        onChange={(e) => setProposalSearch(e.target.value)}
                        placeholder="جستجو با کد، عنوان یا محل..."
                        className="h-9 w-full rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] pr-8 pl-3 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                      />
                    </div>
                    <select
                      value={proposalStatusFilter}
                      onChange={(e) => setProposalStatusFilter(e.target.value)}
                      aria-label="فیلتر وضعیت پیشنهاد"
                      className="h-9 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                    >
                      <option value="همه">همه وضعیت‌ها</option>
                      <option value="پیش‌نویس">پیش‌نویس</option>
                      <option value="در حال بررسی">در حال بررسی</option>
                      <option value="ارسال‌شده">ارسال‌شده</option>
                      <option value="مصوب">مصوب</option>
                      <option value="نیاز به اصلاح">نیاز به اصلاح</option>
                    </select>
                  </div>
                </div>

                {filteredProposals.length === 0 ? (
                  <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-6 text-center text-xs text-[#7C8287]">
                    موردی با فیلتر یا جستجوی فعلی یافت نشد.
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {filteredProposals.map((pr) => {
                const isExpanded = expandedProposalId === pr.id;
                const linkedProj = pr.relatedProjectId ? projectMap.get(pr.relatedProjectId) : undefined;
                const itemCount = pr.estimateItems?.length ?? 0;
                const imageCount = pr.images?.length ?? 0;
                const statusText = pr.proposalStatus ?? 'پیش‌نویس';

                return (
                  <article
                    key={pr.id}
                    className="overflow-hidden rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] shadow-[0_2px_8px_rgba(29,50,80,0.04)] transition-colors hover:border-[#CFC8B8]"
                  >
                    <div className="p-4 sm:p-5 space-y-3.5">
                      {/* Top Header Row */}
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="rounded-md border border-[#D4CEBF] bg-[#FAF8F3] px-2 py-0.5 font-semibold tabular-nums text-[#243B5A]">
                              سال {pr.fiscalYear}
                            </span>
                            {pr.projectCode && (
                              <span className="rounded-md border border-[#CAD6E6] bg-[#EEF3F9] px-2 py-0.5 font-semibold tabular-nums text-[#1D3250]">
                                کد پروژه: {pr.projectCode}
                              </span>
                            )}
                            {pr.projectType && (
                              <span className="rounded-md bg-[#F3EFE6] px-2 py-0.5 text-[#5B6268]">
                                {pr.projectType}
                              </span>
                            )}
                            <span
                              className={`rounded-md px-2 py-0.5 font-medium ${
                                pr.priority === 'فوری'
                                  ? 'bg-[#FBF1F1] text-[#B43E3E]'
                                  : pr.priority === 'بالا'
                                    ? 'bg-[#FDF6E8] text-[#A66B1C]'
                                    : 'bg-[#EEF3F9] text-[#243B5A]'
                              }`}
                            >
                              اولویت: {pr.priority}
                            </span>
                            <span
                              className={`rounded-md border px-2 py-0.5 font-medium ${
                                statusText === 'مصوب'
                                  ? 'border-[#C6D5C4] bg-[#E7ECE6] text-[#2D6A4F]'
                                  : statusText === 'نیاز به اصلاح'
                                    ? 'border-[#E6C5C5] bg-[#FBF1F1] text-[#B43E3E]'
                                    : 'border-[#E2DDD0] bg-[#FAF8F3] text-[#5B6573]'
                              }`}
                            >
                              {statusText}
                            </span>
                          </div>

                          <h3 className="text-sm font-bold text-[#1D3250] leading-6">{pr.title}</h3>
                        </div>

                        {/* Amount + Action Buttons */}
                        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:flex-col sm:items-end shrink-0">
                          <div className="text-right sm:text-left">
                            <div className="text-[11px] text-[#788290]">برآورد کل پیشنهادی (ریال)</div>
                            <div className="text-sm font-bold tabular-nums text-[#2D6A4F]">
                              {formatAmount(pr.estimatedAmount)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {linkedProj && (
                              <button
                                type="button"
                                onClick={() => onOpenProject(linkedProj)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                                title="ورود به پرونده پروژه مرتبط"
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">پرونده پروژه</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openProposalEditor(pr)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                              title="ویرایش پیشنهاد"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              <span>ویرایش</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingProposal(pr)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#B43E3E] hover:text-[#B43E3E] cursor-pointer"
                              title="حذف پیشنهاد"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Metadata Strip: Location, Department, Dates, Estimate Basis */}
                      <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#EFECE4] bg-[#FAF8F3] px-3.5 py-2.5 text-xs text-[#5B6573] sm:grid-cols-2 lg:grid-cols-4">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#354F73]" />
                          <span className="truncate">
                            <strong className="font-medium text-[#263448]">محل / حوزه:</strong>{' '}
                            {pr.location || pr.department || '—'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Calendar className="h-3.5 w-3.5 shrink-0 text-[#354F73]" />
                          <span className="truncate tabular-nums">
                            <strong className="font-medium text-[#263448]">زمان‌بندی:</strong>{' '}
                            {pr.startDate || pr.endDate
                              ? `${pr.startDate ? formatJalaliDate(pr.startDate) : '؟'} تا ${pr.endDate ? formatJalaliDate(pr.endDate) : '؟'}`
                              : 'ثبت‌نشده'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Calculator className="h-3.5 w-3.5 shrink-0 text-[#354F73]" />
                          <span className="truncate">
                            <strong className="font-medium text-[#263448]">برآورد:</strong>{' '}
                            {pr.estimateBasis || 'برآورد کارشناسی'}
                            {itemCount > 0 ? ` (${toPersianDigits(itemCount)} ردیف)` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#354F73]" />
                          <span className="truncate">
                            <strong className="font-medium text-[#263448]">تصاویر پیوست:</strong>{' '}
                            {imageCount > 0 ? `${toPersianDigits(imageCount)} تصویر` : 'بدون تصویر'}
                          </span>
                        </div>
                      </div>

                      {/* Short Description */}
                      {pr.description && (
                        <p className="text-xs leading-6 text-[#5B6268]">{pr.description}</p>
                      )}

                      {/* Inline Image Thumbnails Preview */}
                      {pr.images && pr.images.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {pr.images.map((img, idx) => (
                            <button
                              key={img.id}
                              type="button"
                              onClick={() => setPreviewImage(img)}
                              className="group relative h-16 w-24 overflow-hidden rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] cursor-pointer"
                              title={img.caption || `نمایش تصویر ${toPersianDigits(idx + 1)}`}
                            >
                              <img
                                src={img.dataUrl}
                                alt={img.caption || `تصویر ${toPersianDigits(idx + 1)}`}
                                className="h-full w-full object-cover transition-transform group-hover:scale-105"
                              />
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Toggle Full Details (Itemized Estimate & Additional Metadata) */}
                      <div className="flex items-center justify-between border-t border-[#EFECE4] pt-2.5">
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#788290]">
                          <span>حوزه: {pr.department}</span>
                          {pr.responsiblePerson && <span>مسئول: {pr.responsiblePerson}</span>}
                          {pr.fundingSource && <span>منبع اعتبار: {pr.fundingSource}</span>}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedProposalId((cur) => (cur === pr.id ? null : pr.id))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        >
                          <span>{isExpanded ? 'بستن جزئیات برآورد' : 'جزئیات برآورد و اطلاعات'}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expanded Details Drawer */}
                    {isExpanded && (
                      <div className="border-t border-[#E2DDD0] bg-[#FAF8F3] p-4 sm:p-5 space-y-4">
                        {pr.estimateSummary && (
                          <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3 text-xs leading-6 text-[#263448]">
                            <strong className="text-[#1D3250]">شرح و مبنای برآورد: </strong>
                            {pr.estimateSummary}
                          </div>
                        )}

                        {pr.estimateItems && pr.estimateItems.length > 0 ? (
                          <div className="overflow-x-auto rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
                            <table className="w-full text-right text-xs">
                              <thead>
                                <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-[11px] text-[#5B6268]">
                                  <th className="px-3 py-2 font-medium">ردیف</th>
                                  <th className="px-3 py-2 font-medium">شرح ردیف برآورد</th>
                                  <th className="px-3 py-2 font-medium">واحد</th>
                                  <th className="px-3 py-2 font-medium">مقدار</th>
                                  <th className="px-3 py-2 font-medium">بهای واحد (ریال)</th>
                                  <th className="px-3 py-2 font-medium">جمع ردیف (ریال)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#EFECE4]">
                                {pr.estimateItems.map((line, idx) => (
                                  <tr key={line.id}>
                                    <td className="px-3 py-2 tabular-nums text-[#788290]">
                                      {toPersianDigits(idx + 1)}
                                    </td>
                                    <td className="px-3 py-2 font-medium text-[#263448]">
                                      {line.title}
                                    </td>
                                    <td className="px-3 py-2 text-[#5B6573]">{line.unit || '—'}</td>
                                    <td className="px-3 py-2 tabular-nums text-[#5B6573]">
                                      {line.quantity ? toPersianDigits(line.quantity) : '—'}
                                    </td>
                                    <td className="px-3 py-2 tabular-nums text-[#5B6573]">
                                      {line.unitPrice ? formatAmount(line.unitPrice) : '—'}
                                    </td>
                                    <td className="px-3 py-2 font-semibold tabular-nums text-[#1D3250]">
                                      {formatAmount(line.amount)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="rounded-xl border border-dashed border-[#D4CEBF] bg-[#FFFFFF] p-3 text-center text-xs text-[#788290]">
                            ردیف‌های تفکیکی برآورد برای این پیشنهاد ثبت نشده است؛ از دکمه «ویرایش» می‌توانید جزئیات ردیف‌ها را اضافه کنید.
                          </div>
                        )}

                        {pr.estimateDocuments && pr.estimateDocuments.length > 0 && (
                          <div className="space-y-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D3250]">
                              <Paperclip className="h-3.5 w-3.5 text-[#354F73]" />
                              <span>
                                مستندات و فایل‌های پیوست برآورد ({toPersianDigits(pr.estimateDocuments.length)} مورد)
                              </span>
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {pr.estimateDocuments.map((doc) => (
                                <button
                                  key={doc.id}
                                  type="button"
                                  onClick={async () => {
                                    setDownloadNotice(null);
                                    const blob = dataUrlToBlob(doc.dataUrl);
                                    const outcome = await saveBinaryFile(
                                      blob,
                                      doc.title || 'estimate-document',
                                      'attachments',
                                      blob.type
                                    );
                                    if (!outcome.ok && !outcome.cancelled) {
                                      setDownloadNotice(
                                        outcome.error || `ذخیره پیوست «${doc.title}» ناموفق بود.`
                                      );
                                    }
                                  }}
                                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#243B5A] hover:border-[#243B5A] hover:bg-[#F5F7FB] cursor-pointer text-right"
                                >
                                  <span className="truncate font-medium">{doc.title}</span>
                                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#5B6573]">
                                    <span>{formatFileSize(doc.sizeBytes)}</span>
                                    <Download className="h-3.5 w-3.5 text-[#243B5A]" />
                                  </span>
                                </button>
                              ))}
                            </div>
                            {downloadNotice && (
                              <p role="alert" className="text-[11px] text-[#9E3B3B]">
                                {downloadNotice}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
                  </div>
                )}
              </div>
            </details>
          )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Organizational 20-Column Annual Budget Proposal Form (inside Next-Year Proposals section) */}
      {subTab === 'org-proposal' && (
        <OrgBudgetProposalFormView
          store={store}
          initialSheetId={selectedOrgProposalId}
          initialAction={pendingOrgFormAction}
          onClearInitialAction={() => setPendingOrgFormAction(null)}
          onBack={() => (onBack ? onBack() : handleSelectSubTab('proposals'))}
        />
      )}

      {/* Organizational 14-Column Budget & Execution Tracking Form (inside Project Credits section) */}
      {subTab === 'org-tracking' && (
        <OrgBudgetTrackingFormView
          store={store}
          initialAction={pendingOrgFormAction}
          onClearInitialAction={() => setPendingOrgFormAction(null)}
          onBack={() => (onBack ? onBack() : handleSelectSubTab('credits'))}
        />
      )}

      {/* Bottom Page Section: Clean Budget Report Exports */}
      {subTab !== 'org-proposal' && subTab !== 'org-tracking' && (
        <SectionReportExportBar
          buildExport={() =>
            buildBudgetReportPayload(
              projectFinancialRows,
              donutScopeProjectId,
              store.settings.letterhead
            )
          }
        />
      )}

      {/* Edit Project Budget Floating Window */}
      {editingBudget && (
        <BudgetEditWindow
          project={editingBudget.project}
          initial={editingBudget.budget}
          confirmerName={store.settings.deviceName}
          onClose={() => setEditingBudget(null)}
          onSave={async (updated) => {
            await store.saveBudget(updated, editingBudget.project.title);
            setEditingBudget(null);
          }}
        />
      )}

      {/* New Payment Floating Window */}
      {paymentModalOpen && (
        <FloatingWindow
          title="ثبت پرداخت مالی (کنترل سند، مانده و مغایرت مرجع)"
          onClose={() => setPaymentModalOpen(false)}
          width={640}
        >
          <form onSubmit={handleSavePayment} className="space-y-3.5">
            {payFormError && (
              <div role="alert" className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]">
                {payFormError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6268]">پروژه مرتبط *</label>
                <select
                  required
                  value={payProjectId}
                  onChange={(e) => {
                    setPayProjectId(e.target.value);
                    setPayStatementId('');
                    setPayStatementRef('');
                    setPayFormError('');
                  }}
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                >
                  {store.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#5B6268]">اتصال به صورت‌وضعیت (اختیاری)</label>
                <select
                  value={payStatementId}
                  onChange={(e) => {
                    const stId = e.target.value;
                    setPayStatementId(stId);
                    if (stId && selectedPayRow) {
                      const entry = selectedPayRow.ledger.statementLedgers.find(
                        (item) => item.statement.id === stId
                      );
                      if (entry) {
                        setPayStatementRef(
                          `صورت‌وضعیت شماره ${entry.statement.statementNumber} (${entry.statement.statementType})`
                        );
                        if (!payAmount && entry.remainingPayableAmount > 0) {
                          setPayAmount(String(entry.remainingPayableAmount));
                        }
                      }
                    }
                  }}
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-xs"
                >
                  <option value="">پرداخت عمومی پروژه / بدون اتصال مستقیم</option>
                  {(selectedPayRow?.ledger.statementLedgers ?? []).map((entry) => (
                    <option key={entry.statement.id} value={entry.statement.id}>
                      شماره {toPersianDigits(entry.statement.statementNumber)} ({entry.statement.statementType}) — خالص: {formatAmount(entry.netPayableAmount)} — مانده: {formatAmount(entry.remainingPayableAmount)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedPayProject && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] px-3 py-2 text-[11px] text-[#5B6573]">
                <span>پیمانکار: <strong className="text-[#243B5A]">{selectedPayProject.contractor || 'ثبت‌نشده'}</strong></span>
                <span>قرارداد: <strong className="text-[#243B5A]">{selectedPayProject.contractNumber || '—'}</strong></span>
                {selectedPayRow && (
                  <span>
                    مانده تأییدشده پیمانکار:{' '}
                    <strong className="text-[#2D6A4F]">
                      {formatRial(selectedPayRow.ledger.confirmedContractorPayableBalance)}
                    </strong>
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6268]">مبلغ پرداختی (ریال) *</label>
                <MoneyInput
                  required
                  value={payAmount}
                  onValueChange={(_num, cleanStr) => {
                    setPayAmount(cleanStr);
                    setPayFormError('');
                  }}
                  placeholder="مبلغ پرداخت به ریال"
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6268]">تاریخ پرداخت</label>
                <JalaliDateInput
                  value={payDate}
                  onChange={setPayDate}
                  required
                  ariaLabel="تاریخ پرداخت شمسی"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#5B6268]">شماره سند مالی / چک</label>
                <input
                  type="text"
                  value={payVoucher}
                  onChange={(e) => setPayVoucher(e.target.value)}
                  placeholder="درج شماره سند برای احتساب قطعی"
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#5B6268]">مرجع صورت‌وضعیت</label>
                <input
                  type="text"
                  value={payStatementRef}
                  onChange={(e) => setPayStatementRef(e.target.value)}
                  placeholder="مثال: صورت‌وضعیت موقت ۲"
                  className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                />
              </div>
            </div>

            {!payVoucher.trim() && (
              <div className="flex items-start gap-2 rounded-lg border border-[#D4B46A] bg-[#FDF6E3] px-3 py-2 text-[11px] text-[#785616]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B38834]" />
                <span>
                  در صورت خالی بودن شماره سند مالی معتبر، این رکورد با وضعیت «ثبت‌شده (فاقد سند معتبر)» ذخیره می‌شود و تا زمان ثبت شماره سند در جمع پرداخت‌های قطعی محاسبه نمی‌گردد.
                </span>
              </div>
            )}

            {liveOverpaymentCheck?.isOverpayment && (
              <div className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] p-3 space-y-2 text-xs text-[#9E3B3B]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-bold">هشدار پرداخت مازاد ({liveOverpaymentCheck.scopeLabel})</div>
                    <div className="mt-0.5 text-[11px]">{liveOverpaymentCheck.message}</div>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium">دلیل تأیید پرداخت مازاد *</label>
                  <input
                    type="text"
                    value={payOverpaymentReason}
                    onChange={(e) => {
                      setPayOverpaymentReason(e.target.value);
                      setPayFormError('');
                    }}
                    placeholder="مثال: علی‌الحساب مصوب مدیریت / مجوز تنخواه..."
                    className="w-full rounded border border-[#D8B4B4] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
                  />
                </div>
              </div>
            )}

            <DiscrepancyComparisonPanel
              enteredAmount={Number(payAmount) || 0}
              comparison={payComparison}
              overrideLogs={payOverrideLogs}
              confirmerName={store.settings.deviceName}
              fieldKey="paymentAmount"
              fieldLabel="مبلغ سند پرداخت"
              enteredLabel="مبلغ پرداختی واردشده"
              onUpdateComparison={setPayComparison}
              onAcceptReferenceAmount={(refVal, audit, updatedComp) => {
                setPayAmount(String(refVal));
                setPayComparison(updatedComp);
                setPayOverrideLogs((prev) => [...prev, audit]);
              }}
              onConfirmOverrideWithReason={(audit, updatedComp) => {
                setPayComparison(updatedComp);
                setPayOverrideLogs((prev) => [...prev, audit]);
              }}
            />

            <div>
              <label className="mb-1 block text-xs text-[#5B6268]">توضیحات</label>
              <textarea
                rows={2}
                value={payDesc}
                onChange={(e) => setPayDesc(e.target.value)}
                className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="border border-[#CEC7B6] px-4 py-2 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs text-[#FAF8F3] cursor-pointer"
              >
                ثبت پرداخت
              </button>
            </div>
          </form>
        </FloatingWindow>
      )}

      {/* Reverse / Amend Payment Floating Window (Non-destructive Audit Trail) */}
      {reversingPayment && (
        <FloatingWindow
          title="ابطال / اصلاح سند پرداخت با حفظ سابقه حسابرسی"
          onClose={() => setReversingPayment(null)}
          width={560}
        >
          <form onSubmit={handleConfirmReverseOrAmend} className="space-y-3.5 text-xs">
            <div className="rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-1">
              <div className="font-semibold text-[#243B5A]">
                سند فعلی: {reversingPayment.voucherNumber || 'بدون شماره'} · مبلغ: {formatRial(reversingPayment.amount)}
              </div>
              <div className="text-[#5B6573]">
                پروژه: {projectMap.get(reversingPayment.projectId)?.title ?? '—'} · تاریخ: {formatJalaliDate(reversingPayment.date)}
              </div>
            </div>

            {revError && (
              <div role="alert" className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-[#9E3B3B]">
                {revError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRevMode('amend')}
                className={`rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer ${
                  revMode === 'amend'
                    ? 'border-[#243B5A] bg-[#E5EBF2] text-[#243B5A]'
                    : 'border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573]'
                }`}
              >
                ابطال و ثبت سند اصلاحی جدید
              </button>
              <button
                type="button"
                onClick={() => setRevMode('reverse')}
                className={`rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer ${
                  revMode === 'reverse'
                    ? 'border-[#9E3B3B] bg-[#FBF1F1] text-[#9E3B3B]'
                    : 'border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573]'
                }`}
              >
                ابطال قطعی (بدون جایگزین)
              </button>
            </div>

            {revMode === 'amend' && (
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">مبلغ اصلاحی (ریال) *</label>
                  <MoneyInput
                    required
                    compact
                    value={revAmount}
                    onValueChange={(_num, cleanStr) => setRevAmount(cleanStr)}
                    placeholder="مبلغ اصلاحی"
                    className="w-full rounded border border-[#CEC7B6] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">شماره سند جدید</label>
                  <input
                    type="text"
                    value={revVoucher}
                    onChange={(e) => setRevVoucher(e.target.value)}
                    className="w-full rounded border border-[#CEC7B6] bg-[#FAF8F3] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">تاریخ سند جدید</label>
                  <JalaliDateInput value={revDate} onChange={setRevDate} compact ariaLabel="تاریخ سند اصلاحی" />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs text-[#5B6268]">علت ابطال یا اصلاح (الزامی برای دفتر رویدادها) *</label>
              <textarea
                rows={2}
                required
                value={revReason}
                onChange={(e) => setRevReason(e.target.value)}
                placeholder="توضیح دقیق علت ابطال یا اصلاح مبلغ/شماره سند..."
                className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReversingPayment(null)}
                className="rounded border border-[#CEC7B6] px-4 py-2 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="rounded border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] cursor-pointer"
              >
                تأیید و ثبت در دفتر حسابرسی
              </button>
            </div>
          </form>
        </FloatingWindow>
      )}

      {/* Proposal Floating Window (Comprehensive & Flexible) */}
      {proposalEditing !== undefined && (
        <BudgetProposalEditor
          initial={proposalEditing}
          projects={store.projects}
          libraryImages={store.golzarImages}
          deviceId={store.settings.deviceId}
          onClose={() => setProposalEditing(undefined)}
          onSave={async (record, isNew) => {
            await store.saveProposal(record, isNew);
            setProposalEditing(undefined);
          }}
        />
      )}

      {/* Proposal Image Lightbox */}
      {previewImage && (
        <FloatingWindow
          title={previewImage.caption || 'نمایش مستند تصویری پیشنهاد بودجه'}
          onClose={() => setPreviewImage(null)}
          width={680}
        >
          <div className="space-y-3">
            <div className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-2">
              <img
                src={previewImage.dataUrl}
                alt={previewImage.caption || 'مستند تصویری پیشنهاد بودجه'}
                className="mx-auto max-h-[65vh] w-auto max-w-full rounded-lg object-contain"
              />
            </div>
            {previewImage.caption && (
              <p className="text-center text-xs text-[#263448]">{previewImage.caption}</p>
            )}
          </div>
        </FloatingWindow>
      )}

      <ConfirmDialog
        open={Boolean(deletingProposal)}
        title="حذف پیشنهاد بودجه"
        message={`آیا از حذف پیشنهاد «${deletingProposal?.title ?? ''}» اطمینان دارید؟`}
        confirmLabel="حذف"
        danger
        requireAcknowledge
        onCancel={() => setDeletingProposal(null)}
        onConfirm={async () => {
          if (deletingProposal) {
            await runWithConfirmBypass(() => store.deleteProposal(deletingProposal));
            setDeletingProposal(null);
          }
        }}
      />

    </div>
  );
};

const BudgetEditWindow: React.FC<{
  project: Project;
  initial: ProjectBudget;
  confirmerName: string;
  onSave: (budget: ProjectBudget) => Promise<void>;
  onClose: () => void;
}> = ({ project, initial, confirmerName, onSave, onClose }) => {
  const currentJalaliYear = useMemo(() => todayJalaliParts().jy, []);
  const [fiscalYear, setFiscalYear] = useState(initial.fiscalYear || project.fiscalYear || '');
  const [budgetCode, setBudgetCode] = useState(initial.budgetCode || project.budgetCode || '');
  const [fundingSource, setFundingSource] = useState(initial.fundingSource || project.fundingSource || '');
  const toBlankIfZero = (v?: number) => (v && v > 0 ? String(v) : '');
  const [approvedCredit, setApprovedCredit] = useState(() => toBlankIfZero(initial.approvedCredit));
  const [notifiedCredit, setNotifiedCredit] = useState(() => toBlankIfZero(initial.notifiedCredit));
  const [allocatedCredit, setAllocatedCredit] = useState(() => toBlankIfZero(initial.allocatedCredit));
  const [fundedCredit, setFundedCredit] = useState(() => toBlankIfZero(initial.fundedCredit));
  const [committedAmount, setCommittedAmount] = useState(() => toBlankIfZero(initial.committedAmount));
  const [submittedStatementAmount, setSubmittedStatementAmount] = useState(() =>
    toBlankIfZero(initial.submittedStatementAmount)
  );
  const [approvedStatementAmount, setApprovedStatementAmount] = useState(() =>
    toBlankIfZero(initial.approvedStatementAmount)
  );
  const [allocationDate, setAllocationDate] = useState(
    initial.allocationDate || project.notificationDate || project.contractDate || ''
  );
  const [showMonthlyGrid, setShowMonthlyGrid] = useState(() =>
    Boolean(
      initial.monthlyAllocations &&
        Object.values(initial.monthlyAllocations).some((v) => Number(v) > 0)
    )
  );
  const [monthlyValues, setMonthlyValues] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    for (let m = 1; m <= 12; m += 1) {
      const val = initial.monthlyAllocations?.[m];
      map[m] = val && val > 0 ? String(val) : '';
    }
    return map;
  });
  const [notes, setNotes] = useState(initial.notes);
  const [referenceComparison, setReferenceComparison] = useState<DiscrepancyComparison | undefined>(
    initial.referenceComparison
  );
  const [overrideLogs, setOverrideLogs] = useState<OverrideAuditEntry[]>(
    initial.overrideLogs ?? []
  );

  const monthlySum = useMemo(() => {
    let total = 0;
    for (let m = 1; m <= 12; m += 1) {
      total += Number(monthlyValues[m]) || 0;
    }
    return total;
  }, [monthlyValues]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedMonthly: Record<number, number> = {};
    for (let m = 1; m <= 12; m += 1) {
      const num = Number(monthlyValues[m]) || 0;
      if (num > 0) cleanedMonthly[m] = num;
    }
    const hasMonthly = Object.keys(cleanedMonthly).length > 0;
    const finalAllocated =
      Number(allocatedCredit) > 0 ? Number(allocatedCredit) : hasMonthly ? monthlySum : 0;

    await onSave({
      ...initial,
      fiscalYear: fiscalYear.trim() || undefined,
      budgetCode: budgetCode.trim() || undefined,
      fundingSource: fundingSource.trim() || undefined,
      approvedCredit: Number(approvedCredit) || 0,
      notifiedCredit: Number(notifiedCredit) || 0,
      allocatedCredit: finalAllocated,
      fundedCredit: Number(fundedCredit) || 0,
      committedAmount: Number(committedAmount) || 0,
      submittedStatementAmount: Number(submittedStatementAmount) || 0,
      approvedStatementAmount: Number(approvedStatementAmount) || 0,
      allocationDate: allocationDate || undefined,
      allocationYear: hasMonthly ? currentJalaliYear : initial.allocationYear,
      monthlyAllocations: hasMonthly ? cleanedMonthly : undefined,
      notes: notes.trim(),
      referenceComparison,
      overrideLogs: overrideLogs.length > 0 ? overrideLogs : undefined,
    });
  };

  return (
    <FloatingWindow title={`ویرایش بودجه و اعتبارات: ${project.title}`} onClose={onClose} width={720}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">سال مالی</label>
            <input
              type="text"
              value={fiscalYear}
              onChange={(e) => setFiscalYear(e.target.value)}
              placeholder="مثال: ۱۴۰۵"
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">کد ردیف بودجه</label>
            <input
              type="text"
              value={budgetCode}
              onChange={(e) => setBudgetCode(e.target.value)}
              placeholder="مثال: ۱۲۰۴۰۱"
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">محل تأمین اعتبار</label>
            <input
              type="text"
              value={fundingSource}
              onChange={(e) => setFundingSource(e.target.value)}
              placeholder="مثال: عمرانی تملک / جاری"
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {[
            { label: 'اعتبار مصوب (میلیون ریال)', val: approvedCredit, set: setApprovedCredit },
            { label: 'اعتبار ابلاغی (میلیون ریال)', val: notifiedCredit, set: setNotifiedCredit },
            {
              label: 'اعتبار تخصیص‌یافته (میلیون ریال)',
              val: allocatedCredit,
              set: setAllocatedCredit,
            },
            { label: 'تأمین اعتبار (میلیون ریال)', val: fundedCredit, set: setFundedCredit },
            { label: 'مبلغ تعهدشده (میلیون ریال)', val: committedAmount, set: setCommittedAmount },
            {
              label: 'صورت‌وضعیت ارائه‌شده (میلیون ریال)',
              val: submittedStatementAmount,
              set: setSubmittedStatementAmount,
            },
            {
              label: 'صورت‌وضعیت تأییدشده (میلیون ریال)',
              val: approvedStatementAmount,
              set: setApprovedStatementAmount,
            },
          ].map((field) => (
            <div key={field.label}>
              <label className="mb-1 block text-xs text-[#5B6268]">{field.label}</label>
              <MoneyInput
                unit="میلیون ریال"
                storageUnit="ریال"
                value={field.val}
                onValueChange={(_num, cleanStr) => field.set(cleanStr)}
                className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#2B3033]"
              />
            </div>
          ))}
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">تاریخ تخصیص اعتبار (شمسی)</label>
            <JalaliDateInput
              value={allocationDate}
              onChange={setAllocationDate}
              ariaLabel="تاریخ تخصیص اعتبار"
            />
          </div>
        </div>

        <DiscrepancyComparisonPanel
          enteredAmount={Number(approvedCredit) || 0}
          comparison={referenceComparison}
          overrideLogs={overrideLogs}
          confirmerName={confirmerName}
          fieldKey="approvedCredit"
          fieldLabel="اعتبار مصوب پروژه"
          enteredLabel="اعتبار مصوب فعلی"
          onUpdateComparison={setReferenceComparison}
          onAcceptReferenceAmount={(refVal, audit, updatedComp) => {
            setApprovedCredit(String(refVal));
            setReferenceComparison(updatedComp);
            setOverrideLogs((prev) => [...prev, audit]);
          }}
          onConfirmOverrideWithReason={(audit, updatedComp) => {
            setReferenceComparison(updatedComp);
            setOverrideLogs((prev) => [...prev, audit]);
          }}
        />

        {/* Optional Monthly Allocation Breakdown for Current Year */}
        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowMonthlyGrid((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#243B5A] hover:underline cursor-pointer"
            >
              {showMonthlyGrid ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              <span>
                تفکیک ماهانه اعتبار تخصیص‌یافته سال {toPersianDigits(currentJalaliYear)} (اختیاری)
              </span>
            </button>

            {showMonthlyGrid && monthlySum > 0 && (
              <button
                type="button"
                onClick={() => setAllocatedCredit(String(monthlySum))}
                className="rounded-lg border border-[#243B5A]/30 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
              >
                اعمال جمع ماه‌ها ({formatAmount(monthlySum)} ریال) در تخصیص‌یافته
              </button>
            )}
          </div>

          {showMonthlyGrid && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {JALALI_MONTH_NAMES.map((mName, idx) => {
                const mNum = idx + 1;
                return (
                  <div key={mName}>
                    <label className="mb-1 block text-[11px] text-[#5B6573]">{mName}</label>
                    <MoneyInput
                      compact
                      unit="میلیون ریال"
                      storageUnit="ریال"
                      value={monthlyValues[mNum] ?? ''}
                      onValueChange={(_num, cleanStr) =>
                        setMonthlyValues((prev) => ({
                          ...prev,
                          [mNum]: cleanStr,
                        }))
                      }
                      placeholder=""
                      className="w-full rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs text-[#5B6268]">ملاحظات مالی</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#CEC7B6] px-4 py-2 text-xs cursor-pointer"
          >
            انصراف
          </button>
          <button
            type="submit"
            className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs text-[#FAF8F3] cursor-pointer"
          >
            ذخیره اطلاعات مالی
          </button>
        </div>
      </form>
    </FloatingWindow>
  );
};
