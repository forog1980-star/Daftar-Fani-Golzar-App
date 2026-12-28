import React, { useMemo, useState } from 'react';
import {
  Edit2,
  FolderOpen,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Project, ProjectStatus } from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import { useVoiceSearch } from '../../hooks/useVoiceSearch';
import { calculateContractSummary } from '../../utils/financialLedger';
import {
  formatAmount,
  formatJalaliDate,
  todayIsoDate,
  todayJalaliFileStamp,
  toPersianDigits,
} from '../../utils/format';
import { getNeutralProjectImage } from '../../utils/officialAssets';
import { ProjectFormModal } from './ProjectFormModal';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import { runWithConfirmBypass } from '../../utils/globalConfirm';
import { SectionReportExportBar } from '../layout/SectionReportExportBar';
import { HelpSectionId } from '../help/helpContent';
import { SectionHelpLink } from '../help/SectionHelpLink';

import {
  indexableAmountText,
  indexableDateText,
  matchesPersianSearch,
  normalizePersianSearchText,
} from '../../utils/searchEngine';

interface ProjectsViewProps {
  store: AppStore;
  onOpenProject: (project: Project) => void;
  onOpenHelp?: (sectionId: HelpSectionId) => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  store,
  onOpenProject,
  onOpenHelp,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('همه');
  const [statusFilter, setStatusFilter] = useState<string>('همه');
  const [editing, setEditing] = useState<Project | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Project | null>(null);

  const voice = useVoiceSearch({
    lang: 'fa-IR',
    onTranscript: (spokenText) => {
      setSearch(spokenText);
    },
  });

  const projectImageMap = useMemo(
    () =>
      new Map(
        store.projectImages
          .filter((img) => img.role !== 'gallery')
          .map((img) => [img.projectId, img])
      ),
    [store.projectImages]
  );

  const budgetByProjectId = useMemo(
    () => new Map(store.budgets.map((b) => [b.projectId, b])),
    [store.budgets]
  );

  const projectTypes = useMemo(() => {
    const set = new Set<string>(['فرهنگی', 'عمرانی', 'بهسازی', 'مرمت']);
    store.projects.forEach((p) => set.add(p.type));
    return ['همه', ...Array.from(set)];
  }, [store.projects]);

  const statuses: Array<'همه' | ProjectStatus> = [
    'همه',
    'شروع‌نشده',
    'در حال اجرا',
    'دارای مشکل',
    'متوقف',
    'تکمیل‌شده',
  ];

  const normalizedQuery = useMemo(() => normalizePersianSearchText(search), [search]);

