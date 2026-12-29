import {
  ComputedCostItemMetrics,
  ComputedProjectCostSummary,
  ComputedProjectExecutionSummary,
  ComputedWorkOrderExecutionSummary,
  ComputedWorkOrderRow,
  CostControlItem,
  CostControlItemStatus,
  CostControlTrackingMode,
  CostControlUnitSummary,
  ComputedProjectReviewLedgerSummary,
  CostControlWarning,
  CostControlWorkOrder,
  IntegratedFinancialBreakdown,
  ManagementInsightItem,
  ProjectCostControlLedger,
  ProjectReviewLedgerRow,
  ReviewDossierDocument,
  ReviewDossierDuplicateHit,
  ReviewDossierFinancialDiscrepancy,
  ReviewDossierHistoryEntry,
  ReviewDossierLedgerTransfer,
  ReviewDossierStage,
  ReviewLedgerFilter,
  WorkOrderApprovedProgress,
  WorkOrderExecutionReport,
  WorkOrderReviewDossier,
  WorkOrderStatus,
  WorkOrderTopicAllocation,
} from './types';
import { PaymentRecord, ProgressStatement } from '../../types';
import { calculateStatementLedger } from '../../utils/financialLedger';
import { formatJalaliDate, toPersianDigits } from '../../utils/format';

export const COST_CONTROL_SCHEMA_VERSION = 2;
export const DEFAULT_FREE_FIELD_1_LABEL = 'ستون آزاد اول';
export const DEFAULT_FREE_FIELD_2_LABEL = 'ستون آزاد دوم';

/**
 * Normalizes a letter number for duplicate detection (handles Persian/Arabic digits & spaces).
 */
