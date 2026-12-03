import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  blobToBase64Raw,
  detectRuntimePlatform,
  invokeCapacitorPlugin,
} from './platformBridge';
import {
  evaluateUpdateConnectivity,
  readNavigatorOnlineStatus,
} from './networkStatus';

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'update-available'
  | 'updating'
  | 'offline'
  | 'error';

export type UpdateStage =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'update-available'
  | 'downloading'
  | 'verifying-integrity'
  | 'ready-to-activate'
  | 'succeeded'
  | 'failed';

export type UpdateErrorCategory =
  | 'invalid-url'
  | 'offline'
  | 'network'
  | 'cors'
  | 'http'
  | 'json'
  | 'sw'
  | null;

export interface VerifiedReleaseAsset {
  name: string;
  downloadUrl: string;
  sizeBytes: number;
  sha256?: string;
  releaseTag: string;
  publishedAt: string | null;
  isPrerelease: boolean;
  source: 'github-releases' | 'alternate-mirror';
}

export type ReleaseInstallersStatus =
  | 'idle'
  | 'loading'
  | 'available'
  | 'partial'
  | 'no-release'
  | 'offline'
  | 'error';

export interface VerifiedReleaseInstallers {
  status: ReleaseInstallersStatus;
  repoFullName: string;
  checkedApiUrl: string;
  stableWindowsAssetUrl: string;
  stableAndroidAssetUrl: string;
  releaseTag: string | null;
  releaseName: string | null;
  publishedAt: string | null;
  windowsExe: VerifiedReleaseAsset | null;
  androidApk: VerifiedReleaseAsset | null;
  message: string;
  lastCheckedAt: string | null;
}

export interface DirectInstallerTarget {
  url: string;
  fileName: string;
  isVerifiedPublished: boolean;
  source: 'github-releases' | 'alternate-mirror' | 'stable-release-asset';
  releaseTag: string | null;
  sizeBytes: number;
  sha256?: string;
}

export interface NetworkEndpointRecord {
  label: string;
  url: string;
  outcome: 'ok' | 'http-error' | 'timeout' | 'network-error' | 'cors-error' | 'invalid-json';
  httpStatus?: number;
  attempts: number;
}

export interface NetworkDiagnosticSnapshot {
  onlineFlag: boolean;
  connectionType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  totalAttempts: number;
  retryCount: number;
  endpoints: NetworkEndpointRecord[];
  summaryPersian: string;
}

export interface RetryBackoffOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  onRetry?: (attempt: number, totalAttempts: number, delayMs: number) => void;
}

export type LocalBundleSource =
  | 'electron-ota'
  | 'electron-bundled'
  | 'android-ota'
  | 'android-bundled'
  | 'web';

export interface UpdateCompletedNotice {
  version: string;
  buildId: string;
  builtAt?: string | null;
  updatedAt: string;
  notes: string[];
}

export interface AppUpdateState {
  currentVersion: string;
  currentBuildId: string;
  localBundleDir: string | null;
  localBundleSource: LocalBundleSource;
  remoteVersion: string | null;
  remoteBuildId: string | null;
  remoteBuiltAt: string | null;
  remoteNotes: string[];
  versionSourceUrl: string;
  checkedUrl: string;
  usedFallback: boolean;
  fallbackSourceLabel: string | null;
  attemptedUrls: string[];
  retryStatusText: string | null;
  updateProgressText: string | null;
  networkReport: NetworkDiagnosticSnapshot | null;
  needRefresh: boolean;
  updatePromptOpen: boolean;
  offlineReady: boolean;
  swRegistered: boolean;
  swWarning: string | null;
  status: AppUpdateStatus;
  updateStage: UpdateStage;
  statusMessage: string;
  errorMessage: string | null;
  errorCategory: UpdateErrorCategory;
  httpStatus: number | null;
  lastCheckedAt: string | null;
  lastUpdateActionAt: string | null;
  updateCompletedNotice: UpdateCompletedNotice | null;
  updateHostBlockedReason: string | null;
  releaseInstallers: VerifiedReleaseInstallers;
}

const LAST_CHECK_KEY = 'daftar-fani-last-update-check';
const CUSTOM_VERSION_URL_KEY = 'daftar-fani-github-version-url';
const UPDATE_COMPLETED_NOTICE_KEY = 'daftar-fani-update-completed-notice-v1';
const PENDING_UPDATE_TARGET_KEY = 'daftar-fani-pending-update-target-v1';
const DISMISSED_NOTICE_KEYS_KEY = 'daftar-fani-dismissed-notice-keys-v1';
const DISMISSED_PRE_UPDATE_KEYS_KEY = 'daftar-fani-dismissed-pre-update-keys-v1';
const SAME_BUILD_RELOAD_GUARD_KEY = 'daftar-fani-same-build-reload-guard-v1';
const LAST_SEEN_VERSION_KEY = 'daftar-fani-last-seen-version-v1';
const LAST_UPDATE_ACTION_KEY = 'daftar-fani-last-update-action-at-v1';
const WINDOW_NAME_STORE_PREFIX = '__DFG_UPDATE_STATE__:';
export const DUPLICATE_UPDATE_GUARD_MS = 5 * 60 * 1000;

export const DEFAULT_GITHUB_OWNER = 'forog1980-star';
export const DEFAULT_GITHUB_REPO = 'Daftar-Fani-Golzar-App';
export const DEFAULT_GITHUB_REPO_FULL = `${DEFAULT_GITHUB_OWNER}/${DEFAULT_GITHUB_REPO}`;

export const DEFAULT_WINDOWS_EXE_FILENAME = 'Daftar-Fani-Golzar-Setup.exe';
export const DEFAULT_ANDROID_APK_FILENAME = 'Daftar-Fani-Golzar.apk';

/**
 * Stable direct GitHub Releases Asset URLs (matching `.github/workflows/build-installers.yml`
 * and `electron-builder.yml`). These URLs point directly to binary assets and NEVER open an
 * HTML `/releases` listing page.
 */
export const OFFICIAL_WINDOWS_RELEASE_ASSET_URL = `https://github.com/${DEFAULT_GITHUB_OWNER}/${DEFAULT_GITHUB_REPO}/releases/latest/download/${DEFAULT_WINDOWS_EXE_FILENAME}`;
export const OFFICIAL_ANDROID_RELEASE_ASSET_URL = `https://github.com/${DEFAULT_GITHUB_OWNER}/${DEFAULT_GITHUB_REPO}/releases/latest/download/${DEFAULT_ANDROID_APK_FILENAME}`;

export const OFFICIAL_GITHUB_APP_URL =
  'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/';
export const OFFICIAL_GITHUB_VERSION_URL =
  'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json';
export const OFFICIAL_GITHUB_RAW_VERSION_URL =
  'https://raw.githubusercontent.com/forog1980-star/Daftar-Fani-Golzar-App/main/public/version.json';
export const OFFICIAL_GITHUB_API_VERSION_URL =
  'https://api.github.com/repos/forog1980-star/Daftar-Fani-Golzar-App/contents/public/version.json';

export const DEFAULT_BACKOFF_MAX_RETRIES = 3;
export const DEFAULT_BACKOFF_BASE_DELAY_MS = 500;
export const DEFAULT_BACKOFF_MAX_DELAY_MS = 4000;
export const NETWORK_ERROR_MESSAGE = 'Network error: check connection';
export const UP_TO_DATE_STATUS_MESSAGE = 'نسخه بررسی شد؛ فایل جدیدی برای دریافت وجود ندارد';

export const LOCAL_APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.4.2';
export const LOCAL_BUILD_ID =
  typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev-local';

export function isValidPublishedBuildId(buildId?: string | null): boolean {
  const cleaned = String(buildId ?? '').trim();
  if (!cleaned || cleaned.length < 3) return false;
  if (/^(dev-local|local|dev|unknown|none|null|undefined|n\/a)$/i.test(cleaned)) {
    return false;
  }
  return /^[0-9A-Za-z._-]+$/.test(cleaned);
}

export interface ResilientFetchResult {
  ok: boolean;
  status: number;
  bodyText: string;
  networkError?: 'timeout' | 'cors' | 'network';
  attempts: number;
}

interface NavigatorConnectionLike {
  effectiveType?: string;
  type?: string;
  downlink?: number;
  rtt?: number;
}

function readNetworkConnectionInfo(): {
  onlineFlag: boolean;
  connectionType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
} {
  const onlineFlag = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const conn =
    typeof navigator !== 'undefined'
      ? ((navigator as Navigator & { connection?: NavigatorConnectionLike }).connection ?? null)
      : null;

  const rawType = conn?.effectiveType || conn?.type || null;
  const connectionType = typeof rawType === 'string' && rawType.trim() ? rawType.trim().toUpperCase() : null;
  const downlinkMbps = typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : null;
  const rttMs = typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : null;

  return { onlineFlag, connectionType, downlinkMbps, rttMs };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Bound the Service Worker network probe so it cannot stall the manifest check. */
function updateServiceWorkerWithTimeout(
  registration: ServiceWorkerRegistration,
  timeoutMs = 2500
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    try {
      void registration.update().then(() => finish(true)).catch(() => finish(false));
    } catch {
      finish(false);
    }
  });
}

function isRetryableFailure(res: ResilientFetchResult): boolean {
  if (res.ok) return false;
  if (res.networkError) return true; // timeout, network, or transient CORS/gateway drop
  // Retry transient server/rate-limit statuses; do NOT waste retries on 404/401/400
  return res.status === 408 || res.status === 429 || res.status >= 500;
}

async function singleFetchText(
  targetUrl: string,
  headers?: Record<string, string>,
  timeoutMs = 10000
): Promise<Omit<ResilientFetchResult, 'attempts'>> {
  // On Windows Electron Desktop, prefer main-process net.fetch to honor Windows proxy/certs and avoid custom-scheme CORS
  if (typeof window !== 'undefined' && typeof window.desktopBridge?.fetchJson === 'function') {
    try {
      const ipcRes = await window.desktopBridge.fetchJson(targetUrl);
      if (ipcRes && typeof ipcRes.status === 'number') {
        if (ipcRes.status > 0) {
          return {
            ok: Boolean(ipcRes.ok),
            status: ipcRes.status,
            bodyText: ipcRes.bodyText || '',
          };
        }
        return {
          ok: false,
          status: 0,
          bodyText: '',
          networkError: ipcRes.errorCode === 'TIMEOUT' ? 'timeout' : 'network',
        };
      }
    } catch {
      // Fall through to standard fetch
    }
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(targetUrl, {
      cache: 'no-store',
      headers,
      signal: controller?.signal,
    });
    const bodyText = await res.text();
    return { ok: res.ok, status: res.status, bodyText };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    let isCrossOrigin = false;
    try {
      const parsed = new URL(targetUrl);
      isCrossOrigin =
        typeof window !== 'undefined' &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
        parsed.origin !== window.location.origin;
    } catch {
      isCrossOrigin = false;
    }
    return {
      ok: false,
      status: 0,
      bodyText: '',
      networkError: isAbort ? 'timeout' : isCrossOrigin ? 'cors' : 'network',
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

/**
 * Performs an HTTPS fetch with configurable exponential backoff retries for transient failures.
 * Defaults to 3 retries after the initial attempt (4 total attempts) with increasing delays:
 * `min(maxDelayMs, baseDelayMs * 2^(attempt-1))` (e.g. 500ms -> 1000ms -> 2000ms).
 */
export async function fetchWithExponentialBackoff(
  targetUrl: string,
  headers?: Record<string, string>,
  options: RetryBackoffOptions = {}
): Promise<ResilientFetchResult> {
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_BACKOFF_MAX_RETRIES);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? DEFAULT_BACKOFF_BASE_DELAY_MS);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? DEFAULT_BACKOFF_MAX_DELAY_MS);
  const totalAttempts = maxRetries + 1;

  let lastResult: ResilientFetchResult = {
    ok: false,
    status: 0,
    bodyText: '',
    networkError: 'network',
    attempts: 0,
  };

  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    const single = await singleFetchText(targetUrl, headers, options.timeoutMs ?? 10000);
    lastResult = { ...single, attempts: attempt };

    if (!isRetryableFailure(lastResult) || attempt === totalAttempts) {
      return lastResult;
    }

    const delayMs = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
    options.onRetry?.(attempt + 1, totalAttempts, delayMs);
    if (delayMs > 0) {
      await sleep(delayMs);
    }
  }

  return lastResult;
}

let swRegistration: ServiceWorkerRegistration | null = null;
let triggerSwReload: ((reloadPage?: boolean) => Promise<void>) | null = null;
let initialized = false;
let userConfirmedSwActivation = false;
let swReloadDispatched = false;
let swFallbackTimer: number | undefined;

function dispatchSwActivatedReload(): void {
  if (swReloadDispatched) return;
  swReloadDispatched = true;
  if (swFallbackTimer !== undefined && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
    window.clearTimeout(swFallbackTimer);
    swFallbackTimer = undefined;
  }
  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('updated', String(Date.now()));
  window.location.replace(nextUrl.toString());
}

function loadSavedVersionUrl(): string {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(CUSTOM_VERSION_URL_KEY) || '';
}

/**
 * Builds canonical, stable direct GitHub Releases Asset URLs (`/releases/latest/download/<file>`)
 * for the active repository.
 */
export function buildStableReleaseAssetUrls(sourceUrl?: string): {
  repoFullName: string;
  windowsExeUrl: string;
  windowsExeName: string;
  androidApkUrl: string;
  androidApkName: string;
} {
  const { owner, repo } = extractRepoFromSourceUrl(sourceUrl);
  const repoFullName = `${owner}/${repo}`;
  return {
    repoFullName,
    windowsExeUrl: `https://github.com/${repoFullName}/releases/latest/download/${DEFAULT_WINDOWS_EXE_FILENAME}`,
    windowsExeName: DEFAULT_WINDOWS_EXE_FILENAME,
    androidApkUrl: `https://github.com/${repoFullName}/releases/latest/download/${DEFAULT_ANDROID_APK_FILENAME}`,
    androidApkName: DEFAULT_ANDROID_APK_FILENAME,
  };
}

function createInitialReleaseInstallers(sourceUrl: string): VerifiedReleaseInstallers {
  const stable = buildStableReleaseAssetUrls(sourceUrl);
  return {
    status: 'idle',
    repoFullName: stable.repoFullName,
    checkedApiUrl: `https://api.github.com/repos/${stable.repoFullName}/releases`,
    stableWindowsAssetUrl: stable.windowsExeUrl,
    stableAndroidAssetUrl: stable.androidApkUrl,
    releaseTag: null,
    releaseName: null,
    publishedAt: null,
    windowsExe: null,
    androidApk: null,
    message:
      'لینک‌های دانلود مستقیم روی آدرس پایدار فایل‌های GitHub Releases تنظیم شده‌اند. پیش از دانلود، انتشار فایل به‌صورت خودکار بررسی می‌شود.',
    lastCheckedAt: null,
  };
}

function readWindowNameMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = typeof window.name === 'string' ? window.name : '';
    const idx = raw.indexOf(WINDOW_NAME_STORE_PREFIX);
    if (idx < 0) return {};
    const jsonPart = raw.slice(idx + WINDOW_NAME_STORE_PREFIX.length);
    const parsed = JSON.parse(jsonPart) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') result[k] = v;
    }
    return result;
  } catch {
    return {};
  }
}

function writeWindowNameMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.name = `${WINDOW_NAME_STORE_PREFIX}${JSON.stringify(map)}`;
  } catch {
    // Ignore restricted window.name environments
  }
}

function safeReadStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const v = window.localStorage?.getItem(key);
    if (v !== null && v !== undefined) return v;
  } catch {
    // Restricted origin fallback
  }
  try {
    const s = window.sessionStorage?.getItem(key);
    if (s !== null && s !== undefined) return s;
  } catch {
    // Restricted origin fallback
  }
  return readWindowNameMap()[key] ?? null;
}

function safeWriteStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(key, value);
  } catch {
    // Ignore restricted-origin / quota errors
  }
  try {
    window.sessionStorage?.setItem(key, value);
  } catch {
    // Ignore restricted-origin / quota errors
  }
  const map = readWindowNameMap();
  map[key] = value;
  writeWindowNameMap(map);
}

function safeRemoveStorage(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem(key);
  } catch {
    // Ignore restricted-origin errors
  }
  try {
    window.sessionStorage?.removeItem(key);
  } catch {
    // Ignore restricted-origin errors
  }
  const map = readWindowNameMap();
  if (key in map) {
    delete map[key];
    writeWindowNameMap(map);
  }
}

interface PendingUpdateTarget {
  targetVersion: string;
  targetBuildId: string;
  targetBuiltAt?: string | null;
  targetNotes: string[];
  fromVersion?: string;
  fromBuildId?: string;
  requestedAt: string;
}

