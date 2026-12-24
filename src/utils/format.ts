import {
  jalaliPartsToString,
  parseAnyDateToJalaliParts,
  parseAnyDateToLocalDate,
  parseJalaliDateTimeToIso,
  parseJalaliInputToIso,
  stripBidiControls,
  todayJalaliParts,
  toEnglishDigits,
} from './jalali';

export function generateId(prefix = 'rec'): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

export function getOrCreateDeviceId(): string {
  const key = 'daftar_fani_device_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = `dev_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

export function getDefaultDeviceName(): string {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '').toLowerCase();
  if (/android|iphone|ipad|mobile/.test(ua)) {
    return 'دستگاه موبایل دفتر فنی';
  }
  return 'رایانه دفتر فنی';
}

export function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const LRM = '\u200E';

export function todayJalaliFileStamp(): string {
  const { jy, jm, jd } = todayJalaliParts();
  return `${String(jy).padStart(4, '0')}-${String(jm).padStart(2, '0')}-${String(jd).padStart(2, '0')}`;
}

export function formatJalaliDatePlain(iso?: string): string {
  if (!iso || !iso.trim()) return '—';
  const parts = parseAnyDateToJalaliParts(iso);
  if (parts) {
    return toPersianDigits(jalaliPartsToString(parts));
  }
  return toPersianDigits(stripBidiControls(iso));
}

// Wraps Jalali YYYY/MM/DD in LRM marks so RTL engines (HTML, Excel, Canvas) NEVER invert it to DD/MM/YYYY;
// visually renders ۱۴۰۵/۰۸/۱۳ which reads right-to-left as روز (۱۳) / ماه (۰۸) / سال (۱۴۰۵).
export function formatJalaliDate(iso?: string): string {
  if (!iso || !iso.trim()) return '—';
  const parts = parseAnyDateToJalaliParts(iso);
  if (parts) {
    return `${LRM}${toPersianDigits(jalaliPartsToString(parts))}${LRM}`;
  }
  return toPersianDigits(stripBidiControls(iso));
}

