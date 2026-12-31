import type { Express, RequestHandler } from 'express';

// Old bookmarks and cached admin bundles may still call these paths. Keep
// operational reads, but never let retired tools write over Pages & SEO.
export function registerRetiredSeoGuards(app: Express, requireAdmin: RequestHandler) {
  const retired: RequestHandler = (_req, res) => {
    res.status(410).set('Cache-Control', 'no-store').json({ error: 'This admin tool has been retired.' });
  };
  // Stale admin bundles must never start a bulk job or overwrite a review.
  app.use([
    '/api/admin/description-fill',
    '/api/admin/maintenance/descriptions',
    '/api/admin/stations/:id/generate-description',
    '/api/admin/stations/:id/refresh-description',
    '/api/admin/stations/clean-meta-descriptions',
    '/api/admin/stations/clear-skipped-flags',
    '/api/admin/stations/fix-missing-english',
    '/api/admin/stations/fix-translated-names',
    '/api/admin/stations/detect-translated-names',
    '/api/admin/stations/generate-bulk-descriptions',
    '/api/admin/stations/repair-description-gaps',
    '/api/admin/stations/repair-selected-descriptions',
    '/api/admin/stations/review-selected-description-repairs',
    '/api/admin/stations/description-job-status',
    '/api/admin/stations/description-job',
    '/api/admin/stations/description-coverage',
    '/api/admin/stations/recheck-tags-bulk',
    '/api/admin/stations/recheck-tags-job-cancel',
    '/api/admin/stations/recheck-tags-job-stream',
  ], requireAdmin, retired);
  app.use('/api/admin/gsc-inspection/oauth', requireAdmin, retired);
  app.use(
    [
      '/api/admin/url-translations',
      '/api/admin/country-language-mappings',
      '/api/admin/seo-metadata',
      '/api/admin/seo-translations',
      '/api/admin/semrush',
      '/api/admin/maintenance/genre-slug-cleanup',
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
