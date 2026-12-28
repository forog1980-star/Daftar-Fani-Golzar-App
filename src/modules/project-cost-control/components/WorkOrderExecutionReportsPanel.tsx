import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Edit2,
  FileCheck2,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  AttachmentRecord,
  ProgressStatement,
  Project,
} from '../../../types';
import {
  formatJalaliDate,
  formatTomanNumericFromRial,
  generateId,
  todayIsoDate,
  toPersianDigits,
} from '../../../utils/format';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { CleanNumericInput, MoneyInput } from '../../../components/common/FormattedNumberInput';
import { ConfirmDialog } from '../../../components/layout/ConfirmDialog';
import { isConfirmCancelledError, runWithConfirmBypass } from '../../../utils/globalConfirm';
import {
  calculateExecutionReportAmount,
  computeWorkOrderExecutionSummary,
  formatNumberFaSigned,
  formatRialFaSigned,
  getEffectiveWorkOrderItemIds,
  getEffectiveWorkOrderStageIds,
} from '../calculations';
import {
  COMMON_MEASUREMENT_UNITS,
  CostControlHistoryEntry,
  CostControlWorkOrder,
  EXECUTION_REPORT_STATUSES,
  ExecutionReportStatus,
  ExecutionStageExpenseDoc,
  ExecutionStageExpenseDocKind,
  ProjectCostControlLedger,
  WorkOrderExecutionReport,
} from '../types';
import {
  computeWorkOrderRateVariance,
  syncExecutionReportsToReviewDossier,
  validateExecutionStageEntry,
} from '../integratedWorkflow';

interface WorkOrderExecutionReportsPanelProps {
  project: Project;
  workOrder: CostControlWorkOrder;
  ledger: ProjectCostControlLedger;
  projectStatements: ProgressStatement[];
  projectAttachments: AttachmentRecord[];
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void>;
  onUploadAttachment?: (file: File) => Promise<AttachmentRecord | null>;
  onPreviewAttachment?: (att: AttachmentRecord) => void;
  autoOpenCreateKey?: number;
  onDirtyChange?: (dirty: boolean) => void;
  saveHandlerRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
}

function parseLocaleNum(raw: string): number {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٬,\s]/g, '')
    .replace(/٫/g, '.');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function reportStatusBadgeClass(status: ExecutionReportStatus): string {
  switch (status) {
    case 'تأیید فنی':
      return 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]';
    case 'در انتظار بررسی':
      return 'border-[#CAD6E6] bg-[#EEF3F9] text-[#1D3250]';
    case 'برگشت برای اصلاح':
      return 'border-[#E6D3A7] bg-[#FDF8EC] text-[#785616]';
    case 'ردشده':
      return 'border-[#E4B8B8] bg-[#FDF1F1] text-[#8E2C2C]';
    default:
      return 'border-[#D7D2C6] bg-[#FAF8F3] text-[#526071]';
  }
}

