import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const configUrl = pathToFileURL(resolve(process.cwd(), 'next.config.mjs')).href;

type HeaderConfig = { source: string; headers: Array<{ key: string; value: string }> };

function configuredHeaders(vercel?: string): HeaderConfig[] {
  const env = { ...process.env };
  if (vercel === undefined) delete env.VERCEL;
  else env.VERCEL = vercel;

  const script = `import config from ${JSON.stringify(configUrl)}; console.log(JSON.stringify(await config.headers()));`;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(),
    env,
    encoding: 'utf8'
  });
  return JSON.parse(output) as HeaderConfig[];
}

test('security header configuration preserves the existing application-wide policies', () => {
  const [route] = configuredHeaders(undefined);
  assert.equal(route.source, '/:path*');
  const headers = new Map(route.headers.map(({ key, value }) => [key.toLowerCase(), value]));

  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(headers.get('x-frame-options'), 'DENY');
  assert.equal(headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=(), browsing-topics=()');
  assert.equal(headers.has('strict-transport-security'), false);
});

test('HSTS is enabled only for Vercel deployments', () => {
  const [vercelRoute] = configuredHeaders('1');
  const vercelHeaders = new Map(vercelRoute.headers.map(({ key, value }) => [key.toLowerCase(), value]));
  assert.equal(vercelHeaders.get('strict-transport-security'), 'max-age=31536000');

  const [otherRoute] = configuredHeaders('0');
  const otherHeaders = new Map(otherRoute.headers.map(({ key, value }) => [key.toLowerCase(), value]));
  assert.equal(otherHeaders.has('strict-transport-security'), false);
});
