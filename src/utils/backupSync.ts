import JSZip from 'jszip';
import {
  AttachmentRecord,
  GolzarImageRecord,
  ProjectImageRecord,
  SyncConflict,
  SyncEntityStore,
  SyncPackage,
} from '../types';
import { getDB, replaceAllDataFromBackup, RollbackSnapshot } from '../db/database';
import {
  computeRecordFingerprint,
  convertDatesToJalaliDeep,
  generateId,
  normalizeDatesFromJalaliDeep,
  todayJalaliFileStamp,
} from './format';
import { saveBinaryFile, SaveFileOutcome, syncAttachmentToDesktopDisk } from './platformBridge';
import {
  exportAllCostControlLedgers,
  importAllCostControlLedgers,
  importAllProjectRelations,
  loadAllProjectRelations,
} from '../modules/project-cost-control/storage';
import type {
  ProjectCostControlLedger,
  ProjectRelation,
} from '../modules/project-cost-control/types';

const SYNC_STORES: SyncEntityStore[] = [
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
];

const SAMPLE_SYNC_ID_PATTERN =
  /^(?:smp_proj_|bud_smp_proj_|pay_smp_|prop_smp_|act_smp_|per_smp_|doc_smp_|sub_smp_)/;

export function isLegacyOrSampleRecord(rec: Record<string, unknown>): boolean {
  return (
    Boolean(rec.isSample) ||
    (typeof rec.id === 'string' && SAMPLE_SYNC_ID_PATTERN.test(rec.id))
  );
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

export async function buildFullZipBackupBlob(
  deviceId: string,
  deviceName: string
): Promise<{ blob: Blob; filename: string }> {
  const db = await getDB();
  const zip = new JSZip();

  const dataPayload: Record<string, unknown> = {};
  for (const store of SYNC_STORES) {
    dataPayload[store] = await db.getAll(store);
  }
  const golzarImages = await db.getAll('golzarImages');
  const projectImages = await db.getAll('projectImages');
  const settings = await db.get('settings', 'app-settings');
  const costControlLedgers = await exportAllCostControlLedgers();
  const projectRelations = await loadAllProjectRelations();

  const attachments = await db.getAll('attachments');
  const attachmentsManifest = [];
  const filesFolder = zip.folder('attachments');

  for (const att of attachments) {
    const safeName = `${att.id}_${att.fileName.replace(/[/\\]/g, '_')}`;
    filesFolder?.file(safeName, att.data);
    attachmentsManifest.push({
      id: att.id,
      fileName: att.fileName,
      zipEntry: safeName,
      mimeType: att.mimeType,
      size: att.size,
      projectId: att.projectId,
      documentId: att.documentId,
      actionId: att.actionId,
      statementId: att.statementId,
      paymentId: att.paymentId,
      amendmentId: att.amendmentId,
      documentType: att.documentType,
      documentNumber: att.documentNumber,
      documentDate: att.documentDate,
      senderOrIssuer: att.senderOrIssuer,
      notes: att.notes,
      receivedDate: att.receivedDate,
      reviewStatus: att.reviewStatus,
      createdAt: att.createdAt,
      updatedAt: att.updatedAt,
      updatedByDevice: att.updatedByDevice,
    });
  }

  const manifest = convertDatesToJalaliDeep({
    schemaVersion: 3,
    backupType: 'daftar-fani-full-backup',
    exportedAt: new Date().toISOString(),
    sourceDeviceId: deviceId,
    sourceDeviceName: deviceName,
    data: {
      ...dataPayload,
      golzarImages,
      projectImages,
      costControlLedgers,
      projectRelations,
    },
    officialLogoDataUrl: settings?.officialLogoDataUrl,
    attachments: attachmentsManifest,
  });

  zip.file('backup-data.json', JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({ type: 'blob' });
  const filename = `daftar-fani-backup-${todayJalaliFileStamp()}.zip`;
  return { blob, filename };
}

export async function createFullZipBackup(
  deviceId: string,
  deviceName: string
): Promise<SaveFileOutcome> {
  const { blob, filename } = await buildFullZipBackupBlob(deviceId, deviceName);
  return saveBinaryFile(blob, filename, 'backups', 'application/zip');
}

export async function restoreFullZipBackup(
  file: File,
  deviceId: string
): Promise<{ snapshot: RollbackSnapshot; restoredCounts: Record<string, number> }> {
  const zip = await JSZip.loadAsync(file);
  const jsonStr = await zip.file('backup-data.json')?.async('string');
  if (!jsonStr) {
    throw new Error('فایل پشتیبان معتبر نیست (backup-data.json یافت نشد).');
  }
  const rawParsed = JSON.parse(jsonStr);
  if (rawParsed.backupType !== 'daftar-fani-full-backup' || !rawParsed.data) {
    throw new Error('ساختار فایل پشتیبان با نرم‌افزار دفتر فنی همخوانی ندارد.');
  }
  const parsed = normalizeDatesFromJalaliDeep(rawParsed);

  const restoredAttachments: AttachmentRecord[] = [];
  for (const meta of parsed.attachments ?? []) {
    const entry = zip.file(`attachments/${meta.zipEntry}`);
    if (entry) {
      const arrayBuf = await entry.async('arraybuffer');
      restoredAttachments.push({
        id: meta.id,
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        size: meta.size,
        data: new Blob([arrayBuf], { type: meta.mimeType }),
        projectId: meta.projectId,
        documentId: meta.documentId,
        actionId: meta.actionId,
        statementId: meta.statementId,
        paymentId: meta.paymentId,
        amendmentId: meta.amendmentId,
        documentType: meta.documentType,
        documentNumber: meta.documentNumber,
        documentDate: meta.documentDate,
        senderOrIssuer: meta.senderOrIssuer,
        notes: meta.notes,
        receivedDate: meta.receivedDate,
        reviewStatus: meta.reviewStatus,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
        updatedByDevice: meta.updatedByDevice,
      });
    }
  }

  const restoreData: RollbackSnapshot['data'] = {
    projects: parsed.data.projects ?? [],
    budgets: parsed.data.budgets ?? [],
    payments: parsed.data.payments ?? [],
    financialEvents: parsed.data.financialEvents ?? [],
    proposals: parsed.data.proposals ?? [],
    actions: parsed.data.actions ?? [],
    documents: parsed.data.documents ?? [],
    progressStatements: parsed.data.progressStatements ?? [],
    people: parsed.data.people ?? [],
    formTemplates: parsed.data.formTemplates ?? [],
    formSubmissions: parsed.data.formSubmissions ?? [],
    attachments: restoredAttachments,
    golzarImages: parsed.data.golzarImages ?? [],
    projectImages: parsed.data.projectImages ?? [],
  };

  const snapshot = await replaceAllDataFromBackup(
    restoreData,
    deviceId,
    `نسخه خودکار پیش از بازیابی ${file.name}`
  );

  // Restore isolated per-project Cost Control ledgers cleanly (backwards-compatible if absent)
  const restoredCostControlCount = Array.isArray(parsed.data.costControlLedgers)
    ? await importAllCostControlLedgers(
        parsed.data.costControlLedgers as ProjectCostControlLedger[],
        'replace'
      )
    : 0;
  const restoredProjectRelationsCount = Array.isArray(parsed.data.projectRelations)
    ? await importAllProjectRelations(
        parsed.data.projectRelations as ProjectRelation[],
        'replace'
      )
    : 0;

  // Mirror restored attachments physically into D:\Daftar-Fani-Golzar\Attachments\ on Windows Desktop
  for (const att of restoredAttachments) {
    await syncAttachmentToDesktopDisk(att.id, att.fileName, att.data);
  }

  if (parsed.officialLogoDataUrl) {
    const db = await getDB();
    const cur = await db.get('settings', 'app-settings');
    if (cur) {
      await db.put('settings', {
        ...cur,
        officialLogoDataUrl: parsed.officialLogoDataUrl,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return {
    snapshot,
    restoredCounts: {
      projects: restoreData.projects.length,
      documents: restoreData.documents.length,
      actions: restoreData.actions.length,
      attachments: restoreData.attachments.length,
      images: (restoreData.golzarImages?.length ?? 0) + (restoreData.projectImages?.length ?? 0),
      costControlLedgers: restoredCostControlCount,
      projectRelations: restoredProjectRelationsCount,
    },
  };
}

// Equal-Peer JSON Sync Package (Strictly JSON file transfer via Eitaa or USB)
export async function buildSyncPackage(
  deviceId: string,
  deviceName: string,
  includeAttachments = true,
  includeMedia = true
): Promise<SyncPackage> {
  const db = await getDB();
  const records = {} as Record<SyncEntityStore, Record<string, unknown>[]>;
  const sampleProjectIds = new Set<string>();
  const sampleDocumentIds = new Set<string>();
  const sampleActionIds = new Set<string>();

  for (const store of SYNC_STORES) {
    const rawList = (await db.getAll(store)) as unknown as Record<string, unknown>[];
    const filtered = rawList.filter((rec) => {
      const flaggedSample =
        isLegacyOrSampleRecord(rec) ||
        (typeof rec.projectId === 'string' && sampleProjectIds.has(rec.projectId));
      if (flaggedSample && typeof rec.id === 'string') {
        if (store === 'projects') sampleProjectIds.add(rec.id);
        if (store === 'documents') sampleDocumentIds.add(rec.id);
        if (store === 'actions') sampleActionIds.add(rec.id);
      }
      return !flaggedSample;
    });
    records[store] = filtered;
  }

  const golzarImages = includeMedia ? await db.getAll('golzarImages') : [];
  const projectImages = includeMedia
    ? (await db.getAll('projectImages')).filter((p) => !sampleProjectIds.has(p.projectId))
    : [];
  const settings = await db.get('settings', 'app-settings');

  const attachments = await db.getAll('attachments');
  const attachmentsMeta = [];
  for (const att of attachments) {
    if (
      (att.projectId && sampleProjectIds.has(att.projectId)) ||
      (att.documentId && sampleDocumentIds.has(att.documentId)) ||
      (att.actionId && sampleActionIds.has(att.actionId))
    ) {
      continue;
    }
    attachmentsMeta.push({
      id: att.id,
      fileName: att.fileName,
      mimeType: att.mimeType,
      size: att.size,
      projectId: att.projectId,
      documentId: att.documentId,
      actionId: att.actionId,
      statementId: att.statementId,
      paymentId: att.paymentId,
      amendmentId: att.amendmentId,
      documentType: att.documentType,
      documentNumber: att.documentNumber,
      documentDate: att.documentDate,
      senderOrIssuer: att.senderOrIssuer,
      notes: att.notes,
      receivedDate: att.receivedDate,
      reviewStatus: att.reviewStatus,
      createdAt: att.createdAt,
      updatedAt: att.updatedAt,
      updatedByDevice: att.updatedByDevice,
      base64Data: includeAttachments ? await blobToBase64(att.data) : undefined,
    });
  }

  const allCostControlLedgers = await exportAllCostControlLedgers();
  const costControlLedgers = allCostControlLedgers.filter(
    (l) => !sampleProjectIds.has(l.projectId)
  );
  const allProjectRelations = await loadAllProjectRelations();
  const projectRelations = allProjectRelations.filter(
    (r) => !sampleProjectIds.has(r.sourceProjectId) && !sampleProjectIds.has(r.targetProjectId)
  );

  return convertDatesToJalaliDeep({
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    sourceDeviceId: deviceId,
    sourceDeviceName: deviceName,
    records,
    golzarImages,
    projectImages,
    costControlLedgers,
    projectRelations,
    officialLogoDataUrl: includeMedia ? settings?.officialLogoDataUrl : undefined,
    attachmentsMeta,
  } as SyncPackage & {
    costControlLedgers?: ProjectCostControlLedger[];
    projectRelations?: ProjectRelation[];
  });
}

export interface SyncAnalysisResult {
  schemaVersion: number;
  sourceDeviceName: string;
  sourceDeviceId: string;
  newRecords: Array<{ store: SyncEntityStore; record: Record<string, unknown> }>;
  identicalCount: number;
  ignoredSampleCount: number;
  conflicts: SyncConflict[];
  newAttachments: AttachmentRecord[];
  newGolzarImages: GolzarImageRecord[];
  newProjectImages: ProjectImageRecord[];
  incomingCostControlLedgers?: ProjectCostControlLedger[];
  incomingProjectRelations?: ProjectRelation[];
  incomingLogoDataUrl?: string;
}

function getRecordDisplayLabel(store: SyncEntityStore, rec: Record<string, unknown>): string {
  if (store === 'progressStatements' && rec.statementNumber) {
    return `صورت‌وضعیت شماره ${String(rec.statementNumber)} — ${String(rec.projectTitle || rec.projectCode || '')}`.trim();
  }
  return String(
    rec.title ||
      rec.subject ||
      rec.fullName ||
      rec.templateTitle ||
      rec.voucherNumber ||
      rec.code ||
      rec.id ||
      store
  );
}

// Strict Pre-Check & Conflict Detection: NEVER writes or deletes silently!
export async function analyzeIncomingSyncPackage(rawPkg: SyncPackage): Promise<SyncAnalysisResult> {
  if (!rawPkg || !rawPkg.records) {
    throw new Error('بسته JSON معتبر نیست.');
  }
  const pkg = normalizeDatesFromJalaliDeep(rawPkg);

  const db = await getDB();
  const newRecords: Array<{ store: SyncEntityStore; record: Record<string, unknown> }> = [];
  const conflicts: SyncConflict[] = [];
  let identicalCount = 0;
  let ignoredSampleCount = 0;
  const skippedSampleProjectIds = new Set<string>();
  const skippedSampleDocumentIds = new Set<string>();
  const skippedSampleActionIds = new Set<string>();

  for (const store of SYNC_STORES) {
    const localList = (await db.getAll(store)) as unknown as Record<string, unknown>[];
    const localMap = new Map(localList.map((r) => [String(r.id), r]));
    const remoteList = pkg.records[store] ?? [];

    for (const remoteRec of remoteList) {
      const isIncomingSample =
        isLegacyOrSampleRecord(remoteRec) ||
        (typeof remoteRec.projectId === 'string' && skippedSampleProjectIds.has(remoteRec.projectId));
      if (isIncomingSample) {
        ignoredSampleCount++;
        if (typeof remoteRec.id === 'string') {
          if (store === 'projects') skippedSampleProjectIds.add(remoteRec.id);
          if (store === 'documents') skippedSampleDocumentIds.add(remoteRec.id);
          if (store === 'actions') skippedSampleActionIds.add(remoteRec.id);
        }
        continue;
      }

      const id = String(remoteRec.id);
      const localRec = localMap.get(id);

      if (!localRec) {
        newRecords.push({ store, record: remoteRec });
      } else {
        const localFp = computeRecordFingerprint(localRec);
        const remoteFp = computeRecordFingerprint(remoteRec);
        if (localFp === remoteFp) {
          identicalCount++;
        } else {
          conflicts.push({
            id: generateId('conf'),
            store,
            recordId: id,
            recordLabel: getRecordDisplayLabel(store, localRec),
            localRecord: localRec,
            remoteRecord: remoteRec,
            localUpdatedAt: String(localRec.updatedAt || ''),
            remoteUpdatedAt: String(remoteRec.updatedAt || ''),
            remoteDeviceName: pkg.sourceDeviceName || 'دستگاه مقابل',
          });
        }
      }
    }
  }

  const localAttachments = await db.getAll('attachments');
  const localAttIds = new Set(localAttachments.map((a) => a.id));
  const newAttachments: AttachmentRecord[] = [];
  for (const attMeta of pkg.attachmentsMeta ?? []) {
    if (
      (attMeta.projectId && skippedSampleProjectIds.has(attMeta.projectId)) ||
      (attMeta.documentId && skippedSampleDocumentIds.has(attMeta.documentId)) ||
      (attMeta.actionId && skippedSampleActionIds.has(attMeta.actionId))
    ) {
      ignoredSampleCount++;
      continue;
    }
    if (!localAttIds.has(attMeta.id) && attMeta.base64Data) {
      newAttachments.push({
        id: attMeta.id,
        fileName: attMeta.fileName,
        mimeType: attMeta.mimeType,
        size: attMeta.size,
        data: base64ToBlob(attMeta.base64Data, attMeta.mimeType),
        projectId: attMeta.projectId,
        documentId: attMeta.documentId,
        actionId: attMeta.actionId,
        statementId: attMeta.statementId,
        paymentId: attMeta.paymentId,
        amendmentId: attMeta.amendmentId,
        documentType: attMeta.documentType,
        documentNumber: attMeta.documentNumber,
        documentDate: attMeta.documentDate,
        senderOrIssuer: attMeta.senderOrIssuer,
        notes: attMeta.notes,
        receivedDate: attMeta.receivedDate,
        reviewStatus: attMeta.reviewStatus as AttachmentRecord['reviewStatus'],
        createdAt: attMeta.createdAt,
        updatedAt: attMeta.updatedAt,
        updatedByDevice: attMeta.updatedByDevice,
      });
    }
  }

  const localGolzar = await db.getAll('golzarImages');
  const localGolzarIds = new Set(localGolzar.map((g) => g.id));
  const newGolzarImages = (pkg.golzarImages ?? []).filter((g) => !localGolzarIds.has(g.id));

  const localProjImgs = await db.getAll('projectImages');
  const localProjImgMap = new Map(localProjImgs.map((p) => [p.id, p]));
  const newProjectImages = (pkg.projectImages ?? []).filter((p) => {
    if (skippedSampleProjectIds.has(p.projectId)) {
      ignoredSampleCount++;
      return false;
    }
    const existing = localProjImgMap.get(p.id);
    return !existing || existing.updatedAt < p.updatedAt;
  });

  const rawCostControl = (
    pkg as SyncPackage & {
      costControlLedgers?: ProjectCostControlLedger[];
      projectRelations?: ProjectRelation[];
    }
  ).costControlLedgers;
  const incomingCostControlLedgers = Array.isArray(rawCostControl)
    ? rawCostControl.filter((l) => l && !skippedSampleProjectIds.has(l.projectId || l.id))
    : undefined;

  const rawRelations = (
    pkg as SyncPackage & { projectRelations?: ProjectRelation[] }
  ).projectRelations;
  const incomingProjectRelations = Array.isArray(rawRelations)
    ? rawRelations.filter(
        (r) =>
          r &&
          !skippedSampleProjectIds.has(r.sourceProjectId) &&
          !skippedSampleProjectIds.has(r.targetProjectId)
      )
    : undefined;

  return {
    schemaVersion: pkg.schemaVersion || 1,
    sourceDeviceName: pkg.sourceDeviceName || 'دستگاه مقابل',
    sourceDeviceId: pkg.sourceDeviceId || 'unknown',
    newRecords,
    identicalCount,
    ignoredSampleCount,
    conflicts,
    newAttachments,
    newGolzarImages,
    newProjectImages,
    incomingCostControlLedgers,
    incomingProjectRelations,
    incomingLogoDataUrl: pkg.officialLogoDataUrl,
  };
}

// Applies ONLY explicitly approved records, conflict decisions, and linked images
export async function applyApprovedSyncDecisions(
  analysis: SyncAnalysisResult,
  resolvedConflicts: SyncConflict[],
  importNewRecords: boolean,
  deviceId: string,
  importMedia = true
): Promise<{
  added: number;
  updated: number;
  duplicated: number;
  keptLocal: number;
  mediaAdded: number;
}> {
  const db = await getDB();
  let added = 0;
  let updated = 0;
  let duplicated = 0;
  let keptLocal = 0;
  let mediaAdded = 0;

  if (importNewRecords) {
    for (const item of analysis.newRecords) {
      await db.put(item.store, item.record as never);
      added++;
    }
    for (const att of analysis.newAttachments) {
      await db.put('attachments', att);
      await syncAttachmentToDesktopDisk(att.id, att.fileName, att.data);
    }
    if (
      analysis.incomingCostControlLedgers &&
      analysis.incomingCostControlLedgers.length > 0
    ) {
      await importAllCostControlLedgers(analysis.incomingCostControlLedgers, 'merge');
    }
    if (
      analysis.incomingProjectRelations &&
      analysis.incomingProjectRelations.length > 0
    ) {
      await importAllProjectRelations(analysis.incomingProjectRelations, 'merge');
    }
  }

  if (importMedia) {
    for (const gImg of analysis.newGolzarImages) {
      await db.put('golzarImages', gImg);
      mediaAdded++;
    }
    for (const pImg of analysis.newProjectImages) {
      // Strictly preserves projectId linkage!
      await db.put('projectImages', pImg);
      mediaAdded++;
    }
    if (analysis.incomingLogoDataUrl) {
      const curSettings = await db.get('settings', 'app-settings');
      if (curSettings && !curSettings.officialLogoDataUrl) {
        await db.put('settings', {
          ...curSettings,
          officialLogoDataUrl: analysis.incomingLogoDataUrl,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  for (const conf of resolvedConflicts) {
    if (conf.resolution === 'accept-remote') {
      await db.put(conf.store, conf.remoteRecord as never);
      updated++;
    } else if (conf.resolution === 'keep-both') {
      const cloned: Record<string, unknown> = {
        ...conf.remoteRecord,
        id: generateId('copy'),
        updatedAt: new Date().toISOString(),
        updatedByDevice: deviceId,
      };
      if (conf.store === 'progressStatements' && cloned.statementNumber) {
        cloned.statementNumber = `${String(cloned.statementNumber)} (نسخه همگام‌سازی)`;
      } else if (typeof cloned.title === 'string') {
        cloned.title = `${cloned.title} (نسخه دستگاه مقابل)`;
      } else if (typeof cloned.subject === 'string') {
        cloned.subject = `${cloned.subject} (نسخه دستگاه مقابل)`;
      }
      await db.put(conf.store, cloned as never);
      duplicated++;
    } else {
      keptLocal++;
    }
  }

  return { added, updated, duplicated, keptLocal, mediaAdded };
}
