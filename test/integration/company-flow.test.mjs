import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCompany } from '../../src/company/index.mjs';
import { startServer } from '../../src/api/server.mjs';
import { STATUS } from '../../src/company/workflow.mjs';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'company-int-'));
}

const GOOD_DIFF = `# تمایز محصول

## خط پایه
یک مبتدی با یک پرامپت ساده در ChatGPT یک قالب عمومی می‌گرفت.

## تمایزها
- ارسال پیامک بر اساس وضعیت واقعی سفارش ووکامرس
- قالب پیام قابل تنظیم با متغیرهای سفارش
- مدیریت خطای درگاه پیامک و ثبت لاگ
- تست واحد برای اتصال hook

## ابزار متن‌باز
- WooCommerce (مجوز GPL)

## معیار کیفیت
- تست واحد سبز
- دسترس‌پذیری پنل مدیریت
- کارایی بدون وابستگی سنگین
`;

const GOOD_REVIEW = `# بازبینی مستقل

## تمایز و خلاقیت
- REV-01 medium: قالب پیام باید متغیرهای بیشتری پشتیبانی کند.
- REV-02 low: رابط تنظیمات باید پیش‌فرض امن داشته باشد.

## دسترس‌پذیری
- REV-03 high: برچسب فیلد شماره پیامک باید aria باشد.

## کارایی
- REV-04 medium: ثبت لاگ باید محدود باشد.

## امنیت
- REV-05 high: ورودی شماره باید sanitize شود.
- بررسی XSS و رازها انجام شد.
`;

/**
 * Deterministic fake engineering engine: writes the real deliverables a
 * specialist would produce, so the quality gates are exercised end-to-end
 * without spending model tokens.
 */
