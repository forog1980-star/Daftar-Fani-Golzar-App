import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  Edit3,
  FileSpreadsheet,
  Receipt,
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
import { formatJalaliDate, formatRial, toPersianDigits } from '../../../../utils/format';
import { ProjectCostControlLedger } from '../../types';
import { ProjectExpensesRegister } from '../ProjectExpensesRegister';
import { ProjectStatementsWorkspace } from '../ProjectStatementsWorkspace';
import { DossierFinancialSummary } from './dossierCalculations';
import { WorkOrderWorkspace } from './WorkOrderWorkspace';

type FinanceSubView = 'overview' | 'expenses' | 'statements';

export interface FinancialDossierHomeProps {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  summary: DossierFinancialSummary;
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  legacyStatements: ProgressStatement[];
  letterhead: LetterheadConfig;
  statementDefaults?: StatementSignatoryDefaults;
  autoOpenStatementKey?: number;
  searchQuery?: string;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void>;
  onUploadExpenseAttachment: (file: File) => Promise<AttachmentRecord>;
  onPreviewAttachment: (att: AttachmentRecord) => void;
  onOpenDocumentsTab: (filter?: { workOrderId?: string; reportId?: string }) => void;
  onOpenLegacyTopics?: () => void;
}

export const FinancialDossierHome: React.FC<FinancialDossierHomeProps> = ({
  project,
  budget,
  ledger,
  summary,
  projectDocs,
  projectAttachments,
  legacyStatements,
  letterhead,
  statementDefaults,
  autoOpenStatementKey = 0,
  searchQuery = '',
  onSaveLedger,
  onUploadExpenseAttachment,
  onPreviewAttachment,
  onOpenDocumentsTab,
}) => {
  const [subView, setSubView] = useState<FinanceSubView>('overview');
  const [selectedWoId, setSelectedWoId] = useState<string | null>(null);
  const [focusReportId, setFocusReportId] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');

  const selectedWoSummary = useMemo(
    () => summary.workOrderSummaries.find((w) => w.workOrder.id === selectedWoId) ?? null,
    [summary.workOrderSummaries, selectedWoId]
  );

  const woById = useMemo(
    () => new Map(summary.workOrderSummaries.map((w) => [w.workOrder.id, w.workOrder])),
    [summary.workOrderSummaries]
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

  if (selectedWoSummary) {
    return (
      <WorkOrderWorkspace
        woSummary={selectedWoSummary}
        ledger={ledger}
        projectDocs={projectDocs}
        projectAttachments={projectAttachments}
        reportStatementRefs={summary.reportStatementRefs}
        initialFocusReportId={focusReportId}
        onClearFocusReport={() => setFocusReportId(null)}
        onBack={() => {
          setSelectedWoId(null);
          setFocusReportId(null);
        }}
        onSaveLedger={onSaveLedger}
        onPreviewAttachment={onPreviewAttachment}
        onOpenDocumentsTab={onOpenDocumentsTab}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Sub-navigation strictly inside «پرونده مالی» */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E0D5] pb-3">
        <button
          type="button"
          onClick={() => setSubView('overview')}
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
          onClick={() => setSubView('expenses')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subView === 'expenses'
              ? 'bg-[#243B5A] text-white'
              : 'border border-[#D4CEBF] bg-white text-[#243B5A] hover:bg-[#F5F3EE]'
          }`}
        >
          <Receipt className="h-3.5 w-3.5" />
          اسناد هزینه مستقل ({toPersianDigits(summary.independentExpenseDocsCount)})
        </button>
        <button
          type="button"
          onClick={() => setSubView('statements')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            subView === 'statements'
              ? 'bg-[#243B5A] text-white'
              : 'border border-[#D4CEBF] bg-white text-[#243B5A] hover:bg-[#F5F3EE]'
          }`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          صورت‌وضعیت‌ها — فرم فعلی ({toPersianDigits(summary.allActiveGeneratedStatementsCount)})
        </button>
      </div>

      {/* UNMODIFIED EXISTING STATEMENT FORM MOUNT */}
      {subView === 'statements' && (
        <ProjectStatementsWorkspace
          project={project}
          budget={budget}
          ledger={ledger}
          projectAttachments={projectAttachments}
          legacyStatements={legacyStatements}
          letterhead={letterhead}
          statementDefaults={statementDefaults}
          autoOpenCreateKey={autoOpenStatementKey}
          searchQuery={searchQuery}
          onSaveLedger={onSaveLedger}
          onNavigateToWorkOrders={() => setSubView('overview')}
        />
      )}

      {subView === 'expenses' && (
        <ProjectExpensesRegister
          project={project}
          budget={budget}
          ledger={ledger}
          projectAttachments={projectAttachments}
          globalSearchQuery={searchQuery}
          onSaveLedger={onSaveLedger}
          onUploadAttachment={onUploadExpenseAttachment}
          onPreviewAttachment={onPreviewAttachment}
          onOpenWorkOrderDetail={(woId) => {
            setSelectedWoId(woId);
            setSubView('overview');
          }}
        />
      )}

      {subView === 'overview' && (
        <div className="space-y-4">
          {/* 10 Authoritative Financial Dossier KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard
              label="مبلغ قرارداد و الحاقیه‌های معتبر"
              value={formatRial(summary.modifiedContractAmountRial)}
              sub={
                summary.contractAmendmentsRial !== 0
                  ? `پایه: ${formatRial(summary.contractBaseRial)} | الحاقیه: ${formatRial(summary.contractAmendmentsRial)}`
                  : 'بدون الحاقیه ریالی'
              }
            />
            <KpiCard
              label="دستورکارها (باز / پایان‌یافته)"
              value={`${toPersianDigits(summary.workOrdersCount)} دستورکار`}
              sub={`باز: ${toPersianDigits(summary.openWorkOrdersCount)} | پایان‌یافته: ${toPersianDigits(summary.closedWorkOrdersCount)}`}
            />
            <KpiCard
              label="اعلام‌های در انتظار رسیدگی"
              value={formatRial(summary.pendingDeclarationsAmountRial)}
              sub={`${toPersianDigits(summary.pendingDeclarationsCount)} اعلام در انتظار`}
              tone={summary.pendingDeclarationsCount > 0 ? 'warn' : 'default'}
            />
            <KpiCard
              label="مجموع کارکرد تأییدشده یکتا"
              value={formatRial(summary.approvedUniqueWorkAmountRial)}
              sub={`${toPersianDigits(summary.approvedUniqueWorkCount)} اعلام تأیید فنی`}
              tone="success"
            />
            <KpiCard
              label="اسناد هزینه مستقل"
              value={formatRial(summary.independentExpenseDocsAmountRial)}
              sub={`${toPersianDigits(summary.independentExpenseDocsCount)} سند مستقل`}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <KpiCard
              label="مجموع صورت‌وضعیت‌های صادرشده"
              value={formatRial(summary.issuedOrSentStatementsTotalRial)}
              sub={`${toPersianDigits(summary.issuedOrSentStatementsCount)} صورت‌وضعیت صادر/ارسال‌شده`}
              tone="accent"
            />
            <KpiCard
              label="مانده قابل محاسبه قرارداد"
              value={
                summary.calculableRemainingContractRial !== null
                  ? formatRial(summary.calculableRemainingContractRial)
                  : 'نامشخص؛ نیازمند بررسی'
              }
              sub={
                summary.hasAmbiguousOverlap
                  ? `بازه مصرف احتمالی: ${formatRial(summary.minPossibleConsumedRial)} تا ${formatRial(summary.maxPossibleConsumedRial)}`
                  : `مصرف قطعی محاسبه‌شده: ${formatRial(summary.confirmedBaseConsumedRial)}`
              }
              tone={summary.hasAmbiguousOverlap ? 'danger' : 'accent'}
            />
            <KpiCard
              label="هشدارها و مغایرت‌ها"
              value={`${toPersianDigits(summary.alerts.length)} مورد`}
              sub={
                summary.alerts.length > 0
                  ? 'جزئیات در کادر هشدار پایین نمایش داده شده است'
                  : 'مغایرت یا سند بلاتکلیفی شناسایی نشد'
              }
              tone={summary.alerts.some((a) => a.severity === 'danger') ? 'danger' : summary.alerts.length > 0 ? 'warn' : 'success'}
            />
          </div>

          {/* Alerts & Ambiguity Panel */}
          {summary.alerts.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-[#E6D3A7] bg-[#FDF8EC] p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#785616]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                هشدارهای مغایرت و اسناد نیازمند بررسی
              </div>
              <div className="space-y-1.5">
                {summary.alerts.map((al) => (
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
                    {al.workOrderId && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedWoId(al.workOrderId!);
                          setFocusReportId(al.reportId ?? null);
                        }}
                        className="shrink-0 rounded-md border border-current px-2 py-0.5 text-[11px] font-semibold cursor-pointer"
                      >
                        بررسی
                      </button>
                    )}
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
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#1D3250]">
                فهرست دستورکارها ({toPersianDigits(filteredWos.length)})
              </h4>
              <span className="text-[11px] text-[#64707D]">
                برای مشاهده و اصلاح اعلام‌ها، روی دستورکار کلیک کنید
              </span>
            </div>

            {filteredWos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D4CEBF] bg-[#FAF8F3] py-8 text-center text-xs text-[#64707D]">
                دستورکاری با این فیلتر یافت نشد.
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
                          <td className="py-2.5 font-semibold text-[#1D3250]">
                            {w.hasAmbiguousOverlap ? (
                              <span className="text-[#8A4A10]">نیازمند بررسی</span>
                            ) : (
                              formatRial(w.remainingAmountVsApproved)
                            )}
                          </td>
                          <td className="py-2.5 pl-2 text-left">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedWoId(w.workOrder.id);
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
                ویرایش هر اعلام مستقیماً با ثبت تاریخچه در دستورکار مرجع انجام می‌شود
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
                          setSelectedWoId(rep.workOrderId);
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
