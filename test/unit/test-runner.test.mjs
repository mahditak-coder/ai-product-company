import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectTestCommand, parseTestOutput, runProjectTests } from '../../src/company/test-runner.mjs';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'company-tests-'));
}

test('parser reads node test runner summary', () => {
  const text = 'ℹ tests 34\nℹ suites 0\nℹ pass 34\nℹ fail 0\n';
  assert.deepEqual(parseTestOutput(text), { tests: 34, passes: 34, failures: 0 });
});

test('parser reads TAP and pytest summaries', () => {
  assert.equal(parseTestOutput('# tests 5\n# pass 4\n# fail 1').failures, 1);
  assert.equal(parseTestOutput('12 passing\n2 failing').passes, 12);
  assert.equal(parseTestOutput('9 passed, 1 failed').tests, 10);
});

test('detects npm test, node test and phpunit', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  assert.equal(detectTestCommand(dir).command, 'npm test --silent');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: {} }));
  fs.mkdirSync(path.join(dir, 'test'));
  assert.equal(detectTestCommand(dir).kind, 'node-test');
  const php = tmpDir();
  fs.writeFileSync(path.join(php, 'phpunit.xml'), '<phpunit/>');
  assert.equal(detectTestCommand(php).kind, 'phpunit');
  assert.equal(detectTestCommand(tmpDir()), null);
});

test('runs real tests and persists evidence', async () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'test'));
  fs.writeFileSync(
    path.join(dir, 'test', 'sum.test.mjs'),
    `import test from 'node:test';\nimport assert from 'node:assert';\n\ntest('sum', () => { assert.equal(1 + 1, 2); });\n`
  );
  const report = await runProjectTests(dir);
  assert.equal(report.ok, true);
  assert.equal(report.passes, 1);
  assert.equal(report.failures, 0);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'test-results.json'), 'utf8'));
  assert.equal(saved.passes, 1);
  assert.ok(fs.existsSync(path.join(dir, 'test-output.log')));
});

test('a genuinely failing test is reported as failure', async () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'test'));
  fs.writeFileSync(
    path.join(dir, 'test', 'bad.test.mjs'),
    `import test from 'node:test';\nimport assert from 'node:assert';\n\ntest('bad', () => { assert.equal(1, 2); });\n`
  );
  const report = await runProjectTests(dir);
  assert.equal(report.ok, false);
  assert.equal(report.failures, 1);
});
