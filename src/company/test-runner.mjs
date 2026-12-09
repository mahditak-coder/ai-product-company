import fs from 'node:fs';
import path from 'node:path';
import { runCommand } from '../engines/process.mjs';

/**
 * Deterministic test harness owned by the company. It detects the project's
 * real test command, executes it, persists machine-readable evidence
 * (test-results.json + test-output.log) and returns the parsed result.
 * No model is involved: the quality gate consumes real execution evidence.
 */
export function detectTestCommand(workspace) {
  const pkgFile = path.join(workspace, 'package.json');
  if (fs.existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
      if (pkg.scripts?.test && !/no test specified/i.test(pkg.scripts.test)) {
        return { command: 'npm test --silent', kind: 'node-package' };
      }
    } catch {
      // fall through
    }
    if (fs.existsSync(path.join(workspace, 'test'))) return { command: 'node --test test/', kind: 'node-test' };
  }
  if (fs.existsSync(path.join(workspace, 'phpunit.xml')) || fs.existsSync(path.join(workspace, 'phpunit.xml.dist'))) {
    return { command: 'vendor/bin/phpunit --log-junit test-results.xml', kind: 'phpunit' };
  }
  if (fs.existsSync(path.join(workspace, 'pytest.ini')) || fs.existsSync(path.join(workspace, 'pyproject.toml'))) {
    return { command: 'python3 -m pytest -q --junitxml=test-results.xml', kind: 'pytest' };
  }
  const testDir = path.join(workspace, 'test');
  if (fs.existsSync(testDir)) return { command: 'node --test test/', kind: 'node-test' };
  return null;
}

/** Parses Node test-runner / TAP / pytest style summary output. */
export function parseTestOutput(text) {
  const out = { tests: null, passes: null, failures: null };
  const patterns = [
    ['tests', /(?:ℹ|#)\s*tests\s+(\d+)/i],
    ['passes', /(?:ℹ|#)\s*pass\s+(\d+)/i],
    ['failures', /(?:ℹ|#)\s*fail\s+(\d+)/i],
    ['passes', /(\d+)\s+passing/i],
    ['failures', /(\d+)\s+failing/i],
    ['tests', /(\d+)\s+passed,\s*(\d+)\s+failed/i]
  ];
  for (const [key, re] of patterns) {
    const m = text.match(re);
    if (!m) continue;
    if (key === 'tests' && m[2] !== undefined) {
      out.passes ??= Number(m[1]);
      out.failures ??= Number(m[2]);
      out.tests ??= Number(m[1]) + Number(m[2]);
    } else if (out[key] == null) {
      out[key] = Number(m[1]);
    }
  }
  if (out.tests == null && out.passes != null) out.tests = out.passes + (out.failures || 0);
  if (out.failures == null && out.passes != null) out.failures = 0;
  return out;
}

export async function runProjectTests(workspace, { timeoutMs = 300000 } = {}) {
  const detected = detectTestCommand(workspace);
  if (!detected) {
    return { ok: false, reason: 'هیچ اجرای تستی در پروژه شناسایی نشد', ...emptyResult() };
  }
  const startedAt = new Date().toISOString();
  // A nested `node --test` inherits NODE_TEST_CONTEXT from the parent runner and
  // would change its output format; strip it so the project runs as a real CLI.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_V8_COVERAGE;
  const result = await runCommand(detected.command, { cwd: workspace, timeoutMs, env });
  const combined = `${result.stdout}\n${result.stderr}`;
  const parsed = parseTestOutput(combined);
  const report = {
    command: detected.command,
    kind: detected.kind,
    exitCode: result.code,
    timedOut: result.timedOut,
    ranAt: startedAt,
    finishedAt: new Date().toISOString(),
    ok: result.ok && parsed.failures === 0 && (parsed.passes || 0) > 0,
    ...parsed
  };
  fs.writeFileSync(path.join(workspace, 'test-output.log'), combined, 'utf8');
  fs.writeFileSync(path.join(workspace, 'test-results.json'), JSON.stringify(report, null, 2), 'utf8');
  return report;
}

function emptyResult() {
  return { tests: 0, passes: 0, failures: 0, ok: false };
}
