import fs from 'node:fs';
import path from 'node:path';
import { newId, nowIso, slugify } from '../core/ids.mjs';
import { STAGES, STATUS, Workflow } from './workflow.mjs';
import { QualityGates } from './quality-gates.mjs';
import { runProjectTests } from './test-runner.mjs';
import { buildArtifact, writeChecksums } from './builder.mjs';
import { agentsForProductType, CEO } from '../agents/catalog.mjs';

/**
 * Company Orchestrator: owns projects, tasks, stage transitions, agent
 * hiring, engine execution and quality gates.
 */
export class Orchestrator {
  constructor({ db, config, engines, memory, modelManager, events, approvals, delivery }) {
    this.db = db;
    this.config = config;
    this.engines = engines;
    this.memory = memory;
    this.models = modelManager;
    this.events = events;
    this.approvals = approvals;
    this.delivery = delivery;
    this.workflow = new Workflow(db);
    this.gates = new QualityGates(this.workflow);
    this.running = new Map();
  }

  // ---------- projects ----------

  createProject({ request, name, productType = null, budgetUsd = null }) {
    if (!request || request.trim().length < 3) throw new Error('درخواست پروژه خالی است');
    const id = newId('prj');
    const projectName = name || deriveName(request);
    const workspace = path.join(this.config.projectsDir, `${slugify(projectName, 32)}-${id.slice(-6)}`);
    fs.mkdirSync(workspace, { recursive: true });
    fs.writeFileSync(path.join(workspace, 'request.md'), `# درخواست کاربر\n\n${request}\n`, 'utf8');
    const ts = nowIso();
    this.db
      .prepare('INSERT INTO projects (id, name, request, product_type, status, budget_usd, spent_usd, workspace, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)')
      .run(id, projectName, request, productType, 'active', budgetUsd ?? this.config.defaultProjectBudgetUsd, workspace, ts, ts);
    this.workflow.createStages(id);
    this.memory.remember({ kind: 'requirement', projectId: id, title: `درخواست: ${projectName}`, content: request, tags: ['request'] });
    this.events.emit({ scope: 'project', projectId: id, message: `پروژه ایجاد شد: ${projectName}`, data: { id, workspace } });
    return this.getProject(id);
  }

  getProject(id) {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    return row ? mapProject(row) : null;
  }

  listProjects() {
    return this.db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all().map(mapProject);
  }

  updateProject(id, fields) {
    const allowed = { name: 'name', status: 'status', productType: 'product_type', budgetUsd: 'budget_usd' };
    const sets = [];
    const params = [];
    for (const [key, value] of Object.entries(fields)) {
      if (allowed[key]) {
        sets.push(`${allowed[key]} = ?`);
        params.push(value);
      }
    }
    if (!sets.length) return this.getProject(id);
    sets.push('updated_at = ?');
    params.push(nowIso(), id);
    this.db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.getProject(id);
  }

  // ---------- agents ----------

  hireAgents(productType) {
    const roles = agentsForProductType(productType);
    return roles.map((role) => ({ role }));
  }

  // ---------- tasks ----------

