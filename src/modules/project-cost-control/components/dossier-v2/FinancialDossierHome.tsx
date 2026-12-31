import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  ChevronLeft,
  ClipboardCheck,
  ClipboardPlus,
  Edit3,
  FilePlus2,
  FileSpreadsheet,
  Search,
  ShieldAlert,
} from 'lucide-react';
import {
  AttachmentRecord,
  DocumentItem,
  LetterheadConfig,
  ProgressStatement,
  Project,
  ProjectBudget,
  StatementSignatoryDefaults,
} from '../../../../types';
import { AppStore } from '../../../../hooks/useAppStore';
import { ProgressStatementModal } from '../../../../components/projects/ProgressStatementModal';
import {
  calculateStatementFinancials,
  createNewStatementDraft,
} from '../../../../utils/statementCalculations';
import { formatJalaliDate, formatRial, toPersianDigits } from '../../../../utils/format';
import { ProjectCostControlLedger } from '../../types';
import { ProjectExpensesRegister } from '../ProjectExpensesRegister';
import { WorkOrdersRegister } from '../WorkOrdersRegister';
import { DossierFinancialSummary } from './dossierCalculations';
import { DossierModalWindow } from './DossierModalWindow';
import { WorkOrderWorkspace } from './WorkOrderWorkspace';

export type FinanceSubView = 'overview' | 'archive-expenses' | 'statements';

export interface FinancialDossierHomeProps {
  project: Project;
  budget?: ProjectBudget;
  store: AppStore;
  ledger: ProjectCostControlLedger;
  summary: DossierFinancialSummary;
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  legacyStatements: ProgressStatement[];
  letterhead: LetterheadConfig;
  statementDefaults?: StatementSignatoryDefaults;
  subView: FinanceSubView;
  onSubViewChange: (next: FinanceSubView) => void;
  selectedWoId: string | null;
  onSelectedWoIdChange: (id: string | null) => void;
  autoOpenStatementKey?: number;
  searchQuery?: string;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void>;
  onUploadExpenseAttachment: (file: File) => Promise<AttachmentRecord>;
  onPreviewAttachment: (att: AttachmentRecord, siblings?: AttachmentRecord[]) => void;
  onOpenDocumentsTab: (filter?: { workOrderId?: string; reportId?: string }) => void;
  onOpenLegacyTopics?: () => void;
}