const dismissedNoticeKeysInMemory = new Set<string>();
const dismissedPreUpdatePromptKeysInMemory = new Set<string>();
const APPLIED_UPDATE_NOTES_HISTORY_KEY = 'daftar_fani_applied_update_notes_history';
let initialHostBlockedReason: string | null = null;

interface AppliedNotesHistoryEntry {
  buildId: string;
  notes: string[];
}

function sanitizeChangelogNotes(notes: unknown): string[] {
  if (!Array.isArray(notes)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of notes) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    clean.push(trimmed);
  }
  return clean;
}

function readAppliedNotesHistory(): AppliedNotesHistoryEntry[] {
  const raw = safeReadStorage(APPLIED_UPDATE_NOTES_HISTORY_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: AppliedNotesHistoryEntry[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as AppliedNotesHistoryEntry).buildId === 'string' &&
        Array.isArray((item as AppliedNotesHistoryEntry).notes)
      ) {
        const bId = (item as AppliedNotesHistoryEntry).buildId.trim();
        const notes = sanitizeChangelogNotes((item as AppliedNotesHistoryEntry).notes);
        if (bId && notes.length > 0) {
          entries.push({ buildId: bId, notes });
        }
      }
    }
    return entries;
  } catch {
    return [];
  }
}

function recordAppliedNotesHistory(buildId: string, notes: string[]): void {
  const cleanBuildId = String(buildId || '').trim();
  const cleanNotes = sanitizeChangelogNotes(notes);
  if (!isValidPublishedBuildId(cleanBuildId) || cleanNotes.length === 0) return;
  const existing = readAppliedNotesHistory().filter((e) => e.buildId !== cleanBuildId);
  existing.push({ buildId: cleanBuildId, notes: cleanNotes });
  safeWriteStorage(APPLIED_UPDATE_NOTES_HISTORY_KEY, JSON.stringify(existing.slice(-12)));
}

function filterPreviouslyAppliedNotes(notes: string[], targetBuildId?: string | null): string[] {
  const clean = sanitizeChangelogNotes(notes);
  if (clean.length <= 1) return clean;
  const targetId = String(targetBuildId || '').trim();
  const history = readAppliedNotesHistory();
  if (history.length === 0) return clean;
  const previousNotes = new Set<string>();
  for (const entry of history) {
    if (targetId && entry.buildId === targetId) continue;
    for (const note of entry.notes) {
      previousNotes.add(note);
    }
  }
  if (previousNotes.size === 0) return clean;
  const onlyFresh = clean.filter((note) => !previousNotes.has(note));
  return onlyFresh.length > 0 ? onlyFresh : clean;
}

function readDismissedPreUpdateKeys(): Set<string> {
  const keys = new Set<string>(dismissedPreUpdatePromptKeysInMemory);
  const raw = safeReadStorage(DISMISSED_PRE_UPDATE_KEYS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item) keys.add(item);
        }
      }
    } catch {
      // Ignore malformed list
    }
  }
  return keys;
}

function addDismissedPreUpdateKey(key: string): void {
  if (!key || key === '|') return;
  dismissedPreUpdatePromptKeysInMemory.add(key);
  const keys = readDismissedPreUpdateKeys();
  keys.add(key);
  safeWriteStorage(DISMISSED_PRE_UPDATE_KEYS_KEY, JSON.stringify(Array.from(keys).slice(-25)));
}

function readSameBuildReloadGuard(): { fromKey: string; targetKey: string; message: string } | null {
  const raw = safeReadStorage(SAME_BUILD_RELOAD_GUARD_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<{ fromKey: string; targetKey: string; message: string }>;
    if (
      parsed &&
      typeof parsed.fromKey === 'string' &&
      typeof parsed.targetKey === 'string' &&
      typeof parsed.message === 'string'
    ) {
      return { fromKey: parsed.fromKey, targetKey: parsed.targetKey, message: parsed.message };
    }
  } catch {
    // Ignore malformed guard
  }
  return null;
}

function readDismissedNoticeKeys(): Set<string> {
  const keys = new Set<string>(dismissedNoticeKeysInMemory);
  const raw = safeReadStorage(DISMISSED_NOTICE_KEYS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item) keys.add(item);
        }
      }
    } catch {
      // Ignore malformed list
    }
  }
  return keys;
}

function addDismissedNoticeKeys(entries: string[]): void {
  const keys = readDismissedNoticeKeys();
  for (const e of entries) {
    if (e) {
      dismissedNoticeKeysInMemory.add(e);
      keys.add(e);
    }
  }
  const trimmed = Array.from(keys).slice(-25);
  safeWriteStorage(DISMISSED_NOTICE_KEYS_KEY, JSON.stringify(trimmed));
}

function buildNoticeIdentifiers(notice: { version: string; buildId?: string; updatedAt?: string }): string[] {
  const v = String(notice.version || '').trim();
  const b = String(notice.buildId || '').trim();
  const u = String(notice.updatedAt || '').trim();
  return [
    `${v}|${b}|${u}`,
    `${v}|${b}`,
  ].filter(Boolean);
}

function isNoticeDismissed(notice: { version: string; buildId?: string; updatedAt?: string }): boolean {
  const keys = readDismissedNoticeKeys();
  return buildNoticeIdentifiers(notice).some((id) => keys.has(id));
}

function recordPendingUpdateTarget(
  targetVersion: string,
  targetBuildId: string,
  fromVersion?: string,
  fromBuildId?: string,
  targetBuiltAt?: string | null,
  targetNotes?: string[]
): PendingUpdateTarget | null {
  if (!isValidPublishedBuildId(targetBuildId)) {
    return null;
  }
  const pending: PendingUpdateTarget = {
    targetVersion: targetVersion || LOCAL_APP_VERSION,
    targetBuildId: targetBuildId.trim(),
    targetBuiltAt: targetBuiltAt ?? null,
    targetNotes: sanitizeChangelogNotes(targetNotes),
    fromVersion: fromVersion || currentState?.currentVersion || LOCAL_APP_VERSION,
    fromBuildId: fromBuildId || currentState?.currentBuildId || LOCAL_BUILD_ID,
    requestedAt: new Date().toISOString(),
  };
  safeWriteStorage(PENDING_UPDATE_TARGET_KEY, JSON.stringify(pending));
  return pending;
}

export function recordCompletedUpdateNotice(
  version: string,
  buildId: string,
  notes: string[] = [],
  builtAt: string | null = null
): UpdateCompletedNotice | null {
  const cleanNotes = sanitizeChangelogNotes(notes);
  if (!isValidPublishedBuildId(buildId) || cleanNotes.length === 0) {
    return null;
  }
  const nowIso = new Date().toISOString();
  const notice: UpdateCompletedNotice = {
    version: version || LOCAL_APP_VERSION,
    buildId: buildId.trim(),
    builtAt,
    updatedAt: nowIso,
    notes: cleanNotes,
  };
  safeRemoveStorage(PENDING_UPDATE_TARGET_KEY);
  safeWriteStorage(UPDATE_COMPLETED_NOTICE_KEY, JSON.stringify(notice));
  safeWriteStorage(LAST_SEEN_VERSION_KEY, notice.version);
  safeWriteStorage(LAST_UPDATE_ACTION_KEY, nowIso);
  recordAppliedNotesHistory(notice.buildId, cleanNotes);
  return notice;
}

export function getRecentUpdateElapsedMs(): {
  isRecent: boolean;
  elapsedMs: number;
  lastUpdatedAt: string | null;
} {
  const candidate =
    safeReadStorage(LAST_UPDATE_ACTION_KEY) ||
    currentState.lastUpdateActionAt ||
    currentState.updateCompletedNotice?.updatedAt ||
    null;
  if (!candidate) {
    return { isRecent: false, elapsedMs: Infinity, lastUpdatedAt: null };
  }
  const parsedMs = Date.parse(candidate);
  if (!Number.isFinite(parsedMs)) {
    return { isRecent: false, elapsedMs: Infinity, lastUpdatedAt: null };
  }
  const elapsedMs = Date.now() - parsedMs;
  if (elapsedMs >= 0 && elapsedMs < DUPLICATE_UPDATE_GUARD_MS) {
    return { isRecent: true, elapsedMs, lastUpdatedAt: candidate };
  }
  return { isRecent: false, elapsedMs, lastUpdatedAt: candidate };
}

function resolvePostActivationNotice(
  activeVersion: string,
  activeBuildId: string
): UpdateCompletedNotice | null {
  if (typeof window === 'undefined') return null;

  // Promote a pending update ONLY once a genuine new published version/buildId actually activated
  const rawPending = safeReadStorage(PENDING_UPDATE_TARGET_KEY);
  if (rawPending) {
    try {
      const pending = JSON.parse(rawPending) as Partial<PendingUpdateTarget>;
      if (
        pending &&
        typeof pending.targetVersion === 'string' &&
        isValidPublishedBuildId(pending.targetBuildId) &&
        isValidPublishedBuildId(activeBuildId)
      ) {
        const targetBuildId = String(pending.targetBuildId).trim();
        const versionActivated = compareSemver(activeVersion, pending.targetVersion) >= 0;
        const fromVer = String(pending.fromVersion || '').trim();
        const fromBuild = String(pending.fromBuildId || '').trim();
        const actuallyChangedBuild =
          (fromVer !== '' && activeVersion !== fromVer) ||
          (fromBuild !== '' && activeBuildId !== fromBuild) ||
          (targetBuildId === activeBuildId && fromBuild !== activeBuildId);
        const matchesApprovedBuild =
          activeBuildId === targetBuildId ||
          compareSemver(activeVersion, pending.targetVersion) > 0 ||
          compareBuildIds(activeBuildId, targetBuildId) >= 0;

        if (versionActivated && actuallyChangedBuild && matchesApprovedBuild) {
          const notes = sanitizeChangelogNotes(pending.targetNotes);
          const promoted =
            notes.length > 0
              ? recordCompletedUpdateNotice(
                  activeVersion || pending.targetVersion,
                  activeBuildId,
                  notes,
                  pending.targetBuiltAt ?? null
                )
              : null;
          safeRemoveStorage(PENDING_UPDATE_TARGET_KEY);
          safeRemoveStorage(SAME_BUILD_RELOAD_GUARD_KEY);
          initialHostBlockedReason = null;
          if (promoted && !isNoticeDismissed(promoted)) {
            return promoted;
          }
          if (!promoted) {
            safeRemoveStorage(UPDATE_COMPLETED_NOTICE_KEY);
          }
          return null;
        }

        // Page reloaded on the exact same old version & buildId — nothing actually changed!
        if (fromVer === activeVersion && fromBuild === activeBuildId) {
          const targetKey = `${pending.targetVersion}|${targetBuildId}`;
          const fromKey = `${activeVersion}|${activeBuildId}`;
          const loopGuardMsg =
            'بارگذاری مجدد انجام شد، اما میزبان یا کش مرورگر همچنان همین نسخه و شناسه ساخت فعلی را برگرداند؛ برای جلوگیری از تکرار، پنجره تأیید مجدداً باز نمی‌شود.';
          safeRemoveStorage(PENDING_UPDATE_TARGET_KEY);
          const pendingWithPrev = pending as Partial<PendingUpdateTarget> & {
            previousActionAt?: string | null;
          };
          if (pendingWithPrev.previousActionAt) {
            safeWriteStorage(LAST_UPDATE_ACTION_KEY, pendingWithPrev.previousActionAt);
          } else {
            safeRemoveStorage(LAST_UPDATE_ACTION_KEY);
          }
          addDismissedPreUpdateKey(targetKey);
          safeWriteStorage(
            SAME_BUILD_RELOAD_GUARD_KEY,
            JSON.stringify({ fromKey, targetKey, message: loopGuardMsg })
          );
          initialHostBlockedReason = loopGuardMsg;
        }
      } else {
        safeRemoveStorage(PENDING_UPDATE_TARGET_KEY);
      }
    } catch {
      safeRemoveStorage(PENDING_UPDATE_TARGET_KEY);
    }
  }

  // Backward-compatible migration: reject legacy notices that lack valid buildId or changelog notes
  const rawSaved = safeReadStorage(UPDATE_COMPLETED_NOTICE_KEY);
  if (rawSaved) {
    try {
      const parsed = JSON.parse(rawSaved) as Partial<UpdateCompletedNotice>;
      const parsedNotes = sanitizeChangelogNotes(parsed?.notes);
      const parsedBuildId = typeof parsed?.buildId === 'string' ? parsed.buildId.trim() : '';
      if (
        parsed &&
        typeof parsed.version === 'string' &&
        typeof parsed.updatedAt === 'string' &&
        isValidPublishedBuildId(parsedBuildId) &&
        parsedNotes.length > 0
      ) {
        const ageMs = Date.now() - Date.parse(parsed.updatedAt);
        const matchesActiveBuild =
          parsed.version === activeVersion &&
          (!isValidPublishedBuildId(activeBuildId) || parsedBuildId === activeBuildId);
        if (matchesActiveBuild && (!Number.isFinite(ageMs) || ageMs < 7 * 24 * 60 * 60 * 1000)) {
          const candidateNotice: UpdateCompletedNotice = {
            version: parsed.version,
            buildId: parsedBuildId,
            builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : null,
            updatedAt: parsed.updatedAt,
            notes: parsedNotes,
          };
          if (isNoticeDismissed(candidateNotice)) {
            safeRemoveStorage(UPDATE_COMPLETED_NOTICE_KEY);
            return null;
          }
          safeWriteStorage(LAST_SEEN_VERSION_KEY, candidateNotice.version);
          return candidateNotice;
        }
      }
      safeRemoveStorage(UPDATE_COMPLETED_NOTICE_KEY);
    } catch {
      safeRemoveStorage(UPDATE_COMPLETED_NOTICE_KEY);
    }
  }

  const lastSeen = safeReadStorage(LAST_SEEN_VERSION_KEY);
  if (!lastSeen) {
    safeWriteStorage(LAST_SEEN_VERSION_KEY, activeVersion);
  }
  return null;
}

function loadInitialUpdateCompletedNotice(): UpdateCompletedNotice | null {
  return resolvePostActivationNotice(LOCAL_APP_VERSION, LOCAL_BUILD_ID);
}

export function dismissUpdateCompletedNotice(): void {
  const currentNotice = currentState.updateCompletedNotice;
  const toDismiss: string[] = [];
  if (currentNotice) {
    toDismiss.push(...buildNoticeIdentifiers(currentNotice));
  }
  toDismiss.push(
    ...buildNoticeIdentifiers({
      version: currentState.currentVersion || LOCAL_APP_VERSION,
      buildId: currentState.currentBuildId || LOCAL_BUILD_ID,
    })
  );
  if (typeof window !== 'undefined' && typeof window.location?.search === 'string') {
    const m = window.location.search.match(/[?&]updated=([^&]+)/);
    if (m && m[1]) {
      toDismiss.push(`updated:${m[1]}`);
    }
    if (window.location.search.includes('updated=')) {
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('updated');
        const preservedState =
          window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {};
        window.history.replaceState(preservedState, '', cleanUrl.toString());
      } catch {
        // Ignore history.replaceState failures in restricted environments
      }
    }
  }
  addDismissedNoticeKeys(toDismiss);
  safeRemoveStorage(UPDATE_COMPLETED_NOTICE_KEY);
  safeRemoveStorage(PENDING_UPDATE_TARGET_KEY);
  emit({ updateCompletedNotice: null });
}

export function dismissPreUpdatePrompt(): void {
  const key = `${currentState.remoteVersion || ''}|${currentState.remoteBuildId || ''}`;
  if (key !== '|') {
    addDismissedPreUpdateKey(key);
  }
  emit({ updatePromptOpen: false });
}

export function openPreUpdatePrompt(): void {
  if (
    currentState.needRefresh &&
    currentState.remoteVersion &&
    isValidPublishedBuildId(currentState.remoteBuildId)
  ) {
    emit({ updatePromptOpen: true });
  }
}

const initialSavedUrl = loadSavedVersionUrl();
const initialUpdateCompletedNotice = loadInitialUpdateCompletedNotice();
const existingSameBuildGuard = readSameBuildReloadGuard();
if (!initialHostBlockedReason && existingSameBuildGuard) {
  const activeKey = `${LOCAL_APP_VERSION}|${LOCAL_BUILD_ID}`;
  if (existingSameBuildGuard.fromKey === activeKey) {
    initialHostBlockedReason = existingSameBuildGuard.message;
  } else {
    safeRemoveStorage(SAME_BUILD_RELOAD_GUARD_KEY);
  }
}
const initialLastUpdateActionAt =
  safeReadStorage(LAST_UPDATE_ACTION_KEY) || initialUpdateCompletedNotice?.updatedAt || null;

