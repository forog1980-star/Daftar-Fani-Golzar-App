import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Download,
  Edit3,
  Package,
  Plus,
  RotateCcw,
  Search,
  Star,
  StickyNote,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../../../utils/format';
import { saveKnowledgeJsonFile } from '../fileTransfer';
import { KNOWLEDGE_DOMAINS, getDomainById } from '../registry';
import { searchKnowledgeCenter } from '../searchEngine';
import {
  executeKnowledgeBackupRestore,
  exportKnowledgeWorkspaceSnapshot,
  previewKnowledgeBackupRestore,
} from '../storage';
import {
  GlossaryTerm,
  KnowledgeBackupType,
  KnowledgeBookmark,
  KnowledgeConflictPolicy,
  KnowledgeDomainId,
  KnowledgeFavorite,
  KnowledgeLesson,
  KnowledgeReadingHistoryEntry,
  KnowledgeRestorePreview,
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
  onWorkspaceRestored: () => Promise<void>;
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
  terms,
  onSaveNote,
  onDeleteNote,
  onRemoveFavorite,
  onDeleteBookmark,
  onOpenLessonById,
  onOpenTermById,
  onWorkspaceRestored,
}) => {
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<StudySubTab>(initialSubTab);
  const [noteQuery, setNoteQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [domainId, setDomainId] = useState<KnowledgeDomainId>('budget-training');
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);

  // Backup & Atomic Restore state (Section A & J)
  const [exportingType, setExportingType] = useState<KnowledgeBackupType | null>(null);
  const [restorePreview, setRestorePreview] = useState<KnowledgeRestorePreview | null>(null);
  const [conflictPolicy, setConflictPolicy] = useState<KnowledgeConflictPolicy>('skip');
  const [restoring, setRestoring] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const lessonsById = useMemo(() => new Map(lessons.map((l) => [l.contentId, l])), [lessons]);
  const termsById = useMemo(() => new Map(terms.map((t) => [t.id, t])), [terms]);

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

  const handleExportWorkspace = async (backupType: KnowledgeBackupType) => {
    setBackupNotice(null);
    setExportingType(backupType);
    try {
      const snapshot = await exportKnowledgeWorkspaceSnapshot(backupType);
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename =
        backupType === 'full'
          ? `knowledge-center-full-backup-${dateStr}.json`
          : `knowledge-center-personal-backup-${dateStr}.json`;

      const outcome = await saveKnowledgeJsonFile(filename, snapshot, 'backups');
      if (outcome.cancelled) return;
      if (outcome.ok) {
        const label =
          backupType === 'full'
            ? 'پشتیبان کامل مرکز دانش (شامل داده‌های شخصی و بسته‌های محتوایی)'
            : 'پشتیبان فضای شخصی مطالعه';
        setBackupNotice({
          kind: 'success',
          text: outcome.savedPath
            ? `${label} در مسیر «${outcome.savedPath}» ذخیره شد.`
            : `${label} با نام «${outcome.filename}» دانلود شد.`,
        });
      } else {
        setBackupNotice({
          kind: 'error',
          text: outcome.error || 'ذخیره فایل پشتیبان ناموفق بود.',
        });
      }
    } catch (err) {
      setBackupNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'خطا در تهیه فایل پشتیبان.',
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupNotice(null);
    setRestorePreview(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setBackupNotice({
          kind: 'error',
          text: 'فایل انتخاب‌شده قالب JSON معتبر ندارد و قابل بازیابی نیست.',
        });
        return;
      }
      const preview = await previewKnowledgeBackupRestore(parsed);
      setRestorePreview(preview);
      setConflictPolicy('skip');
    } catch (err) {
      setBackupNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'بررسی فایل پشتیبان با خطا مواجه شد.',
      });
    } finally {
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const handleExecuteRestore = async () => {
    if (!restorePreview || !restorePreview.valid) return;
    setRestoring(true);
    setBackupNotice(null);
    try {
      const res = await executeKnowledgeBackupRestore(restorePreview, conflictPolicy);
      if (!res.ok) {
        setBackupNotice({
          kind: 'error',
          text: res.error || 'بازیابی انجام نشد و وضعیت قبلی حفظ شد.',
        });
        return;
      }
      await onWorkspaceRestored();
      setRestorePreview(null);
      const { added, overwritten, keptBoth, skippedDuplicates, skippedConflicts } =
        res.appliedCounts;
      setBackupNotice({
        kind: 'success',
        text: `بازیابی اتمی با موفقیت انجام شد: ${toPersianDigits(added)} مورد جدید افزوده شد، ${toPersianDigits(overwritten)} مورد جایگزین، ${toPersianDigits(keptBoth)} مورد به‌صورت دو نسخه حفظ، ${toPersianDigits(skippedDuplicates)} مورد تکراری و ${toPersianDigits(skippedConflicts)} مورد متعارض رد شد.`,
      });
    } catch (err) {
      setBackupNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'خطای غیرمنتظره هنگام بازیابی.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const tabs: {
    id: StudySubTab;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'notes', label: 'یادداشت‌های شخصی', count: notes.length, icon: StickyNote },
    { id: 'favorites', label: 'مطالب موردعلاقه', count: favorites.length, icon: Star },
    { id: 'bookmarks', label: 'نشانه‌های محل مطالعه', count: bookmarks.length, icon: Bookmark },
    { id: 'history', label: 'آخرین مطالب مطالعه‌شده', count: history.length, icon: Clock },
  ];

  const previewRows = restorePreview
    ? [
        { label: 'یادداشت‌های شخصی', stat: restorePreview.categories.notes },
        { label: 'مطالب موردعلاقه', stat: restorePreview.categories.favorites },
        { label: 'نشانه‌های مطالعه', stat: restorePreview.categories.bookmarks },
        { label: 'سابقه مطالعه', stat: restorePreview.categories.history },
        { label: 'اصطلاحات شخصی واژه‌نامه', stat: restorePreview.categories.customTerms },
        ...(restorePreview.backupType === 'full'
          ? [{ label: 'بسته‌های محتوایی JSON', stat: restorePreview.categories.importedPacks }]
          : []),
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* Header + Backup/Restore Controls + Subtab Switcher */}
      <section className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#1D3250]">یادداشت‌های شخصی و پیگیری مطالعه</h2>
            <p className="text-xs leading-6 text-[#5B6573]">
              تمامی یادداشت‌ها، علاقه‌مندی‌ها، نشانه‌های محل مطالعه و سابقه مطالعه شما به‌صورت کاملاً مستقل و محلی (Local-First) نگهداری می‌شوند و دارای پشتیبان‌گیری و بازیابی امن هستند.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleSelectRestoreFile}
              className="hidden"
            />

            <button
              type="button"
              disabled={exportingType !== null || restoring}
              onClick={() => handleExportWorkspace('personal')}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#EAE6DC] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {exportingType === 'personal' ? 'در حال تهیه...' : 'پشتیبان فضای شخصی'}
              </span>
            </button>

            <button
              type="button"
              disabled={exportingType !== null || restoring}
              onClick={() => handleExportWorkspace('full')}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#2E524E] hover:bg-[#EAE6DC] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Package className="h-3.5 w-3.5" />
              <span>
                {exportingType === 'full' ? 'در حال تهیه...' : 'پشتیبان کامل مرکز دانش'}
              </span>
            </button>

            <button
              type="button"
              disabled={exportingType !== null || restoring}
              onClick={() => restoreInputRef.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#243B5A]/30 bg-[#F2F5F9] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E4EBF4] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>بازیابی از پشتیبان (Restore)</span>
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

        {/* Backup / Restore Feedback */}
        {backupNotice && (
          <div
            className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-xs ${
              backupNotice.kind === 'success'
                ? 'border-[#C6DFD7] bg-[#F2F8F5] text-[#2E524E]'
                : 'border-[#EAD4D4] bg-[#FDF7F7] text-[#8E3535]'
            }`}
          >
            <div className="flex items-start gap-2">
              {backupNotice.kind === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span className="leading-6">{backupNotice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBackupNotice(null)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
              aria-label="بستن پیام"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Atomic Restore Preview & Conflict Resolution Panel (Section A) */}
        {restorePreview && (
          <div className="rounded-xl border border-[#243B5A]/30 bg-[#FAF8F3] p-4 space-y-3.5 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-[#1D3250]">
                  <RotateCcw className="h-4 w-4 text-[#243B5A]" />
                  <span>پیش‌نمایش بازیابی فایل پشتیبان (Dry-Run)</span>
                </div>
                {restorePreview.valid && (
                  <div className="text-[11px] text-[#5B6573]">
                    نوع پشتیبان:{' '}
                    <strong className="text-[#1D3250]">
                      {restorePreview.backupType === 'full'
                        ? 'کامل (فضای شخصی + بسته‌های محتوایی)'
                        : 'فضای شخصی مطالعه'}
                    </strong>{' '}
                    · نسخه ساختار:{' '}
                    <span dir="ltr" className="inline-block [unicode-bidi:isolate] font-mono">
                      {restorePreview.schemaVersion}
                    </span>
                    {restorePreview.exportedAt ? (
                      <>
                        {' '}
                        · تاریخ تهیه: {formatShortDate(restorePreview.exportedAt)}
                      </>
                    ) : null}
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={restoring}
                onClick={() => setRestorePreview(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D7D2C6] bg-[#FFFFFF] text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
                aria-label="بستن پیش‌نمایش"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {!restorePreview.valid ? (
              <div className="rounded-lg border border-[#EAD4D4] bg-[#FDF7F7] p-3 text-[#8E3535] space-y-1">
                <div className="font-bold">فایل پشتیبان معتبر نیست و بازیابی مسدود شد:</div>
                <ul className="list-disc list-inside space-y-0.5 pr-1">
                  {restorePreview.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <>
                {restorePreview.warnings.length > 0 && (
                  <div className="rounded-lg border border-[#E5D5A8] bg-[#FFFFFF] p-2.5 text-[11px] text-[#7A5E21] space-y-1">
                    <div className="flex items-center gap-1 font-bold">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>موارد نیازمند توجه پیش از بازیابی:</span>
                    </div>
                    <ul className="list-disc list-inside space-y-0.5 pr-1">
                      {restorePreview.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Summary Table */}
                <div className="overflow-x-auto rounded-lg border border-[#E2DDD2] bg-[#FFFFFF]">
                  <table className="w-full text-right text-[11px] tabular-nums">
                    <thead className="bg-[#F3EFE6] text-[#1D3250]">
                      <tr>
                        <th className="px-3 py-2 font-bold">دسته داده</th>
                        <th className="px-2.5 py-2 font-bold text-center">جدید</th>
                        <th className="px-2.5 py-2 font-bold text-center">تکراری (یکسان)</th>
                        <th className="px-2.5 py-2 font-bold text-center">متعارض</th>
                        <th className="px-2.5 py-2 font-bold text-center">نامعتبر</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE4]">
                      {previewRows.map((row) => (
                        <tr key={row.label}>
                          <td className="px-3 py-1.5 font-medium text-[#1D3250]">{row.label}</td>
                          <td className="px-2.5 py-1.5 text-center font-semibold text-[#2E524E]">
                            {toPersianDigits(row.stat.newCount)}
                          </td>
                          <td className="px-2.5 py-1.5 text-center text-[#667180]">
                            {toPersianDigits(row.stat.duplicateCount)}
                          </td>
                          <td className="px-2.5 py-1.5 text-center font-semibold text-[#8A6D2D]">
                            {toPersianDigits(row.stat.conflictCount)}
                          </td>
                          <td className="px-2.5 py-1.5 text-center text-[#8E3535]">
                            {toPersianDigits(row.stat.invalidCount)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#FAF8F3] font-bold">
                        <td className="px-3 py-2 text-[#1D3250]">جمع کل</td>
                        <td className="px-2.5 py-2 text-center text-[#2E524E]">
                          {toPersianDigits(restorePreview.totals.newCount)}
                        </td>
                        <td className="px-2.5 py-2 text-center text-[#667180]">
                          {toPersianDigits(restorePreview.totals.duplicateCount)}
                        </td>
                        <td className="px-2.5 py-2 text-center text-[#8A6D2D]">
                          {toPersianDigits(restorePreview.totals.conflictCount)}
                        </td>
                        <td className="px-2.5 py-2 text-center text-[#8E3535]">
                          {toPersianDigits(restorePreview.totals.invalidCount)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Conflict Policy Selector */}
                <div className="rounded-lg border border-[#E2DDD2] bg-[#FFFFFF] p-3 space-y-2">
                  <div className="font-bold text-[#1D3250]">
                    سیاست برخورد با رکوردهای متعارض (هیچ بازنویسی بی‌خبر انجام نمی‌شود):
                  </div>
                  <div className="space-y-1.5 text-[11px] text-[#3B4859]">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="kc-restore-policy"
                        checked={conflictPolicy === 'skip'}
                        onChange={() => setConflictPolicy('skip')}
                        className="mt-0.5 accent-[#243B5A]"
                      />
                      <span>
                        <strong>حفظ داده‌های فعلی (Skip):</strong> فقط موارد جدید اضافه می‌شوند و رکوردهای متعارض بدون تغییر باقی می‌مانند.
                      </span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="kc-restore-policy"
                        checked={conflictPolicy === 'keep-both'}
                        onChange={() => setConflictPolicy('keep-both')}
                        className="mt-0.5 accent-[#243B5A]"
                      />
                      <span>
                        <strong>نگهداری هر دو نسخه (Keep Both):</strong> برای یادداشت‌ها و اصطلاحات متعارض، نسخه بازیابی‌شده با شناسه جداگانه ذخیره می‌شود.
                      </span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="kc-restore-policy"
                        checked={conflictPolicy === 'overwrite'}
                        onChange={() => setConflictPolicy('overwrite')}
                        className="mt-0.5 accent-[#243B5A]"
                      />
                      <span>
                        <strong>جایگزینی با نسخه پشتیبان (Overwrite):</strong> رکوردهای متعارض با نسخه موجود در فایل پشتیبان جایگزین می‌شوند.
                      </span>
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={handleExecuteRestore}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{restoring ? 'در حال اجرای بازیابی...' : 'تأیید و اجرای بازیابی'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => setRestorePreview(null)}
                    className="h-9 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-3.5 text-xs text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
                  >
                    انصراف
                  </button>
                </div>
              </>
            )}
          </div>
        )}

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
                  const hasLesson = Boolean(
                    note.lessonContentId && lessonsById.has(note.lessonContentId)
                  );
                  const isOrphanedLesson = Boolean(note.lessonContentId && !hasLesson);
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
                          {isOrphanedLesson && (
                            <div className="text-[11px] text-[#8A6D2D]">
                              درس مرتبط در بسته‌های فعلی موجود نیست — یادداشت شما حفظ شده و پس از بارگذاری مجدد بسته دوباره متصل می‌شود.
                            </div>
                          )}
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

      {/* SubTab 2: Favorites (Orphan-Safe) */}
      {subTab === 'favorites' && (
        <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          {favorites.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#667180]">
              هنوز درس یا اصطلاحی به فهرست علاقه‌مندی‌ها اضافه نشده است.
            </div>
          ) : (
            <div className="divide-y divide-[#EFECE4]">
              {favorites.map((fav) => {
                const targetExists =
                  fav.targetType === 'lesson'
                    ? lessonsById.has(fav.targetId)
                    : termsById.has(fav.targetId);
                return (
                  <div
                    key={fav.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    {targetExists ? (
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
                          {fav.targetType === 'lesson' ? 'درس آموزشی' : 'اصطلاح واژه‌نامه'} ·
                          ثبت‌شده در {formatShortDate(fav.addedAt)}
                        </div>
                      </button>
                    ) : (
                      <div className="flex-1 text-right space-y-0.5">
                        <div className="text-xs sm:text-sm font-bold text-[#5B6573]">
                          {fav.title}
                        </div>
                        <div className="text-[11px] text-[#8A6D2D]">
                          {fav.targetType === 'lesson'
                            ? 'درس در بسته‌های فعلی موجود نیست — پس از بارگذاری مجدد بسته دوباره فعال می‌شود.'
                            : 'اصطلاح در بسته‌های فعلی موجود نیست — پس از بارگذاری مجدد بسته دوباره فعال می‌شود.'}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => onRemoveFavorite(fav)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#EAD4D4] px-2.5 py-1 text-[11px] text-[#9B3B3B] hover:bg-[#FDF7F7] cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>حذف</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SubTab 3: Bookmarks (Orphan-Safe) */}
      {subTab === 'bookmarks' && (
        <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          {bookmarks.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#667180]">
              هنوز نشانه‌ای برای محل مطالعه ثبت نشده است. هنگام مطالعه هر درس می‌توانید بخش فعلی را نشانه‌گذاری کنید.
            </div>
          ) : (
            <div className="divide-y divide-[#EFECE4]">
              {bookmarks.map((bm) => {
                const lessonExists = lessonsById.has(bm.lessonContentId);
                return (
                  <div
                    key={bm.lessonContentId}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    {lessonExists ? (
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
                    ) : (
                      <div className="flex-1 text-right space-y-0.5">
                        <div className="text-xs sm:text-sm font-bold text-[#5B6573]">
                          {bm.lessonTitle}
                        </div>
                        <div className="text-[11px] text-[#8A6D2D]">
                          درس در بسته‌های فعلی موجود نیست (محل نشانه: {bm.sectionLabel}) — پس از بارگذاری مجدد بسته دوباره فعال می‌شود.
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => onDeleteBookmark(bm.lessonContentId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#EAD4D4] px-2.5 py-1 text-[11px] text-[#9B3B3B] hover:bg-[#FDF7F7] cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>حذف نشانه</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SubTab 4: Recently Read History (Orphan-Safe) */}
      {subTab === 'history' && (
        <div className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] p-4">
          {history.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#667180]">
              هنوز درسی مطالعه نشده است. با مطالعه هر درس، سابقه آن به‌صورت خودکار در این فهرست ثبت می‌شود.
            </div>
          ) : (
            <div className="divide-y divide-[#EFECE4]">
              {history.map((item) => {
                const lessonExists = lessonsById.has(item.lessonContentId);
                if (!lessonExists) {
                  return (
                    <div
                      key={item.lessonContentId}
                      className="flex w-full items-center justify-between gap-3 py-3 px-2 text-right"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="truncate text-xs sm:text-sm font-bold text-[#5B6573]">
                          {item.lessonTitle}
                        </div>
                        <div className="truncate text-[11px] text-[#8A6D2D]">
                          درس در بسته‌های فعلی موجود نیست — پس از بارگذاری مجدد بسته دوباره فعال می‌شود.
                        </div>
                        <div className="truncate text-[11px] text-[#788290] tabular-nums">
                          {item.courseTitle} · {item.chapterTitle} ·{' '}
                          {toPersianDigits(item.visitCount)} بار مطالعه ·{' '}
                          {formatShortDate(item.lastVisitedAt)}
                        </div>
                      </div>
                    </div>
                  );
                }
                return (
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
                        {item.courseTitle} · {item.chapterTitle} ·{' '}
                        {toPersianDigits(item.visitCount)} بار مطالعه ·{' '}
                        {formatShortDate(item.lastVisitedAt)}
                      </div>
                    </div>
                    <ChevronLeft className="h-4 w-4 shrink-0 text-[#788290]" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
