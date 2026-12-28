'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Windows DOS/NTFS reserved device base names (case-insensitive, with or without extension).
 */
const WINDOWS_RESERVED_DEVICE_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Characters forbidden in Windows filenames (plus ASCII control chars handled explicitly).
 * Note: colon (':') is included here to block NTFS Alternate Data Streams (ADS) on disk.
 */
const FORBIDDEN_WINDOWS_CHARS_RE = /[/\\:*?"<>|]/g;

/**
 * Checks whether a filename's Win32 base stem (up to the first dot, with trailing dots/spaces
 * trimmed) matches a Windows reserved device name such as CON, PRN, AUX, NUL, COM1-COM9, LPT1-LPT9.
 */
function isWindowsReservedName(filename) {
  const raw = String(filename || '');
  if (!raw) return false;
  const firstDotIdx = raw.indexOf('.');
  const baseStem = (firstDotIdx >= 0 ? raw.slice(0, firstDotIdx) : raw).replace(/[. ]+$/g, '');
  return WINDOWS_RESERVED_DEVICE_RE.test(baseStem);
}

/**
 * Replaces ASCII control chars (0x00-0x1F) and forbidden Windows characters (including ':').
 */
function replaceUnsafeChars(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0 || code < 0x20) {
      out += '_';
    } else {
      out += str[i];
    }
  }
  return out.replace(FORBIDDEN_WINDOWS_CHARS_RE, '_');
}

/**
 * Produces a Windows/NTFS-safe physical filename WITHOUT changing normal legacy names.
 * - Normal names (e.g. `att_1_report.pdf`, `report..v2.pdf`, `invoice.pdf.exe`) pass through verbatim.
 * - Strips ASCII control chars, Null bytes, and Windows-forbidden chars including mid-string `:` (blocks ADS).
 * - Strips leading/trailing whitespace and trailing dots `.` (prevents silent NTFS truncation collisions).
 * - Prefixes `_` to Windows reserved device names (`CON.pdf` -> `_CON.pdf`, `NUL.txt` -> `_NUL.txt`).
 */
function sanitizeWindowsSafeFilename(filename, options = {}) {
  const fallbackPrefix = String(options.fallbackPrefix || 'file').replace(/[^a-zA-Z0-9_-]/g, '') || 'file';
  const originalName = typeof filename === 'string' ? filename : String(filename ?? '');
  const reasons = [];

  let current = originalName;

  // 1. Replace control chars, Null bytes, and Windows-forbidden characters (including ':')
  const replaced = replaceUnsafeChars(current);
  if (replaced !== current) {
    reasons.push('control-or-forbidden-chars');
    current = replaced;
  }

  // 2. Trim leading/trailing whitespace and trailing dots silently stripped by Windows NTFS
  const trimmed = current.replace(/^\s+/, '').replace(/[. \t\r\n]+$/, '');
  if (trimmed !== current) {
    reasons.push('trailing-dot-or-space');
    current = trimmed;
  }

  // 3. Guard against empty filename or standalone '.' / '..'
  if (!current || current === '.' || current === '..') {
    reasons.push('empty-fallback');
    current = `${fallbackPrefix}-${Date.now()}`;
  }

  // 4. Guard against Windows reserved device names (e.g. CON, CON.pdf, NUL.txt, COM1-9, LPT1-9)
  if (isWindowsReservedName(current)) {
    reasons.push('windows-reserved-name');
    current = `_${current}`;
  }

  return {
    safeName: current,
    originalName,
    changed: current !== originalName,
    reasons,
  };
}

function computeBufferSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function computeFileSha256Safe(targetPath, fsImpl = fs) {
  try {
    if (typeof fsImpl.openSync === 'function' && typeof fsImpl.readSync === 'function') {
      const fd = fsImpl.openSync(targetPath, 'r');
      const hash = crypto.createHash('sha256');
      const chunkBuf = Buffer.allocUnsafe(64 * 1024);
      let totalBytes = 0;
      try {
        while (true) {
          const bytesRead = fsImpl.readSync(fd, chunkBuf, 0, chunkBuf.length, totalBytes);
          if (!Number.isInteger(bytesRead) || bytesRead < 0) {
            return null;
          }
          if (bytesRead === 0) break;
          hash.update(bytesRead === chunkBuf.length ? chunkBuf : chunkBuf.subarray(0, bytesRead));
          totalBytes += bytesRead;
        }
      } finally {
        fsImpl.closeSync(fd);
      }
      return { sizeBytes: totalBytes, sha256: hash.digest('hex') };
    }
    const buf = fsImpl.readFileSync(targetPath);
    if (!Buffer.isBuffer(buf)) return null;
    return { sizeBytes: buf.length, sha256: computeBufferSha256(buf) };
  } catch {
    return null;
  }
}

function splitNameAndExtension(fileName) {
  const ext = path.extname(fileName);
  // Keep dotfiles without a second dot intact as stem
  if (!ext || ext === fileName) {
    return { stem: fileName, ext: '' };
  }
  return { stem: fileName.slice(0, fileName.length - ext.length), ext };
}

function buildCaseInsensitiveEntryMap(targetDir, fsImpl = fs) {
  const map = new Map();
  try {
    if (!fsImpl.existsSync(targetDir)) return map;
    if (typeof fsImpl.readdirSync === 'function') {
      const entries = fsImpl.readdirSync(targetDir);
      for (const entry of entries) {
        const key = String(entry).toLowerCase();
        if (!map.has(key)) {
          map.set(key, String(entry));
        }
      }
    }
  } catch {
    // Directory may not exist yet or cannot be enumerated; handled by exact existsSync fallback
  }
  return map;
}

