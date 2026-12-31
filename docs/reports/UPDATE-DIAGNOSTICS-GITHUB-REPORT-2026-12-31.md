# گزارش فنی بررسی وضعیت به‌روزرسانی نرم‌افزار در GitHub، GitHub Pages و سامانه OTA

- **پروژه:** دفتر فنی اداره گلزار شهدا
- **مخزن برنامه:** `forog1980-star/Daftar-Fani-Golzar-App` (عمومی / Public)
- **مخزن اسناد:** `forog1980-star/Daftar-Fani-Golzar`
- **تاریخ تهیه گزارش:** `2026-12-31`
- **موضوع:** ریشه‌یابی دلیل نمایش وضعیت «به‌روز است / به‌روز شد» روی سیستم دوم بدون مشاهده تغییرات نسخه جدید

---

## ۱. خلاصه اجرایی

بررسی زنده مخزن GitHub، GitHub Actions، GitHub Pages، مانیفست‌های OTA و کد به‌روزرسانی (`src/utils/appUpdater.ts` و `electron/main.cjs`) نشان داد که:

1. **مسیر استقرار وب (PWA) و بسته OTA روی GitHub Pages سالم و به‌روز است.** آخرین کامیت شاخه `main` (`184f69d863`) با موفقیت مستقر شده و فایل‌های مانیفست و بسته OTA با `buildId: 1.4.2-20261231085356` روی سرور فعال هستند.
2. **مسیر انتشار فایل‌های نصبی (GitHub Releases / EXE / APK) کاملاً خالی است.** هیچ Release یا Tag در مخزن وجود ندارد و Workflowهای ساخت نصاب ویندوز و اندروید تا کنون صفر بار اجرا شده‌اند.
3. **شماره نسخه نرم‌افزار ثابت مانده است (`1.4.2`).** در `package.json`، `public/version.json` و خروجی‌های منتشرشده فقط مقدار `buildId` تغییر می‌کند و شماره نسخه در تمام کامیت‌های اخیر همچنان `1.4.2` است.
4. **احتمال بروز وضعیت گمراه‌کننده روی سیستم دوم** ناشی از ترکیب چند عامل فنی است: کش ۱۰ دقیقه‌ای GitHub Pages (`cache-control: max-age=600`)، نبود Release/نصاب جدید، ثابت ماندن شماره نسخه `1.4.2`، نمایش وضعیت `currentVersion` / `currentBuildId` قبل از تأیید واقعی ریلود در مسیر Electron OTA (`src/utils/appUpdater.ts:3620-3634`)، و احتمال اشاره منبع بررسی سفارشی به فایل `public/version.json` (با `buildId: "dev-local"`).

---

## ۲. مبنای بررسی (Snapshot زنده از GitHub)

### ۲.۱. وضعیت مخازن
- **مخزن برنامه (`forog1980-star/Daftar-Fani-Golzar-App`):**
  - آخرین کامیت‌ها در شاخه `main`:
    - `184f69d863` (`2026-12-31T08:48:33Z`) — `fix(ci): reject backslashes in OTA asset paths`
    - `ef4ea552e4` (`2026-12-31T08:48:26Z`) — `ci(release): verify every published OTA asset`
    - `e985fec6e4` (`2026-12-31T08:40:51Z`) — `ci(release): verify live Pages and OTA deployment`
    - `1a9719114f` (`2026-12-31T07:26:55Z`) — `refactor(cost-control): support read-only legacy expense archive and extended relations`
    - `e5409a11ca` (`2026-12-29T12:54:14Z`) — `feat(cost-control): enhance expense register and work orders`
  - نسخه در `package.json` (هم محلی و هم روی GitHub `main`): **`"1.4.2"`**
  - تعداد **GitHub Releases:** **`0`**
  - تعداد **GitHub Tags:** **`0`**

- **مخزن اسناد (`forog1980-star/Daftar-Fani-Golzar`):**
  - آخرین کامیت: `831c2c49a7` (`2026-12-09T07:50:33Z`) — `docs: ثبت سیزده درس آموزش بودجه در مرکز دانش`

### ۲.۲. وضعیت Workflowهای GitHub Actions

| Workflow | فایل | تریگر | تعداد کل اجرا | آخرین وضعیت |
|---|---|---|---|---|
| Deploy Daftar Fani Golzar PWA to GitHub Pages | `.github/workflows/deploy-pages.yml` | `push` به `main` / دستی / `workflow_call` | **55** | موفق (`52934227128` روی `184f69d863`) |
| Build Standalone Installers (Windows EXE & Android APK) | `.github/workflows/build-installers.yml` | `push` روی تگ `v*` / دستی / `workflow_call` | **0** | هرگز اجرا نشده |
| Build Windows Installer (Coordinated OTA Pipeline) | `.github/workflows/build-windows-installer.yml` | دستی (`workflow_dispatch`) | **0** | هرگز اجرا نشده |
| Validate Pull Request | `.github/workflows/validate-pr.yml` | Pull Request | فعال | آخرین اجراها موفق (`52933074921`, `52933033840`) |

