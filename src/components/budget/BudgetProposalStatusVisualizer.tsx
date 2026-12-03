import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Edit2, PieChart, X } from 'lucide-react';
import {
  formatCleanNumericString,
  formatGroupedNumericString,
  formatPercent,
  formatTomanEquivalentFromMillionRial,
  toPersianDigits,
} from '../../utils/format';
import {
  OrgBudgetProposalSheet,
  summarizeOrgBudgetProposalSheet,
} from '../../utils/orgBudgetForms';

export type ProposalChartMode = 'donut' | 'bar';
export type ProposalBudgetUnitScale = 'million_rial' | 'billion_rial' | 'toman';
export type ProposalBreakdownScope = 'by_code' | 'by_row';

interface VisualEntry {
  id: string;
  index: number;
  code: string;
  hasExplicitCode: boolean;
  primaryTitle: string;
  subtitle: string;
  rowCount: number;
  pricedRowCount: number;
  firstRowId: string;
  amountMillionRial: number;
  sharePercent: number;
  color: string;
  statusText: string;
}

export interface BudgetProposalStatusVisualizerProps {
  sheet: OrgBudgetProposalSheet;
  /** When true, omits the outer rounded card shell (for embedding inside summary cards) */
  embedded?: boolean;
  /** Optional handler allowing direct editing of a budget code's row */
  onEditRow?: (rowId: string) => void;
  /** Optional CTA handler when sheet has zero rows */
  onAddFirstRow?: () => void;
  addFirstRowLabel?: string;
}

export function formatScaledBudgetAmount(
  amountMillionRial: number,
  scale: ProposalBudgetUnitScale
): { numberText: string; unitText: string; fullText: string } {
  if (!Number.isFinite(amountMillionRial) || amountMillionRial <= 0) {
    const unitText =
      scale === 'million_rial'
        ? 'میلیون ریال'
        : scale === 'billion_rial'
          ? 'میلیارد ریال'
          : 'تومان';
    return { numberText: '۰', unitText, fullText: `۰ ${unitText}` };
  }

  if (scale === 'million_rial') {
    const clean = formatCleanNumericString(amountMillionRial, 2);
    const numberText = clean ? formatGroupedNumericString(clean) : '۰';
    return {
      numberText,
      unitText: 'میلیون ریال',
      fullText: `${numberText} میلیون ریال`,
    };
  }

  if (scale === 'billion_rial') {
    const billionRial = amountMillionRial / 1000;
    const clean = formatCleanNumericString(billionRial, billionRial >= 100 ? 1 : 2);
    const numberText = clean ? formatGroupedNumericString(clean) : '۰';
    return {
      numberText,
      unitText: 'میلیارد ریال',
      fullText: `${numberText} میلیارد ریال`,
    };
  }

  if (amountMillionRial >= 10_000) {
    const billionToman = amountMillionRial / 10_000;
    const clean = formatCleanNumericString(billionToman, billionToman >= 100 ? 1 : 2);
    const numberText = clean ? formatGroupedNumericString(clean) : '۰';
    return {
      numberText,
      unitText: 'میلیارد تومان',
      fullText: `${numberText} میلیارد تومان`,
    };
  }
  if (amountMillionRial >= 10) {
    const millionToman = amountMillionRial / 10;
    const clean = formatCleanNumericString(millionToman, millionToman >= 100 ? 1 : 2);
    const numberText = clean ? formatGroupedNumericString(clean) : '۰';
    return {
      numberText,
      unitText: 'میلیون تومان',
      fullText: `${numberText} میلیون تومان`,
    };
  }
  const toman = Math.round(amountMillionRial * 100_000);
  const numberText = formatGroupedNumericString(String(toman));
  return {
    numberText,
    unitText: 'تومان',
    fullText: `${numberText} تومان`,
  };
}

