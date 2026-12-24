import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardCheck,
  Edit2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import { ProgressStatement, Project } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import { calculateProjectFinancialLedger, calculateStatementLedger } from '../../utils/financialLedger';
import { buildOfficialStatementExportPayload } from '../../utils/officialStatementForm';
import {
  exportOfficialStatementPdfFile,
  exportOfficialStatementWordDocx,
  printOfficialStatementPdf,
} from '../../utils/officialStatementWordExporter';
import {
  calculateStatementFinancials,
  createNewStatementDraft,
} from '../../utils/statementCalculations';
import { exportToExcelXlsx } from '../../utils/exportEngine';
import { formatAmount, formatJalaliDate, formatRial, toPersianDigits } from '../../utils/format';
import {
  indexableAmountText,
  indexableDateText,
  matchesPersianSearch,
} from '../../utils/searchEngine';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import { runWithConfirmBypass } from '../../utils/globalConfirm';
import { ProgressStatementModal } from './ProgressStatementModal';

interface ProjectProgressStatementsSectionProps {
  project: Project;
  store: AppStore;
  autoOpenCreateKey?: number;
  searchQuery?: string;
}

const STATUS_BADGE_CLASS: Record<string, string> = {
  ثبت‌شده: 'border-[#D7D2C6] bg-[#FAF8F3] text-[#263448]',
  'در کنترل': 'border-[#CAD6E6] bg-[#EEF3F9] text-[#243B5A]',
  'دارای نقص': 'border-[#E6C5C5] bg-[#FBF1F1] text-[#9E3B3B]',
  'تأیید فنی': 'border-[#C6D5C4] bg-[#E7ECE6] text-[#2D6A4F]',
  'ارجاع مالی': 'border-[#D4B46A] bg-[#FDF6E3] text-[#785616]',
  متوقف: 'border-[#E6C5C5] bg-[#FBF1F1] text-[#9E3B3B]',
  پرداخت‌شده: 'border-[#3D6B59] bg-[#E7ECE6] text-[#1E4D38]',
  مختومه: 'border-[#B8C4D4] bg-[#E5EBF2] text-[#1D3250]',
};

export const ProjectProgressStatementsSection: React.FC<
  ProjectProgressStatementsSectionProps
