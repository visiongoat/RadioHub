import type { HomePopularityMetrics } from '../data/home-popular-store';

type Metrics = Pick<HomePopularityMetrics, 'listeners' | 'seconds' | 'today' | 'yesterday' | 'favorites'>;
type Entry = [id: string, activity: Metrics];
export type Snapshot = [country: string, entries: Entry[]][];
export type HomeActivity = ReadonlyMap<string, Metrics>;
type Candidate = {id: string; votes: number};
const zero: Metrics = { listeners: 0, seconds: 0, today: 0, yesterday: 0, favorites: 0 };

// Compare two complete rolling days. Shrink very small bases and require a second
// listener so a single device can't promote an otherwise silent station.
function growth({ today, yesterday }: Metrics) {
  return today >= 2 ? Math.max(0, today - yesterday) / (today + yesterday + 5) : 0;
}

// Log normalization prevents a single historical giant (or a marathon listener)
// from monopolising its dimension. Floors also dampen very sparse markets.
function scoreFor(activity: HomeActivity, votes: number) {
  let listeners = 10, seconds = 3600, favorites = 5;
  for (const m of activity.values()) {
    listeners = Math.max(listeners, m.listeners);
    seconds = Math.max(seconds, m.seconds);
    favorites = Math.max(favorites, m.favorites);
  }
  const dimension = (max: number, weight: number) => weight / Math.log1p(max);
  const l = dimension(listeners, .30), d = dimension(seconds, .25);
  const v = dimension(Math.max(10, votes), .20), f = dimension(favorites, .10);
  return (m: Metrics, votes: number) => l * Math.log1p(m.listeners) + d * Math.log1p(m.seconds)
    + v * Math.log1p(Math.max(0, votes)) + .15 * growth(m) + f * Math.log1p(m.favorites);
}

// One shared refresh for all countries, not a 7-day scan per visitor or country.
// Only shortlists of IDs and aggregate activity are cached. Playback fields and
// visibility are always re-read under the normal short-lived station policy.
export function activityShortlists(metrics: Map<string, HomePopularityMetrics>): Snapshot {
  const groups = new Map<string, Map<string, Metrics>>([['', new Map()]]);
  for (const [id, { country, votes: _votes, ...m }] of metrics) {
    const key = country?.trim().toLowerCase();
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, new Map());
    groups.get(key)!.set(id, m);
    groups.get('')!.set(id, m);
  }
  return Array.from(groups, ([country, rows]) => {
    let maxVotes = 0;
    for (const id of rows.keys()) maxVotes = Math.max(maxVotes, metrics.get(id)?.votes ?? 0);
    const score = scoreFor(rows, maxVotes);
    const sorted = Array.from(rows, ([id, m]) => ({id, m, value: score(m, metrics.get(id)?.votes ?? 0), rise: growth(m)}))
      .sort((a,b) => b.value - a.value || a.id.localeCompare(b.id));
    const top = new Map<string, Metrics>();
    for (const row of sorted.slice(0, 180)) top.set(row.id, row.m);
    for (const row of sorted.filter(r => r.rise > 0).sort((a,b) => b.rise - a.rise).slice(0, 20)) top.set(row.id, row.m);
    return [country, [...top]];
  });
}

export function rankHomeCandidates<T extends Candidate>(candidates: T[], activity: HomeActivity) {
  const scores = new Map<string, {score:number;rise:number}>();
  const eligible = new Map<string, Metrics>();
  let maxVotes = 0;
  for (const row of candidates) {
    const metrics = activity.get(row.id);
    if (metrics) eligible.set(row.id, metrics);
    maxVotes = Math.max(maxVotes, row.votes);
  }
  const score = scoreFor(eligible, maxVotes);
  for (const row of candidates) {
    const m = eligible.get(row.id) ?? zero;
    scores.set(row.id, {score: +score(m, row.votes).toFixed(5), rise: +growth(m).toFixed(5)});
  }
  // SQL precedence (including editorial priority) breaks ties and covers cold markets.
  if (eligible.size) candidates.sort((a,b) => scores.get(b.id)!.score - scores.get(a.id)!.score);
  return scores;
}