export const WorkOrderExecutionReportsPanel: React.FC<WorkOrderExecutionReportsPanelProps> = ({
  project,
  workOrder,
  ledger,
  projectStatements,
  projectAttachments,
  onSaveLedger,
  onUploadAttachment,
  onPreviewAttachment,
  autoOpenCreateKey = 0,
  onDirtyChange,
  saveHandlerRef,
}) => {
  const allReports = ledger.executionReports ?? [];
  const summary = useMemo(
    () => computeWorkOrderExecutionSummary(workOrder, allReports),
    [workOrder, allReports]
  );

  const stageById = useMemo(() => new Map(project.stages.map((s) => [s.id, s])), [project.stages]);
  const itemById = useMemo(() => new Map(ledger.items.map((i) => [i.id, i])), [ledger.items]);
  const statementById = useMemo(
    () => new Map(projectStatements.map((s) => [s.id, s])),
    [projectStatements]
  );
  const attById = useMemo(
    () => new Map(projectAttachments.map((a) => [a.id, a])),
    [projectAttachments]
  );

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkOrderExecutionReport | null>(null);
  const [pendingCloseOpen, setPendingCloseOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const initialSnapshotRef = useRef<string>('');

  // Form states
  const [fNumber, setFNumber] = useState('');
  const [fDate, setFDate] = useState(todayIsoDate());
  const [fPeriodStart, setFPeriodStart] = useState('');
  const [fPeriodEnd, setFPeriodEnd] = useState('');
  const [fPeriodLabel, setFPeriodLabel] = useState('');
  const [fQty, setFQty] = useState('');
  const [fUnit, setFUnit] = useState(workOrder.unit || 'عدد');
  const [fUnitCost, setFUnitCost] = useState(String(workOrder.unitCost || ''));
  const [fDesc, setFDesc] = useState('');
  const [fRecorder, setFRecorder] = useState('');
  const [fExecutor, setFExecutor] = useState(workOrder.executorName || '');
  // Policy §5-1: Technical Office registration counts as initial technical approval immediately
  const [fStatus, setFStatus] = useState<ExecutionReportStatus>('تأیید فنی');
  const [fSupervisorNote, setFSupervisorNote] = useState('');
  const [fRateVarianceReason, setFRateVarianceReason] = useState('');
  const [fHasRealExecutionReport, setFHasRealExecutionReport] = useState(true);
  const [fExpenseDocs, setFExpenseDocs] = useState<ExecutionStageExpenseDoc[]>([]);
  const [expDocKind, setExpDocKind] = useState<ExecutionStageExpenseDocKind>('فاکتور');
  const [expDocTitle, setExpDocTitle] = useState('');
  const [expDocNumber, setExpDocNumber] = useState('');
  const [expDocAmount, setExpDocAmount] = useState('');
  const [fLinkedStatementId, setFLinkedStatementId] = useState('');
  const [fLinkedStageIds, setFLinkedStageIds] = useState<string[]>([]);
  const [fLinkedItemIds, setFLinkedItemIds] = useState<string[]>([]);
  const [fLinkedAttIds, setFLinkedAttIds] = useState<string[]>([]);

  const liveRateVariance = computeWorkOrderRateVariance(
    workOrder,
    parseLocaleNum(fUnitCost)
  );

  const previewAmount = calculateExecutionReportAmount(
    parseLocaleNum(fQty),
    parseLocaleNum(fUnitCost)
  );

  const toggleId = (arr: string[], id: string) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  const openCreateForm = () => {
    setEditingId(null);
    const nextSeq = summary.totalReportsCount + 1;
    setFNumber(`ER-${workOrder.internalNumber || workOrder.letterNumber || 'WO'}-${nextSeq}`);
    setFDate(todayIsoDate());
    setFPeriodStart('');
    setFPeriodEnd('');
    setFPeriodLabel('');
    setFQty('');
    setFUnit(workOrder.unit || 'عدد');
    setFUnitCost(String(workOrder.unitCost || ''));
    setFDesc('');
    setFRecorder('');
    setFExecutor(workOrder.executorName || '');
    setFStatus('تأیید فنی');
    setFSupervisorNote('');
    setFRateVarianceReason('');
    setFHasRealExecutionReport(true);
    setFExpenseDocs([]);
    setExpDocTitle('');
    setExpDocNumber('');
    setExpDocAmount('');
    setFLinkedStatementId('');
    setFLinkedStageIds(getEffectiveWorkOrderStageIds(workOrder));
    setFLinkedItemIds(getEffectiveWorkOrderItemIds(workOrder));
    setFLinkedAttIds([]);
    initialSnapshotRef.current = JSON.stringify({
      fNumber: `ER-${workOrder.internalNumber || workOrder.letterNumber || 'WO'}-${nextSeq}`,
      fDate: todayIsoDate(),
      fPeriodStart: '',
      fPeriodEnd: '',
      fPeriodLabel: '',
      fQty: '',
      fUnit: workOrder.unit || 'عدد',
      fUnitCost: String(workOrder.unitCost || ''),
      fDesc: '',
      fRecorder: '',
      fExecutor: workOrder.executorName || '',
      fStatus: 'تأیید فنی',
      fSupervisorNote: '',
      fRateVarianceReason: '',
      fHasRealExecutionReport: true,
      fExpenseDocs: [],
      fLinkedStatementId: '',
      fLinkedStageIds: getEffectiveWorkOrderStageIds(workOrder),
      fLinkedItemIds: getEffectiveWorkOrderItemIds(workOrder),
      fLinkedAttIds: [],
    });
    setFeedback(null);
    setShowForm(true);
  };

  const lastAutoOpenKeyRef = useRef(0);
  useEffect(() => {
    if (autoOpenCreateKey > 0 && autoOpenCreateKey !== lastAutoOpenKeyRef.current) {
      lastAutoOpenKeyRef.current = autoOpenCreateKey;
      openCreateForm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenCreateKey]);

  const currentSnapshot = JSON.stringify({
    fNumber,
    fDate,
    fPeriodStart,
    fPeriodEnd,
    fPeriodLabel,
    fQty,
    fUnit,
    fUnitCost,
    fDesc,
    fRecorder,
    fExecutor,
    fStatus,
    fSupervisorNote,
    fRateVarianceReason,
    fHasRealExecutionReport,
    fExpenseDocs,
    fLinkedStatementId,
    fLinkedStageIds,
    fLinkedItemIds,
    fLinkedAttIds,
  });

  const isPanelDirty =
    showForm && Boolean(initialSnapshotRef.current) && currentSnapshot !== initialSnapshotRef.current;

  useEffect(() => {
    onDirtyChange?.(isPanelDirty);
  }, [isPanelDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openEditForm = (rep: WorkOrderExecutionReport) => {
    setEditingId(rep.id);
    setFNumber(rep.reportNumber);
    setFDate(rep.reportDate || todayIsoDate());
    setFPeriodStart(rep.periodStart || '');
    setFPeriodEnd(rep.periodEnd || '');
    setFPeriodLabel(rep.periodLabel || '');
    setFQty(String(rep.quantity));
    setFUnit(rep.unit || workOrder.unit || 'عدد');
    setFUnitCost(String(rep.unitCost));
    setFDesc(rep.description || '');
    setFRecorder(rep.recorderName || '');
    setFExecutor(rep.executorName || '');
    setFStatus(rep.status);
    setFSupervisorNote(rep.supervisorNote || '');
    setFRateVarianceReason(rep.rateVarianceReason || '');
    setFHasRealExecutionReport(rep.hasRealExecutionReport !== false);
    setFExpenseDocs(rep.expenseDocs ?? []);
    setExpDocTitle('');
    setExpDocNumber('');
    setExpDocAmount('');
    setFLinkedStatementId(rep.linkedStatementId || '');
    setFLinkedStageIds(rep.linkedStageIds ?? []);
    setFLinkedItemIds(rep.linkedItemIds ?? []);
    setFLinkedAttIds(rep.linkedAttachmentIds ?? []);
    initialSnapshotRef.current = JSON.stringify({
      fNumber: rep.reportNumber,
      fDate: rep.reportDate || todayIsoDate(),
      fPeriodStart: rep.periodStart || '',
      fPeriodEnd: rep.periodEnd || '',
      fPeriodLabel: rep.periodLabel || '',
      fQty: String(rep.quantity),
      fUnit: rep.unit || workOrder.unit || 'عدد',
      fUnitCost: String(rep.unitCost),
      fDesc: rep.description || '',
      fRecorder: rep.recorderName || '',
      fExecutor: rep.executorName || '',
      fStatus: rep.status,
      fSupervisorNote: rep.supervisorNote || '',
      fRateVarianceReason: rep.rateVarianceReason || '',
      fHasRealExecutionReport: rep.hasRealExecutionReport !== false,
      fExpenseDocs: rep.expenseDocs ?? [],
      fLinkedStatementId: rep.linkedStatementId || '',
      fLinkedStageIds: rep.linkedStageIds ?? [],
      fLinkedItemIds: rep.linkedItemIds ?? [],
      fLinkedAttIds: rep.linkedAttachmentIds ?? [],
    });
    setFeedback(null);
    setShowForm(true);
  };

  const executeSave = async (): Promise<boolean> => {
    if (savingRef.current) return false;
    const qty = parseLocaleNum(fQty);
    const unitCost = parseLocaleNum(fUnitCost);
    if (!fNumber.trim()) {
      setFeedback({ tone: 'error', text: 'وارد کردن شماره گزارش اجرا الزامی است.' });
      return false;
    }
    if (qty <= 0) {
      setFeedback({ tone: 'error', text: 'مقدار کارکرد انجام‌شده باید بزرگ‌تر از صفر باشد.' });
      return false;
    }
    if (unitCost < 0) {
      setFeedback({ tone: 'error', text: 'بهای واحد کارکرد نمی‌تواند منفی باشد.' });
      return false;
    }
    if (
      (fStatus === 'برگشت برای اصلاح' || fStatus === 'ردشده') &&
      !fSupervisorNote.trim()
    ) {
      setFeedback({
        tone: 'error',
        text: 'در وضعیت «برگشت برای اصلاح» یا «ردشده»، درج توضیحات ناظر الزامی است.',
      });
      return false;
    }

    const stageCheck = validateExecutionStageEntry({
      workOrder,
      existingReports: allReports,
      editingReportId: editingId,
      reportNumber: fNumber.trim(),
      quantity: qty,
      unitCost,
      rateVarianceReason: fRateVarianceReason,
      status: fStatus,
    });
    if (!stageCheck.valid) {
      setFeedback({
        tone: 'error',
        text: stageCheck.error || 'اطلاعات مرحله اجرا معتبر نیست.',
      });
      return false;
    }

    savingRef.current = true;
    setSaving(true);

    const now = new Date().toISOString();
    const existing = editingId ? allReports.find((r) => r.id === editingId) : undefined;
    const computedAmount = stageCheck.computedAmount;
    const recorderClean = fRecorder.trim() || undefined;
    const isTechApproved = fStatus === 'تأیید فنی';
    const historyEntry: CostControlHistoryEntry = {
      id: generateId('er_h'),
      timestamp: now,
      action: existing ? 'ویرایش مرحله اجرا' : isTechApproved ? 'ثبت و تأیید فنی اولیه مرحله' : 'ثبت مرحله اجرا',
      summary: existing
        ? `به‌روزرسانی مرحله ${fNumber.trim()} — مقدار: ${qty} ${fUnit.trim() || workOrder.unit || 'عدد'} — وضعیت: ${fStatus}`
        : `ثبت مرحله ${fNumber.trim()} به مبلغ ${formatRialFaSigned(computedAmount)} (${fStatus})${stageCheck.rateVariance.hasVariance ? ` · اختلاف نرخ: ${formatRialFaSigned(stageCheck.rateVariance.diffPerUnit)}` : ''}`,
    };

    const record: WorkOrderExecutionReport = {
      id: existing?.id || generateId('wo_exec_rep'),
      projectId: project.id,
      workOrderId: workOrder.id,
      reportNumber: fNumber.trim(),
      reportDate: fDate || todayIsoDate(),
      periodStart: fPeriodStart || undefined,
      periodEnd: fPeriodEnd || undefined,
      periodLabel: fPeriodLabel.trim() || undefined,
      quantity: qty,
      unit: fUnit.trim() || workOrder.unit || 'عدد',
      unitCost,
      computedAmount,
      description: fDesc.trim(),
      recorderName: recorderClean,
      executorName: fExecutor.trim() || undefined,
      status: fStatus,
      supervisorNote: fSupervisorNote.trim() || undefined,
      workOrderInitialUnitCost: existing?.workOrderInitialUnitCost ?? workOrder.unitCost,
      rateVarianceReason: stageCheck.rateVariance.hasVariance ? fRateVarianceReason.trim() : undefined,
      expenseDocs: fExpenseDocs.length > 0 ? fExpenseDocs : undefined,
      hasRealExecutionReport: fHasRealExecutionReport,
      recordedBy: existing?.recordedBy ?? recorderClean,
      recordedAt: existing?.recordedAt ?? now,
      technicalApprovedBy: isTechApproved
        ? existing?.technicalApprovedBy ?? recorderClean ?? 'کاربر دفتر فنی'
        : existing?.technicalApprovedBy,
      technicalApprovedAt: isTechApproved
        ? existing?.technicalApprovedAt ?? now
        : existing?.technicalApprovedAt,
      linkedStatementId: fLinkedStatementId || undefined,
      linkedStageIds: fLinkedStageIds,
      linkedItemIds: fLinkedItemIds,
      linkedAttachmentIds: fLinkedAttIds,
      changeHistory: [...(existing?.changeHistory ?? []), historyEntry].slice(-40),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const nextReports = existing
      ? allReports.map((r) => (r.id === existing.id ? record : r))
      : [...allReports, record];

    const nextLedger = syncExecutionReportsToReviewDossier({
      ledger: {
        ...ledger,
        executionReports: nextReports,
      },
      workOrder,
      projectTitle: project.title,
      nowIso: now,
    });

    try {
      await onSaveLedger(nextLedger);
    } catch (err) {
      if (isConfirmCancelledError(err)) {
        return false;
      }
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی کارکرد و هزینه.',
      });
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
    initialSnapshotRef.current = '';
    setShowForm(false);
    setEditingId(null);
    setFeedback({
      tone: 'success',
      text: existing
        ? `مرحله کارکرد «${record.reportNumber}» به‌روزرسانی شد و مانده دستورکار و دفتر کل کارکرد و هزینه به‌صورت خودکار همگام‌سازی گردید.`
        : `مرحله کارکرد «${record.reportNumber}» ثبت شد؛ مانده دستورکار، هزینه تجمعی پروژه و دفتر کل کارکرد و هزینه به‌صورت خودکار به‌روز شدند (بدون ایجاد خودکار صورت‌وضعیت یا پرداخت).`,
    });
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSave();
  };

  useEffect(() => {
    if (!saveHandlerRef) return;
    saveHandlerRef.current = isPanelDirty ? executeSave : null;
    return () => {
      if (saveHandlerRef) saveHandlerRef.current = null;
    };
  });

  const requestCloseForm = () => {
    if (isPanelDirty) {
      setPendingCloseOpen(true);
      return;
    }
    initialSnapshotRef.current = '';
    setShowForm(false);
    setEditingId(null);
  };

  const handleQuickStatusChange = async (
    rep: WorkOrderExecutionReport,
    nextStatus: ExecutionReportStatus
  ) => {
    const now = new Date().toISOString();
    const updated: WorkOrderExecutionReport = {
      ...rep,
      status: nextStatus,
      technicalApprovedBy:
        nextStatus === 'تأیید فنی'
          ? rep.technicalApprovedBy ?? rep.recorderName ?? 'کاربر دفتر فنی'
          : rep.technicalApprovedBy,
      technicalApprovedAt:
        nextStatus === 'تأیید فنی' ? rep.technicalApprovedAt ?? now : rep.technicalApprovedAt,
      changeHistory: [
        ...(rep.changeHistory ?? []),
        {
          id: generateId('er_h'),
          timestamp: now,
          action: 'تغییر وضعیت گزارش اجرا',
          summary: `${rep.status} ← ${nextStatus}`,
        },
      ].slice(-40),
      updatedAt: now,
    };
    const nextReports = allReports.map((r) => (r.id === rep.id ? updated : r));
    await onSaveLedger(
      syncExecutionReportsToReviewDossier({
        ledger: {
          ...ledger,
          executionReports: nextReports,
        },
        workOrder,
        projectTitle: project.title,
        nowIso: now,
      })
    );
    setFeedback({
      tone: 'success',
      text:
        nextStatus === 'تأیید فنی'
          ? `گزارش «${rep.reportNumber}» تأیید فنی شد و در مانده دستورکار و دفتر کل کارکرد و هزینه منظور گردید (بدون ایجاد خودکار صورت‌وضعیت یا پرداخت).`
          : `وضعیت گزارش «${rep.reportNumber}» به «${nextStatus}» تغییر یافت و دفتر کل به‌روزرسانی شد.`,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const nextReports = allReports.filter((r) => r.id !== deleteTarget.id);
    await runWithConfirmBypass(() =>
      onSaveLedger(
        syncExecutionReportsToReviewDossier({
          ledger: {
            ...ledger,
            executionReports: nextReports,
          },
          workOrder,
          projectTitle: project.title,
        })
      )
    );
    setFeedback({
      tone: 'success',
      text: `مرحله کارکرد «${deleteTarget.reportNumber}» حذف و مانده دستورکار و دفتر کل به‌روزرسانی شد.`,
    });
    setDeleteTarget(null);
  };

  return (
    <div className="rounded-xl border border-[#D7D2C6] bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E5DE] pb-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-[#243B5A]" />
          <h4 className="text-sm font-bold text-[#1D3250]">
            سوابق کارکرد و هزینه دستورکار ({toPersianDigits(summary.totalReportsCount)})
          </h4>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#245740] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>ثبت کارکرد و هزینه جدید</span>
        </button>
      </div>

      {/* Execution Summary KPI Strip (Strictly derived from linked execution reports!) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 text-xs tabular-nums">
        <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-2.5">
          <div className="text-[10.5px] text-[#5B6573]">مقدار اولیه دستورکار</div>
          <div className="mt-0.5 font-bold text-[#1D3250]">
            {formatNumberFaSigned(summary.initialQuantity, 2)} {workOrder.unit || 'عدد'}
          </div>
        </div>
        <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-2.5">
          <div className="text-[10.5px] text-[#5B6573]">گزارش‌های ثبت‌شده (شامل در انتظار)</div>
          <div className="mt-0.5 font-bold text-[#1D3250]">
            {formatNumberFaSigned(summary.totalRecordedQuantity, 2)} {workOrder.unit || 'عدد'}
          </div>
          <div className="text-[10px] text-[#64707D]">
            {formatRialFaSigned(summary.totalRecordedAmount)}
          </div>
        </div>
        <div className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-2.5">
          <div className="text-[10.5px] text-[#785616]">در انتظار بررسی فنی</div>
          <div className="mt-0.5 font-bold text-[#785616]">
            {formatNumberFaSigned(summary.pendingQuantity, 2)} {workOrder.unit || 'عدد'}
          </div>
          <div className="text-[10px] text-[#785616]">
            {formatRialFaSigned(summary.pendingAmount)}
          </div>
        </div>
        <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-2.5">
          <div className="text-[10.5px] text-[#1E4D38]">کارکرد تأییدشده فنی</div>
          <div className="mt-0.5 font-bold text-[#1E4D38]">
            {formatNumberFaSigned(summary.approvedQuantity, 2)} {workOrder.unit || 'عدد'}
          </div>
          <div className="text-[10px] text-[#2D6A4F]">
            {formatRialFaSigned(summary.approvedAmount)}
          </div>
        </div>
        <div className="rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] p-2.5">
          <div className="text-[10.5px] text-[#1D3250]">مانده مقدار (نسبت به تأیید)</div>
          <div
            className={`mt-0.5 font-bold ${
              summary.remainingQuantityVsApproved < 0 ? 'text-[#9E3B3B]' : 'text-[#1D3250]'
            }`}
          >
            {formatNumberFaSigned(summary.remainingQuantityVsApproved, 2)} {workOrder.unit || 'عدد'}
          </div>
          <div className="text-[10px] text-[#526071]">
            مانده مبلغ: {formatRialFaSigned(summary.remainingAmountVsApproved)}
          </div>
        </div>
        <div className="rounded-lg border border-[#E2DDD2] bg-white p-2.5 space-y-0.5 text-[10.5px]">
          <div className="flex justify-between">
            <span className="text-[#1E4D38]">تأیید فنی:</span>
            <span className="font-bold">{toPersianDigits(summary.approvedCount)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#785616]">در انتظار:</span>
            <span className="font-bold">{toPersianDigits(summary.pendingCount)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9E3B3B]">برگشتی / ردشده:</span>
            <span className="font-bold">
              {toPersianDigits(summary.returnedCount)} / {toPersianDigits(summary.rejectedCount)}
            </span>
          </div>
        </div>
      </div>

      {summary.initialQuantity > 0 && summary.approvedQuantity > summary.initialQuantity && (
        <div className="rounded-lg border border-[#DFB8B8] bg-[#FBF1F1] px-3 py-2 text-[11px] font-semibold text-[#8A2E2E]">
          هشدار مازاد کارکرد: مقدار تأییدشده فنی از مقدار اولیه دستورکار به اندازه{' '}
          {formatNumberFaSigned(summary.approvedQuantity - summary.initialQuantity, 2)}{' '}
          {workOrder.unit || 'عدد'} بیشتر است (درصد پیشرفت روی ۱۰۰٪ محدود شده است).
        </div>
      )}

      {/* Explicit Policy & Separation Notice */}
      <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-3 py-2 text-[11px] text-[#1E4D38]">
        ثبت مرحله جدید توسط دفتر فنی به معنی <strong>تأیید فنی اولیه</strong> است و بلافاصله از مانده دستورکار کسر و در هزینه تجمعی پروژه منظور می‌شود. تأیید نهایی ناظر و صدور صورت‌وضعیت مراحل مستقل هستند و صدور صورت‌وضعیت صرفاً بر پایه کارکردهای تأییدشده فنی انجام می‌شود.
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
            feedback.tone === 'success'
              ? 'border-[#A7C4B5] bg-[#EEF6F1] text-[#1E4D38]'
              : 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
          }`}
        >
          <div className="flex items-center gap-1.5">
            {feedback.tone === 'success' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Create / Edit Execution Report Form */}
      {showForm && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-xl border border-[#CAD6E6] bg-[#F8FAFC] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-bold text-[#1D3250]">
              {editingId ? 'ویرایش کارکرد و هزینه مرحله' : 'ثبت کارکرد و هزینه جدید'}
            </h5>
            <button
              type="button"
              onClick={requestCloseForm}
              className="text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
              title="بستن فرم"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">شماره گزارش اجرا *</label>
              <input
                type="text"
                required
                value={fNumber}
                onChange={(e) => setFNumber(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">تاریخ گزارش *</label>
              <JalaliDateInput value={fDate} onChange={setFDate} compact ariaLabel="تاریخ گزارش اجرا" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">دوره / بازه کارکرد</label>
              <input
                type="text"
                value={fPeriodLabel}
                onChange={(e) => setFPeriodLabel(e.target.value)}
                placeholder="مثلاً: نیمه اول دی ۱۴۰۵"
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">وضعیت گزارش</label>
              <select
                value={fStatus}
                onChange={(e) => setFStatus(e.target.value as ExecutionReportStatus)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              >
                {EXECUTION_REPORT_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">شروع بازه (اختیاری)</label>
              <JalaliDateInput value={fPeriodStart} onChange={setFPeriodStart} compact ariaLabel="شروع بازه کارکرد" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">پایان بازه (اختیاری)</label>
              <JalaliDateInput value={fPeriodEnd} onChange={setFPeriodEnd} compact ariaLabel="پایان بازه کارکرد" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">مسئول ثبت</label>
              <input
                type="text"
                value={fRecorder}
                onChange={(e) => setFRecorder(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">مجری</label>
              <input
                type="text"
                value={fExecutor}
                onChange={(e) => setFExecutor(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">مقدار انجام‌شده *</label>
              <CleanNumericInput
                allowDecimal
                required
                showWords={false}
                value={fQty}
                onValueChange={(_, clean) => setFQty(clean)}
                placeholder="مثلاً: ۵۰"
                ariaLabel="مقدار انجام‌شده"
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">واحد اندازه‌گیری</label>
              <input
                type="text"
                list="er-units"
                value={fUnit}
                onChange={(e) => setFUnit(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
              <datalist id="er-units">
                {COMMON_MEASUREMENT_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">بهای واحد کارکرد (ریال) *</label>
              <MoneyInput
                unit="ریال"
                required
                showNumericToman
                value={fUnitCost}
                onValueChange={(_, clean) => setFUnitCost(clean)}
                placeholder="مثلاً: ۱۵۰٬۰۰۰٬۰۰۰"
                ariaLabel="بهای واحد کارکرد (ریال)"
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#526071]">
                مبلغ کارکرد محاسبه‌شده
              </label>
              <div className="flex h-9 items-center rounded-lg border border-[#B9C8DC] bg-[#E5EBF2] px-3 text-xs font-bold tabular-nums text-[#1D3250]">
                {formatRialFaSigned(previewAmount)}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-[#2D6A4F] tabular-nums">
                معادل: {formatTomanNumericFromRial(previewAmount)}
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">شرح عملیات انجام‌شده</label>
              <textarea
                rows={2}
                value={fDesc}
                onChange={(e) => setFDesc(e.target.value)}
                className="w-full rounded-lg border border-[#CEC8BA] bg-white p-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">توضیحات ناظر</label>
              <textarea
                rows={2}
                value={fSupervisorNote}
                onChange={(e) => setFSupervisorNote(e.target.value)}
                placeholder="در صورت برگشت یا رد گزارش، دلیل را ثبت کنید..."
                className="w-full rounded-lg border border-[#CEC8BA] bg-white p-2 text-xs"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4 rounded-lg border border-[#D7D2C6] bg-white px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span>مقدار اولیه دستورکار: <strong>{formatNumberFaSigned(summary.initialQuantity)} {workOrder.unit || 'عدد'}</strong></span>
              <span>نرخ اولیه: <strong>{formatRialFaSigned(workOrder.unitCost)}</strong></span>
              <span>اجراشده معتبر تا این لحظه: <strong>{formatNumberFaSigned(summary.approvedQuantity)} {workOrder.unit || 'عدد'}</strong></span>
              <span className="text-[#1D3250]">مانده دستورکار: <strong>{formatNumberFaSigned(summary.remainingQuantityVsApproved)} {workOrder.unit || 'عدد'}</strong></span>
            </div>

            {liveRateVariance.hasVariance && (
              <div className="sm:col-span-2 lg:col-span-4 rounded-lg border border-[#E6C27A] bg-[#FDF6E4] p-3 space-y-2 text-xs text-[#7A520D]">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    اختلاف نرخ با دستورکار اولیه: {formatRialFaSigned(liveRateVariance.diffPerUnit)} به ازای هر {fUnit || workOrder.unit || 'عدد'} (نرخ اولیه دستورکار محفوظ می‌ماند)
                  </span>
                </div>
                <input
                  type="text"
                  value={fRateVarianceReason}
                  onChange={(e) => setFRateVarianceReason(e.target.value)}
                  placeholder="ثبت دلیل اختلاف نرخ واحد الزامی است..."
                  className="h-9 w-full rounded-lg border border-[#E6C27A] bg-white px-2.5 text-xs text-[#1F2933]"
                />
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-4 rounded-lg border border-[#CAD6E6] bg-white p-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-[#1D3250]">اسناد هزینه و فاکتورهای مرتبط با این مرحله (بدون نیاز به ورود مجدد)</div>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1E4D38] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fHasRealExecutionReport}
                    onChange={(e) => setFHasRealExecutionReport(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1E4D38]"
                  />
                  <span>دارای گزارش اجرای واقعی (سند هزینه جایگزین آن نمی‌شود)</span>
                </label>
              </div>
              <div className="text-[10.5px] text-[#7A520D]">
                توجه: فاکتور یا سند هزینه به‌تنهایی گزارش اجرای واقعی محسوب نمی‌شود؛ این اسناد صرفاً برای مستندسازی هزینه به همین مرحله متصل می‌شوند.
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-end">
                <select
                  value={expDocKind}
                  onChange={(e) => setExpDocKind(e.target.value as ExecutionStageExpenseDocKind)}
                  className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-[11px] sm:col-span-2"
                >
                  <option value="فاکتور">فاکتور</option>
                  <option value="سند هزینه">سند هزینه</option>
                  <option value="رسید">رسید</option>
                  <option value="سایر">سایر</option>
                </select>
                <input
                  type="text"
                  value={expDocTitle}
                  onChange={(e) => setExpDocTitle(e.target.value)}
                  placeholder="عنوان سند / فاکتور..."
                  className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-[11px] sm:col-span-4"
                />
                <input
                  type="text"
                  value={expDocNumber}
                  onChange={(e) => setExpDocNumber(e.target.value)}
                  placeholder="شماره سند"
                  className="h-8 rounded-lg border border-[#CEC8BA] bg-white px-2 text-[11px] sm:col-span-2"
                />
                <div className="sm:col-span-3">
                  <MoneyInput
                    unit="ریال"
                    compact
                    showWords={false}
                    value={expDocAmount}
                    onValueChange={(_, clean) => setExpDocAmount(clean)}
                    placeholder="مبلغ (ریال)"
                    ariaLabel="مبلغ سند هزینه"
                    className="h-8 w-full rounded-lg border border-[#CEC8BA] bg-white px-2 text-[11px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const cleanTitle = expDocTitle.trim();
                    const amt = parseLocaleNum(expDocAmount);
                    if (!cleanTitle || amt < 0) return;
                    setFExpenseDocs((prev) => [
                      ...prev,
                      {
                        id: generateId('stage_doc'),
                        kind: expDocKind,
                        title: cleanTitle,
                        documentNumber: expDocNumber.trim() || undefined,
                        documentDate: fDate || todayIsoDate(),
                        amount: amt,
                        isFieldExecutionReport: false,
                        addedAt: new Date().toISOString(),
                      },
                    ]);
                    setExpDocTitle('');
                    setExpDocNumber('');
                    setExpDocAmount('');
                  }}
                  className="h-8 rounded-lg bg-[#243B5A] px-2.5 text-[11px] font-semibold text-white hover:bg-[#1D3250] cursor-pointer sm:col-span-1"
                >
                  افزودن
                </button>
              </div>
              {fExpenseDocs.length > 0 && (
                <div className="space-y-1">
                  {fExpenseDocs.map((ed) => (
                    <div
                      key={ed.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E2DDD2] bg-[#FAF8F3] px-2.5 py-1.5 text-[11px] tabular-nums"
                    >
                      <span>
                        <strong>{ed.kind}</strong>: {ed.title}
                        {ed.documentNumber ? ` (شماره ${toPersianDigits(ed.documentNumber)})` : ''} — {formatRialFaSigned(ed.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFExpenseDocs((prev) => prev.filter((x) => x.id !== ed.id))}
                        className="text-[#8E2C2C] hover:underline cursor-pointer"
                      >
                        حذف
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[#263448]">
                ارجاع اختیاری به صورت‌وضعیت مستقل
              </label>
              <select
                value={fLinkedStatementId}
                onChange={(e) => setFLinkedStatementId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-white px-2.5 text-xs"
              >
                <option value="">— بدون ارجاع به صورت‌وضعیت —</option>
                {projectStatements.map((st) => (
                  <option key={st.id} value={st.id}>
                    {`صورت‌وضعیت ${st.statementType} شماره ${st.statementNumber}`} ({st.status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
            <div className="rounded-lg border border-[#E2DDD2] bg-white p-2.5">
              <div className="mb-1.5 text-[11px] font-semibold text-[#334155]">
                مراحل اجرایی مرتبط ({toPersianDigits(fLinkedStageIds.length)})
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto">
                {project.stages.map((st) => (
                  <label key={st.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fLinkedStageIds.includes(st.id)}
                      onChange={() => setFLinkedStageIds((p) => toggleId(p, st.id))}
                      className="accent-[#243B5A]"
                    />
                    <span className="truncate">{st.title}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-[#E2DDD2] bg-white p-2.5">
              <div className="mb-1.5 text-[11px] font-semibold text-[#334155]">
                موضوعات مرتبط ({toPersianDigits(fLinkedItemIds.length)})
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto">
                {ledger.items.length === 0 ? (
                  <span className="text-[11px] text-[#788290]">موضوعی ثبت نشده است.</span>
                ) : (
                  ledger.items.map((it) => (
                    <label key={it.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fLinkedItemIds.includes(it.id)}
                        onChange={() => setFLinkedItemIds((p) => toggleId(p, it.id))}
                        className="accent-[#243B5A]"
                      />
                      <span className="truncate">{it.title}</span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-lg border border-[#E2DDD2] bg-white p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#334155]">
                  پیوست‌ها و تصاویر ({toPersianDigits(fLinkedAttIds.length)})
                </span>
                {onUploadAttachment && (
                  <label className="inline-flex items-center gap-1 rounded border border-[#CAD6E6] bg-[#EEF3F9] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D3250] hover:bg-[#DFE8F4] cursor-pointer">
                    <Plus className="h-3 w-3" />
                    <span>افزودن فایل / تصویر</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files ?? []);
                        e.target.value = '';
                        if (files.length === 0) return;
                        void (async () => {
                          const newIds: string[] = [];
                          for (const file of files) {
                            const uploaded = await onUploadAttachment(file);
                            if (uploaded?.id) newIds.push(uploaded.id);
                          }
                          if (newIds.length > 0) {
                            setFLinkedAttIds((prev) => Array.from(new Set([...prev, ...newIds])));
                          }
                        })();
                      }}
                    />
                  </label>
                )}
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto">
                {projectAttachments.length === 0 ? (
                  <span className="text-[11px] text-[#788290]">پیوستی موجود نیست.</span>
                ) : (
                  projectAttachments.map((att) => (
                    <label key={att.id} className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fLinkedAttIds.includes(att.id)}
                        onChange={() => setFLinkedAttIds((p) => toggleId(p, att.id))}
                        className="accent-[#243B5A]"
                      />
                      <span className="truncate">{att.fileName}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2DDD2]">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="rounded-lg border border-[#CEC8BA] bg-white px-3 py-1.5 text-xs font-medium text-[#425264] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#2D6A4F] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#245740] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {saving ? 'در حال ثبت...' : editingId ? 'ذخیره تغییرات مرحله' : 'ثبت کارکرد و هزینه'}
            </button>
          </div>
        </form>
      )}

      {/* Reports List */}
      {summary.reports.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#D7D2C6] bg-[#FAF8F3] py-6 text-center text-xs text-[#64707D]">
          هنوز گزارش اجرایی برای این دستورکار ثبت نشده است.
        </div>
      ) : (
        <div className="space-y-2.5">
          {summary.reports.map((rep) => {
            const stRef = rep.linkedStatementId ? statementById.get(rep.linkedStatementId) : undefined;
            const atts = (rep.linkedAttachmentIds ?? [])
              .map((id) => attById.get(id))
              .filter(Boolean) as AttachmentRecord[];
            return (
              <div
                key={rep.id}
                className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-3.5 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#1D3250]">{rep.reportNumber}</span>
                      <span className={`rounded border px-2 py-0.5 text-[10.5px] font-semibold ${reportStatusBadgeClass(rep.status)}`}>
                        {rep.status}
                      </span>
                      <span className="text-[11px] text-[#5B6573]">
                        تاریخ: {formatJalaliDate(rep.reportDate)}
                      </span>
                      {(rep.periodLabel || rep.periodStart || rep.periodEnd) && (
                        <span className="text-[11px] text-[#5B6573]">
                          · دوره: {rep.periodLabel || `${rep.periodStart ? formatJalaliDate(rep.periodStart) : '—'} تا ${rep.periodEnd ? formatJalaliDate(rep.periodEnd) : '—'}`}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#263448] tabular-nums">
                      مقدار: <strong>{formatNumberFaSigned(rep.quantity, 2)} {rep.unit}</strong> × بهای واحد:{' '}
                      <strong>{formatRialFaSigned(rep.unitCost)}</strong> = مبلغ کارکرد:{' '}
                      <strong className="text-[#1D3250]">{formatRialFaSigned(calculateExecutionReportAmount(rep.quantity, rep.unitCost))}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {rep.status === 'ثبت اولیه گزارش اجرا' && (
                      <button
                        type="button"
                        onClick={() => void handleQuickStatusChange(rep, 'در انتظار بررسی')}
                        className="inline-flex items-center gap-1 rounded border border-[#CAD6E6] bg-white px-2 py-1 text-[10.5px] font-medium text-[#1D3250] hover:bg-[#EEF3F9] cursor-pointer"
                      >
                        <Send className="h-3 w-3" />
                        <span>ارسال برای بررسی</span>
                      </button>
                    )}
                    {(rep.status === 'ثبت اولیه گزارش اجرا' ||
                      rep.status === 'در انتظار بررسی' ||
                      rep.status === 'برگشت برای اصلاح') && (
                      <button
                        type="button"
                        onClick={() => void handleQuickStatusChange(rep, 'تأیید فنی')}
                        className="inline-flex items-center gap-1 rounded border border-[#B6D1C2] bg-[#EEF6F1] px-2 py-1 text-[10.5px] font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] cursor-pointer"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        <span>تأیید فنی</span>
                      </button>
                    )}
                    {rep.status !== 'برگشت برای اصلاح' && rep.status !== 'ردشده' && (
                      <button
                        type="button"
                        onClick={() => void handleQuickStatusChange(rep, 'برگشت برای اصلاح')}
                        className="inline-flex items-center gap-1 rounded border border-[#E6D3A7] bg-[#FDF8EC] px-2 py-1 text-[10.5px] font-medium text-[#785616] cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>برگشت</span>
                      </button>
                    )}
                    {rep.status !== 'ردشده' && (
                      <button
                        type="button"
                        onClick={() => void handleQuickStatusChange(rep, 'ردشده')}
                        className="inline-flex items-center gap-1 rounded border border-[#E4B8B8] bg-[#FDF1F1] px-2 py-1 text-[10.5px] font-medium text-[#8E2C2C] cursor-pointer"
                      >
                        <XCircle className="h-3 w-3" />
                        <span>رد</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditForm(rep)}
                      className="rounded border border-[#D7D2C6] bg-white p-1 text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                      title="ویرایش گزارش"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(rep)}
                      className="rounded border border-[#E4B8B8] bg-white p-1 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                      title="حذف گزارش"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {rep.description && <p className="text-[#334155] leading-5">{rep.description}</p>}
                {rep.rateVarianceReason && (
                  <div className="rounded border border-[#E6C27A] bg-[#FDF6E4] px-2.5 py-1.5 text-[11px] text-[#7A520D]">
                    <span className="font-semibold">دلیل اختلاف نرخ واحد: </span>
                    {rep.rateVarianceReason}
                  </div>
                )}
                {(rep.expenseDocs ?? []).length > 0 && (
                  <div className="rounded-lg border border-[#CAD6E6] bg-white px-2.5 py-2 space-y-1 text-[11px] tabular-nums">
                    <div className="font-semibold text-[#1D3250]">
                      اسناد هزینه و فاکتورهای ثبت‌شده در این مرحله ({toPersianDigits((rep.expenseDocs ?? []).length)}):
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#263448]">
                      {(rep.expenseDocs ?? []).map((ed) => (
                        <span key={ed.id}>
                          {ed.kind}: <strong>{ed.title}</strong>
                          {ed.documentNumber ? ` (${toPersianDigits(ed.documentNumber)})` : ''} — {formatRialFaSigned(ed.amount)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {rep.supervisorNote && (
                  <div className="rounded border border-[#E6D3A7] bg-[#FDF8EC] px-2.5 py-1.5 text-[11px] text-[#785616]">
                    <span className="font-semibold">توضیحات ناظر: </span>
                    {rep.supervisorNote}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#5B6573]">
                  {rep.recorderName && <span>ثبت‌کننده: {rep.recorderName}</span>}
                  {rep.executorName && <span>مجری: {rep.executorName}</span>}
                  {stRef && (
                    <span className="inline-flex items-center gap-1 text-[#1E4D38] font-medium">
                      <FileCheck2 className="h-3 w-3" />
                      صورت‌وضعیت ارجاع‌شده: {`${stRef.statementType} شماره ${stRef.statementNumber}`}
                    </span>
                  )}
                  {(rep.linkedStageIds ?? []).length > 0 && (
                    <span>
                      مراحل: {(rep.linkedStageIds ?? []).map((id) => stageById.get(id)?.title || id).join('، ')}
                    </span>
                  )}
                  {(rep.linkedItemIds ?? []).length > 0 && (
                    <span>
                      موضوعات: {(rep.linkedItemIds ?? []).map((id) => itemById.get(id)?.title || id).join('، ')}
                    </span>
                  )}
                </div>

                {atts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {atts.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => onPreviewAttachment?.(att)}
                        className="inline-flex items-center gap-1 rounded border border-[#CAD6E6] bg-white px-2 py-1 text-[10.5px] text-[#1D3250] hover:bg-[#EEF3F9] cursor-pointer"
                      >
                        <Paperclip className="h-3 w-3" />
                        <span>{att.fileName}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          open={true}
          title="تأیید حذف گزارش اجرا"
          message={`آیا از حذف گزارش اجرای «${deleteTarget.reportNumber}» مطمئن هستید؟`}
          confirmLabel="بله، حذف شود"
          cancelLabel="انصراف"
          danger
          requireAcknowledge
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      <ConfirmDialog
        open={pendingCloseOpen}
        title="تغییرات ذخیره‌نشده"
        message="تغییرات شما هنوز ثبت نشده‌اند. مایل هستید چه کاری انجام دهید؟"
        confirmLabel="خروج بدون ذخیره"
        cancelLabel="ادامه ویرایش"
        danger
        secondaryAction={{
          label: 'ذخیره و خروج',
          onClick: async () => {
            const ok = await executeSave();
            setPendingCloseOpen(false);
            if (ok) {
              initialSnapshotRef.current = '';
              setShowForm(false);
              setEditingId(null);
            }
          },
        }}
        onCancel={() => setPendingCloseOpen(false)}
        onConfirm={() => {
          setPendingCloseOpen(false);
          initialSnapshotRef.current = '';
          setShowForm(false);
          setEditingId(null);
        }}
      />
    </div>
  );
};
