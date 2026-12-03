import fs from 'fs';
import path from 'path';

const projectRoot = process.cwd();
const androidResSrc = path.join(projectRoot, 'build-resources', 'android-res');
const androidResDest = path.join(projectRoot, 'android', 'app', 'src', 'main', 'res');
const androidManifestPath = path.join(projectRoot, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const stringsXmlPath = path.join(androidResDest, 'values', 'strings.xml');
const colorsXmlPath = path.join(androidResDest, 'values', 'ic_launcher_background.xml');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

if (!fs.existsSync(androidResDest)) {
  console.error('Android project not initialized yet. Run: npx cap add android');
  process.exit(1);
}

// 1. Copy generated launcher icons, adaptive foregrounds, and splash screen
copyRecursive(androidResSrc, androidResDest);

// 2. Ensure adaptive icon background matches emblem cream (#F7F3E9)
fs.mkdirSync(path.join(androidResDest, 'values'), { recursive: true });
fs.writeFileSync(
  colorsXmlPath,
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#F7F3E9</color>
</resources>
`,
  'utf8'
);

// 3. Ensure Persian app name in strings.xml
if (fs.existsSync(stringsXmlPath)) {
  let stringsXml = fs.readFileSync(stringsXmlPath, 'utf8');
  stringsXml = stringsXml
    .replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">دفتر فنی گلزار</string>')
    .replace(
      /<string name="title_activity_main">[^<]*<\/string>/,
      '<string name="title_activity_main">دفتر فنی اداره گلزار شهدا</string>'
    );
  fs.writeFileSync(stringsXmlPath, stringsXml, 'utf8');
}

// 4. Enable RTL layout, hardware acceleration, legacy external fallback (API 29), and File/APK permissions
if (fs.existsSync(androidManifestPath)) {
  let manifest = fs.readFileSync(androidManifestPath, 'utf8');
  if (!manifest.includes('android:supportsRtl')) {
    manifest = manifest.replace('<application', '<application\n        android:supportsRtl="true"');
  }
  if (!manifest.includes('android:hardwareAccelerated')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:hardwareAccelerated="true"'
    );
  }
  if (!manifest.includes('android:requestLegacyExternalStorage')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:requestLegacyExternalStorage="true"'
    );
  }

  const requiredPermissions = [
    {
      check: 'android.permission.REQUEST_INSTALL_PACKAGES',
      xml: '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
    },
    {
      check: 'android.permission.READ_EXTERNAL_STORAGE',
      xml: '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    },
    {
      check: 'android.permission.WRITE_EXTERNAL_STORAGE',
      xml: '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
    },
  ];
  for (const perm of requiredPermissions) {
    if (!manifest.includes(perm.check)) {
      manifest = manifest.replace('</manifest>', `${perm.xml}\n</manifest>`);
    }
  }
  fs.writeFileSync(androidManifestPath, manifest, 'utf8');
}

// 4b. Expand FileProvider XML paths so APK and document sharing never fail across Android OEMs
const filePathsXmlPath = path.join(androidResDest, 'xml', 'file_paths.xml');
fs.mkdirSync(path.dirname(filePathsXmlPath), { recursive: true });
fs.writeFileSync(
  filePathsXmlPath,
  `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="external_files_root" path="." />
    <external-files-path name="app_external_files" path="." />
    <files-path name="app_internal_files" path="." />
    <cache-path name="app_cache_files" path="." />
    <external-cache-path name="app_external_cache" path="." />
</paths>
`,
  'utf8'
);

// 4c. Inject native Scoped Storage (MediaStore API 29+) + Storage Access Framework (SAF) bridge plugin
function findMainActivityFile(javaRootDir) {
  if (!fs.existsSync(javaRootDir)) return null;
  const stack = [javaRootDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name === 'MainActivity.java') {
        return fullPath;
      }
    }
  }
  return null;
}

const androidJavaRoot = path.join(projectRoot, 'android', 'app', 'src', 'main', 'java');
let mainActivityPath = findMainActivityFile(androidJavaRoot);
let appJavaPackage = 'ir.golzar.daftarfani';

if (mainActivityPath && fs.existsSync(mainActivityPath)) {
  const existingMain = fs.readFileSync(mainActivityPath, 'utf8');
  const pkgMatch = existingMain.match(/^\s*package\s+([a-zA-Z0-9_.]+)\s*;/m);
  if (pkgMatch) {
    appJavaPackage = pkgMatch[1];
  }
} else {
  mainActivityPath = path.join(
    androidJavaRoot,
    ...appJavaPackage.split('.'),
    'MainActivity.java'
  );
  fs.mkdirSync(path.dirname(mainActivityPath), { recursive: true });
  fs.writeFileSync(
    mainActivityPath,
    `package ${appJavaPackage};

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {}
`,
    'utf8'
  );
}

const safPluginPath = path.join(path.dirname(mainActivityPath), 'SafDocumentSaverPlugin.java');
const safPluginJava = `package ${appJavaPackage};

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

@CapacitorPlugin(
    name = "SafDocumentSaver",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.WRITE_EXTERNAL_STORAGE,
                Manifest.permission.READ_EXTERNAL_STORAGE
            },
            alias = "publicStorage"
        )
    }
)
public class SafDocumentSaverPlugin extends Plugin {

