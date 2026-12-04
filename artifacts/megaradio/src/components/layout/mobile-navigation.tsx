import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Link, useLocation } from 'wouter';
import { Radio, Users } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { useSeoRouting } from '@/hooks/useSeoRouting';

interface MobileNavigationProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  isAuthenticated: boolean;
  authLoading: boolean;
  onAddStation: () => void;
}

/** Loaded on demand. Dialog owns focus, background scroll and Escape dismissal. */
export default function MobileNavigation({ open, onOpenChange, triggerRef, isAuthenticated, authLoading, onAddStation }: MobileNavigationProps) {
  const { t, language } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const [location] = useLocation();
  const [layout, setLayout] = useState<{ menuTop?: number; closeButton?: CSSProperties }>({});

  useLayoutEffect(() => {
    if (!open) return;
    function syncLayout() {
      if (window.innerWidth >= 1280) {
        onOpenChange(false);
        return;
      }
      const trigger = triggerRef.current;
      if (!trigger) return;
      const { top, left, width, height } = trigger.getBoundingClientRect();
      setLayout({ menuTop: trigger.closest('nav')?.getBoundingClientRect().bottom, closeButton: { top, left, width, height } });
    }
    syncLayout();
    window.addEventListener('resize', syncLayout);
    return () => window.removeEventListener('resize', syncLayout);
  }, [open, onOpenChange, triggerRef]);

  const links = [
    { path: '/', label: t('nav_home', 'Home'), icon: <img alt="" src="/icons/profile/discover.svg" width={24} height={24} /> },
    { path: '/genres', label: t('nav_genres', 'Genres'), icon: <img alt="" src="/icons/header/musicnote.svg" width={32} height={32} className="max-w-none" /> },
    { path: '/users', label: t('users', 'Community'), icon: <Users size={22} /> },
  ];
  const personalLinks = [
    { path: '/profile/favorites', label: t('nav_your_favorites', 'Your Favorites'), icon: <img alt="" src="/icons/profile/favorites.svg" width={24} height={24} /> },
    { path: '/profile/settings', label: t('user_menu_profile', 'Profile'), icon: <img alt="" src="/icons/profile/profile.svg" width={24} height={24} /> },
  ];
  const itemClass = 'flex min-h-[45px] w-full min-w-0 items-center gap-4 rounded-[5px] px-5 py-2 text-start font-ubuntu text-base font-bold leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4199]';
  const renderLink = ({ path, label, icon }: typeof links[number]) => {
    const href = getLocalizedUrl(path);
    const currentPath = location.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    const targetPath = href.replace(/\/+$/, '') || '/';
    const active = currentPath === targetPath || (path !== '/' && currentPath.startsWith(`${targetPath}/`));
    return (
      <Link key={path} href={href} onClick={() => onOpenChange(false)} aria-current={active ? 'page' : undefined}
        className={`${itemClass} ${active ? 'bg-[#2D2D2D]' : 'hover:bg-[#242424]'}`}>
        <span className="flex size-6 shrink-0 items-center justify-center" aria-hidden="true">{icon}</span>
        <span className="min-w-0 flex-1 break-words">{label}</span>
      </Link>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-x-0 bottom-0 top-[70px] z-[9998] bg-black/65 md:top-[80px] lg:top-[90px]" style={{ top: layout.menuTop }} data-testid="mobile-navigation-backdrop" />
        <Dialog.Content id="mobile-navigation" aria-describedby={undefined}
          onCloseAutoFocus={event => { event.preventDefault(); triggerRef.current?.focus({ preventScroll: true }); }}
          className="fixed bottom-0 start-0 top-[70px] z-[9999] w-[calc(100%_-_1.25rem)] max-w-[250px] text-white outline-none md:top-[80px] lg:top-[90px]"
          style={{ top: layout.menuTop }}>
          <Dialog.Title className="sr-only">{t('nav_menu', 'Menu')}</Dialog.Title>
          {/* The header draws the X. This hit area keeps that same control in the modal's focus scope. */}
          <Dialog.Close className="fixed rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199]" style={layout.closeButton} aria-label={t('nav_close', 'Close')} />
          <div data-testid="mobile-navigation-panel" className="flex h-full flex-col gap-6 overflow-y-auto overscroll-contain bg-[#151515] px-[30px] pt-7 shadow-2xl motion-safe:animate-in motion-safe:duration-200 motion-safe:slide-in-from-left-full motion-safe:rtl:slide-in-from-right-full" style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}>
            <nav aria-label={t('nav_menu', 'Menu')} className="space-y-[14px]">
              {links.map(renderLink)}
              <button type="button" aria-haspopup="dialog" onClick={onAddStation} className={`${itemClass} hover:bg-[#242424]`}>
                <Radio size={24} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words">{t('nav_add_your_station', language === 'tr' ? 'Radyonu Ekle' : 'Add Your Radio')}</span>
              </button>
            </nav>
            <div className={isAuthenticated ? undefined : 'mt-auto'}>
              {authLoading ? <div role="status" aria-label={t('loading', 'Loading')} className="h-[98px] rounded-[5px] bg-white/5 motion-safe:animate-pulse" /> : isAuthenticated ? (
                <nav aria-label={t('nav_profile_menu', 'Profile menu')} className="space-y-[14px]">{personalLinks.map(renderLink)}</nav>
              ) : (
                <div className="grid justify-items-center gap-2 font-ubuntu text-[15px] font-bold">
                  <Link href={`${getLocalizedUrl('/login')}?returnTo=${encodeURIComponent(location)}`} onClick={() => onOpenChange(false)} className="flex min-h-[45px] items-center justify-center rounded-full px-5 text-center hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4199]">{t('nav_login', 'Log in')}</Link>
                  <Link href={getLocalizedUrl('/signup')} onClick={() => onOpenChange(false)} className="flex min-h-[45px] w-full items-center justify-center rounded-full bg-[#FF4199] px-[21px] text-center text-[#160710] hover:bg-[#ff70b2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4199] focus-visible:ring-offset-2 focus-visible:ring-offset-[#151515]">{t('nav_signup', 'Sign up')}</Link>
                </div>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
