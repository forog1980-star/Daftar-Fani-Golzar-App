import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { shouldInstallBeforeUnloadGuard } from '../src/utils/updateUnloadPolicy';

const require = createRequire(import.meta.url);
const projectRoot = process.cwd();
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'daftar-fani-verify-'));

function sha256Hex(buf: Buffer | Uint8Array | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

assert.equal(
  shouldInstallBeforeUnloadGuard({
    platform: 'electron',
    updateInProgress: true,
    sessionActive: true,
    loading: false,
    warningEnabled: true,
    hasUnexportedChanges: true,
    hasUnsavedChanges: true,
  }),
  false,
  'Electron OTA must not be blocked by the browser beforeunload warning'
);
assert.equal(
  shouldInstallBeforeUnloadGuard({
    platform: 'web',
    updateInProgress: false,
    sessionActive: true,
    loading: false,
    warningEnabled: true,
    hasUnexportedChanges: true,
    hasUnsavedChanges: false,
  }),
  true,
  'Browser beforeunload warning must remain enabled for unexported changes'
);
assert.equal(
  shouldInstallBeforeUnloadGuard({
    platform: 'electron',
    updateInProgress: false,
    sessionActive: true,
    loading: false,
    warningEnabled: true,
    hasUnexportedChanges: true,
    hasUnsavedChanges: false,
  }),
  true,
  'Normal Electron exit warning must remain enabled outside OTA'
);

// ---------------------------------------------------------------------------
// Minimal Browser / Storage / Window Globals Harness
// ---------------------------------------------------------------------------
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

let mockLocationHref = 'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/';
const locationEvents: string[] = [];
const mockStorage = createMemoryStorage();
const mockWindow: Record<string, any> = {
  location: {
    get href() {
      return mockLocationHref;
    },
    pathname: '/Daftar-Fani-Golzar-App/',
    get search() {
      return new URL(mockLocationHref).search;
    },
    replace(next: string) {
      mockLocationHref = next;
      locationEvents.push(`replace:${next}`);
    },
    reload() {
      locationEvents.push('reload');
    },
    assign(next: string) {
      mockLocationHref = next;
      locationEvents.push(`assign:${next}`);
    },
  },
  history: {
    replaceState(_state: unknown, _title: string, url?: string | URL | null) {
      if (url) mockLocationHref = String(url);
    },
  },
  addEventListener() {},
  removeEventListener() {},
  localStorage: mockStorage,
  caches: {
    async keys() {
      return ['app-shell-v1'];
    },
    async delete() {
      return true;
    },
  },
};

const origWindow = (globalThis as any).window;
const origLocalStorage = (globalThis as any).localStorage;
const origFetch = globalThis.fetch;
const origNavigator = globalThis.navigator;

function installBrowserGlobals() {
  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = mockStorage;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        serviceWorker: {
          async getRegistration() {
            return null;
          },
          async getRegistrations() {
            return [];
          },
        },
      },
    });
  } catch {
    // Node may disallow redefining navigator; fall back to mutating onLine if writable
  }
}

function setOnlineFlag(online: boolean) {
  try {
    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: online,
    });
  } catch {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { ...(globalThis.navigator || {}), onLine: online },
    });
  }
}

