import { AttachmentRecord, Project, ProjectBudget } from '../../types';
import { formatJalaliDate, generateId, todayIsoDate, toPersianDigits } from '../../utils/format';
import {
  calculateExecutionReportAmount,
  calculateWorkOrderRowTotal,
  compareUnitRatesExact,
  getEffectiveWorkOrderStatus,
} from './calculations';
import { computeProjectExpenseTotals } from './expenseLedger';
import { computeEffectiveProjectConsumption, resolveTopicTitleById } from './integratedWorkflow';
import {
  CostControlWorkOrder,
  MissingStatementFieldDiagnostic,
  ProjectCostControlLedger,
  ProjectGeneratedStatement,
  ProjectGeneratedStatementDocRef,
  ProjectGeneratedStatementHistoryEntry,
  ProjectGeneratedStatementLineItem,
  TechnicalOfficeProjectMetrics,
  WorkOrderExecutionReport,
} from './types';

function safeNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function isNonCancelledGeneratedStatement(
  stmt: ProjectGeneratedStatement | null | undefined
): boolean {
  return Boolean(stmt && stmt.status !== 'لغوشده');
}

export function canEditGeneratedStatementDraft(
  stmt: ProjectGeneratedStatement | null | undefined
): boolean {
  return Boolean(stmt && stmt.status === 'پیش‌نویس');
}

export function isStatementSupervisorApproved(
  stmt: ProjectGeneratedStatement | null | undefined
): boolean {
  return Boolean(
    stmt &&
      (stmt.status === 'تأیید نهایی ناظر' ||
        stmt.status === 'صادرشده' ||
        stmt.status === 'ارسال‌شده')
  );
}

/**
 * Pure anti-double-counting index of execution reports eligible for statement generation.
 * - Strictly includes ONLY `'تأیید فنی'` stages.
 * - Strictly excludes any stage already claimed by a non-cancelled generated statement (`status !== 'لغوشده'`).
 * - Flags any unapproved/pending/draft/returned/rejected stages so UI/exports warn transparently.
 */
export function getAvailableExecutionReportsForStatement(
  ledger: ProjectCostControlLedger,
  excludeStatementId?: string
): {
  availableApproved: WorkOrderExecutionReport[];
  excludedUnapproved: WorkOrderExecutionReport[];
  alreadyClaimedReports: WorkOrderExecutionReport[];
  alreadyClaimedReportIds: Set<string>;
} {
  const alreadyClaimedReportIds = new Set<string>();
  for (const stmt of ledger.projectStatements ?? []) {
    if (!stmt || stmt.id === excludeStatementId) continue;
    if (stmt.status === 'لغوشده') continue;
    for (const rid of stmt.includedReportIds ?? []) {
      if (rid) alreadyClaimedReportIds.add(rid);
    }
  }

  const seen = new Set<string>();
  const availableApproved: WorkOrderExecutionReport[] = [];
  const excludedUnapproved: WorkOrderExecutionReport[] = [];
  const alreadyClaimedReports: WorkOrderExecutionReport[] = [];

  const sorted = (ledger.executionReports ?? [])
    .filter((r) => r && r.id && r.projectId === ledger.projectId)
    .slice()
    .sort((a, b) => {
      const cmp = (a.reportDate || '').localeCompare(b.reportDate || '');
      return cmp !== 0 ? cmp : (a.createdAt || '').localeCompare(b.createdAt || '');
    });

  for (const rep of sorted) {
    if (seen.has(rep.id)) continue;
    seen.add(rep.id);
    if (rep.status === 'تأیید فنی') {
      if (alreadyClaimedReportIds.has(rep.id)) {
        alreadyClaimedReports.push(rep);
      } else {
        availableApproved.push(rep);
      }
    } else if (rep.status !== 'ردشده' && rep.status !== 'برگشت برای اصلاح') {
      excludedUnapproved.push(rep);
    }
  }

  return {
    availableApproved,
    excludedUnapproved,
    alreadyClaimedReports,
    alreadyClaimedReportIds,
  };
}

/**
 * Pure Technical Office KPI metrics (100% free of contractor payment records).
 * - Remaining Budget = Approved Budget - Actual Expense Documents Total (no double-deduction of approved work).
 * - Commitments (`workOrderCommitmentRial`) and Approved Execution Work (`actualApprovedWorkRial`) remain strictly separate.
 * - Issued/Sent statements summarize official documentation and NEVER double-count cost.
 */
