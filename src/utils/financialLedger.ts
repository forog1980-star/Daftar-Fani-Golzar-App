import {
  FinancialEvent,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../types';
import { calculateStatementFinancials } from './statementCalculations';

export interface ProjectContractSummary {
  initialContractAmount: number;
  approvedAmendmentsAmount: number;
  pendingAmendmentsAmount: number;
  modifiedContractAmount: number;
  has25PercentAuthorization: boolean;
  twentyFivePercentCeilingAmount: number;
  authorizedCeilingAmount: number;
  approvedTimeExtensionDays: number;
  approvedAmendmentsCount: number;
  pendingAmendmentsCount: number;
}

export interface StatementLedgerEntry {
  statement: ProgressStatement;
  modifiedContractAmount: number;
  allowedCeilingAmount: number;
  cumulativeAmount: number;
  effectiveVatAmount: number;
  totalDeductions: number;
  netPayableAmount: number;
  confirmedPaidAmount: number;
  unvoucheredPaymentsAmount: number;
  reversedPaymentsAmount: number;
  remainingPayableAmount: number;
  isTechnicallyReviewed: boolean;
  isApprovedPayable: boolean;
  isFinanceReferred: boolean;
  isFunded: boolean;
  isDisputedOrReturned: boolean;
}

export interface ProjectFinancialLedger {
  projectId: string;
  contractSummary: ProjectContractSummary;
  approvedCredit: number;
  notifiedCredit: number;
  allocatedCredit: number;
  fundedCredit: number;
  committedAmount: number;
  effectiveCommittedAmount: number;
  submittedCount: number;
  submittedGrossTotal: number;
  submittedNetTotal: number;
  technicallyReviewedTotal: number;
  approvedPayableTotal: number;
  financeReferredTotal: number;
  fundedStatementsTotal: number;
  confirmedPaidTotal: number;
  unvoucheredPaymentsTotal: number;
  reversedOrVoidPaymentsTotal: number;
  confirmedContractorPayableBalance: number;
  unapprovedSubmittedAmount: number;
  disputedOrPendingTotal: number;
  usableRemainingCredit: number;
  remainingCreditAfterApproved: number;
  creditOverrunWarning: boolean;
  statementLedgers: StatementLedgerEntry[];
  eventsCount: number;
}

export interface GlobalFinancialLedger {
  totalApprovedCredit: number;
  totalNotifiedCredit: number;
  totalAllocatedCredit: number;
  totalFundedCredit: number;
  totalCommittedAmount: number;
  totalContractInitialAmount: number;
  totalContractModifiedAmount: number;
  totalSubmittedStatementsAmount: number;
  totalTechnicallyReviewedAmount: number;
  totalApprovedPayableAmount: number;
  totalFinanceReferredAmount: number;
  totalConfirmedPaidAmount: number;
  totalUnvoucheredPaymentsAmount: number;
  totalConfirmedContractorBalance: number;
  totalUnapprovedSubmittedAmount: number;
  totalDisputedOrPendingAmount: number;
  totalUsableRemainingCredit: number;
  byProject: Record<string, ProjectFinancialLedger>;
}

export function calculateContractSummary(project: Project): ProjectContractSummary {
  const initialContractAmount = Math.max(
    0,
    Number(project.initialContractAmount ?? project.contractAmount ?? 0)
  );
  const amendments = project.contractAmendments ?? [];
  const approvedAmendments = amendments.filter((a) => a.approved);
  const pendingAmendments = amendments.filter((a) => !a.approved);

  const approvedAmendmentsAmount = approvedAmendments.reduce(
    (sum, a) => sum + Number(a.amountChange || 0),
    0
  );
  const pendingAmendmentsAmount = pendingAmendments.reduce(
    (sum, a) => sum + Number(a.amountChange || 0),
    0
  );
  const approvedTimeExtensionDays = approvedAmendments.reduce(
    (sum, a) => sum + Number(a.timeExtensionDays || 0),
    0
  );

  // If project already stores a higher contractAmount without initialContractAmount split and has no amendments
  const modifiedContractAmount = Math.max(0, initialContractAmount + approvedAmendmentsAmount);
  const has25PercentAuthorization = Boolean(project.has25PercentAuthorization);
  const twentyFivePercentCeilingAmount = Math.round(modifiedContractAmount * 0.25);
  const authorizedCeilingAmount = has25PercentAuthorization
    ? modifiedContractAmount + twentyFivePercentCeilingAmount
    : modifiedContractAmount;

  return {
    initialContractAmount,
    approvedAmendmentsAmount,
    pendingAmendmentsAmount,
    modifiedContractAmount,
    has25PercentAuthorization,
    twentyFivePercentCeilingAmount,
    authorizedCeilingAmount,
    approvedTimeExtensionDays,
    approvedAmendmentsCount: approvedAmendments.length,
    pendingAmendmentsCount: pendingAmendments.length,
  };
}

/**
 * Only non-voided payments backed by an explicit valid voucher number count as confirmed payments.
 */
export function isPaymentConfirmedValid(payment: PaymentRecord): boolean {
  if (payment.paymentStatus === 'باطل‌شده') return false;
  if (payment.hasValidVoucher === false) return false;
  if (!String(payment.voucherNumber || '').trim()) return false;
  return Number(payment.amount || 0) > 0;
}

export function isStatementDisputedOrReturned(st: ProgressStatement): boolean {
  if (st.status === 'دارای نقص' || st.status === 'متوقف') return true;
  if (st.defectResolutionStatus === 'باقی‌مانده') return true;
  return Boolean(
    st.workflowStages?.some(
      (w) =>
        w.status === 'نیازمند اصلاح' ||
        w.status === 'عودت‌شده' ||
        w.status === 'متوقف / عودت'
    )
  );
}

export function isStatementTechnicallyReviewed(st: ProgressStatement): boolean {
  if (st.status === 'متوقف' || st.status === 'دارای نقص') return false;
  return (
    st.technicalReviewResult === 'تأیید فنی' ||
    st.technicalReviewResult === 'تأیید فنی مشروط' ||
    st.status === 'تأیید فنی' ||
    st.status === 'ارجاع مالی' ||
    st.status === 'پرداخت‌شده' ||
    st.status === 'مختومه' ||
    Boolean(st.workflowStages?.some((w) => w.key === 'supervisor' && w.status === 'تأییدشده'))
  );
}

/**
 * Strictly separates submitted/draft statements from approved payable statements.
 * Unapproved submitted statements MUST NEVER inflate confirmed contractor payable balance!
 */
export function isStatementApprovedPayable(st: ProgressStatement): boolean {
  if (st.status === 'متوقف' || st.status === 'دارای نقص') return false;
  if (
    st.status === 'تأیید فنی' ||
    st.status === 'ارجاع مالی' ||
    st.status === 'پرداخت‌شده' ||
    st.status === 'مختومه'
  ) {
    return true;
  }
  const hasApprovedManagementOrFinance = Boolean(
    st.workflowStages?.some(
      (w) =>
        (w.key === 'management' || w.key === 'finance_referral' || w.key === 'final_result') &&
        w.status === 'تأییدشده'
    )
  );
  return hasApprovedManagementOrFinance;
}

export function isStatementFinanceReferred(st: ProgressStatement): boolean {
  if (st.status === 'متوقف') return false;
  return (
    st.status === 'ارجاع مالی' ||
    st.status === 'پرداخت‌شده' ||
    st.status === 'مختومه' ||
    Boolean(st.workflowStages?.some((w) => w.key === 'finance_referral' && w.status === 'تأییدشده'))
  );
}

export function isStatementFunded(st: ProgressStatement): boolean {
  if (st.status === 'متوقف') return false;
  return Boolean(
    st.workflowStages?.some((w) => w.key === 'funding' && w.status === 'تأییدشده')
  );
}

export function calculateStatementLedger(
  statement: ProgressStatement,
  projectPayments: PaymentRecord[]
): StatementLedgerEntry {
  const calc = calculateStatementFinancials(statement);
  const linkedPayments = projectPayments.filter((p) => p.statementId === statement.id);

  const confirmedPaidAmount = linkedPayments
    .filter(isPaymentConfirmedValid)
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const reversedPaymentsAmount = linkedPayments
    .filter((p) => p.paymentStatus === 'باطل‌شده')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const unvoucheredPaymentsAmount = linkedPayments
    .filter((p) => p.paymentStatus !== 'باطل‌شده' && !isPaymentConfirmedValid(p))
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const approvedPayable = isStatementApprovedPayable(statement);
  const payableBase = approvedPayable ? Math.max(0, calc.netPayableAmount) : 0;

  return {
    statement,
    modifiedContractAmount: calc.modifiedContractAmount,
    allowedCeilingAmount: calc.allowedCeilingAmount,
    cumulativeAmount: calc.cumulativeAmount,
    effectiveVatAmount: calc.effectiveVatAmount,
    totalDeductions: calc.totalDeductions,
    netPayableAmount: calc.netPayableAmount,
    confirmedPaidAmount,
    unvoucheredPaymentsAmount,
    reversedPaymentsAmount,
    remainingPayableAmount: Math.max(0, payableBase - confirmedPaidAmount),
    isTechnicallyReviewed: isStatementTechnicallyReviewed(statement),
    isApprovedPayable: approvedPayable,
    isFinanceReferred: isStatementFinanceReferred(statement),
    isFunded: isStatementFunded(statement),
    isDisputedOrReturned: isStatementDisputedOrReturned(statement),
  };
}

export function calculateProjectFinancialLedger(
  project: Project,
  budget: ProjectBudget | undefined,
  projectStatements: ProgressStatement[],
  projectPayments: PaymentRecord[],
  projectEvents: FinancialEvent[] = []
): ProjectFinancialLedger {
  const contractSummary = calculateContractSummary(project);
  const statementLedgers = projectStatements.map((st) =>
    calculateStatementLedger(st, projectPayments)
  );

  const approvedCredit = Math.max(0, Number(budget?.approvedCredit || 0));
  const notifiedCredit = Math.max(0, Number(budget?.notifiedCredit || 0));
  const allocatedCredit = Math.max(0, Number(budget?.allocatedCredit || 0));
  const fundedCredit = Math.max(0, Number(budget?.fundedCredit || 0));
  const committedAmount = Math.max(0, Number(budget?.committedAmount || 0));
  const effectiveCommittedAmount =
    committedAmount > 0 ? committedAmount : contractSummary.modifiedContractAmount;

  let submittedGrossTotal = 0;
  let submittedNetTotal = 0;
  let technicallyReviewedTotal = 0;
  let approvedPayableTotal = 0;
  let financeReferredTotal = 0;
  let fundedStatementsTotal = 0;
  let disputedOrPendingTotal = 0;

  for (const entry of statementLedgers) {
    if (entry.statement.status !== 'متوقف') {
      submittedGrossTotal += Math.max(0, Number(entry.statement.currentStatementAmount || 0));
      submittedNetTotal += Math.max(0, entry.netPayableAmount);
    }
    if (entry.isTechnicallyReviewed) {
      technicallyReviewedTotal += Math.max(0, entry.netPayableAmount);
    }
    if (entry.isApprovedPayable) {
      approvedPayableTotal += Math.max(0, entry.netPayableAmount);
    }
    if (entry.isFinanceReferred) {
      financeReferredTotal += Math.max(0, entry.netPayableAmount);
    }
    if (entry.isFunded) {
      fundedStatementsTotal += Math.max(0, entry.netPayableAmount);
    }
    if (entry.isDisputedOrReturned) {
      disputedOrPendingTotal += Math.max(0, entry.netPayableAmount);
    }
  }

  const confirmedPaidTotal = projectPayments
    .filter(isPaymentConfirmedValid)
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const reversedOrVoidPaymentsTotal = projectPayments
    .filter((p) => p.paymentStatus === 'باطل‌شده')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const unvoucheredPaymentsTotal = projectPayments
    .filter((p) => p.paymentStatus !== 'باطل‌شده' && !isPaymentConfirmedValid(p))
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const confirmedContractorPayableBalance = Math.max(0, approvedPayableTotal - confirmedPaidTotal);
  const unapprovedSubmittedAmount = Math.max(0, submittedNetTotal - approvedPayableTotal);
  const usableRemainingCredit = allocatedCredit - confirmedPaidTotal;
  const remainingCreditAfterApproved = allocatedCredit - approvedPayableTotal;
  const creditOverrunWarning =
    (allocatedCredit > 0 && confirmedPaidTotal > allocatedCredit) ||
    (approvedCredit > 0 && approvedPayableTotal > approvedCredit);

  return {
    projectId: project.id,
    contractSummary,
    approvedCredit,
    notifiedCredit,
    allocatedCredit,
    fundedCredit,
    committedAmount,
    effectiveCommittedAmount,
    submittedCount: projectStatements.length,
    submittedGrossTotal,
    submittedNetTotal,
    technicallyReviewedTotal,
    approvedPayableTotal,
    financeReferredTotal,
    fundedStatementsTotal,
    confirmedPaidTotal,
    unvoucheredPaymentsTotal,
    reversedOrVoidPaymentsTotal,
    confirmedContractorPayableBalance,
    unapprovedSubmittedAmount,
    disputedOrPendingTotal,
    usableRemainingCredit,
    remainingCreditAfterApproved,
    creditOverrunWarning,
    statementLedgers,
    eventsCount: projectEvents.length,
  };
}

export function calculateGlobalFinancialLedger(params: {
  projects: Project[];
  budgets: ProjectBudget[];
  statements: ProgressStatement[];
  payments: PaymentRecord[];
  events?: FinancialEvent[];
}): GlobalFinancialLedger {
  const byProject: Record<string, ProjectFinancialLedger> = {};
  const events = params.events ?? [];

  let totalApprovedCredit = 0;
  let totalNotifiedCredit = 0;
  let totalAllocatedCredit = 0;
  let totalFundedCredit = 0;
  let totalCommittedAmount = 0;
  let totalContractInitialAmount = 0;
  let totalContractModifiedAmount = 0;
  let totalSubmittedStatementsAmount = 0;
  let totalTechnicallyReviewedAmount = 0;
  let totalApprovedPayableAmount = 0;
  let totalFinanceReferredAmount = 0;
  let totalConfirmedPaidAmount = 0;
  let totalUnvoucheredPaymentsAmount = 0;
  let totalConfirmedContractorBalance = 0;
  let totalUnapprovedSubmittedAmount = 0;
  let totalDisputedOrPendingAmount = 0;
  let totalUsableRemainingCredit = 0;

  for (const project of params.projects) {
    const budget = params.budgets.find((b) => b.projectId === project.id);
    const pStmts = params.statements.filter((s) => s.projectId === project.id);
    const pPays = params.payments.filter((p) => p.projectId === project.id);
    const pEvents = events.filter((e) => e.projectId === project.id);

    const ledger = calculateProjectFinancialLedger(project, budget, pStmts, pPays, pEvents);
    byProject[project.id] = ledger;

    totalApprovedCredit += ledger.approvedCredit;
    totalNotifiedCredit += ledger.notifiedCredit;
    totalAllocatedCredit += ledger.allocatedCredit;
    totalFundedCredit += ledger.fundedCredit;
    totalCommittedAmount += ledger.committedAmount;
    totalContractInitialAmount += ledger.contractSummary.initialContractAmount;
    totalContractModifiedAmount += ledger.contractSummary.modifiedContractAmount;
    totalSubmittedStatementsAmount += ledger.submittedNetTotal;
    totalTechnicallyReviewedAmount += ledger.technicallyReviewedTotal;
    totalApprovedPayableAmount += ledger.approvedPayableTotal;
    totalFinanceReferredAmount += ledger.financeReferredTotal;
    totalConfirmedPaidAmount += ledger.confirmedPaidTotal;
    totalUnvoucheredPaymentsAmount += ledger.unvoucheredPaymentsTotal;
    totalConfirmedContractorBalance += ledger.confirmedContractorPayableBalance;
    totalUnapprovedSubmittedAmount += ledger.unapprovedSubmittedAmount;
    totalDisputedOrPendingAmount += ledger.disputedOrPendingTotal;
    totalUsableRemainingCredit += ledger.usableRemainingCredit;
  }

  return {
    totalApprovedCredit,
    totalNotifiedCredit,
    totalAllocatedCredit,
    totalFundedCredit,
    totalCommittedAmount,
    totalContractInitialAmount,
    totalContractModifiedAmount,
    totalSubmittedStatementsAmount,
    totalTechnicallyReviewedAmount,
    totalApprovedPayableAmount,
    totalFinanceReferredAmount,
    totalConfirmedPaidAmount,
    totalUnvoucheredPaymentsAmount,
    totalConfirmedContractorBalance,
    totalUnapprovedSubmittedAmount,
    totalDisputedOrPendingAmount,
    totalUsableRemainingCredit,
    byProject,
  };
}

export interface OverpaymentCheckResult {
  isOverpayment: boolean;
  exceededBy: number;
  limitAmount: number;
  scopeLabel: string;
  message?: string;
}

export function checkPaymentOverpayment(params: {
  candidateAmount: number;
  statementId?: string;
  projectLedger: ProjectFinancialLedger;
  excludePaymentId?: string;
  allProjectPayments?: PaymentRecord[];
}): OverpaymentCheckResult {
  const amt = Math.max(0, Number(params.candidateAmount || 0));
  if (amt <= 0) {
    return { isOverpayment: false, exceededBy: 0, limitAmount: 0, scopeLabel: '' };
  }

  if (params.statementId) {
    const stmtEntry = params.projectLedger.statementLedgers.find(
      (e) => e.statement.id === params.statementId
    );
    if (stmtEntry) {
      const otherPaid = (params.allProjectPayments ?? [])
        .filter(
          (p) =>
            p.statementId === params.statementId &&
            p.id !== params.excludePaymentId &&
            isPaymentConfirmedValid(p)
        )
        .reduce((s, p) => s + Number(p.amount || 0), 0);
      const remaining = Math.max(0, stmtEntry.netPayableAmount - otherPaid);
      if (amt > remaining) {
        return {
          isOverpayment: true,
          exceededBy: amt - remaining,
          limitAmount: remaining,
          scopeLabel: `صورت‌وضعیت شماره ${stmtEntry.statement.statementNumber}`,
          message: `مبلغ پرداختی (${amt.toLocaleString('fa-IR')} ریال) از مانده قابل پرداخت صورت‌وضعیت (${remaining.toLocaleString('fa-IR')} ریال) بیشتر است.`,
        };
      }
      return {
        isOverpayment: false,
        exceededBy: 0,
        limitAmount: remaining,
        scopeLabel: `صورت‌وضعیت شماره ${stmtEntry.statement.statementNumber}`,
      };
    }
  }

  const remainingProject = params.projectLedger.confirmedContractorPayableBalance;
  if (params.projectLedger.approvedPayableTotal > 0 && amt > remainingProject) {
    return {
      isOverpayment: true,
      exceededBy: amt - remainingProject,
      limitAmount: remainingProject,
      scopeLabel: 'کل مانده تأییدشده پیمانکار در پروژه',
      message: `مبلغ پرداختی از مانده تأییدشده قابل پرداخت پیمانکار (${remainingProject.toLocaleString('fa-IR')} ریال) فراتر می‌رود.`,
    };
  }

  return {
    isOverpayment: false,
    exceededBy: 0,
    limitAmount: remainingProject,
    scopeLabel: 'مانده پروژه',
  };
}
