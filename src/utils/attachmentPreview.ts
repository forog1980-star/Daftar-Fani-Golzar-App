import { AttachmentRecord } from '../types';
import { isTiffBytes } from './tiffDecoder';

const EXT_TO_MIME: Record<string, string> = {
  tif: 'image/tiff',
  tiff: 'image/tiff',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
};

const PREVIEWABLE_EXTENSIONS = new Set([
  'tif',
  'tiff',
  'jpg',
  'jpeg',
  'jfif',
  'png',
  'gif',
  'webp',
  'bmp',
  'svg',
  'pdf',
  'txt',
  'csv',
  'json',
]);

export function getFileExtension(fileName?: string): string {
  if (!fileName) return '';
  const clean = fileName.trim().toLowerCase();
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot + 1) : '';
}

export function inferMimeTypeFromFileName(fileName?: string, browserMime?: string): string {
  const trimmedMime = (browserMime || '').trim().toLowerCase();
  if (trimmedMime && trimmedMime !== 'application/octet-stream') {
    return trimmedMime;
  }
  const ext = getFileExtension(fileName);
  if (ext && EXT_TO_MIME[ext]) {
    return EXT_TO_MIME[ext];
  }
  return trimmedMime || 'application/octet-stream';
}

export function isTiffAttachmentMeta(att: Pick<AttachmentRecord, 'fileName' | 'mimeType'>): boolean {
  const mime = (att.mimeType || '').toLowerCase();
  const ext = getFileExtension(att.fileName);
  return mime === 'image/tiff' || mime === 'image/tif' || ext === 'tif' || ext === 'tiff';
}

export function canPreviewAttachment(att: Pick<AttachmentRecord, 'fileName' | 'mimeType'>): boolean {
  const mime = (att.mimeType || '').toLowerCase();
  if (
    mime.startsWith('image/') ||
    mime === 'application/pdf' ||
    mime.startsWith('text/') ||
    mime === 'application/json'
  ) {
    return true;
  }
  const ext = getFileExtension(att.fileName);
  return PREVIEWABLE_EXTENSIONS.has(ext);
}

/**
 * Normalizes any stored attachment payload (Blob, File, ArrayBuffer, Uint8Array, or base64 data URL)
 * into a clean Blob so preview and download never fail silently after restore or migration.
 */
export function ensureAttachmentBlob(att: AttachmentRecord): Blob | null {
  const raw: unknown = att.data;
  const fallbackMime = inferMimeTypeFromFileName(att.fileName, att.mimeType);

  if (!raw) return null;
  if (raw instanceof Blob) {
    if (raw.size === 0) return null;
    if (!raw.type && fallbackMime !== 'application/octet-stream') {
      return raw.slice(0, raw.size, fallbackMime);
    }
    return raw;
  }
  if (raw instanceof ArrayBuffer) {
    return raw.byteLength > 0 ? new Blob([raw], { type: fallbackMime }) : null;
  }
  if (ArrayBuffer.isView(raw)) {
    if (raw.byteLength === 0) return null;
    const copy = new Uint8Array(raw.byteLength);
    copy.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
    return new Blob([copy], { type: fallbackMime });
  }
  if (typeof raw === 'string' && raw.length > 0) {
    try {
      const comma = raw.indexOf(',');
      const b64 = comma >= 0 ? raw.slice(comma + 1) : raw;
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      return bytes.byteLength > 0 ? new Blob([bytes], { type: fallbackMime }) : null;
    } catch {
      return null;
    }
  }
  return null;
}

export type DetectedPreviewKind = 'tiff' | 'native-image' | 'pdf' | 'text' | 'unsupported';

export interface InspectedAttachment {
  kind: DetectedPreviewKind;
  detectedMime: string;
  blob: Blob;
  buffer: ArrayBuffer;
}

function sniffMimeFromMagicBytes(bytes: Uint8Array): string | null {
  if (bytes.length >= 4) {
    // TIFF (II*\0 or MM\0*)
    if (isTiffBytes(bytes)) return 'image/tiff';
    // PDF (%PDF)
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
      return 'application/pdf';
    }
    // PNG
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
    // GIF
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
      return 'image/gif';
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  // SVG text check
  if (bytes.length >= 5) {
    const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 256)).trim();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
      return 'image/svg+xml';
    }
  }
  return null;
}

export async function inspectAttachmentForPreview(
  att: AttachmentRecord
): Promise<InspectedAttachment | null> {
  const baseBlob = ensureAttachmentBlob(att);
  if (!baseBlob) return null;

  const buffer = await baseBlob.arrayBuffer();
  if (buffer.byteLength === 0) return null;

  const bytes = new Uint8Array(buffer);
  const sniffed = sniffMimeFromMagicBytes(bytes);
  const fallbackMime = inferMimeTypeFromFileName(att.fileName, att.mimeType);
  const detectedMime = sniffed || fallbackMime;

  const typedBlob =
    baseBlob.type === detectedMime
      ? baseBlob
      : new Blob([buffer], { type: detectedMime });

  if (detectedMime === 'image/tiff' || detectedMime === 'image/tif' || isTiffBytes(bytes)) {
    return { kind: 'tiff', detectedMime: 'image/tiff', blob: typedBlob, buffer };
  }
  if (detectedMime === 'application/pdf') {
    return { kind: 'pdf', detectedMime: 'application/pdf', blob: typedBlob, buffer };
  }
  if (detectedMime.startsWith('image/')) {
    return { kind: 'native-image', detectedMime, blob: typedBlob, buffer };
  }
  if (detectedMime.startsWith('text/') || detectedMime === 'application/json') {
    return { kind: 'text', detectedMime, blob: typedBlob, buffer };
  }

  return { kind: 'unsupported', detectedMime, blob: typedBlob, buffer };
}
