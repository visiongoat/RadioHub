import { Fragment, useState } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Edit, Play, Pause, Trash2, ArrowUp, ArrowDown, ArrowUpDown, MoreHorizontal, CheckCircle2, Tag, ChevronRight, Info, Loader2 } from 'lucide-react';
import StationLogo from '@/components/ui/station-logo';
import { useAdminStreamCheck } from './use-admin-stream-check';
import { adminStationHealth } from '@/lib/admin-station-list';

interface AdminStation {
  _id: string; name: string; url: string; country?: string; countryName?: string;
  language?: string; codec?: string; bitrate?: number; votes?: number;
  clickCount?: number; clickTrend?: number | null; lastCheckOk?: boolean;
  tags?: string; favicon?: string; localImagePath?: string; homepage?: string;
  availabilityStatus?: string; isListVisible?: boolean;
  [key: string]: any;
}

interface StationTableProps {
  stations: AdminStation[];
  onEdit: (station: AdminStation) => void;
  onDelete: (station: AdminStation) => void;
  onSort: (field: string) => void;
  onPlay: (station: AdminStation) => void | Promise<void>;
  onRecheckTags?: (station: AdminStation) => void;
  sortBy: string; sortOrder: 'asc' | 'desc';
  recheckingTagsStationId?: string | null;
  playingStationId?: string | null; loadingStationId?: string | null;
}

const SORTS = [['name', 'Station name'], ['country', 'Country'], ['healthStatus', 'Health · offline first'], ['votes', 'Votes'], ['clickcount', 'Listeners / clicks'], ['bitrate', 'Bitrate'], ['tagsCheckedAt', 'Tag check date'], ['favicon', 'Logo']] as const;
const regionNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }) : undefined;
const dateText = (value: unknown) => {
  const date = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Not recorded';
};

function AdminStationHealthBadge({ station, stream }: { station: AdminStation; stream: ReturnType<typeof useAdminStreamCheck> }) {
  const busy = stream.checking.has(station._id);
  const health = adminStationHealth(station);
  const dot = health.tone === 'working' ? 'bg-emerald-500' : health.tone === 'offline' ? 'bg-red-500' : 'bg-orange-500';
  const upstream = station.healthSource === 'manual-unchecked' || typeof station.lastCheckOk !== 'boolean'
    ? 'No report' : station.lastCheckOk ? 'Online' : 'Offline';
  return <div className="inline-flex items-center gap-0.5">
    <button type="button" disabled={busy} aria-busy={busy}
      onClick={() => void stream.check(station)}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 focus-visible:ring-2 lg:h-7 lg:w-7"
      aria-label={(busy ? 'Checking stream for ' : 'Check stream for ') + station.name + ' · ' + health.label}
      title={busy ? 'Checking…' : health.label + ' · Check stream now'}>
      {busy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin text-blue-600" /> :
        <span aria-hidden className={'h-3 w-3 rounded-full ring-2 ring-white shadow-sm ' + dot} />}
    </button>
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex h-9 w-8 items-center justify-center rounded text-muted-foreground hover:text-primary focus-visible:ring-2 lg:h-7 lg:w-6"
          aria-label={station.name + ' · Stream · ' + health.label} title={health.detail}>
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </PopoverTrigger>
    <PopoverContent className="w-72 max-w-[90vw] space-y-3 p-4 text-xs leading-relaxed" aria-label="Stream check details">
      <div><h4 className="mb-1 text-sm font-semibold">Stream · {health.label}</h4>
        <p>{health.detail}</p></div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 border-y py-2 [&_dd]:text-right [&_dt]:text-muted-foreground">
        <dt>MegaRadio check</dt><dd>{dateText(station.availabilityCheckedAt)}</dd>
        <dt>Result</dt><dd>{station.availabilityOutcome || 'Not recorded'}</dd>
        <dt>Source report</dt><dd>{upstream}</dd>
        <dt>Source checked</dt><dd>{dateText(station.lastCheckTime)}</dd>
      </dl>
      <p className="text-muted-foreground">Only a successful MegaRadio check within 24 hours confirms playback. About text is tracked separately.</p>
    </PopoverContent>
    </Popover>
  </div>;
}

function DescriptionBadge({ station }: { station: AdminStation }) {
  const state = station.aboutDraft?.state;
  const label = state === 'applied' ? 'English About & SEO reviewed and applied'
    : state === 'changed' ? 'Changed since English review'
    : state === 'draft' ? 'English draft ready' : 'English review pending';
  return <span className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground" title={label}>
    <span className="lg:hidden">About &amp; SEO · EN</span>
    <span className="sr-only">{label}</span>
    {state === 'applied'
      ? <CheckCircle2 aria-hidden className="h-5 w-5 fill-emerald-600 text-white" />
      : <span aria-hidden className="text-slate-400">—</span>}
  </span>;
}

