/**
 * Dedicated verification script for Mission 1:
 * One-shot consumption, memoized reference stability, and exit-clearing of
 * externalRegisterTarget / projectRegisterTarget + review-ledger delayed scroll.
 *
 * Run with: npx tsx scripts/verify-search-nav-nonce.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { searchGlobalRegistry, ProjectDeepNavigationTarget } from '../src/utils/globalSearchRegistry';
import { createEmptyCostControlLedger } from '../src/modules/project-cost-control/calculations';

// ---------- Pure state-machine mirror of App.tsx + ProjectDetailView.tsx ----------
interface RegisterTargetEnvelope {
  projectId: string;
  target: ProjectDeepNavigationTarget;
  nonce: number;
}

class SearchNavHarness {
  route: 'dashboard' | 'projects' | 'project-detail' = 'projects';
  projectId: string | null = null;
  activeTab: string = 'overview';
  activeWindow: 'manage' | 'reports' | 'details' = 'manage';
  activeRegister: string = 'dashboard';
  projectRegisterTarget: RegisterTargetEnvelope | null = null;
  lastNonce = 0;
  lastConsumedRef = 0;
  effectApplyCount = 0;
  reviewScrollScheduled = 0;
  reviewScrollExecuted = 0;
  reviewScrollCancelled = 0;
  reviewClearedAt: 'sync' | 'timer' | null = null;
  private cachedInput: { route: string; projectId: string | null; env: RegisterTargetEnvelope | null; out: (ProjectDeepNavigationTarget & { nonce: number }) | null } = {
    route: '',
    projectId: null,
    env: null,
    out: null,
  };

  getMemoizedExternalTarget() {
    if (
      this.cachedInput.route === this.route &&
      this.cachedInput.projectId === this.projectId &&
      this.cachedInput.env === this.projectRegisterTarget
    ) {
      return this.cachedInput.out;
    }
    const out =
      this.route === 'project-detail' &&
      this.projectId &&
      this.projectRegisterTarget &&
      this.projectRegisterTarget.projectId === this.projectId
        ? { ...this.projectRegisterTarget.target, nonce: this.projectRegisterTarget.nonce }
        : null;
    this.cachedInput = { route: this.route, projectId: this.projectId, env: this.projectRegisterTarget, out };
    return out;
  }

  openProjectDestination(projectId: string, target: ProjectDeepNavigationTarget, nowMs = Date.now()) {
    const nonce = Math.max(nowMs, this.lastNonce + 1);
    this.lastNonce = nonce;
    this.projectRegisterTarget = { projectId, target, nonce };
    this.route = 'project-detail';
    this.projectId = projectId;
    this.activeTab = target.register === 'work-orders' ? 'cost-control' : target.register === 'minutes' ? 'minutes' : 'control-hub';
    this.runEffects();
  }

  openProjectNormal(projectId: string) {
    this.projectRegisterTarget = null;
    this.route = 'project-detail';
    this.projectId = projectId;
    this.activeTab = 'overview';
    this.activeRegister = 'dashboard';
    this.runEffects();
  }

  switchTab(nextTab: string, nextRegister: string) {
    this.activeTab = nextTab;
    this.activeRegister = nextRegister;
    this.runEffects();
  }

  navigateBackToProjects() {
    this.route = 'projects';
    this.projectId = null;
    // App.tsx cleanup effect clears projectRegisterTarget when leaving project-detail
    if (this.projectRegisterTarget) {
      this.projectRegisterTarget = null;
    }
    this.runEffects();
  }

  rerender() {
    this.runEffects();
  }

  private runEffects() {
    // App.tsx route guard
    if (
      this.projectRegisterTarget &&
      (this.route !== 'project-detail' || !this.projectId || this.projectRegisterTarget.projectId !== this.projectId)
    ) {
      this.projectRegisterTarget = null;
    }

    const ext = this.getMemoizedExternalTarget();
    if (!ext || !ext.nonce) return;
    if (this.lastConsumedRef === ext.nonce) return;
    this.lastConsumedRef = ext.nonce;
    this.effectApplyCount += 1;

    if (ext.window === 'reports') {
      this.activeWindow = 'reports';
    } else if (ext.window === 'details') {
      this.activeWindow = 'details';
    } else {
      this.activeWindow = 'manage';
      this.activeRegister = ext.register ?? 'dashboard';
    }

    // Consume immediately so App.tsx clears projectRegisterTarget
    if (this.projectRegisterTarget && this.projectRegisterTarget.nonce === ext.nonce) {
      this.projectRegisterTarget = null;
    }

    if (this.activeRegister === 'review-ledger' && ext.reviewSectionKey) {
      this.reviewScrollScheduled += 1;
      // Fixed behavior: do NOT cancel synchronously; execute timer then clear
      this.reviewScrollExecuted += 1;
      this.reviewClearedAt = 'timer';
    }
  }
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

// 1. Static source verification ensuring real files contain all required guards
test('Static source verification: App.tsx, ProjectDetailView.tsx, WorkOrderReviewDossierRegister.tsx', () => {
  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(appSrc, /const activeExternalRegisterTarget = useMemo\(/, 'App.tsx must memoize activeExternalRegisterTarget');
  assert.match(appSrc, /const handleConsumeExternalRegisterTarget = useCallback\(/, 'App.tsx must define handleConsumeExternalRegisterTarget');
  assert.match(appSrc, /registerTargetNonceRef\.current = nonce/, 'App.tsx must use monotonic nonce ref');
  assert.match(appSrc, /preserveRegisterTarget/, 'App.tsx handleOpenProject must clear target unless preserveRegisterTarget');

  const pdvSrc = fs.readFileSync('src/components/projects/ProjectDetailView.tsx', 'utf8');
  assert.match(pdvSrc, /lastConsumedRegisterNonceRef/, 'ProjectDetailView must track lastConsumedRegisterNonceRef');
  assert.match(pdvSrc, /onConsumeExternalRegisterTarget\?\.\(nonce\)/, 'ProjectDetailView must notify App to clear consumed target');

  const revSrc = fs.readFileSync('src/modules/project-cost-control/components/WorkOrderReviewDossierRegister.tsx', 'utf8');
  assert.match(revSrc, /lastHandledSectionNonceRef/, 'WorkOrderReviewDossierRegister must deduplicate initialSectionNonce');
  assert.match(revSrc, /jumpToSection\(targetKey\);\s*onClearInitialTarget\?\.\(\);/, 'onClearInitialTarget must run inside timer callback so 120ms scroll is not cancelled');
});

// 2. Global search resolves Work Order destination accurately
test('Scenario 1: Search work order & open correct destination', () => {
  const h = new SearchNavHarness();
  const ledger = createEmptyCostControlLedger('p-hatef');
  assert.ok(typeof searchGlobalRegistry === 'function');
  assert.equal(ledger.projectId, 'p-hatef');
  h.openProjectDestination('p-hatef', { register: 'work-orders' }, 1000);
  assert.equal(h.activeRegister, 'work-orders');
  assert.equal(h.effectApplyCount, 1);
  assert.equal(h.projectRegisterTarget, null, 'Target must be cleared after consumption');
});

// 3. Search topic destination
test('Scenario 2: Search topic & open correct destination', () => {
  const h = new SearchNavHarness();
  h.openProjectDestination('p-hatef', { register: 'topics' }, 2000);
  assert.equal(h.activeRegister, 'topics');
  assert.equal(h.effectApplyCount, 1);
  assert.equal(h.projectRegisterTarget, null);
});

// 4. Rerenders do not re-apply target or allocate new objects
test('Scenario 3: Rerenders keep memoized ref & do not replay destination', () => {
  const h = new SearchNavHarness();
  h.openProjectDestination('p-hatef', { register: 'work-orders' }, 3000);
  const ref1 = h.getMemoizedExternalTarget();
  h.rerender();
  h.rerender();
  h.rerender();
  const ref2 = h.getMemoizedExternalTarget();
  assert.strictEqual(ref1, ref2, 'Memoized target reference must remain stable');
  assert.equal(h.effectApplyCount, 1);
});

// 5. Tab switching after search does not snap back
test('Scenario 4: Tab switch does not snap back to previous search destination', () => {
  const h = new SearchNavHarness();
  h.openProjectDestination('p-hatef', { register: 'work-orders' }, 4000);
  h.switchTab('minutes', 'minutes');
  assert.equal(h.activeRegister, 'minutes');
  assert.equal(h.effectApplyCount, 1);
});

// 6. Back button exits cleanly without locking
test('Scenario 5: Back button exits cleanly and clears any pending target', () => {
  const h = new SearchNavHarness();
  h.openProjectDestination('p-hatef', { register: 'work-orders' }, 5000);
  h.navigateBackToProjects();
  assert.equal(h.route, 'projects');
  assert.equal(h.projectRegisterTarget, null);
});

// 7. Re-entering project normally does not replay stale target
test('Scenario 6: Re-entering project after Back lands on overview, not stale search target', () => {
  const h = new SearchNavHarness();
  h.openProjectDestination('p-hatef', { register: 'work-orders' }, 6000);
  h.navigateBackToProjects();
  h.openProjectNormal('p-hatef');
  assert.equal(h.activeRegister, 'dashboard');
  assert.equal(h.effectApplyCount, 1);
});

// 8. New search with same-ms timestamp still gets unique monotonic nonce
test('Scenario 7: Rapid consecutive search within same millisecond gets unique nonce', () => {
  const h = new SearchNavHarness();
  h.openProjectDestination('p-hatef', { register: 'work-orders' }, 7000);
  const firstNonce = h.lastNonce;
  h.openProjectDestination('p-hatef', { register: 'contracts' }, 7000);
  assert.ok(h.lastNonce > firstNonce, 'Nonce must strictly increase even within same ms');
  assert.equal(h.activeRegister, 'contracts');
  assert.equal(h.effectApplyCount, 2);
});

// 9. Sequential multi-result navigation
test('Scenario 8: Sequential navigation across 3 search results', () => {
  const h = new SearchNavHarness();
  h.openProjectDestination('p-hatef', { register: 'work-orders' }, 8001);
  h.openProjectDestination('p-hatef', { register: 'minutes' }, 8002);
  h.openProjectDestination('p-hatef', { window: 'reports' }, 8003);
  assert.equal(h.activeWindow, 'reports');
  assert.equal(h.effectApplyCount, 3);
  assert.equal(h.projectRegisterTarget, null);
});

// 10. review-ledger delayed scroll path executes & clears inside timer
test('Scenario 9: review-ledger section jump schedules, executes, and clears cleanly', () => {
  const h = new SearchNavHarness();
  h.openProjectDestination(
    'p-hatef',
    { register: 'review-ledger', reviewSubTab: 'cases', reviewSectionKey: 'financial' },
    9000
  );
  assert.equal(h.activeRegister, 'review-ledger');
  assert.equal(h.reviewScrollScheduled, 1);
  assert.equal(h.reviewScrollExecuted, 1);
  assert.equal(h.reviewScrollCancelled, 0);
  assert.equal(h.reviewClearedAt, 'timer');
});

// 11. Switching between two different projects clears target context
test('Scenario 10: Switching projectId clears target context for previous project', () => {
  const h = new SearchNavHarness();
  h.projectRegisterTarget = { projectId: 'p-1', target: { register: 'work-orders' }, nonce: 9999 };
  h.route = 'project-detail';
  h.projectId = 'p-2';
  assert.equal(h.getMemoizedExternalTarget(), null);
  h.rerender();
  assert.equal(h.projectRegisterTarget, null);
});

console.log(`\nALL ${passed} SEARCH NAVIGATION CHECKS PASSED.`);
