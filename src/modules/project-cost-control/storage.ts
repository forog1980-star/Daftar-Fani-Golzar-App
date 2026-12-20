import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
  COST_CONTROL_SCHEMA_VERSION,
  createEmptyCostControlLedger,
} from './calculations';
import { ProjectCostControlLedger } from './types';

/**
 * ISOLATED Local-First storage engine for «کنترل مصرف و هزینه پروژه».
 * - Dedicated IndexedDB database: `daftar_fani_project_cost_control_v1` (schema v1).
 * - Strictly keyed by `projectId` (`id = projectId`) so projects NEVER leak data into each other.
 * - Safe localStorage fallback (`daftar_fani_cost_control_fallback_v1`) when IndexedDB is unavailable.
 * - Zero changes to main app database (`daftar-fani-golzar-db`, DB_VERSION = 4) or Supabase.
 */
export const COST_CONTROL_DB_NAME = 'daftar_fani_project_cost_control_v1';
export const COST_CONTROL_DB_VERSION = 1;
export const COST_CONTROL_FALLBACK_KEY = 'daftar_fani_cost_control_fallback_v1';
export const COST_CONTROL_UPDATED_EVENT = 'daftar-fani-cost-control-updated';

interface CostControlDBSchema extends DBSchema {
  ledgers: { key: string; value: ProjectCostControlLedger };
}

let dbPromise: Promise<IDBPDatabase<CostControlDBSchema>> | null = null;
let activeDb: IDBPDatabase<CostControlDBSchema> | null = null;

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

function normalizeLedger(
  raw: Partial<ProjectCostControlLedger> | null | undefined,
  projectId: string
): ProjectCostControlLedger {
  if (!raw) return createEmptyCostControlLedger(projectId);
  const items = Array.isArray(raw.items)
    ? raw.items.filter((i) => i && i.projectId === projectId)
    : [];
  const itemIds = new Set(items.map((i) => i.id));
  const workOrders = Array.isArray(raw.workOrders)
    ? raw.workOrders.filter((w) => w && w.projectId === projectId && itemIds.has(w.itemId))
    : [];
  return {
    id: projectId,
    projectId,
    schemaVersion: raw.schemaVersion || COST_CONTROL_SCHEMA_VERSION,
    items,
    workOrders,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function readFallbackMap(): Record<string, ProjectCostControlLedger> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(COST_CONTROL_FALLBACK_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ProjectCostControlLedger>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeFallbackMap(map: Record<string, ProjectCostControlLedger>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(COST_CONTROL_FALLBACK_KEY, JSON.stringify(map));
}

async function getCostControlDB(): Promise<IDBPDatabase<CostControlDBSchema> | null> {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB<CostControlDBSchema>(COST_CONTROL_DB_NAME, COST_CONTROL_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('ledgers')) {
          db.createObjectStore('ledgers', { keyPath: 'id' });
        }
      },
      blocking() {
        resetCostControlStorageHandle();
      },
    })
      .then((db) => {
        activeDb = db;
        return db;
      })
      .catch(() => {
        dbPromise = null;
        return null as unknown as IDBPDatabase<CostControlDBSchema>;
      });
  }
  const db = await dbPromise;
  return db || null;
}

export async function loadProjectCostControlLedger(
  projectId: string
): Promise<ProjectCostControlLedger> {
  if (!projectId) return createEmptyCostControlLedger('');
  try {
    const db = await getCostControlDB();
    if (db) {
      const record = await db.get('ledgers', projectId);
      if (record) {
        return normalizeLedger(record, projectId);
      }
      // Check fallback map in case earlier write happened when IndexedDB was temporarily blocked
      const fallback = readFallbackMap()[projectId];
      if (fallback) {
        const normalized = normalizeLedger(fallback, projectId);
        await db.put('ledgers', normalized);
        return normalized;
      }
      return createEmptyCostControlLedger(projectId);
    }
  } catch {
    // Fallback below
  }
  return normalizeLedger(readFallbackMap()[projectId], projectId);
}

export async function saveProjectCostControlLedger(
  ledger: ProjectCostControlLedger
): Promise<ProjectCostControlLedger> {
  const projectId = ledger.projectId;
  if (!projectId) {
    throw new Error('شناسه پروژه برای ذخیره دفتر کنترل مصرف و هزینه الزامی است.');
  }
  const prepared: ProjectCostControlLedger = normalizeLedger(
    {
      ...ledger,
      id: projectId,
      projectId,
      schemaVersion: COST_CONTROL_SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
    },
    projectId
  );

  try {
    const db = await getCostControlDB();
    if (db) {
      await db.put('ledgers', prepared);
      // Also mirror safely in fallback only if small enough; ignore quota errors
      try {
        const map = readFallbackMap();
        map[projectId] = prepared;
        writeFallbackMap(map);
      } catch {
        // IndexedDB succeeded, fallback quota error is non-fatal
      }
      notifyCostControlUpdated(projectId);
      return prepared;
    }
  } catch {
    // Fall through to localStorage
  }

  const map = readFallbackMap();
  map[projectId] = prepared;
  writeFallbackMap(map);
  notifyCostControlUpdated(projectId);
  return prepared;
}

