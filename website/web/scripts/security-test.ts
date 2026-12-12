/**
 * scripts/security-test.ts — automated security checks.    Run: npm run test:security
 * (the npm script builds the site first, because some checks look at the built files in site/)
 *
 *  1. Static code checks    – no innerHTML/eval/inline handlers/inline styles, safe external links,
 *                             no private sheet URL or private fields shipped to the browser.
 *  2. Header config checks  – vercel.json, netlify.toml and site/_headers all carry the same strict headers.
 *  3. Content checks        – the landing "Find" section links, live count and coming-soon chips are right.
 *  4. API unit tests        – handleSuggest() against XSS, formula injection, oversized, malformed, honeypot,
 *                             too-fast, wrong origin/method/content-type, unknown keys, rate limit.
 *  5. HTTP tests            – boots the dev server on the built site and checks real responses + headers.
 *  6. Function bundles      – the Vercel and Netlify entry files still compile with esbuild.
 */
import { readFileSync, readdirSync, statSync, existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { build as esbuild } from 'esbuild';
import { SECURITY_HEADERS } from '../src/config/headers';
import { COMING_SOON_CITIES, LIVE_CITIES } from '../src/config/site';
import { clientIp, handleSuggest, neutralise, type SuggestResponse } from '../src/server/suggest-core';
import type { GymsFile } from '../src/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_DIR = join(ROOT, 'site');
let pass = 0, fail = 0;
const ok = (cond: unknown, name: string): void => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };
const walk = (d: string): string[] => readdirSync(d).flatMap(f => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? (['node_modules', '.git'].includes(f) ? [] : walk(p)) : [p];
});
const read = (f: string): string => readFileSync(f, 'utf8');
const files = walk(ROOT);
const built = walk(SITE_DIR);
const siteHtml = built.filter(f => f.endsWith('.html'));
const siteJs = built.filter(f => f.endsWith('.js'));
const srcClient = walk(join(ROOT, 'src/client')).filter(f => f.endsWith('.ts'));
// everything a visitor can download
const shipped = built.filter(f => /\.(html|js|css|json|webmanifest)$/.test(f));

console.log('\n1. Static code checks');
ok(siteJs.length >= 3, 'site/ has been built (js bundles exist)');
ok([...srcClient, ...siteJs].every(f => !/\.innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/.test(read(f))), 'no innerHTML / document.write / eval in browser code (source and built)');
ok(siteHtml.every(f => !/\son[a-z]+\s*=/i.test(read(f))), 'no inline event handlers in HTML');
ok(siteHtml.every(f => !/\sstyle\s*=/i.test(read(f))), 'no inline style attributes (CSP style-src self)');
ok(siteHtml.every(f => !/<script(?![^>]*\bsrc=)[^>]*>/i.test(read(f))), 'no inline <script> blocks');
ok(siteHtml.every(f => (read(f).match(/<a [^>]*target="_blank"[^>]*>/g) ?? []).every(a => /rel="noopener noreferrer"/.test(a))), 'every target=_blank link has rel="noopener noreferrer"');
ok(shipped.every(f => !/https?:\/\/(fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg|jsdelivr)/.test(read(f))), 'no third-party scripts/fonts (all self-hosted)');
ok(shipped.every(f => !/docs\.google\.com\/spreadsheets|\b1[A-Za-z0-9_-]{40,}\b/.test(read(f))), 'raw Google Sheet link/ID not present in shipped files');
ok(shipped.every(f => !/__PREVIEW__|__PREVIEW_DATA__|__PREVIEW_IMAGES__/.test(read(f))), 'single-file-preview switches are compiled out of the real site');
const gyms = JSON.parse(read(join(ROOT, 'data/gyms.json'))) as GymsFile;
const allowedKeys = new Set(['id', 'name', 'area', 'address', 'hours', 'link', 'city', 'img', 'tags']);
ok(gyms.gyms.every(g => Object.keys(g).every(k => allowedKeys.has(k))), 'gyms.json contains only allow-listed fields');
ok(!/password|passkey|upi|gstin|owner|manager|"phone"|price|payout|bank account/i.test(JSON.stringify(gyms.gyms)), 'gyms.json has no private data (phone/owner/price/bank/passwords)');
ok(gyms.gyms.every(g => /^https:\/\/(maps\.google\.com\/\?cid=\d+|www\.google\.com\/maps\/)/.test(g.link)), 'all gym links are https Google Maps URLs');
ok(JSON.stringify(read(join(SITE_DIR, 'index.html'))).length > 0 && !/₹\s?\d[\d,]*\s*(\/|per)\s*(month|mo)\b/i.test(read(join(SITE_DIR, 'find-gym.html'))), 'no gym prices on the find page');
ok(!files.some(f => f.endsWith('.csv')), 'no raw CSV export inside the project');
ok(!files.some(f => /(^|\/)\.env$/.test(f)), 'no .env file committed');