> = ({ project, store, autoOpenCreateKey = 0, searchQuery = '' }) => {
  const [modalState, setModalState] = useState<{
    statement: ProgressStatement;
    isNew: boolean;
  } | null>(null);
  const [deleting, setDeleting] = useState<ProgressStatement | null>(null);

  const projectBudget = useMemo(
    () => store.budgets.find((b) => b.projectId === project.id),
    [store.budgets, project.id]
  );

  const projectPayments = useMemo(
    () => store.payments.filter((p) => p.projectId === project.id),
    [store.payments, project.id]
  );

  const projectEvents = useMemo(
    () => store.financialEvents.filter((e) => e.projectId === project.id),
    [store.financialEvents, project.id]
  );

  const projectStatements = useMemo(
    () =>
      store.progressStatements
        .filter((s) => s.projectId === project.id)
        .sort((a, b) => (b.receiptDate || b.createdAt).localeCompare(a.receiptDate || a.createdAt)),
    [store.progressStatements, project.id]
  );

  const visibleStatements = useMemo(() => {
    if (!searchQuery.trim()) return projectStatements;
    return projectStatements.filter((st) =>
      matchesPersianSearch(searchQuery, [
        'صورت وضعیت',
        st.statementNumber,
        st.statementType,
        st.status,
        st.projectCode,
        st.projectTitle,
        st.contractorName,
        st.contractOrOrderNumber,
        st.ceoOrderNumber,
        st.budgetCode,
        st.fiscalYear,
        st.fundingSource,
        st.workPeriodLabel,
        st.technicalReviewResult,
        st.receivedDocuments,
        st.documentReviewNotes,
        st.supervisorReport,
        st.quantityVerification,
        st.discrepanciesAndDefects,
        st.expertOpinion,
        st.deductionsNotes,
        st.otherDeductionsNotes,
        indexableDateText(st.receiptDate),
        indexableDateText(st.contractDate),
        indexableDateText(st.workPeriodFrom),
        indexableDateText(st.workPeriodTo),
        indexableAmountText(st.currentStatementAmount),
        indexableAmountText(st.cumulativeAmount),
        indexableAmountText(st.netPayableAmount),
        ...(st.workflowStages ?? []).map(
          (w) => `${w.title} ${w.responsibleName} ${w.responsibleRole ?? ''} ${w.notes} ${w.holdOrReturnReason ?? ''} ${w.status}`
        ),
        ...(st.signatures ?? []).map(
          (sig) => `${sig.snapshotFullName} ${sig.snapshotRoleTitle} ${sig.comment}`
        ),
      ])
    );
  }, [projectStatements, searchQuery]);

  const projectLedger = useMemo(
    () =>
      calculateProjectFinancialLedger(
        project,
        projectBudget,
        projectStatements,
        projectPayments,
        projectEvents
      ),
    [project, projectBudget, projectStatements, projectPayments, projectEvents]
  );

  const openCreateModal = useCallback(() => {
    const draft = createNewStatementDraft(
      project,
      projectStatements,
      store.settings.deviceId,
      projectBudget
    );
    setModalState({ statement: draft, isNew: true });
  }, [project, projectBudget, projectStatements, store.settings.deviceId]);

  const lastHandledAutoOpenKeyRef = React.useRef(0);

  useEffect(() => {
    if (autoOpenCreateKey > 0 && autoOpenCreateKey !== lastHandledAutoOpenKeyRef.current) {
      lastHandledAutoOpenKeyRef.current = autoOpenCreateKey;
      openCreateModal();
    }
  }, [autoOpenCreateKey, openCreateModal]);

  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const handlePdf = async (st: ProgressStatement) => {
    setExportFeedback(null);
    try {
      const outcome = await exportOfficialStatementPdfFile(
        st,
        `صورت-وضعیت-${project.code}-${st.statementNumber}`,
        store.settings.statementDefaults
      );
      if (!outcome.ok && !outcome.cancelled) {
        setExportFeedback(outcome.error || 'خروجی PDF صورت‌وضعیت ذخیره نشد.');
      }
    } catch (err) {
      setExportFeedback(err instanceof Error ? err.message : 'خطا در تولید خروجی PDF صورت‌وضعیت.');
    }
  };

  const handlePrint = async (st: ProgressStatement) => {
    setExportFeedback(null);
    const outcome = await printOfficialStatementPdf(
      st,
      store.settings.statementDefaults,
      `صورت-وضعیت-${project.code}-${st.statementNumber}`
    );
    if (outcome && !outcome.ok && !outcome.cancelled) {
      setExportFeedback(outcome.error || 'چاپ مستقیم ناموفق بود؛ از دکمه «خروجی PDF» استفاده کنید.');
    }
  };

  const handleWord = async (st: ProgressStatement) => {
    setExportFeedback(null);
    const outcome = await exportOfficialStatementWordDocx(
      st,
      `صورت-وضعیت-${project.code}-${st.statementNumber}`,
      store.settings.statementDefaults
    );
    if (!outcome.ok && !outcome.cancelled) {
      setExportFeedback(outcome.error || 'خروجی Word صورت‌وضعیت ذخیره نشد.');
    }
  };

  const handleExcel = async (st: ProgressStatement) => {
    setExportFeedback(null);
    const payload = buildOfficialStatementExportPayload(
      st,
      store.settings.letterhead,
      store.settings.statementDefaults
    );
    const outcome = await exportToExcelXlsx(payload, `صورت-وضعیت-${project.code}-${st.statementNumber}`);
    if (!outcome.ok && !outcome.cancelled) {
      setExportFeedback(outcome.error || 'خروجی Excel صورت‌وضعیت ذخیره نشد.');
    }
  };

  return (
    <div className="rounded-xl border border-[#D4CEBF] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] pb-3.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
            <ClipboardCheck className="h-4 w-4 text-[#243B5A]" />
            <span>رسیدگی به صورت‌وضعیت ـ مدیریت اداره گلزار شهدا</span>
          </div>
          <p className="text-[11px] text-[#5B6573]">
            ثبت، محاسبه مالی، کنترل فنی مدارک، فرم ۸بخشی رسمی و گردش ارجاع مستقل صورت‌وضعیت‌های این پروژه
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>تهیه صورت‌وضعیت</span>
        </button>
      </div>

      {exportFeedback && (
        <div role="alert" className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]">
          {exportFeedback}
        </div>
      )}

      {/* Unified Project Statements Financial Ledger Summary */}
      {projectStatements.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs tabular-nums">
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] p-2.5">
            <div className="text-[11px] text-[#788290]">صورت‌وضعیت‌های ثبت‌شده</div>
            <div className="mt-0.5 font-bold text-[#1D3250]">
              {toPersianDigits(projectLedger.submittedCount)} فقره ({formatAmount(projectLedger.submittedNetTotal)} ریال)
            </div>
          </div>
          <div className="rounded-lg border border-[#C6D5C4] bg-[#E7ECE6] p-2.5">
            <div className="text-[11px] text-[#2D6A4F]">تأییدشده قابل پرداخت vs در انتظار</div>
            <div className="mt-0.5 font-bold text-[#1E4D38]">
              {formatAmount(projectLedger.approvedPayableTotal)} ریال
            </div>
            <div className="text-[10px] text-[#785616]">
              در انتظار / دارای نقص: {formatAmount(projectLedger.unapprovedSubmittedAmount)} ریال
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] p-2.5">
            <div className="text-[11px] text-[#788290]">پرداخت قطعی با سند (ریال)</div>
            <div className="mt-0.5 font-bold text-[#243B5A]">
              {formatAmount(projectLedger.confirmedPaidTotal)}
            </div>
          </div>
          <div className="rounded-lg border border-[#D4B46A] bg-[#FDF6E3] p-2.5">
            <div className="text-[11px] text-[#785616]">مانده طلب قطعی پیمانکار (ریال)</div>
            <div className="mt-0.5 font-bold text-[#785616]">
              {formatAmount(projectLedger.confirmedContractorPayableBalance)}
            </div>
          </div>
        </div>
      )}

      {/* Statements List */}
      {visibleStatements.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#D4CEBF] bg-[#FAF8F3] p-5 text-center text-xs text-[#788290]">
          {searchQuery.trim()
            ? `صورت‌وضعیتی مطابق با عبارت «${searchQuery}» یافت نشد.`
            : 'هنوز صورت‌وضعیتی در این پرونده ثبت نشده است. با دکمه «تهیه صورت‌وضعیت» اولین فرم رسیدگی را ایجاد کنید.'}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#E2DDD0]">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-[11px] text-[#5B6268]">
                <th className="px-3 py-2.5 font-medium">شماره / نوع</th>
                <th className="px-3 py-2.5 font-medium">تاریخ دریافت / دوره</th>
                <th className="px-3 py-2.5 font-medium">مبلغ فعلی / تجمعی (ریال)</th>
                <th className="px-3 py-2.5 font-medium">خالص قابل پرداخت / مانده</th>
                <th className="px-3 py-2.5 font-medium">نظر فنی و وضعیت</th>
                <th className="px-3 py-2.5 font-medium">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE7DA]">
              {visibleStatements.map((st) => {
                const calc = calculateStatementFinancials(st);
                const stLedger = calculateStatementLedger(st, projectPayments);
                const badgeCls =
                  STATUS_BADGE_CLASS[st.status] ??
                  'border-[#D7D2C6] bg-[#FAF8F3] text-[#263448]';
                return (
                  <tr key={st.id} className="hover:bg-[#FAF8F3]">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-bold text-[#1D3250] tabular-nums">
                        شماره {toPersianDigits(st.statementNumber)}
                      </div>
                      <div className="text-[11px] text-[#5B6573]">{st.statementType}</div>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                      <div className="text-[#263448]">{formatJalaliDate(st.receiptDate)}</div>
                      <div className="text-[11px] text-[#788290]">
                        {st.workPeriodLabel ||
                          (st.workPeriodFrom || st.workPeriodTo
                            ? `${formatJalaliDate(st.workPeriodFrom)} تا ${formatJalaliDate(st.workPeriodTo)}`
                            : '—')}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                      <div className="font-medium text-[#243B5A]">
                        {formatAmount(st.currentStatementAmount)}
                      </div>
                      <div className="text-[11px] text-[#788290]">
                        تجمعی: {formatAmount(calc.cumulativeAmount)}
                      </div>
                      {calc.exceedsCeiling && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-[#B43E3E]">
                          <AlertTriangle className="h-3 w-3" />
                          <span>عبور از سقف مجاز</span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                      <div className="font-bold text-[#2D6A4F]">{formatRial(calc.netPayableAmount)}</div>
                      <div className="text-[11px] text-[#5B6573]">
                        پرداخت قطعی: {formatAmount(stLedger.confirmedPaidAmount)}
                        {stLedger.isApprovedPayable
                          ? ` · مانده: ${formatAmount(stLedger.remainingPayableAmount)}`
                          : ' (در انتظار تأیید)'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap space-y-1">
                      <span
                        className={`inline-block rounded border px-2 py-0.5 text-[11px] font-medium ${badgeCls}`}
                      >
                        {st.status}
                      </span>
                      <div className="text-[10px] text-[#5B6573]">
                        فنی: {st.technicalReviewResult}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setModalState({ statement: st, isNew: false })}
                          className="inline-flex h-7 items-center gap-1 rounded border border-[#243B5A] bg-[#FFFFFF] px-2 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                          title="مشاهده و ویرایش صورت‌وضعیت"
                        >
                          <Edit2 className="h-3 w-3" />
                          <span>رسیدگی</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePdf(st)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#243B5A] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                          title="خروجی PDF رسمی"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePrint(st)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                          title="چاپ"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleWord(st)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                          title="خروجی Word"
                        >
                          <FileText className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExcel(st)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] text-[#3D6B59] hover:bg-[#E7ECE6] cursor-pointer"
                          title="خروجی Excel"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(st)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] text-[#5B6573] hover:border-[#B43E3E] hover:text-[#B43E3E] cursor-pointer"
                          title="حذف صورت‌وضعیت"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modalState && (
        <ProgressStatementModal
          project={project}
          initial={modalState.statement}
          isNew={modalState.isNew}
          store={store}
          onClose={() => setModalState(null)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="حذف صورت‌وضعیت"
        message={`آیا از حذف صورت‌وضعیت شماره «${deleting ? toPersianDigits(deleting.statementNumber) : ''}» (${deleting?.statementType ?? ''}) اطمینان دارید؟`}
        confirmLabel="حذف صورت‌وضعیت"
        danger
        requireAcknowledge
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) {
            await runWithConfirmBypass(() => store.deleteProgressStatement(deleting));
            setDeleting(null);
          }
        }}
      />
    </div>
  );
};
