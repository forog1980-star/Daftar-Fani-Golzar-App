import { generateId } from '../../utils/format';
import {
  DEFAULT_COST_EXPENSE_CATEGORIES,
  ProjectCostControlLedger,
  ProjectExpenseDocument,
  ProjectExpenseDocumentHistoryEntry,
  ProjectExpenseStatus,
} from './types';

export type UnifiedExpenseDocSource = 'canonical' | 'execution-report' | 'review-dossier';

export interface UnifiedExpenseDocView {
  id: string;
  projectId: string;
  title: string;
  costCategory: string;
  documentNumber?: string;
  documentDate: string;
  amount: number;
  description?: string;
  workOrderId?: string;
  itemId?: string;
  linkedAttachmentIds: string[];
  source: UnifiedExpenseDocSource;
  sourceLabel: string;
  sourceRefId?: string;
  sourceReportId?: string;
  status: ProjectExpenseStatus;
  voidReason?: string;
  voidedAt?: string;
  createdAt: string;
  updatedAt: string;
  history: ProjectExpenseDocumentHistoryEntry[];
  needsManualReview?: boolean;
  manualReviewReason?: string;
  possibleDuplicateOfId?: string;
}

export interface CategoryExpenseTotal {
  category: string;
  totalAmountRial: number;
  docsCount: number;
}

export interface ProjectExpenseTotalsSummary {
  totalActualExpenseRial: number;
  activeDocsCount: number;
  voidedDocsCount: number;
  totalDocsCount: number;
  canonicalTotalRial: number;
  legacyExecutionReportTotalRial: number;
  legacyReviewDossierTotalRial: number;
  standaloneTotalRial: number;
  potentialDuplicatesCount: number;
  manualReviewDocsCount: number;
  byCategory: CategoryExpenseTotal[];
  byWorkOrder: Record<string, { totalAmountRial: number; docsCount: number }>;
  byTopic: Record<string, { totalAmountRial: number; docsCount: number }>;
  docs: UnifiedExpenseDocView[];
}

export interface ProjectBudgetSummary {
  approvedBudgetRial: number;
  totalActualExpenseRial: number;
  totalApprovedWorkRial: number;
  totalCommitmentRial: number;
  /** Primary rule: بودجه مصوب − مجموع هزینه واقعی ثبت‌شده (بدون دوباره‌کسر کارکرد) */
  remainingBudgetRial: number;
  /** Reference figure: بودجه مصوب − کارکرد تأییدشده */
  remainingBudgetAfterApprovedWorkRial: number;
  /** Reference figure: بودجه مصوب − تعهد دستورکارها */
  remainingBudgetAfterCommitmentRial: number;
}

const FALLBACK_CATEGORY = 'سایر هزینه‌ها';

function safeNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function normalizeCategory(raw?: string): string {
  const trimmed = String(raw ?? '').trim();
  return trimmed || FALLBACK_CATEGORY;
}

export function normalizeDocNumberKey(raw?: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s\-_/]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function normalizeTitleKey(raw?: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .toLowerCase();
}

function normalizeDateKey(raw?: string): string {
  return String(raw ?? '').trim();
}

export function buildExpenseFingerprint(doc: {
  documentNumber?: string;
  title?: string;
  amount: number;
  documentDate?: string;
  workOrderId?: string;
}): string | null {
  const amt = Math.round(Math.max(0, safeNum(doc.amount)));
  if (amt <= 0) return null;
  // Never substitute todayIsoDate() for a missing date or emit a definite duplicate key for undated docs.
  const dateKey = normalizeDateKey(doc.documentDate);
  if (!dateKey) return null;
  const numKey = normalizeDocNumberKey(doc.documentNumber);
  if (numKey) {
    return `docnum:${numKey}|${amt}|${dateKey}`;
  }
  const titleKey = normalizeTitleKey(doc.title);
  if (!titleKey) return null;
  return `title:${titleKey}|${amt}|${dateKey}|${doc.workOrderId || ''}`;
}

/**
 * Returns extensible project cost categories (defaults + custom user-added categories).
 * Categories classify actual expenses and NEVER create parallel project budgets.
 */
