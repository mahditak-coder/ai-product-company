import test from 'node:test';
import assert from 'node:assert/strict';
import { readFeasibilityVerdict } from '../../src/company/quality-gates.mjs';

test('a Go/No-Go criteria heading is not a NO-GO verdict', () => {
  const doc = `# امکان‌سنجی
**تصمیم: GO برای ساخت MVP.**
## 9. معیارهای Go/No-Go
- اگر تست‌ها سبز باشند GO.
`;
  const result = readFeasibilityVerdict(doc);
  assert.equal(result.verdict, true);
  assert.equal(result.negative, false);
});

test('an explicit NO-GO decision fails the verdict', () => {
  const doc = '# امکان‌سنجی\nتصمیم: NO-GO؛ هزینه نگهداری بالاست.\n';
  assert.equal(readFeasibilityVerdict(doc).verdict, false);
});

test('a Persian non-feasible decision fails the verdict', () => {
  const doc = '# امکان‌سنجی\nنتیجه: غیرامکان‌پذیر به دلیل نبود بازار.\n';
  assert.equal(readFeasibilityVerdict(doc).verdict, false);
});

test('a Persian feasible decision passes', () => {
  const doc = '# امکان‌سنجی\nنتیجه نهایی: امکان‌پذیر است.\n';
  assert.equal(readFeasibilityVerdict(doc).verdict, true);
});
