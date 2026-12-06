import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  History,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  formatPercent,
  sanitizeNumericInputString,
  toAsciiDigits,
  todayIsoDate,
  toPersianDigits,
} from '../../utils/format';
import {
  computeCostItemTotalMillionRial,
  createDefaultCostAnalysis,
  createEmptyCostItem,
  createEmptyHistoricalRecord,
  ORG_BUDGET_COST_CATEGORIES,
  ORG_BUDGET_PRICING_BASIS_OPTIONS,
  OrgBudgetCostAnalysis,
  OrgBudgetCostCategory,
  OrgBudgetCostItem,
  OrgBudgetHistoricalRecord,
  OrgBudgetPricingBasis,
  OrgBudgetProposalRow,
  summarizeCostAnalysis,
} from '../../utils/orgBudgetForms';
import { JalaliDateInput } from '../common/JalaliDateInput';

interface ProposalCostAnalysisPanelProps {
  row: OrgBudgetProposalRow;
  sheetFiscalYear: string;
  onSaveAnalysis: (
    nextAnalysis: OrgBudgetCostAnalysis | undefined,
    syncEstimatedBudgetMillionRial?: string
  ) => Promise<void> | void;
  onDirtyChange?: (dirty: boolean) => void;
}

const CATEGORY_COLORS: Record<OrgBudgetCostCategory, string> = {
  'عملیات اجرایی': '#243B5A',
  'مصالح و تجهیزات': '#2E524E',
  'خدمات فنی و مشاوره': '#B38834',
  'نگهداشت و بهره‌برداری': '#3B6E8C',
  'هزینه‌های جانبی و متفرقه': '#7A5440',
};

function cloneAnalysis(analysis?: OrgBudgetCostAnalysis): OrgBudgetCostAnalysis {
  if (!analysis) return createDefaultCostAnalysis();
  return {
    pricingBasis: analysis.pricingBasis ?? '',
    analysisDate: analysis.analysisDate ?? '',
    costItems: (analysis.costItems ?? []).map((item) => ({ ...item })),
    historicalRecords: (analysis.historicalRecords ?? []).map((rec) => ({ ...rec })),
    justificationNotes: analysis.justificationNotes ?? '',
  };
}

function formatMillionRialText(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '۰ میلیون ریال';
  const clean = formatCleanNumericString(val, 2);
  return `${formatGroupedNumericString(clean)} میلیون ریال`;
}

