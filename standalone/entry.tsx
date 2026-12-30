// Single-file build: the same interface, with the built-in rules running in the browser.
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/source-sans-3';
import '../app/globals.css';
import BriefReady from '../components/BriefReady';
import { fallbackAnalysis } from '../lib/ai/fallbackAnalysis';
import { briefSchema } from '../lib/schemas/briefSchema';

window.fetch = async (_url, init) => {
  const request = String(JSON.parse(String(init?.body)).request).trim();
  return new Response(JSON.stringify({ data: briefSchema.parse(fallbackAnalysis(request)), mode: 'fallback' }));
};
createRoot(document.getElementById('root')!).render(<BriefReady offline />);