class FakeEngine {
  constructor() {
    this.id = 'fake';
    this.kind = 'engineering';
    this.calls = [];
  }
  available() {
    return { available: true, version: 'fake-1' };
  }
  status() {
    return { running: 0 };
  }
  async start({ prompt, workdir, model }) {
    this.calls.push(prompt);
    this.models = this.models || [];
    this.models.push(model);
    const stage = (prompt.match(/مرحله فعلی:\s*(\w+)/) || [])[1];
    const write = (name, content) => {
      const file = path.join(workdir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    };
    const docs = {
      needs_analysis: ['needs.md', '# تحلیل نیاز\n\nکاربر فروشگاه ووکامرس دارد و می‌خواهد پس از تغییر وضعیت سفارش، پیامک تأیید برای مشتری ارسال شود.\n\n## دامنه\n- ارسال پیامک روی تغییر وضعیت\n- تنظیم متن پیام\n\n## معیار پذیرش\n- پیامک در تست شبیه‌سازی‌شده ارسال شود.'],
      market_research: ['market-research.md', '# تحقیق بازار\n\nتقاضا برای پیامک تأیید سفارش در فروشگاه‌های ایرانی وجود دارد و صاحبان فروشگاه حاضرند هزینه سالانه بپردازند.\n\n## کانال فروش\n- فروش مستقیم با مجوز دائمی\n\n## ریسک\n- وابستگی به درگاه پیامک.'],
      competitors: ['competitors.md', '# رقبا\n\n| رقیب | قیمت | نکته |\n|---|---|---|\n| A | 500000 | پشتیبانی ضعیف |\n| B | 900000 | رابط قدیمی |\n\n## نتیجه\n- شکاف: قیمت مناسب و تنظیم ساده.'],
      feasibility: ['feasibility.md', '# امکان‌سنجی\n\n## فنی\n- افزونه PHP بدون وابستگی سنگین قابل ساخت است.\n\n## اقتصادی\n- هزینه تولید پایین و بازار موجود است.\n\nتصمیم: GO برای ساخت MVP.'],
      spec: ['product-spec.md', '# مشخصات محصول\n\n## قابلیت‌ها\n- ارسال پیامک هنگام تغییر وضعیت سفارش\n- تنظیم متن پیام در پنل مدیریت\n\n## معیار پذیرش\n- تست واحد اتصال hook موفق باشد.'],
      architecture: ['architecture.md', '# معماری\n\n- WooCommerce hooks -> سرویس پیامک -> گزارش سفارش\n- ذخیره تنظیمات در options و پاکسازی ورودی‌ها\n- لایه مستقل برای درگاه پیامک.'],
      planning: ['plan.md', '# برنامه\n\n1. اسکلت افزونه و منوی مدیریت\n2. اتصال hook ووکامرس\n3. تست واحد و بسته‌بندی\n\n## وظایف\n- توسعه‌دهنده وردپرس: پیاده‌سازی hook\n- مهندس تست: تست اتصال و ارسال پیامک\n\n## تخمین\n- سه روز کاری با بازبینی مستقل.'],
      development: ['plugin/order-sms.php', '<?php // order sms plugin\nadd_action("woocommerce_order_status_changed", "send_sms");\nfunction send_sms($order_id) { sanitize_text_field($order_id); }\n'],
      testing: ['test-results.json', JSON.stringify({ tests: 8, failures: 0, passing: 8 })],
      independent_review: ['review.md', '# بازبینی مستقل\n\n- ورودی‌ها پاکسازی شوند\n- کلید در option ذخیره شود\n- خطای درگاه پیامک مدیریت شود\n\n## نتیجه\n- سه مورد اصلاح لازم.'],
      fixes: ['fixes.md', '# اصلاحات\n\n- sanitize_text_field برای ورودی شماره اضافه شد\n- خطای درگاه پیامک ثبت و به کاربر نمایش داده می‌شود\n- کلید در option ذخیره می‌شود نه در فایل\n- تست‌های واحد دوباره اجرا شدند و سبز هستند.'],
      build: ['dist/order-sms.zip', 'PK fake zip'],
      packaging: ['SHA256SUMS', `${'a'.repeat(64)}  dist/order-sms.zip\n`],
      sales_readiness: ['README.md', '# افزونه پیامک سفارش\n\nافزونه ووکامرس برای ارسال پیامک تأیید سفارش با تنظیم متن دلخواه و پشتیبانی فارسی.\n\n## نصب\n- فایل zip را از پنل وردپرس نصب کنید.\n'], 
      delivery: ['delivery-manifest.json', JSON.stringify({ files: [{ path: 'plugin/order-sms.php', sha256: 'b'.repeat(64) }] })]
    };
    if (docs[stage]) write(docs[stage][0], docs[stage][1]);
    if (stage === 'sales_readiness') write('pricing.md', '# قیمت\n\n- مجوز دائمی: 900,000 تومان\n- پشتیبانی شش ماهه داخل قیمت.\n');
    if (stage === 'spec') write('differentiation.md', GOOD_DIFF);
    if (stage === 'independent_review') write('review.md', GOOD_REVIEW);
    return { ok: true, text: `انجام شد: ${stage}`, sessionId: `ses_fake_${this.calls.length}`, tokensIn: 100, tokensOut: 50, costUsd: 0 };
  }
  async stop() {
    return { stopped: true };
  }
}

test('CEO intake creates a project with 16 stages and hires specialists', () => {  const dir = tmpDir();
  const company = createCompany({ root: dir, dataDir: path.join(dir, 'data'), dbPath: ':memory:' });
  const intake = company.ceo.intake('افزونه ووکامرس برای پیامک سفارش', { name: 'SMS Plugin' });
  assert.equal(intake.productType, 'wordpress');
  assert.ok(intake.hiredAgents.some((a) => a.role === 'wordpress_dev'));
  assert.ok(intake.hiredAgents.some((a) => a.role === 'market_researcher'));
  assert.equal(company.orchestrator.status(intake.project.id).stages.total, 16);
  assert.equal(company.orchestrator.listProjects().length, 1);
});

test('full project run passes all 16 stages and creates a verifiable delivery', async () => {
  const dir = tmpDir();
  const company = createCompany({ root: dir, dataDir: path.join(dir, 'data'), dbPath: ':memory:' });
  company.engines.register(new FakeEngine());
  const intake = company.ceo.intake('افزونه ووکامرس برای پیامک سفارش', { name: 'SMS Plugin' });
  const run = await company.orchestrator.runProject(intake.project.id, { engineId: 'fake' });
  const failed = run.results.filter((r) => r.status !== STATUS.PASS);
  assert.deepEqual(failed.map((f) => `${f.name}:${f.status}`), []);
  assert.equal(run.project.status, 'delivered');
  // the engine's own provider catalog decides models; none is forced by default
  const engine = company.engines.get('fake');
  assert.ok(engine.models.length > 0);
  assert.ok(engine.models.every((m) => m === undefined));

  const deliveries = company.delivery.listDeliveries(intake.project.id);
  assert.equal(deliveries.length, 1);
  const verified = company.delivery.verifyDelivery(deliveries[0].id);
  assert.equal(verified.ok, true);
  assert.ok(verified.checked >= 10);
  assert.ok(fs.existsSync(path.join(deliveries[0].path, 'SHA256SUMS')));
});

test('a failing gate stops the chain and marks the project needs_fix', async () => {
  const dir = tmpDir();
  const company = createCompany({ root: dir, dataDir: path.join(dir, 'data'), dbPath: ':memory:' });
  class BrokenEngine extends FakeEngine {
    async start({ prompt, workdir }) {
      const stage = (prompt.match(/مرحله فعلی:\s*(\w+)/) || [])[1];
      if (stage === 'development') {
        const file = path.join(workdir, 'broken.md');
        fs.writeFileSync(file, 'no source code was produced');
        return { ok: true, text: 'ادعای موفقیت بدون کد', sessionId: 'ses_x' };
      }
      return super.start({ prompt, workdir });
    }
  }
  company.engines.register(new BrokenEngine());
  const intake = company.ceo.intake('یک ابزار وب ساده', { name: 'Broken' });
  const run = await company.orchestrator.runProject(intake.project.id, { engineId: 'fake' });
  const dev = run.results.find((r) => r.key === 'development');
  assert.equal(dev.status, STATUS.FAIL);
  assert.equal(run.results.length, 9);
  assert.equal(run.project.status, 'needs_fix');
});

test('budget cap blocks execution instead of overspending', async () => {
  const dir = tmpDir();
  const company = createCompany({ root: dir, dataDir: path.join(dir, 'data'), dbPath: ':memory:' });
  company.engines.register(new FakeEngine());
  const intake = company.ceo.intake('محصول آزمایشی', { name: 'Budget', budgetUsd: 0 });
  company.db.prepare('UPDATE projects SET budget_usd = 0 WHERE id = ?').run(intake.project.id);
  const stage = await company.orchestrator.runStage(intake.project.id, 'needs_analysis', { engineId: 'fake' });
  assert.equal(stage.status, STATUS.BLOCKED);
});

test('a crashing engine marks the task failed and the stage FAIL', async () => {
  const dir = tmpDir();
  const company = createCompany({ root: dir, dataDir: path.join(dir, 'data'), dbPath: ':memory:' });
  company.engines.register({
    id: 'crash',
    kind: 'engineering',
    available: () => ({ available: true }),
    status: () => ({}),
    async start() {
      throw new Error('fetch failed');
    }
  });
  const intake = company.ceo.intake('یک سایت شخصی', { name: 'Crash' });
  const stage = await company.orchestrator.runStage(intake.project.id, 'needs_analysis', { engineId: 'crash' });
  assert.equal(stage.status, STATUS.FAIL);
  const tasks = company.orchestrator.listTasks(intake.project.id);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].status, 'failed');
  assert.match(tasks[0].error, /fetch failed/);
});

