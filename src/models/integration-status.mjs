import { nowIso } from '../core/ids.mjs';

/** Persists connectivity status of external integrations for dashboard/CLI. */
export class IntegrationStatus {
  constructor(db) {
    this.db = db;
  }

  set(name, { status, detail = null }) {
    this.db
      .prepare(
        `INSERT INTO integrations (name, status, detail, checked_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET status = excluded.status, detail = excluded.detail, checked_at = excluded.checked_at`
      )
      .run(name, status, detail, nowIso());
    return this.get(name);
  }

  get(name) {
    const row = this.db.prepare('SELECT * FROM integrations WHERE name = ?').get(name);
    return row ? { name: row.name, status: row.status, detail: row.detail, checkedAt: row.checked_at } : null;
  }

  list() {
    return this.db.prepare('SELECT * FROM integrations ORDER BY name').all().map((row) => ({
      name: row.name,
      status: row.status,
      detail: row.detail,
      checkedAt: row.checked_at
    }));
  }
}
