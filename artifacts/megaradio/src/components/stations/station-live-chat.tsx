import { lazy, type RefObject, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, Eye, MessageSquare, MoreHorizontal } from 'lucide-react';
import { ChatMediaPicker, GifPicture, MessageGif } from '@/components/chat-media-picker';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuth } from '@/hooks/useAuth';
import { StationRoomError, useStationLiveChat, type RoomMessage } from '@/hooks/useStationLiveChat';
import { useTranslation } from '@/hooks/useTranslation';
import { gifReference, recordGifShare, type ChatGif } from '@/lib/chat-gifs';
import './station-live-chat.css';

const AuthModal = lazy(() => import('@/components/auth/auth-modal'));
const reactions = ['👍', '❤️', '😂', '😮', '😢', '🙏', '♫'];
const icon = (name: string) => '/icons/station-chat/station-chat-' + name + '.svg';
const closeIcon = <img src="/icons/mini-player/close-error.svg" alt="" width="24" height="24" />;

export interface StationChatDraft {
  text: string;
  gif: ChatGif | null;
}

interface StationChatProps {
  draft: RefObject<StationChatDraft | null>;
  stationId: string;
  docked: boolean;
  compact: boolean;
  onClose: () => void;
}

export default function StationLiveChat(props: StationChatProps) {
  const { user, isAuthenticated, isLoading } = useAuth();
  return <StationRoom key={user?._id ?? 'guest'} {...props}
    user={isAuthenticated ? user : null} authLoading={isLoading} />;
}

