import fs from 'node:fs';
import path from 'node:path';
import { newId, nowIso } from '../core/ids.mjs';

/** Human approval queue for sensitive actions (push, publish, payment, delete). */
export class Approvals {
  constructor(db) {
    this.db = db;
  }

  request({ action, reason, projectId = null }) {
    const id = newId('apv');
    this.db
      .prepare('INSERT INTO approvals (id, project_id, action, reason, status, requested_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, projectId, action, reason || '', 'pending', nowIso());
    return { id, action, reason, status: 'pending', projectId };
  }

  decide(id, status, decidedBy = 'user') {
    if (!['approved', 'rejected'].includes(status)) throw new Error('status must be approved or rejected');
    this.db
      .prepare('UPDATE approvals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?')
      .run(status, nowIso(), decidedBy, id);
    return this.get(id);
  }

  get(id) {
    const row = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id);
    return row ? mapApproval(row) : null;
  }

  isApproved(action, projectId = null) {
    const row = this.db
      .prepare(
        "SELECT * FROM approvals WHERE action = ? AND status = 'approved' AND (project_id IS ? OR project_id = ?) ORDER BY decided_at DESC LIMIT 1"
      )
      .get(action, projectId, projectId);
    return Boolean(row);
  }

  pending() {
    return this.db.prepare("SELECT * FROM approvals WHERE status = 'pending' ORDER BY requested_at").all().map(mapApproval);
  }

  list(limit = 50) {
    return this.db.prepare('SELECT * FROM approvals ORDER BY requested_at DESC LIMIT ?').all(limit).map(mapApproval);
  }
}

function mapApproval(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    action: row.action,
    reason: row.reason,
    status: row.status,
    requestedAt: row.requested_at,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by
  };
}

/**
 * Secret vault. Values live in company-data/secrets.json (chmod 600)
 * or in environment variables. They are never returned raw to callers.
 */
export class SecretVault {
  constructor(filePath, env = process.env) {
    this.filePath = filePath;
    this.env = env;
  }

  read() {
    try {
      return JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    } catch {
      return {};
    }
  }

  get(name) {
    if (this.env[name]) return this.env[name];
    return this.read()[name] ?? null;
  }

  set(name, value) {
    const data = this.read();
    data[name] = value;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.chmodSync(this.filePath, 0o600);
    return { name, stored: true };
  }

  remove(name) {
    const data = this.read();
    delete data[name];
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  /** Names only, never values. */
  list() {
    const names = new Set(Object.keys(this.read()));
    for (const key of Object.keys(this.env)) {
      if (/^(OPENAI|ANTHROPIC|GOOGLE|GEMINI|SUBQ|DEEPSEEK|OPENROUTER|GROQ|MISTRAL|XAI)_API_KEY$/.test(key) && this.env[key]) {
        names.add(key);
      }
    }
    return [...names].sort().map((name) => ({ name, source: this.env[name] ? 'env' : 'vault' }));
  }

  /** Returns a masked hint such as "sk-...4f2a" for display. */
  hint(name) {
    const value = this.get(name);
    if (!value) return null;
    return value.length <= 8 ? '****' : `${value.slice(0, 3)}...${value.slice(-4)}`;
  }
}
