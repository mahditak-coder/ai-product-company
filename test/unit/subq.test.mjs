import test from 'node:test';
import assert from 'node:assert/strict';
import { SubQClient, SubQError, mapSubqError, SUBQ_DEFAULT_MODEL } from '../../src/models/subq.mjs';

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    const { status, payload } = await handler(url, init);
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) };
  };
  fn.calls = calls;
  return fn;
}

test('chat sends bearer auth and never sends an invalid temperature', async () => {
  const fetchImpl = fakeFetch(() => ({
    status: 200,
    payload: {
      model: 'subq-savant-1.4',
      choices: [{ message: { content: 'پاسخ', reasoning: 'فکر' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, completion_tokens_details: { reasoning_tokens: 5 } }
    }
  }));
  const client = new SubQClient({ apiKey: 'test-key', fetchImpl });
  const result = await client.chat({ messages: [{ role: 'user', content: 'سلام' }] });
  const call = fetchImpl.calls[0];
  assert.equal(call.url, 'https://api.subq.ai/v1/chat/completions');
  assert.equal(call.init.headers.authorization, 'Bearer test-key');
  assert.equal(call.body.model, SUBQ_DEFAULT_MODEL);
  assert.equal('temperature' in call.body, false);
  assert.equal(result.text, 'پاسخ');
  assert.equal(result.reasoning, 'فکر');
  assert.equal(result.usage.reasoningTokens, 5);

  await assert.rejects(
    () => client.chat({ messages: [{ role: 'user', content: 'x' }], temperature: 0.2 }),
    (err) => err instanceof SubQError && err.code === 'unsupported_value'
  );
});

test('missing key fails before any network call with guidance', async () => {
  const fetchImpl = fakeFetch(() => ({ status: 200, payload: {} }));
  const client = new SubQClient({ apiKey: null, fetchImpl });
  await assert.rejects(() => client.listModels(), (err) => err.code === 'missing_api_key');
  assert.equal(fetchImpl.calls.length, 0);
});

test('maps credential, credit, rate limit and model errors', async () => {
  assert.equal(mapSubqError(401, { error: { code: 'invalid_api_key' } }).code, 'invalid_api_key');
  assert.equal(mapSubqError(402, { error: { code: 'insufficient_credits' } }).retryable, false);
  assert.equal(mapSubqError(429, { error: { code: 'rate_limit_exceeded' } }).retryable, true);
  assert.equal(mapSubqError(404, { error: { code: 'model_not_found' } }).code, 'model_not_found');

  const client = new SubQClient({ apiKey: 'sk-test-SECRET123', fetchImpl: fakeFetch(() => ({ status: 401, payload: { error: { code: 'invalid_api_key' } } })) });
  await assert.rejects(() => client.chat({ messages: [{ role: 'user', content: 'x' }] }), (err) => err.status === 401 && !err.message.includes('SECRET123'));
});

test('network failure becomes a retryable connection error', async () => {
  const client = new SubQClient({
    apiKey: 'k',
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    }
  });
  await assert.rejects(() => client.listModels(), (err) => err.code === 'connection_error' && err.retryable === true);
});

test('listModels parses the OpenAI-compatible list', async () => {
  const fetchImpl = fakeFetch(() => ({
    status: 200,
    payload: { object: 'list', data: [{ id: 'subq-savant-1.4', name: 'SubQ Savant 1.4', owned_by: 'subquadratic' }] }
  }));
  const client = new SubQClient({ apiKey: 'k', fetchImpl });
  const models = await client.listModels();
  assert.deepEqual(models, [{ id: 'subq-savant-1.4', name: 'SubQ Savant 1.4', ownedBy: 'subquadratic' }]);
});
