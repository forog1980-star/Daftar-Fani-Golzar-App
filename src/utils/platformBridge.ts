import { getDB } from '../db/database';

export type RuntimePlatform = 'electron' | 'android' | 'web';

export interface DesktopSubfolderUsage {
  name: 'Database' | 'Attachments' | 'Backups' | 'Exports' | 'Logs';
  label: string;
  path: string;
  bytes: number;
  fileCount: number;
}

export interface DesktopStorageInfo {
  dataRoot: string;
  isDefaultDriveD: boolean;
  healthy: boolean;
  healthMessage: string;
  totalBytes: number;
  totalFiles: number;
  subfolders: DesktopSubfolderUsage[];
  bootstrapConfigPath?: string;
}

export interface DesktopSaveFileResult {
  ok: boolean;
  cancelled?: boolean;
  savedPath?: string;
  reusedExisting?: boolean;
  collisionResolved?: boolean;
  collisionReason?: string;
  sanitized?: boolean;
  sanitizeReasons?: string[];
  error?: string;
}

export interface DesktopRelocateResult {
  ok: boolean;
  cancelled?: boolean;
  newRoot?: string;
  backupPath?: string;
  copiedFiles?: number;
  copiedBytes?: number;
  error?: string;
}

export interface DesktopFetchJsonResult {
  ok: boolean;
  status: number;
  statusText?: string;
  bodyText?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface DesktopNetworkDiagnosticEndpoint {
  label: string;
  url: string;
  host: string;
  proxyMode: 'direct' | 'proxy' | 'unknown';
  proxyRoute: string;
  outcome: 'ok' | 'http-error' | 'timeout' | 'network-error' | 'route-only';
  httpStatus?: number;
  errorCode?: string;
  durationMs: number;
}

export interface DesktopNetworkDiagnosticsResult {
  checkedAt: string;
  platform: string;
  electronVersion: string;
  endpoints: DesktopNetworkDiagnosticEndpoint[];
  note: string;
}

export interface DesktopRollingBackupResult {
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
}

export interface DesktopRollingBackupStatus {
  backupsDir: string;
  latest: { path: string; sizeBytes: number; updatedAt: string } | null;
  previous: { path: string; sizeBytes: number; updatedAt: string } | null;
  leftoverTempFiles?: string[];
}

export interface DesktopBridgeAPI {
  isDesktop: true;
  platform: string;
  appVersion?: string;
  getStorageInfo: () => Promise<DesktopStorageInfo>;
  openStorageFolder: (subfolder?: string) => Promise<{ ok: boolean; error?: string }>;
  openFolderPath?: (folderPath: string) => Promise<{ ok: boolean; error?: string }>;
  pickBackupFolder?: (defaultPath?: string) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    folderPath?: string;
    error?: string;
  }>;
  testBackupFolder?: (folderPath: string) => Promise<{
    ok: boolean;
    folderPath?: string;
    error?: string;
  }>;
  saveFile: (payload: {
    filename: string;
    category: 'exports' | 'backups' | 'attachments';
    base64Data: string;
    mimeType?: string;
    interactive?: boolean;
    attachmentId?: string;
  }) => Promise<DesktopSaveFileResult>;
  saveFileToFolder?: (payload: {
    dirPath: string;
    filename: string;
    base64Data: string;
  }) => Promise<DesktopSaveFileResult>;
  relocateStorage: (payload: {
    backupBase64: string;
    backupFilename: string;
  }) => Promise<DesktopRelocateResult>;
  relaunchApp: () => Promise<void>;
  quitApp?: () => Promise<void>;
  saveRollingBackup?: (payload: {
    base64Data: string;
    sha256: string;
    sizeBytes: number;
  }) => Promise<DesktopRollingBackupResult>;
  getRollingBackupStatus?: () => Promise<DesktopRollingBackupStatus>;
  appendLog: (level: 'info' | 'warn' | 'error', message: string) => Promise<void>;
  fetchJson?: (url: string) => Promise<DesktopFetchJsonResult>;
  diagnoseNetwork?: () => Promise<DesktopNetworkDiagnosticsResult>;
  downloadAndRunInstaller?: (payload: {
    downloadUrl: string;
    fileName: string;
    sha256: string;
    expectedSizeBytes?: number;
  }) => Promise<{ ok: boolean; savedPath?: string; launched?: boolean; error?: string }>;
  verifyDownloadUrl?: (url: string) => Promise<{
    ok: boolean;
    status: number;
    contentType?: string;
    contentLength?: number;
    error?: string;
  }>;
  openFile?: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  showInFolder?: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  openExternal?: (url: string) => Promise<{ ok: boolean; error?: string }>;
  getLocalVersionInfo?: () => Promise<{
    ok: boolean;
    version: string | null;
    buildId: string | null;
    builtAt: string | null;
    activeDistDir: string;
    isOtaBundle: boolean;
    bundledVersion: string | null;
  }>;
  confirmOtaHealthy?: () => Promise<{ ok: boolean; pending?: boolean; confirmed?: boolean; buildId?: string; error?: string }>;
  onOtaProgress?: (callback: (payload: { phase: 'downloading' | 'verifying'; completed: number; total: number; currentFile?: string }) => void) => () => void;
  cancelBundleUpdate?: () => Promise<{ ok: boolean; cancelled?: boolean }>;
  applyBundleUpdate?: (payload: { baseUrl?: string }) => Promise<{
    ok: boolean;
    upToDate?: boolean;
    cancelled?: boolean;
    busy?: boolean;
    version?: string;
    buildId?: string;
    builtAt?: string;
    notes?: string[];
    filesCount?: number;
    activeDistDir?: string;
    error?: string;
    detail?: string;
  }>;
}

