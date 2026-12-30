// Run with: npm run standalone   (writes standalone/BriefReady.html)
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';

const { outputFiles } = await build({
  entryPoints: ['standalone/entry.tsx'], bundle: true, minify: true, write: false, outdir: 'out',
  jsx: 'automatic', charset: 'utf8', tsconfig: 'tsconfig.json', loader: { '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' }
});
const file = ext => outputFiles.find(f => f.path.endsWith(ext)).text;
const js = file('.js').replace(/<\/script/gi, '<\\/script');
writeFileSync('standalone/BriefReady.html', `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BriefReady: turn vague requests into clear briefs</title>
<style>${file('.css')}</style>
</head>
<body>
<div id="root"></div>
<noscript>BriefReady needs JavaScript to run.</noscript>
<script>${js}</script>
</body>
</html>
`);
