import React, { useEffect, useRef, useState } from 'react';
import {
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  formatNumericWordsHelper,
  formatTomanNumericFromRial,
  millionRialToRial,
  millionRialToToman,
  rialToMillionRial,
  sanitizeNumericInputString,
  toAsciiDigits,
  tomanToMillionRial,
  toPersianDigits,
} from '../../utils/format';

function restoreCaretByDigitCount(
  inputEl: HTMLInputElement | null,
  formattedValue: string,
  digitsBeforeCaret: number,
  hadLeadingMinusBeforeCaret: boolean
) {
  if (!inputEl) return;
  let seenDigits = 0;
  let targetPos = formattedValue.length;

  if (digitsBeforeCaret === 0) {
    targetPos = hadLeadingMinusBeforeCaret && formattedValue.startsWith('-') ? 1 : 0;
  } else {
    for (let i = 0; i < formattedValue.length; i += 1) {
      if (/[0-9۰-۹.٫]/.test(formattedValue[i])) {
        seenDigits += 1;
      }
      if (seenDigits === digitsBeforeCaret) {
        targetPos = i + 1;
        break;
      }
    }
  }

  window.requestAnimationFrame(() => {
    try {
      inputEl.setSelectionRange(targetPos, targetPos);
    } catch {
      // Ignore selection errors on blurred/unmounted inputs
    }
  });
}

function isZeroLikeValue(value: number | string | undefined | null): boolean {
  if (value === 0) return true;
  if (typeof value === 'string') {
    const trimmed = toAsciiDigits(value).replace(/[٬,\s_'’‘ʼ]/g, '').trim();
    if (!trimmed) return false;
    return /^-?0+(\.0+)?$/.test(trimmed);
  }
  return false;
}

function normalizeExternalNumericToCleanString(
  value: number | string | undefined | null,
  options: { allowNegative?: boolean; allowDecimal?: boolean; displayZero?: boolean }
): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    if (value === 0) return options.displayZero ? '0' : '';
    return String(value);
  }
  return sanitizeNumericInputString(value, options);
}

type MillionRialEntryMode = 'toman' | 'million_rial';

export interface MoneyInputProps {
  value: number | string | undefined | null;
  onValueChange: (numericValue: number, cleanString: string) => void;
  unit?: 'ریال' | 'میلیون ریال' | 'تومان';
  /**
   * Underlying persisted unit of `value` & `onValueChange` when `unit === 'میلیون ریال'`.
   * - `'میلیون ریال'` (default): parent stores million-rial directly.
   * - `'ریال'`: parent stores exact Rials (e.g. ProjectBudget / BudgetProposal) while UI displays & converts in million-rial.
   */
  storageUnit?: 'ریال' | 'میلیون ریال';
  showWords?: boolean;
  /**
   * When `unit === 'ریال'`, displays `معادل: ... تومان` with Persian 3-digit grouping right below the input (display-only).
   */
  showNumericToman?: boolean;
  compact?: boolean;
  inline?: boolean;
  allowNegative?: boolean;
  allowDecimal?: boolean;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  ariaLabel?: string;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  /** When true, numeric 0 renders as «۰» instead of empty string (distinguishes 0 vs unset) */
  displayZero?: boolean;
}

/**
 * Reusable monetary amount input:
 * - Always empty when unset or 0 and explicitly clears any default zero on focus.
 * - Formats live with Persian 3-digit grouping (`٬`) as the user types.
 * - When `unit === 'میلیون ریال'`, directly converts user input to million-rial on blur/Enter
 *   and displays ONLY the Toman equivalent (`معادل ... تومان`) directly underneath (never Rial).
 */