export function normalizeLetterKey(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u200c\u200d\u200b\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function getEffectiveTrackingMode(item: CostControlItem): CostControlTrackingMode {
  if (item.trackingMode === 'lump-sum' || item.trackingMode === 'milestone') {
    return item.trackingMode;
  }
  return 'quantity';
}

export function getEffectiveUnit(item: CostControlItem): string {
  const mode = getEffectiveTrackingMode(item);
  const trimmed = (item.unit ?? '').trim();
  if (trimmed) return trimmed;
  if (mode === 'lump-sum') return 'مقطوع';
  if (mode === 'milestone') return 'مرحله';
  return 'عدد';
}

export function getEffectiveItemStatus(item: CostControlItem): CostControlItemStatus {
  if (item.archived) return 'بایگانی';
  if (item.status) return item.status;
  return 'در حال انجام';
}

export function getTrackingModeLabel(mode: CostControlTrackingMode): string {
  if (mode === 'lump-sum') return 'مبلغ مقطوع';
  if (mode === 'milestone') return 'مرحله‌محور';
  return 'مقدارمحور';
}

export function getEffectiveWorkOrderStatus(wo: CostControlWorkOrder): WorkOrderStatus {
  return wo.status ?? 'باز';
}

/**
 * Returns unique linked topic IDs for a work order (supports both legacy `itemId`
 * and v3 many-to-many `linkedItemIds`). Empty array means standalone work order.
 */
export function getEffectiveWorkOrderItemIds(wo: CostControlWorkOrder): string[] {
  const seen = new Set<string>();
  if (Array.isArray(wo.linkedItemIds)) {
    for (const id of wo.linkedItemIds) {
      if (id && id.trim()) seen.add(id.trim());
    }
  }
  if (wo.itemId && wo.itemId.trim()) {
    seen.add(wo.itemId.trim());
  }
  return Array.from(seen);
}

export function getEffectiveWorkOrderStageIds(wo: CostControlWorkOrder): string[] {
  const seen = new Set<string>();
  if (Array.isArray(wo.linkedStageIds)) {
    for (const id of wo.linkedStageIds) {
      if (id && id.trim()) seen.add(id.trim());
    }
  }
  if (wo.linkedStageId && wo.linkedStageId.trim()) {
    seen.add(wo.linkedStageId.trim());
  }
  return Array.from(seen);
}

export function getEffectiveWorkOrderDocumentIds(wo: CostControlWorkOrder): string[] {
  const seen = new Set<string>();
  if (Array.isArray(wo.linkedDocumentIds)) {
    for (const id of wo.linkedDocumentIds) {
      if (id && id.trim()) seen.add(id.trim());
    }
  }
  if (wo.linkedDocumentId && wo.linkedDocumentId.trim()) {
    seen.add(wo.linkedDocumentId.trim());
  }
  return Array.from(seen);
}

/**
 * Computes a topic's allocated share of a work order's cost and quantity.
 * Guarantees that across all linked topics, a multi-topic work order is NEVER double-counted!
 */
export function computeWorkOrderAllocationForTopic(
  wo: CostControlWorkOrder,
  topicId: string,
  validItemIds?: Set<string>
): { allocatedCost: number; allocatedQty: number; sharePercent: number } {
  const rawTotal = calculateWorkOrderRowTotal(wo.quantity, wo.unitCost);
  const rawQty = safeFiniteNumber(wo.quantity);
  const linked = getEffectiveWorkOrderItemIds(wo).filter(
    (id) => !validItemIds || validItemIds.has(id)
  );
  if (!linked.includes(topicId)) {
    return { allocatedCost: 0, allocatedQty: 0, sharePercent: 0 };
  }
  if (linked.length === 1) {
    return { allocatedCost: rawTotal, allocatedQty: rawQty, sharePercent: 100 };
  }
  const explicit = (wo.topicAllocations ?? []).find((a) => a.itemId === topicId);
  if (explicit) {
    if (typeof explicit.amount === 'number' && Number.isFinite(explicit.amount)) {
      const pct = rawTotal !== 0 ? (explicit.amount * 100) / rawTotal : 0;
      return {
        allocatedCost: explicit.amount,
        allocatedQty: rawQty * (pct / 100),
        sharePercent: Math.round(pct * 100) / 100,
      };
    }
    if (typeof explicit.percent === 'number' && Number.isFinite(explicit.percent)) {
      const ratio = explicit.percent / 100;
      return {
        allocatedCost: rawTotal * ratio,
        allocatedQty: rawQty * ratio,
        sharePercent: explicit.percent,
      };
    }
  }
  // Default: equal share among linked topics (exact anti-double-counting split)
  const shareRatio = 1 / linked.length;
  return {
    allocatedCost: rawTotal * shareRatio,
    allocatedQty: rawQty * shareRatio,
    sharePercent: Math.round(shareRatio * 10000) / 100,
  };
}

export function createEmptyCostControlLedger(projectId: string): ProjectCostControlLedger {
  return {
    id: projectId,
    projectId,
    schemaVersion: COST_CONTROL_SCHEMA_VERSION,
    items: [],
    workOrders: [],
    executionReports: [],
    reviewDossiers: [],
    supervisorApprovals: [],
    projectStatements: [],
    stageControls: [],
    entityLinks: [],
    updatedAt: new Date().toISOString(),
  };
}

function safeFiniteNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function computePercent(part: number, whole: number): number | null {
  if (!(whole > 0)) return null;
  const raw = (part * 100) / whole;
  return Number.isFinite(raw) ? Math.round(raw * 1e6) / 1e6 : null;
}

export function calculateWorkOrderRowTotal(quantity: number, unitCost: number): number {
  return safeFiniteNumber(quantity) * safeFiniteNumber(unitCost);
}

/**
 * Pure single-source-of-truth calculation engine matching both v1 reference Excel
 * and v2 Integrated Project Control:
 * - Zero hardcoded sample records.
 * - Real negative values are NEVER clamped or hidden.
 * - Remaining cost = Initial total cost - ACTUAL consumed cost (never remainingQty * initialUnitCost).
 * - Heterogeneous units (e.g. جلد / ساعت / مترمربع) are aggregated separately in `unitSummaries`.
 * - Division by zero returns null + explicit warning (only where meaningful for trackingMode).
 */
export function computeProjectCostControlSummary(
  projectId: string,
  items: CostControlItem[],
  workOrders: CostControlWorkOrder[]
): ComputedProjectCostSummary {
  // Strict projectId isolation guard inside the calculation engine as well
  const scopedItems = items
    .filter((item) => item.projectId === projectId)
    .slice()
    .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));

  const validItemIds = new Set(scopedItems.map((i) => i.id));
  // Keep ALL work orders belonging to this project (including standalone ones with no topic!)
  const allProjectWorkOrders = workOrders.filter((wo) => wo.projectId === projectId);

  // Detect duplicate non-empty letter numbers across the entire project (including standalone WOs)
  const letterCounts = new Map<string, number>();
  const letterOriginal = new Map<string, string>();
  for (const wo of allProjectWorkOrders) {
    const key = normalizeLetterKey(wo.letterNumber);
    if (!key) continue;
    letterCounts.set(key, (letterCounts.get(key) ?? 0) + 1);
    if (!letterOriginal.has(key)) {
      letterOriginal.set(key, wo.letterNumber.trim());
    }
  }
  const duplicateLetterKeys = new Set(
    Array.from(letterCounts.entries())
      .filter(([, count]) => count > 1)
      .map(([key]) => key)
  );
  const duplicateLetterNumbers = Array.from(duplicateLetterKeys).map(
    (k) => letterOriginal.get(k) || k
  );

  // Build computed rows for ALL unique project work orders
  const allComputedWorkOrders: ComputedWorkOrderRow[] = allProjectWorkOrders
    .slice()
    .sort((a, b) => {
      const dateCmp = (b.orderDate || '').localeCompare(a.orderDate || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    })
    .map((wo) => {
      const qty = safeFiniteNumber(wo.quantity);
      const unitCost = safeFiniteNumber(wo.unitCost);
      const totalCost = calculateWorkOrderRowTotal(qty, unitCost);
      const key = normalizeLetterKey(wo.letterNumber);
      return {
        ...wo,
        quantity: qty,
        unitCost,
        totalCost,
        isDuplicateLetter: Boolean(key) && duplicateLetterKeys.has(key),
        hasNegativeQty: qty < 0,
        hasNegativeUnitCost: unitCost < 0,
      };
    });

  // Bucket work orders by each valid linked topic (many-to-many safe!)
  const workOrdersByItem = new Map<string, CostControlWorkOrder[]>();
  let standaloneWorkOrdersCount = 0;
  for (const wo of allProjectWorkOrders) {
    const linked = getEffectiveWorkOrderItemIds(wo).filter((id) => validItemIds.has(id));
    if (linked.length === 0) {
      standaloneWorkOrdersCount++;
      continue;
    }
    for (const tid of linked) {
      const bucket = workOrdersByItem.get(tid);
      if (bucket) {
        bucket.push(wo);
      } else {
        workOrdersByItem.set(tid, [wo]);
      }
    }
  }

  const workOrdersByStatus = {
    draft: 0,
    open: 0,
    inProgress: 0,
    temp: 0,
    closed: 0,
    canceled: 0,
  };
  let totalUniqueWorkOrdersCost = 0;
  for (const wo of allComputedWorkOrders) {
    const st = getEffectiveWorkOrderStatus(wo);
    if (st === 'پیش‌نویس') workOrdersByStatus.draft++;
    else if (st === 'باز') workOrdersByStatus.open++;
    else if (st === 'در حال اجرا') workOrdersByStatus.inProgress++;
    else if (st === 'موقت') workOrdersByStatus.temp++;
    else if (st === 'خاتمه‌یافته') workOrdersByStatus.closed++;
    else if (st === 'لغوشده') workOrdersByStatus.canceled++;
    if (st !== 'لغوشده') {
      totalUniqueWorkOrdersCost += wo.totalCost;
    }
  }

  const allWarnings: CostControlWarning[] = [];
  const itemMetrics: ComputedCostItemMetrics[] = [];

  for (const item of scopedItems) {
    const rawWos = (workOrdersByItem.get(item.id) ?? []).slice().sort((a, b) => {
      const dateCmp = (a.orderDate || '').localeCompare(b.orderDate || '');
      if (dateCmp !== 0) return dateCmp;
      return a.createdAt.localeCompare(b.createdAt);
    });

    const trackingMode = getEffectiveTrackingMode(item);
    const unitLabel = getEffectiveUnit(item);
    const statusLabel = getEffectiveItemStatus(item);
    const executionProgress = Math.max(0, Math.min(100, safeFiniteNumber(item.executionProgress ?? 0)));
    const isQtyTracked = trackingMode === 'quantity';

    const itemWarnings: CostControlWarning[] = [];
    const hasEmptyQty =
      item.initialQuantity === null ||
      item.initialQuantity === undefined ||
      !Number.isFinite(item.initialQuantity);
    const hasEmptyCost =
      item.initialTotalCost === null ||
      item.initialTotalCost === undefined ||
      !Number.isFinite(item.initialTotalCost);

    const initialQuantity = hasEmptyQty ? 0 : safeFiniteNumber(item.initialQuantity);
    const initialTotalCost = hasEmptyCost ? 0 : safeFiniteNumber(item.initialTotalCost);
    const initialUnitCost =
      isQtyTracked && initialQuantity > 0 ? initialTotalCost / initialQuantity : null;

    if (isQtyTracked) {
      if (hasEmptyQty) {
        itemWarnings.push({
          id: `${item.id}-empty-qty`,
          code: 'EMPTY_INITIAL_QTY',
          severity: 'warning',
          scope: 'item',
          itemId: item.id,
          itemTitle: item.title,
          message: `مقدار اولیه برای موضوع «${item.title}» وارد نشده است.`,
        });
      } else if (initialQuantity === 0) {
        itemWarnings.push({
          id: `${item.id}-div-zero-qty`,
          code: 'DIVIDE_BY_ZERO_QTY',
          severity: 'warning',
          scope: 'item',
          itemId: item.id,
          itemTitle: item.title,
          message: `مقدار اولیه موضوع «${item.title}» صفر است؛ محاسبه قیمت واحد و درصد مصرف تعدادی امکان‌پذیر نیست (جلوگیری از تقسیم بر صفر).`,
        });
      }
    }

    if (hasEmptyCost) {
      itemWarnings.push({
        id: `${item.id}-empty-cost`,
        code: 'EMPTY_INITIAL_COST',
        severity: 'warning',
        scope: 'item',
        itemId: item.id,
        itemTitle: item.title,
        message: `اعتبار اولیه (ریال) برای موضوع «${item.title}» وارد نشده است.`,
      });
    } else if (initialTotalCost === 0) {
      itemWarnings.push({
        id: `${item.id}-div-zero-cost`,
        code: 'DIVIDE_BY_ZERO_COST',
        severity: 'warning',
        scope: 'item',
        itemId: item.id,
        itemTitle: item.title,
        message: `اعتبار اولیه موضوع «${item.title}» صفر است؛ محاسبه درصد مصرف مالی امکان‌پذیر نیست (جلوگیری از تقسیم بر صفر).`,
      });
    }

    let consumedQuantity = 0;
    let consumedTotalCost = 0;
    const computedWos: ComputedWorkOrderRow[] = rawWos.map((wo) => {
      const qty = safeFiniteNumber(wo.quantity);
      const unitCost = safeFiniteNumber(wo.unitCost);
      const totalCost = calculateWorkOrderRowTotal(qty, unitCost);
      const key = normalizeLetterKey(wo.letterNumber);
      const isDuplicateLetter = Boolean(key) && duplicateLetterKeys.has(key);
      const hasNegativeQty = qty < 0;
      const hasNegativeUnitCost = unitCost < 0;

      const alloc = computeWorkOrderAllocationForTopic(wo, item.id, validItemIds);
      const st = getEffectiveWorkOrderStatus(wo);
      if (st !== 'لغوشده') {
        consumedQuantity += alloc.allocatedQty;
        consumedTotalCost += alloc.allocatedCost;
      }

      if (hasNegativeQty) {
        itemWarnings.push({
          id: `${item.id}-${wo.id}-neg-qty`,
          code: 'NEGATIVE_WORK_ORDER_QTY',
          severity: 'danger',
          scope: 'work-order',
          itemId: item.id,
          itemTitle: item.title,
          workOrderId: wo.id,
          letterNumber: wo.letterNumber,
          message: `در موضوع «${item.title}» دستورکار «${wo.letterNumber || 'بدون شماره'}» دارای مقدار مصرفی منفی (${toPersianDigits(qty)}) است.`,
        });
      }
      if (hasNegativeUnitCost) {
        itemWarnings.push({
          id: `${item.id}-${wo.id}-neg-cost`,
          code: 'NEGATIVE_WORK_ORDER_UNIT_COST',
          severity: 'danger',
          scope: 'work-order',
          itemId: item.id,
          itemTitle: item.title,
          workOrderId: wo.id,
          letterNumber: wo.letterNumber,
          message: `در موضوع «${item.title}» دستورکار «${wo.letterNumber || 'بدون شماره'}» دارای هزینه واحد منفی است.`,
        });
      }
      if (isDuplicateLetter) {
        itemWarnings.push({
          id: `${item.id}-${wo.id}-dup-letter`,
          code: 'DUPLICATE_LETTER_NUMBER',
          severity: 'warning',
          scope: 'work-order',
          itemId: item.id,
          itemTitle: item.title,
          workOrderId: wo.id,
          letterNumber: wo.letterNumber,
          message: `شماره نامه دستورکار «${wo.letterNumber}» در این پروژه تکراری است؛ لطفاً بررسی شود.`,
        });
      }

      return {
        ...wo,
        quantity: qty,
        unitCost,
        totalCost,
        isDuplicateLetter,
        hasNegativeQty,
        hasNegativeUnitCost,
      };
    });

    // Exact formulas required by specification (no clamping of negative balances!)
    const remainingQuantity = initialQuantity - consumedQuantity;
    const remainingTotalCost = initialTotalCost - consumedTotalCost;

    const qtyConsumedPercent = isQtyTracked
      ? computePercent(consumedQuantity, initialQuantity)
      : null;
    const qtyRemainingPercent = isQtyTracked
      ? computePercent(remainingQuantity, initialQuantity)
      : null;

    const costConsumedPercent = computePercent(consumedTotalCost, initialTotalCost);
    const costRemainingPercent = computePercent(remainingTotalCost, initialTotalCost);

    // Separate warnings for quantity overrun vs budget overrun
    if (isQtyTracked && initialQuantity > 0 && consumedQuantity > initialQuantity) {
      itemWarnings.push({
        id: `${item.id}-qty-exceeded`,
        code: 'QTY_EXCEEDED_INITIAL',
        severity: 'danger',
        scope: 'item',
        itemId: item.id,
        itemTitle: item.title,
        message: `هشدار مقداری: مصرف موضوع «${item.title}» (${toPersianDigits(consumedQuantity)} ${unitLabel}) از مقدار اولیه (${toPersianDigits(initialQuantity)} ${unitLabel}) بیشتر شده است.`,
      });
    }
    if (isQtyTracked && remainingQuantity < 0) {
      itemWarnings.push({
        id: `${item.id}-neg-rem-qty`,
        code: 'NEGATIVE_REMAINING_QTY',
        severity: 'danger',
        scope: 'item',
        itemId: item.id,
        itemTitle: item.title,
        message: `مانده مقدار موضوع «${item.title}» منفی است (${toPersianDigits(remainingQuantity)} ${unitLabel}).`,
      });
    }
    if (qtyConsumedPercent !== null && qtyConsumedPercent > 100) {
      itemWarnings.push({
        id: `${item.id}-qty-over-100`,
        code: 'QTY_OVER_100_PERCENT',
        severity: 'danger',
        scope: 'item',
        itemId: item.id,
        itemTitle: item.title,
        message: `درصد مصرف مقداری موضوع «${item.title}» از ۱۰۰٪ عبور کرده است (${toPersianDigits(qtyConsumedPercent.toFixed(1))}٪).`,
      });
    }

    if (initialTotalCost > 0 && consumedTotalCost > initialTotalCost) {
      itemWarnings.push({
        id: `${item.id}-cost-exceeded`,
        code: 'COST_EXCEEDED_INITIAL',
        severity: 'danger',
        scope: 'item',
        itemId: item.id,
        itemTitle: item.title,
        message: `هشدار مالی: هزینه واقعی مصرف‌شده موضوع «${item.title}» از اعتبار اولیه بیشتر شده است.`,
      });
    }
    if (remainingTotalCost < 0) {
      itemWarnings.push({
        id: `${item.id}-neg-rem-cost`,
        code: 'NEGATIVE_REMAINING_COST',
        severity: 'danger',
        scope: 'item',
        itemId: item.id,
        itemTitle: item.title,
        message: `مانده اعتبار موضوع «${item.title}» منفی است.`,
      });
    }
    if (costConsumedPercent !== null && costConsumedPercent > 100) {
      itemWarnings.push({
        id: `${item.id}-cost-over-100`,
        code: 'COST_OVER_100_PERCENT',
        severity: 'danger',
        scope: 'item',
        itemId: item.id,
        itemTitle: item.title,
        message: `درصد مصرف مالی موضوع «${item.title}» از ۱۰۰٪ عبور کرده است (${toPersianDigits(costConsumedPercent.toFixed(1))}٪).`,
      });
    }

    allWarnings.push(...itemWarnings);
    itemMetrics.push({
      item,
      workOrders: computedWos,
      trackingMode,
      unitLabel,
      executionProgress,
      statusLabel,
      initialQuantity,
      initialTotalCost,
      initialUnitCost,
      consumedQuantity,
      remainingQuantity,
      consumedTotalCost,
      remainingTotalCost,
      qtyConsumedPercent,
      qtyRemainingPercent,
      costConsumedPercent,
      costRemainingPercent,
      warnings: itemWarnings,
    });
  }

  const activeMetrics = itemMetrics.filter((m) => !m.item.archived);
  const archivedMetrics = itemMetrics.filter((m) => m.item.archived);
  const completedItemsCount = activeMetrics.filter((m) => m.statusLabel === 'تکمیل‌شده').length;

  // Group quantity totals strictly by unit so heterogeneous units are NEVER mixed
  const unitMap = new Map<string, { itemsCount: number; init: number; cons: number; rem: number }>();
  for (const m of activeMetrics) {
    if (m.trackingMode !== 'quantity') continue;
    const key = m.unitLabel || 'عدد';
    const prev = unitMap.get(key) ?? { itemsCount: 0, init: 0, cons: 0, rem: 0 };
    prev.itemsCount += 1;
    prev.init += m.initialQuantity;
    prev.cons += m.consumedQuantity;
    prev.rem += m.remainingQuantity;
    unitMap.set(key, prev);
  }
  const unitSummaries: CostControlUnitSummary[] = Array.from(unitMap.entries()).map(
    ([unit, vals]) => ({
      unit,
      itemsCount: vals.itemsCount,
      initialQuantity: vals.init,
      consumedQuantity: vals.cons,
      remainingQuantity: vals.rem,
      consumedPercent: computePercent(vals.cons, vals.init),
    })
  );
  const hasHeterogeneousUnits = unitSummaries.length > 1;
  const isSingleQuantityUnit = unitSummaries.length === 1;

  // Legacy-compatible totals (aggregate active quantity items strictly; financial totals include ALL active topics)
  const qtyActiveMetrics = activeMetrics.filter((m) => m.trackingMode === 'quantity');
  const totalInitialQuantity = qtyActiveMetrics.reduce((s, m) => s + m.initialQuantity, 0);
  const totalConsumedQuantity = qtyActiveMetrics.reduce((s, m) => s + m.consumedQuantity, 0);
  const totalRemainingQuantity = qtyActiveMetrics.reduce((s, m) => s + m.remainingQuantity, 0);

  const totalInitialCost = activeMetrics.reduce((s, m) => s + m.initialTotalCost, 0);
  const totalConsumedCost = activeMetrics.reduce((s, m) => s + m.consumedTotalCost, 0);
  const totalRemainingCost = totalInitialCost - totalConsumedCost;

  const weightedAverageUnitCost =
    isSingleQuantityUnit && totalInitialQuantity > 0
      ? qtyActiveMetrics.reduce((s, m) => s + m.initialTotalCost, 0) / totalInitialQuantity
      : null;

  const qtyConsumedPercent = isSingleQuantityUnit
    ? computePercent(totalConsumedQuantity, totalInitialQuantity)
    : null;
  const qtyRemainingPercent = isSingleQuantityUnit
    ? computePercent(totalRemainingQuantity, totalInitialQuantity)
    : null;

  const costConsumedPercent = computePercent(totalConsumedCost, totalInitialCost);
  const costRemainingPercent = computePercent(totalRemainingCost, totalInitialCost);

  return {
    projectId,
    activeItemsCount: activeMetrics.length,
    completedItemsCount,
    archivedItemsCount: archivedMetrics.length,
    totalItemsCount: itemMetrics.length,
    totalWorkOrdersCount: allProjectWorkOrders.length,
    standaloneWorkOrdersCount,
    allComputedWorkOrders,
    totalUniqueWorkOrdersCost,
    workOrdersByStatus,
    itemMetrics,
    activeMetrics,
    archivedMetrics,
    totalInitialQuantity,
    totalConsumedQuantity,
    totalRemainingQuantity,
    totalInitialCost,
    totalConsumedCost,
    totalRemainingCost,
    weightedAverageUnitCost,
    qtyConsumedPercent,
    qtyRemainingPercent,
    costConsumedPercent,
    costRemainingPercent,
    unitSummaries,
    hasHeterogeneousUnits,
    isSingleQuantityUnit,
    allWarnings,
    duplicateLetterNumbers,
  };
}

