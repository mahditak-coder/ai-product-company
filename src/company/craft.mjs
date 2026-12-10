import fs from 'node:fs';
import path from 'node:path';

/**
 * Craft & differentiation bar.
 *
 * The company must not ship what a beginner can get from one generic prompt.
 * These functions inspect real project documents for the evidence that a
 * product was deliberately differentiated, not merely generated.
 */

const DIFFERENTIATION_SECTIONS = [
  { key: 'baseline', label: 'خط پایه', re: /(خط پایه|baseline|یک پرامپت|one[- ]prompt|chatgpt)/i },
  { key: 'differentiators', label: 'تمایزها', re: /(تمایز|differentiator|خلاقیت|originality|منحصربه‌فرد|unique)/i },
  { key: 'openSource', label: 'ابزار متن‌باز', re: /(متن‌باز|open[- ]source|مجوز|license)/i },
  { key: 'quality', label: 'معیار کیفیت', re: /(دسترس‌پذیری|a11y|accessibility|کارایی|performance|lighthouse|تست|test)/i }
];

const REVIEW_SECTIONS = [
  { key: 'originality', label: 'تمایز و خلاقیت', re: /(تمایز|خلاقیت|originality|differentiation|کلیشه|generic)/i },
  { key: 'accessibility', label: 'دسترس‌پذیری', re: /(دسترس‌پذیری|a11y|accessibility|aria|کنتراست)/i },
  { key: 'performance', label: 'کارایی', re: /(کارایی|performance|lighthouse|سرعت|حجم)/i },
  { key: 'security', label: 'امنیت', re: /(امنیت|security|xss|csrf|sanitiz|راز|secret)/i }
];

function walk(dir, limit = 3000) {
  const out = [];
  if (!dir || !fs.existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length && out.length < limit) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name.startsWith('_failed')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) out.push(full);
    }
  }
  return out;
}

function findDoc(workspace, names) {
  const files = walk(workspace).filter((f) => /\.(md|txt|json)$/i.test(f));
  for (const name of names) {
    const hit = files.find((f) => path.basename(f).toLowerCase() === name);
    if (hit) return hit;
  }
  return null;
}

function countBullets(text) {
  return text.split('\n').filter((line) => /^\s*([-*]|\d+[.)])\s+\S/.test(line)).length;
}

/**
 * Requires a differentiation document:
 * - a baseline: what a naive one-prompt version would be
 * - at least 3 concrete differentiators
 * - at least one open-source building block with its license
 * - at least one measurable quality target (a11y / performance / tests)
 */
export function evaluateDifferentiation(workspace) {
  const file = findDoc(workspace, ['differentiation.md', 'differentiation.json', 'novelty.md']);
  if (!file) {
    return {
      status: 'FAIL',
      notes: 'سند تمایز (differentiation.md) وجود ندارد؛ محصول نباید شبیه خروجی یک پرامپت ساده باشد',
      evidence: { file: null }
    };
  }
  const content = fs.readFileSync(file, 'utf8');
  const sections = DIFFERENTIATION_SECTIONS.map((s) => ({ ...s, present: s.re.test(content) }));
  const missing = sections.filter((s) => !s.present).map((s) => s.label);
  const bullets = countBullets(content);
  const differentiatorIndex = content.search(/تمایز|differentiator/i);
  const differentiatorArea = differentiatorIndex >= 0 ? content.slice(differentiatorIndex, differentiatorIndex + 3000) : '';
  const differentiatorCount = countBullets(differentiatorArea);

  const ok = missing.length === 0 && differentiatorCount >= 3 && content.length > 250;
  return {
    status: ok ? 'PASS' : 'FAIL',
    notes: ok
      ? null
      : `سند تمایز کافی نیست: بخش‌های غایب [${missing.join(', ')}] · تعداد تمایزها ${differentiatorCount} (حداقل 3)`,
    evidence: {
      file: path.relative(workspace, file),
      bytes: content.length,
      differentiators: differentiatorCount,
      bullets,
      sections: Object.fromEntries(sections.map((s) => [s.key, s.present]))
    }
  };
}

/**
 * Requires an independent review that actually judges craft, not just code:
 * originality, accessibility, performance and security, with findings.
 */
export function evaluateCraftReview(workspace) {
  const file = findDoc(workspace, ['review.md', 'independent-review.md', 'review.json']);
  if (!file) {
    return { status: 'FAIL', notes: 'گزارش بازبینی مستقل یافت نشد', evidence: { file: null } };
  }
  const content = fs.readFileSync(file, 'utf8');
  const sections = REVIEW_SECTIONS.map((s) => ({ ...s, present: s.re.test(content) }));
  const missing = sections.filter((s) => !s.present).map((s) => s.label);
  const findings = (content.match(/\b(REV-\d+|high|medium|low|blocked|بحرانی|متوسط|کم)\b/gi) || []).length;
  const ok = missing.length === 0 && findings >= 3 && content.length > 300;
  return {
    status: ok ? 'PASS' : 'FAIL',
    notes: ok ? null : `بازبینی کیفیت کافی نیست: بخش‌های غایب [${missing.join(', ')}] · یافته‌ها ${findings} (حداقل 3)`,
    evidence: {
      file: path.relative(workspace, file),
      bytes: content.length,
      findings,
      sections: Object.fromEntries(sections.map((s) => [s.key, s.present]))
    }
  };
}
