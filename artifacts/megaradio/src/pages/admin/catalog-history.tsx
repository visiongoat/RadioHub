import { useQuery } from '@tanstack/react-query';
import { Link, Redirect } from 'wouter';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/queryClient';

type Run = { _id: string; status: string; startedAt: string; trigger: string; overrideCountry?: string };

export default function CatalogHistory() {
  // Keep the dashboard and existing bookmarked run links working.
  const id = new URLSearchParams(location.search).get('runId') || '';
  const isRun = /^[a-zA-Z0-9_-]{1,120}$/.test(id);
  const history = useQuery<{ runs: Run[] }>({
    enabled: !isRun,
    queryKey: ['/api/admin/maintenance/scheduled-backfill/runs', 'catalog-history'],
    queryFn: async ({ signal }) => {
      const response = await apiFetch('/api/admin/maintenance/scheduled-backfill/runs?limit=50', { signal });
      if (!response.ok) throw Error('Cannot load history.');
      return response.json();
    },
  });
  if (isRun) return <Redirect replace to={'/admin/catalog-history/runs/' + encodeURIComponent(id)} />;
  return (
    <section className="mx-auto max-w-[1600px] space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Catalog history</h1>
      <p className="text-slate-600">Recent logo and tag updates</p>
      {history.isError ? (
        <p role="alert">
          Cannot load history.{' '}
          <Button variant="outline" onClick={() => history.refetch()}>
            Retry
          </Button>
        </p>
      ) : !history.data ? (
        <p role="status">Loading…</p>
      ) : !history.data.runs.length ? (
        <p>No recorded runs.</p>
      ) : (
        <div className="divide-y rounded-lg border bg-white">
          {history.data.runs.map((run) => (
            <Link
              key={run._id}
              href={'/admin/catalog-history/runs/' + encodeURIComponent(run._id)}
              className="flex flex-wrap justify-between gap-3 p-4 text-sm hover:bg-slate-50"
            >
              <time className="text-blue-700">{new Date(run.startedAt).toLocaleString()}</time>
              <span>{run.trigger}</span>
              <span>{run.overrideCountry || 'All countries'}</span>
              <span>{run.status}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
