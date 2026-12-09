#!/usr/bin/env node
import { clog, cwarn, cerr, json, table } from './output.mjs';
import { createCompany } from '../company/index.mjs';

const HELP = `
شرکت نرم‌افزاری هوشمند AI Product Company

  company audit                         بررسی واقعی محیط و موتورها
  company request "<درخواست>" [--name x] [--budget 25] [--run] [--engine id]
  company project list | status <id> | run <id> [--engine id] | resume <id> | stop <id>
  company test run <projectId>          اجرای واقعی تست‌های محصول و ثبت شاهد
  company stage run|check <projectId> <stageKey> [--engine id]
  company task list <projectId>
  company agents                        فهرست متخصص‌ها
  company models                        ارائه‌دهنده‌ها و مدل‌ها
  company engines                       وضعیت موتورهای کدنویسی
  company memory [--kind x] [--query q]
  company approve list | decide <id> approve|reject
  company shell "<command>" [--project id]  اجرای کنترل‌شده دستور
  company secrets list | set <NAME> <VALUE> | remove <NAME>
  company delivery list [projectId] | verify <deliveryId>
  company serve [--port 4123]           داشبورد و API فارسی
  company db init                       آماده‌سازی داده‌ها
  company help

گزینه‌های عمومی: --json برای خروجی ماشین‌خوان
`;

export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { command: positional[0] || 'help', sub: positional[1], rest: positional.slice(2), flags, positional };
}

