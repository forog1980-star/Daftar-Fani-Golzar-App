# گزارش پیاده‌سازی اصلاحات مرکز دانش و آموزش دفتر فنی

- **تاریخ:** 2026-12-08
- **دامنه تغییرات:** صرفاً پوشه مستقل `src/modules/knowledge-center/`، اسکریپت آزمون `scripts/verify-knowledge-center.ts` و گزارش‌های `docs/reports/knowledge-center/`.
- **فایل‌های دست‌نخورده هسته:** `src/components/help/HelpCenterView.tsx` (SHA-256 دقیقاً یکسان: `a50a4e25...`)، `src/db/database.ts`، `src/utils/platformBridge.ts`، `package.json`، `bun.lock`، پوشه `electron/` و تنظیمات Supabase.

---

## ۱. جدول مقایسه قبل و بعد فایل‌ها

| فایل | وضعیت | خطوط قبل → بعد | حجم قبل → بعد (بایت) |
| --- | --- | --- | --- |
| `src/modules/knowledge-center/types.ts` | ویرایش‌شده | 236 → 375 | 5,466 → 9,009 |
| `src/modules/knowledge-center/onlineSearch.ts` | ویرایش‌شده (مستقل‌سازی کامل) | 118 → 196 | 3,947 → 6,466 |
| `src/modules/knowledge-center/fileTransfer.ts` | **فایل جدید** | 0 → 221 | 0 → 7,013 |
| `src/modules/knowledge-center/storage.ts` | ویرایش‌شده (DB v2، Restore، Split-Brain) | 367 → 1,311 | 11,490 → 45,010 |
| `src/modules/knowledge-center/registry.ts` | ویرایش‌شده (Validation سخت‌گیرانه + Diff) | 671 → 1,093 | 26,200 → 41,944 |
| `src/modules/knowledge-center/searchEngine.ts` | ویرایش‌شده (Course/Chapter + Table/Chart/Formula) | 261 → 332 | 8,175 → 10,178 |
| `src/modules/knowledge-center/index.ts` | ویرایش‌شده | 65 → 101 | 1,739 → 2,805 |
| `src/modules/knowledge-center/components/FormulaBlockView.tsx` | **فایل جدید** | 0 → 128 | 0 → 4,880 |
| `src/modules/knowledge-center/components/LessonReaderView.tsx` | ویرایش‌شده | 965 → 1,141 | 45,929 → 54,135 |
| `src/modules/knowledge-center/components/GlossaryView.tsx` | ویرایش‌شده | 513 → 565 | 23,780 → 26,018 |
| `src/modules/knowledge-center/components/ContentPackManagerModal.tsx` | ویرایش‌شده | 233 → 580 | 10,070 → 25,842 |
| `src/modules/knowledge-center/components/NotesAndStudyView.tsx` | ویرایش‌شده | 515 → 964 | 22,206 → 44,359 |
| `src/modules/knowledge-center/components/KnowledgeCenterView.tsx` | ویرایش‌شده | 1,347 → 1,634 | 61,898 → 74,974 |
| `src/modules/knowledge-center/components/OnlineSearchBar.tsx` | بدون تغییر | 170 → 170 | 6,837 → 6,837 |
| `src/components/help/HelpCenterView.tsx` | **بدون تغییر (محافظت‌شده)** | 511 → 511 | 21,176 → 21,176 |
| `scripts/verify-knowledge-center.ts` | توسعه‌یافته (۱۵ گروه آزمون) | 329 → 820 | 12,925 → 32,406 |

---

## ۲. خلاصه تغییرات کلیدی به تفکیک فایل

1. **`types.ts`:** افزودن قراردادهای `KnowledgeFormulaBlock`، `KnowledgeWorkspaceSnapshot` (دوحالته `personal`/`full` با `packMeta`)، `KnowledgeRestorePreview`، `KnowledgeRestoreResult`، `KnowledgePackDiffSummary`، `KnowledgePackDeleteImpact`، `KnowledgeStorageHealth` و `KnowledgeMigrationSummary`.
2. **`onlineSearch.ts` و `fileTransfer.ts`:** حذف کامل وابستگی به `src/utils/platformBridge.ts`؛ پیاده‌سازی تشخیص مستقل پلتفرم، فراخوانی مستقیم پلاگین‌های Capacitor و ذخیره بومی JSON در ویندوز (`desktopBridge.saveFile`)، اندروید (`SafDocumentSaver`/`Filesystem`) و وب (`<a download>`).
3. **`storage.ts`:** ارتقای غیرمخرب `daftar_fani_knowledge_center_v1` به نسخه `2` با Store `meta`، بستن ایمن اتصال روی `blocking`/`terminated`/`reset`، پرتاب صریح `KnowledgeStorageError('QUOTA_EXCEEDED')`، آشتی ایمن Split-Brain (`migrateFallbackToIndexedDb`) با راستی‌آزمایی پس از Commit، ثبت تک‌تراکنشی سابقه مطالعه با پنجره ضددوباره‌شماری ۸۰۰ میلی‌ثانیه‌ای، خروجی دوحالته و بازیابی اتمی با سه سیاست تعارض (`skip`, `overwrite`, `keep-both`).
4. **`registry.ts`:** اعتبارسنجی سخت‌گیرانه JSON همراه با مسیر دقیق فیلد، بررسی `schemaVersion === '1.0'`، `contentVersion`، `lastReviewedAt`، منع حوزه‌های غیرفعال و بسته‌های خالی، جلوگیری از تداخل شناسه بین‌بسته‌ای و بازنویسی بسته داخلی، کنترل هم‌خوانی `chapterTitle` در هر دوره، راستی‌آزمایی ارجاعات داخلی و تحلیل دقیق Diff جایگزینی و اثر حذف بسته.
5. **`searchEngine.ts`:** پشتیبانی از فیلتر `courseId`، کلید فصل مقید به دوره (`courseId::chapterId`) و ایندکس کامل جداول، نمودارها و فرمول‌ها در کنار نرمال‌سازی فارسی/عربی/نیم‌فاصله.
6. **`FormulaBlockView.tsx` و `LessonReaderView.tsx`:** نمایش استاندارد فرمول‌های محاسباتی LTR درون متن RTL، رندر واقعی SVG برای نمودار دوناتی (`donut`)، همگام‌سازی خودکار فصل باز نوار کناری، نمایش پویا فقط برای بخش‌های دارای محتوا، بستن منوی نشانه با `Escape`/کلیک بیرون و ایزوله‌سازی تاریخ‌ها.
7. **`GlossaryView.tsx`، `ContentPackManagerModal.tsx`، `NotesAndStudyView.tsx` و `KnowledgeCenterView.tsx`:** همگام‌سازی `initialSelectedTermId`، اتصال اصطلاح شخصی به درس‌ها، پنل تأییدیه جایگزینی/حذف بسته، پنل پیش‌نمایش و اجرای بازیابی اتمی، مدیریت ارجاعات یتیم بدون شکستن UI، بنرهای سلامت حافظه و ادغام Split-Brain، و پاک‌سازی فیلترها و درس فعال پس از حذف بسته.
