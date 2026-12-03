'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  DEFAULT_WINDOWS_DATA_ROOT,
  appendLogLine,
  extractDriveRoot,
  isDriveCPath,
  readBootstrapConfig,
  resolveStartupStorageRoot,
  verifyStorageRootWritable,
  writeBootstrapConfig,
} = require('./storagePolicy.cjs');

const BACKUP_LATEST_NAME = 'Backup-Latest.zip';
const BACKUP_PREVIOUS_NAME = 'Backup-Previous.zip';
const BACKUP_TMP_NAME = 'Backup-Latest.zip.tmp';
const BACKUP_PREV_TMP_NAME = 'Backup-Previous.zip.tmp';

function isDriveRootAvailable(targetPath, fsImpl = fs, checkWindowsDrive = process.platform === 'win32') {
  if (!checkWindowsDrive) {
    return true;
  }
  const driveRoot = extractDriveRoot(targetPath);
  return fsImpl.existsSync(driveRoot);
}

/**
 * Evaluates startup storage strictly:
 * - If storage-config.json has NO saved user choice -> ALWAYS returns state: 'first-run'
 *   even when D:\ exists, so D:\Daftar-Fani-Golzar is NEVER auto-selected silently.
 * - If storage-config.json has a saved path -> validates it without prompting again.
 * - If a previously saved path is unavailable -> returns state: 'unavailable' with ZERO C:\ fallback.
 */
function evaluateStartupStorageState(options = {}) {
  const fsImpl = options.fsImpl || fs;
  const defaultRoot = options.defaultRoot || DEFAULT_WINDOWS_DATA_ROOT;
  const configPath = options.configPath || null;
  const checkWindowsDrive =
    typeof options.checkWindowsDrive === 'boolean'
      ? options.checkWindowsDrive
      : process.platform === 'win32';

  const savedConfig = readBootstrapConfig(configPath, fsImpl);
  if (!savedConfig) {
    return {
      ok: false,
      state: 'first-run',
      requiresUserChoice: true,
      recommendedRoot: defaultRoot,
      recommendedDriveAvailable: isDriveRootAvailable(defaultRoot, fsImpl, checkWindowsDrive),
      message: 'در اولین اجرای نرم‌افزار، انتخاب پوشه ذخیره اطلاعات توسط کاربر الزامی است.',
    };
  }

  const resolved = resolveStartupStorageRoot({
    configPath,
    defaultRoot,
    fsImpl,
    checkWindowsDrive,
  });

  if (resolved.ok) {
    return {
      ok: true,
      state: 'ready',
      requiresUserChoice: false,
      dataRoot: resolved.dataRoot,
      isDefaultDriveD: resolved.isDefaultDriveD,
      isCustom: true,
    };
  }

  return {
    ok: false,
    state: 'unavailable',
    requiresUserChoice: true,
    attemptedPath: resolved.attemptedPath,
    reason: resolved.reason,
    message: resolved.message,
  };
}

