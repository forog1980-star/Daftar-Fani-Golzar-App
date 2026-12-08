import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { validateKnowledgeContentPack } from './registry';
import {
  GlossaryTerm,
  KnowledgeBackupType,
  KnowledgeBookmark,
  KnowledgeConflictPolicy,
  KnowledgeContentPack,
  KnowledgeDomainId,
  KnowledgeFavorite,
  KnowledgeMigrationSummary,
  KnowledgeReadingHistoryEntry,
  KnowledgeRestoreCategorySummary,
  KnowledgeRestorePreview,
  KnowledgeRestoreResult,
  KnowledgeStorageHealth,
  KnowledgeUserNote,
  KnowledgeWorkspaceSnapshot,
} from './types';

/**
 * COMPLETELY ISOLATED Local-First storage engine for «مرکز دانش و آموزش دفتر فنی».
 * - Dedicated IndexedDB database: `daftar_fani_knowledge_center_v1` (schema v2 with `meta` store).
 * - Dedicated localStorage fallback: `daftar_fani_kc_fallback_v1` with explicit QuotaExceededError propagation.
 * - Safe non-destructive reconciliation from localStorage fallback back to IndexedDB (Zero Split-Brain).
 * - Atomic two-mode Export & Restore (`personal` and `full`) with pre-restore preview and rollback safety.
 * - NEVER touches the main app database (`daftar_fani_golzar_db`) or Supabase.
 */
export const KNOWLEDGE_DB_NAME = 'daftar_fani_knowledge_center_v1';
export const KNOWLEDGE_DB_VERSION = 2;
export const KNOWLEDGE_FALLBACK_STORAGE_KEY = 'daftar_fani_kc_fallback_v1';
const PRE_MERGE_BACKUP_KEY = 'daftar_fani_kc_pre_merge_safety_v1';
const MAX_HISTORY_ENTRIES = 60;

export class KnowledgeStorageError extends Error {
  readonly code: 'QUOTA_EXCEEDED' | 'STORAGE_WRITE_FAILED' | 'RESTORE_FAILED' | 'MIGRATION_FAILED';

  constructor(
    code: 'QUOTA_EXCEEDED' | 'STORAGE_WRITE_FAILED' | 'RESTORE_FAILED' | 'MIGRATION_FAILED',
    message: string
  ) {
    super(message);
    this.name = 'KnowledgeStorageError';
    this.code = code;
  }
}

interface KnowledgeMetaRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

interface KnowledgeCenterDBSchema extends DBSchema {
  notes: { key: string; value: KnowledgeUserNote };
  favorites: { key: string; value: KnowledgeFavorite };
  bookmarks: { key: string; value: KnowledgeBookmark };
  history: { key: string; value: KnowledgeReadingHistoryEntry };
  customTerms: { key: string; value: GlossaryTerm };
  importedPacks: { key: string; value: KnowledgeContentPack };
  meta: { key: string; value: KnowledgeMetaRecord };
}

interface FallbackState {
  notes: KnowledgeUserNote[];
  favorites: KnowledgeFavorite[];
  bookmarks: KnowledgeBookmark[];
  history: KnowledgeReadingHistoryEntry[];
  customTerms: GlossaryTerm[];
  importedPacks: KnowledgeContentPack[];
}

export interface LoadedKnowledgeStorage {
  storageBackend: 'indexeddb' | 'localstorage';
  health: KnowledgeStorageHealth;
  notes: KnowledgeUserNote[];
  favorites: KnowledgeFavorite[];
  bookmarks: KnowledgeBookmark[];
  history: KnowledgeReadingHistoryEntry[];
  customTerms: GlossaryTerm[];
  importedPacks: KnowledgeContentPack[];
}

let dbPromise: Promise<IDBPDatabase<KnowledgeCenterDBSchema>> | null = null;
let activeDbInstance: IDBPDatabase<KnowledgeCenterDBSchema> | null = null;
let forceIndexedDbDisabledForTest = false;
let lastStorageError: string | null = null;

function closeActiveDbHandle(): void {
  if (activeDbInstance) {
    try {
      activeDbInstance.close();
    } catch {
      // ignore close errors
    }
    activeDbInstance = null;
  }
  dbPromise = null;
}

/**
 * Test-only hook to deterministically simulate IndexedDB unavailability and recovery
 * without mutating global browser APIs permanently.
 */
export function setKnowledgeIndexedDbDisabledForTest(disabled: boolean): void {
  forceIndexedDbDisabledForTest = disabled;
  closeActiveDbHandle();
}

export function resetKnowledgeStorageHandle(): void {
  closeActiveDbHandle();
  lastStorageError = null;
}

function isIndexedDbAvailable(): boolean {
  if (forceIndexedDbDisabledForTest) return false;
  return typeof indexedDB !== 'undefined';
}

