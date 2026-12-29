import { OfferLink } from '@/components/OfferLink';
import { offerUrl } from '@/lib/subscription-offers';
import { socialCopy, socialError, type ChatRequestState } from '@/lib/social-access';
import { ChatRadioMessage } from '@/components/chat-radio-message';
import { ChatGroupPresence } from '@/components/chat-group-presence';
import type { DiscoveryStation } from '@/lib/chat-group-discovery';
import { RADIO_CAPTION_LIMIT, makeRadioGiftRequest, parseRadioGift } from '@/lib/chat-radio';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { StationLogo } from '@/components/ui/station-logo';
import { Fragment, Suspense, lazy, useState, useEffect, useLayoutEffect, useRef, useCallback, useId } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Circle, CheckCheck, Users, MessageCircle, ArrowLeft, ArrowDown, Camera, ImagePlus, Smile, X, SquarePen, UsersRound, MoreHorizontal, Pin, Trash2 } from "lucide-react";
import { Link, useLocation, useSearch } from 'wouter';

import { useAuth } from "@/hooks/useAuth";
import { apiRequest, oauthBearerHeader, resolveApiUrl } from "@/lib/queryClient";
import { useTranslation } from '@/hooks/useTranslation';
import { useChatViewport } from '@/hooks/use-chat-viewport';
import { getChatCopy } from '@/lib/chat-copy';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { ChatMediaPicker, GifPicture, MessageGif } from '@/components/chat-media-picker';
import { ChatPhotoCapture, ChatViewOncePhoto } from '@/components/chat-photo';
import { getChatMediaCopy } from '@/lib/chat-media-copy';
import { ChatStartDialog } from '@/components/chat-start-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { chatGet, chatInboxStateKey, getChatWorkflowCopy, groupIdentityKey, groupInboxKey, type ChatContact, type ChatInboxState, type WebChatGroup } from '@/lib/chat-workflow';
import { gifReference, recordGifShare, type ChatGif } from '@/lib/chat-gifs';
import type { InboxMessagePreview } from '@/hooks/useUnreadMessageCount';
import './messages.css';
import './chat-group.css';
import './chat-radio-picker.css';

const ChatStationPicker = lazy(() => import('@/components/chat-station-picker'));
const ChatGroupInfo = lazy(() => import('@/components/chat-group-info'));
const ChatFrequency = lazy(() => import('@/components/chat-group-frequency'));

// ─── Types ────────────────────────────────────────────────────────────────────

type UserInfo = ChatContact;

interface Conversation {
  partnerId: string;
  partner: UserInfo | null;
  lastMessage: string;
  lastMessageDeleted?: boolean;
  lastMessageAt: string;
  unreadCount: number;
  online?: boolean;
  group?: WebChatGroup;
}

interface MessageReference {
  _id: string;
  fromUserId: string;
  content: string;
  messageType?: Message['messageType'];
  deletedAt?: string | null;
}

interface Message {
  _id: string;
  fromUserId: string;
  toUserId: string;
  content: string;
  messageType?: 'text' | 'image' | 'emoji' | 'gif' | 'audio' | 'station';
  imageUrl?: string;
  sender?: UserInfo;
  groupId?: string;
  viewOnce?: boolean;
  viewOnceOpened?: boolean;
  deletedAt?: string|null;
  replyTo?: MessageReference | null;
  pinnedAt?: string | null;
  read: boolean;
  createdAt: string;
}

interface WsEvent {
  partnerId?: string;
  participants?: string[];
  groupId?: string;
  entries?: {userId:string;messageId:string;expiresAt:number}[];
  type: string;
  messageId?: string; scope?: 'self'|'everyone'; toUserId?:string; deletedAt?: string|null;
  message?: Message;
  sender?: UserInfo;
  fromUser?: UserInfo;
  fromUserId?: string;
  byUserId?: string;
  userId?: string;
  online?: boolean;
  echo?: boolean;
  onlineUsers?: string[];
  preview?: string;
  action?: string;
}

function messageSnippet(message: MessageReference, deleted: string) {
  if (message.deletedAt) return deleted;
  return message.messageType === 'station' ? parseRadioGift(message.content)?.name ?? '' : message.content;
}

function applyMessageDeletion(messages: Message[], id: string, scope: 'self' | 'everyone', deletedAt: string) {
  return messages.flatMap(message => {
    if (message._id === id) return scope === 'self' ? [] : [{
      ...message, deletedAt, content: '', imageUrl: undefined, replyTo: null, pinnedAt: null, messageType: 'text' as const,
    }];
    if (message.replyTo?._id !== id) return [message];
    return [{ ...message, replyTo: scope === 'self' ? null : { ...message.replyTo, deletedAt, content: '' } }];
  });
}

// ─── Avatar ───────────────────────────────────────────────────────────────────

function Avatar({ user, size = 40 }: { user: UserInfo | null; size?: number }) {
  if (!user) {
    return (
      <div
        className="rounded-full flex items-center justify-center bg-gray-800 flex-shrink-0"
        style={{ width: size, height: size }}
      >
        <Users size={size * 0.4} className="text-gray-600" />
      </div>
    );
  }
  const dot = user.online !== undefined && (
    <span
      className="absolute bottom-0 right-0 rounded-full border-2"
      style={{
        width: size * 0.27,
        height: size * 0.27,
        background: user.online ? "#22c55e" : "#4b5563",
        borderColor: "#151515",
      }}
    />
  );

  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <PublicProfileAvatar profile={user} name={user.fullName || user.username || 'User'} size={size} className="h-full w-full" />
      {dot}
    </div>
  );
}

function formatTime(iso: string, language: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return new Intl.RelativeTimeFormat(language, {numeric:'auto',style:'short'}).format(0,'second');
  if (diff < 3600) return new Intl.RelativeTimeFormat(language, {numeric:'auto',style:'short'}).format(-Math.floor(diff/60),'minute');
  if (diff < 86400) return d.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
  if (diff < 604800) return d.toLocaleDateString(language, { weekday: "short" });
  return d.toLocaleDateString(language, { month: "short", day: "numeric" });
}

// ─── Conversation Item ────────────────────────────────────────────────────────

