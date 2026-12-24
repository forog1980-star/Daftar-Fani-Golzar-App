import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Edit2,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  ListChecks,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Table,
  Trash2,
} from 'lucide-react';
import { AppStore } from '../../hooks/useAppStore';
import { Project } from '../../types';
import { exportToWordDocx } from '../../utils/exportEngine';
import { formatGroupedNumericString, toPersianDigits } from '../../utils/format';
import { exportOrgBudgetTrackingExcel } from '../../utils/orgBudgetExcelExporter';
import {
  DEFAULT_TRACKING_EXPORT_SELECTION,
  exportSelectiveTrackingPdf,
} from '../../utils/orgBudgetTrackingReportExporter';
import { buildBudgetTrackingSheetExportPayload } from '../../utils/unifiedExportPayloads';
import {
  createEmptyBudgetTrackingRow,
  createEmptyBudgetTrackingSheet,
  formSubmissionToProposalSheet,
  formSubmissionToTrackingSheet,
  ORG_BUDGET_PROPOSAL_TEMPLATE_ID,
  ORG_BUDGET_TRACKING_COLUMNS,
  ORG_BUDGET_TRACKING_TEMPLATE_ID,
  OrgBudgetTrackingRow,
  OrgBudgetTrackingSheet,
  trackingSheetToFormSubmission,
  ORG_BUDGET_TRACKING_STATUS_OPTIONS,
  OrgBudgetTrackingRelationType,
  formatTrackingMoney,
  formatTrackingPercent,
  formatTrackingRelationType,
  normalizeTrackingPercent,
} from '../../utils/orgBudgetForms';
import { CodeTextField, FormattedMoneyStringInput } from '../forms/orgFormFieldControls';
import { UnifiedReportExportMenu } from '../common/UnifiedReportExportMenu';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import { runWithConfirmBypass } from '../../utils/globalConfirm';
import { FloatingWindow } from '../layout/FloatingWindow';
import { BudgetBulkManagerModal } from './BudgetBulkManagerModal';
import { BudgetTrackingRowDetailModal } from './BudgetTrackingRowDetailModal';
import { BudgetTrackingStatusVisualizer } from './BudgetTrackingStatusVisualizer';
import { TrackingExportSelectorModal } from './TrackingExportSelectorModal';

interface OrgBudgetTrackingFormViewProps {
  store: AppStore;
  onBack?: () => void;
  initialAction?: 'add-row' | 'bulk-edit' | null;
  onClearInitialAction?: () => void;
}

const TrackingPercentInput: React.FC<{ value: string; onChange: (value: string) => void; max?: number }> = ({ value, onChange, max }) => (
  <div className="flex items-center gap-1">
    <input type="text" dir="ltr" inputMode="decimal" value={value ? formatGroupedNumericString(normalizeTrackingPercent(value, max)) : ''} onChange={(e) => onChange(normalizeTrackingPercent(e.target.value, max))} placeholder="مثلاً ۴" className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-right tabular-nums" aria-label="مقدار درصد" />
    <span className="shrink-0 text-xs font-semibold text-[#5B6573]">٪</span>
  </div>
);

