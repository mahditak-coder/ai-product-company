import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const DEFAULT_DATA_DIR = path.join(process.cwd(), 'company-data');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function envFile(file) {
  const values = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    // no env file
  }
  return values;
}

/**
 * Loads company configuration from (lowest to highest precedence):
 * defaults -> company.config.json -> .env -> environment variables.
 */
export function loadConfig(overrides = {}) {
  const root = overrides.root || process.cwd();
  const dataDir = overrides.dataDir || process.env.COMPANY_DATA_DIR || path.join(root, 'company-data');
  const fileConfig = readJson(path.join(root, 'company.config.json'), {});
  const envVars = { ...envFile(path.join(root, '.env')), ...process.env };

  const config = {
    root,
    dataDir,
    projectsDir: path.join(dataDir, 'projects'),
    deliveriesDir: path.join(dataDir, 'deliveries'),
    logDir: path.join(dataDir, 'logs'),
    runsDir: path.join(dataDir, 'runs'),
    dbPath: path.join(dataDir, 'company.db'),
    secretsPath: path.join(dataDir, 'secrets.json'),
    host: '127.0.0.1',
    port: 4123,
    maxConcurrentAgents: 2,
    staleAfterMinutes: 15,
    defaultProjectBudgetUsd: 25,
    requireApprovalFor: ['git_push', 'publish', 'payment', 'data_delete', 'external_post'],
    opencode: {
      mode: 'cli', // cli | api
      bin: 'opencode',
      serverUrl: '',
      serverPasswordEnv: 'OPENCODE_SERVER_PASSWORD',
      // Local OpenCode service credential file (created by OpenCode itself).
      serverPasswordFile: path.join(os.homedir(), '.config/opencode/service-stable.json'),
      model: '',
      agent: ''
    },
    vscode: {
      mode: 'manual', // manual | extension
      codeServerBin: 'code-server',
      workspace: ''
    },
    ...fileConfig,
    ...overrides
  };

  if (envVars.COMPANY_PORT) config.port = Number(envVars.COMPANY_PORT);
  if (envVars.COMPANY_HOST) config.host = envVars.COMPANY_HOST;
  if (envVars.COMPANY_BUDGET_USD) config.defaultProjectBudgetUsd = Number(envVars.COMPANY_BUDGET_USD);
  if (envVars.OPENCODE_SERVER_URL) config.opencode.serverUrl = envVars.OPENCODE_SERVER_URL;
  if (envVars.OPENCODE_MODEL) config.opencode.model = envVars.OPENCODE_MODEL;
  if (envVars.OPENCODE_SERVER_PASSWORD_FILE) config.opencode.serverPasswordFile = envVars.OPENCODE_SERVER_PASSWORD_FILE;

  if (!config.opencode.serverUrl) {
    // OpenCode's background service is the supported local server.
    config.opencode.serverUrl = 'http://127.0.0.1:52031';
  }

  config.hostname = os.hostname();
  return config;
}

export function ensureDirs(config) {
  for (const dir of [config.dataDir, config.projectsDir, config.deliveriesDir, config.logDir, config.runsDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Resolves the OpenCode service password from the environment or the local
 * service credential file. The value is never logged or persisted by us.
 */
export function resolveOpencodePassword(config) {
  const fromEnv = process.env[config.opencode.serverPasswordEnv];
  if (fromEnv) return fromEnv;
  try {
    const file = config.opencode.serverPasswordFile;
    if (!file) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data.password || data.token || null;
  } catch {
    return null;
  }
}
