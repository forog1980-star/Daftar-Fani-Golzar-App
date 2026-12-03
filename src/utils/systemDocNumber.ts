import { DocumentCategory, DocumentItem, FormSubmission, FormTemplate, Project } from '../types';
import { parseAnyDateToJalaliParts } from './jalali';
import { todayIsoDate, toAsciiDigits } from './format';

const PROJECT_TYPE_PREFIX: Record<string, string> = {
  عمرانی: 'عم',
  فرهنگی: 'فر',
  بهسازی: 'به',
  مرمت: 'مر',
};

const DOC_CATEGORY_TAG: Record<string, string> = {
  'نامه وارده': 'وارد',
  'نامه صادره': 'صادر',
  'مکاتبه داخلی': 'داخلی',
  صورتجلسه: 'جلسه',
  قرارداد: 'قرارداد',
  دستورکار: 'دستورکار',
  'صورت‌وضعیت': 'ص‌وض',
  پیوست: 'پیوست',
};

function currentJalaliYearString(): string {
  const parts = parseAnyDateToJalaliParts(todayIsoDate());
  return parts ? String(parts.jy) : String(new Date().getFullYear());
}

/**
 * Builds a concise, human-readable project address prefix derived from the project's
 * type and dossier code (e.g. "فر-TF-1405-01" or "عم-TF-2026-42"), or "عمومی-1405"
 * when no project is linked.
 */
export function getProjectAddressTag(project?: Project | null): string {
  if (!project) {
    return `عمومی-${currentJalaliYearString()}`;
  }
  const typeTrimmed = (project.type || '').trim();
  const typeTag = PROJECT_TYPE_PREFIX[typeTrimmed] || (typeTrimmed ? typeTrimmed.slice(0, 2) : 'پر');
  const cleanCode = toAsciiDigits((project.code || '').trim()).replace(/\s+/g, '-');
  if (cleanCode) {
    return `${typeTag}-${cleanCode}`;
  }
  return `${typeTag}-${currentJalaliYearString()}`;
}

export function getDocumentTypeTag(categoryOrCode: DocumentCategory | string): string {
  const trimmed = (categoryOrCode || '').trim();
  if (DOC_CATEGORY_TAG[trimmed]) return DOC_CATEGORY_TAG[trimmed];
  return toAsciiDigits(trimmed).replace(/\s+/g, '-') || 'سند';
}

/**
 * Generates a unique, project-derived internal system tracking code alongside any external
 * automation letter number. Example: "فر-TF-2026-42/وارد-001" or "عم-TF-1405-01/FRM-TF-02-001".
 */
export function generateSystemDocumentNumber(params: {
  project?: Project | null;
  categoryOrCode: DocumentCategory | string;
  existingDocuments?: DocumentItem[];
  existingFormSubmissions?: FormSubmission[];
  excludeId?: string;
}): string {
  const addr = getProjectAddressTag(params.project);
  const typeTag = getDocumentTypeTag(params.categoryOrCode);
  const prefix = `${addr}/${typeTag}-`;

  let maxSeq = 0;
  const inspectCode = (code?: string) => {
    if (!code) return;
    const normalized = toAsciiDigits(code.trim());
    if (!normalized.startsWith(prefix)) return;
    const tail = normalized.slice(prefix.length);
    const num = Number.parseInt(tail, 10);
    if (Number.isFinite(num) && num > maxSeq) {
      maxSeq = num;
    }
  };

  for (const doc of params.existingDocuments ?? []) {
    if (params.excludeId && doc.id === params.excludeId) continue;
    inspectCode(doc.systemDocumentNumber);
  }
  for (const sub of params.existingFormSubmissions ?? []) {
    if (params.excludeId && sub.id === params.excludeId) continue;
    inspectCode(sub.systemDocumentNumber);
  }

  const nextSeq = String(maxSeq + 1).padStart(3, '0');
  return `${prefix}${nextSeq}`;
}

/**
 * Determines the most appropriate archive DocumentCategory when syncing a completed
 * FormSubmission (such as FRM-TF-02 delivery minutes) into «اسناد و مکاتبات».
 */
export function inferArchiveCategoryForFormTemplate(
  template: Pick<FormTemplate, 'id' | 'code' | 'title' | 'specialEditorKind'>
): DocumentCategory {
  if (
    template.specialEditorKind === 'official-statement-sheet' ||
    /صورت[\s‌]*وضعیت|FRM-TF-01/i.test(`${template.title} ${template.code}`)
  ) {
    return 'صورت‌وضعیت';
  }
  if (/صورت[\s‌]*جلسه|تحویل|FRM-TF-02/i.test(`${template.title} ${template.code}`)) {
    return 'صورتجلسه';
  }
  if (/دستور[\s‌]*کار/i.test(`${template.title} ${template.code}`)) {
    return 'دستورکار';
  }
  if (/قرارداد/i.test(`${template.title} ${template.code}`)) {
    return 'قرارداد';
  }
  return 'مکاتبه داخلی';
}
