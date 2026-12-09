import { runCommand, versionOf } from './process.mjs';

/**
 * Primary engineering engine: the OpenCode CLI.
 * Uses documented flags of `opencode run`: --session, --model, --agent,
 * --format json, --title, --archived, --auto, --file.
 */
export class OpenCodeCliEngine {
  constructor({ bin = 'opencode', model = '', agent = '', timeoutMs = 900000, auto = true } = {}) {
    this.id = 'opencode-cli';
    this.kind = 'engineering';
    this.bin = bin;
    this.model = model;
    this.agent = agent;
    this.timeoutMs = timeoutMs;
    this.auto = auto;
    this.running = new Map();
  }

  available() {
    const version = versionOf(this.bin);
    return { available: Boolean(version), version };
  }

  status() {
    return { id: this.id, running: this.running.size, sessions: [...this.running.keys()] };
  }

  buildArgs({ prompt, sessionId, workdir, model, agent }) {
    const args = ['run', '--format', 'json', '--archived', '--title', `company-${Date.now()}`];
    if (sessionId) args.push('--session', sessionId);
    const chosenModel = model || this.model;
    if (chosenModel) args.push('--model', chosenModel);
    const chosenAgent = agent || this.agent;
    if (chosenAgent) args.push('--agent', chosenAgent);
    if (this.auto) args.push('--auto');
    args.push(prompt);
    return { command: [this.bin, ...args.map(shellQuote)].join(' '), workdir };
  }

  async start(task) {
    const { prompt, workdir = process.cwd(), sessionId = null, model = '', agent = '', timeoutMs } = task;
    const built = this.buildArgs({ prompt, sessionId, workdir, model, agent });
    const key = sessionId || `run-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const promise = runCommand(built.command, {
      cwd: workdir,
      timeoutMs: timeoutMs || this.timeoutMs,
      onSpawn: (handle) => this.running.set(key, handle)
    });
    const result = await promise;
    this.running.delete(key);
    const parsed = parseOpenCodeJson(result.stdout);
    return {
      ok: result.ok,
      code: result.code,
      timedOut: result.timedOut,
      aborted: result.aborted,
      sessionId: parsed.sessionId || sessionId,
      text: parsed.text,
      error: parsed.error,
      costUsd: parsed.costUsd,
      tokensIn: parsed.tokensIn,
      tokensOut: parsed.tokensOut,
      rawStdout: result.stdout,
      stderr: result.stderr
    };
  }

  /** Immediately kills every running OpenCode process started by this engine. */
  async stop() {
    const handles = [...this.running.values()];
    for (const handle of handles) handle.abort();
    this.running.clear();
    return { stopped: handles.length > 0, killed: handles.length };
  }
}

function shellQuote(value) {
  const s = String(value);
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

/**
 * Parses `opencode run --format json` output. The event stream is
 * line-delimited JSON; we collect text, session id and usage tolerantly.
 */
export function parseOpenCodeJson(stdout) {
  const out = { text: '', sessionId: null, costUsd: 0, tokensIn: 0, tokensOut: 0, error: null };
  const lines = String(stdout || '').split('\n').filter((l) => l.trim().startsWith('{'));
  for (const line of lines) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const sid = event.sessionID || event.session_id || event.session?.id;
    if (sid) out.sessionId = sid;
    if (event.type === 'error' || event.error) {
      out.error = event.error?.message || event.message || 'engine error';
      continue;
    }
    const cost = event.cost ?? event.usage?.cost;
    if (typeof cost === 'number') out.costUsd += cost;
    const tin = event.tokens?.input ?? event.usage?.input_tokens;
    const tout = event.tokens?.output ?? event.usage?.output_tokens;
    if (typeof tin === 'number') out.tokensIn += tin;
    if (typeof tout === 'number') out.tokensOut += tout;
    const text = extractText(event);
    if (text) out.text += text;
  }
  if (!out.text && !out.error) out.text = String(stdout || '').trim();
  return out;
}

function extractText(event) {
  if (event.type === 'text' && typeof event.text === 'string') return event.text;
  if (event.part?.type === 'text' && typeof event.part.text === 'string') return event.part.text;
  if (typeof event.text === 'string' && !event.tokens) return event.text;
  if (event.message?.content && Array.isArray(event.message.content)) {
    return event.message.content.filter((c) => c.type === 'text').map((c) => c.text).join('');
  }
  return '';
}
