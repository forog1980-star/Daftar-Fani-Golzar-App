import {
  DataProvenance,
  FormDataBindingSource,
  FormTemplate,
  PaymentRecord,
  Person,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../types';
import { formatJalaliDate, formatRial, todayIsoDate } from './format';
import { calculateProjectFinancialLedger, calculateStatementLedger } from './financialLedger';

export interface CanonicalBindingOption {
  source: FormDataBindingSource;
  path: string;
  label: string;
}

export const CANONICAL_BINDING_CATALOG: CanonicalBindingOption[] = [
  { source: 'project', path: 'project.code', label: 'کد پروژه' },
  { source: 'project', path: 'project.title', label: 'عنوان پروژه' },
  { source: 'project', path: 'project.type', label: 'نوع پروژه' },
  { source: 'project', path: 'project.location', label: 'محل اجرا / قطعه' },
  { source: 'project', path: 'project.contractor', label: 'پیمانکار / مجری پروژه' },
  { source: 'project', path: 'project.contractorRepName', label: 'نماینده پیمانکار' },
  { source: 'project', path: 'project.supervisorName', label: 'ناظر / دستگاه نظارت' },
  { source: 'project', path: 'project.consultantName', label: 'مشاور پروژه' },
  { source: 'project', path: 'project.serviceScope', label: 'محدوده خدمات / شرح پروژه' },
  { source: 'project', path: 'project.contractNumber', label: 'شماره قرارداد پروژه' },
  { source: 'project', path: 'project.contractDate', label: 'تاریخ قرارداد' },
  { source: 'project', path: 'project.contractAmount', label: 'مبلغ قرارداد اصلاح‌شده (ریال)' },
  { source: 'project', path: 'project.initialContractAmount', label: 'مبلغ اولیه قرارداد (ریال)' },
  { source: 'project', path: 'project.contractDuration', label: 'مدت قرارداد' },
  { source: 'project', path: 'project.ceoOrderNumber', label: 'شماره دستور مدیرعامل' },
  { source: 'project', path: 'project.ceoOrderDate', label: 'تاریخ دستور مدیرعامل' },
  { source: 'contract', path: 'contract.modifiedAmount', label: 'جمع مبلغ قرارداد با الحاقیه‌های مصوب' },
  { source: 'contract', path: 'contract.approvedAmendmentsAmount', label: 'جمع مبلغ الحاقیه‌های مصوب' },
  { source: 'budget', path: 'budget.budgetCode', label: 'کد بودجه' },
  { source: 'budget', path: 'budget.fiscalYear', label: 'سال مالی' },
  { source: 'budget', path: 'budget.fundingSource', label: 'محل تأمین اعتبار' },
  { source: 'budget', path: 'budget.approvedCredit', label: 'اعتبار مصوب (ریال)' },
  { source: 'budget', path: 'budget.allocatedCredit', label: 'اعتبار تخصیص‌یافته (ریال)' },
  { source: 'budget', path: 'budget.fundedCredit', label: 'تأمین اعتبار (ریال)' },
  { source: 'budget', path: 'budget.usableRemainingCredit', label: 'مانده اعتبار قابل استفاده (ریال)' },
  { source: 'statement', path: 'statement.statementNumber', label: 'شماره صورت‌وضعیت' },
  { source: 'statement', path: 'statement.statementType', label: 'نوع صورت‌وضعیت' },
  { source: 'statement', path: 'statement.workPeriodLabel', label: 'دوره کارکرد' },
  { source: 'statement', path: 'statement.currentStatementAmount', label: 'مبلغ ناخالص صورت‌وضعیت فعلی' },
  { source: 'statement', path: 'statement.previousStatementsTotal', label: 'جمع صورت‌وضعیت‌های قبلی' },
  { source: 'statement', path: 'statement.netPayableAmount', label: 'مبلغ خالص قابل پرداخت صورت‌وضعیت' },
  { source: 'statement', path: 'statement.technicalReviewResult', label: 'نتیجه بررسی فنی' },
  { source: 'payment', path: 'payment.confirmedPaidTotal', label: 'جمع پرداخت‌های قطعی پروژه' },
  { source: 'payment', path: 'payment.contractorBalance', label: 'مانده تأییدشده قابل پرداخت به پیمانکار' },
  { source: 'payment', path: 'payment.latestAmount', label: 'مبلغ آخرین پرداخت' },
  { source: 'payment', path: 'payment.latestVoucher', label: 'شماره سند آخرین پرداخت' },
  { source: 'person', path: 'person.contractor', label: 'نام پیمانکار از بانک اشخاص' },
  { source: 'person', path: 'person.supervisor', label: 'نام ناظر از بانک اشخاص' },
  { source: 'fixed', path: 'fixed.today', label: 'تاریخ روز (خودکار)' },
  { source: 'fixed', path: 'fixed.custom', label: 'مقدار ثابت تعریف‌شده در قالب' },
];

export interface FormBindingResolutionContext {
  project?: Project;
  budget?: ProjectBudget;
  statements?: ProgressStatement[];
  statement?: ProgressStatement;
  payments?: PaymentRecord[];
  people?: Person[];
  existingValues?: Record<string, unknown>;
}

export interface FormBindingResolutionResult {
  values: Record<string, unknown>;
  provenanceMap: Record<string, DataProvenance>;
  resolvedCount: number;
}

function evaluateSimpleFormula(
  expr: string,
  values: Record<string, unknown>,
  projectLedgerNetPaid: number,
  contractAmount: number
): string {
  const normalized = expr.trim();
  if (!normalized) return '';
  // Safe expression evaluator: replace field keys or known tokens with numbers, allow only + - * / ( ) digits
  let substituted = normalized
    .replace(/\bcontract\.modifiedAmount\b/g, String(contractAmount))
    .replace(/\bpayment\.confirmedPaidTotal\b/g, String(projectLedgerNetPaid));

  substituted = substituted.replace(/[a-zA-Z_][a-zA-Z0-9_]*/g, (token) => {
    const val = Number(values[token]);
    return Number.isFinite(val) ? String(val) : '0';
  });

  if (!/^[0-9+\-*/().\s]+$/.test(substituted)) {
    return '';
  }
  try {
    const fn = new Function(`return (${substituted});`);
    const result = Number(fn());
    return Number.isFinite(result) ? String(Math.round(result)) : '';
  } catch {
    return '';
  }
}

export function resolveFormTemplateBindings(
  template: FormTemplate,
  context: FormBindingResolutionContext
): FormBindingResolutionResult {
  const values: Record<string, unknown> = { ...(context.existingValues ?? {}) };
  const provenanceMap: Record<string, DataProvenance> = {};
  const now = new Date().toISOString();

  const { project, budget, statement } = context;
  const projectStatements = (context.statements ?? []).filter(
    (s) => !project || s.projectId === project.id
  );
  const projectPayments = (context.payments ?? []).filter(
    (p) => !project || p.projectId === project.id
  );
  const ledger = project
    ? calculateProjectFinancialLedger(project, budget, projectStatements, projectPayments)
    : undefined;
  const statementLedger = statement
    ? calculateStatementLedger(statement, projectPayments)
    : undefined;

  const lookupPersonName = (personId?: string, fallback?: string): string => {
    if (personId && context.people) {
      const found = context.people.find((p) => p.id === personId);
      if (found) return `${found.fullName}${found.roleTitle ? ` (${found.roleTitle})` : ''}`;
    }
    return fallback ?? '';
  };

  let resolvedCount = 0;

  for (const block of template.blocks) {
    if (block.kind !== 'field' || !block.fieldKey) continue;
    const source = block.bindingSource ?? 'manual';
    const path = block.bindingPath ?? '';
    if (source === 'manual') continue;

    let resolved: unknown;
    let sourceLabel = 'پیوند خودکار پرونده';

    if (source === 'fixed') {
      resolved =
        path === 'fixed.today' ? todayIsoDate() : block.fixedValue ?? block.content ?? '';
      sourceLabel = path === 'fixed.today' ? 'تاریخ روز سامانه' : 'مقدار ثابت قالب';
    } else if (project && (source === 'project' || source === 'contract' || source === 'person')) {
      const pMap: Record<string, unknown> = {
        'project.code': project.code,
        'project.title': project.title,
        'project.type': project.type,
        'project.location': project.location,
        'project.contractor': project.contractor,
        'project.contractorRepName': project.contractorRepName || '',
        'project.supervisorName': project.supervisorName || '',
        'project.consultantName': project.consultantName || '',
        'project.serviceScope': project.serviceScope || project.description || '',
        'project.contractNumber': project.contractNumber || '',
        'project.contractDate': project.contractDate || '',
        'project.contractAmount': ledger?.contractSummary.modifiedContractAmount ?? project.contractAmount,
        'project.initialContractAmount': ledger?.contractSummary.initialContractAmount ?? project.contractAmount,
        'project.contractDuration': project.contractDuration || '',
        'project.ceoOrderNumber': project.ceoOrderNumber || '',
        'project.ceoOrderDate': project.ceoOrderDate || '',
        'contract.modifiedAmount': ledger?.contractSummary.modifiedContractAmount ?? project.contractAmount,
        'contract.approvedAmendmentsAmount': ledger?.contractSummary.approvedAmendmentsAmount ?? 0,
        'person.contractor': lookupPersonName(project.contractorPersonId, project.contractor),
        'person.supervisor': lookupPersonName(project.supervisorId, project.supervisorName),
      };
      resolved = pMap[path];
      sourceLabel = `پرونده پروژه ${project.title}`;
    } else if (source === 'budget' && (budget || project)) {
      const bMap: Record<string, unknown> = {
        'budget.budgetCode': budget?.budgetCode || project?.budgetCode || '',
        'budget.fiscalYear': budget?.fiscalYear || project?.fiscalYear || '',
        'budget.fundingSource': budget?.fundingSource || project?.fundingSource || '',
        'budget.approvedCredit': ledger?.approvedCredit ?? budget?.approvedCredit ?? 0,
        'budget.allocatedCredit': ledger?.allocatedCredit ?? budget?.allocatedCredit ?? 0,
        'budget.fundedCredit': ledger?.fundedCredit ?? budget?.fundedCredit ?? 0,
        'budget.usableRemainingCredit': ledger?.usableRemainingCredit ?? 0,
      };
      resolved = bMap[path];
      sourceLabel = 'بانک بودجه و اعتبارات';
    } else if (source === 'statement' && statement) {
      const sMap: Record<string, unknown> = {
        'statement.statementNumber': statement.statementNumber,
        'statement.statementType': statement.statementType,
        'statement.workPeriodLabel':
          statement.workPeriodLabel ||
          (statement.workPeriodFrom || statement.workPeriodTo
            ? `${formatJalaliDate(statement.workPeriodFrom)} تا ${formatJalaliDate(statement.workPeriodTo)}`
            : ''),
        'statement.currentStatementAmount': statement.currentStatementAmount,
        'statement.previousStatementsTotal': statement.previousStatementsTotal,
        'statement.netPayableAmount': statementLedger?.netPayableAmount ?? statement.netPayableAmount,
        'statement.technicalReviewResult': statement.technicalReviewResult,
      };
      resolved = sMap[path];
      sourceLabel = `صورت‌وضعیت شماره ${statement.statementNumber}`;
    } else if (source === 'payment' && ledger) {
      const sortedPays = [...projectPayments].sort((a, b) => b.date.localeCompare(a.date));
      const payMap: Record<string, unknown> = {
        'payment.confirmedPaidTotal': ledger.confirmedPaidTotal,
        'payment.contractorBalance': ledger.confirmedContractorPayableBalance,
        'payment.latestAmount': sortedPays[0]?.amount ?? 0,
        'payment.latestVoucher': sortedPays[0]?.voucherNumber ?? '',
      };
      resolved = payMap[path];
      sourceLabel = 'دفتر پرداخت‌ها و مانده پیمانکار';
    }

    if (resolved !== undefined) {
      values[block.fieldKey] = resolved;
      provenanceMap[block.fieldKey] = {
        sourceType:
          source === 'project'
            ? 'project_dossier'
            : source === 'contract'
              ? 'contract_record'
              : source === 'budget'
                ? 'budget_record'
                : source === 'statement'
                  ? 'statement_record'
                  : source === 'payment'
                    ? 'payment_record'
                    : 'system_calculation',
        sourceLabel,
        recordedAt: now,
      };
      resolvedCount++;
    }
  }

  // Second pass for calculated blocks so they can reference already resolved fields
  for (const block of template.blocks) {
    if (block.kind !== 'field' || !block.fieldKey) continue;
    if (block.bindingSource === 'calculated' && block.formulaExpression) {
      const val = evaluateSimpleFormula(
        block.formulaExpression,
        values,
        ledger?.confirmedPaidTotal ?? 0,
        ledger?.contractSummary.modifiedContractAmount ?? 0
      );
      if (val !== '') {
        values[block.fieldKey] = val;
        provenanceMap[block.fieldKey] = {
          sourceType: 'system_calculation',
          sourceLabel: `محاسبه فرمول (${block.formulaExpression})`,
          recordedAt: now,
        };
        resolvedCount++;
      }
    }
  }

  return { values, provenanceMap, resolvedCount };
}

export function formatBoundPreviewValue(value: unknown, fieldType?: string): string {
  if (value === undefined || value === null || value === '') return '—';
  if (fieldType === 'currency') return formatRial(Number(value || 0));
  if (fieldType === 'date') return formatJalaliDate(String(value));
  return String(value);
}
