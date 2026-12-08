# تاریخچه تغییرات ماژول مرکز دانش و آموزش دفتر فنی (Changelog)

---

## [1.1.0-hardening] - 2026-12-08

### افزوده‌شده (Added)
- **پشتیبان‌گیری دوحالته و بازیابی اتمی:** خروجی `personal` و `full` (نسخه ساختار `1.1` شامل `packMeta`)، پیش‌نمایش Dry-Run با شمارش دقیق جدید/تکراری/متعارض/نامعتبر، و اجرای اتمی Restore با ۳ سیاست `skip`، `overwrite` و `keep-both`.
- **آشتی ایمن Split-Brain:** تشخیص داده‌های معوق در `localStorage` fallback و ادغام تک‌تراکنشی در IndexedDB همراه با نسخه ایمنی پیش از ادغام و راستی‌آزمایی پس از Commit (`inspectFallbackPendingData`، `migrateFallbackToIndexedDb`).
- **ذخیره چندپلتفرمی مستقل (`fileTransfer.ts`):** پشتیبانی از Electron (`desktopBridge.saveFile`)، Android Capacitor (`SafDocumentSaver`/`Filesystem`) و Web (`<a download>`) بدون هیچ وابستگی به `platformBridge.ts`.
- **نمایش استاندارد فرمول‌های محاسباتی (`FormulaBlockView.tsx`):** کامپوننت‌های `FormulaBlockView` و `InlineFormulaText` با ایزوله‌سازی `dir="ltr"` درون متن RTL و اسکرول افقی موبایل.
- **رندر واقعی نمودار دوناتی (SVG Donut):** پشتیبانی کامل از `chartType: 'donut'` در `LessonReaderView`.
- **مقایسه نسخه و تحلیل اثر حذف (`analyzePackReplacementDiff`، `analyzePackDeleteImpact`):** پنل‌های صریح تأیید جایگزینی (با هشدار Downgrade) و تأیید حذف بسته در `ContentPackManagerModal`.
- **گزارش‌های فنی ۹گانه:** مستندسازی کامل در `docs/reports/knowledge-center/`.

### اصلاح و ارتقاشده (Changed & Fixed)
- **استقلال ۱۰۰ درصدی ماژول:** حذف ایمپورت `src/utils/platformBridge.ts` از `onlineSearch.ts` (قطع کامل وابستگی انتقالی به `src/db/database.ts`).
- **سخت‌سازی IndexedDB به نسخه `2`:** افزودن غیرمخرب Store `meta`، مدیریت `blocking`/`terminated`/`close` و ثبت تک‌تراکنشی ضددوباره‌شماری سابقه مطالعه.
- **پرتاب صریح `QuotaExceededError`:** جایگزینی بلعیدن خاموش خطای `localStorage` با `KnowledgeStorageError('QUOTA_EXCEEDED')` و نمایش اعلان خطا در UI.
- **اعتبارسنجی سخت‌گیرانه JSON:** بررسی `schemaVersion === '1.0'`، `contentVersion`، `lastReviewedAt`، منع بسته خالی و حوزه‌های غیرفعال، تداخل شناسه بین‌بسته‌ای، سازگاری عنوان فصل در هر دوره و اعتبار ارجاعات داخلی.
- **ارتقای جست‌وجو:** افزودن فیلتر `courseId`، کلید فصل مقید به دوره (`courseId::chapterId`)، ایندکس‌کردن `tables`/`charts`/`formulas` و پاک‌سازی فیلترها پس از حذف بسته.
- **اصلاحات درس‌خوان و واژه‌نامه:** همگام‌سازی خودکار فصل باز نوار کناری، حذف بخش‌های خالی از فهرست و منوی نشانه، بستن منوی نشانه با `Escape`/کلیک بیرون، همگام‌سازی `initialSelectedTermId` در `GlossaryView`، امکان اتصال اصطلاح شخصی به درس‌ها و مدیریت ایمن ارجاعات یتیم.
- **گسترش آزمون‌ها:** توسعه `scripts/verify-knowledge-center.ts` از ۶ بخش پایه به ۱۵ گروه آزمون جامع.

---

## [1.0.0] - 2026-12-08 (کمیت `11b1465`)
- پیاده‌سازی زیرساخت پایه ماژول مستقل «مرکز دانش و آموزش دفتر فنی» و اتصال حداقلی آن به `HelpCenterView.tsx` بدون محتوای ساختگی.
