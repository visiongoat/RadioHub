import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { chatGet, getChatWorkflowCopy } from '@/lib/chat-workflow';

const musicStyles = ['pop', 'rock', 'jazz', 'electronic', 'classical', 'hip-hop', 'rnb', 'folk', 'turkish', 'world', 'ambient', 'latin'] as const;
type Style = { slug: string; name: string };
type CatalogPage = { data: Style[]; totalPages?: number };

export function searchKey(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}

export function ChatGroupMusicStyles({ language, genres, onChange, saving }: {
  language: string;
  genres: string[];
  onChange: (genres: string[]) => void;
  saving: boolean;
}) {
  const copy = getChatWorkflowCopy(language);
  const [moreStyles, setMoreStyles] = useState(false);
  const [genreSearch, setGenreSearch] = useState('');
  const catalog = useQuery({
    queryKey: ['chat-group-genre-catalog'],
    enabled: moreStyles,
    staleTime: 10 * 60_000,
    queryFn: async ({ signal }) => {
      const first = await chatGet<CatalogPage>('/api/genres?page=1&limit=500', signal);
      const styles = new Map((first.data || []).map(style => [style.slug, style]));
      for (let page = 2; page <= (first.totalPages ?? 1); page++) {
        const next = await chatGet<CatalogPage>(`/api/genres?page=${page}&limit=500`, signal);
        for (const style of next.data || []) styles.set(style.slug, style);
      }
      return styles;
    },
  });
  const primaryStyles = musicStyles.map(slug => ({ slug, name: copy[`group_music_${slug}`] }));
  const primarySlugs = new Set<string>(musicStyles);
  const extraStyles = Array.from(catalog.data?.values() ?? [])
    .filter(style => style.slug && style.name && !primarySlugs.has(style.slug) && searchKey(style.name).includes(searchKey(genreSearch.trim())));
  const toggleGenre = (slug: string) => onChange(genres.includes(slug) ? genres.filter(value => value !== slug) : [...genres, slug].slice(0, 3));

  const genreButton = ({ slug, name: label }: Style) => (
    <button className="chat-style-choice" key={slug} type="button" aria-pressed={genres.includes(slug)}
      disabled={saving || (genres.length >= 3 && !genres.includes(slug))} onClick={() => toggleGenre(slug)}>
      {label}
    </button>
  );

  return (
  <fieldset>
    <legend className="text-sm font-bold">{copy.group_music_title} · {genres.length}/3</legend>
    <p className="mb-2 text-sm text-[#b3b3ba]">{copy.group_music_hint}</p>
    <div className="flex flex-wrap gap-2">
      {primaryStyles.map(genreButton)}
      {genres.filter(slug => !primarySlugs.has(slug) && !moreStyles).map(slug => genreButton(catalog.data?.get(slug) ?? { slug, name: slug }))}
      <button type="button" className="chat-style-choice" aria-expanded={moreStyles} onClick={() => setMoreStyles(current => !current)}>{copy.group_more_genres}</button>
    </div>
    {moreStyles && <div className="mt-2 space-y-2">
      <input className="chat-workflow-field" aria-label={`${copy.group_music_title} · ${copy.search}`} placeholder={copy.search}
        value={genreSearch} onChange={event => setGenreSearch(event.target.value)} />
      <div className="chat-workflow-genre-catalog flex flex-wrap gap-2">
        {catalog.isPending ? <p role="status">{copy.loading}</p> : catalog.isError
          ? <button type="button" className="chat-workflow-secondary" onClick={() => void catalog.refetch()}>{copy.retry}</button>
          : extraStyles.map(genreButton)}
      </div>
    </div>}
  </fieldset>
  );
}
