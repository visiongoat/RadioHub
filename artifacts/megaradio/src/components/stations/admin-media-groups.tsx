import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Radio, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import StationLogo from '@/components/ui/station-logo';
import { useDebounce } from '@/hooks/use-debounce';
import { api } from '@/lib/api';
import { apiRequest } from '@/lib/queryClient';

type Row = { _id: string; name: string; homepage?: string; country?: string; mediaGroupId?: string | null };
type Page = { stations: Row[]; total: number; totalPages: number };
const formatName = (name: string) => name.trim().normalize('NFC').replace(/\s+/g, ' ');

export default function AdminMediaGroups() {
  const [name, setName] = useState(() => new URLSearchParams(location.search).get('mediaGroup')?.slice(0, 80) || '');
  const [open, setOpen] = useState(!!name);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><Radio />Media groups</Button></DialogTrigger>
      {open && <MediaGroupEditor name={name} onChange={setName} />}
    </Dialog>
  );
}

function MediaGroupEditor({ name, onChange }: { name: string; onChange: (value: string) => void }) {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [changes, setChanges] = useState(new Map<string, boolean>());
  const options = useQuery({
    queryKey: ['/api/admin/stations/filter-options'], queryFn: api.getAdminStationFilterOptions, staleTime: 60_000,
  });
  const group = formatName(name);
  const filter = useDebounce(search.trim(), 250);
  const currentGroup = useDebounce(group, 250);
  const filters = { page, limit: 25, ...(filter ? { search: filter } : { mediaGroupId: currentGroup }) };
  const enabled = !!group && group === currentGroup && filter === search.trim();
  const result = useQuery<Page>({
    queryKey: ['/api/admin/stations', filters], enabled,
    queryFn: ({ signal }) => api.getAdminStations(filters, signal), staleTime: 15_000,
  });
  const add = [...changes.keys()].filter(id => changes.get(id));
  const remove = [...changes.keys()].filter(id => !changes.get(id));
  const save = useMutation({
    mutationFn: () => apiRequest('PUT', '/api/admin/stations/media-group', {
      body: { mediaGroupId: group, add, remove },
    }),
    onSuccess: async () => {
      onChange(group);
      setSearch('');
      setPage(1);
      setChanges(new Map());
      await client.invalidateQueries({ predicate: ({ queryKey: [key] }) =>
        typeof key === 'string' && (key === 'station-media-group' || key.startsWith('/api/station/') ||
          key === '/api/admin/stations' || key === '/api/admin/stations/filter-options') });
    },
  });
  const busy = save.isPending;
  const data = enabled ? result.data : undefined;
  const rows = data?.stations ?? [];
  const toggle = (row: Row, checked: boolean) => {
    save.reset();
    setChanges(previous => {
      const next = new Map(previous);
      if (checked === (row.mediaGroupId === group)) next.delete(row._id);
      else next.set(row._id, checked);
      return next;
    });
  };

  return (
    <DialogContent className="max-h-[92dvh] w-[96vw] max-w-3xl overflow-y-auto text-foreground"
      onEscapeKeyDown={e => { if (busy) e.preventDefault(); }}
      onInteractOutside={e => { if (busy || changes.size) e.preventDefault(); }}
      dismiss={busy ? <span className="hidden" /> : undefined}>
      <DialogHeader>
        <DialogTitle>Media groups</DialogTitle>
        <DialogDescription>Choose a group or enter a new name. Each station shows the other members on its public page.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">Group name
          <Input list="admin-media-group-names" maxLength={80} placeholder="e.g. TRT" value={name}
            disabled={busy || changes.size > 0}
            onChange={event => { onChange(event.target.value); setPage(1); setSearch(''); save.reset(); }} />
          <datalist id="admin-media-group-names">
            {options.data?.mediaGroups?.map(label => <option key={label} value={label} />)}
          </datalist>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">Find stations to add
          <span className="relative">
            <Search aria-hidden className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input type="search" className="pl-9" placeholder="Station name or stream URL" maxLength={160} value={search}
              disabled={!group || busy} onChange={event => { setSearch(event.target.value); setPage(1); save.reset(); }} />
          </span>
        </label>
      </div>
      <div className="rounded-lg border overflow-hidden">
        <div className="flex items-center justify-between bg-muted/50 px-4 py-2 text-sm font-medium">
          <span className="truncate">{filter ? 'Search results' : group ? group + ' · Members' : 'Members'}{data && ' (' + data.total + ')'}</span>
          {search && <Button variant="link" size="sm" disabled={busy} onClick={() => { setSearch(''); setPage(1); }}>View members</Button>}
        </div>
        <div key={JSON.stringify(filters)} className="max-h-[45dvh] overflow-y-auto divide-y">
          {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">{!group ? 'Enter a group name to start.'
            : !enabled || result.isLoading ? 'Loading…' : result.isError ? 'Could not load stations.'
            : filter ? 'No matching stations.' : 'No members yet. Search for stations above to add them.'}</p>}
          {rows.map(row => {
            const other = row.mediaGroupId && row.mediaGroupId !== group;
            const checked = changes.get(row._id) ?? row.mediaGroupId === group;
            return (
              <label key={row._id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                <input type="checkbox" className="size-4 shrink-0 accent-primary" aria-label={row.name}
                  checked={checked} disabled={busy || !!other || (changes.size >= 100 && !changes.has(row._id))}
                  onChange={event => toggle(row, event.target.checked)} />
                <StationLogo station={row} size="sm" alt="" className="shrink-0 rounded-md" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{row.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[row.country, row.homepage?.replace(/^https?:\/\//i,'').split('/')[0]].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="ml-auto truncate text-xs text-muted-foreground">{changes.has(row._id) ? checked ? 'Adding' : 'Removing' : other ? row.mediaGroupId : ''}</span>
              </label>
            );
          })}
        </div>
        {data && data.totalPages > 1 && <div className="flex items-center justify-between border-t p-2 text-sm">
          <Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
          {page} / {data.totalPages}
          <Button size="sm" variant="ghost" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span role="status" className="mr-auto text-sm text-muted-foreground">
          {save.isError ? 'Could not save. Reset to refresh membership and review your changes.'
            : save.isSuccess ? 'Group saved.' : changes.size ? add.length + ' to add · ' + remove.length + ' to remove'
            : 'Uncheck a member to remove it.'}
        </span>
        {!!changes.size && <Button variant="outline" disabled={busy} onClick={() => {
          setChanges(new Map()); save.reset(); void client.invalidateQueries({ queryKey: ['/api/admin/stations'] });
        }}>Reset</Button>}
        <Button disabled={!changes.size || busy} onClick={() => save.mutate()}>{busy ? 'Saving…' : 'Save group'}</Button>
      </div>
    </DialogContent>
  );
}
