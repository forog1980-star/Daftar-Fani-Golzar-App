'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  confirmPendingOtaActivation,
  readPendingOtaActivation,
  rollbackPendingOtaActivation,
  writePendingOtaActivation,
} = require('../electron/otaLifecycle.cjs');

function makeBundle(dir, version, buildId) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'version.json'),
    JSON.stringify({ version, buildId, builtAt: new Date().toISOString() }),
    'utf8'
  );
}

function withTempRoot(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'golzar-ota-lifecycle-'));
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

withTempRoot((root) => {
  const bundleRoot = path.join(root, 'AppBundle');
  makeBundle(path.join(bundleRoot, 'current'), '1.4.2', '1.4.2-previous');
  writePendingOtaActivation(bundleRoot, {
    targetVersion: '1.4.2',
    targetBuildId: '1.4.2-target',
    previousVersion: '1.4.2',
    previousBuildId: '1.4.2-previous',
  });

  assert.equal(readPendingOtaActivation(bundleRoot).targetBuildId, '1.4.2-target');
  assert.equal(confirmPendingOtaActivation(bundleRoot, 'wrong-build').ok, false);
  assert.equal(confirmPendingOtaActivation(bundleRoot, '1.4.2-target').confirmed, true);
  assert.equal(readPendingOtaActivation(bundleRoot), null);
});

withTempRoot((root) => {
  const bundleRoot = path.join(root, 'AppBundle');
  makeBundle(path.join(bundleRoot, 'current'), '1.4.2', '1.4.2-new');
  makeBundle(path.join(bundleRoot, 'previous'), '1.4.2', '1.4.2-known-good');
  writePendingOtaActivation(bundleRoot, {
    targetVersion: '1.4.2',
    targetBuildId: '1.4.2-new',
    previousBuildId: '1.4.2-known-good',
  });

  const result = rollbackPendingOtaActivation(bundleRoot);
  assert.equal(result.ok, true);
  assert.equal(result.rolledBack, true);
  assert.equal(result.restoredPrevious, true);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(bundleRoot, 'current', 'version.json'), 'utf8')).buildId,
    '1.4.2-known-good'
  );
  assert.equal(readPendingOtaActivation(bundleRoot), null);
  assert.ok(result.failedDir && fs.existsSync(result.failedDir), 'Failed OTA bundle is retained for diagnosis');
});

withTempRoot((root) => {
  const bundleRoot = path.join(root, 'AppBundle');
  makeBundle(path.join(bundleRoot, 'current'), '1.4.2', '1.4.2-first-ota');
  writePendingOtaActivation(bundleRoot, {
    targetVersion: '1.4.2',
    targetBuildId: '1.4.2-first-ota',
  });

  const result = rollbackPendingOtaActivation(bundleRoot);
  assert.equal(result.ok, true);
  assert.equal(result.rolledBack, true);
  assert.equal(result.restoredPrevious, false);
  assert.equal(result.fallbackToBundled, true);
  assert.equal(fs.existsSync(path.join(bundleRoot, 'current')), false);
});

withTempRoot((root) => {
  const bundleRoot = path.join(root, 'AppBundle');
  makeBundle(path.join(bundleRoot, 'current'), '1.4.2', '1.4.2-unrelated');
  makeBundle(path.join(bundleRoot, 'previous'), '1.4.2', '1.4.2-previous');
  writePendingOtaActivation(bundleRoot, {
    targetVersion: '1.4.2',
    targetBuildId: '1.4.2-not-active',
  });

  const result = rollbackPendingOtaActivation(bundleRoot);
  assert.equal(result.ok, false);
  assert.equal(result.rolledBack, false);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(bundleRoot, 'current', 'version.json'), 'utf8')).buildId,
    '1.4.2-unrelated'
  );
});

console.log('OTA lifecycle tests passed: confirmation, previous-bundle rollback, bundled fallback, and mismatch protection.');