export const ProposalCostAnalysisPanel: React.FC<ProposalCostAnalysisPanelProps> = ({
  row,
  sheetFiscalYear,
  onSaveAnalysis,
  onDirtyChange,
}) => {
  const [draft, setDraft] = useState<OrgBudgetCostAnalysis>(() => cloneAnalysis(row.costAnalysis));
  const [saving, setSaving] = useState(false);

  const baselineJson = useMemo(() => JSON.stringify(cloneAnalysis(row.costAnalysis)), [row.costAnalysis]);
  const draftJson = useMemo(() => JSON.stringify(draft), [draft]);
  const isDirty = draftJson !== baselineJson;

  useEffect(() => {
    setDraft(cloneAnalysis(row.costAnalysis));
  }, [row.id, baselineJson]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const summary = useMemo(
    () => summarizeCostAnalysis(draft, row.estimatedBudgetMillionRial),
    [draft, row.estimatedBudgetMillionRial]
  );

  const totalTomanWords =
    summary.totalMillionRial > 0
      ? formatCurrencyWordsHelper(summary.totalMillionRial, 'میلیون ریال')
      : '';
  const estimateTomanWords =
    summary.budgetEstimateMillionRial > 0
      ? formatCurrencyWordsHelper(summary.budgetEstimateMillionRial, 'میلیون ریال')
      : '';

  const canSyncToBudget =
    summary.totalMillionRial > 0 &&
    Math.abs(summary.totalMillionRial - summary.budgetEstimateMillionRial) >= 0.01;

  const updateCostItem = (itemId: string, patch: Partial<OrgBudgetCostItem>) => {
    setDraft((prev) => ({
      ...prev,
      costItems: prev.costItems.map((c) => (c.id === itemId ? { ...c, ...patch } : c)),
    }));
  };

  const handleAddCostItem = () => {
    setDraft((prev) => ({
      ...prev,
      analysisDate: prev.analysisDate || todayIsoDate(),
      costItems: [...prev.costItems, createEmptyCostItem()],
    }));
  };

  const handleDeleteCostItem = (itemId: string) => {
    setDraft((prev) => ({
      ...prev,
      costItems: prev.costItems.filter((c) => c.id !== itemId),
    }));
  };

  const updateHistorical = (recId: string, patch: Partial<OrgBudgetHistoricalRecord>) => {
    setDraft((prev) => ({
      ...prev,
      historicalRecords: prev.historicalRecords.map((h) =>
        h.id === recId ? { ...h, ...patch } : h
      ),
    }));
  };

  const handleAddHistorical = () => {
    const baseYearNum = Number(toAsciiDigits(sheetFiscalYear).replace(/[^0-9]/g, ''));
    const suggestedYear =
      Number.isFinite(baseYearNum) && baseYearNum > 1300
        ? toPersianDigits(String(baseYearNum - 1 - draft.historicalRecords.length))
        : '';
    setDraft((prev) => ({
      ...prev,
      historicalRecords: [...prev.historicalRecords, createEmptyHistoricalRecord(suggestedYear)],
    }));
  };

  const handleDeleteHistorical = (recId: string) => {
    setDraft((prev) => ({
      ...prev,
      historicalRecords: prev.historicalRecords.filter((h) => h.id !== recId),
    }));
  };

  const handleReset = () => {
    setDraft(cloneAnalysis(row.costAnalysis));
  };

  const buildNormalizedPayload = (): OrgBudgetCostAnalysis | undefined => {
    const hasAny =
      Boolean(draft.pricingBasis) ||
      Boolean(draft.analysisDate.trim()) ||
      Boolean(draft.justificationNotes.trim()) ||
      draft.costItems.length > 0 ||
      draft.historicalRecords.length > 0;
    return hasAny ? draft : undefined;
  };

  const handleCommit = async (syncBudget = false) => {
    setSaving(true);
    try {
      const payload = buildNormalizedPayload();
      const syncValue = syncBudget
        ? formatCleanNumericString(summary.totalMillionRial, 2)
        : undefined;
      await onSaveAnalysis(payload, syncValue);
    } finally {
      setSaving(false);
    }
  };

  const cleanNumericInput = (val: string) =>
    sanitizeNumericInputString(val, { allowDecimal: true });

  return (
    <div className="space-y-4 text-xs">
      {/* Live Financial Comparison & Sync Strip */}
      <section className="overflow-hidden rounded-xl border border-[#D4B46A] bg-[#FFFFFF]">
        <div className="grid grid-cols-1 divide-y divide-[#E8D9B0] bg-[#FDF8EA] sm:grid-cols-3 sm:divide-y-0 sm:divide-x sm:divide-x-reverse">
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-[#785616]">جمع کل آنالیز هزینه‌ای</div>
            <div className="mt-1 text-sm font-bold tabular-nums text-[#1D3250]">
              {summary.totalMillionRial > 0 ? formatMillionRialText(summary.totalMillionRial) : 'ثبت‌نشده'}
            </div>
            {totalTomanWords && (
              <div className="mt-0.5 text-[11px] font-semibold text-[#2D6A4F]">{totalTomanWords}</div>
            )}
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-[#785616]">برآورد بودجه فعلی کد</div>
            <div className="mt-1 text-sm font-bold tabular-nums text-[#243B5A]">
              {summary.budgetEstimateMillionRial > 0
                ? formatMillionRialText(summary.budgetEstimateMillionRial)
                : 'ثبت‌نشده'}
            </div>
            {estimateTomanWords && (
              <div className="mt-0.5 text-[11px] text-[#5B6573]">{estimateTomanWords}</div>
            )}
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-[#785616]">اختلاف آنالیز با برآورد کد</div>
            <div
              className={`mt-1 text-sm font-bold tabular-nums ${
                summary.totalMillionRial === 0
                  ? 'text-[#788290]'
                  : Math.abs(summary.varianceMillionRial) < 0.01
                    ? 'text-[#2D6A4F]'
                    : summary.varianceMillionRial > 0
                      ? 'text-[#9E3B3B]'
                      : 'text-[#243B5A]'
              }`}
            >
              {summary.totalMillionRial === 0
                ? '—'
                : Math.abs(summary.varianceMillionRial) < 0.01
                  ? 'تطابق کامل (۰ اختلاف)'
                  : `${summary.varianceMillionRial > 0 ? '+' : '−'}${formatMillionRialText(Math.abs(summary.varianceMillionRial))}`}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#5B6573] tabular-nums">
              {summary.variancePercent !== null && (
                <span>
                  انحراف: {summary.variancePercent > 0 ? '+' : ''}
                  {formatPercent(summary.variancePercent)}
                </span>
              )}
              {summary.growthVsLatestActualPercent !== null && summary.latestHistorical && (
                <>
                  {summary.variancePercent !== null && <span aria-hidden="true">·</span>}
                  <span className="font-medium text-[#243B5A]">
                    رشد نسبت به سال {toPersianDigits(summary.latestHistorical.fiscalYear || 'قبل')}:{' '}
                    {summary.growthVsLatestActualPercent > 0 ? '+' : ''}
                    {formatPercent(summary.growthVsLatestActualPercent)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Optional Explicit Sync Action Row */}
        {canSyncToBudget && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E8D9B0] bg-[#FFFFFF] px-4 py-2.5">
            <span className="text-[11px] text-[#5B6573]">
              مبلغ برآورد کد بودجه به‌صورت خودکار تغییر نمی‌کند؛ در صورت تأیید می‌توانید جمع آنالیز را
              منتقل کنید:
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCommit(true)}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#354F73] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
              <span>انتقال جمع آنالیز به برآورد بودجه کد</span>
            </button>
          </div>
        )}
      </section>

      {/* General Cost Analysis Metadata */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3.5 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#1D3250]">
            مبنای اصلی قیمت‌گذاری و برآورد
          </label>
          <select
            value={draft.pricingBasis}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                pricingBasis: e.target.value as OrgBudgetPricingBasis | '',
              }))
            }
            className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 text-xs text-[#263448]"
          >
            <option value="">انتخاب مبنای برآورد...</option>
            {ORG_BUDGET_PRICING_BASIS_OPTIONS.map((basis) => (
              <option key={basis} value={basis}>
                {basis}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#1D3250]">
            تاریخ تنظیم آنالیز (شمسی)
          </label>
          <JalaliDateInput
            compact
            value={draft.analysisDate}
            onChange={(iso) => setDraft((prev) => ({ ...prev, analysisDate: iso }))}
            placeholder="انتخاب تاریخ شمسی"
            ariaLabel="تاریخ تنظیم آنالیز"
          />
        </div>
      </div>

      {/* Section A: Itemized Cost Analysis Table */}
      <section className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] bg-[#F5F8F5] px-4 py-2.5">
          <div>
            <h4 className="text-xs font-bold text-[#2E524E]">
              ۱. جدول آنالیز ریزهزینه‌ها ({toPersianDigits(draft.costItems.length)} قلم)
            </h4>
            <p className="mt-0.5 text-[11px] text-[#5B6573]">
              مقدار و بهای واحد (میلیون ریال) را وارد کنید تا جمع کل هر قلم و سهم آن محاسبه شود.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddCostItem}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#2E524E] px-3 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>افزودن قلم هزینه</span>
          </button>
        </div>

        {draft.costItems.length === 0 ? (
          <div className="px-6 py-8 text-center">
            <Calculator className="mx-auto h-7 w-7 text-[#8A948F]" />
            <p className="mt-2.5 text-xs font-semibold text-[#1D3250]">
              هنوز قلم هزینه‌ای برای این کد بودجه ثبت نشده است
            </p>
            <p className="mt-1 text-[11px] text-[#5B6573]">
              برای مستندسازی مبنای عدد برآورد، ریزاقلام اجرایی، مصالح، خدمات یا نگهداشت را ثبت کنید.
            </p>
            <button
              type="button"
              onClick={handleAddCostItem}
              className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#2E524E] px-3.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>ثبت اولین قلم هزینه</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[820px] w-full border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-[#E2DDD0] bg-[#FAF8F3] text-[11px] text-[#5B6573]">
                  <th className="w-10 px-2 py-2 text-center font-semibold">ردیف</th>
                  <th className="min-w-[180px] px-2 py-2 font-semibold">شرح قلم / فعالیت</th>
                  <th className="w-36 px-2 py-2 font-semibold">دسته‌بندی</th>
                  <th className="w-20 px-2 py-2 text-center font-semibold">واحد</th>
                  <th className="w-20 px-2 py-2 text-center font-semibold">مقدار</th>
                  <th className="w-28 px-2 py-2 text-center font-semibold">
                    بهای واحد
                    <div className="text-[9.5px] font-normal">(میلیون ریال)</div>
                  </th>
                  <th className="w-36 px-2 py-2 text-center font-semibold">
                    جمع قلم
                    <div className="text-[9.5px] font-normal">(میلیون ریال)</div>
                  </th>
                  <th className="w-28 px-2 py-2 font-semibold">مبنای قیمت</th>
                  <th className="w-10 px-2 py-2 text-center font-semibold">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {draft.costItems.map((item, idx) => {
                  const rowTotal = computeCostItemTotalMillionRial(item);
                  const rowShare =
                    summary.totalMillionRial > 0 && rowTotal > 0
                      ? Number(((rowTotal / summary.totalMillionRial) * 100).toFixed(1))
                      : 0;
                  const hasQtyAndUnit = Boolean(
                    cleanNumericInput(item.quantity) && cleanNumericInput(item.unitPriceMillionRial)
                  );

                  return (
                    <tr
                      key={item.id}
                      className={idx % 2 === 1 ? 'bg-[#FAF8F3]/50' : 'bg-[#FFFFFF]'}
                    >
                      <td className="px-2 py-2 text-center font-semibold tabular-nums text-[#5B6573]">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) => updateCostItem(item.id, { title: e.target.value })}
                          placeholder="شرح قلم هزینه..."
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-xs text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={item.category}
                          onChange={(e) =>
                            updateCostItem(item.id, {
                              category: e.target.value as OrgBudgetCostCategory,
                            })
                          }
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-1.5 text-[11px] text-[#263448]"
                        >
                          {ORG_BUDGET_COST_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={item.unit}
                          onChange={(e) => updateCostItem(item.id, { unit: e.target.value })}
                          placeholder="متر/عدد"
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-1.5 text-center text-xs text-[#263448]"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          dir="ltr"
                          inputMode="decimal"
                          value={item.quantity ? toPersianDigits(item.quantity) : ''}
                          onChange={(e) =>
                            updateCostItem(item.id, { quantity: cleanNumericInput(e.target.value) })
                          }
                          placeholder="۰"
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-1.5 text-center text-xs tabular-nums text-[#1D3250]"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          dir="ltr"
                          inputMode="decimal"
                          value={
                            item.unitPriceMillionRial
                              ? formatGroupedNumericString(item.unitPriceMillionRial)
                              : ''
                          }
                          onChange={(e) =>
                            updateCostItem(item.id, {
                              unitPriceMillionRial: cleanNumericInput(e.target.value),
                            })
                          }
                          placeholder="۰"
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-center text-xs tabular-nums text-[#1D3250]"
                        />
                      </td>
                      <td className="px-2 py-2 text-center tabular-nums">
                        {hasQtyAndUnit ? (
                          <div>
                            <div className="font-bold text-[#1D3250]">
                              {formatGroupedNumericString(formatCleanNumericString(rowTotal, 2))}
                            </div>
                            <div className="text-[10px] text-[#2D6A4F]">
                              سهم: {formatPercent(rowShare)}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <input
                              type="text"
                              dir="ltr"
                              inputMode="decimal"
                              value={
                                item.manualTotalMillionRial
                                  ? formatGroupedNumericString(item.manualTotalMillionRial)
                                  : rowTotal > 0
                                    ? formatGroupedNumericString(
                                        formatCleanNumericString(rowTotal, 2)
                                      )
                                    : ''
                              }
                              onChange={(e) =>
                                updateCostItem(item.id, {
                                  manualTotalMillionRial: cleanNumericInput(e.target.value),
                                })
                              }
                              placeholder="مبلغ مقطوع"
                              className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2 text-center text-xs font-semibold tabular-nums text-[#1D3250]"
                            />
                            {rowShare > 0 && (
                              <div className="text-[10px] text-[#2D6A4F]">
                                سهم: {formatPercent(rowShare)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={item.priceBasis}
                          onChange={(e) => updateCostItem(item.id, { priceBasis: e.target.value })}
                          placeholder="فهرست بها / استعلام"
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-[11px] text-[#263448]"
                        />
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteCostItem(item.id)}
                          title="حذف قلم هزینه"
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#E6C5C5] bg-[#FFFFFF] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#D4CEBF] bg-[#FAF8F3] font-bold text-[#1D3250]">
                  <td colSpan={6} className="px-3 py-2.5 text-left text-xs">
                    جمع کل آنالیز ریزهزینه‌ها:
                  </td>
                  <td className="px-2 py-2.5 text-center tabular-nums">
                    <div>{formatMillionRialText(summary.totalMillionRial)}</div>
                    {totalTomanWords && (
                      <div className="text-[10px] font-semibold text-[#2D6A4F]">
                        {totalTomanWords}
                      </div>
                    )}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Cost Breakdown by Category */}
        {summary.categoryTotals.length > 0 && (
          <div className="border-t border-[#EFECE4] bg-[#FAF8F3]/60 px-4 py-3 space-y-2">
            <div className="text-[11px] font-bold text-[#1D3250]">
              ترکیب هزینه‌ها به تفکیک دسته‌بندی
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#E8E2D4]">
              {summary.categoryTotals.map((cat) => (
                <div
                  key={cat.category}
                  style={{
                    width: `${cat.sharePercent}%`,
                    backgroundColor: CATEGORY_COLORS[cat.category],
                  }}
                  title={`${cat.category}: ${formatPercent(cat.sharePercent)}`}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#5B6573] tabular-nums">
              {summary.categoryTotals.map((cat) => (
                <span key={cat.category} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-xs"
                    style={{ backgroundColor: CATEGORY_COLORS[cat.category] }}
                  />
                  <span className="font-medium text-[#1D3250]">{cat.category}:</span>
                  <span>{formatMillionRialText(cat.amountMillionRial)}</span>
                  <span className="text-[#2E524E]">({formatPercent(cat.sharePercent)})</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Section B: Historical Cost & Timeline Analysis */}
      <section className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-2.5">
          <div>
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#1D3250]">
              <History className="h-3.5 w-3.5 text-[#243B5A]" />
              <span>
                ۲. آنالیز تاریخی و روند سال‌های گذشته ({toPersianDigits(draft.historicalRecords.length)}{' '}
                دوره)
              </span>
            </h4>
            <p className="mt-0.5 text-[11px] text-[#5B6573]">
              سوابق مصوب و عملکرد واقعی سال‌های قبل این کد بودجه را ثبت کنید تا روند رشد و توجیه
              تغییرات مشخص شود.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddHistorical}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>افزودن سابقه سال قبل</span>
          </button>
        </div>

        {draft.historicalRecords.length === 0 ? (
          <div className="px-6 py-7 text-center">
            <TrendingUp className="mx-auto h-7 w-7 text-[#8A948F]" />
            <p className="mt-2 text-xs font-semibold text-[#1D3250]">
              هنوز سابقه تاریخی برای مقایسه ثبت نشده است
            </p>
            <p className="mt-1 text-[11px] text-[#5B6573]">
              با ثبت مصوب و عملکرد سال‌های گذشته، درصد تحقق هر سال و درصد رشد بودجه سال جدید
              به‌صورت خودکار محاسبه می‌شود.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[780px] w-full border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-[#E2DDD0] bg-[#FAF8F3] text-[11px] text-[#5B6573]">
                  <th className="w-24 px-2 py-2 text-center font-semibold">سال مالی</th>
                  <th className="w-32 px-2 py-2 text-center font-semibold">
                    مصوب
                    <div className="text-[9.5px] font-normal">(میلیون ریال)</div>
                  </th>
                  <th className="w-32 px-2 py-2 text-center font-semibold">
                    عملکرد واقعی
                    <div className="text-[9.5px] font-normal">(میلیون ریال)</div>
                  </th>
                  <th className="w-20 px-2 py-2 text-center font-semibold">تحقق ٪</th>
                  <th className="w-36 px-2 py-2 text-center font-semibold">تاریخ مرجع (شمسی)</th>
                  <th className="w-24 px-2 py-2 text-center font-semibold">تورم/تعدیل ٪</th>
                  <th className="min-w-[160px] px-2 py-2 font-semibold">علت انحراف / توضیح</th>
                  <th className="w-10 px-2 py-2 text-center font-semibold">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {draft.historicalRecords.map((rec, idx) => {
                  const approvedNum = Number(cleanNumericInput(rec.approvedMillionRial)) || 0;
                  const actualNum = Number(cleanNumericInput(rec.actualMillionRial)) || 0;
                  const realization =
                    approvedNum > 0 && actualNum > 0
                      ? Number(((actualNum / approvedNum) * 100).toFixed(1))
                      : null;

                  return (
                    <tr
                      key={rec.id}
                      className={idx % 2 === 1 ? 'bg-[#FAF8F3]/50' : 'bg-[#FFFFFF]'}
                    >
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={toPersianDigits(rec.fiscalYear)}
                          onChange={(e) =>
                            updateHistorical(rec.id, { fiscalYear: e.target.value })
                          }
                          placeholder="۱۴۰۴"
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-center text-xs font-semibold tabular-nums text-[#1D3250]"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          dir="ltr"
                          inputMode="decimal"
                          value={
                            rec.approvedMillionRial
                              ? formatGroupedNumericString(rec.approvedMillionRial)
                              : ''
                          }
                          onChange={(e) =>
                            updateHistorical(rec.id, {
                              approvedMillionRial: cleanNumericInput(e.target.value),
                            })
                          }
                          placeholder="۰"
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-center text-xs tabular-nums text-[#1D3250]"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          dir="ltr"
                          inputMode="decimal"
                          value={
                            rec.actualMillionRial
                              ? formatGroupedNumericString(rec.actualMillionRial)
                              : ''
                          }
                          onChange={(e) =>
                            updateHistorical(rec.id, {
                              actualMillionRial: cleanNumericInput(e.target.value),
                            })
                          }
                          placeholder="۰"
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-center text-xs tabular-nums text-[#2D6A4F] font-semibold"
                        />
                      </td>
                      <td className="px-2 py-2 text-center font-bold tabular-nums text-[#243B5A]">
                        {realization !== null ? formatPercent(realization) : '—'}
                      </td>
                      <td className="px-2 py-2">
                        <JalaliDateInput
                          compact
                          value={rec.referenceDate}
                          onChange={(iso) => updateHistorical(rec.id, { referenceDate: iso })}
                          placeholder="تاریخ شمسی"
                          ariaLabel={`تاریخ مرجع سابقه ${idx + 1}`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          dir="ltr"
                          inputMode="decimal"
                          value={
                            rec.inflationOrAdjustmentPercent
                              ? toPersianDigits(rec.inflationOrAdjustmentPercent)
                              : ''
                          }
                          onChange={(e) =>
                            updateHistorical(rec.id, {
                              inflationOrAdjustmentPercent: sanitizeNumericInputString(
                                e.target.value,
                                { allowDecimal: true, allowNegative: true }
                              ),
                            })
                          }
                          placeholder="٪"
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-center text-xs tabular-nums text-[#263448]"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={rec.varianceReason}
                          onChange={(e) =>
                            updateHistorical(rec.id, { varianceReason: e.target.value })
                          }
                          placeholder="علت افزایش/کاهش یا تأخیر..."
                          className="h-8.5 w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-xs text-[#263448]"
                        />
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteHistorical(rec.id)}
                          title="حذف سابقه"
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#E6C5C5] bg-[#FFFFFF] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-[#EFECE4] p-3.5">
          <label className="mb-1 block text-[11px] font-semibold text-[#1D3250]">
            جمع‌بندی و توجیه فنی-مالی تغییر بودجه نسبت به سوابق تاریخی
          </label>
          <textarea
            rows={2}
            value={draft.justificationNotes}
            onChange={(e) => setDraft((prev) => ({ ...prev, justificationNotes: e.target.value }))}
            placeholder="توضیح مبنای رشد یا کاهش بودجه سال جدید، اثر تورم فهرست بها، توسعه حجم کار یا حذف بخش‌های انجام‌شده..."
            className="w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs leading-6 text-[#263448] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
          />
        </div>
      </section>

      {/* Direct In-Place Save Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFD6C2] bg-[#FAF8F3] px-4 py-3">
        <div className="text-[11px] text-[#5B6573]">
          {isDirty ? (
            <span className="font-semibold text-[#785616]">
              تغییراتی در آنالیز هزینه‌ای و تاریخی ایجاد شده که هنوز ذخیره نشده است.
            </span>
          ) : (
            <span>آنالیز هزینه‌ای و تاریخی این کد بودجه با آخرین نسخه ذخیره‌شده همگام است.</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <button
              type="button"
              disabled={saving}
              onClick={handleReset}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 text-xs font-medium text-[#5B6573] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>بازگردانی تغییرات</span>
            </button>
          )}
          <button
            type="button"
            disabled={saving || !isDirty}
            onClick={() => void handleCommit(false)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2D6A4F] bg-[#2D6A4F] px-4 text-xs font-semibold text-[#FFFFFF] hover:bg-[#23543E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5 shrink-0" />
            <span>{saving ? 'در حال ذخیره...' : 'ذخیره آنالیز هزینه‌ای و تاریخی'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
