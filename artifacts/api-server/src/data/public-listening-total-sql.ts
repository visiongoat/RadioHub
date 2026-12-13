// Matches totalSeconds in postgres-listening-store for a row from `users u`.
// Old history and imported totals may overlap, so use the larger baseline.
export const listeningSecondsWithHistorySql = (historySeconds: string) => `CASE
  WHEN jsonb_typeof(u.source->'listeningTotalSeconds')='number'
    AND u.source->'listeningTotalSeconds' >= '0'::jsonb
  THEN (u.source->>'listeningTotalSeconds')::numeric
  ELSE GREATEST(
    CASE WHEN jsonb_typeof(u.source->'totalListeningTime')='number'
      THEN (u.source->>'totalListeningTime')::numeric * 60 ELSE 0 END,
    ${historySeconds}
  ) END`;

export const publicListeningSecondsSql = listeningSecondsWithHistorySql(`(SELECT COALESCE(sum(h.listen_duration),0)
  FROM listening_history h WHERE h.user_id=u.id AND h.interaction_type='listen')`);