test('http api serves health, projects and static dashboard', async () => {
  const dir = tmpDir();
  const company = createCompany({ root: dir, dataDir: path.join(dir, 'data'), dbPath: ':memory:' });
  company.engines.register(new FakeEngine());
  const intake = company.ceo.intake('یک وب‌اپلیکیشن نمونه', { name: 'API Demo' });
  const { server, port } = await startServer(company, { port: 0 });
  try {
    const base = `http://127.0.0.1:${port}`;
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);
    const projects = await (await fetch(`${base}/api/projects`)).json();
    assert.equal(projects.data.length, 1);
    const created = await (
      await fetch(`${base}/api/projects`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ request: 'افزونه وردپرس گالری تصاویر' })
      })
    ).json();
    assert.equal(created.data.productType, 'wordpress');

    // long project runs are background jobs, never blocking the HTTP request
    const started = await (
      await fetch(`${base}/api/projects/${intake.project.id}/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ engineId: 'fake' }) })
    ).json();
    assert.equal(started.data.status, 'running');
    let job;
    for (let i = 0; i < 100; i++) {
      job = (await (await fetch(`${base}/api/jobs/${started.data.id}`)).json()).data;
      if (job.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(job.status, 'done');
    assert.equal(job.result.report.status, 'delivered');

    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /شرکت نرم‌افزاری هوشمند/);

    // web preview of a built product, with traversal protection
    fs.mkdirSync(path.join(intake.project.workspace, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(intake.project.workspace, 'dist', 'index.html'), '<h1>محصول من</h1>');
    const preview = (await (await fetch(`${base}/api/projects/${intake.project.id}/preview`)).json()).data;
    assert.equal(preview.available, true);
    const page = await fetch(`${base}/preview/${intake.project.id}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /محصول من/);
    const evil = await fetch(`${base}/preview/${intake.project.id}/..%2f..%2fcompany.db`);
    assert.equal(evil.status, 404);

    const missing = await fetch(`${base}/api/nope`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
