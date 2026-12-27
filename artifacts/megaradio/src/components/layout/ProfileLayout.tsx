import { useAuth } from "@/hooks/useAuth";
import { logoutAccount } from '@/lib/logout';
import { toast } from '@/hooks/use-toast';
import { useLocation } from "wouter";
import { useState, useEffect, startTransition } from "react";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { useQueryClient } from "@tanstack/react-query";
import { useUnreadMessageCount } from '@/hooks/useUnreadMessageCount';
import { useTranslation } from '@/hooks/useTranslation';
import { getProfileNavCopy } from '@/lib/profile-nav-copy';
import { PROFILE_CONTENT_INSET, hasProfileContentBreadcrumbs } from '@/lib/profile-layout';
import { ProfileNavIcon } from './profile-nav-icon';
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

function NavLink({ href, children, isActive, compact, label }: {
  href: string;
  children: React.ReactNode;
  isActive: boolean;
  compact: boolean;
  label: string;
}) {
  const [, navigate] = useLocation();
  return (
    <a
      href={href}
      aria-current={isActive ? 'page' : undefined}
      title={compact ? label : undefined}
      onClick={(e) => {
        e.preventDefault();
        startTransition(() => { navigate(href); });
      }}
      className={`group relative flex min-h-[45px] cursor-pointer items-center rounded-[5px] py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199] ${compact ? 'justify-center px-0' : 'px-5'} ${isActive ? 'bg-[#2D2D2D]' : ''}`}
    >
      {children}
    </a>
  );
}

interface ProfileLayoutProps {
  children: React.ReactNode;
}

