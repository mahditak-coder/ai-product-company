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
    mode: root ? 'web' : 'overview',
    entry: root?.entry || null,
    url: root ? `/preview/${project.id}/${root.entry}` : null,
    overviewUrl: `/preview/${project.id}/`,
    message: root
      ? 'پیش‌نمایش وب آماده است'
      : 'این محصول صفحه وب ندارد؛ صفحه معرفی محصول با وضعیت مراحل و بسته‌های تحویل نمایش داده می‌شود.'
  };
}

/**
 * Always-available product overview page (used when the product has no web UI):
 * shows the request, stage statuses, live progress and delivery packages.
 */
export function renderProductOverview(project, { status = null, deliveries = [] } = {}) {
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const stageRows = (status?.stages?.stages || [])
    .map((s) => `<tr><td>${esc(s.name)}</td><td class="st ${esc(String(s.status).split(' ')[0])}">${esc(s.status)}</td><td>${esc(s.notes || (s.evidence?.document || ''))}</td></tr>`)
    .join('');
  const deliveryRows = deliveries
    .map((d) => `<tr><td><code>${esc(d.id)}</code></td><td>v${esc(d.version)}</td><td dir="ltr">${esc(d.path)}</td></tr>`)
    .join('');
  const progress = status?.progress;
  return `<!doctype html>
<html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(project.name)}</title>
<style>
 body{font-family:Vazirmatn,Tahoma,sans-serif;background:#f6f7f5;color:#1d2327;margin:0;padding:16px;line-height:1.8}
 main{max-width:900px;margin:auto;background:#fff;border:1px solid #e4e7ec;border-radius:14px;padding:20px}
 h1{margin:0 0 4px;font-size:1.25rem} h2{font-size:1rem;margin:20px 0 8px}
 table{width:100%;border-collapse:collapse;font-size:.85rem} th,td{border-bottom:1px solid #eef0f2;padding:6px 4px;text-align:right;vertical-align:top}
 th{color:#667085}
 .badge{display:inline-block;padding:2px 10px;border-radius:99px;background:#eef2f1;font-size:.8rem}
 .st{font-weight:700}.PASS{color:#067647}.FAIL{color:#b42318}.BLOCKED{color:#b54708}.RUNNING{color:#b54708}.NOT{color:#667085}
 .muted{color:#667085;font-size:.85rem} .req{white-space:pre-wrap;background:#f9fafb;border-radius:9px;padding:10px}
 .warn{background:#fffaeb;border:1px solid #fedf89;color:#b54708;border-radius:9px;padding:8px 12px}
 a{color:#0f766e}
</style></head><body><main>
<h1>${esc(project.name)}</h1>
<div class="muted"><code dir="ltr">${esc(project.id)}</code> • وضعیت پروژه: <span class="badge">${esc(project.status)}</span> • نوع: ${esc(project.productType || '-')}</div>
<h2>درخواست</h2><div class="req">${esc(project.request)}</div>
${progress ? `<h2>پیشرفت</h2><div class="${progress.stale ? 'warn' : 'muted'}">${esc(progress.hint)}${progress.running ? ` — مرحله جاری: ${esc(progress.runningStageName)} (${progress.runningForMinutes} دقیقه)` : ''}</div>` : ''}
<h2>مراحل</h2><table><thead><tr><th>مرحله</th><th>وضعیت</th><th>شاهد</th></tr></thead><tbody>${stageRows || '<tr><td colspan="3" class="muted">مرحله‌ای ثبت نشده</td></tr>'}</tbody></table>
<h2>بسته‌های تحویل</h2><table><thead><tr><th>شناسه</th><th>نسخه</th><th>مسیر</th></tr></thead><tbody>${deliveryRows || '<tr><td colspan="3" class="muted">هنوز بسته تحویلی ساخته نشده است.</td></tr>'}</tbody></table>
${project.workspace ? `<p class="muted">پوشه محصول: <code dir="ltr">${esc(project.workspace)}</code></p>` : ''}
<p class="muted">این صفحه معرفی محصول است. پیش‌نمایش تعاملی فقط برای محصولاتی که خروجی وب استاتیک دارند در دسترس است. <a href="/">بازگشت به داشبورد</a></p>
</main></body></html>`;
}

/**
 * Rewrites root-absolute asset URLs ("/css/style.css") to the preview prefix
 * so a product designed to be served from "/" also renders under /preview/<id>/.
 */
export function rewriteRootUrls(text, prefix) {
  const p = prefix.replace(/\/$/, '');
  return String(text)
    .replace(/\b(href|src|action|poster|data-src)=("|')\/(?!\/)/gi, (_m, attr, quote) => `${attr}=${quote}${p}/`)
    .replace(/url\((\s*["']?)\/(?!\/)/gi, (_m, quote) => `url(${quote}${p}/`);
}

const REWRITABLE = /^(text\/html|text\/css)/;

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
  let rel = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname;  try {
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
  const contentType = MIME[path.extname(real).toLowerCase()] || 'application/octet-stream';
  const headers = {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self'"
  };
  if (req.method === 'HEAD') {
    res.writeHead(200, headers);
    return res.end();
  }
  if (REWRITABLE.test(contentType)) {
    const rewritten = rewriteRootUrls(fs.readFileSync(real, 'utf8'), prefix);
    res.writeHead(200, headers);
    return res.end(rewritten);
  }
  res.writeHead(200, headers);
  fs.createReadStream(real).pipe(res);
}

function safeIsDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}
