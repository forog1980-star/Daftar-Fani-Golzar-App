import React, { useMemo, useState } from 'react';
import {
  Archive,
  Edit2,
  FileDown,
  FileText,
  Landmark,
  Wallet,
} from 'lucide-react';
import {
  AttachmentRecord,
  DocumentItem,
  FinancialEvent,
  LetterheadConfig,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
  StatementSignatoryDefaults,
} from '../../../../types';
import { toPersianDigits } from '../../../../utils/format';
import { ProjectCostControlLedger } from '../../types';
import { computeDossierFinancialSummary } from './dossierCalculations';
import { DocumentsUnifiedTab } from './DocumentsUnifiedTab';
import { FinancialDossierHome } from './FinancialDossierHome';

export type DossierMainSection = 'finance' | 'documents';

export interface ProjectDossierShellProps {
  project: Project;
  budget?: ProjectBudget;
  ledger: ProjectCostControlLedger;
  projectDocs: DocumentItem[];
  projectAttachments: AttachmentRecord[];
  legacyStatements: ProgressStatement[];
  payments: PaymentRecord[];
  events: FinancialEvent[];
  letterhead: LetterheadConfig;
  statementDefaults?: StatementSignatoryDefaults;
  autoOpenStatementKey?: number;
  searchQuery?: string;
  initialSection?: DossierMainSection;
  onSaveLedger: (next: ProjectCostControlLedger) => Promise<void>;
  onUploadExpenseAttachment: (file: File) => Promise<AttachmentRecord>;
  onPreviewAttachment: (att: AttachmentRecord) => void;
  /** Shared read-only Reports & Exports button (NOT a 3rd main tab) */
  onOpenReports: () => void;
  /** Opens existing project metadata editor */
  onOpenProjectDetails: () => void;
  /** Safe read-only / preserved access to archived legacy registers without deleting any data */
  onOpenLegacyArchive: (
    target: 'dashboard' | 'topics' | 'stages' | 'review-ledger' | 'relations' | 'actions'
  ) => void;
}

