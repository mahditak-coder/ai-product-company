import { runCommand, versionOf } from './process.mjs';

/**
 * Secondary engineering engine: VS Code / code-server.
 * - manual mode: opens a workspace for human review (real `code-server` binary).
 * - extension mode: intended to drive the OpenCode VS Code extension;
 *   marked BLOCKED until the extension is configured and verified.
 */
export class VsCodeEngine {
  constructor({ codeServerBin = 'code-server', workspace = '', mode = 'manual' } = {}) {
    this.id = 'vscode';
    this.kind = 'engineering';
    this.codeServerBin = codeServerBin;
    this.workspace = workspace;
    this.mode = mode;
    this.process = null;
  }

  available() {
    const version = versionOf(this.codeServerBin);
    return { available: Boolean(version), version };
  }

  status() {
    return {
      id: this.id,
      mode: this.mode,
      running: Boolean(this.process),
      workspace: this.workspace,
      control: this.mode === 'extension' ? 'BLOCKED (extension not configured)' : 'manual'
    };
  }

  async start({ workspace = this.workspace, port = 8080, auth = 'none' } = {}) {
    if (!workspace) throw new Error('workspace is required');
    const args = [`--bind-addr 127.0.0.1:${port}`, `--auth ${auth}`, '--disable-telemetry', `"${workspace}"`];
    const promise = runCommand(`${this.codeServerBin} ${args.join(' ')}`, { cwd: workspace });
    this.process = promise;
    return { started: true, url: `http://127.0.0.1:${port}`, workspace };
  }

  async stop() {
    this.process = null;
    return { stopped: true };
  }

  /** Delegates a coding task to VS Code by opening the workspace for review. */
  async startTask({ workspace, taskFile }) {
    if (this.mode !== 'extension') {
      return { ok: false, status: 'BLOCKED', reason: 'mode manual: VS Code is for human review only', workspace, taskFile };
    }
    return { ok: false, status: 'BLOCKED', reason: 'OpenCode VS Code extension control is not configured' };
  }
}
