import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, RefreshCw, Eye, Search } from 'lucide-react';
import { ACTIVE_UI_LANGUAGES, SEO_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

type SeoTarget = { pageType: string; routeKey: string; language: string };

interface SeoData {
  seoMetadataTarget?: SeoTarget;
  seoTags: {
    title: string;
    description: string;
    keywords: string;
    canonical: string;
    ogTitle: string;
    ogDescription: string;
    ogType: string;
    ogUrl: string;
    twitterCard?: string;
    twitterTitle: string;
    twitterDescription: string;
    hreflangs?: Array<{ lang: string; url: string; hreflang: string }>;
  };
}

const LANGUAGES = SEO_LANGUAGES
  .filter(lang => ACTIVE_UI_LANGUAGES.includes(lang.code))
  .map(lang => ({
    code: lang.code,
    name: lang.name || lang.code.toUpperCase()
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const SEO_FIELDS = [
  ['title', 'Search title', 160, false, true],
  ['description', 'Search description', 500, true, true],
  ['ogTitle', 'Open Graph title', 160, false, false],
  ['ogDescription', 'Open Graph description', 500, true, false],
  ['twitterTitle', 'X title', 160, false, false],
  ['twitterDescription', 'X description', 500, true, false],
] as const;

type SeoFields = Record<(typeof SEO_FIELDS)[number][0], string>;
type SeoEntry = Partial<SeoFields> & { _id: string; status: 'draft' | 'published'; updatedAt: string };
const SEO_METADATA_API = '/api/admin/seo-metadata';

function seoPath(input: string): string | null {
  try {
    const url = new URL(input, 'https://themegaradio.com');
    if (url.origin !== 'https://themegaradio.com' || !/^\/[a-z]{2}(?:\/|$)/.test(url.pathname)
      || !ACTIVE_UI_LANGUAGES.includes(url.pathname.slice(1, 3))) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

function SeoMetadataForm({ target, baseline, entry, onSaved }: {
  target: SeoTarget; baseline: SeoData['seoTags']; entry?: SeoEntry; onSaved: (next: SeoEntry) => void;
}) {
  const [values, setValues] = useState<SeoFields>(() => ({
    title: entry?.title ?? baseline.title,
    description: entry?.description ?? baseline.description,
    ogTitle: entry?.ogTitle ?? '',
    ogDescription: entry?.ogDescription ?? '',
    twitterTitle: entry?.twitterTitle ?? '',
    twitterDescription: entry?.twitterDescription ?? '',
  }));
  const save = useMutation({
    mutationFn: async (status: SeoEntry['status']) => {
      const body = { ...values, status };
      for (const [key] of SEO_FIELDS) body[key] = body[key].trim();
      const response = await apiRequest(entry ? 'PATCH' : 'POST',
        entry ? `${SEO_METADATA_API}/${encodeURIComponent(entry._id)}` : SEO_METADATA_API,
        { body: entry ? body : { ...target, ...body } });
      return response.json() as Promise<SeoEntry>;
    },
    onSuccess: onSaved,
  });
  const canSave = values.title.trim().length > 0 && values.description.trim().length > 0 && !save.isPending;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSave) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    save.mutate(button?.getAttribute('value') === 'published' || entry?.status === 'published' ? 'published' : 'draft');
  };
  return (
    <form className="space-y-4" onSubmit={submit}>
      <div className="grid gap-4 md:grid-cols-2">
        {SEO_FIELDS.map(([key, label, maxLength, multiline, required]) => {
          const Field = multiline ? Textarea : Input;
          return <div key={key} className="space-y-2">
            <Label htmlFor={`seo-${key}`}>{label}</Label>
            <Field id={`seo-${key}`} name={key} required={required} maxLength={maxLength}
              placeholder={required ? undefined : baseline[key]} value={values[key]}
              onChange={event => setValues(old => ({ ...old, [key]: event.target.value }))} />
          </div>;
        })}
      </div>
      {save.isError && <p role="alert" className="text-sm text-destructive">Could not save this SEO entry. Reload it before retrying.</p>}
      <div className="flex flex-wrap gap-2">
        {entry?.status !== 'published' && <Button type="submit" value="draft" variant="outline" disabled={!canSave}>Save draft</Button>}
        <Button type="submit" value="published" disabled={!canSave}>Publish metadata</Button>
      </div>
    </form>
  );
}

function SeoMetadataEditor({ target, baseline, onPublished }: {
  target: SeoTarget; baseline: SeoData['seoTags']; onPublished: () => void;
}) {
  const [saved, setSaved] = useState<SeoEntry['status']>();
  const queryKey = [SEO_METADATA_API, { ...target, limit: 1 }];
  const entries = useQuery<{ items: SeoEntry[] }>({ queryKey });
  const entry = entries.data?.items[0];
  const savedEntry = (next: SeoEntry) => {
    queryClient.setQueryData(queryKey, { items: [next] });
    setSaved(next.status);
    if (next.status === 'published') onPublished();
  };
  return <Card>
    <CardHeader>
      <CardTitle>Page metadata · {target.language.toUpperCase()}</CardTitle>
      <CardDescription>
        {entry?.status === 'published' ? 'Published' : entry ? 'Draft' : 'Default page metadata'}.
        Empty social fields use the page defaults. Public caches may take time to refresh after publication.
      </CardDescription>
    </CardHeader>
    <CardContent>
      {entries.isPending ? <p role="status">Loading saved metadata…</p>
        : entries.isError ? <Button variant="outline" onClick={() => entries.refetch()}>Retry loading metadata</Button>
        : <SeoMetadataForm key={entry?.updatedAt || 'new'} entry={entry} target={target} baseline={baseline} onSaved={savedEntry} />}
      {saved && <p role="status" className="mt-3 text-sm">{saved === 'published' ? 'Metadata published.' : 'Draft saved.'}</p>}
    </CardContent>
  </Card>;
}

export default function SeoPreview() {
  const [selectedLanguage, setSelectedLanguage] = useState('en');

  const [pageInput, setPageInput] = useState('');
  const [pagePath, setPagePath] = useState('');
  const [pathError, setPathError] = useState(false);
  const url = pagePath || `/${selectedLanguage}`;
  
  const { data: seoData, isLoading, error, isFetching } = useQuery<SeoData>({
    queryKey: ['/api/seo/page-data', { url, metadataEditor: '1' }],
    retry: false,
  });

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['/api/seo/page-data', { url, metadataEditor: '1' }] });
  };

  const hreflangCount = seoData?.seoTags?.hreflangs?.filter(tag => tag.hreflang !== 'x-default').length || 0;
  const hasDefaultHreflang = seoData?.seoTags?.hreflangs?.some(tag => tag.hreflang === 'x-default');

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-6 lg:px-8 space-y-5 sm:space-y-6" data-testid="admin-seo-preview">
      <div className="mb-8">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <Search className="h-8 w-8 text-primary" />
            <h1 className="text-3xl font-bold">SEO Meta Tags Preview</h1>
          </div>
          <Badge variant="outline" className="text-sm">
            <Eye className="h-3 w-3 mr-1" />
            Rendered SEO
          </Badge>
        </div>
        <p className="text-muted-foreground">
          Preview the metadata served for a public page and manage page-specific translations.
        </p>
      </div>

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Language Selection</CardTitle>
            <CardDescription>
              Choose a homepage language or enter a localized page address.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4">
              <Select
                value={selectedLanguage}
                onValueChange={language => { setSelectedLanguage(language); setPagePath(''); setPageInput(''); setPathError(false); }}
              >
                <SelectTrigger className="w-64" data-testid="select-language">
                  <SelectValue placeholder="Select language" />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.name} ({lang.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                onClick={handleRefresh}
                variant="outline"
                size="sm"
                data-testid="button-refresh"
                disabled={isFetching}
              >
                <RefreshCw className="h-4 w-4 mr-2" />
                Refresh
              </Button>
            </div>
            <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={event => {
              event.preventDefault();
              const path = pageInput.trim() ? seoPath(pageInput.trim()) : '';
              setPathError(path === null);
              if (path !== null) setPagePath(path);
            }}>
              <div className="w-full max-w-xl space-y-2">
                <Label htmlFor="seo-page-path">Page address</Label>
                <Input id="seo-page-path" value={pageInput} onChange={event => setPageInput(event.target.value)}
                  placeholder="/tr/istasyon/kral-fm" />
              </div>
              <Button type="submit" variant="outline">Preview page</Button>
            </form>
            {pathError && <p role="alert" className="mt-2 text-sm text-destructive">Enter a MegaRadio address with an active language prefix.</p>}
          </CardContent>
        </Card>

        {isLoading ? (
          <Card>
            <CardContent className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <span className="ml-3 text-muted-foreground">Loading SEO data...</span>
            </CardContent>
          </Card>
        ) : error ? (
          <Card><CardContent role="alert" className="py-8 text-red-700">SEO metadata could not load. This is not an empty SEO configuration. Use Refresh to try again.</CardContent></Card>
        ) : seoData?.seoTags ? (
          <>
            {seoData.seoMetadataTarget && <SeoMetadataEditor key={url} target={seoData.seoMetadataTarget}
              baseline={seoData.seoTags} onPublished={handleRefresh} />}
            <Card>
              <CardHeader>
                <CardTitle>Primary Meta Tags</CardTitle>
                <CardDescription>
                  Title and description that appear in Google search results
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-sm font-semibold text-muted-foreground">Title Tag</label>
                  <div className="mt-1 p-4 bg-muted rounded-lg border" data-testid="text-title">
                    <code className="text-sm">&lt;title&gt;{seoData.seoTags.title}&lt;/title&gt;</code>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Length: {seoData.seoTags.title?.length || 0} characters
                    {seoData.seoTags.title?.length > 60 && ' ⚠️ May be truncated (optimal: 50-60 chars)'}
                  </p>
                </div>

                <div>
                  <label className="text-sm font-semibold text-muted-foreground">Meta Description</label>
                  <div className="mt-1 p-4 bg-muted rounded-lg border" data-testid="text-description">
                    <code className="text-sm">
                      &lt;meta name="description" content="{seoData.seoTags.description}" /&gt;
                    </code>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Length: {seoData.seoTags.description?.length || 0} characters
                    {seoData.seoTags.description?.length > 160 && ' ⚠️ May be truncated (optimal: 150-160 chars)'}
                  </p>
                </div>

                <div>
                  <label className="text-sm font-semibold text-muted-foreground">Canonical URL</label>
                  <div className="mt-1 p-4 bg-muted rounded-lg border">
                    <code className="text-sm">
                      &lt;link rel="canonical" href="{seoData.seoTags.canonical}" /&gt;
                    </code>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Open Graph (Social Media)</CardTitle>
                <CardDescription>
                  How your page appears when shared on Facebook, LinkedIn, etc.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">OG Title</label>
                    <p className="mt-1 text-sm p-2 bg-muted rounded border">{seoData.seoTags.ogTitle}</p>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">OG Type</label>
                    <p className="mt-1 text-sm p-2 bg-muted rounded border">{seoData.seoTags.ogType}</p>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">OG Description</label>
                  <p className="mt-1 text-sm p-2 bg-muted rounded border">{seoData.seoTags.ogDescription}</p>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">OG URL</label>
                  <p className="mt-1 text-sm p-2 bg-muted rounded border font-mono">{seoData.seoTags.ogUrl}</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Twitter Card</CardTitle>
                <CardDescription>
                  How your page appears when shared on Twitter/X
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Card Type</label>
                    {/* The HTML renderer uses summary_large_image when the metadata has no card field. */}
                    <p className="mt-1 text-sm p-2 bg-muted rounded border">{seoData.seoTags.twitterCard || 'summary_large_image'}</p>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Twitter Title</label>
                    <p className="mt-1 text-sm p-2 bg-muted rounded border">{seoData.seoTags.twitterTitle}</p>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Twitter Description</label>
                  <p className="mt-1 text-sm p-2 bg-muted rounded border">{seoData.seoTags.twitterDescription}</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Hreflang Tags</CardTitle>
                <CardDescription>
                  International SEO - tells Google about all language versions
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="mb-4">
                  <Badge variant="secondary" className="text-lg">
                    {hreflangCount} Language Versions
                  </Badge>
                  {hasDefaultHreflang && <span className="ml-2 text-sm text-muted-foreground">+ x-default fallback</span>}
                </div>
                <div className="max-h-96 overflow-y-auto space-y-1">
                  {seoData.seoTags.hreflangs?.map((tag, index: number) => (
                    <div
                      key={index}
                      className="p-2 bg-muted rounded text-xs font-mono border"
                    >
                      &lt;link rel="alternate" hreflang="{tag.hreflang}" href="{tag.url}" /&gt;
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>SEO Keywords</CardTitle>
                <CardDescription>
                  Target keywords for search engine optimization
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm p-3 bg-muted rounded border">{seoData.seoTags.keywords}</p>
              </CardContent>
            </Card>
          </>
        ) : (
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">
              No SEO data available
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
