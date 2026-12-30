import { NextResponse } from 'next/server';
import { analyzeRequest } from '@/lib/ai/analyzeRequest';
import type { AnalysisResult } from '@/lib/schemas/briefSchema';

export const MAX_ANALYZE_BODY_BYTES = 64 * 1024;
const MIN_REQUEST_LENGTH = 12;
const MAX_REQUEST_LENGTH = 6000;

class RequestBodyTooLargeError extends Error {}

type Analyzer = (request: string) => Promise<AnalysisResult>;

function fail(error: string, status: number): Response {
  return NextResponse.json({ error }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Read at most 64 KiB before parsing JSON so oversized bodies are rejected before buffering them all. */
async function readJsonBody(req: Request): Promise<unknown> {
  const contentLength = req.headers.get('content-length');
  if (contentLength && /^\d+$/.test(contentLength) && BigInt(contentLength) > BigInt(MAX_ANALYZE_BODY_BYTES)) {
    try { await req.body?.cancel(); } catch { /* best-effort cleanup for a rejected request */ }
    throw new RequestBodyTooLargeError();
  }

  const reader = req.body?.getReader();
  if (!reader) throw new SyntaxError('Missing request body');

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_ANALYZE_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new RequestBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
}

/** Create the route handler with an injectable analyzer so exceptional paths can be tested offline. */
export function createAnalyzePostHandler(analyzer: Analyzer = analyzeRequest) {
  return async function handleAnalyzePost(req: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) {
        return fail('The request body exceeds the 64 KiB limit.', 413);
      }
      return fail('Enter a client request of at least 12 characters.', 400);
    }

    const request = isRecord(body) && typeof body.request === 'string' ? body.request.trim() : '';
    if (request.length < MIN_REQUEST_LENGTH) return fail('Enter a client request of at least 12 characters.', 400);
    if (request.length > MAX_REQUEST_LENGTH) return fail('Keep the request under 6,000 characters.', 400);

    try {
      return NextResponse.json(await analyzer(request));
    } catch (error) {
      console.error(error);
      return fail('The analysis failed. Your text is still here, so try again.', 500);
    }
  };
}
