#!/usr/bin/env node
/**
 * Generates OpenCode V2 configuration (agents + skills) from the company
 * catalog, so the company's specialist roles are usable directly inside
 * OpenCode. Idempotent: re-running regenerates from the catalog.
 *
 * V2 agent fields verified against https://opencode.ai/config.json:
 *   agents.<name> = { description, mode, system, model, steps, ... }
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPECIALIST_ROLES, CEO } from '../src/agents/catalog.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SKILLS = {
  'company-stage-runner': {
    description: 'اجرای مراحل شرکت، ثبت شواهد و دروازه‌های کیفیت از طریق CLI شرکت.',
    body: `# Stage Runner

هنگام کار روی یک پروژه شرکت:

1. مرحله را با \`node bin/company.mjs stage run <projectId> <stageKey>\` اجرا کن.
2. وضعیت را با \`node bin/company.mjs project status <projectId>\` ببین.
3. هیچ مرحله‌ای را بدون شاهد PASS اعلام نکن؛ دروازه‌ها خودکار ارزیابی می‌شوند.
4. خروجی‌های اصلی را در پوشه پروژه با نام‌های استاندارد بنویس:
   needs.md، market-research.md، competitors.md، feasibility.md،
   product-spec.md، architecture.md، plan.md، review.md، fixes.md.
5. گزارش نهایی را فارسی بنویس و شناسه‌های فنی را انگلیسی نگه دار.`
  },
  'iran-market-research': {
    description: 'روش تحقیق بازار ایران برای محصولات نرم‌افزاری و بررسی رقبا و قیمت.',
    body: `# Iran Market Research

برای هر محصول:

- نیاز واقعی: چه مشکلی حل می‌شود و چه کسی حاضر به پرداخت است؟
- رقبا: نام، قیمت، نقاط قوت، و مهم‌تر از همه نظرات منفی کاربران.
- کانال فروش در ایران: ووکامرس، مارکت‌اپ‌ها، فروش مستقیم با مجوز دائمی.
- هزینه تولید و نگهداری و ریسک حقوقی/امنیتی.
- خروجی الزامی: \`market-research.md\` و \`competitors.md\` با جدول قیمت.
- هیچ محصولی بدون ارزیابی تجاری وارد تولید نشود.`
  }
};

function writeAgentConfig() {
  const agents = {};
  agents.ceo = {
    description: CEO.description,
    mode: 'primary',
    system: CEO.systemPrompt
  };
  for (const role of SPECIALIST_ROLES) {
    agents[role.role] = {
      description: role.description,
      mode: 'subagent',
      system: `تو ${role.name} در یک شرکت نرم‌افزاری هوشمند هستی.
${role.description}
خروجی را در پوشه پروژه به‌صورت سند یا کد واقعی بنویس، ادعای موفقیت بدون شاهد نکن،
پاسخ مدیریتی را فارسی و شناسه‌های فنی را انگلیسی نگه دار.`
    };
  }

  const config = {
    $schema: 'https://opencode.ai/config.json',
    instructions: ['docs/fa/01-architecture.md'],
    skills: { paths: ['skills'] },
    agents
  };
  fs.writeFileSync(path.join(ROOT, 'opencode.json'), JSON.stringify(config, null, 2) + '\n');
  return Object.keys(agents);
}

function writeSkills() {
  for (const [id, skill] of Object.entries(SKILLS)) {
    const dir = path.join(ROOT, 'skills', id);
    fs.mkdirSync(dir, { recursive: true });
    const content = `---\nname: ${id}\ndescription: ${skill.description}\n---\n\n${skill.body}\n`;
    fs.writeFileSync(path.join(dir, 'SKILL.md'), content);
  }
  return Object.keys(SKILLS);
}

const agents = writeAgentConfig();
const skills = writeSkills();
console.log(JSON.stringify({ ok: true, agents: agents.length, skills, file: 'opencode.json' }));
