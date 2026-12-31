import { createAnalyzePostHandler } from '@/lib/api/analyzeHandler';

export const runtime = 'nodejs';
export const maxDuration = 30;

const handleAnalyzePost = createAnalyzePostHandler();

export async function POST(req: Request) {
  const response = await handleAnalyzePost(req);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
