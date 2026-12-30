import type pg from "pg";
import { verifiedLegacyStationAlias } from "../seo/verified-legacy-station-alias";
import { getPostgresPool } from "../postgres-runtime";
import {
  slugifyStationName,
  evaluateJunkStation,
} from "../seo/junk-station-rules";
import { SAFE_GENRE_SLUG_RE, normalizeGenreSlug } from "../seo/genre-slug";
import {
  pgStartMaintenanceJob,
  pgSaveMaintenanceJob,
  pgMaintenanceBatch,
  MaintenanceStopped,
} from "./postgres-maintenance-store";
type SlugTable = "stations" | "genres" | "users";
const tables: SlugTable[] = ["stations", "genres", "users"];
const projection = {
  stations:
    "id,name,slug,country_code,state,url,homepage,tags_raw,bitrate,last_check_ok,last_check_time,jsonb_build_object('lastCheckOkTime',source->'lastCheckOkTime') source",
  genres: "id,name,slug",
  users:
    "id,username,full_name,email,slug,jsonb_build_object('name',source->'name') source",
};
const needsSlug = "nullif(slug,'') IS NULL";
export async function pgSlugStatistics(): Promise<any> {
  const row = (
    await getPostgresPool().query(`SELECT count(*)::int "totalStations",
    count(*) FILTER(WHERE nullif(slug,'') IS NOT NULL)::int "stationsWithSlugs" FROM stations`)
  ).rows[0];
  return {
    ...row,
    stationsWithoutSlugs: row.totalStations - row.stationsWithSlugs,
    completionPercentage:
      row.totalStations > 0
        ? (row.stationsWithSlugs / row.totalStations) * 100
        : 0,
  };
}
export interface StationLocation { countryCode?: string; state?: string; city?: string }

// Country belongs to the broadcaster. A visitor's locale never enters allocation.
export function stationAddressBases(name: string, location: StationLocation = {}): string[] {
  const clean = (value: string, limit: number) =>
    slugifyStationName(value).slice(0, limit).replace(/-+$/, "");
  const raw = clean(name, 120);
  const base = !raw ? "station" : /^(?:[a-z]|0-9|[0-9]+|[a-f0-9]{24})$/.test(raw) ? "radio-" + raw : raw;
  const country = location.countryCode?.trim().toLowerCase() || "";
  const code = /^[a-z]{2}$/.test(country) ? country : "";
  const city = clean(location.city?.trim() || location.state || "", 44);
  const regional = code && !base.endsWith("-" + code) ? base + "-" + code : base;
  return Array.from(new Set([base, regional, ...(city && !regional.endsWith("-" + city) ? [regional + "-" + city] : [])]));
}

