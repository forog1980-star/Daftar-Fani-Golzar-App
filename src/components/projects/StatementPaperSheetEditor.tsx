import React, { useId, useMemo, useRef } from 'react';
import { ArrowDownCircle, CheckCircle2 } from 'lucide-react';
import {
  Person,
  ProgressStatement,
  StatementSignatoryDefaults,
  StatementWorkflowStage,
} from '../../types';
import {
  formatAmount,
  formatCurrencyWordsHelper,
  formatRial,
  todayIsoDate,
  toPersianDigits,
} from '../../utils/format';
import {
  numberToPersianWords,
  resolveStatementSignatories,
} from '../../utils/officialStatementForm';
import {
  calculateStatementFinancials,
  createDefaultWorkflowStages,
} from '../../utils/statementCalculations';
import { MoneyInput } from '../common/FormattedNumberInput';
import { JalaliDateInput } from '../common/JalaliDateInput';

/**
 * Creates a completely blank/raw ("خام") ProgressStatement matching the official
 * Golzar-e-Shohada statement review sheet so the user only fills the empty blanks.
 */
export function createBlankRawStatement(
  deviceId: string,
  defaults?: StatementSignatoryDefaults
): ProgressStatement {
  const now = new Date().toISOString();
  return {
    id: `stmt_raw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    projectId: '',
    projectCode: '',
    projectTitle: '',
    contractOrOrderNumber: '',
    contractDate: '',
    ceoOrderNumber: '',
    ceoOrderDate: '',
    contractorName: '',
    budgetCode: '',
    fiscalYear: '',
    fundingSource: '',
    statementNumber: '',
    statementType: 'موقت',
    workPeriodFrom: '',
    workPeriodTo: '',
    workPeriodLabel: '',
    receiptDate: todayIsoDate(),
    preparationDate: '',
    referralDate: '',
    status: 'ثبت‌شده',
    initialContractAmount: 0,
    contractAdjustmentAmount: 0,
    twentyFivePercentIncreaseAmount: 0,
    apply25PercentCeiling: false,
    has25PercentAuthorization: false,
    ceilingPercent: 25,
    previousStatementsTotal: 0,
    currentStatementAmount: 0,
    currentStatementAmountWords: '',
    amountInWordsManualOverride: false,
    prepaymentDeduction: 0,
    onAccountDeduction: 0,
    deductionsAmount: 0,
    deductionsNotes: '',
    vatEnabled: false,
    vatRate: 0,
    vatManualOverride: true,
    vatAmount: 0,
    penaltiesAndShortfall: 0,
    penaltiesAmount: 0,
    workShortfallAmount: 0,
    otherDeductions: 0,
    otherDeductionsNotes: '',
    modifiedContractAmount: 0,
    allowedCeilingAmount: 0,
    cumulativeAmount: 0,
    netPayableAmount: 0,
    receivedDocuments: '',
    documentReviewNotes: '',
    supervisorReport: '',
    quantityVerification: '',
    discrepanciesAndDefects: '',
    expertOpinion: '',
    technicalReviewResult: 'در انتظار بررسی',
    defectResolutionStatus: 'فاقد نقص',
    hseApproved: null,
    hseFineAmount: 0,
    workflowStages: createDefaultWorkflowStages(),
    signatures: [],
    stageSignatoryOverrides: {
      ceoFullName: defaults?.ceoFullName || 'محمدجواد تاجیک',
    },
    overrideLogs: [],
    history: [],
    attachmentIds: [],
    createdAt: now,
    updatedAt: now,
    updatedByDevice: deviceId,
  };
}

interface StatementPaperSheetEditorProps {
  statement: ProgressStatement;
  onChange: (next: ProgressStatement) => void;
  defaults?: StatementSignatoryDefaults;
  people?: Person[];
}

function getSlotClass(filled: boolean, extra = ''): string {
  return [
    'border-b-2 border-dashed px-2 py-0.5 text-xs transition-colors rounded-t focus:border-solid focus:border-[#243B5A] focus:bg-[#EEF3F9] focus:outline-none',
    filled
      ? 'border-[#354F73]/55 bg-[#FAF8F3]/70 text-[#111827]'
      : 'border-[#B99A62] bg-[#FFFBF2] text-[#111827] placeholder:text-[#9A742B]/80',
    extra,
  ]
    .filter(Boolean)
    .join(' ');
}

const SHEET_SIG_INPUT =
  'w-full max-w-[200px] mx-auto border-b border-dashed border-[#9CA3AF] bg-transparent px-1.5 py-0.5 text-center text-[11px] text-[#374151] placeholder:text-[#9CA3AF] focus:border-[#243B5A] focus:bg-[#FAF8F3] focus:outline-none';

/**
 * Direct single-page interactive replica of the official Word «فرم رسیدگی به صورت وضعیت»
 * (مدیریت اداره گلزار شهدا). Every question-mark slot (؟؟؟) is laid out row-for-row
 * matching the official Word template, with automatic calculations and 1-click next-blank jump.
 */
export const StatementPaperSheetEditor: React.FC<StatementPaperSheetEditorProps> = ({
  statement,
  onChange,
  defaults,
  people = [],
}) => {
  const peopleListId = useId();
  const sheetRootRef = useRef<HTMLDivElement | null>(null);
  const calc = useMemo(() => calculateStatementFinancials(statement), [statement]);
  const sig = useMemo(
    () => resolveStatementSignatories(statement, defaults),
    [statement, defaults]
  );

  const stageMap = useMemo(
    () => new Map((statement.workflowStages ?? []).map((s) => [s.key, s])),
    [statement.workflowStages]
  );

  const patch = (partial: Partial<ProgressStatement>) => {
    onChange({ ...statement, ...partial });
  };

  const patchStageName = (key: StatementWorkflowStage['key'], responsibleName: string) => {
    const existing =
      statement.workflowStages && statement.workflowStages.length > 0
        ? statement.workflowStages
        : createDefaultWorkflowStages();
    const updated = existing.map((st) => (st.key === key ? { ...st, responsibleName } : st));
    onChange({ ...statement, workflowStages: updated });
  };

  const patchOverride = (
    key: keyof NonNullable<ProgressStatement['stageSignatoryOverrides']>,
    value: string
  ) => {
    onChange({
      ...statement,
      stageSignatoryOverrides: {
        ...(statement.stageSignatoryOverrides ?? {}),
        [key]: value,
      },
    });
  };

  const penaltiesVal = statement.penaltiesAmount ?? statement.penaltiesAndShortfall ?? 0;
  const shortfallVal = statement.workShortfallAmount ?? 0;
  const vatDisplayVal = statement.vatEnabled ? calc.effectiveVatAmount : 0;

  const autoWords =
    statement.currentStatementAmount > 0
      ? numberToPersianWords(statement.currentStatementAmount)
      : '';
  const displayedWords = statement.amountInWordsManualOverride
    ? statement.currentStatementAmountWords ?? ''
    : autoWords;

  const supervisorName = stageMap.get('supervisor')?.responsibleName ?? '';
  const managementName = stageMap.get('management')?.responsibleName ?? '';
  const officeChiefName = statement.stageSignatoryOverrides?.officeChiefName ?? '';
  const hseName = stageMap.get('hse')?.responsibleName ?? '';
  const ceoName =
    statement.stageSignatoryOverrides?.ceoFullName ??
    defaults?.ceoFullName ??
    'محمدجواد تاجیک';
  const budgetChiefName = stageMap.get('funding')?.responsibleName ?? '';
  const planningDeputyName = statement.stageSignatoryOverrides?.planningDeputyName ?? '';
  const financeDeputyName = stageMap.get('finance_referral')?.responsibleName ?? '';

  const activePeople = useMemo(
    () => people.filter((p) => p.active !== false),
    [people]
  );

  const hasAnyAmount =
    statement.currentStatementAmount > 0 ||
    vatDisplayVal > 0 ||
    penaltiesVal > 0 ||
    shortfallVal > 0;

  const keyCompletion = useMemo(() => {
    const checks = [
      Boolean(statement.statementNumber?.trim()),
      Boolean(statement.contractDate?.trim()),
      Boolean(statement.ceoOrderNumber?.trim()),
      calc.modifiedContractAmount > 0,
      Boolean(statement.projectTitle?.trim()),
      Boolean(statement.contractorName?.trim()),
      Boolean(statement.contractOrOrderNumber?.trim()),
      statement.currentStatementAmount > 0,
      Boolean(statement.workPeriodFrom?.trim() && statement.workPeriodTo?.trim()),
      Boolean(statement.budgetCode?.trim()),
    ];
    const filled = checks.filter(Boolean).length;
    return { filled, total: checks.length };
  }, [statement, calc.modifiedContractAmount]);

  const jumpToNextEmptyBlank = () => {
    const root = sheetRootRef.current;
    if (!root) return;
    const inputs = Array.from(
      root.querySelectorAll<HTMLInputElement>('input[data-blank-slot="true"]')
    );
    const nextEmpty = inputs.find((el) => !el.value || !el.value.trim());
    if (nextEmpty) {
      nextEmpty.scrollIntoView({ behavior: 'smooth', block: 'center' });
      nextEmpty.focus();
    }
  };

  return (
    <div
      ref={sheetRootRef}
      className="mx-auto max-w-[880px] rounded-xl border border-[#2B3033] bg-[#FFFFFF] p-4 sm:p-6 text-[#111827] shadow-[0_6px_24px_rgba(29,50,80,0.08)] space-y-3"
    >
      {activePeople.length > 0 && (
        <datalist id={peopleListId}>
          {activePeople.map((p) => (
            <option key={p.id} value={p.fullName}>
              {p.roleTitle}
            </option>
          ))}
        </datalist>
      )}

      {/* Compact Completion & Quick-Jump Helper Strip (non-printable guide) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2 text-[#243B5A]">
          <CheckCircle2
            className={`h-3.5 w-3.5 ${
              keyCompletion.filled === keyCompletion.total ? 'text-[#2D6A4F]' : 'text-[#B99A62]'
            }`}
          />
          <span className="font-semibold">
            تکمیل جاهای خالی (؟؟؟): {toPersianDigits(keyCompletion.filled)} از{' '}
            {toPersianDigits(keyCompletion.total)} فیلد اصلی
          </span>
          <span className="hidden sm:inline text-[#788290]">
            · جمع تجمعی و حروف مبلغ به‌صورت خودکار محاسبه می‌شوند (۲۵٪ و ارزش افزوده صرفاً دستی)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {keyCompletion.filled < keyCompletion.total && (
            <button
              type="button"
              onClick={jumpToNextEmptyBlank}
              className="inline-flex items-center gap-1 rounded border border-[#B99A62] bg-[#FFFBF2] px-2.5 py-1 text-[10.5px] font-semibold text-[#7A571A] hover:bg-[#F5EBD4] cursor-pointer"
            >
              <ArrowDownCircle className="h-3 w-3" />
              <span>پرش به فیلد خالی بعدی</span>
            </button>
          )}
        </div>
      </div>

      {/* Official Centered Header matching Word Document */}
      <div className="text-center space-y-0.5 pb-2">
        <div className="text-xs font-bold text-[#111827]">بسمه تعالی</div>
        <div className="text-base font-extrabold text-[#111827]">فرم رسیدگی به صورت وضعیت</div>
        <div className="text-xs font-bold text-[#243B5A]">
          {sig.managementManagerTitle || 'مدیریت اداره گلزار شهدا'}
        </div>
      </div>

      {/* Main 7-Box Official A4 Frame (100% Aligned with Word Document Layout) */}
      <div className="border border-[#1F2937] divide-y divide-[#1F2937] text-xs">
        {/* BOX 1: Exact 6 Paired Rows (Right Column <-> Left Column Aligned Row-by-Row!) */}
        <div className="p-3.5 sm:p-4 space-y-2.5">
          {/* Row 1: صورت وضعیت شماره: ؟؟؟  |  تاریخ قرارداد: ؟؟؟ */}
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2 items-center">
            <div className="flex items-center gap-2">
              <label className="shrink-0 font-bold text-[#111827]">صورت وضعیت شماره:</label>
              <input
                type="text"
                data-blank-slot="true"
                value={toPersianDigits(statement.statementNumber)}
                onChange={(e) => patch({ statementNumber: toPersianDigits(e.target.value) })}
                placeholder="؟؟؟"
                className={getSlotClass(Boolean(statement.statementNumber.trim()), 'flex-1 min-w-0 font-semibold')}
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="shrink-0 font-bold text-[#111827]">تاریخ قرارداد:</label>
              <div className="flex-1 min-w-0 max-w-[200px]">
                <JalaliDateInput
                  value={statement.contractDate ?? ''}
                  onChange={(v) => patch({ contractDate: v })}
                  compact
                  placeholder="؟؟؟ (تاریخ شمسی)"
                  ariaLabel="تاریخ قرارداد"
                />
              </div>
            </div>
          </div>

          {/* Row 2: براساس دستور نامه: ؟؟؟  |  مبلغ قرارداد: ؟؟؟ */}
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2 items-start">
            <div className="flex items-center gap-2 pt-0.5">
              <label className="shrink-0 font-bold text-[#111827]">براساس دستور نامه:</label>
              <input
                type="text"
                data-blank-slot="true"
                value={toPersianDigits(statement.ceoOrderNumber ?? '')}
                onChange={(e) => patch({ ceoOrderNumber: toPersianDigits(e.target.value) })}
                placeholder="؟؟؟"
                className={getSlotClass(Boolean(statement.ceoOrderNumber?.trim()), 'flex-1 min-w-0')}
              />
            </div>
            <div className="flex items-start gap-2">
              <label className="shrink-0 pt-1 font-bold text-[#111827]">مبلغ قرارداد:</label>
              <div className="flex-1 min-w-0">
                <MoneyInput
                  compact
                  value={calc.modifiedContractAmount}
                  onValueChange={(num) =>
                    patch({
                      initialContractAmount: num,
                      contractAdjustmentAmount: 0,
                    })
                  }
                  placeholder="؟؟؟"
                  className={getSlotClass(calc.modifiedContractAmount > 0, 'w-full')}
                />
              </div>
              <span className="shrink-0 pt-1 text-[11px] text-[#5B6573]">ریال</span>
            </div>
          </div>

          {/* Row 3: نام پروژه: ؟؟؟  |  مبلغ ۲۵٪ افزایش قرارداد: ؟؟؟ (اختیاری - بدون محاسبه خودکار) */}
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2 items-start">
            <div className="flex items-center gap-2 pt-0.5">
              <label className="shrink-0 font-bold text-[#111827]">نام پروژه:</label>
              <input
                type="text"
                data-blank-slot="true"
                value={toPersianDigits(statement.projectTitle)}
                onChange={(e) => patch({ projectTitle: toPersianDigits(e.target.value) })}
                placeholder="؟؟؟"
                className={getSlotClass(Boolean(statement.projectTitle.trim()), 'flex-1 min-w-0')}
              />
            </div>
            <div className="flex items-start gap-2">
              <label className="shrink-0 pt-1 font-bold text-[#111827]">
                مبلغ ۲۵٪ افزایش قرارداد:
              </label>
              <div className="flex-1 min-w-0">
                <MoneyInput
                  compact
                  value={statement.twentyFivePercentIncreaseAmount ?? 0}
                  onValueChange={(num) =>
                    patch({
                      twentyFivePercentIncreaseAmount: num,
                      apply25PercentCeiling: num > 0,
                    })
                  }
                  placeholder="؟؟؟ (در صورت وجود)"
                  ariaLabel="مبلغ ۲۵ درصد افزایش قرارداد"
                  className={getSlotClass(
                    Number(statement.twentyFivePercentIncreaseAmount || 0) > 0,
                    'w-full'
                  )}
                />
              </div>
              <span className="shrink-0 pt-1 text-[11px] text-[#5B6573]">ریال</span>
            </div>
          </div>

          {/* Row 4: پیمانکار: ؟؟؟  |  مبلغ صورت وضعیت تجمعی قبل: ؟؟؟ */}
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2 items-start">
            <div className="flex items-center gap-2 pt-0.5">
              <label className="shrink-0 font-bold text-[#111827]">پیمانکار:</label>
              <input
                type="text"
                data-blank-slot="true"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={toPersianDigits(statement.contractorName)}
                onChange={(e) => patch({ contractorName: toPersianDigits(e.target.value) })}
                placeholder="؟؟؟"
                className={getSlotClass(Boolean(statement.contractorName.trim()), 'flex-1 min-w-0')}
              />
            </div>
            <div className="flex items-start gap-2">
              <label className="shrink-0 pt-1 font-bold text-[#111827]">
                مبلغ صورت وضعیت تجمعی قبل:
              </label>
              <div className="flex-1 min-w-0">
                <MoneyInput
                  compact
                  value={statement.previousStatementsTotal}
                  onValueChange={(num) => patch({ previousStatementsTotal: num })}
                  placeholder="؟؟؟"
                  className={getSlotClass(statement.previousStatementsTotal > 0, 'w-full')}
                />
              </div>
              <span className="shrink-0 pt-1 text-[11px] text-[#5B6573]">ریال</span>
            </div>
          </div>

          {/* Row 5: شماره قرارداد: ؟؟؟  |  مبلغ صورت وضعیت ارائه شده فعلی (دوره): ؟؟؟ */}
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2 items-start">
            <div className="flex items-center gap-2 pt-0.5">
              <label className="shrink-0 font-bold text-[#111827]">شماره قرارداد:</label>
              <input
                type="text"
                data-blank-slot="true"
                value={toPersianDigits(statement.contractOrOrderNumber)}
                onChange={(e) => patch({ contractOrOrderNumber: toPersianDigits(e.target.value) })}
                placeholder="؟؟؟"
                className={getSlotClass(Boolean(statement.contractOrOrderNumber.trim()), 'flex-1 min-w-0')}
              />
            </div>
            <div className="flex items-start gap-2">
              <label className="shrink-0 pt-1 font-bold text-[#1D3250]">
                مبلغ صورت وضعیت ارائه شده فعلی (دوره):
              </label>
              <div className="flex-1 min-w-0">
                <MoneyInput
                  compact
                  value={statement.currentStatementAmount}
                  onValueChange={(num) => patch({ currentStatementAmount: num })}
                  placeholder="؟؟؟"
                  className={getSlotClass(
                    statement.currentStatementAmount > 0,
                    'w-full font-semibold'
                  )}
                />
              </div>
              <span className="shrink-0 pt-1 text-[11px] text-[#5B6573]">ریال</span>
            </div>
          </div>

          {/* Row 6: دوره کارکرد: ؟؟؟ تا ؟؟؟  |  مبلغ صورت وضعیت تجمیعی: ؟؟؟ */}
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2 items-center">
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="shrink-0 font-bold text-[#111827]">دوره کارکرد:</label>
              <div className="w-[126px]">
                <JalaliDateInput
                  value={statement.workPeriodFrom ?? ''}
                  onChange={(v) => patch({ workPeriodFrom: v })}
                  compact
                  placeholder="؟؟؟ (از)"
                  ariaLabel="شروع دوره کارکرد"
                />
              </div>
              <span className="font-semibold text-[#374151]">تا</span>
              <div className="w-[126px]">
                <JalaliDateInput
                  value={statement.workPeriodTo ?? ''}
                  onChange={(v) => patch({ workPeriodTo: v })}
                  compact
                  placeholder="؟؟؟ (تا)"
                  ariaLabel="پایان دوره کارکرد"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 rounded border border-[#CAD6E6] bg-[#EEF3F9]/80 px-2.5 py-1">
              <span className="font-bold text-[#1D3250]">مبلغ صورت وضعیت تجمیعی:</span>
              <span className="tabular-nums font-bold text-[#1D3250]">
                {calc.cumulativeAmount > 0
                  ? `${formatAmount(calc.cumulativeAmount)} ریال`
                  : '؟؟؟ (محاسبه خودکار)'}
              </span>
            </div>
          </div>
        </div>

        {/* BOX 2: رئیس دفتر مدیریت سازمان */}
        <div className="p-3.5 sm:p-4 space-y-3">
          <div className="font-bold text-[#111827]">
            {sig.officeChiefTitle || 'رئیس دفتر مدیریت سازمان'}
          </div>
          <p className="leading-8 text-justify text-[#1F2937]">
            با توجه به بررسی بعمل آمده در خصوص صورت وضعیت پیوست پرداخت مبلغ
            <MoneyInput
              inline
              showWords={false}
              value={statement.currentStatementAmount}
              onValueChange={(num) => patch({ currentStatementAmount: num })}
              placeholder="؟؟؟"
              ariaLabel="مبلغ پرداختی صورت وضعیت"
              className={getSlotClass(
                statement.currentStatementAmount > 0,
                'w-32 sm:w-36 font-semibold text-[#1D3250] mx-1'
              )}
            />
            ریال به‌علاوه مبلغ
            <MoneyInput
              inline
              showWords={false}
              value={vatDisplayVal}
              onValueChange={(num) =>
                patch({
                  vatEnabled: num > 0,
                  vatManualOverride: true,
                  vatAmount: num,
                })
              }
              placeholder="؟؟؟"
              ariaLabel="مبلغ ارزش افزوده"
              className={getSlotClass(
                vatDisplayVal > 0,
                'w-28 sm:w-32 font-semibold text-[#1D3250] mx-1'
              )}
            />
            ریال ارزش افزوده پس از کسر مبلغ
            <MoneyInput
              inline
              showWords={false}
              value={penaltiesVal}
              onValueChange={(num) =>
                patch({
                  penaltiesAmount: num,
                  workShortfallAmount: shortfallVal,
                  penaltiesAndShortfall: num + shortfallVal,
                })
              }
              placeholder="؟؟؟"
              ariaLabel="مبلغ جریمه"
              className={getSlotClass(
                penaltiesVal > 0,
                'w-28 sm:w-32 font-semibold text-[#1D3250] mx-1'
              )}
            />
            ریال جریمه و مبلغ
            <MoneyInput
              inline
              showWords={false}
              value={shortfallVal}
              onValueChange={(num) =>
                patch({
                  penaltiesAmount: penaltiesVal,
                  workShortfallAmount: num,
                  penaltiesAndShortfall: penaltiesVal + num,
                })
              }
              placeholder="؟؟؟"
              ariaLabel="مبلغ کسر کار"
              className={getSlotClass(
                shortfallVal > 0,
                'w-28 sm:w-32 font-semibold text-[#1D3250] mx-1'
              )}
            />
            ریال کسر کار مورد تائید می‌باشد.
          </p>

          {hasAnyAmount && (
            <div className="space-y-1.5 rounded-lg bg-[#F5F8FC] border border-[#DCE5F0] px-3 py-2 text-[11px] text-[#243B5A]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  جمع قابل پرداخت پس از اعمال ارزش افزوده، جریمه و کسرکار:{' '}
                  <strong className="tabular-nums text-[#2D6A4F]">
                    {formatRial(calc.netPayableAmount)}
                  </strong>
                </span>
                {calc.netPayableAmount > 0 && (
                  <span className="text-[#2D6A4F]">
                    ({formatCurrencyWordsHelper(calc.netPayableAmount, 'ریال')})
                  </span>
                )}
              </div>
              {(vatDisplayVal > 0 || penaltiesVal > 0 || shortfallVal > 0) && (
                <div className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-[#DCE5F0] pt-1 text-[10.5px] text-[#2D6A4F]">
                  {vatDisplayVal > 0 && (
                    <span>
                      <strong className="text-[#243B5A]">ارزش افزوده:</strong>{' '}
                      {formatCurrencyWordsHelper(vatDisplayVal, 'ریال')}
                    </span>
                  )}
                  {penaltiesVal > 0 && (
                    <span>
                      <strong className="text-[#243B5A]">جریمه:</strong>{' '}
                      {formatCurrencyWordsHelper(penaltiesVal, 'ریال')}
                    </span>
                  )}
                  {shortfallVal > 0 && (
                    <span>
                      <strong className="text-[#243B5A]">کسر کار:</strong>{' '}
                      {formatCurrencyWordsHelper(shortfallVal, 'ریال')}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 pt-2 text-center sm:grid-cols-3">
            <div className="space-y-1">
              <div className="font-bold text-[#111827]">ناظر</div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={supervisorName}
                onChange={(e) => patchStageName('supervisor', e.target.value)}
                placeholder="اسم و امضاء"
                className={SHEET_SIG_INPUT}
              />
            </div>
            <div className="space-y-1">
              <div className="font-bold text-[#111827]">
                {sig.managementManagerTitle || 'مدیریت اداره گلزار شهدا'}
              </div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={managementName}
                onChange={(e) => patchStageName('management', e.target.value)}
                placeholder="اسم و امضاء"
                className={SHEET_SIG_INPUT}
              />
            </div>
            <div className="space-y-1">
              <div className="font-bold text-[#111827]">
                {sig.officeChiefTitle || 'رئیس دفتر مدیریت سازمان'}
              </div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={officeChiefName}
                onChange={(e) => patchOverride('officeChiefName', e.target.value)}
                placeholder="اسم و امضاء"
                className={SHEET_SIG_INPUT}
              />
            </div>
          </div>
        </div>

        {/* BOX 3: مدیر عامل محترم سازمان (دفتر مدیریت) */}
        <div className="p-3.5 sm:p-4 space-y-2.5">
          <div className="font-bold text-[#111827]">مدیر عامل محترم سازمان</div>
          <div className="text-[#1F2937]">با سلام و احترام؛</div>
          <p className="leading-8 text-justify text-[#1F2937]">
            به پیوست یک نسخه صورت وضعیت به مبلغ
            <MoneyInput
              inline
              showWords={false}
              value={statement.currentStatementAmount}
              onValueChange={(num) => patch({ currentStatementAmount: num })}
              placeholder="؟؟؟"
              ariaLabel="مبلغ صورت وضعیت در نامه مدیرعامل"
              className={getSlotClass(
                statement.currentStatementAmount > 0,
                'w-32 sm:w-36 font-semibold text-[#1D3250] mx-1'
              )}
            />
            ریال به حروف
            <input
              type="text"
              value={displayedWords}
              onChange={(e) => {
                const v = e.target.value;
                patch({
                  amountInWordsManualOverride: v.trim().length > 0,
                  currentStatementAmountWords: v,
                });
              }}
              placeholder="؟؟؟ (تکمیل خودکار با ورود عدد)"
              aria-label="مبلغ صورت وضعیت به حروف"
              className={getSlotClass(
                Boolean(displayedWords.trim()),
                'mx-1 w-full sm:w-72 text-[#2D6A4F]'
              )}
            />
            ریال مورد تائید این معاونت می‌باشد. جهت پرداخت پس از کسر جریمه، کسرکار و کلیه کسورات قانونی، علی‌الحساب و پیش‌پرداخت ارسال می‌گردد، خواهشمند است دستور فرمائید ضمن تعهد اعتبار وفق ضوابط و مقررات اقدام نمایند.
          </p>

          <div className="flex justify-end pt-2">
            <div className="w-full sm:w-2/5 text-center space-y-1">
              <div className="font-bold text-[#111827]">دفتر مدیریت</div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={managementName}
                onChange={(e) => patchStageName('management', e.target.value)}
                placeholder="اسم و امضاء"
                className={SHEET_SIG_INPUT}
              />
            </div>
          </div>
        </div>

        {/* BOX 4: مدیرعامل محترم سازمان (HSE) */}
        <div className="p-3.5 sm:p-4 space-y-2.5">
          <div className="font-bold text-[#111827]">مدیرعامل محترم سازمان</div>
          <div className="leading-8 text-justify text-[#1F2937]">
            با سلام و احترام، عملکرد پیمانکار فوق‌الذکر به لحاظ رعایت موازین سیستم مدیریت HSE{' '}
            <span className="inline-flex flex-wrap items-center gap-3 mx-1.5 rounded border border-[#E2DDD0] bg-[#FAF8F3] px-2.5 py-0.5 align-middle">
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#2D6A4F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={statement.hseApproved === true}
                  onChange={() =>
                    patch({ hseApproved: statement.hseApproved === true ? null : true })
                  }
                  className="h-3.5 w-3.5 accent-[#2D6A4F]"
                />
                <span>مورد تائید می‌باشد</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#9E3B3B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={statement.hseApproved === false}
                  onChange={() =>
                    patch({ hseApproved: statement.hseApproved === false ? null : false })
                  }
                  className="h-3.5 w-3.5 accent-[#9E3B3B]"
                />
                <span>مورد تائید نمی‌باشد</span>
              </label>
            </span>{' '}
            و با توجه به ارزیابی و مشکلات موجود مبلغ
            <MoneyInput
              inline
              showWords={false}
              value={statement.hseFineAmount}
              onValueChange={(num) => patch({ hseFineAmount: num })}
              placeholder="؟؟؟"
              ariaLabel="مبلغ جریمه HSE"
              className={getSlotClass(
                Number(statement.hseFineAmount || 0) > 0,
                'w-28 sm:w-32 font-semibold text-[#1D3250] mx-1'
              )}
            />
            ریال به عنوان جریمه از صورت وضعیت پیمانکار کسر می‌گردد.
          </div>

          {Number(statement.hseFineAmount || 0) > 0 && (
            <div
              dir="rtl"
              className="rounded-lg border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-1.5 text-[10.5px] text-[#2D6A4F]"
            >
              <strong className="text-[#243B5A]">جریمه HSE به حروف:</strong>{' '}
              {formatCurrencyWordsHelper(statement.hseFineAmount, 'ریال')}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <div className="w-full sm:w-2/5 text-center space-y-1">
              <div className="font-bold text-[#111827]">
                {sig.hseChiefTitle || 'سرپرست اداره سلامت، ایمنی و محیط زیست'}
              </div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={hseName}
                onChange={(e) => patchStageName('hse', e.target.value)}
                placeholder="نام و امضاء"
                className={SHEET_SIG_INPUT}
              />
            </div>
          </div>
        </div>

        {/* BOX 5: دستور مدیرعامل */}
        <div className="p-3.5 sm:p-4 space-y-2">
          <div className="font-bold text-[#111827]">
            {sig.planningDeputyTitle || 'معاون محترم برنامه‌ریزی و سرمایه انسانی'}
          </div>
          <div className="font-bold text-[#111827]">
            {sig.financeDeputyTitle || 'معاون محترم مالی و اقتصادی'}
          </div>
          <p className="leading-7 text-[#1F2937]">
            با عنایت به مراتب فوق‌الذکر مقتضی است بررسی و اقدام لازم وفق مقررات قانونی معمول گردد.
          </p>

          <div className="flex justify-end pt-2">
            <div className="w-full sm:w-2/5 text-center space-y-1">
              <div className="font-bold text-[#111827]">
                {sig.ceoRoleTitle || 'مدیرعامل سازمان بهشت زهرا(س)'}
              </div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={ceoName}
                onChange={(e) => patchOverride('ceoFullName', e.target.value)}
                placeholder="نام مدیرعامل"
                className={`${SHEET_SIG_INPUT} font-bold text-[#111827]`}
              />
            </div>
          </div>
        </div>

        {/* BOX 6: تأمین اعتبار (امور بودجه و اعتبارات) */}
        <div className="p-3.5 sm:p-4 space-y-3">
          <div className="font-bold text-[#111827]">
            {sig.financeDeputyTitle || 'معاون محترم مالی و اقتصادی'}
          </div>
          <p className="leading-8 text-justify text-[#1F2937]">
            با سلام، احتراماً با عنایت به بررسی بعمل آمده تأمین اعتبار صورت وضعیت مذکور از محل کد بودجه
            <input
              type="text"
              data-blank-slot="true"
              dir="ltr"
              value={toPersianDigits(statement.budgetCode ?? '')}
              onChange={(e) => patch({ budgetCode: toPersianDigits(e.target.value) })}
              placeholder="؟؟؟"
              aria-label="کد بودجه تأمین اعتبار"
              className={getSlotClass(
                Boolean(statement.budgetCode?.trim()),
                'mx-1.5 w-44 text-center font-semibold text-[#1D3250]'
              )}
            />
            انجام گردید لذا دستور فرمائید اقدام لازم با رعایت ضوابط و مقررات قانونی معمول شود.
          </p>

          <div className="grid grid-cols-1 gap-3 pt-2 text-center sm:grid-cols-2">
            <div className="space-y-1">
              <div className="font-bold text-[#111827]">
                {sig.budgetChiefTitle || 'رئیس امور بودجه و اعتبارات'}
              </div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={budgetChiefName}
                onChange={(e) => patchStageName('funding', e.target.value)}
                placeholder="نام و امضاء"
                className={SHEET_SIG_INPUT}
              />
            </div>
            <div className="space-y-1">
              <div className="font-bold text-[#111827]">
                {(sig.planningDeputyTitle || 'معاون برنامه‌ریزی و سرمایه انسانی').replace(
                  'محترم ',
                  ''
                )}
              </div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={planningDeputyName}
                onChange={(e) => patchOverride('planningDeputyName', e.target.value)}
                placeholder="نام و امضاء"
                className={SHEET_SIG_INPUT}
              />
            </div>
          </div>
        </div>

        {/* BOX 7: مسئول امور رسیدگی اسناد */}
        <div className="p-3.5 sm:p-4 space-y-2">
          <div className="font-bold text-[#111827]">
            {sig.accountingOfficerTitle || 'مسئول امور رسیدگی اسناد'}
          </div>
          <p className="leading-7 text-[#1F2937]">
            مقتضی است وفق مقررات و ضوابط اقدام نمائید.
          </p>

          <div className="flex justify-end pt-2">
            <div className="w-full sm:w-2/5 text-center space-y-1">
              <div className="font-bold text-[#111827]">
                {(sig.financeDeputyTitle || 'معاون مالی و اقتصادی').replace('محترم ', '')}
              </div>
              <input
                type="text"
                list={activePeople.length > 0 ? peopleListId : undefined}
                value={financeDeputyName}
                onChange={(e) => patchStageName('finance_referral', e.target.value)}
                placeholder="نام و امضاء"
                className={SHEET_SIG_INPUT}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
