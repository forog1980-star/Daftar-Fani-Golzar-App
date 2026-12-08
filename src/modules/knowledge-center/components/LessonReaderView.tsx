import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookMarked,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ExternalLink,
  FileText,
  Lightbulb,
  Link2,
  ListChecks,
  ListTree,
  PanelRightClose,
  PanelRightOpen,
  PieChart,
  Plus,
  Star,
  StickyNote,
  Table2,
  Target,
  Trash2,
} from 'lucide-react';
import { toPersianDigits } from '../../../utils/format';
import { getDomainById } from '../registry';
import { getRelatedLessons } from '../searchEngine';
import { openExternalKnowledgeUrl } from '../onlineSearch';
import {
  GlossaryTerm,
  KnowledgeBookmark,
  KnowledgeChartBlock,
  KnowledgeCourseNode,
  KnowledgeLesson,
  KnowledgeUserNote,
} from '../types';
import { FormulaBlockView, InlineFormulaText } from './FormulaBlockView';
import { OnlineSearchBar } from './OnlineSearchBar';

interface LessonReaderViewProps {
  lesson: KnowledgeLesson | null; // null renders the structural 12-part blueprint preview (zero fake content)
  domainTitle?: string;
  courses: KnowledgeCourseNode[];
  allLessons: KnowledgeLesson[];
  allTerms: GlossaryTerm[];
  lessonNotes: KnowledgeUserNote[];
  isFavorite: boolean;
  bookmark: KnowledgeBookmark | null;
  onBack: () => void;
  onSelectLesson: (lesson: KnowledgeLesson) => void;
  onSelectTerm: (termId: string) => void;
  onToggleFavorite: (lesson: KnowledgeLesson) => void;
  onSaveBookmark: (lesson: KnowledgeLesson, sectionAnchor: string, sectionLabel: string) => void;
  onDeleteBookmark: (lessonContentId: string) => void;
  onSaveNote: (note: KnowledgeUserNote) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
}

const BLUEPRINT_SECTIONS = [
  { num: 1, title: 'عنوان و مشخصات درس', desc: 'شناسه یکتا، دوره، فصل، بخش، نسخه محتوا و تاریخ آخرین بازبینی' },
  { num: 2, title: 'مقدمه و تعریف', desc: 'معرفی ساختاریافته و تعریف دقیق مفهوم آموزشی' },
  { num: 3, title: 'اهداف یادگیری', desc: 'مهارت‌ها و نتایجی که پس از مطالعه درس حاصل می‌شود' },
  { num: 4, title: 'توضیحات کامل و زیرموضوع‌ها', desc: 'شرح تشریحی و بخش‌بندی‌شده با خوانایی بالا' },
  { num: 5, title: 'مراحل و روش اجرا', desc: 'گام‌های اجرایی شماره‌گذاری‌شده و عملیاتی' },
  { num: 6, title: 'فرمول‌ها و مثال‌های کاربردی', desc: 'روابط محاسباتی در قاب استاندارد چپ‌به‌راست (LTR) و سناریوهای واقعی' },
  { num: 7, title: 'جداول و نمودارها', desc: 'جداول تطبیقی و نمودارهای میله‌ای، دوناتی (دایره‌ای) یا مرحله‌ای' },
  { num: 8, title: 'نکات مهم', desc: 'قواعد کلیدی و الزامات کنترلی حین انجام کار' },
  { num: 9, title: 'خطاهای رایج', desc: 'اشتباهات متداول اجرایی و راه پیشگیری از آن‌ها' },
  { num: 10, title: 'ارتباط با سایر موضوعات و اصطلاحات', desc: 'پیوند مستقیم به درس‌های مرتبط و واژه‌نامه تخصصی' },
  { num: 11, title: 'منابع و مستندات', desc: 'آیین‌نامه‌ها، بخشنامه‌ها و مراجع رسمی تأییدشده' },
  { num: 12, title: 'یادداشت شخصی و جست‌وجوی تکمیلی', desc: 'یادداشت‌برداری محلی، نشانه‌گذاری محل مطالعه و جست‌وجوی بیرونی' },
];

const DONUT_PALETTE = ['#243B5A', '#2E524E', '#B99A62', '#4F6D8A', '#7A6340', '#5E7F79'];