export function formatJalaliDateTime(iso?: string): string {
  if (!iso || !iso.trim()) return '—';
  const clean = stripBidiControls(iso.trim());
  const parts = parseAnyDateToJalaliParts(clean);
  const jTimeMatch = toEnglishDigits(clean).match(
    /^1[2345]\d{2}[/-]\d{1,2}[/-]\d{1,2}[\s،,]+(\d{1,2}):(\d{2})/
  );
  if (parts && jTimeMatch) {
    const hh = String(Number(jTimeMatch[1])).padStart(2, '0');
    const mm = String(Number(jTimeMatch[2])).padStart(2, '0');
    return `${LRM}${toPersianDigits(jalaliPartsToString(parts))}${LRM}، ${LRM}${toPersianDigits(`${hh}:${mm}`)}${LRM}`;
  }
  const d = new Date(clean);
  if (parts && !Number.isNaN(d.getTime()) && /T|\d{1,2}:\d{2}/.test(clean)) {
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${LRM}${toPersianDigits(jalaliPartsToString(parts))}${LRM}، ${LRM}${toPersianDigits(`${hh}:${mm}`)}${LRM}`;
  }
  if (parts) {
    return `${LRM}${toPersianDigits(jalaliPartsToString(parts))}${LRM}`;
  }
  return toPersianDigits(clean);
}

const RTL_DATE_OR_TIME_TOKEN_REGEX =
  /([۰-۹0-9]{4}\/[۰-۹0-9]{1,2}\/[۰-۹0-9]{1,2}|[۰-۹0-9]{1,2}:[۰-۹0-9]{2}(?::[۰-۹0-9]{2})?)/g;

/**
 * Splits RTL Persian text into alternating Persian (RTL) and Date/Time (LTR) segments
 * so Word (.docx) exporters can set rightToLeft: false on dates/times and prevent Word from inverting ۱۴۰۵/۰۸/۱۳.
 */
export function splitRtlTextWithLtrTokens(text: string): Array<{ text: string; isLtr: boolean }> {
  const cleaned = stripBidiControls(text || '');
  if (!cleaned) return [{ text: '', isLtr: false }];
  const parts = cleaned.split(RTL_DATE_OR_TIME_TOKEN_REGEX);
  const out: Array<{ text: string; isLtr: boolean }> = [];
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i];
    if (!seg) continue;
    out.push({ text: seg, isLtr: i % 2 === 1 });
  }
  return out.length > 0 ? out : [{ text: cleaned, isLtr: false }];
}

/**
 * Wraps Jalali dates and HH:MM times inside already-HTML-escaped strings in an explicit LTR isolate span
 * so browsers, print preview, and PDF engines always render ۱۴۰۵/۰۸/۱۳ right-to-left as Day/Month/Year.
 */
export function wrapRtlDatesInHtml(escapedHtml: string): string {
  const cleaned = stripBidiControls(escapedHtml);
  return cleaned.replace(
    RTL_DATE_OR_TIME_TOKEN_REGEX,
    '<span dir="ltr" style="unicode-bidi:isolate;display:inline-block;">$1</span>'
  );
}

const SKIP_DEEP_DATE_KEYS = new Set([
  'dataUrl',
  'base64Data',
  'officialLogoDataUrl',
  'id',
  'projectId',
  'documentId',
  'actionId',
  'statementId',
  'paymentId',
  'amendmentId',
  'templateId',
  'sourceDeviceId',
  'updatedByDevice',
  'deviceId',
  'zipEntry',
  'mimeType',
  'fileName',
  'sourceLibraryId',
]);

const ISO_DATE_ONLY_STRICT = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_STRICT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})?$/;

function convertIsoStringToJalali(val: string): string {
  const trimmed = val.trim();
  const dtMatch = trimmed.match(ISO_DATETIME_STRICT);
  if (dtMatch) {
    const d = new Date(trimmed);
    if (!Number.isNaN(d.getTime())) {
      const parts = parseAnyDateToJalaliParts(trimmed);
      if (parts) {
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        return `${jalaliPartsToString(parts)} ${hh}:${mm}:${ss}`;
      }
    }
  }
  const dMatch = trimmed.match(ISO_DATE_ONLY_STRICT);
  if (dMatch) {
    const gy = Number(dMatch[1]);
    if (gy >= 1900 && gy <= 2200) {
      const parts = parseAnyDateToJalaliParts(trimmed);
      if (parts) {
        return jalaliPartsToString(parts);
      }
    }
  }
  return val;
}

/**
 * Recursively converts every Gregorian ISO date/datetime string inside an export object/array
 * into a clean Jalali (Shamsi) string (YYYY/MM/DD or YYYY/MM/DD HH:mm:ss) for JSON exports.
 */
export function convertDatesToJalaliDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return convertIsoStringToJalali(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => convertDatesToJalaliDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    if (value instanceof Date) {
      return convertIsoStringToJalali(value.toISOString()) as unknown as T;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SKIP_DEEP_DATE_KEYS.has(k)) {
        out[k] = v;
      } else {
        out[k] = convertDatesToJalaliDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

const JALALI_DATE_KEY_REGEX = /(?:date|at|deadline|periodstart|periodend)$/i;

function normalizeJalaliStringToIso(val: string, key?: string): string {
  const clean = toEnglishDigits(val.trim()).trim();
  // Always convert Jalali datetime ("1405/09/12 05:23:28") back to ISO timestamp
  if (/^1[2345]\d{2}[/-]\d{1,2}[/-]\d{1,2}[\s،,]+\d{1,2}:\d{2}(?::\d{2})?$/.test(clean)) {
    const isoDt = parseJalaliDateTimeToIso(clean);
    if (isoDt) return isoDt;
  }
  // Convert Jalali date ("1405/09/12") back to ISO YYYY-MM-DD for date-typed keys
  if (
    key &&
    (JALALI_DATE_KEY_REGEX.test(key) || key === 'from' || key === 'to') &&
    /^1[2345]\d{2}[/-]\d{1,2}[/-]\d{1,2}$/.test(clean)
  ) {
    const isoDate = parseJalaliInputToIso(clean);
    if (isoDate) return isoDate;
  }
  return val;
}

/**
 * Recursively normalizes incoming Jalali date/datetime fields from exported JSON/backup files
 * back to canonical internal ISO dates so sync deduplication, sorting, and date arithmetic remain exact.
 */
export function normalizeDatesFromJalaliDeep<T>(value: T, currentKey?: string): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return normalizeJalaliStringToIso(value, currentKey) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeDatesFromJalaliDeep(item, currentKey)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SKIP_DEEP_DATE_KEYS.has(k)) {
        out[k] = v;
      } else {
        out[k] = normalizeDatesFromJalaliDeep(v, k);
      }
    }
    return out as T;
  }
  return value;
}

export function toPersianDigits(value: string | number): string {
  const map: Record<string, string> = {
    '0': '۰',
    '1': '۱',
    '2': '۲',
    '3': '۳',
    '4': '۴',
    '5': '۵',
    '6': '۶',
    '7': '۷',
    '8': '۸',
    '9': '۹',
  };
  return String(value).replace(/[0-9]/g, (d) => map[d] ?? d);
}

export function toAsciiDigits(raw: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return String(raw ?? '')
    .replace(/[۰-۹]/g, (c) => String(persian.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String(arabic.indexOf(c)));
}

const PERSIAN_ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const PERSIAN_TEENS = [
  'ده',
  'یازده',
  'دوازده',
  'سیزده',
  'چهارده',
  'پانزده',
  'شانزده',
  'هفده',
  'هجده',
  'نوزده',
];
const PERSIAN_TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const PERSIAN_HUNDREDS = [
  '',
  'صد',
  'دویست',
  'سیصد',
  'چهارصد',
  'پانصد',
  'ششصد',
  'هفتصد',
  'هشتصد',
  'نهصد',
];
const PERSIAN_SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'هزار میلیارد', 'کوادریلیون'];

function threeDigitChunkToPersianWords(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(PERSIAN_HUNDREDS[h]);
  if (rem >= 10 && rem <= 19) {
    parts.push(PERSIAN_TEENS[rem - 10]);
  } else {
    const t = Math.floor(rem / 10);
    const o = rem % 10;
    if (t > 0) parts.push(PERSIAN_TENS[t]);
    if (o > 0) parts.push(PERSIAN_ONES[o]);
  }
  return parts.join(' و ');
}

export function numberToPersianWords(value: number): string {
  const rounded = Math.round(Number(value || 0));
  if (!Number.isFinite(rounded) || rounded === 0) return 'صفر';
  const negative = rounded < 0;
  let absVal = Math.abs(rounded);

  const scaleEntries: Array<{ scaleIdx: number; words: string }> = [];
  let scaleIdx = 0;

  while (absVal > 0 && scaleIdx < PERSIAN_SCALES.length) {
    const chunk = absVal % 1000;
    if (chunk > 0) {
      scaleEntries.unshift({
        scaleIdx,
        words: threeDigitChunkToPersianWords(chunk),
      });
    }
    absVal = Math.floor(absVal / 1000);
    scaleIdx++;
  }

  const hasBillion = scaleEntries.some((entry) => entry.scaleIdx === 3);
  const chunks = scaleEntries.map(({ scaleIdx: idx, words }) => {
    if (idx === 4 && hasBillion) {
      return `${words} هزار`;
    }
    const scale = PERSIAN_SCALES[idx];
    return scale ? `${words} ${scale}` : words;
  });

  const joined = chunks.join(' و ');
  return negative ? `منفی ${joined}` : joined;
}

/**
 * Normalizes raw user input (Persian/Arabic/ASCII digits) into a clean ASCII numeric string
 * without sticky leading zeros (e.g. "0500" -> "500").
 */
export function sanitizeNumericInputString(
  raw: string,
  options?: { allowNegative?: boolean; allowDecimal?: boolean }
): string {
  const allowNegative = Boolean(options?.allowNegative);
  const allowDecimal = Boolean(options?.allowDecimal);
  const ascii = toAsciiDigits(raw).replace(/[٬,\s_'’‘ʼ]/g, '').replace(/٫/g, '.');

  let negative = false;
  let rest = ascii;
  if (allowNegative && rest.startsWith('-')) {
    negative = true;
    rest = rest.slice(1);
  }
  rest = rest.replace(/-/g, '');

  if (allowDecimal) {
    const cleaned = rest.replace(/[^0-9.]/g, '');
    const dotIdx = cleaned.indexOf('.');
    let intPart = dotIdx >= 0 ? cleaned.slice(0, dotIdx) : cleaned;
    const decPart = dotIdx >= 0 ? cleaned.slice(dotIdx + 1).replace(/\./g, '') : '';
    if (intPart.length > 1) {
      intPart = intPart.replace(/^0+(?=\d)/, '');
    }
    if (dotIdx >= 0) {
      const normalizedInt = intPart === '' ? '0' : intPart;
      return `${negative ? '-' : ''}${normalizedInt}.${decPart}`;
    }
    if (intPart === '') return negative ? '-' : '';
    if (intPart === '0') return negative ? '-' : '';
    return `${negative ? '-' : ''}${intPart}`;
  }

  let digits = rest.replace(/[^0-9]/g, '');
  digits = digits.replace(/^0+/, '');
  if (!digits) return negative ? '-' : '';
  return `${negative ? '-' : ''}${digits}`;
}

/**
 * Formats a clean numeric string with the standard Persian thousands separator (U+066C)
 * and Persian digits (e.g. "100000000" -> "۱۰۰٬۰۰۰٬۰۰۰").
 */
export function formatGroupedNumericString(cleanNumeric: string): string {
  if (!cleanNumeric) return '';
  if (cleanNumeric === '-') return '-';
  const negative = cleanNumeric.startsWith('-');
  const unsigned = negative ? cleanNumeric.slice(1) : cleanNumeric;
  const dotIdx = unsigned.indexOf('.');
  const intPart = dotIdx >= 0 ? unsigned.slice(0, dotIdx) : unsigned;
  const decPart = dotIdx >= 0 ? `٫${unsigned.slice(dotIdx + 1)}` : '';
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return toPersianDigits(`${negative ? '-' : ''}${groupedInt}${decPart}`);
}

const PERSIAN_DECIMAL_UNITS = ['', 'دهم', 'صدم', 'هزارم', 'ده‌هزارم'];

/**
 * Produces a concise Persian-words readout for general numeric inputs (integers or decimals).
 */
export function formatNumericWordsHelper(
  value: number | undefined | null,
  unitLabel?: string
): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return '';

  const suffix = unitLabel ? ` ${unitLabel}` : '';
  if (Number.isInteger(num)) {
    return `${numberToPersianWords(num)}${suffix}`;
  }

  const negative = num < 0;
  const absStr = Math.abs(num).toFixed(4).replace(/\.?0+$/, '');
  const [intStr, fracStr = ''] = absStr.split('.');
  const intVal = Number(intStr || '0');
  const intWords = intVal === 0 ? 'صفر' : numberToPersianWords(intVal);

  if (!fracStr) {
    return `${negative ? 'منفی ' : ''}${intWords}${suffix}`;
  }

  const fracVal = Number(fracStr);
  const fracWords = numberToPersianWords(fracVal);
  const decUnit = PERSIAN_DECIMAL_UNITS[fracStr.length] || '';
  const combined = `${intWords} ممیز ${fracWords}${decUnit ? ` ${decUnit}` : ''}`;
  return `${negative ? 'منفی ' : ''}${combined}${suffix}`;
}

/**
 * Converts a finite number into a clean non-scientific ASCII numeric string (empty string for 0).
 */
export function formatCleanNumericString(value: number, maxDecimals = 6): string {
  if (!Number.isFinite(value) || value === 0) return '';
  const rounded = Number(value.toFixed(maxDecimals));
  if (!Number.isFinite(rounded) || rounded === 0) return '';
  return rounded.toFixed(maxDecimals).replace(/\.?0+$/, '');
}

/**
 * Exact Iranian currency unit conversions:
 * 1 Toman = 10 Rials
 * 1 Million Rials = 1,000,000 Rials = 100,000 Tomans
 * Example: 60,000,000,000 Tomans (60 Billion Tomans) = 600,000,000,000 Rials = 600,000 Million Rials.
 */
export function tomanToMillionRial(toman: number): number {
  if (!Number.isFinite(toman) || toman === 0) return 0;
  return Number((toman / 100_000).toFixed(6));
}

export function rialToMillionRial(rial: number): number {
  if (!Number.isFinite(rial) || rial === 0) return 0;
  return Number((rial / 1_000_000).toFixed(6));
}

export function millionRialToToman(millionRial: number): number {
  if (!Number.isFinite(millionRial) || millionRial === 0) return 0;
  return Math.round(millionRial * 100_000);
}

export function millionRialToRial(millionRial: number): number {
  if (!Number.isFinite(millionRial) || millionRial === 0) return 0;
  return Math.round(millionRial * 1_000_000);
}

/**
 * Formats a million-rial budget amount strictly as its Persian-words Toman equivalent
 * (e.g. 600,000 million rial -> "معادل شصت میلیارد تومان"). Never displays a Rial equivalent.
 */
export function formatTomanEquivalentFromMillionRial(
  millionRial: number | undefined | null
): string {
  const num = Number(millionRial);
  if (!Number.isFinite(num) || num === 0) return '';
  const tomans = num * 100_000;
  const roundedTomans = Math.round(tomans);
  if (Math.abs(roundedTomans) >= 1) {
    return `معادل ${numberToPersianWords(roundedTomans)} تومان`;
  }
  const fractional = formatNumericWordsHelper(tomans, 'تومان');
  return fractional ? `معادل ${fractional}` : '';
}

/**
 * Produces a concise Persian-words helper for monetary inputs so users always know the exact magnitude.
 * For million-rial budget fields, strictly shows ONLY the Toman equivalent (never Rial).
 */
export function formatCurrencyWordsHelper(
  amount: number | undefined | null,
  unit: 'ریال' | 'میلیون ریال' | 'تومان' = 'ریال'
): string {
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return '';

  if (unit === 'تومان') {
    if (!Number.isInteger(num)) {
      const fractional = formatNumericWordsHelper(num, 'تومان');
      return fractional ? `معادل ${fractional}` : '';
    }
    return `معادل ${numberToPersianWords(num)} تومان`;
  }

  if (unit === 'میلیون ریال') {
    return formatTomanEquivalentFromMillionRial(num);
  }

  const roundedRial = Math.round(num);
  const rialWords = `${numberToPersianWords(roundedRial)} ریال`;
  if (Math.abs(roundedRial) >= 10 && Math.abs(roundedRial) % 10 === 0) {
    return `${rialWords} — معادل ${numberToPersianWords(roundedRial / 10)} تومان`;
  }
  return rialWords;
}

export function formatAmount(amount: number | undefined | null): string {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('fa-IR').format(Math.round(num));
}

export function formatPercent(value: number | string | undefined | null): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const clean = sanitizeNumericInputString(raw, { allowNegative: true, allowDecimal: true });
  return clean ? `${formatGroupedNumericString(clean)}٪` : `${toPersianDigits(raw)}٪`;
}

export function formatRial(amount: number | undefined | null): string {
  return `${formatAmount(amount)} ریال`;
}

/**
 * Display-only conversion from Rial to Toman (Toman = Rial / 10)
 * formatted with Persian digits and 3-digit separator (`٬`).
 * Never mutates stored Rial values.
 */
export function formatTomanNumericFromRial(amount: number | undefined | null): string {
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return '۰ تومان';
  const toman = num / 10;
  const rounded = Math.round(toman);
  if (Math.abs(toman - rounded) < 1e-6) {
    const absFormatted = formatGroupedNumericString(String(Math.abs(rounded)));
    return `${rounded < 0 ? '-' : ''}${absFormatted || '۰'} تومان`;
  }
  const absStr = Math.abs(toman).toFixed(2).replace(/\.?0+$/, '');
  return `${toman < 0 ? '-' : ''}${formatGroupedNumericString(absStr)} تومان`;
}

export function formatNumber(value: number | undefined | null): string {
  return new Intl.NumberFormat('fa-IR').format(Number(value || 0));
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${toPersianDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toPersianDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

export function daysUntil(isoDate?: string): number | null {
  if (!isoDate) return null;
  const target = parseAnyDateToLocalDate(isoDate);
  if (!target) return null;
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = target.getTime();
  return Math.round((startTarget - startToday) / (1000 * 60 * 60 * 24));
}

export function isOverdue(dueDate?: string, status?: string): boolean {
  if (!dueDate) return false;
  if (status === 'تکمیل‌شده' || status === 'لغوشده') return false;
  const diff = daysUntil(dueDate);
  return diff !== null && diff < 0;
}

export function isUpcomingDeadline(dueDate?: string, status?: string, withinDays = 7): boolean {
  if (!dueDate) return false;
  if (status === 'تکمیل‌شده' || status === 'لغوشده') return false;
  const diff = daysUntil(dueDate);
  return diff !== null && diff >= 0 && diff <= withinDays;
}

export function sanitizeCsvOrXml(text: unknown): string {
  // Remove illegal XML 1.0 control characters (0x00-0x08, 0x0B, 0x0C, 0x0E-0x1F) so Excel/Word OOXML never breaks
  return String(text ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function computeRecordFingerprint(record: Record<string, unknown>): string {
  const clone = normalizeDatesFromJalaliDeep({ ...record });
  delete clone.createdAt;
  delete clone.updatedAt;
  delete clone.updatedByDevice;
  return JSON.stringify(clone);
}
