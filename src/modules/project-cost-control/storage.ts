import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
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
 * - Safe localStorage fallback when IndexedDB is unavailable.
 * - Zero changes to main app database (`daftar-fani-golzar-db`, DB_VERSION = 4) or Supabase.
 */
export const COST_CONTROL_DB_NAME = 'daftar_fani_project_cost_control_v1';
export const COST_CONTROL_DB_VERSION = 2;
export const COST_CONTROL_FALLBACK_KEY = 'daftar_fani_cost_control_fallback_v1';
export const PROJECT_RELATIONS_FALLBACK_KEY = 'daftar_fani_project_relations_fallback_v1';
export const COST_CONTROL_UPDATED_EVENT = 'daftar-fani-cost-control-updated';

interface CostControlDBSchema extends DBSchema {
  ledgers: { key: string; value: ProjectCostControlLedger };
  projectRelations: { key: string; value: ProjectRelation };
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

function readFallbackRelations(): Record<string, ProjectRelation> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(PROJECT_RELATIONS_FALLBACK_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ProjectRelation>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeFallbackRelations(map: Record<string, ProjectRelation>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(PROJECT_RELATIONS_FALLBACK_KEY, JSON.stringify(map));
}

async function getCostControlDB(): Promise<IDBPDatabase<CostControlDBSchema> | null> {
  if (typeof indexedDB === 'undefined') return null;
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

const projectSaveQueues = new Map<string, Promise<unknown>>();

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
    const unchanged =
      prev &&
      prev.workOrderId === rep.workOrderId &&
      prev.quantity === rep.quantity &&
      prev.unitCost === rep.unitCost &&
      prev.status === rep.status &&
      String(prev.reportNumber ?? '').trim() === String(rep.reportNumber ?? '').trim();
    // Never block unrelated edits when legacy historical reports are untouched
    if (unchanged) continue;

    const wo = woById.get(rep.workOrderId);
    if (!wo) continue;

    const check = validateExecutionStageEntry({
      workOrder: wo,
      existingReports: incomingReports,
      editingReportId: rep.id,
      reportNumber: rep.reportNumber,
      quantity: rep.quantity,
      unitCost: rep.unitCost,
      rateVarianceReason: rep.rateVarianceReason || (prev ? 'اصلاح بدون تغییر نرخ' : undefined),
      status: rep.status,
    });
    if (!check.valid) {
      throw new Error(check.error || 'اعتبارسنجی سقف یا شماره گزارش دستورکار در لحظه ذخیره ناموفق بود.');
    }
  }
}

export async function saveProjectCostControlLedger(
  ledger: ProjectCostControlLedger
): Promise<ProjectCostControlLedger> {
  const projectId = ledger.projectId;
  if (!projectId) {
    throw new Error('شناسه پروژه برای ذخیره دفتر کنترل مصرف و هزینه الزامی است.');
  }

  const prevTask = projectSaveQueues.get(projectId) ?? Promise.resolve();
  const nextTask = prevTask
    .catch(() => undefined)
    .then(async () => {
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

      // Authoritative save-boundary validation (protects against UI bypass & stale concurrent snapshots)
      const persisted = await loadProjectCostControlLedger(projectId);
      validateSaveBoundaryExecutionReports(prepared, persisted);

      try {
        const db = await getCostControlDB();
        if (db) {
          await db.put('ledgers', prepared);
          try {
            const map = readFallbackMap();
            map[projectId] = prepared;
            writeFallbackMap(map);
          } catch {
            // non-fatal fallback mirror error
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
    });

  projectSaveQueues.set(projectId, nextTask);
  try {
    return await nextTask;
  } finally {
    if (projectSaveQueues.get(projectId) === nextTask) {
      projectSaveQueues.delete(projectId);
    }
  }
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
    for (const ledger of validIncoming) {
      fallbackMap[ledger.projectId] = ledger;
    }
    try {
      const db = await getCostControlDB();
      if (db) {
        const tx = db.transaction('ledgers', 'readwrite');
        await tx.store.clear();
        for (const ledger of validIncoming) {
          await tx.store.put(ledger);
        }
        await tx.done;
      }
    } catch {
      // fallbackMap already populated above
    }
    try {
      writeFallbackMap(fallbackMap);
    } catch {
      // non-fatal
    }
    notifyCostControlUpdated();
    return validIncoming.length;
  }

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
    const reportMap = new Map((existing.executionReports ?? []).map((r) => [r.id, r]));
    for (const rep of inc.executionReports ?? []) {
      const prev = reportMap.get(rep.id);
      if (!prev || (rep.updatedAt || '') > (prev.updatedAt || '')) {
        reportMap.set(rep.id, rep);
      }
    }
    const dossierMap = new Map((existing.reviewDossiers ?? []).map((d) => [d.id, d]));
    for (const dos of inc.reviewDossiers ?? []) {
      const prev = dossierMap.get(dos.id);
      if (!prev || (dos.updatedAt || '') > (prev.updatedAt || '')) {
        dossierMap.set(dos.id, dos);
      }
    }
    const stageMap = new Map((existing.stageControls ?? []).map((s) => [s.stageId, s]));
    for (const sc of inc.stageControls ?? []) {
      const prev = stageMap.get(sc.stageId);
      if (!prev || (sc.updatedAt || '') > (prev.updatedAt || '')) {
        stageMap.set(sc.stageId, sc);
      }
    }
    const linkMap = new Map((existing.entityLinks ?? []).map((l) => [l.id, l]));
    for (const lnk of inc.entityLinks ?? []) {
      const prev = linkMap.get(lnk.id);
      if (!prev || (lnk.updatedAt || '') > (prev.updatedAt || '')) {
        linkMap.set(lnk.id, lnk);
      }
    }
    const supMap = new Map((existing.supervisorApprovals ?? []).map((s) => [s.id, s]));
    for (const sup of inc.supervisorApprovals ?? []) {
      const prev = supMap.get(sup.id);
      if (!prev || (sup.approvedAt || '') > (prev.approvedAt || '')) {
        supMap.set(sup.id, sup);
      }
    }
    const stmtMap = new Map((existing.projectStatements ?? []).map((s) => [s.id, s]));
    for (const stmt of inc.projectStatements ?? []) {
      const prev = stmtMap.get(stmt.id);
      if (!prev || (stmt.updatedAt || '') > (prev.updatedAt || '')) {
        stmtMap.set(stmt.id, stmt);
      }
    }
    const expMap = new Map((existing.expenseDocuments ?? []).map((e) => [e.id, e]));
    for (const exp of inc.expenseDocuments ?? []) {
      const prev = expMap.get(exp.id);
      if (!prev || (exp.updatedAt || '') > (prev.updatedAt || '')) {
        expMap.set(exp.id, exp);
      }
    }
    const mergedCategories = Array.from(
      new Set([
        ...(existing.customCostCategories ?? []),
        ...(inc.customCostCategories ?? []),
      ].map((c) => String(c ?? '').trim()).filter(Boolean))
    );
    const merged: ProjectCostControlLedger = {
      id: inc.projectId,
      projectId: inc.projectId,
      schemaVersion: COST_CONTROL_SCHEMA_VERSION,
      items: Array.from(itemMap.values()),
      workOrders: Array.from(woMap.values()),
      executionReports: Array.from(reportMap.values()),
      reviewDossiers: Array.from(dossierMap.values()),
      stageControls: Array.from(stageMap.values()),
      entityLinks: Array.from(linkMap.values()),
      supervisorApprovals: Array.from(supMap.values()),
      projectStatements: Array.from(stmtMap.values()),
      expenseDocuments: Array.from(expMap.values()),
      customCostCategories: mergedCategories.length > 0 ? mergedCategories : undefined,
      updatedAt:
        inc.updatedAt > existing.updatedAt ? inc.updatedAt : new Date().toISOString(),
    };
    await saveProjectCostControlLedger(merged);
    affected++;
  }
  return affected;
}

// ==================== CROSS-PROJECT RELATIONS STORAGE ====================

export async function loadAllProjectRelations(): Promise<ProjectRelation[]> {
  const byId = new Map<string, ProjectRelation>();
  try {
    const db = await getCostControlDB();
    if (db && db.objectStoreNames.contains('projectRelations')) {
      const all = await db.getAll('projectRelations');
      for (const rel of all) {
        if (rel?.id) byId.set(rel.id, rel);
      }
    }
  } catch {
    // Fallback below
  }
  const fallback = readFallbackRelations();
  for (const [id, rel] of Object.entries(fallback)) {
    const prev = byId.get(id);
    if (!prev || (rel?.updatedAt || '') > (prev.updatedAt || '')) {
      byId.set(id, rel);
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

export async function saveProjectRelation(relation: ProjectRelation): Promise<ProjectRelation> {
  if (!relation.id || !relation.sourceProjectId || !relation.targetProjectId) {
    throw new Error('مشخصات پروژه مبدأ و مقصد برای ثبت ارتباط الزامی است.');
  }
  if (relation.sourceProjectId === relation.targetProjectId) {
    throw new Error('پروژه نمی‌تواند با خودش ارتباط داشته باشد.');
  }
  const prepared: ProjectRelation = {
    ...relation,
    updatedAt: new Date().toISOString(),
  };

  try {
    const db = await getCostControlDB();
    if (db && db.objectStoreNames.contains('projectRelations')) {
      await db.put('projectRelations', prepared);
    }
  } catch {
    // Fallback mirror below
  }
  try {
    const map = readFallbackRelations();
    map[prepared.id] = prepared;
    writeFallbackRelations(map);
  } catch {
    // non-fatal
  }
  notifyCostControlUpdated(prepared.sourceProjectId);
  return prepared;
}

export async function deleteProjectRelation(id: string): Promise<void> {
  if (!id) return;
  try {
    const db = await getCostControlDB();
    if (db && db.objectStoreNames.contains('projectRelations')) {
      await db.delete('projectRelations', id);
    }
  } catch {
    // ignore
  }
  try {
    const map = readFallbackRelations();
    if (id in map) {
      delete map[id];
      writeFallbackRelations(map);
    }
  } catch {
    // ignore
  }
  notifyCostControlUpdated();
}

export async function importAllProjectRelations(
  incoming: ProjectRelation[] | undefined | null,
  mode: 'replace' | 'merge' = 'merge'
): Promise<number> {
  if (!Array.isArray(incoming)) return 0;
  const valid = incoming.filter(
    (r) => r && r.id && r.sourceProjectId && r.targetProjectId && r.sourceProjectId !== r.targetProjectId
  );

  if (mode === 'replace') {
    const fallbackMap: Record<string, ProjectRelation> = {};
    for (const rel of valid) {
      fallbackMap[rel.id] = rel;
    }
    try {
      const db = await getCostControlDB();
      if (db && db.objectStoreNames.contains('projectRelations')) {
        const tx = db.transaction('projectRelations', 'readwrite');
        await tx.store.clear();
        for (const rel of valid) {
          await tx.store.put(rel);
        }
        await tx.done;
      }
    } catch {
      // fallbackMap already populated above
    }
    try {
      writeFallbackRelations(fallbackMap);
    } catch {
      // non-fatal
    }
    notifyCostControlUpdated();
    return valid.length;
  }

  let affected = 0;
  const existing = await loadAllProjectRelations();
  const existingMap = new Map(existing.map((r) => [r.id, r]));
  for (const rel of valid) {
    const prev = existingMap.get(rel.id);
    if (!prev || (rel.updatedAt || '') > (prev.updatedAt || '')) {
      await saveProjectRelation(rel);
      affected++;
    }
  }
  return affected;
}