let currentState: AppUpdateState = {
  currentVersion: LOCAL_APP_VERSION,
  currentBuildId: LOCAL_BUILD_ID,
  localBundleDir: null,
  localBundleSource:
    detectRuntimePlatform() === 'electron'
      ? 'electron-bundled'
      : detectRuntimePlatform() === 'android'
        ? 'android-bundled'
        : 'web',
  remoteVersion: null,
  remoteBuildId: null,
  remoteBuiltAt: null,
  remoteNotes: [],
  versionSourceUrl: initialSavedUrl,
  checkedUrl: resolveVersionManifestUrl(initialSavedUrl),
  usedFallback: false,
  fallbackSourceLabel: null,
  attemptedUrls: [],
  retryStatusText: null,
  updateProgressText: null,
  networkReport: null,
  needRefresh: false,
  updatePromptOpen: false,
  offlineReady: false,
  swRegistered: false,
  swWarning: null,
  status: 'idle',
  updateStage: 'idle',
  statusMessage: initialHostBlockedReason || '',
  errorMessage: null,
  errorCategory: null,
  httpStatus: null,
  lastCheckedAt: safeReadStorage(LAST_CHECK_KEY),
  lastUpdateActionAt: initialLastUpdateActionAt,
  updateCompletedNotice: initialUpdateCompletedNotice,
  updateHostBlockedReason: initialHostBlockedReason,
  releaseInstallers: createInitialReleaseInstallers(initialSavedUrl),
};

const listeners = new Set<() => void>();

export function getAppUpdateState(): AppUpdateState {
  return currentState;
}

function deriveUpdateStage(status: AppUpdateStatus): UpdateStage {
  switch (status) {
    case 'checking':
      return 'checking';
    case 'up-to-date':
      return 'up-to-date';
    case 'update-available':
      return 'update-available';
    case 'updating':
      return 'downloading';
    case 'offline':
    case 'error':
      return 'failed';
    default:
      return 'idle';
  }
}

function emit(patch: Partial<AppUpdateState>) {
  const nextStatus = patch.status ?? currentState.status;
  const nextStage =
    patch.updateStage ??
    (patch.status !== undefined ? deriveUpdateStage(nextStatus) : currentState.updateStage);
  currentState = { ...currentState, ...patch, updateStage: nextStage };
  listeners.forEach((fn) => fn());
}

/**
 * Extracts GitHub owner/repo from a custom URL (github.com, github.io, raw.githubusercontent.com)
 * or falls back to the official Daftar-Fani-Golzar-App repository.
 */
