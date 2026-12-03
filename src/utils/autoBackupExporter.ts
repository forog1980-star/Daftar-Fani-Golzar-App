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
import { saveBinaryFile } from './platformBridge';

export interface AutoBackupPreferences {
  autoDownloadOnExit: boolean;
  autoPeriodicEnabled: boolean;
  intervalMinutes: 10 | 15 | 30 | 60;
  warnBeforeBrowserClose: boolean;
  lastExportedAt?: string;
  lastExportedFingerprint?: string;
  lastExportedBaseName?: string;
  lastExportedTarget?: 'downloads' | 'folder' | 'both';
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
  error?: string;
}

const PREFS_STORAGE_KEY = 'daftar_fani_auto_backup_prefs_v1';
const FS_HANDLE_DB_NAME = 'daftar-fani-fs-handles';
const FS_HANDLE_STORE_NAME = 'handles';
const FS_HANDLE_KEY = 'chrome-auto-backup-dir';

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
      lastExportedAt: parsed.lastExportedAt,
      lastExportedFingerprint: parsed.lastExportedFingerprint,
      lastExportedBaseName: parsed.lastExportedBaseName,
      lastExportedTarget: parsed.lastExportedTarget,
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

async function getSavedDirectoryHandle(): Promise<DirectoryPickerHandle | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    return await new Promise<DirectoryPickerHandle | null>((resolve) => {
      const tx = db.transaction(FS_HANDLE_STORE_NAME, 'readonly');
      const req = tx.objectStore(FS_HANDLE_STORE_NAME).get(FS_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as DirectoryPickerHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function setSavedDirectoryHandle(handle: DirectoryPickerHandle | null): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(FS_HANDLE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(FS_HANDLE_STORE_NAME);
      if (handle) {
        store.put(handle, FS_HANDLE_KEY);
      } else {
        store.delete(FS_HANDLE_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore handle persistence errors
  }
}

export async function getConnectedBackupFolderInfo(): Promise<{
  connected: boolean;
  folderName: string | null;
  permissionState: 'granted' | 'prompt' | 'denied' | 'none';
}> {
  if (!isChromeDirectoryPickerSupported()) {
    return { connected: false, folderName: null, permissionState: 'none' };
  }
  const handle = await getSavedDirectoryHandle();
  if (!handle) {
    return { connected: false, folderName: null, permissionState: 'none' };
  }
  try {
    const perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
    return {
      connected: true,
      folderName: handle.name || 'پوشه انتخاب‌شده',
      permissionState: perm === 'granted' ? 'granted' : perm === 'denied' ? 'denied' : 'prompt',
    };
  } catch {
    return { connected: true, folderName: handle.name || 'پوشه انتخاب‌شده', permissionState: 'prompt' };
  }
}

export async function connectChromeBackupFolder(): Promise<{
  ok: boolean;
  cancelled?: boolean;
  folderName?: string;
  error?: string;
}> {
  if (!isChromeDirectoryPickerSupported()) {
    return {
      ok: false,
      error: 'مرورگر فعلی از انتخاب پوشه مستقیم پشتیبانی نمی‌کند؛ فایل‌ها از مسیر دانلود مرورگر ذخیره می‌شوند.',
    };
  }
  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: Record<string, unknown>) => Promise<DirectoryPickerHandle>;
      }
    ).showDirectoryPicker;
    const handle = await picker({
      id: 'daftar-fani-auto-backup',
      mode: 'readwrite',
      startIn: 'downloads',
    });
    const perm = (await handle.requestPermission?.({ mode: 'readwrite' })) ?? 'granted';
    if (perm !== 'granted') {
      return { ok: false, error: 'مجوز نوشتن در پوشه انتخاب‌شده داده نشد.' };
    }
    await setSavedDirectoryHandle(handle);
    return { ok: true, folderName: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, cancelled: true };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'انتخاب پوشه پشتیبان خودکار ناموفق بود.',
    };
  }
}

export async function disconnectChromeBackupFolder(): Promise<void> {
  await setSavedDirectoryHandle(null);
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

/**
 * Exports BOTH complete JSON (100% restorable) and complete multi-sheet Excel (.xlsx)
 * with Jalali date & time filename.
 *
 * - If `mode === 'silent-folder-only'`, writes ONLY to the connected Chrome folder (never triggers browser download popups).
 * - Otherwise writes to connected Chrome folder (if granted) AND/OR downloads to Chrome's Downloads folder.
 */
export async function exportFullJsonAndExcelBackup(options: {
  deviceId: string;
  deviceName: string;
  fingerprint?: string;
  mode?: 'downloads-and-folder' | 'silent-folder-only';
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

    // 1. Try Chrome Direct Auto-Save Folder if connected & already granted
    let wroteToFolder = false;
    let folderName: string | undefined;
    if (isChromeDirectoryPickerSupported()) {
      const handle = await getSavedDirectoryHandle();
      if (handle) {
        try {
          const perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
          if (perm === 'granted') {
            const jOk = await writeBlobToConnectedFolder(handle, jsonFileName, jsonBlob);
            const xOk = await writeBlobToConnectedFolder(handle, excelFileName, excelBlob);
            if (jOk && xOk) {
              wroteToFolder = true;
              folderName = handle.name;
            }
          }
        } catch {
          // Fall back to standard downloads
        }
      }
    }

    if (options.mode === 'silent-folder-only') {
      if (!wroteToFolder) {
        return {
          ok: false,
          baseName,
          jsonFileName,
          excelFileName,
          jalaliDisplayStamp,
          exportedAt,
          target: 'folder',
          error: 'پوشه ذخیره خودکار متصل نیست یا مجوز نوشتن فعال نیست.',
        };
      }
      saveAutoBackupPreferences({
        lastExportedAt: exportedAt,
        lastExportedFingerprint: options.fingerprint,
        lastExportedBaseName: baseName,
        lastExportedTarget: 'folder',
      });
      return {
        ok: true,
        baseName,
        jsonFileName,
        excelFileName,
        jalaliDisplayStamp,
        exportedAt,
        target: 'folder',
        folderName,
      };
    }

    // 2. Trigger Chrome Downloads (non-interactive on desktop, direct download on Chrome/web)
    // Stagger by 350ms so Chrome delivers BOTH files cleanly without dropping the second one.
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
    if (!downloadedOk && !wroteToFolder) {
      return {
        ok: false,
        baseName,
        jsonFileName,
        excelFileName,
        jalaliDisplayStamp,
        exportedAt,
        target: 'downloads',
        error:
          jsonOutcome.error ||
          excelOutcome.error ||
          'ذخیره فایل‌های پشتیبان ناموفق بود.',
      };
    }

    const target: 'downloads' | 'folder' | 'both' =
      wroteToFolder && downloadedOk ? 'both' : wroteToFolder ? 'folder' : 'downloads';

    saveAutoBackupPreferences({
      lastExportedAt: exportedAt,
      lastExportedFingerprint: options.fingerprint,
      lastExportedBaseName: baseName,
      lastExportedTarget: target,
    });

    return {
      ok: true,
      baseName,
      jsonFileName,
      excelFileName,
      jalaliDisplayStamp,
      exportedAt,
      target,
      folderName,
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
      error: err instanceof Error ? err.message : 'خطا در تولید فایل‌های پشتیبان JSON و اکسل',
    };
  }
}