// Callers must hold the admin-slug-assignment transaction lock until the
// resulting slug is persisted, so inserts and maintenance share one allocator.
export async function allocateUniqueCatalogSlug(
  client: Pick<pg.PoolClient, "query">,
  table: SlugTable,
  id: string,
  name: string,
  location: StationLocation = {},
): Promise<string> {
  const normalized =
    slugifyStationName(name) || (table === "users" ? "user" : "station");
  const base = table === "genres" ? normalizeGenreSlug(normalized) : normalized;
  if (table === "genres" && !SAFE_GENRE_SLUG_RE.test(base))
    throw new Error("Cannot produce a safe genre slug");
  const bases = table === "stations" ? stationAddressBases(name, location) : [base];
  for (let i = 0; i < 10000; i++) {
    const candidate = bases[i] ?? (bases[bases.length - 1] + "-" + (i - bases.length + 1));
    if (table === "stations" && verifiedLegacyStationAlias(candidate)) continue;
    const taken = (
      await client.query(
        `SELECT EXISTS(
      SELECT 1 FROM stations WHERE (slug=$1 OR slug_aliases @> ARRAY[$1]::text[]) AND NOT($2='stations' AND id=$3)
      UNION ALL SELECT 1 FROM stations WHERE id=$1 OR station_uuid=$1 OR redirect_to_slug=$1
      UNION ALL SELECT 1 FROM station_merge_aliases WHERE alias=$1
      UNION ALL SELECT 1 FROM genres WHERE slug=$1 AND NOT($2='genres' AND id=$3)
      UNION ALL SELECT 1 FROM users WHERE slug=$1 AND NOT($2='users' AND id=$3)
    ) taken`,
        [candidate, table, id],
      )
    ).rows[0].taken;
    if (!taken) return candidate;
  }
  throw new Error("Unable to allocate a unique slug");
}
async function assign(
  client: pg.PoolClient,
  table: SlugTable,
  row: any,
): Promise<void> {
  const name =
    table === "users"
      ? row.username ||
        row.full_name ||
        row.source?.name ||
        row.email?.split("@")[0] ||
        "user-" + row.id
      : row.name;
  const slug = await allocateUniqueCatalogSlug(client, table, row.id, name, { countryCode: row.country_code, state: row.state });
  if (table === "stations") {
    const verdict = evaluateJunkStation({
      ...row.source,
      name: row.name,
      slug,
      url: row.url,
      homepage: row.homepage,
      tags: row.tags_raw,
      bitrate: row.bitrate,
      lastCheckOk: row.last_check_ok,
      lastCheckTime: row.last_check_time,
    });
    await client.query(
      `UPDATE stations SET slug=$2,no_index=no_index OR $3,
      slug_aliases=CASE WHEN nullif(slug,'') IS NOT NULL AND slug<>$2 AND NOT(slug=ANY(slug_aliases)) THEN array_append(slug_aliases,slug) ELSE slug_aliases END,
      updated_at=now() WHERE id=$1`,
      [row.id, slug, verdict.isJunk],
    );
  } else {
    await client.query(
      `UPDATE ${table} SET slug=$2,updated_at=now() WHERE id=$1`,
      [row.id, slug],
    );
    if (table === "genres" && row.slug && row.slug !== slug) {
      await client.query(
        `INSERT INTO station_genres(station_id,genre_slug,position,created_at)
        SELECT station_id,$2,position,created_at FROM station_genres WHERE genre_slug=$1 ON CONFLICT DO NOTHING`,
        [row.slug, slug],
      );
      await client.query("DELETE FROM station_genres WHERE genre_slug=$1", [
        row.slug,
      ]);
    }
  }
}
export async function pgStartSlugGeneration(
  regenerateAll = false,
  stationsOnly = false,
): Promise<{ job: any; token: string }> {
  if (regenerateAll) throw new Error("Bulk URL replacement is retired");
  const counts = await Promise.all(
    tables.map(async (table) =>
      stationsOnly && table !== "stations"
        ? 0
        : (
            await getPostgresPool().query(
              `SELECT count(*)::int count FROM ${table} WHERE ${needsSlug}`,
            )
          ).rows[0].count,
    ),
  );
  return pgStartMaintenanceJob("slug", {
    progress: { current: 0, total: counts.reduce((a, b) => a + b, 0) },
    regenerateAll,
    stationsOnly,
    counts: { stations: counts[0], genres: counts[1], users: counts[2] },
    message: "Slug generation started",
  });
}
export async function runPgSlugGeneration(
  jobId: string,
  token: string,
  regenerateAll = false,
  stationsOnly = false,
): Promise<void> {
  if (regenerateAll) throw new Error("Bulk URL replacement is retired");
  let current = 0;
  const updated: Record<string, number> = { stations: 0, genres: 0, users: 0 };
  try {
    for (const table of tables) {
      if (stationsOnly && table !== "stations") continue;
      let cursor = "";
      while (true) {
        const batch = await pgMaintenanceBatch(jobId, token, async (client) => {
          await client.query(
            "SELECT pg_advisory_xact_lock(hashtextextended('admin-slug-assignment',0))",
          );
          const rows = (
            await client.query(
              `SELECT ${projection[table]} FROM ${table} WHERE id>$1 AND ${needsSlug} ORDER BY id LIMIT 100 FOR UPDATE`,
              [cursor],
            )
          ).rows;
          for (const row of rows) await assign(client, table, row);
          return rows.map((row) => row.id);
        });
        if (!batch.length) break;
        cursor = batch[batch.length - 1];
        current += batch.length;
        updated[table] += batch.length;
        if (
          !(await pgSaveMaintenanceJob(jobId, token, {
            progress: { current, total: undefined },
            counts: updated,
            message: "Generating " + table + " slugs",
          }))
        )
          throw new MaintenanceStopped();
      }
    }
    await pgSaveMaintenanceJob(
      jobId,
      token,
      {
        progress: { current, total: current },
        counts: updated,
        message: "Slug generation completed",
      },
      "completed",
    );
  } catch (error) {
    if (!(error instanceof MaintenanceStopped))
      await pgSaveMaintenanceJob(
        jobId,
        token,
        { error: (error as Error).message, message: "Slug generation failed" },
        "failed",
      );
  }
}
