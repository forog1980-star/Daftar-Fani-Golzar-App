# راهنمای فنی ماژول «مرکز دانش و آموزش دفتر فنی»

این راهنما مرجع مهندسی ساختار ماژول مستقل `src/modules/knowledge-center/`، نحوه پشتیبان‌گیری/بازیابی و استاندارد ورود بسته‌های محتوایی JSON است.

---

## ۱. ساختار فایل‌های ماژول

```text
src/modules/knowledge-center/
├── index.ts                          # نقطه ورود (Barrel Loader) متصل به HelpCenterView.tsx
├── types.ts                          # قراردادهای داده‌ای درس، فرمول، بسته، پشتیبان و بازیابی
├── registry.ts                       # رجیستری ۷ حوزه، اعتبارسنجی سخت‌گیرانه JSON، Diff و Delete Impact
├── storage.ts                        # موتور Local-First ایزوله (IndexedDB v2 + Fallback + Split-Brain + Restore)
├── searchEngine.ts                   # جست‌وجوی فارسی/عربی/نیم‌فاصله + فیلتر موضوع/دوره/فصل + جداول/نمودارها/فرمول‌ها
├── onlineSearch.ts                   # تشخیص مستقل پلتفرم + لینک‌های جست‌وجوی آنلاین با مرز حریم خصوصی
├── fileTransfer.ts                   # ذخیره چندپلتفرمی JSON (Web / Electron / Android Capacitor)
└── components/
    ├── KnowledgeCenterView.tsx       # پوسته اصلی، سلامت حافظه، جست‌وجوی پیشرفته و مدیریت نماها
    ├── LessonReaderView.tsx          # درس‌خوان چندبخشی، فهرست خودکار، نمودار SVG Donut و نشانه مطالعه
    ├── FormulaBlockView.tsx          # رندر ایزوله LTR فرمول‌های محاسباتی درون متن فارسی RTL
    ├── GlossaryView.tsx              # واژه‌نامه تخصصی + ثبت اصطلاحات شخصی متصل به درس‌ها
    ├── NotesAndStudyView.tsx         # یادداشت‌ها، علاقه‌مندی‌ها، نشانه‌ها، سابقه، Export دوحالته و Atomic Restore
    ├── ContentPackManagerModal.tsx   # بارگذاری، مقایسه نسخه، جایگزینی امن و حذف آگاهانه بسته‌های JSON
    └── OnlineSearchBar.tsx           # نوار دسترسی مستقیم به جست‌وجوی آنلاین (Google / ChatGPT)
```

---

## ۲. راهنمای پشتیبان‌گیری (Export) و بازیابی امن (Atomic Restore)

از تب **«یادداشت‌ها و مطالعه»** در مرکز دانش:
1. **پشتیبان فضای شخصی (`personal`):** یادداشت‌ها، علاقه‌مندی‌ها، نشانه‌ها، سابقه مطالعه، اصطلاحات شخصی و فراداده سبک بسته‌های نصب‌شده (`packMeta`) را در یک فایل JSON سبک ذخیره می‌کند.
2. **پشتیبان کامل مرکز دانش (`full`):** علاوه بر فضای شخصی، محتوای کامل بسته‌های JSON نصب‌شده (`importedPacks`) را نیز در فایل پشتیبان قرار می‌دهد.
3. **بازیابی از پشتیبان (`Restore`):** پس از انتخاب فایل JSON، ابتدا پیش‌نمایش Dry-Run (تعداد موارد جدید، تکراری، متعارض و نامعتبر) نمایش داده می‌شود. پس از انتخاب سیاست برخورد با تعارض (`حفظ فعلی` | `نگهداری هر دو نسخه` | `جایگزینی با پشتیبان`) و تأیید کاربر، عملیات به‌صورت اتمی اجرا می‌شود.

---

## ۳. استاندارد بسته‌های محتوایی JSON (`schemaVersion: "1.0"`)

برای دریافت قالب خام خالی می‌توانید از دکمه **«دانلود قالب خالی JSON (Schema)»** در پنجره مدیریت بسته‌ها استفاده کنید. الزامات کلیدی پذیرش بسته:
- `schemaVersion` دقیقاً برابر `"1.0"` باشد.
- `packId` فقط شامل حروف لاتین، عدد، `.`، `-` یا `_` باشد و با بسته‌های داخلی تداخل نداشته باشد.
- `domainId` در نسخه فعلی یکی از دو حوزه فعال `"budget-training"` یا `"planning-training"` باشد.
- `contentVersion` دارای قالب معتبر (مثل `"1.0.0"`) و `lastReviewedAt` دارای قالب تاریخ معتبر (`YYYY-MM-DD` یا `۱۴۰۵/۰۱/۱۵`) باشد.
- `lessons` غیرخالی باشد؛ هر درس دارای `contentId` یکتا (درون بسته و میان بسته‌ها)، `lessonId`, `title`, `chapterId`, `chapterTitle` سازگار در هر دوره و ارجاعات معتبر (`termIds`, `relatedLessonIds`) باشد.
- فرمول‌های محاسباتی می‌توانند در آرایه اختیاری `formulas` هر درس (شامل `title`, `expression`, `variables`, `exampleCalculation`, `note`) ثبت شوند تا به‌صورت ایزوله LTR نمایش داده شوند.

---

## ۴. فهرست گزارش‌های فنی پوشه `docs/reports/knowledge-center/`

1. `KNOWLEDGE-CENTER-INITIAL-AUDIT.md` — ممیزی اولیه و موجودی مبنا
2. `KNOWLEDGE-CENTER-TECHNICAL-DESIGN.md` — طراحی فنی بندهای A تا J
3. `KNOWLEDGE-CENTER-RECOVERY-POINT.md` — نقطه بازیابی و راهنمای Rollback
4. `KNOWLEDGE-CENTER-IMPLEMENTATION-REPORT.md` — گزارش پیاده‌سازی و جدول قبل/بعد
5. `KNOWLEDGE-CENTER-TEST-REPORT.md` — نتایج واقعی آزمون‌ها و مرز محیط‌های تست‌شده
6. `KNOWLEDGE-CENTER-SECURITY-AND-DATA-INTEGRITY.md` — امنیت، جداسازی و حریم خصوصی
7. `KNOWLEDGE-CENTER-FINAL-REVIEW.md` — بازبینی نهایی و دستور ثبت Pull Request
8. `KNOWLEDGE-CENTER-CHANGELOG.md` — تاریخچه تغییرات نسخه‌دار
9. `README.md` — همین سند راهنما
