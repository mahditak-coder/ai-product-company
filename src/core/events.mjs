import fs from 'node:fs';
import path from 'node:path';
import { nowIso } from './ids.mjs';
import { redact } from './redact.mjs';

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify(String(value));
  }
}

/** Structured company event log: SQLite table + append-only JSONL file. */
export class EventLog {
  constructor(db, logDir) {
    this.db = db;
    this.logDir = logDir;
    this.insert = db.prepare(
      'INSERT INTO events (ts, level, scope, project_id, message, data) VALUES (?, ?, ?, ?, ?, ?)'
    );
    if (logDir) fs.mkdirSync(logDir, { recursive: true });
  }

  emit({ level = 'info', scope = 'company', projectId = null, message, data = null }) {
    const ts = nowIso();
    const safeMessage = redact(message);
    const safeData = data == null ? null : redact(safeJson(data));
    this.insert.run(ts, level, scope, projectId, safeMessage, safeData);
    if (this.logDir) {
      const day = ts.slice(0, 10);
      const line = JSON.stringify({ ts, level, scope, projectId, message: safeMessage, data: safeData ? JSON.parse(safeData) : null });
      fs.appendFileSync(path.join(this.logDir, `${day}.jsonl`), line + '\n');
    }
    return { ts, level, scope, projectId, message: safeMessage };
  }

  recent(limit = 50) {
    return this.db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(limit);
  }

  forProject(projectId, limit = 200) {
    return this.db
      .prepare('SELECT * FROM events WHERE project_id = ? ORDER BY id DESC LIMIT ?')
      .all(projectId, limit);
  }
}

/** Simple console logger that also redacts. */
export function createLogger(prefix = 'company') {
  const write = (level, args) => {
    const msg = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    const line = `[${nowIso()}] ${level} ${prefix} ${redact(msg)}`;
    if (level === 'error') console.error(line);
    else console.log(line);
  };
  return {
    info: (...a) => write('info', a),
    warn: (...a) => write('warn', a),
    error: (...a) => write('error', a),
    debug: (...a) => write('debug', a)
  };
}
