import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import JSZip from 'jszip';

// Minimal polyfills for isolated Node End-to-End buildFullZipBackupBlob/restoreFullZipBackup test
if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map<string, string>();
  (globalThis as unknown as Record<string, unknown>).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, String(v));
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
    clear: () => mem.clear(),
  };
}
if (typeof globalThis.FileReader === 'undefined') {
  class NodeFileReader {
    result: string | ArrayBuffer | null = null;
    onloadend: (() => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;
    readAsDataURL(blob: Blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          const mime = blob.type || 'application/octet-stream';
          this.result = `data:${mime};base64,${b64}`;
          this.onloadend?.();
        })
        .catch((err) => this.onerror?.(err));
    }
  }
  (globalThis as unknown as Record<string, unknown>).FileReader = NodeFileReader;
}

const require = createRequire(import.meta.url);
const projectRoot = process.cwd();
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-fani-storage-backup-'));

const LOCKED_STORAGE_POLICY_SHA256 =
  '74527ed10ee170322563c7323ec06038237709af3f1844ffc270c4e088f9d0fb';

function sha256Hex(buf: Buffer | Uint8Array | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function makeValidBackupZip(label: string, payloadBytes = 'sample-attachment-bytes'): Promise<{
  blob: Blob;
  buffer: Buffer;
  sha256: string;
}> {
  const zip = new JSZip();
  zip.file(
    'backup-data.json',
    JSON.stringify({
      schemaVersion: 2,
      backupType: 'daftar-fani-full-backup',
      exportedAt: new Date().toISOString(),
      sourceDeviceId: 'dev-win-1',
      sourceDeviceName: label,
      data: {
        projects: [{ id: 'p1', title: label }],
      },
      attachments: [
        {
          id: 'att1',
          fileName: 'doc.pdf',
          zipEntry: 'att1_doc.pdf',
        },
      ],
    })
  );
  zip.folder('attachments')?.file('att1_doc.pdf', Buffer.from(`${label}-${payloadBytes}`, 'utf8'));
  const nodeBuf = await zip.generateAsync({ type: 'nodebuffer' });
  const blob = new Blob([new Uint8Array(nodeBuf)], { type: 'application/zip' });
  return {
    blob,
    buffer: nodeBuf,
    sha256: sha256Hex(nodeBuf),
  };
}

interface CustomZipEntrySpec {
  name: string;
  data: Buffer;
  method?: 0 | 8;
  localName?: string;
  localMethod?: number;
  localCrc?: number;
  localCompSize?: number;
  localUncompSize?: number;
  cdCrc?: number;
  cdCompSize?: number;
  cdUncompSize?: number;
  dataDescriptor?: 'none' | 'signed' | 'unsigned';
  localOffsetOverride?: number;
  corruptPayloadByteAt?: number;
}

function crc32Raw(buf: Buffer): number {
  const fn = (zlib as unknown as { crc32?: (b: Buffer) => number }).crc32;
  if (typeof fn === 'function') return fn(buf) >>> 0;
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildCustomZip(specs: CustomZipEntrySpec[]): {
  buffer: Buffer;
  localOffsets: number[];
  cdOffset: number;
} {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  const localOffsets: number[] = [];
  let offset = 0;

  for (const spec of specs) {
    const method = spec.method ?? 0;
    const rawCompressed = method === 8 ? zlib.deflateRawSync(spec.data) : Buffer.from(spec.data);
    const compressed = Buffer.from(rawCompressed);
    if (
      typeof spec.corruptPayloadByteAt === 'number' &&
      compressed.length > spec.corruptPayloadByteAt
    ) {
      compressed[spec.corruptPayloadByteAt] ^= 0xff;
    }
    const realCrc = crc32Raw(spec.data);
    const cdNameBuf = Buffer.from(spec.name, 'utf8');
    const localNameBuf = Buffer.from(spec.localName ?? spec.name, 'utf8');
    const ddMode = spec.dataDescriptor ?? 'none';
    const flags = ddMode !== 'none' ? 0x0008 : 0;

    const cdCrc = spec.cdCrc ?? realCrc;
    const cdCompSize = spec.cdCompSize ?? compressed.length;
    const cdUncompSize = spec.cdUncompSize ?? spec.data.length;

    const lCrc = spec.localCrc ?? (ddMode !== 'none' ? 0 : cdCrc);
    const lCompSize = spec.localCompSize ?? (ddMode !== 'none' ? 0 : cdCompSize);
    const lUncompSize = spec.localUncompSize ?? (ddMode !== 'none' ? 0 : cdUncompSize);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(spec.localMethod ?? method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(lCrc >>> 0, 14);
    localHeader.writeUInt32LE(lCompSize >>> 0, 18);
    localHeader.writeUInt32LE(lUncompSize >>> 0, 22);
    localHeader.writeUInt16LE(localNameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const actualLocalOffset = offset;
    localOffsets.push(actualLocalOffset);
    localParts.push(localHeader, localNameBuf, compressed);
    offset += localHeader.length + localNameBuf.length + compressed.length;

    if (ddMode === 'signed') {
      const dd = Buffer.alloc(16);
      dd.writeUInt32LE(0x08074b50, 0);
      dd.writeUInt32LE(cdCrc >>> 0, 4);
      dd.writeUInt32LE(cdCompSize >>> 0, 8);
      dd.writeUInt32LE(cdUncompSize >>> 0, 12);
      localParts.push(dd);
      offset += dd.length;
    } else if (ddMode === 'unsigned') {
      const dd = Buffer.alloc(12);
      dd.writeUInt32LE(cdCrc >>> 0, 0);
      dd.writeUInt32LE(cdCompSize >>> 0, 4);
      dd.writeUInt32LE(cdUncompSize >>> 0, 8);
      localParts.push(dd);
      offset += dd.length;
    }

    const cdHeader = Buffer.alloc(46);
    cdHeader.writeUInt32LE(0x02014b50, 0);
    cdHeader.writeUInt16LE(20, 4);
    cdHeader.writeUInt16LE(20, 6);
    cdHeader.writeUInt16LE(flags, 8);
    cdHeader.writeUInt16LE(method, 10);
    cdHeader.writeUInt16LE(0, 12);
    cdHeader.writeUInt16LE(0, 14);
    cdHeader.writeUInt32LE(cdCrc >>> 0, 16);
    cdHeader.writeUInt32LE(cdCompSize >>> 0, 20);
    cdHeader.writeUInt32LE(cdUncompSize >>> 0, 24);
    cdHeader.writeUInt16LE(cdNameBuf.length, 28);
    cdHeader.writeUInt16LE(0, 30);
    cdHeader.writeUInt16LE(0, 32);
    cdHeader.writeUInt16LE(0, 34);
    cdHeader.writeUInt16LE(0, 36);
    cdHeader.writeUInt32LE(0, 38);
    cdHeader.writeUInt32LE((spec.localOffsetOverride ?? actualLocalOffset) >>> 0, 42);
    cdParts.push(cdHeader, cdNameBuf);
  }

  const cdOffset = offset;
  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(specs.length, 8);
  eocd.writeUInt16LE(specs.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return {
    buffer: Buffer.concat([...localParts, cdBuf, eocd]),
    localOffsets,
    cdOffset,
  };
}

function makeManifestBuf(overrides: Record<string, unknown> = {}): Buffer {
  return Buffer.from(
    JSON.stringify({
      schemaVersion: 3,
      backupType: 'daftar-fani-full-backup',
      exportedAt: new Date().toISOString(),
      data: {
        projects: [{ id: 'p1', title: 'Test Project' }],
      },
      attachments: [],
      ...overrides,
    }),
    'utf8'
  );
}

async function runTests() {
  try {
    const desktopHelper = require(path.join(projectRoot, 'electron/desktopStorageAndBackup.cjs'));
    const storagePolicy = require(path.join(projectRoot, 'electron/storagePolicy.cjs'));
    const rollingBackupMod = await import('../src/utils/rollingBackup.ts');

    // =========================================================================
    // 0. Locked file integrity guard (electron/storagePolicy.cjs)
    // =========================================================================
    const actualPolicyHash = sha256Hex(
      fs.readFileSync(path.join(projectRoot, 'electron/storagePolicy.cjs'))
    );
    assert.equal(
      actualPolicyHash,
      LOCKED_STORAGE_POLICY_SHA256,
      'electron/storagePolicy.cjs is LOCKED and must never be modified!'
    );
    console.log('[1/7] Locked electron/storagePolicy.cjs integrity check passed.');

    // =========================================================================
    // 1. First-run ALWAYS prompts even when D:\ exists (never auto-selects D:\ silently)
    // =========================================================================
    const simDDrive = path.join(tmpBase, 'sim_drive_D_Daftar');
    const firstRunConfig = path.join(tmpBase, 'cfg1', 'storage-config.json');
    const fsWithD: typeof fs = {
      ...fs,
      existsSync: (p: fs.PathLike) => {
        const s = String(p).toUpperCase();
        if (s === 'D:\\' || s === 'D:') return true;
        if (s === 'D:\\DAFTAR-FANI-GOLZAR') return fs.existsSync(simDDrive);
        return fs.existsSync(p);
      },
    } as typeof fs;

    const firstEval = desktopHelper.evaluateStartupStorageState({
      configPath: firstRunConfig,
      defaultRoot: 'D:\\Daftar-Fani-Golzar',
      checkWindowsDrive: true,
      fsImpl: fsWithD,
    });
    assert.equal(firstEval.ok, false);
    assert.equal(firstEval.state, 'first-run');
    assert.equal(firstEval.requiresUserChoice, true);
    assert.equal(firstEval.recommendedDriveAvailable, true);
    assert.equal(fs.existsSync(firstRunConfig), false, 'First-run check must never silently write config');
    assert.equal(fs.existsSync(simDDrive), false, 'First-run check must never silently create D: folder');

    // =========================================================================
    // 2. Pick C:\ -> requires extra explicit confirmation -> writes config -> 2nd run skips prompt
    // =========================================================================
    const actualCFolder = path.join(tmpBase, 'real_c_target');
    const cConfigPath = path.join(tmpBase, 'cfg_c', 'storage-config.json');
    let msgBoxCallsC = 0;
    let cConfirmPrompts = 0;

    const cChosen = desktopHelper.promptFirstRunStorageRoot({
      configPath: cConfigPath,
      defaultRoot: 'D:\\Daftar-Fani-Golzar',
      checkWindowsDrive: true,
      fsImpl: {
        ...fs,
        existsSync: (p: fs.PathLike) => {
          const s = String(p);
          if (/^d:[\\/]?$/i.test(s)) return true;
          if (/^c:[\\/]?$/i.test(s)) return true;
          if (s === 'C:\\Daftar-Fani-Golzar-Test') return fs.existsSync(actualCFolder);
          return fs.existsSync(p);
        },
        mkdirSync: (p: fs.PathLike, opts?: fs.MakeDirectoryOptions) => {
          const mapped = String(p).replace(/^C:\\Daftar-Fani-Golzar-Test/i, actualCFolder);
          return fs.mkdirSync(mapped, opts);
        },
        writeFileSync: (p: fs.PathOrFileDescriptor, data: any, enc?: any) => {
          const mapped = typeof p === 'string'
            ? p.replace(/^C:\\Daftar-Fani-Golzar-Test/i, actualCFolder)
            : p;
          return fs.writeFileSync(mapped as any, data, enc);
        },
        readFileSync: (p: fs.PathOrFileDescriptor, enc?: any) => {
          const mapped = typeof p === 'string'
            ? p.replace(/^C:\\Daftar-Fani-Golzar-Test/i, actualCFolder)
            : p;
          return fs.readFileSync(mapped as any, enc);
        },
        unlinkSync: (p: fs.PathLike) => {
          const mapped = String(p).replace(/^C:\\Daftar-Fani-Golzar-Test/i, actualCFolder);
          return fs.unlinkSync(mapped);
        },
        appendFileSync: (p: fs.PathOrFileDescriptor, data: any, enc?: any) => {
          const mapped = typeof p === 'string'
            ? p.replace(/^C:\\Daftar-Fani-Golzar-Test/i, actualCFolder)
            : p;
          return fs.appendFileSync(mapped as any, data, enc);
        },
      },
      dialog: {
        showMessageBoxSync: (opts: any) => {
          msgBoxCallsC += 1;
          if (String(opts?.title || '').includes('تأیید مسیر روی درایو C')) {
            cConfirmPrompts += 1;
            // First time decline C: confirmation (1), second time confirm (0)
            return cConfirmPrompts === 1 ? 1 : 0;
          }
          // Choose "انتخاب پوشه دلخواه"
          return 0;
        },
        showOpenDialogSync: () => ['C:\\Daftar-Fani-Golzar-Test'],
        showErrorBox: (t: string, m: string) => {
          throw new Error(`Unexpected error box: ${t}: ${m}`);
        },
      },
    });
    assert.equal(cChosen, 'C:\\Daftar-Fani-Golzar-Test');
    assert.equal(cConfirmPrompts, 2, 'Choosing drive C: must require explicit confirmation');
    assert.ok(msgBoxCallsC >= 4);
    assert.equal(storagePolicy.readBootstrapConfig(cConfigPath)?.customDataRoot, 'C:\\Daftar-Fani-Golzar-Test');

    // =========================================================================
    // 3. Pick recommended D:\ (or custom writable path) -> 2nd run skips prompt cleanly
    // =========================================================================
    const chosenDReal = path.join(tmpBase, 'selected_D_root');
    const dConfigPath = path.join(tmpBase, 'cfg_d', 'storage-config.json');
    const pickedD = desktopHelper.promptFirstRunStorageRoot({
      configPath: dConfigPath,
      defaultRoot: chosenDReal,
      checkWindowsDrive: false,
      dialog: {
        showMessageBoxSync: () => 0, // "انتخاب پوشه دلخواه"
        showOpenDialogSync: () => [chosenDReal],
        showErrorBox: (t: string, m: string) => {
          throw new Error(`Unexpected error box: ${t}: ${m}`);
        },
      },
    });
    assert.equal(pickedD, chosenDReal);
    assert.equal(fs.existsSync(path.join(chosenDReal, 'Database')), true);
    assert.equal(fs.existsSync(path.join(chosenDReal, 'Backups')), true);

    // Second run evaluation: must NOT ask again!
    const secondRunEval = desktopHelper.evaluateStartupStorageState({
      configPath: dConfigPath,
      defaultRoot: chosenDReal,
      checkWindowsDrive: false,
    });
    assert.equal(secondRunEval.ok, true);
    assert.equal(secondRunEval.state, 'ready');
    assert.equal(secondRunEval.requiresUserChoice, false);
    assert.equal(secondRunEval.dataRoot, chosenDReal);
    console.log('[2/7] First-run folder selection (D: suggested not forced, C: extra confirmation, 2nd run skips prompt) passed.');

    // =========================================================================
    // 4. Cancel on first run creates ZERO DB/folders & quits main process before BrowserWindow
    // =========================================================================
    const cancelConfigPath = path.join(tmpBase, 'cfg_cancel', 'storage-config.json');
    const cancelledRoot = desktopHelper.promptFirstRunStorageRoot({
      configPath: cancelConfigPath,
      defaultRoot: path.join(tmpBase, 'never_created_D'),
      checkWindowsDrive: false,
      dialog: {
        showMessageBoxSync: (opts: any) => opts.cancelId, // Exit without creating DB
        showOpenDialogSync: () => {
          throw new Error('Open dialog must not be shown when user exits');
        },
        showErrorBox: () => {},
      },
    });
    assert.equal(cancelledRoot, null);
    assert.equal(fs.existsSync(cancelConfigPath), false);
    assert.equal(fs.existsSync(path.join(tmpBase, 'never_created_D')), false);

    // Also boot real electron/main.cjs with fresh appData and cancel first-run prompt
    const freshAppData = path.join(tmpBase, 'fresh-appdata-cancel');
    let mainBrowserOpened = false;
    let mainQuitCalled = false;
    let mainRelaunched = false;
    const readyFns: Array<() => void> = [];
    const Module = require('node:module');
    const origModuleLoad = Module._load;
    const mainCacheKey = require.resolve(path.join(projectRoot, 'electron/main.cjs'));
    delete require.cache[mainCacheKey];

    Module._load = function (request: string, parent: unknown, isMain: boolean) {
      if (request === 'electron') {
        return {
          app: {
            getPath: (name: string) => (name === 'appData' ? freshAppData : tmpBase),
            setPath: () => {},
            requestSingleInstanceLock: () => true,
            on: () => {},
            whenReady: () => Promise.resolve().then(() => readyFns.forEach((fn) => fn())),
            relaunch: () => {
              mainRelaunched = true;
            },
            exit: () => {},
            quit: () => {
              mainQuitCalled = true;
            },
          },
          BrowserWindow: class {
            constructor() {
              mainBrowserOpened = true;
            }
          },
          dialog: {
            showMessageBoxSync: (opts: any) => opts.cancelId,
            showOpenDialogSync: () => undefined,
            showErrorBox: () => {},
          },
          ipcMain: { handle: () => {} },
          net: { fetch: globalThis.fetch },
          protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
          shell: { openPath: async () => '', showItemInFolder: () => {}, openExternal: async () => {} },
        };
      }
      return origModuleLoad.call(this, request, parent, isMain);
    };

    try {
      require(mainCacheKey);
      await new Promise((r) => setTimeout(r, 30));
    } finally {
      Module._load = origModuleLoad;
      delete require.cache[mainCacheKey];
    }

    assert.equal(mainQuitCalled, true, 'Cancelling first-run storage dialog must call app.quit()');
    assert.equal(mainBrowserOpened, false, 'Cancelling first-run storage dialog must NEVER open BrowserWindow');
    assert.equal(mainRelaunched, false);
    assert.equal(
      fs.existsSync(path.join(freshAppData, 'Daftar-Fani-Golzar-Launcher', 'storage-config.json')),
      false
    );
    console.log('[3/7] First-run cancel cleanly exits with zero DB/folder creation passed.');

    // =========================================================================
    // 5. Previously chosen path later disconnected -> blocks cleanly, ZERO fallback to C:\
    // =========================================================================
    const disconnConfig = path.join(tmpBase, 'cfg_disconn', 'storage-config.json');
    storagePolicy.writeBootstrapConfig(disconnConfig, 'E:\\ExternalGolzar');
    const disconnEval = desktopHelper.evaluateStartupStorageState({
      configPath: disconnConfig,
      defaultRoot: 'D:\\Daftar-Fani-Golzar',
      checkWindowsDrive: true,
      fsImpl: {
        ...fs,
        existsSync: (p: fs.PathLike) => {
          if (String(p).toUpperCase().startsWith('E:')) return false;
          return fs.existsSync(p);
        },
      },
    });
    assert.equal(disconnEval.ok, false);
    assert.equal(disconnEval.state, 'unavailable');
    assert.equal(disconnEval.reason, 'DRIVE_UNAVAILABLE');
    assert.equal(disconnEval.attemptedPath, 'E:\\ExternalGolzar');

    const blockedUnavailable = desktopHelper.promptUnavailableSavedRoot({
      configPath: disconnConfig,
      defaultRoot: 'D:\\Daftar-Fani-Golzar',
      checkWindowsDrive: true,
      fsImpl: {
        ...fs,
        existsSync: (p: fs.PathLike) => {
          if (String(p).toUpperCase().startsWith('E:')) return false;
          return fs.existsSync(p);
        },
      },
      dialog: {
        showMessageBoxSync: (opts: any) => opts.cancelId,
        showOpenDialogSync: () => undefined,
        showErrorBox: () => {},
      },
    });
    assert.equal(blockedUnavailable, null);
    assert.equal(
      storagePolicy.readBootstrapConfig(disconnConfig)?.customDataRoot,
      'E:\\ExternalGolzar',
      'Unavailable drive must never overwrite saved path or migrate automatically to C:'
    );
    console.log('[4/7] Disconnected chosen folder blocks launch with zero C: fallback passed.');

    // =========================================================================
    // 6. Two-Generation Verified Rolling Backup (Latest + Previous, Corruption, Concurrency)
    // =========================================================================
    const backupTestRoot = path.join(tmpBase, 'rolling_backup_root');
    storagePolicy.ensureRequiredSubdirs(backupTestRoot);
    const manager = desktopHelper.createRollingBackupManager();

    const gen1 = await makeValidBackupZip('Generation-1', 'first-payload');
    const res1 = await manager.saveVerifiedBackup({
      dataRoot: backupTestRoot,
      base64Data: gen1.buffer.toString('base64'),
      expectedSha256: gen1.sha256,
      expectedSizeBytes: gen1.buffer.length,
    });
    assert.equal(res1.ok, true);
    assert.equal(res1.hasPrevious, false);
    assert.ok(fs.existsSync(path.join(backupTestRoot, 'Backups', 'Backup-Latest.zip')));
    assert.equal(fs.existsSync(path.join(backupTestRoot, 'Backups', 'Backup-Previous.zip')), false);
    assert.equal(fs.existsSync(path.join(backupTestRoot, 'Backups', 'Backup-Latest.zip.tmp')), false);
    assert.equal(
      sha256Hex(fs.readFileSync(path.join(backupTestRoot, 'Backups', 'Backup-Latest.zip'))),
      gen1.sha256
    );

    const gen2 = await makeValidBackupZip('Generation-2', 'second-payload-longer');
    const res2 = await manager.saveVerifiedBackup({
      dataRoot: backupTestRoot,
      base64Data: gen2.buffer.toString('base64'),
      expectedSha256: gen2.sha256,
      expectedSizeBytes: gen2.buffer.length,
    });
    assert.equal(res2.ok, true);
    assert.equal(res2.hasPrevious, true);
    const latestOnDisk = fs.readFileSync(path.join(backupTestRoot, 'Backups', 'Backup-Latest.zip'));
    const previousOnDisk = fs.readFileSync(path.join(backupTestRoot, 'Backups', 'Backup-Previous.zip'));
    assert.equal(sha256Hex(latestOnDisk), gen2.sha256, 'Backup-Latest.zip must equal Generation-2');
    assert.equal(sha256Hex(previousOnDisk), gen1.sha256, 'Backup-Previous.zip must preserve Generation-1');

    // Verify readable ZIP content of both generations
    const latestZipRead = await JSZip.loadAsync(latestOnDisk);
    const prevZipRead = await JSZip.loadAsync(previousOnDisk);
    assert.equal(
      JSON.parse((await latestZipRead.file('backup-data.json')?.async('string')) || '{}').sourceDeviceName,
      'Generation-2'
    );
    assert.equal(
      JSON.parse((await prevZipRead.file('backup-data.json')?.async('string')) || '{}').sourceDeviceName,
      'Generation-1'
    );

    // Attempt 3: corrupted ZIP / truncated buffer / mismatched SHA-256 -> must fail & preserve gen2 + gen1!
    const truncatedBuf = gen2.buffer.subarray(0, Math.floor(gen2.buffer.length / 2));
    const corruptRes = await manager.saveVerifiedBackup({
      dataRoot: backupTestRoot,
      base64Data: truncatedBuf.toString('base64'),
      expectedSha256: sha256Hex(truncatedBuf),
      expectedSizeBytes: truncatedBuf.length,
    });
    assert.equal(corruptRes.ok, false, 'Truncated ZIP must fail integrity verification');
    const wrongHashRes = await manager.saveVerifiedBackup({
      dataRoot: backupTestRoot,
      base64Data: gen2.buffer.toString('base64'),
      expectedSha256: '0'.repeat(64),
      expectedSizeBytes: gen2.buffer.length,
    });
    assert.equal(wrongHashRes.ok, false, 'Wrong SHA-256 must fail verification');
    assert.equal(
      sha256Hex(fs.readFileSync(path.join(backupTestRoot, 'Backups', 'Backup-Latest.zip'))),
      gen2.sha256,
      'Failed backup must keep Backup-Latest.zip healthy'
    );
    assert.equal(
      sha256Hex(fs.readFileSync(path.join(backupTestRoot, 'Backups', 'Backup-Previous.zip'))),
      gen1.sha256,
      'Failed backup must keep Backup-Previous.zip healthy'
    );
    assert.equal(fs.existsSync(path.join(backupTestRoot, 'Backups', 'Backup-Latest.zip.tmp')), false);
    console.log('[5/7] Two-generation rolling backup (Latest/Previous promotion & corruption preservation) passed.');

    // =========================================================================
    // 6b. Regression: Healthy Previous + Corrupt non-empty Latest MUST NEVER overwrite Previous!
    // =========================================================================
    const regRoot = path.join(tmpBase, 'regression_corrupt_latest');
    storagePolicy.ensureRequiredSubdirs(regRoot);
    const regManager = desktopHelper.createRollingBackupManager();

    const regHealthyPrev = await makeValidBackupZip('Reg-Healthy-Prev', 'precious-previous-data');
    const regInitialLatest = await makeValidBackupZip('Reg-Initial-Latest', 'will-be-corrupted');
    const regNewValid = await makeValidBackupZip('Reg-New-Valid', 'fresh-valid-backup');

    const regBackupsDir = path.join(regRoot, 'Backups');
    const regLatestPath = path.join(regBackupsDir, 'Backup-Latest.zip');
    const regPreviousPath = path.join(regBackupsDir, 'Backup-Previous.zip');
    const regTmpPath = path.join(regBackupsDir, 'Backup-Latest.zip.tmp');
    const regPrevTmpPath = path.join(regBackupsDir, 'Backup-Previous.zip.tmp');

    // Seed healthy Previous on disk
    fs.writeFileSync(regPreviousPath, regHealthyPrev.buffer);

    // Case 1: Latest is non-empty corrupt bytes WITH fake PK\x03\x04 start and PK\x05\x06 EOCD trailer
    const fakeCorruptLatest = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('corrupted-zip-body-non-empty-payload-1234567890', 'utf8'),
      Buffer.from([0x50, 0x4b, 0x05, 0x06]),
      Buffer.alloc(18, 0),
    ]);
    fs.writeFileSync(regLatestPath, fakeCorruptLatest);

    const regSave1 = await regManager.saveVerifiedBackup({
      dataRoot: regRoot,
      base64Data: regNewValid.buffer.toString('base64'),
      expectedSha256: regNewValid.sha256,
      expectedSizeBytes: regNewValid.buffer.length,
    });
    assert.equal(regSave1.ok, true, 'Saving valid new backup must succeed even when prior Latest was corrupt');
    assert.equal(regSave1.hasPrevious, true);
    assert.equal(
      sha256Hex(fs.readFileSync(regPreviousPath)),
      regHealthyPrev.sha256,
      'Healthy Backup-Previous.zip MUST keep exact original bytes when prior Latest was corrupt!'
    );
    const regSavedLatestZip = await JSZip.loadAsync(fs.readFileSync(regLatestPath));
    assert.equal(
      JSON.parse((await regSavedLatestZip.file('backup-data.json')?.async('string')) || '{}').sourceDeviceName,
      'Reg-New-Valid',
      'New Backup-Latest.zip must be readable and contain the new valid backup'
    );
    assert.equal(fs.existsSync(regTmpPath), false);
    assert.equal(fs.existsSync(regPrevTmpPath), false);

    // Verify log records why previous rotation was skipped
    const regLogPath = path.join(regRoot, 'Logs', 'app.log');
    const regLogBefore = fs.existsSync(regLogPath) ? fs.readFileSync(regLogPath, 'utf8') : '';
    assert.ok(
      regLogBefore.includes('Skipped rotating Backup-Latest.zip') &&
        regLogBefore.includes('Backup-Previous.zip'),
      'Log must record reason for skipping rotation of corrupt Backup-Latest.zip'
    );

    // Case 2: Latest is a valid ZIP structure missing backup-data.json or missing referenced attachment
    const zipMissingAttachment = new JSZip();
    zipMissingAttachment.file(
      'backup-data.json',
      JSON.stringify({
        schemaVersion: 3,
        backupType: 'daftar-fani-full-backup',
        data: { projects: [{ id: 'p_missing', title: 'Incomplete' }] },
        attachments: [{ id: 'att_m', fileName: 'missing.pdf', zipEntry: 'att_m_missing.pdf' }],
      })
    );
    const missingAttBuf = await zipMissingAttachment.generateAsync({ type: 'nodebuffer' });
    fs.writeFileSync(regLatestPath, missingAttBuf);
    fs.writeFileSync(regPreviousPath, regHealthyPrev.buffer);

    const regNewValid2 = await makeValidBackupZip('Reg-New-Valid-2', 'fresh-valid-backup-2');
    const regSave2 = await regManager.saveVerifiedBackup({
      dataRoot: regRoot,
      base64Data: regNewValid2.buffer.toString('base64'),
      expectedSha256: regNewValid2.sha256,
      expectedSizeBytes: regNewValid2.buffer.length,
    });
    assert.equal(regSave2.ok, true);
    assert.equal(
      sha256Hex(fs.readFileSync(regPreviousPath)),
      regHealthyPrev.sha256,
      'Backup-Latest.zip missing a referenced attachment must NOT overwrite healthy Backup-Previous.zip!'
    );
    assert.equal(sha256Hex(fs.readFileSync(regLatestPath)), regNewValid2.sha256);

    // Case 2b: Latest has valid ZIP headers/manifest/entries, except CRC-32 / compressed attachment payload is corrupted
    const crcCorruptBuf = Buffer.from(regNewValid2.buffer);
    const attMarkerIdx = crcCorruptBuf.indexOf(Buffer.from('attachments/att1_doc.pdf'));
    assert.ok(attMarkerIdx > 0);
    // Flip a byte inside the compressed payload right after the local header of attachments/att1_doc.pdf
    const flipIdx = attMarkerIdx + 30;
    crcCorruptBuf[flipIdx] = crcCorruptBuf[flipIdx] ^ 0xff;
    fs.writeFileSync(regLatestPath, crcCorruptBuf);
    fs.writeFileSync(regPreviousPath, regHealthyPrev.buffer);

    const regNewValid3 = await makeValidBackupZip('Reg-New-Valid-3', 'fresh-valid-backup-3');
    const regSave3 = await regManager.saveVerifiedBackup({
      dataRoot: regRoot,
      base64Data: regNewValid3.buffer.toString('base64'),
      expectedSha256: regNewValid3.sha256,
      expectedSizeBytes: regNewValid3.buffer.length,
    });
    assert.equal(regSave3.ok, true);
    assert.equal(
      sha256Hex(fs.readFileSync(regPreviousPath)),
      regHealthyPrev.sha256,
      'Corrupted entry payload/CRC in Backup-Latest.zip must NOT overwrite healthy Backup-Previous.zip!'
    );
    assert.equal(sha256Hex(fs.readFileSync(regLatestPath)), regNewValid3.sha256);

    // Case 2c: Existing Backup-Latest.zip is unreadable (EACCES on readFileSync) -> skip rotation, preserve Previous, save new Latest
    fs.writeFileSync(regLatestPath, regNewValid3.buffer);
    fs.writeFileSync(regPreviousPath, regHealthyPrev.buffer);
    const regNewValid4 = await makeValidBackupZip('Reg-New-Valid-4', 'fresh-valid-backup-4');
    const regSaveUnreadable = await regManager.saveVerifiedBackup({
      dataRoot: regRoot,
      base64Data: regNewValid4.buffer.toString('base64'),
      expectedSha256: regNewValid4.sha256,
      expectedSizeBytes: regNewValid4.buffer.length,
      fsImpl: {
        ...fs,
        readFileSync: (p: fs.PathOrFileDescriptor, enc?: any) => {
          if (String(p) === regLatestPath) {
            throw new Error('EACCES: permission denied reading Backup-Latest.zip');
          }
          return fs.readFileSync(p as any, enc);
        },
      },
    });
    assert.equal(regSaveUnreadable.ok, true);
    assert.equal(regSaveUnreadable.previousRotated, false);
    assert.ok(String(regSaveUnreadable.previousRotationSkippedReason || '').includes('EACCES'));
    assert.equal(
      sha256Hex(fs.readFileSync(regPreviousPath)),
      regHealthyPrev.sha256,
      'Unreadable Backup-Latest.zip must NOT overwrite healthy Backup-Previous.zip!'
    );
    assert.equal(sha256Hex(fs.readFileSync(regLatestPath)), regNewValid4.sha256);

    // Case 3: Incoming invalid ZIP (missing backup-data.json even with matching SHA-256) must be rejected & keep BOTH files untouched
    fs.writeFileSync(regLatestPath, regInitialLatest.buffer);
    fs.writeFileSync(regPreviousPath, regHealthyPrev.buffer);
    const badIncomingZip = new JSZip();
    badIncomingZip.file('unrelated.txt', 'not a backup manifest');
    const badIncomingBuf = await badIncomingZip.generateAsync({ type: 'nodebuffer' });
    const badIncomingRes = await regManager.saveVerifiedBackup({
      dataRoot: regRoot,
      base64Data: badIncomingBuf.toString('base64'),
      expectedSha256: sha256Hex(badIncomingBuf),
      expectedSizeBytes: badIncomingBuf.length,
    });
    assert.equal(badIncomingRes.ok, false, 'Incoming ZIP without backup-data.json manifest must be rejected');
    assert.equal(sha256Hex(fs.readFileSync(regLatestPath)), regInitialLatest.sha256);
    assert.equal(sha256Hex(fs.readFileSync(regPreviousPath)), regHealthyPrev.sha256);
    assert.equal(fs.existsSync(regTmpPath), false);
    assert.equal(fs.existsSync(regPrevTmpPath), false);

    // Case 4: fsImpl failure injection across write, copy, and rename stages (never lose the only healthy copy)
    const failRoot = path.join(tmpBase, 'failure_injection_root');
    storagePolicy.ensureRequiredSubdirs(failRoot);
    const failBackupsDir = path.join(failRoot, 'Backups');
    const failLatestPath = path.join(failBackupsDir, 'Backup-Latest.zip');
    const failPrevPath = path.join(failBackupsDir, 'Backup-Previous.zip');
    const failTmpPath = path.join(failBackupsDir, 'Backup-Latest.zip.tmp');
    const failPrevTmpPath = path.join(failBackupsDir, 'Backup-Previous.zip.tmp');
    const failManager = desktopHelper.createRollingBackupManager();

    const onlyHealthy = await makeValidBackupZip('Only-Healthy-Gen', 'only-healthy-bytes');
    const incomingGen = await makeValidBackupZip('Incoming-Gen', 'incoming-bytes');
    fs.writeFileSync(failLatestPath, onlyHealthy.buffer);

    // 4a. writeSync error while writing Backup-Latest.zip.tmp
    const failWriteRes = await failManager.saveVerifiedBackup({
      dataRoot: failRoot,
      base64Data: incomingGen.buffer.toString('base64'),
      expectedSha256: incomingGen.sha256,
      expectedSizeBytes: incomingGen.buffer.length,
      fsImpl: {
        ...fs,
        writeSync: (fd: number, buf: any, off: number, len: number, pos: number) => {
          throw new Error('Injected ENOSPC during tmp write');
        },
      },
    });
    assert.equal(failWriteRes.ok, false);
    assert.equal(failWriteRes.partialFailure, false);
    assert.equal(failWriteRes.previousRotated, false);
    assert.equal(failWriteRes.latestUpdated, false);
    assert.equal(sha256Hex(fs.readFileSync(failLatestPath)), onlyHealthy.sha256, 'Only healthy Latest must survive tmp write error');
    assert.equal(fs.existsSync(failTmpPath), false, 'Temp file must be cleaned after write error');

    // 4b. copyFileSync error while staging Backup-Latest.zip -> Backup-Previous.zip.tmp (when no Previous exists!)
    const failCopyRes = await failManager.saveVerifiedBackup({
      dataRoot: failRoot,
      base64Data: incomingGen.buffer.toString('base64'),
      expectedSha256: incomingGen.sha256,
      expectedSizeBytes: incomingGen.buffer.length,
      fsImpl: {
        ...fs,
        copyFileSync: () => {
          throw new Error('Injected EIO during copyFileSync');
        },
      },
    });
    assert.equal(failCopyRes.ok, false);
    assert.equal(failCopyRes.partialFailure, false);
    assert.equal(failCopyRes.previousRotated, false);
    assert.equal(failCopyRes.latestUpdated, false);
    assert.equal(sha256Hex(fs.readFileSync(failLatestPath)), onlyHealthy.sha256, 'Only healthy Latest must survive copyFileSync error');
    assert.equal(fs.existsSync(failTmpPath), false);
    assert.equal(fs.existsSync(failPrevTmpPath), false);

    // 4c. renameSync error on promoting Backup-Previous.zip.tmp -> Backup-Previous.zip
    const failRenamePrevRes = await failManager.saveVerifiedBackup({
      dataRoot: failRoot,
      base64Data: incomingGen.buffer.toString('base64'),
      expectedSha256: incomingGen.sha256,
      expectedSizeBytes: incomingGen.buffer.length,
      fsImpl: {
        ...fs,
        renameSync: (src: fs.PathLike, dst: fs.PathLike) => {
          if (String(dst) === failPrevPath) {
            throw new Error('Injected EPERM renaming Previous');
          }
          return fs.renameSync(src, dst);
        },
      },
    });
    assert.equal(failRenamePrevRes.ok, false);
    assert.equal(failRenamePrevRes.partialFailure, false);
    assert.equal(failRenamePrevRes.previousRotated, false);
    assert.equal(failRenamePrevRes.latestUpdated, false);
    assert.equal(sha256Hex(fs.readFileSync(failLatestPath)), onlyHealthy.sha256, 'Only healthy Latest must survive rename(Previous) error');
    assert.equal(fs.existsSync(failTmpPath), false);
    assert.equal(fs.existsSync(failPrevTmpPath), false);

    // 4d. renameSync error on promoting Backup-Latest.zip.tmp -> Backup-Latest.zip AFTER Previous rotated
    const failRenameLatestRes = await failManager.saveVerifiedBackup({
      dataRoot: failRoot,
      base64Data: incomingGen.buffer.toString('base64'),
      expectedSha256: incomingGen.sha256,
      expectedSizeBytes: incomingGen.buffer.length,
      fsImpl: {
        ...fs,
        renameSync: (src: fs.PathLike, dst: fs.PathLike) => {
          if (String(dst) === failLatestPath) {
            throw new Error('Injected EBUSY renaming Latest');
          }
          return fs.renameSync(src, dst);
        },
      },
    });
    assert.equal(failRenameLatestRes.ok, false);
    assert.equal(
      sha256Hex(fs.readFileSync(failPrevPath)),
      onlyHealthy.sha256,
      'Backup-Previous.zip must retain healthy previous Latest when final Latest rename fails'
    );
    assert.equal(
      sha256Hex(fs.readFileSync(failLatestPath)),
      onlyHealthy.sha256,
      'Backup-Latest.zip must also remain healthy when final Latest rename fails'
    );
    assert.equal(failRenameLatestRes.partialFailure, true);
    assert.equal(failRenameLatestRes.previousRotated, true);
    assert.equal(failRenameLatestRes.latestUpdated, false);
    assert.equal(fs.existsSync(failTmpPath), false);
    assert.equal(fs.existsSync(failPrevTmpPath), false);
    const failLog = fs.readFileSync(path.join(failRoot, 'Logs', 'app.log'), 'utf8');
    assert.ok(
      failLog.includes('Rolling backup partial failure') &&
        failLog.includes('Backup-Previous.zip') &&
        failLog.includes('Backup-Latest.zip'),
      'Partial failure log must truthfully describe both Previous promotion and Latest non-update'
    );
    console.log('[5b/7] Regression tests (corrupt-latest preservation, manifest/attachment validation, fsImpl failure injection) passed.');

    // =========================================================================
    // 6c. Stage 2 Hardening Tests (Memory/Zip-Bomb, LFH/CD, Overlap, Paths, Schema, writeSync=0, Post-rename stat, Logs, Diagnostics, E2E)
    // =========================================================================
    const manifestDef = makeManifestBuf();

    // (1) Real DEFLATE stream corruption (explicitly assert compression method === 8)
    const bigText = Buffer.from('DEFLATE-PAYLOAD-'.repeat(200), 'utf8');
    const validDeflateZip = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 8 },
      { name: 'attachments/big.txt', data: bigText, method: 8 },
    ]);
    assert.equal(validDeflateZip.buffer.readUInt16LE(validDeflateZip.cdOffset + 10), 8, 'Must use real DEFLATE (method 8)');
    assert.equal(desktopHelper.validateBackupArchive(validDeflateZip.buffer).ok, true);
    const corruptDeflateZip = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 8 },
      { name: 'attachments/big.txt', data: bigText, method: 8, corruptPayloadByteAt: 3 },
    ]);
    const corruptDeflateRes = desktopHelper.validateBackupArchive(corruptDeflateZip.buffer);
    assert.equal(corruptDeflateRes.ok, false, 'Real corrupted DEFLATE stream MUST be rejected');

    // (2) Zip-Bomb / memory cap (honest oversized header, lied header caught by maxOutputLength, cumulative & maxEntries)
    const hugeZeros = Buffer.alloc(65 * 1024 * 1024, 0);
    const bombDeflated = zlib.deflateRawSync(hugeZeros);
    assert.ok(bombDeflated.length < 256 * 1024, '65 MiB zero buffer should compress to tiny payload');
    // 2a. Honest uncompSize = 65 MiB -> blocked before inflate
    const honestBomb = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 8 },
      { name: 'attachments/bomb.bin', data: hugeZeros, method: 8 },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(honestBomb.buffer).ok, false, '65 MiB entry must exceed 64 MiB default single-entry cap');
    // 2b. Lied header (claims uncompSize = 16 bytes, real stream inflates past 64 MiB) -> blocked by maxOutputLength
    const liedBomb = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 8 },
      {
        name: 'attachments/lied.bin',
        data: hugeZeros,
        method: 8,
        localUncompSize: 16,
        cdUncompSize: 16,
      },
    ]);
    const liedBombRes = desktopHelper.validateBackupArchive(liedBomb.buffer);
    assert.equal(liedBombRes.ok, false, 'Lied-header Zip-Bomb MUST be stopped by inflateRawSync maxOutputLength');
    assert.ok(String(liedBombRes.error).includes('سقف مجاز') || String(liedBombRes.error).includes('حجم واقعی'));
    // 2c. Cumulative cap and maxEntries override
    const multiEntryZip = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 0 },
      { name: 'attachments/a.txt', data: Buffer.alloc(600, 65), method: 0 },
      { name: 'attachments/b.txt', data: Buffer.alloc(600, 66), method: 0 },
    ]);
    assert.equal(
      desktopHelper.validateBackupArchive(multiEntryZip.buffer, { limits: { maxTotalUncompressedBytes: 1000 } }).ok,
      false
    );
    assert.equal(
      desktopHelper.validateBackupArchive(multiEntryZip.buffer, { limits: { maxEntries: 2 } }).ok,
      false
    );

    // (3) Local Header filename != Central Directory filename
    const lfhNameMismatch = buildCustomZip([
      { name: 'backup-data.json', localName: 'Xackup-data.json', data: manifestDef, method: 0 },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(lfhNameMismatch.buffer).ok, false, 'Local/CD filename mismatch MUST be rejected');

    // (4) Local Header vs Central Directory mismatch: method, CRC, compSize, uncompSize
    const lfhMethodMismatch = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 0, localMethod: 8 },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(lfhMethodMismatch.buffer).ok, false);
    const lfhCrcMismatch = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 0, localCrc: 0xdeadbeef },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(lfhCrcMismatch.buffer).ok, false);
    const lfhCompMismatch = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 0, localCompSize: manifestDef.length + 1 },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(lfhCompMismatch.buffer).ok, false);
    const lfhUncompMismatch = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 0, localUncompSize: manifestDef.length + 1 },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(lfhUncompMismatch.buffer).ok, false);

    // (4b) Standard Data Descriptor compatibility (16-byte signed & 12-byte unsigned) MUST pass!
    const ddSigned = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 8, dataDescriptor: 'signed' },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(ddSigned.buffer).ok, true, 'Standard 16-byte signed Data Descriptor must remain valid');
    const ddUnsigned = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 8, dataDescriptor: 'unsigned' },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(ddUnsigned.buffer).ok, true, 'Standard 12-byte unsigned Data Descriptor must remain valid');

    // (5) Overlapping ZIP entry byte spans (second CD entry points to first entry's localHeaderOffset)
    const overlappingZip = buildCustomZip([
      { name: 'backup-data.json', data: manifestDef, method: 0 },
      { name: 'attachments/dup_span.txt', data: manifestDef, method: 0, localOffsetOverride: 0 },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(overlappingZip.buffer).ok, false, 'Overlapping byte spans MUST be rejected');

    // (6) Benign internal double dots MUST pass; traversal segments, separators, drive prefixes,
    // control chars/Null bytes, and NTFS trailing dot/space MUST be rejected
    for (const safeFile of ['report..v2.pdf', 'a..b.jpg', '12:30.pdf', 'invoice.pdf.exe']) {
      const safeZipEntry = `a1_${safeFile}`;
      const safeManifest = makeManifestBuf({
        attachments: [{ id: 'a1', fileName: safeFile, zipEntry: safeZipEntry }],
      });
      const safeZip = buildCustomZip([
        { name: 'backup-data.json', data: safeManifest, method: 0 },
        { name: `attachments/${safeZipEntry}`, data: Buffer.from('ok-double-dot'), method: 0 },
      ]);
      assert.equal(
        desktopHelper.validateBackupArchive(safeZip.buffer).ok,
        true,
        `Benign double-dot filename MUST be accepted: ${safeFile}`
      );
      // Also test bare filename as ZIP entry without prefix
      const bareZip = buildCustomZip([
        { name: 'backup-data.json', data: manifestDef, method: 0 },
        { name: `attachments/${safeFile}`, data: Buffer.from('ok-bare'), method: 0 },
      ]);
      assert.equal(
        desktopHelper.validateBackupArchive(bareZip.buffer).ok,
        true,
        `Benign double-dot ZIP entry MUST be accepted: ${safeFile}`
      );
    }

    for (const badPath of [
      'attachments/sub\\evil.pdf',
      'attachments/../evil.pdf',
      '../evil.pdf',
      'attachments/./evil.pdf',
      './evil.pdf',
      '..',
      '.',
      'attachments/..',
      'attachments/.',
      '/etc/passwd',
      'attachments//evil.pdf',
      'C:evil.pdf',
      'C:/evil.pdf',
      'attachments/a\0b.pdf',
      'attachments/a\nb.pdf',
      'attachments/a\x07b.pdf',
      'attachments/report.pdf.',
      'attachments/report.pdf ',
      'attachments/dir./a.pdf',
      'attachments/dir /a.pdf',
    ]) {
      const badZip = buildCustomZip([
        { name: 'backup-data.json', data: manifestDef, method: 0 },
        { name: badPath, data: Buffer.from('x'), method: 0 },
      ]);
      assert.equal(desktopHelper.validateBackupArchive(badZip.buffer).ok, false, `Unsafe ZIP entry path must be rejected: ${JSON.stringify(badPath)}`);
    }
    for (const badZipEntry of [
      'sub\\evil.pdf',
      '../evil.pdf',
      './evil.pdf',
      '..',
      '.',
      'a/b.pdf',
      'C:evil.pdf',
      'a\0b.pdf',
      'a\nb.pdf',
      'report.pdf.',
      'report..',
      'report.pdf ',
    ]) {
      const badAttManifest = makeManifestBuf({
        attachments: [{ id: 'a1', fileName: 'x.pdf', zipEntry: badZipEntry }],
      });
      const badAttZip = buildCustomZip([
        { name: 'backup-data.json', data: badAttManifest, method: 0 },
        { name: `attachments/${badZipEntry}`, data: Buffer.from('x'), method: 0 },
      ]);
      assert.equal(desktopHelper.validateBackupArchive(badAttZip.buffer).ok, false, `Unsafe attachment zipEntry must be rejected: ${JSON.stringify(badZipEntry)}`);
    }

    // (7) Duplicate attachments[].zipEntry (exact & case-insensitive) and duplicate attachments[].id
    const dupAttZipEntry = buildCustomZip([
      {
        name: 'backup-data.json',
        data: makeManifestBuf({
          attachments: [
            { id: 'a1', fileName: 'doc.pdf', zipEntry: 'a1_doc.pdf' },
            { id: 'a2', fileName: 'doc.pdf', zipEntry: 'a1_doc.pdf' },
          ],
        }),
      },
      { name: 'attachments/a1_doc.pdf', data: Buffer.from('pdf') },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(dupAttZipEntry.buffer).ok, false);
    const dupAttZipEntryCase = buildCustomZip([
      {
        name: 'backup-data.json',
        data: makeManifestBuf({
          attachments: [
            { id: 'a1', fileName: 'doc.pdf', zipEntry: 'a1_doc.pdf' },
            { id: 'a2', fileName: 'doc.pdf', zipEntry: 'A1_DOC.PDF' },
          ],
        }),
      },
      { name: 'attachments/a1_doc.pdf', data: Buffer.from('pdf') },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(dupAttZipEntryCase.buffer).ok, false);
    const dupAttId = buildCustomZip([
      {
        name: 'backup-data.json',
        data: makeManifestBuf({
          attachments: [
            { id: 'a1', fileName: 'doc1.pdf', zipEntry: 'a1_doc1.pdf' },
            { id: 'a1', fileName: 'doc2.pdf', zipEntry: 'a1_doc2.pdf' },
          ],
        }),
      },
      { name: 'attachments/a1_doc1.pdf', data: Buffer.from('1') },
      { name: 'attachments/a1_doc2.pdf', data: Buffer.from('2') },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(dupAttId.buffer).ok, false);

    // (8) Schema contract vs restoreFullZipBackup / replaceAllDataFromBackup / costControlLedgers / projectRelations + legacy compat
    const badManifestCases: Array<[string, Buffer]> = [
      ['project missing id', makeManifestBuf({ data: { projects: [{ title: 'No ID' }] } })],
      ['project blank id', makeManifestBuf({ data: { projects: [{ id: '   ', title: 'Blank ID' }] } })],
      [
        'attachment missing id',
        makeManifestBuf({ attachments: [{ fileName: 'doc.pdf', zipEntry: 'a1_doc.pdf' }] }),
      ],
      [
        'attachment missing fileName',
        makeManifestBuf({ attachments: [{ id: 'a1', zipEntry: 'a1_doc.pdf' }] }),
      ],
      [
        'costControlLedger missing projectId/id',
        makeManifestBuf({ data: { projects: [{ id: 'p1' }], costControlLedgers: [{ items: [] }] } }),
      ],
      [
        'costControlLedger non-array items',
        makeManifestBuf({ data: { projects: [{ id: 'p1' }], costControlLedgers: [{ projectId: 'p1', items: 'bad' }] } }),
      ],
      [
        'projectRelation missing targetProjectId',
        makeManifestBuf({
          data: {
            projects: [{ id: 'p1' }],
            projectRelations: [{ id: 'r1', sourceProjectId: 'p1' }],
          },
        }),
      ],
      [
        'projectRelation self-relation',
        makeManifestBuf({
          data: {
            projects: [{ id: 'p1' }],
            projectRelations: [{ id: 'r1', sourceProjectId: 'p1', targetProjectId: 'p1' }],
          },
        }),
      ],
    ];
    for (const [label, buf] of badManifestCases) {
      const z = buildCustomZip([
        { name: 'backup-data.json', data: buf, method: 0 },
        { name: 'attachments/a1_doc.pdf', data: Buffer.from('ok'), method: 0 },
      ]);
      assert.equal(desktopHelper.validateBackupArchive(z.buffer).ok, false, `Invalid manifest case MUST be rejected: ${label}`);
    }
    // Legacy v2 minimal backup (no optional arrays) MUST still pass
    const legacyV2 = buildCustomZip([
      {
        name: 'backup-data.json',
        data: Buffer.from(
          JSON.stringify({
            schemaVersion: 2,
            backupType: 'daftar-fani-full-backup',
            data: { projects: [{ id: 'legacy-p1', title: 'Legacy' }] },
          })
        ),
        method: 0,
      },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(legacyV2.buffer).ok, true, 'Legacy v2 backup without optional stores must remain valid');

    // (9) writeSync returning 0 or -1 MUST throw cleanly (NO infinite loop) & release busy lock
    const stage2Root = path.join(tmpBase, 'stage2_root');
    storagePolicy.ensureRequiredSubdirs(stage2Root);
    const s2Backups = path.join(stage2Root, 'Backups');
    const s2Latest = path.join(s2Backups, 'Backup-Latest.zip');
    const s2Prev = path.join(s2Backups, 'Backup-Previous.zip');
    const s2Tmp = path.join(s2Backups, 'Backup-Latest.zip.tmp');
    const s2Manager = desktopHelper.createRollingBackupManager();
    const s2Gen1 = await makeValidBackupZip('S2-Gen1', 'gen1-bytes');
    const s2Gen2 = await makeValidBackupZip('S2-Gen2', 'gen2-bytes');
    const s2Gen3 = await makeValidBackupZip('S2-Gen3', 'gen3-bytes');
    fs.writeFileSync(s2Latest, s2Gen1.buffer);

    for (const badReturn of [0, -1]) {
      const wsRes = await s2Manager.saveVerifiedBackup({
        dataRoot: stage2Root,
        base64Data: s2Gen2.buffer.toString('base64'),
        expectedSha256: s2Gen2.sha256,
        expectedSizeBytes: s2Gen2.buffer.length,
        fsImpl: {
          ...fs,
          writeSync: () => badReturn,
        },
      });
      assert.equal(wsRes.ok, false, `writeSync returning ${badReturn} must abort`);
      assert.equal(wsRes.partialFailure, false);
      assert.equal(wsRes.latestUpdated, false);
      assert.equal(s2Manager.isBusy(), false, 'Busy lock MUST be released after writeSync error');
      assert.equal(fs.existsSync(s2Tmp), false, 'Temp file MUST be removed after writeSync error');
      assert.equal(sha256Hex(fs.readFileSync(s2Latest)), s2Gen1.sha256);
    }

    // (10) Post-rename statSync failure -> latestUpdated MUST be true, partialFailure MUST be true, truthful log
    const postStatRes = await s2Manager.saveVerifiedBackup({
      dataRoot: stage2Root,
      base64Data: s2Gen2.buffer.toString('base64'),
      expectedSha256: s2Gen2.sha256,
      expectedSizeBytes: s2Gen2.buffer.length,
      fsImpl: {
        ...fs,
        statSync: (p: fs.PathLike) => {
          if (String(p) === s2Latest && fs.existsSync(s2Latest) && sha256Hex(fs.readFileSync(s2Latest)) === s2Gen2.sha256) {
            throw new Error('Injected EIO on post-rename statSync');
          }
          return fs.statSync(p);
        },
      },
    });
    assert.equal(postStatRes.ok, false);
    assert.equal(postStatRes.previousRotated, true);
    assert.equal(postStatRes.latestUpdated, true, 'After renameSync succeeds, latestUpdated MUST be true even if statSync fails');
    assert.equal(postStatRes.partialFailure, true);
    assert.equal(sha256Hex(fs.readFileSync(s2Latest)), s2Gen2.sha256);
    assert.equal(sha256Hex(fs.readFileSync(s2Prev)), s2Gen1.sha256);
    const s2LogAfterPostStat = fs.readFileSync(path.join(stage2Root, 'Logs', 'app.log'), 'utf8');
    assert.ok(
      s2LogAfterPostStat.includes('WAS replaced on disk') &&
        !s2LogAfterPostStat.includes('post-rename verification failed: Backup-Latest.zip was NOT updated'),
      'Log after post-rename statSync failure must truthfully state Latest WAS replaced'
    );

    // (11) Both Latest and Previous corrupt simultaneously + Corrupt Latest with NO Previous
    const bothCorruptRoot = path.join(tmpBase, 'both_corrupt_root');
    storagePolicy.ensureRequiredSubdirs(bothCorruptRoot);
    const bcLatest = path.join(bothCorruptRoot, 'Backups', 'Backup-Latest.zip');
    const bcPrev = path.join(bothCorruptRoot, 'Backups', 'Backup-Previous.zip');
    const bcLog = path.join(bothCorruptRoot, 'Logs', 'app.log');
    fs.writeFileSync(bcLatest, Buffer.from('corrupt-latest-not-a-zip'));
    fs.writeFileSync(bcPrev, Buffer.from('corrupt-previous-not-a-zip'));
    const bcRes = await s2Manager.saveVerifiedBackup({
      dataRoot: bothCorruptRoot,
      base64Data: s2Gen3.buffer.toString('base64'),
      expectedSha256: s2Gen3.sha256,
      expectedSizeBytes: s2Gen3.buffer.length,
    });
    assert.equal(bcRes.ok, true);
    assert.equal(bcRes.hasPrevious, false);
    assert.equal(bcRes.previousRotated, false);
    assert.equal(bcRes.latestUpdated, true);
    const bcLogText = fs.readFileSync(bcLog, 'utf8');
    assert.ok(
      bcLogText.includes('is also invalid or unreadable') &&
        !bcLogText.includes('existing valid Backup-Previous.zip preserved'),
      'When Previous is also corrupt, log MUST NOT claim valid Previous was preserved'
    );

    const noPrevRoot = path.join(tmpBase, 'corrupt_latest_no_prev_root');
    storagePolicy.ensureRequiredSubdirs(noPrevRoot);
    fs.writeFileSync(path.join(noPrevRoot, 'Backups', 'Backup-Latest.zip'), Buffer.from('corrupt-latest-only'));
    const noPrevRes = await s2Manager.saveVerifiedBackup({
      dataRoot: noPrevRoot,
      base64Data: s2Gen3.buffer.toString('base64'),
      expectedSha256: s2Gen3.sha256,
      expectedSizeBytes: s2Gen3.buffer.length,
    });
    assert.equal(noPrevRes.ok, true);
    assert.equal(noPrevRes.hasPrevious, false);
    assert.ok(fs.readFileSync(path.join(noPrevRoot, 'Logs', 'app.log'), 'utf8').includes('no Backup-Previous.zip exists'));

    // (12) 3-generation failure (Previous=gen1, Latest=gen2, incoming=gen3, final Latest rename fails -> healthy gen2 preserved)
    fs.writeFileSync(s2Prev, s2Gen1.buffer);
    fs.writeFileSync(s2Latest, s2Gen2.buffer);
    const gen3FailRes = await s2Manager.saveVerifiedBackup({
      dataRoot: stage2Root,
      base64Data: s2Gen3.buffer.toString('base64'),
      expectedSha256: s2Gen3.sha256,
      expectedSizeBytes: s2Gen3.buffer.length,
      fsImpl: {
        ...fs,
        renameSync: (src: fs.PathLike, dst: fs.PathLike) => {
          if (String(dst) === s2Latest) throw new Error('Injected EBUSY gen3');
          return fs.renameSync(src, dst);
        },
      },
    });
    assert.equal(gen3FailRes.ok, false);
    assert.equal(gen3FailRes.partialFailure, true);
    assert.equal(gen3FailRes.previousRotated, true);
    assert.equal(gen3FailRes.latestUpdated, false);
    assert.equal(sha256Hex(fs.readFileSync(s2Latest)), s2Gen2.sha256);
    assert.equal(sha256Hex(fs.readFileSync(s2Prev)), s2Gen2.sha256);

    // Also verify getRollingBackupStatus fast mode vs verifyIntegrity mode
    const statusFast = desktopHelper.getRollingBackupStatus(bothCorruptRoot);
    assert.equal(statusFast.latest.sizeBytes, s2Gen3.buffer.length);
    assert.equal(statusFast.latest.valid, undefined, 'Default status must keep lightweight API without decompressing');
    assert.ok(statusFast.previous !== null, 'Fast mode only checks existence & size');
    const statusVerified = desktopHelper.getRollingBackupStatus(bothCorruptRoot, fs, { verifyIntegrity: true });
    assert.equal(statusVerified.latest.valid, true);
    assert.equal(statusVerified.latest.sha256, s2Gen3.sha256);
    assert.equal(statusVerified.previous.valid, false, 'verifyIntegrity mode must detect corrupt non-empty Previous');

    // (13) Diagnostic field propagation from Electron manager -> rollingBackup.ts (both ok:true & ok:false)
    rollingBackupMod.resetRollingBackupLockForTests();
    const diagOkRes = await rollingBackupMod.runVerifiedRollingBackup(
      { deviceId: 'd1', deviceName: 'PC1', reason: 'manual' },
      {
        detectPlatform: () => 'electron',
        buildBlob: async () => ({ blob: s2Gen3.blob, filename: 'b.zip' }),
        saveDesktopRollingBackup: async () => ({
          ok: true,
          latestPath: s2Latest,
          previousPath: s2Prev,
          hasPrevious: true,
          previousRotated: false,
          latestUpdated: true,
          partialFailure: false,
          previousRotationSkippedReason: 'corrupt previous latest',
          sizeBytes: s2Gen3.buffer.length,
          sha256: s2Gen3.sha256,
        }),
        recordBackupTimestamp: async () => {},
      }
    );
    assert.equal(diagOkRes.ok, true);
    assert.equal(diagOkRes.previousRotated, false);
    assert.equal(diagOkRes.latestUpdated, true);
    assert.equal(diagOkRes.partialFailure, false);
    assert.equal(diagOkRes.previousRotationSkippedReason, 'corrupt previous latest');

    const diagFailRes = await rollingBackupMod.runVerifiedRollingBackup(
      { deviceId: 'd1', deviceName: 'PC1', reason: 'exit' },
      {
        detectPlatform: () => 'electron',
        buildBlob: async () => ({ blob: s2Gen3.blob, filename: 'b.zip' }),
        saveDesktopRollingBackup: async () => ({
          ok: false,
          previousRotated: true,
          latestUpdated: false,
          partialFailure: true,
          previousRotationSkippedReason: 'skipped note',
          error: 'EBUSY',
        }),
        recordBackupTimestamp: async () => {},
      }
    );
    assert.equal(diagFailRes.ok, false);
    assert.equal(diagFailRes.previousRotated, true);
    assert.equal(diagFailRes.latestUpdated, false);
    assert.equal(diagFailRes.partialFailure, true);
    assert.equal(diagFailRes.previousRotationSkippedReason, 'skipped note');

    // (14) End-to-End with real buildFullZipBackupBlob -> saveVerifiedBackup -> restoreFullZipBackup (isolated fake-indexeddb)
    const dbMod = await import('../src/db/database.ts');
    const ccMod = await import('../src/modules/project-cost-control/storage.ts');
    const backupSyncMod = await import('../src/utils/backupSync.ts');
    await dbMod.resetDatabaseConnectionForTest();
    ccMod.resetCostControlStorageHandle();
    const e2eDb = await dbMod.getDB();
    await e2eDb.put('projects', {
      id: 'e2e_proj_1',
      code: 'E2E-1405-01',
      title: 'پروژه آزمایشی پشتیبان‌گیری',
      status: 'در حال اجرا',
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
      updatedByDevice: 'dev-e2e',
    } as any);
    await e2eDb.put('projects', {
      id: 'e2e_proj_2',
      code: 'E2E-1405-02',
      title: 'پروژه مرتبط آزمایشی',
      status: 'در حال اجرا',
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
      updatedByDevice: 'dev-e2e',
    } as any);
    const e2eAttBytes = Buffer.from('E2E-ATTACHMENT-CONTENT-123456', 'utf8');
    await e2eDb.put('attachments', {
      id: 'e2e_att_1',
      fileName: 'report.pdf',
      mimeType: 'application/pdf',
      size: e2eAttBytes.length,
      data: new Blob([e2eAttBytes], { type: 'application/pdf' }),
      projectId: 'e2e_proj_1',
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
      updatedByDevice: 'dev-e2e',
    } as any);
    await ccMod.importAllCostControlLedgers(
      [
        {
          id: 'e2e_proj_1',
          projectId: 'e2e_proj_1',
          schemaVersion: 2,
          items: [
            {
              id: 'e2e_item_1',
              projectId: 'e2e_proj_1',
              code: 'CC-01',
              title: 'آیتم آزمایشی کنترل هزینه',
              category: 'ابنیه',
              unit: 'مترمربع',
              estimatedQty: 10,
              estimatedUnitPrice: 100000,
              createdAt: '2026-12-28T10:00:00.000Z',
              updatedAt: '2026-12-28T10:00:00.000Z',
            },
          ],
          workOrders: [],
          executionReports: [],
          reviewDossiers: [],
          stageControls: [],
          entityLinks: [],
          supervisorApprovals: [],
          projectStatements: [],
          updatedAt: '2026-12-28T10:00:00.000Z',
        } as any,
      ],
      'replace'
    );
    await ccMod.importAllProjectRelations(
      [
        {
          id: 'e2e_rel_1',
          sourceProjectId: 'e2e_proj_1',
          targetProjectId: 'e2e_proj_2',
          relationType: 'مکمل',
          description: 'تست ارتباط',
          registeredDate: '2026-12-28',
          updatedAt: '2026-12-28T10:00:00.000Z',
        } as any,
      ],
      'replace'
    );
    const { blob: e2eBlob } = await backupSyncMod.buildFullZipBackupBlob('dev-e2e', 'Test-PC');
    const e2eBuf = Buffer.from(await e2eBlob.arrayBuffer());
    const e2eSha = sha256Hex(e2eBuf);
    const e2eRoot = path.join(tmpBase, 'e2e_backup_root');
    storagePolicy.ensureRequiredSubdirs(e2eRoot);
    const e2eSaveRes = await s2Manager.saveVerifiedBackup({
      dataRoot: e2eRoot,
      base64Data: e2eBuf.toString('base64'),
      expectedSha256: e2eSha,
      expectedSizeBytes: e2eBuf.length,
    });
    assert.equal(e2eSaveRes.ok, true, `Real buildFullZipBackupBlob archive must pass hardened validator: ${e2eSaveRes.error}`);
    // Clear DBs completely and restore from disk Backup-Latest.zip
    await e2eDb.clear('projects');
    await e2eDb.clear('attachments');
    await ccMod.importAllCostControlLedgers([], 'replace');
    await ccMod.importAllProjectRelations([], 'replace');
    const savedDiskBytes = fs.readFileSync(path.join(e2eRoot, 'Backups', 'Backup-Latest.zip'));
    const diskFile = new File([savedDiskBytes], 'Backup-Latest.zip', { type: 'application/zip' });
    const restored = await backupSyncMod.restoreFullZipBackup(diskFile, 'dev-e2e-restored');
    assert.equal(restored.restoredCounts.projects, 2);
    assert.equal(restored.restoredCounts.attachments, 1);
    assert.equal(restored.restoredCounts.costControlLedgers, 1);
    assert.equal(restored.restoredCounts.projectRelations, 1);
    const restoredLedger = await ccMod.loadProjectCostControlLedger('e2e_proj_1');
    assert.equal(restoredLedger.items.length, 1);
    assert.equal(restoredLedger.items[0].id, 'e2e_item_1');
    const restoredAtt = await e2eDb.get('attachments', 'e2e_att_1');
    assert.ok(restoredAtt, 'Restored attachment must exist');
    assert.equal(
      Buffer.from(await restoredAtt.data.arrayBuffer()).toString('utf8'),
      'E2E-ATTACHMENT-CONTENT-123456'
    );
    await dbMod.resetDatabaseConnectionForTest();
    ccMod.resetCostControlStorageHandle();
    console.log('[5c/7] Stage 2 hardening tests (DEFLATE corruption, Zip-Bomb caps, LFH/CD, Data Descriptor, overlap, paths, duplicates, schema, writeSync=0, post-rename stat, logs, diagnostics, E2E) passed.');

    // =========================================================================
    // [5d/7] Attachment Filename Guard (NTFS-safe), Leftover Temp Files & E2E
    // =========================================================================
    const filenameGuard = require(path.join(projectRoot, 'electron', 'attachmentFilenameGuard.cjs'));

    // 7A. Normal names & Persian names preserved verbatim
    for (const keepExact of [
      'att_1_report.pdf',
      'report..v2.pdf',
      'a..b.jpg',
      'invoice.pdf.exe',
      'گزارش_فنی..v2.pdf',
    ]) {
      const res = filenameGuard.sanitizeWindowsSafeFilename(keepExact);
      assert.equal(res.safeName, keepExact, `Valid filename must remain unchanged: ${keepExact}`);
      assert.equal(res.changed, false);
    }

    // 7B. Mid-string colon (ADS), control chars, Null bytes, forbidden Windows chars
    const colonRes = filenameGuard.sanitizeWindowsSafeFilename('report.pdf:stream');
    assert.equal(colonRes.safeName.includes(':'), false, 'Colon MUST be removed on disk filename');
    assert.equal(colonRes.safeName, 'report.pdf_stream');
    assert.equal(colonRes.changed, true);

    const timeColonRes = filenameGuard.sanitizeWindowsSafeFilename('12:30.pdf');
    assert.equal(timeColonRes.safeName, '12_30.pdf');

    const ctrlRes = filenameGuard.sanitizeWindowsSafeFilename('bad\x00name\x07.pdf');
    assert.equal(/[\x00-\x1f]/.test(ctrlRes.safeName), false);

    // 7C. Windows reserved device names (with and without extension, plus trailing space before dot)
    for (const reserved of [
      'CON',
      'PRN',
      'AUX',
      'NUL',
      'COM1',
      'COM9',
      'LPT1',
      'LPT9',
      'CON.pdf',
      'NUL.txt',
      'AUX.jpg',
      'con .txt',
      'LPT9.doc.pdf',
    ]) {
      assert.equal(filenameGuard.isWindowsReservedName(reserved), true, `Must detect reserved name: ${reserved}`);
      const guarded = filenameGuard.sanitizeWindowsSafeFilename(reserved);
      assert.equal(filenameGuard.isWindowsReservedName(guarded.safeName), false, `Guarded name must NOT be reserved: ${guarded.safeName}`);
      assert.equal(guarded.safeName.startsWith('_'), true);
      assert.equal(guarded.changed, true);
    }
    assert.equal(filenameGuard.isWindowsReservedName('CONSOLE.pdf'), false);
    assert.equal(filenameGuard.isWindowsReservedName('A1_CON.pdf'), false);

    // 7D. Trailing dot and trailing space stripping + collision protection
    const trailDot = filenameGuard.sanitizeWindowsSafeFilename('report.pdf.');
    const trailSpace = filenameGuard.sanitizeWindowsSafeFilename('report.pdf ');
    assert.equal(trailDot.safeName, 'report.pdf');
    assert.equal(trailSpace.safeName, 'report.pdf');
    assert.equal(filenameGuard.sanitizeWindowsSafeFilename('...   ', { fallbackPrefix: 'att' }).safeName.startsWith('att-'), true);

    const trailDir = path.join(tmpBase, 'ntfs_trailing_collision');
    fs.mkdirSync(trailDir, { recursive: true });
    const basePdfBuf = Buffer.from('ORIGINAL-REPORT-PDF');
    const dotPdfBuf = Buffer.from('TRAILING-DOT-REPORT-PDF');
    const t1 = filenameGuard.resolveCollisionSafeAttachmentTarget(trailDir, 'report.pdf', basePdfBuf, fs, {
      attachmentId: 'id_base',
    });
    fs.writeFileSync(t1.targetPath, basePdfBuf);
    const t2 = filenameGuard.resolveCollisionSafeAttachmentTarget(trailDir, 'report.pdf.', dotPdfBuf, fs, {
      attachmentId: 'id_dot',
    });
    assert.equal(t2.collision, true, 'Trailing dot collapsing onto existing different report.pdf MUST trigger collision resolution');
    assert.notEqual(t2.targetPath.toLowerCase(), t1.targetPath.toLowerCase());
    fs.writeFileSync(t2.targetPath, dotPdfBuf);
    assert.equal(fs.readFileSync(t1.targetPath, 'utf8'), 'ORIGINAL-REPORT-PDF');
    assert.equal(fs.readFileSync(t2.targetPath, 'utf8'), 'TRAILING-DOT-REPORT-PDF');

    // 7E. Case-insensitive ID collision: id="A1" vs id="a1" (both orders) + idempotent re-sync
    for (const order of [
      [
        { id: 'A1', bytes: Buffer.from('CONTENT-UPPER-A1') },
        { id: 'a1', bytes: Buffer.from('CONTENT-LOWER-a1') },
      ],
      [
        { id: 'a1', bytes: Buffer.from('CONTENT-LOWER-a1') },
        { id: 'A1', bytes: Buffer.from('CONTENT-UPPER-A1') },
      ],
    ]) {
      const caseDir = path.join(tmpBase, `ntfs_case_${order[0].id}_${order[1].id}`);
      fs.mkdirSync(caseDir, { recursive: true });
      const first = filenameGuard.resolveCollisionSafeAttachmentTarget(
        caseDir,
        `${order[0].id}_report.pdf`,
        order[0].bytes,
        fs,
        { attachmentId: order[0].id }
      );
      assert.equal(first.collision, false);
      fs.writeFileSync(first.targetPath, order[0].bytes);

      const second = filenameGuard.resolveCollisionSafeAttachmentTarget(
        caseDir,
        `${order[1].id}_report.pdf`,
        order[1].bytes,
        fs,
        { attachmentId: order[1].id }
      );
      assert.equal(second.collision, true, 'Case-insensitive NTFS collision between A1 and a1 MUST be detected');
      assert.equal(second.collisionReason, 'case-insensitive-name-collision');
      assert.notEqual(second.fileName.toLowerCase(), first.fileName.toLowerCase());
      fs.writeFileSync(second.targetPath, order[1].bytes);

      // Verify both independent files survive with untouched content
      assert.equal(fs.readFileSync(first.targetPath, 'utf8'), order[0].bytes.toString('utf8'));
      assert.equal(fs.readFileSync(second.targetPath, 'utf8'), order[1].bytes.toString('utf8'));

      // Idempotent re-sync MUST skip overwriting both
      const resyncFirst = filenameGuard.resolveCollisionSafeAttachmentTarget(
        caseDir,
        `${order[0].id}_report.pdf`,
        order[0].bytes,
        fs,
        { attachmentId: order[0].id }
      );
      assert.equal(resyncFirst.reusedExisting, true);
      assert.equal(resyncFirst.skippedOverwrite, true);
      assert.equal(resyncFirst.targetPath, first.targetPath);

      const resyncSecond = filenameGuard.resolveCollisionSafeAttachmentTarget(
        caseDir,
        `${order[1].id}_report.pdf`,
        order[1].bytes,
        fs,
        { attachmentId: order[1].id }
      );
      assert.equal(resyncSecond.reusedExisting, true);
      assert.equal(resyncSecond.skippedOverwrite, true);
      assert.equal(resyncSecond.targetPath, second.targetPath);
    }

    // 7F. Remaining rolling backup edge scenarios: both corrupt, zero-byte latest, prev-rename failure, cleanup failure (leftoverTempFiles)
    const s5dBothCorruptRoot = path.join(tmpBase, 'both_corrupt_root_5d');
    storagePolicy.ensureRequiredSubdirs(s5dBothCorruptRoot);
    fs.writeFileSync(path.join(s5dBothCorruptRoot, 'Backups', 'Backup-Latest.zip'), Buffer.from('CORRUPT-L'));
    fs.writeFileSync(path.join(s5dBothCorruptRoot, 'Backups', 'Backup-Previous.zip'), Buffer.from('CORRUPT-P'));
    const goodRecovery = await makeValidBackupZip('Good-After-Both-Corrupt', 'rec-1');
    const bothCorruptRes = await s2Manager.saveVerifiedBackup({
      dataRoot: s5dBothCorruptRoot,
      base64Data: goodRecovery.buffer.toString('base64'),
      expectedSha256: goodRecovery.sha256,
      expectedSizeBytes: goodRecovery.buffer.length,
    });
    assert.equal(bothCorruptRes.ok, true);
    assert.equal(bothCorruptRes.latestUpdated, true);
    assert.equal(bothCorruptRes.previousRotated, false);
    assert.equal(bothCorruptRes.hasPrevious, false);
    assert.ok(bothCorruptRes.previousRotationSkippedReason);

    const zeroLatestRoot = path.join(tmpBase, 'zero_latest_root');
    storagePolicy.ensureRequiredSubdirs(zeroLatestRoot);
    const healthyPrev = await makeValidBackupZip('Healthy-Prev', 'hp-1');
    fs.writeFileSync(path.join(zeroLatestRoot, 'Backups', 'Backup-Previous.zip'), healthyPrev.buffer);
    fs.writeFileSync(path.join(zeroLatestRoot, 'Backups', 'Backup-Latest.zip'), Buffer.alloc(0));
    const zeroLatestRes = await s2Manager.saveVerifiedBackup({
      dataRoot: zeroLatestRoot,
      base64Data: goodRecovery.buffer.toString('base64'),
      expectedSha256: goodRecovery.sha256,
      expectedSizeBytes: goodRecovery.buffer.length,
    });
    assert.equal(zeroLatestRes.ok, true);
    assert.equal(zeroLatestRes.previousRotated, false);
    assert.equal(zeroLatestRes.hasPrevious, true);
    assert.equal(
      sha256Hex(fs.readFileSync(path.join(zeroLatestRoot, 'Backups', 'Backup-Previous.zip'))),
      healthyPrev.sha256,
      'Healthy Previous MUST be preserved when Latest is zero-byte'
    );

    // prevTmp -> Previous rename failure leaves both Latest and Previous intact
    const prevRenameFailRoot = path.join(tmpBase, 'prev_rename_fail_root');
    storagePolicy.ensureRequiredSubdirs(prevRenameFailRoot);
    fs.writeFileSync(path.join(prevRenameFailRoot, 'Backups', 'Backup-Previous.zip'), healthyPrev.buffer);
    fs.writeFileSync(path.join(prevRenameFailRoot, 'Backups', 'Backup-Latest.zip'), goodRecovery.buffer);
    const failPrevRenameFs = {
      ...fs,
      renameSync: (src: string, dest: string) => {
        if (src.endsWith('Backup-Previous.zip.tmp')) {
          throw new Error('SIMULATED_PREV_RENAME_EPERM');
        }
        return fs.renameSync(src, dest);
      },
    };
    const nextGen = await makeValidBackupZip('Next-Gen-Rename-Fail', 'ng-1');
    const prevRenameFailRes = await s2Manager.saveVerifiedBackup({
      dataRoot: prevRenameFailRoot,
      base64Data: nextGen.buffer.toString('base64'),
      expectedSha256: nextGen.sha256,
      expectedSizeBytes: nextGen.buffer.length,
      fsImpl: failPrevRenameFs,
    });
    assert.equal(prevRenameFailRes.ok, false);
    assert.equal(prevRenameFailRes.previousRotated, false);
    assert.equal(prevRenameFailRes.latestUpdated, false);
    assert.equal(prevRenameFailRes.partialFailure, false);
    assert.equal(
      sha256Hex(fs.readFileSync(path.join(prevRenameFailRoot, 'Backups', 'Backup-Latest.zip'))),
      goodRecovery.sha256
    );
    assert.equal(
      sha256Hex(fs.readFileSync(path.join(prevRenameFailRoot, 'Backups', 'Backup-Previous.zip'))),
      healthyPrev.sha256
    );

    // Cleanup failure must surface leftoverTempFiles in BOTH saveVerifiedBackup and getRollingBackupStatus
    const cleanupFailRoot = path.join(tmpBase, 'cleanup_fail_root');
    storagePolicy.ensureRequiredSubdirs(cleanupFailRoot);
    fs.writeFileSync(path.join(cleanupFailRoot, 'Backups', 'Backup-Latest.zip'), goodRecovery.buffer);
    const cleanupFailFs = {
      ...fs,
      renameSync: (src: string, dest: string) => {
        if (src.endsWith('Backup-Latest.zip.tmp')) {
          throw new Error('SIMULATED_LATEST_RENAME_FAIL');
        }
        return fs.renameSync(src, dest);
      },
      unlinkSync: (target: string) => {
        if (target.endsWith('Backup-Latest.zip.tmp')) {
          throw new Error('SIMULATED_UNLINK_EBUSY');
        }
        return fs.unlinkSync(target);
      },
    };
    const cleanupFailRes = await s2Manager.saveVerifiedBackup({
      dataRoot: cleanupFailRoot,
      base64Data: nextGen.buffer.toString('base64'),
      expectedSha256: nextGen.sha256,
      expectedSizeBytes: nextGen.buffer.length,
      fsImpl: cleanupFailFs,
    });
    assert.equal(cleanupFailRes.ok, false);
    assert.equal(cleanupFailRes.previousRotated, true);
    assert.equal(cleanupFailRes.latestUpdated, false);
    assert.equal(cleanupFailRes.partialFailure, true);
    assert.deepEqual(cleanupFailRes.leftoverTempFiles, ['Backup-Latest.zip.tmp']);
    const statusWithLeftover = desktopHelper.getRollingBackupStatus(cleanupFailRoot);
    assert.deepEqual(statusWithLeftover.leftoverTempFiles, ['Backup-Latest.zip.tmp']);

    // 7G. Full E2E Restore:
    // (1) Real buildFullZipBackupBlob with report..v2.pdf, 12:30.pdf, CON.pdf, invoice.pdf.exe
    await dbMod.resetDatabaseConnectionForTest();
    ccMod.resetCostControlStorageHandle();
    const e2e2Db = await dbMod.getDB();
    await e2e2Db.clear('projects');
    await e2e2Db.clear('attachments');
    await e2e2Db.put('projects', {
      id: 'ntfs_proj_1',
      code: 'NTFS-1405-01',
      title: 'پروژه تست پیوست و نام فایل',
      status: 'در حال اجرا',
      createdAt: '2026-12-28T11:00:00.000Z',
      updatedAt: '2026-12-28T11:00:00.000Z',
      updatedByDevice: 'dev-ntfs',
    } as any);
    const e2e2RealAttachments = [
      { id: 'att_dd', fileName: 'report..v2.pdf', content: 'CONTENT-DOUBLE-DOT' },
      { id: 'att_colon', fileName: '12:30.pdf', content: 'CONTENT-COLON' },
      { id: 'att_reserved', fileName: 'CON.pdf', content: 'CONTENT-CON' },
      { id: 'att_double', fileName: 'invoice.pdf.exe', content: 'CONTENT-DOUBLE' },
    ];
    for (const item of e2e2RealAttachments) {
      const b = Buffer.from(item.content, 'utf8');
      await e2e2Db.put('attachments', {
        id: item.id,
        fileName: item.fileName,
        mimeType: 'application/octet-stream',
        size: b.length,
        data: new Blob([b], { type: 'application/octet-stream' }),
        projectId: 'ntfs_proj_1',
        createdAt: '2026-12-28T11:00:00.000Z',
        updatedAt: '2026-12-28T11:00:00.000Z',
        updatedByDevice: 'dev-ntfs',
      } as any);
    }
    const { blob: e2e2Blob } = await backupSyncMod.buildFullZipBackupBlob('dev-ntfs', 'NTFS-PC');
    const e2e2Buf = Buffer.from(await e2e2Blob.arrayBuffer());
    const e2e2Validation = desktopHelper.validateBackupArchive(e2e2Buf);
    assert.equal(e2e2Validation.ok, true, `Special-filename backup must pass validation: ${e2e2Validation.error}`);
    assert.equal(e2e2Validation.attachmentCount, 4);

    const e2e2Root = path.join(tmpBase, 'e2e2_ntfs_root');
    storagePolicy.ensureRequiredSubdirs(e2e2Root);
    const e2e2Save = await s2Manager.saveVerifiedBackup({
      dataRoot: e2e2Root,
      base64Data: e2e2Buf.toString('base64'),
      expectedSha256: sha256Hex(e2e2Buf),
      expectedSizeBytes: e2e2Buf.length,
    });
    assert.equal(e2e2Save.ok, true);

    await e2e2Db.clear('projects');
    await e2e2Db.clear('attachments');
    const e2e2DiskFile = new File(
      [fs.readFileSync(path.join(e2e2Root, 'Backups', 'Backup-Latest.zip'))],
      'Backup-Latest.zip',
      { type: 'application/zip' }
    );
    const e2e2Restored = await backupSyncMod.restoreFullZipBackup(e2e2DiskFile, 'dev-ntfs-restored');
    assert.equal(e2e2Restored.restoredCounts.projects, 1);
    assert.equal(e2e2Restored.restoredCounts.attachments, 4);

    const mirrorDir = path.join(e2e2Root, 'Attachments');
    fs.mkdirSync(mirrorDir, { recursive: true });
    const mirroredPaths = new Set<string>();
    for (const item of e2e2RealAttachments) {
      const rec = await e2e2Db.get('attachments', item.id);
      assert.ok(rec, `Restored attachment ${item.id} must exist in IndexedDB`);
      assert.equal(rec.fileName, item.fileName, `Original metadata fileName must remain intact for ${item.id}`);
      const bytes = Buffer.from(await rec.data.arrayBuffer());
      assert.equal(bytes.toString('utf8'), item.content, `Restored bytes must match for ${item.id}`);

      const target = filenameGuard.resolveCollisionSafeAttachmentTarget(
        mirrorDir,
        `${rec.id}_${rec.fileName}`,
        bytes,
        fs,
        { attachmentId: rec.id }
      );
      assert.equal(target.fileName.includes(':'), false, 'Mirrored disk filename must not contain ":"');
      assert.equal(mirroredPaths.has(target.fileName.toLowerCase()), false, 'No two attachments may share case-insensitive disk filename');
      mirroredPaths.add(target.fileName.toLowerCase());
      fs.writeFileSync(target.targetPath, bytes);
    }
    assert.equal(mirroredPaths.size, 4);

    // (2) Verify case-only duplicate ZIP entries (e.g. A1_report.pdf vs a1_report.pdf from locked backupSync.ts)
    //     are STILL explicitly rejected by validateBackupArchive (case-insensitive ZIP entry guard intact!)
    await e2e2Db.clear('attachments');
    for (const item of [
      { id: 'A1', fileName: 'report..v2.pdf', content: 'CONTENT-A1' },
      { id: 'a1', fileName: 'report..v2.pdf', content: 'CONTENT-a1' },
    ]) {
      const b = Buffer.from(item.content, 'utf8');
      await e2e2Db.put('attachments', {
        id: item.id,
        fileName: item.fileName,
        mimeType: 'application/pdf',
        size: b.length,
        data: new Blob([b], { type: 'application/pdf' }),
        projectId: 'ntfs_proj_1',
        createdAt: '2026-12-28T11:00:00.000Z',
        updatedAt: '2026-12-28T11:00:00.000Z',
        updatedByDevice: 'dev-ntfs',
      } as any);
    }
    const { blob: collidingZipBlob } = await backupSyncMod.buildFullZipBackupBlob('dev-ntfs', 'NTFS-PC');
    const collidingZipCheck = desktopHelper.validateBackupArchive(Buffer.from(await collidingZipBlob.arrayBuffer()));
    assert.equal(
      collidingZipCheck.ok,
      false,
      'ZIP with case-only colliding entries (A1_report..v2.pdf vs a1_report..v2.pdf) MUST be rejected by validateBackupArchive'
    );
    assert.ok(String(collidingZipCheck.error || '').includes('تکراری'));

    // (3) Verify that when A1 and a1 have DISTINCT zipEntry keys (valid archive),
    //     restoreFullZipBackup keeps BOTH records independent in IndexedDB AND
    //     attachmentFilenameGuard prevents physical overwrite on NTFS!
    const distinctEntryManifest = makeManifestBuf({
      data: {
        projects: [
          {
            id: 'ntfs_proj_case',
            code: 'CASE-1405-01',
            title: 'تست برخورد شناسه با حروف متفاوت',
            status: 'در حال اجرا',
            createdAt: '2026-12-28T11:00:00.000Z',
            updatedAt: '2026-12-28T11:00:00.000Z',
          },
        ],
      },
      attachments: [
        { id: 'A1', fileName: 'report.pdf', zipEntry: 'entry_upper_1_report.pdf', mimeType: 'application/pdf', size: 10 },
        { id: 'a1', fileName: 'report.pdf', zipEntry: 'entry_lower_2_report.pdf', mimeType: 'application/pdf', size: 10 },
      ],
    });
    const distinctZip = buildCustomZip([
      { name: 'backup-data.json', data: distinctEntryManifest, method: 0 },
      { name: 'attachments/entry_upper_1_report.pdf', data: Buffer.from('CONTENT-A1'), method: 0 },
      { name: 'attachments/entry_lower_2_report.pdf', data: Buffer.from('CONTENT-a1'), method: 0 },
    ]);
    assert.equal(desktopHelper.validateBackupArchive(distinctZip.buffer).ok, true);
    await e2e2Db.clear('projects');
    await e2e2Db.clear('attachments');
    const distinctRestored = await backupSyncMod.restoreFullZipBackup(
      new File([distinctZip.buffer], 'distinct-case-ids.zip', { type: 'application/zip' }),
      'dev-ntfs-restored'
    );
    assert.equal(distinctRestored.restoredCounts.attachments, 2);
    const caseMirrorDir = path.join(e2e2Root, 'AttachmentsCase');
    fs.mkdirSync(caseMirrorDir, { recursive: true });
    for (const [id, expectedText] of [
      ['A1', 'CONTENT-A1'],
      ['a1', 'CONTENT-a1'],
    ] as const) {
      const rec = await e2e2Db.get('attachments', id);
      assert.ok(rec, `Independent IndexedDB record ${id} MUST survive restore`);
      const bytes = Buffer.from(await rec.data.arrayBuffer());
      assert.equal(bytes.toString('utf8'), expectedText);
      const target = filenameGuard.resolveCollisionSafeAttachmentTarget(
        caseMirrorDir,
        `${rec.id}_${rec.fileName}`,
        bytes,
        fs,
        { attachmentId: rec.id }
      );
      fs.writeFileSync(target.targetPath, bytes);
    }
    const caseDiskFiles = fs.readdirSync(caseMirrorDir);
    assert.equal(caseDiskFiles.length, 2, 'Both A1 and a1 physical files MUST coexist without overwriting');
    const caseDiskContents = caseDiskFiles.map((f) => fs.readFileSync(path.join(caseMirrorDir, f), 'utf8')).sort();
    assert.deepEqual(caseDiskContents, ['CONTENT-A1', 'CONTENT-a1']);

    await dbMod.resetDatabaseConnectionForTest();
    ccMod.resetCostControlStorageHandle();
    console.log('[5d/7] Windows/NTFS attachment guard (A1/a1, reserved names, trailing dot/space, ADS colon), leftoverTempFiles, and E2E multi-attachment restore passed.');

    // =========================================================================
    // 7. 5-Minute Interval, Concurrency Lock & Safe Exit Failure Guard
    // =========================================================================
    assert.equal(rollingBackupMod.AUTO_BACKUP_INTERVAL_MS, 5 * 60 * 1000);
    rollingBackupMod.resetRollingBackupLockForTests();

    let releaseFirstBackup!: () => void;
    const firstBackupBarrier = new Promise<void>((resolve) => {
      releaseFirstBackup = resolve;
    });
    const gen3 = await makeValidBackupZip('Generation-3-Locked', 'concurrency');

    const pAuto1 = rollingBackupMod.runVerifiedRollingBackup(
      { deviceId: 'd1', deviceName: 'PC1', reason: 'auto' },
      {
        detectPlatform: () => 'electron',
        buildBlob: async () => {
          await firstBackupBarrier;
          return { blob: gen3.blob, filename: 'b.zip' };
        },
        saveDesktopRollingBackup: async (payload: any) =>
          manager.saveVerifiedBackup({
            dataRoot: backupTestRoot,
            base64Data: payload.base64Data,
            expectedSha256: payload.sha256,
            expectedSizeBytes: payload.sizeBytes,
          }),
        recordBackupTimestamp: async () => {},
      }
    );

    // Concurrent auto-backup attempt must skip cleanly while pAuto1 is in flight
    const pAuto2 = await rollingBackupMod.runVerifiedRollingBackup(
      { deviceId: 'd1', deviceName: 'PC1', reason: 'auto' },
      {
        detectPlatform: () => 'electron',
        buildBlob: async () => {
          throw new Error('Concurrent auto backup should never start buildBlob');
        },
      }
    );
    assert.equal(pAuto2.ok, false);
    assert.equal(pAuto2.skippedBusy, true);

    releaseFirstBackup();
    const resAuto1 = await pAuto1;
    assert.equal(resAuto1.ok, true);
    assert.equal(
      sha256Hex(fs.readFileSync(path.join(backupTestRoot, 'Backups', 'Backup-Latest.zip'))),
      gen3.sha256
    );
    assert.equal(
      sha256Hex(fs.readFileSync(path.join(backupTestRoot, 'Backups', 'Backup-Previous.zip'))),
      gen2.sha256
    );

    // Safe Exit failure test: when save fails, runVerifiedRollingBackup returns ok:false -> blocks exit!
    const exitFailRes = await rollingBackupMod.runVerifiedRollingBackup(
      { deviceId: 'd1', deviceName: 'PC1', reason: 'exit' },
      {
        detectPlatform: () => 'electron',
        buildBlob: async () => ({ blob: gen3.blob, filename: 'b.zip' }),
        saveDesktopRollingBackup: async () => ({
          ok: false,
          error: 'دیسک پر یا قطع شده است',
        }),
        recordBackupTimestamp: async () => {},
      }
    );
    assert.equal(exitFailRes.ok, false);
    assert.ok(String(exitFailRes.error || '').includes('دیسک'));
    console.log('[6/7] 5-minute scheduler config, concurrency mutex, and Safe Exit failure block passed.');

    // =========================================================================
    // 8. README.md Structure & Accuracy Check
    // =========================================================================
    const readme = fs.readFileSync(path.join(projectRoot, 'README.md'), 'utf8');
    const webUrl = 'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/';
    const releasesUrl = 'https://github.com/forog1980-star/Daftar-Fani-Golzar-App/releases';
    const webIdx = readme.indexOf(webUrl);
    const relIdx = readme.indexOf(releasesUrl);
    const mobileIdx = readme.indexOf('نصب نسخه وب روی گوشی موبایل');
    assert.ok(webIdx > 0, 'README must contain official Web URL');
    assert.ok(relIdx > webIdx, 'Official Web URL must appear BEFORE standalone GitHub Releases section');
    assert.ok(mobileIdx > relIdx, 'Mobile PWA install section must appear LOWER after installers section');
    assert.ok(!readme.includes('/releases/latest/download/'), 'README must NOT include unpublished /releases/latest/download links when Releases=0');
    assert.ok(!readme.includes('actions/artifacts'), 'README must NOT contain temporary Actions artifacts links');
    assert.ok(readme.includes('Backup-Latest.zip') && readme.includes('Backup-Previous.zip'));
    assert.ok(readme.includes('توقف موقت') || readme.includes('فاز بعدی'));
    console.log('[7/7] README.md links, section ordering, and release honesty checks passed.');
    console.log('ALL DESKTOP STORAGE, ROLLING BACKUP & README CHECKS PASSED (7/7 suites).');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('Desktop Storage & Backup verification FAILED:', err);
  process.exit(1);
});
