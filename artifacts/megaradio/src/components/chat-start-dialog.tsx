import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, Check, Search, X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { apiRequest, oauthBearerHeader, resolveApiUrl } from '@/lib/queryClient';
import { chatGet, getChatWorkflowCopy, type ChatContact } from '@/lib/chat-workflow';

const musicStyles = ['pop', 'rock', 'jazz', 'electronic', 'classical', 'hip-hop', 'rnb', 'folk', 'turkish', 'world', 'ambient', 'latin'] as const;
type Style = { slug: string; name: string };
type CatalogPage = { data: Style[]; totalPages?: number };

function searchKey(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}

interface ChatStartDialogProps {
  mode: 'direct' | 'group';
  language: string;
  contacts: ChatContact[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onClose: () => void;
  onDirect: (person: ChatContact) => void;
  onGroup: (id: string) => void;
  trigger: HTMLElement | null;
}

export function ChatStartDialog({ mode, language, contacts, loading, failed, onRetry, onClose, onDirect, onGroup, trigger }: ChatStartDialogProps) {
  const copy = getChatWorkflowCopy(language);
  const isGroup = mode === 'group';
  const [details, setDetails] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ChatContact[]>([]);
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [genres, setGenres] = useState<string[]>([]);
  const [moreStyles, setMoreStyles] = useState(false);
  const [genreSearch, setGenreSearch] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!photo) { setPhotoPreview(''); return; }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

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
  const people = contacts.filter(person => person.canMessage !== false
    && searchKey(`${person.fullName ?? ''} ${person.username}`).includes(searchKey(search.trim())));
  const groupTitle = details ? copy.group_details : copy.group_new;