**اجراهای اخیر `Deploy Daftar Fani Golzar PWA to GitHub Pages`:**
- `52934227128` — `184f69d863` — `completed / success` (`2026-12-31T08:48:36Z` تا `08:54:23Z`)
- `52934210799` — `ef4ea552e4` — `completed / cancelled` (لغوشده به دلیل concurrency هنگام push بعدی)
- `52933192125` — `e985fec6e4` — `completed / success` (`2026-12-31T08:40:54Z` تا `08:41:51Z`)
- `52923472045` — `1a9719114f` — `completed / success` (`2026-12-31T07:26:58Z` تا `07:27:45Z`)

---

## ۳. وضعیت زنده GitHub Pages و مانیفست‌های OTA

### ۳.۱. خروجی‌های منتشرشده (وضعیت فعلی پس از `184f69d863`)
- `https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json`
  - `version`: `"1.4.2"`
  - `buildId`: `"1.4.2-20261231085356"`
  - `builtAt`: `"2026-12-31T08:53:56.425Z"`
  - `commitSha`: `"184f69d"`
- `https://forog1980-star.github.io/Daftar-Fani-Golzar-App/native-bundle/version.json`
  - `version`: `"1.4.2"`
  - `buildId`: `"1.4.2-20261231085356"`
  - `builtAt`: `"2026-12-31T08:53:56.425Z"`
  - `commitSha`: `"184f69d"`
- `https://forog1980-star.github.io/Daftar-Fani-Golzar-App/update-manifest.json`
  - `buildId`: `"1.4.2-20261231085356"`، تعداد فایل‌ها: **42**
- `https://forog1980-star.github.io/Daftar-Fani-Golzar-App/native-bundle/update-manifest.json`
  - `buildId`: `"1.4.2-20261231085356"`، تعداد فایل‌ها: **40**

### ۳.۲. راستی‌آزمایی یکپارچگی محتوای منتشرشده
در بررسی انجام‌شده روی استقرار قبلی (`1a9719114f` / `1.4.2-20261231072721`):
- هر ۴۰ فایل لیست‌شده در `native-bundle/update-manifest.json` با HTTP 200 دریافت و با **SHA-256** مطابقت داده شدند: **`bad files: []`**.
- حضور تغییرات جدید (از جمله عبارت «بایگانی اسناد هزینه قدیمی») در هر دو باندل زنده وب (`assets/index-2yawIakv.js`) و OTA (`native-bundle/assets/index-rvBGuCa8.js`) تأیید شد (هر کدام ۳ مورد).
- وضعیت `scripts/verify-pages-deployment.mjs` (افزوده‌شده در `e985fec6e4` و تکمیل‌شده در `ef4ea552e4` و `184f69d863`) نیز راستی‌آزمایی خودکار استقرار زنده و رد کردن مسیرهای دارای backslash در دارایی‌های OTA را به CI اضافه کرده است.

### ۳.۳. هدرهای کش (Cache Headers)
در بررسی `HEAD` روی مسیرهای کلیدی GitHub Pages (`/`, `/index.html`, `/version.json`, `/update-manifest.json`, `/native-bundle/version.json`, `/native-bundle/update-manifest.json`, `/sw.js`):
- همگی دارای `cache-control: max-age=600` (کش ۱۰ دقیقه‌ای CDN/مرورگر) هستند.
- هرچند Service Worker (`sw.js`) برای `version.json`، `update-manifest.json` و `/native-bundle/*` از استراتژی `NetworkOnly` استفاده می‌کند و کد برنامه از پارامتر `?t=<timestamp>` برای دور زدن کش بهره می‌برد، کش سمت کلاینت/CDN در دقایق اولیه پس از انتشار یا درخواست‌های بدون query string همچنان می‌تواند پاسخ قدیمی برگرداند.

### ۳.۴. وضعیت `public/version.json` روی شاخه `main`
فایل `https://raw.githubusercontent.com/forog1980-star/Daftar-Fani-Golzar-App/main/public/version.json` عمداً یک فایل قالب قدیمی است:
- `version`: `"1.4.2"`
- `buildId`: `"dev-local"`
- `builtAt`: `"2026-11-30T08:20:00.000Z"`