function StationDetails({ station }: { station: AdminStation }) {
  const tags = typeof station.tags === 'string' ? station.tags.split(',').map(tag => tag.trim()).filter(Boolean) : [];
  const checkedAt = Date.parse(station.tagsCheckedAt || '');
  const cooldown = !tags.length && Number.isFinite(checkedAt) && Date.now() - checkedAt < 30 * 86400000;
  return <div className="grid gap-4 bg-muted/30 p-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
    <div className="space-y-1 min-w-0"><p className="font-medium">Stream &amp; format</p><p className="break-all text-xs text-muted-foreground">{station.url}</p>
      {station.urlResolved && station.urlResolved !== station.url && <p className="break-all text-xs text-muted-foreground">Resolved: {station.urlResolved}</p>}
      <p className="text-xs text-muted-foreground">{station.codec || 'Unknown codec'} · {station.bitrate ? station.bitrate + ' kbps' : 'Bitrate unknown'}{station.language ? ' · ' + station.language : ''}</p>
      {station.sslError && <p className="text-xs text-amber-700">Source reported a TLS / certificate issue.</p>}
    </div>
    <div className="space-y-1"><p className="font-medium">Health evidence</p><p className="text-xs text-muted-foreground">{adminStationHealth(station).detail}</p>
      <p className="text-xs text-muted-foreground">MegaRadio check: {dateText(station.availabilityCheckedAt)}</p>
      <p className="text-xs text-muted-foreground">Source check: {dateText(station.lastCheckTime)}</p>
      <p className="text-xs text-muted-foreground">Latest positive: {dateText(station.lastCheckOkTime)}</p>
      <p className="text-xs text-muted-foreground">Source-local check: {dateText(station.lastLocalCheckTime)}</p>
    </div>
    <div className="space-y-1"><p className="font-medium">Genres &amp; source checks</p>
      <p className="break-words text-xs text-muted-foreground">{tags.length ? tags.join(', ') : 'No genres recorded'}</p>
      <p className="text-xs text-muted-foreground">Tags checked: {dateText(station.tagsCheckedAt)}</p>
      {cooldown && <p className="text-xs text-amber-700">No source tags · cooldown until {dateText(new Date(checkedAt + 30 * 86400000))}</p>}
      <p className="text-xs text-muted-foreground">Click trend: {station.clickTrend ?? 'Not recorded'} · Last click: {dateText(station.clickTimestamp)}</p>
    </div>
  </div>;
}

