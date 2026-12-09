import { nowIso } from '../core/ids.mjs';

/**
 * Model Provider Manager.
 * - multiple providers / API keys (key names only, values come from SecretVault)
 * - task-type based model selection
 * - usage and cost tracking, per-project budget caps, per-agent limits
 * - explicit policy required for automatic provider switching
 */
export class ModelManager {
  constructor(db, { providers = [], budget = {} } = {}) {
    this.db = db;
    this.providers = new Map();
    this.policy = {
      allowAutomaticProviderSwitch: false,
      maxRetriesPerTask: 2,
      ...budget
    };
    for (const provider of providers) this.register(provider);
  }

  register(provider) {
    if (!provider.id) throw new Error('provider.id is required');
    this.providers.set(provider.id, {
      id: provider.id,
      name: provider.name || provider.id,
      apiKeyRef: provider.apiKeyRef || `${provider.id.toUpperCase()}_API_KEY`,
      baseUrl: provider.baseUrl || null,
      models: provider.models || []
    });
    return this.providers.get(provider.id);
  }

  listProviders() {
    return [...this.providers.values()].map((p) => ({ ...p, models: p.models.map((m) => ({ ...m })) }));
  }

  getModel(ref) {
    if (!ref) return null;
    const [providerId, modelId] = String(ref).split('/');
    const provider = this.providers.get(providerId);
    if (!provider) return null;
    const model = provider.models.find((m) => m.id === modelId);
    return model ? { provider, model } : null;
  }

  /** Picks the cheapest capable model for a task type, honoring explicit overrides. */
  selectModel(taskType, { prefer } = {}) {
    if (prefer) {
      const found = this.getModel(prefer);
      if (found) return { ...found, reason: 'explicit' };
    }
    const candidates = [];
    for (const provider of this.providers.values()) {
      for (const model of provider.models) {
        if ((model.tasks || []).includes(taskType)) candidates.push({ provider, model });
      }
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => (a.model.inputPer1k ?? 0) + (a.model.outputPer1k ?? 0) - ((b.model.inputPer1k ?? 0) + (b.model.outputPer1k ?? 0)));
    return { ...candidates[0], reason: 'cheapest-capable' };
  }

  estimateCost(model, tokensIn, tokensOut) {
    return ((tokensIn || 0) / 1000) * (model.inputPer1k || 0) + ((tokensOut || 0) / 1000) * (model.outputPer1k || 0);
  }

  recordUsage({ projectId = null, agentRole = null, provider, model, tokensIn = 0, tokensOut = 0, costUsd = null }) {
    const found = this.getModel(`${provider}/${model}`);
    const cost = costUsd ?? (found ? this.estimateCost(found.model, tokensIn, tokensOut) : 0);
    this.db
      .prepare('INSERT INTO model_usage (ts, project_id, agent_role, provider, model, tokens_in, tokens_out, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(nowIso(), projectId, agentRole, provider, model, tokensIn, tokensOut, cost);
    if (projectId) {
      this.db.prepare('UPDATE projects SET spent_usd = spent_usd + ?, updated_at = ? WHERE id = ?').run(cost, nowIso(), projectId);
    }
    return { cost, provider, model, tokensIn, tokensOut };
  }

  projectSpent(projectId) {
    const row = this.db.prepare('SELECT spent_usd FROM projects WHERE id = ?').get(projectId);
    return row ? row.spent_usd : 0;
  }

  /** Throws when a project would exceed its budget. */
  assertBudget(projectId, extraCost = 0) {
    const row = this.db.prepare('SELECT budget_usd, spent_usd FROM projects WHERE id = ?').get(projectId);
    if (!row) return true;
    if (row.spent_usd + extraCost > row.budget_usd) {
      const err = new Error(`بودجه پروژه تمام شده است (سقف ${row.budget_usd}$، مصرف ${row.spent_usd.toFixed(2)}$)`);
      err.code = 'BUDGET_EXCEEDED';
      throw err;
    }
    return true;
  }

  usageSummary(projectId = null) {
    const sql = projectId
      ? 'SELECT provider, model, SUM(tokens_in) tin, SUM(tokens_out) tout, SUM(cost_usd) cost, COUNT(*) calls FROM model_usage WHERE project_id = ? GROUP BY provider, model'
      : 'SELECT provider, model, SUM(tokens_in) tin, SUM(tokens_out) tout, SUM(cost_usd) cost, COUNT(*) calls FROM model_usage GROUP BY provider, model';
    const rows = projectId ? this.db.prepare(sql).all(projectId) : this.db.prepare(sql).all();
    return rows.map((r) => ({
      provider: r.provider,
      model: r.model,
      tokensIn: r.tin,
      tokensOut: r.tout,
      costUsd: r.cost,
      calls: r.calls
    }));
  }
}
