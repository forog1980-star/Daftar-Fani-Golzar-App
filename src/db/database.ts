import { openDB, DBSchema, IDBPDatabase, StoreNames } from 'idb';
import {
  ActionItem,
  ActivityLog,
  AppSettings,
  AttachmentRecord,
  BudgetProposal,
  DocumentItem,
  FinancialEvent,
  FormSubmission,
  FormTemplate,
  GolzarImageRecord,
  PaymentRecord,
  Person,
  ProgressStatement,
  Project,
  ProjectBudget,
  ProjectImageRecord,
  SyncEntityStore,
} from '../types';
import {
  createDefaultSettings,
  createReferenceFormTemplates,
  createSampleDataset,
  DEFAULT_APPEARANCE,
  DEFAULT_STATEMENT_SIGNATORIES,
} from './seedData';
import { validateStatementDuplicateGuard } from '../utils/dataIntegrity';
import { generateId } from '../utils/format';

export interface RollbackSnapshot {
  id: string;
  createdAt: string;
  reason: string;
  data: {
    projects: Project[];
    budgets: ProjectBudget[];
    payments: PaymentRecord[];
    financialEvents?: FinancialEvent[];
    proposals: BudgetProposal[];
    actions: ActionItem[];
    documents: DocumentItem[];
    progressStatements?: ProgressStatement[];
    people: Person[];
    formTemplates: FormTemplate[];
    formSubmissions: FormSubmission[];
    attachments: AttachmentRecord[];
    golzarImages?: GolzarImageRecord[];
    projectImages?: ProjectImageRecord[];
  };
}

interface DaftarFaniDB extends DBSchema {
  projects: { key: string; value: Project };
  budgets: { key: string; value: ProjectBudget };
  payments: { key: string; value: PaymentRecord };
  financialEvents: { key: string; value: FinancialEvent };
  proposals: { key: string; value: BudgetProposal };
  actions: { key: string; value: ActionItem };
  documents: { key: string; value: DocumentItem };
  progressStatements: { key: string; value: ProgressStatement };
  attachments: { key: string; value: AttachmentRecord };
  people: { key: string; value: Person };
  formTemplates: { key: string; value: FormTemplate };
  formSubmissions: { key: string; value: FormSubmission };
  golzarImages: { key: string; value: GolzarImageRecord };
  projectImages: { key: string; value: ProjectImageRecord };
  activities: { key: string; value: ActivityLog };
  settings: { key: string; value: AppSettings };
  snapshots: { key: string; value: RollbackSnapshot };
}

const DB_NAME = 'daftar-fani-golzar-db';
const DB_VERSION = 4;

let dbPromise: Promise<IDBPDatabase<DaftarFaniDB>> | null = null;

export async function resetDatabaseConnectionForTest(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // ignore close errors during test teardown
    }
    dbPromise = null;
  }
}

export function getDB(): Promise<IDBPDatabase<DaftarFaniDB>> {
  if (!dbPromise) {
    dbPromise = openDB<DaftarFaniDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const stores: Array<StoreNames<DaftarFaniDB>> = [
          'projects',
          'budgets',
          'payments',
          'financialEvents',
          'proposals',
          'actions',
          'documents',
          'progressStatements',
          'attachments',
          'people',
          'formTemplates',
          'formSubmissions',
          'golzarImages',
          'projectImages',
          'activities',
          'settings',
          'snapshots',
        ];
        for (const storeName of stores) {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: 'id' });
          }
        }
      },
    });
  }
  return dbPromise;
}

const SAMPLE_RECORD_ID_PATTERN =
  /^(?:smp_proj_|bud_smp_proj_|pay_smp_|prop_smp_|act_smp_|per_smp_|doc_smp_|sub_smp_)/;

function isSampleRecordLike(rec: Record<string, unknown>): boolean {
  return (
    Boolean(rec.isSample) ||
    (typeof rec.id === 'string' && SAMPLE_RECORD_ID_PATTERN.test(rec.id))
  );
}

