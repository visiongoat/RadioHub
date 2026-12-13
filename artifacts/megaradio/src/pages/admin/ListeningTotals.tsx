import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Headphones } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/queryClient';
import { StatCard } from './StatCard';

export const listeningTotalsKey = ['/api/admin/listening-totals'] as const;

interface ListeningData {
  source: 'account-history' | 'google-analytics';
  allTimeSeconds: number;
  recentSeconds: number;
  recentStartsOn: string;
  throughDate: string;
  firstRecordedDate: string | null;
  partial: boolean;
  today?: { date: string; seconds: number | null };
}

const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
const isSeconds = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function isCurrentDay(value: unknown): value is NonNullable<ListeningData['today']> {
  if (!value || typeof value !== 'object') return false;
  const day = value as Record<string, unknown>;
  return isDate(day.date) && (day.seconds === null || isSeconds(day.seconds));
}

function isListeningData(value: unknown): value is ListeningData {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return (data.source === 'account-history' || data.source === 'google-analytics')
    && isSeconds(data.allTimeSeconds) && isSeconds(data.recentSeconds)
    && isDate(data.recentStartsOn) && isDate(data.throughDate)
    && (data.firstRecordedDate === null || isDate(data.firstRecordedDate)) && typeof data.partial === 'boolean'
    && (data.today === undefined || isCurrentDay(data.today));
}

function conciseDuration(seconds: number) {
  if (seconds === 0) return '0 min';
  if (seconds < 60) return '<1 min';
  const hours = Math.floor(seconds / 3600);
  const days = Math.floor(hours / 24);
  const years = Math.floor(days / 365);
  if (years > 0) return `${years.toLocaleString()} yr ${days % 365} d`;
  if (days > 0) return `${days.toLocaleString()} d ${hours % 24} hr`;
  if (hours > 0) return `${hours.toLocaleString()} hr ${Math.floor(seconds / 60) % 60} min`;
  return `${Math.floor(seconds / 60)} min`;
}

const dateLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const hourLabel = (seconds: number) => `${(seconds / 3600).toLocaleString(undefined, { maximumFractionDigits: 2 })} total hours`;

export function useListeningTotals() {
  return useQuery({
    queryKey: listeningTotalsKey,
    queryFn: async ({ signal }) => {
      const response = await apiFetch(listeningTotalsKey[0], { signal });
      if (!response.ok) throw new Error('Listening totals unavailable');
      const data: unknown = await response.json();
      if (!isListeningData(data)) throw new Error('Invalid listening totals');
      return data;
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  });
}

export function ListeningTotals({ query }: { query: ReturnType<typeof useListeningTotals> }) {
  const totals = query.isError ? undefined : query.data;
  const analytics = totals?.source === 'google-analytics';
  const firstRecordedDate = totals?.firstRecordedDate;
  const today = analytics ? totals?.today : undefined;
  const partialWindow = Boolean(totals && firstRecordedDate && firstRecordedDate > totals.recentStartsOn);
  const recentStartsOn = partialWindow ? firstRecordedDate : totals?.recentStartsOn;
  return <section aria-labelledby="dashboard-listening-heading" className="space-y-3">
    <h2 id="dashboard-listening-heading" className="text-base font-semibold">Listening time</h2>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
      <StatCard label={analytics ? 'Total measured listening' : 'Total recorded account listening'}
        value={totals ? conciseDuration(totals.allTimeSeconds) : '—'} icon={Headphones} accent="blue"
        caption={totals && hourLabel(totals.allTimeSeconds)} />
      <StatCard label="Last 3 months" value={totals ? conciseDuration(totals.recentSeconds) : '—'}
        icon={CalendarClock} accent="purple" caption={totals && hourLabel(totals.recentSeconds)} />
    </div>
    {query.isError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
      <span>Listening totals are temporarily unavailable.</span>
      <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>
    </div> : !totals || !recentStartsOn ? <p role="status" className="text-xs text-muted-foreground">Loading listening totals…</p> :
      <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        <p>{analytics ? 'Consent-based Google Analytics measurements from reporting apps and devices, including guests.' :
          'Cross-device Analytics is unavailable. Showing recorded account listening only.'}</p>
        {firstRecordedDate
          ? <p>{analytics ? 'Measurement started' : 'Earliest dated account record'} <time dateTime={firstRecordedDate}>{dateLabel(firstRecordedDate)}</time>.
              {' '}Recent period {dateLabel(recentStartsOn)} to {dateLabel(totals.throughDate)}.
              {partialWindow && ' Less than three months of data available.'}</p>
          : <p>No dated listening records are available through {dateLabel(totals.throughDate)}.</p>}
        {today && <p>
          {today.seconds === null
            ? <>Waiting for Google Analytics to report listening for <time dateTime={today.date}>{dateLabel(today.date)}</time>.</>
            : <>Today so far (<time dateTime={today.date}>{dateLabel(today.date)}</time>) adds <strong>{conciseDuration(today.seconds)}</strong> to the totals above.</>}
          {' '}Google Analytics updates with a delay.
        </p>}
        {analytics && totals.partial && <p>Google Analytics flagged this report as partial.</p>}
      </div>}
  </section>;
}
