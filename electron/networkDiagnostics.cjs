'use strict';

const DEFAULT_NETWORK_ENDPOINTS = [
  {
    label: 'GitHub Pages (نسخه و بسته OTA)',
    url: 'https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json',
    probe: true,
  },
  {
    label: 'GitHub Releases API',
    url: 'https://api.github.com/repos/forog1980-star/Daftar-Fani-Golzar-App/releases?per_page=1',
    probe: true,
  },
  {
    label: 'GitHub Website',
    url: 'https://github.com/',
    probe: true,
  },
  {
    label: 'GitHub Raw Content',
    url: 'https://raw.githubusercontent.com/forog1980-star/Daftar-Fani-Golzar-App/main/public/version.json',
    probe: true,
  },
  {
    label: 'GitHub Release Assets CDN',
    url: 'https://release-assets.githubusercontent.com/',
    probe: false,
  },
  {
    label: 'GitHub Objects CDN',
    url: 'https://objects.githubusercontent.com/',
    probe: false,
  },
];

function sanitizeProxyDirective(value) {
  return String(value || '')
    .replace(/(https?:\/\/)[^/@\s]+@/gi, '$1[redacted]@')
    .replace(/\b[^\s:@;]+:[^\s@;]+@/g, '[redacted]@')
    .trim();
}

function summarizeProxyResolution(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return { mode: 'unknown', display: 'مسیر پروکسی از ویندوز دریافت نشد.' };
  }

  const directives = raw
    .split(';')
    .map((item) => sanitizeProxyDirective(item))
    .filter(Boolean);
  const first = directives[0] || '';
  const upper = first.toUpperCase();
  const mode = upper === 'DIRECT'
    ? 'direct'
    : /^(PROXY|HTTPS|SOCKS4|SOCKS5)\b/.test(upper)
      ? 'proxy'
      : 'unknown';
  const display = directives.map((directive) => {
    const kind = directive.match(/^(DIRECT|PROXY|HTTPS|SOCKS4|SOCKS5)\b/i)?.[1]?.toUpperCase();
    if (kind === 'DIRECT') return 'DIRECT (اتصال مستقیم)';
    if (kind) return kind + ' (پروکسی تنظیم‌شده؛ نشانی داخلی پنهان است)';
    return 'مسیر نامشخص';
  });

  return {
    mode,
    display: display.join(' ؛ ').slice(0, 240),
  };
}

function withTimeout(promise, timeoutMs, errorCode = 'TIMEOUT') {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(errorCode);
        error.code = errorCode;
        reject(error);
      }, timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function probeEndpoint({ endpoint, session, net, timeoutMs, proxyTimeoutMs }) {
  const startedAt = Date.now();
  let proxy = { mode: 'unknown', display: 'مسیر پروکسی بررسی نشد.' };

  try {
    const rawProxy = await withTimeout(
      session.resolveProxy(endpoint.url),
      proxyTimeoutMs,
      'PROXY_RESOLUTION_TIMEOUT'
    );
    proxy = summarizeProxyResolution(rawProxy);
  } catch (error) {
    proxy = {
      mode: 'unknown',
      display: error?.code === 'PROXY_RESOLUTION_TIMEOUT'
        ? 'تشخیص مسیر پروکسی در مهلت مقرر پاسخ نداد.'
        : 'تشخیص مسیر پروکسی با خطا مواجه شد.',
    };
  }

  if (!endpoint.probe) {
    return {
      label: endpoint.label,
      url: endpoint.url,
      host: new URL(endpoint.url).hostname,
      proxyMode: proxy.mode,
      proxyRoute: proxy.display,
      outcome: 'route-only',
      durationMs: Date.now() - startedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await net.fetch(endpoint.url, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'follow',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'Daftar-Fani-Golzar-Desktop-Network-Diagnostic',
      },
      signal: controller.signal,
    });

    const status = response.status;
    try {
      void response.body?.cancel?.();
    } catch {
      // The response body is intentionally not read or stored.
    }

    return {
      label: endpoint.label,
      url: endpoint.url,
      host: new URL(endpoint.url).hostname,
      proxyMode: proxy.mode,
      proxyRoute: proxy.display,
      outcome: response.ok ? 'ok' : 'http-error',
      httpStatus: status,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    const isTimeout = error?.name === 'AbortError' || error?.code === 'TIMEOUT';
    return {
      label: endpoint.label,
      url: endpoint.url,
      host: new URL(endpoint.url).hostname,
      proxyMode: proxy.mode,
      proxyRoute: proxy.display,
      outcome: isTimeout ? 'timeout' : 'network-error',
      errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      durationMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runNetworkDiagnostics({
  session,
  net,
  platform = process.platform,
  electronVersion = process.versions.electron || 'unknown',
  endpoints = DEFAULT_NETWORK_ENDPOINTS,
  timeoutMs = 8000,
  proxyTimeoutMs = 4000,
}) {
  if (!session || typeof session.resolveProxy !== 'function') {
    throw new Error('Electron session proxy resolver is unavailable.');
  }
  if (!net || typeof net.fetch !== 'function') {
    throw new Error('Electron network fetch is unavailable.');
  }

  const results = await Promise.all(
    endpoints.map((endpoint) =>
      probeEndpoint({ endpoint, session, net, timeoutMs, proxyTimeoutMs })
    )
  );

  return {
    checkedAt: new Date().toISOString(),
    platform,
    electronVersion,
    endpoints: results,
    note: 'این آزمایش فقط مسیر ارتباطی و پاسخ سرورها را می‌سنجد؛ هیچ تنظیم شبکه، پروکسی، فایل یا داده‌ای را تغییر نمی‌دهد.',
  };
}

module.exports = {
  DEFAULT_NETWORK_ENDPOINTS,
  summarizeProxyResolution,
  runNetworkDiagnostics,
};
