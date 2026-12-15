import { apiRequest, oauthBearerHeader } from '@/lib/queryClient';
import translations from './chat-workflow-locales.json';

export type ChatWorkflowLabel = keyof typeof translations.en;
export function getChatWorkflowCopy(language: string) {
  const locale = language.toLowerCase().split('-')[0] as keyof typeof translations;
  return { ...translations.en, ...translations[locale] };
}

export function groupGenreLabel(copy: ReturnType<typeof getChatWorkflowCopy>, slug: string) {
  return copy[`group_music_${slug}` as ChatWorkflowLabel] ?? slug.replaceAll('-', ' ').replace(/^./, char => char.toUpperCase());
}

export interface GroupRadioPresence {
  userId: string;
  groupId: string;
  stationId: string;
  name: string;
  logo?: string;
  expiresAt: number;
}

export interface WebGroupMember {
  user: ChatContact;
  role: 'admin' | 'member';
  status: 'active' | 'invited';
  listening?: GroupRadioPresence;
}

export interface ChatContact {
  _id: string;
  username: string;
  fullName?: string;
  avatar?: string;
  profileImageUrl?: string;
  online?: boolean;
  canMessage?: boolean;
  iFollow?: boolean;
}

export interface WebChatGroup {
  _id: string;
  name: string;
  avatar?: string;
  status: 'active' | 'invited' | 'left';
  memberCount?: number;
  members?: WebGroupMember[];
  role?: 'admin' | 'member';
  genres?: string[];
  createdBy?: string;
  lastMessage?: string;
  lastMessageDeleted?: boolean;
  lastSender?: string;
  lastSenderId?: string;
  lastMessageAt?: string;
  unreadCount?: number;
}

export interface ChatInboxState {
  kind: 'direct' | 'group';
  targetId: string;
  archived: boolean;
  markedUnread: boolean;
  deleted: boolean;
}

export const groupInboxKey = (owner: string) => ['/api/messages/groups', owner, 'inbox'];
export const groupIdentityKey = (owner: string, id: string | null) => ['/api/messages/groups/identity', owner, id];
export const chatInboxStateKey = (owner: string) => ['/api/messages/inbox-state', owner];

export async function chatGet<T>(url: string, signal?: AbortSignal): Promise<T> {
  return (await apiRequest('GET', url, { signal, headers: oauthBearerHeader() })).json();
}
