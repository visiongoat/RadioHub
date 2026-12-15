import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { LogOut, MoreVertical, Pencil, UserPlus, UsersRound } from 'lucide-react';
import { ChatGroupMusicStyles } from '@/components/chat-group-music-styles';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { apiRequest, oauthBearerHeader, resolveApiUrl } from '@/lib/queryClient';
import { getChatWorkflowCopy, groupGenreLabel, type ChatContact, type WebChatGroup } from '@/lib/chat-workflow';

export function GroupChatAvatar({ group, size }: { group: WebChatGroup; size: number }) {
  return group.avatar ? <PublicProfileAvatar profile={group} className="shrink-0 rounded-full" size={size} name={group.name} />
    : <span className="group-chat-avatar" style={{ width: size, height: size }}><UsersRound size={Math.round(size * .47)} aria-hidden="true" /></span>;
}

interface Props {
  group: WebChatGroup;
  owner: string;
  language: string;
  trigger: HTMLElement | null;
  onClose: () => void;
  onUpdate: () => Promise<unknown>;
  onLeave: () => void;
  onInvite: () => void;
}

export default function ChatGroupInfo({ group, owner, language, trigger, onClose, onUpdate, onLeave, onInvite }: Props) {
  const copy = getChatWorkflowCopy(language);
  const { getLocalizedUrl } = useSeoRouting();
  const members = group.members ?? [];
  const admin = group.role === 'admin';
  const [now, setNow] = useState(Date.now);
  const [genres, setGenres] = useState<string[]>();
  const [leave, setLeave] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const photo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const current = Date.now();
    const deadlines = group.members?.flatMap(member => member.listening && member.listening.expiresAt > current ? [member.listening.expiresAt] : []) ?? [];
    const nearest = Math.min(...deadlines);
    if (!Number.isFinite(nearest)) return;
    const timeout = setTimeout(() => setNow(Date.now()), Math.max(0, nearest - current + 10));
    return () => clearTimeout(timeout);
  }, [group.members, now]);
  useEffect(() => () => request.current?.abort(), []);

  const run = async (operation: (signal: AbortSignal) => Promise<unknown>, complete?: () => void, error = copy.group_manage_failed) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setProblem('');
    try {
      await operation(controller.signal);
      if (controller.signal.aborted) return;
      await onUpdate();
      if (!controller.signal.aborted) complete?.();
    } catch { if (!controller.signal.aborted) setProblem(error); }
    finally { request.current = null; if (!controller.signal.aborted) setBusy(false); }
  };
  const post = (action: string, body: object, signal: AbortSignal) =>
    apiRequest('POST', '/api/messages/groups/' + group._id + '/' + action, { body, signal, headers: oauthBearerHeader() });
  const savePhoto = (file: File) => void run(async signal => {
    if (file.size > 5 * 1024 * 1024) throw new Error('Photo too large');
    const body = new FormData();
    body.append('image', file);
    const response = await fetch(resolveApiUrl('/api/messages/upload-image'), {
      method: 'POST', credentials: 'include', headers: oauthBearerHeader(), body, signal,
    });
    if (!response.ok) throw new Error('Photo upload failed');
    const result = await response.json();
    if (!/^\/uploads\/chat\/[a-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(result.imageUrl ?? '')) throw new Error('Invalid group photo');
    await post('photo', { avatar: result.imageUrl }, signal);
  }, undefined, copy.group_photo_failed);

  const personName = (person: ChatContact) => person._id === owner ? copy.chat_you : person.fullName || person.username || copy.group_member;

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="group-chat-info" dir={/^(ar|he)(-|$)/.test(language) ? 'rtl' : 'ltr'} dismiss={false} onCloseAutoFocus={event => {
      if (trigger?.isConnected) { event.preventDefault(); trigger.focus(); }
    }}>
      <header className="group-chat-info-heading">
        <DialogTitle>{copy.group_details}</DialogTitle>
        <DialogClose aria-label={copy.close} className="group-frequency-touch" disabled={busy}>
          <img width="34" height="34" src="/images/chat/discovery-close.svg" alt="" />
        </DialogClose>
      </header>
      <DialogDescription className="sr-only">{group.name}</DialogDescription>
      <div className="group-chat-info-body">
        <div className="group-chat-info-identity">
          {admin ? <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="group-chat-photo" aria-label={copy.group_photo} disabled={busy}>
              <GroupChatAvatar group={group} size={92} /><span><Pencil size={14} /></span>
            </button></DropdownMenuTrigger>
            <DropdownMenuContent className="group-chat-menu">
              {group.avatar && <DropdownMenuItem onSelect={() => setShowPhoto(true)}>{copy.chat_photo}</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => photo.current?.click()}>{copy.group_photo}</DropdownMenuItem>
              {group.avatar && <DropdownMenuItem onSelect={() => void run(signal => post('photo', { avatar: null }, signal), undefined, copy.group_photo_failed)}>{copy.group_remove_photo}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu> : group.avatar ? <button type="button" className="group-chat-photo" aria-label={copy.group_photo} onClick={() => setShowPhoto(true)}><GroupChatAvatar group={group} size={92}/></button>
            : <GroupChatAvatar group={group} size={92} />}
          {admin && <input ref={photo} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) savePhoto(file);
          }} />}
          <h3 dir="auto">{group.name}</h3>
          <p>{copy.group_participants} · {members.filter(member => member.status === 'active').length}</p>
        </div>
        <section className="group-chat-info-styles">
          {genres ? <ChatGroupMusicStyles genres={genres} onChange={setGenres} language={language} saving={busy} /> : <>
            <h4>{copy.group_music_title}</h4>
            <div className="group-chat-genres">{group.genres?.map(genre => <span key={genre}>{groupGenreLabel(copy, genre)}</span>)}</div>
          </>}
          {admin && <div className="group-chat-style-actions">
            {genres && <button type="button" disabled={busy} onClick={() => setGenres(undefined)}>{copy.cancel}</button>}
            <button type="button" disabled={busy} onClick={() => genres
              ? void run(signal => post('genres', { genres }, signal), () => setGenres(undefined))
              : setGenres(group.genres ?? [])}>{genres ? copy.save : copy.group_music_edit}</button>
          </div>}
        </section>
        {admin && <button className="group-chat-info-section group-chat-invite" type="button" disabled={busy || members.length >= 50} onClick={onInvite}>
          <UserPlus size={22} />{copy.group_add_member}
        </button>}
        <h4 className="group-chat-info-section"><UsersRound size={20} />{copy.group_participants}</h4>
        <ul className="group-chat-members">
          {members.map(({ user, role, status, listening }) => {
            const live = status === 'active' && listening?.groupId === group._id && listening.userId === user._id && listening.expiresAt > Math.max(now, Date.now()) ? listening : undefined;
            const canManage = admin && status === 'active' && user._id !== owner && user._id !== group.createdBy;
            return <li key={user._id}>
              <Link href={getLocalizedUrl(user._id === owner ? '/profile/settings' : '/users/' + encodeURIComponent(user._id))}
                aria-label={copy.group_view_profile.replace('{{name}}', personName(user))} className="group-chat-person" onClick={onClose}>
                <PublicProfileAvatar profile={user} className="shrink-0 rounded-full" size={46} name={personName(user)} />
                <span className="group-chat-person-copy">
                  <strong dir="auto">{personName(user)}</strong>
                  <span>{status === 'invited' ? copy.group_invited : user.username ? '@' + user.username : copy.group_member}</span>
                  {role === 'admin' && <small>{user._id === group.createdBy ? copy.group_creator : copy.group_admin}</small>}
                </span>
              </Link>
              {live && <div className="group-chat-member-live" aria-label={copy.group_listening_now + ': ' + live.name}>
                {/^(https?:\/\/|\/[^/])/.test(live.logo ?? '') && <img src={live.logo} width="30" height="30" alt="" loading="lazy"
                  onError={event => { event.currentTarget.hidden = true; }} />}
                <span><span>{copy.group_listening_now}</span><strong dir="auto">{live.name}</strong></span>
              </div>}
              {canManage && <DropdownMenu>
                <DropdownMenuTrigger asChild><button type="button" className="group-frequency-touch group-chat-member-menu" disabled={busy}
                  aria-label={personName(user) + ' · ' + (role === 'admin' ? copy.group_demote : copy.group_promote)}><MoreVertical size={20}/></button></DropdownMenuTrigger>
                <DropdownMenuContent className="group-chat-menu">
                  <DropdownMenuItem onSelect={() => void run(signal => post('role', { userId: user._id, role: role === 'admin' ? 'member' : 'admin' }, signal))}>
                    {role === 'admin' ? copy.group_demote : copy.group_promote}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>}
            </li>;
          })}
        </ul>
        <footer className="group-chat-info-footer">
          {problem && <p role="alert">{problem}</p>}
          {leave && <p>{copy.group_leave_confirm}</p>}
          <button type="button" disabled={busy} onClick={() => leave ? void run(signal => post('leave', {}, signal), onLeave) : setLeave(true)}>
            <LogOut size={20} />{copy.group_leave}
          </button>
          {leave && <button type="button" disabled={busy} onClick={() => setLeave(false)}>{copy.cancel}</button>}
        </footer>
      </div>
      {showPhoto && group.avatar && <div className="group-chat-photo-view">
        <button type="button" aria-label={copy.close} onClick={() => setShowPhoto(false)} className="group-frequency-touch"><img src="/images/chat/discovery-close.svg" alt="" width="34" height="34" /></button>
        <img src={group.avatar.startsWith('/uploads/') ? resolveApiUrl(group.avatar) : group.avatar} alt={group.name} />
      </div>}
    </DialogContent>
  </Dialog>;
}
