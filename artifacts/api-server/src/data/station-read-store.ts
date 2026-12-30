import { rankHomeCandidates, type HomeActivity } from '../utils/home-popularity';
import { stationSearchSql } from '../utils/station-search';
import { canonicalGenreKey, equivalentGenreKeys, genreKey } from '../seo/genre-canonical';
import { getPostgresPool } from "../postgres-runtime";
import { stationVisibilityFields } from '../utils/station-visibility';
import { matchesVerifiedLegacyStationTarget, verifiedLegacyStationAlias } from '../seo/verified-legacy-station-alias';

export type StationReadMode = "postgres";
export const stationReadMode: StationReadMode = "postgres";
export const isPostgresStationReadMode = (): boolean => true;

// List cards/player need these fields, not every station's 14-language SEO
// article or duplicated archival source. Detailed station reads stay full.
const CARD_COLUMNS = `id,station_uuid,name,slug,redirect_to_slug,url,url_resolved,
  homepage,favicon,country,country_code,state,language,language_codes,tags_raw,codec,
  bitrate,hls,votes,click_count,click_trend,average_rating,total_ratings,last_check_ok,
  last_check_time,is_list_visible,visibility_expires_at,availability_outcome,availability_checked_at,
  latitude,longitude,has_logo,logo_assets,is_featured,
  show_in_global_popular,no_index,created_at,updated_at`;
// Native playback resolves quality-specific and fallback URLs directly from
// these legacy source fields. Compact cards must preserve both naming styles
// before native discovery can opt in without changing free/HD/failover behavior.
const CARD_SOURCE_KEYS = [
  'localImagePath','logo','genre','genres','sslError','mood','countrycode',
  'urlHigh','urlLow','url_high','url_low',
  'urlBackup','url_backup','urlAlternatives','url_alternatives',
];
/** Reuse the public playback-card contract in joined readers without transferring archival source. */
export function stationCardSelection(alias = ''): string {
  if (alias && !/^[a-z_][a-z0-9_]*$/i.test(alias)) throw new Error('Invalid station SQL alias');
  const prefix = alias ? `${alias}.` : '';
  const columns = alias ? CARD_COLUMNS.split(',').map(column => prefix + column.trim()).join(',') : CARD_COLUMNS;
  return `${columns},COALESCE((SELECT jsonb_object_agg(k,${prefix}source->k)
  FROM unnest(ARRAY[${CARD_SOURCE_KEYS.map(key => `'${key}'`).join(',')}]::text[]) AS k
  WHERE ${prefix}source ? k),'{}'::jsonb) AS source`;
}
const CARD_SELECTION = stationCardSelection();
// The player ranks compact candidates before requesting station details.
// Read authoritative memberships for just this page in the same SQL statement.
const DISCOVERY_GENRES = `ARRAY(
  SELECT sg.genre_slug FROM station_genres sg WHERE sg.station_id=stations.id
  ORDER BY sg.position,sg.genre_slug LIMIT 20
) AS _catalog_genres`;
const discoverySelection = (compact = false) => `${compact ? CARD_SELECTION : '*'},${DISCOVERY_GENRES}`;

const boundedInteger = (value: number, fallback: number, max: number): number =>
  Number.isFinite(value) ? Math.max(1, Math.min(Math.trunc(value), max)) : fallback;
// SEO groups several distinct faiths under one directory. Keep their stations
// separate in the player while still resolving spelling aliases like rnb / r-b.
function discoveryGenreKeys(value: string): string[] {
  return canonicalGenreKey(value) === 'religious' ? [genreKey(value)] : equivalentGenreKeys(value);
}
const containsPattern = (value: string): string => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

