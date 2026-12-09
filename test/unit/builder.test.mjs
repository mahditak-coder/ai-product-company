import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildArtifact, writeChecksums, findArtifacts } from '../../src/company/builder.mjs';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'company-build-'));
}

test('builds a real npm package tarball and hashes it', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo-cli', version: '1.0.0', files: ['src'] }));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'index.mjs'), 'export const x = 1;\n');
  const built = await buildArtifact(dir);
  assert.equal(built.ok, true);
  assert.ok(built.artifacts[0].file.endsWith('.tgz'));
  assert.equal(built.artifacts[0].sha256.length, 64);
  assert.ok(fs.existsSync(path.join(dir, 'build.md')));
  const again = await buildArtifact(dir);
  assert.equal(again.skipped, true);
  const sums = writeChecksums(dir);
  assert.equal(sums.ok, true);
  assert.match(fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8'), /[a-f0-9]{64}  dist\/.*\.tgz/);
});

test('falls back to a source tarball and refuses checksums without artifacts', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'hello');
  const empty = tmpDir();
  assert.equal(writeChecksums(empty).ok, false);
  const built = await buildArtifact(dir);
  assert.equal(built.ok, true);
  assert.equal(findArtifacts(dir).length, 1);
  assert.ok(findArtifacts(dir)[0].endsWith('source.tar.gz'));
});
