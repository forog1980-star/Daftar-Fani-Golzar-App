import { toAsciiDigits } from '../../utils/format';
import {
  GlossaryTerm,
  KnowledgeBookmark,
  KnowledgeChapterNode,
  KnowledgeContentPack,
  KnowledgeCourseNode,
  KnowledgeDomainDefinition,
  KnowledgeDomainId,
  KnowledgeFavorite,
  KnowledgeFormulaBlock,
  KnowledgeLesson,
  KnowledgePackDeleteImpact,
  KnowledgePackDiffSummary,
  KnowledgePackValidationResult,
  KnowledgeReadingHistoryEntry,
  KnowledgeSectionNode,
  KnowledgeUserNote,
  KnowledgeValidationIssue,
  LearningPathDefinition,
} from './types';

/**
 * Seven strategic knowledge domains.
 * Phase 1 activates ONLY «آموزش بودجه» and «آموزش برنامه‌ریزی».
 * The remaining five domains are reserved future-expansion slots with zero fake content.
 */
export const KNOWLEDGE_DOMAINS: KnowledgeDomainDefinition[] = [
  {
    id: 'budget-training',
    order: 1,
    title: 'آموزش بودجه',
    shortDescription:
      'ساختار بودجه سالانه، کدهای بودجه‌ای، برآورد و آنالیز هزینه، تخصیص، تأمین اعتبار و پایش عملکرد بودجه.',
    status: 'active',
    iconKey: 'wallet',
    accentHex: '#2E524E',
  },
  {
    id: 'planning-training',
    order: 2,
    title: 'آموزش برنامه‌ریزی',
    shortDescription:
      'تدوین برنامه عملیاتی، اولویت‌بندی، زمان‌بندی فصلی و گام‌های اجرایی، شاخص‌های ارزیابی و کنترل برنامه.',
    status: 'active',
    iconKey: 'calendar-kanban',
    accentHex: '#243B5A',
  },
  {
    id: 'project-management',
    order: 3,
    title: 'مدیریت پروژه',
    shortDescription:
      'جایگاه توسعه آینده برای مباحث تعریف، برنامه‌ریزی، کنترل پیشرفت فیزیکی و خاتمه پروژه‌های فنی و عمرانی.',
    status: 'coming-soon',
    iconKey: 'folder-kanban',
    accentHex: '#5B6573',
  },
  {
    id: 'contracts-tenders',
    order: 4,
    title: 'قراردادها و مناقصات',
    shortDescription:
      'جایگاه توسعه آینده برای مباحث اسناد مناقصه، شرایط عمومی پیمان، الحاقیه‌ها و مدیریت تعهدات قراردادی.',
    status: 'coming-soon',
    iconKey: 'file-signature',
    accentHex: '#5B6573',
  },
  {
    id: 'technical-supervision',
    order: 5,
    title: 'نظارت فنی',
    shortDescription:
      'جایگاه توسعه آینده برای دستورالعمل‌های نظارت کارگاهی، کنترل کیفیت اجرا، صورت‌جلسات فنی و تحویل موقت و قطعی.',
    status: 'coming-soon',
    iconKey: 'hard-hat',
    accentHex: '#5B6573',
  },
  {
    id: 'statements-credits',
    order: 6,
    title: 'صورت‌وضعیت و اعتبارات',
    shortDescription:
      'جایگاه توسعه آینده برای اصول رسیدگی به صورت‌وضعیت‌ها، تعدیل، کسورات قانونی و تطبیق پرداخت با اعتبار.',
    status: 'coming-soon',
    iconKey: 'receipt-text',
    accentHex: '#5B6573',
  },
  {
    id: 'technical-library',
    order: 7,
    title: 'کتابخانه تخصصی و منابع',
    shortDescription:
      'جایگاه توسعه آینده برای آیین‌نامه‌ها، بخشنامه‌های مرجع، دستورالعمل‌های سازمانی و منابع استاندارد دفتر فنی.',
    status: 'coming-soon',
    iconKey: 'library',
    accentHex: '#5B6573',
  },
];

export const SUPPORTED_PACK_SCHEMA_VERSIONS = new Set(['1.0']);

export const VALID_DOMAIN_IDS = new Set<KnowledgeDomainId>(
  KNOWLEDGE_DOMAINS.map((d) => d.id)
);

export const ACTIVE_DOMAIN_IDS = new Set<KnowledgeDomainId>(
  KNOWLEDGE_DOMAINS.filter((d) => d.status === 'active').map((d) => d.id)
);

/**
 * Built-in approved content packs registry.
 * Intentionally EMPTY in Phase 1 (infrastructure-only release — zero fake training content).
 */
export const BUILT_IN_CONTENT_PACKS: KnowledgeContentPack[] = [];

export const DEFAULT_LEARNING_PATHS: LearningPathDefinition[] = [
  {
    id: 'path-budget-core',
    title: 'مسیر پیشنهادی آموزش بودجه دفتر فنی',
    description:
      'ترتیب مطالعه استاندارد از مفاهیم پایه بودجه و کدگذاری تا برآورد، آنالیز هزینه‌ای و گزارش‌گیری عملکرد.',
    domainId: 'budget-training',
    targetAudience: 'کارشناسان و مدیران دفتر فنی',
    lessonContentIds: [],
  },
  {
    id: 'path-planning-core',
    title: 'مسیر پیشنهادی آموزش برنامه‌ریزی و برنامه عملیاتی',
    description:
      'ترتیب مطالعه استاندارد از هدف‌گذاری و اولویت‌بندی تا تدوین گام‌های اجرایی، زمان‌بندی فصلی و پایش تحقق.',
    domainId: 'planning-training',
    targetAudience: 'کارشناسان برنامه‌ریزی و مسئولان اجرا',
    lessonContentIds: [],
  },
];

