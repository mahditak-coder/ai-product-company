import { runCommand, versionOf } from './process.mjs';

/**
 * Supplementary engineering engine: Claude Code CLI (documented headless mode
 * `claude -p "<prompt>" --output-format json`).
 */
export class ClaudeCodeEngine {
  constructor({ bin = 'claude', timeoutMs = 900000 } = {}) {
    this.id = 'claude-code';
    this.kind = 'engineering';
    this.bin = bin;
    this.timeoutMs = timeoutMs;
  }

  available() {
    const version = versionOf(this.bin);
    return { available: Boolean(version), version };
  }

  status() {
    return { id: this.id };
  }

  async start({ prompt, workdir = process.cwd(), timeoutMs } = {}) {
    const quoted = `'${String(prompt).replaceAll("'", `'\\''`)}'`;
    const command = `${this.bin} -p ${quoted} --output-format json`;
    const result = await runCommand(command, { cwd: workdir, timeoutMs: timeoutMs || this.timeoutMs });
    let parsed = null;
    try {
      parsed = JSON.parse(result.stdout);
    } catch {
      parsed = null;
    }
    return {
      ok: result.ok,
      code: result.code,
      text: parsed?.result || result.stdout.trim(),
      costUsd: parsed?.total_cost_usd || 0,
      tokensIn: parsed?.usage?.input_tokens || 0,
      tokensOut: parsed?.usage?.output_tokens || 0,
      stderr: result.stderr,
      timedOut: result.timedOut
    };
  }

  async stop() {
    return { stopped: false, reason: 'process-level timeout only' };
  }
}
