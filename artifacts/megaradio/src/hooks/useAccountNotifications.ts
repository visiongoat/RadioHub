import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/queryClient';

export type AccountNotificationFilter = 'desktop' | 'social' | 'messages' | 'mentions' | 'system';

export interface NotificationSender {
  _id?: string;
  fullName?: string;
  username?: string;
  avatar?: string;
  profileImageUrl?: string;
}

export interface AccountNotification {
  _id: string;
  type: string;
  title?: string;
  message?: string;
  read?: boolean;
  isRead?: boolean;
  createdAt: string;
  fromUserId?: string | NotificationSender;
  fromUser?: NotificationSender;
  data?: {
    userName?: string; userAvatar?: string; followerName?: string; userId?: string; followerId?: string;
    stationId?: string; stationSlug?: string; stationName?: string; stationLogo?: string; stationFavicon?: string;
    groupId?: string; screen?: string; messageId?: string;
  };
}

interface AccountNotificationPage {
  notifications: AccountNotification[];
  unreadCount: number;
  categoryCounts?: Partial<Record<AccountNotificationFilter, number>>;
  pagination?: { pages?: number; totalPages?: number };
}

const endpoint = '/api/user/notifications';
const accountKey = (owner: string) => [endpoint, owner, 'web'] as const;
export const isNotificationUnread = (item: AccountNotification) => !(item.read ?? item.isRead ?? false);

export function useAccountNotifications(owner: string, category: AccountNotificationFilter = 'desktop', page = 1, poll = false, limit = 10) {
  return useQuery({
    queryKey: [...accountKey(owner), category, page, limit],
    queryFn: async ({ signal }): Promise<AccountNotificationPage> => {
      const response = await apiRequest('GET', `${endpoint}?page=${page}&limit=${limit}&category=${category}`, { signal });
      return response.json();
    },
    enabled: Boolean(owner),
    staleTime: 10_000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchInterval: poll ? 30_000 : false,
  });
}

export function useReadAccountNotification(owner: string) {
  const client = useQueryClient();
  const queryKey = accountKey(owner);
  return useMutation({
    mutationFn: (id: string | null) => apiRequest('PATCH', id
      ? `${endpoint}/${encodeURIComponent(id)}/read`
      : `${endpoint}/read-all?category=desktop`),
    onSuccess: async (_response, id) => {
      await client.cancelQueries({ queryKey });
      const wasUnread = id !== null && client.getQueriesData<AccountNotificationPage>({ queryKey })
        .some(([, page]) => page?.notifications.some(item => item._id === id && isNotificationUnread(item)));
      client.setQueriesData<AccountNotificationPage>({ queryKey }, page => page && ({
        ...page,
        unreadCount: id === null ? 0 : Math.max(0, page.unreadCount - Number(wasUnread)),
        notifications: page.notifications.map(item => id === null || item._id === id
          ? { ...item, read: true, isRead: true }
          : item),
      }));
      void client.invalidateQueries({ queryKey });
    },
  });
}
