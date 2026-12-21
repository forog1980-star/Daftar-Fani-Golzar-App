import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  computeManagementInsights,
  computeProjectCostControlSummary,
  createEmptyCostControlLedger,
} from '../src/modules/project-cost-control/calculations';
import {
  deleteProjectCostControlLedger,
  deleteProjectRelation,
  exportAllCostControlLedgers,
  importAllCostControlLedgers,
  importAllProjectRelations,
  loadAllProjectRelations,
  loadProjectCostControlLedger,
  loadProjectRelations,
  resetCostControlStorageHandle,
  saveProjectCostControlLedger,
  saveProjectRelation,
} from '../src/modules/project-cost-control/storage';
import {
  buildCostControlExcelWorkbook,
  buildProjectControlExportPayload,
  REPORT_SCOPE_META,
} from '../src/modules/project-cost-control/exports';
import type {
  CostControlItem,
  CostControlWorkOrder,
  IntegratedFinancialBreakdown,
  ProjectRelation,
} from '../src/modules/project-cost-control/types';
import type { ActionItem, DocumentItem, LetterheadConfig, Project, ProjectStage } from '../src/types';

async function run() {
  console.log('Starting Integrated Project Control & Cost Control v2 verification (9 scenarios)...');

  const projA = 'test-proj-a';
  const projB = 'test-proj-b';
  const now = new Date().toISOString();
  const dummyLetterhead: LetterheadConfig = {
    organizationName: 'دفتر فنی گلزار شهدای تهران',
    unitName: 'کنترل پروژه',
    subtitle: 'تست خودکار',
    showDateAndNumber: true,
    showSignaturesFooter: true,
  };

  // [Scenario 1] Diverse units & 3 tracking modes (never sum heterogeneous units!)
  const itemVol: CostControlItem = {
    id: 'item-vol',
    projectId: projA,
    title: 'چاپ کتاب',
    analysisNote: '',
    initialQuantity: 500,
    initialTotalCost: 500_000,
    managementNote: '',
    freeField1Label: 'فیلد ۱',
    freeField2Label: 'فیلد ۲',
    archived: false,
    order: 0,
    unit: 'جلد',
    trackingMode: 'quantity',
    executionProgress: 60,
    status: 'در حال انجام',
    linkedStageIds: ['st-1', 'st-2'],
    createdAt: now,
    updatedAt: now,
  };
  const itemHr: CostControlItem = {
    ...itemVol,
    id: 'item-hr',
    title: 'کارشناسی فنی',
    unit: 'ساعت',
    initialQuantity: 40,
    initialTotalCost: 200_000,
    order: 1,
  };
  const itemLump: CostControlItem = {
    ...itemVol,
    id: 'item-lump',
    title: 'طراحی هویت بصری',
    unit: 'مقطوع',
    trackingMode: 'lump-sum',
    initialQuantity: null,
    initialTotalCost: 300_000,
    order: 2,
  };
  const itemMile: CostControlItem = {
    ...itemVol,
    id: 'item-mile',
    title: 'تحویل نهایی فاز',
    unit: 'مرحله',
    trackingMode: 'milestone',
    initialQuantity: null,
    initialTotalCost: 100_000,
    order: 3,
  };
  const sUnits = computeProjectCostControlSummary(
    projA,
    [itemVol, itemHr, itemLump, itemMile],
    [
      {
        id: 'wo-u1',
        projectId: projA,
        itemId: 'item-vol',
        letterNumber: 'U-1',
        orderDate: '2026-12-01',
        quantity: 200,
        unitCost: 1000,
        occasion: '',
        freeField1: '',
        freeField2: '',
        linkedStageId: 'st-1',
        linkedDocumentId: 'doc-1',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'wo-u2',
        projectId: projA,
        itemId: 'item-hr',
        letterNumber: 'U-2',
        orderDate: '2026-12-02',
        quantity: 10,
        unitCost: 5000,
        occasion: '',
        freeField1: '',
        freeField2: '',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'wo-u3',
        projectId: projA,
        itemId: 'item-lump',
        letterNumber: 'U-3',
        orderDate: '2026-12-03',
        quantity: 1,
        unitCost: 150_000,
        occasion: '',
        freeField1: '',
        freeField2: '',
        createdAt: now,
        updatedAt: now,
      },
    ]
  );
  assert.equal(sUnits.hasHeterogeneousUnits, true);
  assert.equal(sUnits.isSingleQuantityUnit, false);
  assert.equal(sUnits.unitSummaries.length, 2);
  assert.equal(sUnits.qtyConsumedPercent, null, 'Mixed units must NOT produce a single qty percent');
  assert.equal(sUnits.weightedAverageUnitCost, null, 'Mixed units must NOT average unit costs');
  assert.equal(sUnits.totalInitialCost, 1_100_000, 'Financial total must include ALL active modes');
  assert.equal(sUnits.totalConsumedCost, 400_000, 'Single counting across multi-stage linked topic');
  assert.equal(sUnits.totalRemainingCost, 700_000);
  // Lump-sum & milestone must NOT raise EMPTY_INITIAL_QTY warning
  assert.equal(
    sUnits.allWarnings.filter((w) => w.code === 'EMPTY_INITIAL_QTY').length,
    0,
    'Non-quantity tracking modes must not emit false EMPTY_INITIAL_QTY warnings'
  );
  console.log('[1/9] Diverse units (جلد/ساعت), 3 tracking modes & no mixed-unit sums passed.');

  // [Scenario 2] Exact reference calculation (45/55 qty, 50,000/50,000 cost, 50%) + Persian duplicate guard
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

  const item2: CostControlItem = {
    ...item1,
    id: 'item-2',
    title: 'موضوع با قیمت واحد متغیر',
    initialQuantity: 10,
    initialTotalCost: 100_000,
    order: 1,
  };
  const woDiff: CostControlWorkOrder = {
    ...wos1[0],
    id: 'wo-diff',
    itemId: 'item-2',
    letterNumber: '۱۴۰۵/۱۰۰',
    quantity: 5,
    unitCost: 15_000,
  };
  const s2 = computeProjectCostControlSummary(projA, [item1, item2], [...wos1, woDiff]);
  const m2 = s2.itemMetrics.find((m) => m.item.id === 'item-2')!;
  assert.equal(m2.remainingTotalCost, 25_000);
  assert.equal(s2.duplicateLetterNumbers.length, 1);
  assert.ok(Math.abs((s2.weightedAverageUnitCost ?? 0) - 200_000 / 110) < 0.001);
  console.log('[2/9] Exact reference calculation (45/55, 50,000/50,000) & duplicate guard passed.');

  // [Scenario 3] Financial link to stage & document with single counting
  const sLink = computeProjectCostControlSummary(projA, [itemVol], [
    {
      id: 'wo-lnk',
      projectId: projA,
      itemId: 'item-vol',
      letterNumber: 'L-100',
      orderDate: '2026-12-01',
      quantity: 100,
      unitCost: 1_000,
      occasion: 'پیوند مرحله و نامه',
      freeField1: '',
      freeField2: '',
      linkedStageId: 'st-1',
      linkedDocumentId: 'doc-1',
      linkedAmendmentId: 'am-1',
      createdAt: now,
      updatedAt: now,
    },
  ]);
  assert.equal(sLink.totalConsumedCost, 100_000, 'Work order linked to stage & doc counted exactly once');
  assert.equal(sLink.itemMetrics[0].workOrders[0].linkedStageId, 'st-1');
  assert.equal(sLink.itemMetrics[0].workOrders[0].linkedDocumentId, 'doc-1');
  console.log('[3/9] Work order links to stage/document/amendment with single counting passed.');

  // [Scenario 4] Bidirectional cross-project relation with zero double counting & self-relation block
  const rel: ProjectRelation = {
    id: 'rel-1',
    sourceProjectId: projA,
    targetProjectId: projB,
    type: 'مادر و زیرپروژه',
    description: 'زیرپروژه تکمیلی',
    registeredDate: '2026-12-10',
    status: 'فعال',
    createdAt: now,
    updatedAt: now,
  };
  await saveProjectRelation(rel);
  const relsFromA = await loadProjectRelations(projA);
  const relsFromB = await loadProjectRelations(projB);
  assert.equal(relsFromA.length, 1);
  assert.equal(relsFromB.length, 1);
  assert.equal(relsFromB[0].type, 'مادر و زیرپروژه');
  await assert.rejects(
    saveProjectRelation({ ...rel, id: 'rel-self', targetProjectId: projA }),
    'Self-relation must be rejected'
  );
  console.log('[4/9] Bidirectional cross-project relation & self-relation guard passed.');

  // [Scenario 5] Independent 70% stage vs 60% topic progress & Management Insights
  const finBreakdown: IntegratedFinancialBreakdown = {
    approvedCredit: 2_000_000,
    allocatedCredit: 1_500_000,
    estimatedTopicsCredit: sUnits.totalInitialCost,
    committedAmount: 1_200_000,
    workOrderActualCost: sUnits.totalConsumedCost,
    submittedStatementsAmount: 500_000,
    approvedStatementsAmount: 300_000,
    confirmedPaidAmount: 200_000,
    usableRemainingCredit: 1_200_000,
  };
  const stagesAverageProgress = 70;
  const volMetric = sUnits.itemMetrics.find((m) => m.item.id === 'item-vol')!;
  assert.equal(volMetric.executionProgress, 60);
  assert.notEqual(volMetric.executionProgress, stagesAverageProgress);
  const insights = computeManagementInsights({
    summary: sUnits,
    financial: finBreakdown,
    delayedStagesCount: 1,
    stagesAverageProgress,
    overdueActionsCount: 1,
    pendingDocsCount: 2,
  });
  const insightCats = new Set(insights.map((i) => i.category));
  assert.ok(insightCats.has('stage-delay'));
  assert.ok(insightCats.has('no-work-order')); // item-mile has 0 work orders & positive cost
  assert.ok(insightCats.has('action-overdue'));
  assert.ok(insightCats.has('correspondence-pending'));
  assert.ok(insightCats.has('divergence')); // 36.3% financial vs 70% stage = >20% gap!
  console.log('[5/9] Independent 70%/60% progress & real-data Management Insights passed.');

  // [Scenario 6] Warnings, un-clamped negatives, and unlimited scalability (18 items, 240 WOs)
  const itemZero: CostControlItem = {
    ...item1,
    id: 'item-zero',
    initialQuantity: 0,
    initialTotalCost: null,
    order: 2,
  };
  const itemOver: CostControlItem = {
    ...item1,
    id: 'item-over',
    initialQuantity: 10,
    initialTotalCost: 10_000,
    order: 3,
  };
  const sWarn = computeProjectCostControlSummary(projA, [itemZero, itemOver], [
    { ...wos1[0], id: 'wo-over', itemId: 'item-over', letterNumber: 'OV-1', quantity: 12, unitCost: 2_000 },
    { ...wos1[0], id: 'wo-neg', itemId: 'item-zero', letterNumber: 'NEG-1', quantity: -2, unitCost: -500 },
  ]);
  const codes = new Set(sWarn.allWarnings.map((w) => w.code));
  for (const c of [
    'DIVIDE_BY_ZERO_QTY',
    'EMPTY_INITIAL_COST',
    'NEGATIVE_WORK_ORDER_QTY',
    'NEGATIVE_WORK_ORDER_UNIT_COST',
    'QTY_EXCEEDED_INITIAL',
    'COST_EXCEEDED_INITIAL',
    'NEGATIVE_REMAINING_QTY',
    'NEGATIVE_REMAINING_COST',
    'QTY_OVER_100_PERCENT',
    'COST_OVER_100_PERCENT',
  ] as const) {
    assert.ok(codes.has(c), `Missing warning code: ${c}`);
  }
  const manyItems = Array.from({ length: 18 }, (_, i) => ({
    ...item1,
    id: `bulk-item-${i}`,
    title: `موضوع ${i + 1}`,
    order: i,
  }));
  const manyWos = Array.from({ length: 240 }, (_, i) => ({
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
  console.log('[6/9] All 10 warning codes, negative preservation & scalability (18/240) passed.');

  // [Scenario 7] IndexedDB persistence, stageControls, entityLinks, A/B isolation & backup round-trip
  const ledgerA = createEmptyCostControlLedger(projA);
  ledgerA.items = [itemVol, itemHr];
  ledgerA.workOrders = [
    { ...wos1[0], itemId: 'item-vol', linkedStageId: 'st-1', linkedDocumentId: 'doc-1' },
  ];
  ledgerA.stageControls = [
    { stageId: 'st-1', actualStartDate: '2026-11-20', executorName: 'تیم اجرایی الف', updatedAt: now },
  ];
  ledgerA.entityLinks = [
    {
      id: 'lnk-act-1',
      projectId: projA,
      entityType: 'action',
      entityId: 'act-1',
      stageIds: ['st-1'],
      itemIds: ['item-vol'],
      workOrderIds: ['wo-1'],
      updatedAt: now,
    },
  ];
  await saveProjectCostControlLedger(ledgerA);

  const ledgerB = createEmptyCostControlLedger(projB);
  ledgerB.items = [{ ...item1, id: 'item-b', projectId: projB, title: 'موضوع مستقل ب' }];
  await saveProjectCostControlLedger(ledgerB);

  resetCostControlStorageHandle();
  const reloadedA = await loadProjectCostControlLedger(projA);
  const reloadedB = await loadProjectCostControlLedger(projB);
  assert.equal(reloadedA.stageControls?.length, 1);
  assert.equal(reloadedA.entityLinks?.length, 1);
  assert.equal(reloadedA.entityLinks?.[0].entityId, 'act-1');
  assert.equal(reloadedB.items[0].title, 'موضوع مستقل ب');
  assert.equal(reloadedB.entityLinks?.length ?? 0, 0);

  const expLedgers = await exportAllCostControlLedgers();
  const expRelations = await loadAllProjectRelations();
  assert.equal(expLedgers.length, 2);
  assert.equal(expRelations.length, 1);

  await deleteProjectCostControlLedger(projA);
  await deleteProjectCostControlLedger(projB);
  await deleteProjectRelation(rel.id);
  assert.equal((await loadProjectCostControlLedger(projA)).items.length, 0);
  assert.equal((await loadAllProjectRelations()).length, 0);

  assert.equal(await importAllCostControlLedgers(expLedgers, 'replace'), 2);
  assert.equal(await importAllProjectRelations(expRelations, 'replace'), 1);
  const restA = await loadProjectCostControlLedger(projA);
  assert.equal(restA.stageControls?.[0].executorName, 'تیم اجرایی الف');
  assert.equal(restA.entityLinks?.[0].stageIds[0], 'st-1');
  assert.equal((await loadProjectRelations(projB)).length, 1);
  console.log('[7/9] Persistence across reopen, A/B isolation & full backup round-trip passed.');

  // [Scenario 8] All 9 report scopes produce valid payloads & Excel XLSX workbooks
  const testStages: ProjectStage[] = [
    { id: 'st-1', title: 'مرحله اول', status: 'در حال انجام', progressPercent: 70, delayDays: 3 },
  ];
  const testActions: ActionItem[] = [
    {
      id: 'act-1',
      projectId: projA,
      title: 'پیگیری چاپ',
      priority: 'فوری',
      status: 'در حال انجام',
      dueDate: '2026-11-01',
      createdAt: now,
      updatedAt: now,
    } as ActionItem,
  ];
  const testDocs: DocumentItem[] = [
    {
      id: 'doc-1',
      projectId: projA,
      category: 'نامه وارده',
      documentNumber: '1405/10',
      subject: 'نامه ابلاغ',
      senderOrReceiver: 'اداره کل',
      summary: '',
      date: '2026-12-01',
      status: 'نیازمند پیگیری',
      attachmentIds: [],
      createdAt: now,
      updatedAt: now,
      updatedByDevice: 'test',
    },
  ];
  const testProjects: Project[] = [
    { id: projA, code: 'PRJ-A', title: 'پروژه الف' } as Project,
    { id: projB, code: 'PRJ-B', title: 'پروژه ب' } as Project,
  ];
  const exportCtx = {
    financial: finBreakdown,
    stages: testStages,
    stageControls: reloadedA.stageControls,
    actions: testActions,
    documents: testDocs,
    relations: [rel],
    allProjects: testProjects,
    entityLinks: reloadedA.entityLinks,
  };

  assert.equal(REPORT_SCOPE_META.length, 9, 'Must define all 9 integrated report scopes');
  for (const meta of REPORT_SCOPE_META) {
    const payload = buildProjectControlExportPayload({
      project: { id: projA, code: 'PRJ-A', title: 'پروژه الف' },
      summary: s1,
      letterhead: dummyLetterhead,
      scope: meta.scope,
      context: exportCtx,
    });
    assert.ok(payload.title.length > 0 && payload.headers.length > 0 && payload.rows.length > 0);
    const wbScope = buildCostControlExcelWorkbook(
      { id: projA, code: 'PRJ-A', title: 'پروژه الف' },
      s1,
      meta.scope,
      null,
      exportCtx
    );
    const buf = XLSX.write(wbScope, { bookType: 'xlsx', type: 'buffer' }) as Buffer;
    assert.ok(buf.length > 1000, `Workbook for ${meta.scope} must be valid non-empty XLSX`);
  }
  // Exact live formulas check on full-project workbook (single-unit backwards compatibility)
  const wbFull = buildCostControlExcelWorkbook(
    { id: projA, code: 'PRJ-01', title: 'پروژه آزمایشی الف' },
    s1,
    'full-project'
  );
  const parsed = XLSX.read(XLSX.write(wbFull, { bookType: 'xlsx', type: 'buffer' }) as Buffer, {
    type: 'buffer',
    cellFormula: true,
  });
  const sumSheet = parsed.Sheets['جمع‌بندی کنترل پروژه'];
  assert.equal(sumSheet['F3']?.f, 'IF(D3>0,E3/D3,0)');
  assert.equal(sumSheet['H3']?.f, 'D3-G3');
  assert.equal(sumSheet['J3']?.f, 'E3-I3');
  assert.equal(sumSheet['D4']?.f, 'SUM(D3:D3)');
  const itemSheet = parsed.Sheets['موضوع آزمایشی اول'];
  assert.equal(itemSheet['E4']?.f, 'C4*D4');
  assert.equal(itemSheet['C7']?.f, 'SUM(C4:C6)');
  assert.equal(itemSheet['E7']?.f, 'SUM(E4:E6)');
  console.log('[8/9] All 9 report scopes (payload + XLSX) & live formula verification passed.');

  // [Scenario 9] Heterogeneous-unit XLSX protection + legacy v1 ledger normalization & cleanup
  const wbHet = buildCostControlExcelWorkbook(
    { id: projA, code: 'PRJ-H', title: 'پروژه ترکیبی' },
    sUnits,
    'full-project'
  );
  const parsedHet = XLSX.read(XLSX.write(wbHet, { bookType: 'xlsx', type: 'buffer' }) as Buffer, {
    type: 'buffer',
    cellFormula: true,
  });
  const hetSum = parsedHet.Sheets['جمع‌بندی کنترل پروژه'];
  assert.equal(hetSum['D7']?.v, 'ترکیبی', 'Heterogeneous units total row must NOT sum quantities');

  // Legacy v1 ledger import (without stageControls / entityLinks / unit / trackingMode)
  await importAllCostControlLedgers([
    {
      id: 'legacy-proj',
      projectId: 'legacy-proj',
      schemaVersion: 1,
      items: [
        {
          id: 'leg-item-1',
          projectId: 'legacy-proj',
          title: 'موضوع قدیمی v1',
          analysisNote: '',
          initialQuantity: 10,
          initialTotalCost: 10000,
          managementNote: '',
          freeField1Label: 'ستون ۱',
          freeField2Label: 'ستون ۲',
          archived: false,
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      workOrders: [],
      updatedAt: now,
    },
  ]);
  const loadedLegacy = await loadProjectCostControlLedger('legacy-proj');
  assert.equal(loadedLegacy.schemaVersion, 2);
  assert.deepEqual(loadedLegacy.stageControls, []);
  assert.deepEqual(loadedLegacy.entityLinks, []);

  // Clean teardown
  await deleteProjectCostControlLedger(projA);
  await deleteProjectCostControlLedger(projB);
  await deleteProjectCostControlLedger('legacy-proj');
  await deleteProjectRelation(rel.id);
  console.log('[9/9] Heterogeneous-unit XLSX guard, v1->v2 migration & cleanup passed.');
  console.log('ALL INTEGRATED PROJECT CONTROL VERIFICATION CHECKS PASSED (9/9).');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
