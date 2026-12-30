import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnalyzePostHandler, MAX_ANALYZE_BODY_BYTES } from '../lib/api/analyzeHandler';

function requestWithBody(body: string): Request {
  return new Request('http://localhost/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body
  });
}

test('analyze handler rejects an oversized body before calling the analyzer', async () => {
  let called = false;
  const handler = createAnalyzePostHandler(async () => {
    called = true;
    throw new Error('The analyzer should not run for oversized bodies.');
  });

  const response = await handler(requestWithBody(' '.repeat(MAX_ANALYZE_BODY_BYTES + 1)));

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), {
    error: 'The request body exceeds the 64 KiB limit.'
  });
  assert.equal(called, false);
});

test('analyze handler cancels a body when its declared size already exceeds the limit', async () => {
  let cancelled = false;
  let called = false;
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } });
  const req = {
    headers: new Headers({ 'Content-Length': String(MAX_ANALYZE_BODY_BYTES + 1) }),
    body
  } as unknown as Request;
  const handler = createAnalyzePostHandler(async () => {
    called = true;
    throw new Error('The analyzer should not run for oversized bodies.');
  });

  const response = await handler(req);

  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
  assert.equal(called, false);
});

test('analyze handler returns a safe JSON 500 when the analyzer unexpectedly throws', async () => {
  const handler = createAnalyzePostHandler(async () => {
    throw new Error('sensitive upstream detail');
  });
  const originalError = console.error;
  console.error = () => undefined;

  try {
    const response = await handler(requestWithBody(JSON.stringify({ request: 'Build a small bakery website.' })));
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
      error: 'The analysis failed. Your text is still here, so try again.'
    });
    assert.doesNotMatch(JSON.stringify(body), /sensitive upstream detail/);
  } finally {
    console.error = originalError;
  }
});
