import React, { useMemo, useState } from 'react';
import { BarChart3, Eye, PieChart } from 'lucide-react';
import { formatCurrencyWordsHelper, formatPercent, toPersianDigits } from '../../utils/format';
import { OrgBudgetTrackingSheet } from '../../utils/orgBudgetForms';
import {
  formatScaledTrackingRial,
  summarizeOrgBudgetTrackingSheet,
  TRACKING_METRIC_LABELS,
  TrackingMetricKey,
  TrackingUnitScale,
} from '../../utils/orgBudgetTrackingReportExporter';

interface BudgetTrackingStatusVisualizerProps {
  sheet: OrgBudgetTrackingSheet;
  onSelectRow?: (rowId: string) => void;
}

function buildArcPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const x1 = cx + outerR * Math.cos(startAngle);
  const y1 = cy + outerR * Math.sin(startAngle);
  const x2 = cx + outerR * Math.cos(endAngle);
  const y2 = cy + outerR * Math.sin(endAngle);
  const x3 = cx + innerR * Math.cos(endAngle);
  const y3 = cy + innerR * Math.sin(endAngle);
  const x4 = cx + innerR * Math.cos(startAngle);
  const y4 = cy + innerR * Math.sin(startAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const BudgetTrackingStatusVisualizer: React.FC<BudgetTrackingStatusVisualizerProps> = ({
  sheet,
  onSelectRow,
}) => {
  const [metricKey, setMetricKey] = useState<TrackingMetricKey>('notifiedCredit');
  const [unitScale, setUnitScale] = useState<TrackingUnitScale>('million_rial');
  const [chartMode, setChartMode] = useState<'donut' | 'bar'>('donut');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const summary = useMemo(
    () => summarizeOrgBudgetTrackingSheet(sheet, metricKey),
    [sheet, metricKey]
  );

  const activeEntry = useMemo(
    () => summary.pricedEntriesSorted.find((e) => e.id === hoveredId) ?? null,
    [summary.pricedEntriesSorted, hoveredId]
  );

  const donutArcs = useMemo(() => {
    const items = summary.pricedEntriesSorted;
    const total = summary.selectedMetricTotalRial;
    if (items.length === 0 || total <= 0) return [];
    let angle = -Math.PI / 2;
    return items.map((item) => {
      const sweep = (item.selectedRial / total) * Math.PI * 2;
      const start = angle;
      const end = angle + sweep;
      angle = end;
      return { item, start, end, sweep };
    });
  }, [summary.pricedEntriesSorted, summary.selectedMetricTotalRial]);

  const metricLabel = TRACKING_METRIC_LABELS[metricKey];
  const centerDisplay = activeEntry
    ? formatScaledTrackingRial(activeEntry.selectedRial, unitScale)
    : formatScaledTrackingRial(summary.selectedMetricTotalRial, unitScale);

  const maxBarRial = summary.pricedEntriesSorted[0]?.selectedRial || 1;

  return (
    <section className="rounded-2xl border border-[#DFD8C8] bg-[#FFFFFF] overflow-hidden">
      {/* Top KPI Strip (Flat single-elevation hairline divided) */}
      <div className="grid grid-cols-2 divide-x divide-x-reverse divide-[#ECE7DA] border-b border-[#ECE7DA] bg-[#FAF8F3] lg:grid-cols-4">
        <div className="px-4 py-3.5">
          <div className="text-[11px] text-[#5B6573]">جمع اعتبار ابلاغی</div>
          <div className="mt-1 text-sm font-bold tabular-nums text-[#1D3250]">
            {formatScaledTrackingRial(summary.totalNotifiedRial, unitScale).fullText}
          </div>
          {summary.totalNotifiedRial > 0 && (
            <div className="mt-0.5 text-[10.5px] text-[#2D6A4F] truncate">
              {formatCurrencyWordsHelper(summary.totalNotifiedRial, 'ریال')}
            </div>
          )}
        </div>

        <div className="px-4 py-3.5">
          <div className="text-[11px] text-[#5B6573]">جمع اعتبار تخصیص‌یافته</div>
          <div className="mt-1 text-sm font-bold tabular-nums text-[#1D3250]">
            {formatScaledTrackingRial(summary.totalAllocatedRial, unitScale).fullText}
          </div>
          {summary.totalAllocatedRial > 0 && (
            <div className="mt-0.5 text-[10.5px] text-[#354F73] truncate">
              {formatCurrencyWordsHelper(summary.totalAllocatedRial, 'ریال')}
            </div>
          )}
        </div>

        <div className="border-t border-[#ECE7DA] px-4 py-3.5 lg:border-t-0">
          <div className="text-[11px] text-[#5B6573]">تأمین اعتبار سال جاری</div>
          <div className="mt-1 text-sm font-bold tabular-nums text-[#2E524E]">
            {formatScaledTrackingRial(summary.totalFundedRial, unitScale).fullText}
          </div>
          {summary.totalFundedRial > 0 && (
            <div className="mt-0.5 text-[10.5px] text-[#5B6573] truncate">
              {formatCurrencyWordsHelper(summary.totalFundedRial, 'ریال')}
            </div>
          )}
        </div>

        <div className="border-t border-[#ECE7DA] px-4 py-3.5 lg:border-t-0">
          <div className="text-[11px] text-[#5B6573]">هزینه قطعی · تعداد کدها</div>
          <div className="mt-1 text-sm font-bold tabular-nums text-[#1D3250]">
            {formatScaledTrackingRial(summary.totalFinalCostRial, unitScale).fullText}
          </div>
          <div className="mt-0.5 text-[10.5px] tabular-nums text-[#5B6573]">
            {toPersianDigits(summary.totalRows)} ردیف · {toPersianDigits(summary.codedRowsCount)} کد ثبت‌شده
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EFECE4] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              'notifiedCredit',
              'allocatedCredit',
              'currentYearFundedAmount',
              'statementAmount',
              'finalCost',
            ] as TrackingMetricKey[]
          ).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setMetricKey(key)}
              className={`h-8 rounded-lg px-2.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                metricKey === key
                  ? 'border border-[#2E524E] bg-[#2E524E] text-[#FFFFFF]'
                  : 'border border-[#E2DDD0] bg-[#FAF8F3] text-[#5B6573] hover:bg-[#EFECE4]'
              }`}
            >
              {TRACKING_METRIC_LABELS[key]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={unitScale}
            onChange={(e) => setUnitScale(e.target.value as TrackingUnitScale)}
            aria-label="واحد نمایش مبالغ"
            className="h-8 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 text-[11px] font-medium text-[#243B5A]"
          >
            <option value="million_rial">میلیون ریال</option>
            <option value="billion_rial">میلیارد ریال</option>
            <option value="toman">تومان</option>
            <option value="rial">ریال</option>
          </select>

          <div className="inline-flex rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] p-0.5">
            <button
              type="button"
              onClick={() => setChartMode('donut')}
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium cursor-pointer ${
                chartMode === 'donut'
                  ? 'bg-[#243B5A] text-[#FFFFFF]'
                  : 'text-[#5B6573] hover:text-[#243B5A]'
              }`}
            >
              <PieChart className="h-3.5 w-3.5" />
              <span>دوناتی</span>
            </button>
            <button
              type="button"
              onClick={() => setChartMode('bar')}
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium cursor-pointer ${
                chartMode === 'bar'
                  ? 'bg-[#243B5A] text-[#FFFFFF]'
                  : 'text-[#5B6573] hover:text-[#243B5A]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>میله‌ای</span>
            </button>
          </div>
        </div>
      </div>

      {/* Body: Chart + Per-Code Breakdown */}
      {summary.entries.length === 0 ? (
        <div className="px-6 py-8 text-center text-xs text-[#788290]">
          هنوز کد پروژه‌ای برای تحلیل نموداری ثبت نشده است.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 p-4 lg:grid-cols-12 lg:items-center">
          {chartMode === 'donut' ? (
            <>
              <div className="flex flex-col items-center justify-center lg:col-span-4">
                <svg viewBox="0 0 220 220" className="h-52 w-52">
                  {summary.pricedEntriesSorted.length === 0 ? (
                    <circle
                      cx="110"
                      cy="110"
                      r="75"
                      fill="none"
                      stroke="#E5E0D5"
                      strokeWidth="30"
                    />
                  ) : summary.pricedEntriesSorted.length === 1 ? (
                    <circle
                      cx="110"
                      cy="110"
                      r="75"
                      fill="none"
                      stroke={summary.pricedEntriesSorted[0].color}
                      strokeWidth="30"
                    />
                  ) : (
                    donutArcs.map(({ item, start, end, sweep }) =>
                      sweep > 0.002 ? (
                        <path
                          key={item.id}
                          d={buildArcPath(
                            110,
                            110,
                            hoveredId === item.id ? 96 : 90,
                            58,
                            start,
                            end
                          )}
                          fill={item.color}
                          stroke="#FFFFFF"
                          strokeWidth="1.5"
                          className="transition-all duration-150 cursor-pointer"
                          onMouseEnter={() => setHoveredId(item.id)}
                          onMouseLeave={() => setHoveredId(null)}
                          onClick={() => onSelectRow?.(item.id)}
                        />
                      ) : null
                    )
                  )}
                  <text
                    x="110"
                    y="95"
                    textAnchor="middle"
                    fill="#5B6573"
                    fontSize="10"
                    fontWeight="600"
                  >
                    {activeEntry ? activeEntry.code || `ردیف ${toPersianDigits(activeEntry.index)}` : metricLabel}
                  </text>
                  <text
                    x="110"
                    y="116"
                    textAnchor="middle"
                    fill="#1D3250"
                    fontSize="14"
                    fontWeight="800"
                  >
                    {centerDisplay.numberText}
                  </text>
                  <text
                    x="110"
                    y="134"
                    textAnchor="middle"
                    fill="#2E524E"
                    fontSize="10"
                    fontWeight="700"
                  >
                    {activeEntry
                      ? `${centerDisplay.unitText} (${formatPercent(activeEntry.sharePercent.toFixed(1))})`
                      : centerDisplay.unitText}
                  </text>
                </svg>
              </div>

              <div className="lg:col-span-8 space-y-2 max-h-64 overflow-y-auto pl-1">
                {summary.entries.map((entry) => {
                  const scaled = formatScaledTrackingRial(entry.selectedRial, unitScale);
                  return (
                    <div
                      key={entry.id}
                      onMouseEnter={() => setHoveredId(entry.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                        hoveredId === entry.id
                          ? 'border-[#2E524E] bg-[#F4F7F5]'
                          : 'border-[#ECE7DA] bg-[#FAF8F3]/60'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: entry.color }}
                        />
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[#1D3250]">
                            {entry.code ? `${entry.code} — ` : ''}
                            {entry.title}
                          </div>
                          <div className="text-[10.5px] text-[#66717E]">
                            {entry.department} · وضعیت: {entry.status} · پیشرفت: {entry.physicalProgress}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-left tabular-nums">
                          <div className="font-bold text-[#1D3250]">{scaled.fullText}</div>
                          <div className="text-[10.5px] text-[#2E524E]">
                            سهم: {formatPercent(entry.sharePercent.toFixed(1))}
                          </div>
                        </div>
                        {onSelectRow && (
                          <button
                            type="button"
                            onClick={() => onSelectRow(entry.id)}
                            title="دیدن اطلاعات کامل کد پروژه"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="lg:col-span-12 space-y-3">
              {summary.pricedEntriesSorted.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#788290]">
                  برای شاخص «{metricLabel}» هنوز مبلغی در ردیف‌ها ثبت نشده است.
                </div>
              ) : (
                summary.pricedEntriesSorted.map((entry) => {
                  const pct = Math.max(2, Math.round((entry.selectedRial / maxBarRial) * 100));
                  const scaled = formatScaledTrackingRial(entry.selectedRial, unitScale);
                  return (
                    <div key={entry.id} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: entry.color }}
                          />
                          <span className="truncate font-semibold text-[#1D3250]">
                            {entry.code ? `${entry.code} — ` : ''}
                            {entry.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="font-bold text-[#1D3250]">{scaled.fullText}</span>
                          <span className="text-[11px] text-[#2E524E]">
                            ({formatPercent(entry.sharePercent.toFixed(1))})
                          </span>
                          {onSelectRow && (
                            <button
                              type="button"
                              onClick={() => onSelectRow(entry.id)}
                              className="inline-flex h-6 items-center gap-1 rounded border border-[#D4CEBF] bg-[#FAF8F3] px-2 text-[10.5px] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            >
                              <Eye className="h-3 w-3" />
                              <span>جزئیات</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="h-3 w-full overflow-hidden rounded-md bg-[#EFECE4]">
                        <div
                          className="h-full rounded-md transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: entry.color }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
