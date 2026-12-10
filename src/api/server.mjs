import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUBQ_DEFAULT_MODEL } from '../models/subq.mjs';
import { previewInfo, servePreview, detectPreviewRoot, renderProductOverview } from '../company/preview.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(HERE, '../../web');

/**
 * HTTP API + static Persian dashboard.
 * API routes mirror the company domain; every response is real data from SQLite.
 */
export function createApiHandler(company) {
  const { orchestrator, ceo, memory, models, engines, approvals, delivery, events, config } = company;
  const jobs = new Map();

  function startJob(kind, projectId, work) {
    const id = `job_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
    const job = { id, kind, projectId, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null };
    jobs.set(id, job);
    Promise.resolve()
      .then(work)
      .then((result) => Object.assign(job, { status: 'done', result, finishedAt: new Date().toISOString() }))
      .catch((err) => Object.assign(job, { status: 'failed', error: err.message, finishedAt: new Date().toISOString() }));
    return { id, kind, projectId, status: job.status };
  }

  function jobView(job) {
    return {
      id: job.id,
      kind: job.kind,
      projectId: job.projectId,
      status: job.status,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      error: job.error,
      result: job.status === 'done' ? job.result : null
    };
  }

  const routes = [
    ['GET', /^\/api\/health$/, async () => ({ ok: true, name: 'AI Product Company', time: new Date().toISOString(), platform: process.platform })],
    ['GET', /^\/api\/projects$/, async () => orchestrator.listProjects()],
    ['POST', /^\/api\/projects$/, async (_m, body) => ceo.intake(body.request, { name: body.name, budgetUsd: body.budgetUsd })],
    ['GET', /^\/api\/projects\/([^/]+)$/, async (m) => orchestrator.getProject(m[1])],
    ['GET', /^\/api\/projects\/([^/]+)\/status$/, async (m) => orchestrator.status(m[1])],
    ['POST', /^\/api\/projects\/([^/]+)\/run$/, async (m, body) => startJob('project_run', m[1], async () => {
      const result = await orchestrator.runProject(m[1], { engineId: body.engineId, model: body.model });
      return { project: result.project, results: result.results.map((r) => ({ name: r.name, status: r.status })), report: ceo.report(m[1]) };
    })],
    ['POST', /^\/api\/projects\/([^/]+)\/resume$/, async (m, body) => startJob('project_resume', m[1], async () => {
      const result = await orchestrator.resumeProject(m[1], { engineId: body.engineId, model: body.model });
      return { project: result.project, results: result.results.map((r) => ({ name: r.name, status: r.status })), report: ceo.report(m[1]) };
    })],
    ['POST', /^\/api\/projects\/([^/]+)\/stages\/([^/]+)\/run$/, async (m, body) => startJob('stage_run', m[1], async () => orchestrator.runStage(m[1], m[2], { engineId: body.engineId, model: body.model }))],
    ['GET', /^\/api\/jobs$/, async () => [...jobs.values()].map(jobView)],
    ['GET', /^\/api\/jobs\/([^/]+)$/, async (m) => {
      const job = jobs.get(m[1]);
      if (!job) throw new Error('job not found');
      return jobView(job);
    }],
    ['POST', /^\/api\/projects\/([^/]+)\/stop$/, async (m) => orchestrator.stopProject(m[1])],
    ['GET', /^\/api\/projects\/([^/]+)\/tasks$/, async (m) => orchestrator.listTasks(m[1])],
    ['GET', /^\/api\/projects\/([^/]+)\/preview$/, async (m) => {
      const project = orchestrator.getProject(m[1]);
      if (!project) throw new Error('پروژه یافت نشد');
      return previewInfo(project);
    }],
    ['GET', /^\/api\/memory$/, async (_m, _b, query) => memory.recall({ kind: query.get('kind') || undefined, query: query.get('q') || undefined, limit: Number(query.get('limit') || 20) })],
    ['GET', /^\/api\/models$/, async () => ({ providers: models.listProviders(), usage: models.usageSummary() })],
    ['GET', /^\/api\/engines$/, async () => {
      const out = [];
      for (const e of engines.list()) {
        const engine = engines.get(e.id);
        out.push({ id: e.id, ...(engine.available ? await engine.available() : {}), status: engine.status?.() || {} });
      }
      return out;
    }],
    ['GET', /^\/api\/agents$/, async () => {
      const { SPECIALIST_ROLES, CEO } = await import('../../agents/catalog.mjs');
      return { ceo: CEO, specialists: SPECIALIST_ROLES };
    }],
    ['GET', /^\/api\/approvals$/, async () => approvals.list()],
    ['POST', /^\/api\/approvals\/([^/]+)\/decide$/, async (m, body) => approvals.decide(m[1], body.status)],
    ['GET', /^\/api\/deliveries$/, async (_m, _b, query) => delivery.listDeliveries(query.get('projectId') || undefined)],
    ['POST', /^\/api\/deliveries\/([^/]+)\/verify$/, async (m) => delivery.verifyDelivery(m[1])],
    ['GET', /^\/api\/integrations$/, async () => {
      const vscode = engines.get('vscode');
      return {
        subq: {
          keyConfigured: company.subq.hasKey(),
          baseUrl: company.subq.baseUrl,
          defaultModel: SUBQ_DEFAULT_MODEL,
          lastCheck: company.integrations.get('subq')
        },
        vscode: vscode ? await vscode.status() : null,
        opencode: { serverUrl: config.opencode.serverUrl }
      };
    }],
    ['GET', /^\/api\/events$/, async (_m, _b, query) => events.recent(Number(query.get('limit') || 50))],
    ['GET', /^\/api\/config$/, async () => ({
      host: config.host,
      port: config.port,
      dataDir: config.dataDir,
      opencode: { serverUrl: config.opencode.serverUrl, mode: config.opencode.mode },
      defaultProjectBudgetUsd: config.defaultProjectBudgetUsd,
      maxConcurrentAgents: config.maxConcurrentAgents,
      requireApprovalFor: config.requireApprovalFor
    })]
  ];

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/preview/')) {
        const projectId = url.pathname.split('/')[2];
        const project = orchestrator.getProject(projectId);
        if (!project) return sendJson(res, 404, { ok: false, error: 'پروژه یافت نشد' });
        if (!detectPreviewRoot(project.workspace)) {
          const html = renderProductOverview(project, {
            status: orchestrator.status(projectId),
            deliveries: delivery.listDeliveries(projectId)
          });
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
          return res.end(html);
        }
        return servePreview(req, res, { project, pathname: url.pathname });
      }
      if (url.pathname.startsWith('/api/')) {
        const method = req.method.toUpperCase();
        for (const [routeMethod, re, handler] of routes) {
          const match = url.pathname.match(re);
          if (routeMethod === method && match) {
            const body = method === 'GET' ? {} : await readBody(req);
            const data = await handler(match, body || {}, url.searchParams);
            return sendJson(res, 200, { ok: true, data });
          }
        }
        return sendJson(res, 404, { ok: false, error: 'مسیر API یافت نشد' });
      }
      return serveStatic(req, res, url.pathname);
    } catch (err) {
      company.events.emit({ level: 'error', scope: 'api', message: err.message });
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  };
}

export function startServer(company, { port = 4123, host = '127.0.0.1' } = {}) {
  const handler = createApiHandler(company);
  const server = http.createServer(handler);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({ server, port: server.address().port, host }));
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 2_000_000) req.destroy();
    });
    req.on('end', () => {
      if (!data.trim()) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error('بدنه JSON نامعتبر است'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function serveStatic(req, res, pathname) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml' };
  let target = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(WEB_ROOT, target));
  if (!file.startsWith(WEB_ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}