interface CapacitorPluginLike {
  [method: string]: ((opts: Record<string, unknown>) => Promise<unknown>) | undefined;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, CapacitorPluginLike | undefined>;
  registerPlugin?: (pluginName: string) => CapacitorPluginLike;
  nativePromise?: (
    pluginName: string,
    methodName: string,
    options?: Record<string, unknown>
  ) => Promise<unknown>;
}

declare global {
  interface Window {
    desktopBridge?: DesktopBridgeAPI;
    Capacitor?: CapacitorGlobal;
  }
}

export interface StorageOverview {
  platform: RuntimePlatform;
  platformLabel: string;
  pathDisplay: string;
  isDefaultDriveD?: boolean;
  healthy: boolean;
  healthMessage: string;
  usedBytes: number | null;
  quotaBytes: number | null;
  subfolders?: DesktopSubfolderUsage[];
  canOpenFolder: boolean;
  canRelocate: boolean;
}

export function detectRuntimePlatform(): RuntimePlatform {
  if (typeof window === 'undefined') return 'web';
  if (window.desktopBridge?.isDesktop) return 'electron';
  if (window.Capacitor?.isNativePlatform?.()) return 'android';
  return 'web';
}

export function getPlatformDisplayLabel(platform: RuntimePlatform = detectRuntimePlatform()): string {
  switch (platform) {
    case 'electron':
      return 'نسخه نصب‌شده ویندوز (مستقل و آفلاین)';
    case 'android':
      return 'اپلیکیشن مستقل اندروید';
    default:
      return 'نسخه وب در مرورگر';
  }
}

export function isNativeInstalledRuntime(): boolean {
  const p = detectRuntimePlatform();
  return p === 'electron' || p === 'android';
}

export async function blobToBase64Raw(blob: Blob): Promise<string> {
  if (typeof FileReader === 'undefined') {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < buf.length; i += chunkSize) {
      binary += String.fromCharCode(...buf.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('خطا در تبدیل فایل'));
    reader.readAsDataURL(blob);
  });
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 400);
}

