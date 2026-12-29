import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  History,
  Paperclip,
  Plus,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { AttachmentRecord, DocumentItem } from '../../../../types';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  formatRial,
  todayIsoDate,
  toPersianDigits,
} from '../../../../utils/format';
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

export interface WorkOrderWorkspaceProps {
  woSummary: DossierWorkOrderSummary;
  ledger: ProjectCostControlLedger;
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  reportStatementRefs: Record<string, ReportStatementReference[]>;
  initialFocusReportId?: string | null;
  onClearFocusReport?: () => void;
  onBack: () => void;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void> | void;
  onPreviewAttachment: (att: AttachmentRecord) => void;
  onOpenDocumentsTab: (filter?: { workOrderId?: string; reportId?: string }) => void;
}

const REPORT_BADGE: Record<ExecutionReportStatus, string> = {
  'ثبت اولیه گزارش اجرا': 'border-[#D5CFC2] bg-[#F5F3EE] text-[#4B5563]',
  'در انتظار بررسی': 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]',
  'تأیید فنی': 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]',
  'برگشت برای اصلاح': 'border-[#E7C29E] bg-[#FDF3E8] text-[#8A4A10]',
  'ردشده': 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]',
};

export const WorkOrderWorkspace: React.FC<WorkOrderWorkspaceProps> = ({
  woSummary,
  ledger,
  projectDocs,
  projectAttachments,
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

  // Create form state
  const [createOpen, setCreateOpen] = useState(false);
  const [cNum, setCNum] = useState('');
  const [cDate, setCDate] = useState(todayIsoDate());
  const [cQty, setCQty] = useState('');
  const [cRate, setCRate] = useState(String(workOrder.unitCost || 0));
  const [cDesc, setCDesc] = useState('');
  const [cVarReason, setCVarReason] = useState('');
  const [cDocIds, setCDocIds] = useState<string[]>([]);
  const [cAttIds, setCAttIds] = useState<string[]>([]);

  // Edit / view / history / decision states
  const [activeReportId, setActiveReportId] = useState<string | null>(initialFocusReportId);
  const [editingReportId, setEditingReportId] = useState<string | null>(initialFocusReportId);
  const [historyReportId, setHistoryReportId] = useState<string | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{
    report: WorkOrderExecutionReport;
    nextStatus: ExecutionReportStatus;
  } | null>(null);
  const [decisionNote, setDecisionNote] = useState('');

  const editingReport = useMemo(
    () => woSummary.reports.find((r) => r.id === editingReportId) ?? null,
    [woSummary.reports, editingReportId]
  );

  const [eQty, setEQty] = useState(editingReport ? String(editingReport.quantity) : '');
  const [eRate, setERate] = useState(editingReport ? String(editingReport.unitCost) : '');
  const [eDate, setEDate] = useState(editingReport ? editingReport.reportDate : todayIsoDate());
  const [eDesc, setEDesc] = useState(editingReport ? editingReport.description : '');
  const [eVarReason, setEVarReason] = useState(editingReport?.rateVarianceReason || '');
  const [eReason, setEReason] = useState('');
  const [eDocIds, setEDocIds] = useState<string[]>(editingReport?.linkedDocumentIds ?? []);
  const [eAttIds, setEAttIds] = useState<string[]>(editingReport?.linkedAttachmentIds ?? []);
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
    setEDocIds(r.linkedDocumentIds ?? []);
    setEAttIds(r.linkedAttachmentIds ?? []);
    setEAckIssued(false);
    setFeedback(null);
  };

  const docById = useMemo(() => new Map(projectDocs.map((d) => [d.id, d])), [projectDocs]);
  const attById = useMemo(() => new Map(projectAttachments.map((a) => [a.id, a])), [projectAttachments]);

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const handleStatusChange = async (nextStatus: WorkOrderStatus) => {
    setSaving(true);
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
      linkedDocumentIds: cDocIds,
      linkedAttachmentIds: cAttIds,
    });
    if (!out.ok || !out.ledger) {
      setFeedback({ ok: false, text: out.error || 'خطا در ثبت اعلام کارکرد.' });
      return;
    }
    setSaving(true);
    try {
      await onSaveLedger(out.ledger);
      setFeedback({
        ok: true,
        text: `اعلام کارکرد «${cNum}» به‌صورت رکورد مرجع واحد ثبت شد (بدون ثبت تکراری در اسناد هزینه).`,
      });
      setCreateOpen(false);
      setCNum('');
      setCQty('');
      setCRate(String(workOrder.unitCost || 0));
      setCDesc('');
      setCVarReason('');
      setCDocIds([]);
      setCAttIds([]);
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
      linkedDocumentIds: eDocIds,
      linkedAttachmentIds: eAttIds,
      acknowledgeIssuedStatementImpact: eAckIssued,
    });
    if (!out.ok || !out.ledger) {
      setFeedback({ ok: false, text: out.error || 'خطا در اصلاح اعلام کارکرد.' });
      return;
    }
    setSaving(true);
    try {
      await onSaveLedger(out.ledger);
      setFeedback({
        ok: true,
        text:
          (out.affectedIssuedStatements?.length ?? 0) > 0
            ? 'اصلاح اعلام با ثبت تاریخچه کامل انجام شد و وضعیت «نیازمند اصلاحیه صورت‌وضعیت» فعال گردید.'
            : 'اصلاح اعلام کارکرد با حفظ کامل سابقه قبلی در تاریخچه ثبت شد.',
      });
      setEditingReportId(null);
      onClearFocusReport?.();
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
    try {
      await onSaveLedger(out.ledger);
      setFeedback({
        ok: true,
        text: `وضعیت اعلام «${decisionTarget.report.reportNumber}» به «${decisionTarget.nextStatus}» به‌روزرسانی شد.`,
      });
      setDecisionTarget(null);
      setDecisionNote('');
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

        {woSummary.hasAmbiguousOverlap && (
          <div className="flex items-start gap-2 rounded-xl border border-[#E6D3A7] bg-[#FDF8EC] px-3.5 py-2.5 text-xs text-[#785616]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              این دستورکار دارای سند هزینه با وضعیت هم‌پوشانی نامشخص (unknown) است؛ برای جلوگیری از
              دوباره‌شماری، مبلغ آن در اسناد مستقل جمع زده نشده است.
            </span>
          </div>
        )}
      </div>

      {/* Create Canonical Execution Report */}
      {createOpen && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-2xl border border-[#243B5A]/30 bg-[#FAF8F3] p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#1D3250]">
              ثبت اعلام کارکرد جدید (رکورد مرجع واحد)
            </h4>
            <button type="button" onClick={() => setCreateOpen(false)} className="cursor-pointer">
              <X className="h-4 w-4 text-[#5B6573]" />
            </button>
          </div>
          <p className="text-[11px] text-[#5B6573]">
            هر اعلام فقط یک بار در همین جدول ثبت می‌شود و نامه/پیوست آن با شناسه متصل می‌گردد (ممنوعیت
            ثبت تکراری در اسناد هزینه).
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

          <LinkPicker
            docs={projectDocs}
            atts={projectAttachments}
            selectedDocIds={cDocIds}
            selectedAttIds={cAttIds}
            onToggleDoc={(id) => setCDocIds((prev) => toggleId(prev, id))}
            onToggleAtt={(id) => setCAttIds((prev) => toggleId(prev, id))}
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
              className="rounded-lg bg-[#243B5A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
            >
              ذخیره اعلام کارکرد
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
              const linkedDocs = (rep.linkedDocumentIds ?? [])
                .map((id) => docById.get(id))
                .filter(Boolean) as DocumentItem[];
              const linkedAtts = (rep.linkedAttachmentIds ?? [])
                .map((id) => attById.get(id))
                .filter(Boolean) as AttachmentRecord[];
              const isExpanded = activeReportId === rep.id;

              return (
                <div
                  key={rep.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    rep.needsStatementAmendmentReview
                      ? 'border-[#DFB8B8] bg-[#FBF6F6]'
                      : isExpanded
                        ? 'border-[#243B5A]/50 bg-[#FAF8F3]'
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
                        جزئیات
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
                    <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#E5E0D5] pt-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-[#243B5A]">
                          نامه‌های متصل ({toPersianDigits(linkedDocs.length)})
                        </div>
                        {linkedDocs.length === 0 ? (
                          <div className="text-[11px] text-[#64707D]">نامه‌ای متصل نشده است.</div>
                        ) : (
                          linkedDocs.map((d) => (
                            <div
                              key={d.id}
                              className="flex items-center gap-1.5 text-[11px] text-[#374151]"
                            >
                              <FileText className="h-3 w-3 text-[#243B5A]" />
                              <span>
                                {d.subject} {d.documentNumber ? `(شماره ${d.documentNumber})` : ''}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-[#243B5A]">
                          پیوست‌های متصل ({toPersianDigits(linkedAtts.length)})
                        </div>
                        {linkedAtts.length === 0 ? (
                          <div className="text-[11px] text-[#64707D]">پیوستی متصل نشده است.</div>
                        ) : (
                          linkedAtts.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => onPreviewAttachment(a)}
                              className="flex items-center gap-1.5 text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                            >
                              <Paperclip className="h-3 w-3" />
                              {a.fileName}
                            </button>
                          ))
                        )}
                      </div>
                      {rep.supervisorNote && (
                        <div className="sm:col-span-2 text-[11px] text-[#4B5563]">
                          یادداشت بررسی فنی: {rep.supervisorNote}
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
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleEditSubmit}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl space-y-3"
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
                placeholder="علت دقیق اصلاح مقدار، نرخ یا شرح را بنویسید..."
                className="w-full rounded-lg border border-[#243B5A]/40 px-3 py-1.5 text-xs"
              />
            </Field>

            <LinkPicker
              docs={projectDocs}
              atts={projectAttachments}
              selectedDocIds={eDocIds}
              selectedAttIds={eAttIds}
              onToggleDoc={(id) => setEDocIds((prev) => toggleId(prev, id))}
              onToggleAtt={(id) => setEAttIds((prev) => toggleId(prev, id))}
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
                className="rounded-lg bg-[#243B5A] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                ثبت اصلاح و تاریخچه
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Decision Modal */}
      {decisionTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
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
                className="rounded-lg bg-[#243B5A] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                ثبت وضعیت
              </button>
            </div>
          </form>
        </div>
      )}

      {/* History Modal */}
      {historyReport && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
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
        </div>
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

const LinkPicker: React.FC<{
  docs: DocumentItem[];
  atts: AttachmentRecord[];
  selectedDocIds: string[];
  selectedAttIds: string[];
  onToggleDoc: (id: string) => void;
  onToggleAtt: (id: string) => void;
}> = ({ docs, atts, selectedDocIds, selectedAttIds, onToggleDoc, onToggleAtt }) => (
  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-[#E5E0D5] bg-white p-3">
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold text-[#243B5A]">
        اتصال نامه اعلام کارکرد (فقط ارجاع با شناسه)
      </div>
      <div className="max-h-28 overflow-y-auto space-y-1">
        {docs.length === 0 ? (
          <div className="text-[11px] text-[#64707D]">نامه‌ای در پروژه ثبت نشده است.</div>
        ) : (
          docs.map((d) => (
            <label key={d.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
              <input
                type="checkbox"
                checked={selectedDocIds.includes(d.id)}
                onChange={() => onToggleDoc(d.id)}
              />
              <span className="truncate">
                {d.subject} {d.documentNumber ? `(${d.documentNumber})` : ''}
              </span>
            </label>
          ))
        )}
      </div>
    </div>
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold text-[#243B5A]">
        اتصال پیوست / فاکتور پشتیبان (بدون ثبت دوباره مبلغ)
      </div>
      <div className="max-h-28 overflow-y-auto space-y-1">
        {atts.length === 0 ? (
          <div className="text-[11px] text-[#64707D]">پیوستی در پروژه ثبت نشده است.</div>
        ) : (
          atts.map((a) => (
            <label key={a.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
              <input
                type="checkbox"
                checked={selectedAttIds.includes(a.id)}
                onChange={() => onToggleAtt(a.id)}
              />
              <span className="truncate">{a.fileName}</span>
            </label>
          ))
        )}
      </div>
    </div>
  </div>
);
