import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  History,
  Plus,
  Printer,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  AttachmentRecord,
  LetterheadConfig,
  ProgressStatement,
  Project,
  ProjectBudget,
  StatementSignatoryDefaults,
} from '../../../types';
import { JalaliDateInput } from '../../../components/common/JalaliDateInput';
import { exportToExcelXlsx, exportToPdfPrint } from '../../../utils/exportEngine';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  todayIsoDate,
  toPersianDigits,
} from '../../../utils/format';
import { buildOfficialStatementExportPayload } from '../../../utils/officialStatementForm';
import {
  exportOfficialStatementPdfFile,
  exportOfficialStatementWordDocx,
  printOfficialStatementPdf,
} from '../../../utils/officialStatementWordExporter';
import { matchesPersianSearch } from '../../../utils/searchEngine';
import { calculateExecutionReportAmount, formatNumberFaSigned, formatRialFaSigned } from '../calculations';
import {
  buildGeneratedProjectStatementExportPayload,
  exportGeneratedProjectStatement,
} from '../exports';
import {
  approveGeneratedStatementBySupervisor,
  buildGeneratedStatementDraft,
  cancelGeneratedStatement,
  computeTechnicalOfficeProjectMetrics,
  getAvailableExecutionReportsForStatement,
  isStatementSupervisorApproved,
  issueGeneratedStatement,
  markGeneratedStatementSent,
  returnGeneratedStatementToDraft,
  submitGeneratedStatementForSupervisor,
  updateGeneratedStatementDraftMetadata,
} from '../projectStatementsEngine';
import {
  CostControlExportFormat,
  ProjectCostControlLedger,
  ProjectGeneratedStatement,
  ProjectGeneratedStatementStatus,
  PROJECT_GENERATED_STATEMENT_STATUSES,
} from '../types';

export interface ProjectStatementsWorkspaceProps {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  projectAttachments: AttachmentRecord[];
  legacyStatements?: ProgressStatement[];
  letterhead: LetterheadConfig;
  statementDefaults?: StatementSignatoryDefaults;
  autoOpenCreateKey?: number;
  searchQuery?: string;
  actorName?: string;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void>;
  onNavigateToWorkOrders?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function getStatusToneClass(status: ProjectGeneratedStatementStatus): string {
  switch (status) {
    case 'پیش‌نویس':
      return 'border-[#E6D3A7] bg-[#FDF8EC] text-[#7A520D]';
    case 'آماده بررسی و تأیید ناظر':
      return 'border-[#CAD6E6] bg-[#EEF3F9] text-[#1D3250]';
    case 'تأیید نهایی ناظر':
      return 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]';
    case 'صادرشده':
      return 'border-[#243B5A] bg-[#243B5A] text-white';
    case 'ارسال‌شده':
      return 'border-[#1E4D38] bg-[#1E4D38] text-white';
    case 'لغوشده':
      return 'border-[#E4B8B8] bg-[#FDF1F1] text-[#9E3B3B]';
  }
}

