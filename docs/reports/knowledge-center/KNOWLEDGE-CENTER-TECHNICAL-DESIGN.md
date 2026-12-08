# سند طراحی فنی اصلاحات و ایمن‌سازی مرکز دانش و آموزش دفتر فنی

این سند معماری اصلاحات پیاده‌سازی‌شده برای بندهای **الف تا ی (Sections A–J)** را مستند می‌کند.

---

## بند A — پشتیبان‌گیری دوحالته و بازیابی اتمی (Dual Backup & Atomic Restore)

- **قالب نسخه `1.1` (`KnowledgeWorkspaceSnapshot`):**
  - حالت `personal`: شامل `notes`, `favorites`, `bookmarks`, `history`, `customTerms` به همراه فراداده سبک بسته‌ها (`packMeta`) بدون حجم کامل درس‌ها.
  - حالت `full`: شامل تمام موارد فوق + آرایه کامل `importedPacks`.
- **پیش‌نمایش پیش از اجرا (`previewKnowledgeBackupRestore`):**
  - بررسی ساختار فایل، `schemaVersion` (`1.0` یا `1.1`) و اعتبار تک‌تک رکوردها (شامل اعتبارسنجی مجدد بسته‌های محتوایی در حالت `full`).
  - محاسبه دقیق تعداد موارد `جدید (newCount)`، `تکراری یکسان (duplicateCount)`، `متعارض (conflictCount)` و `نامعتبر (invalidCount)` به تفکیک هر دسته.
- **اجرای اتمی با انتخاب سیاست تعارض (`executeKnowledgeBackupRestore`):**
  - سه سیاست انتخابی کاربر بدون هیچ بازنویسی بی‌خبر: `skip` (حفظ فعلی)، `overwrite` (جایگزینی متعارض‌ها)، `keep-both` (حفظ هر دو نسخه با شناسه متمایز).
  - در IndexedDB کل عملیات درون یک تراکنش واحد `readwrite` روی تمام Storeها اجرا شده و در صورت خطا `tx.abort()` انجام می‌شود تا وضعیت قبلی دست‌نخورده باقی بماند.

---

## بند B — حذف خطر Split-Brain و مدیریت صریح `QuotaExceededError`

- معرفی کلاس خطای ساختاریافته `KnowledgeStorageError` با کدهای `QUOTA_EXCEEDED`, `STORAGE_WRITE_FAILED`, `RESTORE_FAILED`, `MIGRATION_FAILED`.
- تابع `writeFallbackState` خطای `QuotaExceededError` (و کدهای `22`/`1014`/`NS_ERROR_DOM_QUOTA_REACHED`) را هرگز نمی‌بلعد و مستقیم به UI پرتاب می‌کند.
- تابع `inspectFallbackPendingData` وجود داده‌های معوق در `daftar_fani_kc_fallback_v1` را تشخیص داده و از طریق `health.hasPendingFallbackData` به کاربر اعلان می‌دهد.
- تابع `migrateFallbackToIndexedDb`:
  1. پیش از هر تغییر، نسخه ایمنی موقت (`PRE_MERGE_BACKUP_KEY`) می‌گیرد.
  2. داده‌های fallback را در یک تراکنش اتمی بدون ایجاد تکرار با IndexedDB ادغام می‌کند.
  3. پس از پایان تراکنش، حضور واقعی تمام کلیدهای منتقل‌شده را در IndexedDB راستی‌آزمایی می‌کند و **تنها در صورت تأیید کامل** کلید fallback را پاک می‌کند.

---

## بند C — اعتبارسنجی سخت‌گیرانه بسته‌های محتوایی JSON

- بررسی دقیق `schemaVersion === '1.0'`، الگوی `packId`، قالب `contentVersion` (نسخه‌بندی عددی استاندارد)، قالب `lastReviewedAt` (تاریخ میلادی `YYYY-MM-DD` یا جلالی `YYYY/MM/DD`)، غیرخالی بودن `lessons` و مسدودسازی حوزه‌های `coming-soon` به‌صورت پیش‌فرض.
- جلوگیری از بازنویسی بسته‌های داخلی (`builtInPacks`)، جلوگیری از تکرار `contentId` درون یک بسته یا تداخل با بسته‌های نصب‌شده دیگر، کنترل یکپارچگی `chapterTitle` برای هر زوج `(courseId, chapterId)` و بررسی یکپارچگی ارجاعات داخلی (`termIds`, `relatedLessonIds`, `learningPaths.lessonContentIds`).
- گزارش تمام خطاها همراه با مسیر دقیق فیلد (`[lessons[i].field]`).

