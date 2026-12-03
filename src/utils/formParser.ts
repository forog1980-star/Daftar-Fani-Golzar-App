import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  FormFieldType,
  FormInlineFieldSpec,
  FormRowFieldSpec,
  FormSectionBlock,
  FormSignatureColumnSpec,
  FormTableColumn,
} from '../types';
import { generateId, toPersianDigits } from './format';

export interface ParsedFormImportResult {
  suggestedTitle: string;
  sourceFileName: string;
  blocks: FormSectionBlock[];
  /** Automatically recognized standard built-in official form format (replaces raw template directly) */
  matchedStandardKind?: 'official-statement-sheet' | 'cumulative-statement-sheet';
  stats: {
    headings: number;
    fields: number;
    tables: number;
    dividers: number;
    texts: number;
  };
}

// Recognizes Persian/English question-mark blanks (؟ / ؟؟؟ / ? / ???), ellipses (... / …), underscores (___), dashes, tatweel, and empty checkboxes
const BLANK_TOKEN_PATTERN =
  '(?:؟{2,}|\\?{2,}|\\.{3,}|…+|__{2,}|-{4,}|ـ{3,}|\\[[\\s\\u200c]*\\]|(?<=[:：]\\s*)[؟?]+(?=\\s|$))';
const BLANK_OR_ELLIPSIS_REGEX = new RegExp(BLANK_TOKEN_PATTERN);
const BLANK_GLOBAL_REGEX = new RegExp(BLANK_TOKEN_PATTERN, 'g');
const DIVIDER_ONLY_REGEX = /^[\s_\-─━═=•·*]{4,}$/;

// Inline approval/choice pairs commonly found in Persian administrative letters (e.g., HSE approval)
const INLINE_BINARY_CHOICE_REGEX =
  /(مورد\s+ت(?:أ|ائ|ای|ا|ئ)[یي]?د\s+م[یي][\s\u200c]*باشد)\s+(مورد\s+ت(?:أ|ائ|ای|ا|ئ)[یي]?د\s+نم[یي][\s\u200c]*باشد)/;

const SIGNATURE_ROLE_REGEX =
  /(ناظر|مدیریت\s+اداره|رئیس\s+دفتر|دفتر\s+مدیریت|سرپرست|مدیر\s*عامل|معاون|رئیس\s+امور|مسئول\s+امور|امضاء|امضا|کارشناس)/;

const SIGNATURE_SUBTITLE_ONLY_REGEX = /^(?:اسم\s+و\s+امضاء?|نام\s+و\s+امضاء?|امضاء?|مهر\s+و\s+امضاء?|؟{2,}|\?{2,}|\.{3,}|_{3,})$/;

