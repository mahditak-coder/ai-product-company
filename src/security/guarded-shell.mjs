import { checkCommand } from './policy.mjs';
import { runCommand } from '../engines/process.mjs';

/**
 * Executes a shell command only after the security policy allows it.
 * Sensitive commands (git push, publish, ...) stay blocked until a human
 * approval exists for that action.
 */
export async function guardedShell(command, { approvals, projectId = null, cwd = process.cwd(), runner = runCommand } = {}) {
  const check = checkCommand(command);
  if (check.decision === 'deny') {
    return { ok: false, decision: 'deny', reason: check.reason, command };
  }
  if (check.decision === 'approval') {
    const approved = approvals?.isApproved(check.approval, projectId);
    if (!approved) {
      const request = approvals?.request({ action: check.approval, reason: check.reason, projectId });
      return { ok: false, decision: 'approval_required', reason: check.reason, approval: request, command };
    }
  }
  const result = await runner(command, { cwd });
  return { ok: result.ok, decision: 'allow', command, code: result.code, stdout: result.stdout, stderr: result.stderr, timedOut: result.timedOut };
}
