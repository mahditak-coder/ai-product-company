import fs from 'node:fs';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.map': 'application/json'
};

const CANDIDATE_DIRS = ['dist', 'build', 'public', 'www', 'site', 'out'];

/**
 * Finds a static web entry point for preview inside a project workspace.
 * Only static files are previewed; no product process is executed.
 */
export function detectPreviewRoot(workspace) {
  if (!workspace || !fs.existsSync(workspace)) return null;
  const roots = [workspace, ...CANDIDATE_DIRS.map((d) => path.join(workspace, d))];
  for (const dir of roots) {
    if (!safeIsDir(dir)) continue;
    for (const entry of ['index.html', 'index.htm']) {
      const file = path.join(dir, entry);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        return { dir: fs.realpathSync(dir), entry };
      }
    }
  }
  // A single html file at the project root (e.g. game.html) also counts.
  const html = fs
    .readdirSync(workspace, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.html?$/i.test(e.name))
    .map((e) => e.name)
    .sort()[0];
  if (html) return { dir: fs.realpathSync(workspace), entry: html };
  return null;
}

export function previewInfo(project) {
  const root = detectPreviewRoot(project.workspace);
  return {
    available: Boolean(root),
    entry: root?.entry || null,
    url: root ? `/preview/${project.id}/${root.entry}` : null,
    message: root
      ? 'پیش‌نمایش آماده است'
      : 'این محصول پیش‌نمایش وب ندارد (خروجی آن CLI، API سروری، افزونه یا اپ است). فایل‌های تحویل را از بسته دانلود کن.'
  };
}

/**
 * Serves a project's static web build under /preview/<projectId>/.
 * Read-only, GET/HEAD only, no directory listing, no escape from the root.
 */
export function servePreview(req, res, { project, pathname }) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { allow: 'GET, HEAD' });
    return res.end('Method not allowed');
  }
  const root = detectPreviewRoot(project.workspace);
  if (!root) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('پیش‌نمایشی برای این پروژه وجود ندارد');
  }
  const prefix = `/preview/${project.id}`;
  let rel = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname;
  try {
    rel = decodeURIComponent(rel);
  } catch {
    res.writeHead(400);
    return res.end('Bad path');
  }
  if (rel === '' || rel === '/') rel = `/${root.entry}`;
  if (rel.endsWith('/')) rel += root.entry;

  const target = path.resolve(root.dir, `.${rel}`);
  let real;
  try {
    real = fs.realpathSync(target);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  if (!real.startsWith(root.dir + path.sep) && real !== root.dir) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  if (!fs.statSync(real).isFile()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const headers = {
    'content-type': MIME[path.extname(real).toLowerCase()] || 'application/octet-stream',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self'"
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(real).pipe(res);
}

function safeIsDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}
