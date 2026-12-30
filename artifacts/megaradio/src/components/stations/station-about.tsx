import { formatPageDescription, getStationCountryName, resolveStationMetaDescription, truncateAtWordBoundary } from '@workspace/seo-shared/seo-config';
import { selectStationVisibleDescription } from '@workspace/seo-shared/station-description-template';
import { useId, useState } from 'react';
import { CheckCircle2, ExternalLink, FilePenLine, History } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { queryClient } from '@/lib/queryClient';
import { buildDescriptionChanges, saveAdminStationEdit } from '@/lib/admin-station-description';

type Copy = { full?: string; meta?: string };
type Draft = Required<Copy> & {
  state: 'draft' | 'changed' | 'applied';
  sources: string[];
  checkedOn: string;
  baseline: Copy;
  web?: { excerpt?: string; meta?: string; robots?: string };
};
interface Station {
  _id: string;
  name: string;
  slug?: string;
  countryCode?: string;
  descriptions?: Record<string, Copy | string>;
  aboutDraft?: Draft | null;
}

function status(station: Station) {
  switch (station.aboutDraft?.state) {
    case 'draft': return 'Draft ready';
    case 'applied': return 'Draft applied';
    case 'changed': return 'Changed';
    default: {
      const en = station.descriptions?.en;
      if (typeof en === 'string') return en.trim() ? 'Missing SEO' : 'Missing About';
      if (typeof en?.full !== 'string' || !en.full.trim()) return 'Missing About';
      return typeof en.meta === 'string' && en.meta.trim() ? 'View text' : 'Missing SEO';
    }
  }
}

function webCopy(station: Station, copy: Copy) {
  const value = { ...station, descriptions: { ...station.descriptions, en: copy } };
  const full = selectStationVisibleDescription(value, 'en', getStationCountryName(value, 'en'));
  const seo = resolveStationMetaDescription(value, 'en', {});
  const meta = formatPageDescription(seo.text, copy.meta);
  const notes: string[] = [];
  const storedArticle = typeof copy.full === 'string' ? copy.full.trim() : '';
  const storedMeta = typeof copy.meta === 'string' ? copy.meta.trim() : '';
  if (full !== storedArticle) {
    notes.push(storedArticle ? 'The website omits import labels and the old website suffix.' : 'No English article is stored. The site uses available catalogue information.');
  }
  if (meta !== storedMeta) {
    if (seo.source === 'information') notes.push('This is an information page. Its summary explains playback availability.');
    else if (!storedMeta) notes.push('No SEO description is stored. The site uses the article or station details.');
    else if (seo.source === 'meta') notes.push('The site removes import labels or limits oversized imports.');
    else {
      const problem = /\|\s*(mp3|aac|ogg|flac)\b/i.test(storedMeta) ? 'a technical stream label' : 'an import or formatting issue';
      notes.push('The stored SEO description contains ' + problem + '. The site uses ' + (seo.source === 'full' ? 'an excerpt from the article.' : 'station details.'));
    }
  }
  return { full, meta, notes };
}

function Sources({ draft }: { draft: Draft }) {
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
    <span className="text-muted-foreground">Sources · {draft.checkedOn}</span>
    {draft.sources.map(href => {
      let url: URL;
      try { url = new URL(href); } catch { return null; }
      if (url.protocol !== 'https:') return null;
      return <a key={href} href={href} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
        {url.hostname.replace(/^www\./, '')}<ExternalLink className="h-3 w-3" />
      </a>;
    })}
  </div>;
}