export default function ProfileLayout({ children }: ProfileLayoutProps) {
  const { user } = useAuth();
  const { language, localeTranslations } = useTranslation();
  const navCopy = getProfileNavCopy(language);
  const englishNav = getProfileNavCopy('en');
  const navLabel = (key: string, name: keyof typeof navCopy) => {
    const value = localeTranslations?.[key]?.trim();
    return value && !(language !== 'en' && value === englishNav[name]) ? value : navCopy[name];
  };
  const { getLocalizedUrl, englishPath } = useSeoRouting();
  const profilePath = englishPath.replace(/\/$/, '');
  const isMessagesPage = profilePath === '/profile/messages' || profilePath.startsWith('/profile/messages/');
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { if (!isMessagesPage) setExpanded(false); }, [isMessagesPage]);
  const compact = isMessagesPage && !expanded;
  const toggleLabel = compact ? navCopy.expand : navCopy.collapse;
  const itemLabelClass = compact ? 'sr-only' : 'text-base font-bold';
  const usesDesignGutter = /^\/profile\/(favorites|discover|settings)$/.test(profilePath);
  const contentSpacing = hasProfileContentBreadcrumbs(profilePath) ? 'pt-5 pb-8' : 'py-8';
  const [location] = useLocation();

  const queryClient = useQueryClient();

  // Preload all profile sub-pages when ProfileLayout first mounts.
  // This prevents the React 18 "suspended during synchronous input" warning
  // that occurs when lazy-loaded components haven't been fetched yet at click time.
  useEffect(() => {
    Promise.allSettled([
      import("@/pages/messages"),
      import("@/pages/favorites"),
      import("@/pages/profile-discover"),
      import("@/pages/profile-settings"),
      import("@/pages/profile-connections"),
      import("@/pages/notifications-view"),
    ]);

    // Prefetch global stations so Discover page shows data instantly.
    // The backend serves this from an in-memory precomputed cache (warm since
    // the 4h cron), so the fetch is fast. staleTime matches the Discover page
    // so TanStack Query reuses this cache entry when the user navigates there.
    queryClient.prefetchQuery({
      queryKey: ["/api/stations/global-100"],
      queryFn: async () => {
        const res = await fetch("/api/stations/precomputed?countryName=global&page=1&limit=100&slim=1", {
          credentials: "include",
        });
        if (!res.ok) return [];
        const result = await res.json();
        return result.data || [];
      },
      staleTime: 7 * 24 * 60 * 60 * 1000,
    });
  }, [queryClient]);

  const unreadCount = useUnreadMessageCount(user?._id || (user as { id?: string } | null)?.id || '');

  // Get clean path for comparison
  const isActive = (path: string) => {
    const currentPath = location.split(/[?#]/)[0].replace(/\/$/, '');
    const targetPath = path.replace(/\/$/, '');
    return currentPath === targetPath || currentPath.startsWith(`${targetPath}/`);
  };

  return (
    <div data-layout="user" className={`text-white bg-[#0E0E0E] ${isMessagesPage ? 'h-full min-h-0' : 'min-h-full'}`}>
      {/* NO HEADER HERE - RadioHeader is provided by PlayerWrapper in App.tsx for ALL pages */}

      <div className={`text-white ${isMessagesPage ? 'h-full min-h-0' : ''}`}>
        <nav id="profile-sidebar" aria-label={navCopy.profile}
          className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:top-[90px] lg:z-10 lg:flex lg:flex-col lg:bg-[#151515] xl:top-[105px] ${compact ? 'lg:w-[72px]' : 'lg:w-[250px]'} ${isMessagesPage ? 'motion-safe:transition-[width] motion-safe:duration-200' : ''}`}>
          <div className={`flex h-full flex-col justify-between overflow-y-auto ${compact ? 'px-3' : 'px-[30px]'}`}>
            <div className={`space-y-[14px] ${isMessagesPage ? 'pt-4' : 'pt-7'}`}>
              {isMessagesPage && (
                <button type="button" aria-expanded={expanded} aria-controls="profile-sidebar"
                  aria-label={toggleLabel} title={toggleLabel} onClick={() => setExpanded(value => !value)}
                  className={`flex min-h-[45px] w-full items-center rounded-[5px] text-white hover:bg-[#2D2D2D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199] ${compact ? 'justify-center' : 'px-5'}`}>
                  {compact ? <PanelLeftOpen size={22} aria-hidden="true" /> : <PanelLeftClose size={22} className="mx-px shrink-0" aria-hidden="true" />}
                </button>
              )}
              <NavLink href={getLocalizedUrl("/profile/favorites")} isActive={isActive(getLocalizedUrl("/profile/favorites"))}
                compact={compact} label={navLabel('nav_your_favorites', 'favorites')}>
                <ProfileNavIcon name="favorites" compact={compact} />
                <span className={itemLabelClass}>{navLabel('nav_your_favorites', 'favorites')}</span>
              </NavLink>

              <NavLink href={getLocalizedUrl("/profile/discover")} isActive={isActive(getLocalizedUrl("/profile/discover"))}
                compact={compact} label={navLabel('user_menu_discover', 'discover')}>
                <ProfileNavIcon name="discover" compact={compact} />
                <span className={itemLabelClass}>{navLabel('user_menu_discover', 'discover')}</span>
              </NavLink>

              <NavLink href={getLocalizedUrl("/profile/settings")} isActive={isActive(getLocalizedUrl("/profile/settings")) || ["/profile/followers", "/profile/following"].includes(profilePath)}
                compact={compact} label={navLabel('user_menu_profile', 'profile')}>
                <ProfileNavIcon name="profile" compact={compact} />
                <span className={itemLabelClass}>{navLabel('user_menu_profile', 'profile')}</span>
              </NavLink>

              <NavLink href={getLocalizedUrl("/profile/messages")} isActive={isActive(getLocalizedUrl("/profile/messages"))}
                compact={compact} label={navLabel('messages', 'messages')}>
                <ProfileNavIcon name="messages" compact={compact} />
                <span className={`${itemLabelClass} flex-1`}>{navLabel('messages', 'messages')}</span>
                {unreadCount > 0 && (
                  <span className={`min-w-[18px] rounded-full bg-[#FF4199] px-1.5 py-0.5 text-center text-[12px] font-bold text-white ${compact ? 'absolute end-0 top-0 text-[10px]' : ''}`}>
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </NavLink>
            </div>

            <div className="mb-4 space-y-5">
              <NavLink href={getLocalizedUrl("/feedback")} isActive={isActive(getLocalizedUrl("/feedback"))}
                compact={compact} label={navLabel('feedback', 'feedback')}>
                <ProfileNavIcon name="feedback" compact={compact} />
                <span className={itemLabelClass}>{navLabel('feedback', 'feedback')}</span>
              </NavLink>

              <button type="button" title={compact ? navLabel('nav_logout', 'logout') : undefined}
                onClick={() => {
                  logoutAccount()
                    .then(() => {
                      window.location.href = getLocalizedUrl('/');
                    })
                    .catch(() => {
                      toast({ title: 'Logout failed. Please try again.', variant: 'destructive' });
                    });
                }}
                className={`flex min-h-[45px] w-full cursor-pointer items-center rounded py-3 text-left ${compact ? 'justify-center px-0' : 'px-5'}`}
              >
                <ProfileNavIcon name="logout" compact={compact} />
                <span className={itemLabelClass}>{navLabel('nav_logout', 'logout')}</span>
              </button>
            </div>
          </div>
        </nav>

        {/* Main Content Area - full width with sidebar offset */}
        <div className={`relative w-full ${isMessagesPage ? 'h-full min-h-0' : ''}`}>
          <div className={`w-full bg-[#0E0E0E] ${isMessagesPage ? `h-full min-h-0 motion-safe:transition-[padding-left] motion-safe:duration-200 ${compact ? 'lg:pl-[72px]' : 'lg:pl-[250px]'}` : ''}`}>
            <div className={isMessagesPage ? 'h-full min-h-0' : `${PROFILE_CONTENT_INSET} ${contentSpacing} ${usesDesignGutter ? 'max-md:!px-5' : ''} ${profilePath === '/profile/favorites' ? 'max-md:!pt-3' : ''}`}>
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
