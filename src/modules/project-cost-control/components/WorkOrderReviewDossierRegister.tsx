import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  FileText,
  Filter,
  History,
  Link2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  AttachmentRecord,
  DocumentItem,
  PaymentRecord,
  ProgressStatement,
  Project,
} from '../../../types';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  generateId,
  todayIsoDate,
  toPersianDigits,
} from '../../../utils/format';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { CleanNumericInput, MoneyInput } from '../../../components/common/FormattedNumberInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import { isConfirmCancelledError, runWithConfirmBypass } from '../../../utils/globalConfirm';
import {
  computeProjectReviewLedgerRows,
  computeReviewDossierExpenseDocsTotal,
  computeReviewDossierFinancialDiscrepancies,
  computeReviewDossierReportedDocsTotal,
  createNewReviewDossier,
  detectDuplicateReviewDocuments,
  evaluateReviewDossierFinalization,
  finalizeReviewDossier,
  formatNumberFaSigned,
  formatRialFaSigned,
  getEffectiveWorkOrderItemIds,
  nextReviewDossierCaseNumber,
  openReviewDossierAmendment,
  recomputeTechnicalControlAmounts,
  returnReviewDossierToStage,
  syncFinancialsFromTechnicalAndDocs,
  validateReviewDocumentTopicAllocations,
} from '../calculations';
import {
  isAutoSyncedExecutionDossier,
  resolveTopicTitleById,
} from '../integratedWorkflow';
import {
  COMMON_MEASUREMENT_UNITS,
  ProjectCostControlLedger,
  REVIEW_APPROVAL_DECISIONS,
  REVIEW_DOSSIER_DOC_KINDS,
  REVIEW_DOSSIER_STAGES,
  REVIEW_DOSSIER_STATUSES,
  REVIEW_FINANCIAL_REFERRAL_STATUSES,
  ReviewDossierDocKind,
  ReviewDossierDocument,
  ReviewDossierDuplicateHit,
  ReviewDossierStage,
  ReviewDossierStatus,
  ReviewLedgerPeriodPreset,
  WorkOrderReviewDossier,
  WorkOrderTopicAllocation,
} from '../types';

interface WorkOrderReviewDossierRegisterProps {
  project: Project;
  ledger: ProjectCostControlLedger;
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  projectStatements: ProgressStatement[];
  projectPayments?: PaymentRecord[];
  globalSearchQuery?: string;
  initialOpenDossierId?: string | null;
  initialCreateForWorkOrderId?: string | null;
  initialSubTab?: RegisterSubTab;
  initialSectionKey?: SectionKey;
  initialSectionNonce?: number;
  onClearInitialTarget?: () => void;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void>;
  onOpenWorkOrderDetail?: (workOrderId: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  saveHandlerRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
}

type RegisterSubTab = 'cases' | 'ledger';
type CaseViewMode = 'list' | 'create' | 'workspace';
type SectionKey = 'header' | 'docs' | 'tech' | 'financial' | 'final';

function statusBadgeClass(status: ReviewDossierStatus): string {
  switch (status) {
    case 'نهایی‌شده':
      return 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]';
    case 'بسته‌شده':
      return 'border-[#C5D0DA] bg-[#EDF2F7] text-[#1D3250]';
    case 'آماده نهایی‌سازی':
      return 'border-[#B6C8DF] bg-[#EEF3F9] text-[#1D3250]';
    case 'در حال رسیدگی':
      return 'border-[#CAD6E6] bg-[#F4F7FB] text-[#243B5A]';
    case 'برگشت برای اصلاح':
    case 'متوقف':
      return 'border-[#DFB8B8] bg-[#FBF1F1] text-[#9E3B3B]';
    case 'در انتظار دریافت مدرک':
    case 'در انتظار بررسی فنی':
    case 'در انتظار تکمیل اطلاعات مالی':
      return 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]';
    default:
      return 'border-[#E2DDD2] bg-[#FAF8F3] text-[#5B6573]';
  }
}

function makeHistoryId(): string {
  return generateId('rd_hist');
}

/**
 * Formats Rial amount in Persian digits with 3-digit separator (`٬`)
 * and returns a short Toman equivalent label underneath.
 */
function formatTomanSubLabel(rialAmount: number | undefined | null): string {
  const num = Number(rialAmount);
  if (!Number.isFinite(num) || num === 0) return '۰ تومان';
  const toman = Math.round(num / 10);
  return `${formatNumberFaSigned(toman)} تومان`;
}

const RialTomanDisplay: React.FC<{
  amount: number | undefined | null;
  className?: string;
  subClassName?: string;
}> = ({ amount, className = 'font-bold text-[#1D3250]', subClassName = 'text-[10px] text-[#2D6A4F]' }) => {
  const safe = Number(amount) || 0;
  return (
    <div className="space-y-0.5 tabular-nums">
      <div className={className}>{formatRialFaSigned(safe)}</div>
      {safe !== 0 && <div className={subClassName}>معادل {formatTomanSubLabel(safe)}</div>}
    </div>
  );
};

const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

/**
 * Infers the dossier's workflow progress stage (1..6) strictly from completed data,
 * never forcing manual stage-clicking just to satisfy a gatekeeper check.
 */
function inferCompletedStage(d: WorkOrderReviewDossier): ReviewDossierStage {
  if (d.status === 'نهایی‌شده' || d.status === 'بسته‌شده') return 7;
  if (
    d.finalCheck.documentsComplete &&
    d.finalCheck.quantitiesAndAmountsReconciled &&
    d.finalCheck.discrepanciesResolved
  ) {
    return 6;
  }
  const hasFinancial =
    d.financial.expenseDocsAmount > 0 ||
    d.financial.reportedWorkAmount > 0 ||
    d.financial.reviewedWorkAmount > 0 ||
    d.financial.submittedStatementAmount > 0 ||
    d.financial.approvedStatementAmount > 0;
  if (hasFinancial) return Math.max(d.currentStage, 5) as ReviewDossierStage;
  const hasTech = Boolean(d.technical.technicalOpinion.trim()) && d.technical.reviewedQuantity > 0;
  if (hasTech) return Math.max(d.currentStage, 4) as ReviewDossierStage;
  if (d.documents.length > 0) return Math.max(d.currentStage, 2) as ReviewDossierStage;
  return d.currentStage;
}

/**
 * Maps each finalization checklist key to the exact single-page section to scroll & highlight.
 */
function mapChecklistKeyToSection(key: string): SectionKey {
  switch (key) {
    case 'header':
      return 'header';
    case 'docs':
    case 'allocations':
      return 'docs';
    case 'technical':
      return 'tech';
    case 'financial':
      return 'financial';
    case 'finalCheck':
    case 'stage':
    default:
      return 'final';
  }
}

