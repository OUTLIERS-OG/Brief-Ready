import test from 'node:test';
import assert from 'node:assert/strict';
import { maxDuration, POST } from '../app/api/analyze/route';
import { GEMINI_TIMEOUT_MS } from '../lib/ai/analyzeRequest';
import { createAnalyzePostHandler } from '../lib/api/analyzeHandler';

// Keep the endpoint contract deterministic unless a test explicitly stubs the provider.
delete process.env.GEMINI_API_KEY;

function requestWithBody(body: string): Request {
  return new Request('http://localhost/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body
  });
}

async function post(value: unknown): Promise<Response> {
  return POST(requestWithBody(JSON.stringify(value)));
}

async function withProviderFetch(fetcher: typeof fetch, run: () => Promise<void>, onLog?: (level: 'error' | 'warn', args: unknown[]) => void): Promise<void> {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GEMINI_MODEL;
  const previousFetch = globalThis.fetch;
  const previousError = console.error;
  const previousWarn = console.warn;
  process.env.GEMINI_API_KEY = 'round4-test-key';
  delete process.env.GEMINI_MODEL;
  globalThis.fetch = fetcher;
  console.error = (...args: unknown[]) => onLog?.('error', args);
  console.warn = (...args: unknown[]) => onLog?.('warn', args);

  try {
    await run();
  } finally {
    globalThis.fetch = previousFetch;
    console.error = previousError;
    console.warn = previousWarn;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previousModel;
  }
}

function assertSafeFallback(body: Record<string, unknown>): void {
  assert.equal(body.mode, 'fallback');
  assert.equal(typeof body.notice, 'string');
  assert.ok(body.data && typeof body.data === 'object');
  assert.doesNotMatch(JSON.stringify(body), /round4-test-key|provider-only detail|provider-only raw timeout detail|quota internals|Gemini returned/);
}

test('analyze API returns a JSON 400 for malformed JSON with no-store', async () => {
  const response = await POST(requestWithBody('{'));

  assert.equal(response.status, 400);
  assert.match(response.headers.get('content-type') ?? '', /application\/json/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {
    error: 'The request body must contain valid JSON.'
  });
});

test('analyze API rejects invalid payloads and short requests with no-store errors', async () => {
  const invalidPayload = await post({ request: 42 });
  assert.equal(invalidPayload.status, 400);
  assert.equal(invalidPayload.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await invalidPayload.json(), {
    error: 'Send a JSON object with a string "request" field.'
  });

  for (const body of [{}, { request: 'short text' }]) {
    const response = await post(body);
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(typeof (await response.json()).error, 'string');
  }
});

test('analyze API enforces the maximum request length', async () => {
  const response = await post({ request: 'x'.repeat(6001) });

  assert.equal(response.status, 400);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {
    error: 'Keep the request under 6,000 characters.'
  });
});

test('analyze API accepts both length boundaries, returns the UI contract, and disables caching', async () => {
  for (const request of ['x'.repeat(12), 'x'.repeat(6000)]) {
    const response = await POST(requestWithBody(JSON.stringify({ request: `  ${request}  ` })));

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(body.mode, 'fallback');
    assert.equal(body.data.originalRequest, request);
    assert.ok(Array.isArray(body.data.confirmed));
    assert.ok(Array.isArray(body.data.unclear));
    assert.ok(Array.isArray(body.data.missing));
    assert.ok(Array.isArray(body.data.questions));
    assert.ok(Array.isArray(body.data.deliverables));
  }
});

test('analyze API exposes the bounded provider and route timeouts', () => {
  assert.equal(GEMINI_TIMEOUT_MS, 45_000);
  assert.equal(maxDuration, 60);
  assert.ok(maxDuration * 1000 - GEMINI_TIMEOUT_MS >= 15_000);
});

test('analyze API returns a validated successful Gemini response', async () => {
  const request = 'Build a small bakery website.';
  const result = {
    originalRequest: request,
    confirmed: [{ requirement: 'Website', evidence: 'website', rationale: '', slot: 'website' }],
    unclear: [], missing: [], exclusions: [], conflicts: [], questions: [],
    deliverables: ['Website'], completionCriteria: [], interpretationOptions: []
  };

  await withProviderFetch(async (_input, init) => {
    assert.equal(init?.method, 'POST');
    assert.equal((init?.signal as AbortSignal).aborted, false);
    const body = JSON.parse(String(init?.body)) as { generationConfig: { thinkingConfig?: unknown } };
    assert.equal(body.generationConfig.thinkingConfig, undefined);
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] });
  }, async () => {
    const response = await POST(requestWithBody(JSON.stringify({ request })));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, 'gemini');
    assert.equal(body.data.confirmed[0].slot, 'website');
  });
});