function fromPostgres(row: Record<string, any> | undefined): any | null {
  if (!row) return null;
  const source = row.source && typeof row.source === 'object' ? row.source : {};
  let genres: string[] | undefined;
  if (Array.isArray(row._catalog_genres)) {
    const canonical = row._catalog_genres.filter((value: unknown): value is string => typeof value === 'string' && !!value.trim())
      .map((value: string) => value.trim());
    const legacy = Array.isArray(source.genres) ? source.genres : typeof source.genres === 'string' ? source.genres.split(/[,;|]/) : [];
    const seen = new Set<string>();
    genres = [...canonical, ...legacy].filter((value: unknown): value is string => typeof value === 'string' && !!value.trim())
      .map((value: string) => value.trim()).filter((value: string) => {
        const key = value.normalize('NFKC').toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key); return true;
      }).slice(0, 20);
  }
  return {
    ...source,
    ...(genres ? {genres} : {}),
    _id: row.id, stationuuid: row.station_uuid, changeUuid: row.change_uuid,
    name: row.name, slug: row.slug, slugAliases: row.slug_aliases || [],
    redirectToSlug: row.redirect_to_slug, url: row.url, urlResolved: row.url_resolved,
    homepage: row.homepage, favicon: row.favicon, country: row.country,
    countryCode: row.country_code, state: row.state, language: row.language,
    languageCodes: row.language_codes, tags: row.tags_raw, codec: row.codec,
    bitrate: row.bitrate, hls: row.hls, votes: row.votes,
    clickCount: row.click_count, clickTrend: row.click_trend,
    averageRating: row.average_rating, totalRatings: row.total_ratings,
    lastCheckOk: row.last_check_ok, lastCheckTime: row.last_check_time,
    ...stationVisibilityFields(row),
    geoLat: row.latitude, geoLong: row.longitude, hasLogo: row.has_logo,
    logoAssets: row.logo_assets, descriptions: row.descriptions || {},
    manualEditFields: row.manual_edit_fields, mediaGroupId: row.media_group_id,
    isFeatured: row.is_featured, showInGlobalPopular: row.show_in_global_popular,
    noIndex: row.no_index, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

/** The same DTO as compact catalog cards; performs no additional reads. */
export const stationCardFromPostgres = (row: Record<string, any>): any => fromPostgres(row);

async function postgresStation(identifier: string, allowHistoricalRepair = true): Promise<any | null> {
  const result = await getPostgresPool().query(
    // OR-ing the unindexed alias array with slug/id makes every direct hit
    // scan the complete catalog. Retain precedence in one snapshot, but only
    // evaluate the legacy fallback when the indexed direct lookup is empty.
    `WITH direct AS MATERIALIZED (
       SELECT * FROM stations WHERE slug=$1 OR id=$1 OR station_uuid=$1
       ORDER BY CASE WHEN slug=$1 THEN 0 WHEN id=$1 THEN 1 ELSE 2 END LIMIT 1
     ), merged AS MATERIALIZED (
       SELECT s.* FROM station_merge_aliases a JOIN stations s ON s.id=a.station_id
       WHERE a.alias=$1 AND NOT EXISTS (SELECT 1 FROM direct)
     ), historical AS MATERIALIZED (
       SELECT * FROM stations
       WHERE NOT EXISTS (SELECT 1 FROM direct) AND NOT EXISTS (SELECT 1 FROM merged)
         AND slug_aliases @> ARRAY[$1]::text[] LIMIT 2
     ), resolved AS MATERIALIZED (SELECT * FROM direct UNION ALL SELECT * FROM merged
       UNION ALL SELECT * FROM historical WHERE (SELECT count(*) FROM historical)=1)
     SELECT resolved.*,ARRAY(SELECT sg.genre_slug FROM station_genres sg
       WHERE sg.station_id=resolved.id ORDER BY sg.position,sg.genre_slug LIMIT 20) AS _catalog_genres
     FROM resolved`,
    [identifier],
  );
  if (result.rows[0]) return fromPostgres(result.rows[0]);
  const repairedAlias = allowHistoricalRepair && verifiedLegacyStationAlias(identifier);
  if (!repairedAlias) return null;
  // One fallback only: an allowlist mistake must never recurse or form a cycle.
  const target = await postgresStation(repairedAlias, false);
  return target && matchesVerifiedLegacyStationTarget(identifier, target._id, target.redirectToSlug) ? target : null;
}

export async function getPopularStationsFromPostgres(options: {
  country?: string;
  state?: string;
  limit: number;
  requireLogo?: boolean;
  compact?: boolean;
  activity?: HomeActivity;
}): Promise<any[]> {
  const limit = boundedInteger(options.limit, 12, 500);
  const filters = [options.country || "", containsPattern(options.state || ""), options.requireLogo || false];
  const eligible = `(is_list_visible IS TRUE OR COALESCE(visibility_expires_at<=now(),false))
       AND ($1='' OR lower(country)=lower($1))
       AND ($2='%%' OR state ILIKE $2)
       AND (NOT $3 OR (logo_assets->>'status'='completed' OR NULLIF(favicon,'') IS NOT NULL))
       ${options.activity ? "AND last_check_ok IS TRUE AND NULLIF(trim(country),'') IS NOT NULL" : ''}`;
  const order = 'is_featured DESC,show_in_global_popular DESC,votes DESC,click_count DESC,id ASC';
  // Only rank and deduplicate lightweight identities in the oversampled pool.
  // Load playback fields and genre memberships in one batch for the winners.
  const pool = getPostgresPool();
  // Include emerging stations even if their lifetime votes miss the top 400.
  const extra = options.activity?.size ? [...options.activity.keys()] : [];
  const columns = 'id,country,name,url,url_resolved,favicon,votes,is_featured,show_in_global_popular,click_count';
  const base = `SELECT ${columns} FROM stations WHERE ${eligible} ORDER BY ${order} LIMIT $4`;
  const result = extra.length
    ? await pool.query(`(${base}) UNION ALL SELECT ${columns} FROM stations WHERE id=ANY($5::text[]) AND ${eligible} ORDER BY ${order}`,
        [...filters, limit * 4, extra])
    : await pool.query(base, [...filters, limit * 4]);
  const scores = options.activity && rankHomeCandidates(result.rows, options.activity);
  const seenNames = new Set<string>();
  const seenFavicons = new Set<string>();
  const seenStreams = new Set<string>();
  const ids: string[] = [];
  const seenIds = new Set<string>();
  const countries = new Set<string>();
  const reserved = new Set<string>();
  for (const station of result.rows) {
    if (seenIds.has(station.id)) continue;
    seenIds.add(station.id);
    // Keep "am" in names like Amsterdam/Amor, and retain non-Latin station
    // names. The same channel number alone cannot identify a global simulcast.
    const name = String(station?.name || "").normalize('NFKC').toLowerCase()
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .filter(word => !/^(radio|fm|am|digital|online|live|stream|web|internet|music|hits?)$/.test(word)).join('');
    const nameKey = name && `${station.country || ''}:${name}`;
    const streamKey = String(station.url_resolved || station.url || '').trim();
    const faviconKey = String(station?.favicon || "").toLowerCase().replace(/\?.*$/, "");
    if ((nameKey && seenNames.has(nameKey)) || (faviconKey && seenFavicons.has(faviconKey)) ||
        (streamKey && seenStreams.has(streamKey))) continue;
    if (nameKey) seenNames.add(nameKey);
    if (faviconKey) seenFavicons.add(faviconKey);
    if (streamKey) seenStreams.add(streamKey);
    ids.push(station.id);
    if (!scores && ids.length >= limit) break;
    if (scores && !options.country && countries.size < Math.min(4, limit)) {
      const country = station.country.trim().toLowerCase();
      if (!countries.has(country)) reserved.add(station.id);
      countries.add(country);
    }
  }
  if (scores && ids.length > limit) {
    // Do not lose rising stations or global diversity at the final page cut.
    // Keep the relative ranking of the selected IDs and the same payload cap.
    const rising = ids.filter(id => scores.get(id)!.rise > 0)
      .sort((a,b) => scores.get(b)!.rise - scores.get(a)!.rise).slice(0, 8);
    for (const id of rising) if (reserved.size < limit) reserved.add(id);
    for (const id of ids) {
      if (reserved.size === limit) break;
      reserved.add(id);
    }
    const winners = ids.filter(id => reserved.has(id));
    ids.splice(0, ids.length, ...winners);
  }
  if (!ids.length) return [];
  const page = await pool.query(
    `SELECT ${discoverySelection(options.compact)} FROM stations
     WHERE id=ANY($4::text[]) AND ${eligible} ORDER BY ${order}`,
    [...filters, ids],
  );
  if (!scores) return page.rows.map(fromPostgres);
  const cards = new Map(page.rows.map(row => [row.id, row]));
  return ids.filter(id => cards.has(id)).map(id => ({
    ...fromPostgres(cards.get(id)), homePopularity: scores.get(id),
  }));
}

export async function getGeoStationsFromPostgres(limit: number): Promise<any[]> {
  const result = await getPostgresPool().query(
    `SELECT * FROM stations WHERE (is_list_visible IS TRUE OR COALESCE(visibility_expires_at<=now(),false)) AND latitude IS NOT NULL AND longitude IS NOT NULL
     ORDER BY votes DESC LIMIT $1`,
    [boundedInteger(limit, 1000, 5_000)],
  );
  return result.rows.map(fromPostgres);
}

export async function getNearbyStationsFromPostgres(options: {
  latitude?: number; longitude?: number; radiusKm: number; limit: number;
  country?: string; excludeBroken?: boolean; userCountry?: string;
  compact?: boolean;
}): Promise<any[]> {
  const hasCoordinates = options.latitude !== undefined || options.longitude !== undefined;
  if (!hasCoordinates) {
    if (!options.country) return [];
    return (await listStationsFromPostgres({
      country: options.country, excludeBroken: options.excludeBroken,
      page: 1, limit: boundedInteger(options.limit,12,50),sort: 'votes',
      compact: options.compact,
    })).stations.map((station) => ({ ...station,distance: null }));
  }
  const lat = options.latitude!, lng = options.longitude!;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180) {
    throw new TypeError('Valid latitude (-90..90) and longitude (-180..180) are required');
  }
  const radius = Number.isFinite(options.radiusKm) ? Math.min(Math.max(options.radiusKm,1),150) : 100;
  const deltaLat = radius/111;
  const deltaLng = Math.min(180,radius/Math.max(0.01,111*Math.cos(lat*Math.PI/180)));
  const result = await getPostgresPool().query(
    `WITH candidates AS (
       SELECT ${options.compact ? CARD_SELECTION : '*'},6371*2*asin(sqrt(LEAST(1.0,GREATEST(0.0,
         power(sin(radians(latitude-$1)/2),2)+cos(radians($1))*cos(radians(latitude))*
         power(sin(radians(longitude-$2)/2),2))))) AS distance
       FROM stations
       WHERE latitude BETWEEN $1-$3 AND $1+$3
         AND abs(mod((longitude-$2+540)::numeric,360)-180)<=$4
         AND ($5='' OR lower(country)=lower($5)) AND (is_list_visible IS TRUE OR COALESCE(visibility_expires_at<=now(),false)) AND $6::boolean
     ) SELECT * FROM candidates WHERE distance<=$9
       ORDER BY COALESCE(country ILIKE $7,false) DESC,
       (NULLIF(btrim(favicon),'') IS NOT NULL AND favicon NOT IN ('null','undefined')) DESC,
       distance ASC,votes DESC,id ASC LIMIT $8`,
    [lat,lng,deltaLat,deltaLng,options.country || '',true,
      containsPattern(options.userCountry || ''),boundedInteger(options.limit,12,50),radius],
  );
  if (!result.rows.length && radius<100) return getNearbyStationsFromPostgres({ ...options,radiusKm:100,limit:Math.min(boundedInteger(options.limit,12,50),10) });
  return result.rows.map((row) => ({ ...fromPostgres(row),distance:Math.round(Number(row.distance)*10)/10 }));
}

