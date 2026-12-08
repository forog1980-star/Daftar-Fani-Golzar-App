import {
  detectKnowledgeRuntimePlatform,
  invokeKnowledgeCapacitorPlugin,
} from './onlineSearch';

export interface KnowledgeFileSaveOutcome {
  ok: boolean;
  cancelled?: boolean;
  method: 'electron-disk' | 'android-native' | 'browser-download';
  savedPath?: string;
  filename: string;
  error?: string;
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Cross-platform JSON file saver strictly self-contained inside `knowledge-center`
 * (zero dependency on `src/utils/platformBridge.ts` or `src/db/database.ts`).
 * - Electron (Windows): uses `window.desktopBridge.saveFile` native Save dialog.
 * - Android (Capacitor): uses native `SafDocumentSaver` / `Filesystem` / SAF picker with byte verification.
 * - Web: uses Blob + `<a download>` with URL cleanup.
 */
export async function saveKnowledgeJsonFile(
  filename: string,
  payload: unknown,
  category: 'backups' | 'exports' = 'backups'
): Promise<KnowledgeFileSaveOutcome> {
  const jsonText = JSON.stringify(payload, null, 2);
  const mimeType = 'application/json;charset=utf-8';
  const safeName = filename.replace(/[/\\:*?"<>|]/g, '_');
  const platform = detectKnowledgeRuntimePlatform();

  if (platform === 'electron') {
    const win = window as Window & {
      desktopBridge?: {
        saveFile?: (p: {
          filename: string;
          category: 'exports' | 'backups' | 'attachments';
          base64Data: string;
          mimeType?: string;
          interactive?: boolean;
        }) => Promise<{ ok: boolean; cancelled?: boolean; savedPath?: string; error?: string }>;
      };
    };
    if (win.desktopBridge?.saveFile) {
      try {
        const res = await win.desktopBridge.saveFile({
          filename: safeName,
          category,
          base64Data: utf8ToBase64(jsonText),
          mimeType,
          interactive: true,
        });
        if (res.cancelled) {
          return { ok: false, cancelled: true, method: 'electron-disk', filename: safeName };
        }
        if (res.ok) {
          return {
            ok: true,
            method: 'electron-disk',
            savedPath: res.savedPath,
            filename: safeName,
          };
        }
        return {
          ok: false,
          method: 'electron-disk',
          filename: safeName,
          error: res.error || 'ذخیره فایل روی سیستم ویندوز ناموفق بود.',
        };
      } catch (err) {
        return {
          ok: false,
          method: 'electron-disk',
          filename: safeName,
          error: err instanceof Error ? err.message : 'خطای ارتباط با سیستم فایل ویندوز.',
        };
      }
    }
  }

  if (platform === 'android') {
    try {
      const base64Data = utf8ToBase64(jsonText);
      const byteSize = new TextEncoder().encode(jsonText).byteLength;

      // 1. SafDocumentSaver (MediaStore / Scoped Storage)
      try {
        const res = await invokeKnowledgeCapacitorPlugin<{
          ok?: boolean;
          bytesWritten?: number;
          displayPath?: string;
          uri?: string;
        }>('SafDocumentSaver', 'saveToPublicDocuments', {
          fileName: safeName,
          base64Data,
          mimeType,
          subdir: 'DaftarFaniGolzar',
          preferDownloads: category === 'backups',
        });
        if (res?.ok && res.bytesWritten === byteSize && (res.displayPath || res.uri)) {
          return {
            ok: true,
            method: 'android-native',
            savedPath: res.displayPath || res.uri,
            filename: safeName,
          };
        }
      } catch {
        // Fall through to Capacitor Filesystem / SAF Picker
      }

      // 2. Capacitor Filesystem Documents with size verification
      try {
        const docsRel = `DaftarFaniGolzar/${safeName}`;
        const written = await invokeKnowledgeCapacitorPlugin<{ uri?: string }>(
          'Filesystem',
          'writeFile',
          {
            path: docsRel,
            data: base64Data,
            directory: 'DOCUMENTS',
            recursive: true,
          }
        );
        if (written !== null) {
          const stat = await invokeKnowledgeCapacitorPlugin<{ size?: number }>(
            'Filesystem',
            'stat',
            { path: docsRel, directory: 'DOCUMENTS' }
          );
          if (stat?.size === byteSize) {
            return {
              ok: true,
              method: 'android-native',
              savedPath: `Documents/${docsRel}`,
              filename: safeName,
            };
          }
        }
      } catch {
        // Fall through to SAF Document Picker
      }

      // 3. SAF Picker fallback
      try {
        const picked = await invokeKnowledgeCapacitorPlugin<{
          ok?: boolean;
          cancelled?: boolean;
          bytesWritten?: number;
          displayPath?: string;
          uri?: string;
        }>('SafDocumentSaver', 'saveWithDocumentPicker', {
          fileName: safeName,
          base64Data,
          mimeType,
        });
        if (picked?.cancelled) {
          return { ok: false, cancelled: true, method: 'android-native', filename: safeName };
        }
        if (picked?.ok && picked.bytesWritten === byteSize) {
          return {
            ok: true,
            method: 'android-native',
            savedPath: picked.displayPath || picked.uri || safeName,
            filename: safeName,
          };
        }
      } catch {
        // Fall through to failure notice
      }

      return {
        ok: false,
        method: 'android-native',
        filename: safeName,
        error:
          'ذخیره فایل JSON در حافظه عمومی اندروید تأیید نشد. لطفاً دسترسی حافظه یا نسخه اپلیکیشن را بررسی کنید.',
      };
    } catch (err) {
      return {
        ok: false,
        method: 'android-native',
        filename: safeName,
        error: err instanceof Error ? err.message : 'خطا در ذخیره فایل روی اندروید.',
      };
    }
  }

  // Web Browser download
  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
    const blob = new Blob([jsonText], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
    return { ok: true, method: 'browser-download', filename: safeName };
  }

  return {
    ok: false,
    method: 'browser-download',
    filename: safeName,
    error: 'محیط دانلود فایل در دسترس نیست.',
  };
}
