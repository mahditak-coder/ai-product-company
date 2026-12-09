import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/core/db.mjs';
import { Workflow, STAGES, STATUS } from '../../src/company/workflow.mjs';
import { QualityGates } from '../../src/company/quality-gates.mjs';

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

test('unknown gate is NOT TESTED, never PASS', async () => {
  const db = openDatabase(':memory:');
  const gates = new QualityGates(new Workflow(db));
  const result = await gates.evaluate('does_not_exist', { workspace: tmpDir() });
  assert.equal(result.status, STATUS.NOT_TESTED);
});