/**
 * Generates data-backed Management Insights strictly from real records (never fabricates warnings).
 */
export function computeManagementInsights(params: {
  summary: ComputedProjectCostSummary;
  financial: IntegratedFinancialBreakdown;
  delayedStagesCount: number;
  stagesAverageProgress: number;
  overdueActionsCount: number;
  pendingDocsCount: number;
}): ManagementInsightItem[] {
  const {
    summary,
    financial,
    delayedStagesCount,
    stagesAverageProgress,
    overdueActionsCount,
    pendingDocsCount,
  } = params;
  const insights: ManagementInsightItem[] = [];

  if (delayedStagesCount > 0) {
    insights.push({
      id: 'stage-delay',
      category: 'stage-delay',
      severity: 'danger',
      title: `${toPersianDigits(delayedStagesCount)} مرحله دارای تأخیر زمانی`,
      detail: 'بررسی علت تأخیر و ثبت اقدام اصلاحی در تب «مراحل اجرایی» توصیه می‌شود.',
      targetTab: 'stages',
    });
  }

  const overrunTopics = summary.activeMetrics.filter((m) => m.remainingTotalCost < 0);
  if (overrunTopics.length > 0) {
    insights.push({
      id: 'cost-overrun',
      category: 'cost-overrun',
      severity: 'danger',
      title: `${toPersianDigits(overrunTopics.length)} موضوع با هزینه مازاد بر اعتبار`,
      detail: `موضوعات: ${overrunTopics.map((m) => m.item.title).slice(0, 3).join('، ')}`,
      targetTab: 'cost-control',
    });
  }

  const noWoTopics = summary.activeMetrics.filter(
    (m) => m.workOrders.length === 0 && m.initialTotalCost > 0
  );
  if (noWoTopics.length > 0) {
    insights.push({
      id: 'no-wo',
      category: 'no-work-order',
      severity: 'info',
      title: `${toPersianDigits(noWoTopics.length)} موضوع دارای اعتبار بدون دستورکار`,
      detail: `هنوز دستورکار مصرفی برای ${noWoTopics.map((m) => m.item.title).slice(0, 3).join('، ')} ثبت نشده است.`,
      targetTab: 'cost-control',
    });
  }

  const lowProgressTopics = summary.activeMetrics.filter(
    (m) => m.statusLabel === 'در حال انجام' && m.executionProgress > 0 && m.executionProgress < 30
  );
  if (lowProgressTopics.length > 0) {
    insights.push({
      id: 'low-progress',
      category: 'low-progress',
      severity: 'warning',
      title: `${toPersianDigits(lowProgressTopics.length)} موضوع با پیشرفت اجرایی کمتر از ۳۰٪`,
      detail: `پایش اجرایی برای ${lowProgressTopics.map((m) => m.item.title).slice(0, 3).join('، ')} پیشنهاد می‌شود.`,
      targetTab: 'topics',
    });
  }

  if (overdueActionsCount > 0) {
    insights.push({
      id: 'action-overdue',
      category: 'action-overdue',
      severity: 'danger',
      title: `${toPersianDigits(overdueActionsCount)} اقدام سررسیدگذشته`,
      detail: 'نیازمند پیگیری فوری و تعیین تکلیف مهلت در تب «اقدامات و پیگیری‌ها».',
      targetTab: 'actions',
    });
  }

  if (pendingDocsCount > 0) {
    insights.push({
      id: 'correspondence-pending',
      category: 'correspondence-pending',
      severity: 'warning',
      title: `${toPersianDigits(pendingDocsCount)} مکاتبه یا سند نیازمند پیگیری`,
      detail: 'بررسی وضعیت پاسخ و ارجاعات در تب «مکاتبات و مستندات مرتبط».',
      targetTab: 'correspondence',
    });
  }

  // Only detect physical-vs-financial divergence when BOTH sides have real positive baselines
  if (
    summary.costConsumedPercent !== null &&
    financial.estimatedTopicsCredit > 0 &&
    stagesAverageProgress > 0
  ) {
    const gap = summary.costConsumedPercent - stagesAverageProgress;
    if (Math.abs(gap) >= 20) {
      insights.push({
        id: 'divergence',
        category: 'divergence',
        severity: gap > 0 ? 'warning' : 'info',
        title: `اختلاف ${toPersianDigits(Math.abs(Math.round(gap)))}٪ بین مصرف مالی و پیشرفت مراحل`,
        detail:
          gap > 0
            ? `مصرف مالی (${formatPercentFa(summary.costConsumedPercent)}) جلوتر از میانگین پیشرفت مراحل (${formatPercentFa(stagesAverageProgress)}) است.`
            : `میانگین پیشرفت مراحل (${formatPercentFa(stagesAverageProgress)}) جلوتر از مصرف مالی (${formatPercentFa(summary.costConsumedPercent)}) است.`,
        targetTab: 'dashboard',
      });
    }
  }

  return insights;
}

export function formatPercentFa(value: number | null, decimals = 1): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(decimals));
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(decimals);
  return `${toPersianDigits(formatted)}٪`;
}

/**
 * Formats integer/decimal numbers with Persian digits & thousand separators while preserving negative sign.
 */
export function formatNumberFaSigned(value: number | null, maxDecimals = 2): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const isNeg = value < 0;
  const abs = Math.abs(value);
  const rounded =
    maxDecimals === 0
      ? Math.round(abs)
      : Math.round(abs * Math.pow(10, maxDecimals)) / Math.pow(10, maxDecimals);
  const [intPart, fracPart] = String(rounded).split('.');
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  const joined = fracPart ? `${groupedInt}.${fracPart}` : groupedInt;
  return `${isNeg ? '−' : ''}${toPersianDigits(joined)}`;
}

