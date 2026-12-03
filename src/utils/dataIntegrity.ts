import {
  AttachmentRecord,
  DiscrepancyComparison,
  OverrideAuditEntry,
  Person,
  ProgressStatement,
} from '../types';
import { formatAmount, generateId } from './format';

const PERSIAN_AND_ARABIC_DIGITS: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeDigitsToEnglish(value: string | number | undefined | null): string {
  return String(value ?? '').replace(/[۰-۹٠-٩]/g, (d) => PERSIAN_AND_ARABIC_DIGITS[d] ?? d);
}

export function normalizeIdentifier(value: string | number | undefined | null): string {
  return normalizeDigitsToEnglish(value)
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function extractPositiveIntFromLabel(value: string): number | null {
  const normalized = normalizeDigitsToEnglish(value).trim();
  if (/^\d+$/.test(normalized)) {
    const n = Number(normalized);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const match = normalized.match(/\d+/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function suggestNextStatementNumber(
  statements: ProgressStatement[],
  projectId: string
): string {
  const projectStatements = statements.filter((s) => s.projectId === projectId);
  let maxNum = 0;
  for (const st of projectStatements) {
    const parsed = extractPositiveIntFromLabel(st.statementNumber);
    if (parsed !== null && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return String(Math.max(maxNum + 1, projectStatements.length + 1));
}

export interface DuplicateStatementCheckResult {
  isDuplicate: boolean;
  normalizedNumber: string;
  existingStatement: ProgressStatement | null;
  suggestedNext: string;
  message?: string;
}

export function checkDuplicateStatementNumber(
  statements: ProgressStatement[],
  projectId: string,
  statementNumber: string,
  excludeId?: string
): DuplicateStatementCheckResult {
  const normalizedNumber = normalizeIdentifier(statementNumber);
  const suggestedNext = suggestNextStatementNumber(statements, projectId);
  if (!normalizedNumber) {
    return {
      isDuplicate: false,
      normalizedNumber: '',
      existingStatement: null,
      suggestedNext,
    };
  }

  const existingStatement =
    statements.find(
      (s) =>
        s.projectId === projectId &&
        s.id !== excludeId &&
        normalizeIdentifier(s.statementNumber) === normalizedNumber
    ) ?? null;

  if (!existingStatement) {
    return {
      isDuplicate: false,
      normalizedNumber,
      existingStatement: null,
      suggestedNext,
    };
  }

  return {
    isDuplicate: true,
    normalizedNumber,
    existingStatement,
    suggestedNext,
    message: `شماره صورت‌وضعیت «${statementNumber.trim()}» قبلاً در این پروژه ثبت شده است (${existingStatement.statementType} — تاریخ دریافت: ${existingStatement.receiptDate || 'نامشخص'}). شماره پیشنهادی بعدی: ${suggestedNext}.`,
  };
}

export function validateStatementDuplicateGuard(
  statements: ProgressStatement[],
  candidate: ProgressStatement
): void {
  const normalizedNumber = normalizeIdentifier(candidate.statementNumber);
  if (!normalizedNumber) {
    throw new Error('شماره صورت‌وضعیت نمی‌تواند خالی باشد.');
  }

  const dup = checkDuplicateStatementNumber(
    statements,
    candidate.projectId,
    candidate.statementNumber,
    candidate.id
  );
  if (dup.isDuplicate) {
    const hasReason = Boolean(candidate.duplicateOverrideReason?.trim());
    if (!candidate.duplicateOverrideConfirmed || !hasReason) {
      throw new Error(
        `${dup.message} ثبت تصادفی شماره تکراری مجاز نیست مگر با تأیید صریح و درج دلیل در پرونده.`
      );
    }
  }
}

export interface DiscrepancyEvaluationResult {
  hasDiscrepancy: boolean;
  enteredAmount: number;
  referenceAmount?: number;
  discrepancyAmount: number;
  warningMessage: string;
  comparison?: DiscrepancyComparison;
}

export function evaluateAmountDiscrepancy(params: {
  enteredAmount: number;
  referenceAmount?: number;
  sourceLabel: string;
  documentNumber?: string;
  receiptDate?: string;
}): DiscrepancyEvaluationResult {
  const entered = Number(params.enteredAmount || 0);
  const ref =
    params.referenceAmount === undefined || params.referenceAmount === null
      ? undefined
      : Number(params.referenceAmount);

  if (ref === undefined || !Number.isFinite(ref)) {
    return {
      hasDiscrepancy: false,
      enteredAmount: entered,
      discrepancyAmount: 0,
      warningMessage: '',
    };
  }

  const diff = entered - ref;
  if (Math.abs(diff) < 1) {
    return {
      hasDiscrepancy: false,
      enteredAmount: entered,
      referenceAmount: ref,
      discrepancyAmount: 0,
      warningMessage: '',
      comparison: {
        referenceAmount: ref,
        sourceLabel: params.sourceLabel,
        documentNumber: params.documentNumber,
        receiptDate: params.receiptDate,
        discrepancyAmount: 0,
        status: 'matched',
      },
    };
  }

  const warningMessage = `هشدار: مبلغ واردشده با مبلغ مرجع ثبت‌شده در سامانه متفاوت است. مبلغ مرجع: ${formatAmount(ref)} ریال؛ مبلغ واردشده: ${formatAmount(entered)} ریال. لطفاً بررسی کنید.`;

  return {
    hasDiscrepancy: true,
    enteredAmount: entered,
    referenceAmount: ref,
    discrepancyAmount: diff,
    warningMessage,
    comparison: {
      referenceAmount: ref,
      sourceLabel: params.sourceLabel,
      documentNumber: params.documentNumber,
      receiptDate: params.receiptDate,
      discrepancyAmount: diff,
      status: 'discrepancy_pending',
    },
  };
}

export function createOverrideAuditEntry(params: {
  fieldKey: string;
  fieldLabel: string;
  previousValue: string | number;
  newValue: string | number;
  source: string;
  reason: string;
  confirmer: string;
  referenceValue?: string | number;
}): OverrideAuditEntry {
  return {
    id: generateId('ovr'),
    fieldKey: params.fieldKey,
    fieldLabel: params.fieldLabel,
    previousValue: params.previousValue,
    newValue: params.newValue,
    source: params.source,
    reason: params.reason.trim(),
    timestamp: new Date().toISOString(),
    confirmer: params.confirmer.trim() || 'کاربر سامانه',
    referenceValue: params.referenceValue,
  };
}

export function resolveUniqueAttachments(
  allAttachments: AttachmentRecord[],
  options: {
    projectId?: string;
    documentId?: string;
    formSubmissionId?: string;
    actionId?: string;
    statementId?: string;
    paymentId?: string;
    amendmentId?: string;
    extraIds?: string[];
  }
): AttachmentRecord[] {
  const extraSet = new Set(options.extraIds ?? []);
  const map = new Map<string, AttachmentRecord>();

  for (const att of allAttachments) {
    const matches =
      (options.projectId && att.projectId === options.projectId) ||
      (options.documentId && att.documentId === options.documentId) ||
      (options.formSubmissionId && att.formSubmissionId === options.formSubmissionId) ||
      (options.actionId && att.actionId === options.actionId) ||
      (options.statementId && att.statementId === options.statementId) ||
      (options.paymentId && att.paymentId === options.paymentId) ||
      (options.amendmentId && att.amendmentId === options.amendmentId) ||
      extraSet.has(att.id);

    if (matches && !map.has(att.id)) {
      map.set(att.id, att);
    }
  }

  return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function findPersonMatch(
  people: Person[],
  queryName?: string,
  personId?: string
): Person | undefined {
  if (personId) {
    const byId = people.find((p) => p.id === personId);
    if (byId) return byId;
  }
  const target = normalizeIdentifier(queryName);
  if (!target) return undefined;
  return people.find((p) => normalizeIdentifier(p.fullName) === target);
}
