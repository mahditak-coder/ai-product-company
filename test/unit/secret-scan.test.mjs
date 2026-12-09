import test from 'node:test';
import assert from 'node:assert/strict';
import { scanText } from '../../scripts/secret-scan.mjs';

test('secret scan detects common credential patterns', () => {
  const sample = [
    `const key = "${'sk-' + 'abcdefghijklmnopqrstuvwxyz123456'}";`,
    `token: ${'ghp_' + 'abcdefghijklmnopqrstuvwxyz123456'}`,
    `Authorization: Bearer ${'abcdefghijklmnopqrstuvwxyz0123456789'}`,
    '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----'
  ].join('\n');
  const findings = scanText(sample);
  const rules = new Set(findings.map((f) => f.rule));
  assert.ok(rules.has('openai-key'));
  assert.ok(rules.has('github-token'));
  assert.ok(rules.has('bearer-token'));
  assert.ok(rules.has('private-key'));
});

test('secret scan does not flag ordinary code and never returns full secrets', () => {
  assert.equal(scanText('const version = "2.4.5"; // opencode engine').length, 0);
  const [finding] = scanText('sk-' + 'abcdefghijklmnopqrstuvwxyz123456');
  assert.ok(finding.preview.length < 15);
  assert.equal(finding.preview.includes('abcdefghij'), false);
});
