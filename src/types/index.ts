export type AppRoute =
  | 'home'
  | 'dashboard'
  | 'projects'
  | 'project-detail'
  | 'budget'
  | 'actions'
  | 'documents'
  | 'reports'
  | 'support';

export type ProjectType = 'فرهنگی' | 'عمرانی' | 'بهسازی' | 'مرمت' | string;

export type ProjectStatus =
  | 'شروع‌نشده'
  | 'در حال اجرا'
  | 'دارای مشکل'
  | 'متوقف'
  | 'تکمیل‌شده';

export interface DataProvenance {
  sourceType:
    | 'manual'
    | 'project_dossier'
    | 'contract_record'
    | 'budget_record'
    | 'statement_record'
    | 'payment_record'
    | 'external_reference'
    | 'system_calculation';
  sourceLabel: string;
  sourceDocNumber?: string;
  sourceDate?: string;
  recordedAt: string;
}

export interface OverrideAuditEntry {
  id: string;
  fieldKey: string;
  fieldLabel: string;
  previousValue: string | number;
  newValue: string | number;
  source: string;
  reason: string;
  timestamp: string;
  confirmer: string;
  referenceValue?: string | number;
}

export interface DiscrepancyComparison {
  referenceAmount?: number;
  sourceLabel: string;
  documentNumber?: string;
  receiptDate?: string;
  discrepancyAmount?: number;
  status: 'matched' | 'discrepancy_pending' | 'accepted_reference' | 'overridden_with_reason';
  resolvedAt?: string;
  notes?: string;
}

export interface ContractAmendment {
  id: string;
  title: string;
  amendmentNumber?: string;
  date: string;
  type: 'افزایش' | 'کاهش' | 'تمدید مدت' | 'اصلاح مشخصات';
  amountChange: number; // مثبت = افزایش مبلغ، منفی = کاهش مبلغ
  timeExtensionDays?: number;
  newDurationLabel?: string;
  newEndDate?: string;
  basisDocument?: string;
  reason?: string;
  approved: boolean;
  approvedDate?: string;
  approvedBy?: string;
}

export interface ProjectScheduleHistoryEntry {
  id: string;
  timestamp: string;
  stageId: string;
  stageTitle: string;
  fieldChanged: string;
  previousValue: string;
  newValue: string;
  reason?: string;
}

export interface ProjectStage {
  id: string;
  key: string;
  title: string;
  order: number;
  enabled: boolean;
  status: 'انجام‌نشده' | 'در حال انجام' | 'انجام‌شده';
  startDate?: string;
  plannedEndDate?: string;
  completedDate?: string;
  responsibleName?: string;
  progressPercent?: number;
  delayDays?: number;
  delayReason?: string;
  correctiveAction?: string;
  notes?: string;
}

