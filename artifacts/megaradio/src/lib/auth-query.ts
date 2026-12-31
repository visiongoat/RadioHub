import { queryOptions } from '@tanstack/react-query';
import { getQueryFn } from './queryClient';

export interface AuthQueryResponse {
  authenticated?: boolean;
  user?: { _id: string; [key: string]: unknown } | null;
  _pendingTokenExchange?: boolean;
}

// Read before main.tsx removes the OAuth callback token from the URL. The
// exchange seeds its pending marker before any React observer can subscribe.
const hadAuthTokenOnLoad = typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).has('auth_token');

export function isTransientAuthError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  // Existing getQueryFn preserves HTTP status as "503: ...". Do not retry
  // access denial, rate limits, aborts or malformed successful JSON responses.
  return /^5\d{2}:/.test(error.message)
    || error.name === 'TimeoutError' || error.name === 'TypeError' || error.name === 'NetworkError';
}

const readSession = getQueryFn<AuthQueryResponse | null>({ on401: 'throw' });

// Bound both headers and body. Preserve query cancellation on navigation or
// token exchange, and never convert an unavailable API into a guest response.
async function readSessionWithDeadline(context: Parameters<typeof readSession>[0]) {
  const { signal } = context;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal.aborted) cancel();
  else signal.addEventListener('abort', cancel, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (context.client.getQueryState(context.queryKey)?.fetchFailureCount) {
      // Only a failed read waits for a volume-backed API to come back. This
      // request carries neither cookies nor an authorization header.
      timer = setTimeout(cancel, 19_000);
      try {
        await fetch('/api/auth/ready', {
          credentials: 'omit', cache: 'no-store', signal: controller.signal, redirect: 'error',
        });
      } catch (error) {
        if (controller.signal.aborted) throw error;
      } finally {
        clearTimeout(timer);
      }
    }
    timer = setTimeout(cancel, 4000);
    return await readSession({ ...context, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted && !signal.aborted) {
      throw Object.assign(new Error('Session check timed out'), { name: 'TimeoutError' });
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

/** All startup auth observers share the same fetch, retry and OAuth policy.
 * React Query owns one retry timer and one online subscription per query/client,
 * not per card. Other endpoint policies remain unchanged. */
export const authQueryOptions = queryOptions({
  queryKey: ['/api/auth/me'],
  queryFn: readSessionWithDeadline,
  staleTime: 5 * 60 * 1000,
  gcTime: 10 * 60 * 1000,
  retry: (failureCount, error) => failureCount < 1 && isTransientAuthError(error),
  retryDelay: 350,
  retryOnMount: false,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: query => query.state.status === 'error' && isTransientAuthError(query.state.error),
  enabled: query => query.state.data?._pendingTokenExchange !== true
    && (!hadAuthTokenOnLoad || query.state.data !== undefined),
});
