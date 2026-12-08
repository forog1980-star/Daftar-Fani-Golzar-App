import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILT_IN_CONTENT_PACKS,
  DEFAULT_LEARNING_PATHS,
  KNOWLEDGE_DB_NAME,
  KNOWLEDGE_DB_VERSION,
  KNOWLEDGE_DOMAINS,
  KNOWLEDGE_FALLBACK_STORAGE_KEY,
  KnowledgeStorageError,
  analyzePackDeleteImpact,
  analyzePackReplacementDiff,
  buildChatGptStudyUrl,
  buildDomainHierarchy,
  buildEmptyContentPackSchemaTemplate,
  buildGoogleSearchUrl,
  buildScopedChapterKey,
  buildUnifiedGlossary,
  buildUnifiedLearningPaths,
  compareContentVersions,
  deleteCustomGlossaryTerm,
  deleteImportedContentPack,
  deleteKnowledgeBookmark,
  deleteKnowledgeNote,
  executeKnowledgeBackupRestore,
  exportKnowledgeWorkspaceSnapshot,
  getRelatedLessons,
  inspectFallbackPendingData,
  loadAllKnowledgeStorage,
  migrateFallbackToIndexedDb,
  previewKnowledgeBackupRestore,
  recordKnowledgeLessonVisit,
  resetKnowledgeStorageHandle,
  saveCustomGlossaryTerm,
  saveImportedContentPack,
  saveKnowledgeBookmark,
  saveKnowledgeNote,
  searchKnowledgeCenter,
  setKnowledgeIndexedDbDisabledForTest,
  toggleKnowledgeFavorite,
  validateKnowledgeContentPack,
} from '../src/modules/knowledge-center';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public throwQuotaOnSet = false;

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwQuotaOnSet) {
      const err = new Error('Simulated localStorage quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(key, String(value));
  }
}