  createTask({ projectId, stageKey, role, title, instruction, engine = null, model = null }) {
    const id = newId('tsk');
    const ts = nowIso();
    this.db
      .prepare('INSERT INTO tasks (id, project_id, stage_key, role, title, instruction, status, engine, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, projectId, stageKey, role, title, instruction || '', 'pending', engine, model, ts, ts);
    return this.getTask(id);
  }

  getTask(id) {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    return row ? mapTask(row) : null;
  }

  listTasks(projectId) {
    return this.db.prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at').all(projectId).map(mapTask);
  }

  updateTask(id, fields) {
    const allowed = {
      status: 'status',
      sessionId: 'session_id',
      engine: 'engine',
      model: 'model',
      outputPath: 'output_path',
      tokensIn: 'tokens_in',
      tokensOut: 'tokens_out',
      costUsd: 'cost_usd',
      attempts: 'attempts',
      error: 'error'
    };
    const sets = [];
    const params = [];
    for (const [key, value] of Object.entries(fields)) {
      if (allowed[key]) {
        sets.push(`${allowed[key]} = ?`);
        params.push(value);
      }
    }
    if (!sets.length) return this.getTask(id);
    sets.push('updated_at = ?');
    params.push(nowIso(), id);
    this.db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.getTask(id);
  }

  // ---------- stages ----------

  async runStage(projectId, stageKey, { engineId = null, model = null } = {}) {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`project not found: ${projectId}`);
    const stage = this.workflow.getStage(projectId, stageKey);
    if (!stage) throw new Error(`stage not found: ${stageKey}`);
    const def = STAGES.find((s) => s.key === stageKey);

    this.workflow.start(projectId, stageKey, { engine: engineId });
    // A crashed previous run may leave tasks stuck in "running"; close them.
    this.db
      .prepare("UPDATE tasks SET status = 'failed', error = 'stale running task from a previous run', updated_at = ? WHERE project_id = ? AND stage_key = ? AND status = 'running'")
      .run(nowIso(), projectId, stageKey);
    this.events.emit({ scope: 'stage', projectId, message: `مرحله شروع شد: ${stage.name}` });

    const engine = engineId ? this.engines.get(engineId) : this.engines.primary();
    let notes = null;
    let status = STATUS.NOT_TESTED;

    try {
      const outcome = await this.executeStageTasks({ project, stage, def, engine, model });
      notes = outcome.notes;
    } catch (err) {
      if (err.code === 'BUDGET_EXCEEDED') {
        status = STATUS.BLOCKED;
        notes = err.message;
      } else {
        status = STATUS.FAIL;
        notes = err.message;
      }
    }

    if (status !== STATUS.BLOCKED) {
      const post = await this.postStageActions(project, stageKey);
      if (post.note) notes = [notes, post.note].filter(Boolean).join(' | ');
    }

    const gateResult = await this.gates.evaluate(def.gate, {
      project,
      projectId,
      workspace: project.workspace,
      stage,
      delivery: this.delivery
    });
    if (status !== STATUS.BLOCKED) status = gateResult.status;
    const evidence = { ...gateResult.evidence, notes: gateResult.notes, engine: engine?.id || null };
    const finalStage = this.workflow.complete(projectId, stageKey, { status, evidence, notes: notes || gateResult.notes });
    this.recordStageMemory(projectId, stage, finalStage);
    this.events.emit({
      scope: 'stage',
      projectId,
      level: status === STATUS.PASS ? 'info' : 'warn',
      message: `مرحله «${stage.name}»: ${status}`,
      data: { stage: stageKey, evidence }
    });
    return finalStage;
  }

  /**
   * Deterministic company actions that guarantee real deliverables for stages
   * that must end in a physical artifact, hash list or delivery package.
   * Agents do the creative work; the company guarantees the evidence.
   */
  async postStageActions(project, stageKey) {
    try {
      if (stageKey === 'build') {
        const result = await buildArtifact(project.workspace);
        return { note: result.ok ? `artifact: ${result.artifacts?.[0]?.file || 'موجود'}` : `ساخت خروجی ناموفق: ${result.reason}` };
      }
      if (stageKey === 'packaging') {
        const result = writeChecksums(project.workspace);
        return { note: result.ok ? `checksums: ${result.count ?? 'موجود'}` : `هش‌گذاری ناموفق: ${result.reason}` };
      }
      if (stageKey === 'delivery') {
        const existing = this.delivery.listDeliveries(project.id);
        if (!existing.length) {
          const created = await this.delivery.createDelivery(project.id);
          return { note: `بسته تحویل: ${created.id} (${created.files} فایل)` };
        }
        return { note: `بسته تحویل موجود: ${existing[0].id}` };
      }
    } catch (err) {
      return { note: `اقدام خودکار مرحله ناموفق: ${err.message}` };
    }
    return {};
  }