export const ProjectDossierShell: React.FC<ProjectDossierShellProps> = ({
  project,
  budget,
  ledger,
  projectDocs,
  projectAttachments,
  legacyStatements,
  payments,
  events,
  letterhead,
  statementDefaults,
  autoOpenStatementKey = 0,
  searchQuery = '',
  initialSection = 'finance',
  onSaveLedger,
  onUploadExpenseAttachment,
  onPreviewAttachment,
  onOpenReports,
  onOpenProjectDetails,
  onOpenLegacyArchive,
}) => {
  const [section, setSection] = useState<DossierMainSection>(initialSection);
  const [archiveMenuOpen, setArchiveMenuOpen] = useState(false);
  const [docInitialFilter, setDocInitialFilter] = useState<{
    workOrderId?: string;
    reportId?: string;
  } | null>(null);

  const summary = useMemo(
    () =>
      computeDossierFinancialSummary({
        project,
        budget,
        ledger,
        legacyStatements,
        payments,
        events,
      }),
    [project, budget, ledger, legacyStatements, payments, events]
  );

  return (
    <div className="space-y-4 border-t border-[#E8E5DE] pt-5">
      {/* Strictly TWO Main Sections + Shared Read-Only Capabilities */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="بخش‌های اصلی پرونده پروژه"
          className="grid w-full grid-cols-2 gap-2.5 sm:w-auto sm:flex sm:items-center"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'finance'}
            onClick={() => setSection('finance')}
            className={`inline-flex items-center justify-center gap-2 rounded-xl border px-5 py-3 text-sm font-bold transition-colors cursor-pointer ${
              section === 'finance'
                ? 'border-[#243B5A] bg-[#243B5A] text-white'
                : 'border-[#D4CEBF] bg-[#FAF8F3] text-[#1D3250] hover:bg-[#EFECE4]'
            }`}
          >
            <Wallet className="h-4 w-4 shrink-0" />
            <span>پرونده مالی</span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                section === 'finance' ? 'bg-white/20 text-white' : 'bg-white text-[#243B5A]'
              }`}
            >
              {toPersianDigits(summary.workOrdersCount)}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={section === 'documents'}
            onClick={() => setSection('documents')}
            className={`inline-flex items-center justify-center gap-2 rounded-xl border px-5 py-3 text-sm font-bold transition-colors cursor-pointer ${
              section === 'documents'
                ? 'border-[#243B5A] bg-[#243B5A] text-white'
                : 'border-[#D4CEBF] bg-[#FAF8F3] text-[#1D3250] hover:bg-[#EFECE4]'
            }`}
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span>مکاتبات و اسناد</span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                section === 'documents' ? 'bg-white/20 text-white' : 'bg-white text-[#243B5A]'
              }`}
            >
              {toPersianDigits(projectDocs.length + projectAttachments.length)}
            </span>
          </button>
        </div>

        {/* Shared capabilities (NOT a 3rd main tab) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenReports}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#B6D1C2] bg-[#EEF6F1] px-3.5 py-2 text-xs font-semibold text-[#1E4D38] hover:bg-[#DFEFE5] cursor-pointer"
          >
            <FileDown className="h-3.5 w-3.5" />
            گزارش‌ها و خروجی‌ها (مشترک)
          </button>
          <button
            type="button"
            onClick={onOpenProjectDetails}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4CEBF] bg-white px-3.5 py-2 text-xs font-medium text-[#243B5A] hover:bg-[#FAF8F3] cursor-pointer"
          >
            <Edit2 className="h-3.5 w-3.5" />
            مشخصات پرونده
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setArchiveMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] px-3.5 py-2 text-xs font-medium text-[#5B6573] hover:text-[#1D3250] cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              امکانات تکمیلی / بایگانی قدیمی
            </button>
            {archiveMenuOpen && (
              <div className="absolute left-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-[#D4CEBF] bg-white p-2 shadow-lg space-y-1">
                <div className="px-2 py-1 text-[10px] font-semibold text-[#64707D]">
                  دفاتر قبلی (بدون حذف اطلاعات و فقط‌خواندنی / تکمیلی):
                </div>
                {(
                  [
                    ['dashboard', 'داشبورد کنترل پروژه قدیمی'],
                    ['topics', 'دفتر موضوعات قدیمی'],
                    ['stages', 'مراحل ۱۸گانه قدیمی'],
                    ['review-ledger', 'پرونده رسیدگی قدیمی (reviewDossiers)'],
                    ['relations', 'روابط پروژه‌ها'],
                    ['actions', 'اقدامات درون پرونده (قدیمی)'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setArchiveMenuOpen(false);
                      onOpenLegacyArchive(id);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-right text-xs text-[#243B5A] hover:bg-[#FAF8F3] cursor-pointer"
                  >
                    <Landmark className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      {section === 'finance' ? (
        <FinancialDossierHome
          project={project}
          budget={budget}
          ledger={ledger}
          summary={summary}
          projectDocs={projectDocs}
          projectAttachments={projectAttachments}
          legacyStatements={legacyStatements}
          letterhead={letterhead}
          statementDefaults={statementDefaults}
          autoOpenStatementKey={autoOpenStatementKey}
          searchQuery={searchQuery}
          onSaveLedger={onSaveLedger}
          onUploadExpenseAttachment={onUploadExpenseAttachment}
          onPreviewAttachment={onPreviewAttachment}
          onOpenDocumentsTab={(filter) => {
            setDocInitialFilter(filter ?? null);
            setSection('documents');
          }}
        />
      ) : (
        <DocumentsUnifiedTab
          projectDocs={projectDocs}
          projectAttachments={projectAttachments}
          ledger={ledger}
          legacyStatements={legacyStatements}
          initialFilter={docInitialFilter}
          onClearFilter={() => setDocInitialFilter(null)}
          onPreviewAttachment={onPreviewAttachment}
        />
      )}
    </div>
  );
};
