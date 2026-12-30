import { NextResponse } from 'next/server';
import { analyzeRequest } from '@/lib/ai/analyzeRequest';

export const runtime = 'nodejs';
export const maxDuration = 30;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const request = typeof body?.request === 'string' ? body.request.trim() : '';
  if (request.length < 12) return fail('Enter a client request of at least 12 characters.', 400);
  if (request.length > 6000) return fail('Keep the request under 6,000 characters.', 400);
  try {
    return NextResponse.json(await analyzeRequest(request));
  } catch (error) {
    console.error(error);
    return fail('The analysis failed. Your text is still here, so try again.', 500);
  }
}
