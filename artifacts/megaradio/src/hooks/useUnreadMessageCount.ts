import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/queryClient';

const unreadEndpoint = '/api/messages/unread-count';

export type InboxMessagePreview = {
  id: string;
  kind: 'direct' | 'group';
  targetId: string;
  name: string;
  avatar: string | null;
  profileImageUrl: string | null;
  senderName: string | null;
  text: string | null;
  messageType: string;
  createdAt: string;
  unread: boolean;
};

export function useMessageInbox(owner: string, monitor = false) {
  const queryClient = useQueryClient();
  const [connectedOwner, setConnectedOwner] = useState('');
  const { data } = useQuery<{ count: number; latest: InboxMessagePreview | null; observedAt: string }>({
    queryKey: [unreadEndpoint, owner],
    queryFn: async ({ signal }) => (await apiRequest('GET', `${unreadEndpoint}?scope=inbox`, { signal })).json(),
    enabled: Boolean(owner),
    staleTime: 10_000,
    refetchOnWindowFocus: true,
    refetchInterval: monitor ? (connectedOwner === owner ? 60_000 : 15_000) : false,
  });

  useEffect(() => {
    if (!monitor || !owner || typeof WebSocket === 'undefined') return;

    const query = { queryKey: [unreadEndpoint, owner], exact: true };
    let active = true;
    let pendingTicket: AbortController | undefined;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let handshake: ReturnType<typeof setTimeout>;
    let retryDelay = 3_500;

    const refresh = async () => {
      await queryClient.cancelQueries(query);
      if (active) await queryClient.invalidateQueries(query);
    };

    const reconnect = () => {
      if (!active) return;
      retry = setTimeout(connect, retryDelay);
      retryDelay = Math.min(60_000, retryDelay * 2);
    };

    async function connect() {
      const request = new AbortController();
      pendingTicket = request;
      try {
        const response = await apiRequest('GET', '/api/messages/ws-ticket?scope=unread', { signal: request.signal });
        const { ticket } = await response.json() as { ticket?: string };
        if (request.signal.aborted) return;
        if (!ticket) { reconnect(); return; }
        const url = new URL('/ws/chat', window.location.href);
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        url.searchParams.set('ticket', ticket);
        const connection = new WebSocket(url);
        socket = connection;
        handshake = setTimeout(() => connection.close(), 8_000);
        connection.onmessage = ({ data: message }) => {
          if (connection !== socket || !active) return;
          let type: string;
          try { type = JSON.parse(message)?.type; } catch { return; }
          if (type === 'chat:unread_ready') {
            clearTimeout(handshake);
            retryDelay = 3_500;
            setConnectedOwner(owner);
          }
          if (type === 'chat:unread_ready' || type === 'chat:unread_changed') void refresh();
        };
        connection.onerror = () => connection.close();
        connection.onclose = () => {
          if (connection !== socket) return;
          clearTimeout(handshake);
          socket = undefined;
          setConnectedOwner('');
          reconnect();
        };
      } catch {
        if (!request.signal.aborted) reconnect();
      }
    }

    const stop = () => {
      active = false;
      pendingTicket?.abort();
      clearTimeout(retry);
      clearTimeout(handshake);
      const connection = socket;
      socket = undefined;
      connection?.close();
    };
    void connect();
    return stop;
  }, [monitor, owner, queryClient]);

  return data;
}

export function useUnreadMessageCount(owner: string, monitor = false) {
  return useMessageInbox(owner, monitor)?.count ?? 0;
}
