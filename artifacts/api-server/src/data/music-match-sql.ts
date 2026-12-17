// The caller supplies parameter placeholders and the same public-profile search
// and block predicates used by the ordinary directory. No raw text enters SQL.
const modes = ['match_favorites', 'match_genres', 'match_live', 'match_taste', 'match_language'] as const;
export type MusicMatchMode = typeof modes[number];
export function isMusicMatchMode(value: string | undefined): value is MusicMatchMode {
  return modes.some(mode => mode === value);
}

const visibleStation = '(s.is_list_visible IS TRUE OR s.visibility_expires_at <= now())';
const commonFavorites = `shared AS (
  SELECT f.user_id AS id, count(*)::float8 AS common
  FROM viewer v JOIN user_favorites mine ON mine.user_id=v.id
  JOIN stations s ON s.id=mine.station_id AND ${visibleStation}
  JOIN user_favorites f ON f.station_id=mine.station_id
  JOIN candidates c ON c.id=f.user_id
  GROUP BY f.user_id
)`;

// Match only the top genre already shown on public profile cards. Neither
// individual history nor a member's less common genres leave the database.
const topGenres = `genres AS (
  SELECT DISTINCT ON (id) id, genre
  FROM (
    SELECT h.user_id AS id, h.listen_duration,
      lower(regexp_replace(trim(split_part(coalesce(
        nullif(nullif(lower(trim(h.genre)), ''), 'unknown'), s.tags_raw, ''
      ), ',', 1)), '[[:space:]_]+', '-', 'g')) AS genre
    FROM listening_history h
    JOIN (SELECT id FROM candidates UNION ALL SELECT id FROM viewer) members ON members.id=h.user_id
    LEFT JOIN stations s ON s.id=h.station_id
    WHERE h.interaction_type='listen' AND h.listen_duration>0
      AND h.listened_at >= now() - interval '30 days'
  ) recent WHERE genre NOT IN ('','unknown') AND length(genre)<=80
  GROUP BY id,genre ORDER BY id,sum(listen_duration) DESC,genre
), same_genre AS (
  SELECT g.id FROM viewer v JOIN genres mine ON mine.id=v.id
  JOIN genres g ON g.genre=mine.genre AND g.id<>v.id
)`;

function ranking(mode: MusicMatchMode): string {
  switch (mode) {
    case 'match_favorites':
      return `${commonFavorites}, scores AS (SELECT id,common AS score FROM shared)`;
    case 'match_genres':
      return `${topGenres}, scores AS (SELECT id,1 AS score FROM same_genre)`;
    case 'match_taste':
      // Visible favorite overlap (Jaccard) keeps enormous lists from winning
      // automatically. A shared top genre can also surface new listeners.
      return `${commonFavorites}, ${topGenres}, counts AS (
        SELECT f.user_id AS id, count(*) AS n FROM user_favorites f
        JOIN (SELECT id FROM shared UNION ALL SELECT id FROM viewer) members ON members.id=f.user_id
        JOIN stations s ON s.id=f.station_id AND ${visibleStation}
        GROUP BY f.user_id
      ), scores AS (
        SELECT coalesce(j.id,g.id) AS id,
          0.7*coalesce(j.common/nullif(mine.n+theirs.n-j.common,0),0)
          + CASE WHEN g.id IS NOT NULL THEN 0.3 ELSE 0 END AS score
        FROM shared j FULL JOIN same_genre g ON j.id=g.id
        CROSS JOIN viewer v LEFT JOIN counts mine ON mine.id=v.id
        LEFT JOIN counts theirs ON theirs.id=j.id
      )`;
    case 'match_language':
      // Opt-in chat language only. Do not infer this from residence, app
      // locale, station language, request headers, or the user's name.
      return `scores AS (
        SELECT c.id,1 AS score FROM candidates c JOIN users p ON p.id=c.id
        JOIN viewer v ON p.preferences->>'profileChatLanguage'=v.chat_language
        WHERE v.chat_language ~ '^[a-z]{2,3}$'
      )`;
    case 'match_live':
      // Resolve both presences server-side. A caller cannot pass an arbitrary
      // station id or see someone who shares only with their own followers.
      return `scores AS (
        SELECT c.id,1 AS score,least(mine.expires_at,a.expires_at) AS match_until, s.id AS match_station
        FROM viewer v JOIN listening_activity mine ON mine.user_id=v.id
        JOIN stations s ON s.id=mine.station_id AND ${visibleStation}
        JOIN listening_activity a ON a.station_id=mine.station_id
        JOIN candidates c ON c.id=a.user_id
        WHERE v.is_public_profile IS TRUE AND mine.audience IN ('everyone','followers')
          AND mine.expires_at>now() AND a.expires_at>now()
          AND (a.audience='everyone' OR (a.audience='followers' AND EXISTS (
            SELECT 1 FROM user_follows f WHERE f.follower_id=v.id AND f.following_id=a.user_id
          )))
      )`;
  }
}

// Materialize the ranked ids once to keep totals and pages consistent. Expand
// identities and counts only after paging, not once for every candidate.
export function musicMatchSql(mode: MusicMatchMode, viewer: string, where: string, limit: string, offset: string) {
  return `WITH viewer AS (
    SELECT id,preferences->>'profileChatLanguage' AS chat_language,is_public_profile
    FROM users WHERE id=${viewer} AND status='active'
  ), candidates AS (
    SELECT u.id,u.created_at FROM users u ${where} AND u.status='active'
  ), ${ranking(mode)}, page AS (
    SELECT s.*,c.created_at FROM scores s JOIN candidates c ON c.id=s.id
    ORDER BY s.score DESC,c.created_at DESC,s.id LIMIT ${limit} OFFSET ${offset}
  )
  SELECT u.*, totals.total,
    ${mode === 'match_live' ? 'p.match_until,p.match_station,' : ''}
    favorites.favorite_count,favorites.last_favorited_at,
    (SELECT count(*)::int FROM user_follows f WHERE f.following_id=p.id) followers_count,
    (SELECT count(*)::int FROM user_follows f WHERE f.follower_id=p.id) following_count
  FROM (SELECT count(*)::int AS total FROM scores) totals LEFT JOIN page p ON true
  LEFT JOIN users u ON u.id=p.id
  LEFT JOIN LATERAL (
    SELECT count(*)::int favorite_count,max(f.created_at) last_favorited_at
    FROM user_favorites f JOIN stations s ON s.id=f.station_id AND ${visibleStation} WHERE f.user_id=p.id
  ) favorites ON true
  ORDER BY p.score DESC,p.created_at DESC,p.id`;
}