export function computeTechnicalOfficeProjectMetrics(params: {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
}): TechnicalOfficeProjectMetrics {
  const { project, budget, ledger } = params;
  const approvedBudgetRial = safeNum(budget?.approvedCredit);
  const allocatedBudgetRial = safeNum(budget?.allocatedCredit);
  const fundedBudgetRial = safeNum(budget?.fundedCredit);

  const projectWos = (ledger.workOrders ?? []).filter((w) => w && w.projectId === project.id);
  let workOrderCommitmentRial = 0;
  for (const wo of projectWos) {
    if (getEffectiveWorkOrderStatus(wo) === 'لغوشده') continue;
    workOrderCommitmentRial += calculateWorkOrderRowTotal(wo.quantity, wo.unitCost);
  }

  const seenReports = new Set<string>();
  let actualRecordedWorkRial = 0;
  let actualApprovedWorkRial = 0;
  let pendingWorkRial = 0;

  for (const r of ledger.executionReports ?? []) {
    if (!r || !r.id || r.projectId !== project.id || seenReports.has(r.id)) continue;
    seenReports.add(r.id);

    const amt = calculateExecutionReportAmount(r.quantity, r.unitCost);
    if (r.status === 'تأیید فنی') {
      actualApprovedWorkRial += amt;
      actualRecordedWorkRial += amt;
    } else if (r.status !== 'برگشت برای اصلاح' && r.status !== 'ردشده') {
      pendingWorkRial += amt;
      actualRecordedWorkRial += amt;
    }
  }

  const unifiedExpenses = computeProjectExpenseTotals(ledger);
  const expenseDocsTotalRial = unifiedExpenses.totalActualExpenseRial;
  const effectiveConsumption = computeEffectiveProjectConsumption({
    projectId: project.id,
    workOrders: ledger.workOrders ?? [],
    executionReports: ledger.executionReports ?? [],
    unifiedExpenses,
  });

  const statements = (ledger.projectStatements ?? []).filter(
    (s) => s && s.projectId === project.id
  );
  const activeStatements = statements.filter((s) => s.status !== 'لغوشده');
  let draftOrReviewStatementsAmountRial = 0;
  let supervisorApprovedStatementsAmountRial = 0;
  let issuedOrSentStatementsAmountRial = 0;

  for (const s of activeStatements) {
    const amt = safeNum(s.currentPeriodAmountRial);
    if (s.status === 'پیش‌نویس' || s.status === 'آماده بررسی و تأیید ناظر') {
      draftOrReviewStatementsAmountRial += amt;
    } else if (s.status === 'تأیید نهایی ناظر') {
      supervisorApprovedStatementsAmountRial += amt;
    } else if (s.status === 'صادرشده' || s.status === 'ارسال‌شده') {
      issuedOrSentStatementsAmountRial += amt;
    }
  }

  const avail = getAvailableExecutionReportsForStatement(ledger);
  const unclaimedApprovedAmountRial = avail.availableApproved.reduce(
    (sum, r) => sum + calculateExecutionReportAmount(r.quantity, r.unitCost),
    0
  );

  return {
    projectId: project.id,
    approvedBudgetRial,
    allocatedBudgetRial,
    fundedBudgetRial,
    workOrderCommitmentRial,
    actualRecordedWorkRial,
    actualApprovedWorkRial,
    pendingWorkRial,
    expenseDocsTotalRial,
    unlinkedApprovedWorkRial: effectiveConsumption.unlinkedApprovedWorkRial,
    standaloneExpenseDocsRial: effectiveConsumption.independentExpensesRial,
    coveringExpenseDocsRial: effectiveConsumption.coveringExpensesRial,
    ambiguousExpenseDocsRial: effectiveConsumption.ambiguousExpensesRial,
    hasAmbiguousOverlap: effectiveConsumption.hasAmbiguousOverlap,
    effectiveConsumptionStatus: effectiveConsumption.consumptionStatus,
    definiteEffectiveConsumedCreditRial:
      effectiveConsumption.definiteEffectiveConsumedCreditRial,
    definiteRemainingBudgetRial: effectiveConsumption.hasAmbiguousOverlap
      ? null
      : approvedBudgetRial - effectiveConsumption.effectiveConsumedCreditRial,
    effectiveConsumedCreditRial: effectiveConsumption.effectiveConsumedCreditRial,
    minPossibleConsumedRial: effectiveConsumption.minPossibleConsumedRial,
    maxPossibleConsumedRial: effectiveConsumption.maxPossibleConsumedRial,
    hasMissingFinancialDocsForAcceptedWork:
      effectiveConsumption.hasMissingFinancialDocsForAcceptedWork,
    expenseDocsCount: unifiedExpenses.activeDocsCount,
    manualReviewDocsCount: unifiedExpenses.manualReviewDocsCount,
    potentialDuplicatesCount: unifiedExpenses.potentialDuplicatesCount,
    remainingBudgetRial: approvedBudgetRial - effectiveConsumption.effectiveConsumedCreditRial,
    remainingBudgetAfterExpensesRial: approvedBudgetRial - expenseDocsTotalRial,
    remainingBudgetAfterApprovedWorkRial: approvedBudgetRial - actualApprovedWorkRial,
    generatedStatementsCount: statements.length,
    activeGeneratedStatementsCount: activeStatements.length,
    draftOrReviewStatementsAmountRial,
    supervisorApprovedStatementsAmountRial,
    issuedOrSentStatementsAmountRial,
    unclaimedApprovedReportsCount: avail.availableApproved.length,
    unclaimedApprovedAmountRial,
  };
}

export function detectStatementMissingFields(params: {
  project: Project;
  budget?: ProjectBudget;
  contractorName: string;
  contractNumber: string;
  supervisorName: string;
  periodStart: string;
  periodEnd: string;
  documentRefs: ProjectGeneratedStatementDocRef[];
}): MissingStatementFieldDiagnostic[] {
  const missing: MissingStatementFieldDiagnostic[] = [];
  if (!String(params.contractNumber || '').trim() || params.contractNumber === 'ثبت‌نشده') {
    missing.push({
      key: 'contractNumber',
      label: 'شماره قرارداد',
      message: 'شماره قرارداد در شناسنامه پروژه ثبت نشده است.',
    });
  }
  if (!String(params.contractorName || '').trim() || params.contractorName === 'ثبت‌نشده') {
    missing.push({
      key: 'contractorName',
      label: 'پیمانکار / مجری',
      message: 'نام پیمانکار یا مجری در پرونده یا دستورکارها ثبت نشده است.',
    });
  }
  if (!String(params.supervisorName || '').trim() || params.supervisorName === 'ثبت‌نشده') {
    missing.push({
      key: 'supervisorName',
      label: 'ناظر پروژه',
      message: 'نام ناظر پروژه ثبت نشده است.',
    });
  }
  if (!String(params.periodStart || '').trim() || !String(params.periodEnd || '').trim()) {
    missing.push({
      key: 'periodDates',
      label: 'بازه زمانی کارکرد',
      message: 'تاریخ شروع یا پایان دوره در مراحل اجرا به‌طور کامل ثبت نشده است.',
    });
  }
  const hasRealSupportingDoc = params.documentRefs.some(
    (d) => d.kind === 'سند هزینه' || d.kind === 'پیوست'
  );
  if (!hasRealSupportingDoc) {
    missing.push({
      key: 'attachmentsOrDocs',
      label: 'پیوست / سند هزینه مرحله',
      message: 'فایل پیوست یا سند هزینه مالی برای مراحل این دوره ثبت نشده است.',
    });
  }
  if (safeNum(params.budget?.approvedCredit) <= 0) {
    missing.push({
      key: 'projectBudget',
      label: 'بودجه مصوب پروژه',
      message: 'اعتبار مصوب پروژه هنوز ثبت نشده یا صفر است.',
    });
  }
  return missing;
}

