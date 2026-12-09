import React, { useMemo, useState } from 'react';
import { Edit2, Eye, FileDown, FileSpreadsheet, FileText, Printer, Trash2 } from 'lucide-react';
import { exportToExcelXlsx, exportToWordDocx } from '../../utils/exportEngine';
import { formatCurrencyWordsHelper, toPersianDigits } from '../../utils/format';
import {
  formatTrackingMoney,
  formatTrackingPercent,
  formatTrackingRelationType,
  OrgBudgetTrackingRow,
  OrgBudgetTrackingSheet,
} from '../../utils/orgBudgetForms';
import {
  buildSingleTrackingRowPrintHtml,
  exportSingleTrackingRowPdf,
  parseTrackingMoneyRial,
  printSingleTrackingRow,
} from '../../utils/orgBudgetTrackingReportExporter';
import { buildSingleBudgetTrackingRowExportPayload } from '../../utils/unifiedExportPayloads';
import { UnifiedReportExportMenu } from '../common/UnifiedReportExportMenu';
import { FloatingWindow } from '../layout/FloatingWindow';

interface BudgetTrackingRowDetailModalProps {
  sheet: OrgBudgetTrackingSheet;
  row: OrgBudgetTrackingRow;
  rowIndex: number;
  onClose: () => void;
  onEdit: (row: OrgBudgetTrackingRow) => void;
  onDelete: (row: OrgBudgetTrackingRow) => void;
  onFeedback?: (msg: { type: 'ok' | 'err'; text: string }) => void;
}