  const filtered = useMemo(() => {
    return store.projects.filter((p) => {
      if (typeFilter !== 'همه' && p.type !== typeFilter) return false;
      if (statusFilter !== 'همه' && p.status !== statusFilter) return false;
      if (!normalizedQuery) return true;

      const projectStatements = store.progressStatements.filter((s) => s.projectId === p.id);
      const projectDocs = store.documents.filter((d) => d.projectId === p.id);
      const projectActions = store.actions.filter((a) => a.projectId === p.id);
      const projectForms = store.formSubmissions.filter((f) => f.projectId === p.id);
      const projectAttachments = store.attachments.filter((att) => att.projectId === p.id);
      return matchesPersianSearch(search, [
        p.title,
        p.code,
        p.type,
        p.status,
        p.location,
        p.responsibleDepartment,
        p.client,
        p.contractor,
        p.contractorRepName,
        p.supervisorName,
        p.consultantName,
        p.followUpOwner,
        p.relatedUnits,
        p.contactPhone,
        p.serviceScope,
        p.latestActionSummary,
        p.contractNumber,
        p.ceoOrderNumber,
        p.ceoOrderNotes,
        p.budgetCode,
        p.fiscalYear,
        p.fundingSource,
        p.contractDuration,
        p.description,
        `${p.physicalProgress}%`,
        indexableAmountText(p.contractAmount),
        indexableAmountText(p.initialContractAmount),
        indexableDateText(p.contractDate),
        indexableDateText(p.notificationDate),
        indexableDateText(p.ceoOrderDate),
        indexableDateText(p.plannedStartDate),
        indexableDateText(p.plannedEndDate),
        ...(p.stages ?? []).map((st) =>
          `${st.title} ${st.status} ${st.responsibleName ?? ''} ${st.notes ?? ''} ${indexableDateText(st.startDate)} ${indexableDateText(st.plannedEndDate)}`
        ),
        ...(p.contractAmendments ?? []).map((am) =>
          `${am.title} ${am.amendmentNumber ?? ''} ${am.reason ?? ''} ${indexableAmountText(am.amountChange)} ${indexableDateText(am.date)}`
        ),
        ...projectStatements.map((s) =>
          `صورت وضعیت ${s.statementNumber} ${s.statementType} ${s.status} ${s.contractorName ?? ''} ${s.contractOrOrderNumber ?? ''} ${indexableAmountText(s.currentStatementAmount)} ${indexableDateText(s.receiptDate)}`
        ),
        ...projectDocs.map((d) =>
          `${d.category} ${d.subject} ${d.systemDocumentNumber ?? ''} ${d.documentNumber} ${d.senderOrReceiver} ${d.summary} ${indexableDateText(d.date)}`
        ),
        ...projectActions.map((a) =>
          `${a.title} ${a.description} ${a.followUpResult} ${a.notes} ${a.status} ${indexableDateText(a.registeredDate)}`
        ),
        ...projectForms.map((f) =>
          `${f.templateTitle} ${f.templateCode} ${f.systemDocumentNumber ?? ''} ${f.submissionNumber} ${f.status} ${indexableDateText(f.submissionDate)}`
        ),
        ...projectAttachments.map((att) =>
          `${att.fileName} ${att.documentType ?? ''} ${att.documentNumber ?? ''} ${att.senderOrIssuer ?? ''} ${att.notes ?? ''}`
        ),
      ]);
    });
  }, [
    store.projects,
    store.progressStatements,
    store.documents,
    store.actions,
    store.formSubmissions,
    store.attachments,
    search,
    normalizedQuery,
    typeFilter,
    statusFilter,
  ]);

  const hasActiveFilters = Boolean(normalizedQuery) || typeFilter !== 'همه' || statusFilter !== 'همه';

  const resetFilters = () => {
    voice.stopListening();
    voice.clearError();
    setSearch('');
    setTypeFilter('همه');
    setStatusFilter('همه');
  };