async function getKnowledgeDB(): Promise<IDBPDatabase<KnowledgeCenterDBSchema> | null> {
  if (!isIndexedDbAvailable()) return null;
  if (!dbPromise) {
    dbPromise = openDB<KnowledgeCenterDBSchema>(KNOWLEDGE_DB_NAME, KNOWLEDGE_DB_VERSION, {
      upgrade(db) {
        // Non-destructive upgrade: preserves every existing v1 store & record intact
        if (!db.objectStoreNames.contains('notes')) {
          db.createObjectStore('notes', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('favorites')) {
          db.createObjectStore('favorites', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('bookmarks')) {
          db.createObjectStore('bookmarks', { keyPath: 'lessonContentId' });
        }
        if (!db.objectStoreNames.contains('history')) {
          db.createObjectStore('history', { keyPath: 'lessonContentId' });
        }
        if (!db.objectStoreNames.contains('customTerms')) {
          db.createObjectStore('customTerms', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('importedPacks')) {
          db.createObjectStore('importedPacks', { keyPath: 'packId' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
      blocking() {
        // Close stale connection cleanly if another tab upgrades DB version
        closeActiveDbHandle();
      },
      terminated() {
        activeDbInstance = null;
        dbPromise = null;
      },
    });
  }
  try {
    const db = await dbPromise;
    activeDbInstance = db;
    lastStorageError = null;
    return db;
  } catch (err) {
    activeDbInstance = null;
    dbPromise = null;
    lastStorageError =
      err instanceof Error ? err.message : 'اتصال به پایگاه داده محلی IndexedDB با خطا مواجه شد.';
    return null;
  }
}

function emptyFallbackState(): FallbackState {
  return {
    notes: [],
    favorites: [],
    bookmarks: [],
    history: [],
    customTerms: [],
    importedPacks: [],
  };
}

function countFallbackRecords(state: FallbackState): number {
  return (
    state.notes.length +
    state.favorites.length +
    state.bookmarks.length +
    state.history.length +
    state.customTerms.length +
    state.importedPacks.length
  );
}

function readFallbackState(): FallbackState {
  if (typeof localStorage === 'undefined') return emptyFallbackState();
  try {
    const raw = localStorage.getItem(KNOWLEDGE_FALLBACK_STORAGE_KEY);
    if (!raw) return emptyFallbackState();
    const parsed = JSON.parse(raw) as Partial<FallbackState>;
    return {
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      customTerms: Array.isArray(parsed.customTerms) ? parsed.customTerms : [],
      importedPacks: Array.isArray(parsed.importedPacks) ? parsed.importedPacks : [],
    };
  } catch {
    return emptyFallbackState();
  }
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    (typeof e.message === 'string' && /quota/i.test(e.message))
  );
}

/**
 * Writes fallback state to localStorage strictly WITHOUT swallowing QuotaExceededError.
 * Guarantees the UI never displays false success if localStorage rejects a write.
 */
function writeFallbackState(state: FallbackState): void {
  if (typeof localStorage === 'undefined') {
    throw new KnowledgeStorageError(
      'STORAGE_WRITE_FAILED',
      'حافظه محلی جایگزین (localStorage) در این محیط در دسترس نیست.'
    );
  }
  try {
    localStorage.setItem(KNOWLEDGE_FALLBACK_STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    if (isQuotaError(err)) {
      const msg =
        'ظرفیت حافظه جایگزین مرورگر (localStorage) تکمیل شده است و داده جدید ذخیره نشد. لطفاً پس از تهیه پشتیبان JSON، برخی بسته‌های حجیم را حذف یا دسترسی IndexedDB مرورگر را بررسی کنید.';
      lastStorageError = msg;
      throw new KnowledgeStorageError('QUOTA_EXCEEDED', msg);
    }
    const msg =
      err instanceof Error
        ? `خطا در ذخیره داده در حافظه جایگزین: ${err.message}`
        : 'خطای ناشناخته در ذخیره داده در حافظه جایگزین.';
    lastStorageError = msg;
    throw new KnowledgeStorageError('STORAGE_WRITE_FAILED', msg);
  }
}

export function inspectFallbackPendingData(): { hasPending: boolean; recordCount: number } {
  const fb = readFallbackState();
  const count = countFallbackRecords(fb);
  return { hasPending: count > 0, recordCount: count };
}

/**
 * Safely reconciles & migrates any data stored in `localStorage` fallback back into IndexedDB
 * once IndexedDB becomes available again (Section B — Zero Split-Brain):
 * 1. Saves a temporary pre-merge backup snapshot before mutating anything.
 * 2. Merges inside a single multi-store IndexedDB `readwrite` transaction without creating duplicates.
 * 3. Verifies transferred records exist in IndexedDB BEFORE clearing the fallback key.
 * 4. If anything fails, fallback data stays untouched and an explicit error is returned.
 */
export async function migrateFallbackToIndexedDb(): Promise<{
  ok: boolean;
  summary?: KnowledgeMigrationSummary;
  error?: string;
}> {
  const db = await getKnowledgeDB();
  if (!db) {
    return {
      ok: false,
      error: 'پایگاه داده IndexedDB هنوز در دسترس نیست؛ داده‌ها در حافظه جایگزین حفظ شدند.',
    };
  }

  const fb = readFallbackState();
  const pendingCount = countFallbackRecords(fb);
  if (pendingCount === 0) {
    return {
      ok: true,
      summary: {
        migratedAt: new Date().toISOString(),
        totalMigrated: 0,
        skippedDuplicates: 0,
        details: {
          notes: 0,
          favorites: 0,
          bookmarks: 0,
          history: 0,
          customTerms: 0,
          importedPacks: 0,
        },
      },
    };
  }

  // Step 1: Create temporary safety snapshot before merge (non-destructive)
  try {
    const [exNotes, exFavs, exBookmarks, exHistory, exTerms, exPacks] = await Promise.all([
      db.getAll('notes'),
      db.getAll('favorites'),
      db.getAll('bookmarks'),
      db.getAll('history'),
      db.getAll('customTerms'),
      db.getAll('importedPacks'),
    ]);

    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(
          PRE_MERGE_BACKUP_KEY,
          JSON.stringify({
            createdAt: new Date().toISOString(),
            indexedDbSnapshot: {
              notes: exNotes,
              favorites: exFavs,
              bookmarks: exBookmarks,
              history: exHistory,
              customTerms: exTerms,
              importedPacks: exPacks,
            },
            fallbackSnapshot: fb,
          })
        );
      }
    } catch {
      // sessionStorage is best-effort; fallback itself remains untouched until post-commit verification
    }

    const details = {
      notes: 0,
      favorites: 0,
      bookmarks: 0,
      history: 0,
      customTerms: 0,
      importedPacks: 0,
    };
    let skippedDuplicates = 0;

    // Step 2: Single atomic multi-store transaction
    const tx = db.transaction(
      ['notes', 'favorites', 'bookmarks', 'history', 'customTerms', 'importedPacks', 'meta'],
      'readwrite'
    );

    const exNotesMap = new Map(exNotes.map((n) => [n.id, n]));
    for (const note of fb.notes) {
      const existing = exNotesMap.get(note.id);
      if (existing && existing.updatedAt >= note.updatedAt) {
        skippedDuplicates += 1;
        continue;
      }
      await tx.objectStore('notes').put(note);
      details.notes += 1;
    }

    const exFavsMap = new Map(exFavs.map((f) => [f.id, f]));
    for (const fav of fb.favorites) {
      if (exFavsMap.has(fav.id)) {
        skippedDuplicates += 1;
        continue;
      }
      await tx.objectStore('favorites').put(fav);
      details.favorites += 1;
    }

    const exBmMap = new Map(exBookmarks.map((b) => [b.lessonContentId, b]));
    for (const bm of fb.bookmarks) {
      const existing = exBmMap.get(bm.lessonContentId);
      if (existing && existing.updatedAt >= bm.updatedAt) {
        skippedDuplicates += 1;
        continue;
      }
      await tx.objectStore('bookmarks').put(bm);
      details.bookmarks += 1;
    }

    const exHistMap = new Map(exHistory.map((h) => [h.lessonContentId, h]));
    for (const h of fb.history) {
      const existing = exHistMap.get(h.lessonContentId);
      if (existing) {
        const merged: KnowledgeReadingHistoryEntry = {
          ...(h.lastVisitedAt > existing.lastVisitedAt ? h : existing),
          visitCount: Math.max(existing.visitCount, h.visitCount),
        };
        if (
          merged.lastVisitedAt === existing.lastVisitedAt &&
          merged.visitCount === existing.visitCount
        ) {
          skippedDuplicates += 1;
          continue;
        }
        await tx.objectStore('history').put(merged);
        details.history += 1;
      } else {
        await tx.objectStore('history').put(h);
        details.history += 1;
      }
    }

    const exTermsMap = new Map(exTerms.map((t) => [t.id, t]));
    for (const term of fb.customTerms) {
      const existing = exTermsMap.get(term.id);
      if (existing && existing.updatedAt >= term.updatedAt) {
        skippedDuplicates += 1;
        continue;
      }
      await tx.objectStore('customTerms').put({ ...term, source: 'user' });
      details.customTerms += 1;
    }

    const exPacksMap = new Map(exPacks.map((p) => [p.packId, p]));
    for (const pack of fb.importedPacks) {
      const existing = exPacksMap.get(pack.packId);
      if (existing && existing.contentVersion === pack.contentVersion) {
        skippedDuplicates += 1;
        continue;
      }
      await tx.objectStore('importedPacks').put(pack);
      details.importedPacks += 1;
    }

    const totalMigrated =
      details.notes +
      details.favorites +
      details.bookmarks +
      details.history +
      details.customTerms +
      details.importedPacks;

    const summary: KnowledgeMigrationSummary = {
      migratedAt: new Date().toISOString(),
      totalMigrated,
      skippedDuplicates,
      details,
    };

    await tx.objectStore('meta').put({
      key: 'lastFallbackMigration',
      value: summary,
      updatedAt: summary.migratedAt,
    });

    await tx.done;

    // Step 3: Post-commit verification BEFORE removing fallback key
    for (const note of fb.notes) {
      const verified = await db.get('notes', note.id);
      if (!verified) {
        throw new KnowledgeStorageError(
          'MIGRATION_FAILED',
          'راستی‌آزمایی یادداشت‌های منتقل‌شده در IndexedDB کامل نشد؛ نسخه جایگزین حفظ شد.'
        );
      }
    }
    for (const pack of fb.importedPacks) {
      const verified = await db.get('importedPacks', pack.packId);
      if (!verified) {
        throw new KnowledgeStorageError(
          'MIGRATION_FAILED',
          'راستی‌آزمایی بسته‌های منتقل‌شده در IndexedDB کامل نشد؛ نسخه جایگزین حفظ شد.'
        );
      }
    }

    // Step 4: Safe to clear fallback source ONLY after verified commit
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(KNOWLEDGE_FALLBACK_STORAGE_KEY);
    }

    return { ok: true, summary };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'ادغام داده‌های حافظه جایگزین ناموفق بود؛ داده‌های مبدأ بدون تغییر حفظ شدند.',
    };
  }
}

export async function loadAllKnowledgeStorage(): Promise<LoadedKnowledgeStorage> {
  const db = await getKnowledgeDB();
  const pendingFallback = inspectFallbackPendingData();

  if (db) {
    const [notes, favorites, bookmarks, history, customTerms, importedPacks, migrationMeta] =
      await Promise.all([
        db.getAll('notes'),
        db.getAll('favorites'),
        db.getAll('bookmarks'),
        db.getAll('history'),
        db.getAll('customTerms'),
        db.getAll('importedPacks'),
        db.get('meta', 'lastFallbackMigration').catch(() => undefined),
      ]);

    return {
      storageBackend: 'indexeddb',
      health: {
        activeBackend: 'indexeddb',
        hasPendingFallbackData: pendingFallback.hasPending,
        fallbackRecordCount: pendingFallback.recordCount,
        lastError: lastStorageError,
        lastMigrationSummary: (migrationMeta?.value as KnowledgeMigrationSummary | undefined) ?? null,
      },
      notes: notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      favorites: favorites.sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
      bookmarks: bookmarks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      history: history.sort((a, b) => b.lastVisitedAt.localeCompare(a.lastVisitedAt)),
      customTerms: customTerms.sort((a, b) => a.persianTerm.localeCompare(b.persianTerm, 'fa')),
      importedPacks,
    };
  }

  const fb = readFallbackState();
  return {
    storageBackend: 'localstorage',
    health: {
      activeBackend: 'localstorage',
      hasPendingFallbackData: false,
      fallbackRecordCount: pendingFallback.recordCount,
      lastError: lastStorageError,
      lastMigrationSummary: null,
    },
    notes: [...fb.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    favorites: [...fb.favorites].sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
    bookmarks: [...fb.bookmarks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    history: [...fb.history].sort((a, b) => b.lastVisitedAt.localeCompare(a.lastVisitedAt)),
    customTerms: [...fb.customTerms].sort((a, b) =>
      a.persianTerm.localeCompare(b.persianTerm, 'fa')
    ),
    importedPacks: [...fb.importedPacks],
  };
}

// ---------------- Notes CRUD ----------------

export async function saveKnowledgeNote(note: KnowledgeUserNote): Promise<void> {
  const db = await getKnowledgeDB();
  if (db) {
    await db.put('notes', note);
    return;
  }
  const fb = readFallbackState();
  fb.notes = [note, ...fb.notes.filter((n) => n.id !== note.id)];
  writeFallbackState(fb);
}

export async function deleteKnowledgeNote(noteId: string): Promise<void> {
  const db = await getKnowledgeDB();
  if (db) {
    await db.delete('notes', noteId);
    return;
  }
  const fb = readFallbackState();
  fb.notes = fb.notes.filter((n) => n.id !== noteId);
  writeFallbackState(fb);
}

// ---------------- Favorites ----------------

export async function toggleKnowledgeFavorite(fav: KnowledgeFavorite): Promise<boolean> {
  const db = await getKnowledgeDB();
  if (db) {
    const tx = db.transaction('favorites', 'readwrite');
    const existing = await tx.store.get(fav.id);
    if (existing) {
      await tx.store.delete(fav.id);
      await tx.done;
      return false;
    }
    await tx.store.put(fav);
    await tx.done;
    return true;
  }
  const fb = readFallbackState();
  const exists = fb.favorites.some((f) => f.id === fav.id);
  if (exists) {
    fb.favorites = fb.favorites.filter((f) => f.id !== fav.id);
    writeFallbackState(fb);
    return false;
  }
  fb.favorites = [fav, ...fb.favorites];
  writeFallbackState(fb);
  return true;
}

// ---------------- Bookmarks ----------------

export async function saveKnowledgeBookmark(bookmark: KnowledgeBookmark): Promise<void> {
  const db = await getKnowledgeDB();
  if (db) {
    await db.put('bookmarks', bookmark);
    return;
  }
  const fb = readFallbackState();
  fb.bookmarks = [
    bookmark,
    ...fb.bookmarks.filter((b) => b.lessonContentId !== bookmark.lessonContentId),
  ];
  writeFallbackState(fb);
}

export async function deleteKnowledgeBookmark(lessonContentId: string): Promise<void> {
  const db = await getKnowledgeDB();
  if (db) {
    await db.delete('bookmarks', lessonContentId);
    return;
  }
  const fb = readFallbackState();
  fb.bookmarks = fb.bookmarks.filter((b) => b.lessonContentId !== lessonContentId);
  writeFallbackState(fb);
}

// ---------------- Reading History (Single Atomic Transaction + Dedup) ----------------

export async function recordKnowledgeLessonVisit(
  entry: Omit<KnowledgeReadingHistoryEntry, 'lastVisitedAt' | 'visitCount'>
): Promise<KnowledgeReadingHistoryEntry> {
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const db = await getKnowledgeDB();
  if (db) {
    const tx = db.transaction('history', 'readwrite');
    const existing = await tx.store.get(entry.lessonContentId);

    // Avoid duplicate double-counting within the same 800ms window (e.g. StrictMode double mount)
    const elapsedMs = existing ? nowDate.getTime() - new Date(existing.lastVisitedAt).getTime() : 9999;
    const increment = existing && elapsedMs >= 0 && elapsedMs < 800 ? 0 : 1;

    const next: KnowledgeReadingHistoryEntry = {
      ...entry,
      lastVisitedAt: now,
      visitCount: (existing?.visitCount ?? 0) + increment,
    };
    await tx.store.put(next);

    const all = await tx.store.getAll();
    if (all.length > MAX_HISTORY_ENTRIES) {
      const sorted = all.sort((a, b) => b.lastVisitedAt.localeCompare(a.lastVisitedAt));
      for (const stale of sorted.slice(MAX_HISTORY_ENTRIES)) {
        await tx.store.delete(stale.lessonContentId);
      }
    }
    await tx.done;
    return next;
  }

  const fb = readFallbackState();
  const existing = fb.history.find((h) => h.lessonContentId === entry.lessonContentId);
  const elapsedMs = existing ? nowDate.getTime() - new Date(existing.lastVisitedAt).getTime() : 9999;
  const increment = existing && elapsedMs >= 0 && elapsedMs < 800 ? 0 : 1;

  const next: KnowledgeReadingHistoryEntry = {
    ...entry,
    lastVisitedAt: now,
    visitCount: (existing?.visitCount ?? 0) + increment,
  };
  fb.history = [next, ...fb.history.filter((h) => h.lessonContentId !== entry.lessonContentId)].slice(
    0,
    MAX_HISTORY_ENTRIES
  );
  writeFallbackState(fb);
  return next;
}

// ---------------- Custom Glossary Terms ----------------

export async function saveCustomGlossaryTerm(term: GlossaryTerm): Promise<void> {
  const normalized: GlossaryTerm = { ...term, source: 'user' };
  const db = await getKnowledgeDB();
  if (db) {
    await db.put('customTerms', normalized);
    return;
  }
  const fb = readFallbackState();
  fb.customTerms = [normalized, ...fb.customTerms.filter((t) => t.id !== normalized.id)];
  writeFallbackState(fb);
}

export async function deleteCustomGlossaryTerm(termId: string): Promise<void> {
  const db = await getKnowledgeDB();
  if (db) {
    await db.delete('customTerms', termId);
    return;
  }
  const fb = readFallbackState();
  fb.customTerms = fb.customTerms.filter((t) => t.id !== termId);
  writeFallbackState(fb);
}

// ---------------- Imported JSON Content Packs ----------------

export async function saveImportedContentPack(pack: KnowledgeContentPack): Promise<void> {
  const db = await getKnowledgeDB();
  if (db) {
    await db.put('importedPacks', pack);
    return;
  }
  const fb = readFallbackState();
  fb.importedPacks = [pack, ...fb.importedPacks.filter((p) => p.packId !== pack.packId)];
  writeFallbackState(fb);
}

export async function deleteImportedContentPack(packId: string): Promise<void> {
  const db = await getKnowledgeDB();
  if (db) {
    await db.delete('importedPacks', packId);
    return;
  }
  const fb = readFallbackState();
  fb.importedPacks = fb.importedPacks.filter((p) => p.packId !== packId);
  writeFallbackState(fb);
}

// ================= Independent Dual-Mode Export & Atomic Restore (Section A) =================

export async function exportKnowledgeWorkspaceSnapshot(
  backupType: KnowledgeBackupType = 'personal'
): Promise<KnowledgeWorkspaceSnapshot> {
  const loaded = await loadAllKnowledgeStorage();
  const base: KnowledgeWorkspaceSnapshot = {
    schemaVersion: '1.1',
    backupType,
    exportedAt: new Date().toISOString(),
    notes: loaded.notes,
    favorites: loaded.favorites,
    bookmarks: loaded.bookmarks,
    history: loaded.history,
    customTerms: loaded.customTerms,
    packMeta: loaded.importedPacks.map((p) => ({
      packId: p.packId,
      packTitle: p.packTitle,
      domainId: p.domainId,
      contentVersion: p.contentVersion,
      lastReviewedAt: p.lastReviewedAt,
      lessonCount: p.lessons.length,
      glossaryCount: p.glossaryTerms?.length ?? 0,
    })),
  };

  if (backupType === 'full') {
    base.importedPacks = loaded.importedPacks;
  }

  return base;
}

function emptyCategorySummary(): KnowledgeRestoreCategorySummary {
  return { newCount: 0, duplicateCount: 0, conflictCount: 0, invalidCount: 0 };
}

function stableEquals(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isValidNote(raw: unknown): raw is KnowledgeUserNote {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.trim().length > 0 &&
    typeof o.title === 'string' &&
    typeof o.body === 'string' &&
    typeof o.updatedAt === 'string'
  );
}

function isValidFavorite(raw: unknown): raw is KnowledgeFavorite {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.trim().length > 0 &&
    (o.targetType === 'lesson' || o.targetType === 'term') &&
    typeof o.targetId === 'string' &&
    o.targetId.trim().length > 0 &&
    typeof o.title === 'string'
  );
}

function isValidBookmark(raw: unknown): raw is KnowledgeBookmark {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  return (
    typeof o.lessonContentId === 'string' &&
    o.lessonContentId.trim().length > 0 &&
    typeof o.sectionAnchor === 'string' &&
    typeof o.sectionLabel === 'string'
  );
}

function isValidHistory(raw: unknown): raw is KnowledgeReadingHistoryEntry {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  return (
    typeof o.lessonContentId === 'string' &&
    o.lessonContentId.trim().length > 0 &&
    typeof o.lessonTitle === 'string' &&
    typeof o.lastVisitedAt === 'string'
  );
}

function isValidCustomTerm(raw: unknown): raw is GlossaryTerm {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.trim().length > 0 &&
    typeof o.persianTerm === 'string' &&
    o.persianTerm.trim().length > 0 &&
    typeof o.shortDefinition === 'string'
  );
}

/**
 * Strictly validates an incoming backup JSON file and computes an exact dry-run preview
 * (new, duplicate, conflicting, and invalid counts per category) WITHOUT modifying storage.
 */
export async function previewKnowledgeBackupRestore(
  raw: unknown
): Promise<KnowledgeRestorePreview> {
  const categories = {
    notes: emptyCategorySummary(),
    favorites: emptyCategorySummary(),
    bookmarks: emptyCategorySummary(),
    history: emptyCategorySummary(),
    customTerms: emptyCategorySummary(),
    importedPacks: emptyCategorySummary(),
  };
  const emptyTotals = emptyCategorySummary();

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      errors: ['فایل پشتیبان باید یک آبجکت JSON معتبر باشد.'],
      warnings: [],
      categories,
      totals: emptyTotals,
    };
  }

  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];
  const warnings: string[] = [];

  const schemaVersion = typeof obj.schemaVersion === 'string' ? obj.schemaVersion.trim() : '';
  if (schemaVersion !== '1.0' && schemaVersion !== '1.1') {
    errors.push(
      `نسخه ساختار پشتیبان («${schemaVersion || 'نامشخص'}») پشتیبانی نمی‌شود. نسخه‌های مجاز: 1.0 و 1.1.`
    );
  }

  const hasPacksField = Array.isArray(obj.importedPacks);
  const backupType: KnowledgeBackupType =
    obj.backupType === 'full' || (obj.backupType !== 'personal' && hasPacksField)
      ? 'full'
      : 'personal';

  const exportedAt =
    typeof obj.exportedAt === 'string' && obj.exportedAt.trim()
      ? obj.exportedAt.trim()
      : new Date().toISOString();

  if (
    !Array.isArray(obj.notes) &&
    !Array.isArray(obj.favorites) &&
    !Array.isArray(obj.bookmarks) &&
    !Array.isArray(obj.history) &&
    !Array.isArray(obj.customTerms) &&
    !Array.isArray(obj.importedPacks)
  ) {
    errors.push('فایل انتخاب‌شده فاقد هرگونه بخش معتبر پشتیبان مرکز دانش است.');
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, categories, totals: emptyTotals };
  }

  const current = await loadAllKnowledgeStorage();
  const curNotes = new Map(current.notes.map((n) => [n.id, n]));
  const curFavs = new Map(current.favorites.map((f) => [f.id, f]));
  const curBookmarks = new Map(current.bookmarks.map((b) => [b.lessonContentId, b]));
  const curHistory = new Map(current.history.map((h) => [h.lessonContentId, h]));
  const curTerms = new Map(current.customTerms.map((t) => [t.id, t]));
  const curPacks = new Map(current.importedPacks.map((p) => [p.packId, p]));

  const validNotes: KnowledgeUserNote[] = [];
  if (Array.isArray(obj.notes)) {
    for (const item of obj.notes) {
      if (!isValidNote(item)) {
        categories.notes.invalidCount += 1;
        continue;
      }
      const norm: KnowledgeUserNote = {
        id: item.id.trim(),
        lessonContentId: typeof item.lessonContentId === 'string' ? item.lessonContentId : null,
        lessonTitle: typeof item.lessonTitle === 'string' ? item.lessonTitle : undefined,
        domainId: item.domainId as KnowledgeDomainId | undefined,
        title: item.title,
        body: item.body,
        tags: Array.isArray(item.tags)
          ? item.tags.filter((t): t is string => typeof t === 'string')
          : [],
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : item.updatedAt,
        updatedAt: item.updatedAt,
      };
      validNotes.push(norm);
      const existing = curNotes.get(norm.id);
      if (!existing) categories.notes.newCount += 1;
      else if (stableEquals(existing, norm)) categories.notes.duplicateCount += 1;
      else categories.notes.conflictCount += 1;
    }
  }

  const validFavs: KnowledgeFavorite[] = [];
  if (Array.isArray(obj.favorites)) {
    for (const item of obj.favorites) {
      if (!isValidFavorite(item)) {
        categories.favorites.invalidCount += 1;
        continue;
      }
      const norm: KnowledgeFavorite = {
        id: item.id.trim(),
        targetType: item.targetType,
        targetId: item.targetId.trim(),
        title: item.title,
        domainId: item.domainId as KnowledgeDomainId | undefined,
        addedAt: typeof item.addedAt === 'string' ? item.addedAt : exportedAt,
      };
      validFavs.push(norm);
      const existing = curFavs.get(norm.id);
      if (!existing) categories.favorites.newCount += 1;
      else if (stableEquals(existing, norm)) categories.favorites.duplicateCount += 1;
      else categories.favorites.conflictCount += 1;
    }
  }

  const validBookmarks: KnowledgeBookmark[] = [];
  if (Array.isArray(obj.bookmarks)) {
    for (const item of obj.bookmarks) {
      if (!isValidBookmark(item)) {
        categories.bookmarks.invalidCount += 1;
        continue;
      }
      const norm: KnowledgeBookmark = {
        lessonContentId: item.lessonContentId.trim(),
        lessonTitle: typeof item.lessonTitle === 'string' ? item.lessonTitle : item.lessonContentId,
        domainId: (item.domainId as KnowledgeDomainId) || 'budget-training',
        sectionAnchor: item.sectionAnchor,
        sectionLabel: item.sectionLabel,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : exportedAt,
      };
      validBookmarks.push(norm);
      const existing = curBookmarks.get(norm.lessonContentId);
      if (!existing) categories.bookmarks.newCount += 1;
      else if (stableEquals(existing, norm)) categories.bookmarks.duplicateCount += 1;
      else categories.bookmarks.conflictCount += 1;
    }
  }

  const validHistory: KnowledgeReadingHistoryEntry[] = [];
  if (Array.isArray(obj.history)) {
    for (const item of obj.history) {
      if (!isValidHistory(item)) {
        categories.history.invalidCount += 1;
        continue;
      }
      const norm: KnowledgeReadingHistoryEntry = {
        lessonContentId: item.lessonContentId.trim(),
        lessonTitle: item.lessonTitle,
        courseTitle: typeof item.courseTitle === 'string' ? item.courseTitle : '',
        chapterTitle: typeof item.chapterTitle === 'string' ? item.chapterTitle : '',
        domainId: (item.domainId as KnowledgeDomainId) || 'budget-training',
        lastVisitedAt: item.lastVisitedAt,
        visitCount: typeof item.visitCount === 'number' && item.visitCount > 0 ? item.visitCount : 1,
      };
      validHistory.push(norm);
      const existing = curHistory.get(norm.lessonContentId);
      if (!existing) categories.history.newCount += 1;
      else if (stableEquals(existing, norm)) categories.history.duplicateCount += 1;
      else categories.history.conflictCount += 1;
    }
  }

  const validTerms: GlossaryTerm[] = [];
  if (Array.isArray(obj.customTerms)) {
    for (const item of obj.customTerms) {
      if (!isValidCustomTerm(item)) {
        categories.customTerms.invalidCount += 1;
        continue;
      }
      const norm: GlossaryTerm = {
        id: item.id.trim(),
        persianTerm: item.persianTerm.trim(),
        englishTerm: typeof item.englishTerm === 'string' ? item.englishTerm.trim() : undefined,
        shortDefinition: item.shortDefinition,
        detailedExplanation:
          typeof item.detailedExplanation === 'string' ? item.detailedExplanation : '',
        practicalExample:
          typeof item.practicalExample === 'string' ? item.practicalExample : undefined,
        domainId: item.domainId as KnowledgeDomainId | undefined,
        relatedLessonIds: Array.isArray(item.relatedLessonIds)
          ? item.relatedLessonIds.filter((x): x is string => typeof x === 'string')
          : [],
        keywords: Array.isArray(item.keywords)
          ? item.keywords.filter((x): x is string => typeof x === 'string')
          : [],
        source: 'user',
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : exportedAt,
      };
      validTerms.push(norm);
      const existing = curTerms.get(norm.id);
      if (!existing) categories.customTerms.newCount += 1;
      else if (stableEquals(existing, norm)) categories.customTerms.duplicateCount += 1;
      else categories.customTerms.conflictCount += 1;
    }
  }

  const validPacks: KnowledgeContentPack[] = [];
  if (Array.isArray(obj.importedPacks)) {
    for (const rawPack of obj.importedPacks) {
      const checked = validateKnowledgeContentPack(rawPack, {
        allowInactiveDomains: true,
        allowSamePackIdUpdate: true,
      });
      if (!checked.valid || !checked.pack) {
        categories.importedPacks.invalidCount += 1;
        warnings.push(`یک بسته آموزشی داخل فایل پشتیبان نامعتبر بود و نادیده گرفته شد: ${checked.errors[0] ?? ''}`);
        continue;
      }
      validPacks.push(checked.pack);
      const existing = curPacks.get(checked.pack.packId);
      if (!existing) categories.importedPacks.newCount += 1;
      else if (stableEquals(existing, checked.pack)) categories.importedPacks.duplicateCount += 1;
      else categories.importedPacks.conflictCount += 1;
    }
  }

  const allCats = Object.values(categories);
  const totals: KnowledgeRestoreCategorySummary = {
    newCount: allCats.reduce((s, c) => s + c.newCount, 0),
    duplicateCount: allCats.reduce((s, c) => s + c.duplicateCount, 0),
    conflictCount: allCats.reduce((s, c) => s + c.conflictCount, 0),
    invalidCount: allCats.reduce((s, c) => s + c.invalidCount, 0),
  };

  if (totals.invalidCount > 0) {
    warnings.push(
      `تعداد ${totals.invalidCount} رکورد ناقص در فایل پشتیبان شناسایی شد و وارد پایگاه داده نخواهند شد.`
    );
  }

  const snapshot: KnowledgeWorkspaceSnapshot = {
    schemaVersion: schemaVersion as '1.0' | '1.1',
    backupType,
    exportedAt,
    notes: validNotes,
    favorites: validFavs,
    bookmarks: validBookmarks,
    history: validHistory,
    customTerms: validTerms,
    ...(backupType === 'full' ? { importedPacks: validPacks } : {}),
  };

  return {
    valid: true,
    errors: [],
    warnings,
    schemaVersion,
    backupType,
    exportedAt,
    snapshot,
    categories,
    totals,
  };
}

