import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Copy,
  Edit2,
  Import,
  Percent,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatCleanNumericString,
  formatCurrencyWordsHelper,
  formatGroupedNumericString,
  generateId,
  millionRialToRial,
  rialToMillionRial,
  sanitizeNumericInputString,
  toAsciiDigits,
  toPersianDigits,
} from '../../utils/format';
import {
  cloneProposalRowSubData,
  createEmptyBudgetProposalRow,
  createEmptyBudgetTrackingRow,
  normalizeTrackingPercent,
  ORG_BUDGET_TRACKING_STATUS_OPTIONS,
  OrgBudgetProposalRow,
  OrgBudgetProposalSheet,
  OrgBudgetTrackingRow,
  OrgBudgetTrackingSheet,
  parseProposalRowBudgetMillionRial,
} from '../../utils/orgBudgetForms';
import { parseTrackingMoneyRial } from '../../utils/orgBudgetTrackingReportExporter';
import { CodeTextField, FormattedMoneyStringInput } from '../forms/orgFormFieldControls';
import { FloatingWindow } from '../layout/FloatingWindow';

type TrackingBulkProps = {
  mode: 'tracking';
  sheet: OrgBudgetTrackingSheet;
  counterpartSheets?: OrgBudgetProposalSheet[];
  onClose: () => void;
  onSaveRows: (nextRows: OrgBudgetTrackingRow[]) => Promise<void> | void;
  onOpenDetailedRowEditor?: (row: OrgBudgetTrackingRow, currentDraftRows: OrgBudgetTrackingRow[]) => void;
};

type ProposalBulkProps = {
  mode: 'proposal';
  sheet: OrgBudgetProposalSheet;
  counterpartSheets?: OrgBudgetTrackingSheet[];
  onClose: () => void;
  onSaveRows: (nextRows: OrgBudgetProposalRow[]) => Promise<void> | void;
  onOpenDetailedRowEditor?: (row: OrgBudgetProposalRow, currentDraftRows: OrgBudgetProposalRow[]) => void;
};

export type BudgetBulkManagerModalProps = TrackingBulkProps | ProposalBulkProps;