    private static String sanitizeFileName(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "daftar-fani-export.bin";
        }
        String cleaned = raw.trim().replaceAll("[/\\\\\\\\:*?\\"<>|]", "_");
        return cleaned.isEmpty() ? "daftar-fani-export.bin" : cleaned;
    }

    private static String sanitizeSubdir(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "DaftarFaniGolzar";
        }
        String cleaned = raw.trim().replaceAll("[^a-zA-Z0-9_-]", "");
        return cleaned.isEmpty() ? "DaftarFaniGolzar" : cleaned;
    }

    private static String sanitizeMimeType(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "application/octet-stream";
        }
        String trimmed = raw.trim();
        int semi = trimmed.indexOf(';');
        if (semi > 0) {
            trimmed = trimmed.substring(0, semi).trim();
        }
        return trimmed.isEmpty() ? "application/octet-stream" : trimmed;
    }

    private static byte[] decodeBase64Payload(String base64Data) {
        if (base64Data == null || base64Data.isEmpty()) {
            return null;
        }
        String clean = base64Data;
        int commaIdx = clean.indexOf(',');
        if (commaIdx >= 0 && clean.substring(0, commaIdx).contains("base64")) {
            clean = clean.substring(commaIdx + 1);
        }
        return Base64.decode(clean, Base64.DEFAULT);
    }

    private static String queryDisplayName(ContentResolver resolver, Uri uri, String fallbackName) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {
            // Fall back to expected file name
        }
        return fallbackName;
    }

    private static long queryColumnSize(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.SIZE }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (idx >= 0 && !cursor.isNull(idx)) {
                    return cursor.getLong(idx);
                }
            }
        } catch (Exception ignored) {
            // Fall back to stream readback check
        }
        return -1L;
    }

    private static long countReadableBytes(ContentResolver resolver, Uri uri) {
        byte[] buffer = new byte[16384];
        long total = 0L;
        try (InputStream is = resolver.openInputStream(uri)) {
            if (is == null) {
                return -1L;
            }
            int read;
            while ((read = is.read(buffer)) != -1) {
                total += read;
            }
            return total;
        } catch (Exception ignored) {
            return -1L;
        }
    }

    private static boolean verifyUriWrittenBytes(ContentResolver resolver, Uri uri, long expectedLength) {
        long readBack = countReadableBytes(resolver, uri);
        if (readBack != expectedLength) {
            return false;
        }
        long reported = queryColumnSize(resolver, uri);
        return reported < 0 || reported == expectedLength;
    }

    private JSObject tryInsertMediaStore(
        ContentResolver resolver,
        Uri collectionUri,
        String relativeDir,
        String displayName,
        String mimeType,
        byte[] bytes
    ) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);

        Uri inserted = null;
        try {
            inserted = resolver.insert(collectionUri, values);
            if (inserted == null) {
                return null;
            }
            try (OutputStream os = resolver.openOutputStream(inserted, "w")) {
                if (os == null) {
                    resolver.delete(inserted, null, null);
                    return null;
                }
                os.write(bytes);
                os.flush();
            }

            ContentValues readyValues = new ContentValues();
            readyValues.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(inserted, readyValues, null, null);

            if (!verifyUriWrittenBytes(resolver, inserted, bytes.length)) {
                resolver.delete(inserted, null, null);
                return null;
            }

            String actualName = queryDisplayName(resolver, inserted, displayName);
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("uri", inserted.toString());
            out.put("displayName", actualName);
            out.put("displayPath", relativeDir + "/" + actualName);
            out.put("bytesWritten", (long) bytes.length);
            out.put("expectedBytes", (long) bytes.length);
            out.put("method", "mediastore-scoped");
            out.put("apiLevel", Build.VERSION.SDK_INT);
            return out;
        } catch (Exception ignored) {
            if (inserted != null) {
                try {
                    resolver.delete(inserted, null, null);
                } catch (Exception ignoredDelete) {
                    // Best-effort cleanup of failed MediaStore row
                }
            }
            return null;
        }
    }

    private File resolveUniqueLegacyFile(File targetDir, String safeName) {
        File candidate = new File(targetDir, safeName);
        if (!candidate.exists()) {
            return candidate;
        }
        int dot = safeName.lastIndexOf('.');
        String stem = dot > 0 ? safeName.substring(0, dot) : safeName;
        String ext = dot > 0 ? safeName.substring(dot) : "";
        return new File(targetDir, stem + "_" + System.currentTimeMillis() + ext);
    }

    private void writeLegacyPublicDocument(PluginCall call, byte[] bytes, String safeName, String safeSubdir, String mimeType) {
        File[] roots = new File[] {
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        };
        String[] rootLabels = new String[] {
            Environment.DIRECTORY_DOCUMENTS,
            Environment.DIRECTORY_DOWNLOADS
        };

        for (int i = 0; i < roots.length; i++) {
            File baseRoot = roots[i];
            if (baseRoot == null) continue;
            File appDir = new File(baseRoot, safeSubdir);
            if (!appDir.exists() && !appDir.mkdirs()) {
                continue;
            }
            File outFile = resolveUniqueLegacyFile(appDir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                fos.write(bytes);
                fos.flush();
                fos.getFD().sync();
            } catch (Exception ignored) {
                if (outFile.exists()) {
                    outFile.delete();
                }
                continue;
            }

            if (outFile.exists() && outFile.length() == bytes.length) {
                MediaScannerConnection.scanFile(
                    getContext(),
                    new String[] { outFile.getAbsolutePath() },
                    new String[] { mimeType },
                    null
                );
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("uri", Uri.fromFile(outFile).toString());
                res.put("displayName", outFile.getName());
                res.put("displayPath", rootLabels[i] + "/" + safeSubdir + "/" + outFile.getName());
                res.put("bytesWritten", outFile.length());
                res.put("expectedBytes", (long) bytes.length);
                res.put("method", "legacy-documents");
                res.put("apiLevel", Build.VERSION.SDK_INT);
                call.resolve(res);
                return;
            }
            if (outFile.exists()) {
                outFile.delete();
            }
        }

        JSObject fail = new JSObject();
        fail.put("ok", false);
        fail.put("needsPicker", true);
        fail.put("apiLevel", Build.VERSION.SDK_INT);
        fail.put("error", "نوشتن مستقیم در پوشه Documents/Download روی این نسخه اندروید ممکن نشد؛ انتخابگر پوشه (SAF) پیشنهاد می‌شود.");
        call.resolve(fail);
    }

    @PluginMethod
    public void saveToPublicDocuments(PluginCall call) {
        String safeName = sanitizeFileName(call.getString("fileName"));
        String safeSubdir = sanitizeSubdir(call.getString("subdir"));
        String mimeType = sanitizeMimeType(call.getString("mimeType"));
        boolean preferDownloads = Boolean.TRUE.equals(call.getBoolean("preferDownloads", false));

        byte[] bytes;
        try {
            bytes = decodeBase64Payload(call.getString("base64Data"));
        } catch (OutOfMemoryError | IllegalArgumentException ex) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "داده‌های فایل برای ذخیره در حافظه گوشی قابل پردازش نیست: " + ex.getMessage());
            call.resolve(fail);
            return;
        }
        if (bytes == null) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "محتوای فایل خالی است.");
            call.resolve(fail);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = getContext().getContentResolver();
            Uri filesUri = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            Uri downloadsUri = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            String docsRel = Environment.DIRECTORY_DOCUMENTS + "/" + safeSubdir;
            String dlRel = Environment.DIRECTORY_DOWNLOADS + "/" + safeSubdir;

            JSObject saved = preferDownloads
                ? tryInsertMediaStore(resolver, downloadsUri, dlRel, safeName, mimeType, bytes)
                : tryInsertMediaStore(resolver, filesUri, docsRel, safeName, mimeType, bytes);

            if (saved == null) {
                saved = preferDownloads
                    ? tryInsertMediaStore(resolver, filesUri, docsRel, safeName, mimeType, bytes)
                    : tryInsertMediaStore(resolver, downloadsUri, dlRel, safeName, mimeType, bytes);
            }

            // Retry with a timestamped name if an orphaned file from a prior install conflicted
            if (saved == null) {
                int dot = safeName.lastIndexOf('.');
                String uniqueName =
                    (dot > 0 ? safeName.substring(0, dot) : safeName)
                    + "_"
                    + System.currentTimeMillis()
                    + (dot > 0 ? safeName.substring(dot) : "");
                saved = tryInsertMediaStore(resolver, downloadsUri, dlRel, uniqueName, mimeType, bytes);
                if (saved == null) {
                    saved = tryInsertMediaStore(resolver, filesUri, docsRel, uniqueName, mimeType, bytes);
                }
            }

            if (saved != null) {
                call.resolve(saved);
                return;
            }

            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("needsPicker", true);
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "محدودیت Scoped Storage مانع ثبت مستقیم فایل شد؛ پنجره انتخاب پوشه (SAF) آماده اجراست.");
            call.resolve(fail);
            return;
        }

        boolean hasWritePerm =
            getPermissionState("publicStorage") == PermissionState.GRANTED
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;

        if (!hasWritePerm) {
            requestPermissionForAlias("publicStorage", call, "legacyStoragePermissionCallback");
            return;
        }

        writeLegacyPublicDocument(call, bytes, safeName, safeSubdir, mimeType);
    }

    @PermissionCallback
    private void legacyStoragePermissionCallback(PluginCall call) {
        if (call == null) return;
        boolean hasWritePerm =
            getPermissionState("publicStorage") == PermissionState.GRANTED
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
        if (!hasWritePerm) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("needsPicker", true);
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "مجوز دسترسی به حافظه برای پوشه Documents داده نشد؛ لطفاً مسیر ذخیره را با انتخابگر فایل تعیین کنید.");
            call.resolve(fail);
            return;
        }
        byte[] bytes;
        try {
            bytes = decodeBase64Payload(call.getString("base64Data"));
        } catch (OutOfMemoryError | IllegalArgumentException ex) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "خطا در آماده‌سازی فایل: " + ex.getMessage());
            call.resolve(fail);
            return;
        }
        if (bytes == null) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "محتوای فایل خالی است.");
            call.resolve(fail);
            return;
        }
        writeLegacyPublicDocument(
            call,
            bytes,
            sanitizeFileName(call.getString("fileName")),
            sanitizeSubdir(call.getString("subdir")),
            sanitizeMimeType(call.getString("mimeType"))
        );
    }

    @PluginMethod
    public void saveWithDocumentPicker(PluginCall call) {
        String safeName = sanitizeFileName(call.getString("fileName"));
        String mimeType = sanitizeMimeType(call.getString("mimeType"));
        String base64Data = call.getString("base64Data");
        if (base64Data == null || base64Data.isEmpty()) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "محتوای فایل برای ذخیره از طریق انتخابگر پوشه خالی است.");
            call.resolve(fail);
            return;
        }

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, safeName);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                Uri initialDocumentsUri = Uri.parse(
                    "content://com.android.externalstorage.documents/document/primary%3ADocuments"
                );
                intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, initialDocumentsUri);
            } catch (Exception ignored) {
                // Optional initial folder hint
            }
        }
        startActivityForResult(call, intent, "handleSafCreateDocumentResult");
    }

    @ActivityCallback
    private void handleSafCreateDocumentResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        if (
            result == null
            || result.getResultCode() != Activity.RESULT_OK
            || result.getData() == null
            || result.getData().getData() == null
        ) {
            JSObject cancelled = new JSObject();
            cancelled.put("ok", false);
            cancelled.put("cancelled", true);
            cancelled.put("method", "saf-picker");
            cancelled.put("apiLevel", Build.VERSION.SDK_INT);
            call.resolve(cancelled);
            return;
        }

        Uri targetUri = result.getData().getData();
        String safeName = sanitizeFileName(call.getString("fileName"));
        byte[] bytes;
        try {
            bytes = decodeBase64Payload(call.getString("base64Data"));
        } catch (OutOfMemoryError | IllegalArgumentException ex) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("method", "saf-picker");
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "خطا در رمزگشایی داده خروجی: " + ex.getMessage());
            call.resolve(fail);
            return;
        }

        if (bytes == null) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("method", "saf-picker");
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "محتوای فایل خالی است.");
            call.resolve(fail);
            return;
        }

        ContentResolver resolver = getContext().getContentResolver();
        try {
            OutputStream os = resolver.openOutputStream(targetUri, "w");
            if (os == null) {
                os = resolver.openOutputStream(targetUri, "wt");
            }
            if (os == null) {
                throw new IllegalStateException("ContentResolver stream was null");
            }
            try (OutputStream stream = os) {
                stream.write(bytes);
                stream.flush();
            }

            if (!verifyUriWrittenBytes(resolver, targetUri, bytes.length)) {
                JSObject mismatch = new JSObject();
                mismatch.put("ok", false);
                mismatch.put("method", "saf-picker");
                mismatch.put("apiLevel", Build.VERSION.SDK_INT);
                mismatch.put("error", "اندازه بازخوانی‌شده پس از نوشتن در مقصد SAF با اندازه فایل اصلی مطابقت نداشت.");
                call.resolve(mismatch);
                return;
            }

            String displayName = queryDisplayName(resolver, targetUri, safeName);
            JSObject okRes = new JSObject();
            okRes.put("ok", true);
            okRes.put("uri", targetUri.toString());
            okRes.put("displayName", displayName);
            okRes.put("displayPath", displayName + " (ذخیره‌شده از طریق انتخابگر پوشه اندروید)");
            okRes.put("bytesWritten", (long) bytes.length);
            okRes.put("expectedBytes", (long) bytes.length);
            okRes.put("method", "saf-picker");
            okRes.put("apiLevel", Build.VERSION.SDK_INT);
            call.resolve(okRes);
        } catch (Exception ex) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            fail.put("method", "saf-picker");
            fail.put("apiLevel", Build.VERSION.SDK_INT);
            fail.put("error", "ذخیره فایل در مسیر انتخاب‌شده ناموفق بود: " + ex.getMessage());
            call.resolve(fail);
        }
    }
}
`;
fs.writeFileSync(safPluginPath, safPluginJava, 'utf8');

// 4d. Ensure MainActivity registers SafDocumentSaverPlugin before super.onCreate(savedInstanceState)
let mainActivitySrc = fs.readFileSync(mainActivityPath, 'utf8');
if (!mainActivitySrc.includes('SafDocumentSaverPlugin.class')) {
  const pkgLineMatch = mainActivitySrc.match(/^\s*package\s+[a-zA-Z0-9_.]+\s*;/m);
  const pkgLine = pkgLineMatch ? pkgLineMatch[0] : `package ${appJavaPackage};`;
  mainActivitySrc = `${pkgLine}

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SafDocumentSaverPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`;
  fs.writeFileSync(mainActivityPath, mainActivitySrc, 'utf8');
}

// 5. Sync Android versionName & versionCode with root package.json (and public/version.json)
const gradlePath = path.join(projectRoot, 'android', 'app', 'build.gradle');
const rootPkgPath = path.join(projectRoot, 'package.json');
const pubVersionPath = path.join(projectRoot, 'public', 'version.json');
if (fs.existsSync(gradlePath) && (fs.existsSync(rootPkgPath) || fs.existsSync(pubVersionPath))) {
  try {
    const pkgMeta = fs.existsSync(rootPkgPath)
      ? JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'))
      : null;
    const versionJson = fs.existsSync(pubVersionPath)
      ? JSON.parse(fs.readFileSync(pubVersionPath, 'utf8'))
      : null;
    const versionName = String(pkgMeta?.version || versionJson?.version || '').trim();
    const semverMatch = versionName.match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!semverMatch) {
      throw new Error(`Invalid semantic app version for Android: ${versionName || '(empty)'}`);
    }
    const major = Number.parseInt(semverMatch[1], 10);
    const minor = Number.parseInt(semverMatch[2], 10);
    const patch = Number.parseInt(semverMatch[3], 10);
    const rawRunNumber = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '1', 10);
    const buildNumber = Number.isFinite(rawRunNumber) && rawRunNumber > 0 ? rawRunNumber % 10000 : 1;
    if (
      major < 0 ||
      major > 20 ||
      minor < 0 ||
      minor > 99 ||
      patch < 0 ||
      patch > 99 ||
      buildNumber < 1 ||
      buildNumber > 9999
    ) {
      throw new Error(
        `Android version/build values are outside the supported range: ${versionName}, build ${buildNumber}`
      );
    }

    // Reserve four digits for the CI build number so versionCode advances on every build
    // and Capacitor clears any previously persisted OTA bundle path when core APK updates.
    const versionCode = major * 100000000 + minor * 1000000 + patch * 10000 + buildNumber;
    if (versionCode > 2100000000) {
      throw new Error(`Android versionCode exceeds the Android limit: ${versionCode}`);
    }

    let gradle = fs.readFileSync(gradlePath, 'utf8');
    const beforeGradle = gradle;
    gradle = gradle
      .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
      .replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);
    if (gradle === beforeGradle) {
      throw new Error('Android Gradle versionCode/versionName fields were not found.');
    }
    fs.writeFileSync(gradlePath, gradle, 'utf8');
    console.log(`Android version metadata set: ${versionName} (versionCode ${versionCode})`);
  } catch (error) {
    console.error('Android version metadata preparation failed:', error);
    process.exit(1);
  }
}

console.log(
  'Android adaptive icons, Persian strings, permissions, FileProvider paths, SafDocumentSaverPlugin (MediaStore + SAF), version metadata, hardware acceleration, and RTL manifest configured successfully.'
);