/**
 * Executes an ATOMIC restore of a validated backup preview under the user-chosen conflict policy.
 * - IndexedDB: runs all writes inside ONE single multi-store `readwrite` transaction (all-or-nothing).
 * - localStorage fallback: computes the complete merged state in memory and writes once (rolls back on error).
 */
export async function executeKnowledgeBackupRestore(
  preview: KnowledgeRestorePreview,
  policy: KnowledgeConflictPolicy
): Promise<KnowledgeRestoreResult> {
  const zeroCounts = {
    added: 0,
    overwritten: 0,
    keptBoth: 0,
    skippedDuplicates: 0,
    skippedConflicts: 0,
  };

  if (!preview.valid || !preview.snapshot) {
    return {
      ok: false,
      error: 'پیش‌نمایش پشتیبان معتبر نیست؛ عملیات بازیابی انجام نشد.',
      policy,
      appliedCounts: zeroCounts,
    };
  }

  const snap = preview.snapshot;
  const counts = { ...zeroCounts };
  const suffix = `restored-${Date.now().toString(36)}`;

  const current = await loadAllKnowledgeStorage();
  const nextNotes = new Map(current.notes.map((n) => [n.id, n]));
  const nextFavs = new Map(current.favorites.map((f) => [f.id, f]));
  const nextBookmarks = new Map(current.bookmarks.map((b) => [b.lessonContentId, b]));
  const nextHistory = new Map(current.history.map((h) => [h.lessonContentId, h]));
  const nextTerms = new Map(current.customTerms.map((t) => [t.id, t]));
  const nextPacks = new Map(current.importedPacks.map((p) => [p.packId, p]));

  // Plan Notes
  for (const note of snap.notes) {
    const existing = nextNotes.get(note.id);
    if (!existing) {
      nextNotes.set(note.id, note);
      counts.added += 1;
    } else if (stableEquals(existing, note)) {
      counts.skippedDuplicates += 1;
    } else if (policy === 'skip') {
      counts.skippedConflicts += 1;
    } else if (policy === 'overwrite') {
      nextNotes.set(note.id, note);
      counts.overwritten += 1;
    } else {
      const copyId = `${note.id}-${suffix}`;
      nextNotes.set(copyId, {
        ...note,
        id: copyId,
        title: `${note.title} (نسخه بازیابی‌شده)`,
      });
      counts.keptBoth += 1;
    }
  }

  // Plan Favorites
  for (const fav of snap.favorites) {
    const existing = nextFavs.get(fav.id);
    if (!existing) {
      nextFavs.set(fav.id, fav);
      counts.added += 1;
    } else if (stableEquals(existing, fav)) {
      counts.skippedDuplicates += 1;
    } else if (policy === 'overwrite') {
      nextFavs.set(fav.id, fav);
      counts.overwritten += 1;
    } else {
      counts.skippedConflicts += 1;
    }
  }

  // Plan Bookmarks
  for (const bm of snap.bookmarks) {
    const existing = nextBookmarks.get(bm.lessonContentId);
    if (!existing) {
      nextBookmarks.set(bm.lessonContentId, bm);
      counts.added += 1;
    } else if (stableEquals(existing, bm)) {
      counts.skippedDuplicates += 1;
    } else if (policy === 'overwrite') {
      nextBookmarks.set(bm.lessonContentId, bm);
      counts.overwritten += 1;
    } else {
      counts.skippedConflicts += 1;
    }
  }

  // Plan History
  for (const h of snap.history) {
    const existing = nextHistory.get(h.lessonContentId);
    if (!existing) {
      nextHistory.set(h.lessonContentId, h);
      counts.added += 1;
    } else if (stableEquals(existing, h)) {
      counts.skippedDuplicates += 1;
    } else if (policy === 'overwrite') {
      nextHistory.set(h.lessonContentId, h);
      counts.overwritten += 1;
    } else if (policy === 'keep-both') {
      nextHistory.set(h.lessonContentId, {
        ...(h.lastVisitedAt > existing.lastVisitedAt ? h : existing),
        visitCount: Math.max(existing.visitCount, h.visitCount),
      });
      counts.keptBoth += 1;
    } else {
      counts.skippedConflicts += 1;
    }
  }

  // Plan Custom Terms
  for (const term of snap.customTerms) {
    const existing = nextTerms.get(term.id);
    if (!existing) {
      nextTerms.set(term.id, term);
      counts.added += 1;
    } else if (stableEquals(existing, term)) {
      counts.skippedDuplicates += 1;
    } else if (policy === 'skip') {
      counts.skippedConflicts += 1;
    } else if (policy === 'overwrite') {
      nextTerms.set(term.id, term);
      counts.overwritten += 1;
    } else {
      const copyId = `${term.id}-${suffix}`;
      nextTerms.set(copyId, {
        ...term,
        id: copyId,
        persianTerm: `${term.persianTerm} (نسخه بازیابی‌شده)`,
      });
      counts.keptBoth += 1;
    }
  }

  // Plan Imported Packs (only when backupType === 'full')
  if (snap.backupType === 'full' && Array.isArray(snap.importedPacks)) {
    for (const pack of snap.importedPacks) {
      const existing = nextPacks.get(pack.packId);
      if (!existing) {
        nextPacks.set(pack.packId, pack);
        counts.added += 1;
      } else if (stableEquals(existing, pack)) {
        counts.skippedDuplicates += 1;
      } else if (policy === 'overwrite') {
        nextPacks.set(pack.packId, pack);
        counts.overwritten += 1;
      } else {
        counts.skippedConflicts += 1;
      }
    }
  }

  const db = await getKnowledgeDB();
  if (db) {
    const tx = db.transaction(
      ['notes', 'favorites', 'bookmarks', 'history', 'customTerms', 'importedPacks', 'meta'],
      'readwrite'
    );
    try {
      for (const n of nextNotes.values()) await tx.objectStore('notes').put(n);
      for (const f of nextFavs.values()) await tx.objectStore('favorites').put(f);
      for (const b of nextBookmarks.values()) await tx.objectStore('bookmarks').put(b);
      for (const h of nextHistory.values()) await tx.objectStore('history').put(h);
      for (const t of nextTerms.values()) await tx.objectStore('customTerms').put(t);
      for (const p of nextPacks.values()) await tx.objectStore('importedPacks').put(p);
      await tx.objectStore('meta').put({
        key: 'lastRestoreAudit',
        value: {
          restoredAt: new Date().toISOString(),
          backupType: snap.backupType,
          policy,
          appliedCounts: counts,
        },
        updatedAt: new Date().toISOString(),
      });
      await tx.done;
      return { ok: true, policy, appliedCounts: counts };
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Already aborted
      }
      return {
        ok: false,
        rolledBack: true,
        policy,
        appliedCounts: zeroCounts,
        error:
          err instanceof Error
            ? `خطا هنگام اجرای تراکنش بازیابی (وضعیت قبلی حفظ شد): ${err.message}`
            : 'بازیابی با خطا مواجه شد و وضعیت قبلی بدون تغییر حفظ شد.',
      };
    }
  }

  // Fallback atomic write with rollback safety
  try {
    writeFallbackState({
      notes: Array.from(nextNotes.values()),
      favorites: Array.from(nextFavs.values()),
      bookmarks: Array.from(nextBookmarks.values()),
      history: Array.from(nextHistory.values()).slice(0, MAX_HISTORY_ENTRIES),
      customTerms: Array.from(nextTerms.values()),
      importedPacks: Array.from(nextPacks.values()),
    });
    return { ok: true, policy, appliedCounts: counts };
  } catch (err) {
    return {
      ok: false,
      rolledBack: true,
      policy,
      appliedCounts: zeroCounts,
      error:
        err instanceof Error
          ? err.message
          : 'ذخیره داده‌های بازیابی‌شده ناموفق بود و وضعیت قبلی حفظ شد.',
    };
  }
}
