import {
  ActionItem,
  BudgetProposal,
  DocumentItem,
  FormSubmission,
  PaymentRecord,
  Person,
  ProgressStatement,
  Project,
  ProjectBudget,
  SyncPackage,
} from '../types';
import { buildSyncPackage } from './backupSync';
import { formatAmount, formatJalaliDate, toPersianDigits } from './format';
import { gregorianToJalali } from './jalali';
import {
  blobToBase64Raw,
  detectRuntimePlatform,
  RuntimePlatform,
  saveBinaryFile,
} from './platformBridge';

export type BackupFolderSlot = 'primary' | 'secondary';

export const BACKUP_PREFS_UPDATED_EVENT = 'daftar-fani-backup-prefs-updated';

export interface AutoBackupPreferences {
  autoDownloadOnExit: boolean;
  autoPeriodicEnabled: boolean;
  intervalMinutes: 10 | 15 | 30 | 60;
  warnBeforeBrowserClose: boolean;
  primaryFolderPathDisplay?: string;
  secondaryFolderPath?: string;
  secondaryVerifiedAt?: string;
  secondaryVerifyError?: string;
  lastExportedAt?: string;
  lastExportedFingerprint?: string;
  lastExportedBaseName?: string;
  lastExportedTarget?: 'downloads' | 'folder' | 'both';
  lastSavedLocations?: string[];
  lastExportWarning?: string;
}

export interface BackupSlotStatus {
  slot: BackupFolderSlot;
  connected: boolean;
  folderName: string | null;
  displayPath: string | null;
  hasUserPathNote: boolean;
  permissionState: 'granted' | 'prompt' | 'denied' | 'none';
  readonlySystemRoot?: boolean;
  usesBrowserHandle?: boolean;
  hasNativeOsPath?: boolean;
  verifiedAt?: string;
  verifyError?: string;
}

export interface DualBackupFoldersStatus {
  platform: RuntimePlatform;
  supportsFolderPicker: boolean;
  hasNativeSecondaryIpc: boolean;
  primary: BackupSlotStatus;
  secondary: BackupSlotStatus;
}

export interface SavedBackupLocationDetail {
  slot: BackupFolderSlot | 'system-downloads';
  label: string;
  locationPath: string;
  jsonPath?: string;
  excelPath?: string;
}

export interface AutoBackupExportResult {
  ok: boolean;
  baseName: string;
  jsonFileName: string;
  excelFileName: string;
  jalaliDisplayStamp: string;
  exportedAt: string;
  target: 'downloads' | 'folder' | 'both';
  folderName?: string;
  savedLocations: SavedBackupLocationDetail[];
  whereSummaryText: string;
  warning?: string;
  error?: string;
}

const PREFS_STORAGE_KEY = 'daftar_fani_auto_backup_prefs_v1';
const FS_HANDLE_DB_NAME = 'daftar-fani-fs-handles';
const FS_HANDLE_STORE_NAME = 'handles';
const FS_HANDLE_KEYS: Record<BackupFolderSlot, string> = {
  primary: 'chrome-auto-backup-dir',
  secondary: 'chrome-auto-backup-dir-secondary',
};

const DEFAULT_PREFS: AutoBackupPreferences = {
  autoDownloadOnExit: true,
  autoPeriodicEnabled: true,
  intervalMinutes: 30,
  warnBeforeBrowserClose: true,
};

// Minimal typing for Chrome's File System Access API (safe across all browsers)
interface DirectoryFileHandleLike {
  createWritable: (options?: { keepExistingData?: boolean }) => Promise<{
    write: (data: Blob | Uint8Array | ArrayBuffer | string) => Promise<void>;
    close: () => Promise<void>;
  }>;
  getFile?: () => Promise<{ size: number; text?: () => Promise<string> }>;
}

interface DirectoryPickerHandle {
  name: string;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<DirectoryFileHandleLike>;
  removeEntry?: (name: string) => Promise<void>;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<string>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<string>;
}

// Keep live handles in memory during the session so Electron/Chromium never lose write grants
// across immediate IndexedDB structured-clone round-trips.
const liveDirectoryHandles: Partial<Record<BackupFolderSlot, DirectoryPickerHandle>> = {};

function notifyBackupPrefsUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(BACKUP_PREFS_UPDATED_EVENT));
  }
}

export function loadAutoBackupPreferences(): AutoBackupPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<AutoBackupPreferences>;
    const validInterval =
      parsed.intervalMinutes === 10 ||
      parsed.intervalMinutes === 15 ||
      parsed.intervalMinutes === 30 ||
      parsed.intervalMinutes === 60
        ? parsed.intervalMinutes
        : DEFAULT_PREFS.intervalMinutes;
    return {
      autoDownloadOnExit:
        typeof parsed.autoDownloadOnExit === 'boolean'
          ? parsed.autoDownloadOnExit
          : DEFAULT_PREFS.autoDownloadOnExit,
      autoPeriodicEnabled:
        typeof parsed.autoPeriodicEnabled === 'boolean'
          ? parsed.autoPeriodicEnabled
          : DEFAULT_PREFS.autoPeriodicEnabled,
      intervalMinutes: validInterval,
      warnBeforeBrowserClose:
        typeof parsed.warnBeforeBrowserClose === 'boolean'
          ? parsed.warnBeforeBrowserClose
          : DEFAULT_PREFS.warnBeforeBrowserClose,
      primaryFolderPathDisplay:
        typeof parsed.primaryFolderPathDisplay === 'string'
          ? parsed.primaryFolderPathDisplay
          : undefined,
      secondaryFolderPath:
        typeof parsed.secondaryFolderPath === 'string' ? parsed.secondaryFolderPath : undefined,
      secondaryVerifiedAt:
        typeof parsed.secondaryVerifiedAt === 'string' ? parsed.secondaryVerifiedAt : undefined,
      secondaryVerifyError:
        typeof parsed.secondaryVerifyError === 'string' ? parsed.secondaryVerifyError : undefined,
      lastExportedAt: parsed.lastExportedAt,
      lastExportedFingerprint: parsed.lastExportedFingerprint,
      lastExportedBaseName: parsed.lastExportedBaseName,
      lastExportedTarget: parsed.lastExportedTarget,
      lastSavedLocations: Array.isArray(parsed.lastSavedLocations)
        ? parsed.lastSavedLocations.filter((x): x is string => typeof x === 'string')
        : undefined,
      lastExportWarning:
        typeof parsed.lastExportWarning === 'string' ? parsed.lastExportWarning : undefined,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveAutoBackupPreferences(
  patch: Partial<AutoBackupPreferences>
): AutoBackupPreferences {
  const next = { ...loadAutoBackupPreferences(), ...patch };
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota restrictions
  }
  notifyBackupPrefsUpdated();
  return next;
}

/**
 * Builds a clean Jalali-dated filename base (strictly free of invisible ZWNJ/BiDi characters
 * so Chromium's FileSystemDirectoryHandle.getFileHandle always accepts it), e.g.:
 * "پشتیبان-دفتر-فنی-تاریخ-1405-09-09-ساعت-14-35"
 */
