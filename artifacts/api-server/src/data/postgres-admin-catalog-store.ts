import { aboutStateSql, stationAboutFilterSql } from './station-about-sql';
import { getPostgresPool } from '../postgres-runtime';
import { catalogShape, compileCatalogFilter, type CatalogFilter } from './postgres-catalog-store';
import { stationListVisibleSql, stationAvailabilityStatusSql } from '../utils/station-visibility';
import { adminDescriptionFilterSql } from './station-description-sql';
import { SITEMAP_PRIORITY_LANGUAGES } from '@workspace/seo-shared/seo-config';

/** All language totals share one catalog scan and database snapshot. */
export async function pgAdminDescriptionCoverage(pool: Pick<ReturnType<typeof getPostgresPool>, 'query'> = getPostgresPool()) {
  const languages = SITEMAP_PRIORITY_LANGUAGES.universal14;
  const columns = languages.flatMap((language, index) => {
    const bit = 1 << index;
    return [['full', 'd.full_mask'], ['meta', 'd.meta_mask'], ['complete', '(d.full_mask & d.meta_mask)']].map(([field, mask]) =>
      `count(*) FILTER (WHERE (${mask} & ${bit})<>0)::int AS "${language}_${field}"`);
  });
  const query = { text: `SELECT count(*)::int AS total,
    count(*) FILTER (WHERE s.no_index IS NOT TRUE)::int AS indexable,${columns.join(',')}
    FROM stations s JOIN station_description_summary d ON d.station_id=s.id`, query_timeout: 30_000 };
  const row = (await pool.query(query)).rows[0];
  const totalStations = row.total as number;
  return { totalStations, indexableStations: row.indexable as number, languages: languages.map(language => {
    const withFull = Number(row[`${language}_full`]);
    const withMeta = Number(row[`${language}_meta`]);
    const withComplete = Number(row[`${language}_complete`]);
    return { language, withFull, withMeta, withComplete, missingFull: totalStations - withFull,
      missingMeta: totalStations - withMeta, missingComplete: totalStations - withComplete,
      pctFull: totalStations ? Math.round(withFull / totalStations * 1000) / 10 : 0,
      pctComplete: totalStations ? Math.round(withComplete / totalStations * 1000) / 10 : 0 };
  }) };
}

/** IDs only, one stable work list; completed writes cannot shift pagination. */
export async function pgDescriptionRepairStationIds(pool: Pick<ReturnType<typeof getPostgresPool>, 'query'> = getPostgresPool()): Promise<string[]> {
  const result = await pool.query(`SELECT s.id FROM station_description_summary d JOIN stations s ON s.id=d.station_id
    WHERE ((d.full_mask & d.meta_mask)<>16383 OR d.language_check_needed)
      AND s.no_index IS FALSE AND NULLIF(s.redirect_to_slug,'') IS NULL
      AND s.manual_edit_fields->>'descriptions' IS DISTINCT FROM 'true'
    ORDER BY s.id`);
  return result.rows.map(row => row.id);
}

