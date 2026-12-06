import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardList,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { formatPercent, toPersianDigits } from '../../utils/format';
import {
  createDefaultOperationalPlan,
  createEmptyOperationalStep,
  createStandardOperationalStepsTemplate,
  normalizeTrackingPercent,
  ORG_BUDGET_SEASONS,
  ORG_BUDGET_STEP_STATUS_OPTIONS,
  OrgBudgetOperationalPlan,
  OrgBudgetOperationalStep,
  OrgBudgetProposalRow,
  OrgBudgetSeason,
  OrgBudgetStepStatus,
  summarizeOperationalPlan,
} from '../../utils/orgBudgetForms';
import { JalaliDateInput } from '../common/JalaliDateInput';

interface ProposalOperationalPlanPanelProps {
  row: OrgBudgetProposalRow;
  onSavePlan: (nextPlan: OrgBudgetOperationalPlan | undefined) => Promise<void> | void;
  onDirtyChange?: (dirty: boolean) => void;
}

const SEASON_COLORS: Record<OrgBudgetSeason, string> = {
  بهار: '#2E524E',
  تابستان: '#B38834',
  پاییز: '#9E473B',
  زمستان: '#243B5A',
};

function clonePlan(plan?: OrgBudgetOperationalPlan): OrgBudgetOperationalPlan {
  if (!plan) return createDefaultOperationalPlan();
  return {
    objectives: plan.objectives ?? '',
    principles: plan.principles ?? '',
    prerequisitesAndRisks: plan.prerequisitesAndRisks ?? '',
    steps: (plan.steps ?? []).map((s) => ({ ...s })),
  };
}

