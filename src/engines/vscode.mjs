import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { runCommand, versionOf } from './process.mjs';

export const SUBQ_VSCODE_EXTENSION = 'andrewbutson.vscode-openai';

/**
 * Secondary engineering engine: VS Code / code-server.
 *
 * Real capabilities on Termux:
 * - opens a project workspace, edits files and runs an integrated terminal
 * - can host web-compatible extensions (e.g. an OpenAI-compatible chat client)
 * Limitations:
 * - code-server is VS Code OSS (web): the official SubQ flow needs GitHub
 *   Copilot Chat + BYOK, which is proprietary and not available here.
 * - Desktop-only extensions cannot be installed on the web platform.
 */
export class VsCodeEngine {
  constructor({ codeServerBin = 'code-server', workspace = '', mode = 'manual', pidFile = null, port = 8080, auth = 'none' } = {}) {
    this.id = 'vscode';
    this.kind = 'engineering';
    this.codeServerBin = codeServerBin;
    this.workspace = workspace;
    this.mode = mode;
    this.pidFile = pidFile;
    this.port = port;
    this.auth = auth;
  }

  available() {
    const version = versionOf(this.codeServerBin);
    return { available: Boolean(version), version };
  }

  userDir() {
    const dataHome = process.env.XDG_DATA_HOME || path.join(process.env.HOME || '', '.local', 'share');
    return path.join(dataHome, 'code-server', 'User');
  }

  settingsPath() {
    return path.join(this.userDir(), 'settings.json');
  }

  readSettings() {
    try {
      const text = fs.readFileSync(this.settingsPath(), 'utf8')
        // tolerate comments/trailing commas in VS Code settings
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/,(\s*[}\]])/g, '$1');
      return JSON.parse(text || '{}');
    } catch {
      return {};
    }
  }

  async extensions() {
    const result = await runCommand(`${this.codeServerBin} --list-extensions`, { timeoutMs: 60000 });
    if (!result.ok) return [];
    return result.stdout.split('\n').map((l) => l.trim().toLowerCase()).filter(Boolean);
  }

  isRunning() {
    return Boolean(this.runningInfo());
  }

  runningInfo() {
    if (!this.pidFile || !fs.existsSync(this.pidFile)) return null;
    const raw = fs.readFileSync(this.pidFile, 'utf8').trim();
    const [pidText, portText] = raw.split(':');
    const pid = Number(pidText);
    if (!pid) return null;
    try {
      process.kill(pid, 0);
      return { pid, port: Number(portText) || this.port };
    } catch {
      return null;
    }
  }

  async status() {
    const availability = this.available();
    const extensions = availability.available ? await this.extensions() : [];
    const settings = this.readSettings();
    const running = this.runningInfo();
    return {
      id: this.id,
      ...availability,
      server: 'code-server (VS Code OSS web)',
      running: Boolean(running),
      port: running?.port || this.port,
      extensions,
      subqConfigured: settings['vscode-openai.baseUrl'] === 'https://api.subq.ai/v1' && settings['vscode-openai.defaultModel'] === 'subq-savant-latest',
      workspace: this.workspace,
      control: 'editor + terminal usable; AI chat needs an API key entered in VS Code secret storage'
    };
  }

  /** Installs the OpenAI-compatible chat extension and points it at SubQ. */
  async setupSubq() {
    const extensions = await this.extensions();
    let installed = extensions.includes(SUBQ_VSCODE_EXTENSION);
    if (!installed) {
      const result = await runCommand(`${this.codeServerBin} --install-extension ${SUBQ_VSCODE_EXTENSION}`, { timeoutMs: 300000 });
      installed = result.ok && (await this.extensions()).includes(SUBQ_VSCODE_EXTENSION);
      if (!installed) {
        return { ok: false, status: 'BLOCKED', reason: `نصب افزونه ناموفق: ${result.stderr.slice(0, 300) || result.stdout.slice(0, 300)}` };
      }
    }

    const settings = this.readSettings();
    const merged = {
      ...settings,
      'vscode-openai.serviceProvider': 'Custom-OpenAI',
      'vscode-openai.baseUrl': 'https://api.subq.ai/v1',
      'vscode-openai.defaultModel': 'subq-savant-latest',
      'vscode-openai.authenticationMethod': 'api-key',
      'vscode-openai.conversation-configuration.temperature': 1,
      'vscode-openai.conversation-configuration.max-tokens': 32000
    };
    fs.mkdirSync(path.dirname(this.settingsPath()), { recursive: true });
    fs.writeFileSync(this.settingsPath(), JSON.stringify(merged, null, 2) + '\n');
    return {
      ok: true,
      status: 'PASS',
      extension: SUBQ_VSCODE_EXTENSION,
      settingsPath: this.settingsPath(),
      apiKeyEntry: 'کلید را در VS Code از Command Palette → «Register OpenAI Service» وارد کنید (SecretStorage، نه settings.json)',
      chatStatus: 'BLOCKED بدون کلید SubQ'
    };
  }

  async startServer({ workspace = this.workspace, port = this.port } = {}) {
    if (this.isRunning()) return { started: false, alreadyRunning: true, url: `http://127.0.0.1:${port}` };
    if (!workspace) throw new Error('workspace is required');
    fs.mkdirSync(path.dirname(this.pidFile), { recursive: true });
    const out = fs.openSync(path.join(path.dirname(this.pidFile), 'code-server.log'), 'a');
    const child = spawn(this.codeServerBin, ['--bind-addr', `127.0.0.1:${port}`, '--auth', this.auth, '--disable-telemetry', workspace], {
      detached: true,
      stdio: ['ignore', out, out]
    });
    child.unref();
    fs.writeFileSync(this.pidFile, `${child.pid}:${port}`);
    this.port = port;
    return { started: true, pid: child.pid, url: `http://127.0.0.1:${port}`, workspace };
  }

  async stopServer() {
    const running = this.runningInfo();
    if (!running) return { stopped: false, reason: 'not running' };
    try {
      process.kill(-running.pid, 'SIGTERM');
    } catch {
      try {
        process.kill(running.pid, 'SIGTERM');
      } catch {
        // already gone
      }
    }
    fs.rmSync(this.pidFile, { force: true });
    return { stopped: true, pid: running.pid };
  }

  /** Delegates a coding task to VS Code by opening the workspace for review. */
  async startTask({ workspace, taskFile }) {
    if (this.mode !== 'extension') {
      return { ok: false, status: 'BLOCKED', reason: 'mode manual: VS Code is for human review only', workspace, taskFile };
    }
    return { ok: false, status: 'BLOCKED', reason: 'OpenCode VS Code extension control is not configured' };
  }
}
