# گزارش آزمون‌های فنی، رگرسیون و محیط‌های بررسی‌شده

- **تاریخ اجرا:** 2026-12-08
- **نحوه اجرا:** تمامی آزمون‌های خودکار با پایگاه داده شبیه‌سازی‌شده در حافظه (`fake-indexeddb/auto`) و `localStorage` مجازی اجرا شدند؛ هیچ داده واقعی کاربر، پایگاه داده اصلی یا Supabase دست‌کاری نشد.

---

## ۱. جدول نتایج واقعی آزمون‌های اجراشده

| ردیف | دستور اجراشده | نتیجه | جزئیات واقعی خروجی |
| --- | --- | --- | --- |
| ۱ | `npx tsx scripts/verify-knowledge-center.ts` | **PASS (خروج 0)** | **۱۵ از ۱۵ گروه آزمون موفق:** مرزهای فاز ۱، استقلال معماری در هر ۱۴ فایل، اعتبارسنجی سخت‌گیرانه JSON، تداخل بین‌بسته‌ای و بسته داخلی، جست‌وجوی عربی/نیم‌فاصله + فیلتر دوره/فصل مقید + جداول/نمودارها/فرمول‌ها، مقایسه نسخه و تشخیص Downgrade، اثر حذف بدون آسیب به یادداشت کاربر، خروجی دوحالته `personal`/`full`، بازیابی اتمی با هر ۳ سیاست (`skip`/`keep-both`/`overwrite`)، شبیه‌سازی `localStorage` fallback و خطای `QUOTA_EXCEEDED`، ادغام ایمن Split-Brain به IndexedDB با تأیید پس از Commit، و مرز حریم خصوصی لینک‌های جست‌وجوی آنلاین. |
| ۲ | `npm run lint` (`tsc --noEmit`) | **PASS (خروج 0)** | بدون هیچ خطای TypeScript در کل پروژه. |
| ۳ | `npm run build` (`compile_applet` / Vite build) | **PASS (خروج 0)** | بیلد کامل تولیدی موفق بدون خطای باندلینگ یا ایمپورت. |
| ۴ | `npm run test:navigation` | **PASS (خروج 0)** | `Navigation history verification passed (11 scenarios).` |
| ۵ | `npm run test:budget-tracking` | **PASS (خروج 0)** | بررسی کامل ماژول پیگیری بودجه بدون رگرسیون. |
| ۶ | `npm run test:integrity-dossier` | **PASS (خروج 0)** | `ALL SECTION 11 INTEGRITY, DOSSIER, STATEMENT & FORM BUILDER CHECKS PASSED (7/7).` |
| ۷ | `npm run test:storage-backup` | **PASS (خروج 0)** | `ALL DESKTOP STORAGE, ROLLING BACKUP & README CHECKS PASSED (7/7 suites).` |
| ۸ | `npm run test:ota-exports` | **PASS (خروج 0)** | `ALL OTA, EXPORT & ZERO-SAMPLE VERIFICATION CHECKS PASSED (8/8 suites).` |
| ۹ | بررسی زنده سرور توسعه روی پورت 3000 (`curl`) | **PASS (HTTP 200)** | `ROOT_HTTP=200` برای `http://localhost:3000/` و `KC_MODULE_HTTP=200` برای `src/modules/knowledge-center/index.ts`. |

---

## ۲. خطاهای کشف‌شده و اصلاح‌شده حین آزمون واقعی

1. **مسیر گزارش خطای ناسازگاری عنوان فصل:** آزمون #5 نشان داد خطای دو عنوان متفاوت برای یک `chapterId` زیر مسیر `lessons[i].chapterId` گزارش می‌شد که برای دقت بیشتر به `lessons[i].chapterTitle` اصلاح شد.
2. **هم‌خوانی `packMeta` در پشتیبان شخصی:** آزمون #10 نشان داد `exportKnowledgeWorkspaceSnapshot('personal')` فیلد سبک `packMeta` را درج نمی‌کرد؛ تابع اصلاح شد تا فراداده سبک بسته‌ها در هر دو حالت `personal` و `full` ثبت شود (و محتوای کامل `importedPacks` فقط در حالت `full`).
3. **قفل شدن `indexedDB.deleteDatabase` هنگام Reset در آزمون:** کشف شد `resetKnowledgeStorageHandle()` اتصال فعال `IDBPDatabase` را نمی‌بست؛ با نگهداری `activeDbInstance` و فراخوانی `close()` هنگام Reset یا رویداد `blocking()`، قفل به‌طور کامل برطرف شد و هر ۱۵ گروه آزمون با خروج `0` پاس شدند.

---

## ۳. وضعیت صادقانه محیط‌های تست‌شده و تست‌نشده

| محیط / سناریو | وضعیت | توضیح شفاف |
| --- | --- | --- |
| Node.js + `fake-indexeddb` + حافظه محلی شبیه‌سازی‌شده (منطق کامل ماژول) | **تست‌شده (PASS)** | ۱۵ گروه آزمون جامع + تمام آزمون‌های رگرسیون هسته. |
| کامپایل TypeScript + بیلد Vite + سرویس زنده HTTP روی پورت 3000 | **تست‌شده (PASS)** | `tsc --noEmit`, `vite build`, HTTP 200. |
| آزمون تعاملی دستی مرورگر دسکتاپ/موبایل (کلیک واقعی روی DOM و بررسی بصری RTL/LTR) | **تست‌نشده در این محیط** | در کانتینر فعلی مرورگر GUI انسانی برای کلیک تعاملی و بررسی بصری وجود ندارد؛ نیازمند بررسی کوتاه کاربر در پیش‌نمایش است. |
| بیلد و اجرای واقعی نسخه ویندوز (Electron EXE + `desktopBridge.saveFile`) | **تست‌نشده** | محیط فعلی لینوکس است و بیلد/اجرای ویندوز EXE و دیالوگ ذخیره ویندوز در این کانتینر اجرا نشده است. |
| بیلد و اجرای واقعی نسخه اندروید (Capacitor APK + `SafDocumentSaver` / `Filesystem`) | **تست‌نشده** | SDK/Emulator اندروید در این کانتینر موجود نیست و ذخیره بومی اندروید فقط از نظر ساختار کد و قرارداد پلاگین تطبیق داده شده است. |
