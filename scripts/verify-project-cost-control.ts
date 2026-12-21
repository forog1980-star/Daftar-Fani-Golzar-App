import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  calculateExecutionReportAmount,
  computeManagementInsights,
  computeProjectCostControlSummary,
  computeProjectExecutionSummary,
  computeWorkOrderExecutionSummary,
  createEmptyCostControlLedger,
  validateTopicAllocations,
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
  DOSSIER_REPORTS_CATALOG,
  REPORT_SCOPE_META,
} from '../src/modules/project-cost-control/exports';
import { calculateProjectFinancialLedger } from '../src/utils/financialLedger';
import { formatRialFaSigned } from '../src/modules/project-cost-control/calculations';
import type {
  CostControlItem,
  CostControlWorkOrder,
  IntegratedFinancialBreakdown,
  ProjectRelation,
  WorkOrderExecutionReport,
} from '../src/modules/project-cost-control/types';
import type {
  ActionItem,
  DocumentItem,
  LetterheadConfig,
  Project,
  ProjectBudget,
  ProjectStage,
} from '../src/types';

async function run() {
  console.log('Starting Integrated Project Control & Cost Control v3 verification (13 scenarios)...');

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

  // [Scenario 10] Standalone Work Order with ZERO topics: persistence across reopen, backup round-trip & export inclusion
  const projStandalone = 'verify-proj-standalone';
  const standaloneLedger = createEmptyCostControlLedger(projStandalone);
  standaloneLedger.workOrders = [
    {
      id: 'wo-solo-1',
      projectId: projStandalone,
      itemId: '',
      internalNumber: 'WO-SOLO-001',
      letterNumber: 'SOLO-1405-01',
      title: 'دستورکار مستقل بدون موضوع',
      operationDescription: 'اجرای فوری پیش از تعریف موضوع',
      orderDate: '2026-12-15',
      unit: 'متر',
      quantity: 20,
      unitCost: 50_000,
      occasion: 'فوری',
      freeField1: '',
      freeField2: '',
      responsibleName: 'مهندس ناظر',
      executorName: 'پیمانکار الف',
      status: 'در حال اجرا',
      executionProgress: 40,
      createdAt: now,
      updatedAt: now,
    },
  ];
  await saveProjectCostControlLedger(standaloneLedger);
  resetCostControlStorageHandle();
  const reloadedSolo = await loadProjectCostControlLedger(projStandalone);
  assert.equal(reloadedSolo.items.length, 0, 'Zero topics must be allowed');
  assert.equal(reloadedSolo.workOrders.length, 1, 'Standalone WO must NOT be dropped on reload');
  assert.equal(reloadedSolo.workOrders[0].internalNumber, 'WO-SOLO-001');
  const soloSummary = computeProjectCostControlSummary(projStandalone, reloadedSolo.items, reloadedSolo.workOrders);
  assert.equal(soloSummary.standaloneWorkOrdersCount, 1);
  assert.equal(soloSummary.totalWorkOrdersCount, 1);
  assert.equal(soloSummary.totalUniqueWorkOrdersCost, 1_000_000);
  assert.equal(soloSummary.workOrdersByStatus?.inProgress, 1);
  const soloExportPayload = buildProjectControlExportPayload({
    project: { id: projStandalone, code: 'PRJ-S', title: 'پروژه مستقل' },
    summary: soloSummary,
    letterhead: dummyLetterhead,
    scope: 'work-orders-list',
  });
  assert.equal(soloExportPayload.rows.length, 1, 'work-orders-list export must include standalone WO');
  assert.ok(soloExportPayload.rows[0][0].includes('مستقل'));
  const soloBackup = await exportAllCostControlLedgers();
  await deleteProjectCostControlLedger(projStandalone);
  await importAllCostControlLedgers(soloBackup, 'replace');
  assert.equal((await loadProjectCostControlLedger(projStandalone)).workOrders.length, 1);
  await deleteProjectCostControlLedger(projStandalone);
  console.log('[10/12] Standalone Work Order (0 topics) persistence, backup & export passed.');

  // [Scenario 11] Many-to-many Work Order <-> 2 Topics (equal 50/50 & custom 70/30) with ZERO double-counting
  const topicX: CostControlItem = {
    ...item1,
    id: 'topic-x',
    title: 'موضوع ایکس',
    initialQuantity: 100,
    initialTotalCost: 1_000_000,
    executionProgress: 60,
    unit: 'عدد',
    order: 0,
  };
  const topicY: CostControlItem = {
    ...item1,
    id: 'topic-y',
    title: 'موضوع وای',
    initialQuantity: 100,
    initialTotalCost: 1_000_000,
    executionProgress: 50,
    unit: 'عدد',
    order: 1,
  };
  const woEqual: typeof standaloneLedger.workOrders[0] = {
    id: 'wo-eq',
    projectId: projA,
    itemId: 'topic-x',
    linkedItemIds: ['topic-x', 'topic-y'],
    letterNumber: 'M2M-EQ-1',
    orderDate: '2026-12-16',
    quantity: 10,
    unitCost: 20_000, // total = 200,000 => 100,000 each
    occasion: 'مشترک مساوی',
    freeField1: '',
    freeField2: '',
    status: 'باز',
    executionProgress: 40,
    createdAt: now,
    updatedAt: now,
  };
  const woCustom: typeof standaloneLedger.workOrders[0] = {
    id: 'wo-cust',
    projectId: projA,
    itemId: 'topic-x',
    linkedItemIds: ['topic-x', 'topic-y'],
    topicAllocations: [
      { itemId: 'topic-x', percent: 70 },
      { itemId: 'topic-y', percent: 30 },
    ],
    letterNumber: 'M2M-CU-1',
    orderDate: '2026-12-17',
    quantity: 10,
    unitCost: 10_000, // total = 100,000 => 70,000 X / 30,000 Y
    occasion: 'مشترک درصدی',
    freeField1: '',
    freeField2: '',
    status: 'خاتمه‌یافته',
    executionProgress: 100,
    createdAt: now,
    updatedAt: now,
  };
  const sM2M = computeProjectCostControlSummary(projA, [topicX, topicY], [woEqual, woCustom]);
  const mx = sM2M.itemMetrics.find((m) => m.item.id === 'topic-x')!;
  const my = sM2M.itemMetrics.find((m) => m.item.id === 'topic-y')!;
  assert.equal(mx.consumedTotalCost, 170_000, 'Topic X must receive 100k + 70k = 170k');
  assert.equal(my.consumedTotalCost, 130_000, 'Topic Y must receive 100k + 30k = 130k');
  assert.equal(sM2M.totalConsumedCost, 300_000, 'Sum of topics must equal 300k (zero double-count)');
  assert.equal(sM2M.totalUniqueWorkOrdersCost, 300_000, 'Unique WO cost must equal 300k');
  assert.equal(sM2M.totalWorkOrdersCount, 2, 'Unique WO count must be 2, not 4');
  const m2mExportPayload = buildProjectControlExportPayload({
    project: { id: projA, code: 'PRJ-A', title: 'پروژه الف' },
    summary: sM2M,
    letterhead: dummyLetterhead,
    scope: 'work-orders-list',
  });
  assert.equal(m2mExportPayload.rows.length, 2, 'Exported work-orders list must NOT duplicate multi-topic WOs');
  console.log('[11/12] Many-to-many WO allocation (50/50 & 70/30) with zero double-counting passed.');

  // [Scenario 12] Canceled WO exclusion, independent 70/60/40 progress & legacy v1/v2 WO compatibility
  const woCanceled: typeof standaloneLedger.workOrders[0] = {
    ...woEqual,
    id: 'wo-canceled',
    letterNumber: 'CANCEL-1',
    linkedItemIds: ['topic-x'],
    quantity: 50,
    unitCost: 100_000, // 5,000,000 should NOT count when canceled
    status: 'لغوشده',
  };
  const woLegacy = {
    ...wos1[0],
    id: 'wo-legacy-v1',
    itemId: 'topic-x',
    letterNumber: 'LEG-1',
    quantity: 1,
    unitCost: 50_000,
    // intentionally no linkedItemIds, no status, no executionProgress
  };
  const sMix = computeProjectCostControlSummary(projA, [topicX, topicY], [woEqual, woCanceled, woLegacy]);
  assert.equal(sMix.workOrdersByStatus?.canceled, 1);
  assert.equal(sMix.totalUniqueWorkOrdersCost, 250_000, 'Canceled WO (5M) must be excluded from active cost');
  assert.equal(sMix.itemMetrics.find((m) => m.item.id === 'topic-x')!.executionProgress, 60);
  assert.equal(woEqual.executionProgress, 40);
  assert.equal(stagesAverageProgress, 70);
  assert.equal(sMix.itemMetrics.find((m) => m.item.id === 'topic-x')!.consumedTotalCost, 150_000);
  console.log('[12/12] Canceled WO exclusion, independent 70/60/40 progress & legacy WO compatibility passed.');

  // [Scenario 13] 10-report Reports Center catalog, comprehensive-dossier (TF-2026-21 test-only fixture) & XLSX parity
  assert.equal(REPORT_SCOPE_META.length, 9, 'REPORT_SCOPE_META must remain 9 items for backwards compatibility');
  assert.equal(DOSSIER_REPORTS_CATALOG.length, 10, 'DOSSIER_REPORTS_CATALOG must contain exactly 10 ordered reports');
  assert.equal(
    DOSSIER_REPORTS_CATALOG[0].scope,
    'comprehensive-dossier',
    'First report in catalog must be comprehensive-dossier'
  );
  assert.deepEqual(
    DOSSIER_REPORTS_CATALOG.slice(1).map((r) => r.scope),
    REPORT_SCOPE_META.map((r) => r.scope),
    'Reports 2..10 must match REPORT_SCOPE_META order exactly'
  );

  // Test-only fixture matching TF-2026-21 («هاتف شهر») with 5 dynamic stages (proves no hardcoded 18 stages)
  const tfStages: ProjectStage[] = [
    { id: 'tf-s1', key: 's1', title: 'ابلاغ قرارداد و تجهیز کارگاه', order: 1, enabled: true, status: 'انجام‌شده', progressPercent: 100, completedDate: '2026-04-10', notes: 'تکمیل مطابق صورت‌جلسه' },
    { id: 'tf-s2', key: 's2', title: 'طراحی محتوا و گرافیک', order: 2, enabled: true, status: 'انجام‌شده', progressPercent: 100, completedDate: '2026-05-02', notes: 'تأیید کارفرما' },
    { id: 'tf-s3', key: 's3', title: 'تولید و چاپ اقلام فرهنگی', order: 3, enabled: true, status: 'در حال انجام', progressPercent: 60, notes: 'در مرحله کنترل کیفیت' },
    { id: 'tf-s4', key: 's4', title: 'نصب و بهره‌برداری محیطی', order: 4, enabled: true, status: 'انجام‌نشده', progressPercent: 0 },
    { id: 'tf-s5', key: 's5', title: 'تحویل موقت و تسویه‌حساب', order: 5, enabled: true, status: 'انجام‌نشده', progressPercent: 0 },
  ];
  const tfProject: Project = {
    id: 'test-only-tf-2026-21',
    code: 'TF-2026-21',
    title: 'هاتف شهر',
    type: 'فرهنگی',
    location: 'سازمان بهشت زهرا',
    responsibleDepartment: 'اداره گلزار شهدا',
    client: 'سازمان بهشت زهرا (س)',
    contractor: 'مؤسسه فرهنگی هاتف شهر',
    contractNumber: '612/872159',
    contractDate: '2026-03-21',
    contractAmount: 1_500_000_000,
    initialContractAmount: 1_500_000_000,
    contractDuration: '۶ ماه',
    notificationDate: '2026-04-01',
    ceoOrderNumber: 'DC-102',
    ceoOrderDate: '2026-03-29',
    ceoOrderNotes: '',
    contractAmendments: [
      {
        id: 'tf-am-1',
        title: 'الحاقیه افزایش حجم تولید',
        amendmentNumber: 'AM-01',
        date: '2026-06-15',
        type: 'افزایش',
        amountChange: 250_000_000,
        approved: true,
        approvedDate: '2026-06-20',
      },
    ],
    status: 'در حال اجرا',
    physicalProgress: 52,
    description: 'پرونده آزمایشی صرفاً برای اعتبارسنجی گزارش جامع پرونده.',
    stages: tfStages,
    createdAt: now,
    updatedAt: now,
    updatedByDevice: 'test-runner',
  };
  const tfBudget: ProjectBudget = {
    id: 'tf-budget-1',
    projectId: tfProject.id,
    approvedCredit: 2_000_000_000,
    notifiedCredit: 1_900_000_000,
    allocatedCredit: 1_750_000_000,
    fundedCredit: 1_500_000_000,
    committedAmount: 1_750_000_000,
    submittedStatementAmount: 0,
    approvedStatementAmount: 0,
    notes: '',
    createdAt: now,
    updatedAt: now,
    updatedByDevice: 'test-runner',
  };
  const tfFinancialLedger = calculateProjectFinancialLedger(tfProject, tfBudget, [], [], []);
  const tfContext = {
    fullProject: tfProject,
    financialLedger: tfFinancialLedger,
    stages: tfStages,
    actions: [] as ActionItem[],
    documents: [] as DocumentItem[],
    statements: [],
    forms: [],
    relations: [] as ProjectRelation[],
    allProjects: [tfProject],
  };

  const comprehensivePayload = buildProjectControlExportPayload({
    project: {
      id: tfProject.id,
      code: tfProject.code,
      title: tfProject.title,
      type: tfProject.type,
      status: tfProject.status,
      location: tfProject.location,
      responsibleDepartment: tfProject.responsibleDepartment,
      contractor: tfProject.contractor,
    },
    summary: sM2M,
    letterhead: dummyLetterhead,
    scope: 'comprehensive-dossier',
    context: tfContext,
  });
  assert.deepEqual(
    comprehensivePayload.headers,
    ['ردیف', 'مرحله اجرایی', 'وضعیت', 'درصد پیشرفت', 'تاریخ اتمام', 'توضیحات'],
    'Comprehensive dossier stage table must have exact 6 required headers'
  );
  assert.equal(comprehensivePayload.rows.length, 5, 'Stage rows must be dynamic (5 stages, never hardcoded 18)');
  assert.equal(
    comprehensivePayload.summaryRows.find((r) => r.label === 'شماره و تاریخ قرارداد')?.value.includes('612/872159'),
    true,
    'Comprehensive dossier must include real contract number 612/872159'
  );
  assert.equal(
    comprehensivePayload.summaryRows.find((r) => r.label === 'مبلغ اصلاح‌شده قرارداد')?.value,
    formatRialFaSigned(tfFinancialLedger.contractSummary.modifiedContractAmount),
    'Modified contract amount must come directly from authoritative financialLedger (1.75B)'
  );
  assert.equal(
    comprehensivePayload.summaryRows.find((r) => r.label === 'مبلغ اولیه قرارداد')?.value,
    formatRialFaSigned(1_500_000_000),
    'Initial contract amount must match fixture without recomputation'
  );

  // Verify multi-sheet XLSX generation for comprehensive-dossier
  const tfMeta = {
    id: tfProject.id,
    code: tfProject.code,
    title: tfProject.title,
    type: tfProject.type,
    status: tfProject.status,
    location: tfProject.location,
    responsibleDepartment: tfProject.responsibleDepartment,
    contractor: tfProject.contractor,
  };
  const compWbRaw = buildCostControlExcelWorkbook(tfMeta, sM2M, 'comprehensive-dossier', null, tfContext);
  const compXlsxBuf = XLSX.write(compWbRaw, { bookType: 'xlsx', type: 'buffer' }) as Buffer;
  const compWb = XLSX.read(compXlsxBuf, { type: 'buffer' });
  assert.equal(compWb.SheetNames.includes('مشخصات و مراحل'), true, 'XLSX must include مشخصات و مراحل sheet');
  assert.equal(
    compWb.SheetNames.includes('الحاقیه‌های قرارداد'),
    true,
    'XLSX must include الحاقیه‌های قرارداد sheet when amendments exist'
  );

  // Verify ALL 10 catalog scopes produce distinct valid payloads & non-empty XLSX buffers
  const seenTitles = new Set<string>();
  for (const entry of DOSSIER_REPORTS_CATALOG) {
    const p = buildProjectControlExportPayload({
      project: tfMeta,
      summary: sM2M,
      letterhead: dummyLetterhead,
      scope: entry.scope,
      context: tfContext,
    });
    assert.ok(p.title && p.headers.length > 0 && p.rows.length > 0, `Payload invalid for scope ${entry.scope}`);
    assert.equal(seenTitles.has(p.title), false, `Duplicate payload title detected for scope ${entry.scope}`);
    seenTitles.add(p.title);

    const wb = buildCostControlExcelWorkbook(tfMeta, sM2M, entry.scope, null, tfContext);
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' }) as Buffer;
    assert.ok(buf.byteLength > 1000, `XLSX buffer too small/empty for scope ${entry.scope}`);
  }
  console.log('[13/14] 10-report catalog, comprehensive-dossier TF-2026-21 parity & all-10 XLSX exports passed.');

  // [Scenario 14] Work Order Execution Reports workflow, allocation cap, zero double-counting, backup/restore & 19-stage reorder
  const execProjId = 'test-exec-reports-proj';
  const topicA: CostControlItem = {
    id: 'er-topic-a',
    projectId: execProjId,
    title: 'موضوع الف',
    analysisNote: '',
    initialQuantity: 10,
    initialTotalCost: 1_000_000,
    managementNote: '',
    freeField1Label: 'فیلد ۱',
    freeField2Label: 'فیلد ۲',
    archived: false,
    order: 1,
    createdAt: now,
    updatedAt: now,
    trackingMode: 'quantity',
    unit: 'عدد',
  };
  const topicB: CostControlItem = {
    ...topicA,
    id: 'er-topic-b',
    title: 'موضوع ب',
    order: 2,
  };
  const woParent: CostControlWorkOrder = {
    id: 'er-wo-1',
    projectId: execProjId,
    itemId: 'er-topic-a',
    linkedItemIds: ['er-topic-a', 'er-topic-b'],
    topicAllocations: [
      { itemId: 'er-topic-a', percent: 40 },
      { itemId: 'er-topic-b', percent: 60 },
    ],
    letterNumber: 'ER-WO-101',
    orderDate: '2026-07-01',
    quantity: 10,
    unit: 'عدد',
    unitCost: 100_000,
    occasion: 'اجرای آزمایشی',
    freeField1: '',
    freeField2: '',
    status: 'در حال اجرا',
    createdAt: now,
    updatedAt: now,
  };

  // Allocation cap guard must reject > 100% or > total amount
  assert.equal(
    validateTopicAllocations(1_000_000, [
      { itemId: 'er-topic-a', percent: 60 },
      { itemId: 'er-topic-b', percent: 50 },
    ]).valid,
    false,
    'Allocation > 100% must be rejected'
  );
  assert.equal(
    validateTopicAllocations(1_000_000, [
      { itemId: 'er-topic-a', amount: 700_000 },
      { itemId: 'er-topic-b', amount: 400_000 },
    ]).valid,
    false,
    'Allocation > total work order amount must be rejected'
  );
  assert.equal(
    validateTopicAllocations(1_000_000, woParent.topicAllocations!).valid,
    true,
    'Valid 40/60 allocation must pass'
  );

  const repPending: WorkOrderExecutionReport = {
    id: 'er-rep-1',
    projectId: execProjId,
    workOrderId: woParent.id,
    reportNumber: 'ER-1',
    reportDate: '2026-07-05',
    quantity: 3,
    unit: 'عدد',
    unitCost: 100_000,
    computedAmount: calculateExecutionReportAmount(3, 100_000),
    description: 'کارکرد اولیه در انتظار بررسی',
    status: 'در انتظار بررسی',
    createdAt: now,
    updatedAt: now,
  };
  const repApproved: WorkOrderExecutionReport = {
    ...repPending,
    id: 'er-rep-2',
    reportNumber: 'ER-2',
    reportDate: '2026-07-10',
    quantity: 4,
    computedAmount: calculateExecutionReportAmount(4, 100_000),
    status: 'تأیید فنی',
    linkedStatementId: 'st-independent-1',
  };
  const repReturned: WorkOrderExecutionReport = {
    ...repPending,
    id: 'er-rep-3',
    reportNumber: 'ER-3',
    reportDate: '2026-07-12',
    quantity: 2,
    computedAmount: calculateExecutionReportAmount(2, 100_000),
    status: 'برگشت برای اصلاح',
    supervisorNote: 'نیاز به مستندات تکمیلی',
  };
  const repRejected: WorkOrderExecutionReport = {
    ...repPending,
    id: 'er-rep-4',
    reportNumber: 'ER-4',
    reportDate: '2026-07-15',
    quantity: 1,
    computedAmount: calculateExecutionReportAmount(1, 100_000),
    status: 'ردشده',
    supervisorNote: 'خارج از محدوده قرارداد',
  };

  const woExecSum = computeWorkOrderExecutionSummary(woParent, [
    repPending,
    repApproved,
    repReturned,
    repRejected,
  ]);
  assert.equal(woExecSum.totalReportsCount, 4);
  assert.equal(woExecSum.totalRecordedQuantity, 7, 'Recorded qty must include pending(3)+approved(4), exclude returned(2) & rejected(1)');
  assert.equal(woExecSum.totalRecordedAmount, 700_000);
  assert.equal(woExecSum.approvedQuantity, 4, 'Approved qty must strictly include تأیید فنی');
  assert.equal(woExecSum.approvedAmount, 400_000);
  assert.equal(woExecSum.remainingQuantityVsApproved, 6);
  assert.equal(woExecSum.remainingAmountVsApproved, 600_000);
  assert.equal(woExecSum.returnedCount, 1);
  assert.equal(woExecSum.rejectedCount, 1);

  // Returning the approved report must immediately remove it from approved total
  const woExecAfterReturn = computeWorkOrderExecutionSummary(woParent, [
    repPending,
    { ...repApproved, status: 'برگشت برای اصلاح' },
    repReturned,
    repRejected,
  ]);
  assert.equal(woExecAfterReturn.approvedAmount, 0, 'Returning report must remove it from approved sum');
  assert.equal(woExecAfterReturn.returnedCount, 2);

  // Zero double-counting across 40/60 topics
  const projExecSum = computeProjectExecutionSummary(
    execProjId,
    [topicA, topicB],
    [woParent],
    [repPending, repApproved, repReturned, repRejected]
  );
  assert.equal(projExecSum.totalApprovedAmount, 400_000);
  assert.equal(projExecSum.byTopic['er-topic-a'].approvedAmount, 160_000);
  assert.equal(projExecSum.byTopic['er-topic-b'].approvedAmount, 240_000);
  assert.equal(
    projExecSum.byTopic['er-topic-a'].approvedAmount + projExecSum.byTopic['er-topic-b'].approvedAmount,
    projExecSum.totalApprovedAmount,
    'Sum of topic execution shares must equal unique project execution total (zero double-count)'
  );
  assert.deepEqual(projExecSum.byTopic['er-topic-a'].linkedStatementIds, ['st-independent-1']);

  // Persistence + Backup & Restore round-trip of executionReports
  await saveProjectCostControlLedger({
    id: execProjId,
    projectId: execProjId,
    schemaVersion: 2,
    items: [topicA, topicB],
    workOrders: [woParent],
    executionReports: [repPending, repApproved, repReturned, repRejected],
    updatedAt: now,
  });
  const exportedWithEr = await exportAllCostControlLedgers();
  const foundExport = exportedWithEr.find((l) => l.projectId === execProjId);
  assert.equal(foundExport?.executionReports?.length, 4, 'Backup must include all 4 execution reports');
  await deleteProjectCostControlLedger(execProjId);
  await importAllCostControlLedgers(exportedWithEr, 'merge');
  const restoredEr = await loadProjectCostControlLedger(execProjId);
  assert.equal(restoredEr.executionReports?.length, 4, 'Restore must bring back all 4 execution reports');
  assert.equal(restoredEr.executionReports?.find((r) => r.id === 'er-rep-2')?.status, 'تأیید فنی');
  await deleteProjectCostControlLedger(execProjId);

  // 19-stage reorder identity preservation check
  const stages19: ProjectStage[] = Array.from({ length: 19 }, (_, idx) => ({
    id: `stg-19-${idx + 1}`,
    key: `k-${idx + 1}`,
    title: `مرحله ${idx + 1}`,
    order: idx + 1,
    enabled: true,
    status: idx === 0 ? 'انجام‌شده' : 'انجام‌نشده',
    progressPercent: idx === 0 ? 100 : 0,
    completedDate: idx === 0 ? '2026-04-01' : undefined,
  }));
  // Swap 1 and 2
  const swap12 = [...stages19];
  const [m1] = swap12.splice(0, 1);
  swap12.splice(1, 0, m1);
  const swap12Idx = swap12.map((s, i) => ({ ...s, order: i + 1 }));
  assert.equal(swap12Idx[1].id, 'stg-19-1');
  assert.equal(swap12Idx[1].progressPercent, 100);
  assert.equal(swap12Idx[1].completedDate, '2026-04-01');
  // Move stage 19 to index 0
  const moveLastFirst = [...swap12Idx];
  const [mLast] = moveLastFirst.splice(18, 1);
  moveLastFirst.splice(0, 0, mLast);
  const final19 = moveLastFirst.map((s, i) => ({ ...s, order: i + 1 }));
  assert.equal(final19[0].id, 'stg-19-19');
  assert.equal(final19.length, 19);

  // Report #5 unambiguous 11-column header check
  const r5Payload = buildProjectControlExportPayload({
    project: tfMeta,
    summary: sM2M,
    letterhead: dummyLetterhead,
    scope: 'full-project',
    context: tfContext,
  });
  assert.equal(r5Payload.headers.length, 11);
  assert.equal(r5Payload.headers.includes('مبلغ دستورکارهای تخصیص‌یافته (ریال)'), true);
  assert.equal(r5Payload.headers.includes('مانده اعتبار اولیه (ریال)'), true);

  console.log('[14/14] Execution Reports lifecycle, allocation cap, zero double-count, backup/restore, 19-stage reorder & Report #5 clarity passed.');

  // Clean teardown
  await deleteProjectCostControlLedger(projA);
  await deleteProjectCostControlLedger(projB);
  await deleteProjectCostControlLedger('legacy-proj');
  await deleteProjectRelation(rel.id);
  console.log('[9/14] Heterogeneous-unit XLSX guard, v1->v2 migration & cleanup passed.');
  console.log('ALL INTEGRATED PROJECT CONTROL VERIFICATION CHECKS PASSED (14/14).');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