export async function getStationStatsFromPostgres(): Promise<{
  total: number; working: number; broken: number; workingPercentage: number; lastUpdated: string;
}> {
  const result = await getPostgresPool().query<{
    total: string; working: string; broken: string;
  }>(
    `SELECT count(*)::text total,
       count(*) FILTER (WHERE last_check_ok)::text working,
       count(*) FILTER (WHERE NOT last_check_ok)::text broken FROM stations`,
  );
  const total = Number(result.rows[0]?.total || 0);
  const working = Number(result.rows[0]?.working || 0);
  return {
    total, working, broken: Number(result.rows[0]?.broken || 0),
    workingPercentage: total ? Math.round(working / total * 100) : 0,
    lastUpdated: new Date().toISOString(),
  };
}

// Resolve membership from the page station, never from a client-supplied group.
export async function getMediaGroupStations(stationId: string, offset: number) {
  const limit = 30;
  const { rows } = await getPostgresPool().query(
    `SELECT ${discoverySelection(true)} FROM stations
       WHERE media_group_id = (
         SELECT media_group_id FROM stations WHERE id=$1 AND btrim(media_group_id)<>''
           AND (is_list_visible IS TRUE OR visibility_expires_at<=now())
       ) AND id<>$1 AND (is_list_visible IS TRUE OR visibility_expires_at<=now())
       AND NULLIF(redirect_to_slug,'') IS NULL
       AND COALESCE(NULLIF(url_resolved,''),NULLIF(url,'')) IS NOT NULL
       ORDER BY votes DESC NULLS LAST, id LIMIT $2 OFFSET $3`,
    [stationId, limit + 1, offset],
  );
  return { stations: rows.slice(0, limit).map(stationCardFromPostgres), nextOffset: rows.length > limit ? offset + limit : null };
}