export interface Project {
  id: string;
  code: string;
  title: string;
  type: ProjectType;
  location: string;
  responsibleDepartment: string;
  client: string;
  contractor: string;
  contractorPersonId?: string;
  contractorRepName?: string;
  contractorRepId?: string;
  supervisorName?: string;
  supervisorId?: string;
  consultantName?: string;
  consultantId?: string;
  relatedUnits?: string;
  contactPhone?: string;
  serviceScope?: string;
  followUpOwner?: string;
  followUpOwnerId?: string;
  plannedStartDate?: string;
  plannedEndDate?: string;
  latestActionSummary?: string;
  contractNumber: string;
  contractDate: string;
  contractAmount: number;
  initialContractAmount?: number;
  contractDuration: string;
  notificationDate: string;
  effectiveStartDate?: string;
  effectiveEndDate?: string;
  ceoOrderNumber: string;
  ceoOrderDate: string;
  ceoOrderNotes: string;
  contractAmendments?: ContractAmendment[];
  has25PercentAuthorization?: boolean;
  authorizationDocRef?: string;
  fiscalYear?: string;
  budgetCode?: string;
  fundingSource?: string;
  status: ProjectStatus;
  physicalProgress: number; // 0 to 100
  description: string;
  stages: ProjectStage[];
  scheduleHistory?: ProjectScheduleHistoryEntry[];
  overrideLogs?: OverrideAuditEntry[];
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export interface ProjectBudget {
  id: string; // same as projectId or unique
  projectId: string;
  fiscalYear?: string;
  budgetCode?: string;
  fundingSource?: string;
  approvedCredit: number; // اعتبار مصوب
  notifiedCredit: number; // اعتبار ابلاغی
  allocatedCredit: number; // اعتبار تخصیص‌یافته
  fundedCredit: number; // تأمین اعتبار
  committedAmount: number; // مبلغ تعهدشده
  submittedStatementAmount: number; // صورت‌وضعیت ارائه‌شده
  approvedStatementAmount: number; // صورت‌وضعیت تأییدشده
  allocationDate?: string; // تاریخ تخصیص اعتبار
  allocationYear?: number; // سال شمسی تفکیک ماهانه تخصیص
  monthlyAllocations?: Record<number, number>; // تفکیک ماهانه اعتبار تخصیص‌یافته (۱ تا ۱۲)
  notes: string;
  referenceComparison?: DiscrepancyComparison;
  overrideLogs?: OverrideAuditEntry[];
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export type PaymentStatusType = 'ثبت‌شده' | 'پرداخت قطعی' | 'اصلاح‌شده' | 'باطل‌شده';

export interface PaymentRecord {
  id: string;
  projectId: string;
  contractorName?: string;
  contractNumber?: string;
  statementId?: string;
  date: string;
  amount: number;
  voucherNumber: string;
  hasValidVoucher?: boolean;
  paymentStatus?: PaymentStatusType;
  statementRef: string;
  description: string;
  attachmentIds?: string[];
  originalEventId?: string;
  reversalReason?: string;
  reversedAt?: string;
  overpaymentOverrideReason?: string;
  referenceComparison?: DiscrepancyComparison;
  overrideLogs?: OverrideAuditEntry[];
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export type FinancialEventType =
  | 'approved_credit'
  | 'allocated_credit'
  | 'funded_credit'
  | 'commitment'
  | 'statement_submitted'
  | 'statement_technical_review'
  | 'statement_approved'
  | 'statement_finance_referred'
  | 'payment_recorded'
  | 'payment_reversed'
  | 'payment_amended'
  | 'contract_amendment'
  | 'document_reversal';

export interface FinancialEvent {
  id: string;
  projectId: string;
  eventType: FinancialEventType;
  eventDate: string;
  amount: number;
  statementId?: string;
  paymentId?: string;
  documentNumber?: string;
  voucherNumber?: string;
  originalEventId?: string;
  reason?: string;
  isValid?: boolean;
  provenance?: DataProvenance;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export type ProposalPriority = 'فوری' | 'بالا' | 'متوسط' | 'عادی';

export type ProposalStatus =
  | 'پیش‌نویس'
  | 'در حال بررسی'
  | 'ارسال‌شده'
  | 'مصوب'
  | 'نیاز به اصلاح';

export type ProposalEstimateBasis =
  | 'فهرست بها'
  | 'استعلام قیمت'
  | 'برآورد کارشناسی'
  | 'قرارداد مشابه'
  | 'ترکیبی';

export interface BudgetEstimateLine {
  id: string;
  title: string;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  amount: number;
  note?: string;
}

export interface ProposalImageItem {
  id: string;
  dataUrl: string;
  caption: string;
  sizeBytes: number;
  addedAt: string;
}

export interface ProposalDocumentItem {
  id: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  addedAt: string;
}

export interface BudgetProposal {
  id: string;
  fiscalYear: string;
  projectCode?: string;
  title: string;
  projectType?: ProjectType;
  location?: string;
  responsiblePerson?: string;
  startDate?: string;
  endDate?: string;
  fundingSource?: string;
  proposalStatus?: ProposalStatus;
  estimateBasis?: ProposalEstimateBasis;
  estimateSummary?: string;
  estimateItems?: BudgetEstimateLine[];
  images?: ProposalImageItem[];
  estimateDocuments?: ProposalDocumentItem[];
  description: string;
  priority: ProposalPriority;
  estimatedAmount: number;
  department: string;
  relatedProjectId?: string;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export type ActionPriority = 'فوری' | 'عادی' | 'کم';
export type ActionStatus =
  | 'در انتظار'
  | 'در حال انجام'
  | 'عقب‌افتاده'
  | 'تکمیل‌شده'
  | 'لغوشده';

export interface ActionItem {
  id: string;
  title: string;
  description: string;
  projectId?: string;
  registeredDate: string;
  dueDate?: string;
  priority: ActionPriority;
  status: ActionStatus;
  completedDate?: string;
  followUpResult: string;
  notes: string;
  attachmentIds?: string[];
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export type ProgressStatementType = 'موقت' | 'قطعی' | 'تعدیل' | string;

export type ProgressStatementStatus =
  | 'ثبت‌شده'
  | 'در کنترل'
  | 'دارای نقص'
  | 'تأیید فنی'
  | 'ارجاع مالی'
  | 'متوقف'
  | 'پرداخت‌شده'
  | 'مختومه';

export type TechnicalReviewResult =
  | 'در انتظار بررسی'
  | 'تأیید فنی'
  | 'تأیید فنی مشروط'
  | 'نیازمند رفع نقص'
  | 'عدم تأیید فنی';

export type DefectResolutionStatus =
  | 'فاقد نقص'
  | 'در دست رفع توسط پیمانکار'
  | 'رفع‌شده و تأیید مجدد'
  | 'باقی‌مانده';

export type StatementWorkflowStageKey =
  | 'supervisor'
  | 'management'
  | 'ceo_referral'
  | 'hse'
  | 'funding'
  | 'finance_referral'
  | 'final_result';

export type StatementWorkflowStageStatus =
  | 'در انتظار'
  | 'در حال بررسی'
  | 'تأییدشده'
  | 'نیازمند اصلاح'
  | 'عودت‌شده'
  | 'متوقف / عودت'
  | 'عدم نیاز';

export interface StatementWorkflowStage {
  key: StatementWorkflowStageKey;
  title: string;
  domain: 'technical' | 'management' | 'hse' | 'financial' | 'final';
  required: boolean;
  status: StatementWorkflowStageStatus;
  date?: string;
  responsibleName: string;
  responsibleRole?: string;
  notes: string;
  holdOrReturnReason?: string;
}

export interface StatementHistoryEntry {
  id: string;
  timestamp: string;
  actor: string;
  summary: string;
  statusBefore?: ProgressStatementStatus;
  statusAfter?: ProgressStatementStatus;
}

export interface ProgressStatement {
  id: string;
  projectId: string;
  // الف) مشخصات پایه
  projectCode: string;
  projectTitle: string;
  contractOrOrderNumber: string;
  contractDate?: string;
  ceoOrderNumber?: string;
  ceoOrderDate?: string;
  contractorName: string;
  budgetCode?: string;
  fiscalYear?: string;
  fundingSource?: string;
  statementNumber: string;
  statementType: ProgressStatementType;
  workPeriodFrom?: string;
  workPeriodTo?: string;
  workPeriodLabel?: string;
  receiptDate: string;
  preparationDate?: string;
  referralDate?: string;
  status: ProgressStatementStatus;
  // ب) اطلاعات مالی (قابل کنترل، شفاف و بدون فرض غیرقابل تغییر)
  initialContractAmount: number;
  contractAdjustmentAmount: number; // مثبت = افزایش قرارداد، منفی = کاهش قرارداد
  twentyFivePercentIncreaseAmount?: number; // ورود دستی اختیاری مبلغ ۲۵٪ افزایش قرارداد (بدون محاسبه خودکار)
  apply25PercentCeiling: boolean;
  has25PercentAuthorization?: boolean;
  ceilingPercent: number; // پیش‌فرض ۲۵ درصد، قابل تنظیم برای هر قرارداد
  previousStatementsTotal: number;
  currentStatementAmount: number;
  currentStatementAmountWords?: string;
  amountInWordsManualOverride?: boolean;
  prepaymentDeduction?: number; // پیش‌پرداخت
  onAccountDeduction?: number; // علی‌الحساب
  deductionsAmount: number; // کسورات قراردادی/قانونی
  deductionsNotes?: string;
  vatEnabled: boolean;
  vatRate: number; // درصد ارزش افزوده قابل تنظیم (مثلاً ۱۰)
  vatManualOverride: boolean;
  vatAmount: number;
  penaltiesAndShortfall: number; // جریمه و کسرکار (جمع یا تفکیکی)
  penaltiesAmount?: number; // جریمه
  workShortfallAmount?: number; // کسرکار
  otherDeductions: number; // سایر کسورات
  otherDeductionsNotes?: string;
  // مقادیر محاسبه‌شده (همواره شفاف و قابل بررسی مجدد)
  modifiedContractAmount: number;
  allowedCeilingAmount: number;
  cumulativeAmount: number;
  netPayableAmount: number;
  // ج) کنترل فنی و مدارک (صرفاً حیطه فنی دفتر فنی، مجزا از تأیید مالی و دستور پرداخت)
  receivedDocuments: string;
  documentReviewNotes: string;
  supervisorReport: string;
  quantityVerification: string;
  discrepanciesAndDefects: string;
  expertOpinion: string;
  technicalReviewResult: TechnicalReviewResult;
  defectResolutionStatus: DefectResolutionStatus;
  // HSE (بخش پنجم فرم رسمی)
  hseApproved?: boolean | null;
  hseFineAmount?: number;
  // د) گردش ارجاع و بررسی (۷ مرحله مستقل)
  workflowStages: StatementWorkflowStage[];
  // هـ) امضاها (قابل تنظیم با حفظ سابقه تاریخی نام‌ها و سمت‌ها)
  signatures: SignatureSnapshot[];
  stageSignatoryOverrides?: Partial<Record<string, string>>;
  // کنترل شماره تکراری، مغایرت مرجع و تاریخچه Override
  duplicateOverrideConfirmed?: boolean;
  duplicateOverrideReason?: string;
  referenceComparison?: DiscrepancyComparison;
  overrideLogs?: OverrideAuditEntry[];
  sourceBindings?: Record<string, DataProvenance>;
  // تاریخچه تغییرات و ارجاعات
  history: StatementHistoryEntry[];
  attachmentIds?: string[];
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export type DocumentCategory =
  | 'نامه وارده'
  | 'نامه صادره'
  | 'مکاتبه داخلی'
  | 'صورتجلسه'
  | 'قرارداد'
  | 'دستورکار'
  | 'صورت‌وضعیت'
  | 'پیوست'
  | string;

export type DocumentPartyRole = 'فرستنده' | 'گیرنده' | 'طرف سند';

export interface DocumentItem {
  id: string;
  category: DocumentCategory;
  systemDocumentNumber?: string; // شماره ثبت اختصاصی سامانه (خودکار ملهم از پرونده)
  documentNumber: string; // شماره نامه اتوماسیون یا سند بیرونی
  date: string;
  subject: string;
  senderOrReceiver: string;
  partyRole?: DocumentPartyRole; // تفکیک صریح نقش فرستنده، گیرنده یا طرف سند
  projectId?: string;
  budgetCode?: string; // کد بودجه‌ای مرتبط با سند یا مکاتبه
  formSubmissionId?: string;
  summary: string;
  status: 'جاری' | 'بایگانی‌شده' | 'نیازمند پیگیری';
  attachmentIds: string[];
  signatures?: SignatureSnapshot[];
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export interface AttachmentRecord {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  data: Blob;
  projectId?: string;
  documentId?: string;
  formSubmissionId?: string;
  actionId?: string;
  statementId?: string;
  paymentId?: string;
  amendmentId?: string;
  documentType?: string;
  documentNumber?: string;
  documentDate?: string;
  senderOrIssuer?: string;
  notes?: string;
  receivedDate?: string;
  reviewStatus?: 'در انتظار بررسی' | 'تأییدشده' | 'نیازمند اصلاح' | 'بایگانی‌شده';
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

// Section 13: People & Signatures (with Historical Snapshots)
export interface Person {
  id: string;
  fullName: string;
  roleTitle: string;
  department: string;
  personnelCode?: string;
  active: boolean;
  replacedByPersonId?: string;
  replacedAt?: string;
  signatureImageDataUrl?: string;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export interface SignatureSnapshot {
  id: string;
  personId?: string; // Reference only; historical text never mutates if person is edited
  snapshotFullName: string;
  snapshotRoleTitle: string;
  snapshotSignatureImage?: string;
  signedDate?: string;
  comment: string;
  isSignedConfirmed: boolean; // Explicit confirmation; naming a person alone is NOT a valid signature
}

// Section 12: Organizational Form Builder
export type FormFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'currency'
  | 'date'
  | 'select'
  | 'checkbox'
  | 'table';

export interface FormTableColumn {
  key: string;
  label: string;
  type: 'text' | 'number' | 'currency' | 'date';
}

export type FormDataBindingSource =
  | 'manual'
  | 'project'
  | 'contract'
  | 'person'
  | 'budget'
  | 'statement'
  | 'payment'
  | 'calculated'
  | 'fixed'
  | 'signature';

export type FormDocumentKind = 'فرم' | 'دستورالعمل' | 'بخشنامه' | 'راهنمای داخلی';

export interface FormInlineFieldSpec {
  key: string;
  label: string;
  fieldType: FormFieldType;
  placeholder?: string;
  options?: string[];
  widthHint?: 'sm' | 'md' | 'lg';
}

export interface FormRowFieldSpec {
  key: string;
  label: string;
  fieldType: FormFieldType;
  placeholder?: string;
  rangeEndKey?: string;
  rangeEndLabel?: string;
}

export interface FormSignatureColumnSpec {
  key: string;
  roleTitle: string;
  subtitle?: string;
  defaultName?: string;
}

export interface FormSectionBlock {
  id: string;
  kind:
    | 'heading'
    | 'text'
    | 'divider'
    | 'field'
    | 'table'
    | 'inline-paragraph'
    | 'field-row'
    | 'signature-row';
  label: string;
  content?: string;
  align?: 'right' | 'center' | 'left';
  isBold?: boolean;
  fieldKey?: string;
  fieldType?: FormFieldType;
  required?: boolean;
  options?: string[];
  columns?: FormTableColumn[];
  defaultRows?: Array<Record<string, string>>;
  totalRowLabel?: string;
  inlineFields?: FormInlineFieldSpec[];
  rowFields?: FormRowFieldSpec[];
  signatureColumns?: FormSignatureColumnSpec[];
  placeholder?: string;
  detectedFromPattern?: boolean;
  bindingSource?: FormDataBindingSource;
  bindingPath?: string;
  formulaExpression?: string;
  fixedValue?: string;
  allowManualOverride?: boolean;
}

export interface FormTemplate {
  id: string;
  code: string;
  title: string;
  workflowPurpose: string;
  documentKind?: FormDocumentKind;
  specialEditorKind?: 'official-statement-sheet' | 'cumulative-statement-sheet';
  validityDate?: string;
  originalAttachmentId?: string;
  originalFileMimeType?: string;
  description?: string;
  destinationModule?: string;
  relatedDataTypes?: string[];
  usageLocation?: string;
  restrictedProjectIds?: string[];
  outputFormats?: Array<'print' | 'pdf' | 'word' | 'excel' | 'json'>;
  workflowNotes?: string;
  isVerifiedForBinding?: boolean;
  disabled?: boolean;
  version: number;
  parentTemplateId?: string;
  sourceFileName?: string;
  blocks: FormSectionBlock[];
  defaultSignatoryCount: number;
  isReferenceForm?: boolean;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export interface FormSubmission {
  id: string;
  templateId: string;
  templateCode?: string;
  templateTitle: string;
  templateVersion: number;
  templateSnapshot?: {
    id: string;
    code: string;
    title: string;
    version: number;
    documentKind?: FormDocumentKind;
    specialEditorKind?: 'official-statement-sheet' | 'cumulative-statement-sheet';
    blocks: FormSectionBlock[];
  };
  projectId?: string;
  statementId?: string;
  systemDocumentNumber?: string;
  submissionNumber: string;
  submissionDate: string;
  values: Record<string, unknown>;
  signatures: SignatureSnapshot[];
  attachmentIds?: string[];
  overrideLogs?: OverrideAuditEntry[];
  status: 'پیش‌نویس' | 'تکمیل‌شده' | 'تأییدشده';
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export interface ActivityLog {
  id: string;
  timestamp: string;
  entityType:
    | 'project'
    | 'budget'
    | 'payment'
    | 'proposal'
    | 'action'
    | 'document'
    | 'form'
    | 'person'
    | 'backup'
    | 'sync';
  entityId: string;
  action: 'ثبت' | 'ویرایش' | 'حذف' | 'پرداخت' | 'بازیابی' | 'همگام‌سازی';
  summary: string;
  deviceId: string;
}

export type MediaLibraryCategory =
  | 'golzar-rotating'
  | 'partner-logo'
  | 'partner-photo'
  | 'general-media';

export interface GolzarImageRecord {
  id: string;
  fileName: string;
  caption: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  order: number;
  category?: MediaLibraryCategory;
  organizationName?: string;
  organizationRole?: string;
  showInRotatingGallery?: boolean;
  tags?: string;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export interface ProjectImageRecord {
  id: string; // Primary logo uses `pimg_${projectId}`; additional gallery photos use `pgal_${projectId}_...`
  projectId: string;
  role?: 'logo' | 'gallery';
  caption?: string;
  order?: number;
  sourceLibraryId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  createdAt: string;
  updatedAt: string;
  updatedByDevice: string;
}

export type AppearanceDensity = 'compact' | 'comfortable' | 'spacious';

export interface AppearanceConfig {
  presetId?: string;
  primaryColor: string; // Default #243B5A
  headerColor: string; // Default #354F73
  accentColor?: string; // Default #B99A62
  canvasColor?: string; // Default #FAF8F3
  cardSurface: string; // Default #F2EEE6
  softTint?: string; // Default #E5EBF2
  radiusPx: number; // Default 12 (6 / 12 / 16)
  density?: AppearanceDensity; // Default 'comfortable'
}

export interface LetterheadConfig {
  organizationName: string;
  unitName: string;
  subtitle: string;
  showDateAndNumber: boolean;
  showSignaturesFooter: boolean;
}

export interface StatementSignatoryDefaults {
  ceoFullName: string;
  ceoRoleTitle: string;
  managementManagerTitle: string;
  officeChiefTitle: string;
  hseChiefTitle: string;
  planningDeputyTitle: string;
  budgetChiefTitle: string;
  financeDeputyTitle: string;
  accountingOfficerTitle: string;
}

export interface AppSettings {
  id: 'app-settings';
  deviceId: string;
  deviceName: string;
  appVersion?: string;
  officialLogoDataUrl?: string;
  appearance?: AppearanceConfig;
  auth: {
    enabled: boolean; // Defaults strictly to false per Section 16
    testUsername: string; // '000' strictly for internal testing
    testPassword: string; // '000' strictly for internal testing
  };
  letterhead: LetterheadConfig;
  statementDefaults?: StatementSignatoryDefaults;
  customDocumentCategories?: string[]; // انواع سند سفارشی تعریف‌شده توسط کاربر
  processTemplates: Record<string, string[]>; // ProjectType -> enabled stage keys
  sampleDataInitialized: boolean;
  lastBackupAt?: string;
  lastSyncAt?: string;
  lastSavedAt?: string;
  updatedAt: string;
}

export type SyncEntityStore =
  | 'projects'
  | 'budgets'
  | 'payments'
  | 'financialEvents'
  | 'proposals'
  | 'actions'
  | 'documents'
  | 'progressStatements'
  | 'people'
  | 'formTemplates'
  | 'formSubmissions';

export interface SyncConflict {
  id: string;
  store: SyncEntityStore;
  recordId: string;
  recordLabel: string;
  localRecord: Record<string, unknown>;
  remoteRecord: Record<string, unknown>;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  remoteDeviceName: string;
  resolution?: 'keep-local' | 'accept-remote' | 'keep-both';
}

export interface SyncPackage {
  schemaVersion: number;
  exportedAt: string;
  sourceDeviceId: string;
  sourceDeviceName: string;
  records: Record<SyncEntityStore, Record<string, unknown>[]>;
  golzarImages?: GolzarImageRecord[];
  projectImages?: ProjectImageRecord[];
  officialLogoDataUrl?: string;
  attachmentsMeta: Array<{
    id: string;
    fileName: string;
    mimeType: string;
    size: number;
    projectId?: string;
    documentId?: string;
    actionId?: string;
    statementId?: string;
    paymentId?: string;
    amendmentId?: string;
    documentType?: string;
    documentNumber?: string;
    documentDate?: string;
    senderOrIssuer?: string;
    notes?: string;
    receivedDate?: string;
    reviewStatus?: string;
    createdAt: string;
    updatedAt: string;
    updatedByDevice: string;
    base64Data?: string;
  }>;
}

export interface FloatingWindowItem {
  id: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  minimized: boolean;
  zIndex: number;
}
