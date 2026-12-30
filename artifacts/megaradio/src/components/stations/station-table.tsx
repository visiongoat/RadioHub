import StationAbout from './station-about';
import { Fragment, useState } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Edit, Play, Pause, Trash2, ArrowUp, ArrowDown, ArrowUpDown, MoreHorizontal, Sparkles, Tag, ChevronRight, Info, Loader2, Languages } from 'lucide-react';
import StationLogo from '@/components/ui/station-logo';
import { adminStationDescriptionCount, adminStationHealth } from '@/lib/admin-station-list';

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
  onGenerateAi?: (station: AdminStation) => void;
  onTranslate?: (station: AdminStation) => void;
  onRecheckTags?: (station: AdminStation) => void;
  sortBy: string; sortOrder: 'asc' | 'desc';
  generatingStationId?: string | null; recheckingTagsStationId?: string | null;
  playingStationId?: string | null; loadingStationId?: string | null;
  selectedStations?: Set<string>;
  onSelectedStationsChange?: (selected: Set<string>) => void;
}

const SORTS = [['name', 'Station name'], ['country', 'Country'], ['healthStatus', 'Health · offline first'], ['votes', 'Votes'], ['clickcount', 'Listeners / clicks'], ['bitrate', 'Bitrate'], ['tagsCheckedAt', 'Tag check date'], ['favicon', 'Logo']] as const;
const regionNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }) : undefined;
const dateText = (value: unknown) => {
  const date = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Not recorded';
};

export function AdminStationHealthBadge({ station }: { station: AdminStation }) {
  const health = adminStationHealth(station);
  const dot = health.tone === 'working' ? 'bg-emerald-500' : health.tone === 'offline' ? 'bg-red-500' : 'bg-amber-500';
  const upstream = station.healthSource === 'manual-unchecked' || typeof station.lastCheckOk !== 'boolean'
    ? 'No report' : station.lastCheckOk ? 'Online' : 'Offline';
  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" className="inline-flex min-h-7 items-center gap-1.5 whitespace-nowrap rounded text-xs font-medium hover:text-primary focus-visible:ring-2"
        aria-label={station.name + ' · Stream · ' + health.label} title={health.detail}>
        <span className={'h-1.5 w-1.5 shrink-0 rounded-full ' + dot} />{health.label}
        <Info className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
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
  </Popover>;
}

