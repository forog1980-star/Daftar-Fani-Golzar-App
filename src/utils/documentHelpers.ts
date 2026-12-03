import {
  AttachmentRecord,
  DocumentCategory,
  DocumentItem,
  DocumentPartyRole,
  Person,
  Project,
  ProjectBudget,
} from '../types';
import { normalizePersianSearchText } from './searchEngine';

export const DEFAULT_DOC_CATEGORIES: DocumentCategory[] = [
  'نامه وارده',
  'نامه صادره',
  'مکاتبه داخلی',
  'صورتجلسه',
  'قرارداد',
  'دستورکار',
  'صورت‌وضعیت',
];

export const DOCUMENT_PARTY_ROLES: DocumentPartyRole[] = ['فرستنده', 'گیرنده', 'طرف سند'];

export function inferDocumentPartyRole(
  category: DocumentCategory | string,
  explicitRole?: DocumentPartyRole
): DocumentPartyRole {
  if (
    explicitRole === 'فرستنده' ||
    explicitRole === 'گیرنده' ||
    explicitRole === 'طرف سند'
  ) {
    return explicitRole;
  }
  const normalized = normalizePersianSearchText(category);
  if (normalized === normalizePersianSearchText('نامه وارده')) return 'فرستنده';
  if (normalized === normalizePersianSearchText('نامه صادره')) return 'گیرنده';
  return 'طرف سند';
}

export function getPartyRoleDescription(role: DocumentPartyRole): string {
  switch (role) {
    case 'فرستنده':
      return 'نام فرد، واحد یا سازمانی که این نامه را به دفتر فنی ارسال کرده است (مناسب نامه وارده).';
    case 'گیرنده':
      return 'نام فرد، واحد یا سازمانی که این نامه خطاب به آن ارسال یا صادر شده است (مناسب نامه صادره).';
    case 'طرف سند':
    default:
      return 'نام طرف مقابل قرارداد، صورتجلسه، دستورکار یا مکاتبه داخلی.';
  }
}

export function getPartyRoleFieldLabel(role: DocumentPartyRole): string {
  switch (role) {
    case 'فرستنده':
      return 'نام فرستنده (ارسال‌کننده نامه)';
    case 'گیرنده':
      return 'نام گیرنده (مخاطب نامه)';
    case 'طرف سند':
    default:
      return 'نام طرف سند / مکاتبه';
  }
}

export function getAllDocumentCategories(
  customCategories: string[] | undefined,
  documents: DocumentItem[],
  includeCategory?: string
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (raw?: string) => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return;
    const key = normalizePersianSearchText(trimmed);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(trimmed);
  };

  for (const cat of DEFAULT_DOC_CATEGORIES) pushUnique(cat);
  for (const cat of customCategories ?? []) pushUnique(cat);
  for (const doc of documents) pushUnique(doc.category);
  if (includeCategory) pushUnique(includeCategory);

  return result;
}

export interface SmartPartySuggestion {
  name: string;
  docCount: number;
  lastRole?: DocumentPartyRole;
  source: 'learned' | 'recent' | 'directory';
}

