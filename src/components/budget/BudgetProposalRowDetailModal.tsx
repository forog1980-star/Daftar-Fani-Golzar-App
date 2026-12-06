import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  ClipboardList,
  Edit2,
  Eye,
  FileDown,
  FileText,
  Printer,
  Trash2,
} from 'lucide-react';
import {
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  formatPercent,
  sanitizeNumericInputString,
  toPersianDigits,
} from '../../utils/format';
import {
  OrgBudgetCostAnalysis,
  OrgBudgetOperationalPlan,
  OrgBudgetProposalRow,
  OrgBudgetProposalSheet,
  parseProposalRowBudgetMillionRial,
  summarizeCostAnalysis,
  summarizeOperationalPlan,
  summarizeOrgBudgetProposalSheet,
} from '../../utils/orgBudgetForms';
import {
  buildSingleProposalRowPrintHtml,
  DEFAULT_SINGLE_ROW_EXPORT_OPTIONS,
  exportSingleProposalRowPdf,
  printSingleProposalRow,
  SingleProposalRowExportOptions,
} from '../../utils/orgBudgetProposalReportExporter';
import { FloatingWindow } from '../layout/FloatingWindow';
import { ProposalCostAnalysisPanel } from './ProposalCostAnalysisPanel';
import { ProposalOperationalPlanPanel } from './ProposalOperationalPlanPanel';

export type ProposalRowDetailTab = 'base' | 'operational' | 'cost';

interface BudgetProposalRowDetailModalProps {
  sheet: OrgBudgetProposalSheet;
  row: OrgBudgetProposalRow;
  rowIndex: number;
  initialTab?: ProposalRowDetailTab;
  onClose: () => void;
  onEdit: (row: OrgBudgetProposalRow) => void;
  onDelete: (row: OrgBudgetProposalRow) => void;
  onUpdateRow: (
    updatedRow: OrgBudgetProposalRow,
    successMessage?: string
  ) => Promise<void> | void;
  onFeedback?: (msg: { type: 'ok' | 'err'; text: string }) => void;
}

