import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, FileCheck2, History } from 'lucide-react';
import { DiscrepancyComparison, OverrideAuditEntry } from '../../types';
import { createOverrideAuditEntry, evaluateAmountDiscrepancy } from '../../utils/dataIntegrity';
import { formatAmount, formatJalaliDateTime } from '../../utils/format';
import { JalaliDateInput } from './JalaliDateInput';
import { MoneyInput } from './FormattedNumberInput';

interface DiscrepancyComparisonPanelProps {
  enteredAmount: number;
  comparison?: DiscrepancyComparison;
  overrideLogs?: OverrideAuditEntry[];
  confirmerName: string;
  fieldKey?: string;
  fieldLabel?: string;
  enteredLabel?: string;
  onUpdateComparison: (next?: DiscrepancyComparison) => void;
  onAcceptReferenceAmount: (
    refAmount: number,
    audit: OverrideAuditEntry,
    updatedComparison: DiscrepancyComparison
  ) => void;
  onConfirmOverrideWithReason: (
    audit: OverrideAuditEntry,
    updatedComparison: DiscrepancyComparison
  ) => void;
  onFocusEnteredInput?: () => void;
}

export const DiscrepancyComparisonPanel: React.FC<DiscrepancyComparisonPanelProps> = ({
  enteredAmount,
  comparison,
  overrideLogs = [],
  confirmerName,
  fieldKey = 'amount',
  fieldLabel = 'مبلغ واردشده',
  enteredLabel = 'مبلغ واردشده فعلی',
  onUpdateComparison,
  onAcceptReferenceAmount,
  onConfirmOverrideWithReason,
  onFocusEnteredInput,
}) => {
  const [expanded, setExpanded] = useState(
    Boolean(comparison?.referenceAmount !== undefined || comparison?.documentNumber)
  );
  const [reasonMode, setReasonMode] = useState(false);
  const [reasonText, setReasonText] = useState('');
  const [manualEditHint, setManualEditHint] = useState(false);
  const [actionError, setActionError] = useState('');

  const refAmountRaw = comparison?.referenceAmount;
  const sourceLabel = comparison?.sourceLabel ?? 'سامانه مالی / نامه مرجع';
  const documentNumber = comparison?.documentNumber ?? '';
  const receiptDate = comparison?.receiptDate ?? '';

  const evalResult = useMemo(
    () =>
      evaluateAmountDiscrepancy({
        enteredAmount,
        referenceAmount: refAmountRaw,
        sourceLabel,
        documentNumber,
        receiptDate,
      }),
    [enteredAmount, refAmountRaw, sourceLabel, documentNumber, receiptDate]
  );

  const patchComparison = (patch: Partial<DiscrepancyComparison>) => {
    setActionError('');
    setManualEditHint(false);
    const nextRef = patch.referenceAmount !== undefined ? patch.referenceAmount : refAmountRaw;
    const nextSource = patch.sourceLabel !== undefined ? patch.sourceLabel : sourceLabel;
    const nextDoc = patch.documentNumber !== undefined ? patch.documentNumber : documentNumber;
    const nextDate = patch.receiptDate !== undefined ? patch.receiptDate : receiptDate;

    const evaluated = evaluateAmountDiscrepancy({
      enteredAmount,
      referenceAmount: nextRef,
      sourceLabel: nextSource || 'سامانه مرجع',
      documentNumber: nextDoc,
      receiptDate: nextDate,
    });

    onUpdateComparison({
      referenceAmount: nextRef,
      sourceLabel: nextSource,
      documentNumber: nextDoc,
      receiptDate: nextDate,
      discrepancyAmount: evaluated.discrepancyAmount,
      status: evaluated.hasDiscrepancy
        ? 'discrepancy_pending'
        : nextRef !== undefined
          ? 'matched'
          : 'matched',
      notes: patch.notes ?? comparison?.notes,
    });
  };

  const handleAcceptRef = () => {
    if (refAmountRaw === undefined || !Number.isFinite(refAmountRaw)) return;
    setActionError('');
    const audit = createOverrideAuditEntry({
      fieldKey,
      fieldLabel,
      previousValue: enteredAmount,
      newValue: refAmountRaw,
      source: sourceLabel || 'مبلغ مرجع',
      reason: `قبول مبلغ مرجع (${sourceLabel || 'سامانه مرجع'}${documentNumber ? ` — سند ${documentNumber}` : ''})`,
      confirmer: confirmerName,
      referenceValue: refAmountRaw,
    });
    const updated: DiscrepancyComparison = {
      referenceAmount: refAmountRaw,
      sourceLabel: sourceLabel || 'سامانه مرجع',
      documentNumber,
      receiptDate,
      discrepancyAmount: 0,
      status: 'accepted_reference',
      resolvedAt: audit.timestamp,
      notes: comparison?.notes,
    };
    setReasonMode(false);
    setReasonText('');
    onAcceptReferenceAmount(refAmountRaw, audit, updated);
  };

  const handleConfirmReason = () => {
    const trimmed = reasonText.trim();
    if (!trimmed) {
      setActionError('برای ثبت مبلغ دارای مغایرت، درج دلیل صریح الزامی است.');
      return;
    }
    setActionError('');
    const audit = createOverrideAuditEntry({
      fieldKey,
      fieldLabel,
      previousValue: refAmountRaw ?? enteredAmount,
      newValue: enteredAmount,
      source: sourceLabel || 'تغییر دستی با دلیل',
      reason: trimmed,
      confirmer: confirmerName,
      referenceValue: refAmountRaw,
    });
    const updated: DiscrepancyComparison = {
      referenceAmount: refAmountRaw,
      sourceLabel: sourceLabel || 'سامانه مرجع',
      documentNumber,
      receiptDate,
      discrepancyAmount: evalResult.discrepancyAmount,
      status: 'overridden_with_reason',
      resolvedAt: audit.timestamp,
      notes: trimmed,
    };
    setReasonMode(false);
    setReasonText('');
    onConfirmOverrideWithReason(audit, updated);
  };

  const isOverriddenResolved =
    comparison?.status === 'overridden_with_reason' && evalResult.hasDiscrepancy;

  return (
    <div className="rounded-xl border border-[#D4CEBF] bg-[#FAF8F3] p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 font-semibold text-[#243B5A] hover:underline cursor-pointer"
        >
          <FileCheck2 className="h-4 w-4 text-[#243B5A]" />
          <span>مقایسه با مبلغ مرجع / سامانه دیگر</span>
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
          <span className="text-[#5B6573]">
            {enteredLabel}: <strong className="text-[#243B5A]">{formatAmount(enteredAmount)} ریال</strong>
          </span>
          {refAmountRaw !== undefined && !evalResult.hasDiscrepancy && (
            <span className="inline-flex items-center gap-1 font-medium text-[#2D6A4F]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>مطابق با مرجع</span>
            </span>
          )}
          {isOverriddenResolved && (
            <span className="font-medium text-[#785616]">تأییدشده با ثبت دلیل</span>
          )}
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-[#E2DDD0] pt-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] text-[#5B6573]">مبلغ مرجع (ریال)</label>
              <MoneyInput
                value={refAmountRaw}
                onValueChange={(num, cleanStr) => {
                  patchComparison({
                    referenceAmount: cleanStr === '' ? undefined : num,
                  });
                }}
                placeholder="مبلغ ثبت‌شده در سامانه دیگر..."
                className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs focus:border-[#243B5A] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[#5B6573]">منبع مرجع</label>
              <input
                type="text"
                value={sourceLabel}
                onChange={(e) => patchComparison({ sourceLabel: e.target.value })}
                placeholder="مثال: سامانه امور مالی / نامه بودجه"
                className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs focus:border-[#243B5A] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[#5B6573]">شماره سند مرجع</label>
              <input
                type="text"
                value={documentNumber}
                onChange={(e) => patchComparison({ documentNumber: e.target.value })}
                placeholder="شماره نامه / سند..."
                className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs tabular-nums focus:border-[#243B5A] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[#5B6573]">تاریخ دریافت / استعلام</label>
              <JalaliDateInput
                value={receiptDate}
                onChange={(v) => patchComparison({ receiptDate: v })}
                compact
                ariaLabel="تاریخ سند مرجع"
              />
            </div>
          </div>

          {evalResult.hasDiscrepancy && (
            <div className="rounded-lg border border-[#D4B46A] bg-[#FDF6E3] p-3 space-y-2.5 text-[#785616]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B38834]" />
                <div className="space-y-1">
                  <div className="font-semibold leading-5">{evalResult.warningMessage}</div>
                  <div className="text-[11px] tabular-nums">
                    اختلاف (واردشده منهای مرجع):{' '}
                    <strong>{formatAmount(evalResult.discrepancyAmount)} ریال</strong>
                    {comparison?.status === 'overridden_with_reason' && comparison.notes
                      ? ` · دلیل ثبت‌شده: ${comparison.notes}`
                      : ''}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleAcceptRef}
                  className="rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 py-1.5 text-[11px] font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer whitespace-nowrap"
                >
                  قبول مبلغ مرجع
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualEditHint(true);
                    setReasonMode(false);
                    onFocusEnteredInput?.();
                  }}
                  className="rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-medium text-[#263448] hover:bg-[#F2EEE6] cursor-pointer whitespace-nowrap"
                >
                  ویرایش دستی
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReasonMode((v) => !v);
                    setManualEditHint(false);
                  }}
                  className="rounded-lg border border-[#B38834] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-medium text-[#785616] hover:bg-[#F7EED3] cursor-pointer whitespace-nowrap"
                >
                  ثبت با دلیل
                </button>
              </div>

              {manualEditHint && (
                <div className="rounded border border-[#E2DDD0] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] text-[#243B5A]">
                  مبلغ اصلی را در کادر بالای فرم اصلاح کنید تا تطبیق با مبلغ مرجع به‌صورت خودکار به‌روزرسانی شود.
                </div>
              )}

              {reasonMode && (
                <div className="space-y-2 rounded-lg border border-[#E2DDD0] bg-[#FFFFFF] p-2.5">
                  <label className="block text-[11px] font-medium text-[#243B5A]">
                    دلیل تأیید مغایرت و ثبت مبلغ واردشده *
                  </label>
                  <textarea
                    rows={2}
                    value={reasonText}
                    onChange={(e) => {
                      setReasonText(e.target.value);
                      setActionError('');
                    }}
                    placeholder="علت تفاوت مبلغ واردشده با مبلغ مرجع (مثلاً تعدیل مصوب یا اصلاح متراژ) را بنویسید..."
                    className="w-full rounded border border-[#CEC8BA] bg-[#FAF8F3] px-2.5 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                  />
                  {actionError && <div className="text-[11px] text-[#9E3B3B]">{actionError}</div>}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReasonMode(false);
                        setActionError('');
                      }}
                      className="rounded border border-[#CEC8BA] px-2.5 py-1 text-[11px] text-[#5B6573] cursor-pointer"
                    >
                      انصراف
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmReason}
                      className="rounded border border-[#243B5A] bg-[#243B5A] px-3 py-1 text-[11px] font-medium text-[#FAF8F3] cursor-pointer"
                    >
                      ثبت در سابقه حسابرسی
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {refAmountRaw !== undefined && !evalResult.hasDiscrepancy && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#C6D5C4] bg-[#E7ECE6] px-3 py-2 text-[11px] text-[#1E4D38]">
              <span>
                تطبیق مبلغ برقرار است ({formatAmount(refAmountRaw)} ریال · منبع: {sourceLabel || 'مرجع'}).
              </span>
              <button
                type="button"
                onClick={() => onUpdateComparison(undefined)}
                className="text-[11px] text-[#5B6573] hover:text-[#9E3B3B] underline cursor-pointer"
              >
                پاک کردن مقایسه
              </button>
            </div>
          )}

          {overrideLogs.length > 0 && (
            <div className="space-y-1.5 border-t border-[#E2DDD0] pt-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#243B5A]">
                <History className="h-3.5 w-3.5" />
                <span>سابقه تصمیم‌گیری و اصلاح مبالغ ({overrideLogs.length})</span>
              </div>
              <div className="divide-y divide-[#ECE7DC] rounded-lg border border-[#E2DDD0] bg-[#FFFFFF]">
                {[...overrideLogs].reverse().map((log) => (
                  <div key={log.id} className="px-3 py-2 text-[11px] space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-[#243B5A]">
                        {log.fieldLabel} ({log.source})
                      </span>
                      <span className="tabular-nums text-[#788290]">
                        {formatJalaliDateTime(log.timestamp)} · {log.confirmer}
                      </span>
                    </div>
                    <div className="tabular-nums text-[#5B6573]">
                      مقدار قبلی: {typeof log.previousValue === 'number' ? formatAmount(log.previousValue) : log.previousValue} → مقدار ثبت‌شده:{' '}
                      {typeof log.newValue === 'number' ? formatAmount(log.newValue) : log.newValue}
                    </div>
                    <div className="text-[#263448]">دلیل: {log.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
