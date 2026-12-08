import React from 'react';
import { Calculator } from 'lucide-react';
import { KnowledgeFormulaBlock } from '../types';

/**
 * Reusable computational formula renderer (Section H):
 * - Persian explanatory titles, variable descriptions, and notes remain strictly RTL.
 * - Mathematical expressions, symbols, operators, parentheses, and sample calculations
 *   render inside isolated LTR containers (`dir="ltr"` + `[unicode-bidi:isolate]`) with
 *   clean monospace typography and horizontal scroll on narrow mobile screens.
 */
export const FormulaBlockView: React.FC<{ formula: KnowledgeFormulaBlock }> = ({ formula }) => {
  return (
    <div
      dir="rtl"
      className="rounded-xl border border-[#DCE3EB] bg-[#F8FAFC] p-4 space-y-3"
    >
      <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#1D3250]">
        <Calculator className="h-4 w-4 shrink-0 text-[#243B5A]" />
        <span>{formula.title}</span>
      </div>

      {/* Isolated LTR Formula Expression */}
      <div className="overflow-x-auto rounded-lg border border-[#D4DDE7] bg-[#FFFFFF] px-4 py-3 text-left">
        <code
          dir="ltr"
          className="inline-block min-w-full font-mono text-xs sm:text-sm font-semibold tracking-wide text-[#1D3250] whitespace-pre [unicode-bidi:isolate]"
        >
          {formula.expression}
        </code>
      </div>

      {/* Variable Legend: LTR symbol + RTL Persian explanation */}
      {formula.variables && formula.variables.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[#5B6573]">تعریف متغیرها:</div>
          <ul className="space-y-1 text-xs leading-6 text-[#263448]">
            {formula.variables.map((v, idx) => (
              <li key={idx} className="flex flex-wrap items-baseline gap-2">
                {v.symbol && (
                  <code
                    dir="ltr"
                    className="inline-block rounded border border-[#E2DDD2] bg-[#FAF8F3] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#243B5A] [unicode-bidi:isolate]"
                  >
                    {v.symbol}
                  </code>
                )}
                <span>{v.description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Optional Numeric Calculation Example */}
      {formula.exampleCalculation && (
        <div className="space-y-1">
          <div className="text-[11px] font-semibold text-[#2E524E]">نمونه محاسبه:</div>
          <div className="overflow-x-auto rounded-lg border border-[#D4E3DE] bg-[#F3F8F6] px-3.5 py-2 text-left">
            <code
              dir="ltr"
              className="inline-block font-mono text-xs text-[#2E524E] whitespace-pre [unicode-bidi:isolate]"
            >
              {formula.exampleCalculation}
            </code>
          </div>
        </div>
      )}

      {formula.note && (
        <p className="text-[11px] leading-6 text-[#5B6573] whitespace-pre-line">{formula.note}</p>
      )}
    </div>
  );
};

const INLINE_FORMULA_REGEX = /(\$\$[^$]+\$\$|`[^`]+`)/g;

/**
 * Renders plain Persian RTL text while isolating inline formulas wrapped in
 * `$$...$$` or backticks `` `...` `` inside LTR monospace spans so parentheses,
 * operators, and English/numeric tokens never invert inside RTL paragraphs.
 */
export const InlineFormulaText: React.FC<{ text: string; className?: string }> = ({
  text,
  className,
}) => {
  const segments = text.split(INLINE_FORMULA_REGEX);
  if (segments.length <= 1) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.startsWith('$$') && seg.endsWith('$$') && seg.length > 4) {
          const expr = seg.slice(2, -2).trim();
          return (
            <span
              key={idx}
              className="my-2 block overflow-x-auto rounded-lg border border-[#DCE3EB] bg-[#F8FAFC] px-3.5 py-2 text-left"
            >
              <code
                dir="ltr"
                className="inline-block font-mono text-xs sm:text-sm font-semibold text-[#1D3250] whitespace-pre [unicode-bidi:isolate]"
              >
                {expr}
              </code>
            </span>
          );
        }
        if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
          const expr = seg.slice(1, -1).trim();
          return (
            <code
              key={idx}
              dir="ltr"
              className="mx-0.5 inline-block rounded border border-[#DCE3EB] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[12px] font-medium text-[#1D3250] [unicode-bidi:isolate]"
            >
              {expr}
            </code>
          );
        }
        return <React.Fragment key={idx}>{seg}</React.Fragment>;
      })}
    </span>
  );
};
