import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import {
  BUILT_IN_CONTENT_PACKS,
  DEFAULT_LEARNING_PATHS,
  KNOWLEDGE_DB_NAME,
  KNOWLEDGE_DOMAINS,
  buildChatGptStudyUrl,
  buildDomainHierarchy,
  buildEmptyContentPackSchemaTemplate,
  buildGoogleSearchUrl,
  buildUnifiedGlossary,
  buildUnifiedLearningPaths,
  deleteCustomGlossaryTerm,
  deleteImportedContentPack,
  deleteKnowledgeBookmark,
  deleteKnowledgeNote,
  exportKnowledgeWorkspaceSnapshot,
  getRelatedLessons,
  loadAllKnowledgeStorage,
  recordKnowledgeLessonVisit,
  resetKnowledgeStorageHandle,
  saveCustomGlossaryTerm,
  saveImportedContentPack,
  saveKnowledgeBookmark,
  saveKnowledgeNote,
  searchKnowledgeCenter,
  toggleKnowledgeFavorite,
  validateKnowledgeContentPack,
} from '../src/modules/knowledge-center';

async function runTests() {
  console.log('1) Testing Phase 1 content boundaries and 7-domain architecture...');
  assert.equal(BUILT_IN_CONTENT_PACKS.length, 0, 'Phase 1 must ship with zero fake built-in packs');
  assert.equal(KNOWLEDGE_DOMAINS.length, 7, 'Must define all 7 strategic knowledge domains');
  const activeDomains = KNOWLEDGE_DOMAINS.filter((d) => d.status === 'active');
  const comingSoonDomains = KNOWLEDGE_DOMAINS.filter((d) => d.status === 'coming-soon');
  assert.deepEqual(
    activeDomains.map((d) => d.id),
    ['budget-training', 'planning-training'],
    'Only budget-training and planning-training may be active in Phase 1'
  );
  assert.equal(comingSoonDomains.length, 5, 'Five domains must remain reserved future-expansion slots');
  assert.equal(DEFAULT_LEARNING_PATHS.length, 2, 'Two default learning path skeletons expected');

  const template = buildEmptyContentPackSchemaTemplate();
  assert.equal(template.schemaVersion, '1.0');
  assert.equal(template.packTitle, '', 'Schema template must not contain fabricated prose');

  console.log('2) Testing JSON Content Pack validation (rejection & normalization)...');
  const invalidResult = validateKnowledgeContentPack({
    packId: '',
    domainId: 'unknown-domain',
    lessons: [
      { contentId: 'dup-1', lessonId: 'l1', title: 'A', chapterId: 'c1', chapterTitle: 'Ch1' },
      { contentId: 'dup-1', lessonId: 'l2', title: 'B', chapterId: '', chapterTitle: '' },
    ],
  });
  assert.equal(invalidResult.valid, false, 'Invalid pack must fail validation');
  assert.ok(invalidResult.errors.length >= 4, 'Should report multiple specific Persian errors');

  const syntheticPackRaw = {
    schemaVersion: '1.0',
    packId: 'test-pack-budget-01',
    packTitle: 'بسته تست ساختار بودجه',
    domainId: 'budget-training',
    contentVersion: '1.0.0',
    lastReviewedAt: '1405/01/15',
    lessons: [
      {
        contentId: 'test-b-01',
        domainId: 'budget-training',
        courseId: 'course-b-1',
        courseTitle: 'دوره تست بودجه',
        chapterId: 'ch-1',
        chapterTitle: 'فصل یک: کلیات',
        chapterOrder: 1,
        sectionId: 'sec-1',
        sectionTitle: 'بخش اول',
        sectionOrder: 1,
        lessonId: 'l-1',
        lessonOrder: 1,
        title: 'کدگذاری بودجه و برآورد اولیه',
        introduction: 'تعریف تست برای آزمون ساختار صفحه درس.',
        fullContent: 'توضیح کامل تستی درباره کدگذاری و برآورد سالانه.',
        learningObjectives: ['هدف یک'],
        executionSteps: ['گام یک', 'گام دو'],
        practicalExamples: [
          { id: 'ex-1', title: 'مثال تست', scenario: 'سناریو', solutionOrOutcome: 'نتیجه' },
        ],
        tables: [{ id: 't-1', title: 'جدول تست', headers: ['ستون ۱'], rows: [['مقدار ۱']] }],
        charts: [
          {
            id: 'c-1',
            title: 'نمودار تست',
            chartType: 'bar',
            items: [{ label: 'مورد ۱', value: 100 }],
          },
        ],
        importantNotes: ['نکته مهم تست'],
        commonMistakes: ['خطای رایج تست'],
        subtopics: [{ id: 's-1', title: 'زیرموضوع ۱', content: 'متن زیرموضوع' }],
        keywords: ['کدگذاری', 'تخصیص اعتبار'],
        termIds: ['term-test-01'],
        relatedLessonIds: ['test-b-02'],
        references: [{ id: 'r-1', title: 'مرجع تست', documentCode: 'REF-01' }],
        contentVersion: '1.0.0',
        lastReviewedAt: '1405/01/15',
      },
      {
        contentId: 'test-b-02',
        domainId: 'budget-training',
        courseId: 'course-b-1',
        courseTitle: 'دوره تست بودجه',
        chapterId: 'ch-2',
        chapterTitle: 'فصل دو: پایش عملکرد',
        chapterOrder: 2,
        sectionId: 'sec-2',
        sectionTitle: 'بخش اول',
        sectionOrder: 1,
        lessonId: 'l-2',
        lessonOrder: 1,
        title: 'کنترل انحراف بودجه',
        introduction: 'بررسی تفاوت مصوب و عملکرد.',
        fullContent: 'توضیح تستی درباره انحراف بودجه و تخصیص.',
        keywords: ['انحراف بودجه', 'تخصیص اعتبار'],
        termIds: [],
        relatedLessonIds: [],
      },
    ],
    glossaryTerms: [
      {
        id: 'term-test-01',
        persianTerm: 'تخصیص اعتبار',
        englishTerm: 'Budget Allocation',
        shortDefinition: 'تعریف کوتاه تستی برای اصطلاح تخصیص اعتبار.',
        detailedExplanation: 'توضیح تفصیلی تستی.',
        relatedLessonIds: [],
        keywords: ['اعتبار'],
      },
    ],
  };

  const validResult = validateKnowledgeContentPack(syntheticPackRaw);
  assert.equal(validResult.valid, true, `Valid pack failed: ${validResult.errors.join(' | ')}`);
  assert.ok(validResult.pack);
  assert.equal(validResult.pack.lessons.length, 2);

  console.log('3) Testing Course -> Chapter -> Section -> Lesson hierarchy & Glossary linking...');
  const hierarchy = buildDomainHierarchy(validResult.pack.lessons, 'budget-training');
  assert.equal(hierarchy.length, 1);
  assert.equal(hierarchy[0].chapters.length, 2);
  assert.equal(hierarchy[0].lessonCount, 2);

  const unifiedGlossary = buildUnifiedGlossary([validResult.pack], validResult.pack.lessons, []);
  assert.equal(unifiedGlossary.length, 1);
  assert.deepEqual(
    unifiedGlossary[0].relatedLessonIds,
    ['test-b-01'],
    'Glossary term must auto-link to lesson referencing termId'
  );

  const unifiedPaths = buildUnifiedLearningPaths([validResult.pack], validResult.pack.lessons);
  const budgetPath = unifiedPaths.find((p) => p.domainId === 'budget-training');
  assert.ok(budgetPath && budgetPath.lessonContentIds.length === 2);

  console.log('4) Testing Persian search engine (Arabic ي/ك normalization, ZWNJ, filters)...');
  const arabicQueryResults = searchKnowledgeCenter(
    'كدگذاري', // Arabic kaf + Arabic yeh
    {
      lessons: validResult.pack.lessons,
      terms: unifiedGlossary,
      notes: [
        {
          id: 'n-1',
          lessonContentId: 'test-b-01',
          lessonTitle: 'کدگذاری بودجه',
          domainId: 'budget-training',
          title: 'یادداشت کدگذاری سالانه',
          body: 'نکته شخصی درباره کدگذاری بودجه.',
          tags: ['بودجه'],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    },
    { domainId: 'budget-training', chapterId: 'ch-1' }
  );
  assert.equal(arabicQueryResults.lessons.length, 1, 'Arabic ك/ي query must match Persian ک/ی lesson');
  assert.equal(arabicQueryResults.lessons[0].lesson.contentId, 'test-b-01');
  assert.equal(arabicQueryResults.notes.length, 1, 'Search must also match personal notes');

  const ch2Filtered = searchKnowledgeCenter(
    'تخصیص',
    { lessons: validResult.pack.lessons, terms: unifiedGlossary, notes: [] },
    { domainId: 'budget-training', chapterId: 'ch-2' }
  );
  assert.equal(ch2Filtered.lessons.length, 1);
  assert.equal(ch2Filtered.lessons[0].lesson.contentId, 'test-b-02');
  assert.equal(ch2Filtered.terms.length, 1);

  const related = getRelatedLessons(validResult.pack.lessons[0], validResult.pack.lessons);
  assert.equal(related.length, 1);
  assert.equal(related[0].contentId, 'test-b-02');

  console.log('5) Testing isolated Local-First IndexedDB persistence...');
  assert.equal(
    KNOWLEDGE_DB_NAME,
    'daftar_fani_knowledge_center_v1',
    'Must use an isolated IndexedDB database separate from daftar_fani_golzar_db'
  );
  resetKnowledgeStorageHandle();

  await saveKnowledgeNote({
    id: 'note-test-1',
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    domainId: 'budget-training',
    title: 'یادداشت تستی',
    body: 'متن یادداشت تستی برای آزمون ذخیره محلی',
    tags: ['آزمون'],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const addedFav = await toggleKnowledgeFavorite({
    id: 'lesson:test-b-01',
    targetType: 'lesson',
    targetId: 'test-b-01',
    title: 'کدگذاری بودجه',
    domainId: 'budget-training',
    addedAt: new Date().toISOString(),
  });
  assert.equal(addedFav, true);

  await saveKnowledgeBookmark({
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    domainId: 'budget-training',
    sectionAnchor: 'execution-steps',
    sectionLabel: 'مراحل و روش اجرا',
    updatedAt: new Date().toISOString(),
  });

  await recordKnowledgeLessonVisit({
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    courseTitle: 'دوره تست بودجه',
    chapterTitle: 'فصل یک: کلیات',
    domainId: 'budget-training',
  });
  const secondVisit = await recordKnowledgeLessonVisit({
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    courseTitle: 'دوره تست بودجه',
    chapterTitle: 'فصل یک: کلیات',
    domainId: 'budget-training',
  });
  assert.equal(secondVisit.visitCount, 2);

  await saveCustomGlossaryTerm({
    id: 'user-term-1',
    persianTerm: 'برنامه عملیاتی',
    englishTerm: 'Operational Plan',
    shortDefinition: 'تعریف کوتاه تستی',
    detailedExplanation: '',
    domainId: 'planning-training',
    relatedLessonIds: [],
    keywords: ['برنامه'],
    source: 'user',
    updatedAt: new Date().toISOString(),
  });

  await saveImportedContentPack(validResult.pack);

  const loaded = await loadAllKnowledgeStorage();
  assert.equal(loaded.storageBackend, 'indexeddb');
  assert.equal(loaded.notes.length, 1);
  assert.equal(loaded.favorites.length, 1);
  assert.equal(loaded.bookmarks.length, 1);
  assert.equal(loaded.history.length, 1);
  assert.equal(loaded.customTerms.length, 1);
  assert.equal(loaded.importedPacks.length, 1);

  const snapshot = await exportKnowledgeWorkspaceSnapshot();
  assert.equal(snapshot.notes.length, 1);
  assert.equal(snapshot.customTerms.length, 1);

  // Clean up test mutations
  await deleteKnowledgeNote('note-test-1');
  const removedFav = await toggleKnowledgeFavorite({
    id: 'lesson:test-b-01',
    targetType: 'lesson',
    targetId: 'test-b-01',
    title: 'کدگذاری بودجه',
    domainId: 'budget-training',
    addedAt: new Date().toISOString(),
  });
  assert.equal(removedFav, false);
  await deleteKnowledgeBookmark('test-b-01');
  await deleteCustomGlossaryTerm('user-term-1');
  await deleteImportedContentPack('test-pack-budget-01');

  const afterCleanup = await loadAllKnowledgeStorage();
  assert.equal(afterCleanup.notes.length, 0);
  assert.equal(afterCleanup.favorites.length, 0);
  assert.equal(afterCleanup.bookmarks.length, 0);
  assert.equal(afterCleanup.customTerms.length, 0);
  assert.equal(afterCleanup.importedPacks.length, 0);

  console.log('6) Testing Online Search URL builders & privacy boundary...');
  const googleUrl = buildGoogleSearchUrl('برنامه عملیاتی');
  assert.ok(googleUrl.startsWith('https://www.google.com/search?'));
  assert.equal(new URL(googleUrl).searchParams.get('q'), 'برنامه عملیاتی');
  assert.ok(!googleUrl.includes('یادداشت تستی'), 'Private notes must never appear in external URLs');

  const chatGptUrl = buildChatGptStudyUrl('تخصیص اعتبار', 'آموزش بودجه');
  assert.ok(chatGptUrl.startsWith('https://chatgpt.com/?q='));
  const chatPrompt = new URL(chatGptUrl).searchParams.get('q') ?? '';
  assert.ok(chatPrompt.includes('تخصیص اعتبار'));
  assert.ok(chatPrompt.includes('آموزش بودجه'));

  console.log('ALL KNOWLEDGE CENTER VERIFICATION CHECKS PASSED!');
}

runTests().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
