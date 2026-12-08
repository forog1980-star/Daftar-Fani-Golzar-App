import {
  GlossaryTerm,
  KnowledgeChapterNode,
  KnowledgeContentPack,
  KnowledgeCourseNode,
  KnowledgeDomainDefinition,
  KnowledgeDomainId,
  KnowledgeLesson,
  KnowledgePackValidationResult,
  KnowledgeSectionNode,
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

export const VALID_DOMAIN_IDS = new Set<KnowledgeDomainId>(
  KNOWLEDGE_DOMAINS.map((d) => d.id)
);

/**
 * Built-in approved content packs registry.
 * Intentionally EMPTY in Phase 1 (infrastructure-only release — no fake or placeholder training content).
 * Future approved JSON packs can be registered directly here or imported via the local Pack Manager.
 */
export const BUILT_IN_CONTENT_PACKS: KnowledgeContentPack[] = [];

/**
 * Suggested learning path skeletons for the two active domains.
 * Lesson IDs populate automatically once approved content packs are loaded.
 */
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

/**
 * Merges glossary terms from:
 * 1) Explicit glossary arrays inside installed content packs
 * 2) User-created custom glossary terms
 * Auto-links related lessons whenever a lesson references a term ID in `lesson.termIds`.
 */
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

  // Link lessons referencing termIds & auto-register any unlinked term reference cleanly
  for (const lesson of allLessons) {
    for (const termId of lesson.termIds ?? []) {
      const existing = map.get(termId);
      if (existing) {
        if (!existing.relatedLessonIds.includes(lesson.contentId)) {
          existing.relatedLessonIds = [...existing.relatedLessonIds, lesson.contentId];
        }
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

/**
 * Merges default learning path skeletons with any pack-provided learning paths.
 */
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

  // If a default path has no explicit lesson IDs yet, bind lessons belonging to its domain in order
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
  return val.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim());
}

/**
 * Strictly validates an incoming JSON Content Pack before installation.
 * Ensures every lesson has a unique contentId, valid domainId, course/chapter/lesson IDs,
 * and normalized array structures so future packs drop in seamlessly.
 */
export function validateKnowledgeContentPack(raw: unknown): KnowledgePackValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['ساختار فایل JSON باید یک آبجکت معتبر بسته محتوایی باشد.'] };
  }

  const obj = raw as Record<string, unknown>;
  const packId = typeof obj.packId === 'string' ? obj.packId.trim() : '';
  const packTitle = typeof obj.packTitle === 'string' ? obj.packTitle.trim() : '';
  const domainId = typeof obj.domainId === 'string' ? (obj.domainId.trim() as KnowledgeDomainId) : ('' as KnowledgeDomainId);
  const contentVersion = typeof obj.contentVersion === 'string' ? obj.contentVersion.trim() : '';
  const lastReviewedAt = typeof obj.lastReviewedAt === 'string' ? obj.lastReviewedAt.trim() : '';

  if (!packId) errors.push('فیلد «packId» (شناسه یکتای بسته) الزامی است.');
  if (!packTitle) errors.push('فیلد «packTitle» (عنوان بسته محتوایی) الزامی است.');
  if (!VALID_DOMAIN_IDS.has(domainId)) {
    errors.push(`حوزه آموزشی «${String(obj.domainId ?? '')}» در فهرست حوزه‌های مجاز مرکز دانش تعریف نشده است.`);
  }
  if (!contentVersion) errors.push('فیلد «contentVersion» (نسخه محتوا) الزامی است.');
  if (!lastReviewedAt) errors.push('فیلد «lastReviewedAt» (تاریخ آخرین بازبینی) الزامی است.');

  if (!Array.isArray(obj.lessons)) {
    errors.push('فیلد «lessons» باید یک آرایه از درس‌ها باشد.');
  }

  const seenContentIds = new Set<string>();
  const normalizedLessons: KnowledgeLesson[] = [];

  if (Array.isArray(obj.lessons)) {
    obj.lessons.forEach((rawLesson, idx) => {
      if (!rawLesson || typeof rawLesson !== 'object' || Array.isArray(rawLesson)) {
        errors.push(`درس شماره ${idx + 1} ساختار آبجکت معتبر ندارد.`);
        return;
      }
      const l = rawLesson as Record<string, unknown>;
      const contentId = typeof l.contentId === 'string' ? l.contentId.trim() : '';
      const lessonId = typeof l.lessonId === 'string' ? l.lessonId.trim() : '';
      const title = typeof l.title === 'string' ? l.title.trim() : '';
      const chapterId = typeof l.chapterId === 'string' ? l.chapterId.trim() : '';
      const chapterTitle = typeof l.chapterTitle === 'string' ? l.chapterTitle.trim() : '';
      const courseId = typeof l.courseId === 'string' ? l.courseId.trim() : packId;
      const courseTitle = typeof l.courseTitle === 'string' ? l.courseTitle.trim() : packTitle;
      const sectionId = typeof l.sectionId === 'string' ? l.sectionId.trim() : `${chapterId || 'ch'}-sec-1`;
      const sectionTitle = typeof l.sectionTitle === 'string' ? l.sectionTitle.trim() : 'بخش اصلی';
      const lessonDomain =
        typeof l.domainId === 'string' && VALID_DOMAIN_IDS.has(l.domainId.trim() as KnowledgeDomainId)
          ? (l.domainId.trim() as KnowledgeDomainId)
          : domainId;

      if (!contentId) errors.push(`درس شماره ${idx + 1}: فیلد «contentId» (شناسه یکتا) الزامی است.`);
      if (contentId && seenContentIds.has(contentId)) {
        errors.push(`شناسه محتوای تکراری «${contentId}» در بسته شناسایی شد.`);
      }
      if (contentId) seenContentIds.add(contentId);
      if (!lessonId) errors.push(`درس شماره ${idx + 1}: فیلد «lessonId» الزامی است.`);
      if (!title) errors.push(`درس شماره ${idx + 1}: فیلد «title» (عنوان درس) الزامی است.`);
      if (!chapterId || !chapterTitle) {
        errors.push(`درس شماره ${idx + 1}: فیلدهای «chapterId» و «chapterTitle» الزامی هستند.`);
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
                        value: typeof it.value === 'number' && Number.isFinite(it.value) ? it.value : 0,
                        unit: typeof it.unit === 'string' ? it.unit.trim() : undefined,
                        color: typeof it.color === 'string' ? it.color.trim() : undefined,
                      }))
                  : [],
              }))
          : [],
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
        relatedLessonIds: asStringArray(l.relatedLessonIds),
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
        contentVersion:
          typeof l.contentVersion === 'string' && l.contentVersion.trim()
            ? l.contentVersion.trim()
            : contentVersion,
        lastReviewedAt:
          typeof l.lastReviewedAt === 'string' && l.lastReviewedAt.trim()
            ? l.lastReviewedAt.trim()
            : lastReviewedAt,
        estimatedMinutes:
          typeof l.estimatedMinutes === 'number' && Number.isFinite(l.estimatedMinutes)
            ? l.estimatedMinutes
            : undefined,
      });
    });
  }

  const normalizedTerms: GlossaryTerm[] = [];
  if (Array.isArray(obj.glossaryTerms)) {
    obj.glossaryTerms.forEach((rawTerm, idx) => {
      if (!rawTerm || typeof rawTerm !== 'object' || Array.isArray(rawTerm)) return;
      const t = rawTerm as Record<string, unknown>;
      const persianTerm = typeof t.persianTerm === 'string' ? t.persianTerm.trim() : '';
      if (!persianTerm) return;
      normalizedTerms.push({
        id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `${packId}-term-${idx + 1}`,
        persianTerm,
        englishTerm: typeof t.englishTerm === 'string' ? t.englishTerm.trim() : undefined,
        shortDefinition: typeof t.shortDefinition === 'string' ? t.shortDefinition.trim() : '',
        detailedExplanation:
          typeof t.detailedExplanation === 'string' ? t.detailedExplanation.trim() : '',
        practicalExample: typeof t.practicalExample === 'string' ? t.practicalExample.trim() : undefined,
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

  const normalizedPaths: LearningPathDefinition[] = [];
  if (Array.isArray(obj.learningPaths)) {
    obj.learningPaths.forEach((rawPath, idx) => {
      if (!rawPath || typeof rawPath !== 'object' || Array.isArray(rawPath)) return;
      const p = rawPath as Record<string, unknown>;
      const title = typeof p.title === 'string' ? p.title.trim() : '';
      if (!title) return;
      normalizedPaths.push({
        id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `${packId}-path-${idx + 1}`,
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

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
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
 * Generates an empty structural JSON schema template (no fabricated educational text)
 * so approved content authors know the exact field keys required for future packs.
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