برنامه مقدار `dev-local` را نامعتبر تلقی می‌کند (`isValidPublishedBuildId` در `src/utils/appUpdater.ts:212-219`) و فقط نسخه تولیدشده در `dist/version.json` روی GitHub Pages قابل اتکاست. اگر در تنظمیات سیستم دوم نشانی مخزن/raw وارد شده باشد، `resolveVersionManifestUrl` (خط `1115`) ممکن است به `raw.githubusercontent.com/.../main/public/version.json` اشاره کند که همیشه `dev-local` برمی‌گرداند.

---

## ۴. تحلیل ریشه‌ای کد به‌روزرسانی

### ۴.۱. نمایش زودهنگام نسخه جدید در مسیر ویندوز (Electron OTA)
در `src/utils/appUpdater.ts` خطوط `3602-3634`:
- پس از دریافت پاسخ `res.ok` از `window.desktopBridge.applyBundleUpdate(...)`، پیش از آنکه بارگذاری مجدد واقعی انجام شود و `confirmOtaHealthy` اجرا گردد، state داخل حافظه فوراً به `currentVersion: nextVersion` و `currentBuildId: nextBuildId` تغییر داده می‌شود (همراه با `updateStage: 'ready-to-activate'`).
- در `electron/main.cjs` خطوط `1649-1697`، پس از جابه‌جایی اتمیک `current -> previous` و `staging -> current`، با تأخیر 250 میلی‌ثانیه `mainWindow.webContents.reloadIgnoringCache()` فراخوانی می‌شود. اگر این reload روی نسخه نصب‌شده قدیمی‌تر EXE انجام نشود یا مسدود شود، تا پیش از بستن و باز کردن مجدد برنامه، تغییرات جدید روی صفحه دیده نمی‌شوند.

### ۴.۲. عدم تفکیک بصری نسخه و Build ID
- پیام `UP_TO_DATE_STATUS_MESSAGE` در `src/utils/appUpdater.ts:205` برابر است با:
  `«نسخه بررسی شد؛ فایل جدیدی برای دریافت وجود ندارد»`
- برچسب وضعیت در `src/components/support/AppUpdatePanel.tsx:63` برابر است با `«نسخه به‌روز است»`.
- چون `version` در همه بیلدهای اخیر ثابت (`1.4.2`) است، برای کاربر ممکن است این تصور ایجاد شود که نرم‌افزار به‌روز نشده یا تغییری دریافت نکرده، حتی زمانی که `buildId` عوض شده است.

### ۴.۳. نبود کنترل انتشار نصاب‌های مستقل (EXE / APK)
- آدرس‌های ثابت تعریف‌شده در `src/utils/appUpdater.ts:189-190`:
  - `.../releases/latest/download/Daftar-Fani-Golzar-Setup.exe`
  - `.../releases/latest/download/Daftar-Fani-Golzar.apk`
- با توجه به `0` Release و `0` Tag در مخزن، هر سیستم یا کاربری که انتظار دریافت فایل نصبی جدید از GitHub Releases را داشته باشد، عملاً هیچ نسخه جدیدی دریافت نخواهد کرد.

---

## ۵. ماتریس مقایسه مسیرهای به‌روزرسانی

| مسیر | وضعیت فعلی در GitHub | نحوه دریافت تغییرات | احتمال بروز مشکل فعلی |
|---|---|---|---|
| **وب / Chrome PWA** | سالم و به‌روز (`1.4.2-20261231085356`) | بررسی `version.json` + فعال‌سازی Service Worker جدید | متوسط (کش ۱۰ دقیقه‌ای، SW منتظر تأیید، یا مقایسه فقط `version` به‌جای `buildId`) |
| **ویندوز Electron (OTA وب)** | سالم و به‌روز (`40` فایل، SHA-256 معتبر) | دانلود `native-bundle/update-manifest.json` و جابه‌جایی `AppBundle/current` | متوسط (وابسته به سلامت `reloadIgnoringCache()`، صحت `checkedUrl` و داشتن پل OTA در EXE نصب‌شده) |
| **اندروید Capacitor (OTA وب)** | سالم و به‌روز (`40` فایل، SHA-256 معتبر) | دانلود به `DATA/app-bundle/v_<buildId>` و تغییر `serverBasePath` | متوسط (وابسته به صحت `checkedUrl` و داشتن نسخه APK دارای پل Capacitor OTA) |
| **نصاب مستقل ویندوز (EXE)** | **منتشر نشده (`0` Release / `0` Tag)** | دستی از GitHub Releases | **قطعی** (نسخه جدیدی ساخته یا منتشر نشده) |
| **نصاب مستقل اندروید (APK)** | **منتشر نشده (`0` Release / `0` Tag)** | دستی از GitHub Releases + نیاز به کلیدهای امضای دائمی | **قطعی** (نسخه جدیدی ساخته یا منتشر نشده) |

