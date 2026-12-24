import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  ClipboardList,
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
import {
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  sanitizeNumericInputString,
  toPersianDigits,
} from '../../utils/format';
import {
  exportSelectiveProposalExcel,
  exportSelectiveProposalWord,
} from '../../utils/orgBudgetProposalMultiFormatExporter';
import {
  DEFAULT_PROPOSAL_EXPORT_SELECTION,
  exportSelectiveProposalPdf,
} from '../../utils/orgBudgetProposalReportExporter';
import {
  createEmptyBudgetProposalRow,
  createEmptyBudgetProposalSheet,
  formSubmissionToProposalSheet,
  formSubmissionToTrackingSheet,
  ORG_BUDGET_PROPOSAL_COLUMNS,
  ORG_BUDGET_PROPOSAL_TEMPLATE_ID,
  ORG_BUDGET_TRACKING_TEMPLATE_ID,
  OrgBudgetProposalRow,
  OrgBudgetProposalSheet,
  proposalSheetToFormSubmission,
  summarizeCostAnalysis,
  summarizeOperationalPlan,
} from '../../utils/orgBudgetForms';
import { UnifiedReportExportMenu } from '../common/UnifiedReportExportMenu';
import { CodeTextField, FormattedMoneyStringInput } from '../forms/orgFormFieldControls';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import { runWithConfirmBypass } from '../../utils/globalConfirm';
import { FloatingWindow } from '../layout/FloatingWindow';
import { BudgetBulkManagerModal } from './BudgetBulkManagerModal';
import {
  BudgetProposalRowDetailModal,
  ProposalRowDetailTab,
} from './BudgetProposalRowDetailModal';
import { BudgetProposalStatusVisualizer } from './BudgetProposalStatusVisualizer';
import { ProposalExportSelectorModal } from './ProposalExportSelectorModal';

interface OrgBudgetProposalFormViewProps {
  store: AppStore;
  onBack?: () => void;
  initialSheetId?: string;
  initialAction?: 'add-row' | 'bulk-edit' | null;
  onClearInitialAction?: () => void;
}

