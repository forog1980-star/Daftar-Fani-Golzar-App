import {
  ActionItem,
  AttachmentRecord,
  DocumentItem,
  FormSubmission,
  ProgressStatement,
} from '../../../../types';
import {
  CostControlItem,
  CostControlWorkOrder,
  ProjectGeneratedStatement,
  WorkOrderExecutionReport,
  WorkOrderReviewDossier,
} from '../../types';

export type RelationGroupKey =
  | 'work-orders'
  | 'directives'
  | 'execution-reports'
  | 'letters'
  | 'statements'
  | 'other';

export type RelationSourceKind =
  | 'work-order'
  | 'document'
  | 'execution-report'
  | 'action'
  | 'attachment'
  | 'progress-statement'
  | 'project-statement'
  | 'topic'
  | 'review-dossier'
  | 'form-submission';

export interface RelationGroupMeta {
  key: RelationGroupKey;
  label: string;
  order: number;
}

export const RELATION_GROUPS: readonly RelationGroupMeta[] = [
  { key: 'work-orders', label: 'الف) دستورکارها', order: 1 },
  { key: 'directives', label: 'ب) ابلاغیه‌ها', order: 2 },
  { key: 'execution-reports', label: 'ج) اعلام‌های کارکرد', order: 3 },
  { key: 'letters', label: 'د) نامه‌ها و مکاتبات', order: 4 },
  { key: 'statements', label: 'هـ) صورت‌وضعیت‌ها و پرونده‌های رسیدگی (فقط‌خواندنی)', order: 5 },
  { key: 'other', label: 'و) اقدامات، موضوعات و سایر اسناد مرتبط', order: 6 },
] as const;

export interface RelationCatalogEntry {
  /** Composite UI key: `${sourceKind}:${id}` */
  key: string;
  id: string;
  sourceKind: RelationSourceKind;
  group: RelationGroupKey;
  /** Human-readable record type label */
  typeLabel: string;
  /** Real number (letter/WO/report number) when available */
  number: string;
  /** Real ISO date when available */
  date: string;
  /** Full non-truncated title */
  title: string;
  /** Optional full description/summary for tooltip & expandable view */
  description: string;
  /** True when the entry is already linked to the current execution report */
  isSelected: boolean;
  /** Original attachment reference for live preview */
  attachmentRef?: AttachmentRecord;
  /** Original document reference */
  documentRef?: DocumentItem;
}

export interface ExecutionReportLinkSelection {
  linkedWorkOrderIds: string[];
  linkedDocumentIds: string[];
  linkedReportIds: string[];
  linkedActionIds: string[];
  linkedAttachmentIds: string[];
  linkedStatementIds: string[];
  linkedProjectStatementIds: string[];
  linkedTopicIds: string[];
  linkedReviewDossierIds: string[];
  linkedFormSubmissionIds: string[];
}

export function dedupeIds(ids: Array<string | undefined | null> | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids ?? []) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function normalizeExecutionReportLinks(
  input: Partial<ExecutionReportLinkSelection>,
  currentReportId?: string
): ExecutionReportLinkSelection {
  return {
    linkedWorkOrderIds: dedupeIds(input.linkedWorkOrderIds),
    linkedDocumentIds: dedupeIds(input.linkedDocumentIds),
    linkedReportIds: dedupeIds(input.linkedReportIds).filter(
      (id) => !currentReportId || id !== currentReportId
    ),
    linkedActionIds: dedupeIds(input.linkedActionIds),
    linkedAttachmentIds: dedupeIds(input.linkedAttachmentIds),
    linkedStatementIds: dedupeIds(input.linkedStatementIds),
    linkedProjectStatementIds: dedupeIds(input.linkedProjectStatementIds),
    linkedTopicIds: dedupeIds(input.linkedTopicIds),
    linkedReviewDossierIds: dedupeIds(input.linkedReviewDossierIds),
    linkedFormSubmissionIds: dedupeIds(input.linkedFormSubmissionIds),
  };
}

/**
 * Classifies a real DocumentItem into its relation group based strictly on
 * real metadata fields (`category`, `documentType`, `partyRole`, `subject`).
 */
