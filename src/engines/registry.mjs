import { OpenCodeCliEngine } from './opencode-cli.mjs';
import { OpenCodeApiEngine } from './opencode-api.mjs';
import { VsCodeEngine } from './vscode.mjs';
import { ClaudeCodeEngine } from './claude-code.mjs';
import { resolveOpencodePassword } from '../core/config.mjs';
import path from 'node:path';

/** Registry of engineering engines. New engines plug in without touching the core. */
export class EngineRegistry {
  constructor(engines = [], { preferredId = null } = {}) {
    this.engines = new Map();
    this.preferredId = preferredId;
    for (const engine of engines) this.register(engine);
  }

  register(engine) {
    if (!engine?.id) throw new Error('engine.id is required');
    this.engines.set(engine.id, engine);
    return engine;
  }

  get(id) {
    return this.engines.get(id) || null;
  }

  primary() {
    if (this.preferredId && this.get(this.preferredId)) return this.get(this.preferredId);
    return this.get('opencode-cli') || this.get('opencode-api');
  }

  list() {
    return [...this.engines.values()].map((e) => ({
      id: e.id,
      kind: e.kind,
      ...(typeof e.available === 'function' ? e.available() : {}),
      ...(typeof e.status === 'function' ? e.status() : {})
    }));
  }
}

export function createDefaultRegistry(config) {
  const preferredId = config.opencode.mode === 'api' ? 'opencode-api' : 'opencode-cli';
  return new EngineRegistry(
    [
    new OpenCodeApiEngine({
      serverUrl: config.opencode.serverUrl,
      password: resolveOpencodePassword(config),
      model: config.opencode.model || null,
      agent: config.opencode.agent || null
    }),
    new OpenCodeCliEngine({ bin: config.opencode.bin, model: config.opencode.model, agent: config.opencode.agent }),
    new VsCodeEngine({
      codeServerBin: config.vscode.codeServerBin,
      workspace: config.vscode.workspace,
      mode: config.vscode.mode,
      pidFile: path.join(config.dataDir, 'code-server.pid'),
      port: config.vscode.port || 8080
    }),
    new ClaudeCodeEngine()
    ],
    { preferredId }
  );
}

export { OpenCodeCliEngine, OpenCodeApiEngine, VsCodeEngine, ClaudeCodeEngine };