/**
 * Resolves a collision-safe physical target filename inside `targetDir` with NTFS-equivalent
 * case-insensitive matching even when running on Linux.
 *
 * Compatibility guarantees:
 * - If no case-insensitive match exists on disk, returns `desiredName` unchanged.
 * - If an exact-case file already exists with identical SHA-256 bytes, marks `reusedExisting: true`
 *   and `skippedOverwrite: true` so existing healthy files are not rewritten unnecessarily.
 * - If a case-insensitive match exists with DIFFERENT casing (e.g. `A1_report.pdf` vs `a1_report.pdf`)
 *   OR different content (e.g. `report.pdf.` normalized to `report.pdf`), derives a deterministic
 *   Windows-safe filename using a hash of the case-sensitive logical `attachmentId` (or filename),
 *   falling back to adding a short content hash if that slot also holds different bytes.
 */
function resolveCollisionSafeAttachmentTarget(targetDir, desiredName, contentBuffer, fsImpl = fs, options = {}) {
  const guarded = sanitizeWindowsSafeFilename(desiredName, {
    fallbackPrefix: options.fallbackPrefix || 'attachment',
  });
  const baseName = guarded.safeName;
  const contentSha = computeBufferSha256(contentBuffer);
  const existingMap = buildCaseInsensitiveEntryMap(targetDir, fsImpl);

  const checkExisting = (candidateName) => {
    const lower = candidateName.toLowerCase();
    const matchedDiskName = existingMap.get(lower);
    if (matchedDiskName) {
      return matchedDiskName;
    }
    const candidatePath = path.join(targetDir, candidateName);
    try {
      if (fsImpl.existsSync(candidatePath)) {
        return candidateName;
      }
    } catch {
      // ignore
    }
    return null;
  };

  const inspectMatch = (diskName) => {
    const diskPath = path.join(targetDir, diskName);
    const info = computeFileSha256Safe(diskPath, fsImpl);
    return {
      diskName,
      diskPath,
      sameBytes: Boolean(info && info.sizeBytes === contentBuffer.length && info.sha256 === contentSha),
    };
  };

  const firstMatchName = checkExisting(baseName);
  if (!firstMatchName) {
    return {
      fileName: baseName,
      targetPath: path.join(targetDir, baseName),
      collision: false,
      collisionReason: null,
      reusedExisting: false,
      skippedOverwrite: false,
      originalTargetName: baseName,
      diskMatchedName: null,
      sanitized: guarded.changed,
      sanitizeReasons: guarded.reasons,
    };
  }

  const firstMatch = inspectMatch(firstMatchName);
  if (firstMatch.diskName === baseName && firstMatch.sameBytes) {
    return {
      fileName: firstMatch.diskName,
      targetPath: firstMatch.diskPath,
      collision: false,
      collisionReason: null,
      reusedExisting: true,
      skippedOverwrite: true,
      originalTargetName: baseName,
      diskMatchedName: firstMatch.diskName,
      sanitized: guarded.changed,
      sanitizeReasons: guarded.reasons,
    };
  }

  const collisionReason =
    firstMatch.diskName !== baseName
      ? 'case-insensitive-name-collision'
      : 'existing-file-content-mismatch';

  const idSeed =
    typeof options.attachmentId === 'string' && options.attachmentId.length > 0
      ? options.attachmentId
      : baseName;
  const idHash8 = crypto.createHash('sha256').update(idSeed, 'utf8').digest('hex').slice(0, 8);
  const contentHash8 = contentSha.slice(0, 8);
  const { stem, ext } = splitNameAndExtension(baseName);

  const candidates = [
    `${stem}__id-${idHash8}${ext}`,
    `${stem}__id-${idHash8}-${contentHash8}${ext}`,
  ];

  for (const candidate of candidates) {
    const matchName = checkExisting(candidate);
    if (!matchName) {
      return {
        fileName: candidate,
        targetPath: path.join(targetDir, candidate),
        collision: true,
        collisionReason,
        reusedExisting: false,
        skippedOverwrite: false,
        originalTargetName: baseName,
        diskMatchedName: firstMatch.diskName,
        sanitized: guarded.changed,
        sanitizeReasons: guarded.reasons,
      };
    }
    const matchInfo = inspectMatch(matchName);
    if (matchInfo.diskName === candidate && matchInfo.sameBytes) {
      return {
        fileName: matchInfo.diskName,
        targetPath: matchInfo.diskPath,
        collision: true,
        collisionReason,
        reusedExisting: true,
        skippedOverwrite: true,
        originalTargetName: baseName,
        diskMatchedName: firstMatch.diskName,
        sanitized: guarded.changed,
        sanitizeReasons: guarded.reasons,
      };
    }
  }

  // Deterministic final counter fallback (virtually unreachable)
  for (let n = 2; n < 1000; n++) {
    const candidate = `${stem}__id-${idHash8}-${contentHash8}-${n}${ext}`;
    const matchName = checkExisting(candidate);
    if (!matchName) {
      return {
        fileName: candidate,
        targetPath: path.join(targetDir, candidate),
        collision: true,
        collisionReason,
        reusedExisting: false,
        skippedOverwrite: false,
        originalTargetName: baseName,
        diskMatchedName: firstMatch.diskName,
        sanitized: guarded.changed,
        sanitizeReasons: guarded.reasons,
      };
    }
  }

  throw new Error('تولید نام یکتای امن برای فایل پیوست ناموفق بود.');
}

module.exports = {
  WINDOWS_RESERVED_DEVICE_RE,
  isWindowsReservedName,
  sanitizeWindowsSafeFilename,
  computeBufferSha256,
  computeFileSha256Safe,
  resolveCollisionSafeAttachmentTarget,
};