export function classifyDocumentRelationGroup(doc: DocumentItem): RelationGroupKey {
  const cat = String(doc.category || '').trim();
  const subj = String(doc.subject || '').trim();
  if (cat === 'دستورکار') return 'work-orders';
  if (cat === 'قرارداد' || cat === 'ابلاغیه' || subj.includes('ابلاغیه') || subj.includes('ابلاغ')) {
    return 'directives';
  }
  if (
    cat === 'نامه وارده' ||
    cat === 'نامه صادره' ||
    cat === 'مکاتبه داخلی' ||
    cat === 'صورتجلسه'
  ) {
    return 'letters';
  }
  return 'other';
}

export function classifyAttachmentRelationGroup(att: AttachmentRecord): RelationGroupKey {
  const dtype = String(att.documentType || '').trim();
  if (dtype.includes('دستورکار')) return 'work-orders';
  if (dtype.includes('ابلاغ') || dtype.includes('قرارداد')) return 'directives';
  if (dtype.includes('اعلام کارکرد')) return 'execution-reports';
  if (dtype.includes('نامه') || dtype.includes('مکاتبه') || dtype.includes('صورتجلسه')) {
    return 'letters';
  }
  return 'other';
}

/**
 * Builds the real, deduplicated, strictly project-scoped grouped relation catalog.
 * ZERO fake/sample items, ZERO cross-project or global unlinked records are ever added.
 *
 * Explicitly EXCLUDED sources (kept out of daily execution-report reference picker):
 * - ledger.expenseDocuments (legacy archived direct expenses; read-only archive only)
 * - store.payments / store.financialEvents / store.proposals (financial ledger events, not work-order correspondence)
 * - store.golzarImages / unlinkedGlobalAttachments (global/unscoped — cross-project leakage risk)
 * - store.projectImages (media gallery; execution proof files belong in projectAttachments)
 */