  async executeStageTasks({ project, stage, def, engine, model }) {
    const role = def.roles[0];
    const instruction = buildInstruction(stage.key, project);
    const modelInfo = this.models?.selectModel(taskTypeForStage(stage.key), { prefer: model });
    if (modelInfo) this.models.assertBudget(project.id, 0.01);

    const task = this.createTask({
      projectId: project.id,
      stageKey: stage.key,
      role,
      title: `${stage.name} (${role})`,
      instruction,
      engine: engine.id,
      model: modelInfo ? `${modelInfo.provider.id}/${modelInfo.model.id}` : null
    });
    this.updateTask(task.id, { status: 'running', attempts: 1 });

    let result;
    try {
      result = await engine.start({
        prompt: instruction,
        workdir: project.workspace,
        title: `${project.name} - ${stage.name}`,
        // Never force a company-level model onto the engine: the engine's own
        // provider catalog decides what exists. Only explicit choices pass through.
        model: model || this.config.opencode?.model || undefined
      });
    } catch (err) {
      this.updateTask(task.id, { status: 'failed', error: String(err.message).slice(0, 2000) });
      return { notes: `موتور خطا داد: ${String(err.message).slice(0, 500)}` };
    }

    if (result.error) {
      this.updateTask(task.id, { status: 'failed', error: String(result.error).slice(0, 2000) });
      return { notes: `موتور خطا داد: ${String(result.error).slice(0, 500)}` };
    }
    if (!result.ok && !result.text) {
      this.updateTask(task.id, { status: 'failed', error: result.stderr?.slice(0, 2000) || `exit ${result.code}` });
      return { notes: `اجرای موتور ناموفق: ${result.stderr?.slice(0, 500) || result.code}` };
    }

    const outputPath = path.join(project.workspace, 'company-output', `${stage.key}.md`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `# ${stage.name}\n\n> نقش: ${role} | موتور: ${engine.id} | زمان: ${nowIso()}\n\n${result.text || ''}\n`, 'utf8');

    this.updateTask(task.id, {
      status: 'done',
      sessionId: result.sessionId || null,
      outputPath,
      tokensIn: result.tokensIn || 0,
      tokensOut: result.tokensOut || 0,
      costUsd: result.costUsd || 0
    });

    if (modelInfo && (result.tokensIn || result.tokensOut || result.costUsd)) {
      this.models.recordUsage({
        projectId: project.id,
        agentRole: role,
        provider: modelInfo.provider.id,
        model: modelInfo.model.id,
        tokensIn: result.tokensIn || 0,
        tokensOut: result.tokensOut || 0,
        costUsd: result.costUsd ?? null
      });
    }
    return { notes: null };
  }

  resetStage(projectId, stageKey) {
    const result = this.workflow.reset(projectId, stageKey);
    this.events.emit({ scope: 'stage', projectId, level: 'warn', message: `مرحله بازنشانی شد: ${stageKey}` });
    return result;
  }