export default function StationTable({
  stations, onEdit, onDelete, onSort, onPlay, onRecheckTags,
  sortBy, sortOrder, recheckingTagsStationId, playingStationId, loadingStationId,
}: StationTableProps) {
  const stream = useAdminStreamCheck();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleDetails = (id: string) => setExpanded(previous => {
    const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next;
  });
  const SortHeader = ({ field, children }: { field: string; children: React.ReactNode }) => <TableHead className={field === 'votes' || field === 'clickcount' ? '[&>button]:justify-end' : ''} aria-sort={sortBy === field ? sortOrder === 'asc' ? 'ascending' : 'descending' : 'none'}>
    <button type="button" onClick={() => onSort(field)} className="flex w-full items-center gap-1 py-2 text-left hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
      {children}{sortBy !== field ? <ArrowUpDown className="h-3.5 w-3.5 shrink-0" /> : sortOrder === 'asc' ? <ArrowUp className="h-3.5 w-3.5 shrink-0" /> : <ArrowDown className="h-3.5 w-3.5 shrink-0" />}
    </button>
  </TableHead>;
  const identity = (station: AdminStation) => {
    const country = (/^[A-Z]{2}$/.test(station.countryCode) && regionNames?.of(station.countryCode))
      || station.countryName || station.country || station.countryCode;
    const location = [...new Set([country, station.state].filter(Boolean))].join(' · ');
    return <button type="button" onClick={() => toggleDetails(station._id)} aria-expanded={expanded.has(station._id)}
      className="group flex w-full min-w-0 items-center gap-2 rounded text-left focus-visible:ring-2"
      aria-label={'Details for ' + station.name} title={[station.name, location, 'Stream & details'].filter(Boolean).join(' · ')}>
      <ChevronRight className={'h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary ' + (expanded.has(station._id) ? 'rotate-90' : '')} />
      <StationLogo station={station} size="sm" className="shrink-0 rounded-md" />
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium leading-[18px] text-foreground group-hover:text-primary">{station.name}</span>
        <span className="block truncate text-xs leading-4 text-muted-foreground">{location || 'Country not recorded'}</span>
      </span>
    </button>;
  };
  const actions = (station: AdminStation) => <div className="flex shrink-0 items-center justify-end gap-0.5">
    <Button type="button" variant="outline" size="icon" className="h-9 w-9 lg:h-7 lg:w-7" onClick={() => onPlay(station)} disabled={loadingStationId === station._id}
      aria-label={(playingStationId === station._id ? 'Pause ' : 'Play ') + station.name} title="Try this stream; a source warning does not prevent an admin preview">
      {loadingStationId === station._id ? <Loader2 className="h-4 w-4 animate-spin" /> : playingStationId === station._id ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
    </Button>
    <Button type="button" variant="ghost" size="icon" className="h-9 w-9 lg:h-7 lg:w-7" onClick={() => onEdit(station)} aria-label={'Edit ' + station.name}><Edit className="h-4 w-4" /></Button>
    <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="h-9 w-9 lg:h-7 lg:w-7" aria-label={'More actions for ' + station.name}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onRecheckTags && <DropdownMenuItem disabled={recheckingTagsStationId === station._id} onSelect={() => onRecheckTags(station)} data-testid={'button-recheck-tags-' + station._id}><Tag className="h-4 w-4" />{recheckingTagsStationId === station._id ? 'Re-checking…' : 'Re-check source tags'}</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete(station)}><Trash2 className="h-4 w-4" />Delete station…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>;
  return <div>
    <div className="flex items-center justify-end px-3 py-1.5 border-b border-border">
      <div className="flex items-center gap-2"><span className="hidden text-xs text-muted-foreground sm:inline">Sort</span>
        <Select value={sortBy} onValueChange={onSort}><SelectTrigger className="h-8 w-[140px] text-xs sm:w-[185px]" aria-label="Sort stations by"><SelectValue /></SelectTrigger><SelectContent>{SORTS.map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent></Select>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => onSort(sortBy)} aria-label={sortOrder === 'asc' ? 'Switch to descending order' : 'Switch to ascending order'}>{sortOrder === 'asc' ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}</Button>
      </div>
    </div>
    {!stations.length && <div className="px-6 py-12 text-center"><p className="font-medium">No matching stations</p><p className="mt-1 text-sm text-muted-foreground">Try another health status or clear the filters.</p></div>}
    {stations.length > 0 && <>
      <div className="space-y-3 p-3 lg:hidden">
        {stations.map(station => <article key={station._id} className="overflow-hidden rounded-lg border border-border bg-background" aria-label={station.name}>
          <div className="space-y-1 px-3 py-2">
            <div className="flex items-start gap-2">{identity(station)}</div>
            <div className="flex flex-wrap items-center justify-between gap-1"><AdminStationHealthBadge station={station} stream={stream} /><DescriptionBadge station={station} /></div>
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground tabular-nums">{(station.clickCount || 0).toLocaleString()} clicks · {(station.votes || 0).toLocaleString()} votes</p>{actions(station)}</div>
          </div>
          {expanded.has(station._id) && <StationDetails station={station} />}
        </article>)}
      </div>
      <div className="hidden lg:block [&>div]:max-h-[70vh]">
        <Table className="min-w-[700px] table-fixed text-[13px] [&_td]:px-2 [&_td]:py-1.5 [&_th]:h-9 [&_th]:whitespace-nowrap [&_th]:px-2 [&_th]:text-xs [&_th]:font-semibold [&_th]:text-slate-600 dark:[&_th]:text-slate-300">
          <colgroup><col /><col className="w-[92px]" /><col className="w-[108px]" />
            <col className="w-[68px]" /><col className="w-[70px]" /><col className="w-[106px]" /></colgroup>
          <TableHeader className="sticky top-0 z-10 bg-slate-100 shadow-[inset_0_-1px_0_#e2e8f0] dark:bg-slate-900"><TableRow>
          <SortHeader field="name">Station</SortHeader><SortHeader field="healthStatus">Stream</SortHeader>
          <TableHead className="text-center" title="English About &amp; SEO">About · EN</TableHead><SortHeader field="clickcount">Clicks</SortHeader><SortHeader field="votes">Votes</SortHeader><TableHead className="text-center">Actions</TableHead>
        </TableRow></TableHeader><TableBody>
          {stations.map(station => <Fragment key={station._id}>
            <TableRow className="hover:bg-sky-50/60 dark:hover:bg-muted/40">
              <TableCell className="min-w-0">{identity(station)}</TableCell>
              <TableCell><AdminStationHealthBadge station={station} stream={stream} /></TableCell>
              <TableCell><DescriptionBadge station={station} /></TableCell>
              <TableCell className="text-right text-xs tabular-nums">{(station.clickCount || 0).toLocaleString()}</TableCell><TableCell className="text-right text-xs tabular-nums">{(station.votes || 0).toLocaleString()}</TableCell>
              <TableCell>{actions(station)}</TableCell>
            </TableRow>
            {expanded.has(station._id) && <TableRow><TableCell colSpan={6} className="!p-0"><StationDetails station={station} /></TableCell></TableRow>}
          </Fragment>)}
        </TableBody></Table>
      </div>
    </>}
  </div>;
}
