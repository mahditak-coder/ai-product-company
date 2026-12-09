import { loadConfig, ensureDirs } from '../core/config.mjs';
import { openDatabase } from '../core/db.mjs';
import { EventLog } from '../core/events.mjs';
import { CompanyMemory } from '../memory/memory.mjs';
import { createDefaultRegistry } from '../engines/registry.mjs';
import { ModelManager } from '../models/manager.mjs';
import { Approvals, SecretVault } from '../security/approvals.mjs';
import { checkCommand } from '../security/policy.mjs';
import { DeliverySystem } from './delivery.mjs';
import { Orchestrator } from './orchestrator.mjs';
import { CEOAgent } from '../agents/ceo.mjs';
import { SubQClient, SUBQ_KNOWN_MODELS } from '../models/subq.mjs';
import { IntegrationStatus } from '../models/integration-status.mjs';

/**
 * Composition root: builds one fully wired company instance.
 * `dbPath: ':memory:'` is used by tests.
 */
export function createCompany(overrides = {}) {
  const config = loadConfig(overrides);
  if (config.dbPath !== ':memory:') ensureDirs(config);
  const db = openDatabase(config.dbPath);
  const events = new EventLog(db, config.dbPath === ':memory:' ? null : config.logDir);
  const memory = new CompanyMemory(db);
  const engines = createDefaultRegistry(config);
  const models = new ModelManager(db, {
    providers: config.modelProviders || defaultProviders(),
    budget: { maxRetriesPerTask: 2, allowAutomaticProviderSwitch: false }
  });
  const approvals = new Approvals(db);
  const vault = new SecretVault(config.secretsPath);
  const delivery = new DeliverySystem({ db, config, events });
  const orchestrator = new Orchestrator({ db, config, engines, memory, modelManager: models, events, approvals, delivery });
  const ceo = new CEOAgent({ orchestrator, engines, memory, events, config });
  const integrations = new IntegrationStatus(db);
  const subq = new SubQClient({
    apiKey: vault.get('SUBQ_API_KEY') || process.env.SUBQ_API_KEY || null,
    baseUrl: config.subq?.baseUrl || 'https://api.subq.ai/v1',
    timeoutMs: config.subq?.timeoutMs || 120000
  });

  return { config, db, events, memory, engines, models, approvals, vault, delivery, orchestrator, ceo, policy: checkCommand, subq, integrations };
}

function defaultProviders() {
  return [
    {
      id: 'subq',
      name: 'SubQ',
      apiKeyRef: 'SUBQ_API_KEY',
      baseUrl: 'https://api.subq.ai/v1',
      models: SUBQ_KNOWN_MODELS.map((m) => ({ ...m, inputPer1k: 0, outputPer1k: 0 }))
    },
    {
      id: 'opencode',
      name: 'OpenCode Zen',
      apiKeyRef: 'OPENCODE_API_KEY',
      models: [{ id: 'default', name: 'OpenCode default', tasks: ['planning', 'coding', 'research', 'review'], inputPer1k: 0, outputPer1k: 0 }]
    }
  ];
}
