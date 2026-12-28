'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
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

const MAIN_IDB_KEYED_STORES = [
  'projects',
  'budgets',
  'payments',
  'financialEvents',
  'proposals',
  'actions',
  'documents',
  'progressStatements',
  'people',
  'formTemplates',
  'formSubmissions',
  'golzarImages',
  'projectImages',
];

const LEDGER_ARRAY_FIELDS = [
  'items',
  'workOrders',
  'executionReports',
  'reviewDossiers',
  'stageControls',
  'entityLinks',
  'supervisorApprovals',
  'projectStatements',
  'expenseDocuments',
  'customCostCategories',
];

/**
 * Memory & structure guardrails for backup ZIP validation.
 * Chosen to generously fit multi-year office backups (JSON records, logos,
 * scanned PDF/image attachments) while preventing Zip-Bomb / RAM exhaustion
 * crashes in the Electron main process:
 * - maxArchiveBytes: 512 MiB raw ZIP file size limit
 * - maxEntries: 10,000 ZIP entries max
 * - maxSingleEntryBytes: 64 MiB uncompressed per single entry (incl. backup-data.json)
 * - maxTotalUncompressedBytes: 512 MiB cumulative extracted bytes across archive
 */
const DEFAULT_BACKUP_LIMITS = Object.freeze({
  maxArchiveBytes: 512 * 1024 * 1024,
  maxEntries: 10000,
  maxSingleEntryBytes: 64 * 1024 * 1024,
  maxTotalUncompressedBytes: 512 * 1024 * 1024,
});

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buffer) {
  if (typeof zlib.crc32 === 'function') {
    return zlib.crc32(buffer) >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function resolveBackupLimits(overrides) {
  if (!overrides || typeof overrides !== 'object') {
    return DEFAULT_BACKUP_LIMITS;
  }
  const pickPositiveInt = (val, fallback) =>
    Number.isInteger(val) && val > 0 ? val : fallback;
  return {
    maxArchiveBytes: pickPositiveInt(overrides.maxArchiveBytes, DEFAULT_BACKUP_LIMITS.maxArchiveBytes),
    maxEntries: pickPositiveInt(overrides.maxEntries, DEFAULT_BACKUP_LIMITS.maxEntries),
    maxSingleEntryBytes: pickPositiveInt(overrides.maxSingleEntryBytes, DEFAULT_BACKUP_LIMITS.maxSingleEntryBytes),
    maxTotalUncompressedBytes: pickPositiveInt(
      overrides.maxTotalUncompressedBytes,
      DEFAULT_BACKUP_LIMITS.maxTotalUncompressedBytes
    ),
  };
}

function hasControlCharsOrNull(str) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0 || code < 0x20) {
      return true;
    }
  }
  return false;
}

function isSafeZipEntryPath(entryName, { allowDirectory = false } = {}) {
  if (typeof entryName !== 'string' || entryName.length === 0) return false;
  if (hasControlCharsOrNull(entryName)) return false;
  if (entryName.includes('\\')) return false;
  if (entryName.startsWith('/')) return false;
  if (/^[a-zA-Z]:/.test(entryName)) return false;

  const isDir = entryName.endsWith('/');
  if (isDir && !allowDirectory) return false;
  const trimmed = isDir ? entryName.slice(0, -1) : entryName;
  if (!trimmed || trimmed.includes('//')) return false;

  const segments = trimmed.split('/');
  for (const seg of segments) {
    // Allow internal consecutive dots (e.g. report..v2.pdf); reject traversal segments
    // ('.', '..') and trailing dot/space silently stripped by Windows NTFS.
    if (!seg || seg === '.' || seg === '..' || seg.endsWith('.') || seg.endsWith(' ')) {
      return false;
    }
  }
  return true;
}

function isSafeAttachmentZipEntry(zipEntry) {
  if (typeof zipEntry !== 'string' || !zipEntry.trim()) return false;
  if (zipEntry !== zipEntry.trim()) return false;
  if (hasControlCharsOrNull(zipEntry)) return false;
  // buildFullZipBackupBlob replaces both / and \ with _ when generating zipEntry
  if (zipEntry.includes('/') || zipEntry.includes('\\')) return false;
  // Allow internal consecutive dots (e.g. a1_report..v2.pdf); reject standalone '.'/'..'
  // and trailing dot/space silently stripped by Windows NTFS.
  if (zipEntry === '.' || zipEntry === '..' || zipEntry.endsWith('.') || zipEntry.endsWith(' ')) {
    return false;
  }
  if (/^[a-zA-Z]:/.test(zipEntry)) return false;
  return true;
}

function tryAppendLogLine(dataRoot, level, message, fsImpl) {
  try {
    appendLogLine(dataRoot, level, message, fsImpl);
  } catch {
    // Logging must never mask the primary backup result or error
  }
}

