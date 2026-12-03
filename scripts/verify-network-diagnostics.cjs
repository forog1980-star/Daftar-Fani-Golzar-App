'use strict';

const assert = require('node:assert/strict');
const {
  summarizeProxyResolution,
  runNetworkDiagnostics,
} = require('../electron/networkDiagnostics.cjs');

async function main() {
  assert.deepEqual(summarizeProxyResolution('DIRECT'), {
    mode: 'direct',
    display: 'DIRECT (اتصال مستقیم)',
  });
  assert.deepEqual(summarizeProxyResolution('PROXY corp-proxy.local:8080; DIRECT'), {
    mode: 'proxy',
    display: 'PROXY (پروکسی تنظیم‌شده؛ نشانی داخلی پنهان است) ؛ DIRECT (اتصال مستقیم)',
  });
  assert.equal(
    summarizeProxyResolution('PROXY user:secret@proxy.local:8080').display.includes('secret'),
    false,
    'Proxy credentials must never be exposed in diagnostic output'
  );
  assert.equal(summarizeProxyResolution('').mode, 'unknown');

  const requested = [];
  const result = await runNetworkDiagnostics({
    platform: 'win32',
    electronVersion: '35.7.5',
    endpoints: [
      { label: 'Pages', url: 'https://example.test/version.json', probe: true },
      { label: 'Assets CDN', url: 'https://assets.example.test/', probe: false },
    ],
    session: {
      resolveProxy: async (url) =>
        url.includes('example.test') ? 'PROXY corp-proxy.local:8080; DIRECT' : 'DIRECT',
    },
    net: {
      fetch: async (url) => {
        requested.push(url);
        return new Response('ok', { status: 200 });
      },
    },
  });

  assert.equal(result.platform, 'win32');
  assert.equal(result.electronVersion, '35.7.5');
  assert.equal(result.endpoints.length, 2);
  assert.equal(result.endpoints[0].outcome, 'ok');
  assert.equal(result.endpoints[0].httpStatus, 200);
  assert.equal(result.endpoints[0].proxyMode, 'proxy');
  assert.equal(result.endpoints[1].outcome, 'route-only');
  assert.equal(requested.length, 1, 'Route-only CDN checks must not send HTTP requests');

  const failed = await runNetworkDiagnostics({
    endpoints: [{ label: 'Blocked', url: 'https://blocked.example.test/', probe: true }],
    session: { resolveProxy: async () => 'DIRECT' },
    net: {
      fetch: async () => {
        const error = new Error('network unreachable');
        throw error;
      },
    },
  });
  assert.equal(failed.endpoints[0].outcome, 'network-error');
  assert.equal(failed.endpoints[0].proxyMode, 'direct');

  console.log('Network diagnostics tests passed: direct/proxy classification, credential redaction, HTTP probing, route-only CDN checks, and network failure classification.');
}

main().catch((error) => {
  console.error('Network diagnostics tests failed:', error);
  process.exitCode = 1;
});
