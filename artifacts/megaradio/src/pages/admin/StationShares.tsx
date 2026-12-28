import { useQuery } from '@tanstack/react-query';
import { Copy, Share2 } from 'lucide-react';
import { apiFetch } from '@/lib/queryClient';
import { Button } from '@/components/ui/button';
import { StatCard } from './StatCard';

export const stationSharesKey = ['/api/admin/station-shares'] as const;

interface Totals {
  native: number;
  clipboard: number;
  todayNative: number;
  todayClipboard: number;
  startedAt: string | null;
}

function isTotals(data: unknown): data is Totals {
  if (!data || typeof data !== 'object') return false;
  const counts = data as Totals;
  return [counts.native, counts.clipboard, counts.todayNative, counts.todayClipboard]
    .every(value => Number.isSafeInteger(value) && value >= 0)
    && counts.todayNative <= counts.native && counts.todayClipboard <= counts.clipboard
    && (counts.startedAt === null || (typeof counts.startedAt === 'string' && Number.isFinite(Date.parse(counts.startedAt))));
}

export function useStationShares() {
  return useQuery({
    queryKey: stationSharesKey,
    queryFn: async ({ signal }) => {
      const response = await apiFetch(stationSharesKey[0], { signal });
      if (!response.ok) throw new Error('Station shares unavailable');
      const data: unknown = await response.json();
      if (!isTotals(data)) throw new Error('Invalid station share totals');
      return data;
    },
    staleTime: 30_000,
    refetchInterval: query => query.state.error ? false : 30_000,
    refetchIntervalInBackground: false,
    retry: false,
  });
}

export function StationShares({ query }: { query: ReturnType<typeof useStationShares> }) {
  const totals = query.isError ? undefined : query.data;
  const start = totals?.startedAt && new Date(totals.startedAt).toLocaleDateString(undefined, {
    timeZone: 'Europe/Berlin', dateStyle: 'medium',
  });
  return (
    <section aria-labelledby="dashboard-shares-heading" className="space-y-3">
      <h2 id="dashboard-shares-heading" className="text-base font-semibold">Station sharing on the web</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        <StatCard label="Total shares" value={totals?.native.toLocaleString() ?? '—'} icon={Share2} accent="pink"
          caption={totals && totals.todayNative.toLocaleString() + ' today'} />
        <StatCard label="Total copies" value={totals?.clipboard.toLocaleString() ?? '—'} icon={Copy} accent="indigo"
          caption={totals && totals.todayClipboard.toLocaleString() + ' today'} />
      </div>
      {query.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Sharing data is unavailable.
          <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry shares</Button>
        </div>
      ) : query.isPending ? (
        <p role="status" className="text-xs text-muted-foreground">Loading sharing data…</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Shares count browser-reported share actions. Some browsers count opening the share menu. Copies are separate.
          {start && ' First activity on ' + start + '.'} Daily counts use Europe/Berlin time.
        </p>
      )}
    </section>
  );
}
