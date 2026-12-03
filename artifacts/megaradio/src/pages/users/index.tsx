import { useInfiniteQuery } from '@tanstack/react-query';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'wouter';
import { SlidersHorizontal, Users, X, Check, RotateCcw } from 'lucide-react';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { communityDisplayName, communityFavoriteCount, communityLabels, communityListeningDuration, communityListeningLabel, type CommunityProfile } from '@/lib/community-profile';
import { usersDirectoryCopy } from '@/lib/users-directory-copy';
import { publicProfileLabels } from '@/lib/public-profile-labels';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { apiFetch } from '@/lib/queryClient';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

interface UsersResponse { users: CommunityProfile[]; pagination: { page: number; pages: number }; }

export default function UsersIndex() {
  const { getLocalizedUrl } = useSeoRouting();
  const { language, localeTranslations } = useTranslation();
  const copy = usersDirectoryCopy(language);
  const labels = communityLabels(language, localeTranslations);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('recent_favorites');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const limit = 18;
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, []);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  const query = useInfiniteQuery({
    queryKey: sortBy === 'listening' ? ['/api/public-profiles', { sortBy }] : ['/api/users/search', { q: debouncedSearch, limit, sortBy }],
    initialPageParam: 1,
    queryFn: async ({ pageParam, signal }): Promise<UsersResponse> => {
      if (sortBy === 'listening') {
        const response = await apiFetch('/api/public-profiles?sort=listening&limit=100', { signal });
        if (!response.ok) throw new Error(`Failed to load listening ranking (${response.status})`);
        const result = await response.json();
        if (result.sort !== 'listening' || !Array.isArray(result.data)) throw new Error('Invalid listening ranking');
        return { users: result.data, pagination: { page: 1, pages: 1 } };
      }
      const params = new URLSearchParams({ page: pageParam.toString(), limit: String(limit), sortBy,
        ...(debouncedSearch && { q: debouncedSearch }) });
      const response = await apiFetch(`/api/users/search?${params}`, { signal });
      if (!response.ok) throw new Error(`Failed to load users (${response.status})`);
      const result = await response.json();
      if (!Array.isArray(result.users) || !result.pagination || !Number.isFinite(result.pagination.page) || !Number.isFinite(result.pagination.pages)) throw new Error('Invalid users response');
      return result;
    },
    getNextPageParam: last => last.pagination.page < last.pagination.pages ? last.pagination.page + 1 : undefined,
    staleTime: 30_000, refetchOnWindowFocus: true,
  });
  const rankingTerm = sortBy === 'listening' ? debouncedSearch.toLocaleLowerCase(language) : '';
  const users = [...new Map((query.data?.pages.flatMap(page => page.users) || []).map(user => [user._id, user])).values()]
    .filter(user => user.isPublicProfile !== false && (!rankingTerm ||
      [communityDisplayName(user, ''), user.username].some(value => value?.toLocaleLowerCase(language).includes(rankingTerm))));
  const options = [['recent_favorites',labels.recentFavorites],['listening',communityListeningLabel(language)],['newest',copy.newest],['oldest',copy.oldest],['most_radios',copy.most],['least_radios',copy.least]];
  const reset = () => { setSearchQuery(''); setDebouncedSearch(''); setSortBy('recent_favorites'); searchRef.current?.focus(); };
  const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4199] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E0E0E]';
  const sortLabel = `${copy.sort}: ${options.find(([value]) => value === sortBy)?.[1]}`;
  const followersLabel = publicProfileLabels(language, localeTranslations).followers;
  const cardLayout = 'flex min-h-[62px] min-w-0 items-center gap-3 rounded-[10px] bg-[#2F2F2F] px-3 py-2 md:min-h-[130px] md:gap-[22px] md:px-[23px]';

  return <div className="bg-[#0E0E0E] pb-[70px] font-ubuntu text-white md:pb-20" data-testid="users-directory">
    <header className="md:bg-[#151515]">
      <div className="container flex flex-col gap-4 pt-5 max-sm:!px-5 md:min-h-[100px] md:flex-row md:items-center md:justify-between md:gap-6 md:pt-0">
        <h1 className="text-sm font-bold md:text-4xl">{copy.title}</h1>
        <div className="min-w-0 rounded-[10px] bg-[#2F2F2F] p-[11px] md:w-full md:max-w-[453px] md:rounded-none md:bg-transparent md:p-0">
          <div className="flex min-h-9 min-w-0 items-center gap-2 rounded-[6px] bg-[#454545] ps-2.5 pe-1 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-[#FF4199] md:min-h-[45px] md:gap-[19px] md:rounded-[5px] md:ps-6" data-testid="directory-search-shell">
            <picture className="shrink-0">
              <source media="(min-width: 768px)" srcSet="/icons/home-search/search-normal.svg" />
              <img src="/icons/home-search/search-normal-16.svg" alt="" className="block size-4 md:size-6" />
            </picture>
            <input ref={searchRef} type="search" aria-label={copy.search} placeholder={copy.search} value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)} maxLength={100}
              className="block min-h-9 min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-base font-medium text-white placeholder:text-xs placeholder:text-white/70 focus:outline-none focus:ring-0 md:min-h-[45px] md:text-xl md:placeholder:text-xl [&::-webkit-search-cancel-button]:hidden" />
            {searchQuery && <button type="button" aria-label={copy.clear} className={`flex size-9 shrink-0 items-center justify-center rounded-[5px] hover:bg-white/10 ${focus}`}
              onClick={() => { setSearchQuery(''); setDebouncedSearch(''); searchRef.current?.focus(); }}><X size={16} aria-hidden="true" /></button>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={sortLabel} title={sortLabel}
                  className={`flex min-h-9 w-10 shrink-0 items-center justify-center rounded-[5px] text-white/85 hover:bg-white/10 md:min-h-[40px] md:w-11 ${focus}`}>
                  <SlidersHorizontal size={18} aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60 max-w-[calc(100vw-2rem)] rounded-[6px] border-white/10 bg-[#2F2F2F] p-1.5 font-ubuntu text-white">
                {options.map(([value, label]) => <DropdownMenuItem key={value} onSelect={() => setSortBy(value)} className="min-h-11 cursor-pointer gap-3 rounded-[5px] px-3 text-sm focus:bg-white/10 focus:text-white">
                  <span className="flex-1">{label}</span>{sortBy === value && <Check className="size-4 text-[#ff4199]" aria-hidden="true" />}
                </DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
    </header>
    <div className="container pt-[10px] max-sm:!px-5 md:pt-[39px]">
      <div className="grid grid-cols-1 gap-[10px] md:grid-cols-2 md:gap-x-[21px] md:gap-y-5 xl:grid-cols-3" aria-busy={query.isLoading}>
        {users.map(user => {
          const name = communityDisplayName(user, copy.listener);
          const duration = communityListeningDuration(user.totalListeningMinutes, language);
          const favorites = `${communityFavoriteCount(user).toLocaleString(language)} ${labels.radios}`;
          const followers = typeof user.followersCount === 'number' && Number.isFinite(user.followersCount) && user.followersCount >= 0
            ? `${user.followersCount.toLocaleString(language)} ${followersLabel}` : favorites;
          return <Link key={user._id} href={getLocalizedUrl(`/users/${encodeURIComponent(user.slug || user._id)}`)} aria-label={name}
            className={`${cardLayout} transition-colors hover:bg-[#383838] ${focus}`}>
            <PublicProfileAvatar profile={user} name={name} size={64} className="size-8 md:size-16" />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-medium leading-4 text-white md:text-xl md:leading-[23px]" title={name}>{name}</h2>
              <p className="mt-1 truncate text-xs leading-[14px] text-[#aaa] md:mt-2 md:text-[15px] md:font-light md:leading-[17px] md:text-white">
                {duration || (followers === favorites ? favorites : <><span className="md:hidden">{followers}</span><span className="hidden md:inline">{favorites}</span></>)}
              </p>
            </div>
          </Link>;
        })}
        {query.isLoading && Array.from({ length: 6 }, (_, index) => <div key={index} aria-hidden="true" className={`${cardLayout} motion-safe:animate-pulse`}>
          <div className="size-8 shrink-0 rounded-full bg-white/10 md:size-16" />
          <div className="min-w-0 flex-1 space-y-2"><div className="h-4 w-2/3 rounded bg-white/10" /><div className="h-3 w-1/3 rounded bg-white/5" /></div>
        </div>)}
      </div>
      {query.isLoading && <p role="status" className="sr-only">{copy.loading}</p>}
      {query.isError && <div role="alert" className="mt-6 rounded-[10px] bg-[#2F2F2F] p-6 text-center">
        <p className="text-sm text-[#d5cbd6]">{copy.error}</p>
        <button type="button" onClick={() => query.isFetchNextPageError ? void query.fetchNextPage() : void query.refetch()} disabled={query.isFetching}
          className={`mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#ff4199] px-5 text-sm font-semibold disabled:opacity-50 ${focus}`}><RotateCcw className="size-4" />{copy.retry}</button>
      </div>}
      {!query.isLoading && !query.isError && users.length === 0 && <div className="rounded-[10px] bg-[#2F2F2F] px-5 py-12 text-center">
        <Users className="mx-auto mb-4 size-8 text-[#aa7790]" aria-hidden="true" /><p className="text-[#aaa4ad]">{copy.empty}</p>
        {(searchQuery || sortBy !== 'recent_favorites') && <button type="button" onClick={reset} className={`mt-4 min-h-11 rounded-full px-4 font-medium text-[#ff8fbe] ${focus}`}>{copy.reset}</button>}
      </div>}
      {query.hasNextPage && !query.isLoading && !query.isError && <div className="mt-5 text-center md:mt-[43px]">
        <button type="button" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}
          className={`min-h-11 rounded-[25px] bg-white/20 px-[18px] text-sm font-bold hover:bg-white/30 disabled:opacity-50 md:min-h-[45px] md:px-[21px] md:text-[15px] ${focus}`}>{query.isFetchingNextPage ? copy.loading : copy.more}</button>
      </div>}
    </div>
  </div>;
}