export const ProjectStatementsWorkspace: React.FC<ProjectStatementsWorkspaceProps> = ({
  project,
  budget,
  ledger,
  projectAttachments,
  legacyStatements = [],
  letterhead,
  statementDefaults,
  autoOpenCreateKey = 0,
  searchQuery = '',
  actorName = 'دفتر فنی',
  onSaveLedger,
  onNavigateToWorkOrders,
  onDirtyChange,
}) => {
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const [genPeriodStart, setGenPeriodStart] = useState('');
  const [genPeriodEnd, setGenPeriodEnd] = useState('');
  const [genPeriodLabel, setGenPeriodLabel] = useState('');

  const [selectedStatementId, setSelectedStatementId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Action sub-panels (strictly one active at a time)
  const [activeSubPanel, setActiveSubPanel] = useState<
    null | 'edit-draft' | 'approve-supervisor' | 'return-draft' | 'issue' | 'send' | 'cancel' | 'preview'
  >(null);

  // Draft metadata form fields (no quantities/rates/amounts)
  const [draftTitle, setDraftTitle] = useState('');
  const [draftPeriodStart, setDraftPeriodStart] = useState('');
  const [draftPeriodEnd, setDraftPeriodEnd] = useState('');
  const [draftPeriodLabel, setDraftPeriodLabel] = useState('');

  // Supervisor approval / return forms
  const [supName, setSupName] = useState(project.supervisorName || '');
  const [supNote, setSupNote] = useState('');
  const [returnReason, setReturnReason] = useState('');

  // Administrative issuance form (metadata only)
  const [issueNumber, setIssueNumber] = useState('');
  const [issueDate, setIssueDate] = useState(todayIsoDate());
  const [issueBy, setIssueBy] = useState(actorName);
  const [issuePeriodLabel, setIssuePeriodLabel] = useState('');
  const [issueNotes, setIssueNotes] = useState('');

  // Administrative dispatch form (metadata only)
  const [sendDate, setSendDate] = useState(todayIsoDate());
  const [sendLetterNo, setSendLetterNo] = useState('');
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendBy, setSendBy] = useState(actorName);
  const [sendNotes, setSendNotes] = useState('');

  // Cancellation form (mandatory reason)
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBy, setCancelBy] = useState(actorName);

  // Collapsible read-only legacy archive
  const [legacyArchiveOpen, setLegacyArchiveOpen] = useState(false);
  const [legacyDetailId, setLegacyDetailId] = useState<string | null>(null);

  const lastHandledAutoOpenRef = useRef(0);

  const metrics = useMemo(
    () => computeTechnicalOfficeProjectMetrics({ project, budget, ledger }),
    [project, budget, ledger]
  );

  const availability = useMemo(
    () => getAvailableExecutionReportsForStatement(ledger),
    [ledger]
  );

  const woMap = useMemo(
    () => new Map((ledger.workOrders ?? []).map((w) => [w.id, w])),
    [ledger.workOrders]
  );

  const statements = useMemo(() => {
    const all = (ledger.projectStatements ?? [])
      .filter((s) => s && s.projectId === project.id)
      .slice()
      .sort((a, b) => {
        if (b.sequenceNumber !== a.sequenceNumber) return b.sequenceNumber - a.sequenceNumber;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
    if (!searchQuery.trim()) return all;
    return all.filter((s) =>
      matchesPersianSearch(searchQuery, [
        s.statementNumber,
        s.title,
        s.periodLabel,
        s.status,
        s.contractorName,
        s.contractNumber,
        s.supervisorName,
        ...s.workOrderLines.map((l) => `${l.workOrderNumber} ${l.workOrderTitle} ${l.topicTitle}`),
      ])
    );
  }, [ledger.projectStatements, project.id, searchQuery]);

  const selectedStatement: ProjectGeneratedStatement | null = useMemo(() => {
    if (selectedStatementId) {
      const found = statements.find((s) => s.id === selectedStatementId);
      if (found) return found;
    }
    return statements[0] ?? null;
  }, [statements, selectedStatementId]);

  useEffect(() => {
    setSelectedStatementId(null);
    setActiveSubPanel(null);
    setFeedback(null);
    setSupName(project.supervisorName || '');
  }, [project.id, project.supervisorName]);

  useEffect(() => {
    const dirty = Boolean(generatorOpen || (activeSubPanel && activeSubPanel !== 'preview'));
    onDirtyChange?.(dirty);
  }, [generatorOpen, activeSubPanel, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openGeneratorPanel = () => {
    setSelectedReportIds(availability.availableApproved.map((r) => r.id));
    setGenPeriodStart('');
    setGenPeriodEnd('');
    setGenPeriodLabel('');
    setGeneratorOpen(true);
    setActiveSubPanel(null);
    setFeedback(null);
  };

  useEffect(() => {
    if (autoOpenCreateKey > 0 && autoOpenCreateKey !== lastHandledAutoOpenRef.current) {
      lastHandledAutoOpenRef.current = autoOpenCreateKey;
      openGeneratorPanel();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenCreateKey]);

  const runLedgerUpdate = async (
    result: { ok: boolean; error?: string; statement?: ProjectGeneratedStatement; nextLedger: ProjectCostControlLedger },
    successMessage: string
  ) => {
    if (!result.ok) {
      setFeedback({ ok: false, text: result.error || 'عملیات انجام نشد.' });
      return false;
    }
    setBusyAction(true);
    setFeedback(null);
    try {
      await onSaveLedger(result.nextLedger);
      if (result.statement) {
        setSelectedStatementId(result.statement.id);
      }
      setFeedback({ ok: true, text: successMessage });
      return true;
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی اطلاعات صورت‌وضعیت.',
      });
      return false;
    } finally {
      setBusyAction(false);
    }
  };

  const handleGenerateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = buildGeneratedStatementDraft({
      project,
      budget,
      ledger,
      attachments: projectAttachments,
      selectedReportIds,
      periodStart: genPeriodStart || undefined,
      periodEnd: genPeriodEnd || undefined,
      periodLabel: genPeriodLabel || undefined,
      actorName,
    });
    const ok = await runLedgerUpdate(
      res,
      res.statement
        ? `پیش‌نویس «${res.statement.statementNumber}» با موفقیت از ${toPersianDigits(res.statement.includedReportIds.length)} مرحله تأیید فنی تولید شد.`
        : 'پیش‌نویس صورت‌وضعیت ایجاد شد.'
    );
    if (ok) {
      setGeneratorOpen(false);
    }
  };

  const handleOpenSubPanel = (
    panel: NonNullable<typeof activeSubPanel>,
    stmt: ProjectGeneratedStatement
  ) => {
    if (activeSubPanel === panel) {
      setActiveSubPanel(null);
      return;
    }
    setFeedback(null);
    if (panel === 'edit-draft') {
      setDraftTitle(stmt.title);
      setDraftPeriodStart(stmt.periodStart);
      setDraftPeriodEnd(stmt.periodEnd);
      setDraftPeriodLabel(stmt.periodLabel);
    } else if (panel === 'approve-supervisor') {
      setSupName(
        stmt.supervisorName && stmt.supervisorName !== 'ثبت‌نشده'
          ? stmt.supervisorName
          : project.supervisorName || ''
      );
      setSupNote('');
    } else if (panel === 'return-draft') {
      setReturnReason('');
    } else if (panel === 'issue') {
      setIssueNumber(stmt.statementNumber);
      setIssueDate(todayIsoDate());
      setIssueBy(actorName || 'مسئول دفتر فنی');
      setIssuePeriodLabel(stmt.periodLabel);
      setIssueNotes('');
    } else if (panel === 'send') {
      setSendDate(todayIsoDate());
      setSendLetterNo('');
      setSendRecipient('');
      setSendBy(actorName || 'مسئول دبیرخانه / دفتر فنی');
      setSendNotes('');
    } else if (panel === 'cancel') {
      setCancelReason('');
      setCancelBy(actorName || 'مسئول دفتر فنی');
    }
    setActiveSubPanel(panel);
  };

  const handleExportGenerated = async (
    stmt: ProjectGeneratedStatement,
    format: CostControlExportFormat | 'print'
  ) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      if (format === 'print') {
        const payload = buildGeneratedProjectStatementExportPayload({ statement: stmt, letterhead });
        const out = await exportToPdfPrint(payload, { orientation: 'landscape' });
        if (out && !out.ok && !out.cancelled) {
          setFeedback({ ok: false, text: out.error || 'چاپ مستقیم انجام نشد.' });
        } else {
          setFeedback({ ok: true, text: 'پنجره چاپ صورت‌وضعیت آماده شد.' });
        }
        return;
      }
      const outcome = await exportGeneratedProjectStatement({
        statement: stmt,
        letterhead,
        format,
      });
      if (outcome.cancelled) return;
      if (outcome.ok) {
        setFeedback({
          ok: true,
          text: outcome.savedPath
            ? `فایل خروجی در مسیر ${outcome.savedPath} ذخیره شد.`
            : `فایل «${outcome.filename}» با موفقیت دریافت شد.`,
        });
      } else {
        setFeedback({ ok: false, text: outcome.error || 'خطا در تولید فایل خروجی.' });
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'خطای پیش‌بینی‌نشده در تولید خروجی.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleLegacyExport = async (
    st: ProgressStatement,
    format: 'pdf' | 'print' | 'docx' | 'xlsx'
  ) => {
    setFeedback(null);
    try {
      if (format === 'pdf') {
        const out = await exportOfficialStatementPdfFile(
          st,
          `بایگانی-صورت-وضعیت-${project.code}-${st.statementNumber}`,
          statementDefaults
        );
        if (!out.ok && !out.cancelled) {
          setFeedback({ ok: false, text: out.error || 'خروجی PDF ذخیره نشد.' });
        }
      } else if (format === 'print') {
        const out = await printOfficialStatementPdf(
          st,
          statementDefaults,
          `بایگانی-صورت-وضعیت-${project.code}-${st.statementNumber}`
        );
        if (out && !out.ok && !out.cancelled) {
          setFeedback({ ok: false, text: out.error || 'چاپ انجام نشد.' });
        }
      } else if (format === 'docx') {
        const out = await exportOfficialStatementWordDocx(
          st,
          `بایگانی-صورت-وضعیت-${project.code}-${st.statementNumber}`,
          statementDefaults
        );
        if (!out.ok && !out.cancelled) {
          setFeedback({ ok: false, text: out.error || 'خروجی Word ذخیره نشد.' });
        }
      } else {
        const payload = buildOfficialStatementExportPayload(st, letterhead, statementDefaults);
        const out = await exportToExcelXlsx(
          payload,
          `بایگانی-صورت-وضعیت-${project.code}-${st.statementNumber}`
        );
        if (!out.ok && !out.cancelled) {
          setFeedback({ ok: false, text: out.error || 'خروجی Excel ذخیره نشد.' });
        }
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'خطا در دریافت خروجی سابقه بایگانی.',
      });
    }
  };

  const sortedLegacyStatements = useMemo(
    () =>
      legacyStatements
        .slice()
        .sort((a, b) => (b.receiptDate || b.createdAt).localeCompare(a.receiptDate || a.createdAt)),
    [legacyStatements]
  );

  return (
    <div className="space-y-6 text-right" dir="rtl">
      {/* Header & Single Canonical Action */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2DDD2] pb-4">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-[#1D3250]">صورت‌وضعیت‌های پروژه</h3>
          <p className="text-xs text-[#526071]">
            تولید مستقیم و خودکار از مراحل «تأیید فنی» دستورکارها بدون ورود تکراری اطلاعات و بدون هم‌پوشانی بین صورت‌وضعیت‌ها
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigateToWorkOrders && (
            <button
              type="button"
              onClick={onNavigateToWorkOrders}
              className="rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#EFECE4] cursor-pointer whitespace-nowrap"
            >
              دفتر دستورکارها و کارکردها
            </button>
          )}
          <button
            type="button"
            onClick={openGeneratorPanel}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D3250] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>تولید پیش‌نویس صورت‌وضعیت</span>
          </button>
        </div>
      </div>

      {/* Technical Office KPI Strip (Zero Contractor Payments) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs tabular-nums">
        <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-3">
          <div className="text-[11px] text-[#64707D]">بودجه مصوب پروژه</div>
          <div className="mt-1 font-bold text-[#1D3250]">
            {formatRialFaSigned(metrics.approvedBudgetRial)}
          </div>
        </div>
        <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-3">
          <div className="text-[11px] text-[#64707D]">تعهد اولیه دستورکارها</div>
          <div className="mt-1 font-bold text-[#1F2933]">
            {formatRialFaSigned(metrics.workOrderCommitmentRial)}
          </div>
        </div>
        <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-3">
          <div className="text-[11px] text-[#1E4D38]">کارکرد تأییدشده فنی</div>
          <div className="mt-1 font-bold text-[#1E4D38]">
            {formatRialFaSigned(metrics.actualApprovedWorkRial)}
          </div>
        </div>
        <div
          className={`rounded-lg border p-3 ${
            metrics.hasAmbiguousOverlap
              ? 'border-[#E6D3A7] bg-[#FDF8EC]'
              : metrics.remainingBudgetRial < 0
                ? 'border-[#E4B8B8] bg-[#FDF1F1]'
                : 'border-[#CAD6E6] bg-[#F4F7FB]'
          }`}
        >
          <div className="text-[11px] text-[#526071]">مانده بودجه (مصوب − مصرف مؤثر)</div>
          <div
            className={`mt-1 font-bold ${
              metrics.hasAmbiguousOverlap
                ? 'text-[#7A520D]'
                : metrics.remainingBudgetRial < 0
                  ? 'text-[#9E3B3B]'
                  : 'text-[#1D3250]'
            }`}
          >
            {metrics.hasAmbiguousOverlap
              ? 'نامشخص؛ نیازمند بررسی'
              : formatRialFaSigned(metrics.remainingBudgetRial)}
          </div>
          <div className="mt-0.5 text-[10px] text-[#64707D]">
            {metrics.hasAmbiguousOverlap
              ? `مبلغ مبهم: ${formatRialFaSigned(metrics.ambiguousExpenseDocsRial ?? 0)}`
              : metrics.hasMissingFinancialDocsForAcceptedWork
                ? 'اسناد هزینه: سند مالی ثبت نشده'
                : `هزینه واقعی اسناد: ${formatRialFaSigned(metrics.expenseDocsTotalRial)}`}
          </div>
        </div>
        <div className="rounded-lg border border-[#E2DDD2] bg-white p-3">
          <div className="text-[11px] text-[#64707D]">تأیید و صدور صورت‌وضعیت</div>
          <div className="mt-1 font-bold text-[#1D3250]">
            {formatRialFaSigned(
              metrics.supervisorApprovedStatementsAmountRial +
                metrics.issuedOrSentStatementsAmountRial
            )}
          </div>
        </div>
        <div className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-3">
          <div className="text-[11px] text-[#7A520D]">مراحل آزاد آماده ثبت</div>
          <div className="mt-1 font-bold text-[#7A520D]">
            {toPersianDigits(metrics.unclaimedApprovedReportsCount)} مرحله ·{' '}
            {formatRialFaSigned(metrics.unclaimedApprovedAmountRial)}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.ok
              ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38]'
              : 'border-[#E4B8B8] bg-[#FDF1F1] text-[#9E3B3B]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Statement Generator Panel (ZERO manual qty/rate/amount inputs) */}
      {generatorOpen && (
        <form
          onSubmit={(e) => void handleGenerateDraft(e)}
          className="rounded-xl border border-[#CAD6E6] bg-[#FFFFFF] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE7DD] pb-3">
            <div>
              <h4 className="text-sm font-bold text-[#1D3250]">
                تولید خودکار پیش‌نویس صورت‌وضعیت از مراحل «تأیید فنی»
              </h4>
              <p className="mt-0.5 text-xs text-[#526071]">
                مقادیر، نرخ واحد و مبالغ مستقیماً از دستورکارها و مراحل تأییدشده خوانده می‌شوند و امکان تغییر دستی عدد وجود ندارد.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGeneratorOpen(false)}
              className="rounded-lg border border-[#D7D2C6] px-3 py-1.5 text-xs text-[#526071] hover:bg-[#FAF8F3] cursor-pointer whitespace-nowrap"
            >
              بستن
            </button>
          </div>

          {availability.excludedUnapproved.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] px-3.5 py-2.5 text-xs text-[#7A520D]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {toPersianDigits(availability.excludedUnapproved.length)} مرحله کارکرد در وضعیت ثبت اولیه یا بررسی است ({availability.excludedUnapproved.map((r) => r.reportNumber).join('، ')}) و تا زمان «تأیید فنی» وارد صورت‌وضعیت نمی‌شود.
              </span>
            </div>
          )}

          {availability.availableApproved.length === 0 ? (
            <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-5 text-center space-y-3">
              <p className="text-xs text-[#526071]">
                هم‌اکنون هیچ مرحله «تأیید فنی» آزاد (صورت‌وضعیت‌نشده) برای تولید صورت‌وضعیت جدید وجود ندارد.
                {availability.alreadyClaimedReports.length > 0
                  ? ` (${toPersianDigits(availability.alreadyClaimedReports.length)} مرحله تأییدشده قبلاً در صورت‌وضعیت‌های فعال این پروژه منظور شده‌اند.)`
                  : ''}
              </p>
              {onNavigateToWorkOrders && (
                <button
                  type="button"
                  onClick={onNavigateToWorkOrders}
                  className="rounded-lg border border-[#243B5A] bg-white px-4 py-1.5 text-xs font-semibold text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer whitespace-nowrap"
                >
                  رفتن به دفتر دستورکارها برای ثبت / تأیید مرحله
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1D3250]">
                  مراحل «تأیید فنی» آزاد ({toPersianDigits(availability.availableApproved.length)} مرحله)
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedReportIds(availability.availableApproved.map((r) => r.id))}
                    className="text-[#243B5A] hover:underline cursor-pointer"
                  >
                    انتخاب همه
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedReportIds([])}
                    className="text-[#64707D] hover:underline cursor-pointer"
                  >
                    پاک‌کردن انتخاب
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                <table className="w-full min-w-[700px] text-right text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                      <th className="px-3 py-2 font-semibold">انتخاب</th>
                      <th className="px-3 py-2 font-semibold">شماره مرحله</th>
                      <th className="px-3 py-2 font-semibold">دستورکار</th>
                      <th className="px-3 py-2 font-semibold">تاریخ</th>
                      <th className="px-3 py-2 font-semibold">مقدار</th>
                      <th className="px-3 py-2 font-semibold">نرخ واحد</th>
                      <th className="px-3 py-2 font-semibold">مبلغ کارکرد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7DD]">
                    {availability.availableApproved.map((rep) => {
                      const wo = woMap.get(rep.workOrderId);
                      const checked = selectedReportIds.includes(rep.id);
                      const amt = calculateExecutionReportAmount(rep.quantity, rep.unitCost);
                      return (
                        <tr key={rep.id} className={checked ? 'bg-[#F4F7FB]' : ''}>
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedReportIds((prev) =>
                                  e.target.checked
                                    ? [...prev, rep.id]
                                    : prev.filter((id) => id !== rep.id)
                                );
                              }}
                              className="h-4 w-4 cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-2 font-semibold text-[#1D3250]">{rep.reportNumber}</td>
                          <td className="px-3 py-2">
                            {wo ? `${wo.letterNumber || wo.internalNumber || ''} — ${wo.title}` : rep.workOrderId}
                          </td>
                          <td className="px-3 py-2">{formatJalaliDate(rep.reportDate)}</td>
                          <td className="px-3 py-2">
                            {formatNumberFaSigned(rep.quantity, 2)} {rep.unit}
                          </td>
                          <td className="px-3 py-2">{formatRialFaSigned(rep.unitCost)}</td>
                          <td className="px-3 py-2 font-bold text-[#1E4D38]">{formatRialFaSigned(amt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                <div>
                  <label className="mb-1 block text-[#526071]">شروع دوره (اختیاری — استخراج خودکار)</label>
                  <JalaliDateInput
                    value={genPeriodStart}
                    onChange={setGenPeriodStart}
                    placeholder="استخراج خودکار از مراحل"
                    className="rounded border-[#D7D2C6]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[#526071]">پایان دوره (اختیاری — استخراج خودکار)</label>
                  <JalaliDateInput
                    value={genPeriodEnd}
                    onChange={setGenPeriodEnd}
                    placeholder="استخراج خودکار از مراحل"
                    className="rounded border-[#D7D2C6]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[#526071]">عنوان دوره اداری (اختیاری)</label>
                  <input
                    type="text"
                    value={genPeriodLabel}
                    onChange={(e) => setGenPeriodLabel(e.target.value)}
                    placeholder="در صورت خالی بودن از بازه مراحل ساخته می‌شود"
                    className="w-full rounded border border-[#D7D2C6] bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGeneratorOpen(false)}
                  className="rounded-lg border border-[#D7D2C6] px-4 py-2 text-xs text-[#526071] cursor-pointer whitespace-nowrap"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={busyAction || selectedReportIds.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#243B5A] px-5 py-2 text-xs font-bold text-white hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    {busyAction
                      ? 'در حال تولید...'
                      : `ایجاد پیش‌نویس از ${toPersianDigits(selectedReportIds.length)} مرحله`}
                  </span>
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* Active Statements Table + Selected Statement Workbench */}
      {statements.length === 0 ? (
        <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-8 text-center space-y-2">
          <div className="text-sm font-bold text-[#1D3250]">
            {searchQuery.trim()
              ? `صورت‌وضعیتی مطابق با عبارت «${searchQuery}» یافت نشد.`
              : 'هنوز صورت‌وضعیتی برای این پروژه تولید نشده است'}
          </div>
          <p className="text-xs text-[#64707D]">
            {availability.availableApproved.length > 0
              ? `${toPersianDigits(availability.availableApproved.length)} مرحله تأیید فنی آماده تولید پیش‌نویس صورت‌وضعیت است.`
              : 'ابتدا مراحل انجام کار را در دفتر دستورکارها ثبت و به وضعیت «تأیید فنی» برسانید.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Statements Index List */}
          <div className="overflow-x-auto rounded-xl border border-[#E2DDD2] bg-white">
            <table className="w-full min-w-[740px] text-right text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#E2DDD2] bg-[#F6F2EA] text-[#425264]">
                  <th className="px-3.5 py-2.5 font-semibold">شماره / عنوان</th>
                  <th className="px-3.5 py-2.5 font-semibold">دوره</th>
                  <th className="px-3.5 py-2.5 font-semibold">مراحل مبنا</th>
                  <th className="px-3.5 py-2.5 font-semibold">مبلغ دوره (ریال)</th>
                  <th className="px-3.5 py-2.5 font-semibold">تجمعی تا این دوره</th>
                  <th className="px-3.5 py-2.5 font-semibold">وضعیت مرحله‌ای</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE7DD]">
                {statements.map((stmt) => {
                  const isSelected = selectedStatement?.id === stmt.id;
                  return (
                    <tr
                      key={stmt.id}
                      onClick={() => {
                        setSelectedStatementId(stmt.id);
                        setActiveSubPanel(null);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#EEF3F9]' : 'hover:bg-[#FAF8F3]'
                      }`}
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold text-[#1D3250]">{stmt.statementNumber}</div>
                        <div className="text-[11px] text-[#526071]">{stmt.title}</div>
                      </td>
                      <td className="px-3.5 py-2.5">{stmt.periodLabel}</td>
                      <td className="px-3.5 py-2.5">
                        {toPersianDigits(stmt.includedReportIds.length)} مرحله /{' '}
                        {toPersianDigits(stmt.workOrderLines.length)} دستورکار
                      </td>
                      <td className="px-3.5 py-2.5 font-bold text-[#1E4D38]">
                        {formatRialFaSigned(stmt.currentPeriodAmountRial)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {formatRialFaSigned(stmt.cumulativeAmountRial)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${getStatusToneClass(stmt.status)}`}
                        >
                          {stmt.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Selected Statement Official Workbench */}
          {selectedStatement && (
            <div className="rounded-xl border border-[#CAD6E6] bg-white p-5 space-y-5">
              {/* Top Row: Identity + Export Actions */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#ECE7DD] pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#526071]">
                    <span className="font-bold text-[#1D3250] tabular-nums">
                      {selectedStatement.statementNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedStatement.periodLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#1D3250]">{selectedStatement.status}</span>
                  </div>
                  <h4 className="text-base font-bold text-[#1D3250]">{selectedStatement.title}</h4>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSubPanel((prev) => (prev === 'preview' ? null : 'preview'))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-1.5 text-xs font-medium text-[#1D3250] hover:bg-[#EFECE4] cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>{activeSubPanel === 'preview' ? 'بستن پیش‌نمایش' : 'پیش‌نمایش برگ رسمی'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleExportGenerated(selectedStatement, 'print')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>چاپ</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleExportGenerated(selectedStatement, 'docx')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#CAD6E6] bg-[#EEF3F9] px-3 py-1.5 text-xs font-medium text-[#1D3250] hover:bg-[#DFEAFA] cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Word</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleExportGenerated(selectedStatement, 'xlsx')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] px-3 py-1.5 text-xs font-medium text-[#1E4D38] hover:bg-[#E1F1E7] cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleExportGenerated(selectedStatement, 'pdf')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] px-3 py-1.5 text-xs font-medium text-[#9E3B3B] hover:bg-[#F9E4E4] cursor-pointer whitespace-nowrap"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>

              {/* 5-Stage Lifecycle Stepper */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
                {PROJECT_GENERATED_STATEMENT_STATUSES.map((st, idx) => {
                  const activeIdx = PROJECT_GENERATED_STATEMENT_STATUSES.indexOf(
                    selectedStatement.status === 'لغوشده' ? 'پیش‌نویس' : selectedStatement.status
                  );
                  const reached =
                    selectedStatement.status !== 'لغوشده' && idx <= activeIdx;
                  const current = selectedStatement.status === st;
                  return (
                    <div
                      key={st}
                      className={`rounded-lg border px-3 py-2 ${
                        selectedStatement.status === 'لغوشده'
                          ? 'border-[#ECE7DD] bg-[#FAF8F3] text-[#788290]'
                          : current
                            ? 'border-[#243B5A] bg-[#243B5A] text-white font-bold'
                            : reached
                              ? 'border-[#B6D1C2] bg-[#EEF6F1] text-[#1E4D38] font-medium'
                              : 'border-[#E2DDD2] bg-[#FAF8F3] text-[#64707D]'
                      }`}
                    >
                      <div className="text-[10.5px] opacity-80">{toPersianDigits(idx + 1)}.</div>
                      <div>{st}</div>
                    </div>
                  );
                })}
              </div>

              {/* Gate & Diagnostic Banners */}
              {selectedStatement.status === 'لغوشده' && selectedStatement.cancellation && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] px-4 py-3 text-xs text-[#9E3B3B] space-y-1"
                >
                  <div className="font-bold">
                    این صورت‌وضعیت لغو شده است — دلیل: {selectedStatement.cancellation.reason}
                  </div>
                  <div className="text-[11px]">
                    لغوکننده: {selectedStatement.cancellation.cancelledBy} · زمان:{' '}
                    {formatJalaliDateTime(selectedStatement.cancellation.cancelledAt)} · مراحل اجرای این صورت‌وضعیت بدون حذف یا تغییر، مجدداً آزاد شده‌اند.
                  </div>
                </div>
              )}

              {selectedStatement.status !== 'لغوشده' &&
                !isStatementSupervisorApproved(selectedStatement) && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] px-4 py-2.5 text-xs font-semibold text-[#7A520D]"
                  >
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      پیش‌نویس — در انتظار تأیید نهایی ناظر (صدور و ارسال رسمی تا زمان ثبت «تأیید نهایی ناظر» مسدود است؛ اما پیش‌نمایش و خروجی پیش‌نویس آزاد است).
                    </span>
                  </div>
                )}

              {selectedStatement.unapprovedReportsExcludedCount > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-[#E6D3A7] bg-[#FAF8F3] px-4 py-2.5 text-xs text-[#7A520D]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {toPersianDigits(selectedStatement.unapprovedReportsExcludedCount)} مرحله کارکرد غیرتأییدشده ({selectedStatement.excludedUnapprovedReportNumbers.join('، ')}) طبق کنترل فنی از این صورت‌وضعیت کنار گذاشته شده است.
                  </span>
                </div>
              )}

              {selectedStatement.missingFields.length > 0 && (
                <div className="rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] px-4 py-3 text-xs space-y-1">
                  <div className="font-semibold text-[#1D3250]">
                    موارد ثبت‌نشده در پرونده ({toPersianDigits(selectedStatement.missingFields.length)} مورد):
                  </div>
                  <div className="text-[#526071]">
                    {selectedStatement.missingFields.map((m) => `${m.label}: ${m.message}`).join(' · ')}
                  </div>
                </div>
              )}

              {/* Printable On-Screen Preview */}
              {activeSubPanel === 'preview' && (
                <div className="rounded-xl border border-[#243B5A]/30 bg-[#FAF8F3] p-5 space-y-3 text-xs">
                  <div className="border-b border-[#D7D2C6] pb-2 flex flex-wrap justify-between gap-2">
                    <div>
                      <div className="font-bold text-[#1D3250]">
                        {letterhead.organizationName} — {letterhead.unitName}
                      </div>
                      <div className="text-[11px] text-[#526071]">{selectedStatement.title}</div>
                    </div>
                    <div className="text-left tabular-nums text-[#1D3250]">
                      <div>شماره: {selectedStatement.statementNumber}</div>
                      <div>وضعیت: {selectedStatement.status}</div>
                    </div>
                  </div>
                  {!isStatementSupervisorApproved(selectedStatement) && (
                    <div className="border border-[#E6D3A7] bg-[#FDF8EC] px-3 py-1.5 font-bold text-[#7A520D]">
                      پیش‌نویس — در انتظار تأیید نهایی ناظر
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div>قرارداد: {selectedStatement.contractNumber}</div>
                    <div>پیمانکار: {selectedStatement.contractorName}</div>
                    <div>ناظر: {selectedStatement.supervisorName}</div>
                    <div className="font-bold text-[#1E4D38] tabular-nums">
                      مبلغ دوره: {formatRialFaSigned(selectedStatement.currentPeriodAmountRial)}
                    </div>
                  </div>
                </div>
              )}

              {/* Lifecycle Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  {selectedStatement.status === 'پیش‌نویس' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenSubPanel('edit-draft', selectedStatement)}
                        className="rounded-lg border border-[#D7D2C6] bg-white px-3 py-1.5 text-xs font-medium text-[#1D3250] hover:bg-[#EFECE4] cursor-pointer whitespace-nowrap"
                      >
                        ویرایش دوره و عنوان پیش‌نویس
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          void runLedgerUpdate(
                            submitGeneratedStatementForSupervisor({
                              ledger,
                              statementId: selectedStatement.id,
                              actorName,
                            }),
                            'صورت‌وضعیت به وضعیت «آماده بررسی و تأیید ناظر» منتقل شد.'
                          )
                        }
                        className="rounded-lg border border-[#243B5A] bg-white px-3 py-1.5 text-xs font-semibold text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer whitespace-nowrap"
                      >
                        ارسال برای بررسی ناظر
                      </button>
                    </>
                  )}

                  {(selectedStatement.status === 'پیش‌نویس' ||
                    selectedStatement.status === 'آماده بررسی و تأیید ناظر') && (
                    <button
                      type="button"
                      onClick={() => handleOpenSubPanel('approve-supervisor', selectedStatement)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E4D38] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#163A2A] cursor-pointer whitespace-nowrap"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>تأیید نهایی ناظر</span>
                    </button>
                  )}

                  {(selectedStatement.status === 'آماده بررسی و تأیید ناظر' ||
                    selectedStatement.status === 'تأیید نهایی ناظر') && (
                    <button
                      type="button"
                      onClick={() => handleOpenSubPanel('return-draft', selectedStatement)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E6D3A7] bg-white px-3 py-1.5 text-xs font-medium text-[#7A520D] hover:bg-[#FDF8EC] cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>برگشت به پیش‌نویس</span>
                    </button>
                  )}

                  {selectedStatement.status !== 'صادرشده' &&
                    selectedStatement.status !== 'ارسال‌شده' &&
                    selectedStatement.status !== 'لغوشده' && (
                      <button
                        type="button"
                        disabled={!isStatementSupervisorApproved(selectedStatement)}
                        title={
                          isStatementSupervisorApproved(selectedStatement)
                            ? 'ثبت شماره و تاریخ صدور اداری (بدون تغییر در مبالغ)'
                            : 'تا پیش از تأیید نهایی ناظر، صدور رسمی مسدود است'
                        }
                        onClick={() => handleOpenSubPanel('issue', selectedStatement)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                          isStatementSupervisorApproved(selectedStatement)
                            ? 'bg-[#243B5A] text-white hover:bg-[#1D3250] cursor-pointer'
                            : 'border border-[#D7D2C6] bg-[#EAE6DE] text-[#788290] cursor-not-allowed'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>صدور رسمی صورت‌وضعیت</span>
                      </button>
                    )}

                  {selectedStatement.status !== 'ارسال‌شده' &&
                    selectedStatement.status !== 'لغوشده' && (
                      <button
                        type="button"
                        disabled={selectedStatement.status !== 'صادرشده'}
                        title={
                          selectedStatement.status === 'صادرشده'
                            ? 'ثبت مشخصات نامه دبیرخانه و مقصد ارسال'
                            : 'ثبت ارسال فقط پس از صدور رسمی صورت‌وضعیت مجاز است'
                        }
                        onClick={() => handleOpenSubPanel('send', selectedStatement)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                          selectedStatement.status === 'صادرشده'
                            ? 'bg-[#1E4D38] text-white hover:bg-[#163A2A] cursor-pointer'
                            : 'border border-[#D7D2C6] bg-[#EAE6DE] text-[#788290] cursor-not-allowed'
                        }`}
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>ثبت ارسال صورت‌وضعیت</span>
                      </button>
                    )}
                </div>

                {selectedStatement.status !== 'لغوشده' && (
                  <button
                    type="button"
                    onClick={() => handleOpenSubPanel('cancel', selectedStatement)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E4B8B8] bg-white px-3 py-1.5 text-xs font-medium text-[#9E3B3B] hover:bg-[#FDF1F1] cursor-pointer whitespace-nowrap"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>لغو صورت‌وضعیت</span>
                  </button>
                )}
              </div>

              {/* Inline Sub-Forms for Lifecycle Transitions */}
              {activeSubPanel === 'edit-draft' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await runLedgerUpdate(
                      updateGeneratedStatementDraftMetadata({
                        ledger,
                        statementId: selectedStatement.id,
                        title: draftTitle,
                        periodStart: draftPeriodStart,
                        periodEnd: draftPeriodEnd,
                        periodLabel: draftPeriodLabel,
                        actorName,
                      }),
                      'مشخصات دوره پیش‌نویس به‌روز شد.'
                    );
                    if (ok) setActiveSubPanel(null);
                  }}
                  className="rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] p-4 space-y-3 text-xs"
                >
                  <div className="font-bold text-[#1D3250]">ویرایش عنوان و بازه پیش‌نویس (بدون تغییر ارقام)</div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[#526071]">عنوان صورت‌وضعیت</label>
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        className="w-full rounded border border-[#D7D2C6] bg-white px-3 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#526071]">عنوان دوره</label>
                      <input
                        type="text"
                        value={draftPeriodLabel}
                        onChange={(e) => setDraftPeriodLabel(e.target.value)}
                        className="w-full rounded border border-[#D7D2C6] bg-white px-3 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#526071]">شروع دوره</label>
                      <JalaliDateInput value={draftPeriodStart} onChange={setDraftPeriodStart} />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#526071]">پایان دوره</label>
                      <JalaliDateInput value={draftPeriodEnd} onChange={setDraftPeriodEnd} />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSubPanel(null)}
                      className="rounded border border-[#D7D2C6] bg-white px-3 py-1.5 cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="rounded bg-[#243B5A] px-4 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      ذخیره مشخصات پیش‌نویس
                    </button>
                  </div>
                </form>
              )}

              {activeSubPanel === 'approve-supervisor' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await runLedgerUpdate(
                      approveGeneratedStatementBySupervisor({
                        ledger,
                        statementId: selectedStatement.id,
                        supervisorName: supName,
                        note: supNote,
                      }),
                      'تأیید نهایی ناظر با موفقیت ثبت شد و امکان صدور رسمی فعال گردید.'
                    );
                    if (ok) setActiveSubPanel(null);
                  }}
                  className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-4 space-y-3 text-xs"
                >
                  <div className="font-bold text-[#1E4D38]">ثبت تأیید نهایی ناظر</div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[#1E4D38]">نام و سمت ناظر تأییدکننده *</label>
                      <input
                        type="text"
                        required
                        value={supName}
                        onChange={(e) => setSupName(e.target.value)}
                        placeholder="مثلاً: مهندس حسینی — ناظر مقیم"
                        className="w-full rounded border border-[#B6D1C2] bg-white px-3 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#1E4D38]">یادداشت فنی (اختیاری)</label>
                      <input
                        type="text"
                        value={supNote}
                        onChange={(e) => setSupNote(e.target.value)}
                        className="w-full rounded border border-[#B6D1C2] bg-white px-3 py-1.5"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSubPanel(null)}
                      className="rounded border border-[#B6D1C2] bg-white px-3 py-1.5 cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="rounded bg-[#1E4D38] px-4 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      تأیید نهایی ناظر
                    </button>
                  </div>
                </form>
              )}

              {activeSubPanel === 'return-draft' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await runLedgerUpdate(
                      returnGeneratedStatementToDraft({
                        ledger,
                        statementId: selectedStatement.id,
                        actorName,
                        reason: returnReason,
                      }),
                      'صورت‌وضعیت با حفظ سابقه به وضعیت «پیش‌نویس» برگردانده شد.'
                    );
                    if (ok) setActiveSubPanel(null);
                  }}
                  className="rounded-lg border border-[#E6D3A7] bg-[#FDF8EC] p-4 space-y-3 text-xs"
                >
                  <div className="font-bold text-[#7A520D]">بازگرداندن صورت‌وضعیت به پیش‌نویس</div>
                  <div>
                    <label className="mb-1 block text-[#7A520D]">دلیل برگشت (الزامی) *</label>
                    <input
                      type="text"
                      required
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      placeholder="علت بازبینی یا نیاز به اصلاح مشخصات..."
                      className="w-full rounded border border-[#E6D3A7] bg-white px-3 py-1.5"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSubPanel(null)}
                      className="rounded border border-[#D7D2C6] bg-white px-3 py-1.5 cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="rounded bg-[#7A520D] px-4 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      تأیید برگشت به پیش‌نویس
                    </button>
                  </div>
                </form>
              )}

              {activeSubPanel === 'issue' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await runLedgerUpdate(
                      issueGeneratedStatement({
                        ledger,
                        statementId: selectedStatement.id,
                        statementNumber: issueNumber,
                        issuedDate: issueDate,
                        issuedBy: issueBy,
                        periodLabel: issuePeriodLabel,
                        adminNotes: issueNotes,
                      }),
                      'صدور رسمی صورت‌وضعیت بدون تغییر در مقادیر و مبالغ ثبت شد.'
                    );
                    if (ok) setActiveSubPanel(null);
                  }}
                  className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] p-4 space-y-3 text-xs"
                >
                  <div className="font-bold text-[#1D3250]">
                    ثبت مشخصات اداری صدور صورت‌وضعیت (مقادیر و مبالغ تأییدشده غیرقابل تغییر هستند)
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[#526071]">شماره رسمی صورت‌وضعیت *</label>
                      <input
                        type="text"
                        required
                        value={issueNumber}
                        onChange={(e) => setIssueNumber(e.target.value)}
                        className="w-full rounded border border-[#CAD6E6] bg-white px-3 py-1.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#526071]">تاریخ صدور *</label>
                      <JalaliDateInput value={issueDate} onChange={setIssueDate} required />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#526071]">صادرکننده</label>
                      <input
                        type="text"
                        value={issueBy}
                        onChange={(e) => setIssueBy(e.target.value)}
                        className="w-full rounded border border-[#CAD6E6] bg-white px-3 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#526071]">برچسب دوره</label>
                      <input
                        type="text"
                        value={issuePeriodLabel}
                        onChange={(e) => setIssuePeriodLabel(e.target.value)}
                        className="w-full rounded border border-[#CAD6E6] bg-white px-3 py-1.5"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[#526071]">توضیحات اداری صدور (اختیاری)</label>
                    <input
                      type="text"
                      value={issueNotes}
                      onChange={(e) => setIssueNotes(e.target.value)}
                      className="w-full rounded border border-[#CAD6E6] bg-white px-3 py-1.5"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSubPanel(null)}
                      className="rounded border border-[#D7D2C6] bg-white px-3 py-1.5 cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="rounded bg-[#243B5A] px-4 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      ثبت صدور رسمی
                    </button>
                  </div>
                </form>
              )}

              {activeSubPanel === 'send' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await runLedgerUpdate(
                      markGeneratedStatementSent({
                        ledger,
                        statementId: selectedStatement.id,
                        sentDate: sendDate,
                        secretariatLetterNumber: sendLetterNo,
                        recipientOrDestination: sendRecipient,
                        sentBy: sendBy,
                        adminNotes: sendNotes,
                      }),
                      'ارسال اداری صورت‌وضعیت با موفقیت ثبت شد (بدون ثبت هزینه مجدد در پروژه).'
                    );
                    if (ok) setActiveSubPanel(null);
                  }}
                  className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-4 space-y-3 text-xs"
                >
                  <div className="font-bold text-[#1E4D38]">
                    ثبت مشخصات اداری ارسال صورت‌وضعیت (صرفاً دبیرخانه و مقصد)
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[#1E4D38]">تاریخ ارسال *</label>
                      <JalaliDateInput value={sendDate} onChange={setSendDate} required />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#1E4D38]">شماره نامه دبیرخانه</label>
                      <input
                        type="text"
                        value={sendLetterNo}
                        onChange={(e) => setSendLetterNo(e.target.value)}
                        placeholder="شماره اتوماسیون / دبیرخانه"
                        className="w-full rounded border border-[#B6D1C2] bg-white px-3 py-1.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#1E4D38]">مرجع / مقصد تحویل *</label>
                      <input
                        type="text"
                        required
                        value={sendRecipient}
                        onChange={(e) => setSendRecipient(e.target.value)}
                        placeholder="مثلاً: معاونت مالی / کارفرما"
                        className="w-full rounded border border-[#B6D1C2] bg-white px-3 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#1E4D38]">ارسال‌کننده</label>
                      <input
                        type="text"
                        value={sendBy}
                        onChange={(e) => setSendBy(e.target.value)}
                        className="w-full rounded border border-[#B6D1C2] bg-white px-3 py-1.5"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[#1E4D38]">
                      یادداشت پیگیری اداری / ارجاع به امور مالی (اختیاری)
                    </label>
                    <input
                      type="text"
                      value={sendNotes}
                      onChange={(e) => setSendNotes(e.target.value)}
                      placeholder="شماره پرونده، توضیحات ارجاع به امور مالی یا پیوست پیگیری..."
                      className="w-full rounded border border-[#B6D1C2] bg-white px-3 py-1.5"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSubPanel(null)}
                      className="rounded border border-[#B6D1C2] bg-white px-3 py-1.5 cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="rounded bg-[#1E4D38] px-4 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      ثبت ارسال
                    </button>
                  </div>
                </form>
              )}

              {activeSubPanel === 'cancel' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await runLedgerUpdate(
                      cancelGeneratedStatement({
                        ledger,
                        statementId: selectedStatement.id,
                        cancelledBy: cancelBy,
                        reason: cancelReason,
                      }),
                      'صورت‌وضعیت با حفظ سابقه لغو شد و مراحل اجرای مرتبط آزاد گردیدند.'
                    );
                    if (ok) setActiveSubPanel(null);
                  }}
                  className="rounded-lg border border-[#E4B8B8] bg-[#FDF1F1] p-4 space-y-3 text-xs"
                >
                  <div className="font-bold text-[#9E3B3B]">
                    لغو صورت‌وضعیت (مراحل اجرا حذف یا تغییر نمی‌کنند و صرفاً آزاد می‌شوند)
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[#9E3B3B]">دلیل لغو (الزامی) *</label>
                      <input
                        type="text"
                        required
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="مثلاً: اصلاح ترکیب مراحل دوره..."
                        className="w-full rounded border border-[#E4B8B8] bg-white px-3 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#9E3B3B]">لغوکننده</label>
                      <input
                        type="text"
                        value={cancelBy}
                        onChange={(e) => setCancelBy(e.target.value)}
                        className="w-full rounded border border-[#E4B8B8] bg-white px-3 py-1.5"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSubPanel(null)}
                      className="rounded border border-[#E4B8B8] bg-white px-3 py-1.5 cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="rounded bg-[#9E3B3B] px-4 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      تأیید لغو صورت‌وضعیت
                    </button>
                  </div>
                </form>
              )}

              {/* Extracted Metadata Summary */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs tabular-nums">
                <div className="rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">شماره قرارداد</div>
                  <div className="mt-1 font-semibold text-[#1D3250]">
                    {selectedStatement.contractNumber}
                  </div>
                </div>
                <div className="rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">پیمانکار / مجری</div>
                  <div className="mt-1 font-semibold text-[#1D3250]">
                    {selectedStatement.contractorName}
                  </div>
                </div>
                <div className="rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">ناظر پروژه</div>
                  <div className="mt-1 font-semibold text-[#1D3250]">
                    {selectedStatement.supervisorName}
                  </div>
                </div>
                <div className="rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">بازه دوره</div>
                  <div className="mt-1 font-semibold text-[#1D3250]">
                    {selectedStatement.periodStart || selectedStatement.periodEnd
                      ? `${selectedStatement.periodStart ? formatJalaliDate(selectedStatement.periodStart) : 'ثبت‌نشده'} تا ${selectedStatement.periodEnd ? formatJalaliDate(selectedStatement.periodEnd) : 'ثبت‌نشده'}`
                      : 'ثبت‌نشده'}
                  </div>
                </div>
                <div className="rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">جمع دوره قبل</div>
                  <div className="mt-1 font-semibold text-[#1F2933]">
                    {formatRialFaSigned(selectedStatement.previousCumulativeAmountRial)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-3">
                  <div className="text-[11px] text-[#1E4D38]">جمع کارکرد این دوره</div>
                  <div className="mt-1 font-bold text-[#1E4D38]">
                    {formatRialFaSigned(selectedStatement.currentPeriodAmountRial)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] p-3">
                  <div className="text-[11px] text-[#1D3250]">جمع تجمیعی تا این دوره</div>
                  <div className="mt-1 font-bold text-[#1D3250]">
                    {formatRialFaSigned(selectedStatement.cumulativeAmountRial)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] p-3">
                  <div className="text-[11px] text-[#64707D]">مانده بودجه پروژه</div>
                  <div
                    className={`mt-1 font-bold ${
                      selectedStatement.remainingBudgetRial < 0
                        ? 'text-[#9E3B3B]'
                        : 'text-[#1D3250]'
                    }`}
                  >
                    {formatRialFaSigned(selectedStatement.remainingBudgetRial)}
                  </div>
                </div>
              </div>

              {/* Issuance / Dispatch Admin Snapshot (when recorded) */}
              {(selectedStatement.issuanceMetadata || selectedStatement.sendMetadata) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  {selectedStatement.issuanceMetadata && (
                    <div className="rounded-lg border border-[#CAD6E6] bg-[#F4F7FB] p-3 space-y-1">
                      <div className="font-bold text-[#1D3250]">مشخصات صدور رسمی</div>
                      <div className="text-[#425264] tabular-nums">
                        شماره: {selectedStatement.issuanceMetadata.statementNumber} · تاریخ:{' '}
                        {formatJalaliDate(selectedStatement.issuanceMetadata.issuedDate)} ·
                        صادرکننده: {selectedStatement.issuanceMetadata.issuedBy}
                      </div>
                    </div>
                  )}
                  {selectedStatement.sendMetadata && (
                    <div className="rounded-lg border border-[#B6D1C2] bg-[#EEF6F1] p-3 space-y-1">
                      <div className="font-bold text-[#1E4D38]">مشخصات ارسال اداری</div>
                      <div className="text-[#425264] tabular-nums">
                        تاریخ: {formatJalaliDate(selectedStatement.sendMetadata.sentDate)} · نامه
                        دبیرخانه: {selectedStatement.sendMetadata.secretariatLetterNumber} · گیرنده:{' '}
                        {selectedStatement.sendMetadata.recipientOrDestination}
                      </div>
                      {selectedStatement.sendMetadata.adminNotes && (
                        <div className="text-[#425264]">
                          یادداشت ارجاع: {selectedStatement.sendMetadata.adminNotes}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Work Orders Breakdown Table */}
              <div className="space-y-2">
                <h5 className="text-xs font-bold text-[#1D3250]">
                  جدول ریز دستورکارها و کارکردهای این صورت‌وضعیت (
                  {toPersianDigits(selectedStatement.workOrderLines.length)} دستورکار)
                </h5>
                <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                  <table className="w-full min-w-[920px] text-right text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                        <th className="px-3 py-2 font-semibold">دستورکار</th>
                        <th className="px-3 py-2 font-semibold">موضوع</th>
                        <th className="px-3 py-2 font-semibold">واحد</th>
                        <th className="px-3 py-2 font-semibold">مقدار قبلی</th>
                        <th className="px-3 py-2 font-semibold">مقدار این دوره</th>
                        <th className="px-3 py-2 font-semibold">مقدار تجمیعی</th>
                        <th className="px-3 py-2 font-semibold">مانده دستورکار</th>
                        <th className="px-3 py-2 font-semibold">نرخ واحد (ریال)</th>
                        <th className="px-3 py-2 font-semibold">مبلغ این دوره (ریال)</th>
                        <th className="px-3 py-2 font-semibold">مراحل مبنا</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE7DD]">
                      {selectedStatement.workOrderLines.map((line) => (
                        <tr key={line.workOrderId}>
                          <td className="px-3 py-2 font-semibold text-[#1D3250]">
                            {line.workOrderNumber}
                          </td>
                          <td className="px-3 py-2">
                            {line.topicTitle} · {line.workOrderTitle}
                          </td>
                          <td className="px-3 py-2">{line.unit}</td>
                          <td className="px-3 py-2">
                            {formatNumberFaSigned(line.previousPeriodQuantity, 2)}
                          </td>
                          <td className="px-3 py-2 font-bold text-[#1E4D38]">
                            {formatNumberFaSigned(line.currentPeriodQuantity, 2)}
                          </td>
                          <td className="px-3 py-2">
                            {formatNumberFaSigned(line.cumulativeQuantity, 2)}
                          </td>
                          <td
                            className={`px-3 py-2 ${
                              line.remainingQuantity < 0 ? 'text-[#9E3B3B] font-semibold' : ''
                            }`}
                          >
                            {formatNumberFaSigned(line.remainingQuantity, 2)}
                          </td>
                          <td className="px-3 py-2">{formatRialFaSigned(line.unitCost)}</td>
                          <td className="px-3 py-2 font-bold text-[#1E4D38]">
                            {formatRialFaSigned(line.currentPeriodAmount)}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-[#526071]">
                            {line.stageReportNumbers.join('، ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Linked Documents & Attachments */}
              <div className="space-y-2">
                <h5 className="text-xs font-bold text-[#1D3250]">
                  مستندات، گزارش‌های اجرا، اسناد هزینه و پیوست‌های متصل (
                  {toPersianDigits(selectedStatement.documentRefs.length)})
                </h5>
                <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                  <table className="w-full min-w-[680px] text-right text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                        <th className="px-3 py-2 font-semibold">نوع مدرک</th>
                        <th className="px-3 py-2 font-semibold">شماره مدرک</th>
                        <th className="px-3 py-2 font-semibold">عنوان</th>
                        <th className="px-3 py-2 font-semibold">دستورکار / مرحله</th>
                        <th className="px-3 py-2 font-semibold">تاریخ</th>
                        <th className="px-3 py-2 font-semibold">مبلغ (ریال)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE7DD]">
                      {selectedStatement.documentRefs.map((d) => (
                        <tr key={d.id}>
                          <td className="px-3 py-2 font-medium">{d.kind}</td>
                          <td className="px-3 py-2">{d.documentNumber || 'ثبت‌نشده'}</td>
                          <td className="px-3 py-2">{d.title}</td>
                          <td className="px-3 py-2">
                            {d.workOrderNumber || '—'} / {d.stageReportNumber || '—'}
                          </td>
                          <td className="px-3 py-2">
                            {d.documentDate ? formatJalaliDate(d.documentDate) : 'ثبت‌نشده'}
                          </td>
                          <td className="px-3 py-2">
                            {typeof d.amountRial === 'number' ? formatRialFaSigned(d.amountRial) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Immutable Statement Audit History */}
              <div className="space-y-2 border-t border-[#ECE7DD] pt-4 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-[#1D3250]">
                  <History className="h-3.5 w-3.5" />
                  <span>سابقه تغییرات صورت‌وضعیت</span>
                </div>
                <div className="space-y-1.5">
                  {selectedStatement.history.map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ECE7DD] bg-[#FAF8F3] px-3 py-2"
                    >
                      <div>
                        <span className="font-semibold text-[#1D3250]">{h.action}</span>
                        <span className="mx-1.5 text-[#788290]">·</span>
                        <span className="text-[#425264]">{h.summary}</span>
                      </div>
                      <div className="text-[11px] text-[#64707D] tabular-nums">
                        {h.actor} · {formatJalaliDateTime(h.timestamp)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Read-Only Legacy Progress Statements Archive */}
      {sortedLegacyStatements.length > 0 && (
        <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] overflow-hidden">
          <button
            type="button"
            onClick={() => setLegacyArchiveOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right text-xs font-semibold text-[#526071] hover:bg-[#F2EEE6] cursor-pointer"
          >
            <span>
              بایگانی صورت‌وضعیت‌های قدیمی (فقط‌خواندنی) — {toPersianDigits(sortedLegacyStatements.length)} فقره سابقه تاریخی حفظ‌شده
            </span>
            {legacyArchiveOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" />
            )}
          </button>

          {legacyArchiveOpen && (
            <div className="border-t border-[#E2DDD2] bg-white p-4 space-y-3">
              <p className="text-[11px] text-[#64707D]">
                این بخش صرفاً برای مشاهده و دریافت خروجی سوابق تاریخی صورت‌وضعیت‌های ثبت‌شده قبل است. ایجاد، ویرایش، حذف یا عملیات پرداخت در این بخش غیرفعال است.
              </p>
              <div className="overflow-x-auto rounded-lg border border-[#E3DDD1]">
                <table className="w-full min-w-[680px] text-right text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E3DDD1] bg-[#F6F2EA] text-[#425264]">
                      <th className="px-3 py-2 font-semibold">شماره / نوع</th>
                      <th className="px-3 py-2 font-semibold">تاریخ دریافت / دوره</th>
                      <th className="px-3 py-2 font-semibold">مبلغ دوره فعلی (ریال)</th>
                      <th className="px-3 py-2 font-semibold">تجمعی (ریال)</th>
                      <th className="px-3 py-2 font-semibold">وضعیت تاریخی</th>
                      <th className="px-3 py-2 font-semibold">مشاهده و خروجی</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7DD]">
                    {sortedLegacyStatements.map((st) => (
                      <React.Fragment key={st.id}>
                        <tr className="hover:bg-[#FAF8F3]">
                          <td className="px-3 py-2">
                            <span className="font-semibold text-[#1D3250]">
                              {toPersianDigits(st.statementNumber)}
                            </span>
                            <span className="mx-1 text-[#788290]">·</span>
                            <span className="text-[#526071]">{st.statementType}</span>
                          </td>
                          <td className="px-3 py-2">
                            {formatJalaliDate(st.receiptDate)}
                            {st.workPeriodLabel ? ` · ${st.workPeriodLabel}` : ''}
                          </td>
                          <td className="px-3 py-2">{formatRialFaSigned(st.currentStatementAmount)}</td>
                          <td className="px-3 py-2">{formatRialFaSigned(st.cumulativeAmount)}</td>
                          <td className="px-3 py-2">{st.status}</td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setLegacyDetailId((prev) => (prev === st.id ? null : st.id))
                                }
                                className="rounded border border-[#D7D2C6] px-2 py-1 text-[11px] text-[#1D3250] hover:bg-[#EEF3F9] cursor-pointer whitespace-nowrap"
                              >
                                {legacyDetailId === st.id ? 'بستن جزئیات' : 'مشاهده جزئیات'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleLegacyExport(st, 'pdf')}
                                title="PDF"
                                className="rounded border border-[#D7D2C6] px-2 py-1 text-[11px] text-[#9E3B3B] hover:bg-[#FDF1F1] cursor-pointer"
                              >
                                PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleLegacyExport(st, 'print')}
                                title="چاپ"
                                className="rounded border border-[#D7D2C6] px-2 py-1 text-[11px] text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                              >
                                چاپ
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleLegacyExport(st, 'docx')}
                                title="Word"
                                className="rounded border border-[#D7D2C6] px-2 py-1 text-[11px] text-[#1D3250] hover:bg-[#EEF3F9] cursor-pointer"
                              >
                                Word
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleLegacyExport(st, 'xlsx')}
                                title="Excel"
                                className="rounded border border-[#D7D2C6] px-2 py-1 text-[11px] text-[#1E4D38] hover:bg-[#EEF6F1] cursor-pointer"
                              >
                                Excel
                              </button>
                            </div>
                          </td>
                        </tr>
                        {legacyDetailId === st.id && (
                          <tr className="bg-[#FAF8F3]">
                            <td colSpan={6} className="px-4 py-3 text-xs text-[#425264] space-y-1">
                              <div>
                                <strong>پیمانکار:</strong> {st.contractorName || 'ثبت‌نشده'} ·{' '}
                                <strong>قرارداد / دستور:</strong> {st.contractOrOrderNumber || 'ثبت‌نشده'} ·{' '}
                                <strong>نظر فنی ثبت‌شده:</strong> {st.technicalReviewResult || 'ثبت‌نشده'}
                              </div>
                              {st.supervisorReport && (
                                <div>
                                  <strong>گزارش ناظر:</strong> {st.supervisorReport}
                                </div>
                              )}
                              {st.expertOpinion && (
                                <div>
                                  <strong>نظر کارشناس:</strong> {st.expertOpinion}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
