/**
 * Primary engineering engine over OpenCode's HTTP API (v2 server).
 * Endpoints are taken from the live OpenAPI document served by
 * `opencode serve` / the background service (`/openapi.json`).
 */
export class OpenCodeApiEngine {
  constructor({ serverUrl, password = null, directory = null, model = null, agent = null, timeoutMs = 900000 } = {}) {
    this.id = 'opencode-api';
    this.kind = 'engineering';
    this.serverUrl = String(serverUrl || '').replace(/\/$/, '');
    this.password = password;
    this.directory = directory;
    this.model = model;
    this.agent = agent;
    this.timeoutMs = timeoutMs;
  }

  async request(method, path, body) {
    const headers = { 'content-type': 'application/json' };
    if (this.directory) headers['x-opencode-directory'] = this.directory;
    if (this.password) headers.authorization = `Basic ${Buffer.from(`opencode:${this.password}`).toString('base64')}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(`${this.serverUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      });
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      if (!res.ok) {
        const err = new Error(`OpenCode API ${method} ${path} -> ${res.status}: ${json?.message || text.slice(0, 300)}`);
        err.status = res.status;
        throw err;
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  async available() {
    if (!this.serverUrl) return { available: false, version: null, reason: 'serverUrl not configured' };
    try {
      const info = await this.request('GET', '/api/info');
      return { available: true, version: info?.version || info?.app?.version || 'unknown', info };
    } catch (err) {
      return { available: false, version: null, reason: err.message };
    }
  }

  status() {
    return { id: this.id, serverUrl: this.serverUrl, reachable: null };
  }

  async createSession({ title, directory } = {}) {
    const body = {};
    if (title) body.title = title;
    if (directory || this.directory) body.directory = directory || this.directory;
    return this.request('POST', '/api/session', body);
  }

  async prompt(sessionId, { text, model, agent, noReply = false } = {}) {
    const body = { parts: [{ type: 'text', text }] };
    const chosenModel = model || this.model;
    if (chosenModel) {
      const [providerID, ...rest] = chosenModel.split('/');
      body.model = { providerID, modelID: rest.join('/') };
    }
    if (agent || this.agent) body.agent = agent || this.agent;
    if (noReply) body.noReply = true;
    return this.request('POST', `/api/session/${encodeURIComponent(sessionId)}/prompt`, body);
  }

  async messages(sessionId) {
    return this.request('GET', `/api/session/${encodeURIComponent(sessionId)}/message`);
  }

  async interrupt(sessionId) {
    return this.request('POST', `/api/session/${encodeURIComponent(sessionId)}/interrupt`, {});
  }

  async permissions(sessionId) {
    return this.request('GET', `/api/session/${encodeURIComponent(sessionId)}/permission`);
  }

  async replyPermission(sessionId, requestId, reply = 'once') {
    return this.request('POST', `/api/session/${encodeURIComponent(sessionId)}/permission/${encodeURIComponent(requestId)}/reply`, { reply });
  }

  async models() {
    return this.request('GET', '/api/model');
  }

  async providers() {
    return this.request('GET', '/api/provider');
  }

  async agents() {
    return this.request('GET', '/api/agent');
  }

  /**
   * Runs one task end-to-end: session -> prompt -> wait -> collect text.
   * Uses the `wait` endpoint when present, else polls messages.
   */
  async start({ prompt: text, title, model, agent, directory, timeoutMs } = {}) {
    const deadline = Date.now() + (timeoutMs || this.timeoutMs);
    const session = await this.createSession({ title: title || 'company-task', directory });
    const sessionId = session.id || session.sessionID;
    await this.prompt(sessionId, { text, model, agent });
    let last = '';
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 3000));
      const list = await this.messages(sessionId).catch(() => []);
      const messages = Array.isArray(list) ? list : list?.data || [];
      last = collectAssistantText(messages);
      const idle = messages.length > 0 && messages[messages.length - 1]?.info?.finish === true;
      if (idle) break;
    }
    const list = await this.messages(sessionId).catch(() => []);
    const messages = Array.isArray(list) ? list : list?.data || [];
    const usage = collectUsage(messages);
    return { ok: true, sessionId, text: collectAssistantText(messages) || last, ...usage };
  }

  async stop(sessionId) {
    if (!sessionId) return { stopped: false };
    await this.interrupt(sessionId);
    return { stopped: true, sessionId };
  }
}

export function collectAssistantText(messages) {
  let out = '';
  for (const message of messages || []) {
    const info = message.info || message;
    if (info.role && info.role !== 'assistant') continue;
    for (const part of message.parts || []) {
      if (part.type === 'text' && part.text) out += part.text;
    }
  }
  return out;
}

export function collectUsage(messages) {
  const usage = { tokensIn: 0, tokensOut: 0, costUsd: 0 };
  for (const message of messages || []) {
    const info = message.info || message;
    if (info.tokens) {
      usage.tokensIn += info.tokens.input || 0;
      usage.tokensOut += info.tokens.output || 0;
    }
    if (typeof info.cost === 'number') usage.costUsd += info.cost;
  }
  return usage;
}