export function collectSmartDocumentParties(params: {
  documents: DocumentItem[];
  projects: Project[];
  attachments: AttachmentRecord[];
  people: Person[];
}): {
  learnedDefaults: SmartPartySuggestion[];
  allSuggestions: SmartPartySuggestion[];
} {
  const map = new Map<
    string,
    {
      name: string;
      docCount: number;
      lastUsedAt: string;
      lastRole?: DocumentPartyRole;
      fromDirectory: boolean;
    }
  >();

  const register = (
    rawName: string | undefined,
    opts: { countAsDoc?: boolean; usedAt?: string; role?: DocumentPartyRole; fromDirectory?: boolean }
  ) => {
    const cleaned = (rawName ?? '').trim().replace(/\s+/g, ' ');
    if (cleaned.length < 2) return;
    const key = normalizePersianSearchText(cleaned);
    if (!key) return;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        name: cleaned,
        docCount: opts.countAsDoc ? 1 : 0,
        lastUsedAt: opts.usedAt ?? '',
        lastRole: opts.role,
        fromDirectory: Boolean(opts.fromDirectory),
      });
      return;
    }

    if (opts.countAsDoc) {
      existing.docCount += 1;
      if (opts.usedAt && opts.usedAt >= existing.lastUsedAt) {
        existing.name = cleaned;
        existing.lastUsedAt = opts.usedAt;
        if (opts.role) existing.lastRole = opts.role;
      }
    }
    if (opts.fromDirectory) {
      existing.fromDirectory = true;
    }
  };

  for (const doc of params.documents) {
    register(doc.senderOrReceiver, {
      countAsDoc: true,
      usedAt: doc.updatedAt || doc.createdAt || doc.date,
      role: inferDocumentPartyRole(doc.category, doc.partyRole),
    });
  }

  for (const att of params.attachments) {
    register(att.senderOrIssuer, {
      fromDirectory: true,
      usedAt: att.updatedAt || att.createdAt,
    });
  }

  for (const proj of params.projects) {
    register(proj.contractor, { fromDirectory: true });
    register(proj.client, { fromDirectory: true });
    register(proj.responsibleDepartment, { fromDirectory: true });
    register(proj.consultantName, { fromDirectory: true });
  }

  for (const person of params.people) {
    register(person.department, { fromDirectory: true });
    register(person.fullName, { fromDirectory: true });
  }

  const entries = Array.from(map.values()).sort((a, b) => {
    if (b.docCount !== a.docCount) return b.docCount - a.docCount;
    if (a.lastUsedAt !== b.lastUsedAt) return b.lastUsedAt.localeCompare(a.lastUsedAt);
    return a.name.localeCompare(b.name, 'fa');
  });

  const allSuggestions: SmartPartySuggestion[] = entries.map((item) => ({
    name: item.name,
    docCount: item.docCount,
    lastRole: item.lastRole,
    source: item.docCount >= 2 ? 'learned' : item.docCount === 1 ? 'recent' : 'directory',
  }));

  const learnedDefaults = allSuggestions.filter((item) => item.docCount >= 2).slice(0, 10);

  return { learnedDefaults, allSuggestions };
}

export interface KnownBudgetCodeOption {
  code: string;
  projectId?: string;
  projectTitle?: string;
  projectCode?: string;
  usageCount: number;
}

export function collectKnownBudgetCodes(params: {
  projects: Project[];
  budgets: ProjectBudget[];
  documents: DocumentItem[];
}): KnownBudgetCodeOption[] {
  const projectById = new Map(params.projects.map((p) => [p.id, p]));
  const map = new Map<string, KnownBudgetCodeOption>();

  const register = (rawCode: string | undefined, projectId?: string, countDoc = false) => {
    const cleaned = (rawCode ?? '').trim();
    if (!cleaned) return;
    const key = normalizePersianSearchText(cleaned);
    if (!key) return;
    const proj = projectId ? projectById.get(projectId) : undefined;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        code: cleaned,
        projectId: proj?.id,
        projectTitle: proj?.title,
        projectCode: proj?.code,
        usageCount: countDoc ? 1 : 0,
      });
      return;
    }
    if (countDoc) existing.usageCount += 1;
    if (!existing.projectId && proj) {
      existing.projectId = proj.id;
      existing.projectTitle = proj.title;
      existing.projectCode = proj.code;
    }
  };

  for (const bud of params.budgets) {
    register(bud.budgetCode, bud.projectId, false);
  }
  for (const proj of params.projects) {
    register(proj.budgetCode, proj.id, false);
  }
  for (const doc of params.documents) {
    register(doc.budgetCode, doc.projectId, true);
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
    return a.code.localeCompare(b.code, 'fa');
  });
}

export function resolveEffectiveBudgetCode(
  doc: Pick<DocumentItem, 'budgetCode' | 'projectId'>,
  projectMap: Map<string, Project>,
  budgetByProjectMap: Map<string, ProjectBudget>
): string {
  const direct = (doc.budgetCode ?? '').trim();
  if (direct) return direct;
  if (!doc.projectId) return '';
  const bud = budgetByProjectMap.get(doc.projectId);
  if (bud?.budgetCode?.trim()) return bud.budgetCode.trim();
  const proj = projectMap.get(doc.projectId);
  return proj?.budgetCode?.trim() ?? '';
}
