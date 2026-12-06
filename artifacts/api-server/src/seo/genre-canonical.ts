import policy from './genre-canonical-policy.json';

export const genreKey = (value: string): string => value.normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 160);

// Only reviewed equivalences belong here. Related styles (rock/classic-rock,
// world/world-music, lo-fi/lo-fi-hip-hop) must retain their own identities.
const aliases = new Map(policy.groups.flatMap(group =>
  [group.canonical, ...group.aliases].map(alias => [genreKey(alias), group.canonical] as const)));

export function canonicalGenreKey(value: string): string {
  const key = genreKey(value);
  return aliases.get(key) || key;
}

/** Include legacy memberships until every historical row has been migrated. */
export function equivalentGenreKeys(value: string): string[] {
  const key = canonicalGenreKey(value);
  return [...new Set([key, ...[...aliases].filter(([, target]) => target === key).map(([alias]) => alias)])];
}

export function canonicalGenreTags(tags: string): string {
  const seen = new Set<string>();
  return tags.split(',').map(tag => tag.trim()).filter(Boolean).flatMap(tag => {
    const mapped = aliases.get(genreKey(tag));
    const key = mapped || `raw:${tag.toLowerCase()}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [mapped || tag];
  }).join(',');
}

export const genreAliasPairs = (): Array<[string, string]> =>
  [...aliases].filter(([source, target]) => source !== target);

/** Match complete comma-separated tags, never pop within k-pop or rock within hard-rock. */
export function genreTagPattern(values: string[]): RegExp | undefined {
  const keys = new Set(values.map(canonicalGenreKey).filter(Boolean));
  const names = [...keys];
  for (const group of policy.groups) if (keys.has(group.canonical)) names.push(...group.aliases);
  const patterns = [...new Set(names)].map(name => name
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-\s]+/g, '[-\\s]+'));
  return patterns.length ? new RegExp(`(^|,)\\s*(?:${patterns.join('|')})\\s*(,|$)`, 'i') : undefined;
}
