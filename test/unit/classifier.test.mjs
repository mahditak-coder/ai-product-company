import test from 'node:test';
import assert from 'node:assert/strict';
import { CEOAgent } from '../../src/agents/ceo.mjs';

const ceo = new CEOAgent({});

test('a personal site that also mentions game development is classified as web', () => {
  const request = 'یک سایت معرفی شخصی برای گرفتن پروژه های فریلنسری بساز در زمینه طراحی سایت و فروشگاه و اپلیکیشن و اتوماسیون، طراحی و توسعه بازی';
  assert.equal(ceo.classify(request), 'web');
});

test('clear product types keep winning', () => {
  assert.equal(ceo.classify('افزونه ووکامرس برای پیامک سفارش'), 'wordpress');
  assert.equal(ceo.classify('اپلیکیشن اندروید برای یادداشت'), 'android');
  assert.equal(ceo.classify('یک بازی ساده مرورگری بساز'), 'game');
  assert.equal(ceo.classify('ابزار خط فرمان آفلاین برای تبدیل تاریخ'), 'desktop');
  assert.equal(ceo.classify('چت‌بات هوش مصنوعی برای پشتیبانی'), 'ai_tool');
});

test('unknown requests default to web', () => {
  assert.equal(ceo.classify('یک محصول جدید بساز'), 'web');
});
