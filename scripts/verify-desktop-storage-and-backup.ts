import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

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
