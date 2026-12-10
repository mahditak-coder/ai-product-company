import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/core/db.mjs';
import { Workflow, STAGES, STATUS } from '../../src/company/workflow.mjs';
import { QualityGates, isRealDocument } from '../../src/company/quality-gates.mjs';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'company-gates-'));
}

test('workflow has 16 stages and rejects PASS without evidence', () => {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO projects (id, name, request, status, budget_usd, spent_usd, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('prj_1', 't', 'req', 'active', 1, 0, new Date().toISOString(), new Date().toISOString());
  const wf = new Workflow(db);
  wf.createStages('prj_1');
  assert.equal(wf.getStages('prj_1').length, 16);
  assert.equal(STAGES.length, 16);
  assert.throws(() => wf.complete('prj_1', 'request', { status: STATUS.PASS }), /شواهد/);
  const done = wf.complete('prj_1', 'request', { status: STATUS.PASS, evidence: { doc: 'request.md' } });
  assert.equal(done.status, STATUS.PASS);
  assert.deepEqual(done.evidence, { doc: 'request.md' });
  assert.throws(() => wf.complete('prj_1', 'request', { status: 'DONE' }));
});

test('quality gate code_built fails on empty workspace and passes with source', async () => {
  const db = openDatabase(':memory:');
  const gates = new QualityGates(new Workflow(db));
  const empty = tmpDir();
  const before = await gates.evaluate('code_built', { workspace: empty });
  assert.equal(before.status, STATUS.FAIL);
  fs.writeFileSync(path.join(empty, 'index.php'), '<?php echo "hi";');
  const after = await gates.evaluate('code_built', { workspace: empty });
  assert.equal(after.status, STATUS.PASS);
  assert.equal(after.evidence.sourceFiles, 1);
});

test('quality gate tests_executed needs a real passing report', async () => {
  const db = openDatabase(':memory:');
  const gates = new QualityGates(new Workflow(db));
  const dir = tmpDir();
  assert.equal((await gates.evaluate('tests_executed', { workspace: dir })).status, STATUS.FAIL);
  fs.writeFileSync(path.join(dir, 'test-results.json'), JSON.stringify({ tests: 12, failures: 0 }));
  const ok = await gates.evaluate('tests_executed', { workspace: dir });
  assert.equal(ok.status, STATUS.PASS);
  assert.equal(ok.evidence.passes, 12);
  fs.writeFileSync(path.join(dir, 'test-results.json'), JSON.stringify({ tests: 12, failures: 3 }));
  assert.equal((await gates.evaluate('tests_executed', { workspace: dir })).status, STATUS.FAIL);
});

test('quality gate artifact_exists requires a packaged artifact', async () => {
  const db = openDatabase(':memory:');
  const gates = new QualityGates(new Workflow(db));
  const dir = tmpDir();
  assert.equal((await gates.evaluate('artifact_exists', { workspace: dir })).status, STATUS.FAIL);
  fs.writeFileSync(path.join(dir, 'plugin.zip'), 'PK');
  const result = await gates.evaluate('artifact_exists', { workspace: dir });
  assert.equal(result.status, STATUS.PASS);
  assert.equal(result.evidence.artifacts[0].bytes, 2);
});

test('a document gate rejects engine-error stubs written as documents', async () => {
  const db = openDatabase(':memory:');
  const gates = new QualityGates(new Workflow(db));
  const dir = tmpDir();
  fs.writeFileSync(
    path.join(dir, 'needs.md'),
    '# تحلیل نیاز\n\n> نقش: product_manager | موتور: opencode-cli\n\n{"type":"error","error":{"type":"provider.no-route","message":"Model unavailable: subq/subq-savant-latest"}}\n'
  );
  const result = await gates.evaluate('needs_document', { workspace: dir });
  assert.equal(result.status, STATUS.FAIL);
  assert.equal(isRealDocument('{"type":"error","error":{"message":"x"}}'), false);
  fs.writeFileSync(
    path.join(dir, 'needs.md'),
    '# تحلیل نیاز\n\nکاربر برای فروش بلیت آنلاین به یک درگاه پرداخت ساده نیاز دارد.\n\n- دامنه: پرداخت\n- معیار پذیرش: پرداخت موفق و رسید\n'
  );
  assert.equal((await gates.evaluate('needs_document', { workspace: dir })).status, STATUS.PASS);

  // quarantined failed-run output must never satisfy a gate
  const quarantine = path.join(dir, '_failed-2026-12-09');
  fs.mkdirSync(quarantine);
  fs.writeFileSync(path.join(quarantine, 'feasibility.md'), 'تصمیم: GO');
  assert.equal((await gates.evaluate('feasibility_verdict', { workspace: dir })).status, STATUS.FAIL);
});

test('a short engine transcript does not shadow a real document', async () => {
  const db = openDatabase(':memory:');
  const gates = new QualityGates(new Workflow(db));
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'company-output'));
  fs.writeFileSync(path.join(dir, 'company-output', 'needs_analysis.md'), 'انجام شد: needs_analysis');
  fs.writeFileSync(
    path.join(dir, 'needs.md'),
    '# تحلیل نیاز\n\nکاربر یک فروشگاه اینترنتی دارد و برای پیامک تأیید سفارش به افزونه ووکامرس نیاز دارد.\n\n## معیار پذیرش\n- پیامک ارسال شود.\n'
  );
  const result = await gates.evaluate('needs_document', { workspace: dir });
  assert.equal(result.status, STATUS.PASS);
  assert.equal(result.evidence.document, 'needs.md');
});

test('unknown gate is NOT TESTED, never PASS', async () => {  const db = openDatabase(':memory:');
  const gates = new QualityGates(new Workflow(db));
  const result = await gates.evaluate('does_not_exist', { workspace: tmpDir() });
  assert.equal(result.status, STATUS.NOT_TESTED);
});