function ReadCopy({ value }: { value: Copy }) {
  const [expanded, setExpanded] = useState(false);
  const full = typeof value.full === 'string' ? value.full.trim() : '';
  const meta = typeof value.meta === 'string' ? value.meta.trim() : '';
  const long = full.length > 420;
  const preview = full.slice(0, 420).replace(/\s+\S*$/, '');
  return <div className="space-y-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
    <div>
      <p className="mb-1.5 font-medium">About the station</p>
      <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">{long && !expanded ? preview + '…' : full || 'Missing'}</p>
      {long && <button type="button" className="mt-1 text-sm font-medium text-sky-800 hover:underline dark:text-sky-200"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Read full description'}</button>}
    </div>
    <div>
      <p className="mb-1.5 font-medium">SEO description</p>
      <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">{meta || 'Missing'}</p>
    </div>
  </div>;
}

function Editor({ station, close }: { station: Station; close: () => void }) {
  const { toast } = useToast();
  const id = useId();
  const draft = station.aboutDraft;
  const baseline = station.descriptions?.en;
  const current = typeof baseline === 'string' ? { full: baseline } : baseline ?? {};
  const initial = draft?.state === 'draft' ? draft : current;
  const [full, setFull] = useState(typeof initial.full === 'string' ? initial.full : '');
  const [meta, setMeta] = useState(typeof initial.meta === 'string' ? initial.meta : '');
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const currentWeb = webCopy(station, current);
  const proposal = webCopy(station, { full, meta });
  const blocked = (full.trim() !== current.full && proposal.full !== full.trim()) ||
    (meta.trim() !== current.meta && proposal.meta !== meta.trim());
  const legacy = typeof baseline === 'string';
  const canSave = !legacy && !blocked && station.slug && full.trim() && meta.trim() &&
    (full.trim() !== current.full || meta.trim() !== current.meta);
  const web = draft?.web;
  const previousMeta = typeof draft?.baseline?.meta === 'string' ? draft.baseline.meta : '';
  const shortened = previousMeta.length > 160 && web?.meta === truncateAtWordBoundary(previousMeta, 160);
  const save = async () => {
    if (!canSave || saving) return;
    if (!confirm) return setConfirm(true);
    setSaving(true);
    setError('');
    try {
      const next = { en: { ...current, full: full.trim(), meta: meta.trim() } };
      const { changes } = buildDescriptionChanges(JSON.stringify(next), baseline === undefined ? {} : { en: baseline });
      const result = await saveAdminStationEdit(station._id, { descriptionPatch: { slug: station.slug, changes } });
      void queryClient.invalidateQueries({ queryKey: ['/api/admin/stations'] });
      toast({ title: 'English text saved', description: result.cacheInvalidated === false ? 'The cache may take a moment to refresh.' : station.name });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reload the station and try again.');
      setConfirm(false);
    } finally { setSaving(false); }
  };
  return <DialogContent className="flex max-h-[90dvh] w-[96vw] max-w-5xl flex-col gap-0 overflow-hidden rounded-xl p-0">
    <DialogHeader className="shrink-0 border-b px-5 py-4 text-left">
      <DialogTitle className="pr-8 text-xl">{station.name}</DialogTitle>
      <DialogDescription>About &amp; SEO · English {station.countryCode && ' · ' + station.countryCode}</DialogDescription>
      {draft && <Sources draft={draft} />}
    </DialogHeader>
    <div className="min-h-0 overflow-y-auto p-5">
      {legacy && <p role="status" className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">Legacy text format. Review the stored article before converting it to separate fields.</p>}
      {web?.robots?.includes('noindex') && <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
        Web snapshot · noindex. Saving text does not change indexing rules.
      </p>}
      {draft?.state === 'changed' && <p role="status" className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">The station has changed since review. The editor starts with the current text. Check the original draft below.</p>}
      <div className="grid items-start gap-5 md:grid-cols-2">
        <section className="min-w-0 space-y-4 rounded-lg border bg-muted/30 p-4">
          <h3 className="font-semibold">Website preview</h3>
          {currentWeb.notes.length === 0
            ? <p className="text-xs text-muted-foreground">Uses the saved English text.</p>
            : <div className="space-y-1 rounded-md bg-amber-50 p-2 text-xs leading-relaxed text-amber-900">
                {currentWeb.notes.map(note => <p key={note}>{note}</p>)}
              </div>}
          <ReadCopy value={currentWeb} />
          {currentWeb.notes.length > 0 && <details className="border-t pt-3">
            <summary className="cursor-pointer text-sm font-medium">Stored catalogue text</summary>
            <div className="mt-3"><ReadCopy value={current} /></div>
          </details>}
        </section>
        <section className="order-first min-w-0 space-y-4 rounded-lg border border-primary/30 p-4 md:order-none">
          <h3 className="font-semibold text-primary">{draft?.state === 'draft' ? 'Proposed English text' : 'Edit English text'}</h3>
          <div className="space-y-2">
            <Label htmlFor={id + '-full'}>About the station</Label>
            <Textarea id={id + '-full'} className="min-h-52 leading-relaxed md:min-h-44" maxLength={20000} value={full} readOnly={confirm || legacy} onChange={e => setFull(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={id + '-meta'}>SEO description</Label>
            <Textarea id={id + '-meta'} className="min-h-36 leading-relaxed md:min-h-24" maxLength={1000} value={meta} readOnly={confirm || legacy} onChange={e => setMeta(e.target.value)} />
            <p className="text-right text-xs text-muted-foreground">{meta.trim().length} characters</p>
            {blocked && full.trim() && meta.trim() && <div role="alert" className="rounded-md bg-amber-50 p-2 text-xs leading-relaxed text-amber-900">
              <p className="font-medium">Check the text before saving</p>
              {proposal.notes.map(note => <p key={note}>{note}</p>)}
            </div>}
          </div>
        </section>
      </div>
      {draft && draft.state !== 'draft' && <details className="mt-4 rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">Original comparison</summary>
        <div className="mt-3 grid gap-5 md:grid-cols-2"><ReadCopy value={draft.baseline} /><ReadCopy value={draft} /></div>
      </details>}
      {web && (web.meta || web.excerpt) && (
        <details className="mt-4 rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium">Earlier web snapshot · {draft?.checkedOn}</summary>
          <p className="mt-2 text-muted-foreground">Captured during the original review. This snapshot stays unchanged after edits.</p>
          {shortened && <p className="mt-2">The old 160-character limit cut this summary short.</p>}
          {web.excerpt && <p className="mt-2"><b>Earlier About excerpt</b> {web.excerpt}</p>}
          {web.meta && <p className="mt-2"><b>SEO description</b> {web.meta}</p>}
        </details>
      )}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
      <p className="mr-auto w-full text-sm text-muted-foreground sm:w-auto">{confirm ? 'Replace the English text for this station?' : 'Other languages stay unchanged.'}</p>
      <Button variant="outline" type="button" disabled={saving} onClick={() => confirm ? setConfirm(false) : close()}>{confirm ? 'Back' : 'Close'}</Button>
      <Button type="button" disabled={!canSave || saving} onClick={save}>{saving ? 'Saving…' : confirm ? 'Confirm save' : 'Save English'}</Button>
    </footer>
  </DialogContent>;
}

export default function StationAbout({ station }: { station: Station }) {
  // A list refetch must never replace the baseline under an open editor.
  const [selected, setSelected] = useState<Station | null>(null);
  const applied = station.aboutDraft?.state === 'applied';
  const changed = station.aboutDraft?.state === 'changed';
  const label = status(station);
  const caption = ({ 'Draft ready': 'Draft', 'Draft applied': 'Applied', 'Missing About': 'No text', 'Missing SEO': 'No SEO', 'View text': 'View' } as Record<string, string>)[label] || label;
  const Icon = applied ? CheckCircle2 : changed ? History : FilePenLine;
  const tone = applied ? 'text-emerald-800 bg-emerald-50 border-emerald-200' : changed ? 'text-amber-800 bg-amber-50 border-amber-200' : 'text-sky-800 dark:text-sky-200 bg-sky-50 border-sky-200 dark:bg-sky-950';
  return <Dialog open={!!selected} onOpenChange={open => setSelected(open ? station : null)}>
    <DialogTrigger asChild>
      <button type="button" className={'inline-flex min-w-[74px] items-center justify-center gap-1 whitespace-nowrap rounded border px-1.5 py-1 text-xs font-medium hover:underline ' + tone}
        title={'English · ' + label} aria-label={station.name + ' · English · ' + label}><Icon className="h-3 w-3" />{caption}</button>
    </DialogTrigger>
    {selected && <Editor station={selected} close={() => setSelected(null)} />}
  </Dialog>;
}
