import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
  compareUnitRatesExact,
  COST_CONTROL_SCHEMA_VERSION,
  createEmptyCostControlLedger,
} from './calculations';
import { validateExecutionStageEntry } from './integratedWorkflow';
import { ProjectCostControlLedger, ProjectRelation } from './types';

/**
 * ISOLATED Local-First storage engine for Integrated Project Control & Cost Control.
 * - Dedicated IndexedDB database: `daftar_fani_project_cost_control_v1` (non-destructive v2 upgrade!).
 * - Store `ledgers`: strictly keyed by `id = projectId` (zero cross-project leakage).
 * - Store `projectRelations`: bidirectional cross-project relations (never merges project data!).
 * - localStorage fallback is used ONLY when IndexedDB is unavailable or fails to initialize;
 *   never silently resurrects deleted or missing IDB records when IndexedDB is active.
 * - Zero changes to main app database (`daftar-fani-golzar-db`, DB_VERSION = 4) or Supabase.
 */
export const COST_CONTROL_DB_NAME = 'daftar_fani_project_cost_control_v1';
export const COST_CONTROL_DB_VERSION = 2;
export const COST_CONTROL_FALLBACK_KEY = 'daftar_fani_cost_control_fallback_v1';
export const COST_CONTROL_TOMBSTONES_KEY = 'daftar_fani_cost_control_tombstones_v1';
export const PROJECT_RELATIONS_FALLBACK_KEY = 'daftar_fani_project_relations_fallback_v1';
export const PROJECT_RELATIONS_TOMBSTONES_KEY = 'daftar_fani_project_relations_tombstones_v1';
export const COST_CONTROL_UPDATED_EVENT = 'daftar-fani-cost-control-updated';
export const COST_CONTROL_STORAGE_STATUS_EVENT = 'daftar-fani-cost-control-storage-status';

interface CostControlDBSchema extends DBSchema {
  ledgers: { key: string; value: ProjectCostControlLedger };
  projectRelations: { key: string; value: ProjectRelation };
}

export type CostControlStorageMode = 'indexeddb' | 'localstorage-fallback' | 'error';

export interface CostControlStorageStatus {
  mode: CostControlStorageMode;
  lastError?: string;
  multiTabSafetyGuaranteed: boolean;
  updatedAt: string;
}

interface TombstoneEntry {
  deletedAt: string;
  deletedRevision: number;
}

let dbPromise: Promise<IDBPDatabase<CostControlDBSchema> | null> | null = null;
let activeDb: IDBPDatabase<CostControlDBSchema> | null = null;

let currentStorageStatus: CostControlStorageStatus = {
  mode: typeof indexedDB === 'undefined' ? 'localstorage-fallback' : 'indexeddb',
  multiTabSafetyGuaranteed: typeof indexedDB !== 'undefined',
  updatedAt: new Date().toISOString(),
};

function updateStorageStatus(mode: CostControlStorageMode, lastError?: string): void {
  const multiTabSafetyGuaranteed = mode === 'indexeddb';
  const changed =
    currentStorageStatus.mode !== mode ||
    currentStorageStatus.lastError !== lastError ||
    currentStorageStatus.multiTabSafetyGuaranteed !== multiTabSafetyGuaranteed;
  currentStorageStatus = {
    mode,
    lastError,
    multiTabSafetyGuaranteed,
    updatedAt: new Date().toISOString(),
  };
  if (changed && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(COST_CONTROL_STORAGE_STATUS_EVENT, { detail: currentStorageStatus })
    );
  }
}

export function getCostControlStorageStatus(): CostControlStorageStatus {
  return { ...currentStorageStatus };
}

export function resetCostControlStorageHandle(): void {
  if (activeDb) {
    try {
      activeDb.close();
    } catch {
      // ignore close errors
    }
    activeDb = null;
  }
  dbPromise = null;
}

function notifyCostControlUpdated(projectId?: string): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(COST_CONTROL_UPDATED_EVENT, { detail: { projectId } })
    );
  }
}

function formatStorageError(err: unknown, context: string): string {
  const msg = err instanceof Error ? err.message : String(err || 'خطای نامشخص');
  if (
    err instanceof Error &&
    (err.name === 'QuotaExceededError' || /quota|storage/i.test(msg))
  ) {
    return `فضای ذخیره‌سازی مرورگر تکمیل شده است (${context}). لطفاً نسخه پشتیبان تهیه و فضای مرورگر را بررسی کنید.`;
  }
  return `خطای ذخیره‌سازی در ${context}: ${msg}`;
}

export class CostControlStorageError extends Error {
  readonly code: 'COST_CONTROL_STORAGE_ERROR' | 'COST_CONTROL_QUOTA_EXCEEDED';

  constructor(message: string, isQuota = false) {
    super(message);
    this.name = 'CostControlStorageError';
    this.code = isQuota ? 'COST_CONTROL_QUOTA_EXCEEDED' : 'COST_CONTROL_STORAGE_ERROR';
  }
}

function isQuotaError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'QuotaExceededError' || /quota/i.test(err.message))
  );
}

/**
 * Serializes localStorage read-modify-write across tabs when Web Locks API is available.
 * NOTE: If `navigator.locks` is unavailable, safety is strictly single-tab and reported via storage status.
 */
async function withFallbackLock<T>(lockName: string, fn: () => T | Promise<T>): Promise<T> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.locks &&
    typeof navigator.locks.request === 'function'
  ) {
    return navigator.locks.request(lockName, { mode: 'exclusive' }, async () => await fn());
  }
  return await fn();
}

function readNormalizedRevision(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0;
}

/**
 * Parses timestamps safely to epoch milliseconds (never relies on raw ISO string comparison!).
 */
