import { createAnalyzePostHandler } from '@/lib/api/analyzeHandler';

export const runtime = 'nodejs';
export const maxDuration = 30;

const handleAnalyzePost = createAnalyzePostHandler();

export async function POST(req: Request) {
  return handleAnalyzePost(req);
}