/**
 * Validates ZIP structure, Local/Central Directory consistency, optional standard
 * Data Descriptors, non-overlapping byte spans, memory/size caps, IEEE CRC-32,
 * `backup-data.json` manifest matching restoreFullZipBackup / replaceAllDataFromBackup /
 * importAllCostControlLedgers / importAllProjectRelations contracts, and referenced
 * attachment entries. Releases non-manifest extracted entry buffers immediately to
 * minimize peak RAM. Does NOT treat self-hashing as historical integrity proof.
 */
function validateBackupArchive(buffer, options = {}) {
  const limits = resolveBackupLimits(options && options.limits);

  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    return { ok: false, error: 'فایل پشتیبان خالی یا ناقص است.' };
  }
  if (buffer.length > limits.maxArchiveBytes) {
    return {
      ok: false,
      error: `حجم فایل پشتیبان (${buffer.length} بایت) از سقف مجاز (${limits.maxArchiveBytes} بایت) بیشتر است.`,
    };
  }
  // ZIP local file header magic: PK\x03\x04
  if (buffer.readUInt32LE(0) !== 0x04034b50) {
    return { ok: false, error: 'امضای فایل فشرده ZIP معتبر نیست.' };
  }

  // Locate valid End-of-Central-Directory (PK\x05\x06) matching trailing comment length
  const minSearchStart = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minSearchStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      const commentLen = buffer.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buffer.length) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    return { ok: false, error: 'ساختار انتهایی فایل پشتیبان ZIP ناقص یا خراب است.' };
  }

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const cdStartDisk = buffer.readUInt16LE(eocdOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (
    diskNumber !== 0 ||
    cdStartDisk !== 0 ||
    entriesOnDisk !== totalEntries ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    return { ok: false, error: 'فرمت فایل ZIP پشتیبانی‌نشده یا چندجلدی است.' };
  }
  if (totalEntries === 0 || cdOffset + cdSize > eocdOffset) {
    return { ok: false, error: 'فهرست مرکزی فایل پشتیبان ZIP نامعتبر یا مخدوش است.' };
  }
  if (totalEntries > limits.maxEntries) {
    return {
      ok: false,
      error: `تعداد ورودی‌های فایل ZIP (${totalEntries}) از سقف مجاز (${limits.maxEntries}) بیشتر است.`,
    };
  }

  const entryNames = new Set();
  const entryNamesLower = new Set();
  const byteSpans = [];
  let manifestBuf = null;
  let totalUncompressedBytes = 0;
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > cdEnd || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      return { ok: false, error: 'ساختار ورودی در فهرست مرکزی ZIP خراب است.' };
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compSize = buffer.readUInt32LE(cursor + 20);
    const uncompSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const diskStart = buffer.readUInt16LE(cursor + 34);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    if (cursor + 46 + nameLen + extraLen + commentLen > cdEnd) {
      return { ok: false, error: 'اندازه هدر ورودی در فهرست مرکزی ZIP نامعتبر است.' };
    }
    if (diskStart !== 0 || (flags & 0x0001) !== 0) {
      return { ok: false, error: 'فایل ZIP رمزنگاری‌شده یا نامعتبر است.' };
    }

    const cdNameBuf = buffer.subarray(cursor + 46, cursor + 46 + nameLen);
    const entryName = cdNameBuf.toString('utf8');
    if (!isSafeZipEntryPath(entryName, { allowDirectory: true })) {
      return { ok: false, error: `مسیر ورودی در فایل ZIP غیرمجاز است.` };
    }
    const entryNameLower = entryName.toLowerCase();
    if (entryNames.has(entryName) || entryNamesLower.has(entryNameLower)) {
      return { ok: false, error: `نام ورودی تکراری (${entryName}) در فایل ZIP وجود دارد.` };
    }

    if (localHeaderOffset + 30 > cdOffset || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      return { ok: false, error: `هدر محلی ورودی ${entryName} در فایل ZIP خراب است.` };
    }

    const lFlags = buffer.readUInt16LE(localHeaderOffset + 6);
    const lMethod = buffer.readUInt16LE(localHeaderOffset + 8);
    const lCrc = buffer.readUInt32LE(localHeaderOffset + 14);
    const lCompSize = buffer.readUInt32LE(localHeaderOffset + 18);
    const lUncompSize = buffer.readUInt32LE(localHeaderOffset + 22);
    const lNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);

    if ((lFlags & 0x0001) !== 0) {
      return { ok: false, error: `ورودی ${entryName} در فایل ZIP رمزنگاری‌شده است.` };
    }

    const cdHasDD = (flags & 0x0008) !== 0;
    const lHasDD = (lFlags & 0x0008) !== 0;
    if (cdHasDD !== lHasDD) {
      return { ok: false, error: `ناسازگاری پرچم Data Descriptor بین هدر محلی و فهرست مرکزی برای ورودی ${entryName}.` };
    }

    if (lMethod !== method) {
      return { ok: false, error: `اختلاف روش فشرده‌سازی بین هدر محلی و فهرست مرکزی برای ورودی ${entryName}.` };
    }

    if (localHeaderOffset + 30 + lNameLen + lExtraLen > cdOffset) {
      return { ok: false, error: `اندازه هدر محلی ورودی ${entryName} در فایل ZIP نامعتبر است.` };
    }

    const localNameBuf = buffer.subarray(localHeaderOffset + 30, localHeaderOffset + 30 + lNameLen);
    if (lNameLen !== nameLen || !cdNameBuf.equals(localNameBuf)) {
      return { ok: false, error: `اختلاف نام ورودی بین هدر محلی و فهرست مرکزی برای ورودی ${entryName}.` };
    }

    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataStart > cdOffset || dataEnd > cdOffset) {
      return { ok: false, error: `بازه بایتی ورودی ${entryName} در فایل ZIP خارج از محدوده است.` };
    }

    let recordEnd = dataEnd;
    if (!cdHasDD) {
      if (lCrc !== expectedCrc || lCompSize !== compSize || lUncompSize !== uncompSize) {
        return {
          ok: false,
          error: `اختلاف CRC یا اندازه بین هدر محلی و فهرست مرکزی برای ورودی ${entryName}.`,
        };
      }
    } else {
      const localSizesAreZero = lCrc === 0 && lCompSize === 0 && lUncompSize === 0;
      const localSizesMatchCd = lCrc === expectedCrc && lCompSize === compSize && lUncompSize === uncompSize;
      if (!localSizesAreZero && !localSizesMatchCd) {
        return {
          ok: false,
          error: `مقادیر هدر محلی Data Descriptor برای ورودی ${entryName} با فهرست مرکزی تطبیق ندارد.`,
        };
      }

      const hasSigDD = dataEnd + 16 <= cdOffset && buffer.readUInt32LE(dataEnd) === 0x08074b50;
      if (hasSigDD) {
        if (
          buffer.readUInt32LE(dataEnd + 4) !== expectedCrc ||
          buffer.readUInt32LE(dataEnd + 8) !== compSize ||
          buffer.readUInt32LE(dataEnd + 12) !== uncompSize
        ) {
          return {
            ok: false,
            error: `مقادیر Data Descriptor ورودی ${entryName} با فهرست مرکزی تطبیق ندارد.`,
          };
        }
        recordEnd = dataEnd + 16;
      } else if (
        dataEnd + 12 <= cdOffset &&
        buffer.readUInt32LE(dataEnd) === expectedCrc &&
        buffer.readUInt32LE(dataEnd + 4) === compSize &&
        buffer.readUInt32LE(dataEnd + 8) === uncompSize
      ) {
        recordEnd = dataEnd + 12;
      } else if (localSizesAreZero) {
        return {
          ok: false,
          error: `ساختار Data Descriptor ورودی ${entryName} ناقص یا نامعتبر است.`,
        };
      }
    }

    byteSpans.push({ entryName, start: localHeaderOffset, end: recordEnd });

    // Enforce declared uncompressed limits BEFORE inflating
    if (uncompSize > limits.maxSingleEntryBytes) {
      return {
        ok: false,
        error: `اندازه استخراج‌شده ورودی ${entryName} (${uncompSize} بایت) از سقف مجاز هر فایل (${limits.maxSingleEntryBytes} بایت) بیشتر است.`,
      };
    }
    const remainingBudget = limits.maxTotalUncompressedBytes - totalUncompressedBytes;
    if (uncompSize > remainingBudget) {
      return {
        ok: false,
        error: `مجموع حجم استخراج‌شده فایل پشتیبان از سقف مجاز (${limits.maxTotalUncompressedBytes} بایت) بیشتر است.`,
      };
    }
    const maxOutputLength = Math.min(limits.maxSingleEntryBytes, remainingBudget);

    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    let contentBuf;
    if (method === 0) {
      if (compSize !== uncompSize) {
        return { ok: false, error: `اندازه ورودی فشرده‌نشده ${entryName} نامعتبر است.` };
      }
      contentBuf = compressedSlice;
    } else if (method === 8) {
      try {
        contentBuf = zlib.inflateRawSync(compressedSlice, { maxOutputLength });
      } catch (inflateErr) {
        if (inflateErr && inflateErr.code === 'ERR_BUFFER_TOO_LARGE') {
          return {
            ok: false,
            error: `حجم واقعی استخراج‌شده ورودی ${entryName} از سقف مجاز حافظه (${maxOutputLength} بایت) عبور کرد.`,
          };
        }
        return { ok: false, error: `بازکردن داده فشرده ورودی ${entryName} ناموفق بود.` };
      }
      if (contentBuf.length !== uncompSize) {
        return { ok: false, error: `اندازه استخراج‌شده ورودی ${entryName} با هدر ZIP تطبیق ندارد.` };
      }
    } else {
      return { ok: false, error: `روش فشرده‌سازی ورودی ${entryName} پشتیبانی نمی‌شود.` };
    }

    if (entryName.endsWith('/')) {
      if (contentBuf.length !== 0) {
        return { ok: false, error: `ورودی پوشه ${entryName} دارای داده غیرمنتظره است.` };
      }
    } else if (computeCrc32(contentBuf) !== (expectedCrc >>> 0)) {
      return { ok: false, error: `کنترل یکپارچگی CRC-32 ورودی ${entryName} ناموفق بود.` };
    }

    totalUncompressedBytes += contentBuf.length;
    entryNames.add(entryName);
    entryNamesLower.add(entryNameLower);

    // Retain ONLY backup-data.json in memory; release attachment buffers immediately after verification
    if (entryName === 'backup-data.json') {
      manifestBuf = method === 0 ? Buffer.from(contentBuf) : contentBuf;
    }
    contentBuf = null;

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  if (cursor !== cdEnd) {
    return { ok: false, error: 'اندازه فهرست مرکزی فایل ZIP با تعداد ورودی‌ها همخوانی ندارد.' };
  }

  // Reject overlapping local-entry byte spans (Local Header + Payload + optional Data Descriptor)
  byteSpans.sort((a, b) => a.start - b.start);
  for (let i = 1; i < byteSpans.length; i++) {
    if (byteSpans[i].start < byteSpans[i - 1].end) {
      return {
        ok: false,
        error: `بازه داده ورودی‌های ${byteSpans[i - 1].entryName} و ${byteSpans[i].entryName} در فایل ZIP هم‌پوشانی دارد.`,
      };
    }
  }
  if (byteSpans.length > 0 && byteSpans[byteSpans.length - 1].end > cdOffset) {
    return { ok: false, error: 'بازه داده ورودی‌های فایل ZIP به فهرست مرکزی تجاوز کرده است.' };
  }

  if (!manifestBuf) {
    return { ok: false, error: 'فایل backup-data.json در بسته پشتیبان یافت نشد.' };
  }

  let parsed;
  try {
    const manifestText = manifestBuf.toString('utf8');
    manifestBuf = null;
    parsed = JSON.parse(manifestText);
  } catch {
    manifestBuf = null;
    return { ok: false, error: 'فایل backup-data.json قابل خواندن یا تجزیه نیست.' };
  }

  if (
    !isPlainObject(parsed) ||
    parsed.backupType !== 'daftar-fani-full-backup' ||
    !isPlainObject(parsed.data)
  ) {
    return { ok: false, error: 'ساختار manifest فایل پشتیبان با نرم‌افزار دفتر فنی همخوانی ندارد.' };
  }

  // Validate main IndexedDB stores against replaceAllDataFromBackup (keyPath: 'id')
  for (const storeKey of MAIN_IDB_KEYED_STORES) {
    const storeVal = parsed.data[storeKey];
    if (storeVal === undefined || storeVal === null) continue;
    if (!Array.isArray(storeVal)) {
      return { ok: false, error: `ساختار جدول ${storeKey} در backup-data.json نامعتبر است.` };
    }
    for (let i = 0; i < storeVal.length; i++) {
      const rec = storeVal[i];
      if (!isPlainObject(rec) || !isNonEmptyString(rec.id)) {
        return {
          ok: false,
          error: `رکورد شماره ${i + 1} در جدول ${storeKey} فاقد شناسه معتبر (id) است.`,
        };
      }
    }
  }

  // Validate costControlLedgers against importAllCostControlLedgers contract
  const rawLedgers = parsed.data.costControlLedgers;
  if (rawLedgers !== undefined && rawLedgers !== null) {
    if (!Array.isArray(rawLedgers)) {
      return { ok: false, error: 'ساختار جدول costControlLedgers در backup-data.json نامعتبر است.' };
    }
    for (let i = 0; i < rawLedgers.length; i++) {
      const ledger = rawLedgers[i];
      if (!isPlainObject(ledger) || !isNonEmptyString(ledger.projectId || ledger.id)) {
        return {
          ok: false,
          error: `دفتر کنترل هزینه شماره ${i + 1} فاقد شناسه پروژه معتبر (projectId/id) است.`,
        };
      }
      for (const field of LEDGER_ARRAY_FIELDS) {
        if (ledger[field] !== undefined && ledger[field] !== null && !Array.isArray(ledger[field])) {
          return {
            ok: false,
            error: `فیلد ${field} در دفتر کنترل هزینه شماره ${i + 1} نامعتبر است.`,
          };
        }
      }
    }
  }

  // Validate projectRelations against importAllProjectRelations contract
  const rawRelations = parsed.data.projectRelations;
  if (rawRelations !== undefined && rawRelations !== null) {
    if (!Array.isArray(rawRelations)) {
      return { ok: false, error: 'ساختار جدول projectRelations در backup-data.json نامعتبر است.' };
    }
    for (let i = 0; i < rawRelations.length; i++) {
      const rel = rawRelations[i];
      if (
        !isPlainObject(rel) ||
        !isNonEmptyString(rel.id) ||
        !isNonEmptyString(rel.sourceProjectId) ||
        !isNonEmptyString(rel.targetProjectId) ||
        rel.sourceProjectId === rel.targetProjectId
      ) {
        return {
          ok: false,
          error: `رکورد ارتباط بین‌پروژه‌ای شماره ${i + 1} در backup-data.json ناقص یا نامعتبر است.`,
        };
      }
    }
  }

  if (
    parsed.officialLogoDataUrl !== undefined &&
    parsed.officialLogoDataUrl !== null &&
    typeof parsed.officialLogoDataUrl !== 'string'
  ) {
    return { ok: false, error: 'فیلد officialLogoDataUrl در backup-data.json نامعتبر است.' };
  }

  // Validate attachments against restoreFullZipBackup & buildFullZipBackupBlob contracts
  let attachmentCount = 0;
  if (parsed.attachments !== undefined && parsed.attachments !== null) {
    if (!Array.isArray(parsed.attachments)) {
      return { ok: false, error: 'فهرست پیوست‌ها در backup-data.json نامعتبر است.' };
    }
    const seenAttachmentIds = new Set();
    const seenZipEntries = new Set();
    const seenZipEntriesLower = new Set();

    for (let i = 0; i < parsed.attachments.length; i++) {
      const att = parsed.attachments[i];
      if (!isPlainObject(att)) {
        return { ok: false, error: 'رکورد پیوست نامعتبر در backup-data.json وجود دارد.' };
      }
      if (!isNonEmptyString(att.id)) {
        return { ok: false, error: `پیوست شماره ${i + 1} در backup-data.json فاقد شناسه معتبر (id) است.` };
      }
      if (seenAttachmentIds.has(att.id)) {
        return { ok: false, error: `شناسه پیوست تکراری (${att.id}) در backup-data.json وجود دارد.` };
      }
      if (!isNonEmptyString(att.fileName)) {
        return { ok: false, error: `پیوست ${att.id} در backup-data.json فاقد نام فایل (fileName) معتبر است.` };
      }
      if (att.mimeType !== undefined && att.mimeType !== null && typeof att.mimeType !== 'string') {
        return { ok: false, error: `نوع فایل (mimeType) پیوست ${att.id} نامعتبر است.` };
      }
      if (
        att.size !== undefined &&
        att.size !== null &&
        (typeof att.size !== 'number' || !Number.isFinite(att.size) || att.size < 0)
      ) {
        return { ok: false, error: `اندازه (size) پیوست ${att.id} نامعتبر است.` };
      }
      if (!isNonEmptyString(att.zipEntry)) {
        return { ok: false, error: `ارجاع فایل پیوست (${att.id}) در backup-data.json ناقص است.` };
      }
      if (!isSafeAttachmentZipEntry(att.zipEntry)) {
        return { ok: false, error: `مسیر پیوست ${att.zipEntry} در backup-data.json غیرمجاز است.` };
      }
      const zipEntryLower = att.zipEntry.toLowerCase();
      if (seenZipEntries.has(att.zipEntry) || seenZipEntriesLower.has(zipEntryLower)) {
        return { ok: false, error: `ارجاع فایل پیوست تکراری (${att.zipEntry}) در backup-data.json وجود دارد.` };
      }
      const entryKey = `attachments/${att.zipEntry}`;
      if (!entryNames.has(entryKey)) {
        return { ok: false, error: `فایل پیوست ${att.zipEntry} در بسته پشتیبان یافت نشد.` };
      }
      seenAttachmentIds.add(att.id);
      seenZipEntries.add(att.zipEntry);
      seenZipEntriesLower.add(zipEntryLower);
      attachmentCount += 1;
    }
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    ok: true,
    sha256,
    sizeBytes: buffer.length,
    entryCount: entryNames.size,
    attachmentCount,
    totalUncompressedBytes,
  };
}