  /** Re-evaluates a stage's quality gate against existing workspace evidence (no model call). */  async checkStage(projectId, stageKey) {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`project not found: ${projectId}`);
    const stage = this.workflow.getStage(projectId, stageKey);
    const def = STAGES.find((s) => s.key === stageKey);
    if (!stage || !def) throw new Error(`stage not found: ${stageKey}`);
    const gateResult = await this.gates.evaluate(def.gate, { project, workspace: project.workspace, stage });
    const result = this.workflow.complete(projectId, stageKey, { status: gateResult.status, evidence: gateResult.evidence, notes: gateResult.notes });
    this.events.emit({ scope: 'stage', projectId, message: `بازبینی دروازه «${stage.name}»: ${gateResult.status}` });
    return result;
  }

  /** Executes the project's real test suite and stores evidence, then re-checks the testing gate. */
  async executeProjectTests(projectId) {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`project not found: ${projectId}`);
    const report = await runProjectTests(project.workspace);
    this.memory.remember({
      kind: 'test_result',
      projectId,
      title: `اجرای تست: ${report.ok ? 'موفق' : 'ناموفق'}`,
      content: JSON.stringify(report),
      tags: ['test', report.ok ? 'pass' : 'fail']
    });
    this.events.emit({
      scope: 'test',
      projectId,
      level: report.ok ? 'info' : 'warn',
      message: `تست‌های پروژه: ${report.passes ?? 0} موفق، ${report.failures ?? 0} ناموفق`,
      data: { command: report.command, exitCode: report.exitCode }
    });
    const stage = await this.checkStage(projectId, 'testing');
    return { report, stage };
  }

  recordStageMemory(projectId, stage, result) {
    this.memory.remember({
      kind: result.status === STATUS.PASS ? 'knowledge' : 'error',
      projectId,
      title: `مرحله ${stage.name}: ${result.status}`,
      content: JSON.stringify({ stage: stage.key, status: result.status, evidence: result.evidence, notes: result.notes }),
      tags: ['stage', stage.key, result.status]
    });
  }

  /** Runs all 16 stages sequentially, stopping a project's chain on FAIL. */
  async runProject(projectId, { engineId = null, model = null, resume = false } = {}) {
    const project = this.getProject(projectId);
    if (!project) throw new Error(`project not found: ${projectId}`);
    const results = [];
    for (const stage of STAGES) {
      if (resume) {
        const existing = this.workflow.getStage(projectId, stage.key);
        if (existing?.status === STATUS.PASS) continue;
      }
      const result = await this.runStage(projectId, stage.key, { engineId, model });
      results.push(result);
      if (result.status === STATUS.FAIL || result.status === STATUS.BLOCKED) {
        this.updateProject(projectId, { status: result.status === STATUS.BLOCKED ? 'blocked' : 'needs_fix' });
        break;
      }
    }
    const allStages = this.workflow.getStages(projectId);
    const allPass = allStages.every((s) => s.status === STATUS.PASS);
    if (allPass) {
      this.updateProject(projectId, { status: 'delivered' });
      if (!this.delivery.listDeliveries(projectId).length) await this.delivery?.createDelivery(projectId);
    }
    return { project: this.getProject(projectId), results };
  }

  /** Continues from the first stage that is not PASS. */
  async resumeProject(projectId, options = {}) {
    // Close any task left "running" by a crashed or killed earlier run.
    this.db
      .prepare("UPDATE tasks SET status = 'failed', error = 'stale running task from a previous run', updated_at = ? WHERE project_id = ? AND status = 'running'")
      .run(nowIso(), projectId);
    return this.runProject(projectId, { ...options, resume: true });
  }

  /** Runs many requests with a bounded concurrency (Termux memory limits). */
  async runQueue(requests, { concurrency = this.config.maxConcurrentAgents } = {}) {
    const queue = [...requests];
    const results = [];
    const workers = Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, async () => {
      while (queue.length) {
        const item = queue.shift();
        const project = this.createProject(item);
        results.push({ projectId: project.id, result: await this.runProject(project.id, item.options || {}) });
      }
    });
    await Promise.all(workers);
    return results;
  }

  stopProject(projectId) {
    const engine = this.engines.primary();
    const engineStop = engine?.stop ? engine.stop() : { stopped: false };
    this.running.delete(projectId);
    this.updateProject(projectId, { status: 'stopped' });
    this.events.emit({ scope: 'project', projectId, level: 'warn', message: 'توقف پروژه درخواست شد' });
    return { stopped: true, engine: engine?.id || null, engineStop };
  }

  status(projectId) {
    const project = this.getProject(projectId);
    if (!project) return null;
    const stages = this.workflow.summary(projectId);
    const tasks = this.listTasks(projectId);
    const runningStage = stages.stages.find((s) => s.status === 'RUNNING') || null;
    const lastEvent = this.db.prepare('SELECT ts, message FROM events WHERE project_id = ? ORDER BY id DESC LIMIT 1').get(projectId);
    const lastTask = tasks
      .map((t) => t.updatedAt)
      .filter(Boolean)
      .sort()
      .pop();
    const lastActivity = [runningStage?.startedAt, lastTask, lastEvent?.ts].filter(Boolean).sort().pop() || project.updatedAt;
    const minutesSinceActivity = Math.floor((Date.now() - new Date(lastActivity).getTime()) / 60000);
    const staleAfter = this.config.staleAfterMinutes || 15;
    const running = runningStage || tasks.some((t) => t.status === 'running');
    return {
      project,
      stages,
      tasks,
      spentUsd: project.spentUsd,
      budgetUsd: project.budgetUsd,
      progress: {
        running,
        runningStage: runningStage?.key || null,
        runningStageName: runningStage?.name || null,
        runningForMinutes: runningStage?.startedAt ? Math.floor((Date.now() - new Date(runningStage.startedAt).getTime()) / 60000) : 0,
        lastActivityAt: lastActivity,
        minutesSinceActivity,
        stale: Boolean(running) && minutesSinceActivity >= staleAfter,
        staleAfterMinutes: staleAfter,
        lastEvent: lastEvent?.message || null,
        hint: !running
          ? 'اجرایی در جریان نیست'
          : minutesSinceActivity >= staleAfter
            ? 'مدت‌ها بدون فعالیت مانده؛ احتمالاً هنگ کرده. با «company project stop» متوقف و دوباره اجرا کن.'
            : 'در حال اجرا و فعال است'
      }
    };
  }
}