  const resultsRef = React.useRef<HTMLDivElement | null>(null);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  return (
    <div className="animate-page-in mx-auto max-w-[1320px] px-3.5 py-4 sm:px-6 space-y-5">
      {/* Toolbar with Live & Explicit Search */}
      <form
        onSubmit={handleSearchSubmit}
        className="rounded-2xl border border-[#E2DDD2] bg-[#FFFFFF] p-4 space-y-3"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#788290]" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (voice.error) voice.clearError();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && search) {
                    setSearch('');
                  }
                }}
                placeholder={
                  voice.isListening
                    ? 'در حال شنیدن... نام یا کد پروژه را بیان کنید'
                    : 'جست‌وجوی آنی با عنوان یا کد پروژه (یا گفتن نام پروژه با میکروفون)...'
                }
                aria-label="جست‌وجوی آنی پروژه‌ها با عنوان، کد یا ورودی صوتی"
                className={`h-11 w-full rounded-xl border pr-9 text-sm text-[#263448] focus:bg-[#FFFFFF] focus:outline-none transition-colors ${
                  search ? 'pl-22' : 'pl-12'
                } ${
                  voice.isListening
                    ? 'border-[#9E3B3B] bg-[#FFFFFF]'
                    : 'border-[#CEC8BA] bg-[#FAF8F3] focus:border-[#243B5A]'
                }`}
              />

              <div className="absolute left-1.5 top-1.5 flex items-center gap-1">
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#788290] hover:bg-[#E8E5DE] hover:text-[#243B5A] cursor-pointer"
                    aria-label="پاک کردن جست‌وجو"
                    title="پاک کردن جست‌وجو"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={voice.toggleListening}
                  aria-pressed={voice.isListening}
                  aria-label={
                    voice.isListening
                      ? 'توقف جست‌وجوی صوتی'
                      : 'فعالسازی جست‌وجوی صوتی با میکروفون'
                  }
                  title={
                    !voice.isSupported
                      ? 'مرورگر از ورودی صوتی پشتیبانی نمی‌کند'
                      : voice.isListening
                        ? 'توقف ورودی صوتی'
                        : 'جست‌وجوی صوتی (نام پروژه را بگویید)'
                  }
                  className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                    voice.isListening
                      ? 'border-[#9E3B3B] bg-[#FBF1F1] text-[#9E3B3B]'
                      : voice.isSupported
                        ? 'border-[#D7D2C6] bg-[#FFFFFF] text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2]'
                        : 'border-[#E2DDD2] bg-[#F2EEE6] text-[#9AA2AE]'
                  }`}
                >
                  {voice.isListening ? (
                    <>
                      <span
                        className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#9E3B3B] animate-ping"
                        aria-hidden="true"
                      />
                      <MicOff className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <Mic className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="h-11 rounded-xl border border-[#CEC8BA] bg-[#FAF8F3] px-3 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                aria-label="فیلتر نوع پروژه"
              >
                {projectTypes.map((t) => (
                  <option key={t} value={t}>
                    نوع: {t}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-11 rounded-xl border border-[#CEC8BA] bg-[#FAF8F3] px-3 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                aria-label="فیلتر وضعیت پروژه"
              >
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    وضعیت: {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#1D3250] whitespace-nowrap cursor-pointer lg:flex-none"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>ثبت پروژه جدید</span>
            </button>
            {onOpenHelp && <SectionHelpLink sectionId="projects" onOpenHelp={onOpenHelp} />}
          </div>
        </div>

        {/* Voice Input Active / Error Feedback */}
        {voice.isListening && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]"
          >
            <span className="flex items-center gap-2 font-medium">
              <span className="h-2 w-2 rounded-full bg-[#9E3B3B] animate-pulse" aria-hidden="true" />
              <span>میکروفون فعال است؛ نام یا کد پروژه را بیان کنید...</span>
            </span>
            <button
              type="button"
              onClick={voice.stopListening}
              className="rounded-lg border border-[#D8B4B4] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#9E3B3B] hover:bg-[#F7E3E3] cursor-pointer"
            >
              توقف
            </button>
          </div>
        )}

        {voice.error && !voice.isListening && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-xl border border-[#E7D8BA] bg-[#FBF6EB] px-3 py-2 text-xs text-[#7D5B1C]"
          >
            <span>{voice.error}</span>
            <button
              type="button"
              onClick={voice.clearError}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#7D5B1C] hover:bg-[#EFE4CC] cursor-pointer"
              aria-label="بستن پیام"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Live Search Result Summary */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-2.5 text-xs text-[#5B6573]">
            <span className="tabular-nums">
              نتیجه جست‌وجو: نمایش{' '}
              <strong className="font-semibold text-[#1D3250]">
                {toPersianDigits(filtered.length)}
              </strong>{' '}
              از {toPersianDigits(store.projects.length)} پرونده پروژه
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>پاک کردن جست‌وجو و فیلترها</span>
            </button>
          </div>
        )}
      </form>

      {/* Projects Table with Dedicated Project Thumbnails */}
      <div
        ref={resultsRef}
        className="rounded-[var(--app-radius)] border border-[#E2DDD2] bg-[#FFFFFF] overflow-hidden"
      >
        {store.projects.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-2.5">
            <span className="text-xs font-semibold text-[#1D3250] tabular-nums">
              فهرست پرونده پروژه‌ها ({toPersianDigits(filtered.length)} پرونده)
            </span>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-[#5B6573]">
              {hasActiveFilters
                ? 'هیچ پرونده پروژه‌ای مطابق عبارت جست‌وجو یا فیلترهای انتخاب‌شده یافت نشد.'
                : 'هنوز پرونده پروژه‌ای ثبت نشده است.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#CEC8BA] bg-[#FAF8F3] px-4 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>نمایش همه پروژه‌ها</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-4 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>ایجاد پرونده پروژه جدید</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="border-b border-[#E2DDD2] bg-[#F2EEE6] text-xs text-[#5B6573]">
                  <th className="px-4 py-3 font-medium">تصویر و موضوع پروژه</th>
                  <th className="px-4 py-3 font-medium">نوع و وضعیت</th>
                  <th className="px-4 py-3 font-medium">پیمانکار و ناظر</th>
                  <th className="px-4 py-3 font-medium">اعتبار / مبلغ (ریال)</th>
                  <th className="px-4 py-3 font-medium">پیشرفت</th>
                  <th className="px-4 py-3 font-medium">ابلاغ</th>
                  <th className="px-4 py-3 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E5DE]">
                {filtered.map((p) => {
                  const enabledStages = p.stages.filter((s) => s.enabled);
                  const doneStages = enabledStages.filter((s) => s.status === 'انجام‌شده').length;
                  const pImg = projectImageMap.get(p.id);
                  const projectBudget = budgetByProjectId.get(p.id);
                  const approvedCredit = projectBudget?.approvedCredit ?? 0;
                  const contractAmt = calculateContractSummary(p).modifiedContractAmount;
                  const hasRecordedProgress = p.physicalProgress > 0 || doneStages > 0;
                  return (
                    <tr key={p.id} className="animate-table-row-in hover:bg-[#FAF8F3]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E2DDD2] bg-[#FAF8F3]">
                            <img
                              src={pImg ? pImg.dataUrl : getNeutralProjectImage(p.id)}
                              alt={pImg ? p.title : `تصویر پیش‌فرض گلزار — ${p.title}`}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenProject(p)}
                              className="text-right text-sm font-medium text-[#263448] hover:text-[#243B5A] hover:underline cursor-pointer"
                            >
                              {p.title}
                            </button>
                            <div className="mt-0.5 text-xs text-[#788290]">
                              <span className="font-medium text-[#243B5A] tabular-nums">
                                {p.code}
                              </span>{' '}
                              · {p.location || 'محل نامشخص'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-xs text-[#263448]">{p.type}</div>
                        <div
                          className={`mt-0.5 text-xs font-medium ${
                            p.status === 'دارای مشکل'
                              ? 'text-[#9E3B3B]'
                              : p.status === 'در حال اجرا'
                                ? 'text-[#243B5A]'
                                : p.status === 'تکمیل‌شده'
                                  ? 'text-[#4F7765]'
                                  : 'text-[#788290]'
                          }`}
                        >
                          {p.status}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#263448]">
                        <div className="font-medium">{p.contractor || 'ثبت‌نشده'}</div>
                        <div className="mt-0.5 text-[11px] text-[#64707D]">
                          ناظر: {p.supervisorName || 'ثبت‌نشده'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-[#263448] whitespace-nowrap">
                        <div className="font-medium">
                          {approvedCredit > 0 ? `اعتبار: ${formatAmount(approvedCredit)}` : 'اعتبار: ثبت‌نشده'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#64707D]">
                          قرارداد: {contractAmt > 0 ? formatAmount(contractAmt) : 'ثبت‌نشده'}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div
                          className={`text-xs font-semibold tabular-nums ${
                            hasRecordedProgress ? 'text-[#243B5A]' : 'text-[#788290]'
                          }`}
                        >
                          {hasRecordedProgress ? `${toPersianDigits(p.physicalProgress)}٪` : 'ثبت‌نشده'}
                        </div>
                        <div className="text-[11px] tabular-nums text-[#788290]">
                          {toPersianDigits(doneStages)} از {toPersianDigits(enabledStages.length)} مرحله
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-[#5B6573] whitespace-nowrap">
                        {formatJalaliDate(p.notificationDate)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenProject(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#E5EBF2] px-2.5 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#243B5A] hover:text-[#FAF8F3] cursor-pointer"
                            title="گشودن پرونده پروژه"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            <span>پرونده</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(p)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573] hover:border-[#243B5A] hover:text-[#243B5A] cursor-pointer"
                            title="ویرایش"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(p)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573] hover:border-[#9E3B3B] hover:text-[#9E3B3B] cursor-pointer"
                            title="حذف کنترل‌شده"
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
          </div>
        )}
      </div>

      {/* Bottom Page Section: Projects Report Export (Word & Excel) */}
      <SectionReportExportBar
        buildExport={() => {
          const totalContract = filtered.reduce(
            (s, p) => s + calculateContractSummary(p).modifiedContractAmount,
            0
          );
          const totalApprovedCredit = filtered.reduce(
            (s, p) => s + (budgetByProjectId.get(p.id)?.approvedCredit ?? 0),
            0
          );
          const avgProgress =
            filtered.length > 0
              ? Math.round(
                  filtered.reduce((s, p) => s + (p.physicalProgress || 0), 0) / filtered.length
                )
              : 0;
          const inProg = filtered.filter((p) => p.status === 'در حال اجرا').length;
          const issue = filtered.filter((p) => p.status === 'دارای مشکل').length;
          const done = filtered.filter((p) => p.status === 'تکمیل‌شده').length;

          return {
            slug: `projects-report-${todayJalaliFileStamp()}`,
            payload: {
              title: hasActiveFilters
                ? 'گزارش پرونده پروژه‌های دفتر فنی (فیلترشده)'
                : 'گزارش جامع پرونده پروژه‌های دفتر فنی',
              documentNumber: `پ-${Math.floor(100 + Math.random() * 899)}`,
              date: todayIsoDate(),
              letterhead: {
                ...store.settings.letterhead,
                showDateAndNumber: true,
              },
              narrativeParagraphs: [
                `این گزارش شامل مشخصات، کد پرونده، وضعیت اجرایی، پیمانکار، ناظر، اعتبار مصوب، مبلغ قرارداد و پیشرفت فیزیکی ${toPersianDigits(filtered.length)} پرونده پروژه ثبت‌شده در دفتر فنی اداره گلزار شهدا است.`,
                `از میان پرونده‌های این فهرست، ${toPersianDigits(inProg)} پروژه در حال اجرا، ${toPersianDigits(issue)} پروژه دارای مشکل و ${toPersianDigits(done)} پروژه تکمیل‌شده بوده و میانگین پیشرفت فیزیکی معادل ${toPersianDigits(avgProgress)} درصد است.`,
              ],
              summaryRows: [
                { label: 'تعداد پرونده پروژه‌ها', value: `${toPersianDigits(filtered.length)} پرونده` },
                { label: 'در حال اجرا / دارای مشکل', value: `${toPersianDigits(inProg)} / ${toPersianDigits(issue)}` },
                { label: 'تکمیل‌شده', value: `${toPersianDigits(done)} پرونده` },
                { label: 'میانگین پیشرفت فیزیکی', value: `${toPersianDigits(avgProgress)} درصد` },
                { label: 'جمع اعتبار مصوب (ریال)', value: formatAmount(totalApprovedCredit) },
                { label: 'جمع مبلغ قراردادها (ریال)', value: formatAmount(totalContract) },
              ],
              headers: [
                'کد پروژه',
                'عنوان پروژه',
                'نوع',
                'وضعیت',
                'پیمانکار / مجری',
                'ناظر',
                'اعتبار مصوب (ریال)',
                'مبلغ قرارداد (ریال)',
                'پیشرفت فیزیکی',
                'تاریخ ابلاغ',
              ],
              rows: filtered.map((p) => {
                const doneStagesCount = p.stages.filter(
                  (st) => st.enabled && st.status === 'انجام‌شده'
                ).length;
                const creditVal = budgetByProjectId.get(p.id)?.approvedCredit ?? 0;
                const contractVal = calculateContractSummary(p).modifiedContractAmount;
                const progressLabel =
                  p.physicalProgress > 0 || doneStagesCount > 0
                    ? `${toPersianDigits(p.physicalProgress)}٪`
                    : 'ثبت‌نشده';
                return [
                  p.code,
                  p.title,
                  p.type,
                  p.status,
                  p.contractor || 'ثبت‌نشده',
                  p.supervisorName || 'ثبت‌نشده',
                  creditVal > 0 ? formatAmount(creditVal) : 'ثبت‌نشده',
                  contractVal > 0 ? formatAmount(contractVal) : 'ثبت‌نشده',
                  progressLabel,
                  formatJalaliDate(p.notificationDate),
                ];
              }),
            },
          };
        }}
      />

      {editing !== undefined && (
        <ProjectFormModal
          initial={editing}
          processTemplates={store.settings.processTemplates}
          deviceId={store.settings.deviceId}
          people={store.people}
          onEnsurePerson={store.findOrCreatePerson}
          onSave={async (proj, isNew) => {
            await store.saveProject(proj, isNew);
          }}
          onClose={() => setEditing(undefined)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="حذف کنترل‌شده پرونده پروژه"
        message={`آیا از حذف پرونده «${deleting?.title ?? ''}» اطمینان دارید؟`}
        confirmLabel="حذف پرونده"
        danger
        requireAcknowledge
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) {
            await runWithConfirmBypass(() => store.deleteProject(deleting));
            setDeleting(null);
          }
        }}
      />
    </div>
  );
};
