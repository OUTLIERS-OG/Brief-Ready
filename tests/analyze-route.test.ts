import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../app/api/analyze/route';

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

async function withProviderFetch(fetcher: typeof fetch, run: () => Promise<void>): Promise<void> {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GEMINI_MODEL;
  const previousFetch = globalThis.fetch;
  const previousError = console.error;
  process.env.GEMINI_API_KEY = 'round4-test-key';
  delete process.env.GEMINI_MODEL;
  globalThis.fetch = fetcher;
  console.error = () => undefined;

  try {
    await run();
  } finally {
    globalThis.fetch = previousFetch;
    console.error = previousError;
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
      assert.deepEqual(requestedTimeouts, [25_000]);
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