function buildStatementNumberCandidate(projectCode: string, seq: number): string {
  const cleanCode = String(projectCode || 'PRJ').replace(/\s+/g, '');
  return `PS-${cleanCode}-${String(seq).padStart(3, '0')}`;
}

/**
 * Generates a new Draft Statement directly from recorded & approved project data.
 * ZERO duplicate manual entry of quantities, unit rates, or amounts.
 */
export function buildGeneratedStatementDraft(params: {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  attachments?: AttachmentRecord[];
  selectedReportIds?: string[];
  periodStart?: string;
  periodEnd?: string;
  periodLabel?: string;
  actorName?: string;
  nowIso?: string;
}): {
  ok: boolean;
  error?: string;
  statement?: ProjectGeneratedStatement;
  nextLedger: ProjectCostControlLedger;
} {
  const { project, budget, ledger, attachments = [] } = params;
  const now = params.nowIso || new Date().toISOString();
  const actor = String(params.actorName || '').trim() || 'کاربر دفتر فنی';

  const avail = getAvailableExecutionReportsForStatement(ledger);
  if (avail.availableApproved.length === 0) {
    const extraHint =
      avail.excludedUnapproved.length > 0
        ? ` (${toPersianDigits(avail.excludedUnapproved.length)} مرحله در وضعیت بررسی/ثبت اولیه است و تا تأیید فنی وارد صورت‌وضعیت نمی‌شود)`
        : '';
    return {
      ok: false,
      error: `هیچ مرحله «تأیید فنی» آزاد (صورت‌وضعیت‌نشده) برای تولید صورت‌وضعیت جدید وجود ندارد.${extraHint}`,
      nextLedger: ledger,
    };
  }

  const wantedIds =
    Array.isArray(params.selectedReportIds) && params.selectedReportIds.length > 0
      ? new Set(params.selectedReportIds)
      : null;

  const selectedReports = avail.availableApproved.filter((r) => !wantedIds || wantedIds.has(r.id));
  if (selectedReports.length === 0) {
    return {
      ok: false,
      error: 'حداقل یک مرحله کارکرد «تأیید فنی» باید انتخاب شود.',
      nextLedger: ledger,
    };
  }

  const existingStatements = (ledger.projectStatements ?? []).filter(
    (s) => s && s.projectId === project.id
  );
  const nonCancelledPrevious = existingStatements.filter((s) => s.status !== 'لغوشده');
  const nextSeq =
    existingStatements.reduce((max, s) => Math.max(max, safeNum(s.sequenceNumber)), 0) + 1;

  // Previous report IDs claimed by prior non-cancelled statements (for cumulative prior column)
  const priorClaimedIds = new Set<string>();
  let previousCumulativeAmountRial = 0;
  for (const prevStmt of nonCancelledPrevious) {
    previousCumulativeAmountRial += safeNum(prevStmt.currentPeriodAmountRial);
    for (const rid of prevStmt.includedReportIds ?? []) {
      if (rid) priorClaimedIds.add(rid);
    }
  }

  const selectedIdSet = new Set(selectedReports.map((r) => r.id));
  const woMap = new Map<string, CostControlWorkOrder>(
    (ledger.workOrders ?? []).filter((w) => w.projectId === project.id).map((w) => [w.id, w])
  );
  const attachmentMap = new Map(attachments.map((a) => [a.id, a]));

  // Aggregate per-WO lines from real WorkOrders and ExecutionReports
  const woIdsInScope = Array.from(new Set(selectedReports.map((r) => r.workOrderId)));
  const workOrderLines: ProjectGeneratedStatementLineItem[] = [];
  const documentRefs: ProjectGeneratedStatementDocRef[] = [];
  const seenExpenseDocIds = new Set<string>();
  const seenAttachmentIds = new Set<string>();

  let currentPeriodAmountRial = 0;
  let expenseDocsTotalRial = 0;
  const collectedDates: string[] = [];

  for (const woId of woIdsInScope) {
    const wo = woMap.get(woId);
    if (!wo) continue;
    const woAllApproved = (ledger.executionReports ?? []).filter(
      (r) =>
        r &&
        r.projectId === project.id &&
        r.workOrderId === wo.id &&
        r.status === 'تأیید فنی'
    );

    const prevReps = woAllApproved.filter((r) => priorClaimedIds.has(r.id));
    const currReps = woAllApproved.filter((r) => selectedIdSet.has(r.id));

    const prevQty = prevReps.reduce((s, r) => s + safeNum(r.quantity), 0);
    const prevAmt = prevReps.reduce(
      (s, r) => s + calculateExecutionReportAmount(r.quantity, r.unitCost),
      0
    );
    const currQty = currReps.reduce((s, r) => s + safeNum(r.quantity), 0);
    const currAmt = currReps.reduce(
      (s, r) => s + calculateExecutionReportAmount(r.quantity, r.unitCost),
      0
    );

    const effectiveRate =
      currQty > 0
        ? currAmt / currQty
        : safeNum(currReps[0]?.unitCost ?? wo.unitCost);
    const initialQty = safeNum(wo.quantity);
    const totalApprovedForWo = woAllApproved.reduce((s, r) => s + safeNum(r.quantity), 0);
    const hasVariance = currReps.some(
      (r) =>
        compareUnitRatesExact({
          baseRate: wo.unitCost,
          nextRate: r.unitCost,
          quantity: r.quantity,
        }).hasVariance
    );

    const resolvedTopic = resolveTopicTitleById({ workOrder: wo, items: ledger.items ?? [] });
    const woNumber = wo.letterNumber || wo.internalNumber || wo.id;

    currentPeriodAmountRial += currAmt;

    workOrderLines.push({
      workOrderId: wo.id,
      workOrderNumber: woNumber,
      workOrderTitle: wo.title || wo.occasion || resolvedTopic.topicTitle,
      topicTitle: resolvedTopic.topicTitle,
      unit: wo.unit || currReps[0]?.unit || 'عدد',
      initialQuantity: initialQty,
      unitCost: effectiveRate,
      previousPeriodQuantity: prevQty,
      previousPeriodAmount: prevAmt,
      currentPeriodQuantity: currQty,
      currentPeriodAmount: currAmt,
      cumulativeQuantity: prevQty + currQty,
      cumulativeAmount: prevAmt + currAmt,
      remainingQuantity: initialQty - totalApprovedForWo,
      stageReportIds: currReps.map((r) => r.id),
      stageReportNumbers: currReps.map((r) => r.reportNumber),
      hasRateVariance: hasVariance,
    });

    for (const rep of currReps) {
      if (rep.periodStart) collectedDates.push(rep.periodStart);
      if (rep.periodEnd) collectedDates.push(rep.periodEnd);
      if (rep.reportDate) collectedDates.push(rep.reportDate);

      documentRefs.push({
        id: `doc_rep_${rep.id}`,
        kind: 'گزارش اجرا',
        title: rep.description || `گزارش مرحله ${rep.reportNumber}`,
        documentNumber: rep.reportNumber,
        documentDate: rep.reportDate,
        amountRial: calculateExecutionReportAmount(rep.quantity, rep.unitCost),
        workOrderNumber: woNumber,
        stageReportNumber: rep.reportNumber,
      });

      for (const attId of rep.linkedAttachmentIds ?? []) {
        if (!attId || seenAttachmentIds.has(attId)) continue;
        seenAttachmentIds.add(attId);
        const att = attachmentMap.get(attId);
        documentRefs.push({
          id: `doc_att_${attId}`,
          kind: 'پیوست',
          title: att?.fileName || `پیوست مرحله ${rep.reportNumber}`,
          documentDate: rep.reportDate,
          workOrderNumber: woNumber,
          stageReportNumber: rep.reportNumber,
        });
      }
    }
  }

  // Reconcile statement expense docs strictly from the canonical unified expense ledger
  // (merges canonical expenseDocuments, legacy executionReports.expenseDocs, and reviewDossiers.documents
  // with zero double-counting by ID, full dedup audit trail, and zero silent drop of ambiguous/manual-review docs).
  // IMPORTANT: Keeps project-wide actual expense total strictly separate from statement-scoped references!
  const unifiedForStmt = computeProjectExpenseTotals(ledger);
  const woIdScopeSet = new Set(woIdsInScope);
  const reportNumberById = new Map(
    (ledger.executionReports ?? [])
      .filter((r) => r && r.projectId === project.id)
      .map((r) => [r.id, r.reportNumber])
  );
  let statementManualReviewDocsCount = 0;
  let statementPotentialDuplicatesCount = 0;
  let ambiguousAllocationDocsCount = 0;
  for (const expDoc of unifiedForStmt.docs) {
    if (expDoc.status !== 'فعال') continue;
    if (seenExpenseDocIds.has(expDoc.id)) continue;
    const belongsToSelectedReport = Boolean(
      expDoc.sourceReportId && selectedIdSet.has(expDoc.sourceReportId)
    );
    const belongsToScopeWorkOrderWithoutOtherReport = Boolean(
      expDoc.workOrderId &&
        woIdScopeSet.has(expDoc.workOrderId) &&
        (!expDoc.sourceReportId || selectedIdSet.has(expDoc.sourceReportId))
    );
    if (!belongsToSelectedReport && !belongsToScopeWorkOrderWithoutOtherReport) continue;
    seenExpenseDocIds.add(expDoc.id);
    if (expDoc.needsManualReview) statementManualReviewDocsCount++;
    if (expDoc.possibleDuplicateOfId) statementPotentialDuplicatesCount++;
    const isAmbiguousWoLevel = Boolean(expDoc.workOrderId && !expDoc.sourceReportId);
    if (isAmbiguousWoLevel) ambiguousAllocationDocsCount++;
    const edAmt = Math.max(0, safeNum(expDoc.amount));
    expenseDocsTotalRial += edAmt;
    const woRef = expDoc.workOrderId ? woMap.get(expDoc.workOrderId) : undefined;
    const woNum = woRef ? woRef.letterNumber || woRef.internalNumber || woRef.id : undefined;
    const stageNum = expDoc.sourceReportId ? reportNumberById.get(expDoc.sourceReportId) : undefined;
    const tags: string[] = [];
    if (expDoc.needsManualReview) tags.push('نیازمند بررسی دستی');
    if (isAmbiguousWoLevel) tags.push('سطح دستورکار — مرجع مشترک');
    documentRefs.push({
      id: `doc_exp_${expDoc.id}`,
      kind: 'سند هزینه',
      title: tags.length > 0 ? `${expDoc.title} [${tags.join(' | ')}]` : expDoc.title,
      documentNumber: expDoc.documentNumber || 'ثبت‌نشده',
      documentDate: expDoc.documentDate || undefined,
      amountRial: edAmt,
      workOrderNumber: woNum,
      stageReportNumber: stageNum,
    });
  }
  const allocationNotes: string[] = [
    `جمع هزینه واقعی کل پروژه (یکتا و مؤثر بر بودجه): ${toPersianDigits(unifiedForStmt.totalActualExpenseRial.toLocaleString('en-US'))} ریال`,
  ];
  if (unifiedForStmt.standaloneTotalRial > 0) {
    allocationNotes.push(
      `شامل ${toPersianDigits(unifiedForStmt.standaloneTotalRial.toLocaleString('en-US'))} ریال سند هزینه مستقل سطح پروژه (خارج از ارجاعات این صورت‌وضعیت)`
    );
  }
  if (ambiguousAllocationDocsCount > 0) {
    allocationNotes.push(
      `${toPersianDigits(ambiguousAllocationDocsCount)} سند هزینه سطح دستورکار بدون اتصال به مرحله خاص است؛ این اسناد به‌عنوان مرجع در این صورت‌وضعیت درج شده‌اند و نباید بین صورت‌وضعیت‌های متوالی جمع زده شوند`
    );
  }
  const expenseDocsAllocationNote = allocationNotes.join(' | ');

  collectedDates.sort();
  const autoStart = collectedDates[0] || '';
  const autoEnd = collectedDates[collectedDates.length - 1] || '';
  const periodStart = String(params.periodStart ?? autoStart).trim();
  const periodEnd = String(params.periodEnd ?? autoEnd).trim();

  const autoPeriodLabel =
    periodStart && periodEnd
      ? `${formatJalaliDate(periodStart)} تا ${formatJalaliDate(periodEnd)}`
      : periodStart
        ? formatJalaliDate(periodStart)
        : selectedReports[0]?.periodLabel || `دوره شماره ${toPersianDigits(nextSeq)}`;
  const periodLabel = String(params.periodLabel || autoPeriodLabel).trim();

  const firstExecutorFromWoOrStage =
    selectedReports.find((r) => String(r.executorName || '').trim())?.executorName ||
    woIdsInScope
      .map((id) => woMap.get(id)?.executorName)
      .find((name) => String(name || '').trim()) ||
    '';

  const contractorName =
    String(project.contractor || firstExecutorFromWoOrStage || '').trim() || 'ثبت‌نشده';
  const contractNumber = String(project.contractNumber || '').trim() || 'ثبت‌نشده';
  const supervisorName = String(project.supervisorName || '').trim() || 'ثبت‌نشده';

  const approvedBudgetRial = safeNum(budget?.approvedCredit);
  const allocatedBudgetRial = safeNum(budget?.allocatedCredit);
  const fundedBudgetRial = safeNum(budget?.fundedCredit);
  const initialContractAmountRial = safeNum(project.contractAmount);
  const approvedAmendmentsRial = (project.contractAmendments ?? [])
    .filter((a) => a.approved)
    .reduce((sum, a) => sum + safeNum(a.amountChange), 0);
  const modifiedContractAmountRial = initialContractAmountRial + approvedAmendmentsRial;

  // Remaining budget reflects ALL technically approved work in project ledger
  const metrics = computeTechnicalOfficeProjectMetrics({ project, budget, ledger });
  const cumulativeAmountRial = previousCumulativeAmountRial + currentPeriodAmountRial;
  const statementNumber = buildStatementNumberCandidate(project.code, nextSeq);

  const missingFields = detectStatementMissingFields({
    project,
    budget,
    contractorName,
    contractNumber,
    supervisorName,
    periodStart,
    periodEnd,
    documentRefs,
  });

  const draft: ProjectGeneratedStatement = {
    id: generateId('pstmt'),
    projectId: project.id,
    sequenceNumber: nextSeq,
    statementNumber,
    title: `صورت‌وضعیت شماره ${toPersianDigits(nextSeq)} — ${periodLabel}`,
    status: 'پیش‌نویس',
    periodStart,
    periodEnd,
    periodLabel,
    includedReportIds: selectedReports.map((r) => r.id),
    unapprovedReportsExcludedCount: avail.excludedUnapproved.length,
    excludedUnapprovedReportNumbers: avail.excludedUnapproved.map((r) => r.reportNumber),
    contractorName,
    contractNumber,
    supervisorName,
    projectSnapshot: {
      code: project.code,
      title: project.title,
      location: String(project.location || '').trim() || 'ثبت‌نشده',
      type: String(project.type || '').trim() || 'ثبت‌نشده',
      client: String(project.client || '').trim() || 'ثبت‌نشده',
      approvedBudgetRial,
      allocatedBudgetRial,
      fundedBudgetRial,
      contractAmountRial: initialContractAmountRial,
      modifiedContractAmountRial,
    },
    workOrderLines,
    documentRefs,
    previousCumulativeAmountRial,
    currentPeriodAmountRial,
    cumulativeAmountRial,
    remainingBudgetRial: metrics.remainingBudgetRial,
    expenseDocsTotalRial,
    projectExpenseDocsTotalRial: unifiedForStmt.totalActualExpenseRial,
    standaloneProjectExpenseTotalRial: unifiedForStmt.standaloneTotalRial,
    ambiguousAllocationDocsCount,
    expenseDocsAllocationNote,
    manualReviewDocsCount: unifiedForStmt.manualReviewDocsCount,
    potentialDuplicatesCount: unifiedForStmt.potentialDuplicatesCount,
    statementManualReviewDocsCount,
    statementPotentialDuplicatesCount,
    missingFields,
    history: [
      {
        id: generateId('psh'),
        timestamp: now,
        actor,
        action: 'تولید خودکار پیش‌نویس صورت‌وضعیت',
        toStatus: 'پیش‌نویس',
        summary: `پیش‌نویس از ${toPersianDigits(selectedReports.length)} مرحله تأیید فنی در ${toPersianDigits(workOrderLines.length)} دستورکار به مبلغ ${toPersianDigits(currentPeriodAmountRial)} ریال بدون ورود تکراری ایجاد شد.`,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  return {
    ok: true,
    statement: draft,
    nextLedger: {
      ...ledger,
      projectStatements: [draft, ...(ledger.projectStatements ?? [])],
      updatedAt: now,
    },
  };
}

function updateStatementInLedger(
  ledger: ProjectCostControlLedger,
  updated: ProjectGeneratedStatement,
  now: string
): ProjectCostControlLedger {
  const existing = ledger.projectStatements ?? [];
  return {
    ...ledger,
    projectStatements: existing.map((s) => (s.id === updated.id ? updated : s)),
    updatedAt: now,
  };
}

/**
 * Transitions: `پیش‌نویس` -> `آماده بررسی و تأیید ناظر` (idempotent).
 */
export function submitGeneratedStatementForSupervisor(params: {
  ledger: ProjectCostControlLedger;
  statementId: string;
  actorName?: string;
  nowIso?: string;
}): { ok: boolean; error?: string; statement?: ProjectGeneratedStatement; nextLedger: ProjectCostControlLedger } {
  const now = params.nowIso || new Date().toISOString();
  const actor = String(params.actorName || '').trim() || 'دفتر فنی';
  const target = (params.ledger.projectStatements ?? []).find((s) => s.id === params.statementId);
  if (!target) {
    return { ok: false, error: 'صورت‌وضعیت مورد نظر یافت نشد.', nextLedger: params.ledger };
  }
  if (target.status === 'آماده بررسی و تأیید ناظر') {
    return { ok: true, statement: target, nextLedger: params.ledger };
  }
  if (target.status !== 'پیش‌نویس') {
    return {
      ok: false,
      error: `ارسال برای بررسی ناظر فقط از وضعیت «پیش‌نویس» مجاز است (وضعیت فعلی: ${target.status}).`,
      nextLedger: params.ledger,
    };
  }
  if (target.includedReportIds.length === 0) {
    return {
      ok: false,
      error: 'صورت‌وضعیت بدون مرحله کارکرد قابل ارسال برای ناظر نیست.',
      nextLedger: params.ledger,
    };
  }
  const hist: ProjectGeneratedStatementHistoryEntry = {
    id: generateId('psh'),
    timestamp: now,
    actor,
    action: 'ارسال برای بررسی و تأیید ناظر',
    fromStatus: target.status,
    toStatus: 'آماده بررسی و تأیید ناظر',
    summary: `پیش‌نویس ${target.statementNumber} جهت بررسی و تأیید نهایی به ناظر ارجاع شد.`,
  };
  const updated: ProjectGeneratedStatement = {
    ...target,
    status: 'آماده بررسی و تأیید ناظر',
    history: [hist, ...(target.history ?? [])],
    updatedAt: now,
  };
  return {
    ok: true,
    statement: updated,
    nextLedger: updateStatementInLedger(params.ledger, updated, now),
  };
}

/**
 * Transitions: `آماده بررسی و تأیید ناظر` (or `پیش‌نویس`) -> `تأیید نهایی ناظر` (idempotent).
 * Never alters `ProgressStatement` or creates any contractor payment.
 */
export function approveGeneratedStatementBySupervisor(params: {
  ledger: ProjectCostControlLedger;
  statementId: string;
  supervisorName: string;
  note?: string;
  nowIso?: string;
}): { ok: boolean; error?: string; statement?: ProjectGeneratedStatement; nextLedger: ProjectCostControlLedger } {
  const now = params.nowIso || new Date().toISOString();
  const cleanSup = String(params.supervisorName || '').trim();
  const target = (params.ledger.projectStatements ?? []).find((s) => s.id === params.statementId);
  if (!target) {
    return { ok: false, error: 'صورت‌وضعیت مورد نظر یافت نشد.', nextLedger: params.ledger };
  }
  if (
    target.status === 'تأیید نهایی ناظر' ||
    target.status === 'صادرشده' ||
    target.status === 'ارسال‌شده'
  ) {
    return { ok: true, statement: target, nextLedger: params.ledger };
  }
  if (target.status === 'لغوشده') {
    return {
      ok: false,
      error: 'صورت‌وضعیت لغوشده قابل تأیید ناظر نیست.',
      nextLedger: params.ledger,
    };
  }
  if (!cleanSup) {
    return {
      ok: false,
      error: 'نام و سمت ناظر برای ثبت تأیید نهایی الزامی است.',
      nextLedger: params.ledger,
    };
  }

  const cleanNote = String(params.note || '').trim() || undefined;
  const hist: ProjectGeneratedStatementHistoryEntry = {
    id: generateId('psh'),
    timestamp: now,
    actor: cleanSup,
    action: 'تأیید نهایی ناظر',
    fromStatus: target.status,
    toStatus: 'تأیید نهایی ناظر',
    reason: cleanNote,
    summary: `تأیید نهایی صورت‌وضعیت ${target.statementNumber} توسط ناظر «${cleanSup}» ثبت شد.`,
  };

  const updated: ProjectGeneratedStatement = {
    ...target,
    status: 'تأیید نهایی ناظر',
    supervisorName: target.supervisorName === 'ثبت‌نشده' ? cleanSup : target.supervisorName,
    supervisorApproval: {
      approvedBy: cleanSup,
      approvedAt: now,
      note: cleanNote,
    },
    history: [hist, ...(target.history ?? [])],
    updatedAt: now,
  };

  return {
    ok: true,
    statement: updated,
    nextLedger: updateStatementInLedger(params.ledger, updated, now),
  };
}

/**
 * Returns a statement from review or supervisor approval back to `پیش‌نویس` with mandatory reason.
 * Cannot return already issued/sent/cancelled statements (must cancel instead).
 */
export function returnGeneratedStatementToDraft(params: {
  ledger: ProjectCostControlLedger;
  statementId: string;
  actorName: string;
  reason: string;
  nowIso?: string;
}): { ok: boolean; error?: string; statement?: ProjectGeneratedStatement; nextLedger: ProjectCostControlLedger } {
  const now = params.nowIso || new Date().toISOString();
  const cleanReason = String(params.reason || '').trim();
  const target = (params.ledger.projectStatements ?? []).find((s) => s.id === params.statementId);
  if (!target) {
    return { ok: false, error: 'صورت‌وضعیت مورد نظر یافت نشد.', nextLedger: params.ledger };
  }
  if (!cleanReason) {
    return {
      ok: false,
      error: 'ثبت دلیل بازگشت به پیش‌نویس الزامی است.',
      nextLedger: params.ledger,
    };
  }
  if (
    target.status !== 'آماده بررسی و تأیید ناظر' &&
    target.status !== 'تأیید نهایی ناظر'
  ) {
    return {
      ok: false,
      error: `بازگشت به پیش‌نویس در وضعیت «${target.status}» مجاز نیست.`,
      nextLedger: params.ledger,
    };
  }

  const actor = String(params.actorName || '').trim() || 'ناظر / دفتر فنی';
  const hist: ProjectGeneratedStatementHistoryEntry = {
    id: generateId('psh'),
    timestamp: now,
    actor,
    action: 'برگشت به پیش‌نویس',
    fromStatus: target.status,
    toStatus: 'پیش‌نویس',
    reason: cleanReason,
    summary: `صورت‌وضعیت به پیش‌نویس برگشت داده شد. دلیل: ${cleanReason}`,
  };
  const updated: ProjectGeneratedStatement = {
    ...target,
    status: 'پیش‌نویس',
    history: [hist, ...(target.history ?? [])],
    updatedAt: now,
  };
  return {
    ok: true,
    statement: updated,
    nextLedger: updateStatementInLedger(params.ledger, updated, now),
  };
}

/**
 * Transitions: `تأیید نهایی ناظر` -> `صادرشده` (idempotent).
 * STRICT GATE: Blocked completely until `status === 'تأیید نهایی ناظر'`.
 * Collects ONLY administrative issuance metadata — NEVER modifies quantities, unit rates, or amounts.
 */
export function issueGeneratedStatement(params: {
  ledger: ProjectCostControlLedger;
  statementId: string;
  statementNumber: string;
  issuedDate: string;
  issuedBy: string;
  periodStart?: string;
  periodEnd?: string;
  periodLabel?: string;
  adminNotes?: string;
  nowIso?: string;
}): { ok: boolean; error?: string; statement?: ProjectGeneratedStatement; nextLedger: ProjectCostControlLedger } {
  const now = params.nowIso || new Date().toISOString();
  const target = (params.ledger.projectStatements ?? []).find((s) => s.id === params.statementId);
  if (!target) {
    return { ok: false, error: 'صورت‌وضعیت مورد نظر یافت نشد.', nextLedger: params.ledger };
  }
  if (target.status === 'صادرشده' || target.status === 'ارسال‌شده') {
    return { ok: true, statement: target, nextLedger: params.ledger };
  }
  if (target.status !== 'تأیید نهایی ناظر') {
    return {
      ok: false,
      error:
        'صدور رسمی صورت‌وضعیت تا پیش از «تأیید نهایی ناظر» مسدود است. در وضعیت فعلی فقط پیش‌نمایش و خروجی پیش‌نویس مجاز است.',
      nextLedger: params.ledger,
    };
  }
  const cleanNum = String(params.statementNumber || '').trim();
  const cleanDate = String(params.issuedDate || '').trim();
  const cleanBy = String(params.issuedBy || '').trim() || 'مسئول دفتر فنی';
  if (!cleanNum || !cleanDate) {
    return {
      ok: false,
      error: 'شماره صورت‌وضعیت و تاریخ صدور برای ثبت صدور رسمی الزامی است.',
      nextLedger: params.ledger,
    };
  }

  const nextPeriodStart = String(params.periodStart ?? target.periodStart).trim();
  const nextPeriodEnd = String(params.periodEnd ?? target.periodEnd).trim();
  const nextPeriodLabel = String(params.periodLabel ?? target.periodLabel).trim();

  const hist: ProjectGeneratedStatementHistoryEntry = {
    id: generateId('psh'),
    timestamp: now,
    actor: cleanBy,
    action: 'صدور رسمی صورت‌وضعیت',
    fromStatus: target.status,
    toStatus: 'صادرشده',
    summary: `صورت‌وضعیت با شماره اداری «${cleanNum}» در تاریخ ${formatJalaliDate(cleanDate)} صادر شد (بدون تغییر در مقادیر و مبالغ تأییدشده و بدون ثبت دوباره در هزینه پروژه).`,
  };

  const updated: ProjectGeneratedStatement = {
    ...target,
    statementNumber: cleanNum,
    periodStart: nextPeriodStart,
    periodEnd: nextPeriodEnd,
    periodLabel: nextPeriodLabel,
    status: 'صادرشده',
    issuanceMetadata: {
      statementNumber: cleanNum,
      issuedDate: cleanDate,
      issuedBy: cleanBy,
      periodStart: nextPeriodStart || undefined,
      periodEnd: nextPeriodEnd || undefined,
      periodLabel: nextPeriodLabel || undefined,
      adminNotes: String(params.adminNotes || '').trim() || undefined,
    },
    history: [hist, ...(target.history ?? [])],
    updatedAt: now,
  };

  return {
    ok: true,
    statement: updated,
    nextLedger: updateStatementInLedger(params.ledger, updated, now),
  };
}

/**
 * Transitions: `صادرشده` -> `ارسال‌شده` (idempotent).
 * STRICT GATE: Blocked completely until `status === 'صادرشده'`.
 * Collects ONLY administrative dispatch metadata (date, secretariat letter, recipient).
 */
export function markGeneratedStatementSent(params: {
  ledger: ProjectCostControlLedger;
  statementId: string;
  sentDate: string;
  secretariatLetterNumber: string;
  recipientOrDestination: string;
  sentBy: string;
  adminNotes?: string;
  nowIso?: string;
}): { ok: boolean; error?: string; statement?: ProjectGeneratedStatement; nextLedger: ProjectCostControlLedger } {
  const now = params.nowIso || new Date().toISOString();
  const target = (params.ledger.projectStatements ?? []).find((s) => s.id === params.statementId);
  if (!target) {
    return { ok: false, error: 'صورت‌وضعیت مورد نظر یافت نشد.', nextLedger: params.ledger };
  }
  if (target.status === 'ارسال‌شده') {
    return { ok: true, statement: target, nextLedger: params.ledger };
  }
  if (target.status !== 'صادرشده') {
    return {
      ok: false,
      error: 'ثبت ارسال فقط پس از «صدور رسمی صورت‌وضعیت» امکان‌پذیر است.',
      nextLedger: params.ledger,
    };
  }
  const cleanDate = String(params.sentDate || '').trim();
  const cleanLetter = String(params.secretariatLetterNumber || '').trim();
  const cleanDest = String(params.recipientOrDestination || '').trim();
  const cleanBy = String(params.sentBy || '').trim() || 'مسئول دبیرخانه / دفتر فنی';

  if (!cleanDate || !cleanDest) {
    return {
      ok: false,
      error: 'تاریخ ارسال و مرجع/مقصد تحویل برای ثبت ارسال الزامی است.',
      nextLedger: params.ledger,
    };
  }

  const hist: ProjectGeneratedStatementHistoryEntry = {
    id: generateId('psh'),
    timestamp: now,
    actor: cleanBy,
    action: 'ثبت ارسال صورت‌وضعیت',
    fromStatus: target.status,
    toStatus: 'ارسال‌شده',
    summary: `صورت‌وضعیت ${target.statementNumber} در تاریخ ${formatJalaliDate(cleanDate)} به «${cleanDest}»${cleanLetter ? ` (نامه دبیرخانه: ${cleanLetter})` : ''} ارسال شد.`,
  };

  const updated: ProjectGeneratedStatement = {
    ...target,
    status: 'ارسال‌شده',
    sendMetadata: {
      sentDate: cleanDate,
      secretariatLetterNumber: cleanLetter || 'ثبت‌نشده',
      recipientOrDestination: cleanDest,
      sentBy: cleanBy,
      adminNotes: String(params.adminNotes || '').trim() || undefined,
    },
    history: [hist, ...(target.history ?? [])],
    updatedAt: now,
  };

  return {
    ok: true,
    statement: updated,
    nextLedger: updateStatementInLedger(params.ledger, updated, now),
  };
}

/**
 * Cancels a generated statement with a mandatory reason while preserving full audit history.
 * Automatically frees the claimed `includedReportIds` so those execution stages can be
 * cleanly included in a newly generated statement — NEVER mutates or deletes `WorkOrderExecutionReport` records.
 */
export function cancelGeneratedStatement(params: {
  ledger: ProjectCostControlLedger;
  statementId: string;
  cancelledBy: string;
  reason: string;
  nowIso?: string;
}): { ok: boolean; error?: string; statement?: ProjectGeneratedStatement; nextLedger: ProjectCostControlLedger } {
  const now = params.nowIso || new Date().toISOString();
  const cleanReason = String(params.reason || '').trim();
  const cleanBy = String(params.cancelledBy || '').trim() || 'مسئول دفتر فنی';
  const target = (params.ledger.projectStatements ?? []).find((s) => s.id === params.statementId);
  if (!target) {
    return { ok: false, error: 'صورت‌وضعیت مورد نظر یافت نشد.', nextLedger: params.ledger };
  }
  if (target.status === 'لغوشده') {
    return { ok: true, statement: target, nextLedger: params.ledger };
  }
  if (!cleanReason) {
    return {
      ok: false,
      error: 'ثبت دلیل لغو صورت‌وضعیت الزامی است.',
      nextLedger: params.ledger,
    };
  }

  const hist: ProjectGeneratedStatementHistoryEntry = {
    id: generateId('psh'),
    timestamp: now,
    actor: cleanBy,
    action: 'لغو صورت‌وضعیت',
    fromStatus: target.status,
    toStatus: 'لغوشده',
    reason: cleanReason,
    summary: `صورت‌وضعیت ${target.statementNumber} لغو شد (${toPersianDigits(target.includedReportIds.length)} مرحله اجرا برای صورت‌وضعیت بعدی آزاد گردید و مراحل اجرا دست‌نخورده باقی ماندند). دلیل: ${cleanReason}`,
  };

  const updated: ProjectGeneratedStatement = {
    ...target,
    status: 'لغوشده',
    cancellation: {
      cancelledAt: now,
      cancelledBy: cleanBy,
      reason: cleanReason,
    },
    history: [hist, ...(target.history ?? [])],
    updatedAt: now,
  };

  return {
    ok: true,
    statement: updated,
    nextLedger: updateStatementInLedger(params.ledger, updated, now),
  };
}

/**
 * Allows updating administrative period fields ONLY while the statement is in `پیش‌نویس`.
 * Never alters quantities, unit rates, or amounts.
 */
export function updateGeneratedStatementDraftMetadata(params: {
  ledger: ProjectCostControlLedger;
  statementId: string;
  periodStart?: string;
  periodEnd?: string;
  periodLabel?: string;
  title?: string;
  actorName?: string;
  nowIso?: string;
}): { ok: boolean; error?: string; statement?: ProjectGeneratedStatement; nextLedger: ProjectCostControlLedger } {
  const now = params.nowIso || new Date().toISOString();
  const target = (params.ledger.projectStatements ?? []).find((s) => s.id === params.statementId);
  if (!target) {
    return { ok: false, error: 'صورت‌وضعیت مورد نظر یافت نشد.', nextLedger: params.ledger };
  }
  if (target.status !== 'پیش‌نویس') {
    return {
      ok: false,
      error: 'ویرایش بازه و عنوان اداری فقط در وضعیت «پیش‌نویس» مجاز است.',
      nextLedger: params.ledger,
    };
  }

  const nextStart = String(params.periodStart ?? target.periodStart).trim();
  const nextEnd = String(params.periodEnd ?? target.periodEnd).trim();
  const nextLabel = String(params.periodLabel ?? target.periodLabel).trim() || target.periodLabel;
  const nextTitle =
    String(params.title || '').trim() ||
    `صورت‌وضعیت شماره ${toPersianDigits(target.sequenceNumber)} — ${nextLabel}`;

  const hist: ProjectGeneratedStatementHistoryEntry = {
    id: generateId('psh'),
    timestamp: now,
    actor: String(params.actorName || '').trim() || 'دفتر فنی',
    action: 'به‌روزرسانی مشخصات دوره پیش‌نویس',
    summary: `دوره صورت‌وضعیت به «${nextLabel}» به‌روز شد.`,
  };

  const updated: ProjectGeneratedStatement = {
    ...target,
    periodStart: nextStart,
    periodEnd: nextEnd,
    periodLabel: nextLabel,
    title: nextTitle,
    history: [hist, ...(target.history ?? [])],
    updatedAt: now,
  };
  return {
    ok: true,
    statement: updated,
    nextLedger: updateStatementInLedger(params.ledger, updated, now),
  };
}

export function getGeneratedStatementEffectiveDate(stmt: ProjectGeneratedStatement): string {
  return (
    stmt.issuanceMetadata?.issuedDate ||
    stmt.periodEnd ||
    stmt.createdAt.slice(0, 10) ||
    todayIsoDate()
  );
}
