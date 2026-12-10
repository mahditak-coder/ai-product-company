# AI Product Company

شرکت نرم‌افزاری هوشمند و ماژولار: کاربر فقط درخواست محصول را می‌دهد؛ مدیرعامل هوشمند پروژه را می‌سازد،
۱۶ مرحله تولید محصول را با دروازه‌های کیفیت مبتنی بر شواهد اجرا می‌کند، متخصص‌ها را به کار می‌گیرد،
OpenCode را واقعاً کنترل می‌کند و بسته تحویل هش‌دار تولید می‌کند.

- زبان گزارش‌ها و رابط: فارسی
- زبان کد و شناسه‌های فنی: انگلیسی
- اجرا روی Android/Termux بدون Docker و بدون وابستگی خارجی npm

## شروع سریع

```bash
cd AI-Product-Company

# 1) ممیزی واقعی محیط و موتورها
node bin/company.mjs audit

# 2) ثبت درخواست محصول
node bin/company.mjs request "افزونه ووکامرس برای ارسال پیامک تأیید سفارش" --name "SMS Order"

# 3) اجرای کامل ۱۶ مرحله (نیازمند مدل و موتور فعال)
node bin/company.mjs project run <projectId> --engine opencode-cli

# 4) مشاهده وضعیت و شواهد هر مرحله
node bin/company.mjs project status <projectId>

# 5) داشبورد و API فارسی
node bin/company.mjs serve --port 4123
# سپس http://127.0.0.1:4123
```

## دستورات

| دستور | کار |
|---|---|
| `company audit` | ممیزی واقعی محیط، موتورها، نسخه OpenCode |
| `company request "<متن>" [--run]` | ثبت درخواست؛ با `--run` اجرای کامل |
| `company project list` | فهرست پروژه‌ها |
| `company project status <id>` | وضعیت ۱۶ مرحله و هزینه |
| `company project run <id>` | اجرای زنجیره مراحل |
| `company project stop <id>` | توقف پروژه |
| `company stage run <id> <stage>` | اجرای یک مرحله خاص |
| `company task list <id>` | وظایف عامل‌ها و موتور/مدل هر کدام |
| `company agents` | مدیرعامل و متخصص‌ها |
| `company engines` | وضعیت OpenCode / VS Code / Claude Code |
| `company models` | ارائه‌دهنده‌ها و مدل‌ها |
| `company subq status\|models\|test\|login` | اتصال SubQ و آزمون واقعی API |
| `company vscode status\|setup\|open\|stop` | VS Code / code-server |
| `company test run <id>` | اجرای واقعی تست‌های محصول و ثبت شاهد |
| `company memory` | حافظه شرکت |
| `company approve list` | صف تأییدهای انسانی |
| `company secrets list` | نام رازها (مقدار هرگز نمایش داده نمی‌شود) |
| `company delivery list` | بسته‌های تحویل |
| `company delivery verify <id>` | بررسی هش فایل‌های بسته |
| `company preview <projectId> [--open]` | پیش‌نمایش وب محصول ساخته‌شده |
| `company serve` | داشبورد + API |

همه دستورات با `--json` خروجی ماشین‌خوان می‌دهند.

## معماری

```
web/ + src/api/             داشبورد فارسی و HTTP API
src/agents/                 CEO + کاتالوگ ۱۶ متخصص
src/company/                Orchestrator، Workflow (۱۶ مرحله)، Quality Gates، Delivery
src/engines/                opencode-cli، opencode-api، vscode، claude-code + Registry
src/models/                 مدیریت ارائه‌دهنده، مصرف و بودجه
src/memory/                 حافظه پایدار SQLite
src/security/               سیاست دستورات، تأییدها، گاوصندوق رازها
src/core/                   پیکربندی، دیتابیس، رخدادها، لاگ امن
test/unit, test/integration تست‌های واقعی با node:test
```

## موتورهای کدنویسی

| موتور | وضعیت واقعی | نحوه اتصال |
|---|---|---|
| `opencode-cli` | فعال (OpenCode v2.4.5) | `opencode run --format json --session ... --model ... --agent ...` |
| `opencode-api` | کد آماده؛ نیازمند `OPENCODE_SERVER_PASSWORD` در محیط | HTTP API نسخه 2 (`/api/session`, `/prompt`, `/interrupt`, `/message`) |
| `vscode` | code-server 4.146.0 نصب‌شده | در حالت manual برای بازبینی انسانی؛ کنترل خودکار Extension: **BLOCKED** |
| `claude-code` | Claude Code 2.1.112 نصب‌شده | حالت headless `claude -p ... --output-format json` |

هیچ API یا قابلیتی فرضی پیاده‌سازی نشده است.

## پیکربندی

`company.config.json` (نمونه: `company.config.example.json`) و متغیرهای محیطی در `.env`
(نمونه: `.env.example`). کلیدها فقط در `company-data/secrets.json` (دسترسی 600) یا محیط نگه‌داری می‌شوند.

## امنیت

- حداقل دسترسی و پوشه مستقل هر پروژه
- سیاست دستورات: `rm -rf /`، fork bomb، `curl | bash` و مشابه آن مسدود
- `git push`، انتشار و پرداخت نیازمند تأیید انسانی
- پنهان‌سازی خودکار کلیدها در همه لاگ‌ها و حافظه
- سقف بودجه برای هر پروژه و توقف در صورت عبور
- امکان توقف فوری پروژه

## تست

```bash
node --test test/          # 20 تست واحد و یکپارچگی
node --test test/unit/
node --test test/integration/
```

## مستندات

- `docs/fa/00-environment-audit.md` — ممیزی محیط
- `docs/fa/01-architecture.md` — معماری
- `docs/fa/02-roadmap.md` — نقشه اجرایی و فازها
- `docs/fa/03-operations.md` — راهنمای بهره‌برداری
- `docs/fa/04-trial-project-report.md` — گزارش پروژه آزمایشی واقعی