async function clearKnowledgeIndexedDb(): Promise<void> {
  resetKnowledgeStorageHandle();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(KNOWLEDGE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

function collectFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

async function runTests() {
  const mockLocalStorage = new MemoryStorage();
  const mockSessionStorage = new MemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockLocalStorage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: mockSessionStorage,
    configurable: true,
    writable: true,
  });

  let passedChecks = 0;
  const pass = (label: string) => {
    passedChecks += 1;
    console.log(`  [PASS #${passedChecks}] ${label}`);
  };

  // ==================== 1. Phase 1 Content Boundaries & Architecture ====================
  console.log('1) Testing Phase 1 boundaries, 7-domain architecture, and architectural independence...');
  assert.equal(BUILT_IN_CONTENT_PACKS.length, 0, 'Phase 1 must ship with zero fake built-in packs');
  assert.equal(KNOWLEDGE_DOMAINS.length, 7, 'Must define all 7 strategic knowledge domains');
  assert.deepEqual(
    KNOWLEDGE_DOMAINS.filter((d) => d.status === 'active').map((d) => d.id),
    ['budget-training', 'planning-training'],
    'Only budget-training and planning-training may be active in Phase 1'
  );
  assert.equal(KNOWLEDGE_DOMAINS.filter((d) => d.status === 'coming-soon').length, 5);
  assert.equal(DEFAULT_LEARNING_PATHS.length, 2);

  const template = buildEmptyContentPackSchemaTemplate();
  assert.equal(template.schemaVersion, '1.0');
  assert.equal(template.packTitle, '', 'Schema template must not contain fabricated prose');
  assert.ok(Array.isArray((template.lessons as Record<string, unknown>[])[0].formulas));
  pass('Phase 1 empty boundaries, 7 domains, and empty formula-enabled template verified');

  // Static decoupling audit (Section E)
  const moduleRoot = path.resolve(process.cwd(), 'src/modules/knowledge-center');
  const moduleFiles = collectFilesRecursive(moduleRoot);
  assert.ok(moduleFiles.length >= 12, 'Expected full knowledge-center module tree');
  for (const file of moduleFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(process.cwd(), file);
    assert.ok(!/from\s+['"][^'"]*platformBridge/.test(src), `${rel} must NOT import platformBridge`);
    assert.ok(!/from\s+['"][^'"]*db\/database/.test(src), `${rel} must NOT import src/db/database`);
    assert.ok(!/from\s+['"][^'"]*supabase/.test(src), `${rel} must NOT import supabase`);
  }
  pass(`Architectural decoupling verified across all ${moduleFiles.length} module files (0 core DB/bridge/Supabase imports)`);

  // ==================== 2. Strict JSON Content Pack Validation (Section C) ====================
  console.log('2) Testing strict JSON Content Pack validation (Section C)...');

  // 2a. Missing / unsupported schemaVersion, bad version, bad date, empty lessons
  const invalidBasic = validateKnowledgeContentPack({
    schemaVersion: '2.0',
    packId: 'bad pack id!',
    packTitle: '',
    domainId: 'unknown-domain',
    contentVersion: 'not-a-version',
    lastReviewedAt: 'yesterday',
    lessons: [],
  });
  assert.equal(invalidBasic.valid, false);
  assert.ok(invalidBasic.errors.some((e) => e.includes('[schemaVersion]')));
  assert.ok(invalidBasic.errors.some((e) => e.includes('[packId]')));
  assert.ok(invalidBasic.errors.some((e) => e.includes('[packTitle]')));
  assert.ok(invalidBasic.errors.some((e) => e.includes('[domainId]')));
  assert.ok(invalidBasic.errors.some((e) => e.includes('[contentVersion]')));
  assert.ok(invalidBasic.errors.some((e) => e.includes('[lastReviewedAt]')));
  assert.ok(invalidBasic.errors.some((e) => e.includes('[lessons]')));
  pass('Rejects wrong schemaVersion, invalid packId/version/date, unknown domain, and empty lessons with exact paths');

  // 2b. Reject coming-soon domain by default
  const comingSoonPack = validateKnowledgeContentPack({
    schemaVersion: '1.0',
    packId: 'contracts-pack-01',
    packTitle: 'بسته تست قراردادها',
    domainId: 'contracts-tenders',
    contentVersion: '1.0.0',
    lastReviewedAt: '2026-01-15',
    lessons: [
      {
        contentId: 'ct-1',
        lessonId: 'l1',
        chapterId: 'ch-1',
        chapterTitle: 'فصل یک',
        title: 'درس قرارداد',
      },
    ],
  });
  assert.equal(comingSoonPack.valid, false);
  assert.ok(comingSoonPack.errors.some((e) => e.includes('[domainId]')));
  pass('Rejects coming-soon domain packs by default');

  // 2c. Reject duplicate contentId, conflicting chapterTitle, and broken internal refs
  const brokenIntegrityPack = validateKnowledgeContentPack({
    schemaVersion: '1.0',
    packId: 'broken-pack',
    packTitle: 'بسته ناسازگار',
    domainId: 'budget-training',
    contentVersion: '1.0.0',
    lastReviewedAt: '1405/01/15',
    lessons: [
      {
        contentId: 'dup-id',
        courseId: 'c1',
        chapterId: 'ch-1',
        chapterTitle: 'فصل اول الف',
        lessonId: 'l1',
        title: 'درس ۱',
        termIds: ['nonexistent-term'],
        relatedLessonIds: ['nonexistent-lesson'],
      },
      {
        contentId: 'dup-id',
        courseId: 'c1',
        chapterId: 'ch-1',
        chapterTitle: 'فصل اول ب (متفاوت)',
        lessonId: 'l2',
        title: 'درس ۲',
      },
    ],
  });
  assert.equal(brokenIntegrityPack.valid, false);
  assert.ok(brokenIntegrityPack.errors.some((e) => e.includes('contentId')));
  assert.ok(brokenIntegrityPack.errors.some((e) => e.includes('chapterTitle')));
  assert.ok(brokenIntegrityPack.errors.some((e) => e.includes('termIds')));
  assert.ok(brokenIntegrityPack.errors.some((e) => e.includes('relatedLessonIds')));
  pass('Rejects duplicate contentId, conflicting chapterTitle per course, and broken term/lesson references');

  // 2d. Valid synthetic pack with formulas, tables, bar/donut charts, and two courses sharing ch-1
  const syntheticPackV1Raw = {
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
        courseTitle: 'دوره اول بودجه',
        chapterId: 'ch-1',
        chapterTitle: 'فصل یک: کلیات بودجه',
        chapterOrder: 1,
        sectionId: 'sec-1',
        sectionTitle: 'بخش اول',
        sectionOrder: 1,
        lessonId: 'l-1',
        lessonOrder: 1,
        title: 'کدگذاری بودجه و برآورد اولیه',
        introduction: 'تعریف تست برای آزمون ساختار صفحه درس.',
        fullContent: 'توضیح کامل تستی درباره برنامه‌ریزی و کدگذاری سالانه.',
        learningObjectives: ['هدف یک'],
        executionSteps: ['گام یک', 'گام دو'],
        practicalExamples: [
          { id: 'ex-1', title: 'مثال تست', scenario: 'سناریو', solutionOrOutcome: 'نتیجه' },
        ],
        tables: [
          {
            id: 't-1',
            title: 'جدول سرفصل تملک دارایی',
            headers: ['کد', 'شرح'],
            rows: [['201', 'تملک دارایی سرمایه‌ای']],
          },
        ],
        charts: [
          {
            id: 'c-1',
            title: 'نمودار ترکیب اعتبار عمرانی',
            chartType: 'donut',
            items: [
              { label: 'عمرانی', value: 65, unit: '%' },
              { label: 'جاری', value: 35, unit: '%' },
            ],
          },
        ],
        formulas: [
          {
            id: 'fm-1',
            title: 'درصد تحقق بودجه',
            expression: 'RealizationRate = (ActualSpent / ApprovedBudget) * 100',
            variables: [
              { symbol: 'ActualSpent', description: 'عملکرد واقعی ریالی' },
              { symbol: 'ApprovedBudget', description: 'اعتبار مصوب سالانه' },
            ],
            exampleCalculation: '(750 / 1000) * 100 = 75%',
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
        courseId: 'course-b-2',
        courseTitle: 'دوره دوم بودجه',
        chapterId: 'ch-1', // Same chapterId in a DIFFERENT course!
        chapterTitle: 'فصل یک دوره دوم: پایش',
        chapterOrder: 1,
        sectionId: 'sec-1',
        sectionTitle: 'بخش اول',
        sectionOrder: 1,
        lessonId: 'l-1',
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
    learningPaths: [
      {
        id: 'lp-test-1',
        title: 'مسیر تست بودجه',
        description: 'توضیح مسیر تست',
        domainId: 'budget-training',
        targetAudience: 'کارشناسان',
        lessonContentIds: ['test-b-01', 'test-b-02'],
      },
    ],
  };

  const validV1 = validateKnowledgeContentPack(syntheticPackV1Raw);
  assert.equal(validV1.valid, true, `Valid pack failed: ${validV1.errors.join(' | ')}`);
  assert.ok(validV1.pack);
  assert.equal(validV1.pack.lessons.length, 2);
  assert.equal(validV1.pack.lessons[0].formulas?.length, 1);
  pass('Validates & normalizes complete pack including formulas, donut charts, tables, glossary, and paths');

  // 2e. Cross-pack collision & built-in collision guards
  const crossPackCollision = validateKnowledgeContentPack(
    {
      ...syntheticPackV1Raw,
      packId: 'another-pack-02',
    },
    { existingPacks: [validV1.pack], allowSamePackIdUpdate: true }
  );
  assert.equal(crossPackCollision.valid, false);
  assert.ok(crossPackCollision.errors.some((e) => e.includes('test-b-01')));
  assert.ok(crossPackCollision.errors.some((e) => e.includes('term-test-01')));

  const builtInCollision = validateKnowledgeContentPack(syntheticPackV1Raw, {
    builtInPacks: [validV1.pack],
  });
  assert.equal(builtInCollision.valid, false);
  assert.ok(builtInCollision.errors.some((e) => e.includes('[packId]')));
  pass('Cross-pack contentId/termId collision and built-in pack overwrite guards verified');

  // ==================== 3. Hierarchy, Glossary, and Search Upgrades (Section F) ====================
  console.log('3) Testing hierarchy, Persian/Arabic/ZWNJ search, course/chapter scoping, and table/chart/formula indexing...');
  const hierarchy = buildDomainHierarchy(validV1.pack.lessons, 'budget-training');
  assert.equal(hierarchy.length, 2, 'Two distinct courses expected');
  const unifiedGlossary = buildUnifiedGlossary([validV1.pack], validV1.pack.lessons, []);
  assert.deepEqual(unifiedGlossary[0].relatedLessonIds, ['test-b-01']);
  const unifiedPaths = buildUnifiedLearningPaths([validV1.pack], validV1.pack.lessons);
  assert.ok(unifiedPaths.some((p) => p.id === 'lp-test-1' && p.lessonContentIds.length === 2));

  // Arabic ك/ي + ZWNJ search
  const arabicSearch = searchKnowledgeCenter('كدگذاري', {
    lessons: validV1.pack.lessons,
    terms: unifiedGlossary,
    notes: [],
  });
  assert.equal(arabicSearch.lessons.length, 1);
  assert.equal(arabicSearch.lessons[0].lesson.contentId, 'test-b-01');

  const zwnjSearch = searchKnowledgeCenter('برنامه ریزی', {
    lessons: validV1.pack.lessons,
    terms: unifiedGlossary,
    notes: [],
  });
  assert.equal(zwnjSearch.lessons.length, 1, 'Space-separated query must match ZWNJ text');

  // Course filter + Course-scoped chapterId (both courses have chapterId='ch-1')
  const course2Only = searchKnowledgeCenter(
    'تخصیص',
    { lessons: validV1.pack.lessons, terms: unifiedGlossary, notes: [] },
    { domainId: 'budget-training', courseId: 'course-b-2' }
  );
  assert.equal(course2Only.lessons.length, 1);
  assert.equal(course2Only.lessons[0].lesson.contentId, 'test-b-02');

  const scopedCh1Course1 = searchKnowledgeCenter(
    'تخصیص',
    { lessons: validV1.pack.lessons, terms: unifiedGlossary, notes: [] },
    {
      domainId: 'budget-training',
      chapterId: buildScopedChapterKey('course-b-1', 'ch-1'),
    }
  );
  assert.equal(scopedCh1Course1.lessons.length, 1);
  assert.equal(
    scopedCh1Course1.lessons[0].lesson.contentId,
    'test-b-01',
    'Course-scoped chapterId must NOT collide with ch-1 of course-b-2'
  );

  // Table, Chart, and Formula search indexing
  const tableHit = searchKnowledgeCenter('تملک دارایی سرمایه‌ای', {
    lessons: validV1.pack.lessons,
    terms: [],
    notes: [],
  });
  assert.equal(tableHit.lessons.length, 1);
  assert.ok(tableHit.lessons[0].matchedIn.includes('جداول'));

  const chartHit = searchKnowledgeCenter('ترکیب اعتبار عمرانی', {
    lessons: validV1.pack.lessons,
    terms: [],
    notes: [],
  });
  assert.equal(chartHit.lessons.length, 1);
  assert.ok(chartHit.lessons[0].matchedIn.includes('نمودارها'));

  const formulaHit = searchKnowledgeCenter('RealizationRate', {
    lessons: validV1.pack.lessons,
    terms: [],
    notes: [],
  });
  assert.equal(formulaHit.lessons.length, 1);
  assert.ok(formulaHit.lessons[0].matchedIn.includes('فرمول‌ها'));

  const related = getRelatedLessons(validV1.pack.lessons[0], validV1.pack.lessons);
  assert.equal(related.length, 1);
  assert.equal(related[0].contentId, 'test-b-02');
  pass('Arabic/ZWNJ search, course filter, course-scoped chapterId, and table/chart/formula indexing verified');

  // ==================== 4. Pack Replacement Diff & Safe Delete Impact (Section D) ====================
  console.log('4) Testing version comparison, pack replacement diff, and delete impact (Section D)...');
  assert.ok(compareContentVersions('1.2.0', '1.0.0') > 0);
  assert.ok(compareContentVersions('0.9.5', '1.0.0') < 0);
  assert.equal(compareContentVersions('1.0', '1.0.0'), 0);

  const packV2 = validateKnowledgeContentPack({
    ...syntheticPackV1Raw,
    contentVersion: '1.1.0',
    lessons: [
      {
        ...syntheticPackV1Raw.lessons[0],
        title: 'کدگذاری بودجه (نسخه ویرایش‌شده)',
        relatedLessonIds: [],
      },
    ],
    learningPaths: [
      {
        ...syntheticPackV1Raw.learningPaths[0],
        lessonContentIds: ['test-b-01'],
      },
    ],
  });
  assert.equal(packV2.valid, true);
  assert.ok(packV2.pack);

  const sampleUserState = {
    notes: [
      {
        id: 'n-affected',
        lessonContentId: 'test-b-02',
        lessonTitle: 'کنترل انحراف بودجه',
        domainId: 'budget-training' as const,
        title: 'یادداشت انحراف',
        body: 'متن',
        tags: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    favorites: [
      {
        id: 'lesson:test-b-02',
        targetType: 'lesson' as const,
        targetId: 'test-b-02',
        title: 'کنترل انحراف بودجه',
        domainId: 'budget-training' as const,
        addedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    bookmarks: [
      {
        lessonContentId: 'test-b-02',
        lessonTitle: 'کنترل انحراف بودجه',
        domainId: 'budget-training' as const,
        sectionAnchor: 'introduction',
        sectionLabel: 'مقدمه',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    history: [
      {
        lessonContentId: 'test-b-02',
        lessonTitle: 'کنترل انحراف بودجه',
        courseTitle: 'دوره دوم بودجه',
        chapterTitle: 'فصل یک',
        domainId: 'budget-training' as const,
        lastVisitedAt: '2026-01-01T00:00:00.000Z',
        visitCount: 1,
      },
    ],
  };

  const upgradeDiff = analyzePackReplacementDiff(validV1.pack, packV2.pack, sampleUserState);
  assert.equal(upgradeDiff.isDowngrade, false);
  assert.deepEqual(upgradeDiff.updatedLessonIds, ['test-b-01']);
  assert.deepEqual(upgradeDiff.removedLessonIds, ['test-b-02']);
  assert.equal(upgradeDiff.affectedNotesCount, 1);
  assert.equal(upgradeDiff.affectedBookmarksCount, 1);

  const downgradeDiff = analyzePackReplacementDiff(packV2.pack, validV1.pack, sampleUserState);
  assert.equal(downgradeDiff.isDowngrade, true, 'Must detect downgrade when incoming < existing');

  const delImpact = analyzePackDeleteImpact(validV1.pack, sampleUserState);
  assert.equal(delImpact.lessonCount, 2);
  assert.equal(delImpact.affectedNotesCount, 1);
  assert.equal(delImpact.affectedFavoritesCount, 1);
  pass('Version diff, downgrade detection, and delete impact calculations verified');

  // ==================== 5. Isolated IndexedDB v2 Persistence & Dual Backup/Restore (Sections A & I) ====================
  console.log('5) Testing isolated IndexedDB v2, dual-mode Export, and Atomic Restore with all 3 conflict policies...');
  assert.equal(KNOWLEDGE_DB_NAME, 'daftar_fani_knowledge_center_v1');
  assert.equal(KNOWLEDGE_DB_VERSION, 2);
  await clearKnowledgeIndexedDb();
  setKnowledgeIndexedDbDisabledForTest(false);

  await saveKnowledgeNote({
    id: 'note-test-1',
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    domainId: 'budget-training',
    title: 'یادداشت اصلی',
    body: 'متن نسخه اول یادداشت',
    tags: ['آزمون'],
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-10T10:00:00.000Z',
  });
  assert.equal(
    await toggleKnowledgeFavorite({
      id: 'lesson:test-b-01',
      targetType: 'lesson',
      targetId: 'test-b-01',
      title: 'کدگذاری بودجه',
      domainId: 'budget-training',
      addedAt: '2026-01-10T10:00:00.000Z',
    }),
    true
  );
  await saveKnowledgeBookmark({
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    domainId: 'budget-training',
    sectionAnchor: 'execution-steps',
    sectionLabel: 'مراحل و روش اجرا',
    updatedAt: '2026-01-10T10:00:00.000Z',
  });
  await recordKnowledgeLessonVisit({
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    courseTitle: 'دوره اول بودجه',
    chapterTitle: 'فصل یک: کلیات بودجه',
    domainId: 'budget-training',
  });
  const immediateRepeat = await recordKnowledgeLessonVisit({
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    courseTitle: 'دوره اول بودجه',
    chapterTitle: 'فصل یک: کلیات بودجه',
    domainId: 'budget-training',
  });
  assert.equal(immediateRepeat.visitCount, 1, 'Immediate duplicate visit (<800ms) must be deduplicated');
  await new Promise((r) => setTimeout(r, 850));
  const secondVisit = await recordKnowledgeLessonVisit({
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    courseTitle: 'دوره اول بودجه',
    chapterTitle: 'فصل یک: کلیات بودجه',
    domainId: 'budget-training',
  });
  assert.equal(secondVisit.visitCount, 2, 'Visit after 800ms dedup window must increment visitCount cleanly');

  await saveCustomGlossaryTerm({
    id: 'user-term-1',
    persianTerm: 'برنامه عملیاتی',
    englishTerm: 'Operational Plan',
    shortDefinition: 'تعریف کوتاه نسخه اول',
    detailedExplanation: '',
    domainId: 'planning-training',
    relatedLessonIds: ['test-b-01'],
    keywords: ['برنامه'],
    source: 'user',
    updatedAt: '2026-01-10T10:00:00.000Z',
  });
  await saveImportedContentPack(validV1.pack);

  // Dual export verification
  const personalBackup = await exportKnowledgeWorkspaceSnapshot('personal');
  assert.equal(personalBackup.schemaVersion, '1.1');
  assert.equal(personalBackup.backupType, 'personal');
  assert.equal(personalBackup.importedPacks, undefined, 'Personal backup must omit full importedPacks');
  assert.equal(personalBackup.packMeta?.length, 1, 'Personal backup must record packMeta summary');

  const fullBackup = await exportKnowledgeWorkspaceSnapshot('full');
  assert.equal(fullBackup.schemaVersion, '1.1');
  assert.equal(fullBackup.backupType, 'full');
  assert.equal(fullBackup.importedPacks?.length, 1, 'Full backup must include importedPacks');
  assert.equal(fullBackup.notes.length, 1);
  pass('Dual-mode Export (personal vs full) verified');

  // Pack deletion must NEVER delete personal notes or favorites
  await deleteImportedContentPack('test-pack-budget-01');
  const afterPackDel = await loadAllKnowledgeStorage();
  assert.equal(afterPackDel.importedPacks.length, 0);
  assert.equal(afterPackDel.notes.length, 1, 'Personal notes must survive pack deletion untouched');
  assert.equal(afterPackDel.favorites.length, 1, 'Favorites must survive pack deletion untouched');
  pass('Pack deletion verified non-destructive to user personal notes and study records');

  // Invalid backup preview rejection
  const badPreview = await previewKnowledgeBackupRestore({ schemaVersion: '9.9', notes: [] });
  assert.equal(badPreview.valid, false);
  assert.ok(badPreview.errors.length > 0);

  // Clean DB full restore
  await clearKnowledgeIndexedDb();
  const cleanPreview = await previewKnowledgeBackupRestore(fullBackup);
  assert.equal(cleanPreview.valid, true);
  assert.equal(cleanPreview.categories.notes.newCount, 1);
  assert.equal(cleanPreview.categories.importedPacks.newCount, 1);
  const cleanRestore = await executeKnowledgeBackupRestore(cleanPreview, 'skip');
  assert.equal(cleanRestore.ok, true);
  assert.equal(cleanRestore.appliedCounts.added, 6);

  // Duplicate preview check
  const dupPreview = await previewKnowledgeBackupRestore(fullBackup);
  assert.equal(dupPreview.totals.duplicateCount, 6);
  assert.equal(dupPreview.totals.conflictCount, 0);

  // Conflict resolution tests: skip, keep-both, overwrite
  await saveKnowledgeNote({
    id: 'note-test-1',
    lessonContentId: 'test-b-01',
    lessonTitle: 'کدگذاری بودجه',
    domainId: 'budget-training',
    title: 'یادداشت ویرایش‌شده محلی',
    body: 'متن تغییر یافته محلی',
    tags: ['محلی'],
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-02-01T10:00:00.000Z',
  });

  const conflictPreview = await previewKnowledgeBackupRestore(personalBackup);
  assert.equal(conflictPreview.categories.notes.conflictCount, 1);

  // Policy 1: skip
  const skipRes = await executeKnowledgeBackupRestore(conflictPreview, 'skip');
  assert.equal(skipRes.ok, true);
  assert.equal(skipRes.appliedCounts.skippedConflicts, 1);
  assert.equal(
    (await loadAllKnowledgeStorage()).notes.find((n) => n.id === 'note-test-1')?.title,
    'یادداشت ویرایش‌شده محلی'
  );

  // Policy 2: keep-both
  const keepBothPreview = await previewKnowledgeBackupRestore(personalBackup);
  const keepBothRes = await executeKnowledgeBackupRestore(keepBothPreview, 'keep-both');
  assert.equal(keepBothRes.ok, true);
  assert.equal(keepBothRes.appliedCounts.keptBoth, 1);
  assert.equal((await loadAllKnowledgeStorage()).notes.length, 2);

  // Policy 3: overwrite
  const overwritePreview = await previewKnowledgeBackupRestore(personalBackup);
  const overwriteRes = await executeKnowledgeBackupRestore(overwritePreview, 'overwrite');
  assert.equal(overwriteRes.ok, true);
  assert.equal(overwriteRes.appliedCounts.overwritten, 1);
  assert.equal(
    (await loadAllKnowledgeStorage()).notes.find((n) => n.id === 'note-test-1')?.title,
    'یادداشت اصلی'
  );
  pass('Atomic Restore preview & all 3 conflict policies (skip, keep-both, overwrite) verified');

  // ==================== 6. Zero Split-Brain & Explicit QuotaExceededError (Section B) ====================
  console.log('6) Testing localStorage fallback, QuotaExceededError propagation, and safe migration to IndexedDB...');
  mockLocalStorage.clear();
  mockSessionStorage.clear();
  await clearKnowledgeIndexedDb();

  // Simulate IndexedDB outage
  setKnowledgeIndexedDbDisabledForTest(true);
  await saveKnowledgeNote({
    id: 'fb-note-1',
    lessonContentId: null,
    domainId: 'planning-training',
    title: 'یادداشت ثبت‌شده در حالت جایگزین',
    body: 'ذخیره در localStorage هنگام قطعی IndexedDB',
    tags: ['اضطراری'],
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
  });
  await saveCustomGlossaryTerm({
    id: 'fb-term-1',
    persianTerm: 'زمان‌بندی مبنا',
    englishTerm: 'Baseline Schedule',
    shortDefinition: 'برنامه مصوب مبنا',
    detailedExplanation: '',
    domainId: 'planning-training',
    relatedLessonIds: [],
    keywords: ['مبنا'],
    source: 'user',
    updatedAt: '2026-03-01T10:00:00.000Z',
  });

  const fbLoaded = await loadAllKnowledgeStorage();
  assert.equal(fbLoaded.storageBackend, 'localstorage');
  assert.equal(fbLoaded.notes.length, 1);
  assert.equal(fbLoaded.customTerms.length, 1);
  assert.ok(mockLocalStorage.getItem(KNOWLEDGE_FALLBACK_STORAGE_KEY) !== null);

  // Verify QuotaExceededError is explicitly thrown, NEVER silently swallowed
  mockLocalStorage.throwQuotaOnSet = true;
  let caughtQuota = false;
  try {
    await saveKnowledgeNote({
      id: 'fb-note-quota',
      lessonContentId: null,
      title: 'یادداشت بیش از ظرفیت',
      body: 'تست سرریز ظرفیت',
      tags: [],
      createdAt: '2026-03-01T11:00:00.000Z',
      updatedAt: '2026-03-01T11:00:00.000Z',
    });
  } catch (err) {
    assert.ok(err instanceof KnowledgeStorageError);
    assert.equal(err.code, 'QUOTA_EXCEEDED');
    caughtQuota = true;
  }
  mockLocalStorage.throwQuotaOnSet = false;
  assert.equal(caughtQuota, true, 'QuotaExceededError MUST propagate as KnowledgeStorageError');
  pass('Fallback writes and explicit QuotaExceededError propagation verified');

  // Simulate IndexedDB recovery -> detect pending fallback -> safely migrate without duplicates -> clear fallback
  setKnowledgeIndexedDbDisabledForTest(false);
  const pendingBefore = inspectFallbackPendingData();
  assert.equal(pendingBefore.hasPending, true);
  assert.equal(pendingBefore.recordCount, 2);

  const recoveredHealth = await loadAllKnowledgeStorage();
  assert.equal(recoveredHealth.storageBackend, 'indexeddb');
  assert.equal(recoveredHealth.health.hasPendingFallbackData, true);
  assert.equal(recoveredHealth.health.fallbackRecordCount, 2);

  const migRes = await migrateFallbackToIndexedDb();
  assert.equal(migRes.ok, true, `Migration failed: ${migRes.error}`);
  assert.equal(migRes.summary?.totalMigrated, 2);
  assert.equal(
    mockLocalStorage.getItem(KNOWLEDGE_FALLBACK_STORAGE_KEY),
    null,
    'Fallback key must be cleared ONLY after IndexedDB commit verification'
  );

  const afterMigration = await loadAllKnowledgeStorage();
  assert.equal(afterMigration.health.hasPendingFallbackData, false);
  assert.equal(afterMigration.notes.length, 1);
  assert.equal(afterMigration.notes[0].id, 'fb-note-1');
  assert.equal(afterMigration.customTerms.length, 1);
  assert.equal(afterMigration.customTerms[0].id, 'fb-term-1');

  // Cleanup CRUD checks
  await deleteKnowledgeNote('fb-note-1');
  await deleteCustomGlossaryTerm('fb-term-1');
  await deleteKnowledgeBookmark('nonexistent');
  assert.equal((await loadAllKnowledgeStorage()).notes.length, 0);
  pass('Split-Brain detection, atomic IndexedDB reconciliation, post-commit verification, and fallback cleanup verified');

  // ==================== 7. Online Search Privacy Boundary ====================
  console.log('7) Testing Online Search URL builders & privacy boundary...');
  const googleUrl = buildGoogleSearchUrl('برنامه عملیاتی');
  assert.ok(googleUrl.startsWith('https://www.google.com/search?'));
  assert.equal(new URL(googleUrl).searchParams.get('q'), 'برنامه عملیاتی');
  assert.ok(!googleUrl.includes('یادداشت'));

  const chatGptUrl = buildChatGptStudyUrl('تخصیص اعتبار', 'آموزش بودجه');
  assert.ok(chatGptUrl.startsWith('https://chatgpt.com/?q='));
  const chatPrompt = new URL(chatGptUrl).searchParams.get('q') ?? '';
  assert.ok(chatPrompt.includes('تخصیص اعتبار'));
  assert.ok(chatPrompt.includes('آموزش بودجه'));
  pass('Online Search URL privacy boundary verified');

  console.log(
    `\nALL KNOWLEDGE CENTER HARDENING VERIFICATION CHECKS PASSED (${passedChecks}/${passedChecks} groups)!`
  );
}

runTests().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
