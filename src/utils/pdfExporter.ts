import { formatJalaliDate, todayIsoDate, toPersianDigits } from './format';
import type { SaveFileOutcome } from './platformBridge';

export interface PdfColumnSpecInput {
  label: string;
  widthChars?: number;
  kind?: string;
}

export interface PdfRasterPageInput {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  pageWidthPt: number;
  pageHeightPt: number;
}

export const PDF_A4_PORTRAIT_PT = { width: 595.28, height: 841.89 };
export const PDF_A4_LANDSCAPE_PT = { width: 841.89, height: 595.28 };

const encoder = new TextEncoder();

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Pure-TypeScript, offline PDF 1.4 binary builder wrapping one or more JPEG raster pages
 * via /DCTDecode XObject image streams. Works in both Browser and Node.js.
 */
export function buildPdfBytesFromRasterPages(pages: PdfRasterPageInput[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('حداقل یک صفحه برای ساخت فایل PDF لازم است.');
  }

  const objects: Array<{ id: number; chunks: Uint8Array[] }> = [];
  const pageIds: number[] = [];

  // Object 1: Catalog, Object 2: Pages (kids populated after building pages)
  let nextId = 3;
  const pageEntries: Array<{
    pageId: number;
    contentId: number;
    imgId: number;
    page: PdfRasterPageInput;
  }> = [];

  for (const page of pages) {
    const pageId = nextId++;
    const contentId = nextId++;
    const imgId = nextId++;
    pageIds.push(pageId);
    pageEntries.push({ pageId, contentId, imgId, page });
  }

  objects.push({
    id: 1,
    chunks: [encoder.encode('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')],
  });
  objects.push({
    id: 2,
    chunks: [
      encoder.encode(
        `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`
      ),
    ],
  });

  for (const entry of pageEntries) {
    const wPt = entry.page.pageWidthPt.toFixed(2);
    const hPt = entry.page.pageHeightPt.toFixed(2);
    const imgName = `Im${entry.pageId}`;
    const contentStream = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/${imgName} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);

    objects.push({
      id: entry.pageId,
      chunks: [
        encoder.encode(
          `${entry.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /${imgName} ${entry.imgId} 0 R >> >> /Contents ${entry.contentId} 0 R >>\nendobj\n`
        ),
      ],
    });

    objects.push({
      id: entry.contentId,
      chunks: [
        encoder.encode(`${entry.contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`),
        contentBytes,
        encoder.encode('\nendstream\nendobj\n'),
      ],
    });

    objects.push({
      id: entry.imgId,
      chunks: [
        encoder.encode(
          `${entry.imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${Math.round(entry.page.widthPx)} /Height ${Math.round(entry.page.heightPx)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${entry.page.jpegBytes.length} >>\nstream\n`
        ),
        entry.page.jpegBytes,
        encoder.encode('\nendstream\nendobj\n'),
      ],
    });
  }

  objects.sort((a, b) => a.id - b.id);

  const chunks: Uint8Array[] = [];
  const header = encoder.encode('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  chunks.push(header);
  let byteOffset = header.length;

  const offsets = new Map<number, number>();
  for (const obj of objects) {
    offsets.set(obj.id, byteOffset);
    for (const part of obj.chunks) {
      chunks.push(part);
      byteOffset += part.length;
    }
  }

  const xrefOffset = byteOffset;
  const maxId = objects[objects.length - 1].id;
  const xrefLines: string[] = [`xref\n0 ${maxId + 1}\n`, '0000000000 65535 f \n'];
  for (let id = 1; id <= maxId; id += 1) {
    const off = offsets.get(id) ?? 0;
    xrefLines.push(`${String(off).padStart(10, '0')} 00000 n \n`);
  }
  xrefLines.push(
    `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );
  chunks.push(encoder.encode(xrefLines.join('')));

  return concatUint8Arrays(chunks);
}

export function buildPdfBlobFromRasterPages(pages: PdfRasterPageInput[]): Blob {
  const bytes = buildPdfBytesFromRasterPages(pages);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: 'application/pdf' });
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export const DEFAULT_PDF_RENDER_SCALE = 2.4;

export function createHiResCanvas(
  widthPx: number,
  heightPx: number,
  renderScale: number = DEFAULT_PDF_RENDER_SCALE
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  if (typeof document === 'undefined') {
    throw new Error('ساخت PDF گرافیکی فقط در محیط مرورگر یا اپ پشتیبانی می‌شود.');
  }
  const safeScale =
    Number.isFinite(renderScale) && renderScale > 0
      ? Math.min(3, Math.max(1, renderScale))
      : DEFAULT_PDF_RENDER_SCALE;
  // Cap physical dimension at 4096px for universal WebView/GPU compatibility
  const maxDim = Math.max(widthPx, heightPx, 1);
  const clampedScale = Math.min(safeScale, 4096 / maxDim);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(widthPx * clampedScale));
  canvas.height = Math.max(1, Math.round(heightPx * clampedScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('بستر رسم گرافیکی مرورگر (Canvas 2D) برای تولید PDF در دسترس نیست.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(clampedScale, clampedScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.direction = 'rtl';
  return { canvas, ctx };
}

export function canvasToRasterPage(
  canvas: HTMLCanvasElement,
  pageSizePt: { width: number; height: number }
): PdfRasterPageInput {
  const dataUrl = canvas.toDataURL('image/jpeg', 0.98);
  return {
    jpegBytes: dataUrlToUint8Array(dataUrl),
    widthPx: canvas.width,
    heightPx: canvas.height,
    pageWidthPt: pageSizePt.width,
    pageHeightPt: pageSizePt.height,
  };
}

export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const cleaned = String(text ?? '').replace(/\r/g, '');
  if (!cleaned.trim()) return [];
  const rawParagraphs = cleaned.split('\n');
  const lines: string[] = [];

  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = '';
        }
        // Handle ultra-long unbroken tokens (e.g. long codes/URLs)
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export const PDF_FONT_FAMILY = '"Vazirmatn", "B Zar", "Tahoma", "Segoe UI", Arial, sans-serif';

export interface TablePdfColumn {
  label: string;
  weight?: number;
  align?: 'right' | 'center';
}

export interface TablePdfOptions {
  title: string;
  subtitle?: string;
  fiscalYear?: string;
  columns: TablePdfColumn[];
  rows: Array<Array<string | boolean>>;
  notes?: string;
  orientation?: 'landscape' | 'portrait';
  blankRowCountWhenEmpty?: number;
  headerColor?: string;
}

/**
 * Renders any RTL organizational/report table onto high-DPI A4 Canvas raster pages.
 */
export function buildTablePdfRasterPages(options: TablePdfOptions): PdfRasterPageInput[] {
  const isLandscape = (options.orientation ?? 'landscape') === 'landscape';
  const pageSizePt = isLandscape ? PDF_A4_LANDSCAPE_PT : PDF_A4_PORTRAIT_PT;
  const pageW = isLandscape ? 1684 : 1190;
  const pageH = isLandscape ? 1190 : 1684;
  const marginX = 44;
  const marginY = 42;
  const contentW = pageW - marginX * 2;
  const headerFill = options.headerColor || '#2E524E';

  const colCount = Math.max(1, options.columns.length);
  const totalWeight = options.columns.reduce((s, c) => s + (c.weight ?? 1), 0);
  const colWidths = options.columns.map((c) => ((c.weight ?? 1) / totalWeight) * contentW);

  // Measure page layout with temporary canvas
  const { ctx: measureCtx } = createHiResCanvas(10, 10);
  const baseFontSize = colCount >= 18 ? 14 : colCount >= 12 ? 16 : 19;
  const headerFontSize = colCount >= 18 ? 14 : colCount >= 12 ? 16 : 19;
  const lineHeight = Math.round(baseFontSize * 1.45);
  const headerLineHeight = Math.round(headerFontSize * 1.38);

  measureCtx.font = `bold ${headerFontSize}px ${PDF_FONT_FAMILY}`;
  const headerWrapped = options.columns.map((col, idx) =>
    wrapTextLines(measureCtx, col.label, Math.max(24, colWidths[idx] - 10))
  );
  const maxHeaderLines = Math.max(1, ...headerWrapped.map((l) => l.length));
  const tableHeaderH = Math.max(44, maxHeaderLines * headerLineHeight + 16);

  const normalizedRows: Array<Array<string>> =
    options.rows.length > 0
      ? options.rows.map((r) =>
          options.columns.map((_, idx) => {
            const v = r[idx];
            return typeof v === 'boolean' ? (v ? '✓' : '') : String(v ?? '');
          })
        )
      : Array.from({ length: options.blankRowCountWhenEmpty ?? 10 }, () =>
          options.columns.map(() => '')
        );

  measureCtx.font = `${baseFontSize}px ${PDF_FONT_FAMILY}`;
  const measuredRows = normalizedRows.map((cells) => {
    const wrappedCells = cells.map((text, idx) =>
      wrapTextLines(measureCtx, text, Math.max(24, colWidths[idx] - 10))
    );
    const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
    const rowH = Math.max(36, maxLines * lineHeight + 14);
    return { wrappedCells, rowH };
  });

  const footerH = 38;
  const notesText = options.notes ? `توضیحات: ${options.notes}` : '';
  const notesLines = notesText ? wrapTextLines(measureCtx, notesText, contentW - 20) : [];
  const notesBlockH = notesLines.length > 0 ? notesLines.length * (lineHeight + 2) + 22 : 0;

  const pages: PdfRasterPageInput[] = [];
  let rowCursor = 0;
  let pageNumber = 1;

  const drawPageHeader = (ctx: CanvasRenderingContext2D, isFirst: boolean): number => {
    let y = marginY;
    ctx.direction = 'rtl';
    ctx.fillStyle = headerFill;
    ctx.font = `bold 24px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(options.title, pageW - marginX, y);

    ctx.fillStyle = '#4A5568';
    ctx.font = `16px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'left';
    const metaParts = [
      options.fiscalYear ? `سال مالی: ${toPersianDigits(options.fiscalYear)}` : '',
      `تاریخ چاپ: ${formatJalaliDate(todayIsoDate())}`,
      !isFirst ? `صفحه ${toPersianDigits(pageNumber)}` : '',
    ].filter(Boolean);
    ctx.fillText(metaParts.join('  |  '), marginX, y + 4);

    y += 34;
    if (options.subtitle && isFirst) {
      ctx.fillStyle = '#5B6573';
      ctx.font = `15px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.fillText(options.subtitle, pageW - marginX, y);
      y += 24;
    }

    ctx.strokeStyle = headerFill;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(marginX, y);
    ctx.lineTo(pageW - marginX, y);
    ctx.stroke();
    y += 12;

    // Table column headers (RTL: col 0 on far right)
    let rightEdge = pageW - marginX;
    for (let idx = 0; idx < colCount; idx += 1) {
      const cw = colWidths[idx];
      const cellX = rightEdge - cw;
      ctx.fillStyle = headerFill;
      ctx.fillRect(cellX, y, cw, tableHeaderH);
      ctx.strokeStyle = '#223E3B';
      ctx.lineWidth = 1;
      ctx.strokeRect(cellX, y, cw, tableHeaderH);

      const lines = headerWrapped[idx];
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold ${headerFontSize}px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const totalTxtH = lines.length * headerLineHeight;
      const startY = y + tableHeaderH / 2 - totalTxtH / 2 + headerLineHeight / 2;
      lines.forEach((line, lineIdx) => {
        ctx.fillText(line, cellX + cw / 2, startY + lineIdx * headerLineHeight);
      });

      rightEdge = cellX;
    }

    return y + tableHeaderH;
  };

  while (rowCursor < measuredRows.length || pageNumber === 1) {
    const { canvas, ctx } = createHiResCanvas(pageW, pageH);
    let y = drawPageHeader(ctx, pageNumber === 1);
    const maxBodyBottom = pageH - marginY - footerH - (rowCursor === measuredRows.length ? notesBlockH : 0);

    let drawnAnyOnPage = false;
    while (rowCursor < measuredRows.length) {
      const mRow = measuredRows[rowCursor];
      const reserveNotes = rowCursor === measuredRows.length - 1 ? notesBlockH : 0;
      if (y + mRow.rowH + reserveNotes > pageH - marginY - footerH && drawnAnyOnPage) {
        break;
      }
      if (y + mRow.rowH > maxBodyBottom + notesBlockH && drawnAnyOnPage) {
        break;
      }

      let rightEdge = pageW - marginX;
      for (let idx = 0; idx < colCount; idx += 1) {
        const cw = colWidths[idx];
        const cellX = rightEdge - cw;
        ctx.fillStyle = rowCursor % 2 === 1 ? '#F7F5EE' : '#FFFFFF';
        ctx.fillRect(cellX, y, cw, mRow.rowH);
        ctx.strokeStyle = '#B8B0A0';
        ctx.lineWidth = 1;
        ctx.strokeRect(cellX, y, cw, mRow.rowH);

        const lines = mRow.wrappedCells[idx];
        if (lines.length > 0) {
          ctx.fillStyle = '#1E252B';
          ctx.font = `${baseFontSize}px ${PDF_FONT_FAMILY}`;
          const align = options.columns[idx]?.align ?? 'center';
          ctx.textBaseline = 'top';
          const textBlockH = lines.length * lineHeight;
          const startY = y + Math.max(6, (mRow.rowH - textBlockH) / 2);
          if (align === 'right') {
            ctx.textAlign = 'right';
            lines.forEach((line, lIdx) => {
              ctx.fillText(line, cellX + cw - 7, startY + lIdx * lineHeight);
            });
          } else {
            ctx.textAlign = 'center';
            lines.forEach((line, lIdx) => {
              ctx.fillText(line, cellX + cw / 2, startY + lIdx * lineHeight);
            });
          }
        }

        rightEdge = cellX;
      }

      y += mRow.rowH;
      rowCursor += 1;
      drawnAnyOnPage = true;
    }

    // Draw notes on last page
    if (rowCursor >= measuredRows.length && notesLines.length > 0) {
      const boxY = y + 10;
      const boxH = notesBlockH - 10;
      ctx.fillStyle = '#FAF8F3';
      ctx.fillRect(marginX, boxY, contentW, boxH);
      ctx.strokeStyle = '#D4CEBF';
      ctx.lineWidth = 1;
      ctx.strokeRect(marginX, boxY, contentW, boxH);
      ctx.fillStyle = '#334155';
      ctx.font = `${baseFontSize}px ${PDF_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      notesLines.forEach((ln, lIdx) => {
        ctx.fillText(ln, pageW - marginX - 10, boxY + 8 + lIdx * (lineHeight + 2));
      });
    }

    // Page footer
    ctx.fillStyle = '#64748B';
    ctx.font = `14px ${PDF_FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('مدیریت اداره گلزار شهدا — خروجی استاندارد PDF', pageW - marginX, pageH - 18);
    ctx.textAlign = 'left';
    ctx.fillText(`صفحه ${toPersianDigits(pageNumber)}`, marginX, pageH - 18);

    pages.push(canvasToRasterPage(canvas, pageSizePt));
    if (rowCursor >= measuredRows.length) break;
    pageNumber += 1;
  }

  return pages;
}

/**
 * Renders any RTL organizational/report table directly onto high-DPI A4 Canvas pages
 * and returns a genuine downloadable PDF 1.4 Blob.
 */
export function buildTablePdfBlob(options: TablePdfOptions): Blob {
  return buildPdfBlobFromRasterPages(buildTablePdfRasterPages(options));
}

export interface OfficialStatementPdfRenderModel {
  headerLines: [string, string, string];
  isBlankTemplate: boolean;
  box1RightLines: Array<{ label: string; value: string }>;
  box1LeftLines: Array<{ label: string; value: string }>;
  box2: {
    heading: string;
    body: string;
    signatures: Array<{ role: string; nameLine: string }>;
  };
  box3: {
    heading: string;
    greeting: string;
    body: string;
    signatoryTitle: string;
    signatorySub: string;
  };
  box4: {
    heading: string;
    bodyBeforeOptions: string;
    approvedMark: string;
    rejectedMark: string;
    bodyAfterOptions: string;
    signatoryTitle: string;
    signatoryName: string;
  };
  box5: {
    recipients: [string, string];
    body: string;
    signatoryTitle: string;
    signatoryName: string;
  };
  box6: {
    heading: string;
    body: string;
    signatures: Array<{ role: string; nameLine: string }>;
  };
  box7: {
    heading: string;
    body: string;
    signatoryTitle: string;
    signatoryName: string;
  };
}

/**
 * Renders the exact 7-Box A4 Portrait Organizational Statement Replica directly to a PDF 1.4 Blob.
 */
export function buildOfficialStatementPdfBlobFromModel(model: OfficialStatementPdfRenderModel): Blob {
  const pageW = 1190;
  const pageH = 1684;
  const marginX = 56;
  const marginY = 48;
  const contentW = pageW - marginX * 2;
  const { canvas, ctx } = createHiResCanvas(pageW, pageH);

  let y = marginY;
  ctx.direction = 'rtl';
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  ctx.font = `bold 20px ${PDF_FONT_FAMILY}`;
  ctx.fillText(model.headerLines[0], pageW / 2, y);
  y += 28;
  ctx.font = `bold 24px ${PDF_FONT_FAMILY}`;
  ctx.fillText(model.headerLines[1], pageW / 2, y);
  y += 32;
  ctx.font = `bold 20px ${PDF_FONT_FAMILY}`;
  ctx.fillText(model.headerLines[2], pageW / 2, y);
  y += 34;

  const boxTopStart = y;
  const innerPadX = 16;
  const innerPadY = 12;
  const bodyFont = `18px ${PDF_FONT_FAMILY}`;
  const boldFont = `bold 18px ${PDF_FONT_FAMILY}`;
  const subFont = `16px ${PDF_FONT_FAMILY}`;
  const lineH = 30;

  const drawParagraph = (text: string, xRight: number, startY: number, maxW: number): number => {
    ctx.font = bodyFont;
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const lines = wrapTextLines(ctx, text, maxW);
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, xRight, startY + idx * lineH);
    });
    return startY + Math.max(1, lines.length) * lineH;
  };

  const measureParagraphH = (text: string, maxW: number): number => {
    ctx.font = bodyFont;
    const lines = wrapTextLines(ctx, text, maxW);
    return Math.max(1, lines.length) * lineH;
  };

  // Helper to stroke outer section rectangle & return next Y
  const strokeBox = (topY: number, bottomY: number) => {
    ctx.strokeStyle = '#1F2937';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(marginX, topY, contentW, bottomY - topY);
  };

  // --- Box 1: 6 right-column metadata lines + 6 left-column metadata lines ---
  {
    const bTop = y;
    let bY = bTop + innerPadY;
    const halfW = (contentW - innerPadX * 3) / 2;
    const rightColX = pageW - marginX - innerPadX;
    const leftColX = marginX + innerPadX + halfW;

    for (let i = 0; i < 6; i += 1) {
      const rItem = model.box1RightLines[i];
      const lItem = model.box1LeftLines[i];
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#111827';

      if (rItem) {
        ctx.font = boldFont;
        ctx.fillText(rItem.label, rightColX, bY);
        const lw = ctx.measureText(rItem.label + ' ').width;
        ctx.font = bodyFont;
        ctx.fillText(rItem.value, rightColX - lw, bY, halfW - lw);
      }
      if (lItem) {
        ctx.font = boldFont;
        ctx.fillText(lItem.label, leftColX, bY);
        const lw = ctx.measureText(lItem.label + ' ').width;
        ctx.font = bodyFont;
        ctx.fillText(lItem.value, leftColX - lw, bY, halfW - lw);
      }
      bY += 32;
    }
    const bBottom = bY + 6;
    strokeBox(bTop, bBottom);
    y = bBottom;
  }

  // --- Box 2: رئیس دفتر مدیریت سازمان + 3-col signatures ---
  {
    const bTop = y;
    let bY = bTop + innerPadY;
    ctx.font = boldFont;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box2.heading, pageW - marginX - innerPadX, bY);
    bY += 32;
    bY = drawParagraph(model.box2.body, pageW - marginX - innerPadX, bY, contentW - innerPadX * 2);
    bY += 14;

    const colW = (contentW - innerPadX * 2) / 3;
    model.box2.signatures.forEach((sig, idx) => {
      const centerX = pageW - marginX - innerPadX - colW * idx - colW / 2;
      ctx.textAlign = 'center';
      ctx.font = boldFont;
      ctx.fillStyle = '#111827';
      ctx.fillText(sig.role, centerX, bY);
      ctx.font = subFont;
      ctx.fillStyle = '#4B5563';
      ctx.fillText(sig.nameLine, centerX, bY + 26);
    });
    const bBottom = bY + 58;
    strokeBox(bTop, bBottom);
    y = bBottom;
  }

  // --- Box 3: مدیر عامل محترم سازمان ---
  {
    const bTop = y;
    let bY = bTop + innerPadY;
    ctx.font = boldFont;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box3.heading, pageW - marginX - innerPadX, bY);
    bY += 30;
    ctx.font = bodyFont;
    ctx.fillText(model.box3.greeting, pageW - marginX - innerPadX, bY);
    bY += 28;
    bY = drawParagraph(model.box3.body, pageW - marginX - innerPadX, bY, contentW - innerPadX * 2);
    bY += 10;

    const sigCenterX = marginX + contentW * 0.22;
    ctx.textAlign = 'center';
    ctx.font = boldFont;
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box3.signatoryTitle, sigCenterX, bY);
    ctx.font = subFont;
    ctx.fillStyle = '#4B5563';
    ctx.fillText(model.box3.signatorySub, sigCenterX, bY + 26);

    const bBottom = bY + 56;
    strokeBox(bTop, bBottom);
    y = bBottom;
  }

  // --- Box 4: سرپرست محترم اداره HSE ---
  {
    const bTop = y;
    let bY = bTop + innerPadY;
    ctx.font = boldFont;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box4.heading, pageW - marginX - innerPadX, bY);
    bY += 30;
    const hseLine = `${model.box4.bodyBeforeOptions} مورد تائید می باشد ${model.box4.approvedMark}  مورد تائید نمی باشد ${model.box4.rejectedMark} ${model.box4.bodyAfterOptions}`;
    bY = drawParagraph(hseLine, pageW - marginX - innerPadX, bY, contentW - innerPadX * 2);
    bY += 10;

    const sigCenterX = marginX + contentW * 0.22;
    ctx.textAlign = 'center';
    ctx.font = boldFont;
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box4.signatoryTitle, sigCenterX, bY);
    ctx.font = subFont;
    ctx.fillStyle = '#4B5563';
    ctx.fillText(model.box4.signatoryName, sigCenterX, bY + 26);

    const bBottom = bY + 56;
    strokeBox(bTop, bBottom);
    y = bBottom;
  }

  // --- Box 5: مدیریت مالی / معاونت برنامه ریزی + مدیر عامل ---
  {
    const bTop = y;
    let bY = bTop + innerPadY;
    ctx.font = boldFont;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box5.recipients[0], pageW - marginX - innerPadX, bY);
    bY += 28;
    ctx.fillText(model.box5.recipients[1], pageW - marginX - innerPadX, bY);
    bY += 30;
    bY = drawParagraph(model.box5.body, pageW - marginX - innerPadX, bY, contentW - innerPadX * 2);
    bY += 10;

    const sigCenterX = marginX + contentW * 0.22;
    ctx.textAlign = 'center';
    ctx.font = boldFont;
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box5.signatoryTitle, sigCenterX, bY);
    ctx.fillText(model.box5.signatoryName, sigCenterX, bY + 26);

    const bBottom = bY + 56;
    strokeBox(bTop, bBottom);
    y = bBottom;
  }

  // --- Box 6: مدیریت محترم مالی و ذیحسابی + 2-col signatures ---
  {
    const bTop = y;
    let bY = bTop + innerPadY;
    ctx.font = boldFont;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box6.heading, pageW - marginX - innerPadX, bY);
    bY += 30;
    bY = drawParagraph(model.box6.body, pageW - marginX - innerPadX, bY, contentW - innerPadX * 2);
    bY += 12;

    const colW = (contentW - innerPadX * 2) / 2;
    model.box6.signatures.forEach((sig, idx) => {
      const centerX = pageW - marginX - innerPadX - colW * idx - colW / 2;
      ctx.textAlign = 'center';
      ctx.font = boldFont;
      ctx.fillStyle = '#111827';
      ctx.fillText(sig.role, centerX, bY);
      ctx.font = subFont;
      ctx.fillStyle = '#4B5563';
      ctx.fillText(sig.nameLine, centerX, bY + 26);
    });

    const bBottom = bY + 56;
    strokeBox(bTop, bBottom);
    y = bBottom;
  }

  // --- Box 7: رئیس محترم اداره امور مالی ---
  {
    const bTop = y;
    let bY = bTop + innerPadY;
    const needed = measureParagraphH(model.box7.body, contentW - innerPadX * 2);
    void needed;
    ctx.font = boldFont;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box7.heading, pageW - marginX - innerPadX, bY);
    bY += 30;
    bY = drawParagraph(model.box7.body, pageW - marginX - innerPadX, bY, contentW - innerPadX * 2);
    bY += 10;

    const sigCenterX = marginX + contentW * 0.22;
    ctx.textAlign = 'center';
    ctx.font = boldFont;
    ctx.fillStyle = '#111827';
    ctx.fillText(model.box7.signatoryTitle, sigCenterX, bY);
    ctx.font = subFont;
    ctx.fillStyle = '#4B5563';
    ctx.fillText(model.box7.signatoryName, sigCenterX, bY + 26);

    const bBottom = Math.min(pageH - marginY, bY + 56);
    strokeBox(bTop, bBottom);
    y = bBottom;
  }

  // Outer perimeter bold border around boxes 1..7
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(marginX, boxTopStart, contentW, y - boxTopStart);

  return buildPdfBlobFromRasterPages([canvasToRasterPage(canvas, PDF_A4_PORTRAIT_PT)]);
}

