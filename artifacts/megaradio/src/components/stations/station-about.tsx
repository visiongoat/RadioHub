import { SITEMAP_PRIORITY_LANGUAGES, formatPageDescription, getStationCountryName, resolveStationMetaDescription, truncateAtWordBoundary } from '@workspace/seo-shared/seo-config';
import { selectStationVisibleDescription } from '@workspace/seo-shared/station-description-template';
import { useId, useState } from 'react';
import { CheckCircle2, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { adminStationDescriptionCount } from '@/lib/admin-station-list';

type Copy = { full?: string; meta?: string };
export type AboutDraft = Required<Copy> & {
  state: 'draft' | 'changed' | 'applied';
  sources: string[];
  checkedOn: string;
  baseline: Copy;
  web?: { excerpt?: string; meta?: string; robots?: string };
};
interface Station {
  name: string;
  slug?: string;
  countryCode?: string;
  descriptions?: Record<string, Copy | string>;
  aboutDraft?: AboutDraft | null;
}

const displayNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames('en', { type: 'language' }) : null;
const languageName = (locale: string) => displayNames?.of(locale) || locale.toUpperCase();

function readCopy(entry: Copy | string | undefined) {
  return {
    full: typeof entry === 'string' ? entry : typeof entry?.full === 'string' ? entry.full : '',
    meta: typeof entry === 'object' && typeof entry?.meta === 'string' ? entry.meta : '',
  };
}

function webCopy(value: Station, locale: string) {
  const copy = readCopy(value.descriptions?.[locale]);
  const full = selectStationVisibleDescription(value, locale, getStationCountryName(value, 'en'));
  const seo = resolveStationMetaDescription(value, locale, {});
  const meta = formatPageDescription(seo.text, copy.meta);
  const notes: string[] = [];
  const storedArticle = typeof copy.full === 'string' ? copy.full.trim() : '';
  const storedMeta = typeof copy.meta === 'string' ? copy.meta.trim() : '';
  if (full !== storedArticle) {
    notes.push(storedArticle ? 'The website omits import labels and the old website suffix.' : 'No article is stored in this language. The site uses available catalogue information.');
  }
  if (meta !== storedMeta) {
    if (seo.source === 'information') notes.push('This is an information page. Its summary explains playback availability.');
    else if (!storedMeta) notes.push('No SEO description is stored. The site uses the article or station details.');
    else if (seo.source === 'meta') notes.push('The site removes import labels or limits oversized imports.');
    else {
      const problem = /\|\s*(mp3|aac|ogg|flac)\b/i.test(storedMeta) ? 'a technical stream label' : 'a duplicate or unsupported text format';
      notes.push('The stored SEO description contains ' + problem + '. The site uses ' + (seo.source === 'full' ? 'an excerpt from the article.' : 'station details.'));
    }
  }
  return { full, meta, notes };
}

function Sources({ draft }: { draft: AboutDraft }) {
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
      <p dir="auto" className="whitespace-pre-line text-slate-700 dark:text-slate-300">{long && !expanded ? preview + '…' : full || 'Missing'}</p>
      {long && <button type="button" className="mt-1 text-sm font-medium text-sky-800 hover:underline dark:text-sky-200"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Read full description'}</button>}
    </div>
    <div>
      <p className="mb-1.5 font-medium">SEO description</p>
      <p dir="auto" className="whitespace-pre-line text-slate-700 dark:text-slate-300">{meta || 'Missing'}</p>
    </div>
  </div>;
}

export type TextEdits = Record<string, Copy>;

export function editTranslation(station: Station, edits: TextEdits, locale: string, patch: Copy) {
  const original = readCopy(station.descriptions?.[locale]);
  const next = { ...edits, [locale]: { ...edits[locale], ...patch } };
  for (const field of ['full', 'meta'] as const) {
    if (next[locale][field] === original[field]) delete next[locale][field];
  }
  if (!Object.keys(next[locale]).length) delete next[locale];
  return next;
}

// Preserve every untouched locale, sibling field and source-specific property.
export function prepareTranslations(station: Station, edits: TextEdits) {
  const descriptions = { ...station.descriptions };
  const errors: Record<string, string> = {};
  for (const [locale, patch] of Object.entries(edits)) {
    const current = descriptions[locale];
    if (current !== undefined && (!current || typeof current !== 'object' || Array.isArray(current))) {
      errors[locale] = 'This legacy entry needs a format review.';
      continue;
    }
    descriptions[locale] = { ...current, ...patch };
  }
  for (const [locale, patch] of Object.entries(edits)) {
    if (errors[locale]) continue;
    const preview = webCopy({ ...station, descriptions }, locale);
    for (const field of ['full', 'meta'] as const) {
      const input = patch[field];
      if (input === undefined) continue;
      if (!input.trim()) errors[locale] = 'An existing translation cannot be cleared.';
      else if (preview[field] !== input.trim()) errors[locale] = preview.notes.join(' ') || 'The website would display different text.';
    }
  }
  return { descriptions, errors };
}

interface Props {
  station: Station;
  locale: string;
  onLocale: (locale: string) => void;
  edits: TextEdits;
  onChange: (patch: Copy) => void;
  readOnly: boolean;
  error?: string;
}

export default function StationAbout({ station, locale, onLocale, edits, onChange, readOnly, error }: Props) {
  const id = useId();
  const entry = station.descriptions?.[locale];
  const legacy = entry !== undefined && (!entry || typeof entry !== 'object' || Array.isArray(entry));
  const draft = locale === 'en' ? station.aboutDraft : null;
  const web = draft?.web;
  const previousMeta = draft?.baseline?.meta;
  const shortened = typeof previousMeta === 'string' && previousMeta.length > 160 && web?.meta === truncateAtWordBoundary(previousMeta, 160);
  const current = readCopy(entry);
  const copy = { ...current, ...edits[locale] };
  const saved = webCopy(station, locale);
  const languages = SITEMAP_PRIORITY_LANGUAGES.universal14;
  const dirty = Boolean(edits[locale]);
  const name = languageName(locale);
  const locked = legacy || readOnly;
  return <div className="space-y-3">
    <div role="group" aria-label="Translation language" className="grid grid-cols-7 gap-1 sm:flex">
      {languages.map(code => <button key={code} type="button" aria-label={languageName(code)}
        aria-pressed={code === locale} title={languageName(code) + (edits[code] ? ' · Unsaved edits' : '')}
        onClick={() => onLocale(code)}
        className={'relative h-9 min-w-0 flex-1 rounded-md border text-xs font-semibold transition-colors focus-visible:outline-blue-600 ' +
          (locale === code ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}>
        {code.toUpperCase()}
        {edits[code] && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-1 ring-white" />}
      </button>)}
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h3 className="text-base font-semibold">{name}</h3>
      {dirty ? <span className="text-xs font-medium text-amber-800">Unsaved edits</span>
        : draft?.state === 'applied' ? <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5" />Reviewed &amp; applied</span>
        : <span className="text-xs text-muted-foreground">{draft?.state === 'draft' ? 'Draft ready' : draft?.state === 'changed' ? 'Changed since review' : 'Not reviewed'}</span>}
      <span className="text-xs text-muted-foreground sm:ml-auto">About text in {adminStationDescriptionCount(station.descriptions)} of {languages.length} languages</span>
    </div>
    {draft && <Sources draft={draft} />}
    {legacy && <p role="status" className="rounded-md bg-amber-50 p-2 text-sm text-amber-900">Legacy format. This translation is read-only until its format is reviewed.</p>}
    <div key={locale} className="grid items-start gap-3 md:grid-cols-2">
      <section className="min-w-0 space-y-3 rounded-lg border bg-slate-50 p-3 sm:p-4">
        <h4 className="font-semibold">Website preview</h4>
        {saved.notes.length > 0 && <div className="space-y-1 rounded-md bg-amber-50 p-2 text-xs leading-relaxed text-amber-900">
          {saved.notes.map(note => <p key={note}>{note}</p>)}
        </div>}
        <ReadCopy value={saved} />
        {saved.notes.length > 0 && <details className="border-t pt-3">
          <summary className="cursor-pointer text-sm font-medium">Stored catalogue text</summary>
          <div className="mt-3"><ReadCopy value={current} /></div>
        </details>}
      </section>
      <section className="order-first min-w-0 space-y-3 rounded-lg border border-blue-200 p-3 sm:p-4 md:order-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-semibold">Edit {name} text</h4>
          {draft?.state === 'draft' && !dirty && <Button type="button" size="sm" variant="outline" disabled={locked}
            onClick={() => onChange({ full: draft.full, meta: draft.meta })}>Use draft</Button>}
        </div>
        {(['full', 'meta'] as const).map(field => <div key={field} className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={id + field}>{field === 'full' ? 'About the station' : 'SEO description'}</Label>
            <span className="text-xs tabular-nums text-muted-foreground">{copy[field].trim().length} characters</span>
          </div>
          <Textarea id={id + field} lang={locale} dir="auto" className={'leading-relaxed ' + (field === 'full' ? 'min-h-40' : 'min-h-24')}
            maxLength={field === 'full' ? 20000 : 1000} value={copy[field]} readOnly={locked}
            onChange={event => onChange({ [field]: event.target.value })} />
        </div>)}
        {error && <p role="alert" className="rounded-md bg-amber-50 p-2 text-xs leading-relaxed text-amber-900">{error}</p>}
      </section>
    </div>
    {draft && <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">Original comparison</summary>
      <div className="mt-3 grid gap-5 md:grid-cols-2">
        <div><h4 className="mb-2 font-semibold">Before review</h4><ReadCopy value={draft.baseline} /></div>
        <div><h4 className="mb-2 font-semibold">Reviewed text</h4><ReadCopy value={draft} /></div>
      </div>
    </details>}
    {web && (web.meta || web.excerpt) && <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Earlier web snapshot · {draft?.checkedOn}</summary>
      <p className="mt-2 text-muted-foreground">Captured during the original review. This snapshot stays unchanged after edits.</p>
      {web.robots?.includes('noindex') && <p className="mt-2">The snapshot was marked noindex. Saving text does not change indexing rules.</p>}
      {shortened && <p className="mt-2">The old 160-character limit cut this summary short.</p>}
      {web.excerpt && <p className="mt-2"><b>Earlier About excerpt</b> {web.excerpt}</p>}
      {web.meta && <p className="mt-2"><b>SEO description</b> {web.meta}</p>}
    </details>}
  </div>;
}
