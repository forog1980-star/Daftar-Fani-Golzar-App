import React, { useEffect, useId, useRef, useState } from 'react';
import { Person } from '../../types';
import {
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  millionRialToRial,
  millionRialToToman,
  rialToMillionRial,
  sanitizeNumericInputString,
  tomanToMillionRial,
} from '../../utils/format';

interface CodeTextFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Strictly preserves leading zeros and hyphens (e.g. "0045-21", "3040131072-21") as plain text.
 */
export const CodeTextField: React.FC<CodeTextFieldProps> = ({
  value,
  onChange,
  placeholder = 'کد متنی (مثلاً ۰۴۵-۲۱ یا 3040131072-21)',
  ariaLabel,
  className = '',
}) => (
  <input
    type="text"
    dir="ltr"
    inputMode="text"
    autoComplete="off"
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    aria-label={ariaLabel}
    className={`w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-right text-xs tabular-nums text-[#263448] placeholder:text-[#8E959C] focus:border-[#243B5A] focus:outline-none ${className}`}
  />
);

interface LetterNumberInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Accepts composite letters/numbers/slashes/hyphens verbatim (e.g. "۱۱/۱۲/۲۵۲ الف").
 */
export const LetterNumberInput: React.FC<LetterNumberInputProps> = ({
  value,
  onChange,
  placeholder = 'مثال: ۱۱/۱۲/۲۵۲ الف',
  ariaLabel,
  className = '',
}) => (
  <input
    type="text"
    dir="rtl"
    inputMode="text"
    autoComplete="off"
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    aria-label={ariaLabel}
    className={`w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-right text-xs text-[#263448] placeholder:text-[#8E959C] focus:border-[#243B5A] focus:outline-none ${className}`}
  />
);

type MillionRialEntryMode = 'toman' | 'million_rial';

interface FormattedMoneyStringInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  unitLabel?: string;
  /**
   * Underlying stored unit of `value` & `onChange` when `unitLabel` is million-rial.
   * Defaults to `'میلیون ریال'` for million-rial fields; pass `'ریال'` when the underlying row stores Rials.
   */
  storageUnit?: 'ریال' | 'میلیون ریال';
  ariaLabel?: string;
  className?: string;
}

function restoreFormattedCaret(
  el: HTMLInputElement | null,
  nextFormatted: string,
  digitsBeforeCaret: number
) {
  if (!el) return;
  let seen = 0;
  let targetPos = digitsBeforeCaret === 0 ? 0 : nextFormatted.length;
  if (digitsBeforeCaret > 0) {
    for (let i = 0; i < nextFormatted.length; i += 1) {
      if (/[0-9۰-۹.٫]/.test(nextFormatted[i])) seen += 1;
      if (seen === digitsBeforeCaret) {
        targetPos = i + 1;
        break;
      }
    }
  }
  window.requestAnimationFrame(() => {
    try {
      el.setSelectionRange(targetPos, targetPos);
    } catch {
      // ignore selection errors on unfocused/unmounted inputs
    }
  });
}

/**
 * Keeps empty values genuinely blank ("") instead of coercing to "0",
 * formats live with Persian 3-digit grouping separators (`٬`) while typing,
 * and shows readable Persian words underneath.
 *
 * When `unitLabel` includes "میلیون":
 * - Blank fields start in Toman entry mode (`ورود به تومان`) so the user enters the real budget
 *   (e.g. ۶۰٬۰۰۰٬۰۰۰٬۰۰۰ تومان) without manually counting zeros.
 * - Converts directly to `میلیون ریال` (`۶۰۰٬۰۰۰`) on blur or Enter, while keeping state synced
 *   immediately in either `'میلیون ریال'` or `'ریال'` (`storageUnit`).
 * - Displays ONLY the Toman equivalent (`معادل شصت میلیارد تومان`) directly underneath — never Rial.
 */