export function getDomainById(id: KnowledgeDomainId): KnowledgeDomainDefinition | undefined {
  return KNOWLEDGE_DOMAINS.find((d) => d.id === id);
}

/**
 * Builds a clean Course -> Chapter -> Section -> Lesson hierarchy from a flat list of lessons.
 */
export function buildDomainHierarchy(
  lessons: KnowledgeLesson[],
  domainId?: KnowledgeDomainId
): KnowledgeCourseNode[] {
  const filtered = domainId ? lessons.filter((l) => l.domainId === domainId) : lessons;
  const courseMap = new Map<
    string,
    {
      courseId: string;
      courseTitle: string;
      domainId: KnowledgeDomainId;
      chapters: Map<
        string,
        {
          chapterId: string;
          chapterTitle: string;
          order: number;
          sections: Map<string, KnowledgeSectionNode>;
        }
      >;
    }
  >();

  for (const lesson of filtered) {
    let course = courseMap.get(lesson.courseId);
    if (!course) {
      course = {
        courseId: lesson.courseId,
        courseTitle: lesson.courseTitle || 'دوره بدون عنوان',
        domainId: lesson.domainId,
        chapters: new Map(),
      };
      courseMap.set(lesson.courseId, course);
    }

    let chapter = course.chapters.get(lesson.chapterId);
    if (!chapter) {
      chapter = {
        chapterId: lesson.chapterId,
        chapterTitle: lesson.chapterTitle || 'فصل بدون عنوان',
        order: lesson.chapterOrder ?? course.chapters.size + 1,
        sections: new Map(),
      };
      course.chapters.set(lesson.chapterId, chapter);
    }

    let section = chapter.sections.get(lesson.sectionId);
    if (!section) {
      section = {
        sectionId: lesson.sectionId,
        sectionTitle: lesson.sectionTitle || 'بخش اصلی',
        order: lesson.sectionOrder ?? chapter.sections.size + 1,
        lessons: [],
      };
      chapter.sections.set(lesson.sectionId, section);
    }

    section.lessons.push(lesson);
  }

  const courses: KnowledgeCourseNode[] = [];
  for (const c of courseMap.values()) {
    const chapters: KnowledgeChapterNode[] = Array.from(c.chapters.values())
      .sort((a, b) => a.order - b.order)
      .map((ch) => {
        const sections = Array.from(ch.sections.values())
          .sort((a, b) => a.order - b.order)
          .map((sec) => ({
            ...sec,
            lessons: [...sec.lessons].sort((a, b) => (a.lessonOrder ?? 0) - (b.lessonOrder ?? 0)),
          }));
        return {
          chapterId: ch.chapterId,
          chapterTitle: ch.chapterTitle,
          order: ch.order,
          sections,
        };
      });

    const lessonCount = chapters.reduce(
      (sum, ch) => sum + ch.sections.reduce((s2, sec) => s2 + sec.lessons.length, 0),
      0
    );

    courses.push({
      courseId: c.courseId,
      courseTitle: c.courseTitle,
      domainId: c.domainId,
      chapters,
      lessonCount,
    });
  }

  return courses;
}

export function buildUnifiedGlossary(
  packs: KnowledgeContentPack[],
  allLessons: KnowledgeLesson[],
  customTerms: GlossaryTerm[]
): GlossaryTerm[] {
  const map = new Map<string, GlossaryTerm>();

  for (const pack of packs) {
    if (!Array.isArray(pack.glossaryTerms)) continue;
    for (const term of pack.glossaryTerms) {
      map.set(term.id, {
        ...term,
        domainId: term.domainId ?? pack.domainId,
        relatedLessonIds: Array.from(new Set(term.relatedLessonIds ?? [])),
        keywords: Array.from(new Set(term.keywords ?? [])),
        source: term.source ?? 'pack',
      });
    }
  }

  for (const lesson of allLessons) {
    for (const termId of lesson.termIds ?? []) {
      const existing = map.get(termId);
      if (existing && !existing.relatedLessonIds.includes(lesson.contentId)) {
        existing.relatedLessonIds = [...existing.relatedLessonIds, lesson.contentId];
      }
    }
  }

  for (const userTerm of customTerms) {
    map.set(userTerm.id, {
      ...userTerm,
      source: 'user',
    });
  }

  return Array.from(map.values()).sort((a, b) =>
    a.persianTerm.localeCompare(b.persianTerm, 'fa')
  );
}

