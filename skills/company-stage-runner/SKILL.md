---
name: company-stage-runner
description: اجرای مراحل شرکت، ثبت شواهد و دروازه‌های کیفیت از طریق CLI شرکت.
---

# Stage Runner

هنگام کار روی یک پروژه شرکت:

1. مرحله را با `node bin/company.mjs stage run <projectId> <stageKey>` اجرا کن.
2. وضعیت را با `node bin/company.mjs project status <projectId>` ببین.
3. هیچ مرحله‌ای را بدون شاهد PASS اعلام نکن؛ دروازه‌ها خودکار ارزیابی می‌شوند.
4. خروجی‌های اصلی را در پوشه پروژه با نام‌های استاندارد بنویس:
   needs.md، market-research.md، competitors.md، feasibility.md،
   product-spec.md، architecture.md، plan.md، review.md، fixes.md.
5. گزارش نهایی را فارسی بنویس و شناسه‌های فنی را انگلیسی نگه دار.
