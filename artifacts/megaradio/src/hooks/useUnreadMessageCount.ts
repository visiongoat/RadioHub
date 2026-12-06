import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/queryClient';

export function useUnreadMessageCount(owner: string, poll = false) {
  const { data } = useQuery<{ count: number }>({
    queryKey: ['/api/messages/unread-count', owner],
    queryFn: async ({ signal }) => (await apiRequest('GET', '/api/messages/unread-count', { signal })).json(),
    enabled: Boolean(owner),
    staleTime: 10_000,
    refetchInterval: poll ? 15_000 : false,
  });
  return data?.count ?? 0;
}