export function buildUnifiedLearningPaths(
  packs: KnowledgeContentPack[],
  allLessons: KnowledgeLesson[]
): LearningPathDefinition[] {
  const map = new Map<string, LearningPathDefinition>();
  for (const base of DEFAULT_LEARNING_PATHS) {
    map.set(base.id, { ...base, lessonContentIds: [...base.lessonContentIds] });
  }
  for (const pack of packs) {
    for (const lp of pack.learningPaths ?? []) {
      map.set(lp.id, { ...lp, lessonContentIds: Array.from(new Set(lp.lessonContentIds ?? [])) });
    }
  }

  for (const lp of map.values()) {
    if (lp.lessonContentIds.length === 0) {
      const domainLessons = allLessons
        .filter((l) => l.domainId === lp.domainId)
        .sort(
          (a, b) =>
            (a.chapterOrder ?? 0) - (b.chapterOrder ?? 0) ||
            (a.sectionOrder ?? 0) - (b.sectionOrder ?? 0) ||
            (a.lessonOrder ?? 0) - (b.lessonOrder ?? 0)
        );
      lp.lessonContentIds = domainLessons.map((l) => l.contentId);
    }
  }

  return Array.from(map.values());
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .map((s) => s.trim());
}

const VERSION_PATTERN = /^\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?$/;
const ISO_DATE_PATTERN = /^(19|20|21)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const JALALI_DATE_PATTERN = /^1[345]\d{2}[/-](0?[1-9]|1[0-2])[/-](0?[1-9]|[12]\d|3[01])$/;

export function isValidContentVersion(version: string): boolean {
  return VERSION_PATTERN.test(toAsciiDigits(version.trim()));
}

export function isValidReviewedDate(dateStr: string): boolean {
  const ascii = toAsciiDigits(dateStr.trim());
  return ISO_DATE_PATTERN.test(ascii) || JALALI_DATE_PATTERN.test(ascii);
}

/**
 * Compares two numeric/semver version strings.
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareContentVersions(a: string, b: string): -1 | 0 | 1 {
  const parse = (v: string) =>
    toAsciiDigits(v.trim())
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

export interface ValidatePackOptions {
  existingPacks?: KnowledgeContentPack[];
  builtInPacks?: KnowledgeContentPack[];
  allowInactiveDomains?: boolean;
  allowSamePackIdUpdate?: boolean;
}

/**
 * Hardened JSON Content Pack validator (Section C):
 * - Validates schemaVersion === '1.0', packId, packTitle, domainId (and active domain policy),
 *   contentVersion format, lastReviewedAt date format, and non-empty lessons array.
 * - Validates unique contentId within pack AND across other installed packs, chapterId title
 *   consistency per course, unique glossary term IDs, unique learning path IDs, and internal refs.
 * - Reports exact field path + Persian cause for every validation error.
 */
