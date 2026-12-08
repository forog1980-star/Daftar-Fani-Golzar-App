/**
 * Independent data architecture for «مرکز دانش و آموزش دفتر فنی».
 * Decoupled from UI and core software database so approved educational JSON content packs
 * and user study workspaces can evolve independently without modifying core code.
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

export interface KnowledgeFormulaVariable {
  symbol: string;
  description: string;
}

/**
 * Dedicated structured computational/mathematical formula block (Section H)
 * so formulas render cleanly in isolated LTR inside RTL Persian lessons.
 */
export interface KnowledgeFormulaBlock {
  id: string;
  title: string;
  expression: string;
  variables?: KnowledgeFormulaVariable[];
  exampleCalculation?: string;
  note?: string;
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
 * Canonical Lesson Schema.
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
  formulas?: KnowledgeFormulaBlock[];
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

export interface KnowledgeValidationIssue {
  path: string;
  message: string;
}

export interface KnowledgePackValidationResult {
  valid: boolean;
  pack?: KnowledgeContentPack;
  errors: string[];
  warnings?: string[];
  issues?: KnowledgeValidationIssue[];
}

export interface KnowledgePackDiffSummary {
  packId: string;
  existingTitle: string;
  incomingTitle: string;
  existingVersion: string;
  incomingVersion: string;
  isSameVersion: boolean;
  isDowngrade: boolean;
  addedLessonIds: string[];
  removedLessonIds: string[];
  updatedLessonIds: string[];
  unchangedLessonIds: string[];
  existingGlossaryCount: number;
  incomingGlossaryCount: number;
  affectedNotesCount: number;
  affectedFavoritesCount: number;
  affectedBookmarksCount: number;
  affectedHistoryCount: number;
}

export interface KnowledgePackDeleteImpact {
  packId: string;
  packTitle: string;
  lessonCount: number;
  glossaryCount: number;
  affectedNotesCount: number;
  affectedFavoritesCount: number;
  affectedBookmarksCount: number;
  affectedHistoryCount: number;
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
  sectionAnchor: string;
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

// ================= Independent Backup & Restore Contracts =================

export type KnowledgeBackupType = 'personal' | 'full';
export type KnowledgeConflictPolicy = 'skip' | 'overwrite' | 'keep-both';

export interface KnowledgeBackupPackMeta {
  packId: string;
  packTitle: string;
  domainId: KnowledgeDomainId;
  contentVersion: string;
  lastReviewedAt: string;
  lessonCount: number;
  glossaryCount: number;
}

export interface KnowledgeWorkspaceSnapshot {
  schemaVersion: '1.0' | '1.1';
  backupType: KnowledgeBackupType;
  exportedAt: string;
  notes: KnowledgeUserNote[];
  favorites: KnowledgeFavorite[];
  bookmarks: KnowledgeBookmark[];
  history: KnowledgeReadingHistoryEntry[];
  customTerms: GlossaryTerm[];
  importedPacks?: KnowledgeContentPack[];
  packMeta?: KnowledgeBackupPackMeta[];
}

export interface KnowledgeRestoreCategorySummary {
  newCount: number;
  duplicateCount: number;
  conflictCount: number;
  invalidCount: number;
}

export interface KnowledgeRestorePreview {
  valid: boolean;
  errors: string[];
  warnings: string[];
  schemaVersion?: string;
  backupType?: KnowledgeBackupType;
  exportedAt?: string;
  snapshot?: KnowledgeWorkspaceSnapshot;
  categories: {
    notes: KnowledgeRestoreCategorySummary;
    favorites: KnowledgeRestoreCategorySummary;
    bookmarks: KnowledgeRestoreCategorySummary;
    history: KnowledgeRestoreCategorySummary;
    customTerms: KnowledgeRestoreCategorySummary;
    importedPacks: KnowledgeRestoreCategorySummary;
  };
  totals: KnowledgeRestoreCategorySummary;
}

export interface KnowledgeRestoreResult {
  ok: boolean;
  error?: string;
  rolledBack?: boolean;
  policy: KnowledgeConflictPolicy;
  appliedCounts: {
    added: number;
    overwritten: number;
    keptBoth: number;
    skippedDuplicates: number;
    skippedConflicts: number;
  };
}

// ================= Storage Health & Fallback Reconciliation =================

export interface KnowledgeMigrationSummary {
  migratedAt: string;
  totalMigrated: number;
  skippedDuplicates: number;
  details: {
    notes: number;
    favorites: number;
    bookmarks: number;
    history: number;
    customTerms: number;
    importedPacks: number;
  };
}

export interface KnowledgeStorageHealth {
  activeBackend: 'indexeddb' | 'localstorage';
  hasPendingFallbackData: boolean;
  fallbackRecordCount: number;
  lastError?: string | null;
  lastMigrationSummary?: KnowledgeMigrationSummary | null;
}
