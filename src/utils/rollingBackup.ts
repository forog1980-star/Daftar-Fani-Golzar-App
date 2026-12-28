import JSZip from 'jszip';
import { createRollbackSnapshot, getDB } from '../db/database';
import { buildFullZipBackupBlob } from './backupSync';
import { blobToBase64Raw, detectRuntimePlatform, RuntimePlatform } from './platformBridge';

export const AUTO_BACKUP_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const WEB_ROLLING_META_KEY = 'daftar-fani-rolling-backup-meta-v1';

export type RollingBackupReason = 'auto' | 'manual' | 'exit';

export interface RollingBackupResult {
  ok: boolean;
  skippedBusy?: boolean;
  platform: RuntimePlatform;
  savedAt?: string;
  sizeBytes?: number;
  sha256?: string;
  latestPath?: string;
  previousPath?: string | null;
  hasPrevious?: boolean;
  previousRotated?: boolean;
  latestUpdated?: boolean;
  partialFailure?: boolean;
  previousRotationSkippedReason?: string;
  leftoverTempFiles?: string[];
  error?: string;
}

export interface RollingBackupDeps {
  buildBlob?: typeof buildFullZipBackupBlob;
  blobToBase64?: typeof blobToBase64Raw;
  detectPlatform?: typeof detectRuntimePlatform;
  saveDesktopRollingBackup?: (payload: {
    base64Data: string;
    sha256: string;
    sizeBytes: number;
  }) => Promise<{
    ok: boolean;
    busy?: boolean;
    latestPath?: string;
    previousPath?: string | null;
    hasPrevious?: boolean;
    previousRotated?: boolean;
    latestUpdated?: boolean;
    partialFailure?: boolean;
    previousRotationSkippedReason?: string;
    leftoverTempFiles?: string[];
    sizeBytes?: number;
    sha256?: string;
    savedAt?: string;
    error?: string;
  }>;
  saveWebFallbackSnapshot?: (reasonLabel: string) => Promise<{ ok: boolean; snapshotId?: string }>;
  recordBackupTimestamp?: (savedAt: string) => Promise<void>;
}

let rollingBackupInFlight: Promise<RollingBackupResult> | null = null;

export function isRollingBackupInFlight(): boolean {
  return rollingBackupInFlight !== null;
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('ابزار رمزنگاری SHA-256 در این محیط در دسترس نیست.');
  }
  const bufferCopy = new Uint8Array(bytes.byteLength);
  bufferCopy.set(bytes);
  const digest = await subtle.digest('SHA-256', bufferCopy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyGeneratedZipIntegrity(
  blob: Blob
): Promise<{ bytes: Uint8Array; sha256: string; sizeBytes: number; parsedManifest: Record<string, unknown> }> {
  const arrBuf = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrBuf);
  if (bytes.length < 22) {
    throw new Error('حجم بسته پشتیبان تولیدشده معتبر نیست.');
  }
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    throw new Error('ساختار فایل پشتیبان ZIP نامعتبر است.');
  }

  const zip = await JSZip.loadAsync(bytes);
  const jsonText = await zip.file('backup-data.json')?.async('string');
  if (!jsonText) {
    throw new Error('فایل backup-data.json در بسته پشتیبان یافت نشد.');
  }
  const parsedManifest = JSON.parse(jsonText) as Record<string, unknown>;
  if (parsedManifest.backupType !== 'daftar-fani-full-backup' || !parsedManifest.data) {
    throw new Error('محتوای فایل پشتیبان با ساختار سامانه مطابقت ندارد.');
  }

  const attachmentsList = Array.isArray(parsedManifest.attachments)
    ? (parsedManifest.attachments as Array<{ zipEntry?: string }>)
    : [];
  for (const att of attachmentsList) {
    if (att.zipEntry && !zip.file(`attachments/${att.zipEntry}`)) {
      throw new Error(`فایل پیوست ${att.zipEntry} در بسته پشتیبان ناقص است.`);
    }
  }

  const sha256 = await computeSha256Hex(bytes);
  return {
    bytes,
    sha256,
    sizeBytes: bytes.length,
    parsedManifest,
  };
}

async function defaultSaveWebFallbackSnapshot(reasonLabel: string): Promise<{ ok: boolean; snapshotId?: string }> {
  const db = await getDB();
  const snap = await createRollbackSnapshot(reasonLabel);
  const verifySnap = await db.get('snapshots', snap.id);
  if (!verifySnap) {
    return { ok: false };
  }
  return { ok: true, snapshotId: snap.id };
}

async function defaultRecordBackupTimestamp(savedAt: string): Promise<void> {
  try {
    const db = await getDB();
    const cur = await db.get('settings', 'app-settings');
    if (cur) {
      await db.put('settings', {
        ...cur,
        lastBackupAt: savedAt,
        updatedAt: savedAt,
      });
    }
  } catch {
    // Best-effort settings timestamp update after verified backup succeeded
  }
}

export function resetRollingBackupLockForTests(): void {
  rollingBackupInFlight = null;
}