export const MoneyInput: React.FC<MoneyInputProps> = ({
  value,
  onValueChange,
  unit = 'ریال',
  storageUnit,
  showWords = true,
  showNumericToman = false,
  compact = false,
  inline = false,
  allowNegative = false,
  allowDecimal = false,
  placeholder = '',
  required = false,
  disabled = false,
  readOnly = false,
  ariaLabel,
  className = '',
  inputRef,
  displayZero = false,
}) => {
  const localRef = useRef<HTMLInputElement | null>(null);
  const [draftNegativeOnly, setDraftNegativeOnly] = useState(false);

  const isMillionRial = unit === 'میلیون ریال';
  const effectiveStorageUnit: 'ریال' | 'میلیون ریال' = isMillionRial
    ? storageUnit ?? 'میلیون ریال'
    : 'ریال';
  const effectiveAllowDecimal = allowDecimal || isMillionRial;

  const rawParentClean = draftNegativeOnly
    ? '-'
    : normalizeExternalNumericToCleanString(value, {
        allowNegative,
        allowDecimal: effectiveAllowDecimal,
        displayZero,
      });
  const rawParentNumeric =
    rawParentClean === '' || rawParentClean === '-' ? 0 : Number(rawParentClean);

  // Normalized million-rial representation regardless of whether parent stores Rials or million-rials
  const storedMillionRialNumeric =
    isMillionRial && effectiveStorageUnit === 'ریال'
      ? rialToMillionRial(rawParentNumeric)
      : rawParentNumeric;
  const storedMillionRialClean =
    rawParentClean === '-'
      ? '-'
      : isMillionRial && effectiveStorageUnit === 'ریال'
        ? formatCleanNumericString(storedMillionRialNumeric)
        : rawParentClean;

  const [entryMode, setEntryMode] = useState<MillionRialEntryMode>(() =>
    isMillionRial
      ? storedMillionRialClean && storedMillionRialClean !== '-'
        ? 'million_rial'
        : 'toman'
      : 'million_rial'
  );
  const [draftRaw, setDraftRaw] = useState<string | null>(null);
  const lastEmittedRef = useRef<string>(rawParentClean);

  useEffect(() => {
    if (value !== '' && value !== 0 && value !== undefined && value !== null) {
      setDraftNegativeOnly(false);
    }
  }, [value]);

  useEffect(() => {
    if (!isMillionRial) return;
    if (rawParentClean !== lastEmittedRef.current) {
      lastEmittedRef.current = rawParentClean;
      setDraftRaw(null);
      setEntryMode(
        storedMillionRialClean && storedMillionRialClean !== '-' ? 'million_rial' : 'toman'
      );
    }
  }, [rawParentClean, storedMillionRialClean, isMillionRial]);

  const activeClean =
    isMillionRial && entryMode === 'toman'
      ? draftRaw ??
        (Number.isFinite(storedMillionRialNumeric) && storedMillionRialNumeric !== 0
          ? formatCleanNumericString(millionRialToToman(storedMillionRialNumeric), 0)
          : '')
      : storedMillionRialClean;

  const displayValue = formatGroupedNumericString(activeClean);
  const activeNumeric =
    activeClean === '' || activeClean === '-' ? 0 : Number(activeClean);

  const emitMillionRialValue = (millionRialNum: number, millionRialStr: string) => {
    if (effectiveStorageUnit === 'ریال') {
      const rialNum =
        Number.isFinite(millionRialNum) && millionRialNum !== 0
          ? millionRialToRial(millionRialNum)
          : 0;
      const rialStr = rialNum !== 0 ? String(rialNum) : '';
      lastEmittedRef.current = rialStr;
      onValueChange(rialNum, rialStr);
    } else {
      const safeNum = Number.isFinite(millionRialNum) ? millionRialNum : 0;
      lastEmittedRef.current = millionRialStr;
      onValueChange(safeNum, millionRialStr);
    }
  };

  let wordsText = '';
  let conversionPreviewHint = '';
  if (isMillionRial) {
    if (entryMode === 'toman' && Number.isFinite(activeNumeric) && activeNumeric !== 0) {
      const convertedMillion = tomanToMillionRial(activeNumeric);
      const convertedStr = formatCleanNumericString(convertedMillion);
      wordsText = formatCurrencyWordsHelper(activeNumeric, 'تومان');
      if (convertedStr) {
        conversionPreviewHint = `ثبت خودکار: ${formatGroupedNumericString(convertedStr)} میلیون ریال`;
      }
    } else if (Number.isFinite(storedMillionRialNumeric) && storedMillionRialNumeric !== 0) {
      wordsText = formatCurrencyWordsHelper(storedMillionRialNumeric, 'میلیون ریال');
    }
  } else if (Number.isFinite(rawParentNumeric) && rawParentNumeric !== 0) {
    wordsText = formatCurrencyWordsHelper(rawParentNumeric, unit);
  }
  const numericTomanText =
    showNumericToman && unit === 'ریال'
      ? `معادل: ${formatTomanNumericFromRial(Number.isFinite(rawParentNumeric) ? rawParentNumeric : 0)}`
      : '';

  const resolvedPlaceholder =
    placeholder ||
    (isMillionRial
      ? entryMode === 'toman'
        ? 'مبلغ به تومان (مثلاً ۶۰٬۰۰۰٬۰۰۰٬۰۰۰)'
        : 'مبلغ به میلیون ریال (مثلاً ۶۰۰٬۰۰۰)'
      : '');

  const setMergedRef = (el: HTMLInputElement | null) => {
    localRef.current = el;
    if (typeof inputRef === 'function') {
      inputRef(el);
    } else if (inputRef && typeof inputRef === 'object' && 'current' in inputRef) {
      (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
    }
  };

  const commitConversionToMillionRial = () => {
    if (!isMillionRial || entryMode !== 'toman') return;
    if (storedMillionRialClean && storedMillionRialClean !== '-') {
      setDraftRaw(null);
      setEntryMode('million_rial');
    } else {
      setDraftRaw(null);
    }
  };

  const switchEntryMode = (nextMode: MillionRialEntryMode) => {
    if (!isMillionRial || nextMode === entryMode) return;
    if (nextMode === 'million_rial') {
      setDraftRaw(null);
      setEntryMode('million_rial');
    } else {
      const convertedBack =
        Number.isFinite(storedMillionRialNumeric) && storedMillionRialNumeric !== 0
          ? formatCleanNumericString(millionRialToToman(storedMillionRialNumeric), 0)
          : '';
      setDraftRaw(convertedBack);
      setEntryMode('toman');
    }
    window.requestAnimationFrame(() => {
      localRef.current?.focus();
    });
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    if (readOnly || disabled) return;
    if (isZeroLikeValue(value) || isZeroLikeValue(e.target.value)) {
      setDraftNegativeOnly(false);
      if (typeof value === 'string' && value.trim() !== '') {
        lastEmittedRef.current = '';
        onValueChange(0, '');
      }
      e.target.value = '';
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const allowDecForInput =
      isMillionRial && entryMode === 'toman' ? false : effectiveAllowDecimal;
    const selStart = e.target.selectionStart ?? raw.length;
    const prefixBeforeCaret = raw.slice(0, selStart);
    const sanitizedPrefix = sanitizeNumericInputString(prefixBeforeCaret, {
      allowNegative,
      allowDecimal: allowDecForInput,
    });
    const digitsBeforeCaret = sanitizedPrefix.replace(/[^0-9.]/g, '').length;
    const hadLeadingMinus = sanitizedPrefix.startsWith('-');

    const nextClean = sanitizeNumericInputString(raw, {
      allowNegative,
      allowDecimal: allowDecForInput,
    });
    if (nextClean === '-') {
      setDraftNegativeOnly(true);
      setDraftRaw(isMillionRial && entryMode === 'toman' ? '-' : null);
      lastEmittedRef.current = '';
      onValueChange(0, '');
      restoreCaretByDigitCount(localRef.current, '-', 0, true);
      return;
    }

    setDraftNegativeOnly(false);

    if (isMillionRial && entryMode === 'toman') {
      setDraftRaw(nextClean);
      const parsed = nextClean === '' ? 0 : Number(nextClean);
      const convertedNum =
        Number.isFinite(parsed) && parsed !== 0 ? tomanToMillionRial(parsed) : 0;
      const convertedStr = formatCleanNumericString(convertedNum);
      emitMillionRialValue(convertedNum, convertedStr);
    } else if (isMillionRial) {
      const nextNum = nextClean === '' ? 0 : Number(nextClean);
      emitMillionRialValue(Number.isFinite(nextNum) ? nextNum : 0, nextClean);
    } else {
      const nextNum = nextClean === '' ? 0 : Number(nextClean);
      lastEmittedRef.current = nextClean;
      onValueChange(Number.isFinite(nextNum) ? nextNum : 0, nextClean);
    }

    const nextFormatted = formatGroupedNumericString(nextClean);
    restoreCaretByDigitCount(localRef.current, nextFormatted, digitsBeforeCaret, hadLeadingMinus);
  };

  const inputEl = (
    <input
      ref={setMergedRef}
      type="text"
      dir="ltr"
      inputMode={effectiveAllowDecimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      required={required}
      disabled={disabled}
      readOnly={readOnly}
      value={displayValue}
      onFocus={handleFocus}
      onChange={handleChange}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && isMillionRial && entryMode === 'toman') {
          commitConversionToMillionRial();
        }
      }}
      onBlur={() => {
        if (draftNegativeOnly) setDraftNegativeOnly(false);
        commitConversionToMillionRial();
      }}
      placeholder={resolvedPlaceholder}
      aria-label={ariaLabel}
      title={wordsText || undefined}
      className={`text-right tabular-nums ${className}`}
    />
  );

  if (inline) {
    return <span className="inline-block align-baseline">{inputEl}</span>;
  }

  return (
    <div className={compact ? 'space-y-0.5' : 'space-y-1'}>
      {isMillionRial && !readOnly && !disabled && (
        <div
          className="inline-flex items-center gap-0.5 rounded-md border border-[#E2DDD0] bg-[#FAF8F3] p-0.5 text-[10px]"
          role="group"
          aria-label="واحد ورود مبلغ بودجه"
        >
          {(
            [
              { id: 'toman', label: 'ورود به تومان' },
              { id: 'million_rial', label: 'میلیون ریال' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => switchEntryMode(opt.id)}
              className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                entryMode === opt.id
                  ? 'bg-[#2E524E] text-[#FFFFFF]'
                  : 'text-[#5B6573] hover:bg-[#ECE7DA] hover:text-[#1D3250]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1">{inputEl}</div>
        {isMillionRial && !compact && (
          <span
            className={`shrink-0 text-[10.5px] font-medium whitespace-nowrap ${
              entryMode === 'toman' ? 'text-[#8B6215]' : 'text-[#5B6573]'
            }`}
          >
            {entryMode === 'toman' ? 'تومان' : 'میلیون ریال'}
          </span>
        )}
      </div>
      {numericTomanText && (
        <div
          dir="rtl"
          className={
            compact
              ? 'text-[10px] leading-4 font-medium text-[#2D6A4F] tabular-nums'
              : 'text-[11px] leading-4 font-semibold text-[#2D6A4F] tabular-nums'
          }
        >
          {numericTomanText}
        </div>
      )}
      {showWords && wordsText && (
        <div
          dir="rtl"
          className={
            compact
              ? 'text-[10px] leading-4 text-[#2D6A4F] break-words'
              : 'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-4 font-medium text-[#2D6A4F] break-words'
          }
          title={wordsText}
        >
          <span>{wordsText}</span>
          {conversionPreviewHint && (
            <span className="text-[10px] font-normal text-[#785616] tabular-nums">
              · {conversionPreviewHint}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export interface CleanNumericInputProps {
  value: number | string | undefined | null;
  onValueChange: (numericValue: number | undefined, cleanString: string) => void;
  min?: number;
  max?: number;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  groupDigits?: boolean;
  showWords?: boolean;
  compact?: boolean;
  inline?: boolean;
  unitLabel?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Clean general numeric input (counts, quantities, percentages, days, dynamic form numbers):
 * - Starts genuinely empty when unset or 0 and clears any default zero on focus.
 * - Formats live with 3-digit apostrophe grouping (e.g. ۱۰۰'۰۰۰'۰۰۰) while preserving caret position.
 * - Displays live Persian words underneath the field.
 */
export const CleanNumericInput: React.FC<CleanNumericInputProps> = ({
  value,
  onValueChange,
  min,
  max,
  allowDecimal = false,
  allowNegative = false,
  groupDigits = true,
  showWords = true,
  compact = false,
  inline = false,
  unitLabel,
  placeholder = '',
  required = false,
  disabled = false,
  readOnly = false,
  ariaLabel,
  className = '',
}) => {
  const localRef = useRef<HTMLInputElement | null>(null);
  const [decimalDraft, setDecimalDraft] = useState<string | null>(null);
  const externalClean = normalizeExternalNumericToCleanString(value, {
    allowNegative,
    allowDecimal,
  });
  const cleanStr = decimalDraft !== null ? decimalDraft : externalClean;
  const displayValue = groupDigits
    ? formatGroupedNumericString(cleanStr)
    : toPersianDigits(cleanStr);

  const parsedNum =
    cleanStr === '' || cleanStr === '-' || cleanStr === '.' ? NaN : Number(cleanStr);
  const wordsText =
    Number.isFinite(parsedNum) && parsedNum !== 0
      ? formatNumericWordsHelper(parsedNum, unitLabel)
      : '';

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    if (readOnly || disabled) return;
    if (isZeroLikeValue(value) || isZeroLikeValue(e.target.value)) {
      setDecimalDraft(null);
      if (typeof value === 'string' && value.trim() !== '') {
        onValueChange(undefined, '');
      }
      e.target.value = '';
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const selStart = e.target.selectionStart ?? raw.length;
    const sanitizedPrefix = sanitizeNumericInputString(raw.slice(0, selStart), {
      allowNegative,
      allowDecimal,
    });
    const digitsBeforeCaret = sanitizedPrefix.replace(/[^0-9.]/g, '').length;
    const hadLeadingMinus = sanitizedPrefix.startsWith('-');

    const nextClean = sanitizeNumericInputString(raw, {
      allowNegative,
      allowDecimal,
    });
    if (nextClean === '' || nextClean === '-') {
      setDecimalDraft(null);
      onValueChange(undefined, '');
      restoreCaretByDigitCount(localRef.current, '', 0, false);
      return;
    }

    const hasIncompleteDecimal =
      allowDecimal && (nextClean.endsWith('.') || /\.\d*0$/.test(nextClean));

    let num = Number(nextClean);
    if (!Number.isFinite(num)) {
      setDecimalDraft(null);
      onValueChange(undefined, '');
      return;
    }
    let finalStr = nextClean;
    if (typeof max === 'number' && num > max) {
      num = max;
      finalStr = String(max);
      setDecimalDraft(null);
    } else if (
      typeof min === 'number' &&
      num < min &&
      (!allowDecimal || !nextClean.endsWith('.'))
    ) {
      num = min;
      finalStr = min === 0 ? '' : String(min);
      setDecimalDraft(null);
    } else if (hasIncompleteDecimal) {
      setDecimalDraft(nextClean);
    } else {
      setDecimalDraft(null);
    }

    onValueChange(num, finalStr);
    const nextFormatted = groupDigits
      ? formatGroupedNumericString(hasIncompleteDecimal ? nextClean : finalStr)
      : toPersianDigits(hasIncompleteDecimal ? nextClean : finalStr);
    restoreCaretByDigitCount(localRef.current, nextFormatted, digitsBeforeCaret, hadLeadingMinus);
  };

  const inputEl = (
    <input
      ref={localRef}
      type="text"
      dir="ltr"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      required={required}
      disabled={disabled}
      readOnly={readOnly}
      value={displayValue}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={() => setDecimalDraft(null)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      title={wordsText || undefined}
      className={`text-right tabular-nums ${className}`}
    />
  );

  if (inline) {
    return <span className="inline-block align-baseline">{inputEl}</span>;
  }

  return (
    <div className={compact ? 'space-y-0.5' : 'space-y-1'}>
      {inputEl}
      {showWords && wordsText && (
        <div
          dir="rtl"
          className={
            compact
              ? 'truncate text-[10px] leading-4 text-[#2D6A4F]'
              : 'text-[11px] leading-4 font-medium text-[#2D6A4F]'
          }
          title={wordsText}
        >
          {wordsText}
        </div>
      )}
    </div>
  );
};
