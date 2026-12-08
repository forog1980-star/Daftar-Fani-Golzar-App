import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
  GlossaryTerm,
  KnowledgeBookmark,
  KnowledgeContentPack,
  KnowledgeFavorite,
  KnowledgeReadingHistoryEntry,
  KnowledgeUserNote,
  KnowledgeWorkspaceSnapshot,
} from './types';

/**
 * COMPLETELY ISOLATED Local-First storage engine for «مرکز دانش و آموزش دفتر فنی».
 * Uses its own dedicated IndexedDB database (`daftar_fani_knowledge_center_v1`)
 * and independent localStorage fallback (`daftar_fani_kc_fallback_v1`).
 * Never touches the main app database (`daftar_fani_golzar_db`) or Supabase.
 */
export const KNOWLEDGE_DB_NAME = 'daftar_fani_knowledge_center_v1';
export const KNOWLEDGE_DB_VERSION = 1;
const FALLBACK_STORAGE_KEY = 'daftar_fani_kc_fallback_v1';
const MAX_HISTORY_ENTRIES = 60;

interface KnowledgeCenterDBSchema extends DBSchema {
  notes: {
    key: string;
    value: KnowledgeUserNote;
  };
  favorites: {
    key: string;
    value: KnowledgeFavorite;
  };
  bookmarks: {
    key: string;
    value: KnowledgeBookmark;
  };
  history: {
    key: string;
    value: KnowledgeReadingHistoryEntry;
  };
  customTerms: {
    key: string;
    value: GlossaryTerm;
  };
  importedPacks: {
    key: string;
    value: KnowledgeContentPack;
  };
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
  notes: KnowledgeUserNote[];
  favorites: KnowledgeFavorite[];
  bookmarks: KnowledgeBookmark[];
  history: KnowledgeReadingHistoryEntry[];
  customTerms: GlossaryTerm[];
  importedPacks: KnowledgeContentPack[];
}

let dbPromise: Promise<IDBPDatabase<KnowledgeCenterDBSchema>> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

async function getKnowledgeDB(): Promise<IDBPDatabase<KnowledgeCenterDBSchema> | null> {
  if (!isIndexedDbAvailable()) return null;
  if (!dbPromise) {
    dbPromise = openDB<KnowledgeCenterDBSchema>(KNOWLEDGE_DB_NAME, KNOWLEDGE_DB_VERSION, {
      upgrade(db) {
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
      },
    });
  }
  try {
    return await dbPromise;
  } catch {
    dbPromise = null;
    return null;
  }
}

/**
 * Resets cached DB handle (useful in automated test environments).
 */
export function resetKnowledgeStorageHandle(): void {
  dbPromise = null;
}

function readFallbackState(): FallbackState {
  const empty: FallbackState = {
    notes: [],
    favorites: [],
    bookmarks: [],
    history: [],
    customTerms: [],
    importedPacks: [],
  };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (!raw) return empty;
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
    return empty;
  }
}

function writeFallbackState(state: FallbackState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function loadAllKnowledgeStorage(): Promise<LoadedKnowledgeStorage> {
  const db = await getKnowledgeDB();
  if (db) {
    const [notes, favorites, bookmarks, history, customTerms, importedPacks] = await Promise.all([
      db.getAll('notes'),
      db.getAll('favorites'),
      db.getAll('bookmarks'),
      db.getAll('history'),
      db.getAll('customTerms'),
      db.getAll('importedPacks'),
    ]);
    return {
      storageBackend: 'indexeddb',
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
    const existing = await db.get('favorites', fav.id);
    if (existing) {
      await db.delete('favorites', fav.id);
      return false;
    }
    await db.put('favorites', fav);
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

// ---------------- Reading History ----------------

export async function recordKnowledgeLessonVisit(
  entry: Omit<KnowledgeReadingHistoryEntry, 'lastVisitedAt' | 'visitCount'>
): Promise<KnowledgeReadingHistoryEntry> {
  const now = new Date().toISOString();
  const db = await getKnowledgeDB();
  if (db) {
    const existing = await db.get('history', entry.lessonContentId);
    const next: KnowledgeReadingHistoryEntry = {
      ...entry,
      lastVisitedAt: now,
      visitCount: (existing?.visitCount ?? 0) + 1,
    };
    await db.put('history', next);

    const all = await db.getAll('history');
    if (all.length > MAX_HISTORY_ENTRIES) {
      const sorted = all.sort((a, b) => b.lastVisitedAt.localeCompare(a.lastVisitedAt));
      for (const stale of sorted.slice(MAX_HISTORY_ENTRIES)) {
        await db.delete('history', stale.lessonContentId);
      }
    }
    return next;
  }

  const fb = readFallbackState();
  const existing = fb.history.find((h) => h.lessonContentId === entry.lessonContentId);
  const next: KnowledgeReadingHistoryEntry = {
    ...entry,
    lastVisitedAt: now,
    visitCount: (existing?.visitCount ?? 0) + 1,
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

// ---------------- Independent Workspace Snapshot Export/Import ----------------

export async function exportKnowledgeWorkspaceSnapshot(): Promise<KnowledgeWorkspaceSnapshot> {
  const loaded = await loadAllKnowledgeStorage();
  return {
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    notes: loaded.notes,
    favorites: loaded.favorites,
    bookmarks: loaded.bookmarks,
    history: loaded.history,
    customTerms: loaded.customTerms,
  };
}