/**
 * Validates that buffer is a genuine, recoverable backup ZIP matching expected SHA-256 & byte size.
 */
function validateZipBuffer(buffer, expectedSha256, expectedSizeBytes = 0, options = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    return { ok: false, error: 'فایل پشتیبان خالی یا ناقص است.' };
  }
  if (Number.isFinite(expectedSizeBytes) && expectedSizeBytes > 0 && buffer.length !== expectedSizeBytes) {
    return {
      ok: false,
      error: `اندازه فایل پشتیبان (${buffer.length} بایت) با اندازه مورد انتظار (${expectedSizeBytes} بایت) تطبیق ندارد.`,
    };
  }

  const normalizedExpected = String(expectedSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    return { ok: false, error: 'کد یکپارچگی SHA-256 معتبر برای تأیید پشتیبان ارائه نشده است.' };
  }

  const archiveCheck = validateBackupArchive(buffer, options);
  if (!archiveCheck.ok) {
    return { ok: false, error: archiveCheck.error };
  }

  if (archiveCheck.sha256 !== normalizedExpected) {
    return { ok: false, error: 'تطابق SHA-256 فایل پشتیبان ناموفق بود.' };
  }

  return { ok: true, sha256: archiveCheck.sha256, sizeBytes: buffer.length };
}

