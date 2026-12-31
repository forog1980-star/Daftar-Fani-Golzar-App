import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  History,
  Plus,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import {
  ActionItem,
  AttachmentRecord,
  DocumentItem,
  FormSubmission,
  ProgressStatement,
} from '../../../../types';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  formatRial,
  todayIsoDate,
  toPersianDigits,
} from '../../../../utils/format';
import { useModalLayer } from '../../../../utils/modalStack';
import {
  ExecutionReportStatus,
  ProjectCostControlLedger,
  WorkOrderExecutionReport,
  WORK_ORDER_STATUSES,
  WorkOrderStatus,
} from '../../types';
import {
  applyExecutionReportDecision,
  applyExecutionReportEdit,
  createCanonicalExecutionReport,
  DossierWorkOrderSummary,
  ReportStatementReference,
} from './dossierCalculations';
import {
  ExecutionReportLinkSelection,
  normalizeExecutionReportLinks,
} from './dossierRelations';
import { ExecutionReportDocumentsPanel } from './ExecutionReportDocumentsPanel';
import { ExecutionReportRelationsPicker } from './ExecutionReportRelationsPicker';

export interface WorkOrderWorkspaceProps {
  woSummary: DossierWorkOrderSummary;
  ledger: ProjectCostControlLedger;
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  projectActions: ActionItem[];
  projectStatements?: ProgressStatement[];
  projectFormSubmissions?: FormSubmission[];
  reportStatementRefs: Record<string, ReportStatementReference[]>;
  initialFocusReportId?: string | null;
  onClearFocusReport?: () => void;
  onBack: () => void;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void> | void;
  onPreviewAttachment: (att: AttachmentRecord, siblings?: AttachmentRecord[]) => void;
  onOpenDocumentsTab: (filter?: { workOrderId?: string; reportId?: string }) => void;
}

const REPORT_BADGE: Record<ExecutionReportStatus, string> = {
  'ثبت اولیه گزارش اجرا': 'border-[#D5CFC2] bg-[#F5F3EE] text-[#4B5563]',
  'در انتظار بررسی': 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]',
  'تأیید فنی': 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]',
  'برگشت برای اصلاح': 'border-[#E7C29E] bg-[#FDF3E8] text-[#8A4A10]',
  'ردشده': 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]',
};

const EMPTY_LINKS: ExecutionReportLinkSelection = {
  linkedWorkOrderIds: [],
  linkedDocumentIds: [],
  linkedReportIds: [],
  linkedActionIds: [],
  linkedAttachmentIds: [],
  linkedStatementIds: [],
  linkedProjectStatementIds: [],
  linkedTopicIds: [],
  linkedReviewDossierIds: [],
  linkedFormSubmissionIds: [],
};

/**
 * Portal modal registered in global LIFO `modalStack` so pressing Escape closes
 * strictly the topmost sub-modal before closing the underlying DossierModalWindow,
 * while AttachmentPreviewModal opened from inside stacks cleanly above.
 */
