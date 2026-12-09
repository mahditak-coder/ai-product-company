# یکپارچه‌سازی‌ها: SubQ و VS Code

تاریخ بررسی: 2026-12-09 · مستندات رسمی: docs.subq.ai

## SubQ Savant

| مورد | مقدار |
|---|---|
| Base URL | `https://api.subq.ai/v1` |
| Chat Completions | `POST /v1/chat/completions` |
| Responses | `POST /v1/responses` |
| مدل پیش‌فرض | `subq-savant-latest` (alias) / `subq-savant-1.4` |
| احراز هویت | `Authorization: Bearer $SUBQ_API_KEY` |
| پنجره زمینه | 4M توکن (Savant 1.4) |

### محدودیت‌های واقعی API

- Savant همیشه استدلال می‌کند؛ `reasoning_effort` فقط `low`، `high` (پیش‌فرض) یا `max` است و `none` خطای 400 می‌دهد.
- `temperature` فقط حذف‌شده یا دقیقاً `1` قابل قبول است؛ مقدار دیگر 400 `unsupported_value` است.
- `max_tokens` حداقل 1؛ توصیه SubQ بالای 16,000 یا حذف آن است.
- خطاهای مهم: 401 `invalid_api_key`، 402 `insufficient_credits`، 403 `model_not_allowed`، 404 `model_not_found`، 429 `rate_limit_exceeded`، 5xx خطاهای موقت.

پیاده‌سازی شرکت: `src/models/subq.mjs` با مدیریت خطا و بدون ارسال temperature نامعتبر؛ تست‌ها با fetch شبیه‌سازی‌شده (بدون تماس واقعی).

### وضعیت اتصال

| مسیر | وضعیت | دلیل |
|---|---|---|
| شرکت → SubQ | **BLOCKED** | در محیط هیچ `SUBQ_API_KEY` موجود نیست (نه در env، نه در vault). پیاده‌سازی کامل است؛ آزمون واقعی نیازمند کلید است. |
| OpenCode → SubQ | **PASS با محدودیت** | `opencode run --model subq/subq-savant-1.4` پاسخ واقعی مدل داد. در اجرای طولانی عامل، سرویس SubQ برای `POST /v1/responses` خطای HTTP 403 برگرداند (محدودیت اعتبار/دسترسی مدل در محیط). پروژه آزمایشی با `opencode/subq-savant-1.4-free` ادامه یافت. |
| VS Code → SubQ | **BLOCKED** | افزونه پیکربندی شد، اما بدون کلید API چت اجرا نمی‌شود؛ ورود کلید در SecretStorage VS Code انجام نشده. |

## VS Code

| مورد | واقعیت محیط |
|---|---|
| نسخه | code-server 4.146.0 / VS Code OSS 1.146.0 |
| نوع | VS Code Web (نه دسکتاپ) |
| کارهای ممکن | باز کردن پروژه، ویرایش فایل، ترمینال یکپارچه، نصب افزونه‌های سازگار Web |
| افزونه نصب‌شده | `andrewbutson.vscode-openai` (OpenAI-Compatible، از Open VSX) |
| تنظیمات | `~/.local/share/code-server/User/settings.json` با Base URL SubQ و مدل `subq-savant-latest` |
| کلید API | در SecretStorage کاربر (Command Palette → Register OpenAI Service)؛ در settings.json نیست |

### چرا مسیر رسمی SubQ در این محیط ممکن نیست

راهنمای رسمی SubQ برای VS Code به **GitHub Copilot Chat** و BYOK در VS Code دسکتاپ v1.148+ نیاز دارد.
Copilot Chat یک افزونه اختصاصی مایکروسافت است و در code-server (VS Code OSS) نصب نمی‌شود.
همچنین افزونه‌های چت هوش مصنوعی معروف (Continue، Cline، Roo، Kilo) برای پلتفرم Web در code-server قابل نصب نیستند.

### راه جایگزین پیاده‌شده

- افزونه `vscode-openai` که واقعاً پلتفرم Web را پشتیبانی می‌کند نصب شد.
- Endpoint و مدل SubQ در تنظیمات کاربر پیکربندی شد (بدون کلید).
- code-server واقعاً اجرا شد: `healthz = 200` و Workspace پروژه سرو شد.
- `vscode-open` / `vscode stop` مدیریت فرآیند را انجام می‌دهند.

## نتیجه‌گیری

VS Code به‌عنوان ویرایشگر و ترمینال واقعاً قابل استفاده است. چت هوش مصنوعی داخل VS Code تا زمانی که کلید SubQ در SecretStorage وارد نشود BLOCKED است؛ این محدودیت محیط Web است، نه نقص شرکت.