function findLeftoverTempFiles(backupsDir, fsImpl = fs) {
  const leftovers = [];
  for (const tempName of [BACKUP_TMP_NAME, BACKUP_PREV_TMP_NAME]) {
    const tempPath = path.join(backupsDir, tempName);
    try {
      if (fsImpl.existsSync(tempPath)) {
        leftovers.push(tempName);
      }
    } catch {
      leftovers.push(tempName);
    }
  }
  return leftovers;
}

function getRollingBackupStatus(dataRoot, fsImpl = fs, options = {}) {
  const backupsDir = path.join(dataRoot, 'Backups');
  const latestPath = path.join(backupsDir, BACKUP_LATEST_NAME);
  const previousPath = path.join(backupsDir, BACKUP_PREVIOUS_NAME);
  const verifyIntegrity = Boolean(options && options.verifyIntegrity);

  const readInfo = (targetPath) => {
    try {
      if (!fsImpl.existsSync(targetPath)) return null;
      const st = fsImpl.statSync(targetPath);
      if (!st || !st.isFile() || st.size === 0) return null;
      const base = {
        path: targetPath,
        sizeBytes: st.size,
        updatedAt: st.mtime ? st.mtime.toISOString() : new Date().toISOString(),
      };
      if (!verifyIntegrity) {
        return base;
      }
      const inspection = inspectExistingBackupFile(targetPath, fsImpl, options);
      return {
        ...base,
        valid: inspection.valid,
        error: inspection.reason,
        ...(inspection.sha256 ? { sha256: inspection.sha256 } : {}),
      };
    } catch {
      return null;
    }
  };

  const leftoverTempFiles = findLeftoverTempFiles(backupsDir, fsImpl);
  return {
    backupsDir,
    latest: readInfo(latestPath),
    previous: readInfo(previousPath),
    ...(leftoverTempFiles.length > 0 ? { leftoverTempFiles } : {}),
  };
}