function cleanLabelFromBlankLine(raw: string): string {
  return raw
    .replace(BLANK_GLOBAL_REGEX, '')
    .replace(/[:：]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function guessFieldType(
  contextBefore: string,
  contextAfter = ''
): Exclude<FormFieldType, 'table' | 'select' | 'checkbox'> {
  const before = contextBefore.trim();
  const after = contextAfter.trim();
  if (/به\s*حروف/.test(before)) return 'text';
  if (/تاریخ|دوره\s*کارکرد/.test(before)) return 'date';
  if (
    /مبلغ|ارزش\s*افزوده|جریمه|کسر\s*کار|کسرکار|اعتبار|هزینه|قیمت|پرداخت/.test(before) ||
    /^(?:ریال|تومان)\b/.test(after)
  ) {
    return 'currency';
  }
  if (/کد\s*بودجه|شماره|کد\s*پروژه|دستور\s*نامه/.test(before)) return 'text';
  if (/تعداد|مقدار|درصد/.test(before)) return 'number';
  if (/شرح|توضیح|نظر|ملاحظات|نتیجه/.test(before)) return 'textarea';
  return 'text';
}

function makeFieldKey(label: string, idx: number): string {
  const safe = label.replace(/[^\u0600-\u06FFa-zA-Z0-9]/g, '').slice(0, 14);
  return `fld_${idx}_${safe || 'item'}`;
}

function inferInlinePlaceholder(before: string, after: string, fieldType: FormFieldType): string {
  if (/به\s*حروف/.test(before)) return 'مبلغ به حروف';
  if (/کد\s*بودجه/.test(before)) return 'کد بودجه';
  if (/ارزش\s*افزوده/.test(after)) return 'ارزش افزوده';
  if (/جریمه/.test(after) || /جریمه/.test(before)) return 'مبلغ جریمه';
  if (/کسر\s*کار/.test(after)) return 'مبلغ کسر کار';
  if (fieldType === 'currency') return 'مبلغ (ریال)';
  if (fieldType === 'date') return 'تاریخ';
  return 'تکمیل کنید';
}

function inferInlineLabel(before: string, after: string, idx: number): string {
  if (/به\s*حروف/.test(before)) return 'مبلغ به حروف';
  if (/کد\s*بودجه/.test(before)) return 'کد بودجه';
  if (/ارزش\s*افزوده/.test(after)) return 'مبلغ ارزش افزوده';
  if (/جریمه/.test(after)) return 'مبلغ جریمه';
  if (/کسر\s*کار/.test(after)) return 'مبلغ کسر کار';
  if (/مبلغ/.test(before)) return `مبلغ (${idx})`;
  const words = before
    .replace(/[:：،,.؛()]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(-3)
    .join(' ');
  return words || `فیلد ${idx}`;
}

interface ExtractedDocxLine {
  rawText: string;
  align: 'right' | 'center' | 'left';
  isBold: boolean;
  pStyle: string;
  hasBorder: boolean;
}

/**
 * Extracts text from a <w:p> element while preserving <w:tab/> as '\t' and <w:br/> as '\n'.
 */
function extractParagraphLinesFromElement(pEl: Element): ExtractedDocxLine[] {
  const pStyle = pEl.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') ?? '';
  const hasBorder = pEl.getElementsByTagName('w:pBdr').length > 0;
  const isBold = pEl.getElementsByTagName('w:b').length > 0;
  const jcVal = pEl.getElementsByTagName('w:jc')[0]?.getAttribute('w:val') ?? '';
  const align: 'right' | 'center' | 'left' =
    jcVal === 'center' ? 'center' : jcVal === 'left' ? 'left' : 'right';

  const buffer: string[] = [];
  const walk = (node: Node) => {
    const name = node.nodeName;
    if (name === 'w:t') {
      buffer.push(node.textContent ?? '');
      return;
    }
    if (name === 'w:tab') {
      buffer.push('\t');
      return;
    }
    if (name === 'w:br' || name === 'w:cr') {
      buffer.push('\n');
      return;
    }
    if (name === 'w:pPr' || name === 'w:rPr') {
      return;
    }
    for (const child of Array.from(node.childNodes)) {
      walk(child);
    }
  };
  walk(pEl);

  const combined = buffer.join('');
  if (!combined.trim() && hasBorder) {
    return [{ rawText: '', align, isBold, pStyle, hasBorder: true }];
  }

  return combined.split('\n').map((line) => ({
    rawText: line,
    align,
    isBold,
    pStyle,
    hasBorder,
  }));
}

function splitVisualColumns(rawLine: string): string[] {
  // Split on one or more tabs OR 3+ consecutive spaces (common in Word signature & 2-col layouts)
  return rawLine
    .split(/\t+|\s{3,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function isSignatureColumnLine(line: ExtractedDocxLine, lineIndex: number): boolean {
  const trimmed = line.rawText.trim();
  if (!trimmed) return false;
  if (trimmed.length > 140) return false;
  // Don't mistake a letter body sentence or addressee ("مدیرعامل محترم سازمان", "معاون محترم ...") for a signature line
  if (
    /با\s+توجه\s+به|به\s+پیوست|با\s+سلام|با\s+عنایت\s+به|مقتضی\s+است/.test(trimmed) ||
    /محترم/.test(trimmed)
  ) {
    return false;
  }
  // Top document header lines (e.g. "مدیریت اداره گلزار شهدا" centered right under title) are headings, not signatures
  if (lineIndex <= 3 && line.align === 'center' && !BLANK_OR_ELLIPSIS_REGEX.test(trimmed)) {
    return false;
  }

  const cols = splitVisualColumns(trimmed);
  if (cols.length >= 2 && cols.length <= 4) {
    const allShort = cols.every((c) => c.length <= 65);
    const allRolesOrBlankRoles = cols.every((c) =>
      SIGNATURE_ROLE_REGEX.test(c.replace(BLANK_GLOBAL_REGEX, '').replace(/[:：]/g, ''))
    );
    const hasNoColon = cols.every((c) => !/[:：]/.test(c));
    const hasRole = cols.some((c) => SIGNATURE_ROLE_REGEX.test(c));
    const allSubtitles = cols.every((c) => SIGNATURE_SUBTITLE_ONLY_REGEX.test(c));
    if (allShort && (allRolesOrBlankRoles || (hasNoColon && hasRole) || allSubtitles)) {
      return true;
    }
  }

  // Single left-indented or single signatory line with colon + blank (e.g. "سرپرست اداره سلامت: ؟؟؟" or "مدیرعامل سازمان بهشت زهرا(س)")
  const leadingSpaces = line.rawText.match(/^[\t ]+/)?.[0].length ?? 0;
  if (cols.length === 1 && SIGNATURE_ROLE_REGEX.test(trimmed)) {
    if (leadingSpaces >= 4 || line.align === 'left') {
      return true;
    }
    if (
      /^(?:دفتر\s+مدیریت|سرپرست\s+اداره|مدیر\s*عامل|معاون\s+مالی|رئیس\s+امور)/.test(trimmed) &&
      !/محترم/.test(trimmed)
    ) {
      return true;
    }
  }
  return false;
}

function parseKeyValueSegment(
  segment: string,
  nextIdx: () => number
): FormRowFieldSpec | null {
  const colonIdx = segment.search(/[:：]/);
  if (colonIdx === -1) return null;
  const label = segment.slice(0, colonIdx).replace(/\s+/g, ' ').trim();
  const rest = segment.slice(colonIdx + 1).trim();
  if (!label) return null;

  // Check for range pattern: "؟؟؟ تا ؟؟؟" or "... تا ..."
  const rangeParts = rest.split(/\s+تا\s+/);
  if (
    rangeParts.length === 2 &&
    BLANK_OR_ELLIPSIS_REGEX.test(rangeParts[0]) &&
    BLANK_OR_ELLIPSIS_REGEX.test(rangeParts[1])
  ) {
    const startKey = makeFieldKey(`${label}_از`, nextIdx());
    const endKey = makeFieldKey(`${label}_تا`, nextIdx());
    return {
      key: startKey,
      label,
      fieldType: guessFieldType(label),
      placeholder: 'از تاریخ / مقدار',
      rangeEndKey: endKey,
      rangeEndLabel: 'تا',
    };
  }

  if (rest === '' || BLANK_OR_ELLIPSIS_REGEX.test(rest)) {
    const fType = guessFieldType(label, rest);
    return {
      key: makeFieldKey(label, nextIdx()),
      label,
      fieldType: fType,
      placeholder:
        fType === 'currency' ? 'مبلغ (ریال)' : fType === 'date' ? 'تاریخ' : label,
    };
  }

  return null;
}

function parseLinesToBlocks(
  lines: ExtractedDocxLine[],
  nextIdx: () => number,
  onFirstTitle?: (title: string) => void
): FormSectionBlock[] {
  const blocks: FormSectionBlock[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.rawText.trim();

    if (!trimmed) {
      if (line.hasBorder) {
        blocks.push({ id: generateId('blk'), kind: 'divider', label: 'جداکننده بخش' });
      }
      continue;
    }

    if (DIVIDER_ONLY_REGEX.test(trimmed)) {
      blocks.push({ id: generateId('blk'), kind: 'divider', label: 'خط جداکننده' });
      continue;
    }

    // 1. Check multi-column or indented signature lines (and merge optional subtitle/name line right below it)
    if (isSignatureColumnLine(line, i)) {
      const cols = splitVisualColumns(trimmed);
      // Skip orphan subtitle-only line if it wasn't consumed by a previous role line
      if (cols.every((c) => SIGNATURE_SUBTITLE_ONLY_REGEX.test(c))) {
        continue;
      }

      const sigColumns: FormSignatureColumnSpec[] = cols.map((colText) => {
        const cleanedRole = colText
          .replace(BLANK_GLOBAL_REGEX, '')
          .replace(/[:：]\s*$/, '')
          .trim();
        return {
          key: makeFieldKey(`sig_${cleanedRole}`, nextIdx()),
          roleTitle: cleanedRole || 'امضاءکننده',
          subtitle: 'اسم و امضاء',
        };
      });

      // Peek at next non-empty line to see if it holds subtitles ("اسم و امضاء") or default names ("محمد جواد تاجیک")
      let peekIdx = i + 1;
      while (peekIdx < lines.length && !lines[peekIdx].rawText.trim()) {
        peekIdx++;
      }
      if (peekIdx < lines.length) {
        const nextTrimmed = lines[peekIdx].rawText.trim();
        const nextCols = splitVisualColumns(nextTrimmed);
        const looksLikeSubtitleRow =
          nextCols.length > 0 &&
          nextCols.every((c) => SIGNATURE_SUBTITLE_ONLY_REGEX.test(c));
        const looksLikeSingleDefaultName =
          sigColumns.length === 1 &&
          nextCols.length === 1 &&
          nextTrimmed.length <= 40 &&
          !BLANK_OR_ELLIPSIS_REGEX.test(nextTrimmed) &&
          !/[:：]/.test(nextTrimmed) &&
          !SIGNATURE_ROLE_REGEX.test(nextTrimmed) &&
          !/با\s+سلام|با\s+توجه|مقتضی/.test(nextTrimmed) &&
          ((lines[peekIdx].rawText.match(/^[\t ]+/)?.[0].length ?? 0) >= 4 ||
            lines[peekIdx].align === 'left' ||
            lines[peekIdx].align === 'center');

        if (looksLikeSubtitleRow) {
          sigColumns.forEach((sc, idx) => {
            sc.subtitle = nextCols[idx] || nextCols[0] || 'اسم و امضاء';
          });
          i = peekIdx;
        } else if (looksLikeSingleDefaultName) {
          sigColumns[0].defaultName = nextTrimmed;
          sigColumns[0].subtitle = 'نام و امضاء';
          i = peekIdx;
        }
      }

      blocks.push({
        id: generateId('blk'),
        kind: 'signature-row',
        label: sigColumns.map((s) => s.roleTitle).join(' / '),
        align: sigColumns.length === 1 ? 'left' : 'center',
        signatureColumns: sigColumns,
        detectedFromPattern: true,
      });
      continue;
    }

    // 2. Check for 2-column paired key-value line (e.g. "صورت وضعیت شماره: ؟؟؟\t\tتاریخ قرارداد: ؟؟؟")
    const visualSegments = splitVisualColumns(trimmed);
    if (visualSegments.length >= 2 && visualSegments.length <= 3) {
      const parsedPair: FormRowFieldSpec[] = [];
      let allAreKeyValue = true;
      for (const seg of visualSegments) {
        const parsed = parseKeyValueSegment(seg, nextIdx);
        if (parsed) {
          parsedPair.push(parsed);
        } else {
          allAreKeyValue = false;
          break;
        }
      }
      if (allAreKeyValue && parsedPair.length >= 2) {
        blocks.push({
          id: generateId('blk'),
          kind: 'field-row',
          label: parsedPair.map((f) => f.label).join(' | '),
          rowFields: parsedPair,
          detectedFromPattern: true,
        });
        continue;
      }
    }

    // 3. Check for inline-blank official prose paragraph (contains blanks or binary approval choices inside text)
    const hasInlineBlanks = BLANK_OR_ELLIPSIS_REGEX.test(trimmed);
    const hasBinaryChoice = INLINE_BINARY_CHOICE_REGEX.test(trimmed);

    if (hasInlineBlanks || hasBinaryChoice) {
      // Check if it's purely a simple "Label: ؟؟؟" line (single key-value field)
      const singleKv =
        !hasBinaryChoice &&
        visualSegments.length === 1 &&
        trimmed.length <= 85 &&
        parseKeyValueSegment(trimmed, nextIdx);

      // Only treat as simple single field if the blank is purely at the end after a colon
      const colonPos = trimmed.search(/[:：]/);
      const isSimpleColonBlank =
        Boolean(singleKv) &&
        colonPos > 0 &&
        !BLANK_OR_ELLIPSIS_REGEX.test(trimmed.slice(0, colonPos)) &&
        trimmed.slice(colonPos + 1).replace(BLANK_GLOBAL_REGEX, '').replace(/تا/g, '').trim()
          .length === 0;

      if (isSimpleColonBlank && singleKv) {
        if (singleKv.rangeEndKey) {
          blocks.push({
            id: generateId('blk'),
            kind: 'field-row',
            label: singleKv.label,
            rowFields: [singleKv],
            detectedFromPattern: true,
          });
        } else {
          blocks.push({
            id: generateId('blk'),
            kind: 'field',
            label: singleKv.label,
            fieldKey: singleKv.key,
            fieldType: singleKv.fieldType,
            placeholder: singleKv.placeholder,
            align: line.align,
            detectedFromPattern: true,
          });
        }
        continue;
      }

      // Build verbatim inline-paragraph with {{key}} tokens right in place!
      const inlineFields: FormInlineFieldSpec[] = [];
      let templateText = trimmed;

      // Replace binary choice phrases first (e.g., "مورد تائید می باشد    مورد تائید نمی باشد")
      if (hasBinaryChoice) {
        templateText = templateText.replace(
          INLINE_BINARY_CHOICE_REGEX,
          (_match, opt1: string, opt2: string) => {
            const key = makeFieldKey('approval_choice', nextIdx());
            inlineFields.push({
              key,
              label: 'وضعیت تأیید',
              fieldType: 'select',
              options: [opt1.replace(/\s+/g, ' ').trim(), opt2.replace(/\s+/g, ' ').trim()],
            });
            return `{{${key}}}`;
          }
        );
      }

      // Replace every blank placeholder token (؟؟؟, ???, ..., ___, etc.) preserving exact surrounding text
      const matches = Array.from(templateText.matchAll(BLANK_GLOBAL_REGEX));
      let rebuilt = '';
      let cursor = 0;
      for (const m of matches) {
        const start = m.index ?? 0;
        const token = m[0];
        const before = templateText.slice(Math.max(0, start - 45), start);
        const after = templateText.slice(start + token.length, start + token.length + 35);
        const fType = guessFieldType(before, after);
        const seq = nextIdx();
        const label = inferInlineLabel(before, after, seq);
        const key = makeFieldKey(label, seq);
        const isWide = /به\s*حروف|شرح|موضوع/.test(before);
        inlineFields.push({
          key,
          label,
          fieldType: fType,
          placeholder: inferInlinePlaceholder(before, after, fType),
          widthHint: isWide ? 'lg' : fType === 'currency' ? 'md' : 'sm',
        });
        rebuilt += templateText.slice(cursor, start) + `{{${key}}}`;
        cursor = start + token.length;
      }
      rebuilt += templateText.slice(cursor);

      blocks.push({
        id: generateId('blk'),
        kind: 'inline-paragraph',
        label: inlineFields.map((f) => f.label).slice(0, 3).join('، ') || 'بند قابل تکمیل',
        content: rebuilt,
        align: line.align,
        isBold: line.isBold || undefined,
        inlineFields,
        detectedFromPattern: true,
      });
      continue;
    }

    // 4. Colon-only prompt line -> field
    if (/[:：]\s*$/.test(trimmed) && trimmed.length <= 70) {
      const label = cleanLabelFromBlankLine(trimmed) || `فیلد ${nextIdx()}`;
      blocks.push({
        id: generateId('blk'),
        kind: 'field',
        label,
        fieldKey: makeFieldKey(label, nextIdx()),
        fieldType: guessFieldType(label),
        align: line.align,
        detectedFromPattern: true,
      });
      continue;
    }

    // 5. Headings, official titles, salutations
    const isShortTitle =
      /Heading|Title|عنوان/i.test(line.pStyle) ||
      line.align === 'center' ||
      (line.isBold && trimmed.length < 95) ||
      /^(?:بسمه\s*تعالی|بسم\s*الله|فرم\s+|صورت[\s\u200c]*جلسه|رئیس\s+دفتر|مدیر\s*عامل\s+محترم|معاون\s+محترم|مسئول\s+امور|مدیریت\s+اداره)/.test(
        trimmed
      );

    if (isShortTitle) {
      if (
        onFirstTitle &&
        !/^بسمه\s*تعالی$|^بسم\s*الله/.test(trimmed) &&
        trimmed.length >= 6
      ) {
        onFirstTitle(trimmed);
      }
      blocks.push({
        id: generateId('blk'),
        kind: 'heading',
        label: trimmed,
        align:
          /^بسمه\s*تعالی$|^فرم\s+رسیدگی|^مدیریت\s+اداره\s+گلزار/.test(trimmed)
            ? 'center'
            : line.align,
      });
      continue;
    }

    // 6. Regular static text paragraph
    blocks.push({
      id: generateId('blk'),
      kind: 'text',
      label: 'متن رسمی فرم',
      content: trimmed,
      align: line.align,
      isBold: line.isBold || undefined,
    });
  }

  return blocks;
}

export async function parseFormFile(file: File): Promise<ParsedFormImportResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'docx') {
    return parseDocxToFormBlocks(file);
  }
  if (ext === 'xlsx' || ext === 'xls') {
    return parseExcelToFormBlocks(file);
  }
  throw new Error('فرمت فایل پشتیبانی نمی‌شود. لطفاً فایل Word (.docx) یا Excel (.xlsx) انتخاب کنید.');
}

async function parseDocxToFormBlocks(file: File): Promise<ParsedFormImportResult> {
  const buffer = await file.arrayBuffer();
  return parseDocxBufferToFormBlocks(buffer, file.name);
}

/**
 * Parses a Word (.docx) ArrayBuffer / Uint8Array into structured FormSectionBlocks.
 * Exported for direct automated verification as well as runtime file import.
 */
export async function parseDocxBufferToFormBlocks(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string
): Promise<ParsedFormImportResult> {
  const zip = await JSZip.loadAsync(buffer);
  const xmlText = await zip.file('word/document.xml')?.async('string');
  if (!xmlText) {
    throw new Error('ساختار داخلی فایل Word معتبر نیست (word/document.xml یافت نشد).');
  }

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  const body = xmlDoc.getElementsByTagName('w:body')[0];
  if (!body) {
    throw new Error('محتوای قابل استخراج در فایل Word یافت نشد.');
  }

  const blocks: FormSectionBlock[] = [];
  let suggestedTitle = fileName.replace(/\.docx$/i, '');
  let titleCaptured = false;
  let fieldCounter = 1;
  const nextIdx = () => fieldCounter++;
  const captureTitle = (candidate: string) => {
    if (!titleCaptured) {
      suggestedTitle = candidate;
      titleCaptured = true;
    }
  };

  let pendingLines: ExtractedDocxLine[] = [];
  const flushPendingLines = () => {
    if (pendingLines.length === 0) return;
    blocks.push(...parseLinesToBlocks(pendingLines, nextIdx, captureTitle));
    pendingLines = [];
  };

  const processElementContainer = (container: Element) => {
    for (const node of Array.from(container.childNodes)) {
      const tag = node.nodeName;

      if (tag === 'w:p') {
        pendingLines.push(...extractParagraphLinesFromElement(node as Element));
      } else if (tag === 'w:tbl') {
        flushPendingLines();
        const tblEl = node as Element;
        const directRows = Array.from(tblEl.childNodes).filter((n) => n.nodeName === 'w:tr') as Element[];
        if (directRows.length === 0) continue;

        const getDirectCells = (tr: Element) =>
          Array.from(tr.childNodes).filter((n) => n.nodeName === 'w:tc') as Element[];

        const firstRowCells = getDirectCells(directRows[0]);
        // Detect single-column boxed official form frame (e.g., 7 stacked boxes in 1-column table!)
        const isSingleColBoxFrame = directRows.every((tr) => getDirectCells(tr).length === 1);
        if (isSingleColBoxFrame) {
          directRows.forEach((tr, rIdx) => {
            if (rIdx > 0) {
              blocks.push({ id: generateId('blk'), kind: 'divider', label: `بخش ${rIdx + 1}` });
            }
            const tc = getDirectCells(tr)[0];
            processElementContainer(tc);
            flushPendingLines();
          });
          continue;
        }

        const extractCellLines = (tc: Element) =>
          Array.from(tc.childNodes)
            .filter((n) => n.nodeName === 'w:p')
            .flatMap((p) => extractParagraphLinesFromElement(p as Element))
            .map((l) => l.rawText.trim())
            .filter(Boolean);

        const extractRowTexts = (tr: Element) =>
          getDirectCells(tr).map((tc) => extractCellLines(tc).join(' ').trim());

        // Detect 2-column side-by-side form specification table (each cell contains multiple "Label: Value" lines!)
        if (directRows.length === 1 && firstRowCells.length === 2) {
          const leftLines = extractCellLines(firstRowCells[0]);
          const rightLines = extractCellLines(firstRowCells[1]);
          const maxLen = Math.max(leftLines.length, rightLines.length);
          const pairedRows: FormSectionBlock[] = [];
          let validPairs = 0;
          for (let k = 0; k < maxLen; k++) {
            const fields: FormRowFieldSpec[] = [];
            const rParsed = rightLines[k] ? parseKeyValueSegment(rightLines[k], nextIdx) : null;
            const lParsed = leftLines[k] ? parseKeyValueSegment(leftLines[k], nextIdx) : null;
            if (rParsed) fields.push(rParsed);
            if (lParsed) fields.push(lParsed);
            if (fields.length > 0) {
              validPairs++;
              pairedRows.push({
                id: generateId('blk'),
                kind: 'field-row',
                label: fields.map((f) => f.label).join(' | '),
                rowFields: fields,
                detectedFromPattern: true,
              });
            }
          }
          if (validPairs > 0) {
            blocks.push(...pairedRows);
            continue;
          }
        }

        // Detect 2-column key-value table (Label | Blank/؟؟؟)
        const isKeyValueTable =
          directRows.length >= 2 &&
          firstRowCells.length === 2 &&
          directRows.every((tr) => {
            const cells = extractRowTexts(tr);
            return (
              cells.length === 2 &&
              (cells[1] === '' || BLANK_OR_ELLIPSIS_REGEX.test(cells[1]))
            );
          });

        if (isKeyValueTable) {
          for (const tr of directRows) {
            const cells = extractRowTexts(tr);
            const label = cleanLabelFromBlankLine(cells[0] || `فیلد ${fieldCounter}`);
            if (!label) continue;
            blocks.push({
              id: generateId('blk'),
              kind: 'field',
              label,
              fieldKey: makeFieldKey(label, nextIdx()),
              fieldType: guessFieldType(label),
              detectedFromPattern: true,
            });
          }
          continue;
        }

        // Detect 4-column paired key-value table (Label1 | Blank1 | Label2 | Blank2)
        const isFourColKv =
          directRows.length >= 2 &&
          firstRowCells.length === 4 &&
          directRows.every((tr) => {
            const cells = extractRowTexts(tr);
            return (
              cells.length === 4 &&
              (cells[1] === '' || BLANK_OR_ELLIPSIS_REGEX.test(cells[1])) &&
              (cells[3] === '' || BLANK_OR_ELLIPSIS_REGEX.test(cells[3]))
            );
          });

        if (isFourColKv) {
          for (const tr of directRows) {
            const cells = extractRowTexts(tr);
            const l1 = cleanLabelFromBlankLine(cells[0]);
            const l2 = cleanLabelFromBlankLine(cells[2]);
            const rowFields: FormRowFieldSpec[] = [];
            if (l1) {
              rowFields.push({
                key: makeFieldKey(l1, nextIdx()),
                label: l1,
                fieldType: guessFieldType(l1),
              });
            }
            if (l2) {
              rowFields.push({
                key: makeFieldKey(l2, nextIdx()),
                label: l2,
                fieldType: guessFieldType(l2),
              });
            }
            if (rowFields.length > 0) {
              blocks.push({
                id: generateId('blk'),
                kind: 'field-row',
                label: rowFields.map((f) => f.label).join(' | '),
                rowFields,
                detectedFromPattern: true,
              });
            }
          }
          continue;
        }

        // Detect 1-row signature strip table
        if (directRows.length === 1 && firstRowCells.length >= 2 && firstRowCells.length <= 4) {
          const texts = extractRowTexts(directRows[0]).filter(Boolean);
          if (texts.length > 0 && texts.some((t) => SIGNATURE_ROLE_REGEX.test(t))) {
            const sigColumns: FormSignatureColumnSpec[] = texts.map((t) => {
              const role = t.replace(/اسم\s+و\s+امضاء?|نام\s+و\s+امضاء?/g, '').trim() || t;
              return {
                key: makeFieldKey(`sig_${role}`, nextIdx()),
                roleTitle: role,
                subtitle: 'اسم و امضاء',
              };
            });
            blocks.push({
              id: generateId('blk'),
              kind: 'signature-row',
              label: sigColumns.map((s) => s.roleTitle).join(' / '),
              signatureColumns: sigColumns,
              detectedFromPattern: true,
            });
            continue;
          }
        }

        // Standard multi-column data table (preserve date columns, pre-filled defaultRows, and totalRowLabel)
        const firstRow = extractRowTexts(directRows[0]).filter((c) => c.length > 0);
        const columns: FormTableColumn[] = (
          firstRow.length > 0 ? firstRow : ['شرح', 'مقدار', 'توضیحات']
        ).map((header, cIdx) => ({
          key: `col_${cIdx + 1}`,
          label: toPersianDigits(header || `ستون ${cIdx + 1}`),
          type: /تاریخ/.test(header)
            ? 'date'
            : /مبلغ|ریال|قیمت/.test(header)
              ? 'currency'
              : /تعداد|مقدار|ردیف/.test(header)
                ? 'number'
                : 'text',
        }));

        const defaultRows: Array<Record<string, string>> = [];
        let totalRowLabel: string | undefined;
        for (let rIdx = 1; rIdx < directRows.length; rIdx += 1) {
          const rawCells = extractRowTexts(directRows[rIdx]);
          const joined = rawCells.filter(Boolean).join(' ').trim();
          if (!joined) continue;
          const totalMatchCell = rawCells.find((cell) => /^جمع(\s+کل)?/.test(cell.trim()));
          if (totalMatchCell) {
            totalRowLabel = toPersianDigits(totalMatchCell.trim());
            continue;
          }
          const rowObj: Record<string, string> = {};
          columns.forEach((col, cIdx) => {
            const rawVal = (rawCells[cIdx] ?? '').trim();
            const isBlankPlaceholder =
              !rawVal ||
              BLANK_OR_ELLIPSIS_REGEX.test(rawVal) ||
              /^[؟?]+$/.test(rawVal) ||
              /^[-—–]+$/.test(rawVal);
            rowObj[col.key] = isBlankPlaceholder ? '' : toPersianDigits(rawVal);
          });
          defaultRows.push(rowObj);
        }

        blocks.push({
          id: generateId('blk'),
          kind: 'table',
          label: `جدول استخراج‌شده (${toPersianDigits(columns.length)} ستون)`,
          fieldKey: `tbl_${nextIdx()}`,
          columns,
          defaultRows: defaultRows.length > 0 ? defaultRows : undefined,
          totalRowLabel,
        });
      }
    }
  };

  processElementContainer(body);
  flushPendingLines();

  return summarizeParsedResult(suggestedTitle, fileName, blocks);
}

async function parseExcelToFormBlocks(file: File): Promise<ParsedFormImportResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('فایل اکسل دارای هیچ کاربرگی نیست.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

  const blocks: FormSectionBlock[] = [];
  let suggestedTitle = file.name.replace(/\.(xlsx|xls)$/i, '');
  let fieldCounter = 1;
  const nextIdx = () => fieldCounter++;

  let i = 0;
  while (i < matrix.length) {
    const rawRow = (matrix[i] || []).map((cell) => String(cell ?? '').trim());
    const nonEmpty = rawRow.filter((c) => c.length > 0);

    if (nonEmpty.length === 0) {
      i++;
      continue;
    }

    if (nonEmpty.length === 1) {
      const text = nonEmpty[0];
      if (DIVIDER_ONLY_REGEX.test(text)) {
        blocks.push({ id: generateId('blk'), kind: 'divider', label: 'جداکننده بخش' });
      } else if (BLANK_OR_ELLIPSIS_REGEX.test(text) || /[:：]\s*$/.test(text)) {
        const parsed = parseLinesToBlocks(
          [{ rawText: text, align: 'right', isBold: false, pStyle: '', hasBorder: false }],
          nextIdx
        );
        blocks.push(...parsed);
      } else {
        if (blocks.length === 0) suggestedTitle = text;
        blocks.push({
          id: generateId('blk'),
          kind: text.length < 85 ? 'heading' : 'text',
          label: text.length < 85 ? text : 'توضیحات',
          content: text.length >= 85 ? text : undefined,
        });
      }
      i++;
      continue;
    }

    // Detect 4-column paired key-value Excel row: [Label1, ؟؟؟/blank, Label2, ؟؟؟/blank]
    if (
      rawRow.length >= 4 &&
      rawRow[0] &&
      rawRow[2] &&
      (!rawRow[1] || BLANK_OR_ELLIPSIS_REGEX.test(rawRow[1]) || /^[؟?]+$/.test(rawRow[1])) &&
      (!rawRow[3] || BLANK_OR_ELLIPSIS_REGEX.test(rawRow[3]) || /^[؟?]+$/.test(rawRow[3]))
    ) {
      const l1 = cleanLabelFromBlankLine(rawRow[0]);
      const l2 = cleanLabelFromBlankLine(rawRow[2]);
      const pair: FormRowFieldSpec[] = [];
      if (l1) {
        pair.push({
          key: makeFieldKey(l1, nextIdx()),
          label: l1,
          fieldType: guessFieldType(l1),
          placeholder: l1,
        });
      }
      if (l2) {
        pair.push({
          key: makeFieldKey(l2, nextIdx()),
          label: l2,
          fieldType: guessFieldType(l2),
          placeholder: l2,
        });
      }
      if (pair.length > 0) {
        blocks.push({
          id: generateId('blk'),
          kind: 'field-row',
          label: pair.map((f) => f.label).join(' | '),
          rowFields: pair,
          detectedFromPattern: true,
        });
        i++;
        continue;
      }
    }

    // Detect Label + Blank/Dots/؟؟؟ pair row -> proposed field
    const firstNonEmptyIdx = rawRow.findIndex((c) => c.length > 0);
    const secondVal = rawRow[firstNonEmptyIdx + 1] ?? '';
    if (
      nonEmpty.length === 2 &&
      (BLANK_OR_ELLIPSIS_REGEX.test(secondVal) ||
        /^[؟?]+$/.test(secondVal) ||
        /[:：]\s*$/.test(rawRow[firstNonEmptyIdx]))
    ) {
      const label = cleanLabelFromBlankLine(rawRow[firstNonEmptyIdx]);
      blocks.push({
        id: generateId('blk'),
        kind: 'field',
        label: label || `فیلد ${fieldCounter}`,
        fieldKey: makeFieldKey(label || 'field', nextIdx()),
        fieldType: guessFieldType(label),
        detectedFromPattern: true,
      });
      i++;
      continue;
    }

    // Multi-column header -> Table block (preserving pre-filled rows & total row)
    if (nonEmpty.length >= 3) {
      const headerColIndices: number[] = [];
      const columns: FormTableColumn[] = [];
      rawRow.forEach((cell, colPos) => {
        if (!cell) return;
        headerColIndices.push(colPos);
        columns.push({
          key: `col_${columns.length + 1}`,
          label: toPersianDigits(cell),
          type: /تاریخ/.test(cell)
            ? 'date'
            : /مبلغ|ریال|قیمت/.test(cell)
              ? 'currency'
              : /تعداد|مقدار|ردیف/.test(cell)
                ? 'number'
                : 'text',
        });
      });
      const defaultRows: Array<Record<string, string>> = [];
      let totalRowLabel: string | undefined;
      i++;
      while (i < matrix.length) {
        const nextRow = (matrix[i] || []).map((c) => String(c ?? '').trim());
        const nextNonEmpty = nextRow.filter((c) => c.length > 0);
        if (nextNonEmpty.length === 0) break;
        const totalCell = nextNonEmpty.find((cell) => /^جمع(\s+کل)?/.test(cell));
        if (totalCell) {
          totalRowLabel = toPersianDigits(totalCell);
          i++;
          break;
        }
        if (nextNonEmpty.length === 1 && nextNonEmpty[0].length > 55) break;
        const rowObj: Record<string, string> = {};
        columns.forEach((col, cIdx) => {
          const rawVal = (nextRow[headerColIndices[cIdx]] ?? '').trim();
          const isBlankPlaceholder =
            !rawVal ||
            BLANK_OR_ELLIPSIS_REGEX.test(rawVal) ||
            /^[؟?]+$/.test(rawVal) ||
            /^[-—–]+$/.test(rawVal);
          rowObj[col.key] = isBlankPlaceholder ? '' : toPersianDigits(rawVal);
        });
        defaultRows.push(rowObj);
        i++;
      }
      blocks.push({
        id: generateId('blk'),
        kind: 'table',
        label: `جدول ${firstSheetName} (${toPersianDigits(columns.length)} ستون)`,
        fieldKey: `tbl_${nextIdx()}`,
        columns,
        defaultRows: defaultRows.length > 0 ? defaultRows : undefined,
        totalRowLabel,
      });
      continue;
    }

    // Pair of labels -> field-row
    const rowFields: FormRowFieldSpec[] = [];
    for (const cell of nonEmpty) {
      const label = cleanLabelFromBlankLine(cell);
      if (!label) continue;
      rowFields.push({
        key: makeFieldKey(label, nextIdx()),
        label,
        fieldType: guessFieldType(label),
      });
    }
    if (rowFields.length > 0) {
      blocks.push({
        id: generateId('blk'),
        kind: 'field-row',
        label: rowFields.map((f) => f.label).join(' | '),
        rowFields,
        detectedFromPattern: true,
      });
    }
    i++;
  }

  return summarizeParsedResult(suggestedTitle, file.name, blocks);
}

function detectStandardOfficialForm(
  suggestedTitle: string,
  blocks: FormSectionBlock[]
): 'official-statement-sheet' | 'cumulative-statement-sheet' | undefined {
  const combinedText = [
    suggestedTitle,
    ...blocks.map((b) =>
      [
        b.label,
        b.content,
        b.totalRowLabel,
        ...(b.rowFields ?? []).map((f) => f.label),
        ...(b.inlineFields ?? []).map((f) => f.label),
        ...(b.signatureColumns ?? []).map((s) => s.roleTitle),
        ...(b.columns ?? []).map((c) => c.label),
      ]
        .filter(Boolean)
        .join(' ')
    ),
  ].join(' ');

  const hasStatementTitle =
    /رسیدگی\s+به\s+صورت[\s\u200c]*وضعیت/.test(combinedText) ||
    (/صورت[\s\u200c]*وضعیت\s+شماره/.test(combinedText) &&
      /مبلغ\s+صورت[\s\u200c]*وضعیت\s+تجمیعی/.test(combinedText));
  const hasOfficialSignals =
    /ارزش\s+افزوده|کسر\s*کار|رئیس\s+دفتر\s+مدیریت|کد\s+بودجه|مدیریت\s+اداره\s+گلزار/.test(
      combinedText
    );
  if (hasStatementTitle && hasOfficialSignals) {
    return 'official-statement-sheet';
  }

  const hasCumulativeTitle = /صورت[\s\u200c]*وضعیت\s+تجمیعی/.test(combinedText);
  const hasCumulativeSignals =
    /جمع\s+کل\s+مبلغ\s+تجمیع|تاریخ\s+ارسال\s+صورت|ارسال\s+صورت[\s\u200c]*وضعیت\s+تجمیعی|شماره\s+صورت[\s\u200c]*وضعیت|تجمیع\s+صورت[\s\u200c]*وضعیت/.test(
      combinedText
    );
  if (hasCumulativeTitle && hasCumulativeSignals) {
    return 'cumulative-statement-sheet';
  }
  return undefined;
}

function summarizeParsedResult(
  suggestedTitle: string,
  sourceFileName: string,
  blocks: FormSectionBlock[]
): ParsedFormImportResult {
  const fieldCount = blocks.reduce((acc, b) => {
    if (b.kind === 'field') return acc + 1;
    if (b.kind === 'field-row') {
      return acc + (b.rowFields?.reduce((s, f) => s + (f.rangeEndKey ? 2 : 1), 0) ?? 0);
    }
    if (b.kind === 'inline-paragraph') return acc + (b.inlineFields?.length ?? 0);
    if (b.kind === 'signature-row') return acc + (b.signatureColumns?.length ?? 0);
    return acc;
  }, 0);

  const matchedStandardKind = detectStandardOfficialForm(suggestedTitle, blocks);

  return {
    suggestedTitle:
      matchedStandardKind === 'official-statement-sheet'
        ? 'فرم رسیدگی به صورت وضعیت'
        : matchedStandardKind === 'cumulative-statement-sheet'
          ? 'صورت وضعیت تجمیعی'
          : suggestedTitle,
    sourceFileName,
    blocks,
    matchedStandardKind,
    stats: {
      headings: blocks.filter((b) => b.kind === 'heading').length,
      fields: fieldCount,
      tables: blocks.filter((b) => b.kind === 'table').length,
      dividers: blocks.filter((b) => b.kind === 'divider').length,
      texts: blocks.filter((b) => b.kind === 'text' || b.kind === 'inline-paragraph').length,
    },
  };
}
