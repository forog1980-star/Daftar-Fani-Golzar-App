import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Download,
  Edit2,
  Eye,
  FileText,
  FolderOpen,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ActionItem, ActionPriority, ActionStatus, AttachmentRecord, Project } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import {
  formatFileSize,
  formatJalaliDate,
  generateId,
  isOverdue,
  isUpcomingDeadline,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from '../../utils/format';
import { saveBinaryFile } from '../../utils/platformBridge';
import { FloatingWindow } from '../layout/FloatingWindow';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import {
  confirmBatch,
  isConfirmCancelledError,
  runWithConfirmBypass,
} from '../../utils/globalConfirm';
import { SectionReportExportBar } from '../layout/SectionReportExportBar';
import { HelpSectionId } from '../help/helpContent';
import { SectionHelpLink } from '../help/SectionHelpLink';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { AttachmentPreviewModal } from '../common/AttachmentPreviewModal';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { canPreviewAttachment } from '../../utils/attachmentPreview';
import { indexableDateText, matchesPersianSearch } from '../../utils/searchEngine';
import {
  findRelatedDocumentForAction,
  recordSmartNavigationChoice,
} from '../../utils/smartNavigationMemory';

interface ActionsViewProps {
  store: AppStore;
  onOpenHelp?: (sectionId: HelpSectionId) => void;
  focusTarget?: { actionId: string; nonce: number } | null;
  onJumpToDocument?: (docId: string, sourceAction?: ActionItem) => void;
  onJumpToProject?: (project: Project, sourceAction?: ActionItem) => void;
}

type ActionFilterMode = 'همه' | 'فوری' | 'عقب‌افتاده' | 'مهلت نزدیک' | 'تکمیل‌شده';

type ActionSortField =
  | 'dueDate'
  | 'registeredDate'
  | 'priority'
  | 'status'
  | 'title'
  | 'updatedAt';

type SortDirection = 'asc' | 'desc';

const ACTION_SORT_LABELS: Record<ActionSortField, string> = {
  dueDate: 'مهلت انجام',
  registeredDate: 'تاریخ ثبت',
  priority: 'اولویت',
  status: 'وضعیت',
  title: 'عنوان اقدام',
  updatedAt: 'آخرین ویرایش',
};

const PRIORITY_RANK: Record<ActionPriority, number> = {
  فوری: 1,
  عادی: 2,
  کم: 3,
};

const STATUS_RANK: Record<ActionStatus, number> = {
  'عقب‌افتاده': 1,
  'در حال انجام': 2,
  'در انتظار': 3,
  'تکمیل‌شده': 4,
  'لغوشده': 5,
};

export const ActionsView: React.FC<ActionsViewProps> = ({
  store,
  onOpenHelp,
  focusTarget,
  onJumpToDocument,
  onJumpToProject,
}) => {
  const [filterMode, setFilterMode] = useState<ActionFilterMode>('همه');
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<ActionSortField>('dueDate');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ActionItem | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<ActionItem | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
  const handledFocusNonceRef = useRef<number>(0);

  const viewing = useMemo(
    () => (viewingId ? store.actions.find((a) => a.id === viewingId) ?? null : null),
    [viewingId, store.actions]
  );

  useEffect(() => {
    if (!focusTarget || !focusTarget.actionId) return;
    if (handledFocusNonceRef.current === focusTarget.nonce) return;
    const target = store.actions.find((a) => a.id === focusTarget.actionId);
    if (!target) return;
    handledFocusNonceRef.current = focusTarget.nonce;
    setFilterMode('همه');
    setSearch('');
    setHighlightedId(target.id);
    setViewingId(target.id);
    window.requestAnimationFrame(() => {
      rowRefs.current[target.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    const timer = window.setTimeout(() => setHighlightedId(null), 4500);
    return () => window.clearTimeout(timer);
  }, [focusTarget, store.actions]);

  const [previewAtt, setPreviewAtt] = useState<AttachmentRecord | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<{
    kind: 'error' | 'info';
    message: string;
  } | null>(null);

  const projectMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p.title])),
    [store.projects]
  );

  const projectCodeMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p.code])),
    [store.projects]
  );

  const getActionAttachments = (act: ActionItem): AttachmentRecord[] => {
    const idSet = new Set(act.attachmentIds ?? []);
    return store.attachments.filter((att) => att.actionId === act.id || idSet.has(att.id));
  };

  const openAttachmentPreview = (att: AttachmentRecord) => {
    setPreviewAtt(att);
  };

  const downloadAttachment = async (att: AttachmentRecord) => {
    setDownloadFeedback(null);
    const outcome = await saveBinaryFile(att.data, att.fileName, 'attachments', att.mimeType);
    if (outcome.cancelled) return;
    if (!outcome.ok) {
      setDownloadFeedback({
        kind: 'error',
        message: outcome.error || `ذخیره پیوست «${att.fileName}» ناموفق بود.`,
      });
      return;
    }
    if (outcome.savedPath) {
      setDownloadFeedback({
        kind: 'info',
        message: `فایل «${att.fileName}» در مسیر ${outcome.savedPath} ذخیره شد.`,
      });
    }
  };

  const filtered = useMemo(() => {
    const matched = store.actions.filter((a) => {
      const overdue = a.status === 'عقب‌افتاده' || isOverdue(a.dueDate, a.status);
      if (filterMode === 'فوری' && (a.priority !== 'فوری' || a.status === 'تکمیل‌شده')) return false;
      if (filterMode === 'عقب‌افتاده' && !overdue) return false;
      if (filterMode === 'مهلت نزدیک' && !isUpcomingDeadline(a.dueDate, a.status, 7)) return false;
      if (filterMode === 'تکمیل‌شده' && a.status !== 'تکمیل‌شده') return false;
      if (!search.trim()) return true;
      const actAtts = store.attachments.filter(
        (att) => att.actionId === a.id || (a.attachmentIds ?? []).includes(att.id)
      );
      return matchesPersianSearch(search, [
        a.title,
        a.description,
        a.followUpResult,
        a.notes,
        a.priority,
        a.status,
        indexableDateText(a.registeredDate),
        indexableDateText(a.dueDate),
        indexableDateText(a.completedDate),
        a.projectId ? projectMap.get(a.projectId) : '',
        a.projectId ? projectCodeMap.get(a.projectId) : '',
        ...actAtts.map((att) => `${att.fileName} ${att.documentNumber ?? ''} ${att.notes ?? ''}`),
      ]);
    });

    const dir = sortDir === 'asc' ? 1 : -1;

    return [...matched].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'dueDate': {
          // Put unset due dates at the end regardless of direction
          const aHas = Boolean(a.dueDate);
          const bHas = Boolean(b.dueDate);
          if (aHas !== bHas) return aHas ? -1 : 1;
          cmp = (a.dueDate || '').localeCompare(b.dueDate || '');
          break;
        }
        case 'registeredDate': {
          cmp = (a.registeredDate || '').localeCompare(b.registeredDate || '');
          break;
        }
        case 'priority': {
          cmp = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
          break;
        }
        case 'status': {
          const effA: ActionStatus =
            a.status !== 'تکمیل‌شده' && isOverdue(a.dueDate, a.status) ? 'عقب‌افتاده' : a.status;
          const effB: ActionStatus =
            b.status !== 'تکمیل‌شده' && isOverdue(b.dueDate, b.status) ? 'عقب‌افتاده' : b.status;
          cmp = (STATUS_RANK[effA] ?? 9) - (STATUS_RANK[effB] ?? 9);
          break;
        }
        case 'title': {
          cmp = (a.title || '').localeCompare(b.title || '', 'fa');
          break;
        }
        case 'updatedAt': {
          cmp = (a.updatedAt || a.createdAt || '').localeCompare(b.updatedAt || b.createdAt || '');
          break;
        }
      }
      if (cmp !== 0) return cmp * dir;
      return (b.registeredDate || '').localeCompare(a.registeredDate || '');
    });
  }, [store.actions, store.attachments, filterMode, search, sortField, sortDir, projectMap, projectCodeMap]);

  const handleHeaderSort = (field: ActionSortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      if (field === 'registeredDate' || field === 'updatedAt') {
        setSortDir('desc');
      } else {
        setSortDir('asc');
      }
    }
  };

  const renderSortIcon = (field: ActionSortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3 w-3 shrink-0 opacity-45" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 shrink-0 text-[#243B5A]" />
    ) : (
      <ArrowDown className="h-3 w-3 shrink-0 text-[#243B5A]" />
    );
  };

  const sortDirectionLabel = useMemo(() => {
    if (sortField === 'dueDate') {
      return sortDir === 'asc' ? 'نزدیک‌ترین مهلت' : 'دورترین مهلت';
    }
    if (sortField === 'registeredDate' || sortField === 'updatedAt') {
      return sortDir === 'desc' ? 'جدیدترین به قدیمی‌ترین' : 'قدیمی‌ترین به جدیدترین';
    }
    if (sortField === 'priority') {
      return sortDir === 'asc' ? 'فوری به کم' : 'کم به فوری';
    }
    return sortDir === 'asc' ? 'صعودی (الف تا ی)' : 'نزولی (ی تا الف)';
  }, [sortField, sortDir]);

  const markCompleted = async (item: ActionItem) => {
    await store.saveAction(
      {
        ...item,
        status: 'تکمیل‌شده',
        completedDate: todayIsoDate(),
      },
      false
    );
  };

  const counts = {
    all: store.actions.length,
    urgent: store.actions.filter((a) => a.priority === 'فوری' && a.status !== 'تکمیل‌شده').length,
    overdue: store.actions.filter((a) => a.status === 'عقب‌افتاده' || isOverdue(a.dueDate, a.status)).length,
    upcoming: store.actions.filter((a) => isUpcomingDeadline(a.dueDate, a.status, 7)).length,
    done: store.actions.filter((a) => a.status === 'تکمیل‌شده').length,
  };

  return (
    <div className="animate-page-in mx-auto max-w-[1320px] px-3.5 py-4 sm:px-6 space-y-5">
      {/* Compact Filter & Search Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] p-4 shadow-[0_2px_8px_rgba(29,50,80,0.04)]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-1 sm:grid-cols-3 lg:flex lg:flex-wrap">
            {(
              [
                { key: 'همه', label: `همه (${toPersianDigits(counts.all)})` },
                { key: 'فوری', label: `فوری (${toPersianDigits(counts.urgent)})` },
                { key: 'عقب‌افتاده', label: `عقب‌افتاده (${toPersianDigits(counts.overdue)})` },
                { key: 'مهلت نزدیک', label: `مهلت نزدیک (${toPersianDigits(counts.upcoming)})` },
                { key: 'تکمیل‌شده', label: `تکمیل‌شده (${toPersianDigits(counts.done)})` },
              ] as Array<{ key: ActionFilterMode; label: string }>
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilterMode(f.key)}
                className={`inline-flex h-9 items-center justify-center rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  filterMode === f.key
                    ? 'bg-[#243B5A] text-[#FAF8F3] shadow-xs'
                    : 'text-[#526071] hover:bg-[#FFFFFF] hover:text-[#1D3250]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer whitespace-nowrap lg:flex-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>ثبت اقدام جدید</span>
            </button>
            {onOpenHelp && <SectionHelpLink sectionId="actions" onOpenHelp={onOpenHelp} />}
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#7C8287]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جست‌وجو در عنوان، شرح اقدام، نتیجه پیگیری یا نام پروژه..."
              className="h-10 w-full rounded-xl border border-[#CEC7B6] bg-[#FAF8F3] pr-9 pl-8 text-sm text-[#2B3033] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute left-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md text-[#7C8287] hover:bg-[#E8E5DE] hover:text-[#243B5A] cursor-pointer"
                aria-label="پاک کردن جست‌وجو"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={sortField}
              onChange={(e) => {
                const nextField = e.target.value as ActionSortField;
                setSortField(nextField);
                if (nextField === 'registeredDate' || nextField === 'updatedAt') {
                  setSortDir('desc');
                } else {
                  setSortDir('asc');
                }
              }}
              aria-label="مرتب‌سازی فهرست اقدامات"
              className="h-10 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 text-xs text-[#243B5A] focus:border-[#243B5A] focus:outline-none"
            >
              {(Object.keys(ACTION_SORT_LABELS) as ActionSortField[]).map((key) => (
                <option key={key} value={key}>
                  مرتب‌سازی: {ACTION_SORT_LABELS[key]}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
              title="تغییر جهت مرتب‌سازی"
            >
              {sortDir === 'asc' ? (
                <ArrowUp className="h-3.5 w-3.5" />
              ) : (
                <ArrowDown className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">{sortDirectionLabel}</span>
            </button>

            {(search.trim() || filterMode !== 'همه') && (
              <span className="text-xs text-[#5B6573] tabular-nums whitespace-nowrap">
                <strong className="text-[#1D3250]">{toPersianDigits(filtered.length)}</strong> از{' '}
                {toPersianDigits(store.actions.length)}
              </span>
            )}
          </div>
        </div>
      </div>

      {downloadFeedback && (
        <div
          role={downloadFeedback.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            downloadFeedback.kind === 'error'
              ? 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
              : 'border-[#C6D5C4] bg-[#E7ECE6] text-[#263448]'
          }`}
        >
          {downloadFeedback.message}
        </div>
      )}

      {/* Minimal Decluttered Actions Table (Click title/row to open full details) */}
      <div className="overflow-x-auto rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] shadow-[0_2px_8px_rgba(29,50,80,0.04)]">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#7C8287]">
            موردی در این دسته‌بندی یافت نشد.
          </div>
        ) : (
          <table className="w-full text-right text-sm">
            <thead>
              <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-xs text-[#5B6268]">
                <th className="px-4 py-2.5 font-medium w-full">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('title')}
                    className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                    title="مرتب‌سازی بر اساس عنوان اقدام"
                  >
                    <span>عنوان اقدام</span>
                    {renderSortIcon('title')}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('dueDate')}
                    className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                    title="مرتب‌سازی بر اساس مهلت انجام"
                  >
                    <span>مهلت</span>
                    {renderSortIcon('dueDate')}
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleHeaderSort('status')}
                      className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                      title="مرتب‌سازی بر اساس وضعیت"
                    >
                      <span>وضعیت</span>
                      {renderSortIcon('status')}
                    </button>
                    <span className="text-[#C5BEB0]">/</span>
                    <button
                      type="button"
                      onClick={() => handleHeaderSort('priority')}
                      className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                      title="مرتب‌سازی بر اساس اولویت"
                    >
                      <span>اولویت</span>
                      {renderSortIcon('priority')}
                    </button>
                  </div>
                </th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE7DA]">
              {filtered.map((act) => {
                const overdue = act.status === 'عقب‌افتاده' || isOverdue(act.dueDate, act.status);
                const linkedFiles = getActionAttachments(act);
                const effectiveStatus =
                  overdue && act.status !== 'تکمیل‌شده' ? 'عقب‌افتاده' : act.status;
                return (
                  <tr
                    key={act.id}
                    ref={(el) => {
                      rowRefs.current[act.id] = el;
                    }}
                    onClick={() => setViewingId(act.id)}
                    className={`transition-colors cursor-pointer ${
                      highlightedId === act.id
                        ? 'bg-[#EEF4FA]'
                        : 'hover:bg-[#FAF8F3]'
                    }`}
                  >
                    <td className="px-4 py-2.5 max-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingId(act.id);
                          }}
                          className="truncate text-right text-sm font-medium text-[#1D3250] hover:text-[#243B5A] hover:underline cursor-pointer"
                          title={`مشاهده کامل: ${act.title}`}
                        >
                          {act.title}
                        </button>
                        {linkedFiles.length > 0 && (
                          <span
                            className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#F3EFE6] px-1.5 py-0.5 text-[10.5px] text-[#526071] tabular-nums"
                            title={`${toPersianDigits(linkedFiles.length)} پیوست`}
                          >
                            <Paperclip className="h-3 w-3" />
                            {toPersianDigits(linkedFiles.length)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs tabular-nums whitespace-nowrap">
                      {act.dueDate ? (
                        <span className={overdue ? 'font-semibold text-[#B43E3E]' : 'text-[#3C4652]'}>
                          {formatJalaliDate(act.dueDate)}
                        </span>
                      ) : (
                        <span className="text-[#8E959E]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-medium ${
                            act.status === 'تکمیل‌شده'
                              ? 'text-[#2D6A4F]'
                              : overdue
                                ? 'text-[#B43E3E]'
                                : 'text-[#243B5A]'
                          }`}
                        >
                          {effectiveStatus}
                        </span>
                        {act.priority === 'فوری' && act.status !== 'تکمیل‌شده' && (
                          <span className="rounded border border-[#DFBEBE] bg-[#FBF1F1] px-1.5 py-0.5 text-[10px] font-semibold text-[#9E3B3B]">
                            فوری
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className="px-4 py-2.5 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewingId(act.id)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                          title="مشاهده کامل اقدام"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        {act.status !== 'تکمیل‌شده' && (
                          <button
                            type="button"
                            onClick={() => markCompleted(act)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#2D6A4F] hover:border-[#2D6A4F] hover:bg-[#F2F6EE] cursor-pointer"
                            title="تکمیل اقدام"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditing(act)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer"
                          title="ویرایش و ثبت نتیجه پیگیری"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(act)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#B43E3E] hover:text-[#B43E3E] cursor-pointer"
                          title="حذف"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Bottom Page Section: Actions Report Export (Word & Excel) */}
      <SectionReportExportBar
        buildExport={() => {
          const urgentCount = filtered.filter(
            (a) => a.priority === 'فوری' && a.status !== 'تکمیل‌شده'
          ).length;
          const overdueCount = filtered.filter(
            (a) => a.status === 'عقب‌افتاده' || isOverdue(a.dueDate, a.status)
          ).length;
          const doneCount = filtered.filter((a) => a.status === 'تکمیل‌شده').length;

          return {
            slug: `actions-report-${todayJalaliFileStamp()}`,
            payload: {
              title:
                filterMode === 'همه'
                  ? 'گزارش اقدامات و پیگیری‌های دفتر فنی'
                  : `گزارش اقدامات و پیگیری‌های دفتر فنی (${filterMode})`,
              documentNumber: `اق-${Math.floor(100 + Math.random() * 899)}`,
              date: todayIsoDate(),
              letterhead: {
                ...store.settings.letterhead,
                showDateAndNumber: true,
              },
              narrativeParagraphs: [
                `این گزارش فهرست ${toPersianDigits(filtered.length)} اقدام و پیگیری ثبت‌شده در دفتر فنی اداره گلزار شهدا را همراه با کد پروژه مرتبط، اولویت، مهلت انجام، وضعیت و نتیجه پیگیری ارائه می‌دهد.`,
                `از مجموع موارد این فهرست، ${toPersianDigits(doneCount)} اقدام تکمیل‌شده، ${toPersianDigits(urgentCount)} اقدام فوری و ${toPersianDigits(overdueCount)} اقدام عقب‌افتاده از مهلت مقرر است.`,
              ],
              summaryRows: [
                { label: 'تعداد کل اقدامات', value: `${toPersianDigits(filtered.length)} مورد` },
                { label: 'تکمیل‌شده', value: `${toPersianDigits(doneCount)} مورد` },
                { label: 'اقدامات فوری', value: `${toPersianDigits(urgentCount)} مورد` },
                { label: 'اقدامات عقب‌افتاده', value: `${toPersianDigits(overdueCount)} مورد` },
              ],
              headers: [
                'کد پروژه',
                'عنوان اقدام',
                'پروژه مرتبط',
                'اولویت',
                'وضعیت',
                'تاریخ ثبت',
                'مهلت انجام',
                'نتیجه پیگیری',
              ],
              rows: filtered.map((act) => {
                const overdue = act.status === 'عقب‌افتاده' || isOverdue(act.dueDate, act.status);
                return [
                  act.projectId ? projectCodeMap.get(act.projectId) ?? '—' : 'عمومی',
                  act.title,
                  act.projectId ? projectMap.get(act.projectId) ?? '—' : 'عمومی دفتر فنی',
                  act.priority,
                  overdue && act.status !== 'تکمیل‌شده' ? 'عقب‌افتاده' : act.status,
                  formatJalaliDate(act.registeredDate),
                  formatJalaliDate(act.dueDate),
                  act.followUpResult || '—',
                ];
              }),
            },
          };
        }}
      />

      {viewing && (
        <ActionDetailModal
          action={viewing}
          store={store}
          attachments={getActionAttachments(viewing)}
          onPreviewAttachment={openAttachmentPreview}
          onDownloadAttachment={(att) => void downloadAttachment(att)}
          onJumpToDocument={onJumpToDocument}
          onJumpToProject={onJumpToProject}
          onMarkCompleted={async () => {
            await markCompleted(viewing);
            setViewingId(null);
          }}
          onEdit={() => {
            setEditing(viewing);
          }}
          onClose={() => setViewingId(null)}
        />
      )}

      {editing !== undefined && (
        <ActionEditorWindow
          initial={editing}
          store={store}
          projects={store.projects.map((p) => ({ id: p.id, title: p.title, code: p.code }))}
          deviceId={store.settings.deviceId}
          onPreviewAttachment={openAttachmentPreview}
          onJumpToDocument={onJumpToDocument}
          onJumpToProject={onJumpToProject}
          onClose={() => setEditing(undefined)}
          onSave={async (item, isNew) => {
            await store.saveAction(item, isNew);
            setEditing(undefined);
          }}
        />
      )}

      {previewAtt && (
        <AttachmentPreviewModal
          attachment={previewAtt}
          onDownload={downloadAttachment}
          onClose={() => setPreviewAtt(null)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="حذف اقدام"
        message={`آیا از حذف اقدام «${deleting?.title ?? ''}» اطمینان دارید؟`}
        confirmLabel="حذف"
        danger
        requireAcknowledge
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) {
            const deletedId = deleting.id;
            await runWithConfirmBypass(() => store.deleteAction(deleting));
            setDeleting(null);
            if (viewingId === deletedId) {
              setViewingId(null);
            }
          }
        }}
      />
    </div>
  );
};

const ActionEditorWindow: React.FC<{
  initial: ActionItem | null;
  store: AppStore;
  projects: Array<{ id: string; title: string; code: string }>;
  deviceId: string;
  onPreviewAttachment: (att: AttachmentRecord) => void;
  onJumpToDocument?: (docId: string, sourceAction?: ActionItem) => void;
  onJumpToProject?: (project: Project, sourceAction?: ActionItem) => void;
  onSave: (item: ActionItem, isNew: boolean) => Promise<void>;
  onClose: () => void;
}> = ({
  initial,
  store,
  projects,
  deviceId,
  onPreviewAttachment,
  onJumpToDocument,
  onJumpToProject,
  onSave,
  onClose,
}) => {
  const isNew = !initial;
  const actionId = useMemo(() => initial?.id ?? generateId('act'), [initial]);
  const linkedProject = useMemo(
    () => (initial?.projectId ? store.projects.find((p) => p.id === initial.projectId) : undefined),
    [initial?.projectId, store.projects]
  );
  const relatedDoc = useMemo(
    () => (initial ? findRelatedDocumentForAction(initial, store.documents)?.doc : undefined),
    [initial, store.documents]
  );
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [projectId, setProjectId] = useState(initial?.projectId ?? '');
  const [registeredDate, setRegisteredDate] = useState(initial?.registeredDate ?? todayIsoDate());
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? '');
  const [priority, setPriority] = useState<ActionPriority>(initial?.priority ?? 'عادی');
  const [status, setStatus] = useState<ActionStatus>(initial?.status ?? 'در انتظار');
  const [completedDate, setCompletedDate] = useState(initial?.completedDate ?? '');
  const [followUpResult, setFollowUpResult] = useState(initial?.followUpResult ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [attachmentIds, setAttachmentIds] = useState<string[]>(initial?.attachmentIds ?? []);
  const [formError, setFormError] = useState('');

  const linkedAttachments = store.attachments.filter(
    (a) => a.actionId === actionId || attachmentIds.includes(a.id)
  );

  const canPreview = (att: AttachmentRecord) => canPreviewAttachment(att);

  const handleFileAdd = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    try {
      const batch = await confirmBatch(
        {
          kind: 'create',
          title: 'تأیید بارگذاری پیوست اقدام',
          message: `آیا بارگذاری و ثبت ${toPersianDigits(files.length)} فایل پیوست برای این اقدام را تأیید می‌کنید؟`,
        },
        async () => {
          const addedIds: string[] = [];
          for (const file of files) {
            const rec = await store.addAttachment(file, {
              actionId,
              projectId: projectId || undefined,
            });
            addedIds.push(rec.id);
          }
          return addedIds;
        }
      );
      if (batch.confirmed && batch.value.length > 0) {
        setAttachmentIds((prev) => Array.from(new Set([...prev, ...batch.value])));
      }
    } catch (err) {
      if (!isConfirmCancelledError(err)) throw err;
    }
  };

  const handleRemoveAttachment = async (att: AttachmentRecord) => {
    await store.deleteAttachment(att);
    setAttachmentIds((prev) => prev.filter((id) => id !== att.id));
  };

  const handleDownloadAttachment = async (att: AttachmentRecord) => {
    const outcome = await saveBinaryFile(att.data, att.fileName, 'attachments', att.mimeType);
    if (!outcome.ok && !outcome.cancelled) {
      setFormError(outcome.error || `ذخیره پیوست «${att.fileName}» ناموفق بود.`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('وارد کردن «عنوان اقدام» الزامی است.');
      return;
    }
    if (!registeredDate.trim()) {
      setFormError('انتخاب «تاریخ ثبت» الزامی است.');
      return;
    }
    if (!description.trim()) {
      setFormError('وارد کردن «شرح اقدام» الزامی است.');
      return;
    }
    setFormError('');
    const now = new Date().toISOString();
    await onSave(
      {
        id: actionId,
        title: title.trim(),
        description: description.trim(),
        projectId: projectId || undefined,
        registeredDate: registeredDate.trim(),
        dueDate: dueDate.trim() || undefined,
        priority,
        status,
        completedDate: status === 'تکمیل‌شده' ? completedDate || todayIsoDate() : completedDate || undefined,
        followUpResult: followUpResult.trim(),
        notes: notes.trim(),
        attachmentIds,
        isSample: initial?.isSample ?? false,
        createdAt: initial?.createdAt ?? now,
        updatedAt: now,
        updatedByDevice: deviceId,
      },
      isNew
    );
  };

  return (
    <FloatingWindow
      title={isNew ? 'ثبت اقدام و پیگیری جدید' : `ویرایش اقدام: ${initial?.title}`}
      onClose={onClose}
      width={680}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {initial && ((relatedDoc && onJumpToDocument) || (linkedProject && onJumpToProject)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] px-3 py-2 text-xs">
            <span className="text-[11px] font-medium text-[#5B6573]">
              دسترسی سریع مرتبط با این موضوع:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {relatedDoc && onJumpToDocument && (
                <button
                  type="button"
                  onClick={() => {
                    recordSmartNavigationChoice({
                      sourceActionId: initial.id,
                      sourceText: `${initial.title} ${initial.description}`,
                      targetKind: 'document',
                      targetId: relatedDoc.id,
                    });
                    onClose();
                    onJumpToDocument(relatedDoc.id, initial);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span>ورود مستقیم به {relatedDoc.category}: {relatedDoc.subject.slice(0, 34)}</span>
                </button>
              )}
              {linkedProject && onJumpToProject && (
                <button
                  type="button"
                  onClick={() => {
                    recordSmartNavigationChoice({
                      sourceActionId: initial.id,
                      sourceText: `${initial.title} ${initial.description}`,
                      targetKind: 'project',
                      targetId: linkedProject.id,
                    });
                    onClose();
                    onJumpToProject(linkedProject, initial);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#2E524E] hover:bg-[#E7ECEA] cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                  <span>ورود به پرونده پروژه ({linkedProject.code})</span>
                </button>
              )}
            </div>
          </div>
        )}
        {formError && (
          <div className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]">
            {formError}
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs text-[#5B6268]">عنوان اقدام *</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثال: پیگیری تلفنی وضعیت تأمین مصالح قطعه ۲۴"
            className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[#5B6268]">شرح اقدام *</label>
          <textarea
            rows={2}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="شرح مختصر اقدام، تماس، جلسه یا پیگیری انجام‌شده..."
            className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">پروژه مرتبط (اختیاری)</label>
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="">عمومی دفتر فنی (بدون پروژه)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">اولویت</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as ActionPriority)}
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="فوری">فوری</option>
              <option value="عادی">عادی</option>
              <option value="کم">کم</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">تاریخ ثبت *</label>
            <JalaliDateInput
              value={registeredDate}
              onChange={setRegisteredDate}
              required
              ariaLabel="تاریخ ثبت شمسی"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">مهلت انجام (اختیاری)</label>
            <JalaliDateInput
              value={dueDate}
              onChange={setDueDate}
              placeholder="بدون مهلت اجباری"
              ariaLabel="مهلت انجام شمسی"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">وضعیت</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ActionStatus)}
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            >
              <option value="در انتظار">در انتظار</option>
              <option value="در حال انجام">در حال انجام</option>
              <option value="عقب‌افتاده">عقب‌افتاده</option>
              <option value="تکمیل‌شده">تکمیل‌شده</option>
              <option value="لغوشده">لغوشده</option>
            </select>
          </div>
        </div>

        {/* Optional Follow-Up Details & Multi-File Attachments (Collapsed by default for fast new entry) */}
        <CollapsibleSection
          title="نتیجه پیگیری، توضیحات و پیوست‌ها (اختیاری)"
          subtitle="ثبت تاریخ انجام، نتیجه پیگیری، یادداشت و الحاق فایل"
          summary={
            linkedAttachments.length > 0
              ? `${toPersianDigits(linkedAttachments.length)} پیوست`
              : followUpResult.trim() || notes.trim()
                ? 'دارای توضیح'
                : 'اختیاری'
          }
          icon={<Paperclip className="h-4 w-4" />}
          tone="subtle"
          defaultOpen={!isNew}
          contentClassName="space-y-3.5 bg-[#FFFFFF]"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[#5B6268]">تاریخ انجام (اختیاری)</label>
              <JalaliDateInput
                value={completedDate}
                onChange={setCompletedDate}
                placeholder="انتخاب تاریخ انجام (شمسی)"
                ariaLabel="تاریخ انجام شمسی"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#5B6268]">نتیجه پیگیری (اختیاری)</label>
              <input
                type="text"
                value={followUpResult}
                onChange={(e) => setFollowUpResult(e.target.value)}
                className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">توضیحات تکمیلی (اختیاری)</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2B3033]">
                  <Paperclip className="h-3.5 w-3.5 text-[#243B5A]" />
                  <span>پیوست‌های اقدام (اختیاری)</span>
                </span>
                <div className="text-[11px] text-[#788290]">
                  افزودن فایل اجباری نیست؛ برای پیگیری‌های تلفنی و جلسات می‌توانید بدون پیوست ثبت کنید.
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" />
                <span>الحاق فایل</span>
                <input
                  type="file"
                  multiple
                  onChange={handleFileAdd}
                  className="hidden"
                />
              </label>
            </div>

            {linkedAttachments.length > 0 && (
              <div className="divide-y divide-[#ECE7DA] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
                {linkedAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[#263448]">{att.fileName}</div>
                      <div className="text-[11px] text-[#788290]">
                        {formatFileSize(att.size)} · {formatJalaliDate(att.createdAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {canPreview(att) && (
                        <button
                          type="button"
                          onClick={() => onPreviewAttachment(att)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                          title="مشاهده پیش‌نمایش"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDownloadAttachment(att)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        title="دریافت فایل"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveAttachment(att)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] text-[#5B6268] hover:border-[#B43E3E] hover:text-[#B43E3E] cursor-pointer"
                        title="حذف پیوست"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CollapsibleSection>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#CEC7B6] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#2B3033] hover:bg-[#FAF8F3] cursor-pointer"
          >
            انصراف
          </button>
          <button
            type="submit"
            className="rounded-xl border border-[#243B5A] bg-[#243B5A] px-4 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
          >
            {isNew ? 'ثبت اقدام' : 'ذخیره تغییرات'}
          </button>
        </div>
      </form>
    </FloatingWindow>
  );
};

const ActionDetailModal: React.FC<{
  action: ActionItem;
  store: AppStore;
  attachments: AttachmentRecord[];
  onPreviewAttachment: (att: AttachmentRecord) => void;
  onDownloadAttachment: (att: AttachmentRecord) => void;
  onJumpToDocument?: (docId: string, sourceAction?: ActionItem) => void;
  onJumpToProject?: (project: Project, sourceAction?: ActionItem) => void;
  onMarkCompleted: () => Promise<void>;
  onEdit: () => void;
  onClose: () => void;
}> = ({
  action,
  store,
  attachments,
  onPreviewAttachment,
  onDownloadAttachment,
  onJumpToDocument,
  onJumpToProject,
  onMarkCompleted,
  onEdit,
  onClose,
}) => {
  const overdue = action.status === 'عقب‌افتاده' || isOverdue(action.dueDate, action.status);
  const effectiveStatus = overdue && action.status !== 'تکمیل‌شده' ? 'عقب‌افتاده' : action.status;
  const linkedProject = useMemo(
    () => (action.projectId ? store.projects.find((p) => p.id === action.projectId) : undefined),
    [action.projectId, store.projects]
  );
  const relatedDoc = useMemo(
    () => findRelatedDocumentForAction(action, store.documents)?.doc,
    [action, store.documents]
  );

  return (
    <FloatingWindow title={`جزئیات اقدام: ${action.title}`} onClose={onClose} width={680}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
              action.status === 'تکمیل‌شده'
                ? 'border-[#C6D8CC] bg-[#EDF5EF] text-[#28593D]'
                : overdue
                  ? 'border-[#DFBEBE] bg-[#FBF1F1] text-[#9E3B3B]'
                  : 'border-[#CAD6E6] bg-[#EEF4FA] text-[#1D3250]'
            }`}
          >
            وضعیت: {effectiveStatus}
          </span>
          <span
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
              action.priority === 'فوری'
                ? 'border-[#DFBEBE] bg-[#FBF1F1] text-[#9E3B3B]'
                : 'border-[#E2DDD0] bg-[#FAF8F3] text-[#526071]'
            }`}
          >
            اولویت: {action.priority}
          </span>
        </div>

        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5">
          <div className="text-[11px] text-[#788290]">عنوان کامل اقدام</div>
          <div className="mt-1 text-sm font-semibold leading-6 text-[#1D3250]">
            {action.title}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">پروژه مرتبط</div>
            <div className="mt-0.5 font-medium text-[#263448]">
              {linkedProject
                ? `${linkedProject.title} (${toPersianDigits(linkedProject.code)})`
                : 'عمومی دفتر فنی'}
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">تاریخ ثبت</div>
            <div className="mt-0.5 font-medium text-[#263448] tabular-nums">
              {formatJalaliDate(action.registeredDate)}
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">مهلت انجام</div>
            <div
              className={`mt-0.5 font-medium tabular-nums ${
                overdue ? 'text-[#B43E3E]' : 'text-[#263448]'
              }`}
            >
              {action.dueDate ? formatJalaliDate(action.dueDate) : 'تعیین‌نشده'}
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">تاریخ انجام</div>
            <div className="mt-0.5 font-medium text-[#2D6A4F] tabular-nums">
              {action.completedDate ? formatJalaliDate(action.completedDate) : '—'}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3.5 space-y-1.5">
          <div className="text-xs font-semibold text-[#243B5A]">شرح کامل اقدام</div>
          <p className="whitespace-pre-wrap text-xs leading-7 text-[#374250]">
            {action.description?.trim() || 'شرحی ثبت نشده است.'}
          </p>
        </div>

        {(action.followUpResult?.trim() || action.notes?.trim()) && (
          <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2.5 text-xs">
            {action.followUpResult?.trim() && (
              <div>
                <div className="font-semibold text-[#243B5A]">نتیجه پیگیری</div>
                <p className="mt-1 whitespace-pre-wrap leading-6 text-[#374250]">
                  {action.followUpResult}
                </p>
              </div>
            )}
            {action.notes?.trim() && (
              <div className={action.followUpResult?.trim() ? 'border-t border-[#E6E2D8] pt-2.5' : ''}>
                <div className="font-semibold text-[#243B5A]">توضیحات تکمیلی</div>
                <p className="mt-1 whitespace-pre-wrap leading-6 text-[#5B6573]">
                  {action.notes}
                </p>
              </div>
            )}
          </div>
        )}

        {((relatedDoc && onJumpToDocument) || (linkedProject && onJumpToProject)) && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] px-3 py-2.5 text-xs">
            <span className="text-[11px] font-medium text-[#5B6573]">پیوند مرتبط:</span>
            {relatedDoc && onJumpToDocument && (
              <button
                type="button"
                onClick={() => {
                  recordSmartNavigationChoice({
                    sourceActionId: action.id,
                    sourceText: `${action.title} ${action.description}`,
                    targetKind: 'document',
                    targetId: relatedDoc.id,
                  });
                  onClose();
                  onJumpToDocument(relatedDoc.id, action);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>
                  مشاهده {relatedDoc.category}: {relatedDoc.subject.slice(0, 34)}
                </span>
              </button>
            )}
            {linkedProject && onJumpToProject && (
              <button
                type="button"
                onClick={() => {
                  recordSmartNavigationChoice({
                    sourceActionId: action.id,
                    sourceText: `${action.title} ${action.description}`,
                    targetKind: 'project',
                    targetId: linkedProject.id,
                  });
                  onClose();
                  onJumpToProject(linkedProject, action);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#2E524E] hover:bg-[#E7ECEA] cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span>ورود به پرونده پروژه ({toPersianDigits(linkedProject.code)})</span>
              </button>
            )}
          </div>
        )}

        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#243B5A]">
            <Paperclip className="h-3.5 w-3.5" />
            <span>پیوست‌ها ({toPersianDigits(attachments.length)})</span>
          </div>
          {attachments.length === 0 ? (
            <div className="text-xs text-[#788290]">پیوستی برای این اقدام ثبت نشده است.</div>
          ) : (
            <div className="divide-y divide-[#ECE7DC] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-[#263448]">{att.fileName}</div>
                    <div className="text-[11px] text-[#788290]">
                      {formatFileSize(att.size)} · {formatJalaliDate(att.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {canPreviewAttachment(att) && (
                      <button
                        type="button"
                        onClick={() => onPreviewAttachment(att)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-2 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>مشاهده</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDownloadAttachment(att)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>دانلود</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E6E2D8] pt-3">
          {action.status !== 'تکمیل‌شده' && (
            <button
              type="button"
              onClick={() => void onMarkCompleted()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D6A4F] bg-[#EDF5EF] px-3.5 py-2 text-xs font-medium text-[#28593D] hover:bg-[#DFEEE3] cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>تکمیل اقدام</span>
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
          >
            <Edit2 className="h-3.5 w-3.5" />
            <span>ویرایش اقدام</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
          >
            بستن
          </button>
        </div>
      </div>
    </FloatingWindow>
  );
};