  const togglePerson = (person: ChatContact) => setSelected(current => current.some(entry => entry._id === person._id)
    ? current.filter(entry => entry._id !== person._id)
    : current.length < 49 ? [...current, person] : current);
  const toggleGenre = (slug: string) => setGenres(current => current.includes(slug)
    ? current.filter(value => value !== slug)
    : current.length < 3 ? [...current, slug] : current);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending.current || !name.trim() || !selected.length) return;
    pending.current = true;
    setSaving(true);
    setError('');
    const request = new AbortController();
    controller.current = request;
    let uploading = Boolean(photo);
    try {
      let avatar: string | undefined;
      if (photo) {
        const body = new FormData();
        body.append('image', photo);
        const upload = await fetch(resolveApiUrl('/api/messages/upload-image'), {
          method: 'POST', credentials: 'include', headers: oauthBearerHeader(), body, signal: request.signal,
        });
        if (!upload.ok) throw new Error('Photo upload failed');
        const result = await upload.json();
        if (!/^\/uploads\/chat\/[a-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(result.imageUrl ?? '')) {
          throw new Error('Invalid group photo');
        }
        avatar = result.imageUrl;
        uploading = false;
      }
      const result = await apiRequest('POST', '/api/messages/groups', {
        headers: oauthBearerHeader(), signal: request.signal,
        body: { name: name.trim(), memberIds: selected.map(person => person._id), avatar, genres },
      });
      const { groupId } = await result.json();
      if (typeof groupId !== 'string' || !/^[a-f0-9]{24}$/.test(groupId)) throw new Error('Invalid group ID');
      if (!request.signal.aborted) onGroup(groupId);
    } catch (reason) {
      if (!request.signal.aborted) {
        const forbidden = reason instanceof Error && /^403\b/.test(reason.message);
        setError(uploading ? copy.group_photo_failed : forbidden ? copy.group_create_contacts_failed : copy.group_create_failed);
      }
    } finally {
      if (!request.signal.aborted) {
        pending.current = false;
        setSaving(false);
      }
    }
  };

  const genreButton = ({ slug, name: label }: Style) => (
    <button className="chat-style-choice" key={slug} type="button" aria-pressed={genres.includes(slug)}
      disabled={saving || (genres.length >= 3 && !genres.includes(slug))} onClick={() => toggleGenre(slug)}>
      {label}
    </button>
  );

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose(); }}>
      <DialogContent className="chat-workflow-dialog" dir={/^(ar|he)(-|$)/.test(language) ? 'rtl' : 'ltr'}
        onCloseAutoFocus={event => { if (trigger?.isConnected) { event.preventDefault(); trigger.focus(); } }}
        dismiss={<DialogClose className="chat-workflow-close" aria-label={copy.close} disabled={saving}><X size={20} /></DialogClose>}>
        <DialogTitle className="pe-12 text-lg">{isGroup ? groupTitle : copy.chat_new_conversation}</DialogTitle>
        <DialogDescription className={isGroup ? 'text-sm text-[#b3b3ba]' : 'sr-only'}>
          {isGroup ? copy.group_step.replace('{{step}}', details ? '2' : '1') : copy.group_contacts}
        </DialogDescription>
        {!details ? (
          <>
            <label className="chat-workflow-search">
              <Search size={17} aria-hidden="true" />
              <input aria-label={copy.search} placeholder={copy.search} value={search} onChange={event => setSearch(event.target.value)} />
            </label>
            {isGroup && <p className="text-sm text-[#b3b3ba]">{copy.group_contacts} · {selected.length}/49</p>}
            {isGroup && selected.length > 0 && <div className="flex flex-wrap gap-1">
              {selected.map(person => <button key={person._id} type="button" className="chat-style-choice inline-flex items-center gap-1"
                aria-label={copy.group_remove.replace('{{name}}', person.fullName || person.username)} onClick={() => togglePerson(person)}>
                {person.fullName || person.username}<X size={13} aria-hidden="true" />
              </button>)}
            </div>}
            <div className="chat-workflow-scroll">
              {loading ? <p role="status">{copy.loading}</p> : failed ? <div role="alert">
                <p>{copy.chat_load_failed}</p>
                <button className="chat-workflow-secondary" type="button" onClick={onRetry}>{copy.retry}</button>
              </div> : !people.length ? <p className="px-2 py-4 text-sm text-[#b3b3ba]">{copy.group_no_contacts}</p> :
                people.map(person => {
                  const picked = selected.some(entry => entry._id === person._id);
                  return <button className="chat-contact-choice" key={person._id} type="button"
                    role={isGroup ? 'checkbox' : undefined} aria-checked={isGroup ? picked : undefined}
                    disabled={isGroup && selected.length >= 49 && !picked}
                    onClick={() => isGroup ? togglePerson(person) : onDirect(person)}>
                    <PublicProfileAvatar profile={person} name="" size={38} className="size-[38px]" />
                    <span className="min-w-0 flex-1 truncate text-start">{person.fullName || person.username}</span>
                    {picked && <Check size={18} className="text-[#ff4199]" aria-hidden="true" />}
                  </button>;
                })}
            </div>
            {isGroup && <div className="space-y-3">
              <p className="text-sm text-[#b3b3ba]">{copy.group_invite_hint}</p>
              <button type="button" className="chat-workflow-primary" disabled={!selected.length} onClick={() => setDetails(true)}>{copy.group_next}</button>
            </div>}
          </>
        ) : (
          <form onSubmit={submit} className="min-h-0 space-y-4 overflow-y-auto pe-1">
            <label className="block space-y-2 text-sm">{copy.group_name}
              <input autoFocus className="chat-workflow-field" value={name} onChange={event => setName(event.target.value)}
                maxLength={80} required placeholder={copy.group_name_hint} disabled={saving} />
            </label>
            <label className="chat-workflow-secondary inline-flex cursor-pointer items-center gap-2">
              {photoPreview ? <img src={photoPreview} alt="" className="size-8 rounded-full object-cover" /> : <Camera size={18} aria-hidden="true" />}
              {copy.group_photo}
              <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={saving}
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  if (file.size > 5 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
                    setError(copy.group_photo_failed);
                    return;
                  }
                  setPhoto(file);
                  setError('');
                }} />
            </label>
            {photo && <button className="chat-workflow-secondary ms-2" type="button" disabled={saving}
              aria-label={copy.group_remove.replace('{{name}}', copy.group_photo)} onClick={() => setPhoto(null)}><X size={16} /></button>}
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
            {error && <p role="alert" className="text-sm text-[#ff91b8]">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="chat-workflow-secondary" disabled={saving} onClick={() => { setDetails(false); setError(''); }}>{copy.back}</button>
              <button type="submit" className="chat-workflow-primary" disabled={saving || !name.trim()}>{saving ? copy.loading : copy.group_create}</button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
