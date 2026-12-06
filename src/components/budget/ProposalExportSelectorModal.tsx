import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Calculator,
  CheckSquare,
  ClipboardList,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  ListChecks,
  PieChart,
  Printer,
  Square,
  Table2,
} from 'lucide-react';
import { toPersianDigits } from '../../utils/format';
import {
  OrgBudgetProposalSheet,
  summarizeCostAnalysis,
  summarizeOperationalPlan,
  summarizeOrgBudgetProposalSheet,
} from '../../utils/orgBudgetForms';
import { exportSelectiveProposalWord } from '../../utils/orgBudgetProposalMultiFormatExporter';
import {
  buildSelectiveProposalPrintHtml,
  DEFAULT_PROPOSAL_EXPORT_SELECTION,
  exportSelectiveProposalPdf,
  hasAnyProposalExportSection,
  printSelectiveProposalReport,
  ProposalExportSelection,
} from '../../utils/orgBudgetProposalReportExporter';
import { FloatingWindow } from '../layout/FloatingWindow';

interface ProposalExportSelectorModalProps {
  sheet: OrgBudgetProposalSheet;
  onClose: () => void;
  onExportExcel?: () => Promise<void> | void;
  onFeedback?: (msg: { type: 'ok' | 'err'; text: string }) => void;
  initialMode?: 'select' | 'preview';
}

interface SectionOptionDef {
  key: keyof Pick<
    ProposalExportSelection,
    | 'includeSummaryKpis'
    | 'includeDonutChart'
    | 'includeCodeBreakdown'
    | 'includeBarChart'
    | 'includeProposalTable'
    | 'includeOperationalPlans'
    | 'includeCostAnalyses'
  >;
  title: string;
  description: string;
  icon: React.ReactNode;
}

