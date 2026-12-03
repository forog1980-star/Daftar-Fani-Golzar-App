import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const REQUIRED_AISTUDIO_ASSETS = new Set([
  'assets/aistudio/_______________300x_15082119.png',
  'assets/aistudio/1399010310022700199606710_b718659f.jpg',
  'assets/aistudio/13990103100351813199607010_346d4cc5.jpg',
  'assets/aistudio/610385_760_03f433ca.jpg',
  'assets/aistudio/610270_243_c9627e8e.jpg',
]);

const UNUSED_AISTUDIO_GLOB_IGNORES = [
  'assets/aistudio/b4e83694-*',
  'assets/aistudio/Screenshot_*',
  'assets/aistudio/1795814635832_*',
  'assets/aistudio/golzar-icon-512_*',
];

export default defineConfig(() => {
  const isNativeBuild = process.env.NATIVE_BUILD === 'true';
  const base = isNativeBuild
    ? './'
    : process.env.GITHUB_PAGES === 'true'
      ? '/Daftar-Fani-Golzar-App/'
      : '/';
  const rootPackage = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf-8')
  ) as { version?: string };
  const appVersion = String(rootPackage.version || '').trim();
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(appVersion)) {
    throw new Error(`Invalid canonical app version in package.json: ${appVersion || '(empty)'}`);
  }
  let buildTimestamp = new Date().toISOString();
  let buildId = `${appVersion}-${buildTimestamp.replace(/[-:TZ.]/g, '').slice(0, 14)}`;
  let inheritedParentMeta: {
    commitSha?: string;
    commitSubject?: string;
    notes?: string[];
  } | null = null;
  const parentVersionPath = path.resolve(import.meta.dirname, 'dist/version.json');
  if (isNativeBuild && fs.existsSync(parentVersionPath)) {
    try {
      const parentStat = fs.statSync(parentVersionPath);
      const ageMs = Date.now() - parentStat.mtimeMs;
      const parentMeta = JSON.parse(fs.readFileSync(parentVersionPath, 'utf-8')) as {
        version?: string;
        buildId?: string;
        builtAt?: string;
        commitSha?: string;
        commitSubject?: string;
        notes?: string[];
      };
      if (
        ageMs >= 0 &&
        ageMs < 30 * 60 * 1000 &&
        parentMeta.version === appVersion &&
        typeof parentMeta.buildId === 'string' &&
        parentMeta.buildId !== 'dev-local' &&
        typeof parentMeta.builtAt === 'string'
      ) {
        buildId = parentMeta.buildId;
        buildTimestamp = parentMeta.builtAt;
        inheritedParentMeta = {
          commitSha: typeof parentMeta.commitSha === 'string' ? parentMeta.commitSha : undefined,
          commitSubject:
            typeof parentMeta.commitSubject === 'string' ? parentMeta.commitSubject : undefined,
          notes: Array.isArray(parentMeta.notes)
            ? parentMeta.notes.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
            : undefined,
        };
      }
    } catch {
      // Fall back to current build timestamp
    }
  }
  let resolvedOutDir = path.resolve(import.meta.dirname, 'dist');

  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        disable: isNativeBuild,
        registerType: 'prompt',
        includeAssets: [
          'favicon.ico',
          'favicon-32x32.png',
          'apple-touch-icon.png',
          'app-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: base,
          name: 'دفتر فنی اداره گلزار شهدا',
          short_name: 'دفتر فنی',
          description: 'نرم‌افزار مدیریت امور دفتر فنی اداره گلزار شهدا با معماری Local-First و قابلیت آفلاین',
          lang: 'fa',
          dir: 'rtl',
          theme_color: '#F7F3E9',
          background_color: '#F7F3E9',
          display: 'standalone',
          start_url: base,
          scope: base,
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: false,
          clientsClaim: false,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,png,jpg,jpeg,svg,woff,woff2}'],
          globIgnores: [
            '**/version.json',
            '**/update-manifest.json',
            'native-bundle/**',
            ...UNUSED_AISTUDIO_GLOB_IGNORES,
          ],
          navigateFallbackDenylist: [
            /\/version\.json(?:\?.*)?$/i,
            /\/update-manifest\.json(?:\?.*)?$/i,
            /\/native-bundle\//i,
            /\/(?:sw|workbox-[^/]+)\.js(?:\?.*)?$/i,
            /\/manifest\.webmanifest(?:\?.*)?$/i,
          ],
          runtimeCaching: [
            {
              urlPattern: /\/(?:version|update-manifest)\.json(?:\?.*)?$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/native-bundle\/.*/i,
              handler: 'NetworkOnly',
            },
          ],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Emit fresh version.json + update-manifest.json so Chrome PWA, Windows Desktop, and Android APK can all self-update cleanly
      {
        name: 'emit-version-manifest',
        apply: 'build',
        configResolved(config) {
          resolvedOutDir = path.resolve(config.root, config.build.outDir);
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = resolvedOutDir;
          if (fs.existsSync(distDir)) {
            let baseNotes: string[] = [];
            try {
              const pubVersionPath = path.resolve(import.meta.dirname, 'public/version.json');
              if (fs.existsSync(pubVersionPath)) {
                const parsed = JSON.parse(fs.readFileSync(pubVersionPath, 'utf-8'));
                if (Array.isArray(parsed.notes)) baseNotes = parsed.notes;
              }
            } catch {
              baseNotes = [];
            }

            const formatConventionalCommitPersian = (sha: string, subject: string): string => {
              const match = subject.match(/^([a-zA-Z]+)(?:\([^)]+\))?:\s*(.+)$/);
              if (!match) {
                return `تغییر منتشرشده (${sha}): ${subject}`;
              }
              const type = match[1].toLowerCase();
              const rest = match[2].trim();
              const labelMap: Record<string, string> = {
                feat: 'افزودن قابلیت جدید',
                fix: 'رفع اشکال و بهبود پایداری',
                style: 'بهبود ظاهر، چیدمان و خوانایی',
                refactor: 'بهینه‌سازی ساختار کد و عملکرد',
                perf: 'افزایش سرعت و بهینه‌سازی عملکرد',
                chore: 'به‌روزرسانی نگهداری و پیکربندی',
                docs: 'به‌روزرسانی مستندات',
                test: 'تکمیل بررسی‌ها و تست‌های کنترل کیفیت',
              };
              const persianPrefix = labelMap[type] || 'تغییر منتشرشده';
              return `${persianPrefix} (${sha}): ${rest}`;
            };

            const describeChangedAreas = (changedFiles: string[]): string[] => {
              const areaSet = new Set<string>();
              for (const file of changedFiles) {
                const norm = file.replace(/\\/g, '/');
                if (
                  norm === 'src/index.css' ||
                  norm.includes('JalaliDateInput') ||
                  norm.includes('AppearanceSettingsPanel')
                ) {
                  areaSet.add('بهبود ظاهر، فاصله ردیف‌ها و حاشیه جداول و فرم‌های ثبت داده');
                } else if (
                  norm.includes('appUpdater') ||
                  norm.includes('AppUpdatePanel') ||
                  norm.includes('networkStatus') ||
                  norm === 'electron/main.cjs' ||
                  norm === 'vite.config.ts'
                ) {
                  areaSet.add('بهبود سامانه به‌روزرسانی، جلوگیری از تکرار پیام تغییرات و همگام‌سازی نسخه ویندوز و وب');
                } else if (norm.includes('components/budget/')) {
                  areaSet.add('به‌روزرسانی بخش بودجه، اعتبارات و فرم‌های پیشنهادی/پیگیری');
                } else if (norm.includes('components/dashboard/')) {
                  areaSet.add('به‌روزرسانی داشبورد و نمودارهای تحلیلی');
                } else if (norm.includes('components/projects/')) {
                  areaSet.add('به‌روزرسانی بخش پرونده‌ها، پروژه‌ها و صورت‌وضعیت‌ها');
                } else if (norm.includes('components/documents/')) {
                  areaSet.add('به‌روزرسانی بخش اسناد، مکاتبات و فرم‌ساز');
                } else if (norm.includes('components/actions/')) {
                  areaSet.add('به‌روزرسانی بخش اقدامات و پیگیری‌ها');
                } else if (norm.includes('components/reports/') || norm.includes('exportEngine')) {
                  areaSet.add('به‌روزرسانی گزارش‌ها و خروجی‌های رسمی');
                } else if (norm.includes('components/layout/') || norm === 'src/App.tsx') {
                  areaSet.add('به‌روزرسانی ناوبری و ساختار پنجره‌های برنامه');
                } else if (norm.includes('components/support/')) {
                  areaSet.add('به‌روزرسانی بخش تنظیمات و ابزارهای پشتیبانی');
                } else if (norm.includes('src/db/') || norm.includes('backupSync')) {
                  areaSet.add('به‌روزرسانی پایگاه‌داده محلی و پشتیبان‌گیری');
                }
              }
              return Array.from(areaSet);
            };

            // Automatically emit ONLY this exact release's fresh commit changes (never re-appending
            // all old historical bullets from public/version.json on every new deployment).
            let commitSha: string | undefined = inheritedParentMeta?.commitSha;
            let commitSubject: string | undefined = inheritedParentMeta?.commitSubject;
            let notes: string[] =
              inheritedParentMeta?.notes && inheritedParentMeta.notes.length > 0
                ? [...inheritedParentMeta.notes]
                : [];

            if (notes.length === 0) {
              const liveCommitNotes: string[] = [];
              try {
                const rawGitLog = execFileSync(
                  'git',
                  ['log', '-n', '1', '--no-merges', '--pretty=format:%h|%s'],
                  {
                    cwd: import.meta.dirname,
                    encoding: 'utf-8',
                    timeout: 3000,
                    stdio: ['ignore', 'pipe', 'ignore'],
                  }
                ).trim();

                if (rawGitLog) {
                  const firstLine = rawGitLog.split(/\r?\n/)[0]?.trim() || '';
                  const sepIdx = firstLine.indexOf('|');
                  if (sepIdx > 0) {
                    const sha = firstLine.slice(0, sepIdx).trim();
                    const subject = firstLine.slice(sepIdx + 1).trim();
                    if (subject && !/^merge\b/i.test(subject)) {
                      commitSha = sha;
                      commitSubject = subject;
                      liveCommitNotes.push(formatConventionalCommitPersian(sha, subject));
                    }
                  }
                }

                if (commitSha) {
                  const rawChangedFiles = execFileSync(
                    'git',
                    ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'],
                    {
                      cwd: import.meta.dirname,
                      encoding: 'utf-8',
                      timeout: 3000,
                      stdio: ['ignore', 'pipe', 'ignore'],
                    }
                  ).trim();
                  if (rawChangedFiles) {
                    const changedFiles = rawChangedFiles
                      .split(/\r?\n/)
                      .map((f) => f.trim())
                      .filter(Boolean);
                    for (const areaNote of describeChangedAreas(changedFiles)) {
                      if (!liveCommitNotes.includes(areaNote)) {
                        liveCommitNotes.push(areaNote);
                      }
                    }
                  }
                }
              } catch {
                // Ignore when building outside a git checkout
              }

              notes = liveCommitNotes.length > 0 ? liveCommitNotes : baseNotes;
            }

            const versionPayload = {
              version: appVersion,
              buildId,
              builtAt: buildTimestamp,
              ...(commitSha ? { commitSha } : {}),
              ...(commitSubject ? { commitSubject } : {}),
              notes,
            };
            fs.writeFileSync(
              path.resolve(distDir, 'version.json'),
              JSON.stringify(versionPayload, null, 2),
              'utf-8'
            );

            // Collect all relative files in outDir for atomic Native OTA updates (Windows Electron & Android Capacitor)
            const collectedFiles: string[] = [];
            const walk = (dir: string, prefix = '') => {
              for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
                if (
                  rel === 'update-manifest.json' ||
                  rel === 'native-bundle' ||
                  rel.startsWith('native-bundle/') ||
                  (rel.startsWith('assets/aistudio/') && !REQUIRED_AISTUDIO_ASSETS.has(rel)) ||
                  /^sw\.js$/i.test(rel) ||
                  /^registerSW\.js$/i.test(rel) ||
                  /^workbox-.*\.js$/i.test(rel)
                ) {
                  continue;
                }
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                  walk(full, rel);
                } else if (entry.isFile()) {
                  collectedFiles.push(rel);
                }
              }
            };
            walk(distDir);
            collectedFiles.sort();

            const fileHashes = Object.fromEntries(
              collectedFiles.map((rel) => [
                rel,
                createHash('sha256')
                  .update(fs.readFileSync(path.resolve(distDir, rel)))
                  .digest('hex'),
              ])
            );

            fs.writeFileSync(
              path.resolve(distDir, 'update-manifest.json'),
              JSON.stringify(
                {
                  version: appVersion,
                  buildId,
                  builtAt: buildTimestamp,
                  base,
                  notes,
                  files: collectedFiles,
                  fileHashes,
                },
                null,
                2
              ),
              'utf-8'
            );
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
