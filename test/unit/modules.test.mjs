import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/core/db.mjs';
import { CompanyMemory } from '../../src/memory/memory.mjs';
import { ModelManager } from '../../src/models/manager.mjs';
import { SecretVault } from '../../src/security/approvals.mjs';
import { parseOpenCodeJson } from '../../src/engines/opencode-cli.mjs';
import { nowIso } from '../../src/core/ids.mjs';
import { EngineRegistry } from '../../src/engines/registry.mjs';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'company-test-'));
}

test('memory stores and recalls kinds', () => {
  const db = openDatabase(':memory:');
  const memory = new CompanyMemory(db);
  memory.remember({ kind: 'decision', title: 'انتخاب موتور', content: 'OpenCode', tags: ['engine'] });
  memory.remember({ kind: 'lesson', title: 'تست قبل از commit', content: 'همیشه تست کن' });
  const decisions = memory.recall({ kind: 'decision' });
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].title, 'انتخاب موتور');
  assert.deepEqual(decisions[0].tags, ['engine']);
  assert.equal(memory.recall({ query: 'commit' }).length, 1);
  assert.throws(() => memory.remember({ kind: 'unknown', title: 'x', content: 'y' }));
});

test('model manager selects cheapest capable model and tracks cost', () => {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO projects (id, name, request, status, budget_usd, spent_usd, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('prj_1', 't', 'req', 'active', 1, 0, nowIso(), nowIso());
  const mgr = new ModelManager(db, {
    providers: [
      { id: 'a', models: [{ id: 'big', tasks: ['coding'], inputPer1k: 0.02, outputPer1k: 0.04 }] },
      { id: 'b', models: [{ id: 'small', tasks: ['coding'], inputPer1k: 0.001, outputPer1k: 0.002 }] }
    ]
  });
  const chosen = mgr.selectModel('coding');
  assert.equal(chosen.model.id, 'small');
  assert.equal(mgr.selectModel('research'), null);
  mgr.recordUsage({ projectId: 'prj_1', provider: 'b', model: 'small', tokensIn: 1000, tokensOut: 1000 });
  assert.equal(mgr.projectSpent('prj_1'), 0.003);
  assert.throws(() => mgr.assertBudget('prj_1', 2), /بودجه/);
  assert.equal(mgr.usageSummary('prj_1')[0].calls, 1);
});

test('secret vault never returns raw values through list', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'secrets.json');
  const vault = new SecretVault(file, {});
  vault.set('MY_KEY', 'sk-super-secret-value');
  assert.equal(vault.get('MY_KEY'), 'sk-super-secret-value');
  const list = vault.list();
  assert.deepEqual(list, [{ name: 'MY_KEY', source: 'vault' }]);
  assert.equal(JSON.stringify(list).includes('super-secret'), false);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('engine registry respects the configured primary engine', () => {
  const cli = { id: 'opencode-cli', kind: 'engineering', available: () => ({ available: true }) };
  const api = { id: 'opencode-api', kind: 'engineering', available: () => ({ available: true }) };
  assert.equal(new EngineRegistry([api, cli], { preferredId: 'opencode-cli' }).primary().id, 'opencode-cli');
  assert.equal(new EngineRegistry([cli, api], { preferredId: 'opencode-api' }).primary().id, 'opencode-api');
  // unknown preference falls back to the CLI adapter
  assert.equal(new EngineRegistry([api, cli], { preferredId: 'nope' }).primary().id, 'opencode-cli');
});

test('opencode json parser collects text, session and usage', () => {  const stdout = [
    JSON.stringify({ type: 'text', text: 'سلام ', sessionID: 'ses_1', tokens: { input: 10, output: 5 }, cost: 0.01 }),
    'noise line',
    JSON.stringify({ part: { type: 'text', text: 'دنیا' }, tokens: { input: 2, output: 3 }, cost: 0.02 })
  ].join('\n');
  const parsed = parseOpenCodeJson(stdout);
  assert.equal(parsed.text, 'سلام دنیا');
  assert.equal(parsed.sessionId, 'ses_1');
  assert.equal(parsed.tokensIn, 12);
  assert.equal(parsed.tokensOut, 8);
  assert.ok(Math.abs(parsed.costUsd - 0.03) < 1e-9);
});

test('opencode json parser surfaces engine errors instead of treating them as text', () => {
  const stdout = JSON.stringify({ type: 'error', sessionID: 'ses_2', error: { type: 'provider.no-route', message: 'Model unavailable: subq/x' } });
  const parsed = parseOpenCodeJson(stdout);
  assert.equal(parsed.text, '');
  assert.match(parsed.error, /Model unavailable/);
});
