import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  Clock,
  Download,
  Edit3,
  Plus,
  Search,
  Star,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../../../utils/format';
import { KNOWLEDGE_DOMAINS, getDomainById } from '../registry';
import { searchKnowledgeCenter } from '../searchEngine';
import { exportKnowledgeWorkspaceSnapshot } from '../storage';
import {
  GlossaryTerm,
  KnowledgeBookmark,
  KnowledgeDomainId,
  KnowledgeFavorite,
  KnowledgeLesson,
  KnowledgeReadingHistoryEntry,
  KnowledgeUserNote,
} from '../types';

export type StudySubTab = 'notes' | 'favorites' | 'bookmarks' | 'history';

interface NotesAndStudyViewProps {
  initialSubTab?: StudySubTab;
  notes: KnowledgeUserNote[];
  favorites: KnowledgeFavorite[];
  bookmarks: KnowledgeBookmark[];
  history: KnowledgeReadingHistoryEntry[];
  lessons: KnowledgeLesson[];
  terms: GlossaryTerm[];
  onSaveNote: (note: KnowledgeUserNote) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
  onRemoveFavorite: (fav: KnowledgeFavorite) => Promise<void>;
  onDeleteBookmark: (lessonContentId: string) => Promise<void>;
  onOpenLessonById: (lessonContentId: string) => void;
  onOpenTermById: (termId: string) => void;
}

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return toPersianDigits(iso.slice(0, 10));
  }
}

