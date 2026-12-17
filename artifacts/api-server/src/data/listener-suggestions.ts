import { genreDisplayName } from '@workspace/seo-shared/genre-localization';
import { SEO_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { getPostgresPool } from '../postgres-runtime';
import { canonicalGenreKey, equivalentGenreKeys } from '../seo/genre-canonical';
import { publicUserIdentity } from '../utils/public-user-identity';
import { publicProfileHasPremium, publicProfileSubscriptionColumns, topRecentGenreSql, type PublicProfileSubscriptionRow } from './public-profile-card';
import { resolveStationId } from './station-identity-store';

export type ListenerContext = { limit: number } & (
  | { surface: 'home' | 'catalog' }
  | { surface: 'station'; stationId: string }
  | { surface: 'genre'; genre: string }
);

type ProfileRow = PublicProfileSubscriptionRow & { id: string; slug: string | null };
type SuggestionRow = ProfileRow & {
  shared: number;
  follows_you: boolean;
  top_genre: string | null;
  favorite: string | null;
};

const visibleStation = '(s.is_list_visible IS TRUE OR s.visibility_expires_at<=now())';

// Each branch samples via existing station, viewer or profile indexes. Only
// this bounded union gets scored. A contextual rail never falls back to a
// generic profile when the requested audience is sparse.
const stationSeeds = `
  SELECT f.user_id AS id FROM user_favorites f
  WHERE f.station_id=$3 AND EXISTS (SELECT 1 FROM stations s WHERE s.id=$3 AND ${visibleStation})
  ORDER BY f.created_at DESC LIMIT 192`;

type StationMatch = 'favorite' | 'regular' | 'similar';

// Decide whether a tier has any eligible people *after* applying social
// exclusions. Otherwise a single blocked favorite would hide the next tier.
const socialExclusions = `
  u.id IS DISTINCT FROM $1::text
  AND NOT EXISTS (SELECT 1 FROM user_follows WHERE follower_id=$1 AND following_id=u.id)
  AND NOT EXISTS (SELECT 1 FROM direct_chat_blocks b
    WHERE (b.user_id=$1 AND b.blocked_user_id=u.id) OR (b.user_id=u.id AND b.blocked_user_id=$1))
  AND NOT EXISTS (SELECT 1 FROM station_chat_blocks b
    WHERE (b.user_id=$1 AND b.blocked_user_id=u.id) OR (b.user_id=u.id AND b.blocked_user_id=$1))`;

// One snapshot, one reason for the entire sheet. Avoid loading history when
// a public favorite exists, and never query listener history for guests.
const stationAudienceSql = `
  WITH target AS MATERIALIZED (
    SELECT s.id,s.country_code,s.country,s.state,s.language,s.name,s.tags_raw,s.source->>'genre' AS genre
    FROM stations s WHERE s.id=$3 AND ${visibleStation}
      AND ($1::text IS NULL OR EXISTS (SELECT 1 FROM users WHERE id=$1 AND status='active'))
  ), candidates AS NOT MATERIALIZED (
    SELECT u.id FROM users u WHERE u.status='active' AND u.is_public_profile IS TRUE AND ${socialExclusions}
  ), fans AS MATERIALIZED (
    SELECT f.user_id AS id,f.created_at AS recent FROM user_favorites f
    CROSS JOIN LATERAL (SELECT 1 FROM candidates WHERE id=f.user_id LIMIT 1) allowed
    WHERE f.station_id=$3 AND EXISTS (SELECT 1 FROM target)
    ORDER BY f.created_at DESC LIMIT 192
  ), frequent AS (
    SELECT h.user_id AS id,max(h.listened_at) AS recent FROM listening_history h
    WHERE $1::text IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fans) AND EXISTS (SELECT 1 FROM target)
      AND h.station_id=$3 AND h.interaction_type='listen' AND h.listen_duration>0
      AND h.listened_at BETWEEN now()-interval '720 hours' AND now()
    GROUP BY h.user_id
    HAVING sum(h.listen_duration)>=1800 AND count(DISTINCT (h.listened_at AT TIME ZONE 'UTC')::date)>=3
  ), regulars AS MATERIALIZED (
    SELECT h.id,h.recent FROM frequent h
    CROSS JOIN LATERAL (SELECT 1 FROM candidates WHERE id=h.id LIMIT 1) allowed
    WHERE EXISTS (SELECT 1 FROM listening_activity a WHERE a.user_id=h.id AND a.audience='everyone')
    ORDER BY h.recent DESC,h.id LIMIT 192
  ), genres AS MATERIALIZED (
    SELECT DISTINCT g.slug
    FROM target t CROSS JOIN LATERAL (
      SELECT genre_slug AS slug FROM station_genres WHERE station_id=t.id
      UNION ALL
      SELECT regexp_replace(lower(trim(tag)), '[[:space:]_]+', '-', 'g')
      FROM unnest(string_to_array(concat_ws(',',t.genre,t.tags_raw),',')) tag
      WHERE NOT EXISTS (SELECT 1 FROM station_genres WHERE station_id=t.id)
    ) g
    WHERE NOT EXISTS (SELECT 1 FROM fans) AND NOT EXISTS (SELECT 1 FROM regulars)
      AND length(g.slug) BETWEEN 1 AND 80
      AND g.slug NOT IN ('all','other','others','unknown','various','misc','general','radio','fm','am',
                         'online','stream','live','music','web-radio','internet-radio','local','international')
      AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY[t.name,t.country,t.country_code,t.state,t.language]) label
        WHERE g.slug=regexp_replace(lower(trim(label)), '[[:space:]_]+', '-', 'g'))
    ORDER BY g.slug LIMIT 5
  ), neighbors AS (
    -- Cap eligible favorites per genre, not raw stations. Even a long prefix
    -- of hidden stations or private profiles should not leave the sheet empty.
    SELECT DISTINCT ON (r.user_id) r.user_id AS id,r.name,r.local,r.created_at
    FROM genres g CROSS JOIN LATERAL (
      SELECT f.user_id,f.created_at,sg.station_id,left(trim(s.name),120) AS name,
        coalesce(s.country_code=(SELECT country_code FROM target),false) AS local
      FROM station_genres sg CROSS JOIN LATERAL (
        SELECT f.user_id,f.created_at FROM user_favorites f
        CROSS JOIN LATERAL (SELECT 1 FROM candidates WHERE id=f.user_id LIMIT 1) allowed
        WHERE f.station_id=sg.station_id ORDER BY f.created_at DESC LIMIT 8
      ) f JOIN stations s ON s.id=sg.station_id
      WHERE sg.genre_slug=g.slug AND sg.station_id<>$3
        AND ${visibleStation} AND nullif(trim(s.name),'') IS NOT NULL
      ORDER BY sg.station_id LIMIT 192
    ) r ORDER BY r.user_id,r.local DESC,r.created_at DESC,r.station_id
  ), matches AS (
    SELECT id,'favorite' AS reason,NULL::text AS matched,false AS local,recent FROM fans
    UNION ALL SELECT id,'regular',NULL,false,recent FROM regulars
    UNION ALL (SELECT id,'similar',name,local,created_at FROM neighbors ORDER BY local DESC,created_at DESC,id LIMIT 192)
  ), mine AS MATERIALIZED (
    SELECT f.station_id FROM user_favorites f JOIN stations s ON s.id=f.station_id
    WHERE f.user_id=$1 AND ${visibleStation} ORDER BY f.created_at DESC LIMIT 32
  ), ranked AS (
    SELECT m.*,CASE WHEN $1::text IS NOT NULL THEN
      2 * EXISTS (SELECT 1 FROM user_favorites f WHERE f.user_id=m.id AND f.station_id IN (SELECT station_id FROM mine))::int
      + EXISTS (SELECT 1 FROM user_follows WHERE follower_id=m.id AND following_id=$1)::int
    ELSE 0 END AS score
    FROM matches m ORDER BY score DESC,local DESC,recent DESC,id LIMIT $2
  )
  SELECT r.id,r.reason,r.matched,u.username,u.full_name,u.slug,u.avatar,
    u.source->>'profileImageUrl' AS profile_image_url,${publicProfileSubscriptionColumns}
  FROM ranked r JOIN users u ON u.id=r.id LEFT JOIN subscriptions sub ON sub.user_id=u.id
  ORDER BY r.score DESC,r.local DESC,r.recent DESC,r.id`;

const genreSeeds = `
  (SELECT user_id AS id FROM (SELECT user_id,audience FROM listening_activity ORDER BY user_id DESC LIMIT 1024) recent
   WHERE audience='everyone' ORDER BY user_id DESC LIMIT 128)
  UNION
  (SELECT DISTINCT h.user_id AS id FROM (
    SELECT station_id FROM station_genres WHERE genre_slug=ANY($3::text[])
    ORDER BY station_id LIMIT 32
  ) g CROSS JOIN LATERAL (
    SELECT user_id FROM listening_history WHERE station_id=g.station_id
      AND listened_at>=now()-interval '30 days'
    ORDER BY listened_at DESC LIMIT 24
  ) h JOIN listening_activity a ON a.user_id=h.user_id AND a.audience='everyone'
  ORDER BY h.user_id LIMIT 128)`;

const directorySeeds = `
  (SELECT id FROM users WHERE is_public_profile AND status='active'
   ORDER BY id DESC LIMIT 128)
  UNION
  (SELECT follower_id AS id FROM user_follows WHERE following_id=$1 LIMIT 24)
  UNION
  SELECT f.user_id AS id FROM (
    (SELECT station_id FROM mine ORDER BY created_at DESC LIMIT 8)
    UNION
    (SELECT station_id FROM listened ORDER BY seconds DESC LIMIT 8)
  ) preferences CROSS JOIN LATERAL (
    SELECT user_id FROM user_favorites WHERE station_id=preferences.station_id
    ORDER BY created_at DESC LIMIT 8
  ) f`;

// Compare whole tags (never e.g. pop with k-pop). Old clients sometimes
// recorded the localized display label, e.g. Türkü instead of turkish-folk.
const normalizedTag = (tag: string) => tag.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/ı/g, 'i').replace(/[\s_&.]+/g, '-').replace(/^-+|-+$/g, '');

