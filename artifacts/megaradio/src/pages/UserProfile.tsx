import { useParams, useLocation } from 'wouter';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, Headphones, Heart, Loader2, LockKeyhole, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import StationCard from '@/components/ui/station-card';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import AuthModal from '@/components/auth/auth-modal';
import { ProfileShare } from '@/components/profile-share';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, getQueryFn } from '@/lib/queryClient';
import { useAuth } from '@/hooks/useAuth';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { communityDisplayName, communityLabels, profileListeningTime, type CommunityProfile } from '@/lib/community-profile';
import { profileNumber, publicProfileActionLabels, publicProfileLabels, publicProfilePhotoLabels, publicProfilePreferenceLabels } from '@/lib/public-profile-labels';
import { getProfileSettingsCopy } from '@/lib/profile-settings-copy';
import { stationQueryFreshness } from '@/lib/station-query-policy';
import type { AuthQueryResponse } from '@/lib/auth-query';
import NotFound from '@/pages/not-found';
import { useBreadcrumbLastItemName } from '@/components/RouteBreadcrumbs';
import { isExplicitlyFailedStation } from '@/utils/station-availability';
import { genreDisplayName } from '@workspace/seo-shared/genre-localization';
import './public-profile.css';

interface UserProfileData extends CommunityProfile {
  isPublic?: boolean;
  bio?: string;
  createdAt?: string;
  followersCount?: number;
  isFollowing?: boolean;
  listeningStats?: { topRecentGenre?: string; favoriteGenres?: { genre: string }[] };
  privacy?: { showFavorites?: boolean; showStatistics?: boolean };
}
interface ProfileStation { _id: string; name: string; [key: string]: unknown }
interface ProfilePage { profile?: UserProfileData; favorites: ProfileStation[]; total?: number; page?: number }
type Sort = 'newest' | 'name' | 'name-desc';
type ProfileQueryKey = readonly [string, { viewer: string; sort?: Sort }];
interface FollowAction { target: string; follow: boolean; key: ProfileQueryKey; route: string }
const PAGE_SIZE = 12;
const summaryContainer = 'container mx-auto max-sm:!px-5';
const iconButton = 'inline-flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199]';

function ViewIcon({ list }: { list?: boolean }) {
  return <span aria-hidden="true" className={`grid size-4 content-center justify-center gap-[1.33px] ${list ? 'grid-cols-[14.67px]' : 'grid-cols-[repeat(2,6.67px)]'}`}>
    {Array.from({ length: list ? 3 : 6 }, (_, index) => <span key={index} className="h-1 rounded-[.67px] bg-current" />)}
  </span>;
}

