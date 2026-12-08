/**
 * Independent data architecture for «مرکز دانش و آموزش دفتر فنی».
 * Decoupled from UI so approved educational JSON content packs can be
 * added, updated, or replaced in future phases without modifying UI code.
 */

export type KnowledgeDomainId =
  | 'budget-training'
  | 'planning-training'
  | 'project-management'
  | 'contracts-tenders'
  | 'technical-supervision'
  | 'statements-credits'
  | 'technical-library';

export type KnowledgeDomainStatus = 'active' | 'coming-soon';

export interface KnowledgeDomainDefinition {
  id: KnowledgeDomainId;
  order: number;
  title: string;
  shortDescription: string;
  status: KnowledgeDomainStatus;
  iconKey:
    | 'wallet'
    | 'calendar-kanban'
    | 'folder-kanban'
    | 'file-signature'
    | 'hard-hat'
    | 'receipt-text'
    | 'library';
  accentHex: string;
}

export interface KnowledgeSubtopic {
  id: string;
  title: string;
  content: string;
}

export interface KnowledgeTableBlock {
  id: string;
  title: string;
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface KnowledgeChartDatum {
  label: string;
  value: number;
  unit?: string;
  color?: string;
}

export interface KnowledgeChartBlock {
  id: string;
  title: string;
  chartType: 'bar' | 'donut' | 'steps';
  caption?: string;
  items: KnowledgeChartDatum[];
}

export interface KnowledgeReference {
  id: string;
  title: string;
  authority?: string;
  documentCode?: string;
  year?: string;
  url?: string;
  note?: string;
}

export interface KnowledgePracticalExample {
  id: string;
  title: string;
  scenario: string;
  solutionOrOutcome: string;
}

/**
 * Canonical Lesson Schema (Sections 4 & 10).
 * Every lesson has a globally unique `contentId` and belongs to a Course -> Chapter -> Section hierarchy.
 */
export interface KnowledgeLesson {
  contentId: string;
  domainId: KnowledgeDomainId;
  courseId: string;
  courseTitle: string;
  chapterId: string;
  chapterTitle: string;
  chapterOrder?: number;
  sectionId: string;
  sectionTitle: string;
  sectionOrder?: number;
  lessonId: string;
  lessonOrder?: number;
  title: string;
  introduction: string;
  fullContent: string;
  learningObjectives: string[];
  executionSteps: string[];
  practicalExamples: KnowledgePracticalExample[];
  tables: KnowledgeTableBlock[];
  charts: KnowledgeChartBlock[];
  importantNotes: string[];
  commonMistakes: string[];
  subtopics: KnowledgeSubtopic[];
  keywords: string[];
  termIds: string[];
  relatedLessonIds: string[];
  references: KnowledgeReference[];
  contentVersion: string;
  lastReviewedAt: string; // ISO or Jalali date string
  estimatedMinutes?: number;
}

export interface KnowledgeSectionNode {
  sectionId: string;
  sectionTitle: string;
  order: number;
  lessons: KnowledgeLesson[];
}

export interface KnowledgeChapterNode {
  chapterId: string;
  chapterTitle: string;
  order: number;
  sections: KnowledgeSectionNode[];
}

export interface KnowledgeCourseNode {
  courseId: string;
  courseTitle: string;
  domainId: KnowledgeDomainId;
  chapters: KnowledgeChapterNode[];
  lessonCount: number;
}

export interface GlossaryTerm {
  id: string;
  persianTerm: string;
  englishTerm?: string;
  shortDefinition: string;
  detailedExplanation: string;
  practicalExample?: string;
  domainId?: KnowledgeDomainId;
  relatedLessonIds: string[];
  keywords: string[];
  source: 'pack' | 'auto-extracted' | 'user';
  updatedAt: string;
}

export interface LearningPathDefinition {
  id: string;
  title: string;
  description: string;
  domainId: KnowledgeDomainId;
  targetAudience: string;
  lessonContentIds: string[];
}

/**
 * Structured JSON Content Pack format for future approved training packages.
 */
export interface KnowledgeContentPack {
  schemaVersion: '1.0';
  packId: string;
  packTitle: string;
  domainId: KnowledgeDomainId;
  contentVersion: string;
  lastReviewedAt: string;
  authorOrAuthority?: string;
  description?: string;
  lessons: KnowledgeLesson[];
  glossaryTerms?: GlossaryTerm[];
  learningPaths?: LearningPathDefinition[];
}

export interface KnowledgePackValidationResult {
  valid: boolean;
  pack?: KnowledgeContentPack;
  errors: string[];
}

// ================= Independent Local-First User State =================

export interface KnowledgeUserNote {
  id: string;
  lessonContentId: string | null; // null = general study note
  lessonTitle?: string;
  domainId?: KnowledgeDomainId;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeFavorite {
  id: string;
  targetType: 'lesson' | 'term';
  targetId: string;
  title: string;
  domainId?: KnowledgeDomainId;
  addedAt: string;
}

export interface KnowledgeBookmark {
  lessonContentId: string;
  lessonTitle: string;
  domainId: KnowledgeDomainId;
  sectionAnchor: string; // e.g., 'introduction', 'steps', 'examples', 'subtopic:...'
  sectionLabel: string;
  updatedAt: string;
}

export interface KnowledgeReadingHistoryEntry {
  lessonContentId: string;
  lessonTitle: string;
  courseTitle: string;
  chapterTitle: string;
  domainId: KnowledgeDomainId;
  lastVisitedAt: string;
  visitCount: number;
}

export interface KnowledgeWorkspaceSnapshot {
  schemaVersion: '1.0';
  exportedAt: string;
  notes: KnowledgeUserNote[];
  favorites: KnowledgeFavorite[];
  bookmarks: KnowledgeBookmark[];
  history: KnowledgeReadingHistoryEntry[];
  customTerms: GlossaryTerm[];
}