export async function main(argv = process.argv.slice(2)) {
  const { command, sub, rest, flags } = parseArgs(argv);
  const asJson = Boolean(flags.json);

  try {
    switch (command) {
      case 'help':
      case '--help':
        console.log(HELP);
        return 0;
      case 'audit': {
        const company = createCompany();
        const engines = await Promise.all(
          company.engines.list().map(async (e) => {
            const engine = company.engines.get(e.id);
            const availability = engine.available ? await engine.available() : {};
            return { id: e.id, kind: e.kind, ...availability, status: engine.status?.() || {} };
          })
        );
        const report = {
          platform: process.platform,
          node: process.version,
          opencodeServer: company.config.opencode.serverUrl,
          engines,
          models: company.models.listProviders().length,
          dataDir: company.config.dataDir
        };
        if (asJson) json(report);
        else {
          clog('ممیزی محیط');
          table(
            ['مورد', 'مقدار'],
            [
              ['Node', process.version],
              ['Platform', process.platform],
              ['سرور OpenCode', report.opencodeServer],
              ['پوشه داده', report.dataDir],
              ...engines.map((e) => [`موتور ${e.id}`, e.available ? `${e.version || '?'}` : `در دسترس نیست: ${e.reason || ''}`])
            ]
          );
        }
        return 0;
      }
      case 'request': {
        const company = createCompany();
        const request = [sub, ...rest].filter(Boolean).join(' ') || flags.request;
        if (!request) throw new Error('درخواست را وارد کنید');
        if (flags.run) {
          const result = await company.ceo.execute(request, { name: flags.name, budgetUsd: flags.budget && Number(flags.budget), engineId: flags.engine });
          asJson ? json(result.report) : printReport(result.report);
        } else {
          const intake = company.ceo.intake(request, { name: flags.name, budgetUsd: flags.budget && Number(flags.budget) });
          if (asJson) json(intake);
          else {
            clog(intake.message);
            clog(`شناسه پروژه: ${intake.project.id}`);
            clog(`پوشه کار: ${intake.project.workspace}`);
            clog('برای اجرا: company project run ' + intake.project.id);
          }
        }
        return 0;
      }
      case 'project': {
        const company = createCompany();
        if (sub === 'list' || !sub) {
          const list = company.orchestrator.listProjects();
          asJson ? json(list) : table(['شناسه', 'نام', 'نوع', 'وضعیت', 'هزینه'], list.map((p) => [p.id, p.name, p.productType || '-', p.status, p.spentUsd.toFixed(2)]));
        } else if (sub === 'status') {
          const status = company.orchestrator.status(rest[0]);
          if (!status) throw new Error('پروژه یافت نشد');
          if (asJson) json(status);
          else {
            clog(`پروژه: ${status.project.name} [${status.project.status}]`);
            table(['مرحله', 'وضعیت'], status.stages.stages.map((s) => [s.name, s.status]));
            clog(`هزینه: ${status.project.spentUsd.toFixed(2)}$ از ${status.project.budgetUsd}$`);
          }
        } else if (sub === 'run' || sub === 'resume') {
          const runner = sub === 'resume' ? company.orchestrator.resumeProject.bind(company.orchestrator) : company.orchestrator.runProject.bind(company.orchestrator);
          const result = await runner(rest[0], { engineId: flags.engine, model: flags.model });
          asJson ? json(result) : result.results.forEach((r) => clog(`${r.name}: ${r.status}`));
          if (!asJson) printReport(company.ceo.report(rest[0]));
        } else if (sub === 'stop') {
          json(company.orchestrator.stopProject(rest[0]));
        } else throw new Error(`زیردستور ناشناخته: ${sub}`);
        return 0;
      }
      case 'test': {
        const company = createCompany();
        if (sub !== 'run') throw new Error('استفاده: company test run <projectId>');
        const { report, stage } = await company.orchestrator.executeProjectTests(rest[0]);
        if (asJson) json({ report, stage });
        else {
          table(
            ['دستور', 'تست', 'موفق', 'ناموفق', 'کد خروج', 'وضعیت مرحله'],
            [[report.command || '-', report.tests, report.passes, report.failures, report.exitCode, stage.status]]
          );
        }
        return report.ok ? 0 : 1;
      }
      case 'stage': {
        const company = createCompany();
        if (sub === 'check') {
          const result = await company.orchestrator.checkStage(rest[0], rest[1]);
          asJson ? json(result) : clog(`${result.name}: ${result.status}`);
          return 0;
        }
        if (sub !== 'run') throw new Error('استفاده: company stage run|check <projectId> <stageKey>');
        const result = await company.orchestrator.runStage(rest[0], rest[1], { engineId: flags.engine, model: flags.model });
        asJson ? json(result) : clog(`${result.name}: ${result.status}`);
        return 0;
      }
      case 'task': {
        const company = createCompany();
        const tasks = company.orchestrator.listTasks(rest[0]);
        asJson ? json(tasks) : table(['شناسه', 'مرحله', 'نقش', 'وضعیت', 'موتور'], tasks.map((t) => [t.id, t.stageKey, t.role, t.status, t.engine || '-']));
        return 0;
      }
      case 'agents': {
        const { SPECIALIST_ROLES, CEO } = await import('../agents/catalog.mjs');
        if (asJson) json({ ceo: CEO, roles: SPECIALIST_ROLES });
        else {
          clog(`${CEO.name}: ${CEO.description}`);
          table(['نقش', 'نام', 'توضیح'], SPECIALIST_ROLES.map((r) => [r.role, r.name, r.description]));
        }
        return 0;
      }
      case 'models': {
        const company = createCompany();
        const providers = company.models.listProviders();
        if (asJson) json(providers);
        else
          for (const p of providers) {
            clog(`${p.name} (${p.id}) key=${p.apiKeyRef}`);
            table(['مدل', 'وظایف', 'قیمت ورودی/خروجی'], p.models.map((m) => [m.id, (m.tasks || []).join(','), `${m.inputPer1k || 0}/${m.outputPer1k || 0}`]));
          }
        return 0;
      }
      case 'engines': {
        const company = createCompany();
        const list = [];
        for (const e of company.engines.list()) {
          const engine = company.engines.get(e.id);
          list.push({ id: e.id, ...(engine.available ? await engine.available() : {}), status: engine.status?.() });
        }
        asJson ? json(list) : table(['موتور', 'وضعیت', 'نسخه'], list.map((e) => [e.id, e.available ? 'available' : `unavailable: ${e.reason || ''}`, e.version || '-']));
        return 0;
      }
      case 'memory': {
        const company = createCompany();
        const items = company.memory.recall({ kind: flags.kind, query: flags.query, limit: Number(flags.limit || 20) });
        asJson ? json(items) : table(['نوع', 'عنوان', 'تاریخ'], items.map((m) => [m.kind, m.title, m.createdAt.slice(0, 19)]));
        return 0;
      }
      case 'shell': {
        const company = createCompany();
        const { guardedShell } = await import('../security/guarded-shell.mjs');
        const command = [sub, ...rest].filter(Boolean).join(' ');
        const result = await guardedShell(command, { approvals: company.approvals, projectId: flags.project || null });
        if (asJson) json(result);
        else {
          if (result.decision === 'approval_required') cwarn(`نیازمند تأیید انسان است. شناسه درخواست: ${result.approval?.id}`);
          else if (result.decision === 'deny') cerr(`مسدود: ${result.reason}`);
          else {
            if (result.stdout) console.log(result.stdout);
            if (result.stderr) console.error(result.stderr);
            clog(`کد خروج: ${result.code}`);
          }
        }
        return result.decision === 'deny' ? 1 : 0;
      }
      case 'approve': {
        const company = createCompany();
        if (sub === 'decide') json(company.approvals.decide(rest[0], rest[1]));
        else {
          const list = company.approvals.list();
          asJson ? json(list) : table(['شناسه', 'اقدام', 'وضعیت', 'دلیل'], list.map((a) => [a.id, a.action, a.status, a.reason]));
        }
        return 0;
      }
      case 'secrets': {
        const company = createCompany();
        if (sub === 'set') {
          company.vault.set(rest[0], rest[1]);
          clog(`ذخیره شد: ${rest[0]} (مقدار نمایش داده نمی‌شود)`);
        } else if (sub === 'remove') {
          company.vault.remove(rest[0]);
          clog(`حذف شد: ${rest[0]}`);
        } else {
          const list = company.vault.list();
          asJson ? json(list) : table(['نام', 'منبع', 'نمایش'], list.map((s) => [s.name, s.source, company.vault.hint(s.name) || '-']));
        }
        return 0;
      }
      case 'delivery': {
        const company = createCompany();
        if (sub === 'verify') {
          const result = company.delivery.verifyDelivery(rest[0]);
          asJson ? json(result) : clog(result.ok ? `بسته سالم است (${result.checked} فایل)` : `فایل‌های ناسالم: ${result.failed.length}`);
        } else {
          const list = company.delivery.listDeliveries(rest[0]);
          asJson ? json(list) : table(['شناسه', 'پروژه', 'نسخه', 'مسیر'], list.map((d) => [d.id, d.projectId, d.version, d.path]));
        }
        return 0;
      }
      case 'serve': {
        const { startServer } = await import('../api/server.mjs');
        const company = createCompany();
        const server = await startServer(company, { port: flags.port ? Number(flags.port) : company.config.port, host: company.config.host });
        clog(`داشبورد و API روی http://${server.host}:${server.port} اجرا شد (Ctrl+C برای توقف)`);
        await new Promise(() => {});
        return 0;
      }
      case 'db': {
        const company = createCompany();
        if (sub === 'init') clog(`پایگاه داده آماده است: ${company.config.dbPath}`);
        else clog('استفاده: company db init');
        return 0;
      }
      default:
        cerr(`دستور ناشناخته: ${command}`);
        console.log(HELP);
        return 1;
    }
  } catch (err) {
    cerr(err.message);
    if (flags.stack) console.error(err.stack);
    return 1;
  }
}

function printReport(report) {
  if (!report) return;
  clog(`\nگزارش پروژه: ${report.project}`);
  clog(`وضعیت نهایی: ${report.status}`);
  table(['مرحله', 'وضعیت'], report.stages.map((s) => [s.name, s.status]));
  clog(`هزینه: ${report.spentUsd.toFixed(2)}$ از ${report.budgetUsd}$`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then((code) => process.exit(code));
}