export function validateKnowledgeContentPack(
  raw: unknown,
  options: ValidatePackOptions = {}
): KnowledgePackValidationResult {
  const issues: KnowledgeValidationIssue[] = [];
  const warnings: string[] = [];

  const addError = (path: string, message: string) => {
    issues.push({ path, message });
  };

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    addError('$', 'ساختار فایل JSON باید یک آبجکت معتبر بسته محتوایی باشد.');
    return { valid: false, errors: issues.map((i) => `${i.path}: ${i.message}`), issues, warnings };
  }

  const obj = raw as Record<string, unknown>;
  const schemaVersion = typeof obj.schemaVersion === 'string' ? obj.schemaVersion.trim() : '';
  const packId = typeof obj.packId === 'string' ? obj.packId.trim() : '';
  const packTitle = typeof obj.packTitle === 'string' ? obj.packTitle.trim() : '';
  const domainId =
    typeof obj.domainId === 'string'
      ? (obj.domainId.trim() as KnowledgeDomainId)
      : ('' as KnowledgeDomainId);
  const contentVersion = typeof obj.contentVersion === 'string' ? obj.contentVersion.trim() : '';
  const lastReviewedAt = typeof obj.lastReviewedAt === 'string' ? obj.lastReviewedAt.trim() : '';

  if (!schemaVersion) {
    addError('schemaVersion', 'فیلد «schemaVersion» (نسخه ساختار بسته) الزامی است.');
  } else if (!SUPPORTED_PACK_SCHEMA_VERSIONS.has(schemaVersion)) {
    addError(
      'schemaVersion',
      `نسخه ساختار «${schemaVersion}» توسط این نسخه مرکز دانش پشتیبانی نمی‌شود (نسخه مجاز: 1.0).`
    );
  }

  if (!packId) {
    addError('packId', 'فیلد «packId» (شناسه یکتای بسته) الزامی است.');
  } else if (!/^[a-zA-Z0-9._-]+$/.test(packId)) {
    addError('packId', 'شناسه بسته فقط می‌تواند شامل حروف لاتین، عدد، خط تیره، نقطه یا زیرخط باشد.');
  }

  if (!packTitle) {
    addError('packTitle', 'فیلد «packTitle» (عنوان بسته محتوایی) الزامی است.');
  }

  if (!VALID_DOMAIN_IDS.has(domainId)) {
    addError(
      'domainId',
      `حوزه آموزشی «${String(obj.domainId ?? '')}» در فهرست هفت‌گانه حوزه‌های مجاز تعریف نشده است.`
    );
  } else if (!options.allowInactiveDomains && !ACTIVE_DOMAIN_IDS.has(domainId)) {
    const domTitle = getDomainById(domainId)?.title ?? domainId;
    addError(
      'domainId',
      `حوزه «${domTitle}» در نسخه فعلی در وضعیت توسعه آینده (غیرفعال) قرار دارد و ورود بسته برای آن مجاز نیست.`
    );
  }

  if (!contentVersion) {
    addError('contentVersion', 'فیلد «contentVersion» (نسخه محتوا) الزامی است.');
  } else if (!isValidContentVersion(contentVersion)) {
    addError(
      'contentVersion',
      `قالب نسخه محتوا «${contentVersion}» معتبر نیست (مثال معتبر: 1.0.0 یا 1.2).`
    );
  }

  if (!lastReviewedAt) {
    addError('lastReviewedAt', 'فیلد «lastReviewedAt» (تاریخ آخرین بازبینی) الزامی است.');
  } else if (!isValidReviewedDate(lastReviewedAt)) {
    addError(
      'lastReviewedAt',
      `قالب تاریخ بازبینی «${lastReviewedAt}» معتبر نیست (فرمت مجاز: YYYY-MM-DD یا ۱۴۰۵/۰۱/۱۵).`
    );
  }

  // Built-in pack collision guard
  const builtInPacks = options.builtInPacks ?? BUILT_IN_CONTENT_PACKS;
  if (packId && builtInPacks.some((bp) => bp.packId === packId)) {
    addError(
      'packId',
      `شناسه بسته «${packId}» متعلق به بسته داخلی نرم‌افزار است و امکان بازنویسی آن وجود ندارد.`
    );
  }

  // Cross-pack existing IDs index (excluding same packId if update is allowed)
  const existingOtherPacks = (options.existingPacks ?? []).filter(
    (p) => !(options.allowSamePackIdUpdate && p.packId === packId)
  );
  const existingLessonOwner = new Map<string, string>();
  const existingTermOwner = new Map<string, string>();
  for (const ep of existingOtherPacks) {
    for (const l of ep.lessons) existingLessonOwner.set(l.contentId, ep.packId);
    for (const t of ep.glossaryTerms ?? []) existingTermOwner.set(t.id, ep.packId);
  }

  if (!Array.isArray(obj.lessons)) {
    addError('lessons', 'فیلد «lessons» باید یک آرایه معتبر از درس‌ها باشد.');
  } else if (obj.lessons.length === 0) {
    addError('lessons', 'فهرست درس‌ها («lessons») نمی‌تواند خالی باشد؛ حداقل یک درس معتبر الزامی است.');
  }

  const seenContentIds = new Set<string>();
  const chapterTitleByCourseAndId = new Map<string, string>();
  const normalizedLessons: KnowledgeLesson[] = [];

  if (Array.isArray(obj.lessons)) {
    obj.lessons.forEach((rawLesson, idx) => {
      const basePath = `lessons[${idx}]`;
      if (!rawLesson || typeof rawLesson !== 'object' || Array.isArray(rawLesson)) {
        addError(basePath, 'ساختار آبجکت درس معتبر نیست.');
        return;
      }
      const l = rawLesson as Record<string, unknown>;
      const contentId = typeof l.contentId === 'string' ? l.contentId.trim() : '';
      const lessonId = typeof l.lessonId === 'string' ? l.lessonId.trim() : '';
      const title = typeof l.title === 'string' ? l.title.trim() : '';
      const chapterId = typeof l.chapterId === 'string' ? l.chapterId.trim() : '';
      const chapterTitle = typeof l.chapterTitle === 'string' ? l.chapterTitle.trim() : '';
      const courseId = typeof l.courseId === 'string' && l.courseId.trim() ? l.courseId.trim() : packId;
      const courseTitle =
        typeof l.courseTitle === 'string' && l.courseTitle.trim() ? l.courseTitle.trim() : packTitle;
      const sectionId =
        typeof l.sectionId === 'string' && l.sectionId.trim()
          ? l.sectionId.trim()
          : `${chapterId || 'ch'}-sec-1`;
      const sectionTitle =
        typeof l.sectionTitle === 'string' && l.sectionTitle.trim()
          ? l.sectionTitle.trim()
          : 'بخش اصلی';

      let lessonDomain = domainId;
      if (typeof l.domainId === 'string' && l.domainId.trim()) {
        const candidateDomain = l.domainId.trim() as KnowledgeDomainId;
        if (!VALID_DOMAIN_IDS.has(candidateDomain)) {
          addError(`${basePath}.domainId`, `حوزه درس «${candidateDomain}» نامعتبر است.`);
        } else if (!options.allowInactiveDomains && !ACTIVE_DOMAIN_IDS.has(candidateDomain)) {
          addError(
            `${basePath}.domainId`,
            `حوزه درس «${candidateDomain}» در نسخه فعلی غیرفعال است.`
          );
        } else {
          lessonDomain = candidateDomain;
        }
      }

      if (!contentId) {
        addError(`${basePath}.contentId`, 'فیلد «contentId» (شناسه یکتای درس) الزامی است.');
      } else {
        if (seenContentIds.has(contentId)) {
          addError(`${basePath}.contentId`, `شناسه درس تکراری «${contentId}» در همین بسته یافت شد.`);
        }
        seenContentIds.add(contentId);
        const ownerPack = existingLessonOwner.get(contentId);
        if (ownerPack) {
          addError(
            `${basePath}.contentId`,
            `شناسه درس «${contentId}» قبلاً در بسته «${ownerPack}» ثبت شده و تداخل شناسه دارد.`
          );
        }
      }

      if (!lessonId) addError(`${basePath}.lessonId`, 'فیلد «lessonId» الزامی است.');
      if (!title) addError(`${basePath}.title`, 'فیلد «title» (عنوان درس) الزامی است.');
      if (!chapterId) addError(`${basePath}.chapterId`, 'فیلد «chapterId» الزامی است.');
      if (!chapterTitle) addError(`${basePath}.chapterTitle`, 'فیلد «chapterTitle» الزامی است.');

      if (courseId && chapterId && chapterTitle) {
        const chScopeKey = `${courseId}::${chapterId}`;
        const prevTitle = chapterTitleByCourseAndId.get(chScopeKey);
        if (prevTitle && prevTitle !== chapterTitle) {
          addError(
            `${basePath}.chapterTitle`,
            `شناسه فصل «${chapterId}» در دوره «${courseId}» با دو عنوان متفاوت («${prevTitle}» و «${chapterTitle}») تعریف شده است.`
          );
        } else {
          chapterTitleByCourseAndId.set(chScopeKey, chapterTitle);
        }
      }

      const lessonVersion =
        typeof l.contentVersion === 'string' && l.contentVersion.trim()
          ? l.contentVersion.trim()
          : contentVersion;
      if (lessonVersion && !isValidContentVersion(lessonVersion)) {
        addError(`${basePath}.contentVersion`, `نسخه درس «${lessonVersion}» قالب معتبر ندارد.`);
      }

      const lessonReviewed =
        typeof l.lastReviewedAt === 'string' && l.lastReviewedAt.trim()
          ? l.lastReviewedAt.trim()
          : lastReviewedAt;
      if (lessonReviewed && !isValidReviewedDate(lessonReviewed)) {
        addError(`${basePath}.lastReviewedAt`, `تاریخ بازبینی درس «${lessonReviewed}» قالب معتبر ندارد.`);
      }

      const normalizedFormulas: KnowledgeFormulaBlock[] = Array.isArray(l.formulas)
        ? l.formulas
            .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
            .map((f, fIdx) => ({
              id: typeof f.id === 'string' && f.id.trim() ? f.id.trim() : `${contentId}-fm-${fIdx + 1}`,
              title: typeof f.title === 'string' ? f.title.trim() : `فرمول ${fIdx + 1}`,
              expression: typeof f.expression === 'string' ? f.expression.trim() : '',
              variables: Array.isArray(f.variables)
                ? f.variables
                    .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === 'object'))
                    .map((v) => ({
                      symbol: typeof v.symbol === 'string' ? v.symbol.trim() : '',
                      description: typeof v.description === 'string' ? v.description.trim() : '',
                    }))
                    .filter((v) => v.symbol || v.description)
                : [],
              exampleCalculation:
                typeof f.exampleCalculation === 'string' && f.exampleCalculation.trim()
                  ? f.exampleCalculation.trim()
                  : undefined,
              note: typeof f.note === 'string' && f.note.trim() ? f.note.trim() : undefined,
            }))
            .filter((f) => f.expression.length > 0)
        : [];

      const relatedLessonIds = asStringArray(l.relatedLessonIds);
      if (contentId && relatedLessonIds.includes(contentId)) {
        addError(`${basePath}.relatedLessonIds`, `درس «${contentId}» نمی‌تواند به خودش ارجاع دهد.`);
      }

      normalizedLessons.push({
        contentId,
        domainId: lessonDomain,
        courseId,
        courseTitle,
        chapterId,
        chapterTitle,
        chapterOrder: typeof l.chapterOrder === 'number' ? l.chapterOrder : idx + 1,
        sectionId,
        sectionTitle,
        sectionOrder: typeof l.sectionOrder === 'number' ? l.sectionOrder : 1,
        lessonId,
        lessonOrder: typeof l.lessonOrder === 'number' ? l.lessonOrder : idx + 1,
        title,
        introduction: typeof l.introduction === 'string' ? l.introduction.trim() : '',
        fullContent: typeof l.fullContent === 'string' ? l.fullContent.trim() : '',
        learningObjectives: asStringArray(l.learningObjectives),
        executionSteps: asStringArray(l.executionSteps),
        practicalExamples: Array.isArray(l.practicalExamples)
          ? l.practicalExamples
              .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
              .map((e, eIdx) => ({
                id: typeof e.id === 'string' && e.id.trim() ? e.id.trim() : `${contentId}-ex-${eIdx + 1}`,
                title: typeof e.title === 'string' ? e.title.trim() : `مثال ${eIdx + 1}`,
                scenario: typeof e.scenario === 'string' ? e.scenario.trim() : '',
                solutionOrOutcome:
                  typeof e.solutionOrOutcome === 'string' ? e.solutionOrOutcome.trim() : '',
              }))
          : [],
        tables: Array.isArray(l.tables)
          ? l.tables
              .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
              .map((t, tIdx) => ({
                id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `${contentId}-tbl-${tIdx + 1}`,
                title: typeof t.title === 'string' ? t.title.trim() : `جدول ${tIdx + 1}`,
                caption: typeof t.caption === 'string' ? t.caption.trim() : undefined,
                headers: asStringArray(t.headers),
                rows: Array.isArray(t.rows)
                  ? t.rows
                      .filter(Array.isArray)
                      .map((r) => r.map((cell) => String(cell ?? '')))
                  : [],
              }))
          : [],
        charts: Array.isArray(l.charts)
          ? l.charts
              .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
              .map((c, cIdx) => ({
                id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `${contentId}-ch-${cIdx + 1}`,
                title: typeof c.title === 'string' ? c.title.trim() : `نمودار ${cIdx + 1}`,
                chartType:
                  c.chartType === 'donut' || c.chartType === 'steps' ? c.chartType : 'bar',
                caption: typeof c.caption === 'string' ? c.caption.trim() : undefined,
                items: Array.isArray(c.items)
                  ? c.items
                      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
                      .map((it) => ({
                        label: typeof it.label === 'string' ? it.label.trim() : '',
                        value:
                          typeof it.value === 'number' && Number.isFinite(it.value) ? it.value : 0,
                        unit: typeof it.unit === 'string' ? it.unit.trim() : undefined,
                        color: typeof it.color === 'string' ? it.color.trim() : undefined,
                      }))
                  : [],
              }))
          : [],
        formulas: normalizedFormulas,
        importantNotes: asStringArray(l.importantNotes),
        commonMistakes: asStringArray(l.commonMistakes),
        subtopics: Array.isArray(l.subtopics)
          ? l.subtopics
              .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
              .map((s, sIdx) => ({
                id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `${contentId}-sub-${sIdx + 1}`,
                title: typeof s.title === 'string' ? s.title.trim() : '',
                content: typeof s.content === 'string' ? s.content.trim() : '',
              }))
              .filter((s) => s.title || s.content)
          : [],
        keywords: asStringArray(l.keywords),
        termIds: asStringArray(l.termIds),
        relatedLessonIds,
        references: Array.isArray(l.references)
          ? l.references
              .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
              .map((r, rIdx) => ({
                id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `${contentId}-ref-${rIdx + 1}`,
                title: typeof r.title === 'string' ? r.title.trim() : '',
                authority: typeof r.authority === 'string' ? r.authority.trim() : undefined,
                documentCode: typeof r.documentCode === 'string' ? r.documentCode.trim() : undefined,
                year: typeof r.year === 'string' ? r.year.trim() : undefined,
                url: typeof r.url === 'string' ? r.url.trim() : undefined,
                note: typeof r.note === 'string' ? r.note.trim() : undefined,
              }))
              .filter((r) => r.title)
          : [],
        contentVersion: lessonVersion,
        lastReviewedAt: lessonReviewed,
        estimatedMinutes:
          typeof l.estimatedMinutes === 'number' && Number.isFinite(l.estimatedMinutes)
            ? l.estimatedMinutes
            : undefined,
      });
    });
  }

  // Validate Glossary Terms strictly
  const normalizedTerms: GlossaryTerm[] = [];
  const seenTermIds = new Set<string>();
  if (obj.glossaryTerms !== undefined && !Array.isArray(obj.glossaryTerms)) {
    addError('glossaryTerms', 'فیلد «glossaryTerms» باید آرایه باشد.');
  } else if (Array.isArray(obj.glossaryTerms)) {
    obj.glossaryTerms.forEach((rawTerm, idx) => {
      const basePath = `glossaryTerms[${idx}]`;
      if (!rawTerm || typeof rawTerm !== 'object' || Array.isArray(rawTerm)) {
        addError(basePath, 'ساختار آبجکت اصطلاح معتبر نیست.');
        return;
      }
      const t = rawTerm as Record<string, unknown>;
      const termId =
        typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `${packId}-term-${idx + 1}`;
      const persianTerm = typeof t.persianTerm === 'string' ? t.persianTerm.trim() : '';
      const shortDefinition = typeof t.shortDefinition === 'string' ? t.shortDefinition.trim() : '';

      if (!persianTerm) addError(`${basePath}.persianTerm`, 'عنوان فارسی اصطلاح الزامی است.');
      if (!shortDefinition) addError(`${basePath}.shortDefinition`, 'تعریف کوتاه اصطلاح الزامی است.');
      if (seenTermIds.has(termId)) {
        addError(`${basePath}.id`, `شناسه اصطلاح تکراری «${termId}» در بسته شناسایی شد.`);
      }
      seenTermIds.add(termId);

      const ownerPack = existingTermOwner.get(termId);
      if (ownerPack) {
        addError(
          `${basePath}.id`,
          `شناسه اصطلاح «${termId}» قبلاً در بسته «${ownerPack}» ثبت شده و تداخل شناسه دارد.`
        );
      }

      normalizedTerms.push({
        id: termId,
        persianTerm,
        englishTerm: typeof t.englishTerm === 'string' ? t.englishTerm.trim() : undefined,
        shortDefinition,
        detailedExplanation:
          typeof t.detailedExplanation === 'string' ? t.detailedExplanation.trim() : '',
        practicalExample:
          typeof t.practicalExample === 'string' ? t.practicalExample.trim() : undefined,
        domainId:
          typeof t.domainId === 'string' && VALID_DOMAIN_IDS.has(t.domainId.trim() as KnowledgeDomainId)
            ? (t.domainId.trim() as KnowledgeDomainId)
            : domainId,
        relatedLessonIds: asStringArray(t.relatedLessonIds),
        keywords: asStringArray(t.keywords),
        source: 'pack',
        updatedAt:
          typeof t.updatedAt === 'string' && t.updatedAt.trim() ? t.updatedAt.trim() : lastReviewedAt,
      });
    });
  }

  // Validate Learning Paths strictly
  const normalizedPaths: LearningPathDefinition[] = [];
  const seenPathIds = new Set<string>();
  if (obj.learningPaths !== undefined && !Array.isArray(obj.learningPaths)) {
    addError('learningPaths', 'فیلد «learningPaths» باید آرایه باشد.');
  } else if (Array.isArray(obj.learningPaths)) {
    obj.learningPaths.forEach((rawPath, idx) => {
      const basePath = `learningPaths[${idx}]`;
      if (!rawPath || typeof rawPath !== 'object' || Array.isArray(rawPath)) {
        addError(basePath, 'ساختار مسیر یادگیری معتبر نیست.');
        return;
      }
      const p = rawPath as Record<string, unknown>;
      const pathId =
        typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `${packId}-path-${idx + 1}`;
      const title = typeof p.title === 'string' ? p.title.trim() : '';
      if (!title) addError(`${basePath}.title`, 'عنوان مسیر یادگیری الزامی است.');
      if (seenPathIds.has(pathId)) {
        addError(`${basePath}.id`, `شناسه مسیر یادگیری تکراری «${pathId}» شناسایی شد.`);
      }
      seenPathIds.add(pathId);
      normalizedPaths.push({
        id: pathId,
        title,
        description: typeof p.description === 'string' ? p.description.trim() : '',
        domainId:
          typeof p.domainId === 'string' && VALID_DOMAIN_IDS.has(p.domainId.trim() as KnowledgeDomainId)
            ? (p.domainId.trim() as KnowledgeDomainId)
            : domainId,
        targetAudience: typeof p.targetAudience === 'string' ? p.targetAudience.trim() : '',
        lessonContentIds: asStringArray(p.lessonContentIds),
      });
    });
  }

  // Internal cross-reference integrity verification (against this pack + other installed packs)
  const knownLessonIds = new Set<string>([
    ...seenContentIds,
    ...Array.from(existingLessonOwner.keys()),
  ]);
  const knownTermIds = new Set<string>([
    ...seenTermIds,
    ...Array.from(existingTermOwner.keys()),
  ]);

  normalizedLessons.forEach((lesson, idx) => {
    for (const relId of lesson.relatedLessonIds) {
      if (!knownLessonIds.has(relId)) {
        addError(
          `lessons[${idx}].relatedLessonIds`,
          `ارجاع به درس ناموجود «${relId}» در درس «${lesson.contentId}» معتبر نیست.`
        );
      }
    }
    for (const tid of lesson.termIds) {
      if (!knownTermIds.has(tid)) {
        addError(
          `lessons[${idx}].termIds`,
          `ارجاع به اصطلاح ناموجود «${tid}» در درس «${lesson.contentId}» معتبر نیست.`
        );
      }
    }
  });

  normalizedTerms.forEach((term, idx) => {
    for (const lid of term.relatedLessonIds) {
      if (!knownLessonIds.has(lid)) {
        warnings.push(
          `glossaryTerms[${idx}].relatedLessonIds: ارجاع به درس «${lid}» هنوز در بسته‌های فعلی موجود نیست.`
        );
      }
    }
  });

  normalizedPaths.forEach((lp, idx) => {
    for (const lid of lp.lessonContentIds) {
      if (!knownLessonIds.has(lid)) {
        addError(
          `learningPaths[${idx}].lessonContentIds`,
          `درس «${lid}» در مسیر یادگیری «${lp.title}» موجود نیست.`
        );
      }
    }
  });

  if (issues.length > 0) {
    return {
      valid: false,
      errors: issues.map((i) => `[${i.path}] ${i.message}`),
      issues,
      warnings,
    };
  }

  return {
    valid: true,
    errors: [],
    issues: [],
    warnings,
    pack: {
      schemaVersion: '1.0',
      packId,
      packTitle,
      domainId,
      contentVersion,
      lastReviewedAt,
      authorOrAuthority:
        typeof obj.authorOrAuthority === 'string' ? obj.authorOrAuthority.trim() : undefined,
      description: typeof obj.description === 'string' ? obj.description.trim() : undefined,
      lessons: normalizedLessons,
      glossaryTerms: normalizedTerms,
      learningPaths: normalizedPaths,
    },
  };
}