export const LessonReaderView: React.FC<LessonReaderViewProps> = ({
  lesson,
  domainTitle,
  courses,
  allLessons,
  allTerms,
  lessonNotes,
  isFavorite,
  bookmark,
  onBack,
  onSelectLesson,
  onSelectTerm,
  onToggleFavorite,
  onSaveBookmark,
  onDeleteBookmark,
  onSaveNote,
  onDeleteNote,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [openChapterKeys, setOpenChapterKeys] = useState<string[]>(() =>
    lesson ? [`${lesson.courseId}::${lesson.chapterId}`] : []
  );
  const [bookmarkMenuOpen, setBookmarkMenuOpen] = useState(false);
  const [refLinkError, setRefLinkError] = useState<string | null>(null);
  const bookmarkMenuRef = useRef<HTMLDivElement | null>(null);

  // Inline note form state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);

  // Sync sidebar open chapter automatically whenever user navigates to another lesson (Section G)
  useEffect(() => {
    if (!lesson) return;
    const key = `${lesson.courseId}::${lesson.chapterId}`;
    setOpenChapterKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
    setBookmarkMenuOpen(false);
    setRefLinkError(null);
  }, [lesson?.contentId, lesson?.courseId, lesson?.chapterId]);

  // Close bookmark dropdown on Escape or outside click (Section G)
  useEffect(() => {
    if (!bookmarkMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBookmarkMenuOpen(false);
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (bookmarkMenuRef.current && !bookmarkMenuRef.current.contains(e.target as Node)) {
        setBookmarkMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [bookmarkMenuOpen]);

  const toggleChapter = (chapterKey: string) => {
    setOpenChapterKeys((prev) =>
      prev.includes(chapterKey) ? prev.filter((id) => id !== chapterKey) : [...prev, chapterKey]
    );
  };

  const domain = lesson ? getDomainById(lesson.domainId) : undefined;

  // Compute ONLY sections that actually exist in this lesson (no dead outline links)
  const availableSections = useMemo(() => {
    if (!lesson) return [];
    const list: { anchor: string; label: string }[] = [];
    if (lesson.introduction) list.push({ anchor: 'introduction', label: 'مقدمه و تعریف' });
    if (lesson.learningObjectives.length > 0)
      list.push({ anchor: 'objectives', label: 'اهداف یادگیری' });
    if (lesson.fullContent) list.push({ anchor: 'full-content', label: 'توضیحات کامل' });
    if (lesson.executionSteps.length > 0)
      list.push({ anchor: 'execution-steps', label: 'مراحل و روش اجرا' });
    if (lesson.formulas && lesson.formulas.length > 0)
      list.push({ anchor: 'formulas', label: 'فرمول‌ها و روابط محاسباتی' });
    if (lesson.practicalExamples.length > 0)
      list.push({ anchor: 'practical-examples', label: 'مثال‌های کاربردی' });
    if (lesson.tables.length > 0 || lesson.charts.length > 0)
      list.push({ anchor: 'tables-charts', label: 'جداول و نمودارها' });
    if (lesson.subtopics.length > 0) list.push({ anchor: 'subtopics', label: 'زیرموضوع‌ها' });
    if (lesson.importantNotes.length > 0 || lesson.commonMistakes.length > 0)
      list.push({ anchor: 'notes-mistakes', label: 'نکات مهم و خطاهای رایج' });
    if (lesson.references.length > 0)
      list.push({ anchor: 'references', label: 'منابع و مستندات' });
    if (list.length === 0) {
      list.push({ anchor: 'lesson-top', label: 'ابتدای درس' });
    }
    return list;
  }, [lesson]);

  const relatedLessons = useMemo(() => {
    if (!lesson) return [];
    return getRelatedLessons(lesson, allLessons, 4);
  }, [lesson, allLessons]);

  const linkedTerms = useMemo(() => {
    if (!lesson) return [];
    const termMap = new Map(allTerms.map((t) => [t.id, t]));
    return lesson.termIds
      .map((id) => termMap.get(id))
      .filter((t): t is GlossaryTerm => Boolean(t));
  }, [lesson, allTerms]);

  const scrollToSection = (anchor: string) => {
    const el = document.getElementById(`kc-section-${anchor}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleOpenReferenceUrl = async (url: string) => {
    setRefLinkError(null);
    const res = await openExternalKnowledgeUrl(url);
    if (!res.ok) {
      setRefLinkError(res.error || 'امکان باز کردن نشانی مرجع وجود نداشت.');
    }
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lesson || !noteBody.trim()) return;
    setSavingNote(true);
    try {
      const now = new Date().toISOString();
      const existing = editingNoteId ? lessonNotes.find((n) => n.id === editingNoteId) : null;
      await onSaveNote({
        id: existing?.id ?? `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        lessonContentId: lesson.contentId,
        lessonTitle: lesson.title,
        domainId: lesson.domainId,
        title: noteTitle.trim() || `یادداشت درس: ${lesson.title}`,
        body: noteBody.trim(),
        tags: existing?.tags ?? [],
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
      setNoteTitle('');
      setNoteBody('');
      setEditingNoteId(null);
    } finally {
      setSavingNote(false);
    }
  };

  const handleEditNote = (note: KnowledgeUserNote) => {
    setEditingNoteId(note.id);
    setNoteTitle(note.title);
    setNoteBody(note.body);
  };

  // Structural 12-Part Blueprint Preview Mode (when no real content pack is loaded yet)
  if (!lesson) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] transition-colors cursor-pointer"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>بازگشت</span>
          </button>
          <div className="text-xs text-[#5B6573]">
            قالب استاندارد صفحه مطالعه درس {domainTitle ? `· ${domainTitle}` : ''}
          </div>
        </div>

        <article className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 sm:p-7 space-y-5">
          <header className="border-b border-[#EFECE4] pb-4 space-y-2">
            <p className="text-xs font-medium text-[#2E524E]">
              پیش‌نمایش ساختار خالی صفحه درس · بدون محتوای آموزشی ساختگی
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-[#1D3250]">
              ساختار دوازده‌بخشی صفحه مستقل مطالعه درس
            </h2>
            <p className="text-xs leading-7 text-[#5B6573]">
              با بارگذاری بسته‌های آموزشی تأییدشده در قالب JSON، هر درس به‌طور خودکار در همین صفحه خوانا و به همراه فهرست جمع‌شونده فصل‌ها، فرمول‌های LTR، نمودارهای واقعی، نشانه‌گذاری محل مطالعه و یادداشت‌های شخصی نمایش داده می‌شود.
            </p>
          </header>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {BLUEPRINT_SECTIONS.map((sec) => (
              <div
                key={sec.num}
                className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-3.5 space-y-1"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[#1D3250]">
                  <span className="tabular-nums text-[#B99A62]">{toPersianDigits(sec.num)}.</span>
                  <span>{sec.title}</span>
                </div>
                <p className="text-[11px] leading-6 text-[#5B6573]">{sec.desc}</p>
              </div>
            ))}
          </div>
        </article>
      </div>
    );
  }

  return (
    <div id="kc-section-lesson-top" className="space-y-4">
      {/* Clean Reading Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] transition-colors cursor-pointer"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>بازگشت</span>
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#FAF8F3] transition-colors cursor-pointer"
            title={sidebarOpen ? 'بستن فهرست فصل‌ها' : 'نمایش فهرست فصل‌ها'}
          >
            {sidebarOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">فهرست فصل‌ها</span>
          </button>

          <nav
            aria-label="مسیر درس"
            className="hidden md:flex items-center gap-1 text-[11px] text-[#667180] truncate"
          >
            <span>{domain?.title ?? 'مرکز دانش'}</span>
            <ChevronLeft className="h-3 w-3 shrink-0" />
            <span className="truncate max-w-[160px]">{lesson.courseTitle}</span>
            <ChevronLeft className="h-3 w-3 shrink-0" />
            <span className="truncate max-w-[160px] font-medium text-[#1D3250]">
              {lesson.chapterTitle}
            </span>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleFavorite(lesson)}
            className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
              isFavorite
                ? 'border-[#B99A62] bg-[#FDF8EC] text-[#8B6B2E]'
                : 'border-[#D7D2C6] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#EAE6DC]'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${isFavorite ? 'fill-[#B99A62] text-[#B99A62]' : ''}`} />
            <span>{isFavorite ? 'در علاقه‌مندی‌ها' : 'افزودن به علاقه‌مندی'}</span>
          </button>

          <div ref={bookmarkMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setBookmarkMenuOpen((v) => !v)}
              aria-expanded={bookmarkMenuOpen}
              className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                bookmark
                  ? 'border-[#2E524E] bg-[#EEF4F2] text-[#2E524E]'
                  : 'border-[#D7D2C6] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#EAE6DC]'
              }`}
            >
              {bookmark ? (
                <BookmarkCheck className="h-3.5 w-3.5" />
              ) : (
                <Bookmark className="h-3.5 w-3.5" />
              )}
              <span>{bookmark ? `نشانه: ${bookmark.sectionLabel}` : 'نشانه‌گذاری محل مطالعه'}</span>
            </button>

            {bookmarkMenuOpen && (
              <div className="absolute left-0 top-11 z-20 w-60 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] p-2 shadow-lg space-y-1">
                <div className="px-2 py-1 text-[11px] font-semibold text-[#5B6573]">
                  ثبت محل فعلی مطالعه:
                </div>
                {availableSections.map((sec) => (
                  <button
                    key={sec.anchor}
                    type="button"
                    onClick={() => {
                      onSaveBookmark(lesson, sec.anchor, sec.label);
                      setBookmarkMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-right text-xs transition-colors cursor-pointer ${
                      bookmark?.sectionAnchor === sec.anchor
                        ? 'bg-[#EEF4F2] font-semibold text-[#2E524E]'
                        : 'text-[#243B5A] hover:bg-[#FAF8F3]'
                    }`}
                  >
                    <span>{sec.label}</span>
                    {bookmark?.sectionAnchor === sec.anchor && (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </button>
                ))}
                {bookmark && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteBookmark(lesson.contentId);
                      setBookmarkMenuOpen(false);
                    }}
                    className="mt-1 flex w-full items-center justify-center gap-1 rounded-lg border-t border-[#EFECE4] pt-2 pb-1 text-[11px] font-medium text-[#9B3B3B] hover:bg-[#FDF3F3] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>حذف نشانه مطالعه</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Split: Collapsible Outline Sidebar + Clean Reading Canvas */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {sidebarOpen && (
          <aside className="lg:col-span-4 xl:col-span-3 space-y-4">
            {/* Collapsible Course -> Chapter -> Section -> Lesson Outline */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-[#EFECE4] pb-2.5">
                <ListTree className="h-4 w-4 text-[#B99A62]" />
                <h3 className="text-xs font-bold text-[#1D3250]">فهرست فصل‌ها و بخش‌ها</h3>
              </div>

              <div className="space-y-2 max-h-[420px] overflow-y-auto pl-1">
                {courses.map((course) => (
                  <div key={course.courseId} className="space-y-1.5">
                    <div className="text-[11px] font-bold text-[#2E524E]">{course.courseTitle}</div>
                    {course.chapters.map((chapter) => {
                      const chKey = `${course.courseId}::${chapter.chapterId}`;
                      const isChOpen = openChapterKeys.includes(chKey);
                      return (
                        <div
                          key={chKey}
                          className="rounded-lg border border-[#EFECE4] bg-[#FAF8F3]/60"
                        >
                          <button
                            type="button"
                            onClick={() => toggleChapter(chKey)}
                            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-right text-xs font-semibold text-[#1D3250] hover:bg-[#FAF8F3] cursor-pointer"
                          >
                            <span className="truncate">{chapter.chapterTitle}</span>
                            {isChOpen ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#5B6573]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#5B6573]" />
                            )}
                          </button>

                          {isChOpen && (
                            <div className="border-t border-[#EFECE4] px-2 py-1.5 space-y-2 bg-[#FFFFFF] rounded-b-lg">
                              {chapter.sections.map((sec) => (
                                <div key={sec.sectionId} className="space-y-1">
                                  <div className="px-1.5 text-[10px] font-semibold text-[#788290]">
                                    {sec.sectionTitle}
                                  </div>
                                  <ul className="space-y-0.5">
                                    {sec.lessons.map((item) => {
                                      const active = item.contentId === lesson.contentId;
                                      return (
                                        <li key={item.contentId}>
                                          <button
                                            type="button"
                                            onClick={() => onSelectLesson(item)}
                                            className={`w-full rounded-lg px-2 py-1.5 text-right text-xs transition-colors cursor-pointer ${
                                              active
                                                ? 'bg-[#243B5A] font-semibold text-[#FAF8F3]'
                                                : 'text-[#263448] hover:bg-[#FAF8F3]'
                                            }`}
                                          >
                                            {item.title}
                                          </button>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {/* Dynamic In-Lesson Section Index (only present sections) */}
            <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-2.5">
              <div className="flex items-center gap-2 border-b border-[#EFECE4] pb-2">
                <BookOpen className="h-3.5 w-3.5 text-[#243B5A]" />
                <h4 className="text-xs font-bold text-[#1D3250]">بخش‌های موجود در این درس</h4>
              </div>
              <nav className="space-y-1">
                {availableSections.map((sec) => (
                  <button
                    key={sec.anchor}
                    type="button"
                    onClick={() => scrollToSection(sec.anchor)}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-right text-xs text-[#4A5568] hover:bg-[#FAF8F3] hover:text-[#1D3250] transition-colors cursor-pointer"
                  >
                    <span>{sec.label}</span>
                    {bookmark?.sectionAnchor === sec.anchor && (
                      <BookmarkCheck className="h-3.5 w-3.5 text-[#2E524E]" />
                    )}
                  </button>
                ))}
              </nav>
            </div>
          </aside>
        )}

        {/* Main Independent Lesson Reading Canvas */}
        <article
          className={`${
            sidebarOpen ? 'lg:col-span-8 xl:col-span-9' : 'lg:col-span-12'
          } space-y-5`}
        >
          <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 sm:p-7 space-y-7">
            {/* 1. Title & Metadata (LTR-isolated date) */}
            <header className="border-b border-[#EFECE4] pb-5 space-y-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6573]">
                <span className="font-semibold text-[#2E524E]">{domain?.title}</span>
                <span>·</span>
                <span>{lesson.courseTitle}</span>
                <span>·</span>
                <span>{lesson.chapterTitle}</span>
                <span>·</span>
                <span>{lesson.sectionTitle}</span>
              </div>

              <h1 className="text-xl sm:text-2xl font-extrabold leading-9 text-[#1D3250]">
                {lesson.title}
              </h1>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#667180] tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="h-3.5 w-3.5 text-[#B99A62]" />
                  <span>آخرین بازبینی محتوا:</span>
                  <span dir="ltr" className="inline-block [unicode-bidi:isolate]">
                    {toPersianDigits(lesson.lastReviewedAt)}
                  </span>
                </span>
                <span>·</span>
                <span>
                  نسخه{' '}
                  <span dir="ltr" className="inline-block [unicode-bidi:isolate]">
                    {toPersianDigits(lesson.contentVersion)}
                  </span>
                </span>
                <span>·</span>
                <span dir="ltr" className="font-mono text-[10px] [unicode-bidi:isolate]">
                  {lesson.contentId}
                </span>
                {lesson.estimatedMinutes ? (
                  <>
                    <span>·</span>
                    <span>زمان مطالعه تقریبی: {toPersianDigits(lesson.estimatedMinutes)} دقیقه</span>
                  </>
                ) : null}
              </div>

              {bookmark && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4E3DE] bg-[#F3F8F6] px-3.5 py-2 text-xs text-[#2E524E]">
                  <span>نشانه محل مطالعه شما روی بخش «{bookmark.sectionLabel}» ثبت شده است.</span>
                  <button
                    type="button"
                    onClick={() => scrollToSection(bookmark.sectionAnchor)}
                    className="font-semibold underline underline-offset-4 hover:text-[#1D3250] cursor-pointer"
                  >
                    رفتن به محل مطالعه
                  </button>
                </div>
              )}
            </header>

            {/* 2. Introduction & Definition */}
            {lesson.introduction && (
              <section id="kc-section-introduction" className="scroll-mt-20 space-y-2">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
                  <BookMarked className="h-4 w-4 text-[#B99A62]" />
                  <span>مقدمه و تعریف</span>
                </h2>
                <div className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-4 text-sm leading-8 text-[#243447] whitespace-pre-line">
                  <InlineFormulaText text={lesson.introduction} />
                </div>
              </section>
            )}

            {/* 3. Learning Objectives */}
            {lesson.learningObjectives.length > 0 && (
              <section id="kc-section-objectives" className="scroll-mt-20 space-y-2.5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
                  <Target className="h-4 w-4 text-[#2E524E]" />
                  <span>اهداف یادگیری</span>
                </h2>
                <ul className="space-y-2 pr-1">
                  {lesson.learningObjectives.map((obj, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-sm leading-7 text-[#263448]"
                    >
                      <CheckCircle2 className="mt-1.5 h-4 w-4 shrink-0 text-[#2E524E]" />
                      <InlineFormulaText text={obj} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* 4. Full Content (with inline LTR formula support) */}
            {lesson.fullContent && (
              <section id="kc-section-full-content" className="scroll-mt-20 space-y-2.5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
                  <FileText className="h-4 w-4 text-[#243B5A]" />
                  <span>توضیحات کامل</span>
                </h2>
                <div className="space-y-3 text-sm leading-8 text-[#263448] max-w-[78ch]">
                  {lesson.fullContent.split(/\n{2,}/).map((para, idx) => (
                    <p key={idx} className="whitespace-pre-line">
                      <InlineFormulaText text={para.trim()} />
                    </p>
                  ))}
                </div>
              </section>
            )}

            {/* 5. Execution Steps */}
            {lesson.executionSteps.length > 0 && (
              <section id="kc-section-execution-steps" className="scroll-mt-20 space-y-2.5">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
                  <ListChecks className="h-4 w-4 text-[#2E524E]" />
                  <span>مراحل و روش اجرا</span>
                </h2>
                <ol className="space-y-2.5">
                  {lesson.executionSteps.map((step, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 rounded-xl border border-[#EFECE4] bg-[#FAF8F3]/70 p-3.5 text-sm leading-7 text-[#263448]"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#243B5A] text-xs font-bold text-[#FAF8F3] tabular-nums">
                        {toPersianDigits(idx + 1)}
                      </span>
                      <InlineFormulaText text={step} />
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {/* 5b. Dedicated Computational Formulas (Section H) */}
            {lesson.formulas && lesson.formulas.length > 0 && (
              <section id="kc-section-formulas" className="scroll-mt-20 space-y-3">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
                  <Calculator className="h-4 w-4 text-[#243B5A]" />
                  <span>فرمول‌ها و روابط محاسباتی</span>
                </h2>
                <div className="space-y-3">
                  {lesson.formulas.map((fm) => (
                    <FormulaBlockView key={fm.id} formula={fm} />
                  ))}
                </div>
              </section>
            )}

            {/* 6. Practical Examples */}
            {lesson.practicalExamples.length > 0 && (
              <section id="kc-section-practical-examples" className="scroll-mt-20 space-y-3">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
                  <Lightbulb className="h-4 w-4 text-[#B99A62]" />
                  <span>مثال‌های کاربردی</span>
                </h2>
                <div className="space-y-3">
                  {lesson.practicalExamples.map((ex, idx) => (
                    <div
                      key={ex.id}
                      className="rounded-xl border border-[#E5DEC9] bg-[#FDFBF6] p-4 space-y-2"
                    >
                      <div className="text-xs font-bold text-[#1D3250]">
                        مثال {toPersianDigits(idx + 1)}: {ex.title}
                      </div>
                      {ex.scenario && (
                        <p className="text-xs leading-7 text-[#263448] whitespace-pre-line">
                          <span className="font-semibold text-[#5B6573]">شرح مسئله: </span>
                          <InlineFormulaText text={ex.scenario} />
                        </p>
                      )}
                      {ex.solutionOrOutcome && (
                        <p className="text-xs leading-7 text-[#2E524E] whitespace-pre-line">
                          <span className="font-semibold">راهکار / نتیجه: </span>
                          <InlineFormulaText text={ex.solutionOrOutcome} />
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 7. Tables & Charts */}
            {(lesson.tables.length > 0 || lesson.charts.length > 0) && (
              <section id="kc-section-tables-charts" className="scroll-mt-20 space-y-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
                  <Table2 className="h-4 w-4 text-[#243B5A]" />
                  <span>جداول و نمودارها</span>
                </h2>

                {lesson.tables.map((table) => (
                  <div key={table.id} className="space-y-2">
                    <div className="text-xs font-bold text-[#1D3250]">{table.title}</div>
                    <div className="overflow-x-auto rounded-xl border border-[#E2DDD2]">
                      <table className="w-full text-right text-xs border-collapse">
                        <thead>
                          <tr className="bg-[#FAF8F3] border-b border-[#E2DDD2]">
                            {table.headers.map((h, i) => (
                              <th
                                key={i}
                                className="px-3.5 py-2.5 font-bold text-[#1D3250] whitespace-nowrap"
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFECE4]">
                          {table.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-[#FAF8F3]/60">
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="px-3.5 py-2.5 text-[#263448] leading-6 tabular-nums"
                                >
                                  <InlineFormulaText text={cell} />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {table.caption && <p className="text-[11px] text-[#667180]">{table.caption}</p>}
                  </div>
                ))}

                {lesson.charts.map((chart) => (
                  <LessonChartRenderer key={chart.id} chart={chart} />
                ))}
              </section>
            )}

            {/* 8. Subtopics */}
            {lesson.subtopics.length > 0 && (
              <section id="kc-section-subtopics" className="scroll-mt-20 space-y-3">
                <h2 className="text-sm font-bold text-[#1D3250]">زیرموضوع‌ها</h2>
                <div className="space-y-3">
                  {lesson.subtopics.map((sub, idx) => (
                    <div
                      key={sub.id}
                      className="rounded-xl border border-[#EFECE4] bg-[#FAF8F3]/50 p-4 space-y-1.5"
                    >
                      <h3 className="text-xs sm:text-sm font-bold text-[#1D3250]">
                        {toPersianDigits(idx + 1)}. {sub.title}
                      </h3>
                      <p className="text-xs sm:text-sm leading-7 text-[#263448] whitespace-pre-line">
                        <InlineFormulaText text={sub.content} />
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 9 & 10. Important Notes & Common Mistakes */}
            {(lesson.importantNotes.length > 0 || lesson.commonMistakes.length > 0) && (
              <section
                id="kc-section-notes-mistakes"
                className="scroll-mt-20 grid grid-cols-1 gap-4 md:grid-cols-2"
              >
                {lesson.importantNotes.length > 0 && (
                  <div className="rounded-xl border border-[#D4E3DE] bg-[#F5F9F7] p-4 space-y-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#2E524E]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>نکات مهم</span>
                    </h3>
                    <ul className="list-disc list-inside space-y-1.5 text-xs leading-7 text-[#263448]">
                      {lesson.importantNotes.map((note, idx) => (
                        <li key={idx}>
                          <InlineFormulaText text={note} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {lesson.commonMistakes.length > 0 && (
                  <div className="rounded-xl border border-[#EAD4D4] bg-[#FDF7F7] p-4 space-y-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#8E3535]">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>خطاهای رایج</span>
                    </h3>
                    <ul className="list-disc list-inside space-y-1.5 text-xs leading-7 text-[#263448]">
                      {lesson.commonMistakes.map((mistake, idx) => (
                        <li key={idx}>
                          <InlineFormulaText text={mistake} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            {/* 11. Related Terms & Related Lessons */}
            {(linkedTerms.length > 0 || relatedLessons.length > 0) && (
              <section className="border-t border-[#EFECE4] pt-5 space-y-4">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D3250]">
                  <Link2 className="h-4 w-4 text-[#243B5A]" />
                  <span>ارتباط با سایر موضوعات و اصطلاحات تخصصی</span>
                </h2>

                {linkedTerms.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#5B6573]">
                      اصطلاحات مرتبط در واژه‌نامه:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {linkedTerms.map((term) => (
                        <button
                          key={term.id}
                          type="button"
                          onClick={() => onSelectTerm(term.id)}
                          className="rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] hover:bg-[#FFFFFF] transition-colors cursor-pointer"
                        >
                          {term.persianTerm}
                          {term.englishTerm ? ` (${term.englishTerm})` : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {relatedLessons.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[#5B6573]">درس‌های مرتبط پیشنهادی:</div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {relatedLessons.map((rel) => (
                        <button
                          key={rel.contentId}
                          type="button"
                          onClick={() => onSelectLesson(rel)}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-3 text-right hover:border-[#243B5A] hover:bg-[#FFFFFF] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-[#1D3250]">
                              {rel.title}
                            </div>
                            <div className="truncate text-[11px] text-[#667180]">
                              {rel.chapterTitle} · {rel.sectionTitle}
                            </div>
                          </div>
                          <ChevronLeft className="h-4 w-4 shrink-0 text-[#5B6573]" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 12. References */}
            {lesson.references.length > 0 && (
              <section
                id="kc-section-references"
                className="scroll-mt-20 border-t border-[#EFECE4] pt-5 space-y-2.5"
              >
                <h2 className="text-sm font-bold text-[#1D3250]">منابع و مستندات</h2>
                {refLinkError && (
                  <div className="rounded-lg border border-[#EAD4D4] bg-[#FDF7F7] px-3 py-2 text-[11px] text-[#8E3535]">
                    {refLinkError}
                  </div>
                )}
                <ul className="space-y-2">
                  {lesson.references.map((ref) => (
                    <li
                      key={ref.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFECE4] bg-[#FAF8F3]/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold text-[#1D3250]">{ref.title}</div>
                        <div className="text-[11px] text-[#667180]">
                          {[ref.authority, ref.documentCode, ref.year].filter(Boolean).join(' · ')}
                        </div>
                        {ref.note && <div className="text-[11px] text-[#5B6573]">{ref.note}</div>}
                      </div>
                      {ref.url && ref.url.startsWith('https://') && (
                        <button
                          type="button"
                          onClick={() => handleOpenReferenceUrl(ref.url!)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                        >
                          <span>مشاهده مرجع</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {/* Per-Lesson Personal Notes Panel */}
          <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
              <div className="flex items-center gap-2">
                <StickyNote className="h-4 w-4 text-[#B99A62]" />
                <h3 className="text-sm font-bold text-[#1D3250]">
                  یادداشت‌های شخصی این درس ({toPersianDigits(lessonNotes.length)})
                </h3>
              </div>
              <span className="text-[11px] text-[#667180]">ذخیره‌سازی مستقل محلی (Local-First)</span>
            </div>

            <form onSubmit={handleSubmitNote} className="space-y-2.5">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="عنوان کوتاه یادداشت (اختیاری)..."
                className="h-9 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />
              <textarea
                rows={3}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="نکته، برداشت اجرایی یا پرسش خود درباره این درس را بنویسید..."
                className="w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-3 text-xs leading-6 text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={savingNote || !noteBody.trim()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{editingNoteId ? 'ذخیره ویرایش یادداشت' : 'ثبت یادداشت'}</span>
                </button>
                {editingNoteId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNoteId(null);
                      setNoteTitle('');
                      setNoteBody('');
                    }}
                    className="h-9 rounded-xl border border-[#D7D2C6] px-3 text-xs text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
                  >
                    انصراف
                  </button>
                )}
              </div>
            </form>

            {lessonNotes.length > 0 && (
              <div className="divide-y divide-[#EFECE4] border-t border-[#EFECE4]">
                {lessonNotes.map((note) => (
                  <div key={note.id} className="py-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-bold text-[#1D3250]">{note.title}</div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEditNote(note)}
                          className="text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                        >
                          ویرایش
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNote(note.id)}
                          className="text-[11px] font-medium text-[#9B3B3B] hover:underline cursor-pointer"
                        >
                          حذف
                        </button>
                      </div>
                    </div>
                    <p className="text-xs leading-6 text-[#263448] whitespace-pre-line">
                      {note.body}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* User-Initiated External Online Search */}
          <OnlineSearchBar
            initialQuery={lesson.title}
            domainHint={domain?.title}
            title="جست‌وجوی آنلاین تکمیلی برای این مبحث"
          />
        </article>
      </div>
    </div>
  );
};

/**
 * Renders true SVG Donut charts (`donut`), proportional horizontal bars (`bar`),
 * and structured step cards (`steps`) cleanly without heavy external runtime dependencies.
 */
const LessonChartRenderer: React.FC<{ chart: KnowledgeChartBlock }> = ({ chart }) => {
  const maxValue = Math.max(...chart.items.map((it) => Math.abs(it.value)), 1);
  const total = chart.items.reduce((sum, it) => sum + Math.max(it.value, 0), 0);

  if (chart.chartType === 'donut') {
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let cumulative = 0;

    return (
      <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-3.5">
        <div className="flex items-center gap-2 text-xs font-bold text-[#1D3250]">
          <PieChart className="h-4 w-4 text-[#2E524E]" />
          <span>{chart.title}</span>
        </div>

        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="relative mx-auto flex h-40 w-40 shrink-0 items-center justify-center sm:mx-0">
            <svg viewBox="0 0 160 160" className="h-40 w-40 -rotate-90" role="img" aria-label={chart.title}>
              <circle cx="80" cy="80" r={radius} fill="none" stroke="#E8E4DA" strokeWidth="20" />
              {total > 0 &&
                chart.items.map((item, idx) => {
                  const val = Math.max(item.value, 0);
                  const fraction = val / total;
                  const dash = fraction * circumference;
                  const offset = -cumulative * circumference;
                  cumulative += fraction;
                  const color = item.color || DONUT_PALETTE[idx % DONUT_PALETTE.length];
                  return (
                    <circle
                      key={idx}
                      cx="80"
                      cy="80"
                      r={radius}
                      fill="none"
                      stroke={color}
                      strokeWidth="20"
                      strokeDasharray={`${dash} ${circumference}`}
                      strokeDashoffset={offset}
                    />
                  );
                })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] text-[#667180]">مجموع</span>
              <span className="text-sm font-extrabold text-[#1D3250] tabular-nums">
                {toPersianDigits(total)}
              </span>
            </div>
          </div>

          <div className="flex-1 space-y-2">
            {chart.items.map((item, idx) => {
              const val = Math.max(item.value, 0);
              const pct = total > 0 ? Math.round((val / total) * 100) : 0;
              const color = item.color || DONUT_PALETTE[idx % DONUT_PALETTE.length];
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-3 w-3 shrink-0 rounded-sm"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate text-[#263448]">{item.label}</span>
                  </div>
                  <span className="shrink-0 tabular-nums font-semibold text-[#1D3250]">
                    {toPersianDigits(item.value)} {item.unit ?? ''} ({toPersianDigits(pct)}٪)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {chart.caption && <p className="text-[11px] text-[#667180]">{chart.caption}</p>}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-3">
      <div className="flex items-center gap-2 text-xs font-bold text-[#1D3250]">
        <BarChart3 className="h-4 w-4 text-[#2E524E]" />
        <span>{chart.title}</span>
      </div>

      {chart.chartType === 'steps' ? (
        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {chart.items.map((item, idx) => (
            <li
              key={idx}
              className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-3 flex items-center justify-between gap-2 text-xs"
            >
              <span className="font-medium text-[#1D3250]">
                {toPersianDigits(idx + 1)}. {item.label}
              </span>
              <span className="tabular-nums font-bold text-[#2E524E]">
                {toPersianDigits(item.value)} {item.unit ?? ''}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="space-y-2.5">
          {chart.items.map((item, idx) => {
            const pct = Math.round((Math.abs(item.value) / maxValue) * 100);
            return (
              <div key={idx} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#263448]">{item.label}</span>
                  <span className="tabular-nums font-semibold text-[#1D3250]">
                    {toPersianDigits(item.value)} {item.unit ?? ''}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E8E4DA]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(4, pct))}%`,
                      backgroundColor: item.color || DONUT_PALETTE[idx % DONUT_PALETTE.length],
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {chart.caption && <p className="text-[11px] text-[#667180]">{chart.caption}</p>}
    </div>
  );
};