/**
 * Helper to convert org form column specs to PDF columns.
 */
export function orgColumnsToPdfColumns(cols: PdfColumnSpecInput[]): TablePdfColumn[] {
  return cols.map((c) => ({
    label: c.label,
    weight: c.widthChars ?? 16,
    align: c.kind === 'text' || c.kind === 'textarea' || c.kind === 'status' ? 'right' : 'center',
  }));
}

/**
 * Prints HTML synchronously inside the user-activation event turn (no setTimeout before win.print())
 * so browsers don't block the print dialog; warns cleanly if an outer sandboxed iframe prevents printing.
 */
export function triggerImmediateIframePrint(html: string): SaveFileOutcome | void {
  if (typeof document === 'undefined') {
    return {
      ok: false,
      filename: 'print',
      method: 'browser-download',
      error: 'چاپ فقط در محیط مرورگر قابل اجراست.',
    };
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '-9999px';
  iframe.style.bottom = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.opacity = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const cleanup = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  try {
    const win = iframe.contentWindow;
    const doc = win?.document;
    if (!win || !doc) {
      cleanup();
      return {
        ok: false,
        filename: 'print',
        method: 'browser-download',
        error: 'پنجره چاپ در این مرورگر در دسترس نبود؛ از دکمه «خروجی PDF» استفاده کنید.',
      };
    }

    doc.open();
    doc.write(html);
    doc.close();
    win.addEventListener('afterprint', cleanup, { once: true });
    win.focus();
    win.print();
    window.setTimeout(cleanup, 60000);
    return undefined;
  } catch (err) {
    cleanup();
    return {
      ok: false,
      filename: 'print',
      method: 'browser-download',
      error:
        err instanceof Error
          ? `چاپ مستقیم در پیش‌نمایش مسدود شد (${err.message}). از دکمه «خروجی PDF» استفاده کنید.`
          : 'چاپ مستقیم توسط مرورگر مسدود شد؛ لطفاً از دکمه «خروجی PDF» استفاده کنید.',
    };
  }
}