test('analyze API falls back safely for provider 429 and 5xx responses', async () => {
  await withProviderFetch(async () => new Response(
    JSON.stringify({ error: { message: 'provider-only detail and quota internals' } }),
    { status: 429, headers: { 'Content-Type': 'application/json' } }
  ), async () => {
    const response = await POST(requestWithBody(JSON.stringify({ request: 'Build a small bakery website.' })));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assertSafeFallback(await response.json());
  });

  await withProviderFetch(async () => new Response(
    JSON.stringify({ error: { message: 'provider-only detail and quota internals' } }),
    { status: 503, headers: { 'Content-Type': 'application/json' } }
  ), async () => {
    const response = await POST(requestWithBody(JSON.stringify({ request: 'Build a small bakery website.' })));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assertSafeFallback(await response.json());
  });
});

test('analyze API falls back safely when the provider request times out', async () => {
  const originalTimeout = AbortSignal.timeout;
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  const requestedTimeouts: number[] = [];
  let capturedSignal: AbortSignal | undefined;
  let abortObserved = false;
  let abortReason: unknown;

  AbortSignal.timeout = ((delayMs: number) => {
    requestedTimeouts.push(delayMs);
    const controller = new AbortController();
    timeoutTimer = setTimeout(() => {
      controller.abort(new DOMException('provider-only raw timeout detail', 'TimeoutError'));
    }, 15);
    return controller.signal;
  }) as typeof AbortSignal.timeout;

  try {
    await withProviderFetch(async (_input, init) => {
      const signal = init?.signal;
      assert.ok(signal instanceof AbortSignal);
      capturedSignal = signal;

      return new Promise<Response>((_resolve, reject) => {
        const rejectOnAbort = () => {
          abortObserved = true;
          abortReason = signal.reason;
          reject(abortReason);
        };
        if (signal.aborted) rejectOnAbort();
        else signal.addEventListener('abort', rejectOnAbort, { once: true });
      });
    }, async () => {
      const response = await POST(requestWithBody(JSON.stringify({ request: 'Build a small bakery website.' })));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(capturedSignal?.aborted, true);
      assert.equal(abortObserved, true);
      assert.ok(abortReason instanceof DOMException);
      assert.equal(abortReason.name, 'TimeoutError');
      assert.deepEqual(requestedTimeouts, [GEMINI_TIMEOUT_MS]);
      assertSafeFallback(await response.json());
    });
  } finally {
    if (timeoutTimer !== undefined) clearTimeout(timeoutTimer);
    AbortSignal.timeout = originalTimeout;
  }
});

test('analyze API falls back safely when the provider returns malformed or schema-invalid content', async () => {
  for (const text of ['{', '{}']) {
    await withProviderFetch(async () => Response.json({
      candidates: [{ content: { parts: [{ text }] } }]
    }), async () => {
      const response = await POST(requestWithBody(JSON.stringify({ request: 'Build a small bakery website.' })));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assertSafeFallback(await response.json());
    });
  }
});

test('provider failures emit categorized diagnostics and confirm fallback activation without sensitive content', async () => {
  const request = 'Build a small bakery website with private details.';
  const scenarios = [
    { fetcher: async () => new Response(JSON.stringify({ error: { message: 'secret provider content' } }), { status: 503 }), reason: 'http_error', status: 503 },
    { fetcher: async () => Response.json({ candidates: [] }), reason: 'empty_response' },
    { fetcher: async () => Response.json({ candidates: [{ content: { parts: [{ text: '{' }] } }] }), reason: 'invalid_response' }
  ];
  const observed: unknown[] = [];

  for (const scenario of scenarios) {
    const logs: Array<{ level: 'error' | 'warn'; args: unknown[] }> = [];
    await withProviderFetch(scenario.fetcher, async () => {
      const response = await POST(requestWithBody(JSON.stringify({ request })));
      assert.equal(response.status, 200);
      assertSafeFallback(await response.json());
    }, (level, args) => logs.push({ level, args }));
    observed.push(...logs);
    const failure = logs.find(log => log.level === 'error' && JSON.stringify(log.args).includes(scenario.reason));
    assert.ok(failure, `expected ${scenario.reason} diagnostic`);
    if ('status' in scenario) assert.ok(JSON.stringify(failure.args).includes(String(scenario.status)));
    assert.ok(logs.some(log => log.level === 'warn' && JSON.stringify(log.args).includes('fallback activated')));
  }

  assert.doesNotMatch(JSON.stringify(observed), /secret provider content|private details|round4-test-key|authorization|x-goog-api-key/);
});

test('analysis route safely reports fallback failure without logging exception text or client content', async () => {
  const previousError = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => logged.push(args);
  try {
    const handler = createAnalyzePostHandler(async () => { throw new Error('private client request and secret provider detail'); });
    const response = await handler(requestWithBody(JSON.stringify({ request: 'A sufficiently long request.' })));
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /private client request|secret provider detail/);
    assert.doesNotMatch(JSON.stringify(logged), /private client request|secret provider detail/);
  } finally {
    console.error = previousError;
  }
});