export function formatRialFaSigned(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${formatNumberFaSigned(Math.round(value), 0)} ریال`;
}

// ==================== EXACT DECIMAL & MONETARY HELPERS (NO IEEE-754 DRIFT) ====================

interface ExactDecimal {
  coeff: bigint;
  scale: number;
}

const DEFAULT_RATE_PRECISION_SCALE = 6;

function parseExactDecimal(raw: unknown, maxScale = DEFAULT_RATE_PRECISION_SCALE): ExactDecimal {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num === 0) return { coeff: 0n, scale: 0 };
  const sign = num < 0 ? -1n : 1n;
  const abs = Math.abs(num);
  // Convert without scientific notation drift
  let str = abs.toString();
  if (str.includes('e') || str.includes('E')) {
    str = abs.toFixed(Math.min(maxScale + 2, 12));
  }
  const [intPartRaw, fracPartRaw = ''] = str.split('.');
  const fracTrimmed = fracPartRaw.slice(0, maxScale).replace(/0+$/, '');
  const intDigits = intPartRaw.replace(/\D/g, '') || '0';
  const combined = `${intDigits}${fracTrimmed}`;
  return { coeff: sign * BigInt(combined || '0'), scale: fracTrimmed.length };
}

function pow10BigInt(exp: number): bigint {
  let result = 1n;
  for (let i = 0; i < exp; i++) result *= 10n;
  return result;
}

function roundBigIntDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator === 0n) return 0n;
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return sign * rounded;
}

/**
 * Exact subtraction `a - b` avoiding IEEE-754 drift (e.g. `100000.01 - 100000 === 0.01`).
 */
export function exactDecimalDiff(a: unknown, b: unknown, maxScale = DEFAULT_RATE_PRECISION_SCALE): number {
  const da = parseExactDecimal(a, maxScale);
  const db = parseExactDecimal(b, maxScale);
  const targetScale = Math.max(da.scale, db.scale);
  const ca = da.coeff * pow10BigInt(targetScale - da.scale);
  const cb = db.coeff * pow10BigInt(targetScale - db.scale);
  const diff = ca - cb;
  if (diff === 0n) return 0;
  return Number(diff) / Number(pow10BigInt(targetScale));
}

/**
 * Exact multiplication returning exact Rial integer (half-away-from-zero).
 */
export function exactMultiplyRoundRial(quantity: unknown, unitCost: unknown): number {
  const dq = parseExactDecimal(quantity, DEFAULT_RATE_PRECISION_SCALE);
  const dr = parseExactDecimal(unitCost, DEFAULT_RATE_PRECISION_SCALE);
  const product = dq.coeff * dr.coeff;
  const totalScale = dq.scale + dr.scale;
  if (totalScale === 0) return Number(product);
  return Number(roundBigIntDiv(product, pow10BigInt(totalScale)));
}

/**
 * Exact comparison of unit rates separating unit-rate variance from Rial total-amount impact.
 * Never relies on raw IEEE-754 `Math.abs(a - b) >= 0.01`.
 */
export function compareUnitRatesExact(params: {
  baseRate: unknown;
  nextRate: unknown;
  quantity?: unknown;
}): {
  initialUnitCost: number;
  stageUnitCost: number;
  diffPerUnit: number;
  hasUnitRateVariance: boolean;
  amountDiffRial: number;
  hasMaterialAmountImpact: boolean;
  hasVariance: boolean;
} {
  const initialUnitCost = safeFiniteNumber(Number(params.baseRate));
  const stageUnitCost = safeFiniteNumber(Number(params.nextRate));
  const da = parseExactDecimal(initialUnitCost, DEFAULT_RATE_PRECISION_SCALE);
  const db = parseExactDecimal(stageUnitCost, DEFAULT_RATE_PRECISION_SCALE);
  const targetScale = Math.max(da.scale, db.scale);
  const ca = da.coeff * pow10BigInt(targetScale - da.scale);
  const cb = db.coeff * pow10BigInt(targetScale - db.scale);
  const diffCoeff = cb - ca;
  const diffPerUnit =
    diffCoeff === 0n ? 0 : Number(diffCoeff) / Number(pow10BigInt(targetScale));
  const hasUnitRateVariance = diffCoeff !== 0n;
  const hasQty = params.quantity !== undefined && Number.isFinite(Number(params.quantity));
  const amountDiffRial = hasQty
    ? exactMultiplyRoundRial(params.quantity, stageUnitCost) -
      exactMultiplyRoundRial(params.quantity, initialUnitCost)
    : 0;
  const hasMaterialAmountImpact = hasQty && Math.abs(amountDiffRial) >= 1;
  return {
    initialUnitCost,
    stageUnitCost,
    diffPerUnit,
    hasUnitRateVariance,
    amountDiffRial,
    hasMaterialAmountImpact,
    hasVariance: hasUnitRateVariance || hasMaterialAmountImpact,
  };
}

// ==================== WORK ORDER EXECUTION REPORTS (PURE ENGINE) ====================

export function calculateExecutionReportAmount(quantity: number, unitCost: number): number {
  const dq = parseExactDecimal(safeFiniteNumber(quantity), DEFAULT_RATE_PRECISION_SCALE);
  const dr = parseExactDecimal(safeFiniteNumber(unitCost), DEFAULT_RATE_PRECISION_SCALE);
  if (dq.coeff === 0n || dr.coeff === 0n) return 0;
  const totalScale = dq.scale + dr.scale;
  const prod = dq.coeff * dr.coeff;
  if (totalScale === 0) return Number(prod);
  return Number(prod) / Number(pow10BigInt(totalScale));
}

/**
 * Validates that topic allocations never exceed 100% or the total work order amount.
 */
export function validateTopicAllocations(
  totalAmount: number,
  allocations: WorkOrderTopicAllocation[]
): { valid: boolean; error?: string; totalPercent: number; totalAllocatedAmount: number } {
  let totalPercent = 0;
  let totalAllocatedAmount = 0;
  const hasAnyAmount = allocations.some((a) => typeof a.amount === 'number' && Number.isFinite(a.amount));
  const hasAnyPercent = allocations.some((a) => typeof a.percent === 'number' && Number.isFinite(a.percent));

  for (const a of allocations) {
    if (typeof a.amount === 'number' && Number.isFinite(a.amount)) {
      if (a.amount < 0) {
        return {
          valid: false,
          error: 'مبلغ تخصیص‌یافته به هر موضوع نمی‌تواند منفی باشد.',
          totalPercent: 0,
          totalAllocatedAmount: 0,
        };
      }
      totalAllocatedAmount += a.amount;
      if (totalAmount > 0) totalPercent += (a.amount * 100) / totalAmount;
    } else if (typeof a.percent === 'number' && Number.isFinite(a.percent)) {
      if (a.percent < 0) {
        return {
          valid: false,
          error: 'درصد سهم هر موضوع نمی‌تواند منفی باشد.',
          totalPercent: 0,
          totalAllocatedAmount: 0,
        };
      }
      totalPercent += a.percent;
      totalAllocatedAmount += (totalAmount * a.percent) / 100;
    }
  }

  if (hasAnyPercent && totalPercent > 100.001) {
    return {
      valid: false,
      error: `مجموع درصدهای تخصیص‌یافته (${toPersianDigits(totalPercent.toFixed(1))}٪) از ۱۰۰٪ بیشتر است.`,
      totalPercent,
      totalAllocatedAmount,
    };
  }

  if (hasAnyAmount && totalAmount >= 0 && totalAllocatedAmount > totalAmount + 0.5) {
    return {
      valid: false,
      error: `مجموع مبالغ تخصیص‌یافته (${formatRialFaSigned(totalAllocatedAmount)}) از مبلغ کل دستورکار (${formatRialFaSigned(totalAmount)}) بیشتر است.`,
      totalPercent,
      totalAllocatedAmount,
    };
  }

  if (!hasAnyAmount && totalAmount > 0 && totalAllocatedAmount > totalAmount + 0.5) {
    return {
      valid: false,
      error: `مجموع سهم محاسبه‌شده (${formatRialFaSigned(totalAllocatedAmount)}) از مبلغ کل (${formatRialFaSigned(totalAmount)}) بیشتر است.`,
      totalPercent,
      totalAllocatedAmount,
    };
  }

  return { valid: true, totalPercent, totalAllocatedAmount };
}

/**
 * Computes execution report summary strictly for a single parent work order.
 * - `approved` strictly includes status === 'تأیید فنی'
 * - `returned` and `rejected` are NEVER included in approved or active recorded sums
 * - Technical approval NEVER creates progress statements or payments
 */
export function computeWorkOrderExecutionSummary(
  wo: CostControlWorkOrder,
  allReports: WorkOrderExecutionReport[]
): ComputedWorkOrderExecutionSummary {
  const initialQuantity = safeFiniteNumber(wo.quantity);
  const initialAmount = calculateWorkOrderRowTotal(wo.quantity, wo.unitCost);
  const seenReportIds = new Set<string>();
  const reports = allReports
    .filter((r) => {
      if (!r || r.workOrderId !== wo.id || r.projectId !== wo.projectId) return false;
      if (r.id) {
        if (seenReportIds.has(r.id)) return false;
        seenReportIds.add(r.id);
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      const d = (b.reportDate || '').localeCompare(a.reportDate || '');
      return d !== 0 ? d : (b.createdAt || '').localeCompare(a.createdAt || '');
    });

  let totalRecordedQuantity = 0;
  let totalRecordedAmount = 0;
  let approvedQuantity = 0;
  let approvedAmount = 0;
  let pendingQuantity = 0;
  let pendingAmount = 0;
  let returnedAmount = 0;
  let rejectedAmount = 0;
  let approvedCount = 0;
  let pendingCount = 0;
  let returnedCount = 0;
  let rejectedCount = 0;

  for (const r of reports) {
    const qty = safeFiniteNumber(r.quantity);
    const amt = calculateExecutionReportAmount(qty, r.unitCost);
    if (r.status === 'تأیید فنی') {
      approvedCount++;
      approvedQuantity += qty;
      approvedAmount += amt;
      totalRecordedQuantity += qty;
      totalRecordedAmount += amt;
    } else if (r.status === 'برگشت برای اصلاح') {
      returnedCount++;
      returnedAmount += amt;
    } else if (r.status === 'ردشده') {
      rejectedCount++;
      rejectedAmount += amt;
    } else {
      // 'ثبت اولیه گزارش اجرا' or 'در انتظار بررسی'
      pendingCount++;
      pendingQuantity += qty;
      pendingAmount += amt;
      totalRecordedQuantity += qty;
      totalRecordedAmount += amt;
    }
  }

  return {
    workOrderId: wo.id,
    initialQuantity,
    initialAmount,
    totalRecordedQuantity,
    totalRecordedAmount,
    approvedQuantity,
    approvedAmount,
    pendingQuantity,
    pendingAmount,
    returnedAmount,
    rejectedAmount,
    remainingQuantityVsApproved: initialQuantity - approvedQuantity,
    remainingAmountVsApproved: initialAmount - approvedAmount,
    remainingQuantityVsRecorded: initialQuantity - totalRecordedQuantity,
    remainingAmountVsRecorded: initialAmount - totalRecordedAmount,
    totalReportsCount: reports.length,
    approvedCount,
    pendingCount,
    returnedCount,
    rejectedCount,
    reports,
  };
}

/**
 * Computes project-wide execution report summary strictly by unique report ID
 * (ZERO double-counting across multi-topic work orders!).
 * Per-topic shares follow the parent work order's exact allocation ratios.
 */
export function computeProjectExecutionSummary(
  projectId: string,
  items: CostControlItem[],
  workOrders: CostControlWorkOrder[],
  executionReports: WorkOrderExecutionReport[] = []
): ComputedProjectExecutionSummary {
  const validItemIds = new Set(
    items.filter((i) => i.projectId === projectId).map((i) => i.id)
  );
  const seenWoIds = new Set<string>();
  const projectWos = workOrders.filter((w) => {
    if (!w || w.projectId !== projectId) return false;
    if (w.id) {
      if (seenWoIds.has(w.id)) return false;
      seenWoIds.add(w.id);
    }
    return true;
  });
  const seenProjectReportIds = new Set<string>();
  const projectReports = executionReports.filter((r) => {
    if (!r || r.projectId !== projectId) return false;
    if (r.id) {
      if (seenProjectReportIds.has(r.id)) return false;
      seenProjectReportIds.add(r.id);
    }
    return true;
  });

  const byWorkOrder: Record<string, ComputedWorkOrderExecutionSummary> = {};
  const byTopic: ComputedProjectExecutionSummary['byTopic'] = {};

  for (const tid of validItemIds) {
    byTopic[tid] = {
      recordedAmount: 0,
      approvedAmount: 0,
      recordedQuantity: 0,
      approvedQuantity: 0,
      linkedStatementIds: [],
    };
  }

  let totalRecordedAmount = 0;
  let totalApprovedAmount = 0;
  let totalPendingAmount = 0;
  let totalReturnedAmount = 0;
  let totalRejectedAmount = 0;
  let approvedCount = 0;
  let pendingCount = 0;
  let returnedCount = 0;
  let rejectedCount = 0;

  const statementSets = new Map<string, Set<string>>();

  for (const wo of projectWos) {
    const woSummary = computeWorkOrderExecutionSummary(wo, projectReports);
    byWorkOrder[wo.id] = woSummary;

    totalRecordedAmount += woSummary.totalRecordedAmount;
    totalApprovedAmount += woSummary.approvedAmount;
    totalPendingAmount += woSummary.pendingAmount;
    totalReturnedAmount += woSummary.returnedAmount;
    totalRejectedAmount += woSummary.rejectedAmount;
    approvedCount += woSummary.approvedCount;
    pendingCount += woSummary.pendingCount;
    returnedCount += woSummary.returnedCount;
    rejectedCount += woSummary.rejectedCount;

    const linkedItemIds = getEffectiveWorkOrderItemIds(wo).filter((id) =>
      validItemIds.has(id)
    );
    if (linkedItemIds.length === 0) continue;

    for (const tid of linkedItemIds) {
      const alloc = computeWorkOrderAllocationForTopic(wo, tid, validItemIds);
      const ratio = woSummary.initialAmount > 0 ? alloc.allocatedCost / woSummary.initialAmount : alloc.sharePercent / 100;
      const bucket = byTopic[tid];
      if (!bucket) continue;
      bucket.recordedAmount += woSummary.totalRecordedAmount * ratio;
      bucket.approvedAmount += woSummary.approvedAmount * ratio;
      bucket.recordedQuantity += woSummary.totalRecordedQuantity * ratio;
      bucket.approvedQuantity += woSummary.approvedQuantity * ratio;
      let stSet = statementSets.get(tid);
      if (!stSet) {
        stSet = new Set<string>();
        statementSets.set(tid, stSet);
      }
      for (const rep of woSummary.reports) {
        if (rep.linkedStatementId) stSet.add(rep.linkedStatementId);
      }
    }
  }

  for (const [tid, stSet] of statementSets.entries()) {
    if (byTopic[tid]) {
      byTopic[tid].linkedStatementIds = Array.from(stSet);
    }
  }

  return {
    projectId,
    totalReportsCount: projectReports.length,
    totalRecordedAmount,
    totalApprovedAmount,
    totalPendingAmount,
    totalReturnedAmount,
    totalRejectedAmount,
    approvedCount,
    pendingCount,
    returnedCount,
    rejectedCount,
    byWorkOrder,
    byTopic,
  };
}

// ==================== WORK ORDER REVIEW DOSSIER (7-STAGE) & PROJECT LEDGER ====================

function createReviewHistoryId(): string {
  return `rdh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeDocTitleKey(raw: string | undefined): string {
  return normalizeLetterKey(raw || '').replace(/[-_/\\.,]/g, ' ');
}

export function nextReviewDossierCaseNumber(
  existingDossiers: WorkOrderReviewDossier[],
  projectCode?: string
): string {
  let maxSeq = 0;
  for (const d of existingDossiers) {
    const normalized = String(d.caseNumber || '')
      .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
    const m = normalized.match(/(\d+)\s*$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const seqStr = String(maxSeq + 1).padStart(3, '0');
  const prefix = (projectCode || 'PRJ').replace(/\s+/g, '');
  return `RD-${prefix}-${seqStr}`;
}

export function createNewReviewDossier(params: {
  id: string;
  caseNumber: string;
  projectId: string;
  projectTitle: string;
  workOrder: CostControlWorkOrder;
  itemId?: string;
  topicTitle?: string;
  contractOrAmendmentRef?: string;
  contractorName?: string;
  responsibleName?: string;
  createdDate: string;
  periodStart?: string;
  periodEnd?: string;
  periodLabel: string;
  description: string;
  actor?: string;
}): WorkOrderReviewDossier {
  const now = new Date().toISOString();
  const unit = params.workOrder.unit || 'عدد';
  const unitRate = Number(params.workOrder.unitCost) || 0;
  const linkedItemIds = Array.from(
    new Set([
      ...(params.itemId ? [params.itemId] : []),
      ...getEffectiveWorkOrderItemIds(params.workOrder),
    ])
  );
  const linkedStageIds = Array.from(
    new Set([
      ...(params.workOrder.linkedStageIds ?? []),
      ...(params.workOrder.linkedStageId ? [params.workOrder.linkedStageId] : []),
    ])
  );
  const linkedDocumentIds = Array.from(
    new Set([
      ...(params.workOrder.linkedDocumentIds ?? []),
      ...(params.workOrder.linkedDocumentId ? [params.workOrder.linkedDocumentId] : []),
      ...(params.workOrder.linkedMinuteDocId ? [params.workOrder.linkedMinuteDocId] : []),
    ])
  );

  return {
    id: params.id,
    caseNumber: params.caseNumber,
    projectId: params.projectId,
    projectTitle: params.projectTitle,
    workOrderId: params.workOrder.id,
    workOrderNumber:
      params.workOrder.letterNumber || params.workOrder.internalNumber || params.workOrder.id,
    itemId: params.itemId || params.workOrder.itemId || undefined,
    topicTitle: params.topicTitle || undefined,
    contractOrAmendmentRef: params.contractOrAmendmentRef || undefined,
    contractorName: params.contractorName || params.workOrder.executorName || '',
    responsibleName: params.responsibleName || params.workOrder.responsibleName || '',
    createdDate: params.createdDate,
    periodStart: params.periodStart,
    periodEnd: params.periodEnd,
    periodLabel: params.periodLabel,
    description: params.description,
    currentStage: 1,
    status: 'پیش‌نویس',
    documents: [],
    linkedStageIds,
    linkedItemIds,
    linkedDocumentIds,
    linkedStatementIds: [],
    linkedExecutionReportIds: [],
    technical: {
      reportedQuantity: 0,
      unit,
      reviewedQuantity: 0,
      acceptedQuantity: 0,
      rejectedQuantity: 0,
      unitRate,
      computedReportedAmount: 0,
      computedReviewedAmount: 0,
      computedAcceptedAmount: 0,
      technicalOpinion: '',
    },
    financial: {
      expenseDocsAmount: 0,
      reportedWorkAmount: 0,
      reviewedWorkAmount: 0,
      submittedStatementAmount: 0,
      approvedStatementAmount: 0,
      confirmedPaidAmount: 0,
      technicalOfficeApproval: 'ثبت‌نشده',
      supervisorApproval: 'ثبت‌نشده',
      financeApproval: 'ثبت‌نشده',
      paymentOrderStatus: 'صادرنشده',
    },
    finalCheck: {
      documentsComplete: false,
      quantitiesAndAmountsReconciled: false,
      discrepanciesResolved: false,
      discrepancyNotes: '',
      finalTechnicalNote: '',
      financialReferralStatus: 'ارجاع‌نشده',
    },
    history: [
      {
        id: createReviewHistoryId(),
        timestamp: now,
        actor: params.actor,
        action: 'تشکیل پرونده',
        toStage: 1,
        toStatus: 'پیش‌نویس',
        summary: `پرونده ${params.caseNumber} برای دستورکار ${params.workOrder.letterNumber || params.workOrder.internalNumber || ''} تشکیل شد.`,
      },
    ],
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Computes total expense documents amount strictly from unique 'فاکتور' & 'سند هزینه' documents.
 * Never merges with execution work amounts, statements, or payments.
 */
export function computeReviewDossierExpenseDocsTotal(
  documents: ReviewDossierDocument[]
): number {
  const seenIds = new Set<string>();
  let total = 0;
  for (const doc of documents) {
    if (!doc || !doc.id || seenIds.has(doc.id)) continue;
    seenIds.add(doc.id);
    if (doc.kind === 'فاکتور' || doc.kind === 'سند هزینه') {
      const amt = Number(doc.amount);
      if (Number.isFinite(amt) && amt >= 0) total += amt;
    }
  }
  return total;
}

/**
 * Computes total reported execution documents amount strictly from unique 'گزارش انجام کار' docs.
 */
export function computeReviewDossierReportedDocsTotal(
  documents: ReviewDossierDocument[]
): { totalQuantity: number; totalAmount: number; count: number } {
  const seenIds = new Set<string>();
  let totalQuantity = 0;
  let totalAmount = 0;
  let count = 0;
  for (const doc of documents) {
    if (!doc || !doc.id || seenIds.has(doc.id)) continue;
    seenIds.add(doc.id);
    if (doc.kind === 'گزارش انجام کار') {
      count++;
      if (Number.isFinite(Number(doc.quantity))) totalQuantity += Number(doc.quantity);
      if (Number.isFinite(Number(doc.amount))) totalAmount += Number(doc.amount);
    }
  }
  return { totalQuantity, totalAmount, count };
}

/**
 * Detects exact or probable duplicate documents within a review dossier.
 * Never auto-deletes any document — returns warnings so the user decides.
 */
export function detectDuplicateReviewDocuments(
  existingDocs: ReviewDossierDocument[],
  candidate: {
    id?: string;
    sourceRefType?: ReviewDossierDocument['sourceRefType'];
    sourceRefId?: string;
    documentNumber?: string;
    documentDate: string;
    amount?: number;
    title: string;
    kind: ReviewDossierDocument['kind'];
  }
): ReviewDossierDuplicateHit[] {
  const hits: ReviewDossierDuplicateHit[] = [];
  const candNum = normalizeLetterKey(candidate.documentNumber || '');
  const candTitle = normalizeDocTitleKey(candidate.title);
  const candAmt =
    candidate.amount !== undefined && Number.isFinite(Number(candidate.amount))
      ? Number(candidate.amount)
      : null;

  for (const doc of existingDocs) {
    if (candidate.id && doc.id === candidate.id) continue;

    // 1. Exact reference duplicate (already linked record ID)
    if (
      candidate.sourceRefId &&
      doc.sourceRefId &&
      candidate.sourceRefId === doc.sourceRefId &&
      (!candidate.sourceRefType || !doc.sourceRefType || candidate.sourceRefType === doc.sourceRefType)
    ) {
      hits.push({
        candidateKey: `${candidate.sourceRefType || 'ref'}:${candidate.sourceRefId}`,
        existingDocId: doc.id,
        existingTitle: doc.title,
        existingNumber: doc.documentNumber,
        existingDate: doc.documentDate,
        existingAmount: doc.amount,
        reason: 'این سند با همین شناسه مرجع قبلاً به همین پرونده متصل شده است.',
        severity: 'exact',
      });
      continue;
    }

    const docNum = normalizeLetterKey(doc.documentNumber || '');
    const docAmt =
      doc.amount !== undefined && Number.isFinite(Number(doc.amount)) ? Number(doc.amount) : null;

    // 2. Same normalized document number + same kind
    if (candNum && docNum && candNum === docNum && candidate.kind === doc.kind) {
      hits.push({
        candidateKey: `${candNum}:${doc.kind}`,
        existingDocId: doc.id,
        existingTitle: doc.title,
        existingNumber: doc.documentNumber,
        existingDate: doc.documentDate,
        existingAmount: doc.amount,
        reason: 'شماره سند و نوع مدرک با سند ثبت‌شده قبلی یکسان است.',
        severity: doc.documentDate === candidate.documentDate ? 'exact' : 'probable',
      });
      continue;
    }

    // 3. Same date + same positive amount + same kind
    if (
      candAmt !== null &&
      candAmt > 0 &&
      docAmt !== null &&
      Math.abs(candAmt - docAmt) < 0.01 &&
      doc.documentDate === candidate.documentDate &&
      doc.kind === candidate.kind
    ) {
      hits.push({
        candidateKey: `${doc.documentDate}:${candAmt}:${doc.kind}`,
        existingDocId: doc.id,
        existingTitle: doc.title,
        existingNumber: doc.documentNumber,
        existingDate: doc.documentDate,
        existingAmount: doc.amount,
        reason: 'تاریخ، مبلغ و نوع مدرک با سند ثبت‌شده قبلی کاملاً مشابه است.',
        severity: 'probable',
      });
      continue;
    }

    // 4. Same normalized title + same date + same kind
    if (
      candTitle &&
      candTitle.length >= 6 &&
      candTitle === normalizeDocTitleKey(doc.title) &&
      doc.documentDate === candidate.documentDate &&
      doc.kind === candidate.kind
    ) {
      hits.push({
        candidateKey: `${candTitle}:${doc.documentDate}`,
        existingDocId: doc.id,
        existingTitle: doc.title,
        existingNumber: doc.documentNumber,
        existingDate: doc.documentDate,
        existingAmount: doc.amount,
        reason: 'عنوان، نوع و تاریخ مدرک مشابه سند قبلی است.',
        severity: 'probable',
      });
    }
  }

  return hits;
}

/**
 * Validates multi-topic allocations on a single review dossier document (sum <= 100% and <= totalAmount).
 */
export function validateReviewDocumentTopicAllocations(
  allocations: WorkOrderTopicAllocation[] | undefined,
  totalAmount?: number
): { valid: boolean; error?: string; totalPercent: number; totalAllocatedAmount: number } {
  if (!allocations || allocations.length === 0) {
    return { valid: true, totalPercent: 0, totalAllocatedAmount: 0 };
  }
  const baseTotal = Number(totalAmount) || 0;
  return validateTopicAllocations(baseTotal > 0 ? baseTotal : 0, allocations);
}

/**
 * Recomputes derived monetary totals inside Technical Control without overwriting Financial fields.
 */
export function recomputeTechnicalControlAmounts(
  tech: WorkOrderReviewDossier['technical']
): WorkOrderReviewDossier['technical'] {
  const rate = Number(tech.unitRate) || 0;
  const reportedQty = Number(tech.reportedQuantity) || 0;
  const reviewedQty = Number(tech.reviewedQuantity) || 0;
  const acceptedQty = Number(tech.acceptedQuantity) || 0;
  const rejectedQty = Number(tech.rejectedQuantity) || 0;
  return {
    ...tech,
    computedReportedAmount: reportedQty * rate,
    computedReviewedAmount: reviewedQty * rate,
    computedAcceptedAmount: acceptedQty * rate,
    computedRejectedAmount: rejectedQty * rate,
  };
}

/**
 * Pure helper that synchronizes separated financial amounts from dossier documents,
 * technical control, and (optionally) linked real execution reports WITHOUT manual re-typing.
 * Never overwrites statement/payment amounts that belong to the authoritative Financial Engine.
 */
export function syncFinancialsFromTechnicalAndDocs(
  dossier: WorkOrderReviewDossier
): WorkOrderReviewDossier {
  const expTotal = computeReviewDossierExpenseDocsTotal(dossier.documents);
  const repSummary = computeReviewDossierReportedDocsTotal(dossier.documents);
  const tech = recomputeTechnicalControlAmounts(dossier.technical);
  return {
    ...dossier,
    technical: tech,
    financial: {
      ...dossier.financial,
      expenseDocsAmount: expTotal > 0 ? expTotal : dossier.financial.expenseDocsAmount,
      reportedWorkAmount:
        tech.computedReportedAmount > 0
          ? tech.computedReportedAmount
          : repSummary.totalAmount > 0
            ? repSummary.totalAmount
            : dossier.financial.reportedWorkAmount,
      reviewedWorkAmount:
        tech.computedReviewedAmount > 0
          ? tech.computedReviewedAmount
          : dossier.financial.reviewedWorkAmount,
      // Only set explicit acceptedWorkAmount when > 0, or preserve existing explicit value.
      // Avoid stamping an accidental explicit 0 when computedAcceptedAmount is 0.
      acceptedWorkAmount:
        tech.computedAcceptedAmount > 0
          ? tech.computedAcceptedAmount
          : dossier.financial.acceptedWorkAmount,
    },
  };
}

/**
 * Returns a dossier from any stage to an earlier stage with a mandatory reason.
 * Preserves ALL documents, financial/technical inputs, and full audit history.
 */
export function returnReviewDossierToStage(
  dossier: WorkOrderReviewDossier,
  targetStage: ReviewDossierStage,
  reason: string,
  actor?: string
): { ok: boolean; error?: string; dossier: WorkOrderReviewDossier } {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    return {
      ok: false,
      error: 'ثبت دلیل برگشت پرونده الزامی است.',
      dossier,
    };
  }
  if (dossier.status === 'نهایی‌شده' || dossier.status === 'بسته‌شده') {
    return {
      ok: false,
      error: 'پرونده نهایی‌شده را نمی‌توان مستقیم برگشت داد؛ ابتدا اصلاحیه کنترل‌شده باز کنید.',
      dossier,
    };
  }
  if (targetStage >= dossier.currentStage) {
    return {
      ok: false,
      error: 'مرحله مقصد برگشت باید پیش از مرحله فعلی پرونده باشد.',
      dossier,
    };
  }
  const now = new Date().toISOString();
  const entry: ReviewDossierHistoryEntry = {
    id: createReviewHistoryId(),
    timestamp: now,
    actor,
    action: `برگشت از مرحله ${toPersianDigits(dossier.currentStage)} به مرحله ${toPersianDigits(targetStage)}`,
    fromStage: dossier.currentStage,
    toStage: targetStage,
    fromStatus: dossier.status,
    toStatus: 'برگشت برای اصلاح',
    reason: cleanReason,
    summary: cleanReason,
  };
  return {
    ok: true,
    dossier: {
      ...dossier,
      currentStage: targetStage,
      status: 'برگشت برای اصلاح',
      history: [entry, ...dossier.history],
      updatedAt: now,
    },
  };
}

export interface ReviewDossierFinalizationContext {
  projectStatements?: ProgressStatement[];
  projectPayments?: PaymentRecord[];
  executionReports?: WorkOrderExecutionReport[];
}

export interface ReviewDossierFinalizationCheck {
  canFinalize: boolean;
  blockers: string[];
  warnings: string[];
  checklist: Array<{
    key: string;
    label: string;
    ok: boolean;
    detail: string;
  }>;
}

/**
 * Evaluates whether a review dossier is eligible for explicit finalization and transfer
 * to the Project General Ledger. Enforces strict reconciliation between documents,
 * technical control, separated financial amounts, and real linked statements/payments.
 * Confirmed payment = 0 is ALWAYS permitted!
 */
export function evaluateReviewDossierFinalization(
  dossier: WorkOrderReviewDossier,
  context?: ReviewDossierFinalizationContext
): ReviewDossierFinalizationCheck {
  const headerOk = Boolean(
    dossier.projectId &&
      dossier.workOrderId &&
      dossier.createdDate &&
      dossier.periodLabel.trim() &&
      dossier.description.trim() &&
      dossier.responsibleName.trim()
  );

  const docsOk = dossier.documents.length > 0;

  let docAllocOk = true;
  let docAllocDetail = 'همه تخصیص‌های موضوعی معتبر است (حداکثر ۱۰۰٪).';
  for (const doc of dossier.documents) {
    if (doc.topicAllocations && doc.topicAllocations.length > 0) {
      const v = validateReviewDocumentTopicAllocations(doc.topicAllocations, doc.amount);
      if (!v.valid) {
        docAllocOk = false;
        docAllocDetail = `سند «${doc.title}»: ${v.error}`;
        break;
      }
    }
  }

  const reported = Number(dossier.technical.reportedQuantity) || 0;
  const accepted = Number(dossier.technical.acceptedQuantity) || 0;
  const rejected = Number(dossier.technical.rejectedQuantity) || 0;
  const reviewed = Number(dossier.technical.reviewedQuantity) || 0;
  const unitRate = Number(dossier.technical.unitRate) || 0;
  const qtyBalanceOk =
    reported >= 0 &&
    accepted >= 0 &&
    rejected >= 0 &&
    reviewed >= 0 &&
    accepted + rejected <= reviewed + 1e-6;
  const rateOk = reviewed > 0 || accepted > 0 ? unitRate > 0 : unitRate >= 0;
  const techOk = Boolean(
    dossier.technical.unit.trim() &&
      dossier.technical.technicalOpinion.trim() &&
      qtyBalanceOk &&
      rateOk
  );

  const recomputedTech = recomputeTechnicalControlAmounts(dossier.technical);
  const expectedExpenseDocsTotal = computeReviewDossierExpenseDocsTotal(dossier.documents);
  const finExpense = Number(dossier.financial.expenseDocsAmount) || 0;
  const finReported = Number(dossier.financial.reportedWorkAmount) || 0;
  const finReviewed = Number(dossier.financial.reviewedWorkAmount) || 0;
  const hasExplicitAcceptedField =
    dossier.financial.acceptedWorkAmount !== undefined &&
    Number.isFinite(Number(dossier.financial.acceptedWorkAmount));
  const finAccepted = hasExplicitAcceptedField ? Number(dossier.financial.acceptedWorkAmount) : null;
  const finSubmitted = Number(dossier.financial.submittedStatementAmount) || 0;
  const finApproved = Number(dossier.financial.approvedStatementAmount) || 0;
  const finPaid = Number(dossier.financial.confirmedPaidAmount) || 0;

  const nonNegativeOk =
    finExpense >= 0 &&
    finReported >= 0 &&
    finReviewed >= 0 &&
    (finAccepted === null || finAccepted >= 0) &&
    finSubmitted >= 0 &&
    finApproved >= 0 &&
    finPaid >= 0;

  const mismatchReasons: string[] = [];
  if (expectedExpenseDocsTotal > 0 && Math.abs(finExpense - expectedExpenseDocsTotal) >= 1) {
    mismatchReasons.push(
      `مبلغ اسناد هزینه (${formatRialFaSigned(finExpense)}) با جمع فاکتورها و اسناد هزینه ثبت‌شده (${formatRialFaSigned(expectedExpenseDocsTotal)}) مطابقت ندارد.`
    );
  }
  if (recomputedTech.computedReportedAmount > 0 && Math.abs(finReported - recomputedTech.computedReportedAmount) >= 1) {
    mismatchReasons.push(
      `کارکرد گزارش‌شده در بخش مالی (${formatRialFaSigned(finReported)}) با مقدار محاسبه‌شده کنترل فنی (${formatRialFaSigned(recomputedTech.computedReportedAmount)}) مطابقت ندارد.`
    );
  }
  if (recomputedTech.computedReviewedAmount > 0 && Math.abs(finReviewed - recomputedTech.computedReviewedAmount) >= 1) {
    mismatchReasons.push(
      `کارکرد بررسی‌شده در بخش مالی (${formatRialFaSigned(finReviewed)}) با مقدار محاسبه‌شده کنترل فنی (${formatRialFaSigned(recomputedTech.computedReviewedAmount)}) مطابقت ندارد.`
    );
  }
  if (
    hasExplicitAcceptedField &&
    recomputedTech.computedAcceptedAmount > 0 &&
    Math.abs((finAccepted ?? 0) - recomputedTech.computedAcceptedAmount) >= 1
  ) {
    mismatchReasons.push(
      `کارکرد قابل‌قبول در بخش مالی (${formatRialFaSigned(finAccepted ?? 0)}) با مقدار محاسبه‌شده کنترل فنی (${formatRialFaSigned(recomputedTech.computedAcceptedAmount)}) مطابقت ندارد.`
    );
  }

  const discrepancies =
    context?.projectStatements && context.projectStatements.length > 0
      ? computeReviewDossierFinancialDiscrepancies(
          dossier,
          context.projectStatements,
          context.projectPayments ?? []
        )
      : [];
  for (const disc of discrepancies) {
    mismatchReasons.push(disc.message);
  }

  const financialOk = nonNegativeOk && mismatchReasons.length === 0;

  // Transparent warning (never hides missing real execution reports!)
  const warnings: string[] = [];
  const hasLinkedRealExecReport =
    (dossier.linkedExecutionReportIds ?? []).length > 0 ||
    dossier.documents.some(
      (doc) => doc.kind === 'گزارش انجام کار' && doc.sourceRefType === 'execution-report' && Boolean(doc.sourceRefId)
    );
  if ((accepted > 0 || reviewed > 0 || reported > 0) && !hasLinkedRealExecReport) {
    warnings.push(
      'مقدار فنی کارکرد در پرونده رسیدگی وارد شده، اما هیچ گزارش اجرای واقعی از دفتر گزارش‌های دستورکار به این پرونده متصل نیست. سند هزینه هرگز جایگزین گزارش انجام کار نمی‌شود.'
    );
  }
  if (expectedExpenseDocsTotal > 0 && !hasLinkedRealExecReport && accepted === 0 && reviewed === 0) {
    warnings.push(
      'فقط فاکتور/سند هزینه ثبت شده و گزارش اجرای واقعی متصل نیست؛ پیشرفت تأییدشده دستورکار بدون گزارش واقعی تأیید فنی افزایش نمی‌یابد.'
    );
  }
  if (context?.executionReports && hasLinkedRealExecReport) {
    const linkedSet = new Set(dossier.linkedExecutionReportIds ?? []);
    const matchedApproved = context.executionReports.some(
      (r) => r.projectId === dossier.projectId && r.workOrderId === dossier.workOrderId && linkedSet.has(r.id) && r.status === 'تأیید فنی'
    );
    if (accepted > 0 && !matchedApproved) {
      warnings.push(
        'مقدار قابل‌قبول در پرونده رسیدگی ثبت شده، اما گزارش اجرای واقعی متصل هنوز وضعیت «تأیید فنی» نگرفته است.'
      );
    }
  }

  const finalCheckOk = Boolean(
    dossier.finalCheck.documentsComplete &&
      dossier.finalCheck.quantitiesAndAmountsReconciled &&
      dossier.finalCheck.discrepanciesResolved
  );

  const stageOk = dossier.currentStage >= 6;
  const statusNotStopped = dossier.status !== 'متوقف';

  const checklist = [
    {
      key: 'header',
      label: 'تکمیل مشخصات پایه پرونده (دوره، شرح، مسئول پیگیری)',
      ok: headerOk,
      detail: headerOk ? 'مشخصات پایه کامل است.' : 'فیلدهای دوره رسیدگی، شرح یا مسئول پیگیری ناقص است.',
    },
    {
      key: 'docs',
      label: 'ثبت حداقل یک گزارش کار یا سند پشتیبان',
      ok: docsOk,
      detail: docsOk
        ? `${toPersianDigits(dossier.documents.length)} سند/گزارش متصل شده است.`
        : 'هیچ گزارش کار یا سند پشتیبانی به پرونده متصل نشده است.',
    },
    {
      key: 'allocations',
      label: 'اعتبار تخصیص موضوعی اسناد (حداکثر ۱۰۰٪ بدون دوباره‌شماری)',
      ok: docAllocOk,
      detail: docAllocDetail,
    },
    {
      key: 'technical',
      label: 'تکمیل کنترل فنی کارکرد، نرخ واحد و نظر فنی',
      ok: techOk,
      detail: techOk
        ? `واحد «${dossier.technical.unit}» — قابل قبول: ${toPersianDigits(accepted)} / مردود: ${toPersianDigits(rejected)}`
        : !qtyBalanceOk
          ? 'جمع مقدار قابل قبول و مردود از مقدار بررسی‌شده بیشتر است.'
          : !rateOk
            ? 'با وجود مقدار بررسی‌شده یا قابل‌قبول، نرخ واحد باید بزرگ‌تر از صفر باشد.'
            : 'واحد اندازه‌گیری یا نظر فنی مرحله ۴ تکمیل نشده است.',
    },
    {
      key: 'financial',
      label: 'تطبیق ارقام مالی تفکیک‌شده با اسناد هزینه، کنترل فنی و دفتر مالی',
      ok: financialOk,
      detail: financialOk
        ? 'ارقام مالی معتبر و با اسناد هزینه و کنترل فنی منطبق است.'
        : !nonNegativeOk
          ? 'مقادیر مالی نباید منفی باشند.'
          : mismatchReasons.join(' | '),
    },
    {
      key: 'finalCheck',
      label: 'تأیید چک‌لیست کنترل نهایی مرحله ۶ (تکمیل مدارک، تطبیق، رفع مغایرت)',
      ok: finalCheckOk,
      detail: finalCheckOk
        ? 'کنترل نهایی تکمیل شده است.'
        : 'هر سه گزینه کنترل نهایی مرحله ۶ باید تأیید شوند.',
    },
    {
      key: 'stage',
      label: 'قرار داشتن در مرحله ۶ یا ۷ و نبود توقف پرونده',
      ok: stageOk && statusNotStopped,
      detail: !statusNotStopped
        ? 'پرونده در وضعیت «متوقف» است.'
        : stageOk
          ? `مرحله فعلی: ${toPersianDigits(dossier.currentStage)}`
          : `پرونده در مرحله ${toPersianDigits(dossier.currentStage)} است؛ باید به مرحله ۶ برسد.`,
    },
  ];

  const blockers = checklist.filter((c) => !c.ok).map((c) => c.detail);
  return {
    canFinalize: blockers.length === 0,
    blockers,
    warnings,
    checklist,
  };
}

/**
 * Explicitly finalizes a complete dossier and creates an IDEMPOTENT ledger transfer snapshot.
 * Calling this repeatedly on an already-finalized revision NEVER duplicates or double-counts!
 */
export function finalizeReviewDossier(
  dossier: WorkOrderReviewDossier,
  actor?: string,
  context?: ReviewDossierFinalizationContext
): {
  ok: boolean;
  alreadyFinalized?: boolean;
  error?: string;
  blockers?: string[];
  warnings?: string[];
  dossier: WorkOrderReviewDossier;
} {
  // Idempotency guard: if already finalized on current revision and not reopened for amendment
  if (
    (dossier.status === 'نهایی‌شده' || dossier.status === 'بسته‌شده') &&
    dossier.ledgerTransfer &&
    dossier.ledgerTransfer.revision === dossier.revision &&
    !dossier.isAmendmentOpen
  ) {
    return {
      ok: true,
      alreadyFinalized: true,
      dossier,
    };
  }

  const check = evaluateReviewDossierFinalization(dossier, context);
  if (!check.canFinalize) {
    return {
      ok: false,
      error: 'پرونده ناقص است یا مغایرت مالی/فنی دارد و شرایط لازم برای نهایی‌سازی و انتقال به دفتر کل را ندارد.',
      blockers: check.blockers,
      warnings: check.warnings,
      dossier,
    };
  }

  const now = new Date().toISOString();
  const transferId = `ledger_tx_${dossier.id}_r${dossier.revision}`;
  // Preserve every prior transfer snapshot safely (never overwrite/drop prior transferId)
  const existingPriorIds = new Set((dossier.previousTransfers ?? []).map((t) => t.transferId));
  const preservedPreviousTransfers: ReviewDossierLedgerTransfer[] = [...(dossier.previousTransfers ?? [])];
  if (dossier.ledgerTransfer && dossier.ledgerTransfer.transferId !== transferId && !existingPriorIds.has(dossier.ledgerTransfer.transferId)) {
    preservedPreviousTransfers.unshift(dossier.ledgerTransfer);
  }

  const recomputedTech = recomputeTechnicalControlAmounts(dossier.technical);
  const resolvedAcceptedWorkAmount =
    dossier.financial.acceptedWorkAmount !== undefined && Number.isFinite(Number(dossier.financial.acceptedWorkAmount))
      ? Number(dossier.financial.acceptedWorkAmount)
      : recomputedTech.computedAcceptedAmount;

  const snapshot: ReviewDossierLedgerTransfer = {
    transferId,
    revision: dossier.revision,
    transferredAt: now,
    transferredBy: actor,
    reviewedQuantity: Number(dossier.technical.reviewedQuantity) || 0,
    acceptedQuantity: Number(dossier.technical.acceptedQuantity) || 0,
    rejectedQuantity: Number(dossier.technical.rejectedQuantity) || 0,
    unit: dossier.technical.unit,
    expenseDocsAmount: Number(dossier.financial.expenseDocsAmount) || 0,
    reportedWorkAmount: Number(dossier.financial.reportedWorkAmount) || 0,
    reviewedWorkAmount: Number(dossier.financial.reviewedWorkAmount) || 0,
    acceptedWorkAmount: resolvedAcceptedWorkAmount,
    submittedStatementAmount: Number(dossier.financial.submittedStatementAmount) || 0,
    approvedStatementAmount: Number(dossier.financial.approvedStatementAmount) || 0,
    confirmedPaidAmount: Number(dossier.financial.confirmedPaidAmount) || 0,
  };

  const entry: ReviewDossierHistoryEntry = {
    id: createReviewHistoryId(),
    timestamp: now,
    actor,
    action: dossier.isAmendmentOpen
      ? `نهایی‌سازی مجدد اصلاحیه (نسخه ${toPersianDigits(dossier.revision)})`
      : 'نهایی‌سازی و انتقال به دفتر کل',
    fromStage: dossier.currentStage,
    toStage: 7,
    fromStatus: dossier.status,
    toStatus: 'نهایی‌شده',
    summary: `اطلاعات پرونده ${dossier.caseNumber} با شناسه انتقال ${transferId} در دفتر کل ثبت شد (کارکرد قابل‌قبول: ${formatRialFaSigned(resolvedAcceptedWorkAmount)}).`,
    isAmendment: Boolean(dossier.isAmendmentOpen),
  };

  return {
    ok: true,
    alreadyFinalized: false,
    warnings: check.warnings,
    dossier: {
      ...dossier,
      currentStage: 7,
      status: 'نهایی‌شده',
      isAmendmentOpen: false,
      ledgerTransfer: snapshot,
      previousTransfers: preservedPreviousTransfers.length > 0 ? preservedPreviousTransfers : dossier.previousTransfers,
      history: [entry, ...dossier.history],
      updatedAt: now,
    },
  };
}

/**
 * Opens a controlled amendment on a finalized dossier while preserving the previous ledger transfer
 * snapshot and full audit trail (never deletes or overwrites prior history).
 */
export function openReviewDossierAmendment(
  dossier: WorkOrderReviewDossier,
  reason: string,
  actor?: string
): { ok: boolean; error?: string; dossier: WorkOrderReviewDossier } {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    return { ok: false, error: 'ثبت دلیل اصلاحیه پرونده نهایی‌شده الزامی است.', dossier };
  }
  if (dossier.status !== 'نهایی‌شده' && dossier.status !== 'بسته‌شده') {
    return { ok: false, error: 'اصلاحیه فقط برای پرونده‌های نهایی‌شده یا بسته‌شده تعریف می‌شود.', dossier };
  }
  const now = new Date().toISOString();
  const nextRevision = (dossier.revision || 1) + 1;
  const seenTransferIds = new Set<string>();
  const previousTransfers: ReviewDossierLedgerTransfer[] = [];
  for (const tx of [
    ...(dossier.ledgerTransfer ? [dossier.ledgerTransfer] : []),
    ...(dossier.previousTransfers ?? []),
  ]) {
    if (!tx || !tx.transferId || seenTransferIds.has(tx.transferId)) continue;
    seenTransferIds.add(tx.transferId);
    previousTransfers.push(tx);
  }
  const entry: ReviewDossierHistoryEntry = {
    id: createReviewHistoryId(),
    timestamp: now,
    actor,
    action: `باز کردن اصلاحیه کنترل‌شده (نسخه ${toPersianDigits(nextRevision)})`,
    fromStage: dossier.currentStage,
    toStage: 6,
    fromStatus: dossier.status,
    toStatus: 'در حال رسیدگی',
    reason: cleanReason,
    summary: `اصلاحیه جدید با حفظ کامل سابقه انتقال نسخه ${toPersianDigits(dossier.revision || 1)} ایجاد شد: ${cleanReason}`,
    isAmendment: true,
  };

  return {
    ok: true,
    dossier: {
      ...dossier,
      revision: nextRevision,
      isAmendmentOpen: true,
      currentStage: 6,
      status: 'در حال رسیدگی',
      previousTransfers,
      history: [entry, ...dossier.history],
      updatedAt: now,
    },
  };
}

function getJalaliYearMonth(isoDate: string): { jy: number; jm: number } | null {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const jStr = formatJalaliDate(`${m[1]}-${m[2]}-${m[3]}`);
  const norm = jStr
    .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e\ufeff\s]/g, '')
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
  const jm = norm.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!jm) return null;
  return { jy: Number(jm[1]), jm: Number(jm[2]) };
}

