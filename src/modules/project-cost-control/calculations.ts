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
  CostControlWarning,
  CostControlWorkOrder,
  IntegratedFinancialBreakdown,
  ManagementInsightItem,
  ProjectCostControlLedger,
  WorkOrderExecutionReport,
  WorkOrderStatus,
  WorkOrderTopicAllocation,
} from './types';
import { toPersianDigits } from '../../utils/format';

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

// ==================== WORK ORDER EXECUTION REPORTS (PURE ENGINE) ====================

export function calculateExecutionReportAmount(quantity: number, unitCost: number): number {
  return safeFiniteNumber(quantity) * safeFiniteNumber(unitCost);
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

  if (hasAnyPercent && !hasAnyAmount && totalPercent > 100.001) {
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
  const reports = allReports
    .filter((r) => r && r.workOrderId === wo.id && r.projectId === wo.projectId)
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
  const projectWos = workOrders.filter((w) => w.projectId === projectId);
  const projectReports = executionReports.filter((r) => r.projectId === projectId);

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