/**
 * Computes exact version diff and user-data impact before replacing an existing pack (Section D).
 */
export function analyzePackReplacementDiff(
  existingPack: KnowledgeContentPack,
  incomingPack: KnowledgeContentPack,
  userState: {
    notes: KnowledgeUserNote[];
    favorites: KnowledgeFavorite[];
    bookmarks: KnowledgeBookmark[];
    history: KnowledgeReadingHistoryEntry[];
  }
): KnowledgePackDiffSummary {
  const existingLessons = new Map(existingPack.lessons.map((l) => [l.contentId, l]));
  const incomingLessons = new Map(incomingPack.lessons.map((l) => [l.contentId, l]));

  const addedLessonIds: string[] = [];
  const updatedLessonIds: string[] = [];
  const unchangedLessonIds: string[] = [];
  const removedLessonIds: string[] = [];

  for (const [id, inc] of incomingLessons.entries()) {
    const prev = existingLessons.get(id);
    if (!prev) {
      addedLessonIds.push(id);
    } else if (JSON.stringify(prev) !== JSON.stringify(inc)) {
      updatedLessonIds.push(id);
    } else {
      unchangedLessonIds.push(id);
    }
  }

  for (const id of existingLessons.keys()) {
    if (!incomingLessons.has(id)) {
      removedLessonIds.push(id);
    }
  }

  const removedSet = new Set(removedLessonIds);
  const cmp = compareContentVersions(incomingPack.contentVersion, existingPack.contentVersion);

  return {
    packId: existingPack.packId,
    existingTitle: existingPack.packTitle,
    incomingTitle: incomingPack.packTitle,
    existingVersion: existingPack.contentVersion,
    incomingVersion: incomingPack.contentVersion,
    isSameVersion: cmp === 0,
    isDowngrade: cmp < 0,
    addedLessonIds,
    removedLessonIds,
    updatedLessonIds,
    unchangedLessonIds,
    existingGlossaryCount: existingPack.glossaryTerms?.length ?? 0,
    incomingGlossaryCount: incomingPack.glossaryTerms?.length ?? 0,
    affectedNotesCount: userState.notes.filter(
      (n) => n.lessonContentId && removedSet.has(n.lessonContentId)
    ).length,
    affectedFavoritesCount: userState.favorites.filter(
      (f) => f.targetType === 'lesson' && removedSet.has(f.targetId)
    ).length,
    affectedBookmarksCount: userState.bookmarks.filter((b) =>
      removedSet.has(b.lessonContentId)
    ).length,
    affectedHistoryCount: userState.history.filter((h) =>
      removedSet.has(h.lessonContentId)
    ).length,
  };
}

