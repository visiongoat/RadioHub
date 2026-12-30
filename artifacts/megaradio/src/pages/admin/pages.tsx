import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  LockKeyhole,
  RefreshCw,
  Search,
  X,
  Globe2,
  Check,
} from 'lucide-react';
import {
  initialCopy,
  pageKey,
  pageTokens,
  validatePageCopy,
  type EditorState,
  type PageId,
  type PageCopy,
} from '@workspace/seo-shared/page-editor';
import { apiFetch } from '@/lib/queryClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Page = { id: PageId; name: string; pattern: string; paths: Record<string, string> };
type Catalog = {
  pages: Page[];
  languages: { code: string; name: string }[];
  countries: { code: string; name: string; count: number }[];
  states: { key: string; draft: boolean; published: boolean }[];
};
type RecordData = EditorState & { inherited: PageCopy | null; updatedAt?: string; updatedBy?: string };
type Station = {
  id: string;
  name: string;
  code: string;
  state: string;
  slug: string;
  aliases: string[];
  target: string;
  missing: boolean;
  ambiguous?: string[] | null;
  broken?: boolean;
  reserved?: boolean;
  legacy: boolean;
  conflict: boolean;
  redirect: boolean;
  noIndex: boolean;
};
type Report = { page: number; limit: number; items: Station[]; filtered: number } & Record<
  'total' | 'review' | 'legacy' | 'missing' | 'conflict' | 'redirect' | 'alias' | 'ambiguous' | 'broken' | 'reserved',
  number
>;
const panel = 'rounded-xl border border-slate-200 bg-white shadow-sm';
const control =
  'h-10 min-w-0 max-w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800';
const cell = 'border-b border-slate-100 px-4 py-4 text-left';
const header = 'bg-slate-50 text-xs font-semibold text-slate-600';
const subtle = 'text-sm text-slate-500';
const action =
  'inline-flex h-9 w-9 items-center justify-center rounded-md text-blue-600 hover:bg-blue-50 focus-visible:ring-2';
const domain = 'https://themegaradio.com';