export const FinancialDossierHome: React.FC<FinancialDossierHomeProps> = ({
  project,
  budget,
  store,
  ledger,
  summary,
  projectDocs,
  projectAttachments,
  legacyStatements,
  letterhead,
  subView,
  onSubViewChange,
  selectedWoId,
  onSelectedWoIdChange,
  searchQuery = '',
  onSaveLedger,
  onUploadExpenseAttachment,
  onPreviewAttachment,
  onOpenDocumentsTab,
}) => {
  const [focusReportId, setFocusReportId] = useState<string | null>(null);
  const [highlightLegacyDocId, setHighlightLegacyDocId] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');

  // Original untouched ProgressStatementModal state (create or open existing statement)
  const [statementModalState, setStatementModalState] = useState<{
    initial: ProgressStatement;
    isNew: boolean;
  } | null>(null);
  const [showLegacyGenArchive, setShowLegacyGenArchive] = useState(false);

  // Direct Work Order creation using the exact existing WorkOrdersRegister form
  const [createWoModalOpen, setCreateWoModalOpen] = useState(false);
  const [newlyCreatedWoId, setNewlyCreatedWoId] = useState<string | null>(null);

  const projectPayments = useMemo(
    () => (store.payments ?? []).filter((p) => p.projectId === project.id),
    [store.payments, project.id]
  );

  const projectActions = useMemo(
    () => (store.actions ?? []).filter((a) => a.projectId === project.id),
    [store.actions, project.id]
  );

  const projectFormSubmissions = useMemo(
    () => (store.formSubmissions ?? []).filter((s) => s.projectId === project.id),
    [store.formSubmissions, project.id]
  );

  const selectedWoSummary = useMemo(
    () => summary.workOrderSummaries.find((w) => w.workOrder.id === selectedWoId) ?? null,
    [summary.workOrderSummaries, selectedWoId]
  );

  const woById = useMemo(
    () => new Map(summary.workOrderSummaries.map((w) => [w.workOrder.id, w.workOrder])),
    [summary.workOrderSummaries]
  );

  const sortedStatements = useMemo(
    () =>
      legacyStatements
        .slice()
        .sort((a, b) =>
          (b.receiptDate || b.createdAt || '').localeCompare(a.receiptDate || a.createdAt || '')
        ),
    [legacyStatements]
  );

  const totalStatementsAmount = useMemo(
    () => sortedStatements.reduce((sum, s) => sum + (s.currentStatementAmount || 0), 0),
    [sortedStatements]
  );

  const previousGeneratedStatements = useMemo(
    () =>
      (ledger.projectStatements ?? []).filter(
        (s) => s && s.projectId === project.id && s.status !== 'لغوشده'
      ),
    [ledger.projectStatements, project.id]
  );

  const filteredWos = useMemo(() => {
    const q = (filterText || searchQuery).trim().toLowerCase();
    return summary.workOrderSummaries.filter((w) => {
      if (statusFilter === 'open' && !w.isOpen) return false;
      if (statusFilter === 'closed' && w.isOpen) return false;
      if (!q) return true;
      return (
        (w.workOrder.letterNumber || '').toLowerCase().includes(q) ||
        (w.workOrder.title || '').toLowerCase().includes(q) ||
        (w.workOrder.occasion || '').toLowerCase().includes(q) ||
        w.reports.some((r) => (r.reportNumber || '').toLowerCase().includes(q))
      );
    });
  }, [summary.workOrderSummaries, filterText, searchQuery, statusFilter]);

  const filteredReports = useMemo(() => {
    const q = (filterText || searchQuery).trim().toLowerCase();
    if (!q) return summary.allReportsChronological;
    return summary.allReportsChronological.filter((r) => {
      const wo = woById.get(r.workOrderId);
      return (
        (r.reportNumber || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q) ||
        (wo?.letterNumber || '').toLowerCase().includes(q) ||
        (wo?.title || '').toLowerCase().includes(q)
      );
    });
  }, [summary.allReportsChronological, filterText, searchQuery, woById]);

  const handleOpenCreateStatement = () => {
    const draft = createNewStatementDraft(
      project,
      legacyStatements,
      store.settings.deviceId,
      budget
    );
    setStatementModalState({ initial: draft, isNew: true });
  };

  if (selectedWoSummary) {
    return (
      <WorkOrderWorkspace
        woSummary={selectedWoSummary}
        ledger={ledger}
        projectDocs={projectDocs}
        projectAttachments={projectAttachments}
        projectActions={projectActions}
        projectStatements={legacyStatements}
        projectFormSubmissions={projectFormSubmissions}
        reportStatementRefs={summary.reportStatementRefs}
        initialFocusReportId={focusReportId}
        onClearFocusReport={() => setFocusReportId(null)}
        onBack={() => {
          onSelectedWoIdChange(null);
          setFocusReportId(null);
        }}
        onSaveLedger={onSaveLedger}
        onPreviewAttachment={(att, siblings) =>
          onPreviewAttachment(att, siblings ?? projectAttachments)
        }
        onOpenDocumentsTab={onOpenDocumentsTab}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Sub-navigation strictly inside «پرونده مالی» (work-order-only daily workflow) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E0D5] pb-3">
        <button
          type="button"
          onClick={() => {
            setHighlightLegacyDocId(null);
            onSubViewChange('overview');
          }}
          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subView === 'overview'
              ? 'bg-[#243B5A] text-white'
              : 'border border-[#D4CEBF] bg-white text-[#243B5A] hover:bg-[#F5F3EE]'
          }`}
        >
          خلاصه مالی، دستورکارها و اعلام‌ها
        </button>
        <button
          type="button"
          onClick={() => {
            setHighlightLegacyDocId(null);
            onSubViewChange('statements');
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subView === 'statements'
              ? 'bg-[#243B5A] text-white'
              : 'border border-[#D4CEBF] bg-white text-[#243B5A] hover:bg-[#F5F3EE]'
          }`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          صورت‌وضعیت‌ها ({toPersianDigits(sortedStatements.length)})
        </button>
        <button
          type="button"
          onClick={() => {
            setNewlyCreatedWoId(null);
            setCreateWoModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#245740] cursor-pointer"
        >
          <ClipboardPlus className="h-3.5 w-3.5" />
          <span>ثبت دستور کار</span>
        </button>
      </div>

      {newlyCreatedWoId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#A7C4B5] bg-[#EEF6F1] px-3.5 py-2.5 text-xs text-[#1E4D38]">
          <span>
            دستورکار جدید با موفقیت ثبت شد و اکنون در محاسبات مالی و ثبت اعلام‌های کارکرد در دسترس است.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onSelectedWoIdChange(newlyCreatedWoId);
                onSubViewChange('overview');
                setNewlyCreatedWoId(null);
              }}
              className="rounded-lg bg-[#1E4D38] px-3 py-1 text-[11px] font-semibold text-white hover:opacity-90 cursor-pointer"
            >
              باز کردن دستورکار
            </button>
            <button
              type="button"
              onClick={() => setNewlyCreatedWoId(null)}
              className="text-[11px] text-[#1E4D38] underline cursor-pointer"
            >
              بستن
            </button>
          </div>
        </div>
      )}

      {/* ORIGINAL UNMODIFIED STATEMENT FORM LAUNCHER & HISTORY LINKS */}
      {subView === 'statements' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2DDD2] bg-[#FAF8F3] p-4">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onSubViewChange('overview')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D4CEBF] bg-white text-[#243B5A] hover:bg-[#EFECE4] cursor-pointer"
                title="بازگشت به خلاصه مالی"
                aria-label="بازگشت به خلاصه مالی"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
              <div>
                <h4 className="text-sm font-bold text-[#1D3250]">صورت‌وضعیت‌های پروژه</h4>
                <p className="text-[11px] text-[#5B6573]">
                  ایجاد و مشاهده صورت‌وضعیت با فرم اصلی و بدون تغییر صورت‌وضعیت انجام می‌شود.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenCreateStatement}
              className="inline-flex items-center gap-2 rounded-xl bg-[#243B5A] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#1D3250] cursor-pointer"
            >
              <FilePlus2 className="h-4 w-4" />
              <span>تهیه صورت‌وضعیت</span>
            </button>
          </div>

          <div className="rounded-2xl border border-[#E2DDD2] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h5 className="text-xs font-bold text-[#1D3250]">
                صورت‌وضعیت‌های ثبت‌شده ({toPersianDigits(sortedStatements.length)})
              </h5>
              <span className="text-[11px] text-[#64707D]">
                برای مشاهده یا ویرایش در فرم اصلی، روی هر صورت‌وضعیت کلیک کنید
              </span>
            </div>

            {sortedStatements.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D4CEBF] bg-[#FAF8F3] py-10 text-center text-xs text-[#64707D]">
                هنوز صورت‌وضعیتی برای این پروژه تهیه نشده است. برای شروع روی «تهیه صورت‌وضعیت» کلیک کنید.
              </div>
            ) : (
              <div className="space-y-2">
                {sortedStatements.map((st) => {
                  const calc = calculateStatementFinancials(st);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStatementModalState({ initial: st, isNew: false })}
                      className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-4 py-3 text-right transition-colors hover:border-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <ClipboardCheck className="h-4 w-4 text-[#243B5A]" />
                          <strong className="text-xs text-[#1D3250]">
                            صورت‌وضعیت شماره {toPersianDigits(st.statementNumber || '—')}
                          </strong>
                          <span className="rounded-full border border-[#D4CEBF] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#243B5A]">
                            {st.statementType}
                          </span>
                          <span className="rounded-full bg-[#EEF6F1] px-2 py-0.5 text-[10px] font-semibold text-[#1E4D38]">
                            {st.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#5B6573]">
                          تاریخ ثبت/دریافت: {formatJalaliDate(st.receiptDate || st.createdAt)}
                          {st.workPeriodLabel ? ` | دوره: ${st.workPeriodLabel}` : ''}
                          {st.contractorName ? ` | پیمانکار: ${st.contractorName}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-left text-xs tabular-nums">
                          <div className="font-bold text-[#1D3250]">
                            {formatRial(st.currentStatementAmount)}
                          </div>
                          <div className="text-[10px] text-[#64707D]">
                            تجمعی: {formatRial(calc.cumulativeAmount)}
                          </div>
                        </div>
                        <ChevronLeft className="h-4 w-4 shrink-0 text-[#243B5A]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Subtle read-only preservation link if legacy generated statements already exist */}
          {previousGeneratedStatements.length > 0 && (
            <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] p-3 text-xs">
              <button
                type="button"
                onClick={() => setShowLegacyGenArchive((v) => !v)}
                className="flex w-full items-center justify-between font-medium text-[#5B6573] cursor-pointer"
              >
                <span>
                  سوابق قبلی صورت‌وضعیت‌های سیستمی ({toPersianDigits(previousGeneratedStatements.length)} فقره — فقط‌خواندنی)
                </span>
                <span>{showLegacyGenArchive ? 'بستن' : 'مشاهده'}</span>
              </button>
              {showLegacyGenArchive && (
                <div className="mt-2.5 space-y-1.5 border-t border-[#E5E0D5] pt-2.5">
                  {previousGeneratedStatements.map((gs) => (
                    <div
                      key={gs.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E0D5] bg-white px-3 py-2 text-[11px]"
                    >
                      <span>
                        <strong>{gs.statementNumber || gs.title}</strong> · {formatJalaliDate(gs.createdAt)} · {gs.status}
                      </span>
                      <span className="font-semibold tabular-nums text-[#1D3250]">
                        {formatRial(gs.currentPeriodAmountRial)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* READ-ONLY ARCHIVE OF HISTORICAL DIRECT EXPENSE DOCUMENTS */}
      {subView === 'archive-expenses' && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              setHighlightLegacyDocId(null);
              onSubViewChange('overview');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-white px-3 py-1.5 text-xs font-semibold text-[#243B5A] hover:bg-[#F5F3EE] cursor-pointer"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>بازگشت به خلاصه مالی</span>
          </button>
          <ProjectExpensesRegister
            project={project}
            budget={budget}
            ledger={ledger}
            projectAttachments={projectAttachments}
            allProjects={store.projects}
            projectDocuments={projectDocs}
            projectStatements={legacyStatements}
            globalSearchQuery={searchQuery}
            readOnlyArchive
            highlightDocId={highlightLegacyDocId}
            onSaveLedger={onSaveLedger}
            onUploadAttachment={onUploadExpenseAttachment}
            onPreviewAttachment={(att, siblings) =>
              onPreviewAttachment(att, siblings ?? projectAttachments)
            }
            onOpenWorkOrderDetail={(woId) => {
              setHighlightLegacyDocId(null);
              onSelectedWoIdChange(woId);
              onSubViewChange('overview');
            }}
            onOpenStatement={(statementId) => {
              const target = legacyStatements.find((s) => s.id === statementId);
              if (target) {
                setStatementModalState({ initial: target, isNew: false });
              }
            }}
          />
        </div>
      )}

      {subView === 'overview' && (
        <div className="space-y-4">
          {/* EXACTLY 4 AUTHORITATIVE PRIMARY KPI CARDS (Work-Order-Only Financial Model) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
            <KpiCard
              label="بودجه مصوب"
              value={formatRial(summary.approvedBudgetRial)}
              sub="اعتبار مصوب ثبت‌شده پروژه"
            />
            <KpiCard
              label="مجموع هزینه‌های انجام‌شده"
              value={formatRial(summary.effectiveSpentCostRial)}
              sub={`${toPersianDigits(summary.approvedUniqueWorkCount)} اعلام کارکرد تأیید فنی یکتا`}
              tone="warn"
            />
            <KpiCard
              label="مانده بودجه پروژه"
              value={formatRial(summary.calculableRemainingBudgetRial)}
              sub={
                summary.calculableRemainingBudgetRial < 0
                  ? 'اضافه‌هزینه نسبت به بودجه مصوب'
                  : 'بودجه مصوب − مجموع هزینه‌های انجام‌شده'
              }
              tone={summary.calculableRemainingBudgetRial < 0 ? 'danger' : 'success'}
            />
            <KpiCard
              label="تعهد دستورکارها"
              value={formatRial(summary.workOrderCommitmentRial)}
              sub={`${toPersianDigits(summary.workOrdersCount)} دستورکار فعال (بدون کسر مجدد از بودجه)`}
              tone="accent"
            />
          </div>

          {/* Compact Secondary Read-Only Context Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-3.5 py-2 text-[11px] text-[#4B5563] tabular-nums">
            <span>
              قرارداد و الحاقیه‌ها: <strong className="text-[#1D3250]">{formatRial(summary.modifiedContractAmountRial)}</strong>
            </span>
            <span>
              دستورکارها: <strong className="text-[#1D3250]">{toPersianDigits(summary.openWorkOrdersCount)}</strong> باز /{' '}
              <strong className="text-[#1D3250]">{toPersianDigits(summary.closedWorkOrdersCount)}</strong> پایان‌یافته
            </span>
            <span>
              اعلام‌های در انتظار: <strong className="text-[#785616]">{toPersianDigits(summary.pendingDeclarationsCount)}</strong> مورد ({formatRial(summary.pendingDeclarationsAmountRial)})
            </span>
            <span>
              صورت‌وضعیت‌ها: <strong className="text-[#1D3250]">{toPersianDigits(sortedStatements.length)}</strong> فقره ({formatRial(totalStatementsAmount)})
            </span>
            <span>
              هشدارها: <strong className={summary.workflowAlerts.length > 0 ? 'text-[#8A2E2E]' : 'text-[#1E4D38]'}>{toPersianDigits(summary.workflowAlerts.length)}</strong> مورد
            </span>
          </div>

          {/* Subtle Archive Access Banner when historical expense documents exist */}
          {summary.legacyExpenseDocsCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4CEBF] bg-[#F7F5EF] px-3.5 py-2.5 text-xs text-[#374151]">
              <div className="flex items-center gap-2">
                <Archive className="h-4 w-4 shrink-0 text-[#5B6573]" />
                <span>
                  <strong>{toPersianDigits(summary.legacyExpenseDocsCount)}</strong> سند هزینه قدیمی در بایگانی فقط‌خواندنی حفظ شده است (بدون حذف و بدون احتساب خودکار در مصرف جاری بودجه).
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setHighlightLegacyDocId(null);
                  onSubViewChange('archive-expenses');
                }}
                className="shrink-0 rounded-lg border border-[#243B5A]/30 bg-white px-3 py-1 text-[11px] font-semibold text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
              >
                مشاهده بایگانی فقط‌خواندنی
              </button>
            </div>
          )}

          {/* Actionable Alerts Panel (work-order-only workflow; exact target jumps) */}
          {summary.workflowAlerts.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-[#E6D3A7] bg-[#FDF8EC] p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#785616]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                هشدارها و موارد نیازمند بررسی
              </div>
              <div className="space-y-1.5">
                {summary.workflowAlerts.map((al) => (
                  <div
                    key={al.id}
                    className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                      al.severity === 'danger'
                        ? 'border-[#DFB8B8] bg-[#FBF1F1] text-[#8A2E2E]'
                        : al.severity === 'warning'
                          ? 'border-[#E6D3A7] bg-white text-[#785616]'
                          : 'border-[#C6D5E6] bg-white text-[#1D4E89]'
                    }`}
                  >
                    <div>
                      <strong>{al.title}</strong>
                      <div className="text-[11px] opacity-90">{al.detail}</div>
                    </div>
                    {al.workOrderId ? (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectedWoIdChange(al.workOrderId!);
                          setFocusReportId(al.reportId ?? null);
                        }}
                        className="shrink-0 rounded-md border border-current px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer hover:bg-white/60"
                      >
                        بررسی
                      </button>
                    ) : al.legacyExpenseDocId ? (
                      <button
                        type="button"
                        onClick={() => {
                          setHighlightLegacyDocId(al.legacyExpenseDocId!);
                          onSubViewChange('archive-expenses');
                        }}
                        className="shrink-0 rounded-md border border-current px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer hover:bg-white/60"
                      >
                        بررسی در بایگانی
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] p-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-[#64707D]" />
              <input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="جستجو در شماره دستورکار، عنوان یا اعلام کارکرد..."
                className="w-full rounded-lg border border-[#D4CEBF] bg-white py-2 pl-3 pr-9 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['all', 'open', 'closed'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStatusFilter(k)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    statusFilter === k
                      ? 'bg-[#243B5A] text-white'
                      : 'border border-[#D4CEBF] bg-white text-[#4B5563]'
                  }`}
                >
                  {k === 'all' ? 'همه' : k === 'open' ? 'باز' : 'پایان‌یافته'}
                </button>
              ))}
            </div>
          </div>

          {/* Work Orders List */}
          <div className="rounded-2xl border border-[#E2DDD2] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[#1D3250]">
                  فهرست دستورکارها ({toPersianDigits(filteredWos.length)})
                </h4>
                <span className="text-[11px] text-[#64707D]">
                  ثبت هزینه‌ها و اعلام‌های کارکرد صرفاً از داخل دستورکار مربوطه انجام می‌شود
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNewlyCreatedWoId(null);
                  setCreateWoModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#245740] cursor-pointer"
              >
                <ClipboardPlus className="h-3.5 w-3.5" />
                <span>ثبت دستور کار جدید</span>
              </button>
            </div>

            {filteredWos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D4CEBF] bg-[#FAF8F3] py-8 px-4 text-center space-y-3">
                <div className="text-xs text-[#64707D]">
                  {summary.workOrdersCount === 0
                    ? 'هنوز دستورکاری برای این پروژه ثبت نشده است. برای اعلام کارکرد و محاسبه هزینه، ابتدا یک دستور کار صادر کنید.'
                    : 'دستورکاری با این فیلتر یافت نشد.'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewlyCreatedWoId(null);
                    setCreateWoModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D6A4F] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#245740] cursor-pointer"
                >
                  <ClipboardPlus className="h-4 w-4" />
                  <span>ثبت دستور کار</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E0D5] text-[11px] text-[#5B6573]">
                      <th className="py-2 pr-2 font-semibold">شماره / عنوان</th>
                      <th className="py-2 font-semibold">وضعیت</th>
                      <th className="py-2 font-semibold">اعلام‌ها</th>
                      <th className="py-2 font-semibold">مقدار اولیه</th>
                      <th className="py-2 font-semibold">تأییدشده</th>
                      <th className="py-2 font-semibold">مانده مقدار</th>
                      <th className="py-2 font-semibold">مانده مبلغ</th>
                      <th className="py-2 pl-2 font-semibold" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredWos.map((w) => {
                      const unit = w.workOrder.unit || 'عدد';
                      return (
                        <tr
                          key={w.workOrder.id}
                          className="border-b border-[#F0EDE6] hover:bg-[#FAF8F3]"
                        >
                          <td className="py-2.5 pr-2">
                            <div className="font-bold text-[#1D3250]">
                              {toPersianDigits(w.workOrder.letterNumber || '—')} —{' '}
                              {w.workOrder.title || w.workOrder.occasion || 'بدون عنوان'}
                            </div>
                            <div className="text-[11px] text-[#64707D]">
                              {formatJalaliDate(w.workOrder.orderDate)}
                            </div>
                          </td>
                          <td className="py-2.5">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                w.isOpen
                                  ? 'bg-[#EEF4FA] text-[#1D4E89]'
                                  : 'bg-[#EEF6F1] text-[#1E4D38]'
                              }`}
                            >
                              {w.effectiveStatus}
                            </span>
                          </td>
                          <td className="py-2.5">
                            {toPersianDigits(w.reportsCount)} مورد
                            {w.pendingCount > 0 && (
                              <div className="text-[10px] text-[#785616]">
                                {toPersianDigits(w.pendingCount)} در انتظار
                              </div>
                            )}
                          </td>
                          <td className="py-2.5">
                            {toPersianDigits(w.initialQuantity)} {unit}
                          </td>
                          <td className="py-2.5 text-[#1E4D38] font-semibold">
                            {toPersianDigits(w.approvedQuantity)} {unit}
                          </td>
                          <td className="py-2.5">
                            {toPersianDigits(w.remainingQuantityVsApproved)} {unit}
                          </td>
                          <td className="py-2.5 font-semibold text-[#1D3250] tabular-nums">
                            {formatRial(w.remainingAmountVsApproved)}
                          </td>
                          <td className="py-2.5 pl-2 text-left">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectedWoIdChange(w.workOrder.id);
                                setFocusReportId(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#243B5A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1D3250] cursor-pointer"
                            >
                              باز کردن
                              <ChevronLeft className="h-3 w-3" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Direct View / Edit Access to All Declarations right from Home */}
          <div className="rounded-2xl border border-[#E2DDD2] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[#1D3250]">
                دسترسی مستقیم به همه اعلام‌های کارکرد و هزینه ({toPersianDigits(filteredReports.length)})
              </h4>
              <span className="text-[11px] text-[#64707D]">
                ویرایش و پیوست اسناد هر اعلام مستقیماً در دستورکار مرجع انجام می‌شود
              </span>
            </div>
            {filteredReports.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#64707D]">
                اعلام کارکردی ثبت نشده است.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredReports.slice(0, 30).map((rep) => {
                  const wo = woById.get(rep.workOrderId);
                  const refs = summary.reportStatementRefs[rep.id] ?? [];
                  return (
                    <div
                      key={rep.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-3.5 py-2.5 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-[#1D3250]">{rep.reportNumber}</strong>
                          <span className="text-[11px] text-[#5B6573]">
                            دستورکار: {wo?.letterNumber || '—'}
                          </span>
                          <span className="rounded-full border border-[#D4CEBF] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#243B5A]">
                            {rep.status}
                          </span>
                          {refs.some((r) => r.isIssuedOrSent) && (
                            <span className="rounded-full bg-[#EEF4FA] px-2 py-0.5 text-[10px] font-semibold text-[#1D4E89]">
                              در صورت‌وضعیت صادرشده
                            </span>
                          )}
                          {rep.needsStatementAmendmentReview && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#8A2E2E] px-2 py-0.5 text-[10px] font-semibold text-white">
                              <ShieldAlert className="h-3 w-3" />
                              نیازمند اصلاحیه
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#5B6573]">
                          {formatJalaliDate(rep.reportDate)} | {toPersianDigits(rep.quantity)}{' '}
                          {rep.unit || 'عدد'} × {formatRial(rep.unitCost)} ={' '}
                          <strong>{formatRial(rep.quantity * rep.unitCost)}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectedWoIdChange(rep.workOrderId);
                          setFocusReportId(rep.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#243B5A] hover:bg-[#EFECE4] cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        مشاهده / اصلاح
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* UNMODIFIED ORIGINAL 7-TAB STATEMENT FORM */}
      {statementModalState && (
        <ProgressStatementModal
          project={project}
          initial={statementModalState.initial}
          isNew={statementModalState.isNew}
          store={store}
          onClose={() => setStatementModalState(null)}
          onSaved={() => setStatementModalState(null)}
        />
      )}

      {/* EXACT EXISTING WORK ORDER REGISTRATION FORM IN CENTERED MODAL */}
      {createWoModalOpen && (
        <DossierModalWindow
          title={`ثبت دستور کار جدید — ${project.title}`}
          subtitle="فرم کامل صدور دستور کار (با تمام اطلاعات و ارتباطات اصلی)"
          onBack={() => setCreateWoModalOpen(false)}
          onClose={() => setCreateWoModalOpen(false)}
          maxWidthClass="max-w-[1080px]"
        >
          <WorkOrdersRegister
            project={project}
            ledger={ledger}
            projectDocs={projectDocs}
            projectAttachments={projectAttachments}
            projectStatements={legacyStatements}
            projectPayments={projectPayments}
            letterhead={letterhead}
            openCreateImmediately
            onDirectClose={() => setCreateWoModalOpen(false)}
            onDirectSaved={(woId) => {
              setCreateWoModalOpen(false);
              setNewlyCreatedWoId(woId);
              onSubViewChange('overview');
            }}
            onSaveLedger={onSaveLedger}
            onUploadAttachment={onUploadExpenseAttachment}
            onPreviewAttachment={(att) => onPreviewAttachment(att, projectAttachments)}
          />
        </DossierModalWindow>
      )}
    </div>
  );
};

const KpiCard: React.FC<{
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'success' | 'warn' | 'danger' | 'accent';
}> = ({ label, value, sub, tone = 'default' }) => (
  <div
    className={`rounded-2xl border p-4 ${
      tone === 'success'
        ? 'border-[#B6D1C2] bg-[#EEF6F1]'
        : tone === 'warn'
          ? 'border-[#E6D3A7] bg-[#FDF8EC]'
          : tone === 'danger'
            ? 'border-[#DFB8B8] bg-[#FBF1F1]'
            : tone === 'accent'
              ? 'border-[#C6D5E6] bg-[#EEF4FA]'
              : 'border-[#E2DDD2] bg-white'
    }`}
  >
    <div className="text-[11px] font-medium text-[#5B6573]">{label}</div>
    <div className="mt-1.5 text-sm font-bold text-[#1D3250]">{value}</div>
    {sub && <div className="mt-1 text-[11px] text-[#64707D]">{sub}</div>}
  </div>
);
