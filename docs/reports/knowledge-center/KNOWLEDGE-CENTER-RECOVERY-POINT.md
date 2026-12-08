# گزارش نقطه بازیابی (Recovery Point) و دستورالعمل بازگشت امن

- **تاریخ ایجاد Recovery Point:** 2026-12-08 (پیش از انجام اولین ویرایش روی هر فایل)
- **کمیت مبنا روی مخزن GitHub (`forog1980-star/Daftar-Fani-Golzar-App` شاخه `main`):**
  `11b146501a20fe7ec547dacd5c28cf07ceea1126`
- **مسیر نسخه پشتیبان محلی کامل ۱۴ فایل مبنا در محیط اجرا:**
  `/.aistudio/artifacts/brain/2218a6b0-c096-4679-a210-eb4bcfeda715/recovery/kc-hardening-2026-12-08/`

---

## ۱. جدول هش‌های SHA-256 نسخه پشتیبان (پیش از اصلاحات)

```text
100a6cb28d2b96af3cb73e279a7dafbf6595f1f53af6dde559c132bf2e304dcb  scripts/verify-knowledge-center.ts
a50a4e25e2256545330554c2782c2fabc2d23ab3459aafba530bae0167cdb37f  src/components/help/HelpCenterView.tsx
ca5cb0c623d0b4cf8b222dd2bc553c1aae851244f259bd255792add8deb3ba01  src/modules/knowledge-center/components/ContentPackManagerModal.tsx
58c6849581a7b68c3e1a2617028e70c481b666f2196434981fbb94523b985a4c  src/modules/knowledge-center/components/GlossaryView.tsx
6d617217fea3b19324ccd456018f28c6cab1469a697c19f31b497da77906b37b  src/modules/knowledge-center/components/KnowledgeCenterView.tsx
d6dced3a4ed10d5bfc7fbbad22e10510c8a7a4f30d385a90cd4a7b98b2893a9d  src/modules/knowledge-center/components/LessonReaderView.tsx
ff681135b5982d957a8cb8095af564810404862b59101f973649c5c628b02d6a  src/modules/knowledge-center/components/NotesAndStudyView.tsx
81be86d121e0b5de84ef1e2faf60406458c093bd71ecc27f0351362176aff766  src/modules/knowledge-center/components/OnlineSearchBar.tsx
5c5634836ffd54fbdccfae35d4906d3a7a22d32018331524bca450c38297b656  src/modules/knowledge-center/index.ts
2bc85b2de4ef8585ef1ce983fb223486821324a41f7759048101c7a1cb472eee  src/modules/knowledge-center/onlineSearch.ts
8529a9e827a1bcb29b092fd478010ba17855bedb5503293d53a378ec1caa4d79  src/modules/knowledge-center/registry.ts
acc5edf5855dd88f538e4209775362423d03d6c56db526c273c2002616856965  src/modules/knowledge-center/searchEngine.ts
6b580accdbcef9e367cac3936a23bb2874bbe84d224f4fe9bd2c9feb03055535  src/modules/knowledge-center/storage.ts
79ce43b0a0055200e5dac2d908900a184d5e7dd690ec74036908ed82cd616edd  src/modules/knowledge-center/types.ts
```

---

## ۲. وضعیت شاخه Git در محیط اجرا

- در محیط فعلی پوشه `.git` و اعتبارنامه نوشتن در GitHub (`GITHUB_TOKEN` / SSH) وجود نداشت؛ بنابراین به‌صورت عمدی دستور `git init` اجرا نشد تا همگام‌سازی مخزن دچار تداخل نشود.
- شاخه اصلی `main` روی GitHub مطلقاً تغییر داده نشده است و همچنان روی کمیت `11b146501a20fe7ec547dacd5c28cf07ceea1126` قرار دارد.

---

## ۳. دستورالعمل بازگشت کامل (Rollback Procedure)

### روش الف — بازگشت از Recovery Point محلی (بدون نیاز به Git):
```bash
RECOVERY="/.aistudio/artifacts/brain/2218a6b0-c096-4679-a210-eb4bcfeda715/recovery/kc-hardening-2026-12-08"
cp -a "$RECOVERY/src/modules/knowledge-center/"* src/modules/knowledge-center/
cp -a "$RECOVERY/scripts/verify-knowledge-center.ts" scripts/verify-knowledge-center.ts
rm -f src/modules/knowledge-center/fileTransfer.ts \
      src/modules/knowledge-center/components/FormulaBlockView.tsx
rm -rf docs/reports/knowledge-center
```

### روش ب — بازگشت از مخزن Git محلی کاربر:
```bash
git checkout main -- src/modules/knowledge-center scripts/verify-knowledge-center.ts
git clean -fd src/modules/knowledge-center docs/reports/knowledge-center
```

> **تذکر ایمنی داده:** از آنجا که نسخه پایگاه داده `daftar_fani_knowledge_center_v1` از `v1` به `v2` ارتقا یافته (با افزودن غیرمخرب `meta`)، در صورت بازگشت به کد `v1` ممکن است مرورگر هنگام بازکردن نسخه قدیمی `VersionError` بدهد؛ بنابراین پیش از بازگشت کد روی دستگاهی که با `v2` کار کرده، تهیه یک فایل پشتیبان JSON از بخش «یادداشت‌ها و مطالعه» توصیه می‌شود.