export const BudgetProposalRowDetailModal: React.FC<BudgetProposalRowDetailModalProps> = ({
  sheet,
  row,
  rowIndex,
  initialTab = 'base',
  onClose,
  onEdit,
  onDelete,
  onUpdateRow,
  onFeedback,
}) => {
  const [activeTab, setActiveTab] = useState<ProposalRowDetailTab>(initialTab);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [printSections, setPrintSections] = useState<SingleProposalRowExportOptions>(
    DEFAULT_SINGLE_ROW_EXPORT_OPTIONS
  );
  const [opDirty, setOpDirty] = useState(false);
  const [costDirty, setCostDirty] = useState(false);
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);
  const [localNotice, setLocalNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    setPreviewOpen(false);
    setLocalNotice(null);
  }, [row.id, initialTab]);

  const budgetMetrics = useMemo(() => {
    const cleanVal = sanitizeNumericInputString(row.estimatedBudgetMillionRial, {
      allowDecimal: true,
    });
    const numVal = parseProposalRowBudgetMillionRial(row.estimatedBudgetMillionRial);
    const formattedVal = cleanVal
      ? `${formatGroupedNumericString(cleanVal)} میلیون ریال`
      : 'ثبت‌نشده';
    const tomanWords = numVal > 0 ? formatCurrencyWordsHelper(numVal, 'میلیون ریال') : '';
    const sheetSummary = summarizeOrgBudgetProposalSheet(sheet);
    const sharePercent =
      sheetSummary.totalMillionRial > 0 && numVal > 0
        ? Number(((numVal / sheetSummary.totalMillionRial) * 100).toFixed(1))
        : 0;
    return { numVal, formattedVal, tomanWords, sharePercent };
  }, [row.estimatedBudgetMillionRial, sheet]);

  const opSummary = useMemo(
    () => summarizeOperationalPlan(row.operationalPlan),
    [row.operationalPlan]
  );

  const costSummary = useMemo(
    () => summarizeCostAnalysis(row.costAnalysis, row.estimatedBudgetMillionRial),
    [row.costAnalysis, row.estimatedBudgetMillionRial]
  );

  const continuityText =
    row.continuous && row.nonContinuous
      ? 'مستمر و غیرمستمر'
      : row.continuous
        ? 'مستمر'
        : row.nonContinuous
          ? 'غیرمستمر'
          : 'مشخص‌نشده';

  const hasAnyPrintSection =
    printSections.includeBaseInfo ||
    printSections.includeOperationalPlan ||
    printSections.includeCostAnalysis;

  const printPreviewHtml = useMemo(
    () =>
      previewOpen && hasAnyPrintSection
        ? buildSingleProposalRowPrintHtml(sheet, row, rowIndex, printSections)
        : '',
    [previewOpen, hasAnyPrintSection, sheet, row, rowIndex, printSections]
  );

  const emitNotice = (notice: { type: 'ok' | 'err'; text: string }) => {
    setLocalNotice(notice);
    onFeedback?.(notice);
  };

  const handlePrintCode = async () => {
    if (!hasAnyPrintSection) {
      setLocalNotice({
        type: 'err',
        text: 'لطفاً حداقل یک بخش را برای چاپ انتخاب کنید.',
      });
      return;
    }
    setBusy('print');
    setLocalNotice(null);
    try {
      const outcome = await printSingleProposalRow(sheet, row, rowIndex, printSections);
      if (outcome && !outcome.ok && !outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'چاپ مستقیم ناموفق بود؛ از دکمه «خروجی PDF» استفاده کنید.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در اجرای چاپ اختصاصی کد پروژه.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (!hasAnyPrintSection) {
      setLocalNotice({
        type: 'err',
        text: 'لطفاً حداقل یک بخش را برای خروجی PDF انتخاب کنید.',
      });
      return;
    }
    setBusy('pdf');
    setLocalNotice(null);
    try {
      const outcome = await exportSingleProposalRowPdf(
        sheet,
        row,
        rowIndex,
        undefined,
        printSections
      );
      if (outcome.ok) {
        emitNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل PDF اختصاصی کد پروژه ذخیره شد: ${outcome.savedPath}`
              : `فایل PDF اختصاصی کد پروژه (${outcome.filename}) با موفقیت بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'تولید فایل PDF اختصاصی کد پروژه ناموفق بود.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در تولید فایل PDF اختصاصی.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSaveOperationalPlan = async (nextPlan: OrgBudgetOperationalPlan | undefined) => {
    const updatedRow: OrgBudgetProposalRow = {
      ...row,
      operationalPlan: nextPlan,
    };
    await onUpdateRow(updatedRow, 'برنامه عملیاتی و اصول اجرایی کد بودجه با موفقیت ذخیره شد.');
    setLocalNotice({
      type: 'ok',
      text: 'برنامه عملیاتی و اصول اجرایی این کد بودجه در سامانه ذخیره شد.',
    });
  };

  const handleSaveCostAnalysis = async (
    nextAnalysis: OrgBudgetCostAnalysis | undefined,
    syncEstimatedBudgetMillionRial?: string
  ) => {
    const updatedRow: OrgBudgetProposalRow = {
      ...row,
      costAnalysis: nextAnalysis,
      ...(syncEstimatedBudgetMillionRial !== undefined
        ? { estimatedBudgetMillionRial: syncEstimatedBudgetMillionRial }
        : {}),
    };
    const msg =
      syncEstimatedBudgetMillionRial !== undefined
        ? 'آنالیز هزینه‌ای و تاریخی ذخیره و جمع آنالیز به برآورد بودجه کد منتقل شد.'
        : 'آنالیز هزینه‌ای و تاریخی کد بودجه با موفقیت ذخیره شد.';
    await onUpdateRow(updatedRow, msg);
    setLocalNotice({ type: 'ok', text: msg });
  };

  const modalTitle = row.prevCode.trim()
    ? `پرونده کامل کد بودجه ${toPersianDigits(row.prevCode.trim())}`
    : `پرونده کامل ردیف ${toPersianDigits(rowIndex + 1)} بودجه پیشنهادی`;

  const modalWidth = previewOpen ? 1040 : activeTab === 'base' ? 920 : 1080;

  return (
    <FloatingWindow title={modalTitle} onClose={onClose} width={modalWidth}>
      <div className="space-y-3.5 text-xs">
        {/* Clean Top Action Bar (Title + Print/PDF Controls) */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFECE4] pb-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5B6573] tabular-nums">
              <span className="font-semibold text-[#243B5A]">
                ردیف {toPersianDigits(rowIndex + 1)}
              </span>
              <span aria-hidden="true">·</span>
              <span>سال مالی {toPersianDigits(sheet.fiscalYear || '—')}</span>
              <span aria-hidden="true">·</span>
              <span>
                کد سال قبل: {row.prevCode.trim() ? toPersianDigits(row.prevCode.trim()) : 'ثبت‌نشده'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{row.department || 'معاونت/اداره متولی ثبت نشده'}</span>
            </div>
            <h3 className="text-base font-bold text-[#1D3250] leading-6">
              {row.proposedTitle || row.prevProjectTitle || 'عنوان پیشنهادی ثبت نشده'}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!hasAnyPrintSection}
              onClick={() => setPreviewOpen((prev) => !prev)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] transition-colors hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5 shrink-0" />
              <span>{previewOpen ? 'بازگشت به پرونده' : 'پیش‌نمایش چاپ'}</span>
            </button>

            <button
              type="button"
              disabled={busy !== null || !hasAnyPrintSection}
              onClick={() => void handlePrintCode()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#354F73] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span>{busy === 'print' ? 'در حال چاپ...' : 'پرینت این کد'}</span>
            </button>

            <button
              type="button"
              disabled={busy !== null || !hasAnyPrintSection}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#2E524E] transition-colors hover:bg-[#EEF4F0] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5 shrink-0" />
              <span>{busy === 'pdf' ? 'در حال ساخت PDF...' : 'خروجی PDF'}</span>
            </button>
          </div>
        </div>

        {/* Selectable Sections for Single-Code Print / PDF */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EAE5DA] bg-[#FAF8F3] px-3 py-2 text-[11px] text-[#5B6573]">
          <span className="font-medium text-[#243B5A]">بخش‌های مشمول چاپ و PDF این کد:</span>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={printSections.includeBaseInfo}
                onChange={(e) =>
                  setPrintSections((prev) => ({ ...prev, includeBaseInfo: e.target.checked }))
                }
                className="h-3.5 w-3.5 accent-[#243B5A]"
              />
              <span className="text-[#1D3250]">اطلاعات پایه</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={printSections.includeOperationalPlan}
                onChange={(e) =>
                  setPrintSections((prev) => ({
                    ...prev,
                    includeOperationalPlan: e.target.checked,
                  }))
                }
                className="h-3.5 w-3.5 accent-[#2E524E]"
              />
              <span className="text-[#1D3250]">
                برنامه عملیاتی
                {opSummary.stepCount > 0 && ` (${toPersianDigits(opSummary.stepCount)} گام)`}
              </span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={printSections.includeCostAnalysis}
                onChange={(e) =>
                  setPrintSections((prev) => ({
                    ...prev,
                    includeCostAnalysis: e.target.checked,
                  }))
                }
                className="h-3.5 w-3.5 accent-[#785616]"
              />
              <span className="text-[#1D3250]">
                آنالیز هزینه‌ای و تاریخی
                {costSummary.itemCount + costSummary.historicalCount > 0 &&
                  ` (${toPersianDigits(costSummary.itemCount)} قلم)`}
              </span>
            </label>
          </div>
        </div>

        {/* 3 Independent Dossier Tabs */}
        {!previewOpen && (
          <nav
            aria-label="بخش‌های پرونده کد بودجه"
            className="flex flex-wrap items-center gap-1.5 border-b border-[#E2DDD0] pb-2.5"
          >
            <button
              type="button"
              onClick={() => setActiveTab('base')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'base'
                  ? 'border-[#243B5A] bg-[#243B5A] text-[#FFFFFF]'
                  : 'border-[#DDD7C9] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#EAEFF5]'
              }`}
            >
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span>۱. اطلاعات پایه کد</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('operational')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'operational'
                  ? 'border-[#2E524E] bg-[#2E524E] text-[#FFFFFF]'
                  : 'border-[#DDD7C9] bg-[#FAF8F3] text-[#2E524E] hover:bg-[#E7F0EC]'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5 shrink-0" />
              <span>۲. برنامه عملیاتی و اصول اجرایی</span>
              {opSummary.stepCount > 0 && (
                <span
                  className={`text-[10.5px] tabular-nums ${
                    activeTab === 'operational' ? 'text-[#DCE9E4]' : 'text-[#5B6573]'
                  }`}
                >
                  ({toPersianDigits(opSummary.stepCount)} گام)
                </span>
              )}
              {opDirty && (
                <span
                  className={`text-[11px] font-bold ${
                    activeTab === 'operational' ? 'text-[#FDE68A]' : 'text-[#B38834]'
                  }`}
                  title="دارای تغییرات ذخیره‌نشده"
                >
                  *
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('cost')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'cost'
                  ? 'border-[#785616] bg-[#785616] text-[#FFFFFF]'
                  : 'border-[#DDD7C9] bg-[#FAF8F3] text-[#785616] hover:bg-[#F7EEDB]'
              }`}
            >
              <Calculator className="h-3.5 w-3.5 shrink-0" />
              <span>۳. آنالیز هزینه‌ای و تاریخی</span>
              {(costSummary.itemCount > 0 || costSummary.historicalCount > 0) && (
                <span
                  className={`text-[10.5px] tabular-nums ${
                    activeTab === 'cost' ? 'text-[#F5E4C3]' : 'text-[#5B6573]'
                  }`}
                >
                  ({toPersianDigits(costSummary.itemCount)} قلم
                  {costSummary.historicalCount > 0
                    ? ` / ${toPersianDigits(costSummary.historicalCount)} سال`
                    : ''}
                  )
                </span>
              )}
              {costDirty && (
                <span
                  className={`text-[11px] font-bold ${
                    activeTab === 'cost' ? 'text-[#FDE68A]' : 'text-[#B38834]'
                  }`}
                  title="دارای تغییرات ذخیره‌نشده"
                >
                  *
                </span>
              )}
            </button>
          </nav>
        )}

        {localNotice && (
          <div
            role={localNotice.type === 'err' ? 'alert' : 'status'}
            className={`rounded-lg border px-3 py-2 text-xs ${
              localNotice.type === 'err'
                ? 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
                : 'border-[#C6D5C4] bg-[#E7ECE6] text-[#1E4D38]'
            }`}
          >
            {localNotice.text}
          </div>
        )}

        {previewOpen ? (
          <iframe
            title="پیش‌نمایش چاپ اختصاصی کد پروژه"
            srcDoc={printPreviewHtml}
            className="h-[64vh] w-full rounded-xl border border-[#D4CEBF] bg-[#FFFFFF]"
          />
        ) : activeTab === 'operational' ? (
          <ProposalOperationalPlanPanel
            row={row}
            onSavePlan={handleSaveOperationalPlan}
            onDirtyChange={setOpDirty}
          />
        ) : activeTab === 'cost' ? (
          <ProposalCostAnalysisPanel
            row={row}
            sheetFiscalYear={sheet.fiscalYear}
            onSaveAnalysis={handleSaveCostAnalysis}
            onDirtyChange={setCostDirty}
          />
        ) : (
          <div className="space-y-4">
            {/* Financial Summary Strip (Flat, Hairline-Divided) */}
            <div className="grid grid-cols-1 divide-y divide-[#E8D9B0] overflow-hidden rounded-xl border border-[#D4B46A] bg-[#FDF8EA] sm:grid-cols-3 sm:divide-y-0 sm:divide-x sm:divide-x-reverse">
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-[#785616]">برآورد بودجه سال جدید</div>
                <div className="mt-1 text-sm font-bold tabular-nums text-[#1D3250]">
                  {budgetMetrics.formattedVal}
                </div>
                {budgetMetrics.tomanWords && (
                  <div className="mt-0.5 text-[11px] font-semibold text-[#2D6A4F]">
                    {budgetMetrics.tomanWords}
                  </div>
                )}
              </div>

              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-[#785616]">سهم از کل بودجه فرم</div>
                <div className="mt-1 text-sm font-bold tabular-nums text-[#243B5A]">
                  {budgetMetrics.numVal > 0 ? formatPercent(budgetMetrics.sharePercent) : '—'}
                </div>
                <div className="mt-0.5 text-[11px] text-[#5B6573] tabular-nums">
                  کد سال قبل: {row.prevCode.trim() ? toPersianDigits(row.prevCode.trim()) : 'ثبت‌نشده'}
                </div>
              </div>

              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-[#785616]">وضعیت استمرار</div>
                <div className="mt-1 text-sm font-bold text-[#1D3250]">{continuityText}</div>
                <div className="mt-0.5 text-[11px] text-[#5B6573]">
                  {row.continuous ? '✓ مستمر' : '□ مستمر'} ·{' '}
                  {row.nonContinuous ? '✓ غیرمستمر' : '□ غیرمستمر'}
                </div>
              </div>
            </div>

            {/* Section 1: Previous Year History */}
            <section className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
              <div className="border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-2.5 text-xs font-bold text-[#435B52]">
                ۱. سوابق سال قبل
              </div>
              <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
                <div>
                  <div className="text-[11px] text-[#788290]">پروژه / اقدام سال قبل</div>
                  <p className="mt-1 text-xs font-medium text-[#1D3250]">
                    {row.prevProjectTitle || '—'}
                  </p>
                </div>
                <div>
                  <div className="text-[11px] text-[#788290]">کد سال قبل</div>
                  <p className="mt-1 text-xs font-semibold tabular-nums text-[#1D3250]">
                    {row.prevCode.trim() ? toPersianDigits(row.prevCode.trim()) : '—'}
                  </p>
                </div>
                <div className="sm:col-span-2 border-t border-[#F2EFE8] pt-2.5">
                  <div className="text-[11px] text-[#788290]">شرح سال قبل</div>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-6 text-[#263448]">
                    {row.prevDescription || '—'}
                  </p>
                </div>
              </div>
            </section>

            {/* Section 2: New Year Proposal & Priorities */}
            <section className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
              <div className="border-b border-[#EFECE4] bg-[#F5F8F5] px-4 py-2.5 text-xs font-bold text-[#2E524E]">
                ۲. پیشنهاد سال جدید و اولویت‌ها
              </div>
              <div className="space-y-3 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] text-[#788290]">عنوان پیشنهادی پروژه / اقدام</div>
                    <p className="mt-1 text-xs font-semibold text-[#1D3250]">
                      {row.proposedTitle || '—'}
                    </p>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#788290]">معاونت / اداره متولی</div>
                    <p className="mt-1 text-xs font-medium text-[#1D3250]">
                      {row.department || '—'}
                    </p>
                  </div>
                </div>

                <div className="border-t border-[#F2EFE8] pt-2.5">
                  <div className="text-[11px] text-[#788290]">شرح جزئیات سال جدید</div>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-6 text-[#263448]">
                    {row.proposedDetails || '—'}
                  </p>
                </div>

                <div className="grid grid-cols-3 divide-x divide-x-reverse divide-[#EFECE4] rounded-lg border border-[#E6E1D6] bg-[#FAF8F3]">
                  <div className="p-2.5 text-center">
                    <div className="text-[10.5px] text-[#788290]">اولویت ۱</div>
                    <div className="mt-1 text-xs font-bold tabular-nums text-[#1D3250]">
                      {row.priority1 ? toPersianDigits(row.priority1) : '—'}
                    </div>
                  </div>
                  <div className="p-2.5 text-center">
                    <div className="text-[10.5px] text-[#788290]">اولویت ۲</div>
                    <div className="mt-1 text-xs font-bold tabular-nums text-[#1D3250]">
                      {row.priority2 ? toPersianDigits(row.priority2) : '—'}
                    </div>
                  </div>
                  <div className="p-2.5 text-center">
                    <div className="text-[10.5px] text-[#788290]">اولویت ۳</div>
                    <div className="mt-1 text-xs font-bold tabular-nums text-[#1D3250]">
                      {row.priority3 ? toPersianDigits(row.priority3) : '—'}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 3: Measurement Units & Volumes */}
            <section className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
              <div className="border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-2.5 text-xs font-bold text-[#435B52]">
                ۳. واحد و مقدار سنجش
              </div>
              <div className="grid grid-cols-2 divide-y divide-[#EFECE4] sm:grid-cols-4 sm:divide-y-0 sm:divide-x sm:divide-x-reverse">
                <div className="p-3.5 text-center">
                  <div className="text-[10.5px] text-[#788290]">واحد سنجش سال قبل</div>
                  <div className="mt-1 text-xs font-semibold text-[#1D3250]">
                    {row.prevUnit || '—'}
                  </div>
                </div>
                <div className="p-3.5 text-center">
                  <div className="text-[10.5px] text-[#788290]">مقدار / حجم سال قبل</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-[#1D3250]">
                    {row.prevVolume ? toPersianDigits(row.prevVolume) : '—'}
                  </div>
                </div>
                <div className="p-3.5 text-center">
                  <div className="text-[10.5px] text-[#788290]">واحد سنجش سال جدید</div>
                  <div className="mt-1 text-xs font-semibold text-[#1D3250]">
                    {row.newUnit || '—'}
                  </div>
                </div>
                <div className="p-3.5 text-center">
                  <div className="text-[10.5px] text-[#788290]">مقدار / حجم سال جدید</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-[#1D3250]">
                    {row.newVolume ? toPersianDigits(row.newVolume) : '—'}
                  </div>
                </div>
              </div>
            </section>

            {/* Section 4: Seasonal Distribution */}
            <section className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
              <div className="border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-2.5 text-xs font-bold text-[#435B52]">
                ۴. توزیع فصلی بودجه
              </div>
              <div className="grid grid-cols-2 divide-y divide-[#EFECE4] sm:grid-cols-4 sm:divide-y-0 sm:divide-x sm:divide-x-reverse">
                <div className="p-3.5 text-center">
                  <div className="text-[10.5px] text-[#788290]">سهم بهار</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-[#1D3250]">
                    {row.springShare ? toPersianDigits(row.springShare) : '—'}
                  </div>
                </div>
                <div className="p-3.5 text-center">
                  <div className="text-[10.5px] text-[#788290]">سهم تابستان</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-[#1D3250]">
                    {row.summerShare ? toPersianDigits(row.summerShare) : '—'}
                  </div>
                </div>
                <div className="p-3.5 text-center">
                  <div className="text-[10.5px] text-[#788290]">سهم پاییز</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-[#1D3250]">
                    {row.autumnShare ? toPersianDigits(row.autumnShare) : '—'}
                  </div>
                </div>
                <div className="p-3.5 text-center">
                  <div className="text-[10.5px] text-[#788290]">سهم زمستان</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-[#1D3250]">
                    {row.winterShare ? toPersianDigits(row.winterShare) : '—'}
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* Footer Management Actions (Edit Base, Delete, Close) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DDD0] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(row);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3.5 text-xs font-medium text-[#243B5A] transition-colors hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <Edit2 className="h-3.5 w-3.5 shrink-0" />
              <span>ویرایش اطلاعات پایه این کد</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onDelete(row);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E6C5C5] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#9E3B3B] transition-colors hover:bg-[#FBF1F1] cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>حذف ردیف</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-4 text-xs font-medium text-[#5B6573] transition-colors hover:bg-[#FAF8F3] cursor-pointer whitespace-nowrap"
          >
            بستن پرونده
          </button>
        </div>
      </div>
    </FloatingWindow>
  );
};
