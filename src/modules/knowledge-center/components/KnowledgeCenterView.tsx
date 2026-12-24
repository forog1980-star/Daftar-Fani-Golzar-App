import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookA,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Compass,
  Database,
  FileSignature,
  FolderKanban,
  GraduationCap,
  HardHat,
  LayoutGrid,
  Library,
  Lock,
  Package,
  ReceiptText,
  RefreshCw,
  Search,
  Star,
  StickyNote,
  Wallet,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../../../utils/format';
import { useBackSubviewLayer } from '../../../utils/modalStack';
import { requestGlobalConfirm } from '../../../utils/globalConfirm';
import {
  BUILT_IN_CONTENT_PACKS,
  KNOWLEDGE_DOMAINS,
  buildDomainHierarchy,
  buildUnifiedGlossary,
  buildUnifiedLearningPaths,
  getDomainById,
} from '../registry';
import { buildScopedChapterKey, searchKnowledgeCenter } from '../searchEngine';
import {
  deleteCustomGlossaryTerm,
  deleteImportedContentPack,
  deleteKnowledgeBookmark,
  deleteKnowledgeNote,
  loadAllKnowledgeStorage,
  migrateFallbackToIndexedDb,
  recordKnowledgeLessonVisit,
  saveCustomGlossaryTerm,
  saveImportedContentPack,
  saveKnowledgeBookmark,
  saveKnowledgeNote,
  toggleKnowledgeFavorite,
} from '../storage';
import {
  GlossaryTerm,
  KnowledgeBookmark,
  KnowledgeContentPack,
  KnowledgeDomainDefinition,
  KnowledgeDomainId,
  KnowledgeFavorite,
  KnowledgeLesson,
  KnowledgeReadingHistoryEntry,
  KnowledgeStorageHealth,
  KnowledgeUserNote,
} from '../types';
import { ContentPackManagerModal } from './ContentPackManagerModal';
import { GlossaryView } from './GlossaryView';
import { LessonReaderView } from './LessonReaderView';
import { NotesAndStudyView, StudySubTab } from './NotesAndStudyView';
import { OnlineSearchBar } from './OnlineSearchBar';

type PrimaryView = 'home' | 'domains' | 'domain-detail' | 'search' | 'glossary' | 'study' | 'lesson';

interface KnowledgeCenterViewProps {
  onBackToHelp?: () => void;
}

const DOMAIN_ICON_MAP: Record<
  KnowledgeDomainDefinition['iconKey'],
  React.ComponentType<{ className?: string }>
> = {
  wallet: Wallet,
  'calendar-kanban': CalendarClock,
  'folder-kanban': FolderKanban,
  'file-signature': FileSignature,
  'hard-hat': HardHat,
  'receipt-text': ReceiptText,
  library: Library,
};