export const WorkOrderReviewDossierRegister: React.FC<WorkOrderReviewDossierRegisterProps> = ({
  project,
  ledger,
  projectDocs,
  projectAttachments,
  projectStatements,
  projectPayments = [],
  globalSearchQuery,
  initialOpenDossierId,
  initialCreateForWorkOrderId,
  initialSubTab,
  initialSectionKey,
  initialSectionNonce = 0,
  onClearInitialTarget,
  onSaveLedger,
  onOpenWorkOrderDetail,
  onDirtyChange,
  saveHandlerRef,
}) => {
  const dossiers = ledger.reviewDossiers ?? [];
  const workOrders = ledger.workOrders ?? [];
  const items = ledger.items ?? [];
  const executionReports = ledger.executionReports ?? [];

  const [subTab, setSubTab] = useState<RegisterSubTab>('cases');
  const [returnSubTab, setReturnSubTab] = useState<RegisterSubTab>('cases');
  const [viewMode, setViewMode] = useState<CaseViewMode>('list');
  const [activeDossierId, setActiveDossierId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [highlightedSection, setHighlightedSection] = useState<SectionKey | null>(null);

  // Section refs for smooth scroll-to-fix from red checklist items
  const sectionRefs = useRef<Record<SectionKey, HTMLDivElement | null>>({
    header: null,
    docs: null,
    tech: null,
    financial: null,
    final: null,
  });
  const returnBoxRef = useRef<HTMLDivElement | null>(null);

  // List filters
  const [caseSearch, setCaseSearch] = useState('');
  const [caseStatusFilter, setCaseStatusFilter] = useState<string>('همه');
  const [caseWoFilter, setCaseWoFilter] = useState<string>('همه');

  // Create form state
  const [cWorkOrderId, setCWorkOrderId] = useState<string>('');
  const [cTopicId, setCTopicId] = useState<string>('');
  const [cContractRef, setCContractRef] = useState<string>('');
  const [cContractor, setCContractor] = useState<string>('');
  const [cResponsible, setCResponsible] = useState<string>('');
  const [cCreatedDate, setCCreatedDate] = useState<string>(todayIsoDate());
  const [cPeriodStart, setCPeriodStart] = useState<string>('');
  const [cPeriodEnd, setCPeriodEnd] = useState<string>('');
  const [cPeriodLabel, setCPeriodLabel] = useState<string>('');
  const [cDescription, setCDescription] = useState<string>('');

  // Single-page workspace draft
  const [draft, setDraft] = useState<WorkOrderReviewDossier | null>(null);

  // Document/Cost quick entry state (unified single form!)
  const [docSourceMode, setDocSourceMode] = useState<
    'manual' | 'execution-report' | 'app-document' | 'app-attachment' | 'progress-statement'
  >('manual');
  const [dKind, setDKind] = useState<ReviewDossierDocKind>('فاکتور');
  const [dTitle, setDTitle] = useState('');
  const [dNumber, setDNumber] = useState('');
  const [dExecutionDate, setDExecutionDate] = useState(todayIsoDate());
  const [dSubmissionDate, setDSubmissionDate] = useState(todayIsoDate());
  const [dQty, setDQty] = useState<number>(0);
  const [dUnit, setDUnit] = useState('عدد');
  const [dUnitPrice, setDUnitPrice] = useState<number>(0);
  const [dAmount, setDAmount] = useState<number>(0);
  const [dAmountManuallyEdited, setDAmountManuallyEdited] = useState(false);
  const [dDesc, setDDesc] = useState('');
  const [dSourceRefId, setDSourceRefId] = useState('');
  const [dAllocations, setDAllocations] = useState<WorkOrderTopicAllocation[]>([]);
  const [duplicateHits, setDuplicateHits] = useState<ReviewDossierDuplicateHit[]>([]);

  // Return & Amendment boxes
  const [returnTargetStage, setReturnTargetStage] = useState<ReviewDossierStage>(1);
  const [returnReason, setReturnReason] = useState('');
  const [showReturnBox, setShowReturnBox] = useState(false);

  const [amendmentReason, setAmendmentReason] = useState('');
  const [showAmendmentBox, setShowAmendmentBox] = useState(false);

  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);
  const [confirmDeleteDossierId, setConfirmDeleteDossierId] = useState<string | null>(null);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [pendingBackAction, setPendingBackAction] = useState<(() => void) | null>(null);

  // General Ledger filters
  const [ledgerPreset, setLedgerPreset] = useState<ReviewLedgerPeriodPreset>('all');
  const [ledgerYear, setLedgerYear] = useState<string>('1405');
  const [ledgerMonth, setLedgerMonth] = useState<number>(1);
  const [ledgerQuarter, setLedgerQuarter] = useState<number>(1);
  const [ledgerHalf, setLedgerHalf] = useState<1 | 2>(1);
  const [ledgerFromDate, setLedgerFromDate] = useState<string>('');
  const [ledgerToDate, setLedgerToDate] = useState<string>('');
  const [ledgerWoFilter, setLedgerWoFilter] = useState<string>('');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');

  const woById = useMemo(() => new Map(workOrders.map((w) => [w.id, w])), [workOrders]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const jumpToSection = (key: SectionKey) => {
    const el = sectionRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedSection(key);
      window.setTimeout(() => {
        setHighlightedSection((prev) => (prev === key ? null : prev));
      }, 2200);
    }
  };

  // Auto-calculate document amount when quantity & unit price are entered
  const handleDocQtyChange = (nextQty: number | undefined) => {
    const q = nextQty ?? 0;
    setDQty(q);
    if (!dAmountManuallyEdited && q > 0 && dUnitPrice > 0) {
      setDAmount(q * dUnitPrice);
    }
  };

  const handleDocUnitPriceChange = (nextPrice: number) => {
    setDUnitPrice(nextPrice);
    if (!dAmountManuallyEdited && dQty > 0 && nextPrice > 0) {
      setDAmount(dQty * nextPrice);
    }
  };

  // Handle deep-link from WorkOrderDetail
  useEffect(() => {
    if (initialOpenDossierId) {
      const found = dossiers.find((d) => d.id === initialOpenDossierId);
      if (found) {
        setReturnSubTab('cases');
        setSubTab('cases');
        setActiveDossierId(found.id);
        setDraft(structuredClone(found));
        setDUnit(found.technical.unit || 'عدد');
        setViewMode('workspace');
        setFeedback(null);
      }
      onClearInitialTarget?.();
    } else if (initialCreateForWorkOrderId) {
      const wo = woById.get(initialCreateForWorkOrderId);
      setSubTab('cases');
      setCWorkOrderId(initialCreateForWorkOrderId);
      setCTopicId(wo ? getEffectiveWorkOrderItemIds(wo)[0] || '' : '');
      setCContractor(wo?.executorName || project.contractor || '');
      setCResponsible(wo?.responsibleName || project.supervisorName || '');
      setCCreatedDate(todayIsoDate());
      setCPeriodStart('');
      setCPeriodEnd('');
      setCPeriodLabel('');
      setCDescription('');
      setCContractRef('');
      setViewMode('create');
      setFeedback(null);
      onClearInitialTarget?.();
    }
  }, [initialOpenDossierId, initialCreateForWorkOrderId]);

  const lastHandledSectionNonceRef = useRef<number>(0);

  // Handle deep-link from Global Search directly into 'ledger' tab or numbered dossier section (e.g. ۴. مبالغ نهایی تفکیک‌شده)
  useEffect(() => {
    if (!initialSectionNonce || lastHandledSectionNonceRef.current === initialSectionNonce) return;
    lastHandledSectionNonceRef.current = initialSectionNonce;
    if (initialSubTab === 'ledger') {
      setSubTab('ledger');
      setViewMode('list');
      setFeedback(null);
      onClearInitialTarget?.();
      return;
    }
    setSubTab('cases');
    if (initialSectionKey) {
      const targetDossier =
        dossiers.find((d) => d.id === activeDossierId) ??
        dossiers.find((d) => d.status !== 'بسته‌شده') ??
        dossiers[0] ??
        null;
      if (targetDossier) {
        setReturnSubTab('cases');
        setActiveDossierId(targetDossier.id);
        setDraft(structuredClone(targetDossier));
        setDUnit(targetDossier.technical.unit || 'عدد');
        setViewMode('workspace');
        setFeedback(null);
        const targetKey = initialSectionKey;
        const timer = window.setTimeout(() => {
          jumpToSection(targetKey);
          onClearInitialTarget?.();
        }, 120);
        return () => window.clearTimeout(timer);
      }
      setViewMode('list');
      setFeedback({
        ok: true,
        text: 'برای نمایش بخش «۴. مبالغ نهایی تفکیک‌شده» و سایر بخش‌های پرونده رسیدگی، ابتدا یک پرونده رسیدگی ایجاد یا انتخاب کنید.',
      });
    }
    onClearInitialTarget?.();
  }, [initialSectionNonce, initialSubTab, initialSectionKey]);

  const showToast = (ok: boolean, text: string) => {
    setFeedback({ ok, text });
  };

  const openCreateForm = (preselectedWoId?: string) => {
    const woId = preselectedWoId || (workOrders[0]?.id ?? '');
    const wo = woById.get(woId);
    setCWorkOrderId(woId);
    setCTopicId(wo?.itemId || '');
    setCContractor(wo?.executorName || project.contractor || '');
    setCResponsible(wo?.responsibleName || project.supervisorName || '');
    setCContractRef('');
    setCCreatedDate(todayIsoDate());
    setCPeriodStart('');
    setCPeriodEnd('');
    setCPeriodLabel('');
    setCDescription('');
    setFeedback(null);
    setSubTab('cases');
    setViewMode('create');
  };

  const openDossierWorkspace = (
    d: WorkOrderReviewDossier,
    originSubTab: RegisterSubTab = 'cases'
  ) => {
    setReturnSubTab(originSubTab);
    setActiveDossierId(d.id);
    setDraft(structuredClone(d));
    setDUnit(d.technical.unit || 'عدد');
    setShowReturnBox(false);
    setReturnReason('');
    setShowAmendmentBox(false);
    setAmendmentReason('');
    setDuplicateHits([]);
    setFeedback(null);
    setSubTab('cases');
    setViewMode('workspace');
  };

  const persistDossier = async (
    updated: WorkOrderReviewDossier,
    successText?: string
  ): Promise<boolean> => {
    setBusy(true);
    try {
      const nextList = dossiers.some((d) => d.id === updated.id)
        ? dossiers.map((d) => (d.id === updated.id ? updated : d))
        : [updated, ...dossiers];
      await onSaveLedger({
        ...ledger,
        reviewDossiers: nextList,
        updatedAt: new Date().toISOString(),
      });
      setDraft(structuredClone(updated));
      if (successText) showToast(true, successText);
      return true;
    } catch (err) {
      if (isConfirmCancelledError(err)) {
        return false;
      }
      showToast(false, err instanceof Error ? err.message : 'خطا در ذخیره پرونده رسیدگی.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const wo = woById.get(cWorkOrderId);
    if (!wo) {
      showToast(false, 'لطفاً یک دستورکار معتبر انتخاب کنید.');
      return;
    }
    if (!cPeriodLabel.trim()) {
      showToast(false, 'ثبت عنوان دوره رسیدگی (مثلاً آذر ۱۴۰۵) الزامی است.');
      return;
    }
    if (!cResponsible.trim()) {
      showToast(false, 'ثبت نام مسئول پیگیری پرونده الزامی است.');
      return;
    }
    if (!cDescription.trim()) {
      showToast(false, 'ثبت شرح کار و توضیحات پرونده الزامی است.');
      return;
    }
    const woTopicIds = getEffectiveWorkOrderItemIds(wo);
    const topic = cTopicId
      ? itemById.get(cTopicId)
      : woTopicIds[0]
        ? itemById.get(woTopicIds[0])
        : undefined;
    const caseNumber = nextReviewDossierCaseNumber(dossiers, project.code);
    const created = createNewReviewDossier({
      id: generateId('rdos'),
      caseNumber,
      projectId: project.id,
      projectTitle: project.title,
      workOrder: wo,
      itemId: topic?.id,
      topicTitle: topic?.title,
      contractOrAmendmentRef: cContractRef.trim() || undefined,
      contractorName: cContractor.trim(),
      responsibleName: cResponsible.trim(),
      createdDate: cCreatedDate || todayIsoDate(),
      periodStart: cPeriodStart || undefined,
      periodEnd: cPeriodEnd || undefined,
      periodLabel: cPeriodLabel.trim(),
      description: cDescription.trim(),
      actor: cResponsible.trim(),
    });
    const ok = await persistDossier(created, `پرونده ${caseNumber} تشکیل شد. اکنون هزینه و مدارک را همین‌جا ثبت کنید.`);
    if (ok) {
      setActiveDossierId(created.id);
      setDUnit(created.technical.unit || 'عدد');
      setViewMode('workspace');
    }
  };

  const isLocked = Boolean(
    draft && (draft.status === 'نهایی‌شده' || draft.status === 'بسته‌شده') && !draft.isAmendmentOpen
  );

  // Unified Document / Cost entry
  const resetDocForm = () => {
    setDTitle('');
    setDNumber('');
    setDExecutionDate(todayIsoDate());
    setDSubmissionDate(todayIsoDate());
    setDQty(0);
    setDUnit(draft?.technical.unit || 'عدد');
    setDUnitPrice(0);
    setDAmount(0);
    setDAmountManuallyEdited(false);
    setDDesc('');
    setDSourceRefId('');
    setDAllocations([]);
    setDuplicateHits([]);
  };

  const handleSelectExistingSource = (mode: typeof docSourceMode, refId: string) => {
    setDSourceRefId(refId);
    setDuplicateHits([]);
    if (!refId) return;

    if (mode === 'execution-report') {
      const rep = executionReports.find((r) => r.id === refId);
      if (rep) {
        setDKind('گزارش انجام کار');
        setDTitle(`گزارش اجرا شماره ${toPersianDigits(rep.reportNumber)}`);
        setDNumber(rep.reportNumber);
        setDExecutionDate(rep.reportDate || todayIsoDate());
        setDSubmissionDate(todayIsoDate());
        setDQty(rep.quantity);
        setDUnit(rep.unit || 'عدد');
        setDUnitPrice(rep.unitCost || 0);
        setDAmount(rep.computedAmount || 0);
        setDAmountManuallyEdited(false);
        setDDesc(rep.description || '');
      }
    } else if (mode === 'app-document') {
      const doc = projectDocs.find((d) => d.id === refId);
      if (doc) {
        setDKind(doc.category === 'صورت‌جلسه' ? 'صورت‌جلسه' : 'مکاتبه');
        setDTitle(doc.subject || doc.documentNumber || 'سند پرونده');
        setDNumber(doc.documentNumber || doc.systemDocumentNumber || '');
        setDExecutionDate(doc.date || todayIsoDate());
        setDSubmissionDate(doc.date || todayIsoDate());
        setDAmount(0);
        setDDesc(doc.summary || '');
      }
    } else if (mode === 'app-attachment') {
      const att = projectAttachments.find((a) => a.id === refId);
      if (att) {
        setDKind('پیوست');
        setDTitle(att.fileName);
        setDNumber(att.documentNumber || '');
        setDExecutionDate(att.documentDate || att.createdAt?.slice(0, 10) || todayIsoDate());
        setDSubmissionDate(att.receivedDate || todayIsoDate());
        setDDesc(att.notes || '');
      }
    } else if (mode === 'progress-statement') {
      const st = projectStatements.find((s) => s.id === refId);
      if (st) {
        setDKind('صورت‌وضعیت');
        setDTitle(`صورت‌وضعیت ${st.statementType} شماره ${toPersianDigits(st.statementNumber)}`);
        setDNumber(st.statementNumber);
        setDExecutionDate(st.workPeriodTo || st.receiptDate || todayIsoDate());
        setDSubmissionDate(st.receiptDate || todayIsoDate());
        setDAmount(st.currentStatementAmount || 0);
        setDAmountManuallyEdited(true);
        setDDesc(st.workPeriodLabel || '');
      }
    }
  };

  const handleAddDocument = async (forceAllowDuplicate = false) => {
    if (!draft) return;
    if (!dTitle.trim()) {
      showToast(false, 'لطفاً عنوان هزینه یا مدرک را وارد کنید.');
      return;
    }
    const effectiveAmount =
      dAmount > 0 ? dAmount : dQty > 0 && dUnitPrice > 0 ? dQty * dUnitPrice : 0;

    if (dAllocations.length > 0) {
      const v = validateReviewDocumentTopicAllocations(dAllocations, effectiveAmount);
      if (!v.valid) {
        showToast(false, v.error || 'تخصیص موضوعی سند نامعتبر است.');
        return;
      }
    }

    const candidate: Omit<ReviewDossierDocument, 'id' | 'addedAt'> = {
      kind: dKind,
      title: dTitle.trim(),
      documentNumber: dNumber.trim() || undefined,
      documentDate: dExecutionDate || dSubmissionDate || todayIsoDate(),
      executionDate: dExecutionDate || undefined,
      submissionDate: dSubmissionDate || undefined,
      amount: effectiveAmount > 0 ? effectiveAmount : undefined,
      quantity: dQty > 0 ? dQty : undefined,
      unitPrice: dUnitPrice > 0 ? dUnitPrice : undefined,
      unit: dQty > 0 ? dUnit.trim() || 'عدد' : undefined,
      description: dDesc.trim() || undefined,
      sourceRefType: docSourceMode,
      sourceRefId: docSourceMode !== 'manual' && dSourceRefId ? dSourceRefId : undefined,
      topicAllocations: dAllocations.length > 0 ? dAllocations : undefined,
      addedBy: draft.responsibleName || undefined,
    };

    const hits = detectDuplicateReviewDocuments(draft.documents, candidate);
    if (hits.length > 0 && !forceAllowDuplicate) {
      setDuplicateHits(hits);
      showToast(
        false,
        `هشدار: ${toPersianDigits(hits.length)} مدرک مشابه یافت شد. در صورت اطمینان گزینه «ثبت آگاهانه» را بزنید.`
      );
      return;
    }

    const newDoc: ReviewDossierDocument = {
      ...candidate,
      id: generateId('rdoc'),
      addedAt: new Date().toISOString(),
    };

    const linkedDocumentIds = new Set(draft.linkedDocumentIds);
    const linkedStatementIds = new Set(draft.linkedStatementIds);
    const linkedExecutionReportIds = new Set(draft.linkedExecutionReportIds);

    if (newDoc.sourceRefType === 'app-document' && newDoc.sourceRefId) {
      linkedDocumentIds.add(newDoc.sourceRefId);
    } else if (newDoc.sourceRefType === 'progress-statement' && newDoc.sourceRefId) {
      linkedStatementIds.add(newDoc.sourceRefId);
    } else if (newDoc.sourceRefType === 'execution-report' && newDoc.sourceRefId) {
      linkedExecutionReportIds.add(newDoc.sourceRefId);
    }

    const nextDocs = [...draft.documents, newDoc];
    const autoExpenseTotal = computeReviewDossierExpenseDocsTotal(nextDocs);
    const autoReported = computeReviewDossierReportedDocsTotal(nextDocs);

    const nextFinancial = {
      ...draft.financial,
      // Auto-sync expense documents sum & reported work sum when docs are added!
      expenseDocsAmount: autoExpenseTotal > 0 ? autoExpenseTotal : draft.financial.expenseDocsAmount,
      reportedWorkAmount:
        newDoc.kind === 'گزارش انجام کار'
          ? autoReported.totalAmount
          : draft.financial.reportedWorkAmount,
      submittedStatementAmount:
        newDoc.kind === 'صورت‌وضعیت' && newDoc.amount
          ? newDoc.amount
          : draft.financial.submittedStatementAmount,
    };

    const nextTechnical = recomputeTechnicalControlAmounts({
      ...draft.technical,
      reportedQuantity:
        newDoc.kind === 'گزارش انجام کار'
          ? autoReported.totalQuantity
          : draft.technical.reportedQuantity,
    });

    const draftWithUpdates: WorkOrderReviewDossier = {
      ...draft,
      documents: nextDocs,
      linkedDocumentIds: Array.from(linkedDocumentIds),
      linkedStatementIds: Array.from(linkedStatementIds),
      linkedExecutionReportIds: Array.from(linkedExecutionReportIds),
      technical: nextTechnical,
      financial: nextFinancial,
      status: draft.status === 'پیش‌نویس' ? 'در حال رسیدگی' : draft.status,
      updatedAt: new Date().toISOString(),
    };
    draftWithUpdates.currentStage = inferCompletedStage(draftWithUpdates);
    draftWithUpdates.history = [
      {
        id: makeHistoryId(),
        timestamp: new Date().toISOString(),
        actor: draft.responsibleName || undefined,
        action: forceAllowDuplicate ? 'ثبت مدرک با تأیید تکراری' : `ثبت ${newDoc.kind}`,
        summary: `${newDoc.title}${newDoc.amount ? ` — ${formatRialFaSigned(newDoc.amount)}` : ''}`,
      },
      ...draft.history,
    ];

    const ok = await persistDossier(
      draftWithUpdates,
      `«${newDoc.title}» ثبت شد و جمع‌ها خودکار به‌روزرسانی شدند.`
    );
    if (ok) resetDocForm();
  };

  const handleDeleteDocument = async (docId: string) => {
    if (!draft) return;
    const target = draft.documents.find((d) => d.id === docId);
    const nextDocs = draft.documents.filter((d) => d.id !== docId);
    const nextExpenseTotal = computeReviewDossierExpenseDocsTotal(nextDocs);
    const nextReported = computeReviewDossierReportedDocsTotal(nextDocs);

    const stillLinkedExecIds = new Set(
      nextDocs
        .filter((d) => d.sourceRefType === 'execution-report' && d.sourceRefId)
        .map((d) => d.sourceRefId as string)
    );
    const nextLinkedExecutionReportIds =
      target?.sourceRefType === 'execution-report' &&
      target.sourceRefId &&
      !stillLinkedExecIds.has(target.sourceRefId)
        ? draft.linkedExecutionReportIds.filter((id) => id !== target.sourceRefId)
        : draft.linkedExecutionReportIds;

    const isReportDoc = target?.kind === 'گزارش انجام کار';
    const nextTechnical = isReportDoc
      ? recomputeTechnicalControlAmounts({
          ...draft.technical,
          reportedQuantity: nextReported.totalQuantity,
        })
      : draft.technical;

    const updated: WorkOrderReviewDossier = {
      ...draft,
      documents: nextDocs,
      linkedExecutionReportIds: nextLinkedExecutionReportIds,
      technical: nextTechnical,
      financial: {
        ...draft.financial,
        expenseDocsAmount: nextExpenseTotal,
        ...(isReportDoc ? { reportedWorkAmount: nextReported.totalAmount } : {}),
      },
      history: [
        {
          id: makeHistoryId(),
          timestamp: new Date().toISOString(),
          action: 'حذف مدرک از پرونده',
          summary: target ? `${target.kind}: ${target.title}` : docId,
        },
        ...draft.history,
      ],
      updatedAt: new Date().toISOString(),
    };
    await runWithConfirmBypass(() =>
      persistDossier(
        updated,
        isReportDoc
          ? 'مدرک حذف و جمع اسناد هزینه و کارکرد گزارش‌شده به‌روزرسانی شد.'
          : 'مدرک حذف و جمع اسناد هزینه به‌روزرسانی شد.'
      )
    );
    setConfirmDeleteDocId(null);
  };

  /**
   * Smart non-spamming save:
   * - If stage OR status changed -> records a clean transition entry in history.
   * - If saving edits on the SAME stage & status -> coalesces into the single latest
   *   'به‌روزرسانی اطلاعات' entry instead of spamming duplicate rows!
   */
  const handleSaveAllChanges = async (): Promise<boolean> => {
    if (!draft) return false;
    for (const doc of draft.documents) {
      if (doc.topicAllocations && doc.topicAllocations.length > 0) {
        const v = validateReviewDocumentTopicAllocations(doc.topicAllocations, doc.amount);
        if (!v.valid) {
          showToast(false, `تخصیص موضوعی سند «${doc.title}» نامعتبر است: ${v.error}`);
          return false;
        }
      }
    }
    const stored = dossiers.find((d) => d.id === draft.id);
    const inferredStage = inferCompletedStage(draft);
    const nextStatus: ReviewDossierStatus =
      draft.status !== 'متوقف' &&
      draft.status !== 'نهایی‌شده' &&
      draft.status !== 'بسته‌شده' &&
      inferredStage === 6 &&
      draft.status !== 'برگشت برای اصلاح'
        ? 'آماده نهایی‌سازی'
        : draft.status;

    const prevStage = stored?.currentStage ?? draft.currentStage;
    const prevStatus = stored?.status ?? draft.status;
    const stageChanged = inferredStage !== prevStage;
    const statusChanged = nextStatus !== prevStatus;
    const now = new Date().toISOString();

    let nextHistory = [...draft.history];
    if (stageChanged || statusChanged) {
      nextHistory = [
        {
          id: makeHistoryId(),
          timestamp: now,
          actor: draft.responsibleName || undefined,
          action: stageChanged
            ? `تغییر مرحله (${toPersianDigits(prevStage)} ← ${toPersianDigits(inferredStage)})`
            : `تغییر وضعیت به «${nextStatus}»`,
          fromStage: prevStage,
          toStage: inferredStage,
          fromStatus: prevStatus,
          toStatus: nextStatus,
          summary: `مرحله ${toPersianDigits(inferredStage)} — وضعیت: ${nextStatus}`,
        },
        ...nextHistory,
      ];
    } else if (nextHistory[0]?.action === 'به‌روزرسانی اطلاعات پرونده') {
      // Coalesce repeated saves so history stays clean!
      nextHistory[0] = {
        ...nextHistory[0],
        timestamp: now,
        summary: `آخرین ذخیره در مرحله ${toPersianDigits(inferredStage)} (${nextStatus})`,
      };
    } else {
      nextHistory = [
        {
          id: makeHistoryId(),
          timestamp: now,
          actor: draft.responsibleName || undefined,
          action: 'به‌روزرسانی اطلاعات پرونده',
          toStage: inferredStage,
          toStatus: nextStatus,
          summary: `آخرین ذخیره در مرحله ${toPersianDigits(inferredStage)} (${nextStatus})`,
        },
        ...nextHistory,
      ];
    }

    const updated: WorkOrderReviewDossier = {
      ...draft,
      currentStage: inferredStage,
      status: nextStatus,
      technical: recomputeTechnicalControlAmounts(draft.technical),
      history: nextHistory,
      updatedAt: now,
    };
    return await persistDossier(updated, 'تغییرات پرونده با موفقیت ذخیره شد.');
  };

  const hasCreateDirty =
    viewMode === 'create' &&
    Boolean(
      cWorkOrderId ||
        cPeriodLabel.trim() ||
        cContractor.trim() ||
        cResponsible.trim() ||
        cDescription.trim() ||
        cContractRef.trim()
    );

  const hasQuickDocDraftDirty =
    viewMode === 'workspace' &&
    !isLocked &&
    Boolean(dTitle.trim() || dNumber.trim() || dQty > 0 || dAmount > 0 || dDesc.trim());

  const hasWorkspaceDraftDirty = useMemo(() => {
    if (viewMode !== 'workspace' || !draft || isLocked) return false;
    const stored = dossiers.find((d) => d.id === draft.id);
    if (!stored) return false;
    return JSON.stringify(draft) !== JSON.stringify(stored);
  }, [viewMode, draft, isLocked, dossiers]);

  const isRegisterDirty = hasCreateDirty || hasWorkspaceDraftDirty || hasQuickDocDraftDirty;

  useEffect(() => {
    onDirtyChange?.(isRegisterDirty);
  }, [isRegisterDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!saveHandlerRef) return;
    saveHandlerRef.current =
      viewMode === 'workspace' && !isLocked && hasWorkspaceDraftDirty
        ? handleSaveAllChanges
        : null;
    return () => {
      if (saveHandlerRef) saveHandlerRef.current = null;
    };
  });

  const requestGuardedBack = (action: () => void) => {
    if (isRegisterDirty) {
      setPendingBackAction(() => action);
      return;
    }
    action();
  };

  const handleReturnStage = async () => {
    if (!draft) return;
    const res = returnReviewDossierToStage(
      draft,
      returnTargetStage,
      returnReason,
      draft.responsibleName || undefined
    );
    if (!res.ok) {
      showToast(false, res.error || 'خطا در برگشت پرونده.');
      return;
    }
    const ok = await persistDossier(
      res.dossier,
      `پرونده با ثبت دلیل به مرحله ${toPersianDigits(returnTargetStage)} برگشت داده شد.`
    );
    if (ok) {
      setShowReturnBox(false);
      setReturnReason('');
    }
  };

  const handleFinalizeConfirm = async () => {
    if (!draft) return;
    // First ensure stage is auto-evaluated cleanly if all fields are completed
    const prepared: WorkOrderReviewDossier = {
      ...draft,
      currentStage: inferCompletedStage(draft),
    };
    const res = finalizeReviewDossier(prepared, prepared.responsibleName || undefined, {
      projectStatements,
      projectPayments,
      executionReports,
    });
    setConfirmFinalizeOpen(false);
    if (!res.ok) {
      const detail = res.blockers?.[0] ? ` (${res.blockers[0]})` : '';
      showToast(false, `${res.error || 'امکان نهایی‌سازی وجود ندارد.'}${detail}`);
      return;
    }
    if (res.alreadyFinalized) {
      showToast(true, 'این پرونده قبلاً در دفتر کل ثبت شده است (بدون دوباره‌شماری).');
      return;
    }
    await persistDossier(
      res.dossier,
      `پرونده نهایی شد و با شناسه ${res.dossier.ledgerTransfer?.transferId} به دفتر کل منتقل گردید.`
    );
  };

  const handleCloseDossier = async () => {
    if (!draft || draft.status !== 'نهایی‌شده') return;
    const now = new Date().toISOString();
    const updated: WorkOrderReviewDossier = {
      ...draft,
      status: 'بسته‌شده',
      history: [
        {
          id: makeHistoryId(),
          timestamp: now,
          action: 'بستن پرونده نهایی‌شده',
          fromStatus: draft.status,
          toStatus: 'بسته‌شده',
          summary: `پرونده ${draft.caseNumber} در وضعیت «بسته‌شده» بایگانی شد.`,
        },
        ...draft.history,
      ],
      updatedAt: now,
    };
    await persistDossier(updated, 'پرونده بسته و بایگانی شد.');
  };

  const handleOpenAmendment = async () => {
    if (!draft) return;
    const res = openReviewDossierAmendment(
      draft,
      amendmentReason,
      draft.responsibleName || undefined
    );
    if (!res.ok) {
      showToast(false, res.error || 'خطا در باز کردن اصلاحیه.');
      return;
    }
    const ok = await persistDossier(
      res.dossier,
      `اصلاحیه نسخه ${toPersianDigits(res.dossier.revision)} با حفظ کامل سابقه قبلی باز شد.`
    );
    if (ok) {
      setShowAmendmentBox(false);
      setAmendmentReason('');
    }
  };

  const handleDeleteDossier = async (id: string) => {
    setBusy(true);
    try {
      await runWithConfirmBypass(() =>
        onSaveLedger({
          ...ledger,
          reviewDossiers: dossiers.filter((d) => d.id !== id),
          updatedAt: new Date().toISOString(),
        })
      );
      setConfirmDeleteDossierId(null);
      if (activeDossierId === id) {
        setDraft(null);
        setActiveDossierId(null);
        setViewMode('list');
      }
      showToast(true, 'پرونده پیش‌نویس حذف شد.');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoFillFinancials = () => {
    if (!draft) return;
    setDraft(syncFinancialsFromTechnicalAndDocs(draft));
    showToast(true, 'مبالغ تفکیک‌شده از مدارک و کنترل فنی بارگذاری شد. در صورت نیاز بررسی و ذخیره کنید.');
  };

  const handleSyncFromExecutionReports = () => {
    if (!draft) return;
    const woReports = executionReports.filter(
      (r) =>
        r.workOrderId === draft.workOrderId &&
        r.projectId === draft.projectId &&
        r.status === 'تأیید فنی'
    );
    if (woReports.length === 0) {
      showToast(false, 'هنوز گزارش اجرای «تأیید فنی» برای این دستورکار ثبت نشده است.');
      return;
    }
    const approvedQty = woReports.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
    const approvedAmt = woReports.reduce((s, r) => s + (Number(r.computedAmount) || 0), 0);
    const weightedRate = approvedQty > 0 ? Math.round(approvedAmt / approvedQty) : draft.technical.unitRate;
    const stageExpTotal = woReports.reduce(
      (s, r) =>
        s +
        (r.expenseDocs ?? []).reduce((es, ed) => es + (Number(ed.amount) || 0), 0),
      0
    );
    const existingDocExpTotal = computeReviewDossierExpenseDocsTotal(draft.documents);
    const nextTech = recomputeTechnicalControlAmounts({
      ...draft.technical,
      reportedQuantity: approvedQty,
      reviewedQuantity: approvedQty,
      acceptedQuantity: approvedQty,
      rejectedQuantity: 0,
      unitRate: weightedRate,
      unit: woReports[0].unit || draft.technical.unit || 'عدد',
    });
    const linkedIds = Array.from(
      new Set([...(draft.linkedExecutionReportIds ?? []), ...woReports.map((r) => r.id)])
    );
    setDraft({
      ...draft,
      linkedExecutionReportIds: linkedIds,
      technical: nextTech,
      financial: {
        ...draft.financial,
        expenseDocsAmount: Math.max(existingDocExpTotal, stageExpTotal, draft.financial.expenseDocsAmount),
        reportedWorkAmount: approvedAmt,
        reviewedWorkAmount: approvedAmt,
        acceptedWorkAmount: approvedAmt,
      },
    });
    showToast(true, `${toPersianDigits(woReports.length)} مرحله تأییدشده اجرا بدون ورود دوباره به پرونده رسیدگی همگام شد.`);
  };

  // Derived data
  const effectiveCaseQuery = `${globalSearchQuery || ''} ${caseSearch}`.trim().toLowerCase();
  const filteredCases = useMemo(() => {
    return dossiers
      .filter((d) => {
        if (caseStatusFilter !== 'همه' && d.status !== caseStatusFilter) return false;
        if (caseWoFilter !== 'همه' && d.workOrderId !== caseWoFilter) return false;
        if (effectiveCaseQuery) {
          const hay = `${d.caseNumber} ${d.workOrderNumber} ${d.topicTitle || ''} ${d.contractorName} ${d.periodLabel} ${d.description}`.toLowerCase();
          if (!hay.includes(effectiveCaseQuery)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [dossiers, caseStatusFilter, caseWoFilter, effectiveCaseQuery]);

  const ledgerSummary = useMemo(
    () =>
      computeProjectReviewLedgerRows(
        project.id,
        dossiers,
        {
          preset: ledgerPreset,
          jalaliYear: ledgerYear,
          jalaliMonth: ledgerMonth,
          jalaliQuarter: ledgerQuarter,
          jalaliHalf: ledgerHalf,
          fromDate: ledgerFromDate || undefined,
          toDate: ledgerToDate || undefined,
          workOrderId: ledgerWoFilter || undefined,
          searchQuery: ledgerSearch || globalSearchQuery || undefined,
        },
        { items, workOrders }
      ),
    [
      project.id,
      dossiers,
      items,
      workOrders,
      ledgerPreset,
      ledgerYear,
      ledgerMonth,
      ledgerQuarter,
      ledgerHalf,
      ledgerFromDate,
      ledgerToDate,
      ledgerWoFilter,
      ledgerSearch,
      globalSearchQuery,
    ]
  );

  const finalizedCount = dossiers.filter(
    (d) => (d.status === 'نهایی‌شده' || d.status === 'بسته‌شده') && d.ledgerTransfer
  ).length;

  const finalizationCheck = useMemo(
    () =>
      draft
        ? evaluateReviewDossierFinalization(
            {
              ...draft,
              currentStage: inferCompletedStage(draft),
            },
            {
              projectStatements,
              projectPayments,
              executionReports,
            }
          )
        : null,
    [draft, projectStatements, projectPayments, executionReports]
  );

  const draftExpenseDocsTotal = useMemo(
    () => (draft ? computeReviewDossierExpenseDocsTotal(draft.documents) : 0),
    [draft]
  );
  const draftReportedDocsSummary = useMemo(
    () =>
      draft
        ? computeReviewDossierReportedDocsTotal(draft.documents)
        : { totalQuantity: 0, totalAmount: 0, count: 0 },
    [draft]
  );

  const ringClass = (key: SectionKey) =>
    highlightedSection === key
      ? 'ring-2 ring-[#9E3B3B] border-[#9E3B3B] bg-[#FFFDFD]'
      : 'border-[#E2DDD2] bg-white';

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE7DC] pb-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5 text-[#243B5A]" />
          <h3 className="text-sm font-bold text-[#1D3250]">
            رسیدگی و دفتر کل کارکرد
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#DCD6C8] bg-[#FAF8F3] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                if (subTab === 'cases' && viewMode === 'list') return;
                requestGuardedBack(() => {
                  setSubTab('cases');
                  setViewMode('list');
                  setReturnSubTab('cases');
                });
              }}
              className={`rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                subTab === 'cases'
                  ? 'bg-[#243B5A] text-white'
                  : 'text-[#526071] hover:text-[#1D3250]'
              }`}
            >
              پرونده‌ها ({toPersianDigits(dossiers.length)})
            </button>
            <button
              type="button"
              onClick={() => {
                if (subTab === 'ledger') return;
                requestGuardedBack(() => {
                  setSubTab('ledger');
                  setViewMode('list');
                });
              }}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                subTab === 'ledger'
                  ? 'bg-[#243B5A] text-white'
                  : 'text-[#526071] hover:text-[#1D3250]'
              }`}
            >
              <BookOpenCheck className="h-3.5 w-3.5" />
              دفتر کل ({toPersianDigits(finalizedCount)})
            </button>
          </div>
          {subTab === 'cases' && viewMode !== 'create' && (
            <button
              type="button"
              onClick={() => openCreateForm()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
            >
              <FilePlus2 className="h-4 w-4" />
              ثبت پرونده جدید
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
            feedback.ok
              ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
              : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#9E3B3B]'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            بستن
          </button>
        </div>
      )}

      {/* ==================== TAB A: CASES LIST ==================== */}
      {subTab === 'cases' && viewMode === 'list' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3 md:grid-cols-4">
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
              <input
                type="text"
                value={caseSearch}
                onChange={(e) => setCaseSearch(e.target.value)}
                placeholder="جستجو در شماره پرونده، دستورکار، مجری، دوره..."
                className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-white pr-8 pl-2.5 text-xs"
              />
            </div>
            <select
              value={caseWoFilter}
              onChange={(e) => setCaseWoFilter(e.target.value)}
              className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
            >
              <option value="همه">همه دستورکارها</option>
              {workOrders.map((wo) => (
                <option key={wo.id} value={wo.id}>
                  {toPersianDigits(wo.letterNumber || wo.internalNumber || wo.id)} — {wo.title || wo.occasion || 'بدون عنوان'}
                </option>
              ))}
            </select>
            <select
              value={caseStatusFilter}
              onChange={(e) => setCaseStatusFilter(e.target.value)}
              className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
            >
              <option value="همه">همه وضعیت‌ها</option>
              {REVIEW_DOSSIER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          {filteredCases.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D5CFC2] bg-[#FAF8F3] p-8 text-center text-xs text-[#64707D]">
              {workOrders.length === 0
                ? 'ابتدا حداقل یک دستورکار در بخش «دستورکارها» ثبت کنید.'
                : 'پرونده رسیدگی مستقلی ثبت نشده است. با ثبت کارکرد در هر دستورکار، ردیف دفتر کل خودکار ایجاد می‌شود؛ دکمه «ثبت پرونده جدید» صرفاً برای موارد اختیاری است.'}
            </div>
          ) : (
            <>
            <div className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] px-3 py-2 text-[11px] text-[#1D3250]">
              ثبت کارکرد و هزینه از داخل هر دستورکار به‌صورت خودکار در <strong>دفتر کل</strong> درج می‌شود؛ تشکیل دستی پرونده رسیدگی <strong>اختیاری</strong> (صرفاً برای موارد استثنایی یا اصلاحیه کنترل‌شده) است.
            </div>
            <div className="overflow-x-auto rounded-xl border border-[#E2DDD2]">
              <table className="w-full min-w-[880px] text-right text-xs">
                <thead className="border-b border-[#E2DDD2] bg-[#F5F2EB] text-[#263448]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">شماره پرونده</th>
                    <th className="px-3 py-2.5 font-semibold">دستورکار</th>
                    <th className="px-3 py-2.5 font-semibold">دوره</th>
                    <th className="px-3 py-2.5 font-semibold">وضعیت</th>
                    <th className="px-3 py-2.5 font-semibold">اسناد</th>
                    <th className="px-3 py-2.5 font-semibold">جمع اسناد هزینه</th>
                    <th className="px-3 py-2.5 font-semibold">تأییدشده</th>
                    <th className="px-3 py-2.5 font-semibold">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DC] bg-white">
                  {filteredCases.map((d) => (
                    <tr key={d.id} className="hover:bg-[#FAF8F3]">
                      <td className="px-3 py-2.5 font-bold text-[#1D3250] tabular-nums">
                        <div>{toPersianDigits(d.caseNumber)}</div>
                        {isAutoSyncedExecutionDossier(d) && (
                          <div className="mt-0.5 text-[10px] font-medium text-[#2D6A4F]">
                            همگام‌سازی خودکار از کارکرد دستورکار
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {toPersianDigits(d.workOrderNumber)}
                      </td>
                      <td className="px-3 py-2.5">{toPersianDigits(d.periodLabel)}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[10.5px] font-semibold ${statusBadgeClass(
                            d.status
                          )}`}
                        >
                          {d.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {toPersianDigits(d.documents.length)}
                      </td>
                      <td className="px-3 py-2.5">
                        <RialTomanDisplay amount={d.financial.expenseDocsAmount} />
                      </td>
                      <td className="px-3 py-2.5">
                        <RialTomanDisplay
                          amount={d.financial.approvedStatementAmount}
                          className="font-bold text-[#1E4D38]"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDossierWorkspace(d, 'cases')}
                            className="rounded border border-[#243B5A] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                          >
                            {d.status === 'نهایی‌شده' || d.status === 'بسته‌شده'
                              ? 'مشاهده'
                              : 'باز کردن'}
                          </button>
                          {!d.ledgerTransfer && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDossierId(d.id)}
                              className="rounded p-1 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                              title="حذف پیش‌نویس"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      )}

      {/* ==================== CREATE FORM (CLEAN & FAST) ==================== */}
      {subTab === 'cases' && viewMode === 'create' && (
        <form
          onSubmit={handleCreateSubmit}
          className="space-y-4 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4"
        >
          <div className="flex items-center justify-between border-b border-[#E2DDD2] pb-2.5">
            <h4 className="text-xs font-bold text-[#1D3250]">ثبت پرونده رسیدگی جدید</h4>
            <button
              type="button"
              onClick={() => requestGuardedBack(() => setViewMode('list'))}
              className="inline-flex items-center gap-1 rounded border border-[#D7D2C6] bg-white px-2.5 py-1 text-xs font-semibold text-[#526071] hover:text-[#1D3250] cursor-pointer"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              بازگشت به فهرست پرونده‌ها
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
            <div>
              <label className="mb-1 block text-[11px] font-medium">دستورکار مرتبط *</label>
              <select
                value={cWorkOrderId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setCWorkOrderId(nextId);
                  const wo = woById.get(nextId);
                  if (wo) {
                    setCTopicId(getEffectiveWorkOrderItemIds(wo)[0] || '');
                    if (!cContractor) setCContractor(wo.executorName || '');
                    if (!cResponsible) setCResponsible(wo.responsibleName || '');
                  }
                }}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                required
              >
                <option value="">— انتخاب دستورکار —</option>
                {workOrders.map((wo) => (
                  <option key={wo.id} value={wo.id}>
                    {toPersianDigits(wo.letterNumber || wo.internalNumber || wo.id)} — {wo.title || wo.occasion || 'بدون عنوان'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">عنوان دوره رسیدگی *</label>
              <input
                type="text"
                value={cPeriodLabel}
                onChange={(e) => setCPeriodLabel(e.target.value)}
                placeholder="مثلاً دی ۱۴۰۵ — نوبت اول"
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">مسئول پیگیری *</label>
              <input
                type="text"
                value={cResponsible}
                onChange={(e) => setCResponsible(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">مجری / پیمانکار</label>
              <input
                type="text"
                value={cContractor}
                onChange={(e) => setCContractor(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">تاریخ تشکیل</label>
              <JalaliDateInput
                value={cCreatedDate}
                onChange={setCCreatedDate}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium">موضوع مرتبط (اختیاری)</label>
              <select
                value={cTopicId}
                onChange={(e) => setCTopicId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              >
                <option value="">— انتخاب نشده —</option>
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="mb-1 block text-[11px] font-medium">شرح کار *</label>
              <textarea
                rows={2}
                value={cDescription}
                onChange={(e) => setCDescription(e.target.value)}
                className="w-full rounded-lg border border-[#CEC8BA] bg-white p-2.5 text-xs"
                required
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => requestGuardedBack(() => setViewMode('list'))}
              className="rounded-lg border border-[#CEC8BA] bg-white px-4 py-2 text-xs font-semibold text-[#526071] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={busy || workOrders.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              ایجاد پرونده و ادامه
            </button>
          </div>
        </form>
      )}

      {/* ==================== SINGLE-PAGE SIMPLIFIED WORKSPACE ==================== */}
      {subTab === 'cases' && viewMode === 'workspace' && draft && (
        <div className="space-y-4">
          {/* Sticky-style Clean Action Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  requestGuardedBack(() => {
                    setViewMode('list');
                    setSubTab(returnSubTab);
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#CAD6E6] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1D3250] hover:bg-[#E5EBF2] cursor-pointer"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                {returnSubTab === 'ledger'
                  ? 'بازگشت به دفتر کل'
                  : 'بازگشت به فهرست پرونده‌ها'}
              </button>
              <span className="text-sm font-bold text-[#1D3250] tabular-nums">
                {toPersianDigits(draft.caseNumber)}
              </span>
              <span className="rounded border border-[#DCD6C8] bg-white px-2 py-0.5 text-[11px] tabular-nums">
                دستورکار: {toPersianDigits(draft.workOrderNumber)}
              </span>
              <span
                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(
                  draft.status
                )}`}
              >
                {draft.status}
              </span>
              {isLocked && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E4D38]">
                  <Lock className="h-3.5 w-3.5" />
                  در دفتر کل
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenWorkOrderDetail && (
                <button
                  type="button"
                  onClick={() => onOpenWorkOrderDetail(draft.workOrderId)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#CAD6E6] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1D3250] cursor-pointer"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  دستورکار
                </button>
              )}
              {!isLocked && draft.currentStage > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setReturnTargetStage((draft.currentStage - 1) as ReviewDossierStage);
                    setShowReturnBox((prev) => {
                      const next = !prev;
                      if (next) {
                        window.requestAnimationFrame(() =>
                          returnBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                        );
                      }
                      return next;
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-2.5 py-1.5 text-[11px] font-semibold text-[#9E3B3B] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  برگشت پرونده
                </button>
              )}
              {!isLocked && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveAllChanges}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  ذخیره تغییرات
                </button>
              )}
              {isLocked && !isAutoSyncedExecutionDossier(draft) && (
                <button
                  type="button"
                  onClick={() => setShowAmendmentBox((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] px-2.5 py-1.5 text-[11px] font-semibold text-[#785616] cursor-pointer"
                >
                  اصلاحیه کنترل‌شده
                </button>
              )}
            </div>
          </div>

          {/* Return Box (inline inside dossier — NEVER navigates away!) */}
          {showReturnBox && !isLocked && (
            <div
              ref={returnBoxRef}
              className="space-y-2 rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] p-3 text-xs"
            >
              <div className="font-bold text-[#9E3B3B]">
                برگشت پرونده به مرحله قبل (با ثبت دلیل در تاریخچه — بدون خروج از پرونده)
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                <select
                  value={returnTargetStage}
                  onChange={(e) => setReturnTargetStage(Number(e.target.value) as ReviewDossierStage)}
                  className="h-9 rounded-lg border border-[#DFB8B8] bg-white px-2.5 text-xs"
                >
                  {REVIEW_DOSSIER_STAGES.filter((s) => s.stage < draft.currentStage).map((s) => (
                    <option key={s.stage} value={s.stage}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="دلیل برگشت پرونده (اجباری)..."
                  className="h-9 rounded-lg border border-[#DFB8B8] bg-white px-2.5 text-xs md:col-span-2"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowReturnBox(false)}
                  className="rounded border border-[#D7D2C6] bg-white px-3 py-1 text-[11px] cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={handleReturnStage}
                  disabled={busy}
                  className="rounded bg-[#9E3B3B] px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  تأیید برگشت
                </button>
              </div>
            </div>
          )}

          {/* Amendment Box */}
          {showAmendmentBox && isLocked && (
            <div className="space-y-2 rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] p-3 text-xs">
              <div className="font-bold text-[#785616]">
                اصلاحیه کنترل‌شده روی پرونده نهایی‌شده (نسخه قبلی حفظ می‌شود)
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={amendmentReason}
                  onChange={(e) => setAmendmentReason(e.target.value)}
                  placeholder="دلیل اصلاحیه (اجباری)..."
                  className="h-9 flex-1 rounded-lg border border-[#E6D3A7] bg-white px-2.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleOpenAmendment}
                  disabled={busy}
                  className="rounded bg-[#785616] px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                >
                  باز کردن اصلاحیه
                </button>
              </div>
            </div>
          )}

          {/* Quick 1-line jump strip */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                { key: 'header', label: '۱. مشخصات' },
                { key: 'docs', label: `۲. ثبت هزینه و مدارک (${toPersianDigits(draft.documents.length)})` },
                { key: 'tech', label: '۳. کنترل فنی' },
                { key: 'financial', label: '۴. مبالغ نهایی' },
                { key: 'final', label: '۵. نهایی‌سازی و دفتر کل' },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => jumpToSection(item.key)}
                className="rounded-lg border border-[#DCD6C8] bg-[#FAF8F3] px-2.5 py-1 font-medium text-[#243B5A] hover:border-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* ===== CARD 1: HEADER ===== */}
          <div
            ref={(el) => {
              sectionRefs.current.header = el;
            }}
            className={`space-y-3 rounded-xl border p-4 text-xs transition-all ${ringClass('header')}`}
          >
            <h4 className="font-bold text-[#1D3250]">۱. مشخصات پرونده</h4>
            {(() => {
              const discrepancies = computeReviewDossierFinancialDiscrepancies(
                draft,
                projectStatements,
                projectPayments
              );
              if (discrepancies.length === 0) return null;
              return (
                <div className="space-y-1.5 rounded-lg border border-[#E6C27A] bg-[#FDF6E4] px-3 py-2.5 text-[11px] text-[#7A520D]">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>مغایرت با دفتر صورت‌وضعیت‌ها و کنترل فنی</span>
                  </div>
                  <ul className="list-disc space-y-1 pr-5">
                    {discrepancies.map((d) => (
                      <li key={d.field}>{d.message}</li>
                    ))}
                  </ul>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium">وضعیت</label>
                <select
                  disabled={isLocked}
                  value={draft.status}
                  onChange={(e) => {
                    const next = e.target.value as ReviewDossierStatus;
                    if (next === 'نهایی‌شده' || next === 'بسته‌شده') {
                      showToast(false, 'تغییر وضعیت به «نهایی‌شده» یا «بسته‌شده» فقط از طریق دکمه نهایی‌سازی و کنترل تطبیق مجاز است.');
                      return;
                    }
                    setDraft({ ...draft, status: next });
                  }}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs disabled:bg-[#F5F2EB]"
                >
                  {REVIEW_DOSSIER_STATUSES.map((s) => (
                    <option
                      key={s}
                      value={s}
                      disabled={!isLocked && (s === 'نهایی‌شده' || s === 'بسته‌شده')}
                    >
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">موضوع مرتبط</label>
                <div className="flex h-9 items-center rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] px-2.5 text-xs font-medium text-[#1D3250]">
                  {resolveTopicTitleById({
                    explicitTitle: draft.topicTitle,
                    itemId: draft.itemId,
                    linkedItemIds: draft.linkedItemIds,
                    workOrder: woById.get(draft.workOrderId),
                    items,
                  }).topicTitle}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">دوره رسیدگی</label>
                <input
                  disabled={isLocked}
                  type="text"
                  value={draft.periodLabel}
                  onChange={(e) => setDraft({ ...draft, periodLabel: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">مسئول پیگیری</label>
                <input
                  disabled={isLocked}
                  type="text"
                  value={draft.responsibleName}
                  onChange={(e) => setDraft({ ...draft, responsibleName: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">مجری / پیمانکار</label>
                <input
                  disabled={isLocked}
                  type="text"
                  value={draft.contractorName}
                  onChange={(e) => setDraft({ ...draft, contractorName: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">تاریخ تشکیل</label>
                <JalaliDateInput
                  disabled={isLocked}
                  value={draft.createdDate}
                  onChange={(val) => setDraft({ ...draft, createdDate: val })}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">قرارداد / الحاقیه</label>
                <input
                  disabled={isLocked}
                  type="text"
                  value={draft.contractOrAmendmentRef || ''}
                  onChange={(e) => setDraft({ ...draft, contractOrAmendmentRef: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
              <div className="md:col-span-3">
                <label className="mb-1 block text-[11px] font-medium">شرح کار</label>
                <textarea
                  disabled={isLocked}
                  rows={2}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className="w-full rounded-lg border border-[#CEC8BA] p-2 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
            </div>
          </div>

          {/* ===== CARD 2: UNIFIED COST & DOCUMENTS REGISTRATION (ALL IN ONE!) ===== */}
          <div
            ref={(el) => {
              sectionRefs.current.docs = el;
            }}
            className={`space-y-4 rounded-xl border p-4 text-xs transition-all ${ringClass('docs')}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-[#1D3250]">
                ۲. ثبت هزینه، گزارش انجام کار و مدارک (همه در یک بخش)
              </h4>
              <span className="text-[11px] text-[#64707D]">
                تاریخ اجرا، تاریخ ارسال، مقدار و مبلغ خودکار محاسبه می‌شوند.
              </span>
            </div>

            {/* Live Totals Strip with Persian digits + Toman */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-2.5">
                <div className="text-[10.5px] text-[#64707D]">تعداد کل مدارک و گزارش‌ها</div>
                <div className="mt-0.5 text-sm font-bold text-[#1D3250] tabular-nums">
                  {toPersianDigits(draft.documents.length)} مورد
                </div>
              </div>
              <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] p-2.5">
                <div className="text-[10.5px] text-[#1D3250]">جمع اسناد هزینه و فاکتورها</div>
                <RialTomanDisplay amount={draftExpenseDocsTotal} />
              </div>
              <div className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-2.5">
                <div className="text-[10.5px] text-[#785616]">جمع گزارش‌های انجام کار ({toPersianDigits(draftReportedDocsSummary.count)})</div>
                <RialTomanDisplay
                  amount={draftReportedDocsSummary.totalAmount}
                  className="font-bold text-[#785616]"
                />
              </div>
            </div>

            {!isLocked && (
              <div className="space-y-3 rounded-lg border border-[#DCD6C8] bg-[#FAF8F3] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#1D3250]">افزودن هزینه / فاکتور / گزارش کار:</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { id: 'manual', label: 'ثبت مستقیم' },
                        { id: 'execution-report', label: 'از گزارش اجرا' },
                        { id: 'app-document', label: 'از مکاتبات/صورت‌جلسه' },
                        { id: 'app-attachment', label: 'از پیوست‌ها' },
                        { id: 'progress-statement', label: 'از صورت‌وضعیت' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setDocSourceMode(m.id);
                          setDSourceRefId('');
                          setDuplicateHits([]);
                        }}
                        className={`rounded border px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
                          docSourceMode === m.id
                            ? 'border-[#243B5A] bg-[#243B5A] text-white'
                            : 'border-[#CEC8BA] bg-white text-[#526071]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {docSourceMode !== 'manual' && (
                  <select
                    value={dSourceRefId}
                    onChange={(e) => handleSelectExistingSource(docSourceMode, e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                  >
                    <option value="">— انتخاب رکورد موجود بدون کپی دوباره —</option>
                    {docSourceMode === 'execution-report' &&
                      executionReports
                        .filter((r) => r.workOrderId === draft.workOrderId)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            گزارش {toPersianDigits(r.reportNumber)} ({formatJalaliDate(r.reportDate)}) — {formatRialFaSigned(r.computedAmount)}
                          </option>
                        ))}
                    {docSourceMode === 'app-document' &&
                      projectDocs.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.category} — {toPersianDigits(d.documentNumber || '')} {d.subject}
                        </option>
                      ))}
                    {docSourceMode === 'app-attachment' &&
                      projectAttachments.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.fileName} {a.documentNumber ? `(${toPersianDigits(a.documentNumber)})` : ''}
                        </option>
                      ))}
                    {docSourceMode === 'progress-statement' &&
                      projectStatements.map((s) => (
                        <option key={s.id} value={s.id}>
                          صورت‌وضعیت {s.statementType} شماره {toPersianDigits(s.statementNumber)} — {formatRialFaSigned(s.currentStatementAmount)}
                        </option>
                      ))}
                  </select>
                )}

                <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">نوع مدرک / هزینه</label>
                    <select
                      value={dKind}
                      onChange={(e) => setDKind(e.target.value as ReviewDossierDocKind)}
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
                    >
                      {REVIEW_DOSSIER_DOC_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium">عنوان هزینه / گزارش *</label>
                    <input
                      type="text"
                      value={dTitle}
                      onChange={(e) => setDTitle(e.target.value)}
                      placeholder="مثلاً فاکتور خرید مصالح یا گزارش کار دوره اول"
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">شماره سند</label>
                    <input
                      type="text"
                      value={dNumber}
                      onChange={(e) => setDNumber(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">تاریخ اجرا</label>
                    <JalaliDateInput
                      value={dExecutionDate}
                      onChange={setDExecutionDate}
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">تاریخ ارسال مدارک</label>
                    <JalaliDateInput
                      value={dSubmissionDate}
                      onChange={setDSubmissionDate}
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">مقدار / تعداد</label>
                    <CleanNumericInput
                      value={dQty || ''}
                      allowDecimal
                      unitLabel={dUnit}
                      onValueChange={(num) => handleDocQtyChange(num)}
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">واحد</label>
                    <input
                      list="rd-units-list"
                      type="text"
                      value={dUnit}
                      onChange={(e) => setDUnit(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                    />
                    <datalist id="rd-units-list">
                      {COMMON_MEASUREMENT_UNITS.map((u) => (
                        <option key={u} value={u} />
                      ))}
                    </datalist>
                  </div>
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium">
                      نرخ واحد (ریال) — اختیاری برای محاسبه خودکار
                    </label>
                    <MoneyInput
                      value={dUnitPrice || ''}
                      unit="ریال"
                      onValueChange={(num) => handleDocUnitPriceChange(num)}
                      placeholder="مثلاً ۵۰۰٬۰۰۰"
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium">
                      مبلغ کل (ریال){!dAmountManuallyEdited && dQty > 0 && dUnitPrice > 0 ? ' — محاسبه‌شده خودکار' : ''}
                    </label>
                    <MoneyInput
                      value={dAmount || ''}
                      unit="ریال"
                      onValueChange={(num) => {
                        setDAmountManuallyEdited(num > 0);
                        setDAmount(num);
                      }}
                      placeholder="مثلاً ۱۲٬۰۰۰٬۰۰۰"
                      className="h-9 w-full rounded-lg border border-[#243B5A] bg-white px-2.5 text-xs font-semibold"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <input
                      type="text"
                      value={dDesc}
                      onChange={(e) => setDDesc(e.target.value)}
                      placeholder="توضیحات تکمیلی..."
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
                    />
                  </div>
                </div>

                {duplicateHits.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] p-2.5 text-[11px] text-[#9E3B3B]">
                    <div className="flex items-center gap-1 font-bold">
                      <AlertTriangle className="h-4 w-4" />
                      <span>هشدار احتمال تکراری بودن مدرک:</span>
                    </div>
                    {duplicateHits.map((h) => (
                      <div key={h.existingDocId}>
                        • «{h.existingTitle}» — {h.reason}
                      </div>
                    ))}
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDuplicateHits([])}
                        className="rounded border border-[#CEC8BA] bg-white px-2.5 py-1 text-[#526071] cursor-pointer"
                      >
                        انصراف
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddDocument(true)}
                        className="rounded bg-[#9E3B3B] px-2.5 py-1 font-semibold text-white cursor-pointer"
                      >
                        ثبت آگاهانه
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleAddDocument(false)}
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    ثبت در این پرونده
                  </button>
                </div>
              </div>
            )}

            {/* Attached Documents Table */}
            {draft.documents.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-[#E2DDD2]">
                <table className="w-full min-w-[780px] text-right text-xs">
                  <thead className="border-b border-[#E2DDD2] bg-[#F5F2EB]">
                    <tr>
                      <th className="px-2.5 py-2 font-semibold">نوع</th>
                      <th className="px-2.5 py-2 font-semibold">عنوان / شماره</th>
                      <th className="px-2.5 py-2 font-semibold">تاریخ اجرا</th>
                      <th className="px-2.5 py-2 font-semibold">تاریخ ارسال</th>
                      <th className="px-2.5 py-2 font-semibold">مقدار</th>
                      <th className="px-2.5 py-2 font-semibold">مبلغ (ریال / تومان)</th>
                      {!isLocked && <th className="px-2.5 py-2 font-semibold">حذف</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7DC]">
                    {draft.documents.map((doc) => (
                      <tr key={doc.id}>
                        <td className="px-2.5 py-2">{doc.kind}</td>
                        <td className="px-2.5 py-2">
                          <div className="font-medium text-[#1D3250]">{toPersianDigits(doc.title)}</div>
                          {doc.documentNumber && (
                            <div className="text-[10px] text-[#64707D] tabular-nums">
                              شماره: {toPersianDigits(doc.documentNumber)}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-2 tabular-nums">
                          {formatJalaliDate(doc.executionDate || doc.documentDate)}
                        </td>
                        <td className="px-2.5 py-2 tabular-nums">
                          {doc.submissionDate ? formatJalaliDate(doc.submissionDate) : '—'}
                        </td>
                        <td className="px-2.5 py-2 tabular-nums">
                          {doc.quantity !== undefined
                            ? `${formatNumberFaSigned(doc.quantity)} ${doc.unit || ''}`
                            : '—'}
                        </td>
                        <td className="px-2.5 py-2">
                          {doc.amount !== undefined ? <RialTomanDisplay amount={doc.amount} /> : '—'}
                        </td>
                        {!isLocked && (
                          <td className="px-2.5 py-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDocId(doc.id)}
                              className="rounded p-1 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* ===== CARD 3A: TECHNICAL CONTROL ===== */}
          <div
            ref={(el) => {
              sectionRefs.current.tech = el;
            }}
            className={`space-y-3 rounded-xl border p-4 text-xs transition-all ${ringClass('tech')}`}
          >
            <h4 className="font-bold text-[#1D3250]">۳. کنترل فنی کارکرد</h4>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium">واحد اندازه‌گیری *</label>
                <input
                  disabled={isLocked}
                  type="text"
                  value={draft.technical.unit}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      technical: { ...draft.technical, unit: e.target.value },
                    })
                  }
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-medium">نرخ واحد (ریال)</label>
                <MoneyInput
                  disabled={isLocked}
                  value={draft.technical.unitRate || ''}
                  unit="ریال"
                  showNumericToman
                  onValueChange={(num) =>
                    setDraft({
                      ...draft,
                      technical: recomputeTechnicalControlAmounts({
                        ...draft.technical,
                        unitRate: num,
                      }),
                    })
                  }
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">مقدار گزارش‌شده</label>
                <CleanNumericInput
                  disabled={isLocked}
                  value={draft.technical.reportedQuantity || ''}
                  allowDecimal
                  unitLabel={draft.technical.unit}
                  onValueChange={(num) =>
                    setDraft({
                      ...draft,
                      technical: recomputeTechnicalControlAmounts({
                        ...draft.technical,
                        reportedQuantity: num ?? 0,
                      }),
                    })
                  }
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">مقدار بررسی‌شده</label>
                <CleanNumericInput
                  disabled={isLocked}
                  value={draft.technical.reviewedQuantity || ''}
                  allowDecimal
                  unitLabel={draft.technical.unit}
                  onValueChange={(num) =>
                    setDraft({
                      ...draft,
                      technical: recomputeTechnicalControlAmounts({
                        ...draft.technical,
                        reviewedQuantity: num ?? 0,
                      }),
                    })
                  }
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#1E4D38]">قابل قبول</label>
                  <CleanNumericInput
                    disabled={isLocked}
                    value={draft.technical.acceptedQuantity || ''}
                    allowDecimal
                    showWords={false}
                    onValueChange={(num) =>
                      setDraft({
                        ...draft,
                        technical: recomputeTechnicalControlAmounts({
                          ...draft.technical,
                          acceptedQuantity: num ?? 0,
                        }),
                      })
                    }
                    className="h-9 w-full rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-2 text-xs disabled:bg-[#F5F2EB]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#9E3B3B]">مردود</label>
                  <CleanNumericInput
                    disabled={isLocked}
                    value={draft.technical.rejectedQuantity || ''}
                    allowDecimal
                    showWords={false}
                    onValueChange={(num) =>
                      setDraft({
                        ...draft,
                        technical: recomputeTechnicalControlAmounts({
                          ...draft.technical,
                          rejectedQuantity: num ?? 0,
                        }),
                      })
                    }
                    className="h-9 w-full rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-2 text-xs disabled:bg-[#F5F2EB]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-2.5">
                <div className="text-[10.5px] text-[#64707D]">مبلغ گزارش‌شده (خودکار)</div>
                <RialTomanDisplay amount={draft.technical.computedReportedAmount} />
              </div>
              <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] p-2.5">
                <div className="text-[10.5px] text-[#1D3250]">مبلغ بررسی‌شده (خودکار)</div>
                <RialTomanDisplay amount={draft.technical.computedReviewedAmount} />
              </div>
              <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-2.5">
                <div className="text-[10.5px] text-[#1E4D38]">مبلغ قابل قبول (خودکار)</div>
                <RialTomanDisplay
                  amount={draft.technical.computedAcceptedAmount}
                  className="font-bold text-[#1E4D38]"
                />
              </div>
              <div className="rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] p-2.5">
                <div className="text-[10.5px] text-[#9E3B3B]">مبلغ مردود (خودکار)</div>
                <RialTomanDisplay
                  amount={
                    draft.technical.computedRejectedAmount ??
                    (Number(draft.technical.rejectedQuantity) || 0) *
                      (Number(draft.technical.unitRate) || 0)
                  }
                  className="font-semibold text-[#9E3B3B]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium">نظر فنی دفتر فنی *</label>
              <textarea
                disabled={isLocked}
                rows={2}
                value={draft.technical.technicalOpinion}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    technical: { ...draft.technical, technicalOpinion: e.target.value },
                  })
                }
                placeholder="جمع‌بندی فنی کارکرد تحویل‌شده..."
                className="w-full rounded-lg border border-[#CEC8BA] p-2 text-xs disabled:bg-[#F5F2EB]"
              />
            </div>
          </div>

          {/* ===== CARD 3B: SEPARATED FINAL AMOUNTS ===== */}
          <div
            ref={(el) => {
              sectionRefs.current.financial = el;
            }}
            className={`space-y-3 rounded-xl border p-4 text-xs transition-all ${ringClass('financial')}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-[#1D3250]">۴. مبالغ نهایی تفکیک‌شده</h4>
              {!isLocked && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSyncFromExecutionReports}
                    className="rounded-lg border border-[#2D6A4F] bg-[#EEF6F1] px-2.5 py-1 text-[11px] font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] cursor-pointer"
                  >
                    همگام‌سازی از مراحل تأییدشده اجرا
                  </button>
                  <button
                    type="button"
                    onClick={handleAutoFillFinancials}
                    className="rounded-lg border border-[#243B5A] bg-[#EEF3F9] px-2.5 py-1 text-[11px] font-semibold text-[#1D3250] cursor-pointer"
                  >
                    بارگذاری خودکار از مدارک و کنترل فنی
                  </button>
                </div>
              )}
            </div>

            {!isLocked &&
              (() => {
                const techCalc = recomputeTechnicalControlAmounts(draft.technical);
                const mismatches: string[] = [];
                if (
                  techCalc.computedReportedAmount > 0 &&
                  Math.abs((draft.financial.reportedWorkAmount || 0) - techCalc.computedReportedAmount) > 1
                ) {
                  mismatches.push(
                    `گزارش‌شده (فنی: ${formatRialFaSigned(techCalc.computedReportedAmount)} / مالی: ${formatRialFaSigned(draft.financial.reportedWorkAmount || 0)})`
                  );
                }
                if (
                  techCalc.computedReviewedAmount > 0 &&
                  Math.abs((draft.financial.reviewedWorkAmount || 0) - techCalc.computedReviewedAmount) > 1
                ) {
                  mismatches.push(
                    `بررسی‌شده (فنی: ${formatRialFaSigned(techCalc.computedReviewedAmount)} / مالی: ${formatRialFaSigned(draft.financial.reviewedWorkAmount || 0)})`
                  );
                }
                if (
                  techCalc.computedAcceptedAmount > 0 &&
                  Math.abs((draft.financial.acceptedWorkAmount || 0) - techCalc.computedAcceptedAmount) > 1
                ) {
                  mismatches.push(
                    `قابل‌قبول (فنی: ${formatRialFaSigned(techCalc.computedAcceptedAmount)} / مالی: ${formatRialFaSigned(draft.financial.acceptedWorkAmount || 0)})`
                  );
                }
                if (mismatches.length === 0) return null;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6C27A] bg-[#FDF6E4] px-3 py-2 text-[11px] text-[#7A520D]">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <div>
                        <div className="font-bold">عدم همگامی مبالغ کنترل فنی با مبالغ نهایی (مانع نهایی‌سازی و انتقال به دفتر کل)</div>
                        <div className="mt-0.5">{mismatches.join(' · ')}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleAutoFillFinancials}
                      className="rounded-md border border-[#7A520D]/40 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#7A520D] hover:bg-[#FAF1D9] cursor-pointer"
                    >
                      همگام‌سازی مبالغ مالی با کنترل فنی
                    </button>
                  </div>
                );
              })()}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-4">
              {(
                [
                  { key: 'expenseDocsAmount', label: 'مبلغ اسناد هزینه (ریال)' },
                  { key: 'reportedWorkAmount', label: 'کارکرد گزارش‌شده (ریال)' },
                  { key: 'reviewedWorkAmount', label: 'کارکرد بررسی‌شده (ریال)' },
                  { key: 'acceptedWorkAmount', label: 'کارکرد قابل‌قبول (ریال)' },
                  { key: 'submittedStatementAmount', label: 'صورت‌وضعیت ارائه‌شده (ریال)' },
                  { key: 'approvedStatementAmount', label: 'صورت‌وضعیت تأییدشده (ریال)' },
                ] as const
              ).map((field) => (
                <div key={field.key}>
                  <label className="mb-1 block text-[11px] font-medium">{field.label}</label>
                  <MoneyInput
                    disabled={isLocked}
                    displayZero
                    value={draft.financial[field.key] ?? 0}
                    unit="ریال"
                    onValueChange={(num) =>
                      setDraft({
                        ...draft,
                        financial: {
                          ...draft.financial,
                          [field.key]: Math.max(0, num),
                        },
                      })
                    }
                    className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-[#ECE7DC] pt-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-[10.5px] font-medium">تأیید دفتر فنی</label>
                <select
                  disabled={isLocked}
                  value={draft.financial.technicalOfficeApproval}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      financial: {
                        ...draft.financial,
                        technicalOfficeApproval: e.target.value as WorkOrderReviewDossier['financial']['technicalOfficeApproval'],
                      },
                    })
                  }
                  className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs disabled:bg-[#F5F2EB]"
                >
                  {REVIEW_APPROVAL_DECISIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-medium">تأیید ناظر</label>
                <select
                  disabled={isLocked}
                  value={draft.financial.supervisorApproval}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      financial: {
                        ...draft.financial,
                        supervisorApproval: e.target.value as WorkOrderReviewDossier['financial']['supervisorApproval'],
                      },
                    })
                  }
                  className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs disabled:bg-[#F5F2EB]"
                >
                  {REVIEW_APPROVAL_DECISIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-medium">تأیید امور مالی</label>
                <select
                  disabled={isLocked}
                  value={draft.financial.financeApproval}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      financial: {
                        ...draft.financial,
                        financeApproval: e.target.value as WorkOrderReviewDossier['financial']['financeApproval'],
                      },
                    })
                  }
                  className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs disabled:bg-[#F5F2EB]"
                >
                  {REVIEW_APPROVAL_DECISIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* ===== CARD 4: FINAL CHECK & CLICKABLE FINALIZATION GATE ===== */}
          <div
            ref={(el) => {
              sectionRefs.current.final = el;
            }}
            className={`space-y-4 rounded-xl border p-4 text-xs transition-all ${ringClass('final')}`}
          >
            <h4 className="font-bold text-[#1D3250]">۵. کنترل نهایی و انتقال به دفتر کل پروژه</h4>

            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              {(
                [
                  { key: 'documentsComplete', label: 'مدارک و مستندات کامل است.' },
                  { key: 'quantitiesAndAmountsReconciled', label: 'مقادیر و مبالغ تطبیق داده شده‌اند.' },
                  { key: 'discrepanciesResolved', label: 'مغایرت‌ها تعیین تکلیف شده‌اند.' },
                ] as const
              ).map((chk) => {
                const financialBlocked = Boolean(
                  finalizationCheck &&
                    !finalizationCheck.checklist.find((c) => c.key === 'financial')?.ok
                );
                const needsFinancialOk =
                  chk.key === 'quantitiesAndAmountsReconciled' ||
                  chk.key === 'discrepanciesResolved';
                const blockedByMismatch = !isLocked && needsFinancialOk && financialBlocked;
                return (
                  <label
                    key={chk.key}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${
                      blockedByMismatch
                        ? 'border-[#DFB8B8] bg-[#FBF1F1] text-[#9E3B3B] cursor-not-allowed'
                        : 'border-[#E2DDD2] bg-[#FAF8F3] cursor-pointer'
                    }`}
                  >
                    <input
                      disabled={isLocked || blockedByMismatch}
                      type="checkbox"
                      checked={draft.finalCheck[chk.key]}
                      onChange={(e) => {
                        if (blockedByMismatch && e.target.checked) {
                          showToast(false, 'تا زمانی که مغایرت مالی/فنی در بخش ۴ برطرف نشود، امکان تأیید تطبیق وجود ندارد.');
                          return;
                        }
                        setDraft({
                          ...draft,
                          finalCheck: { ...draft.finalCheck, [chk.key]: e.target.checked },
                        });
                      }}
                      className="accent-[#1E4D38]"
                    />
                    <span>{chk.label}</span>
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium">وضعیت ارجاع مالی</label>
                <select
                  disabled={isLocked}
                  value={draft.finalCheck.financialReferralStatus}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      finalCheck: {
                        ...draft.finalCheck,
                        financialReferralStatus: e.target.value as WorkOrderReviewDossier['finalCheck']['financialReferralStatus'],
                      },
                    })
                  }
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs disabled:bg-[#F5F2EB]"
                >
                  {REVIEW_FINANCIAL_REFERRAL_STATUSES.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium">یادداشت مغایرت‌ها / نظر نهایی</label>
                <input
                  disabled={isLocked}
                  type="text"
                  value={draft.finalCheck.finalTechnicalNote}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      finalCheck: { ...draft.finalCheck, finalTechnicalNote: e.target.value },
                    })
                  }
                  className="h-9 w-full rounded-lg border border-[#CEC8BA] px-2.5 text-xs disabled:bg-[#F5F2EB]"
                />
              </div>
            </div>

            {/* Transparent warnings (e.g. missing real execution report linkage) */}
            {finalizationCheck && finalizationCheck.warnings.length > 0 && (
              <div className="space-y-1.5 rounded-lg border border-[#E6C27A] bg-[#FDF6E4] px-3 py-2.5 text-[11px] text-[#7A520D]">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>هشدار ارتباط با گزارش‌های واقعی اجرا</span>
                </div>
                <ul className="list-disc space-y-1 pr-5">
                  {finalizationCheck.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Live Clickable Checklist */}
            {finalizationCheck && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#526071]">
                  شرایط نهایی‌سازی (روی هر مورد قرمز کلیک کنید تا مستقیم به همان بخش بروید):
                </div>
                {finalizationCheck.checklist.map((item) => {
                  const targetSec = mapChecklistKeyToSection(item.key);
                  if (item.ok) {
                    return (
                      <div
                        key={item.key}
                        className="flex items-center gap-2 rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-3 py-1.5 text-[#1E4D38]"
                      >
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span className="font-medium">{item.label}</span>
                      </div>
                    );
                  }
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => jumpToSection(targetSec)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-3 py-2 text-right text-[#9E3B3B] hover:bg-[#F6E2E2] cursor-pointer"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <div className="font-semibold">{item.label}</div>
                          <div className="text-[10.5px] opacity-90">{item.detail}</div>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[#DFB8B8] bg-white px-2 py-0.5 text-[10.5px] font-bold">
                        رفتن و اصلاح
                        <ArrowLeft className="h-3 w-3" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {draft.ledgerTransfer && !draft.isAmendmentOpen && (
              <div className="rounded-xl border border-[#B6D1C2] bg-[#EEF6F1] p-3 text-[#1E4D38]">
                <div className="flex items-center gap-1.5 font-bold">
                  <ShieldCheck className="h-4 w-4" />
                  <span>این پرونده در دفتر کل ثبت شده است.</span>
                </div>
                <div className="mt-1 text-[11px] tabular-nums">
                  شناسه انتقال: <strong>{draft.ledgerTransfer.transferId}</strong> · {formatJalaliDateTime(draft.ledgerTransfer.transferredAt)}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              {!isLocked && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveAllChanges}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-white px-4 py-2 text-xs font-semibold text-[#243B5A] cursor-pointer"
                  >
                    <Save className="h-4 w-4" />
                    ذخیره تغییرات
                  </button>
                  <button
                    type="button"
                    disabled={!finalizationCheck?.canFinalize || busy}
                    onClick={() => setConfirmFinalizeOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E4D38] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163B2B] disabled:opacity-45 cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    نهایی‌سازی و انتقال به دفتر کل
                  </button>
                </>
              )}
              {draft.status === 'نهایی‌شده' && !draft.isAmendmentOpen && (
                <button
                  type="button"
                  onClick={handleCloseDossier}
                  disabled={busy}
                  className="rounded-lg border border-[#243B5A] bg-white px-4 py-2 text-xs font-semibold text-[#243B5A] cursor-pointer"
                >
                  بستن پرونده
                </button>
              )}
            </div>
          </div>

          {/* Deduplicated Audit History */}
          <div className="space-y-2 rounded-xl border border-[#E2DDD2] bg-white p-4 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-[#1D3250]">
              <History className="h-3.5 w-3.5" />
              <span>تاریخچه تغییرات مهم ({toPersianDigits(draft.history.length)})</span>
            </div>
            {(draft.previousTransfers ?? []).length > 0 && (
              <div className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-2 text-[11px] text-[#785616] space-y-1">
                <div className="font-semibold">سوابق انتقال قبلی (حفظ‌شده):</div>
                {(draft.previousTransfers ?? []).map((pt) => (
                  <div key={pt.transferId} className="tabular-nums">
                    • نسخه {toPersianDigits(pt.revision)} — تأییدشده: {formatRialFaSigned(pt.approvedStatementAmount)} ({formatTomanSubLabel(pt.approvedStatementAmount)})
                  </div>
                ))}
              </div>
            )}
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {draft.history.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-1.5"
                >
                  <div>
                    <span className="font-semibold text-[#1D3250]">{toPersianDigits(h.action)}</span>
                    {h.summary && <span className="text-[#526071]"> — {toPersianDigits(h.summary)}</span>}
                  </div>
                  <span className="text-[10.5px] text-[#788290] tabular-nums">
                    {formatJalaliDateTime(h.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB B: PROJECT GENERAL LEDGER ==================== */}
      {subTab === 'ledger' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3 md:grid-cols-5 text-xs">
            <div className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-[#526071] shrink-0" />
              <select
                value={ledgerPreset}
                onChange={(e) => setLedgerPreset(e.target.value as ReviewLedgerPeriodPreset)}
                className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
              >
                <option value="all">همه دوره‌ها</option>
                <option value="monthly">ماهانه</option>
                <option value="quarterly">سه‌ماهه</option>
                <option value="semi-annual">شش‌ماهه</option>
                <option value="annual">سالانه</option>
                <option value="custom">بازه دلخواه</option>
              </select>
            </div>

            {ledgerPreset !== 'all' && ledgerPreset !== 'custom' && (
              <input
                type="text"
                value={ledgerYear}
                onChange={(e) => setLedgerYear(e.target.value)}
                placeholder="سال شمسی"
                className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs tabular-nums"
              />
            )}

            {ledgerPreset === 'monthly' && (
              <select
                value={ledgerMonth}
                onChange={(e) => setLedgerMonth(Number(e.target.value))}
                className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
              >
                {JALALI_MONTHS.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
            )}

            {ledgerPreset === 'quarterly' && (
              <select
                value={ledgerQuarter}
                onChange={(e) => setLedgerQuarter(Number(e.target.value))}
                className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
              >
                <option value={1}>سه‌ماهه اول</option>
                <option value={2}>سه‌ماهه دوم</option>
                <option value={3}>سه‌ماهه سوم</option>
                <option value={4}>سه‌ماهه چهارم</option>
              </select>
            )}

            {ledgerPreset === 'semi-annual' && (
              <select
                value={ledgerHalf}
                onChange={(e) => setLedgerHalf(Number(e.target.value) as 1 | 2)}
                className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
              >
                <option value={1}>شش‌ماهه اول</option>
                <option value={2}>شش‌ماهه دوم</option>
              </select>
            )}

            {ledgerPreset === 'custom' && (
              <>
                <JalaliDateInput
                  value={ledgerFromDate}
                  onChange={setLedgerFromDate}
                  placeholder="از تاریخ"
                  className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
                />
                <JalaliDateInput
                  value={ledgerToDate}
                  onChange={setLedgerToDate}
                  placeholder="تا تاریخ"
                  className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
                />
              </>
            )}

            <select
              value={ledgerWoFilter}
              onChange={(e) => setLedgerWoFilter(e.target.value)}
              className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
            >
              <option value="">همه دستورکارها</option>
              {workOrders.map((w) => (
                <option key={w.id} value={w.id}>
                  {toPersianDigits(w.letterNumber || w.internalNumber || w.id)}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={ledgerSearch}
              onChange={(e) => setLedgerSearch(e.target.value)}
              placeholder="جستجو در دفتر کل..."
              className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5 text-xs">
            <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-2.5">
              <div className="text-[10.5px] text-[#64707D]">مبلغ اسناد هزینه معتبر</div>
              <RialTomanDisplay amount={ledgerSummary.totalExpenseDocsAmount} />
              {ledgerSummary.totalAcceptedWorkAmount > 0 &&
                ledgerSummary.totalExpenseDocsAmount === 0 && (
                  <div className="mt-0.5 text-[10px] font-semibold text-[#7A520D]">
                    سند مالی ثبت نشده
                  </div>
                )}
            </div>
            <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-2.5">
              <div className="text-[10.5px] text-[#64707D]">کارکرد بررسی‌شده</div>
              <RialTomanDisplay amount={ledgerSummary.totalReviewedWorkAmount} />
            </div>
            <div className="rounded-lg border border-[#B6D1C2] bg-[#F1F8F4] p-2.5">
              <div className="text-[10.5px] text-[#1E4D38]">کارکرد قابل‌قبول</div>
              <RialTomanDisplay
                amount={ledgerSummary.totalAcceptedWorkAmount}
                className="font-bold text-[#1E4D38]"
              />
            </div>
            <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] p-2.5">
              <div className="text-[10.5px] text-[#1D3250]">صورت‌وضعیت ارائه‌شده</div>
              <RialTomanDisplay amount={ledgerSummary.totalSubmittedStatementAmount} />
            </div>
            <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-2.5">
              <div className="text-[10.5px] text-[#1E4D38]">صورت‌وضعیت تأییدشده</div>
              <RialTomanDisplay
                amount={ledgerSummary.totalApprovedStatementAmount}
                className="font-bold text-[#1E4D38]"
              />
            </div>
          </div>

          {ledgerSummary.rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D5CFC2] bg-[#FAF8F3] p-8 text-center text-xs text-[#64707D]">
              هنوز پرونده نهایی‌شده‌ای برای نمایش در دفتر کل وجود ندارد.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#E2DDD2]">
              <table className="w-full min-w-[1280px] text-right text-xs">
                <thead className="border-b border-[#E2DDD2] bg-[#F5F2EB] text-[#263448]">
                  <tr>
                    <th className="px-2.5 py-2.5 font-semibold">شماره پرونده</th>
                    <th className="px-2.5 py-2.5 font-semibold">شماره دستورکار</th>
                    <th className="px-2.5 py-2.5 font-semibold">موضوع</th>
                    <th className="px-2.5 py-2.5 font-semibold">مجری</th>
                    <th className="px-2.5 py-2.5 font-semibold">دوره</th>
                    <th className="px-2.5 py-2.5 font-semibold">کارکرد بررسی/تأیید</th>
                    <th className="px-2.5 py-2.5 font-semibold">کارکرد قابل‌قبول</th>
                    <th className="px-2.5 py-2.5 font-semibold">اسناد هزینه معتبر</th>
                    <th className="px-2.5 py-2.5 font-semibold">صورت‌وضعیت ارائه‌شده</th>
                    <th className="px-2.5 py-2.5 font-semibold">صورت‌وضعیت تأییدشده</th>
                    <th className="px-2.5 py-2.5 font-semibold">تاریخ نهایی‌سازی</th>
                    <th className="px-2.5 py-2.5 font-semibold">وضعیت پرونده</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DC] bg-white">
                  {ledgerSummary.rows.map((row) => (
                    <tr key={row.dossierId} className="hover:bg-[#FAF8F3]">
                      <td className="px-2.5 py-2 font-bold text-[#1D3250] tabular-nums">
                        <button
                          type="button"
                          onClick={() => {
                            const found = dossiers.find((d) => d.id === row.dossierId);
                            if (found) openDossierWorkspace(found, 'ledger');
                          }}
                          className="inline-flex items-center gap-1 underline hover:text-[#243B5A] cursor-pointer"
                        >
                          <FileText className="h-3 w-3" />
                          {toPersianDigits(row.caseNumber)}
                        </button>
                        {isAutoSyncedExecutionDossier({ id: row.dossierId }) && (
                          <div className="mt-0.5 text-[10px] font-medium text-[#2D6A4F]">
                            خودکار از دستورکار
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2 tabular-nums">
                        {toPersianDigits(row.workOrderNumber)}
                      </td>
                      <td className="px-2.5 py-2">{row.topicTitle}</td>
                      <td className="px-2.5 py-2">{row.contractorName}</td>
                      <td className="px-2.5 py-2">{toPersianDigits(row.periodLabel)}</td>
                      <td className="px-2.5 py-2 tabular-nums">
                        {formatNumberFaSigned(row.reviewedQuantity)} / {formatNumberFaSigned(row.acceptedQuantity)} {row.unit}
                      </td>
                      <td className="px-2.5 py-2">
                        <RialTomanDisplay
                          amount={row.acceptedWorkAmount}
                          className="font-semibold text-[#1E4D38]"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <RialTomanDisplay amount={row.expenseDocsAmount} />
                        {row.acceptedWorkAmount > 0 && row.expenseDocsAmount === 0 && (
                          <div className="mt-0.5 text-[10px] font-semibold text-[#7A520D]">
                            سند مالی ثبت نشده
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2">
                        <RialTomanDisplay amount={row.submittedStatementAmount} />
                      </td>
                      <td className="px-2.5 py-2">
                        <RialTomanDisplay
                          amount={row.approvedStatementAmount}
                          className="font-bold text-[#1E4D38]"
                        />
                      </td>
                      <td className="px-2.5 py-2 tabular-nums">
                        {formatJalaliDate(row.finalizedDate)}
                      </td>
                      <td className="px-2.5 py-2">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(
                            row.status
                          )}`}
                        >
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-[#CAD6E6] bg-[#F4F7FB] font-bold text-[#1D3250] tabular-nums">
                  <tr>
                    <td className="px-2.5 py-2.5" colSpan={5}>
                      جمع کل ({toPersianDigits(ledgerSummary.totalRows)} پرونده یکتای نهایی‌شده)
                    </td>
                    <td className="px-2.5 py-2.5 text-[10.5px]">
                      {ledgerSummary.quantityByUnit
                        .map((u) => `${formatNumberFaSigned(u.acceptedQuantity)} ${u.unit}`)
                        .join(' | ')}
                    </td>
                    <td className="px-2.5 py-2.5">
                      <RialTomanDisplay
                        amount={ledgerSummary.totalAcceptedWorkAmount}
                        className="font-bold text-[#1E4D38]"
                      />
                    </td>
                    <td className="px-2.5 py-2.5">
                      <RialTomanDisplay amount={ledgerSummary.totalExpenseDocsAmount} />
                      {ledgerSummary.totalAcceptedWorkAmount > 0 &&
                        ledgerSummary.totalExpenseDocsAmount === 0 && (
                          <div className="mt-0.5 text-[10px] font-semibold text-[#7A520D]">
                            سند مالی ثبت نشده
                          </div>
                        )}
                    </td>
                    <td className="px-2.5 py-2.5">
                      <RialTomanDisplay amount={ledgerSummary.totalSubmittedStatementAmount} />
                    </td>
                    <td className="px-2.5 py-2.5">
                      <RialTomanDisplay
                        amount={ledgerSummary.totalApprovedStatementAmount}
                        className="font-bold text-[#1E4D38]"
                      />
                    </td>
                    <td className="px-2.5 py-2.5">—</td>
                    <td className="px-2.5 py-2.5">—</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={Boolean(confirmDeleteDocId)}
        title="جدا کردن مدرک از پرونده"
        message="آیا از حذف این مدرک از پرونده مطمئن هستید؟ (صورت‌وضعیت یا اسناد مالی در دفتر کل حذف نمی‌شود.)"
        confirmLabel="حذف"
        danger
        requireAcknowledge
        onConfirm={() => confirmDeleteDocId && void handleDeleteDocument(confirmDeleteDocId)}
        onCancel={() => setConfirmDeleteDocId(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteDossierId)}
        title="حذف پرونده پیش‌نویس"
        message="آیا از حذف این پرونده انتقال‌نیافته مطمئن هستید؟ (صورت‌وضعیت‌ها و اسناد اصلی پروژه محفوظ می‌مانند.)"
        confirmLabel="حذف پرونده"
        danger
        requireAcknowledge
        onConfirm={() => confirmDeleteDossierId && void handleDeleteDossier(confirmDeleteDossierId)}
        onCancel={() => setConfirmDeleteDossierId(null)}
      />

      <ConfirmDialog
        open={confirmFinalizeOpen}
        title="نهایی‌سازی و انتقال به دفتر کل"
        message="با تأیید شما، این پرونده با شناسه انتقال یکتا در دفتر کل پروژه ثبت می‌شود."
        confirmLabel="تأیید نهایی"
        kind="create"
        requireAcknowledge
        onConfirm={() => void runWithConfirmBypass(() => handleFinalizeConfirm())}
        onCancel={() => setConfirmFinalizeOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingBackAction)}
        title="تغییرات ذخیره‌نشده"
        message="تغییرات شما هنوز ثبت نشده‌اند. مایل هستید چه کاری انجام دهید؟"
        confirmLabel="خروج بدون ذخیره"
        cancelLabel="ادامه ویرایش"
        danger
        secondaryAction={
          viewMode === 'workspace' && !isLocked && hasWorkspaceDraftDirty
            ? {
                label: 'ذخیره و خروج',
                onClick: async () => {
                  const fn = pendingBackAction;
                  const ok = await handleSaveAllChanges();
                  setPendingBackAction(null);
                  if (ok) fn?.();
                },
              }
            : undefined
        }
        onCancel={() => setPendingBackAction(null)}
        onConfirm={() => {
          const fn = pendingBackAction;
          setPendingBackAction(null);
          fn?.();
        }}
      />
    </div>
  );
};