const SubModal: React.FC<{
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ label, onClose, children }) => {
  const modalRank = useModalLayer(true, onClose, label);
  const zIndex = 50 + modalRank * 10;

  const content = (
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/40 p-4"
      style={{ zIndex }}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      dir="rtl"
      onClick={onClose}
    >
      <div className="flex w-full justify-center" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};

export const WorkOrderWorkspace: React.FC<WorkOrderWorkspaceProps> = ({
  woSummary,
  ledger,
  projectDocs,
  projectAttachments,
  projectActions,
  projectStatements = [],
  projectFormSubmissions = [],
  reportStatementRefs,
  initialFocusReportId = null,
  onClearFocusReport,
  onBack,
  onSaveLedger,
  onPreviewAttachment,
  onOpenDocumentsTab,
}) => {
  const { workOrder } = woSummary;
  const unit = workOrder.unit || 'عدد';

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const reportCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Create form state
  const [createOpen, setCreateOpen] = useState(false);
  const [cNum, setCNum] = useState('');
  const [cDate, setCDate] = useState(todayIsoDate());
  const [cQty, setCQty] = useState('');
  const [cRate, setCRate] = useState(String(workOrder.unitCost || 0));
  const [cDesc, setCDesc] = useState('');
  const [cVarReason, setCVarReason] = useState('');
  const [cLinks, setCLinks] = useState<ExecutionReportLinkSelection>(EMPTY_LINKS);

  // Edit / view / history / decision states
  const [activeReportId, setActiveReportId] = useState<string | null>(initialFocusReportId);
  const [editingReportId, setEditingReportId] = useState<string | null>(null);
  const [historyReportId, setHistoryReportId] = useState<string | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{
    report: WorkOrderExecutionReport;
    nextStatus: ExecutionReportStatus;
  } | null>(null);
  const [decisionNote, setDecisionNote] = useState('');

  // Keep focus report expanded & scrolled into view whenever alert jump sets initialFocusReportId
  useEffect(() => {
    if (!initialFocusReportId) return;
    setActiveReportId(initialFocusReportId);
    const el = reportCardRefs.current[initialFocusReportId];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [initialFocusReportId]);

  const editingReport = useMemo(
    () => woSummary.reports.find((r) => r.id === editingReportId) ?? null,
    [woSummary.reports, editingReportId]
  );

  const [eQty, setEQty] = useState('');
  const [eRate, setERate] = useState('');
  const [eDate, setEDate] = useState(todayIsoDate());
  const [eDesc, setEDesc] = useState('');
  const [eVarReason, setEVarReason] = useState('');
  const [eReason, setEReason] = useState('');
  const [eLinks, setELinks] = useState<ExecutionReportLinkSelection>(EMPTY_LINKS);
  const [eAckIssued, setEAckIssued] = useState(false);

  const openEditModal = (r: WorkOrderExecutionReport) => {
    setEditingReportId(r.id);
    setActiveReportId(r.id);
    setEQty(String(r.quantity));
    setERate(String(r.unitCost));
    setEDate(r.reportDate || todayIsoDate());
    setEDesc(r.description || '');
    setEVarReason(r.rateVarianceReason || '');
    setEReason('');
    setELinks(normalizeExecutionReportLinks(r));
    setEAckIssued(false);
    setFeedback(null);
  };

  const projectWorkOrders = useMemo(
    () => (ledger.workOrders ?? []).filter((w) => w && w.projectId === workOrder.projectId),
    [ledger.workOrders, workOrder.projectId]
  );
  const projectExecutionReports = useMemo(
    () => (ledger.executionReports ?? []).filter((r) => r && r.projectId === workOrder.projectId),
    [ledger.executionReports, workOrder.projectId]
  );
  const ledgerProjectStatements = useMemo(
    () => (ledger.projectStatements ?? []).filter((s) => s && s.projectId === workOrder.projectId),
    [ledger.projectStatements, workOrder.projectId]
  );
  const ledgerTopics = useMemo(
    () => (ledger.items ?? []).filter((it) => it && it.projectId === workOrder.projectId),
    [ledger.items, workOrder.projectId]
  );
  const ledgerReviewDossiers = useMemo(
    () => (ledger.reviewDossiers ?? []).filter((rd) => rd && rd.projectId === workOrder.projectId),
    [ledger.reviewDossiers, workOrder.projectId]
  );

  const handleStatusChange = async (nextStatus: WorkOrderStatus) => {
    setSaving(true);
    setFeedback(null);
    try {
      const now = new Date().toISOString();
      const updated: ProjectCostControlLedger = {
        ...ledger,
        workOrders: (ledger.workOrders ?? []).map((wo) =>
          wo.id === workOrder.id
            ? {
                ...wo,
                status: nextStatus,
                updatedAt: now,
                changeHistory: [
                  ...(wo.changeHistory ?? []),
                  {
                    id: `woh-${Date.now()}`,
                    timestamp: now,
                    action: 'تغییر وضعیت دستورکار',
                    summary: `تغییر وضعیت دستورکار از «${woSummary.effectiveStatus}» به «${nextStatus}» (بدون تغییر خودکار وضعیت پروژه).`,
                  },
                ],
              }
            : wo
        ),
        updatedAt: now,
      };
      await onSaveLedger(updated);
      setFeedback({
        ok: true,
        text: `وضعیت دستورکار به «${nextStatus}» تغییر یافت. وضعیت کلی پروژه تغییر نکرد.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? `خطا در ذخیره تغییر وضعیت دستورکار: ${err.message}`
            : 'خطا در ذخیره تغییر وضعیت دستورکار. تغییری ثبت نشد.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const out = createCanonicalExecutionReport({
      ledger,
      workOrderId: workOrder.id,
      reportNumber: cNum,
      reportDate: cDate,
      quantity: Number(cQty),
      unitCost: Number(cRate),
      description: cDesc,
      rateVarianceReason: cVarReason,
      linkedDocumentIds: cLinks.linkedDocumentIds,
      linkedAttachmentIds: cLinks.linkedAttachmentIds,
      linkedWorkOrderIds: cLinks.linkedWorkOrderIds,
      linkedReportIds: cLinks.linkedReportIds,
      linkedActionIds: cLinks.linkedActionIds,
      linkedStatementIds: cLinks.linkedStatementIds,
      linkedProjectStatementIds: cLinks.linkedProjectStatementIds,
      linkedTopicIds: cLinks.linkedTopicIds,
      linkedReviewDossierIds: cLinks.linkedReviewDossierIds,
      linkedFormSubmissionIds: cLinks.linkedFormSubmissionIds,
    });
    if (!out.ok || !out.ledger) {
      setFeedback({ ok: false, text: out.error || 'خطا در ثبت اعلام کارکرد.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveLedger(out.ledger);
      setFeedback({
        ok: true,
        text: `اعلام کارکرد «${cNum}» با تمام ارتباطات و پیوست‌ها ثبت شد.`,
      });
      setCreateOpen(false);
      setCNum('');
      setCQty('');
      setCRate(String(workOrder.unitCost || 0));
      setCDesc('');
      setCVarReason('');
      setCLinks(EMPTY_LINKS);
      if (out.report?.id) {
        setActiveReportId(out.report.id);
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? `خطا در ذخیره‌سازی اعلام کارکرد: ${err.message}`
            : 'خطا در ذخیره‌سازی اعلام کارکرد در حافظه محلی. اطلاعات فرم حفظ شد.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReport) return;
    const out = applyExecutionReportEdit({
      ledger,
      reportId: editingReport.id,
      quantity: Number(eQty),
      unitCost: Number(eRate),
      reportDate: eDate,
      description: eDesc,
      rateVarianceReason: eVarReason,
      reason: eReason,
      linkedDocumentIds: eLinks.linkedDocumentIds,
      linkedAttachmentIds: eLinks.linkedAttachmentIds,
      linkedWorkOrderIds: eLinks.linkedWorkOrderIds,
      linkedReportIds: eLinks.linkedReportIds,
      linkedActionIds: eLinks.linkedActionIds,
      linkedStatementIds: eLinks.linkedStatementIds,
      linkedProjectStatementIds: eLinks.linkedProjectStatementIds,
      linkedTopicIds: eLinks.linkedTopicIds,
      linkedReviewDossierIds: eLinks.linkedReviewDossierIds,
      linkedFormSubmissionIds: eLinks.linkedFormSubmissionIds,
      acknowledgeIssuedStatementImpact: eAckIssued,
    });
    if (!out.ok || !out.ledger) {
      setFeedback({ ok: false, text: out.error || 'خطا در اصلاح اعلام کارکرد.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveLedger(out.ledger);
      setFeedback({
        ok: true,
        text:
          (out.affectedIssuedStatements?.length ?? 0) > 0
            ? 'اصلاح اعلام با ثبت تاریخچه کامل انجام شد و وضعیت «نیازمند اصلاحیه صورت‌وضعیت» فعال گردید.'
            : 'اصلاح اعلام کارکرد و ارتباطات با حفظ کامل سابقه قبلی در تاریخچه ثبت شد.',
      });
      setEditingReportId(null);
      onClearFocusReport?.();
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? `خطا در ذخیره اصلاح اعلام کارکرد: ${err.message}`
            : 'خطا در ذخیره اصلاح اعلام کارکرد در حافظه محلی. تغییرات فرم حفظ شد.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    const out = applyExecutionReportDecision({
      ledger,
      reportId: decisionTarget.report.id,
      nextStatus: decisionTarget.nextStatus,
      note: decisionNote,
    });
    if (!out.ok || !out.ledger) {
      setFeedback({ ok: false, text: out.error || 'خطا در ثبت تصمیم.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveLedger(out.ledger);
      setFeedback({
        ok: true,
        text: `وضعیت اعلام «${decisionTarget.report.reportNumber}» به «${decisionTarget.nextStatus}» به‌روزرسانی شد.`,
      });
      setDecisionTarget(null);
      setDecisionNote('');
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? `خطا در ثبت تغییر وضعیت اعلام: ${err.message}`
            : 'خطا در ثبت تغییر وضعیت اعلام در حافظه محلی.',
      });
    } finally {
      setSaving(false);
    }
  };

  const historyReport = historyReportId
    ? woSummary.reports.find((r) => r.id === historyReportId) ?? null
    : null;
  const editingIssuedRefs = editingReport
    ? (reportStatementRefs[editingReport.id] ?? []).filter((r) => r.isIssuedOrSent)
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-white px-3 py-1.5 text-xs font-semibold text-[#243B5A] hover:bg-[#F5F3EE] cursor-pointer"
        >
          <ArrowRight className="h-3.5 w-3.5" />
          بازگشت به خلاصه پرونده مالی
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenDocumentsTab({ workOrderId: workOrder.id })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#EFECE4] cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5" />
            مشاهده مکاتبات مرتبط
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateOpen((v) => !v);
              setCRate(String(workOrder.unitCost || 0));
              setFeedback(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            ثبت اعلام کارکرد جدید
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          className={`flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.ok
              ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
              : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Work Order Header Card */}
      <div className="rounded-2xl border border-[#E2DDD2] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[#243B5A] px-2.5 py-0.5 text-[11px] font-bold text-white">
                دستورکار {toPersianDigits(workOrder.letterNumber || workOrder.internalNumber || '—')}
              </span>
              <h3 className="text-base font-bold text-[#1D3250]">
                {workOrder.title || workOrder.occasion || 'بدون عنوان'}
              </h3>
            </div>
            <p className="text-xs text-[#5B6573]">
              تاریخ ابلاغ: {formatJalaliDate(workOrder.orderDate)} | موضوع / شرح:{' '}
              {workOrder.operationDescription || workOrder.occasion || 'ثبت نشده'}
              {workOrder.executorName ? ` | پیمانکار: ${workOrder.executorName}` : ''}
            </p>
          </div>

          <div className="flex flex-col items-end gap-1">
            <label className="text-[11px] text-[#64707D]">وضعیت دستورکار:</label>
            <select
              value={woSummary.effectiveStatus}
              disabled={saving}
              onChange={(e) => void handleStatusChange(e.target.value as WorkOrderStatus)}
              className="rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 py-1.5 text-xs font-semibold text-[#1D3250]"
            >
              {WORK_ORDER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-[#64707D]">
              پایان دستورکار، پروژه را به‌صورت خودکار خاتمه نمی‌دهد.
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <MetricBox label="مقدار اولیه" value={`${toPersianDigits(woSummary.initialQuantity)} ${unit}`} />
          <MetricBox label="نرخ واحد اولیه" value={formatRial(woSummary.initialUnitCost)} />
          <MetricBox label="مبلغ برآوردی اولیه" value={formatRial(woSummary.initialEstimatedAmount)} />
          <MetricBox
            label="مجموع اعلام‌های ثبت‌شده"
            value={`${toPersianDigits(woSummary.totalDeclaredQuantity)} ${unit}`}
            sub={formatRial(woSummary.totalDeclaredAmount)}
          />
          <MetricBox
            label="کارکرد تأییدشده"
            value={`${toPersianDigits(woSummary.approvedQuantity)} ${unit}`}
            sub={formatRial(woSummary.approvedAmount)}
            tone="success"
          />
          <MetricBox
            label="مانده دستورکار (نسبت به تأیید)"
            value={`${toPersianDigits(woSummary.remainingQuantityVsApproved)} ${unit}`}
            sub={formatRial(woSummary.remainingAmountVsApproved)}
            tone="accent"
          />
        </div>
      </div>

      {/* Create Canonical Execution Report */}
      {createOpen && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-2xl border border-[#243B5A]/30 bg-[#FAF8F3] p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#1D3250]">
              ثبت اعلام کارکرد جدید (مرجع واحد هزینه پروژه)
            </h4>
            <button type="button" onClick={() => setCreateOpen(false)} className="cursor-pointer">
              <X className="h-4 w-4 text-[#5B6573]" />
            </button>
          </div>
          <p className="text-[11px] text-[#5B6573]">
            هر اعلام فقط یک بار در همین جدول ثبت می‌شود و پس از «تأیید فنی» در مصرف بودجه پروژه محاسبه می‌گردد. تمام نامه‌ها، ابلاغیه‌ها و پیوست‌ها با شناسه اصلی متصل می‌شوند.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Field label="شماره / عنوان اعلام *">
              <input
                required
                value={cNum}
                onChange={(e) => setCNum(e.target.value)}
                placeholder="مثلاً: اعلام اول - ۵۰ عدد"
                className="w-full rounded-lg border border-[#D4CEBF] bg-white px-3 py-1.5 text-xs"
              />
            </Field>
            <Field label="تاریخ اعلام *">
              <input
                type="date"
                required
                value={cDate}
                onChange={(e) => setCDate(e.target.value)}
                className="w-full rounded-lg border border-[#D4CEBF] bg-white px-3 py-1.5 text-xs"
              />
            </Field>
            <Field label={`مقدار (${unit}) *`}>
              <input
                type="number"
                step="any"
                required
                value={cQty}
                onChange={(e) => setCQty(e.target.value)}
                className="w-full rounded-lg border border-[#D4CEBF] bg-white px-3 py-1.5 text-xs"
              />
            </Field>
            <Field label="نرخ واحد (ریال) *">
              <input
                type="number"
                step="any"
                required
                value={cRate}
                onChange={(e) => setCRate(e.target.value)}
                className="w-full rounded-lg border border-[#D4CEBF] bg-white px-3 py-1.5 text-xs"
              />
            </Field>
          </div>

          {Number(cRate) !== Number(workOrder.unitCost) && (
            <Field label="دلیل اختلاف نرخ با نرخ اولیه دستورکار *">
              <input
                required
                value={cVarReason}
                onChange={(e) => setCVarReason(e.target.value)}
                className="w-full rounded-lg border border-[#E6D3A7] bg-white px-3 py-1.5 text-xs"
              />
            </Field>
          )}

          <Field label="شرح اعلام کارکرد">
            <textarea
              rows={2}
              value={cDesc}
              onChange={(e) => setCDesc(e.target.value)}
              className="w-full rounded-lg border border-[#D4CEBF] bg-white px-3 py-1.5 text-xs"
            />
          </Field>

          <ExecutionReportRelationsPicker
            projectId={workOrder.projectId}
            workOrders={projectWorkOrders}
            executionReports={projectExecutionReports}
            projectDocs={projectDocs}
            projectActions={projectActions}
            projectAttachments={projectAttachments}
            projectStatements={projectStatements}
            ledgerProjectStatements={ledgerProjectStatements}
            ledgerTopics={ledgerTopics}
            ledgerReviewDossiers={ledgerReviewDossiers}
            projectFormSubmissions={projectFormSubmissions}
            selection={cLinks}
            onChangeSelection={setCLinks}
            onPreviewAttachment={(att, siblings) => onPreviewAttachment(att, siblings)}
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-[#D4CEBF] bg-white px-3.5 py-1.5 text-xs font-medium text-[#4B5563] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#243B5A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer disabled:opacity-60"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره اعلام کارکرد'}
            </button>
          </div>
        </form>
      )}

      {/* Chronological Execution Reports List */}
      <div className="rounded-2xl border border-[#E2DDD2] bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-[#1D3250]">
            اعلام‌های کارکرد پیمانکار به ترتیب تاریخ ({toPersianDigits(woSummary.reportsCount)})
          </h4>
          <span className="text-[11px] text-[#64707D]">
            در انتظار: {toPersianDigits(woSummary.pendingCount)} | تأییدشده:{' '}
            {toPersianDigits(woSummary.approvedCount)} | برگشتی/ردشده:{' '}
            {toPersianDigits(woSummary.returnedOrRejectedCount)}
          </span>
        </div>

        {woSummary.reports.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D4CEBF] bg-[#FAF8F3] py-8 text-center text-xs text-[#64707D]">
            هنوز اعلام کارکردی برای این دستورکار ثبت نشده است.
          </div>
        ) : (
          <div className="space-y-2.5">
            {woSummary.reports.map((rep) => {
              const refs = reportStatementRefs[rep.id] ?? [];
              const issuedRefs = refs.filter((r) => r.isIssuedOrSent);
              const isExpanded = activeReportId === rep.id;
              const linkCount =
                (rep.linkedDocumentIds?.length ?? 0) +
                (rep.linkedAttachmentIds?.length ?? 0) +
                (rep.linkedWorkOrderIds?.length ?? 0) +
                (rep.linkedReportIds?.length ?? 0) +
                (rep.linkedActionIds?.length ?? 0) +
                (rep.linkedStatementIds?.length ?? 0) +
                (rep.linkedProjectStatementIds?.length ?? 0) +
                (rep.linkedTopicIds?.length ?? 0) +
                (rep.linkedReviewDossierIds?.length ?? 0) +
                (rep.linkedFormSubmissionIds?.length ?? 0);

              return (
                <div
                  key={rep.id}
                  ref={(el) => {
                    reportCardRefs.current[rep.id] = el;
                  }}
                  className={`rounded-xl border p-4 transition-colors ${
                    rep.needsStatementAmendmentReview
                      ? 'border-[#DFB8B8] bg-[#FBF6F6]'
                      : isExpanded
                        ? 'border-[#243B5A]/60 bg-[#FAF8F3]'
                        : 'border-[#E5E0D5] bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#1D3250]">
                          {rep.reportNumber}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${REPORT_BADGE[rep.status]}`}
                        >
                          {rep.status}
                        </span>
                        {linkCount > 0 && (
                          <span className="rounded-full border border-[#D4CEBF] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#243B5A]">
                            {toPersianDigits(linkCount)} سند / پیوست متصل
                          </span>
                        )}
                        {issuedRefs.length > 0 ? (
                          <span className="rounded-full border border-[#C6D5E6] bg-[#EEF4FA] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D4E89]">
                            مصرف‌شده در صورت‌وضعیت: {issuedRefs.map((s) => s.statementNumber).join('، ')}
                          </span>
                        ) : refs.length > 0 ? (
                          <span className="rounded-full border border-[#E6D3A7] bg-[#FDF8EC] px-2.5 py-0.5 text-[11px] font-semibold text-[#785616]">
                            متصل به پیش‌نویس: {refs.map((s) => s.statementNumber).join('، ')}
                          </span>
                        ) : rep.status === 'تأیید فنی' ? (
                          <span className="rounded-full border border-[#B6D1C2] bg-[#F2FBF6] px-2.5 py-0.5 text-[11px] text-[#1E4D38]">
                            قابل استفاده در صورت‌وضعیت
                          </span>
                        ) : null}
                        {rep.needsStatementAmendmentReview && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#8A2E2E] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                            <ShieldAlert className="h-3 w-3" />
                            نیازمند اصلاحیه صورت‌وضعیت
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#5B6573]">
                        تاریخ: {formatJalaliDate(rep.reportDate)} | مقدار:{' '}
                        <strong className="text-[#1D3250]">
                          {toPersianDigits(rep.quantity)} {rep.unit || unit}
                        </strong>{' '}
                        | نرخ: {formatRial(rep.unitCost)} | مبلغ:{' '}
                        <strong className="text-[#1D3250]">
                          {formatRial(rep.quantity * rep.unitCost)}
                        </strong>
                      </p>
                      {rep.description && (
                        <p className="text-xs text-[#4B5563]">{rep.description}</p>
                      )}
                      {rep.statementAmendmentNote && (
                        <p className="text-[11px] font-medium text-[#8A2E2E]">
                          {rep.statementAmendmentNote}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setActiveReportId(isExpanded ? null : rep.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#F5F3EE] cursor-pointer"
                      >
                        <Eye className="h-3 w-3" />
                        {isExpanded ? 'بستن جزئیات و اسناد' : 'جزئیات و اسناد'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(rep)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#F5F3EE] cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        اصلاح اعلام
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryReportId(rep.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#F5F3EE] cursor-pointer"
                      >
                        <History className="h-3 w-3" />
                        تاریخچه ({toPersianDigits(rep.changeHistory?.length ?? 0)})
                      </button>
                      {rep.status !== 'تأیید فنی' && (
                        <button
                          type="button"
                          onClick={() => {
                            setDecisionTarget({ report: rep, nextStatus: 'تأیید فنی' });
                            setDecisionNote('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-2.5 py-1 text-[11px] font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] cursor-pointer"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          تأیید فنی
                        </button>
                      )}
                      {rep.status !== 'برگشت برای اصلاح' && (
                        <button
                          type="button"
                          onClick={() => {
                            setDecisionTarget({ report: rep, nextStatus: 'برگشت برای اصلاح' });
                            setDecisionNote('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E7C29E] bg-[#FDF3E8] px-2.5 py-1 text-[11px] font-medium text-[#8A4A10] cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          برگشت
                        </button>
                      )}
                      {rep.status !== 'ردشده' && (
                        <button
                          type="button"
                          onClick={() => {
                            setDecisionTarget({ report: rep, nextStatus: 'ردشده' });
                            setDecisionNote('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-2.5 py-1 text-[11px] font-medium text-[#8A2E2E] cursor-pointer"
                        >
                          <XCircle className="h-3 w-3" />
                          رد
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-3 space-y-3 border-t border-[#E5E0D5] pt-3">
                      <ExecutionReportDocumentsPanel
                        linkedDocumentIds={rep.linkedDocumentIds}
                        linkedAttachmentIds={rep.linkedAttachmentIds}
                        linkedWorkOrderIds={rep.linkedWorkOrderIds}
                        linkedReportIds={rep.linkedReportIds}
                        linkedActionIds={rep.linkedActionIds}
                        linkedStatementIds={rep.linkedStatementIds}
                        linkedProjectStatementIds={rep.linkedProjectStatementIds}
                        linkedTopicIds={rep.linkedTopicIds}
                        linkedReviewDossierIds={rep.linkedReviewDossierIds}
                        linkedFormSubmissionIds={rep.linkedFormSubmissionIds}
                        projectDocs={projectDocs}
                        projectAttachments={projectAttachments}
                        workOrders={projectWorkOrders}
                        executionReports={projectExecutionReports}
                        projectActions={projectActions}
                        projectStatements={projectStatements}
                        ledgerProjectStatements={ledgerProjectStatements}
                        ledgerTopics={ledgerTopics}
                        ledgerReviewDossiers={ledgerReviewDossiers}
                        projectFormSubmissions={projectFormSubmissions}
                        onPreviewAttachment={(att, siblings) => onPreviewAttachment(att, siblings)}
                      />
                      {rep.supervisorNote && (
                        <div className="rounded-lg border border-[#E5E0D5] bg-white px-3 py-2 text-[11px] text-[#4B5563]">
                          <strong>یادداشت بررسی فنی:</strong> {rep.supervisorNote}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingReport && (
        <SubModal
          label={`اصلاح اعلام کارکرد «${editingReport.reportNumber}»`}
          onClose={() => {
            setEditingReportId(null);
            onClearFocusReport?.();
          }}
        >
          <form
            onSubmit={handleEditSubmit}
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#1D3250]">
                اصلاح اعلام کارکرد «{editingReport.reportNumber}»
              </h4>
              <button
                type="button"
                onClick={() => {
                  setEditingReportId(null);
                  onClearFocusReport?.();
                }}
                className="cursor-pointer"
              >
                <X className="h-4 w-4 text-[#5B6573]" />
              </button>
            </div>

            {feedback && !feedback.ok && (
              <div
                role="alert"
                className="rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] px-3 py-2 text-xs text-[#8A2E2E]"
              >
                {feedback.text}
              </div>
            )}

            {editingIssuedRefs.length > 0 && (
              <div className="rounded-xl border border-[#DFB8B8] bg-[#FBF1F1] p-3 text-xs text-[#8A2E2E] space-y-2">
                <div className="flex items-center gap-1.5 font-bold">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  هشدار: این اعلام قبلاً در صورت‌وضعیت صادرشده مصرف شده است!
                </div>
                <p>
                  صورت‌وضعیت‌های مرتبط:{' '}
                  <strong>{editingIssuedRefs.map((s) => s.statementNumber).join('، ')}</strong>.
                  اصلاح این اعلام در تاریخچه دوگانه ثبت و وضعیت «نیازمند اصلاحیه صورت‌وضعیت» فعال
                  می‌شود (فرم و فایل صورت‌وضعیت تغییر نمی‌کند).
                </p>
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={eAckIssued}
                    onChange={(e) => setEAckIssued(e.target.checked)}
                  />
                  تأیید می‌کنم که از تأثیر این اصلاح بر صورت‌وضعیت صادرشده آگاه هستم.
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="تاریخ اعلام *">
                <input
                  type="date"
                  required
                  value={eDate}
                  onChange={(e) => setEDate(e.target.value)}
                  className="w-full rounded-lg border border-[#D4CEBF] px-3 py-1.5 text-xs"
                />
              </Field>
              <Field label={`مقدار جدید (${unit}) *`}>
                <input
                  type="number"
                  step="any"
                  required
                  value={eQty}
                  onChange={(e) => setEQty(e.target.value)}
                  className="w-full rounded-lg border border-[#D4CEBF] px-3 py-1.5 text-xs"
                />
              </Field>
              <Field label="نرخ واحد جدید (ریال) *">
                <input
                  type="number"
                  step="any"
                  required
                  value={eRate}
                  onChange={(e) => setERate(e.target.value)}
                  className="w-full rounded-lg border border-[#D4CEBF] px-3 py-1.5 text-xs"
                />
              </Field>
            </div>

            {Number(eRate) !== Number(workOrder.unitCost) && (
              <Field label="دلیل اختلاف نرخ با نرخ اولیه دستورکار *">
                <input
                  required
                  value={eVarReason}
                  onChange={(e) => setEVarReason(e.target.value)}
                  className="w-full rounded-lg border border-[#E6D3A7] px-3 py-1.5 text-xs"
                />
              </Field>
            )}

            <Field label="شرح اعلام">
              <textarea
                rows={2}
                value={eDesc}
                onChange={(e) => setEDesc(e.target.value)}
                className="w-full rounded-lg border border-[#D4CEBF] px-3 py-1.5 text-xs"
              />
            </Field>

            <Field label="دلیل اصلاح (الزامی؛ در تاریخچه ثبت می‌شود) *">
              <textarea
                rows={2}
                required
                value={eReason}
                onChange={(e) => setEReason(e.target.value)}
                placeholder="علت دقیق اصلاح مقدار، نرخ، شرح یا ارتباطات را بنویسید..."
                className="w-full rounded-lg border border-[#243B5A]/40 px-3 py-1.5 text-xs"
              />
            </Field>

            <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] p-3 space-y-2">
              <div className="text-[11px] font-bold text-[#1D3250]">
                پیش‌نمایش و مدیریت اسناد متصل فعلی (حذف ارتباط، فایل اصلی را حذف نمی‌کند)
              </div>
              <ExecutionReportDocumentsPanel
                linkedDocumentIds={eLinks.linkedDocumentIds}
                linkedAttachmentIds={eLinks.linkedAttachmentIds}
                linkedWorkOrderIds={eLinks.linkedWorkOrderIds}
                linkedReportIds={eLinks.linkedReportIds}
                linkedActionIds={eLinks.linkedActionIds}
                linkedStatementIds={eLinks.linkedStatementIds}
                linkedProjectStatementIds={eLinks.linkedProjectStatementIds}
                linkedTopicIds={eLinks.linkedTopicIds}
                linkedReviewDossierIds={eLinks.linkedReviewDossierIds}
                linkedFormSubmissionIds={eLinks.linkedFormSubmissionIds}
                projectDocs={projectDocs}
                projectAttachments={projectAttachments}
                workOrders={projectWorkOrders}
                executionReports={projectExecutionReports}
                projectActions={projectActions}
                projectStatements={projectStatements}
                ledgerProjectStatements={ledgerProjectStatements}
                ledgerTopics={ledgerTopics}
                ledgerReviewDossiers={ledgerReviewDossiers}
                projectFormSubmissions={projectFormSubmissions}
                editable
                onRemoveDocument={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedDocumentIds: prev.linkedDocumentIds.filter((x) => x !== id),
                  }))
                }
                onRemoveAttachment={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedAttachmentIds: prev.linkedAttachmentIds.filter((x) => x !== id),
                  }))
                }
                onRemoveWorkOrder={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedWorkOrderIds: prev.linkedWorkOrderIds.filter((x) => x !== id),
                  }))
                }
                onRemoveReport={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedReportIds: prev.linkedReportIds.filter((x) => x !== id),
                  }))
                }
                onRemoveAction={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedActionIds: prev.linkedActionIds.filter((x) => x !== id),
                  }))
                }
                onRemoveStatement={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedStatementIds: prev.linkedStatementIds.filter((x) => x !== id),
                  }))
                }
                onRemoveProjectStatement={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedProjectStatementIds: prev.linkedProjectStatementIds.filter((x) => x !== id),
                  }))
                }
                onRemoveTopic={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedTopicIds: prev.linkedTopicIds.filter((x) => x !== id),
                  }))
                }
                onRemoveReviewDossier={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedReviewDossierIds: prev.linkedReviewDossierIds.filter((x) => x !== id),
                  }))
                }
                onRemoveFormSubmission={(id) =>
                  setELinks((prev) => ({
                    ...prev,
                    linkedFormSubmissionIds: prev.linkedFormSubmissionIds.filter((x) => x !== id),
                  }))
                }
                onPreviewAttachment={(att, siblings) => onPreviewAttachment(att, siblings)}
              />
            </div>

            <ExecutionReportRelationsPicker
              projectId={workOrder.projectId}
              workOrders={projectWorkOrders}
              executionReports={projectExecutionReports}
              projectDocs={projectDocs}
              projectActions={projectActions}
              projectAttachments={projectAttachments}
              projectStatements={projectStatements}
              ledgerProjectStatements={ledgerProjectStatements}
              ledgerTopics={ledgerTopics}
              ledgerReviewDossiers={ledgerReviewDossiers}
              projectFormSubmissions={projectFormSubmissions}
              selection={eLinks}
              onChangeSelection={setELinks}
              excludeReportId={editingReport.id}
              onPreviewAttachment={(att, siblings) => onPreviewAttachment(att, siblings)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEditingReportId(null);
                  onClearFocusReport?.();
                }}
                className="rounded-lg border border-[#D4CEBF] px-3.5 py-1.5 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#243B5A] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                {saving ? 'در حال ذخیره...' : 'ثبت اصلاح و تاریخچه'}
              </button>
            </div>
          </form>
        </SubModal>
      )}

      {/* Decision Modal */}
      {decisionTarget && (
        <SubModal
          label={`تغییر وضعیت اعلام «${decisionTarget.report.reportNumber}»`}
          onClose={() => setDecisionTarget(null)}
        >
          <form
            onSubmit={handleDecisionSubmit}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3"
          >
            <h4 className="text-sm font-bold text-[#1D3250]">
              تغییر وضعیت اعلام «{decisionTarget.report.reportNumber}» به «
              {decisionTarget.nextStatus}»
            </h4>
            <Field
              label={
                decisionTarget.nextStatus === 'تأیید فنی'
                  ? 'توضیح فنی (اختیاری)'
                  : 'دلیل برگشت یا رد (الزامی) *'
              }
            >
              <textarea
                rows={3}
                required={decisionTarget.nextStatus !== 'تأیید فنی'}
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                className="w-full rounded-lg border border-[#D4CEBF] px-3 py-2 text-xs"
              />
            </Field>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="rounded-lg border border-[#D4CEBF] px-3.5 py-1.5 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#243B5A] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                {saving ? 'در حال ثبت...' : 'ثبت وضعیت'}
              </button>
            </div>
          </form>
        </SubModal>
      )}

      {/* History Modal */}
      {historyReport && (
        <SubModal
          label={`تاریخچه تغییرات اعلام «${historyReport.reportNumber}»`}
          onClose={() => setHistoryReportId(null)}
        >
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#1D3250]">
                تاریخچه تغییرات اعلام «{historyReport.reportNumber}»
              </h4>
              <button type="button" onClick={() => setHistoryReportId(null)} className="cursor-pointer">
                <X className="h-4 w-4 text-[#5B6573]" />
              </button>
            </div>
            {(historyReport.changeHistory ?? []).length === 0 ? (
              <p className="text-xs text-[#64707D]">هنوز تاریخچه‌ای ثبت نشده است.</p>
            ) : (
              <div className="space-y-2">
                {(historyReport.changeHistory ?? []).slice().reverse().map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <strong className="text-[#1D3250]">{h.action}</strong>
                      <span className="text-[11px] text-[#64707D]">
                        {formatJalaliDateTime(h.timestamp)}
                        {h.actorName ? ` | ${h.actorName}` : ''}
                      </span>
                    </div>
                    <p className="text-[#374151]">{h.summary}</p>
                    {h.reason && <p className="text-[11px] text-[#785616]">دلیل: {h.reason}</p>}
                    {h.affectedStatementIds && h.affectedStatementIds.length > 0 && (
                      <p className="text-[11px] font-semibold text-[#8A2E2E]">
                        صورت‌وضعیت‌های متأثر: {h.affectedStatementIds.join('، ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </SubModal>
      )}
    </div>
  );
};

const MetricBox: React.FC<{
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'success' | 'accent';
}> = ({ label, value, sub, tone = 'default' }) => (
  <div
    className={`rounded-xl border p-3 ${
      tone === 'success'
        ? 'border-[#B6D1C2] bg-[#EEF6F1]'
        : tone === 'accent'
          ? 'border-[#C6D5E6] bg-[#EEF4FA]'
          : 'border-[#E5E0D5] bg-[#FAF8F3]'
    }`}
  >
    <div className="text-[11px] text-[#5B6573]">{label}</div>
    <div className="mt-1 text-xs font-bold text-[#1D3250]">{value}</div>
    {sub && <div className="mt-0.5 text-[10px] text-[#64707D]">{sub}</div>}
  </div>
);

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1">
    <span className="text-[11px] font-semibold text-[#374151]">{label}</span>
    {children}
  </label>
);