function DescriptionBadge({ station }: { station: AdminStation }) {
  const count = adminStationDescriptionCount(station.descriptions);
  return <div className="flex items-center gap-2">
    <span className="text-xs font-medium text-muted-foreground lg:hidden">EN</span><StationAbout station={station} />
    <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground" title={count + ' of 14 languages have About text'}>
      {count}/14<span className="sr-only"> languages with About text</span>
    </span>
  </div>;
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
  stations, onEdit, onDelete, onSort, onPlay, onGenerateAi, onTranslate, onRecheckTags,
  sortBy, sortOrder, generatingStationId, recheckingTagsStationId, playingStationId, loadingStationId,
  selectedStations = new Set(), onSelectedStationsChange,
}: StationTableProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const pageSelectedCount = stations.filter(station => selectedStations.has(station._id)).length;
  const allSelected = stations.length > 0 && pageSelectedCount === stations.length;
  const selectAllState = allSelected ? true : pageSelectedCount ? 'indeterminate' : false;
  const selectStation = (id: string, checked: boolean) => {
    const selected = new Set(selectedStations);
    if (checked) selected.add(id); else selected.delete(id);
    onSelectedStationsChange?.(selected);
  };
  const selectPage = (checked: boolean) => {
    const selected = new Set(selectedStations);
    for (const station of stations) { if (checked) selected.add(station._id); else selected.delete(station._id); }
    onSelectedStationsChange?.(selected);
  };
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
        {onGenerateAi && <DropdownMenuItem disabled={generatingStationId === station._id} onSelect={() => onGenerateAi(station)}><Sparkles className="h-4 w-4" />{generatingStationId === station._id ? 'Generating…' : 'Generate AI description'}</DropdownMenuItem>}
        {onTranslate && <DropdownMenuItem disabled={generatingStationId === station._id} onSelect={() => onTranslate(station)}><Languages className="h-4 w-4" />Translate descriptions</DropdownMenuItem>}
        {onRecheckTags && <DropdownMenuItem disabled={recheckingTagsStationId === station._id} onSelect={() => onRecheckTags(station)} data-testid={'button-recheck-tags-' + station._id}><Tag className="h-4 w-4" />{recheckingTagsStationId === station._id ? 'Re-checking…' : 'Re-check source tags'}</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete(station)}><Trash2 className="h-4 w-4" />Delete station…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>;
  return <div>
    <div className="flex flex-wrap items-center justify-between gap-1 px-3 py-1.5 border-b border-border">
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={selectAllState} onCheckedChange={checked => selectPage(checked === true)} aria-label="Select all stations on this page" disabled={!stations.length} /><span><span className="hidden sm:inline">Select page </span>({pageSelectedCount}/{stations.length})</span></label>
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
            <div className="flex items-start gap-2"><Checkbox className="mt-2 shrink-0" aria-label={'Select ' + station.name} checked={selectedStations.has(station._id)} onCheckedChange={checked => selectStation(station._id, checked === true)} />{identity(station)}</div>
            <div className="flex flex-wrap items-center justify-between gap-1"><AdminStationHealthBadge station={station} /><DescriptionBadge station={station} /></div>
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground tabular-nums">{(station.clickCount || 0).toLocaleString()} clicks · {(station.votes || 0).toLocaleString()} votes</p>{actions(station)}</div>
          </div>
          {expanded.has(station._id) && <StationDetails station={station} />}
        </article>)}
      </div>
      <div className="hidden lg:block [&>div]:max-h-[70vh]">
        <Table className="min-w-[700px] table-fixed text-[13px] [&_td]:px-2 [&_td]:py-1.5 [&_th]:h-9 [&_th]:whitespace-nowrap [&_th]:px-2 [&_th]:text-xs [&_th]:font-semibold [&_th]:text-slate-600 dark:[&_th]:text-slate-300">
          <colgroup><col className="w-9" /><col /><col className="w-[134px]" /><col className="w-[148px]" />
            <col className="w-[68px]" /><col className="w-[70px]" /><col className="w-[106px]" /></colgroup>
          <TableHeader className="sticky top-0 z-10 bg-slate-100 shadow-[inset_0_-1px_0_#e2e8f0] dark:bg-slate-900"><TableRow>
          <TableHead className="text-center"><span className="sr-only">Selection</span></TableHead>
          <SortHeader field="name">Station</SortHeader><SortHeader field="healthStatus">Stream</SortHeader>
          <TableHead>About &amp; SEO · EN</TableHead><SortHeader field="clickcount">Clicks</SortHeader><SortHeader field="votes">Votes</SortHeader><TableHead className="text-center">Actions</TableHead>
        </TableRow></TableHeader><TableBody>
          {stations.map(station => <Fragment key={station._id}>
            <TableRow className={'hover:bg-sky-50/60 dark:hover:bg-muted/40 ' + (selectedStations.has(station._id) ? 'bg-sky-50 dark:bg-sky-950' : '')}>
              <TableCell className="text-center align-middle"><Checkbox aria-label={'Select ' + station.name} checked={selectedStations.has(station._id)} onCheckedChange={checked => selectStation(station._id, checked === true)} /></TableCell>
              <TableCell className="min-w-0">{identity(station)}</TableCell>
              <TableCell><AdminStationHealthBadge station={station} /></TableCell>
              <TableCell><DescriptionBadge station={station} /></TableCell>
              <TableCell className="text-right text-xs tabular-nums">{(station.clickCount || 0).toLocaleString()}</TableCell><TableCell className="text-right text-xs tabular-nums">{(station.votes || 0).toLocaleString()}</TableCell>
              <TableCell>{actions(station)}</TableCell>
            </TableRow>
            {expanded.has(station._id) && <TableRow><TableCell colSpan={7} className="!p-0"><StationDetails station={station} /></TableCell></TableRow>}
          </Fragment>)}
        </TableBody></Table>
      </div>
    </>}
  </div>;
}