export async function getRelatedStationsFromPostgres(stationId: string, limit: number, compact = false): Promise<any[] | null> {
  const source = await postgresStation(stationId);
  if (!source) return null;
  // Use catalogue membership even when the stream's raw tags are absent.
  // Compare whole tokens for legacy stations. "pop" must not match "k-pop",
  // and a percent or underscore in a station tag is never a wildcard.
  const labels = new Set([source.country, source.state, source.language, source.name]
    .filter(Boolean).map(value => String(value).trim().toLowerCase()));
  const genres = [...new Set([...(source.genres || []), source.genre, ...String(source.tags || '').split(',')]
    .filter(value => typeof value === 'string').map(value => value.trim().toLowerCase())
    .filter(value => value && !labels.has(value) && !/^(radio|fm|am|online|stream|music)$/.test(value)))].slice(0, 5);
  const slugs = [...new Set(genres.flatMap(discoveryGenreKeys).filter(Boolean))];
  const tags = [...new Set([...genres, ...slugs, ...slugs.map(slug => slug.replace(/-/g, ' '))])];
  const result = await getPostgresPool().query(
    `SELECT ${discoverySelection(compact)} FROM stations WHERE id<>$1 AND (is_list_visible IS TRUE OR COALESCE(visibility_expires_at<=now(),false))
       AND ($2='' OR lower(country)=lower($2))
       AND (cardinality($3::text[])=0
         OR id IN (SELECT station_id FROM station_genres WHERE genre_slug=ANY($4::text[]))
         OR id IN (SELECT id FROM stations WHERE lower(source->>'genre')=ANY($3::text[]))
         OR (tags_raw ILIKE ANY($5::text[]) AND EXISTS (
           SELECT 1 FROM unnest(string_to_array(tags_raw,',')) AS tag WHERE lower(btrim(tag))=ANY($3::text[]))))
     ORDER BY votes DESC,click_count DESC,id ASC LIMIT $6`,
    [String(source._id), source.country || "", tags, slugs, tags.map(containsPattern), boundedInteger(limit, 12, 500)],
  );
  return result.rows.map(fromPostgres);
}