function deriveName(request) {
  const first = String(request).split('\n').find((l) => l.trim()) || 'پروژه';
  return first.trim().replace(/^#+\s*/, '').slice(0, 60);
}

function buildInstruction(stageKey, project) {
  const role = STAGES.find((s) => s.key === stageKey)?.roles[0];
  let extra = '';
  if (stageKey === 'spec') {
    extra += `\nعلاوه بر product-spec.md، فایل differentiation.md را بساز که شامل این بخش‌ها باشد:
- «خط پایه»: نسخه‌ای که یک مبتدی با یک پرامپت ساده در ChatGPT می‌گرفت چه بود؟
- «تمایزها»: حداقل 3 تمایز مشخص و قابل اثبات (تعامل یگانه، منطق دامنه واقعی، داده واقعی، جزئیات فارسی/RTL، آفلاین، دسترس‌پذیری، کارایی).
- «ابزار متن‌باز»: کتابخانه/پروژه‌های متن‌باز انتخابی با نام و مجوز.
- «معیار کیفیت»: اهداف قابل اندازه‌گیری (تست، دسترس‌پذیری، کارایی، امنیت).`;
  }
  if (stageKey === 'independent_review') {
    extra += `\nگزارش review.md باید صریحاً این محورها را داوری کند: «تمایز و خلاقیت» (آیا با یک پرامپت ساده قابل ساخت بود؟)، «دسترس‌پذیری»، «کارایی» و «امنیت». یافته‌ها را با شناسه (REV-01...) و شدت (high/medium/low) ثبت کن.`;
  }
  if (stageKey === 'fixes') {
    const report = path.join(project.workspace, 'test-results.json');
    const log = path.join(project.workspace, 'test-output.log');
    const parts = [];
    if (fs.existsSync(report)) parts.push(`خلاصه نتیجه تست (test-results.json):\n${fs.readFileSync(report, 'utf8').slice(0, 3000)}`);
    if (fs.existsSync(log)) parts.push('فایل test-output.log در پوشه پروژه شامل خطاهای کامل تست است؛ آن را بخوان.');
    extra = parts.length
      ? `\n${parts.join('\n\n')}\nتمام تست‌های ناموفق را با اصلاح واقعی کد محصول رفع کن و در fixes.md بنویس چه چیزی اصلاح شد.`
      : '';
  }
  return `تو در نقش «${role}» در یک شرکت نرم‌افزاری هوشمند کار می‌کنی.
پروژه: ${project.name}
درخواست کاربر: ${project.request}
مرحله فعلی: ${stageKey}
فایل‌های موجود در پوشه کاری را بررسی کن. خروجی این مرحله را به‌صورت سند یا کد واقعی در پوشه پروژه بنویس
(برای اسناد از نام‌گذاری آشکار مثل needs.md، market-research.md، competitors.md، feasibility.md، product-spec.md، architecture.md، plan.md، review.md، fixes.md استفاده کن).
ادعای موفقیت بدون شاهد نکن. پاسخ نهایی را فارسی و شناسه‌های فنی را انگلیسی بنویس.${extra}`;
}

function taskTypeForStage(stageKey) {
  if (['development', 'fixes', 'build'].includes(stageKey)) return 'coding';
  if (['market_research', 'competitors', 'feasibility'].includes(stageKey)) return 'research';
  if (['testing', 'independent_review'].includes(stageKey)) return 'review';
  return 'planning';
}

function mapProject(row) {
  return {
    id: row.id,
    name: row.name,
    request: row.request,
    productType: row.product_type,
    status: row.status,
    budgetUsd: row.budget_usd,
    spentUsd: row.spent_usd,
    workspace: row.workspace,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapTask(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    stageKey: row.stage_key,
    role: row.role,
    title: row.title,
    instruction: row.instruction,
    status: row.status,
    sessionId: row.session_id,
    engine: row.engine,
    model: row.model,
    outputPath: row.output_path,
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    costUsd: row.cost_usd,
    attempts: row.attempts,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export { CEO };