/**
 * Computes the Project General Ledger STRICTLY from finalized & eligible dossiers
 * stored in the single source of truth (`ledger.reviewDossiers`).
 * Idempotent by `dossier.id` — repeated reads or re-finalizations NEVER double-count.
 */
export function computeProjectReviewLedgerRows(
  projectId: string,
  dossiers: WorkOrderReviewDossier[] = [],
  filter: ReviewLedgerFilter = { preset: 'all' },
  refs?: {
    items?: CostControlItem[];
    workOrders?: CostControlWorkOrder[];
  }
): ComputedProjectReviewLedgerSummary {
  const itemById = new Map<string, CostControlItem>();
  for (const it of refs?.items ?? []) {
    if (it && it.id) itemById.set(it.id, it);
  }
  const woById = new Map<string, CostControlWorkOrder>();
  for (const w of refs?.workOrders ?? []) {
    if (w && w.id) woById.set(w.id, w);
  }

  const resolveLedgerTopicTitle = (d: WorkOrderReviewDossier): string => {
    const directTitle = String(d.topicTitle || '').trim();
    const candidateIds: string[] = [];
    if (d.itemId && d.itemId.trim()) candidateIds.push(d.itemId.trim());
    for (const id of d.linkedItemIds ?? []) {
      if (id && id.trim()) candidateIds.push(id.trim());
    }
    const parentWo = woById.get(d.workOrderId);
    if (parentWo) {
      for (const id of getEffectiveWorkOrderItemIds(parentWo)) {
        if (id && id.trim()) candidateIds.push(id.trim());
      }
    }
    for (const id of candidateIds) {
      const found = itemById.get(id);
      if (found && found.title.trim()) return found.title.trim();
    }
    return directTitle || 'بدون موضوع مشخص';
  };

  const byDossierId = new Map<string, WorkOrderReviewDossier>();
  for (const d of dossiers) {
    if (!d || d.projectId !== projectId || !d.id) continue;
    // STRICT eligibility: ONLY finalized/closed dossiers with an explicit ledgerTransfer snapshot
    if (d.status !== 'نهایی‌شده' && d.status !== 'بسته‌شده') continue;
    if (!d.ledgerTransfer) continue;
    const prev = byDossierId.get(d.id);
    if (!prev || (d.revision || 0) >= (prev.revision || 0)) {
      byDossierId.set(d.id, d);
    }
  }

  const allRows: ProjectReviewLedgerRow[] = [];
  for (const d of byDossierId.values()) {
    const tx = d.ledgerTransfer!;
    const finalizedDate = tx.transferredAt.slice(0, 10);
    allRows.push({
      dossierId: d.id,
      transferId: tx.transferId,
      revision: tx.revision,
      caseNumber: d.caseNumber,
      workOrderId: d.workOrderId,
      workOrderNumber: d.workOrderNumber,
      topicTitle: resolveLedgerTopicTitle(d),
      contractorName: d.contractorName || '—',
      periodLabel: d.periodLabel || '—',
      periodStart: d.periodStart,
      periodEnd: d.periodEnd,
      reviewedQuantity: tx.reviewedQuantity,
      acceptedQuantity: tx.acceptedQuantity,
      rejectedQuantity: tx.rejectedQuantity,
      unit: tx.unit || 'عدد',
      expenseDocsAmount: tx.expenseDocsAmount,
      reportedWorkAmount: tx.reportedWorkAmount,
      reviewedWorkAmount: tx.reviewedWorkAmount,
      acceptedWorkAmount: tx.acceptedWorkAmount ?? 0,
      submittedStatementAmount: tx.submittedStatementAmount,
      approvedStatementAmount: tx.approvedStatementAmount,
      confirmedPaidAmount: tx.confirmedPaidAmount,
      finalizedDate,
      status: d.status,
      paymentOrderStatus: d.financial.paymentOrderStatus,
      technicalOfficeApproval: d.financial.technicalOfficeApproval,
      supervisorApproval: d.financial.supervisorApproval,
      financeApproval: d.financial.financeApproval,
    });
  }

  const queryNorm = normalizeLetterKey(filter.searchQuery || '');
  const filtered = allRows.filter((row) => {
    if (filter.workOrderId && row.workOrderId !== filter.workOrderId) return false;
    if (queryNorm) {
      const hay = normalizeLetterKey(
        `${row.caseNumber} ${row.workOrderNumber} ${row.topicTitle} ${row.contractorName} ${row.periodLabel}`
      );
      if (!hay.includes(queryNorm)) return false;
    }

    const refIso = row.periodEnd || row.periodStart || row.finalizedDate;
    if (filter.preset === 'custom') {
      if (filter.fromDate && refIso < filter.fromDate) return false;
      if (filter.toDate && refIso > filter.toDate) return false;
      return true;
    }
    if (filter.preset === 'all') return true;

    const jDate = getJalaliYearMonth(refIso);
    if (!jDate) return true;
    if (filter.jalaliYear && String(jDate.jy) !== String(filter.jalaliYear).trim()) {
      return false;
    }
    if (filter.preset === 'monthly' && filter.jalaliMonth) {
      return jDate.jm === filter.jalaliMonth;
    }
    if (filter.preset === 'quarterly' && filter.jalaliQuarter) {
      const q = Math.ceil(jDate.jm / 3);
      return q === filter.jalaliQuarter;
    }
    if (filter.preset === 'semi-annual' && filter.jalaliHalf) {
      const h = jDate.jm <= 6 ? 1 : 2;
      return h === filter.jalaliHalf;
    }
    return true;
  });

  filtered.sort((a, b) => (b.finalizedDate || '').localeCompare(a.finalizedDate || ''));

  let totalExpenseDocsAmount = 0;
  let totalReportedWorkAmount = 0;
  let totalReviewedWorkAmount = 0;
  let totalAcceptedWorkAmount = 0;
  let totalSubmittedStatementAmount = 0;
  let totalApprovedStatementAmount = 0;
  let totalConfirmedPaidAmount = 0;

  const unitMap = new Map<
    string,
    { unit: string; reviewedQuantity: number; acceptedQuantity: number; rejectedQuantity: number; count: number }
  >();

  for (const row of filtered) {
    totalExpenseDocsAmount += row.expenseDocsAmount;
    totalReportedWorkAmount += row.reportedWorkAmount;
    totalReviewedWorkAmount += row.reviewedWorkAmount;
    totalAcceptedWorkAmount += row.acceptedWorkAmount;
    totalSubmittedStatementAmount += row.submittedStatementAmount;
    totalApprovedStatementAmount += row.approvedStatementAmount;
    totalConfirmedPaidAmount += row.confirmedPaidAmount;

    const uKey = row.unit || 'عدد';
    const existing = unitMap.get(uKey) ?? {
      unit: uKey,
      reviewedQuantity: 0,
      acceptedQuantity: 0,
      rejectedQuantity: 0,
      count: 0,
    };
    existing.reviewedQuantity += row.reviewedQuantity;
    existing.acceptedQuantity += row.acceptedQuantity;
    existing.rejectedQuantity += row.rejectedQuantity;
    existing.count += 1;
    unitMap.set(uKey, existing);
  }

  return {
    projectId,
    rows: filtered,
    totalRows: filtered.length,
    totalExpenseDocsAmount,
    totalReportedWorkAmount,
    totalReviewedWorkAmount,
    totalAcceptedWorkAmount,
    totalSubmittedStatementAmount,
    totalApprovedStatementAmount,
    totalConfirmedPaidAmount,
    quantityByUnit: Array.from(unitMap.values()),
  };
}

