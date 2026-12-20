export type CostControlSubTab =
  | 'summary'
  | 'items'
  | 'work-orders'
  | 'dashboard'
  | 'report'
  | 'exports';

export type CostControlExportScope =
  | 'full-project'
  | 'executive-summary'
  | 'single-item'
  | 'item-work-orders';

export type CostControlExportFormat = 'xlsx' | 'docx' | 'pdf';

export type CostControlWarningCode =
  | 'EMPTY_INITIAL_QTY'
  | 'EMPTY_INITIAL_COST'
  | 'DIVIDE_BY_ZERO_QTY'
  | 'DIVIDE_BY_ZERO_COST'
  | 'NEGATIVE_WORK_ORDER_QTY'
  | 'NEGATIVE_WORK_ORDER_UNIT_COST'
  | 'DUPLICATE_LETTER_NUMBER'
  | 'QTY_EXCEEDED_INITIAL'
  | 'COST_EXCEEDED_INITIAL'
  | 'NEGATIVE_REMAINING_QTY'
  | 'NEGATIVE_REMAINING_COST'
  | 'QTY_OVER_100_PERCENT'
  | 'COST_OVER_100_PERCENT';

export interface CostControlWarning {
  id: string;
  code: CostControlWarningCode;
  severity: 'warning' | 'danger';
  scope: 'item' | 'work-order' | 'project';
  itemId?: string;
  itemTitle?: string;
  workOrderId?: string;
  letterNumber?: string;
  message: string;
}

export interface CostControlItem {
  id: string;
  projectId: string;
  title: string;
  analysisNote: string;
  initialQuantity: number | null;
  initialTotalCost: number | null;
  managementNote: string;
  freeField1Label: string;
  freeField2Label: string;
  archived: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface CostControlWorkOrder {
  id: string;
  projectId: string;
  itemId: string;
  letterNumber: string;
  orderDate: string; // ISO YYYY-MM-DD (entered/displayed in Jalali)
  quantity: number;
  unitCost: number;
  occasion: string;
  freeField1: string;
  freeField2: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Isolated per-project ledger stored under key `id = projectId`.
 * Including `id` mirrors the primary app IndexedDB & test-stub conventions.
 */
export interface ProjectCostControlLedger {
  id: string;
  projectId: string;
  schemaVersion: number;
  items: CostControlItem[];
  workOrders: CostControlWorkOrder[];
  updatedAt: string;
}

export interface ComputedWorkOrderRow extends CostControlWorkOrder {
  totalCost: number;
  isDuplicateLetter: boolean;
  hasNegativeQty: boolean;
  hasNegativeUnitCost: boolean;
}

export interface ComputedCostItemMetrics {
  item: CostControlItem;
  workOrders: ComputedWorkOrderRow[];
  initialQuantity: number;
  initialTotalCost: number;
  initialUnitCost: number | null;
  consumedQuantity: number;
  remainingQuantity: number;
  consumedTotalCost: number;
  /** Strictly initialTotalCost - consumedTotalCost (never remainingQty * initialUnitCost) */
  remainingTotalCost: number;
  qtyConsumedPercent: number | null;
  qtyRemainingPercent: number | null;
  costConsumedPercent: number | null;
  costRemainingPercent: number | null;
  warnings: CostControlWarning[];
}

export interface ComputedProjectCostSummary {
  projectId: string;
  activeItemsCount: number;
  archivedItemsCount: number;
  totalItemsCount: number;
  totalWorkOrdersCount: number;
  itemMetrics: ComputedCostItemMetrics[];
  activeMetrics: ComputedCostItemMetrics[];
  archivedMetrics: ComputedCostItemMetrics[];
  totalInitialQuantity: number;
  totalConsumedQuantity: number;
  totalRemainingQuantity: number;
  totalInitialCost: number;
  totalConsumedCost: number;
  totalRemainingCost: number;
  /** Weighted average initial unit cost across active items: totalInitialCost / totalInitialQty */
  weightedAverageUnitCost: number | null;
  qtyConsumedPercent: number | null;
  qtyRemainingPercent: number | null;
  costConsumedPercent: number | null;
  costRemainingPercent: number | null;
  allWarnings: CostControlWarning[];
  duplicateLetterNumbers: string[];
}

export interface ProjectMetaForCostControl {
  id: string;
  code: string;
  title: string;
  type?: string;
  status?: string;
  location?: string;
  contractor?: string;
  supervisorName?: string;
  responsibleDepartment?: string;
}