/**
 * Computes exact impact on user study references before deleting a pack (Section D).
 * User personal data is NEVER deleted; this warns about references that will become orphaned until re-import.
 */
export function analyzePackDeleteImpact(
  pack: KnowledgeContentPack,
  userState: {
    notes: KnowledgeUserNote[];
    favorites: KnowledgeFavorite[];
    bookmarks: KnowledgeBookmark[];
    history: KnowledgeReadingHistoryEntry[];
  }
): KnowledgePackDeleteImpact {
  const lessonIds = new Set(pack.lessons.map((l) => l.contentId));
  const termIds = new Set((pack.glossaryTerms ?? []).map((t) => t.id));

  return {
    packId: pack.packId,
    packTitle: pack.packTitle,
    lessonCount: pack.lessons.length,
    glossaryCount: pack.glossaryTerms?.length ?? 0,
    affectedNotesCount: userState.notes.filter(
      (n) => n.lessonContentId && lessonIds.has(n.lessonContentId)
    ).length,
    affectedFavoritesCount: userState.favorites.filter(
      (f) =>
        (f.targetType === 'lesson' && lessonIds.has(f.targetId)) ||
        (f.targetType === 'term' && termIds.has(f.targetId))
    ).length,
    affectedBookmarksCount: userState.bookmarks.filter((b) =>
      lessonIds.has(b.lessonContentId)
    ).length,
    affectedHistoryCount: userState.history.filter((h) =>
      lessonIds.has(h.lessonContentId)
    ).length,
  };
}

