/**
 * Independent Barrel Loader for «مرکز دانش و آموزش دفتر فنی».
 * Connected minimally from HelpCenterView without altering core app state, Supabase, or main IndexedDB.
 */

export { KnowledgeCenterView } from './components/KnowledgeCenterView';
export {
  BUILT_IN_CONTENT_PACKS,
  DEFAULT_LEARNING_PATHS,
  KNOWLEDGE_DOMAINS,
  buildDomainHierarchy,
  buildEmptyContentPackSchemaTemplate,
  buildUnifiedGlossary,
  buildUnifiedLearningPaths,
  getDomainById,
  validateKnowledgeContentPack,
} from './registry';
export {
  KNOWLEDGE_DB_NAME,
  KNOWLEDGE_DB_VERSION,
  deleteCustomGlossaryTerm,
  deleteImportedContentPack,
  deleteKnowledgeBookmark,
  deleteKnowledgeNote,
  exportKnowledgeWorkspaceSnapshot,
  loadAllKnowledgeStorage,
  recordKnowledgeLessonVisit,
  resetKnowledgeStorageHandle,
  saveCustomGlossaryTerm,
  saveImportedContentPack,
  saveKnowledgeBookmark,
  saveKnowledgeNote,
  toggleKnowledgeFavorite,
} from './storage';
export { getRelatedLessons, searchKnowledgeCenter } from './searchEngine';
export {
  buildChatGptStudyUrl,
  buildGoogleSearchUrl,
  copyKnowledgeText,
  openExternalKnowledgeUrl,
} from './onlineSearch';
export type {
  GlossaryTerm,
  KnowledgeBookmark,
  KnowledgeChartBlock,
  KnowledgeChartDatum,
  KnowledgeContentPack,
  KnowledgeCourseNode,
  KnowledgeChapterNode,
  KnowledgeDomainDefinition,
  KnowledgeDomainId,
  KnowledgeDomainStatus,
  KnowledgeFavorite,
  KnowledgeLesson,
  KnowledgePackValidationResult,
  KnowledgePracticalExample,
  KnowledgeReadingHistoryEntry,
  KnowledgeReference,
  KnowledgeSectionNode,
  KnowledgeSubtopic,
  KnowledgeTableBlock,
  KnowledgeUserNote,
  KnowledgeWorkspaceSnapshot,
  LearningPathDefinition,
} from './types';