export const ProposalOperationalPlanPanel: React.FC<ProposalOperationalPlanPanelProps> = ({
  row,
  onSavePlan,
  onDirtyChange,
}) => {
  const [draft, setDraft] = useState<OrgBudgetOperationalPlan>(() => clonePlan(row.operationalPlan));
  const [saving, setSaving] = useState(false);

  const baselineJson = useMemo(() => JSON.stringify(clonePlan(row.operationalPlan)), [row.operationalPlan]);
  const draftJson = useMemo(() => JSON.stringify(draft), [draft]);
  const isDirty = draftJson !== baselineJson;

  useEffect(() => {
    setDraft(clonePlan(row.operationalPlan));
  }, [row.id, baselineJson]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const summary = useMemo(() => summarizeOperationalPlan(draft), [draft]);

  const updateStep = (stepId: string, patch: Partial<OrgBudgetOperationalStep>) => {
    setDraft((prev) => ({
      ...prev,
      steps: prev.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)),
    }));
  };

  const handleAddStep = (season: OrgBudgetSeason = 'بهار') => {
    setDraft((prev) => ({
      ...prev,
      steps: [
        ...prev.steps,
        {
          ...createEmptyOperationalStep(season),
          responsible: row.department || '',
        },
      ],
    }));
  };

  const handleInsertStandardTemplate = () => {
    const templateSteps = createStandardOperationalStepsTemplate(row.department || '');
    setDraft((prev) => ({
      ...prev,
      steps: [...prev.steps, ...templateSteps],
    }));
  };

  const handleMoveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.steps.length) return;
    setDraft((prev) => {
      const next = [...prev.steps];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, steps: next };
    });
  };

  const handleDeleteStep = (stepId: string) => {
    setDraft((prev) => ({
      ...prev,
      steps: prev.steps.filter((s) => s.id !== stepId),
    }));
  };

  const handleReset = () => {
    setDraft(clonePlan(row.operationalPlan));
  };

  const handleCommit = async () => {
    setSaving(true);
    try {
      const hasAnyData =
        Boolean(draft.objectives.trim()) ||
        Boolean(draft.principles.trim()) ||
        Boolean(draft.prerequisitesAndRisks.trim()) ||
        draft.steps.length > 0;
      await onSavePlan(hasAnyData ? draft : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Live Summary & Seasonal Weight Strip */}
      <section className="overflow-hidden rounded-xl border border-[#DFD6C2] bg-[#FFFFFF]">
        <div className="grid grid-cols-1 divide-y divide-[#EFECE4] sm:grid-cols-3 sm:divide-y-0 sm:divide-x sm:divide-x-reverse bg-[#FAF8F3]">
          <div className="px-4 py-3">
            <div className="text-[11px] text-[#5B6573]">تعداد گام‌های عملیاتی</div>
            <div className="mt-1 text-sm font-bold tabular-nums text-[#1D3250]">
              {toPersianDigits(summary.stepCount)} گام تعریف‌شده
            </div>
            <div className="mt-0.5 text-[11px] text-[#5B6573]">
              {summary.hasTextFields ? 'اصول و اهداف ثبت شده' : 'اصول اجرایی تکمیل نشده'}
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] text-[#5B6573]">جمع وزن درصدی گام‌ها</div>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-bold tabular-nums">
              {summary.stepCount === 0 ? (
                <span className="text-[#788290]">—</span>
              ) : summary.isWeightBalanced ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2D6A4F]" />
                  <span className="text-[#2D6A4F]">{formatPercent(summary.totalWeight)} (متوازن)</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#B38834]" />
                  <span className="text-[#785616]">
                    {formatPercent(summary.totalWeight)}{' '}
                    {summary.totalWeight < 100
                      ? `(${formatPercent(Number((100 - summary.totalWeight).toFixed(1)))} کمبود تا ۱۰۰٪)`
                      : `(${formatPercent(Number((summary.totalWeight - 100).toFixed(1)))} مازاد بر ۱۰۰٪)`}
                  </span>
                </>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5B6573]">
              مجموع استاندارد وزن گام‌های یک کد بودجه برابر ۱۰۰٪ است.
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] text-[#5B6573]">توزیع فصلی برنامه عملیاتی</div>
            <div className="mt-1.5 grid grid-cols-4 gap-1.5 text-center tabular-nums">
              {ORG_BUDGET_SEASONS.map((season) => {
                const stat = summary.bySeason[season];
                return (
                  <div
                    key={season}
                    className="rounded-lg border border-[#E6E1D6] bg-[#FFFFFF] px-1.5 py-1"
                  >
                    <div className="text-[10px] text-[#5B6573]">{season}</div>
                    <div
                      className="text-[11px] font-bold"
                      style={{ color: stat.count > 0 ? SEASON_COLORS[season] : '#9CA3AF' }}
                    >
                      {toPersianDigits(stat.count)} گام
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Visual 4-Season Proportional Weight Bar */}
        {summary.totalWeight > 0 && (
          <div className="border-t border-[#EFECE4] bg-[#FFFFFF] px-4 py-2.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#5B6573]">
              <span className="font-semibold text-[#1D3250]">خط زمانی وزن اقدامات در ۴ فصل سال</span>
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                {ORG_BUDGET_SEASONS.map((season) => {
                  const w = summary.bySeason[season].weight;
                  return (
                    <span key={season} className="inline-flex items-center gap-1">
                      <span
                        className="inline-block h-2 w-2 rounded-xs"
                        style={{ backgroundColor: SEASON_COLORS[season] }}
                      />
                      <span>
                        {season}: {formatPercent(w)}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
              {ORG_BUDGET_SEASONS.map((season) => {
                const w = summary.bySeason[season].weight;
                if (w <= 0) return null;
                const pct = Math.min(100, (w / Math.max(summary.totalWeight, 100)) * 100);
                return (
                  <div
                    key={season}
                    style={{ width: `${pct}%`, backgroundColor: SEASON_COLORS[season] }}
                    title={`${season}: ${formatPercent(w)}`}
                  />
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Section 1: Principles, Objectives & Risks */}
      <section className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
        <div className="border-b border-[#EFECE4] bg-[#F5F8F5] px-4 py-2.5 text-xs font-bold text-[#2E524E]">
          ۱. اصول اجرایی، اهداف و پیش‌نیازهای کد بودجه
        </div>
        <div className="grid grid-cols-1 gap-3 p-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#1D3250]">
              اهداف کلان و دستاورد مورد انتظار
            </label>
            <textarea
              rows={2}
              value={draft.objectives}
              onChange={(e) => setDraft((prev) => ({ ...prev, objectives: e.target.value }))}
              placeholder="هدف اصلی از اجرای این کد بودجه در سال جدید و خروجی نهایی مورد انتظار چیست..."
              className="w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs leading-6 text-[#263448] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#1D3250]">
              اصول، ضوابط فنی و چارچوب اجرایی حاکم
            </label>
            <textarea
              rows={2}
              value={draft.principles}
              onChange={(e) => setDraft((prev) => ({ ...prev, principles: e.target.value }))}
              placeholder="استانداردها، الزامات ایمنی، دستورالعمل‌های سازمانی، نحوه ارجاع کار (مناقصه/ترک تشریفات/امانی) و اصول کنترل کیفیت..."
              className="w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs leading-6 text-[#263448] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#1D3250]">
              پیش‌نیازها، مجوزها و ریسک‌های اجرایی
            </label>
            <textarea
              rows={2}
              value={draft.prerequisitesAndRisks}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, prerequisitesAndRisks: e.target.value }))
              }
              placeholder="هماهنگی‌های بین‌واحدی، مجوزهای لازم، محدودیت‌های فصلی یا ریسک‌های احتمالی تأخیر..."
              className="w-full rounded-lg border border-[#CEC8BA] bg-[#FAF8F3] px-3 py-2 text-xs leading-6 text-[#263448] focus:border-[#243B5A] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Section 2: Operational Steps & Timeline Table */}
      <section className="overflow-hidden rounded-xl border border-[#E2DDD0] bg-[#FFFFFF]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] bg-[#FAF8F3] px-4 py-2.5">
          <div>
            <h4 className="text-xs font-bold text-[#1D3250]">
              ۲. گام‌های برنامه عملیاتی و زمان‌بندی شمسی
            </h4>
            <p className="mt-0.5 text-[11px] text-[#5B6573]">
              مراحل اجرایی را به ترتیب اولویت، فصل، تاریخ شروع و پایان شمسی و وزن درصدی تعریف کنید.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleInsertStandardTemplate}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 text-[11px] font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
              title="افزودن ۴ گام استاندارد دفتر فنی (مطالعه، مناقصه، اجرا، تحویل)"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#B38834]" />
              <span>درج الگوی ۴ گام استاندارد</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddStep('بهار')}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#2E524E] px-3 text-[11px] font-semibold text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>افزودن گام عملیاتی</span>
            </button>
          </div>
        </div>

        {draft.steps.length === 0 ? (
          <div className="px-6 py-8 text-center">
            <ClipboardList className="mx-auto h-7 w-7 text-[#8A948F]" />
            <p className="mt-2.5 text-xs font-semibold text-[#1D3250]">
              هنوز گام عملیاتی برای این کد بودجه تعریف نشده است
            </p>
            <p className="mt-1 text-[11px] text-[#5B6573]">
              می‌توانید گام‌ها را یکی‌یکی اضافه کنید یا از دکمه «درج الگوی ۴ گام استاندارد» شروع کنید.
            </p>
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => handleAddStep('بهار')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2E524E] bg-[#2E524E] px-3.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#223E3B] cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>ثبت اولین گام</span>
              </button>
              <button
                type="button"
                onClick={handleInsertStandardTemplate}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FAF8F3] px-3.5 text-xs font-medium text-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#B38834]" />
                <span>درج الگوی آماده ۴ مرحله‌ای</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[#EFECE4]">
            {draft.steps.map((step, idx) => (
              <div
                key={step.id}
                className={`p-3.5 space-y-2.5 ${idx % 2 === 1 ? 'bg-[#FAF8F3]/50' : 'bg-[#FFFFFF]'}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px] font-bold text-[#243B5A] tabular-nums">
                    <span>گام {toPersianDigits(idx + 1)}</span>
                    <span className="text-[#C8C0B0]" aria-hidden="true">·</span>
                    <span style={{ color: SEASON_COLORS[step.season] }}>{step.season}</span>
                    {step.weightPercent && (
                      <>
                        <span className="text-[#C8C0B0]" aria-hidden="true">·</span>
                        <span className="text-[#2E524E]">
                          وزن {toPersianDigits(step.weightPercent)}٪
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveStep(idx, -1)}
                      title="انتقال به بالا"
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573] hover:text-[#243B5A] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draft.steps.length - 1}
                      onClick={() => handleMoveStep(idx, 1)}
                      title="انتقال به پایین"
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#D4CEBF] bg-[#FFFFFF] text-[#5B6573] hover:text-[#243B5A] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStep(step.id)}
                      title="حذف گام"
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#E6C5C5] bg-[#FFFFFF] text-[#9E3B3B] hover:bg-[#FBF1F1] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <label className="mb-1 block text-[10.5px] text-[#5B6573]">
                      عنوان اقدام / گام اجرایی
                    </label>
                    <input
                      type="text"
                      value={step.title}
                      onChange={(e) => updateStep(step.id, { title: e.target.value })}
                      placeholder="مثلاً تهیه برآورد فنی و اسناد مناقصه..."
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs font-medium text-[#1D3250] focus:border-[#243B5A] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10.5px] text-[#5B6573]">فصل اجرا</label>
                    <select
                      value={step.season}
                      onChange={(e) =>
                        updateStep(step.id, { season: e.target.value as OrgBudgetSeason })
                      }
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-xs text-[#263448]"
                    >
                      {ORG_BUDGET_SEASONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10.5px] text-[#5B6573]">وزن گام (٪)</label>
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="decimal"
                      value={step.weightPercent ? toPersianDigits(step.weightPercent) : ''}
                      onChange={(e) =>
                        updateStep(step.id, {
                          weightPercent: normalizeTrackingPercent(e.target.value, 100),
                        })
                      }
                      placeholder="مثلاً ۲۵"
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-center text-xs tabular-nums text-[#1D3250]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10.5px] text-[#5B6573]">وضعیت</label>
                    <select
                      value={step.status}
                      onChange={(e) =>
                        updateStep(step.id, { status: e.target.value as OrgBudgetStepStatus })
                      }
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2 text-xs text-[#263448]"
                    >
                      {ORG_BUDGET_STEP_STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[10.5px] text-[#5B6573]">
                      تاریخ شروع (شمسی)
                    </label>
                    <JalaliDateInput
                      compact
                      value={step.startDate}
                      onChange={(iso) => updateStep(step.id, { startDate: iso })}
                      placeholder="شروع شمسی"
                      ariaLabel={`تاریخ شروع گام ${idx + 1}`}
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[10.5px] text-[#5B6573]">
                      تاریخ پایان (شمسی)
                    </label>
                    <JalaliDateInput
                      compact
                      value={step.endDate}
                      onChange={(iso) => updateStep(step.id, { endDate: iso })}
                      placeholder="پایان شمسی"
                      ariaLabel={`تاریخ پایان گام ${idx + 1}`}
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[10.5px] text-[#5B6573]">
                      واحد / شخص مسئول
                    </label>
                    <input
                      type="text"
                      value={step.responsible}
                      onChange={(e) => updateStep(step.id, { responsible: e.target.value })}
                      placeholder="مثلاً دفتر فنی / کارشناس..."
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs text-[#263448]"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[10.5px] text-[#5B6573]">
                      خروجی و شاخص تحقق
                    </label>
                    <input
                      type="text"
                      value={step.deliverable}
                      onChange={(e) => updateStep(step.id, { deliverable: e.target.value })}
                      placeholder="مثلاً قرارداد مبادله‌شده..."
                      className="h-9 w-full rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-2.5 text-xs text-[#263448]"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Direct In-Place Save Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFD6C2] bg-[#FAF8F3] px-4 py-3">
        <div className="text-[11px] text-[#5B6573]">
          {isDirty ? (
            <span className="font-semibold text-[#785616]">
              تغییراتی در برنامه عملیاتی ایجاد شده که هنوز ذخیره نشده است.
            </span>
          ) : (
            <span>برنامه عملیاتی این کد بودجه با آخرین نسخه ذخیره‌شده همگام است.</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <button
              type="button"
              disabled={saving}
              onClick={handleReset}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4CEBF] bg-[#FFFFFF] px-3 text-xs font-medium text-[#5B6573] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>بازگردانی تغییرات</span>
            </button>
          )}
          <button
            type="button"
            disabled={saving || !isDirty}
            onClick={() => void handleCommit()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2D6A4F] bg-[#2D6A4F] px-4 text-xs font-semibold text-[#FFFFFF] hover:bg-[#23543E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5 shrink-0" />
            <span>{saving ? 'در حال ذخیره...' : 'ذخیره برنامه عملیاتی'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
