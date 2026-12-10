import { CEO } from './catalog.mjs';
import { STAGES, STATUS } from '../company/workflow.mjs';

/**
 * CEO Agent: the single user-facing entry point. Analyzes the request,
 * decides product type, opens a project and commands the orchestrator.
 */
export class CEOAgent {
  constructor({ orchestrator, engines, memory, events, config }) {
    this.orchestrator = orchestrator;
    this.engines = engines;
    this.memory = memory;
    this.events = events;
    this.config = config;
    this.profile = CEO;
  }

  /** Weighted product-type classifier (deterministic, no model call needed). */
  classify(request) {
    const text = String(request).toLowerCase();
    const scores = { wordpress: 0, android: 0, game: 0, desktop: 0, ai_tool: 0, web: 0 };
    const add = (type, re, weight) => {
      const matches = text.match(re);
      if (matches) scores[type] += weight * matches.length;
    };
    add('web', /(سایت|وب ?سایت|وبسایت|web ?site|landing|portfolio|صفحه ?شخصی|معرفی شخصی|فروشگاه ?ساز|فریلنسری)/g, 3);
    add('web', /(web ?app|وب ?اپ|داشبورد|\bapi\b)/g, 2);
    add('wordpress', /(woocommerce|wordpress|ووکامرس|وردپرس|افزونه)/g, 3);
    add('android', /(android|اندروید|\bapk\b|اپلیکیشن موبایل)/g, 3);
    add('game', /(بازی|\bgame\b)/g, 2);
    add('desktop', /(desktop|دسکتاپ|offline|آفلاین|\bexe\b|\bcli\b|خط فرمان)/g, 2);
    add('ai_tool', /(\bai\b|هوش مصنوعی|chatbot|\bllm\b)/g, 2);
    const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    return ranked[0][1] > 0 ? ranked[0][0] : 'web';
  }

  /** Takes a user request and returns an intake decision (no long-running work). */
  intake(request, { name, budgetUsd } = {}) {
    const productType = this.classify(request);
    const project = this.orchestrator.createProject({ request, name, productType, budgetUsd });
    const agents = this.orchestrator.hireAgents(productType);
    this.memory.remember({
      kind: 'decision',
      projectId: project.id,
      title: `نوع محصول: ${productType}`,
      content: `درخواست: ${request}\nنوع تشخیص‌داده‌شده: ${productType}\nمتخصص‌های استخدام‌شده: ${agents.map((a) => a.role).join(', ')}`,
      tags: ['intake', productType]
    });
    this.events.emit({ scope: 'ceo', projectId: project.id, message: `مدیرعامل درخواست را پذیرفت (${productType})` });
    return {
      project,
      productType,
      hiredAgents: agents,
      plan: STAGES.map((s, i) => ({ position: i + 1, key: s.key, name: s.name, status: STATUS.NOT_TESTED })),
      message: `درخواست دریافت شد. پروژه «${project.name}» با ${STAGES.length} مرحله و ${agents.length} متخصص آماده اجرا است.`
    };
  }

  /** Full autonomous run: intake + all stages. */
  async execute(request, { name, budgetUsd, engineId, model } = {}) {
    const intake = this.intake(request, { name, budgetUsd });
    const result = await this.orchestrator.runProject(intake.project.id, { engineId, model });
    return { ...intake, run: result, report: this.report(intake.project.id) };
  }

  report(projectId) {
    const status = this.orchestrator.status(projectId);
    if (!status) return null;
    const { project, stages } = status;
    return {
      project: project.name,
      status: project.status,
      stages: stages.stages.map((s) => ({ name: s.name, status: s.status })),
      summary: stages.counts,
      spentUsd: project.spentUsd,
      budgetUsd: project.budgetUsd
    };
  }
}
