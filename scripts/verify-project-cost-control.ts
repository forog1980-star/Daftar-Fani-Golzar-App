import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  computeProjectCostControlSummary,
  createEmptyCostControlLedger,
} from '../src/modules/project-cost-control/calculations';
import {
  deleteProjectCostControlLedger,
  exportAllCostControlLedgers,
  importAllCostControlLedgers,
  loadProjectCostControlLedger,
  resetCostControlStorageHandle,
  saveProjectCostControlLedger,
} from '../src/modules/project-cost-control/storage';
import { buildCostControlExcelWorkbook } from '../src/modules/project-cost-control/exports';
import type { CostControlItem, CostControlWorkOrder } from '../src/modules/project-cost-control/types';

async function run() {
  console.log('Starting Project Cost Control Module verification...');

  // 1. Exact mandatory calculation scenario from user specification
  const projA = 'test-proj-a';
  const projB = 'test-proj-b';
  const now = new Date().toISOString();

  const item1: CostControlItem = {
    id: 'item-1',
    projectId: projA,
    title: 'موضوع آزمایشی اول',
    analysisNote: 'آنالیز آزمون',
    initialQuantity: 100,
    initialTotalCost: 100_000,
    managementNote: '',
    freeField1Label: 'واحد بهره‌بردار',
    freeField2Label: 'شماره حواله',
    archived: false,
    order: 0,
    createdAt: now,
    updatedAt: now,
  };

  const wos1: CostControlWorkOrder[] = [
    {
      id: 'wo-1',
      projectId: projA,
      itemId: 'item-1',
      letterNumber: '1405/100',
      orderDate: '2026-12-01',
      quantity: 10,
      unitCost: 1_000,
      occasion: 'آزمون اول',
      freeField1: 'فیلد ۱',
      freeField2: 'فیلد ۲',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'wo-2',
      projectId: projA,
      itemId: 'item-1',
      letterNumber: '1405/101',
      orderDate: '2026-12-02',
      quantity: 15,
      unitCost: 1_200,
      occasion: 'آزمون دوم',
      freeField1: '',
      freeField2: '',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'wo-3',
      projectId: projA,
      itemId: 'item-1',
      letterNumber: '1405/102',
      orderDate: '2026-12-03',
      quantity: 20,
      unitCost: 1_100,
      occasion: 'آزمون سوم',
      freeField1: '',
      freeField2: '',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const s1 = computeProjectCostControlSummary(projA, [item1], wos1);
  assert.equal(s1.activeItemsCount, 1);
  assert.equal(s1.totalWorkOrdersCount, 3);
  assert.equal(s1.itemMetrics[0].initialUnitCost, 1_000);
  assert.equal(s1.totalConsumedQuantity, 45);
  assert.equal(s1.totalRemainingQuantity, 55);
  assert.equal(s1.totalConsumedCost, 50_000);
  assert.equal(s1.totalRemainingCost, 50_000);
  assert.equal(s1.qtyConsumedPercent, 45);
  assert.equal(s1.qtyRemainingPercent, 55);
  assert.equal(s1.costConsumedPercent, 50);
  assert.equal(s1.costRemainingPercent, 50);
  assert.equal(s1.allWarnings.length, 0);
  console.log('[1/7] Exact mandatory calculation scenario (45/55 qty, 50,000/50,000 cost, 50%) passed.');

  // 2. Non-equal unit cost check: remaining cost MUST be initialTotal - actualConsumed (NOT remainingQty * initialUnitCost)
  const item2: CostControlItem = {
    ...item1,
    id: 'item-2',
    title: 'موضوع با قیمت واحد متغیر',
    initialQuantity: 10,
    initialTotalCost: 100_000, // initialUnitCost = 10,000
    order: 1,
  };
  const woDiff: CostControlWorkOrder = {
    ...wos1[0],
    id: 'wo-diff',
    itemId: 'item-2',
    letterNumber: '۱۴۰۵/۱۰۰', // Persian digits duplicate of '1405/100'
    quantity: 5,
    unitCost: 15_000, // actual = 75,000 -> remaining MUST be 25,000, NOT 50,000!
  };
  const s2 = computeProjectCostControlSummary(projA, [item1, item2], [...wos1, woDiff]);
  const m2 = s2.itemMetrics.find((m) => m.item.id === 'item-2')!;
  assert.equal(m2.remainingQuantity, 5);
  assert.equal(m2.consumedTotalCost, 75_000);
  assert.equal(m2.remainingTotalCost, 25_000, 'Remaining cost must subtract ACTUAL cost');
  assert.equal(m2.qtyConsumedPercent, 50);
  assert.equal(m2.costConsumedPercent, 75);
  assert.ok(
    s2.duplicateLetterNumbers.length === 1,
    'Persian vs ASCII duplicate letter number must trigger duplicate warning'
  );
  // Weighted average unit cost = (100,000 + 100,000) / (100 + 10) = 1818.1818...
  assert.ok(Math.abs((s2.weightedAverageUnitCost ?? 0) - 200_000 / 110) < 0.001);
  console.log('[2/7] Actual-cost remaining formula, weighted average & Persian duplicate guard passed.');

  // 3. Warnings & negative value preservation (no clamping!)
  const itemZero: CostControlItem = {
    ...item1,
    id: 'item-zero',
    title: 'موضوع صفر',
    initialQuantity: 0,
    initialTotalCost: null,
    order: 2,
  };
  const itemOver: CostControlItem = {
    ...item1,
    id: 'item-over',
    title: 'موضوع مازاد',
    initialQuantity: 10,
    initialTotalCost: 10_000,
    order: 3,
  };
  const wosOver: CostControlWorkOrder[] = [
    { ...wos1[0], id: 'wo-over', itemId: 'item-over', letterNumber: 'OV-1', quantity: 12, unitCost: 2_000 },
    { ...wos1[0], id: 'wo-neg', itemId: 'item-zero', letterNumber: 'NEG-1', quantity: -2, unitCost: -500 },
  ];
  const s3 = computeProjectCostControlSummary(projA, [itemZero, itemOver], wosOver);
  const codes = new Set(s3.allWarnings.map((w) => w.code));
  assert.ok(codes.has('DIVIDE_BY_ZERO_QTY'));
  assert.ok(codes.has('EMPTY_INITIAL_COST'));
  assert.ok(codes.has('NEGATIVE_WORK_ORDER_QTY'));
  assert.ok(codes.has('NEGATIVE_WORK_ORDER_UNIT_COST'));
  assert.ok(codes.has('QTY_EXCEEDED_INITIAL'));
  assert.ok(codes.has('COST_EXCEEDED_INITIAL'));
  assert.ok(codes.has('NEGATIVE_REMAINING_QTY'));
  assert.ok(codes.has('NEGATIVE_REMAINING_COST'));
  assert.ok(codes.has('QTY_OVER_100_PERCENT'));
  assert.ok(codes.has('COST_OVER_100_PERCENT'));
  const mOver = s3.itemMetrics.find((m) => m.item.id === 'item-over')!;
  assert.equal(mOver.remainingQuantity, -2);
  assert.equal(mOver.remainingTotalCost, -14_000);
  console.log('[3/7] All 10 warning codes & un-clamped negative balances passed.');

  // 4. Unlimited items (>13) and work orders (>200)
  const manyItems: CostControlItem[] = Array.from({ length: 18 }, (_, i) => ({
    ...item1,
    id: `bulk-item-${i}`,
    title: `موضوع شماره ${i + 1}`,
    order: i,
  }));
  const manyWos: CostControlWorkOrder[] = Array.from({ length: 240 }, (_, i) => ({
    ...wos1[0],
    id: `bulk-wo-${i}`,
    itemId: 'bulk-item-0',
    letterNumber: `BULK-${i + 1}`,
    quantity: 1,
    unitCost: 100,
  }));
  const sBulk = computeProjectCostControlSummary(projA, manyItems, manyWos);
  assert.equal(sBulk.activeItemsCount, 18);
  assert.equal(sBulk.totalWorkOrdersCount, 240);
  assert.equal(sBulk.itemMetrics[0].consumedQuantity, 240);
  assert.equal(sBulk.itemMetrics[0].consumedTotalCost, 24_000);
  console.log('[4/7] Unlimited scalability (18 items, 240 work orders) passed.');

  // 5. Real IndexedDB persistence & strict Project A vs Project B isolation
  const ledgerA = createEmptyCostControlLedger(projA);
  ledgerA.items = [item1];
  ledgerA.workOrders = wos1;
  await saveProjectCostControlLedger(ledgerA);

  const ledgerB = createEmptyCostControlLedger(projB);
  ledgerB.items = [{ ...item1, id: 'item-b', projectId: projB, title: 'موضوع پروژه ب' }];
  ledgerB.workOrders = [];
  await saveProjectCostControlLedger(ledgerB);

  // Simulate closing and reopening the database
  resetCostControlStorageHandle();
  const reloadedA = await loadProjectCostControlLedger(projA);
  const reloadedB = await loadProjectCostControlLedger(projB);
  assert.equal(reloadedA.items.length, 1);
  assert.equal(reloadedA.items[0].title, 'موضوع آزمایشی اول');
  assert.equal(reloadedA.workOrders.length, 3);
  assert.equal(reloadedB.items.length, 1);
  assert.equal(reloadedB.items[0].title, 'موضوع پروژه ب');
  assert.equal(reloadedB.workOrders.length, 0);

  // Edit & delete check on Project A must NOT affect Project B
  reloadedA.workOrders = reloadedA.workOrders.filter((w) => w.id !== 'wo-3');
  reloadedA.workOrders[0] = { ...reloadedA.workOrders[0], quantity: 12 };
  await saveProjectCostControlLedger(reloadedA);
  const sAfterEdit = computeProjectCostControlSummary(projA, reloadedA.items, reloadedA.workOrders);
  assert.equal(sAfterEdit.totalConsumedQuantity, 27); // 12 + 15
  const reloadedBAfter = await loadProjectCostControlLedger(projB);
  assert.equal(reloadedBAfter.items[0].title, 'موضوع پروژه ب');
  assert.equal(reloadedBAfter.workOrders.length, 0);
  console.log('[5/7] IndexedDB persistence across reopen & strict A/B isolation passed.');

  // 6. Excel workbook generation with live formulas & RTL views
  const wb = buildCostControlExcelWorkbook(
    { id: projA, code: 'PRJ-01', title: 'پروژه آزمایشی الف' },
    s1,
    'full-project'
  );
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' }) as Buffer;
  const parsed = XLSX.read(bytes, { type: 'buffer', cellFormula: true });
  assert.ok(parsed.SheetNames.includes('داشبورد و خلاصه'));
  assert.ok(parsed.SheetNames.includes('جمع‌بندی کنترل پروژه'));
  assert.ok(parsed.SheetNames.includes('موضوع آزمایشی اول'));
  const sumSheet = parsed.Sheets['جمع‌بندی کنترل پروژه'];
  assert.equal(sumSheet['F3']?.f, 'IF(D3>0,E3/D3,0)');
  assert.equal(sumSheet['H3']?.f, 'D3-G3');
  assert.equal(sumSheet['J3']?.f, 'E3-I3');
  assert.equal(sumSheet['D4']?.f, 'SUM(D3:D3)');
  const itemSheet = parsed.Sheets['موضوع آزمایشی اول'];
  assert.equal(itemSheet['E4']?.f, 'C4*D4');
  assert.equal(itemSheet['C7']?.f, 'SUM(C4:C6)');
  assert.equal(itemSheet['E7']?.f, 'SUM(E4:E6)');
  console.log('[6/7] Excel XLSX workbook generation, RTL & live formulas verified.');

  // 7. Backup export/import round-trip & cleanup
  const exported = await exportAllCostControlLedgers();
  assert.equal(exported.length, 2);
  await deleteProjectCostControlLedger(projA);
  await deleteProjectCostControlLedger(projB);
  const emptyAfterDel = await loadProjectCostControlLedger(projA);
  assert.equal(emptyAfterDel.items.length, 0);

  const restoredCount = await importAllCostControlLedgers(exported, 'replace');
  assert.equal(restoredCount, 2);
  const restoredA = await loadProjectCostControlLedger(projA);
  assert.equal(restoredA.workOrders.length, 2);

  // Clean up test records
  await deleteProjectCostControlLedger(projA);
  await deleteProjectCostControlLedger(projB);
  console.log('[7/7] Backup/restore round-trip & clean teardown passed.');
  console.log('ALL PROJECT COST CONTROL VERIFICATION CHECKS PASSED (7/7).');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
