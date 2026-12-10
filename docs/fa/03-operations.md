# راهنمای بهره‌برداری

## پیش‌نیازها

- Node.js 22.5 یا بالاتر (این محیط: v26.14.0 با `node:sqlite` داخلی)
- OpenCode (برای موتور اصلی)
- Git

هیچ `npm install` لازم نیست؛ پروژه وابستگی خارجی ندارد.

## راه‌اندازی اولیه

```bash
cp company.config.example.json company.config.json   # اختیاری
cp .env.example .env                                  # اختیاری
node bin/company.mjs audit
node bin/company.mjs db init
```

`audit` واقعاً موتورها را بررسی می‌کند: نسخه OpenCode، دسترس‌پذیری سرویس API، code-server و Claude Code.

## چرخه کامل یک محصول

```bash
# 1) مدیرعامل درخواست را می‌پذیرد، نوع محصول را تشخیص می‌دهد و متخصص‌ها را استخدام می‌کند
node bin/company.mjs request "..." --name "My Product" --budget 5

# 2) اجرای ۱۶ مرحله
node bin/company.mjs project run <projectId> --engine opencode-cli

# 3) رصد
node bin/company.mjs project status <projectId>
node bin/company.mjs task list <projectId>
node bin/company.mjs memory --limit 10

# 4) بسته تحویل
node bin/company.mjs delivery list <projectId>
node bin/company.mjs delivery verify <deliveryId>
```

## مدت‌ها و وضعیت‌ها

هر مرحله یکی از وضعیت‌های زیر را دارد:

| وضعیت | معنا |
|---|---|
| `PASS` | دروازه کیفیت با شاهد ماشین‌خوان تأیید کرد |
| `FAIL` | شاهد کافی/معتبر نبود؛ زنجیره متوقف و پروژه `needs_fix` می‌شود |
| `BLOCKED` | مانع بیرونی، مثلاً اتمام بودجه |
| `NOT TESTED` | هنوز اجرا نشده |
| `RUNNING` | در حال اجرا |

هیچ مرحله‌ای با ادعای عامل PASS نمی‌شود؛ فقط با شاهد واقعی روی دیسک.

## موتور API برای توقف و رصد بهتر

موتور `opencode-api` به سرویس OpenCode وصل می‌شود. رمز سرویس در محیط قرار دهید:

```bash
export OPENCODE_SERVER_PASSWORD=...   # از تنظیمات محلی خودتان
node bin/company.mjs engines
node bin/company.mjs project run <id> --engine opencode-api
```

## پیش‌نمایش محصول قبل از دانلود

برای محصولات وب (فایل `index.html` در ریشه یا پوشه‌های `dist`، `build`، `public`، `www`، `site`، `out`):

```bash
node bin/company.mjs serve --port 4123        # داشبورد
node bin/company.mjs preview <projectId>      # بررسی آمادگی + آدرس
node bin/company.mjs preview <projectId> --open
```

در داشبورد دکمه «پیش‌نمایش» در ردیف هر پروژه، صفحه محصول را در تب جدید باز می‌کند.
پیش‌نمایش فقط فایل‌های استاتیک را سرو می‌کند (بدون اجرای کد محصول)، فقط GET/HEAD، بدون
directory listing و با جلوگیری از path traversal و symlink خروجی از ریشه. اگر محصول
پیش‌نمایش وب نداشته باشد (CLI، API سروری، افزونه، اپ)، پیام مشخص نشان داده می‌شود.

## محدودیت منابع

این محیط ۸ هسته و حدود 850Mi حافظه آزاد دارد. حداکثر عامل هم‌زمان پیش‌فرض ۲ است
(`maxConcurrentAgents`). برای پروژه‌های سنگین اجرای سریالی توصیه می‌شود.

## پشتیبان‌گیری

```bash
tar czf backup-$(date +%F).tgz company-data/company.db company-data/logs
```

پوشه `company-data/` شامل دیتابیس، لاگ، پروژه‌ها و بسته‌های تحویل است و در Git ثبت نمی‌شود.
