import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Edit2,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileUp,
  Link2,
  Paperclip,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AttachmentRecord,
  DataProvenance,
  DocumentItem,
  FormDataBindingSource,
  FormDocumentKind,
  FormFieldType,
  FormInlineFieldSpec,
  FormSectionBlock,
  FormSubmission,
  FormTemplate,
  OverrideAuditEntry,
  ProgressStatement,
  SignatureSnapshot,
} from '../../types';
import { AppStore } from '../../hooks/useAppStore';
import {
  formatAmount,
  formatCurrencyWordsHelper,
  formatFileSize,
  formatJalaliDate,
  formatNumericWordsHelper,
  generateId,
  sanitizeNumericInputString,
  todayIsoDate,
  toPersianDigits,
} from '../../utils/format';
import {
  generateSystemDocumentNumber,
  inferArchiveCategoryForFormTemplate,
} from '../../utils/systemDocNumber';
import { parseFormFile } from '../../utils/formParser';
import { createOverrideAuditEntry } from '../../utils/dataIntegrity';
import {
  CANONICAL_BINDING_CATALOG,
  resolveFormTemplateBindings,
} from '../../utils/formFieldBindings';
import {
  exportToExcelXlsx,
  exportToJson,
  exportToPdfFile,
  exportToPdfPrint,
  exportToWordDocx,
  ExportTablePayload,
} from '../../utils/exportEngine';
import { buildOfficialStatementExportPayload } from '../../utils/officialStatementForm';
import {
  exportOfficialStatementPdfFile,
  exportOfficialStatementWordDocx,
  printOfficialStatementPdf,
} from '../../utils/officialStatementWordExporter';
import {
  buildCumulativeStatementExcelPayload,
  computeCumulativeStatementTotal,
  createBlankCumulativeStatementDraft,
  createCumulativeStatementFromProject,
  CumulativeStatementDraft,
  exportCumulativeStatementPdfFile,
  exportCumulativeStatementWordDocx,
  printCumulativeStatementPdf,
} from '../../utils/cumulativeStatementExporter';
import {
  exportOrderedFormWordDocx,
  hasStructuredDocumentBlocks,
  printOrderedFormPdf,
} from '../../utils/formDocumentExporter';
import {
  calculateStatementFinancials,
  createNewStatementDraft,
} from '../../utils/statementCalculations';
import { FloatingWindow } from '../layout/FloatingWindow';
import { ConfirmDialog } from '../layout/ConfirmDialog';
import {
  confirmBatch,
  isConfirmCancelledError,
  runWithConfirmBypass,
} from '../../utils/globalConfirm';
import { SignatureBlockEditor } from './SignatureBlockEditor';
import { CumulativeStatementSheetEditor } from './CumulativeStatementSheetEditor';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { CleanNumericInput, MoneyInput } from '../common/FormattedNumberInput';
import {
  createBlankRawStatement,
  StatementPaperSheetEditor,
} from '../projects/StatementPaperSheetEditor';
import { AttachmentPreviewModal } from '../common/AttachmentPreviewModal';
import { UnifiedReportExportMenu } from '../common/UnifiedReportExportMenu';
import { canPreviewAttachment } from '../../utils/attachmentPreview';
import {
  extractIndexableValues,
  indexableDateText,
  matchesPersianSearch,
} from '../../utils/searchEngine';

interface FormBuilderViewProps {
  store: AppStore;
  initialTemplateId?: string;
  initialProjectId?: string;
  initialStatementId?: string;
  openFormNew?: boolean;
}

const DOC_KINDS: FormDocumentKind[] = ['فرم', 'دستورالعمل', 'بخشنامه', 'راهنمای داخلی'];
const DATA_TYPE_OPTIONS = ['پروژه', 'قرارداد', 'بودجه', 'صورت‌وضعیت', 'پرداخت', 'اشخاص'];
const OUTPUT_FORMAT_OPTIONS: Array<{ key: 'print' | 'pdf' | 'word' | 'excel' | 'json'; label: string }> = [
  { key: 'print', label: 'چاپ' },
  { key: 'pdf', label: 'PDF' },
  { key: 'word', label: 'Word' },
  { key: 'excel', label: 'Excel' },
  { key: 'json', label: 'JSON' },
];

function isOfficialStatementTemplate(tpl?: FormTemplate | null): boolean {
  if (!tpl) return false;
  return (
    tpl.specialEditorKind === 'official-statement-sheet' ||
    tpl.id === 'ref_form_statement_review'
  );
}

function isCumulativeStatementTemplate(tpl?: FormTemplate | null): boolean {
  if (!tpl || isOfficialStatementTemplate(tpl)) return false;
  if (tpl.specialEditorKind === 'cumulative-statement-sheet') return true;
  const titleText = `${tpl.title || ''} ${tpl.sourceFileName || ''}`;
  return /صورت[\s\u200c]*وضعیت\s+تجمیعی|تجمیع\s+صورت[\s\u200c]*وضعیت/.test(titleText);
}

function getStatementDraftFromSubmission(sub: FormSubmission): ProgressStatement | null {
  const raw = sub.values?.statementDraft;
  if (raw && typeof raw === 'object' && 'workflowStages' in raw) {
    return raw as ProgressStatement;
  }
  return null;
}

function getCumulativeDraftFromSubmission(sub: FormSubmission): CumulativeStatementDraft | null {
  const raw = sub.values?.cumulativeDraft;
  if (raw && typeof raw === 'object' && 'rows' in raw && Array.isArray((raw as CumulativeStatementDraft).rows)) {
    return raw as CumulativeStatementDraft;
  }
  return null;
}

function formatBlockFieldValueForExport(
  fieldType: FormFieldType | undefined,
  val: unknown
): string {
  if (val === undefined || val === null || val === '') return '....................';
  if (fieldType === 'checkbox') return val ? 'بله (تأییدشده)' : 'خیر';
  if (fieldType === 'date') return formatJalaliDate(String(val)) || '....................';
  if (fieldType === 'currency') {
    const num = Number(val);
    return Number.isFinite(num) && num !== 0 ? formatAmount(num) : String(val);
  }
  return String(val);
}

function interpolateInlineParagraphForExport(
  blk: FormSectionBlock,
  values: Record<string, unknown>
): string {
  const tpl = blk.content || '';
  const fieldMap = new Map((blk.inlineFields ?? []).map((f) => [f.key, f]));
  return tpl.replace(/\{\{([^}]+)\}\}/g, (_m, key: string) => {
    const spec = fieldMap.get(key);
    const val = values[key];
    return formatBlockFieldValueForExport(spec?.fieldType, val);
  });
}

