#!/usr/bin/env node
/**
 * Real secret scan for the public release:
 * - every git-tracked file
 * - the whole git history (all commits, all blobs shown as patches)
 * - private key blocks and common credential patterns
 * Findings are printed redacted and exit code is 1.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const SECRET_RULES = [
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{20,}/g },
  { name: 'anthropic-key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: 'github-token', re: /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  { name: 'google-key', re: /\bAIza[0-9A-Za-z_-]{30,}/g },
  { name: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
  { name: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { name: 'bearer-token', re: /Bearer\s+[A-Za-z0-9._-]{30,}/g }
];

/**
 * Known fake credentials used only in unit-test fixtures. They are listed so
 * the historical commits stay scannable without rewriting git history.
 */
export const FAKE_TEST_VALUES = new Set([
  'sk-abcdefghijklmnopqrstuvwx',
  'sk-1234567890abcdefghijkl',
  'ghp_abcdefghijklmnopqrstuvwx'
]);

export function scanText(text, source = 'text') {
  const findings = [];
  for (const rule of SECRET_RULES) {
    rule.re.lastIndex = 0;
    let match;
    while ((match = rule.re.exec(text))) {
      if (FAKE_TEST_VALUES.has(match[0])) continue;
      findings.push({ rule: rule.name, source, preview: `${match[0].slice(0, 6)}...${match[0].slice(-3)}` });
    }
  }
  return findings;
}

export function scanFiles(files, root = process.cwd()) {
  const findings = [];
  for (const file of files) {
    const full = path.resolve(root, file);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
    const size = fs.statSync(full).size;
    if (size > 2_000_000) continue;
    const buffer = fs.readFileSync(full);
    if (buffer.includes(0)) continue; // binary
    findings.push(...scanText(buffer.toString('utf8'), file));
  }
  return findings;
}

export function scanGitHistory(cwd = process.cwd()) {
  const log = execFileSync('git', ['log', '-p', '--all', '--no-color'], { cwd, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  return scanText(log, 'git-history');
}

export function scanRepository(cwd = process.cwd()) {
  const tracked = execFileSync('git', ['ls-files'], { cwd, encoding: 'utf8' }).split('\n').filter(Boolean);
  const findings = [...scanFiles(tracked, cwd), ...scanGitHistory(cwd)];
  return { ok: findings.length === 0, scannedFiles: tracked.length, findings };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = scanRepository();
  if (result.ok) {
    console.log(JSON.stringify({ ok: true, scannedFiles: result.scannedFiles, findings: 0 }));
  } else {
    console.error(JSON.stringify({ ok: false, scannedFiles: result.scannedFiles, findings: result.findings }, null, 2));
    process.exit(1);
  }
}
