import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateDifferentiation, evaluateCraftReview } from '../../src/company/craft.mjs';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'company-craft-'));
}

const GOOD_DIFF = `# تمایز محصول

## خط پایه
یک مبتدی با یک پرامپت ساده در ChatGPT یک قالب عمومی می‌گرفت.

## تمایزها
- ماشین‌حساب برآورد قیمت تعاملی با منطق واقعی دامنه
- پالت فرمان با ناوبری کامل کیبورد
- کار آفلاین با Service Worker و manifest
- صحنه سه‌بعدی سبک روی canvas

## ابزار متن‌باز
- Chromium برای تست e2e (مجوز BSD)
- node:test (مجوز MIT)

## معیار کیفیت
- تست واحد و یکپارچگی سبز
- دسترس‌پذیری: کنتراست و aria
- کارایی: بدون وابستگی سنگین
`;

const GOOD_REVIEW = `# بازبینی مستقل

## تمایز و خلاقیت
- REV-01 medium: تعامل برآوردگر باید خروجی قابل کپی داشته باشد.
- REV-02 low: پالت فرمان باید کلید Escape را مدیریت کند.

## دسترس‌پذیری
- REV-03 high: کنتراست دکمه‌های ثانویه کم است.
- aria و فوکوس کیبورد بررسی شد.

## کارایی
- REV-04 medium: اندازه canvas باید DPR را محدود کند.

## امنیت
- REV-05 high: ورودی فرم باید sanitize شود.
- بررسی XSS و رازها انجام شد.
`;

test('differentiation requires baseline, 3+ differentiators, open source and quality', () => {
  const dir = tmpDir();
  assert.equal(evaluateDifferentiation(dir).status, 'FAIL');
  fs.writeFileSync(path.join(dir, 'differentiation.md'), GOOD_DIFF);
  const ok = evaluateDifferentiation(dir);
  assert.equal(ok.status, 'PASS');
  assert.ok(ok.evidence.differentiators >= 3);
});

test('a thin differentiation doc with one generic bullet fails', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'differentiation.md'), '# تمایز\n- طراحی زیبا\n- خط پایه ChatGPT\n- مجوز MIT\n- تست دارد\n');
  const result = evaluateDifferentiation(dir);
  assert.equal(result.status, 'FAIL');
  assert.match(result.notes, /تمایزها/);
});

test('craft review needs originality, a11y, performance, security and findings', () => {
  const dir = tmpDir();
  assert.equal(evaluateCraftReview(dir).status, 'FAIL');
  fs.writeFileSync(path.join(dir, 'review.md'), GOOD_REVIEW);
  const ok = evaluateCraftReview(dir);
  assert.equal(ok.status, 'PASS');
  assert.ok(ok.evidence.findings >= 3);
});

test('a code-only review without craft sections fails', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'review.md'), '# Review\n\n- کد خوب است.\n- متغیرها نام‌گذاری درست دارند.\n');
  const result = evaluateCraftReview(dir);
  assert.equal(result.status, 'FAIL');
  assert.match(result.notes, /بخش‌های غایب/);
});