export function getProjectCostCategories(ledger?: Partial<ProjectCostControlLedger>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of DEFAULT_COST_EXPENSE_CATEGORIES) {
    const clean = c.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  for (const c of ledger?.customCostCategories ?? []) {
    const clean = String(c ?? '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  for (const doc of ledger?.expenseDocuments ?? []) {
    const clean = String(doc?.costCategory ?? '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Merges and deduplicates actual expense documents across:
 * 1. Canonical `ledger.expenseDocuments` (primary editable/voidable records)
 * 2. Legacy `ledger.executionReports[].expenseDocs` (read-only preserved view)
 * 3. Legacy `ledger.reviewDossiers[].documents` where kind is 'فاکتور' or 'سند هزینه'
 *    and NOT already represented by a canonical or execution-report expense doc.
 *
 * Guarantees zero data loss for legacy records and zero double-counting by ID.
 */
export function getUnifiedProjectExpenseDocs(
  ledger: ProjectCostControlLedger
): UnifiedExpenseDocView[] {
  const seenIds = new Set<string>();
  const out: UnifiedExpenseDocView[] = [];
  const woTopicById = new Map<string, string>();
  for (const wo of ledger.workOrders ?? []) {
    if (!wo || !wo.id) continue;
    const primaryTopic =
      wo.itemId ||
      (Array.isArray(wo.linkedItemIds) && wo.linkedItemIds.length === 1
        ? wo.linkedItemIds[0]
        : '');
    if (primaryTopic) woTopicById.set(wo.id, primaryTopic);
  }

  // 1) Canonical records (highest precedence)
  for (const doc of ledger.expenseDocuments ?? []) {
    if (!doc || !doc.id || doc.projectId !== ledger.projectId || seenIds.has(doc.id)) continue;
    seenIds.add(doc.id);
    out.push({
      id: doc.id,
      projectId: doc.projectId,
      title: doc.title || 'سند هزینه',
      costCategory: normalizeCategory(doc.costCategory),
      documentNumber: doc.documentNumber,
      documentDate: normalizeDateKey(doc.documentDate),
      amount: Math.max(0, safeNum(doc.amount)),
      description: doc.description,
      workOrderId: doc.workOrderId || undefined,
      itemId: doc.itemId || (doc.workOrderId ? woTopicById.get(doc.workOrderId) : undefined),
      linkedAttachmentIds: Array.isArray(doc.linkedAttachmentIds) ? doc.linkedAttachmentIds : [],
      source: 'canonical',
      sourceLabel: 'دفتر ثبت هزینه',
      sourceReportId: doc.sourceReportId,
      status: doc.status === 'باطل‌شده' ? 'باطل‌شده' : 'فعال',
      voidReason: doc.voidReason,
      voidedAt: doc.voidedAt,
      createdAt: doc.createdAt || doc.documentDate || '',
      updatedAt: doc.updatedAt || doc.createdAt || doc.documentDate || '',
      history: Array.isArray(doc.history) ? doc.history : [],
    });
  }

  // 2) Legacy nested execution report expense docs
  for (const rep of ledger.executionReports ?? []) {
    if (!rep || rep.projectId !== ledger.projectId) continue;
    for (const ed of rep.expenseDocs ?? []) {
      if (!ed || !ed.id || seenIds.has(ed.id)) continue;
      seenIds.add(ed.id);
      const repTopic =
        Array.isArray(rep.linkedItemIds) && rep.linkedItemIds.length === 1
          ? rep.linkedItemIds[0]
          : woTopicById.get(rep.workOrderId);
      out.push({
        id: ed.id,
        projectId: ledger.projectId,
        title: ed.title || ed.kind || 'سند هزینه گزارش اجرا',
        costCategory: normalizeCategory(ed.costCategory),
        documentNumber: ed.documentNumber,
        documentDate: normalizeDateKey(ed.documentDate || rep.reportDate),
        amount: Math.max(0, safeNum(ed.amount)),
        description: ed.description,
        workOrderId: rep.workOrderId,
        itemId: repTopic || undefined,
        linkedAttachmentIds: Array.isArray(rep.linkedAttachmentIds) ? rep.linkedAttachmentIds : [],
        source: 'execution-report',
        sourceLabel: `گزارش اجرا (${rep.reportNumber || rep.id})`,
        sourceRefId: rep.id,
        sourceReportId: rep.id,
        status: 'فعال',
        createdAt: ed.addedAt || rep.createdAt || '',
        updatedAt: ed.addedAt || rep.updatedAt || '',
        history: [],
      });
    }
  }

  const execReportById = new Map(
    (ledger.executionReports ?? [])
      .filter((r) => r && r.id && r.projectId === ledger.projectId)
      .map((r) => [r.id, r])
  );

  // 3) Legacy review dossier invoice/expense documents
  for (const dos of ledger.reviewDossiers ?? []) {
    if (!dos || dos.projectId !== ledger.projectId) continue;
    for (const dd of dos.documents ?? []) {
      if (!dd || !dd.id || seenIds.has(dd.id)) continue;
      if (dd.kind !== 'فاکتور' && dd.kind !== 'سند هزینه') continue;
      const amount = Math.max(0, safeNum(dd.amount));
      const ddDate = normalizeDateKey(dd.documentDate);
      let needsManualReview = false;
      let manualReviewReason: string | undefined;

      // Never blindly skip on sourceRefType === 'execution-report' OR solely on documentNumber + amount!
      // Skip only when exact ID matches OR when number + amount + date + workOrder all match cleanly.
      if (dd.sourceRefType === 'execution-report' && dd.sourceRefId) {
        const refRep = execReportById.get(dd.sourceRefId);
        if (refRep) {
          const ddNum = normalizeDocNumberKey(dd.documentNumber);
          const sameWorkOrder =
            !dos.workOrderId || !refRep.workOrderId || dos.workOrderId === refRep.workOrderId;
          const exactIdMatch = (refRep.expenseDocs ?? []).find((ed) => ed && ed.id === dd.id);
          if (exactIdMatch) {
            continue;
          }
          const numAmtMatches = (refRep.expenseDocs ?? []).filter((ed) => {
            if (!ed || !ed.id) return false;
            const sameAmt = Math.round(Math.max(0, safeNum(ed.amount))) === Math.round(amount);
            const edNum = normalizeDocNumberKey(ed.documentNumber);
            return sameAmt && Boolean(ddNum) && ddNum === edNum;
          });
          if (numAmtMatches.length > 0) {
            const strongMatch = numAmtMatches.find((ed) => {
              const edDate = normalizeDateKey(ed.documentDate || refRep.reportDate);
              return sameWorkOrder && Boolean(ddDate) && Boolean(edDate) && ddDate === edDate;
            });
            if (strongMatch) {
              continue;
            }
            const firstCand = numAmtMatches[0];
            const firstCandDate = normalizeDateKey(firstCand.documentDate || refRep.reportDate);
            needsManualReview = true;
            if (!sameWorkOrder) {
              manualReviewReason = `ارجاع به گزارش اجرا (${refRep.reportNumber || refRep.id}) دارد اما دستورکار سند با گزارش اجرا متفاوت است — حذف خودکار انجام نشد و نیازمند بررسی دستی است`;
            } else if (!ddDate || !firstCandDate) {
              manualReviewReason = `شماره و مبلغ با سند هزینه گزارش اجرا (${refRep.reportNumber || refRep.id}) یکسان است اما تاریخ یکی از اسناد ناقص است — تطبیق قطعی انجام نشد و نیازمند بررسی دستی است`;
            } else {
              manualReviewReason = `شماره و مبلغ با سند هزینه گزارش اجرا (${refRep.reportNumber || refRep.id}) یکسان است اما تاریخ‌ها متفاوت است (${ddDate} ≠ ${firstCandDate}) — حذف خودکار انجام نشد و نیازمند بررسی دستی است`;
            }
          } else {
            needsManualReview = true;
            manualReviewReason = `ارجاع به گزارش اجرا (${refRep.reportNumber || refRep.id}) دارد اما سند هزینه متناظری در آن گزارش یافت نشد — نیازمند بررسی دستی`;
          }
        } else {
          needsManualReview = true;
          manualReviewReason = `ارجاع به گزارش اجرا (${dd.sourceRefId}) در سوابق پروژه یافت نشد — حذف خودکار انجام نشد و نیازمند بررسی دستی است`;
        }
      }

      seenIds.add(dd.id);
      const dossierTopic =
        (Array.isArray(dd.topicAllocations) && dd.topicAllocations.length === 1
          ? dd.topicAllocations[0]?.itemId
          : undefined) ||
        (dos.workOrderId ? woTopicById.get(dos.workOrderId) : undefined);
      out.push({
        id: dd.id,
        projectId: ledger.projectId,
        title: dd.title || dd.kind || 'فاکتور پرونده رسیدگی',
        costCategory: normalizeCategory(dd.costCategory),
        documentNumber: dd.documentNumber,
        documentDate: ddDate,
        amount,
        description: dd.description,
        workOrderId: dos.workOrderId || undefined,
        itemId: dossierTopic || undefined,
        linkedAttachmentIds: [],
        source: 'review-dossier',
        sourceLabel: `پرونده رسیدگی (${dos.caseNumber || dos.id})`,
        sourceRefId: dos.id,
        status: 'فعال',
        createdAt: dd.addedAt || dos.createdAt || '',
        updatedAt: dd.addedAt || dos.updatedAt || '',
        history: [],
        needsManualReview: needsManualReview || undefined,
        manualReviewReason,
      });
    }
  }

  // Non-destructive duplicate detection across DIFFERENT IDs:
  // Never auto-merge or drop ambiguous entries; flag them clearly for manual review.
  const firstByFingerprint = new Map<string, UnifiedExpenseDocView>();
  for (const doc of out) {
    if (doc.status !== 'فعال') continue;
    const fp = buildExpenseFingerprint(doc);
    if (!fp) continue;
    const first = firstByFingerprint.get(fp);
    if (!first) {
      firstByFingerprint.set(fp, doc);
    } else if (first.id !== doc.id) {
      doc.possibleDuplicateOfId = first.id;
      doc.needsManualReview = true;
      const dupMsg = `احتمال تکراری بودن با «${first.title}» (${first.sourceLabel} — شناسه متفاوت) — هر دو حفظ شده‌اند و نیازمند بررسی دستی هستند`;
      doc.manualReviewReason = doc.manualReviewReason
        ? `${doc.manualReviewReason} | ${dupMsg}`
        : dupMsg;
    }
  }

  return out.sort((a, b) => (b.documentDate || '').localeCompare(a.documentDate || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/**
 * Computes deduplicated actual expense totals for the project, each cost category,
 * each work order, and each topic. Only 'فعال' documents affect totals.
 */
export function computeProjectExpenseTotals(
  ledger: ProjectCostControlLedger
): ProjectExpenseTotalsSummary {
  const docs = getUnifiedProjectExpenseDocs(ledger);
  const categories = getProjectCostCategories(ledger);
  const categoryMap = new Map<string, CategoryExpenseTotal>();
  for (const cat of categories) {
    categoryMap.set(cat, { category: cat, totalAmountRial: 0, docsCount: 0 });
  }

  const byWorkOrder: Record<string, { totalAmountRial: number; docsCount: number }> = {};
  const byTopic: Record<string, { totalAmountRial: number; docsCount: number }> = {};

  let totalActualExpenseRial = 0;
  let activeDocsCount = 0;
  let voidedDocsCount = 0;
  let canonicalTotalRial = 0;
  let legacyExecutionReportTotalRial = 0;
  let legacyReviewDossierTotalRial = 0;
  let standaloneTotalRial = 0;
  let potentialDuplicatesCount = 0;
  let manualReviewDocsCount = 0;

  for (const doc of docs) {
    if (doc.needsManualReview) manualReviewDocsCount++;
    if (doc.possibleDuplicateOfId) potentialDuplicatesCount++;
    if (doc.status === 'باطل‌شده') {
      voidedDocsCount++;
      continue;
    }
    activeDocsCount++;
    totalActualExpenseRial += doc.amount;

    if (doc.source === 'canonical') canonicalTotalRial += doc.amount;
    else if (doc.source === 'execution-report') legacyExecutionReportTotalRial += doc.amount;
    else legacyReviewDossierTotalRial += doc.amount;

    const catEntry = categoryMap.get(doc.costCategory) ?? {
      category: doc.costCategory,
      totalAmountRial: 0,
      docsCount: 0,
    };
    catEntry.totalAmountRial += doc.amount;
    catEntry.docsCount++;
    categoryMap.set(doc.costCategory, catEntry);

    if (doc.workOrderId) {
      const entry = byWorkOrder[doc.workOrderId] ?? { totalAmountRial: 0, docsCount: 0 };
      entry.totalAmountRial += doc.amount;
      entry.docsCount++;
      byWorkOrder[doc.workOrderId] = entry;
    }

    if (doc.itemId) {
      const entry = byTopic[doc.itemId] ?? { totalAmountRial: 0, docsCount: 0 };
      entry.totalAmountRial += doc.amount;
      entry.docsCount++;
      byTopic[doc.itemId] = entry;
    }

    if (!doc.workOrderId && !doc.itemId) {
      standaloneTotalRial += doc.amount;
    }
  }

  return {
    totalActualExpenseRial,
    activeDocsCount,
    voidedDocsCount,
    totalDocsCount: docs.length,
    canonicalTotalRial,
    legacyExecutionReportTotalRial,
    legacyReviewDossierTotalRial,
    standaloneTotalRial,
    potentialDuplicatesCount,
    manualReviewDocsCount,
    byCategory: Array.from(categoryMap.values()),
    byWorkOrder,
    byTopic,
    docs,
  };
}

/**
 * Computes separated project budget summary.
 * Rule:
 *   remainingBudgetRial = approvedBudgetRial - totalActualExpenseRial
 * Strictly avoids double-deducting BOTH execution work AND actual expense docs.
 */
export function computeProjectBudgetSummary(params: {
  approvedBudgetRial: number;
  totalActualExpenseRial: number;
  totalApprovedWorkRial: number;
  totalCommitmentRial: number;
}): ProjectBudgetSummary {
  const approvedBudgetRial = safeNum(params.approvedBudgetRial);
  const totalActualExpenseRial = Math.max(0, safeNum(params.totalActualExpenseRial));
  const totalApprovedWorkRial = Math.max(0, safeNum(params.totalApprovedWorkRial));
  const totalCommitmentRial = Math.max(0, safeNum(params.totalCommitmentRial));
  return {
    approvedBudgetRial,
    totalActualExpenseRial,
    totalApprovedWorkRial,
    totalCommitmentRial,
    remainingBudgetRial: approvedBudgetRial - totalActualExpenseRial,
    remainingBudgetAfterApprovedWorkRial: approvedBudgetRial - totalApprovedWorkRial,
    remainingBudgetAfterCommitmentRial: approvedBudgetRial - totalCommitmentRial,
  };
}

export interface ExpenseDocumentInput {
  id?: string;
  title: string;
  costCategory: string;
  documentNumber?: string;
  documentDate: string;
  amount: number;
  description?: string;
  workOrderId?: string;
  itemId?: string;
  linkedAttachmentIds?: string[];
  sourceReportId?: string;
  status?: ProjectExpenseStatus;
}

export function validateExpenseDocument(
  input: ExpenseDocumentInput,
  ledger: ProjectCostControlLedger
): { valid: boolean; error?: string } {
  const title = String(input.title ?? '').trim();
  if (!title) {
    return { valid: false, error: 'عنوان سند هزینه الزامی است.' };
  }
  const category = String(input.costCategory ?? '').trim();
  if (!category) {
    return { valid: false, error: 'انتخاب سرفصل هزینه الزامی است.' };
  }
  const amount = safeNum(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'مبلغ سند هزینه باید عددی بزرگ‌تر از صفر باشد.' };
  }
  if (!String(input.documentDate ?? '').trim()) {
    return { valid: false, error: 'تاریخ سند هزینه الزامی است.' };
  }
  if (input.workOrderId && !ledger.workOrders.some((w) => w.id === input.workOrderId)) {
    return { valid: false, error: 'دستورکار انتخاب‌شده در این پروژه یافت نشد.' };
  }
  if (input.itemId && !ledger.items.some((i) => i.id === input.itemId)) {
    return { valid: false, error: 'موضوع انتخاب‌شده در این پروژه یافت نشد.' };
  }
  return { valid: true };
}

export function upsertExpenseDocument(
  ledger: ProjectCostControlLedger,
  input: ExpenseDocumentInput,
  nowIso: string = new Date().toISOString()
): { ledger: ProjectCostControlLedger; document: ProjectExpenseDocument } {
  const check = validateExpenseDocument(input, ledger);
  if (!check.valid) {
    throw new Error(check.error || 'اطلاعات سند هزینه معتبر نیست.');
  }

  const existingList = ledger.expenseDocuments ?? [];
  const existing = input.id ? existingList.find((d) => d.id === input.id) : undefined;
  const cleanCategory = normalizeCategory(input.costCategory);
  const cleanAmount = Math.round(safeNum(input.amount));

  const historyEntry: ProjectExpenseDocumentHistoryEntry = {
    id: generateId('exp_h'),
    timestamp: nowIso,
    action: existing ? 'ویرایش سند' : 'ثبت سند',
    summary: existing
      ? `ویرایش سند «${input.title.trim()}» (${cleanCategory}) — مبلغ: ${cleanAmount.toLocaleString('en-US')} ریال`
      : `ثبت سند «${input.title.trim()}» (${cleanCategory}) — مبلغ: ${cleanAmount.toLocaleString('en-US')} ریال`,
  };

  const doc: ProjectExpenseDocument = {
    id: existing?.id || input.id || generateId('cc_exp'),
    projectId: ledger.projectId,
    title: input.title.trim(),
    costCategory: cleanCategory,
    documentNumber: input.documentNumber?.trim() || undefined,
    documentDate: input.documentDate.trim(),
    amount: cleanAmount,
    description: input.description?.trim() || undefined,
    workOrderId: input.workOrderId || undefined,
    itemId: input.itemId || undefined,
    linkedAttachmentIds: Array.isArray(input.linkedAttachmentIds)
      ? Array.from(new Set(input.linkedAttachmentIds.filter(Boolean)))
      : existing?.linkedAttachmentIds ?? [],
    sourceReportId: input.sourceReportId ?? existing?.sourceReportId,
    status: input.status ?? existing?.status ?? 'فعال',
    voidReason: existing?.voidReason,
    voidedAt: existing?.voidedAt,
    history: [...(existing?.history ?? []), historyEntry].slice(-40),
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  const nextDocs = existing
    ? existingList.map((d) => (d.id === existing.id ? doc : d))
    : [...existingList, doc];

  const nextCustomCategories = [...(ledger.customCostCategories ?? [])];
  if (
    !DEFAULT_COST_EXPENSE_CATEGORIES.includes(cleanCategory) &&
    !nextCustomCategories.includes(cleanCategory)
  ) {
    nextCustomCategories.push(cleanCategory);
  }

  return {
    document: doc,
    ledger: {
      ...ledger,
      expenseDocuments: nextDocs,
      customCostCategories: nextCustomCategories.length > 0 ? nextCustomCategories : undefined,
      updatedAt: nowIso,
    },
  };
}

export function voidOrDeleteExpenseDocument(
  ledger: ProjectCostControlLedger,
  docId: string,
  options: { mode: 'void' | 'delete' | 'restore'; reason?: string; nowIso?: string }
): ProjectCostControlLedger {
  const nowIso = options.nowIso || new Date().toISOString();
  const list = ledger.expenseDocuments ?? [];
  const target = list.find((d) => d.id === docId);
  if (!target) return ledger;

  if (options.mode === 'delete') {
    return {
      ...ledger,
      expenseDocuments: list.filter((d) => d.id !== docId),
      updatedAt: nowIso,
    };
  }

  const nextStatus: ProjectExpenseStatus = options.mode === 'void' ? 'باطل‌شده' : 'فعال';
  const entry: ProjectExpenseDocumentHistoryEntry = {
    id: generateId('exp_h'),
    timestamp: nowIso,
    action: options.mode === 'void' ? 'ابطال سند' : 'فعال‌سازی مجدد',
    summary:
      options.mode === 'void'
        ? `ابطال سند «${target.title}»${options.reason?.trim() ? ` — دلیل: ${options.reason.trim()}` : ''}`
        : `فعال‌سازی مجدد سند «${target.title}»`,
  };

  return {
    ...ledger,
    expenseDocuments: list.map((d) =>
      d.id === docId
        ? {
            ...d,
            status: nextStatus,
            voidReason: options.mode === 'void' ? options.reason?.trim() || 'ابطال توسط کاربر' : undefined,
            voidedAt: options.mode === 'void' ? nowIso : undefined,
            history: [...(d.history ?? []), entry].slice(-40),
            updatedAt: nowIso,
          }
        : d
    ),
    updatedAt: nowIso,
  };
}