/**
 * Pure formula-derived Work Order progress.
 * - Numerator: ONLY execution reports with `status === 'تأیید فنی'`.
 * - Draft ('ثبت اولیه گزارش اجرا'), pending ('در انتظار بررسی'), returned, and rejected NEVER count.
 * - Capped at 100%; any excess is exposed separately in `overageQuantity`.
 * - Returns `percentCapped: null` and `'غیرقابل محاسبه مقداری'` when initialQuantity <= 0 or unit is missing.
 * - Legacy manual `wo.executionProgress` is strictly ignored.
 */
export function computeWorkOrderApprovedProgress(
  wo: CostControlWorkOrder,
  executionReports: WorkOrderExecutionReport[] = []
): WorkOrderApprovedProgress {
  const initialQuantity = safeFiniteNumber(wo.quantity);
  const unit = String(wo.unit || '').trim();
  const seenReportIds = new Set<string>();
  const reports = executionReports.filter((r) => {
    if (!r || r.workOrderId !== wo.id || r.projectId !== wo.projectId) return false;
    if (r.id) {
      if (seenReportIds.has(r.id)) return false;
      seenReportIds.add(r.id);
    }
    return true;
  });

  let approvedQuantity = 0;
  let pendingQuantity = 0;
  let draftQuantity = 0;
  let returnedQuantity = 0;
  let rejectedQuantity = 0;
  let approvedReportsCount = 0;
  let pendingReportsCount = 0;
  let draftReportsCount = 0;

  for (const r of reports) {
    const qty = safeFiniteNumber(r.quantity);
    if (r.status === 'تأیید فنی') {
      approvedQuantity += qty;
      approvedReportsCount++;
    } else if (r.status === 'برگشت برای اصلاح') {
      returnedQuantity += qty;
    } else if (r.status === 'ردشده') {
      rejectedQuantity += qty;
    } else if (r.status === 'ثبت اولیه گزارش اجرا') {
      draftQuantity += qty;
      draftReportsCount++;
    } else {
      pendingQuantity += qty;
      pendingReportsCount++;
    }
  }

  const recordedQuantity = approvedQuantity + pendingQuantity + draftQuantity;
  const remainingQuantity = initialQuantity - approvedQuantity;
  const overageQuantity =
    initialQuantity > 0 && approvedQuantity > initialQuantity
      ? approvedQuantity - initialQuantity
      : 0;

  if (initialQuantity <= 0 || !unit) {
    return {
      initialQuantity,
      unit,
      approvedQuantity,
      pendingQuantity,
      draftQuantity,
      returnedQuantity,
      rejectedQuantity,
      recordedQuantity,
      remainingQuantity,
      overageQuantity,
      percentCapped: null,
      rawPercent: null,
      isCalculable: false,
      statusLabel: 'غیرقابل محاسبه مقداری',
      approvedReportsCount,
      pendingReportsCount,
      draftReportsCount,
    };
  }

  const rawPercent = (approvedQuantity / initialQuantity) * 100;
  const percentCapped = Math.max(0, Math.min(100, rawPercent));
  const statusLabel =
    overageQuantity > 0
      ? `تکمیل + مازاد (${toPersianDigits(overageQuantity.toLocaleString('fa-IR'))} ${unit})`
      : approvedQuantity <= 0
        ? '۰٪ (بدون کارکرد تأییدشده فنی)'
        : `${formatPercentFa(percentCapped, 1)}`;

  return {
    initialQuantity,
    unit,
    approvedQuantity,
    pendingQuantity,
    draftQuantity,
    returnedQuantity,
    rejectedQuantity,
    recordedQuantity,
    remainingQuantity,
    overageQuantity,
    percentCapped,
    rawPercent,
    isCalculable: true,
    statusLabel,
    approvedReportsCount,
    pendingReportsCount,
    draftReportsCount,
  };
}