export const FormattedMoneyStringInput: React.FC<FormattedMoneyStringInputProps> = ({
  value,
  onChange,
  placeholder = '',
  unitLabel,
  storageUnit,
  ariaLabel,
  className = '',
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rawParentClean = sanitizeNumericInputString(value, { allowDecimal: true });
  const rawParentNumeric =
    rawParentClean && /^-?\d+(\.\d+)?$/.test(rawParentClean) ? Number(rawParentClean) : null;

  const unitKey: 'ریال' | 'میلیون ریال' | 'تومان' =
    unitLabel && unitLabel.includes('میلیون')
      ? 'میلیون ریال'
      : unitLabel && unitLabel.includes('تومان')
        ? 'تومان'
        : 'ریال';
  const isMillionRialField = unitKey === 'میلیون ریال';
  const effectiveStorageUnit: 'ریال' | 'میلیون ریال' = isMillionRialField
    ? storageUnit ?? 'میلیون ریال'
    : 'ریال';

  const storedMillionRialNumeric =
    rawParentNumeric !== null && Number.isFinite(rawParentNumeric)
      ? isMillionRialField && effectiveStorageUnit === 'ریال'
        ? rialToMillionRial(rawParentNumeric)
        : rawParentNumeric
      : null;

  const cleanStoredMillionRial =
    isMillionRialField && effectiveStorageUnit === 'ریال'
      ? storedMillionRialNumeric !== null && storedMillionRialNumeric !== 0
        ? formatCleanNumericString(storedMillionRialNumeric)
        : ''
      : rawParentClean;

  const [entryMode, setEntryMode] = useState<MillionRialEntryMode>(() =>
    isMillionRialField ? (cleanStoredMillionRial ? 'million_rial' : 'toman') : 'million_rial'
  );
  const [draftRaw, setDraftRaw] = useState<string | null>(null);
  const lastEmittedRef = useRef<string>(rawParentClean);

  // Sync cleanly if parent replaces `value` externally (e.g. reset or switching edited row)
  useEffect(() => {
    if (!isMillionRialField) return;
    if (rawParentClean !== lastEmittedRef.current) {
      lastEmittedRef.current = rawParentClean;
      setDraftRaw(null);
      setEntryMode(cleanStoredMillionRial ? 'million_rial' : 'toman');
    }
  }, [rawParentClean, cleanStoredMillionRial, isMillionRialField]);

  const activeClean =
    isMillionRialField && entryMode === 'toman'
      ? draftRaw ??
        (storedMillionRialNumeric &&
        Number.isFinite(storedMillionRialNumeric) &&
        storedMillionRialNumeric !== 0
          ? formatCleanNumericString(millionRialToToman(storedMillionRialNumeric), 0)
          : '')
      : cleanStoredMillionRial;

  const displayValue = formatGroupedNumericString(activeClean);

  const activeNumeric =
    activeClean && /^-?\d+(\.\d+)?$/.test(activeClean) ? Number(activeClean) : null;

  const activeUnitBadge = isMillionRialField
    ? entryMode === 'toman'
      ? 'تومان'
      : 'میلیون ریال'
    : unitLabel;

  const resolvedPlaceholder =
    placeholder ||
    (isMillionRialField
      ? entryMode === 'toman'
        ? 'مبلغ واقعی به تومان (مثلاً ۶۰٬۰۰۰٬۰۰۰٬۰۰۰)'
        : 'مبلغ به میلیون ریال (مثلاً ۶۰۰٬۰۰۰)'
      : '');

  const emitMillionRialString = (millionRialStr: string) => {
    if (effectiveStorageUnit === 'ریال') {
      const parsed = millionRialStr ? Number(millionRialStr) : 0;
      const rialStr =
        Number.isFinite(parsed) && parsed !== 0 ? String(millionRialToRial(parsed)) : '';
      lastEmittedRef.current = rialStr;
      onChange(rialStr);
    } else {
      lastEmittedRef.current = millionRialStr;
      onChange(millionRialStr);
    }
  };

  let wordsText = '';
  let conversionPreviewHint = '';
  if (isMillionRialField) {
    if (entryMode === 'toman' && activeNumeric && Number.isFinite(activeNumeric)) {
      const convertedStr = formatCleanNumericString(tomanToMillionRial(activeNumeric));
      wordsText = formatCurrencyWordsHelper(activeNumeric, 'تومان');
      if (convertedStr) {
        conversionPreviewHint = `ثبت خودکار: ${formatGroupedNumericString(convertedStr)} میلیون ریال`;
      }
    } else if (
      storedMillionRialNumeric !== null &&
      Number.isFinite(storedMillionRialNumeric) &&
      storedMillionRialNumeric !== 0
    ) {
      wordsText = formatCurrencyWordsHelper(storedMillionRialNumeric, 'میلیون ریال');
    }
  } else if (rawParentNumeric !== null && Number.isFinite(rawParentNumeric) && rawParentNumeric !== 0) {
    wordsText = formatCurrencyWordsHelper(rawParentNumeric, unitKey);
  }

  const commitConversionToMillionRial = () => {
    if (!isMillionRialField || entryMode !== 'toman') return;
    if (cleanStoredMillionRial) {
      setDraftRaw(null);
      setEntryMode('million_rial');
    } else {
      setDraftRaw(null);
    }
  };

  const switchEntryMode = (nextMode: MillionRialEntryMode) => {
    if (!isMillionRialField || nextMode === entryMode) return;
    if (nextMode === 'million_rial') {
      setDraftRaw(null);
      setEntryMode('million_rial');
    } else {
      const baseMillionRial =
        storedMillionRialNumeric !== null &&
        Number.isFinite(storedMillionRialNumeric) &&
        storedMillionRialNumeric !== 0
          ? storedMillionRialNumeric
          : 0;
      const convertedBack =
        baseMillionRial !== 0
          ? formatCleanNumericString(millionRialToToman(baseMillionRial), 0)
          : '';
      setDraftRaw(convertedBack);
      setEntryMode('toman');
    }
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  return (
    <div className="space-y-1">
      {isMillionRialField && (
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
          ).map((opt) => {
            const active = entryMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => switchEntryMode(opt.id)}
                className={`rounded px-2 py-0.5 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#2E524E] text-[#FFFFFF]'
                    : 'text-[#5B6573] hover:bg-[#ECE7DA] hover:text-[#1D3250]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          type="text"
          dir="ltr"
          inputMode="decimal"
          autoComplete="off"
          value={displayValue}
          onFocus={(e) => {
            const rawTrimmed = value.trim();
            if (rawTrimmed && rawParentClean === '') {
              lastEmittedRef.current = '';
              onChange('');
              e.target.value = '';
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && isMillionRialField && entryMode === 'toman') {
              commitConversionToMillionRial();
            }
          }}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw.trim() === '') {
              setDraftRaw(isMillionRialField && entryMode === 'toman' ? '' : null);
              lastEmittedRef.current = '';
              onChange('');
              return;
            }
            const allowDecimal = !isMillionRialField || entryMode === 'million_rial';
            const selStart = e.target.selectionStart ?? raw.length;
            const prefix = sanitizeNumericInputString(raw.slice(0, selStart), {
              allowDecimal,
            });
            const digitsBeforeCaret = prefix.replace(/[^0-9.]/g, '').length;
            const clean = sanitizeNumericInputString(raw, { allowDecimal });

            if (isMillionRialField && entryMode === 'toman') {
              setDraftRaw(clean);
              const parsed = clean ? Number(clean) : 0;
              const converted =
                Number.isFinite(parsed) && parsed !== 0
                  ? formatCleanNumericString(tomanToMillionRial(parsed))
                  : '';
              emitMillionRialString(converted);
            } else if (isMillionRialField) {
              emitMillionRialString(clean);
            } else {
              lastEmittedRef.current = clean;
              onChange(clean);
            }

            const nextFormatted = formatGroupedNumericString(clean);
            restoreFormattedCaret(inputRef.current, nextFormatted, digitsBeforeCaret);
          }}
          onBlur={commitConversionToMillionRial}
          placeholder={resolvedPlaceholder}
          aria-label={ariaLabel}
          title={wordsText || undefined}
          className={`min-w-0 flex-1 rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-right text-xs tabular-nums text-[#263448] placeholder:text-[#8E959C] focus:border-[#243B5A] focus:outline-none ${className}`}
        />
        {activeUnitBadge && (
          <span
            className={`shrink-0 text-[10.5px] font-medium whitespace-nowrap ${
              isMillionRialField && entryMode === 'toman' ? 'text-[#8B6215]' : 'text-[#5B6573]'
            }`}
          >
            {activeUnitBadge}
          </span>
        )}
      </div>

      {wordsText && (
        <div
          dir="rtl"
          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] leading-4 font-medium text-[#2D6A4F] break-words"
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

interface PersonRolePickerInputProps {
  value: string;
  onChange: (value: string) => void;
  people: Person[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Allows free manual entry OR quick suggestion selection from store.people.
 */
export const PersonRolePickerInput: React.FC<PersonRolePickerInputProps> = ({
  value,
  onChange,
  people,
  placeholder = 'نام شخص / پیمانکار...',
  ariaLabel,
  className = '',
}) => {
  const listId = useId();
  const activePeople = people.filter((p) => p.active);
  const candidates = activePeople.length > 0 ? activePeople : people;

  return (
    <div className="w-full">
      <input
        type="text"
        list={candidates.length > 0 ? listId : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs text-[#263448] placeholder:text-[#8E959C] focus:border-[#243B5A] focus:outline-none ${className}`}
      />
      {candidates.length > 0 && (
        <datalist id={listId}>
          {candidates.map((p) => (
            <option key={p.id} value={p.fullName}>
              {p.roleTitle ? `${p.fullName} — ${p.roleTitle}` : p.fullName}
            </option>
          ))}
        </datalist>
      )}
    </div>
  );
};
