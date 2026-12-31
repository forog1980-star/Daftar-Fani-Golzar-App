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
  | 'comprehensive-dossier'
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
  /** Optional structured audit fields (backwards-compatible; no DB migration) */
  previousQuantity?: number;
  newQuantity?: number;
  previousUnitCost?: number;
  newUnitCost?: number;
  previousAmount?: number;
  newAmount?: number;
  reason?: string;
  actorName?: string;
  affectedStatementIds?: string[];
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

export type WorkOrderStatus =
  | 'پیش‌نویس'
  | 'باز'
  | 'در حال اجرا'
  | 'موقت'
  | 'خاتمه‌یافته'
  | 'لغوشده';

export const WORK_ORDER_STATUSES: WorkOrderStatus[] = [
  'پیش‌نویس',
  'باز',
  'در حال اجرا',
  'موقت',
  'خاتمه‌یافته',
  'لغوشده',
];

export interface WorkOrderTopicAllocation {
  itemId: string;
  /** Optional explicit share percent (0..100). If omitted, equal share is computed. */
  percent?: number;
  /** Optional explicit amount share (Rial). Takes precedence over percent if provided. */
  amount?: number;
}

export type ExecutionReportStatus =
  | 'ثبت اولیه گزارش اجرا'
  | 'در انتظار بررسی'
  | 'تأیید فنی'
  | 'برگشت برای اصلاح'
  | 'ردشده';

export const EXECUTION_REPORT_STATUSES: ExecutionReportStatus[] = [
  'ثبت اولیه گزارش اجرا',
  'در انتظار بررسی',
  'تأیید فنی',
  'برگشت برای اصلاح',
  'ردشده',
];

export type ExecutionStageExpenseDocKind = 'فاکتور' | 'سند هزینه' | 'رسید' | 'سایر';

/**
 * Expense document/invoice linked directly to a staged execution record.
 * STRICTLY distinct from a field execution report (`isFieldExecutionReport: false`).
 */
export interface ExecutionStageExpenseDoc {
  id: string;
  kind: ExecutionStageExpenseDocKind;
  title: string;
  costCategory?: string;
  documentNumber?: string;
  documentDate?: string;
  amount: number;
  description?: string;
  isFieldExecutionReport: false;
  addedAt: string;
}

// ==================== CANONICAL PROJECT EXPENSE LEDGER ====================

export const DEFAULT_COST_EXPENSE_CATEGORIES: readonly string[] = [
  'مصالح',
  'حمل‌ونقل',
  'نصب و اجرا',
  'دستمزد',
  'ماشین‌آلات و تجهیزات',
  'سایر هزینه‌ها',
];

export type ProjectExpenseStatus = 'فعال' | 'باطل‌شده';

/**
 * Optional, backward-compatible classification of how an actual expense document relates
 * to technically approved execution work on the same work order.
 * Stored as optional fields in the existing ledger object (NO DB version bump or migration).
 */
export type ExpenseOverlapClassification =
  | 'covers-approved-work'
  | 'independent'
  | 'partial-overlap'
  | 'unknown';

export type EffectiveConsumptionStatus = 'confirmed' | 'needs-review';

export interface ProjectExpenseDocumentHistoryEntry {
  id: string;
  timestamp: string;
  action: 'ثبت سند' | 'ویرایش سند' | 'ابطال سند' | 'فعال‌سازی مجدد';
  summary: string;
}

export const EXPENSE_DOCUMENT_TYPES: readonly string[] = [
  'فاکتور رسمی',
  'فاکتور غیررسمی',
  'سند هزینه',
  'رسید پرداخت',
  'تنخواه',
  'صورت‌حساب',
  'پیش‌فاکتور',
  'سایر',
];

/**
 * Canonical project-level actual expense document (invoice, receipt, expense voucher).
 * - Strictly separate from work order commitments and execution work quantities.
 * - May be standalone (project-level), linked to a work order (`workOrderId`),
 *   and/or linked to a topic (`itemId`).
 */
