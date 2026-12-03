import { ActionItem, DocumentItem, Project } from '../types';
import { normalizePersianSearchText } from './searchEngine';

export type SmartTargetKind = 'action' | 'document' | 'project';

export interface SmartResolvedTarget {
  kind: SmartTargetKind;
  id: string;
  label: string;
  reason: 'learned-item' | 'matched-document' | 'learned-keyword' | 'direct-action';
  matchedDocument?: DocumentItem;
  linkedProject?: Project;
}

interface LearnedItemPreference {
  targetKind: SmartTargetKind;
  targetId: string;
  count: number;
  lastUsedAt: string;
}

interface SmartNavigationMemoryState {
  version: number;
  byItemId: Record<string, LearnedItemPreference>;
  keywordWeights: Record<string, Partial<Record<SmartTargetKind, number>>>;
}

const STORAGE_KEY = 'daftar_fani_smart_nav_memory_v1';

const DOCUMENT_HINT_TOKENS = [
  'نامه',
  'مکاتبه',
  'ابلاغ',
  'ابلاغیه',
  'پاسخ',
  'استعلام',
  'ارسال',
  'دبیرخانه',
  'اتوماسیون',
  'صورتجلسه',
  'دستورکار',
  'سند',
];

function createEmptyMemory(): SmartNavigationMemoryState {
  return {
    version: 1,
    byItemId: {},
    keywordWeights: {},
  };
}

export function loadSmartNavigationMemory(): SmartNavigationMemoryState {
  if (typeof window === 'undefined') return createEmptyMemory();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyMemory();
    const parsed = JSON.parse(raw) as Partial<SmartNavigationMemoryState>;
    return {
      version: 1,
      byItemId: parsed.byItemId && typeof parsed.byItemId === 'object' ? parsed.byItemId : {},
      keywordWeights:
        parsed.keywordWeights && typeof parsed.keywordWeights === 'object'
          ? parsed.keywordWeights
          : {},
    };
  } catch {
    return createEmptyMemory();
  }
}