export const BudgetBulkManagerModal: React.FC<BudgetBulkManagerModalProps> = (props) => {
  const { mode, sheet, onClose } = props;

  const [trackingRows, setTrackingRows] = useState<OrgBudgetTrackingRow[]>(() =>
    mode === 'tracking' ? sheet.rows.map((r) => ({ ...r })) : []
  );
  const [proposalRows, setProposalRows] = useState<OrgBudgetProposalRow[]>(() =>
    mode === 'proposal' ? sheet.rows.map((r) => ({ ...r })) : []
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);

  // Quick-add bar state (for fast addition of new budget codes like "نگهداشت")
  const [quickCode, setQuickCode] = useState('');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDepartment, setQuickDepartment] = useState('');
  const [quickBudgetValue, setQuickBudgetValue] = useState('');

  // Batch edit controls
  const [batchDepartment, setBatchDepartment] = useState('');
  const [batchStatus, setBatchStatus] = useState('');
  const [batchContinuity, setBatchContinuity] = useState<'continuous' | 'nonContinuous' | ''>('');
  const [batchPercentDelta, setBatchPercentDelta] = useState('');

  // Cross-year import drawer
  const [importPickerOpen, setImportPickerOpen] = useState(false);
  const [selectedImportSourceId, setSelectedImportSourceId] = useState<string>(() => {
    const list = props.counterpartSheets ?? [];
    return list[0]?.id ?? '';
  });
  const [selectedImportRowIds, setSelectedImportRowIds] = useState<string[]>([]);

  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const departmentSuggestions = useMemo(() => {
    const base = [
      'حوزه مدیریت',
      'معاونت فرهنگی',
      'معاونت عمران',
      'معاونت بهسازی و زیباسازی',
      'دفتر فنی اداره گلزار شهدا',
    ];
    const fromRows =
      mode === 'tracking'
        ? trackingRows.map((r) => r.department.trim())
        : proposalRows.map((r) => r.department.trim());
    return Array.from(new Set([...base, ...fromRows].filter(Boolean)));
  }, [mode, trackingRows, proposalRows]);

  const deptListId = React.useId();

  const initialRowIds = useMemo(
    () => new Set(sheet.rows.map((r) => r.id)),
    [sheet.rows]
  );

  const currentCount = mode === 'tracking' ? trackingRows.length : proposalRows.length;
  const removedCount = useMemo(() => {
    const currentSet = new Set(
      mode === 'tracking' ? trackingRows.map((r) => r.id) : proposalRows.map((r) => r.id)
    );
    let count = 0;
    initialRowIds.forEach((id) => {
      if (!currentSet.has(id)) count += 1;
    });
    return count;
  }, [initialRowIds, mode, trackingRows, proposalRows]);

  const addedCount = useMemo(() => {
    const list = mode === 'tracking' ? trackingRows : proposalRows;
    return list.filter((r) => !initialRowIds.has(r.id)).length;
  }, [initialRowIds, mode, trackingRows, proposalRows]);

  const hasChanges = useMemo(() => {
    if (mode === 'tracking') {
      return JSON.stringify(trackingRows) !== JSON.stringify(sheet.rows);
    }
    return JSON.stringify(proposalRows) !== JSON.stringify(sheet.rows);
  }, [mode, trackingRows, proposalRows, sheet.rows]);

  const liveTotalSummary = useMemo(() => {
    if (mode === 'tracking') {
      const totalNotifiedRial = trackingRows.reduce(
        (sum, r) => sum + parseTrackingMoneyRial(r.notifiedCredit),
        0
      );
      const totalAllocatedRial = trackingRows.reduce(
        (sum, r) => sum + parseTrackingMoneyRial(r.allocatedCredit),
        0
      );
      const notifiedMillion = rialToMillionRial(totalNotifiedRial);
      const allocatedMillion = rialToMillionRial(totalAllocatedRial);
      return {
        primaryLabel: 'جمع اعتبار ابلاغی',
        primaryFormatted: `${formatGroupedNumericString(formatCleanNumericString(notifiedMillion, 2) || '0')} میلیون ریال`,
        primaryWords: totalNotifiedRial > 0 ? formatCurrencyWordsHelper(totalNotifiedRial, 'ریال') : '',
        secondaryLabel: 'جمع تخصیص‌یافته',
        secondaryFormatted: `${formatGroupedNumericString(formatCleanNumericString(allocatedMillion, 2) || '0')} میلیون ریال`,
      };
    }

    const totalMillion = proposalRows.reduce(
      (sum, r) => sum + parseProposalRowBudgetMillionRial(r.estimatedBudgetMillionRial),
      0
    );
    return {
      primaryLabel: 'جمع کل بودجه پیشنهادی',
      primaryFormatted: `${formatGroupedNumericString(formatCleanNumericString(totalMillion, 2) || '0')} میلیون ریال`,
      primaryWords: totalMillion > 0 ? formatCurrencyWordsHelper(totalMillion, 'میلیون ریال') : '',
      secondaryLabel: 'ردیف‌های دارای مبلغ',
      secondaryFormatted: `${toPersianDigits(
        proposalRows.filter((r) => parseProposalRowBudgetMillionRial(r.estimatedBudgetMillionRial) > 0)
          .length
      )} از ${toPersianDigits(proposalRows.length)}`,
    };
  }, [mode, trackingRows, proposalRows]);

  const filteredTrackingRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return trackingRows;
    return trackingRows.filter((r) =>
      `${r.projectCode} ${r.delayedOrUnstartedTitle} ${r.department} ${r.status}`
        .toLowerCase()
        .includes(q)
    );
  }, [trackingRows, searchQuery]);

  const filteredProposalRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return proposalRows;
    return proposalRows.filter((r) =>
      `${r.prevCode} ${r.proposedTitle} ${r.prevProjectTitle} ${r.department}`
        .toLowerCase()
        .includes(q)
    );
  }, [proposalRows, searchQuery]);

  const visibleRowIds = useMemo(
    () =>
      mode === 'tracking'
        ? filteredTrackingRows.map((r) => r.id)
        : filteredProposalRows.map((r) => r.id),
    [mode, filteredTrackingRows, filteredProposalRows]
  );

  const allVisibleSelected =
    visibleRowIds.length > 0 && visibleRowIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleRowIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleRowIds])));
    }
  };

  const toggleRowSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleQuickAddRow = (e: React.FormEvent) => {
    e.preventDefault();
    const titleTrimmed = quickTitle.trim();
    const codeTrimmed = quickCode.trim();
    if (!titleTrimmed && !codeTrimmed) {
      setLocalNotice('لطفاً دست‌کم عنوان ردیف بودجه (مثلاً نگهداشت) یا کد بودجه را وارد کنید.');
      return;
    }

    if (mode === 'tracking') {
      const nextRow: OrgBudgetTrackingRow = {
        ...createEmptyBudgetTrackingRow(),
        projectCode: codeTrimmed,
        delayedOrUnstartedTitle: titleTrimmed,
        department: quickDepartment.trim(),
        notifiedCredit: quickBudgetValue,
      };
      setTrackingRows((prev) => [...prev, nextRow]);
    } else {
      const nextRow: OrgBudgetProposalRow = {
        ...createEmptyBudgetProposalRow(),
        prevCode: codeTrimmed,
        proposedTitle: titleTrimmed,
        department: quickDepartment.trim(),
        estimatedBudgetMillionRial: quickBudgetValue,
      };
      setProposalRows((prev) => [...prev, nextRow]);
    }

    setQuickCode('');
    setQuickTitle('');
    setQuickDepartment('');
    setQuickBudgetValue('');
    setLocalNotice(`ردیف «${titleTrimmed || codeTrimmed}» به فهرست اضافه شد. برای ثبت نهایی، دکمه «ذخیره تغییرات کلی» را بزنید.`);
  };

  const handleAddBlankRow = () => {
    if (mode === 'tracking') {
      setTrackingRows((prev) => [...prev, createEmptyBudgetTrackingRow()]);
    } else {
      setProposalRows((prev) => [...prev, createEmptyBudgetProposalRow()]);
    }
    setLocalNotice('یک ردیف خالی جدید در انتهای فهرست اضافه شد.');
  };

  const handleDuplicateRow = (id: string) => {
    if (mode === 'tracking') {
      setTrackingRows((prev) => {
        const idx = prev.findIndex((r) => r.id === id);
        if (idx < 0) return prev;
        const copy: OrgBudgetTrackingRow = {
          ...prev[idx],
          id: generateId('obt_row'),
          delayedOrUnstartedTitle: prev[idx].delayedOrUnstartedTitle
            ? `${prev[idx].delayedOrUnstartedTitle} (کپی)`
            : '',
        };
        const next = [...prev];
        next.splice(idx + 1, 0, copy);
        return next;
      });
    } else {
      setProposalRows((prev) => {
        const idx = prev.findIndex((r) => r.id === id);
        if (idx < 0) return prev;
        const copy: OrgBudgetProposalRow = {
          ...prev[idx],
          ...cloneProposalRowSubData(prev[idx]),
          id: generateId('obp_row'),
          proposedTitle: prev[idx].proposedTitle ? `${prev[idx].proposedTitle} (کپی)` : '',
        };
        const next = [...prev];
        next.splice(idx + 1, 0, copy);
        return next;
      });
    }
    setLocalNotice('یک نسخه کپی از ردیف انتخابی ایجاد شد.');
  };

  const handleDeleteRow = (id: string) => {
    if (mode === 'tracking') {
      setTrackingRows((prev) => prev.filter((r) => r.id !== id));
    } else {
      setProposalRows((prev) => prev.filter((r) => r.id !== id));
    }
    setSelectedIds((prev) => prev.filter((item) => item !== id));
    setLocalNotice('ردیف از پیش‌نویس حذف شد (در صورت نیاز می‌توانید پیش از ذخیره، «بازگردانی تغییرات» را بزنید).');
  };

  const handleMoveRow = (id: string, direction: -1 | 1) => {
    if (mode === 'tracking') {
      setTrackingRows((prev) => {
        const idx = prev.findIndex((r) => r.id === id);
        const swap = idx + direction;
        if (idx < 0 || swap < 0 || swap >= prev.length) return prev;
        const next = [...prev];
        [next[idx], next[swap]] = [next[swap], next[idx]];
        return next;
      });
    } else {
      setProposalRows((prev) => {
        const idx = prev.findIndex((r) => r.id === id);
        const swap = idx + direction;
        if (idx < 0 || swap < 0 || swap >= prev.length) return prev;
        const next = [...prev];
        [next[idx], next[swap]] = [next[swap], next[idx]];
        return next;
      });
    }
  };

  const handleBatchDelete = () => {
    if (selectedIds.length === 0) return;
    const count = selectedIds.length;
    const selSet = new Set(selectedIds);
    if (mode === 'tracking') {
      setTrackingRows((prev) => prev.filter((r) => !selSet.has(r.id)));
    } else {
      setProposalRows((prev) => prev.filter((r) => !selSet.has(r.id)));
    }
    setSelectedIds([]);
    setLocalNotice(`${toPersianDigits(count)} ردیف انتخاب‌شده از فهرست حذف شد.`);
  };

  const handleBatchApplyDepartment = () => {
    const dept = batchDepartment.trim();
    if (!dept || selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    if (mode === 'tracking') {
      setTrackingRows((prev) =>
        prev.map((r) => (selSet.has(r.id) ? { ...r, department: dept } : r))
      );
    } else {
      setProposalRows((prev) =>
        prev.map((r) => (selSet.has(r.id) ? { ...r, department: dept } : r))
      );
    }
    setLocalNotice(
      `معاونت/اداره «${dept}» روی ${toPersianDigits(selectedIds.length)} ردیف انتخاب‌شده اعمال شد.`
    );
    setBatchDepartment('');
  };

  const handleBatchApplyStatus = () => {
    if (mode !== 'tracking' || !batchStatus || selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    setTrackingRows((prev) =>
      prev.map((r) => (selSet.has(r.id) ? { ...r, status: batchStatus } : r))
    );
    setLocalNotice(
      `وضعیت «${batchStatus}» روی ${toPersianDigits(selectedIds.length)} ردیف اعمال شد.`
    );
    setBatchStatus('');
  };

  const handleBatchApplyContinuity = () => {
    if (mode !== 'proposal' || !batchContinuity || selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    setProposalRows((prev) =>
      prev.map((r) =>
        selSet.has(r.id)
          ? {
              ...r,
              continuous: batchContinuity === 'continuous',
              nonContinuous: batchContinuity === 'nonContinuous',
            }
          : r
      )
    );
    setLocalNotice(
      `نوع «${batchContinuity === 'continuous' ? 'مستمر' : 'غیرمستمر'}» روی ${toPersianDigits(selectedIds.length)} ردیف اعمال شد.`
    );
    setBatchContinuity('');
  };

  const handleBatchPercentAdjust = () => {
    if (selectedIds.length === 0) return;
    const clean = sanitizeNumericInputString(toAsciiDigits(batchPercentDelta), {
      allowNegative: true,
      allowDecimal: true,
    });
    const pct = Number(clean);
    if (!clean || !Number.isFinite(pct) || pct === 0) {
      setLocalNotice('درصد تغییر معتبر وارد کنید (مثلاً ۱۰ برای افزایش ۱۰٪ یا -۵ برای کاهش ۵٪).');
      return;
    }
    const factor = 1 + pct / 100;
    if (factor < 0) {
      setLocalNotice('درصد کاهش نمی‌تواند بیش از ۱۰۰٪ باشد.');
      return;
    }
    const selSet = new Set(selectedIds);
    if (mode === 'tracking') {
      setTrackingRows((prev) =>
        prev.map((r) => {
          if (!selSet.has(r.id)) return r;
          const baseRial = parseTrackingMoneyRial(r.notifiedCredit);
          if (baseRial <= 0) return r;
          const nextMillion = Number((rialToMillionRial(baseRial) * factor).toFixed(2));
          return {
            ...r,
            notifiedCredit: String(millionRialToRial(nextMillion)),
          };
        })
      );
    } else {
      setProposalRows((prev) =>
        prev.map((r) => {
          if (!selSet.has(r.id)) return r;
          const baseMillion = parseProposalRowBudgetMillionRial(r.estimatedBudgetMillionRial);
          if (baseMillion <= 0) return r;
          const nextMillion = Number((baseMillion * factor).toFixed(2));
          return {
            ...r,
            estimatedBudgetMillionRial: formatCleanNumericString(nextMillion, 2),
          };
        })
      );
    }
    setLocalNotice(
      `تغییر ${pct > 0 ? '+' : ''}${toPersianDigits(clean)}٪ روی مبالغ ${toPersianDigits(selectedIds.length)} ردیف انتخاب‌شده اعمال شد.`
    );
    setBatchPercentDelta('');
  };

  const handleResetDraft = () => {
    if (mode === 'tracking') {
      setTrackingRows(sheet.rows.map((r) => ({ ...r })));
    } else {
      setProposalRows(sheet.rows.map((r) => ({ ...r })));
    }
    setSelectedIds([]);
    setLocalNotice('تمام تغییرات ذخیره‌نشده به وضعیت قبلی بازگردانده شد.');
  };

  const handleConfirmImportFromOtherYear = () => {
    if (selectedImportRowIds.length === 0) {
      setImportPickerOpen(false);
      return;
    }
    const selSet = new Set(selectedImportRowIds);

    if (mode === 'proposal') {
      const sourceSheet = (props.counterpartSheets ?? []).find(
        (s) => s.id === selectedImportSourceId
      );
      if (!sourceSheet) return;
      const picked = sourceSheet.rows.filter((r) => selSet.has(r.id));
      const converted: OrgBudgetProposalRow[] = picked.map((r) => {
        const notifiedRial = parseTrackingMoneyRial(r.notifiedCredit);
        const millionVal =
          notifiedRial > 0 ? formatCleanNumericString(rialToMillionRial(notifiedRial), 2) : '';
        return {
          ...createEmptyBudgetProposalRow(),
          prevCode: r.projectCode || '',
          prevProjectTitle: r.delayedOrUnstartedTitle || '',
          proposedTitle: r.delayedOrUnstartedTitle || '',
          department: r.department || '',
          estimatedBudgetMillionRial: millionVal,
        };
      });
      setProposalRows((prev) => [...prev, ...converted]);
      setLocalNotice(
        `${toPersianDigits(converted.length)} کد بودجه از سال جاری (${toPersianDigits(sourceSheet.fiscalYear)}) به فهرست پیشنهادی اضافه شد.`
      );
    } else {
      const sourceSheet = (props.counterpartSheets ?? []).find(
        (s) => s.id === selectedImportSourceId
      );
      if (!sourceSheet) return;
      const picked = sourceSheet.rows.filter((r) => selSet.has(r.id));
      const converted: OrgBudgetTrackingRow[] = picked.map((r) => {
        const estMillion = parseProposalRowBudgetMillionRial(r.estimatedBudgetMillionRial);
        const rialVal = estMillion > 0 ? String(millionRialToRial(estMillion)) : '';
        return {
          ...createEmptyBudgetTrackingRow(),
          projectCode: r.prevCode || '',
          delayedOrUnstartedTitle: r.proposedTitle || r.prevProjectTitle || '',
          department: r.department || '',
          notifiedCredit: rialVal,
        };
      });
      setTrackingRows((prev) => [...prev, ...converted]);
      setLocalNotice(
        `${toPersianDigits(converted.length)} کد بودجه از بودجه پیشنهادی (${toPersianDigits(sourceSheet.fiscalYear)}) به فهرست سال جاری اضافه شد.`
      );
    }

    setSelectedImportRowIds([]);
    setImportPickerOpen(false);
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      if (mode === 'tracking') {
        await props.onSaveRows(trackingRows);
      } else {
        await props.onSaveRows(proposalRows);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const counterpartSheets = props.counterpartSheets ?? [];
  const activeCounterpartSheet = counterpartSheets.find((s) => s.id === selectedImportSourceId) ?? counterpartSheets[0];

  const modalTitle =
    mode === 'tracking'
      ? `ویرایش و مدیریت کلی کدهای بودجه سال جاری (${toPersianDigits(sheet.fiscalYear || 'جاری')})`
      : `ویرایش و مدیریت کلی ردیف‌های بودجه پیشنهادی (${toPersianDigits(sheet.fiscalYear || 'آینده')})`;

  return (
    <FloatingWindow title={modalTitle} onClose={onClose} width={1140}>
      <div className="space-y-4 text-xs">
        {/* Top Live Overview Strip */}
        <div className="grid grid-cols-1 divide-y divide-[#E8E2D4] overflow-hidden rounded-xl border border-[#DFD8C8] bg-[#FAF8F3] sm:grid-cols-3 sm:divide-y-0 sm:divide-x sm:divide-x-reverse">
          <div className="px-3.5 py-2.5">
            <div className="text-[10.5px] text-[#5B6573]">تعداد کل کدها / ردیف‌ها</div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-sm font-bold tabular-nums text-[#1D3250]">
              <span>{toPersianDigits(currentCount)} ردیف</span>
              {addedCount > 0 && (
                <span className="text-[11px] font-semibold text-[#2D6A4F]">
                  (+{toPersianDigits(addedCount)} جدید)
                </span>
              )}
              {removedCount > 0 && (
                <span className="text-[11px] font-semibold text-[#9E3B3B]">
                  (-{toPersianDigits(removedCount)} حذفی)
                </span>
              )}
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <div className="text-[10.5px] text-[#5B6573]">{liveTotalSummary.primaryLabel}</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[#2E524E]">
              {liveTotalSummary.primaryFormatted}
            </div>
            {liveTotalSummary.primaryWords && (
              <div className="text-[10.5px] text-[#2D6A4F] truncate">
                {liveTotalSummary.primaryWords}
              </div>
            )}
          </div>

          <div className="px-3.5 py-2.5">
            <div className="text-[10.5px] text-[#5B6573]">{liveTotalSummary.secondaryLabel}</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[#243B5A]">
              {liveTotalSummary.secondaryFormatted}
            </div>
            <div className="text-[10.5px] text-[#788290]">
              تغییرات پس از زدن دکمه «ذخیره تغییرات کلی» ثبت می‌شوند.
            </div>
          </div>
        </div>

        {/* Quick-Add New Budget Code Bar (e.g., adding "نگهداشت" in 1 step) */}
        <form
          onSubmit={handleQuickAddRow}
          className="rounded-xl border border-[#C6D5C4] bg-[#F3F8F5] p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#1E4D38]">
              <Plus className="h-4 w-4 shrink-0" />
              <span>افزودن سریع کد بودجه جدید به همین سال (مثلاً ردیف نگهداشت)</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {counterpartSheets.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedImportRowIds([]);
                    setImportPickerOpen((v) => !v);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#243B5A]/40 bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
                >
                  <Import className="h-3.5 w-3.5" />
                  <span>
                    {mode === 'proposal'
                      ? 'کپی کدها از بودجه سال جاری'
                      : 'کپی کدها از بودجه پیشنهادی'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={handleAddBlankRow}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#B9CBBF] bg-[#FFFFFF] px-2.5 text-[11px] font-medium text-[#1E4D38] hover:bg-[#E7F1EC] cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>ردیف خالی</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[10.5px] font-medium text-[#3B594B]">
                کد بودجه / پروژه
              </label>
              <CodeTextField
                value={quickCode}
                onChange={setQuickCode}
                placeholder="مثلاً ۳۰۴۰۱..."
                className="bg-[#FFFFFF]"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="mb-1 block text-[10.5px] font-semibold text-[#1E4D38]">
                عنوان کد بودجه / پروژه *
              </label>
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="مثلاً نگهداشت، بهسازی قطعات، تأسیسات..."
                className="w-full rounded border border-[#9BB9A7] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#1D3250] focus:border-[#2E524E] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[10.5px] font-medium text-[#3B594B]">
                معاونت / اداره
              </label>
              <input
                type="text"
                list={deptListId}
                value={quickDepartment}
                onChange={(e) => setQuickDepartment(e.target.value)}
                placeholder="مثلاً معاونت عمران"
                className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[10.5px] font-medium text-[#3B594B]">
                {mode === 'tracking' ? 'اعتبار ابلاغی' : 'برآورد بودجه'}
              </label>
              <FormattedMoneyStringInput
                value={quickBudgetValue}
                onChange={setQuickBudgetValue}
                unitLabel="میلیون ریال"
                storageUnit={mode === 'tracking' ? 'ریال' : 'میلیون ریال'}
                className="bg-[#FFFFFF]"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#2D6A4F] bg-[#2D6A4F] px-3 text-xs font-semibold text-[#FFFFFF] hover:bg-[#23543E] cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>افزودن به فهرست</span>
              </button>
            </div>
          </div>

          <datalist id={deptListId}>
            {departmentSuggestions.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </form>

        {/* Cross-Year Import Panel (Optional) */}
        {importPickerOpen && activeCounterpartSheet && (
          <div className="rounded-xl border border-[#CAD6E6] bg-[#F4F7FB] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-[#1D3250]">
                {mode === 'proposal'
                  ? 'انتخاب کدهای بودجه از سال جاری برای انتقال به بودجه سال آینده'
                  : 'انتخاب کدهای بودجه از بودجه پیشنهادی برای انتقال به بودجه سال جاری'}
              </div>
              <button
                type="button"
                onClick={() => setImportPickerOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-[#5B6573] hover:bg-[#E5EBF2] cursor-pointer"
                aria-label="بستن انتخابگر انتقال"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {counterpartSheets.length > 1 && (
              <select
                value={activeCounterpartSheet.id}
                onChange={(e) => {
                  setSelectedImportSourceId(e.target.value);
                  setSelectedImportRowIds([]);
                }}
                className="h-8 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs text-[#263448]"
              >
                {counterpartSheets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sheetTitle} ({toPersianDigits(s.rows.length)} ردیف)
                  </option>
                ))}
              </select>
            )}

            {activeCounterpartSheet.rows.length === 0 ? (
              <div className="text-xs text-[#788290]">
                فرم انتخاب‌شده هیچ ردیف بودجه‌ای ندارد.
              </div>
            ) : (
              <>
                <div className="max-h-44 overflow-y-auto divide-y divide-[#E4E9F0] rounded-lg border border-[#D4DFEC] bg-[#FFFFFF]">
                  {activeCounterpartSheet.rows.map((r) => {
                    const checked = selectedImportRowIds.includes(r.id);
                    const codeLabel =
                      'projectCode' in r ? r.projectCode : r.prevCode;
                    const titleLabel =
                      'delayedOrUnstartedTitle' in r
                        ? r.delayedOrUnstartedTitle
                        : r.proposedTitle || r.prevProjectTitle;
                    return (
                      <label
                        key={r.id}
                        className="flex items-center gap-2.5 px-3 py-2 hover:bg-[#F7FAFD] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedImportRowIds((prev) =>
                              e.target.checked
                                ? [...prev, r.id]
                                : prev.filter((item) => item !== r.id)
                            )
                          }
                          className="h-4 w-4 accent-[#243B5A]"
                        />
                        {codeLabel && (
                          <span className="font-mono text-[11px] font-semibold text-[#243B5A]">
                            {toPersianDigits(codeLabel)}
                          </span>
                        )}
                        <span className="flex-1 font-medium text-[#1D3250]">
                          {titleLabel || 'بدون عنوان'}
                        </span>
                        {r.department && (
                          <span className="text-[11px] text-[#5B6573]">{r.department}</span>
                        )}
                      </label>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = activeCounterpartSheet.rows.map((r) => r.id);
                      setSelectedImportRowIds((prev) =>
                        prev.length === allIds.length ? [] : allIds
                      );
                    }}
                    className="text-[11px] font-medium text-[#243B5A] hover:underline cursor-pointer"
                  >
                    {selectedImportRowIds.length === activeCounterpartSheet.rows.length
                      ? 'لغو انتخاب همه'
                      : 'انتخاب همه ردیف‌ها'}
                  </button>
                  <button
                    type="button"
                    disabled={selectedImportRowIds.length === 0}
                    onClick={handleConfirmImportFromOtherYear}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 text-xs font-medium text-[#FFFFFF] hover:bg-[#354F73] disabled:opacity-50 cursor-pointer"
                  >
                    <Import className="h-3.5 w-3.5" />
                    <span>
                      افزودن {toPersianDigits(selectedImportRowIds.length)} کد انتخاب‌شده
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Search + Bulk Actions Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative min-w-[220px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#788290]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جست‌وجو در کد، عنوان پروژه یا معاونت..."
              className="h-8.5 w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] pr-8 pl-7 text-xs text-[#263448] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-1.5 top-1 inline-flex h-6 w-6 items-center justify-center rounded text-[#788290] hover:bg-[#E8E5DE] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>{allVisibleSelected ? 'لغو انتخاب همه' : 'انتخاب همه ردیف‌ها'}</span>
            </button>

            {hasChanges && (
              <button
                type="button"
                onClick={handleResetDraft}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 text-[11px] font-medium text-[#5B6573] hover:bg-[#F3EFE6] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>بازگردانی تغییرات</span>
              </button>
            )}
          </div>
        </div>

        {/* Batch Operations Bar — Active when >= 1 row selected */}
        {selectedIds.length > 0 && (
          <div className="rounded-xl border border-[#D4B46A] bg-[#FDF8EA] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-[#785616]">
                عملیات گروهی روی {toPersianDigits(selectedIds.length)} ردیف انتخاب‌شده
              </div>
              <button
                type="button"
                onClick={handleBatchDelete}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#B91C1C] bg-[#B91C1C] px-3 text-xs font-semibold text-[#FFFFFF] hover:bg-[#991B1B] cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف گروهی ({toPersianDigits(selectedIds.length)} ردیف)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {/* Batch Department */}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  list={deptListId}
                  value={batchDepartment}
                  onChange={(e) => setBatchDepartment(e.target.value)}
                  placeholder="تغییر گروهی معاونت..."
                  className="h-8 min-w-0 flex-1 rounded-lg border border-[#D4B46A] bg-[#FFFFFF] px-2.5 text-[11px]"
                />
                <button
                  type="button"
                  disabled={!batchDepartment.trim()}
                  onClick={handleBatchApplyDepartment}
                  className="h-8 shrink-0 rounded-lg border border-[#243B5A] bg-[#243B5A] px-2.5 text-[11px] font-medium text-[#FFFFFF] disabled:opacity-45 cursor-pointer"
                >
                  اعمال
                </button>
              </div>

              {/* Batch Status (tracking) OR Continuity (proposal) */}
              {mode === 'tracking' ? (
                <div className="flex items-center gap-1.5">
                  <select
                    value={batchStatus}
                    onChange={(e) => setBatchStatus(e.target.value)}
                    className="h-8 min-w-0 flex-1 rounded-lg border border-[#D4B46A] bg-[#FFFFFF] px-2 text-[11px]"
                  >
                    <option value="">تغییر گروهی وضعیت...</option>
                    {ORG_BUDGET_TRACKING_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!batchStatus}
                    onClick={handleBatchApplyStatus}
                    className="h-8 shrink-0 rounded-lg border border-[#243B5A] bg-[#243B5A] px-2.5 text-[11px] font-medium text-[#FFFFFF] disabled:opacity-45 cursor-pointer"
                  >
                    اعمال
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <select
                    value={batchContinuity}
                    onChange={(e) =>
                      setBatchContinuity(e.target.value as 'continuous' | 'nonContinuous' | '')
                    }
                    className="h-8 min-w-0 flex-1 rounded-lg border border-[#D4B46A] bg-[#FFFFFF] px-2 text-[11px]"
                  >
                    <option value="">تغییر گروهی استمرار...</option>
                    <option value="continuous">مستمر</option>
                    <option value="nonContinuous">غیرمستمر</option>
                  </select>
                  <button
                    type="button"
                    disabled={!batchContinuity}
                    onClick={handleBatchApplyContinuity}
                    className="h-8 shrink-0 rounded-lg border border-[#243B5A] bg-[#243B5A] px-2.5 text-[11px] font-medium text-[#FFFFFF] disabled:opacity-45 cursor-pointer"
                  >
                    اعمال
                  </button>
                </div>
              )}

              {/* Batch Percentage Budget Adjustment */}
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Percent className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-[#785616]" />
                  <input
                    type="text"
                    dir="ltr"
                    value={batchPercentDelta}
                    onChange={(e) => setBatchPercentDelta(e.target.value)}
                    placeholder="تغییر مبلغ (مثلاً +10 یا -5)"
                    className="h-8 w-full rounded-lg border border-[#D4B46A] bg-[#FFFFFF] pr-2.5 pl-7 text-right text-[11px] tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  disabled={!batchPercentDelta.trim()}
                  onClick={handleBatchPercentAdjust}
                  className="h-8 shrink-0 rounded-lg border border-[#2E524E] bg-[#2E524E] px-2.5 text-[11px] font-medium text-[#FFFFFF] disabled:opacity-45 cursor-pointer"
                >
                  اعمال
                </button>
              </div>
            </div>
          </div>
        )}

        {localNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-lg border border-[#C6D5C4] bg-[#E7ECE6] px-3 py-2 text-xs text-[#1E4D38]"
          >
            <span>{localNotice}</span>
            <button
              type="button"
              onClick={() => setLocalNotice(null)}
              className="text-[#1E4D38] hover:opacity-75 cursor-pointer"
              aria-label="بستن پیام"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Inline Bulk Editable Rows Table */}
        <div className="max-h-[46vh] overflow-auto rounded-xl border border-[#DFD8C8] bg-[#FFFFFF]">
          {mode === 'tracking' ? (
            filteredTrackingRows.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-[#788290]">
                {trackingRows.length === 0
                  ? 'هیچ ردیف بودجه‌ای در این سال باقی نمانده است. از کادر سبز بالا کد بودجه جدید اضافه کنید.'
                  : 'ردیفی مطابق عبارت جست‌وجو یافت نشد.'}
              </div>
            ) : (
              <table className="min-w-[1050px] w-full border-collapse text-right text-xs">
                <thead className="sticky top-0 z-10 bg-[#2E524E] text-[#FFFFFF]">
                  <tr>
                    <th className="w-10 border border-[#223E3B] px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        aria-label="انتخاب همه"
                        className="h-4 w-4 accent-[#B38834]"
                      />
                    </th>
                    <th className="w-14 border border-[#223E3B] px-2 py-2 text-center">ردیف</th>
                    <th className="w-32 border border-[#223E3B] px-2 py-2">کد پروژه</th>
                    <th className="min-w-[200px] border border-[#223E3B] px-2 py-2">
                      عنوان کد بودجه / پروژه
                    </th>
                    <th className="w-36 border border-[#223E3B] px-2 py-2">معاونت</th>
                    <th className="w-44 border border-[#223E3B] px-2 py-2">اعتبار ابلاغی</th>
                    <th className="w-44 border border-[#223E3B] px-2 py-2">اعتبار تخصیص‌یافته</th>
                    <th className="w-24 border border-[#223E3B] px-2 py-2 text-center">
                      پیشرفت ٪
                    </th>
                    <th className="w-36 border border-[#223E3B] px-2 py-2">وضعیت</th>
                    <th className="w-32 border border-[#223E3B] px-2 py-2 text-center">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrackingRows.map((row) => {
                    const realIdx = trackingRows.findIndex((r) => r.id === row.id);
                    const checked = selectedIds.includes(row.id);
                    const isAdded = !initialRowIds.has(row.id);
                    const updateRow = (patch: Partial<OrgBudgetTrackingRow>) => {
                      setTrackingRows((prev) =>
                        prev.map((item) => (item.id === row.id ? { ...item, ...patch } : item))
                      );
                    };

                    return (
                      <tr
                        key={row.id}
                        className={
                          checked
                            ? 'bg-[#FDF8EA]'
                            : isAdded
                              ? 'bg-[#F2F8F4]'
                              : realIdx % 2 === 1
                                ? 'bg-[#FAF8F3]/60'
                                : 'bg-[#FFFFFF]'
                        }
                      >
                        <td className="border border-[#E8E2D4] px-2 py-2 text-center align-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRowSelection(row.id)}
                            aria-label={`انتخاب ردیف ${realIdx + 1}`}
                            className="mt-1.5 h-4 w-4 accent-[#243B5A]"
                          />
                        </td>
                        <td className="border border-[#E8E2D4] px-1.5 py-2 text-center align-top tabular-nums">
                          <div className="font-bold text-[#243B5A]">
                            {toPersianDigits(realIdx + 1)}
                          </div>
                          <div className="mt-1 inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={realIdx <= 0}
                              onClick={() => handleMoveRow(row.id, -1)}
                              title="انتقال به بالا"
                              className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#E2DDD0] bg-[#FFFFFF] text-[#5B6573] hover:text-[#243B5A] disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={realIdx >= trackingRows.length - 1}
                              onClick={() => handleMoveRow(row.id, 1)}
                              title="انتقال به پایین"
                              className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#E2DDD0] bg-[#FFFFFF] text-[#5B6573] hover:text-[#243B5A] disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                        <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                          <CodeTextField
                            value={row.projectCode}
                            onChange={(v) => updateRow({ projectCode: v })}
                            placeholder="کد..."
                            className="bg-[#FFFFFF]"
                          />
                        </td>
                        <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                          <input
                            type="text"
                            value={row.delayedOrUnstartedTitle}
                            onChange={(e) =>
                              updateRow({ delayedOrUnstartedTitle: e.target.value })
                            }
                            placeholder="عنوان پروژه / ردیف بودجه..."
                            className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 py-1.5 text-xs font-medium text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                          />
                        </td>
                        <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                          <input
                            type="text"
                            list={deptListId}
                            value={row.department}
                            onChange={(e) => updateRow({ department: e.target.value })}
                            placeholder="معاونت..."
                            className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                          />
                        </td>
                        <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                          <FormattedMoneyStringInput
                            value={row.notifiedCredit}
                            onChange={(v) => updateRow({ notifiedCredit: v })}
                            unitLabel="میلیون ریال"
                            storageUnit="ریال"
                            className="bg-[#FFFFFF]"
                          />
                        </td>
                        <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                          <FormattedMoneyStringInput
                            value={row.allocatedCredit}
                            onChange={(v) => updateRow({ allocatedCredit: v })}
                            unitLabel="میلیون ریال"
                            storageUnit="ریال"
                            className="bg-[#FFFFFF]"
                          />
                        </td>
                        <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                          <input
                            type="text"
                            dir="ltr"
                            value={
                              row.physicalProgress
                                ? formatGroupedNumericString(
                                    normalizeTrackingPercent(row.physicalProgress, 100)
                                  )
                                : ''
                            }
                            onChange={(e) =>
                              updateRow({
                                physicalProgress: normalizeTrackingPercent(e.target.value, 100),
                              })
                            }
                            placeholder="٪"
                            className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 py-1.5 text-center text-xs tabular-nums"
                          />
                        </td>
                        <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                          <select
                            value={row.status}
                            onChange={(e) => updateRow({ status: e.target.value })}
                            className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-1.5 py-1.5 text-xs text-[#263448]"
                          >
                            <option value="">—</option>
                            {row.status &&
                              !ORG_BUDGET_TRACKING_STATUS_OPTIONS.includes(
                                row.status as (typeof ORG_BUDGET_TRACKING_STATUS_OPTIONS)[number]
                              ) && <option value={row.status}>{row.status}</option>}
                            {ORG_BUDGET_TRACKING_STATUS_OPTIONS.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="border border-[#E8E2D4] px-2 py-2 text-center align-top whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {props.onOpenDetailedRowEditor && (
                              <button
                                type="button"
                                onClick={() => props.onOpenDetailedRowEditor?.(row, trackingRows)}
                                title="ویرایش جزئی (تمام ۱۴ فیلد)"
                                className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDuplicateRow(row.id)}
                              title="تکثیر این ردیف"
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573] hover:text-[#243B5A] cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(row.id)}
                              title="حذف این ردیف"
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#E6C5C5] bg-[#FFFFFF] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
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
            )
          ) : filteredProposalRows.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-[#788290]">
              {proposalRows.length === 0
                ? 'هیچ ردیف بودجه‌ای در این فرم باقی نمانده است. از کادر سبز بالا کد بودجه جدید اضافه کنید.'
                : 'ردیفی مطابق عبارت جست‌وجو یافت نشد.'}
            </div>
          ) : (
            <table className="min-w-[1050px] w-full border-collapse text-right text-xs">
              <thead className="sticky top-0 z-10 bg-[#243B5A] text-[#FFFFFF]">
                <tr>
                  <th className="w-10 border border-[#1B2D46] px-2 py-2 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="انتخاب همه"
                      className="h-4 w-4 accent-[#B38834]"
                    />
                  </th>
                  <th className="w-14 border border-[#1B2D46] px-2 py-2 text-center">ردیف</th>
                  <th className="w-32 border border-[#1B2D46] px-2 py-2">کد سال قبل</th>
                  <th className="min-w-[210px] border border-[#1B2D46] px-2 py-2">
                    عنوان پیشنهادی سال جدید
                  </th>
                  <th className="w-40 border border-[#1B2D46] px-2 py-2">معاونت / اداره</th>
                  <th className="w-48 border border-[#1B2D46] px-2 py-2">
                    برآورد بودجه سال جدید
                  </th>
                  <th className="w-20 border border-[#1B2D46] px-2 py-2 text-center">اولویت ۱</th>
                  <th className="w-28 border border-[#1B2D46] px-2 py-2 text-center">استمرار</th>
                  <th className="w-32 border border-[#1B2D46] px-2 py-2 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {filteredProposalRows.map((row) => {
                  const realIdx = proposalRows.findIndex((r) => r.id === row.id);
                  const checked = selectedIds.includes(row.id);
                  const isAdded = !initialRowIds.has(row.id);
                  const updateRow = (patch: Partial<OrgBudgetProposalRow>) => {
                    setProposalRows((prev) =>
                      prev.map((item) => (item.id === row.id ? { ...item, ...patch } : item))
                    );
                  };

                  return (
                    <tr
                      key={row.id}
                      className={
                        checked
                          ? 'bg-[#FDF8EA]'
                          : isAdded
                            ? 'bg-[#F2F8F4]'
                            : realIdx % 2 === 1
                              ? 'bg-[#FAF8F3]/60'
                              : 'bg-[#FFFFFF]'
                      }
                    >
                      <td className="border border-[#E8E2D4] px-2 py-2 text-center align-top">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRowSelection(row.id)}
                          aria-label={`انتخاب ردیف ${realIdx + 1}`}
                          className="mt-1.5 h-4 w-4 accent-[#243B5A]"
                        />
                      </td>
                      <td className="border border-[#E8E2D4] px-1.5 py-2 text-center align-top tabular-nums">
                        <div className="font-bold text-[#243B5A]">
                          {toPersianDigits(realIdx + 1)}
                        </div>
                        <div className="mt-1 inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={realIdx <= 0}
                            onClick={() => handleMoveRow(row.id, -1)}
                            title="انتقال به بالا"
                            className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#E2DDD0] bg-[#FFFFFF] text-[#5B6573] hover:text-[#243B5A] disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={realIdx >= proposalRows.length - 1}
                            onClick={() => handleMoveRow(row.id, 1)}
                            title="انتقال به پایین"
                            className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#E2DDD0] bg-[#FFFFFF] text-[#5B6573] hover:text-[#243B5A] disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                      <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                        <CodeTextField
                          value={row.prevCode}
                          onChange={(v) => updateRow({ prevCode: v })}
                          placeholder="کد..."
                          className="bg-[#FFFFFF]"
                        />
                      </td>
                      <td className="border border-[#E8E2D4] px-2 py-2 align-top space-y-1">
                        <input
                          type="text"
                          value={row.proposedTitle}
                          onChange={(e) => updateRow({ proposedTitle: e.target.value })}
                          placeholder="عنوان پیشنهادی سال جدید..."
                          className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 py-1.5 text-xs font-medium text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                        />
                        {row.prevProjectTitle && row.prevProjectTitle !== row.proposedTitle && (
                          <div className="text-[10px] text-[#788290] truncate">
                            سال قبل: {row.prevProjectTitle}
                          </div>
                        )}
                      </td>
                      <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                        <input
                          type="text"
                          list={deptListId}
                          value={row.department}
                          onChange={(e) => updateRow({ department: e.target.value })}
                          placeholder="معاونت/اداره..."
                          className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 py-1.5 text-xs text-[#263448] focus:border-[#243B5A] focus:outline-none"
                        />
                      </td>
                      <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                        <FormattedMoneyStringInput
                          value={row.estimatedBudgetMillionRial}
                          onChange={(v) => updateRow({ estimatedBudgetMillionRial: v })}
                          unitLabel="میلیون ریال"
                          storageUnit="میلیون ریال"
                          className="bg-[#FFFFFF]"
                        />
                      </td>
                      <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                        <input
                          type="text"
                          value={row.priority1}
                          onChange={(e) => updateRow({ priority1: e.target.value })}
                          placeholder="۱"
                          className="w-full rounded border border-[#CEC8BA] bg-[#FFFFFF] px-2 py-1.5 text-center text-xs tabular-nums"
                        />
                      </td>
                      <td className="border border-[#E8E2D4] px-2 py-2 align-top">
                        <div className="flex flex-col gap-1 text-[10.5px]">
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.continuous}
                              onChange={(e) => updateRow({ continuous: e.target.checked })}
                              className="h-3.5 w-3.5 accent-[#2E524E]"
                            />
                            <span>مستمر</span>
                          </label>
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.nonContinuous}
                              onChange={(e) => updateRow({ nonContinuous: e.target.checked })}
                              className="h-3.5 w-3.5 accent-[#2E524E]"
                            />
                            <span>غیرمستمر</span>
                          </label>
                        </div>
                      </td>
                      <td className="border border-[#E8E2D4] px-2 py-2 text-center align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {props.onOpenDetailedRowEditor && (
                            <button
                              type="button"
                              onClick={() => props.onOpenDetailedRowEditor?.(row, proposalRows)}
                              title="ویرایش جزئی (تمام ۲۰ فیلد)"
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FAF8F3] text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDuplicateRow(row.id)}
                            title="تکثیر این ردیف"
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573] hover:text-[#243B5A] cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            title="حذف این ردیف"
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#E6C5C5] bg-[#FFFFFF] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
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

        {/* Bottom Commit Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DDD0] pt-3">
          <div className="text-[11px] text-[#5B6573]">
            {hasChanges ? (
              <span className="font-semibold text-[#785616]">
                تغییرات کلی اعمال شده و آماده ذخیره‌سازی نهایی در سامانه است.
              </span>
            ) : (
              <span>برای تغییر سریع، ردیف جدید اضافه کنید یا مقادیر جدول بالا را مستقیماً ویرایش نمایید.</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-4 text-xs font-medium text-[#5B6573] hover:bg-[#FAF8F3] cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAll()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2D6A4F] bg-[#2D6A4F] px-5 text-xs font-semibold text-[#FFFFFF] hover:bg-[#23543E] disabled:opacity-60 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'در حال ذخیره...' : 'ذخیره تغییرات کلی در سامانه'}</span>
            </button>
          </div>
        </div>
      </div>
    </FloatingWindow>
  );
};