export default function UserProfile() {
  const params = useParams<{ idOrSlug: string; id: string }>();
  const [location, setLocation] = useLocation();
  const { cleanPath, getLocalizedUrl } = useSeoRouting();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { language, localeTranslations } = useTranslation();
  const labels = publicProfileLabels(language, localeTranslations);
  const { user: currentUser, isAuthenticated, isLoading: authLoading } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [sort, setSort] = useState<Sort>('newest');
  const [listView, setListView] = useState(false);
  const [showChatHint, setShowChatHint] = useState(false);
  const pendingFollow = useRef<{ target: string; route: string } | null>(null);

  const routeSegment = cleanPath.match(/^\/users\/([^/?#]+)\/?(?:[?#].*)?$/)?.[1]
    || location.match(/\/users\/([^/?#]+)\/?(?:[?#].*)?$/)?.[1] || params.idOrSlug || params.id;
  let userIdOrSlug = routeSegment;
  try { if (routeSegment) userIdOrSlug = decodeURIComponent(routeSegment); } catch { /* Encode malformed input as an API segment. */ }
  const viewer = isAuthenticated && currentUser?._id ? currentUser._id : 'anonymous';
  const endpoint = `/api/user-engagement/profile/${encodeURIComponent(userIdOrSlug || '')}/full`;
  const queryKey: ProfileQueryKey = [endpoint, sort === 'newest' ? { viewer } : { viewer, sort }];
  const activeIdentity = useRef({ route: userIdOrSlug, viewer });
  activeIdentity.current = { route: userIdOrSlug, viewer };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setShowAuthModal(false);
    pendingFollow.current = null;
  }, [userIdOrSlug]);

  useEffect(() => { setShowChatHint(false); }, [userIdOrSlug, viewer]);
  useEffect(() => {
    if (!showChatHint) return;
    const timer = window.setTimeout(() => setShowChatHint(false), 3500);
    return () => window.clearTimeout(timer);
  }, [showChatHint]);

  const profileQuery = useInfiniteQuery<ProfilePage, Error, InfiniteData<ProfilePage>, ProfileQueryKey, number>({
    queryKey,
    ...stationQueryFreshness,
    initialPageParam: 1,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[0] === endpoint && previousQuery.queryKey[1].viewer === viewer
      ? previous : undefined,
    queryFn: async (context): Promise<ProfilePage> => {
      const sortQuery = sort === 'newest' ? '' : `&sort=${sort}`;
      const path = context.pageParam === 1 ? `${endpoint}?favLimit=${PAGE_SIZE}${sortQuery}`
        : `/api/user-engagement/profile/${encodeURIComponent(userIdOrSlug || '')}/favorites?page=${context.pageParam}&limit=${PAGE_SIZE}${sortQuery}`;
      const result = await getQueryFn<ProfilePage>({ on401: 'throw' })({ ...context, queryKey: [path] });
      return { ...result, favorites: Array.isArray(result.favorites) ? result.favorites : [], page: context.pageParam,
        total: result.total ?? result.profile?.favoriteStationsCount };
    },
    getNextPageParam: lastPage => {
      const page = lastPage.page || 1;
      return lastPage.favorites.length > 0 && typeof lastPage.total === 'number' && page * PAGE_SIZE < lastPage.total ? page + 1 : undefined;
    },
    enabled: !!userIdOrSlug && !authLoading,
    retry: false,
    staleTime: 60_000,
    refetchOnMount: true,
  });
  const userProfile = profileQuery.data?.pages[0]?.profile;
  const unavailableError = profileQuery.error instanceof Error && /^(401|403|404):/.test(profileQuery.error.message);
  const targetUserId = userProfile?._id;
  const isOwnProfile = !!targetUserId && viewer === targetUserId;
  const isPublic = userProfile?.isPublic === true || userProfile?.isPublicProfile === true;
  const showFavorites = isPublic && userProfile?.privacy?.showFavorites !== false;
  const showStatistics = isPublic && userProfile?.privacy?.showStatistics !== false;
  const favoriteStations = showFavorites ? [...new Map((profileQuery.data?.pages.flatMap(page => page.favorites) || [])
    .filter(station => typeof station?._id === 'string' && !isExplicitlyFailedStation(station)).map(station => [station._id, station])).values()] : [];
  const isFollowing = isAuthenticated && (typeof userProfile?.isFollowing === 'boolean' ? userProfile.isFollowing
    : !!(currentUser as typeof currentUser & { following?: string[] })?.following?.includes(targetUserId || ''));

  // Replace ID aliases without adding another history entry or remounting audio.
  useEffect(() => {
    if (/^[0-9a-f]{24}$/i.test(userIdOrSlug || '') && userProfile?.slug && userProfile.slug !== userIdOrSlug) {
      setLocation(getLocalizedUrl(`/users/${encodeURIComponent(userProfile.slug)}`), { replace: true });
    }
  }, [userIdOrSlug, userProfile?.slug, getLocalizedUrl, setLocation]);

  const followMutation = useMutation({
    mutationFn: (action: FollowAction) => apiRequest('POST', `/api/user-engagement/${action.follow ? 'follow' : 'unfollow'}/${encodeURIComponent(action.target)}`),
    onSuccess: async (_response, action) => {
      // Late responses belong only to the viewer/profile that initiated them.
      queryClient.setQueriesData<InfiniteData<ProfilePage>>({
        queryKey: [action.key[0]], predicate: query => (query.queryKey[1] as ProfileQueryKey[1] | undefined)?.viewer === action.key[1].viewer,
      }, old => old ? {
        ...old, pages: old.pages.map((page, index) => index || !page.profile ? page : { ...page, profile: {
          ...page.profile, isFollowing: action.follow,
          followersCount: typeof page.profile.followersCount === 'number'
            ? Math.max(0, page.profile.followersCount + (page.profile.isFollowing === action.follow ? 0 : action.follow ? 1 : -1)) : undefined,
        } }),
      } : old);
      if (activeIdentity.current.route === action.route && activeIdentity.current.viewer === action.key[1].viewer)
        toast({ title: action.follow ? labels.followed : labels.unfollowed });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['/api/auth/me'] }),
        queryClient.invalidateQueries({ queryKey: [action.key[0]] }),
        queryClient.invalidateQueries({ queryKey: ['/api/user/following'] }),
        queryClient.invalidateQueries({ queryKey: [`/api/user/is-following/${action.target}`] }),
      ]);
    },
    onError: (_error, action) => {
      if (activeIdentity.current.route === action.route && activeIdentity.current.viewer === action.key[1].viewer)
        toast({ title: labels.followFailed, variant: 'destructive' });
    },
  });

  const handleFollow = () => {
    if (!targetUserId || isOwnProfile || followMutation.isPending || authLoading) return;
    setShowChatHint(false);
    if (!isAuthenticated) {
      pendingFollow.current = { target: targetUserId, route: userIdOrSlug || '' };
      setShowAuthModal(true);
      return;
    }
    followMutation.mutate({ target: targetUserId, follow: !isFollowing, key: queryKey, route: userIdOrSlug || '' });
  };

  const handleAuthSuccess = () => {
    const pending = pendingFollow.current;
    pendingFollow.current = null;
    setShowAuthModal(false);
    const signedIn = queryClient.getQueryData<AuthQueryResponse>(['/api/auth/me']);
    const signedInId = signedIn?.authenticated ? signedIn.user?._id : undefined;
    if (pending && signedInId && signedInId !== pending.target && pending.route === activeIdentity.current.route)
      followMutation.mutate({ target: pending.target, follow: true, key: [endpoint, { ...queryKey[1], viewer: signedInId }], route: pending.route });
  };

  const displayName = userProfile ? communityDisplayName(userProfile, labels.anonymous) : labels.anonymous;
  const actions = publicProfileActionLabels(language, displayName);
  useBreadcrumbLastItemName(userProfile && isPublic && !unavailableError ? displayName : undefined);

  function handleLockedChat() {
    if (!isAuthenticated) {
      pendingFollow.current = null;
      setShowAuthModal(true);
      return;
    }
    setShowChatHint(visible => !visible);
  }

  if (!userIdOrSlug) return <NotFound />;

  const navigateLink = (event: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const [pathname, query] = path.split('?');
      setLocation(`${getLocalizedUrl(pathname)}${query ? `?${query}` : ''}`);
    }
  };
  const backLink = <a href={getLocalizedUrl('/users')} onClick={event => navigateLink(event, '/users')} className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm text-[#A8A8A8] transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4199]">
    <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />{labels.back}
  </a>;

  if (profileQuery.isLoading || authLoading) return <div className="min-h-[65vh] bg-[#0E0E0E] px-4 py-6 text-white sm:px-6">
    <div className="mx-auto max-w-[1206px]">
      <div role="status" className="rounded-[10px] bg-[#151515] p-3 lg:p-[30px]">
        <span className="sr-only">{labels.loading}</span>
        <div aria-hidden="true" className="flex min-h-11 animate-pulse items-center gap-3 motion-reduce:animate-none lg:gap-9">
          <div className="size-[38px] shrink-0 rounded-full bg-white/[0.07] lg:size-[97px]" />
          <div className="min-w-0 flex-1 space-y-4"><div className="h-4 w-24 rounded bg-white/[0.05]" /><div className="h-8 w-3/4 rounded bg-white/[0.07]" /></div>
        </div>
      </div>
    </div>
  </div>;

  const blockingError = profileQuery.isError && (!profileQuery.isFetchNextPageError || unavailableError);
  if (blockingError || !userProfile || !isPublic) {
    const unavailable = unavailableError || (!blockingError && (!userProfile || !isPublic));
    return <div className="min-h-[65vh] bg-[#0E0E0E] px-4 py-6 text-white sm:px-6"><div className="mx-auto max-w-6xl">{backLink}
      <section className="mt-5 rounded-3xl border border-white/[0.08] bg-[#171717] px-5 py-14 text-center" aria-live="polite">
        <LockKeyhole aria-hidden="true" className="mx-auto mb-5 h-9 w-9 text-[#FF4199]" />
        <h1 className="text-2xl font-bold">{unavailable ? labels.unavailable : labels.error}</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#A8A8A8]">{unavailable ? labels.unavailableBody : labels.errorBody}</p>
        {!unavailable && <Button onClick={() => void profileQuery.refetch()} disabled={profileQuery.isFetching} className="mt-6 min-h-11 bg-[#FF4199] text-black hover:bg-[#ff6aae]"><RefreshCw className="me-2 h-4 w-4" aria-hidden="true" />{labels.retry}</Button>}
      </section>
    </div></div>;
  }

  const favoriteCount = profileQuery.data?.pages.at(-1)?.total ?? userProfile.favoriteStationsCount;
  const listeningLabel = getProfileSettingsCopy(language, localeTranslations).listening;
  const listeningTime = showStatistics ? profileListeningTime(userProfile.totalListeningMinutes, language) : '';
  const preference = publicProfilePreferenceLabels(language);
  const heardGenre = isAuthenticated && showStatistics ? userProfile.listeningStats?.topRecentGenre : undefined;
  const favoriteGenre = showStatistics && showFavorites ? userProfile.listeningStats?.favoriteGenres?.[0]?.genre : undefined;
  const preferredGenre = heardGenre || favoriteGenre;
  const genreSummary = preferredGenre ? (heardGenre ? preference.listening : preference.favorite)
    .replace('{genre}', () => genreDisplayName({ slug: preferredGenre }, language)) : undefined;
  const stationCountLabel = communityLabels(language, localeTranslations).radios;
  const bio = userProfile.bio?.trim();
  const canChat = viewer !== 'anonymous' && isFollowing && !!targetUserId && /^[a-f0-9]{24}$/i.test(targetUserId);
  const chatSearch = `?partner=${encodeURIComponent(targetUserId || '')}`;
  const chatPath = `/profile/messages${chatSearch}`;
  const chatIcon = <span key={targetUserId} aria-hidden="true" data-active={canChat}
    className={`profile-chat-invitation block size-8 shrink-0 [mask:url(/icons/profile/messages.svg)_center/contain_no-repeat] sm:size-9 lg:size-10 ${canChat ? 'bg-[#FF4199]' : 'bg-[#AAAAAA]'}`} />;
  const profileUrl = `${typeof window === 'undefined' ? 'https://themegaradio.com' : window.location.origin}${getLocalizedUrl(`/users/${encodeURIComponent(userProfile.slug || userIdOrSlug)}`)}`;
  return <div className="min-h-[65vh] bg-[#0E0E0E] text-white" dir={language === 'ar' || language === 'he' ? 'rtl' : 'ltr'}>
    <div className={`${summaryContainer} pb-[60px] pt-5 lg:pb-[70px] lg:pt-[30px]`}>
      <section aria-labelledby="public-profile-name" className="relative flex min-h-[58px] items-center gap-2 rounded-[4px] bg-[#151515] px-3 py-[7px] sm:gap-4 lg:min-h-[155px] lg:gap-[35px] lg:rounded-[10px] lg:px-[30px] lg:py-[29px]">
        <PublicProfileAvatar key={targetUserId} profile={userProfile} name={displayName} size={97} figmaFallback preview={publicProfilePhotoLabels(language)} className="!size-[38px] shrink-0 lg:!size-[97px]" />
        <div className="min-w-0 flex-1">
          <h1 id="public-profile-name" dir="auto" title={displayName} className="truncate text-sm font-bold leading-5 lg:text-2xl lg:leading-8">{displayName}</h1>
          {showStatistics && <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] leading-4 text-[#A3A3A3] lg:text-base lg:leading-5">
            <p className="truncate">{profileNumber(userProfile.followersCount, language)} {language === 'tr' ? 'takipçi' : labels.followers}</p>
            {listeningTime && <p className="inline-flex max-w-full items-center gap-1.5" title={`${listeningLabel} · ${listeningTime}`}>
              <Headphones aria-hidden="true" className="size-4 shrink-0 text-[#FF4199]" />
              <span className="sr-only lg:not-sr-only">{listeningLabel}</span>
              <bdi className="font-medium text-white">{listeningTime}</bdi>
            </p>}
          </div>}
        </div>
        <div className="flex shrink-0 items-center sm:gap-1">
          <ProfileShare key={profileUrl} url={profileUrl} labels={labels} triggerClass={`${iconButton} hover:bg-white/10`} />
          {isOwnProfile ? <Button asChild className="min-h-11 rounded-[4px] bg-[#FF4199] px-2 text-xs font-bold text-white hover:bg-[#e92c83] sm:px-4 lg:text-sm"><a href={getLocalizedUrl('/profile/settings')} onClick={event => navigateLink(event, '/profile/settings')}>{labels.edit}</a></Button>
            : <>
              <div className="relative">
                {canChat ? <a href={`${getLocalizedUrl('/profile/messages')}${chatSearch}`} onClick={event => navigateLink(event, chatPath)}
                  className={`${iconButton} hover:bg-white/10`} aria-label={actions.message} title={actions.message}>{chatIcon}</a>
                  : <button type="button" className={`${iconButton} hover:bg-white/10`} aria-label={actions.message} aria-expanded={isAuthenticated ? showChatHint : undefined}
                    aria-controls={isAuthenticated && showChatHint ? 'profile-follow-to-message' : undefined} onClick={handleLockedChat}
                    onKeyDown={event => { if (event.key === 'Escape') setShowChatHint(false); }}>{chatIcon}</button>}
                {isAuthenticated && showChatHint && !canChat && <p id="profile-follow-to-message" role="status" className="absolute end-0 top-full z-20 mt-1 w-48 rounded-md bg-black px-3 py-2 text-center text-xs leading-5 text-white shadow-lg">{actions.followToMessage}</p>}
              </div>
              <Button type="button" onClick={handleFollow} aria-label={isFollowing ? labels.unfollow : labels.follow} aria-pressed={isFollowing} disabled={followMutation.isPending || authLoading || !targetUserId}
                className={`min-h-11 max-w-[105px] rounded-[4px] px-2 py-1 text-center text-[12px] font-bold leading-tight text-white lg:w-[121px] lg:max-w-none lg:px-3 lg:text-sm ${isFollowing ? 'border border-[#FF4199]/50 bg-[#34202D] hover:bg-[#48263a]' : 'bg-[#FF4199] hover:bg-[#e92c83]'}`}>
                {followMutation.isPending ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <span className="truncate">{isFollowing ? labels.following : labels.follow}</span>}
              </Button>
            </>}
        </div>
      </section>
      <section className="mt-4 lg:mt-[35px]" aria-labelledby="public-profile-favorites">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 lg:mb-[30px]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <h2 id="public-profile-favorites" className="break-words text-sm font-bold leading-5 lg:text-[22px] lg:leading-7">{actions.favoritesTitle}</h2>
              {showFavorites && showStatistics && typeof favoriteCount === 'number' && <span className="whitespace-nowrap rounded bg-[#262626] px-2 text-[12px] leading-5 text-[#C9C9C9]"><span>{profileNumber(favoriteCount, language)}</span> {stationCountLabel}</span>}
            </div>
            {genreSummary && <p className="mt-0.5 text-xs leading-5 text-[#A3A3A3] lg:text-base">{genreSummary}</p>}
            {bio && <p dir="auto" className="mt-0.5 whitespace-pre-line break-words text-xs leading-5 text-[#A3A3A3] [overflow-wrap:anywhere] lg:text-base">{bio}</p>}
          </div>
          {showFavorites && (favoriteStations.length > 0 || sort !== 'newest') && <div className="flex shrink-0 items-center gap-1">
            <Select value={sort} onValueChange={(value: Sort) => setSort(value)}>
              <SelectTrigger aria-label={preference.sort} className="h-11 w-auto gap-1 border-0 bg-transparent text-sm font-medium text-white [&>svg]:hidden [&[data-state=open]>img]:rotate-180"><SelectValue /><img src="/icons/profile/sort-arrow.svg" alt="" width={24} height={24} className="shrink-0 transition-transform motion-reduce:transition-none" /></SelectTrigger>
              <SelectContent align="end" className="min-w-[138px] rounded-lg border-white/10 bg-black text-white">
                <SelectItem className="focus:bg-white/10 focus:text-white hover:bg-white/10" value="newest">{actions.newest}</SelectItem>
                <SelectItem className="focus:bg-white/10 focus:text-white hover:bg-white/10" value="name">A–Z</SelectItem>
                <SelectItem className="focus:bg-white/10 focus:text-white hover:bg-white/10" value="name-desc">Z–A</SelectItem>
              </SelectContent>
            </Select>
            <div className="hidden items-center md:flex">
              <button type="button" aria-label={actions.grid} title={actions.grid} aria-pressed={!listView} className={`${iconButton} text-[#868686] aria-pressed:text-[#FF4199]`} onClick={() => setListView(false)}><ViewIcon /></button>
              <button type="button" aria-label={actions.list} title={actions.list} aria-pressed={listView} className={`${iconButton} text-[#868686] aria-pressed:text-[#FF4199]`} onClick={() => setListView(true)}><ViewIcon list /></button>
            </div>
          </div>}
        </div>
        {!showFavorites ? <div className="rounded-[10px] bg-[#151515] p-8 text-center text-[#A8A8A8]"><LockKeyhole aria-hidden="true" className="mx-auto mb-3 size-7" />{labels.favoritesPrivate}</div>
          : favoriteStations.length > 0 || profileQuery.hasNextPage ? <>
            <div className={`grid min-w-0 grid-cols-1 gap-4 lg:gap-5 ${listView ? '' : 'md:grid-cols-2 lg:grid-cols-3'}`}>
              {favoriteStations.map(station => <StationCard key={station._id} station={station} variant="profile" headingLevel={3} />)}
            </div>
            {profileQuery.isFetchNextPageError && <p role="alert" className="mt-6 text-center text-sm text-[#FF8BC1]">{labels.moreError}</p>}
            {profileQuery.hasNextPage && <div className="mt-8 text-center lg:mt-[54px]"><Button onClick={() => void profileQuery.fetchNextPage()} disabled={profileQuery.isFetching} className="min-h-11 max-w-full whitespace-normal rounded-full bg-white/20 px-[21px] py-3 text-sm font-bold text-white hover:bg-white/30">
              {profileQuery.isFetchingNextPage && <Loader2 aria-hidden="true" className="me-2 h-4 w-4 animate-spin motion-reduce:animate-none" />}
              {profileQuery.isFetchingNextPage ? labels.loadingMore : profileQuery.isFetchNextPageError ? labels.retry : labels.more}
            </Button></div>}
          </> : <div className="rounded-[10px] bg-[#151515] px-5 py-12 text-center sm:py-16">
            <Heart aria-hidden="true" className="mx-auto mb-5 size-8 text-[#666]" /><h3 className="text-lg font-medium">{labels.empty}</h3>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#A8A8A8]">{labels.emptyBody}</p>
            <a href={getLocalizedUrl('/radios')} onClick={event => navigateLink(event, '/radios')} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-[#FF7BB8] hover:text-[#FFA2CF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4199]">{labels.discover}<ArrowUpRight aria-hidden="true" className="size-4" /></a>
          </div>}
      </section>
    </div>
    <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} onSuccess={handleAuthSuccess} />
  </div>;
}
