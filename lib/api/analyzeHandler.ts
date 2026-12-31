import { NextResponse } from 'next/server';
import { analyzeRequest } from '@/lib/ai/analyzeRequest';
import type { AnalysisResult } from '@/lib/schemas/briefSchema';

export const MAX_ANALYZE_BODY_BYTES = 64 * 1024;
export const MAX_ANALYZE_BODY_READ_MS = 3_000;
const MIN_REQUEST_LENGTH = 12;
const MAX_REQUEST_LENGTH = 6000;

class RequestBodyTooLargeError extends Error {}
class RequestBodyReadTimeoutError extends Error {}
class RequestBodyReadError extends Error {}
class MalformedJsonBodyError extends Error {}

type Analyzer = (request: string) => Promise<AnalysisResult>;
type BodyReader = ReadableStreamDefaultReader<Uint8Array>;
type BodyReadResult = ReadableStreamReadResult<Uint8Array>;

function fail(error: string, status: number): Response {
  return NextResponse.json({ error }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function releaseReader(reader: BodyReader): void {
  try { reader.releaseLock(); } catch { /* A pending read will release it after cancellation settles. */ }
}

/** Read at most 64 KiB and stop waiting after a bounded request-body deadline. */
async function readJsonBody(req: Request, timeoutMs: number): Promise<unknown> {
  const contentLength = req.headers.get('content-length');
  if (contentLength && /^\d+$/.test(contentLength) && BigInt(contentLength) > BigInt(MAX_ANALYZE_BODY_BYTES)) {
    try {
      const cancellation = req.body?.cancel();
      void cancellation?.catch(() => undefined);
    } catch { /* best-effort cleanup for a rejected request */ }
    throw new RequestBodyTooLargeError();
  }

  if (!req.body) throw new MalformedJsonBodyError();

  let reader: BodyReader;
  try {
    reader = req.body.getReader();
  } catch {
    throw new RequestBodyReadError();
  }

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  let pendingRead: Promise<BodyReadResult> | null = null;
  let cancelBody = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new RequestBodyReadTimeoutError()), timeoutMs);
  });

  try {
    while (true) {
      pendingRead = reader.read();
      let result: BodyReadResult;
      try {
        result = await Promise.race([pendingRead, deadline]);
      } catch (error) {
        if (error instanceof RequestBodyReadTimeoutError) {
          cancelBody = true;
          throw error;
        }
        pendingRead = null;
        throw new RequestBodyReadError();
      }
      pendingRead = null;
      if (result.done) break;
      byteLength += result.value.byteLength;
      if (byteLength > MAX_ANALYZE_BODY_BYTES) {
        cancelBody = true;
        throw new RequestBodyTooLargeError();
      }
      chunks.push(result.value);
    }
  } catch (error) {
    if (
      error instanceof RequestBodyTooLargeError ||
      error instanceof RequestBodyReadTimeoutError ||
      error instanceof RequestBodyReadError
    ) throw error;
    throw new RequestBodyReadError();
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (pendingRead) {
      cancelBody = true;
    }
    if (cancelBody) {
      try {
        void reader.cancel().catch(() => undefined);
      } catch { /* best-effort cleanup after a timeout or oversized body */ }
    }
    if (pendingRead) {
      void pendingRead.then(() => releaseReader(reader), () => releaseReader(reader));
    } else {
      releaseReader(reader);
    }
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new MalformedJsonBodyError();
  }
}

/** Create the route handler with injectable analyzer and timeout for deterministic offline tests. */
export function createAnalyzePostHandler(
  analyzer: Analyzer = analyzeRequest,
  bodyReadTimeoutMs = MAX_ANALYZE_BODY_READ_MS
) {
  return async function handleAnalyzePost(req: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await readJsonBody(req, bodyReadTimeoutMs);
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) {
        return fail('The request body exceeds the 64 KiB limit.', 413);
      }
      if (error instanceof RequestBodyReadTimeoutError) {
        return fail('The request body took too long to arrive. Please retry.', 408);
      }
      if (error instanceof RequestBodyReadError) {
        return fail('Could not read the request body. Please retry.', 400);
      }
      if (error instanceof MalformedJsonBodyError) {
        return fail('The request body must contain valid JSON.', 400);
      }
      return fail('The request body could not be processed.', 400);
    }

    if (!isRecord(body) || typeof body.request !== 'string') {
      return fail('Send a JSON object with a string "request" field.', 400);
    }

    const request = body.request.trim();
    if (request.length < MIN_REQUEST_LENGTH) return fail('Enter a client request of at least 12 characters.', 400);
    if (request.length > MAX_REQUEST_LENGTH) return fail('Keep the request under 6,000 characters.', 400);

    try {
      return NextResponse.json(await analyzer(request));
    } catch {
      console.error('Analyze request failed', { event: 'analyze_request_failed' });
      return fail('The analysis failed. Your text is still here, so try again.', 500);
    }
  };
}