function writeBufferFsync(targetPath, buffer, fsImpl = fs) {
  if (typeof fsImpl.openSync === 'function' && typeof fsImpl.writeSync === 'function') {
    const fd = fsImpl.openSync(targetPath, 'w');
    try {
      let offset = 0;
      while (offset < buffer.length) {
        const remaining = buffer.length - offset;
        const written = fsImpl.writeSync(fd, buffer, offset, remaining, offset);
        if (!Number.isInteger(written) || written <= 0 || written > remaining) {
          throw new Error(
            `نوشتن فایل موقت پشتیبان متوقف شد (مقدار بازگشتی نامعتبر از writeSync: ${String(written)}).`
          );
        }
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

function computeFileSha256(targetPath, fsImpl = fs) {
  if (typeof fsImpl.openSync === 'function' && typeof fsImpl.readSync === 'function') {
    const fd = fsImpl.openSync(targetPath, 'r');
    const hash = crypto.createHash('sha256');
    const chunkBuf = Buffer.allocUnsafe(1024 * 1024);
    let totalBytes = 0;
    try {
      while (true) {
        const bytesRead = fsImpl.readSync(fd, chunkBuf, 0, chunkBuf.length, totalBytes);
        if (!Number.isInteger(bytesRead) || bytesRead < 0) {
          throw new Error('خواندن ترتیبی فایل پشتیبان برای محاسبه SHA-256 ناموفق بود.');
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
  return {
    sizeBytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
}

function inspectExistingBackupFile(targetPath, fsImpl = fs, options = {}) {
  const limits = resolveBackupLimits(options && options.limits);
  try {
    if (!fsImpl.existsSync(targetPath)) {
      return { exists: false, valid: false, reason: 'فایل وجود ندارد.' };
    }
    const st = fsImpl.statSync(targetPath);
    if (!st || !st.isFile() || st.size <= 0) {
      return { exists: true, valid: false, reason: 'فایل پشتیبان خالی یا نامعتبر است.' };
    }
    if (st.size > limits.maxArchiveBytes) {
      return {
        exists: true,
        valid: false,
        reason: `حجم فایل پشتیبان (${st.size} بایت) از سقف مجاز (${limits.maxArchiveBytes} بایت) بیشتر است.`,
      };
    }
    const buf = fsImpl.readFileSync(targetPath);
    if (!Buffer.isBuffer(buf) || buf.length !== st.size) {
      return { exists: true, valid: false, reason: 'اندازه خوانده‌شده فایل پشتیبان با دیسک تطبیق ندارد.' };
    }
    const check = validateBackupArchive(buf, { limits });
    if (!check.ok) {
      return { exists: true, valid: false, reason: check.error || 'ساختار یا محتوای آرشیو معتبر نیست.' };
    }
    return {
      exists: true,
      valid: true,
      sizeBytes: buf.length,
      sha256: check.sha256,
      reason: null,
    };
  } catch (err) {
    return {
      exists: true,
      valid: false,
      reason: err && err.message ? String(err.message) : 'خطا در خواندن فایل پشتیبان موجود روی دیسک',
    };
  }
}

/**
 * Creates a concurrency-safe two-generation verified rolling backup manager:
 * - Writes to Backups/Backup-Latest.zip.tmp first
 * - Verifies ZIP structure, manifest, attachments, byte size, and SHA-256 on disk
 * - Only AFTER new backup verification succeeds AND existing Backup-Latest.zip passes
 *   full archive validation: stages Backup-Latest.zip -> Backup-Previous.zip.tmp (verified
 *   via chunked SHA-256) and renames it to Backup-Previous.zip BEFORE replacing Backup-Latest.zip.
 * - If existing Backup-Latest.zip is corrupt or unreadable, skips rotation to preserve
 *   any healthy Backup-Previous.zip and logs the exact factual state while saving new Latest.
 * - Each file replacement is single-file rename (no two-file transaction claim); partial failures
 *   are reported and logged explicitly without misrepresenting file states.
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
    let previousRotated = false;
    let latestUpdated = false;
    let previousRotationSkippedReason = null;

    try {
      const rootCheck = verifyStorageRootWritable(dataRoot, {
        fsImpl,
        checkWindowsDrive: process.platform === 'win32',
      });
      if (!rootCheck.ok) {
        return { ok: false, error: rootCheck.message };
      }

      let rawStr = String(base64Data || '').trim();
      if (!rawStr) {
        return { ok: false, error: 'داده فایل پشتیبان خالی است.' };
      }
      const maxBase64Chars = Math.ceil((DEFAULT_BACKUP_LIMITS.maxArchiveBytes * 4) / 3) + 1024;
      if (rawStr.length > maxBase64Chars) {
        return {
          ok: false,
          error: `حجم فایل پشتیبان ورودی از سقف مجاز (${DEFAULT_BACKUP_LIMITS.maxArchiveBytes} بایت) بیشتر است.`,
        };
      }

      let buffer = Buffer.from(rawStr, 'base64');
      rawStr = '';
      const expectedLength = buffer.length;
      const preCheck = validateZipBuffer(buffer, expectedSha256, expectedSizeBytes);
      if (!preCheck.ok) {
        return { ok: false, error: preCheck.error };
      }

      fsImpl.mkdirSync(backupsDir, { recursive: true });
      try {
        if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath);
      } catch (cleanErr) {
        tryAppendLogLine(
          dataRoot,
          'warn',
          `Could not remove stale ${BACKUP_TMP_NAME}: ${cleanErr && cleanErr.message ? cleanErr.message : String(cleanErr)}`,
          fsImpl
        );
      }
      try {
        if (fsImpl.existsSync(prevTmpPath)) fsImpl.unlinkSync(prevTmpPath);
      } catch (cleanErr) {
        tryAppendLogLine(
          dataRoot,
          'warn',
          `Could not remove stale ${BACKUP_PREV_TMP_NAME}: ${cleanErr && cleanErr.message ? cleanErr.message : String(cleanErr)}`,
          fsImpl
        );
      }

      // 1. Write new archive strictly to temporary staging file and release RAM copy before re-reading
      writeBufferFsync(tmpPath, buffer, fsImpl);
      buffer = null;

      // 2. Read back temporary file from disk and re-verify SHA-256 + size + ZIP/manifest/attachments
      const diskStat = fsImpl.statSync(tmpPath);
      if (!diskStat || diskStat.size !== expectedLength) {
        throw new Error('اندازه فایل موقت پشتیبان پس از ذخیره روی دیسک تطبیق ندارد.');
      }
      const diskBuffer = fsImpl.readFileSync(tmpPath);
      const diskCheck = validateZipBuffer(diskBuffer, expectedSha256, expectedLength);
      if (!diskCheck.ok) {
        throw new Error(diskCheck.error || 'راستی‌آزمایی فایل موقت پشتیبان روی دیسک ناموفق بود.');
      }

      // 3. Validate existing Backup-Latest.zip BEFORE promoting it to Backup-Previous.zip
      let cachedPrevInspection = null;
      const existingLatest = inspectExistingBackupFile(latestPath, fsImpl);
      if (existingLatest.exists && existingLatest.valid) {
        fsImpl.copyFileSync(latestPath, prevTmpPath);
        const copiedStat = fsImpl.statSync(prevTmpPath);
        if (!copiedStat || copiedStat.size !== existingLatest.sizeBytes) {
          throw new Error('کپی ایمن نسخه پشتیبان قبلی پیش از جایگزینی ناموفق بود.');
        }
        const copiedCheck = computeFileSha256(prevTmpPath, fsImpl);
        if (copiedCheck.sizeBytes !== existingLatest.sizeBytes || copiedCheck.sha256 !== existingLatest.sha256) {
          throw new Error('راستی‌آزمایی کپی موقت نسخه پشتیبان قبلی پیش از جایگزینی ناموفق بود.');
        }
        fsImpl.renameSync(prevTmpPath, previousPath);
        previousRotated = true;
      } else if (existingLatest.exists && !existingLatest.valid) {
        previousRotationSkippedReason = existingLatest.reason || 'ساختار یا محتوای نسخه قبلی معتبر نیست.';
        cachedPrevInspection = inspectExistingBackupFile(previousPath, fsImpl);
        const prevStateNote = cachedPrevInspection.valid
          ? `existing valid ${BACKUP_PREVIOUS_NAME} preserved`
          : cachedPrevInspection.exists
            ? `existing ${BACKUP_PREVIOUS_NAME} is also invalid or unreadable: ${cachedPrevInspection.reason}`
            : `no ${BACKUP_PREVIOUS_NAME} exists`;
        tryAppendLogLine(
          dataRoot,
          'warn',
          `Skipped rotating ${BACKUP_LATEST_NAME} to ${BACKUP_PREVIOUS_NAME} (${prevStateNote}): ${previousRotationSkippedReason}`,
          fsImpl
        );
      }

      // 4. Promote verified Backup-Latest.zip.tmp -> Backup-Latest.zip (single-file rename)
      fsImpl.renameSync(tmpPath, latestPath);
      latestUpdated = true;

      const finalStat = fsImpl.statSync(latestPath);
      if (!finalStat || finalStat.size !== expectedLength) {
        throw new Error('تأیید نهایی اندازه فایل Backup-Latest.zip پس از جایگزینی ناموفق بود.');
      }

      const previousInspection = previousRotated
        ? { valid: true }
        : cachedPrevInspection || inspectExistingBackupFile(previousPath, fsImpl);
      const hasPrevious = Boolean(previousInspection.valid);

      const savedAt = new Date().toISOString();
      tryAppendLogLine(
        dataRoot,
        'info',
        `Verified rolling backup saved (${BACKUP_LATEST_NAME}: ${expectedLength} bytes, sha256=${diskCheck.sha256.slice(0, 12)}..., hasPrevious=${hasPrevious}, previousRotated=${previousRotated})`,
        fsImpl
      );

      const leftoverTempFiles = findLeftoverTempFiles(backupsDir, fsImpl);
      return {
        ok: true,
        latestPath,
        previousPath: hasPrevious ? previousPath : null,
        hasPrevious,
        previousRotated,
        latestUpdated,
        partialFailure: false,
        ...(previousRotationSkippedReason ? { previousRotationSkippedReason } : {}),
        ...(leftoverTempFiles.length > 0 ? { leftoverTempFiles } : {}),
        sizeBytes: expectedLength,
        sha256: diskCheck.sha256,
        savedAt,
      };
    } catch (err) {
      const leftoverTempFiles = [];
      try {
        if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath);
      } catch (cleanErr) {
        leftoverTempFiles.push(BACKUP_TMP_NAME);
        tryAppendLogLine(
          dataRoot,
          'warn',
          `Failed to clean up ${BACKUP_TMP_NAME}: ${cleanErr && cleanErr.message ? cleanErr.message : String(cleanErr)}`,
          fsImpl
        );
      }
      try {
        if (fsImpl.existsSync(prevTmpPath)) fsImpl.unlinkSync(prevTmpPath);
      } catch (cleanErr) {
        leftoverTempFiles.push(BACKUP_PREV_TMP_NAME);
        tryAppendLogLine(
          dataRoot,
          'warn',
          `Failed to clean up ${BACKUP_PREV_TMP_NAME}: ${cleanErr && cleanErr.message ? cleanErr.message : String(cleanErr)}`,
          fsImpl
        );
      }
      const message = err && err.message ? String(err.message) : 'خطا در ذخیره‌سازی پشتیبان دوتایی';
      const partialFailure = previousRotated || latestUpdated;
      if (latestUpdated) {
        tryAppendLogLine(
          dataRoot,
          'error',
          `Rolling backup post-rename verification failed: ${BACKUP_LATEST_NAME} WAS replaced on disk (previousRotated=${previousRotated}), but final verification failed (${message})`,
          fsImpl
        );
      } else if (previousRotated) {
        tryAppendLogLine(
          dataRoot,
          'error',
          `Rolling backup partial failure: ${BACKUP_PREVIOUS_NAME} was promoted to previous Latest, but ${BACKUP_LATEST_NAME} was NOT updated (${message})`,
          fsImpl
        );
      } else {
        tryAppendLogLine(
          dataRoot,
          'error',
          `Rolling backup failed before updating ${BACKUP_LATEST_NAME} or ${BACKUP_PREVIOUS_NAME}: ${message}`,
          fsImpl
        );
      }
      return {
        ok: false,
        error: message,
        partialFailure,
        previousRotated,
        latestUpdated,
        ...(previousRotationSkippedReason ? { previousRotationSkippedReason } : {}),
        ...(leftoverTempFiles.length > 0 ? { leftoverTempFiles } : {}),
      };
    } finally {
      busy = false;
    }
  }

  return {
    isBusy: () => busy,
    saveVerifiedBackup,
    getStatus: (dataRoot, fsImpl = defaultFsImpl, options = {}) =>
      getRollingBackupStatus(dataRoot, fsImpl, options),
  };
}

module.exports = {
  BACKUP_LATEST_NAME,
  BACKUP_PREVIOUS_NAME,
  BACKUP_TMP_NAME,
  DEFAULT_BACKUP_LIMITS,
  evaluateStartupStorageState,
  promptFirstRunStorageRoot,
  promptUnavailableSavedRoot,
  validateBackupArchive,
  validateZipBuffer,
  getRollingBackupStatus,
  createRollingBackupManager,
};
