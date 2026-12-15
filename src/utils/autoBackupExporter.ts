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

export interface AutoBackupPreferences {
  autoDownloadOnExit: boolean;
  autoPeriodicEnabled: boolean;
  intervalMinutes: 10 | 15 | 30 | 60;
  warnBeforeBrowserClose: boolean;
  primaryFolderPathDisplay?: string;
  secondaryFolderPath?: string;
  lastExportedAt?: string;
  lastExportedFingerprint?: string;
  lastExportedBaseName?: string;
  lastExportedTarget?: 'downloads' | 'folder' | 'both';
  lastSavedLocations?: string[];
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
}

export interface DualBackupFoldersStatus {
  platform: RuntimePlatform;
  supportsFolderPicker: boolean;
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
interface DirectoryPickerHandle {
  name: string;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob | string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<string>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<string>;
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
      lastExportedAt: parsed.lastExportedAt,
      lastExportedFingerprint: parsed.lastExportedFingerprint,
      lastExportedBaseName: parsed.lastExportedBaseName,
      lastExportedTarget: parsed.lastExportedTarget,
      lastSavedLocations: Array.isArray(parsed.lastSavedLocations)
        ? parsed.lastSavedLocations.filter((x): x is string => typeof x === 'string')
        : undefined,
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
  return next;
}

/**
 * Builds a clean Jalali-dated filename base, e.g.:
 * "بک‌آپ-دفتر-فنی-تاریخ-1405-09-09-ساعت-14-35"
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
    baseName: `بک‌آپ-دفتر-فنی-تاریخ-${jy}-${jm}-${jd}-ساعت-${hh}-${mm}`,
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
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    return await new Promise<DirectoryPickerHandle | null>((resolve) => {
      const tx = db.transaction(FS_HANDLE_STORE_NAME, 'readonly');
      const req = tx.objectStore(FS_HANDLE_STORE_NAME).get(FS_HANDLE_KEYS[slot]);
      req.onsuccess = () => resolve((req.result as DirectoryPickerHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function setSavedDirectoryHandle(
  slot: BackupFolderSlot,
  handle: DirectoryPickerHandle | null
): Promise<void> {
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

async function getChromeSlotStatus(
  slot: BackupFolderSlot,
  userPathNote?: string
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
  };
}

function hasNativeSecondaryFolderIpc(): boolean {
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
      };
    } else {
      secondaryStatus = await getChromeSlotStatus('secondary', prefs.secondaryFolderPath);
    }

    return {
      platform,
      supportsFolderPicker: useNativeSecondary || isChromeDirectoryPickerSupported(),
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
  const secondary = await getChromeSlotStatus('secondary', prefs.secondaryFolderPath);

  return {
    platform,
    supportsFolderPicker: isChromeDirectoryPickerSupported(),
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
      saveAutoBackupPreferences({ secondaryFolderPath: res.folderPath });
      const name = res.folderPath.split(/[\\/]/).filter(Boolean).pop() || res.folderPath;
      return { ok: true, folderName: name, folderPath: res.folderPath };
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
    await setSavedDirectoryHandle(slot, handle);
    if (slot === 'primary') {
      saveAutoBackupPreferences({ primaryFolderPathDisplay: undefined });
    } else {
      saveAutoBackupPreferences({ secondaryFolderPath: undefined });
    }
    return { ok: true, folderName: handle.name, folderPath: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, cancelled: true };
    }
    if (platform === 'electron') {
      return {
        ok: false,
        error:
          'نسخه نصبی فعلی ویندوز اجازه انتخاب پوشه دوم را به پنجره نداد؛ برای انتخابگر بومی مسیر دوم، بسته نصاب جدید (.exe) را نصب کنید. مسیر اصلی پشتیبان روی هارد همچنان فعال است.',
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'انتخاب پوشه پشتیبان خودکار ناموفق بود.',
    };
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
      const prefs = loadAutoBackupPreferences();
      const note =
        slot === 'primary' ? prefs.primaryFolderPathDisplay : prefs.secondaryFolderPath;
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
    saveAutoBackupPreferences({ secondaryFolderPath: undefined });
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

async function writeBlobToConnectedFolder(
  handle: DirectoryPickerHandle,
  filename: string,
  blob: Blob
): Promise<boolean> {
  try {
    const writableHandle = await handle.getFileHandle(filename, { create: true });
    const writable = await writableHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  } catch {
    return false;
  }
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
    const pkg = await buildSyncPackage(options.deviceId, options.deviceName, true, true);
    const jsonBlob = new Blob([JSON.stringify(pkg, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const excelBlob = await buildFullBackupExcelBlob(pkg, jalaliDisplayStamp);

    const platform = detectRuntimePlatform();
    const prefs = loadAutoBackupPreferences();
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
          } else {
            secondaryWarning =
              j2.error || x2.error || `ذخیره در مسیر دوم (${secondaryPath}) ناموفق بود.`;
          }
        } catch (secErr) {
          secondaryWarning =
            secErr instanceof Error
              ? secErr.message
              : `ذخیره در مسیر دوم (${secondaryPath}) ناموفق بود.`;
        }
      } else if (isChromeDirectoryPickerSupported()) {
        // Fallback for OTA-updated Electron shells using Chromium DirectoryPickerHandle in Location 2
        const secHandle = await getSavedDirectoryHandle('secondary');
        if (secHandle) {
          try {
            let perm = (await secHandle.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
            if (perm === 'prompt' && options.userGesture && options.mode !== 'silent-folder-only') {
              perm = (await secHandle.requestPermission?.({ mode: 'readwrite' })) ?? 'prompt';
            }
            if (perm === 'granted') {
              const j2Ok = await writeBlobToConnectedFolder(secHandle, jsonFileName, jsonBlob);
              const x2Ok = await writeBlobToConnectedFolder(secHandle, excelFileName, excelBlob);
              if (j2Ok && x2Ok) {
                savedLocations.push({
                  slot: 'secondary',
                  label: 'مکان ۲ (پوشه پشتیبان دوم روی هارد)',
                  locationPath: secondaryPath || secHandle.name || 'پوشه دوم',
                });
              } else {
                secondaryWarning = `نوشتن فایل در مسیر دوم (${secondaryPath || secHandle.name}) کامل نشد.`;
              }
            } else {
              secondaryWarning = `مجوز نوشتن در مسیر دوم (${secondaryPath || secHandle.name}) نیازمند تأیید است.`;
            }
          } catch {
            secondaryWarning = `دسترسی به مسیر دوم (${secondaryPath || secHandle.name}) برقرار نشد.`;
          }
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
        const handle = await getSavedDirectoryHandle(item.slot);
        if (!handle) continue;
        try {
          let perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
          if (perm === 'prompt' && options.userGesture && options.mode !== 'silent-folder-only') {
            perm = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'prompt';
          }
          if (perm === 'granted') {
            const jOk = await writeBlobToConnectedFolder(handle, jsonFileName, jsonBlob);
            const xOk = await writeBlobToConnectedFolder(handle, excelFileName, excelBlob);
            if (jOk && xOk) {
              savedLocations.push({
                slot: item.slot,
                label: item.label,
                locationPath: item.pathNote?.trim() || handle.name || 'پوشه انتخاب‌شده',
              });
            } else {
              secondaryWarning =
                secondaryWarning || `نوشتن فایل در پوشه «${item.pathNote?.trim() || handle.name}» کامل نشد.`;
            }
          } else if (item.slot === 'secondary' || perm === 'denied') {
            secondaryWarning =
              secondaryWarning ||
              `مجوز نوشتن در پوشه «${item.pathNote?.trim() || handle.name}» تأیید نشده است.`;
          }
        } catch {
          // Continue to remaining slot or fallback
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