function parseTimestampMs(raw?: string | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function compareTimestamps(incomingTs?: string, existingTs?: string): 'newer' | 'older' | 'equal' | 'unknown' {
  const incMs = parseTimestampMs(incomingTs);
  const extMs = parseTimestampMs(existingTs);
  if (incMs === null && extMs === null) return 'unknown';
  if (incMs !== null && extMs === null) return 'newer';
  if (incMs === null && extMs !== null) return 'older';
  if (incMs! > extMs!) return 'newer';
  if (incMs! < extMs!) return 'older';
  return 'equal';
}

function normalizeLedger(
  raw: Partial<ProjectCostControlLedger> | null | undefined,
  projectId: string
): ProjectCostControlLedger {
  if (!raw) return createEmptyCostControlLedger(projectId);
  const items = Array.isArray(raw.items)
    ? raw.items.filter((i) => i && i.projectId === projectId)
    : [];
  // Preserve ALL work orders for this project including standalone work orders (no topic)
  // and many-to-many linked work orders (`linkedItemIds`). Never silently drop user records!
  const workOrders = Array.isArray(raw.workOrders)
    ? raw.workOrders.filter((w) => w && w.projectId === projectId)
    : [];
  const executionReports = Array.isArray(raw.executionReports)
    ? raw.executionReports.filter((r) => r && r.projectId === projectId && r.id && r.workOrderId)
    : [];
  const reviewDossiers = Array.isArray(raw.reviewDossiers)
    ? raw.reviewDossiers.filter((d) => d && d.projectId === projectId && d.id && d.workOrderId)
    : [];
  const stageControls = Array.isArray(raw.stageControls) ? raw.stageControls : [];
  const entityLinks = Array.isArray(raw.entityLinks)
    ? raw.entityLinks.filter((l) => l && l.projectId === projectId)
    : [];
  const supervisorApprovals = Array.isArray(raw.supervisorApprovals)
    ? raw.supervisorApprovals.filter((a) => a && a.projectId === projectId && a.id)
    : [];
  const projectStatements = Array.isArray(raw.projectStatements)
    ? raw.projectStatements.filter((s) => s && s.projectId === projectId && s.id)
    : [];
  const expenseDocuments = Array.isArray(raw.expenseDocuments)
    ? raw.expenseDocuments.filter((e) => e && e.projectId === projectId && e.id)
    : [];
  const customCostCategories = Array.isArray(raw.customCostCategories)
    ? Array.from(
        new Set(
          raw.customCostCategories
            .map((c) => String(c ?? '').trim())
            .filter(Boolean)
        )
      )
    : [];
  const revision = readNormalizedRevision(raw.revision);
  return {
    id: projectId,
    projectId,
    schemaVersion: COST_CONTROL_SCHEMA_VERSION,
    items,
    workOrders,
    executionReports,
    reviewDossiers,
    stageControls,
    entityLinks,
    supervisorApprovals,
    projectStatements,
    expenseDocuments,
    customCostCategories: customCostCategories.length > 0 ? customCostCategories : undefined,
    revision,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function readJsonMap<T>(key: string): Record<string, T> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, T>;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    console.warn(`[cost-control storage] failed reading ${key}:`, err);
    return {};
  }
}

function writeJsonMap<T>(key: string, map: Record<string, T>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(map));
  } catch (err) {
    const message = formatStorageError(err, key);
    updateStorageStatus(
      currentStorageStatus.mode === 'indexeddb' ? 'indexeddb' : 'error',
      message
    );
    throw new CostControlStorageError(message, isQuotaError(err));
  }
}

function readFallbackMap(): Record<string, ProjectCostControlLedger> {
  return readJsonMap<ProjectCostControlLedger>(COST_CONTROL_FALLBACK_KEY);
}

function writeFallbackMap(map: Record<string, ProjectCostControlLedger>): void {
  writeJsonMap(COST_CONTROL_FALLBACK_KEY, map);
}

function readLedgerTombstones(): Record<string, TombstoneEntry> {
  return readJsonMap<TombstoneEntry>(COST_CONTROL_TOMBSTONES_KEY);
}

function recordLedgerTombstone(projectId: string, deletedRevision: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const tombstones = readLedgerTombstones();
  tombstones[projectId] = { deletedAt: new Date().toISOString(), deletedRevision };
  writeJsonMap(COST_CONTROL_TOMBSTONES_KEY, tombstones);
}

function clearLedgerTombstone(projectId: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const tombstones = readLedgerTombstones();
  if (projectId in tombstones) {
    delete tombstones[projectId];
    writeJsonMap(COST_CONTROL_TOMBSTONES_KEY, tombstones);
  }
}

function readFallbackRelations(): Record<string, ProjectRelation> {
  return readJsonMap<ProjectRelation>(PROJECT_RELATIONS_FALLBACK_KEY);
}

function writeFallbackRelations(map: Record<string, ProjectRelation>): void {
  writeJsonMap(PROJECT_RELATIONS_FALLBACK_KEY, map);
}

function readRelationTombstones(): Record<string, TombstoneEntry> {
  return readJsonMap<TombstoneEntry>(PROJECT_RELATIONS_TOMBSTONES_KEY);
}

function recordRelationTombstone(id: string, deletedRevision: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const tombstones = readRelationTombstones();
  tombstones[id] = { deletedAt: new Date().toISOString(), deletedRevision };
  writeJsonMap(PROJECT_RELATIONS_TOMBSTONES_KEY, tombstones);
}

function clearRelationTombstone(id: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const tombstones = readRelationTombstones();
  if (id in tombstones) {
    delete tombstones[id];
    writeJsonMap(PROJECT_RELATIONS_TOMBSTONES_KEY, tombstones);
  }
}

