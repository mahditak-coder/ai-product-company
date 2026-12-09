import { spawn, execFileSync } from 'node:child_process';

/**
 * Runs a shell command with a hard timeout and an optional spawn hook so the
 * caller can keep a handle and abort it later.
 * Resolves (never rejects) with { ok, code, stdout, stderr, timedOut, aborted }.
 */
export function runCommand(command, { cwd, timeoutMs = 120000, env = process.env, onSpawn } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      env,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32'
    });
    let stdout = '';
    let stderr = '';
    let aborted = false;
    let timedOut = false;

    const kill = (reason) => {
      if (reason === 'abort') aborted = true;
      else timedOut = true;
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    };

    const handle = { pid: child.pid, abort: () => kill('abort') };
    if (onSpawn) onSpawn(handle);

    const timer = setTimeout(() => kill('timeout'), timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, stdout, stderr: String(err), timedOut: false, aborted });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0 && !timedOut && !aborted, code, stdout, stderr, timedOut, aborted });
    });
  });
}

export function versionOf(bin) {
  try {
    return execFileSync(bin, ['--version'], { encoding: 'utf8', timeout: 15000 }).trim().split('\n')[0];
  } catch {
    return null;
  }
}
