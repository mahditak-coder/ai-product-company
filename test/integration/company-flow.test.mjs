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
  async start({ prompt, workdir }) {
    this.calls.push(prompt);
    const stage = (prompt.match(/مرحله فعلی:\s*(\w+)/) || [])[1];
    const write = (name, content) => {
      const file = path.join(workdir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    };
    const docs = {
      needs_analysis: ['needs.md', '# تحلیل نیاز\nکاربر به افزونه پیامک سفارش نیاز دارد.'],
      market_research: ['market-research.md', '# تحقیق بازار\nتقاضا برای پیامک تأیید سفارش در ایران وجود دارد.'],
      competitors: ['competitors.md', '# رقبا\n| رقیب | قیمت |\n|---|---|\n| A | 500000 |'],
      feasibility: ['feasibility.md', '# امکان‌سنجی\nنتیجه: امکان‌پذیر (GO). هزینه تولید پایین.'],
      spec: ['product-spec.md', '# مشخصات محصول\n- ارسال پیامک هنگام تغییر وضعیت سفارش'],
      architecture: ['architecture.md', '# معماری\nPlugin -> WooCommerce hooks -> SMS gateway'],
      planning: ['plan.md', '# برنامه\n1. اسکلت افزونه\n2. اتصال hook\n3. تست'],
      development: ['plugin/order-sms.php', '<?php // order sms plugin\nadd_action("woocommerce_order_status_changed", "send_sms");'],
      testing: ['test-results.json', JSON.stringify({ tests: 8, failures: 0, passing: 8 })],
      independent_review: ['review.md', '# بازبینی مستقل\n- ورودی‌ها پاکسازی شوند\n- کلید در option ذخیره شود'],
      fixes: ['fixes.md', '# اصلاحات\n- sanitize_text_field اضافه شد'],
      build: ['dist/order-sms.zip', 'PK fake zip'],
      packaging: ['SHA256SUMS', `${'a'.repeat(64)}  dist/order-sms.zip\n`],
      sales_readiness: ['README.md', '# افزونه پیامک سفارش\n'], 
      delivery: ['delivery-manifest.json', JSON.stringify({ files: [{ path: 'plugin/order-sms.php', sha256: 'b'.repeat(64) }] })]
    };
    if (stage === 'sales_readiness') write('pricing.md', '# قیمت\n- مجوز دائمی: 900,000 تومان');
    if (docs[stage]) write(docs[stage][0], docs[stage][1]);
    return { ok: true, text: `انجام شد: ${stage}`, sessionId: `ses_fake_${this.calls.length}`, tokensIn: 100, tokensOut: 50, costUsd: 0 };
  }
  async stop() {
    return { stopped: true };
  }
}

test('CEO intake creates a project with 16 stages and hires specialists', () => {
  const dir = tmpDir();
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
    const missing = await fetch(`${base}/api/nope`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