export const KnowledgeCenterView: React.FC<KnowledgeCenterViewProps> = ({ onBackToHelp }) => {
  const [view, setView] = useState<PrimaryView>('home');
  const [previousView, setPreviousView] = useState<PrimaryView>('home');
  const [selectedDomainId, setSelectedDomainId] = useState<KnowledgeDomainId>('budget-training');
  const [selectedLesson, setSelectedLesson] = useState<KnowledgeLesson | null>(null);
  const [isBlueprintPreview, setIsBlueprintPreview] = useState(false);
  const [selectedGlossaryTermId, setSelectedGlossaryTermId] = useState<string | null>(null);
  const [studyInitialSubTab, setStudyInitialSubTab] = useState<StudySubTab>('notes');
  const [packModalOpen, setPackModalOpen] = useState(false);

  const subviewBackLabel =
    view === 'lesson'
      ? 'بازگشت از صفحه درس'
      : view === 'domain-detail'
        ? 'بازگشت به فهرست موضوعات مرکز دانش'
        : 'بازگشت به صفحه اصلی مرکز دانش';

  useBackSubviewLayer(
    view !== 'home',
    () => {
      if (view === 'lesson') {
        setIsBlueprintPreview(false);
        setView(previousView === 'lesson' ? 'home' : previousView);
      } else if (view === 'domain-detail') {
        setView('domains');
      } else {
        setView('home');
      }
    },
    subviewBackLabel
  );

  // Global search state (with domain + course + course-scoped chapter filters, Section F)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchDomainFilter, setSearchDomainFilter] = useState<KnowledgeDomainId | 'all'>('all');
  const [searchCourseFilter, setSearchCourseFilter] = useState<string>('all');
  const [searchChapterFilter, setSearchChapterFilter] = useState<string>('all');

  // Local-First isolated state + Storage health (Section B)
  const [loadingStorage, setLoadingStorage] = useState(true);
  const [storageHealth, setStorageHealth] = useState<KnowledgeStorageHealth | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [migratingFallback, setMigratingFallback] = useState(false);
  const [migrationNotice, setMigrationNotice] = useState<string | null>(null);
  const [orphanNotice, setOrphanNotice] = useState<string | null>(null);

  const [notes, setNotes] = useState<KnowledgeUserNote[]>([]);
  const [favorites, setFavorites] = useState<KnowledgeFavorite[]>([]);
  const [bookmarks, setBookmarks] = useState<KnowledgeBookmark[]>([]);
  const [history, setHistory] = useState<KnowledgeReadingHistoryEntry[]>([]);
  const [customTerms, setCustomTerms] = useState<GlossaryTerm[]>([]);
  const [importedPacks, setImportedPacks] = useState<KnowledgeContentPack[]>([]);

  // Collapsible chapters in Domain Detail
  const [expandedChapters, setExpandedChapters] = useState<string[]>([]);

  const reloadStorage = async () => {
    const loaded = await loadAllKnowledgeStorage();
    setNotes(loaded.notes);
    setFavorites(loaded.favorites);
    setBookmarks(loaded.bookmarks);
    setHistory(loaded.history);
    setCustomTerms(loaded.customTerms);
    setImportedPacks(loaded.importedPacks);
    setStorageHealth(loaded.health);
  };

  useEffect(() => {
    let active = true;
    loadAllKnowledgeStorage()
      .then((loaded) => {
        if (!active) return;
        setNotes(loaded.notes);
        setFavorites(loaded.favorites);
        setBookmarks(loaded.bookmarks);
        setHistory(loaded.history);
        setCustomTerms(loaded.customTerms);
        setImportedPacks(loaded.importedPacks);
        setStorageHealth(loaded.health);
      })
      .catch((err) => {
        if (!active) return;
        setStorageError(
          err instanceof Error ? err.message : 'خطا در بارگذاری داده‌های محلی مرکز دانش.'
        );
      })
      .finally(() => {
        if (active) setLoadingStorage(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const allPacks = useMemo(() => {
    const map = new Map<string, KnowledgeContentPack>();
    for (const p of BUILT_IN_CONTENT_PACKS) map.set(p.packId, p);
    for (const p of importedPacks) map.set(p.packId, p);
    return Array.from(map.values());
  }, [importedPacks]);

  const allLessons = useMemo(() => {
    const map = new Map<string, KnowledgeLesson>();
    for (const pack of allPacks) {
      for (const lesson of pack.lessons) {
        map.set(lesson.contentId, lesson);
      }
    }
    return Array.from(map.values());
  }, [allPacks]);

  const lessonsById = useMemo(
    () => new Map(allLessons.map((l) => [l.contentId, l])),
    [allLessons]
  );

  const unifiedGlossary = useMemo(
    () => buildUnifiedGlossary(allPacks, allLessons, customTerms),
    [allPacks, allLessons, customTerms]
  );

  const termsById = useMemo(
    () => new Map(unifiedGlossary.map((t) => [t.id, t])),
    [unifiedGlossary]
  );

  const unifiedPaths = useMemo(
    () => buildUnifiedLearningPaths(allPacks, allLessons),
    [allPacks, allLessons]
  );

  const favoriteLessonIds = useMemo(
    () => new Set(favorites.filter((f) => f.targetType === 'lesson').map((f) => f.targetId)),
    [favorites]
  );

  const favoriteTermIds = useMemo(
    () => new Set(favorites.filter((f) => f.targetType === 'term').map((f) => f.targetId)),
    [favorites]
  );

  const bookmarksByLessonId = useMemo(
    () => new Map(bookmarks.map((b) => [b.lessonContentId, b])),
    [bookmarks]
  );

  const lessonCountByDomain = useMemo(() => {
    const counts = new Map<KnowledgeDomainId, number>();
    for (const l of allLessons) {
      counts.set(l.domainId, (counts.get(l.domainId) ?? 0) + 1);
    }
    return counts;
  }, [allLessons]);

  const availableCoursesForSearch = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of allLessons) {
      if (searchDomainFilter !== 'all' && l.domainId !== searchDomainFilter) continue;
      map.set(l.courseId, l.courseTitle);
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [allLessons, searchDomainFilter]);

  // Course-scoped chapter keys (`courseId::chapterId`) prevent cross-course chapter collisions (Section F)
  const availableChaptersForSearch = useMemo(() => {
    const map = new Map<string, { scopedKey: string; label: string }>();
    const multiCourse = availableCoursesForSearch.length > 1 && searchCourseFilter === 'all';
    for (const l of allLessons) {
      if (searchDomainFilter !== 'all' && l.domainId !== searchDomainFilter) continue;
      if (searchCourseFilter !== 'all' && l.courseId !== searchCourseFilter) continue;
      const scopedKey = buildScopedChapterKey(l.courseId, l.chapterId);
      if (!map.has(scopedKey)) {
        map.set(scopedKey, {
          scopedKey,
          label: multiCourse ? `${l.courseTitle} / ${l.chapterTitle}` : l.chapterTitle,
        });
      }
    }
    return Array.from(map.values());
  }, [allLessons, searchDomainFilter, searchCourseFilter, availableCoursesForSearch.length]);

  const searchResults = useMemo(
    () =>
      searchKnowledgeCenter(
        searchQuery,
        { lessons: allLessons, terms: unifiedGlossary, notes },
        {
          domainId: searchDomainFilter,
          courseId: searchCourseFilter,
          chapterId: searchChapterFilter,
        }
      ),
    [
      searchQuery,
      allLessons,
      unifiedGlossary,
      notes,
      searchDomainFilter,
      searchCourseFilter,
      searchChapterFilter,
    ]
  );

  const selectedDomain = getDomainById(selectedDomainId) ?? KNOWLEDGE_DOMAINS[0];
  const selectedDomainCourses = useMemo(
    () => buildDomainHierarchy(allLessons, selectedDomainId),
    [allLessons, selectedDomainId]
  );

  // ---------------- Safe Storage Mutation Wrapper (Section B) ----------------

  const runStorageAction = async (fn: () => Promise<void>) => {
    setStorageError(null);
    try {
      await fn();
      await reloadStorage();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'ذخیره اطلاعات در حافظه محلی مرکز دانش با خطا مواجه شد.';
      setStorageError(msg);
      throw err;
    }
  };

  const handleMigrateFallback = async () => {
    setMigratingFallback(true);
    setStorageError(null);
    setMigrationNotice(null);
    try {
      const res = await migrateFallbackToIndexedDb();
      if (!res.ok) {
        setStorageError(res.error || 'انتقال داده‌های حافظه جایگزین به IndexedDB ناموفق بود.');
        return;
      }
      await reloadStorage();
      const total = res.summary?.totalMigrated ?? 0;
      const skipped = res.summary?.skippedDuplicates ?? 0;
      setMigrationNotice(
        `ادغام ایمن داده‌های حافظه جایگزین در IndexedDB با موفقیت انجام شد (${toPersianDigits(total)} رکورد منتقل شد و ${toPersianDigits(skipped)} مورد تکراری رد شد).`
      );
    } catch (err) {
      setStorageError(
        err instanceof Error ? err.message : 'خطا هنگام ادغام داده‌های حافظه جایگزین.'
      );
    } finally {
      setMigratingFallback(false);
    }
  };

  // ---------------- Navigation & Study Handlers ----------------

  const openLesson = async (lesson: KnowledgeLesson) => {
    setOrphanNotice(null);
    setPreviousView(view === 'lesson' ? previousView : view);
    setSelectedLesson(lesson);
    setIsBlueprintPreview(false);
    setSelectedDomainId(lesson.domainId);
    setView('lesson');
    try {
      await recordKnowledgeLessonVisit({
        lessonContentId: lesson.contentId,
        lessonTitle: lesson.title,
        courseTitle: lesson.courseTitle,
        chapterTitle: lesson.chapterTitle,
        domainId: lesson.domainId,
      });
      await reloadStorage();
    } catch (err) {
      setStorageError(
        err instanceof Error ? err.message : 'ثبت سابقه مطالعه در حافظه محلی با خطا مواجه شد.'
      );
    }
  };

  const openLessonById = (lessonContentId: string) => {
    const found = lessonsById.get(lessonContentId);
    if (found) {
      openLesson(found);
    } else {
      setOrphanNotice(
        'این درس در بسته‌های محتوایی فعلی موجود نیست. یادداشت‌ها و سوابق شما حفظ شده‌اند و پس از بارگذاری مجدد بسته مربوطه دوباره فعال خواهند شد.'
      );
    }
  };

  const openLessonBlueprint = (domainId: KnowledgeDomainId) => {
    setOrphanNotice(null);
    setPreviousView(view);
    setSelectedDomainId(domainId);
    setSelectedLesson(null);
    setIsBlueprintPreview(true);
    setView('lesson');
  };

  const openDomain = (domain: KnowledgeDomainDefinition) => {
    if (domain.status !== 'active') return;
    setOrphanNotice(null);
    setSelectedDomainId(domain.id);
    const hierarchy = buildDomainHierarchy(allLessons, domain.id);
    const firstChapter = hierarchy[0]?.chapters[0]?.chapterId;
    setExpandedChapters(firstChapter ? [firstChapter] : []);
    setView('domain-detail');
  };

  const openGlossaryTerm = (termId: string) => {
    if (!termsById.has(termId)) {
      setOrphanNotice(
        'این اصطلاح در بسته‌های محتوایی فعلی موجود نیست. علاقه‌مندی شما حفظ شده و با بارگذاری مجدد بسته دوباره فعال می‌شود.'
      );
      return;
    }
    setOrphanNotice(null);
    setSelectedGlossaryTermId(termId);
    setView('glossary');
  };

  const openStudySubTab = (sub: StudySubTab) => {
    setOrphanNotice(null);
    setStudyInitialSubTab(sub);
    setView('study');
  };

  const handleToggleFavoriteLesson = async (lesson: KnowledgeLesson) => {
    const ok = await requestGlobalConfirm({
      kind: 'update',
      title: 'تأیید تغییر علاقه‌مندی‌ها',
      message: `آیا تغییر وضعیت علاقه‌مندی درس «${lesson.title}» را تأیید می‌کنید؟`,
    });
    if (!ok) return;
    await runStorageAction(() =>
      toggleKnowledgeFavorite({
        id: `lesson:${lesson.contentId}`,
        targetType: 'lesson',
        targetId: lesson.contentId,
        title: lesson.title,
        domainId: lesson.domainId,
        addedAt: new Date().toISOString(),
      }).then(() => undefined)
    );
  };

  const handleToggleFavoriteTerm = async (term: GlossaryTerm) => {
    const ok = await requestGlobalConfirm({
      kind: 'update',
      title: 'تأیید تغییر علاقه‌مندی‌ها',
      message: `آیا تغییر وضعیت علاقه‌مندی اصطلاح «${term.persianTerm}» را تأیید می‌کنید؟`,
    });
    if (!ok) return;
    await runStorageAction(() =>
      toggleKnowledgeFavorite({
        id: `term:${term.id}`,
        targetType: 'term',
        targetId: term.id,
        title: term.persianTerm,
        domainId: term.domainId,
        addedAt: new Date().toISOString(),
      }).then(() => undefined)
    );
  };

  const handleRemoveFavorite = async (fav: KnowledgeFavorite) => {
    const ok = await requestGlobalConfirm({
      kind: 'update',
      title: 'تأیید تغییر علاقه‌مندی‌ها',
      message: `آیا تغییر وضعیت علاقه‌مندی درس «${fav.title}» را تأیید می‌کنید؟`,
    });
    if (!ok) return;
    await runStorageAction(() => toggleKnowledgeFavorite(fav).then(() => undefined));
  };

  const handleSaveBookmark = async (
    lesson: KnowledgeLesson,
    sectionAnchor: string,
    sectionLabel: string
  ) => {
    const ok = await requestGlobalConfirm({
      kind: 'create',
      title: 'تأیید ثبت نشانک مطالعه',
      message: `آیا ثبت نشانک در بخش «${sectionLabel}» از درس «${lesson.title}» را تأیید می‌کنید؟`,
    });
    if (!ok) return;
    await runStorageAction(() =>
      saveKnowledgeBookmark({
        lessonContentId: lesson.contentId,
        lessonTitle: lesson.title,
        domainId: lesson.domainId,
        sectionAnchor,
        sectionLabel,
        updatedAt: new Date().toISOString(),
      })
    );
  };

  const handleDeleteBookmark = async (lessonContentId: string) => {
    const ok = await requestGlobalConfirm({
      kind: 'delete',
      title: 'تأیید حذف نشانک',
      message: 'آیا از حذف این نشانک مطالعه اطمینان دارید؟',
      danger: true,
    });
    if (!ok) return;
    await runStorageAction(() => deleteKnowledgeBookmark(lessonContentId));
  };

  const handleSaveNote = async (note: KnowledgeUserNote) => {
    const ok = await requestGlobalConfirm({
      kind: 'update',
      title: 'تأیید ثبت یادداشت',
      message: `آیا ذخیره یادداشت «${note.title || note.lessonTitle || 'یادداشت مطالعه'}» را تأیید می‌کنید؟`,
    });
    if (!ok) return;
    await runStorageAction(() => saveKnowledgeNote(note));
  };

  const handleDeleteNote = async (noteId: string) => {
    const ok = await requestGlobalConfirm({
      kind: 'delete',
      title: 'تأیید حذف یادداشت',
      message: 'آیا از حذف این یادداشت اطمینان دارید؟',
      danger: true,
    });
    if (!ok) return;
    await runStorageAction(() => deleteKnowledgeNote(noteId));
  };

  const handleSaveCustomTerm = async (term: GlossaryTerm) => {
    const ok = await requestGlobalConfirm({
      kind: 'update',
      title: 'تأیید ثبت اصطلاح تخصصی',
      message: `آیا ثبت یا ویرایش اصطلاح «${term.persianTerm}» را تأیید می‌کنید؟`,
    });
    if (!ok) return;
    await runStorageAction(() => saveCustomGlossaryTerm(term));
  };

  const handleDeleteCustomTerm = async (termId: string) => {
    const ok = await requestGlobalConfirm({
      kind: 'delete',
      title: 'تأیید حذف اصطلاح تخصصی',
      message: 'آیا از حذف این اصطلاح شخصی از واژه‌نامه اطمینان دارید؟',
      danger: true,
    });
    if (!ok) return;
    await runStorageAction(() => deleteCustomGlossaryTerm(termId));
  };

  const handleInstallPack = async (pack: KnowledgeContentPack) => {
    const ok = await requestGlobalConfirm({
      kind: 'create',
      title: 'تأیید نصب بسته آموزشی',
      message: `آیا نصب یا به‌روزرسانی بسته آموزشی «${pack.packTitle}» را تأیید می‌کنید؟`,
    });
    if (!ok) return;
    await runStorageAction(() => saveImportedContentPack(pack));
    // Refresh selectedLesson if it was updated by replacement
    if (selectedLesson) {
      const updated = pack.lessons.find((l) => l.contentId === selectedLesson.contentId);
      if (updated) {
        setSelectedLesson(updated);
      }
    }
  };

  const handleDeleteImportedPack = async (packId: string) => {
    const packBeingDeleted = importedPacks.find((p) => p.packId === packId);
    const ok = await requestGlobalConfirm({
      kind: 'delete',
      title: 'تأیید حذف بسته آموزشی',
      message: `آیا از حذف بسته آموزشی «${packBeingDeleted?.packTitle ?? packId}» اطمینان دارید؟`,
      danger: true,
    });
    if (!ok) return;
    const deletedLessonIds = new Set(packBeingDeleted?.lessons.map((l) => l.contentId) ?? []);

    await runStorageAction(() => deleteImportedContentPack(packId));

    // Reset stale search filters & exit active lesson if it belonged to deleted pack (Section D & F)
    setSearchCourseFilter('all');
    setSearchChapterFilter('all');
    if (selectedLesson && deletedLessonIds.has(selectedLesson.contentId)) {
      setSelectedLesson(null);
      setIsBlueprintPreview(false);
      setView('home');
    }
  };

  const navItems: {
    id: PrimaryView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'home', label: 'صفحه اصلی', icon: GraduationCap },
    { id: 'domains', label: 'دسته‌بندی موضوعات', icon: LayoutGrid },
    { id: 'search', label: 'جست‌وجوی سراسری', icon: Search },
    { id: 'glossary', label: 'واژه‌نامه تخصصی', icon: BookA },
    { id: 'study', label: 'یادداشت‌ها و مطالعه', icon: StickyNote },
  ];

  const activeNavId: PrimaryView =
    view === 'domain-detail' ? 'domains' : view === 'lesson' ? 'domains' : view;

  return (
    <div className="space-y-5">
      {/* Unified Header Shell */}
      <header className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {onBackToHelp && (
                <button
                  type="button"
                  onClick={onBackToHelp}
                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#EAE6DC] transition-colors cursor-pointer"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>راهنمای نرم‌افزار</span>
                </button>
              )}
              <div className="flex items-center gap-2">
                <GraduationCap className="h-5 w-5 text-[#B99A62]" />
                <h1 className="text-base sm:text-lg font-extrabold text-[#1D3250]">
                  مرکز دانش و آموزش دفتر فنی
                </h1>
              </div>
            </div>
            <p className="text-xs leading-6 text-[#5B6573] max-w-3xl">
              دانشنامه و سامانه آموزشی تخصصی و قابل توسعه برای مطالعه، جست‌وجو، واژه‌نامه و یادداشت‌برداری حوزه‌های بودجه، برنامه‌ریزی و سایر تخصص‌های دفتر فنی.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setPackModalOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3.5 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] transition-colors cursor-pointer"
          >
            <Package className="h-3.5 w-3.5 text-[#2E524E]" />
            <span>بسته‌های محتوایی ({toPersianDigits(allPacks.length)})</span>
          </button>
        </div>

        {/* Clean Navigation */}
        <nav
          aria-label="بخش‌های مرکز دانش و آموزش"
          className="flex flex-wrap items-center gap-1 border-t border-[#EFECE4] pt-2"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNavId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  setIsBlueprintPreview(false);
                  setOrphanNotice(null);
                }}
                className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#243B5A] text-[#FAF8F3]'
                    : 'text-[#4A5568] hover:bg-[#FAF8F3] hover:text-[#1D3250]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Storage Health / Split-Brain Reconciliation / Explicit Error Banners (Section B) */}
      {storageHealth?.activeBackend === 'localstorage' && (
        <div className="flex items-start gap-2.5 rounded-[var(--app-radius)] border border-[#E5D5A8] bg-[#FBF7EE] p-3.5 text-xs text-[#7A5E21]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="leading-6">
            <strong>حالت حافظه جایگزین فعال است:</strong> پایگاه داده محلی IndexedDB در این مرورگر در دسترس نیست و داده‌ها موقتاً در localStorage (با ظرفیت محدود) نگهداری می‌شوند. توصیه می‌شود از بخش «یادداشت‌ها و مطالعه» فایل پشتیبان JSON تهیه کنید.
          </div>
        </div>
      )}

      {storageHealth?.activeBackend === 'indexeddb' && storageHealth.hasPendingFallbackData && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--app-radius)] border border-[#C8B07B] bg-[#FBF7EE] p-3.5 text-xs text-[#6B531F]">
          <div className="flex items-start gap-2">
            <Database className="mt-0.5 h-4 w-4 shrink-0 text-[#8A6D2D]" />
            <div className="leading-6 tabular-nums">
              <strong>داده‌های ثبت‌شده در حافظه جایگزین شناسایی شدند:</strong> تعداد{' '}
              {toPersianDigits(storageHealth.fallbackRecordCount)} رکورد در حافظه جایگزین مرورگر ذخیره شده است که می‌توانید آن‌ها را بدون ایجاد تکرار با IndexedDB ادغام کنید.
            </div>
          </div>
          <button
            type="button"
            disabled={migratingFallback}
            onClick={handleMigrateFallback}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#243B5A] px-3.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${migratingFallback ? 'animate-spin' : ''}`} />
            <span>
              {migratingFallback
                ? 'در حال ادغام ایمن...'
                : 'ادغام ایمن داده‌های حافظه جایگزین در IndexedDB'}
            </span>
          </button>
        </div>
      )}

      {migrationNotice && (
        <div className="flex items-start justify-between gap-2 rounded-[var(--app-radius)] border border-[#C6DFD7] bg-[#F2F8F5] p-3.5 text-xs text-[#2E524E]">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="leading-6">{migrationNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setMigrationNotice(null)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
            aria-label="بستن اعلان"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {orphanNotice && (
        <div className="flex items-start justify-between gap-2 rounded-[var(--app-radius)] border border-[#E5D5A8] bg-[#FBF7EE] p-3.5 text-xs text-[#7A5E21]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="leading-6">{orphanNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setOrphanNotice(null)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
            aria-label="بستن اعلان"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {storageError && (
        <div className="flex items-start justify-between gap-2 rounded-[var(--app-radius)] border border-[#EAD4D4] bg-[#FDF7F7] p-3.5 text-xs text-[#8E3535]">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="leading-6">{storageError}</span>
          </div>
          <button
            type="button"
            onClick={() => setStorageError(null)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
            aria-label="بستن خطا"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ==================== VIEW: LESSON READER ==================== */}
      {view === 'lesson' && (selectedLesson || isBlueprintPreview) && (
        <LessonReaderView
          lesson={selectedLesson}
          domainTitle={selectedDomain.title}
          courses={selectedDomainCourses}
          allLessons={allLessons}
          allTerms={unifiedGlossary}
          lessonNotes={
            selectedLesson
              ? notes.filter((n) => n.lessonContentId === selectedLesson.contentId)
              : []
          }
          isFavorite={selectedLesson ? favoriteLessonIds.has(selectedLesson.contentId) : false}
          bookmark={
            selectedLesson ? bookmarksByLessonId.get(selectedLesson.contentId) ?? null : null
          }
          onBack={() => {
            setIsBlueprintPreview(false);
            setView(previousView === 'lesson' ? 'home' : previousView);
          }}
          onSelectLesson={openLesson}
          onSelectTerm={openGlossaryTerm}
          onToggleFavorite={handleToggleFavoriteLesson}
          onSaveBookmark={handleSaveBookmark}
          onDeleteBookmark={handleDeleteBookmark}
          onSaveNote={handleSaveNote}
          onDeleteNote={handleDeleteNote}
        />
      )}

      {/* ==================== VIEW: HOME ==================== */}
      {view === 'home' && (
        <div className="space-y-5">
          {/* Global Search Bar */}
          <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-[#2E524E]" />
                <h2 className="text-sm font-bold text-[#1D3250]">جست‌وجوی سراسری مطالب مرکز دانش</h2>
              </div>
              <div className="text-[11px] text-[#667180] tabular-nums">
                {toPersianDigits(allLessons.length)} درس · {toPersianDigits(unifiedGlossary.length)}{' '}
                اصطلاح · {toPersianDigits(notes.length)} یادداشت شخصی
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setView('search');
              }}
              className="flex flex-col gap-2.5 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#788290]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جست‌وجو در عنوان و متن درس‌ها، جداول، نمودارها، فرمول‌ها، اصطلاحات و یادداشت‌های شخصی..."
                  aria-label="جست‌وجوی سراسری مرکز دانش"
                  className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] pr-9 pl-9 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute left-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[#788290] hover:bg-[#E8E5DE] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#243B5A] px-5 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] transition-colors cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" />
                <span>جست‌وجوی پیشرفته</span>
              </button>
            </form>

            {/* Instant live summary when user types on Home */}
            {searchQuery.trim().length > 0 && (
              <div className="rounded-xl border border-[#EFECE4] bg-[#FAF8F3] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#1D3250] tabular-nums">
                    {toPersianDigits(searchResults.totalCount)} نتیجه یافت شد (
                    {toPersianDigits(searchResults.lessons.length)} درس ·{' '}
                    {toPersianDigits(searchResults.terms.length)} اصطلاح ·{' '}
                    {toPersianDigits(searchResults.notes.length)} یادداشت)
                  </span>
                  <button
                    type="button"
                    onClick={() => setView('search')}
                    className="font-medium text-[#2E524E] hover:underline cursor-pointer"
                  >
                    مشاهده نتایج با فیلتر موضوع، دوره و فصل
                  </button>
                </div>

                {searchResults.lessons.slice(0, 3).map((r) => (
                  <button
                    key={r.lesson.contentId}
                    type="button"
                    onClick={() => openLesson(r.lesson)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#FFFFFF] border border-[#E8E4DA] px-3 py-2 text-right text-xs hover:border-[#243B5A] cursor-pointer"
                  >
                    <span className="font-semibold text-[#1D3250] truncate">{r.lesson.title}</span>
                    <span className="text-[11px] text-[#667180] shrink-0">
                      {r.lesson.chapterTitle}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 7 Subject Categories: 2 Active + 5 Future Expansion Slots */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold text-[#1D3250]">دسته‌بندی موضوعات آموزشی</h2>
                <p className="text-[11px] text-[#667180]">
                  در نسخه اول دو حوزه «آموزش بودجه» و «آموزش برنامه‌ریزی» فعال شده‌اند و پنج حوزه تخصصی دیگر برای توسعه آینده آماده هستند.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setView('domains')}
                className="text-xs font-medium text-[#243B5A] hover:underline cursor-pointer"
              >
                مشاهده کامل دسته‌ها
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {KNOWLEDGE_DOMAINS.map((domain) => {
                const Icon = DOMAIN_ICON_MAP[domain.iconKey];
                const isActive = domain.status === 'active';
                const lessonCount = lessonCountByDomain.get(domain.id) ?? 0;

                return (
                  <div
                    key={domain.id}
                    className={`rounded-[var(--app-radius)] border p-4 flex flex-col justify-between gap-3 transition-colors ${
                      isActive
                        ? 'border-[#D7D2C6] bg-[#FFFFFF] hover:border-[#243B5A]'
                        : 'border-[#ECE7DC] bg-[#FAF8F3]/80'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                              isActive
                                ? 'border-[#243B5A]/20 bg-[#F2F5F9] text-[#243B5A]'
                                : 'border-[#E2DDD2] bg-[#FFFFFF] text-[#788290]'
                            }`}
                          >
                            <Icon className="h-4.5 w-4.5" />
                          </span>
                          <div>
                            <div className="text-[11px] text-[#788290] tabular-nums">
                              حوزه {toPersianDigits(domain.order)}
                            </div>
                            <h3
                              className={`text-sm font-bold ${
                                isActive ? 'text-[#1D3250]' : 'text-[#5B6573]'
                              }`}
                            >
                              {domain.title}
                            </h3>
                          </div>
                        </div>

                        {isActive ? (
                          <span className="text-[11px] font-semibold text-[#2E524E]">فعال</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#788290]">
                            <Lock className="h-3 w-3" />
                            <span>توسعه آینده</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs leading-6 text-[#5B6573]">{domain.shortDescription}</p>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#EFECE4] pt-2.5 text-[11px]">
                      {isActive ? (
                        <>
                          <span className="text-[#667180] tabular-nums">
                            {lessonCount > 0
                              ? `${toPersianDigits(lessonCount)} درس بارگذاری‌شده`
                              : 'آماده دریافت بسته محتوایی'}
                          </span>
                          <button
                            type="button"
                            onClick={() => openDomain(domain)}
                            className="inline-flex items-center gap-1 font-semibold text-[#243B5A] hover:text-[#2E524E] cursor-pointer"
                          >
                            <span>ورود به حوزه</span>
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        <span className="text-[#788290]">
                          جایگاه رزرو شده · بدون محتوای ساختگی
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Suggested Learning Paths */}
          <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Compass className="h-4.5 w-4.5 text-[#B99A62]" />
              <h2 className="text-sm font-bold text-[#1D3250]">مسیرهای پیشنهادی یادگیری</h2>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {unifiedPaths.map((path) => {
                const dom = getDomainById(path.domainId);
                const firstLessonId = path.lessonContentIds[0];
                const firstLesson = firstLessonId ? lessonsById.get(firstLessonId) : undefined;
                return (
                  <div
                    key={path.id}
                    className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-[#2E524E]">
                        {dom?.title} · مخاطب: {path.targetAudience}
                      </div>
                      <h3 className="text-xs sm:text-sm font-bold text-[#1D3250]">{path.title}</h3>
                      <p className="text-xs leading-6 text-[#5B6573]">{path.description}</p>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#E6E1D6] pt-2.5 text-[11px]">
                      <span className="text-[#667180] tabular-nums">
                        {path.lessonContentIds.length > 0
                          ? `${toPersianDigits(path.lessonContentIds.length)} درس در این مسیر`
                          : 'در انتظار دریافت بسته محتوایی تاییدشده'}
                      </span>
                      {firstLesson ? (
                        <button
                          type="button"
                          onClick={() => openLesson(firstLesson)}
                          className="inline-flex items-center gap-1 font-semibold text-[#243B5A] hover:underline cursor-pointer"
                        >
                          <span>شروع مسیر</span>
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => dom && openDomain(dom)}
                          className="inline-flex items-center gap-1 font-medium text-[#243B5A] hover:underline cursor-pointer"
                        >
                          <span>مشاهده ساختار حوزه</span>
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Personal Workspace Row: Recently Read, Favorites, Notes, Glossary */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Recently Read (Orphan-Safe) */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[#EFECE4] pb-2.5">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#243B5A]" />
                  <h3 className="text-xs sm:text-sm font-bold text-[#1D3250]">
                    آخرین مطالب مطالعه‌شده
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => openStudySubTab('history')}
                  className="text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                >
                  مشاهده همه ({toPersianDigits(history.length)})
                </button>
              </div>
              {loadingStorage ? (
                <p className="text-xs text-[#788290]">در حال بارگذاری...</p>
              ) : history.length === 0 ? (
                <p className="text-xs leading-6 text-[#667180]">
                  هنوز درسی مطالعه نشده است. با باز کردن هر درس، سابقه مطالعه به‌صورت خودکار اینجا ثبت می‌شود.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4]">
                  {history.slice(0, 4).map((item) => {
                    const available = lessonsById.has(item.lessonContentId);
                    return (
                      <button
                        key={item.lessonContentId}
                        type="button"
                        onClick={() => openLessonById(item.lessonContentId)}
                        className="flex w-full items-center justify-between gap-2 py-2 text-right hover:text-[#2E524E] cursor-pointer"
                      >
                        <span
                          className={`truncate text-xs font-medium ${
                            available ? 'text-[#1D3250]' : 'text-[#788290]'
                          }`}
                        >
                          {item.lessonTitle}
                        </span>
                        <span className="shrink-0 text-[11px] text-[#788290]">
                          {available ? item.chapterTitle : 'خارج از بسته‌های فعلی'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Favorites (Orphan-Safe) */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[#EFECE4] pb-2.5">
                <div className="flex items-center gap-2">
                  <Star className="h-4 w-4 text-[#B99A62]" />
                  <h3 className="text-xs sm:text-sm font-bold text-[#1D3250]">مطالب موردعلاقه</h3>
                </div>
                <button
                  type="button"
                  onClick={() => openStudySubTab('favorites')}
                  className="text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                >
                  مدیریت ({toPersianDigits(favorites.length)})
                </button>
              </div>
              {favorites.length === 0 ? (
                <p className="text-xs leading-6 text-[#667180]">
                  درس‌ها و اصطلاحاتی که نشان ستاره می‌زنید برای دسترسی سریع در این بخش نمایش داده می‌شوند.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4]">
                  {favorites.slice(0, 4).map((fav) => {
                    const available =
                      fav.targetType === 'lesson'
                        ? lessonsById.has(fav.targetId)
                        : termsById.has(fav.targetId);
                    return (
                      <button
                        key={fav.id}
                        type="button"
                        onClick={() =>
                          fav.targetType === 'lesson'
                            ? openLessonById(fav.targetId)
                            : openGlossaryTerm(fav.targetId)
                        }
                        className="flex w-full items-center justify-between gap-2 py-2 text-right hover:text-[#2E524E] cursor-pointer"
                      >
                        <span
                          className={`truncate text-xs font-medium ${
                            available ? 'text-[#1D3250]' : 'text-[#788290]'
                          }`}
                        >
                          {fav.title}
                        </span>
                        <span className="shrink-0 text-[11px] text-[#788290]">
                          {!available
                            ? 'ناموجود در بسته‌های فعلی'
                            : fav.targetType === 'lesson'
                              ? 'درس'
                              : 'اصطلاح'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Personal Notes */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[#EFECE4] pb-2.5">
                <div className="flex items-center gap-2">
                  <StickyNote className="h-4 w-4 text-[#2E524E]" />
                  <h3 className="text-xs sm:text-sm font-bold text-[#1D3250]">یادداشت‌های شخصی</h3>
                </div>
                <button
                  type="button"
                  onClick={() => openStudySubTab('notes')}
                  className="text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                >
                  همه یادداشت‌ها ({toPersianDigits(notes.length)})
                </button>
              </div>
              {notes.length === 0 ? (
                <p className="text-xs leading-6 text-[#667180]">
                  می‌توانید همین حالا یادداشت‌های مطالعاتی و نکات اجرایی دفتر فنی را به صورت مستقل و محلی ثبت کنید.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4]">
                  {notes.slice(0, 3).map((note) => (
                    <div key={note.id} className="py-2 space-y-0.5">
                      <div className="truncate text-xs font-semibold text-[#1D3250]">
                        {note.title}
                      </div>
                      <p className="line-clamp-1 text-[11px] text-[#667180]">{note.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Specialized Glossary */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[#EFECE4] pb-2.5">
                <div className="flex items-center gap-2">
                  <BookA className="h-4 w-4 text-[#B99A62]" />
                  <h3 className="text-xs sm:text-sm font-bold text-[#1D3250]">واژه‌نامه تخصصی</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setView('glossary')}
                  className="text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                >
                  ورود به واژه‌نامه ({toPersianDigits(unifiedGlossary.length)})
                </button>
              </div>
              {unifiedGlossary.length === 0 ? (
                <p className="text-xs leading-6 text-[#667180]">
                  آماده ثبت اصطلاحات فارسی و انگلیسی دفتر فنی؛ با بارگذاری بسته‌های آموزشی، اصطلاحات آن‌ها نیز به‌صورت خودکار افزوده می‌شوند.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4]">
                  {unifiedGlossary.slice(0, 3).map((term) => (
                    <button
                      key={term.id}
                      type="button"
                      onClick={() => openGlossaryTerm(term.id)}
                      className="flex w-full items-center justify-between gap-2 py-2 text-right hover:text-[#2E524E] cursor-pointer"
                    >
                      <span className="truncate text-xs font-semibold text-[#1D3250]">
                        {term.persianTerm}
                      </span>
                      {term.englishTerm && (
                        <span
                          dir="ltr"
                          className="shrink-0 text-[11px] text-[#667180] [unicode-bidi:isolate]"
                        >
                          {term.englishTerm}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Direct Online Search Access on Home */}
          <OnlineSearchBar title="دسترسی مستقیم به جست‌وجوی آنلاین (Google و ChatGPT)" />
        </div>
      )}

      {/* ==================== VIEW: ALL DOMAINS ==================== */}
      {view === 'domains' && (
        <section className="space-y-4">
          <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-1">
            <h2 className="text-base font-bold text-[#1D3250]">
              ساختار هفت‌گانه حوزه‌های آموزشی دفتر فنی
            </h2>
            <p className="text-xs leading-6 text-[#5B6573]">
              ساختار فنی مرکز دانش از ابتدا برای پوشش هر هفت حوزه تخصصی طراحی شده است. در نسخه اول فقط «آموزش بودجه» و «آموزش برنامه‌ریزی» فعال هستند.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {KNOWLEDGE_DOMAINS.map((domain) => {
              const Icon = DOMAIN_ICON_MAP[domain.iconKey];
              const isActive = domain.status === 'active';
              const courses = isActive ? buildDomainHierarchy(allLessons, domain.id) : [];
              const lessonCount = lessonCountByDomain.get(domain.id) ?? 0;

              return (
                <div
                  key={domain.id}
                  className={`rounded-[var(--app-radius)] border p-5 space-y-3 ${
                    isActive
                      ? 'border-[#D7D2C6] bg-[#FFFFFF]'
                      : 'border-[#ECE7DC] bg-[#FAF8F3]/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                          isActive
                            ? 'border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                            : 'border-[#E2DDD2] bg-[#FFFFFF] text-[#788290]'
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <div>
                        <div className="text-[11px] text-[#788290] tabular-nums">
                          دسته {toPersianDigits(domain.order)} ·{' '}
                          {isActive ? 'فعال در نسخه اول' : 'جایگاه توسعه آینده'}
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-[#1D3250]">
                          {domain.title}
                        </h3>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs leading-6 text-[#5B6573]">{domain.shortDescription}</p>

                  {isActive ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-3">
                      <span className="text-[11px] text-[#667180] tabular-nums">
                        {toPersianDigits(courses.length)} دوره · {toPersianDigits(lessonCount)} درس
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openLessonBlueprint(domain.id)}
                          className="h-8 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-[11px] font-medium text-[#243B5A] hover:bg-[#EAE6DC] cursor-pointer"
                        >
                          قالب صفحه درس
                        </button>
                        <button
                          type="button"
                          onClick={() => openDomain(domain)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#243B5A] px-3 text-[11px] font-medium text-[#FAF8F3] hover:bg-[#1D3250] cursor-pointer"
                        >
                          <span>باز کردن حوزه</span>
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="border-t border-[#EFECE4] pt-3 text-[11px] text-[#788290]">
                      این حوزه در فازهای بعدی و پس از تأمین محتوای تأییدشده فعال خواهد شد.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== VIEW: DOMAIN DETAIL (Course -> Chapter -> Section -> Lesson) ==================== */}
      {view === 'domain-detail' && (
        <section className="space-y-4">
          <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setView('domains')}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] cursor-pointer"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>همه دسته‌ها</span>
                </button>
                <h2 className="text-base font-bold text-[#1D3250]">{selectedDomain.title}</h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openLessonBlueprint(selectedDomain.id)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] cursor-pointer"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>مشاهده قالب صفحه درس</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPackModalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#243B5A] px-3.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] cursor-pointer"
                >
                  <Package className="h-3.5 w-3.5" />
                  <span>بارگذاری بسته محتوایی JSON</span>
                </button>
              </div>
            </div>

            <p className="text-xs leading-6 text-[#5B6573]">{selectedDomain.shortDescription}</p>
          </div>

          {selectedDomainCourses.length === 0 ? (
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-6 sm:p-8 text-center space-y-3">
              <BookOpen className="mx-auto h-9 w-9 text-[#B99A62]" />
              <h3 className="text-sm sm:text-base font-bold text-[#1D3250]">
                زیرساخت حوزه «{selectedDomain.title}» آماده دریافت بسته‌های آموزشی تأییدشده است
              </h3>
              <p className="mx-auto max-w-2xl text-xs leading-7 text-[#5B6573]">
                مطابق الزامات مرحله اول، هیچ محتوای آموزشی ساختگی یا متن نمونه در این بخش درج نشده است. به محض دریافت بسته محتوایی JSON، ساختار سلسله‌مراتبی «دوره ← فصل ← بخش ← درس»، فهرست جمع‌شونده، جست‌وجوی داخلی، واژه‌نامه، فرمول‌های محاسباتی و یادداشت‌های اختصاصی به‌صورت خودکار فعال خواهند شد.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => openLessonBlueprint(selectedDomain.id)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-4 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] cursor-pointer"
                >
                  <span>بررسی ساختار صفحه درس</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPackModalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] cursor-pointer"
                >
                  <span>بارگذاری بسته محتوایی / دانلود قالب Schema</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {selectedDomainCourses.map((course) => (
                <div
                  key={course.courseId}
                  className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
                    <h3 className="text-sm sm:text-base font-bold text-[#1D3250]">
                      {course.courseTitle}
                    </h3>
                    <span className="text-[11px] text-[#667180] tabular-nums">
                      {toPersianDigits(course.chapters.length)} فصل ·{' '}
                      {toPersianDigits(course.lessonCount)} درس
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {course.chapters.map((chapter) => {
                      const chapterKey = `${course.courseId}::${chapter.chapterId}`;
                      const isOpen =
                        expandedChapters.includes(chapterKey) ||
                        expandedChapters.includes(chapter.chapterId);
                      return (
                        <div
                          key={chapterKey}
                          className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F3]/60 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedChapters((prev) =>
                                prev.includes(chapterKey) || prev.includes(chapter.chapterId)
                                  ? prev.filter(
                                      (id) => id !== chapterKey && id !== chapter.chapterId
                                    )
                                  : [...prev, chapterKey]
                              )
                            }
                            className="flex w-full items-center justify-between gap-2 px-4 py-3 text-right hover:bg-[#FAF8F3] cursor-pointer"
                          >
                            <span className="text-xs sm:text-sm font-bold text-[#1D3250]">
                              {chapter.chapterTitle}
                            </span>
                            {isOpen ? (
                              <ChevronUp className="h-4 w-4 text-[#5B6573]" />
                            ) : (
                              <ChevronDown className="h-4 w-4 text-[#5B6573]" />
                            )}
                          </button>

                          {isOpen && (
                            <div className="border-t border-[#ECE7DC] bg-[#FFFFFF] p-3.5 space-y-3">
                              {chapter.sections.map((section) => (
                                <div key={section.sectionId} className="space-y-1.5">
                                  <div className="text-[11px] font-semibold text-[#2E524E]">
                                    {section.sectionTitle}
                                  </div>
                                  <div className="divide-y divide-[#EFECE4] rounded-lg border border-[#EFECE4]">
                                    {section.lessons.map((lesson) => (
                                      <button
                                        key={lesson.contentId}
                                        type="button"
                                        onClick={() => openLesson(lesson)}
                                        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-right hover:bg-[#FAF8F3] transition-colors cursor-pointer"
                                      >
                                        <div className="min-w-0 space-y-0.5">
                                          <div className="text-xs sm:text-sm font-semibold text-[#1D3250]">
                                            {lesson.title}
                                          </div>
                                          {lesson.introduction && (
                                            <p className="line-clamp-1 text-[11px] text-[#667180]">
                                              {lesson.introduction}
                                            </p>
                                          )}
                                        </div>
                                        <ChevronLeft className="h-4 w-4 shrink-0 text-[#788290]" />
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ==================== VIEW: GLOBAL SEARCH ==================== */}
      {view === 'search' && (
        <section className="space-y-4">
          <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#1D3250]">جست‌وجوی داخلی پیشرفته</h2>
              <p className="text-xs text-[#5B6573]">
                پشتیبانی کامل از حروف فارسی و عربی (ی/ي، ک/ك و نیم‌فاصله) در عنوان و متن درس‌ها، جداول، نمودارها، فرمول‌ها، اصطلاحات واژه‌نامه، کلمات کلیدی و یادداشت‌های شخصی.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
              <div className="relative md:col-span-5">
                <Search className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#788290]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="عبارت جست‌وجو..."
                  className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] pr-9 pl-9 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute left-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[#788290] hover:bg-[#E8E5DE] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="md:col-span-2">
                <select
                  value={searchDomainFilter}
                  onChange={(e) => {
                    setSearchDomainFilter(e.target.value as KnowledgeDomainId | 'all');
                    setSearchCourseFilter('all');
                    setSearchChapterFilter('all');
                  }}
                  aria-label="فیلتر بر اساس موضوع"
                  className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                >
                  <option value="all">همه موضوعات</option>
                  {KNOWLEDGE_DOMAINS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={searchCourseFilter}
                  onChange={(e) => {
                    setSearchCourseFilter(e.target.value);
                    setSearchChapterFilter('all');
                  }}
                  aria-label="فیلتر بر اساس دوره"
                  className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                >
                  <option value="all">همه دوره‌ها</option>
                  {availableCoursesForSearch.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <select
                  value={searchChapterFilter}
                  onChange={(e) => setSearchChapterFilter(e.target.value)}
                  aria-label="فیلتر بر اساس فصل"
                  className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                >
                  <option value="all">همه فصل‌ها</option>
                  {availableChaptersForSearch.map((ch) => (
                    <option key={ch.scopedKey} value={ch.scopedKey}>
                      {ch.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Categorized Results */}
          <div className="space-y-4">
            {/* Lessons Category */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-2.5">
              <div className="text-xs font-bold text-[#1D3250] border-b border-[#EFECE4] pb-2 tabular-nums">
                درس‌های آموزشی ({toPersianDigits(searchResults.lessons.length)})
              </div>
              {searchResults.lessons.length === 0 ? (
                <p className="text-xs text-[#667180] py-2">
                  درسی مطابق با فیلتر یا عبارت واردشده یافت نشد.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4]">
                  {searchResults.lessons.map((res) => (
                    <button
                      key={res.lesson.contentId}
                      type="button"
                      onClick={() => openLesson(res.lesson)}
                      className="flex w-full items-start justify-between gap-3 py-3 text-right hover:bg-[#FAF8F3] px-2 rounded-lg cursor-pointer"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs sm:text-sm font-bold text-[#1D3250]">
                          {res.lesson.title}
                        </div>
                        <div className="text-[11px] text-[#2E524E]">
                          {res.lesson.courseTitle} · {res.lesson.chapterTitle}
                          {res.matchedIn.length > 0
                            ? ` · تطابق در: ${res.matchedIn.join('، ')}`
                            : ''}
                        </div>
                        {res.snippet && (
                          <p className="text-xs leading-6 text-[#5B6573]">{res.snippet}</p>
                        )}
                      </div>
                      <ChevronLeft className="mt-1 h-4 w-4 shrink-0 text-[#788290]" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Glossary Terms Category */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-2.5">
              <div className="text-xs font-bold text-[#1D3250] border-b border-[#EFECE4] pb-2 tabular-nums">
                اصطلاحات واژه‌نامه ({toPersianDigits(searchResults.terms.length)})
              </div>
              {searchResults.terms.length === 0 ? (
                <p className="text-xs text-[#667180] py-2">
                  اصطلاحی مطابق با عبارت جست‌وجو یافت نشد.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4]">
                  {searchResults.terms.map((res) => (
                    <button
                      key={res.term.id}
                      type="button"
                      onClick={() => openGlossaryTerm(res.term.id)}
                      className="flex w-full items-start justify-between gap-3 py-2.5 text-right hover:bg-[#FAF8F3] px-2 rounded-lg cursor-pointer"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs sm:text-sm font-bold text-[#1D3250]">
                          {res.term.persianTerm}
                          {res.term.englishTerm ? ` (${res.term.englishTerm})` : ''}
                        </div>
                        <p className="text-xs text-[#5B6573]">{res.term.shortDefinition}</p>
                      </div>
                      <ChevronLeft className="mt-1 h-4 w-4 shrink-0 text-[#788290]" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Personal Notes Category */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-2.5">
              <div className="text-xs font-bold text-[#1D3250] border-b border-[#EFECE4] pb-2 tabular-nums">
                یادداشت‌های شخصی ({toPersianDigits(searchResults.notes.length)})
              </div>
              {searchResults.notes.length === 0 ? (
                <p className="text-xs text-[#667180] py-2">
                  یادداشت شخصی مطابق با عبارت جست‌وجو یافت نشد.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4]">
                  {searchResults.notes.map((res) => (
                    <div key={res.note.id} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1D3250]">{res.note.title}</span>
                        <button
                          type="button"
                          onClick={() => openStudySubTab('notes')}
                          className="text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                        >
                          باز کردن در یادداشت‌ها
                        </button>
                      </div>
                      <p className="text-xs leading-6 text-[#5B6573] line-clamp-2">
                        {res.note.body}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Online Fallback Bar */}
            <OnlineSearchBar
              initialQuery={searchQuery}
              title="ادامه جست‌وجو در منابع آنلاین (در صورت نیاز به مطالعه تکمیلی)"
            />
          </div>
        </section>
      )}

      {/* ==================== VIEW: GLOSSARY ==================== */}
      {view === 'glossary' && (
        <GlossaryView
          terms={unifiedGlossary}
          lessons={allLessons}
          favoriteTermIds={favoriteTermIds}
          initialSelectedTermId={selectedGlossaryTermId}
          onSelectLesson={openLesson}
          onToggleFavoriteTerm={handleToggleFavoriteTerm}
          onSaveCustomTerm={handleSaveCustomTerm}
          onDeleteCustomTerm={handleDeleteCustomTerm}
        />
      )}

      {/* ==================== VIEW: NOTES & STUDY TRACKING ==================== */}
      {view === 'study' && (
        <NotesAndStudyView
          initialSubTab={studyInitialSubTab}
          notes={notes}
          favorites={favorites}
          bookmarks={bookmarks}
          history={history}
          lessons={allLessons}
          terms={unifiedGlossary}
          onSaveNote={handleSaveNote}
          onDeleteNote={handleDeleteNote}
          onRemoveFavorite={handleRemoveFavorite}
          onDeleteBookmark={handleDeleteBookmark}
          onOpenLessonById={openLessonById}
          onOpenTermById={openGlossaryTerm}
          onWorkspaceRestored={reloadStorage}
        />
      )}

      {/* JSON Content Pack Manager Modal */}
      <ContentPackManagerModal
        open={packModalOpen}
        builtInPacks={BUILT_IN_CONTENT_PACKS}
        importedPacks={importedPacks}
        notes={notes}
        favorites={favorites}
        bookmarks={bookmarks}
        history={history}
        onClose={() => setPackModalOpen(false)}
        onInstallPack={handleInstallPack}
        onDeleteImportedPack={handleDeleteImportedPack}
      />
    </div>
  );
};
