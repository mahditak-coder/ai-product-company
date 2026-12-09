import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { newId, nowIso } from '../core/ids.mjs';

/**
 * Delivery system: builds a real, hashed delivery package from the project
 * workspace: source, docs, checksums and a machine-readable manifest.
 */
export class DeliverySystem {
  constructor({ db, config, events }) {
    this.db = db;
    this.config = config;
    this.events = events;
  }

  async createDelivery(projectId, { version = '' } = {}) {
    const project = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    if (!project) throw new Error(`project not found: ${projectId}`);
    const workspace = project.workspace;
    if (!workspace || !fs.existsSync(workspace)) throw new Error('project workspace missing');

    const semver = version || `0.1.${this.countDeliveries(projectId) + 1}`;
    const outDir = path.join(this.config.deliveriesDir, `${projectId}-v${semver}`);
    fs.mkdirSync(outDir, { recursive: true });

    const files = [];
    for (const file of walk(workspace)) {
      const relPath = path.relative(workspace, file);
      if (relPath.startsWith('node_modules') || relPath.includes('/.git/')) continue;
      const content = fs.readFileSync(file);
      files.push({ path: relPath, sha256: sha256(content), bytes: content.length });
      const target = path.join(outDir, 'files', relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    if (!files.length) throw new Error('هیچ فایلی برای تحویل وجود ندارد');

    const sums = files.map((f) => `${f.sha256}  files/${f.path}`).join('\n') + '\n';
    fs.writeFileSync(path.join(outDir, 'SHA256SUMS'), sums, 'utf8');

    const manifest = {
      project: { id: projectId, name: project.name, request: project.request, type: project.product_type },
      version: semver,
      createdAt: nowIso(),
      files,
      instructions: 'راهنمای نصب و استفاده در README محصول و docs/fa قرار دارد.',
      tests: this.testSummary(workspace)
    };
    const manifestPath = path.join(outDir, 'delivery-manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    const readme = renderReadme(manifest);
    fs.writeFileSync(path.join(outDir, 'README-fa.md'), readme, 'utf8');

    const id = newId('dlv');
    this.db
      .prepare('INSERT INTO deliveries (id, project_id, version, path, manifest_path, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, projectId, semver, outDir, manifestPath, nowIso());
    this.events?.emit({ scope: 'delivery', projectId, message: `بسته تحویل ساخته شد: v${semver}`, data: { outDir, files: files.length } });
    return { id, version: semver, path: outDir, manifestPath, files: files.length };
  }

  countDeliveries(projectId) {
    return this.db.prepare('SELECT COUNT(*) n FROM deliveries WHERE project_id = ?').get(projectId).n;
  }

  listDeliveries(projectId) {
    const rows = projectId
      ? this.db.prepare('SELECT * FROM deliveries WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
      : this.db.prepare('SELECT * FROM deliveries ORDER BY created_at DESC').all();
    return rows.map((r) => ({ id: r.id, projectId: r.project_id, version: r.version, path: r.path, manifestPath: r.manifest_path, createdAt: r.created_at }));
  }

  verifyDelivery(deliveryId) {
    const row = this.db.prepare('SELECT * FROM deliveries WHERE id = ?').get(deliveryId);
    if (!row) throw new Error('delivery not found');
    const manifest = JSON.parse(fs.readFileSync(row.manifest_path, 'utf8'));
    const results = manifest.files.map((f) => {
      const target = path.join(row.path, 'files', f.path);
      const actual = fs.existsSync(target) ? sha256(fs.readFileSync(target)) : null;
      return { path: f.path, ok: actual === f.sha256 };
    });
    const bad = results.filter((r) => !r.ok);
    return { deliveryId, ok: bad.length === 0, checked: results.length, failed: bad };
  }

  testSummary(workspace) {
    const reports = walk(workspace).filter((f) => /test.*\.(json|xml|md|txt)$/i.test(path.basename(f)));
    return { reports: reports.map((r) => path.relative(workspace, r)), note: reports.length ? '' : 'گزارش تست در پروژه یافت نشد' };
  }
}

function renderReadme(manifest) {
  const lines = [
    `# بسته تحویل: ${manifest.project.name}`,
    '',
    `- شناسه پروژه: \`${manifest.project.id}\``,
    `- نسخه: ${manifest.version}`,
    `- تاریخ: ${manifest.createdAt}`,
    '',
    '## درخواست اصلی',
    '',
    manifest.project.request,
    '',
    '## محتویات بسته',
    '',
    `- فایل‌های محصول در پوشه \`files/\``,
    `- فهرست هش فایل‌ها: \`SHA256SUMS\``,
    `- مانیفست ماشین‌خوان: \`delivery-manifest.json\``,
    '',
    '## صحت فایل‌ها',
    '',
    '```',
    'sha256sum -c SHA256SUMS',
    '```',
    ''
  ];
  return lines.join('\n');
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function walk(dir, limit = 5000) {
  const out = [];
  const stack = [dir];
  while (stack.length && out.length < limit) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) out.push(full);
    }
  }
  return out;
}