console.log('\n2. Security header config');
const vercel = JSON.parse(read(join(ROOT, 'vercel.json'))) as { headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>; outputDirectory: string; buildCommand: string };
const vh = Object.fromEntries((vercel.headers.find(x => x.source === '/(.*)')?.headers ?? []).map(x => [x.key, x.value]));
const toml = read(join(ROOT, 'netlify.toml'));
const hdrs = read(join(SITE_DIR, '_headers'));
for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
  ok(vh[k] === v && toml.includes(`${k} = ${JSON.stringify(v)}`) && hdrs.includes(`${k}: ${v}`), `${k} set identically in vercel.json, netlify.toml, _headers`);
}
ok(/frame-ancestors 'none'/.test(SECURITY_HEADERS['Content-Security-Policy'] ?? '') && !/unsafe-inline|unsafe-eval/.test(SECURITY_HEADERS['Content-Security-Policy'] ?? ''), "CSP: frame-ancestors 'none', no unsafe-inline/unsafe-eval");
ok(vercel.outputDirectory === 'site' && vercel.buildCommand === 'npm run build' && /publish = "site"/.test(toml) && /command = "npm run build"/.test(toml), 'Vercel + Netlify both run `npm run build` and publish site/');

console.log('\n3. Landing "Find a partner gym" section');
const landing = read(join(SITE_DIR, 'index.html'));
const liveCount = gyms.gyms.filter(g => g.city === LIVE_CITIES[0]?.key).length;
ok(new RegExp(`Live in ${LIVE_CITIES[0]?.label} · ${liveCount} partner gyms`).test(landing), `live line shows the real count from gyms.json (${liveCount})`);
ok(landing.includes('href="/find-gym#search"') && landing.includes('href="/find-gym?suggest=1"'), 'search bar → /find-gym#search and "Suggest it" → /find-gym?suggest=1');
ok(COMING_SOON_CITIES.every(c => landing.includes(`href="/find-gym?q=${encodeURIComponent(c)}"`)), `every coming-soon chip links to /find-gym?q=City (${COMING_SOON_CITIES.join(', ')})`);
ok(!/mini-search|mini-q|Travelling\?/.test(landing), 'old travelling mini-search is gone');
ok(/Where can I use credits\?/.test(landing) && /Gyms in other cities/.test(landing), 'credits for other cities still explained (tile + FAQ)');
ok(!/unused days become credits, not waste/i.test(landing.split('id="find-cta-title"')[1]?.split('</section>')[0] ?? ''), 'find section no longer repeats the credits line');

console.log('\n4. /api/suggest unit tests');
const ORIGIN = 'https://zonofit.com';
const env = { ALLOWED_ORIGINS: ORIGIN, SUGGEST_DEV_LOG: join(ROOT, '.security-test.jsonl') };
rmSync(env.SUGGEST_DEV_LOG, { force: true });
let ipN = 0;
type Payload = Record<string, unknown>;
const good = (): Payload => ({ gymName: 'Gold Gym', area: 'Jaipur', name: 'Riya', contact: '9876543210', consent: true, website: '', t: 6000 });
interface CallOpts { origin?: string; method?: string; type?: string; ip?: string; raw?: string }
const call = (body: unknown, { origin = ORIGIN, method = 'POST', type = 'application/json', ip, raw }: CallOpts = {}): Promise<SuggestResponse> => handleSuggest({
  method, ip: ip ?? `10.0.0.${++ipN}`,
  headers: { origin, 'content-type': type, 'content-length': String((raw ?? JSON.stringify(body)).length) },
  rawBody: raw ?? JSON.stringify(body),
}, env);
const saved = (): string[] => (existsSync(env.SUGGEST_DEV_LOG) ? read(env.SUGGEST_DEV_LOG).trim().split('\n').filter(Boolean) : []);
const lastSaved = (): Record<string, string> => JSON.parse(saved().at(-1) ?? '{}') as Record<string, string>;

