import { briefSchema, type AnalysisResult } from '@/lib/schemas/briefSchema';

const NETWORK_ERROR = 'Could not reach the server. Your text is still here, so try again.';
const INVALID_RESPONSE_ERROR = 'The server returned an invalid response. Your text is still here, so try again.';
const ANALYSIS_ERROR = 'The analysis failed. Your text is still here, so try again.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Submit a request and turn transport/protocol failures into stable user-facing messages. */
export async function submitAnalysis(request: string, fetcher: typeof fetch = fetch): Promise<AnalysisResult> {
  let response: Response;
  try {
    response = await fetcher('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request })
    });
  } catch {
    throw new Error(NETWORK_ERROR);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(INVALID_RESPONSE_ERROR);
  }

  if (!response.ok) {
    if (isRecord(payload) && typeof payload.error === 'string' && payload.error.trim()) {
      throw new Error(payload.error);
    }
    throw new Error(ANALYSIS_ERROR);
  }

  if (!isRecord(payload) || (payload.mode !== 'gemini' && payload.mode !== 'fallback')) {
    throw new Error(INVALID_RESPONSE_ERROR);
  }
  if (payload.notice !== undefined && typeof payload.notice !== 'string') {
    throw new Error(INVALID_RESPONSE_ERROR);
  }

  const data = briefSchema.safeParse(payload.data);
  if (!data.success) throw new Error(INVALID_RESPONSE_ERROR);

  return {
    data: data.data,
    mode: payload.mode,
    ...(typeof payload.notice === 'string' ? { notice: payload.notice } : {})
  };
}