export const ProposalExportSelectorModal: React.FC<ProposalExportSelectorModalProps> = ({
  sheet,
  onClose,
  onExportExcel,
  onFeedback,
  initialMode = 'select',
}) => {
  const [selection, setSelection] = useState<ProposalExportSelection>(
    DEFAULT_PROPOSAL_EXPORT_SELECTION
  );
  const [showPreview, setShowPreview] = useState(initialMode === 'preview');
  const [busyAction, setBusyAction] = useState<'pdf' | 'word' | 'print' | 'excel' | null>(null);
  const [localNotice, setLocalNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const summary = useMemo(() => summarizeOrgBudgetProposalSheet(sheet), [sheet]);

  const operationalPlanCount = useMemo(
    () => sheet.rows.filter((r) => summarizeOperationalPlan(r.operationalPlan).hasContent).length,
    [sheet.rows]
  );
  const costAnalysisCount = useMemo(
    () =>
      sheet.rows.filter((r) =>
        summarizeCostAnalysis(r.costAnalysis, r.estimatedBudgetMillionRial).hasContent
      ).length,
    [sheet.rows]
  );

  const anySelected = hasAnyProposalExportSection(selection);
  const anyVisualSelected = Boolean(
    selection.includeSummaryKpis ||
      selection.includeDonutChart ||
      selection.includeCodeBreakdown ||
      selection.includeBarChart
  );

  const selectedCount = [
    selection.includeSummaryKpis,
    selection.includeDonutChart,
    selection.includeCodeBreakdown,
    selection.includeBarChart,
    selection.includeProposalTable,
    Boolean(selection.includeOperationalPlans),
    Boolean(selection.includeCostAnalyses),
  ].filter(Boolean).length;

  const previewHtml = useMemo(() => {
    if (!showPreview || !anySelected) return '';
    return buildSelectiveProposalPrintHtml(sheet, selection);
  }, [sheet, selection, showPreview, anySelected]);

  const sectionOptions: SectionOptionDef[] = [
    {
      key: 'includeSummaryKpis',
      title: 'خلاصه آماری بالای صفحه',
      description: 'جمع کل بودجه پیشنهادی، تعداد ردیف‌ها و کدهای بودجه و بیشترین سهم بودجه',
      icon: <ListChecks className="h-4 w-4 text-[#243B5A]" />,
    },
    {
      key: 'includeDonutChart',
      title: 'نمودار دوناتی وضعیت بودجه',
      description: 'نمودار حلقه‌ای سهم هر کد بودجه همراه با جمع کل در مرکز نمودار',
      icon: <PieChart className="h-4 w-4 text-[#2E524E]" />,
    },
    {
      key: 'includeCodeBreakdown',
      title: 'وضعیت بودجه به تفکیک هر کد (خلاصه پروژه‌ها)',
      description: 'فهرست خلاصه کدها و پروژه‌ها به همراه مبلغ، معادل تومان و درصد سهم از کل',
      icon: <ListChecks className="h-4 w-4 text-[#785616]" />,
    },
    {
      key: 'includeBarChart',
      title: 'نمودار میله‌ای مقایسه کدهای بودجه',
      description: 'مقایسه افقی راست‌به‌چپ مبلغ و سهم کدهای بودجه با نوارهای رنگی',
      icon: <BarChart3 className="h-4 w-4 text-[#243B5A]" />,
    },
    {
      key: 'includeProposalTable',
      title: 'جدول رسمی ۲۰ ستونه ردیف‌های بودجه پیشنهادی',
      description: 'جدول افقی کامل همه ستون‌های پروژه‌های معرفی‌شده همراه با ملاحظات فرم',
      icon: <Table2 className="h-4 w-4 text-[#2E524E]" />,
    },
    {
      key: 'includeOperationalPlans',
      title: `پیوست برنامه‌های عملیاتی کدها (${toPersianDigits(operationalPlanCount)} کد دارای برنامه)`,
      description: 'اصول اجرایی، اهداف و جدول گام‌های زمان‌بندی‌شده شمسی برای کدهای دارای برنامه عملیاتی',
      icon: <ClipboardList className="h-4 w-4 text-[#2E524E]" />,
    },
    {
      key: 'includeCostAnalyses',
      title: `پیوست آنالیز هزینه‌ای و تاریخی کدها (${toPersianDigits(costAnalysisCount)} کد دارای آنالیز)`,
      description: 'جدول ریزهزینه‌ها، مبنای قیمت‌گذاری و سوابق تاریخی مقایسه سال‌های قبل کدهای دارای آنالیز',
      icon: <Calculator className="h-4 w-4 text-[#B38834]" />,
    },
  ];

  const toggleSection = (key: SectionOptionDef['key']) => {
    setLocalNotice(null);
    setSelection((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const applyPreset = (preset: 'summary_charts' | 'table_only' | 'full') => {
    setLocalNotice(null);
    if (preset === 'summary_charts') {
      setSelection((prev) => ({
        ...prev,
        includeSummaryKpis: true,
        includeDonutChart: true,
        includeCodeBreakdown: true,
        includeBarChart: true,
        includeProposalTable: false,
        includeOperationalPlans: false,
        includeCostAnalyses: false,
      }));
    } else if (preset === 'table_only') {
      setSelection((prev) => ({
        ...prev,
        includeSummaryKpis: false,
        includeDonutChart: false,
        includeCodeBreakdown: false,
        includeBarChart: false,
        includeProposalTable: true,
        includeOperationalPlans: false,
        includeCostAnalyses: false,
      }));
    } else {
      setSelection((prev) => ({
        ...prev,
        includeSummaryKpis: true,
        includeDonutChart: true,
        includeCodeBreakdown: true,
        includeBarChart: true,
        includeProposalTable: true,
        includeOperationalPlans: operationalPlanCount > 0,
        includeCostAnalyses: costAnalysisCount > 0,
      }));
    }
  };

  const emitNotice = (notice: { type: 'ok' | 'err'; text: string }) => {
    setLocalNotice(notice);
    onFeedback?.(notice);
  };

  const handleDownloadPdf = async () => {
    if (!anySelected) {
      setLocalNotice({ type: 'err', text: 'لطفاً حداقل یک بخش را برای خروجی PDF انتخاب کنید.' });
      return;
    }
    setBusyAction('pdf');
    setLocalNotice(null);
    try {
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready;
      }
      const outcome = await exportSelectiveProposalPdf(sheet, selection);
      if (outcome.ok) {
        emitNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل PDF باکیفیت تفکیکی با موفقیت ذخیره شد: ${outcome.savedPath}`
              : `فایل PDF باکیفیت (${outcome.filename}) مطابق بخش‌های انتخاب‌شده تولید و بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'تولید فایل PDF ناموفق بود.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در تولید فایل PDF.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadWord = async () => {
    if (!anySelected) {
      setLocalNotice({ type: 'err', text: 'لطفاً حداقل یک بخش را برای خروجی Word انتخاب کنید.' });
      return;
    }
    setBusyAction('word');
    setLocalNotice(null);
    try {
      const outcome = await exportSelectiveProposalWord(sheet, selection);
      if (outcome.ok) {
        emitNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل Word تفکیکی با موفقیت ذخیره شد: ${outcome.savedPath}`
              : `فایل Word (${outcome.filename}) مطابق بخش‌های انتخاب‌شده تولید و بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'تولید فایل Word ناموفق بود.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در تولید فایل Word.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrint = async () => {
    if (!anySelected) {
      setLocalNotice({ type: 'err', text: 'لطفاً حداقل یک بخش را برای چاپ انتخاب کنید.' });
      return;
    }
    setBusyAction('print');
    setLocalNotice(null);
    try {
      const outcome = await printSelectiveProposalReport(sheet, selection);
      if (outcome && !outcome.ok && !outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'چاپ مستقیم ناموفق بود؛ از دکمه «دانلود فایل PDF» استفاده کنید.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در اجرای چاپ مستقیم.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExcel = async () => {
    if (!onExportExcel) return;
    setBusyAction('excel');
    setLocalNotice(null);
    try {
      await onExportExcel();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <FloatingWindow
      title={`انتخاب بخش‌های خروجی و چاپ — ${sheet.sheetTitle}`}
      onClose={onClose}
      width={showPreview ? 1060 : 760}
    >
      <div className="space-y-4 text-xs">
        {/* Header Prompt + Quick Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
          <div>
            <p className="text-sm font-bold text-[#1D3250]">
              از کدام بخش‌ها می‌خواهید خروجی یا پرینت بگیرید؟
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6573] tabular-nums">
              سال مالی {toPersianDigits(sheet.fiscalYear || '—')} · {toPersianDigits(sheet.rows.length)} ردیف بودجه ·{' '}
              {toPersianDigits(selectedCount)} بخش انتخاب‌شده
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset('summary_charts')}
              className="rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 py-1.5 text-[11px] font-medium text-[#243B5A] transition-colors hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              فقط خلاصه و نمودارها
            </button>
            <button
              type="button"
              onClick={() => applyPreset('table_only')}
              className="rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 py-1.5 text-[11px] font-medium text-[#243B5A] transition-colors hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              فقط جدول ۲۰ ستونه
            </button>
            <button
              type="button"
              onClick={() => applyPreset('full')}
              className="rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 py-1.5 text-[11px] font-medium text-[#243B5A] transition-colors hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              همه بخش‌ها
            </button>
          </div>
        </div>

        {!showPreview ? (
          <>
            {/* Selectable Sections List (Clean Hairline Rows) */}
            <div className="divide-y divide-[#EFECE4] overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
              {sectionOptions.map((opt) => {
                const checked = selection[opt.key];
                return (
                  <label
                    key={opt.key}
                    className={`flex items-start gap-3 px-3.5 py-3 transition-colors cursor-pointer ${
                      checked ? 'bg-[#F5F8FB]' : 'bg-[#FFFFFF] hover:bg-[#FAF8F3]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSection(opt.key)}
                      className="sr-only"
                    />
                    <span className="mt-0.5 shrink-0 text-[#243B5A]">
                      {checked ? (
                        <CheckSquare className="h-4 w-4 text-[#243B5A]" />
                      ) : (
                        <Square className="h-4 w-4 text-[#A4ADB8]" />
                      )}
                    </span>
                    <span className="mt-0.5 shrink-0">{opt.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#1D3250]">{opt.title}</div>
                      <div className="mt-0.5 text-[11px] text-[#5B6573]">{opt.description}</div>
                    </div>
                  </label>
                );
              })}
            </div>

            {/* Visual Scale & Grouping Options (relevant when any chart/summary section is selected) */}
            {anyVisualSelected && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-[#5B6573]">واحد نمایش مبالغ:</span>
                  <div className="inline-flex items-center gap-1 rounded-lg border border-[#D9D3C5] bg-[#FFFFFF] p-0.5 text-[11px]">
                    {(
                      [
                        { id: 'million_rial', label: 'میلیون ریال' },
                        { id: 'billion_rial', label: 'میلیارد ریال' },
                        { id: 'toman', label: 'تومان' },
                      ] as const
                    ).map((unit) => (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => setSelection((prev) => ({ ...prev, unitScale: unit.id }))}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          selection.unitScale === unit.id
                            ? 'bg-[#2E524E] text-[#FFFFFF]'
                            : 'text-[#5B6573] hover:bg-[#F3EFE6]'
                        }`}
                      >
                        {unit.label}
                      </button>
                    ))}
                  </div>
                </div>

                {summary.hasMergedCodeGroups && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[#5B6573]">تفکیک نمودارها:</span>
                    <div className="inline-flex items-center gap-1 rounded-lg border border-[#D9D3C5] bg-[#FFFFFF] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setSelection((prev) => ({ ...prev, breakdownScope: 'by_code' }))
                        }
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          selection.breakdownScope === 'by_code'
                            ? 'bg-[#785616] text-[#FFFFFF]'
                            : 'text-[#5B6573] hover:bg-[#F3EFE6]'
                        }`}
                      >
                        تجمیع بر اساس کد بودجه
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelection((prev) => ({ ...prev, breakdownScope: 'by_row' }))
                        }
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          selection.breakdownScope === 'by_row'
                            ? 'bg-[#785616] text-[#FFFFFF]'
                            : 'text-[#5B6573] hover:bg-[#F3EFE6]'
                        }`}
                      >
                        تفکیک همه ردیف‌ها
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
              >
                <span>تغییر بخش‌های انتخابی</span>
              </button>
              <span className="text-[11px] text-[#5B6573]">
                قطع صفحه: {selection.includeProposalTable ? 'A4 افقی' : 'A4 عمودی'}
              </span>
            </div>
            <iframe
              title="پیش‌نمایش چاپ تفکیکی بودجه پیشنهادی"
              srcDoc={previewHtml}
              className="h-[62vh] w-full rounded-xl border border-[#D4CEBF] bg-[#FFFFFF]"
            />
          </div>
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

        {/* Action Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DDD0] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {onExportExcel && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleExcel()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2E524E]/40 bg-[#F2F7F5] px-3 text-xs font-semibold text-[#2E524E] transition-colors hover:bg-[#E3EFEA] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                <span>خروجی Excel</span>
              </button>
            )}
            <button
              type="button"
              disabled={!anySelected || busyAction !== null}
              onClick={() => void handleDownloadWord()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A]/45 bg-[#F4F7FB] px-3 text-xs font-semibold text-[#243B5A] transition-colors hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span>{busyAction === 'word' ? 'در حال ساخت Word...' : 'خروجی Word'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!showPreview && (
              <button
                type="button"
                disabled={!anySelected || busyAction !== null}
                onClick={() => setShowPreview(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] transition-colors hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5 shrink-0" />
                <span>پیش‌نمایش چاپ</span>
              </button>
            )}
            <button
              type="button"
              disabled={!anySelected || busyAction !== null}
              onClick={() => void handlePrint()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#243B5A] transition-colors hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span>{busyAction === 'print' ? 'در حال آماده‌سازی چاپ...' : 'چاپ مستقیم'}</span>
            </button>
            <button
              type="button"
              disabled={!anySelected || busyAction !== null}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#354F73] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5 shrink-0" />
              <span>{busyAction === 'pdf' ? 'در حال ساخت PDF...' : 'دانلود فایل PDF'}</span>
            </button>
          </div>
        </div>
      </div>
    </FloatingWindow>
  );
};