export const BudgetTrackingRowDetailModal: React.FC<BudgetTrackingRowDetailModalProps> = ({
  sheet,
  row,
  rowIndex,
  onClose,
  onEdit,
  onDelete,
  onFeedback,
}) => {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState<'print' | 'pdf' | 'word' | 'excel' | null>(null);
  const [localNotice, setLocalNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const printPreviewHtml = useMemo(
    () => (previewOpen ? buildSingleTrackingRowPrintHtml(sheet, row, rowIndex) : ''),
    [previewOpen, sheet, row, rowIndex]
  );

  const emitNotice = (notice: { type: 'ok' | 'err'; text: string }) => {
    setLocalNotice(notice);
    onFeedback?.(notice);
  };

  const handlePrint = async () => {
    setBusy('print');
    setLocalNotice(null);
    try {
      const outcome = await printSingleTrackingRow(sheet, row, rowIndex);
      if (outcome && !outcome.ok && !outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'چاپ مستقیم این کد پروژه ناموفق بود؛ از خروجی PDF استفاده کنید.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در چاپ اختصاصی کد پروژه.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadPdf = async () => {
    setBusy('pdf');
    setLocalNotice(null);
    try {
      const outcome = await exportSingleTrackingRowPdf(sheet, row, rowIndex);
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
        text: err instanceof Error ? err.message : 'خطا در ساخت فایل PDF.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleExportWord = async () => {
    setBusy('word');
    setLocalNotice(null);
    try {
      const payload = buildSingleBudgetTrackingRowExportPayload(sheet, row, rowIndex);
      const codeSlug = row.projectCode || `row-${rowIndex + 1}`;
      const outcome = await exportToWordDocx(payload, `کد-پروژه-${codeSlug}`);
      if (outcome.ok) {
        emitNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل Word اختصاصی کد پروژه ذخیره شد: ${outcome.savedPath}`
              : `فایل Word اختصاصی کد پروژه (${outcome.filename}) با موفقیت بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'تولید فایل Word اختصاصی کد پروژه ناموفق بود.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ساخت فایل Word.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleExportExcel = async () => {
    setBusy('excel');
    setLocalNotice(null);
    try {
      const payload = buildSingleBudgetTrackingRowExportPayload(sheet, row, rowIndex);
      const codeSlug = row.projectCode || `row-${rowIndex + 1}`;
      const outcome = await exportToExcelXlsx(payload, `کد-پروژه-${codeSlug}`);
      if (outcome.ok) {
        emitNotice({
          type: 'ok',
          text:
            outcome.method === 'electron-disk' && outcome.savedPath
              ? `فایل Excel اختصاصی کد پروژه ذخیره شد: ${outcome.savedPath}`
              : `فایل Excel اختصاصی کد پروژه (${outcome.filename}) با موفقیت بارگیری شد.`,
        });
      } else if (!outcome.cancelled) {
        emitNotice({
          type: 'err',
          text: outcome.error || 'تولید فایل Excel اختصاصی کد پروژه ناموفق بود.',
        });
      }
    } catch (err) {
      emitNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ساخت فایل Excel.',
      });
    } finally {
      setBusy(null);
    }
  };

  const formatMoneyBlock = (raw: string) => {
    const formatted = formatTrackingMoney(raw);
    if (!formatted) return { main: 'ثبت‌نشده', words: '' };
    const rial = parseTrackingMoneyRial(raw);
    return {
      main: `${formatted} ریال`,
      words: rial > 0 ? formatCurrencyWordsHelper(rial, 'ریال') : '',
    };
  };

  const notified = formatMoneyBlock(row.notifiedCredit);
  const allocated = formatMoneyBlock(row.allocatedCredit);
  const funded = formatMoneyBlock(row.currentYearFundedAmount);
  const statement = formatMoneyBlock(row.statementAmount);
  const finalCost = formatMoneyBlock(row.finalCost);

  return (
    <FloatingWindow
      title={`اطلاعات کامل کد پروژه: ${row.projectCode || `ردیف ${toPersianDigits(rowIndex + 1)}`}`}
      onClose={onClose}
      width={previewOpen ? 980 : 840}
    >
      <div className="space-y-4">
        {/* Top Summary & Dedicated Action Toolbar */}
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#DFD8C8] bg-[#FAF8F3] p-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5B6573] tabular-nums">
              <span className="font-semibold text-[#2E524E]">
                ردیف {toPersianDigits(rowIndex + 1)}
              </span>
              <span aria-hidden="true">·</span>
              <span>کد پروژه: {row.projectCode || 'ثبت‌نشده'}</span>
              <span aria-hidden="true">·</span>
              <span>{row.department || 'معاونت ثبت‌نشده'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#243B5A]">{row.status || 'وضعیت ثبت‌نشده'}</span>
            </div>
            <h3 className="text-sm font-bold text-[#1D3250] leading-6">
              {row.delayedOrUnstartedTitle || 'عنوان پروژه ثبت نشده'}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{previewOpen ? 'بستن پیش‌نمایش' : 'پیش‌نمایش چاپ'}</span>
            </button>

            <UnifiedReportExportMenu
              label={busy ? 'در حال آماده‌سازی...' : 'خروجی کد پروژه'}
              variant="primary"
              size="sm"
              align="left"
              menuTitle="دریافت خروجی شناسنامه کد پروژه"
              items={[
                {
                  id: 'tracking-row-pdf',
                  label: 'خروجی PDF (.pdf)',
                  description: 'فایل رسمی PDF شناسنامه این کد پروژه',
                  icon: <FileDown className="h-3.5 w-3.5" />,
                  tone: 'primary',
                  disabled: busy !== null,
                  onClick: () => void handleDownloadPdf(),
                },
                {
                  id: 'tracking-row-word',
                  label: 'خروجی Word (.docx)',
                  description: 'فایل قابل ویرایش راست‌چین با فونت رسمی',
                  icon: <FileText className="h-3.5 w-3.5" />,
                  tone: 'primary',
                  disabled: busy !== null,
                  onClick: () => void handleExportWord(),
                },
                {
                  id: 'tracking-row-excel',
                  label: 'خروجی Excel (.xlsx)',
                  description: 'جدول ساختاریافته مشخصات و ارقام مالی این کد',
                  icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
                  tone: 'success',
                  disabled: busy !== null,
                  onClick: () => void handleExportExcel(),
                },
                {
                  id: 'tracking-row-print',
                  label: 'پرینت مستقیم این کد پروژه',
                  description: 'ارسال مستقیم برگه شناسنامه به چاپگر',
                  icon: <Printer className="h-3.5 w-3.5" />,
                  disabled: busy !== null,
                  onClick: () => void handlePrint(),
                },
              ]}
            />

            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(row);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <Edit2 className="h-3.5 w-3.5" />
              <span>ویرایش</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onDelete(row);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E1C9C9] bg-[#FFFFFF] px-3 text-[11px] font-medium text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>حذف</span>
            </button>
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

        {previewOpen ? (
          <div className="overflow-hidden rounded-xl border border-[#D4CEBF] bg-[#FFFFFF]">
            <iframe
              title="پیش‌نمایش چاپ شناسنامه کد پروژه"
              srcDoc={printPreviewHtml}
              className="h-[60vh] w-full bg-[#FFFFFF]"
            />
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Group 1: Identity & Scope */}
            <section className="rounded-xl border border-[#E5DFD2] bg-[#FAF8F3] p-3.5 space-y-2.5">
              <h4 className="text-xs font-bold text-[#2E524E]">۱. مشخصات و دامنه پروژه</h4>
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[10.5px] text-[#788290]">کد پروژه</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[#1D3250]">
                    {row.projectCode || 'ثبت‌نشده'}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[#788290]">معاونت</div>
                  <div className="mt-0.5 font-semibold text-[#1D3250]">
                    {row.department || 'ثبت‌نشده'}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[#788290]">تعداد زیرپروژه</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[#1D3250]">
                    {toPersianDigits(row.subprojectCount || '') || 'ثبت‌نشده'}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] text-[#788290]">وضعیت اجرایی</div>
                  <div className="mt-0.5 font-semibold text-[#243B5A]">
                    {row.status || 'ثبت‌نشده'}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[10.5px] text-[#788290]">ارتباط سازمانی مرتبط</div>
                  <div className="mt-0.5 font-medium text-[#1D3250]">
                    {row.relatedEntityName
                      ? `${formatTrackingRelationType(row.relatedEntityType)}: ${row.relatedEntityName}`
                      : 'بدون ارتباط ثبت‌شده'}
                  </div>
                </div>
              </div>
            </section>

            {/* Group 2: Credits & Funding */}
            <section className="rounded-xl border border-[#D8E3DD] bg-[#F5F8F6] p-3.5 space-y-2.5">
              <h4 className="text-xs font-bold text-[#2E524E]">۲. اعتبارات و تأمین اعتبار</h4>
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-lg border border-[#E2E8E3] bg-[#FFFFFF] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">اعتبار ابلاغی</div>
                  <div className="mt-1 font-bold tabular-nums text-[#1D3250]">{notified.main}</div>
                  {notified.words && (
                    <div className="mt-0.5 text-[10px] text-[#2D6A4F]">{notified.words}</div>
                  )}
                </div>
                <div className="rounded-lg border border-[#E2E8E3] bg-[#FFFFFF] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">اعتبار تخصیص‌یافته</div>
                  <div className="mt-1 font-bold tabular-nums text-[#1D3250]">{allocated.main}</div>
                  {allocated.words && (
                    <div className="mt-0.5 text-[10px] text-[#354F73]">{allocated.words}</div>
                  )}
                </div>
                <div className="rounded-lg border border-[#E2E8E3] bg-[#FFFFFF] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">مبلغ تأمین اعتبار سال جاری</div>
                  <div className="mt-1 font-bold tabular-nums text-[#2E524E]">{funded.main}</div>
                  {funded.words && (
                    <div className="mt-0.5 text-[10px] text-[#2D6A4F]">{funded.words}</div>
                  )}
                </div>
              </div>
            </section>

            {/* Group 3: Progress, Statement & Final Cost */}
            <section className="rounded-xl border border-[#E5DFD2] bg-[#FFFFFF] p-3.5 space-y-2.5">
              <h4 className="text-xs font-bold text-[#243B5A]">۳. پیشرفت، صورت‌وضعیت و هزینه قطعی</h4>
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">پیشرفت فیزیکی</div>
                  <div className="mt-1 text-sm font-bold tabular-nums text-[#243B5A]">
                    {formatTrackingPercent(row.physicalProgress) || 'ثبت‌نشده'}
                  </div>
                </div>
                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">مبلغ صورت‌وضعیت</div>
                  <div className="mt-1 font-bold tabular-nums text-[#1D3250]">{statement.main}</div>
                  {statement.words && (
                    <div className="mt-0.5 text-[10px] text-[#5B6573]">{statement.words}</div>
                  )}
                </div>
                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">هزینه قطعی</div>
                  <div className="mt-1 font-bold tabular-nums text-[#1D3250]">{finalCost.main}</div>
                  {finalCost.words && (
                    <div className="mt-0.5 text-[10px] text-[#5B6573]">{finalCost.words}</div>
                  )}
                </div>
              </div>
            </section>

            {/* Group 4: Manual Ratios */}
            <section className="rounded-xl border border-[#E5DFD2] bg-[#FFFFFF] p-3.5 space-y-2.5">
              <h4 className="text-xs font-bold text-[#435B52]">
                ۴. نسبت‌های ثبت‌شده (ورود دستی — بدون تغییر خودکار)
              </h4>
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">نسبت تأمین اعتبار</div>
                  <div className="mt-1 font-bold tabular-nums text-[#1D3250]">
                    {formatTrackingPercent(row.fundingRatio) || 'ثبت‌نشده'}
                  </div>
                </div>
                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">نسبت ثبت صورت‌وضعیت</div>
                  <div className="mt-1 font-bold tabular-nums text-[#1D3250]">
                    {formatTrackingPercent(row.statementRegistrationRatio) || 'ثبت‌نشده'}
                  </div>
                </div>
                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-2.5">
                  <div className="text-[10.5px] text-[#788290]">نسبت ثبت هزینه</div>
                  <div className="mt-1 font-bold tabular-nums text-[#1D3250]">
                    {formatTrackingPercent(row.costRegistrationRatio) || 'ثبت‌نشده'}
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </FloatingWindow>
  );
};