async function purgeResidualSampleDataOnStartup(db: IDBPDatabase<DaftarFaniDB>): Promise<void> {
  const sampleProjects = (await db.getAll('projects')).filter((p) =>
    isSampleRecordLike(p as unknown as Record<string, unknown>)
  );
  const sampleProjectIds = new Set(sampleProjects.map((p) => p.id));

  const sampleActions = (await db.getAll('actions')).filter(
    (a) =>
      isSampleRecordLike(a as unknown as Record<string, unknown>) ||
      (a.projectId ? sampleProjectIds.has(a.projectId) : false)
  );
  const sampleActionIds = new Set(sampleActions.map((a) => a.id));

  const sampleDocuments = (await db.getAll('documents')).filter(
    (d) =>
      isSampleRecordLike(d as unknown as Record<string, unknown>) ||
      (d.projectId ? sampleProjectIds.has(d.projectId) : false)
  );
  const sampleDocIds = new Set(sampleDocuments.map((d) => d.id));

  const purgeStore = async (
    storeName: SyncEntityStore,
    predicate: (rec: Record<string, unknown>) => boolean
  ) => {
    const all = await db.getAll(storeName);
    const toDelete = all.filter((rec) => predicate(rec as unknown as Record<string, unknown>));
    if (toDelete.length === 0) return;
    const tx = db.transaction(storeName, 'readwrite');
    for (const rec of toDelete) {
      await tx.store.delete(rec.id);
    }
    await tx.done;
  };

  await purgeStore('projects', isSampleRecordLike);
  await purgeStore(
    'budgets',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await purgeStore(
    'payments',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await purgeStore(
    'financialEvents',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await purgeStore('proposals', isSampleRecordLike);
  await purgeStore(
    'actions',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await purgeStore(
    'documents',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await purgeStore(
    'progressStatements',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await purgeStore('people', isSampleRecordLike);
  await purgeStore('formSubmissions', isSampleRecordLike);

  if (sampleProjectIds.size > 0 || sampleDocIds.size > 0 || sampleActionIds.size > 0) {
    const atts = await db.getAll('attachments');
    const attToDelete = atts.filter(
      (att) =>
        (att.projectId && sampleProjectIds.has(att.projectId)) ||
        (att.documentId && sampleDocIds.has(att.documentId)) ||
        (att.actionId && sampleActionIds.has(att.actionId))
    );
    if (attToDelete.length > 0) {
      const tx = db.transaction('attachments', 'readwrite');
      for (const att of attToDelete) await tx.store.delete(att.id);
      await tx.done;
    }

    const pImgs = await db.getAll('projectImages');
    const imgToDelete = pImgs.filter((img) => sampleProjectIds.has(img.projectId));
    if (imgToDelete.length > 0) {
      const tx = db.transaction('projectImages', 'readwrite');
      for (const img of imgToDelete) await tx.store.delete(img.id);
      await tx.done;
    }
  }

  // Prune auto-generated sample-only rollback snapshots while keeping real user snapshots untouched
  const allSnapshots = await db.getAll('snapshots');
  const sampleSnapshotsToDelete = allSnapshots.filter((snap) => {
    const groups = [
      snap.data.projects,
      snap.data.budgets,
      snap.data.payments,
      snap.data.financialEvents ?? [],
      snap.data.proposals,
      snap.data.actions,
      snap.data.documents,
      snap.data.progressStatements ?? [],
      snap.data.people,
      snap.data.formSubmissions,
    ];
    let hasSample = false;
    let hasReal = false;
    for (const list of groups) {
      for (const item of list) {
        if (isSampleRecordLike(item as unknown as Record<string, unknown>)) {
          hasSample = true;
        } else {
          hasReal = true;
        }
      }
    }
    return hasSample && !hasReal;
  });
  if (sampleSnapshotsToDelete.length > 0) {
    const snapTx = db.transaction('snapshots', 'readwrite');
    for (const snap of sampleSnapshotsToDelete) {
      await snapTx.store.delete(snap.id);
    }
    await snapTx.done;
  }
}

export async function initializeDatabase(): Promise<AppSettings> {
  const db = await getDB();
  let settings = await db.get('settings', 'app-settings');
  if (!settings) {
    settings = createDefaultSettings();
    await db.put('settings', settings);
  } else if (!settings.appearance || !settings.statementDefaults) {
    settings = {
      ...settings,
      appVersion: settings.appVersion || '1.4.2',
      appearance: settings.appearance ?? { ...DEFAULT_APPEARANCE },
      statementDefaults: settings.statementDefaults ?? { ...DEFAULT_STATEMENT_SIGNATORIES },
    };
    await db.put('settings', settings);
  }

  // Ensure the two distinct reference organizational forms exist and stay upgraded (Section 12)
  const existingTemplates = await db.getAll('formTemplates');
  const existingById = new Map(existingTemplates.map((t) => [t.id, t]));
  const refs = createReferenceFormTemplates(settings.deviceId);
  for (const ref of refs) {
    const existing = existingById.get(ref.id);
    if (!existing) {
      await db.put('formTemplates', ref);
    } else if (
      existing.isReferenceForm &&
      ((existing.version ?? 1) < ref.version ||
        (ref.specialEditorKind && existing.specialEditorKind !== ref.specialEditorKind))
    ) {
      await db.put('formTemplates', ref);
    }
  }

  // Clean up any legacy sample initialization activity logs so «آخرین تغییرات» contains ONLY real user events
  const allActivities = await db.getAll('activities');
  for (const log of allActivities) {
    if (log.entityId === 'sample_init' || log.entityId === 'sample_clear') {
      await db.delete('activities', log.id);
    }
  }

  // Scrub any leftover sample records from older installs/updates without ever touching real user data
  await purgeResidualSampleDataOnStartup(db);

  if (!settings.sampleDataInitialized) {
    settings = {
      ...settings,
      sampleDataInitialized: true,
      updatedAt: new Date().toISOString(),
    };
    await db.put('settings', settings);
  }

  return settings;
}

export async function seedSampleRecords(_deviceId: string): Promise<void> {
  const db = await getDB();
  createSampleDataset(_deviceId);
  const curSettings = await db.get('settings', 'app-settings');
  if (curSettings && !curSettings.sampleDataInitialized) {
    await db.put('settings', {
      ...curSettings,
      sampleDataInitialized: true,
      updatedAt: new Date().toISOString(),
    });
  }
}

export interface SampleCleanupInspection {
  counts: {
    projects: number;
    budgets: number;
    payments: number;
    proposals: number;
    actions: number;
    documents: number;
    progressStatements?: number;
    people: number;
    formSubmissions: number;
    attachments: number;
    projectImages: number;
  };
  totalRecords: number;
  sampleAttachmentIds: string[];
  sampleAttachmentNames: string[];
  sampleProjectImageIds: string[];
  sampleProjectImageNames: string[];
  preservedCounts: {
    realProjects: number;
    referenceFormTemplates: number;
    golzarImages: number;
  };
}

export interface FullWipeInspection {
  counts: {
    projects: number;
    budgets: number;
    payments: number;
    proposals: number;
    actions: number;
    documents: number;
    progressStatements?: number;
    attachments: number;
    people: number;
    formSubmissions: number;
    projectImages: number;
    activities: number;
  };
  totalRecords: number;
  referenceFormTemplatesCount: number;
}

export async function inspectSampleDataCleanup(): Promise<SampleCleanupInspection> {
  const db = await getDB();
  const [
    projects,
    budgets,
    payments,
    proposals,
    actions,
    documents,
    progressStatements,
    people,
    formSubmissions,
    attachments,
    projectImages,
    formTemplates,
    golzarImages,
  ] = await Promise.all([
    db.getAll('projects'),
    db.getAll('budgets'),
    db.getAll('payments'),
    db.getAll('proposals'),
    db.getAll('actions'),
    db.getAll('documents'),
    db.getAll('progressStatements'),
    db.getAll('people'),
    db.getAll('formSubmissions'),
    db.getAll('attachments'),
    db.getAll('projectImages'),
    db.getAll('formTemplates'),
    db.getAll('golzarImages'),
  ]);

  const sampleProjects = projects.filter((p) =>
    isSampleRecordLike(p as unknown as Record<string, unknown>)
  );
  const sampleProjectIds = new Set(sampleProjects.map((p) => p.id));
  const sampleBudgets = budgets.filter(
    (b) =>
      isSampleRecordLike(b as unknown as Record<string, unknown>) ||
      sampleProjectIds.has(b.projectId)
  );
  const samplePayments = payments.filter(
    (p) =>
      isSampleRecordLike(p as unknown as Record<string, unknown>) ||
      sampleProjectIds.has(p.projectId)
  );
  const sampleProposals = proposals.filter((p) =>
    isSampleRecordLike(p as unknown as Record<string, unknown>)
  );
  const sampleActions = actions.filter(
    (a) =>
      isSampleRecordLike(a as unknown as Record<string, unknown>) ||
      (a.projectId ? sampleProjectIds.has(a.projectId) : false)
  );
  const sampleActionIds = new Set(sampleActions.map((a) => a.id));
  const sampleDocuments = documents.filter(
    (d) =>
      isSampleRecordLike(d as unknown as Record<string, unknown>) ||
      (d.projectId ? sampleProjectIds.has(d.projectId) : false)
  );
  const sampleDocIds = new Set(sampleDocuments.map((d) => d.id));
  const sampleStatements = progressStatements.filter(
    (st) =>
      isSampleRecordLike(st as unknown as Record<string, unknown>) ||
      sampleProjectIds.has(st.projectId)
  );
  const samplePeople = people.filter((p) =>
    isSampleRecordLike(p as unknown as Record<string, unknown>)
  );
  const sampleFormSubs = formSubmissions.filter((s) =>
    isSampleRecordLike(s as unknown as Record<string, unknown>)
  );

  const linkedAttachments = attachments.filter(
    (att) =>
      (att.projectId && sampleProjectIds.has(att.projectId)) ||
      (att.documentId && sampleDocIds.has(att.documentId)) ||
      (att.actionId && sampleActionIds.has(att.actionId))
  );
  const linkedProjectImages = projectImages.filter((img) => sampleProjectIds.has(img.projectId));

  const counts = {
    projects: sampleProjects.length,
    budgets: sampleBudgets.length,
    payments: samplePayments.length,
    proposals: sampleProposals.length,
    actions: sampleActions.length,
    documents: sampleDocuments.length,
    progressStatements: sampleStatements.length,
    people: samplePeople.length,
    formSubmissions: sampleFormSubs.length,
    attachments: linkedAttachments.length,
    projectImages: linkedProjectImages.length,
  };

  const totalRecords =
    counts.projects +
    counts.budgets +
    counts.payments +
    counts.proposals +
    counts.actions +
    counts.documents +
    counts.progressStatements +
    counts.people +
    counts.formSubmissions +
    counts.attachments +
    counts.projectImages;

  return {
    counts,
    totalRecords,
    sampleAttachmentIds: linkedAttachments.map((a) => a.id),
    sampleAttachmentNames: linkedAttachments.map((a) => a.fileName),
    sampleProjectImageIds: linkedProjectImages.map((i) => i.id),
    sampleProjectImageNames: linkedProjectImages.map((i) => i.fileName),
    preservedCounts: {
      realProjects: projects.length - sampleProjects.length,
      referenceFormTemplates: formTemplates.filter((t) => t.isReferenceForm).length,
      golzarImages: golzarImages.length,
    },
  };
}

export async function clearSampleRecordsSafe(
  deviceId: string,
  options: { includeLinkedAttachments?: boolean } = {}
): Promise<{ removed: number; removedAttachments: number; snapshotId: string }> {
  const includeLinkedAttachments = options.includeLinkedAttachments !== false;
  const inspection = await inspectSampleDataCleanup();
  const snap = await createRollbackSnapshot('نقطه بازگشت خودکار پیش از پاکسازی اطلاعات آزمایشی');

  const db = await getDB();
  const sampleProjects = (await db.getAll('projects')).filter((p) =>
    isSampleRecordLike(p as unknown as Record<string, unknown>)
  );
  const sampleProjectIds = new Set(sampleProjects.map((p) => p.id));

  let removed = 0;

  const deleteByPredicate = async (
    storeName: SyncEntityStore,
    predicate: (rec: Record<string, unknown>) => boolean
  ) => {
    const all = await db.getAll(storeName);
    const tx = db.transaction(storeName, 'readwrite');
    for (const rec of all) {
      if (predicate(rec as unknown as Record<string, unknown>)) {
        await tx.store.delete(rec.id);
        removed++;
      }
    }
    await tx.done;
  };

  await deleteByPredicate('projects', isSampleRecordLike);
  await deleteByPredicate(
    'budgets',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await deleteByPredicate(
    'payments',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await deleteByPredicate(
    'financialEvents',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await deleteByPredicate('proposals', isSampleRecordLike);
  await deleteByPredicate(
    'actions',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await deleteByPredicate(
    'documents',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await deleteByPredicate(
    'progressStatements',
    (r) => isSampleRecordLike(r) || (typeof r.projectId === 'string' && sampleProjectIds.has(r.projectId))
  );
  await deleteByPredicate('people', isSampleRecordLike);
  await deleteByPredicate('formSubmissions', isSampleRecordLike);

  let removedAttachments = 0;
  if (includeLinkedAttachments && inspection.sampleAttachmentIds.length > 0) {
    const tx = db.transaction('attachments', 'readwrite');
    for (const id of inspection.sampleAttachmentIds) {
      await tx.store.delete(id);
      removedAttachments++;
    }
    await tx.done;
  }

  if (includeLinkedAttachments && inspection.sampleProjectImageIds.length > 0) {
    const tx = db.transaction('projectImages', 'readwrite');
    for (const id of inspection.sampleProjectImageIds) {
      await tx.store.delete(id);
      removedAttachments++;
    }
    await tx.done;
  }

  // Ensure sample data is marked initialized so it never re-seeds automatically on next launch
  const curSettings = await db.get('settings', 'app-settings');
  if (curSettings) {
    await db.put('settings', {
      ...curSettings,
      sampleDataInitialized: true,
      updatedAt: new Date().toISOString(),
    });
  }

  await addActivity({
    entityType: 'backup',
    entityId: 'sample_clear',
    action: 'حذف',
    summary: `پاکسازی ${removed} رکورد آزمایشی و ${removedAttachments} پیوست/تصویر مرتبط (با حفظ تنظیمات و فرم‌های مرجع)`,
    deviceId,
  });

  return { removed, removedAttachments, snapshotId: snap.id };
}

export async function clearSampleRecords(deviceId: string): Promise<number> {
  const res = await clearSampleRecordsSafe(deviceId, { includeLinkedAttachments: true });
  return res.removed + res.removedAttachments;
}

export async function inspectFullDataWipe(): Promise<FullWipeInspection> {
  const db = await getDB();
  const [
    projects,
    budgets,
    payments,
    financialEvents,
    proposals,
    actions,
    documents,
    progressStatements,
    attachments,
    people,
    formSubmissions,
    projectImages,
    activities,
    formTemplates,
  ] = await Promise.all([
    db.getAll('projects'),
    db.getAll('budgets'),
    db.getAll('payments'),
    db.getAll('financialEvents'),
    db.getAll('proposals'),
    db.getAll('actions'),
    db.getAll('documents'),
    db.getAll('progressStatements'),
    db.getAll('attachments'),
    db.getAll('people'),
    db.getAll('formSubmissions'),
    db.getAll('projectImages'),
    db.getAll('activities'),
    db.getAll('formTemplates'),
  ]);

  const counts = {
    projects: projects.length,
    budgets: budgets.length,
    payments: payments.length + financialEvents.length,
    proposals: proposals.length,
    actions: actions.length,
    documents: documents.length,
    progressStatements: progressStatements.length,
    attachments: attachments.length,
    people: people.length,
    formSubmissions: formSubmissions.length,
    projectImages: projectImages.length,
    activities: activities.length,
  };

  const totalRecords = Object.values(counts).reduce((s, n) => s + n, 0);

  return {
    counts,
    totalRecords,
    referenceFormTemplatesCount: formTemplates.filter((t) => t.isReferenceForm).length,
  };
}

export async function wipeAllUserDataSafe(
  deviceId: string,
  options: { preserveReferenceTemplates?: boolean } = {}
): Promise<{ removedTotal: number; snapshotId: string }> {
  const preserveReferenceTemplates = options.preserveReferenceTemplates !== false;
  const before = await inspectFullDataWipe();
  const snap = await createRollbackSnapshot('نقطه بازگشت خودکار پیش از پاکسازی کامل اطلاعات');

  const db = await getDB();
  const storesToClear: Array<StoreNames<DaftarFaniDB>> = [
    'projects',
    'budgets',
    'payments',
    'financialEvents',
    'proposals',
    'actions',
    'documents',
    'progressStatements',
    'attachments',
    'people',
    'formSubmissions',
    'projectImages',
    'activities',
  ];

  const tx = db.transaction(storesToClear, 'readwrite');
  for (const s of storesToClear) {
    await tx.objectStore(s).clear();
  }
  await tx.done;

  if (!preserveReferenceTemplates) {
    const allTemplates = await db.getAll('formTemplates');
    const tTx = db.transaction('formTemplates', 'readwrite');
    for (const t of allTemplates) {
      if (!t.isReferenceForm) {
        await tTx.store.delete(t.id);
      }
    }
    await tTx.done;
  }

  // Keep settings, auth config, appearance, letterhead, and mark sampleDataInitialized = true so app starts completely clean
  const curSettings = await db.get('settings', 'app-settings');
  if (curSettings) {
    await db.put('settings', {
      ...curSettings,
      sampleDataInitialized: true,
      updatedAt: new Date().toISOString(),
    });
  }

  await addActivity({
    entityType: 'backup',
    entityId: 'full_wipe',
    action: 'حذف',
    summary: `پاکسازی کامل ${before.totalRecords} رکورد عملیاتی (تنظیمات و قالب‌های مرجع حفظ شدند)`,
    deviceId,
  });

  return { removedTotal: before.totalRecords, snapshotId: snap.id };
}

export async function addActivity(
  entry: Omit<ActivityLog, 'id' | 'timestamp'>
): Promise<ActivityLog> {
  const db = await getDB();
  const log: ActivityLog = {
    id: generateId('log'),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  await db.put('activities', log);
  return log;
}

export async function loadAllData() {
  const db = await getDB();
  const [
    projects,
    budgets,
    payments,
    financialEvents,
    proposals,
    actions,
    documents,
    progressStatements,
    attachments,
    people,
    formTemplates,
    formSubmissions,
    golzarImages,
    projectImages,
    activities,
    settings,
    snapshots,
  ] = await Promise.all([
    db.getAll('projects'),
    db.getAll('budgets'),
    db.getAll('payments'),
    db.getAll('financialEvents'),
    db.getAll('proposals'),
    db.getAll('actions'),
    db.getAll('documents'),
    db.getAll('progressStatements'),
    db.getAll('attachments'),
    db.getAll('people'),
    db.getAll('formTemplates'),
    db.getAll('formSubmissions'),
    db.getAll('golzarImages'),
    db.getAll('projectImages'),
    db.getAll('activities'),
    db.get('settings', 'app-settings'),
    db.getAll('snapshots'),
  ]);

  activities.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  golzarImages.sort((a, b) => a.order - b.order);

  return {
    projects,
    budgets,
    payments,
    financialEvents,
    proposals,
    actions,
    documents,
    progressStatements,
    attachments,
    people,
    formTemplates,
    formSubmissions,
    golzarImages,
    projectImages,
    activities: activities.slice(0, 150),
    settings: settings ?? createDefaultSettings(),
    snapshots,
  };
}

export async function putEntity<K extends StoreNames<DaftarFaniDB>>(
  store: K,
  value: DaftarFaniDB[K]['value']
): Promise<boolean> {
  const db = await getDB();
  await db.put(store, value);
  const key = (value as { id: string }).id;
  const verified = await db.get(store, key);
  return Boolean(verified);
}

/**
 * Storage-layer guard preventing accidental duplicate statementNumber per project
 * unless duplicateOverrideConfirmed && duplicateOverrideReason are explicitly provided.
 */
export async function saveProgressStatementWithGuard(
  statement: ProgressStatement
): Promise<boolean> {
  const db = await getDB();
  const existingAll = await db.getAll('progressStatements');
  validateStatementDuplicateGuard(existingAll, statement);
  await db.put('progressStatements', statement);
  const verified = await db.get('progressStatements', statement.id);
  return Boolean(verified);
}

export async function deleteEntity<K extends StoreNames<DaftarFaniDB>>(
  store: K,
  id: string
): Promise<boolean> {
  const db = await getDB();
  await db.delete(store, id);
  const check = await db.get(store, id);
  return !check;
}

export async function createRollbackSnapshot(reason: string): Promise<RollbackSnapshot> {
  const db = await getDB();
  const [
    projects,
    budgets,
    payments,
    financialEvents,
    proposals,
    actions,
    documents,
    progressStatements,
    people,
    formTemplates,
    formSubmissions,
    attachments,
    golzarImages,
    projectImages,
  ] = await Promise.all([
    db.getAll('projects'),
    db.getAll('budgets'),
    db.getAll('payments'),
    db.getAll('financialEvents'),
    db.getAll('proposals'),
    db.getAll('actions'),
    db.getAll('documents'),
    db.getAll('progressStatements'),
    db.getAll('people'),
    db.getAll('formTemplates'),
    db.getAll('formSubmissions'),
    db.getAll('attachments'),
    db.getAll('golzarImages'),
    db.getAll('projectImages'),
  ]);

  const snapshot: RollbackSnapshot = {
    id: generateId('snap'),
    createdAt: new Date().toISOString(),
    reason,
    data: {
      projects,
      budgets,
      payments,
      financialEvents,
      proposals,
      actions,
      documents,
      progressStatements,
      people,
      formTemplates,
      formSubmissions,
      attachments,
      golzarImages,
      projectImages,
    },
  };

  await db.put('snapshots', snapshot);

  const allSnaps = await db.getAll('snapshots');
  allSnaps.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const old of allSnaps.slice(5)) {
    await db.delete('snapshots', old.id);
  }

  return snapshot;
}

export async function restoreFromSnapshot(snapshotId: string, deviceId: string): Promise<boolean> {
  const db = await getDB();
  const snap = await db.get('snapshots', snapshotId);
  if (!snap) return false;

  const stores: Array<keyof RollbackSnapshot['data']> = [
    'projects',
    'budgets',
    'payments',
    'financialEvents',
    'proposals',
    'actions',
    'documents',
    'progressStatements',
    'people',
    'formTemplates',
    'formSubmissions',
    'attachments',
    'golzarImages',
    'projectImages',
  ];

  const tx = db.transaction(stores, 'readwrite');
  for (const storeName of stores) {
    const store = tx.objectStore(storeName);
    await store.clear();
    const items = snap.data[storeName] ?? [];
    for (const item of items) {
      await store.put(item as never);
    }
  }
  await tx.done;

  await addActivity({
    entityType: 'backup',
    entityId: snapshotId,
    action: 'بازیابی',
    summary: `بازگشت به وضعیت قبلی (${snap.reason})`,
    deviceId,
  });

  return true;
}

export async function replaceAllDataFromBackup(
  payload: RollbackSnapshot['data'],
  deviceId: string,
  reason = 'پیش از بازیابی نسخه پشتیبان'
): Promise<RollbackSnapshot> {
  const preSnap = await createRollbackSnapshot(reason);

  const db = await getDB();
  const stores: Array<keyof RollbackSnapshot['data']> = [
    'projects',
    'budgets',
    'payments',
    'financialEvents',
    'proposals',
    'actions',
    'documents',
    'progressStatements',
    'people',
    'formTemplates',
    'formSubmissions',
    'attachments',
    'golzarImages',
    'projectImages',
  ];

  const tx = db.transaction(stores, 'readwrite');
  for (const storeName of stores) {
    const store = tx.objectStore(storeName);
    await store.clear();
    const items = payload[storeName] ?? [];
    for (const item of items) {
      await store.put(item as never);
    }
  }
  await tx.done;

  await addActivity({
    entityType: 'backup',
    entityId: preSnap.id,
    action: 'بازیابی',
    summary: 'بازیابی نسخه پشتیبان کامل انجام شد',
    deviceId,
  });

  return preSnap;
}
