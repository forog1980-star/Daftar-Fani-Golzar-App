import assert from 'node:assert/strict';
import { formatGroupedNumericString, formatPercent } from '../src/utils/format';
import {
  createEmptyBudgetTrackingRow, createEmptyBudgetTrackingSheet, formatTrackingMoney,
  formatTrackingPercent, formSubmissionToTrackingSheet, normalizeTrackingPercent,
  trackingSheetToFormSubmission, formatOrgBudgetProposalNumericValue,
} from '../src/utils/orgBudgetForms';

assert.equal(normalizeTrackingPercent('۴', 100), '4');
assert.equal(formatTrackingPercent('4'), '۴٪');
assert.equal(formatTrackingPercent('0'), '۰٪');
assert.equal(normalizeTrackingPercent('۱۲۵'), '125', 'manual ratios may exceed 100 percent');
assert.equal(normalizeTrackingPercent('۱۲۵', 100), '100', 'physical progress is capped at 100 percent');
assert.equal(formatTrackingMoney("۷۸'۰۰۰'۰۰۰'۰۰۰"), '۷۸٬۰۰۰٬۰۰۰٬۰۰۰');
assert.equal(formatTrackingMoney('78000000000'), '۷۸٬۰۰۰٬۰۰۰٬۰۰۰');
assert.equal(formatTrackingPercent('62'), '۶۲٪');
assert.equal(formatGroupedNumericString('1234.5'), '۱٬۲۳۴٫۵');
assert.equal(formatPercent('12.5'), '۱۲٫۵٪');
assert.equal(formatOrgBudgetProposalNumericValue('100000000', 'money'), '۱۰۰٬۰۰۰٬۰۰۰');
assert.equal(formatOrgBudgetProposalNumericValue('1000', 'number'), '۱٬۰۰۰');
assert.equal(formatOrgBudgetProposalNumericValue('3', 'priority'), '۳');
assert.equal(formatOrgBudgetProposalNumericValue('۲۵ درصد', 'share'), '۲۵ درصد');

const sheet = createEmptyBudgetTrackingSheet('۱۴۰۵');
const row = createEmptyBudgetTrackingRow();
row.projectCode = '۰۴۵-۲۱';
row.physicalProgress = normalizeTrackingPercent('۴', 100);
row.fundingRatio = normalizeTrackingPercent('۱۲۵');
row.statementRegistrationRatio = normalizeTrackingPercent('۳۵');
row.costRegistrationRatio = normalizeTrackingPercent('۲۵');
row.status = 'بحرانی';
row.relatedEntityType = 'contract';
row.relatedEntityId = 'project-123';
row.relatedEntityName = '۴۵۶/الف — پروژه نمونه';
sheet.rows = [row];
const roundTrip = formSubmissionToTrackingSheet(trackingSheetToFormSubmission(sheet, 'test-device'));
assert.equal(roundTrip.rows[0].projectCode, '۰۴۵-۲۱');
assert.equal(roundTrip.rows[0].physicalProgress, '4');
assert.equal(roundTrip.rows[0].fundingRatio, '125');
assert.equal(roundTrip.rows[0].status, 'بحرانی');
assert.equal(roundTrip.rows[0].relatedEntityType, 'contract');
assert.equal(roundTrip.rows[0].relatedEntityId, 'project-123');
assert.equal(roundTrip.rows[0].relatedEntityName, '۴۵۶/الف — پروژه نمونه');

const legacy = trackingSheetToFormSubmission(sheet, 'test-device');
legacy.values = { ...legacy.values, rows: [{ ...row, relatedEntityType: undefined, relatedEntityId: undefined, relatedEntityName: undefined }] };
const migrated = formSubmissionToTrackingSheet(legacy);
assert.equal(migrated.rows[0].relatedEntityType, '');
assert.equal(migrated.rows[0].relatedEntityId, '');
assert.equal(migrated.rows[0].relatedEntityName, '');

console.log('Verified manual percentages, rial grouping, current-year row round-trip, and legacy-row compatibility.');
