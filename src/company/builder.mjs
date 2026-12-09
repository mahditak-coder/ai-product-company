import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runCommand } from '../engines/process.mjs';

const ARTIFACT_RE = /\.(zip|tgz|tar\.gz|apk|aab|jar|whl|deb|vsix|phar)$/i;

/** Finds already packaged artifacts (excluding the delivery workspace noise). */
export function findArtifacts(workspace, limit = 2000) {
  const out = [];
  const stack = [workspace];
  while (stack.length && out.length < limit) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && ARTIFACT_RE.test(entry.name)) out.push(full);
    }
  }
  return out;
}

/**
 * Deterministically builds a distributable artifact for the project:
 * - Node package  -> `npm pack` (offline, no install)
 * - PHP/WordPress -> zip archive
 * - anything else -> source tarball
 * Idempotent: if an artifact already exists it is left untouched.
 */
export async function buildArtifact(workspace) {
  const existing = findArtifacts(workspace);
  if (existing.length) return { ok: true, skipped: true, artifacts: existing.map((f) => path.relative(workspace, f)) };

  const distDir = path.join(workspace, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const pkgFile = path.join(workspace, 'package.json');
  let command;

  if (fs.existsSync(pkgFile)) {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    const result = await runCommand('npm pack --silent', { cwd: workspace, timeoutMs: 180000 });
    if (!result.ok) return { ok: false, reason: 'npm pack failed', stderr: result.stderr.slice(0, 1000) };
    const tgz = result.stdout.split('\n').map((l) => l.trim()).filter((l) => l.endsWith('.tgz')).pop();
    if (!tgz) return { ok: false, reason: 'npm pack produced no tarball', stdout: result.stdout.slice(0, 500) };
    fs.renameSync(path.join(workspace, tgz), path.join(distDir, tgz));
    command = `npm pack --silent -> dist/${tgz}`;
    void pkg;
  } else if (hasPhp(workspace)) {
    const name = `${path.basename(workspace)}.zip`;
    command = `zip -qr dist/${name} . -x "node_modules/*" ".git/*" "dist/*"`;
    const result = await runCommand(command, { cwd: workspace, timeoutMs: 180000 });
    if (!result.ok) return { ok: false, reason: 'zip failed', stderr: result.stderr.slice(0, 1000) };
  } else {
    command = 'tar czf dist/source.tar.gz --exclude=node_modules --exclude=.git --exclude=dist .';
    const result = await runCommand(command, { cwd: workspace, timeoutMs: 180000 });
    if (!result.ok) return { ok: false, reason: 'tar failed', stderr: result.stderr.slice(0, 1000) };
  }

  const artifacts = findArtifacts(distDir);
  const report = {
    builtAt: new Date().toISOString(),
    command,
    artifacts: artifacts.map((f) => ({ file: path.relative(workspace, f), sha256: sha256File(f), bytes: fs.statSync(f).size }))
  };
  fs.writeFileSync(path.join(workspace, 'build-report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(
    path.join(workspace, 'build.md'),
    `# ساخت خروجی\n\n- دستور: \`${command}\`\n- زمان: ${report.builtAt}\n\n| فایل | بایت | sha256 |\n|---|---|---|\n${report.artifacts.map((a) => `| ${a.file} | ${a.bytes} | ${a.sha256} |`).join('\n')}\n`
  );
  return { ok: artifacts.length > 0, command, artifacts: report.artifacts };
}

/** Writes SHA256SUMS for every artifact so the packaging gate has real evidence. */
export function writeChecksums(workspace) {
  const sumsFile = path.join(workspace, 'SHA256SUMS');
  if (fs.existsSync(sumsFile)) return { ok: true, skipped: true, file: sumsFile };
  const artifacts = findArtifacts(workspace);
  if (!artifacts.length) return { ok: false, reason: 'هیچ خروجی بسته‌بندی‌شده‌ای برای هش وجود ندارد' };
  const lines = artifacts.map((f) => `${sha256File(f)}  ${path.relative(workspace, f)}`).join('\n');
  fs.writeFileSync(sumsFile, lines + '\n');
  return { ok: true, file: sumsFile, count: artifacts.length };
}

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function hasPhp(workspace) {
  for (const entry of fs.readdirSync(workspace, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.php')) return true;
    if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== '.git' && entry.name !== 'dist') {
      if (fs.readdirSync(path.join(workspace, entry.name)).some((f) => f.endsWith('.php'))) return true;
    }
  }
  return false;
}