async function getCostControlDB(): Promise<IDBPDatabase<CostControlDBSchema> | null> {
  if (typeof indexedDB === 'undefined') {
    updateStorageStatus(
      'localstorage-fallback',
      'IndexedDB در این محیط در دسترس نیست؛ برنامه موقتاً از localStorage استفاده می‌کند (ایمنی چندتبری تضمین نمی‌شود).'
    );
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB<CostControlDBSchema>(COST_CONTROL_DB_NAME, COST_CONTROL_DB_VERSION, {
      upgrade(db) {
        // Strictly non-destructive upgrade: keeps every existing v1 ledger untouched
        if (!db.objectStoreNames.contains('ledgers')) {
          db.createObjectStore('ledgers', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('projectRelations')) {
          db.createObjectStore('projectRelations', { keyPath: 'id' });
        }
      },
      blocking() {
        resetCostControlStorageHandle();
      },
    })
      .then((db) => {
        activeDb = db;
        updateStorageStatus('indexeddb');
        return db;
      })
      .catch((err) => {
        dbPromise = null;
        updateStorageStatus(
          'localstorage-fallback',
          formatStorageError(err, 'راه‌اندازی IndexedDB — سوئیچ به localStorage fallback')
        );
        return null as unknown as IDBPDatabase<CostControlDBSchema>;
      });
  }
  const db = await dbPromise;
  return db || null;
}

/**
 * Loads a project ledger.
 * IMPORTANT (Section C-1): When IndexedDB IS available and the record is absent,
 * stale localStorage copies are NEVER resurrected automatically into IndexedDB.
 */
export async function loadProjectCostControlLedger(
  projectId: string
): Promise<ProjectCostControlLedger> {
  if (!projectId) return createEmptyCostControlLedger('');
  const db = await getCostControlDB();
  if (db) {
    try {
      const record = await db.get('ledgers', projectId);
      if (record) {
        return normalizeLedger(record, projectId);
      }
      // IndexedDB is authoritative when active: absent record means empty/deleted — DO NOT resurrect from localStorage!
      return createEmptyCostControlLedger(projectId);
    } catch (err) {
      const message = formatStorageError(err, `بارگذاری پروژه ${projectId} از IndexedDB`);
      updateStorageStatus('error', message);
      throw new CostControlStorageError(message, isQuotaError(err));
    }
  }

  // Fallback ONLY when IndexedDB is genuinely unavailable or failed to initialize
  const tombstones = readLedgerTombstones();
  if (projectId in tombstones) {
    return createEmptyCostControlLedger(projectId);
  }
  return normalizeLedger(readFallbackMap()[projectId], projectId);
}

const projectSaveQueues = new Map<string, Promise<unknown>>();
let globalBarrier: Promise<unknown> = Promise.resolve();
const relationQueues = new Map<string, Promise<unknown>>();

export class CostControlConflictError extends Error {
  readonly code = 'COST_CONTROL_CONFLICT';
  readonly projectId: string;
  readonly expectedRevision: number;
  readonly actualRevision: number;

  constructor(projectId: string, expectedRevision: number, actualRevision: number) {
    super(
      `تعارض در ذخیره‌سازی (نسخه قدیمی): اطلاعات این پروژه هم‌زمان تغییر کرده است (نسخه ارسالی: ${expectedRevision}، نسخه فعلی: ${actualRevision}). برای جلوگیری از حذف یا بازنویسی اطلاعات جدید، ذخیره متوقف شد؛ لطفاً صفحه را بازآوری کرده و مجدداً تلاش کنید.`
    );
    this.name = 'CostControlConflictError';
    this.projectId = projectId;
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export interface SaveCostControlLedgerOptions {
  /** Explicit base revision read before editing; defaults to ledger.revision (or 0 for legacy/new) */
  expectedRevision?: number;
  /** Internal escape hatch strictly for explicit restore/replace flows */
  allowOverwrite?: boolean;
}

export interface DeleteCostControlLedgerOptions {
  /** Optional base revision read before deleting; rejects with CostControlConflictError if stale */
  expectedRevision?: number;
  /** Bypass revision check only for explicit administrative cleanup */
  allowForceDelete?: boolean;
}

export interface ImportCostControlLedgersOptions {
  /**
   * Explicit opt-in required to delete projects NOT present in `incoming` during `'replace'` mode.
   * Defaults to `false` so normal Restore NEVER silently wipes unrelated projects!
   */
  confirmClearMissing?: boolean;
  /**
   * Validate execution reports at save boundary during merge/replace.
   * Defaults to `true` for `'merge'` and `false` for raw legacy backup `'replace'` restore.
   */
  validateReports?: boolean;
}

export interface MergeConflictEntry {
  projectId: string;
  entityType:
    | 'item'
    | 'workOrder'
    | 'executionReport'
    | 'reviewDossier'
    | 'stageControl'
    | 'entityLink'
    | 'supervisorApproval'
    | 'projectStatement'
    | 'expenseDocument';
  entityId: string;
  reason: string;
  keptExisting: boolean;
}

export interface MergeCostControlResult {
  affected: number;
  conflicts: MergeConflictEntry[];
}

function enqueueProjectTask<T>(projectId: string, task: () => Promise<T>): Promise<T> {
  const prevBarrier = globalBarrier;
  const prevTask = projectSaveQueues.get(projectId) ?? Promise.resolve();
  const nextTask = Promise.all([
    prevBarrier.catch(() => undefined),
    prevTask.catch(() => undefined),
  ]).then(task);
  projectSaveQueues.set(projectId, nextTask);
  return nextTask.finally(() => {
    if (projectSaveQueues.get(projectId) === nextTask) {
      projectSaveQueues.delete(projectId);
    }
  });
}

function enqueueAllProjectsTask<T>(task: () => Promise<T>): Promise<T> {
  const pending = [globalBarrier, ...Array.from(projectSaveQueues.values())];
  const nextBarrier = Promise.all(pending.map((p) => p.catch(() => undefined))).then(task);
  globalBarrier = nextBarrier.catch(() => undefined);
  return nextBarrier;
}

function enqueueRelationTask<T>(relationKey: string, task: () => Promise<T>): Promise<T> {
  const prev = relationQueues.get(relationKey) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  relationQueues.set(relationKey, next);
  return next.finally(() => {
    if (relationQueues.get(relationKey) === next) {
      relationQueues.delete(relationKey);
    }
  });
}

function validateSaveBoundaryExecutionReports(
  incoming: ProjectCostControlLedger,
  persisted: ProjectCostControlLedger
): void {
  const incomingReports = incoming.executionReports ?? [];
  if (incomingReports.length === 0) return;

  const woById = new Map(incoming.workOrders.map((w) => [w.id, w]));
  const prevById = new Map((persisted.executionReports ?? []).map((r) => [r.id, r]));

  for (const rep of incomingReports) {
    if (!rep || !rep.id || !rep.workOrderId) continue;
    const prev = prevById.get(rep.id);
    const rateUnchangedVsPrev =
      Boolean(prev) &&
      !compareUnitRatesExact({
        baseRate: prev?.unitCost ?? 0,
        nextRate: rep.unitCost ?? 0,
        quantity: rep.quantity ?? 0,
      }).hasVariance;

    const unchanged =
      prev &&
      prev.workOrderId === rep.workOrderId &&
      prev.quantity === rep.quantity &&
      rateUnchangedVsPrev &&
      prev.status === rep.status &&
      String(prev.reportNumber ?? '').trim() === String(rep.reportNumber ?? '').trim();
    // Never block unrelated edits when legacy historical reports are untouched
    if (unchanged) continue;

    const wo = woById.get(rep.workOrderId);
    if (!wo) continue;

    // Fallback text is STRICTLY allowed only when previous and new rates are EXACTLY equal (no IEEE-754 threshold drift!).
    // Any actual rate change (or material Rial impact) without a real user-supplied reason MUST be rejected!
    const effectiveRateVarianceReason =
      String(rep.rateVarianceReason ?? '').trim() ||
      (rateUnchangedVsPrev ? 'اصلاح بدون تغییر نرخ' : undefined);

    const check = validateExecutionStageEntry({
      workOrder: wo,
      existingReports: incomingReports,
      editingReportId: rep.id,
      reportNumber: rep.reportNumber,
      quantity: rep.quantity,
      unitCost: rep.unitCost,
      rateVarianceReason: effectiveRateVarianceReason,
      status: rep.status,
    });
    if (!check.valid) {
      throw new Error(
        check.error || 'اعتبارسنجی سقف، دلیل تغییر نرخ یا شماره گزارش دستورکار در لحظه ذخیره ناموفق بود.'
      );
    }
  }
}

function mirrorSingleLedgerToFallback(projectId: string, nextPrepared: ProjectCostControlLedger): void {
  try {
    const map = readFallbackMap();
    map[projectId] = nextPrepared;
    writeFallbackMap(map);
    clearLedgerTombstone(projectId);
  } catch (err) {
    const msg = formatStorageError(err, `همگام‌سازی آینه localStorage پروژه ${projectId}`);
    console.warn('[cost-control storage]', msg);
    updateStorageStatus('indexeddb', msg);
  }
}

function removeSingleLedgerFromFallback(projectId: string, deletedRevision: number): void {
  const map = readFallbackMap();
  if (projectId in map) {
    delete map[projectId];
    writeFallbackMap(map);
  }
  recordLedgerTombstone(projectId, deletedRevision);
}

export async function saveProjectCostControlLedger(
  ledger: ProjectCostControlLedger,
  options?: SaveCostControlLedgerOptions
): Promise<ProjectCostControlLedger> {
  const projectId = ledger.projectId;
  if (!projectId) {
    throw new Error('شناسه پروژه برای ذخیره دفتر کنترل مصرف و هزینه الزامی است.');
  }

  return enqueueProjectTask(projectId, async () => {
    const expectedRev =
      options?.expectedRevision !== undefined
        ? readNormalizedRevision(options.expectedRevision)
        : readNormalizedRevision(ledger.revision);

    const basePrepared: ProjectCostControlLedger = normalizeLedger(
      {
        ...ledger,
        id: projectId,
        projectId,
        schemaVersion: COST_CONTROL_SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
      },
      projectId
    );

    const db = await getCostControlDB();
    if (db) {
      // Single atomic IndexedDB readwrite transaction: read -> check revision -> validate -> put
      const tx = db.transaction('ledgers', 'readwrite');
      try {
        const rawPersisted = await tx.store.get(projectId);
        const persisted = normalizeLedger(rawPersisted, projectId);
        const actualRev = readNormalizedRevision(persisted.revision);

        if (!options?.allowOverwrite && expectedRev !== actualRev) {
          throw new CostControlConflictError(projectId, expectedRev, actualRev);
        }

        validateSaveBoundaryExecutionReports(basePrepared, persisted);

        const nextPrepared: ProjectCostControlLedger = {
          ...basePrepared,
          revision: actualRev + 1,
        };
        await tx.store.put(nextPrepared);
        await tx.done;

        mirrorSingleLedgerToFallback(projectId, nextPrepared);
        notifyCostControlUpdated(projectId);
        return nextPrepared;
      } catch (err) {
        try {
          tx.abort();
        } catch {
          // transaction may already be finished/aborted
        }
        await tx.done.catch(() => undefined);
        if (!(err instanceof CostControlConflictError)) {
          const msg = formatStorageError(err, `ذخیره پروژه ${projectId}`);
          if (isQuotaError(err)) updateStorageStatus('error', msg);
        }
        throw err;
      }
    }

    // localStorage fallback (locked via Web Locks when supported; never silently drops errors)
    return withFallbackLock(`df_cc_ledger_${projectId}`, () => {
      const map = readFallbackMap();
      const persisted = normalizeLedger(map[projectId], projectId);
      const actualRev = readNormalizedRevision(persisted.revision);
      if (!options?.allowOverwrite && expectedRev !== actualRev) {
        throw new CostControlConflictError(projectId, expectedRev, actualRev);
      }
      validateSaveBoundaryExecutionReports(basePrepared, persisted);

      const nextPrepared: ProjectCostControlLedger = {
        ...basePrepared,
        revision: actualRev + 1,
      };
      map[projectId] = nextPrepared;
      writeFallbackMap(map);
      clearLedgerTombstone(projectId);
      notifyCostControlUpdated(projectId);
      return nextPrepared;
    });
  });
}

export async function deleteProjectCostControlLedger(
  projectId: string,
  options?: DeleteCostControlLedgerOptions
): Promise<void> {
  if (!projectId) return;
  await enqueueProjectTask(projectId, async () => {
    const db = await getCostControlDB();
    let deletedRevision = 0;

    if (db) {
      const tx = db.transaction('ledgers', 'readwrite');
      try {
        const rawPersisted = await tx.store.get(projectId);
        const actualRev = readNormalizedRevision(rawPersisted?.revision);
        deletedRevision = actualRev;
        if (
          !options?.allowForceDelete &&
          options?.expectedRevision !== undefined &&
          readNormalizedRevision(options.expectedRevision) !== actualRev
        ) {
          throw new CostControlConflictError(
            projectId,
            readNormalizedRevision(options.expectedRevision),
            actualRev
          );
        }
        await tx.store.delete(projectId);
        await tx.done;
      } catch (err) {
        try {
          tx.abort();
        } catch {
          // ignore if already finished
        }
        await tx.done.catch(() => undefined);
        if (err instanceof CostControlConflictError) throw err;
        const message = formatStorageError(err, `حذف پروژه ${projectId} از IndexedDB`);
        updateStorageStatus('error', message);
        throw new CostControlStorageError(message, isQuotaError(err));
      }

      // Mirror deletion to localStorage + tombstone without hiding errors
      try {
        removeSingleLedgerFromFallback(projectId, deletedRevision);
      } catch (err) {
        const message = formatStorageError(
          err,
          `حذف نسخه کمکی localStorage برای پروژه ${projectId}`
        );
        updateStorageStatus('indexeddb', message);
        throw new CostControlStorageError(message, isQuotaError(err));
      }
      notifyCostControlUpdated(projectId);
      return;
    }

    // Fallback mode deletion with Web Lock & tombstone
    await withFallbackLock(`df_cc_ledger_${projectId}`, () => {
      const map = readFallbackMap();
      const actualRev = readNormalizedRevision(map[projectId]?.revision);
      if (
        !options?.allowForceDelete &&
        options?.expectedRevision !== undefined &&
        readNormalizedRevision(options.expectedRevision) !== actualRev
      ) {
        throw new CostControlConflictError(
          projectId,
          readNormalizedRevision(options.expectedRevision),
          actualRev
        );
      }
      removeSingleLedgerFromFallback(projectId, actualRev);
      notifyCostControlUpdated(projectId);
    });
  });
}

export async function exportAllCostControlLedgers(): Promise<ProjectCostControlLedger[]> {
  const byProject = new Map<string, ProjectCostControlLedger>();
  const db = await getCostControlDB();

  if (db) {
    try {
      const all = await db.getAll('ledgers');
      for (const rec of all) {
        const pid = rec?.projectId || rec?.id;
        if (pid) {
          byProject.set(pid, normalizeLedger(rec, pid));
        }
      }
    } catch (err) {
      const message = formatStorageError(err, 'خواندن کل دفاتر کنترل هزینه از IndexedDB');
      updateStorageStatus('error', message);
      throw new CostControlStorageError(message, isQuotaError(err));
    }
  } else {
    const tombstones = readLedgerTombstones();
    const fallback = readFallbackMap();
    for (const [pid, rec] of Object.entries(fallback)) {
      if (pid in tombstones) continue;
      byProject.set(pid, normalizeLedger(rec, pid));
    }
  }

  return Array.from(byProject.values()).filter(
    (l) =>
      l.items.length > 0 ||
      l.workOrders.length > 0 ||
      (l.executionReports?.length ?? 0) > 0 ||
      (l.reviewDossiers?.length ?? 0) > 0 ||
      (l.stageControls?.length ?? 0) > 0 ||
      (l.entityLinks?.length ?? 0) > 0 ||
      (l.supervisorApprovals?.length ?? 0) > 0 ||
      (l.projectStatements?.length ?? 0) > 0 ||
      (l.expenseDocuments?.length ?? 0) > 0 ||
      (l.customCostCategories?.length ?? 0) > 0
  );
}

export async function loadAllProjectCostControlLedgers(): Promise<
  Record<string, ProjectCostControlLedger>
> {
  const result: Record<string, ProjectCostControlLedger> = {};
  const all = await exportAllCostControlLedgers();
  for (const ledger of all) {
    result[ledger.projectId] = ledger;
  }
  return result;
}

function mergeSingleLedgerRecords(
  existing: ProjectCostControlLedger,
  inc: ProjectCostControlLedger
): { merged: ProjectCostControlLedger; conflicts: MergeConflictEntry[] } {
  const conflicts: MergeConflictEntry[] = [];
  const mergeById = <T extends { id: string }>(
    existingArr: T[],
    incomingArr: T[],
    entityType: MergeConflictEntry['entityType'],
    getTs: (item: T) => string | undefined
  ): T[] => {
    const map = new Map(existingArr.map((item) => [item.id, item]));
    for (const item of incomingArr) {
      const prev = map.get(item.id);
      if (!prev) {
        map.set(item.id, item);
        continue;
      }
      const cmp = compareTimestamps(getTs(item), getTs(prev));
      if (cmp === 'newer') {
        map.set(item.id, item);
      } else if (cmp === 'equal' || cmp === 'unknown') {
        const samePayload = JSON.stringify(prev) === JSON.stringify(item);
        if (!samePayload) {
          conflicts.push({
            projectId: inc.projectId,
            entityType,
            entityId: item.id,
            reason:
              cmp === 'unknown'
                ? 'برچسب زمانی در هر دو نسخه نامشخص یا نامعتبر است؛ نسخه موجود برای جلوگیری از بازنویسی ناخواسته حفظ شد'
                : 'برچسب زمانی دو نسخه برابر است اما محتوای آن‌ها تفاوت دارد؛ نسخه موجود حفظ و تعارض ثبت شد',
            keptExisting: true,
          });
        }
      }
    }
    return Array.from(map.values());
  };

  const stageMap = new Map((existing.stageControls ?? []).map((s) => [s.stageId, s]));
  for (const sc of inc.stageControls ?? []) {
    const prev = stageMap.get(sc.stageId);
    if (!prev) {
      stageMap.set(sc.stageId, sc);
    } else {
      const cmp = compareTimestamps(sc.updatedAt, prev.updatedAt);
      if (cmp === 'newer') {
        stageMap.set(sc.stageId, sc);
      } else if ((cmp === 'equal' || cmp === 'unknown') && JSON.stringify(prev) !== JSON.stringify(sc)) {
        conflicts.push({
          projectId: inc.projectId,
          entityType: 'stageControl',
          entityId: sc.stageId,
          reason: 'تعارض هم‌زمانی اطلاعات کنترلی مرحله؛ نسخه موجود حفظ شد',
          keptExisting: true,
        });
      }
    }
  }

  const mergedCategories = Array.from(
    new Set(
      [...(existing.customCostCategories ?? []), ...(inc.customCostCategories ?? [])]
        .map((c) => String(c ?? '').trim())
        .filter(Boolean)
    )
  );
  const nextRevision =
    Math.max(readNormalizedRevision(existing.revision), readNormalizedRevision(inc.revision)) + 1;
  const tsCmp = compareTimestamps(inc.updatedAt, existing.updatedAt);

  const merged = normalizeLedger(
    {
      id: inc.projectId,
      projectId: inc.projectId,
      schemaVersion: COST_CONTROL_SCHEMA_VERSION,
      items: mergeById(existing.items, inc.items, 'item', (x) => x.updatedAt),
      workOrders: mergeById(existing.workOrders, inc.workOrders, 'workOrder', (x) => x.updatedAt),
      executionReports: mergeById(
        existing.executionReports ?? [],
        inc.executionReports ?? [],
        'executionReport',
        (x) => x.updatedAt
      ),
      reviewDossiers: mergeById(
        existing.reviewDossiers ?? [],
        inc.reviewDossiers ?? [],
        'reviewDossier',
        (x) => x.updatedAt
      ),
      stageControls: Array.from(stageMap.values()),
      entityLinks: mergeById(
        existing.entityLinks ?? [],
        inc.entityLinks ?? [],
        'entityLink',
        (x) => x.updatedAt
      ),
      supervisorApprovals: mergeById(
        existing.supervisorApprovals ?? [],
        inc.supervisorApprovals ?? [],
        'supervisorApproval',
        (x) => x.approvedAt
      ),
      projectStatements: mergeById(
        existing.projectStatements ?? [],
        inc.projectStatements ?? [],
        'projectStatement',
        (x) => x.updatedAt
      ),
      expenseDocuments: mergeById(
        existing.expenseDocuments ?? [],
        inc.expenseDocuments ?? [],
        'expenseDocument',
        (x) => x.updatedAt
      ),
      customCostCategories: mergedCategories.length > 0 ? mergedCategories : undefined,
      revision: nextRevision,
      updatedAt: tsCmp === 'newer' ? inc.updatedAt : new Date().toISOString(),
    },
    inc.projectId
  );

  return { merged, conflicts };
}

/**
 * Merges incoming ledgers atomically per project with validation & timestamp-safe conflict detection.
 */
export async function mergeCostControlLedgersWithReport(
  incoming: ProjectCostControlLedger[] | undefined | null,
  options?: { validateReports?: boolean }
): Promise<MergeCostControlResult> {
  if (!Array.isArray(incoming)) return { affected: 0, conflicts: [] };
  const shouldValidate = options?.validateReports !== false;

  const validIncoming = incoming
    .filter((l) => l && typeof (l.projectId || l.id) === 'string' && (l.projectId || l.id))
    .map((l) => normalizeLedger(l, l.projectId || l.id));

  let affected = 0;
  const allConflicts: MergeConflictEntry[] = [];

  for (const inc of validIncoming) {
    await enqueueProjectTask(inc.projectId, async () => {
      const db = await getCostControlDB();
      if (db) {
        const tx = db.transaction('ledgers', 'readwrite');
        try {
          const rawExisting = await tx.store.get(inc.projectId);
          const existing = normalizeLedger(rawExisting, inc.projectId);
          const { merged, conflicts } = mergeSingleLedgerRecords(existing, inc);
          if (shouldValidate) {
            validateSaveBoundaryExecutionReports(merged, existing);
          }
          await tx.store.put(merged);
          await tx.done;

          mirrorSingleLedgerToFallback(inc.projectId, merged);
          allConflicts.push(...conflicts);
          notifyCostControlUpdated(inc.projectId);
        } catch (err) {
          try {
            tx.abort();
          } catch {
            // ignore
          }
          await tx.done.catch(() => undefined);
          throw err;
        }
      } else {
        await withFallbackLock(`df_cc_ledger_${inc.projectId}`, () => {
          const map = readFallbackMap();
          const existing = normalizeLedger(map[inc.projectId], inc.projectId);
          const { merged, conflicts } = mergeSingleLedgerRecords(existing, inc);
          if (shouldValidate) {
            validateSaveBoundaryExecutionReports(merged, existing);
          }
          map[inc.projectId] = merged;
          writeFallbackMap(map);
          clearLedgerTombstone(inc.projectId);
          allConflicts.push(...conflicts);
          notifyCostControlUpdated(inc.projectId);
        });
      }
      affected++;
    });
  }

  return { affected, conflicts: allConflicts };
}

/**
 * Explicit full replacement that clears projects missing from `incoming`.
 * Requires explicit `confirmClearMissing: true` so accidental wipe is impossible.
 */
export async function replaceAllCostControlLedgersExplicit(
  incoming: ProjectCostControlLedger[] | undefined | null,
  options: { confirmClearMissing: true; validateReports?: boolean }
): Promise<number> {
  if (!options?.confirmClearMissing) {
    throw new Error('حذف پروژه‌های خارج از فایل پشتیبان نیازمند تأیید صریح است.');
  }
  return importAllCostControlLedgers(incoming, 'replace', {
    confirmClearMissing: true,
    validateReports: options.validateReports,
  });
}

export async function importAllCostControlLedgers(
  incoming: ProjectCostControlLedger[] | undefined | null,
  mode: 'replace' | 'merge' = 'merge',
  options?: ImportCostControlLedgersOptions
): Promise<number> {
  if (!Array.isArray(incoming)) return 0;

  if (mode === 'merge') {
    const res = await mergeCostControlLedgersWithReport(incoming, {
      validateReports: options?.validateReports,
    });
    return res.affected;
  }

  const validIncoming = incoming
    .filter((l) => l && typeof (l.projectId || l.id) === 'string' && (l.projectId || l.id))
    .map((l) => normalizeLedger(l, l.projectId || l.id));

  const confirmClearMissing = options?.confirmClearMissing === true;
  const shouldValidate = options?.validateReports === true;

  return enqueueAllProjectsTask(async () => {
    const db = await getCostControlDB();
    if (db) {
      const tx = db.transaction('ledgers', 'readwrite');
      const preparedList: ProjectCostControlLedger[] = [];
      const removedIds: string[] = [];
      try {
        const existingAll = await tx.store.getAll();
        const existingById = new Map(existingAll.map((r) => [r.projectId || r.id, r]));
        const incomingIds = new Set(validIncoming.map((l) => l.projectId));

        if (confirmClearMissing) {
          for (const ext of existingAll) {
            const eid = ext.projectId || ext.id;
            if (eid && !incomingIds.has(eid)) {
              await tx.store.delete(eid);
              removedIds.push(eid);
            }
          }
        }

        for (const ledger of validIncoming) {
          const existingRaw = existingById.get(ledger.projectId);
          const existing = normalizeLedger(existingRaw, ledger.projectId);
          if (shouldValidate) {
            validateSaveBoundaryExecutionReports(ledger, existing);
          }
          // Monotonic revision: NEVER decrease a live project revision during restore/replace!
          const nextRev =
            Math.max(
              readNormalizedRevision(existingRaw?.revision),
              readNormalizedRevision(ledger.revision)
            ) + 1;
          const prepared = normalizeLedger(
            {
              ...ledger,
              revision: nextRev,
            },
            ledger.projectId
          );
          await tx.store.put(prepared);
          preparedList.push(prepared);
        }

        await tx.done;

        // Sync fallback mirror without silent empty catch
        const fallbackMap = readFallbackMap();
        if (confirmClearMissing) {
          for (const rid of removedIds) {
            delete fallbackMap[rid];
            recordLedgerTombstone(rid, readNormalizedRevision(existingById.get(rid)?.revision));
          }
        }
        for (const p of preparedList) {
          fallbackMap[p.projectId] = p;
          clearLedgerTombstone(p.projectId);
        }
        try {
          writeFallbackMap(fallbackMap);
        } catch (err) {
          const msg = formatStorageError(err, 'همگام‌سازی آینه localStorage پس از بازیابی');
          updateStorageStatus('indexeddb', msg);
          console.warn('[cost-control storage]', msg);
        }

        notifyCostControlUpdated();
        return preparedList.length;
      } catch (err) {
        try {
          tx.abort();
        } catch {
          // ignore
        }
        await tx.done.catch(() => undefined);
        const message = formatStorageError(err, 'بازیابی دفاتر کنترل هزینه در IndexedDB');
        if (!(err instanceof Error && /اعتبارسنجی|اختلاف نرخ/.test(err.message))) {
          updateStorageStatus('error', message);
        }
        throw err;
      }
    }

    // Fallback mode replace (with Web Lock & monotonic revision & non-destructive default)
    return withFallbackLock('df_cc_ledgers_replace', () => {
      const fallbackMap = readFallbackMap();
      const incomingIds = new Set(validIncoming.map((l) => l.projectId));
      const nextMap: Record<string, ProjectCostControlLedger> = confirmClearMissing
        ? {}
        : { ...fallbackMap };
      if (confirmClearMissing) {
        for (const pid of Object.keys(fallbackMap)) {
          if (!incomingIds.has(pid)) {
            recordLedgerTombstone(pid, readNormalizedRevision(fallbackMap[pid]?.revision));
          }
        }
      }
      const preparedList: ProjectCostControlLedger[] = [];
      for (const ledger of validIncoming) {
        const existingRaw = fallbackMap[ledger.projectId];
        const existing = normalizeLedger(existingRaw, ledger.projectId);
        if (shouldValidate) {
          validateSaveBoundaryExecutionReports(ledger, existing);
        }
        const nextRev =
          Math.max(
            readNormalizedRevision(existingRaw?.revision),
            readNormalizedRevision(ledger.revision)
          ) + 1;
        const prepared = normalizeLedger({ ...ledger, revision: nextRev }, ledger.projectId);
        nextMap[prepared.projectId] = prepared;
        clearLedgerTombstone(prepared.projectId);
        preparedList.push(prepared);
      }
      writeFallbackMap(nextMap);
      notifyCostControlUpdated();
      return preparedList.length;
    });
  });
}

// ==================== CROSS-PROJECT RELATIONS STORAGE ====================

export interface ProjectRelationMutationOptions {
  expectedRevision?: number;
  allowOverwrite?: boolean;
}

export async function loadAllProjectRelations(): Promise<ProjectRelation[]> {
  const byId = new Map<string, ProjectRelation>();
  const db = await getCostControlDB();

  if (db && db.objectStoreNames.contains('projectRelations')) {
    try {
      const all = await db.getAll('projectRelations');
      for (const rel of all) {
        if (rel?.id) {
          byId.set(rel.id, { ...rel, revision: readNormalizedRevision(rel.revision) });
        }
      }
    } catch (err) {
      const message = formatStorageError(err, 'بارگذاری ارتباطات پروژه‌ها از IndexedDB');
      updateStorageStatus('error', message);
      throw new CostControlStorageError(message, isQuotaError(err));
    }
  } else {
    const tombstones = readRelationTombstones();
    const fallback = readFallbackRelations();
    for (const [id, rel] of Object.entries(fallback)) {
      if (id in tombstones) continue;
      if (rel?.id) {
        byId.set(id, { ...rel, revision: readNormalizedRevision(rel.revision) });
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) =>
    (b.registeredDate || '').localeCompare(a.registeredDate || '')
  );
}

export async function loadProjectRelations(projectId: string): Promise<ProjectRelation[]> {
  if (!projectId) return [];
  const all = await loadAllProjectRelations();
  return all.filter(
    (r) => r.sourceProjectId === projectId || r.targetProjectId === projectId
  );
}

export async function saveProjectRelation(
  relation: ProjectRelation,
  options?: ProjectRelationMutationOptions
): Promise<ProjectRelation> {
  if (!relation.id || !relation.sourceProjectId || !relation.targetProjectId) {
    throw new Error('مشخصات پروژه مبدأ و مقصد برای ثبت ارتباط الزامی است.');
  }
  if (relation.sourceProjectId === relation.targetProjectId) {
    throw new Error('پروژه نمی‌تواند با خودش ارتباط داشته باشد.');
  }

  return enqueueRelationTask(relation.id, async () => {
    const expectedRev =
      options?.expectedRevision !== undefined
        ? readNormalizedRevision(options.expectedRevision)
        : relation.revision !== undefined
          ? readNormalizedRevision(relation.revision)
          : undefined;

    const db = await getCostControlDB();
    if (db && db.objectStoreNames.contains('projectRelations')) {
      const tx = db.transaction('projectRelations', 'readwrite');
      try {
        const existing = await tx.store.get(relation.id);
        const actualRev = readNormalizedRevision(existing?.revision);
        if (
          existing &&
          !options?.allowOverwrite &&
          expectedRev !== undefined &&
          expectedRev !== actualRev
        ) {
          throw new CostControlConflictError(relation.id, expectedRev, actualRev);
        }
        const prepared: ProjectRelation = {
          ...relation,
          revision: existing ? actualRev + 1 : Math.max(1, actualRev + 1),
          updatedAt: new Date().toISOString(),
        };
        await tx.store.put(prepared);
        await tx.done;

        try {
          const map = readFallbackRelations();
          map[prepared.id] = prepared;
          writeFallbackRelations(map);
          clearRelationTombstone(prepared.id);
        } catch (err) {
          console.warn('[cost-control storage] relation fallback mirror failed:', err);
        }
        notifyCostControlUpdated(prepared.sourceProjectId);
        return prepared;
      } catch (err) {
        try {
          tx.abort();
        } catch {
          // ignore
        }
        await tx.done.catch(() => undefined);
        if (err instanceof CostControlConflictError) throw err;
        const message = formatStorageError(err, `ذخیره ارتباط پروژه ${relation.id}`);
        updateStorageStatus('error', message);
        throw new CostControlStorageError(message, isQuotaError(err));
      }
    }

    return withFallbackLock(`df_cc_rel_${relation.id}`, () => {
      const map = readFallbackRelations();
      const existing = map[relation.id];
      const actualRev = readNormalizedRevision(existing?.revision);
      if (
        existing &&
        !options?.allowOverwrite &&
        expectedRev !== undefined &&
        expectedRev !== actualRev
      ) {
        throw new CostControlConflictError(relation.id, expectedRev, actualRev);
      }
      const prepared: ProjectRelation = {
        ...relation,
        revision: actualRev + 1,
        updatedAt: new Date().toISOString(),
      };
      map[prepared.id] = prepared;
      writeFallbackRelations(map);
      clearRelationTombstone(prepared.id);
      notifyCostControlUpdated(prepared.sourceProjectId);
      return prepared;
    });
  });
}

export async function deleteProjectRelation(
  id: string,
  options?: ProjectRelationMutationOptions
): Promise<void> {
  if (!id) return;
  await enqueueRelationTask(id, async () => {
    const db = await getCostControlDB();
    let deletedRevision = 0;

    if (db && db.objectStoreNames.contains('projectRelations')) {
      const tx = db.transaction('projectRelations', 'readwrite');
      try {
        const existing = await tx.store.get(id);
        const actualRev = readNormalizedRevision(existing?.revision);
        deletedRevision = actualRev;
        if (
          existing &&
          !options?.allowOverwrite &&
          options?.expectedRevision !== undefined &&
          readNormalizedRevision(options.expectedRevision) !== actualRev
        ) {
          throw new CostControlConflictError(
            id,
            readNormalizedRevision(options.expectedRevision),
            actualRev
          );
        }
        await tx.store.delete(id);
        await tx.done;
      } catch (err) {
        try {
          tx.abort();
        } catch {
          // ignore
        }
        await tx.done.catch(() => undefined);
        if (err instanceof CostControlConflictError) throw err;
        const message = formatStorageError(err, `حذف ارتباط پروژه ${id}`);
        updateStorageStatus('error', message);
        throw new CostControlStorageError(message, isQuotaError(err));
      }

      try {
        const map = readFallbackRelations();
        if (id in map) {
          delete map[id];
          writeFallbackRelations(map);
        }
        recordRelationTombstone(id, deletedRevision);
      } catch (err) {
        const message = formatStorageError(err, `حذف آینه ارتباط پروژه ${id}`);
        throw new CostControlStorageError(message, isQuotaError(err));
      }
      notifyCostControlUpdated();
      return;
    }

    await withFallbackLock(`df_cc_rel_${id}`, () => {
      const map = readFallbackRelations();
      const existing = map[id];
      const actualRev = readNormalizedRevision(existing?.revision);
      if (
        existing &&
        !options?.allowOverwrite &&
        options?.expectedRevision !== undefined &&
        readNormalizedRevision(options.expectedRevision) !== actualRev
      ) {
        throw new CostControlConflictError(
          id,
          readNormalizedRevision(options.expectedRevision),
          actualRev
        );
      }
      if (id in map) {
        delete map[id];
        writeFallbackRelations(map);
      }
      recordRelationTombstone(id, actualRev);
      notifyCostControlUpdated();
    });
  });
}

export async function importAllProjectRelations(
  incoming: ProjectRelation[] | undefined | null,
  mode: 'replace' | 'merge' = 'merge',
  options?: { confirmClearMissing?: boolean }
): Promise<number> {
  if (!Array.isArray(incoming)) return 0;
  const valid = incoming.filter(
    (r) => r && r.id && r.sourceProjectId && r.targetProjectId && r.sourceProjectId !== r.targetProjectId
  );

  if (mode === 'replace') {
    const confirmClearMissing = options?.confirmClearMissing === true;
    const db = await getCostControlDB();
    if (db && db.objectStoreNames.contains('projectRelations')) {
      const tx = db.transaction('projectRelations', 'readwrite');
      const preparedList: ProjectRelation[] = [];
      try {
        const existingAll = await tx.store.getAll();
        const existingById = new Map(existingAll.map((r) => [r.id, r]));
        const incomingIds = new Set(valid.map((r) => r.id));

        if (confirmClearMissing) {
          for (const ext of existingAll) {
            if (ext.id && !incomingIds.has(ext.id)) {
              await tx.store.delete(ext.id);
              recordRelationTombstone(ext.id, readNormalizedRevision(ext.revision));
            }
          }
        }
        for (const rel of valid) {
          const ext = existingById.get(rel.id);
          const nextRev =
            Math.max(readNormalizedRevision(ext?.revision), readNormalizedRevision(rel.revision)) + 1;
          const prepared: ProjectRelation = { ...rel, revision: nextRev };
          await tx.store.put(prepared);
          preparedList.push(prepared);
        }
        await tx.done;

        try {
          const fallbackMap = readFallbackRelations();
          if (confirmClearMissing) {
            for (const id of Object.keys(fallbackMap)) {
              if (!incomingIds.has(id)) delete fallbackMap[id];
            }
          }
          for (const rel of preparedList) {
            fallbackMap[rel.id] = rel;
            clearRelationTombstone(rel.id);
          }
          writeFallbackRelations(fallbackMap);
        } catch (err) {
          console.warn('[cost-control storage] relation replace fallback mirror failed:', err);
        }
        notifyCostControlUpdated();
        return preparedList.length;
      } catch (err) {
        try {
          tx.abort();
        } catch {
          // ignore
        }
        await tx.done.catch(() => undefined);
        const message = formatStorageError(err, 'بازیابی ارتباطات پروژه‌ها');
        updateStorageStatus('error', message);
        throw new CostControlStorageError(message, isQuotaError(err));
      }
    }

    return withFallbackLock('df_cc_rels_replace', () => {
      const existingMap = readFallbackRelations();
      const incomingIds = new Set(valid.map((r) => r.id));
      const nextMap: Record<string, ProjectRelation> = confirmClearMissing ? {} : { ...existingMap };
      if (confirmClearMissing) {
        for (const id of Object.keys(existingMap)) {
          if (!incomingIds.has(id)) {
            recordRelationTombstone(id, readNormalizedRevision(existingMap[id]?.revision));
          }
        }
      }
      for (const rel of valid) {
        const nextRev =
          Math.max(
            readNormalizedRevision(existingMap[rel.id]?.revision),
            readNormalizedRevision(rel.revision)
          ) + 1;
        nextMap[rel.id] = { ...rel, revision: nextRev };
        clearRelationTombstone(rel.id);
      }
      writeFallbackRelations(nextMap);
      notifyCostControlUpdated();
      return valid.length;
    });
  }

  let affected = 0;
  for (const rel of valid) {
    await enqueueRelationTask(rel.id, async () => {
      const existingList = await loadAllProjectRelations();
      const prev = existingList.find((r) => r.id === rel.id);
      const cmp = prev ? compareTimestamps(rel.updatedAt, prev.updatedAt) : 'newer';
      if (!prev || cmp === 'newer') {
        const db = await getCostControlDB();
        const nextRev =
          Math.max(readNormalizedRevision(prev?.revision), readNormalizedRevision(rel.revision)) + 1;
        const prepared: ProjectRelation = {
          ...rel,
          revision: nextRev,
          updatedAt: rel.updatedAt || new Date().toISOString(),
        };
        if (db && db.objectStoreNames.contains('projectRelations')) {
          await db.put('projectRelations', prepared);
        }
        const map = readFallbackRelations();
        map[prepared.id] = prepared;
        writeFallbackRelations(map);
        clearRelationTombstone(prepared.id);
        notifyCostControlUpdated(prepared.sourceProjectId);
        affected++;
      }
    });
  }
  return affected;
}
