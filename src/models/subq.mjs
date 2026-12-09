/**
 * SubQ provider client (OpenAI-compatible).
 * Official docs: https://docs.subq.ai/using-the-api/models/
 *
 * Facts encoded here (from the docs):
 * - Base URL: https://api.subq.ai/v1
 * - Chat Completions: POST /chat/completions
 * - Responses: POST /responses
 * - Models: GET /models
 * - Auth: Authorization: Bearer <SUBQ_API_KEY>
 * - Savant always reasons and samples at temperature 1: temperature must be
 *   omitted or exactly 1, otherwise SubQ returns 400 unsupported_value.
 */

export const SUBQ_BASE_URL = 'https://api.subq.ai/v1';
export const SUBQ_DEFAULT_MODEL = 'subq-savant-latest';

export const SUBQ_KNOWN_MODELS = [
  { id: 'subq-savant-latest', name: 'SubQ Savant (latest alias)', tasks: ['planning', 'coding', 'research', 'review'], contextWindow: 4_000_000, maxOutputTokens: 128_000 },
  { id: 'subq-savant-1.4', name: 'SubQ Savant 1.4', tasks: ['planning', 'coding', 'research', 'review'], contextWindow: 4_000_000, maxOutputTokens: 128_000 },
  { id: 'subq-snap-latest', name: 'SubQ Snap (latest alias)', tasks: ['routing', 'classification'], contextWindow: 384_000 },
  { id: 'subq-snap-1.3', name: 'SubQ Snap 1.3', tasks: ['routing', 'classification'], contextWindow: 384_000 }
];

export class SubQError extends Error {
  constructor(message, { status = null, code = null, param = null, retryable = false } = {}) {
    super(message);
    this.name = 'SubQError';
    this.status = status;
    this.code = code;
    this.param = param;
    this.retryable = retryable;
  }
}

/** Maps HTTP status + OpenAI-compatible error payload to a typed error. */
export function mapSubqError(status, payload) {
  const err = payload?.error || {};
  const code = err.code || null;
  const table = {
    invalid_api_key: ['کلید API نامعتبر یا غایب است', false],
    insufficient_credits: ['اعتبار حساب SubQ کافی نیست', false],
    model_not_allowed: ['کلید یا پلن شما دسترسی به این مدل ندارد', false],
    org_suspended: ['سازمان SubQ معلق است', false],
    model_not_found: ['مدل درخواستی وجود ندارد', false],
    rate_limit_exceeded: ['محدودیت نرخ درخواست SubQ', true],
    model_rejected_request: ['مدل درخواست را رد کرد', true],
    context_length_exceeded: ['طول متن از پنجره مدل بیشتر است', false],
    unsupported_value: ['مقدار پارامتر پشتیبانی نمی‌شود (مثلاً temperature غیر از 1)', false],
    unsupported_parameter: ['پارامتر ارسالی توسط SubQ پشتیبانی نمی‌شود', false],
    model_backend_unavailable: ['بک‌اند مدل موقتاً در دسترس نیست', true],
    model_backend_error: ['خطای بک‌اند مدل', true],
    upstream_error: ['خطای سرویس بالادستی', true],
    authorization_failed: ['بررسی کلید موقتاً ناموفق بود', true],
    model_backend_timeout: ['پاسخ مدل به پایان مهلت نرسید', true],
    model_overloaded: ['سرویس SubQ بیش از حد شلوغ است', true]
  };
  const [fallback, retryable] = table[code] || [`خطای SubQ (HTTP ${status})`, status === 429 || status >= 500];
  return new SubQError(`${fallback}${code ? ` [${code}]` : ''}`, {
    status,
    code,
    param: err.param || null,
    retryable
  });
}

export class SubQClient {
  constructor({ apiKey = null, baseUrl = SUBQ_BASE_URL, fetchImpl = globalThis.fetch, timeoutMs = 120000 } = {}) {
    this.apiKey = apiKey;
    this.baseUrl = String(baseUrl).replace(/\/$/, '');
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  hasKey() {
    return Boolean(this.apiKey && String(this.apiKey).trim());
  }

  async request(method, path, body) {
    if (!this.hasKey()) throw new SubQError('کلید API مربوط SubQ تنظیم نشده است', { code: 'missing_api_key' });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          'content-type': 'application/json'
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      });
      const text = await res.text();
      let payload = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        payload = null;
      }
      if (!res.ok) throw mapSubqError(res.status, payload);
      return payload;
    } catch (err) {
      if (err instanceof SubQError) throw err;
      if (err.name === 'AbortError') throw new SubQError('اتصال به SubQ به پایان مهلت رسید', { code: 'timeout', retryable: true });
      throw new SubQError(`اتصال به SubQ برقرار نشد: ${err.message}`, { code: 'connection_error', retryable: true });
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels() {
    const payload = await this.request('GET', '/models');
    return (payload?.data || []).map((m) => ({ id: m.id, name: m.name || m.id, ownedBy: m.owned_by || null }));
  }

  /**
   * Chat completion. Never sends temperature unless the caller explicitly
   * passes exactly 1 (SubQ rejects anything else for Savant).
   */
  async chat({ model = SUBQ_DEFAULT_MODEL, messages, reasoningEffort = null, maxTokens = null, tools = null, toolChoice = null, responseFormat = null, temperature = null } = {}) {
    if (!Array.isArray(messages) || !messages.length) throw new SubQError('messages لازم است');
    const body = { model, messages };
    if (reasoningEffort) body.reasoning_effort = reasoningEffort;
    if (maxTokens) body.max_tokens = maxTokens;
    if (tools) body.tools = tools;
    if (toolChoice) body.tool_choice = toolChoice;
    if (responseFormat) body.response_format = responseFormat;
    if (temperature !== null && temperature !== 1) {
      throw new SubQError('SubQ Savant فقط temperature=1 یا حذف آن را قبول می‌کند', { code: 'unsupported_value', param: 'temperature' });
    }
    if (temperature === 1) body.temperature = 1;

    const payload = await this.request('POST', '/chat/completions', body);
    const choice = payload?.choices?.[0] || {};
    const usage = payload?.usage || {};
    return {
      text: choice.message?.content ?? '',
      reasoning: choice.message?.reasoning ?? null,
      toolCalls: choice.message?.tool_calls || [],
      finishReason: choice.finish_reason || null,
      model: payload?.model || model,
      usage: {
        promptTokens: usage.prompt_tokens || 0,
        completionTokens: usage.completion_tokens || 0,
        reasoningTokens: usage.completion_tokens_details?.reasoning_tokens || 0,
        totalTokens: usage.total_tokens || 0
      }
    };
  }
}