export const OrgBudgetProposalFormView: React.FC<OrgBudgetProposalFormViewProps> = ({
  store,
  onBack,
  initialSheetId,
  initialAction,
  onClearInitialAction,
}) => {
  const savedSheets = useMemo(
    () =>
      store.formSubmissions
        .filter((s) => s.templateId === ORG_BUDGET_PROPOSAL_TEMPLATE_ID)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
        .map(formSubmissionToProposalSheet),
    [store.formSubmissions]
  );

  const counterpartTrackingSheets = useMemo(
    () =>
      store.formSubmissions
        .filter((s) => s.templateId === ORG_BUDGET_TRACKING_TEMPLATE_ID)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
        .map(formSubmissionToTrackingSheet),
    [store.formSubmissions]
  );

  const [sheet, setSheet] = useState<OrgBudgetProposalSheet>(() => {
    if (initialSheetId) {
      const matched = savedSheets.find((s) => s.id === initialSheetId);
      if (matched) return matched;
    }
    return savedSheets[0] ? savedSheets[0] : createEmptyBudgetProposalSheet('۱۴۰۶');
  });

  useEffect(() => {
    if (!initialSheetId) return;
    const matched = savedSheets.find((s) => s.id === initialSheetId);
    if (matched) {
      setSheet(matched);
    }
  }, [initialSheetId, savedSheets]);
  const [editingRow, setEditingRow] = useState<{
    row: OrgBudgetProposalRow;
    isNew: boolean;
  } | null>(null);
  const [viewingRowTarget, setViewingRowTarget] = useState<{
    id: string;
    tab: ProposalRowDetailTab;
  } | null>(null);
  const [deletingRow, setDeletingRow] = useState<OrgBudgetProposalRow | null>(null);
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
      setEditingRow({ row: createEmptyBudgetProposalRow(), isNew: true });
    } else if (initialAction === 'bulk-edit') {
      setBulkManagerOpen(true);
    }
    onClearInitialAction?.();
  }, [initialAction, onClearInitialAction]);

  const viewingRowEntry = useMemo(() => {
    if (!viewingRowTarget) return null;
    const idx = sheet.rows.findIndex((r) => r.id === viewingRowTarget.id);
    if (idx < 0) return null;
    return { row: sheet.rows[idx], index: idx, tab: viewingRowTarget.tab };
  }, [sheet.rows, viewingRowTarget]);

  const existsInStore = savedSheets.some((s) => s.id === sheet.id);

  const persistSheet = async (nextSheet: OrgBudgetProposalSheet, silent = false) => {
    setSaving(true);
    setFeedback(null);
    try {
      const submission = proposalSheetToFormSubmission(nextSheet, store.settings.deviceId);
      const exists = store.formSubmissions.some((s) => s.id === submission.id);
      await store.saveFormSubmission(submission, !exists);
      setSheet(nextSheet);
      if (!silent) {
        setFeedback({ type: 'ok', text: 'فرم بودجه پیشنهادی با موفقیت در سامانه ذخیره شد.' });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی فرم بودجه پیشنهادی.',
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
    const nextSheet: OrgBudgetProposalSheet = {
      ...sheet,
      rows: nextRows,
      updatedAt: new Date().toISOString(),
    };
    setEditingRow(null);
    await persistSheet(nextSheet, true);
    setFeedback({ type: 'ok', text: 'ردیف در فرم بودجه پیشنهادی ثبت و ذخیره شد.' });
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => window.scrollTo({ top: savedScrollY }));
    }
  };

  const handleUpdateRowInPlace = async (
    updatedRow: OrgBudgetProposalRow,
    successMessage?: string
  ) => {
    const nextRows = sheet.rows.map((r) => (r.id === updatedRow.id ? updatedRow : r));
    const nextSheet: OrgBudgetProposalSheet = {
      ...sheet,
      rows: nextRows,
      updatedAt: new Date().toISOString(),
    };
    await persistSheet(nextSheet, true);
    if (successMessage) {
      setFeedback({ type: 'ok', text: successMessage });
    }
  };

  const handleImportSelectedProjects = async () => {
    const picked = store.projects.filter((p) => selectedImportProjectIds.includes(p.id));
    if (picked.length === 0) {
      setProjectPickerOpen(false);
      return;
    }
    const newRows: OrgBudgetProposalRow[] = picked.map((p: Project) => ({
      ...createEmptyBudgetProposalRow(),
      prevProjectTitle: p.title,
      prevDescription: p.serviceScope || p.description || '',
      department: p.responsibleDepartment || '',
      proposedTitle: p.title,
      prevCode: p.code || '',
    }));
    const nextSheet: OrgBudgetProposalSheet = {
      ...sheet,
      rows: [...sheet.rows, ...newRows],
      updatedAt: new Date().toISOString(),
    };
    setSelectedImportProjectIds([]);
    setProjectPickerOpen(false);
    await persistSheet(nextSheet, true);
    setFeedback({
      type: 'ok',
      text: `${toPersianDigits(newRows.length)} پروژه انتخاب‌شده به ردیف‌های فرم اضافه شد (سایر فیلدها آماده ورود دستی هستند).`,
    });
  };

  const buildFullProposalSelection = () => ({
    ...DEFAULT_PROPOSAL_EXPORT_SELECTION,
    includeSummaryKpis: true,
    includeDonutChart: true,
    includeCodeBreakdown: true,
    includeBarChart: true,
    includeProposalTable: true,
    includeOperationalPlans: sheet.rows.some((r) => summarizeOperationalPlan(r.operationalPlan).hasContent),
    includeCostAnalyses: sheet.rows.some((r) =>
      summarizeCostAnalysis(r.costAnalysis, r.estimatedBudgetMillionRial).hasContent
    ),
  });

  const handleExportExcel = async () => {
    setFeedback(null);
    const outcome = await exportSelectiveProposalExcel(sheet, buildFullProposalSelection());
    if (outcome.ok) {
      setFeedback({
        type: 'ok',
        text:
          outcome.method === 'electron-disk' && outcome.savedPath
            ? `فایل اکسل کامل فرم بودجه پیشنهادی (شامل نمودارها و جدول رسمی) ذخیره شد: ${outcome.savedPath}`
            : `فایل اکسل کامل فرم بودجه پیشنهادی (${outcome.filename}) شامل نمودار دوناتی، میله‌ای و جدول رسمی بارگیری شد.`,
      });
    } else if (!outcome.cancelled) {
      setFeedback({
        type: 'err',
        text: outcome.error || 'خروجی اکسل فرم بودجه پیشنهادی ناموفق بود.',
      });
    }
  };

  const handleExportWord = async () => {
    setFeedback(null);
    const outcome = await exportSelectiveProposalWord(sheet, buildFullProposalSelection());
    if (outcome.ok) {
      setFeedback({
        type: 'ok',
        text:
          outcome.method === 'electron-disk' && outcome.savedPath
            ? `فایل Word کامل فرم بودجه پیشنهادی ذخیره شد: ${outcome.savedPath}`
            : `فایل Word کامل فرم بودجه پیشنهادی (${outcome.filename}) با موفقیت تولید و بارگیری شد.`,
      });
    } else if (!outcome.cancelled) {
      setFeedback({
        type: 'err',
        text: outcome.error || 'خروجی Word فرم بودجه پیشنهادی ناموفق بود.',
      });
    }
  };

  const handleExportPdf = async () => {
    setFeedback(null);
    const outcome = await exportSelectiveProposalPdf(sheet, buildFullProposalSelection());
    if (outcome.ok) {
      setFeedback({
        type: 'ok',
        text:
          outcome.method === 'electron-disk' && outcome.savedPath
            ? `فایل PDF کامل فرم بودجه پیشنهادی ذخیره شد: ${outcome.savedPath}`
            : `فایل PDF کامل فرم بودجه پیشنهادی (${outcome.filename}) با موفقیت تولید و بارگیری شد.`,
      });
    } else if (!outcome.cancelled) {
      setFeedback({
        type: 'err',
        text: outcome.error || 'خروجی PDF فرم بودجه پیشنهادی ناموفق بود.',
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
              فهرست کد پروژه‌ها — فرم بودجه پیشنهادی سالانه
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span>چاپ و خروجی تفکیکی</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSheet(createEmptyBudgetProposalSheet('۱۴۰۶'));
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

        {/* Sheet Selector + Fiscal Year + Action Row */}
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
                  sheetTitle: `فرم بودجه پیشنهادی سالانه (${e.target.value || 'جدید'})`,
                }))
              }
              placeholder="مثلاً ۱۴۰۶"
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
                  status: e.target.value as OrgBudgetProposalSheet['status'],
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
                setEditingRow({ row: createEmptyBudgetProposalRow(), isNew: true })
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

      {/* Live Visual Budget Status by Budget Code (Donut & RTL Bar) */}
      <BudgetProposalStatusVisualizer
        sheet={sheet}
        onEditRow={(rowId) => {
          const target = sheet.rows.find((r) => r.id === rowId);
          if (target) setEditingRow({ row: { ...target }, isNew: false });
        }}
        onAddFirstRow={() =>
          setEditingRow({ row: createEmptyBudgetProposalRow(), isNew: true })
        }
        addFirstRowLabel="ثبت اولین ردیف بودجه"
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] px-4 py-3">
          <h3 className="text-sm font-bold text-[#1D3250]">
            ردیف‌های بودجه پیشنهادی ({toPersianDigits(sheet.rows.length)} کد)
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setEditingRow({ row: createEmptyBudgetProposalRow(), isNew: true })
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
              {showFullTable ? 'نمایش کارت‌های مرتب‌شده' : 'نمایش جدول'}
            </button>
          </div>
        </div>
        {showFullTable ? (
          <>
      {/* Exact 20-Column RTL Organizational Table */}
      <div className="overflow-x-auto rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] shadow-[0_2px_8px_rgba(29,50,80,0.04)]">
        <table className="min-w-[1650px] w-full text-right text-[11.5px] border-collapse">
          <thead>
            <tr className="bg-[#2E524E] text-[#FFFFFF]">
              <th className="border border-[#223E3B] px-2 py-2.5 text-center font-semibold w-20">
                عملیات
              </th>
              {ORG_BUDGET_PROPOSAL_COLUMNS.map((col) => (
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
                  colSpan={ORG_BUDGET_PROPOSAL_COLUMNS.length + 1}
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
                        onClick={() => setViewingRowTarget({ id: row.id, tab: 'base' })}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        title="دیدن پرونده کامل، برنامه عملیاتی، آنالیز هزینه‌ای و چاپ"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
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
                  {ORG_BUDGET_PROPOSAL_COLUMNS.map((col) => {
                    const val = row[col.key];
                    if (typeof val === 'boolean') {
                      return (
                        <td
                          key={col.key}
                          className="border border-[#E2DDD0] px-2 py-2 text-center font-bold text-[#1D3250]"
                        >
                          {val ? '✓' : ''}
                        </td>
                      );
                    }
                    if (col.key === 'estimatedBudgetMillionRial') {
                      const cleanVal = sanitizeNumericInputString(String(val ?? ''), {
                        allowDecimal: true,
                      });
                      const numVal = cleanVal ? Number(cleanVal) : NaN;
                      const formattedVal = cleanVal
                        ? formatGroupedNumericString(cleanVal)
                        : String(val ?? '');
                      const tomanWords =
                        Number.isFinite(numVal) && numVal !== 0
                          ? formatCurrencyWordsHelper(numVal, 'میلیون ریال')
                          : '';
                      return (
                        <td
                          key={col.key}
                          className="border border-[#E2DDD0] px-2 py-2 align-top text-center tabular-nums"
                          title={tomanWords || undefined}
                        >
                          <div className="font-semibold text-[#1D3250]">{formattedVal}</div>
                          {tomanWords && (
                            <div className="mt-0.5 text-[10px] leading-4 text-[#2D6A4F]">
                              {tomanWords}
                            </div>
                          )}
                        </td>
                      );
                    }
                    return (
                      <td
                        key={col.key}
                        className={`border border-[#E2DDD0] px-2 py-2 align-top ${
                          col.kind === 'code' || col.kind === 'money' || col.kind === 'number'
                            ? 'text-center tabular-nums'
                            : 'text-right'
                        }`}
                      >
                        {val || ''}
                      </td>
                    );
                  })}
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
            <p className="mt-3 text-sm font-semibold text-[#243B5A]">هنوز ردیفی ثبت نشده است</p>
            <p className="mt-1 text-xs text-[#788290]">از دکمه «افزودن کد بودجه جدید» یا «ویرایش و مدیریت کلی ردیف‌ها» برای ثبت اولین پیشنهاد استفاده کنید.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
            {sheet.rows.map((row, idx) => {
              const opSummary = summarizeOperationalPlan(row.operationalPlan);
              const costSummary = summarizeCostAnalysis(
                row.costAnalysis,
                row.estimatedBudgetMillionRial
              );
              const costTotalFormatted =
                costSummary.totalMillionRial > 0
                  ? `${formatGroupedNumericString(
                      formatCleanNumericString(costSummary.totalMillionRial, 2) || '0'
                    )} میلیون ریال`
                  : '';

              return (
                <article
                  key={row.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF]"
                >
                  <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEEAE1] bg-[#F7F5EF] px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] font-medium text-[#788290] tabular-nums">
                        <span>ردیف {toPersianDigits(String(idx + 1))}</span>
                        {row.prevCode.trim() && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#243B5A]">
                              کد {toPersianDigits(row.prevCode.trim())}
                            </span>
                          </>
                        )}
                      </div>
                      <h4 className="mt-1 text-sm font-bold text-[#1D3250]">
                        {row.proposedTitle || 'عنوان پیشنهادی ثبت نشده'}
                      </h4>
                      <p className="mt-0.5 text-[11px] text-[#66717E]">
                        {row.department || 'معاونت/اداره متولی ثبت نشده'}
                      </p>
                    </div>
                    <div className="shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewingRowTarget({ id: row.id, tab: 'base' })}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#243B5A] transition-colors hover:bg-[#243B5A] hover:text-[#FFFFFF] cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5 shrink-0" />
                        <span>دیدن اطلاعات کامل کد پروژه</span>
                      </button>
                    </div>
                  </header>

                  {/* Top two panels on the summary card; operational plan, cost analysis & print open directly in dossier */}
                  <div className="flex-1 space-y-3 p-3.5">
                    <section className="rounded-xl border border-[#E9E4D9] bg-[#FAF8F3] p-3">
                      <h5 className="mb-2 text-[11px] font-bold text-[#435B52]">سوابق سال قبل</h5>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <div className="text-[10px] text-[#788290]">پروژه/اقدام سال قبل</div>
                          <p className="mt-1 text-xs text-[#263448]">{row.prevProjectTitle || '—'}</p>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#788290]">کد سال قبل</div>
                          <p className="mt-1 text-xs tabular-nums text-[#263448]">
                            {row.prevCode.trim() ? toPersianDigits(row.prevCode.trim()) : '—'}
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <div className="text-[10px] text-[#788290]">شرح سال قبل</div>
                          <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-[#263448]">
                            {row.prevDescription || '—'}
                          </p>
                        </div>
                      </div>
                    </section>

                    <section className="rounded-xl border border-[#E2E8E3] bg-[#F5F8F5] p-3">
                      <h5 className="mb-2 text-[11px] font-bold text-[#2E524E]">
                        پیشنهاد سال جدید و اولویت‌ها
                      </h5>
                      <div className="text-[10px] text-[#788290]">شرح جزئیات سال جدید</div>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-[#263448]">
                        {row.proposedDetails || '—'}
                      </p>
                      <div className="mt-3 grid grid-cols-3 divide-x divide-x-reverse divide-[#E2E8E3] rounded-lg border border-[#E2E8E3] bg-[#FFFFFF]">
                        <div className="p-2 text-center">
                          <div className="text-[10px] text-[#788290]">اولویت ۱</div>
                          <div className="mt-1 text-xs font-semibold tabular-nums text-[#263448]">
                            {row.priority1 ? toPersianDigits(row.priority1) : '—'}
                          </div>
                        </div>
                        <div className="p-2 text-center">
                          <div className="text-[10px] text-[#788290]">اولویت ۲</div>
                          <div className="mt-1 text-xs font-semibold tabular-nums text-[#263448]">
                            {row.priority2 ? toPersianDigits(row.priority2) : '—'}
                          </div>
                        </div>
                        <div className="p-2 text-center">
                          <div className="text-[10px] text-[#788290]">اولویت ۳</div>
                          <div className="mt-1 text-xs font-semibold tabular-nums text-[#263448]">
                            {row.priority3 ? toPersianDigits(row.priority3) : '—'}
                          </div>
                        </div>
                      </div>
                    </section>
                  </div>

                  {/* Operational Plan & Cost Analysis Dossier Footer */}
                  <footer className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#EEEAE1] bg-[#FAF8F3] px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5B6573] tabular-nums">
                      <span>
                        برنامه عملیاتی:{' '}
                        <strong className={opSummary.hasContent ? 'text-[#2E524E]' : 'font-medium text-[#788290]'}>
                          {opSummary.stepCount > 0
                            ? `${toPersianDigits(opSummary.stepCount)} گام (${toPersianDigits(opSummary.totalWeight)}٪)`
                            : opSummary.hasContent
                              ? 'ثبت‌شده'
                              : 'ثبت‌نشده'}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        آنالیز هزینه‌ای:{' '}
                        <strong className={costSummary.hasContent ? 'text-[#785616]' : 'font-medium text-[#788290]'}>
                          {costSummary.itemCount > 0
                            ? `${toPersianDigits(costSummary.itemCount)} قلم${costTotalFormatted ? ` (${costTotalFormatted})` : ''}`
                            : costSummary.historicalCount > 0
                              ? `${toPersianDigits(costSummary.historicalCount)} سال سابقه`
                              : costSummary.hasContent
                                ? 'ثبت‌شده'
                                : 'ثبت‌نشده'}
                        </strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewingRowTarget({ id: row.id, tab: 'operational' })}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2E524E]/45 bg-[#FFFFFF] px-2.5 text-[11px] font-semibold text-[#2E524E] transition-colors hover:bg-[#2E524E] hover:text-[#FFFFFF] cursor-pointer whitespace-nowrap"
                      >
                        <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                        <span>برنامه عملیاتی</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setViewingRowTarget({ id: row.id, tab: 'cost' })}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#B38834]/60 bg-[#FFFFFF] px-2.5 text-[11px] font-semibold text-[#785616] transition-colors hover:bg-[#785616] hover:text-[#FFFFFF] cursor-pointer whitespace-nowrap"
                      >
                        <Calculator className="h-3.5 w-3.5 shrink-0" />
                        <span>آنالیز هزینه‌ای و تاریخی</span>
                      </button>
                    </div>
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Sheet Notes */}
      <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-3.5">
        <label className="mb-1 block text-xs font-medium text-[#5B6573]">
          ملاحظات و توضیحات تکمیلی فرم بودجه پیشنهادی
        </label>
        <textarea
          rows={2}
          value={sheet.notes}
          onChange={(e) => setSheet((prev) => ({ ...prev, notes: e.target.value }))}
          placeholder="در صورت نیاز یادداشت‌های مدیریتی یا مبنای پیشنهادها را ثبت کنید..."
          className="w-full rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-xs text-[#263448]"
        />
      </div>

      {/* Selective Print & Export Bar at the Bottom */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] px-4 py-3">
        <div>
          <div className="text-xs font-bold text-[#1D3250]">چاپ و دریافت خروجی تفکیکی فرم</div>
          <div className="mt-0.5 text-[11px] text-[#5B6573]">
            امکان انتخاب مجزای خلاصه آماری، نمودار دوناتی، نمودار میله‌ای، وضعیت به تفکیک هر ردیف و
            جدول رسمی ۲۰ ستونه در قالب‌های PDF، Word و Excel
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <UnifiedReportExportMenu
            label="خروجی سریع"
            variant="secondary"
            size="sm"
            align="left"
            direction="up"
            menuTitle="دریافت مستقیم خروجی کامل"
            items={[
              {
                id: 'proposal-quick-pdf',
                label: 'خروجی PDF (.pdf)',
                description: 'فایل رسمی PDF شامل نمودارها و جدول ۲۰ ستونه',
                icon: <FileDown className="h-3.5 w-3.5" />,
                tone: 'primary',
                onClick: () => void handleExportPdf(),
              },
              {
                id: 'proposal-quick-word',
                label: 'خروجی Word (.docx)',
                description: 'سند راست‌چین قابل ویرایش بودجه پیشنهادی',
                icon: <FileText className="h-3.5 w-3.5" />,
                tone: 'primary',
                onClick: () => void handleExportWord(),
              },
              {
                id: 'proposal-quick-excel',
                label: 'خروجی Excel (.xlsx)',
                description: 'فایل اکسل کامل شامل نمودارها و جدول رسمی',
                icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
                tone: 'success',
                onClick: () => void handleExportExcel(),
              },
            ]}
          />

          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#243B5A] bg-[#243B5A] px-4 text-xs font-semibold text-[#FAF8F3] transition-colors hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-4 w-4 shrink-0" />
            <span>انتخاب بخش‌ها برای چاپ و خروجی (PDF / Word / Excel)</span>
          </button>
        </div>
      </div>

      {/* Structured 20-Field Row Editor Modal */}
      {editingRow && (
        <FloatingWindow
          title={
            editingRow.isNew
              ? 'افزودن ردیف جدید به فرم بودجه پیشنهادی'
              : 'ویرایش ردیف فرم بودجه پیشنهادی'
          }
          onClose={() => setEditingRow(null)}
          width={920}
        >
          <form onSubmit={handleSaveRow} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[#5B6573]">
                  ۱. پروژه/اقدام سال قبل (جهت اطلاع)
                </label>
                <input
                  type="text"
                  value={editingRow.row.prevProjectTitle}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, prevProjectTitle: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۳. معاونت/اداره متولی</label>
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
            </div>

            <div>
              <label className="mb-1 block text-[#5B6573]">۲. شرح سال قبل (جهت اطلاع)</label>
              <textarea
                rows={2}
                value={editingRow.row.prevDescription}
                onChange={(e) =>
                  setEditingRow({
                    ...editingRow,
                    row: { ...editingRow.row, prevDescription: e.target.value },
                  })
                }
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-[#1D3250]">
                  ۴. عنوان پیشنهادی پروژه/اقدام سال جدید
                </label>
                <input
                  type="text"
                  value={editingRow.row.proposedTitle}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, proposedTitle: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#243B5A]/50 bg-[#FFFFFF] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">
                  ۱۸. کد سال قبل (ذخیره دقیق متنی با حفظ صفر ابتدایی و خط تیره)
                </label>
                <CodeTextField
                  value={editingRow.row.prevCode}
                  onChange={(v) =>
                    setEditingRow({ ...editingRow, row: { ...editingRow.row, prevCode: v } })
                  }
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[#5B6573]">۵. شرح جزئیات سال جدید</label>
              <textarea
                rows={2}
                value={editingRow.row.proposedDetails}
                onChange={(e) =>
                  setEditingRow({
                    ...editingRow,
                    row: { ...editingRow.row, proposedDetails: e.target.value },
                  })
                }
                className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-[#5B6573]">۶. اولویت ۱</label>
                <input
                  type="text"
                  value={editingRow.row.priority1}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, priority1: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-center tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۷. اولویت ۲</label>
                <input
                  type="text"
                  value={editingRow.row.priority2}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, priority2: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-center tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۸. اولویت ۳</label>
                <input
                  type="text"
                  value={editingRow.row.priority3}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, priority3: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-center tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[#5B6573]">۹. واحد سنجش سال قبل</label>
                <input
                  type="text"
                  value={editingRow.row.prevUnit}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, prevUnit: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۱۰. مقدار/حجم سال قبل</label>
                <input
                  type="text"
                  value={editingRow.row.prevVolume}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, prevVolume: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۱۱. واحد سنجش سال جدید</label>
                <input
                  type="text"
                  value={editingRow.row.newUnit}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, newUnit: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#5B6573]">۱۲. مقدار/حجم سال جدید</label>
                <input
                  type="text"
                  value={editingRow.row.newVolume}
                  onChange={(e) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, newVolume: e.target.value },
                    })
                  }
                  className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 tabular-nums"
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3 space-y-2">
              <div className="text-[11px] font-medium text-[#243B5A]">
                سهم‌های فصلی (۱۳ تا ۱۶) — ورود آزاد دستی بدون فرض واحد یا تقسیم خودکار
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">۱۳. سهم بهار</label>
                  <input
                    type="text"
                    value={editingRow.row.springShare}
                    onChange={(e) =>
                      setEditingRow({
                        ...editingRow,
                        row: { ...editingRow.row, springShare: e.target.value },
                      })
                    }
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">۱۴. سهم تابستان</label>
                  <input
                    type="text"
                    value={editingRow.row.summerShare}
                    onChange={(e) =>
                      setEditingRow({
                        ...editingRow,
                        row: { ...editingRow.row, summerShare: e.target.value },
                      })
                    }
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">۱۵. سهم پاییز</label>
                  <input
                    type="text"
                    value={editingRow.row.autumnShare}
                    onChange={(e) =>
                      setEditingRow({
                        ...editingRow,
                        row: { ...editingRow.row, autumnShare: e.target.value },
                      })
                    }
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#5B6573]">۱۶. سهم زمستان</label>
                  <input
                    type="text"
                    value={editingRow.row.winterShare}
                    onChange={(e) =>
                      setEditingRow({
                        ...editingRow,
                        row: { ...editingRow.row, winterShare: e.target.value },
                      })
                    }
                    className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-start">
              <div className="sm:col-span-6">
                <label className="mb-1 block font-semibold text-[#1D3250]">
                  ۱۷. برآورد بودجه سال جدید (ثبت نهایی به میلیون ریال)
                </label>
                <FormattedMoneyStringInput
                  value={editingRow.row.estimatedBudgetMillionRial}
                  onChange={(v) =>
                    setEditingRow({
                      ...editingRow,
                      row: { ...editingRow.row, estimatedBudgetMillionRial: v },
                    })
                  }
                  unitLabel="میلیون ریال"
                  storageUnit="میلیون ریال"
                />
              </div>

              <div className="sm:col-span-3 sm:pt-7">
                <label className="flex h-9 items-center gap-2 rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingRow.row.continuous}
                    onChange={(e) =>
                      setEditingRow({
                        ...editingRow,
                        row: { ...editingRow.row, continuous: e.target.checked },
                      })
                    }
                    className="h-4 w-4 accent-[#2E524E]"
                  />
                  <span>۱۹. مستمر</span>
                </label>
              </div>

              <div className="sm:col-span-3 sm:pt-7">
                <label className="flex h-9 items-center gap-2 rounded border border-[#CEC8BA] bg-[#FAF8F3] px-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingRow.row.nonContinuous}
                    onChange={(e) =>
                      setEditingRow({
                        ...editingRow,
                        row: { ...editingRow.row, nonContinuous: e.target.checked },
                      })
                    }
                    className="h-4 w-4 accent-[#2E524E]"
                  />
                  <span>۲۰. غیرمستمر</span>
                </label>
              </div>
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
              در صورت تمایل، پروژه‌های موردنظر را انتخاب کنید تا فقط کد، عنوان و معاونت آن‌ها به
              عنوان ردیف جدید وارد شود و مابقی ستون‌ها برای تکمیل دستی خالی بماند:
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

      {/* Dedicated Full Details, Operational Plan, Cost Analysis & Single-Code Print Window */}
      {viewingRowEntry && (
        <BudgetProposalRowDetailModal
          sheet={sheet}
          row={viewingRowEntry.row}
          rowIndex={viewingRowEntry.index}
          initialTab={viewingRowEntry.tab}
          onClose={() => setViewingRowTarget(null)}
          onEdit={(targetRow) => setEditingRow({ row: { ...targetRow }, isNew: false })}
          onDelete={(targetRow) => setDeletingRow(targetRow)}
          onUpdateRow={handleUpdateRowInPlace}
          onFeedback={setFeedback}
        />
      )}

      {/* Holistic Bulk Manager Modal (Add / Delete / Inline Edit / Reorder / Cross-Year Import) */}
      {bulkManagerOpen && (
        <BudgetBulkManagerModal
          mode="proposal"
          sheet={sheet}
          counterpartSheets={counterpartTrackingSheets}
          onClose={() => setBulkManagerOpen(false)}
          onSaveRows={async (nextRows) => {
            const nextSheet: OrgBudgetProposalSheet = {
              ...sheet,
              rows: nextRows,
              updatedAt: new Date().toISOString(),
            };
            setBulkManagerOpen(false);
            await persistSheet(nextSheet, true);
            setFeedback({
              type: 'ok',
              text: `تغییرات کلی کدهای بودجه پیشنهادی (${toPersianDigits(nextRows.length)} ردیف) با موفقیت ذخیره شد.`,
            });
          }}
          onOpenDetailedRowEditor={(targetRow, currentDraftRows) => {
            const nextSheet: OrgBudgetProposalSheet = {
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

      {/* Selective Section Export & Print Modal */}
      {exportModalOpen && (
        <ProposalExportSelectorModal
          sheet={sheet}
          onClose={() => setExportModalOpen(false)}
          onExportExcel={handleExportExcel}
          onFeedback={setFeedback}
        />
      )}

      <ConfirmDialog
        open={Boolean(deletingRow)}
        title="حذف ردیف بودجه پیشنهادی"
        message={`آیا از حذف ردیف «${deletingRow?.proposedTitle || deletingRow?.prevProjectTitle || 'خالی'}» اطمینان دارید؟`}
        confirmLabel="حذف ردیف"
        danger
        onCancel={() => setDeletingRow(null)}
        onConfirm={async () => {
          if (deletingRow) {
            const nextSheet: OrgBudgetProposalSheet = {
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
        title="حذف فرم بودجه پیشنهادی"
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
          setSheet(createEmptyBudgetProposalSheet('۱۴۰۶'));
        }}
      />
    </div>
  );
};