export interface ProjectExpenseDocument {
  id: string;
  projectId: string;
  title: string;
  costCategory: string;
  /** Optional document kind (فاکتور رسمی، رسید پرداخت، سند هزینه، ...) */
  documentType?: string;
  documentNumber?: string;
  documentDate: string; // ISO YYYY-MM-DD (entered/displayed in Jalali)
  /** Optional measurement unit (عدد، کیلوگرم، متر، ریال، ...) */
  unit?: string;
  /** Optional quantity used to compute amount = Math.round(quantity * unitPrice) */
  quantity?: number;
  /** Optional unit price in Rials */
  unitPrice?: number;
  amount: number; // Rials (> 0)
  description?: string;
  workOrderId?: string;
  itemId?: string;
  /** Optional cross-references by real ID (never duplicated text) */
  linkedProjectIds?: string[];
  linkedDocumentIds?: string[];
  linkedStatementIds?: string[];
  linkedAttachmentIds?: string[];
  /** Optional link to the execution report that recorded this document, if any */
  sourceReportId?: string;
  /** Optional explicit overlap relationship with approved execution work (zero guessing when omitted) */
  overlapClassification?: ExpenseOverlapClassification;
  /** Used ONLY when overlapClassification === 'partial-overlap': amount (Rials) covering approved work */
  coveredWorkAmountRial?: number;
  status: ProjectExpenseStatus;
  voidReason?: string;
  voidedAt?: string;
  history?: ProjectExpenseDocumentHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Independent execution report linked to a parent work order (`workOrderId`).
 * Stored in isolated `daftar_fani_project_cost_control_v1` ledger (strictly additive).
 * Technical approval NEVER auto-creates progress statements or payments.
 */
export interface WorkOrderExecutionReport {
  id: string;
  projectId: string;
  workOrderId: string;
  reportNumber: string;
  reportDate: string; // ISO YYYY-MM-DD (entered/displayed in Jalali)
  periodStart?: string;
  periodEnd?: string;
  periodLabel?: string;
  quantity: number;
  unit: string;
  unitCost: number;
  computedAmount: number;
  description: string;
  recorderName?: string;
  executorName?: string;
  status: ExecutionReportStatus;
  supervisorNote?: string;
  /** Optional explicit reference to an independent ProgressStatement (no auto-creation) */
  linkedStatementId?: string;
  linkedStageIds?: string[];
  linkedItemIds?: string[];
  /** Optional references to declaration letters / documents in store.documents (by ID only, never duplicated) */
  linkedDocumentIds?: string[];
  linkedAttachmentIds?: string[];
  /** Optional additive references to related work orders, execution reports, and dossier actions (by ID only; no DB version bump) */
  linkedWorkOrderIds?: string[];
  linkedReportIds?: string[];
  linkedActionIds?: string[];
  /** Optional additive read-only references to project-scoped statements, topics, review dossiers, and form submissions (by ID only; no DB version bump) */
  linkedStatementIds?: string[];
  linkedProjectStatementIds?: string[];
  linkedTopicIds?: string[];
  linkedReviewDossierIds?: string[];
  linkedFormSubmissionIds?: string[];
  /** Additive v4 fields for unified single-entry stage workflow (all optional) */
  workOrderInitialUnitCost?: number;
  rateVarianceReason?: string;
  expenseDocs?: ExecutionStageExpenseDoc[];
  /** Explicit flag distinguishing real field execution report from invoice-only entry */
  hasRealExecutionReport?: boolean;
  /** Set when an already-issued statement references this report and the report is subsequently amended */
  needsStatementAmendmentReview?: boolean;
  statementAmendmentNote?: string;
  recordedBy?: string;
  recordedAt?: string;
  technicalApprovedBy?: string;
  technicalApprovedAt?: string;
  changeHistory?: CostControlHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface ComputedWorkOrderExecutionSummary {
  workOrderId: string;
  initialQuantity: number;
  initialAmount: number;
  /** Active recorded reports (excludes rejected/returned unless counted separately) */
  totalRecordedQuantity: number;
  totalRecordedAmount: number;
  /** Strictly reports with status === 'تأیید فنی' */
  approvedQuantity: number;
  approvedAmount: number;
  /** Pending reports ('ثبت اولیه گزارش اجرا' or 'در انتظار بررسی') */
  pendingQuantity: number;
  pendingAmount: number;
  /** Returned or rejected (kept strictly out of approved & recorded sums) */
  returnedAmount: number;
  rejectedAmount: number;
  remainingQuantityVsApproved: number;
  remainingAmountVsApproved: number;
  remainingQuantityVsRecorded: number;
  remainingAmountVsRecorded: number;
  totalReportsCount: number;
  approvedCount: number;
  pendingCount: number;
  returnedCount: number;
  rejectedCount: number;
  reports: WorkOrderExecutionReport[];
}

export interface ComputedProjectExecutionSummary {
  projectId: string;
  totalReportsCount: number;
  totalRecordedAmount: number;
  totalApprovedAmount: number;
  totalPendingAmount: number;
  totalReturnedAmount: number;
  totalRejectedAmount: number;
  approvedCount: number;
  pendingCount: number;
  returnedCount: number;
  rejectedCount: number;
  byWorkOrder: Record<string, ComputedWorkOrderExecutionSummary>;
  byTopic: Record<
    string,
    {
      recordedAmount: number;
      approvedAmount: number;
      recordedQuantity: number;
      approvedQuantity: number;
      linkedStatementIds: string[];
    }
  >;
}

export interface CostControlWorkOrder {
  id: string;
  projectId: string;
  /** Primary topic ID (may be empty string '' for standalone work orders without a topic!) */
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
  // v3 additive standalone Work Order Register fields (all optional & backwards-compatible!)
  internalNumber?: string;
  title?: string;
  operationDescription?: string;
  linkedItemIds?: string[];
  topicAllocations?: WorkOrderTopicAllocation[];
  linkedStageIds?: string[];
  linkedDocumentIds?: string[];
  unit?: string;
  responsibleName?: string;
  expectedStartDate?: string;
  expectedEndDate?: string;
  status?: WorkOrderStatus;
  executionProgress?: number; // 0..100 strictly independent from stage & topic progress
  notes?: string;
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
  /** Independent optimistic-concurrency counter (legacy records default to 0) */
  revision?: number;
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
  executionReports?: WorkOrderExecutionReport[];
  reviewDossiers?: WorkOrderReviewDossier[];
  supervisorApprovals?: SupervisorStatementApproval[];
  projectStatements?: ProjectGeneratedStatement[];
  expenseDocuments?: ProjectExpenseDocument[];
  customCostCategories?: string[];
  stageControls?: StageExtendedControl[];
  entityLinks?: ProjectControlEntityLink[];
  /** Independent monotonic optimistic-concurrency counter (legacy records default to 0) */
  revision?: number;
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
  // v3 additive standalone Work Order Register aggregates (computed strictly by unique WO ID!)
  standaloneWorkOrdersCount?: number;
  allComputedWorkOrders?: ComputedWorkOrderRow[];
  totalUniqueWorkOrdersCost?: number;
  workOrdersByStatus?: {
    draft: number;
    open: number;
    inProgress: number;
    temp: number;
    closed: number;
    canceled: number;
  };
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
  // Additive v4 separated financial concepts (optional for backwards compatibility)
  workOrderInitialTotal?: number;
  executionRecordedTotal?: number;
  executionApprovedTotal?: number;
  remainingCommitmentAmount?: number;
  notifiedCredit?: number;
  fundedCredit?: number;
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

// ==================== WORK ORDER REVIEW DOSSIER (7-STAGE) & PROJECT LEDGER ====================

export type ReviewDossierStage = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const REVIEW_DOSSIER_STAGES: Array<{
  stage: ReviewDossierStage;
  title: string;
  shortTitle: string;
  description: string;
}> = [
  {
    stage: 1,
    title: 'مرحله ۱: تشکیل پرونده و ارجاع',
    shortTitle: 'تشکیل و ارجاع',
    description: 'ثبت پروژه، دستورکار، موضوع، مجری، مسئول پیگیری، تاریخ تشکیل، دوره رسیدگی و شرح کار.',
  },
  {
    stage: 2,
    title: 'مرحله ۲: دریافت گزارش کار و مستندات',
    shortTitle: 'دریافت مستندات',
    description: 'ثبت تدریجی و چندباره گزارش انجام کار، فاکتور، سند هزینه، صورت‌جلسه، بازدید، عکس، نقشه و پیوست.',
  },
  {
    stage: 3,
    title: 'مرحله ۳: تطبیق اسناد',
    shortTitle: 'تطبیق اسناد',
    description: 'اتصال به دستورکار، موضوع، مرحله اجرایی، قرارداد/الحاقیه، مکاتبه، صورت‌جلسه و صورت‌وضعیت و کنترل تکراری‌ها.',
  },
  {
    stage: 4,
    title: 'مرحله ۴: کنترل فنی کارکرد',
    shortTitle: 'کنترل فنی',
    description: 'ثبت مقدار گزارش‌شده، واحد، مقدار بررسی‌شده، قابل قبول، مردود، نرخ، مبلغ محاسباتی و نظر فنی.',
  },
  {
    stage: 5,
    title: 'مرحله ۵: رسیدگی به مبالغ و صورت‌وضعیت',
    shortTitle: 'رسیدگی مالی',
    description: 'تفکیک مبلغ اسناد هزینه، کارکرد گزارش‌شده، کارکرد بررسی‌شده، صورت‌وضعیت ارائه‌شده و تأییدشده و جمع‌بندی نهایی.',
  },
  {
    stage: 6,
    title: 'مرحله ۶: کنترل نهایی',
    shortTitle: 'کنترل نهایی',
    description: 'بررسی تکمیل مدارک، تطبیق کارکرد و مبالغ، تعیین تکلیف مغایرت‌ها، نظر نهایی و وضعیت ارجاع مالی.',
  },
  {
    stage: 7,
    title: 'مرحله ۷: نهایی‌سازی و انتقال به دفتر کل',
    shortTitle: 'انتقال به دفتر کل',
    description: 'انتقال کنترل‌شده و یک‌باره (Idempotent) اطلاعات واجد شرایط به دفتر کل کارکرد و هزینه پروژه.',
  },
];

export type ReviewDossierStatus =
  | 'پیش‌نویس'
  | 'در حال رسیدگی'
  | 'در انتظار دریافت مدرک'
  | 'در انتظار بررسی فنی'
  | 'در انتظار تکمیل اطلاعات مالی'
  | 'برگشت برای اصلاح'
  | 'متوقف'
  | 'آماده نهایی‌سازی'
  | 'نهایی‌شده'
  | 'بسته‌شده';

export const REVIEW_DOSSIER_STATUSES: ReviewDossierStatus[] = [
  'پیش‌نویس',
  'در حال رسیدگی',
  'در انتظار دریافت مدرک',
  'در انتظار بررسی فنی',
  'در انتظار تکمیل اطلاعات مالی',
  'برگشت برای اصلاح',
  'متوقف',
  'آماده نهایی‌سازی',
  'نهایی‌شده',
  'بسته‌شده',
];

export type ReviewDossierDocKind =
  | 'گزارش انجام کار'
  | 'فاکتور'
  | 'سند هزینه'
  | 'صورت‌جلسه'
  | 'گزارش بازدید'
  | 'عکس'
  | 'نقشه'
  | 'صورت‌وضعیت'
  | 'مکاتبه'
  | 'پیوست';

export const REVIEW_DOSSIER_DOC_KINDS: ReviewDossierDocKind[] = [
  'گزارش انجام کار',
  'فاکتور',
  'سند هزینه',
  'صورت‌جلسه',
  'گزارش بازدید',
  'عکس',
  'نقشه',
  'صورت‌وضعیت',
  'مکاتبه',
  'پیوست',
];

export type ReviewApprovalDecision =
  | 'ثبت‌نشده'
  | 'در انتظار'
  | 'تأیید‌شده'
  | 'برگشت برای اصلاح'
  | 'ردشده';

export const REVIEW_APPROVAL_DECISIONS: ReviewApprovalDecision[] = [
  'ثبت‌نشده',
  'در انتظار',
  'تأیید‌شده',
  'برگشت برای اصلاح',
  'ردشده',
];

export type ReviewFinancialReferralStatus =
  | 'ارجاع‌نشده'
  | 'آماده ارجاع'
  | 'ارجاع‌شده به امور مالی'
  | 'نیازمند اصلاح';

export const REVIEW_FINANCIAL_REFERRAL_STATUSES: ReviewFinancialReferralStatus[] = [
  'ارجاع‌نشده',
  'آماده ارجاع',
  'ارجاع‌شده به امور مالی',
  'نیازمند اصلاح',
];

export interface ReviewDossierDocument {
  id: string;
  kind: ReviewDossierDocKind;
  title: string;
  costCategory?: string;
  documentNumber?: string;
  documentDate: string; // ISO YYYY-MM-DD (entered/displayed in Jalali)
  /** Optional execution date (تاریخ اجرا) */
  executionDate?: string;
  /** Optional document submission date (تاریخ ارسال مدارک) */
  submissionDate?: string;
  amount?: number;
  quantity?: number;
  /** Optional unit price (نرخ واحد به ریال) used to auto-calculate amount = quantity * unitPrice */
  unitPrice?: number;
  unit?: string;
  description?: string;
  /** References an existing record in the app by real ID without duplicating it */
  sourceRefType?:
    | 'manual'
    | 'execution-report'
    | 'app-document'
    | 'app-attachment'
    | 'progress-statement';
  sourceRefId?: string;
  /** Optional multi-topic allocation (sum <= 100%, total amount counted only ONCE) */
  topicAllocations?: WorkOrderTopicAllocation[];
  addedBy?: string;
  addedAt: string;
}

export interface ReviewDossierDuplicateHit {
  candidateKey: string;
  existingDocId: string;
  existingTitle: string;
  existingNumber?: string;
  existingDate: string;
  existingAmount?: number;
  reason: string;
  severity: 'exact' | 'probable';
}

export interface ReviewDossierTechnicalControl {
  reportedQuantity: number;
  unit: string;
  reviewedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  unitRate: number;
  computedReportedAmount: number;
  computedReviewedAmount: number;
  computedAcceptedAmount: number;
  computedRejectedAmount?: number;
  technicalOpinion: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface ReviewDossierFinancialControl {
  /** Strictly separated monetary dimensions — never merged into a single sum */
  expenseDocsAmount: number;
  reportedWorkAmount: number;
  reviewedWorkAmount: number;
  acceptedWorkAmount?: number;
  submittedStatementAmount: number;
  approvedStatementAmount: number;
  confirmedPaidAmount: number;
  /** Independent authority statuses (Technical Office approval != Supervisor != Finance != Payment) */
  technicalOfficeApproval: ReviewApprovalDecision;
  supervisorApproval: ReviewApprovalDecision;
  financeApproval: ReviewApprovalDecision;
  paymentOrderStatus: 'صادرنشده' | 'در دست اقدام' | 'صادرشده' | 'پرداخت‌شده';
  financialNote?: string;
}

export interface ReviewDossierFinalCheck {
  documentsComplete: boolean;
  quantitiesAndAmountsReconciled: boolean;
  discrepanciesResolved: boolean;
  discrepancyNotes: string;
  finalTechnicalNote: string;
  financialReferralStatus: ReviewFinancialReferralStatus;
  checkedBy?: string;
  checkedAt?: string;
}

export interface ReviewDossierHistoryEntry {
  id: string;
  timestamp: string;
  actor?: string;
  action: string;
  fromStage?: ReviewDossierStage;
  toStage?: ReviewDossierStage;
  fromStatus?: ReviewDossierStatus;
  toStatus?: ReviewDossierStatus;
  reason?: string;
  summary: string;
  isAmendment?: boolean;
}

export interface ReviewDossierLedgerTransfer {
  transferId: string;
  revision: number;
  transferredAt: string;
  transferredBy?: string;
  reviewedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  unit: string;
  expenseDocsAmount: number;
  reportedWorkAmount: number;
  reviewedWorkAmount: number;
  acceptedWorkAmount?: number;
  submittedStatementAmount: number;
  approvedStatementAmount: number;
  confirmedPaidAmount: number;
}

export interface WorkOrderReviewDossier {
  id: string;
  caseNumber: string;
  projectId: string;
  projectTitle: string;
  workOrderId: string;
  workOrderNumber: string;
  itemId?: string;
  topicTitle?: string;
  contractOrAmendmentRef?: string;
  contractorName: string;
  responsibleName: string;
  createdDate: string; // ISO YYYY-MM-DD
  periodStart?: string;
  periodEnd?: string;
  periodLabel: string;
  description: string;
  currentStage: ReviewDossierStage;
  status: ReviewDossierStatus;
  documents: ReviewDossierDocument[];
  linkedStageIds: string[];
  linkedItemIds: string[];
  linkedDocumentIds: string[];
  linkedStatementIds: string[];
  linkedExecutionReportIds: string[];
  technical: ReviewDossierTechnicalControl;
  financial: ReviewDossierFinancialControl;
  finalCheck: ReviewDossierFinalCheck;
  history: ReviewDossierHistoryEntry[];
  revision: number;
  isAmendmentOpen?: boolean;
  /** Idempotent ledger transfer snapshot written ONLY on explicit user finalization */
  ledgerTransfer?: ReviewDossierLedgerTransfer;
  /** Preserved prior snapshots whenever a finalized dossier undergoes controlled amendment */
  previousTransfers?: ReviewDossierLedgerTransfer[];
  createdAt: string;
  updatedAt: string;
}

export type ReviewLedgerPeriodPreset =
  | 'all'
  | 'monthly'
  | 'quarterly'
  | 'semi-annual'
  | 'annual'
  | 'custom';

export interface ReviewLedgerFilter {
  preset: ReviewLedgerPeriodPreset;
  /** ISO YYYY-MM-DD reference or custom start date */
  fromDate?: string;
  /** ISO YYYY-MM-DD custom end date */
  toDate?: string;
  /** Optional Jalali year filter (e.g. '1405') */
  jalaliYear?: string;
  /** Optional Jalali month filter (1..12) */
  jalaliMonth?: number;
  /** Optional Jalali quarter filter (1..4) */
  jalaliQuarter?: number;
  /** Optional Jalali half filter (1 | 2) */
  jalaliHalf?: 1 | 2;
  searchQuery?: string;
  workOrderId?: string;
}

export interface ProjectReviewLedgerRow {
  dossierId: string;
  transferId: string;
  revision: number;
  caseNumber: string;
  workOrderId: string;
  workOrderNumber: string;
  topicTitle: string;
  contractorName: string;
  periodLabel: string;
  periodStart?: string;
  periodEnd?: string;
  reviewedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  unit: string;
  expenseDocsAmount: number;
  reportedWorkAmount: number;
  reviewedWorkAmount: number;
  acceptedWorkAmount: number;
  submittedStatementAmount: number;
  approvedStatementAmount: number;
  confirmedPaidAmount: number;
  finalizedDate: string; // ISO YYYY-MM-DD or timestamp
  status: ReviewDossierStatus;
  paymentOrderStatus: ReviewDossierFinancialControl['paymentOrderStatus'];
  technicalOfficeApproval: ReviewApprovalDecision;
  supervisorApproval: ReviewApprovalDecision;
  financeApproval: ReviewApprovalDecision;
}

export interface ComputedProjectReviewLedgerSummary {
  projectId: string;
  rows: ProjectReviewLedgerRow[];
  totalRows: number;
  totalExpenseDocsAmount: number;
  totalReportedWorkAmount: number;
  totalReviewedWorkAmount: number;
  totalAcceptedWorkAmount: number;
  totalSubmittedStatementAmount: number;
  totalApprovedStatementAmount: number;
  totalConfirmedPaidAmount: number;
  /** Grouped strictly by unit so heterogeneous units are NEVER mixed */
  quantityByUnit: Array<{
    unit: string;
    reviewedQuantity: number;
    acceptedQuantity: number;
    rejectedQuantity: number;
    count: number;
  }>;
}

/**
 * Formula-derived Work Order progress strictly from technically approved execution reports
 * (`status === 'تأیید فنی'`). Legacy manual `executionProgress` is NEVER used here.
 */
export interface WorkOrderApprovedProgress {
  initialQuantity: number;
  unit: string;
  approvedQuantity: number;
  pendingQuantity: number;
  draftQuantity: number;
  returnedQuantity: number;
  rejectedQuantity: number;
  /** Recorded = draft + pending + approved (strictly excludes returned & rejected) */
  recordedQuantity: number;
  remainingQuantity: number;
  overageQuantity: number;
  /** Null when initialQuantity <= 0 or unit is missing ('غیرقابل محاسبه مقداری') */
  percentCapped: number | null;
  rawPercent: number | null;
  isCalculable: boolean;
  statusLabel: string;
  approvedReportsCount: number;
  pendingReportsCount: number;
  draftReportsCount: number;
}

/**
 * Non-destructive discrepancy between a Work Order Review Dossier's financial figures
 * and the primary authoritative Financial Engine (`src/utils/financialLedger.ts`).
 */
export interface ReviewDossierFinancialDiscrepancy {
  field: 'submittedStatementAmount' | 'approvedStatementAmount' | 'confirmedPaidAmount';
  label: string;
  dossierAmount: number;
  ledgerAmount: number;
  difference: number;
  linkedStatementIds: string[];
  message: string;
}

export type SupervisorStatementApprovalStatus =
  | 'در انتظار تأیید نهایی ناظر'
  | 'تأیید نهایی ناظر';

/**
 * Independent supervisor final approval record for a project/work-order calculated statement.
 * Supervisor approval NEVER creates financial approval, payment order, or payment.
 */
export interface SupervisorStatementApproval {
  id: string;
  projectId: string;
  workOrderId?: string;
  status: SupervisorStatementApprovalStatus;
  approvedBy: string;
  approvedAt: string; // ISO timestamp
  note?: string;
  snapshotTotals: {
    approvedQuantityByUnit: Array<{ unit: string; quantity: number }>;
    cumulativeApprovedCost: number;
    remainingProjectBudget: number;
    statementCalculatedAmount: number;
  };
  history: CostControlHistoryEntry[];
}

export interface ComputedWorkOrderRateVariance {
  initialUnitCost: number;
  stageUnitCost: number;
  diffPerUnit: number;
  hasVariance: boolean;
}

export interface ComputedIntegratedWorkOrderStage {
  reportId: string;
  reportNumber: string;
  reportDate: string;
  periodLabel?: string;
  quantity: number;
  unit: string;
  unitCost: number;
  initialUnitCost: number;
  rateVariance: ComputedWorkOrderRateVariance;
  rateVarianceReason?: string;
  computedAmount: number;
  expenseDocsAmount: number;
  expenseDocsCount: number;
  hasRealExecutionReport: boolean;
  status: ExecutionReportStatus;
  isApprovedForCalculations: boolean;
  recorderName?: string;
  technicalApprovedBy?: string;
  technicalApprovedAt?: string;
}

export interface ComputedIntegratedWorkOrderSummary {
  workOrderId: string;
  workOrderNumber: string;
  title: string;
  topicId?: string;
  topicTitle: string;
  unit: string;
  contractorName: string;
  initialQuantity: number;
  initialUnitCost: number;
  initialTotalCost: number;
  recordedQuantity: number;
  approvedQuantity: number;
  pendingQuantity: number;
  returnedQuantity: number;
  rejectedQuantity: number;
  remainingQuantity: number;
  cumulativeStageCost: number;
  pendingStageCost: number;
  expenseDocsTotal: number;
  reviewedQuantityFromDossiers: number;
  acceptedQuantityFromDossiers: number;
  hasRateVariance: boolean;
  hasAnyRealExecutionReport: boolean;
  stages: ComputedIntegratedWorkOrderStage[];
  statementSubmittedAmount: number;
  statementApprovedAmount: number;
  confirmedPaidAmount: number;
}

export interface ComputedIntegratedProjectWorkflowSummary {
  projectId: string;
  projectTitle: string;
  projectCode: string;
  /** Initial approved project budget in Rials (never mutated by stages) */
  initialBudgetRial: number;
  /** Initial commitment total of non-canceled work orders (separate from actual execution!) */
  initialWorkOrdersCommitmentRial: number;
  /** Sum of valid ('تأیید فنی') execution stage costs across all project work orders */
  totalCumulativeApprovedCostRial: number;
  /** Pending / under-review stage costs (excluded from cumulative approved cost) */
  totalPendingStageCostRial: number;
  /** Deduplicated sum of active actual expense docs across canonical ledger, stages & review dossiers */
  totalExpenseDocsAmountRial: number;
  /** Portion of accepted ('تأیید فنی') work NOT covered by classified covering expense docs */
  unlinkedApprovedWorkRial?: number;
  /** Independent active expense docs (standalone, topic-only, canceled WO, or explicitly independent) */
  standaloneExpenseDocsRial?: number;
  /** Confirmed portion of expense docs that cover approved execution work (never double-counted) */
  coveringExpenseDocsRial?: number;
  /** Expense docs with unknown/unclassified overlap against approved work (NEVER guessed via max()) */
  ambiguousExpenseDocsRial?: number;
  /** True whenever any overlap between approved work and linked expense docs cannot be determined */
  hasAmbiguousOverlap?: boolean;
  /** 'confirmed' when overlap is fully resolved; 'needs-review' when manual classification is required */
  effectiveConsumptionStatus?: EffectiveConsumptionStatus;
  /** Definite effective consumed credit (null when ambiguous overlap prevents a definite final total) */
  definiteEffectiveConsumedCreditRial?: number | null;
  /** Definite remaining budget (null when ambiguous overlap prevents a definite final balance) */
  definiteRemainingBudgetRial?: number | null;
  /** Confirmed base consumption (approved work + guaranteed/explicitly independent expenses) */
  effectiveConsumedCreditRial?: number;
  /** Lower bound if all ambiguous docs turn out to cover already-approved work */
  minPossibleConsumedRial?: number;
  /** Upper bound if all ambiguous docs turn out to be independent expenses */
  maxPossibleConsumedRial?: number;
  /** True when accepted technical work > 0 while zero active expense documents are registered */
  hasMissingFinancialDocsForAcceptedWork?: boolean;
  /** Formula: initialBudgetRial - effectiveConsumedCreditRial (only definite when !hasAmbiguousOverlap) */
  remainingProjectBudgetRial: number;
  /** Reference only: initialBudgetRial - totalExpenseDocsAmountRial */
  remainingBudgetAfterExpensesRial?: number;
  /** Reference only: initialBudgetRial - totalCumulativeApprovedCostRial */
  remainingBudgetAfterApprovedWorkRial?: number;
  /** Authoritative figures straight from locked `calculateProjectFinancialLedger` */
  submittedStatementsAmountRial: number;
  approvedStatementsAmountRial: number;
  confirmedPaidAmountRial: number;
  /** Quantity aggregates grouped strictly by unit (never mixes heterogeneous units) */
  quantityByUnit: Array<{
    unit: string;
    initialQuantity: number;
    recordedQuantity: number;
    approvedQuantity: number;
    remainingQuantity: number;
  }>;
  workOrders: ComputedIntegratedWorkOrderSummary[];
  /** Independent Supervisor Final Approval gate for final statement issuance */
  supervisorApprovalStatus: SupervisorStatementApprovalStatus;
  latestSupervisorApproval: SupervisorStatementApproval | null;
  canIssueFinalStatement: boolean;
  supervisorWarningMessage: string | null;
}

// ==================== CANONICAL GENERATED STATEMENTS (PACKET 2) ====================

export type ProjectGeneratedStatementStatus =
  | 'پیش‌نویس'
  | 'آماده بررسی و تأیید ناظر'
  | 'تأیید نهایی ناظر'
  | 'صادرشده'
  | 'ارسال‌شده'
  | 'لغوشده';

export const PROJECT_GENERATED_STATEMENT_STATUSES: ProjectGeneratedStatementStatus[] = [
  'پیش‌نویس',
  'آماده بررسی و تأیید ناظر',
  'تأیید نهایی ناظر',
  'صادرشده',
  'ارسال‌شده',
  'لغوشده',
];

export interface MissingStatementFieldDiagnostic {
  key:
    | 'contractNumber'
    | 'contractorName'
    | 'supervisorName'
    | 'periodDates'
    | 'attachmentsOrDocs'
    | 'projectBudget';
  label: string;
  message: string;
}

export interface ProjectGeneratedStatementLineItem {
  workOrderId: string;
  workOrderNumber: string;
  workOrderTitle: string;
  topicTitle: string;
  unit: string;
  initialQuantity: number;
  unitCost: number;
  previousPeriodQuantity: number;
  previousPeriodAmount: number;
  currentPeriodQuantity: number;
  currentPeriodAmount: number;
  cumulativeQuantity: number;
  cumulativeAmount: number;
  remainingQuantity: number;
  stageReportIds: string[];
  stageReportNumbers: string[];
  hasRateVariance: boolean;
}

export interface ProjectGeneratedStatementDocRef {
  id: string;
  kind: 'گزارش اجرا' | 'سند هزینه' | 'پیوست';
  title: string;
  documentNumber?: string;
  documentDate?: string;
  amountRial?: number;
  workOrderNumber?: string;
  stageReportNumber?: string;
}

export interface ProjectGeneratedStatementHistoryEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  fromStatus?: ProjectGeneratedStatementStatus;
  toStatus?: ProjectGeneratedStatementStatus;
  reason?: string;
  summary: string;
}

export interface ProjectGeneratedStatement {
  id: string;
  projectId: string;
  sequenceNumber: number;
  statementNumber: string;
  title: string;
  status: ProjectGeneratedStatementStatus;
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
  /** Strictly unique approved execution report IDs claimed by this statement */
  includedReportIds: string[];
  unapprovedReportsExcludedCount: number;
  excludedUnapprovedReportNumbers: string[];
  contractorName: string;
  contractNumber: string;
  supervisorName: string;
  projectSnapshot: {
    code: string;
    title: string;
    location: string;
    type: string;
    client: string;
    approvedBudgetRial: number;
    allocatedBudgetRial: number;
    fundedBudgetRial: number;
    contractAmountRial: number;
    modifiedContractAmountRial: number;
  };
  workOrderLines: ProjectGeneratedStatementLineItem[];
  documentRefs: ProjectGeneratedStatementDocRef[];
  previousCumulativeAmountRial: number;
  currentPeriodAmountRial: number;
  cumulativeAmountRial: number;
  remainingBudgetRial: number;
  /** Statement-scoped expense docs total (reference only; DO NOT sum across sequential statements for the same work order!) */
  expenseDocsTotalRial: number;
  /** Authoritative project-wide active actual expense total (single count across all sources, includes standalone project expenses) */
  projectExpenseDocsTotalRial?: number;
  /** Standalone project-level expense docs not tied to any work order or execution report */
  standaloneProjectExpenseTotalRial?: number;
  /** Count of WO-level expense docs without sourceReportId (explicitly flagged as non-exclusive across sequential statements) */
  ambiguousAllocationDocsCount?: number;
  /** Human-readable allocation note explaining project total vs statement reference scope */
  expenseDocsAllocationNote?: string;
  /** Project-wide manual review & potential duplicate counts (preserved for backward compatibility) */
  manualReviewDocsCount?: number;
  potentialDuplicatesCount?: number;
  /** Statement-scoped manual review & potential duplicate counts (strictly within this statement's documentRefs) */
  statementManualReviewDocsCount?: number;
  statementPotentialDuplicatesCount?: number;
  missingFields: MissingStatementFieldDiagnostic[];
  supervisorApproval?: {
    approvedBy: string;
    approvedAt: string;
    note?: string;
  };
  issuanceMetadata?: {
    statementNumber: string;
    issuedDate: string;
    issuedBy: string;
    periodStart?: string;
    periodEnd?: string;
    periodLabel?: string;
    adminNotes?: string;
  };
  sendMetadata?: {
    sentDate: string;
    secretariatLetterNumber: string;
    recipientOrDestination: string;
    sentBy: string;
    adminNotes?: string;
  };
  cancellation?: {
    cancelledAt: string;
    cancelledBy: string;
    reason: string;
  };
  history: ProjectGeneratedStatementHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface TechnicalOfficeProjectMetrics {
  projectId: string;
  approvedBudgetRial: number;
  allocatedBudgetRial: number;
  fundedBudgetRial: number;
  workOrderCommitmentRial: number;
  actualRecordedWorkRial: number;
  actualApprovedWorkRial: number;
  pendingWorkRial: number;
  expenseDocsTotalRial: number;
  /** Portion of accepted ('تأیید فنی') work NOT covered by classified covering expense docs */
  unlinkedApprovedWorkRial?: number;
  /** Independent active expense docs */
  standaloneExpenseDocsRial?: number;
  /** Confirmed portion of expense docs covering approved execution work */
  coveringExpenseDocsRial?: number;
  /** Expense docs with unknown/unclassified overlap against approved work (NEVER guessed via max()) */
  ambiguousExpenseDocsRial?: number;
  /** True whenever any overlap cannot be determined */
  hasAmbiguousOverlap?: boolean;
  /** 'confirmed' | 'needs-review' */
  effectiveConsumptionStatus?: EffectiveConsumptionStatus;
  /** Definite effective consumed credit (null when ambiguous overlap prevents a definite total) */
  definiteEffectiveConsumedCreditRial?: number | null;
  /** Definite remaining budget (null when ambiguous overlap prevents a definite balance) */
  definiteRemainingBudgetRial?: number | null;
  /** Confirmed base consumption (approved work + guaranteed/explicitly independent expenses) */
  effectiveConsumedCreditRial?: number;
  /** Lower bound if all ambiguous docs cover approved work */
  minPossibleConsumedRial?: number;
  /** Upper bound if all ambiguous docs are independent */
  maxPossibleConsumedRial?: number;
  /** True when accepted technical work > 0 while zero active expense documents are registered */
  hasMissingFinancialDocsForAcceptedWork?: boolean;
  /** Formula: approvedBudgetRial - effectiveConsumedCreditRial (definite only when !hasAmbiguousOverlap) */
  remainingBudgetRial: number;
  /** Reference only: approvedBudgetRial - expenseDocsTotalRial */
  remainingBudgetAfterExpensesRial?: number;
  /** Reference only: approvedBudgetRial - actualApprovedWorkRial */
  remainingBudgetAfterApprovedWorkRial?: number;
  expenseDocsCount?: number;
  manualReviewDocsCount?: number;
  potentialDuplicatesCount?: number;
  generatedStatementsCount: number;
  activeGeneratedStatementsCount: number;
  draftOrReviewStatementsAmountRial: number;
  supervisorApprovedStatementsAmountRial: number;
  issuedOrSentStatementsAmountRial: number;
  unclaimedApprovedReportsCount: number;
  unclaimedApprovedAmountRial: number;
}