let r = await call(good()); ok(r.status === 200 && (JSON.parse(r.body) as { ok: boolean }).ok === true && saved().length === 1, 'valid suggestion → 200 and saved');
ok(!/Gold Gym|Riya|9876543210/.test(r.body), 'response does not echo any submitted data');
ok(lastSaved().contact === 'Phone 9876543210', 'phone stored as "Phone …" (never starts with + )');
r = await call({ ...good(), contact: '@riya.fit' }); ok(r.status === 200 && lastSaved().contact === 'Instagram riya.fit', 'Instagram handle stored without leading @');
for (const [name, payload] of [
  ['<script> tag', '<script>alert(1)</script>'], ['img onerror', '<img src=x onerror=alert(1)>'], ['quote breakout', '"><svg/onload=alert(1)>'],
  ['javascript: URL', 'javascript:alert(1)'], ['formula =HYPERLINK', '=HYPERLINK("http://evil.tld","x")'], ['formula +cmd', '+cmd|calc'],
  ['formula @SUM', '@SUM(1+1)*cmd'], ['template ${}', '${7*7}'], ['SQL-ish', "x'; DROP TABLE gyms;--"], ['null byte', 'Gym\u0000Name'],
] as const) {
  r = await call({ ...good(), gymName: payload }); ok(r.status === 422, `rejects ${name} in gymName (422)`);
}
r = await call({ ...good(), gymName: '-Gym Zone' }); ok(r.status === 200 && lastSaved().gymName === "'-Gym Zone", 'leading "-" accepted but neutralised with apostrophe for Sheets');
ok(neutralise('=1+1') === "'=1+1" && neutralise('@x') === "'@x" && neutralise('+1') === "'+1" && neutralise('\tx') === "'\tx", 'neutralise() prefixes = + - @ TAB');
r = await call({ ...good(), contact: '=cmd|calc' }); ok(r.status === 422, 'rejects formula in contact');
r = await call({ ...good(), name: 'A'.repeat(61) }); ok(r.status === 422, 'rejects name > 60 chars');
r = await call({ ...good(), gymName: 'A'.repeat(81) }); ok(r.status === 422, 'rejects gymName > 80 chars');
r = await call({ ...good(), gymName: ['array'] }); ok(r.status === 422, 'rejects wrong types (array)');
r = await call({ ...good(), gymName: { $gt: '' } }); ok(r.status === 422, 'rejects wrong types (object)');
r = await call({ ...good(), consent: 'true' }); ok(r.status === 422, 'rejects consent that is not boolean true');
r = await call({ ...good(), isAdmin: true }); ok(r.status === 422, 'rejects unknown fields');
r = await call(null, { raw: '{"__proto__": {"polluted": 1}, "constructor": "x", "gymName": "Gold Gym", "area": "Jaipur", "consent": true, "website": "", "t": 6000}' });
ok(r.status === 422 && ({} as Record<string, unknown>).polluted === undefined, 'prototype-pollution keys rejected');
r = await call(null, { raw: '{"gymName": "x",' }); ok(r.status === 400, 'malformed JSON → 400');
r = await call(null, { raw: 'null' }); ok(r.status === 200 || r.status === 422, 'JSON null handled without crash');
r = await call(null, { raw: '"string"' }); ok([200, 422].includes(r.status), 'JSON string handled without crash');
r = await call(null, { raw: JSON.stringify({ ...good(), name: 'x'.repeat(5000) }) }); ok(r.status === 413, 'oversized payload (>4 KB) → 413');
const n0 = saved().length;
r = await call({ ...good(), website: 'http://spam.tld' }); ok(r.status === 200 && saved().length === n0, 'honeypot filled → fake 200, not saved');
r = await call({ ...good(), t: 300 }); ok(r.status === 200 && saved().length === n0, 'submitted in 0.3 s → fake 200, not saved');
r = await call({ ...good(), t: 'NaN' }); ok(r.status === 200 && saved().length === n0, 'missing/invalid timer → not saved');
r = await call(good(), { origin: 'https://evil.tld' }); ok(r.status === 403 && !r.headers['Access-Control-Allow-Origin'], 'foreign Origin → 403, no CORS allow header');
r = await call(good(), { origin: '' }); ok(r.status === 403, 'missing Origin (curl/bot) → 403');
r = await call(good(), { origin: 'https://zonofit.com.evil.tld' }); ok(r.status === 403, 'look-alike origin → 403');
r = await call(good(), { method: 'GET' }); ok(r.status === 405, 'GET → 405');
r = await call(good(), { method: 'PUT' }); ok(r.status === 405, 'PUT → 405');
r = await call(good(), { type: 'text/plain' }); ok(r.status === 415, 'text/plain (CSRF-style simple request) → 415');
r = await call(good(), { type: 'application/x-www-form-urlencoded' }); ok(r.status === 415, 'form-encoded → 415');
r = await call(good(), { method: 'OPTIONS' }); ok(r.status === 204 && r.headers['Access-Control-Allow-Origin'] === ORIGIN, 'CORS preflight allowed only for site origin');
const statuses: number[] = [];
for (let i = 0; i < 8; i++) statuses.push((await call(good(), { ip: '203.0.113.9' })).status);
ok(statuses.slice(0, 5).every(s => s === 200) && statuses.slice(5).every(s => s === 429), `rate limit: 5 OK then 429 (${statuses.join(',')})`);
r = await call(good(), { ip: '203.0.113.9' }); ok(r.headers['Retry-After'] === '600', '429 includes Retry-After');
const errBodies = [await call(null, { raw: '{' }), await call({ ...good(), gymName: '<b>' })].map(x => x.body);
ok(errBodies.every(b => !/stack|Error:|at |\.mjs|\.ts/.test(b)), 'error responses are generic (no stack traces)');
ok(statSync(env.SUGGEST_DEV_LOG).size > 0 && !read(env.SUGGEST_DEV_LOG).includes('<'), 'nothing with "<" ever reached storage');
const noBackend = await handleSuggest({ method: 'POST', ip: '1.2.3.4', headers: { origin: ORIGIN, 'content-type': 'application/json' }, rawBody: JSON.stringify(good()) }, { ALLOWED_ORIGINS: ORIGIN });
ok(noBackend.status === 502 && !/APPS_SCRIPT/.test(noBackend.body), 'missing backend config → generic 502, no env names leaked');
ok(clientIp({ 'x-real-ip': '', 'x-forwarded-for': '203.0.113.1, 10.0.0.1' }, '1.2.3.4') === '203.0.113.1', 'clientIp skips empty headers and picks left-most x-forwarded-for');
ok(clientIp({ 'cf-connecting-ip': '198.51.100.7' }, '1.2.3.4') === '198.51.100.7', 'clientIp reads cf-connecting-ip');
ok(clientIp({}, '1.2.3.4') === '1.2.3.4', 'clientIp uses fallback when proxy headers are absent');
{
  const received: Array<Record<string, unknown>> = [];
  const apiSrv = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>(resolveListen => apiSrv.listen(0, '127.0.0.1', () => resolveListen()));
  try {
    const addr = apiSrv.address() as { port: number };
    const apiRes = await handleSuggest(
      { method: 'POST', ip: '1.2.3.5', headers: { origin: ORIGIN, 'content-type': 'application/json' }, rawBody: JSON.stringify(good()) },
      { ALLOWED_ORIGINS: ORIGIN, SUGGEST_API_URL: `http://127.0.0.1:${addr.port}/api/feedback/gym-suggestion` },
    );
    ok(apiRes.status === 200 && received.length === 1 && received[0]?.gymName === 'Gold Gym' && received[0]?.consent === true, 'SUGGEST_API_URL fallback saves suggestion when Apps Script is unset');
  } finally {
    await new Promise<void>(resolveClose => apiSrv.close(() => resolveClose()));
  }
}
rmSync(env.SUGGEST_DEV_LOG, { force: true });

