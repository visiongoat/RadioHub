import type { Express, Request, RequestHandler } from 'express';
import {
  ACTIVE_UI_LANGUAGES,
  isSafeStationDetailSlug,
  getStationCountryName,
  resolveStationMetaDescription,
  normalizeSeoTitleTags,
  SEO_LANGUAGES,
} from '@workspace/seo-shared/seo-config';
import {
  pageById,
  pageKey,
  pageTypes,
  validatePageCopy,
  type EditorState,
} from '@workspace/seo-shared/page-editor';
import { getAdminSetting, pgAdminSettings } from '../data/postgres-admin-settings-store';
import { allocateUniqueCatalogSlug } from '../data/postgres-slug-store';
import { getPostgresPool } from '../postgres-runtime';
import { performanceCache } from '../performance-cache';
import { buildLocalizedUrl } from '../seo/url-helpers';

const empty: EditorState = { revision: 0, draft: null, published: null };
const languages = SEO_LANGUAGES.filter((l) => ACTIVE_UI_LANGUAGES.includes(l.code)).map(({ code, name }) => ({
  code,
  name,
}));
const countrySql = `SELECT upper(trim(country_code)) AS code, min(country) AS name, count(*)::int AS count
  FROM stations WHERE trim(country_code) ~ '^[A-Za-z]{2}$' GROUP BY 1 ORDER BY 1`;

async function scope(req: Request) {
  const page = pageById(String(req.params.page));
  const language = String(req.params.language);
  const country = req.query.country ?? '';
  if (
    !page ||
    !ACTIVE_UI_LANGUAGES.includes(language) ||
    typeof country !== 'string' ||
    (country && (page[0] !== 'station' || !/^[A-Z]{2}$/.test(country)))
  )
    return;
  if (
    country &&
    !(
      await getPostgresPool().query('SELECT 1 FROM stations WHERE upper(trim(country_code))=$1 LIMIT 1', [
        country,
      ])
    ).rowCount
  )
    return;
  return { id: page[0], country, language, key: pageKey(page[0], language, country) };
}

const guarded =
  (handler: RequestHandler): RequestHandler =>
  async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      await handler(req, res, next);
    } catch (e: any) {
      if (e?.code === 'STALE_PAGE')
        res.status(409).json({ error: 'Another editor saved changes. Reload before saving.' });
      else res.status(503).json({ error: 'Page data unavailable. Try again.' });
    }
  };

