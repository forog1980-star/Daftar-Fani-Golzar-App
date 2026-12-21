export type CostControlSubTab =
  | 'summary'
  | 'items'
  | 'work-orders'
  | 'dashboard'
  | 'report'
  | 'exports';

export type ProjectControlHubTab =
  | 'dashboard'
  | 'stages'
  | 'topics'
  | 'cost-control'
  | 'actions'
  | 'correspondence'
  | 'relations'
  | 'exports';

export type CostControlTrackingMode = 'quantity' | 'lump-sum' | 'milestone';

export type CostControlItemStatus =
  | 'برنامه‌ریزی'
  | 'در حال انجام'
  | 'متوقف'
  | 'تکمیل‌شده'
  | 'بایگانی';

export type ProjectRelationType =
  | 'مادر و زیرپروژه'
  | 'مرتبط'
  | 'مکمل'
  | 'وابسته'
  | 'ارتباط مالی یا اجرایی'
  | 'ادامه‌دهنده / فاز بعدی';

export type CostControlExportScope =
  | 'executive-integrated'
  | 'stages-schedule'
  | 'topics-activities'
  | 'full-project'
  | 'financial-credits'
  | 'work-orders-list'
  | 'correspondence-tracking'
  | 'actions-tracking'
  | 'related-projects'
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

export interface CostControlHistoryEntry {
  id: string;
  timestamp: string;
  action: string;
  summary: string;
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
  // v2 optional backwards-compatible extensions (Topics & Activities)
  activityType?: string;
  unit?: string;
  trackingMode?: CostControlTrackingMode;
  responsibleName?: string;
  executorName?: string;
  expectedStartDate?: string;
  expectedEndDate?: string;
  executionProgress?: number; // 0..100 independent from stage & financial progress
  status?: CostControlItemStatus;
  linkedStageIds?: string[];
  linkedDocumentIds?: string[];
  linkedAttachmentIds?: string[];
  changeHistory?: CostControlHistoryEntry[];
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
  // v2 optional backwards-compatible reference links (by real ID, never duplicated text)
  linkedStageId?: string;
  linkedDocumentId?: string;
  linkedAmendmentId?: string;
  linkedMinuteDocId?: string;
  linkedAttachmentIds?: string[];
  executorName?: string;
  changeHistory?: CostControlHistoryEntry[];
}

/**
 * Extended schedule/control metadata per stage stored inside our isolated DB
 * without altering locked `src/types/index.ts` or `src/db/database.ts`.
 */
export interface StageExtendedControl {
  stageId: string;
  actualStartDate?: string;
  executorName?: string;
  delayReason?: string;
  correctiveAction?: string;
  notes?: string;
  updatedAt: string;
}

/**
 * Lightweight reference link attaching an existing Action or Document (by real ID)
 * to stages, topics, or work orders without duplicating the source entity.
 */
export interface ProjectControlEntityLink {
  id: string;
  projectId: string;
  entityType: 'action' | 'document';
  entityId: string;
  stageIds: string[];
  itemIds: string[];
  workOrderIds: string[];
  notes?: string;
  updatedAt: string;
}

/**
 * Bidirectional cross-project relation (stored in dedicated `projectRelations` store).
 * Never merges project data or double-counts budgets/costs across projects.
 */
export interface ProjectRelation {
  id: string;
  sourceProjectId: string;
  targetProjectId: string;
  type: ProjectRelationType;
  description: string;
  registeredDate: string;
  status: 'فعال' | 'متوقف' | 'تکمیل‌شده' | 'بایگانی';
  referenceDocumentId?: string;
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
  stageControls?: StageExtendedControl[];
  entityLinks?: ProjectControlEntityLink[];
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
  trackingMode: CostControlTrackingMode;
  unitLabel: string;
  executionProgress: number;
  statusLabel: CostControlItemStatus;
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

export interface CostControlUnitSummary {
  unit: string;
  itemsCount: number;
  initialQuantity: number;
  consumedQuantity: number;
  remainingQuantity: number;
  consumedPercent: number | null;
}

export interface ComputedProjectCostSummary {
  projectId: string;
  activeItemsCount: number;
  completedItemsCount: number;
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
  /** Weighted average initial unit cost across active quantity items */
  weightedAverageUnitCost: number | null;
  qtyConsumedPercent: number | null;
  qtyRemainingPercent: number | null;
  costConsumedPercent: number | null;
  costRemainingPercent: number | null;
  /** Per-unit aggregates so heterogeneous units (e.g. جلد / ساعت / مترمربع) are NEVER mixed */
  unitSummaries: CostControlUnitSummary[];
  hasHeterogeneousUnits: boolean;
  isSingleQuantityUnit: boolean;
  allWarnings: CostControlWarning[];
  duplicateLetterNumbers: string[];
}

export interface IntegratedFinancialBreakdown {
  approvedCredit: number;
  allocatedCredit: number;
  estimatedTopicsCredit: number;
  committedAmount: number;
  workOrderActualCost: number;
  submittedStatementsAmount: number;
  approvedStatementsAmount: number;
  confirmedPaidAmount: number;
  usableRemainingCredit: number;
}

export interface ManagementInsightItem {
  id: string;
  category:
    | 'stage-delay'
    | 'low-progress'
    | 'cost-overrun'
    | 'no-work-order'
    | 'action-overdue'
    | 'correspondence-pending'
    | 'divergence';
  severity: 'info' | 'warning' | 'danger';
  title: string;
  detail: string;
  targetTab?: ProjectControlHubTab;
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

export const COMMON_MEASUREMENT_UNITS = [
  'عدد',
  'جلد',
  'نسخه',
  'متر',
  'مترمربع',
  'ساعت',
  'روز',
  'نوبت',
  'دستگاه',
  'بسته',
] as const;

export const PROJECT_RELATION_TYPES: ProjectRelationType[] = [
  'مادر و زیرپروژه',
  'مرتبط',
  'مکمل',
  'وابسته',
  'ارتباط مالی یا اجرایی',
  'ادامه‌دهنده / فاز بعدی',
];
