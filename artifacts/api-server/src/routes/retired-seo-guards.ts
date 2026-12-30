import type { Express, RequestHandler } from 'express';

// Old bookmarks and cached admin bundles may still call these paths. Keep
// operational reads, but never let retired tools write over Pages & SEO.
export function registerRetiredSeoGuards(app: Express, requireAdmin: RequestHandler) {
  const retired: RequestHandler = (_req, res) => {
    res.status(410).set('Cache-Control', 'no-store').json({ error: 'This admin tool has been retired.' });
  };
  app.use('/api/admin/gsc-inspection/oauth', requireAdmin, retired);
  app.use(
    [
      '/api/admin/url-translations',
      '/api/admin/country-language-mappings',
      '/api/admin/seo-metadata',
      '/api/admin/seo-translations',
      '/api/admin/semrush',
      '/api/admin/maintenance/genre-slug-cleanup',
      '/api/admin/maintenance/descriptions',
      '/api/admin/seo-noindex-recovery/apply',
      '/api/admin/sitemap/touch-stations',
      '/api/admin/indexnow',
      '/api/admin/gsc-inspection',
    ],
    requireAdmin,
    (req, res, next) => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
      return retired(req, res, next);
    },
  );
}