export async function invokeCapacitorPlugin<T = Record<string, unknown>>(
  pluginName: 'Filesystem' | 'Share' | 'Browser' | 'WebView' | 'SafDocumentSaver',
  methodName: string,
  options: Record<string, unknown> = {}
): Promise<T | null> {
  if (typeof window === 'undefined' || !window.Capacitor) return null;
  const cap = window.Capacitor;

  // 1. Direct plugin proxy on Capacitor.Plugins (when pre-registered)
  const directPlugin = cap.Plugins?.[pluginName];
  if (directPlugin && typeof directPlugin[methodName] === 'function') {
    return (await directPlugin[methodName]!(options)) as T;
  }

  // 2. Capacitor 5/6/7 runtime nativePromise bridge (works even without importing JS plugin wrapper)
  if (typeof cap.nativePromise === 'function') {
    return (await cap.nativePromise(pluginName, methodName, options)) as T;
  }

  // 3. Lazy registerPlugin fallback
  if (typeof cap.registerPlugin === 'function') {
    const proxy = cap.registerPlugin(pluginName);
    if (proxy && typeof proxy[methodName] === 'function') {
      return (await proxy[methodName]!(options)) as T;
    }
  }

  return null;
}

export function dataUrlToBlob(dataUrl: string, fallbackMime = 'application/octet-stream'): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] || '';
  const body = parts[1] || '';
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function openExternalDownloadUrl(url: string, fileName?: string): Promise<void> {
  const platform = detectRuntimePlatform();

  if (platform === 'electron' && window.desktopBridge?.openExternal) {
    await window.desktopBridge.openExternal(url);
    return;
  }

  if (platform === 'android') {
    try {
      const opened = await invokeCapacitorPlugin('Browser', 'open', { url });
      if (opened !== null) return;
    } catch {
      // Fall through to system location navigation so Android handles APK/external URL
    }
    window.location.assign(url);
    return;
  }

  const anchor = document.createElement('a');
  anchor.href = url;
  if (fileName) anchor.download = fileName;
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export async function openSavedDesktopFile(savedPath: string): Promise<boolean> {
  if (detectRuntimePlatform() === 'electron' && window.desktopBridge?.openFile) {
    const res = await window.desktopBridge.openFile(savedPath);
    return Boolean(res?.ok);
  }
  return false;
}

export async function revealSavedDesktopFile(savedPath: string): Promise<boolean> {
  if (detectRuntimePlatform() === 'electron' && window.desktopBridge?.showInFolder) {
    const res = await window.desktopBridge.showInFolder(savedPath);
    return Boolean(res?.ok);
  }
  return false;
}

export interface AndroidSafSaveResult {
  ok: boolean;
  cancelled?: boolean;
  needsPicker?: boolean;
  uri?: string;
  displayName?: string;
  displayPath?: string;
  bytesWritten?: number;
  expectedBytes?: number;
  method?: string;
  apiLevel?: number;
  error?: string;
}

export interface SaveFileOutcome {
  ok: boolean;
  cancelled?: boolean;
  error?: string;
  method: 'electron-disk' | 'android-native' | 'browser-download';
  savedPath?: string;
  savedUri?: string;
  storageStrategy?: string;
  filename: string;
}

/**
 * Unified cross-platform file saver:
 * - Windows Electron: opens native Save As dialog (defaulting to D:\Daftar-Fani-Golzar\Exports\),
 *   writes archive copy, and reveals the saved file in Windows Explorer.
 * - Android Capacitor: writes via native MediaStore (API 29+) / verified Documents (API <= 28) /
 *   Storage Access Framework (`Intent.ACTION_CREATE_DOCUMENT`) with strict byte-size verification.
 * - Web / Chrome: standard browser download.
 */
export async function saveBinaryFile(
  blob: Blob,
  filename: string,
  category: 'exports' | 'backups' | 'attachments' = 'exports',
  mimeType?: string,
  options?: { interactive?: boolean }
): Promise<SaveFileOutcome> {
  const platform = detectRuntimePlatform();

  if (platform === 'electron' && window.desktopBridge) {
    try {
      const base64Data = await blobToBase64Raw(blob);
      const res = await window.desktopBridge.saveFile({
        filename,
        category,
        base64Data,
        mimeType: mimeType || blob.type || 'application/octet-stream',
        interactive: options?.interactive ?? true,
      });
      if (res.cancelled) {
        return {
          ok: false,
          cancelled: true,
          method: 'electron-disk',
          filename,
        };
      }
      if (res.ok) {
        return {
          ok: true,
          method: 'electron-disk',
          savedPath: res.savedPath,
          filename,
        };
      }
      return {
        ok: false,
        method: 'electron-disk',
        filename,
        error: res.error || 'ذخیره فایل روی سیستم ویندوز با خطا مواجه شد.',
      };
    } catch (err) {
      return {
        ok: false,
        method: 'electron-disk',
        filename,
        error: err instanceof Error ? err.message : 'خطای ارتباط با سیستم فایل ویندوز',
      };
    }
  }

  if (platform === 'android' && window.Capacitor) {
    try {
      const base64Data = await blobToBase64Raw(blob);
      const safeName = filename.replace(/[/\\:*?"<>|]/g, '_');
      const resolvedMime = mimeType || blob.type || 'application/octet-stream';

      let accessibleSavedPath: string | undefined;
      let accessibleSavedUri: string | undefined;
      let storageStrategy: string | undefined;
      let safPublicRes: AndroidSafSaveResult | null = null;

      // 1. Primary native path: SafDocumentSaverPlugin (MediaStore on Android 10+/API 29+, verified Documents on API <= 28)
      try {
        safPublicRes = await invokeCapacitorPlugin<AndroidSafSaveResult>(
          'SafDocumentSaver',
          'saveToPublicDocuments',
          {
            fileName: safeName,
            base64Data,
            mimeType: resolvedMime,
            subdir: 'DaftarFaniGolzar',
            preferDownloads: category === 'backups',
          }
        );
        if (
          safPublicRes?.ok === true &&
          typeof safPublicRes.bytesWritten === 'number' &&
          safPublicRes.bytesWritten === blob.size &&
          (safPublicRes.displayPath || safPublicRes.uri)
        ) {
          accessibleSavedPath = safPublicRes.displayPath || safPublicRes.uri;
          accessibleSavedUri = safPublicRes.uri;
          storageStrategy = safPublicRes.method || 'mediastore-scoped';
        }
      } catch {
        safPublicRes = null;
      }

      // 2. Fallback to Capacitor Filesystem ONLY with strict verified stat.size === blob.size
      if (!accessibleSavedPath) {
        try {
          const docsRel = `DaftarFaniGolzar/${safeName}`;
          const docsRes = await invokeCapacitorPlugin<{ uri?: string }>('Filesystem', 'writeFile', {
            path: docsRel,
            data: base64Data,
            directory: 'DOCUMENTS',
            recursive: true,
          });
          if (docsRes !== null) {
            const statRes = await invokeCapacitorPlugin<{ size?: number }>('Filesystem', 'stat', {
              path: docsRel,
              directory: 'DOCUMENTS',
            });
            if (typeof statRes?.size === 'number' && statRes.size === blob.size) {
              accessibleSavedPath = `Documents/DaftarFaniGolzar/${safeName}`;
              accessibleSavedUri = docsRes.uri;
              storageStrategy = 'filesystem-documents';
            }
          }
        } catch {
          // Scoped Storage restricted DOCUMENTS; try Download/DaftarFaniGolzar next
        }
      }

      if (!accessibleSavedPath) {
        try {
          const dlRel = `Download/DaftarFaniGolzar/${safeName}`;
          const dlRes = await invokeCapacitorPlugin<{ uri?: string }>('Filesystem', 'writeFile', {
            path: dlRel,
            data: base64Data,
            directory: 'EXTERNAL_STORAGE',
            recursive: true,
          });
          if (dlRes !== null) {
            const statRes = await invokeCapacitorPlugin<{ size?: number }>('Filesystem', 'stat', {
              path: dlRel,
              directory: 'EXTERNAL_STORAGE',
            });
            if (typeof statRes?.size === 'number' && statRes.size === blob.size) {
              accessibleSavedPath = `Download/DaftarFaniGolzar/${safeName}`;
              accessibleSavedUri = dlRes.uri;
              storageStrategy = 'filesystem-download';
            }
          }
        } catch {
          // Proceed to SAF Document Picker fallback cleanly without reporting false success
        }
      }

      // 3. Storage Access Framework (Intent.ACTION_CREATE_DOCUMENT) fallback when direct public write is blocked by Scoped Storage
      if (!accessibleSavedPath && options?.interactive !== false) {
        try {
          const pickerRes = await invokeCapacitorPlugin<AndroidSafSaveResult>(
            'SafDocumentSaver',
            'saveWithDocumentPicker',
            {
              fileName: safeName,
              base64Data,
              mimeType: resolvedMime,
            }
          );
          if (pickerRes?.cancelled) {
            return {
              ok: false,
              cancelled: true,
              method: 'android-native',
              storageStrategy: 'saf-picker',
              filename,
              error: 'ذخیره فایل در انتخابگر پوشه اندروید توسط کاربر لغو شد.',
            };
          }
          if (
            pickerRes?.ok === true &&
            typeof pickerRes.bytesWritten === 'number' &&
            pickerRes.bytesWritten === blob.size
          ) {
            accessibleSavedPath = pickerRes.displayPath || pickerRes.uri || safeName;
            accessibleSavedUri = pickerRes.uri;
            storageStrategy = 'saf-picker';
          }
        } catch {
          // Picker unavailable on legacy wrapper; continue to strict failure diagnostics below
        }
      }

      // 4. Write a FileProvider-shareable copy to CACHE for Share / Open-With convenience after verified save
      let shareUri: string | undefined;
      if (accessibleSavedPath && options?.interactive !== false && storageStrategy !== 'saf-picker') {
        try {
          const cachePath = `DaftarFaniShare/${safeName}`;
          const cacheRes = await invokeCapacitorPlugin<{ uri?: string }>('Filesystem', 'writeFile', {
            path: cachePath,
            data: base64Data,
            directory: 'CACHE',
            recursive: true,
          });
          shareUri = cacheRes?.uri;
          if (!shareUri) {
            const uriRes = await invokeCapacitorPlugin<{ uri?: string }>('Filesystem', 'getUri', {
              path: cachePath,
              directory: 'CACHE',
            });
            shareUri = uriRes?.uri;
          }
          if (shareUri) {
            await invokeCapacitorPlugin('Share', 'share', {
              title: filename,
              text: `فایل خروجی دفتر فنی اداره گلزار شهدا: ${filename}`,
              files: [shareUri],
              url: shareUri,
              dialogTitle: 'ذخیره، باز کردن یا اشتراک‌گذاری فایل',
            });
          }
        } catch {
          // Ignoring dismissed share sheet because persistent verified save already succeeded
        }
      }

      if (accessibleSavedPath) {
        return {
          ok: true,
          method: 'android-native',
          savedPath: accessibleSavedPath,
          savedUri: accessibleSavedUri,
          storageStrategy,
          filename,
        };
      }

      return {
        ok: false,
        method: 'android-native',
        storageStrategy,
        filename,
        error:
          safPublicRes?.error ||
          'ذخیره واقعی و قابل راستی‌آزمایی فایل در پوشه‌های عمومی اندروید (Documents/Download یا انتخابگر SAF) تأیید نشد؛ مجوز حافظه یا نسخه APK را بررسی کنید.',
      };
    } catch (err) {
      return {
        ok: false,
        method: 'android-native',
        filename,
        error: err instanceof Error ? err.message : 'خطا در ذخیره فایل روی گوشی اندروید',
      };
    }
  }

  if (platform === 'android') {
    return {
      ok: false,
      method: 'android-native',
      filename,
      error:
        'پل بومی اندروید در دسترس نیست؛ فایل ذخیره نشد. لطفاً از نسخه نصب‌شده و به‌روز برنامه استفاده کنید.',
    };
  }

  triggerBrowserDownload(blob, filename);
  return {
    ok: true,
    method: 'browser-download',
    filename,
  };
}

/**
 * Mirrors newly added attachment blobs to D:\Daftar-Fani-Golzar\Attachments\ in Windows Desktop mode
 * so users can directly inspect physical attachment files alongside IndexedDB storage.
 */
export async function syncAttachmentToDesktopDisk(
  attachmentId: string,
  fileName: string,
  blob: Blob
): Promise<string | undefined> {
  if (detectRuntimePlatform() !== 'electron' || !window.desktopBridge) {
    return undefined;
  }
  try {
    const safeName = `${attachmentId}_${fileName.replace(/[/\\:*?"<>|]/g, '_')}`;
    const base64Data = await blobToBase64Raw(blob);
    const res = await window.desktopBridge.saveFile({
      filename: safeName,
      category: 'attachments',
      base64Data,
      mimeType: blob.type || 'application/octet-stream',
      attachmentId,
    });
    return res.ok ? res.savedPath : undefined;
  } catch {
    return undefined;
  }
}

export async function logDesktopEvent(
  level: 'info' | 'warn' | 'error',
  message: string
): Promise<void> {
  if (detectRuntimePlatform() === 'electron' && window.desktopBridge) {
    try {
      await window.desktopBridge.appendLog(level, message);
    } catch {
      // Ignore logging errors
    }
  }
}

export async function getStorageOverview(): Promise<StorageOverview> {
  const platform = detectRuntimePlatform();
  const platformLabel = getPlatformDisplayLabel(platform);

  if (platform === 'electron' && window.desktopBridge) {
    const info = await window.desktopBridge.getStorageInfo();
    return {
      platform,
      platformLabel,
      pathDisplay: info.dataRoot,
      isDefaultDriveD: info.isDefaultDriveD,
      healthy: info.healthy,
      healthMessage: info.healthMessage,
      usedBytes: info.totalBytes,
      quotaBytes: null,
      subfolders: info.subfolders,
      canOpenFolder: true,
      canRelocate: true,
    };
  }

  // Verify IndexedDB health on Web / Android
  let healthy = true;
  let healthMessage = 'پایگاه داده محلی (IndexedDB) سالم و آماده خواندن و نوشتن است.';
  try {
    const db = await getDB();
    await db.get('settings', 'app-settings');
  } catch (err) {
    healthy = false;
    healthMessage =
      err instanceof Error ? err.message : 'خطا در اتصال به پایگاه داده محلی دستگاه';
  }

  let usedBytes: number | null = null;
  let quotaBytes: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      usedBytes = typeof est.usage === 'number' ? est.usage : null;
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
    } catch {
      // Optional API
    }
  }

  if (platform === 'android') {
    return {
      platform,
      platformLabel,
      pathDisplay: 'حافظه داخلی اختصاصی اپلیکیشن اندروید (ir.golzar.daftarfani)',
      healthy,
      healthMessage,
      usedBytes,
      quotaBytes,
      canOpenFolder: false,
      canRelocate: false,
    };
  }

  return {
    platform: 'web',
    platformLabel,
    pathDisplay: 'حافظه محلی مرورگر (IndexedDB — فضای ایزوله همین مرورگر، بدون مسیر پوشه مستقیم روی ویندوز)',
    healthy,
    healthMessage,
    usedBytes,
    quotaBytes,
    canOpenFolder: false,
    canRelocate: false,
  };
}
