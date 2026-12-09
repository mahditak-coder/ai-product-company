import { newId, nowIso } from '../core/ids.mjs';

export const MEMORY_KINDS = [
  'decision',
  'requirement',
  'lesson',
  'knowledge',
  'error',
  'test_result',
  'changelog',
  'market_research'
];

/** Persistent company memory backed by SQLite. */
export class CompanyMemory {
  constructor(db) {
    this.db = db;
    this.insertStmt = db.prepare(
      'INSERT INTO memory (id, kind, project_id, title, content, tags, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
  }

  remember({ kind, title, content, projectId = null, tags = [] }) {
    if (!MEMORY_KINDS.includes(kind)) throw new Error(`unknown memory kind: ${kind}`);
    const id = newId('mem');
    const createdAt = nowIso();
    this.insertStmt.run(id, kind, projectId, title, content, JSON.stringify(tags), createdAt);
    return { id, kind, title, content, projectId, tags, createdAt };
  }

  recall({ kind, projectId, query, limit = 20 } = {}) {
    const where = [];
    const params = [];
    if (kind) {
      where.push('kind = ?');
      params.push(kind);
    }
    if (projectId) {
      where.push('(project_id = ? OR project_id IS NULL)');
      params.push(projectId);
    }
    if (query) {
      where.push('(title LIKE ? OR content LIKE ? OR tags LIKE ?)');
      params.push(`%${query}%`, `%${query}%`, `%${query}%`);
    }
    const sql = `SELECT * FROM memory ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT ?`;
    return this.db.prepare(sql).all(...params, limit).map((row) => ({
      id: row.id,
      kind: row.kind,
      projectId: row.project_id,
      title: row.title,
      content: row.content,
      tags: row.tags ? JSON.parse(row.tags) : [],
      createdAt: row.created_at
    }));
  }

  summary() {
    return this.db
      .prepare('SELECT kind, COUNT(*) AS count FROM memory GROUP BY kind ORDER BY count DESC')
      .all();
  }
}