export async function runVerifiedRollingBackup(
  options: {
    deviceId: string;
    deviceName: string;
    reason?: RollingBackupReason;
  },
  deps: RollingBackupDeps = {}
): Promise<RollingBackupResult> {
  const reason = options.reason ?? 'auto';
  const detectPlatform = deps.detectPlatform ?? detectRuntimePlatform;
  const platform = detectPlatform();

  if (rollingBackupInFlight) {
    if (reason === 'auto') {
      return {
        ok: false,
        skippedBusy: true,
        platform,
        error: 'پشتیبان‌گیری قبلی هنوز در حال اجراست.',
      };
    }
    try {
      await rollingBackupInFlight;
    } catch {
      // Proceed to take fresh verified backup before exit/manual confirmation
    }
  }

  const execute = async (): Promise<RollingBackupResult> => {
    const buildBlob = deps.buildBlob ?? buildFullZipBackupBlob;
    const toBase64 = deps.blobToBase64 ?? blobToBase64Raw;
    const recordTimestamp = deps.recordBackupTimestamp ?? defaultRecordBackupTimestamp;

    try {
      const { blob } = await buildBlob(options.deviceId, options.deviceName);
      const verified = await verifyGeneratedZipIntegrity(blob);
      const savedAt = new Date().toISOString();

      if (platform === 'electron') {
        const saveDesktop =
          deps.saveDesktopRollingBackup ??
          (typeof window !== 'undefined' ? window.desktopBridge?.saveRollingBackup : undefined);

        if (!saveDesktop) {
          return {
            ok: false,
            platform,
            error: 'رابط ذخیره‌سازی دسکتاپ برای ثبت پشتیبان دوتایی در دسترس نیست.',
          };
        }

        const base64Data = await toBase64(blob);
        const diskRes = await saveDesktop({
          base64Data,
          sha256: verified.sha256,
          sizeBytes: verified.sizeBytes,
        });

        if (diskRes.busy) {
          return {
            ok: false,
            skippedBusy: true,
            platform,
            error: diskRes.error || 'پشتیبان‌گیری قبلی هنوز در حال انجام است.',
          };
        }
        if (!diskRes.ok) {
          return {
            ok: false,
            platform,
            ...(diskRes.previousRotated !== undefined ? { previousRotated: diskRes.previousRotated } : {}),
            ...(diskRes.latestUpdated !== undefined ? { latestUpdated: diskRes.latestUpdated } : {}),
            ...(diskRes.partialFailure !== undefined ? { partialFailure: diskRes.partialFailure } : {}),
            ...(diskRes.previousRotationSkippedReason
              ? { previousRotationSkippedReason: diskRes.previousRotationSkippedReason }
              : {}),
            ...(diskRes.leftoverTempFiles && diskRes.leftoverTempFiles.length > 0
              ? { leftoverTempFiles: diskRes.leftoverTempFiles }
              : {}),
            error: diskRes.error || 'ثبت یا راستی‌آزمایی فایل پشتیبان روی دیسک ناموفق بود.',
          };
        }

        await recordTimestamp(diskRes.savedAt || savedAt);
        return {
          ok: true,
          platform,
          savedAt: diskRes.savedAt || savedAt,
          sizeBytes: diskRes.sizeBytes ?? verified.sizeBytes,
          sha256: diskRes.sha256 ?? verified.sha256,
          latestPath: diskRes.latestPath,
          previousPath: diskRes.previousPath ?? null,
          hasPrevious: Boolean(diskRes.hasPrevious),
          ...(diskRes.previousRotated !== undefined ? { previousRotated: diskRes.previousRotated } : {}),
          ...(diskRes.latestUpdated !== undefined ? { latestUpdated: diskRes.latestUpdated } : {}),
          ...(diskRes.partialFailure !== undefined ? { partialFailure: diskRes.partialFailure } : {}),
          ...(diskRes.previousRotationSkippedReason
            ? { previousRotationSkippedReason: diskRes.previousRotationSkippedReason }
            : {}),
          ...(diskRes.leftoverTempFiles && diskRes.leftoverTempFiles.length > 0
            ? { leftoverTempFiles: diskRes.leftoverTempFiles }
            : {}),
        };
      }

      // Web / Android fallback: verify full ZIP + persist verified rolling snapshot metadata locally
      const saveFallback = deps.saveWebFallbackSnapshot ?? defaultSaveWebFallbackSnapshot;
      const snapRes = await saveFallback(
        reason === 'exit'
          ? 'پشتیبان کامل تأییدشده هنگام خروج از برنامه'
          : 'پشتیبان خودکار تأییدشده هر ۵ دقیقه'
      );
      if (!snapRes.ok) {
        return {
          ok: false,
          platform,
          error: 'ذخیره یا راستی‌آزمایی نقطه پشتیبان در پایگاه داده محلی ناموفق بود.',
        };
      }

      try {
        if (typeof localStorage !== 'undefined') {
          const prevRaw = localStorage.getItem(WEB_ROLLING_META_KEY);
          const prevParsed = prevRaw ? (JSON.parse(prevRaw) as { latest?: unknown }) : {};
          localStorage.setItem(
            WEB_ROLLING_META_KEY,
            JSON.stringify({
              latest: {
                savedAt,
                sizeBytes: verified.sizeBytes,
                sha256: verified.sha256,
                snapshotId: snapRes.snapshotId,
              },
              previous: prevParsed.latest || null,
            })
          );
        }
      } catch {
        // Non-fatal metadata update
      }

      await recordTimestamp(savedAt);
      return {
        ok: true,
        platform,
        savedAt,
        sizeBytes: verified.sizeBytes,
        sha256: verified.sha256,
        hasPrevious: Boolean(
          typeof localStorage !== 'undefined' &&
            (() => {
              try {
                const raw = localStorage.getItem(WEB_ROLLING_META_KEY);
                return raw ? JSON.parse(raw).previous : null;
              } catch {
                return null;
              }
            })()
        ),
      };
    } catch (err) {
      return {
        ok: false,
        platform,
        error: err instanceof Error ? err.message : 'خطا در تهیه یا راستی‌آزمایی نسخه پشتیبان',
      };
    }
  };

  const task = execute().finally(() => {
    if (rollingBackupInFlight === task) {
      rollingBackupInFlight = null;
    }
  });
  rollingBackupInFlight = task;
  return task;
}
