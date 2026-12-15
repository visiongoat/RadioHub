import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { chatGet, getChatWorkflowCopy } from '@/lib/chat-workflow';

const musicStyles = ['pop', 'rock', 'jazz', 'electronic', 'classical', 'hip-hop', 'rnb', 'folk', 'turkish', 'world', 'ambient', 'latin'] as const;
const compactStyleCount = 5;
type Style = { slug: string; name: string };
type CatalogPage = { data: Style[]; totalPages?: number };

export function searchKey(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}

export function ChatGroupMusicStyles({ language, genres, onChange, saving, privateChat = false, compact = false }: {
  language: string;
  genres: string[];
  onChange: (genres: string[]) => void;
  saving: boolean;
  privateChat?: boolean;
  compact?: boolean;
}) {
  const copy = getChatWorkflowCopy(language);
  const [moreStyles, setMoreStyles] = useState(false);
  const [genreSearch, setGenreSearch] = useState('');
  const catalogId = useId();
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
  const primaryStyles: Style[] = musicStyles.map(slug => ({ slug, name: copy[`group_music_${slug}`] }));
  if (privateChat) primaryStyles.unshift({ slug: 'love', name: copy.group_music_love });
  const visibleStyles = compact ? primaryStyles.slice(0, compactStyleCount) : primaryStyles;
  const visibleSlugs = new Set(visibleStyles.map(style => style.slug));
  const additionalStyles = new Map(primaryStyles.slice(visibleStyles.length).map(style => [style.slug, style]));
  for (const style of catalog.data?.values() ?? []) {
    if (style.slug && style.name && !visibleSlugs.has(style.slug) && !additionalStyles.has(style.slug)) {
      additionalStyles.set(style.slug, style);
    }
  }
  const term = searchKey(genreSearch.trim());
  const extraStyles = [...additionalStyles.values()].filter(style => searchKey(style.name).includes(term));
  const toggleGenre = (slug: string) => onChange(genres.includes(slug) ? genres.filter(value => value !== slug) : [...genres, slug].slice(0, 3));

  const genreButton = ({ slug, name: label }: Style) => (
    <button className="chat-style-choice" key={slug} type="button" aria-pressed={genres.includes(slug)}
      disabled={saving || (genres.length >= 3 && !genres.includes(slug))} onClick={() => toggleGenre(slug)}>
      {label}
    </button>
  );

  return (
  <fieldset>
    <legend className="text-sm font-bold">{privateChat ? copy.chat_discovery_styles : copy.group_music_title} · {genres.length}/3</legend>
    <p className="mb-2 text-sm text-[#b3b3ba]">{privateChat ? copy.chat_discovery_hint : copy.group_music_hint}</p>
    <div className="flex flex-wrap gap-2">
      {visibleStyles.map(genreButton)}
      {!moreStyles && genres.filter(slug => !visibleSlugs.has(slug)).map(slug => genreButton(additionalStyles.get(slug) ?? { slug, name: slug }))}
      <button type="button" className="chat-style-choice" aria-expanded={moreStyles} aria-controls={moreStyles ? catalogId : undefined}
        onClick={() => setMoreStyles(current => !current)}>{copy.group_more_genres}</button>
    </div>
    {moreStyles && <div id={catalogId} className="mt-2 space-y-2">
      <input className="chat-workflow-field" aria-label={`${copy.group_music_title} · ${copy.search}`} placeholder={copy.search}
        value={genreSearch} onChange={event => setGenreSearch(event.target.value)} />
      <div className="chat-workflow-genre-catalog flex flex-wrap gap-2">
        {extraStyles.map(genreButton)}
        {catalog.isPending && <p role="status">{copy.loading}</p>}
        {catalog.isError && <button type="button" className="chat-workflow-secondary" onClick={() => void catalog.refetch()}>{copy.retry}</button>}
      </div>
    </div>}
  </fieldset>
  );
}