export function buildJalaliBackupStamp(date: Date = new Date()): {
  baseName: string;
  jalaliDisplayStamp: string;
} {
  const j = gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const jy = String(j.jy).padStart(4, '0');
  const jm = String(j.jm).padStart(2, '0');
  const jd = String(j.jd).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');

  return {
    baseName: `پشتیبان-دفتر-فنی-تاریخ-${jy}-${jm}-${jd}-ساعت-${hh}-${mm}`,
    jalaliDisplayStamp: toPersianDigits(`تاریخ ${jy}/${jm}/${jd} ساعت ${hh}:${mm}`),
  };
}

export function isChromeDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
      'function'
  );
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(FS_HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FS_HANDLE_STORE_NAME)) {
        db.createObjectStore(FS_HANDLE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getSavedDirectoryHandle(
  slot: BackupFolderSlot = 'primary'
): Promise<DirectoryPickerHandle | null> {
  if (liveDirectoryHandles[slot]) {
    return liveDirectoryHandles[slot]!;
  }
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    const restored = await new Promise<DirectoryPickerHandle | null>((resolve) => {
      const tx = db.transaction(FS_HANDLE_STORE_NAME, 'readonly');
      const req = tx.objectStore(FS_HANDLE_STORE_NAME).get(FS_HANDLE_KEYS[slot]);
      req.onsuccess = () => resolve((req.result as DirectoryPickerHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
    if (restored) {
      liveDirectoryHandles[slot] = restored;
    }
    return restored;
  } catch {
    return null;
  }
}

async function setSavedDirectoryHandle(
  slot: BackupFolderSlot,
  handle: DirectoryPickerHandle | null
): Promise<void> {
  if (handle) {
    liveDirectoryHandles[slot] = handle;
  } else {
    delete liveDirectoryHandles[slot];
  }
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(FS_HANDLE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(FS_HANDLE_STORE_NAME);
      if (handle) {
        store.put(handle, FS_HANDLE_KEYS[slot]);
      } else {
        store.delete(FS_HANDLE_KEYS[slot]);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore handle persistence errors
  }
}

function extractDirname(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'));
  return idx > 0 ? filePath.slice(0, idx) : filePath;
}

function explainFileSystemWriteError(err: unknown, platform: RuntimePlatform): {
  errorCode: string;
  message: string;
} {
  const name =
    err instanceof DOMException || err instanceof Error ? err.name || 'Error' : 'UnknownError';
  const rawMsg = err instanceof Error ? err.message : String(err || '');

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (platform === 'electron' && !hasNativeSecondaryFolderIpc()) {
      return {
        errorCode: name,
        message:
          'پوسته فعلی نسخه نصب‌شده ویندوز مجوز نوشتن مستقیم کرومیوم در این پوشه را مسدود کرده است. برای فعال شدن نوشتن بومی در هر پوشه دلخواه (مسیر دوم)، لطفاً نسخه نصبی جدید (.exe) را نصب کنید یا پوشه‌ای خارج از پوشه‌های محدود سیستمی (مثلاً روی درایو D) انتخاب نمایید.',
      };
    }
    return {
      errorCode: name,
      message:
        'دسترسی نوشتن در این پوشه توسط مرورگر یا سیستم‌عامل مسدود است؛ دکمه «تأیید دسترسی» را بزنید یا پوشه دیگری روی درایو غیرسیستمی انتخاب کنید.',
    };
  }
  if (name === 'NoModificationAllowedError' || name === 'InvalidModificationError') {
    return {
      errorCode: name,
      message:
        'پوشه انتخاب‌شده فقط‌خواندنی است یا توسط آنتی‌ویروس/برنامه دیگری قفل شده است.',
    };
  }
  if (name === 'NotFoundError') {
    return {
      errorCode: name,
      message: 'پوشه انتخاب‌شده دیگر روی هارد وجود ندارد یا درایو آن جدا شده است.',
    };
  }
  if (name === 'QuotaExceededError') {
    return {
      errorCode: name,
      message: 'فضای خالی کافی روی درایو مقصد وجود ندارد.',
    };
  }
  return {
    errorCode: name,
    message: rawMsg
      ? `خطا در نوشتن فایل داخل پوشه (${name}: ${rawMsg})`
      : `نوشتن فایل داخل پوشه با خطای ${name} متوقف شد.`,
  };
}

interface FolderWriteResult {
  ok: boolean;
  savedFileName?: string;
  error?: string;
  errorCode?: string;
}

/**
 * Strips invisible/control/BiDi characters (especially U+200C ZWNJ) and forbidden path symbols
 * that Chromium's FileSystemDirectoryHandle.getFileHandle() strictly rejects with
 * "TypeError: Name is not allowed".
 */
export function sanitizeFileSystemAccessFilename(filename: string): string {
  const cleaned = String(filename || '')
    .normalize('NFC')
    // Remove control chars, ZWNJ/ZWJ/ZWSP/LRM/RLM, BiDi overrides, BOM
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    // Replace OS-illegal filename characters
    .replace(/[<>:"/\\|?*]+/g, '-')
    // Collapse whitespace & repeated dashes
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    // Avoid leading/trailing dots or dashes
    .replace(/^[.\-\s]+|[.\-\s]+$/g, '');

  return cleaned || `daftar-fani-backup-${Date.now()}.bin`;
}

function buildAsciiFallbackFilename(filename: string): string {
  const dotIdx = filename.lastIndexOf('.');
  const ext = dotIdx > 0 ? filename.slice(dotIdx).replace(/[^a-zA-Z0-9.]/g, '') : '';
  const digits = filename.match(/\d+/g);
  const stamp =
    digits && digits.length >= 3 ? digits.slice(0, 5).join('-') : String(Date.now());
  return `daftar-fani-backup-${stamp}${ext || '.dat'}`;
}

async function writeBlobToConnectedFolder(
  handle: DirectoryPickerHandle,
  filename: string,
  blob: Blob,
  platform: RuntimePlatform = detectRuntimePlatform()
): Promise<FolderWriteResult> {
  try {
    const safeName = sanitizeFileSystemAccessFilename(filename);
    let actualFileName = safeName;
    let fileHandle: DirectoryFileHandleLike;
    try {
      fileHandle = await handle.getFileHandle(safeName, { create: true });
    } catch (nameErr) {
      const isNameRejected =
        nameErr instanceof TypeError ||
        (nameErr instanceof Error && /name is not allowed/i.test(nameErr.message));
      if (!isNameRejected) {
        throw nameErr;
      }
      // Ultimate portable fallback if any Chromium/OS locale rejects non-ASCII characters
      actualFileName = buildAsciiFallbackFilename(safeName);
      fileHandle = await handle.getFileHandle(actualFileName, { create: true });
    }

    const writable = await fileHandle.createWritable({ keepExistingData: false });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    try {
      await writable.write(bytes);
    } catch {
      await writable.write(blob);
    }
    await writable.close();

    // Read back file metadata to confirm real bytes landed on disk (never report false success on an empty folder)
    if (typeof fileHandle.getFile === 'function') {
      const written = await fileHandle.getFile();
      if (typeof written?.size === 'number' && blob.size > 0 && written.size !== blob.size) {
        return {
          ok: false,
          errorCode: 'SizeMismatch',
          error: 'فایل ایجاد شد اما اندازه ذخیره‌شده روی دیسک با اندازه فایل پشتیبان مطابقت نداشت.',
        };
      }
    }
    return { ok: true, savedFileName: actualFileName };
  } catch (err) {
    const diag = explainFileSystemWriteError(err, platform);
    return { ok: false, error: diag.message, errorCode: diag.errorCode };
  }
}

async function probeDirectoryHandleWritable(
  handle: DirectoryPickerHandle,
  platform: RuntimePlatform = detectRuntimePlatform()
): Promise<FolderWriteResult> {
  const probeName = `پشتیبان-آزمایش-دفتر-فنی-${Date.now()}.txt`;
  const payload = new Blob(['daftar-fani-write-ok'], { type: 'text/plain;charset=utf-8' });
  const writeRes = await writeBlobToConnectedFolder(handle, probeName, payload, platform);
  if (!writeRes.ok) {
    return writeRes;
  }
  try {
    await handle.removeEntry?.(writeRes.savedFileName || probeName);
  } catch {
    // Cleanup is best-effort; write+readback already passed
  }
  return { ok: true, savedFileName: writeRes.savedFileName };
}

async function getChromeSlotStatus(
  slot: BackupFolderSlot,
  userPathNote?: string,
  verifiedAt?: string,
  verifyError?: string
): Promise<BackupSlotStatus> {
  if (!isChromeDirectoryPickerSupported()) {
    return {
      slot,
      connected: false,
      folderName: null,
      displayPath: null,
      hasUserPathNote: false,
      permissionState: 'none',
      usesBrowserHandle: true,
      hasNativeOsPath: false,
    };
  }
  const handle = await getSavedDirectoryHandle(slot);
  if (!handle) {
    return {
      slot,
      connected: false,
      folderName: null,
      displayPath: null,
      hasUserPathNote: false,
      permissionState: 'none',
      usesBrowserHandle: true,
      hasNativeOsPath: false,
    };
  }
  const folderName = handle.name || 'پوشه انتخاب‌شده';
  const trimmedNote = userPathNote?.trim() || '';
  const displayPath = trimmedNote || folderName;
  let permissionState: 'granted' | 'prompt' | 'denied' = 'prompt';
  try {
    const perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
    permissionState = perm === 'granted' ? 'granted' : perm === 'denied' ? 'denied' : 'prompt';
  } catch {
    permissionState = 'prompt';
  }
  return {
    slot,
    connected: true,
    folderName,
    displayPath,
    hasUserPathNote: Boolean(trimmedNote),
    permissionState,
    usesBrowserHandle: true,
    hasNativeOsPath: false,
    verifiedAt,
    verifyError,
  };
}

export function hasNativeSecondaryFolderIpc(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.desktopBridge?.pickBackupFolder === 'function' &&
    typeof window.desktopBridge?.saveFileToFolder === 'function'
  );
}

export async function getDualBackupFoldersStatus(): Promise<DualBackupFoldersStatus> {
  const platform = detectRuntimePlatform();
  const prefs = loadAutoBackupPreferences();

  if (platform === 'electron' && window.desktopBridge) {
    let primaryBackupsPath = 'پوشه Backups در مسیر اصلی ذخیره برنامه';
    try {
      const info = await window.desktopBridge.getStorageInfo();
      const backupsSub = info.subfolders?.find((s) => s.name === 'Backups');
      primaryBackupsPath =
        backupsSub?.path ||
        `${info.dataRoot.replace(/[\\/]+$/, '')}${info.dataRoot.includes('/') ? '/' : '\\'}Backups`;
    } catch {
      // Keep descriptive fallback if storage info call is momentarily unavailable
    }

    const useNativeSecondary = hasNativeSecondaryFolderIpc();
    let secondaryStatus: BackupSlotStatus;
    if (useNativeSecondary) {
      const secondaryPath = prefs.secondaryFolderPath?.trim() || null;
      const secondaryName = secondaryPath
        ? secondaryPath.split(/[\\/]/).filter(Boolean).pop() || secondaryPath
        : null;
      secondaryStatus = {
        slot: 'secondary',
        connected: Boolean(secondaryPath),
        folderName: secondaryName,
        displayPath: secondaryPath,
        hasUserPathNote: false,
        permissionState: secondaryPath ? 'granted' : 'none',
        usesBrowserHandle: false,
        hasNativeOsPath: true,
        verifiedAt: prefs.secondaryVerifiedAt,
        verifyError: prefs.secondaryVerifyError,
      };
    } else {
      secondaryStatus = await getChromeSlotStatus(
        'secondary',
        prefs.secondaryFolderPath,
        prefs.secondaryVerifiedAt,
        prefs.secondaryVerifyError
      );
    }

    return {
      platform,
      supportsFolderPicker: useNativeSecondary || isChromeDirectoryPickerSupported(),
      hasNativeSecondaryIpc: useNativeSecondary,
      primary: {
        slot: 'primary',
        connected: true,
        folderName: 'Backups',
        displayPath: primaryBackupsPath,
        hasUserPathNote: false,
        permissionState: 'granted',
        readonlySystemRoot: true,
        usesBrowserHandle: false,
        hasNativeOsPath: true,
      },
      secondary: secondaryStatus,
    };
  }

  const primary = await getChromeSlotStatus('primary', prefs.primaryFolderPathDisplay);
  const secondary = await getChromeSlotStatus(
    'secondary',
    prefs.secondaryFolderPath,
    prefs.secondaryVerifiedAt,
    prefs.secondaryVerifyError
  );

  return {
    platform,
    supportsFolderPicker: isChromeDirectoryPickerSupported(),
    hasNativeSecondaryIpc: false,
    primary,
    secondary,
  };
}

export async function getConnectedBackupFolderInfo(): Promise<{
  connected: boolean;
  folderName: string | null;
  displayPath: string | null;
  permissionState: 'granted' | 'prompt' | 'denied' | 'none';
}> {
  const status = await getDualBackupFoldersStatus();
  return {
    connected: status.primary.connected,
    folderName: status.primary.folderName,
    displayPath: status.primary.displayPath,
    permissionState: status.primary.permissionState,
  };
}

export async function connectBackupFolder(slot: BackupFolderSlot = 'primary'): Promise<{
  ok: boolean;
  cancelled?: boolean;
  folderName?: string;
  folderPath?: string;
  verifiedWritable?: boolean;
  error?: string;
}> {
  const platform = detectRuntimePlatform();

  if (platform === 'electron' && window.desktopBridge) {
    if (slot === 'primary') {
      const status = await getDualBackupFoldersStatus();
      return {
        ok: true,
        folderName: status.primary.folderName || 'Backups',
        folderPath: status.primary.displayPath || undefined,
        verifiedWritable: true,
      };
    }
    if (hasNativeSecondaryFolderIpc() && window.desktopBridge.pickBackupFolder) {
      const prefs = loadAutoBackupPreferences();
      const res = await window.desktopBridge.pickBackupFolder(prefs.secondaryFolderPath);
      if (res.cancelled) {
        return { ok: false, cancelled: true };
      }
      if (!res.ok || !res.folderPath) {
        return { ok: false, error: res.error || 'انتخاب پوشه دوم روی هارد ناموفق بود.' };
      }
      saveAutoBackupPreferences({
        secondaryFolderPath: res.folderPath,
        secondaryVerifiedAt: new Date().toISOString(),
        secondaryVerifyError: undefined,
      });
      const name = res.folderPath.split(/[\\/]/).filter(Boolean).pop() || res.folderPath;
      return {
        ok: true,
        folderName: name,
        folderPath: res.folderPath,
        verifiedWritable: true,
      };
    }
    // Older installed .exe updated via OTA: fall straight through WITHOUT any await
    // so Chromium's user-gesture token remains valid for window.showDirectoryPicker().
  }

  if (!isChromeDirectoryPickerSupported()) {
    return {
      ok: false,
      error:
        platform === 'electron'
          ? 'برای انتخاب پوشه دوم در این نسخه ویندوز، فایل نصاب جدید (.exe) را نصب کنید؛ در حال حاضر ذخیره خودکار در مسیر اصلی هارد فعال است.'
          : 'این مرورگر از انتخاب مستقیم پوشه روی هارد پشتیبانی نمی‌کند؛ فایل‌ها از مسیر پیش‌فرض دانلود سیستم ذخیره می‌شوند.',
    };
  }
  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: Record<string, unknown>) => Promise<DirectoryPickerHandle>;
      }
    ).showDirectoryPicker;
    const handle = await picker({
      id: slot === 'primary' ? 'daftar-fani-auto-backup' : 'daftar-fani-auto-backup-2',
      mode: 'readwrite',
      startIn: 'documents',
    });
    let perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
    if (perm !== 'granted') {
      perm = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'granted';
    }
    if (perm !== 'granted') {
      return { ok: false, error: 'مجوز نوشتن در پوشه انتخاب‌شده داده نشد.' };
    }

    // Perform a real write + readback + delete probe right now so we NEVER display a false green "active" badge
    const probe = await probeDirectoryHandleWritable(handle, platform);
    if (!probe.ok) {
      if (slot === 'secondary') {
        await setSavedDirectoryHandle('secondary', null);
        saveAutoBackupPreferences({
          secondaryFolderPath: undefined,
          secondaryVerifiedAt: undefined,
          secondaryVerifyError: probe.error,
        });
      }
      return {
        ok: false,
        verifiedWritable: false,
        error:
          probe.error ||
          `پوشه «${handle.name}» انتخاب شد اما امکان نوشتن واقعی فایل در آن تأیید نشد.`,
      };
    }

    await setSavedDirectoryHandle(slot, handle);
    if (slot === 'primary') {
      saveAutoBackupPreferences({ primaryFolderPathDisplay: undefined });
    } else {
      saveAutoBackupPreferences({
        secondaryFolderPath: undefined,
        secondaryVerifiedAt: new Date().toISOString(),
        secondaryVerifyError: undefined,
      });
    }
    return {
      ok: true,
      folderName: handle.name,
      folderPath: handle.name,
      verifiedWritable: true,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, cancelled: true };
    }
    const diag = explainFileSystemWriteError(err, platform);
    return {
      ok: false,
      error: diag.message,
    };
  }
}

export async function verifyBackupFolderWritable(slot: BackupFolderSlot = 'secondary'): Promise<{
  ok: boolean;
  folderPath?: string;
  verifiedAt?: string;
  error?: string;
}> {
  const platform = detectRuntimePlatform();
  const prefs = loadAutoBackupPreferences();

  if (platform === 'electron' && window.desktopBridge) {
    if (slot === 'primary') {
      try {
        const info = await window.desktopBridge.getStorageInfo();
        const backupsPath =
          info.subfolders?.find((s) => s.name === 'Backups')?.path ||
          `${info.dataRoot.replace(/[\\/]+$/, '')}\\Backups`;
        if (window.desktopBridge.testBackupFolder) {
          const testRes = await window.desktopBridge.testBackupFolder(backupsPath);
          return {
            ok: testRes.ok,
            folderPath: backupsPath,
            verifiedAt: testRes.ok ? new Date().toISOString() : undefined,
            error: testRes.error,
          };
        }
        return {
          ok: info.healthy,
          folderPath: backupsPath,
          verifiedAt: info.healthy ? new Date().toISOString() : undefined,
          error: info.healthy ? undefined : info.healthMessage,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'بررسی مسیر اصلی پشتیبان ناموفق بود.',
        };
      }
    }

    if (hasNativeSecondaryFolderIpc()) {
      const secPath = prefs.secondaryFolderPath?.trim();
      if (!secPath) {
        return { ok: false, error: 'هنوز پوشه‌ای برای مکان دوم انتخاب نشده است.' };
      }
      if (window.desktopBridge.testBackupFolder) {
        const testRes = await window.desktopBridge.testBackupFolder(secPath);
        const nowIso = new Date().toISOString();
        saveAutoBackupPreferences({
          secondaryVerifiedAt: testRes.ok ? nowIso : undefined,
          secondaryVerifyError: testRes.ok ? undefined : testRes.error,
        });
        return {
          ok: testRes.ok,
          folderPath: secPath,
          verifiedAt: testRes.ok ? nowIso : undefined,
          error: testRes.error,
        };
      }
      return { ok: true, folderPath: secPath, verifiedAt: new Date().toISOString() };
    }
  }

  const handle = await getSavedDirectoryHandle(slot);
  if (!handle) {
    return {
      ok: false,
      error:
        slot === 'primary'
          ? 'هنوز پوشه‌ای برای مکان اول انتخاب نشده است.'
          : 'هنوز پوشه‌ای برای مکان دوم انتخاب نشده است.',
    };
  }

  try {
    let perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
    if (perm !== 'granted') {
      perm = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'prompt';
    }
    if (perm !== 'granted') {
      const errMsg = `مجوز نوشتن در پوشه «${handle.name}» تأیید نشد.`;
      if (slot === 'secondary') {
        saveAutoBackupPreferences({ secondaryVerifyError: errMsg });
      }
      return { ok: false, error: errMsg };
    }
    const probe = await probeDirectoryHandleWritable(handle, platform);
    const nowIso = new Date().toISOString();
    if (slot === 'secondary') {
      saveAutoBackupPreferences({
        secondaryVerifiedAt: probe.ok ? nowIso : undefined,
        secondaryVerifyError: probe.ok ? undefined : probe.error,
      });
    }
    return {
      ok: probe.ok,
      folderPath:
        (slot === 'primary' ? prefs.primaryFolderPathDisplay : prefs.secondaryFolderPath)?.trim() ||
        handle.name,
      verifiedAt: probe.ok ? nowIso : undefined,
      error: probe.error,
    };
  } catch (err) {
    const diag = explainFileSystemWriteError(err, platform);
    if (slot === 'secondary') {
      saveAutoBackupPreferences({ secondaryVerifyError: diag.message });
    }
    return { ok: false, error: diag.message };
  }
}

export async function authorizeBackupFolder(slot: BackupFolderSlot = 'primary'): Promise<{
  ok: boolean;
  cancelled?: boolean;
  folderName?: string;
  folderPath?: string;
  error?: string;
}> {
  if (
    detectRuntimePlatform() === 'electron' &&
    (slot === 'primary' || hasNativeSecondaryFolderIpc())
  ) {
    return connectBackupFolder(slot);
  }
  const handle = await getSavedDirectoryHandle(slot);
  if (!handle) {
    return connectBackupFolder(slot);
  }
  try {
    const perm = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'granted';
    if (perm === 'granted') {
      const probe = await probeDirectoryHandleWritable(handle, detectRuntimePlatform());
      if (!probe.ok) {
        if (slot === 'secondary') {
          saveAutoBackupPreferences({ secondaryVerifyError: probe.error });
        }
        return { ok: false, error: probe.error };
      }
      const prefs = loadAutoBackupPreferences();
      const note =
        slot === 'primary' ? prefs.primaryFolderPathDisplay : prefs.secondaryFolderPath;
      if (slot === 'secondary') {
        saveAutoBackupPreferences({
          secondaryVerifiedAt: new Date().toISOString(),
          secondaryVerifyError: undefined,
        });
      }
      return {
        ok: true,
        folderName: handle.name,
        folderPath: note?.trim() || handle.name,
      };
    }
  } catch {
    // Fall back to full picker if existing handle cannot be re-authorized
  }
  return connectBackupFolder(slot);
}

export async function connectChromeBackupFolder(): Promise<{
  ok: boolean;
  cancelled?: boolean;
  folderName?: string;
  error?: string;
}> {
  return connectBackupFolder('primary');
}

export async function disconnectBackupFolder(slot: BackupFolderSlot = 'primary'): Promise<void> {
  if (detectRuntimePlatform() === 'electron' && slot === 'primary') {
    return;
  }
  await setSavedDirectoryHandle(slot, null);
  if (slot === 'primary') {
    saveAutoBackupPreferences({ primaryFolderPathDisplay: undefined });
  } else {
    saveAutoBackupPreferences({
      secondaryFolderPath: undefined,
      secondaryVerifiedAt: undefined,
      secondaryVerifyError: undefined,
    });
  }
}

export async function disconnectChromeBackupFolder(): Promise<void> {
  await disconnectBackupFolder('primary');
}

export function saveBackupFolderPathDisplayNote(
  slot: BackupFolderSlot,
  fullPathNote: string
): AutoBackupPreferences {
  const cleaned = fullPathNote.trim() || undefined;
  return slot === 'primary'
    ? saveAutoBackupPreferences({ primaryFolderPathDisplay: cleaned })
    : saveAutoBackupPreferences({ secondaryFolderPath: cleaned });
}

export async function openDesktopBackupFolder(folderPath: string): Promise<{ ok: boolean; error?: string }> {
  if (detectRuntimePlatform() !== 'electron' || !window.desktopBridge) {
    return { ok: false, error: 'باز کردن پوشه فقط در نسخه نصب‌شده ویندوز فعال است.' };
  }
  if (window.desktopBridge.openFolderPath) {
    return window.desktopBridge.openFolderPath(folderPath);
  }
  return window.desktopBridge.openStorageFolder('Backups');
}

/**
 * Requests Chrome/Browser persistent storage so IndexedDB is protected from automatic eviction.
 */
export async function requestPersistentBrowserStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

function appendRtlSheet(
  XLSX: typeof import('xlsx'),
  wb: import('xlsx').WorkBook,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  colWidths?: number[]
) {
  const safeName = sheetName.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
  const aoa: Array<Array<string | number>> = [
    headers,
    ...(rows.length > 0 ? rows : [['اطلاعاتی در این بخش ثبت نشده است']]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ rightToLeft: true }];
  ws['!cols'] = headers.map((_, idx) => ({
    wch: colWidths?.[idx] ?? 20,
  }));
  XLSX.utils.book_append_sheet(wb, ws, safeName);
}

/**
 * Generates a complete, multi-sheet RTL Excel (.xlsx) workbook containing ALL tables of the app.
 */
export async function buildFullBackupExcelBlob(
  pkg: SyncPackage,
  jalaliDisplayStamp: string
): Promise<Blob> {
  const XLSX = await import('xlsx');
  const projects = (pkg.records.projects ?? []) as unknown as Project[];
  const budgets = (pkg.records.budgets ?? []) as unknown as ProjectBudget[];
  const payments = (pkg.records.payments ?? []) as unknown as PaymentRecord[];
  const statements = (pkg.records.progressStatements ?? []) as unknown as ProgressStatement[];
  const proposals = (pkg.records.proposals ?? []) as unknown as BudgetProposal[];
  const actions = (pkg.records.actions ?? []) as unknown as ActionItem[];
  const documents = (pkg.records.documents ?? []) as unknown as DocumentItem[];
  const people = (pkg.records.people ?? []) as unknown as Person[];
  const submissions = (pkg.records.formSubmissions ?? []) as unknown as FormSubmission[];

  const projectTitleById = new Map(projects.map((p) => [p.id, `${p.code} — ${p.title}`]));

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  // Sheet 1: Summary
  appendRtlSheet(
    XLSX,
    wb,
    'خلاصه پشتیبان',
    ['عنوان', 'مقدار'],
    [
      ['سامانه', 'دفتر فنی اداره گلزار شهدا'],
      ['زمان پشتیبان‌گیری (شمسی)', jalaliDisplayStamp],
      ['دستگاه مبدا', pkg.sourceDeviceName],
      ['تعداد پرونده پروژه‌ها', projects.length],
      ['تعداد ردیف‌های بودجه و اعتبارات', budgets.length],
      ['تعداد سوابق پرداخت‌ها', payments.length],
      ['تعداد صورت‌وضعیت‌ها', statements.length],
      ['تعداد پیشنهادهای بودجه', proposals.length],
      ['تعداد اقدامات و پیگیری‌ها', actions.length],
      ['تعداد اسناد و مکاتبات', documents.length],
      ['تعداد اشخاص و امضاکنندگان', people.length],
      ['تعداد فرم‌های سازمانی تکمیل‌شده', submissions.length],
      ['تعداد فایل‌های پیوست', pkg.attachmentsMeta.length],
    ],
    [32, 42]
  );

  // Sheet 2: Projects
  appendRtlSheet(
    XLSX,
    wb,
    'پروژه‌ها',
    [
      'کد پروژه',
      'عنوان پروژه',
      'نوع',
      'وضعیت',
      'پیشرفت فیزیکی (%)',
      'محل اجرا',
      'پیمانکار',
      'ناظر',
      'مشاور',
      'کارفرما',
      'شماره قرارداد',
      'تاریخ قرارداد',
      'مبلغ قرارداد (ریال)',
      'مدت قرارداد',
      'شماره دستور مدیرعامل',
      'سال مالی',
      'کد بودجه',
      'منبع تأمین',
      'توضیحات',
    ],
    projects.map((p) => [
      p.code || '',
      p.title || '',
      p.type || '',
      p.status || '',
      Number(p.physicalProgress || 0),
      p.location || '',
      p.contractor || '',
      p.supervisorName || '',
      p.consultantName || '',
      p.client || '',
      p.contractNumber || '',
      formatJalaliDate(p.contractDate),
      Number(p.contractAmount || 0),
      p.contractDuration || '',
      p.ceoOrderNumber || '',
      p.fiscalYear || '',
      p.budgetCode || '',
      p.fundingSource || '',
      p.description || '',
    ]),
    [14, 34, 12, 14, 14, 22, 24, 20, 20, 20, 18, 14, 20, 14, 18, 10, 16, 18, 36]
  );

  // Sheet 3: Budgets
  appendRtlSheet(
    XLSX,
    wb,
    'بودجه و اعتبارات',
    [
      'پروژه',
      'سال مالی',
      'کد بودجه',
      'منبع تأمین',
      'اعتبار مصوب (ریال)',
      'اعتبار ابلاغی (ریال)',
      'اعتبار تخصیص‌یافته (ریال)',
      'تأمین اعتبار (ریال)',
      'مبلغ تعهدشده (ریال)',
      'صورت‌وضعیت ارائه‌شده (ریال)',
      'صورت‌وضعیت تأییدشده (ریال)',
      'تاریخ تخصیص',
      'توضیحات',
    ],
    budgets.map((b) => [
      projectTitleById.get(b.projectId) || b.projectId,
      b.fiscalYear || '',
      b.budgetCode || '',
      b.fundingSource || '',
      Number(b.approvedCredit || 0),
      Number(b.notifiedCredit || 0),
      Number(b.allocatedCredit || 0),
      Number(b.fundedCredit || 0),
      Number(b.committedAmount || 0),
      Number(b.submittedStatementAmount || 0),
      Number(b.approvedStatementAmount || 0),
      formatJalaliDate(b.allocationDate),
      b.notes || '',
    ]),
    [34, 10, 16, 18, 20, 20, 20, 20, 20, 20, 20, 14, 30]
  );

  // Sheet 4: Payments
  appendRtlSheet(
    XLSX,
    wb,
    'سوابق پرداخت‌ها',
    [
      'پروژه',
      'تاریخ پرداخت',
      'مبلغ پرداخت (ریال)',
      'وضعیت',
      'شماره سند مالی',
      'مرجع صورت‌وضعیت',
      'پیمانکار',
      'شماره قرارداد',
      'شرح',
    ],
    payments.map((pay) => [
      projectTitleById.get(pay.projectId) || pay.projectId,
      formatJalaliDate(pay.date),
      Number(pay.amount || 0),
      pay.paymentStatus || 'پرداخت قطعی',
      pay.voucherNumber || '',
      pay.statementRef || '',
      pay.contractorName || '',
      pay.contractNumber || '',
      pay.description || '',
    ]),
    [34, 14, 20, 14, 18, 20, 22, 18, 34]
  );

  // Sheet 5: Progress Statements
  appendRtlSheet(
    XLSX,
    wb,
    'صورت‌وضعیت‌ها',
    [
      'کد پروژه',
      'عنوان پروژه',
      'شماره صورت‌وضعیت',
      'نوع',
      'وضعیت',
      'پیمانکار',
      'تاریخ دریافت',
      'مبلغ دوره (ریال)',
      'مبلغ تجمعی (ریال)',
      'ارزش افزوده (ریال)',
      'کسورات (ریال)',
      'خالص قابل پرداخت (ریال)',
      'نتیجه کنترل فنی',
      'توضیحات کارشناسی',
    ],
    statements.map((s) => [
      s.projectCode || '',
      s.projectTitle || '',
      s.statementNumber || '',
      s.statementType || '',
      s.status || '',
      s.contractorName || '',
      formatJalaliDate(s.receiptDate),
      Number(s.currentStatementAmount || 0),
      Number(s.cumulativeAmount || 0),
      Number(s.vatAmount || 0),
      Number(s.deductionsAmount || 0),
      Number(s.netPayableAmount || 0),
      s.technicalReviewResult || '',
      s.expertOpinion || '',
    ]),
    [14, 32, 16, 12, 14, 22, 14, 20, 20, 18, 18, 20, 18, 34]
  );

  // Sheet 6: Proposals
  appendRtlSheet(
    XLSX,
    wb,
    'پیشنهادهای بودجه',
    [
      'سال مالی',
      'کد',
      'عنوان پروژه پیشنهادی',
      'نوع',
      'محل اجرا',
      'اولویت',
      'وضعیت',
      'مبلغ برآوردی (ریال)',
      'مسئول',
      'واحد متقاضی',
      'شرح',
    ],
    proposals.map((pr) => [
      pr.fiscalYear || '',
      pr.projectCode || '',
      pr.title || '',
      pr.projectType || '',
      pr.location || '',
      pr.priority || '',
      pr.proposalStatus || 'پیش‌نویس',
      Number(pr.estimatedAmount || 0),
      pr.responsiblePerson || '',
      pr.department || '',
      pr.description || '',
    ]),
    [10, 14, 34, 12, 22, 12, 14, 20, 20, 20, 34]
  );

  // Sheet 7: Actions
  appendRtlSheet(
    XLSX,
    wb,
    'اقدامات و پیگیری‌ها',
    [
      'عنوان اقدام',
      'پروژه مرتبط',
      'اولویت',
      'وضعیت',
      'تاریخ ثبت',
      'مهلت انجام',
      'تاریخ تکمیل',
      'شرح',
      'نتیجه پیگیری',
      'یادداشت',
    ],
    actions.map((a) => [
      a.title || '',
      a.projectId ? projectTitleById.get(a.projectId) || a.projectId : '',
      a.priority || '',
      a.status || '',
      formatJalaliDate(a.registeredDate),
      formatJalaliDate(a.dueDate),
      formatJalaliDate(a.completedDate),
      a.description || '',
      a.followUpResult || '',
      a.notes || '',
    ]),
    [32, 30, 12, 14, 14, 14, 14, 34, 30, 26]
  );

  // Sheet 8: Documents
  appendRtlSheet(
    XLSX,
    wb,
    'اسناد و مکاتبات',
    [
      'دسته‌بندی',
      'شماره سند/نامه',
      'تاریخ',
      'موضوع',
      'فرستنده / گیرنده',
      'پروژه مرتبط',
      'وضعیت',
      'خلاصه',
    ],
    documents.map((d) => [
      d.category || '',
      d.documentNumber || '',
      formatJalaliDate(d.date),
      d.subject || '',
      d.senderOrReceiver || '',
      d.projectId ? projectTitleById.get(d.projectId) || d.projectId : '',
      d.status || '',
      d.summary || '',
    ]),
    [16, 18, 14, 34, 24, 30, 14, 36]
  );

  // Sheet 9: People
  appendRtlSheet(
    XLSX,
    wb,
    'اشخاص و امضاکنندگان',
    ['نام و نام خانوادگی', 'سمت', 'واحد / بخش', 'کد پرسنلی', 'وضعیت'],
    people.map((per) => [
      per.fullName || '',
      per.roleTitle || '',
      per.department || '',
      per.personnelCode || '',
      per.active ? 'فعال' : 'غیرفعال',
    ]),
    [26, 26, 24, 16, 12]
  );

  // Sheet 10: Organizational Forms Submissions
  appendRtlSheet(
    XLSX,
    wb,
    'فرم‌های سازمانی',
    ['عنوان فرم', 'کد فرم', 'شماره ثبت', 'تاریخ ثبت', 'وضعیت', 'پروژه مرتبط', 'تعداد فیلد/ردیف'],
    submissions.map((sub) => {
      const rowCount = Array.isArray((sub.values as { rows?: unknown[] } | undefined)?.rows)
        ? ((sub.values as { rows: unknown[] }).rows.length)
        : Object.keys(sub.values || {}).length;
      return [
        sub.templateTitle || '',
        sub.templateCode || '',
        sub.submissionNumber || '',
        formatJalaliDate(sub.submissionDate),
        sub.status || '',
        sub.projectId ? projectTitleById.get(sub.projectId) || sub.projectId : '',
        formatAmount(rowCount),
      ];
    }),
    [34, 16, 18, 14, 14, 30, 16]
  );

  const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function formatWhereSummary(
  locations: SavedBackupLocationDetail[],
  warning?: string
): string {
  if (locations.length === 0) return 'مسیر ذخیره نامشخص است.';
  let text =
    locations.length >= 2
      ? `در ${toPersianDigits(locations.length)} مسیر روی هارد ذخیره شد:\n` +
        locations
          .map((loc, idx) => `${toPersianDigits(idx + 1)}) ${loc.locationPath}`)
          .join('\n')
      : `در مسیر زیر روی هارد ذخیره شد:\n${locations[0].locationPath}`;
  if (warning) {
    text += `\n(توجه: ${warning})`;
  }
  return text;
}

/**
 * Exports BOTH complete JSON (100% restorable) and complete multi-sheet Excel (.xlsx)
 * with Jalali date & time filename into up to TWO hard-drive locations simultaneously.
 */
export async function exportFullJsonAndExcelBackup(options: {
  deviceId: string;
  deviceName: string;
  fingerprint?: string;
  mode?: 'downloads-and-folder' | 'silent-folder-only';
  userGesture?: boolean;
}): Promise<AutoBackupExportResult> {
  const now = new Date();
  const exportedAt = now.toISOString();
  const { baseName, jalaliDisplayStamp } = buildJalaliBackupStamp(now);
  const jsonFileName = `${baseName}.json`;
  const excelFileName = `${baseName}.xlsx`;

  try {
    const platform = detectRuntimePlatform();
    const prefs = loadAutoBackupPreferences();

    // Eagerly acquire/verify Chromium directory handles BEFORE heavy async export work
    // so transient user-gesture activation stays valid when requesting readwrite permissions.
    const preparedHandles: Partial<
      Record<BackupFolderSlot, { handle: DirectoryPickerHandle; perm: string }>
    > = {};
    if (
      isChromeDirectoryPickerSupported() &&
      (platform !== 'electron' || !hasNativeSecondaryFolderIpc())
    ) {
      const slotsToPrepare: BackupFolderSlot[] =
        platform === 'electron' ? ['secondary'] : ['primary', 'secondary'];
      for (const slot of slotsToPrepare) {
        const handle = await getSavedDirectoryHandle(slot);
        if (!handle) continue;
        try {
          let perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
          if (perm === 'prompt' && options.userGesture && options.mode !== 'silent-folder-only') {
            perm = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'prompt';
          }
          preparedHandles[slot] = { handle, perm };
        } catch {
          preparedHandles[slot] = { handle, perm: 'prompt' };
        }
      }
    }

    const pkg = await buildSyncPackage(options.deviceId, options.deviceName, true, true);
    const jsonBlob = new Blob([JSON.stringify(pkg, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const excelBlob = await buildFullBackupExcelBlob(pkg, jalaliDisplayStamp);

    const savedLocations: SavedBackupLocationDetail[] = [];
    let secondaryWarning: string | undefined;

    // 1. Electron Windows Desktop: save directly to activeDataRoot\Backups (Location 1) AND optional Location 2
    if (platform === 'electron' && window.desktopBridge) {
      const jsonOutcome = await saveBinaryFile(
        jsonBlob,
        jsonFileName,
        'backups',
        'application/json;charset=utf-8',
        { interactive: false }
      );
      const excelOutcome = await saveBinaryFile(
        excelBlob,
        excelFileName,
        'backups',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        { interactive: false }
      );

      if (jsonOutcome.ok && excelOutcome.ok) {
        let primaryDir = '';
        if (jsonOutcome.savedPath) {
          primaryDir = extractDirname(jsonOutcome.savedPath);
        } else {
          try {
            const info = await window.desktopBridge.getStorageInfo();
            primaryDir =
              info.subfolders?.find((s) => s.name === 'Backups')?.path ||
              `${info.dataRoot.replace(/[\\/]+$/, '')}\\Backups`;
          } catch {
            primaryDir = 'پوشه Backups در مسیر اصلی ذخیره برنامه';
          }
        }
        savedLocations.push({
          slot: 'primary',
          label: 'مکان ۱ (مسیر اصلی روی هارد)',
          locationPath: primaryDir,
          jsonPath: jsonOutcome.savedPath,
          excelPath: excelOutcome.savedPath,
        });
      }

      const secondaryPath = prefs.secondaryFolderPath?.trim();
      if (secondaryPath && window.desktopBridge.saveFileToFolder) {
        try {
          const [jsonB64, excelB64] = await Promise.all([
            blobToBase64Raw(jsonBlob),
            blobToBase64Raw(excelBlob),
          ]);
          const j2 = await window.desktopBridge.saveFileToFolder({
            dirPath: secondaryPath,
            filename: jsonFileName,
            base64Data: jsonB64,
          });
          const x2 = await window.desktopBridge.saveFileToFolder({
            dirPath: secondaryPath,
            filename: excelFileName,
            base64Data: excelB64,
          });
          if (j2.ok && x2.ok) {
            savedLocations.push({
              slot: 'secondary',
              label: 'مکان ۲ (پوشه پشتیبان دوم روی هارد)',
              locationPath: secondaryPath,
              jsonPath: j2.savedPath,
              excelPath: x2.savedPath,
            });
            saveAutoBackupPreferences({
              secondaryVerifiedAt: exportedAt,
              secondaryVerifyError: undefined,
            });
          } else {
            secondaryWarning =
              j2.error || x2.error || `ذخیره در مسیر دوم (${secondaryPath}) ناموفق بود.`;
            saveAutoBackupPreferences({ secondaryVerifyError: secondaryWarning });
          }
        } catch (secErr) {
          secondaryWarning =
            secErr instanceof Error
              ? secErr.message
              : `ذخیره در مسیر دوم (${secondaryPath}) ناموفق بود.`;
          saveAutoBackupPreferences({ secondaryVerifyError: secondaryWarning });
        }
      } else if (preparedHandles.secondary) {
        const { handle: secHandle, perm } = preparedHandles.secondary;
        const secLabel = secondaryPath || secHandle.name || 'پوشه دوم';
        if (perm === 'granted') {
          const j2Res = await writeBlobToConnectedFolder(secHandle, jsonFileName, jsonBlob, platform);
          const x2Res = j2Res.ok
            ? await writeBlobToConnectedFolder(secHandle, excelFileName, excelBlob, platform)
            : { ok: false, error: j2Res.error };
          if (j2Res.ok && x2Res.ok) {
            savedLocations.push({
              slot: 'secondary',
              label: 'مکان ۲ (پوشه پشتیبان دوم روی هارد)',
              locationPath: secLabel,
            });
            saveAutoBackupPreferences({
              secondaryVerifiedAt: exportedAt,
              secondaryVerifyError: undefined,
            });
          } else {
            secondaryWarning =
              j2Res.error ||
              x2Res.error ||
              `نوشتن فایل در مسیر دوم (${secLabel}) کامل نشد.`;
            saveAutoBackupPreferences({ secondaryVerifyError: secondaryWarning });
          }
        } else {
          secondaryWarning = `مجوز نوشتن در مسیر دوم (${secLabel}) تأیید نشده است؛ در بخش پشتیبان‌گیری دکمه «تأیید دسترسی» را بزنید.`;
          saveAutoBackupPreferences({ secondaryVerifyError: secondaryWarning });
        }
      }

      if (savedLocations.length === 0) {
        return {
          ok: false,
          baseName,
          jsonFileName,
          excelFileName,
          jalaliDisplayStamp,
          exportedAt,
          target: 'folder',
          savedLocations: [],
          whereSummaryText: '',
          error:
            jsonOutcome.error ||
            excelOutcome.error ||
            secondaryWarning ||
            'ذخیره فایل‌های پشتیبان روی هارد ناموفق بود.',
        };
      }

      const whereSummaryText = formatWhereSummary(savedLocations, secondaryWarning);
      saveAutoBackupPreferences({
        lastExportedAt: exportedAt,
        lastExportedFingerprint: options.fingerprint,
        lastExportedBaseName: baseName,
        lastExportedTarget: 'folder',
        lastSavedLocations: savedLocations.map((l) => l.locationPath),
        lastExportWarning: secondaryWarning,
      });

      return {
        ok: true,
        baseName,
        jsonFileName,
        excelFileName,
        jalaliDisplayStamp,
        exportedAt,
        target: 'folder',
        folderName: savedLocations[0].locationPath,
        savedLocations,
        whereSummaryText,
        warning: secondaryWarning,
      };
    }

    // 2. Web / Chrome: write to connected hard-drive folders (Location 1 + Location 2)
    if (isChromeDirectoryPickerSupported()) {
      const slots: Array<{ slot: BackupFolderSlot; pathNote?: string; label: string }> = [
        {
          slot: 'primary',
          pathNote: prefs.primaryFolderPathDisplay,
          label: 'مکان ۱ (پوشه اول روی هارد)',
        },
        {
          slot: 'secondary',
          pathNote: prefs.secondaryFolderPath,
          label: 'مکان ۲ (پوشه دوم روی هارد)',
        },
      ];

      for (const item of slots) {
        const prepared = preparedHandles[item.slot];
        if (!prepared) continue;
        const { handle, perm } = prepared;
        const locLabel = item.pathNote?.trim() || handle.name || 'پوشه انتخاب‌شده';
        if (perm === 'granted') {
          const jRes = await writeBlobToConnectedFolder(handle, jsonFileName, jsonBlob, platform);
          const xRes = jRes.ok
            ? await writeBlobToConnectedFolder(handle, excelFileName, excelBlob, platform)
            : { ok: false, error: jRes.error };
          if (jRes.ok && xRes.ok) {
            savedLocations.push({
              slot: item.slot,
              label: item.label,
              locationPath: locLabel,
            });
            if (item.slot === 'secondary') {
              saveAutoBackupPreferences({
                secondaryVerifiedAt: exportedAt,
                secondaryVerifyError: undefined,
              });
            }
          } else {
            const failMsg =
              jRes.error || xRes.error || `نوشتن فایل در پوشه «${locLabel}» کامل نشد.`;
            secondaryWarning = secondaryWarning || failMsg;
            if (item.slot === 'secondary') {
              saveAutoBackupPreferences({ secondaryVerifyError: failMsg });
            }
          }
        } else if (item.slot === 'secondary' || perm === 'denied') {
          const permMsg = `مجوز نوشتن در پوشه «${locLabel}» تأیید نشده است.`;
          secondaryWarning = secondaryWarning || permMsg;
          if (item.slot === 'secondary') {
            saveAutoBackupPreferences({ secondaryVerifyError: permMsg });
          }
        }
      }
    }

    if (options.mode === 'silent-folder-only') {
      if (savedLocations.length === 0) {
        return {
          ok: false,
          baseName,
          jsonFileName,
          excelFileName,
          jalaliDisplayStamp,
          exportedAt,
          target: 'folder',
          savedLocations: [],
          whereSummaryText: '',
          error: 'پوشه ذخیره خودکار متصل نیست یا مجوز نوشتن فعال نیست.',
        };
      }
      const whereSummaryText = formatWhereSummary(savedLocations, secondaryWarning);
      saveAutoBackupPreferences({
        lastExportedAt: exportedAt,
        lastExportedFingerprint: options.fingerprint,
        lastExportedBaseName: baseName,
        lastExportedTarget: 'folder',
        lastSavedLocations: savedLocations.map((l) => l.locationPath),
      });
      return {
        ok: true,
        baseName,
        jsonFileName,
        excelFileName,
        jalaliDisplayStamp,
        exportedAt,
        target: 'folder',
        folderName: savedLocations.map((l) => l.locationPath).join(' ، '),
        savedLocations,
        whereSummaryText,
        warning: secondaryWarning,
      };
    }

    // If direct hard-drive folders succeeded, do NOT trigger redundant system Downloads popups.
    if (savedLocations.length > 0) {
      const whereSummaryText = formatWhereSummary(savedLocations, secondaryWarning);
      saveAutoBackupPreferences({
        lastExportedAt: exportedAt,
        lastExportedFingerprint: options.fingerprint,
        lastExportedBaseName: baseName,
        lastExportedTarget: 'folder',
        lastSavedLocations: savedLocations.map((l) => l.locationPath),
      });
      return {
        ok: true,
        baseName,
        jsonFileName,
        excelFileName,
        jalaliDisplayStamp,
        exportedAt,
        target: 'folder',
        folderName: savedLocations.map((l) => l.locationPath).join(' ، '),
        savedLocations,
        whereSummaryText,
        warning: secondaryWarning,
      };
    }

    // 3. Fallback when NO hard-drive folder is connected yet (Android SAF or system Downloads folder)
    const jsonOutcome = await saveBinaryFile(
      jsonBlob,
      jsonFileName,
      'backups',
      'application/json;charset=utf-8',
      { interactive: false }
    );
    await waitMs(350);
    const excelOutcome = await saveBinaryFile(
      excelBlob,
      excelFileName,
      'backups',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      { interactive: false }
    );

    const downloadedOk = jsonOutcome.ok && excelOutcome.ok;
    if (!downloadedOk) {
      return {
        ok: false,
        baseName,
        jsonFileName,
        excelFileName,
        jalaliDisplayStamp,
        exportedAt,
        target: 'downloads',
        savedLocations: [],
        whereSummaryText: '',
        error:
          jsonOutcome.error ||
          excelOutcome.error ||
          'ذخیره فایل‌های پشتیبان ناموفق بود.',
      };
    }

    const fallbackPath =
      platform === 'android' && jsonOutcome.savedPath
        ? extractDirname(jsonOutcome.savedPath)
        : 'پوشه پیش‌فرض Downloads سیستم روی هارد (برای انتخاب ۲ پوشه دلخواه، از تنظیمات پشتیبان فوری استفاده کنید)';

    savedLocations.push({
      slot: 'system-downloads',
      label: platform === 'android' ? 'حافظه دستگاه اندروید' : 'پوشه Downloads سیستم',
      locationPath: fallbackPath,
      jsonPath: jsonOutcome.savedPath,
      excelPath: excelOutcome.savedPath,
    });

    const whereSummaryText = formatWhereSummary(savedLocations, secondaryWarning);
    saveAutoBackupPreferences({
      lastExportedAt: exportedAt,
      lastExportedFingerprint: options.fingerprint,
      lastExportedBaseName: baseName,
      lastExportedTarget: 'downloads',
      lastSavedLocations: savedLocations.map((l) => l.locationPath),
    });

    return {
      ok: true,
      baseName,
      jsonFileName,
      excelFileName,
      jalaliDisplayStamp,
      exportedAt,
      target: 'downloads',
      folderName: fallbackPath,
      savedLocations,
      whereSummaryText,
      warning: secondaryWarning,
    };
  } catch (err) {
    return {
      ok: false,
      baseName,
      jsonFileName,
      excelFileName,
      jalaliDisplayStamp,
      exportedAt,
      target: 'downloads',
      savedLocations: [],
      whereSummaryText: '',
      error: err instanceof Error ? err.message : 'خطا در تولید فایل‌های پشتیبان JSON و اکسل',
    };
  }
}
