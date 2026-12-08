import { createContext, lazy, Suspense, useContext, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { CircleMinus, CirclePlus, CircleX } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useMessageInbox, type InboxMessagePreview } from '@/hooks/useUnreadMessageCount';
import { useTranslation } from '@/hooks/useTranslation';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import './web-chat-dock.css';

const Conversation = lazy(() => import('@/pages/messages').then(module => ({ default: module.DockConversation })));
const ChatDockContext = createContext<{ open(message: InboxMessagePreview): void } | null>(null);
export const useChatDock = () => useContext(ChatDockContext);

export function WebChatDockProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const { englishPath } = useSeoRouting();
  const { t, language } = useTranslation();
  const owner = isAuthenticated ? user?._id || (user as { id?: string } | null)?.id || '' : '';
  const inbox = useMessageInbox(owner);
  const [windowState, setWindow] = useState<{ owner: string; message: InboxMessagePreview; expanded: boolean; loaded: boolean } | null>(null);
  const [desktop, setDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1280px)').matches === true);
  const seen = useRef<{ owner: string; watermark: string } | null>(null);
  const heading = useRef<HTMLButtonElement>(null);
  const dock = useRef<HTMLElement>(null);
  const [shift, setShift] = useState(0);
  const drag = useRef<{ id: number; x: number; shift: number; left: number; width: number } | undefined>(undefined);
  const suppressClick = useRef(false);
  const current = owner && windowState?.owner === owner ? windowState : null;
  const showHere = desktop && !/^\/(?:profile\/messages|admin|tv|activate)(?:[/?#]|$)/.test(englishPath);
  const tr = language === 'tr';

  useEffect(() => {
    setWindow(value => value?.owner === owner ? value : null);
  }, [owner]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia('(min-width: 1280px)');
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    function keepDockOnScreen() {
      const bounds = dock.current?.getBoundingClientRect();
      if (!bounds?.width) return;
      const left = bounds.left - shift;
      const width = document.documentElement.clientWidth;
      setShift(Math.min(width - 24 - bounds.width - left, Math.max(24 - left, shift)));
    }
    window.addEventListener('resize', keepDockOnScreen);
    return () => window.removeEventListener('resize', keepDockOnScreen);
  }, [shift]);

  useEffect(() => {
    if (!owner || !inbox?.observedAt) return;
    const previous = seen.current;
    seen.current = { owner, watermark: inbox.observedAt };
    const arrival = inbox.latest;
    if (!showHere || !arrival || !previous || previous.owner !== owner ||
      Date.parse(arrival.createdAt) <= Date.parse(previous.watermark) || document.visibilityState !== 'visible') return;
    setWindow(value => value?.owner === owner ? value : { owner, message: arrival, expanded: false, loaded: false });
  }, [inbox, owner, showHere]);

  function open(message: InboxMessagePreview) {
    if (!owner) return;
    setWindow({ owner, message, expanded: true, loaded: true });
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  function toggle() {
    if (current) setWindow({ ...current, expanded: !current.expanded, loaded: true });
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    suppressClick.current = false;
    const bounds = dock.current?.getBoundingClientRect();
    if (!bounds || event.pointerType !== 'mouse' || event.button !== 0) return;
    drag.current = { id: event.pointerId, x: event.clientX, shift, left: bounds.left - shift, width: bounds.width };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const distance = event.clientX - start.x;
    if (!suppressClick.current && Math.abs(distance) < 6) return;
    suppressClick.current = true;
    const right = document.documentElement.clientWidth - 24 - start.width;
    const left = Math.min(right, Math.max(24, start.left + start.shift + distance));
    setShift(left - start.left);
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id === event.pointerId) drag.current = undefined;
  }

  return <ChatDockContext.Provider value={{ open }}>
    {children}
    {current && desktop && <aside ref={dock} hidden={!showHere} className="web-chat-dock" data-testid="web-chat-dock"
      style={{ '--chat-dock-shift': `${shift}px` } as CSSProperties}
      aria-label={current.message.name}
      data-expanded={current.expanded}>
      <div className="web-chat-dock__header">
        <button type="button" ref={heading} className="web-chat-dock__heading" aria-expanded={current.expanded}
          aria-controls="web-chat-dock-conversation"
          onPointerDown={startDrag} onPointerMove={moveDrag} onLostPointerCapture={endDrag}
          onClick={event => {
            if (event.detail === 0 || !suppressClick.current) toggle();
            suppressClick.current = false;
          }}>
          <PublicProfileAvatar profile={{ avatar: current.message.avatar ?? undefined, profileImageUrl: current.message.profileImageUrl ?? undefined }} name="" size={20} className="size-5 shrink-0" />
          <span className="truncate">{current.message.name}</span>
        </button>
        <button type="button" onClick={toggle} className="web-chat-dock__icon"
          aria-label={current.expanded ? t('chat_dock_minimize', tr ? 'Sohbeti küçült' : 'Minimize chat') : t('chat_dock_expand', tr ? 'Sohbeti aç' : 'Expand chat')}>
          {current.expanded ? <CircleMinus size={24} strokeWidth={1.5} aria-hidden="true" /> : <CirclePlus size={24} strokeWidth={1.5} aria-hidden="true" />}
        </button>
        <button type="button" onClick={() => setWindow(null)} className="web-chat-dock__icon"
          aria-label={t('chat_dock_close', tr ? 'Sohbeti kapat' : 'Close chat')}>
          <CircleX size={24} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <div id="web-chat-dock-conversation" className="web-chat-dock__body" hidden={!current.expanded}>
        {current.loaded && <Suspense fallback={<p role="status" className="p-3 text-sm text-[#a5a6aa]">{t('loading', tr ? 'Yükleniyor…' : 'Loading…')}</p>}>
          <Conversation key={`${owner}:${current.message.kind}:${current.message.targetId}`} owner={owner} target={current.message}
            visible={showHere && current.expanded} />
        </Suspense>}
      </div>
    </aside>}
  </ChatDockContext.Provider>;
}
