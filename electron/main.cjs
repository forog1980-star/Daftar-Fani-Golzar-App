'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } = require('electron');
const {
  DEFAULT_WINDOWS_DATA_ROOT,
  appendLogLine,
  cleanupEphemeralProbeDir,
  createEphemeralProbeDir,
  getDetailedStorageInfo,
  isDriveCPath,
  migrateStorageRootSafe,
  resolveSaveTargetPath,
  resolveStartupStorageRoot,
  verifyStorageRootWritable,
} = require('./storagePolicy.cjs');
const {
  createRollingBackupManager,
  evaluateStartupStorageState,
  promptFirstRunStorageRoot,
  promptUnavailableSavedRoot,
} = require('./desktopStorageAndBackup.cjs');
const {
  resolveCollisionSafeAttachmentTarget,
  sanitizeWindowsSafeFilename,
} = require('./attachmentFilenameGuard.cjs');
const {
  confirmPendingOtaActivation,
  readPendingOtaActivation,
  rollbackPendingOtaActivation,
  writePendingOtaActivation,
} = require('./otaLifecycle.cjs');
const { runNetworkDiagnostics } = require('./networkDiagnostics.cjs');

const APP_TITLE = 'دفتر فنی اداره گلزار شهدا';
const CUSTOM_SCHEME = 'daftar-fani';