export function registerPageEditorRoutes(app: Express, requireAdmin: RequestHandler) {
  app.get(
    '/api/admin/pages',
    requireAdmin,
    guarded(async (_req, res) => {
      const pool = getPostgresPool();
      const [translations, states, countries] = await Promise.all([
        performanceCache.getUrlTranslations(),
        pool.query(`SELECT key, value->>'draft' IS NOT NULL AS draft, value->>'published' IS NOT NULL AS published
        FROM admin_settings WHERE key LIKE 'page-seo:%'`),
        pool.query(countrySql),
      ]);
      const pages = pageTypes.map(([id, name, pattern]) => ({
        id,
        name,
        pattern,
        paths: Object.fromEntries(
          languages.map(({ code }) => [
            code,
            pattern === '/'
              ? '/' + code
              : buildLocalizedUrl(pattern, code, undefined, translations)
                  .replaceAll('%5B', '[')
                  .replaceAll('%5D', ']'),
          ]),
        ),
      }));
      res.json({ pages, languages, countries: countries.rows, states: states.rows });
    }),
  );

  const route = '/api/admin/pages/:page/:language';
  app.get(
    route,
    requireAdmin,
    guarded(async (req, res) => {
      const s = await scope(req);
      if (!s) return void res.status(400).json({ error: 'Invalid page, language or country.' });
      const record = await getAdminSetting(s.key);
      const inherited = s.country ? await getAdminSetting(pageKey(s.id, s.language)) : null;
      res.json({
        ...(record?.value ?? empty),
        inherited: inherited?.value?.published ?? null,
        updatedAt: record?.updatedAt,
        updatedBy: record?.updatedBy,
      });
    }),
  );

  app.put(
    route,
    requireAdmin,
    guarded(async (req, res) => {
      const s = await scope(req);
      const { action, revision, copy } = req.body ?? {};
      if (
        !s ||
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        !['save', 'publish', 'discard', 'reset'].includes(action)
      ) {
        return void res.status(400).json({ error: 'Invalid action or scope.' });
      }
      const current: EditorState = (await getAdminSetting(s.key))?.value ?? empty;
      if (revision !== current.revision)
        return void res.status(409).json({ error: 'Page changed. Reload before saving.' });
      const state = { ...current, revision: revision + 1 };
      try {
        if (action === 'save') state.draft = validatePageCopy(copy, s.id);
        if (action === 'publish') {
          if (!state.draft) throw Error('Save the draft first.');
          state.published = validatePageCopy(state.draft, s.id);
          state.draft = null;
        }
        if (action === 'discard') state.draft = null;
        if (action === 'reset') {
          state.published = null;
          state.draft = null;
        }
      } catch (e: any) {
        return void res.status(400).json({ error: e.message });
      }
      await pgAdminSettings().save({
        key: s.key,
        value: state,
        expectedRevision: revision,
        notifyPagePublication: action === 'publish' || action === 'reset',
        changedBy: (req.session as any)?.adminAuth?.username ?? null,
      });
      if (action === 'publish' || action === 'reset') performanceCache.clearSeoCaches();
      res.json(state);
    }),
  );

  // Use the real renderer, including indexability checks. No frontend or CDN
  // cache may serve a draft to a visitor.
  app.post(
    route + '/preview',
    requireAdmin,
    guarded(async (req, res) => {
      const s = await scope(req);
      if (!s) return void res.status(400).json({ error: 'Invalid scope.' });
      let copy;
      try {
        if (req.body?.mode !== 'current') copy = validatePageCopy(req.body?.copy, s.id);
      } catch (e: any) {
        return void res.status(400).json({ error: e.message });
      }
      const parts = pageById(s.id)![2].split('/');
      for (const [i, part] of parts.entries()) {
        if (!part.startsWith('[')) continue;
        const key = part.slice(1, -1);
        const value = req.body?.params?.[key];
        if (!isSafeStationDetailSlug(value) || value.length > 240 || /[<>]/.test(value)) {
          return void res.status(400).json({ error: 'Choose a valid sample ' + key + '.' });
        }
        parts[i] = value;
      }
      if (s.id === 'station') {
        const match = await getPostgresPool().query(
          "SELECT id FROM stations WHERE (slug=$1 OR (id=$1 AND slug ~ '^([a-z]|0-9)$')) AND ($2='' OR upper(trim(country_code))=$2) AND nullif(redirect_to_slug,'') IS NULL LIMIT 2",
          [parts[2], s.country],
        );
        if (match.rowCount !== 1)
          return void res.status(400).json({ error: 'Select a unique station in this scope.' });
      }
      const path =
        s.id === 'home'
          ? '/' + s.language
          : buildLocalizedUrl(
              parts.join('/'),
              s.language,
              undefined,
              await performanceCache.getUrlTranslations(),
            );
      const { SeoRenderer } = await import('../seo-renderer');
      const page = await new SeoRenderer().renderStaticPage(path, 'https://themegaradio.com', undefined, {
        id: s.id,
        copy,
      });
      const result = page.pageData as any;
      if (result?.notFound || result?.httpNotFound || result?.stationIsJunk || result?.stationDbError) {
        return void res.status(422).json({ error: 'This sample is unavailable. Try another one.' });
      }
      const {
        title,
        description,
        canonical,
        robots,
        ogTitle,
        ogDescription,
        ogImage,
        twitterTitle,
        twitterDescription,
        twitterImage,
        hreflangs,
      } = normalizeSeoTitleTags(page.seoTags);
      const sample = s.id === 'station' && result?.station;
      const stationInfo = sample
        ? {
            name: sample.name,
            country: getStationCountryName(sample, s.language),
            countryCode: sample.countryCode,
            source: resolveStationMetaDescription(sample, s.language, page.translations).source,
            overrides: result.stationOverrides,
          }
        : undefined;
      const image = ogImage || 'https://themegaradio.com/api/og-image';
      res.json({
        path,
        stationInfo,
        title,
        description,
        canonical,
        robots,
        ogTitle,
        ogDescription,
        ogImage: image,
        twitterTitle,
        twitterDescription,
        twitterImage: twitterImage || image,
        hreflangs,
        redirect: result?.redirectTo,
      });
    }),
  );

  // The picker does not need the URL audit's full-catalogue window and counts.
  app.get(
    '/api/admin/pages/station-samples',
    requireAdmin,
    guarded(async (req, res) => {
      const country = String(req.query.country ?? '');
      const q = String(req.query.q ?? '')
        .trim()
        .slice(0, 240);
      if (country && !/^[A-Z]{2}$/.test(country)) {
        return void res.status(400).json({ error: 'Invalid country.' });
      }
      const { rows } = await getPostgresPool().query(
        `SELECT id, name, CASE WHEN slug ~ '^([a-z]|0-9)$' THEN id ELSE slug END AS slug, upper(trim(country_code)) AS code
         FROM stations s WHERE nullif(slug,'') IS NOT NULL AND nullif(redirect_to_slug,'') IS NULL
           AND ($1 = '' OR upper(trim(country_code)) = $1)
           AND ($2 = '' OR position(lower($2) in lower(name)) > 0 OR position(lower($2) in lower(slug)) > 0 OR id=$2)
           AND NOT EXISTS (SELECT 1 FROM stations other WHERE other.slug=s.slug AND other.id<>s.id)
         ORDER BY (id=$2) DESC, (slug=$2) DESC, (lower(name)=lower($2)) DESC, name, id LIMIT 20`,
        [country, q],
      );
      res.json({ items: rows });
    }),
  );

  // Deliberately read-only. This report never allocates, changes or submits URLs.
  app.get(
    '/api/admin/station-urls/:id/suggestion',
    requireAdmin,
    guarded(async (req, res) => {
      const pool = getPostgresPool();
      const row = (
        await pool.query(
          `SELECT id,name,slug,redirect_to_slug,country_code AS "countryCode",state
      FROM stations WHERE id=$1`,
          [req.params.id],
        )
      ).rows[0];
      if (!row) return void res.status(404).json({ error: 'Station not found.' });
      // A snapshot only. No write lock or reservation is made for an inspection.
      const suggested = row.redirect_to_slug
        ? null
        : await allocateUniqueCatalogSlug(pool, 'stations', row.id, row.name, row);
      res.json({ current: row.slug, suggested });
    }),
  );

  app.get(
    '/api/admin/station-urls',
    requireAdmin,
    guarded(async (req, res) => {
      const q = String(req.query.q ?? '')
        .trim()
        .slice(0, 120);
      const country = String(req.query.country ?? '');
      const filter = String(req.query.filter ?? '');
      const page = Number(req.query.page ?? 1);
      if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 100000 ||
        (country && !/^[A-Z]{2}$/.test(country)) ||
        !['', 'review', 'legacy', 'missing', 'redirect', 'conflict', 'alias', 'ambiguous', 'broken', 'reserved'].includes(filter)
      ) {
        return void res.status(400).json({ error: 'Invalid station filter.' });
      }
      const limit = 20;
      const { rows } = await getPostgresPool().query(
        `
      WITH history AS (
        SELECT id, unnest(slug_aliases) AS address FROM stations
      ), unresolved AS (
        SELECT address FROM history WHERE nullif(address,'') IS NOT NULL
        GROUP BY address HAVING min(id)<>max(id)
        EXCEPT SELECT slug FROM stations
        EXCEPT SELECT alias FROM station_merge_aliases
        EXCEPT SELECT id FROM stations
        EXCEPT SELECT station_uuid FROM stations
      ), issues AS (
        SELECT id, array_agg(DISTINCT address ORDER BY address) AS ambiguous
        FROM history JOIN unresolved USING (address) GROUP BY id
      ), catalog AS (
        SELECT id, name, slug, slug_aliases AS aliases, upper(trim(country_code)) AS code, state,
          issues.ambiguous, coalesce(slug,'') ~ '^([a-z]|0-9)$' AS reserved,
          nullif(redirect_to_slug,'') IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM stations dest WHERE dest.slug=st.redirect_to_slug AND dest.id<>st.id
              AND dest.no_index IS FALSE AND nullif(dest.redirect_to_slug,'') IS NULL
          ) AS broken,
          redirect_to_slug AS target, no_index AS "noIndex",
          coalesce(slug,'') ~* '(^|-)[0-9a-f]{24}$' AS legacy,
          coalesce(slug,'') = '' AS missing, coalesce(redirect_to_slug,'') <> '' AS redirect,
          coalesce(slug,'') <> '' AND count(*) OVER (PARTITION BY slug)>1 AS conflict
        FROM stations st LEFT JOIN issues USING (id)
      ), results AS (
        SELECT * FROM catalog WHERE ($1='' OR position(lower($1) in lower(concat_ws(' ',name,slug,array_to_string(aliases,' '))))>0)
          AND ($2='' OR code=$2)
      ), selection AS (
        SELECT * FROM results WHERE CASE $3 WHEN 'review' THEN legacy OR missing OR conflict OR reserved OR broken OR ambiguous IS NOT NULL WHEN 'legacy' THEN legacy WHEN 'missing' THEN missing
          WHEN 'reserved' THEN reserved WHEN 'ambiguous' THEN ambiguous IS NOT NULL WHEN 'broken' THEN broken
          WHEN 'redirect' THEN redirect WHEN 'conflict' THEN conflict WHEN 'alias' THEN cardinality(aliases)>0 ELSE true END
      )
      SELECT count(*)::int AS total, count(*) FILTER(WHERE legacy OR missing OR conflict OR reserved OR broken OR ambiguous IS NOT NULL)::int AS review,
        count(*) FILTER(WHERE legacy)::int AS legacy, count(*) FILTER(WHERE reserved)::int AS reserved,
        count(*) FILTER(WHERE ambiguous IS NOT NULL)::int AS ambiguous, count(*) FILTER(WHERE broken)::int AS broken,
        count(*) FILTER(WHERE missing)::int AS missing, count(*) FILTER(WHERE conflict)::int AS conflict,
        count(*) FILTER(WHERE redirect)::int AS redirect, count(*) FILTER(WHERE cardinality(aliases)>0)::int AS alias,
        (SELECT count(*)::int FROM selection) AS filtered,
        (SELECT coalesce(json_agg(sub),'[]') FROM
          (SELECT * FROM selection ORDER BY name,id LIMIT $4 OFFSET $5) sub) AS items
      FROM results`,
        [q, country, filter, limit, (page - 1) * limit],
      );
      res.json({ ...rows[0], page, limit });
    }),
  );
}