/**
 * Reconciles a Work Order Review Dossier's financial figures against linked real
 * ProgressStatements and PaymentRecords computed by the authoritative Financial Engine
 * (`src/utils/financialLedger.ts`). Read-only: NEVER overwrites either source.
 */
export function computeReviewDossierFinancialDiscrepancies(
  dossier: WorkOrderReviewDossier,
  projectStatements: ProgressStatement[] = [],
  projectPayments: PaymentRecord[] = []
): ReviewDossierFinancialDiscrepancy[] {
  const linkedIds = new Set<string>(dossier.linkedStatementIds ?? []);
  for (const doc of dossier.documents ?? []) {
    if (doc.sourceRefType === 'progress-statement' && doc.sourceRefId) {
      linkedIds.add(doc.sourceRefId);
    }
  }
  if (linkedIds.size === 0) return [];

  const linkedStatements = projectStatements.filter(
    (st) => st.projectId === dossier.projectId && linkedIds.has(st.id)
  );
  if (linkedStatements.length === 0) return [];

  let ledgerSubmitted = 0;
  let ledgerApproved = 0;
  let ledgerConfirmedPaid = 0;

  for (const st of linkedStatements) {
    const entry = calculateStatementLedger(st, projectPayments);
    if (st.status !== 'متوقف') {
      ledgerSubmitted += Math.max(0, entry.netPayableAmount);
    }
    if (entry.isApprovedPayable) {
      ledgerApproved += Math.max(0, entry.netPayableAmount);
    }
    ledgerConfirmedPaid += Math.max(0, entry.confirmedPaidAmount);
  }

  const discrepancies: ReviewDossierFinancialDiscrepancy[] = [];
  const matchedIds = linkedStatements.map((s) => s.id);
  const comparisons: Array<{
    field: ReviewDossierFinancialDiscrepancy['field'];
    label: string;
    dossierAmount: number;
    ledgerAmount: number;
  }> = [
    {
      field: 'submittedStatementAmount',
      label: 'صورت‌وضعیت ارائه‌شده (خالص قابل پرداخت)',
      dossierAmount: Number(dossier.financial.submittedStatementAmount) || 0,
      ledgerAmount: ledgerSubmitted,
    },
    {
      field: 'approvedStatementAmount',
      label: 'صورت‌وضعیت تأییدشده',
      dossierAmount: Number(dossier.financial.approvedStatementAmount) || 0,
      ledgerAmount: ledgerApproved,
    },
    {
      field: 'confirmedPaidAmount',
      label: 'پرداخت قطعی با سند معتبر',
      dossierAmount: Number(dossier.financial.confirmedPaidAmount) || 0,
      ledgerAmount: ledgerConfirmedPaid,
    },
  ];

  for (const c of comparisons) {
    const diff = c.dossierAmount - c.ledgerAmount;
    if (Math.abs(diff) >= 1) {
      discrepancies.push({
        field: c.field,
        label: c.label,
        dossierAmount: c.dossierAmount,
        ledgerAmount: c.ledgerAmount,
        difference: diff,
        linkedStatementIds: matchedIds,
        message: `مغایرت در «${c.label}»: مقدار پرونده رسیدگی (${formatRialFaSigned(c.dossierAmount)}) با دفتر مالی اصلی (${formatRialFaSigned(c.ledgerAmount)}) به اندازه ${formatRialFaSigned(Math.abs(diff))} اختلاف دارد. هیچ‌کدام به‌صورت خودکار بازنویسی نشده‌اند.`,
      });
    }
  }

  return discrepancies;
}


