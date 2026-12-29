import React, { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { formatNumberFaSigned, formatPercentFa, formatRialFaSigned } from '../calculations';

interface CostControlDonutChartProps {
  title: string;
  subtitle?: string;
  unit: 'rial' | 'qty';
  initialTotal: number;
  consumed: number;
  remaining: number;
  consumedPercent: number | null;
  remainingPercent: number | null;
  size?: 'md' | 'sm';
  formulaNote?: string;
  breakdownTitle?: string;
  breakdownContent?: React.ReactNode;
  consumedLabel?: string;
  remainingLabel?: string;
  centerLabel?: string;
  warningBadgeText?: string;
}

export const CostControlDonutChart: React.FC<CostControlDonutChartProps> = ({
  title,
  subtitle,
  unit,
  initialTotal,
  consumed,
  remaining,
  consumedPercent,
  remainingPercent,
  size = 'md',
  formulaNote,
  breakdownTitle = 'مشاهده جزئیات و مأخذ محاسبه',
  breakdownContent,
  consumedLabel = 'مصرف‌شده',
  remainingLabel = 'باقی‌مانده',
  centerLabel,
  warningBadgeText,
}) => {
  const [expanded, setExpanded] = useState(false);

  const formatVal = (val: number) =>
    unit === 'rial' ? formatRialFaSigned(val) : formatNumberFaSigned(val, 2);

  const hasBaseline = initialTotal > 0 || consumed > 0;
  const isOverrun = consumedPercent !== null && consumedPercent > 100;
  const consumedColor = isOverrun ? '#9E3B3B' : unit === 'rial' ? '#243B5A' : '#2E5E8A';
  const remainingColor = '#2D6A4F';

  const chartData = hasBaseline
    ? [
        { name: consumedLabel, value: Math.max(0, consumed), color: consumedColor },
        { name: remainingLabel, value: Math.max(0, remaining), color: remainingColor },
      ].filter((d) => d.value > 0)
    : [];

  const heightClass = size === 'sm' ? 'h-44' : 'h-56';
  const innerRadius = size === 'sm' ? '56%' : '60%';
  const outerRadius = size === 'sm' ? '82%' : '86%';

  return (
    <div className="rounded-xl border border-[#E2DDD2] bg-[#FFFFFF] p-4 flex flex-col justify-between gap-3">
      <div className="space-y-0.5">
        <div className="flex items-start justify-between gap-2">
          <h4 className="text-xs font-bold text-[#1D3250]">{title}</h4>
          <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
            {warningBadgeText && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#E6D3A7] bg-[#FDF8EC] px-1.5 py-0.5 text-[10px] font-semibold text-[#7A520D]">
                <AlertTriangle className="h-3 w-3" />
                {warningBadgeText}
              </span>
            )}
            {isOverrun && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#DFB8B8] bg-[#FBF1F1] px-1.5 py-0.5 text-[10px] font-semibold text-[#9E3B3B]">
                <AlertTriangle className="h-3 w-3" />
                عبور از ۱۰۰٪
              </span>
            )}
          </div>
        </div>
        {subtitle && <p className="text-[11px] text-[#788290]">{subtitle}</p>}
      </div>

      {!hasBaseline || chartData.length === 0 ? (
        <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-[#DCD7CC] bg-[#FAF8F3] px-4 text-center text-xs text-[#788290]">
          داده کافی برای رسم نمودار ثبت نشده است. ابتدا تعداد و اعتبار اولیه موضوع را وارد کنید.
        </div>
      ) : (
        <div className={`relative w-full ${heightClass}`} dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={innerRadius}
                outerRadius={outerRadius}
                paddingAngle={chartData.length > 1 ? 2 : 0}
                startAngle={90}
                endAngle={-270}
                isAnimationActive={false}
              >
                {chartData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} stroke="#FFFFFF" strokeWidth={2} />
                ))}
              </Pie>
              <Tooltip
                formatter={(value: unknown, name: unknown) => [
                  formatVal(Number(value) || 0),
                  String(name || ''),
                ]}
                contentStyle={{
                  direction: 'rtl',
                  textAlign: 'right',
                  fontSize: '11px',
                  borderRadius: '8px',
                  borderColor: '#D7D2C6',
                }}
              />
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
            <span className="text-[10.5px] text-[#5B6573]">
              {centerLabel ?? (unit === 'rial' ? 'درصد مصرف مالی' : 'درصد مصرف تعدادی')}
            </span>
            <span
              className={`mt-0.5 tabular-nums font-bold ${
                size === 'sm' ? 'text-base' : 'text-xl'
              } ${isOverrun ? 'text-[#9E3B3B]' : 'text-[#1D3250]'}`}
            >
              {formatPercentFa(consumedPercent)}
            </span>
          </div>
        </div>
      )}

      <div className="space-y-2 border-t border-[#ECE7DC] pt-3">
        <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
          <div className="rounded-lg bg-[#FAF8F3] px-2.5 py-2 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[#5B6573]">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: consumedColor }}
              />
              <span>{consumedLabel}</span>
            </div>
            <div className="font-bold text-[#1D3250]">{formatVal(consumed)}</div>
            <div className="text-[10.5px] text-[#788290]">{formatPercentFa(consumedPercent)}</div>
          </div>

          <div className="rounded-lg bg-[#FAF8F3] px-2.5 py-2 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[#5B6573]">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: remainingColor }}
              />
              <span>{remainingLabel}</span>
            </div>
            <div className={`font-bold ${remaining < 0 ? 'text-[#9E3B3B]' : 'text-[#1E4D38]'}`}>
              {formatVal(remaining)}
            </div>
            <div className="text-[10.5px] text-[#788290]">{formatPercentFa(remainingPercent)}</div>
          </div>
        </div>

        {formulaNote && (
          <div className="rounded-md bg-[#F4F7FB] px-2.5 py-1.5 text-[10px] leading-5 text-[#526071] tabular-nums">
            {formulaNote}
          </div>
        )}

        {breakdownContent && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-lg border border-[#DCD6C8] bg-[#FAF8F3] px-2.5 py-1.5 text-[10.5px] font-semibold text-[#243B5A] hover:bg-[#EFECE4] cursor-pointer"
            >
              <span>{breakdownTitle}</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>
            {expanded && (
              <div className="max-h-56 overflow-y-auto rounded-lg border border-[#E2DDD2] bg-[#FCFBF8] p-2 text-[10.5px]">
                {breakdownContent}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
