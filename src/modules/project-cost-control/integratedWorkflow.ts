import {
  CostControlItem,
  CostControlWorkOrder,
  WorkOrderExecutionReport,
  WorkOrderReviewDossier,
} from './types';

export interface DossierSourceSyncResult {
  dossier: WorkOrderReviewDossier;
  linkedReportsCount: number;
  warnings: string[];
}

function finiteNonNegative(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

function executionAmount(report: WorkOrderExecutionReport): number {
  const stored = Number(report.computedAmount);
  if (Number.isFinite(stored) && stored >= 0) return stored;
  return finiteNonNegative(report.quantity) * finiteNonNegative(report.unitCost);
}

/**
 * Rebuilds the derived part of a review dossier from its linked source records.
 *
 * Source rules:
 * - Expense documents are counted only from unique invoices / expense documents.
 * - Execution amounts come only from explicitly linked execution reports.
 * - Draft / pending reports are reported work, not technically reviewed work.
 * - Technically approved reports form accepted work; rejected reports remain separate.
 * - Statements, financial approvals and payments are deliberately left untouched.
 * - Topic and work-order relationships are resolved by stable IDs, never by copied labels.
 */
export function syncFinancialsFromTechnicalAndDocs(
  dossier: WorkOrderReviewDossier,
  executionReports: WorkOrderExecutionReport[] = [],
  items: CostControlItem[] = [],
  workOrders: CostControlWorkOrder[] = []
): DossierSourceSyncResult {
  const warnings: string[] = [];
  const workOrder = workOrders.find(
    (entry) => entry.id === dossier.workOrderId && entry.projectId === dossier.projectId
  );

  const topicId =
    dossier.itemId ||
    workOrder?.itemId ||
    workOrder?.linkedItemIds?.[0] ||
    dossier.linkedItemIds?.[0] ||
    '';
  const topic = items.find(
    (entry) => entry.id === topicId && entry.projectId === dossier.projectId
  );

  const linkedIds = new Set<string>([
    ...(dossier.linkedExecutionReportIds ?? []),
    ...dossier.documents
      .filter((doc) => doc.sourceRefType === 'execution-report' && doc.sourceRefId)
      .map((doc) => doc.sourceRefId as string),
  ]);

  const matchingReports = executionReports.filter(
    (report) =>
      linkedIds.has(report.id) &&
      report.projectId === dossier.projectId &&
      report.workOrderId === dossier.workOrderId
  );
  const foundIds = new Set(matchingReports.map((report) => report.id));
  const missingIds = Array.from(linkedIds).filter((id) => !foundIds.has(id));
  if (missingIds.length > 0) {
    warnings.push(
      `تعداد ${missingIds.length} پیوند گزارش اجرا در داده‌های فعلی پیدا نشد؛ شناسه‌های مفقود بدون حذف از پرونده حفظ شدند.`
    );
  }

  const uniqueReports = Array.from(
    new Map(matchingReports.map((report) => [report.id, report])).values()
  );
  const reportedReports = uniqueReports.filter(
    (report) => report.status !== 'برگشت برای اصلاح'
  );
  const reviewedReports = reportedReports.filter(
    (report) => report.status === 'تأیید فنی' || report.status === 'ردشده'
  );
  const acceptedReports = uniqueReports.filter((report) => report.status === 'تأیید فنی');
  const rejectedReports = uniqueReports.filter((report) => report.status === 'ردشده');

  const sumQuantity = (rows: WorkOrderExecutionReport[]) =>
    rows.reduce((sum, report) => sum + finiteNonNegative(report.quantity), 0);
  const sumAmount = (rows: WorkOrderExecutionReport[]) =>
    rows.reduce((sum, report) => sum + executionAmount(report), 0);

  const expenseIds = new Set<string>();
  const expenseDocsAmount = dossier.documents.reduce((sum, doc) => {
    if (!doc?.id || expenseIds.has(doc.id)) return sum;
    expenseIds.add(doc.id);
    if (doc.kind !== 'فاکتور' && doc.kind !== 'سند هزینه') return sum;
    return sum + finiteNonNegative(doc.amount);
  }, 0);

  let technical = dossier.technical;
  let reportedWorkAmount = finiteNonNegative(technical.computedReportedAmount);
  let reviewedWorkAmount = finiteNonNegative(technical.computedReviewedAmount);
  let acceptedWorkAmount = finiteNonNegative(technical.computedAcceptedAmount);

  if (uniqueReports.length > 0) {
    const units = Array.from(
      new Set(uniqueReports.map((report) => String(report.unit || '').trim()).filter(Boolean))
    );
    if (units.length > 1) {
      warnings.push(
        `گزارش‌های متصل دارای واحدهای متفاوت هستند (${units.join('، ')}). پیش از نهایی‌سازی، واحدها را بررسی کنید.`
      );
    }

    const reportedQuantity = sumQuantity(reportedReports);
    const reviewedQuantity = sumQuantity(reviewedReports);
    const acceptedQuantity = sumQuantity(acceptedReports);
    const rejectedQuantity = sumQuantity(rejectedReports);
    reportedWorkAmount = sumAmount(reportedReports);
    reviewedWorkAmount = sumAmount(reviewedReports);
    acceptedWorkAmount = sumAmount(acceptedReports);
    const rejectedWorkAmount = sumAmount(rejectedReports);

    const weightedRate =
      reportedQuantity > 0 ? reportedWorkAmount / reportedQuantity : finiteNonNegative(technical.unitRate);

    technical = {
      ...technical,
      reportedQuantity,
      reviewedQuantity,
      acceptedQuantity,
      rejectedQuantity,
      unit: units.length === 1 ? units[0] : technical.unit || workOrder?.unit || 'عدد',
      unitRate: weightedRate,
      computedReportedAmount: reportedWorkAmount,
      computedReviewedAmount: reviewedWorkAmount,
      computedAcceptedAmount: acceptedWorkAmount,
      computedRejectedAmount: rejectedWorkAmount,
    };
  } else {
    const rate = finiteNonNegative(technical.unitRate);
    reportedWorkAmount =
      reportedWorkAmount || finiteNonNegative(technical.reportedQuantity) * rate;
    reviewedWorkAmount =
      reviewedWorkAmount || finiteNonNegative(technical.reviewedQuantity) * rate;
    acceptedWorkAmount =
      acceptedWorkAmount || finiteNonNegative(technical.acceptedQuantity) * rate;
    technical = {
      ...technical,
      computedReportedAmount: reportedWorkAmount,
      computedReviewedAmount: reviewedWorkAmount,
      computedAcceptedAmount: acceptedWorkAmount,
      computedRejectedAmount:
        finiteNonNegative(technical.rejectedQuantity) * rate,
    };
  }

  const linkedItemIds = Array.from(
    new Set([
      ...(dossier.linkedItemIds ?? []),
      ...(topicId ? [topicId] : []),
      ...(workOrder?.linkedItemIds ?? []),
    ])
  );

  return {
    dossier: {
      ...dossier,
      itemId: topicId || dossier.itemId,
      topicTitle: topic?.title || dossier.topicTitle || '',
      linkedItemIds,
      linkedExecutionReportIds: Array.from(linkedIds),
      technical,
      financial: {
        ...dossier.financial,
        expenseDocsAmount,
        reportedWorkAmount:
          uniqueReports.length > 0
            ? reportedWorkAmount
            : reportedWorkAmount || finiteNonNegative(dossier.financial.reportedWorkAmount),
        reviewedWorkAmount:
          uniqueReports.length > 0
            ? reviewedWorkAmount
            : reviewedWorkAmount || finiteNonNegative(dossier.financial.reviewedWorkAmount),
        acceptedWorkAmount:
          uniqueReports.length > 0
            ? acceptedWorkAmount
            : acceptedWorkAmount || finiteNonNegative(dossier.financial.acceptedWorkAmount),
      },
    },
    linkedReportsCount: uniqueReports.length,
    warnings,
  };
}