---

## ۶. چک‌لیست تشخیص روی سیستم دوم

1. در بخش **«مدیریت به‌روزرسانی»** سیستم دوم، مقدار دقیق **`Build ID`** را بررسی کنید:
   - مقدار مورد انتظار فعلی: **`1.4.2-20261231085356`** (و پیش از کامیت‌های CI اخیر: `1.4.2-20261231072721`).
   - اگر `Build ID` قدیمی‌تر است، نسخه جدید هنوز فعال نشده است.
2. مقدار **`checkedUrl`** (منبع بررسی نسخه) را بررسی کنید:
   - مقدار صحیح: `https://forog1980-star.github.io/Daftar-Fani-Golzar-App/version.json`
   - مقدار اشتباه: `https://raw.githubusercontent.com/forog1980-star/Daftar-Fani-Golzar-App/main/public/version.json`
3. اگر روی **نسخه ویندوز (EXE)** هستید، یک بار برنامه را کامل ببندید و دوباره باز کنید تا `resolveActiveDistDir()` پوشه `AppBundle/current` را از صفر بارگذاری کند.
4. اگر روی **وب / PWA** هستید و پس از بیش از ۱۰ دقیقه هنوز `Build ID` قبلی دیده می‌شود، در تنظیمات مرورگر وضعیت Service Worker و کش سایت را بررسی کنید (بدون پاک کردن IndexedDB / داده‌های محلی).

---

## ۷. اقدامات اصلاحی پیشنهادی

1. **افزایش شماره نسخه (`version`) هنگام انتشارهای قابل‌مشاهده کاربر** در `package.json` (مثلاً `1.4.3` یا `1.5.0`) تا تفاوت نسخه‌ها بدون نیاز به خواندن `buildId` هم شفاف باشد.
2. **اجرای کنترل‌شده Workflow انتشار نصاب (`build-windows-installer.yml` یا ایجاد Tag `v*`)** در صورت نیاز به توزیع نصاب جدید `Daftar-Fani-Golzar-Setup.exe` روی سیستم دوم (و به‌روزرسانی لینک‌های `releases/latest/download/...`).
3. **بهبود UX و ایمنی نمایش وضعیت در `src/utils/appUpdater.ts` و `AppUpdatePanel.tsx`:**
   - در مسیر Electron OTA، تا زمانی که ریلود واقعی انجام نشده و `confirmOtaHealthy` اجرا نگشته است، `currentVersion` / `currentBuildId` نمایشی تغییر داده نشود (فقط `targetVersion` / `targetBuildId` یا وضعیت `ready-to-activate` نمایش یابد).
   - نمایش برجسته‌تر `buildId` و `commitSha` کنار شماره نسخه در خلاصه وضعیت و پنجره نتیجه به‌روزرسانی.
   - اگر کاربر نشانی مخزن GitHub (`https://github.com/owner/repo`) را وارد کرد، به‌جای هدایت به `raw/.../public/version.json` (که `dev-local` دارد)، به `https://owner.github.io/repo/version.json` هدایت شود.
4. **بازبینی فهرست فایل‌های داخل `native-bundle/update-manifest.json`:** در حال حاضر فایل‌های آرشیو قدیمی مانند `knowledge-center-hardening-delivery-2026-12-08.zip` و `ui-declutter-recovery-2026-12-09.tar.gz` در `public/` و در نتیجه در مانیفست OTA قرار دارند که حجم دانلود به‌روزرسانی و ریسک timeout روی اینترنت کند را بالا می‌برد.
5. **نگهداشت صحت `deploy-pages.yml` و `verify-pages-deployment.mjs`:** بررسی خودکار اضافه‌شده در کامیت‌های `e985fec6e4`، `ef4ea552e4` و `184f69d863` باید به‌عنوان گیت استاندارد استقرار حفظ شود.

---

## ۸. یادداشت ثبت در مخزن GitHub

این گزارش در مسیر زیر در Workspace ذخیره شده است:

`docs/reports/UPDATE-DIAGNOSTICS-GITHUB-REPORT-2026-12-31.md`

از آنجایی که در محیط اجرایی فعلی دسترسی احرازهویت‌شده مستقیم به GitHub (توکن / `gh` CLI / credential git) وجود ندارد، ثبت مستقیم روی مخزن یا ایجاد GitHub Issue از داخل این محیط امکان‌پذیر نیست و باید از طریق همگام‌سازی GitHub در AI Studio (دکمه GitHub) یا Push دستی به مخزن `forog1980-star/Daftar-Fani-Golzar-App` ثبت شود.
