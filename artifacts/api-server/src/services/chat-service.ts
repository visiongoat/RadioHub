import { type WebSocket } from 'ws';
import { logger } from '../utils/logger';

interface ChatClient {
  ws: WebSocket;
  userId: string;
  connectedAt: Date;
}

class ChatService {
  // userId → Set of WebSocket clients (user can have multiple tabs/devices)
  private clients = new Map<string, Set<ChatClient>>();
  private unreadSubscribers = new Map<string, Set<WebSocket>>();

  // Track viewed partners per connection so web and mobile do not overwrite each other.
  private activeConversations = new Map<string, Map<ChatClient | string, string>>();

  private static MAX_CONNECTIONS_PER_USER = 5;
  // If a client can't keep up, drop the connection instead of buffering unbounded frames in ws internal buffer
  private static WS_BUFFER_THRESHOLD_BYTES = 2 * 1024 * 1024; // 2MB

  subscribeToUnreadMessages(userId: string, socket: WebSocket): void {
    socket.once('error', () => socket.terminate());
    const subscribers = this.unreadSubscribers.get(userId) ?? new Set<WebSocket>();
    if (subscribers.size >= ChatService.MAX_CONNECTIONS_PER_USER) {
      socket.close(4003, 'Too many unread subscriptions');
      return;
    }
    this.unreadSubscribers.set(userId, subscribers);
    subscribers.add(socket);
    socket.once('close', () => {
      subscribers.delete(socket);
      if (subscribers.size === 0) this.unreadSubscribers.delete(userId);
    });
    let receivedPong = true;
    const heartbeat = setInterval(() => {
      if (!receivedPong) {
        socket.terminate();
        return;
      }
      receivedPong = false;
      socket.ping();
    }, 25_000);
    heartbeat.unref();
    socket.on('pong', () => { receivedPong = true; });
    socket.once('close', () => clearInterval(heartbeat));
    this.safeSend(socket, JSON.stringify({ type: 'chat:unread_ready' }));
  }

  notifyUnreadMessagesChanged(userId: string): void {
    const subscribers = this.unreadSubscribers.get(userId);
    if (!subscribers) return;
    const event = JSON.stringify({ type: 'chat:unread_changed' });
    for (const socket of subscribers) this.safeSend(socket, event);
  }

  private safeSend(ws: WebSocket, data: string): boolean {
    try {
      if (ws.readyState !== 1) return false;
      if ((ws as any).bufferedAmount > ChatService.WS_BUFFER_THRESHOLD_BYTES) {
        try { ws.close(1013, 'slow consumer'); } catch {}
        return false;
      }
      ws.send(data);
      return true;
    } catch {
      return false;
    }
  }

  /** Register a new WebSocket connection for a user */
  addClient(userId: string, ws: WebSocket): ChatClient {
    const client: ChatClient = { ws, userId, connectedAt: new Date() };
    if (!this.clients.has(userId)) {
      this.clients.set(userId, new Set());
    }
    const set = this.clients.get(userId)!;
    if (set.size >= ChatService.MAX_CONNECTIONS_PER_USER) {
      const oldest = [...set].sort((a, b) => a.connectedAt.getTime() - b.connectedAt.getTime())[0];
      if (oldest) {
        try { oldest.ws.close(4003, "Too many connections"); } catch {}
        set.delete(oldest);
        this.activeConversations.get(userId)?.delete(oldest);
      }
    }
    set.add(client);
    logger.log(`💬 CHAT: User ${userId} connected (${set.size} tabs)`);
    return client;
  }

  /** Remove a WebSocket connection */
  removeClient(userId: string, client: ChatClient) {
    const set = this.clients.get(userId);
    if (set) {
      set.delete(client);
      this.activeConversations.get(userId)?.delete(client);
      if (set.size === 0) {
        this.clients.delete(userId);
        this.activeConversations.delete(userId);
        logger.log(`💬 CHAT: User ${userId} disconnected (all tabs closed)`);
      }
    }
  }

  /** Track which conversation a user is actively viewing */
  setActiveConversation(userId: string, partnerId: string | null, client?: ChatClient) {
    const key = client || userId;
    if (partnerId) {
      if (!this.activeConversations.has(userId)) this.activeConversations.set(userId, new Map());
      this.activeConversations.get(userId)!.set(key, partnerId);
    } else {
      this.activeConversations.get(userId)?.delete(key);
      if (!this.activeConversations.get(userId)?.size) this.activeConversations.delete(userId);
    }
  }
  getActiveConversation(userId: string): string | null {
    return this.activeConversations.get(userId)?.values().next().value ?? null;
  }
  isViewingConversation(userId: string, partnerId: string): boolean {
    return [...(this.activeConversations.get(userId)?.values() || [])].includes(partnerId);
  }

  /** Check if a user is online */
  isOnline(userId: string): boolean {
    return this.clients.has(userId) && this.clients.get(userId)!.size > 0;
  }

  /** Get all online user IDs */
  getOnlineUsers(): string[] {
    return Array.from(this.clients.keys());
  }

  /** Send a payload to all connections of a specific user */
  sendToUser(userId: string, payload: object): boolean {
    const set = this.clients.get(userId);
    if (!set || set.size === 0) return false;

    const data = JSON.stringify(payload);
    let sent = false;
    for (const client of set) {
      if (this.safeSend(client.ws, data)) sent = true;
    }
    return sent;
  }

  /** Broadcast to a list of user IDs */
  broadcastToUsers(userIds: string[], payload: object) {
    const data = JSON.stringify(payload);
    for (const uid of userIds) {
      const set = this.clients.get(uid);
      if (!set) continue;
      for (const client of set) {
        this.safeSend(client.ws, data);
      }
    }
  }
}

export const chatService = new ChatService();
