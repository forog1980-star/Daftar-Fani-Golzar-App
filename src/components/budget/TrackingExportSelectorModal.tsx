import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CheckSquare,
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
import { exportToWordDocx } from '../../utils/exportEngine';
import { toPersianDigits } from '../../utils/format';
import { OrgBudgetTrackingSheet } from '../../utils/orgBudgetForms';
import {
  buildSelectiveTrackingPrintHtml,
  DEFAULT_TRACKING_EXPORT_SELECTION,
  exportSelectiveTrackingPdf,
  hasAnyTrackingExportSection,
  printSelectiveTrackingReport,
  TRACKING_METRIC_LABELS,
  TrackingExportSelection,
  TrackingMetricKey,
  TrackingUnitScale,
} from '../../utils/orgBudgetTrackingReportExporter';
import { buildBudgetTrackingSheetExportPayload } from '../../utils/unifiedExportPayloads';
import { FloatingWindow } from '../layout/FloatingWindow';

interface TrackingExportSelectorModalProps {
  sheet: OrgBudgetTrackingSheet;
  onClose: () => void;
  onExportExcel?: () => Promise<void> | void;
  onFeedback?: (msg: { type: 'ok' | 'err'; text: string }) => void;
}

export const TrackingExportSelectorModal: React.FC<TrackingExportSelectorModalProps> = ({
  sheet,
  onClose,
  onExportExcel,
  onFeedback,
}) => {
  const [selection, setSelection] = useState<TrackingExportSelection>(
    DEFAULT_TRACKING_EXPORT_SELECTION
  );
  const [showPreview, setShowPreview] = useState(false);
  const [busyAction, setBusyAction] = useState<'pdf' | 'word' | 'print' | 'excel' | null>(null);
  const [localNotice, setLocalNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const anySelected = hasAnyTrackingExportSection(selection);
  const selectedCount = [
    selection.includeSummaryKpis,
    selection.includeDonutChart,
    selection.includeCodeBreakdown,
    selection.includeBarChart,
    selection.includeTrackingTable,
  ].filter(Boolean).length;

  const previewHtml = useMemo(() => {
    if (!showPreview || !anySelected) return '';
    return buildSelectiveTrackingPrintHtml(sheet, selection);
  }, [sheet, selection, showPreview, anySelected]);

  const emitNotice = (notice: { type: 'ok' | 'err'; text: string }) => {
    setLocalNotice(notice);
    onFeedback?.(notice);
  };

  const toggleKey = (
    key: keyof Pick<
      TrackingExportSelection,
      | 'includeSummaryKpis'
      | 'includeDonutChart'
      | 'includeCodeBreakdown'
      | 'includeBarChart'
      | 'includeTrackingTable'
    >
  ) => {
    setSelection((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleDownloadPdf = async () => {
    if (!anySelected) return;
    setBusyAction('pdf');
    setLocalNotice(null);
    try {
      const outcome = await exportSelectiveTrackingPdf(sheet, selection);
      if (outcome.ok) {
        emitNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل PDF تفکیکی کد پروژه‌های سال جاری ذخیره شد: ${outcome.savedPath}`
              : `فایل PDF تفکیکی (${outcome.filename}) با موفقیت تولید و بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'تولید فایل PDF تفکیکی ناموفق بود.',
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
    if (!anySelected) return;
    setBusyAction('word');
    setLocalNotice(null);
    try {
      const payload = buildBudgetTrackingSheetExportPayload(sheet, selection);
      const outcome = await exportToWordDocx(
        payload,
        `پیگیری-بودجه-و-اجرا-${sheet.fiscalYear || 'جاری'}`
      );
      if (outcome.ok) {
        emitNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل Word کد پروژه‌های سال جاری ذخیره شد: ${outcome.savedPath}`
              : `فایل Word کد پروژه‌های سال جاری (${outcome.filename}) با موفقیت تولید و بارگیری شد.`,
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
    if (!anySelected) return;
    setBusyAction('print');
    setLocalNotice(null);
    try {
      const outcome = await printSelectiveTrackingReport(sheet, selection);
      if (outcome && !outcome.ok && !outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'چاپ مستقیم ناموفق بود؛ از دکمه «خروجی PDF» استفاده کنید.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در چاپ تفکیکی.',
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

  const sectionOptions: Array<{
    key: keyof Pick<
      TrackingExportSelection,
      | 'includeSummaryKpis'
      | 'includeDonutChart'
      | 'includeCodeBreakdown'
      | 'includeBarChart'
      | 'includeTrackingTable'
    >;
    title: string;
    description: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'includeSummaryKpis',
      title: 'خلاصه آماری بالای صفحه',
      description: 'جمع اعتبار ابلاغی، تخصیص‌یافته، تأمین سال جاری، هزینه قطعی و تعداد کد پروژه‌ها',
      icon: <ListChecks className="h-4 w-4 text-[#2E524E]" />,
    },
    {
      key: 'includeDonutChart',
      title: 'نمودار دوناتی وضعیت اعتبارات',
      description: 'نمودار حلقه‌ای سهم هر کد پروژه با نمایش جمع کل در مرکز نمودار',
      icon: <PieChart className="h-4 w-4 text-[#243B5A]" />,
    },
    {
      key: 'includeCodeBreakdown',
      title: 'وضعیت به تفکیک هر کد پروژه (خلاصه پروژه‌ها)',
      description: 'فهرست خلاصه هر کد پروژه همراه با وضعیت، پیشرفت فیزیکی، مبلغ و سهم درصدی',
      icon: <ListChecks className="h-4 w-4 text-[#785616]" />,
    },
    {
      key: 'includeBarChart',
      title: 'نمودار میله‌ای مقایسه کدهای پروژه',
      description: 'مقایسه افقی راست‌به‌چپ اعتبار و سهم کدهای پروژه با نوارهای رنگی',
      icon: <BarChart3 className="h-4 w-4 text-[#2E524E]" />,
    },
    {
      key: 'includeTrackingTable',
      title: 'جدول رسمی ۱۶ ستونه پیگیری بودجه و اجرا',
      description: 'جدول کامل افقی همه ردیف‌ها و نسبت‌های دستی همراه با ملاحظات فرم',
      icon: <Table2 className="h-4 w-4 text-[#243B5A]" />,
    },
  ];

  return (
    <FloatingWindow
      title={`انتخاب بخش‌های چاپ و خروجی — کد پروژه‌های سال جاری (${toPersianDigits(sheet.fiscalYear || '—')})`}
      onClose={onClose}
      width={showPreview ? 1040 : 740}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] px-3.5 py-2.5 text-xs">
          <div className="text-[#243B5A] font-medium">
            کدام بخش‌ها در خروجی چاپ / PDF / Word قرار بگیرند؟ ({toPersianDigits(selectedCount)} بخش انتخاب‌شده)
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setSelection((prev) => ({
                  ...prev,
                  includeSummaryKpis: true,
                  includeDonutChart: true,
                  includeCodeBreakdown: true,
                  includeBarChart: true,
                  includeTrackingTable: false,
                }))
              }
              className="rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              فقط خلاصه و نمودارها
            </button>
            <button
              type="button"
              onClick={() =>
                setSelection((prev) => ({
                  ...prev,
                  includeSummaryKpis: false,
                  includeDonutChart: false,
                  includeCodeBreakdown: false,
                  includeBarChart: false,
                  includeTrackingTable: true,
                }))
              }
              className="rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              فقط جدول کامل
            </button>
            <button
              type="button"
              onClick={() =>
                setSelection((prev) => ({
                  ...prev,
                  includeSummaryKpis: true,
                  includeDonutChart: true,
                  includeCodeBreakdown: true,
                  includeBarChart: true,
                  includeTrackingTable: true,
                }))
              }
              className="rounded-lg border border-[#2E524E] bg-[#2E524E] px-2.5 py-1 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer"
            >
              انتخاب همه بخش‌ها
            </button>
          </div>
        </div>

        {/* Section checkboxes */}
        <div className="space-y-2">
          {sectionOptions.map((opt) => {
            const checked = selection[opt.key];
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => toggleKey(opt.key)}
                className={`flex w-full items-start gap-3 rounded-xl border p-3 text-right transition-colors cursor-pointer ${
                  checked
                    ? 'border-[#2E524E] bg-[#F4F7F5]'
                    : 'border-[#E2DDD0] bg-[#FFFFFF] hover:bg-[#FAF8F3]'
                }`}
              >
                <span className="mt-0.5 shrink-0 text-[#2E524E]">
                  {checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-[#9AA3AE]" />}
                </span>
                <span className="mt-0.5 shrink-0">{opt.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#1D3250]">{opt.title}</div>
                  <div className="mt-0.5 text-[11px] text-[#5B6573]">{opt.description}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Metric & Unit controls for visual sections */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#5B6573]">
              شاخص نمودارها و تفکیک کدها
            </label>
            <select
              value={selection.metricKey}
              onChange={(e) =>
                setSelection((prev) => ({
                  ...prev,
                  metricKey: e.target.value as TrackingMetricKey,
                }))
              }
              className="h-9 w-full rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 text-xs text-[#263448]"
            >
              {(Object.keys(TRACKING_METRIC_LABELS) as TrackingMetricKey[]).map((key) => (
                <option key={key} value={key}>
                  {TRACKING_METRIC_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#5B6573]">
              واحد نمایش مبالغ در خلاصه و نمودارها
            </label>
            <select
              value={selection.unitScale}
              onChange={(e) =>
                setSelection((prev) => ({
                  ...prev,
                  unitScale: e.target.value as TrackingUnitScale,
                }))
              }
              className="h-9 w-full rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 text-xs text-[#263448]"
            >
              <option value="million_rial">میلیون ریال</option>
              <option value="billion_rial">میلیارد ریال</option>
              <option value="toman">تومان</option>
              <option value="rial">ریال</option>
            </select>
          </div>
        </div>

        {localNotice && (
          <div
            role={localNotice.type === 'err' ? 'alert' : 'status'}
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              localNotice.type === 'err'
                ? 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
                : 'border-[#C6D5C4] bg-[#E7ECE6] text-[#1E4D38]'
            }`}
          >
            {localNotice.text}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DDD0] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!anySelected}
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{showPreview ? 'بستن پیش‌نمایش' : 'پیش‌نمایش چاپ'}</span>
            </button>

            <button
              type="button"
              disabled={!anySelected || busyAction !== null}
              onClick={() => void handlePrint()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{busyAction === 'print' ? 'در حال چاپ...' : 'چاپ مستقیم'}</span>
            </button>

            <button
              type="button"
              disabled={!anySelected || busyAction !== null}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#2E524E] px-3.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#223E3B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>{busyAction === 'pdf' ? 'در حال ساخت PDF...' : 'دانلود PDF تفکیکی'}</span>
            </button>

            <button
              type="button"
              disabled={!anySelected || busyAction !== null}
              onClick={() => void handleDownloadWord()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#F5F8FC] px-3.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{busyAction === 'word' ? 'در حال ساخت Word...' : 'خروجی Word'}</span>
            </button>
          </div>

          {onExportExcel && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleExcel()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#3D6B59] bg-[#FFFFFF] px-3 text-xs font-medium text-[#2D6A4F] hover:bg-[#E7ECE6] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{busyAction === 'excel' ? 'در حال ساخت Excel...' : 'خروجی Excel جدول'}</span>
            </button>
          )}
        </div>

        {/* Live Print Preview iframe */}
        {showPreview && anySelected && (
          <div className="overflow-hidden rounded-xl border border-[#D4CEBF] bg-[#FFFFFF]">
            <iframe
              title="پیش‌نمایش تفکیکی کد پروژه‌های سال جاری"
              srcDoc={previewHtml}
              className="h-[58vh] w-full bg-[#FFFFFF]"
            />
          </div>
        )}
      </div>
    </FloatingWindow>
  );
};
