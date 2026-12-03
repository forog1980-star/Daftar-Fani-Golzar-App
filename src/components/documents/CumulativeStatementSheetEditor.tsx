import React, { useId, useMemo, useRef } from 'react';
import { ArrowDownCircle, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { Person } from '../../types';
import {
  CumulativeStatementDraft,
  CumulativeStatementRow,
  computeCumulativeStatementTotal,
} from '../../utils/cumulativeStatementExporter';
import {
  formatAmount,
  formatCurrencyWordsHelper,
  generateId,
  toPersianDigits,
} from '../../utils/format';
import { MoneyInput } from '../common/FormattedNumberInput';
import { JalaliDateInput } from '../common/JalaliDateInput';

interface CumulativeStatementSheetEditorProps {
  draft: CumulativeStatementDraft;
  onChange: (next: CumulativeStatementDraft) => void;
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

/**
 * Interactive single-page 1:1 replica of the standard «صورت وضعیت تجمیعی» Word/PDF form.
 * Every blank (؟؟؟) sits in its exact position matching the official letter layout.
 */
export const CumulativeStatementSheetEditor: React.FC<CumulativeStatementSheetEditorProps> = ({
  draft,
  onChange,
  people = [],
}) => {
  const peopleListId = useId();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const activePeople = useMemo(() => people.filter((p) => p.active !== false), [people]);

  const patch = (partial: Partial<CumulativeStatementDraft>) => {
    onChange({ ...draft, ...partial });
  };

  const autoSum = useMemo(
    () =>
      (draft.rows ?? []).reduce(
        (sum, r) => sum + Math.max(0, Math.round(Number(r.amount || 0))),
        0
      ),
    [draft.rows]
  );

  const effectiveTotal = computeCumulativeStatementTotal(draft);

  const updateRow = (rowId: string, partial: Partial<CumulativeStatementRow>) => {
    patch({
      rows: draft.rows.map((r) => (r.id === rowId ? { ...r, ...partial } : r)),
    });
  };

  const addRow = () => {
    const nextIdx = draft.rows.length + 1;
    patch({
      rows: [
        ...draft.rows,
        {
          id: generateId('crow'),
          statementLabel: `صورت وضعیت ${toPersianDigits(nextIdx)}`,
          amount: 0,
          submissionDate: '',
        },
      ],
    });
  };

  const removeRow = (rowId: string) => {
    if (draft.rows.length <= 1) return;
    patch({
      rows: draft.rows.filter((r) => r.id !== rowId),
    });
  };

  const keyCompletion = useMemo(() => {
    const checks = [
      Boolean(draft.letterNumber.trim()),
      Boolean(draft.letterDate.trim()),
      Boolean(draft.recipientName.trim()),
      Boolean(draft.subjectProjectName.trim()),
      Boolean(draft.subjectExecutor.trim()),
      Boolean(draft.orderLetterNumber.trim()),
      Boolean(draft.contractNumber.trim()),
      draft.rows.some((r) => r.amount > 0),
    ];
    return { filled: checks.filter(Boolean).length, total: checks.length };
  }, [draft]);

  const jumpToNextBlank = () => {
    const root = sheetRef.current;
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
      ref={sheetRef}
      className="mx-auto max-w-[860px] rounded-xl border border-[#2B3033] bg-[#FFFFFF] p-5 sm:p-8 text-[#111827] shadow-[0_6px_24px_rgba(29,50,80,0.08)] space-y-4"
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

      {/* Non-printable quick completion bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2DDD0] bg-[#FAF8F3] px-3 py-2 text-[11px]">
        <div className="flex items-center gap-2 text-[#243B5A]">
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
            · جمع کل جدول به‌صورت خودکار محاسبه و با اعداد فارسی چاپ می‌شود
          </span>
        </div>
        {keyCompletion.filled < keyCompletion.total && (
          <button
            type="button"
            onClick={jumpToNextBlank}
            className="inline-flex items-center gap-1 rounded border border-[#B99A62] bg-[#FFFBF2] px-2.5 py-1 text-[10.5px] font-semibold text-[#7A571A] hover:bg-[#F5EBD4] cursor-pointer"
          >
            <ArrowDownCircle className="h-3 w-3" />
            <span>پرش به فیلد خالی بعدی</span>
          </button>
        )}
      </div>

      {/* 1. بسمه تعالی */}
      <div className="text-center text-sm font-bold text-[#000000]">بسمه تعالی</div>

      {/* 2. Left-aligned Header Block (شماره / تاریخ / پیوست) matching PDF */}
      <div className="flex justify-end">
        <div className="w-full max-w-[260px] space-y-2 text-xs">
          <div className="flex items-center gap-2">
            <label className="w-12 shrink-0 font-bold text-[#000000]">شماره:</label>
            <input
              type="text"
              data-blank-slot="true"
              value={toPersianDigits(draft.letterNumber)}
              onChange={(e) => patch({ letterNumber: toPersianDigits(e.target.value) })}
              placeholder="؟؟؟"
              className={getSlotClass(Boolean(draft.letterNumber.trim()), 'flex-1 min-w-0 font-semibold')}
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="w-12 shrink-0 font-bold text-[#000000]">تاریخ:</label>
            <div className="flex-1 min-w-0">
              <JalaliDateInput
                compact
                value={draft.letterDate}
                onChange={(v) => patch({ letterDate: v })}
                placeholder="؟؟؟"
                ariaLabel="تاریخ نامه"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="w-12 shrink-0 font-bold text-[#000000]">پیوست:</label>
            <input
              type="text"
              data-blank-slot="true"
              value={toPersianDigits(draft.attachmentText)}
              onChange={(e) => patch({ attachmentText: toPersianDigits(e.target.value) })}
              placeholder="؟؟؟"
              className={getSlotClass(Boolean(draft.attachmentText.trim()), 'flex-1 min-w-0')}
            />
          </div>
        </div>
      </div>

      {/* 3. Centered Bold Title */}
      <div className="text-center text-base font-extrabold text-[#000000] pt-1 pb-2">
        صورت وضعیت تجمیعی
      </div>

      {/* 4. Addressee, Subject, Greeting */}
      <div className="space-y-3 text-xs sm:text-[13px] leading-8">
        <div className="flex flex-wrap items-center gap-2 font-bold text-[#000000]">
          <span>جناب آقای</span>
          <input
            type="text"
            data-blank-slot="true"
            list={activePeople.length > 0 ? peopleListId : undefined}
            value={toPersianDigits(draft.recipientName)}
            onChange={(e) => patch({ recipientName: toPersianDigits(e.target.value) })}
            placeholder="؟؟؟"
            className={getSlotClass(Boolean(draft.recipientName.trim()), 'w-56 sm:w-72 font-bold')}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#000000]">
          <span>موضوع: ارسال صورت وضعیت تجمیعی پروژه «</span>
          <input
            type="text"
            data-blank-slot="true"
            value={toPersianDigits(draft.subjectProjectName)}
            onChange={(e) => {
              const val = toPersianDigits(e.target.value);
              patch({
                subjectProjectName: val,
                contractTopic:
                  !draft.contractTopic || draft.contractTopic === draft.subjectProjectName
                    ? val
                    : draft.contractTopic,
              });
            }}
            placeholder="؟؟؟"
            className={getSlotClass(
              Boolean(draft.subjectProjectName.trim()),
              'w-52 sm:w-64 font-bold'
            )}
          />
          <span>» مجری طرح:</span>
          <input
            type="text"
            data-blank-slot="true"
            list={activePeople.length > 0 ? peopleListId : undefined}
            value={toPersianDigits(draft.subjectExecutor)}
            onChange={(e) => {
              const val = toPersianDigits(e.target.value);
              patch({
                subjectExecutor: val,
                executorName:
                  !draft.executorName || draft.executorName === draft.subjectExecutor
                    ? val
                    : draft.executorName,
              });
            }}
            placeholder="؟؟؟"
            className={getSlotClass(
              Boolean(draft.subjectExecutor.trim()),
              'w-44 sm:w-56 font-bold'
            )}
          />
        </div>

        <div className="font-bold text-[#000000]">با سلام و احترام؛</div>

        {/* 5. Opening Paragraph with inline blanks */}
        <p className="text-justify leading-9 text-[#111827]">
          پیرو دستور نامه شماره
          <input
            type="text"
            data-blank-slot="true"
            value={toPersianDigits(draft.orderLetterNumber)}
            onChange={(e) => patch({ orderLetterNumber: toPersianDigits(e.target.value) })}
            placeholder="؟؟؟"
            aria-label="شماره دستور نامه"
            className={getSlotClass(
              Boolean(draft.orderLetterNumber.trim()),
              'mx-1.5 w-32 sm:w-36 font-semibold'
            )}
          />
          و عطف به قرارداد شماره
          <input
            type="text"
            data-blank-slot="true"
            value={toPersianDigits(draft.contractNumber)}
            onChange={(e) => patch({ contractNumber: toPersianDigits(e.target.value) })}
            placeholder="؟؟؟"
            aria-label="شماره قرارداد"
            className={getSlotClass(
              Boolean(draft.contractNumber.trim()),
              'mx-1.5 w-32 sm:w-36 font-semibold'
            )}
          />
          با موضوع «
          <input
            type="text"
            data-blank-slot="true"
            value={toPersianDigits(draft.contractTopic)}
            onChange={(e) => patch({ contractTopic: toPersianDigits(e.target.value) })}
            placeholder="؟؟؟"
            aria-label="موضوع قرارداد"
            className={getSlotClass(Boolean(draft.contractTopic.trim()), 'mx-1 w-48 sm:w-60')}
          />
          » که اجرای آن بر عهده
          <input
            type="text"
            data-blank-slot="true"
            list={activePeople.length > 0 ? peopleListId : undefined}
            value={toPersianDigits(draft.executorName)}
            onChange={(e) => patch({ executorName: toPersianDigits(e.target.value) })}
            placeholder="؟؟؟"
            aria-label="نام مجری طرح"
            className={getSlotClass(Boolean(draft.executorName.trim()), 'mx-1.5 w-40 sm:w-52')}
          />
          (به عنوان مجری طرح) می‌باشد، به پیوست صورت وضعیت تجمیعی خدمات ارائه‌شده مطابق با مشخصات جدول ذیل جهت بررسی، تأیید و طی مراحل اداری و مالی تقدیم حضور می‌گردد:
        </p>
      </div>

      {/* 6. 4-Column RTL Bordered Table matching PDF */}
      <div className="space-y-2 pt-1">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-[#1F2937] text-xs">
            <thead>
              <tr className="bg-[#D9D9D9] text-[#000000]">
                <th className="w-12 border border-[#1F2937] px-2 py-2.5 text-center font-bold">
                  ردیف
                </th>
                <th className="border border-[#1F2937] px-3 py-2.5 text-center font-bold">
                  شماره صورت وضعیت
                </th>
                <th className="w-48 border border-[#1F2937] px-3 py-2.5 text-center font-bold">
                  مبلغ (ریال)
                </th>
                <th className="w-44 border border-[#1F2937] px-3 py-2.5 text-center font-bold">
                  تاریخ ارسال صورت وضعیت
                </th>
                <th className="w-9 border border-[#1F2937] bg-[#F3EFE6] px-1 py-2 text-center text-[10px] text-[#5B6573]">
                  حذف
                </th>
              </tr>
            </thead>
            <tbody>
              {draft.rows.map((row, idx) => (
                <tr key={row.id} className="bg-[#FFFFFF]">
                  <td className="border border-[#1F2937] px-2 py-2 text-center font-semibold tabular-nums">
                    {toPersianDigits(idx + 1)}
                  </td>
                  <td className="border border-[#1F2937] px-2 py-1.5">
                    <input
                      type="text"
                      value={toPersianDigits(row.statementLabel)}
                      onChange={(e) =>
                        updateRow(row.id, { statementLabel: toPersianDigits(e.target.value) })
                      }
                      placeholder={`صورت وضعیت ${toPersianDigits(idx + 1)}`}
                      className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-right text-xs text-[#111827] hover:border-[#E2DDD0] focus:border-[#243B5A] focus:bg-[#FAF8F3] focus:outline-none"
                    />
                  </td>
                  <td className="border border-[#1F2937] px-2 py-1.5">
                    <MoneyInput
                      compact
                      value={row.amount}
                      onValueChange={(num) => updateRow(row.id, { amount: num })}
                      placeholder="؟؟؟"
                      ariaLabel={`مبلغ ${row.statementLabel}`}
                      className={getSlotClass(row.amount > 0, 'w-full text-center font-semibold')}
                    />
                  </td>
                  <td className="border border-[#1F2937] px-2 py-1.5">
                    <JalaliDateInput
                      compact
                      value={row.submissionDate}
                      onChange={(iso) => updateRow(row.id, { submissionDate: iso })}
                      placeholder="؟؟؟"
                      ariaLabel={`تاریخ ارسال ${row.statementLabel}`}
                    />
                  </td>
                  <td className="border border-[#1F2937] px-1 py-1.5 text-center">
                    <button
                      type="button"
                      disabled={draft.rows.length <= 1}
                      onClick={() => removeRow(row.id)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-[#9E3B3B] hover:bg-[#FBF1F1] disabled:opacity-30 cursor-pointer"
                      title="حذف ردیف"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#FAF8F3] font-bold text-[#000000]">
                <td colSpan={2} className="border border-[#1F2937] px-3 py-2.5 text-center font-bold">
                  جمع کل مبلغ تجمیع
                </td>
                <td className="border border-[#1F2937] px-2 py-2 text-center">
                  <div className="space-y-0.5">
                    <div className="tabular-nums font-bold text-[#1D3250]">
                      {effectiveTotal > 0 ? formatAmount(effectiveTotal) : '؟؟؟ (محاسبه خودکار)'}
                    </div>
                    {effectiveTotal > 0 && (
                      <div className="text-[10px] font-normal text-[#2D6A4F]">
                        {formatCurrencyWordsHelper(effectiveTotal, 'ریال')}
                      </div>
                    )}
                  </div>
                </td>
                <td className="border border-[#1F2937] px-3 py-2.5 text-center font-bold">—</td>
                <td className="border border-[#1F2937] px-1 py-2 text-center">
                  <button
                    type="button"
                    onClick={addRow}
                    className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#243B5A] text-[#FFFFFF] hover:bg-[#354F73] cursor-pointer"
                    title="افزودن ردیف صورت وضعیت"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B6573]">
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1 rounded-lg border border-[#243B5A]/40 bg-[#FAF8F3] px-2.5 py-1 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>افزودن ردیف جدید به جدول</span>
          </button>
          {autoSum > 0 && (
            <span className="tabular-nums text-[#2D6A4F]">
              جمع خودکار ردیف‌ها: <strong>{formatAmount(autoSum)} ریال</strong>
            </span>
          )}
        </div>
      </div>

      {/* 7. Closing Paragraph (STRICTLY BELOW THE TABLE) */}
      <p className="text-justify text-xs sm:text-[13px] leading-9 text-[#111827] pt-2">
        خواهشمند است دستور فرمایید ضمن بررسی اسناد و مدارک پیوست، اقدامات مقتضی جهت تأیید و پرداخت صورت وضعیت تجمیعی مذکور مبذول گردد. پیشاپیش از حسن توجه و همکاری جنابعالی سپاسگزاری می‌نماید.
      </p>
    </div>
  );
};