/** SQL groups retain the stable public station IDs used throughout the UI. */
export async function pgDuplicateStationGroups(minLength = 3, limit = 10000): Promise<any[]> {
  const result = await getPostgresPool().query(`SELECT lower(btrim(name)) AS name_key,COALESCE(country,'') AS country_key,
    count(*)::integer AS count,jsonb_agg(to_jsonb(s) ORDER BY votes DESC,id) AS stations
    FROM stations s WHERE char_length(lower(btrim(name)))>=$1 GROUP BY lower(btrim(name)),COALESCE(country,'')
    HAVING count(*)>1 ORDER BY count(*) DESC,lower(btrim(name)),COALESCE(country,'') LIMIT $2`,[minLength,limit]);
  return result.rows.map(row=>({ _id: { name: row.name_key,country: row.country_key },count: row.count,stations: row.stations.map(catalogShape) }));
}
export async function pgContentDuplicateGroups(): Promise<any[]> {
  const result = await getPostgresPool().query(`SELECT btrim(name) AS name_key,btrim(url) AS url_key,upper(COALESCE(country_code,'')) AS country_key,
    count(*)::integer AS count,jsonb_agg(jsonb_build_object('_id',id,'stationuuid',station_uuid,'votes',votes,'clickCount',click_count,'noIndex',no_index) ORDER BY id) AS docs
    FROM stations GROUP BY btrim(name),btrim(url),upper(COALESCE(country_code,'')) HAVING count(*)>1
    ORDER BY count(*) DESC,btrim(name),btrim(url),upper(COALESCE(country_code,'')) LIMIT 5000`);
  return result.rows.map(row=>({ _id: { name: row.name_key,url: row.url_key,countryCode: row.country_key },count: row.count,docs: row.docs }));
}
export async function pgDuplicateCityGroups(): Promise<any[]> {
  return (await getPostgresPool().query(`WITH variations AS (
    SELECT lower(btrim(source->>'city')) AS city_key,source->>'city' AS name,count(*)::integer AS count,
      array_agg(DISTINCT COALESCE(country,'')) AS countries
    FROM stations WHERE jsonb_typeof(source->'city')='string' AND char_length(btrim(source->>'city'))>=2
    GROUP BY lower(btrim(source->>'city')),source->>'city'
  ) SELECT city_key AS _id,jsonb_agg(jsonb_build_object('name',name,'count',count,'countries',countries) ORDER BY count DESC,name) AS variations,
    sum(count)::integer AS "totalStations",jsonb_agg(countries) AS "allCountries"
    FROM variations GROUP BY city_key HAVING count(*)>1 ORDER BY sum(count) DESC,city_key LIMIT 10000`)).rows;
}
// Keep draft history admin-only. Read the review and the current station in one snapshot.
const aboutDraftSql = `CASE WHEN a.station_id IS NOT NULL THEN jsonb_build_object(
      'state', ${aboutStateSql}, 'full', a.full_text, 'meta', a.meta_text, 'baseline', a.baseline, 'web', a.web_snapshot,
      'sources', a.sources, 'checkedOn', to_char(a.checked_on,'YYYY-MM-DD')) END`;

export async function pgAdminStationDetail(id: string) {
  const { rows } = await getPostgresPool().query(`
    SELECT s.*, ${aboutDraftSql} AS about_draft
    FROM stations s LEFT JOIN station_about_drafts a ON a.station_id=s.id
    WHERE s.id=$1`, [id]);
  const row = rows[0];
  return row ? { ...catalogShape(row), aboutDraft: row.about_draft } : null;
}