function confirmDriveCChoice(chosenPath, dialog, appTitle) {
  if (!isDriveCPath(chosenPath)) {
    return true;
  }
  const confirmC = dialog.showMessageBoxSync({
    type: 'warning',
    title: appTitle ? `${appTitle} — تأیید مسیر روی درایو C` : 'تأیید انتخاب مسیر روی درایو C',
    message: 'مسیر انتخابی روی درایو سیستمی C قرار دارد',
    detail:
      `مسیر انتخاب‌شده: ${chosenPath}\n\n` +
      'توصیه می‌شود برای ایمنی بیشتر هنگام تعویض یا بازیابی ویندوز، درایو غیرسیستمی (مانند درایو D یا E) انتخاب شود.\n' +
      'آیا مطمئن هستید که می‌خواهید پایگاه داده و اطلاعات نرم‌افزار در این پوشه روی درایو C ذخیره شوند؟',
    buttons: ['بله، ذخیره روی درایو C را تأیید می‌کنم', 'انصراف و انتخاب مسیر دیگر'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return confirmC === 0;
}

/**
 * Interactive first-run storage folder selector.
 * Never selects D:\Daftar-Fani-Golzar silently; always requires explicit user action.
 * If cancelled, returns null so Chromium never creates any empty database.
 */
function promptFirstRunStorageRoot(options = {}) {
  const fsImpl = options.fsImpl || fs;
  const dialog = options.dialog;
  const configPath = options.configPath;
  const defaultRoot = options.defaultRoot || DEFAULT_WINDOWS_DATA_ROOT;
  const appTitle = options.appTitle || 'دفتر فنی اداره گلزار شهدا';
  const checkWindowsDrive =
    typeof options.checkWindowsDrive === 'boolean'
      ? options.checkWindowsDrive
      : process.platform === 'win32';

  while (true) {
    const recommendedDriveAvailable = isDriveRootAvailable(defaultRoot, fsImpl, checkWindowsDrive);

    const buttons = recommendedDriveAvailable
      ? [
          'انتخاب پوشه دلخواه (درایو D، E، C یا مسیر دیگر)',
          `انتخاب مسیر پیشنهادی (${defaultRoot})`,
          'خروج بدون ساخت پایگاه داده',
        ]
      : ['انتخاب پوشه دلخواه (درایو C، E یا مسیر دیگر)', 'خروج بدون ساخت پایگاه داده'];

    const exitIndex = buttons.length - 1;
    const choice = dialog.showMessageBoxSync({
      type: 'question',
      title: `${appTitle} — انتخاب پوشه ذخیره اطلاعات`,
      message: 'مسیر نگهداری اطلاعات نرم‌افزار را انتخاب کنید',
      detail:
        'در اولین اجرای نسخه نصب‌شده ویندوز، باید پوشه نگهداری پایگاه داده، پیوست‌ها، خروجی‌ها و پشتیبان‌ها را مشخص کنید.\n\n' +
        `مسیر پیشنهادی: ${defaultRoot} (صرفاً جهت پیشنهاد است و بدون تأیید شما انتخاب نمی‌شود).\n` +
        'می‌توانید پوشه دلخواه خود را روی درایو D، E، C (با تأیید صریح) یا هر مسیر قابل نوشتن دیگر تعیین کنید.\n\n' +
        'این انتخاب یک‌بار ثبت می‌شود و در اجراهای بعدی یا نصب مجدد بدون پاک‌شدن داده‌ها حفظ خواهد شد.',
      buttons,
      defaultId: 0,
      cancelId: exitIndex,
      noLink: true,
    });

    if (choice === exitIndex || choice < 0) {
      return null;
    }

    let chosenPath = null;
    if (recommendedDriveAvailable && choice === 1) {
      chosenPath = defaultRoot;
    } else if (choice === 0) {
      let defaultPickerPath;
      if (recommendedDriveAvailable) {
        defaultPickerPath = fsImpl.existsSync(defaultRoot)
          ? defaultRoot
          : extractDriveRoot(defaultRoot);
      }
      const selected = dialog.showOpenDialogSync({
        title: 'انتخاب پوشه ذخیره اطلاعات نرم‌افزار دفتر فنی',
        ...(defaultPickerPath ? { defaultPath: defaultPickerPath } : {}),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (!selected || selected.length === 0) {
        continue;
      }
      chosenPath = String(selected[0] || '').trim();
    }

    if (!chosenPath) {
      continue;
    }

    if (!confirmDriveCChoice(chosenPath, dialog, appTitle)) {
      continue;
    }

    const verify = verifyStorageRootWritable(chosenPath, { fsImpl, checkWindowsDrive });
    if (!verify.ok) {
      dialog.showErrorBox('خطا در دسترسی یا ایجاد پوشه ذخیره اطلاعات', verify.message);
      continue;
    }

    writeBootstrapConfig(configPath, chosenPath, fsImpl);
    appendLogLine(
      chosenPath,
      'info',
      `First-run storage folder confirmed by user and saved to ${configPath}: ${chosenPath}`,
      fsImpl
    );
    return chosenPath;
  }
}

/**
 * Interactive recovery prompt when a previously chosen folder becomes unavailable.
 * Strictly NEVER falls back to drive C:\ and NEVER opens an empty database.
 */
function promptUnavailableSavedRoot(options = {}) {
  const fsImpl = options.fsImpl || fs;
  const dialog = options.dialog;
  const configPath = options.configPath;
  const defaultRoot = options.defaultRoot || DEFAULT_WINDOWS_DATA_ROOT;
  const appTitle = options.appTitle || 'دفتر فنی اداره گلزار شهدا';
  const checkWindowsDrive =
    typeof options.checkWindowsDrive === 'boolean'
      ? options.checkWindowsDrive
      : process.platform === 'win32';

  while (true) {
    const check = resolveStartupStorageRoot({
      configPath,
      defaultRoot,
      fsImpl,
      checkWindowsDrive,
    });
    if (check.ok) {
      return check.dataRoot;
    }

    const choice = dialog.showMessageBoxSync({
      type: 'warning',
      title: appTitle,
      message: 'پوشه انتخاب‌شده ذخیره اطلاعات در دسترس نیست',
      detail:
        `${check.message}\n\n` +
        `مسیر ثبت‌شده قبلی: ${check.attemptedPath}\n\n` +
        'برای محافظت از داده‌های شما، برنامه به هیچ عنوان به‌صورت خودکار به درایو C منتقل نمی‌شود و با پایگاه داده خالی باز نخواهد شد.',
      buttons: ['انتخاب مسیر دیگر با تأیید کاربر', 'بررسی مجدد مسیر قبلی', 'خروج از برنامه'],
      defaultId: 1,
      cancelId: 2,
      noLink: true,
    });

    if (choice === 2 || choice < 0) {
      return null;
    }

    if (choice === 1) {
      continue;
    }

    if (choice === 0) {
      const selected = dialog.showOpenDialogSync({
        title: 'انتخاب پوشه ذخیره اطلاعات نرم‌افزار دفتر فنی',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (!selected || selected.length === 0) {
        continue;
      }
      const chosenPath = String(selected[0] || '').trim();
      if (!chosenPath) {
        continue;
      }

      if (!confirmDriveCChoice(chosenPath, dialog, appTitle)) {
        continue;
      }

      const verify = verifyStorageRootWritable(chosenPath, { fsImpl, checkWindowsDrive });
      if (!verify.ok) {
        dialog.showErrorBox('خطا در دسترسی به پوشه', verify.message);
        continue;
      }

      writeBootstrapConfig(configPath, chosenPath, fsImpl);
      return chosenPath;
    }
  }
}

/**
 * Validates that buffer is a genuine, non-empty, non-truncated ZIP archive matching expected SHA-256 & byte size.
 */
function validateZipBuffer(buffer, expectedSha256, expectedSizeBytes = 0) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    return { ok: false, error: 'فایل پشتیبان خالی یا ناقص است.' };
  }
  if (Number.isFinite(expectedSizeBytes) && expectedSizeBytes > 0 && buffer.length !== expectedSizeBytes) {
    return {
      ok: false,
      error: `اندازه فایل پشتیبان (${buffer.length} بایت) با اندازه مورد انتظار (${expectedSizeBytes} بایت) تطبیق ندارد.`,
    };
  }
  // ZIP local file header magic: PK\x03\x04
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b || buffer[2] !== 0x03 || buffer[3] !== 0x04) {
    return { ok: false, error: 'امضای فایل فشرده ZIP معتبر نیست.' };
  }
  // Locate End-of-Central-Directory (PK\x05\x06) within trailing 64KB
  const minSearchStart = Math.max(0, buffer.length - 65557);
  let hasEocd = false;
  for (let i = buffer.length - 22; i >= minSearchStart; i--) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      hasEocd = true;
      break;
    }
  }
  if (!hasEocd) {
    return { ok: false, error: 'ساختار انتهایی فایل پشتیبان ZIP ناقص یا خراب است.' };
  }

  const normalizedExpected = String(expectedSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    return { ok: false, error: 'کد یکپارچگی SHA-256 معتبر برای تأیید پشتیبان ارائه نشده است.' };
  }

  const actualSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  if (actualSha256 !== normalizedExpected) {
    return { ok: false, error: 'تطابق SHA-256 فایل پشتیبان ناموفق بود.' };
  }

  return { ok: true, sha256: actualSha256, sizeBytes: buffer.length };
}

function getRollingBackupStatus(dataRoot, fsImpl = fs) {
  const backupsDir = path.join(dataRoot, 'Backups');
  const latestPath = path.join(backupsDir, BACKUP_LATEST_NAME);
  const previousPath = path.join(backupsDir, BACKUP_PREVIOUS_NAME);

  const readInfo = (targetPath) => {
    try {
      if (!fsImpl.existsSync(targetPath)) return null;
      const st = fsImpl.statSync(targetPath);
      if (!st || !st.isFile() || st.size === 0) return null;
      return {
        path: targetPath,
        sizeBytes: st.size,
        updatedAt: st.mtime ? st.mtime.toISOString() : new Date().toISOString(),
      };
    } catch {
      return null;
    }
  };

  return {
    backupsDir,
    latest: readInfo(latestPath),
    previous: readInfo(previousPath),
  };
}

function writeBufferFsync(targetPath, buffer, fsImpl = fs) {
  if (typeof fsImpl.openSync === 'function' && typeof fsImpl.writeSync === 'function') {
    const fd = fsImpl.openSync(targetPath, 'w');
    try {
      let offset = 0;
      while (offset < buffer.length) {
        const written = fsImpl.writeSync(fd, buffer, offset, buffer.length - offset, offset);
        offset += written;
      }
      if (typeof fsImpl.fsyncSync === 'function') {
        fsImpl.fsyncSync(fd);
      }
    } finally {
      fsImpl.closeSync(fd);
    }
    return;
  }
  fsImpl.writeFileSync(targetPath, buffer);
}

/**
 * Creates a concurrency-safe two-generation verified rolling backup manager:
 * - Writes to Backups/Backup-Latest.zip.tmp first
 * - Verifies exact size, ZIP headers/EOCD, and SHA-256 readback from disk
 * - Only AFTER verification succeeds: promotes Backup-Latest.zip -> Backup-Previous.zip
 *   and atomically renames Backup-Latest.zip.tmp -> Backup-Latest.zip
 * - If anything fails, cleans up .tmp and keeps existing healthy backups intact.
 */
function createRollingBackupManager(defaultFsImpl = fs) {
  let busy = false;

  async function saveVerifiedBackup({
    dataRoot,
    base64Data,
    expectedSha256,
    expectedSizeBytes = 0,
    fsImpl = defaultFsImpl,
  }) {
    if (busy) {
      return {
        ok: false,
        busy: true,
        error: 'عملیات پشتیبان‌گیری قبلی هنوز در حال انجام است.',
      };
    }

    busy = true;
    const backupsDir = path.join(dataRoot, 'Backups');
    const latestPath = path.join(backupsDir, BACKUP_LATEST_NAME);
    const previousPath = path.join(backupsDir, BACKUP_PREVIOUS_NAME);
    const tmpPath = path.join(backupsDir, BACKUP_TMP_NAME);
    const prevTmpPath = path.join(backupsDir, BACKUP_PREV_TMP_NAME);

    try {
      const rootCheck = verifyStorageRootWritable(dataRoot, {
        fsImpl,
        checkWindowsDrive: process.platform === 'win32',
      });
      if (!rootCheck.ok) {
        return { ok: false, error: rootCheck.message };
      }

      const rawStr = String(base64Data || '').trim();
      if (!rawStr) {
        return { ok: false, error: 'داده فایل پشتیبان خالی است.' };
      }
      const buffer = Buffer.from(rawStr, 'base64');
      const preCheck = validateZipBuffer(buffer, expectedSha256, expectedSizeBytes);
      if (!preCheck.ok) {
        return { ok: false, error: preCheck.error };
      }

      fsImpl.mkdirSync(backupsDir, { recursive: true });
      try {
        if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath);
        if (fsImpl.existsSync(prevTmpPath)) fsImpl.unlinkSync(prevTmpPath);
      } catch {
        // Best-effort cleanup of stale temp files
      }

      // 1. Write new archive strictly to temporary staging file
      writeBufferFsync(tmpPath, buffer, fsImpl);

      // 2. Read back temporary file from disk and re-verify SHA-256 + size + ZIP structure
      const diskStat = fsImpl.statSync(tmpPath);
      if (!diskStat || diskStat.size !== buffer.length) {
        throw new Error('اندازه فایل موقت پشتیبان پس از ذخیره روی دیسک تطبیق ندارد.');
      }
      const diskBuffer = fsImpl.readFileSync(tmpPath);
      const diskCheck = validateZipBuffer(diskBuffer, expectedSha256, buffer.length);
      if (!diskCheck.ok) {
        throw new Error(diskCheck.error || 'راستی‌آزمایی فایل موقت پشتیبان روی دیسک ناموفق بود.');
      }

      // 3. Promote existing healthy Backup-Latest.zip -> Backup-Previous.zip safely
      let hasPrevious = fsImpl.existsSync(previousPath) && fsImpl.statSync(previousPath).size > 0;
      if (fsImpl.existsSync(latestPath)) {
        const prevStat = fsImpl.statSync(latestPath);
        if (prevStat && prevStat.size > 0) {
          fsImpl.copyFileSync(latestPath, prevTmpPath);
          const copiedStat = fsImpl.statSync(prevTmpPath);
          if (!copiedStat || copiedStat.size !== prevStat.size) {
            throw new Error('کپی ایمن نسخه پشتیبان قبلی پیش از جایگزینی ناموفق بود.');
          }
          fsImpl.renameSync(prevTmpPath, previousPath);
          hasPrevious = true;
        }
      }

      // 4. Atomically promote verified .tmp -> Backup-Latest.zip
      fsImpl.renameSync(tmpPath, latestPath);

      const finalStat = fsImpl.statSync(latestPath);
      if (!finalStat || finalStat.size !== buffer.length) {
        throw new Error('تأیید نهایی فایل Backup-Latest.zip ناموفق بود.');
      }

      const savedAt = new Date().toISOString();
      appendLogLine(
        dataRoot,
        'info',
        `Verified rolling backup saved (${BACKUP_LATEST_NAME}: ${buffer.length} bytes, sha256=${diskCheck.sha256.slice(0, 12)}..., hasPrevious=${hasPrevious})`,
        fsImpl
      );

      return {
        ok: true,
        latestPath,
        previousPath: hasPrevious ? previousPath : null,
        hasPrevious,
        sizeBytes: buffer.length,
        sha256: diskCheck.sha256,
        savedAt,
      };
    } catch (err) {
      try {
        if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath);
      } catch {
        // Keep existing healthy generations untouched
      }
      try {
        if (fsImpl.existsSync(prevTmpPath)) fsImpl.unlinkSync(prevTmpPath);
      } catch {
        // Keep existing healthy generations untouched
      }
      const message = err && err.message ? String(err.message) : 'خطا در ذخیره‌سازی پشتیبان دوتایی';
      appendLogLine(dataRoot, 'error', `Rolling backup failed (existing generations preserved): ${message}`, fsImpl);
      return { ok: false, error: message };
    } finally {
      busy = false;
    }
  }

  return {
    isBusy: () => busy,
    saveVerifiedBackup,
    getStatus: (dataRoot, fsImpl = defaultFsImpl) => getRollingBackupStatus(dataRoot, fsImpl),
  };
}

module.exports = {
  BACKUP_LATEST_NAME,
  BACKUP_PREVIOUS_NAME,
  BACKUP_TMP_NAME,
  evaluateStartupStorageState,
  promptFirstRunStorageRoot,
  promptUnavailableSavedRoot,
  validateZipBuffer,
  getRollingBackupStatus,
  createRollingBackupManager,
};
