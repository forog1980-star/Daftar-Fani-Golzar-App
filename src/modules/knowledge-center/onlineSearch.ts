import { detectRuntimePlatform, invokeCapacitorPlugin } from '../../utils/platformBridge';

/**
 * Online Search Launcher (Section 7):
 * - Zero API keys or mandatory cloud services.
 * - Strictly user-initiated: ONLY the explicitly chosen query/term is passed.
 * - Never sends private software records or user personal notes.
 * - Compatible with Web browser (anchor _blank noopener), Windows Electron (desktopBridge.openExternal),
 *   and Android Capacitor (Browser.open).
 */

export function buildGoogleSearchUrl(query: string): string {
  const clean = query.trim();
  const params = new URLSearchParams();
  if (clean) {
    params.set('q', clean);
  }
  params.set('hl', 'fa');
  return `https://www.google.com/search?${params.toString()}`;
}

export function buildChatGptStudyUrl(query: string, domainHint?: string): string {
  const clean = query.trim();
  if (!clean) {
    return 'https://chatgpt.com/';
  }
  const prompt = domainHint
    ? `لطفاً درباره موضوع «${clean}» در حوزه «${domainHint}» توضیح تخصصی، کاربردی و به زبان فارسی ارائه بده.`
    : `لطفاً درباره موضوع «${clean}» توضیح تخصصی، ساده و کاربردی به زبان فارسی ارائه بده.`;
  const params = new URLSearchParams();
  params.set('q', prompt);
  return `https://chatgpt.com/?${params.toString()}`;
}

export async function openExternalKnowledgeUrl(
  url: string
): Promise<{ ok: boolean; error?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'فقط نشانی‌های امن HTTPS مجاز به باز شدن هستند.' };
    }
  } catch {
    return { ok: false, error: 'نشانی اینترنتی نامعتبر است.' };
  }

  const platform = detectRuntimePlatform();

  if (platform === 'electron' && window.desktopBridge?.openExternal) {
    try {
      const res = await window.desktopBridge.openExternal(parsed.toString());
      return res?.ok
        ? { ok: true }
        : { ok: false, error: res?.error || 'باز کردن مرورگر پیش‌فرض ناموفق بود.' };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'باز کردن مرورگر پیش‌فرض ناموفق بود.',
      };
    }
  }

  if (platform === 'android') {
    try {
      const opened = await invokeCapacitorPlugin('Browser', 'open', { url: parsed.toString() });
      if (opened !== null) return { ok: true };
    } catch {
      // Fall through to anchor navigation
    }
  }

  if (typeof document !== 'undefined') {
    const anchor = document.createElement('a');
    anchor.href = parsed.toString();
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return { ok: true };
  }

  return { ok: false, error: 'محیط مرورگر برای باز کردن نشانی در دسترس نیست.' };
}

export async function copyKnowledgeText(text: string): Promise<boolean> {
  const clean = text.trim();
  if (!clean) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(clean);
      return true;
    } catch {
      // Fall back to execCommand below
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = clean;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }

  return false;
}