function buildDonutArcPath(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number
): string {
  const x1 = cx + outerRadius * Math.cos(startAngle);
  const y1 = cy + outerRadius * Math.sin(startAngle);
  const x2 = cx + outerRadius * Math.cos(endAngle);
  const y2 = cy + outerRadius * Math.sin(endAngle);
  const x3 = cx + innerRadius * Math.cos(endAngle);
  const y3 = cy + innerRadius * Math.sin(endAngle);
  const x4 = cx + innerRadius * Math.cos(startAngle);
  const y4 = cy + innerRadius * Math.sin(startAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const BudgetProposalStatusVisualizer: React.FC<BudgetProposalStatusVisualizerProps> = ({
  sheet,
  embedded = false,
  onEditRow,
  onAddFirstRow,
  addFirstRowLabel = 'ثبت اولین ردیف بودجه',
}) => {
  const [chartMode, setChartMode] = useState<ProposalChartMode>('donut');
  const [unitScale, setUnitScale] = useState<ProposalBudgetUnitScale>('million_rial');
  const [breakdownScope, setBreakdownScope] = useState<ProposalBreakdownScope>('by_code');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const summary = useMemo(() => summarizeOrgBudgetProposalSheet(sheet), [sheet]);

  const effectiveScope: ProposalBreakdownScope = summary.hasMergedCodeGroups
    ? breakdownScope
    : 'by_row';

  const entries: VisualEntry[] = useMemo(() => {
    if (effectiveScope === 'by_code') {
      return summary.codeGroups.map((group) => {
        const primaryTitle = group.titles[0] || group.label;
        const extraTitles =
          group.titles.length > 1
            ? `و ${toPersianDigits(group.titles.length - 1)} ردیف دیگر`
            : '';
        const subtitleParts = [
          extraTitles,
          group.departments.length > 0 ? group.departments.join('، ') : '',
        ].filter(Boolean);
        return {
          id: group.id,
          index: group.index,
          code: group.code,
          hasExplicitCode: group.hasExplicitCode,
          primaryTitle,
          subtitle: subtitleParts.join(' · '),
          rowCount: group.rowCount,
          pricedRowCount: group.pricedRowCount,
          firstRowId: group.rowIds[0] ?? '',
          amountMillionRial: group.amountMillionRial,
          sharePercent: group.sharePercent,
          color: group.color,
          statusText:
            group.amountMillionRial > 0
              ? group.pricedRowCount < group.rowCount
                ? `تکمیل ناقص (${toPersianDigits(group.pricedRowCount)} از ${toPersianDigits(group.rowCount)})`
                : 'دارای برآورد'
              : 'بدون مبلغ برآورد',
        };
      });
    }

    return summary.items.map((item) => {
      const continuity = item.continuous
        ? 'مستمر'
        : item.nonContinuous
          ? 'غیرمستمر'
          : '';
      const subtitleParts = [
        item.department,
        continuity,
        item.priority1 ? `اولویت ${toPersianDigits(item.priority1)}` : '',
      ].filter(Boolean);
      return {
        id: item.id,
        index: item.index,
        code: item.code,
        hasExplicitCode: Boolean(item.code),
        primaryTitle: item.title,
        subtitle: subtitleParts.join(' · '),
        rowCount: 1,
        pricedRowCount: item.amountMillionRial > 0 ? 1 : 0,
        firstRowId: item.id,
        amountMillionRial: item.amountMillionRial,
        sharePercent: item.sharePercent,
        color: item.color,
        statusText: item.amountMillionRial > 0 ? 'دارای برآورد' : 'بدون مبلغ برآورد',
      };
    });
  }, [effectiveScope, summary]);

  const pricedEntriesSorted = useMemo(
    () =>
      entries
        .filter((entry) => entry.amountMillionRial > 0)
        .sort((a, b) => b.amountMillionRial - a.amountMillionRial),
    [entries]
  );

  const largestEntry = pricedEntriesSorted[0] ?? null;

  useEffect(() => {
    if (pinnedId && !entries.some((entry) => entry.id === pinnedId)) {
      setPinnedId(null);
    }
  }, [entries, pinnedId]);

  const activeId = hoveredId ?? pinnedId;
  const activeEntry: VisualEntry | null = useMemo(
    () => (activeId ? entries.find((entry) => entry.id === activeId) ?? null : null),
    [activeId, entries]
  );

  useEffect(() => {
    if (!pinnedId) return;
    const onOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setPinnedId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinnedId(null);
        setHoveredId(null);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pinnedId]);

  const donutGeometry = useMemo(() => {
    if (pricedEntriesSorted.length === 0 || summary.totalMillionRial <= 0) return [];
    let angle = -Math.PI / 2;
    return pricedEntriesSorted.map((entry) => {
      const fraction = entry.amountMillionRial / summary.totalMillionRial;
      const sweep = Math.max(fraction * Math.PI * 2, 0.035);
      const startAngle = angle;
      const endAngle = Math.min(startAngle + sweep, -Math.PI / 2 + Math.PI * 2);
      angle = endAngle;
      return {
        entry,
        startAngle,
        endAngle,
      };
    });
  }, [pricedEntriesSorted, summary.totalMillionRial]);

  const totalFormatted = formatScaledBudgetAmount(summary.totalMillionRial, unitScale);
  const totalMillionFormatted = formatScaledBudgetAmount(summary.totalMillionRial, 'million_rial');
  const totalBillionFormatted = formatScaledBudgetAmount(summary.totalMillionRial, 'billion_rial');
  const totalTomanWords =
    summary.totalMillionRial > 0
      ? formatTomanEquivalentFromMillionRial(summary.totalMillionRial)
      : '';

  const maxBarAmount = largestEntry?.amountMillionRial ?? 0;
  const explicitCodesCount = summary.codeGroups.filter((g) => g.hasExplicitCode).length;

  const wrapperClass = embedded
    ? 'w-full'
    : 'w-full overflow-hidden rounded-2xl border border-[#DFD6C2] bg-[#FFFFFF]';

  return (
    <section
      ref={containerRef}
      className={wrapperClass}
      aria-label={`نمایش بصری وضعیت بودجه سال ${sheet.fiscalYear}`}
    >
      {/* Top KPI Summary Strip (Flat, Hairline-Divided) */}
      <div className="grid grid-cols-1 divide-y divide-[#EFECE4] border-b border-[#EFECE4] bg-[#FFFFFF] md:grid-cols-3 md:divide-y-0 md:divide-x md:divide-x-reverse">
        <div className="px-4 py-3.5 sm:px-5">
          <div className="text-[11px] font-medium text-[#5B6573]">
            جمع کل بودجه پیشنهادی سال {toPersianDigits(sheet.fiscalYear)}
          </div>
          <div className="mt-1 text-base font-bold tabular-nums text-[#1D3250]">
            {totalFormatted.fullText}
          </div>
          {totalTomanWords ? (
            <div className="mt-0.5 text-[11px] font-medium text-[#2D6A4F]">{totalTomanWords}</div>
          ) : (
            <div className="mt-0.5 text-[11px] text-[#788290]">هنوز مبلغی ثبت نشده است</div>
          )}
          {summary.totalMillionRial > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[#5B6573] tabular-nums">
              <span>{totalMillionFormatted.fullText}</span>
              <span aria-hidden="true">·</span>
              <span>{totalBillionFormatted.fullText}</span>
            </div>
          )}
        </div>

        <div className="px-4 py-3.5 sm:px-5">
          <div className="text-[11px] font-medium text-[#5B6573]">وضعیت کدها و ردیف‌های بودجه</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-base font-bold tabular-nums text-[#1D3250]">
            <span>{toPersianDigits(summary.totalRows)} ردیف</span>
            {explicitCodesCount > 0 && (
              <span className="text-xs font-medium text-[#5B6573]">
                · {toPersianDigits(explicitCodesCount)} کد بودجه مشخص
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-[#5B6573] tabular-nums">
            {summary.totalRows === 0
              ? 'بدون ردیف ثبت‌شده'
              : summary.unpricedRowsCount > 0
                ? `${toPersianDigits(summary.pricedRowsCount)} دارای برآورد · ${toPersianDigits(summary.unpricedRowsCount)} بدون مبلغ`
                : 'همه ردیف‌ها دارای برآورد بودجه هستند'}
          </div>
        </div>

        <div className="px-4 py-3.5 sm:px-5">
          <div className="text-[11px] font-medium text-[#785616]">بیشترین سهم بودجه</div>
          {largestEntry ? (
            <>
              <div
                className="mt-1 truncate text-xs font-bold text-[#1D3250]"
                title={largestEntry.primaryTitle}
              >
                {largestEntry.hasExplicitCode
                  ? `کد ${toPersianDigits(largestEntry.code)} · ${largestEntry.primaryTitle}`
                  : largestEntry.primaryTitle}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                <span className="font-semibold text-[#785616]">
                  {formatScaledBudgetAmount(largestEntry.amountMillionRial, unitScale).fullText}
                </span>
                <span aria-hidden="true" className="text-[#CFC8B8]">
                  ·
                </span>
                <span className="font-semibold text-[#243B5A]">
                  {formatPercent(largestEntry.sharePercent)} از کل
                </span>
              </div>
            </>
          ) : (
            <div className="mt-1 text-xs text-[#788290]">پس از ثبت مبلغ نمایش داده می‌شود</div>
          )}
        </div>
      </div>

      {/* Interactive Controls Toolbar: Chart Mode + Optional Grouping + Unit Scale */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EFECE4] bg-[#FCFBF8] px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-1 rounded-xl border border-[#D9D3C5] bg-[#FFFFFF] p-1"
            role="tablist"
            aria-label="حالت نمایش نمودار وضعیت بودجه"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'donut'}
              onClick={() => setChartMode('donut')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chartMode === 'donut'
                  ? 'bg-[#243B5A] text-[#FFFFFF]'
                  : 'text-[#5B6573] hover:bg-[#F3EFE6] hover:text-[#1D3250]'
              }`}
            >
              <PieChart className="h-3.5 w-3.5 shrink-0" />
              <span>نمودار دوناتی</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'bar'}
              onClick={() => setChartMode('bar')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chartMode === 'bar'
                  ? 'bg-[#243B5A] text-[#FFFFFF]'
                  : 'text-[#5B6573] hover:bg-[#F3EFE6] hover:text-[#1D3250]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5 shrink-0" />
              <span>نمودار میله‌ای</span>
            </button>
          </div>

          {summary.hasMergedCodeGroups && (
            <div
              className="inline-flex items-center gap-1 rounded-xl border border-[#D9D3C5] bg-[#FFFFFF] p-1 text-[11px]"
              role="group"
              aria-label="نحوه تفکیک کدهای بودجه"
            >
              <button
                type="button"
                onClick={() => setBreakdownScope('by_code')}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  breakdownScope === 'by_code'
                    ? 'bg-[#785616] text-[#FFFFFF]'
                    : 'text-[#5B6573] hover:bg-[#F3EFE6] hover:text-[#1D3250]'
                }`}
              >
                تجمیع بر اساس کد بودجه
              </button>
              <button
                type="button"
                onClick={() => setBreakdownScope('by_row')}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  breakdownScope === 'by_row'
                    ? 'bg-[#785616] text-[#FFFFFF]'
                    : 'text-[#5B6573] hover:bg-[#F3EFE6] hover:text-[#1D3250]'
                }`}
              >
                تفکیک همه ردیف‌ها
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-[#5B6573] whitespace-nowrap">
            شاخص نمایش مبلغ:
          </span>
          <div
            className="inline-flex items-center gap-1 rounded-xl border border-[#D9D3C5] bg-[#FFFFFF] p-1 text-[11px]"
            role="group"
            aria-label="شاخص واحد نمایش مبالغ بودجه"
          >
            {(
              [
                { id: 'million_rial', label: 'میلیون ریال' },
                { id: 'billion_rial', label: 'میلیارد ریال' },
                { id: 'toman', label: 'تومان' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setUnitScale(opt.id)}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  unitScale === opt.id
                    ? 'bg-[#2E524E] text-[#FFFFFF]'
                    : 'text-[#5B6573] hover:bg-[#F3EFE6] hover:text-[#1D3250]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Visualization Canvas */}
      <div className="p-4 sm:p-5">
        {summary.totalRows === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D4CEBF] bg-[#FAF8F3] px-6 py-8 text-center">
            <p className="text-xs font-semibold text-[#243B5A]">
              هنوز کد یا ردیف بودجه‌ای در فرم پیشنهادی سال {toPersianDigits(sheet.fiscalYear)} ثبت
              نشده است.
            </p>
            <p className="mt-1 text-[11px] text-[#5B6573]">
              با ثبت اولین ردیف بودجه، نمودار دوناتی و میله‌ای وضعیت هر کد بودجه به‌صورت زنده در این
              بخش نمایش داده می‌شود.
            </p>
            {onAddFirstRow && (
              <button
                type="button"
                onClick={onAddFirstRow}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
              >
                <Edit2 className="h-3.5 w-3.5 shrink-0" />
                <span>{addFirstRowLabel}</span>
              </button>
            )}
          </div>
        ) : chartMode === 'donut' ? (
          /* ================= DONUT CHART MODE ================= */
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
            {/* SVG Donut + Active Code Inspector */}
            <div className="lg:col-span-5 flex flex-col items-center space-y-3">
              <div className="relative flex items-center justify-center">
                <svg
                  viewBox="0 0 240 240"
                  className="h-[232px] w-[232px] sm:h-[248px] sm:w-[248px] select-none"
                  role="img"
                  aria-label={`نمودار دوناتی وضعیت کدهای بودجه سال ${sheet.fiscalYear}`}
                >
                  {summary.totalMillionRial <= 0 ? (
                    <circle
                      cx="120"
                      cy="120"
                      r="75"
                      fill="none"
                      stroke="#E8E4DA"
                      strokeWidth="34"
                    />
                  ) : donutGeometry.length === 1 ? (
                    (() => {
                      const only = donutGeometry[0].entry;
                      const isActive = activeId === only.id;
                      return (
                        <circle
                          cx="120"
                          cy="120"
                          r={isActive ? 77 : 75}
                          fill="none"
                          stroke={only.color}
                          strokeWidth={isActive ? 38 : 34}
                          className="cursor-pointer transition-opacity duration-150"
                          tabIndex={0}
                          onMouseEnter={() => setHoveredId(only.id)}
                          onMouseLeave={() => setHoveredId(null)}
                          onFocus={() => setHoveredId(only.id)}
                          onBlur={() => setHoveredId(null)}
                          onClick={() =>
                            setPinnedId((prev) => (prev === only.id ? null : only.id))
                          }
                        />
                      );
                    })()
                  ) : (
                    donutGeometry.map(({ entry, startAngle, endAngle }) => {
                      const isActive = activeId === entry.id;
                      const isDimmed = activeId !== null && !isActive;
                      const d = buildDonutArcPath(
                        120,
                        120,
                        isActive ? 98 : 92,
                        58,
                        startAngle,
                        endAngle
                      );
                      return (
                        <path
                          key={entry.id}
                          d={d}
                          fill={entry.color}
                          stroke="#FFFFFF"
                          strokeWidth={2}
                          opacity={isDimmed ? 0.38 : 1}
                          className="cursor-pointer transition-opacity duration-150 focus:outline-none"
                          tabIndex={0}
                          role="button"
                          aria-label={`${entry.hasExplicitCode ? `کد ${entry.code} — ` : ''}${entry.primaryTitle}: ${formatScaledBudgetAmount(entry.amountMillionRial, unitScale).fullText} (${formatPercent(entry.sharePercent)})`}
                          onMouseEnter={() => setHoveredId(entry.id)}
                          onMouseLeave={() => setHoveredId(null)}
                          onFocus={() => setHoveredId(entry.id)}
                          onBlur={() => setHoveredId(null)}
                          onClick={() =>
                            setPinnedId((prev) => (prev === entry.id ? null : entry.id))
                          }
                        />
                      );
                    })
                  )}
                </svg>

                {/* Center Readout */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
                  {activeEntry && activeEntry.amountMillionRial > 0 ? (
                    <>
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-sm mb-1"
                        style={{ backgroundColor: activeEntry.color }}
                      />
                      <span className="text-lg font-extrabold tabular-nums text-[#1D3250] leading-tight">
                        {formatPercent(activeEntry.sharePercent)}
                      </span>
                      <span className="mt-0.5 text-[11px] font-bold tabular-nums text-[#2D6A4F]">
                        {formatScaledBudgetAmount(activeEntry.amountMillionRial, unitScale).fullText}
                      </span>
                      <span className="mt-0.5 line-clamp-2 max-w-[108px] text-[10px] leading-3.5 text-[#5B6573]">
                        {activeEntry.hasExplicitCode
                          ? `کد ${toPersianDigits(activeEntry.code)} · ${activeEntry.primaryTitle}`
                          : activeEntry.primaryTitle}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-[10.5px] font-medium text-[#5B6573]">
                        جمع کل بودجه
                      </span>
                      <span className="mt-0.5 text-sm font-extrabold tabular-nums text-[#1D3250] leading-tight">
                        {totalFormatted.numberText}
                      </span>
                      <span className="text-[10px] font-semibold text-[#2E524E]">
                        {totalFormatted.unitText}
                      </span>
                      <span className="mt-1 text-[10px] text-[#788290] tabular-nums">
                        {toPersianDigits(pricedEntriesSorted.length)}{' '}
                        {effectiveScope === 'by_code' ? 'کد دارای برآورد' : 'ردیف دارای برآورد'}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Active Code Detail Inspector */}
              <div className="w-full rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 text-right">
                {activeEntry ? (
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span
                          className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{
                            backgroundColor:
                              activeEntry.amountMillionRial > 0 ? activeEntry.color : '#CBD1D6',
                          }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#1D3250] break-words">
                            {activeEntry.primaryTitle}
                          </div>
                          <div className="mt-0.5 text-[10.5px] text-[#5B6573] tabular-nums">
                            {[
                              activeEntry.hasExplicitCode
                                ? `کد بودجه: ${toPersianDigits(activeEntry.code)}`
                                : 'کد بودجه ثبت‌نشده',
                              activeEntry.subtitle,
                              activeEntry.statusText,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {onEditRow && activeEntry.firstRowId && (
                          <button
                            type="button"
                            onClick={() => onEditRow(activeEntry.firstRowId)}
                            className="inline-flex h-6 items-center gap-1 rounded border border-[#D4CEBF] bg-[#FFFFFF] px-2 text-[10.5px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
                          >
                            <Edit2 className="h-3 w-3" />
                            <span>ویرایش</span>
                          </button>
                        )}
                        {pinnedId && (
                          <button
                            type="button"
                            onClick={() => setPinnedId(null)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-[#788290] hover:bg-[#E8E5DE] cursor-pointer"
                            title="بستن انتخاب"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums text-[#263448]">
                      <span className="font-bold">
                        {formatScaledBudgetAmount(activeEntry.amountMillionRial, 'million_rial').fullText}
                      </span>
                      <span aria-hidden="true" className="text-[#CFC8B8]">
                        ·
                      </span>
                      <span className="text-[#5B6573]">
                        {formatScaledBudgetAmount(activeEntry.amountMillionRial, 'billion_rial').fullText}
                      </span>
                      <span aria-hidden="true" className="text-[#CFC8B8]">
                        ·
                      </span>
                      <span className="font-semibold text-[#243B5A]">
                        سهم {formatPercent(activeEntry.sharePercent)}
                      </span>
                    </div>

                    {activeEntry.amountMillionRial > 0 && (
                      <div className="text-[11px] font-medium text-[#2D6A4F]">
                        {formatTomanEquivalentFromMillionRial(activeEntry.amountMillionRial)}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-center text-[11px] text-[#5B6573]">
                    نشانگر را روی هر بخش نمودار ببرید یا روی هر کد بودجه کلیک کنید تا سهم و وضعیت
                    دقیق آن نمایش داده شود.
                  </p>
                )}
              </div>
            </div>

            {/* Interactive Budget Code Breakdown List */}
            <div className="lg:col-span-7 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[#5B6573] px-1">
                <span className="font-semibold text-[#243B5A]">
                  وضعیت بودجه به تفکیک هر کد ({toPersianDigits(entries.length)} مورد)
                </span>
                <span>مبلغ ({totalFormatted.unitText}) و سهم از کل</span>
              </div>

              <div className="max-h-[360px] divide-y divide-[#EFECE4] overflow-y-auto rounded-xl border border-[#E6E1D6] bg-[#FFFFFF]">
                {entries.map((entry) => {
                  const isActive = activeId === entry.id;
                  const scaled = formatScaledBudgetAmount(entry.amountMillionRial, unitScale);
                  const tomanWords =
                    entry.amountMillionRial > 0
                      ? formatTomanEquivalentFromMillionRial(entry.amountMillionRial)
                      : '';
                  return (
                    <div
                      key={entry.id}
                      role="button"
                      tabIndex={0}
                      onMouseEnter={() => setHoveredId(entry.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onFocus={() => setHoveredId(entry.id)}
                      onBlur={() => setHoveredId(null)}
                      onClick={() =>
                        setPinnedId((prev) => (prev === entry.id ? null : entry.id))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setPinnedId((prev) => (prev === entry.id ? null : entry.id));
                        }
                      }}
                      className={`w-full px-3.5 py-2.5 text-right transition-colors cursor-pointer ${
                        isActive ? 'bg-[#F2F6FA]' : 'bg-[#FFFFFF] hover:bg-[#FAF8F3]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm"
                            style={{
                              backgroundColor:
                                entry.amountMillionRial > 0 ? entry.color : '#CBD1D6',
                            }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#1D3250] break-words">
                              <span className="ml-1 text-[11px] font-medium text-[#788290] tabular-nums">
                                {toPersianDigits(entry.index)}.
                              </span>
                              {entry.primaryTitle}
                            </div>
                            <div className="mt-0.5 text-[10.5px] text-[#5B6573] tabular-nums">
                              {[
                                entry.hasExplicitCode
                                  ? `کد ${toPersianDigits(entry.code)}`
                                  : 'بدون کد',
                                entry.rowCount > 1
                                  ? `${toPersianDigits(entry.rowCount)} ردیف`
                                  : '',
                                entry.subtitle,
                                entry.statusText,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-left tabular-nums">
                          {entry.amountMillionRial > 0 ? (
                            <>
                              <div className="flex items-center justify-end gap-2">
                                <span className="text-xs font-bold text-[#1D3250]">
                                  {scaled.fullText}
                                </span>
                                <span className="text-[11px] font-semibold text-[#243B5A]">
                                  {formatPercent(entry.sharePercent)}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[10px] font-medium text-[#2D6A4F]">
                                {tomanWords}
                              </div>
                            </>
                          ) : (
                            <span className="text-[11px] text-[#8E959C]">برآورد ثبت‌نشده</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          /* ================= RTL HORIZONTAL BAR CHART MODE ================= */
          <div dir="rtl" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B6573] px-1">
              <span className="font-semibold text-[#243B5A]">
                مقایسه میله‌ای وضعیت کدهای بودجه سال {toPersianDigits(sheet.fiscalYear)} (از راست به
                چپ)
              </span>
              <span className="tabular-nums">
                شاخص فعلی: <strong className="text-[#1D3250]">{totalFormatted.unitText}</strong> ·
                جمع کل: <strong className="text-[#2D6A4F]">{totalFormatted.fullText}</strong>
              </span>
            </div>

            <div className="divide-y divide-[#EFECE4] rounded-xl border border-[#E6E1D6] bg-[#FFFFFF]">
              {entries.map((entry) => {
                const isActive = activeId === entry.id;
                const widthPct =
                  maxBarAmount > 0 && entry.amountMillionRial > 0
                    ? Math.max((entry.amountMillionRial / maxBarAmount) * 100, 2.5)
                    : 0;
                const scaled = formatScaledBudgetAmount(entry.amountMillionRial, unitScale);
                const tomanWords =
                  entry.amountMillionRial > 0
                    ? formatTomanEquivalentFromMillionRial(entry.amountMillionRial)
                    : '';

                return (
                  <div
                    key={entry.id}
                    onMouseEnter={() => setHoveredId(entry.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() =>
                      setPinnedId((prev) => (prev === entry.id ? null : entry.id))
                    }
                    className={`px-4 py-3 transition-colors cursor-pointer ${
                      isActive ? 'bg-[#F4F7FB]' : 'bg-[#FFFFFF] hover:bg-[#FAF8F3]'
                    }`}
                  >
                    {/* Header line: Code + Title (Right) | Amount + Share (Left) */}
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm self-center"
                          style={{
                            backgroundColor:
                              entry.amountMillionRial > 0 ? entry.color : '#CBD1D6',
                          }}
                        />
                        <span className="text-xs font-bold text-[#1D3250] break-words">
                          <span className="ml-1 text-[11px] font-medium text-[#788290] tabular-nums">
                            {toPersianDigits(entry.index)}.
                          </span>
                          {entry.primaryTitle}
                        </span>
                        <span className="text-[11px] text-[#5B6573] tabular-nums">
                          {[
                            entry.hasExplicitCode
                              ? `کد ${toPersianDigits(entry.code)}`
                              : 'بدون کد',
                            entry.rowCount > 1
                              ? `${toPersianDigits(entry.rowCount)} ردیف`
                              : '',
                            entry.subtitle,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                        {entry.amountMillionRial > 0 ? (
                          <>
                            <span className="text-xs font-bold text-[#1D3250]">
                              {scaled.fullText}
                            </span>
                            <span className="text-[11px] font-semibold text-[#243B5A]">
                              {formatPercent(entry.sharePercent)}
                            </span>
                          </>
                        ) : (
                          <span className="text-[11px] text-[#8E959C]">برآورد ثبت‌نشده</span>
                        )}
                        {onEditRow && entry.firstRowId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditRow(entry.firstRowId);
                            }}
                            className="inline-flex h-6 items-center gap-1 rounded border border-[#D4CEBF] bg-[#FFFFFF] px-2 text-[10.5px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
                          >
                            <Edit2 className="h-3 w-3" />
                            <span>ویرایش</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* RTL Horizontal Progress Bar */}
                    <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: entry.color,
                        }}
                      />
                    </div>

                    {/* Toman Equivalent + Million/Billion Scale Summary */}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-medium text-[#2D6A4F]">
                        {tomanWords || 'مبلغی ثبت نشده است'}
                      </span>
                      {entry.amountMillionRial > 0 && (
                        <span className="text-[#788290] tabular-nums">
                          {formatScaledBudgetAmount(entry.amountMillionRial, 'million_rial').fullText}{' '}
                          · {formatScaledBudgetAmount(entry.amountMillionRial, 'billion_rial').fullText}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
