/**
 * config/headers.ts — the ONE place that defines our security headers.
 *
 *  - scripts/build.ts      writes them into site/_headers (Netlify / Cloudflare Pages).
 *  - scripts/sync-hosting.ts copies them into vercel.json and netlify.toml (run: npm run sync-hosting).
 *  - scripts/dev-server.ts sends them when you run `npm run dev`.
 *  - scripts/security-test.ts checks all of the above still match.
 *
 * Why so strict? The CSP says "only run scripts/styles/fonts that come from our own site", which blocks
 * almost every kind of injected-code attack. That is why the site has no inline <script>, style="" or onclick.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://api.zonofit.com",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "manifest-src 'self'",
  'upgrade-insecure-requests',
].join('; ');

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** Caching rules (path pattern → Cache-Control). Images/fonts never change name, so cache for a year. */
export const CACHE_RULES: Array<{ vercel: string; netlify: string; value: string }> = [
  { vercel: '/assets/(.*)', netlify: '/assets/*', value: 'public, max-age=31536000, immutable' },
  { vercel: '/(css|js)/(.*)', netlify: '/css/*', value: 'public, max-age=86400, must-revalidate' },
  { vercel: '/data/(.*)', netlify: '/data/*', value: 'public, max-age=300, must-revalidate' },
];
