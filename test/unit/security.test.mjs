import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../../src/core/db.mjs';
import { Approvals } from '../../src/security/approvals.mjs';
import { guardedShell } from '../../src/security/guarded-shell.mjs';

const fakeRunner = async (command) => ({ ok: true, code: 0, stdout: `ran: ${command}`, stderr: '' });

test('guarded shell blocks destructive commands without running them', async () => {
  let ran = false;
  const runner = async () => {
    ran = true;
    return { ok: true, code: 0 };
  };
  const result = await guardedShell('rm -rf /', { runner });
  assert.equal(result.decision, 'deny');
  assert.equal(ran, false);
});

test('guarded shell requires human approval for push, then runs it once approved', async () => {
  const db = openDatabase(':memory:');
  const approvals = new Approvals(db);
  const first = await guardedShell('git push origin main', { approvals, runner: fakeRunner });
  assert.equal(first.decision, 'approval_required');
  assert.equal(first.approval.action, 'git_push');
  approvals.decide(first.approval.id, 'approved', 'test-user');
  const second = await guardedShell('git push origin main', { approvals, runner: fakeRunner });
  assert.equal(second.decision, 'allow');
  assert.equal(second.ok, true);
  assert.match(second.stdout, /git push/);
});

test('guarded shell runs safe commands directly', async () => {
  const result = await guardedShell('node --version', { runner: fakeRunner });
  assert.equal(result.decision, 'allow');
  assert.equal(result.ok, true);
});

test('rejected approval does not unlock the action', async () => {
  const db = openDatabase(':memory:');
  const approvals = new Approvals(db);
  const first = await guardedShell('npm publish', { approvals, runner: fakeRunner });
  approvals.decide(first.approval.id, 'rejected');
  const second = await guardedShell('npm publish', { approvals, runner: fakeRunner });
  assert.equal(second.decision, 'approval_required');
});