---

## بند D — جایگزینی امن، حذف آگاهانه و مدیریت ارجاعات یتیم

- توابع `compareContentVersions`، `analyzePackReplacementDiff` و `analyzePackDeleteImpact` در `registry.ts`.
- هنگام ورود بسته‌ای با `packId` تکراری، پنل مقایسه نسخه (همراه با هشدار صریح Downgrade، آمار درس‌های جدید/ویرایش‌شده/حذف‌شده و تعداد رکوردهای متأثر کاربر) نمایش داده شده و تا تأیید صریح کاربر هیچ جایگزینی انجام نمی‌شود.
- هنگام حذف بسته، پنل تأییدیه با آمار تأثیر نمایش داده می‌شود؛ **یادداشت‌ها، علاقه‌مندی‌ها، نشانه‌ها و سوابق کاربر هرگز حذف نمی‌شوند** و در UI با پیام روشن به عنوان ارجاع غیرفعالِ موقت نشان داده می‌شوند تا پس از بارگذاری مجدد بسته دوباره متصل شوند.

---

## بند E — استقلال کامل معماری

- حذف کامل ایمپورت `src/utils/platformBridge.ts` از `onlineSearch.ts` و پیاده‌سازی مستقل `detectKnowledgeRuntimePlatform` و `invokeKnowledgeCapacitorPlugin`.
- ایجاد ماژول مستقل `fileTransfer.ts` درون پوشه `knowledge-center`.
- صفر ایمپورت مستقیم یا انتقالی به `src/db/database.ts`، Supabase، یا فایل‌های هسته.

---

## بند F — ارتقای موتور جست‌وجو

- حفظ نرمال‌سازی فارسی/عربی (`ی/ي`، `ک/ك`، حذف اعراب و نرمال‌سازی نیم‌فاصله ZWNJ).
- افزودن فیلتر دوره (`courseId`) و کلید فصل مقید به دوره (`buildScopedChapterKey(courseId, chapterId)`) برای جلوگیری از تداخل فصل‌های همنام در دوره‌های مختلف.
- ایندکس‌کردن متن `tables` (عنوان، سرستون، ردیف‌ها)، `charts` (عنوان، برچسب‌ها) و `formulas` (عنوان، عبارت، نمادها، مثال محاسباتی).
- بازنشانی فیلترهای قدیمی پس از حذف بسته محتوایی.

---

## بندهای G و H — ارتقای درس‌خوان، واژه‌نامه و فرمول‌های محاسباتی LTR درون RTL

- ایجاد `FormulaBlockView.tsx` شامل دو کامپوننت `FormulaBlockView` و `InlineFormulaText` با کانتینر ایزوله `dir="ltr"` و `[unicode-bidi:isolate]`، فونت تک‌عرض و اسکرول افقی ایمن در موبایل در حالی که متن فارسی کاملاً RTL باقی می‌ماند.
- در `LessonReaderView.tsx`: همگام‌سازی خودکار فصل باز در نوار کناری با تغییر درس، پنهان‌کردن پویا بخش‌های خالی از فهرست و منوی نشانه، بستن منوی نشانه با `Escape` و کلیک بیرون، رندر واقعی SVG برای نمودار `donut`، ایزوله‌سازی LTR تاریخ‌ها و اعلان خطای بازشدن لینک مرجع.
- در `GlossaryView.tsx`: همگام‌سازی `useEffect([initialSelectedTermId])`، امکان اتصال اصطلاحات شخصی به درس‌ها و نمایش وضعیت ارجاعات یتیم.

---

## بندهای I و J — سخت‌سازی IndexedDB و خروجی چندپلتفرمی

- ارتقای غیرمخرب نسخه پایگاه داده مستقل `daftar_fani_knowledge_center_v1` از `v1` به `v2` با افزودن Store `meta` و مدیریت رویدادهای `blocking()`، `terminated()` و بستن ایمن اتصال در `resetKnowledgeStorageHandle`.
- ثبت تک‌تراکنشی و ضددوباره‌شماری `recordKnowledgeLessonVisit` (پنجره ۸۰۰ میلی‌ثانیه‌ای ضد StrictMode double-mount).
- پیاده‌سازی `saveKnowledgeJsonFile` در `fileTransfer.ts` با پشتیبانی از `window.desktopBridge.saveFile` (ویندوز Electron)، `SafDocumentSaver` / `Filesystem` (اندروید Capacitor) و `<a download>` (وب).
