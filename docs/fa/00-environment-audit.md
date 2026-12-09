# ممیزی محیط اجرا

تاریخ: 2026-12-09 (Android / Termux)

## سخت‌افزار و سیستم‌عامل

| مورد | مقدار واقعی |
|---|---|
| معماری | `aarch64` / Android (Linux 4.14.180) |
| پردازنده | 8 هسته |
| حافظه | 5.4Gi کل، حدود 850Mi آزاد + 1.3Gi swap آزاد |
| فضای ذخیره‌سازی | 107G کل، حدود 28G آزاد روی `/data` |
| شل | bash (Termux) |

## ابزارهای موجود (بررسی‌شده)

| ابزار | نسخه / وضعیت |
|---|---|
| Node.js | v26.14.0 — دارای `node:sqlite` داخلی (آزمایش شد) |
| npm | 12.2.3 |
| Python | 3.14.10 |
| Git | 2.56.1 |
| SQLite | sqlite3 CLI موجود |
| OpenCode | v2.4.5 (باینری در `/usr/bin/opencode`) |
| code-server | 4.146.0 (VS Code 1.146.0) |
| Claude Code | 2.1.112 (موتور مکمل) |
| gh | نصب‌شده (برای GitHub در صورت تأیید کاربر) |
| Android build tools | `aapt2`، `apksigner`، `adb`، `gradle` موجود |

Docker و Kubernetes در این محیط فرض نمی‌شوند و استفاده نمی‌شوند.

## قابلیت‌های واقعی OpenCode v2.4.5 (مستندشده در خود باینری)

- CLI: `opencode run` (اجرای یک پیام، `--format json`، `--model`، `--agent`، `--session`، `--worktree`)، `opencode serve`، `opencode api`، `opencode acp`، `opencode mcp`، `opencode plugin`، `opencode session`، `opencode models`، `opencode service`.
- HTTP API زنده روی `http://127.0.0.1:52031` (سرویس پس‌زمینه) با OpenAPI در مسیر `/openapi.json` که با `opencode api GET /openapi.json` گرفته شد.
- مسیرهای کلیدی API: ساخت/اداره Session، ارسال prompt، توقف (`interrupt`)، مجوزها (`permission`)، رخدادها (`event.subscribe`)، Worktree، VCS، Shell، مدل‌ها و ارائه‌دهندگان، Skills، MCP، Agents، PTY.
- ACP و MCP واقعاً موجودند؛ در این نسخه هیچ MCP سروری پیکربندی نشده است.

## محدودیت‌ها

- حافظه آزاد کم است؛ اجرای موازی عامل‌های زیاد (بیش از 2 تا 3 هم‌زمان) توصیه نمی‌شود.
- Docker در دسترس نیست؛ ایزوله‌سازی با پوشه‌های پروژه، محدودیت بودجه و سیاست مجوز انجام می‌شود.
- کنترل خودکار VS Code نیازمند Extension اختصاصی است؛ code-server فعلاً برای بازبینی انسانی/Workspace استفاده می‌شود و وضعیت کنترل خودکار آن BLOCKED است مگر افزونه پیکربندی شود.
- OpenHands Agent Canvas بررسی نشده و نصب نمی‌شود (دستور پروژه).
