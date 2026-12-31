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

function requestWithStream(body: ReadableStream<Uint8Array>): Request {
  return {
    headers: new Headers({ 'Content-Type': 'application/json' }),
    body
  } as unknown as Request;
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

test('analyze handler cancels a streamed body as soon as it exceeds the byte limit', async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(MAX_ANALYZE_BODY_BYTES + 1)); },
    cancel() { cancelled = true; }
  });

  const response = await createAnalyzePostHandler()(requestWithStream(body));

  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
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

test('analyze handler gives malformed JSON a distinct safe 400 response', async () => {
  const response = await createAnalyzePostHandler()(requestWithBody('{'));

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: 'The request body must contain valid JSON.'
  });
});

test('analyze handler rejects invalid payload shapes without calling the analyzer', async () => {
  let called = false;
  const handler = createAnalyzePostHandler(async () => {
    called = true;
    throw new Error('The analyzer should not run for invalid payloads.');
  });

  for (const payload of ['null', '[]', '{}', '{"request":42}']) {
    const response = await handler(requestWithBody(payload));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'Send a JSON object with a string "request" field.'
    });
  }
  assert.equal(called, false);
});

test('analyze handler returns a safe 400 when the request stream fails', async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.error(new Error('private stream detail')); }
  });
  const response = await createAnalyzePostHandler()(requestWithStream(body));
  const result = await response.json();

  assert.equal(response.status, 400);
  assert.deepEqual(result, { error: 'Could not read the request body. Please retry.' });
  assert.doesNotMatch(JSON.stringify(result), /private stream detail/);
});

test('analyze handler cancels a request body that does not finish before the read deadline', async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } });
  const handler = createAnalyzePostHandler(async () => {
    throw new Error('The analyzer should not run after a request-read timeout.');
  }, 10);

  const response = await handler(requestWithStream(body));

  assert.equal(response.status, 408);
  assert.deepEqual(await response.json(), {
    error: 'The request body took too long to arrive. Please retry.'
  });
  assert.equal(cancelled, true);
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
