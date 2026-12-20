import { useQuery, type QueryClient } from '@tanstack/react-query';
import { authQueryOptions } from '@/lib/auth-query';
import { apiRequest } from '@/lib/queryClient';

type Vote = { votes: number; hasVoted: boolean };
const voteKey = (id: string, owner: string | null) => ['/api/stations', id, 'vote', owner] as const;

export function useStationVote(id: string, publicTotal = false) {
  const { data: auth, isLoading: authLoading } = useQuery(authQueryOptions);
  const owner = auth?.user?._id || null;
  const { data } = useQuery({
    queryKey: voteKey(id, owner),
    enabled: !!id && !authLoading && (!!owner || publicTotal),
    queryFn: async ({ signal }): Promise<Vote> => {
      const response = await apiRequest('GET', '/api/stations/' + encodeURIComponent(id) + '/vote', { signal });
      const vote = await response.json();
      if (!Number.isFinite(vote.votes)) throw new Error('Invalid vote response');
      return vote;
    },
    retry: false,
    staleTime: 30_000,
  });
  return { owner, authLoading, vote: data };
}

// The total is public, but hasVoted belongs only to the account that cast the vote.
export async function publishVote(client: QueryClient, id: string, actor: string, votes: number) {
  const queryKey = voteKey(id, actor);
  await client.cancelQueries({ queryKey, exact: true });
  const currentUser = client.getQueryData(authQueryOptions.queryKey)?.user?._id;
  if (currentUser === actor) client.setQueryData<Vote>(queryKey, { votes, hasVoted: true });
  client.setQueriesData<Vote>({ queryKey: ['/api/stations', id, 'vote'] },
    prior => prior && prior.votes < votes ? { ...prior, votes } : prior);
  type Detail = { _id: string; votes?: number };
  client.setQueriesData<Detail>({ predicate: ({ queryKey: [path], state }) =>
    typeof path === 'string' && /^\/api\/station(?:\/|$)/.test(path) && (state.data as Detail)?._id === id },
    prior => prior && { ...prior, votes });
}
