import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import type { Server } from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import express from "express";
import pg from "pg";
const connectionString = process.env.PG_TEST_DATABASE_URL;
describe(
  "PostgreSQL discovery, dashboard and durable admin maintenance",
  { skip: !connectionString },
  () => {
    const schema = `discovery_test_${process.pid}_${randomBytes(6).toString("hex")}`;
    const ssl =
      process.env.PG_TEST_SSL === "require"
        ? { rejectUnauthorized: true }
        : false;
    const admin = new pg.Pool({ connectionString, ssl, max: 1 });
    let pool: pg.Pool,
      close: () => Promise<void>,
      server: Server,
      base: string,
      created = false;
    let jobs: typeof import("../src/data/postgres-maintenance-store");
    let slugs: typeof import("../src/data/postgres-slug-store");
    let discovery: typeof import("../src/data/postgres-discovery-operations");
    let cache: typeof import("../src/cache").default;
    const headers = { "x-test-admin": "yes" };
    before(async () => {
      assert.match(schema, /^discovery_test_\d+_[a-f0-9]{12}$/);
      await admin.query(`CREATE SCHEMA "${schema}"`);
      created = true;
      const url = new URL(connectionString!);
      url.searchParams.set("options", `-c search_path=${schema},public`);
      process.env.DATABASE_URL = url.toString();
      process.env.POSTGRES_SSL = ssl ? "require" : "disable";
      const runtime = await import("../src/postgres-runtime");
      pool = runtime.getPostgresPool();
      close = runtime.closePostgres;
      const directory = path.resolve(
        import.meta.dirname,
        "../../../lib/db/migrations",
      );
      for (const file of (await readdir(directory))
        .filter((file) => /^\d+.*\.sql$/.test(file))
        .sort())
        await pool.query(await readFile(path.join(directory, file), "utf8"));
      jobs = await import("../src/data/postgres-maintenance-store");
      slugs = await import("../src/data/postgres-slug-store");
      discovery = await import("../src/data/postgres-discovery-operations");
      cache = (await import("../src/cache")).default;
      const app = express();
      app.use(express.json());
      const deps = {
        requireAdmin: (req: any, res: any, next: any) =>
          req.headers["x-test-admin"] === "yes" ? next() : res.sendStatus(403),
      };
      (
        await import("../src/routes/regions-recommendations-routes")
      ).registerRegionsRecommendationsRoutes(app, deps);
      (await import('../src/routes/retired-seo-guards')).registerRetiredSeoGuards(app, deps.requireAdmin);
      (await import("../src/routes/slug-routes")).registerSlugRoutes(app, deps);
      (await import("../src/routes/page-editor-routes")).registerPageEditorRoutes(app,deps.requireAdmin);
      (
        await import("../src/routes/cache-dashboard-routes")
      ).registerCacheDashboardRoutes(app, deps);
      server = app.listen(0, "127.0.0.1");
      await new Promise<void>((resolve) => server.once("listening", resolve));
      base = `http://127.0.0.1:${(server.address() as any).port}`;
    });
    after(async () => {
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
      if (close) await close();
      try {
        if (created) {
          assert.match(schema, /^discovery_test_\d+_[a-f0-9]{12}$/);
          await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
        }
      } finally {
        await admin.end();
      }
    });
    async function request(
      route: string,
      method = "GET",
      body?: unknown,
      auth = true,
    ) {
      const response = await fetch(base + route, {
        method,
        headers: {
          ...(auth ? headers : {}),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return {
        status: response.status,
        body: response.headers.get("content-type")?.includes("json")
          ? ((await response.json()) as any)
          : await response.text(),
      };
    }
    async function waitJob(
      kind: "slug" | "optimization" | "health_check",
      id: string,
    ) {
      for (let attempt = 0; attempt < 500; attempt++) {
        const job = (await jobs.pgMaintenanceJobs(kind, id))[0];
        if (job?.status !== "running") return job;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail("Job did not finish");
    }
    it("persists empty-catalog health checks without making any outbound requests", async () => {
      assert.equal(
        (await request("/api/admin/start-health-check", "POST", {}, false))
          .status,
        403,
      );
      const result = await request("/api/admin/start-health-check", "POST", {});
      assert.equal(result.status, 200);
      assert.equal(result.body.totalStations, 0);
      const job = await waitJob("health_check", result.body.jobId);
      assert.equal(job.status, "completed");
      const progress = await request("/api/admin/health-check-progress");
      assert.equal(progress.body.progress.running, false);
      assert.equal(progress.body.results.summary.total, 0);
      assert.equal(JSON.stringify(progress.body).includes("ownerToken"), false);
    });
    it("counts real region/city membership without hardcoded totals or overlap subtraction", async () => {
      await pool.query(`INSERT INTO stations(id,station_uuid,name,slug,url,country,state,tags_raw,votes,codec,language,last_check_ok,favicon,source) VALUES
      ('a','uuid-a','Berlin Vibes','old-a','https://example.invalid/a','Germany','Berlin','rock',100,'MP3','German',true,'https://example.invalid/logo','{"internalOnly":"private"}'),
      ('b','uuid-b','Berlin and Munich',NULL,'https://example.invalid/b','Germany','Munich','pop,rock',80,'AAC','German',true,NULL,'{}'),
      ('c','uuid-c','Rural Radio',NULL,'https://example.invalid/c','Germany','Rural','rock',50,'MP3','German',false,NULL,'{}')`);
      await pool.query("UPDATE stations SET is_list_visible=false WHERE id='c'");
      await pool.query(
        `INSERT INTO genres(id,name,slug,station_count) VALUES ('rock','rock','rock',10),('pop','pop','pop',6)`,
      );
      const counts = await discovery.pgCityCounts(
        ["Germany"],
        [
          { name: "Berlin", terms: ["Berlin"] },
          { name: "Munich", terms: ["Munich"] },
        ],
      );
      assert.equal(counts.total, 2);
      assert.equal(counts.unassigned, 0);
      assert.deepEqual(
        counts.cities.sort((a, b) => a.name.localeCompare(b.name)),
        [
          { name: "Berlin", stationCount: 2 },
          { name: "Munich", stationCount: 1 },
        ],
      );
      const region = await request("/api/regions/europe");
      assert.equal(
        region.body.data.countries.find((row: any) => row.name === "Germany")
          .stationCount,
        2,
      );
      const cities = await request("/api/regions/europe/germany");
      assert.equal(
        cities.body.data.cities.find((row: any) => row.slug === "all")?.stationCount ?? 0,
        0,
      );
      const rural = await request("/api/regions/europe/germany/all/stations");
      assert.equal(rural.body.data.total, 0);
      assert.deepEqual(rural.body.data.stations, []);
      const all = await request(
        "/api/regions/europe/germany/stations?limit=-2&offset=-10&sortBy=__proto__",
      );
      assert.equal(all.body.data.limit, 1);
      assert.equal(all.body.data.offset, 0);
      assert.equal(all.body.data.total, 2);
      const global = await request("/api/cities/global");
      assert.equal(
        global.body.data.cities.find((row: any) => row.name === "Berlin")
          .stationCount,
        1,
      );
    });
    it("samples diverse results and refreshes favorite/popular caches using native joins and projections", async () => {
      const diverse = await discovery.pgDiverseStations("Germany", 10);
      assert.equal(new Set(diverse.map((row) => row._id)).size, diverse.length);
      assert.ok(diverse.length > 0);
      assert.ok(diverse.every((row) => row.country === "Germany"));
      assert.equal(JSON.stringify(diverse).includes("internalOnly"), false);
      assert.deepEqual(await discovery.pgDiverseStations("Germany.*", 10), []);
      await pool.query(`INSERT INTO users(id,username,email,full_name,source) VALUES
      ('user-a','user-a','a@example.invalid','A',jsonb_build_object('lastActiveDate',now())),
      ('user-b','user-b','b@example.invalid','B','{}');
      INSERT INTO user_favorites(user_id,station_id) VALUES ('user-a','a'),('user-b','a'),('user-a','b')`);
      const refresh = await import("../src/routes/cache-refresh-utils");
      const publicCache = (await import('../src/public-station-cache')).publicStationCache;
      await refresh.refreshCommunityFavoritesCache("Germany");
      const favorites = await publicCache.get<any[]>(
        "community_favorites:Germany:all:20",
      );
      assert.equal(favorites![0]._id, "a");
      assert.equal(favorites![0].favoriteCount, 2);
      assert.equal(JSON.stringify(favorites).includes("internalOnly"), false);
      await refresh.refreshPopularStationsCache("Germany");
      const popular = await publicCache.get<any[]>("popular_stations:Germany:all:20");
      assert.equal(popular!.length, 2);
      assert.equal(JSON.stringify(popular).includes("internalOnly"), false);
    });
    it("reports actual PostgreSQL health, traffic, content and synchronization status", async () => {
      await pool.query(`INSERT INTO visitor_sessions(id,ip_address,last_active_date) VALUES ('visitor','127.0.0.1',now());
      INSERT INTO qualified_visitor_presence(ip_address) VALUES ('203.0.113.25');
      INSERT INTO feedback(id,type,subject,message) VALUES ('feedback','bug','Subject','Message');
      INSERT INTO catalog_sync_runs(id,sync_type,status,completed_at) VALUES ('sync','incremental','completed',now())`);
      const response = await request("/api/dashboard/stats");
      assert.equal(response.status, 200);
      assert.equal(response.body.totalStations, 3);
      assert.equal(response.body.workingStations, 2);
      assert.equal(response.body.totalCountries, 1);
      assert.equal(response.body.totalUsers, 2);
      assert.equal(response.body.openFeedback, 1);
      assert.equal(response.body.activeVisitors, 1);
      assert.equal(response.body.activeRegisteredUsers, 1);
      assert.equal(response.body.health.database, "online");
      assert.equal(response.body.syncStatus.isHealthy, true);
      assert.equal(response.body.health.radioBrowser, "online");
      const { performanceService } =
        await import("../src/services/performance-service");
      const metrics = await performanceService.getPerformanceMetrics();
      assert.equal(metrics.databaseStats.totalStations, 3);
      assert.ok(metrics.databaseStats.indexesCount > 0);
      assert.ok(metrics.systemHealth.connectionPool > 0);
    });
    it('rejects writes from retired clients before mutation handlers', async () => {
      for (const [path,method] of [['url-translations/bulk','POST'], ['country-language-mappings','DELETE'],
        ['seo-translations/regenerate','POST'], ['seo-metadata/example','PATCH'], ['indexnow/submit','POST'],
        ['maintenance/genre-slug-cleanup/run','POST'], ['seo-noindex-recovery/apply','POST'],
        ['sitemap/touch-stations','POST'], ['gsc-inspection/oauth/callback','GET']]) {
        assert.equal((await request('/api/admin/'+path,method,undefined,false)).status,403);
        assert.equal((await request('/api/admin/'+path,method)).status,410);
      }
    });
    it("isolates drafts, countries, URL languages and historical addresses", async () => {
      const { initialCopy } = await import("@workspace/seo-shared/page-editor");
      const { getLanguageFromPath } = await import("@workspace/seo-shared/seo-config");
      const { SeoRenderer } = await import("../src/seo-renderer");
      const { performanceCache } = await import("../src/performance-cache");
      const renderer = new SeoRenderer();
      const list = await request("/api/admin/pages");
      assert.equal(list.status, 200);
      const {matchManagedPage} = await import("@workspace/seo-shared/page-editor");
      for (const page of list.body.pages) {
        assert.equal(Object.keys(page.paths).length,14);
        for (const [locale,pattern] of Object.entries<string>(page.paths)) {
          const resolved = getLanguageFromPath(pattern.replace(/\[\w+\]/g,'radio-demo'));
          assert.equal(resolved.language,locale);
          assert.equal(matchManagedPage(resolved.cleanPath,page.id),page.id,pattern);
        }
      }
      const paths = list.body.pages.find((p: any) => p.id === "station").paths;
      assert.equal(Object.keys(paths).length,14);
      for (const [language, path] of Object.entries<string>(paths)) {
        const url = path.replace("[slug]", "berlin-vibes");
        const route = getLanguageFromPath(url);
        assert.equal(route.language,language);
        assert.match(route.cleanPath,/^\/stations?\/berlin-vibes$/);
        assert.equal(matchManagedPage(route.cleanPath,"station"),"station");
      }
      const route = "/api/admin/pages/station/tr";
      const scope = route+"?country=AT";
      const slug = "alpen-radio";
      const { listenForPagePublications } = await import('../src/services/page-publication');
      let invalidations = 0;
      const waitForNotification = async (count: number) => {
        for (let i=0; invalidations < count && i<100; i++) await new Promise(resolve=>setTimeout(resolve,10));
        assert.equal(invalidations,count);
      };
      const copy = {...initialCopy, title:"{{station_name}} | {{country_code}} · {{brand}}"};
      const save = {revision:0,action:"save",copy};
      assert.equal((await request(scope,"GET",undefined,false)).status,403);
      assert.equal((await request(scope,"PUT",save,false)).status,403);
      assert.equal((await request(route+"?country=TU3","PUT",save)).status,400);
      assert.equal((await request(route,"PUT",{...save,copy:{...copy,canonical:"bad"}})).status,400);
      assert.equal((await request(route,"PUT",{...save,copy:{...copy,title:"{{missing}}"}})).status,400);
      await pool.query(`INSERT INTO stations(id,station_uuid,name,url,country,country_code,slug,slug_aliases,bitrate,votes)
        VALUES ('preview-a','demo-a','Alpen Radio','https://example.invalid/demo','Austria','AT','alpen-radio','{old-alpen}',128,600),
        ('preview-b','demo-b','Alpen Radio','https://example.invalid/demo-b','Germany','DE','alpen-radio-de','{}',128,600)`);
      const webWorker = listenForPagePublications(() => invalidations++);
      try {
        await webWorker.ready;
        assert.equal(invalidations, 1);
        const render = (id=slug,lang="tr") => renderer.renderStaticPage(paths[lang].replace("[slug]",id),"https://themegaradio.com","de");
        const before = await render();
        assert.equal(before.language, "tr");
        assert.equal((await request('/api/admin/pages/station-samples', 'GET', undefined, false)).status,403);
        const picker = await request('/api/admin/pages/station-samples?country=AT&q=alpen');
        assert.equal(picker.status,200);
        assert.deepEqual(picker.body.items.map((row:any) => row.slug),[slug]);
        const withCountry = await request(route+"/preview?country=AT","POST",{
          params:{slug},copy:{...copy,title:'{{station_name}} | {{country}}'}});
        assert.equal(withCountry.body.title,'Alpen Radio | Avusturya');
        assert.equal(withCountry.body.stationInfo.source,'fallback');
        assert.equal(withCountry.body.stationInfo.country,'Avusturya');
        assert.equal((await request(route+"/preview?country=DE","POST",{params:{slug},copy})).status,400);
        assert.equal((await request(scope,"PUT",{...save,copy:{...copy,description:'Generic text'}})).status,400);
        const defaultCard = await render(slug, 'en');
        assert.equal(defaultCard.seoTags.twitterImage, 'https://themegaradio.com/api/og-image/alpen-radio');
        assert.equal(defaultCard.seoTags.ogUrl,defaultCard.seoTags.canonical);
        for (const lang of Object.keys(paths)) {
          const result = await render(slug,lang);
          if (result.pageData.redirectTo) {
            assert.deepEqual(result.seoTags.hreflangs,[]);
            assert.deepEqual(result.seoTags.ogLocaleAlternates,[]);
            assert.equal(result.seoTags.canonical,result.pageData.redirectTo);
          }
        }
        const report = await request("/api/admin/station-urls?q=old-alpen");
        assert.equal(report.body.items[0].slug,slug);
        const { getStationByIdentifier } = await import('../src/data/station-read-store');
        const { pgSeoCatalog } = await import('../src/data/postgres-seo-read-store');
        await pool.query("UPDATE stations SET slug_aliases=array_append(slug_aliases,'shared-old') WHERE id IN ('preview-a','preview-b')");
        await pool.query("UPDATE stations SET slug_aliases=array_append(slug_aliases,'alpen-radio') WHERE id='preview-b'");
        assert.equal(await getStationByIdentifier('shared-old'), null);
        assert.equal(await pgSeoCatalog().findOne({slugAliases:'shared-old'}), null);
        assert.equal((await getStationByIdentifier('alpen-radio'))?._id, 'preview-a');
        assert.equal((await getStationByIdentifier('old-alpen'))?._id, 'preview-a');
        const issues = await request('/api/admin/station-urls?q=alpen&filter=ambiguous');
        assert.equal(issues.body.filtered, 2);
        for (const item of issues.body.items) assert.deepEqual(item.ambiguous,['shared-old']);
        await pool.query("UPDATE stations SET redirect_to_slug='missing-destination' WHERE id='preview-b'");
        assert.equal((await request('/api/admin/station-urls?q=alpen&filter=broken')).body.filtered, 1);
        await pool.query("UPDATE stations SET redirect_to_slug=NULL WHERE id='preview-b'");
        const proposal = await request("/api/admin/station-urls/preview-b/suggestion");
        assert.deepEqual(proposal.body,{current:"alpen-radio-de",suggested:"alpen-radio-de"});
        await pool.query("UPDATE stations SET slug='k' WHERE id='preview-b'");
        assert.equal((await request('/api/admin/station-urls?q=alpen&filter=reserved')).body.filtered, 1);
        assert.equal((await request('/api/admin/pages/station-samples?q=preview-b')).body.items[0].slug,'preview-b');
        await pool.query("UPDATE stations SET slug='alpen-radio-de' WHERE id='preview-b'");
        const versions = await Promise.all([request(scope,"PUT",save),request(scope,"PUT",save)]);
        assert.deepEqual(versions.map(r=>r.status).sort(),[200,409]);
        const example = await request(route+"/preview?country=AT","POST",{params:{slug},copy});
        assert.equal(example.body.title,"Alpen Radio | AT · MegaRadio");
        const current = async () => (await request(route+"/preview","POST",{params:{slug},mode:"current"})).body;
        assert.equal((await current()).title,before.seoTags.title);
        assert.equal((await render()).seoTags.title,before.seoTags.title);
        performanceCache.clearSeoCaches();
        assert.equal((await render()).seoTags.title,before.seoTags.title);
        assert.equal(invalidations, 1, 'drafts and stale edits never flush public caches');
        assert.equal((await request(scope,"PUT",{action:"publish",revision:1})).status,200);
        await waitForNotification(2);
        const after = await render();
        assert.equal(after.seoTags.title,example.body.title);
        assert.equal((await current()).title,example.body.title);
        assert.equal(after.seoTags.ogTitle,after.seoTags.title);
        assert.equal(after.seoTags.canonical,before.seoTags.canonical);
        assert.deepEqual(after.seoTags.hreflangs,before.seoTags.hreflangs);
        assert.notEqual((await render("alpen-radio-de")).seoTags.title,after.seoTags.title);
        assert.notEqual((await render(slug,"en")).seoTags.title,after.seoTags.title);
        assert.equal((await request(scope,"PUT",{action:"reset",revision:2})).status,200);
        await waitForNotification(3);
        assert.equal((await render()).seoTags.title,before.seoTags.title);
        const {allocateUniqueCatalogSlug} = await import("../src/data/postgres-slug-store");
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended('admin-slug-assignment',0))");
          assert.equal(await allocateUniqueCatalogSlug(client,"stations","new","Old Alpen",{countryCode:"TR"}),"old-alpen-tr");
          assert.equal(await allocateUniqueCatalogSlug(client,"stations","new","Alpen Radio",{countryCode:"DE",state:"Berlin"}),"alpen-radio-de-berlin");
        } finally { await client.query("ROLLBACK"); client.release(); }
      } finally {
        webWorker.stop();
        await pool.query("DELETE FROM stations WHERE id IN ('preview-a','preview-b')");
      }
    });
    it("generates only missing slugs across keyset batches and preserves published URLs", async () => {
      await pool.query(`INSERT INTO stations(id,station_uuid,name,url,country)
      SELECT 'bulk-'||lpad(n::text,4,'0'),'bulk-uuid-'||n,'Bulk Radio '||n,'https://example.invalid/'||n,'Germany' FROM generate_series(1,225) n`);
      const started = await slugs.pgStartSlugGeneration(false);
      await slugs.runPgSlugGeneration(started.job.id, started.token, false);
      const done = await jobs.pgMaintenanceJobs("slug", started.job.id);
      assert.equal(done[0].status, "completed");
      assert.equal(done[0].progress.current, 229);
      assert.equal(done[0].progress.total, 229);
      const stats = await slugs.pgSlugStatistics();
      assert.equal(stats.stationsWithoutSlugs, 0);
      assert.equal(stats.totalStations, 228);
      await assert.rejects(slugs.pgStartSlugGeneration(true, true), /retired/);
      const station = (
        await pool.query("SELECT slug,slug_aliases FROM stations WHERE id='a'")
      ).rows[0];
      assert.equal(station.slug, "old-a");
      const duplicate = (
        await pool.query(
          "SELECT slug FROM stations GROUP BY slug HAVING count(*)>1",
        )
      ).rows;
      assert.deepEqual(duplicate, []);
    });
    it("allows one worker per domain, fences stopped/expired workers and never exposes lease tokens", async () => {
      const starts = await Promise.allSettled(
        Array.from({ length: 12 }, () => slugs.pgStartSlugGeneration()),
      );
      const successes = starts.filter(
        (row): row is PromiseFulfilledResult<any> => row.status === "fulfilled",
      );
      assert.equal(successes.length, 1);
      const running = successes[0].value;
      await jobs.pgStopMaintenanceJobs("slug");
      assert.equal(
        await jobs.pgSaveMaintenanceJob(running.job.id, running.token, {
          message: "stale update",
        }),
        false,
      );
      await slugs.runPgSlugGeneration(running.job.id, running.token, false);
      assert.equal(
        (await jobs.pgMaintenanceJobs("slug", running.job.id))[0].status,
        "stopped",
      );
      const expired = await slugs.pgStartSlugGeneration();
      await pool.query(
        "UPDATE admin_maintenance_jobs SET lease_until=now()-interval '1 second' WHERE id=$1",
        [expired.job.id],
      );
      assert.equal(
        (await jobs.pgMaintenanceJobs("slug", expired.job.id))[0].status,
        "failed",
      );
      const serialized = JSON.stringify(
        (await request("/api/admin/station-slugs/job-status")).body,
      );
      assert.equal(serialized.includes(expired.token), false);
      assert.equal(serialized.includes("owner_token"), false);
      assert.equal("pgClearAllSlugs" in slugs, false);
    });
    it("executes explicit PostgreSQL index maintenance without dropping primary or unique constraints", async () => {
      const { performanceService } =
        await import("../src/services/performance-service");
      const before = (
        await pool.query(
          "SELECT count(*)::int count FROM pg_constraint WHERE conrelid='stations'::regclass AND contype IN('p','u')",
        )
      ).rows[0].count;
      const indexJob = await performanceService.runOptimization(
        "index",
        "create_missing_indexes",
      );
      const createdJob = await waitJob("optimization", indexJob.jobId);
      assert.equal(createdJob.status, "completed", createdJob.error);
      assert.equal(createdJob.results.totalIndexes, 6);
      const rebuild = await performanceService.runOptimization(
        "index",
        "rebuild_indexes",
      );
      const rebuilt = await waitJob("optimization", rebuild.jobId);
      assert.equal(rebuilt.status, "completed", rebuilt.error);
      assert.equal(rebuilt.results.collectionsProcessed, 4);
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int count FROM pg_constraint WHERE conrelid='stations'::regclass AND contype IN('p','u')",
          )
        ).rows[0].count,
        before,
      );
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int count FROM pg_index WHERE indrelid='stations'::regclass AND NOT indisvalid",
          )
        ).rows[0].count,
        0,
      );
      assert.equal(
        (await performanceService.getOptimizationJob(rebuild.jobId)).status,
        "completed",
      );
    });
  },
);
