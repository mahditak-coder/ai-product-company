import { newId, nowIso } from '../core/ids.mjs';

/**
 * 16-stage product workflow with explicit PASS / FAIL / BLOCKED / NOT TESTED
 * statuses. A stage only becomes PASS through a quality gate with evidence.
 */
export const STAGES = [
  { key: 'request', name: 'دریافت درخواست', roles: ['product_manager'], gate: 'request_recorded' },
  { key: 'needs_analysis', name: 'تحلیل نیاز', roles: ['product_manager', 'market_researcher'], gate: 'needs_document' },
  { key: 'market_research', name: 'تحقیق بازار', roles: ['market_researcher'], gate: 'market_report' },
  { key: 'competitors', name: 'بررسی رقبا', roles: ['market_researcher'], gate: 'competitor_matrix' },
  { key: 'feasibility', name: 'امکان‌سنجی فنی و اقتصادی', roles: ['architect', 'market_researcher'], gate: 'feasibility_verdict' },
  { key: 'spec', name: 'تدوین مشخصات محصول', roles: ['product_manager'], gate: 'product_spec' },
  { key: 'architecture', name: 'طراحی معماری', roles: ['architect'], gate: 'architecture_doc' },
  { key: 'planning', name: 'برنامه‌ریزی', roles: ['product_manager', 'architect'], gate: 'plan_with_tasks' },
  { key: 'development', name: 'اجرای توسعه', roles: ['architect'], gate: 'code_built' },
  { key: 'testing', name: 'تست', roles: ['test_engineer'], gate: 'tests_executed' },
  { key: 'independent_review', name: 'بازبینی مستقل', roles: ['independent_reviewer'], gate: 'review_report' },
  { key: 'fixes', name: 'اصلاح', roles: ['architect'], gate: 'fixes_verified' },
  { key: 'build', name: 'ساخت خروجی', roles: ['devops'], gate: 'artifact_exists' },
  { key: 'packaging', name: 'بسته‌بندی', roles: ['release_manager'], gate: 'package_hashed' },
  { key: 'sales_readiness', name: 'آماده‌سازی فروش', roles: ['product_manager', 'release_manager'], gate: 'sales_assets' },
  { key: 'delivery', name: 'تحویل نهایی', roles: ['release_manager'], gate: 'delivery_manifest' }
];

export const STATUS = {
  PASS: 'PASS',
  FAIL: 'FAIL',
  BLOCKED: 'BLOCKED',
  NOT_TESTED: 'NOT TESTED'
};

export class Workflow {
  constructor(db) {
    this.db = db;
  }

  createStages(projectId) {
    const insert = this.db.prepare(
      'INSERT INTO stages (id, project_id, key, name, position, status) VALUES (?, ?, ?, ?, ?, ?)'
    );
    STAGES.forEach((stage, position) => {
      insert.run(newId('stg'), projectId, stage.key, stage.name, position, STATUS.NOT_TESTED);
    });
  }

  getStages(projectId) {
    return this.db
      .prepare('SELECT * FROM stages WHERE project_id = ? ORDER BY position')
      .all(projectId)
      .map((row) => ({
        id: row.id,
        key: row.key,
        name: row.name,
        position: row.position,
        status: row.status,
        evidence: row.evidence ? JSON.parse(row.evidence) : null,
        notes: row.notes,
        engine: row.engine,
        startedAt: row.started_at,
        finishedAt: row.finished_at
      }));
  }

  getStage(projectId, key) {
    return this.getStages(projectId).find((s) => s.key === key) || null;
  }

  start(projectId, key, { engine = null } = {}) {
    this.db
      .prepare("UPDATE stages SET status = ?, started_at = ?, engine = ? WHERE project_id = ? AND key = ?")
      .run('RUNNING', nowIso(), engine, projectId, key);
    return this.getStage(projectId, key);
  }

  /** Records the outcome of a stage together with machine-checkable evidence. */
  complete(projectId, key, { status, evidence = null, notes = null }) {    if (!Object.values(STATUS).includes(status)) throw new Error(`invalid status: ${status}`);
    if (status === STATUS.PASS && !evidence) {
      throw new Error('PASS بدون شواهد مجاز نیست (evidence required)');
    }
    this.db
      .prepare('UPDATE stages SET status = ?, evidence = ?, notes = ?, finished_at = ? WHERE project_id = ? AND key = ?')
      .run(status, evidence ? JSON.stringify(evidence) : null, notes, nowIso(), projectId, key);
    return this.getStage(projectId, key);
  }

  /** Clears a stage so it can be executed again from scratch. */
  reset(projectId, key) {
    this.db
      .prepare("UPDATE stages SET status = ?, evidence = NULL, notes = NULL, started_at = NULL, finished_at = NULL WHERE project_id = ? AND key = ?")
      .run(STATUS.NOT_TESTED, projectId, key);
    return this.getStage(projectId, key);
  }

  summary(projectId) {
    const stages = this.getStages(projectId);
    const counts = { PASS: 0, FAIL: 0, BLOCKED: 0, 'NOT TESTED': 0, RUNNING: 0 };
    for (const s of stages) counts[s.status] = (counts[s.status] || 0) + 1;
    return { total: stages.length, counts, stages };
  }
}