export async function deleteProjectCostControlLedger(projectId: string): Promise<void> {
  if (!projectId) return;
  try {
    const db = await getCostControlDB();
    if (db) {
      await db.delete('ledgers', projectId);
    }
  } catch {
    // ignore
  }
  try {
    const map = readFallbackMap();
    if (projectId in map) {
      delete map[projectId];
      writeFallbackMap(map);
    }
  } catch {
    // ignore
  }
  notifyCostControlUpdated(projectId);
}

export async function exportAllCostControlLedgers(): Promise<ProjectCostControlLedger[]> {
  const byProject = new Map<string, ProjectCostControlLedger>();

  try {
    const db = await getCostControlDB();
    if (db) {
      const all = await db.getAll('ledgers');
      for (const rec of all) {
        const pid = rec?.projectId || rec?.id;
        if (pid) {
          byProject.set(pid, normalizeLedger(rec, pid));
        }
      }
    }
  } catch {
    // Fall through to localStorage map
  }

  const fallback = readFallbackMap();
  for (const [pid, rec] of Object.entries(fallback)) {
    const existing = byProject.get(pid);
    if (!existing || (rec?.updatedAt || '') > existing.updatedAt) {
      byProject.set(pid, normalizeLedger(rec, pid));
    }
  }

  return Array.from(byProject.values()).filter(
    (l) => l.items.length > 0 || l.workOrders.length > 0
  );
}

/**
 * Safely restores or merges exported cost-control ledgers without losing existing projects.
 * - `replace`: overwrites only ledgers included in backup (and replaces cost-control store cleanly).
 * - `merge`: merges items & work orders by ID while keeping newer `updatedAt` and preserving strict `projectId`.
 */
export async function importAllCostControlLedgers(
  incoming: ProjectCostControlLedger[] | undefined | null,
  mode: 'replace' | 'merge' = 'merge'
): Promise<number> {
  if (!Array.isArray(incoming)) return 0;

  const validIncoming = incoming
    .filter((l) => l && typeof (l.projectId || l.id) === 'string')
    .map((l) => {
      const pid = l.projectId || l.id;
      return normalizeLedger(l, pid);
    });

  if (mode === 'replace') {
    const fallbackMap: Record<string, ProjectCostControlLedger> = {};
    try {
      const db = await getCostControlDB();
      if (db) {
        const tx = db.transaction('ledgers', 'readwrite');
        await tx.store.clear();
        for (const ledger of validIncoming) {
          await tx.store.put(ledger);
          fallbackMap[ledger.projectId] = ledger;
        }
        await tx.done;
      }
    } catch {
      for (const ledger of validIncoming) {
        fallbackMap[ledger.projectId] = ledger;
      }
    }
    try {
      writeFallbackMap(fallbackMap);
    } catch {
      // non-fatal
    }
    notifyCostControlUpdated();
    return validIncoming.length;
  }

  // Merge mode: never deletes unrelated projects or records
  let affected = 0;
  for (const inc of validIncoming) {
    const existing = await loadProjectCostControlLedger(inc.projectId);
    const itemMap = new Map(existing.items.map((i) => [i.id, i]));
    for (const item of inc.items) {
      const prev = itemMap.get(item.id);
      if (!prev || (item.updatedAt || '') > (prev.updatedAt || '')) {
        itemMap.set(item.id, item);
      }
    }
    const woMap = new Map(existing.workOrders.map((w) => [w.id, w]));
    for (const wo of inc.workOrders) {
      const prev = woMap.get(wo.id);
      if (!prev || (wo.updatedAt || '') > (prev.updatedAt || '')) {
        woMap.set(wo.id, wo);
      }
    }
    const merged: ProjectCostControlLedger = {
      id: inc.projectId,
      projectId: inc.projectId,
      schemaVersion: COST_CONTROL_SCHEMA_VERSION,
      items: Array.from(itemMap.values()),
      workOrders: Array.from(woMap.values()),
      updatedAt:
        inc.updatedAt > existing.updatedAt ? inc.updatedAt : new Date().toISOString(),
    };
    await saveProjectCostControlLedger(merged);
    affected++;
  }
  return affected;
}