export function buildGroupedRelationCatalog(params: {
  projectId: string;
  workOrders: CostControlWorkOrder[];
  executionReports: WorkOrderExecutionReport[];
  projectDocs: DocumentItem[];
  projectActions: ActionItem[];
  projectAttachments: AttachmentRecord[];
  projectStatements?: ProgressStatement[];
  ledgerProjectStatements?: ProjectGeneratedStatement[];
  ledgerTopics?: CostControlItem[];
  ledgerReviewDossiers?: WorkOrderReviewDossier[];
  projectFormSubmissions?: FormSubmission[];
  selection: ExecutionReportLinkSelection;
  excludeReportId?: string;
}): RelationCatalogEntry[] {
  const {
    projectId,
    workOrders,
    executionReports,
    projectDocs,
    projectActions,
    projectAttachments,
    projectStatements = [],
    ledgerProjectStatements = [],
    ledgerTopics = [],
    ledgerReviewDossiers = [],
    projectFormSubmissions = [],
    selection,
    excludeReportId,
  } = params;

  const entries: RelationCatalogEntry[] = [];
  const seenKeys = new Set<string>();
  const pushUnique = (entry: RelationCatalogEntry) => {
    if (!entry.id || seenKeys.has(entry.key)) return;
    seenKeys.add(entry.key);
    entries.push(entry);
  };

  // A) Work Orders (scoped strictly to projectId)
  const woSet = new Set(selection.linkedWorkOrderIds);
  for (const wo of workOrders ?? []) {
    if (!wo || !wo.id || wo.projectId !== projectId) continue;
    pushUnique({
      key: `work-order:${wo.id}`,
      id: wo.id,
      sourceKind: 'work-order',
      group: 'work-orders',
      typeLabel: 'دستورکار',
      number: wo.letterNumber || wo.internalNumber || '',
      date: wo.orderDate || wo.createdAt?.slice(0, 10) || '',
      title: wo.title || wo.occasion || wo.operationDescription || wo.letterNumber || wo.id,
      description: [wo.operationDescription, wo.executorName ? `پیمانکار: ${wo.executorName}` : '']
        .filter(Boolean)
        .join(' | '),
      isSelected: woSet.has(wo.id),
    });
  }

  // B/D/F) Real project documents (letters, directives, contracts, minutes, etc.) — strict projectId check
  const docSet = new Set(selection.linkedDocumentIds);
  for (const doc of projectDocs ?? []) {
    if (!doc || !doc.id || doc.projectId !== projectId) continue;
    pushUnique({
      key: `document:${doc.id}`,
      id: doc.id,
      sourceKind: 'document',
      group: classifyDocumentRelationGroup(doc),
      typeLabel: doc.category || 'سند / نامه',
      number: doc.documentNumber || doc.systemDocumentNumber || '',
      date: doc.date || doc.createdAt?.slice(0, 10) || '',
      title: doc.subject || doc.documentNumber || doc.id,
      description: [
        doc.summary,
        doc.senderOrReceiver ? `${doc.partyRole || 'طرف'}: ${doc.senderOrReceiver}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
      isSelected: docSet.has(doc.id),
      documentRef: doc,
    });
  }

  // C) Execution Reports (scoped strictly to projectId, excluding self)
  const repSet = new Set(selection.linkedReportIds);
  for (const rep of executionReports ?? []) {
    if (!rep || !rep.id || rep.projectId !== projectId) continue;
    if (excludeReportId && rep.id === excludeReportId) continue;
    pushUnique({
      key: `execution-report:${rep.id}`,
      id: rep.id,
      sourceKind: 'execution-report',
      group: 'execution-reports',
      typeLabel: 'اعلام کارکرد',
      number: rep.reportNumber || '',
      date: rep.reportDate || rep.createdAt?.slice(0, 10) || '',
      title: `${rep.reportNumber || rep.id}${rep.description ? ` — ${rep.description}` : ''}`,
      description: `وضعیت: ${rep.status} | مقدار: ${rep.quantity} ${rep.unit || 'عدد'}`,
      isSelected: repSet.has(rep.id),
    });
  }

  // E) Original Progress Statements (read-only reference; never alters statement form/workflow)
  const stmtSet = new Set(selection.linkedStatementIds);
  for (const st of projectStatements ?? []) {
    if (!st || !st.id || st.projectId !== projectId) continue;
    pushUnique({
      key: `progress-statement:${st.id}`,
      id: st.id,
      sourceKind: 'progress-statement',
      group: 'statements',
      typeLabel: 'صورت‌وضعیت',
      number: st.statementNumber || '',
      date: st.receiptDate || st.preparationDate || st.createdAt?.slice(0, 10) || '',
      title: `صورت‌وضعیت ${st.statementType || ''} شماره ${st.statementNumber || st.id}`.trim(),
      description: [
        st.status ? `وضعیت: ${st.status}` : '',
        st.workPeriodLabel ? `دوره: ${st.workPeriodLabel}` : '',
        st.contractorName ? `پیمانکار: ${st.contractorName}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
      isSelected: stmtSet.has(st.id),
    });
  }

  // E) Legacy Project Generated Statements (read-only reference)
  const projStmtSet = new Set(selection.linkedProjectStatementIds);
  for (const ps of ledgerProjectStatements ?? []) {
    if (!ps || !ps.id || ps.projectId !== projectId) continue;
    pushUnique({
      key: `project-statement:${ps.id}`,
      id: ps.id,
      sourceKind: 'project-statement',
      group: 'statements',
      typeLabel: 'صورت‌وضعیت سیستمی',
      number: ps.statementNumber || '',
      date: ps.periodEnd || ps.periodStart || ps.createdAt?.slice(0, 10) || '',
      title: ps.title || `صورت‌وضعیت سیستمی ${ps.statementNumber || ps.id}`,
      description: [
        ps.status ? `وضعیت: ${ps.status}` : '',
        ps.periodLabel ? `دوره: ${ps.periodLabel}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
      isSelected: projStmtSet.has(ps.id),
    });
  }

  // E) Review Dossiers (project-scoped read-only reference)
  const revSet = new Set(selection.linkedReviewDossierIds);
  for (const rd of ledgerReviewDossiers ?? []) {
    if (!rd || !rd.id || rd.projectId !== projectId) continue;
    pushUnique({
      key: `review-dossier:${rd.id}`,
      id: rd.id,
      sourceKind: 'review-dossier',
      group: 'statements',
      typeLabel: 'پرونده رسیدگی',
      number: rd.caseNumber || rd.workOrderNumber || '',
      date: rd.createdDate || rd.periodEnd || '',
      title: `پرونده رسیدگی ${rd.caseNumber || rd.id}${rd.periodLabel ? ` — ${rd.periodLabel}` : ''}`,
      description: [
        rd.description,
        rd.currentStage ? `مرحله: ${rd.currentStage}` : '',
        rd.status ? `وضعیت: ${rd.status}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
      isSelected: revSet.has(rd.id),
    });
  }

  // F) Project Topics / Activities (`ledger.items`)
  const topicSet = new Set(selection.linkedTopicIds);
  for (const it of ledgerTopics ?? []) {
    if (!it || !it.id || it.projectId !== projectId) continue;
    pushUnique({
      key: `topic:${it.id}`,
      id: it.id,
      sourceKind: 'topic',
      group: 'other',
      typeLabel: 'موضوع / فعالیت',
      number: '',
      date: it.updatedAt?.slice(0, 10) || it.createdAt?.slice(0, 10) || '',
      title: it.title || it.id,
      description: [
        it.analysisNote,
        it.managementNote,
        it.archived ? 'بایگانی‌شده' : '',
      ]
        .filter(Boolean)
        .join(' | '),
      isSelected: topicSet.has(it.id),
    });
  }

  // F) Project Form Submissions (`store.formSubmissions` strictly scoped by projectId)
  const formSet = new Set(selection.linkedFormSubmissionIds);
  for (const sub of projectFormSubmissions ?? []) {
    if (!sub || !sub.id || sub.projectId !== projectId) continue;
    pushUnique({
      key: `form-submission:${sub.id}`,
      id: sub.id,
      sourceKind: 'form-submission',
      group: 'other',
      typeLabel: 'فرم ثبت‌شده',
      number: sub.submissionNumber || sub.systemDocumentNumber || '',
      date: sub.submissionDate || sub.createdAt?.slice(0, 10) || '',
      title: `${sub.templateTitle || 'فرم'}${sub.submissionNumber ? ` — شماره ${sub.submissionNumber}` : ''}`,
      description: [
        sub.status ? `وضعیت: ${sub.status}` : '',
        sub.templateCode ? `کد فرم: ${sub.templateCode}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
      isSelected: formSet.has(sub.id),
    });
  }

  // F) Actions registered in the project dossier — strict projectId check
  const actSet = new Set(selection.linkedActionIds);
  for (const act of projectActions ?? []) {
    if (!act || !act.id || act.projectId !== projectId) continue;
    pushUnique({
      key: `action:${act.id}`,
      id: act.id,
      sourceKind: 'action',
      group: 'other',
      typeLabel: 'اقدام پرونده',
      number: '',
      date: act.registeredDate || act.createdAt?.slice(0, 10) || '',
      title: act.title || act.description || act.id,
      description: [act.description, act.followUpResult ? `نتیجه: ${act.followUpResult}` : '']
        .filter(Boolean)
        .join(' | '),
      isSelected: actSet.has(act.id),
    });
  }

  // Attachments (files & scanned letters/images stored once in IndexedDB) — strict projectId check
  const attSet = new Set(selection.linkedAttachmentIds);
  for (const att of projectAttachments ?? []) {
    if (!att || !att.id || att.projectId !== projectId) continue;
    pushUnique({
      key: `attachment:${att.id}`,
      id: att.id,
      sourceKind: 'attachment',
      group: classifyAttachmentRelationGroup(att),
      typeLabel: att.documentType || 'پیوست / تصویر',
      number: att.documentNumber || '',
      date: att.documentDate || att.createdAt?.slice(0, 10) || '',
      title: att.fileName || att.documentType || att.id,
      description: [
        att.notes,
        att.senderOrIssuer ? `فرستنده/مرجع: ${att.senderOrIssuer}` : '',
        att.mimeType ? `نوع فایل: ${att.mimeType}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
      isSelected: attSet.has(att.id),
      attachmentRef: att,
    });
  }

  // Sort chronologically (newest first), keeping undated items at bottom cleanly
  entries.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));
  return entries;
}

export function toggleSelectionBySource(
  selection: ExecutionReportLinkSelection,
  sourceKind: RelationSourceKind,
  id: string
): ExecutionReportLinkSelection {
  const toggle = (list: string[]) =>
    list.includes(id) ? list.filter((x) => x !== id) : dedupeIds([...list, id]);

  switch (sourceKind) {
    case 'work-order':
      return { ...selection, linkedWorkOrderIds: toggle(selection.linkedWorkOrderIds) };
    case 'document':
      return { ...selection, linkedDocumentIds: toggle(selection.linkedDocumentIds) };
    case 'execution-report':
      return { ...selection, linkedReportIds: toggle(selection.linkedReportIds) };
    case 'action':
      return { ...selection, linkedActionIds: toggle(selection.linkedActionIds) };
    case 'attachment':
      return { ...selection, linkedAttachmentIds: toggle(selection.linkedAttachmentIds) };
    case 'progress-statement':
      return { ...selection, linkedStatementIds: toggle(selection.linkedStatementIds) };
    case 'project-statement':
      return {
        ...selection,
        linkedProjectStatementIds: toggle(selection.linkedProjectStatementIds),
      };
    case 'topic':
      return { ...selection, linkedTopicIds: toggle(selection.linkedTopicIds) };
    case 'review-dossier':
      return { ...selection, linkedReviewDossierIds: toggle(selection.linkedReviewDossierIds) };
    case 'form-submission':
      return { ...selection, linkedFormSubmissionIds: toggle(selection.linkedFormSubmissionIds) };
  }
}

export function removeSelectionBySource(
  selection: ExecutionReportLinkSelection,
  sourceKind: RelationSourceKind,
  id: string
): ExecutionReportLinkSelection {
  const remove = (list: string[]) => list.filter((x) => x !== id);
  switch (sourceKind) {
    case 'work-order':
      return { ...selection, linkedWorkOrderIds: remove(selection.linkedWorkOrderIds) };
    case 'document':
      return { ...selection, linkedDocumentIds: remove(selection.linkedDocumentIds) };
    case 'execution-report':
      return { ...selection, linkedReportIds: remove(selection.linkedReportIds) };
    case 'action':
      return { ...selection, linkedActionIds: remove(selection.linkedActionIds) };
    case 'attachment':
      return { ...selection, linkedAttachmentIds: remove(selection.linkedAttachmentIds) };
    case 'progress-statement':
      return { ...selection, linkedStatementIds: remove(selection.linkedStatementIds) };
    case 'project-statement':
      return {
        ...selection,
        linkedProjectStatementIds: remove(selection.linkedProjectStatementIds),
      };
    case 'topic':
      return { ...selection, linkedTopicIds: remove(selection.linkedTopicIds) };
    case 'review-dossier':
      return { ...selection, linkedReviewDossierIds: remove(selection.linkedReviewDossierIds) };
    case 'form-submission':
      return { ...selection, linkedFormSubmissionIds: remove(selection.linkedFormSubmissionIds) };
  }
}

export function findMissingAttachmentIds(
  linkedAttachmentIds: string[] | undefined,
  projectAttachments: AttachmentRecord[]
): string[] {
  const available = new Set((projectAttachments ?? []).filter((a) => a && a.id).map((a) => a.id));
  return dedupeIds(linkedAttachmentIds).filter((id) => !available.has(id));
}

export function findMissingDocumentIds(
  linkedDocumentIds: string[] | undefined,
  projectDocs: DocumentItem[]
): string[] {
  const available = new Set((projectDocs ?? []).filter((d) => d && d.id).map((d) => d.id));
  return dedupeIds(linkedDocumentIds).filter((id) => !available.has(id));
}

export function isImageAttachment(att: AttachmentRecord | undefined): boolean {
  if (!att) return false;
  const mime = String(att.mimeType || '').toLowerCase();
  const name = String(att.fileName || '').toLowerCase();
  if (mime.startsWith('image/') && !mime.includes('tiff')) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name);
}

export function isPdfAttachment(att: AttachmentRecord | undefined): boolean {
  if (!att) return false;
  const mime = String(att.mimeType || '').toLowerCase();
  const name = String(att.fileName || '').toLowerCase();
  return mime === 'application/pdf' || name.endsWith('.pdf');
}

export function hasReadableBlob(att: AttachmentRecord | undefined): boolean {
  return Boolean(att && att.data instanceof Blob && att.data.size > 0);
}