// Register privileged custom protocol for stable, origin-scoped IndexedDB in D:\Daftar-Fani-Golzar\Database
protocol.registerSchemesAsPrivileged([
  {
    scheme: CUSTOM_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// Tiny bootstrap config file ONLY used if user explicitly approves a custom path other than D:\Daftar-Fani-Golzar
function getBootstrapConfigPath() {
  const baseDir =
    process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'Daftar-Fani-Golzar-Launcher')
      : path.join(app.getPath('appData'), 'Daftar-Fani-Golzar-Launcher');
  return path.join(baseDir, 'storage-config.json');
}

const BOOTSTRAP_CONFIG_PATH = getBootstrapConfigPath();
let activeDataRoot = DEFAULT_WINDOWS_DATA_ROOT;
let ephemeralProbeDir = null;
let mainWindow = null;
let startupEvaluation = null;
const rollingBackupManager = createRollingBackupManager();

/**
 * Evaluates user-selected storage folder BEFORE Chromium initializes userData/IndexedDB.
 * - On first launch (no saved storage-config.json), ALWAYS defers to the interactive folder picker
 *   prompt (showing D:\Daftar-Fani-Golzar strictly as a recommendation, never silently activating it).
 * - Redirects Chromium's transient userData strictly to an ephemeral temp probe folder until confirmed
 *   so %APPDATA% on drive C:\ is NEVER created or polluted.
 */
function ensureStartupStorageBeforeReady() {
  startupEvaluation = evaluateStartupStorageState({
    configPath: BOOTSTRAP_CONFIG_PATH,
    defaultRoot: DEFAULT_WINDOWS_DATA_ROOT,
    checkWindowsDrive: process.platform === 'win32',
  });

  if (startupEvaluation.ok) {
    activeDataRoot = startupEvaluation.dataRoot;
    app.setPath('userData', path.join(activeDataRoot, 'Database'));
    app.setPath('logs', path.join(activeDataRoot, 'Logs'));
    appendLogLine(
      activeDataRoot,
      'info',
      `Application starting. Real IndexedDB userData path set to: ${path.join(activeDataRoot, 'Database')}`
    );
    return true;
  }

  // Prevent Chromium from touching %APPDATA% on C:\ while displaying first-run or unavailable-path dialog
  try {
    ephemeralProbeDir = createEphemeralProbeDir();
    app.setPath('userData', ephemeralProbeDir);
    app.setPath('sessionData', ephemeralProbeDir);
    app.setPath('logs', path.join(ephemeralProbeDir, 'logs'));
  } catch {
    // Non-fatal fallback; dialog still blocks app launch
  }

  return false;
}

const startupReadySynchronously = ensureStartupStorageBeforeReady();

function resolveMissingOrFirstRunStorage() {
  if (startupEvaluation && startupEvaluation.state === 'first-run') {
    return promptFirstRunStorageRoot({
      configPath: BOOTSTRAP_CONFIG_PATH,
      defaultRoot: DEFAULT_WINDOWS_DATA_ROOT,
      appTitle: APP_TITLE,
      dialog,
      checkWindowsDrive: process.platform === 'win32',
    });
  }
  return promptUnavailableSavedRoot({
    configPath: BOOTSTRAP_CONFIG_PATH,
    defaultRoot: DEFAULT_WINDOWS_DATA_ROOT,
    appTitle: APP_TITLE,
    dialog,
    checkWindowsDrive: process.platform === 'win32',
  });
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
  };
  return map[ext] || 'application/octet-stream';
}

function resolveBundledPath(...segments) {
  const insidePackage = path.join(__dirname, ...segments);
  if (fs.existsSync(insidePackage)) {
    return insidePackage;
  }
  return path.resolve(__dirname, '..', ...segments);
}

function compareSemverSimple(a, b) {
  const pa = String(a || '0')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function compareBuildMetadata(a, b) {
  const getStamp = (meta) => {
    const idMatch = String(meta?.buildId || '').match(/-(\d{14})$/);
    if (idMatch) {
      const stamp = idMatch[1];
      const isoStamp = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}Z`;
      const buildMs = Date.parse(isoStamp);
      if (Number.isFinite(buildMs)) return String(buildMs).padStart(16, '0');
    }

    const builtAtMs = Date.parse(String(meta?.builtAt || ''));
    return Number.isFinite(builtAtMs) ? String(builtAtMs).padStart(16, '0') : '';
  };

  const leftStamp = getStamp(a);
  const rightStamp = getStamp(b);
  if (leftStamp && rightStamp) {
    const stampComparison = leftStamp.localeCompare(rightStamp);
    if (stampComparison !== 0) return stampComparison;
  } else if (leftStamp) {
    return 1;
  } else if (rightStamp) {
    return -1;
  }

  return String(a?.buildId || '').localeCompare(String(b?.buildId || ''), undefined, {
    numeric: true,
  });
}

function readVersionJsonFromDir(dirPath) {
  try {
    const versionFile = path.join(dirPath, 'version.json');
    if (!fs.existsSync(versionFile)) return null;
    const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf-8'));
    if (parsed && typeof parsed.version === 'string' && parsed.version.trim()) {
      return {
        version: parsed.version.trim(),
        buildId: typeof parsed.buildId === 'string' ? parsed.buildId.trim() : null,
        builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt.trim() : null,
      };
    }
  } catch {
    // Ignore malformed version.json
  }
  return null;
}

function getOtaBundleRoot() {
  return path.join(activeDataRoot, 'AppBundle');
}

const OTA_HEALTH_TIMEOUT_MS = 90 * 1000;
const OTA_TOTAL_DOWNLOAD_TIMEOUT_MS = 3 * 60 * 1000;
const OTA_PER_REQUEST_TIMEOUT_MS = 15 * 1000;
const OTA_DOWNLOAD_CONCURRENCY = 4;
const INSTALLER_DOWNLOAD_TIMEOUT_MS = 4 * 60 * 1000;
let otaHealthTimer = null;
let otaReloadResetTimer = null;
let isQuitting = false;
let isOtaReloading = false;
let activeOtaInProgress = false;
let activeOtaAbortController = null;
let activeInstallerAbortController = null;

function clearOtaHealthWatchdog() {
  if (otaHealthTimer) {
    clearTimeout(otaHealthTimer);
    otaHealthTimer = null;
  }
}

function abortActiveOta(reason = 'cancelled') {
  const wasRunning = Boolean(activeOtaInProgress || activeOtaAbortController);
  if (activeOtaAbortController) {
    try {
      activeOtaAbortController.abort(reason);
    } catch {
      // Ignore abort errors
    }
  }
  if (wasRunning) {
    appendLogLine(activeDataRoot, 'info', `Active OTA update aborted (${reason}).`);
  }
  return wasRunning;
}

function abortActiveInstaller(reason = 'cancelled') {
  if (activeInstallerAbortController) {
    try {
      activeInstallerAbortController.abort(reason);
    } catch {
      // Ignore abort errors
    }
    activeInstallerAbortController = null;
  }
}

function raceWithTimeout(promise, timeoutMs, timeoutErrorMessage, onTimeout) {
  let timer = null;
  const timeoutPromise = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout?.();
      } catch {
        // Ignore onTimeout cleanup errors
      }
      const err = new Error(timeoutErrorMessage);
      err.name = 'AbortError';
      reject(err);
    }, Math.max(100, timeoutMs));
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function emitOtaProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed() && typeof mainWindow.webContents?.send === 'function') {
    mainWindow.webContents.send('desktop:ota-progress', payload);
  }
}

function startOtaHealthWatchdog() {
  clearOtaHealthWatchdog();
  const pending = readPendingOtaActivation(getOtaBundleRoot());
  if (!pending) return;

  appendLogLine(
    activeDataRoot,
    'warn',
    `OTA activation ${pending.targetBuildId} is awaiting renderer health confirmation.`
  );
  otaHealthTimer = setTimeout(() => {
    otaHealthTimer = null;
    try {
      const result = rollbackPendingOtaActivation(getOtaBundleRoot());
      if (result.ok && result.rolledBack) {
        appendLogLine(
          activeDataRoot,
          'error',
          `OTA health confirmation timed out; restored previous bundle. bundledFallback=${result.fallbackToBundled}`
        );
        isQuitting = true;
        app.relaunch();
        app.exit(0);
        return;
      }
      if (!result.ok) {
        appendLogLine(activeDataRoot, 'error', `OTA health rollback was not applied: ${result.error || 'unknown reason'}`);
      }
    } catch (error) {
      appendLogLine(activeDataRoot, 'error', `OTA health rollback failed: ${error?.message || 'unknown error'}`);
    }
  }, OTA_HEALTH_TIMEOUT_MS);
  otaHealthTimer.unref?.();
}

function resolveActiveDistDir() {
  const bundledDir = resolveBundledPath('dist');
  const otaCurrentDir = path.join(getOtaBundleRoot(), 'current');
  try {
    const otaIndex = path.join(otaCurrentDir, 'index.html');
    if (fs.existsSync(otaIndex)) {
      const otaMeta = readVersionJsonFromDir(otaCurrentDir);
      const bundledMeta = readVersionJsonFromDir(bundledDir);
      if (otaMeta) {
        const versionComparison = compareSemverSimple(
          otaMeta.version,
          bundledMeta?.version || '0.0.0'
        );
        const buildComparison =
          versionComparison === 0 && bundledMeta
            ? compareBuildMetadata(otaMeta, bundledMeta)
            : 0;
        if (versionComparison > 0 || (versionComparison === 0 && buildComparison >= 0)) {
          return {
            dir: otaCurrentDir,
            isOtaBundle: true,
            meta: otaMeta,
            bundledVersion: bundledMeta?.version || null,
          };
        }
      }
    }
  } catch {
    // Fall back safely to bundled dist/
  }
  const bundledMeta = readVersionJsonFromDir(bundledDir);
  return {
    dir: bundledDir,
    isOtaBundle: false,
    meta: bundledMeta,
    bundledVersion: bundledMeta?.version || null,
  };
}

function registerStaticDistProtocol() {
  protocol.handle(CUSTOM_SCHEME, (request) => {
    const active = resolveActiveDistDir();
    const distDir = path.resolve(active.dir);
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname || '/');
    relPath = relPath.replace(/^\/Daftar-Fani-Golzar-App\//i, '/');
    if (relPath === '/' || !relPath) {
      relPath = '/index.html';
    }
    const candidate = path.resolve(path.join(distDir, relPath));
    // Prevent directory traversal outside active distDir
    const isInside =
      candidate === distDir || candidate.startsWith(distDir + path.sep);
    const finalPath =
      isInside && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
        ? candidate
        : path.join(distDir, 'index.html');

    const data = fs.readFileSync(finalPath);
    const headers = {
      'content-type': getMimeType(finalPath),
      'cache-control': 'no-store',
    };
    return new Response(data, {
      status: 200,
      headers,
    });
  });
}

function createMainWindow() {
  const iconPath = resolveBundledPath('build-resources', 'icon.ico');

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: APP_TITLE,
    backgroundColor: '#FAF8F3',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Open external http/https links (such as GitHub Releases) in the user's default OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (/^https?:\/\//i.test(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  // Critical Electron guard: without will-prevent-unload, a renderer beforeunload listener
  // silently blocks BOTH window closing (X / Alt+F4 / app.quit) AND OTA reloadIgnoringCache().
  mainWindow.webContents.on('will-prevent-unload', (event) => {
    if (isOtaReloading || isQuitting || activeOtaInProgress) {
      event.preventDefault();
      return;
    }
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      title: APP_TITLE,
      message: 'بستن نرم‌افزار',
      detail:
        'تغییراتی دارید که هنوز از آن‌ها فایل پشتیبان (JSON/اکسل) خروجی گرفته نشده است. پایگاه داده محلی شما ذخیره شده است.\n\nآیا می‌خواهید نرم‌افزار بسته شود؟',
      buttons: ['بستن نرم‌افزار', 'ماندن در برنامه'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (choice === 0) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    isOtaReloading = false;
    if (otaReloadResetTimer) {
      clearTimeout(otaReloadResetTimer);
      otaReloadResetTimer = null;
    }
  });

  mainWindow.on('close', () => {
    abortActiveOta('window-closing');
    abortActiveInstaller('window-closing');
  });

  mainWindow.loadURL(`${CUSTOM_SCHEME}://app/index.html`);
  startOtaHealthWatchdog();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:get-storage-info', async () => {
    return getDetailedStorageInfo(activeDataRoot, BOOTSTRAP_CONFIG_PATH);
  });

  ipcMain.handle('desktop:open-folder', async (_event, subfolder) => {
    try {
      const target = subfolder ? path.join(activeDataRoot, String(subfolder)) : activeDataRoot;
      fs.mkdirSync(target, { recursive: true });
      const errMsg = await shell.openPath(target);
      if (errMsg) {
        return { ok: false, error: errMsg };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:open-folder-path', async (_event, folderPath) => {
    try {
      const target = String(folderPath || '').trim();
      if (!target || !fs.existsSync(target)) {
        return { ok: false, error: 'پوشه موردنظر در سیستم یافت نشد.' };
      }
      const errMsg = await shell.openPath(target);
      return errMsg ? { ok: false, error: errMsg } : { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:pick-backup-folder', async (_event, payload) => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return { ok: false, error: 'پنجره اصلی نرم‌افزار در دسترس نیست.' };
      }
      const requestedDefault = String(payload?.defaultPath || '').trim();
      const defaultPath =
        requestedDefault && fs.existsSync(requestedDefault) ? requestedDefault : activeDataRoot;
      const picked = await dialog.showOpenDialog(mainWindow, {
        title: 'انتخاب پوشه پشتیبان روی هارد — دفتر فنی اداره گلزار شهدا',
        defaultPath,
        buttonLabel: 'انتخاب این پوشه',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
        return { ok: false, cancelled: true };
      }
      const folderPath = String(picked.filePaths[0] || '').trim();
      if (!folderPath) {
        return { ok: false, cancelled: true };
      }

      // Verify genuine write permission on the chosen directory
      fs.mkdirSync(folderPath, { recursive: true });
      const probePath = path.join(folderPath, `.daftar-fani-write-test-${Date.now()}.tmp`);
      try {
        fs.writeFileSync(probePath, 'ok', 'utf-8');
        fs.unlinkSync(probePath);
      } catch (writeErr) {
        return {
          ok: false,
          error: `امکان نوشتن فایل در پوشه انتخاب‌شده وجود ندارد: ${writeErr?.message || 'دسترسی رد شد'}`,
        };
      }

      appendLogLine(activeDataRoot, 'info', `Selected secondary quick-backup folder: ${folderPath}`);
      return { ok: true, folderPath };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:save-file-to-folder', async (_event, payload) => {
    try {
      const dirPath = String(payload?.dirPath || '').trim();
      if (!dirPath) {
        return { ok: false, error: 'مسیر پوشه مقصد مشخص نشده است.' };
      }
      if (!fs.existsSync(dirPath)) {
        return { ok: false, error: `پوشه مقصد در سیستم یافت نشد: ${dirPath}` };
      }
      const stat = fs.statSync(dirPath);
      if (!stat.isDirectory()) {
        return { ok: false, error: `مسیر مشخص‌شده یک پوشه معتبر نیست: ${dirPath}` };
      }

      const rawName = path.basename(String(payload?.filename || 'backup.bin').trim());
      const guardedName = sanitizeWindowsSafeFilename(rawName, { fallbackPrefix: 'backup' });
      const safeName = guardedName.safeName;
      if (guardedName.changed) {
        appendLogLine(
          activeDataRoot,
          'info',
          `Sanitized backup filename for Windows/NTFS safety (${guardedName.reasons.join(', ')}): ${safeName}`
        );
      }
      const buffer = Buffer.from(String(payload?.base64Data || ''), 'base64');
      if (buffer.length === 0) {
        return { ok: false, error: 'فایل پشتیبان خالی است و قابل ذخیره نیست.' };
      }

      const targetPath = path.join(dirPath, safeName);
      fs.writeFileSync(targetPath, buffer);
      appendLogLine(activeDataRoot, 'info', `Saved backup file to custom folder: ${targetPath} (${buffer.length} bytes)`);
      return { ok: true, savedPath: targetPath };
    } catch (err) {
      appendLogLine(activeDataRoot, 'error', `Save file to folder failed: ${err.message}`);
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:test-backup-folder', async (_event, folderPath) => {
    try {
      const dirPath = String(folderPath || '').trim();
      if (!dirPath) {
        return { ok: false, error: 'مسیر پوشه برای آزمایش مشخص نشده است.' };
      }
      if (!fs.existsSync(dirPath)) {
        return { ok: false, error: `پوشه موردنظر روی سیستم یافت نشد: ${dirPath}` };
      }
      const stat = fs.statSync(dirPath);
      if (!stat.isDirectory()) {
        return { ok: false, error: `مسیر واردشده یک پوشه معتبر نیست: ${dirPath}` };
      }
      const probePath = path.join(dirPath, `.daftar-fani-write-probe-${Date.now()}.tmp`);
      fs.writeFileSync(probePath, 'daftar-fani-ok', 'utf-8');
      const readBack = fs.readFileSync(probePath, 'utf-8');
      fs.unlinkSync(probePath);
      if (readBack !== 'daftar-fani-ok') {
        return { ok: false, error: 'راستی‌آزمایی نوشتن و خواندن در پوشه انتخاب‌شده ناموفق بود.' };
      }
      return { ok: true, folderPath: dirPath };
    } catch (err) {
      return {
        ok: false,
        error: `نوشتن آزمایشی در پوشه با خطا مواجه شد: ${err?.message || 'دسترسی رد شد'}`,
      };
    }
  });

  ipcMain.handle('desktop:save-file', async (_event, payload) => {
    try {
      const guarded = sanitizeWindowsSafeFilename(payload?.filename, {
        fallbackPrefix: payload?.category === 'attachments' ? 'attachment' : 'file',
      });
      const { subName, targetDir, targetPath } = resolveSaveTargetPath(
        activeDataRoot,
        payload?.category,
        guarded.safeName,
        payload?.mimeType
      );
      const buffer = Buffer.from(String(payload?.base64Data || ''), 'base64');
      if (buffer.length === 0) {
        return { ok: false, error: 'فایل تولیدشده خالی است و قابل ذخیره نیست.' };
      }

      let finalPath = targetPath;
      if (payload?.interactive && mainWindow && !mainWindow.isDestroyed()) {
        fs.mkdirSync(targetDir, { recursive: true });
        const ext = path.extname(targetPath).replace(/^\./, '').toLowerCase();
        const filters = [];
        if (ext === 'docx') filters.push({ name: 'Word Document (*.docx)', extensions: ['docx'] });
        else if (ext === 'xlsx') filters.push({ name: 'Excel Workbook (*.xlsx)', extensions: ['xlsx'] });
        else if (ext === 'json') filters.push({ name: 'JSON Data (*.json)', extensions: ['json'] });
        else if (ext === 'zip') filters.push({ name: 'ZIP Backup (*.zip)', extensions: ['zip'] });
        else if (ext === 'html' || ext === 'htm') filters.push({ name: 'Printable HTML (*.html)', extensions: ['html', 'htm'] });
        else if (ext === 'pdf') filters.push({ name: 'PDF Document (*.pdf)', extensions: ['pdf'] });
        else if (ext) filters.push({ name: `File (*.${ext})`, extensions: [ext] });
        filters.push({ name: 'All Files (*.*)', extensions: ['*'] });

        const picked = await dialog.showSaveDialog(mainWindow, {
          title: 'ذخیره فایل خروجی — دفتر فنی اداره گلزار شهدا',
          defaultPath: targetPath,
          buttonLabel: 'ذخیره فایل',
          filters,
        });

        if (picked.canceled || !picked.filePath) {
          return { ok: false, cancelled: true };
        }
        finalPath = picked.filePath;
        fs.mkdirSync(path.dirname(finalPath), { recursive: true });
        fs.writeFileSync(finalPath, buffer);

        // Also archive a copy in D:\Daftar-Fani-Golzar\Exports or Backups when user chose another folder
        if (
          payload?.category !== 'attachments' &&
          path.resolve(finalPath).toLowerCase() !== path.resolve(targetPath).toLowerCase()
        ) {
          try {
            fs.writeFileSync(targetPath, buffer);
          } catch {
            // Archive copy is best-effort; primary user-chosen file already succeeded
          }
        }

        appendLogLine(
          activeDataRoot,
          'info',
          `Saved interactive ${subName} file: ${finalPath} (${buffer.length} bytes${guarded.changed ? `, sanitized=${guarded.reasons.join('+')}` : ''})`
        );
        try {
          shell.showItemInFolder(finalPath);
        } catch {
          // Non-fatal
        }
        return {
          ok: true,
          savedPath: finalPath,
          ...(guarded.changed ? { sanitized: true, sanitizeReasons: guarded.reasons } : {}),
        };
      }

      fs.mkdirSync(targetDir, { recursive: true });
      let resolvedInfo = null;
      if (payload?.category === 'attachments') {
        resolvedInfo = resolveCollisionSafeAttachmentTarget(
          targetDir,
          path.basename(targetPath),
          buffer,
          fs,
          { attachmentId: payload?.attachmentId }
        );
        finalPath = resolvedInfo.targetPath;
        if (resolvedInfo.skippedOverwrite) {
          appendLogLine(
            activeDataRoot,
            'info',
            `Skipped overwriting identical ${subName} file: ${finalPath}${resolvedInfo.collision ? ` (resolved=${resolvedInfo.collisionReason}, matched=${resolvedInfo.diskMatchedName})` : ''}`
          );
          return {
            ok: true,
            savedPath: finalPath,
            reusedExisting: true,
            ...(resolvedInfo.collision
              ? {
                  collisionResolved: true,
                  collisionReason: resolvedInfo.collisionReason,
                }
              : {}),
            ...(guarded.changed ? { sanitized: true, sanitizeReasons: guarded.reasons } : {}),
          };
        }
      }

      fs.writeFileSync(finalPath, buffer);
      if (resolvedInfo?.collision) {
        appendLogLine(
          activeDataRoot,
          'warn',
          `Attachment filename collision resolved (${resolvedInfo.collisionReason}): ${resolvedInfo.originalTargetName} vs ${resolvedInfo.diskMatchedName} -> saved as ${resolvedInfo.fileName}`
        );
      }
      appendLogLine(
        activeDataRoot,
        'info',
        `Saved ${subName} file: ${finalPath} (${buffer.length} bytes${guarded.changed ? `, sanitized=${guarded.reasons.join('+')}` : ''})`
      );
      return {
        ok: true,
        savedPath: finalPath,
        ...(resolvedInfo?.collision
          ? {
              collisionResolved: true,
              collisionReason: resolvedInfo.collisionReason,
            }
          : {}),
        ...(guarded.changed ? { sanitized: true, sanitizeReasons: guarded.reasons } : {}),
      };
    } catch (err) {
      appendLogLine(activeDataRoot, 'error', `Save file failed: ${err.message}`);
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:open-file', async (_event, filePath) => {
    try {
      const target = String(filePath || '').trim();
      if (!target || !fs.existsSync(target)) {
        return { ok: false, error: 'فایل موردنظر در مسیر مشخص‌شده یافت نشد.' };
      }
      const errMsg = await shell.openPath(target);
      return errMsg ? { ok: false, error: errMsg } : { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:show-in-folder', async (_event, filePath) => {
    try {
      const target = String(filePath || '').trim();
      if (!target || !fs.existsSync(target)) {
        return { ok: false, error: 'مسیر فایل در سیستم یافت نشد.' };
      }
      shell.showItemInFolder(target);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:open-external', async (_event, rawUrl) => {
    try {
      const parsed = new URL(String(rawUrl || '').trim());
      if (parsed.protocol !== 'https:') {
        return { ok: false, error: 'فقط نشانی‌های امن HTTPS مجاز به باز شدن هستند.' };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:relocate-storage', async (_event, payload) => {
    try {
      const picked = await dialog.showOpenDialog(mainWindow, {
        title: 'انتخاب پوشه جایگزین برای نگهداری اطلاعات نرم‌افزار',
        defaultPath: activeDataRoot,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
        return { ok: false, cancelled: true };
      }
      const targetRoot = picked.filePaths[0];
      if (isDriveCPath(targetRoot)) {
        const confirmC = dialog.showMessageBoxSync(mainWindow, {
          type: 'warning',
          title: 'تأیید انتقال به درایو C',
          message: 'مسیر انتخابی روی درایو C قرار دارد',
          detail:
            `مسیر انتخابی: ${targetRoot}\n` +
            'توصیه می‌شود اطلاعات روی درایو غیرسیستمی (مانند درایو D) نگهداری شوند. آیا انتقال به این مسیر را تأیید می‌کنید؟',
          buttons: ['بله، انتقال انجام شود', 'انصراف'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        });
        if (confirmC !== 0) {
          return { ok: false, cancelled: true };
        }
      }

      const result = migrateStorageRootSafe({
        sourceRoot: activeDataRoot,
        targetRoot,
        configPath: BOOTSTRAP_CONFIG_PATH,
        backupBase64: payload?.backupBase64,
        backupFilename: payload?.backupFilename,
        checkWindowsDrive: process.platform === 'win32',
      });
      return result;
    } catch (err) {
      appendLogLine(activeDataRoot, 'error', `Storage relocation failed: ${err.message}`);
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('desktop:relaunch', async () => {
    isQuitting = true;
    abortActiveOta('relaunch');
    abortActiveInstaller('relaunch');
    clearOtaHealthWatchdog();
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('desktop:quit-app', async () => {
    isQuitting = true;
    abortActiveOta('quit-app');
    abortActiveInstaller('quit-app');
    clearOtaHealthWatchdog();
    setTimeout(() => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.destroy();
        }
      } catch {
        // Ignore window destroy errors during quit
      }
      app.quit();
      const forceTimer = setTimeout(() => {
        app.exit(0);
      }, 300);
      forceTimer.unref?.();
    }, 30);
    return { ok: true };
  });

  ipcMain.handle('desktop:save-rolling-backup', async (_event, payload) => {
    return rollingBackupManager.saveVerifiedBackup({
      dataRoot: activeDataRoot,
      base64Data: payload?.base64Data,
      expectedSha256: payload?.sha256,
      expectedSizeBytes: Number(payload?.sizeBytes || 0),
    });
  });

  ipcMain.handle('desktop:get-rolling-backup-status', async () => {
    return rollingBackupManager.getStatus(activeDataRoot);
  });

  ipcMain.handle('desktop:log', async (_event, payload) => {
    appendLogLine(activeDataRoot, payload?.level || 'info', String(payload?.message || ''));
  });

  // Native Electron main-process HTTPS JSON fetch (uses Windows proxy/certs & avoids custom-scheme CORS)
  ipcMain.handle('desktop:fetch-json', async (_event, rawUrl) => {
    const urlStr = String(rawUrl || '').trim();
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return { ok: false, status: 0, errorCode: 'INVALID_URL', errorMessage: 'Invalid URL' };
    }
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) {
      return { ok: false, status: 0, errorCode: 'INVALID_PROTOCOL', errorMessage: 'HTTPS required' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await net.fetch(parsed.toString(), {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json, application/vnd.github+json',
          'User-Agent': 'Daftar-Fani-Golzar-Desktop',
        },
        signal: controller.signal,
      });
      const bodyText = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText || '',
        bodyText,
      };
    } catch (err) {
      const isAbort = err && err.name === 'AbortError';
      const errMsg = err && err.message ? String(err.message) : 'Network error';
      appendLogLine(activeDataRoot, 'warn', `desktop:fetch-json failed for ${parsed.origin}${parsed.pathname}: ${errMsg}`);
      return {
        ok: false,
        status: 0,
        errorCode: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
        errorMessage: errMsg,
      };
    } finally {
      clearTimeout(timer);
    }
  });

  // Read-only diagnostics: inspect Windows/Electron proxy routing and GitHub endpoint reachability.
  ipcMain.handle('desktop:diagnose-network', async () => {
    return runNetworkDiagnostics({
      session: session.defaultSession,
      net,
      platform: process.platform,
      electronVersion: process.versions.electron || 'unknown',
    });
  });

  // One-click verified Windows EXE installer download & launch (strictly limited to official GitHub Release .exe)
  ipcMain.handle('desktop:download-and-run-installer', async (_event, payload) => {
    const rawUrl = String(payload?.downloadUrl || '').trim();
    const fileNameRaw = String(payload?.fileName || 'Daftar-Fani-Golzar-Setup.exe').trim();
    const expectedSha256 = String(payload?.sha256 || '').trim().toLowerCase();
    const expectedSizeBytes = Number(payload?.expectedSizeBytes || 0);
    const safeName = fileNameRaw.replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
      return { ok: false, error: 'هش SHA-256 معتبر برای نصاب ویندوز دریافت نشد؛ فایل اجرا نشد.' };
    }
    if (!safeName.toLowerCase().endsWith('.exe')) {
      return { ok: false, error: 'فایل انتخاب‌شده قالب نصاب ویندوز (.exe) ندارد.' };
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, error: 'نشانی فایل نصبی معتبر نیست.' };
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'github.com' ||
      !/\/releases\/(latest\/)?download\//i.test(parsed.pathname) ||
      !parsed.pathname.toLowerCase().endsWith('.exe')
    ) {
      return { ok: false, error: 'دانلود خودکار صرفاً از نشانی رسمی GitHub Releases مجاز است.' };
    }

    const updatesDir = path.join(activeDataRoot, 'Backups', 'Updates');
    const installerAbort = new AbortController();
    activeInstallerAbortController = installerAbort;
    try {
      fs.mkdirSync(updatesDir, { recursive: true });
      const targetPath = path.join(updatesDir, safeName);
      appendLogLine(activeDataRoot, 'info', `Downloading Windows update from ${rawUrl}`);

      const res = await raceWithTimeout(
        net.fetch(parsed.toString(), {
          method: 'GET',
          redirect: 'follow',
          headers: { 'User-Agent': 'Daftar-Fani-Golzar-Desktop' },
          signal: installerAbort.signal,
        }),
        INSTALLER_DOWNLOAD_TIMEOUT_MS,
        'مهلت دریافت فایل نصاب ویندوز به پایان رسید.',
        () => installerAbort.abort('timeout')
      );
      if (!res.ok) {
        return { ok: false, error: `دانلود نصاب جدید با خطای HTTP ${res.status} متوقف شد.` };
      }
      const arrBuf = await raceWithTimeout(
        res.arrayBuffer(),
        INSTALLER_DOWNLOAD_TIMEOUT_MS,
        'دریافت کامل فایل نصاب ویندوز به پایان نرسید (قطع ارتباط یا کندی شدید شبکه).',
        () => installerAbort.abort('body-timeout')
      );
      const buffer = Buffer.from(arrBuf);

      // Verify exact byte size if provided by Release metadata
      if (Number.isFinite(expectedSizeBytes) && expectedSizeBytes > 0 && buffer.length !== expectedSizeBytes) {
        appendLogLine(
          activeDataRoot,
          'error',
          `Downloaded installer size mismatch: expected ${expectedSizeBytes}, got ${buffer.length}.`
        );
        return {
          ok: false,
          error: 'اندازه فایل نصاب دریافت‌شده با اندازه ثبت‌شده در Release تطبیق ندارد؛ اجرا متوقف شد.',
        };
      }

      // Verify genuine Windows PE executable header ("MZ") and minimum plausible installer size
      if (buffer.length < 1024 * 1024 || buffer[0] !== 0x4d || buffer[1] !== 0x5a) {
        appendLogLine(activeDataRoot, 'error', `Downloaded file failed PE/size validation (${buffer.length} bytes).`);
        return {
          ok: false,
          error: 'فایل دانلودشده یک نصاب معتبر ویندوز (EXE) نبود و اجرا نشد. لطفاً دوباره تلاش کنید.',
        };
      }

      const actualSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      if (actualSha256 !== expectedSha256) {
        appendLogLine(activeDataRoot, 'error', 'Downloaded Windows installer failed SHA-256 verification.');
        return {
          ok: false,
          error: 'بررسی سلامت SHA-256 نصاب ویندوز ناموفق بود؛ فایل اجرا نشد.',
        };
      }

      fs.writeFileSync(targetPath, buffer);
      appendLogLine(activeDataRoot, 'info', `Verified update installer saved: ${targetPath} (${buffer.length} bytes)`);

      if (mainWindow && !mainWindow.isDestroyed()) {
        const confirmLaunch = await dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: 'اجرای نصاب جدید نرم‌افزار',
          message: 'فایل نصاب ویندوز با موفقیت دانلود و راستی‌آزمایی شد',
          detail:
            `مسیر ذخیره فایل: ${targetPath}\n` +
            `وضعیت یکپارچگی SHA-256: تأییدشده\n\n` +
            'برای تکمیل ارتقا، پس از تایید این پیام فایل نصاب اجرا شده و نرم‌افزار به‌صورت ایمن بسته می‌شود. اطلاعات شما در پوشه اصلی درایو D دست‌نخورده باقی می‌ماند.',
          buttons: ['اجرای نصاب و بستن نرم‌افزار', 'نگهداری فایل بدون اجرا'],
          defaultId: 0,
          cancelId: 1,
          noLink: true,
        });
        if (confirmLaunch.response !== 0) {
          return {
            ok: true,
            savedPath: targetPath,
            launched: false,
          };
        }
      }

      const openErr = await shell.openPath(targetPath);
      if (openErr) {
        return { ok: false, error: `فایل نصاب ذخیره شد اما اجرای خودکار ناموفق بود: ${openErr}`, savedPath: targetPath };
      }

      isQuitting = true;
      setTimeout(() => {
        app.quit();
      }, 650);

      return { ok: true, savedPath: targetPath, launched: true };
    } catch (err) {
      const errMsg = err && err.message ? String(err.message) : 'خطا در دانلود فایل نصاب';
      appendLogLine(activeDataRoot, 'error', `Windows auto-update download failed: ${errMsg}`);
      return { ok: false, error: `خطا در دریافت فایل نصاب ویندوز: ${errMsg}` };
    } finally {
      if (activeInstallerAbortController === installerAbort) {
        activeInstallerAbortController = null;
      }
    }
  });

  // HEAD probe for installer download URLs via Windows native network stack (no renderer CORS failures)
  ipcMain.handle('desktop:verify-download-url', async (_event, rawUrl) => {
    const urlStr = String(rawUrl || '').trim();
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return { ok: false, status: 0, error: 'نشانی دانلود نامعتبر است.' };
    }
    if (parsed.protocol !== 'https:') {
      return { ok: false, status: 0, error: 'نشانی دانلود باید با HTTPS شروع شود.' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await net.fetch(parsed.toString(), {
        method: 'HEAD',
        redirect: 'follow',
        headers: { 'User-Agent': 'Daftar-Fani-Golzar-Desktop' },
        signal: controller.signal,
      });
      const contentType = res.headers.get('content-type') || '';
      const contentLength = Number(res.headers.get('content-length') || 0);
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          contentType,
          contentLength,
          error: `لینک فایل نصبی در دسترس نیست (کد وضعیت HTTP ${res.status}).`,
        };
      }
      if (contentType.toLowerCase().includes('text/html')) {
        return {
          ok: false,
          status: res.status,
          contentType,
          contentLength,
          error: 'نشانی دانلود به‌جای فایل نصبی به یک صفحه وب (HTML) اشاره می‌کند.',
        };
      }
      return { ok: true, status: res.status, contentType, contentLength };
    } catch (err) {
      const isAbort = err && err.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        error: isAbort
          ? 'زمان انتظار برای بررسی لینک دانلود به پایان رسید.'
          : 'برقراری ارتباط با سرور دانلود فایل نصبی ناموفق بود.',
      };
    } finally {
      clearTimeout(timer);
    }
  });

  // Read active local app version directly from the app's own directory (OTA AppBundle or bundled dist)
  ipcMain.handle('desktop:get-local-version-info', async () => {
    const active = resolveActiveDistDir();
    return {
      ok: true,
      version: active.meta?.version || null,
      buildId: active.meta?.buildId || null,
      builtAt: active.meta?.builtAt || null,
      activeDistDir: active.dir,
      isOtaBundle: active.isOtaBundle,
      bundledVersion: active.bundledVersion,
    };
  });

  ipcMain.handle('desktop:confirm-ota-healthy', async () => {
    const active = resolveActiveDistDir();
    const result = confirmPendingOtaActivation(getOtaBundleRoot(), active.meta?.buildId);
    if (result.confirmed) {
      if (otaHealthTimer) clearTimeout(otaHealthTimer);
      otaHealthTimer = null;
      appendLogLine(activeDataRoot, 'info', `OTA bundle ${result.buildId} passed renderer health confirmation.`);
    }
    return result;
  });

  ipcMain.handle('desktop:cancel-bundle-update', async () => {
    const cancelled = abortActiveOta('user-cancelled');
    return { ok: true, cancelled };
  });

  // Atomic OTA bundle update directly from GitHub Pages into D:\Daftar-Fani-Golzar\AppBundle\current
  ipcMain.handle('desktop:apply-bundle-update', async (_event, payload) => {
    if (activeOtaInProgress) {
      return {
        ok: false,
        busy: true,
        error: 'یک عملیات به‌روزرسانی هم‌اکنون در حال اجراست؛ می‌توانید ابتدا آن را لغو کنید.',
      };
    }

    const rawBase = String(
      payload?.baseUrl || 'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/'
    ).trim();

    let baseParsed;
    try {
      baseParsed = new URL(rawBase.endsWith('/') ? rawBase : `${rawBase}/`);
    } catch {
      return { ok: false, error: 'نشانی منبع به‌روزرسانی معتبر نیست.' };
    }
    const isHttps = baseParsed.protocol === 'https:';
    const isLocalHttp =
      baseParsed.protocol === 'http:' &&
      (baseParsed.hostname === 'localhost' || baseParsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) {
      return { ok: false, error: 'منبع به‌روزرسانی باید با پروتکل امن HTTPS باشد.' };
    }

    const otaAbort = new AbortController();
    activeOtaInProgress = true;
    activeOtaAbortController = otaAbort;

    try {
      const overallDeadline = Date.now() + OTA_TOTAL_DOWNLOAD_TIMEOUT_MS;

      const fetchWithRetry = async (targetUrl, asText, deadlineAt = overallDeadline, sharedSignal = otaAbort.signal) => {
        const delays = [400, 900];
        let lastErr = 'خطای اتصال به سرور';
        for (let attempt = 0; attempt <= delays.length; attempt++) {
          if (sharedSignal?.aborted || otaAbort.signal.aborted) {
            return { ok: false, status: 0, cancelled: true, error: 'به‌روزرسانی توسط کاربر لغو شد.' };
          }
          const remainingMs = deadlineAt - Date.now();
          if (remainingMs <= 0) {
            return { ok: false, status: 0, error: 'مهلت مجاز دریافت بسته به‌روزرسانی به پایان رسید.' };
          }

          const controller = new AbortController();
          const abortFromShared = () => controller.abort();
          if (sharedSignal?.aborted || otaAbort.signal.aborted) {
            controller.abort();
          } else {
            sharedSignal?.addEventListener('abort', abortFromShared, { once: true });
            if (sharedSignal !== otaAbort.signal) {
              otaAbort.signal.addEventListener('abort', abortFromShared, { once: true });
            }
          }
          const attemptTimeoutMs = Math.min(OTA_PER_REQUEST_TIMEOUT_MS, remainingMs);
          try {
            const res = await raceWithTimeout(
              net.fetch(targetUrl, {
                method: 'GET',
                cache: 'no-store',
                redirect: 'follow',
                headers: { 'User-Agent': 'Daftar-Fani-Golzar-Desktop' },
                signal: controller.signal,
              }),
              attemptTimeoutMs,
              'TIMEOUT',
              () => controller.abort()
            );
            if (res.ok) {
              const bodyTimeoutMs = Math.min(OTA_PER_REQUEST_TIMEOUT_MS, Math.max(500, deadlineAt - Date.now()));
              const data = await raceWithTimeout(
                asText ? res.text() : res.arrayBuffer().then((buf) => Buffer.from(buf)),
                bodyTimeoutMs,
                'TIMEOUT',
                () => controller.abort()
              );
              if (sharedSignal?.aborted || otaAbort.signal.aborted) {
                return { ok: false, status: 0, cancelled: true, error: 'به‌روزرسانی توسط کاربر لغو شد.' };
              }
              if (Date.now() > deadlineAt) {
                return { ok: false, status: 0, error: 'مهلت کلی دریافت بسته به‌روزرسانی به پایان رسید.' };
              }
              return { ok: true, status: res.status, data };
            }
            lastErr = `HTTP ${res.status}`;
            if (res.status === 404 || res.status === 403 || res.status === 400) {
              return { ok: false, status: res.status, error: lastErr };
            }
          } catch (err) {
            if (sharedSignal?.aborted || otaAbort.signal.aborted) {
              return { ok: false, status: 0, cancelled: true, error: 'به‌روزرسانی توسط کاربر لغو شد.' };
            }
            lastErr = err && err.name === 'AbortError' ? 'TIMEOUT' : err?.message || 'NETWORK_ERROR';
          } finally {
            sharedSignal?.removeEventListener('abort', abortFromShared);
            if (sharedSignal !== otaAbort.signal) {
              otaAbort.signal.removeEventListener('abort', abortFromShared);
            }
          }
          if (attempt < delays.length) {
            const waitMs = Math.min(delays[attempt], Math.max(0, deadlineAt - Date.now()));
            if (waitMs > 0) {
              await new Promise((resolve) => {
                const t = setTimeout(() => {
                  otaAbort.signal.removeEventListener('abort', onAbortWait);
                  resolve();
                }, waitMs);
                const onAbortWait = () => {
                  clearTimeout(t);
                  resolve();
                };
                otaAbort.signal.addEventListener('abort', onAbortWait, { once: true });
              });
            }
          }
        }
        return { ok: false, status: 0, error: lastErr };
      };

      const candidateBases = [
        new URL('native-bundle/', baseParsed).toString(),
        baseParsed.toString(),
      ];

      let manifest = null;
      let activeBundleBase = null;
      let lastManifestErr = '';

      for (const candidateBase of candidateBases) {
        if (otaAbort.signal.aborted) {
          return { ok: false, cancelled: true, error: 'به‌روزرسانی توسط کاربر لغو شد.' };
        }
        const manifestUrl = `${candidateBase}update-manifest.json?t=${Date.now()}`;
        const mRes = await fetchWithRetry(manifestUrl, true, Math.min(overallDeadline, Date.now() + 30000), otaAbort.signal);
        if (mRes.cancelled) {
          return { ok: false, cancelled: true, error: 'به‌روزرسانی توسط کاربر لغو شد.' };
        }
        if (mRes.ok) {
          try {
            const parsed = JSON.parse(mRes.data);
            if (parsed && Array.isArray(parsed.files) && parsed.files.length > 0) {
              manifest = parsed;
              activeBundleBase = candidateBase;
              break;
            }
          } catch {
            lastManifestErr = 'قالب فایل update-manifest.json معتبر نبود.';
          }
        } else {
          lastManifestErr = mRes.error || 'خطا در دریافت update-manifest.json';
        }
      }

      if (!manifest || !activeBundleBase) {
        appendLogLine(activeDataRoot, 'warn', `OTA manifest fetch failed: ${lastManifestErr}`);
        return {
          ok: false,
          error: lastManifestErr || 'دریافت مانیفست به‌روزرسانی ناموفق بود.',
          detail: lastManifestErr,
        };
      }

      const rawFiles = Array.isArray(manifest.files) ? manifest.files : [];
      const isSafeRelativePath = (value) =>
        typeof value === 'string' &&
        value.length > 0 &&
        !value.startsWith('/') &&
        !value.includes('\\') &&
        !/[\x00-\x1f]/.test(value) &&
        value.split('/').every((part) => part && part !== '.' && part !== '..');
      const files = rawFiles.filter(isSafeRelativePath);
      const fileHashes =
        manifest.fileHashes && typeof manifest.fileHashes === 'object' && !Array.isArray(manifest.fileHashes)
          ? manifest.fileHashes
          : null;
      if (
        files.length !== rawFiles.length ||
        new Set(files).size !== files.length ||
        !files.includes('index.html') ||
        !files.includes('version.json') ||
        files.length > 250 ||
        !fileHashes ||
        files.some((rel) => !/^[a-f0-9]{64}$/i.test(String(fileHashes[rel] || '')))
      ) {
        return { ok: false, error: 'فهرست فایل‌ها، مسیرها یا امضای یکپارچگی SHA-256 بسته به‌روزرسانی ناقص یا نامعتبر است.' };
      }

      const remoteVersion = String(manifest.version || '').trim();
      const remoteBuildId = String(manifest.buildId || '').trim();
      const remoteBuiltAt = String(manifest.builtAt || '').trim();
      const isInvalidRemoteBuildId =
        !/^[0-9A-Za-z._-]{3,}$/.test(remoteBuildId) ||
        /^(dev-local|local|dev|unknown|none|null|undefined|n\/a)$/i.test(remoteBuildId);
      if (
        !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(remoteVersion) ||
        isInvalidRemoteBuildId ||
        !Number.isFinite(Date.parse(remoteBuiltAt))
      ) {
        return {
          ok: false,
          error: 'فایل مانیفست به‌روزرسانی فاقد نسخه، Build ID یا تاریخ ساخت معتبر منتشرشده است.',
        };
      }

      const versionJsonRes = await fetchWithRetry(
        `${activeBundleBase}version.json?t=${Date.now()}`,
        true,
        Math.min(overallDeadline, Date.now() + 25000),
        otaAbort.signal
      );
      if (versionJsonRes.cancelled) {
        return { ok: false, cancelled: true, error: 'به‌روزرسانی توسط کاربر لغو شد.' };
      }
      if (!versionJsonRes.ok) {
        return { ok: false, error: 'دریافت version.json هم‌زمان با مانیفست به‌روزرسانی ناموفق بود.' };
      }
      let publishedVersionMeta;
      try {
        publishedVersionMeta = JSON.parse(versionJsonRes.data);
      } catch {
        return { ok: false, error: 'فایل version.json سرور با وجود پاسخ HTTP موفق، JSON معتبر نیست.' };
      }
      if (
        publishedVersionMeta?.version !== remoteVersion ||
        publishedVersionMeta?.buildId !== remoteBuildId ||
        !Number.isFinite(Date.parse(String(publishedVersionMeta?.builtAt || '')))
      ) {
        return {
          ok: false,
          error: 'اطلاعات version.json و update-manifest.json سرور با هم یکسان نیستند؛ برای جلوگیری از نصب نسخه ناهماهنگ، به‌روزرسانی متوقف شد.',
        };
      }

      const activeBeforeUpdate = resolveActiveDistDir();
      const installedVersion = activeBeforeUpdate.meta?.version || '0.0.0';
      const versionComparison = compareSemverSimple(remoteVersion, installedVersion);
      if (versionComparison < 0) {
        return {
          ok: false,
          error: 'نسخه موجود روی سرور از نسخه نصب‌شده قدیمی‌تر است؛ برای جلوگیری از بازگشت نسخه، به‌روزرسانی متوقف شد.',
        };
      }
      const buildComparison =
        versionComparison === 0
          ? compareBuildMetadata(
              { buildId: remoteBuildId, builtAt: manifest.builtAt },
              activeBeforeUpdate.meta
            )
          : 0;
      if (versionComparison === 0 && buildComparison < 0) {
        return {
          ok: false,
          error: 'شناسه ساخت موجود روی سرور از نسخه نصب‌شده قدیمی‌تر است؛ به‌روزرسانی متوقف شد.',
        };
      }
      if (versionComparison === 0 && buildComparison === 0) {
        return {
          ok: true,
          upToDate: true,
          version: remoteVersion,
          buildId: remoteBuildId,
          filesCount: 0,
          activeDistDir: activeBeforeUpdate.dir,
        };
      }

      const bundleRoot = getOtaBundleRoot();
      const existingPending = readPendingOtaActivation(bundleRoot);
      if (existingPending) {
        if (activeBeforeUpdate.meta?.buildId && activeBeforeUpdate.meta.buildId === existingPending.targetBuildId) {
          // The running renderer invoking this update already booted this build cleanly; confirm it now.
          confirmPendingOtaActivation(bundleRoot, activeBeforeUpdate.meta.buildId);
          clearOtaHealthWatchdog();
          appendLogLine(
            activeDataRoot,
            'info',
            `Reconciled pending OTA confirmation for active build ${existingPending.targetBuildId} before starting new update.`
          );
        } else {
          // Stale or mismatched pending marker (e.g. after force-close); reconcile safely without locking out updates.
          const reconciled = rollbackPendingOtaActivation(bundleRoot);
          clearOtaHealthWatchdog();
          appendLogLine(
            activeDataRoot,
            'warn',
            `Cleared stale pending OTA marker (${existingPending.targetBuildId}) before starting new update. rolledBack=${Boolean(reconciled.rolledBack)}`
          );
        }
      }
      const stagingDir = path.join(bundleRoot, 'staging');
      const currentDir = path.join(bundleRoot, 'current');
      const previousDir = path.join(bundleRoot, 'previous');
      let movedCurrentToPrevious = false;

      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        fs.mkdirSync(stagingDir, { recursive: true });

        const resolvedStaging = path.resolve(stagingDir);
        const downloadDeadline = overallDeadline;
        const downloadAbort = new AbortController();
        const abortDownloadFromMain = () => downloadAbort.abort('cancelled');
        if (otaAbort.signal.aborted) downloadAbort.abort('cancelled');
        else otaAbort.signal.addEventListener('abort', abortDownloadFromMain, { once: true });

        let nextFileIndex = 0;
        let completedFiles = 0;
        let downloadFailure = null;
        let wasCancelled = false;
        emitOtaProgress({ phase: 'downloading', completed: 0, total: files.length });

        const downloadWorker = async () => {
          while (!downloadFailure && !wasCancelled) {
            if (otaAbort.signal.aborted || downloadAbort.signal.aborted) {
              wasCancelled = true;
              return;
            }
            if (Date.now() >= downloadDeadline) {
              downloadFailure = new Error('مهلت کلی دریافت بسته به‌روزرسانی به پایان رسید؛ نسخه فعلی بدون تغییر باقی ماند.');
              downloadAbort.abort();
              return;
            }
            const index = nextFileIndex++;
            if (index >= files.length) return;
            const rel = files[index];
            const dest = path.resolve(path.join(resolvedStaging, rel));
            if (!dest.startsWith(resolvedStaging + path.sep)) {
              downloadFailure = new Error(`مسیر فایل بسته نامعتبر است: ${rel}`);
              downloadAbort.abort();
              return;
            }

            emitOtaProgress({
              phase: 'downloading',
              completed: completedFiles,
              total: files.length,
              currentFile: rel,
            });
            const fileUrl = `${activeBundleBase}${rel.split('/').map(encodeURIComponent).join('/')}?t=${Date.now()}`;
            const fRes = await fetchWithRetry(fileUrl, false, downloadDeadline, downloadAbort.signal);
            if (fRes.cancelled || otaAbort.signal.aborted) {
              wasCancelled = true;
              downloadAbort.abort('cancelled');
              return;
            }
            if (!fRes.ok) {
              if (downloadFailure) return;
              downloadFailure = new Error(
                fRes.error === 'مهلت مجاز دریافت بسته به‌روزرسانی به پایان رسید.' ||
                fRes.error === 'مهلت کلی دریافت بسته به‌روزرسانی به پایان رسید.'
                  ? 'مهلت کلی دریافت بسته به‌روزرسانی به پایان رسید؛ نسخه فعلی بدون تغییر باقی ماند.'
                  : `دریافت فایل ${rel} ناموفق بود: ${fRes.error}`
              );
              downloadAbort.abort();
              return;
            }

            let fileBuf = fRes.data;
            const expectedHash = String(fileHashes[rel]).toLowerCase();
            const actualHash = crypto.createHash('sha256').update(fileBuf).digest('hex');
            if (actualHash !== expectedHash) {
              if (downloadFailure) return;
              downloadFailure = new Error(`بررسی SHA-256 فایل ${rel} ناموفق بود؛ نسخه فعلی بدون تغییر باقی ماند.`);
              downloadAbort.abort();
              return;
            }
            if (rel === 'index.html') {
              let htmlText = fileBuf.toString('utf-8');
              if (!/<html/i.test(htmlText) && !/<!doctype/i.test(htmlText)) {
                downloadFailure = new Error('فایل index.html دریافت‌شده معتبر نیست.');
                downloadAbort.abort();
                return;
              }
              htmlText = htmlText.replace(/(["'(])\/Daftar-Fani-Golzar-App\//gi, '$1./');
              fileBuf = Buffer.from(htmlText, 'utf-8');
            }
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, fileBuf);
            completedFiles += 1;
            emitOtaProgress({ phase: 'downloading', completed: completedFiles, total: files.length });
          }
        };

        try {
          await Promise.all(
            Array.from(
              { length: Math.min(OTA_DOWNLOAD_CONCURRENCY, files.length) },
              () => downloadWorker()
            )
          );
        } finally {
          otaAbort.signal.removeEventListener('abort', abortDownloadFromMain);
        }

        if (wasCancelled || otaAbort.signal.aborted) {
          try {
            fs.rmSync(stagingDir, { recursive: true, force: true });
          } catch {
            // Ignore cleanup failure
          }
          return {
            ok: false,
            cancelled: true,
            error: 'به‌روزرسانی توسط کاربر لغو شد.',
          };
        }
        if (downloadFailure) throw downloadFailure;
        if (Date.now() >= downloadDeadline) {
          throw new Error('مهلت کلی دریافت بسته به‌روزرسانی به پایان رسید؛ نسخه فعلی بدون تغییر باقی ماند.');
        }
        emitOtaProgress({ phase: 'verifying', completed: files.length, total: files.length });

        const manifestNotes = Array.isArray(manifest.notes)
          ? manifest.notes.filter((n) => typeof n === 'string' && n.trim().length > 0)
          : [];

        // Always synchronize staged version.json with the verified manifest metadata so
        // resolveActiveDistDir() and desktop:get-local-version-info report the exact installed buildId.
        const stagedVersionPath = path.join(resolvedStaging, 'version.json');
        const existingStagedMeta = readVersionJsonFromDir(resolvedStaging);
        if (
          !fs.existsSync(stagedVersionPath) ||
          existingStagedMeta?.version !== remoteVersion ||
          existingStagedMeta?.buildId !== remoteBuildId
        ) {
          fs.writeFileSync(
            stagedVersionPath,
            JSON.stringify(
              {
                version: remoteVersion,
                buildId: remoteBuildId,
                builtAt: String(manifest.builtAt || new Date().toISOString()),
                notes: manifestNotes,
              },
              null,
              2
            ),
            'utf-8'
          );
        }

        const renameDirWithRetry = async (srcDir, destDir) => {
          for (let attempt = 0; attempt < 4; attempt++) {
            try {
              fs.renameSync(srcDir, destDir);
              return;
            } catch (renameErr) {
              const code = renameErr && renameErr.code ? String(renameErr.code) : '';
              if (attempt < 3 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
                await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
                continue;
              }
              throw renameErr;
            }
          }
        };

        // Persist a health-check marker before touching the active bundle. If the renderer fails
        // after reload, the next startup/watchdog can restore the last known-good bundle.
        writePendingOtaActivation(bundleRoot, {
          targetVersion: remoteVersion,
          targetBuildId: remoteBuildId,
          previousVersion: activeBeforeUpdate.meta?.version || null,
          previousBuildId: activeBeforeUpdate.meta?.buildId || null,
        });

        // Atomic swap: current -> previous, staging -> current
        if (fs.existsSync(previousDir)) {
          fs.rmSync(previousDir, { recursive: true, force: true });
        }
        if (fs.existsSync(currentDir)) {
          await renameDirWithRetry(currentDir, previousDir);
          movedCurrentToPrevious = true;
        }
        await renameDirWithRetry(stagingDir, currentDir);
        movedCurrentToPrevious = false;

        appendLogLine(
          activeDataRoot,
          'info',
          `Applied OTA bundle update v${manifest.version} (${files.length} files) to ${currentDir}; awaiting renderer health confirmation.`
        );
        startOtaHealthWatchdog();

        if (mainWindow && !mainWindow.isDestroyed()) {
          isOtaReloading = true;
          if (otaReloadResetTimer) clearTimeout(otaReloadResetTimer);
          otaReloadResetTimer = setTimeout(() => {
            isOtaReloading = false;
            otaReloadResetTimer = null;
          }, 15000);
          otaReloadResetTimer.unref?.();

          setTimeout(() => {
            if (!mainWindow || mainWindow.isDestroyed()) return;
            try {
              // reloadIgnoringCache already bypasses Chromium's cache. Do not wait on clearCache:
              // its promise is not guaranteed to settle and must never strand an applied OTA bundle.
              mainWindow.webContents.reloadIgnoringCache();
            } catch {
              try {
                mainWindow.loadURL(`${CUSTOM_SCHEME}://app/index.html`);
              } catch {
                // Renderer fallback watchdog will recover if loadURL also fails
              }
            }
          }, 250);
        }

        return {
          ok: true,
          version: String(manifest.version || ''),
          buildId: String(manifest.buildId || ''),
          builtAt: String(manifest.builtAt || ''),
          notes: manifestNotes,
          filesCount: files.length,
          activeDistDir: currentDir,
        };
      } catch (err) {
        try {
          fs.rmSync(stagingDir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup failure
        }
        if (
          movedCurrentToPrevious &&
          fs.existsSync(previousDir) &&
          !fs.existsSync(currentDir)
        ) {
          try {
            fs.renameSync(previousDir, currentDir);
            appendLogLine(activeDataRoot, 'warn', 'OTA update swap failed; previous bundle restored.');
          } catch (rollbackErr) {
            const rollbackMessage =
              rollbackErr && rollbackErr.message ? String(rollbackErr.message) : 'unknown rollback error';
            appendLogLine(activeDataRoot, 'error', `OTA rollback failed: ${rollbackMessage}`);
          }
        }
        try {
          fs.rmSync(path.join(bundleRoot, 'ota-activation-state.json'), { force: true });
        } catch {
          // Preserve the original update error.
        }
        const msg = err && err.message ? String(err.message) : 'خطای دریافت فایل‌های به‌روزرسانی';
        appendLogLine(activeDataRoot, 'error', `OTA bundle update failed: ${msg}`);
        return {
          ok: false,
          error: msg,
          detail: msg,
        };
      }
    } finally {
      if (activeOtaAbortController === otaAbort) {
        activeOtaAbortController = null;
      }
      activeOtaInProgress = false;
    }
  });
}

// Single-instance lock so two desktop windows never contend on the same IndexedDB directory
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    abortActiveOta('before-quit');
    abortActiveInstaller('before-quit');
    clearOtaHealthWatchdog();
  });

  app.on('will-quit', () => {
    isQuitting = true;
    cleanupEphemeralProbeDir(ephemeralProbeDir);
    ephemeralProbeDir = null;
  });

  app.whenReady().then(() => {
    if (!startupReadySynchronously) {
      const approvedRoot = resolveMissingOrFirstRunStorage();
      cleanupEphemeralProbeDir(ephemeralProbeDir);
      ephemeralProbeDir = null;
      if (!approvedRoot) {
        app.quit();
        return;
      }
      // Relaunch immediately so app.setPath('userData') takes effect cleanly BEFORE Chromium opens IndexedDB
      app.relaunch();
      app.exit(0);
      return;
    }

    if (session?.defaultSession) {
      if (typeof session.defaultSession.on === 'function') {
        session.defaultSession.on('file-system-access-restricted', (_event, details, callback) => {
          const origin = String(details?.origin || '');
          if (origin.startsWith(`${CUSTOM_SCHEME}://`)) {
            callback('allow');
          } else {
            callback('deny');
          }
        });
      }
      if (typeof session.defaultSession.setPermissionRequestHandler === 'function') {
        session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
          const url = String(webContents?.getURL?.() || '');
          if (
            url.startsWith(`${CUSTOM_SCHEME}://`) &&
            (permission === 'fileSystem' || permission === 'clipboard-sanitized-write')
          ) {
            callback(true);
            return;
          }
          callback(false);
        });
      }
    }

    registerStaticDistProtocol();
    registerIpcHandlers();
    createMainWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
