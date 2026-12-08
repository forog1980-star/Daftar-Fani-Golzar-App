import {
  normalizePersianSearchText,
  prepareSearchQuery,
  scoreSearchBuckets,
} from '../../utils/searchEngine';
import {
  GlossaryTerm,
  KnowledgeDomainId,
  KnowledgeLesson,
  KnowledgeUserNote,
} from './types';

export interface KnowledgeSearchFilters {
  domainId?: KnowledgeDomainId | 'all';
  courseId?: string | 'all';
  /** Supports either bare `chapterId` or course-scoped `${courseId}::${chapterId}` to prevent collisions across courses */
  chapterId?: string | 'all';
}

export interface ScoredLessonResult {
  lesson: KnowledgeLesson;
  score: number;
  matchedIn: string[];
  snippet: string;
}

export interface ScoredTermResult {
  term: GlossaryTerm;
  score: number;
  matchedIn: string[];
}

export interface ScoredNoteResult {
  note: KnowledgeUserNote;
  score: number;
  matchedIn: string[];
}

export interface KnowledgeSearchResults {
  query: string;
  normalizedQuery: string;
  lessons: ScoredLessonResult[];
  terms: ScoredTermResult[];
  notes: ScoredNoteResult[];
  totalCount: number;
}

function buildSnippet(source: string, maxLen = 170): string {
  const trimmed = source.replace(/\s+/g, ' ').trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen).trim()}…`;
}

export function buildScopedChapterKey(courseId: string, chapterId: string): string {
  return `${courseId}::${chapterId}`;
}

function matchesChapterFilter(lesson: KnowledgeLesson, chapterFilter: string): boolean {
  if (chapterFilter.includes('::')) {
    return buildScopedChapterKey(lesson.courseId, lesson.chapterId) === chapterFilter;
  }
  return lesson.chapterId === chapterFilter;
}

/**
 * Full-text Persian/English search across lessons (including tables, charts, and formulas),
 * glossary terms, and personal notes.
 * Handles Arabic/Persian «ی/ي/ى/ئ» and «ک/ك», ZWNJ half-spaces, diacritics, and digits.
 */
export function searchKnowledgeCenter(
  query: string,
  data: {
    lessons: KnowledgeLesson[];
    terms: GlossaryTerm[];
    notes: KnowledgeUserNote[];
  },
  filters: KnowledgeSearchFilters = {}
): KnowledgeSearchResults {
  const prepared = prepareSearchQuery(query);
  const domainFilter = filters.domainId && filters.domainId !== 'all' ? filters.domainId : null;
  const courseFilter = filters.courseId && filters.courseId !== 'all' ? filters.courseId : null;
  const chapterFilter = filters.chapterId && filters.chapterId !== 'all' ? filters.chapterId : null;

  const filteredLessons = data.lessons.filter((lesson) => {
    if (domainFilter && lesson.domainId !== domainFilter) return false;
    if (courseFilter && lesson.courseId !== courseFilter) return false;
    if (chapterFilter && !matchesChapterFilter(lesson, chapterFilter)) return false;
    return true;
  });

  const filteredTerms = data.terms.filter((term) => {
    if (domainFilter && term.domainId && term.domainId !== domainFilter) return false;
    return true;
  });

  const filteredNotes = data.notes.filter((note) => {
    if (domainFilter && note.domainId && note.domainId !== domainFilter) return false;
    return true;
  });

  if (prepared.tokens.length === 0) {
    return {
      query,
      normalizedQuery: '',
      lessons: filteredLessons.map((lesson) => ({
        lesson,
        score: 1,
        matchedIn: [],
        snippet: buildSnippet(lesson.introduction || lesson.fullContent),
      })),
      terms: filteredTerms.map((term) => ({
        term,
        score: 1,
        matchedIn: [],
      })),
      notes: filteredNotes.map((note) => ({
        note,
        score: 1,
        matchedIn: [],
      })),
      totalCount: filteredLessons.length + filteredTerms.length + filteredNotes.length,
    };
  }

  const termById = new Map(data.terms.map((t) => [t.id, t]));

  // 1. Score Lessons (now including Tables, Charts, and Formulas!)
  const lessonResults: ScoredLessonResult[] = [];
  for (const lesson of filteredLessons) {
    const linkedTermsText = (lesson.termIds ?? [])
      .map((id) => {
        const found = termById.get(id);
        return found ? `${found.persianTerm} ${found.englishTerm ?? ''}` : id;
      })
      .join(' ');

    const tablesText = (lesson.tables ?? [])
      .map((t) =>
        [t.title, t.caption ?? '', ...t.headers, ...t.rows.flat()].filter(Boolean).join(' ')
      )
      .join(' ');

    const chartsText = (lesson.charts ?? [])
      .map((c) =>
        [c.title, c.caption ?? '', ...c.items.map((it) => `${it.label} ${it.unit ?? ''}`)]
          .filter(Boolean)
          .join(' ')
      )
      .join(' ');

    const formulasText = (lesson.formulas ?? [])
      .map((f) =>
        [
          f.title,
          f.expression,
          f.exampleCalculation ?? '',
          f.note ?? '',
          ...(f.variables ?? []).map((v) => `${v.symbol} ${v.description}`),
        ]
          .filter(Boolean)
          .join(' ')
      )
      .join(' ');

    const match = scoreSearchBuckets(prepared, [
      { label: 'عنوان درس', text: lesson.title, weight: 25 },
      { label: 'کلمات کلیدی', text: lesson.keywords.join(' '), weight: 20 },
      { label: 'اصطلاحات مرتبط', text: linkedTermsText, weight: 18 },
      {
        label: 'فصل و دوره',
        text: `${lesson.courseTitle} ${lesson.chapterTitle} ${lesson.sectionTitle}`,
        weight: 14,
      },
      { label: 'مقدمه', text: lesson.introduction, weight: 12 },
      { label: 'متن درس', text: lesson.fullContent, weight: 10 },
      {
        label: 'زیرموضوع‌ها',
        text: lesson.subtopics.map((s) => `${s.title} ${s.content}`).join(' '),
        weight: 10,
      },
      {
        label: 'اهداف و مراحل',
        text: [...lesson.learningObjectives, ...lesson.executionSteps].join(' '),
        weight: 8,
      },
      {
        label: 'جداول',
        text: tablesText,
        weight: 9,
      },
      {
        label: 'نمودارها',
        text: chartsText,
        weight: 8,
      },
      {
        label: 'فرمول‌ها',
        text: formulasText,
        weight: 9,
      },
      {
        label: 'مثال‌ها و نکات',
        text: [
          ...lesson.practicalExamples.map(
            (e) => `${e.title} ${e.scenario} ${e.solutionOrOutcome}`
          ),
          ...lesson.importantNotes,
          ...lesson.commonMistakes,
        ].join(' '),
        weight: 7,
      },
      {
        label: 'منابع',
        text: lesson.references
          .map((r) => `${r.title} ${r.authority ?? ''} ${r.documentCode ?? ''}`)
          .join(' '),
        weight: 6,
      },
    ]);

    if (match.matched) {
      lessonResults.push({
        lesson,
        score: match.score,
        matchedIn: match.matchedLabels,
        snippet: buildSnippet(lesson.introduction || lesson.fullContent),
      });
    }
  }

  // 2. Score Glossary Terms
  const termResults: ScoredTermResult[] = [];
  for (const term of filteredTerms) {
    const match = scoreSearchBuckets(prepared, [
      { label: 'اصطلاح فارسی', text: term.persianTerm, weight: 28 },
      { label: 'معادل انگلیسی', text: term.englishTerm ?? '', weight: 24 },
      { label: 'کلمات کلیدی', text: term.keywords.join(' '), weight: 18 },
      { label: 'تعریف کوتاه', text: term.shortDefinition, weight: 14 },
      { label: 'توضیح تفصیلی', text: term.detailedExplanation, weight: 10 },
      { label: 'مثال کاربردی', text: term.practicalExample ?? '', weight: 8 },
    ]);

    if (match.matched) {
      termResults.push({
        term,
        score: match.score,
        matchedIn: match.matchedLabels,
      });
    }
  }

  // 3. Score Personal Notes
  const noteResults: ScoredNoteResult[] = [];
  for (const note of filteredNotes) {
    const match = scoreSearchBuckets(prepared, [
      { label: 'عنوان یادداشت', text: note.title, weight: 22 },
      { label: 'برچسب‌ها', text: note.tags.join(' '), weight: 16 },
      { label: 'درس مرتبط', text: note.lessonTitle ?? '', weight: 14 },
      { label: 'متن یادداشت', text: note.body, weight: 12 },
    ]);

    if (match.matched) {
      noteResults.push({
        note,
        score: match.score,
        matchedIn: match.matchedLabels,
      });
    }
  }

  lessonResults.sort((a, b) => b.score - a.score);
  termResults.sort((a, b) => b.score - a.score);
  noteResults.sort((a, b) => b.score - a.score);

  return {
    query,
    normalizedQuery: prepared.normalized,
    lessons: lessonResults,
    terms: termResults,
    notes: noteResults,
    totalCount: lessonResults.length + termResults.length + noteResults.length,
  };
}

/**
 * Finds related lessons for a given lesson using explicit `relatedLessonIds` first,
 * then overlapping keywords or same chapter/domain.
 */
export function getRelatedLessons(
  lesson: KnowledgeLesson,
  allLessons: KnowledgeLesson[],
  limit = 4
): KnowledgeLesson[] {
  const byId = new Map(allLessons.map((l) => [l.contentId, l]));
  const result: KnowledgeLesson[] = [];
  const added = new Set<string>([lesson.contentId]);

  for (const relId of lesson.relatedLessonIds) {
    const found = byId.get(relId);
    if (found && !added.has(found.contentId)) {
      result.push(found);
      added.add(found.contentId);
    }
    if (result.length >= limit) return result;
  }

  const lessonKeywords = new Set(
    lesson.keywords.map((k) => normalizePersianSearchText(k)).filter(Boolean)
  );
  const candidates = allLessons
    .filter((l) => !added.has(l.contentId))
    .map((candidate) => {
      let score = 0;
      if (candidate.courseId === lesson.courseId && candidate.chapterId === lesson.chapterId) {
        score += 10;
      }
      if (candidate.domainId === lesson.domainId) score += 5;
      for (const kw of candidate.keywords) {
        if (lessonKeywords.has(normalizePersianSearchText(kw))) score += 6;
      }
      return { candidate, score };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);

  for (const { candidate } of candidates) {
    result.push(candidate);
    if (result.length >= limit) break;
  }

  return result;
}
