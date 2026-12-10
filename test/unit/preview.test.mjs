import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectPreviewRoot, previewInfo, servePreview } from '../../src/company/preview.mjs';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'company-preview-'));
}

import { Writable } from 'node:stream';

function fakeRes() {
  const chunks = [];
  const res = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(Buffer.from(chunk));
      cb();
    }
  });
  res.status = null;
  res.headers = null;
  res.writeHead = (status, headers) => {
    res.status = status;
    res.headers = headers || {};
  };
  res.body = () => Buffer.concat(chunks).toString();
  return res;
}

function served(pathname, project, method = 'GET') {
  const res = fakeRes();
  servePreview({ method }, res, { project, pathname });
  return new Promise((resolve) => res.on('finish', () => resolve(res)));
}

test('detects index.html in dist and at the project root', () => {
  const dir = tmpDir();
  assert.equal(detectPreviewRoot(dir), null);
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<h1>hi</h1>');
  const root = detectPreviewRoot(dir);
  assert.equal(root.entry, 'index.html');
  assert.match(root.dir, /dist$/);
  const info = previewInfo({ id: 'prj_x', workspace: dir });
  assert.equal(info.available, true);
  assert.equal(info.url, '/preview/prj_x/index.html');
});

test('falls back to a single html file at the root', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'game.html'), '<canvas></canvas>');
  assert.equal(detectPreviewRoot(dir).entry, 'game.html');
});

test('serves files with mime type and blocks traversal outside the root', async () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<h1>ok</h1>');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'top secret');
  const project = { id: 'prj_1', workspace: dir };

  const res = await served('/preview/prj_1/', project);
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body(), /<h1>ok<\/h1>/);

  const traversal = await served('/preview/prj_1/..%2f..%2fsecret.txt', project);
  assert.equal(traversal.status, 404);

  const symlink = path.join(dir, 'dist', 'escape.txt');
  fs.symlinkSync(path.join(dir, 'secret.txt'), symlink);
  const escaped = await served('/preview/prj_1/escape.txt', project);
  assert.equal(escaped.status, 403);

  const missing = await served('/preview/prj_1/nope.css', project);
  assert.equal(missing.status, 404);

  const post = await served('/preview/prj_1/index.html', project, 'POST');
  assert.equal(post.status, 405);
});

test('projects without a web build report a clear message', () => {
  const info = previewInfo({ id: 'prj_y', workspace: tmpDir() });
  assert.equal(info.available, false);
  assert.match(info.message, /پیش‌نمایش وب ندارد/);
});
