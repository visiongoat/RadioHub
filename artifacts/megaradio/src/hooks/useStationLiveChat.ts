import { useEffect, useRef, useState } from 'react';
import { apiFetch, resolveApiUrl } from '@/lib/queryClient';

type Reaction = { emoji: string; userId: string };
type StationChatQuota = { limit: number | null; remaining: number | null; premium: boolean; resetsAt: string };
type StationChatReactionUpdate = { messageId: string; reactions: Reaction[]; reactionsRevision: number };
type StationChatPage = { messages: RoomMessage[]; hasMore: boolean; quota?: StationChatQuota };
export type RoomMessage = {
  _id: string;
  stationId: string;
  userId: string;
  content: string;
  caption?: string;
  messageType?: 'text' | 'gif';
  createdAt: string;
  deletedAt?: string;
  reactions?: Reaction[];
  reactionsRevision?: number;
  sender?: { fullName?: string; username?: string; avatar?: string; profileImageUrl?: string };
};
type RoomState = StationChatPage & { loading: boolean; error: boolean; connected: boolean; presence: number | null };
type HistoryPage = StationChatPage & { ticket?: string; reactionsEnabled?: boolean };
type Moderation = 'delete' | 'report' | 'block';
const emptyRoom = (): RoomState => ({ messages: [], hasMore: false, loading: true, error: false, connected: false, presence: null });
export const roomId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);

function guestIdentity() {
  const key = 'mr-web-station-chat-guest';
  try {
    const saved = localStorage.getItem(key);
    if (saved && /^[a-f0-9-]{36}$/i.test(saved)) return saved;
  } catch { /* The station room can still be read without persistent storage. */ }
  const id = crypto.randomUUID();
  try { localStorage.setItem(key, id); } catch { /* Keep this session's ID. */ }
  return id;
}

export class StationRoomError extends Error {
  constructor(public status: number, code?: string, public quota?: StationChatQuota) {
    super(code || 'CHAT_UNAVAILABLE');
  }
}

