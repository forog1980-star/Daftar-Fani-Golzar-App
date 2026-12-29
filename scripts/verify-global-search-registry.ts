import assert from 'node:assert/strict';
import {
  buildGlobalSearchRegistry,
  searchGlobalRegistry,
} from '../src/utils/globalSearchRegistry';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

const registry = buildGlobalSearchRegistry({
  projectCount: 3,
  documentCount: 12,
  actionCount: 5,
  peopleCount: 4,
  formTemplateCount: 3,
  formSubmissionCount: 2,
});

// 1. Structural integrity: no duplicate IDs, all enabled items have real navigation payloads
check('Registry structural integrity & deduplication', () => {
  const ids = new Set<string>();
  for (const item of registry) {
    assert.ok(!ids.has(item.id), `Duplicate registry ID: ${item.id}`);
    ids.add(item.id);
    assert.ok(item.title.trim().length > 0);
    assert.ok(item.mainSection.trim().length > 0);
    assert.ok(item.targetId.trim().length > 0);
    assert.ok(item.description.trim().length > 0);
    assert.ok(item.navigation.kind === 'route' || item.navigation.kind === 'project-deep');
  }
});

// 2. All 13 required Persian search queries must resolve to the exact intended real target
const requiredCases: Array<{ query: string; expectId: string; expectRegister?: string; expectSection?: string }> = [
  { query: 'مبالغ نهایی تفکیک‌شده', expectId: 'reg-proj-review-sec-4', expectRegister: 'review-ledger', expectSection: 'financial' },
  { query: 'مبالغ نهایی', expectId: 'reg-proj-review-sec-4', expectRegister: 'review-ledger', expectSection: 'financial' },
  { query: 'تفکیک‌شده', expectId: 'reg-proj-review-sec-4', expectRegister: 'review-ledger', expectSection: 'financial' },
  { query: 'دفتر کل کارکرد', expectId: 'reg-proj-review-ledger-tab', expectRegister: 'review-ledger' },
  { query: 'رسیدگی', expectId: 'reg-proj-review-ledger', expectRegister: 'review-ledger' },
  { query: 'شماره ۴', expectId: 'reg-proj-review-sec-4', expectRegister: 'review-ledger', expectSection: 'financial' },
  { query: 'برنامه و کنترل پروژه', expectId: 'reg-proj-window-manage', expectRegister: 'dashboard' },
  { query: 'مدیریت پروژه‌ها', expectId: 'reg-nav-projects' },
  { query: 'دستورکار', expectId: 'reg-proj-work-orders', expectRegister: 'work-orders' },
  { query: 'صورت وضعیت', expectId: 'reg-proj-statements', expectRegister: 'minutes' },
  { query: 'صورت‌وضعیت', expectId: 'reg-proj-statements', expectRegister: 'minutes' },
  { query: 'موضوعات و فعالیت‌ها', expectId: 'reg-proj-topics', expectRegister: 'topics' },
  { query: 'اسناد هزینه', expectId: 'reg-proj-expenses', expectRegister: 'expenses' },
];

for (const tc of requiredCases) {
  check(`Required query "${tc.query}" -> ${tc.expectId}`, () => {
    const matches = searchGlobalRegistry(tc.query, registry);
    assert.ok(matches.length > 0, `No results for "${tc.query}"`);
    const hit = matches.find((m) => m.item.id === tc.expectId);
    assert.ok(
      hit,
      `Expected ${tc.expectId} for "${tc.query}", got: ${matches.slice(0, 5).map((m) => m.item.id).join(', ')}`
    );
    if (tc.expectRegister) {
      assert.equal(hit.item.navigation.kind, 'project-deep');
      assert.equal(hit.item.navigation.target.register, tc.expectRegister);
    }
    if (tc.expectSection && hit.item.navigation.kind === 'project-deep') {
      assert.equal(hit.item.navigation.target.reviewSectionKey, tc.expectSection);
    }
  });
}

// 3. Normalization: ZWNJ, Arabic ي / ك, Persian/Latin digits, out-of-order tokens
check('Persian normalization: Arabic letters, ZWNJ, digits, out-of-order', () => {
  assert.ok(searchGlobalRegistry('مبالغ نهايي تفكيك شده', registry).some((m) => m.item.id === 'reg-proj-review-sec-4'));
  assert.ok(searchGlobalRegistry('شماره 4', registry).some((m) => m.item.id === 'reg-proj-review-sec-4'));
  assert.ok(searchGlobalRegistry('تفکیک مبالغ نهایی', registry).some((m) => m.item.id === 'reg-proj-review-sec-4'));
  assert.ok(searchGlobalRegistry('صورتوضعیت', registry).some((m) => m.item.id === 'reg-proj-statements'));
  assert.ok(searchGlobalRegistry('کارکرد کل دفتر', registry).some((m) => m.item.id === 'reg-proj-review-ledger-tab'));
});

// 4. Limited typo tolerance (edit distance <= 1 on longer token)
check('Limited typo tolerance matches 1-edit mistake and marks usedTypoTolerance', () => {
  const delTypo = searchGlobalRegistry('دسترکار', registry);
  const delHit = delTypo.find((m) => m.item.id === 'reg-proj-work-orders');
  assert.ok(delHit, 'Expected single-deletion typo "دسترکار" to match work orders');
  assert.equal(delHit.usedTypoTolerance, true);

  const insTypo = searchGlobalRegistry('دستورکارر', registry);
  const insHit = insTypo.find((m) => m.item.id === 'reg-proj-work-orders');
  assert.ok(insHit, 'Expected single-insertion typo "دستورکارر" to match work orders');
  assert.equal(insHit.usedTypoTolerance, true);

  const subTypo = searchGlobalRegistry('تفکیق‌شده', registry);
  assert.ok(
    subTypo.some((m) => m.item.id === 'reg-proj-review-sec-4'),
    'Expected single-substitution typo "تفکیق‌شده" to match section 4'
  );
});

// 5. Ranking priority: exact title ranks strictly above partial/keyword matches
check('Ranking: exact title ranks #1', () => {
  const m1 = searchGlobalRegistry('مدیریت پروژه‌ها', registry);
  assert.equal(m1[0]?.item.id, 'reg-nav-projects');
  const m2 = searchGlobalRegistry('۴. مبالغ نهایی تفکیک‌شده', registry);
  assert.equal(m2[0]?.item.id, 'reg-proj-review-sec-4');
  const m3 = searchGlobalRegistry('موضوعات و فعالیت‌ها', registry);
  assert.equal(m3[0]?.item.id, 'reg-proj-topics');
});

// 6. Disabled entries are excluded so users can never navigate to disabled destinations
check('Disabled registry entries are strictly excluded', () => {
  const withDisabled = [
    ...registry,
    {
      ...registry[0],
      id: 'reg-disabled-secret',
      title: 'بخش غیرفعال آزمایشی',
      enabled: false,
    },
  ];
  const matches = searchGlobalRegistry('بخش غیرفعال آزمایشی', withDisabled);
  assert.equal(matches.length, 0);
});

// 7. No fabricated match for nonsense query
check('Nonsense query returns zero results', () => {
  assert.equal(searchGlobalRegistry('کلمهنامرتبطکاملاجعلی۹۹۹', registry).length, 0);
});

console.log(`\nALL ${passed} GLOBAL SEARCH REGISTRY TESTS PASSED.`);