async function runTests() {
  try {
    installBrowserGlobals();

    // =========================================================================
    // 1. Pinned Capacitor Dependencies & CI Workflow Hygiene
    // =========================================================================
    const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
    const bunLockText = fs.readFileSync(path.join(projectRoot, 'bun.lock'), 'utf8');
    const workspaceStart = bunLockText.indexOf('"workspaces"');
    const packagesStart = bunLockText.indexOf('"packages"', workspaceStart);
    assert.ok(workspaceStart >= 0 && packagesStart > workspaceStart, 'bun.lock workspace section is missing');
    const rootWorkspace = bunLockText.slice(workspaceStart, packagesStart);
    const requiredCapacitor = [
      '@capacitor/android',
      '@capacitor/browser',
      '@capacitor/cli',
      '@capacitor/core',
      '@capacitor/filesystem',
      '@capacitor/share',
      '@capacitor/splash-screen',
    ];
    for (const name of requiredCapacitor) {
      const ver = pkg.dependencies?.[name];
      assert.ok(ver && /^\d+\.\d+\.\d+$/.test(ver), `${name} must have exact pinned version, got ${ver}`);
      assert.ok(
        rootWorkspace.includes(`"${name}": "${ver}"`),
        `bun.lock workspace mismatch for ${name}: expected ${ver}`
      );
    }
    const verifyNpmLockParity = (pkgRelPath: string, lockRelPath: string) => {
      const pkgObj = JSON.parse(fs.readFileSync(path.join(projectRoot, pkgRelPath), 'utf8'));
      const lockObj = JSON.parse(fs.readFileSync(path.join(projectRoot, lockRelPath), 'utf8'));
      const rootEntry = lockObj.packages?.[''] || {};
      for (const field of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
        const pkgMap = (pkgObj[field] || {}) as Record<string, string>;
        const lockMap = (rootEntry[field] || {}) as Record<string, string>;
        for (const [depName, spec] of Object.entries(pkgMap)) {
          assert.equal(
            lockMap[depName],
            spec,
            `${lockRelPath} is out of sync with ${pkgRelPath} for ${field}.${depName} (${lockMap[depName]} vs ${spec}). Run "npm install --package-lock-only" in the Electron workspace if this is its lockfile.`
          );
          assert.ok(
            lockObj.packages?.[`node_modules/${depName}`]?.version,
            `${lockRelPath} is missing resolved entry node_modules/${depName}.`
          );
        }
        for (const [depName, spec] of Object.entries(lockMap)) {
          assert.equal(
            pkgMap[depName],
            spec,
            `${lockRelPath} contains stale ${field}.${depName} not matching ${pkgRelPath}.`
          );
        }
      }
    };
    if (fs.existsSync(path.join(projectRoot, 'electron/package-lock.json'))) {
      verifyNpmLockParity('electron/package.json', 'electron/package-lock.json');
    }
    console.log('[1/7] Pinned Capacitor dependencies & canonical Bun lockfile alignment passed.');

    const buildWf = fs.readFileSync(
      path.join(projectRoot, '.github/workflows/build-installers.yml'),
      'utf8'
    );
    const prWf = fs.readFileSync(
      path.join(projectRoot, '.github/workflows/validate-pr.yml'),
      'utf8'
    );
    assert.ok(!buildWf.includes('npm install --no-save'), 'build-installers.yml must not install temporary --no-save Capacitor packages');
    assert.ok(!prWf.includes('npm install --no-save'), 'validate-pr.yml must not install temporary --no-save Capacitor packages');
    console.log('[1/7] Pinned Capacitor dependencies & canonical Bun lockfile alignment passed.');

    // =========================================================================
    // 2. Web OTA Tests (Success, Offline, Backoff Error, Invalid JSON, Anti-Downgrade, Notice)
    // =========================================================================
    const esbuild = require('esbuild');
    const esmCacheDir = path.join(projectRoot, 'node_modules', '.cache', 'verify-ota-tmp');
    fs.mkdirSync(esmCacheDir, { recursive: true });
    const bundledUpdaterPath = path.join(esmCacheDir, 'appUpdater.test.mjs');
    await esbuild.build({
      entryPoints: [path.join(projectRoot, 'src/utils/appUpdater.ts')],
      outfile: bundledUpdaterPath,
      bundle: true,
      format: 'esm',
      platform: 'node',
      packages: 'external',
      define: {
        __APP_VERSION__: JSON.stringify(pkg.version),
        __APP_BUILD_ID__: JSON.stringify('1000'),
      },
      plugins: [
        {
          name: 'stub-virtual-pwa',
          setup(build: any) {
            build.onResolve({ filter: /^virtual:pwa-register$/ }, () => ({
              path: 'virtual:pwa-register',
              namespace: 'virtual-pwa-stub',
            }));
            build.onLoad({ filter: /.*/, namespace: 'virtual-pwa-stub' }, () => ({
              contents: 'export function registerSW() { return async () => {}; }',
              loader: 'js',
            }));
          },
        },
      ],
    });
    const updater = await import(bundledUpdaterPath);
    updater.initAppUpdater();

    // 2a. Offline failure
    setOnlineFlag(false);
    const offlineState = await updater.checkForAppUpdate(
      'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
      { maxRetries: 1, baseDelayMs: 5, maxDelayMs: 10 }
    );
    assert.equal(offlineState.status, 'offline');
    assert.equal(offlineState.errorMessage, updater.NETWORK_ERROR_MESSAGE);

    // 2b. Network failure with exponential backoff retry count check
    setOnlineFlag(true);
    let failedCalls = 0;
    globalThis.fetch = (async () => {
      failedCalls += 1;
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const netErrState = await updater.checkForAppUpdate(
      'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
      { maxRetries: 3, baseDelayMs: 2, maxDelayMs: 8 }
    );
    assert.equal(netErrState.status, 'error');
    assert.equal(netErrState.errorMessage, updater.NETWORK_ERROR_MESSAGE);
    assert.ok((netErrState.networkReport?.retryCount ?? 0) >= 3, 'Expected >= 3 exponential backoff retries');
    assert.ok(failedCalls >= 4, 'Expected initial attempt + 3 retries');

    // 2c. Invalid JSON check
    globalThis.fetch = (async () =>
      new Response('<html>not json</html>', { status: 200 })) as typeof fetch;
    const jsonErrState = await updater.checkForAppUpdate(
      'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
      { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
    );
    assert.equal(jsonErrState.status, 'error');
    assert.equal(jsonErrState.errorCategory, 'json');

    // 2c-2. Recover from one transient HTTP 200 response containing non-JSON content.
    let jsonRecoveryCalls = 0;
    globalThis.fetch = (async () => {
      jsonRecoveryCalls += 1;
      if (jsonRecoveryCalls === 1) {
        return new Response('<html>transient edge response</html>', { status: 200 });
      }
      return new Response(
        JSON.stringify({ version: pkg.version, buildId: '1000', builtAt: '2026-12-02T00:00:00Z' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;
    const jsonRecoveredState = await updater.checkForAppUpdate(
      'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
      { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
    );
    assert.notEqual(jsonRecoveredState.status, 'error');
    assert.equal(jsonRecoveryCalls, 2, 'Expected one cache-busted retry after malformed HTTP 200 JSON');

    // 2d. Downgrade blocked
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ version: '1.0.0', buildId: '1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;
    const downgradeState = await updater.checkForAppUpdate(
      'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
      { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
    );
    assert.equal(downgradeState.status, 'error');
    assert.equal(downgradeState.needRefresh, false);

    // 2e. Web OTA success + reload URL + post-update notice + dismissal
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          version: '9.9.9',
          buildId: '9999',
          builtAt: '2026-11-29T10:00:00Z',
          notes: ['بسته تست OTA وب'],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as typeof fetch;
    const availState = await updater.checkForAppUpdate(
      'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
      { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
    );
    assert.equal(availState.status, 'update-available');
    assert.equal(availState.needRefresh, true);
    assert.equal(availState.remoteVersion, '9.9.9');

    locationEvents.length = 0;
    await updater.applyAppUpdate(true);
    assert.ok(
      locationEvents.some((ev) => ev.startsWith('replace:') && ev.includes('updated=')),
      'Web applyAppUpdate(true) must navigate with ?updated= cache-buster'
    );
    const bundledReloadedPath = path.join(esmCacheDir, 'appUpdater.reloaded.mjs');
    await esbuild.build({
      entryPoints: [path.join(projectRoot, 'src/utils/appUpdater.ts')],
      outfile: bundledReloadedPath,
      bundle: true,
      format: 'esm',
      platform: 'node',
      packages: 'external',
      define: {
        __APP_VERSION__: JSON.stringify('9.9.9'),
        __APP_BUILD_ID__: JSON.stringify('9999'),
      },
      plugins: [
        {
          name: 'stub-virtual-pwa',
          setup(build: any) {
            build.onResolve({ filter: /^virtual:pwa-register$/ }, () => ({
              path: 'virtual:pwa-register',
              namespace: 'virtual-pwa-stub',
            }));
            build.onLoad({ filter: /.*/, namespace: 'virtual-pwa-stub' }, () => ({
              contents: 'export function registerSW() { return async () => {}; }',
              loader: 'js',
            }));
          },
        },
      ],
    });
    const updaterReloaded = await import(bundledReloadedPath);
    assert.equal(updaterReloaded.getAppUpdateState().updateCompletedNotice?.version, '9.9.9');
    updaterReloaded.dismissUpdateCompletedNotice();
    assert.equal(updaterReloaded.getAppUpdateState().updateCompletedNotice, null);
    assert.ok(!mockLocationHref.includes('updated='), 'Dismissing notice must clean ?updated= query param');
    const updaterAfterDismiss = await import(`${bundledReloadedPath}?after=dismiss`);
    assert.equal(
      updaterAfterDismiss.getAppUpdateState().updateCompletedNotice,
      null,
      'Dismissed post-update notice must stay dismissed after reload'
    );
    console.log('[2/7] Web OTA (success, offline, retry backoff, invalid JSON, downgrade guard, post-reload notice & dismiss) passed.');

    // =========================================================================
    // 3. Windows Electron OTA + Strict D:\ Storage Policy Tests
    // =========================================================================
    globalThis.fetch = origFetch;
    const storagePolicy = require(path.join(projectRoot, 'electron/storagePolicy.cjs'));

    // 3a. Verify D:\ unavailable NEVER silently falls back to C:\
    const unavailableRes = storagePolicy.resolveStartupStorageRoot({
      defaultRoot: 'D:\\Daftar-Fani-Golzar',
      checkWindowsDrive: true,
      fsImpl: {
        ...fs,
        existsSync: (p: string) => {
          if (String(p).toUpperCase().startsWith('D:')) return false;
          return fs.existsSync(p);
        },
      },
    });
    assert.equal(unavailableRes.ok, false);
    assert.equal(unavailableRes.reason, 'DRIVE_UNAVAILABLE');
    assert.equal(unavailableRes.requiresUserChoice, true);

    // 3b. Verify strict Exports\{Word,Excel,PDF,JSON} & Backups subfolder mapping
    const winRootSim = path.join(tmpBase, 'D_Daftar-Fani-Golzar');
    assert.ok(storagePolicy.resolveSaveTargetPath(winRootSim, 'exports', 'r.docx', '').targetPath.endsWith(path.join('Exports', 'Word', 'r.docx')));
    assert.ok(storagePolicy.resolveSaveTargetPath(winRootSim, 'exports', 'r.xlsx', '').targetPath.endsWith(path.join('Exports', 'Excel', 'r.xlsx')));
    assert.ok(storagePolicy.resolveSaveTargetPath(winRootSim, 'exports', 'r.html', '').targetPath.endsWith(path.join('Exports', 'PDF', 'r.html')));
    assert.ok(storagePolicy.resolveSaveTargetPath(winRootSim, 'exports', 'r.pdf', '').targetPath.endsWith(path.join('Exports', 'PDF', 'r.pdf')));
    assert.ok(storagePolicy.resolveSaveTargetPath(winRootSim, 'exports', 'r.json', '').targetPath.endsWith(path.join('Exports', 'JSON', 'r.json')));
    assert.ok(storagePolicy.resolveSaveTargetPath(winRootSim, 'backups', 'b.zip', '').targetPath.endsWith(path.join('Backups', 'b.zip')));

    // 3c. Spin up local HTTP OTA server for REAL electron/main.cjs & Android OTA tests
    let bundleVer = '9.9.9';
    let bundleBuildId = '9001';
    let corruptFileHash = false;
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const indexHtml = `<!doctype html><html lang="fa" dir="rtl"><head><title>v${bundleVer}</title></head><body><script src="./assets/app.js"></script></body></html>`;
      const appJs = `console.log("daftar-fani-${bundleVer}-${bundleBuildId}");`;
      const versionJson = JSON.stringify({
        version: bundleVer,
        buildId: bundleBuildId,
        builtAt: '2026-11-29T12:00:00Z',
      });
      const manifestObj = {
        version: bundleVer,
        buildId: bundleBuildId,
        builtAt: '2026-11-29T12:00:00Z',
        files: ['index.html', 'version.json', 'assets/app.js'],
        fileHashes: {
          'index.html': sha256Hex(indexHtml),
          'version.json': sha256Hex(versionJson),
          'assets/app.js': corruptFileHash ? '0'.repeat(64) : sha256Hex(appJs),
        },
      };

      if (reqUrl.pathname === '/native-bundle/update-manifest.json') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(manifestObj));
      } else if (reqUrl.pathname === '/native-bundle/index.html') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(indexHtml);
      } else if (reqUrl.pathname === '/native-bundle/version.json') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(versionJson);
      } else if (reqUrl.pathname === '/native-bundle/assets/app.js') {
        res.writeHead(200, { 'content-type': 'application/javascript' });
        res.end(appJs);
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const localOtaBaseUrl = `http://127.0.0.1:${addr.port}/`;

    // Bootstrap fake electron Module._load to run REAL electron/main.cjs IPC handlers
    const fakeAppData = path.join(tmpBase, 'win-appdata');
    storagePolicy.writeBootstrapConfig(
      path.join(fakeAppData, 'Daftar-Fani-Golzar-Launcher', 'storage-config.json'),
      winRootSim
    );
    const ipcHandlers = new Map<string, (...args: any[]) => Promise<any>>();
    const readyCallbacks: Array<() => void> = [];
    const webContentsListeners = new Map<string, Array<(...args: any[]) => void>>();
    let otaReloadCount = 0;
    let cacheClearCallCount = 0;
    let dialogResponseChoice = 0;
    let dialogPromptCount = 0;
    const Module = require('node:module');
    const origModuleLoad = Module._load;
    Module._load = function (request: string, parent: unknown, isMain: boolean) {
      if (request === 'electron') {
        return {
          app: {
            getPath: (name: string) => (name === 'appData' ? fakeAppData : tmpBase),
            setPath: () => {},
            requestSingleInstanceLock: () => true,
            on: () => {},
            whenReady: () => Promise.resolve().then(() => readyCallbacks.forEach((cb) => cb())),
            relaunch: () => {},
            exit: () => {},
            quit: () => {},
          },
          BrowserWindow: class MockBW {
            once() {}
            loadURL() {}
            on() {}
            isDestroyed() {
              return false;
            }
            webContents = {
              setWindowOpenHandler() {},
              on(eventName: string, listener: (...args: any[]) => void) {
                const list = webContentsListeners.get(eventName) || [];
                list.push(listener);
                webContentsListeners.set(eventName, list);
              },
              session: {
                clearCache() {
                  cacheClearCallCount += 1;
                  return new Promise<void>(() => {});
                },
              },
              reloadIgnoringCache() {
                otaReloadCount += 1;
              },
            };
          },
          dialog: {
            showSaveDialog: async (_win: unknown, opts: { defaultPath?: string }) =>
              opts?.defaultPath ? { canceled: false, filePath: opts.defaultPath } : { canceled: true },
            showOpenDialog: async () => ({ canceled: true }),
            showMessageBoxSync: () => {
              dialogPromptCount += 1;
              return dialogResponseChoice;
            },
          },
          ipcMain: {
            handle: (channel: string, handler: (...args: any[]) => Promise<any>) => {
              ipcHandlers.set(channel, handler);
            },
          },
          net: { fetch: origFetch },
          protocol: {
            registerSchemesAsPrivileged: () => {},
            handle: () => {},
          },
          shell: {
            openPath: async () => '',
            showItemInFolder: () => {},
            openExternal: async () => {},
          },
        };
      }
      return origModuleLoad.call(this, request, parent, isMain);
    };

    try {
      require(path.join(projectRoot, 'electron/main.cjs'));
      await new Promise((r) => setTimeout(r, 30));
    } finally {
      Module._load = origModuleLoad;
    }

    const applyWinOta = ipcHandlers.get('desktop:apply-bundle-update');
    const cancelWinOta = ipcHandlers.get('desktop:cancel-bundle-update');
    const getWinVersion = ipcHandlers.get('desktop:get-local-version-info');
    const confirmWinOtaHealthy = ipcHandlers.get('desktop:confirm-ota-healthy');
    const saveWinFile = ipcHandlers.get('desktop:save-file');
    assert.ok(
      applyWinOta && cancelWinOta && getWinVersion && confirmWinOtaHealthy && saveWinFile,
      'Expected Electron IPC handlers to register'
    );

    const willPreventUnloadListeners = webContentsListeners.get('will-prevent-unload') || [];
    const didFinishLoadListeners = webContentsListeners.get('did-finish-load') || [];
    assert.ok(
      willPreventUnloadListeners.length > 0,
      'Electron mainWindow must register will-prevent-unload so window close and OTA reload are never silently blocked'
    );

    // 3c-2. Normal user window close with beforeunload active must prompt & allow closing when confirmed
    dialogPromptCount = 0;
    dialogResponseChoice = 0; // User clicks "بستن نرم‌افزار"
    let unloadAllowed = false;
    willPreventUnloadListeners.forEach((fn) => fn({ preventDefault: () => { unloadAllowed = true; } }));
    assert.equal(dialogPromptCount, 1, 'Normal close must prompt the user');
    assert.equal(unloadAllowed, true, 'Confirming close must call event.preventDefault() to let window close');

    dialogResponseChoice = 1; // User clicks "ماندن در برنامه"
    unloadAllowed = false;
    willPreventUnloadListeners.forEach((fn) => fn({ preventDefault: () => { unloadAllowed = true; } }));
    assert.equal(unloadAllowed, false, 'Cancelling close must keep the window open');

    // 3d. Electron OTA success
    const winOtaOk = await applyWinOta({}, { baseUrl: localOtaBaseUrl });
    assert.equal(winOtaOk.ok, true, `Electron OTA failed: ${JSON.stringify(winOtaOk)}`);
    assert.equal(winOtaOk.version, '9.9.9');
    assert.equal(winOtaOk.filesCount, 3);

    // During OTA reload window, will-prevent-unload MUST allow reload silently without showing a dialog
    const promptsBeforeOtaReload = dialogPromptCount;
    let otaUnloadAllowed = false;
    willPreventUnloadListeners.forEach((fn) => fn({ preventDefault: () => { otaUnloadAllowed = true; } }));
    assert.equal(otaUnloadAllowed, true, 'OTA reload must bypass beforeunload cleanly');
    assert.equal(dialogPromptCount, promptsBeforeOtaReload, 'OTA reload must not block on a close confirmation dialog');
    didFinishLoadListeners.forEach((fn) => fn());

    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal(
      otaReloadCount,
      1,
      'Verified Electron OTA must reload even if Chromium cache clearing never settles'
    );
    assert.equal(
      cacheClearCallCount,
      0,
      'Electron OTA activation must not depend on the unbounded clearCache promise'
    );
    const winVerAfter = await getWinVersion({});
    assert.equal(winVerAfter.version, '9.9.9');
    assert.equal(winVerAfter.isOtaBundle, true);
    const winHealthAck = await confirmWinOtaHealthy({});
    assert.equal(winHealthAck.ok, true);
    assert.equal(winHealthAck.confirmed, true);
    assert.equal(winHealthAck.buildId, '9001');

    // 3e. Electron OTA upToDate guard
    const winUpToDate = await applyWinOta({}, { baseUrl: localOtaBaseUrl });
    assert.equal(winUpToDate.ok, true);
    assert.equal(winUpToDate.upToDate, true);

    // 3f. Electron OTA SHA-256 mismatch failure preserves active 9.9.9 bundle cleanly
    bundleVer = '9.9.10';
    bundleBuildId = '9002';
    corruptFileHash = true;
    const winOtaCorrupt = await applyWinOta({}, { baseUrl: localOtaBaseUrl });
    assert.equal(winOtaCorrupt.ok, false);
    const winVerStillSafe = await getWinVersion({});
    assert.equal(winVerStillSafe.version, '9.9.9', 'Corrupt OTA must never overwrite active current bundle');

    // 3f-2. Stale pending activation marker from a prior force-kill must NOT permanently block future updates
    const otaLifecycle = require(path.join(projectRoot, 'electron/otaLifecycle.cjs'));
    otaLifecycle.writePendingOtaActivation(path.join(winRootSim, 'AppBundle'), {
      targetVersion: '9.9.10',
      targetBuildId: '99999-stale',
    });
    corruptFileHash = false;
    bundleVer = '9.9.10';
    bundleBuildId = '9002';
    const winAfterStalePending = await applyWinOta({}, { baseUrl: localOtaBaseUrl });
    assert.equal(
      winAfterStalePending.ok,
      true,
      `Stale pending OTA marker should be reconciled cleanly: ${JSON.stringify(winAfterStalePending)}`
    );
    didFinishLoadListeners.forEach((fn) => fn());
    await confirmWinOtaHealthy({});

    // 3f-3. Native Electron cancel-bundle-update IPC responds cleanly
    const idleCancelRes = await cancelWinOta({});
    assert.equal(idleCancelRes.ok, true);
    assert.equal(idleCancelRes.cancelled, false);

    // 3f-4. Renderer stall watchdog & cancelAppUpdate recover cleanly even if Electron IPC hangs forever
    let cancelBridgeCalled = 0;
    let reloadFallbackCalled = 0;
    const prevDesktopBridge = mockWindow.desktopBridge;
    const prevLocationReload = mockWindow.location.reload;
    mockWindow.location.reload = () => {
      reloadFallbackCalled += 1;
    };
    mockWindow.desktopBridge = {
      isDesktop: true,
      platform: 'win32',
      getLocalVersionInfo: async () => ({
        ok: true,
        version: '1.0.0',
        buildId: '1000',
        builtAt: '2026-11-29T00:00:00Z',
        activeDistDir: winRootSim,
        isOtaBundle: false,
        bundledVersion: '1.0.0',
      }),
      cancelBundleUpdate: async () => {
        cancelBridgeCalled += 1;
        return { ok: true, cancelled: true };
      },
      applyBundleUpdate: () => new Promise(() => {}),
    };
    const stalledState = await updater.syncNativeUpdateManifestNow(localOtaBaseUrl, {
      stallTimeoutMs: 120,
      maxTimeoutMs: 400,
    });
    assert.equal(stalledState.status, 'error', 'Stalled Electron IPC must time out into recoverable error state');
    assert.equal(stalledState.updatePromptOpen, false, 'Pre-update modal must never stay open while updating');
    assert.ok(cancelBridgeCalled >= 1, 'Stall watchdog must request native OTA cancellation');

    // User cancellation immediately exits busy state
    const cancelTestPromise = updater.syncNativeUpdateManifestNow(localOtaBaseUrl, {
      stallTimeoutMs: 5000,
      maxTimeoutMs: 10000,
    });
    await new Promise((r) => setTimeout(r, 30));
    const afterCancel = await updater.cancelAppUpdate();
    await cancelTestPromise;
    assert.notEqual(afterCancel.status, 'updating', 'cancelAppUpdate must immediately leave updating state');

    // Post-activation reload fallback + stuck-state recovery when Electron reload fails to reload the page
    mockWindow.desktopBridge.applyBundleUpdate = async () => ({
      ok: true,
      version: '1.5.0',
      buildId: '1500',
      builtAt: '2026-12-02T00:00:00Z',
      notes: ['تست ریکاوری بارگذاری مجدد'],
    });
    await updater.syncNativeUpdateManifestNow(localOtaBaseUrl, {
      reloadFallbackMs: 40,
      stuckRecoveryMs: 120,
    });
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(reloadFallbackCalled >= 1, 'Post-activation watchdog must trigger fallback reload if Electron did not reload');
    assert.equal(
      updater.getAppUpdateState().status,
      'idle',
      'Post-activation watchdog must exit updating state if reload still did not happen'
    );
    assert.equal(updater.getAppUpdateState().updateStage, 'ready-to-activate');

    mockWindow.desktopBridge = prevDesktopBridge;
    mockWindow.location.reload = prevLocationReload;

    // 3g. Electron OTA downgrade rejection
    corruptFileHash = false;
    bundleVer = '1.0.0';
    bundleBuildId = '100';
    const winDowngrade = await applyWinOta({}, { baseUrl: localOtaBaseUrl });
    assert.equal(winDowngrade.ok, false);
    assert.ok(String(winDowngrade.error || '').includes('قدیمی‌تر'));
    console.log('[3/7] Windows Electron OTA (will-prevent-unload, cancel, stall/reload recovery, stale pending, SHA-256, downgrade guard) & D:\\ policy passed.');

    // =========================================================================
    // 4. Android OTA Tests (Success, SHA-256 Failure, Activation Rollback, Downgrade)
    // =========================================================================
    const androidDataFiles = new Map<string, string>();
    let webViewServerBasePath = 'public';
    let failNextSetServerBasePath = false;

    const mockCapAndroid: Record<string, any> = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        Filesystem: {
          async writeFile(opts: any) {
            const key = `${opts.directory}:${opts.path}`;
            androidDataFiles.set(key, String(opts.data ?? ''));
            return { uri: `file:///data/user/0/ir.golzar.daftarfani/files/${opts.path}` };
          },
          async readFile(opts: any) {
            const key = `${opts.directory}:${opts.path}`;
            if (!androidDataFiles.has(key)) throw new Error('ENOENT');
            return { data: androidDataFiles.get(key) };
          },
          async deleteFile(opts: any) {
            androidDataFiles.delete(`${opts.directory}:${opts.path}`);
            return {};
          },
          async getUri(opts: any) {
            return { uri: `file:///data/user/0/ir.golzar.daftarfani/files/${opts.path}` };
          },
          async stat() {
            return {};
          },
        },
        WebView: {
          async getServerBasePath() {
            return { path: webViewServerBasePath };
          },
          async setServerBasePath(opts: any) {
            if (failNextSetServerBasePath) {
              throw new Error('Simulated WebView switch failure');
            }
            webViewServerBasePath = String(opts.path);
            return {};
          },
          async setServerAssetPath(opts: any) {
            webViewServerBasePath = String(opts.path || 'public');
            return {};
          },
          async persistServerBasePath() {
            return {};
          },
        },
      },
    };
    mockWindow.Capacitor = mockCapAndroid;
    delete mockWindow.desktopBridge;
    globalThis.fetch = origFetch;

    // 4a. Android OTA success (9.9.9)
    bundleVer = '9.9.9';
    bundleBuildId = '9001';
    corruptFileHash = false;
    const andOtaOk = await updater.applyAndroidNativeBundleUpdate(localOtaBaseUrl);
    assert.equal(andOtaOk.ok, true, `Android OTA failed: ${JSON.stringify(andOtaOk)}`);
    assert.equal(andOtaOk.version, '9.9.9');
    assert.ok(webViewServerBasePath.includes('v_9001'));
    const activeMetaV1 = JSON.parse(androidDataFiles.get('DATA:app-bundle/active-meta.json') || '{}');
    assert.equal(activeMetaV1.version, '9.9.9');

    await updater.refreshNativeLocalVersionInfo();
    assert.equal(updater.getAppUpdateState().currentVersion, '9.9.9');
    assert.equal(updater.getAppUpdateState().currentBuildId, '9001');

    // 4b. Android OTA corrupt SHA-256 aborts BEFORE modifying active-meta.json or WebView path
    bundleVer = '9.9.10';
    bundleBuildId = '9002';
    corruptFileHash = true;
    const andCorrupt = await updater.applyAndroidNativeBundleUpdate(localOtaBaseUrl);
    assert.equal(andCorrupt.ok, false);
    assert.ok(webViewServerBasePath.includes('v_9001'));
    assert.equal(JSON.parse(androidDataFiles.get('DATA:app-bundle/active-meta.json') || '{}').version, '9.9.9');

    // 4c. Android OTA activation failure rolls back WebView path & active-meta.json cleanly
    corruptFileHash = false;
    failNextSetServerBasePath = true;
    const andRollback = await updater.applyAndroidNativeBundleUpdate(localOtaBaseUrl);
    assert.equal(andRollback.ok, false);
    assert.ok(webViewServerBasePath.includes('v_9001'), `Expected rollback to v_9001, got ${webViewServerBasePath}`);
    assert.equal(
      JSON.parse(androidDataFiles.get('DATA:app-bundle/active-meta.json') || '{}').version,
      '9.9.9',
      'active-meta.json must roll back to 9.9.9'
    );
    failNextSetServerBasePath = false;

    // 4d. Android OTA downgrade rejected
    bundleVer = '1.0.0';
    bundleBuildId = '100';
    const andDowngrade = await updater.applyAndroidNativeBundleUpdate(localOtaBaseUrl);
    assert.equal(andDowngrade.ok, false);
    assert.ok(String(andDowngrade.error || '').includes('قدیمی‌تر'));
    console.log('[4/7] Android OTA (success, SHA-256 failure, atomic activation rollback, downgrade guard) passed.');

    // =========================================================================
    // 5. Android File Saving Compatibility (MediaStore, SAF Picker, Strict Byte Check, Template Patch)
    // =========================================================================
    const bridge = await import('../src/utils/platformBridge.ts');
    const sampleDocBlob = new Blob([Buffer.from('Golzar-Test-Payload-Word-Document', 'utf8')], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    // 5a. Primary MediaStore success (Android 10+ API 29-35+)
    let shareCalled = false;
    mockCapAndroid.Plugins.Share = {
      async share() {
        shareCalled = true;
        return {};
      },
    };
    mockCapAndroid.Plugins.SafDocumentSaver = {
      async saveToPublicDocuments(opts: any) {
        const raw = Buffer.from(opts.base64Data, 'base64');
        assert.equal(raw.length, sampleDocBlob.size);
        return {
          ok: true,
          uri: 'content://media/external_primary/file/42',
          displayName: opts.fileName,
          displayPath: `Documents/DaftarFaniGolzar/${opts.fileName}`,
          bytesWritten: raw.length,
          expectedBytes: raw.length,
          method: 'mediastore-scoped',
          apiLevel: 35,
        };
      },
      async saveWithDocumentPicker() {
        throw new Error('Should not invoke picker when MediaStore succeeds');
      },
    };
    const msOutcome = await bridge.saveBinaryFile(sampleDocBlob, 'test-report.docx', 'exports');
    assert.equal(msOutcome.ok, true);
    assert.equal(msOutcome.storageStrategy, 'mediastore-scoped');
    assert.equal(msOutcome.savedPath, 'Documents/DaftarFaniGolzar/test-report.docx');
    assert.equal(shareCalled, true);

    // 5b. Scoped Storage blocks direct write -> SAF Picker fallback succeeds
    mockCapAndroid.Plugins.SafDocumentSaver = {
      async saveToPublicDocuments() {
        return {
          ok: false,
          needsPicker: true,
          apiLevel: 34,
          error: 'Scoped Storage restriction',
        };
      },
      async saveWithDocumentPicker(opts: any) {
        const raw = Buffer.from(opts.base64Data, 'base64');
        return {
          ok: true,
          uri: 'content://com.android.externalstorage.documents/document/primary%3ADocuments%2Fpicked.docx',
          displayName: opts.fileName,
          displayPath: `${opts.fileName} (ذخیره‌شده از طریق انتخابگر پوشه اندروید)`,
          bytesWritten: raw.length,
          expectedBytes: raw.length,
          method: 'saf-picker',
          apiLevel: 34,
        };
      },
    };
    const safOutcome = await bridge.saveBinaryFile(sampleDocBlob, 'picked.docx', 'exports');
    assert.equal(safOutcome.ok, true);
    assert.equal(safOutcome.storageStrategy, 'saf-picker');

    // 5c. User cancels SAF Picker -> cancelled: true, ok: false
    mockCapAndroid.Plugins.SafDocumentSaver.saveWithDocumentPicker = async () => ({
      ok: false,
      cancelled: true,
      method: 'saf-picker',
    });
    const cancelOutcome = await bridge.saveBinaryFile(sampleDocBlob, 'cancelled.docx', 'exports');
    assert.equal(cancelOutcome.ok, false);
    assert.equal(cancelOutcome.cancelled, true);

    // 5d. Regression guard: Filesystem.stat omits `size` (undefined) & SafDocumentSaver absent -> MUST fail (never false ok!)
    delete mockCapAndroid.Plugins.SafDocumentSaver;
    mockCapAndroid.Plugins.Filesystem.stat = async () => ({});
    const fakeStatOutcome = await bridge.saveBinaryFile(sampleDocBlob, 'unverified.docx', 'exports');
    assert.equal(
      fakeStatOutcome.ok,
      false,
      'Regression: saveBinaryFile must NEVER return ok:true when Filesystem.stat omits byte size'
    );

    // 5e. Run prepare-android-resources.mjs on extracted real Capacitor Android template
    const extractedAndroid = path.join(tmpBase, 'android-template-sandbox');
    const androidSubdir = path.join(extractedAndroid, 'android');
    fs.mkdirSync(androidSubdir, { recursive: true });
    execFileSync(
      'tar',
      ['-xzf', path.join(projectRoot, 'node_modules/@capacitor/cli/assets/android-template.tar.gz'), '-C', androidSubdir],
      { stdio: 'pipe' }
    );
    // Simulate `npx cap add android` relocating MainActivity to ir.golzar.daftarfani
    const templateMain = path.join(androidSubdir, 'app/src/main/java/com/getcapacitor/myapp/MainActivity.java');
    const appMainDir = path.join(androidSubdir, 'app/src/main/java/ir/golzar/daftarfani');
    fs.mkdirSync(appMainDir, { recursive: true });
    fs.writeFileSync(
      path.join(appMainDir, 'MainActivity.java'),
      'package ir.golzar.daftarfani;\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {}\n'
    );
    fs.rmSync(templateMain);
    fs.symlinkSync(path.join(projectRoot, 'build-resources'), path.join(extractedAndroid, 'build-resources'));
    fs.copyFileSync(path.join(projectRoot, 'package.json'), path.join(extractedAndroid, 'package.json'));
    fs.mkdirSync(path.join(extractedAndroid, 'public'), { recursive: true });
    fs.copyFileSync(path.join(projectRoot, 'public/version.json'), path.join(extractedAndroid, 'public/version.json'));

    execFileSync('node', [path.join(projectRoot, 'scripts/prepare-android-resources.mjs')], {
      cwd: extractedAndroid,
      env: { ...process.env, GITHUB_RUN_NUMBER: '7' },
      stdio: 'pipe',
    });

    const patchedManifest = fs.readFileSync(path.join(androidSubdir, 'app/src/main/AndroidManifest.xml'), 'utf8');
    assert.ok(patchedManifest.includes('android.permission.REQUEST_INSTALL_PACKAGES'));
    assert.ok(patchedManifest.includes('android.permission.WRITE_EXTERNAL_STORAGE'));
    assert.ok(patchedManifest.includes('android.permission.READ_EXTERNAL_STORAGE'));
    assert.ok(patchedManifest.includes('android:requestLegacyExternalStorage="true"'));
    assert.ok(fs.existsSync(path.join(appMainDir, 'SafDocumentSaverPlugin.java')));
    const generatedSafJava = fs.readFileSync(path.join(appMainDir, 'SafDocumentSaverPlugin.java'), 'utf8');
    assert.ok(generatedSafJava.includes('Intent.ACTION_CREATE_DOCUMENT'));
    assert.ok(generatedSafJava.includes('MediaStore.Downloads'));
    assert.ok(generatedSafJava.includes('verifyUriWrittenBytes'));
    const patchedMainJava = fs.readFileSync(path.join(appMainDir, 'MainActivity.java'), 'utf8');
    assert.ok(patchedMainJava.includes('registerPlugin(SafDocumentSaverPlugin.class);'));
    const patchedGradle = fs.readFileSync(path.join(androidSubdir, 'app/build.gradle'), 'utf8');
    assert.ok(patchedGradle.includes(`versionName "${pkg.version}"`));
    assert.ok(patchedGradle.includes('versionCode 104020007'));
    console.log('[5/7] Android Scoped Storage (MediaStore, SAF picker, strict byte-size guard, and native Java/Manifest injection) passed.');

    // =========================================================================
    // 6. Export Generators (Word DOCX, Excel XLSX, Printable PDF/HTML, JSON, ZIP) + Disk Save
    // =========================================================================
    delete mockWindow.Capacitor;
    mockWindow.desktopBridge = {
      isDesktop: true,
      platform: 'win32',
      saveFile: async (payload: any) => saveWinFile({}, payload),
    };

    const exporter = await import('../src/utils/exportEngine.ts');
    const samplePayload = {
      title: 'گزارش آزمایشی پروژه‌های گلزار شهدا',
      subtitle: 'تست یکپارچه خروجی‌ها',
      documentNumber: '1405/09/07-T1',
      date: '2026-11-28',
      letterhead: {
        organizationName: 'سازمان آرامستان‌ها — اداره گلزار شهدا',
        unitName: 'دفتر فنی و عمران',
        subtitle: 'سامانه محلی دفتر فنی',
        showLogo: false,
        showDateAndNumber: true,
        showSignaturesFooter: true,
      },
      narrativeParagraphs: ['پاراگراف اول تست فارسی راست‌به‌چپ برای خروجی رسمی.'],
      summaryRows: [{ label: 'تعداد پروژه', value: '۲ پروژه' }],
      headers: ['عنوان پروژه', 'پیمانکار', 'برآورد (ریال)'],
      rows: [
        ['مرمت سایبان مزارها', 'شرکت عمران نور', '2,500,000,000'],
        ['سنگ‌فرش معبر شرقی', 'پیمانکاری فجر', '1,800,000,000'],
      ],
      notes: 'یادداشت آزمایشی بررسی فرمت',
      signatures: [
        {
          personId: 'p1',
          snapshotFullName: 'مهندس نمونه',
          snapshotRoleTitle: 'مسئول دفتر فنی',
          signedDate: '2026-11-28',
          isSignedConfirmed: true,
          comment: 'تأیید شد',
        },
      ],
    };

    // 6a. Word (.docx)
    const docxOut = await exporter.exportToWordDocx(samplePayload as any, 'word-check');
    assert.equal(docxOut.ok, true);
    assert.ok(docxOut.savedPath && fs.existsSync(docxOut.savedPath));
    const docxBuf = fs.readFileSync(docxOut.savedPath!);
    assert.equal(docxBuf[0], 0x50);
    assert.equal(docxBuf[1], 0x4b);
    const docxZip = await JSZip.loadAsync(docxBuf);
    const wordDocXml = await docxZip.file('word/document.xml')?.async('string');
    assert.ok(wordDocXml && wordDocXml.includes('مرمت سایبان مزارها'));
    assert.ok(wordDocXml.includes('<w:bidi/>'), 'DOCX RTL document must contain <w:bidi/>');
    assert.ok(wordDocXml.includes('<w:jc w:val="right"/>'), 'DOCX RTL document must enforce right alignment');

    // 6b. Excel (.xlsx)
    const xlsxOut = await exporter.exportToExcelXlsx(samplePayload as any, 'excel-check');
    assert.equal(xlsxOut.ok, true);
    assert.ok(xlsxOut.savedPath && fs.existsSync(xlsxOut.savedPath));
    const xlsxZip = await JSZip.loadAsync(fs.readFileSync(xlsxOut.savedPath!));
    const sheetXml = await xlsxZip.file('xl/worksheets/sheet1.xml')?.async('string');
    assert.ok(sheetXml && sheetXml.includes('rightToLeft="1"'));
    assert.ok(xlsxZip.file('xl/styles.xml'));

    // 6c. Printable PDF/HTML (portrait & landscape on Android)
    const landscapeHtml = exporter.buildPrintableReportHtml(samplePayload as any, { orientation: 'landscape' });
    assert.ok(landscapeHtml.includes('A4 landscape'));
    assert.ok(landscapeHtml.includes('dir="rtl"'));
    const htmlOut = await exporter.downloadPrintableReportHtml(samplePayload as any, 'pdf-print-check', {
      orientation: 'landscape',
    });
    assert.equal(htmlOut.ok, true);
    assert.ok(htmlOut.savedPath && fs.existsSync(htmlOut.savedPath));

    // 6d. JSON
    const jsonOut = await exporter.exportToJson({ samplePayload }, 'json-check');
    assert.equal(jsonOut.ok, true);
    assert.ok(jsonOut.savedPath && fs.existsSync(jsonOut.savedPath));
    const parsedJson = JSON.parse(fs.readFileSync(jsonOut.savedPath!, 'utf8'));
    assert.equal(parsedJson.samplePayload.title, samplePayload.title);

    // 6e. Full ZIP backup container write & verify
    const backupZip = new JSZip();
    backupZip.file('backup-data.json', JSON.stringify({ schemaVersion: 2, ok: true }));
    backupZip.folder('attachments')?.file('att_1.bin', Buffer.from('attachment-binary-bytes'));
    const zipBlob = await backupZip.generateAsync({ type: 'blob' });
    const zipOut = await bridge.saveBinaryFile(zipBlob, 'backup-check.zip', 'backups', 'application/zip');
    assert.equal(zipOut.ok, true);
    assert.ok(zipOut.savedPath && fs.existsSync(zipOut.savedPath));
    const loadedBackupZip = await JSZip.loadAsync(fs.readFileSync(zipOut.savedPath!));
    assert.ok(loadedBackupZip.file('backup-data.json'));
    assert.ok(loadedBackupZip.file('attachments/att_1.bin'));

    console.log('[6/7] Export generators (Word DOCX, Excel XLSX, Printable A4 HTML/PDF, JSON, ZIP backup) & structured disk save passed.');

    // =========================================================================
    // 7. Strict Pre-Update Prompt, Build ID Comparison, Changelog, SW Prompt & Anti-Fake-Notice Suite
    // =========================================================================
    delete mockWindow.Capacitor;
    delete mockWindow.desktopBridge;
    const origIndexedDb = (globalThis as any).indexedDB;
    let indexedDbDeleteCalls = 0;
    (globalThis as any).indexedDB = {
      deleteDatabase() {
        indexedDbDeleteCalls += 1;
        throw new Error('IndexedDB must NEVER be deleted during update checks or activation');
      },
    };

    try {
      // 7a. Verify the seven update notes describe this OTA/form repair, not the previous release.
      const publicVersionJson = JSON.parse(
        fs.readFileSync(path.join(projectRoot, 'public/version.json'), 'utf8')
      );
      assert.equal(publicVersionJson.version, '1.4.2');
      assert.equal(publicVersionJson.buildId, 'dev-local', 'The source manifest must remain a non-publishable placeholder; the production build generates the real Build ID.');
      assert.ok(Array.isArray(publicVersionJson.notes) && publicVersionJson.notes.length === 7, 'Expected exactly 7 current changelog items in public/version.json');
      const expectedChangelog = publicVersionJson.notes as string[];
      assert.ok(expectedChangelog.some((n) => n.includes('GitHub Pages')));
      assert.ok(expectedChangelog.some((n) => n.includes('۲۰ ستونه')));
      assert.ok(expectedChangelog.some((n) => n.includes('۱۴ ستونه')));
      assert.ok(expectedChangelog.some((n) => n.includes('پیش‌نمایش چاپ واقعی')));

      // 7b. Verify VitePWA config enforces explicit prompt (registerType: 'prompt', skipWaiting: false, clientsClaim: false)
      //     AND guarantees version.json / update-manifest.json are never precached or served via NavigationRoute
      const viteCfgSource = fs.readFileSync(path.join(projectRoot, 'vite.config.ts'), 'utf8');
      assert.ok(viteCfgSource.includes("registerType: 'prompt'"), "vite.config.ts must use registerType: 'prompt'");
      assert.ok(viteCfgSource.includes('skipWaiting: false'), 'vite.config.ts must disable skipWaiting');
      assert.ok(viteCfgSource.includes('clientsClaim: false'), 'vite.config.ts must disable clientsClaim');
      assert.ok(!viteCfgSource.includes("registerType: 'autoUpdate'"), 'vite.config.ts must NOT use autoUpdate');
      assert.ok(viteCfgSource.includes("'**/version.json'"), 'vite.config.ts must exclude version.json from precaching');
      assert.ok(viteCfgSource.includes("'**/update-manifest.json'"), 'vite.config.ts must exclude update-manifest.json from precaching');
      assert.ok(viteCfgSource.includes('navigateFallbackDenylist'), 'vite.config.ts must exclude version/manifest/SW endpoints from NavigationRoute fallback');
      assert.ok(viteCfgSource.includes("handler: 'NetworkOnly'"), 'vite.config.ts must force NetworkOnly runtimeCaching for version.json & update-manifest.json');
      const appUpdaterSource = fs.readFileSync(path.join(projectRoot, 'src/utils/appUpdater.ts'), 'utf8');
      assert.ok(appUpdaterSource.includes("cache: 'no-store'"), 'appUpdater.ts must fetch version.json with cache: no-store');
      assert.ok(appUpdaterSource.includes('updateServiceWorkerWithTimeout'), 'Service Worker update probe must have a finite timeout');
      assert.ok(appUpdaterSource.includes('timeoutMs: retryOptions?.timeoutMs ?? 5000'), 'Version manifest requests must use a bounded timeout');

      // Verify App.tsx renders Pre-Update Confirmation Modal & Post-Update Changelog Modal with close controls
      const appTsxSource = fs.readFileSync(path.join(projectRoot, 'src/App.tsx'), 'utf8');
      assert.ok(appTsxSource.includes('تأیید پیش از به‌روزرسانی نرم‌افزار'));
      assert.ok(appTsxSource.includes('تأیید و اجرای به‌روزرسانی'));
      assert.ok(appTsxSource.includes('فعلاً انجام نشود'));
      assert.ok(appTsxSource.includes('نرم‌افزار شما با موفقیت به‌روزرسانی شد'));
      assert.ok(appTsxSource.includes('فهرست تغییرات اعمال‌شده در این نسخه:'));
      assert.ok(appTsxSource.includes('متوجه شدم'));
      assert.ok(appTsxSource.includes('aria-label="بستن پنجره تأیید به‌روزرسانی"'));
      assert.ok(appTsxSource.includes('aria-label="بستن پیام تکمیل به‌روزرسانی"'));
      assert.ok(appTsxSource.includes("e.key !== 'Escape'"));
      assert.ok(appTsxSource.includes('!updater.updateHostBlockedReason'));

      // Verify Settings accordions default to collapsed & NativeInstallerActions/Storage/Cleanup sit inside the drawer
      const supportViewSource = fs.readFileSync(
        path.join(projectRoot, 'src/components/support/SupportView.tsx'),
        'utf8'
      );
      assert.ok(supportViewSource.includes('const SettingsAccordion:'));
      assert.ok(supportViewSource.includes('id="system-update-accordion"'));
      assert.ok(supportViewSource.includes('id="system-tools-accordion"'));
      assert.ok(supportViewSource.includes('<NativeInstallerActions embedded />'));
      assert.ok(supportViewSource.includes('useState(false)'));
      assert.ok(supportViewSource.includes('identityAccordionOpen'));
      assert.ok(supportViewSource.includes('authAccordionOpen'));
      for (const relPanel of [
        'src/components/support/AppUpdatePanel.tsx',
        'src/components/support/NativeInstallerActions.tsx',
        'src/components/support/StorageLocationPanel.tsx',
        'src/components/support/DataCleanupPanel.tsx',
        'src/components/support/AppearanceSettingsPanel.tsx',
      ]) {
        const src = fs.readFileSync(path.join(projectRoot, relPanel), 'utf8');
        assert.ok(
          /useState\(false\)/.test(src),
          `${relPanel} must default expanded accordion state to false (collapsed)`
        );
      }
      const appearanceSource = fs.readFileSync(
        path.join(projectRoot, 'src/components/support/AppearanceSettingsPanel.tsx'),
        'utf8'
      );
      assert.ok(appearanceSource.includes('activePresetName'));
      assert.ok(appearanceSource.includes('current.primaryColor'));
      assert.ok(appearanceSource.includes('current.accentColor'));

      // 7c. Fresh storage harness at current build 1.4.2-20261129120000
      mockStorage.clear();
      mockWindow.name = '';
      mockLocationHref = 'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/?updated=9999999999';
      locationEvents.length = 0;

      // Also seed a legacy notice WITHOUT notes & without valid buildId to verify migration removes it!
      mockStorage.setItem(
        'daftar_fani_update_completed_notice',
        JSON.stringify({ version: '1.4.2', buildId: 'dev-local', updatedAt: new Date().toISOString() })
      );

      const currentBuildId = '1.4.2-20261129120000';
      const newerSameVerBuildId = '1.4.2-20261129150000';
      const olderSameVerBuildId = '1.4.2-20261129100000';

      const buildUpdaterVariant = async (suffix: string, ver: string, bId: string) => {
        const outPath = path.join(esmCacheDir, `appUpdater.s7.${suffix}.mjs`);
        await esbuild.build({
          entryPoints: [path.join(projectRoot, 'src/utils/appUpdater.ts')],
          outfile: outPath,
          bundle: true,
          format: 'esm',
          platform: 'node',
          packages: 'external',
          define: {
            __APP_VERSION__: JSON.stringify(ver),
            __APP_BUILD_ID__: JSON.stringify(bId),
          },
          plugins: [
            {
              name: 'stub-virtual-pwa',
              setup(build: any) {
                build.onResolve({ filter: /^virtual:pwa-register$/ }, () => ({
                  path: 'virtual:pwa-register',
                  namespace: 'virtual-pwa-stub',
                }));
                build.onLoad({ filter: /.*/, namespace: 'virtual-pwa-stub' }, () => ({
                  contents: 'export function registerSW() { return async () => {}; }',
                  loader: 'js',
                }));
              },
            },
          ],
        });
        return import(`${outPath}?v=${Date.now()}`);
      };

      const v1Mod = await buildUpdaterVariant('v1', '1.4.2', currentBuildId);
      // Anti-fake-notice guard: bare ?updated=... + legacy invalid notice MUST yield null notice!
      assert.equal(
        v1Mod.getAppUpdateState().updateCompletedNotice,
        null,
        'Legacy notice without notes/valid buildId and bare ?updated= URL must NEVER produce completion modal'
      );

      // 7d. Reject remote manifest with missing or dev-local buildId
      setOnlineFlag(true);
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            version: '1.4.2',
            buildId: 'dev-local',
            builtAt: '2026-11-29T15:00:00Z',
            notes: expectedChangelog,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )) as typeof fetch;
      const devLocalRejected = await v1Mod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(devLocalRejected.status, 'error');
      assert.equal(devLocalRejected.needRefresh, false);
      assert.equal(devLocalRejected.updatePromptOpen, false);
      assert.equal(v1Mod.recordCompletedUpdateNotice('1.4.2', 'dev-local', expectedChangelog), null);

      // Reject missing buildId
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({ version: '1.4.3', notes: expectedChangelog }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )) as typeof fetch;
      const missingBuildRejected = await v1Mod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(missingBuildRejected.status, 'error');
      assert.equal(missingBuildRejected.needRefresh, false);
      assert.equal(missingBuildRejected.updatePromptOpen, false);

      // 7e. Reject older version (1.4.1) & older buildId on same version
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({ version: '1.4.1', buildId: '1.4.1-20261129150000', notes: expectedChangelog }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )) as typeof fetch;
      const olderVerRejected = await v1Mod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(olderVerRejected.status, 'error');
      assert.equal(olderVerRejected.needRefresh, false);
      assert.equal(olderVerRejected.updatePromptOpen, false);

      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({ version: '1.4.2', buildId: olderSameVerBuildId, notes: expectedChangelog }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )) as typeof fetch;
      const olderBuildRejected = await v1Mod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(olderBuildRejected.status, 'error');
      assert.equal(olderBuildRejected.needRefresh, false);
      assert.equal(olderBuildRejected.updatePromptOpen, false);

      // 7f. Same version (1.4.2) & identical buildId -> up-to-date with exact Persian message
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            version: '1.4.2',
            buildId: currentBuildId,
            builtAt: '2026-11-29T12:00:00Z',
            notes: expectedChangelog,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )) as typeof fetch;
      const identicalState = await v1Mod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(identicalState.status, 'up-to-date');
      assert.equal(identicalState.needRefresh, false);
      assert.equal(identicalState.updatePromptOpen, false);
      assert.equal(
        identicalState.statusMessage,
        'نسخه بررسی شد؛ فایل جدیدی برای دریافت وجود ندارد'
      );

      // 7g. Same version (1.4.2) & newer valid buildId -> detects update, opens pre-update confirmation modal WITHOUT reloading
      locationEvents.length = 0;
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            version: '1.4.2',
            buildId: newerSameVerBuildId,
            builtAt: '2026-11-29T15:00:00Z',
            notes: expectedChangelog,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )) as typeof fetch;
      const detectedState = await v1Mod.applyUnifiedAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json'
      );
      assert.equal(detectedState.status, 'update-available');
      assert.equal(detectedState.needRefresh, true);
      assert.equal(detectedState.updatePromptOpen, true);
      assert.equal(detectedState.remoteVersion, '1.4.2');
      assert.equal(detectedState.remoteBuildId, newerSameVerBuildId);
      assert.equal(detectedState.remoteBuiltAt, '2026-11-29T15:00:00Z');
      assert.deepEqual(detectedState.remoteNotes, expectedChangelog);
      assert.equal(detectedState.currentVersion, '1.4.2');
      assert.equal(detectedState.currentBuildId, currentBuildId);
      assert.equal(locationEvents.length, 0, 'Pre-update check must NEVER reload automatically before explicit user confirmation');

      // 7h. Cancel / Defer ("فعلاً انجام نشود") -> closes modal, persists suppression across reload, preserves old build
      v1Mod.dismissPreUpdatePrompt();
      assert.equal(v1Mod.getAppUpdateState().updatePromptOpen, false);
      assert.equal(v1Mod.getAppUpdateState().needRefresh, true);
      assert.equal(v1Mod.getAppUpdateState().updateCompletedNotice, null);
      assert.equal(locationEvents.length, 0);

      const persistedAfterDismissMod = await buildUpdaterVariant('v1dismissed', '1.4.2', currentBuildId);
      const afterDismissSilentCheck = await persistedAfterDismissMod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { silentOnError: true, maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(
        afterDismissSilentCheck.updatePromptOpen,
        false,
        'Dismissed pre-update prompt must stay suppressed across reloads on background checks'
      );

      // Reopen prompt and explicitly confirm ("تأیید و اجرای به‌روزرسانی")
      v1Mod.openPreUpdatePrompt();
      assert.equal(v1Mod.getAppUpdateState().updatePromptOpen, true);
      await v1Mod.confirmAndApplyAppUpdate();
      assert.ok(
        locationEvents.some((ev) => ev.startsWith('replace:') && ev.includes('updated=')),
        'Explicit confirmation must execute activation reload'
      );

      // 7i. Reload on OLD build (activation failed / host still serving old bundle) -> Circuit breaker stops infinite loop & emits NO false completion notice!
      const failedReloadSameBuild = await buildUpdaterVariant('sameold', '1.4.2', currentBuildId);
      const sameBuildState = failedReloadSameBuild.getAppUpdateState();
      assert.equal(
        sameBuildState.updateCompletedNotice,
        null,
        'Reloading on the exact same old buildId must NEVER emit false update completion modal'
      );
      assert.ok(
        sameBuildState.updateHostBlockedReason && sameBuildState.updateHostBlockedReason.length > 0,
        'Same-build reload circuit breaker must explain why re-prompting halted'
      );
      assert.notEqual(
        sameBuildState.status,
        'error',
        'Circuit breaker should remain calm idle/info state and never show network troubleshooting error'
      );
      assert.equal(
        sameBuildState.lastUpdateActionAt,
        null,
        'Failed same-build reload must NOT leave a fake lastUpdateActionAt timestamp'
      );

      const postLoopCheckState = await failedReloadSameBuild.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { silentOnError: true, maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(postLoopCheckState.needRefresh, false, 'Circuit breaker must prevent infinite needRefresh loop');
      assert.equal(postLoopCheckState.updatePromptOpen, false, 'Circuit breaker must keep modal closed after same-build reload');
      assert.equal(postLoopCheckState.status, 'up-to-date');
      assert.ok(postLoopCheckState.updateHostBlockedReason);

      // 7i-2. Verify dev-local build does not run automatic startup modal loop
      let devLocalFetchCalls = 0;
      const origFetchBeforeDevLocal = globalThis.fetch;
      globalThis.fetch = (async () => {
        devLocalFetchCalls += 1;
        return new Response(
          JSON.stringify({
            version: '1.4.2',
            buildId: newerSameVerBuildId,
            builtAt: '2026-11-29T15:00:00Z',
            notes: expectedChangelog,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }) as typeof fetch;
      const devLocalMod = await buildUpdaterVariant('devlocal', '1.4.2', 'dev-local');
      devLocalMod.initAppUpdater();
      assert.equal(devLocalMod.getAppUpdateState().updatePromptOpen, false);
      assert.equal(devLocalFetchCalls, 0);

      // 7i-3. Explicit manual check (silentOnError: false) recovers cleanly even after same-build reload circuit breaker
      const manualRetryAfterLoop = await failedReloadSameBuild.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { silentOnError: false, maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(manualRetryAfterLoop.needRefresh, true, 'Manual update check must allow retrying after CDN cache clears');
      assert.equal(manualRetryAfterLoop.updatePromptOpen, true);
      assert.equal(manualRetryAfterLoop.updateHostBlockedReason, null);

      // 7i-4. A dev-local source manifest must fail closed; raw/API source files are not release mirrors
      // because only the GitHub Pages build emits the authoritative timestamped dist/version.json.
      const staleMirrorMod = await buildUpdaterVariant('stalemirror', '1.4.2', currentBuildId);
      let staleManifestCalls = 0;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        staleManifestCalls += 1;
        const url = String(input);
        assert.ok(url.includes('github.io'), 'Release checks must use the configured Pages manifest only');
        return new Response(
          JSON.stringify({ version: '1.4.2', buildId: 'dev-local', builtAt: '2026-11-29T10:00:00Z', notes: expectedChangelog }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }) as typeof fetch;
      const rejectedStaleState = await staleMirrorMod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(rejectedStaleState.status, 'error');
      assert.equal(rejectedStaleState.needRefresh, false);
      assert.equal(rejectedStaleState.usedFallback, false);
      assert.equal(rejectedStaleState.remoteBuildId, 'dev-local');
      assert.equal(staleManifestCalls, 1, 'The updater must not serially probe stale raw/API mirrors');

      // 7i-5. SW prompt parity: onNeedRefresh with matching remote buildId surfaces update-available WITHOUT auto-reloading
      locationEvents.length = 0;
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({ version: '1.4.2', buildId: currentBuildId, builtAt: '2026-11-29T12:00:00Z', notes: expectedChangelog }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )) as typeof fetch;
      const swPromptMod = await buildUpdaterVariant('swprompt', '1.4.2', currentBuildId);
      const swPromptState = await swPromptMod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { silentOnError: true, fromSwNeedRefresh: true, maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      assert.equal(swPromptState.status, 'update-available');
      assert.equal(swPromptState.needRefresh, true);
      assert.equal(locationEvents.length, 0, 'SW onNeedRefresh must NEVER auto-reload before user confirmation');

      globalThis.fetch = origFetchBeforeDevLocal;

      // Re-run explicit detect + confirm to simulate genuine activation onto NEW buildId
      await v1Mod.checkForAppUpdate(
        'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
        { maxRetries: 0, baseDelayMs: 1, maxDelayMs: 1 }
      );
      await v1Mod.openPreUpdatePrompt();
      await v1Mod.confirmAndApplyAppUpdate();
      const genuineActivatedMod = await buildUpdaterVariant('v2', '1.4.2', newerSameVerBuildId);
      const notice = genuineActivatedMod.getAppUpdateState().updateCompletedNotice;
      assert.ok(notice, 'Genuine new build activation must present post-update completion notice');
      assert.equal(notice.version, '1.4.2');
      assert.equal(notice.buildId, newerSameVerBuildId);
      assert.equal(notice.builtAt, '2026-11-29T15:00:00Z');
      assert.ok(Date.parse(notice.updatedAt) > 0);
      assert.deepEqual(notice.notes, expectedChangelog);
      assert.equal(genuineActivatedMod.getAppUpdateState().updateHostBlockedReason, null);

      // 7j. Persistence after page Refresh/Reopen UNTIL user clicks "متوجه شدم"
      const persistedAfterRefresh = await buildUpdaterVariant('v2refresh', '1.4.2', newerSameVerBuildId);
      assert.ok(persistedAfterRefresh.getAppUpdateState().updateCompletedNotice);
      assert.deepEqual(
        persistedAfterRefresh.getAppUpdateState().updateCompletedNotice?.notes,
        expectedChangelog
      );

      persistedAfterRefresh.dismissUpdateCompletedNotice();
      assert.equal(persistedAfterRefresh.getAppUpdateState().updateCompletedNotice, null);
      const afterAckReload = await buildUpdaterVariant('v2acked', '1.4.2', newerSameVerBuildId);
      assert.equal(afterAckReload.getAppUpdateState().updateCompletedNotice, null);

      // 7k. Verify IndexedDB was NEVER touched across the entire update flow
      assert.equal(indexedDbDeleteCalls, 0, 'IndexedDB must remain completely untouched');

      console.log('[7/8] Pre-update loop circuit breaker, persisted dismiss, close controls, Settings accordions, dev-local guard, changelog accuracy, SW prompt config, anti-fake-notice & IndexedDB preservation passed.');
    } finally {
      if (origIndexedDb !== undefined) (globalThis as any).indexedDB = origIndexedDb;
      else delete (globalThis as any).indexedDB;
    }

    // =========================================================================
    // 8. Zero-Sample Clean Start, Legacy Scrub & JSON Sync Protection Suite
    // =========================================================================
    {
      const seedDataMod = await import('../src/db/seedData.ts');
      const formatMod = await import('../src/utils/format.ts');

      // 8a. createSampleDataset returns 0 records & default settings start with sampleDataInitialized = true
      const emptySamples = seedDataMod.createSampleDataset('dev-a');
      assert.equal(emptySamples.projects.length, 0);
      assert.equal(emptySamples.budgets.length, 0);
      assert.equal(emptySamples.payments.length, 0);
      assert.equal(emptySamples.proposals.length, 0);
      assert.equal(emptySamples.actions.length, 0);
      assert.equal(emptySamples.documents.length, 0);
      assert.equal(emptySamples.people.length, 0);
      assert.equal(emptySamples.formSubmissions.length, 0);
      assert.equal(seedDataMod.createDefaultSettings().sampleDataInitialized, true);

      // 8b. Built-in reference templates on two clean devices produce IDENTICAL fingerprints (0 false conflicts)
      const refsA = seedDataMod.createReferenceFormTemplates('device-A');
      const refsB = seedDataMod.createReferenceFormTemplates('device-B').map((tpl) => ({
        ...tpl,
        createdAt: '2026-05-10T08:30:00.000Z',
        updatedAt: '2026-05-11T09:45:00.000Z',
        updatedByDevice: 'device-B',
      }));
      assert.equal(refsA.length, 2);
      for (let i = 0; i < refsA.length; i++) {
        assert.equal(
          formatMod.computeRecordFingerprint(refsA[i] as unknown as Record<string, unknown>),
          formatMod.computeRecordFingerprint(refsB[i] as unknown as Record<string, unknown>),
          'Reference form templates with different timestamps/device metadata must have identical fingerprints'
        );
      }

      // 8c. Bundle real database.ts + backupSync.ts against an in-memory IDB shim
      const bundledDbPath = path.join(esmCacheDir, 'dbAndSync.test.mjs');
      const idbStubPlugin = {
        name: 'in-memory-idb-stub',
        setup(build: any) {
          build.onResolve({ filter: /^idb$/ }, () => ({
            path: 'idb',
            namespace: 'in-memory-idb',
          }));
          build.onLoad({ filter: /.*/, namespace: 'in-memory-idb' }, () => ({
            contents: `
              const stores = new Map();
              export function __resetMemDb() { stores.clear(); }
              export async function openDB(_name, _ver, opts) {
                const dbApi = {
                  objectStoreNames: { contains: (n) => stores.has(n) },
                  createObjectStore: (n) => { if (!stores.has(n)) stores.set(n, new Map()); return {}; },
                  getAll: async (n) => Array.from((stores.get(n) || new Map()).values()),
                  get: async (n, k) => (stores.get(n) || new Map()).get(k),
                  put: async (n, v) => { if (!stores.has(n)) stores.set(n, new Map()); stores.get(n).set(v.id, v); return v.id; },
                  delete: async (n, k) => { (stores.get(n) || new Map()).delete(k); },
                  transaction: (names) => {
                    const list = Array.isArray(names) ? names : [names];
                    const makeStore = (n) => {
                      if (!stores.has(n)) stores.set(n, new Map());
                      const map = stores.get(n);
                      return {
                        put: async (v) => { map.set(v.id, v); },
                        delete: async (k) => { map.delete(k); },
                        clear: async () => { map.clear(); },
                      };
                    };
                    return {
                      store: makeStore(list[0]),
                      objectStore: (n) => makeStore(n),
                      done: Promise.resolve(),
                    };
                  },
                };
                if (opts && typeof opts.upgrade === 'function') opts.upgrade(dbApi);
                return dbApi;
              }
            `,
            loader: 'js',
          }));
        },
      };

      const harnessEntry = path.join(esmCacheDir, 'dbSyncEntry.ts');
      fs.writeFileSync(
        harnessEntry,
        `
        export * from ${JSON.stringify(path.join(projectRoot, 'src/db/database.ts'))};
        export * from ${JSON.stringify(path.join(projectRoot, 'src/utils/backupSync.ts'))};
        export { __resetMemDb } from 'idb';
        `,
        'utf8'
      );
      await esbuild.build({
        entryPoints: [harnessEntry],
        outfile: bundledDbPath,
        bundle: true,
        format: 'esm',
        platform: 'node',
        packages: 'external',
        plugins: [idbStubPlugin],
      });
      const dbSync = await import(bundledDbPath);

      // Fresh DB starts with ZERO operational records and 2 reference templates
      dbSync.__resetMemDb();
      await dbSync.initializeDatabase();
      await dbSync.seedSampleRecords('device-A');
      const cleanData = await dbSync.loadAllData();
      assert.equal(cleanData.projects.length, 0);
      assert.equal(cleanData.budgets.length, 0);
      assert.equal(cleanData.payments.length, 0);
      assert.equal(cleanData.proposals.length, 0);
      assert.equal(cleanData.actions.length, 0);
      assert.equal(cleanData.documents.length, 0);
      assert.equal(cleanData.progressStatements.length, 0);
      assert.equal(cleanData.people.length, 0);
      assert.equal(cleanData.formSubmissions.length, 0);
      assert.equal(cleanData.activities.length, 0);
      assert.equal(cleanData.snapshots.length, 0);
      assert.equal(cleanData.formTemplates.length, 2);

      // Inject legacy residual sample records + real user records -> startup scrub deletes ONLY sample records!
      const db = await dbSync.getDB();
      await db.put('projects', { id: 'smp_proj_1', title: 'پروژه آزمایشی قدیمی', isSample: true, updatedAt: '2026-01-01T00:00:00Z' });
      await db.put('projects', { id: 'proj_real_1', title: 'پروژه واقعی مزار', isSample: false, updatedAt: '2026-11-29T01:00:00Z' });
      await db.put('budgets', { id: 'bud_smp_proj_2', projectId: 'smp_proj_2', approvedCredit: 100 }); // Legacy ID without isSample flag!
      await db.put('attachments', {
        id: 'att_smp_linked',
        fileName: 'old-sample.pdf',
        mimeType: 'application/pdf',
        size: 4,
        data: new Blob(['test']),
        projectId: 'smp_proj_1',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        updatedByDevice: 'old',
      });
      await db.put('activities', { id: 'log_smp', timestamp: '2026-01-01T00:00:00Z', entityType: 'backup', entityId: 'sample_init', action: 'ثبت', summary: 'نمونه', deviceId: 'old' });
      await db.put('activities', { id: 'log_real', timestamp: '2026-11-29T01:00:00Z', entityType: 'project', entityId: 'proj_real_1', action: 'ثبت', summary: 'واقعی', deviceId: 'dev-A' });
      await db.put('snapshots', {
        id: 'snap_sample_only',
        createdAt: '2026-01-01T00:00:00Z',
        reason: 'old sample',
        data: { projects: [{ id: 'smp_proj_1', isSample: true }], budgets: [], payments: [], proposals: [], actions: [], documents: [], people: [], formSubmissions: [], formTemplates: [], attachments: [] },
      });
      await db.put('snapshots', {
        id: 'snap_real_user',
        createdAt: '2026-11-29T01:00:00Z',
        reason: 'real backup',
        data: { projects: [{ id: 'proj_real_1', isSample: false }], budgets: [], payments: [], proposals: [], actions: [], documents: [], people: [], formSubmissions: [], formTemplates: [], attachments: [] },
      });

      await dbSync.initializeDatabase();
      const afterScrub = await dbSync.loadAllData();
      assert.deepEqual(afterScrub.projects.map((p: any) => p.id), ['proj_real_1']);
      assert.equal(afterScrub.budgets.length, 0);
      assert.equal(afterScrub.attachments.length, 0);
      assert.deepEqual(afterScrub.activities.map((a: any) => a.id), ['log_real']);
      assert.deepEqual(afterScrub.snapshots.map((s: any) => s.id), ['snap_real_user']);

      // Verify JSON export strips sample data if present & JSON import blocks legacy sample records + causes 0 false conflicts on ref forms
      await db.put('projects', { id: 'smp_proj_sneaky', title: 'باقی‌مانده', isSample: true });
      const exportedPkg = await dbSync.buildSyncPackage('device-A', 'سیستم ۱', true, true);
      assert.deepEqual(exportedPkg.records.projects.map((p: any) => p.id), ['proj_real_1']);

      // Simulate receiving a JSON file from an un-updated peer containing legacy sample records + differing timestamps on reference forms + 1 real project
      const incomingFromOldDevice = {
        schemaVersion: 2,
        exportedAt: '2026-11-29T02:00:00Z',
        sourceDeviceId: 'device-old',
        sourceDeviceName: 'دستگاه قدیمی',
        records: {
          projects: [
            { id: 'smp_proj_legacy', title: 'نمونه قدیمی بدون فلگ' },
            { id: 'proj_real_peer', title: 'پروژه واقعی دستگاه مقابل', updatedAt: '2026-11-29T02:00:00Z', updatedByDevice: 'device-old' },
          ],
          budgets: [{ id: 'bud_smp_proj_legacy', projectId: 'smp_proj_legacy', approvedCredit: 999 }],
          payments: [{ id: 'pay_smp_9', projectId: 'smp_proj_legacy', amount: 50 }],
          proposals: [],
          actions: [],
          documents: [],
          progressStatements: [],
          people: [{ id: 'per_smp_1', fullName: 'شخص آزمایشی' }],
          formTemplates: refsB,
          formSubmissions: [],
        },
        attachmentsMeta: [
          {
            id: 'att_smp_1',
            fileName: 'sample.pdf',
            mimeType: 'application/pdf',
            size: 3,
            projectId: 'smp_proj_legacy',
            base64Data: Buffer.from('abc').toString('base64'),
          },
        ],
        golzarImages: [],
        projectImages: [],
      };

      const analysis = await dbSync.analyzeIncomingSyncPackage(incomingFromOldDevice);
      assert.ok(analysis.ignoredSampleCount >= 5, `Expected legacy sample records + linked attachment to be blocked, got ${analysis.ignoredSampleCount}`);
      assert.equal(analysis.conflicts.length, 0, 'Reference templates must NOT raise false sync conflicts across clean devices');
      assert.equal(analysis.identicalCount, 2, 'Both built-in reference forms must match identically');
      assert.deepEqual(
        analysis.newRecords.map((item: any) => item.record.id),
        ['proj_real_peer'],
        'Only genuine peer user record may be admitted for import approval'
      );
      assert.equal(analysis.newAttachments.length, 0, 'Sample-linked attachment must be blocked');

      // Remove SupportView / DataCleanupPanel reload-sample button regression check
      const cleanupPanelSrc = fs.readFileSync(path.join(projectRoot, 'src/components/support/DataCleanupPanel.tsx'), 'utf8');
      assert.ok(!cleanupPanelSrc.includes('بارگذاری مجدد داده‌های نمونه آزمایشی'));
      assert.ok(!fs.readFileSync(path.join(projectRoot, 'src/components/support/SupportView.tsx'), 'utf8').includes('بارگذاری مجدد داده‌های نمونه آزمایشی'));

      console.log('[8/8] Zero-sample startup scrub, clean DB initialization, reference template fingerprint parity & JSON sample blocking passed.');
      console.log('ALL OTA, EXPORT & ZERO-SAMPLE VERIFICATION CHECKS PASSED (8/8 suites).');
    }

    await new Promise<void>((resolve) => server.close(() => resolve()));
  } finally {
    globalThis.fetch = origFetch;
    if (origWindow !== undefined) (globalThis as any).window = origWindow;
    else delete (globalThis as any).window;
    if (origLocalStorage !== undefined) (globalThis as any).localStorage = origLocalStorage;
    else delete (globalThis as any).localStorage;
    try {
      if (origNavigator !== undefined) {
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNavigator });
      }
    } catch {
      // Ignore non-configurable restore
    }
    fs.rmSync(tmpBase, { recursive: true, force: true });
    fs.rmSync(path.join(projectRoot, 'node_modules', '.cache', 'verify-ota-tmp'), {
      recursive: true,
      force: true,
    });
  }
}

runTests().catch((err) => {
  console.error('OTA & Export verification FAILED:', err);
  process.exit(1);
});