async function roomRequest<T>(path: string, body?: object, signal?: AbortSignal) {
  const reply = await apiFetch(path, {
    signal,
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const result = await reply.json().catch(() => undefined) as (T & { error?: string; quota?: StationChatQuota }) | undefined;
  if (!reply.ok || !result) throw new StationRoomError(reply.status, result?.error, result?.quota);
  return result;
}

function isRoomMessage(value: RoomMessage, station: string) {
  return value && roomId(value._id) && value.stationId === station && typeof value.content === 'string'
    && typeof value.createdAt === 'string' && !value.deletedAt;
}

export function useStationLiveChat(station: string, authenticated: boolean) {
  const base = '/api/station-chat/' + encodeURIComponent(station);
  const [state, setState] = useState(emptyRoom);
  const [revision, setRevision] = useState(0);
  const [older, setOlder] = useState(false);
  const lifetime = useRef<AbortController>(undefined);
  const authorBlocks = useRef(new Set<string>());
  const deletions = useRef(new Set<string>());
  const reactions = useRef(new Map<string, StationChatReactionUpdate>());
  const pendingPost = useRef<{ content: string; type: 'text' | 'gif'; id: string }>(undefined);
  const isSending = useRef(false);
  const isLoadingOlder = useRef(false);

  function merge(previous: RoomMessage[], incoming: RoomMessage[]) {
    const rows = new Map(previous.map(message => [message._id, message]));
    for (const message of incoming) {
      if (!isRoomMessage(message, station)) continue;
      const existing = rows.get(message._id);
      rows.set(message._id, (existing?.reactionsRevision ?? 0) > (message.reactionsRevision ?? 0)
        ? { ...message, reactions: existing?.reactions, reactionsRevision: existing?.reactionsRevision } : message);
    }
    return [...rows.values()].filter(message => !deletions.current.has(message._id) && !authorBlocks.current.has(message.userId))
      .map(message => {
        const update = reactions.current.get(message._id);
        return update && update.reactionsRevision > (message.reactionsRevision ?? 0)
          ? { ...message, reactions: update.reactions, reactionsRevision: update.reactionsRevision } : message;
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a._id.localeCompare(b._id)).slice(-200);
  }

  function applyReaction(update: StationChatReactionUpdate) {
    if (!roomId(update.messageId) || !Array.isArray(update.reactions) || !Number.isSafeInteger(update.reactionsRevision)
      || deletions.current.has(update.messageId)
      || (reactions.current.get(update.messageId)?.reactionsRevision ?? -1) >= update.reactionsRevision) return;
    reactions.current.set(update.messageId, update);
    if (reactions.current.size > 200) reactions.current.delete(reactions.current.keys().next().value!);
    setState(old => ({ ...old, messages: merge(old.messages, []) }));
  }

  function remove(id: string) {
    deletions.current.add(id);
    if (deletions.current.size > 400) deletions.current.delete(deletions.current.keys().next().value!);
    reactions.current.delete(id);
    setState(old => ({ ...old, messages: old.messages.filter(message => message._id !== id) }));
  }

  useEffect(() => {
    const scope = new AbortController();
    lifetime.current = scope;
    let connection: AbortController | undefined;
    let socket: WebSocket | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let lastPacket = 0;
    let attempts = 0;
    let joined = false;
    const guest = guestIdentity();
    const active = () => !scope.signal.aborted;
    const stop = () => {
      connection?.abort();
      clearTimeout(retryTimer);
      clearInterval(heartbeat);
      if (socket) { socket.onclose = null; socket.close(); socket = undefined; }
    };
    const reconnect = (status?: number) => {
      stop();
      if (!active()) return;
      setState(old => ({ ...old, loading: false, error: true, connected: false, presence: null,
        ...([401, 403, 404].includes(status ?? 0) ? { messages: [], hasMore: false } : {}) }));
      if (!document.hidden && navigator.onLine && ![401, 403, 404].includes(status ?? 0)) {
        retryTimer = setTimeout(connect, Math.min(30_000, 1800 * 2 ** attempts++));
      }
    };
    async function connect() {
      stop();
      if (!active() || document.hidden || !navigator.onLine) return;
      const request = new AbortController();
      connection = request;
      const current = () => active() && !request.signal.aborted;
      const deadline = setTimeout(() => { if (current()) reconnect(); }, 12_000);
      try {
        const page = await roomRequest<HistoryPage>(base + '/join', { guestId: guest }, request.signal);
        if (!current()) return;
        if (!page.ticket || !/^[a-f0-9]{64}$/i.test(page.ticket)) throw new StationRoomError(502);
        const latest = Array.isArray(page.messages) ? page.messages : [];
        setState(old => ({ ...old, loading: false, error: false, quota: page.quota,
          hasMore: page.hasMore, messages: merge([], latest) }));
        joined = true;
        const url = new URL(resolveApiUrl(base), window.location.origin);
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        url.pathname = '/ws/chat';
        url.search = new URLSearchParams({ stationRoom: page.ticket }).toString();
        const ws = new WebSocket(url);
        socket = ws;
        lastPacket = Date.now();
        heartbeat = setInterval(() => {
          if (Date.now() - lastPacket > 45_000) ws.close();
          else if (ws.readyState === WebSocket.OPEN) ws.send('ping');
        }, 15_000);
        ws.onmessage = event => {
          if (!current() || typeof event.data !== 'string') return;
          lastPacket = Date.now();
          let data: any;
          try { data = JSON.parse(event.data); } catch { return; }
          if (!data || typeof data !== 'object') return;
          if (data.type === 'connected') {
            clearTimeout(deadline);
            attempts = 0;
            setState(old => ({ ...old, connected: true, error: false }));
            const seen = new Set(latest.map(message => message._id));
            void roomRequest<StationChatPage>(base + '/messages', undefined, request.signal).then(result => {
              if (!current() || !Array.isArray(result.messages)) return;
              setState(old => ({ ...old, hasMore: result.hasMore || old.hasMore,
                messages: merge(old.messages.filter(message => !seen.has(message._id)), result.messages) }));
            }).catch(() => {});
          } else if (data.type === 'presence' && Number.isSafeInteger(data.count) && data.count >= 0) {
            setState(old => ({ ...old, presence: data.count }));
          } else if (data.type === 'message' && isRoomMessage(data.message, station)) {
            setState(old => ({ ...old, messages: merge(old.messages, [data.message]) }));
          } else if (data.type === 'deleted' && roomId(data.messageId)) remove(data.messageId);
          else if (data.type === 'reaction') applyReaction(data);
          else if (data.type === 'resync') reconnect();
        };
        ws.onerror = () => { if (current()) reconnect(); };
        ws.onclose = () => { if (current()) reconnect(); };
        request.signal.addEventListener('abort', () => clearTimeout(deadline), { once: true });
      } catch (error) {
        if (current()) reconnect(error instanceof StationRoomError ? error.status : undefined);
      } finally {
        if (!socket || !current()) clearTimeout(deadline);
      }
    }
    const visibility = () => {
      if (document.hidden || !navigator.onLine) {
        stop();
        setState(old => ({ ...old, loading: false, connected: false, presence: null, error: !navigator.onLine }));
      } else if (!socket) {
        if (!joined) setState(old => ({ ...old, loading: true, error: false }));
        void connect();
      }
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', visibility);
    window.addEventListener('offline', visibility);
    visibility();
    return () => {
      scope.abort();
      stop();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', visibility);
      window.removeEventListener('offline', visibility);
    };
  }, [base, station, revision]);

  async function loadOlder() {
    const first = state.messages[0];
    const scope = lifetime.current;
    if (!first || !scope || isLoadingOlder.current) return;
    isLoadingOlder.current = true;
    setOlder(true);
    try {
      const result = await roomRequest<StationChatPage>(base + '/messages?before=' + first._id, undefined, scope.signal);
      setState(old => ({ ...old, hasMore: result.hasMore, messages: merge(old.messages, result.messages) }));
    } finally {
      isLoadingOlder.current = false;
      if (!scope.signal.aborted || lifetime.current !== scope) setOlder(false);
    }
  }

  async function send(content: string, type: 'text' | 'gif') {
    const scope = lifetime.current;
    if (!scope || !authenticated || isSending.current) return false;
    const pending = pendingPost.current;
    const id = pending?.content === content && pending.type === type ? pending.id : crypto.randomUUID();
    pendingPost.current = { content, type, id };
    isSending.current = true;
    try {
      const result = await roomRequest<{ message: RoomMessage; quota?: StationChatQuota }>(
        base + '/messages', { content, messageType: type, clientId: id }, scope.signal);
      pendingPost.current = undefined;
      setState(old => ({ ...old, quota: result.quota ?? old.quota, messages: merge(old.messages, [result.message]) }));
      return true;
    } catch (error) {
      if (error instanceof StationRoomError) {
        const quota = error.quota;
        if (quota) setState(old => ({ ...old, quota }));
        if (error.status >= 400 && error.status < 500 && error.status !== 429) pendingPost.current = undefined;
      }
      throw error;
    } finally { isSending.current = false; }
  }

  async function moderate(kind: Moderation, message: RoomMessage) {
    if (!authenticated || !lifetime.current) return;
    const url = kind === 'block' ? '/api/station-chat/block' : base + '/' + kind;
    await roomRequest(url, kind === 'block' ? { userId: message.userId } : { messageId: message._id }, lifetime.current?.signal);
    if (kind === 'delete') remove(message._id);
    if (kind === 'block') {
      authorBlocks.current.add(message.userId);
      setState(old => ({ ...old, messages: old.messages.filter(row => row.userId !== message.userId) }));
    }
  }

  async function react(message: RoomMessage, emoji: string | null) {
    if (!authenticated || !lifetime.current) return;
    const update = await roomRequest<StationChatReactionUpdate>(
      base + '/reaction', { messageId: message._id, emoji }, lifetime.current?.signal);
    applyReaction(update);
  }

  return { ...state, older, loadOlder, send, moderate, react, retry: () => setRevision(value => value + 1) };
}
