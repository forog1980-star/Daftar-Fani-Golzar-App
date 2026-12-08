import React, { useEffect, useMemo, useState } from 'react';
import {
  BookA,
  ChevronLeft,
  Edit3,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../../../utils/format';
import { KNOWLEDGE_DOMAINS, getDomainById } from '../registry';
import { searchKnowledgeCenter } from '../searchEngine';
import { GlossaryTerm, KnowledgeDomainId, KnowledgeLesson } from '../types';
import { OnlineSearchBar } from './OnlineSearchBar';

interface GlossaryViewProps {
  terms: GlossaryTerm[];
  lessons: KnowledgeLesson[];
  favoriteTermIds: Set<string>;
  initialSelectedTermId?: string | null;
  onSelectLesson: (lesson: KnowledgeLesson) => void;
  onToggleFavoriteTerm: (term: GlossaryTerm) => void;
  onSaveCustomTerm: (term: GlossaryTerm) => Promise<void>;
  onDeleteCustomTerm: (termId: string) => Promise<void>;
}

export const GlossaryView: React.FC<GlossaryViewProps> = ({
  terms,
  lessons,
  favoriteTermIds,
  initialSelectedTermId = null,
  onSelectLesson,
  onToggleFavoriteTerm,
  onSaveCustomTerm,
  onDeleteCustomTerm,
}) => {
  const [query, setQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<KnowledgeDomainId | 'all'>('all');
  const [selectedTermId, setSelectedTermId] = useState<string | null>(initialSelectedTermId);

  // Keep selected term synchronized whenever parent requests opening a specific term
  useEffect(() => {
    if (initialSelectedTermId) {
      setSelectedTermId(initialSelectedTermId);
    }
  }, [initialSelectedTermId]);

  // Add/Edit custom term form
  const [formOpen, setFormOpen] = useState(false);
  const [editingTermId, setEditingTermId] = useState<string | null>(null);
  const [persianTerm, setPersianTerm] = useState('');
  const [englishTerm, setEnglishTerm] = useState('');
  const [termDomain, setTermDomain] = useState<KnowledgeDomainId>('budget-training');
  const [shortDefinition, setShortDefinition] = useState('');
  const [detailedExplanation, setDetailedExplanation] = useState('');
  const [practicalExample, setPracticalExample] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [linkedLessonIds, setLinkedLessonIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const lessonsById = useMemo(() => new Map(lessons.map((l) => [l.contentId, l])), [lessons]);

  const filteredTerms = useMemo(() => {
    const res = searchKnowledgeCenter(
      query,
      { lessons: [], terms, notes: [] },
      { domainId: domainFilter }
    );
    return res.terms.map((r) => r.term);
  }, [query, terms, domainFilter]);

  const activeTerm = useMemo(() => {
    if (selectedTermId) {
      const found = terms.find((t) => t.id === selectedTermId);
      if (found) return found;
    }
    return filteredTerms[0] ?? null;
  }, [selectedTermId, terms, filteredTerms]);

  const resetForm = () => {
    setEditingTermId(null);
    setPersianTerm('');
    setEnglishTerm('');
    setTermDomain('budget-training');
    setShortDefinition('');
    setDetailedExplanation('');
    setPracticalExample('');
    setKeywordsText('');
    setLinkedLessonIds([]);
    setFormOpen(false);
  };

  const handleOpenEdit = (term: GlossaryTerm) => {
    setEditingTermId(term.id);
    setPersianTerm(term.persianTerm);
    setEnglishTerm(term.englishTerm ?? '');
    setTermDomain(term.domainId ?? 'budget-training');
    setShortDefinition(term.shortDefinition);
    setDetailedExplanation(term.detailedExplanation);
    setPracticalExample(term.practicalExample ?? '');
    setKeywordsText(term.keywords.join('، '));
    setLinkedLessonIds(term.relatedLessonIds ?? []);
    setFormOpen(true);
  };

  const toggleLinkedLesson = (contentId: string) => {
    setLinkedLessonIds((prev) =>
      prev.includes(contentId) ? prev.filter((id) => id !== contentId) : [...prev, contentId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!persianTerm.trim() || !shortDefinition.trim()) return;
    setSaving(true);
    try {
      const id =
        editingTermId ?? `user-term-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const keywords = keywordsText
        .split(/[،,]+/)
        .map((k) => k.trim())
        .filter(Boolean);

      await onSaveCustomTerm({
        id,
        persianTerm: persianTerm.trim(),
        englishTerm: englishTerm.trim() || undefined,
        shortDefinition: shortDefinition.trim(),
        detailedExplanation: detailedExplanation.trim(),
        practicalExample: practicalExample.trim() || undefined,
        domainId: termDomain,
        relatedLessonIds: linkedLessonIds,
        keywords,
        source: 'user',
        updatedAt: new Date().toISOString(),
      });
      setSelectedTermId(id);
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Controls */}
      <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BookA className="h-4.5 w-4.5 text-[#B99A62]" />
              <h2 className="text-base font-bold text-[#1D3250]">واژه‌نامه تخصصی دفتر فنی</h2>
            </div>
            <p className="text-xs leading-6 text-[#5B6573]">
              بانک مستقل اصطلاحات فارسی و انگلیسی دفتر فنی؛ علاوه بر ثبت اصطلاحات شخصی، اصطلاحات بسته‌های آموزشی آینده نیز به‌صورت خودکار در این بخش همگام‌سازی می‌شوند.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (formOpen) {
                resetForm();
              } else {
                setFormOpen(true);
              }
            }}
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] transition-colors cursor-pointer"
          >
            {formOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>{formOpen ? 'بستن فرم ثبت اصطلاح' : 'ثبت اصطلاح جدید'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-8">
            <Search className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#788290]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جست‌وجوی اصطلاح فارسی، معادل انگلیسی، تعریف یا کلیدواژه..."
              className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] pr-9 pl-9 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute left-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[#788290] hover:bg-[#E8E5DE] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="md:col-span-4">
            <select
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value as KnowledgeDomainId | 'all')}
              aria-label="فیلتر حوزه تخصصی واژه‌نامه"
              className="h-10 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="all">همه حوزه‌های تخصصی ({toPersianDigits(terms.length)} اصطلاح)</option>
              {KNOWLEDGE_DOMAINS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Add / Edit Custom Term Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-[var(--app-radius)] border border-[#243B5A]/30 bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5"
        >
          <div className="text-sm font-bold text-[#1D3250]">
            {editingTermId ? 'ویرایش اصطلاح تخصصی' : 'افزودن اصطلاح جدید به واژه‌نامه محلی'}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5B6573]">اصطلاح فارسی *</label>
              <input
                type="text"
                required
                value={persianTerm}
                onChange={(e) => setPersianTerm(e.target.value)}
                placeholder="عنوان دقیق اصطلاح فارسی"
                className="h-9 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5B6573]">معادل انگلیسی (اختیاری)</label>
              <input
                type="text"
                dir="ltr"
                value={englishTerm}
                onChange={(e) => setEnglishTerm(e.target.value)}
                placeholder="English Equivalent"
                className="h-9 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5B6573]">حوزه موضوعی</label>
              <select
                value={termDomain}
                onChange={(e) => setTermDomain(e.target.value as KnowledgeDomainId)}
                className="h-9 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {KNOWLEDGE_DOMAINS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#5B6573]">تعریف کوتاه *</label>
            <input
              type="text"
              required
              value={shortDefinition}
              onChange={(e) => setShortDefinition(e.target.value)}
              placeholder="تعریف خلاصه و دقیق در یک تا دو جمله"
              className="h-9 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5B6573]">توضیح تفصیلی</label>
              <textarea
                rows={3}
                value={detailedExplanation}
                onChange={(e) => setDetailedExplanation(e.target.value)}
                placeholder="شرح کامل‌تر، شرایط کاربرد و نکات فنی اصطلاح..."
                className="w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-3 text-xs leading-6 text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5B6573]">مثال کاربردی (اختیاری)</label>
              <textarea
                rows={3}
                value={practicalExample}
                onChange={(e) => setPracticalExample(e.target.value)}
                placeholder="مثال واقعی از کاربرد این اصطلاح در کارهای دفتر فنی..."
                className="w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] p-3 text-xs leading-6 text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#5B6573]">
              کلمات کلیدی (با ویرگول جدا کنید)
            </label>
            <input
              type="text"
              value={keywordsText}
              onChange={(e) => setKeywordsText(e.target.value)}
              placeholder="کلیدواژه اول، کلیدواژه دوم..."
              className="h-9 w-full rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs text-[#1D3250] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          {lessons.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#5B6573]">
                اتصال به درس‌های مرتبط (اختیاری)
              </label>
              <div className="max-h-36 overflow-y-auto rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {lessons.map((l) => (
                  <label
                    key={l.contentId}
                    className="flex items-center gap-2 text-xs text-[#263448] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={linkedLessonIds.includes(l.contentId)}
                      onChange={() => toggleLinkedLesson(l.contentId)}
                      className="rounded border-[#D7D2C6]"
                    />
                    <span className="truncate">{l.title}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving || !persianTerm.trim() || !shortDefinition.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
            >
              <span>{editingTermId ? 'ذخیره تغییرات' : 'ثبت در واژه‌نامه'}</span>
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="h-9 rounded-xl border border-[#D7D2C6] px-3.5 text-xs text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
            >
              انصراف
            </button>
          </div>
        </form>
      )}

      {/* Terms Master-Detail or Honest Empty State */}
      {filteredTerms.length === 0 ? (
        <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-6 sm:p-8 text-center space-y-3">
          <BookA className="mx-auto h-8 w-8 text-[#B99A62]" />
          <div className="text-sm font-bold text-[#1D3250]">
            {terms.length === 0
              ? 'واژه‌نامه آماده دریافت اصطلاحات تخصصی است'
              : `اصطلاحی مطابق با «${query}» یافت نشد`}
          </div>
          <p className="mx-auto max-w-xl text-xs leading-6 text-[#5B6573]">
            {terms.length === 0
              ? 'در نسخه زیرساخت، هیچ اصطلاح ساختگی درج نشده است. می‌توانید همین اکنون اصطلاحات تخصصی واحد خود را ثبت کنید یا پس از بارگذاری بسته‌های محتوایی، واژه‌نامه به‌طور خودکار تکمیل خواهد شد.'
              : 'می‌توانید عبارت جست‌وجو را تغییر دهید یا همین عبارت را به‌صورت مستقیم در جست‌وجوی آنلاین بررسی کنید.'}
          </p>
          {query.trim() && (
            <div className="pt-2 text-right">
              <OnlineSearchBar initialQuery={query} compact title="بررسی آنلاین این اصطلاح" />
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Term List */}
          <div className="lg:col-span-5 rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] divide-y divide-[#EFECE4] overflow-hidden">
            {filteredTerms.map((term) => {
              const isSelected = activeTerm?.id === term.id;
              const dom = term.domainId ? getDomainById(term.domainId) : undefined;
              return (
                <button
                  key={term.id}
                  type="button"
                  onClick={() => setSelectedTermId(term.id)}
                  className={`flex w-full items-start justify-between gap-2 p-3.5 text-right transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#F3F6FA]' : 'hover:bg-[#FAF8F3]'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-xs sm:text-sm font-bold text-[#1D3250]">
                        {term.persianTerm}
                      </span>
                      {term.englishTerm && (
                        <span dir="ltr" className="text-[11px] font-medium text-[#667180]">
                          {term.englishTerm}
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-2 text-[11px] leading-5 text-[#5B6573]">
                      {term.shortDefinition}
                    </p>
                    <div className="text-[10px] text-[#788290]">
                      {[dom?.title, term.source === 'user' ? 'ثبت شخصی' : 'بسته آموزشی']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <ChevronLeft className="mt-1 h-4 w-4 shrink-0 text-[#788290]" />
                </button>
              );
            })}
          </div>

          {/* Term Detail Panel */}
          {activeTerm && (
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFECE4] pb-3.5">
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-[#1D3250]">{activeTerm.persianTerm}</h3>
                    {activeTerm.englishTerm && (
                      <div dir="ltr" className="text-xs font-medium text-[#2E524E] text-right">
                        {activeTerm.englishTerm}
                      </div>
                    )}
                    <div className="text-[11px] text-[#667180]">
                      {[
                        activeTerm.domainId ? getDomainById(activeTerm.domainId)?.title : null,
                        activeTerm.source === 'user'
                          ? 'اصطلاح شخصی ذخیره‌شده محلی'
                          : 'منبع: بسته محتوایی',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleFavoriteTerm(activeTerm)}
                      className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs transition-colors cursor-pointer ${
                        favoriteTermIds.has(activeTerm.id)
                          ? 'border-[#B99A62] bg-[#FDF8EC] text-[#8B6B2E]'
                          : 'border-[#D7D2C6] bg-[#FAF8F3] text-[#243B5A]'
                      }`}
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          favoriteTermIds.has(activeTerm.id)
                            ? 'fill-[#B99A62] text-[#B99A62]'
                            : ''
                        }`}
                      />
                      <span>علاقه‌مندی</span>
                    </button>

                    {activeTerm.source === 'user' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(activeTerm)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#EAE6DC] cursor-pointer"
                          title="ویرایش اصطلاح"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteCustomTerm(activeTerm.id);
                            setSelectedTermId(null);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#EAD4D4] bg-[#FDF7F7] text-[#9B3B3B] hover:bg-[#F9E6E6] cursor-pointer"
                          title="حذف اصطلاح"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[#243B5A]">تعریف کوتاه</div>
                  <p className="text-sm leading-7 text-[#1D3250]">{activeTerm.shortDefinition}</p>
                </div>

                {activeTerm.detailedExplanation && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-[#243B5A]">توضیح تفصیلی</div>
                    <p className="text-xs sm:text-sm leading-7 text-[#263448] whitespace-pre-line">
                      {activeTerm.detailedExplanation}
                    </p>
                  </div>
                )}

                {activeTerm.practicalExample && (
                  <div className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-3.5 space-y-1">
                    <div className="text-xs font-bold text-[#2E524E]">مثال کاربردی</div>
                    <p className="text-xs leading-7 text-[#263448] whitespace-pre-line">
                      {activeTerm.practicalExample}
                    </p>
                  </div>
                )}

                {activeTerm.relatedLessonIds.length > 0 && (
                  <div className="space-y-2 border-t border-[#EFECE4] pt-3.5">
                    <div className="text-xs font-bold text-[#1D3250]">درس‌های مرتبط با این اصطلاح</div>
                    <div className="space-y-1.5">
                      {activeTerm.relatedLessonIds.map((lessonId) => {
                        const foundLesson = lessonsById.get(lessonId);
                        if (!foundLesson) {
                          return (
                            <div
                              key={lessonId}
                              className="rounded-lg border border-dashed border-[#D7D2C6] bg-[#FAF8F3] px-3 py-2 text-[11px] text-[#788290]"
                            >
                              ارجاع به درس ({lessonId}) — در بسته‌های بارگذاری‌شده فعلی موجود نیست.
                            </div>
                          );
                        }
                        return (
                          <button
                            key={lessonId}
                            type="button"
                            onClick={() => onSelectLesson(foundLesson)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-2 text-right text-xs font-medium text-[#1D3250] hover:border-[#243B5A] hover:bg-[#FFFFFF] cursor-pointer"
                          >
                            <span>{foundLesson.title}</span>
                            <ChevronLeft className="h-3.5 w-3.5 text-[#5B6573]" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <OnlineSearchBar
                initialQuery={
                  activeTerm.englishTerm
                    ? `${activeTerm.persianTerm} (${activeTerm.englishTerm})`
                    : activeTerm.persianTerm
                }
                domainHint={
                  activeTerm.domainId ? getDomainById(activeTerm.domainId)?.title : undefined
                }
                compact
                title="جست‌وجوی تکمیلی آنلاین برای این اصطلاح"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
