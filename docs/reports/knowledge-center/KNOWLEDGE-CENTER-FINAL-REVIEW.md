# گزارش بازبینی نهایی (Final Review) و تحویل به GitHub

- **تاریخ بازبینی:** 2026-12-08
- **وضعیت آمادگی زیرساخت برای ورود بسته‌های آموزشی واقعی:** **آماده برای بررسی و Merge (مشروط به تست بصری/دستی ویندوز و اندروید و ثبت دستی Pull Request)**

---

## ۱. چک‌لیست بازبینی نهایی (Verification Checklist)

- [x] **بند A:** پشتیبان‌گیری دوحالته (`personal` و `full`) + پیش‌نمایش Dry-Run + بازیابی اتمی با ۳ سیاست تعارض (`skip`, `overwrite`, `keep-both`)
- [x] **بند B:** حذف خطر Split-Brain + تشخیص و ادغام ایمن `localStorage` → `IndexedDB` + پرتاب صریح `QuotaExceededError`
- [x] **بند C:** اعتبارسنجی سخت‌گیرانه JSON با مسیر دقیق خطا + منع بسته خالی، حوزه‌های `coming-soon`، تداخل بین‌بسته‌ای و ارجاعات شکسته
- [x] **بند D:** پیش‌نمایش Diff و هشدار Downgrade پیش از جایگزینی + تأییدیه اثر حذف + حفظ کامل یادداشت‌ها و مدیریت ارجاعات یتیم
- [x] **بند E:** استقلال ۱۰۰ درصدی ماژول (حذف وابستگی به `platformBridge.ts` و `src/db/database.ts`) + دست‌نخوردگی `HelpCenterView.tsx`
- [x] **بند F:** فیلتر دوره (`courseId`)، کلید فصل مقید به دوره (`courseId::chapterId`)، جست‌وجو در جداول/نمودارها/فرمول‌ها، نرمال‌سازی فارسی/عربی/نیم‌فاصله
- [x] **بند G:** همگام‌سازی نوار کناری درس‌خوان، پنهان‌سازی بخش‌های خالی، بستن منوی نشانه با `Escape`/کلیک بیرون، نمودار دوناتی SVG واقعی، همگام‌سازی `GlossaryView` و اتصال اصطلاح شخصی به درس‌ها
- [x] **بند H:** نمایش استاندارد فرمول‌های محاسباتی LTR ایزوله درون متن فارسی RTL (`FormulaBlockView` و `InlineFormulaText`)
- [x] **بند I:** ارتقای غیرمخرب `daftar_fani_knowledge_center_v1` به `v2` (`meta` store)، مدیریت `blocking`/`terminated`/`close`، ثبت تک‌تراکنشی ضددوباره‌شماری سابقه مطالعه
- [x] **بند J:** ذخیره چندپلتفرمی JSON در `fileTransfer.ts` (وب، ویندوز Electron، اندروید Capacitor)
- [x] **آزمون‌ها:** ۱۵/۱۵ گروه آزمون `verify-knowledge-center.ts` + `tsc --noEmit` + `vite build` + تمامی ۵ سوئیت رگرسیون هسته + HTTP 200 زنده
- [x] **مستندسازی:** تمام ۹ سند فنی درون `docs/reports/knowledge-center/` تهیه شد.

---

## ۲. محدودیت‌های باقی‌مانده و اقلام خارج از دسترس محیط اجرا (گزارش صادقانه)

1. **عدم دسترسی نوشتن به GitHub در کانتینر اجرا:** در این محیط پوشه `.git` و اعتبارنامه‌های `GITHUB_TOKEN`/`SSH`/`gh` وجود ندارد. بنابراین ایجاد شاخه `feature/knowledge-center-hardening`، ثبت Commitها، Push به GitHub و ساخت Pull Request از داخل کانتینر امکان‌پذیر نبود و شاخه `main` روی GitHub دست‌نخورده باقی ماند.
2. **تست واقعی ویندوز (Electron EXE) و اندروید (Capacitor APK):** این محیط لینوکس است و صرفاً کد ذخیره بومی (`desktopBridge.saveFile` و `SafDocumentSaver`/`Filesystem`) مطابق قراردادهای پروژه پیاده‌سازی و کامپایل شده؛ اجرای عملی روی ویندوز و اندروید در محیط کاربری انجام شود.
3. **تست تعاملی بصری مرورگر:** مرورگر GUI انسانی در کانتینر وجود ندارد؛ بازبینی چشمی کوتاه فرمول‌های LTR، نمودار دوناتی و مودال‌ها در پیش‌نمایش توصیه می‌شود.

---

## ۳. دستورالعمل گام‌به‌گام ثبت شاخه و Pull Request روی GitHub (توسط مالک مخزن)

پس از همگام‌سازی فایل‌ها در کپی محلی مخزن `forog1980-star/Daftar-Fani-Golzar-App`:

```bash
git checkout main
git pull origin main
git checkout -b feature/knowledge-center-hardening

git status
git add src/modules/knowledge-center/ scripts/verify-knowledge-center.ts docs/reports/knowledge-center/
git commit -m "feat(knowledge): harden Knowledge Center storage, validation, restore, search, formulas, and docs"
git push -u origin feature/knowledge-center-hardening
```

سپس در GitHub یک Pull Request از شاخه `feature/knowledge-center-hardening` به شاخه `main` باز کرده و گزارش‌های پوشه `docs/reports/knowledge-center/` را ضمیمه بررسی قرار دهید.