export async function pgAdminCatalogPage(filter: CatalogFilter, options: { aboutEn?: string; descriptionState?: string; healthStatus?: string; sortBy: string; direction: number; limit: number; offset: number }): Promise<{ stations: any[]; total: number }> {
  const { sql,values } = compileCatalogFilter(filter);
  const descriptionFilter = adminDescriptionFilterSql(options.descriptionState);
  const about = options.aboutEn ?? 'all';
  const aboutFilter = stationAboutFilterSql(about);
  if (!aboutFilter) throw new Error('Invalid English content filter');
  const needsMasks = descriptionFilter !== 'TRUE' || ['present', 'missing', 'missing-meta'].includes(about);
  const from = 'stations s LEFT JOIN station_about_drafts a ON a.station_id=s.id'
    + (needsMasks ? ' JOIN station_description_summary d ON d.station_id=s.id' : '');
  const availability = stationAvailabilityStatusSql('s');
  const healthFilters: Record<string,string> = {
    working: `(${availability})='working'`,
    unavailable: `NOT (${stationListVisibleSql('s')})`,
    unverified: `(${availability})='unverified'`,
    'source-offline': "s.last_check_ok IS FALSE AND (s.source->>'healthSource') IS DISTINCT FROM 'manual-unchecked'",
  };
  const extra = `(${descriptionFilter}) AND (${aboutFilter}) AND (${healthFilters[options.healthStatus || ''] || 'TRUE'})`;
  const orderFields: Record<string,string> = { name:'s.name',country:'s.country',countryCode:'s.country_code',votes:'s.votes',clickCount:'s.click_count',bitrate:'s.bitrate',codec:'s.codec',language:'s.language',tags:'s.tags_raw',createdAt:'s.created_at',updatedAt:'s.updated_at',noIndex:'s.no_index',hasLogo:'s.has_logo',lastCheckOk:'s.last_check_ok',favicon:"(char_length(COALESCE(s.favicon,''))>5)" };
  // Ascending health puts confirmed unavailable first, then unverified, then
  // locally working. Raw provider flags remain separately filterable.
  orderFields.healthStatus = `CASE (${availability}) WHEN 'unavailable' THEN 0 WHEN 'unverified' THEN 1 ELSE 2 END`;
  orderFields.clickcount = 's.click_count'; // Older admin clients use this spelling.
  orderFields.tagsCheckedAt = "s.source->>'tagsCheckedAt'";
  const order = orderFields[options.sortBy] || 's.name';
  const direction = options.sortBy==='favicon' ? -options.direction : options.direction;
  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const count = (await client.query(`SELECT count(*)::integer AS total FROM ${from} WHERE ${sql} AND (${extra})`,values)).rows[0].total;
    const rows = await client.query(`SELECT s.*, ${aboutDraftSql} AS about_draft
      FROM ${from} WHERE ${sql} AND (${extra}) ORDER BY ${order} ${direction<0?'DESC':'ASC'} NULLS LAST,s.name,s.id LIMIT $${values.length+1} OFFSET $${values.length+2}`,[...values,options.limit,options.offset]);
    await client.query('COMMIT');
    return { total: count,stations: rows.rows.map(row => ({ ...catalogShape(row), aboutDraft: row.about_draft })) };
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
/** Lock in a stable order and apply the entire edit only if membership is still as reviewed. */
export async function pgEditMediaGroup(group: string, add: string[], remove: string[]) {
  const { rows } = await getPostgresPool().query(`
    WITH selected AS MATERIALIZED (
      SELECT id, media_group_id, id = ANY($2::text[]) AS joining
      FROM stations WHERE id = ANY($2::text[]) OR id = ANY($3::text[])
      ORDER BY id FOR UPDATE
    ), reviewed AS (
      SELECT count(*) = cardinality($2::text[]) + cardinality($3::text[])
        AND bool_and(CASE WHEN joining THEN NULLIF(btrim(media_group_id),'') IS NULL
                          ELSE media_group_id IS NOT DISTINCT FROM $1::text END) AS valid
      FROM selected
    )
    UPDATE stations s SET media_group_id = CASE WHEN selected.joining THEN $1::text ELSE NULL END,
      manual_edit_fields = COALESCE(s.manual_edit_fields, '{}'::jsonb) || '{"mediaGroupId":true}'::jsonb,
      updated_at = now()
    FROM selected, reviewed WHERE s.id = selected.id AND reviewed.valid
    RETURNING s.id, s.slug, s.station_uuid AS stationuuid, s.slug_aliases AS "slugAliases",
      s.source->'mergedStationIds' AS "mergedStationIds", s.source->'mergedStationUuids' AS "mergedStationUuids"
  `, [group, add, remove]);
  return rows;
}

/** Admin options deliberately include hidden stations; public discovery filters do not. */
export async function pgAdminStationFilterOptions() {
  const rows = (await getPostgresPool().query(`
    SELECT 'country' AS kind,COALESCE(NULLIF(btrim(country),''),country_code) AS value,
      upper(COALESCE(country_code,'')) AS code FROM stations
      WHERE COALESCE(NULLIF(btrim(country),''),NULLIF(btrim(country_code),'')) IS NOT NULL
      GROUP BY country,country_code
    UNION ALL SELECT 'language',btrim(value),'' FROM stations,
      LATERAL regexp_split_to_table(COALESCE(language,''),',') AS value WHERE btrim(value)<>'' GROUP BY btrim(value)
    UNION ALL SELECT 'genre',btrim(value),'' FROM stations,
      LATERAL regexp_split_to_table(COALESCE(tags_raw,''),',') AS value WHERE btrim(value)<>'' GROUP BY btrim(value)
    UNION ALL SELECT 'codec',btrim(codec),'' FROM stations WHERE btrim(COALESCE(codec,''))<>'' GROUP BY btrim(codec)
    UNION ALL SELECT 'mediaGroup',media_group_id,'' FROM stations WHERE media_group_id IS NOT NULL AND btrim(media_group_id)<>'' GROUP BY media_group_id
    ORDER BY kind,value,code`)).rows;
  return {
    countries: rows.filter(r=>r.kind==='country').map(r=>({name:r.value,code:r.code})),
    languages: rows.filter(r=>r.kind==='language').map(r=>r.value),
    genres: rows.filter(r=>r.kind==='genre').map(r=>r.value),
    codecs: rows.filter(r=>r.kind==='codec').map(r=>r.value),
    mediaGroups: rows.filter(r=>r.kind==='mediaGroup').map(r=>r.value),
  };
}
export async function pgDatabaseSizeReport(): Promise<any> {
  const tables = (await getPostgresPool().query(`SELECT relname AS name,COALESCE(n_live_tup,0)::float8 AS count,
    round(pg_table_size(relid)/1048576.0,2)::float8 AS "sizeMB",
    round(pg_total_relation_size(relid)/1048576.0,2)::float8 AS "storageSizeMB",
    round(pg_indexes_size(relid)/1048576.0,2)::float8 AS "indexSizeMB"
    FROM pg_stat_user_tables WHERE schemaname=current_schema() ORDER BY pg_total_relation_size(relid) DESC`)).rows;
  return { engine:'postgresql',countsAreEstimates:true,totalSizeMB:tables.reduce((n,row)=>n+row.sizeMB,0),storageSizeMB:tables.reduce((n,row)=>n+row.storageSizeMB,0),indexSizeMB:tables.reduce((n,row)=>n+row.indexSizeMB,0),collections:tables };
}
// Legacy endpoint names remain API aliases, never SQL identifiers from clients.
const purgeTargets: Record<string,{ table: string; column: string; days: number; guard?: string }> = {
  analyticsevent: { table:'analytics_events',column:'created_at',days:0 },
  analyticsevents: { table:'analytics_events',column:'created_at',days:0 },
  synclogs: { table:'catalog_sync_runs',column:'started_at',days:7,guard:"status<>'running'" },
  stationdebuglogs: { table:'station_debug_logs',column:'timestamp',days:3 },
  bulkdescriptionjobs: { table:'bulk_description_jobs',column:'created_at',days:1,guard:"status<>'running'" },
  applogs: { table:'app_logs',column:'created_at',days:30 },
  visitorsessions: { table:'visitor_sessions',column:'created_at',days:30 },
  userlisteninghistories: { table:'listening_history',column:'listened_at',days:30 },
};
export async function pgPurgeOperationalData(targets?: string[], clear = false): Promise<any[]> {
  const names = targets || Object.keys(purgeTargets).filter(key=>key!=='analyticsevent');
  const results = [];
  for (const name of [...new Set(names)]) {
    const key = String(name).toLowerCase().replace(/[_-]/g,''), target = purgeTargets[key];
    if (!target) continue;
    try {
      const where = clear || target.days===0 ? 'TRUE' : `${target.column}<$1`;
      const result = await getPostgresPool().query(`DELETE FROM ${target.table} WHERE (${where}) AND (${target.guard || 'TRUE'})`,clear || target.days===0 ? [] : [new Date(Date.now()-target.days*86400000)]);
      results.push({ collection:name,status:'cleaned',deletedCount:result.rowCount || 0 });
    } catch(error) { results.push({ collection:name,status:'error',error:error instanceof Error ? error.message : String(error) }); }
  }
  return results;
}
