import React, { useMemo, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  Edit2,
  FileDown,
  FileText,
  FolderCog,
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
import { AppStore } from '../../../../hooks/useAppStore';
import { toPersianDigits } from '../../../../utils/format';
import { ProjectCostControlLedger } from '../../types';
import { computeDossierFinancialSummary } from './dossierCalculations';
import { DossierModalWindow } from './DossierModalWindow';
import { DocumentsUnifiedTab } from './DocumentsUnifiedTab';
import { FinancialDossierHome, FinanceSubView } from './FinancialDossierHome';

export type DossierMainSection = 'finance' | 'documents';
type ActiveDossierWindow = 'finance' | 'documents' | 'info-export' | null;

export interface ProjectDossierShellProps {
  project: Project;
  budget?: ProjectBudget;
  store: AppStore;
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
  onPreviewAttachment: (att: AttachmentRecord, siblings?: AttachmentRecord[]) => void;
  /** Shared read-only Reports & Exports button (inside اطلاعات / خروجی) */
  onOpenReports: () => void;
  /** Opens existing project metadata editor (inside اطلاعات / خروجی) */
  onOpenProjectDetails: () => void;
  /** Safe read-only / preserved access to archived legacy registers without deleting any data */
  onOpenLegacyArchive: (
    target: 'dashboard' | 'topics' | 'stages' | 'review-ledger' | 'relations' | 'actions' | 'expenses'
  ) => void;
}

const LEGACY_ARCHIVE_ITEMS = [
  { id: 'expenses', label: 'بایگانی اسناد هزینه قدیمی (فقط‌خواندنی)' },
  { id: 'dashboard', label: 'داشبورد کنترل پروژه قدیمی' },
  { id: 'topics', label: 'دفتر موضوعات قدیمی' },
  { id: 'stages', label: 'مراحل ۱۸گانه قدیمی' },
  { id: 'review-ledger', label: 'پرونده رسیدگی قدیمی (reviewDossiers)' },
  { id: 'relations', label: 'روابط پروژه‌ها' },
  { id: 'actions', label: 'اقدامات درون پرونده (قدیمی)' },
] as const;

export const ProjectDossierShell: React.FC<ProjectDossierShellProps> = ({
  project,
  budget,
  store,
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
  onSaveLedger,
  onUploadExpenseAttachment,
  onPreviewAttachment,
  onOpenReports,
  onOpenProjectDetails,
  onOpenLegacyArchive,
}) => {
  const [activeWindow, setActiveWindow] = useState<ActiveDossierWindow>(null);
  const [financeSubView, setFinanceSubView] = useState<FinanceSubView>('overview');
  const [selectedWoId, setSelectedWoId] = useState<string | null>(null);
  const [openedDocsFromFinance, setOpenedDocsFromFinance] = useState(false);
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
        projectDocs,
        projectAttachments,
      }),
    [project, budget, ledger, legacyStatements, payments, events, projectDocs, projectAttachments]
  );

  const handleFinanceBack = () => {
    if (selectedWoId) {
      setSelectedWoId(null);
      return;
    }
    if (financeSubView !== 'overview') {
      setFinanceSubView('overview');
      return;
    }
    setActiveWindow(null);
  };

  const handleDocumentsBack = () => {
    if (openedDocsFromFinance) {
      setOpenedDocsFromFinance(false);
      setActiveWindow('finance');
      return;
    }
    setActiveWindow(null);
  };

  const financeSubtitle = selectedWoId
    ? 'دستورکار و اعلام‌های کارکرد'
    : financeSubView === 'archive-expenses'
      ? 'بایگانی تاریخی اسناد هزینه قدیمی (فقط‌خواندنی)'
      : financeSubView === 'statements'
        ? 'صورت‌وضعیت‌ها (فرم اصلی)'
        : 'خلاصه مالی، دستورکارها و اعلام‌های کارکرد';

  return (
    <div className="border-t border-[#E8E5DE] pt-5">
      {/* Strictly 3 clean entry buttons at bottom of summary card — NO inline content below */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            setFinanceSubView('overview');
            setSelectedWoId(null);
            setActiveWindow('finance');
          }}
          className="flex items-center justify-between gap-3 rounded-xl border border-[#243B5A] bg-[#243B5A] px-5 py-4 text-right text-white transition-colors hover:bg-[#1D3250] cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Wallet className="h-4.5 w-4.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold">پرونده مالی</div>
              <div className="text-[11px] text-white/80">
                {toPersianDigits(summary.workOrdersCount)} دستورکار · {toPersianDigits(legacyStatements.length)} صورت‌وضعیت
              </div>
            </div>
          </div>
          <ChevronLeft className="h-4 w-4 shrink-0 opacity-85" />
        </button>

        <button
          type="button"
          onClick={() => {
            setDocInitialFilter(null);
            setOpenedDocsFromFinance(false);
            setActiveWindow('documents');
          }}
          className="flex items-center justify-between gap-3 rounded-xl border border-[#243B5A]/30 bg-[#EEF3F9] px-5 py-4 text-right text-[#1D3250] transition-colors hover:border-[#243B5A] hover:bg-[#E2EAF4] cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="h-4.5 w-4.5 shrink-0 text-[#243B5A]" />
            <div className="min-w-0">
              <div className="text-sm font-bold">مکاتبات و اسناد</div>
              <div className="text-[11px] text-[#5B6573]">
                {toPersianDigits(projectDocs.length + projectAttachments.length)} نامه و پیوست یکپارچه
              </div>
            </div>
          </div>
          <ChevronLeft className="h-4 w-4 shrink-0 opacity-75" />
        </button>

        <button
          type="button"
          onClick={() => setActiveWindow('info-export')}
          className="flex items-center justify-between gap-3 rounded-xl border border-[#B6D1C2] bg-[#EEF6F1] px-5 py-4 text-right text-[#1E4D38] transition-colors hover:bg-[#DFEFE5] cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderCog className="h-4.5 w-4.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold">اطلاعات / خروجی</div>
              <div className="text-[11px] text-[#1E4D38]/80">
                گزارش و خروجی · مشخصات · امکانات تکمیلی
              </div>
            </div>
          </div>
          <ChevronLeft className="h-4 w-4 shrink-0 opacity-85" />
        </button>
      </div>

      {/* Centered Window 1: پرونده مالی */}
      {activeWindow === 'finance' && (
        <DossierModalWindow
          title={`پرونده مالی — ${project.title}`}
          subtitle={financeSubtitle}
          onBack={handleFinanceBack}
          onClose={() => setActiveWindow(null)}
          maxWidthClass="max-w-[1220px]"
        >
          <FinancialDossierHome
            project={project}
            budget={budget}
            store={store}
            ledger={ledger}
            summary={summary}
            projectDocs={projectDocs}
            projectAttachments={projectAttachments}
            legacyStatements={legacyStatements}
            letterhead={letterhead}
            statementDefaults={statementDefaults}
            subView={financeSubView}
            onSubViewChange={setFinanceSubView}
            selectedWoId={selectedWoId}
            onSelectedWoIdChange={setSelectedWoId}
            autoOpenStatementKey={autoOpenStatementKey}
            searchQuery={searchQuery}
            onSaveLedger={onSaveLedger}
            onUploadExpenseAttachment={onUploadExpenseAttachment}
            onPreviewAttachment={onPreviewAttachment}
            onOpenDocumentsTab={(filter) => {
              setDocInitialFilter(filter ?? null);
              setOpenedDocsFromFinance(true);
              setActiveWindow('documents');
            }}
          />
        </DossierModalWindow>
      )}

      {/* Centered Window 2: مکاتبات و اسناد */}
      {activeWindow === 'documents' && (
        <DossierModalWindow
          title={`مکاتبات و اسناد — ${project.title}`}
          subtitle="مخزن یکپارچه نامه‌ها، قراردادها و پیوست‌ها"
          onBack={handleDocumentsBack}
          onClose={() => {
            setOpenedDocsFromFinance(false);
            setActiveWindow(null);
          }}
          maxWidthClass="max-w-[1220px]"
        >
          <DocumentsUnifiedTab
            projectDocs={projectDocs}
            projectAttachments={projectAttachments}
            ledger={ledger}
            legacyStatements={legacyStatements}
            initialFilter={docInitialFilter}
            onClearFilter={() => setDocInitialFilter(null)}
            onPreviewAttachment={onPreviewAttachment}
          />
        </DossierModalWindow>
      )}

      {/* Centered Window 3: اطلاعات / خروجی (closes on outside click, Back, or Escape) */}
      {activeWindow === 'info-export' && (
        <DossierModalWindow
          title={`اطلاعات / خروجی — ${project.title}`}
          subtitle="گزارش‌ها، مشخصات پایه و بایگانی امکانات قدیمی"
          onBack={() => setActiveWindow(null)}
          onClose={() => setActiveWindow(null)}
          maxWidthClass="max-w-[680px]"
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setActiveWindow(null);
                  onOpenReports();
                }}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#B6D1C2] bg-[#EEF6F1] p-4 text-right text-[#1E4D38] transition-colors hover:bg-[#DFEFE5] cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <FileDown className="h-5 w-5 shrink-0" />
                  <div>
                    <div className="text-sm font-bold">گزارش‌ها و خروجی‌ها</div>
                    <div className="text-[11px] opacity-85">خروجی Word، Excel و PDF از داده مرجع</div>
                  </div>
                </div>
                <ChevronLeft className="h-4 w-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveWindow(null);
                  onOpenProjectDetails();
                }}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] p-4 text-right text-[#1D3250] transition-colors hover:border-[#243B5A] hover:bg-[#EFECE4] cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Edit2 className="h-5 w-5 shrink-0" />
                  <div>
                    <div className="text-sm font-bold">مشخصات پرونده</div>
                    <div className="text-[11px] text-[#5B6573]">مشاهده و ویرایش اطلاعات پایه پروژه</div>
                  </div>
                </div>
                <ChevronLeft className="h-4 w-4 shrink-0" />
              </button>
            </div>

            <div className="rounded-xl border border-[#E2DDD2] bg-[#FAF8F3] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#243B5A]">
                <Archive className="h-4 w-4 shrink-0" />
                <span>امکانات تکمیلی / بایگانی قدیمی (حفظ کامل داده‌های قبلی)</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {LEGACY_ARCHIVE_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveWindow(null);
                      onOpenLegacyArchive(item.id);
                    }}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#D7D2C6] bg-white px-3 py-2.5 text-right text-xs font-medium text-[#243B5A] transition-colors hover:border-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Landmark className="h-3.5 w-3.5 shrink-0 opacity-75" />
                      {item.label}
                    </span>
                    <ChevronLeft className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </DossierModalWindow>
      )}
    </div>
  );
};