function listenerGenreKeys(genre: string) {
  const key = normalizedTag(genre);
  const slug = key === 'turku' ? 'turkish-folk' : key === 'caz' ? 'jazz' : key;
  // Never transliterate non-Latin names into unrelated partial ASCII keys.
  if (/[^a-z0-9-]/.test(slug)) return [slug];
  const canonical = canonicalGenreKey(slug);
  return [...new Set([
    ...equivalentGenreKeys(canonical),
    ...SEO_LANGUAGES.filter(lang => lang.enabled)
      .map(lang => normalizedTag(genreDisplayName({ slug: canonical }, lang.code))),
  ].filter(Boolean))];
}

const requestedGenre = `trim(both '-' from regexp_replace(regexp_replace(
  lower(translate(normalize(c.top_genre, NFKD),'ı','i')), '[\u0300-\u036f]', '', 'g'
), '[[:space:]_&.]+', '-', 'g'))=ANY($3::text[])`;

function suggestionSql(surface: ListenerContext['surface']) {
  const seeds = surface === 'station' ? stationSeeds : surface === 'genre' ? genreSeeds : directorySeeds;
  return `WITH viewer AS MATERIALIZED (
    SELECT id, preferences->>'profileChatLanguage' AS language,
      nullif(lower(trim(source#>>'{location,country}')), '') AS country,
      (${topRecentGenreSql('u.id', true)}) AS genre
    FROM users u WHERE u.id=$1 AND u.status='active'
  ), mine AS MATERIALIZED (
    SELECT station_id,f.created_at FROM user_favorites f JOIN stations s ON s.id=f.station_id
    WHERE f.user_id=$1 AND ${visibleStation}
  ), listened AS MATERIALIZED (
    SELECT station_id,sum(listen_duration) AS seconds FROM listening_history
    WHERE user_id=$1 AND interaction_type='listen' AND listen_duration>0
      AND listened_at>=now()-interval '30 days' GROUP BY station_id
  ), seeds AS MATERIALIZED (${seeds}), eligible AS MATERIALIZED (
    SELECT u.id, u.created_at,
      EXISTS (SELECT 1 FROM user_follows WHERE follower_id=u.id AND following_id=$1) AS follows_you,
      CASE WHEN a.audience='everyone' THEN (${topRecentGenreSql('u.id', true)}) END AS top_genre,
      CASE WHEN v.language ~ '^[a-z]{2,3}$' AND v.language=u.preferences->>'profileChatLanguage' THEN 5 ELSE 0 END
        + CASE WHEN v.country=lower(trim(u.source#>>'{location,country}')) THEN 5 ELSE 0 END AS locale_score
    FROM seeds CROSS JOIN LATERAL (
      SELECT id,created_at,preferences,source FROM users
      WHERE id=seeds.id AND is_public_profile IS TRUE AND status='active' LIMIT 1
    ) u
    LEFT JOIN listening_activity a ON a.user_id=u.id
    LEFT JOIN viewer v ON true
    WHERE ($1::text IS NULL OR v.id IS NOT NULL)
      AND ${socialExclusions}
  ), ranked AS (
    SELECT c.id,c.follows_you,c.top_genre,f.shared,f.favorite,f.recent,
      least(30,10*f.shared)
        + CASE WHEN v.genre=c.top_genre THEN 25 ELSE 0 END
        + least(20,10*f.similar)
        + CASE WHEN c.follows_you THEN 10 ELSE 0 END
        + c.locale_score
        + CASE WHEN c.created_at>now()-interval '14 days' THEN 5 ELSE 0 END AS score
    FROM eligible c LEFT JOIN viewer v ON true
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE f.station_id IN (SELECT station_id FROM mine))::int AS shared,
        count(*) FILTER (WHERE f.station_id IN (SELECT station_id FROM listened))::int AS similar,
        (array_agg(left(trim(s.name),120) ORDER BY f.created_at DESC, f.station_id)
          FILTER (WHERE nullif(trim(s.name),'') IS NOT NULL))[1] AS favorite,
        max(f.created_at) AS recent
      FROM user_favorites f JOIN stations s ON s.id=f.station_id AND ${visibleStation}
      WHERE f.user_id=c.id
    ) f
    WHERE ${surface === 'genre' ? requestedGenre : 'f.favorite IS NOT NULL OR c.top_genre IS NOT NULL OR c.follows_you'}
    ORDER BY score DESC, f.recent DESC NULLS LAST, c.id LIMIT $2
  )
  SELECT r.id,r.follows_you,r.top_genre,r.shared,r.favorite,
    u.username,u.full_name,u.slug,u.avatar,u.source->>'profileImageUrl' AS profile_image_url,
    ${publicProfileSubscriptionColumns}
  FROM ranked r JOIN users u ON u.id=r.id LEFT JOIN subscriptions sub ON sub.user_id=u.id
  ORDER BY r.score DESC,r.recent DESC NULLS LAST,r.id`;
}