export const OrgBudgetTrackingFormView: React.FC<OrgBudgetTrackingFormViewProps> = ({
  store,
  onBack,
  initialAction,
  onClearInitialAction,
}) => {
  const savedSheets = useMemo(
    () =>
      store.formSubmissions
        .filter((s) => s.templateId === ORG_BUDGET_TRACKING_TEMPLATE_ID)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
        .map(formSubmissionToTrackingSheet),
    [store.formSubmissions]
  );

  const counterpartProposalSheets = useMemo(
    () =>
      store.formSubmissions
        .filter((s) => s.templateId === ORG_BUDGET_PROPOSAL_TEMPLATE_ID)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
        .map(formSubmissionToProposalSheet),
    [store.formSubmissions]
  );

  const [sheet, setSheet] = useState<OrgBudgetTrackingSheet>(() =>
    savedSheets[0] ? savedSheets[0] : createEmptyBudgetTrackingSheet('۱۴۰۵')
  );
  const [editingRow, setEditingRow] = useState<{
    row: OrgBudgetTrackingRow;
    isNew: boolean;
  } | null>(null);
  const [viewingRowId, setViewingRowId] = useState<string | null>(null);
  const [deletingRow, setDeletingRow] = useState<OrgBudgetTrackingRow | null>(null);
  const [deletingSheetOpen, setDeletingSheetOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [selectedImportProjectIds, setSelectedImportProjectIds] = useState<string[]>([]);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [bulkManagerOpen, setBulkManagerOpen] = useState(false);
  const [showFullTable, setShowFullTable] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction === 'add-row') {
      setEditingRow({ row: createEmptyBudgetTrackingRow(), isNew: true });
    } else if (initialAction === 'bulk-edit') {
      setBulkManagerOpen(true);
    }
    onClearInitialAction?.();
  }, [initialAction, onClearInitialAction]);

  const viewingRowEntry = useMemo(() => {
    if (!viewingRowId) return null;
    const idx = sheet.rows.findIndex((r) => r.id === viewingRowId);
    if (idx < 0) return null;
    return { row: sheet.rows[idx], index: idx };
  }, [sheet.rows, viewingRowId]);
  const relationshipListId = React.useId();
  const relationshipOptions = useMemo(() => {
    const unique = (items: Array<{ id: string; label: string }>) => Array.from(new Map(items.filter((item) => item.label.trim()).map((item) => [item.label, item] as const)).values());
    return {
      company: unique(store.projects.flatMap((project) => [{ id: project.id, label: project.contractor || '' }, { id: project.id, label: project.client || '' }])),
      person: unique(store.people.filter((person) => person.active).map((person) => ({ id: person.id, label: person.fullName }))),
      department: unique([
        ...['حوزه مدیریت', 'معاونت فرهنگی', 'معاونت عمران', 'معاونت بهسازی و زیباسازی', 'دفتر فنی اداره گلزار شهدا'].map((label) => ({ id: label, label })),
        ...store.projects.map((project) => ({ id: project.responsibleDepartment || '', label: project.responsibleDepartment || '' })),
        ...store.people.map((person) => ({ id: person.department || '', label: person.department || '' })),
      ]),
      contract: unique(store.projects.filter((project) => project.contractNumber.trim()).map((project) => ({ id: project.id, label: `${project.contractNumber} — ${project.title}` }))),
    };
  }, [store.projects, store.people]);

  const existsInStore = savedSheets.some((s) => s.id === sheet.id);

  const persistSheet = async (nextSheet: OrgBudgetTrackingSheet, silent = false) => {
    setSaving(true);
    setFeedback(null);
    try {
      const submission = trackingSheetToFormSubmission(nextSheet, store.settings.deviceId);
      const exists = store.formSubmissions.some((s) => s.id === submission.id);
      await store.saveFormSubmission(submission, !exists);
      setSheet(nextSheet);
      if (!silent) {
        setFeedback({ type: 'ok', text: 'فرم پیگیری بودجه و اجرا با موفقیت در سامانه ذخیره شد.' });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی فرم پیگیری بودجه.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    const savedScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    const nextRows = editingRow.isNew
      ? [...sheet.rows, editingRow.row]
      : sheet.rows.map((r) => (r.id === editingRow.row.id ? editingRow.row : r));
    const nextSheet: OrgBudgetTrackingSheet = {
      ...sheet,
      rows: nextRows,
      updatedAt: new Date().toISOString(),
    };
    setEditingRow(null);
    await persistSheet(nextSheet, true);
    setFeedback({ type: 'ok', text: 'ردیف در فرم پیگیری وضعیت بودجه ثبت و ذخیره شد.' });
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => window.scrollTo({ top: savedScrollY }));
    }
  };

  const handleImportSelectedProjects = async () => {
    const picked = store.projects.filter((p) => selectedImportProjectIds.includes(p.id));
    if (picked.length === 0) {
      setProjectPickerOpen(false);
      return;
    }
    const newRows: OrgBudgetTrackingRow[] = picked.map((p: Project) => ({
      ...createEmptyBudgetTrackingRow(),
      projectCode: p.code || '',
      delayedOrUnstartedTitle: p.title,
      department: p.responsibleDepartment || '',
    }));
    const nextSheet: OrgBudgetTrackingSheet = {
      ...sheet,
      rows: [...sheet.rows, ...newRows],
      updatedAt: new Date().toISOString(),
    };
    setSelectedImportProjectIds([]);
    setProjectPickerOpen(false);
    await persistSheet(nextSheet, true);
    setFeedback({
      type: 'ok',
      text: `${toPersianDigits(newRows.length)} پروژه انتخاب‌شده به ردیف‌های فرم اضافه شد (مبالغ و نسبت‌ها آماده ورود دستی هستند).`,
    });
  };

  const handleExportExcel = async () => {
    setFeedback(null);
    const outcome = await exportOrgBudgetTrackingExcel(
      sheet,
      `پیگیری-بودجه-و-اجرا-${sheet.fiscalYear || 'جدید'}`
    );
    if (outcome.ok) {
      setFeedback({
        type: 'ok',
        text:
          outcome.method === 'electron-disk' && outcome.savedPath
            ? `فایل اکسل کد پروژه‌های سال جاری ذخیره شد: ${outcome.savedPath}`
            : `فایل اکسل کد پروژه‌های سال جاری (${outcome.filename}) با موفقیت تولید و بارگیری شد.`,
      });
    } else if (!outcome.cancelled) {
      setFeedback({
        type: 'err',
        text: outcome.error || 'خروجی اکسل فرم پیگیری بودجه ناموفق بود.',
      });
    }
  };

  const handleExportWord = async () => {
    setFeedback(null);
    const payload = buildBudgetTrackingSheetExportPayload(
      sheet,
      DEFAULT_TRACKING_EXPORT_SELECTION,
      store.settings.letterhead
    );
    const outcome = await exportToWordDocx(
      payload,
      `پیگیری-بودجه-و-اجرا-${sheet.fiscalYear || 'جدید'}`
    );
    if (outcome.ok) {
      setFeedback({
        type: 'ok',
        text:
          outcome.method === 'electron-disk' && outcome.savedPath
            ? `فایل Word کد پروژه‌های سال جاری ذخیره شد: ${outcome.savedPath}`
            : `فایل Word کد پروژه‌های سال جاری (${outcome.filename}) با موفقیت تولید و بارگیری شد.`,
      });
    } else if (!outcome.cancelled) {
      setFeedback({
        type: 'err',
        text: outcome.error || 'خروجی Word فرم پیگیری بودجه ناموفق بود.',
      });
    }
  };

  const handleExportPdf = async () => {
    setFeedback(null);
    const outcome = await exportSelectiveTrackingPdf(sheet, DEFAULT_TRACKING_EXPORT_SELECTION);
    if (outcome.ok) {
      setFeedback({
        type: 'ok',
        text:
          outcome.method === 'electron-disk' && outcome.savedPath
            ? `فایل PDF کد پروژه‌های سال جاری ذخیره شد: ${outcome.savedPath}`
            : `فایل PDF کد پروژه‌های سال جاری (${outcome.filename}) با موفقیت تولید و بارگیری شد.`,
      });
    } else if (!outcome.cancelled) {
      setFeedback({
        type: 'err',
        text: outcome.error || 'خروجی PDF فرم پیگیری بودجه ناموفق بود.',
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Toolbar */}
      <div className="rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] p-4 shadow-[0_2px_8px_rgba(29,50,80,0.04)] space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#E5EBF2] px-3 text-xs font-semibold text-[#243B5A] hover:bg-[#D5E0EE] cursor-pointer whitespace-nowrap"
              >
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                <span>بازگشت به صفحه بودجه</span>
              </button>
            )}
            <h2 className="text-sm font-bold text-[#1D3250]">
              فهرست کد پروژه‌های سال جاری
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#2E524E] px-3.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span>چاپ و خروجی تفکیکی</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSheet(createEmptyBudgetTrackingSheet('۱۴۰۵'));
                setFeedback(null);
              }}
              title="پاک‌سازی جدول و شروع فرم جدید"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>فرم خالی جدید</span>
            </button>
          </div>
        </div>

        {/* Sheet Selector + Fiscal Year + Status */}
        <div className="grid grid-cols-1 gap-3 border-t border-[#EFECE4] pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] text-[#5B6573]">فرم‌های ذخیره‌شده</label>
            <select
              value={existsInStore ? sheet.id : '__draft__'}
              onChange={(e) => {
                const found = savedSheets.find((s) => s.id === e.target.value);
                if (found) setSheet(found);
              }}
              className="h-9 w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-2.5 text-xs text-[#263448]"
            >
              {!existsInStore && (
                <option value="__draft__">فرم خالی جدید (ذخیره‌نشده)</option>
              )}
              {savedSheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.sheetTitle} ({toPersianDigits(s.rows.length)} ردیف)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[#5B6573]">سال مالی فرم</label>
            <input
              type="text"
              value={sheet.fiscalYear}
              onChange={(e) =>
                setSheet((prev) => ({
                  ...prev,
                  fiscalYear: e.target.value,
                  sheetTitle: `فرم پیگیری وضعیت بودجه و اجرای پروژه‌ها (${e.target.value || 'جدید'})`,
                }))
              }
              placeholder="مثلاً ۱۴۰۵"
              className="h-9 w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-2.5 text-xs tabular-nums text-[#263448]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[#5B6573]">عنوان فرم</label>
            <input
              type="text"
              value={sheet.sheetTitle}
              onChange={(e) => setSheet((prev) => ({ ...prev, sheetTitle: e.target.value }))}
              className="h-9 w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-2.5 text-xs text-[#263448]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[#5B6573]">وضعیت فرم</label>
            <select
              value={sheet.status}
              onChange={(e) =>
                setSheet((prev) => ({
                  ...prev,
                  status: e.target.value as OrgBudgetTrackingSheet['status'],
                }))
              }
              className="h-9 w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-2.5 text-xs text-[#263448]"
            >
              <option value="پیش‌نویس">پیش‌نویس</option>
              <option value="تکمیل‌شده">تکمیل‌شده</option>
              <option value="تأییدشده">تأییدشده</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setEditingRow({ row: createEmptyBudgetTrackingRow(), isNew: true })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>افزودن کد بودجه جدید</span>
            </button>

            <button
              type="button"
              onClick={() => setBulkManagerOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#B38834] bg-[#FDF8EA] px-3.5 text-xs font-semibold text-[#785616] hover:bg-[#F7EBCB] cursor-pointer whitespace-nowrap"
            >
              <ListChecks className="h-3.5 w-3.5 shrink-0" />
              <span>ویرایش و مدیریت کلی ردیف‌ها</span>
            </button>

            {store.projects.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedImportProjectIds([]);
                  setProjectPickerOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                <span>درج از پروژه‌های ثبت‌شده</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {existsInStore && (
              <button
                type="button"
                onClick={() => setDeletingSheetOpen(true)}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E6C5C5] bg-[#FFFFFF] px-3 text-xs text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف فرم</span>
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistSheet(sheet)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2D6A4F] bg-[#2D6A4F] px-3.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#23543E] disabled:opacity-60 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'در حال ذخیره...' : 'ذخیره فرم در سامانه'}</span>
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'err' ? 'alert' : 'status'}
            className={`rounded-lg border px-3 py-2 text-xs ${
              feedback.type === 'err'
                ? 'border-[#D8B4B4] bg-[#FBF1F1] text-[#9E3B3B]'
                : 'border-[#C6D5C4] bg-[#E7ECE6] text-[#1E4D38]'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>


      {/* Live Visual Status Summary (KPI + Donut & Bar Charts) */}
      <BudgetTrackingStatusVisualizer
        sheet={sheet}
        onSelectRow={(rowId) => setViewingRowId(rowId)}
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] px-4 py-3">
          <h3 className="text-sm font-bold text-[#1D3250]">
            ردیف‌های پیگیری بودجه و اجرا ({toPersianDigits(sheet.rows.length)} کد)
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setEditingRow({ row: createEmptyBudgetTrackingRow(), isNew: true })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 text-xs font-medium text-[#FFFFFF] hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>افزودن کد بودجه جدید</span>
            </button>
            <button
              type="button"
              onClick={() => setBulkManagerOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#B38834] bg-[#FDF8EA] px-3 text-xs font-semibold text-[#785616] hover:bg-[#F7EBCB] cursor-pointer whitespace-nowrap"
            >
              <ListChecks className="h-3.5 w-3.5 shrink-0" />
              <span>ویرایش کلی / حذف گروهی</span>
            </button>
            <button
              type="button"
              onClick={() => setShowFullTable((value) => !value)}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <Table className="h-3.5 w-3.5" />
              {showFullTable ? 'نمایش کارت‌های مرتب‌شده' : 'نمایش کامل جدول اطلاعات'}
            </button>
          </div>
        </div>
        {showFullTable ? (
          <>
      {/* Exact 14-Column RTL Organizational Table */}
      <div className="overflow-x-auto rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] shadow-[0_2px_8px_rgba(29,50,80,0.04)]">
        <table className="min-w-[1400px] w-full text-right text-[11.5px] border-collapse">
          <thead>
            <tr className="bg-[#2E524E] text-[#FFFFFF]">
              <th className="border border-[#223E3B] px-2 py-2.5 text-center font-semibold w-20">
                عملیات
              </th>
              {ORG_BUDGET_TRACKING_COLUMNS.map((col) => (
                <th
                  key={col.key}
                  className="border border-[#223E3B] px-2 py-2.5 text-center font-semibold leading-5"
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.length === 0 ? (
              <tr>
                <td
                  colSpan={ORG_BUDGET_TRACKING_COLUMNS.length + 1}
                  className="border border-[#E2DDD0] px-6 py-10 text-center text-xs text-[#788290]"
                >
                  این فرم در حالت شروع خالی است. برای ثبت اولین کد بودجه روی دکمه «افزودن کد بودجه
                  جدید» یا «ویرایش و مدیریت کلی ردیف‌ها» کلیک کنید.
                </td>
              </tr>
            ) : (
              sheet.rows.map((row, idx) => (
                <tr
                  key={row.id}
                  className={idx % 2 === 1 ? 'bg-[#F9F8F4] hover:bg-[#F3EFE6]' : 'bg-[#FFFFFF] hover:bg-[#FAF8F3]'}
                >
                  <td className="border border-[#E2DDD0] px-1.5 py-2 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingRow({ row: { ...row }, isNew: false })}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FFFFFF] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        title="ویرایش ردیف"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingRow(row)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#9E3B3B] hover:text-[#9E3B3B] cursor-pointer"
                        title="حذف ردیف"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                  {ORG_BUDGET_TRACKING_COLUMNS.map((col) => (
                    <td
                      key={col.key}
                      className={`border border-[#E2DDD0] px-2 py-2 align-top ${
                        col.kind === 'text' || col.kind === 'status'
                          ? 'text-right'
                          : 'text-center tabular-nums'
                      }`}
                    >
                      {col.key === 'relatedEntityType' ? formatTrackingRelationType(row.relatedEntityType) : col.kind === 'money' ? formatTrackingMoney(String(row[col.key] ?? '')) : col.kind === 'progress' || col.kind === 'manual_ratio' ? formatTrackingPercent(String(row[col.key] ?? '')) : col.kind === 'number' ? toPersianDigits(String(row[col.key] ?? '')) : row[col.key] || ''}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>


          </>
        ) : sheet.rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#CFC8BA] bg-[#FFFFFF] px-6 py-10 text-center">
            <FileSpreadsheet className="mx-auto h-8 w-8 text-[#8A948F]" />
            <p className="mt-3 text-sm font-semibold text-[#243B5A]">هنوز پروژه‌ای برای پیگیری ثبت نشده است</p>
            <p className="mt-1 text-xs text-[#788290]">از دکمه «افزودن کد بودجه جدید» یا «ویرایش و مدیریت کلی ردیف‌ها» برای ثبت اولین کد پروژه استفاده کنید.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {sheet.rows.map((row, idx) => (
              <article
                key={row.id}
                className="overflow-hidden rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] shadow-[0_2px_8px_rgba(29,50,80,0.04)]"
              >
                <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEEAE1] bg-[#F7F5EF] px-4 py-3">
                  <div className="min-w-0">
                    <div className="text-[10px] font-medium text-[#788290]">
                      پروژه شماره {toPersianDigits(idx + 1)}
                    </div>
                    <h4 className="mt-1 text-sm font-bold text-[#1D3250]">
                      {row.delayedOrUnstartedTitle || 'عنوان پروژه ثبت نشده'}
                    </h4>
                    <p className="mt-1 text-[11px] text-[#66717E] tabular-nums">
                      کد: {row.projectCode || '—'} <span className="mx-1">·</span>{' '}
                      {row.department || 'معاونت ثبت نشده'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      onClick={() => setViewingRowId(row.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#2E524E] px-3 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5 shrink-0" />
                      <span>دیدن اطلاعات کامل کد پروژه</span>
                    </button>
                  </div>
                </header>
                <div className="space-y-3 p-3.5">
                  <section className="rounded-xl border border-[#E9E4D9] bg-[#FAF8F3] p-3">
                    <h5 className="mb-2 text-[11px] font-bold text-[#435B52]">مشخصات و دامنه پروژه</h5>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <div>
                        <div className="text-[10px] text-[#788290]">تعداد زیرپروژه</div>
                        <p className="mt-1 text-xs tabular-nums">
                          {toPersianDigits(row.subprojectCount || '') || '—'}
                        </p>
                      </div>
                      <div className="sm:col-span-2">
                        <div className="text-[10px] text-[#788290]">وضعیت</div>
                        <p className="mt-1 text-xs font-semibold text-[#243B5A]">
                          {row.status || 'ثبت نشده'}
                        </p>
                      </div>
                      {row.relatedEntityName && (
                        <div className="col-span-2 sm:col-span-3">
                          <div className="text-[10px] text-[#788290]">
                            {formatTrackingRelationType(row.relatedEntityType)} مرتبط
                          </div>
                          <p className="mt-1 text-xs">{row.relatedEntityName}</p>
                        </div>
                      )}
                    </div>
                  </section>
                  <section className="rounded-xl border border-[#E2E8E3] bg-[#F5F8F5] p-3">
                    <h5 className="mb-2 text-[11px] font-bold text-[#2E524E]">اعتبارات و تأمین اعتبار</h5>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div>
                        <div className="text-[10px] text-[#788290]">اعتبار ابلاغی</div>
                        <p className="mt-1 text-xs font-semibold tabular-nums">
                          {formatTrackingMoney(row.notifiedCredit) || '—'}
                        </p>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#788290]">اعتبار تخصیص‌یافته</div>
                        <p className="mt-1 text-xs font-semibold tabular-nums">
                          {formatTrackingMoney(row.allocatedCredit) || '—'}
                        </p>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#788290]">مبلغ تأمین اعتبار سال جاری</div>
                        <p className="mt-1 text-xs font-semibold tabular-nums">
                          {formatTrackingMoney(row.currentYearFundedAmount) || '—'}
                        </p>
                      </div>
                    </div>
                  </section>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Sheet Notes */}
      <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3.5">
        <label className="mb-1 block text-xs font-medium text-[#5B6573]">
          ملاحظات و توضیحات فرم پیگیری بودجه و اجرا
        </label>
        <textarea
          rows={2}
          value={sheet.notes}
          onChange={(e) => setSheet((prev) => ({ ...prev, notes: e.target.value }))}
          placeholder="یادداشت‌های مدیریتی درباره دلایل تأخیر یا وضعیت اعتبار پروژه‌ها..."
          className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-xs text-[#263448]"
        />
      </div>

      {/* Selective Print & Export Bar at the Bottom */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DFD8C8] bg-[#FAF8F3] p-4">
        <div className="space-y-0.5">
          <div className="text-xs font-bold text-[#1D3250]">چاپ و خروجی تفکیکی کد پروژه‌های سال جاری</div>
          <div className="text-[11px] text-[#5B6573]">
            امکان دریافت مستقیم فایل‌های PDF، Word و Excel یا انتخاب تفکیکی بخش‌ها و نمودارها برای چاپ و خروجی.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D4CEBF] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>بازگشت به صفحه بودجه</span>
            </button>
          )}
          <UnifiedReportExportMenu
            label="خروجی سریع"
            variant="secondary"
            size="sm"
            align="left"
            direction="up"
            menuTitle="دریافت مستقیم خروجی کامل"
            items={[
              {
                id: 'tracking-quick-pdf',
                label: 'خروجی PDF (.pdf)',
                description: 'نسخه کامل PDF شامل خلاصه، نمودارها و جدول ۱۶ ستونه',
                icon: <FileDown className="h-3.5 w-3.5" />,
                tone: 'primary',
                onClick: () => void handleExportPdf(),
              },
              {
                id: 'tracking-quick-word',
                label: 'خروجی Word (.docx)',
                description: 'سند راست‌چین قابل ویرایش فرم پیگیری بودجه',
                icon: <FileText className="h-3.5 w-3.5" />,
                tone: 'primary',
                onClick: () => void handleExportWord(),
              },
              {
                id: 'tracking-quick-excel',
                label: 'خروجی Excel (.xlsx)',
                description: 'جدول رسمی اکسل پیگیری بودجه و اجرا',
                icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
                tone: 'success',
                onClick: () => void handleExportExcel(),
              },
            ]}
          />
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#2E524E] bg-[#2E524E] px-4 text-xs font-medium text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>انتخاب بخش‌ها و خروجی (PDF / Word / Excel)</span>
          </button>
        </div>
      </div>

      {/* Structured 14-Field Row Editor Modal */}
      {editingRow && (
        <FloatingWindow
          title={
            editingRow.isNew
              ? 'افزودن ردیف جدید به فرم پیگیری بودجه و اجرا'
              : 'ویرایش ردیف فرم پیگیری بودجه و اجرا'
          }
          onClose={() => setEditingRow(null)}
          width={900}
        >
          <form onSubmit={handleSaveRow} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[#5B6573]">
                  ۱. کد پروژه (متنی با حفظ صفر ابتدایی و خط تیره)
                </label>
                <CodeTextField
                  value={editingRow.row.projectCode}
                  onChange={(v) =>
                    setEditingRow({ ...editingRow, row: { ...editingRow.row, projectCode: v } })
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-[#1D3250]">
                  ۲. عنوان پروژه‌های دارای تأخیر / شروع‌نشده از منابع عمومی
                </label>
                <input
                  type="text"
                  value={editingRow.row.delayedOrUnstartedTitle}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, delayedOrUnstartedTitle: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#243B5A]/50 bg-[#FFFFFF] px-2.5 py-1.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[#5B6573]">۳. معاونت</label>
                <input
                  type="text"
                  value={editingRow.row.department}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, department: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۴. تعداد زیرپروژه</label>
                <input
                  type="text"
                  value={toPersianDigits(editingRow.row.subprojectCount)}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, subprojectCount: e.target.value },
                    })
                  }
                  placeholder="خالی (ورود دستی)"
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۹. پیشرفت فیزیکی</label>
                <TrackingPercentInput max={100} value={editingRow.row.physicalProgress} onChange={(value) => setEditingRow({ ...editingRow, row: { ...editingRow.row, physicalProgress: value } })} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[#5B6573]">۵. اعتبار ابلاغی (میلیون ریال)</label>
                <FormattedMoneyStringInput
                  unitLabel="میلیون ریال"
                  storageUnit="ریال"
                  value={editingRow.row.notifiedCredit}
                  onChange={(v) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, notifiedCredit: v },
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">
                  ۶. اعتبار تخصیص‌یافته (میلیون ریال)
                </label>
                <FormattedMoneyStringInput
                  unitLabel="میلیون ریال"
                  storageUnit="ریال"
                  value={editingRow.row.allocatedCredit}
                  onChange={(v) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, allocatedCredit: v },
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">
                  ۷. مبلغ تأمین اعتبار سال جاری (میلیون ریال)
                </label>
                <FormattedMoneyStringInput
                  unitLabel="میلیون ریال"
                  storageUnit="ریال"
                  value={editingRow.row.currentYearFundedAmount}
                  onChange={(v) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, currentYearFundedAmount: v },
                    })
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[#5B6573]">۱۰. مبلغ صورت‌وضعیت (میلیون ریال)</label>
                <FormattedMoneyStringInput
                  unitLabel="میلیون ریال"
                  storageUnit="ریال"
                  value={editingRow.row.statementAmount}
                  onChange={(v) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, statementAmount: v },
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۱۲. هزینه قطعی (میلیون ریال)</label>
                <FormattedMoneyStringInput
                  unitLabel="میلیون ریال"
                  storageUnit="ریال"
                  value={editingRow.row.finalCost}
                  onChange={(v) =>
                    setEditingRow({ ...editingRow, row: { ...editingRow.row, finalCost: v } })
                  }
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-2">
              <div className="text-[11px] font-medium text-[#243B5A]">
                فیلدهای نسبت (۸، ۱۱، ۱۳) — ورود کاملاً دستی بدون محاسبه خودکار یا صفر اجباری
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">
                    ۸. نسبت تأمین اعتبار
                  </label>
                  <TrackingPercentInput value={editingRow.row.fundingRatio} onChange={(value) => setEditingRow({ ...editingRow, row: { ...editingRow.row, fundingRatio: value } })} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">
                    ۱۱. نسبت ثبت صورت‌وضعیت
                  </label>
                  <TrackingPercentInput value={editingRow.row.statementRegistrationRatio} onChange={(value) => setEditingRow({ ...editingRow, row: { ...editingRow.row, statementRegistrationRatio: value } })} />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">
                    ۱۳. نسبت ثبت هزینه
                  </label>
                  <TrackingPercentInput value={editingRow.row.costRegistrationRatio} onChange={(value) => setEditingRow({ ...editingRow, row: { ...editingRow.row, costRegistrationRatio: value } })} />
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[#5B6573]">۱۴. وضعیت</label>
              <select value={editingRow.row.status} onChange={(e) => setEditingRow({ ...editingRow, row: { ...editingRow.row, status: e.target.value } })} className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5">
                <option value="">انتخاب وضعیت</option>
                {editingRow.row.status && !ORG_BUDGET_TRACKING_STATUS_OPTIONS.includes(editingRow.row.status as typeof ORG_BUDGET_TRACKING_STATUS_OPTIONS[number]) && <option value={editingRow.row.status}>{editingRow.row.status} (وضعیت قبلی)</option>}
                {ORG_BUDGET_TRACKING_STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </div>
            <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-3">
              <div className="text-[11px] font-semibold text-[#243B5A]">ارتباط این کد پروژه با سایر پرونده‌ها (اختیاری)</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">نوع ارتباط</label>
                  <select value={editingRow.row.relatedEntityType} onChange={(e) => setEditingRow({ ...editingRow, row: { ...editingRow.row, relatedEntityType: e.target.value as OrgBudgetTrackingRelationType, relatedEntityId: '', relatedEntityName: '' } })} className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5">
                    <option value="">بدون ارتباط</option><option value="company">شرکت / مؤسسه</option><option value="person">شخص</option><option value="department">معاونت / واحد سازمانی</option><option value="contract">قرارداد</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">نام یا شناسه مرتبط</label>
                  <input type="text" list={relationshipListId} value={editingRow.row.relatedEntityName} onChange={(e) => {
                    const name = e.target.value;
                    const options = relationshipOptions[editingRow.row.relatedEntityType as keyof typeof relationshipOptions] ?? [];
                    const match = options.find((option) => option.label === name);
                    setEditingRow({ ...editingRow, row: { ...editingRow.row, relatedEntityName: name, relatedEntityId: match?.id ?? '' } });
                  }} placeholder={editingRow.row.relatedEntityType ? 'انتخاب از پیشنهادها یا ورود دستی' : 'ابتدا نوع ارتباط را انتخاب کنید'} disabled={!editingRow.row.relatedEntityType} className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 disabled:opacity-60" />
                  <datalist id={relationshipListId}>{(relationshipOptions[editingRow.row.relatedEntityType as keyof typeof relationshipOptions] ?? []).map((option) => <option key={`${option.id}-${option.label}`} value={option.label} />)}</datalist>
                </div>
              </div>
              <p className="text-[10px] leading-5 text-[#788290]">پیشنهادها از شرکت‌ها و کارفرمایان ثبت‌شده در پرونده پروژه‌ها، اشخاص، معاونت‌ها و قراردادهای موجود تهیه می‌شوند؛ امکان ورود دستی نام جدید نیز حفظ شده است.</p>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E2DDD0] pt-3">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="rounded-lg border border-[#CEC8BA] px-4 py-2 text-xs text-[#5B6573] cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="rounded-lg border border-[#2E524E] bg-[#2E524E] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer"
              >
                ثبت ردیف در فرم
              </button>
            </div>
          </form>
        </FloatingWindow>
      )}

      {/* Optional Project Import Picker */}
      {projectPickerOpen && (
        <FloatingWindow
          title="درج اختیاری از پروژه‌های ثبت‌شده"
          onClose={() => setProjectPickerOpen(false)}
          width={620}
        >
          <div className="space-y-3 text-xs">
            <p className="text-[#5B6573]">
              در صورت تمایل، پروژه‌های موردنظر را انتخاب کنید تا صرفاً کد پروژه، عنوان و معاونت به
              عنوان ردیف جدید وارد شود و مابقی ستون‌های مالی و نسبت‌ها خالی بماند:
            </p>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#ECE7DA] rounded-lg border border-[#E2DDD0]">
              {store.projects.map((p) => {
                const checked = selectedImportProjectIds.includes(p.id);
                return (
                  <label
                    key={p.id}
                    className="flex items-center gap-2.5 px-3 py-2 hover:bg-[#FAF8F3] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedImportProjectIds((prev) =>
                          e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                        )
                      }
                      className="h-4 w-4 accent-[#2E524E]"
                    />
                    <span className="font-mono text-[11px] text-[#243B5A]">{p.code}</span>
                    <span className="flex-1 font-medium text-[#263448]">{p.title}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProjectPickerOpen(false)}
                className="rounded-lg border border-[#CEC8BA] px-4 py-2 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => void handleImportSelectedProjects()}
                className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-4 py-2 font-medium text-[#FFFFFF] cursor-pointer"
              >
                درج موارد انتخاب‌شده ({toPersianDigits(selectedImportProjectIds.length)})
              </button>
            </div>
          </div>
        </FloatingWindow>
      )}

      {/* Full Project-Code Detail Modal with Dedicated Single-Code Print / PDF / Edit / Delete */}
      {viewingRowEntry && (
        <BudgetTrackingRowDetailModal
          sheet={sheet}
          row={viewingRowEntry.row}
          rowIndex={viewingRowEntry.index}
          onClose={() => setViewingRowId(null)}
          onEdit={(r) => setEditingRow({ row: { ...r }, isNew: false })}
          onDelete={(r) => setDeletingRow(r)}
          onFeedback={setFeedback}
        />
      )}

      {/* Holistic Bulk Manager Modal (Add / Delete / Inline Edit / Reorder / Cross-Year Import) */}
      {bulkManagerOpen && (
        <BudgetBulkManagerModal
          mode="tracking"
          sheet={sheet}
          counterpartSheets={counterpartProposalSheets}
          onClose={() => setBulkManagerOpen(false)}
          onSaveRows={async (nextRows) => {
            const nextSheet: OrgBudgetTrackingSheet = {
              ...sheet,
              rows: nextRows,
              updatedAt: new Date().toISOString(),
            };
            setBulkManagerOpen(false);
            await persistSheet(nextSheet, true);
            setFeedback({
              type: 'ok',
              text: `تغییرات کلی کدهای بودجه سال جاری (${toPersianDigits(nextRows.length)} ردیف) با موفقیت ذخیره شد.`,
            });
          }}
          onOpenDetailedRowEditor={(targetRow, currentDraftRows) => {
            const nextSheet: OrgBudgetTrackingSheet = {
              ...sheet,
              rows: currentDraftRows,
              updatedAt: new Date().toISOString(),
            };
            setBulkManagerOpen(false);
            void persistSheet(nextSheet, true);
            setEditingRow({ row: { ...targetRow }, isNew: false });
          }}
        />
      )}

      {/* Selective Print & Export Section Picker Modal */}
      {exportModalOpen && (
        <TrackingExportSelectorModal
          sheet={sheet}
          onClose={() => setExportModalOpen(false)}
          onExportExcel={handleExportExcel}
          onFeedback={setFeedback}
        />
      )}

      <ConfirmDialog
        open={Boolean(deletingRow)}
        title="حذف ردیف پیگیری بودجه"
        message={`آیا از حذف ردیف «${deletingRow?.delayedOrUnstartedTitle || deletingRow?.projectCode || 'خالی'}» اطمینان دارید؟`}
        confirmLabel="حذف ردیف"
        danger
        onCancel={() => setDeletingRow(null)}
        onConfirm={async () => {
          if (deletingRow) {
            const nextSheet: OrgBudgetTrackingSheet = {
              ...sheet,
              rows: sheet.rows.filter((r) => r.id !== deletingRow.id),
              updatedAt: new Date().toISOString(),
            };
            setDeletingRow(null);
            await persistSheet(nextSheet, true);
          }
        }}
      />

      <ConfirmDialog
        open={deletingSheetOpen}
        title="حذف فرم پیگیری بودجه"
        message={`آیا از حذف فرم «${sheet.sheetTitle}» از سامانه اطمینان دارید؟`}
        confirmLabel="حذف فرم"
        danger
        requireAcknowledge
        onCancel={() => setDeletingSheetOpen(false)}
        onConfirm={async () => {
          const targetSub = store.formSubmissions.find((s) => s.id === sheet.id);
          if (targetSub) {
            await runWithConfirmBypass(() => store.deleteFormSubmission(targetSub));
          }
          setDeletingSheetOpen(false);
          setSheet(createEmptyBudgetTrackingSheet('۱۴۰۵'));
        }}
      />
    </div>
  );
};
