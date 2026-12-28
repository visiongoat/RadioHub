import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { genreDisplayName, genreSearchQuery } from '@workspace/seo-shared/genre-localization';
import { apiFetch } from '@/lib/queryClient';
import type { requestCopy } from './station-request-copy';
import { asText, changeFields, type Changes, type Field } from './station-changes';
import './station-change-fields.css';

type Labels = {
  copy: (key: keyof typeof requestCopy) => string;
  label: (key: keyof Changes) => string;
  language: string;
};
type Genre = { name: string; slug: string };

function GenreChoices({
  selected,
  onChange,
  language,
  copy,
}: Omit<Labels, 'label'> & {
  selected: string[];
  onChange: (genres: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setState('loading');
    const timer = setTimeout(
      async () => {
        try {
          const params = new URLSearchParams({
            search: genreSearchQuery(query.trim(), language),
            page: String(page),
            limit: '30',
          });
          const response = await apiFetch('/api/genres/precomputed?' + params, { signal: abort.signal });
          if (!response.ok) throw Error();
          const result = await response.json();
          if (abort.signal.aborted) return;
          const batch = result.data.filter((genre: Genre) => typeof genre?.slug === 'string' && genre.slug);
          setGenres((previous) => (page === 1 ? batch : [...previous, ...batch]));
          setMore(page < result.totalPages);
          setState('ready');
        } catch {
          if (!abort.signal.aborted) setState('error');
        }
      },
      query ? 220 : 0,
    );
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [page, query, language, attempt]);

  const options = genres.filter((genre) => !selected.includes(genre.slug));
  return (
    <div className="station-edits__genres">
      <div className="station-edits__chips">
        {selected.map((slug) => (
          <button
            key={slug}
            type="button"
            aria-pressed="true"
            onClick={() => onChange(selected.filter((g) => g !== slug))}
          >
            {asText([slug], language)}
            <X size={14} aria-hidden />
          </button>
        ))}
      </div>
      <label className="station-edits__search">
        <Search size={16} aria-hidden />
        <input
          type="search"
          aria-label={copy('searchGenres')}
          placeholder={copy('searchGenres')}
          maxLength={100}
          value={query}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
          onChange={(event) => {
            setGenres([]);
            setQuery(event.target.value);
            setPage(1);
          }}
        />
      </label>
      <div className="station-edits__chips station-edits__choices" aria-busy={state === 'loading'}>
        {options.map((genre) => (
          <button
            key={genre.slug}
            type="button"
            aria-pressed="false"
            disabled={selected.length >= 24}
            onClick={() => onChange([...selected, genre.slug])}
          >
            {genreDisplayName(genre, language)}
          </button>
        ))}
        {state === 'loading' && <span role="status">{copy('loadGenres')}</span>}
        {state === 'error' && (
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            {copy('retryGenres')}
          </button>
        )}
        {state === 'ready' && !genres.length && <span role="status">{copy('noGenres')}</span>}
        {state === 'ready' && more && (
          <button type="button" onClick={() => setPage((n) => n + 1)}>
            {copy('moreGenres')}
          </button>
        )}
      </div>
    </div>
  );
}

const limits: Partial<Record<Field, number>> = {
  name: 160,
  frequency: 60,
  codec: 40,
  mediaGroup: 160,
  other: 500,
};

export function StationChangeFields({
  current,
  draft,
  onChange,
  fieldClass,
  ...labels
}: Labels & {
  current: Changes;
  draft: Changes;
  onChange: (draft: Changes) => void;
  fieldClass: string;
}) {
  const { language, copy, label } = labels;
  const [more, setMore] = useState(() => changeFields.slice(6).some((key) => key in draft));
  const reveal = useRef<Field | null>(null);
  const toggle = (key: Field) => {
    const next = { ...draft };
    if (key in next) delete next[key];
    else {
      reveal.current = key;
      if (key === 'genres') next.genres = current.genres ?? [];
      else if (key === 'bitrate') next.bitrate = current.bitrate || undefined;
      else next[key] = current[key] ?? '';
    }
    onChange(next);
  };
  return (
    <div className="station-edits">
      <p className="text-sm font-normal leading-5 text-[#ccc]">{copy('editHint')}</p>
      <div className="station-edits__fields">
        {changeFields.slice(0, more ? undefined : 6).map((key) => {
          const active = key in draft;
          return (
            <button type="button" key={key} aria-pressed={active} onClick={() => toggle(key)}>
              {active ? <Check size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
              {label(key)}
            </button>
          );
        })}
      </div>
      <button
        className="station-edits__more"
        type="button"
        aria-expanded={more}
        onClick={() => setMore(!more)}
      >
        {copy('moreFields')}
        <ChevronDown size={16} aria-hidden />
      </button>
      {changeFields
        .filter((key) => key in draft)
        .map((key) => {
          const currentText = asText(current[key], language);
          const isUrl = key.endsWith('Url') || key === 'website';
          return (
            <div
              className="station-edits__editor"
              key={key}
              role="group"
              aria-label={label(key)}
              ref={(node) => {
                if (node && reveal.current === key) {
                  reveal.current = null;
                  node.scrollIntoView?.({ block: 'nearest' });
                }
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span>{label(key)}</span>
                <button
                  type="button"
                  aria-label={copy('close') + ' · ' + label(key)}
                  onClick={() => toggle(key)}
                >
                  <X size={16} aria-hidden />
                </button>
              </div>
              {currentText && (
                <p className="station-edits__current">
                  {copy('current')} · <bdi>{currentText}</bdi>
                </p>
              )}
              {key === 'genres' ? (
                <GenreChoices
                  {...labels}
                  selected={draft.genres ?? []}
                  onChange={(genres) => onChange({ ...draft, genres })}
                />
              ) : key === 'description' ? (
                <textarea
                  aria-label={label(key)}
                  rows={4}
                  maxLength={2000}
                  required
                  className={fieldClass}
                  value={draft.description}
                  onChange={(e) => onChange({ ...draft, description: e.target.value })}
                />
              ) : (
                <input
                  type={isUrl ? 'url' : key === 'bitrate' ? 'number' : 'text'}
                  required
                  aria-label={label(key)}
                  pattern={isUrl ? 'https?://.+' : undefined}
                  dir={isUrl ? 'ltr' : 'auto'}
                  placeholder={isUrl ? 'https://' : undefined}
                  maxLength={isUrl ? 2048 : (limits[key] ?? 100)}
                  min={key === 'bitrate' ? 1 : undefined}
                  max={key === 'bitrate' ? 9999 : undefined}
                  className={fieldClass}
                  value={draft[key] ?? ''}
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      [key]: key === 'bitrate' ? e.target.valueAsNumber || undefined : e.target.value,
                    })
                  }
                />
              )}
            </div>
          );
        })}
    </div>
  );
}
