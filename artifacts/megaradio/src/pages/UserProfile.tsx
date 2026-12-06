import { useParams, useLocation } from 'wouter';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, Headphones, Heart, Loader2, LockKeyhole, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import StationCard from '@/components/ui/station-card';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Arrow as PopoverArrow } from '@radix-ui/react-popover';
import AuthModal from '@/components/auth/auth-modal';
import { ProfileShare } from '@/components/profile-share';
import { ProfileSocialLinksRow } from '@/components/profile-social-links';
import { StationViewIcon } from '@/components/ui/station-view-icon';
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
import type { ProfileSocialLinks } from '@workspace/seo-shared/profile-social-links';
import './public-profile.css';

interface UserProfileData extends CommunityProfile {
  isPublic?: boolean;
  isPremium?: boolean;
  socialLinks?: ProfileSocialLinks;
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
const profileCard = 'relative flex min-h-[58px] items-center gap-x-2.5 gap-y-3 rounded-[4px] bg-[#151515] px-3 py-[7px] sm:gap-4 lg:min-h-[155px] lg:gap-[35px] lg:rounded-[10px] lg:px-[30px] lg:py-[29px]';
const profileAvatar = '!size-[38px] shrink-0 lg:!size-[97px]';
const profileTitle = 'text-sm font-bold leading-5 lg:text-2xl lg:leading-8';
const profileAction = 'min-h-11 rounded-[4px] bg-[#FF4199] text-xs font-bold text-white hover:bg-[#e92c83] focus-visible:ring-[#FF4199] lg:text-sm';
const iconControl = 'inline-flex shrink-0 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199]';
const iconButton = `${iconControl} size-11`;
const profileActionButton = `${iconControl} h-11 w-8 transition-colors lg:w-11 lg:border lg:border-white/10 lg:bg-[#202020] lg:hover:border-white/25 lg:hover:bg-[#292929]`;
const compactProfileButton = 'group h-11 max-w-[96px] shrink-0 rounded-[4px] p-0 text-xs font-medium text-white hover:bg-transparent focus-visible:ring-[#FF4199] lg:h-[45px] lg:max-w-none lg:text-sm lg:font-bold';
const compactProfileLabel = 'inline-flex h-[22px] min-w-[50px] max-w-full items-center justify-center rounded-[4px] px-1.5 leading-none lg:h-[45px] lg:px-3';
const filledProfileLabel = 'bg-[#FF4199] group-hover:bg-[#e92c83]';

function replayChatInvitation(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return;
  const icon = event.currentTarget.querySelector('.profile-chat-invitation');
  for (const animation of icon?.getAnimations?.() ?? []) {
    animation.currentTime = 0;
    animation.play();
  }
}

export default function UserProfile() {
  const params = useParams<{ idOrSlug: string; id: string }>();
  const [location, setLocation] = useLocation();
  const { cleanPath, getLocalizedUrl } = useSeoRouting();
  const queryClient = useQueryClient();
  const { language, localeTranslations } = useTranslation();
  const labels = publicProfileLabels(language, localeTranslations);
  const { user: currentUser, isAuthenticated, isLoading: authLoading } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [sort, setSort] = useState<Sort>('newest');
  const [listView, setListView] = useState(false);
  const [showChatHint, setShowChatHint] = useState(false);
  const [followFeedback, setFollowFeedback] = useState<{ message: string; error: boolean } | null>(null);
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

  useEffect(() => {
    setShowChatHint(false);
    setFollowFeedback(null);
  }, [userIdOrSlug, viewer]);
  useEffect(() => {
    if (!followFeedback) return;
    const timer = window.setTimeout(() => setFollowFeedback(null), followFeedback.error ? 9000 : 7000);
    return () => window.clearTimeout(timer);
  }, [followFeedback]);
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
      const visibility = result?.profile?.isPublic ?? result?.profile?.isPublicProfile;
      if (!result || (context.pageParam === 1 && (typeof visibility !== 'boolean' || (visibility && !result.profile?._id)))) {
        throw new Error('Invalid public profile response');
      }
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
  const visibility = userProfile?.isPublic ?? userProfile?.isPublicProfile;
  const accessDenied = /^(403|404):/.test(profileQuery.error?.message ?? '');
  const unauthorized = /^401:/.test(profileQuery.error?.message ?? '');
  const unavailable = accessDenied || visibility === false;
  const canShowProfile = visibility === true && !accessDenied && !unauthorized;
  const targetUserId = userProfile?._id;
  const isOwnProfile = !!targetUserId && viewer === targetUserId;
  const showFavorites = canShowProfile && userProfile?.privacy?.showFavorites !== false;
  const showStatistics = canShowProfile && userProfile?.privacy?.showStatistics !== false;
  const favoriteStations = showFavorites ? [...new Map((profileQuery.data?.pages.flatMap(page => page.favorites) || [])
    .filter(station => typeof station?._id === 'string' && !isExplicitlyFailedStation(station)).map(station => [station._id, station])).values()] : [];
  const isFollowing = isAuthenticated && (typeof userProfile?.isFollowing === 'boolean' ? userProfile.isFollowing
    : !!(currentUser as typeof currentUser & { following?: string[] })?.following?.includes(targetUserId || ''));

  // Replace ID aliases without adding another history entry or remounting audio.
  useEffect(() => {
    if (canShowProfile && /^[0-9a-f]{24}$/i.test(userIdOrSlug || '') && userProfile?.slug && userProfile.slug !== userIdOrSlug) {
      setLocation(getLocalizedUrl(`/users/${encodeURIComponent(userProfile.slug)}`), { replace: true });
    }
  }, [canShowProfile, userIdOrSlug, userProfile?.slug, getLocalizedUrl, setLocation]);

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
        setFollowFeedback({ message: action.follow ? labels.followed : labels.unfollowed, error: false });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['/api/auth/me'] }),
        queryClient.invalidateQueries({ queryKey: [action.key[0]] }),
        queryClient.invalidateQueries({ queryKey: ['/api/user/following'] }),
        queryClient.invalidateQueries({ queryKey: [`/api/user/is-following/${action.target}`] }),
      ]);
    },
    onError: (_error, action) => {
      if (activeIdentity.current.route === action.route && activeIdentity.current.viewer === action.key[1].viewer)
        setFollowFeedback({ message: labels.followFailed, error: true });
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

  const profileName = userProfile ? communityDisplayName(userProfile, labels.anonymous) : labels.anonymous;
  const actions = publicProfileActionLabels(language, profileName);
  useBreadcrumbLastItemName(canShowProfile ? profileName : undefined);

  function handleLockedChat() {
    pendingFollow.current = null;
    setShowAuthModal(true);
  }

  if (!userIdOrSlug) return <NotFound />;

  const navigateLink = (event: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const [pathname, query] = path.split('?');
      setLocation(`${getLocalizedUrl(pathname)}${query ? `?${query}` : ''}`);
    }
  };
  const direction = language === 'ar' || language === 'he' ? 'rtl' : 'ltr';

  if (authLoading || (profileQuery.isPending && profileQuery.fetchStatus !== 'paused')) return <div className="min-h-[65vh] bg-[#0E0E0E] text-white" dir={direction}>
    <div className={`${summaryContainer} pt-5 lg:pt-[30px]`}>
      <div role="status" className={profileCard}>
        <span className="sr-only">{labels.loading}</span>
        <div aria-hidden="true" className={`${profileAvatar} rounded-full bg-white/[0.07] motion-safe:animate-pulse`} />
        <div aria-hidden="true" className="min-w-0 flex-1 space-y-2 motion-safe:animate-pulse">
          <div className="h-4 w-28 max-w-full rounded bg-white/[0.07]" />
          <div className="h-3 w-20 max-w-full rounded bg-white/[0.05]" />
        </div>
      </div>
    </div>
  </div>;

  if (!userProfile || !canShowProfile) {
    return <div className="min-h-[65vh] bg-[#0E0E0E] text-white" dir={direction}>
      <div className={`${summaryContainer} pb-[60px] pt-5 lg:pb-[70px] lg:pt-[30px]`}>
        <section className={`${profileCard} flex-wrap min-[480px]:flex-nowrap`} aria-labelledby="public-profile-status" aria-live="polite">
          <span aria-hidden="true" className="flex shrink-0">
            <PublicProfileAvatar profile={{}} name="" size={97} figmaFallback className={profileAvatar} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 id="public-profile-status" className={profileTitle}>{unavailable ? labels.unavailable : labels.error}</h1>
            <p className="mt-1 text-xs leading-5 text-[#A3A3A3] lg:text-base">{unavailable ? labels.unavailableBody : labels.errorBody}</p>
          </div>
          <div className="flex w-full shrink-0 justify-end min-[480px]:w-auto">
            {unavailable
              ? <Button asChild className={profileAction}><a href={getLocalizedUrl('/users')} onClick={event => navigateLink(event, '/users')}>
                <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />{labels.back}
              </a></Button>
              : <Button onClick={() => void profileQuery.refetch()} disabled={profileQuery.isFetching} className={profileAction}>
                <RefreshCw aria-hidden="true" className="size-4" />{labels.retry}
              </Button>}
          </div>
        </section>
      </div>
    </div>;
  }

  const favoriteCount = profileQuery.data?.pages.at(-1)?.total ?? userProfile.favoriteStationsCount;
  const isPremium = userProfile.isPremium === true;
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
  const sortLabels: Record<Sort, string> = { newest: actions.newest, name: 'A–Z', 'name-desc': 'Z–A' };
  const chatIcon = <span key={targetUserId} aria-hidden="true" data-active={canChat}
    className={`profile-chat-invitation block size-5 shrink-0 [mask:url(/icons/profile/messages.svg)_center/contain_no-repeat] lg:size-7 ${canChat ? 'bg-[#FF4199]' : 'bg-[#AAAAAA]'}`} />;
  const profileUrl = `${typeof window === 'undefined' ? 'https://themegaradio.com' : window.location.origin}${getLocalizedUrl(`/users/${encodeURIComponent(userProfile.slug || userIdOrSlug)}`)}`;
  return <div className="min-h-[65vh] bg-[#0E0E0E] text-white" dir={direction}>
    <div className={`${summaryContainer} pb-[60px] pt-5 lg:pb-[70px] lg:pt-[30px]`}>
      <section aria-labelledby="public-profile-name" className={`${profileCard} max-sm:gap-x-0 max-[375px]:flex-wrap max-[375px]:gap-y-0 ${isPremium ? 'max-lg:mt-1 max-lg:rounded-ss-none' : ''} ${listeningTime ? 'max-lg:mb-6 max-lg:rounded-ee-none' : ''}`}>
        <PublicProfileAvatar key={targetUserId} profile={userProfile} name={profileName} size={97} figmaFallback preview={publicProfilePhotoLabels(language)} className={profileAvatar} />
        <div className="flex min-h-11 min-w-0 flex-1 flex-col justify-center max-sm:ms-2.5 lg:min-h-[58px]">
          {isPremium && <span className="pointer-events-none self-start max-lg:absolute max-lg:bottom-[calc(100%-1px)] max-lg:start-0 max-lg:rounded-t-[5px] max-lg:bg-[linear-gradient(140deg,#FFB989,#FE8B22_55%,#FE6422)] max-lg:px-2.5 lg:mb-1">
            <span className="block text-[10px] font-bold uppercase leading-5 tracking-wide text-[#24130C] lg:hidden">Premium</span>
            <img src="/images/premium/profile-badge.svg" alt="Premium" width={53} height={16} className="hidden h-[26px] w-auto lg:block" />
          </span>}
          <h1 id="public-profile-name" dir="auto" title={profileName} className={`${profileTitle} truncate`}>{profileName}</h1>
          {showStatistics && <div className="mt-0.5 flex flex-col items-start text-xs leading-4 text-[#A3A3A3] lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-4 lg:gap-y-1 lg:text-base lg:leading-5">
            <p className="truncate">{profileNumber(userProfile.followersCount, language)} {language === 'tr' ? 'takipçi' : labels.followers}</p>
            {listeningTime && <p className="inline-flex max-w-full items-center gap-1 max-lg:absolute max-lg:end-0 max-lg:top-full max-lg:h-6 max-lg:rounded-b-[5px] max-lg:bg-[#151515] max-lg:px-2.5 lg:gap-1.5" title={`${listeningLabel} · ${listeningTime}`}>
              <Headphones aria-hidden="true" className="size-3 shrink-0 text-[#FF4199] lg:size-4" />
              <span className="sr-only lg:not-sr-only">{listeningLabel}</span>
              <bdi className="font-medium text-white max-lg:truncate max-lg:tabular-nums">{listeningTime}</bdi>
            </p>}
          </div>}
        </div>
        <div className="flex shrink-0 items-center max-[375px]:basis-full max-[375px]:justify-end lg:gap-4">
          <ProfileShare key={profileUrl} url={profileUrl} labels={labels} triggerClass={profileActionButton} />
          {isOwnProfile ? <Button asChild variant="ghost" className={compactProfileButton}>
            <a href={getLocalizedUrl('/profile/settings')} aria-label={labels.edit} onClick={event => navigateLink(event, '/profile/settings')}>
              <span className={`${compactProfileLabel} ${filledProfileLabel}`}><span className="truncate">{labels.edit}</span></span>
            </a>
          </Button>
            : <>
              {canChat ? <a href={`${getLocalizedUrl('/profile/messages')}${chatSearch}`} onClick={event => navigateLink(event, chatPath)}
                className={profileActionButton} aria-label={actions.message} onPointerEnter={replayChatInvitation}>{chatIcon}</a>
                : !isAuthenticated ? <button type="button" className={profileActionButton} aria-label={actions.message}
                  onClick={handleLockedChat} onPointerEnter={replayChatInvitation}>{chatIcon}</button>
                : <Popover open={showChatHint} onOpenChange={setShowChatHint}>
                  <PopoverTrigger type="button" className={profileActionButton} aria-label={actions.message} aria-haspopup={false}
                    onPointerEnter={replayChatInvitation}>{chatIcon}</PopoverTrigger>
                  <PopoverContent role="status" side="top" collisionPadding={12}
                    onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
                    className="w-48 max-w-[calc(100vw-24px)] rounded-[5px] border-0 bg-black px-3 py-2 text-center text-xs leading-5 text-white shadow-lg motion-reduce:animate-none">
                    {actions.followToMessage}
                    <PopoverArrow width={12} height={8} className="fill-black" aria-hidden="true" />
                  </PopoverContent>
                </Popover>}
              <Button type="button" variant="ghost" onClick={handleFollow} aria-label={isFollowing ? labels.unfollow : labels.follow} aria-pressed={isFollowing}
                disabled={followMutation.isPending || authLoading || !targetUserId} className={`${compactProfileButton} max-lg:ms-[7px] lg:w-[121px]`}>
                <span className={`${compactProfileLabel} w-full ${isFollowing ? 'border border-[#FF4199]/50 bg-[#34202D] group-hover:bg-[#48263a]' : filledProfileLabel}`}>
                  {followMutation.isPending ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <span className="truncate">{isFollowing ? labels.following : labels.follow}</span>}
                </span>
              </Button>
            </>}
        </div>
      </section>
      {userProfile.socialLinks && <ProfileSocialLinksRow links={userProfile.socialLinks} language={language} />}
      {followFeedback && <div role={followFeedback.error ? 'alert' : 'status'} className="public-profile-feedback">
        {followFeedback.message}
      </div>}
      <section className="mt-4 lg:mt-[35px]" aria-labelledby="public-profile-favorites">
        <div className="mb-5 flex items-start justify-between gap-x-2 max-[375px]:flex-col max-[375px]:gap-y-1 lg:mb-[30px] lg:gap-x-4">
          <div className="min-w-0 flex-1 max-[375px]:w-full">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <h2 id="public-profile-favorites" className="text-sm font-bold leading-5 [overflow-wrap:anywhere] lg:text-[22px] lg:leading-7">{actions.favoritesTitle}</h2>
              {showFavorites && showStatistics && typeof favoriteCount === 'number' && <span className="whitespace-nowrap rounded bg-[#262626] px-2 text-[12px] leading-5 text-[#C9C9C9]"><span>{profileNumber(favoriteCount, language)}</span> {stationCountLabel}</span>}
            </div>
            {genreSummary && <p className="mt-0.5 break-words text-xs leading-5 text-[#A3A3A3] lg:text-base">{genreSummary}</p>}
            {bio && <p dir="auto" className="mt-0.5 whitespace-pre-line break-words text-xs leading-5 text-[#A3A3A3] [overflow-wrap:anywhere] lg:text-base">{bio}</p>}
          </div>
          {showFavorites && (favoriteStations.length > 0 || sort !== 'newest') && <div className="flex shrink-0 items-center gap-1 max-[375px]:self-end">
            <DropdownMenu dir={direction}>
              <DropdownMenuTrigger type="button" aria-label={`${preference.sort}, ${sortLabels[sort]}`}
                className="group inline-flex h-11 items-center gap-1 rounded ps-2 text-xs font-medium text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199] lg:gap-2.5 lg:px-3 lg:text-base">
                {sortLabels[sort]}<img src="/icons/profile/sort-arrow.svg" alt="" width={24} height={24} className="shrink-0 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" collisionPadding={20} className="min-w-[138px] rounded-lg border-0 bg-black p-2.5 text-[#c2c2c2]">
                {(Object.keys(sortLabels) as Sort[]).filter(value => value !== sort).map(value =>
                  <DropdownMenuItem key={value} onSelect={() => setSort(value)} className="min-h-8 cursor-pointer px-2 font-medium first:text-white focus:bg-white/10 focus:text-white">
                    {sortLabels[value]}
                  </DropdownMenuItem>,
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="hidden items-center lg:flex">
              <button type="button" aria-label={actions.grid} title={actions.grid} aria-pressed={!listView} className={`${iconButton} text-[#868686] aria-pressed:text-[#FF4199]`} onClick={() => setListView(false)}><StationViewIcon /></button>
              <button type="button" aria-label={actions.list} title={actions.list} aria-pressed={listView} className={`${iconButton} text-[#868686] aria-pressed:text-[#FF4199]`} onClick={() => setListView(true)}><StationViewIcon list /></button>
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