function profile(row: ProfileRow) {
  return {
    _id: row.id, ...publicUserIdentity(row), slug: row.slug,
    isPremium: publicProfileHasPremium(row), isPublicProfile: true, status: 'active',
  };
}

export async function pgListenerSuggestions(context: ListenerContext, viewerId: string | null) {
  const values: unknown[] = [viewerId, context.limit];
  if (context.surface === 'station') {
    const id = await resolveStationId(context.stationId);
    if (!id) return [];
    values.push(id);
  } else if (context.surface === 'genre') {
    values.push(listenerGenreKeys(context.genre));
  }
  const { rows } = await getPostgresPool().query<SuggestionRow>(suggestionSql(context.surface), values);
  return rows.map(row => ({
    ...profile(row),
    ...(viewerId ? { sharedFavoriteCount: row.shared, followsYou: row.follows_you } : {}),
    ...(row.top_genre ? { topRecentGenre: row.top_genre } : {}),
    ...(row.favorite ? { recentFavoriteName: row.favorite } : {}),
  }));
}

export async function pgStationAudience(context: Extract<ListenerContext, { surface: 'station' }>, viewerId: string | null) {
  const id = await resolveStationId(context.stationId);
  if (!id) return { stationMatch: null, users: [] };
  const { rows } = await getPostgresPool().query<ProfileRow & { reason: StationMatch; matched: string | null }>(
    stationAudienceSql, [viewerId, context.limit, id],
  );
  return {
    stationMatch: rows[0]?.reason ?? null,
    users: rows.map(row => ({
      ...profile(row),
      ...(row.matched ? { matchedStationName: row.matched } : {}),
    })),
  };
}
