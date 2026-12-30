import test from 'node:test';
import assert from 'node:assert/strict';
import { fallbackAnalysis } from '../lib/ai/fallbackAnalysis';
import { submitAnalysis } from '../lib/api/analyzeClient';

const requestText = 'Build a clear website for our small bakery.';

test('analyze client sends JSON and accepts a valid fallback response', async () => {
  const result = await submitAnalysis(requestText, async (input, init) => {
    assert.equal(String(input), '/api/analyze');
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('content-type'), 'application/json');
    assert.deepEqual(JSON.parse(String(init?.body)), { request: requestText });
    return Response.json({ data: fallbackAnalysis(requestText), mode: 'fallback' });
  });

  assert.equal(result.data.originalRequest, requestText);
  assert.equal(result.mode, 'fallback');
});

test('analyze client preserves a useful JSON API error message', async () => {
  await assert.rejects(
    submitAnalysis(requestText, async () => Response.json({ error: 'Keep the request under 6,000 characters.' }, { status: 400 })),
    { message: 'Keep the request under 6,000 characters.' }
  );
});

test('analyze client normalizes fetch rejections instead of exposing browser error text', async () => {
  await assert.rejects(
    submitAnalysis(requestText, async () => { throw new TypeError('Failed to fetch'); }),
    { message: 'Could not reach the server. Your text is still here, so try again.' }
  );
});

test('analyze client normalizes non-JSON server responses', async () => {
  await assert.rejects(
    submitAnalysis(requestText, async () => new Response('<html>gateway error</html>', { status: 502 })),
    { message: 'The server returned an invalid response. Your text is still here, so try again.' }
  );
});

test('analyze client rejects a successful response that violates the shared schema', async () => {
  await assert.rejects(
    submitAnalysis(requestText, async () => Response.json({ data: { originalRequest: requestText }, mode: 'fallback' })),
    { message: 'The server returned an invalid response. Your text is still here, so try again.' }
  );
});
