// English is bit 0 in the immutable mask in 0035_station_description_summary.sql.
// Only inspect the large JSONB articles for stations with an editorial draft.
export const aboutStateSql = `CASE
  WHEN a.station_id IS NULL THEN NULL
  WHEN a.station_slug IS DISTINCT FROM s.slug OR a.station_name IS DISTINCT FROM s.name
    OR a.country_code IS DISTINCT FROM s.country_code THEN 'changed'
  WHEN s.descriptions->'en'->>'full' = a.full_text AND s.descriptions->'en'->>'meta' = a.meta_text THEN 'applied'
  WHEN COALESCE(s.descriptions->'en','{}'::jsonb) = a.baseline THEN 'draft'
  ELSE 'changed' END`;

export function stationAboutFilterSql(value: string) {
  switch (value) {
    case 'all': return 'TRUE';
    case 'present': return '(d.full_mask & 1) = 1';
    case 'missing': return '(d.full_mask & 1) = 0';
    case 'missing-meta': return '(d.meta_mask & 1) = 0';
    // A dated comparison, never a statement about the current public page.
    case 'snapshot-diff': return "a.web_snapshot ?| ARRAY['excerpt','meta']";
    case 'pilot': return 'a.station_id IS NOT NULL';
    case 'draft':
    case 'applied':
    case 'changed':
      return `a.station_id IS NOT NULL AND (${aboutStateSql}) = '${value}'`;
    default: return null;
  }
}