function ConvItem({ conv, active, onClick, language }: { conv: Conversation; active: boolean; onClick: () => void; language: string }) {
  const name = conv.partner?.fullName || conv.partner?.username || "Unknown";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="chat-person flex w-full items-center gap-3 text-start"
    >
      <Avatar user={conv.partner ? { ...conv.partner, online: conv.online } : null} size={44} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between">
          <span className="text-white font-bold text-base truncate">{name}</span>
          {conv.group && <UsersRound size={15} className="mx-1 shrink-0 text-[#adadb6]" {...(language.startsWith('tr') ? { 'aria-label': 'Grup' } : { 'aria-label': 'Group' })} />}
          {conv.lastMessageAt && (
            <span className="text-gray-500 text-[11px] flex-shrink-0 ml-1">{formatTime(conv.lastMessageAt, language)}</span>
          )}
        </div>
        <div className="flex items-center justify-between mt-0.5">
          <span className="text-[#C5C5C5] text-sm truncate">{conv.lastMessageDeleted?(language.startsWith('tr')?'Bu mesaj silindi':language.startsWith('de')?'Nachricht gelöscht':'Message deleted'):conv.lastMessage || '—'}</span>
          {conv.unreadCount > 0 && (
            <span className="ms-2 flex-shrink-0 bg-[#FF4199] text-white text-[10px] font-bold rounded-sm px-1 min-w-4 text-center">
              {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

// ─── Message Bubble ───────────────────────────────────────────────────────────

function Bubble({ msg, isOwn, isLast, language, peerExpiresAt, onGroupListen, sharedWhileListening }: { msg: Message; isOwn: boolean; isLast: boolean; language: string; peerExpiresAt?:number; sharedWhileListening?: boolean; onGroupListen?:(stationId:string)=>void }) {
  if(msg.deletedAt)return <div className={`flex ${isOwn?'justify-end':'justify-start'} chat-message-row`}><div className="rounded-2xl bg-white/5 px-4 py-3 text-sm italic text-gray-400">{language.startsWith('tr')?'Bu mesaj silindi':language.startsWith('de')?'Diese Nachricht wurde gelöscht':'This message was deleted'}</div></div>;
  const isEmoji = msg.messageType === 'emoji';
  const isImage = msg.messageType === 'image' && msg.imageUrl;

  if(msg.messageType==='station')return <div className={`flex ${isOwn?'justify-end':'justify-start'} chat-message-row`}><ChatRadioMessage content={msg.content} messageId={msg._id} language={language} peerExpiresAt={peerExpiresAt} onGroupListen={onGroupListen} sharedWhileListening={sharedWhileListening}/></div>;
  if(msg.messageType==='audio')return <div className={`flex ${isOwn?'justify-end':'justify-start'} chat-message-row`}><div className="rounded-2xl bg-white/5 p-3"><audio controls preload="none" src={/^\/uploads\/chat\/voice-[a-z0-9_-]+\.(?:m4a|webm|ogg)$/i.test(msg.imageUrl||'')?msg.imageUrl:undefined} aria-label="Voice message"/><span className="text-[10px] text-gray-400">{new Date(msg.createdAt).toLocaleTimeString(language,{hour:'2-digit',minute:'2-digit'})}</span></div></div>;
  if (isEmoji) {
    return (
      <div className={`flex ${isOwn ? "justify-end" : "justify-start"} chat-message-row`}>
        <div className="flex flex-col items-center">
          <span className="text-5xl leading-none">{msg.content}</span>
          <span className="text-[10px] mt-1" style={{ color: "#5a5a6a" }}>
            {new Date(msg.createdAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>
      </div>
    );
  }

  if (msg.imageUrl?.startsWith('view-once:')) {
    return <div className={`chat-message-row flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
      <ChatViewOncePhoto reference={msg.imageUrl} opened={Boolean(msg.viewOnceOpened)} language={language} />
    </div>;
  }

  if (isImage || (msg.messageType === 'gif' && msg.imageUrl)) {
    return (
      <div className={`flex ${isOwn ? "justify-end" : "justify-start"} chat-message-row`}>
        <div className="min-w-0 max-w-[85%] sm:max-w-[75%] md:max-w-[70%]">
          {msg.messageType === 'gif' ? <MessageGif reference={msg.imageUrl!} language={language} /> : <img
            src={msg.imageUrl}
            alt="Shared image"
            className="rounded-2xl max-h-64 max-w-full object-contain cursor-pointer"
            style={{ borderBottomRightRadius: isOwn ? 4 : undefined, borderBottomLeftRadius: isOwn ? undefined : 4 }}
            onClick={() => window.open(msg.imageUrl, '_blank', 'noopener,noreferrer')}
          />}
          {msg.content && msg.content !== '📷 Photo' && msg.content !== 'GIF' && (
            <p dir="auto" className="text-white text-sm mt-1 px-1 [overflow-wrap:anywhere]">{msg.content}</p>
          )}
          <div className={`flex items-center gap-1 mt-1 px-1 ${isOwn ? "justify-end" : "justify-start"}`}>
            <span className="text-[11px] text-[#A7A7B2]">
              {new Date(msg.createdAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}
            </span>
            {isOwn && isLast && msg.read && <CheckCheck size={10} className="text-white/50" />}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex ${isOwn ? "justify-end" : "justify-start"} chat-message-row`}>
      <div
        className={`chat-bubble min-w-0 max-w-[85%] sm:max-w-[75%] md:max-w-[70%] ${isOwn ? 'chat-bubble--own' : 'chat-bubble--incoming'}`}
      >
        <p dir="auto" className="text-white text-sm font-medium leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">{msg.content}</p>
        <div className={`flex items-center gap-1 mt-1 ${isOwn ? "justify-end" : "justify-start"}`}>
          <span className="text-[10px] text-white/55">
            {new Date(msg.createdAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}
          </span>
          {isOwn && isLast && msg.read && <CheckCheck size={10} className="text-white/50" />}
        </div>
      </div>
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="flex justify-start mb-2">
      <div className="rounded-2xl px-4 py-3" style={{ background: "#2A2A2A", borderBottomLeftRadius: 4 }}>
        <div className="flex gap-1 items-center h-3">
          {[0, 1, 2].map(i => (
            <div
              key={i}
              className="w-1.5 h-1.5 rounded-full bg-gray-400"
              style={{ animation: `chatBounce 1.2s ease-in-out ${i * 0.2}s infinite` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function MessagesPage() {
  const { user } = useAuth();
  const myId = String(user?._id || (user as { id?: string } | null)?.id || '');
  const group = new URLSearchParams(useSearch()).get('group');
  const [pathname] = useLocation();
  const groupPage = group && /^[a-f0-9]{24}$/i.test(group) ? { id: group.toLowerCase(), backHref: pathname } : undefined;
  return <MessagesSession key={`${myId}:${groupPage?.id ?? ''}`} myId={myId} groupPage={groupPage} />;
}

export function DockConversation({ owner, target, visible }: { owner: string; target: InboxMessagePreview; visible: boolean }) {
  return <MessagesSession myId={owner} dock={{ target, visible }} />;
}

async function messageJson(url: string, signal?: AbortSignal) {
  return chatGet<any>(url, signal);
}

function readDraft(key: string) {
  try { return key ? sessionStorage.getItem(key) || '' : ''; } catch { return ''; }
}

function writeDraft(key: string, value: string) {
  if (!key) return;
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* The composer also works when browser storage is unavailable. */ }
}

function MessagesSession({ myId, dock, groupPage }: {
  myId: string;
  dock?: { target: InboxMessagePreview; visible: boolean };
  groupPage?: { id: string; backHref: string };
}) {
  const { t, language, localeTranslations } = useTranslation();
  const copy = getChatCopy(language);
  const englishLabels = new Set(Object.values(getChatCopy('en')));
  const chatLabel = (key: string, fallback: string) => {
    const value = localeTranslations?.[key]?.trim();
    // t() also consults the global English dictionary before its fallback.
    // Keep this fully localized shell independent of that legacy behavior.
    return value && !(language !== 'en' && englishLabels.has(value)) ? value : fallback;
  };
  const chatViewportRef = useChatViewport();
  const qc = useQueryClient();
  const [pathname, navigate] = useLocation();
  const workflow = getChatWorkflowCopy(language);
  const consent = socialCopy(language);

  const isGroup = Boolean(groupPage) || dock?.target.kind === 'group';
  const showsConversationList = !dock;
  const visible = dock?.visible ?? true;
  const conversationPrefix = isGroup ? '/api/messages/groups' : '/api/messages/conversation';
  const conversationPath = (id: string) => `${conversationPrefix}/${id}${isGroup ? '/messages' : ''}`;
  const [activeId, setActiveId] = useState<string | null>(dock?.target.targetId ?? groupPage?.id ?? null);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>(dock || groupPage ? 'chat' : 'list');
  const [input, setInput] = useState("");
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const draftKeyFor = (id: string) => myId ? `megaradio:chat-draft:${myId}:${isGroup ? 'group' : 'direct'}:${id}` : '';
  const draftKey = activeId ? draftKeyFor(activeId) : '';
  const [searchQ, setSearchQ] = useState("");
  const [searchRes, setSearchRes] = useState<UserInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [typing, setTyping] = useState<Set<string>>(new Set());
  const [localMsgs, setLocalMsgs] = useState<Message[]>([]);
  const [wsOk, setWsOk] = useState(false);
  const [tab, setTab] = useState<"chats" | "contacts">("chats");
  const [groupPanel, setGroupPanel] = useState<'info' | 'invite' | null>(null);
  const [frequencyOpen, setFrequencyOpen] = useState(false);
  const [discoveryMessageId, setDiscoveryMessageId] = useState<string>();
  const [groupStation, setGroupStation] = useState<string>();
  const groupNameTrigger = useRef<HTMLButtonElement>(null);
  const frequencyTrigger = useRef<HTMLButtonElement>(null);
  const [startMode, setStartMode] = useState<'direct' | 'group' | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const startTrigger = useRef<HTMLElement | null>(null);
  const [reply, setReply] = useState<MessageReference | null>(null);
  const [selectedMessages, setSelectedMessages] = useState<Message[]>([]);
  const [deleteTargets, setDeleteTargets] = useState<Message[]>([]);
  const [actionError, setActionError] = useState('');
  const [detachedHistory, setDetachedHistory] = useState(false);
  const messageOpenRef = useRef<string | null>(null);
  const mediaCopy = getChatMediaCopy(language);
  const [selectedGif, setSelectedGif] = useState<ChatGif | null>(null);
  const [mediaPicker, setMediaPicker] = useState<'gif' | 'emoji' | 'radio' | null>(null);
  const [selectedRadio, setSelectedRadio] = useState<Station | null>(null);
  const radioPickerId = useId();
  const radioCaptionTooLong = Boolean(selectedRadio && input.trim().length > RADIO_CAPTION_LIMIT);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [photoOnce, setPhotoOnce] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const cameraButton = useRef<HTMLButtonElement>(null);
  const tr = language === 'tr';
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sendError, setSendError] = useState<React.ReactNode>('');
  const [olderMessages, setOlderMessages] = useState<Message[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const scrollViewportRef = useRef({ width: 0, height: 0 });
  const lastScrollRef = useRef({ partner: '', message: '' });
  const prependScrollRef = useRef<{ height: number; top: number } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const gifButtonRef = useRef<HTMLButtonElement>(null);
  const radioButtonRef = useRef<HTMLButtonElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hbInterval = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const activeIdRef = useRef<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const imageRevision = useRef(0);

  // Use a ref for the latest onWsEvent to avoid stale closures in the WS handler
  const onWsEventRef = useRef<(ev: WsEvent) => void>(() => {});

  activeIdRef.current = visible ? activeId : null;
  selectedIdRef.current = activeId;

  // Auto-open conversation from ?partner= URL param (e.g. when clicking a message notification)
  useEffect(() => {
    if (!showsConversationList || groupPage) return;
    const params = new URLSearchParams(window.location.search);
    const partner = params.get("partner");
    if (partner && /^[a-f0-9]{24}$/i.test(partner)) { setActiveId(partner.toLowerCase()); setMobileView('chat'); }
  }, [showsConversationList, groupPage]);

  // When opening a conversation, invalidate notifications (server marks them read on fetch)
  useEffect(() => {
    imageRevision.current += 1;
    setLocalMsgs([]);
    setOlderMessages([]); setOlderHasMore(null); setLoadingOlder(false);
    setInput(readDraft(draftKey)); setAwayFromLatest(false); setSendError('');
    setImageFile(null); setImagePreview(null); setPhotoOnce(false); setCameraOpen(false); setSelectedGif(null); setSelectedRadio(null); setMediaPicker(null);
    setReply(null); setSelectedMessages([]); setDeleteTargets([]); setActionError(''); setDetachedHistory(false);
    // Tell server which conversation we're viewing so it skips notifications for active chats
    const ws = wsRef.current;
    if (!isGroup && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "chat:active", withUserId: activeId || null }));
    }
    if (activeId) {
      const timer = setTimeout(() => qc.invalidateQueries({ queryKey: ["/api/user/notifications"] }), 800);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [activeId, draftKey, isGroup, qc]);

  // ─── Queries ───────────────────────────────────────────────────────────────

  const { data: convsData, isLoading: convsLoading, isError: convsError } = useQuery<{ conversations: Conversation[] }>({
    queryKey: ["/api/messages/conversations", myId],
    queryFn: ({ signal }) => messageJson('/api/messages/conversations', signal),
    enabled: !!myId && showsConversationList,
    staleTime: 0,
    refetchInterval: wsOk ? 30_000 : 8_000,
    retry: 1,
  });

  const { data: contactsData, isLoading: contactsLoading, isError: contactsError, refetch: refetchContacts } = useQuery<{ contacts: UserInfo[] }>({
    queryKey: ["/api/messages/contacts", myId],
    queryFn: ({ signal }) => messageJson('/api/messages/contacts', signal),
    enabled: !!myId && showsConversationList,
    refetchInterval: 60_000,
    retry: 1,
  });

  const groups = useQuery({
    queryKey: groupInboxKey(myId),
    queryFn: ({ signal }) => chatGet<{ groups: WebChatGroup[] }>('/api/messages/groups', signal),
    enabled: !!myId && showsConversationList,
    staleTime: 15_000,
    refetchInterval: wsOk ? 30_000 : 12_000,
  });
  const inboxState = useQuery({
    queryKey: chatInboxStateKey(myId),
    queryFn: ({ signal }) => chatGet<{ states: ChatInboxState[] }>('/api/messages/inbox-state', signal),
    enabled: !!myId && showsConversationList,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
  const groupInfo = useQuery({
    queryKey: groupIdentityKey(myId, activeId),
    queryFn: ({ signal }) => chatGet<{ group: WebChatGroup }>(`/api/messages/groups/${activeId}`, signal),
    enabled: !!myId && isGroup && !!activeId && visible,
    staleTime: 30_000,
    refetchInterval: groupPanel === 'info' && !wsOk ? 15_000 : false,
  });
  const group = groupInfo.data?.group;
  useEffect(() => {
    setGroupPanel(null);
    setGroupStation(undefined);
    setFrequencyOpen(false);
    setDiscoveryMessageId(undefined);
  }, [activeId, visible]);
  const refreshGroupInfo = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: groupIdentityKey(myId, activeId) }),
      qc.invalidateQueries({ queryKey: groupInboxKey(myId) }),
    ]);
  };
  const canRead = !isGroup || group?.status === 'active' || group?.status === 'left';
  const invalidateGroup = (id: string) => {
    void qc.invalidateQueries({ queryKey: groupInboxKey(myId) });
    void qc.invalidateQueries({ queryKey: groupIdentityKey(myId, id) });
    void qc.invalidateQueries({ queryKey: ['/api/messages/groups', myId, id] });
    void qc.invalidateQueries({ queryKey: ['/api/messages/unread-count', myId] });
    void qc.invalidateQueries({ queryKey: ['/api/user/notifications'] });
  };
  const respondToGroup = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) => apiRequest('POST', `/api/messages/groups/${id}/respond`, {
      body: { accept }, headers: oauthBearerHeader(),
    }),
    onSuccess: (_response, { id, accept }) => {
      invalidateGroup(id);
      if (!accept && groupPage && mountedRef.current) navigate(groupPage.backHref);
    },
  });

  const { data: chatData, isLoading: chatLoading, isError: chatError } = useQuery<{
    listening?: {userId:string;messageId:string;expiresAt:number}[];
    messages: Message[];
    pinnedMessages?: Message[];
    partner: UserInfo | null;
    canSend?: boolean;
    requestState?: ChatRequestState;
    hasMore: boolean;
  }>({
    queryKey: [conversationPrefix, myId, activeId],
    queryFn: ({ signal }) => messageJson(conversationPath(activeId!), signal),
    enabled: !!myId && !!activeId && visible && canRead,
    staleTime: 0,
    refetchInterval: wsOk ? false : 5_000,
    retry: 1,
  });
  const requestState = !isGroup ? chatData?.requestState : undefined;
  const respond = useMutation({
    mutationFn: ({ partnerId, action }: { partnerId: string; actor: string; action: 'accept' | 'decline' }) =>
      apiRequest('POST', '/api/social/request/' + partnerId, { body: { action }, headers: oauthBearerHeader() }),
    retry: false,
    onError: (_error, { partnerId, actor }) => {
      if (mountedRef.current && myId === actor && !isGroup && selectedIdRef.current === partnerId) setActionError(consent.unavailable);
    },
    onSettled: async (_result, _error, { partnerId, actor }) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['/api/messages/conversation', actor, partnerId] }),
        qc.invalidateQueries({ queryKey: ['/api/messages/conversations', actor] }),
      ]);
    },
  });
  const deciding = respond.isPending && respond.variables?.partnerId === activeId && respond.variables?.actor === myId;
  const canCompose = isGroup ? group?.status === 'active' : !!chatData && chatData.canSend !== false
    && requestState !== 'outgoing' && requestState !== 'declined' && !deciding;
  const shareDiscoveredStation = async (station: DiscoveryStation) => {
    if (!activeId || !canCompose || busyRef.current || activeIdRef.current !== activeId) throw new Error('Conversation unavailable');
    busyRef.current = true;
    try {
      const response = await apiRequest('POST', isGroup ? conversationPath(activeId) : '/api/messages/send', {
        body: { ...(!isGroup && { toUserId: activeId }), messageType: 'station', content: makeRadioGiftRequest(station._id) },
        headers: oauthBearerHeader(),
      });
      const result = isGroup ? undefined : await response.json().catch(() => undefined) as { message?: Message } | undefined;
      if (mountedRef.current && activeIdRef.current === activeId) {
        if (isGroup) setGroupStation(station._id);
        else setDiscoveryMessageId(result?.message?._id);
        setDetachedHistory(false);
      }
      void qc.invalidateQueries({ queryKey: [conversationPrefix, myId, activeId] });
      void qc.invalidateQueries({ queryKey: isGroup ? groupInboxKey(myId) : ['/api/messages/conversations', myId] });
    } finally { busyRef.current = false; }
  };

  const convs = convsData?.conversations ?? [];
  const contacts = contactsData?.contacts ?? [];
  const dbMsgs = chatData?.messages ?? [];
  const partner = chatData?.partner ?? convs.find(c => c.partnerId === activeId)?.partner ?? null;
  useEffect(() => {
    if (!chatData) return;
    qc.invalidateQueries({ queryKey: isGroup ? groupInboxKey(myId) : ['/api/messages/conversations', myId] });
    qc.invalidateQueries({ queryKey: chatInboxStateKey(myId) });
    qc.invalidateQueries({ queryKey: ['/api/messages/unread-count'] });
    qc.invalidateQueries({ queryKey: ['/api/user/notifications'] });
  }, [chatData, isGroup, myId, qc]);

  // Merge DB + local WS messages (deduplicated, chronological)
  const messages = (() => {
    const unique = new Map<string, Message>();
    for (const message of detachedHistory ? olderMessages : [...olderMessages, ...localMsgs, ...dbMsgs]) {
      const belongs = isGroup ? message.groupId === activeId
        : (message.fromUserId === myId && message.toUserId === activeId) ||
          (message.toUserId === myId && message.fromUserId === activeId);
      if (belongs) unique.set(message._id, message);
    }
    return [...unique.values()].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a._id.localeCompare(b._id));
  })();

  // ─── WebSocket event handler (kept in a ref so the WS handler never goes stale) ─

  const onWsEvent = useCallback((ev: WsEvent) => {
    switch (ev.type) {
      case "chat:connected":
        if (ev.onlineUsers) setOnline(new Set(ev.onlineUsers));
        break;

      case 'chat:permissions':
      case 'chat:safety':
        if (ev.partnerId) {
          void qc.invalidateQueries({ queryKey: ['/api/messages/conversation', myId, ev.partnerId] });
          void qc.invalidateQueries({ queryKey: ['/api/messages/conversations', myId] });
        }
        break;

      case "chat:message": {
        if (!ev.message) break;
        const m = ev.message;
        const inActive = !isGroup && (
          (m.fromUserId === activeIdRef.current && m.toUserId === myId) ||
          (m.fromUserId === myId && m.toUserId === activeIdRef.current));

        if (inActive) {
          setLocalMsgs(prev => (prev.find(x => x._id === m._id) ? prev : [...prev, m]));
          if (m.fromUserId !== myId) {
            const ws = wsRef.current;
            if (ws?.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "chat:read", fromUserId: m.fromUserId, messageIds: [m._id] }));
            }
            qc.invalidateQueries({ queryKey: ["/api/messages/conversation", myId, activeIdRef.current] });
          }
        }

        qc.invalidateQueries({ queryKey: ["/api/messages/conversations"] });
        qc.invalidateQueries({ queryKey: ["/api/messages/unread-count"] });
        qc.invalidateQueries({ queryKey: ["/api/user/notifications"] });
        break;
      }

      case 'group:typing':
        if (isGroup && ev.groupId === activeIdRef.current && ev.fromUserId && ev.fromUserId !== myId) {
          const sender = ev.fromUserId;
          setTyping(previous => new Set([...previous, sender]));
          setTimeout(() => setTyping(previous => {
            const next = new Set(previous);
            next.delete(sender);
            return next;
          }), 3200);
        }
        break;

      case 'group:listening':
        if (isGroup && ev.groupId && ev.groupId === activeIdRef.current)
          void qc.invalidateQueries({ queryKey: groupIdentityKey(myId, ev.groupId) });
        break;

      case 'group:updated':
      case 'group:message-updated':
        void qc.invalidateQueries({ queryKey: groupInboxKey(myId) });
        void qc.invalidateQueries({ queryKey: chatInboxStateKey(myId) });
        void qc.invalidateQueries({ queryKey: ['/api/messages/unread-count', myId] });
        if (isGroup && ev.groupId && ev.groupId === activeIdRef.current) {
          if (ev.messageId && ev.scope) {
            const id = ev.messageId, scope = ev.scope, when = ev.deletedAt || new Date().toISOString();
            setOlderMessages(previous => applyMessageDeletion(previous, id, scope, when));
            setLocalMsgs(previous => applyMessageDeletion(previous, id, scope, when));
            setReply(previous => previous?._id === id ? null : previous);
            qc.setQueryData<{ messages: Message[]; pinnedMessages?: Message[] }>([conversationPrefix, myId, ev.groupId], previous => previous && {
              ...previous, messages: applyMessageDeletion(previous.messages, id, scope, when),
              pinnedMessages: previous.pinnedMessages?.filter(message => message._id !== id),
            });
          }
          void qc.invalidateQueries({ queryKey: [conversationPrefix, myId, ev.groupId] });
          void qc.invalidateQueries({ queryKey: groupIdentityKey(myId, ev.groupId) });
        }
        break;

      case 'chat:inbox-updated':
        if (ev.action === 'clear' || ev.action === 'delete') { setOlderMessages([]); setLocalMsgs([]); }
        void qc.invalidateQueries({ queryKey: chatInboxStateKey(myId) });
        void qc.invalidateQueries({ queryKey: groupInboxKey(myId) });
        void qc.invalidateQueries({ queryKey: ['/api/messages/conversations', myId] });
        void qc.invalidateQueries({ queryKey: [conversationPrefix, myId, activeIdRef.current] });
        break;

      case "notification:new_message":
        qc.invalidateQueries({ queryKey: ["/api/user/notifications"] });
        break;

      case "chat:deleted": {
        if(!ev.messageId||![ev.fromUserId,ev.toUserId].includes(myId))break;
        const other=ev.fromUserId===myId?ev.toUserId:ev.fromUserId;
        const id = ev.messageId, scope = ev.scope ?? 'everyone', when = ev.deletedAt || new Date().toISOString();
        const apply = (messages: Message[]) => applyMessageDeletion(messages, id, scope, when);
        if(!isGroup && activeIdRef.current===other){
          setLocalMsgs(apply);setOlderMessages(apply);
          setReply(previous => previous?._id === id ? null : previous);
        }
        qc.setQueryData<{ messages: Message[]; pinnedMessages?: Message[] }>(["/api/messages/conversation",myId,other], old => old && {
          ...old, messages: apply(old.messages), pinnedMessages: old.pinnedMessages?.filter(message => message._id !== id),
        });
        qc.invalidateQueries({queryKey:["/api/messages/conversations"]});qc.invalidateQueries({queryKey:["/api/messages/unread-count"]});qc.invalidateQueries({queryKey:["/api/user/notifications"]});
        break;
      }
      case 'chat:pinned':
        if (ev.message && [ev.message.fromUserId, ev.message.toUserId].includes(myId)) {
          const other = ev.message.fromUserId === myId ? ev.message.toUserId : ev.message.fromUserId;
          void qc.invalidateQueries({ queryKey: ['/api/messages/conversation', myId, other] });
        }
        break;
      case "chat:listening":
        if(ev.participants?.includes(myId)&&ev.participants.includes(activeIdRef.current||'')&&Array.isArray(ev.entries))qc.setQueryData(["/api/messages/conversation",myId,activeIdRef.current],(old:any)=>old?{...old,listening:ev.entries}:old);
        break;
      case "chat:typing":
        if (!ev.fromUserId) break;
        setTyping(prev => new Set([...prev, ev.fromUserId!]));
        setTimeout(() => setTyping(prev => { const n = new Set(prev); n.delete(ev.fromUserId!); return n; }), 3_200);
        break;

      case "chat:read":
        if (ev.byUserId) qc.invalidateQueries({ queryKey: ["/api/messages/conversation", myId, ev.byUserId] });
        break;

      case "chat:online_status":
        if (!ev.userId) break;
        setOnline(prev => {
          const n = new Set(prev);
          ev.online ? n.add(ev.userId!) : n.delete(ev.userId!);
          return n;
        });
        break;
    }
  }, [myId, qc, isGroup, conversationPrefix]);

  // Keep ref in sync with latest callback (avoids stale closures in WS handler)
  useEffect(() => { onWsEventRef.current = onWsEvent; }, [onWsEvent]);

  // ─── WebSocket ─────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!myId || !visible) return;
    let destroyed = false;
    let ws: WebSocket;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = async () => {
      try {
        if (destroyed) return;
        // credentials: "include" ensures session cookie is always sent (critical for auth)
        const res = await apiRequest('GET', '/api/messages/ws-ticket', { headers: oauthBearerHeader() });
        if (!res.ok || destroyed) return;
        const { ticket } = await res.json();
        if (destroyed || !ticket) return;

        const proto = window.location.protocol === "https:" ? "wss" : "ws";
        ws = new WebSocket(`${proto}://${window.location.host}/ws/chat?ticket=${ticket}`);
        wsRef.current = ws;

        ws.onopen = () => {
          if (destroyed) { ws.close(); return; }
          setWsOk(true);
          clearInterval(hbInterval.current);
          hbInterval.current = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "chat:ping" }));
          }, 25_000);
          // Tell server which conversation we're already viewing (in case WS reconnected)
          if (!isGroup && activeIdRef.current) {
            ws.send(JSON.stringify({ type: "chat:active", withUserId: activeIdRef.current }));
          }
        };

        ws.onclose = () => {
          if (destroyed) return;
          setWsOk(false);
          clearInterval(hbInterval.current);
          reconnectTimer = setTimeout(connect, 3_500);
        };

        ws.onerror = () => ws.close();

        // Always call the latest version of onWsEvent via the ref
        ws.onmessage = ({ data }) => {
          if (!destroyed) try { onWsEventRef.current(JSON.parse(data)); } catch {}
        };
      } catch { if (!destroyed) reconnectTimer = setTimeout(connect, 3_500); }
    };

    connect();
    return () => {
      destroyed = true;
      clearTimeout(reconnectTimer);
      clearInterval(hbInterval.current);
      wsRef.current?.close();
    };
  }, [myId, visible, isGroup]);

  const sendWs = useCallback((payload: object) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  }, []);

  // ─── Typing indicator send ─────────────────────────────────────────────────

  const emitTyping = () => {
    if (!activeId) return;
    if (isGroup) sendWs({ type: 'group:typing', groupId: activeId });
    else sendWs({ type: 'chat:typing', toUserId: activeId });
    clearTimeout(typingTimer.current);
  };

  // ─── Send mutation ─────────────────────────────────────────────────────────

  const sendMut = useMutation({
    mutationFn: ({ toUserId, content, messageType, imageUrl, replyToId }: { toUserId: string; content: string; messageType: 'text' | 'image' | 'emoji' | 'gif' | 'station'; imageUrl?: string; gif?: ChatGif; draft?: string; replyToId?: string }) =>
      apiRequest('POST', isGroup ? conversationPath(toUserId) : '/api/messages/send', {
        body: { ...(!isGroup && { toUserId }), content, messageType, imageUrl, replyToId }, headers: oauthBearerHeader(),
      }),
    retry: false,
    onSuccess: (_response, data) => {
      const sentDraft = data.draft ?? data.content;
      const sentKey = draftKeyFor(data.toUserId);
      if (readDraft(sentKey).trim() === sentDraft) writeDraft(sentKey, '');
      if (mountedRef.current && selectedIdRef.current === data.toUserId) {
        setInput(current => current.trim() === sentDraft ? '' : current);
        if (data.messageType === 'gif') setSelectedGif(current => current?.slug === data.gif?.slug ? null : current);
        if (data.messageType === 'image') cancelImage();
        if (data.messageType === 'station') setSelectedRadio(null);
        setReply(current => current?._id === data.replyToId ? null : current);
        setDetachedHistory(false);
      }
      if (data.gif) void recordGifShare(data.gif);
      qc.invalidateQueries({ queryKey: [conversationPrefix, myId, data.toUserId] });
      qc.invalidateQueries({ queryKey: isGroup ? groupInboxKey(myId) : ["/api/messages/conversations", myId] });
    },
    onError: (error, data) => {
      const restriction = socialError(error, language);
      if (restriction?.state && !isGroup) {
        const key = [conversationPrefix, myId, data.toUserId];
        qc.setQueryData(key, (old: typeof chatData) => old && { ...old, requestState: restriction.state, canSend: false });
        void qc.invalidateQueries({ queryKey: key });
      } else if (mountedRef.current && selectedIdRef.current === data.toUserId) {
        setSendError(restriction ? <>{restriction.text}
          {restriction.showPremium && <OfferLink className="ms-2 font-semibold text-[#FF75B5] underline" href={offerUrl(language)}>Premium</OfferLink>}
        </> : mediaCopy.sendFailed);
      }
    },
    onSettled: () => { busyRef.current = false; },
  });

  const actionPath = (id: string, operation: 'pin' | 'delete') =>
    isGroup ? `/api/messages/groups/${id}/${operation}` : `/api/messages/${operation}`;
  const pinMessage = useMutation({
    mutationFn: ({ id, message }: { id: string; message: Message }) =>
      apiRequest('POST', actionPath(id, 'pin'), {
        body: { messageId: message._id, pinned: !message.pinnedAt }, headers: oauthBearerHeader(),
      }),
    onSuccess: async (response, { id }) => {
      const { message }: { message?: Message } = await response.json();
      if (message && activeIdRef.current === id) {
        setOlderMessages(previous => previous.map(item => item._id === message._id ? { ...item, pinnedAt: message.pinnedAt } : item));
      }
      void qc.invalidateQueries({ queryKey: [conversationPrefix, myId, id] });
    },
    onError: () => { if (mountedRef.current) setActionError(workflow.chat_action_failed); },
  });
  const deleteMessages = useMutation({
    mutationFn: async ({ id, targets, scope }: { id: string; targets: Message[]; scope: 'self' | 'everyone' }) => {
      for (const message of targets) {
        await apiRequest('POST', actionPath(id, 'delete'), {
          body: { messageId: message._id, scope }, headers: oauthBearerHeader(),
        });
        const apply = (items: Message[]) => applyMessageDeletion(items, message._id, scope, new Date().toISOString());
        if (mountedRef.current && activeIdRef.current === id) {
          setLocalMsgs(apply); setOlderMessages(apply);
          setReply(current => current?._id === message._id ? null : current);
          setSelectedMessages(current => current.filter(item => item._id !== message._id));
          setDeleteTargets(current => current.filter(item => item._id !== message._id));
        }
        qc.setQueryData<{ messages: Message[]; pinnedMessages?: Message[] }>([conversationPrefix, myId, id], old => old && {
          ...old, messages: apply(old.messages), pinnedMessages: old.pinnedMessages?.filter(item => item._id !== message._id),
        });
      }
    },
    onError: () => { if (mountedRef.current) setActionError(workflow.chat_delete_failed); },
    onSettled: (_data, _error, { id }) => {
      void qc.invalidateQueries({ queryKey: [conversationPrefix, myId, id] });
      void qc.invalidateQueries({ queryKey: isGroup ? groupInboxKey(myId) : ['/api/messages/conversations', myId] });
    },
  });
  const chooseMessage = (message: Message) => setSelectedMessages(current => current.some(item => item._id === message._id)
    ? current.filter(item => item._id !== message._id) : [...current, message]);
  const showDeleteDialog = (targets: Message[]) => { setActionError(''); setDeleteTargets(targets); };
  const replyTo = (message: Message) => {
    setReply(message);
    setMediaPicker(null);
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  };
  const scrollToChatMessage = (id: string) => {
    const element = messagesRef.current;
    const target = Array.from(element?.querySelectorAll<HTMLElement>('[data-chat-message-id]') ?? [])
      .find(node => node.dataset.chatMessageId === id);
    if (!element || !target) return false;
    element.scrollTop += target.getBoundingClientRect().top - element.getBoundingClientRect().top - element.clientHeight / 3;
    target.focus({ preventScroll: true });
    return true;
  };
  const jumpToMessage = async (target: MessageReference) => {
    if (!activeId || target.deletedAt || scrollToChatMessage(target._id)) return;
    const id = activeId;
    try {
      const context = await chatGet<{ messages: Message[]; hasMore: boolean; targetFound?: boolean }>(
        `${conversationPath(id)}?aroundMessageId=${encodeURIComponent(target._id)}`,
      );
      if (!mountedRef.current || selectedIdRef.current !== id) return;
      if (!context.targetFound) { setActionError(workflow.chat_load_failed); return; }
      messageOpenRef.current = target._id;
      setOlderMessages(context.messages);
      setOlderHasMore(context.hasMore);
      setDetachedHistory(true);
    } catch {
      if (mountedRef.current && selectedIdRef.current === id) setActionError(workflow.chat_load_failed);
    }
  };

  // ─── Auto-scroll ───────────────────────────────────────────────────────────

  useLayoutEffect(() => {
    const element = messagesRef.current;
    if (!element) return;
    const last = messages[messages.length - 1];
    const previous = lastScrollRef.current;
    if (messageOpenRef.current && scrollToChatMessage(messageOpenRef.current)) {
      messageOpenRef.current = null;
      nearBottomRef.current = false;
      setAwayFromLatest(true);
    } else if (prependScrollRef.current) {
      element.scrollTop = prependScrollRef.current.top + element.scrollHeight - prependScrollRef.current.height;
      prependScrollRef.current = null;
    } else if (previous.partner !== activeId ||
      (previous.message !== (last?._id || '') && (nearBottomRef.current || last?.fromUserId === myId)) ||
      (partnerTyping && nearBottomRef.current)) {
      // Never scroll the document/header: only the conversation owns scrolling.
      element.scrollTop = element.scrollHeight;
      nearBottomRef.current = true;
      setAwayFromLatest(false);
    }
    lastScrollRef.current = { partner: activeId || '', message: last?._id || '' };
  }, [activeId, detachedHistory, messages.length, messages[messages.length - 1]?._id, typing.size, myId, mobileView]);

  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    const maxHeight = dock ? 96 : 112;
    const fit = () => {
      element.style.height = '24px';
      element.style.overflowY = 'hidden';
      if (!element.value) return;
      const contentHeight = element.scrollHeight;
      element.style.height = `${Math.min(contentHeight, maxHeight)}px`;
      if (contentHeight > maxHeight) element.style.overflowY = 'auto';
    };
    fit();
    if (!dock || typeof ResizeObserver === 'undefined') return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      fit();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [input, activeId, dock, canCompose, selectedMessages.length]);

  useLayoutEffect(() => {
    const element = messagesRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    scrollViewportRef.current = { width: element.clientWidth, height: element.clientHeight };
    const observer = new ResizeObserver(() => {
      // Opening the keyboard, growing the composer, or rotating the device
      // should keep the latest message visible unless reading older history.
      if (nearBottomRef.current) element.scrollTop = element.scrollHeight;
      scrollViewportRef.current = { width: element.clientWidth, height: element.clientHeight };
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [activeId, canRead]);

  // ─── Reset local msgs on conversation switch ───────────────────────────────

  useEffect(() => {
    setLocalMsgs([]);
  }, [activeId]);

  // ─── User search ───────────────────────────────────────────────────────────

  useEffect(() => {
    clearTimeout(searchTimer.current);
    const controller = new AbortController();
    if (!myId || !searchQ.trim() || searchQ.length < 2) { setSearchRes([]); setSearching(false); return; }
    setSearching(true);
    searchTimer.current = setTimeout(async () => {
      try {
        const d = await messageJson(`/api/messages/search-users?q=${encodeURIComponent(searchQ)}`, controller.signal);
        if (!controller.signal.aborted) setSearchRes(d.users ?? []);
      } catch { if (!controller.signal.aborted) setSearchRes([]); }
      if (!controller.signal.aborted) setSearching(false);
    }, 350);
    return () => { clearTimeout(searchTimer.current); controller.abort(); };
  }, [searchQ, myId]);

  // ─── Handlers ──────────────────────────────────────────────────────────────

  const doSend = () => {
    const t = input.trim();
    if (!t || !activeId || !canCompose || busyRef.current) return;
    busyRef.current = true; setSendError('');
    sendMut.mutate({ toUserId: activeId, content: t, messageType: 'text' as const, replyToId: reply?._id });
  };

  const handleImageSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) selectImage(file);
  };

  function selectImage(file: File) {
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) { setSendError(mediaCopy.format); return; }
    if (file.size > 5 * 1024 * 1024) { setSendError(mediaCopy.size); return; }
    setSendError(''); setSelectedGif(null); setSelectedRadio(null); setMediaPicker(null);
    setPhotoOnce(false); setImageFile(file); setImagePreview(null);
    const revision = ++imageRevision.current;
    const partnerId = selectedIdRef.current;
    const reader = new FileReader();
    reader.onload = () => {
      if (mountedRef.current && imageRevision.current === revision && selectedIdRef.current === partnerId && typeof reader.result === 'string') {
        setImagePreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  const cancelImage = () => {
    imageRevision.current += 1;
    setImageFile(null); setImagePreview(null); setPhotoOnce(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const doSendImage = async () => {
    if (!imageFile || !activeId || !canCompose || busyRef.current) return;
    const toUserId = activeId;
    const draft = input.trim();
    const uploadPath = photoOnce ? '/api/messages/upload-view-once' : '/api/messages/upload-image';
    busyRef.current = true; setSendError('');
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append('image', imageFile);
      if (photoOnce && draft) formData.append('caption', draft);
      const uploadRes = await fetch(resolveApiUrl(uploadPath), { method: 'POST', body: formData, credentials: 'include', headers: oauthBearerHeader() });
      if (!uploadRes.ok) throw new Error(uploadRes.status === 413 ? mediaCopy.size : uploadRes.status === 400 ? mediaCopy.format : mediaCopy.upload);
      const { imageUrl } = await uploadRes.json();
      const acceptedUrl = photoOnce ? /^view-once:[a-f0-9]{32}$/ : /^\/uploads\/chat\/[a-z0-9_-]+\.(?:jpe?g|png|gif|webp)$/i;
      if (typeof imageUrl !== 'string' || !acceptedUrl.test(imageUrl)) throw new Error(mediaCopy.upload);
      if (!mountedRef.current || selectedIdRef.current !== toUserId) { busyRef.current = false; setUploadingImage(false); return; }
      sendMut.mutate({ toUserId, content: photoOnce ? '📷 Photo' : draft || '📷 Photo', draft, messageType: 'image', imageUrl, replyToId: reply?._id });
    } catch (error) {
      busyRef.current = false;
      if (mountedRef.current && selectedIdRef.current === toUserId) setSendError(error instanceof Error && [mediaCopy.size, mediaCopy.format].includes(error.message) ? error.message : mediaCopy.upload);
    }
    setUploadingImage(false);
  };

  const closeMediaPicker = () => {
    setMediaPicker(null);
    const trigger = mediaPicker === 'radio' ? radioButtonRef : mediaPicker === 'emoji' ? emojiButtonRef : gifButtonRef;
    trigger.current?.focus({ preventScroll: true });
  };
  const insertEmoji = (emoji: string) => {
    const editor = inputRef.current;
    if (!editor) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const next = input.slice(0, start) + emoji + input.slice(end);
    if (next.length > (selectedRadio ? RADIO_CAPTION_LIMIT : 2000)) return;
    setInput(next);
    writeDraft(draftKey, next);
    emitTyping();
    setMediaPicker(null);
    requestAnimationFrame(() => {
      editor.focus({ preventScroll: true });
      editor.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };
  const selectGif = (gif: ChatGif) => {
    cancelImage();
    setSendError('');
    setSelectedRadio(null);
    setSelectedGif(gif);
    closeMediaPicker();
  };
  const selectRadio = (station: Station) => {
    if (busyRef.current) return;
    cancelImage();
    setSelectedGif(null);
    setSendError('');
    setSelectedRadio(station);
    closeMediaPicker();
  };
  const sendFromComposer = () => {
    if (selectedRadio) {
      if (!activeId || !canCompose || busyRef.current || radioCaptionTooLong) return;
      const draft = input.trim();
      busyRef.current = true;
      setSendError('');
      sendMut.mutate({
        toUserId: activeId,
        content: makeRadioGiftRequest(selectedRadio._id, draft),
        draft,
        messageType: 'station',
        replyToId: reply?._id,
      });
    } else if (selectedGif) {
      doSendGif();
    } else if (imagePreview) {
      void doSendImage();
    } else {
      doSend();
    }
  };
  const doSendGif = () => {
    if (!selectedGif || !activeId || !canCompose || busyRef.current) return;
    busyRef.current = true; setSendError('');
    sendMut.mutate({ toUserId: activeId, content: input.trim() || 'GIF', messageType: 'gif', imageUrl: gifReference(selectedGif.slug), gif: selectedGif, replyToId: reply?._id });
  };

  const openConv = (userId: string) => {
    setStartMode(null);
    if (groupPage) {
      navigate(`${groupPage.backHref}?partner=${encodeURIComponent(userId)}`);
      return;
    }
    activeIdRef.current = userId;
    setActiveId(userId);
    setSearchQ("");
    setSearchRes([]);
    setTab("chats");
    setMobileView('chat');
  };

  const openGroup = (id: string) => {
    setStartMode(null);
    navigate(`${pathname}?group=${encodeURIComponent(id)}`);
  };

  const loadOlder = async () => {
    if (!activeId || loadingOlder || !messages.length) return;
    const partnerId = activeId;
    setLoadingOlder(true); setSendError('');
    try {
      const page = await messageJson(`${conversationPath(partnerId)}?before=${messages[0]._id}`);
      if (mountedRef.current && activeIdRef.current === partnerId) {
        const scroller = messagesRef.current;
        if (scroller) prependScrollRef.current = { height: scroller.scrollHeight, top: scroller.scrollTop };
        setOlderMessages(previous => [...page.messages, ...previous]); setOlderHasMore(page.hasMore);
      }
    } catch { if (activeIdRef.current === partnerId) setSendError(t('messages_load_failed', 'Messages could not be loaded. Please try again.')); }
    finally { if (activeIdRef.current === partnerId) setLoadingOlder(false); }
  };

  const partnerOnline = partner ? online.has(partner._id) : false;
  const partnerTyping = isGroup ? typing.size > 0 : Boolean(activeId && typing.has(activeId));

  const inboxStates = new Map((inboxState.data?.states ?? []).map(state => [`${state.kind}:${state.targetId}`, state]));
  const groupConversations: Conversation[] = (groups.data?.groups ?? []).map(item => ({
    partnerId: item._id,
    partner: { _id: item._id, username: item.name, avatar: item.avatar },
    lastMessage: item.status === 'invited' ? workflow.group_invited : item.status === 'left' ? workflow.group_left
      : item.lastSender ? `${item.lastSenderId === myId ? workflow.chat_you : item.lastSender}: ${parseRadioGift(item.lastMessage ?? '')?.name ?? item.lastMessage ?? ''}` : item.lastMessage ?? '',
    lastMessageDeleted: item.lastMessageDeleted,
    lastMessageAt: item.lastMessageAt ?? '',
    unreadCount: item.unreadCount ?? 0,
    group: item,
  }));
  const enrichedConvs = [...convs.map(c => ({ ...c, online: c.partner ? online.has(c.partner._id) : false })), ...groupConversations]
    .map(row => {
      const state = inboxStates.get(`${row.group ? 'group' : 'direct'}:${row.partnerId}`);
      return { ...row, unreadCount: Math.max(row.unreadCount, state?.markedUnread ? 1 : 0), state };
    })
    .filter(row => !row.state?.deleted)
    .sort((a, b) => (Date.parse(b.lastMessageAt) || 0) - (Date.parse(a.lastMessageAt) || 0));
  const threadSearch = searchQ.trim().toLocaleLowerCase(language);
  const visibleConvs = enrichedConvs.filter(row => Boolean(row.state?.archived) === showArchived
    && (!threadSearch || [row.partner?.fullName, row.partner?.username].some(name => name?.toLocaleLowerCase(language).includes(threadSearch))));
  const hasArchived = enrichedConvs.some(row => row.state?.archived);
  const enrichedContacts = contacts.map(c => ({ ...c, online: online.has(c._id) }));
  const existingPartnerIds = new Set(convs.map(item => item.partnerId));
  const directContacts = contacts.filter(person => person.iFollow !== false || existingPartnerIds.has(person._id));
  const activeName = isGroup ? group?.name || dock?.target.name || groupConversations.find(row => row.partnerId === activeId)?.partner?.username || ''
    : partner?.fullName || partner?.username || dock?.target.name || '';
  const pinnedMessage = chatData?.pinnedMessages?.find(item => !item.deletedAt);
  const allowDeleteEveryone = deleteTargets.length > 0 && deleteTargets.every(item =>
    item.fromUserId === myId && !item.deletedAt && Date.now() - Date.parse(item.createdAt) < 48 * 60 * 60_000);

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      <div
        ref={chatViewportRef}
        data-testid="chat-shell"
        dir={language === 'ar' || language === 'he' ? 'rtl' : 'ltr'}
        className="chat-shell flex h-full min-h-0 w-full min-w-0 overflow-hidden"
      >
        {/* ── Left: conversation list ──
            Mobile: full-width, hidden when chat is open
            Desktop (md+): Figma’s 289px conversation column  */}
        {showsConversationList && <div
          data-testid="chat-conversations"
          className={`chat-sidebar min-h-0 min-w-0 flex-col flex-shrink-0 ${mobileView === 'list' ? 'flex' : 'hidden'} md:flex w-full md:w-[289px]`}
        >
          <div className="chat-list-header flex-shrink-0">
            <h1 className="mb-4 text-white font-bold text-2xl md:sr-only">{chatLabel('messages_title', copy.title)}</h1>
            <div className="flex items-center gap-1">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden="true" className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A0A0A0]" />
              <input
                value={searchQ}
                onChange={e => setSearchQ(e.target.value)}
                aria-label={chatLabel('messages_search', copy.search)}
                placeholder={chatLabel('messages_search', copy.search)}
                className="chat-person-search w-full min-w-0 ps-10 pe-3 text-base md:text-sm text-white outline-none"
              />
            </div>
              <button type="button" className="chat-start-trigger" title={workflow.chat_new_conversation}
                aria-label={workflow.chat_new_conversation} onClick={event => { startTrigger.current = event.currentTarget; setStartMode('direct'); }}>
                <SquarePen size={19} aria-hidden="true" />
              </button>
              <button type="button" className="chat-start-trigger" title={workflow.group_new}
                aria-label={workflow.group_new} onClick={event => { startTrigger.current = event.currentTarget; setStartMode('group'); }}>
                <UsersRound size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="chat-list-tabs flex items-center gap-5">
              {(["chats", "contacts"] as const).map(tabName => (
                <button
                  key={tabName}
                  type="button"
                  aria-pressed={tab === tabName}
                  onClick={() => setTab(tabName)}
                  className="chat-list-tab text-sm font-medium"
                >
                  {chatLabel(`messages_${tabName}`, copy[tabName])}
                </button>
              ))}
              <span className="ms-auto flex items-center" role="status"
                aria-label={wsOk ? chatLabel('messages_live', copy.live) : chatLabel('messages_connecting', copy.connecting)}
                title={wsOk ? chatLabel('messages_live', copy.live) : chatLabel('messages_connecting', copy.connecting)}>
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${wsOk ? 'bg-green-400' : 'bg-amber-400/70'}`} />
              </span>
            </div>
          </div>

          {/* Search results */}
          {searchRes.length > 0 && (
            <div className="border-b shrink-0 max-h-[35%] overflow-y-auto overscroll-contain" style={{ borderColor: "#222" }}>
              <div className="px-4 py-1.5 text-[9px] text-gray-500 uppercase tracking-widest">
                {chatLabel('messages_contacts', copy.contacts)}
              </div>
              {searchRes.map(u => (
                <button type="button"
                  key={u._id}
                  onClick={() => openConv(u._id)}
                  className="chat-person flex w-full text-start items-center gap-3"
                >
                  <Avatar user={{ ...u, online: online.has(u._id) }} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="text-white text-base font-bold truncate">{u.fullName || u.username}</div>
                    {u.fullName && <div className="text-gray-500 text-[10px]">@{u.username}</div>}
                  </div>
                  {online.has(u._id) && <Circle size={7} className="text-green-400 fill-green-400 flex-shrink-0" />}
                </button>
              ))}
            </div>
          )}

          {/* List */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {tab === "chats" && (
              <>
                {(hasArchived || showArchived) && <button type="button" className="w-full px-4 py-2 text-start text-sm text-[#c5c5c5] hover:bg-[#292929]"
                  aria-pressed={showArchived} onClick={() => setShowArchived(value => !value)}>{showArchived ? copy.chats : workflow.inbox_archived}</button>}
                {(convsLoading || groups.isLoading) && !visibleConvs.length && (
                  <div className="flex flex-col gap-2 p-3">
                    {[1, 2, 3].map(i => (
                      <div key={i} className="flex items-center gap-3 animate-pulse">
                        <div className="w-10 h-10 rounded-full bg-gray-800 flex-shrink-0" />
                        <div className="flex-1"><div className="h-2.5 bg-gray-800 rounded w-20 mb-2" /><div className="h-2 bg-gray-800 rounded w-32" /></div>
                      </div>
                    ))}
                  </div>
                )}
                {(convsError || groups.isError) && <p role="alert" className="px-4 py-2 text-sm">{workflow.chat_load_failed}</p>}
                {!convsLoading && !groups.isLoading && !convsError && !groups.isError && visibleConvs.length === 0 && !searchRes.length && (
                  <div className="flex flex-col items-center justify-center h-32 text-center px-4">
                    <MessageCircle size={22} className="text-gray-700 mb-2" />
                    <p className="text-[#DADAE0] text-sm font-medium">{chatLabel('messages_empty', copy.empty)}</p>
                    <p className="text-[#9696A3] text-sm mt-2 max-w-60">{chatLabel('messages_start', copy.start)}</p>
                  </div>
                )}
                {visibleConvs.map(c => (
                  <ConvItem key={`${c.group ? 'group' : 'direct'}:${c.partnerId}`} conv={c}
                    active={activeId === c.partnerId && isGroup === Boolean(c.group)}
                    onClick={() => c.group ? openGroup(c.partnerId) : openConv(c.partnerId)} language={language} />
                ))}
              </>
            )}

            {tab === "contacts" && (
              <>
                {contactsLoading ? <p role="status">{t('loading', 'Loading…')}</p> : contactsError ? <p role="alert">{t('messages_load_failed', 'Messages could not be loaded. Please try again.')}</p> : enrichedContacts.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-32 text-center px-4">
                    <Users size={22} className="text-gray-700 mb-2" />
                    <p className="text-[#9696A3] text-sm">{chatLabel('messages_no_contacts', copy.noContacts)}</p>
                  </div>
                ) : (
                  <div className="py-1">
                    {enrichedContacts.map(c => (
                      <button type="button"
                        key={c._id}
                        onClick={() => openConv(c._id)}
                        className="chat-person flex w-full text-start items-center gap-3"
                      >
                        <Avatar user={c} size={44} />
                        <div className="flex-1 min-w-0">
                          <div className="text-white text-sm font-semibold truncate">{c.fullName || c.username}</div>
                          <div className="text-gray-600 text-[10px]">@{c.username}</div>
                        </div>
                        {c.online && <Circle size={7} className="text-green-400 fill-green-400 flex-shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>}

        {/* ── Right: chat panel ──
            Mobile: full-width, hidden when list is showing
            Desktop (md+): flex-1, always visible  */}
        <div
          data-testid="chat-conversation"
          className={`chat-panel min-h-0 flex-col min-w-0 ${mobileView === 'chat' ? 'flex' : 'hidden'} md:flex flex-1`}
        >
          {activeId ? (
            <>
              {/* Chat header */}
              {!dock && <div
                className="chat-partner-header flex items-center gap-3 flex-shrink-0"
              >
                {groupPage ? <Link href={groupPage.backHref} className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-[#2D2D2D]"
                  aria-label={chatLabel('messages_back', copy.back)}>
                  <ArrowLeft size={20} className="text-white rtl:rotate-180" />
                </Link> : <button
                  onClick={() => {
                    setMobileView('list'); setMediaPicker(null); inputRef.current?.blur();
                    // The hidden mobile conversation must no longer mark incoming messages read.
                    activeIdRef.current = null; setActiveId(null);
                  }}
                  className="md:hidden flex items-center justify-center w-11 h-11 rounded-full flex-shrink-0 hover:bg-[#2D2D2D] transition-colors"
                  aria-label={chatLabel('messages_back', copy.back)}
                >
                  <ArrowLeft size={20} className="text-white rtl:rotate-180" />
                </button>}
                {isGroup && group?.status === 'active' && !selectedMessages.length ? <>
                  <button type="button" ref={groupNameTrigger} className="chat-group-header-identity" aria-haspopup="dialog"
                    onClick={() => setGroupPanel('info')}>
                    <Avatar user={{ _id: activeId, username: activeName, avatar: group.avatar }} size={38} />
                    <span className="min-w-0 text-start">
                      <span className="block truncate text-base font-semibold text-white" dir="auto">{activeName}</span>
                      <span className="block truncate text-xs text-[#a2a3ac]">
                        {partnerTyping ? chatLabel('messages_typing', copy.typing)
                          : group.members?.filter(member => member.status === 'active').map(member =>
                            member.user._id === myId ? workflow.chat_you : member.user.fullName || member.user.username).filter(Boolean).join(', ')}
                      </span>
                    </span>
                  </button>
                </> : <>
                <Avatar user={isGroup ? { _id: activeId, username: activeName, avatar: group?.avatar }
                  : partner ? { ...partner, online: partnerOnline } : null} size={38} />
                <div className="flex-1 min-w-0">
                  <div className="text-white font-semibold text-base truncate">{activeName}</div>
                  {(!isGroup || partnerTyping) && <div
                    className="text-xs transition-colors"
                    style={{ color: partnerTyping ? "#FF4199" : partnerOnline ? "#22c55e" : "#6b7280" }}
                  >
                    {partnerTyping ? chatLabel('messages_typing', copy.typing) : partnerOnline ? chatLabel('messages_online', copy.online) : chatLabel('messages_offline', copy.offline)}
                  </div>}
                </div>
                </>}
                {(isGroup ? group?.status === 'active' : chatData) && !selectedMessages.length &&
                  <button type="button" ref={frequencyTrigger} className="group-frequency-trigger" aria-haspopup="dialog"
                    disabled={!canCompose || sendMut.isPending || uploadingImage}
                    aria-label={isGroup ? workflow.group_discovery_open : workflow.chat_discovery_open}
                    title={workflow.group_discovery_title}
                    onClick={() => {
                      inputRef.current?.blur();
                      setMediaPicker(null);
                      setFrequencyOpen(true);
                    }}>
                    <span className="group-frequency-trigger-orb"><span className="group-frequency-mark" aria-hidden="true" /></span>
                  </button>}
              </div>}

              {group?.status === 'invited' && (
                <section className="m-auto w-full max-w-sm space-y-4 p-5 text-center" aria-label={workflow.group_invited}>
                  <p className="text-base font-bold">{workflow.group_invited}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button className="chat-workflow-secondary" type="button" disabled={respondToGroup.isPending}
                      onClick={() => respondToGroup.mutate({ id: group._id, accept: false })}>{workflow.group_decline}</button>
                    <button className="chat-workflow-primary" type="button" disabled={respondToGroup.isPending}
                      onClick={() => respondToGroup.mutate({ id: group._id, accept: true })}>{workflow.group_join}</button>
                  </div>
                  {respondToGroup.isError && <p role="alert" className="text-sm text-[#ff91b8]">{workflow.group_failed}</p>}
                </section>
              )}
              {isGroup && groupInfo.isError && <p role="alert" className="m-auto p-5 text-sm">{workflow.group_failed}</p>}
              {isGroup && groupInfo.isLoading && <p role="status" className="m-auto p-5 text-sm">{workflow.loading}</p>}
              {canRead && pinnedMessage && <div className="chat-pinned-strip">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-start"
                  onClick={() => void jumpToMessage(pinnedMessage)}>
                  <Pin size={16} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold">{workflow.chat_pinned}</span>
                    <span className="block truncate text-xs text-[#b3b3ba]">{messageSnippet(pinnedMessage, workflow.chat_deleted)}</span>
                  </span>
                </button>
                {canCompose && <button type="button" className="chat-start-trigger" aria-label={workflow.chat_unpin}
                  disabled={pinMessage.isPending} onClick={() => pinMessage.mutate({ id: activeId, message: { ...pinnedMessage, pinnedAt: pinnedMessage.pinnedAt ?? pinnedMessage.createdAt } })}>
                  <X size={16} aria-hidden="true" />
                </button>}
              </div>}
              {/* Messages area */}
              {canRead && (
              <div className="chat-history-frame relative flex min-h-0 flex-1 flex-col">
              <div
                ref={messagesRef}
                data-testid="chat-message-scroll"
                role="log"
                tabIndex={0}
                aria-label={chatLabel('messages_title', copy.title)}
                aria-relevant="additions"
                onScroll={event => {
                  const node = event.currentTarget;
                  const previous = scrollViewportRef.current;
                  // Browsers may dispatch a scroll event for a resized/clamped
                  // viewport before ResizeObserver. It is not a user scroll;
                  // preserve the pre-resize anchor until the observer settles it.
                  if (typeof ResizeObserver !== 'undefined' &&
                    (previous.height !== node.clientHeight || previous.width !== node.clientWidth)) return;
                  nearBottomRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 100;
                  setAwayFromLatest(!nearBottomRef.current);
                }}
                className="chat-history flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
              >
                <div className="chat-history-content">
                  {(olderHasMore ?? chatData?.hasMore) && <button className="block mx-auto mb-4 rounded-full border border-white/10 px-4 py-2.5 text-xs text-[#B5B5C0] hover:bg-white/5 disabled:opacity-50" onClick={loadOlder} disabled={loadingOlder}>{t('messages_load_older', 'Load earlier messages')}</button>}
                  {chatError ? <p role="alert">{t('messages_load_failed', 'Messages could not be loaded. Please try again.')}</p> : chatLoading ? (
                    <div className="flex flex-col gap-3">
                      {[80, 140, 60, 110].map((w, i) => (
                        <div key={i} className={`flex ${i % 2 ? "justify-end" : "justify-start"}`}>
                          <div className="animate-pulse rounded-2xl h-10" style={{ background: "#2A2A2A", width: w }} />
                        </div>
                      ))}
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="my-auto flex flex-col items-center justify-center gap-3 py-6">
                      <MessageCircle size={32} style={{ color: "#FF4199" }} />
                      <p className="text-[#A7A7B2] text-sm text-center">{isGroup ? (tr ? 'Henüz mesaj yok.' : 'No messages yet.') : chatLabel('messages_greeting', copy.greeting).replace('{name}', activeName)}</p>
                    </div>
                  ) : (
                    messages.map((m, i) => (
                      <Fragment key={m._id}>
                      {(i === 0 || new Date(m.createdAt).toDateString() !== new Date(messages[i - 1].createdAt).toDateString()) && <div className="flex justify-center py-4"><time dateTime={m.createdAt} className="px-3 py-1 text-[11px] text-[#8C8C8C]">{new Date(m.createdAt).toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' })}</time></div>}
                      <div tabIndex={-1} data-chat-message-id={m._id} className={`chat-message-with-actions ${m.fromUserId === myId ? 'chat-message-with-actions--own' : ''}`}>
                      {isGroup && m.fromUserId !== myId && m.sender && <p className="mb-1 text-xs text-[#a2a2a2]">{m.sender.fullName || m.sender.username}</p>}
                      {m.replyTo && !m.deletedAt && <button type="button" className="chat-message-quote"
                        disabled={!!m.replyTo.deletedAt} onClick={() => m.replyTo && void jumpToMessage(m.replyTo)}>
                        <span className="block font-bold">{workflow.chat_reply}</span>
                        <span className="block truncate">{messageSnippet(m.replyTo, workflow.chat_deleted)}</span>
                      </button>}
                      {visible && <Bubble
                        msg={m}
                        isOwn={m.fromUserId === myId}
                        isLast={i === messages.length - 1}
                        language={language}
                        sharedWhileListening={discoveryMessageId === m._id}
                        onGroupListen={group?.status === 'active' ? setGroupStation : undefined}
                        peerExpiresAt={Math.max(0,...(chatData?.listening||[]).filter(entry=>entry.userId!==myId&&entry.messageId===m._id).map(entry=>entry.expiresAt))}
                      />}
                      {canCompose && (selectedMessages.length ? <button type="button" className="chat-message-action"
                        aria-label={workflow.chat_select_message} aria-pressed={selectedMessages.some(item => item._id === m._id)}
                        onClick={() => chooseMessage(m)}><CheckCheck size={16} aria-hidden="true" /></button> :
                        <DropdownMenu modal={false}>
                          <DropdownMenuTrigger asChild>
                            <button type="button" className="chat-message-action" aria-label={workflow.chat_message_actions}>
                              <MoreHorizontal size={17} aria-hidden="true" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent className="min-w-40 border-[#3b3b3b] bg-[#222] text-white">
                            {!m.deletedAt && <>
                              <DropdownMenuItem onSelect={() => replyTo(m)}>{workflow.chat_reply}</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => {
                                if (navigator.clipboard) {
                                  void navigator.clipboard.writeText(messageSnippet(m, workflow.chat_deleted))
                                    .catch(() => setActionError(workflow.chat_copy_failed));
                                } else setActionError(workflow.chat_copy_failed);
                              }}>{workflow.chat_copy}</DropdownMenuItem>
                              <DropdownMenuItem disabled={pinMessage.isPending} onSelect={() => pinMessage.mutate({ id: activeId, message: m })}>
                                {m.pinnedAt ? workflow.chat_unpin : workflow.chat_pin}
                              </DropdownMenuItem>
                            </>}
                            <DropdownMenuItem onSelect={() => chooseMessage(m)}>{workflow.chat_select_message}</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => showDeleteDialog([m])}>{workflow.chat_delete}</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>)}
                      </div>
                      </Fragment>
                    ))
                  )}
                  {partnerTyping && <TypingIndicator />}
                </div>
              </div>
              {(awayFromLatest || detachedHistory) && <button type="button"
                className="absolute bottom-3 end-5 flex size-10 items-center justify-center rounded-full border border-white/15 bg-[#202226] text-white shadow-md hover:bg-[#303238]"
                aria-label={t('messages_latest', tr ? 'Son mesaja dön' : 'Go to latest message')}
                onClick={() => {
                  if (detachedHistory) {
                    setDetachedHistory(false); setOlderMessages([]); setOlderHasMore(null);
                    lastScrollRef.current = { partner: '', message: '' };
                  }
                  const node = messagesRef.current;
                  if (node) { node.scrollTop = node.scrollHeight; node.focus({ preventScroll: true }); }
                  nearBottomRef.current = true;
                  setAwayFromLatest(false);
                }}>
                <ArrowDown size={18} aria-hidden="true" />
              </button>}
              </div>
              )}

              {group?.status === 'left' && <p className="border-t border-white/10 p-4 text-center text-sm text-[#b3b3ba]">{workflow.inbox_left_hint}</p>}
              {requestState === 'incoming' && chatData?.canSend !== false && myId && activeId && <div className="flex flex-wrap items-center justify-center gap-x-3 border-t border-white/10 px-3 py-2 text-sm text-white">
                <span>{consent.incoming}</span>
                {(['decline','accept'] as const).map(action => <button key={action} type="button"
                  className={`min-h-11 px-2 font-semibold disabled:opacity-50 ${action === 'accept' ? 'text-[#FF75B5]' : 'text-white/80'}`}
                  disabled={respond.isPending || sendMut.isPending || uploadingImage}
                  onClick={() => { setActionError(''); setSendError(''); respond.mutate({ partnerId: activeId, actor: myId, action }); }}>
                  {consent[action]}
                </button>)}
              </div>}
              {!isGroup && chatData && !canCompose && !deciding &&
                <p role="status" className="border-t border-white/10 p-4 text-center text-sm text-[#b3b3ba]">
                  {requestState === 'outgoing' || requestState === 'declined' ? consent[requestState] : workflow.chat_follow_required}
                </p>}

              {actionError && !deleteTargets.length && <p role="alert" className="px-3 text-sm text-[#ff91b8]">{actionError}</p>}
              {selectedMessages.length > 0 && <div className="chat-pinned-strip">
                <button type="button" className="chat-start-trigger" aria-label={workflow.cancel} onClick={() => setSelectedMessages([])}><X size={18} /></button>
                <span className="flex-1 text-sm">{workflow.chat_selected_count.replace('{{count}}', String(selectedMessages.length))}</span>
                <button type="button" className="chat-start-trigger" aria-label={workflow.chat_delete} onClick={() => showDeleteDialog(selectedMessages)}><Trash2 size={18} /></button>
              </div>}
              {canCompose && selectedMessages.length === 0 && <>
              {reply && <div className="chat-pinned-strip">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-bold">{workflow.chat_reply}</p>
                  <p className="truncate text-[#b3b3ba]">{messageSnippet(reply, workflow.chat_deleted)}</p>
                </div>
                <button className="chat-start-trigger" type="button" aria-label={workflow.chat_reply_cancel} onClick={() => setReply(null)}><X size={17} /></button>
              </div>}
              {/* Image preview */}
              {imagePreview && (
                <div className="chat-photo-preview">
                  <img src={imagePreview} alt={tr ? 'Fotoğraf önizlemesi' : 'Photo preview'} />
                  <div className="chat-photo-preview__actions">
                    <button type="button" onClick={cancelImage} disabled={uploadingImage || sendMut.isPending}
                      aria-label={chatLabel('messages_remove_image', copy.removeImage)}>
                      <X size={21} aria-hidden="true" />
                    </button>
                    {imageFile?.type !== 'image/gif' && <label className="chat-photo-preview__once" title={tr ? 'Tek görüntüleme' : 'View once'}>
                      <input type="checkbox" checked={photoOnce} disabled={uploadingImage || sendMut.isPending}
                        aria-label={tr ? 'Tek görüntüleme' : 'View once'}
                        onChange={event => setPhotoOnce(event.target.checked)} />
                      <span aria-hidden="true">1</span>
                    </label>}
                  </div>
                </div>
              )}

              {selectedGif && <div className="chat-gif-preview">
                <GifPicture gif={selectedGif} className="h-20 max-w-40 object-contain rounded-lg" />
                <div className="min-w-0 flex-1"><span className="text-xs text-[#aaa]">{mediaCopy.preview}</span><p className="truncate text-sm">{selectedGif.title}</p><span className="text-[10px] text-[#aaa]">Powered by KLIPY</span></div>
                <button type="button" aria-label={mediaCopy.remove} onClick={() => setSelectedGif(null)} disabled={sendMut.isPending}><X size={18} /></button>
              </div>}
              {selectedRadio && <div className="chat-radio-draft" data-testid="chat-radio-draft">
                <StationLogo station={selectedRadio} size="sm" className="chat-radio-picker-logo" />
                <div className="min-w-0 flex-1">
                  <p className="chat-radio-draft-label">{workflow.chat_radio_together}</p>
                  <p className="truncate text-sm font-medium">{selectedRadio.name}</p>
                </div>
                <button className="chat-radio-picker-action" type="button" aria-label={`${workflow.chat_radio_remove} · ${selectedRadio.name}`} disabled={sendMut.isPending}
                  onClick={() => { setSelectedRadio(null); setSendError(''); radioButtonRef.current?.focus({ preventScroll: true }); }}>
                  <X size={20} aria-hidden="true" />
                </button>
              </div>}
              {visible && mediaPicker === 'radio' && (
                <Suspense fallback={<p role="status" className="chat-radio-picker-status">{workflow.loading}</p>}>
                  <ChatStationPicker key={activeId} id={radioPickerId} owner={myId} language={language} onSelect={selectRadio} onClose={closeMediaPicker} />
                </Suspense>
              )}
              {visible && mediaPicker && mediaPicker !== 'radio' && <ChatMediaPicker key={`${activeId}:${mediaPicker}`} language={language} disabled={sendMut.isPending || uploadingImage}
                onEmoji={mediaPicker === 'emoji' ? insertEmoji : undefined} onGif={selectGif} onClose={closeMediaPicker} />}
              {visible && cameraOpen && <ChatPhotoCapture language={language}
                onClose={() => { setCameraOpen(false); cameraButton.current?.focus({ preventScroll: true }); }}
                onCapture={file => { setCameraOpen(false); selectImage(file); inputRef.current?.focus({ preventScroll: true }); }} />}

              {(sendError || radioCaptionTooLong) &&
                <p role="alert" id={radioCaptionTooLong ? `${radioPickerId}-caption` : undefined} className="px-3 text-sm text-red-400">
                  {radioCaptionTooLong ? workflow.chat_radio_caption_limit : sendError}
                </p>}
              {/* Input */}
              <div
                data-testid="chat-composer"
                className="chat-composer flex-shrink-0 min-w-0 flex items-end"
              >
                <input type="file" ref={fileInputRef} accept="image/jpeg,image/png,image/gif,image/webp" onChange={handleImageSelect} className="hidden" />
                {dock ? <button type="button" ref={emojiButtonRef}
                  onClick={() => setMediaPicker(previous => previous === 'emoji' ? null : 'emoji')}
                  className="chat-gif-trigger flex-shrink-0 flex items-center justify-center"
                  aria-label={t('messages_emoji', tr ? 'Emoji ekle' : 'Add emoji')} aria-expanded={mediaPicker === 'emoji'}>
                  <Smile size={22} strokeWidth={1.75} aria-hidden="true" />
                </button> : <button type="button" ref={gifButtonRef}
                  onClick={() => setMediaPicker(previous => previous === 'gif' ? null : 'gif')}
                  className="chat-gif-trigger flex-shrink-0 flex items-center justify-center" aria-label="GIF" aria-expanded={mediaPicker === 'gif'}>
                  <span aria-hidden="true">GIF</span>
                </button>}
                <div className="chat-input-wrap flex-1 min-w-0 flex items-end">
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={e => { setInput(e.target.value); writeDraft(draftKey, e.target.value); emitTyping(); }}
                    onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendFromComposer(); } }}
                    placeholder={tr ? 'Mesaj yaz…' : 'Write a message…'}
                    aria-label={chatLabel('messages_message', copy.message).replace('{name}', activeName || '…')}
                    aria-invalid={radioCaptionTooLong || undefined}
                    aria-describedby={radioCaptionTooLong ? `${radioPickerId}-caption` : undefined}
                    maxLength={selectedRadio ? RADIO_CAPTION_LIMIT : 2000}
                    rows={1}
                    dir="auto"
                    style={{ border: 0, padding: '0 12px', appearance: 'none', boxShadow: 'none', minHeight: 24 }}
                    className="block flex-1 min-w-0 w-full resize-none px-3 bg-transparent text-white text-base leading-6 placeholder:text-[#9696A3] outline-none max-h-28 overflow-y-auto"
                  />
                  {dock && <button type="button" ref={gifButtonRef}
                    onClick={() => setMediaPicker(previous => previous === 'gif' ? null : 'gif')}
                    className="chat-gif-trigger chat-dock-gif flex-shrink-0 flex items-center justify-center"
                    aria-label="GIF" aria-expanded={mediaPicker === 'gif'}>
                    <span aria-hidden="true">GIF</span>
                  </button>}
                  <button type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingImage || sendMut.isPending}
                    className="chat-attachment flex-shrink-0 flex items-center justify-center disabled:opacity-50"
                    title={chatLabel('messages_image', copy.image)}
                    aria-label={chatLabel('messages_image', copy.image)}
                  >
                    <ImagePlus size={18} aria-hidden="true" />
                  </button>
                  {!dock && <button type="button" ref={cameraButton} onClick={() => { setMediaPicker(null); setCameraOpen(true); }}
                    className="chat-attachment flex shrink-0 items-center justify-center disabled:opacity-50"
                    disabled={uploadingImage || sendMut.isPending}
                    aria-haspopup="dialog" aria-label={tr ? 'Fotoğraf çek' : 'Take a photo'}>
                    <Camera size={18} aria-hidden="true" />
                  </button>}
                  <button type="button" ref={radioButtonRef}
                    onClick={() => {
                      if (busyRef.current) return;
                      inputRef.current?.blur();
                      setMediaPicker(previous => previous === 'radio' ? null : 'radio');
                    }}
                    className="chat-attachment chat-radio-trigger flex shrink-0 items-center justify-center disabled:opacity-50"
                    title={workflow.chat_radio_choose} aria-label={workflow.chat_radio_choose}
                    aria-expanded={mediaPicker === 'radio'}
                    aria-controls={mediaPicker === 'radio' ? radioPickerId : undefined}
                    data-selected={Boolean(selectedRadio)} disabled={uploadingImage || sendMut.isPending}>
                    <span className="group-frequency-mark" aria-hidden="true" />
                  </button>
                  {!selectedRadio && input.length > 1800 && (
                    <span className="pr-2 text-[10px]" style={{ color: input.length > 1950 ? "#ef4444" : "#6b7280" }}>
                      {2000 - input.length}
                    </span>
                  )}
                </div>
                <button
                  onClick={sendFromComposer}
                  aria-label={chatLabel('messages_send', copy.send)}
                  disabled={uploadingImage || sendMut.isPending || radioCaptionTooLong || (!selectedRadio && !selectedGif && !imagePreview && !input.trim())}
                  className="chat-send flex-shrink-0 flex items-center justify-center"
                >
                  <img src="/icons/station-chat/station-chat-send.svg" alt="" className="rtl:-scale-x-100" />
                </button>
              </div>
              </>}
            </>
          ) : (
            /* Empty state — only shown on sm+ when no conversation selected */
            <div className="flex-1 hidden md:flex flex-col items-center justify-center gap-5 p-6">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#272727]"><MessageCircle size={34} className="text-[#B5B5B5]" /></div>
              <div className="text-center max-w-72">
                <p className="text-white font-semibold text-xl">{chatLabel('messages_title', copy.title)}</p>
                <p className="text-[#9696A3] text-sm mt-2 leading-relaxed">{chatLabel('messages_select', copy.select)}</p>
              </div>
            </div>
          )}
        </div>
      </div>
      {visible && group?.status === 'active' && groupStation && <ChatGroupPresence groupId={group._id} stationId={groupStation} />}
      {visible && canCompose && frequencyOpen && <Suspense fallback={null}>
        <ChatFrequency key={activeId} owner={myId} language={language} trigger={frequencyTrigger.current}
          onClose={() => setFrequencyOpen(false)} onShare={shareDiscoveredStation}
          {...(isGroup ? {
            kind: 'group', genres: group?.genres ?? [],
            onDetails: () => { setFrequencyOpen(false); setGroupPanel('info'); },
          } : { kind: 'direct', partnerName: activeName, partner })} />
      </Suspense>}
      {visible && group?.status === 'active' && groupPanel && <Suspense fallback={null}>
        {groupPanel === 'info' && <ChatGroupInfo group={group} owner={myId} language={language} trigger={groupNameTrigger.current}
          onClose={() => setGroupPanel(null)} onUpdate={refreshGroupInfo} onInvite={() => setGroupPanel('invite')}
          onLeave={() => { setGroupPanel(null); setGroupStation(undefined); if (groupPage) navigate(groupPage.backHref); }} />}
        {groupPanel === 'invite' && group.role === 'admin' && <ChatStartDialog mode="direct" language={language}
          contacts={(contactsData?.contacts ?? []).filter(person => person._id !== myId && !group.members?.some(member => member.user._id === person._id))}
          loading={contactsLoading} failed={contactsError} onRetry={() => void refetchContacts()}
          trigger={groupNameTrigger.current} onClose={() => setGroupPanel('info')} onDirect={() => {}} onGroup={() => {}}
          invite={async (person, signal) => {
            await apiRequest('POST', '/api/messages/groups/' + group._id + '/invite', {
              body: { memberIds: [person._id] }, signal, headers: oauthBearerHeader(),
            });
            await refreshGroupInfo();
            if (!signal.aborted) setGroupPanel('info');
          }} />}
      </Suspense>}
      {startMode && <ChatStartDialog mode={startMode} language={language} contacts={startMode === 'direct' ? directContacts : contacts} loading={contactsLoading}
        failed={contactsError} onRetry={() => void refetchContacts()} onClose={() => setStartMode(null)}
        onDirect={person => openConv(person._id)}
        onGroup={id => { invalidateGroup(id); openGroup(id); }} trigger={startTrigger.current} />}
      {activeId && deleteTargets.length > 0 && <Dialog open onOpenChange={open => { if (!open && !deleteMessages.isPending) setDeleteTargets([]); }}>
        <DialogContent className="chat-workflow-dialog">
          <DialogTitle className="pe-12 text-lg">{workflow.chat_delete_title}</DialogTitle>
          <DialogDescription>{workflow.chat_delete_confirm.replace('{{count}}', String(deleteTargets.length))}</DialogDescription>
          {actionError && <p role="alert" className="text-sm text-[#ff91b8]">{actionError}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="chat-workflow-secondary" disabled={deleteMessages.isPending} onClick={() => setDeleteTargets([])}>{workflow.cancel}</button>
            <button type="button" className="chat-workflow-secondary" disabled={deleteMessages.isPending}
              onClick={() => deleteMessages.mutate({ id: activeId, targets: deleteTargets, scope: 'self' })}>{workflow.chat_delete_self}</button>
            {allowDeleteEveryone && <button type="button" className="chat-workflow-primary" disabled={deleteMessages.isPending}
              onClick={() => deleteMessages.mutate({ id: activeId, targets: deleteTargets, scope: 'everyone' })}>{workflow.chat_delete_everyone}</button>}
          </div>
        </DialogContent>
      </Dialog>}
    </>
  );
}