function saveSmartNavigationMemory(state: SmartNavigationMemoryState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

function extractMeaningfulTokens(text: string): string[] {
  const normalized = normalizePersianSearchText(text);
  if (!normalized) return [];
  return Array.from(
    new Set(
      normalized
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  ).slice(0, 12);
}

/**
 * Finds the highest-confidence matching correspondence document for an ActionItem,
 * e.g., by explicit document number mention or strong subject overlap.
 */
export function findRelatedDocumentForAction(
  action: ActionItem,
  documents: DocumentItem[]
): { doc: DocumentItem; score: number } | null {
  if (documents.length === 0) return null;
  const actionText = normalizePersianSearchText(
    `${action.title} ${action.description} ${action.followUpResult} ${action.notes}`
  );
  if (!actionText) return null;

  const actionTokens = extractMeaningfulTokens(actionText);
  const hasDocCue = DOCUMENT_HINT_TOKENS.some((cue) => actionText.includes(normalizePersianSearchText(cue)));

  let best: { doc: DocumentItem; score: number } | null = null;

  for (const doc of documents) {
    let score = 0;

    // 1. Direct document number mention (very high confidence)
    const docNum = normalizePersianSearchText(doc.documentNumber || '');
    const sysNum = normalizePersianSearchText(doc.systemDocumentNumber || '');
    if (docNum.length >= 3 && actionText.includes(docNum)) {
      score += 10;
    }
    if (sysNum.length >= 4 && actionText.includes(sysNum)) {
      score += 10;
    }

    // 2. Subject token overlap
    const docSubject = normalizePersianSearchText(doc.subject || '');
    const docTokens = extractMeaningfulTokens(`${doc.subject} ${doc.senderOrReceiver}`);
    let sharedTokens = 0;
    for (const tok of actionTokens) {
      if (docTokens.includes(tok)) sharedTokens += 1;
    }
    if (docSubject.length >= 6 && actionText.includes(docSubject)) {
      score += 7;
    } else if (sharedTokens >= 2) {
      score += sharedTokens * 2;
    }

    // 3. Same project + correspondence cue bonus
    if (action.projectId && doc.projectId && action.projectId === doc.projectId) {
      score += hasDocCue ? 3 : 1;
    }
    if (doc.status === 'نیازمند پیگیری' && hasDocCue && score > 0) {
      score += 2;
    }

    if (score >= 5 && (!best || score > best.score)) {
      best = { doc, score };
    }
  }

  return best;
}

/**
 * Records a user's navigation choice so the system progressively learns
 * which exact section (action vs correspondence vs project) the user prefers
 * for a given item or recurring topic keywords.
 */
export function recordSmartNavigationChoice(params: {
  sourceActionId?: string;
  sourceText?: string;
  targetKind: SmartTargetKind;
  targetId: string;
}): void {
  const mem = loadSmartNavigationMemory();
  const now = new Date().toISOString();

  if (params.sourceActionId) {
    const prev = mem.byItemId[params.sourceActionId];
    const sameTarget = prev && prev.targetKind === params.targetKind && prev.targetId === params.targetId;
    mem.byItemId[params.sourceActionId] = {
      targetKind: params.targetKind,
      targetId: params.targetId,
      count: sameTarget ? prev.count + 1 : 1,
      lastUsedAt: now,
    };
  }

  if (params.sourceText) {
    const tokens = extractMeaningfulTokens(params.sourceText);
    for (const tok of tokens) {
      if (!mem.keywordWeights[tok]) mem.keywordWeights[tok] = {};
      mem.keywordWeights[tok][params.targetKind] =
        (mem.keywordWeights[tok][params.targetKind] ?? 0) + 1;
    }
  }

  saveSmartNavigationMemory(mem);
}

/**
 * Resolves the exact direct destination when clicking an item on the Dashboard
 * ("اقدامات مهم" or "مهلت نزدیک"), combining explicit entity links with
 * adaptive learned user memory.
 */
export function resolveSmartDashboardActionTarget(
  action: ActionItem,
  context: {
    documents: DocumentItem[];
    projects: Project[];
  }
): SmartResolvedTarget {
  const mem = loadSmartNavigationMemory();
  const linkedProject = action.projectId
    ? context.projects.find((p) => p.id === action.projectId)
    : undefined;
  const matchedDocResult = findRelatedDocumentForAction(action, context.documents);
  const matchedDocument = matchedDocResult?.doc;

  // 1. Respect explicit learned item preference if target still exists
  const learnedItem = mem.byItemId[action.id];
  if (learnedItem) {
    if (learnedItem.targetKind === 'document') {
      const targetDoc = context.documents.find((d) => d.id === learnedItem.targetId);
      if (targetDoc) {
        return {
          kind: 'document',
          id: targetDoc.id,
          label: `ورود مستقیم به مکاتبه (${targetDoc.category})`,
          reason: 'learned-item',
          matchedDocument: targetDoc,
          linkedProject,
        };
      }
    } else if (learnedItem.targetKind === 'project') {
      const targetProj = context.projects.find((p) => p.id === learnedItem.targetId);
      if (targetProj) {
        return {
          kind: 'project',
          id: targetProj.id,
          label: `ورود مستقیم به پرونده پروژه (${targetProj.code})`,
          reason: 'learned-item',
          matchedDocument,
          linkedProject: targetProj,
        };
      }
    } else if (learnedItem.targetKind === 'action') {
      return {
        kind: 'action',
        id: action.id,
        label: 'باز کردن مستقیم این اقدام',
        reason: 'learned-item',
        matchedDocument,
        linkedProject,
      };
    }
  }

  // 2. High-confidence explicit document/letter match (e.g. letter number or strong correspondence match)
  if (matchedDocResult && matchedDocResult.score >= 10) {
    return {
      kind: 'document',
      id: matchedDocResult.doc.id,
      label: `ورود مستقیم به ${matchedDocResult.doc.category} مرتبط`,
      reason: 'matched-document',
      matchedDocument: matchedDocResult.doc,
      linkedProject,
    };
  }

  // 3. Learned keyword preference across similar topics
  const tokens = extractMeaningfulTokens(`${action.title} ${action.description}`);
  let docScore = 0;
  let projScore = 0;
  let actScore = 0;
  for (const tok of tokens) {
    const weights = mem.keywordWeights[tok];
    if (!weights) continue;
    docScore += weights.document ?? 0;
    projScore += weights.project ?? 0;
    actScore += weights.action ?? 0;
  }

  if (matchedDocument && docScore >= 2 && docScore > actScore) {
    return {
      kind: 'document',
      id: matchedDocument.id,
      label: `ورود هوشمند به ${matchedDocument.category} مرتبط`,
      reason: 'learned-keyword',
      matchedDocument,
      linkedProject,
    };
  }

  if (linkedProject && projScore >= 3 && projScore > actScore) {
    return {
      kind: 'project',
      id: linkedProject.id,
      label: `ورود هوشمند به پروژه ${linkedProject.code}`,
      reason: 'learned-keyword',
      matchedDocument,
      linkedProject,
    };
  }

  // 4. Default: directly open this exact ActionItem in ActionsView (not just the list!)
  return {
    kind: 'action',
    id: action.id,
    label: 'باز کردن مستقیم این اقدام',
    reason: 'direct-action',
    matchedDocument,
    linkedProject,
  };
}
