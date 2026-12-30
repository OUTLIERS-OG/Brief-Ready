import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../app/api/analyze/route';

// Keep this endpoint contract test deterministic and prevent accidental external API calls.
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

test('analyze API returns a JSON 400 for malformed JSON', async () => {
  const response = await POST(requestWithBody('{'));

  assert.equal(response.status, 400);
  assert.match(response.headers.get('content-type') ?? '', /application\/json/);
  assert.deepEqual(await response.json(), {
    error: 'Enter a client request of at least 12 characters.'
  });
});

test('analyze API rejects missing, non-string, and too-short requests', async () => {
  for (const body of [{}, { request: 42 }, { request: 'short text' }]) {
    const response = await post(body);
    assert.equal(response.status, 400);
    assert.equal(typeof (await response.json()).error, 'string');
  }
});

test('analyze API enforces the maximum request length', async () => {
  const response = await post({ request: 'x'.repeat(6001) });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: 'Keep the request under 6,000 characters.'
  });
});

test('analyze API accepts both length boundaries and returns the UI contract', async () => {
  for (const request of ['x'.repeat(12), 'x'.repeat(6000)]) {
    const response = await post({ request: `  ${request}  ` });

    assert.equal(response.status, 200);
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
