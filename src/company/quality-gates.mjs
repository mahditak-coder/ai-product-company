import fs from 'node:fs';
import path from 'node:path';
import { STAGES, STATUS } from './workflow.mjs';
import { evaluateDifferentiation, evaluateCraftReview } from './craft.mjs';

/**
 * Quality gates. Each gate inspects real evidence inside the project
 * workspace (documents, code, tests, artifacts) and returns:
 *   { status: 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT TESTED', evidence, notes }
 * A stage never passes on the strength of an agent's claim alone.
 */
export class QualityGates {
  constructor(workflow) {
    this.workflow = workflow;
    this.gates = new Map();
    this.registerBuiltins();
  }

  register(name, fn) {
    this.gates.set(name, fn);
  }

  async evaluate(gateName, context) {
    const gate = this.gates.get(gateName);
    if (!gate) {
      return {
        status: STATUS.NOT_TESTED,
        evidence: { gate: gateName, checkedAt: new Date().toISOString() },
        notes: `دروازه «${gateName}» پیاده‌سازی نشده است`
      };
    }
    const result = await gate(context);
    return {
      status: result.status,
      evidence: { gate: gateName, checkedAt: new Date().toISOString(), ...(result.evidence || {}) },
      notes: result.notes || null
    };
  }

  registerBuiltins() {
    for (const stage of STAGES) {
      if (!this.gates.has(stage.gate)) this.register(stage.gate, evidenceGate(stage.gate));
    }

    // Product spec must be backed by a real differentiation document.
    this.register('product_spec', ({ workspace }) => {
      const spec = evidenceGate('product_spec')({ workspace });
      if (spec.status !== STATUS.PASS) return spec;
      const diff = evaluateDifferentiation(workspace);
      return {
        status: diff.status,
        evidence: { spec: spec.evidence, differentiation: diff.evidence },
        notes: diff.notes
      };
    });

    // Independent review must judge craft: originality, a11y, performance, security.
    this.register('review_report', ({ workspace }) => {
      const base = evidenceGate('review_report')({ workspace });
      if (base.status !== STATUS.PASS) return base;
      const craft = evaluateCraftReview(workspace);
      return {
        status: craft.status,
        evidence: { review: base.evidence, craft: craft.evidence },
        notes: craft.notes
      };
    });

    this.register('request_recorded', ({ project }) => {
      const ok = Boolean(project?.request && project.request.trim().length > 3);
      return { status: ok ? STATUS.PASS : STATUS.FAIL, evidence: { requestLength: project?.request?.length || 0, projectId: project?.id } };
    });

    this.register('feasibility_verdict', ({ workspace }) => {
      const file = findFile(workspace, ['feasibility.md', 'feasibility.json']);
      if (!file) return { status: STATUS.FAIL, notes: 'سند امکان‌سنجی یافت نشد' };
      const content = fs.readFileSync(file, 'utf8');
      const { verdict, decision, negative, positive } = readFeasibilityVerdict(content);
      return {
        status: verdict ? STATUS.PASS : STATUS.FAIL,
        evidence: { file: rel(workspace, file), verdict, decision: decision.slice(0, 200), positive, negative }
      };
    });

    this.register('code_built', ({ workspace }) => {
      const files = walk(workspace).filter((f) => /\.(m?js|ts|tsx|jsx|php|py|java|kt|dart|go|rs|cs|c|cpp|html|css|json|xml|gradle|sh)$/.test(f));
      const nonEmpty = files.filter((f) => fs.statSync(f).size > 0);
      return {
        status: nonEmpty.length ? STATUS.PASS : STATUS.FAIL,
        evidence: { sourceFiles: nonEmpty.length, sample: nonEmpty.slice(0, 10).map((f) => rel(workspace, f)) },
        notes: nonEmpty.length ? null : 'هیچ فایل سورسی یافت نشد'
      };
    });

    this.register('tests_executed', ({ workspace }) => {
      const reports = walk(workspace).filter((f) => /(test-results|junit|test-report|vitest|pytest|phpunit).*\.(xml|json|txt|md)$/i.test(path.basename(f)));
      if (!reports.length) return { status: STATUS.FAIL, notes: 'گزارش نتیجه تست یافت نشد؛ تست بدون شاهد PASS نمی‌شود' };
      let failures = 0;
      let passes = 0;
      for (const report of reports) {
        const text = fs.readFileSync(report, 'utf8');
        const failMatch = text.match(/failures?["']?\s*[:=]\s*(\d+)/i) || text.match(/(\d+)\s+failing/i);
        const passMatch = text.match(/tests?["']?\s*[:=]\s*(\d+)/i) || text.match(/(\d+)\s+passing/i);
        if (failMatch) failures += Number(failMatch[1]);
        if (passMatch) passes += Number(passMatch[1]);
      }
      const status = failures === 0 && passes > 0 ? STATUS.PASS : STATUS.FAIL;
      return { status, evidence: { reports: reports.map((r) => rel(workspace, r)), passes, failures }, notes: status === STATUS.FAIL ? 'تست‌ها ناموفق یا بدون مورد موفق' : null };
    });

    this.register('artifact_exists', ({ workspace }) => {
      const artifacts = walk(workspace).filter((f) => /\.(zip|apk|aab|exe|dmg|tar\.gz|tgz|phar|jar|whl|deb|vsix)$/.test(f));
      return {
        status: artifacts.length ? STATUS.PASS : STATUS.FAIL,
        evidence: { artifacts: artifacts.map((f) => ({ file: rel(workspace, f), bytes: fs.statSync(f).size })) },
        notes: artifacts.length ? null : 'هیچ خروجی قابل اجرا/بسته‌بندی‌شده یافت نشد'
      };
    });

    this.register('package_hashed', ({ workspace }) => {
      const manifest = findFile(workspace, ['SHA256SUMS', 'checksums.sha256', 'manifest.json']);
      if (!manifest) return { status: STATUS.FAIL, notes: 'فایل هش (SHA256SUMS / manifest) یافت نشد' };
      const text = fs.readFileSync(manifest, 'utf8');
      const hashed = /[a-f0-9]{64}/i.test(text);
      return { status: hashed ? STATUS.PASS : STATUS.FAIL, evidence: { manifest: rel(workspace, manifest), hashed } };
    });

    this.register('sales_assets', ({ workspace }) => {
      const readme = findFile(workspace, ['README.md', 'sales.md', 'pricing.md']);
      const pricing = walk(workspace).some((f) => /(pricing|sales|فروش)/i.test(path.basename(f)));
      const ok = Boolean(readme) && pricing;
      return { status: ok ? STATUS.PASS : STATUS.FAIL, evidence: { readme: readme && rel(workspace, readme), pricing } };
    });

    this.register('delivery_manifest', ({ workspace, projectId, delivery }) => {      if (delivery && projectId) {
        const existing = delivery.listDeliveries(projectId);
        if (existing.length) {
          const verified = delivery.verifyDelivery(existing[0].id);
          return {
            status: verified.ok ? STATUS.PASS : STATUS.FAIL,
            evidence: { deliveryId: existing[0].id, version: existing[0].version, checked: verified.checked, ok: verified.ok }
          };
        }
      }
      const manifest = findFile(workspace, ['delivery-manifest.json']);
      if (!manifest) return { status: STATUS.FAIL, notes: 'delivery-manifest.json یافت نشد' };
      const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      const ok = Array.isArray(data.files) && data.files.length > 0 && data.files.every((f) => f.sha256);
      return { status: ok ? STATUS.PASS : STATUS.FAIL, evidence: { manifest: rel(workspace, manifest), files: data.files?.length || 0 } };
    });
  }
}

/** Fallback document gate: a markdown/json document whose name matches the stage. */
function evidenceGate(gate) {
  const hints = {
    needs_document: ['needs', 'نیاز', 'requirements'],
    market_report: ['market', 'بازار'],
    competitor_matrix: ['competitor', 'رقبا'],
    product_spec: ['spec', 'مشخصات'],
    architecture_doc: ['architecture', 'معماری'],
    plan_with_tasks: ['plan', 'برنامه'],
    review_report: ['review', 'بازبینی'],
    fixes_verified: ['fix', 'اصلاح']
  }[gate] || [gate];
  return ({ workspace }) => {
    const docs = walk(workspace).filter((f) => /\.(md|json|txt)$/i.test(f));
    const candidates = docs
      .filter((f) => hints.some((h) => f.toLowerCase().includes(h.toLowerCase())))
      .map((f) => ({ file: f, size: fs.statSync(f).size }))
      .sort((a, b) => b.size - a.size);
    if (!candidates.length) return { status: STATUS.FAIL, notes: `سند مربوط به «${gate}» یافت نشد` };
    for (const candidate of candidates) {
      const content = fs.readFileSync(candidate.file, 'utf8');
      if (isRealDocument(content)) {
        return { status: STATUS.PASS, evidence: { document: rel(workspace, candidate.file), bytes: candidate.size } };
      }
    }
    return {
      status: STATUS.FAIL,
      notes: `اسناد مربوط به «${gate}» محتوای واقعی ندارند (فقط خطا یا عنوان)`,
      evidence: { candidates: candidates.slice(0, 5).map((c) => rel(workspace, c.file)) }
    };
  };
}

/** Rejects stub/error output that agents sometimes write as a "document". */
export function isRealDocument(content) {
  const text = String(content || '').trim();
  if (text.length < 120) return false;
  if (/provider\.no-route|Model unavailable|"(type|error)"\s*:\s*"error"/i.test(text)) return false;
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines.length < 3) return false;
  return true;
}

/**
 * Reads the feasibility decision from a document.
 * A mention of "Go/No-Go" criteria is not a verdict; only explicit decision
 * lines (تصمیم/نتیجه/Decision/Verdict) count. Falls back to overall wording.
 */
export function readFeasibilityVerdict(content) {
  const text = String(content || '');
  // Headings are labels, not verdicts; the paired phrase "Go / No-Go" is a
  // template title, not a negative decision.
  const lines = text
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .map((line) => line.replace(/go\s*\/\s*no-?go/gi, ' '));
  const isDecisionLine = (line) =>
    /(تصمیم|نتیجه|حکم|decision|verdict)/i.test(line) && /(go|no-go|امکان‌پذیر|feasible)/i.test(line);
  const decisionLines = lines.filter(isDecisionLine);
  const negRe = /(no-go|غیرامکان‌پذیر|غیر امکان‌پذیر|not feasible)/i;
  const posRe = /(go\b|امکان‌پذیر|feasible)/i;
  const negative = decisionLines.some((l) => negRe.test(l));
  const positive = decisionLines.some((l) => posRe.test(l) && !negRe.test(l));
  const decision = decisionLines.join(' | ');
  let verdict;
  if (decisionLines.length) verdict = positive && !negative;
  else verdict = posRe.test(text) && !negRe.test(text);
  return { verdict, decision, negative, positive };
}

function walk(dir, limit = 5000) {  const out = [];
  if (!dir || !fs.existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length && out.length < limit) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      if (entry.name.startsWith('_failed')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) out.push(full);
    }
  }
  return out;
}

function findFile(dir, names) {
  for (const file of walk(dir)) {
    if (names.includes(path.basename(file))) return file;
  }
  return null;
}

function rel(root, file) {
  return path.relative(root || '.', file);
}