export function extractRepoFromSourceUrl(customUrl?: string): { owner: string; repo: string } {
  const trimmed = (customUrl || '').trim();
  if (!trimmed) {
    return { owner: DEFAULT_GITHUB_OWNER, repo: DEFAULT_GITHUB_REPO };
  }

  const ghRepo = trimmed.match(/^https?:\/\/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/|$)/i);
  if (ghRepo) {
    return { owner: ghRepo[1], repo: ghRepo[2] };
  }

  const rawGh = trimmed.match(/^https?:\/\/raw\.githubusercontent\.com\/([^/\s]+)\/([^/\s]+)\//i);
  if (rawGh) {
    return { owner: rawGh[1], repo: rawGh[2] };
  }

  const ghPages = trimmed.match(/^https?:\/\/([^./\s]+)\.github\.io\/([^/\s#?]+)(?:\/|$)/i);
  if (ghPages) {
    return { owner: ghPages[1], repo: ghPages[2] };
  }

  return { owner: DEFAULT_GITHUB_OWNER, repo: DEFAULT_GITHUB_REPO };
}

/**
 * Normalizes a user-supplied GitHub URL into a direct fetchable version.json endpoint.
 */
export function resolveVersionManifestUrl(customUrl: string): string {
  const trimmed = customUrl.trim();
  if (!trimmed) {
    if (
      typeof window !== 'undefined' &&
      (window.location.protocol === 'https:' || window.location.protocol === 'http:') &&
      window.location.hostname.endsWith('github.io')
    ) {
      return new URL('./version.json', window.location.href).toString();
    }
    return OFFICIAL_GITHUB_VERSION_URL;
  }

  const ghRepoMatch = trimmed.match(
    /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i
  );
  if (ghRepoMatch) {
    const [, owner, repo] = ghRepoMatch;
    return `https://raw.githubusercontent.com/${owner}/${repo}/main/public/version.json`;
  }

  const ghBlobMatch = trimmed.match(
    /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/blob\/([^/\s]+)\/(.+)$/i
  );
  if (ghBlobMatch) {
    const [, owner, repo, branch, filePath] = ghBlobMatch;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
  }

  const ghPagesRootMatch = trimmed.match(/^https?:\/\/([^./\s]+)\.github\.io\/([^/\s#?]+)\/?$/i);
  if (ghPagesRootMatch) {
    const [, owner, repo] = ghPagesRootMatch;
    return `https://${owner}.github.io/${repo}/version.json`;
  }

  return trimmed;
}

/**
 * Returns only the configured manifest endpoint. The Pages build emits a fresh
 * version.json into dist; raw/API mirrors read public/version.json, whose
 * buildId is intentionally dev-local and therefore cannot be trusted as a release.
 */
export function buildVersionFallbackCandidates(rawSource: string, resolvedPrimary: string): string[] {
  void rawSource;
  return [resolvedPrimary];
}

function getEndpointLabel(url: string): string {
  if (url.includes('github.io')) return 'GitHub Pages (version.json)';
  if (url.includes('raw.githubusercontent.com')) return 'GitHub Raw Mirror';
  if (url.includes('api.github.com') && url.includes('/releases')) return 'GitHub Releases API';
  if (url.includes('api.github.com')) return 'GitHub Contents API';
  return 'سرور سفارشی نسخه';
}

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(clean, 'base64').toString('utf-8');
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

interface RemoteInstallersMirrorConfig {
  windowsExeUrl?: string;
  windowsExeName?: string;
  windowsExeSizeBytes?: number;
  windowsExeSha256?: string;
  androidApkUrl?: string;
  androidApkName?: string;
  androidApkSizeBytes?: number;
  androidApkSha256?: string;
}

interface RemoteVersionManifest {
  version?: string;
  buildId?: string;
  builtAt?: string;
  notes?: string[];
  changelog?: string[];
  installers?: RemoteInstallersMirrorConfig;
}

let cachedManifestInstallers: {
  version: string;
  builtAt: string | null;
  installers: RemoteInstallersMirrorConfig;
} | null = null;

function parseRemoteVersionManifest(bodyText: string): RemoteVersionManifest | null {
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    if (
      parsed.encoding === 'base64' &&
      typeof parsed.content === 'string' &&
      typeof parsed.version !== 'string'
    ) {
      const decoded = decodeBase64Utf8(parsed.content);
      const inner = JSON.parse(decoded) as RemoteVersionManifest | null;
      if (
        inner &&
        typeof inner === 'object' &&
        !Array.isArray(inner) &&
        typeof inner.version === 'string' &&
        inner.version.trim()
      ) {
        return inner;
      }
      return null;
    }

    const direct = parsed as RemoteVersionManifest;
    if (typeof direct.version === 'string' && direct.version.trim()) {
      return direct;
    }
    return null;
  } catch {
    return null;
  }
}

export interface UrlValidationResult {
  valid: boolean;
  resolvedUrl: string;
  error?: string;
}

export function validateVersionSourceUrl(customUrl: string): UrlValidationResult {
  const resolved = resolveVersionManifestUrl(customUrl);
  try {
    const parsed = new URL(resolved);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

    if (!isHttps && !isLocalHttp) {
      return {
        valid: false,
        resolvedUrl: resolved,
        error:
          'نشانی بررسی نسخه باید با پروتکل امن HTTPS شروع شود (مثال: https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json).',
      };
    }

    if (!parsed.hostname || (!parsed.hostname.includes('.') && !isLocalHttp)) {
      return {
        valid: false,
        resolvedUrl: resolved,
        error: 'دامنه موجود در نشانی version.json معتبر نیست. لطفاً نشانی کامل را بررسی کنید.',
      };
    }

    return { valid: true, resolvedUrl: parsed.toString() };
  } catch {
    return {
      valid: false,
      resolvedUrl: resolved,
      error:
        'نشانی واردشده برای فایل version.json ساختار معتبر ندارد. لطفاً نشانی مخزن گیت‌هاب یا فایل version.json را به‌درستی وارد کنید.',
    };
  }
}

export function compareSemver(a: string, b: string): number {
  const pa = a
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = b
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function compareBuildIds(a: string, b: string): number {
  const left = String(a || '').trim();
  const right = String(b || '').trim();
  if (left === right) return 0;

  const getTimestamp = (value: string): number | null => {
    const match = value.match(/-(\d{14})$/);
    if (!match) return null;
    const stamp = match[1];
    const isoStamp = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}Z`;
    const parsed = Date.parse(isoStamp);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const leftTimestamp = getTimestamp(left);
  const rightTimestamp = getTimestamp(right);
  if (leftTimestamp !== null && rightTimestamp !== null && leftTimestamp !== rightTimestamp) {
    return leftTimestamp > rightTimestamp ? 1 : -1;
  }
  if (leftTimestamp !== null && rightTimestamp === null) return 1;
  if (leftTimestamp === null && rightTimestamp !== null) return -1;

  return left.localeCompare(right, undefined, { numeric: true });
}

export function setCustomVersionSourceUrl(url: string): void {
  const cleaned = url.trim();
  if (cleaned) {
    safeWriteStorage(CUSTOM_VERSION_URL_KEY, cleaned);
  } else {
    safeRemoveStorage(CUSTOM_VERSION_URL_KEY);
  }
  emit({
    versionSourceUrl: cleaned,
    checkedUrl: resolveVersionManifestUrl(cleaned),
    releaseInstallers: createInitialReleaseInstallers(cleaned),
  });
}

function isServiceWorkerEligibleOrigin(): boolean {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;
  return (
    window.location.protocol === 'https:' ||
    (window.location.protocol === 'http:' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'))
  );
}

export function initAppUpdater(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (isServiceWorkerEligibleOrigin()) {
    try {
      triggerSwReload = registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
          swRegistration = registration ?? null;
          emit({ swRegistered: Boolean(registration) });
          if (registration?.waiting && typeof document !== 'undefined') {
            void checkForAppUpdate(undefined, { silentOnError: true, fromSwNeedRefresh: true });
          }
          if (registration && navigator.onLine !== false) {
            registration.update().catch(() => {});
          }
        },
        onOfflineReady() {
          emit({ offlineReady: true });
        },
        onNeedRefresh() {
          // Wait for explicit user confirmation: fetch version.json & show confirmation modal on home screen
          if (typeof document !== 'undefined') {
            void checkForAppUpdate(undefined, { silentOnError: true, fromSwNeedRefresh: true });
          }
        },
        onNeedReload() {
          if (userConfirmedSwActivation) {
            dispatchSwActivatedReload();
          } else {
            window.location.reload();
          }
        },
        onRegisterError() {
          emit({ swRegistered: false });
        },
      });
    } catch {
      emit({ swRegistered: false });
    }
  }

  // In published browser/app runtime (not dev-local preview), gently check once on startup
  if (
    typeof document !== 'undefined' &&
    navigator.onLine !== false &&
    isValidPublishedBuildId(LOCAL_BUILD_ID)
  ) {
    window.setTimeout(() => {
      if (currentState.status === 'idle') {
        void checkForAppUpdate(undefined, { silentOnError: true });
      }
    }, 1200);
  }
}

interface GitHubReleaseAssetRaw {
  name?: string;
  browser_download_url?: string;
  size?: number;
  digest?: string;
}

interface GitHubReleaseRaw {
  tag_name?: string;
  name?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  assets?: GitHubReleaseAssetRaw[];
}

export function parseSha256SumsText(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (match) {
      const hash = match[1].toLowerCase();
      const rawName = match[2].trim();
      const baseName = rawName.split(/[\\/]/).pop() || rawName;
      map[baseName.toLowerCase()] = hash;
    }
  }
  return map;
}

function isValidDirectBinaryUrl(url: unknown, ext: '.exe' | '.apk', requireGitHubHost: boolean): url is string {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;
    const isGitHubHost = parsed.hostname === 'github.com' || parsed.hostname.endsWith('.github.com');
    if (requireGitHubHost && !isGitHubHost) return false;
    // Reject generic HTML pages like /releases, /releases/latest, /releases/tag/*, or /blob/*
    if (
      /\/releases\/?$/i.test(parsed.pathname) ||
      /\/releases\/latest\/?$/i.test(parsed.pathname) ||
      /\/releases\/tag\//i.test(parsed.pathname)
    ) {
      return false;
    }
    if (
      isGitHubHost &&
      !/\/releases\/(latest\/)?download\//i.test(parsed.pathname)
    ) {
      return false;
    }
    return parsed.pathname.toLowerCase().endsWith(ext);
  } catch {
    return false;
  }
}

function buildMirrorAssetIfValid(
  url: unknown,
  nameFallback: string,
  sizeBytes: unknown,
  sha256: unknown,
  ext: '.exe' | '.apk',
  releaseTag: string,
  publishedAt: string | null
): VerifiedReleaseAsset | null {
  if (!isValidDirectBinaryUrl(url, ext, false)) return null;
  const parsed = new URL(url.trim());
  const pathBase = parsed.pathname.split('/').pop() || nameFallback;
  return {
    name: pathBase,
    downloadUrl: parsed.toString(),
    sizeBytes: typeof sizeBytes === 'number' && sizeBytes > 0 ? sizeBytes : 0,
    sha256: typeof sha256 === 'string' && /^[a-f0-9]{64}$/i.test(sha256) ? sha256.toLowerCase() : undefined,
    releaseTag,
    publishedAt,
    isPrerelease: false,
    source: 'alternate-mirror',
  };
}

/**
 * Pure parser for GitHub Releases API payload with optional verified alternate-mirror fallback.
 * NEVER fabricates URLs and NEVER falls back to the generic `/releases` HTML page.
 */
export function extractVerifiedInstallersFromReleases(
  releasesPayload: unknown,
  repoFullName: string = DEFAULT_GITHUB_REPO_FULL,
  checkedAt: string = new Date().toISOString(),
  mirrorConfig?: {
    version: string;
    builtAt: string | null;
    installers: RemoteInstallersMirrorConfig;
  } | null,
  checksumsByTag?: Record<string, Record<string, string>>
): VerifiedReleaseInstallers {
  const checkedApiUrl = `https://api.github.com/repos/${repoFullName}/releases`;
  const stableWindowsAssetUrl = `https://github.com/${repoFullName}/releases/latest/download/${DEFAULT_WINDOWS_EXE_FILENAME}`;
  const stableAndroidAssetUrl = `https://github.com/${repoFullName}/releases/latest/download/${DEFAULT_ANDROID_APK_FILENAME}`;
  const mirrorTag = mirrorConfig?.version ? `v${mirrorConfig.version.replace(/^v/i, '')}` : 'mirror';
  const mirrorExe = mirrorConfig
    ? buildMirrorAssetIfValid(
        mirrorConfig.installers.windowsExeUrl,
        mirrorConfig.installers.windowsExeName || DEFAULT_WINDOWS_EXE_FILENAME,
        mirrorConfig.installers.windowsExeSizeBytes,
        mirrorConfig.installers.windowsExeSha256,
        '.exe',
        mirrorTag,
        mirrorConfig.builtAt
      )
    : null;
  const mirrorApk = mirrorConfig
    ? buildMirrorAssetIfValid(
        mirrorConfig.installers.androidApkUrl,
        mirrorConfig.installers.androidApkName || DEFAULT_ANDROID_APK_FILENAME,
        mirrorConfig.installers.androidApkSizeBytes,
        mirrorConfig.installers.androidApkSha256,
        '.apk',
        mirrorTag,
        mirrorConfig.builtAt
      )
    : null;

  if (!Array.isArray(releasesPayload)) {
    if (mirrorExe || mirrorApk) {
      return {
        status: mirrorExe && mirrorApk ? 'available' : 'partial',
        repoFullName,
        checkedApiUrl,
        stableWindowsAssetUrl,
        stableAndroidAssetUrl,
        releaseTag: mirrorTag,
        releaseName: mirrorTag,
        publishedAt: mirrorConfig?.builtAt ?? null,
        windowsExe: mirrorExe,
        androidApk: mirrorApk,
        message: 'لینک مستقیم فایل نصبی از طریق سرور جایگزین معتبر تأیید شد.',
        lastCheckedAt: checkedAt,
      };
    }
    return {
      status: 'error',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl,
      stableAndroidAssetUrl,
      releaseTag: null,
      releaseName: null,
      publishedAt: null,
      windowsExe: null,
      androidApk: null,
      message: 'پاسخ دریافت‌شده از سرویس Releases گیت‌هاب قالب معتبر نداشت.',
      lastCheckedAt: checkedAt,
    };
  }

  const publishedReleases = (releasesPayload as GitHubReleaseRaw[]).filter(
    (rel) => rel && !rel.draft && Array.isArray(rel.assets)
  );

  let windowsExe: VerifiedReleaseAsset | null = null;
  let androidApk: VerifiedReleaseAsset | null = null;
  let primaryRelease: GitHubReleaseRaw | null = null;

  const resolveAssetHash = (
    asset: GitHubReleaseAssetRaw,
    tag: string
  ): string | undefined => {
    const digestHash =
      typeof asset.digest === 'string' && /^sha256:[a-f0-9]{64}$/i.test(asset.digest)
        ? asset.digest.slice(7).toLowerCase()
        : undefined;
    const sumHash =
      asset.name && checksumsByTag?.[tag]?.[asset.name.toLowerCase()]
        ? checksumsByTag[tag][asset.name.toLowerCase()]
        : undefined;
    if (digestHash && sumHash && digestHash !== sumHash) {
      return undefined;
    }
    return digestHash || sumHash;
  };

  if (publishedReleases.length > 0) {
    const orderedReleases = [
      ...publishedReleases.filter((r) => !r.prerelease),
      ...publishedReleases.filter((r) => Boolean(r.prerelease)),
    ];

    for (const rel of orderedReleases) {
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const tag =
        typeof rel.tag_name === 'string' && rel.tag_name.trim() ? rel.tag_name.trim() : 'release';
      const publishedAt = typeof rel.published_at === 'string' ? rel.published_at : null;
      const isPrerelease = Boolean(rel.prerelease);

      if (!windowsExe) {
        const exeCandidates = assets.filter(
          (a) =>
            typeof a?.name === 'string' &&
            a.name.toLowerCase().endsWith('.exe') &&
            !a.name.toLowerCase().endsWith('.blockmap') &&
            isValidDirectBinaryUrl(a.browser_download_url, '.exe', true) &&
            typeof a.size === 'number' &&
            a.size > 0
        );
        const preferredExe =
          exeCandidates.find((a) => /setup|installer/i.test(a.name || '')) ?? exeCandidates[0];

        if (preferredExe && preferredExe.name && preferredExe.browser_download_url) {
          windowsExe = {
            name: preferredExe.name,
            downloadUrl: preferredExe.browser_download_url,
            sizeBytes: preferredExe.size || 0,
            sha256: resolveAssetHash(preferredExe, tag),
            releaseTag: tag,
            publishedAt,
            isPrerelease,
            source: 'github-releases',
          };
          primaryRelease ??= rel;
        }
      }

      if (!androidApk) {
        const apkCandidates = assets.filter(
          (a) =>
            typeof a?.name === 'string' &&
            a.name.toLowerCase().endsWith('.apk') &&
            isValidDirectBinaryUrl(a.browser_download_url, '.apk', true) &&
            typeof a.size === 'number' &&
            a.size > 0
        );
        const preferredApk = apkCandidates[0];
        if (preferredApk && preferredApk.name && preferredApk.browser_download_url) {
          androidApk = {
            name: preferredApk.name,
            downloadUrl: preferredApk.browser_download_url,
            sizeBytes: preferredApk.size || 0,
            sha256: resolveAssetHash(preferredApk, tag),
            releaseTag: tag,
            publishedAt,
            isPrerelease,
            source: 'github-releases',
          };
          primaryRelease ??= rel;
        }
      }

      if (windowsExe && androidApk) break;
    }
  }

  // Merge verified alternate mirror if GitHub Releases lacked either asset
  windowsExe = windowsExe ?? mirrorExe;
  androidApk = androidApk ?? mirrorApk;

  if (!primaryRelease && !windowsExe && !androidApk) {
    return {
      status: 'no-release',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl,
      stableAndroidAssetUrl,
      releaseTag: null,
      releaseName: null,
      publishedAt: null,
      windowsExe: null,
      androidApk: null,
      message:
        'تا این لحظه هیچ نسخه منتشرشده‌ای (Release) شامل فایل نصبی EXE یا APK در گیت‌هاب ثبت نشده است.',
      lastCheckedAt: checkedAt,
    };
  }

  const latest = primaryRelease ?? publishedReleases[0];
  const releaseTag =
    (typeof latest?.tag_name === 'string' ? latest.tag_name : null) ??
    windowsExe?.releaseTag ??
    androidApk?.releaseTag ??
    null;
  const releaseName =
    (typeof latest?.name === 'string' && latest.name.trim() ? latest.name.trim() : null) ??
    releaseTag;
  const publishedAt =
    (typeof latest?.published_at === 'string' ? latest.published_at : null) ??
    windowsExe?.publishedAt ??
    androidApk?.publishedAt ??
    null;

  if (windowsExe && androidApk) {
    return {
      status: 'available',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl,
      stableAndroidAssetUrl,
      releaseTag,
      releaseName,
      publishedAt,
      windowsExe,
      androidApk,
      message: `فایل‌های نصبی مستقیم ویندوز (EXE) و اندروید (APK) برای نسخه ${releaseTag ?? ''} آماده دانلود هستند.`,
      lastCheckedAt: checkedAt,
    };
  }

  if (windowsExe || androidApk) {
    return {
      status: 'partial',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl,
      stableAndroidAssetUrl,
      releaseTag,
      releaseName,
      publishedAt,
      windowsExe,
      androidApk,
      message: windowsExe
        ? 'فایل نصبی ویندوز (EXE) آماده دانلود مستقیم است، اما فایل نصبی اندروید (APK) هنوز در Releases منتشر نشده است.'
        : 'فایل نصبی اندروید (APK) آماده دانلود مستقیم است، اما فایل نصبی ویندوز (EXE) هنوز در Releases منتشر نشده است.',
      lastCheckedAt: checkedAt,
    };
  }

  return {
    status: 'no-release',
    repoFullName,
    checkedApiUrl,
    stableWindowsAssetUrl,
    stableAndroidAssetUrl,
    releaseTag,
    releaseName,
    publishedAt,
    windowsExe: null,
    androidApk: null,
    message:
      'در نسخه منتشرشده Releases، فایل نصبی مستقیم EXE یا APK یافت نشد (فایل نصبی هنوز منتشر نشده است).',
    lastCheckedAt: checkedAt,
  };
}

/**
 * Resolves the direct binary download target for Windows (EXE) or Android (APK).
 * Always returns a direct binary GitHub Releases Asset URL (verified `browser_download_url`
 * when published, or the canonical stable `/releases/latest/download/<filename>` Asset URL)
 * and NEVER returns a generic `/releases` HTML page.
 */
export function getDirectInstallerTarget(
  releaseInfo: VerifiedReleaseInstallers,
  platform: 'windows' | 'android'
): DirectInstallerTarget {
  const verified = platform === 'windows' ? releaseInfo.windowsExe : releaseInfo.androidApk;
  if (verified) {
    return {
      url: verified.downloadUrl,
      fileName: verified.name,
      isVerifiedPublished: true,
      source: verified.source,
      releaseTag: verified.releaseTag,
      sizeBytes: verified.sizeBytes,
      sha256: verified.sha256,
    };
  }
  return platform === 'windows'
    ? {
        url: releaseInfo.stableWindowsAssetUrl,
        fileName: DEFAULT_WINDOWS_EXE_FILENAME,
        isVerifiedPublished: false,
        source: 'stable-release-asset',
        releaseTag: null,
        sizeBytes: 0,
      }
    : {
        url: releaseInfo.stableAndroidAssetUrl,
        fileName: DEFAULT_ANDROID_APK_FILENAME,
        isVerifiedPublished: false,
        source: 'stable-release-asset',
        releaseTag: null,
        sizeBytes: 0,
      };
}

/**
 * Verifies an installer download link before launching download so broken/dead/HTML links
 * show a direct Persian error message instead of navigating to an empty/404 page.
 */
export async function verifyInstallerDownloadUrl(
  asset: VerifiedReleaseAsset | null,
  expectedExt: '.exe' | '.apk'
): Promise<{ ok: boolean; error?: string }> {
  if (!asset || !asset.downloadUrl) {
    return {
      ok: false,
      error:
        expectedExt === '.exe'
          ? 'فایل نصبی ویندوز (EXE) در Releases یا سرور جایگزین موجود نیست.'
          : 'فایل نصبی اندروید (APK) در Releases یا سرور جایگزین موجود نیست.',
    };
  }

  if (!isValidDirectBinaryUrl(asset.downloadUrl, expectedExt, false)) {
    return {
      ok: false,
      error: 'نشانی دانلود معتبر نیست یا به صفحه عمومی به‌جای فایل نصبی اشاره می‌کند.',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      error: 'دستگاه در حالت آفلاین است. ابتدا به اینترنت متصل شوید و سپس دانلود را آغاز کنید.',
    };
  }

  // On Electron Desktop, perform real HEAD probe via Windows native network stack (zero CORS limitation)
  if (typeof window !== 'undefined' && typeof window.desktopBridge?.verifyDownloadUrl === 'function') {
    const headRes = await window.desktopBridge.verifyDownloadUrl(asset.downloadUrl);
    if (!headRes.ok) {
      return {
        ok: false,
        error: headRes.error || 'لینک دانلود فایل نصبی در دسترس نیست یا حذف شده است.',
      };
    }
    return { ok: true };
  }

  // On Web/Android: GitHub Releases URLs were already verified via live GitHub Releases API (size > 0);
  // for non-GitHub alternate mirrors, run a HEAD probe if CORS permits.
  if (asset.source === 'alternate-mirror') {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const res = await fetch(asset.downloadUrl, {
        method: 'HEAD',
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (!res.ok) {
        return {
          ok: false,
          error: `لینک دانلود در سرور جایگزین خراب یا غیرفعال است (کد خطا: HTTP ${res.status}).`,
        };
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        return {
          ok: false,
          error: 'سرور جایگزین به‌جای فایل نصبی، صفحه وب (HTML) برگرداند.',
        };
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return {
          ok: false,
          error: 'سرور دانلود در زمان مقرر پاسخ نداد. لطفاً اتصال اینترنت را بررسی کنید.',
        };
      }
      // On browser, CORS-opaque HEAD failures can occur on valid CDNs; allow direct anchor download when online
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return { ok: true };
}

/**
 * Queries GitHub Releases API with exponential backoff retries to verify real published EXE/APK direct download URLs.
 */
export async function checkVerifiedReleaseInstallers(
  overrideUrl?: string,
  retryOptions?: RetryBackoffOptions
): Promise<VerifiedReleaseInstallers> {
  const sourceUrl = overrideUrl !== undefined ? overrideUrl : currentState.versionSourceUrl;
  const stable = buildStableReleaseAssetUrls(sourceUrl);
  const repoFullName = stable.repoFullName;
  const checkedApiUrl = `https://api.github.com/repos/${repoFullName}/releases`;
  const nowIso = new Date().toISOString();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineState: VerifiedReleaseInstallers = {
      status: 'offline',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl: stable.windowsExeUrl,
      stableAndroidAssetUrl: stable.androidApkUrl,
      releaseTag: null,
      releaseName: null,
      publishedAt: null,
      windowsExe: null,
      androidApk: null,
      message: 'دستگاه در حالت آفلاین است؛ امکان بررسی فایل‌های منتشرشده در Releases گیت‌هاب وجود ندارد.',
      lastCheckedAt: nowIso,
    };
    emit({ releaseInstallers: offlineState });
    return offlineState;
  }

  emit({
    releaseInstallers: {
      ...currentState.releaseInstallers,
      status: 'loading',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl: stable.windowsExeUrl,
      stableAndroidAssetUrl: stable.androidApkUrl,
      message: 'در حال بررسی فایل‌های نصبی منتشرشده در Releases گیت‌هاب...',
    },
  });

  const fetchRes = await fetchWithExponentialBackoff(
    checkedApiUrl,
    { Accept: 'application/vnd.github+json' },
    {
      maxRetries: retryOptions?.maxRetries ?? 2,
      baseDelayMs: retryOptions?.baseDelayMs ?? 600,
      maxDelayMs: retryOptions?.maxDelayMs ?? 3000,
    }
  );

  if (fetchRes.networkError) {
    if (cachedManifestInstallers) {
      const mirrorOnly = extractVerifiedInstallersFromReleases(
        null,
        repoFullName,
        nowIso,
        cachedManifestInstallers
      );
      if (mirrorOnly.status === 'available' || mirrorOnly.status === 'partial') {
        emit({ releaseInstallers: mirrorOnly });
        return mirrorOnly;
      }
    }
    const errState: VerifiedReleaseInstallers = {
      status: 'error',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl: stable.windowsExeUrl,
      stableAndroidAssetUrl: stable.androidApkUrl,
      releaseTag: null,
      releaseName: null,
      publishedAt: null,
      windowsExe: null,
      androidApk: null,
      message:
        fetchRes.networkError === 'timeout'
          ? 'زمان انتظار برای دریافت فهرست Releases گیت‌هاب پس از تلاش‌های مجدد به پایان رسید.'
          : 'اتصال به سرویس Releases گیت‌هاب برقرار نشد (خطای شبکه یا محدودیت دسترسی).',
      lastCheckedAt: nowIso,
    };
    emit({ releaseInstallers: errState });
    return errState;
  }

  if (!fetchRes.ok) {
    const msg =
      fetchRes.status === 403
        ? 'محدودیت موقت تعداد درخواست‌های API گیت‌هاب (HTTP 403). چند دقیقه بعد مجدداً تلاش کنید.'
        : fetchRes.status === 404
          ? 'مخزن یا بخش Releases گیت‌هاب در نشانی مشخص‌شده یافت نشد (HTTP 404).'
          : `بررسی Releases گیت‌هاب با خطای HTTP ${fetchRes.status} مواجه شد.`;
    const errState: VerifiedReleaseInstallers = {
      status: 'error',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl: stable.windowsExeUrl,
      stableAndroidAssetUrl: stable.androidApkUrl,
      releaseTag: null,
      releaseName: null,
      publishedAt: null,
      windowsExe: null,
      androidApk: null,
      message: msg,
      lastCheckedAt: nowIso,
    };
    emit({ releaseInstallers: errState });
    return errState;
  }

  try {
    const payload = JSON.parse(fetchRes.bodyText) as unknown;
    const checksumsByTag: Record<string, Record<string, string>> = {};
    if (Array.isArray(payload)) {
      const published = (payload as GitHubReleaseRaw[]).filter((rel) => rel && !rel.draft && Array.isArray(rel.assets));
      for (const rel of published.slice(0, 3)) {
        const tag = typeof rel.tag_name === 'string' && rel.tag_name.trim() ? rel.tag_name.trim() : 'release';
        const sumsAsset = rel.assets?.find(
          (a) => typeof a?.name === 'string' && a.name.toLowerCase() === 'sha256sums.txt' && a.browser_download_url
        );
        if (sumsAsset?.browser_download_url) {
          const sumRes = await fetchWithExponentialBackoff(
            sumsAsset.browser_download_url,
            { Accept: 'text/plain' },
            { maxRetries: 1, baseDelayMs: 400, maxDelayMs: 1200 }
          );
          if (sumRes.ok && sumRes.bodyText) {
            checksumsByTag[tag] = parseSha256SumsText(sumRes.bodyText);
          }
        }
      }
    }
    const parsed = extractVerifiedInstallersFromReleases(
      payload,
      repoFullName,
      nowIso,
      cachedManifestInstallers,
      checksumsByTag
    );
    emit({ releaseInstallers: parsed });
    return parsed;
  } catch {
    const errState: VerifiedReleaseInstallers = {
      status: 'error',
      repoFullName,
      checkedApiUrl,
      stableWindowsAssetUrl: stable.windowsExeUrl,
      stableAndroidAssetUrl: stable.androidApkUrl,
      releaseTag: null,
      releaseName: null,
      publishedAt: null,
      windowsExe: null,
      androidApk: null,
      message: 'پاسخ دریافت‌شده از سرویس Releases گیت‌هاب قالب معتبر JSON نداشت.',
      lastCheckedAt: nowIso,
    };
    emit({ releaseInstallers: errState });
    return errState;
  }
}

function buildReadableNetworkReport(
  endpoints: NetworkEndpointRecord[],
  succeeded: boolean
): NetworkDiagnosticSnapshot {
  const conn = readNetworkConnectionInfo();
  const totalAttempts = endpoints.reduce((sum, ep) => sum + ep.attempts, 0);
  const retryCount = Math.max(0, totalAttempts - endpoints.length);

  let summaryPersian: string;
  if (!conn.onlineFlag) {
    summaryPersian =
      'سیستم عامل وضعیت شبکه دستگاه را «آفلاین» گزارش می‌کند. لطفاً اتصال Wi-Fi یا کابل شبکه را بررسی کنید.';
  } else if (succeeded) {
    summaryPersian = `اتصال به سرورهای گیت‌هاب برقرار است${conn.connectionType ? ` (نوع ارتباط: ${conn.connectionType})` : ''}.`;
  } else {
    const hasTimeout = endpoints.some((e) => e.outcome === 'timeout');
    const hasCors = endpoints.some((e) => e.outcome === 'cors-error');
    const has404 = endpoints.every((e) => e.outcome === 'http-error' && e.httpStatus === 404);
    if (has404) {
      summaryPersian =
        'اتصال اینترنت برقرار است، اما فایل نسخه در هیچ‌یک از نشانی‌های بررسی‌شده یافت نشد (خطای ۴۰۴).';
    } else if (hasTimeout) {
      summaryPersian =
        'دستگاه به شبکه محلی متصل است، اما سرورهای گیت‌هاب در مهلت زمانی پاسخ ندادند (احتمال کندی اینترنت، محدودیت شبکه سازمانی یا نیاز به بررسی پروکسی/فایروال).';
    } else if (hasCors) {
      summaryPersian =
        'دستگاه به شبکه متصل است، اما مرورگر به دلیل خطای شبکه یا محدودیت CORS/فیلترینگ نتوانست پاسخ سرورهای گیت‌هاب را دریافت کند.';
    } else {
      summaryPersian =
        'دستگاه به شبکه محلی متصل است، اما ارتباط با تمامی سرورهای گیت‌هاب پس از تلاش مجدد (توقف نمایی) ناموفق بود. وضعیت اینترنت، پروکسی سیستم یا فایروال را بررسی کنید.';
    }
  }

  return {
    onlineFlag: conn.onlineFlag,
    connectionType: conn.connectionType,
    downlinkMbps: conn.downlinkMbps,
    rttMs: conn.rttMs,
    totalAttempts,
    retryCount,
    endpoints,
    summaryPersian,
  };
}

/**
 * Resolves the active local app version directly from the installed native app directory:
 * - Windows Electron: reads version.json from D:\Daftar-Fani-Golzar\AppBundle\current (or bundled dist)
 * - Android Capacitor: reads Capacitor WebView serverBasePath & DATA/app-bundle/active-meta.json
 * - Web / Chrome PWA: uses the active build version
 */
export async function refreshNativeLocalVersionInfo(): Promise<{
  version: string;
  buildId: string;
  localBundleDir: string | null;
  localBundleSource: LocalBundleSource;
}> {
  const platform = detectRuntimePlatform();

  if (platform === 'electron' && typeof window !== 'undefined' && window.desktopBridge?.getLocalVersionInfo) {
    try {
      const info = await window.desktopBridge.getLocalVersionInfo();
      if (info?.ok) {
        const version = info.version || LOCAL_APP_VERSION;
        const buildId = info.buildId || LOCAL_BUILD_ID;
        const localBundleSource: LocalBundleSource = info.isOtaBundle
          ? 'electron-ota'
          : 'electron-bundled';
        const activatedNotice = resolvePostActivationNotice(version, buildId);
        emit({
          currentVersion: version,
          currentBuildId: buildId,
          localBundleDir: info.activeDistDir || null,
          localBundleSource,
          ...(activatedNotice ? { updateCompletedNotice: activatedNotice } : {}),
        });
        return { version, buildId, localBundleDir: info.activeDistDir || null, localBundleSource };
      }
    } catch {
      // Fall back to compiled constants
    }
  }

  if (platform === 'android' && typeof window !== 'undefined' && window.Capacitor) {
    try {
      const basePathRes = await invokeCapacitorPlugin<{ path?: string }>(
        'WebView',
        'getServerBasePath',
        {}
      );
      const serverBasePath = typeof basePathRes?.path === 'string' && basePathRes.path.trim()
        ? basePathRes.path.trim()
        : null;
      const isOta = Boolean(serverBasePath && serverBasePath.includes('app-bundle'));
      let version = LOCAL_APP_VERSION;
      let buildId = LOCAL_BUILD_ID;

      try {
        const metaRes = await invokeCapacitorPlugin<{ data?: string }>('Filesystem', 'readFile', {
          path: 'app-bundle/active-meta.json',
          directory: 'DATA',
          encoding: 'utf8',
        });
        if (metaRes?.data && isOta) {
          const parsed = JSON.parse(metaRes.data) as { version?: string; buildId?: string };
          if (parsed.version && compareSemver(parsed.version, LOCAL_APP_VERSION) >= 0) {
            version = parsed.version;
            if (parsed.buildId) buildId = parsed.buildId;
          }
        }
      } catch {
        // No OTA metadata yet; using bundled APK version
      }

      if (isOta) {
        // Safeguard against Android WebView.setServerBasePath reloading the page
        // before the previous JS frame completes persistServerBasePath: idempotently
        // persist the active OTA serverBasePath on boot so cold restarts never revert.
        void invokeCapacitorPlugin('WebView', 'persistServerBasePath', {});
      }

      const localBundleSource: LocalBundleSource = isOta ? 'android-ota' : 'android-bundled';
      const localBundleDir = serverBasePath || 'assets/public (حافظه داخلی اپلیکیشن اندروید)';
      const activatedNotice = resolvePostActivationNotice(version, buildId);
      emit({
        currentVersion: version,
        currentBuildId: buildId,
        localBundleDir,
        localBundleSource,
        ...(activatedNotice ? { updateCompletedNotice: activatedNotice } : {}),
      });
      return { version, buildId, localBundleDir, localBundleSource };
    } catch {
      // Fall back to compiled constants
    }
  }

  return {
    version: currentState.currentVersion || LOCAL_APP_VERSION,
    buildId: currentState.currentBuildId || LOCAL_BUILD_ID,
    localBundleDir: currentState.localBundleDir,
    localBundleSource: currentState.localBundleSource,
  };
}

/**
 * Resolves the GitHub Pages base URL used to download OTA native bundles (`native-bundle/update-manifest.json`).
 */
export function resolveUpdateBundleBaseUrl(customUrl?: string): string {
  const trimmed = (customUrl || '').trim();
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        const cleanPath = parsed.pathname.replace(/\/version\.json$/i, '/');
        return `${parsed.origin}${cleanPath.endsWith('/') ? cleanPath : `${cleanPath}/`}`;
      }
      if (parsed.hostname.endsWith('.github.io')) {
        const cleanPath = parsed.pathname.replace(/\/version\.json$/i, '/');
        return `${parsed.origin}${cleanPath.endsWith('/') ? cleanPath : `${cleanPath}/`}`;
      }
    } catch {
      // Fall through to repo extraction
    }
  }
  const { owner, repo } = extractRepoFromSourceUrl(trimmed);
  return `https://${owner}.github.io/${repo}/`;
}

export interface CheckUpdateOptions extends RetryBackoffOptions {
  silentOnError?: boolean;
  fromSwNeedRefresh?: boolean;
}

export async function checkForAppUpdate(
  overrideUrl?: string,
  retryOptions?: CheckUpdateOptions
): Promise<AppUpdateState> {
  const silentOnError = Boolean(retryOptions?.silentOnError);
  const localInfo = await refreshNativeLocalVersionInfo();
  const rawSource = overrideUrl !== undefined ? overrideUrl : currentState.versionSourceUrl;
  const validation = validateVersionSourceUrl(rawSource);

  if (!validation.valid) {
    if (silentOnError) return currentState;
    const errText = validation.error || 'نشانی فایل version.json نامعتبر است.';
    emit({
      checkedUrl: validation.resolvedUrl,
      needRefresh: false,
      updatePromptOpen: false,
      status: 'error',
      errorCategory: 'invalid-url',
      errorMessage: errText,
      httpStatus: null,
      swWarning: null,
      retryStatusText: null,
      updateProgressText: null,
      networkReport: null,
      statusMessage: errText,
    });
    return currentState;
  }

  const baseManifestUrl = validation.resolvedUrl;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (silentOnError) return currentState;
    const offlineReport = buildReadableNetworkReport([], false);
    emit({
      checkedUrl: baseManifestUrl,
      needRefresh: false,
      updatePromptOpen: false,
      status: 'offline',
      errorCategory: 'offline',
      errorMessage: NETWORK_ERROR_MESSAGE,
      httpStatus: null,
      retryStatusText: null,
      updateProgressText: null,
      networkReport: offlineReport,
      statusMessage: NETWORK_ERROR_MESSAGE,
    });
    return currentState;
  }

  if (!silentOnError) {
    emit({
      checkedUrl: baseManifestUrl,
      status: 'checking',
      errorCategory: null,
      errorMessage: null,
      httpStatus: null,
      swWarning: null,
      retryStatusText: null,
      updateProgressText: null,
      networkReport: null,
      statusMessage: 'در حال اتصال به گیت‌هاب و بررسی آخرین نسخه نرم‌افزار...',
    });
  }

  const nowIso = new Date().toISOString();
  safeWriteStorage(LAST_CHECK_KEY, nowIso);

  let foundUpdate = false;
  let swWarning: string | null = null;
  let swWaitingFound = Boolean(retryOptions?.fromSwNeedRefresh);

  // 1. Check Service Worker waiting status without silently activating it (prompt-only)
  if (isServiceWorkerEligibleOrigin()) {
    try {
      const reg = swRegistration ?? (await navigator.serviceWorker.getRegistration());
      if (reg) {
        swRegistration = reg;
        await updateServiceWorkerWithTimeout(reg, 2500);
        if (reg.waiting) {
          swWaitingFound = true;
        } else if (reg.installing && navigator.serviceWorker.controller) {
          const installingWorker = reg.installing;
          await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              installingWorker.removeEventListener('statechange', onStateChange);
              resolve();
            };
            const onStateChange = () => {
              if (installingWorker.state === 'installed' || installingWorker.state === 'redundant') {
                finish();
              }
            };
            installingWorker.addEventListener('statechange', onStateChange);
            if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
              window.setTimeout(finish, 350);
            } else {
              finish();
            }
          });
          if (reg.waiting) {
            swWaitingFound = true;
          }
        }
      }
    } catch {
      swWarning =
        'بررسی Service Worker مرورگر با خطا مواجه شد، اما بررسی مستقیم نسخه از سرور به‌صورت مستقل انجام شد.';
    }
  }

  const activeLocalVersion = localInfo.version || LOCAL_APP_VERSION;
  const activeLocalBuildId = localInfo.buildId || LOCAL_BUILD_ID;

  // 2. Check version.json mirrors with exponential backoff retry on each mirror
  const candidateUrls = buildVersionFallbackCandidates(rawSource, baseManifestUrl);
  const attemptedUrls: string[] = [];
  const endpointRecords: NetworkEndpointRecord[] = [];

  let activeUrl = baseManifestUrl;
  let usedFallback = false;
  let fallbackSourceLabel: string | null = null;
  let lastFetchRes: ResilientFetchResult = {
    ok: false,
    status: 0,
    bodyText: '',
    networkError: 'network',
    attempts: 0,
  };
  let parsedData: RemoteVersionManifest | null = null;
  let fallbackManifestCandidate: {
    parsed: RemoteVersionManifest;
    activeUrl: string;
    usedFallback: boolean;
    fallbackSourceLabel: string | null;
    fetchRes: ResilientFetchResult;
  } | null = null;
  let hadInvalidJson = false;

  for (let i = 0; i < candidateUrls.length; i++) {
    const candidate = candidateUrls[i];
    const label = getEndpointLabel(candidate);
    attemptedUrls.push(candidate);
    const bustUrl = new URL(candidate);
    if (!candidate.includes('api.github.com/repos/')) {
      bustUrl.searchParams.set('t', String(Date.now()));
    }
    activeUrl = candidate;

    let res = await fetchWithExponentialBackoff(bustUrl.toString(), undefined, {
      maxRetries: retryOptions?.maxRetries ?? 1,
      baseDelayMs: retryOptions?.baseDelayMs ?? 300,
      maxDelayMs: retryOptions?.maxDelayMs ?? 600,
      timeoutMs: retryOptions?.timeoutMs ?? 5000,
      onRetry: (nextAttempt, totalAttempts, delayMs) => {
        retryOptions?.onRetry?.(nextAttempt, totalAttempts, delayMs);
        if (!silentOnError) {
          emit({
            retryStatusText: `عدم پاسخ از ${label} — تلاش مجدد (${nextAttempt - 1} از ${totalAttempts - 1}) پس از ${Math.round(delayMs / 100) / 10} ثانیه...`,
          });
        }
      },
    });
    let parsed = res.ok ? parseRemoteVersionManifest(res.bodyText) : null;

    // A transient Pages/CDN edge response can be HTTP 200 while still containing HTML
    // or truncated JSON. Retry once with a fresh cache-busting key before reporting JSON failure.
    if (res.ok && !parsed) {
      const retryBustUrl = new URL(candidate);
      retryBustUrl.searchParams.set('t', `${Date.now()}-json-retry`);
      const retryRes = await fetchWithExponentialBackoff(retryBustUrl.toString(), undefined, {
        maxRetries: 0,
        baseDelayMs: 0,
        maxDelayMs: 0,
        timeoutMs: retryOptions?.timeoutMs ?? 5000,
      });
      const retryParsed = retryRes.ok ? parseRemoteVersionManifest(retryRes.bodyText) : null;
      res = { ...retryRes, attempts: res.attempts + retryRes.attempts };
      parsed = retryParsed;
    }

    lastFetchRes = res;

    if (res.ok) {
      if (parsed) {
        endpointRecords.push({
          label,
          url: candidate,
          outcome: 'ok',
          httpStatus: res.status,
          attempts: res.attempts,
        });

        const candVersion = (parsed.version || activeLocalVersion).trim();
        const candBuildId = typeof parsed.buildId === 'string' ? parsed.buildId.trim() : null;
        const candHasValidBuild = isValidPublishedBuildId(candBuildId);
        const candVersionCmp = compareSemver(candVersion, activeLocalVersion);
        const candIsOlder =
          candHasValidBuild &&
          (candVersionCmp < 0 ||
            (candVersionCmp === 0 && compareBuildIds(candBuildId as string, activeLocalBuildId) < 0));

        if (candHasValidBuild && !candIsOlder) {
          parsedData = parsed;
          usedFallback = i > 0;
          fallbackSourceLabel = i > 0 ? label : null;
          break;
        }

        if (!fallbackManifestCandidate) {
          fallbackManifestCandidate = {
            parsed,
            activeUrl: candidate,
            usedFallback: i > 0,
            fallbackSourceLabel: i > 0 ? label : null,
            fetchRes: res,
          };
        }
        continue;
      }
      hadInvalidJson = true;
      endpointRecords.push({
        label,
        url: candidate,
        outcome: 'invalid-json',
        httpStatus: res.status,
        attempts: res.attempts,
      });
    } else {
      endpointRecords.push({
        label,
        url: candidate,
        outcome:
          res.networkError === 'timeout'
            ? 'timeout'
            : res.networkError === 'cors'
              ? 'cors-error'
              : res.networkError === 'network'
                ? 'network-error'
                : 'http-error',
        httpStatus: res.status > 0 ? res.status : undefined,
        attempts: res.attempts,
      });
    }
  }

  if (!parsedData && fallbackManifestCandidate) {
    parsedData = fallbackManifestCandidate.parsed;
    activeUrl = fallbackManifestCandidate.activeUrl;
    usedFallback = fallbackManifestCandidate.usedFallback;
    fallbackSourceLabel = fallbackManifestCandidate.fallbackSourceLabel;
    lastFetchRes = fallbackManifestCandidate.fetchRes;
  }

  // Cache optional alternate installer mirror from version.json BEFORE checking Releases
  if (parsedData?.installers) {
    cachedManifestInstallers = {
      version: parsedData.version || LOCAL_APP_VERSION,
      builtAt: typeof parsedData.builtAt === 'string' ? parsedData.builtAt : null,
      installers: parsedData.installers,
    };
  }

  // 3. Only query GitHub Releases as a last-resort version fallback if ALL version.json mirrors failed
  if (!parsedData) {
    const releaseInfo = await checkVerifiedReleaseInstallers(rawSource, retryOptions);
    if (releaseInfo.releaseTag && /\d+\.\d+/.test(releaseInfo.releaseTag)) {
      const cleanTagVersion = releaseInfo.releaseTag.replace(/^v/i, '').trim();
      parsedData = {
        version: cleanTagVersion,
        builtAt: releaseInfo.publishedAt ?? undefined,
        notes: [],
      };
      activeUrl = releaseInfo.checkedApiUrl;
      usedFallback = true;
      fallbackSourceLabel = 'GitHub Releases API (نسخه برچسب انتشار)';
      endpointRecords.push({
        label: 'GitHub Releases API',
        url: releaseInfo.checkedApiUrl,
        outcome: 'ok',
        httpStatus: 200,
        attempts: 1,
      });
    } else {
      endpointRecords.push({
        label: 'GitHub Releases API',
        url: releaseInfo.checkedApiUrl,
        outcome: releaseInfo.status === 'error' ? 'network-error' : 'ok',
        attempts: 1,
      });
    }
  }

  if (!parsedData) {
    if (
      (retryOptions?.fromSwNeedRefresh || Boolean(swRegistration?.waiting)) &&
      isValidPublishedBuildId(activeLocalBuildId)
    ) {
      const currentActiveKey = `${activeLocalVersion}|${activeLocalBuildId}`;
      const sameBuildGuard = readSameBuildReloadGuard();
      const isBlockedSwLoop = Boolean(
        silentOnError &&
          sameBuildGuard &&
          sameBuildGuard.targetKey === currentActiveKey &&
          sameBuildGuard.fromKey === currentActiveKey
      );
      if (!isBlockedSwLoop) {
        const suppressed = readDismissedPreUpdateKeys().has(currentActiveKey);
        emit({
          checkedUrl: activeUrl,
          attemptedUrls,
          retryStatusText: null,
          networkReport: buildReadableNetworkReport(endpointRecords, false),
          needRefresh: true,
          updatePromptOpen: !silentOnError || !suppressed,
          remoteVersion: activeLocalVersion,
          remoteBuildId: activeLocalBuildId,
          remoteBuiltAt: null,
          remoteNotes: [],
          lastCheckedAt: nowIso,
          status: 'update-available',
          updateStage: 'update-available',
          errorCategory: null,
          errorMessage: null,
          swWarning:
            'فایل جدید توسط Service Worker مرورگر آماده شده است؛ دسترسی به version.json سرور برقرار نشد اما با تأیید شما نسخه جدید فعال می‌شود.',
          updateHostBlockedReason: null,
          statusMessage: 'به‌روزرسانی آماده در Service Worker مرورگر شناسایی شد و منتظر تأیید شماست.',
        });
        return currentState;
      }
    }

    if (silentOnError) return currentState;
    const networkReport = buildReadableNetworkReport(endpointRecords, false);

    if (hadInvalidJson && lastFetchRes.ok) {
      const jsonErr =
        'پاسخ دریافت‌شده از نشانی version.json قالب معتبر JSON ندارد یا فاقد فیلد نسخه (version) است.';
      emit({
        checkedUrl: activeUrl,
        usedFallback: false,
        fallbackSourceLabel: null,
        attemptedUrls,
        retryStatusText: null,
        networkReport,
        needRefresh: false,
        updatePromptOpen: false,
        lastCheckedAt: nowIso,
        status: 'error',
        errorCategory: 'json',
        errorMessage: jsonErr,
        httpStatus: lastFetchRes.status,
        swWarning,
        statusMessage: jsonErr,
      });
      return currentState;
    }

    if (lastFetchRes.networkError) {
      const category: UpdateErrorCategory =
        lastFetchRes.networkError === 'cors' ? 'cors' : 'network';

      emit({
        checkedUrl: activeUrl,
        usedFallback: false,
        fallbackSourceLabel: null,
        attemptedUrls,
        retryStatusText: null,
        networkReport,
        needRefresh: false,
        updatePromptOpen: false,
        lastCheckedAt: nowIso,
        status: 'error',
        errorCategory: category,
        errorMessage: NETWORK_ERROR_MESSAGE,
        httpStatus: null,
        swWarning,
        statusMessage: NETWORK_ERROR_MESSAGE,
      });
      return currentState;
    }

    emit({
      checkedUrl: activeUrl,
      usedFallback: false,
      fallbackSourceLabel: null,
      attemptedUrls,
      retryStatusText: null,
      networkReport,
      needRefresh: false,
      updatePromptOpen: false,
      lastCheckedAt: nowIso,
      status: 'error',
      errorCategory: 'http',
      errorMessage: NETWORK_ERROR_MESSAGE,
      httpStatus: lastFetchRes.status,
      swWarning,
      statusMessage: NETWORK_ERROR_MESSAGE,
    });
    return currentState;
  }

  const remoteVersion = (parsedData.version || activeLocalVersion).trim();
  const remoteBuildId = typeof parsedData.buildId === 'string' ? parsedData.buildId.trim() : null;
  const remoteBuiltAt = typeof parsedData.builtAt === 'string' ? parsedData.builtAt.trim() : null;
  const rawRemoteNotes = sanitizeChangelogNotes(
    Array.isArray(parsedData.notes)
      ? parsedData.notes
      : Array.isArray(parsedData.changelog)
        ? parsedData.changelog
        : []
  );
  const remoteNotes = filterPreviouslyAppliedNotes(rawRemoteNotes, remoteBuildId);

  // Guard: reject updates when remote Build ID is missing or equals 'dev-local'
  if (!isValidPublishedBuildId(remoteBuildId)) {
    const invalidBuildMessage =
      'فایل نسخه منتشرشده فاقد Build ID معتبر است (یا مقدار dev-local دارد)؛ به‌روزرسانی تأیید نشد.';
    if (silentOnError) return currentState;
    emit({
      checkedUrl: activeUrl,
      usedFallback,
      fallbackSourceLabel,
      attemptedUrls,
      retryStatusText: null,
      networkReport: buildReadableNetworkReport(endpointRecords, true),
      needRefresh: false,
      updatePromptOpen: false,
      remoteVersion,
      remoteBuildId,
      remoteBuiltAt,
      remoteNotes,
      lastCheckedAt: nowIso,
      status: 'error',
      updateStage: 'failed',
      errorCategory: 'json',
      errorMessage: invalidBuildMessage,
      httpStatus: lastFetchRes.status || 200,
      swWarning,
      statusMessage: invalidBuildMessage,
    });
    return currentState;
  }

  const validRemoteBuildId = remoteBuildId as string;
  const versionComparison = compareSemver(remoteVersion, activeLocalVersion);
  if (versionComparison < 0) {
    const staleVersionMessage =
      'نسخه موجود روی سرور از نسخه نصب‌شده قدیمی‌تر است؛ برای جلوگیری از بازگشت ناخواسته، به‌روزرسانی انجام نشد.';
    emit({
      checkedUrl: activeUrl,
      usedFallback,
      fallbackSourceLabel,
      attemptedUrls,
      retryStatusText: null,
      networkReport: buildReadableNetworkReport(endpointRecords, true),
      needRefresh: false,
      updatePromptOpen: false,
      remoteVersion,
      remoteBuildId: validRemoteBuildId,
      remoteBuiltAt,
      remoteNotes,
      lastCheckedAt: nowIso,
      status: 'error',
      updateStage: 'failed',
      errorCategory: 'json',
      errorMessage: staleVersionMessage,
      httpStatus: lastFetchRes.status || 200,
      swWarning,
      statusMessage: staleVersionMessage,
    });
    return currentState;
  }

  if (versionComparison > 0) {
    foundUpdate = true;
  } else {
    const buildComparison = compareBuildIds(validRemoteBuildId, activeLocalBuildId);
    if (buildComparison < 0) {
      const staleBuildMessage =
        'شناسه ساخت موجود روی سرور از نسخه نصب‌شده قدیمی‌تر است؛ برای جلوگیری از بازگشت ناخواسته، به‌روزرسانی انجام نشد.';
      emit({
        checkedUrl: activeUrl,
        usedFallback,
        fallbackSourceLabel,
        attemptedUrls,
        retryStatusText: null,
        networkReport: buildReadableNetworkReport(endpointRecords, true),
        needRefresh: false,
        updatePromptOpen: false,
        remoteVersion,
        remoteBuildId: validRemoteBuildId,
        remoteBuiltAt,
        remoteNotes,
        lastCheckedAt: nowIso,
        status: 'error',
        updateStage: 'failed',
        errorCategory: 'json',
        errorMessage: staleBuildMessage,
        httpStatus: lastFetchRes.status || 200,
        swWarning,
        statusMessage: staleBuildMessage,
      });
      return currentState;
    }
    if (buildComparison > 0 || swWaitingFound) {
      foundUpdate = true;
    }
  }

  const successReport = buildReadableNetworkReport(endpointRecords, true);
  const promptKey = `${remoteVersion}|${validRemoteBuildId}`;
  const currentActiveKey = `${activeLocalVersion}|${activeLocalBuildId}`;
  const suppressedKeys = readDismissedPreUpdateKeys();
  const wasDeferredOrDismissed = suppressedKeys.has(promptKey);
  const sameBuildGuard = readSameBuildReloadGuard();
  const isBlockedSameBuildLoop = Boolean(
    silentOnError &&
      sameBuildGuard &&
      sameBuildGuard.targetKey === promptKey &&
      sameBuildGuard.fromKey === currentActiveKey
  );

  if (foundUpdate) {
    if (isBlockedSameBuildLoop) {
      emit({
        checkedUrl: activeUrl,
        usedFallback,
        fallbackSourceLabel,
        attemptedUrls,
        retryStatusText: null,
        networkReport: successReport,
        needRefresh: false,
        updatePromptOpen: false,
        remoteVersion,
        remoteBuildId: validRemoteBuildId,
        remoteBuiltAt,
        remoteNotes,
        lastCheckedAt: nowIso,
        status: 'up-to-date',
        updateStage: 'up-to-date',
        errorCategory: null,
        errorMessage: null,
        httpStatus: lastFetchRes.status || 200,
        swWarning,
        updateHostBlockedReason: sameBuildGuard?.message || null,
        statusMessage:
          sameBuildGuard?.message ||
          'بارگذاری مجدد برای این نسخه قبلاً انجام شده اما میزبان همچنان نسخه فعلی را ارائه می‌دهد.',
      });
      return currentState;
    }

    if (!silentOnError && sameBuildGuard) {
      safeRemoveStorage(SAME_BUILD_RELOAD_GUARD_KEY);
    }

    const shouldOpenModal = !silentOnError || !wasDeferredOrDismissed;
    emit({
      checkedUrl: activeUrl,
      usedFallback,
      fallbackSourceLabel,
      attemptedUrls,
      retryStatusText: null,
      networkReport: successReport,
      needRefresh: true,
      updatePromptOpen: shouldOpenModal,
      remoteVersion,
      remoteBuildId: validRemoteBuildId,
      remoteBuiltAt,
      remoteNotes,
      lastCheckedAt: nowIso,
      status: 'update-available',
      updateStage: 'update-available',
      errorCategory: null,
      errorMessage: null,
      httpStatus: lastFetchRes.status || 200,
      swWarning,
      updateHostBlockedReason: null,
      statusMessage: `نسخه جدید (${remoteVersion} · ساخت ${validRemoteBuildId}) آماده تأیید و اجراست.`,
    });
  } else {
    safeRemoveStorage(SAME_BUILD_RELOAD_GUARD_KEY);
    emit({
      checkedUrl: activeUrl,
      usedFallback,
      fallbackSourceLabel,
      attemptedUrls,
      retryStatusText: null,
      networkReport: successReport,
      needRefresh: false,
      updatePromptOpen: false,
      remoteVersion,
      remoteBuildId: validRemoteBuildId,
      remoteBuiltAt,
      remoteNotes,
      lastCheckedAt: nowIso,
      status: 'up-to-date',
      updateStage: 'up-to-date',
      errorCategory: null,
      errorMessage: null,
      httpStatus: lastFetchRes.status || 200,
      swWarning,
      updateHostBlockedReason: null,
      statusMessage: UP_TO_DATE_STATUS_MESSAGE,
    });
  }

  return currentState;
}

