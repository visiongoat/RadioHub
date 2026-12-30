import type { RequestHandler } from 'express';
import { isRetiredDiscoveryPage } from '@workspace/seo-shared/retired-pages';

// Run before locale redirects, slug lookups, SEO caches and the SPA fallback.
export const retiredDiscoveryPage: RequestHandler = (req, res, next) => {
  if (!isRetiredDiscoveryPage(req.path)) return next();
  res
    .status(410)
    .set({ 'X-Robots-Tag': 'noindex, follow', 'Cache-Control': 'no-store' })
    .type('html')
    .send(
      '<!doctype html><meta charset="utf-8"><title>410 | MegaRadio</title><h1>410</h1><a href="/">MegaRadio</a>',
    );
};
