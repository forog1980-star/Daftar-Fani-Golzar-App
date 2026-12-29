import {
  formatGroupedNumericString,
  formatJalaliDate,
  numberToPersianWords,
  toAsciiDigits,
} from './format';

/**
 * Normalizes Persian/Arabic text, digits, half-spaces (ZWNJ), diacritics, and punctuation
 * so word-by-word searching works effortlessly regardless of keyboard layout or spacing.
 */
export function normalizePersianSearchText(input: unknown): string {
  if (input === null || input === undefined) return '';
  return toAsciiDigits(String(input))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Arabic diacritics & tatweel
    .replace(/[يیىئ]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[ةۀ]/g, 'ه')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/[\u200c\u200b\u00a0]/g, ' ') // ZWNJ, ZWSP, NBSP -> space
    .replace(/[،؛:!؟?()[\]{}«»"'`~|•·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Strips spaces, ZWNJ, hyphens, slashes, and commas so joined vs spaced spellings
 * (e.g. "صورت وضعیت" vs "صورت‌وضعیت" vs "صورتوضعیت", or "100,000,000" vs "100000000")
 * always match each other.
 */
export function compactPersianSearchText(normalized: string): string {
  return normalized.replace(/[\s٬,_.\-/\\]+/g, '');
}

/**
 * Converts a date string (ISO or Jalali) into multiple searchable tokens:
 * raw, Jalali padded (1405/02/05), Jalali unpadded (1405/2/5), dash form, and spaced year/month/day.
 */
export function indexableDateText(dateStr?: string | null): string {
  if (!dateStr || !String(dateStr).trim()) return '';
  const raw = String(dateStr).trim();
  const jalali = formatJalaliDate(raw);
  const jalaliAscii = toAsciiDigits(jalali);
  if (!jalaliAscii || jalaliAscii === '—') return raw;

  const parts = jalaliAscii.split(/[/-]/).filter(Boolean);
  const unpadded = parts.map((p) => p.replace(/^0+(?=\d)/, '')).join('/');
  const dashed = jalaliAscii.replace(/\//g, '-');
  const spaced = parts.join(' ');
  return `${raw} ${jalaliAscii} ${unpadded} ${dashed} ${spaced}`;
}

/**
 * Converts a numeric amount into multiple searchable representations:
 * plain digits (100000000), grouped (100,000,000), Persian words ("صد میلیون"),
 * and Toman equivalent words when divisible by 10.
 */
export function indexableAmountText(amount?: number | string | null): string {
  if (amount === undefined || amount === null || amount === '') return '';
  const cleaned = toAsciiDigits(String(amount)).replace(/[٬,\s_'’‘ʼ]/g, '');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num === 0) return '';
  const rounded = Math.round(num);
  const plain = String(rounded);
  const grouped = formatGroupedNumericString(plain);
  const commaGrouped = plain.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const words = numberToPersianWords(rounded);
  const tomanWords =
    Math.abs(rounded) >= 10 && Math.abs(rounded) % 10 === 0
      ? `${numberToPersianWords(rounded / 10)} تومان`
      : '';
  return `${plain} ${grouped} ${commaGrouped} ${words} ${tomanWords}`;
}

/**
 * Recursively collects searchable strings/numbers/dates from arbitrary nested objects/arrays
 * (such as dynamic FormSubmission values or 14/20-column organizational form rows).
 */
export function extractIndexableValues(value: unknown, maxDepth = 5): string {
  if (value === null || value === undefined || maxDepth < 0) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? `${value} ${indexableAmountText(value)}` : '';
  }
  if (typeof value === 'boolean') return value ? 'بله تایید' : '';
  if (Array.isArray(value)) {
    return value
      .map((item) => extractIndexableValues(item, maxDepth - 1))
      .filter(Boolean)
      .join(' ');
  }
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>)
      .map((val) => extractIndexableValues(val, maxDepth - 1))
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

export interface PreparedQuery {
  raw: string;
  normalized: string;
  compact: string;
  tokens: string[];
  compactTokens: string[];
}

export function prepareSearchQuery(query: string): PreparedQuery {
  const normalized = normalizePersianSearchText(query);
  if (!normalized) {
    return { raw: query, normalized: '', compact: '', tokens: [], compactTokens: [] };
  }
  const tokens = normalized.split(' ').filter(Boolean);
  const compactTokens = tokens
    .map((t) => compactPersianSearchText(t))
    .filter(Boolean);
  return {
    raw: query,
    normalized,
    compact: compactPersianSearchText(normalized),
    tokens,
    compactTokens,
  };
}

function tokenMatchesField(token: string, compactToken: string, normField: string, compactField: string): boolean {
  if (normField.includes(token)) return true;
  if (compactToken && compactField.includes(compactToken)) return true;

  // Support searching dates written with dashes or unpadded zeroes (e.g. 1405-2-5 -> 1405/2/5)
  if (/^\d{4}[/-]\d{1,2}([/-]\d{1,2})?$/.test(token)) {
    const slashToken = token.replace(/-/g, '/');
    const unpaddedSlash = slashToken
      .split('/')
      .map((p) => p.replace(/^0+(?=\d)/, ''))
      .join('/');
    if (normField.includes(slashToken) || normField.includes(unpaddedSlash)) return true;
  }

  // Support searching amounts with commas or Persian separators (e.g. 100,000,000 -> 100000000)
  const digitsOnly = token.replace(/[٬,]/g, '');
  if (digitsOnly !== token && /^\d+$/.test(digitsOnly)) {
    if (normField.includes(digitsOnly) || compactField.includes(digitsOnly)) return true;
  }

  return false;
}

/**
 * Computes bounded Damerau-Levenshtein distance (supports single adjacent transposition).
 * Returns maxDistance + 1 immediately when distance exceeds maxDistance.
 */
export function boundedEditDistance(a: string, b: string, maxDistance = 1): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDistance) return maxDistance + 1;
  if (la === 0) return lb <= maxDistance ? lb : maxDistance + 1;
  if (lb === 0) return la <= maxDistance ? la : maxDistance + 1;

  const dp: number[][] = Array.from({ length: la + 1 }, () => Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lb; j += 1) dp[0][j] = j;

  for (let i = 1; i <= la; i += 1) {
    let rowMin = maxDistance + 1;
    for (let j = 1; j <= lb; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDistance) return maxDistance + 1;
  }

  return dp[la][lb];
}

/**
 * Conservative typo matcher: only activates for non-numeric tokens of length >= 4
 * and allows at most 1 edit (insert, delete, substitute, or adjacent swap).
 */
export function isLimitedTypoMatch(token: string, normalizedField: string): boolean {
  if (!token || token.length < 4 || /^\d+$/.test(token)) return false;
  const words = normalizedField.split(' ');
  for (const word of words) {
    if (!word || word.length < 4 || /^\d+$/.test(word)) continue;
    if (Math.abs(word.length - token.length) > 1) continue;
    if (boundedEditDistance(token, word, 1) <= 1) return true;
  }
  return false;
}

export function tokenMatchesFieldWithTypo(
  token: string,
  compactToken: string,
  normField: string,
  compactField: string
): 'exact' | 'typo' | 'none' {
  if (tokenMatchesField(token, compactToken, normField, compactField)) return 'exact';
  if (isLimitedTypoMatch(token, normField)) return 'typo';
  return 'none';
}

/**
 * Simple boolean word-by-word Persian search matcher for local view filters
 * (ProjectsView, ActionsView, DocumentsView, BudgetView, etc.).
 */
export function matchesPersianSearch(
  query: string,
  fields: Array<unknown>
): boolean {
  const prepared = prepareSearchQuery(query);
  if (prepared.tokens.length === 0) return true;

  const combined = fields
    .filter((f) => f !== null && f !== undefined && f !== '')
    .map((f) => String(f))
    .join(' ');
  const norm = normalizePersianSearchText(combined);
  const compact = compactPersianSearchText(norm);

  if (prepared.compact && compact.includes(prepared.compact)) return true;
  return prepared.tokens.every((token, idx) =>
    tokenMatchesField(token, prepared.compactTokens[idx] ?? token, norm, compact)
  );
}

export interface SearchFieldBucket {
  label?: string;
  text: string;
  weight?: number;
}

export interface ScoredSearchMatch {
  matched: boolean;
  score: number;
  matchedLabels: string[];
}

/**
 * Scores a searchable item across weighted field buckets (title, meta, keywords, deep fields).
 * Every word in the query must appear somewhere across the item's fields (AND semantics),
 * while tolerating half-space/joined spellings, Persian/English digits, commas, and dates.
 */
export function scoreSearchBuckets(
  prepared: PreparedQuery,
  buckets: SearchFieldBucket[]
): ScoredSearchMatch {
  if (prepared.tokens.length === 0) {
    return { matched: true, score: 1, matchedLabels: [] };
  }

  const normalizedBuckets = buckets
    .filter((b) => b.text && b.text.trim())
    .map((b) => {
      const norm = normalizePersianSearchText(b.text);
      return {
        label: b.label,
        weight: b.weight ?? 10,
        norm,
        compact: compactPersianSearchText(norm),
      };
    });

  if (normalizedBuckets.length === 0) {
    return { matched: false, score: 0, matchedLabels: [] };
  }

  const fullNorm = normalizedBuckets.map((b) => b.norm).join(' ');
  const fullCompact = compactPersianSearchText(fullNorm);

  // Check whole-phrase compact match OR every individual token matching across combined haystack
  const phraseInCompact = Boolean(prepared.compact && fullCompact.includes(prepared.compact));
  if (!phraseInCompact) {
    for (let i = 0; i < prepared.tokens.length; i += 1) {
      const tok = prepared.tokens[i];
      const cTok = prepared.compactTokens[i] ?? tok;
      if (!tokenMatchesField(tok, cTok, fullNorm, fullCompact)) {
        return { matched: false, score: 0, matchedLabels: [] };
      }
    }
  }

  let score = 0;
  const matchedLabelsSet = new Set<string>();

  for (const bucket of normalizedBuckets) {
    let bucketHit = false;
    if (bucket.norm === prepared.normalized || (prepared.compact && bucket.compact === prepared.compact)) {
      score += bucket.weight * 8;
      bucketHit = true;
    } else if (
      bucket.norm.startsWith(prepared.normalized) ||
      (prepared.compact && bucket.compact.startsWith(prepared.compact))
    ) {
      score += bucket.weight * 5;
      bucketHit = true;
    } else if (
      bucket.norm.includes(prepared.normalized) ||
      (prepared.compact && bucket.compact.includes(prepared.compact))
    ) {
      score += bucket.weight * 3.5;
      bucketHit = true;
    } else {
      let tokenHits = 0;
      for (let i = 0; i < prepared.tokens.length; i += 1) {
        if (
          tokenMatchesField(
            prepared.tokens[i],
            prepared.compactTokens[i] ?? prepared.tokens[i],
            bucket.norm,
            bucket.compact
          )
        ) {
          tokenHits += 1;
        }
      }
      if (tokenHits > 0) {
        score += bucket.weight * tokenHits;
        bucketHit = true;
      }
    }

    if (bucketHit && bucket.label) {
      matchedLabelsSet.add(bucket.label);
    }
  }

  if (score === 0) {
    score = 5;
  }

  return {
    matched: true,
    score,
    matchedLabels: Array.from(matchedLabelsSet),
  };
}