/**
 * Generates an empty structural JSON schema template (zero fabricated educational prose).
 */
export function buildEmptyContentPackSchemaTemplate(): Record<string, unknown> {
  return {
    schemaVersion: '1.0',
    packId: 'budget-training-pack-01',
    packTitle: '',
    domainId: 'budget-training',
    contentVersion: '1.0.0',
    lastReviewedAt: '2026-01-01',
    authorOrAuthority: '',
    description: '',
    lessons: [
      {
        contentId: 'budget-01-ch01-l01',
        domainId: 'budget-training',
        courseId: 'course-budget-01',
        courseTitle: '',
        chapterId: 'ch-01',
        chapterTitle: '',
        chapterOrder: 1,
        sectionId: 'sec-01',
        sectionTitle: '',
        sectionOrder: 1,
        lessonId: 'l-01',
        lessonOrder: 1,
        title: '',
        introduction: '',
        fullContent: '',
        learningObjectives: [],
        executionSteps: [],
        practicalExamples: [
          {
            id: 'ex-01',
            title: '',
            scenario: '',
            solutionOrOutcome: '',
          },
        ],
        tables: [
          {
            id: 'tbl-01',
            title: '',
            caption: '',
            headers: [],
            rows: [],
          },
        ],
        charts: [
          {
            id: 'chart-01',
            title: '',
            chartType: 'bar',
            caption: '',
            items: [],
          },
        ],
        formulas: [
          {
            id: 'fm-01',
            title: '',
            expression: '',
            variables: [{ symbol: '', description: '' }],
            exampleCalculation: '',
            note: '',
          },
        ],
        importantNotes: [],
        commonMistakes: [],
        subtopics: [],
        keywords: [],
        termIds: [],
        relatedLessonIds: [],
        references: [
          {
            id: 'ref-01',
            title: '',
            authority: '',
            documentCode: '',
            year: '',
          },
        ],
        contentVersion: '1.0.0',
        lastReviewedAt: '2026-01-01',
      },
    ],
    glossaryTerms: [
      {
        id: 'term-01',
        persianTerm: '',
        englishTerm: '',
        shortDefinition: '',
        detailedExplanation: '',
        practicalExample: '',
        domainId: 'budget-training',
        relatedLessonIds: ['budget-01-ch01-l01'],
        keywords: [],
      },
    ],
    learningPaths: [
      {
        id: 'path-budget-core',
        title: '',
        description: '',
        domainId: 'budget-training',
        targetAudience: '',
        lessonContentIds: ['budget-01-ch01-l01'],
      },
    ],
  };
}
