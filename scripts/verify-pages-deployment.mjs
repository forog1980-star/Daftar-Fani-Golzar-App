import { createHash } from 'node:crypto';

const rawBase = process.env.PAGES_BASE_URL;
const expectedCommit = String(process.env.EXPECTED_COMMIT_SHA || '').trim().toLowerCase();

if (!rawBase) throw new Error('PAGES_BASE_URL is required.');
if (!/^[0-9a-f]{40}$/.test(expectedCommit)) {
  throw new Error('EXPECTED_COMMIT_SHA must be the full 40-character Git commit SHA.');
}

const baseUrl = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
const expectedShortSha = expectedCommit.slice(0, 7);
const maxAttempts = 18;
const retryDelayMs = 10_000;
const requestTimeoutMs = 15_000;

async function fetchResponse(url) {
  return fetch(url, {
    cache: 'no-store',
    redirect: 'follow',
    headers: {
      'Cache-Control': 'no-cache, no-store, max-age=0',
      Pragma: 'no-cache',
      Accept: 'application/json, */*',
    },
    signal: AbortSignal.timeout(requestTimeoutMs),
  });
}

async function fetchJson(relativePath, attempt) {
  const url = new URL(relativePath, baseUrl);
  url.searchParams.set('_deployment_check', `${expectedCommit}-${attempt}-${Date.now()}`);
  const response = await fetchResponse(url);
  if (!response.ok) {
    throw new Error(`${relativePath} returned HTTP ${response.status}`);
  }
  return response.json();
}

async function verifyPublishedBundle(attempt) {
  const [webVersion, nativeVersion, manifest] = await Promise.all([
    fetchJson('version.json', attempt),
    fetchJson('native-bundle/version.json', attempt),
    fetchJson('native-bundle/update-manifest.json', attempt),
  ]);

  for (const [label, value] of [
    ['web version.json', webVersion],
    ['native-bundle/version.json', nativeVersion],
    ['native update-manifest.json', manifest],
  ]) {
    if (!value || typeof value !== 'object') {
      throw new Error(`${label} is not a JSON object.`);
    }
    if (value.version !== webVersion.version) {
      throw new Error(`${label} version does not match the web release.`);
    }
    if (value.buildId !== webVersion.buildId) {
      throw new Error(`${label} buildId does not match the web release.`);
    }
    const publishedCommit = String(value.commitSha || '').toLowerCase();
    const requiresCommitIdentity = label !== 'native update-manifest.json';
    if (
      (requiresCommitIdentity && !publishedCommit) ||
      (publishedCommit &&
        (!expectedCommit.startsWith(publishedCommit) || publishedCommit.length < 7))
    ) {
      throw new Error(
        `${label} belongs to commit ${publishedCommit || '(missing)'}, expected ${expectedShortSha}.`
      );
    }
  }

  if (!webVersion.buildId || webVersion.buildId === 'dev-local') {
    throw new Error('Published buildId is missing or still dev-local.');
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error('Native OTA manifest contains no files.');
  }
  if (!manifest.fileHashes || typeof manifest.fileHashes !== 'object') {
    throw new Error('Native OTA manifest has no fileHashes map.');
  }

  const jsPath = manifest.files.find((file) => typeof file === 'string' && /\.js$/i.test(file));
  if (!jsPath || !/^[a-f0-9]{64}$/i.test(String(manifest.fileHashes[jsPath] || ''))) {
    throw new Error('Native OTA manifest has no verifiable JavaScript bundle.');
  }

  const assetUrl = new URL(`native-bundle/${jsPath.split('/').map(encodeURIComponent).join('/')}`, baseUrl);
  assetUrl.searchParams.set('_deployment_check', `${expectedCommit}-asset-${attempt}`);
  const assetResponse = await fetchResponse(assetUrl);
  if (!assetResponse.ok) {
    throw new Error(`Published OTA asset ${jsPath} returned HTTP ${assetResponse.status}.`);
  }
  const actualHash = createHash('sha256')
    .update(Buffer.from(await assetResponse.arrayBuffer()))
    .digest('hex');
  const expectedHash = String(manifest.fileHashes[jsPath]).toLowerCase();
  if (actualHash !== expectedHash) {
    throw new Error(`Published OTA asset SHA-256 mismatch: ${jsPath}.`);
  }

  return {
    version: webVersion.version,
    buildId: webVersion.buildId,
    commitSha: webVersion.commitSha,
    checkedAsset: jsPath,
    checkedAssetSha256: actualHash,
    manifestFileCount: manifest.files.length,
  };
}

let lastError;
for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  try {
    const result = await verifyPublishedBundle(attempt);
    console.log(
      JSON.stringify(
        {
          status: 'verified',
          attempt,
          expectedCommit,
          pagesBaseUrl: baseUrl,
          ...result,
        },
        null,
        2
      )
    );
    process.exit(0);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    console.warn(
      `[Pages verification ${attempt}/${maxAttempts}] ${lastError}`
    );
    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
}

throw new Error(
  `GitHub Pages did not serve the expected commit ${expectedShortSha} with a matching OTA bundle after ${maxAttempts} attempts. Last error: ${lastError}`
);