export const NotesAndStudyView: React.FC<NotesAndStudyViewProps> = ({
  initialSubTab = 'notes',
  notes,
  favorites,
  bookmarks,
  history,
  lessons,
  onSaveNote,
  onDeleteNote,
  onRemoveFavorite,
  onDeleteBookmark,
  onOpenLessonById,
  onOpenTermById,
}) => {
  const [subTab, setSubTab] = useState<StudySubTab>(initialSubTab);
  const [noteQuery, setNoteQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [domainId, setDomainId] = useState<KnowledgeDomainId>('budget-training');
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);

  const lessonsById = useMemo(() => new Map(lessons.map((l) => [l.contentId, l])), [lessons]);

  const filteredNotes = useMemo(() => {
    const res = searchKnowledgeCenter(noteQuery, { lessons: [], terms: [], notes });
    return res.notes.map((r) => r.note);
  }, [noteQuery, notes]);

  const resetNoteForm = () => {
    setEditingNoteId(null);
    setTitle('');
    setBody('');
    setDomainId('budget-training');
    setTagsText('');
    setFormOpen(false);
  };

  const handleOpenEdit = (note: KnowledgeUserNote) => {
    setEditingNoteId(note.id);
    setTitle(note.title);
    setBody(note.body);
    setDomainId(note.domainId ?? 'budget-training');
    setTagsText(note.tags.join('، '));
    setFormOpen(true);
    setSubTab('notes');
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const existing = editingNoteId ? notes.find((n) => n.id === editingNoteId) : null;
      const tags = tagsText
        .split(/[،,]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      await onSaveNote({
        id: existing?.id ?? `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        lessonContentId: existing?.lessonContentId ?? null,
        lessonTitle: existing?.lessonTitle,
        domainId,
        title: title.trim() || 'یادداشت مطالعه بدون عنوان',
        body: body.trim(),
        tags,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
      resetNoteForm();
    } finally {
      setSaving(false);
    }
  };

  const handleExportWorkspace = async () => {
    const snapshot = await exportKnowledgeWorkspaceSnapshot();
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `knowledge-center-study-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const tabs: { id: StudySubTab; label: string; count: number; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'notes', label: 'یادداشت‌های شخصی', count: notes.length, icon: StickyNote },
    { id: 'favorites', label: 'مطالب موردعلاقه', count: favorites.length, icon: Star },
    { id: 'bookmarks', label: 'نشانه‌های محل مطالعه', count: bookmarks.length, icon: Bookmark },
    { id: 'history', label: 'آخرین مطالب مطالعه‌شده', count: history.length, icon: Clock },
  ];

  return (
    <div className="space-y-4">
      {/* Header + Subtab Switcher */}
      <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#1D3250]">یادداشت‌های شخصی و پیگیری مطالعه</h2>
            <p className="text-xs leading-6 text-[#5B6573]">
              تمامی یادداشت‌ها، علاقه‌مندی‌ها، نشانه‌های محل مطالعه و سابقه مطالعه شما به‌صورت کاملاً مستقل و محلی (Local-First) نگهداری می‌شوند.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportWorkspace}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>پشتیبان‌گیری JSON مطالعه</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab('notes');
                setFormOpen((v) => !v);
              }}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#243B5A] px-3.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] transition-colors cursor-pointer"
            >
              {formOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{formOpen ? 'بستن فرم' : 'یادداشت جدید'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 border-b border-[#EFECE4]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[#243B5A] text-[#1D3250] font-bold'
                    : 'border-transparent text-[#5B6573] hover:text-[#1D3250]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                <span className="tabular-nums text-[11px] text-[#788290]">
                  ({toPersianDigits(tab.count)})
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* SubTab 1: Personal Notes */}
      {subTab === 'notes' && (
        <div className="space-y-4">
          {formOpen && (
            <form
              onSubmit={handleSubmitNote}
              className="rounded-[var(--app-radius)] border border-[#243B5A]/30 bg-[#FFFFFF] p-4 sm:p-5 space-y-3"
            >
              <div className="text-sm font-bold text-[#1D3250]">
                {editingNoteId ? 'ویرایش یادداشت شخصی' : 'ثبت یادداشت شخصی جدید'}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="عنوان یادداشت..."
                  className="h-9 rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                />
                <select
                  value={domainId}
                  onChange={(e) => setDomainId(e.target.value as KnowledgeDomainId)}
                  className="h-9 rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
                >
                  {KNOWLEDGE_DOMAINS.map((d) => (
                    <option key={d.id} value={d.id}>
                      حوزه مرتبط: {d.title}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={4}
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="متن یادداشت، خلاصه مطالعه یا نکات اجرایی خود را اینجا بنویسید..."
                className="w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-3 text-xs leading-6 text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />

              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="برچسب‌ها (با ویرگول جدا کنید، اختیاری)..."
                className="h-9 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={saving || !body.trim()}
                  className="h-9 rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
                >
                  {editingNoteId ? 'ذخیره تغییرات' : 'ذخیره یادداشت'}
                </button>
                <button
                  type="button"
                  onClick={resetNoteForm}
                  className="h-9 rounded-xl border border-[#D7D2C6] px-3.5 text-xs text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
                >
                  انصراف
                </button>
              </div>
            </form>
          )}

          <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-[#788290]" />
              <input
                type="search"
                value={noteQuery}
                onChange={(e) => setNoteQuery(e.target.value)}
                placeholder="جست‌وجو در عنوان، متن و برچسب یادداشت‌های شخصی..."
                className="h-9 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] pr-9 pl-9 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />
              {noteQuery && (
                <button
                  type="button"
                  onClick={() => setNoteQuery('')}
                  className="absolute left-2 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[#788290] hover:bg-[#E8E5DE] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {filteredNotes.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#667180]">
                {notes.length === 0
                  ? 'هنوز یادداشتی ثبت نکرده‌اید. از دکمه «یادداشت جدید» برای شروع یادداشت‌برداری استفاده کنید.'
                  : `یادداشتی مطابق با «${noteQuery}» پیدا نشد.`}
              </div>
            ) : (
              <div className="divide-y divide-[#EFECE4]">
                {filteredNotes.map((note) => {
                  const dom = note.domainId ? getDomainById(note.domainId) : undefined;
                  const hasLesson = note.lessonContentId && lessonsById.has(note.lessonContentId);
                  return (
                    <div key={note.id} className="py-3.5 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <h4 className="text-xs sm:text-sm font-bold text-[#1D3250]">
                            {note.title}
                          </h4>
                          <div className="text-[11px] text-[#667180]">
                            {[
                              dom?.title,
                              note.lessonTitle ? `درس: ${note.lessonTitle}` : 'یادداشت عمومی',
                              `بروزرسانی: ${formatShortDate(note.updatedAt)}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {hasLesson && note.lessonContentId && (
                            <button
                              type="button"
                              onClick={() => onOpenLessonById(note.lessonContentId!)}
                              className="text-[11px] font-medium text-[#2E524E] hover:underline cursor-pointer"
                            >
                              مشاهده درس
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(note)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E2DDD2] text-[#243B5A] hover:bg-[#FAF8F3] cursor-pointer"
                            title="ویرایش"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteNote(note.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#EAD4D4] text-[#9B3B3B] hover:bg-[#FDF7F7] cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs leading-7 text-[#263448] whitespace-pre-line">
                        {note.body}
                      </p>

                      {note.tags.length > 0 && (
                        <div className="text-[11px] text-[#667180]">
                          برچسب‌ها: {note.tags.join(' · ')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SubTab 2: Favorites */}
      {subTab === 'favorites' && (
        <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          {favorites.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#667180]">
              هنوز درس یا اصطلاحی به فهرست علاقه‌مندی‌ها اضافه نشده است.
            </div>
          ) : (
            <div className="divide-y divide-[#EFECE4]">
              {favorites.map((fav) => (
                <div
                  key={fav.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (fav.targetType === 'lesson') {
                        onOpenLessonById(fav.targetId);
                      } else {
                        onOpenTermById(fav.targetId);
                      }
                    }}
                    className="flex-1 text-right group cursor-pointer"
                  >
                    <div className="text-xs sm:text-sm font-bold text-[#1D3250] group-hover:text-[#2E524E]">
                      {fav.title}
                    </div>
                    <div className="text-[11px] text-[#667180]">
                      {fav.targetType === 'lesson' ? 'درس آموزشی' : 'اصطلاح واژه‌نامه'} · ثبت‌شده در{' '}
                      {formatShortDate(fav.addedAt)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveFavorite(fav)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#EAD4D4] px-2.5 py-1 text-[11px] text-[#9B3B3B] hover:bg-[#FDF7F7] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>حذف</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SubTab 3: Bookmarks */}
      {subTab === 'bookmarks' && (
        <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          {bookmarks.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#667180]">
              هنوز نشانه‌ای برای محل مطالعه ثبت نشده است. هنگام مطالعه هر درس می‌توانید بخش فعلی را نشانه‌گذاری کنید.
            </div>
          ) : (
            <div className="divide-y divide-[#EFECE4]">
              {bookmarks.map((bm) => (
                <div
                  key={bm.lessonContentId}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <button
                    type="button"
                    onClick={() => onOpenLessonById(bm.lessonContentId)}
                    className="flex-1 text-right group cursor-pointer"
                  >
                    <div className="text-xs sm:text-sm font-bold text-[#1D3250] group-hover:text-[#2E524E]">
                      {bm.lessonTitle}
                    </div>
                    <div className="text-[11px] text-[#2E524E]">
                      محل نشانه: {bm.sectionLabel} · {formatShortDate(bm.updatedAt)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteBookmark(bm.lessonContentId)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#EAD4D4] px-2.5 py-1 text-[11px] text-[#9B3B3B] hover:bg-[#FDF7F7] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>حذف نشانه</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SubTab 4: Recently Read History */}
      {subTab === 'history' && (
        <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          {history.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#667180]">
              هنوز درسی مطالعه نشده است. با مطالعه هر درس، سابقه آن به‌صورت خودکار در این فهرست ثبت می‌شود.
            </div>
          ) : (
            <div className="divide-y divide-[#EFECE4]">
              {history.map((item) => (
                <button
                  key={item.lessonContentId}
                  type="button"
                  onClick={() => onOpenLessonById(item.lessonContentId)}
                  className="flex w-full items-center justify-between gap-3 py-3 text-right hover:bg-[#FAF8F3] px-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="truncate text-xs sm:text-sm font-bold text-[#1D3250]">
                      {item.lessonTitle}
                    </div>
                    <div className="truncate text-[11px] text-[#667180] tabular-nums">
                      {item.courseTitle} · {item.chapterTitle} · {toPersianDigits(item.visitCount)} بار مطالعه ·{' '}
                      {formatShortDate(item.lastVisitedAt)}
                    </div>
                  </div>
                  <ChevronLeft className="h-4 w-4 shrink-0 text-[#788290]" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
