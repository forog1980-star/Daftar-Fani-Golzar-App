/**
 * Online Search Launcher (100% Decoupled from core platformBridge & main database):
 * - Zero API keys or mandatory cloud services.
 * - Zero imports from `src/utils/platformBridge.ts` or `src/db/database.ts`.
 * - Strictly user-initiated: ONLY the explicitly chosen query/term is passed.
 * - Never sends private software records or user personal notes.
 * - Compatible with Web browser (anchor _blank noopener), Windows Electron (`window.desktopBridge.openExternal`),
 *   and Android Capacitor (`Browser.open`).
 */

export type KnowledgeRuntimePlatform = 'electron' | 'android' | 'web';

interface KnowledgeDesktopBridge {
  isDesktop?: boolean;
  openExternal?: (url: string) => Promise<{ ok: boolean; error?: string }>;
  saveFile?: (payload: {
    filename: string;
    category: 'exports' | 'backups' | 'attachments';
    base64Data: string;
    mimeType?: string;
    interactive?: boolean;
  }) => Promise<{ ok: boolean; cancelled?: boolean; savedPath?: string; error?: string }>;
}

interface KnowledgeCapacitorPlugin {
  [method: string]: ((opts: Record<string, unknown>) => Promise<unknown>) | undefined;
}

interface KnowledgeCapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: Record<string, KnowledgeCapacitorPlugin | undefined>;
  registerPlugin?: (pluginName: string) => KnowledgeCapacitorPlugin;
  nativePromise?: (
    pluginName: string,
    methodName: string,
    options?: Record<string, unknown>
  ) => Promise<unknown>;
}

function getRuntimeWindow(): (Window & {
  desktopBridge?: KnowledgeDesktopBridge;
  Capacitor?: KnowledgeCapacitorGlobal;
}) | null {
  if (typeof window === 'undefined') return null;
  return window as Window & {
    desktopBridge?: KnowledgeDesktopBridge;
    Capacitor?: KnowledgeCapacitorGlobal;
  };
}

export function detectKnowledgeRuntimePlatform(): KnowledgeRuntimePlatform {
  const win = getRuntimeWindow();
  if (!win) return 'web';
  if (win.desktopBridge?.isDesktop) return 'electron';
  if (win.Capacitor?.isNativePlatform?.()) return 'android';
  return 'web';
}

export async function invokeKnowledgeCapacitorPlugin<T = Record<string, unknown>>(
  pluginName: 'Filesystem' | 'Share' | 'Browser' | 'SafDocumentSaver',
  methodName: string,
  options: Record<string, unknown> = {}
): Promise<T | null> {
  const win = getRuntimeWindow();
  const cap = win?.Capacitor;
  if (!cap) return null;

  const directPlugin = cap.Plugins?.[pluginName];
  if (directPlugin && typeof directPlugin[methodName] === 'function') {
    return (await directPlugin[methodName]!(options)) as T;
  }

  if (typeof cap.nativePromise === 'function') {
    return (await cap.nativePromise(pluginName, methodName, options)) as T;
  }

  if (typeof cap.registerPlugin === 'function') {
    const proxy = cap.registerPlugin(pluginName);
    if (proxy && typeof proxy[methodName] === 'function') {
      return (await proxy[methodName]!(options)) as T;
    }
  }

  return null;
}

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

  const win = getRuntimeWindow();
  const platform = detectKnowledgeRuntimePlatform();

  if (platform === 'electron' && win?.desktopBridge?.openExternal) {
    try {
      const res = await win.desktopBridge.openExternal(parsed.toString());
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
      const opened = await invokeKnowledgeCapacitorPlugin('Browser', 'open', {
        url: parsed.toString(),
      });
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