console.log('\n5. HTTP tests (dev server)');
const PORT = 5199;
const srv = spawn(process.execPath, ['--import', 'tsx', join(ROOT, 'scripts/dev-server.ts')], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), ZF_NO_BUILD: '1', SUGGEST_DEV_LOG: join(ROOT, '.security-test.jsonl') }, stdio: 'ignore' });
const B = `http://localhost:${PORT}`;
for (let i = 0; i < 40; i++) { try { await fetch(B + '/'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
try {
  for (const path of ['/', '/find-gym', '/data/gyms.json', '/does-not-exist']) {
    const res = await fetch(B + path);
    ok(res.headers.get('content-security-policy')?.includes("default-src 'self'") && res.headers.get('x-frame-options') === 'DENY' && res.headers.get('x-content-type-options') === 'nosniff', `${path} → ${res.status} with CSP, XFO, nosniff`);
  }
  for (const path of ['/scripts/build.ts', '/src/server/suggest-core.ts', '/_headers', '/.env.example', '/%2e%2e/%2e%2e/etc/passwd', '/package.json']) {
    const res = await fetch(B + path); ok(res.status === 404, `${path} not served (404)`);
  }
  const post = (body: unknown, origin = B): Promise<Response> => fetch(B + '/api/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
  let res = await post({ ...good(), name: 'y'.repeat(20000) });
  ok(res.status === 413, 'HTTP: 20 KB body → 413');
  res = await post(good(), 'https://evil.tld');
  ok(res.status === 403, 'HTTP: cross-origin POST → 403');
  const burst = await Promise.all(Array.from({ length: 12 }, () => post(good()).then(x => x.status)));
  ok(burst.filter(s => s === 429).length >= 7, `HTTP: 12 rapid submits → ${burst.filter(s => s === 200).length} saved, ${burst.filter(s => s === 429).length} rate-limited`);
} finally { srv.kill(); rmSync(join(ROOT, '.security-test.jsonl'), { force: true }); }

console.log('\n6. Serverless entry files compile');
for (const entry of ['api/suggest.ts', 'netlify/functions/suggest.ts']) {
  try {
    await esbuild({ entryPoints: [join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent' });
    ok(true, `${entry} bundles with esbuild (imports resolve)`);
  } catch (e) { ok(false, `${entry} bundles with esbuild: ${e instanceof Error ? e.message : e}`); }
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
