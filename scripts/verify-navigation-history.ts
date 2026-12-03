import assert from 'node:assert/strict';
import {
  createInitialHistoryStack,
  pushNavigationHistory,
  resolveBrowserPopHistory,
  resolveLogicalBackHistory,
} from '../src/utils/navigationHistory.ts';

const activeRoute = (stack: ReturnType<typeof createInitialHistoryStack>) =>
  stack[stack.length - 1]?.route;

const dashboard = createInitialHistoryStack();
const projects = pushNavigationHistory(dashboard, 'projects', { mode: 'sidebar' });
const projectDetail = pushNavigationHistory(projects, 'project-detail', {
  projectId: 'project-1',
  subTab: 'overview',
  mode: 'drill',
});

assert.deepEqual(projectDetail.map((entry) => entry.route), [
  'dashboard',
  'projects',
  'project-detail',
]);
assert.equal(activeRoute(resolveLogicalBackHistory(projectDetail)), 'projects');

const contractsTab = pushNavigationHistory(projectDetail, 'project-detail', {
  projectId: 'project-1',
  subTab: 'contracts',
  mode: 'drill',
});
const oneTabBack = resolveLogicalBackHistory(contractsTab);
assert.equal(activeRoute(oneTabBack), 'project-detail');
assert.equal(oneTabBack[2]?.subTab, 'overview');
assert.equal(activeRoute(resolveLogicalBackHistory(oneTabBack)), 'projects');

// A stale browser snapshot must not turn a one-step Back into a jump to Dashboard.
const staleBrowserBack = resolveBrowserPopHistory(projectDetail, dashboard, 2, 1);
assert.deepEqual(staleBrowserBack, projects);

// App-driven Back lands on an older browser entry whose stored snapshot may be stale;
// the logical stack must remain the one-step result and be written back to that entry.
const appDrivenBackStack = resolveLogicalBackHistory(projectDetail);
assert.deepEqual(appDrivenBackStack, projects);
assert.deepEqual(resolveBrowserPopHistory(appDrivenBackStack, dashboard, 1, 0), dashboard);

// Traversing two browser entries moves back two logical steps.
const twoStepBrowserBack = resolveBrowserPopHistory(contractsTab, dashboard, 3, 1);
assert.deepEqual(twoStepBrowserBack, projects);

// Forward navigation restores the browser entry's saved logical stack.
const browserForward = resolveBrowserPopHistory(projects, contractsTab, 1, 3);
assert.deepEqual(browserForward, contractsTab);

// Replace updates the active screen without adding a Back step.
const replaced = pushNavigationHistory(projectDetail, 'project-detail', {
  projectId: 'project-1',
  subTab: 'overview',
  mode: 'replace',
});
assert.equal(replaced.length, projectDetail.length);

// Sidebar section changes remain step-by-step.
const budget = pushNavigationHistory(projects, 'budget', { mode: 'sidebar' });
assert.equal(activeRoute(resolveLogicalBackHistory(budget)), 'projects');

// Defensive fallbacks preserve a usable logical parent.
assert.equal(activeRoute(resolveLogicalBackHistory([])), 'dashboard');
const legacyDetail = resolveLogicalBackHistory([
  { route: 'project-detail', parentRoute: 'projects', projectId: 'project-1' },
]);
assert.deepEqual(legacyDetail.map((entry) => entry.route), ['dashboard', 'projects']);
assert.equal(activeRoute(pushNavigationHistory(dashboard, 'home')), 'dashboard');

console.log('Navigation history verification passed (11 scenarios).');