export const FormBuilderView: React.FC<FormBuilderViewProps> = ({
  store,
  initialTemplateId,
  initialProjectId,
  initialStatementId,
  openFormNew,
}) => {
  const [viewMode, setViewMode] = useState<'templates' | 'submissions'>('templates');
  const [editingTemplate, setEditingTemplate] = useState<FormTemplate | null>(null);
  const [fillingTarget, setFillingTarget] = useState<{
    template: FormTemplate;
    submission: FormSubmission | null;
    defaultProjectId?: string;
    defaultStatementId?: string;
  } | null>(null);
  const [importStatus, setImportStatus] = useState<string>('');
  const [importError, setImportError] = useState<string>('');
  const [lastImportedTemplate, setLastImportedTemplate] = useState<FormTemplate | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [deletingTemplate, setDeletingTemplate] = useState<FormTemplate | null>(null);
  const [deletingSubmission, setDeletingSubmission] = useState<FormSubmission | null>(null);
  const lastLaunchKeyRef = useRef<string>('');

  useEffect(() => {
    if (!openFormNew || !initialTemplateId) return;
    const launchKey = `${initialTemplateId}|${initialProjectId ?? ''}|${initialStatementId ?? ''}`;
    if (lastLaunchKeyRef.current === launchKey) return;
    const tpl = store.formTemplates.find((t) => t.id === initialTemplateId);
    if (tpl && !tpl.disabled) {
      lastLaunchKeyRef.current = launchKey;
      setViewMode('templates');
      setFillingTarget({
        template: tpl,
        submission: null,
        defaultProjectId: initialProjectId,
        defaultStatementId: initialStatementId,
      });
    }
  }, [openFormNew, initialTemplateId, initialProjectId, initialStatementId, store.formTemplates]);

  const projectMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p.title])),
    [store.projects]
  );
  const projectCodeMap = useMemo(
    () => new Map(store.projects.map((p) => [p.id, p.code])),
    [store.projects]
  );
  const statementMap = useMemo(
    () => new Map(store.progressStatements.map((s) => [s.id, s])),
    [store.progressStatements]
  );

  const filteredTemplates = useMemo(() => {
    if (!searchQuery.trim()) return store.formTemplates;
    return store.formTemplates.filter((tpl) =>
      matchesPersianSearch(searchQuery, [
        tpl.title,
        tpl.code,
        tpl.workflowPurpose,
        tpl.description,
        tpl.documentKind,
        tpl.destinationModule,
        tpl.sourceFileName,
        tpl.specialEditorKind === 'official-statement-sheet'
          ? 'فرم رسیدگی به صورت وضعیت برگه رسمی خام'
          : tpl.specialEditorKind === 'cumulative-statement-sheet'
            ? 'صورت وضعیت تجمیعی تجمیع صورت وضعیت برگه رسمی خام'
            : '',
        ...tpl.blocks.flatMap((blk) => [
          blk.label,
          blk.content,
          blk.fieldKey,
          ...(blk.rowFields ?? []).map((rf) => `${rf.label} ${rf.key}`),
          ...(blk.inlineFields ?? []).map((inf) => `${inf.label} ${inf.key}`),
          ...(blk.signatureColumns ?? []).map((sc) => `${sc.roleTitle} ${sc.defaultName ?? ''}`),
          ...(blk.columns ?? []).map((col) => col.label),
        ]),
      ])
    );
  }, [store.formTemplates, searchQuery]);

  const filteredSubmissions = useMemo(() => {
    if (!searchQuery.trim()) return store.formSubmissions;
    return store.formSubmissions.filter((sub) => {
      const subAtts = store.attachments.filter(
        (a) => a.formSubmissionId === sub.id || (sub.attachmentIds ?? []).includes(a.id)
      );
      return matchesPersianSearch(searchQuery, [
        sub.templateTitle,
        sub.templateCode,
        sub.systemDocumentNumber,
        sub.submissionNumber,
        sub.status,
        indexableDateText(sub.submissionDate),
        sub.projectId ? projectMap.get(sub.projectId) : '',
        sub.projectId ? projectCodeMap.get(sub.projectId) : '',
        extractIndexableValues(sub.values),
        ...sub.signatures.map(
          (s) => `${s.snapshotFullName} ${s.snapshotRoleTitle} ${s.comment}`
        ),
        ...subAtts.map((a) => `${a.fileName} ${a.documentNumber ?? ''} ${a.notes ?? ''}`),
      ]);
    });
  }, [store.formSubmissions, store.attachments, searchQuery, projectMap, projectCodeMap]);

  const handleImportWordOrExcel = async (
    e: React.ChangeEvent<HTMLInputElement>,
    replaceTargetTemplate?: FormTemplate
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    setLastImportedTemplate(null);
    setImportStatus('در حال تبدیل مستقیم فایل به فرم استاندارد قابل تکمیل...');
    try {
      const parsed = await parseFormFile(file);
      const now = new Date().toISOString();

      // Direct standard recognition for «فرم رسیدگی به صورت وضعیت»
      if (parsed.matchedStandardKind === 'official-statement-sheet') {
        const targetRef =
          replaceTargetTemplate ??
          store.formTemplates.find((t) => isOfficialStatementTemplate(t));
        const standardizedOfficial: FormTemplate = targetRef
          ? {
              ...targetRef,
              specialEditorKind: 'official-statement-sheet',
              sourceFileName: parsed.sourceFileName,
              version: targetRef.version + 1,
              updatedAt: now,
              updatedByDevice: store.settings.deviceId,
            }
          : {
              id: 'ref_form_statement_review',
              code: 'FRM-TF-01',
              title: 'فرم رسیدگی به صورت وضعیت',
              workflowPurpose:
                'برگه رسمی رسیدگی به صورت‌وضعیت با چیدمان دقیق فیلدهای علامت‌سؤال (؟؟؟) و محاسبه خودکار مالی',
              documentKind: 'فرم',
              destinationModule: 'پرونده پروژه / صورت‌وضعیت',
              outputFormats: ['print', 'pdf', 'word', 'excel', 'json'],
              isReferenceForm: true,
              specialEditorKind: 'official-statement-sheet',
              version: 1,
              sourceFileName: parsed.sourceFileName,
              blocks: parsed.blocks,
              defaultSignatoryCount: 4,
              createdAt: now,
              updatedAt: now,
              updatedByDevice: store.settings.deviceId,
            };
        await store.saveFormTemplate(standardizedOfficial, !targetRef);
        setLastImportedTemplate(standardizedOfficial);
        setImportStatus(
          `الگوی «${file.name}» به‌صورت مستقیم با فرمت استاندارد «فرم رسیدگی به صورت وضعیت» جایگزین شد و آماده تکمیل است.`
        );
        setFillingTarget({ template: standardizedOfficial, submission: null });
        return;
      }

      // Direct standard recognition for «صورت وضعیت تجمیعی»
      if (parsed.matchedStandardKind === 'cumulative-statement-sheet') {
        const targetCum =
          replaceTargetTemplate ??
          store.formTemplates.find((t) => isCumulativeStatementTemplate(t));
        const standardizedCumulative: FormTemplate = targetCum
          ? {
              ...targetCum,
              title: targetCum.title || 'صورت وضعیت تجمیعی',
              specialEditorKind: 'cumulative-statement-sheet',
              sourceFileName: parsed.sourceFileName,
              version: targetCum.version + 1,
              updatedAt: now,
              updatedByDevice: store.settings.deviceId,
            }
          : {
              id: generateId('frm'),
              code: 'FRM-TF-03',
              title: 'صورت وضعیت تجمیعی',
              workflowPurpose:
                'برگه رسمی ارسال صورت‌وضعیت تجمیعی پروژه با جدول استاندارد ردیف‌ها و محاسبه خودکار جمع کل تجمیع',
              documentKind: 'فرم',
              destinationModule: 'پرونده پروژه / صورت‌وضعیت',
              outputFormats: ['print', 'pdf', 'word', 'excel', 'json'],
              specialEditorKind: 'cumulative-statement-sheet',
              version: 1,
              sourceFileName: parsed.sourceFileName,
              blocks: parsed.blocks,
              defaultSignatoryCount: 0,
              createdAt: now,
              updatedAt: now,
              updatedByDevice: store.settings.deviceId,
            };
        await store.saveFormTemplate(standardizedCumulative, !targetCum);
        setLastImportedTemplate(standardizedCumulative);
        setImportStatus(
          `الگوی «${file.name}» به‌صورت مستقیم با فرمت استاندارد «صورت وضعیت تجمیعی» جایگزین شد و آماده تکمیل است.`
        );
        setFillingTarget({ template: standardizedCumulative, submission: null });
        return;
      }

      // Direct standardization & immediate save/open for any Word/Excel template (1-step flow)
      const isReplacing = Boolean(replaceTargetTemplate);
      const standardizedTemplate: FormTemplate = replaceTargetTemplate
        ? {
            ...replaceTargetTemplate,
            sourceFileName: parsed.sourceFileName,
            version: replaceTargetTemplate.version + 1,
            blocks: parsed.blocks,
            updatedAt: now,
            updatedByDevice: store.settings.deviceId,
          }
        : {
            id: generateId('frm'),
            code: `FRM-${Math.floor(100 + Math.random() * 899)}`,
            title: parsed.suggestedTitle,
            workflowPurpose: `تبدیل مستقیم استاندارد از فایل ${parsed.sourceFileName}`,
            documentKind: 'فرم',
            destinationModule: 'عمومی / بایگانی',
            outputFormats: ['print', 'pdf', 'word', 'excel', 'json'],
            version: 1,
            sourceFileName: parsed.sourceFileName,
            blocks: parsed.blocks,
            defaultSignatoryCount: 2,
            createdAt: now,
            updatedAt: now,
            updatedByDevice: store.settings.deviceId,
          };

      await store.saveFormTemplate(standardizedTemplate, !isReplacing);
      setLastImportedTemplate(standardizedTemplate);
      setImportStatus(
        `${isReplacing ? `قالب «${standardizedTemplate.title}» با فایل «${file.name}» جایگزین و به نسخه ${toPersianDigits(standardizedTemplate.version)} استانداردسازی شد` : `فایل «${file.name}» مستقیم به فرم استاندارد تبدیل و ذخیره شد`}: ${toPersianDigits(parsed.stats.fields)} فیلد ورودی، ${toPersianDigits(parsed.stats.tables)} جدول و ${toPersianDigits(parsed.stats.headings)} عنوان.`
      );
      setFillingTarget({ template: standardizedTemplate, submission: null });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'خطا در تحلیل فایل قالب');
      setImportStatus('');
    } finally {
      e.target.value = '';
    }
  };

  const createBlankTemplate = () => {
    const now = new Date().toISOString();
    setEditingTemplate({
      id: generateId('frm'),
      code: `FRM-${Math.floor(100 + Math.random() * 899)}`,
      title: 'قالب فرم جدید دفتر فنی',
      workflowPurpose: '',
      documentKind: 'فرم',
      destinationModule: 'عمومی / بایگانی',
      outputFormats: ['print', 'pdf', 'word', 'excel', 'json'],
      version: 1,
      blocks: [
        { id: generateId('blk'), kind: 'heading', label: 'مشخصات اولیه' },
        {
          id: generateId('blk'),
          kind: 'field',
          fieldKey: 'subject',
          label: 'موضوع',
          fieldType: 'text',
          required: true,
        },
      ],
      defaultSignatoryCount: 2,
      createdAt: now,
      updatedAt: now,
      updatedByDevice: store.settings.deviceId,
    });
  };

  const buildSubmissionExportPayload = (sub: FormSubmission): ExportTablePayload => {
    const stmtDraft = getStatementDraftFromSubmission(sub);
    if (stmtDraft) {
      return buildOfficialStatementExportPayload(
        stmtDraft,
        store.settings.letterhead,
        store.settings.statementDefaults
      );
    }

    const tpl = store.formTemplates.find((t) => t.id === sub.templateId);
    const activeBlocks = sub.templateSnapshot?.blocks ?? tpl?.blocks ?? [];
    const summaryRows: Array<{ label: string; value: string }> = [
      { label: 'شماره فرم', value: sub.submissionNumber || '—' },
      { label: 'تاریخ ثبت', value: formatJalaliDate(sub.submissionDate) },
      { label: 'نسخه قالب', value: `نسخه ${toPersianDigits(sub.templateVersion)}` },
      { label: 'وضعیت', value: sub.status },
    ];
    if (sub.projectId && projectMap.get(sub.projectId)) {
      summaryRows.push({ label: 'پروژه مرتبط', value: projectMap.get(sub.projectId)! });
    }
    if (sub.statementId && statementMap.get(sub.statementId)) {
      const st = statementMap.get(sub.statementId)!;
      summaryRows.push({
        label: 'صورت‌وضعیت مرتبط',
        value: `شماره ${toPersianDigits(st.statementNumber)} (${st.statementType})`,
      });
    }

    const headers: string[] = [];
    const rows: string[][] = [];
    const narrativeParagraphs: string[] = [];
    const synthesizedSignatures: SignatureSnapshot[] = [...sub.signatures];
    let notes = '';

    for (const blk of activeBlocks) {
      if (blk.kind === 'field' && blk.fieldKey) {
        const val = sub.values[blk.fieldKey];
        if (blk.fieldType === 'textarea') {
          notes += `${blk.label}: ${String(val ?? '—')}\n`;
        } else {
          summaryRows.push({
            label: blk.label,
            value: formatBlockFieldValueForExport(blk.fieldType, val),
          });
        }
      } else if (blk.kind === 'field-row' && blk.rowFields) {
        for (const rf of blk.rowFields) {
          if (rf.rangeEndKey) {
            const fromTxt = formatBlockFieldValueForExport(rf.fieldType, sub.values[rf.key]);
            const toTxt = formatBlockFieldValueForExport(rf.fieldType, sub.values[rf.rangeEndKey]);
            summaryRows.push({
              label: rf.label,
              value: `${fromTxt} ${rf.rangeEndLabel || 'تا'} ${toTxt}`,
            });
          } else {
            summaryRows.push({
              label: rf.label,
              value: formatBlockFieldValueForExport(rf.fieldType, sub.values[rf.key]),
            });
          }
        }
      } else if (blk.kind === 'inline-paragraph') {
        narrativeParagraphs.push(interpolateInlineParagraphForExport(blk, sub.values));
      } else if (blk.kind === 'text' && blk.content) {
        narrativeParagraphs.push(blk.content);
      } else if (blk.kind === 'signature-row' && blk.signatureColumns) {
        for (const sc of blk.signatureColumns) {
          const enteredName = String(sub.values[sc.key] ?? sc.defaultName ?? '').trim();
          if (sub.signatures.length === 0) {
            synthesizedSignatures.push({
              id: sc.key,
              snapshotRoleTitle: sc.roleTitle,
              snapshotFullName: enteredName || sc.subtitle || 'اسم و امضاء',
              comment: '',
              isSignedConfirmed: Boolean(enteredName),
            });
          }
        }
      } else if (blk.kind === 'table' && blk.fieldKey && blk.columns && headers.length === 0) {
        headers.push(...blk.columns.map((c) => c.label));
        const tableRows = (sub.values[blk.fieldKey] as Array<Record<string, string>>) ?? [];
        for (const tr of tableRows) {
          rows.push(blk.columns.map((c) => String(tr[c.key] ?? '—')));
        }
      }
    }

    return {
      title: sub.templateSnapshot?.title ?? sub.templateTitle,
      documentNumber: sub.submissionNumber,
      date: sub.submissionDate,
      letterhead: store.settings.letterhead,
      summaryRows,
      narrativeParagraphs: narrativeParagraphs.length > 0 ? narrativeParagraphs : undefined,
      headers,
      rows,
      notes: notes.trim() || undefined,
      signatures: synthesizedSignatures,
    };
  };

  return (
    <div className="space-y-5">
      {/* Form Builder Header & Word/Excel Importer */}
      <div className="rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] p-4 space-y-3 shadow-[0_2px_8px_rgba(29,50,80,0.04)]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-1 gap-1 rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-1 sm:grid-cols-2 lg:flex lg:flex-wrap">
            <button
              type="button"
              onClick={() => setViewMode('templates')}
              className={`inline-flex h-9 items-center justify-center rounded-lg px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                viewMode === 'templates'
                  ? 'bg-[#243B5A] text-[#FAF8F3] shadow-xs'
                  : 'text-[#526071] hover:bg-[#FFFFFF] hover:text-[#1D3250]'
              }`}
            >
              قالب‌های فرم و مرجع ({toPersianDigits(store.formTemplates.length)})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('submissions')}
              className={`inline-flex h-9 items-center justify-center rounded-lg px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                viewMode === 'submissions'
                  ? 'bg-[#243B5A] text-[#FAF8F3] shadow-xs'
                  : 'text-[#526071] hover:bg-[#FFFFFF] hover:text-[#1D3250]'
              }`}
            >
              فرم‌های تکمیل‌شده ({toPersianDigits(store.formSubmissions.length)})
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:items-center shrink-0">
            <label className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#243B5A] bg-[#243B5A] px-3.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer whitespace-nowrap">
              <FileUp className="h-3.5 w-3.5 shrink-0" />
              <span>ورود الگوی Word یا Excel</span>
              <input
                type="file"
                accept=".docx,.xlsx,.xls"
                onChange={handleImportWordOrExcel}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={createBlankTemplate}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#CEC7B6] bg-[#FAF8F3] px-3.5 text-xs font-medium text-[#2B3033] hover:bg-[#ECE7DA] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>طراحی قالب جدید</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-[#788290]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) setSearchQuery('');
              }}
              placeholder="جست‌وجو در عنوان قالب، شماره فرم، کد سامانه، پروژه یا محتوای فرم‌ها..."
              className="h-9 w-full rounded-xl border border-[#CEC7B6] bg-[#FAF8F3] pr-9 pl-8 text-xs text-[#2B3033] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[#788290] hover:bg-[#E8E5DE] hover:text-[#243B5A] cursor-pointer"
                title="پاک کردن جست‌وجو"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {searchQuery.trim() && (
            <div className="text-[11px] font-medium text-[#243B5A] whitespace-nowrap tabular-nums">
              یافته‌ها: {toPersianDigits(filteredTemplates.length)} قالب ·{' '}
              {toPersianDigits(filteredSubmissions.length)} فرم تکمیل‌شده
            </div>
          )}
        </div>

        {importStatus && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D5DEC8] bg-[#F2F6EE] px-3 py-2 text-xs text-[#2D6A4F]">
            <span>{importStatus}</span>
            {lastImportedTemplate && (
              <button
                type="button"
                onClick={() => setEditingTemplate(lastImportedTemplate)}
                className="rounded-lg border border-[#2D6A4F]/40 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#2D6A4F] hover:bg-[#E7F0E4] cursor-pointer"
              >
                تنظیم ساختار قالب (اختیاری)
              </button>
            )}
          </div>
        )}
        {importError && (
          <div className="rounded-xl border border-[#DFC0C0] bg-[#FAF0F0] px-3 py-2 text-xs text-[#B43E3E]">
            {importError}
          </div>
        )}
      </div>

      {/* Templates List */}
      {viewMode === 'templates' && (
        filteredTemplates.length === 0 ? (
          <div className="rounded-xl border border-[#E2DDD0] bg-[#FFFFFF] p-8 text-center text-sm text-[#7C8287]">
            قالبی مطابق با عبارت «{searchQuery}» یافت نشد.
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredTemplates.map((tpl) => {
            const boundFieldsCount = tpl.blocks.filter(
              (b) => b.kind === 'field' && b.bindingSource && b.bindingSource !== 'manual'
            ).length;
            return (
              <div
                key={tpl.id}
                className={`flex flex-col justify-between rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] p-5 shadow-[0_2px_8px_rgba(29,50,80,0.04)] ${
                  tpl.disabled ? 'opacity-75' : ''
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6268]">
                    <span className="tabular-nums">
                      {tpl.code} · {tpl.documentKind || 'فرم'} · نسخه {toPersianDigits(tpl.version)}
                      {tpl.isReferenceForm ? ' · مرجع' : ''}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tpl.isVerifiedForBinding && (
                        <span className="rounded-md border border-[#C6D5C4] bg-[#E7ECE6] px-1.5 py-0.5 text-[10px] text-[#2D6A4F]">
                          تطبیق‌شده با PDF
                        </span>
                      )}
                      {tpl.disabled && (
                        <span className="rounded-md border border-[#E6C5C5] bg-[#FBF1F1] px-1.5 py-0.5 text-[10px] text-[#9E3B3B]">
                          غیرفعال
                        </span>
                      )}
                      <span className="tabular-nums">{toPersianDigits(tpl.blocks.length)} بخش</span>
                    </div>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-[#1D3250]">{tpl.title}</h3>
                  {(tpl.description || tpl.workflowPurpose) && (
                    <p className="mt-1.5 text-xs leading-6 text-[#5B6268] line-clamp-2">
                      {tpl.description || tpl.workflowPurpose}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#788290]">
                    {tpl.destinationModule && <span>مقصد: {tpl.destinationModule}</span>}
                    {tpl.validityDate && (
                      <span>اعتبار: {formatJalaliDate(tpl.validityDate)}</span>
                    )}
                    {boundFieldsCount > 0 && (
                      <span className="text-[#243B5A] tabular-nums">
                        {toPersianDigits(boundFieldsCount)} فیلد متصل به سامانه
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#ECE7DA] pt-3">
                  <button
                    type="button"
                    disabled={Boolean(tpl.disabled)}
                    onClick={() => setFillingTarget({ template: tpl, submission: null })}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-medium ${
                      tpl.disabled
                        ? 'border-[#D4CEBF] bg-[#F3EFE6] text-[#7C8287] cursor-not-allowed'
                        : 'border-[#243B5A] bg-[#243B5A] text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>
                      {tpl.disabled
                        ? 'غیرفعال'
                        : isOfficialStatementTemplate(tpl) || isCumulativeStatementTemplate(tpl)
                          ? 'باز کردن برگه خام فرم'
                          : 'تکمیل فرم'}
                    </span>
                  </button>
                  <label
                    className="inline-flex items-center gap-1 rounded-xl border border-[#D4C39A] bg-[#FFFBF2] px-2.5 py-1.5 text-xs font-medium text-[#785616] hover:bg-[#F7EFE0] cursor-pointer"
                    title="جایگزینی مستقیم این قالب با فایل Word یا Excel استاندارد"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    <span>جایگزینی Word/Excel</span>
                    <input
                      type="file"
                      accept=".docx,.xlsx,.xls"
                      onChange={(e) => void handleImportWordOrExcel(e, tpl)}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditingTemplate(tpl)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-1.5 text-xs text-[#2B3033] hover:bg-[#ECE7DA] cursor-pointer"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    <span>ساختار</span>
                  </button>
                  {!tpl.isReferenceForm && (
                    <button
                      type="button"
                      onClick={() => setDeletingTemplate(tpl)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#B43E3E] hover:text-[#B43E3E] cursor-pointer"
                      title="حذف قالب"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        )
      )}

      {/* Filled Submissions List */}
      {viewMode === 'submissions' && (
        <div
          className={`rounded-2xl border border-[#E2DDD0] bg-[#FFFFFF] overflow-x-auto shadow-[0_2px_8px_rgba(29,50,80,0.04)] ${
            filteredSubmissions.length > 0 && filteredSubmissions.length <= 2 ? 'min-h-[260px]' : ''
          }`}
        >
          {filteredSubmissions.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#7C8287]">
              {searchQuery.trim()
                ? `فرم تکمیل‌شده‌ای مطابق با عبارت «${searchQuery}» یافت نشد.`
                : 'هنوز فرمی تکمیل و ثبت نشده است. از تب «قالب‌های فرم» یک فرم را تکمیل کنید.'}
            </div>
          ) : (
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-xs text-[#5B6268]">
                  <th className="px-4 py-3 font-medium">عنوان فرم و شماره</th>
                  <th className="px-4 py-3 font-medium">پروژه مرتبط</th>
                  <th className="px-4 py-3 font-medium">تاریخ / نسخه</th>
                  <th className="px-4 py-3 font-medium">وضعیت و امضاها</th>
                  <th className="px-4 py-3 font-medium">خروجی و عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE7DA]">
                {filteredSubmissions.map((sub, idx) => {
                  const tpl = store.formTemplates.find((t) => t.id === sub.templateId);
                  const confirmedSigs = sub.signatures.filter((s) => s.isSignedConfirmed).length;
                  const subAttachmentCount = store.attachments.filter(
                    (a) =>
                      a.formSubmissionId === sub.id ||
                      (sub.attachmentIds ?? []).includes(a.id)
                  ).length;
                  const openMenuUp =
                    filteredSubmissions.length > 2 && idx >= filteredSubmissions.length - 2;
                  return (
                    <tr key={sub.id} className="hover:bg-[#FAF8F3]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#2B3033]">{sub.templateTitle}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#7C8287]">
                          {sub.systemDocumentNumber && (
                            <span
                              dir="ltr"
                              className="rounded border border-[#CAD6E6] bg-[#EEF3F9] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D3250]"
                            >
                              {toPersianDigits(sub.systemDocumentNumber)}
                            </span>
                          )}
                          <span>شماره فرم: {sub.submissionNumber || '—'}</span>
                          {subAttachmentCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[#243B5A]">
                              <Paperclip className="h-3 w-3" />
                              <span>{toPersianDigits(subAttachmentCount)} پیوست</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5B6268]">
                        {sub.projectId ? projectMap.get(sub.projectId) ?? '—' : 'عمومی'}
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-[#5B6268] whitespace-nowrap">
                        <div>{formatJalaliDate(sub.submissionDate)}</div>
                        <div className="text-[11px]">نسخه {toPersianDigits(sub.templateVersion)}</div>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <div className="font-medium text-[#243B5A]">{sub.status}</div>
                        <div className="text-[11px] text-[#7C8287]">
                          {toPersianDigits(confirmedSigs)} امضای تأییدشده از{' '}
                          {toPersianDigits(sub.signatures.length)}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {tpl && (
                            <button
                              type="button"
                              onClick={() => setFillingTarget({ template: tpl, submission: sub })}
                              className="inline-flex h-8 items-center rounded-lg border border-[#CEC7B6] bg-[#FAF8F3] px-2.5 text-xs font-medium text-[#1D3250] hover:bg-[#ECE7DA] cursor-pointer"
                            >
                              مشاهده / ویرایش
                            </button>
                          )}
                          <UnifiedReportExportMenu
                            label="خروجی"
                            menuTitle="انتخاب قالب خروجی فرم"
                            size="sm"
                            variant="secondary"
                            align="left"
                            direction={openMenuUp ? 'up' : 'down'}
                            items={[
                              {
                                id: 'word',
                                label: 'خروجی Word (.docx)',
                                description: 'فایل قابل ویرایش راست‌چین با فونت B Zar',
                                icon: <FileText className="h-3.5 w-3.5" />,
                                tone: 'primary',
                                onClick: async () => {
                                  setImportError('');
                                  const stmtDraft = getStatementDraftFromSubmission(sub);
                                  const cumDraft = getCumulativeDraftFromSubmission(sub);
                                  const activeBlocks =
                                    sub.templateSnapshot?.blocks ?? tpl?.blocks ?? [];
                                  const outcome = stmtDraft
                                    ? await exportOfficialStatementWordDocx(
                                        stmtDraft,
                                        `صورت-وضعیت-${sub.submissionNumber || sub.id}`,
                                        store.settings.statementDefaults
                                      )
                                    : cumDraft
                                      ? await exportCumulativeStatementWordDocx(
                                          cumDraft,
                                          `صورت-وضعیت-تجمیعی-${sub.submissionNumber || sub.id}`
                                        )
                                      : hasStructuredDocumentBlocks(activeBlocks)
                                        ? await exportOrderedFormWordDocx(
                                            sub.templateTitle,
                                            activeBlocks,
                                            sub,
                                            `form-${sub.submissionNumber || sub.id}`
                                          )
                                        : await exportToWordDocx(
                                            buildSubmissionExportPayload(sub),
                                            `form-${sub.submissionNumber || sub.id}`
                                          );
                                  if (!outcome.ok && !outcome.cancelled) {
                                    setImportError(outcome.error || 'خروجی Word فرم ذخیره نشد.');
                                  }
                                },
                              },
                              {
                                id: 'excel',
                                label: 'خروجی Excel (.xlsx)',
                                description: 'جدول ساختاریافته اکسل راست‌چین',
                                icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
                                tone: 'success',
                                onClick: async () => {
                                  setImportError('');
                                  const cumDraft = getCumulativeDraftFromSubmission(sub);
                                  const outcome = await exportToExcelXlsx(
                                    cumDraft
                                      ? buildCumulativeStatementExcelPayload(
                                          cumDraft,
                                          store.settings.letterhead
                                        )
                                      : buildSubmissionExportPayload(sub),
                                    `form-${sub.submissionNumber || sub.id}`
                                  );
                                  if (!outcome.ok && !outcome.cancelled) {
                                    setImportError(outcome.error || 'خروجی Excel فرم ذخیره نشد.');
                                  }
                                },
                              },
                              {
                                id: 'pdf-file',
                                label: 'خروجی PDF (.pdf)',
                                description: 'ذخیره مستقیم فایل PDF رسمی فرم',
                                icon: <FileDown className="h-3.5 w-3.5" />,
                                tone: 'primary',
                                onClick: async () => {
                                  setImportError('');
                                  const stmtDraft = getStatementDraftFromSubmission(sub);
                                  const cumDraft = getCumulativeDraftFromSubmission(sub);
                                  const outcome = stmtDraft
                                    ? await exportOfficialStatementPdfFile(
                                        stmtDraft,
                                        `صورت-وضعیت-${sub.submissionNumber || sub.id}`,
                                        store.settings.statementDefaults
                                      )
                                    : cumDraft
                                      ? await exportCumulativeStatementPdfFile(
                                          cumDraft,
                                          `صورت-وضعیت-تجمیعی-${sub.submissionNumber || sub.id}`
                                        )
                                      : await exportToPdfFile(
                                          buildSubmissionExportPayload(sub),
                                          `form-${sub.submissionNumber || sub.id}`
                                        );
                                  if (!outcome.ok && !outcome.cancelled) {
                                    setImportError(
                                      outcome.error || 'خروجی PDF فرم ذخیره نشد.'
                                    );
                                  }
                                },
                              },
                              {
                                id: 'print-a4',
                                label: 'چاپ مستقیم (A4)',
                                description: 'ارسال مستقیم فرم به پنجره چاپ',
                                icon: <Printer className="h-3.5 w-3.5" />,
                                tone: 'default',
                                onClick: async () => {
                                  setImportError('');
                                  const stmtDraft = getStatementDraftFromSubmission(sub);
                                  const cumDraft = getCumulativeDraftFromSubmission(sub);
                                  const activeBlocks =
                                    sub.templateSnapshot?.blocks ?? tpl?.blocks ?? [];
                                  const outcome = stmtDraft
                                    ? await printOfficialStatementPdf(
                                        stmtDraft,
                                        store.settings.statementDefaults,
                                        `صورت-وضعیت-${sub.submissionNumber || sub.id}`
                                      )
                                    : cumDraft
                                      ? await printCumulativeStatementPdf(
                                          cumDraft,
                                          `صورت-وضعیت-تجمیعی-${sub.submissionNumber || sub.id}`
                                        )
                                      : hasStructuredDocumentBlocks(activeBlocks)
                                        ? await printOrderedFormPdf(
                                            sub.templateTitle,
                                            activeBlocks,
                                            sub,
                                            `form-${sub.submissionNumber || sub.id}`
                                          )
                                        : await exportToPdfPrint(buildSubmissionExportPayload(sub));
                                  if (outcome && !outcome.ok && !outcome.cancelled) {
                                    setImportError(
                                      outcome.error || 'آماده‌سازی نسخه قابل چاپ فرم ناموفق بود.'
                                    );
                                  }
                                },
                              },
                              {
                                id: 'json',
                                label: 'خروجی JSON داده',
                                description: 'ذخیره ساختار خام اطلاعات فرم',
                                icon: <Download className="h-3.5 w-3.5" />,
                                tone: 'default',
                                onClick: async () => {
                                  setImportError('');
                                  const outcome = await exportToJson(
                                    sub,
                                    `form-${sub.submissionNumber || sub.id}`
                                  );
                                  if (!outcome.ok && !outcome.cancelled) {
                                    setImportError(outcome.error || 'خروجی JSON فرم ذخیره نشد.');
                                  }
                                },
                              },
                            ]}
                          />
                          <button
                            type="button"
                            onClick={() => setDeletingSubmission(sub)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#B43E3E] hover:text-[#B43E3E] cursor-pointer"
                            title="حذف فرم"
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
      )}

      {/* Template Designer / Version Editor Floating Window */}
      {editingTemplate && (
        <TemplateEditorWindow
          initial={editingTemplate}
          existingIds={new Set(store.formTemplates.map((t) => t.id))}
          store={store}
          onClose={() => setEditingTemplate(null)}
          onSave={async (tpl, isNew) => {
            await store.saveFormTemplate(tpl, isNew);
            setEditingTemplate(null);
          }}
        />
      )}

      {/* Form Filler Floating Window (Official Statement / Cumulative Statement / Generic Imported Sheet Filler) */}
      {fillingTarget &&
        (isOfficialStatementTemplate(fillingTarget.template) ? (
          <OfficialStatementFormWindow
            template={fillingTarget.template}
            initialSubmission={fillingTarget.submission}
            defaultProjectId={fillingTarget.defaultProjectId}
            store={store}
            onClose={() => setFillingTarget(null)}
            onSaved={() => {
              setFillingTarget(null);
              setViewMode('submissions');
            }}
          />
        ) : isCumulativeStatementTemplate(fillingTarget.template) &&
          (!fillingTarget.submission ||
            Boolean(getCumulativeDraftFromSubmission(fillingTarget.submission))) ? (
          <CumulativeStatementFormWindow
            template={fillingTarget.template}
            initialSubmission={fillingTarget.submission}
            defaultProjectId={fillingTarget.defaultProjectId}
            store={store}
            onClose={() => setFillingTarget(null)}
            onSaved={() => {
              setFillingTarget(null);
              setViewMode('submissions');
            }}
          />
        ) : (
          <FormFillerWindow
            template={fillingTarget.template}
            initialSubmission={fillingTarget.submission}
            defaultProjectId={fillingTarget.defaultProjectId}
            defaultStatementId={fillingTarget.defaultStatementId}
            store={store}
            onClose={() => setFillingTarget(null)}
            onSaved={() => {
              setFillingTarget(null);
              setViewMode('submissions');
            }}
          />
        ))}

      <ConfirmDialog
        open={Boolean(deletingTemplate)}
        title="حذف قالب فرم"
        message={`آیا از حذف قالب «${deletingTemplate?.title ?? ''}» اطمینان دارید؟ فرم‌های تکمیل‌شده قبلی حفظ خواهند شد.`}
        confirmLabel="حذف قالب"
        danger
        requireAcknowledge
        onCancel={() => setDeletingTemplate(null)}
        onConfirm={async () => {
          if (deletingTemplate) {
            await runWithConfirmBypass(() => store.deleteFormTemplate(deletingTemplate));
            setDeletingTemplate(null);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingSubmission)}
        title="حذف فرم تکمیل‌شده"
        message={`آیا از حذف فرم «${deletingSubmission?.templateTitle ?? ''}» به شماره ${deletingSubmission?.submissionNumber ?? '—'} اطمینان دارید؟`}
        confirmLabel="حذف"
        danger
        requireAcknowledge
        onCancel={() => setDeletingSubmission(null)}
        onConfirm={async () => {
          if (deletingSubmission) {
            await runWithConfirmBypass(() => store.deleteFormSubmission(deletingSubmission));
            setDeletingSubmission(null);
          }
        }}
      />
    </div>
  );
};

const TemplateEditorWindow: React.FC<{
  initial: FormTemplate;
  existingIds: Set<string>;
  store: AppStore;
  onSave: (tpl: FormTemplate, isNew: boolean) => Promise<void>;
  onClose: () => void;
}> = ({ initial, existingIds, store, onSave, onClose }) => {
  const alreadySaved = existingIds.has(initial.id);
  const [title, setTitle] = useState(initial.title);
  const [code, setCode] = useState(initial.code);
  const [workflowPurpose, setWorkflowPurpose] = useState(initial.workflowPurpose);
  const [documentKind, setDocumentKind] = useState<FormDocumentKind>(initial.documentKind ?? 'فرم');
  const [validityDate, setValidityDate] = useState(initial.validityDate ?? '');
  const [description, setDescription] = useState(initial.description ?? '');
  const [destinationModule, setDestinationModule] = useState(
    initial.destinationModule ?? 'عمومی / بایگانی'
  );
  const [usageLocation, setUsageLocation] = useState(initial.usageLocation ?? '');
  const [relatedDataTypes, setRelatedDataTypes] = useState<string[]>(
    initial.relatedDataTypes ?? []
  );
  const [restrictedProjectIds, setRestrictedProjectIds] = useState<string[]>(
    initial.restrictedProjectIds ?? []
  );
  const [outputFormats, setOutputFormats] = useState<
    Array<'print' | 'pdf' | 'word' | 'excel' | 'json'>
  >(initial.outputFormats ?? ['print', 'pdf', 'word', 'excel', 'json']);
  const [originalAttachmentId, setOriginalAttachmentId] = useState(
    initial.originalAttachmentId ?? ''
  );
  const [originalFileMimeType, setOriginalFileMimeType] = useState(
    initial.originalFileMimeType ?? ''
  );
  const [isVerifiedForBinding, setIsVerifiedForBinding] = useState(
    Boolean(initial.isVerifiedForBinding)
  );
  const [disabled, setDisabled] = useState(Boolean(initial.disabled));
  const [showPdfPreview, setShowPdfPreview] = useState(Boolean(initial.originalAttachmentId));
  const [pdfUploadError, setPdfUploadError] = useState('');
  const [blocks, setBlocks] = useState<FormSectionBlock[]>(initial.blocks);
  const [saveAsNewVersion, setSaveAsNewVersion] = useState(alreadySaved);

  const attachedRefFile = useMemo(
    () => store.attachments.find((a) => a.id === originalAttachmentId),
    [store.attachments, originalAttachmentId]
  );

  const [pdfObjectUrl, setPdfObjectUrl] = useState<string>('');
  useEffect(() => {
    if (!attachedRefFile?.data) {
      setPdfObjectUrl('');
      return;
    }
    const url = URL.createObjectURL(attachedRefFile.data);
    setPdfObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [attachedRefFile]);

  const handleUploadReferencePdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfUploadError('');
    try {
      const att = await store.addAttachment(file, {
        documentType: 'فایل مرجع فرم',
        documentNumber: code,
        notes: `فایل مرجع فرم ${title}`,
      });
      setOriginalAttachmentId(att.id);
      setOriginalFileMimeType(att.mimeType);
      setShowPdfPreview(true);
    } catch (err) {
      if (!isConfirmCancelledError(err)) {
        setPdfUploadError(err instanceof Error ? err.message : 'بارگذاری فایل مرجع ناموفق بود.');
      }
    } finally {
      e.target.value = '';
    }
  };

  const toggleStringInList = <T extends string>(list: T[], val: T): T[] =>
    list.includes(val) ? list.filter((x) => x !== val) : [...list, val];

  const moveBlock = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= blocks.length) return;
    const copy = [...blocks];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setBlocks(copy);
  };

  const updateBlock = (id: string, patch: Partial<FormSectionBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const addBlock = (kind: FormSectionBlock['kind']) => {
    const idx = blocks.length + 1;
    const next: FormSectionBlock =
      kind === 'table'
        ? {
            id: generateId('blk'),
            kind: 'table',
            label: `جدول بخش ${idx}`,
            fieldKey: `tbl_${idx}`,
            columns: [
              { key: 'col_1', label: 'شرح', type: 'text' },
              { key: 'col_2', label: 'مقدار / مبلغ', type: 'currency' },
              { key: 'col_3', label: 'توضیحات', type: 'text' },
            ],
          }
        : kind === 'field'
          ? {
              id: generateId('blk'),
              kind: 'field',
              label: `فیلد جدید ${idx}`,
              fieldKey: `fld_${idx}`,
              fieldType: 'text',
              bindingSource: 'manual',
              allowManualOverride: true,
            }
          : {
              id: generateId('blk'),
              kind,
              label:
                kind === 'heading'
                  ? 'عنوان بخش جدید'
                  : kind === 'divider'
                    ? 'خط جداکننده'
                    : 'متن توضیحی',
              content: kind === 'text' ? 'متن راهنما یا بند قراردادی...' : undefined,
            };
    setBlocks((prev) => [...prev, next]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const now = new Date().toISOString();
    const creatingNewVersion = alreadySaved && saveAsNewVersion;
    const nextTemplate: FormTemplate = {
      ...initial,
      id: creatingNewVersion ? generateId('frm') : initial.id,
      parentTemplateId: creatingNewVersion ? initial.id : initial.parentTemplateId,
      version: creatingNewVersion ? initial.version + 1 : initial.version,
      title: title.trim(),
      code: code.trim(),
      workflowPurpose: workflowPurpose.trim(),
      documentKind,
      validityDate: validityDate || undefined,
      description: description.trim() || undefined,
      destinationModule: destinationModule.trim() || undefined,
      usageLocation: usageLocation.trim() || undefined,
      relatedDataTypes,
      restrictedProjectIds,
      outputFormats,
      originalAttachmentId: originalAttachmentId || undefined,
      originalFileMimeType: originalFileMimeType || undefined,
      isVerifiedForBinding,
      disabled,
      blocks,
      isReferenceForm: creatingNewVersion ? false : initial.isReferenceForm,
      createdAt: creatingNewVersion ? now : initial.createdAt,
      updatedAt: now,
      updatedByDevice: store.settings.deviceId,
    };
    await onSave(nextTemplate, !alreadySaved || creatingNewVersion);
  };

  return (
    <FloatingWindow
      title={`طراحی، حاکمیت و اتصال داده قالب فرم: ${initial.title}`}
      onClose={onClose}
      width={940}
    >
      <form onSubmit={handleSave} className="space-y-4 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs text-[#5B6268]">عنوان قالب فرم / دستورالعمل *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">کد سند / فرم</label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">نوع مدرک سازمانی</label>
            <select
              value={documentKind}
              onChange={(e) => setDocumentKind(e.target.value as FormDocumentKind)}
              className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
            >
              {DOC_KINDS.map((dk) => (
                <option key={dk} value={dk}>
                  {dk}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">کاربرد و گردش کاری</label>
            <input
              type="text"
              value={workflowPurpose}
              onChange={(e) => setWorkflowPurpose(e.target.value)}
              className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">بخش مقصد در سامانه</label>
            <select
              value={destinationModule}
              onChange={(e) => setDestinationModule(e.target.value)}
              className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-xs"
            >
              <option value="عمومی / بایگانی">عمومی / بایگانی</option>
              <option value="پرونده پروژه">پرونده پروژه</option>
              <option value="صورت‌وضعیت">رسیدگی به صورت‌وضعیت</option>
              <option value="بودجه و اعتبارات">بودجه و اعتبارات</option>
              <option value="اقدامات و پیگیری‌ها">اقدامات و پیگیری‌ها</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">تاریخ اعتبار / ابلاغ</label>
            <JalaliDateInput
              value={validityDate}
              onChange={setValidityDate}
              compact
              ariaLabel="تاریخ اعتبار قالب"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">توضیحات و ضوابط استفاده</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="شرح مختصر هدف فرم یا دستورالعمل..."
              className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#5B6268]">محل استفاده / واحد بهره‌بردار</label>
            <input
              type="text"
              value={usageLocation}
              onChange={(e) => setUsageLocation(e.target.value)}
              placeholder="مثال: دفتر فنی / نظارت کارگاهی / امور مالی"
              className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] p-3 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-[#243B5A]">انواع داده‌های مرتبط</div>
            <div className="flex flex-wrap gap-2">
              {DATA_TYPE_OPTIONS.map((dt) => (
                <label key={dt} className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={relatedDataTypes.includes(dt)}
                    onChange={() => setRelatedDataTypes((prev) => toggleStringInList(prev, dt))}
                    className="h-3.5 w-3.5 accent-[#243B5A]"
                  />
                  <span>{dt}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-[#243B5A]">قالب‌های مجاز خروجی</div>
            <div className="flex flex-wrap gap-2.5">
              {OUTPUT_FORMAT_OPTIONS.map((fmt) => (
                <label key={fmt.key} className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={outputFormats.includes(fmt.key)}
                    onChange={() => setOutputFormats((prev) => toggleStringInList(prev, fmt.key))}
                    className="h-3.5 w-3.5 accent-[#243B5A]"
                  />
                  <span>{fmt.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Optional Project Restriction & Disable Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-[#243B5A]">محدودیت پروژه (اختیاری):</span>
            {store.projects.length === 0 ? (
              <span className="text-[11px] text-[#7C8287]">همه پروژه‌ها</span>
            ) : (
              store.projects.slice(0, 6).map((p) => (
                <label key={p.id} className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restrictedProjectIds.includes(p.id)}
                    onChange={() =>
                      setRestrictedProjectIds((prev) => toggleStringInList(prev, p.id))
                    }
                    className="h-3.5 w-3.5 accent-[#243B5A]"
                  />
                  <span>{p.code}</span>
                </label>
              ))
            )}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#9E3B3B] cursor-pointer">
            <input
              type="checkbox"
              checked={disabled}
              onChange={(e) => setDisabled(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#9E3B3B]"
            />
            <span>غیرفعال‌سازی موقت قالب در فهرست تکمیل</span>
          </label>
        </div>

        {/* Reference PDF Upload & Human Visual Inspection Checklist (NO fake text extraction) */}
        <div className="rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[#243B5A]">
                فایل مرجع چاپی (PDF / تصویر سند سازمانی)
              </div>
              <div className="text-[11px] text-[#5B6573]">
                فایل مرجع را برای تطبیق چشمی کنار فیلدها بارگذاری و بررسی کنید (بدون استخراج خودکار حدسی).
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 rounded border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer">
                <FileUp className="h-3.5 w-3.5" />
                <span>{attachedRefFile ? 'تعویض فایل مرجع' : 'بارگذاری فایل مرجع PDF / تصویر'}</span>
                <input
                  type="file"
                  accept=".pdf,image/*"
                  onChange={handleUploadReferencePdf}
                  className="hidden"
                />
              </label>
              {pdfObjectUrl && (
                <button
                  type="button"
                  onClick={() => setShowPdfPreview((v) => !v)}
                  className="inline-flex items-center gap-1 rounded border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448] cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>{showPdfPreview ? 'بستن پیش‌نمایش' : 'نمایش فایل مرجع'}</span>
                </button>
              )}
            </div>
          </div>

          {pdfUploadError && (
            <div className="text-[11px] text-[#9E3B3B]">{pdfUploadError}</div>
          )}

          {attachedRefFile && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E2DDD0] bg-[#FFFFFF] px-3 py-2 text-[11px]">
              <span className="font-medium text-[#243B5A]">فایل متصل‌شده: {attachedRefFile.fileName}</span>
              <label className="inline-flex items-center gap-1.5 font-medium text-[#2D6A4F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isVerifiedForBinding}
                  onChange={(e) => setIsVerifiedForBinding(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#2D6A4F]"
                />
                <span>محتوای فرم با فایل مرجع تطبیق و برای پیوند فیلدها تأیید شده است</span>
              </label>
            </div>
          )}

          {showPdfPreview && pdfObjectUrl && (
            <div className="overflow-hidden rounded border border-[#CEC7B6] bg-[#FFFFFF]">
              {originalFileMimeType.startsWith('image/') ? (
                <img
                  src={pdfObjectUrl}
                  alt={attachedRefFile?.fileName || 'تصویر مرجع فرم'}
                  className="mx-auto max-h-72 object-contain"
                />
              ) : (
                <iframe
                  src={pdfObjectUrl}
                  title="پیش‌نمایش فایل مرجع PDF"
                  className="h-72 w-full border-0"
                />
              )}
            </div>
          )}
        </div>

        {alreadySaved && (
          <label className="flex items-center gap-2 border border-[#E2DDD0] bg-[#FAF8F3] px-3 py-2 text-xs text-[#2B3033] cursor-pointer">
            <input
              type="checkbox"
              checked={saveAsNewVersion}
              onChange={(e) => setSaveAsNewVersion(e.target.checked)}
              className="h-4 w-4 accent-[#243B5A]"
            />
            <span>
              ذخیره به‌عنوان نسخه جدید (نسخه {toPersianDigits(initial.version + 1)}) تا نسخه قبلی و سوابق آن حفظ شوند
            </span>
          </label>
        )}

        <div className="space-y-2 border-t border-[#E2DDD0] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#243B5A]">
              ساختار، ترتیب بخش‌ها و اتصال فیلدها به سامانه ({toPersianDigits(blocks.length)} مورد)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { kind: 'heading', label: '+ عنوان' },
                  { kind: 'field', label: '+ فیلد' },
                  { kind: 'table', label: '+ جدول' },
                  { kind: 'text', label: '+ متن' },
                  { kind: 'divider', label: '+ جداکننده' },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.kind}
                  type="button"
                  onClick={() => addBlock(btn.kind)}
                  className="border border-[#CEC7B6] bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#2B3033] hover:bg-[#ECE7DA] cursor-pointer"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {blocks.map((blk, idx) => {
              const bSource = blk.bindingSource ?? 'manual';
              const matchingPaths = CANONICAL_BINDING_CATALOG.filter(
                (item) => item.source === bSource
              );
              return (
                <div
                  key={blk.id}
                  className="space-y-2 border border-[#E2DDD0] bg-[#FAF8F3] p-3"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveBlock(idx, -1)}
                        className="border border-[#D4CEBF] bg-[#FFFFFF] p-1 text-[#5B6268] hover:text-[#243B5A] cursor-pointer"
                        title="انتقال به بالا"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBlock(idx, 1)}
                        className="border border-[#D4CEBF] bg-[#FFFFFF] p-1 text-[#5B6268] hover:text-[#243B5A] cursor-pointer"
                        title="انتقال به پایین"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex-1 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        value={blk.label}
                        onChange={(e) => updateBlock(blk.id, { label: e.target.value })}
                        className="border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1 text-xs sm:col-span-2"
                        placeholder="عنوان بخش یا فیلد"
                      />
                      {blk.kind === 'field' ? (
                        <select
                          value={blk.fieldType ?? 'text'}
                          onChange={(e) =>
                            updateBlock(blk.id, { fieldType: e.target.value as FormFieldType })
                          }
                          className="border border-[#CEC7B6] bg-[#FFFFFF] px-2 py-1 text-xs"
                        >
                          <option value="text">متن کوتاه</option>
                          <option value="textarea">متن چندخطی</option>
                          <option value="number">عدد</option>
                          <option value="currency">مبلغ (ریال)</option>
                          <option value="date">تاریخ</option>
                          <option value="checkbox">تیک تأیید</option>
                          <option value="select">فهرست انتخابی</option>
                        </select>
                      ) : (
                        <div className="flex items-center text-[11px] text-[#7C8287]">
                          نوع:{' '}
                          {blk.kind === 'heading'
                            ? 'عنوان بخش'
                            : blk.kind === 'table'
                              ? 'جدول قابل تکمیل'
                              : blk.kind === 'divider'
                                ? 'خط جداکننده'
                                : blk.kind === 'field-row'
                                  ? `ردیف دوتایی (${toPersianDigits(blk.rowFields?.length ?? 0)} فیلد)`
                                  : blk.kind === 'inline-paragraph'
                                    ? `متن با جای خالی (${toPersianDigits(blk.inlineFields?.length ?? 0)} مورد)`
                                    : blk.kind === 'signature-row'
                                      ? `ردیف امضا (${toPersianDigits(blk.signatureColumns?.length ?? 0)} ستون)`
                                      : 'متن ثابت'}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setBlocks((prev) => prev.filter((b) => b.id !== blk.id))}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6268] hover:border-[#B43E3E] hover:text-[#B43E3E] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {blk.kind === 'field' && (
                    <div className="grid grid-cols-1 gap-2 border-t border-[#E8E5DE] pt-2 sm:grid-cols-4 items-center">
                      <div>
                        <label className="mb-0.5 block text-[10.5px] text-[#5B6573]">منبع تغذیه فیلد</label>
                        <select
                          value={bSource}
                          onChange={(e) => {
                            const nextSrc = e.target.value as FormDataBindingSource;
                            const firstPath =
                              CANONICAL_BINDING_CATALOG.find((item) => item.source === nextSrc)?.path ??
                              '';
                            updateBlock(blk.id, {
                              bindingSource: nextSrc,
                              bindingPath: nextSrc === 'manual' || nextSrc === 'calculated' ? undefined : firstPath,
                            });
                          }}
                          className="w-full border border-[#CEC7B6] bg-[#FFFFFF] px-2 py-1 text-[11px]"
                        >
                          <option value="manual">ورود دستی توسط کاربر</option>
                          <option value="project">پرونده پروژه</option>
                          <option value="contract">اطلاعات قرارداد</option>
                          <option value="budget">بانک بودجه و اعتبارات</option>
                          <option value="statement">صورت‌وضعیت</option>
                          <option value="payment">پرداخت‌ها و مانده</option>
                          <option value="person">بانک اشخاص</option>
                          <option value="calculated">فرمول محاسباتی</option>
                          <option value="fixed">مقدار ثابت / تاریخ روز</option>
                        </select>
                      </div>

                      {bSource !== 'manual' && (
                        <div className="sm:col-span-2">
                          {bSource === 'calculated' ? (
                            <div>
                              <label className="mb-0.5 block text-[10.5px] text-[#5B6573]">عبارت فرمول</label>
                              <input
                                type="text"
                                dir="ltr"
                                value={blk.formulaExpression ?? ''}
                                onChange={(e) =>
                                  updateBlock(blk.id, { formulaExpression: e.target.value })
                                }
                                placeholder="contract.modifiedAmount - payment.confirmedPaidTotal"
                                className="w-full border border-[#CEC7B6] bg-[#FFFFFF] px-2 py-1 text-[11px]"
                              />
                            </div>
                          ) : bSource === 'fixed' ? (
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label className="mb-0.5 block text-[10.5px] text-[#5B6573]">نوع ثابت</label>
                                <select
                                  value={blk.bindingPath ?? 'fixed.today'}
                                  onChange={(e) =>
                                    updateBlock(blk.id, { bindingPath: e.target.value })
                                  }
                                  className="w-full border border-[#CEC7B6] bg-[#FFFFFF] px-2 py-1 text-[11px]"
                                >
                                  <option value="fixed.today">تاریخ روز (خودکار)</option>
                                  <option value="fixed.custom">مقدار ثابت دلخواه</option>
                                </select>
                              </div>
                              {blk.bindingPath === 'fixed.custom' && (
                                <div>
                                  <label className="mb-0.5 block text-[10.5px] text-[#5B6573]">متن ثابت</label>
                                  <input
                                    type="text"
                                    value={blk.fixedValue ?? ''}
                                    onChange={(e) =>
                                      updateBlock(blk.id, { fixedValue: e.target.value })
                                    }
                                    className="w-full border border-[#CEC7B6] bg-[#FFFFFF] px-2 py-1 text-[11px]"
                                  />
                                </div>
                              )}
                            </div>
                          ) : (
                            <div>
                              <label className="mb-0.5 block text-[10.5px] text-[#5B6573]">مسیر داده متصل</label>
                              <select
                                value={blk.bindingPath ?? ''}
                                onChange={(e) =>
                                  updateBlock(blk.id, { bindingPath: e.target.value })
                                }
                                className="w-full border border-[#CEC7B6] bg-[#FFFFFF] px-2 py-1 text-[11px]"
                              >
                                <option value="">— انتخاب فیلد سامانه —</option>
                                {matchingPaths.map((opt) => (
                                  <option key={opt.path} value={opt.path}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      )}

                      {bSource !== 'manual' && (
                        <label className="inline-flex items-center gap-1.5 pt-3 text-[11px] text-[#263448] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={blk.allowManualOverride !== false}
                            onChange={(e) =>
                              updateBlock(blk.id, { allowManualOverride: e.target.checked })
                            }
                            className="h-3.5 w-3.5 accent-[#243B5A]"
                          />
                          <span>اجازه ویرایش دستی</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[#E2DDD0] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="border border-[#CEC7B6] px-4 py-2 text-xs cursor-pointer"
          >
            انصراف
          </button>
          <button
            type="submit"
            className="border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
          >
            ذخیره قالب فرم
          </button>
        </div>
      </form>
    </FloatingWindow>
  );
};

const FormFillerWindow: React.FC<{
  template: FormTemplate;
  initialSubmission: FormSubmission | null;
  defaultProjectId?: string;
  defaultStatementId?: string;
  store: AppStore;
  onClose: () => void;
  onSaved: () => void;
}> = ({
  template,
  initialSubmission,
  defaultProjectId,
  defaultStatementId,
  store,
  onClose,
  onSaved,
}) => {
  const isNew = !initialSubmission;
  const submissionId = useMemo(
    () => initialSubmission?.id ?? generateId('sub'),
    [initialSubmission]
  );
  const activeTemplateBlocks =
    initialSubmission?.templateSnapshot?.blocks ?? template.blocks;
  const [projectId, setProjectId] = useState(
    initialSubmission?.projectId ?? defaultProjectId ?? ''
  );
  const [statementId, setStatementId] = useState(
    initialSubmission?.statementId ?? defaultStatementId ?? ''
  );
  const computeAutoSysCode = (targetProjId: string) => {
    const proj = targetProjId ? store.projects.find((p) => p.id === targetProjId) : undefined;
    return generateSystemDocumentNumber({
      project: proj,
      categoryOrCode: template.code || inferArchiveCategoryForFormTemplate(template),
      existingDocuments: store.documents,
      existingFormSubmissions: store.formSubmissions,
      excludeId: submissionId,
    });
  };
  const [sysCodeManuallyEdited, setSysCodeManuallyEdited] = useState(
    Boolean(initialSubmission?.systemDocumentNumber)
  );
  const [systemDocumentNumber, setSystemDocumentNumber] = useState(
    initialSubmission?.systemDocumentNumber ??
      computeAutoSysCode(initialSubmission?.projectId ?? defaultProjectId ?? '')
  );
  const [submissionNumber, setSubmissionNumber] = useState(
    initialSubmission?.submissionNumber ?? `${template.code}-${Math.floor(10 + Math.random() * 89)}`
  );
  const [submissionDate, setSubmissionDate] = useState(
    initialSubmission?.submissionDate ?? todayIsoDate()
  );
  const [status, setStatus] = useState<FormSubmission['status']>(
    initialSubmission?.status ?? 'پیش‌نویس'
  );
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const base: Record<string, unknown> = { ...(initialSubmission?.values ?? {}) };
    for (const blk of activeTemplateBlocks) {
      if (
        blk.kind === 'table' &&
        blk.fieldKey &&
        blk.defaultRows &&
        blk.defaultRows.length > 0 &&
        (!Array.isArray(base[blk.fieldKey]) || (base[blk.fieldKey] as unknown[]).length === 0)
      ) {
        base[blk.fieldKey] = blk.defaultRows.map((row) => ({ ...row }));
      }
    }
    return base;
  });
  const [provenanceMap, setProvenanceMap] = useState<Record<string, DataProvenance>>({});
  const [overrideLogs, setOverrideLogs] = useState<OverrideAuditEntry[]>(
    initialSubmission?.overrideLogs ?? []
  );
  const [signatures, setSignatures] = useState<SignatureSnapshot[]>(
    initialSubmission?.signatures ?? []
  );
  const [attachmentIds, setAttachmentIds] = useState<string[]>(
    initialSubmission?.attachmentIds ?? []
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [syncToArchive, setSyncToArchive] = useState(true);
  const [bindingNotice, setBindingNotice] = useState('');
  const [exportError, setExportError] = useState('');

  useEffect(() => {
    if (!isNew || sysCodeManuallyEdited) return;
    setSystemDocumentNumber(computeAutoSysCode(projectId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, projectId, sysCodeManuallyEdited]);

  const existingAttachments = store.attachments.filter(
    (a) => a.formSubmissionId === submissionId || attachmentIds.includes(a.id)
  );

  const projectStatements = useMemo(
    () =>
      store.progressStatements.filter(
        (s) => !projectId || s.projectId === projectId
      ),
    [store.progressStatements, projectId]
  );

  const runBindingSync = (
    targetProjId: string,
    targetStmtId: string,
    baseValues: Record<string, unknown>,
    showMessage = false
  ) => {
    const project = store.projects.find((p) => p.id === targetProjId);
    const budget = project
      ? store.budgets.find((b) => b.projectId === project.id)
      : undefined;
    const statement = store.progressStatements.find((s) => s.id === targetStmtId);
    const result = resolveFormTemplateBindings(
      { ...template, blocks: activeTemplateBlocks },
      {
        project,
        budget,
        statements: store.progressStatements,
        statement,
        payments: store.payments,
        people: store.people,
        existingValues: baseValues,
      }
    );
    setValues(result.values);
    setProvenanceMap(result.provenanceMap);
    if (showMessage) {
      setBindingNotice(
        result.resolvedCount > 0
          ? `${toPersianDigits(result.resolvedCount)} فیلد متصل به‌صورت خودکار از پرونده پروژه/صورت‌وضعیت بازخوانی شد.`
          : 'فیلد متصل به داده‌های سامانه در این قالب یافت نشد یا پروژه‌ای انتخاب نشده است.'
      );
    }
  };

  useEffect(() => {
    if (!isNew) return;
    runBindingSync(projectId, statementId, values, false);
    // Run automatically when new form launches or linked project/statement switches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, projectId, statementId]);

  const setFieldValue = (blk: FormSectionBlock, val: unknown) => {
    const key = blk.fieldKey;
    if (!key) return;
    const prevVal = values[key];
    setValues((prev) => ({ ...prev, [key]: val }));
    if (provenanceMap[key] && String(prevVal ?? '') !== String(val ?? '')) {
      const entry = createOverrideAuditEntry({
        fieldKey: key,
        fieldLabel: blk.label,
        previousValue: String(prevVal ?? ''),
        newValue: String(val ?? ''),
        source: provenanceMap[key].sourceLabel,
        reason: 'ویرایش دستی فیلد متصل به سامانه توسط کاربر',
        confirmer: store.settings.deviceName,
      });
      setOverrideLogs((prev) => {
        const filtered = prev.filter((item) => item.fieldKey !== key);
        return [...filtered, entry];
      });
    }
  };

  const getTableRows = (key: string): Array<Record<string, string>> => {
    const existing = values[key];
    return Array.isArray(existing) ? (existing as Array<Record<string, string>>) : [];
  };

  const addTableRow = (key: string) => {
    setValues((prev) => ({ ...prev, [key]: [...getTableRows(key), {}] }));
  };

  const updateTableCell = (key: string, rowIdx: number, colKey: string, val: string) => {
    const rows = [...getTableRows(key)];
    rows[rowIdx] = { ...(rows[rowIdx] ?? {}), [colKey]: val };
    setValues((prev) => ({ ...prev, [key]: rows }));
  };

  const removeTableRow = (key: string, rowIdx: number) => {
    const rows = getTableRows(key).filter((_, idx) => idx !== rowIdx);
    setValues((prev) => ({ ...prev, [key]: rows }));
  };

  const buildCurrentSubmission = (finalAttachmentIds = attachmentIds): FormSubmission => {
    const now = new Date().toISOString();
    const finalSysCode = systemDocumentNumber.trim() || computeAutoSysCode(projectId);
    return {
      id: submissionId,
      templateId: template.id,
      templateCode: template.code,
      templateTitle: initialSubmission?.templateSnapshot?.title ?? template.title,
      templateVersion: initialSubmission?.templateVersion ?? template.version,
      templateSnapshot: initialSubmission?.templateSnapshot ?? {
        id: template.id,
        code: template.code,
        title: template.title,
        version: template.version,
        documentKind: template.documentKind,
        blocks: template.blocks,
      },
      projectId: projectId || undefined,
      statementId: statementId || undefined,
      systemDocumentNumber: finalSysCode,
      submissionNumber: submissionNumber.trim(),
      submissionDate,
      values,
      signatures,
      attachmentIds: finalAttachmentIds.length > 0 ? finalAttachmentIds : undefined,
      overrideLogs: overrideLogs.length > 0 ? overrideLogs : undefined,
      status,
      isSample: false,
      createdAt: initialSubmission?.createdAt ?? now,
      updatedAt: now,
      updatedByDevice: store.settings.deviceId,
    };
  };

  const buildLivePayload = (): ExportTablePayload => {
    const sub = buildCurrentSubmission();
    const summaryRows: Array<{ label: string; value: string }> = [
      { label: 'شماره فرم', value: sub.submissionNumber || '—' },
      { label: 'تاریخ ثبت', value: formatJalaliDate(sub.submissionDate) },
      { label: 'نسخه قالب', value: `نسخه ${toPersianDigits(sub.templateVersion)}` },
      { label: 'وضعیت', value: sub.status },
    ];
    const proj = store.projects.find((p) => p.id === sub.projectId);
    if (proj) summaryRows.push({ label: 'پروژه مرتبط', value: `${proj.code} — ${proj.title}` });
    const stmt = store.progressStatements.find((s) => s.id === sub.statementId);
    if (stmt) {
      summaryRows.push({
        label: 'صورت‌وضعیت مرتبط',
        value: `شماره ${toPersianDigits(stmt.statementNumber)} (${stmt.statementType})`,
      });
    }

    const headers: string[] = [];
    const rows: string[][] = [];
    const narrativeParagraphs: string[] = [];
    const synthesizedSignatures: SignatureSnapshot[] = [...sub.signatures];
    let notes = '';
    for (const blk of activeTemplateBlocks) {
      if (blk.kind === 'field' && blk.fieldKey) {
        const val = sub.values[blk.fieldKey];
        if (blk.fieldType === 'textarea') {
          notes += `${blk.label}: ${String(val ?? '—')}\n`;
        } else {
          summaryRows.push({
            label: blk.label,
            value: formatBlockFieldValueForExport(blk.fieldType, val),
          });
        }
      } else if (blk.kind === 'field-row' && blk.rowFields) {
        for (const rf of blk.rowFields) {
          if (rf.rangeEndKey) {
            const fromTxt = formatBlockFieldValueForExport(rf.fieldType, sub.values[rf.key]);
            const toTxt = formatBlockFieldValueForExport(rf.fieldType, sub.values[rf.rangeEndKey]);
            summaryRows.push({
              label: rf.label,
              value: `${fromTxt} ${rf.rangeEndLabel || 'تا'} ${toTxt}`,
            });
          } else {
            summaryRows.push({
              label: rf.label,
              value: formatBlockFieldValueForExport(rf.fieldType, sub.values[rf.key]),
            });
          }
        }
      } else if (blk.kind === 'inline-paragraph') {
        narrativeParagraphs.push(interpolateInlineParagraphForExport(blk, sub.values));
      } else if (blk.kind === 'text' && blk.content) {
        narrativeParagraphs.push(blk.content);
      } else if (blk.kind === 'signature-row' && blk.signatureColumns) {
        for (const sc of blk.signatureColumns) {
          const enteredName = String(sub.values[sc.key] ?? sc.defaultName ?? '').trim();
          if (sub.signatures.length === 0) {
            synthesizedSignatures.push({
              id: sc.key,
              snapshotRoleTitle: sc.roleTitle,
              snapshotFullName: enteredName || sc.subtitle || 'اسم و امضاء',
              comment: '',
              isSignedConfirmed: Boolean(enteredName),
            });
          }
        }
      } else if (blk.kind === 'table' && blk.fieldKey && blk.columns && headers.length === 0) {
        headers.push(...blk.columns.map((c) => c.label));
        const tableRows = (sub.values[blk.fieldKey] as Array<Record<string, string>>) ?? [];
        for (const tr of tableRows) {
          rows.push(blk.columns.map((c) => String(tr[c.key] ?? '—')));
        }
      }
    }

    return {
      title: sub.templateTitle,
      documentNumber: sub.submissionNumber,
      date: sub.submissionDate,
      letterhead: store.settings.letterhead,
      summaryRows,
      narrativeParagraphs: narrativeParagraphs.length > 0 ? narrativeParagraphs : undefined,
      headers,
      rows,
      notes: notes.trim() || undefined,
      signatures: synthesizedSignatures,
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const batch = await confirmBatch(
      {
        kind: isNew ? 'create' : 'update',
        title: isNew ? 'تأیید ثبت فرم تکمیل‌شده' : 'تأیید تغییر فرم تکمیل‌شده',
        message: isNew
          ? `آیا ثبت فرم «${template.title}»${pendingFiles.length > 0 ? ` همراه با ${toPersianDigits(pendingFiles.length)} فایل پیوست` : ''} را تأیید می‌کنید؟`
          : `آیا اعمال تغییرات در فرم «${template.title}» را تأیید می‌کنید؟`,
      },
      async () => {
        const archiveDocId = `doc_fsub_${submissionId}`;
        const finalSysCode = systemDocumentNumber.trim() || computeAutoSysCode(projectId);
        const nextAttIds = new Set<string>(attachmentIds);

        for (const file of pendingFiles) {
          const savedAtt = await store.addAttachment(file, {
            projectId: projectId || undefined,
            formSubmissionId: submissionId,
            documentId: syncToArchive ? archiveDocId : undefined,
            documentType: template.title,
            documentNumber: finalSysCode || submissionNumber.trim() || undefined,
            documentDate: submissionDate,
          });
          nextAttIds.add(savedAtt.id);
        }

        const mergedAttIds = Array.from(nextAttIds);
        setAttachmentIds(mergedAttIds);
        setPendingFiles([]);

        const sub = buildCurrentSubmission(mergedAttIds);
        await store.saveFormSubmission(sub, isNew);

        if (syncToArchive) {
          const existingArchiveDoc = store.documents.find((d) => d.id === archiveDocId);
          const linkedProj = projectId ? store.projects.find((p) => p.id === projectId) : undefined;
          const now = new Date().toISOString();
          const archiveDoc: DocumentItem = {
            id: archiveDocId,
            category: inferArchiveCategoryForFormTemplate(template),
            systemDocumentNumber: sub.systemDocumentNumber,
            documentNumber: sub.submissionNumber,
            date: sub.submissionDate,
            subject: linkedProj
              ? `${sub.templateTitle} — ${linkedProj.title}`
              : sub.templateTitle,
            senderOrReceiver: linkedProj?.contractor || linkedProj?.client || '',
            projectId: sub.projectId,
            formSubmissionId: sub.id,
            summary: `ثبت‌شده از بخش فرم‌ساز (${template.code}) · وضعیت: ${sub.status}${
              mergedAttIds.length > 0
                ? ` · ${toPersianDigits(mergedAttIds.length)} فایل پیوست`
                : ''
            }`,
            status: sub.status === 'تأییدشده' ? 'بایگانی‌شده' : 'جاری',
            attachmentIds: mergedAttIds,
            signatures: sub.signatures,
            isSample: false,
            createdAt: existingArchiveDoc?.createdAt ?? now,
            updatedAt: now,
            updatedByDevice: store.settings.deviceId,
          };
          await store.saveDocument(archiveDoc, !existingArchiveDoc);
        }
      }
    );
    if (!batch.confirmed) return;

    onSaved();
  };

  return (
    <FloatingWindow
      title={`تکمیل فرم: ${template.title} (نسخه ${toPersianDigits(template.version)})`}
      onClose={onClose}
      width={900}
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <div className="mb-1 flex items-center justify-between gap-1">
              <label className="text-[11px] font-semibold text-[#1D3250]">
                کد ثبت اختصاصی سامانه
              </label>
              <button
                type="button"
                onClick={() => {
                  setSysCodeManuallyEdited(false);
                  setSystemDocumentNumber(computeAutoSysCode(projectId));
                }}
                className="inline-flex items-center gap-0.5 text-[10px] text-[#243B5A] hover:underline cursor-pointer"
                title="تولید خودکار از پرونده"
              >
                <RefreshCw className="h-2.5 w-2.5" />
                <span>خودکار</span>
              </button>
            </div>
            <input
              type="text"
              dir="ltr"
              value={systemDocumentNumber}
              onChange={(e) => {
                setSysCodeManuallyEdited(true);
                setSystemDocumentNumber(e.target.value);
              }}
              className="w-full rounded border border-[#BAC9DC] bg-[#FFFFFF] px-2.5 py-1.5 text-right text-xs font-semibold tabular-nums text-[#1D3250]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#5B6268]">شماره فرم / اتوماسیون</label>
            <input
              type="text"
              value={submissionNumber}
              onChange={(e) => setSubmissionNumber(e.target.value)}
              className="w-full rounded border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#5B6268]">تاریخ</label>
            <JalaliDateInput
              value={submissionDate}
              onChange={setSubmissionDate}
              required
              compact
              className="bg-[#FFFFFF]"
              ariaLabel="تاریخ ثبت فرم شمسی"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#5B6268]">پروژه مرتبط</label>
            <select
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setStatementId('');
              }}
              className="w-full rounded border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="">عمومی / بدون پروژه</option>
              {store.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[#5B6268]">وضعیت فرم</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as FormSubmission['status'])}
              className="w-full rounded border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
            >
              <option value="پیش‌نویس">پیش‌نویس</option>
              <option value="تکمیل‌شده">تکمیل‌شده</option>
              <option value="تأییدشده">تأییدشده</option>
            </select>
          </div>
          {projectStatements.length > 0 && (
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-[11px] text-[#5B6268]">صورت‌وضعیت مرتبط (اختیاری)</label>
              <select
                value={statementId}
                onChange={(e) => setStatementId(e.target.value)}
                className="w-full rounded border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
              >
                <option value="">بدون صورت‌وضعیت</option>
                {projectStatements.map((s) => (
                  <option key={s.id} value={s.id}>
                    شماره {toPersianDigits(s.statementNumber)} ({s.statementType})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E2DDD0] bg-[#FFFFFF] px-3 py-2 text-xs">
          <div className="text-[11px] text-[#5B6573]">
            {bindingNotice ||
              'فیلدهای متصل به پرونده پروژه، قرارداد، بودجه یا صورت‌وضعیت با انتخاب پروژه به‌صورت خودکار تغذیه می‌شوند.'}
          </div>
          <button
            type="button"
            onClick={() => runBindingSync(projectId, statementId, values, true)}
            className="inline-flex items-center gap-1 rounded border border-[#243B5A]/40 bg-[#FAF8F3] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            <span>بازخوانی خودکار از پرونده</span>
          </button>
        </div>

        {exportError && (
          <div role="alert" className="rounded border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]">
            {exportError}
          </div>
        )}

        {/* Dynamic Ordered Form Blocks (Paper-Sheet Styling for Imported Word/Excel Templates) */}
        <div
          className={
            activeTemplateBlocks.some(
              (b) =>
                b.kind === 'inline-paragraph' ||
                b.kind === 'field-row' ||
                b.kind === 'signature-row'
            )
              ? 'mx-auto max-w-[860px] rounded-xl border border-[#2B3033] bg-[#FFFFFF] p-4 sm:p-6 shadow-[0_4px_18px_rgba(29,50,80,0.06)] space-y-3.5'
              : 'space-y-3.5'
          }
        >
          {activeTemplateBlocks.map((blk) => {
            if (blk.kind === 'heading') {
              const alignCls =
                blk.align === 'center'
                  ? 'text-center border-none pb-0.5 text-sm font-bold text-[#111827]'
                  : blk.align === 'left'
                    ? 'text-left text-xs font-bold text-[#111827]'
                    : 'border-b border-[#E2DDD0] pb-1.5 pt-2 text-sm font-semibold text-[#243B5A]';
              return (
                <h4 key={blk.id} className={alignCls}>
                  {blk.label}
                </h4>
              );
            }
            if (blk.kind === 'divider') {
              return (
                <div
                  key={blk.id}
                  className="border-t border-[#1F2937]/30 pt-2 text-[11px] font-medium text-[#5B6268]"
                >
                  {blk.label}
                </div>
              );
            }
            if (blk.kind === 'text') {
              return (
                <p
                  key={blk.id}
                  className={`text-xs leading-7 text-[#1F2937] ${
                    blk.align === 'center' ? 'text-center' : blk.align === 'left' ? 'text-left' : 'text-justify'
                  }`}
                >
                  {blk.content || blk.label}
                </p>
              );
            }
            if (blk.kind === 'field-row' && blk.rowFields) {
              return (
                <div
                  key={blk.id}
                  className="grid grid-cols-1 gap-x-6 gap-y-2.5 md:grid-cols-2 text-xs"
                >
                  {blk.rowFields.map((rf) => {
                    const val = values[rf.key];
                    if (rf.rangeEndKey) {
                      return (
                        <div key={rf.key} className="flex flex-wrap items-center gap-1.5">
                          <label className="shrink-0 font-bold text-[#111827]">{rf.label}:</label>
                          {rf.fieldType === 'date' ? (
                            <>
                              <div className="w-[120px]">
                                <JalaliDateInput
                                  compact
                                  value={String(val ?? '')}
                                  onChange={(nextIso) =>
                                    setValues((prev) => ({ ...prev, [rf.key]: nextIso }))
                                  }
                                  placeholder="از تاریخ"
                                />
                              </div>
                              <span className="font-semibold">{rf.rangeEndLabel || 'تا'}</span>
                              <div className="w-[120px]">
                                <JalaliDateInput
                                  compact
                                  value={String(values[rf.rangeEndKey] ?? '')}
                                  onChange={(nextIso) =>
                                    setValues((prev) => ({ ...prev, [rf.rangeEndKey!]: nextIso }))
                                  }
                                  placeholder="تا تاریخ"
                                />
                              </div>
                            </>
                          ) : (
                            <>
                              <input
                                type="text"
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  setValues((prev) => ({ ...prev, [rf.key]: e.target.value }))
                                }
                                placeholder="از..."
                                className="w-28 border-b border-dashed border-[#6D7C90] bg-[#FAF8F3] px-2 py-0.5 text-xs focus:border-[#243B5A] focus:outline-none"
                              />
                              <span className="font-semibold">{rf.rangeEndLabel || 'تا'}</span>
                              <input
                                type="text"
                                value={String(values[rf.rangeEndKey] ?? '')}
                                onChange={(e) =>
                                  setValues((prev) => ({
                                    ...prev,
                                    [rf.rangeEndKey!]: e.target.value,
                                  }))
                                }
                                placeholder="تا..."
                                className="w-28 border-b border-dashed border-[#6D7C90] bg-[#FAF8F3] px-2 py-0.5 text-xs focus:border-[#243B5A] focus:outline-none"
                              />
                            </>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div key={rf.key} className="flex items-start gap-2">
                        <label className="shrink-0 pt-1 font-bold text-[#111827]">{rf.label}:</label>
                        <div className="flex-1 min-w-0">
                          {rf.fieldType === 'currency' ? (
                            <MoneyInput
                              compact
                              value={String(val ?? '')}
                              onValueChange={(_num, cleanStr) =>
                                setValues((prev) => ({ ...prev, [rf.key]: cleanStr }))
                              }
                              placeholder={rf.placeholder || 'مبلغ (ریال)'}
                              className="w-full border-b border-dashed border-[#6D7C90] bg-[#FAF8F3] px-2 py-0.5 text-xs focus:border-[#243B5A] focus:outline-none"
                            />
                          ) : rf.fieldType === 'date' ? (
                            <JalaliDateInput
                              compact
                              value={String(val ?? '')}
                              onChange={(nextIso) =>
                                setValues((prev) => ({ ...prev, [rf.key]: nextIso }))
                              }
                              placeholder={rf.placeholder || 'تاریخ شمسی'}
                            />
                          ) : rf.fieldType === 'number' ? (
                            <CleanNumericInput
                              compact
                              allowDecimal
                              value={String(val ?? '')}
                              onValueChange={(_num, cleanStr) =>
                                setValues((prev) => ({ ...prev, [rf.key]: cleanStr }))
                              }
                              placeholder={rf.placeholder || ''}
                              className="w-full border-b border-dashed border-[#6D7C90] bg-[#FAF8F3] px-2 py-0.5 text-xs focus:border-[#243B5A] focus:outline-none"
                            />
                          ) : (
                            <input
                              type="text"
                              value={String(val ?? '')}
                              onChange={(e) =>
                                setValues((prev) => ({ ...prev, [rf.key]: e.target.value }))
                              }
                              placeholder={rf.placeholder || 'تکمیل کنید'}
                              className="w-full border-b border-dashed border-[#6D7C90] bg-[#FAF8F3] px-2 py-0.5 text-xs focus:border-[#243B5A] focus:outline-none"
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            }
            if (blk.kind === 'inline-paragraph' && blk.content) {
              const specMap = new Map<string, FormInlineFieldSpec>(
                (blk.inlineFields ?? []).map((f) => [f.key, f])
              );
              const parts = blk.content.split(/(\{\{[^}]+\}\})/g);
              const inlineNumericWords = (blk.inlineFields ?? [])
                .filter((f) => f.fieldType === 'currency' || f.fieldType === 'number')
                .map((f) => {
                  const clean = sanitizeNumericInputString(String(values[f.key] ?? ''), {
                    allowDecimal: true,
                    allowNegative: true,
                  });
                  const parsed = clean && clean !== '-' ? Number(clean) : 0;
                  if (!Number.isFinite(parsed) || parsed === 0) return null;
                  const words =
                    f.fieldType === 'currency'
                      ? formatCurrencyWordsHelper(parsed, 'ریال')
                      : formatNumericWordsHelper(parsed);
                  if (!words) return null;
                  return { key: f.key, label: f.label, words };
                })
                .filter((item): item is { key: string; label: string; words: string } =>
                  Boolean(item)
                );
              return (
                <div
                  key={blk.id}
                  className="space-y-2 rounded-lg border border-[#ECE7DC] bg-[#FFFFFF] p-3"
                >
                  <div className="text-xs leading-8 text-justify text-[#1F2937]">
                    {parts.map((part, pIdx) => {
                      const tokenMatch = part.match(/^\{\{([^}]+)\}\}$/);
                      if (!tokenMatch) {
                        return <React.Fragment key={pIdx}>{part}</React.Fragment>;
                      }
                      const key = tokenMatch[1];
                      const spec = specMap.get(key);
                      const val = values[key];
                      if (spec?.fieldType === 'select' && spec.options && spec.options.length > 0) {
                        return (
                          <span
                            key={key}
                            className="inline-flex flex-wrap items-center gap-3 mx-1.5 rounded border border-[#E2DDD0] bg-[#FAF8F3] px-2.5 py-0.5 align-middle"
                          >
                            {spec.options.map((opt) => (
                              <label
                                key={opt}
                                className="inline-flex items-center gap-1 font-semibold text-[#1D3250] cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={val === opt}
                                  onChange={() =>
                                    setValues((prev) => ({
                                      ...prev,
                                      [key]: prev[key] === opt ? '' : opt,
                                    }))
                                  }
                                  className="h-3.5 w-3.5 accent-[#243B5A]"
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                          </span>
                        );
                      }
                      if (spec?.fieldType === 'currency') {
                        return (
                          <MoneyInput
                            key={key}
                            inline
                            showWords={false}
                            value={String(val ?? '')}
                            onValueChange={(_num, cleanStr) =>
                              setValues((prev) => ({ ...prev, [key]: cleanStr }))
                            }
                            placeholder={spec.placeholder || 'مبلغ'}
                            className="mx-1 w-32 sm:w-36 border-b border-dashed border-[#6D7C90] bg-[#FAF8F3] px-2 py-0.5 text-xs font-semibold text-[#1D3250] focus:border-[#243B5A] focus:bg-[#EEF3F9] focus:outline-none rounded-t"
                          />
                        );
                      }
                      if (spec?.fieldType === 'number') {
                        return (
                          <CleanNumericInput
                            key={key}
                            inline
                            showWords={false}
                            allowDecimal
                            value={String(val ?? '')}
                            onValueChange={(_num, cleanStr) =>
                              setValues((prev) => ({ ...prev, [key]: cleanStr }))
                            }
                            placeholder={spec.placeholder || 'عدد'}
                            className="mx-1 w-28 sm:w-32 border-b border-dashed border-[#6D7C90] bg-[#FAF8F3] px-2 py-0.5 text-xs font-semibold text-[#1D3250] focus:border-[#243B5A] focus:bg-[#EEF3F9] focus:outline-none rounded-t"
                          />
                        );
                      }
                      if (spec?.fieldType === 'date') {
                        return (
                          <span key={key} className="inline-block w-32 align-middle mx-1">
                            <JalaliDateInput
                              compact
                              value={String(val ?? '')}
                              onChange={(nextIso) =>
                                setValues((prev) => ({ ...prev, [key]: nextIso }))
                              }
                              placeholder={spec.placeholder || 'تاریخ'}
                            />
                          </span>
                        );
                      }
                      const widthCls =
                        spec?.widthHint === 'lg'
                          ? 'w-56 sm:w-72'
                          : spec?.widthHint === 'md'
                            ? 'w-36 sm:w-44'
                            : 'w-28 sm:w-36';
                      return (
                        <input
                          key={key}
                          type="text"
                          value={String(val ?? '')}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          placeholder={spec?.placeholder || 'تکمیل کنید'}
                          className={`mx-1 ${widthCls} border-b border-dashed border-[#6D7C90] bg-[#FAF8F3] px-2 py-0.5 text-xs text-[#111827] focus:border-[#243B5A] focus:bg-[#EEF3F9] focus:outline-none rounded-t`}
                        />
                      );
                    })}
                  </div>
                  {inlineNumericWords.length > 0 && (
                    <div
                      dir="rtl"
                      className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[#F0ECE2] pt-1.5 text-[10.5px] leading-4 text-[#2D6A4F]"
                    >
                      {inlineNumericWords.map((item) => (
                        <span key={item.key}>
                          <strong className="font-semibold text-[#243B5A]">{item.label}:</strong>{' '}
                          {item.words}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            }
            if (blk.kind === 'signature-row' && blk.signatureColumns) {
              const cols = blk.signatureColumns;
              if (cols.length === 1) {
                const sc = cols[0];
                return (
                  <div key={blk.id} className="flex justify-end pt-2">
                    <div className="w-full sm:w-2/5 text-center space-y-1 text-xs">
                      <div className="font-bold text-[#111827]">{sc.roleTitle}</div>
                      <input
                        type="text"
                        value={String(values[sc.key] ?? sc.defaultName ?? '')}
                        onChange={(e) =>
                          setValues((prev) => ({ ...prev, [sc.key]: e.target.value }))
                        }
                        placeholder={sc.subtitle || 'اسم و امضاء'}
                        className="w-full max-w-[200px] mx-auto border-b border-dashed border-[#9CA3AF] bg-transparent px-2 py-0.5 text-center text-[11px] text-[#374151] focus:border-[#243B5A] focus:outline-none"
                      />
                    </div>
                  </div>
                );
              }
              return (
                <div
                  key={blk.id}
                  className={`grid grid-cols-1 gap-3 pt-2 text-center text-xs ${
                    cols.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
                  }`}
                >
                  {cols.map((sc) => (
                    <div key={sc.key} className="space-y-1">
                      <div className="font-bold text-[#111827]">{sc.roleTitle}</div>
                      <input
                        type="text"
                        value={String(values[sc.key] ?? sc.defaultName ?? '')}
                        onChange={(e) =>
                          setValues((prev) => ({ ...prev, [sc.key]: e.target.value }))
                        }
                        placeholder={sc.subtitle || 'اسم و امضاء'}
                        className="w-full max-w-[200px] mx-auto border-b border-dashed border-[#9CA3AF] bg-transparent px-2 py-0.5 text-center text-[11px] text-[#374151] focus:border-[#243B5A] focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              );
            }
            if (blk.kind === 'table' && blk.fieldKey && blk.columns) {
              const rows = getTableRows(blk.fieldKey);
              return (
                <div key={blk.id} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#2B3033]">{blk.label}</span>
                    <button
                      type="button"
                      onClick={() => addTableRow(blk.fieldKey!)}
                      className="inline-flex items-center gap-1 border border-[#243B5A] bg-[#FAF8F3] px-2.5 py-1 text-xs text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>افزودن ردیف</span>
                    </button>
                  </div>
                  <div className="overflow-x-auto border border-[#E2DDD0]">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="border-b border-[#E2DDD0] bg-[#F3EFE6] text-[#5B6268]">
                          {blk.columns.map((c) => (
                            <th key={c.key} className="px-2.5 py-2 font-medium">
                              {c.label}
                            </th>
                          ))}
                          <th className="w-10 px-2 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECE7DA]">
                        {rows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={blk.columns.length + 1}
                              className="p-3 text-center text-[#7C8287]"
                            >
                              ردیفی ثبت نشده است. دکمه «افزودن ردیف» را بزنید.
                            </td>
                          </tr>
                        ) : (
                          rows.map((r, rIdx) => (
                            <tr key={rIdx}>
                              {blk.columns!.map((c) => (
                                <td key={c.key} className="p-1.5">
                                  {c.type === 'currency' ? (
                                    <MoneyInput
                                      compact
                                      value={r[c.key] ?? ''}
                                      onValueChange={(_num, cleanStr) =>
                                        updateTableCell(blk.fieldKey!, rIdx, c.key, cleanStr)
                                      }
                                      className="w-full border border-[#D4CEBF] bg-[#FAF8F3] px-2 py-1 text-xs"
                                    />
                                  ) : c.type === 'number' ? (
                                    <CleanNumericInput
                                      compact
                                      allowDecimal
                                      value={r[c.key] ?? ''}
                                      onValueChange={(_num, cleanStr) =>
                                        updateTableCell(blk.fieldKey!, rIdx, c.key, cleanStr)
                                      }
                                      className="w-full border border-[#D4CEBF] bg-[#FAF8F3] px-2 py-1 text-xs"
                                    />
                                  ) : c.type === 'date' ? (
                                    <JalaliDateInput
                                      value={r[c.key] ?? ''}
                                      onChange={(nextIso) =>
                                        updateTableCell(blk.fieldKey!, rIdx, c.key, nextIso)
                                      }
                                      ariaLabel={`${c.label} ردیف ${rIdx + 1}`}
                                    />
                                  ) : (
                                    <input
                                      type="text"
                                      value={r[c.key] ?? ''}
                                      onChange={(e) =>
                                        updateTableCell(
                                          blk.fieldKey!,
                                          rIdx,
                                          c.key,
                                          toPersianDigits(e.target.value)
                                        )
                                      }
                                      className="w-full border border-[#D4CEBF] bg-[#FAF8F3] px-2 py-1 text-xs"
                                    />
                                  )}
                                </td>
                              ))}
                              <td className="p-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => removeTableRow(blk.fieldKey!, rIdx)}
                                  className="text-[#B43E3E] hover:underline cursor-pointer"
                                  title="حذف ردیف"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {blk.totalRowLabel && blk.columns.length >= 2 && (() => {
                        const currencyIdx = blk.columns!.findIndex((c) => c.type === 'currency');
                        const currencyCol = currencyIdx >= 0 ? blk.columns![currencyIdx] : null;
                        const sumVal = currencyCol
                          ? rows.reduce((acc, r) => {
                              const cleaned = sanitizeNumericInputString(
                                String(r[currencyCol.key] ?? ''),
                                { allowNegative: false, allowDecimal: false }
                              );
                              const n = cleaned ? Number(cleaned) : 0;
                              return acc + (Number.isFinite(n) ? n : 0);
                            }, 0)
                          : 0;
                        const mergeSpan =
                          currencyIdx >= 2 ? currencyIdx : Math.min(2, blk.columns!.length - 1);
                        return (
                          <tfoot>
                            <tr className="border-t-2 border-[#D4CEBF] bg-[#FAF8F3] font-bold text-[#1D3250]">
                              <td colSpan={mergeSpan} className="px-2.5 py-2 text-center">
                                {toPersianDigits(blk.totalRowLabel)}
                              </td>
                              {blk.columns!.slice(mergeSpan).map((col, relIdx) => {
                                const absIdx = mergeSpan + relIdx;
                                return (
                                  <td key={col.key} className="px-2.5 py-2 text-center tabular-nums">
                                    {absIdx === currencyIdx
                                      ? sumVal > 0
                                        ? formatAmount(sumVal)
                                        : '۰'
                                      : '—'}
                                  </td>
                                );
                              })}
                              <td />
                            </tr>
                          </tfoot>
                        );
                      })()}
                    </table>
                  </div>
                </div>
              );
            }
            if (blk.kind === 'field' && blk.fieldKey) {
              const val = values[blk.fieldKey];
              const provenance = provenanceMap[blk.fieldKey];
              const readOnlyBound =
                Boolean(blk.bindingSource && blk.bindingSource !== 'manual') &&
                blk.allowManualOverride === false;
              if (blk.fieldType === 'checkbox') {
                return (
                  <label key={blk.id} className="flex items-center gap-2 text-xs text-[#2B3033] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={readOnlyBound}
                      checked={Boolean(val)}
                      onChange={(e) => setFieldValue(blk, e.target.checked)}
                      className="h-4 w-4 accent-[#243B5A]"
                    />
                    <span>{blk.label}</span>
                  </label>
                );
              }
              return (
                <div key={blk.id}>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs text-[#5B6268]">
                      {blk.label} {blk.required ? '*' : ''}
                    </label>
                    {provenance && (
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-[#243B5A]">
                        <Link2 className="h-3 w-3" />
                        <span>تغذیه‌شده از: {provenance.sourceLabel}</span>
                      </span>
                    )}
                  </div>
                  {blk.fieldType === 'textarea' ? (
                    <textarea
                      rows={3}
                      required={blk.required}
                      readOnly={readOnlyBound}
                      value={String(val ?? '')}
                      onChange={(e) => setFieldValue(blk, e.target.value)}
                      className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                    />
                  ) : blk.fieldType === 'select' && blk.options ? (
                    <select
                      required={blk.required}
                      disabled={readOnlyBound}
                      value={String(val ?? '')}
                      onChange={(e) => setFieldValue(blk, e.target.value)}
                      className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                    >
                      <option value="">— انتخاب کنید —</option>
                      {blk.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : blk.fieldType === 'date' ? (
                    <JalaliDateInput
                      required={blk.required}
                      value={String(val ?? '')}
                      onChange={(nextIso) => setFieldValue(blk, nextIso)}
                      ariaLabel={`${blk.label} (شمسی)`}
                    />
                  ) : blk.fieldType === 'currency' ? (
                    <MoneyInput
                      required={blk.required}
                      readOnly={readOnlyBound}
                      value={String(val ?? '')}
                      onValueChange={(_num, cleanStr) => setFieldValue(blk, cleanStr)}
                      className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                    />
                  ) : blk.fieldType === 'number' ? (
                    <CleanNumericInput
                      allowDecimal
                      required={blk.required}
                      readOnly={readOnlyBound}
                      value={String(val ?? '')}
                      onValueChange={(_num, cleanStr) => setFieldValue(blk, cleanStr)}
                      className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                    />
                  ) : (
                    <input
                      type="text"
                      required={blk.required}
                      readOnly={readOnlyBound}
                      value={String(val ?? '')}
                      onChange={(e) => setFieldValue(blk, e.target.value)}
                      className="w-full border border-[#CEC7B6] bg-[#FAF8F3] px-3 py-2 text-sm"
                    />
                  )}
                </div>
              );
            }
            return null;
          })}
        </div>

        {/* Historical Signatures Section */}
        <SignatureBlockEditor
          signatures={signatures}
          people={store.people}
          onChange={setSignatures}
        />

        {/* Inline Form Attachments & Sync to Documents Archive */}
        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[#243B5A]">
                پیوست‌های فرم (تصویر، Word، Excel، PDF یا هر فایل دیگر)
              </div>
              <div className="text-[11px] text-[#5B6573]">
                فایل‌های الحاق‌شده همراه با این فرم در بایگانی «اسناد و مکاتبات» و پرونده پروژه ثبت می‌شوند.
              </div>
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>الحاق فایل پیوست</span>
              <input
                type="file"
                multiple
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  if (files.length > 0) setPendingFiles((prev) => [...prev, ...files]);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>

          {(existingAttachments.length > 0 || pendingFiles.length > 0) && (
            <div className="divide-y divide-[#E2DDD0] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
              {existingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#243B5A]" />
                    <span className="truncate font-medium text-[#263448]">{att.fileName}</span>
                    <span className="text-[10.5px] text-[#788290]">({formatFileSize(att.size)})</span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setAttachmentIds((prev) => prev.filter((id) => id !== att.id));
                      await store.deleteAttachment(att);
                    }}
                    className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                    title="حذف پیوست"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {pendingFiles.map((file, idx) => (
                <div
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs bg-[#F5F8FC]"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#2D6A4F]" />
                    <span className="truncate font-medium text-[#1D3250]">{file.name}</span>
                    <span className="text-[10.5px] text-[#2D6A4F]">
                      ({formatFileSize(file.size)} · جدید)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                    title="حذف از فهرست"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-[11px] font-medium text-[#243B5A] cursor-pointer">
            <input
              type="checkbox"
              checked={syncToArchive}
              onChange={(e) => setSyncToArchive(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#243B5A]"
            />
            <span>ثبت هم‌زمان این فرم و پیوست‌های آن در بخش «اسناد و مکاتبات»</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DDD0] pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <UnifiedReportExportMenu
              label="خروجی فرم"
              menuTitle="انتخاب قالب خروجی فرم"
              variant="secondary"
              size="sm"
              align="right"
              direction="up"
              items={[
                {
                  id: 'filler-pdf',
                  label: 'خروجی PDF (.pdf)',
                  description: 'ذخیره مستقیم فایل PDF رسمی فرم',
                  icon: <FileDown className="h-3.5 w-3.5" />,
                  tone: 'primary',
                  onClick: async () => {
                    setExportError('');
                    const outcome = await exportToPdfFile(
                      buildLivePayload(),
                      `form-${submissionNumber || template.code}`
                    );
                    if (!outcome.ok && !outcome.cancelled) {
                      setExportError(outcome.error || 'خروجی PDF فرم ذخیره نشد.');
                    }
                  },
                },
                {
                  id: 'filler-word',
                  label: 'خروجی Word (.docx)',
                  description: 'فایل قابل ویرایش راست‌چین با فونت رسمی',
                  icon: <FileText className="h-3.5 w-3.5" />,
                  tone: 'primary',
                  onClick: async () => {
                    setExportError('');
                    const fileSlug = `form-${submissionNumber || template.code}`;
                    const outcome = hasStructuredDocumentBlocks(activeTemplateBlocks)
                      ? await exportOrderedFormWordDocx(
                          template.title,
                          activeTemplateBlocks,
                          buildCurrentSubmission(),
                          fileSlug
                        )
                      : await exportToWordDocx(buildLivePayload(), fileSlug);
                    if (!outcome.ok && !outcome.cancelled) {
                      setExportError(outcome.error || 'خروجی Word فرم ذخیره نشد.');
                    }
                  },
                },
                {
                  id: 'filler-excel',
                  label: 'خروجی Excel (.xlsx)',
                  description: 'جدول ساختاریافته اکسل راست‌چین',
                  icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
                  tone: 'success',
                  onClick: async () => {
                    setExportError('');
                    const outcome = await exportToExcelXlsx(
                      buildLivePayload(),
                      `form-${submissionNumber || template.code}`
                    );
                    if (!outcome.ok && !outcome.cancelled) {
                      setExportError(outcome.error || 'خروجی Excel فرم ذخیره نشد.');
                    }
                  },
                },
                {
                  id: 'filler-print',
                  label: 'چاپ مستقیم (A4)',
                  description: 'ارسال فرم به پنجره چاپ',
                  icon: <Printer className="h-3.5 w-3.5" />,
                  onClick: async () => {
                    setExportError('');
                    const fileSlug = `form-${submissionNumber || template.code}`;
                    const outcome = hasStructuredDocumentBlocks(activeTemplateBlocks)
                      ? await printOrderedFormPdf(
                          template.title,
                          activeTemplateBlocks,
                          buildCurrentSubmission(),
                          fileSlug
                        )
                      : await exportToPdfPrint(buildLivePayload());
                    if (outcome && !outcome.ok && !outcome.cancelled) {
                      setExportError(outcome.error || 'آماده‌سازی نسخه قابل چاپ ناموفق بود.');
                    }
                  },
                },
                {
                  id: 'filler-json',
                  label: 'خروجی JSON داده',
                  description: 'ذخیره ساختار خام اطلاعات فرم',
                  icon: <Download className="h-3.5 w-3.5" />,
                  onClick: async () => {
                    setExportError('');
                    const outcome = await exportToJson(
                      buildCurrentSubmission(),
                      `form-${submissionNumber || template.code}`
                    );
                    if (!outcome.ok && !outcome.cancelled) {
                      setExportError(outcome.error || 'خروجی JSON فرم ذخیره نشد.');
                    }
                  },
                },
              ]}
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="border border-[#CEC7B6] px-4 py-2 text-xs cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
            >
              {isNew ? 'ثبت فرم تکمیل‌شده' : 'ذخیره تغییرات فرم'}
            </button>
          </div>
        </div>
      </form>
    </FloatingWindow>
  );
};

/**
 * Dedicated raw/blank single-page official «فرم رسیدگی به صورت وضعیت» window inside
 * «مدیریت فرم‌ها و دستورالعمل‌ها». Opens completely blank ("خام") by default with
 * optional 1-click pull from a project dossier, plus direct Word/PDF/Print/Excel export.
 */
const OfficialStatementFormWindow: React.FC<{
  template: FormTemplate;
  initialSubmission: FormSubmission | null;
  defaultProjectId?: string;
  store: AppStore;
  onClose: () => void;
  onSaved: () => void;
}> = ({ template, initialSubmission, defaultProjectId, store, onClose, onSaved }) => {
  const isNew = !initialSubmission;
  const submissionId = useMemo(
    () => initialSubmission?.id ?? generateId('sub'),
    [initialSubmission]
  );
  const [selectedProjectId, setSelectedProjectId] = useState(
    initialSubmission?.projectId ?? defaultProjectId ?? ''
  );
  const computeAutoSysCode = (targetProjId: string) => {
    const proj = targetProjId ? store.projects.find((p) => p.id === targetProjId) : undefined;
    return generateSystemDocumentNumber({
      project: proj,
      categoryOrCode: template.code || 'FRM-TF-01',
      existingDocuments: store.documents,
      existingFormSubmissions: store.formSubmissions,
      excludeId: submissionId,
    });
  };
  const [systemDocumentNumber, setSystemDocumentNumber] = useState(
    initialSubmission?.systemDocumentNumber ??
      computeAutoSysCode(initialSubmission?.projectId ?? defaultProjectId ?? '')
  );
  const [status, setStatus] = useState<FormSubmission['status']>(
    initialSubmission?.status ?? 'تکمیل‌شده'
  );
  const [attachmentIds, setAttachmentIds] = useState<string[]>(
    initialSubmission?.attachmentIds ?? []
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [syncToArchive, setSyncToArchive] = useState(true);
  const [exportError, setExportError] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewAtt, setPreviewAtt] = useState<AttachmentRecord | null>(null);

  const existingAttachments: AttachmentRecord[] = store.attachments.filter(
    (a) => a.formSubmissionId === submissionId || attachmentIds.includes(a.id)
  );

  const [draft, setDraft] = useState<ProgressStatement>(() => {
    const savedDraft = initialSubmission
      ? getStatementDraftFromSubmission(initialSubmission)
      : null;
    if (savedDraft) return savedDraft;
    // Always open completely blank ("خام") in Form Builder!
    return createBlankRawStatement(store.settings.deviceId, store.settings.statementDefaults);
  });

  const handleLoadFromProject = (projId: string) => {
    setSelectedProjectId(projId);
    if (isNew) {
      setSystemDocumentNumber(computeAutoSysCode(projId));
    }
    if (!projId) return;
    const project = store.projects.find((p) => p.id === projId);
    if (!project) return;
    const budget = store.budgets.find((b) => b.projectId === project.id);
    const existingStatements = store.progressStatements.filter(
      (s) => s.projectId === project.id
    );
    const loaded = createNewStatementDraft(
      project,
      existingStatements,
      store.settings.deviceId,
      budget
    );
    setDraft(loaded);
  };

  const handleResetToBlank = () => {
    setSelectedProjectId('');
    if (isNew) {
      setSystemDocumentNumber(computeAutoSysCode(''));
    }
    setDraft(createBlankRawStatement(store.settings.deviceId, store.settings.statementDefaults));
  };

  const buildSnapshotStatement = (): ProgressStatement => {
    const calc = calculateStatementFinancials(draft);
    return {
      ...draft,
      vatAmount: calc.effectiveVatAmount,
      penaltiesAmount: calc.effectivePenaltiesAmount,
      workShortfallAmount: calc.effectiveWorkShortfallAmount,
      penaltiesAndShortfall: calc.effectivePenaltiesAndShortfall,
      modifiedContractAmount: calc.modifiedContractAmount,
      allowedCeilingAmount: calc.allowedCeilingAmount,
      cumulativeAmount: calc.cumulativeAmount,
      netPayableAmount: calc.netPayableAmount,
    };
  };

  const handleSaveSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setExportError('');
    try {
      const snap = buildSnapshotStatement();
      const now = new Date().toISOString();
      const batch = await confirmBatch(
        {
          kind: isNew ? 'create' : 'update',
          title: isNew ? 'تأیید ثبت فرم صورت‌وضعیت' : 'تأیید تغییر فرم صورت‌وضعیت',
          message: isNew
            ? `آیا ثبت «${template.title}»${pendingFiles.length > 0 ? ` همراه با ${toPersianDigits(pendingFiles.length)} فایل پیوست` : ''} را تأیید می‌کنید؟`
            : `آیا اعمال تغییرات در «${template.title}» را تأیید می‌کنید؟`,
        },
        async () => {
          const archiveDocId = `doc_fsub_${submissionId}`;
          const finalSysCode =
            systemDocumentNumber.trim() || computeAutoSysCode(selectedProjectId);
          const subNumber =
            snap.statementNumber.trim() ||
            initialSubmission?.submissionNumber ||
            `${template.code}-${Math.floor(10 + Math.random() * 89)}`;

          const nextAttIds = new Set<string>(attachmentIds);
          for (const file of pendingFiles) {
            const savedAtt = await store.addAttachment(file, {
              projectId: selectedProjectId || undefined,
              formSubmissionId: submissionId,
              documentId: syncToArchive ? archiveDocId : undefined,
              documentType: template.title,
              documentNumber: finalSysCode || subNumber,
              documentDate: snap.receiptDate || todayIsoDate(),
            });
            nextAttIds.add(savedAtt.id);
          }
          const mergedAttIds = Array.from(nextAttIds);
          setAttachmentIds(mergedAttIds);
          setPendingFiles([]);

          const submission: FormSubmission = {
            id: submissionId,
            templateId: template.id,
            templateCode: template.code,
            templateTitle: template.title,
            templateVersion: initialSubmission?.templateVersion ?? template.version,
            templateSnapshot: initialSubmission?.templateSnapshot ?? {
              id: template.id,
              code: template.code,
              title: template.title,
              version: template.version,
              documentKind: template.documentKind,
              specialEditorKind: 'official-statement-sheet',
              blocks: template.blocks,
            },
            projectId: selectedProjectId || undefined,
            systemDocumentNumber: finalSysCode,
            submissionNumber: subNumber,
            submissionDate: snap.receiptDate || todayIsoDate(),
            values: {
              statementDraft: snap,
              statementNumber: snap.statementNumber,
              projectTitle: snap.projectTitle,
              contractorName: snap.contractorName,
              contractOrOrderNumber: snap.contractOrOrderNumber,
              currentStatementAmount: snap.currentStatementAmount,
              netPayableAmount: snap.netPayableAmount,
              budgetCode: snap.budgetCode ?? '',
            },
            signatures: snap.signatures ?? [],
            attachmentIds: mergedAttIds.length > 0 ? mergedAttIds : undefined,
            status,
            isSample: false,
            createdAt: initialSubmission?.createdAt ?? now,
            updatedAt: now,
            updatedByDevice: store.settings.deviceId,
          };
          await store.saveFormSubmission(submission, isNew);

          if (syncToArchive) {
            const existingArchiveDoc = store.documents.find((d) => d.id === archiveDocId);
            const archiveDoc: DocumentItem = {
              id: archiveDocId,
              category: 'صورت‌وضعیت',
              systemDocumentNumber: finalSysCode,
              documentNumber: subNumber,
              date: submission.submissionDate,
              subject: snap.projectTitle
                ? `${template.title} — ${snap.projectTitle}`
                : template.title,
              senderOrReceiver: snap.contractorName || '',
              projectId: selectedProjectId || undefined,
              formSubmissionId: submissionId,
              summary: `ثبت‌شده از فرم رسمی رسیدگی به صورت‌وضعیت${
                mergedAttIds.length > 0
                  ? ` · ${toPersianDigits(mergedAttIds.length)} فایل پیوست`
                  : ''
              }`,
              status: status === 'تأییدشده' ? 'بایگانی‌شده' : 'جاری',
              attachmentIds: mergedAttIds,
              signatures: snap.signatures ?? [],
              isSample: false,
              createdAt: existingArchiveDoc?.createdAt ?? now,
              updatedAt: now,
              updatedByDevice: store.settings.deviceId,
            };
            await store.saveDocument(archiveDoc, !existingArchiveDoc);
          }
        }
      );
      if (!batch.confirmed) return;

      onSaved();
    } catch (err) {
      if (!isConfirmCancelledError(err)) {
        setExportError(err instanceof Error ? err.message : 'ذخیره فرم ناموفق بود.');
      }
    } finally {
      setSaving(false);
    }
  };

  const fileSlug = `فرم-رسیدگی-صورت-وضعیت-${draft.statementNumber.trim() || 'خام'}`;

  return (
    <FloatingWindow
      title={`${template.title} (برگه مستقیم قابل تکمیل)`}
      onClose={onClose}
      width={980}
    >
      <form onSubmit={handleSaveSubmission} className="space-y-4">
        {/* Compact Optional Project Pre-fill & Reset Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#243B5A]">
              بارگذاری اختیاری از پرونده پروژه:
            </span>
            <select
              value={selectedProjectId}
              onChange={(e) => handleLoadFromProject(e.target.value)}
              className="rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
            >
              <option value="">— برگه کاملاً خام (ورود مستقیم دستی) —</option>
              {store.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleResetToBlank}
              className="inline-flex items-center gap-1 rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] text-[#5B6573] hover:bg-[#EFECE4] cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>پاک‌سازی به حالت خام</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-[11px] text-[#5B6573]">وضعیت:</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as FormSubmission['status'])}
              className="rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#243B5A]"
            >
              <option value="پیش‌نویس">پیش‌نویس</option>
              <option value="تکمیل‌شده">تکمیل‌شده</option>
              <option value="تأییدشده">تأییدشده</option>
            </select>
          </div>
        </div>

        {exportError && (
          <div
            role="alert"
            className="rounded-lg border border-[#D8B4B4] bg-[#FBF1F1] px-3 py-2 text-xs text-[#9E3B3B]"
          >
            {exportError}
          </div>
        )}

        {/* Shortened 1-Step Top Quick Save & Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#CAD6E6] bg-[#EEF3F9] px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 py-1.5 text-xs font-semibold text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-60 cursor-pointer"
            >
              <span>{isNew ? 'ذخیره سریع فرم' : 'ثبت تغییرات'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await exportOfficialStatementWordDocx(
                  buildSnapshotStatement(),
                  fileSlug,
                  store.settings.statementDefaults
                );
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی Word ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Word رسمی</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await exportOfficialStatementPdfFile(
                  buildSnapshotStatement(),
                  fileSlug,
                  store.settings.statementDefaults
                );
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی PDF ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await printOfficialStatementPdf(
                  buildSnapshotStatement(),
                  store.settings.statementDefaults,
                  fileSlug
                );
                if (outcome && !outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'چاپ فرم ناموفق بود.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#5B6268] hover:bg-[#F3EFE6] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>چاپ A4</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const payload = buildOfficialStatementExportPayload(
                  buildSnapshotStatement(),
                  store.settings.letterhead,
                  store.settings.statementDefaults
                );
                const outcome = await exportToExcelXlsx(payload, fileSlug);
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی Excel ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#2D6A4F] hover:bg-[#F2F6EE] cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
          </div>
          <span className="text-[11px] text-[#243B5A]">
            کد ثبت: <strong dir="ltr" className="tabular-nums">{toPersianDigits(systemDocumentNumber)}</strong>
          </span>
        </div>

        {/* Direct Single-Page Official Statement Paper Sheet */}
        <StatementPaperSheetEditor
          statement={draft}
          onChange={setDraft}
          defaults={store.settings.statementDefaults}
          people={store.people}
        />

        {/* System Tracking Code & Inline Attachments for Official Statement Form */}
        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#1D3250]">کد ثبت اختصاصی سامانه:</span>
              <input
                type="text"
                dir="ltr"
                value={systemDocumentNumber}
                onChange={(e) => setSystemDocumentNumber(e.target.value)}
                className="w-48 rounded border border-[#BAC9DC] bg-[#FFFFFF] px-2.5 py-1 text-right text-xs font-semibold tabular-nums text-[#1D3250]"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>الحاق فایل پیوست</span>
              <input
                type="file"
                multiple
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  if (files.length > 0) setPendingFiles((prev) => [...prev, ...files]);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>
          {(existingAttachments.length > 0 || pendingFiles.length > 0) && (
            <div className="divide-y divide-[#E2DDD0] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
              {existingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#243B5A]" />
                    <span className="truncate font-medium text-[#263448]">{att.fileName}</span>
                    <span className="text-[10.5px] text-[#788290]">({formatFileSize(att.size)})</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {canPreviewAttachment(att) && (
                      <button
                        type="button"
                        onClick={() => setPreviewAtt(att)}
                        className="rounded p-1 text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        title="مشاهده پیوست"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        setAttachmentIds((prev) => prev.filter((id) => id !== att.id));
                        await store.deleteAttachment(att);
                      }}
                      className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                      title="حذف پیوست"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {pendingFiles.map((file, idx) => (
                <div
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs bg-[#F5F8FC]"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#2D6A4F]" />
                    <span className="truncate font-medium text-[#1D3250]">{file.name}</span>
                    <span className="text-[10.5px] text-[#2D6A4F]">
                      ({formatFileSize(file.size)} · جدید)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                    title="حذف از فهرست"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <label className="inline-flex items-center gap-2 text-[11px] font-medium text-[#243B5A] cursor-pointer">
            <input
              type="checkbox"
              checked={syncToArchive}
              onChange={(e) => setSyncToArchive(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#243B5A]"
            />
            <span>ثبت هم‌زمان در بایگانی «اسناد و مکاتبات»</span>
          </label>
        </div>

        {/* Footer Export & Save Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DDD0] pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await exportOfficialStatementWordDocx(
                  buildSnapshotStatement(),
                  fileSlug,
                  store.settings.statementDefaults
                );
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی Word ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>خروجی Word رسمی</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await exportOfficialStatementPdfFile(
                  buildSnapshotStatement(),
                  fileSlug,
                  store.settings.statementDefaults
                );
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی PDF ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>خروجی PDF</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await printOfficialStatementPdf(
                  buildSnapshotStatement(),
                  store.settings.statementDefaults,
                  fileSlug
                );
                if (outcome && !outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'چاپ فرم ناموفق بود.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#5B6268] hover:bg-[#F3EFE6] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>چاپ A4</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const payload = buildOfficialStatementExportPayload(
                  buildSnapshotStatement(),
                  store.settings.letterhead,
                  store.settings.statementDefaults
                );
                const outcome = await exportToExcelXlsx(payload, fileSlug);
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی Excel ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#2D6A4F] hover:bg-[#F2F6EE] cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#CEC7B6] px-4 py-2 text-xs cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-60 cursor-pointer"
            >
              {isNew ? 'ذخیره در فرم‌های تکمیل‌شده' : 'ذخیره تغییرات فرم'}
            </button>
          </div>
        </div>
      </form>

      {previewAtt && (
        <AttachmentPreviewModal
          attachment={previewAtt}
          siblings={existingAttachments}
          onSelectAttachment={(next) => setPreviewAtt(next)}
          onClose={() => setPreviewAtt(null)}
        />
      )}
    </FloatingWindow>
  );
};

/**
 * Dedicated 1:1 raw/blank single-page «صورت وضعیت تجمیعی» window inside
 * «مدیریت فرم‌ها و دستورالعمل‌ها». Matches the exact standard PDF/Word layout
 * with optional 1-click load from project dossier and direct Word/PDF/Print/Excel export.
 */
const CumulativeStatementFormWindow: React.FC<{
  template: FormTemplate;
  initialSubmission: FormSubmission | null;
  defaultProjectId?: string;
  store: AppStore;
  onClose: () => void;
  onSaved: () => void;
}> = ({ template, initialSubmission, defaultProjectId, store, onClose, onSaved }) => {
  const isNew = !initialSubmission;
  const submissionId = useMemo(
    () => initialSubmission?.id ?? generateId('sub'),
    [initialSubmission]
  );
  const [selectedProjectId, setSelectedProjectId] = useState(
    initialSubmission?.projectId ?? defaultProjectId ?? ''
  );
  const computeAutoSysCode = (targetProjId: string) => {
    const proj = targetProjId ? store.projects.find((p) => p.id === targetProjId) : undefined;
    return generateSystemDocumentNumber({
      project: proj,
      categoryOrCode: template.code || 'FRM-TF-03',
      existingDocuments: store.documents,
      existingFormSubmissions: store.formSubmissions,
      excludeId: submissionId,
    });
  };
  const [systemDocumentNumber, setSystemDocumentNumber] = useState(
    initialSubmission?.systemDocumentNumber ??
      computeAutoSysCode(initialSubmission?.projectId ?? defaultProjectId ?? '')
  );
  const [status, setStatus] = useState<FormSubmission['status']>(
    initialSubmission?.status ?? 'تکمیل‌شده'
  );
  const [attachmentIds, setAttachmentIds] = useState<string[]>(
    initialSubmission?.attachmentIds ?? []
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [syncToArchive, setSyncToArchive] = useState(true);
  const [exportError, setExportError] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewAtt, setPreviewAtt] = useState<AttachmentRecord | null>(null);

  const existingAttachments: AttachmentRecord[] = store.attachments.filter(
    (a) => a.formSubmissionId === submissionId || attachmentIds.includes(a.id)
  );

  const [draft, setDraft] = useState<CumulativeStatementDraft>(() => {
    const saved = initialSubmission
      ? getCumulativeDraftFromSubmission(initialSubmission)
      : null;
    if (saved) return saved;
    return createBlankCumulativeStatementDraft();
  });

  const handleLoadFromProject = (projId: string) => {
    setSelectedProjectId(projId);
    if (isNew) {
      setSystemDocumentNumber(computeAutoSysCode(projId));
    }
    if (!projId) return;
    const project = store.projects.find((p) => p.id === projId);
    if (!project) return;
    const projectStatements = store.progressStatements.filter(
      (s) => s.projectId === project.id
    );
    setDraft(createCumulativeStatementFromProject(project, projectStatements));
  };

  const handleResetToBlank = () => {
    setSelectedProjectId('');
    if (isNew) {
      setSystemDocumentNumber(computeAutoSysCode(''));
    }
    setDraft(createBlankCumulativeStatementDraft());
  };

  const handleSaveSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setExportError('');
    try {
      const now = new Date().toISOString();
      const archiveDocId = `doc_fsub_${submissionId}`;
      const batch = await confirmBatch(
        {
          kind: isNew ? 'create' : 'update',
          title: isNew ? 'تأیید ثبت صورت‌وضعیت تجمیعی' : 'تأیید تغییر صورت‌وضعیت تجمیعی',
          message: isNew
            ? `آیا ثبت «${template.title}»${pendingFiles.length > 0 ? ` همراه با ${toPersianDigits(pendingFiles.length)} فایل پیوست` : ''} را تأیید می‌کنید؟`
            : `آیا اعمال تغییرات در «${template.title}» را تأیید می‌کنید؟`,
        },
        async () => {
          const finalSysCode =
            systemDocumentNumber.trim() || computeAutoSysCode(selectedProjectId);
          const subNumber =
            draft.letterNumber.trim() ||
            initialSubmission?.submissionNumber ||
            `${template.code}-${Math.floor(10 + Math.random() * 89)}`;
          const totalAmount = computeCumulativeStatementTotal(draft);

          const nextAttIds = new Set<string>(attachmentIds);
          for (const file of pendingFiles) {
            const savedAtt = await store.addAttachment(file, {
              projectId: selectedProjectId || undefined,
              formSubmissionId: submissionId,
              documentId: syncToArchive ? archiveDocId : undefined,
              documentType: template.title,
              documentNumber: finalSysCode || subNumber,
              documentDate: draft.letterDate || todayIsoDate(),
            });
            nextAttIds.add(savedAtt.id);
          }
          const mergedAttIds = Array.from(nextAttIds);
          setAttachmentIds(mergedAttIds);
          setPendingFiles([]);

          const submission: FormSubmission = {
            id: submissionId,
            templateId: template.id,
            templateCode: template.code,
            templateTitle: template.title,
            templateVersion: initialSubmission?.templateVersion ?? template.version,
            templateSnapshot: initialSubmission?.templateSnapshot ?? {
              id: template.id,
              code: template.code,
              title: template.title,
              version: template.version,
              documentKind: template.documentKind,
              specialEditorKind: 'cumulative-statement-sheet',
              blocks: template.blocks,
            },
            projectId: selectedProjectId || undefined,
            systemDocumentNumber: finalSysCode,
            submissionNumber: subNumber,
            submissionDate: draft.letterDate || todayIsoDate(),
            values: {
              cumulativeDraft: draft,
              letterNumber: draft.letterNumber,
              subjectProjectName: draft.subjectProjectName || draft.contractTopic,
              executorName: draft.executorName || draft.subjectExecutor,
              contractNumber: draft.contractNumber,
              orderLetterNumber: draft.orderLetterNumber,
              totalAmount,
            },
            signatures: [],
            attachmentIds: mergedAttIds.length > 0 ? mergedAttIds : undefined,
            status,
            isSample: false,
            createdAt: initialSubmission?.createdAt ?? now,
            updatedAt: now,
            updatedByDevice: store.settings.deviceId,
          };
          await store.saveFormSubmission(submission, isNew);

          if (syncToArchive) {
            const existingArchiveDoc = store.documents.find((d) => d.id === archiveDocId);
            const projectTitleLabel = draft.subjectProjectName || draft.contractTopic;
            const archiveDoc: DocumentItem = {
              id: archiveDocId,
              category: 'صورت‌وضعیت',
              systemDocumentNumber: finalSysCode,
              documentNumber: subNumber,
              date: submission.submissionDate,
              subject: projectTitleLabel
                ? `${template.title} — ${projectTitleLabel}`
                : template.title,
              senderOrReceiver: draft.executorName || draft.subjectExecutor || '',
              projectId: selectedProjectId || undefined,
              formSubmissionId: submissionId,
              summary: `ثبت‌شده از فرم رسمی صورت وضعیت تجمیعی${
                totalAmount > 0 ? ` · جمع کل: ${formatAmount(totalAmount)} ریال` : ''
              }${
                mergedAttIds.length > 0
                  ? ` · ${toPersianDigits(mergedAttIds.length)} فایل پیوست`
                  : ''
              }`,
              status: status === 'تأییدشده' ? 'بایگانی‌شده' : 'جاری',
              attachmentIds: mergedAttIds,
              signatures: [],
              isSample: false,
              createdAt: existingArchiveDoc?.createdAt ?? now,
              updatedAt: now,
              updatedByDevice: store.settings.deviceId,
            };
            await store.saveDocument(archiveDoc, !existingArchiveDoc);
          }
        }
      );
      if (!batch.confirmed) return;

      onSaved();
    } catch (err) {
      if (!isConfirmCancelledError(err)) {
        setExportError(err instanceof Error ? err.message : 'ذخیره فرم ناموفق بود.');
      }
    } finally {
      setSaving(false);
    }
  };

  const fileSlug = `صورت-وضعیت-تجمیعی-${draft.letterNumber.trim() || draft.subjectProjectName.trim() || 'خام'}`;

  return (
    <FloatingWindow
      title={`${template.title} (برگه استاندارد قابل تکمیل)`}
      onClose={onClose}
      width={940}
    >
      <form onSubmit={handleSaveSubmission} className="space-y-4">
        {/* Optional Project Pre-fill & Reset Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#243B5A]">
              بارگذاری اختیاری از پرونده پروژه:
            </span>
            <select
              value={selectedProjectId}
              onChange={(e) => handleLoadFromProject(e.target.value)}
              className="rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448]"
            >
              <option value="">— برگه کاملاً خام (ورود مستقیم دستی) —</option>
              {store.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleResetToBlank}
              className="inline-flex items-center gap-1 rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] text-[#5B6573] hover:bg-[#EFECE4] cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>پاک‌سازی به حالت خام</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              dir="ltr"
              className="rounded border border-[#CAD6E6] bg-[#EEF3F9] px-2 py-1 text-[11px] font-semibold tabular-nums text-[#1D3250]"
              title="کد سند سیستمی"
            >
              {toPersianDigits(systemDocumentNumber)}
            </span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as FormSubmission['status'])}
              className="rounded-lg border border-[#CEC7B6] bg-[#FFFFFF] px-2 py-1.5 text-xs text-[#263448]"
            >
              <option value="پیش‌نویس">پیش‌نویس</option>
              <option value="تکمیل‌شده">تکمیل‌شده</option>
              <option value="تأییدشده">تأییدشده</option>
              <option value="آرشیوشده">آرشیوشده</option>
            </select>
          </div>
        </div>

        {/* Top Quick Save & Standard Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3.5 py-2">
          <div className="text-[11px] text-[#354F73]">
            جاهای خالی مشخص‌شده با <span className="font-bold text-[#243B5A]">؟؟؟</span> را مستقیماً روی برگه پر کنید؛ چیدمان خروجی Word و PDF دقیقاً مطابق نسخه رسمی یک‌صفحه‌ای A4 است.
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await exportCumulativeStatementWordDocx(draft, fileSlug);
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی Word ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-2.5 py-1 text-[11.5px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Word رسمی</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await exportCumulativeStatementPdfFile(draft, fileSlug);
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی PDF ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1 text-[11.5px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const payload = buildCumulativeStatementExcelPayload(
                  draft,
                  store.settings.letterhead
                );
                const outcome = await exportToExcelXlsx(payload, fileSlug);
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی Excel ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1 text-[11.5px] font-medium text-[#2D6A4F] hover:bg-[#F2F6EE] cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await printCumulativeStatementPdf(draft, fileSlug);
                if (outcome && !outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'چاپ فرم ناموفق بود.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-2.5 py-1 text-[11.5px] text-[#5B6268] hover:bg-[#F3EFE6] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>چاپ A4</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-3.5 py-1 text-[11.5px] font-medium text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-60 cursor-pointer"
            >
              {isNew ? 'ذخیره فرم' : 'ذخیره تغییرات'}
            </button>
          </div>
        </div>

        {exportError && (
          <div className="rounded-lg border border-[#B43E3E] bg-[#FFF5F5] px-3 py-2 text-xs text-[#B43E3E]">
            {exportError}
          </div>
        )}

        {/* Exact 1:1 Interactive Cumulative Statement Paper Sheet */}
        <CumulativeStatementSheetEditor draft={draft} onChange={setDraft} />

        {/* Inline Attachments & Archive Sync */}
        <div className="rounded-xl border border-[#E2DDD0] bg-[#FAF8F3] p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#243B5A]">
              پیوست‌های فرم (تصویر، Word، Excel، PDF و...)
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>الحاق فایل پیوست</span>
              <input
                type="file"
                multiple
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  if (files.length > 0) setPendingFiles((prev) => [...prev, ...files]);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>
          {(existingAttachments.length > 0 || pendingFiles.length > 0) && (
            <div className="divide-y divide-[#E2DDD0] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
              {existingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#243B5A]" />
                    <span className="truncate font-medium text-[#263448]">{att.fileName}</span>
                    <span className="text-[10.5px] text-[#788290]">
                      ({formatFileSize(att.size)})
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {canPreviewAttachment(att) && (
                      <button
                        type="button"
                        onClick={() => setPreviewAtt(att)}
                        className="rounded p-1 text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                        title="مشاهده پیوست"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        setAttachmentIds((prev) => prev.filter((id) => id !== att.id));
                        await store.deleteAttachment(att);
                      }}
                      className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                      title="حذف پیوست"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {pendingFiles.map((file, idx) => (
                <div
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs bg-[#F5F8FC]"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#2D6A4F]" />
                    <span className="truncate font-medium text-[#1D3250]">{file.name}</span>
                    <span className="text-[10.5px] text-[#2D6A4F]">
                      ({formatFileSize(file.size)} · جدید)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded p-0.5 text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                    title="حذف از فهرست"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <label className="inline-flex items-center gap-2 text-[11px] font-medium text-[#243B5A] cursor-pointer">
            <input
              type="checkbox"
              checked={syncToArchive}
              onChange={(e) => setSyncToArchive(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#243B5A]"
            />
            <span>ثبت هم‌زمان در بایگانی «اسناد و مکاتبات»</span>
          </label>
        </div>

        {/* Footer Export & Save Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DDD0] pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await exportCumulativeStatementWordDocx(draft, fileSlug);
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی Word ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>خروجی Word رسمی</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await exportCumulativeStatementPdfFile(draft, fileSlug);
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی PDF ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 py-1.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>خروجی PDF</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const outcome = await printCumulativeStatementPdf(draft, fileSlug);
                if (outcome && !outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'چاپ فرم ناموفق بود.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#5B6268] hover:bg-[#F3EFE6] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>چاپ A4</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                setExportError('');
                const payload = buildCumulativeStatementExcelPayload(
                  draft,
                  store.settings.letterhead
                );
                const outcome = await exportToExcelXlsx(payload, fileSlug);
                if (!outcome.ok && !outcome.cancelled) {
                  setExportError(outcome.error || 'خروجی Excel ذخیره نشد.');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#2D6A4F] hover:bg-[#F2F6EE] cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#CEC7B6] px-4 py-2 text-xs cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-5 py-2 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] disabled:opacity-60 cursor-pointer"
            >
              {isNew ? 'ذخیره در فرم‌های تکمیل‌شده' : 'ذخیره تغییرات فرم'}
            </button>
          </div>
        </div>
      </form>

      {previewAtt && (
        <AttachmentPreviewModal
          attachment={previewAtt}
          siblings={existingAttachments}
          onSelectAttachment={(next) => setPreviewAtt(next)}
          onClose={() => setPreviewAtt(null)}
        />
      )}
    </FloatingWindow>
  );
};