/**
 * Applies a pending Service Worker update or performs a safe shell cache clear + reload.
 * IMPORTANT: Never touches IndexedDB (`daftar-fani-golzar-db`) or user records.
 */
export async function applyAppUpdate(forceHardRefresh = false): Promise<void> {
  if (typeof window === 'undefined') return;

  if (!currentState.needRefresh && currentState.status !== 'update-available') {
    emit({
      status: 'up-to-date',
      updateStage: 'up-to-date',
      updatePromptOpen: false,
      updateProgressText: null,
      statusMessage: UP_TO_DATE_STATUS_MESSAGE,
    });
    return;
  }

  const targetVer = currentState.remoteVersion || currentState.currentVersion || LOCAL_APP_VERSION;
  const targetBuild = currentState.remoteBuildId || '';
  if (!isValidPublishedBuildId(targetBuild)) {
    const errMsg =
      'به‌روزرسانی بدون Build ID معتبر منتشرشده قابل اجرا نیست (مقدار dev-local مجاز نیست).';
    emit({
      status: 'error',
      updateStage: 'failed',
      updatePromptOpen: false,
      errorCategory: 'json',
      errorMessage: errMsg,
      statusMessage: errMsg,
    });
    return;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false && forceHardRefresh) {
    emit({
      status: 'offline',
      updateStage: 'failed',
      errorCategory: 'offline',
      errorMessage: NETWORK_ERROR_MESSAGE,
      statusMessage: NETWORK_ERROR_MESSAGE,
    });
    return;
  }

  emit({
    status: 'updating',
    updateStage: 'downloading',
    updatePromptOpen: false,
    errorCategory: null,
    errorMessage: null,
    statusMessage: 'در حال دریافت آخرین تغییرات و به‌روزرسانی محلی (بدون تغییر در اطلاعات شما)...',
  });

  const previousPendingRaw = safeReadStorage(PENDING_UPDATE_TARGET_KEY);
  const previousNoticeRaw = safeReadStorage(UPDATE_COMPLETED_NOTICE_KEY);
  const previousLastSeenVersionRaw = safeReadStorage(LAST_SEEN_VERSION_KEY);
  const previousActionAtRaw = safeReadStorage(LAST_UPDATE_ACTION_KEY);

  try {
    // Clear prior loop guard because user explicitly initiated a fresh activation attempt.
    safeRemoveStorage(SAME_BUILD_RELOAD_GUARD_KEY);
    // Record pending target with exact changelog; post-update modal promotes ONLY AFTER new build activates.
    const recordedPending = recordPendingUpdateTarget(
      targetVer,
      targetBuild,
      currentState.currentVersion || LOCAL_APP_VERSION,
      currentState.currentBuildId || LOCAL_BUILD_ID,
      currentState.remoteBuiltAt,
      currentState.remoteNotes
    );
    if (recordedPending) {
      safeWriteStorage(
        PENDING_UPDATE_TARGET_KEY,
        JSON.stringify({
          ...recordedPending,
          previousActionAt: previousActionAtRaw || null,
        })
      );
    }
    safeWriteStorage(LAST_UPDATE_ACTION_KEY, new Date().toISOString());

    emit({
      needRefresh: false,
      updatePromptOpen: false,
      updateHostBlockedReason: null,
      updateStage: 'ready-to-activate',
      statusMessage: 'نسخه جدید دریافت شد؛ در حال فعال‌سازی و بارگذاری مجدد...',
    });

    const forcePurgeAndReload = async () => {
      if ('caches' in window) {
        const cacheNames = await window.caches.keys();
        await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
      }

      if (isServiceWorkerEligibleOrigin()) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }

      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('updated', String(Date.now()));
      const rootEntryUrl = new URL('./', window.location.href).toString();
      const indexHtmlUrl = new URL('./index.html', window.location.href).toString();
      await Promise.allSettled([
        fetch(nextUrl.toString(), { cache: 'reload' }),
        fetch(rootEntryUrl, { cache: 'reload' }),
        fetch(indexHtmlUrl, { cache: 'reload' }),
      ]);
      window.location.replace(nextUrl.toString());
    };

    if (!forceHardRefresh && (triggerSwReload || swRegistration?.waiting) && swRegistration?.waiting) {
      userConfirmedSwActivation = true;
      swReloadDispatched = false;
      const onControllerChange = () => {
        dispatchSwActivatedReload();
      };

      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.addEventListener) {
        navigator.serviceWorker.addEventListener('controllerchange', onControllerChange, {
          once: true,
        });
      }

      if (typeof window.setTimeout === 'function') {
        swFallbackTimer = window.setTimeout(() => {
          if (swReloadDispatched) return;
          swReloadDispatched = true;
          swFallbackTimer = undefined;
          if (typeof navigator !== 'undefined' && navigator.serviceWorker?.removeEventListener) {
            navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
          }
          void forcePurgeAndReload();
        }, 1800);
      }

      if (triggerSwReload) {
        await triggerSwReload(true);
      } else {
        swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      return;
    }

    await forcePurgeAndReload();
  } catch (error) {
    if (previousPendingRaw) safeWriteStorage(PENDING_UPDATE_TARGET_KEY, previousPendingRaw);
    else safeRemoveStorage(PENDING_UPDATE_TARGET_KEY);
    if (previousNoticeRaw) safeWriteStorage(UPDATE_COMPLETED_NOTICE_KEY, previousNoticeRaw);
    else safeRemoveStorage(UPDATE_COMPLETED_NOTICE_KEY);
    if (previousLastSeenVersionRaw) safeWriteStorage(LAST_SEEN_VERSION_KEY, previousLastSeenVersionRaw);
    else safeRemoveStorage(LAST_SEEN_VERSION_KEY);
    if (previousActionAtRaw) safeWriteStorage(LAST_UPDATE_ACTION_KEY, previousActionAtRaw);
    else safeRemoveStorage(LAST_UPDATE_ACTION_KEY);

    const message = error instanceof Error ? error.message : 'اعمال به‌روزرسانی وب کامل نشد.';
    emit({
      status: 'error',
      updateStage: 'failed',
      errorCategory: 'network',
      errorMessage: message,
      statusMessage: message,
      updateProgressText: null,
    });
  }
}

