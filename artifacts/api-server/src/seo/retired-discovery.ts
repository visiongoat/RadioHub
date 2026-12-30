import type { RequestHandler } from 'express';
import { isRetiredDiscoveryPage, removedPageCopy } from '@workspace/seo-shared/retired-pages';

// Direct navigation must work before the SPA loads and with scripts disabled.
export function removedPageHtml(path: string, status: 404 | 410 = 410): string {
  const { lang, dir, title, description, back, home } = removedPageCopy(path, status);
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, follow">
  <meta name="theme-color" content="#0e0e0e">
  <title>${status} – ${title} | MegaRadio</title>
  <link rel="icon" href="/apple-touch-icon.png">
  <style>
    @font-face{font-family:Ubuntu;src:url(/fonts/ubuntu-400.woff2) format("woff2");font-display:swap}
    @font-face{font-family:Ubuntu;src:url(/fonts/ubuntu-700.woff2) format("woff2");font-weight:700;font-display:swap}
    body{margin:0;background:#0e0e0e;color:#fff;font:1rem/1.6 Ubuntu,system-ui,sans-serif}
    main{min-height:100vh;min-height:100svh;display:grid;place-items:center;text-align:center}
    section{max-width:34rem;padding:3rem 1.5rem}
    .brand{display:inline-flex;align-items:center;gap:.8rem;font-size:1.35rem}
    .brand img{border-radius:24%;box-shadow:0 6px 20px #ff419943}
    .status{margin-top:2rem;color:#ff4199;font-size:clamp(4.5rem,15vw,8rem);font-weight:700;line-height:1}
    h1{font-size:clamp(1.5rem,4vw,2.25rem);line-height:1.2;margin:1.25rem 0 0;text-wrap:balance}
    p{margin:.75rem auto 0;color:#b8b8b8;max-width:24rem;text-wrap:pretty}
    a{display:inline-block;margin-top:1.75rem;padding:.7rem 1.5rem;border-radius:3rem;background:#ff4199;color:#101010;text-decoration:none;font-size:.9rem;font-weight:700}
    a:hover{background:#ff70b4}a:focus-visible{outline:2px solid #ff4199;outline-offset:4px}
  </style>
</head>
<body><main><section>
  <div class="brand" dir="ltr"><img src="/apple-touch-icon.png" width="40" height="40" alt=""><span><b>mega</b>radio</span></div>
  <div class="status" aria-hidden="true">${status}</div>
  <h1>${title}</h1>
  <p>${description}</p>
  <a href="${home}">${back}</a>
</section></main></body>
</html>`;
}

// Run before locale redirects, slug lookups, SEO caches and the SPA fallback.
export const retiredDiscoveryPage: RequestHandler = (req, res, next) => {
  if (!isRetiredDiscoveryPage(req.path)) return next();
  res
    .status(410)
    .set({ 'X-Robots-Tag': 'noindex, follow', 'Cache-Control': 'no-store' })
    .type('html')
    .send(removedPageHtml(req.path));
};
