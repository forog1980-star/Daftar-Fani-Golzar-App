import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Download,
  Edit2,
  Eye,
  FolderKanban,
  Info,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AttachmentRecord,
  DocumentCategory,
  DocumentItem,
  DocumentPartyRole,
} from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import {
  formatFileSize,
  formatJalaliDate,
  generateId,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from '../../utils/format';
import { generateSystemDocumentNumber } from '../../utils/systemDocNumber';
import { FloatingWindow } from '../layout/FloatingWindow';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import {
  confirmBatch,
  isConfirmCancelledError,
  runWithConfirmBypass,
} from '../../utils/globalConfirm';
import { SectionReportExportBar } from '../layout/SectionReportExportBar';
import { FormBuilderView } from './FormBuilderView';
import { HelpSectionId } from '../help/helpContent';
import { SectionHelpLink } from '../help/SectionHelpLink';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { AttachmentPreviewModal } from '../common/AttachmentPreviewModal';
import { canPreviewAttachment } from '../../utils/attachmentPreview';
import { resolveUniqueAttachments } from '../../utils/dataIntegrity';
import { saveBinaryFile } from '../../utils/platformBridge';
import {
  indexableDateText,
  matchesPersianSearch,
  normalizePersianSearchText,
} from '../../utils/searchEngine';
import {
  collectKnownBudgetCodes,
  collectSmartDocumentParties,
  DOCUMENT_PARTY_ROLES,
  getAllDocumentCategories,
  getPartyRoleDescription,
  getPartyRoleFieldLabel,
  inferDocumentPartyRole,
  resolveEffectiveBudgetCode,
} from '../../utils/documentHelpers';

export type DocumentsSectionTab = 'archive' | 'forms';

type DocumentSortField =
  | 'date'
  | 'project'
  | 'status'
  | 'attachments'
  | 'updatedAt'
  | 'category'
  | 'party'
  | 'subject';

type SortDirection = 'asc' | 'desc';

const STATUS_ORDER: Record<DocumentItem['status'], number> = {
  'نیازمند پیگیری': 1,
  جاری: 2,
  'بایگانی‌شده': 3,
};

const SORT_FIELD_LABELS: Record<DocumentSortField, string> = {
  date: 'تاریخ سند',
  project: 'پروژه و کد بودجه',
  status: 'وضعیت سند',
  attachments: 'تعداد پیوست‌ها',
  updatedAt: 'آخرین عملیات (ثبت / ویرایش)',
  category: 'نوع و شماره سند',
  party: 'فرستنده / گیرنده',
  subject: 'موضوع سند',
};

interface DocumentsViewProps {
  store: AppStore;
  activeTab?: DocumentsSectionTab;
  onTabChange?: (tab: DocumentsSectionTab) => void;
  onOpenHelp?: (sectionId: HelpSectionId) => void;
  initialTemplateId?: string;
  initialProjectId?: string;
  initialStatementId?: string;
  openFormNew?: boolean;
  focusDocumentTarget?: { documentId: string; nonce: number } | null;
}

function getPartyRoleBadgeClasses(role: DocumentPartyRole): string {
  switch (role) {
    case 'فرستنده':
      return 'border-[#C6D5E6] bg-[#EEF4FA] text-[#1F426B]';
    case 'گیرنده':
      return 'border-[#C6D8CC] bg-[#EDF5EF] text-[#28593D]';
    case 'طرف سند':
    default:
      return 'border-[#DED7C8] bg-[#F5F1E8] text-[#5B5344]';
  }
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  store,
  activeTab,
  onTabChange,
  onOpenHelp,
  initialTemplateId,
  initialProjectId,
  initialStatementId,
  openFormNew,
  focusDocumentTarget,
}) => {
  const [sectionTab, setSectionTab] = useState<DocumentsSectionTab>(activeTab ?? 'archive');

  useEffect(() => {
    setSectionTab(activeTab ?? 'archive');
  }, [activeTab]);

  const handleSelectSection = (next: DocumentsSectionTab) => {
    setSectionTab(next);
    onTabChange?.(next);
  };

  const [categoryFilter, setCategoryFilter] = useState<string>('همه');
  const [projectFilter, setProjectFilter] = useState<string>('همه');
  const [statusFilter, setStatusFilter] = useState<string>('همه');
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<DocumentSortField>('date');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DocumentItem | null | undefined>(undefined);
  const [viewingDocId, setViewingDocId] = useState<string | null>(null);
  const [deletingDoc, setDeletingDoc] = useState<DocumentItem | null>(null);
  const [previewState, setPreviewState] = useState<{
    att: AttachmentRecord;
    siblings: AttachmentRecord[];
  } | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<{
    kind: 'error' | 'info';
    message: string;
  } | null>(null);

  const viewingDoc = useMemo(
    () => (viewingDocId ? store.documents.find((d) => d.id === viewingDocId) ?? null : null),
    [viewingDocId, store.documents]
  );

  const handledFocusDocNonceRef = useRef<number>(0);

  useEffect(() => {
    if (!focusDocumentTarget || !focusDocumentTarget.documentId) return;
    if (handledFocusDocNonceRef.current === focusDocumentTarget.nonce) return;
    const targetDoc = store.documents.find((d) => d.id === focusDocumentTarget.documentId);
    if (!targetDoc) return;
    handledFocusDocNonceRef.current = focusDocumentTarget.nonce;
    setSectionTab('archive');
    setCategoryFilter('همه');
    setProjectFilter('همه');
    setStatusFilter('همه');
    setSearch('');
    setViewingDocId(targetDoc.id);
  }, [focusDocumentTarget, store.documents]);

  const projectObjMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p])),
    [store.projects]
  );

  const projectMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p.title])),
    [store.projects]
  );

  const projectCodeMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p.code])),
    [store.projects]
  );

  const budgetByProjectMap = useMemo(
    () => new Map(store.budgets.map((b) => [b.projectId, b])),
    [store.budgets]
  );

  const allCategories = useMemo(
    () => getAllDocumentCategories(store.settings.customDocumentCategories, store.documents),
    [store.settings.customDocumentCategories, store.documents]
  );

  const attachmentMapByDocId = useMemo(() => {
    const map = new Map<string, AttachmentRecord[]>();
    for (const doc of store.documents) {
      map.set(
        doc.id,
        resolveUniqueAttachments(store.attachments, {
          documentId: doc.id,
          formSubmissionId: doc.formSubmissionId,
          extraIds: doc.attachmentIds,
        })
      );
    }
    return map;
  }, [store.documents, store.attachments]);

  const filteredAndSortedDocs = useMemo(() => {
    const filtered = store.documents.filter((d) => {
      if (categoryFilter !== 'همه' && d.category !== categoryFilter) return false;
      if (projectFilter === '__general__' && d.projectId) return false;
      if (projectFilter !== 'همه' && projectFilter !== '__general__' && d.projectId !== projectFilter) {
        return false;
      }
      if (statusFilter !== 'همه' && d.status !== statusFilter) return false;
      if (!search.trim()) return true;

      const docAtts = attachmentMapByDocId.get(d.id) ?? [];
      const effectiveBudgetCode = resolveEffectiveBudgetCode(d, projectObjMap, budgetByProjectMap);
      const effectiveRole = inferDocumentPartyRole(d.category, d.partyRole);

      return matchesPersianSearch(search, [
        d.subject,
        d.category,
        d.systemDocumentNumber,
        d.documentNumber,
        d.senderOrReceiver,
        effectiveRole,
        d.budgetCode,
        effectiveBudgetCode,
        d.summary,
        d.status,
        indexableDateText(d.date),
        d.projectId ? projectMap.get(d.projectId) : 'عمومی دفتر فنی',
        d.projectId ? projectCodeMap.get(d.projectId) : '',
        ...(d.signatures ?? []).map(
          (s) => `${s.snapshotFullName} ${s.snapshotRoleTitle} ${s.comment}`
        ),
        ...docAtts.map((a) => `${a.fileName} ${a.documentNumber ?? ''} ${a.notes ?? ''}`),
      ]);
    });

    const dirMultiplier = sortDir === 'asc' ? 1 : -1;

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'date': {
          cmp = (a.date || '').localeCompare(b.date || '');
          if (cmp === 0) {
            cmp = (a.createdAt || '').localeCompare(b.createdAt || '');
          }
          break;
        }
        case 'project': {
          const projA = a.projectId ? projectMap.get(a.projectId) ?? '' : 'عمومی دفتر فنی';
          const projB = b.projectId ? projectMap.get(b.projectId) ?? '' : 'عمومی دفتر فنی';
          cmp = projA.localeCompare(projB, 'fa');
          if (cmp === 0) {
            const budA = resolveEffectiveBudgetCode(a, projectObjMap, budgetByProjectMap);
            const budB = resolveEffectiveBudgetCode(b, projectObjMap, budgetByProjectMap);
            cmp = budA.localeCompare(budB, 'fa');
          }
          break;
        }
        case 'status': {
          cmp = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
          break;
        }
        case 'attachments': {
          const countA = (attachmentMapByDocId.get(a.id) ?? []).length;
          const countB = (attachmentMapByDocId.get(b.id) ?? []).length;
          cmp = countA - countB;
          break;
        }
        case 'updatedAt': {
          const tsA = a.updatedAt || a.createdAt || '';
          const tsB = b.updatedAt || b.createdAt || '';
          cmp = tsA.localeCompare(tsB);
          break;
        }
        case 'category': {
          cmp = (a.category || '').localeCompare(b.category || '', 'fa');
          if (cmp === 0) {
            cmp = (a.systemDocumentNumber || a.documentNumber || '').localeCompare(
              b.systemDocumentNumber || b.documentNumber || '',
              'fa'
            );
          }
          break;
        }
        case 'party': {
          cmp = (a.senderOrReceiver || '').localeCompare(b.senderOrReceiver || '', 'fa');
          break;
        }
        case 'subject': {
          cmp = (a.subject || '').localeCompare(b.subject || '', 'fa');
          break;
        }
      }

      if (cmp !== 0) return cmp * dirMultiplier;
      // Stable secondary tie-breaker: newest letter date first
      return (b.date || '').localeCompare(a.date || '');
    });
  }, [
    store.documents,
    categoryFilter,
    projectFilter,
    statusFilter,
    search,
    sortField,
    sortDir,
    attachmentMapByDocId,
    projectObjMap,
    projectMap,
    projectCodeMap,
    budgetByProjectMap,
  ]);

  const handleHeaderSort = (field: DocumentSortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      // Natural default direction per field
      if (field === 'date' || field === 'attachments' || field === 'updatedAt') {
        setSortDir('desc');
      } else {
        setSortDir('asc');
      }
    }
  };

  const renderSortIcon = (field: DocumentSortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3 w-3 shrink-0 opacity-45" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 shrink-0 text-[#243B5A]" />
    ) : (
      <ArrowDown className="h-3 w-3 shrink-0 text-[#243B5A]" />
    );
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    categoryFilter !== 'همه' ||
    projectFilter !== 'همه' ||
    statusFilter !== 'همه';

  const advancedFilterCount =
    (projectFilter !== 'همه' ? 1 : 0) +
    (statusFilter !== 'همه' ? 1 : 0);

  const resetFilters = () => {
    setSearch('');
    setCategoryFilter('همه');
    setProjectFilter('همه');
    setStatusFilter('همه');
    setSortField('date');
    setSortDir('desc');
  };

  const sortDirectionLabel = useMemo(() => {
    if (sortField === 'date' || sortField === 'updatedAt') {
      return sortDir === 'desc' ? 'جدیدترین به قدیمی‌ترین' : 'قدیمی‌ترین به جدیدترین';
    }
    if (sortField === 'attachments') {
      return sortDir === 'desc' ? 'بیشترین پیوست' : 'کمترین پیوست';
    }
    return sortDir === 'asc' ? 'صعودی (الف تا ی)' : 'نزولی (ی تا الف)';
  }, [sortField, sortDir]);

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

  return (
    <div className="animate-page-in mx-auto max-w-[1320px] px-3.5 py-4 sm:px-6 space-y-5">
      {/* Top Section Switch: Correspondence Archive vs Organizational Form Builder */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] p-3.5 shadow-[0_2px_8px_rgba(29,50,80,0.04)] lg:flex-row lg:items-center lg:justify-between">
        <div className="grid grid-cols-1 gap-1 rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-1 sm:grid-cols-2 lg:flex lg:flex-wrap">
          <button
            type="button"
            onClick={() => handleSelectSection('archive')}
            className={`inline-flex h-9 items-center justify-center rounded-lg px-4 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              sectionTab === 'archive'
                ? 'bg-[#243B5A] text-[#FAF8F3] shadow-xs'
                : 'text-[#526071] hover:bg-[#FFFFFF] hover:text-[#1D3250]'
            }`}
          >
            بایگانی اسناد و مکاتبات ({toPersianDigits(store.documents.length)})
          </button>
          <button
            type="button"
            onClick={() => handleSelectSection('forms')}
            className={`inline-flex h-9 items-center justify-center rounded-lg px-4 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              sectionTab === 'forms'
                ? 'bg-[#243B5A] text-[#FAF8F3] shadow-xs'
                : 'text-[#526071] hover:bg-[#FFFFFF] hover:text-[#1D3250]'
            }`}
          >
            فرم‌ها و دستورالعمل‌ها ({toPersianDigits(store.formSubmissions.length)})
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 shrink-0">
          {sectionTab === 'archive' && (
            <button
              type="button"
              onClick={() => setEditingDoc(null)}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer whitespace-nowrap lg:flex-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>ثبت سند یا مکاتبه جدید</span>
            </button>
          )}
          {onOpenHelp && <SectionHelpLink sectionId="documents" onOpenHelp={onOpenHelp} />}
        </div>
      </div>

      {sectionTab === 'forms' ? (
        <FormBuilderView
          store={store}
          initialTemplateId={initialTemplateId}
          initialProjectId={initialProjectId}
          initialStatementId={initialStatementId}
          openFormNew={openFormNew}
        />
      ) : (
        <>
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

          {/* Compact Search + Direct Sort + Toggleable Advanced Filters */}
          <div className="rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] p-4 space-y-3 shadow-[0_2px_8px_rgba(29,50,80,0.04)]">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#7C8287]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="جست‌وجو در موضوع، شماره اتوماسیون، فرستنده/گیرنده یا پروژه..."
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
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="فیلتر نوع سند"
                  className="h-10 rounded-xl border border-[#CEC7B6] bg-[#FAF8F3] px-3 text-xs text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                >
                  <option value="همه">همه انواع</option>
                  {allCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center gap-1">
                  <select
                    value={sortField}
                    onChange={(e) => {
                      const nextField = e.target.value as DocumentSortField;
                      setSortField(nextField);
                      if (nextField === 'date' || nextField === 'attachments' || nextField === 'updatedAt') {
                        setSortDir('desc');
                      } else {
                        setSortDir('asc');
                      }
                    }}
                    aria-label="مرتب‌سازی فهرست اسناد"
                    className="h-10 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] px-2.5 text-xs text-[#243B5A] focus:border-[#243B5A] focus:outline-none"
                  >
                    {(Object.keys(SORT_FIELD_LABELS) as DocumentSortField[]).map((key) => (
                      <option key={key} value={key}>
                        مرتب‌سازی: {SORT_FIELD_LABELS[key]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                    title={`تغییر جهت مرتب‌سازی (${sortDirectionLabel})`}
                    aria-label={`تغییر جهت مرتب‌سازی: ${sortDirectionLabel}`}
                  >
                    {sortDir === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAdvancedFilters((prev) => !prev)}
                  aria-expanded={showAdvancedFilters}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    showAdvancedFilters || advancedFilterCount > 0
                      ? 'border-[#243B5A] bg-[#E5EBF2] text-[#243B5A]'
                      : 'border-[#D7D2C6] bg-[#FAF8F3] text-[#4B5868] hover:border-[#B99A62] hover:bg-[#FFFFFF]'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span>فیلتر بیشتر</span>
                  {advancedFilterCount > 0 && (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-md bg-[#243B5A] px-1 text-[10.5px] font-bold text-[#FAF8F3] tabular-nums">
                      {toPersianDigits(advancedFilterCount)}
                    </span>
                  )}
                </button>

                {(hasActiveFilters || sortField !== 'date' || sortDir !== 'desc') && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-10 items-center gap-1 rounded-xl border border-[#D7D2C6] bg-[#FFFFFF] px-2.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
                    title="بازنشانی فیلترها و مرتب‌سازی"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">بازنشانی</span>
                  </button>
                )}
              </div>
            </div>

            {showAdvancedFilters && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#EFECE4] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={projectFilter}
                    onChange={(e) => setProjectFilter(e.target.value)}
                    aria-label="فیلتر پروژه مرتبط"
                    className="h-9 rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 text-xs text-[#2B3033] focus:border-[#243B5A] focus:outline-none max-w-[260px]"
                  >
                    <option value="همه">همه پروژه‌ها</option>
                    <option value="__general__">عمومی دفتر فنی (بدون پروژه)</option>
                    {store.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.title}
                      </option>
                    ))}
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    aria-label="فیلتر وضعیت سند"
                    className="h-9 rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 text-xs text-[#2B3033] focus:border-[#243B5A] focus:outline-none"
                  >
                    <option value="همه">همه وضعیت‌ها</option>
                    <option value="جاری">جاری</option>
                    <option value="نیازمند پیگیری">نیازمند پیگیری</option>
                    <option value="بایگانی‌شده">بایگانی‌شده</option>
                  </select>
                </div>

                <span className="text-xs text-[#5B6573] tabular-nums">
                  نمایش <strong className="text-[#1D3250]">{toPersianDigits(filteredAndSortedDocs.length)}</strong> از{' '}
                  {toPersianDigits(store.documents.length)} سند · {sortDirectionLabel}
                </span>
              </div>
            )}
          </div>

          {/* Minimal Decluttered Documents Table (Click title/row to open full document) */}
          <div className="overflow-x-auto rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF]">
            {filteredAndSortedDocs.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-[#7C8287]">
                  {hasActiveFilters
                    ? 'سند یا مکاتبه‌ای مطابق فیلترهای انتخاب‌شده یافت نشد.'
                    : 'هنوز سند یا مکاتبه‌ای در بایگانی ثبت نشده است.'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#CEC8BA] bg-[#FAF8F3] px-4 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>نمایش همه اسناد</span>
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-xs text-[#5B6268]">
                    <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('category')}
                        className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                        title="مرتب‌سازی بر اساس نوع و شماره سند"
                      >
                        <span>نوع / شماره اتوماسیون</span>
                        {renderSortIcon('category')}
                      </button>
                    </th>
                    <th className="px-4 py-2.5 font-medium w-full">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('subject')}
                        className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                        title="مرتب‌سازی بر اساس موضوع سند"
                      >
                        <span>موضوع سند / نامه</span>
                        {renderSortIcon('subject')}
                      </button>
                    </th>
                    <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleHeaderSort('date')}
                          className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                          title="مرتب‌سازی بر اساس تاریخ سند"
                        >
                          <span>تاریخ</span>
                          {renderSortIcon('date')}
                        </button>
                        <span className="text-[#C5BEB0]">/</span>
                        <button
                          type="button"
                          onClick={() => handleHeaderSort('status')}
                          className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                          title="مرتب‌سازی بر اساس وضعیت سند"
                        >
                          <span>وضعیت</span>
                          {renderSortIcon('status')}
                        </button>
                      </div>
                    </th>
                    <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleHeaderSort('updatedAt')}
                        className="inline-flex items-center gap-1 font-medium text-inherit hover:text-[#243B5A] cursor-pointer"
                        title="مرتب‌سازی بر اساس آخرین ویرایش"
                      >
                        <span>عملیات</span>
                        {renderSortIcon('updatedAt')}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DA]">
                  {filteredAndSortedDocs.map((doc) => {
                    const docAttachments = attachmentMapByDocId.get(doc.id) ?? [];
                    const displayCode = doc.documentNumber || doc.systemDocumentNumber || '—';
                    return (
                      <tr
                        key={doc.id}
                        onClick={() => setViewingDocId(doc.id)}
                        className="animate-table-row-in hover:bg-[#FAF8F3] transition-colors cursor-pointer"
                      >
                        <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                                doc.category === 'نامه وارده'
                                  ? 'border-[#C6D5E6] bg-[#EEF4FA] text-[#1F426B]'
                                  : doc.category === 'نامه صادره'
                                    ? 'border-[#C6D8CC] bg-[#EDF5EF] text-[#28593D]'
                                    : 'border-[#DED7C8] bg-[#FAF8F3] text-[#243B5A]'
                              }`}
                            >
                              {doc.category}
                            </span>
                            <span
                              dir="ltr"
                              className="text-[11.5px] font-medium tabular-nums text-[#526071]"
                              title={doc.documentNumber ? 'شماره اتوماسیون' : 'شماره اختصاصی سامانه'}
                            >
                              {toPersianDigits(displayCode)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 max-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewingDocId(doc.id);
                              }}
                              className="truncate text-right text-sm font-medium text-[#1D3250] hover:text-[#243B5A] hover:underline cursor-pointer"
                              title={`مشاهده کامل: ${doc.subject}`}
                            >
                              {doc.subject}
                            </button>
                            {docAttachments.length > 0 && (
                              <span
                                className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#F3EFE6] px-1.5 py-0.5 text-[10.5px] text-[#526071] tabular-nums"
                                title={`${toPersianDigits(docAttachments.length)} پیوست`}
                              >
                                <Paperclip className="h-3 w-3" />
                                {toPersianDigits(docAttachments.length)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                          <div className="flex items-center gap-2 tabular-nums">
                            <span className="text-[#3C4652]">{formatJalaliDate(doc.date)}</span>
                            <span
                              className={`text-[11px] font-medium ${
                                doc.status === 'نیازمند پیگیری'
                                  ? 'text-[#9E3B3B]'
                                  : doc.status === 'جاری'
                                    ? 'text-[#243B5A]'
                                    : 'text-[#788290]'
                              }`}
                            >
                              · {doc.status}
                            </span>
                          </div>
                        </td>
                        <td
                          className="px-4 py-2.5 whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setViewingDocId(doc.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                              title="مشاهده کامل سند"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDoc(doc)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer"
                              title="ویرایش و پیوست"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingDoc(doc)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#B43E3E] hover:text-[#B43E3E] cursor-pointer"
                              title="حذف سند"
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

          {/* Bottom Page Section: Documents Report Export (Word & Excel) */}
          <SectionReportExportBar
            buildExport={() => {
              const followUpCount = filteredAndSortedDocs.filter(
                (d) => d.status === 'نیازمند پیگیری'
              ).length;
              const archivedCount = filteredAndSortedDocs.filter(
                (d) => d.status === 'بایگانی‌شده'
              ).length;
              return {
                slug: `documents-report-${todayJalaliFileStamp()}`,
                payload: {
                  title:
                    categoryFilter === 'همه'
                      ? 'گزارش اسناد، مکاتبات و صورتجلسات دفتر فنی'
                      : `گزارش اسناد و مکاتبات (${categoryFilter})`,
                  documentNumber: `مک-${Math.floor(100 + Math.random() * 899)}`,
                  date: todayIsoDate(),
                  letterhead: {
                    ...store.settings.letterhead,
                    showDateAndNumber: true,
                  },
                  narrativeParagraphs: [
                    `این گزارش فهرست ${toPersianDigits(filteredAndSortedDocs.length)} سند و مکاتبه ثبت‌شده در بایگانی دفتر فنی اداره گلزار شهدا را به تفکیک شماره سند، نوع، موضوع، نقش و نام فرستنده/گیرنده، کد پروژه و کد بودجه‌ای و وضعیت ارائه می‌دهد.`,
                  ],
                  summaryRows: [
                    {
                      label: 'تعداد کل اسناد و مکاتبات',
                      value: `${toPersianDigits(filteredAndSortedDocs.length)} سند`,
                    },
                    { label: 'نیازمند پیگیری', value: `${toPersianDigits(followUpCount)} مورد` },
                    { label: 'بایگانی‌شده', value: `${toPersianDigits(archivedCount)} مورد` },
                    {
                      label: 'تعداد پیوست‌های محلی',
                      value: `${toPersianDigits(store.attachments.length)} فایل`,
                    },
                  ],
                  headers: [
                    'شماره اختصاصی سامانه',
                    'شماره نامه / اتوماسیون',
                    'نوع سند',
                    'موضوع',
                    'نقش',
                    'فرستنده / گیرنده / طرف سند',
                    'کد پروژه',
                    'پروژه مرتبط',
                    'کد بودجه',
                    'تاریخ',
                    'وضعیت',
                  ],
                  rows: filteredAndSortedDocs.map((d) => [
                    d.systemDocumentNumber || '—',
                    d.documentNumber || '—',
                    d.category,
                    d.subject,
                    inferDocumentPartyRole(d.category, d.partyRole),
                    d.senderOrReceiver || '—',
                    d.projectId ? projectCodeMap.get(d.projectId) ?? '—' : 'عمومی',
                    d.projectId ? projectMap.get(d.projectId) ?? '—' : 'عمومی دفتر فنی',
                    resolveEffectiveBudgetCode(d, projectObjMap, budgetByProjectMap) || '—',
                    formatJalaliDate(d.date),
                    d.status,
                  ]),
                },
              };
            }}
          />
        </>
      )}

      {viewingDoc && (
        <DocumentDetailModal
          doc={viewingDoc}
          partyRole={inferDocumentPartyRole(viewingDoc.category, viewingDoc.partyRole)}
          projectName={
            viewingDoc.projectId
              ? projectMap.get(viewingDoc.projectId) ?? '—'
              : 'عمومی دفتر فنی'
          }
          projectCode={
            viewingDoc.projectId ? projectCodeMap.get(viewingDoc.projectId) : undefined
          }
          budgetCode={resolveEffectiveBudgetCode(
            viewingDoc,
            projectObjMap,
            budgetByProjectMap
          )}
          attachments={attachmentMapByDocId.get(viewingDoc.id) ?? []}
          onPreviewAttachment={(att, siblings) => setPreviewState({ att, siblings })}
          onDownloadAttachment={(att) => void downloadAttachment(att)}
          onEdit={() => {
            setEditingDoc(viewingDoc);
          }}
          onClose={() => setViewingDocId(null)}
        />
      )}

      {editingDoc !== undefined && (
        <DocumentEditorWindow
          initial={editingDoc}
          store={store}
          onPreviewAttachment={(att, siblings) => setPreviewState({ att, siblings })}
          onClose={() => setEditingDoc(undefined)}
        />
      )}

      {previewState && (
        <AttachmentPreviewModal
          attachment={previewState.att}
          siblings={previewState.siblings}
          onSelectAttachment={(next) =>
            setPreviewState((prev) => (prev ? { ...prev, att: next } : null))
          }
          onDownload={downloadAttachment}
          onClose={() => setPreviewState(null)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deletingDoc)}
        title="حذف سند یا مکاتبه"
        message={`آیا از حذف سند «${deletingDoc?.subject ?? ''}» اطمینان دارید؟`}
        confirmLabel="حذف سند"
        danger
        requireAcknowledge
        onCancel={() => setDeletingDoc(null)}
        onConfirm={async () => {
          if (deletingDoc) {
            const deletedId = deletingDoc.id;
            await runWithConfirmBypass(() => store.deleteDocument(deletingDoc));
            setDeletingDoc(null);
            if (viewingDocId === deletedId) {
              setViewingDocId(null);
            }
          }
        }}
      />
    </div>
  );
};

const DocumentEditorWindow: React.FC<{
  initial: DocumentItem | null;
  store: AppStore;
  onPreviewAttachment: (att: AttachmentRecord, siblings: AttachmentRecord[]) => void;
  onClose: () => void;
}> = ({ initial, store, onPreviewAttachment, onClose }) => {
  const isNew = !initial;
  const docId = useMemo(() => initial?.id ?? generateId('doc'), [initial]);

  const [category, setCategory] = useState<DocumentCategory>(initial?.category ?? 'نامه وارده');
  const [addingCustomCategory, setAddingCustomCategory] = useState(false);
  const [customCategoryDraft, setCustomCategoryDraft] = useState('');

  const [partyRole, setPartyRole] = useState<DocumentPartyRole>(() =>
    inferDocumentPartyRole(initial?.category ?? 'نامه وارده', initial?.partyRole)
  );
  const [partyRoleManuallyChosen, setPartyRoleManuallyChosen] = useState<boolean>(
    Boolean(initial?.partyRole)
  );

  const [projectId, setProjectId] = useState(initial?.projectId ?? '');
  const [budgetCode, setBudgetCode] = useState(() => {
    if (initial?.budgetCode) return initial.budgetCode;
    if (initial?.projectId) {
      const bud = store.budgets.find((b) => b.projectId === initial.projectId);
      if (bud?.budgetCode) return bud.budgetCode;
      const proj = store.projects.find((p) => p.id === initial.projectId);
      if (proj?.budgetCode) return proj.budgetCode;
    }
    return '';
  });
  const [budgetCodeManuallyEdited, setBudgetCodeManuallyEdited] = useState(
    Boolean(initial?.budgetCode)
  );

  const [systemCodeManuallyEdited, setSystemCodeManuallyEdited] = useState(
    Boolean(initial?.systemDocumentNumber)
  );

  const computeAutoSystemCode = (targetProjId: string, targetCat: DocumentCategory) => {
    const proj = targetProjId ? store.projects.find((p) => p.id === targetProjId) : undefined;
    return generateSystemDocumentNumber({
      project: proj,
      categoryOrCode: targetCat,
      existingDocuments: store.documents,
      existingFormSubmissions: store.formSubmissions,
      excludeId: docId,
    });
  };

  const [systemDocumentNumber, setSystemDocumentNumber] = useState(
    initial?.systemDocumentNumber ??
      computeAutoSystemCode(initial?.projectId ?? '', initial?.category ?? 'نامه وارده')
  );
  const [documentNumber, setDocumentNumber] = useState(initial?.documentNumber ?? '');
  const [date, setDate] = useState(initial?.date ?? todayIsoDate());
  const [subject, setSubject] = useState(initial?.subject ?? '');
  const [senderOrReceiver, setSenderOrReceiver] = useState(initial?.senderOrReceiver ?? '');
  const [partyDropdownOpen, setPartyDropdownOpen] = useState(false);
  const [budgetDropdownOpen, setBudgetDropdownOpen] = useState(false);
  const [summary, setSummary] = useState(initial?.summary ?? '');
  const [status, setStatus] = useState<DocumentItem['status']>(initial?.status ?? 'جاری');
  const [attachmentIds, setAttachmentIds] = useState<string[]>(initial?.attachmentIds ?? []);

  const partyWrapperRef = useRef<HTMLDivElement | null>(null);
  const budgetWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (partyWrapperRef.current && !partyWrapperRef.current.contains(e.target as Node)) {
        setPartyDropdownOpen(false);
      }
      if (budgetWrapperRef.current && !budgetWrapperRef.current.contains(e.target as Node)) {
        setBudgetDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (!isNew || systemCodeManuallyEdited) return;
    setSystemDocumentNumber(computeAutoSystemCode(projectId, category));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, projectId, category, systemCodeManuallyEdited]);

  const categoryChoices = useMemo(
    () =>
      getAllDocumentCategories(
        store.settings.customDocumentCategories,
        store.documents,
        category
      ),
    [store.settings.customDocumentCategories, store.documents, category]
  );

  const smartParties = useMemo(
    () =>
      collectSmartDocumentParties({
        documents: store.documents,
        projects: store.projects,
        attachments: store.attachments,
        people: store.people,
      }),
    [store.documents, store.projects, store.attachments, store.people]
  );

  const filteredPartySuggestions = useMemo(() => {
    const q = normalizePersianSearchText(senderOrReceiver);
    if (!q) return smartParties.allSuggestions.slice(0, 8);
    return smartParties.allSuggestions
      .filter((item) => normalizePersianSearchText(item.name).includes(q))
      .slice(0, 8);
  }, [senderOrReceiver, smartParties.allSuggestions]);

  const knownBudgetCodes = useMemo(
    () =>
      collectKnownBudgetCodes({
        projects: store.projects,
        budgets: store.budgets,
        documents: store.documents,
      }),
    [store.projects, store.budgets, store.documents]
  );

  const filteredBudgetCodeSuggestions = useMemo(() => {
    const q = normalizePersianSearchText(budgetCode);
    if (!q) return knownBudgetCodes.slice(0, 8);
    return knownBudgetCodes
      .filter(
        (item) =>
          normalizePersianSearchText(item.code).includes(q) ||
          normalizePersianSearchText(item.projectTitle ?? '').includes(q)
      )
      .slice(0, 8);
  }, [budgetCode, knownBudgetCodes]);

  const handleCategoryChange = (nextCategory: DocumentCategory) => {
    setCategory(nextCategory);
    if (!partyRoleManuallyChosen) {
      setPartyRole(inferDocumentPartyRole(nextCategory));
    }
  };

  const handleAddCustomCategory = async () => {
    const cleaned = customCategoryDraft.trim();
    if (!cleaned) return;
    const existing = store.settings.customDocumentCategories ?? [];
    const normalizedCleaned = normalizePersianSearchText(cleaned);
    const alreadyExists = categoryChoices.some(
      (c) => normalizePersianSearchText(c) === normalizedCleaned
    );
    if (!alreadyExists) {
      await store.saveSettings({
        ...store.settings,
        customDocumentCategories: [...existing, cleaned],
      });
    }
    handleCategoryChange(cleaned);
    setCustomCategoryDraft('');
    setAddingCustomCategory(false);
  };

  const handleProjectChange = (nextProjectId: string) => {
    setProjectId(nextProjectId);
    if (!budgetCodeManuallyEdited) {
      if (!nextProjectId) {
        setBudgetCode('');
      } else {
        const linkedBudget = store.budgets.find((b) => b.projectId === nextProjectId);
        const linkedProj = store.projects.find((p) => p.id === nextProjectId);
        setBudgetCode(linkedBudget?.budgetCode?.trim() || linkedProj?.budgetCode?.trim() || '');
      }
    }
  };

  const linkedAttachments = store.attachments.filter(
    (a) => a.documentId === docId || attachmentIds.includes(a.id)
  );

  const handleFileAdd = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    try {
      const batch = await confirmBatch(
        {
          kind: 'create',
          title: 'تأیید بارگذاری پیوست سند',
          message: `آیا بارگذاری و ثبت ${toPersianDigits(files.length)} فایل پیوست برای این سند را تأیید می‌کنید؟`,
        },
        async () => {
          const addedIds: string[] = [];
          for (const file of files) {
            const rec = await store.addAttachment(file, {
              documentId: docId,
              projectId: projectId || undefined,
              documentType: category,
              documentNumber: systemDocumentNumber.trim() || documentNumber.trim() || undefined,
              documentDate: date,
              senderOrIssuer: senderOrReceiver.trim() || undefined,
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
    setAttachmentIds((prev) => prev.filter((id) => id !== att.id));
    await store.deleteAttachment(att);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    const now = new Date().toISOString();
    const finalSystemNumber =
      systemDocumentNumber.trim() || computeAutoSystemCode(projectId, category);
    await store.saveDocument(
      {
        id: docId,
        category,
        systemDocumentNumber: finalSystemNumber,
        documentNumber: documentNumber.trim(),
        date,
        subject: subject.trim(),
        senderOrReceiver: senderOrReceiver.trim(),
        partyRole,
        projectId: projectId || undefined,
        budgetCode: budgetCode.trim() || undefined,
        formSubmissionId: initial?.formSubmissionId,
        summary: summary.trim(),
        status,
        attachmentIds,
        isSample: false,
        createdAt: initial?.createdAt ?? now,
        updatedAt: now,
        updatedByDevice: store.settings.deviceId,
      },
      isNew
    );
    onClose();
  };

  return (
    <FloatingWindow
      title={isNew ? 'ثبت سند یا مکاتبه جدید' : `ویرایش سند: ${initial?.subject}`}
      onClose={onClose}
      width={780}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Section 1: Document Identity, Category & Numbering */}
        <section className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3]/75 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-[#EAE5D8] pb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D3250]">
              <Tag className="h-3.5 w-3.5 text-[#243B5A]" />
              <span>۱. هویت، نوع و شماره‌گذاری سند</span>
            </div>
            <span className="text-[10.5px] text-[#788290]">
              ثبت نوع سند، تاریخ شمسی و شناسه‌های رهگیری
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#46515E]">نوع سند</label>
                <button
                  type="button"
                  onClick={() => setAddingCustomCategory((v) => !v)}
                  className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>{addingCustomCategory ? 'بستن' : 'نوع جدید'}</span>
                </button>
              </div>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as DocumentCategory)}
                className="w-full rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#263448]"
              >
                {categoryChoices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {addingCustomCategory && (
                <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-[#C6D5E6] bg-[#EEF4FA] p-1.5">
                  <input
                    type="text"
                    value={customCategoryDraft}
                    onChange={(e) => setCustomCategoryDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddCustomCategory();
                      }
                    }}
                    placeholder="مثال: ابلاغیه، تفاهم‌نامه..."
                    className="h-8 flex-1 rounded-md border border-[#BAC9DC] bg-[#FFFFFF] px-2 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddCustomCategory()}
                    disabled={!customCategoryDraft.trim()}
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-[#243B5A] px-2.5 text-[11px] font-medium text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-45 cursor-pointer"
                  >
                    <Check className="h-3 w-3" />
                    <span>افزودن</span>
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#46515E]">تاریخ سند (شمسی)</label>
              <JalaliDateInput
                value={date}
                onChange={setDate}
                required
                ariaLabel="تاریخ سند یا مکاتبه شمسی"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#46515E]">وضعیت سند</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as DocumentItem['status'])}
                className="w-full rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#263448]"
              >
                <option value="جاری">جاری</option>
                <option value="نیازمند پیگیری">نیازمند پیگیری</option>
                <option value="بایگانی‌شده">بایگانی‌شده</option>
              </select>
            </div>
          </div>

          {/* Dual Numbering Row */}
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#DCE5F0] bg-[#F5F8FC] p-2.5 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#1D3250]">
                  شماره ثبت اختصاصی سامانه (خودکار)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setSystemCodeManuallyEdited(false);
                    setSystemDocumentNumber(computeAutoSystemCode(projectId, category));
                  }}
                  className="inline-flex items-center gap-1 text-[10.5px] text-[#243B5A] hover:underline cursor-pointer"
                  title="تولید مجدد کد خودکار از پرونده"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>تولید مجدد</span>
                </button>
              </div>
              <input
                type="text"
                dir="ltr"
                value={systemDocumentNumber}
                onChange={(e) => {
                  setSystemCodeManuallyEdited(true);
                  setSystemDocumentNumber(e.target.value);
                }}
                className="w-full rounded-lg border border-[#BAC9DC] bg-[#FFFFFF] px-3 py-1.5 text-right text-xs font-semibold tabular-nums text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#46515E]">
                شماره نامه / اتوماسیون اداری (اختیاری)
              </label>
              <input
                type="text"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder="مثال: ۱۴۰۵/۱۲۴۵/ص"
                className="w-full rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-3 py-1.5 text-xs tabular-nums text-[#263448] focus:border-[#243B5A] focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* Section 2: Smart Counterparty with Explicit Role Separation */}
        <section className="rounded-xl border border-[#D4DFEC] bg-[#F7FAFD] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE8F2] pb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D3250]">
              <UserCheck className="h-3.5 w-3.5 text-[#243B5A]" />
              <span>۲. مشخصات فرستنده، گیرنده یا طرف سند</span>
            </div>
            <span className="text-[10.5px] text-[#5B6B80]">
              نقش دقیق طرف مکاتبه را مشخص کنید تا در فهرست اسناد تفکیک شود
            </span>
          </div>

          {/* Explicit Role Selector */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#46515E]">این شخص یا واحد در این سند:</span>
              <div
                className="inline-flex rounded-lg border border-[#CBD6E4] bg-[#FFFFFF] p-0.5"
                role="group"
                aria-label="انتخاب نقش فرستنده، گیرنده یا طرف سند"
              >
                {DOCUMENT_PARTY_ROLES.map((role) => {
                  const active = partyRole === role;
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => {
                        setPartyRole(role);
                        setPartyRoleManuallyChosen(true);
                      }}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#243B5A] text-[#FAF8F3]'
                          : 'text-[#4F5D6E] hover:bg-[#EEF3F9] hover:text-[#243B5A]'
                      }`}
                    >
                      {role}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-start gap-1.5 rounded-lg border border-[#DFEAFA] bg-[#FFFFFF]/80 px-2.5 py-1.5 text-[11px] text-[#4C5C70]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#243B5A]" />
              <span>{getPartyRoleDescription(partyRole)}</span>
            </div>
          </div>

          {/* Smart Autocomplete Input */}
          <div ref={partyWrapperRef} className="relative">
            <label className="mb-1 block text-xs font-medium text-[#1D3250]">
              {getPartyRoleFieldLabel(partyRole)}
            </label>
            <div className="relative">
              <input
                type="text"
                value={senderOrReceiver}
                onFocus={() => setPartyDropdownOpen(true)}
                onChange={(e) => {
                  setSenderOrReceiver(e.target.value);
                  setPartyDropdownOpen(true);
                }}
                placeholder="مثال: دفتر گلزار، شرکت هاتف شهر، دفتر فنی، معاونت مالی..."
                className="w-full rounded-lg border border-[#BAC9DC] bg-[#FFFFFF] px-3 py-2 pl-8 text-sm text-[#263448] focus:border-[#243B5A] focus:outline-none"
              />
              {senderOrReceiver && (
                <button
                  type="button"
                  onClick={() => setSenderOrReceiver('')}
                  className="absolute left-2 top-2.5 inline-flex h-5 w-5 items-center justify-center rounded text-[#788290] hover:bg-[#E5EBF2] hover:text-[#243B5A] cursor-pointer"
                  aria-label="پاک کردن نام طرف سند"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Autocomplete Suggestions Dropdown */}
            {partyDropdownOpen && filteredPartySuggestions.length > 0 && (
              <div className="app-overlay-elevation absolute right-0 left-0 z-20 mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#CBD6E4] bg-[#FFFFFF] py-1">
                {filteredPartySuggestions.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSenderOrReceiver(item.name);
                      setPartyDropdownOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-right text-xs text-[#263448] hover:bg-[#EEF3F9] cursor-pointer"
                  >
                    <span className="font-medium truncate">{item.name}</span>
                    <span className="shrink-0 text-[10.5px] text-[#5B6B80] tabular-nums">
                      {item.source === 'learned'
                        ? `پرتکرار (${toPersianDigits(item.docCount)} بار)`
                        : item.source === 'recent'
                          ? 'ثبت‌شده قبلی'
                          : 'از اطلاعات پروژه‌ها'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Learned Default Quick-Select Strip (automatically promoted after 2+ registrations) */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#354F73]">
              <Sparkles className="h-3.5 w-3.5 text-[#B99A62]" />
              <span>پیشنهادهای هوشمند پیش‌فرض (یادگرفته‌شده پس از ۲ بار ثبت):</span>
            </div>
            {smartParties.learnedDefaults.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {smartParties.learnedDefaults.map((item) => {
                  const isSelected =
                    normalizePersianSearchText(senderOrReceiver) ===
                    normalizePersianSearchText(item.name);
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => {
                        setSenderOrReceiver(item.name);
                        setPartyDropdownOpen(false);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#243B5A] bg-[#243B5A] text-[#FAF8F3]'
                          : 'border-[#CBD6E4] bg-[#FFFFFF] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2]'
                      }`}
                    >
                      <span>{item.name}</span>
                      <span
                        className={`text-[10px] tabular-nums ${
                          isSelected ? 'text-[#DCE5F0]' : 'text-[#6C7B8E]'
                        }`}
                      >
                        ({toPersianDigits(item.docCount)})
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-[#647488]">
                هنوز مخاطبی به ۲ بار ثبت نرسیده است؛ به‌محض اینکه نام یک واحد یا شرکت (مانند دفتر
                گلزار یا هاتف شهر) ۲ بار ثبت شود، به‌صورت خودکار اینجا نمایش داده می‌شود.
              </p>
            )}
          </div>
        </section>

        {/* Section 3: Project & Budget Code Linkage */}
        <section className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3]/75 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE5D8] pb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D3250]">
              <FolderKanban className="h-3.5 w-3.5 text-[#243B5A]" />
              <span>۳. ارتباط با پرونده پروژه و کد بودجه‌ای</span>
            </div>
            <span className="text-[10.5px] text-[#788290]">
              تعیین پروژه مرتبط و ردیف/کد بودجه‌ای برای گزارش‌گیری و مرتب‌سازی دقیق
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#46515E]">
                پرونده پروژه مرتبط
              </label>
              <select
                value={projectId}
                onChange={(e) => handleProjectChange(e.target.value)}
                className="w-full rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-3 py-2 text-sm text-[#263448]"
              >
                <option value="">عمومی دفتر فنی (بدون پروژه خاص)</option>
                {store.projects.map((p) => {
                  const pBudget =
                    store.budgets.find((b) => b.projectId === p.id)?.budgetCode || p.budgetCode;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.title}
                      {pBudget ? ` (کد بودجه: ${pBudget})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div ref={budgetWrapperRef} className="relative">
              <label className="mb-1 block text-xs font-medium text-[#46515E]">
                کد بودجه‌ای مرتبط (انتخاب از لیست یا ورود دستی)
              </label>
              <div className="relative">
                <input
                  type="text"
                  dir="ltr"
                  value={budgetCode}
                  onFocus={() => setBudgetDropdownOpen(true)}
                  onChange={(e) => {
                    setBudgetCodeManuallyEdited(true);
                    setBudgetCode(e.target.value);
                    setBudgetDropdownOpen(true);
                  }}
                  placeholder="مثال: 405-12-01"
                  className="w-full rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-3 py-2 pl-8 text-right text-sm tabular-nums text-[#263448] focus:border-[#243B5A] focus:outline-none"
                />
                {budgetCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetCodeManuallyEdited(true);
                      setBudgetCode('');
                    }}
                    className="absolute left-2 top-2.5 inline-flex h-5 w-5 items-center justify-center rounded text-[#788290] hover:bg-[#E8E5DE] hover:text-[#243B5A] cursor-pointer"
                    aria-label="پاک کردن کد بودجه‌ای"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {budgetDropdownOpen && filteredBudgetCodeSuggestions.length > 0 && (
                <div className="app-overlay-elevation absolute right-0 left-0 z-20 mt-1 max-h-44 overflow-y-auto rounded-xl border border-[#D4CEBF] bg-[#FFFFFF] py-1">
                  {filteredBudgetCodeSuggestions.map((item) => (
                    <button
                      key={`${item.code}-${item.projectId ?? 'none'}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setBudgetCode(item.code);
                        setBudgetCodeManuallyEdited(true);
                        if (!projectId && item.projectId) {
                          setProjectId(item.projectId);
                        }
                        setBudgetDropdownOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-right text-xs text-[#263448] hover:bg-[#FAF6EC] cursor-pointer"
                    >
                      <span dir="ltr" className="font-semibold tabular-nums text-[#243B5A]">
                        {toPersianDigits(item.code)}
                      </span>
                      <span className="truncate text-[11px] text-[#5B6573]">
                        {item.projectTitle
                          ? `${item.projectCode ? `${item.projectCode} — ` : ''}${item.projectTitle}`
                          : 'ثبت‌شده در اسناد قبلی'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-1 text-[10.5px] text-[#788290]">
                با انتخاب پروژه، کد بودجه‌ای آن به‌طور خودکار پر می‌شود و در صورت نیاز قابل ویرایش است.
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Subject, Summary & Attachments */}
        <section className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3.5 space-y-3">
          <div className="border-b border-[#EFECE4] pb-2 text-xs font-bold text-[#1D3250]">
            ۴. موضوع، شرح مکاتبه و فایل‌های پیوست
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#46515E]">
              موضوع سند / مکاتبه *
            </label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="عنوان دقیق نامه، صورتجلسه یا سند..."
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#263448] focus:bg-[#FFFFFF]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#46515E]">
              خلاصه و شرح مکاتبه
            </label>
            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="خلاصه مفاد نامه، دستور یا پیگیری‌های لازم..."
              className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm text-[#263448] focus:bg-[#FFFFFF]"
            />
          </div>

          <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-[#2B3033]">
                  پیوست‌های سند (تصویر، Word، Excel، PDF و هر نوع فایل دیگر)
                </div>
                <div className="text-[10.5px] text-[#788290]">
                  فایل‌ها مستقیم به همین سند و پرونده پروژه الحاق می‌شوند
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>الحاق فایل پیوست</span>
                <input
                  type="file"
                  multiple
                  onChange={handleFileAdd}
                  className="hidden"
                />
              </label>
            </div>
            {linkedAttachments.length === 0 ? (
              <div className="text-xs text-[#7C8287]">فایلی به این سند پیوست نشده است.</div>
            ) : (
              <div className="divide-y divide-[#E2DDD0] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
                {linkedAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#243B5A]" />
                      <span className="truncate font-medium text-[#263448]">{att.fileName}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[11px] text-[#7C8287]">{formatFileSize(att.size)}</span>
                      {canPreviewAttachment(att) && (
                        <button
                          type="button"
                          onClick={() => onPreviewAttachment(att, linkedAttachments)}
                          className="rounded p-0.5 text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                          title="مشاهده پیوست"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRemoveAttachment(att)}
                        className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                        title="حذف پیوست"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <div className="flex items-center justify-end gap-2 border-t border-[#E6E2D8] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
          >
            انصراف
          </button>
          <button
            type="submit"
            className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
          >
            {isNew ? 'ثبت سند و مکاتبه' : 'ذخیره تغییرات'}
          </button>
        </div>
      </form>
    </FloatingWindow>
  );
};

const DocumentDetailModal: React.FC<{
  doc: DocumentItem;
  partyRole: DocumentPartyRole;
  projectName: string;
  projectCode?: string;
  budgetCode?: string;
  attachments: AttachmentRecord[];
  onPreviewAttachment: (att: AttachmentRecord, siblings: AttachmentRecord[]) => void;
  onDownloadAttachment: (att: AttachmentRecord) => void;
  onEdit: () => void;
  onClose: () => void;
}> = ({
  doc,
  partyRole,
  projectName,
  projectCode,
  budgetCode,
  attachments,
  onPreviewAttachment,
  onDownloadAttachment,
  onEdit,
  onClose,
}) => {
  return (
    <FloatingWindow
      title={`${doc.category}: ${doc.subject}`}
      onClose={onClose}
      width={680}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg border border-[#CAD6E6] bg-[#EEF4FA] px-2.5 py-1 text-xs font-semibold text-[#1D3250]">
            {doc.category}
          </span>
          <span
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
              doc.status === 'نیازمند پیگیری'
                ? 'border-[#DFBEBE] bg-[#FBF1F1] text-[#9E3B3B]'
                : doc.status === 'جاری'
                  ? 'border-[#CAD6E6] bg-[#F5F8FC] text-[#243B5A]'
                  : 'border-[#E2DDD0] bg-[#FAF8F3] text-[#6C7580]'
            }`}
          >
            {doc.status}
          </span>
          {doc.formSubmissionId && (
            <span className="rounded-lg border border-[#D7C7A3] bg-[#FBF7EE] px-2.5 py-1 text-xs font-medium text-[#8C6825]">
              ثبت‌شده از فرم‌ساز
            </span>
          )}
        </div>

        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5">
          <div className="text-[11px] text-[#788290]">موضوع کامل سند / نامه</div>
          <div className="mt-1 text-sm font-semibold leading-6 text-[#1D3250]">
            {doc.subject}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">شماره اتوماسیون اداری</div>
            <div className="mt-0.5 font-semibold text-[#263448] tabular-nums">
              {doc.documentNumber ? toPersianDigits(doc.documentNumber) : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">شماره اختصاصی سامانه</div>
            <div dir="ltr" className="mt-0.5 text-right font-semibold text-[#1D3250] tabular-nums">
              {doc.systemDocumentNumber ? toPersianDigits(doc.systemDocumentNumber) : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">تاریخ سند</div>
            <div className="mt-0.5 font-medium text-[#263448] tabular-nums">
              {formatJalaliDate(doc.date)}
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${getPartyRoleBadgeClasses(partyRole)}`}
              >
                {partyRole}
              </span>
            </div>
            <div className="mt-1 font-medium text-[#263448]">
              {doc.senderOrReceiver || '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">پروژه مرتبط</div>
            <div className="mt-0.5 font-medium text-[#263448]">
              {projectName}
              {projectCode ? ` (${toPersianDigits(projectCode)})` : ''}
            </div>
          </div>
          <div className="rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3">
            <div className="text-[11px] text-[#788290]">کد بودجه</div>
            <div className="mt-0.5 font-medium text-[#6C5427] tabular-nums">
              {budgetCode ? toPersianDigits(budgetCode) : '—'}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3.5 space-y-1.5">
          <div className="text-xs font-semibold text-[#243B5A]">متن و خلاصه نامه / سند</div>
          <p className="whitespace-pre-wrap text-xs leading-7 text-[#374250]">
            {doc.summary?.trim() || 'متن یا توضیحی برای این سند ثبت نشده است.'}
          </p>
        </div>

        {doc.signatures && doc.signatures.length > 0 && (
          <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[#243B5A]">امضاها و تأییدیه‌ها</div>
            <div className="divide-y divide-[#ECE7DC] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
              {doc.signatures.map((sig, idx) => (
                <div key={`${sig.snapshotFullName}-${idx}`} className="px-3 py-2 text-xs">
                  <span className="font-medium text-[#263448]">{sig.snapshotFullName}</span>
                  {sig.snapshotRoleTitle && (
                    <span className="text-[#5B6573]"> — {sig.snapshotRoleTitle}</span>
                  )}
                  {sig.comment && (
                    <div className="mt-0.5 text-[11px] text-[#788290]">{sig.comment}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#243B5A]">
            <Paperclip className="h-3.5 w-3.5" />
            <span>پیوست‌ها ({toPersianDigits(attachments.length)})</span>
          </div>
          {attachments.length === 0 ? (
            <div className="text-xs text-[#788290]">پیوستی برای این سند ثبت نشده است.</div>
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
                        onClick={() => onPreviewAttachment(att, attachments)}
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

        <div className="flex items-center justify-end gap-2 border-t border-[#E6E2D8] pt-3">
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
          >
            <Edit2 className="h-3.5 w-3.5" />
            <span>ویرایش سند</span>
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