async function request<T>(path: string, body?: object, method = 'PUT'): Promise<T> {
  const response = await apiFetch('/api/admin/' + path, {
    credentials: 'include',
    cache: 'no-store',
    ...(body && { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Unable to load pages.');
  return data;
}

function Status({ draft, published }: { draft: boolean; published: boolean }) {
  return (
    <span
      className={
        'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ' +
        (draft
          ? 'bg-amber-50 text-amber-800'
          : published
            ? 'bg-emerald-50 text-emerald-800'
            : 'bg-slate-100 text-slate-600')
      }
    >
      {draft ? 'Draft' : published ? 'Published' : 'Default'}
    </span>
  );
}

function Countries({
  data,
  value,
  onChange,
}: {
  data: Catalog;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      className={control}
      aria-label="Station country"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">All station countries</option>
      {data.countries.map((c) => (
        <option key={c.code} value={c.code}>
          {c.code} · {c.name || c.code} ({c.count.toLocaleString()})
        </option>
      ))}
    </select>
  );
}

function SearchBox({
  value,
  placeholder,
  change,
}: {
  value: string;
  placeholder: string;
  change: (s: string) => void;
}) {
  return (
    <div className="relative min-w-0 basis-full sm:min-w-[180px] sm:flex-1 sm:max-w-sm">
      <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
      <Input
        aria-label={placeholder}
        placeholder={placeholder}
        className="h-10 pl-9"
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  );
}

function Directory({ data, refresh }: { data: Catalog; refresh: () => void }) {
  const [query, search] = useState('');
  const [language, choose] = useState('en');
  const pages = data.pages.filter((page) =>
    [page.name, page.paths[language], page.pattern]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  return (
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <h1 className="mr-auto text-2xl font-bold">Pages</h1>
        <select
          aria-label="URL language"
          className={control}
          value={language}
          onChange={(e) => choose(e.target.value)}
        >
          {data.languages.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <Button variant="outline" onClick={refresh}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh
        </Button>
        <SearchBox placeholder="Search pages or URLs" value={query} change={search} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={header}>
            <tr>
              {['Page name', 'Page URL', 'Template', 'Actions'].map((h) => (
                <th key={h} className={cell}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pages.map((page) => {
              const url = '/admin/pages/' + page.id + '?locale=' + language;
              const state = data.states.filter((s) =>
                s.key.startsWith('page-seo:' + page.id + ':' + language + ':'),
              );
              return (
                <tr key={page.id} className="hover:bg-slate-50">
                  <td className={cell + ' whitespace-nowrap font-medium'}>
                    <Link href={url}>{page.name}</Link>
                    {page.id === 'station' && (
                      <p className="mt-1 text-xs font-normal text-slate-500">Shared by all stations</p>
                    )}
                  </td>
                  <td className={cell + ' font-mono text-[13px] text-slate-600'}>{page.paths[language]}</td>
                  <td className={cell}>
                    <Status
                      draft={state.some((s) => s.key.endsWith(':global') && s.draft)}
                      published={state.some((s) => s.key.endsWith(':global') && s.published)}
                    />
                    {state
                      .filter((s) => !s.key.endsWith(':global') && (s.draft || s.published))
                      .map((s) => (
                        <Link
                          key={s.key}
                          href={url + '&country=' + s.key.split(':').pop()}
                          className="ml-1 inline-block text-xs text-blue-700 underline"
                        >
                          {s.key.split(':').pop()} {s.draft ? 'draft' : 'published'}
                        </Link>
                      ))}
                  </td>
                  <td className={cell + ' w-28 whitespace-nowrap'}>
                    <Link href={url} className={action} aria-label={'Edit ' + page.name}>
                      <Pencil size={17} />
                    </Link>
                    <Link href={url + '&preview=1'} className={action} aria-label={'Preview ' + page.name}>
                      <Eye size={18} />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className={subtle + ' p-4'}>
        {pages.length} page templates · {data.languages.length} languages
      </p>
    </section>
  );
}

function Editor({ data, page }: { data: Catalog; page: Page }) {
  const params = new URLSearchParams(location.search);
  const [language, select] = useState(
    data.languages.find((l) => l.code === (params.get('locale') ?? params.get('lang')))?.code || 'en',
  );
  const [country, scope] = useState(
    page.id === 'station' ? data.countries.find((c) => c.code === params.get('country'))?.code || '' : '',
  );
  const [dirty, setDirty] = useState(false);
  const [preview, show] = useState(params.has('preview'));
  const [sample, chooseSample] = useState(params.get('sample') || '');
  const key = page.id + '/' + language + '?country=' + country;
  const record = useQuery({
    queryKey: ['page-editor', key],
    queryFn: () => request<RecordData>('pages/' + key),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const canLeave = () => !dirty || window.confirm('Leave without saving these changes?');
  function switchScope(lang: string, code: string) {
    if ((lang === language && code === country) || !canLeave()) return;
    setDirty(false);
    if (code !== country) chooseSample('');
    select(lang);
    scope(code);
    history.replaceState(
      history.state,
      '',
      location.pathname +
        '?locale=' +
        lang +
        (code ? '&country=' + code : '') +
        (preview ? '&preview=1' : '') +
        (sample && code === country ? '&sample=' + encodeURIComponent(sample) : ''),
    );
  }
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  return (
    <section className={panel}>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4">
        <Link
          aria-label="Back to pages"
          className={action}
          href="/admin/pages"
          onClick={(e) => {
            if (!canLeave()) e.preventDefault();
          }}
        >
          <ArrowLeft size={20} />
        </Link>
        <h1 className="mr-auto text-xl font-bold">{page.name}</h1>
        {page.id === 'station' && (
          <Countries data={data} value={country} onChange={(code) => switchScope(language, code)} />
        )}
      </div>
      <div className="grid min-w-0 md:grid-cols-[190px_minmax(0,1fr)]">
        <nav aria-label="Page languages" className="min-w-0 border-b py-4 md:border-b-0 md:border-r">
          <h2 className="mb-3 px-5 text-sm font-semibold">Languages</h2>
          <div className="flex overflow-x-auto md:block">
            {data.languages.map((l) => {
              const state = data.states.find((s) => s.key === pageKey(page.id, l.code, country));
              return (
                <button
                  key={l.code}
                  type="button"
                  aria-pressed={l.code === language}
                  className={
                    'flex shrink-0 items-center gap-3 border-b-2 px-4 py-3 text-sm md:w-full md:border-b-0 md:border-r-2 ' +
                    (l.code === language
                      ? 'border-blue-500 bg-blue-50 font-semibold text-blue-700'
                      : 'border-transparent hover:bg-slate-50')
                  }
                  onClick={(e) => {
                    switchScope(l.code, country);
                    e.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
                  }}
                >
                  <span className="w-6 text-xs uppercase text-slate-500">{l.code}</span>
                  {l.name}
                  {state?.draft ? (
                    <span className="ml-auto h-2 w-2 rounded-full bg-amber-500" title="Draft" />
                  ) : state?.published ? (
                    <Check size={14} className="ml-auto text-emerald-600" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </nav>
        <div className="min-w-0 space-y-4 p-4 sm:p-6">
          <div className="space-y-2">
            <h2 className="text-sm font-semibold">Localized URL</h2>
            <div className="flex items-center gap-2 rounded-lg border bg-slate-50 p-3 text-sm">
              <LockKeyhole size={15} className="shrink-0 text-slate-500" />
              <code className="break-all">{page.paths[language]}</code>
            </div>
            <p className={subtle}>
              {page.id === 'station'
                ? 'The prefix selects the language. One template fills in each station’s name, country and description. '
                : 'The router controls this address. '}
              {page.id !== 'station' && 'Canonical URLs and language links follow the site rules.'}
            </p>
          </div>
          {record.isError ? (
            <p role="alert">
              Could not load template. <button onClick={() => record.refetch()}>Retry</button>
            </p>
          ) : !record.data ? (
            <p role="status">Loading…</p>
          ) : (
            <Form
              key={key + ':' + record.data.revision}
              page={page}
              language={language}
              country={country}
              record={record.data}
              scopeKey={key}
              sample={sample}
              chooseSample={chooseSample}
              dirty={setDirty}
              preview={preview}
              show={show}
            />
          )}
        </div>
      </div>
    </section>
  );
}

type FormProps = {
  page: Page;
  language: string;
  country: string;
  record: RecordData;
  scopeKey: string;
  dirty: (v: boolean) => void;
  sample: string;
  chooseSample: (slug: string) => void;
  preview: boolean;
  show: (v: boolean) => void;
};
function Form({
  page,
  language,
  country,
  record,
  scopeKey,
  dirty,
  preview,
  show,
  sample,
  chooseSample,
}: FormProps) {
  const client = useQueryClient();
  const original = JSON.stringify(
    record.draft ?? record.published ?? record.inherited ?? initialCopy,
    null,
    2,
  );
  const [source, set] = useState(original);
  const [fromEditor, setFromEditor] = useState(false);
  const different = source !== original;
  const mutation = useMutation({
    retry: false,
    mutationFn: (action: string) =>
      request<EditorState>('pages/' + scopeKey, {
        action,
        revision: record.revision,
        ...(action === 'save' && { copy: JSON.parse(source) }),
      }),
    onSuccess: async (state) => {
      dirty(false);
      client.setQueryData(['page-editor', scopeKey], {
        ...record,
        ...state,
        updatedAt: undefined,
        updatedBy: undefined,
      });
      await client.invalidateQueries({ queryKey: ['pages-catalog'] });
      client.removeQueries({ queryKey: ['page-editor'], type: 'inactive' });
    },
  });
  let copy: PageCopy | undefined,
    error = '';
  try {
    copy = validatePageCopy(JSON.parse(source), page.id);
  } catch (e) {
    error = (e as Error).message;
  }
  const busy = mutation.isPending;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">SEO</h2>
        <Status draft={!!record.draft} published={!!record.published} />
        {different && <span className="text-xs text-amber-700">Unsaved</span>}
        <Button
          variant="outline"
          className="ml-auto"
          size="sm"
          onClick={() => {
            setFromEditor(!preview);
            show(!preview);
          }}
        >
          {preview ? <Pencil size={15} className="mr-2" /> : <Eye size={16} className="mr-2" />}
          {preview ? 'Edit JSON' : 'Preview'}
        </Button>
      </div>
      {country && (
        <p className={subtle}>
          Applies only to {country} stations in {language.toUpperCase()}. Without a published override, the
          language default applies.
        </p>
      )}
      {preview && copy ? (
        <Preview
          page={page}
          language={language}
          country={country}
          copy={copy}
          hasDraft={different || !!record.draft}
          fromEditor={fromEditor}
          sample={sample}
          chooseSample={chooseSample}
        />
      ) : (
        <textarea
          aria-label="SEO JSON"
          spellCheck={false}
          readOnly={busy}
          value={source}
          onChange={(e) => {
            set(e.target.value);
            dirty(e.target.value !== original);
          }}
          className="block h-[355px] w-full resize-y rounded-lg border border-slate-300 bg-slate-50/50 p-4 font-mono text-[13px] leading-6 text-slate-800 focus:outline-blue-500"
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {page.id === 'station' && !preview && (
        <p className={subtle}>
          <code>{'{{title}}'}</code> uses the localized title. <code>{'{{description}}'}</code> uses the
          station’s localized summary, then its full text or a fallback. Choose Preview to check a station.
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {pageTokens(page.id).map((t) => (
          <code key={t} className="rounded bg-slate-100 px-2 py-1 text-xs">
            {'{{' + t + '}}'}
          </code>
        ))}
      </div>
      <p className={subtle}>
        Drafts are private. Publishing updates metadata for every page in this scope. Station records and URLs
        stay unchanged.
      </p>
      {mutation.isError && (
        <p className="text-sm text-red-700" role="alert">
          {mutation.error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        {!!record.published && (
          <Button
            disabled={busy || different}
            variant="ghost"
            onClick={() => {
              if (confirm('Remove the saved override and draft for this scope?')) mutation.mutate('reset');
            }}
          >
            Restore default
          </Button>
        )}
        {record.draft && (
          <Button
            disabled={busy || different}
            variant="ghost"
            onClick={() => {
              if (confirm('Discard this saved draft?')) mutation.mutate('discard');
            }}
          >
            Discard draft
          </Button>
        )}
        <Button
          variant="outline"
          className="ml-auto"
          disabled={busy || !!error || !different}
          onClick={() => mutation.mutate('save')}
        >
          Save draft
        </Button>
        <Button
          className="bg-blue-600 text-white hover:bg-blue-700"
          disabled={busy || !!error || different || !record.draft}
          onClick={() => {
            if (
              confirm(
                'Publish the saved ' +
                  language.toUpperCase() +
                  ' draft for ' +
                  page.name +
                  (country ? ' · ' + country : '') +
                  '?',
              )
            )
              mutation.mutate('publish');
          }}
        >
          Publish
        </Button>
      </div>
      {record.updatedAt && (
        <p className={subtle}>
          Last saved {new Date(record.updatedAt).toLocaleString()}{' '}
          {record.updatedBy && 'by ' + record.updatedBy}
        </p>
      )}
    </>
  );
}

const descriptionSources = {
  meta: 'Saved summary',
  full: 'From full description',
  fallback: 'Language fallback',
  information: 'Information only',
} as const;
type Rendered = {
  stationInfo?: {
    name: string;
    country: string;
    countryCode: string;
    source: keyof typeof descriptionSources;
    overrides?: { title: boolean; description: boolean };
  };
  path: string;
  title: string;
  description: string;
  robots: string;
  canonical: string;
  redirect?: string;
  ogTitle: string;
  ogDescription: string;
  ogImage?: string;
  twitterTitle: string;
  twitterDescription: string;
  twitterImage?: string;
  hreflangs?: { hreflang: string; url: string }[];
};
function Preview({
  page,
  language,
  country,
  copy,
  hasDraft,
  fromEditor,
  sample,
  chooseSample,
}: {
  hasDraft: boolean;
  fromEditor: boolean;
  sample: string;
  chooseSample: (slug: string) => void;
  page: Page;
  language: string;
  country: string;
  copy: PageCopy;
}) {
  const [current, inspectCurrent] = useState(!hasDraft || !fromEditor);
  const [search, choose] = useState(sample);
  const [value, setValue] = useState(sample);
  useEffect(() => {
    const timer = setTimeout(() => setValue(search), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const stations = useQuery({
    queryKey: ['station-example', value, country],
    enabled: page.id === 'station',
    queryFn: () =>
      request<{ items: Pick<Station, 'name' | 'slug' | 'code' | 'id'>[] }>(
        'pages/station-samples?country=' + country + '&q=' + encodeURIComponent(value),
      ),
    staleTime: 30000,
  });
  const list = stations.data?.items;
  const station =
    search === value ? list?.find((s) => s.slug === sample) || (sample ? undefined : list?.[0]) : undefined;
  const variables = Array.from(page.pattern.matchAll(/\[(\w+)\]/g), (m) => m[1]);
  const [samples, edit] = useState<Record<string, string>>({});
  const [values, apply] = useState<Record<string, string>>({});
  const params = page.id === 'station' ? { slug: station?.slug } : values;
  const payload = current ? { mode: 'current', params } : { copy, params };
  const preview = useQuery({
    queryKey: ['page-sample', page.id, language, country, payload],
    enabled: variables.every((v) => !!(params as Record<string, string>)[v]),
    queryFn: () =>
      request<Rendered>('pages/' + page.id + '/' + language + '/preview?country=' + country, payload, 'POST'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const result = preview.data;
  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold">{current ? 'Current page' : 'Template preview'}</span>
        {hasDraft && (
          <button type="button" className="text-blue-700 underline" onClick={() => inspectCurrent(!current)}>
            {current ? 'Preview draft' : 'Show current page'}
          </button>
        )}
      </div>
      {page.id === 'station' ? (
        <div className="flex flex-wrap gap-2">
          <SearchBox
            value={search}
            change={(v) => {
              choose(v);
              chooseSample('');
            }}
            placeholder="Find a sample station"
          />
          <select
            aria-label="Sample station"
            className={control}
            value={station?.slug || ''}
            onChange={(e) => chooseSample(e.target.value)}
          >
            {!station && <option value="">{stations.isLoading ? 'Loading…' : 'No matching station'}</option>}
            {list?.map((s) => (
              <option key={s.id} value={s.slug}>
                {s.name} · {s.code}
              </option>
            ))}
          </select>
        </div>
      ) : (
        variables.length > 0 && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              apply(samples);
            }}
          >
            {variables.map((key) => (
              <label key={key} className="min-w-0 flex-1 text-sm capitalize">
                {key}
                <Input
                  required
                  placeholder={key + ' slug'}
                  onChange={(e) => edit({ ...samples, [key]: e.target.value.trim() })}
                />
              </label>
            ))}
            <Button variant="outline" type="submit">
              Preview
            </Button>
          </form>
        )
      )}
      {stations.isError && (
        <p role="alert">
          Could not load station samples. <button onClick={() => stations.refetch()}>Retry</button>
        </p>
      )}
      {result?.stationInfo && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Sample data</div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 break-words">
            <span>
              <bdi>{result.stationInfo.name}</bdi> · {result.stationInfo.country || 'Country unavailable'}
            </span>
            <span>
              {result.stationInfo.overrides?.description && result.stationInfo.source !== 'information'
                ? 'Existing station override'
                : descriptionSources[result.stationInfo.source]}
            </span>
          </div>
          {result.stationInfo.overrides?.title && <div>This station has a saved title override.</div>}
        </div>
      )}
      {preview.isFetching && <div role="status">Rendering…</div>}
      {preview.isError && (
        <p role="alert" className="text-sm text-red-700">
          {preview.error.message}
        </p>
      )}
      {result && (
        <>
          <div className="break-all text-sm text-slate-600">{domain + result.path}</div>
          {result.redirect && (
            <p className="break-all rounded-md bg-amber-50 p-3 text-sm text-amber-900">
              Current rules redirect this URL to {result.redirect}. Publishing a template does not change the
              redirect.
            </p>
          )}
          {!result.redirect && (
            <div className="break-all text-sm">
              <b>Canonical</b> {result.canonical || '—'}
              <div>
                <b>Robots</b> {result.robots || '—'}
              </div>
            </div>
          )}
          {!result.redirect && result.hreflangs?.length ? (
            <details className="text-sm">
              <summary className="cursor-pointer">
                Language links ({result.hreflangs.filter((h) => h.hreflang !== 'x-default').length}
                {result.hreflangs.some((h) => h.hreflang === 'x-default') && ' + x-default'})
              </summary>
              {result.hreflangs.map((h) => (
                <div key={h.hreflang} className="break-all py-1 text-xs">
                  {h.hreflang} · {h.url}
                </div>
              ))}
            </details>
          ) : null}
          {[
            {
              label: result.redirect ? 'Template preview only' : 'Search',
              title: result.title,
              description: result.description,
              image: '',
            },
            {
              label: 'Open Graph',
              title: result.ogTitle,
              description: result.ogDescription,
              image: result.ogImage,
            },
            {
              label: 'Twitter',
              title: result.twitterTitle,
              description: result.twitterDescription,
              image: result.twitterImage,
            },
          ].map((meta) => (
            <div key={meta.label} className="space-y-1 break-words border-t pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{meta.label}</h3>
              <div dir="auto" className="font-medium text-blue-700">
                {meta.title}
              </div>
              <p dir="auto" className="text-sm">
                {meta.description}
              </p>
              {meta.image && <p className={subtle + ' break-all'}>{meta.image}</p>}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

const filters = [
  ['total', 'All stations'],
  ['review', 'Needs review'],
  ['legacy', 'Long ID'],
  ['missing', 'Missing slug'],
  ['conflict', 'Duplicate slug'],
  ['reserved', 'A–Z overlap'],
  ['ambiguous', 'Shared old URL'],
  ['broken', 'Invalid redirect'],
  ['redirect', 'Redirect'],
  ['alias', 'Has aliases'],
] as const;
function StationUrls({ data }: { data: Catalog }) {
  const [country, scope] = useState('');
  const [search, choose] = useState('');
  const [q, setQ] = useState('');
  const [language, setLanguage] = useState('en');
  const [filter, select] = useState('');
  const [page, go] = useState(1);
  const [id, inspect] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search);
      go(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);
  const query = new URLSearchParams({ country, q, filter, page: String(page) }).toString();
  const report = useQuery({
    queryKey: ['station-urls', query],
    queryFn: () => request<Report>('station-urls?' + query),
    staleTime: 30000,
  });
  const result = report.data;
  const paths = data.pages.find((p) => p.id === 'station')!.paths;
  const path = (slug: string, code = language) => paths[code].replace('[slug]', encodeURIComponent(slug));
  const previewHref = (s: Station, lang = language) => {
    const override =
      s.code &&
      data.states.some((state) => state.published && state.key === pageKey('station', lang, s.code));
    return (
      '/admin/pages/station?locale=' +
      lang +
      '&preview=1&sample=' +
      encodeURIComponent(s.reserved ? s.id : s.slug || '') +
      (override ? '&country=' + s.code : '')
    );
  };
  const station = result?.items.find((s) => s.id === id);
  const suggestion = useQuery({
    queryKey: ['station-url-suggestion', station?.id],
    enabled: !!station && !station.redirect && (station.legacy || station.reserved || station.missing || station.conflict),
    queryFn: () =>
      request<{ current: string | null; suggested: string }>(
        'station-urls/' + encodeURIComponent(station!.id) + '/suggestion',
      ),
  });
  return (
    <section className={panel}>
      <div className="flex flex-wrap items-center gap-3 p-5">
        <h1 className="mr-auto text-2xl font-bold">Station URLs</h1>
        <select
          aria-label="URL language"
          className={control}
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
        >
          {data.languages.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <Countries
          data={data}
          value={country}
          onChange={(v) => {
            scope(v);
            go(1);
          }}
        />
        <SearchBox placeholder="Name, slug or alias" value={search} change={choose} />
      </div>
      <p className="px-5 pb-4 text-sm text-slate-600">
        Select a station name to preview its SEO. This report never changes addresses. Edit the{' '}
        <Link
          className="font-medium text-blue-700 underline"
          href={'/admin/pages/station?locale=' + language + '&preview=1'}
        >
          shared station template
        </Link>
        .
      </p>
      <div className="flex flex-wrap gap-2 px-5 pb-4">
        {filters.map(([k, label]) => {
          const value = k === 'total' ? '' : k;
          return (
            <button
              key={k}
              aria-pressed={filter === value}
              className={
                'rounded-md border px-3 py-2 text-sm ' +
                (filter === value
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50')
              }
              onClick={() => {
                select(value);
                go(1);
              }}
            >
              {label} <strong className="ml-1">{result?.[k].toLocaleString() ?? '…'}</strong>
            </button>
          );
        })}
      </div>
      {station && (
        <div className="mx-5 mb-4 rounded-lg border border-blue-100 bg-slate-50 p-4 text-sm">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">
              {station.name} · {station.code || '—'}
            </h2>
            <button aria-label="Close station details" onClick={() => inspect('')}>
              <X size={17} />
            </button>
          </div>
          {!!station.slug && !station.redirect && !station.conflict && (
            <Link
              className="mb-3 inline-flex font-medium text-blue-700 underline"
              href={previewHref(station)}
            >
              Preview station SEO
            </Link>
          )}
          {suggestion.data?.suggested && (
            <div className="mb-3 rounded-lg border border-blue-100 bg-white p-3">
              <p className="font-medium">Suggested address</p>
              <code className="break-all text-blue-700">{path(suggestion.data.suggested)}</code>
              <p className={subtle}>Preview only. The current URL stays in place.</p>
            </div>
          )}
          {suggestion.isError && <p role="alert">Could not check availability.</p>}
          {!!station.ambiguous?.length && <p className="break-all text-amber-800">Shared old URL · {station.ambiguous.join(', ')}. These addresses have more than one owner. No station is selected automatically.</p>}
          {station.reserved && <p className="text-amber-800">The slug “{station.slug}” is reserved for the A–Z directory. Links use the station ID.</p>}
          {station.broken && <p className="text-amber-800">The redirect has no eligible direct destination. Check the original broadcaster before changing it.</p>}
          <p className="break-all">Aliases · {station.aliases.join(', ') || '—'}</p>
          {station.target && <p className="break-all">Redirect target · {station.target}</p>}
          <p className={subtle + ' my-2'}>
            Localized routes · Index eligibility and redirects are evaluated separately.
          </p>
          <div className="grid gap-1 break-all font-mono text-xs lg:grid-cols-2">
            {station.slug && data.languages.map((l) => <div key={l.code}>{path(station.reserved ? station.id : station.slug, l.code)}</div>)}
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={header}>
            <tr>
              {['Station', 'Country', 'Page URL', 'Status', 'Details'].map((h) => (
                <th key={h} className={cell}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result?.items.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className={cell + ' font-medium'}>
                  {s.slug && !s.redirect && !s.conflict ? (
                    <Link href={previewHref(s)} className="text-blue-700 hover:underline">
                      <bdi>{s.name}</bdi>
                    </Link>
                  ) : (
                    <bdi>{s.name}</bdi>
                  )}
                </td>
                <td className={cell}>
                  {s.code || '—'}
                  {s.state && <div className={subtle}>{s.state}</div>}
                </td>
                <td className={cell + ' break-all font-mono text-[13px] text-slate-600'}>
                  {s.slug ? path(s.reserved ? s.id : s.slug) : '—'}
                </td>
                <td className={cell}>
                  <span className="whitespace-nowrap">
                    {s.conflict
                      ? 'Duplicate'
                      : s.redirect
                        ? 'Redirect'
                        : s.missing
                          ? 'Missing'
                          : s.legacy
                            ? 'Long ID'
                            : 'Assigned'}
                  </span>
                  {s.ambiguous?.length ? <div className="text-xs text-amber-800">Shared old URL</div> : null}
                  {s.reserved && <div className="text-xs text-amber-800">A–Z overlap</div>}
                  {s.broken && <div className="text-xs text-amber-800">Invalid target</div>}
                  {s.noIndex && <div className={subtle}>noindex</div>}
                </td>
                <td className={cell}>
                  <button
                    aria-label={'Inspect ' + s.name + ' ' + s.code}
                    className={action}
                    onClick={() => inspect(s.id === id ? '' : s.id)}
                  >
                    <Eye size={18} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {report.isError && (
          <p className="p-5" role="alert">
            Could not load station URLs. <button onClick={() => report.refetch()}>Retry</button>
          </p>
        )}
        {!report.isError && !result?.items.length && (
          <p className="p-5" role="status">
            {result ? 'No matches' : 'Loading…'}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 p-4">
        <span className={subtle + ' mr-auto'}>{result?.filtered.toLocaleString()} stations · Read only</span>
        <Button
          variant="outline"
          aria-label="Previous page"
          size="icon"
          disabled={page <= 1}
          onClick={() => go(page - 1)}
        >
          <ChevronLeft size={16} />
        </Button>
        <span className="text-sm">
          {page} / {result ? Math.max(1, Math.ceil(result.filtered / result.limit)) : '…'}
        </span>
        <Button
          variant="outline"
          aria-label="Next page"
          size="icon"
          disabled={!result || page * result.limit >= result.filtered}
          onClick={() => go(page + 1)}
        >
          <ChevronRight size={16} />
        </Button>
      </div>
    </section>
  );
}

export default function AdminPages() {
  const [path] = useLocation();
  const catalog = useQuery({
    queryKey: ['pages-catalog'],
    queryFn: () => request<Catalog>('pages'),
    staleTime: 30000,
  });
  const data = catalog.data;
  if (catalog.isError)
    return (
      <p role="alert">
        Unable to load pages.{' '}
        <Button variant="outline" onClick={() => catalog.refetch()}>
          Retry
        </Button>
      </p>
    );
  if (!data) return <p role="status">Loading pages…</p>;
  const page = data.pages.find((p) => path === '/admin/pages/' + p.id);
  return (
    <div className="mx-auto w-full max-w-[1600px] min-w-0 space-y-4 px-3 py-4 text-slate-900 sm:px-6 sm:py-6 lg:px-8">
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Globe2 size={16} />
        Pages &amp; SEO
      </div>
      {path === '/admin/station-urls' ? (
        <StationUrls data={data} />
      ) : page ? (
        <Editor key={page.id} page={page} data={data} />
      ) : (
        <Directory data={data} refresh={() => catalog.refetch()} />
      )}
    </div>
  );
}