export async function getRandomCountryStationFromPostgres(country: string): Promise<any | null> {
  const result = await getPostgresPool().query(
    "SELECT * FROM stations WHERE (is_list_visible IS TRUE OR COALESCE(visibility_expires_at<=now(),false)) AND lower(country)=lower($1) ORDER BY random() LIMIT 1",
    [country],
  );
  return fromPostgres(result.rows[0]);
}

export interface PostgresStationListOptions {
  country?: string; state?: string; exactState?: boolean; genre?: string; tags?: string; language?: string;
  search?: string; sort?: string; excludeBroken?: boolean; excludeIds?: string[];
  minVotes?: number; createdAfter?: Date; page: number; limit: number;
  hasLogo?: boolean; codec?: string; minBitrate?: number;
  compact?: boolean;
  /** Internal SSR fallback only; public browsing retains its existing order. */
  seoQualitySample?: boolean;
}

export async function listStationsFromPostgres(options: PostgresStationListOptions,
  query = (text: string, values: any[]) => getPostgresPool().query(text, values),
): Promise<{
  stations: any[]; totalCount: number; count: number;
  pagination: { page: number; limit: number; total: number; pages: number };
}> {
  const values: unknown[] = [];
  // This is a public catalog reader. excludeBroken=false is a legacy client
  // preference, not permission to bypass current native health visibility.
  const conditions: string[] = ['(is_list_visible IS TRUE OR COALESCE(visibility_expires_at<=now(),false))'];
  if (options.seoQualitySample) conditions.push('no_index IS NOT TRUE', "slug IS NOT NULL AND slug<>''");
  let genreCandidates = '';
  const bind = (value: unknown): string => { values.push(value); return `$${values.length}`; };
  if (options.country) conditions.push(`lower(country)=lower(${bind(options.country)})`);
  if (options.state) {
    const names = /^(wien|vienna)$/i.test(options.state) ? ['Wien', 'Vienna'] : [options.state];
    conditions.push(options.exactState
      ? `lower(btrim(state)) IN (SELECT lower(btrim(value)) FROM unnest(${bind(names)}::text[]) AS names(value))`
      : `state ILIKE ANY(${bind(names.map(containsPattern))}::text[])`);
  }
  if (options.tags) conditions.push(`tags_raw ILIKE ${bind(containsPattern(options.tags))}`);
  if (options.genre) {
    const normalized = bind(discoveryGenreKeys(options.genre));
    const name = bind(options.genre);
    // Keep all three historical match paths, but collect indexed IDs once.
    // OR-ing the source fallback into every station row forced decompression
    // of the complete archived JSON (including every translated article).
    const pattern = bind(containsPattern(options.genre));
    genreCandidates = `genre_matches AS MATERIALIZED (
      SELECT station_id AS id FROM station_genres WHERE genre_slug=ANY(${normalized}::text[])
      UNION SELECT id FROM stations WHERE lower(source->>'genre')=lower(${name})
      UNION SELECT id FROM stations WHERE tags_raw ILIKE ${pattern}
        AND EXISTS (SELECT 1 FROM unnest(string_to_array(tags_raw,',')) AS tag WHERE lower(btrim(tag))=lower(${name}))
    ),`;
    conditions.push('id IN (SELECT id FROM genre_matches)');
  }
  if (options.language) conditions.push(`language ILIKE ${bind(containsPattern(options.language))}`);
  let searchOrder = '';
  if (options.search) {
    const search=stationSearchSql(options.search,bind);
    conditions.push(search.where);
    searchOrder=search.order;
  }
  if (options.excludeIds?.length) conditions.push(`NOT (id=ANY(${bind(options.excludeIds)}::text[]))`);
  if (Number.isFinite(options.minVotes) && options.minVotes! > 0) conditions.push(`votes>=${bind(options.minVotes)}`);
  if (options.createdAfter) {
    const date = bind(options.createdAfter);
    conditions.push(`(created_at>=${date} OR CASE WHEN source->>'lastChangeTime' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
      THEN (source->>'lastChangeTime')::timestamptz>=${date} ELSE false END
      OR CASE WHEN source->>'clickTimestamp' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
      THEN (source->>'clickTimestamp')::timestamptz>=${date} ELSE false END)`);
  }
  if (options.hasLogo !== undefined) conditions.push(`(has_logo OR NULLIF(btrim(favicon),'') IS NOT NULL)=${bind(options.hasLogo)}`);
  if (options.codec) conditions.push(`lower(codec)=lower(${bind(options.codec)})`);
  if (Number.isFinite(options.minBitrate)) conditions.push(`bitrate>=${bind(options.minBitrate)}`);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sortMap: Record<string, string> = { az:'name ASC',za:'name DESC',newest:'created_at DESC',oldest:'created_at ASC',votes:'votes DESC,click_count DESC' };
  const numericNamesLast = ['az','za'].includes(options.sort || '') ? "(btrim(name) ~ '^[0-9]') ASC," : '';
  const order = options.seoQualitySample ? 'votes DESC,id ASC'
    : searchOrder + numericNamesLast + `${sortMap[options.sort || 'votes'] || sortMap.votes},(btrim(COALESCE(favicon,'')) ~* '^(https?://.+|data:image/.+)') DESC,id ASC`;
  const page = boundedInteger(options.page, 1, 1_000_000);
  const limit = boundedInteger(options.limit, 25, 500);
  // Select the bounded ID page before loading wide station/source columns.
  // This permits a narrow top-N sort instead of sorting full catalog rows
  // for the window. Reapply the identical order only to the selected page.
  // One statement gives count and page the same MVCC snapshot, including empty pages.
  const result = await query(
    `WITH ${genreCandidates} page_ids AS MATERIALIZED (SELECT id FROM stations ${where}
       ORDER BY ${order} LIMIT ${bind(limit)} OFFSET ${bind((page-1)*limit)}),
     selected AS (SELECT ${discoverySelection(options.compact)},row_number() OVER (ORDER BY ${order}) AS _position
       FROM stations WHERE id IN (SELECT id FROM page_ids))
     SELECT selected.*,(SELECT count(*)::integer FROM stations ${where}) AS _total
     FROM (SELECT 1) anchor LEFT JOIN selected ON true ORDER BY selected._position`, values,
  );
  const total = result.rows[0]?._total || 0;
  return {
    stations: result.rows.filter((row) => row.id != null).map(fromPostgres),totalCount: total,count: total,
    pagination: { page,limit,total,pages: Math.ceil(total/limit) },
  };
}

export async function stationSlugExists(candidate: string, excludedId: string): Promise<boolean> {
  const result = await getPostgresPool().query("SELECT 1 FROM stations WHERE slug=$1 AND id<>$2 LIMIT 1", [candidate, excludedId]);
  return Boolean(result.rowCount);
}

export async function updateStationDerivedFields(stationId: string, update: { slug: string; noIndex?: true }): Promise<void> {
  await getPostgresPool().query(
    "UPDATE stations SET slug=$2,no_index=COALESCE($3,no_index),updated_at=now() WHERE id=$1",
    [stationId,update.slug,update.noIndex ?? null],
  );
}

export async function getStationByIdentifier(identifier: string): Promise<any | null> {
  return postgresStation(identifier);
}

export async function getPublicStationByIdentifier(identifier: string): Promise<any | null> {
  const station = await postgresStation(identifier);
  return station?.isListVisible !== false ? station : null;
}