function isTextBundleFile(relPath: string): boolean {
  return /\.(html?|js|mjs|css|json|svg|txt|webmanifest|xml)$/i.test(relPath);
}

async function fetchBinaryWithBackoff(
  url: string,
  maxRetries = DEFAULT_BACKOFF_MAX_RETRIES
): Promise<Blob | null> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
    try {
      const res = await fetch(url, { cache: 'no-store', signal: controller?.signal });
      if (res.ok) {
        return await res.blob();
      }
      if (res.status === 404 || res.status === 403 || res.status === 400) {
        return null;
      }
    } catch {
      // Retry transient network failure
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (attempt < maxRetries) {
      const delayMs = Math.min(
        DEFAULT_BACKOFF_MAX_DELAY_MS,
        DEFAULT_BACKOFF_BASE_DELAY_MS * Math.pow(2, attempt)
      );
      await sleep(delayMs);
    }
  }
  return null;
}

/**
 * Downloads the latest relative web bundle directly into Android's local app directory
 * (`DATA/app-bundle/v_<buildId>`) and switches Capacitor's built-in WebView serverBasePath
 * to boot the updated bundle immediately on `https://localhost` (100% preserving IndexedDB).
 */
export async function applyAndroidNativeBundleUpdate(
  baseUrl: string
): Promise<{
  ok: boolean;
  upToDate?: boolean;
  version?: string;
  buildId?: string;
  filesCount?: number;
  error?: string;
}> {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const candidateBases = [`${normalizedBase}native-bundle/`, normalizedBase];

  let manifest: {
    version?: string;
    buildId?: string;
    builtAt?: string;
    notes?: string[];
    files?: string[];
    fileHashes?: Record<string, string>;
  } | null = null;
  let activeBase = '';

  for (const candidateBase of candidateBases) {
    const mRes = await fetchWithExponentialBackoff(
      `${candidateBase}update-manifest.json?t=${Date.now()}`
    );
    if (mRes.ok) {
      try {
        const parsed = JSON.parse(mRes.bodyText) as {
          version?: string;
          buildId?: string;
          builtAt?: string;
          notes?: string[];
          files?: string[];
          fileHashes?: Record<string, string>;
        };
        if (parsed && Array.isArray(parsed.files) && parsed.files.includes('index.html')) {
          manifest = parsed;
          activeBase = candidateBase;
          break;
        }
      } catch {
        // Try next candidate
      }
    }
  }

  if (!manifest || !activeBase || !manifest.files) {
    return { ok: false, error: NETWORK_ERROR_MESSAGE };
  }

  const remoteVersion = String(manifest.version || '').trim();
  const remoteBuildId = String(manifest.buildId || '').trim();
  if (!remoteVersion || !isValidPublishedBuildId(remoteBuildId)) {
    return {
      ok: false,
      error: 'فایل مانیفست به‌روزرسانی فاقد نسخه یا Build ID معتبر منتشرشده است (مقدار dev-local مجاز نیست).',
    };
  }

  const versionComparison = compareSemver(
    remoteVersion,
    currentState.currentVersion || LOCAL_APP_VERSION
  );
  if (versionComparison < 0) {
    return {
      ok: false,
      error:
        'نسخه موجود روی سرور از نسخه نصب‌شده قدیمی‌تر است؛ برای جلوگیری از بازگشت نسخه، به‌روزرسانی متوقف شد.',
    };
  }
  const buildComparison = compareBuildIds(remoteBuildId, currentState.currentBuildId);
  if (versionComparison === 0 && buildComparison < 0) {
    return {
      ok: false,
      error:
        'شناسه ساخت موجود روی سرور از نسخه نصب‌شده قدیمی‌تر است؛ به‌روزرسانی برای جلوگیری از بازگشت نسخه متوقف شد.',
    };
  }
  if (versionComparison === 0 && buildComparison === 0) {
    return {
      ok: true,
      upToDate: true,
      version: remoteVersion,
      buildId: remoteBuildId,
      filesCount: 0,
    };
  }

  const safeFiles = manifest.files.filter(
    (f) =>
      typeof f === 'string' &&
      f.length > 0 &&
      !f.includes('..') &&
      !f.startsWith('/') &&
      !f.includes('\\')
  );
  const fileHashes = manifest.fileHashes;
  if (
    !safeFiles.includes('index.html') ||
    safeFiles.length > 250 ||
    !fileHashes ||
    safeFiles.some((rel) => !/^[a-f0-9]{64}$/i.test(String(fileHashes[rel] || '')))
  ) {
    return {
      ok: false,
      error: 'فهرست فایل‌ها یا اطلاعات یکپارچگی SHA-256 بسته اندروید ناقص یا نامعتبر است.',
    };
  }

  const safeTag = String(manifest.buildId || manifest.version || Date.now()).replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );
  const bundleDirRel = `app-bundle/v_${safeTag}`;

  for (let idx = 0; idx < safeFiles.length; idx++) {
    const rel = safeFiles[idx];
    emit({
      status: 'updating',
      updateStage: 'downloading',
      updateProgressText: `در حال دریافت و بررسی SHA-256 فایل ${idx + 1} از ${safeFiles.length}...`,
    });

    const fileUrl = `${activeBase}${rel.split('/').map(encodeURIComponent).join('/')}?t=${Date.now()}`;
    const blob = await fetchBinaryWithBackoff(fileUrl);
    if (!blob) {
      return { ok: false, error: NETWORK_ERROR_MESSAGE };
    }
    const bytes = await blob.arrayBuffer();
    if (!globalThis.crypto?.subtle) {
      return {
        ok: false,
        error: 'امکان بررسی SHA-256 در این نسخه اندروید فعال نیست؛ بسته برای حفظ امنیت فعال نشد.',
      };
    }
    emit({
      status: 'updating',
      updateStage: 'verifying-integrity',
    });
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    const actualHash = Array.from(new Uint8Array(digest))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('');
    if (actualHash !== String(fileHashes[rel]).toLowerCase()) {
      return {
        ok: false,
        error: `بررسی سلامت فایل ${rel} ناموفق بود؛ بسته اندروید فعال نشد.`,
      };
    }

    if (isTextBundleFile(rel)) {
      let content = new TextDecoder('utf-8').decode(bytes);
      if (rel === 'index.html') {
        if (!/<html/i.test(content) && !/<!doctype/i.test(content)) {
          return { ok: false, error: 'فایل index.html دریافت‌شده معتبر نیست.' };
        }
        content = content.replace(/(["'(])\/Daftar-Fani-Golzar-App\//gi, '$1./');
      }
      const written = await invokeCapacitorPlugin('Filesystem', 'writeFile', {
        path: `${bundleDirRel}/${rel}`,
        data: content,
        directory: 'DATA',
        encoding: 'utf8',
        recursive: true,
      });
      if (written === null) {
        return { ok: false, error: 'دسترسی نوشتن در دایرکتوری محلی اپلیکیشن اندروید فعال نیست.' };
      }
    } else {
      const b64 = await blobToBase64Raw(blob);
      const written = await invokeCapacitorPlugin('Filesystem', 'writeFile', {
        path: `${bundleDirRel}/${rel}`,
        data: b64,
        directory: 'DATA',
        recursive: true,
      });
      if (written === null) {
        return { ok: false, error: 'دسترسی نوشتن در دایرکتوری محلی اپلیکیشن اندروید فعال نیست.' };
      }
    }
  }

  const uriRes = await invokeCapacitorPlugin<{ uri?: string }>('Filesystem', 'getUri', {
    path: bundleDirRel,
    directory: 'DATA',
  });
  const nativePath = uriRes?.uri ? decodeURIComponent(uriRes.uri.replace(/^file:\/\//i, '')) : '';
  if (!nativePath) {
    return { ok: false, error: 'مسیر دایرکتوری محلی بسته جدید اندروید قابل خواندن نبود.' };
  }

  const activeMetaPath = 'app-bundle/active-meta.json';
  let previousMetaRaw: string | null = null;
  try {
    const previousMetaRes = await invokeCapacitorPlugin<{ data?: string }>(
      'Filesystem',
      'readFile',
      { path: activeMetaPath, directory: 'DATA', encoding: 'utf8' }
    );
    previousMetaRaw = typeof previousMetaRes?.data === 'string' ? previousMetaRes.data : null;
  } catch {
    previousMetaRaw = null;
  }
  const previousBasePathRes = await invokeCapacitorPlugin<{ path?: string }>(
    'WebView',
    'getServerBasePath',
    {}
  );
  const previousServerBasePath =
    typeof previousBasePathRes?.path === 'string' && previousBasePathRes.path.trim()
      ? previousBasePathRes.path.trim()
      : null;

  const restorePreviousMeta = async () => {
    if (previousMetaRaw !== null) {
      await invokeCapacitorPlugin('Filesystem', 'writeFile', {
        path: activeMetaPath,
        data: previousMetaRaw,
        directory: 'DATA',
        encoding: 'utf8',
        recursive: true,
      });
    } else {
      await invokeCapacitorPlugin('Filesystem', 'deleteFile', {
        path: activeMetaPath,
        directory: 'DATA',
      });
    }
  };

  emit({
    status: 'updating',
    updateStage: 'ready-to-activate',
    updateProgressText: 'در حال فعال‌سازی نسخه جدید روی حافظه داخلی اپلیکیشن...',
  });

  const previousNotice = currentState.updateCompletedNotice;
  const previousLastUpdateActionAt = currentState.lastUpdateActionAt;
  const prevPendingRaw = safeReadStorage(PENDING_UPDATE_TARGET_KEY);
  const prevNoticeRaw = safeReadStorage(UPDATE_COMPLETED_NOTICE_KEY);
  const prevLastSeenVersionRaw = safeReadStorage(LAST_SEEN_VERSION_KEY);
  const prevActionAtRaw = safeReadStorage(LAST_UPDATE_ACTION_KEY);

  try {
    await invokeCapacitorPlugin('Filesystem', 'writeFile', {
      path: activeMetaPath,
      data: JSON.stringify(
        {
          version: remoteVersion,
          buildId: remoteBuildId,
          builtAt: manifest.builtAt || new Date().toISOString(),
          bundleDir: bundleDirRel,
        },
        null,
        2
      ),
      directory: 'DATA',
      encoding: 'utf8',
      recursive: true,
    });

    recordPendingUpdateTarget(
      remoteVersion,
      remoteBuildId,
      currentState.currentVersion || LOCAL_APP_VERSION,
      currentState.currentBuildId || LOCAL_BUILD_ID,
      manifest.builtAt ?? null,
      sanitizeChangelogNotes(manifest.notes)
    );
    safeWriteStorage(LAST_UPDATE_ACTION_KEY, new Date().toISOString());

    const switched = await invokeCapacitorPlugin('WebView', 'setServerBasePath', {
      path: nativePath,
    });
    if (switched === null) {
      throw new Error('پل WebView اندروید برای تغییر مسیر نسخه محلی در دسترس نیست.');
    }
    await invokeCapacitorPlugin('WebView', 'persistServerBasePath', {});
  } catch (error) {
    try {
      if (previousServerBasePath && previousServerBasePath !== 'public') {
        await invokeCapacitorPlugin('WebView', 'setServerBasePath', {
          path: previousServerBasePath,
        });
      } else {
        await invokeCapacitorPlugin('WebView', 'setServerAssetPath', { path: 'public' });
      }
      await invokeCapacitorPlugin('WebView', 'persistServerBasePath', {});
    } catch {
      // Keep original error
    }
    try {
      await restorePreviousMeta();
    } catch {
      // Best-effort metadata rollback
    }
    if (prevPendingRaw) safeWriteStorage(PENDING_UPDATE_TARGET_KEY, prevPendingRaw);
    else safeRemoveStorage(PENDING_UPDATE_TARGET_KEY);
    if (prevNoticeRaw) safeWriteStorage(UPDATE_COMPLETED_NOTICE_KEY, prevNoticeRaw);
    else safeRemoveStorage(UPDATE_COMPLETED_NOTICE_KEY);
    if (prevLastSeenVersionRaw) safeWriteStorage(LAST_SEEN_VERSION_KEY, prevLastSeenVersionRaw);
    else safeRemoveStorage(LAST_SEEN_VERSION_KEY);
    if (prevActionAtRaw) safeWriteStorage(LAST_UPDATE_ACTION_KEY, prevActionAtRaw);
    else safeRemoveStorage(LAST_UPDATE_ACTION_KEY);

    const message =
      error instanceof Error ? error.message : 'فعال‌سازی بسته جدید اندروید ناموفق بود.';
    emit({
      status: 'error',
      updateStage: 'failed',
      errorCategory: 'network',
      errorMessage: message,
      statusMessage: message,
      updateProgressText: null,
      updateCompletedNotice: previousNotice,
      lastUpdateActionAt: previousLastUpdateActionAt,
    });
    return { ok: false, error: message };
  }

  return {
    ok: true,
    version: remoteVersion,
    buildId: remoteBuildId,
    filesCount: safeFiles.length,
  };
}

const ELECTRON_OTA_STALL_TIMEOUT_MS = 75 * 1000;
const ELECTRON_OTA_MAX_TIMEOUT_MS = 4 * 60 * 1000;
const POST_ACTIVATION_RELOAD_FALLBACK_MS = 2500;
const POST_ACTIVATION_STUCK_RECOVERY_MS = 7000;

let activeUpdateOperationId = 0;
let lastOtaProgressAt = 0;
let postActivationFallbackTimer: ReturnType<typeof setTimeout> | undefined;
let postActivationRecoveryTimer: ReturnType<typeof setTimeout> | undefined;

function clearPostActivationTimers(): void {
  if (postActivationFallbackTimer !== undefined) {
    clearTimeout(postActivationFallbackTimer);
    postActivationFallbackTimer = undefined;
  }
  if (postActivationRecoveryTimer !== undefined) {
    clearTimeout(postActivationRecoveryTimer);
    postActivationRecoveryTimer = undefined;
  }
}

function unrefIfNodeTimer(timer: ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>): void {
  if (timer && typeof (timer as { unref?: () => void }).unref === 'function') {
    (timer as { unref: () => void }).unref();
  }
}

/**
 * Cancels an in-flight update check or native OTA download cleanly and guarantees
 * the UI never remains stuck in a busy/updating state.
 */
export async function cancelAppUpdate(): Promise<AppUpdateState> {
  activeUpdateOperationId += 1;
  clearPostActivationTimers();
  if (swFallbackTimer !== undefined) {
    clearTimeout(swFallbackTimer);
    swFallbackTimer = undefined;
  }

  if (typeof window !== 'undefined' && typeof window.desktopBridge?.cancelBundleUpdate === 'function') {
    try {
      await window.desktopBridge.cancelBundleUpdate();
    } catch {
      // Best-effort native cancellation; renderer state must still recover immediately
    }
  }

  if (currentState.status === 'updating' || currentState.status === 'checking') {
    const hasPendingOffer = Boolean(currentState.needRefresh && currentState.remoteVersion);
    emit({
      status: hasPendingOffer ? 'update-available' : 'idle',
      updateStage: hasPendingOffer ? 'update-available' : 'idle',
      updatePromptOpen: false,
      updateProgressText: null,
      retryStatusText: null,
      errorCategory: null,
      errorMessage: null,
      statusMessage: 'عملیات به‌روزرسانی متوقف شد. هر زمان مایل بودید می‌توانید دوباره تلاش کنید.',
    });
  } else if (currentState.updatePromptOpen) {
    emit({ updatePromptOpen: false });
  }

  return currentState;
}

/**
 * Direct native/PWA updater across platforms:
 * Checks manifest + SHA-256 integrity, enforces anti-downgrade & upToDate guards,
 * and shows post-activation banner ONLY after the new version activates cleanly.
 */
export async function syncNativeUpdateManifestNow(
  overrideUrl?: string,
  watchdogOverrides?: {
    stallTimeoutMs?: number;
    maxTimeoutMs?: number;
    reloadFallbackMs?: number;
    stuckRecoveryMs?: number;
  }
): Promise<AppUpdateState> {
  if (overrideUrl !== undefined) {
    setCustomVersionSourceUrl(overrideUrl);
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineReport = buildReadableNetworkReport([], false);
    emit({
      status: 'offline',
      updateStage: 'failed',
      updatePromptOpen: false,
      errorCategory: 'offline',
      errorMessage: NETWORK_ERROR_MESSAGE,
      updateProgressText: null,
      networkReport: offlineReport,
      statusMessage: NETWORK_ERROR_MESSAGE,
    });
    return currentState;
  }

  const opId = ++activeUpdateOperationId;
  clearPostActivationTimers();
  lastOtaProgressAt = Date.now();

  const platform = detectRuntimePlatform();
  if (platform === 'electron' || platform === 'android') {
    await refreshNativeLocalVersionInfo();
    if (opId !== activeUpdateOperationId) {
      return currentState;
    }
  }

  const bundleBaseUrl = resolveUpdateBundleBaseUrl(
    overrideUrl !== undefined ? overrideUrl : currentState.versionSourceUrl
  );

  if (platform === 'web') {
    return applyUnifiedAppUpdate(overrideUrl);
  }

  emit({
    status: 'updating',
    updateStage: 'downloading',
    updatePromptOpen: false,
    errorCategory: null,
    errorMessage: null,
    retryStatusText: null,
    checkedUrl: `${bundleBaseUrl}native-bundle/update-manifest.json`,
    updateProgressText:
      platform === 'electron'
        ? 'در حال دریافت مستقیم update-manifest.json و بررسی SHA-256 فایل‌های ویندوز...'
        : 'در حال دریافت مستقیم update-manifest.json و بررسی SHA-256 فایل‌های اندروید...',
    statusMessage: 'در حال دریافت بسته جدید و راستی‌آزمایی یکپارچگی فایل‌ها...',
  });

  if (platform === 'electron') {
    if (typeof window !== 'undefined' && typeof window.desktopBridge?.applyBundleUpdate === 'function') {
      type ApplyBundleResult = {
        ok: boolean;
        upToDate?: boolean;
        cancelled?: boolean;
        busy?: boolean;
        version?: string;
        buildId?: string;
        builtAt?: string;
        notes?: string[];
        activeDistDir?: string;
        error?: string;
      };

      const stallTimeoutMs = watchdogOverrides?.stallTimeoutMs ?? ELECTRON_OTA_STALL_TIMEOUT_MS;
      const maxTimeoutMs = watchdogOverrides?.maxTimeoutMs ?? ELECTRON_OTA_MAX_TIMEOUT_MS;
      const reloadFallbackMs = watchdogOverrides?.reloadFallbackMs ?? POST_ACTIVATION_RELOAD_FALLBACK_MS;
      const stuckRecoveryMs = watchdogOverrides?.stuckRecoveryMs ?? POST_ACTIVATION_STUCK_RECOVERY_MS;
      const startedAt = Date.now();
      lastOtaProgressAt = startedAt;

      let res: ApplyBundleResult;
      let watchdogInterval: ReturnType<typeof setInterval> | undefined;
      try {
        const ipcPromise = window.desktopBridge.applyBundleUpdate({ baseUrl: bundleBaseUrl });
        const watchdogPromise = new Promise<ApplyBundleResult>((resolve) => {
          const pollMs = Math.min(2000, Math.max(25, Math.floor(stallTimeoutMs / 4)));
          watchdogInterval = setInterval(() => {
            if (opId !== activeUpdateOperationId) {
              resolve({ ok: false, cancelled: true, error: 'عملیات به‌روزرسانی توسط کاربر لغو شد.' });
              return;
            }
            const now = Date.now();
            if (now - lastOtaProgressAt >= stallTimeoutMs) {
              void window.desktopBridge?.cancelBundleUpdate?.().catch(() => {});
              resolve({
                ok: false,
                error:
                  'دریافت فایل‌های به‌روزرسانی بدون پیشرفت متوقف شد (زمان انتظار). لطفاً وضعیت اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.',
              });
              return;
            }
            if (now - startedAt >= maxTimeoutMs) {
              void window.desktopBridge?.cancelBundleUpdate?.().catch(() => {});
              resolve({
                ok: false,
                error: 'مهلت کلی دریافت بسته به‌روزرسانی به پایان رسید؛ نسخه فعلی بدون تغییر باقی ماند.',
              });
            }
          }, pollMs);
          unrefIfNodeTimer(watchdogInterval);
        });

        res = await Promise.race([ipcPromise, watchdogPromise]);
      } catch (error) {
        if (opId !== activeUpdateOperationId) {
          return currentState;
        }
        const message = error instanceof Error ? error.message : NETWORK_ERROR_MESSAGE;
        emit({
          status: 'error',
          updateStage: 'failed',
          updatePromptOpen: false,
          errorCategory: 'network',
          errorMessage: message,
          updateProgressText: null,
          statusMessage: message,
        });
        return currentState;
      } finally {
        if (watchdogInterval !== undefined) {
          clearInterval(watchdogInterval);
          watchdogInterval = undefined;
        }
      }

      if (opId !== activeUpdateOperationId || res.cancelled) {
        if (currentState.status === 'updating') {
          const hasPendingOffer = Boolean(currentState.needRefresh && currentState.remoteVersion);
          emit({
            status: hasPendingOffer ? 'update-available' : 'idle',
            updateStage: hasPendingOffer ? 'update-available' : 'idle',
            updatePromptOpen: false,
            updateProgressText: null,
            statusMessage: 'عملیات به‌روزرسانی لغو شد.',
          });
        }
        return currentState;
      }

      if (res.ok && res.upToDate) {
        const version = res.version || currentState.currentVersion;
        const buildId = res.buildId || currentState.currentBuildId;
        emit({
          status: 'up-to-date',
          updateStage: 'up-to-date',
          currentVersion: version,
          currentBuildId: buildId,
          remoteVersion: version,
          remoteBuildId: buildId,
          localBundleDir: res.activeDistDir || currentState.localBundleDir,
          needRefresh: false,
          updatePromptOpen: false,
          updateProgressText: null,
          statusMessage: UP_TO_DATE_STATUS_MESSAGE,
        });
        return currentState;
      }

      if (res.ok && isValidPublishedBuildId(res.buildId)) {
        const nextVersion = res.version || currentState.currentVersion;
        const nextBuildId = String(res.buildId);
        const approvedNotes = filterPreviouslyAppliedNotes(
          Array.isArray(res.notes) && res.notes.length > 0 ? res.notes : currentState.remoteNotes,
          nextBuildId
        );
        recordPendingUpdateTarget(
          nextVersion,
          nextBuildId,
          currentState.currentVersion || LOCAL_APP_VERSION,
          currentState.currentBuildId || LOCAL_BUILD_ID,
          res.builtAt ?? currentState.remoteBuiltAt,
          approvedNotes
        );
        const nowIso = new Date().toISOString();
        safeWriteStorage(LAST_UPDATE_ACTION_KEY, nowIso);
        emit({
          status: 'updating',
          updateStage: 'ready-to-activate',
          currentVersion: nextVersion,
          currentBuildId: nextBuildId,
          remoteVersion: nextVersion,
          remoteBuildId: nextBuildId,
          localBundleDir: res.activeDistDir || currentState.localBundleDir,
          localBundleSource: 'electron-ota',
          needRefresh: false,
          updatePromptOpen: false,
          lastCheckedAt: nowIso,
          lastUpdateActionAt: nowIso,
          updateProgressText: null,
          statusMessage: `فایل‌های نسخه ${nextVersion} پس از راستی‌آزمایی SHA-256 ذخیره شدند؛ در حال فعال‌سازی و بارگذاری مجدد...`,
        });

        // Fallback reload & stuck-state recovery: if Electron's reloadIgnoringCache() was blocked
        // (for instance on an older installed EXE), trigger reload and never remain stuck in 'updating'.
        postActivationFallbackTimer = setTimeout(() => {
          postActivationFallbackTimer = undefined;
          if (opId !== activeUpdateOperationId) return;
          if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
            try {
              window.location.reload();
            } catch {
              // Recovery timer below will surface manual relaunch button
            }
          }
        }, reloadFallbackMs);
        unrefIfNodeTimer(postActivationFallbackTimer);

        postActivationRecoveryTimer = setTimeout(() => {
          postActivationRecoveryTimer = undefined;
          if (opId !== activeUpdateOperationId) return;
          if (currentState.status === 'updating') {
            emit({
              status: 'idle',
              updateStage: 'ready-to-activate',
              updatePromptOpen: false,
              updateProgressText: null,
              statusMessage: `فایل‌های نسخه ${nextVersion} با موفقیت ذخیره شدند، اما بارگذاری مجدد خودکار انجام نشد. لطفاً دکمه «راه‌اندازی مجدد برنامه» را بزنید یا یک‌بار برنامه را ببندید و دوباره باز کنید.`,
            });
          }
        }, stuckRecoveryMs);
        unrefIfNodeTimer(postActivationRecoveryTimer);

        return currentState;
      }

      const networkReport = buildReadableNetworkReport(
        [
          {
            label: 'فایل مانیفست به‌روزرسانی (update-manifest.json)',
            url: `${bundleBaseUrl}native-bundle/update-manifest.json`,
            outcome: 'network-error',
            attempts: DEFAULT_BACKOFF_MAX_RETRIES + 1,
          },
        ],
        false
      );
      emit({
        status: 'error',
        updateStage: 'failed',
        updatePromptOpen: false,
        errorCategory: 'network',
        errorMessage: res.error || NETWORK_ERROR_MESSAGE,
        updateProgressText: null,
        networkReport,
        statusMessage: res.error || NETWORK_ERROR_MESSAGE,
      });
      return currentState;
    }

    emit({
      status: 'error',
      updateStage: 'failed',
      updatePromptOpen: false,
      errorCategory: 'network',
      errorMessage:
        'نسخه فعلی نصاب ویندوز قدیمی است و پل جایگزینی مستقیم دایرکتوری را ندارد. لطفاً یک‌بار آخرین نسخه نصاب ویندوز را نصب کنید.',
      updateProgressText: null,
      statusMessage: 'نسخه فعلی نصاب ویندوز قدیمی است و پل جایگزینی مستقیم دایرکتوری را ندارد.',
    });
    return currentState;
  }

  // Android Capacitor runtime
  let androidRes: Awaited<ReturnType<typeof applyAndroidNativeBundleUpdate>>;
  try {
    androidRes = await applyAndroidNativeBundleUpdate(bundleBaseUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : NETWORK_ERROR_MESSAGE;
    androidRes = { ok: false, error: message };
  }

  if (androidRes.ok && androidRes.upToDate) {
    const version = androidRes.version || currentState.currentVersion;
    const buildId = androidRes.buildId || currentState.currentBuildId;
    emit({
      status: 'up-to-date',
      updateStage: 'up-to-date',
      currentVersion: version,
      currentBuildId: buildId,
      remoteVersion: version,
      remoteBuildId: buildId,
      needRefresh: false,
      updatePromptOpen: false,
      updateProgressText: null,
      statusMessage: UP_TO_DATE_STATUS_MESSAGE,
    });
    return currentState;
  }

  if (androidRes.ok) {
    const nextVersion = androidRes.version || currentState.currentVersion;
    const nextBuildId = androidRes.buildId || currentState.currentBuildId;
    const nowIso = new Date().toISOString();
    emit({
      status: 'updating',
      updateStage: 'ready-to-activate',
      currentVersion: nextVersion,
      currentBuildId: nextBuildId,
      remoteVersion: nextVersion,
      remoteBuildId: nextBuildId,
      localBundleSource: 'android-ota',
      needRefresh: false,
      updatePromptOpen: false,
      lastCheckedAt: nowIso,
      lastUpdateActionAt: nowIso,
      updateProgressText: null,
      statusMessage: `فایل‌های نسخه ${nextVersion} پس از راستی‌آزمایی SHA-256 در دایرکتوری اندروید اعمال شدند؛ در حال بارگذاری مجدد...`,
    });
    return currentState;
  }

  const androidReport = buildReadableNetworkReport(
    [
      {
        label: 'فایل مانیفست به‌روزرسانی (update-manifest.json)',
        url: `${bundleBaseUrl}native-bundle/update-manifest.json`,
        outcome: 'network-error',
        attempts: DEFAULT_BACKOFF_MAX_RETRIES + 1,
      },
    ],
    false
  );
  emit({
    status: 'error',
    updateStage: 'failed',
    errorCategory: 'network',
    errorMessage: androidRes.error || NETWORK_ERROR_MESSAGE,
    updateProgressText: null,
    networkReport: androidReport,
    statusMessage: androidRes.error || NETWORK_ERROR_MESSAGE,
  });
  return currentState;
}

/**
 * Checks for updates WITHOUT executing download/activation/reload until the user explicitly confirms.
 */
export async function applyUnifiedAppUpdate(overrideUrl?: string): Promise<AppUpdateState> {
  return checkForAppUpdate(overrideUrl);
}

/**
 * Executes update activation ONLY after the user explicitly clicks «تأیید و اجرای به‌روزرسانی».
 */
export async function confirmAndApplyAppUpdate(overrideUrl?: string): Promise<AppUpdateState> {
  if (!readNavigatorOnlineStatus()) {
    const decision = evaluateUpdateConnectivity(false);
    emit({
      status: 'offline',
      updateStage: 'failed',
      errorCategory: 'offline',
      errorMessage: decision.detailedMessage,
      statusMessage: decision.disabledReason || decision.detailedMessage,
      updateProgressText: null,
    });
    return currentState;
  }

  if (!currentState.needRefresh || !isValidPublishedBuildId(currentState.remoteBuildId)) {
    const errMsg =
      'به‌روزرسانی معتبر و آماده تأیید وجود ندارد؛ هیچ تغییری اعمال نشد.';
    emit({
      status: 'error',
      updateStage: 'failed',
      updatePromptOpen: false,
      errorCategory: 'json',
      errorMessage: errMsg,
      statusMessage: errMsg,
    });
    return currentState;
  }

  const platform = detectRuntimePlatform();
  if (platform === 'electron' || platform === 'android') {
    return syncNativeUpdateManifestNow(overrideUrl);
  }

  await applyAppUpdate(false);
  return currentState;
}

export function useAppUpdater() {
  const [state, setState] = useState<AppUpdateState>(currentState);

  useEffect(() => {
    const onChange = () => setState(currentState);
    listeners.add(onChange);
    void refreshNativeLocalVersionInfo();
    if (typeof window !== 'undefined' && window.location.search.includes('updated=')) {
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('updated');
        const preservedState =
          window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {};
        window.history.replaceState(preservedState, '', cleanUrl.toString());
      } catch {
        // Ignore in restricted history environments
      }
    }
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = window.desktopBridge?.onOtaProgress?.((progress) => {
      // Never resurrect a stuck 'updating' state from late IPC progress events after cancel/error/finish.
      if (currentState.status !== 'updating') return;
      lastOtaProgressAt = Date.now();
      const message =
        progress.phase === 'verifying'
          ? `دریافت ${progress.total} فایل کامل شد؛ در حال بررسی و آماده‌سازی نسخه...`
          : `دریافت فایل‌های به‌روزرسانی: ${progress.completed} از ${progress.total}`;
      emit({
        status: 'updating',
        updateStage: progress.phase === 'verifying' ? 'verifying-integrity' : 'downloading',
        updateProgressText: message,
        statusMessage: message,
      });
    });
    return () => unsubscribe?.();
  }, []);

  return {
    ...state,
    checkForUpdate: checkForAppUpdate,
    checkReleaseInstallers: checkVerifiedReleaseInstallers,
    applyUpdate: applyAppUpdate,
    syncManifestNow: syncNativeUpdateManifestNow,
    runUnifiedUpdate: applyUnifiedAppUpdate,
    confirmAndApplyUpdate: confirmAndApplyAppUpdate,
    cancelUpdate: cancelAppUpdate,
    openPreUpdatePrompt,
    dismissPreUpdatePrompt,
    refreshLocalVersion: refreshNativeLocalVersionInfo,
    dismissUpdateNotice: dismissUpdateCompletedNotice,
    getRecentUpdateInfo: getRecentUpdateElapsedMs,
    setCustomSourceUrl: setCustomVersionSourceUrl,
  };
}
