'use strict';

const fs = require('fs');
const path = require('path');

const ACTIVATION_STATE_FILE = 'ota-activation-state.json';

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function getActivationStatePath(bundleRoot) {
  return path.join(bundleRoot, ACTIVATION_STATE_FILE);
}

function readPendingOtaActivation(bundleRoot) {
  const state = readJson(getActivationStatePath(bundleRoot));
  if (
    !state ||
    state.status !== 'pending' ||
    typeof state.targetVersion !== 'string' ||
    typeof state.targetBuildId !== 'string' ||
    !state.targetBuildId.trim()
  ) {
    return null;
  }
  return state;
}

function writePendingOtaActivation(bundleRoot, details) {
  if (
    !details ||
    typeof details.targetVersion !== 'string' ||
    typeof details.targetBuildId !== 'string' ||
    !details.targetBuildId.trim()
  ) {
    throw new Error('OTA activation marker requires a target version and build ID.');
  }

  fs.mkdirSync(bundleRoot, { recursive: true });
  const statePath = getActivationStatePath(bundleRoot);
  if (fs.existsSync(statePath)) {
    throw new Error('A previous OTA activation is still awaiting a health confirmation.');
  }

  const state = {
    status: 'pending',
    targetVersion: details.targetVersion,
    targetBuildId: details.targetBuildId,
    previousVersion: details.previousVersion || null,
    previousBuildId: details.previousBuildId || null,
    startedAt: details.startedAt || new Date().toISOString(),
  };
  const tempPath = path.join(bundleRoot, '.' + ACTIVATION_STATE_FILE + '.' + process.pid + '.tmp');
  fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tempPath, statePath);
  return state;
}

function removeActivationState(bundleRoot) {
  try {
    fs.rmSync(getActivationStatePath(bundleRoot), { force: true });
  } catch {
    // A stale marker is safer than pretending it was cleared.
  }
}

function confirmPendingOtaActivation(bundleRoot, activeBuildId) {
  const pending = readPendingOtaActivation(bundleRoot);
  if (!pending) return { ok: true, pending: false, confirmed: false };
  if (String(activeBuildId || '').trim() !== pending.targetBuildId) {
    return { ok: false, pending: true, confirmed: false, error: 'Active build does not match the pending OTA target.' };
  }
  removeActivationState(bundleRoot);
  return { ok: true, pending: false, confirmed: true, buildId: pending.targetBuildId };
}

function rollbackPendingOtaActivation(bundleRoot) {
  const pending = readPendingOtaActivation(bundleRoot);
  if (!pending) return { ok: true, pending: false, rolledBack: false };

  const currentDir = path.join(bundleRoot, 'current');
  const previousDir = path.join(bundleRoot, 'previous');
  const safeBuildId = pending.targetBuildId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const failedDir = path.join(bundleRoot, 'failed-' + Date.now() + '-' + safeBuildId);

  if (fs.existsSync(currentDir)) {
    const activeMeta = readJson(path.join(currentDir, 'version.json'));
    if (activeMeta?.buildId !== pending.targetBuildId) {
      removeActivationState(bundleRoot);
      return {
        ok: false,
        pending: false,
        rolledBack: false,
        error: 'The active bundle is not the pending OTA target; no files were moved.',
      };
    }
    fs.renameSync(currentDir, failedDir);
  }

  let restoredPrevious = false;
  if (fs.existsSync(previousDir) && !fs.existsSync(currentDir)) {
    fs.renameSync(previousDir, currentDir);
    restoredPrevious = true;
  }

  removeActivationState(bundleRoot);
  return {
    ok: true,
    pending: false,
    rolledBack: true,
    restoredPrevious,
    failedDir: fs.existsSync(failedDir) ? failedDir : null,
    fallbackToBundled: !restoredPrevious,
  };
}

module.exports = {
  ACTIVATION_STATE_FILE,
  confirmPendingOtaActivation,
  readPendingOtaActivation,
  rollbackPendingOtaActivation,
  writePendingOtaActivation,
};
