# گزارش ممیزی اولیه ماژول مرکز دانش و آموزش دفتر فنی

- **پروژه:** نرم‌افزار دفتر فنی گلزار شهدا (`forog1980-star/Daftar-Fani-Golzar-App`)
- **کد مبنای بررسی‌شده روی شاخه `main`:** `11b146501a20fe7ec547dacd5c28cf07ceea1126` (`feat(knowledge): add Knowledge Center module foundation`)
- **مخزن مرجع اسناد و قوانین (فقط مطالعه):** `forog1980-star/Daftar-Fani-Golzar` (آخرین کمیت خوانده‌شده: `5390c8d340b9675feb3055ba08908a6397138e43`)
- **تاریخ ممیزی:** 2026-12-08

---

## ۱. موجودی اولیه فایل‌ها پیش از اصلاحات (Baseline Inventory)

تمام ۱۴ فایل مرتبط پیش از هرگونه ویرایش بررسی و هش SHA-256 آن‌ها ثبت شد:

| فایل | خطوط | حجم (بایت) | SHA-256 (مبنا) |
| --- | ---: | ---: | --- |
| `src/modules/knowledge-center/types.ts` | 236 | 5,466 | `79ce43b0a0055200e5dac2d908900a184d5e7dd690ec74036908ed82cd616edd` |
| `src/modules/knowledge-center/registry.ts` | 671 | 26,200 | `8529a9e827a1bcb29b092fd478010ba17855bedb5503293d53a378ec1caa4d79` |
| `src/modules/knowledge-center/storage.ts` | 367 | 11,490 | `6b580accdbcef9e367cac3936a23bb2874bbe84d224f4fe9bd2c9feb03055535` |
| `src/modules/knowledge-center/searchEngine.ts` | 261 | 8,175 | `acc5edf5855dd88f538e4209775362423d03d6c56db526c273c2002616856965` |
| `src/modules/knowledge-center/onlineSearch.ts` | 118 | 3,947 | `2bc85b2de4ef8585ef1ce983fb223486821324a41f7759048101c7a1cb472eee` |
| `src/modules/knowledge-center/index.ts` | 65 | 1,739 | `5c5634836ffd54fbdccfae35d4906d3a7a22d32018331524bca450c38297b656` |
| `src/modules/knowledge-center/components/KnowledgeCenterView.tsx` | 1,347 | 61,898 | `6d617217fea3b19324ccd456018f28c6cab1469a697c19f31b497da77906b37b` |
| `src/modules/knowledge-center/components/LessonReaderView.tsx` | 965 | 45,929 | `d6dced3a4ed10d5bfc7fbbad22e10510c8a7a4f30d385a90cd4a7b98b2893a9d` |
| `src/modules/knowledge-center/components/GlossaryView.tsx` | 513 | 23,780 | `58c6849581a7b68c3e1a2617028e70c481b666f2196434981fbb94523b985a4c` |
| `src/modules/knowledge-center/components/NotesAndStudyView.tsx` | 515 | 22,206 | `ff681135b5982d957a8cb8095af564810404862b59101f973649c5c628b02d6a` |
| `src/modules/knowledge-center/components/ContentPackManagerModal.tsx` | 233 | 10,070 | `ca5cb0c623d0b4cf8b222dd2bc553c1aae851244f259bd255792add8deb3ba01` |
| `src/modules/knowledge-center/components/OnlineSearchBar.tsx` | 170 | 6,837 | `81be86d121e0b5de84ef1e2faf60406458c093bd71ecc27f0351362176aff766` |
| `src/components/help/HelpCenterView.tsx` | 511 | 21,176 | `a50a4e25e2256545330554c2782c2fabc2d23ab3459aafba530bae0167cdb37f` |
| `scripts/verify-knowledge-center.ts` | 329 | 12,925 | `100a6cb28d2b96af3cb73e279a7dafbf6595f1f53af6dde559c132bf2e304dcb` |

---

## ۲. یافته‌های ممیزی فنی و نواقص شناسایی‌شده پیش از اصلاح

1. **نبود مسیر Restore و محدودیت Export:** فقط یک Export تک‌حالته (صرفاً داده‌های شخصی) وجود داشت و هیچ مکانیسمی برای پیش‌نمایش (Dry-Run)، انتخاب سیاست تعارض، بازیابی اتمی و تهیه پشتیبان کامل (شامل بسته‌های محتوایی) پیاده‌سازی نشده بود.
2. **خطر Split-Brain و بلعیده شدن `QuotaExceededError`:** در `storage.ts` هنگام خطای ذخیره در `localStorage` fallback خطا بی‌صدا نادیده گرفته می‌شد و در صورت بازگشت IndexedDB هیچ مکانیسم شناسایی و ادغام امنی وجود نداشت.
3. **وابستگی غیرمستقیم به پایگاه داده اصلی هسته:** فایل `onlineSearch.ts` از `src/utils/platformBridge.ts` ایمپورت داشت که به‌صورت انتقالی به `src/db/database.ts` متصل بود.
4. **اعتبارسنجی ناکامل بسته‌های JSON:** `schemaVersion` دقیقاً محدود به `'1.0'` نمی‌شد، `lessons: []` خالی ممکن بود عبور کند، حوزه‌های غیرفعال (`coming-soon`) مسدود نمی‌شدند، تداخل `contentId` بین بسته‌های مختلف، ناسازگاری عنوان فصل در یک دوره و اعتبارسنجی ارجاعات داخلی (`termIds`, `relatedLessonIds`, `learningPaths`) بررسی نمی‌شد.
5. **جایگزینی و حذف بدون پیش‌نمایش اثر:** نصب بسته با `packId` مشابه، بسته قبلی را بی‌خبر بازنویسی می‌کرد و حذف بسته بدون نمایش تأییدیه و آمار ارجاعات کاربر انجام می‌شد؛ ارجاعات یتیم‌شده (Orphaned References) نیز در رابط کاربری مدیریت نمی‌شدند.
6. **محدودیت‌های جست‌وجو:** نبود فیلتر `courseId`، تداخل احتمالی `chapterId` یکسان میان دو دوره، و عدم ایندکس‌شدن محتوای جداول، نمودارها و فرمول‌ها.
7. **نواقص تجربه کاربری درس‌خوان و واژه‌نامه:** عدم همگام‌سازی خودکار فصل باز در نوار کناری با تغییر درس، نمایش بخش‌های خالی در فهرست و منوی نشانه، بسته‌نشدن منوی نشانه با `Escape` یا کلیک بیرون، عدم رندر واقعی نمودار `donut` (SVG)، نبود بلوک اختصاصی فرمول محاسباتی LTR درون متن RTL، عدم همگام‌سازی `initialSelectedTermId` در `GlossaryView` و نبود امکان اتصال اصطلاح شخصی به درس‌ها.
8. **عدم پوشش ذخیره بومی در ویندوز و اندروید:** خروجی فایل JSON صرفاً متکی به `<a download>` مرورگر بود و از مسیر بومی Electron و Capacitor پشتیبانی نمی‌کرد.
9. **حفظ کامل هسته:** اتصال `HelpCenterView.tsx` حداقلی، ایمن و بدون تغییر در پایگاه داده اصلی (`daftar_fani_golzar_db`) و Supabase بود و نیازی به دست‌کاری آن نبود.