function StationRoom({ stationId, docked, compact, draft, onClose, user, authLoading }: StationChatProps & {
  user: ReturnType<typeof useAuth>['user'];
  authLoading: boolean;
}) {
  const room = useStationLiveChat(stationId, Boolean(user));
  const { language, t } = useTranslation();
  const tr = language === 'tr';
  const label = (key: string, en: string, turkish: string) => t(key, tr ? turkish : en);
  const title = label('station_live_chat', 'Live chat', 'Canlı sohbet');
  const closeLabel = label('general_close', 'Close', 'Kapat');
  const retry = label('general_try_again', 'Try again', 'Tekrar dene');
  const [text, setText] = useState(() => draft.current?.text ?? '');
  const [gif, setGif] = useState<ChatGif | null>(() => draft.current?.gif ?? null);
  useLayoutEffect(() => {
    draft.current = text || gif ? { text, gif } : null;
  }, [draft, text, gif]);
  const [picker, setPicker] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [isSending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [showJump, setShowJump] = useState(false);
  const history = useRef<HTMLDivElement>(null);
  const messages = useRef<HTMLOListElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const followLatest = useRef(true);
  const readingPosition = useRef(0);
  const beforePage = useRef<{ height: number; top: number } | null>(null);

  useEffect(() => {
    if (!docked) close.current?.focus({ preventScroll: true });
  }, [docked]);
  useEffect(() => { if (compact) setPicker(false); }, [compact]);
  useEffect(() => { if (gif) sendButton.current?.focus({ preventScroll: true }); }, [gif]);

  useLayoutEffect(() => {
    const field = input.current;
    if (picker && field && document.activeElement !== field) {
      field.scrollLeft = field.matches(':dir(rtl)') ? -field.scrollWidth : field.scrollWidth;
    }
  }, [text, picker]);

  useLayoutEffect(() => {
    const element = history.current;
    if (!element || !element.clientHeight) return;
    if (beforePage.current) {
      element.scrollTop = beforePage.current.top + element.scrollHeight - beforePage.current.height;
      beforePage.current = null;
    } else if (followLatest.current) {
      element.scrollTop = element.scrollHeight;
    } else {
      element.scrollTop = readingPosition.current;
    }
    readingPosition.current = element.scrollTop;
  }, [room.messages, picker, gif, compact]);

  // Late font, media and panel sizing can move the newest row after the first layout.
  const hasMessages = room.messages.length > 0;
  useLayoutEffect(() => {
    const viewport = history.current;
    const list = messages.current;
    if (!viewport || !list || typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(() => {
      if (followLatest.current && !beforePage.current) viewport.scrollTop = viewport.scrollHeight;
    });
    sizes.observe(viewport);
    sizes.observe(list);
    return () => sizes.disconnect();
  }, [compact, hasMessages]);

  const jumpToLatest = () => {
    followLatest.current = true;
    setShowJump(false);
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  };

  const loadEarlier = async () => {
    if (!history.current) return;
    beforePage.current = { height: history.current.scrollHeight, top: history.current.scrollTop };
    try {
      await room.loadOlder();
    } catch {
      beforePage.current = null;
      setNotice(label('station_chat_history_failed', 'Earlier messages could not be loaded.', 'Önceki mesajlar yüklenemedi.'));
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!room.connected || isSending || (!text.trim() && !gif)) return;
    setSending(true);
    setNotice('');
    try {
      const sent = await room.send(gif ? gifReference(gif.slug) : text.trim(), gif ? 'gif' : 'text');
      if (sent) {
        if (gif) void recordGifShare(gif).catch(() => {});
        if (!gif) setText('');
        setGif(null);
        jumpToLatest();
      }
    } catch (error) {
      setNotice(error instanceof StationRoomError && error.quota?.remaining === 0
        ? label('station_chat_limit_reached', 'You’ve reached today’s chat limit.', 'Bugünkü sohbet sınırına ulaştın.')
        : label('station_chat_send_failed', 'Message could not be sent. Try again.', 'Mesaj gönderilemedi. Tekrar dene.'));
    } finally {
      setSending(false);
    }
  };

  const messageAction = async (kind: 'delete' | 'report' | 'block', message: RoomMessage) => {
    try {
      if (kind === 'report' && !window.confirm(label('station_chat_report_confirm', 'Report this message?', 'Bu mesajı bildirmek istiyor musun?'))) return;
      if (kind === 'block' && !window.confirm(label('station_chat_block_confirm', 'Block this listener?', 'Bu dinleyiciyi engellemek istiyor musun?'))) return;
      if (kind === 'delete' && !window.confirm(label('station_chat_delete_confirm', 'Delete this message?', 'Bu mesajı silmek istiyor musun?'))) return;
      await room.moderate(kind, message);
      setNotice(label('station_chat_action_saved', 'Done.', 'İşlem tamamlandı.'));
    } catch {
      setNotice(label('station_chat_action_failed', 'The action could not be completed.', 'İşlem tamamlanamadı.'));
    }
  };

  const react = async (message: RoomMessage, emoji: string) => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    const selected = message.reactions?.some(reaction => reaction.userId === user._id && reaction.emoji === emoji);
    try {
      await room.react(message, selected ? null : emoji);
    } catch {
      setNotice(label('station_chat_reaction_failed', 'Reaction could not be saved.', 'Tepki kaydedilemedi.'));
    }
  };

  const senderName = (message: RoomMessage) => message.sender?.fullName || message.sender?.username
    || label('station_chat_listener', 'Listener', 'Dinleyici');
  const listeners = room.presence !== null && <span className="station-chat__presence"
    aria-label={label('station_chat_listeners', 'Listeners', 'Dinleyiciler') + ' ' + room.presence}>
    <Eye size={16} aria-hidden="true" /> {room.presence}
  </span>;

  // Keep the room subscription and draft, but remove every message body and input
  // from the DOM (including the accessibility tree) while privacy mode is on.
  if (compact) {
    return <section className="station-chat station-chat--compact" id="station-live-chat" data-docked aria-label={title}>
      <div className="station-chat__heading">
        <img src={icon('heading')} alt="" width="16" height="16" />
        <h2>{title}</h2>
      </div>
      {room.messages.length ? (
        <ol className="station-chat__recent">
          {room.messages.slice(-9).map(message => (
            <li key={message._id}>
              <PublicProfileAvatar profile={message.sender ?? {}} name="" size={22} className="size-[22px]" />
              <bdi>{senderName(message)}</bdi>
            </li>
          ))}
        </ol>
      ) : (
        <div className="station-chat__empty" role="status">
          {room.error ? <button className="station-chat__text-button" type="button" onClick={room.retry}>{retry}</button>
            : room.loading ? label('general_loading', 'Loading…', 'Yükleniyor…')
            : <><MessageSquare aria-hidden="true" /><span>{label('station_chat_say_hello', 'Say hello first.', 'İlk selam senden olsun.')}</span></>}
        </div>
      )}
      {listeners}
    </section>;
  }

  return <section className="station-chat" id="station-live-chat" data-docked={docked || undefined} aria-label={title}
    onKeyDown={event => { if (event.key === 'Escape' && !authOpen) { event.stopPropagation(); onClose(); } }}>
    <div className="station-chat__heading">
      <img src={icon('heading')} alt="" width="18" height="18" />
      <h2>{title}</h2>
      {listeners}
      {!docked && <button ref={close} className="station-chat__icon" type="button" aria-label={closeLabel} onClick={onClose}>{closeIcon}</button>}
    </div>
    <div className="station-chat__history" ref={history} tabIndex={0} aria-label={label('station_chat_messages', 'Chat messages', 'Sohbet mesajları')}
      onScroll={event => {
        const element = event.currentTarget;
        if (!element.clientHeight) return;
        readingPosition.current = element.scrollTop;
        followLatest.current = element.scrollHeight - element.clientHeight - element.scrollTop < 48;
        setShowJump(!followLatest.current);
      }}>
      {room.hasMore && <button type="button" className="station-chat__text-button" disabled={room.older} onClick={loadEarlier}>
        {room.older ? label('general_loading', 'Loading…', 'Yükleniyor…') : label('station_chat_earlier', 'Earlier messages', 'Önceki mesajlar')}
      </button>}
      {hasMessages && <ol ref={messages} className="station-chat__messages">{room.messages.map(message => {
        const name = senderName(message);
        const mine = message.userId === user?._id;
        const time = new Date(message.createdAt);
        const ownMessageCanBeDeleted = mine && Date.now() - time.getTime() < 48 * 60 * 60 * 1000;
        return <li key={message._id} className="station-chat__message">
          <PublicProfileAvatar profile={message.sender ?? {}} name="" size={26} className="size-[26px]" />
          <div className="station-chat__message-copy">
            <span className="station-chat__name">{name}</span>
            {message.messageType === 'gif' ? <><MessageGif reference={message.content} language={language} />{message.caption && <p>{message.caption}</p>}</> : <p>{message.content}</p>}
            {Boolean(message.reactions?.length) && <div className="station-chat__reactions">
              {reactions.map(emoji => {
                const entries = message.reactions?.filter(reaction => reaction.emoji === emoji) ?? [];
                return entries.length > 0 && <button type="button" key={emoji} onClick={() => void react(message, emoji)}
                  aria-pressed={entries.some(entry => entry.userId === user?._id)}>{emoji} {entries.length}</button>;
              })}
            </div>}
          </div>
          {Number.isFinite(time.getTime()) && <time dateTime={message.createdAt}>{time.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}</time>}
          {user && <DropdownMenu>
            <DropdownMenuTrigger asChild><button className="station-chat__icon" type="button" aria-label={label('station_chat_message_actions', 'Message actions', 'Mesaj işlemleri')}><MoreHorizontal size={18} /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="station-chat__menu">
              <div className="station-chat__reactions p-1">
                {reactions.map(emoji => <DropdownMenuItem disabled={!room.connected} key={emoji}
                  onSelect={() => void react(message, emoji)}>{emoji}</DropdownMenuItem>)}
              </div>
              {ownMessageCanBeDeleted && <DropdownMenuItem onSelect={() => void messageAction('delete', message)}>{label('station_chat_delete', 'Delete message', 'Mesajı sil')}</DropdownMenuItem>}
              {!mine && <DropdownMenuItem onSelect={() => void messageAction('report', message)}>{label('station_chat_report', 'Report message', 'Mesajı bildir')}</DropdownMenuItem>}
              {!mine && <DropdownMenuItem onSelect={() => void messageAction('block', message)}>{label('station_chat_block', 'Block listener', 'Dinleyiciyi engelle')}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>}
        </li>;
      })}</ol>}
      {(!room.messages.length || room.error) && <div className="station-chat__empty" role="status">
        {room.loading ? label('general_loading', 'Loading…', 'Yükleniyor…') : room.error ? <>
          <p>{label('station_chat_unavailable', 'Live chat could not connect.', 'Canlı sohbete bağlanılamadı.')}</p>
          <button type="button" className="station-chat__text-button" onClick={room.retry}>{retry}</button>
        </> : <>
          <MessageSquare aria-hidden="true" />
          <strong>{label('station_chat_say_hello', 'Say hello first.', 'İlk selam senden olsun.')}</strong>
          <span>{label('station_chat_meet_listeners', 'Meet other listeners of this station.', 'Bu istasyonu dinleyenlerle burada buluş.')}</span>
        </>}
      </div>}
    </div>
    {showJump && <button type="button" className="station-chat__jump" onClick={jumpToLatest}
      aria-label={label('station_chat_latest', 'Jump to latest message', 'Son mesaja git')}><ArrowDown size={18} /></button>}
    {notice && <p className="station-chat__notice" role="status">{notice}</p>}
    {picker && <ChatMediaPicker language={language} disabled={isSending} closeIcon={closeIcon} expandGifsOnScroll
      onClose={() => { setPicker(false); (input.current ?? sendButton.current)?.focus({ preventScroll: true }); }}
      onEmoji={emoji => {
        setGif(null);
        setText(previous => Array.from(previous + emoji).length <= 400 ? previous + emoji : previous);
      }}
      onGif={selection => { setGif(selection); setPicker(false); }} />}
    {gif && !picker && <div className="station-chat__preview"><GifPicture gif={gif} /><button type="button" className="station-chat__icon" onClick={() => setGif(null)} aria-label={label('station_chat_remove_gif', 'Remove GIF', 'GIF’i kaldır')}>{closeIcon}</button></div>}
    {user ? <form className="station-chat__composer" onSubmit={submit}>
      <PublicProfileAvatar profile={user} name="" size={32} className="size-8" />
      {gif ? <span className="min-w-0 flex-1 px-1 text-sm text-[#c3c3c3]">{label('station_chat_gif_ready', 'GIF ready to send', 'GIF gönderilmeye hazır')}</span>
        : <input ref={input} value={text} onChange={event => setText(Array.from(event.target.value).slice(0, 400).join(''))}
          aria-label={label('station_chat_join', 'Join the chat…', 'Sohbete katıl…')} placeholder={label('station_chat_join', 'Join the chat…', 'Sohbete katıl…')} />}
      <button type="button" className="station-chat__icon" aria-label="Emoji / GIF" aria-expanded={picker} onClick={() => setPicker(open => !open)}><img src={icon('emoji')} alt="" width="23" height="23" /></button>
      <button ref={sendButton} type="submit" className="station-chat__icon" disabled={!room.connected || isSending || (!text.trim() && !gif)}
        aria-label={label('station_chat_send', 'Send message', 'Mesaj gönder')}><img src={icon('send')} alt="" width="28" height="28" /></button>
    </form> : <div className="station-chat__composer">
      <button type="button" className="station-chat__guest" disabled={authLoading} onClick={() => setAuthOpen(true)}>
        <MessageSquare size={18} />{label('station_chat_sign_in', 'Log in to join the chat', 'Sohbete katılmak için giriş yap')}
      </button>
    </div>}
    {authOpen && <Suspense fallback={null}><AuthModal isOpen onClose={() => setAuthOpen(false)} /></Suspense>}
  </section>;
}
