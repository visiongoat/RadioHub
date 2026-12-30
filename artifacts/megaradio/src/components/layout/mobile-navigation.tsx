import { gamesLabel } from '@workspace/seo-shared/seo-config';
import { Gamepad2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Link, useLocation } from 'wouter';
import { useTranslation } from '@/hooks/useTranslation';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { MobileNavigationIcon } from './mobile-navigation-icon';
import './mobile-navigation.css';

interface MobileNavigationProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  isAuthenticated: boolean;
  authLoading: boolean;
  onAddStation: () => void;
  onRequestStation?: () => void;
  onSearch?: () => void;
}

/** Loaded on demand. Dialog owns focus, background scroll and Escape dismissal. */
export default function MobileNavigation({ open, onOpenChange, triggerRef, isAuthenticated, authLoading, onAddStation, onRequestStation, onSearch }: MobileNavigationProps) {
  const { t, language } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const [location] = useLocation();
  const [layout, setLayout] = useState<{ top: number; inlineStart: number; closeButton: CSSProperties }>();
  const handingOffFocus = useRef(false);

  useLayoutEffect(() => {
    if (!open) return;
    function syncLayout() {
      if (window.innerWidth >= 1280) {
        onOpenChange(false);
        return;
      }
      const trigger = triggerRef.current;
      if (!trigger) return;
      const { top, left, right, bottom, width, height } = trigger.getBoundingClientRect();
      const triggerStart = getComputedStyle(trigger).direction === 'rtl' ? window.innerWidth - right : left;
      setLayout({
        top: trigger.closest('nav')?.getBoundingClientRect().bottom ?? bottom,
        inlineStart: Math.max(16, triggerStart + (width - 24) / 2),
        closeButton: { top, left, width, height },
      });
    }
    syncLayout();
    window.addEventListener('resize', syncLayout);
    return () => window.removeEventListener('resize', syncLayout);
  }, [open, onOpenChange, triggerRef]);

  const links = [
    { path: '/', label: t('nav_home', 'Home'), icon: <MobileNavigationIcon name="home" /> },
    { path: '/genres', label: t('nav_genres', 'Genres'), icon: <NavigationGlyph asset="header/musicnote" /> },
    { path: '/games', label: t('nav_games', gamesLabel(language)), icon: <Gamepad2 size={22} /> },
    { path: '/users', label: t('users', 'Community'), icon: <MobileNavigationIcon name="users" /> },
  ];
  const personalLinks = [
    { path: '/profile/favorites', label: t('nav_your_favorites', 'Your Favorites'), icon: <NavigationGlyph asset="profile/favorites" /> },
    { path: '/profile/settings', label: t('user_menu_profile', 'Profile'), icon: <NavigationGlyph asset="profile/profile" /> },
  ];
  const labelClass = 'min-w-0 flex-1 break-words';
  const menuStyle = layout && ({
    '--mobile-navigation-top': `${layout.top}px`,
    '--mobile-navigation-start': `${layout.inlineStart}px`,
  } as CSSProperties);
  const label = t('nav_menu', 'Menu');
  const renderLink = ({ path, label, icon }: typeof links[number]) => {
    const href = getLocalizedUrl(path);
    const currentPath = location.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    const targetPath = href.replace(/\/+$/, '') || '/';
    const active = currentPath === targetPath || (path !== '/' && currentPath.startsWith(`${targetPath}/`));
    return (
      <Link key={path} href={href} onClick={() => onOpenChange(false)} aria-current={active ? 'page' : undefined}
        className="mobile-navigation-item">
        <span className="mobile-navigation-icon" aria-hidden="true">{icon}</span>
        <span className={labelClass}>{label}</span>
      </Link>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="mobile-navigation-backdrop" style={menuStyle} data-testid="mobile-navigation-backdrop" />
        <Dialog.Content id="mobile-navigation" aria-describedby={undefined}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (!handingOffFocus.current) triggerRef.current?.focus({ preventScroll: true });
          }}
          className="mobile-navigation-dialog"
          style={menuStyle}>
          <Dialog.Title className="sr-only">{label}</Dialog.Title>
          {/* The header draws the X. This hit area keeps that same control in the modal's focus scope. */}
          <Dialog.Close className="fixed rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" style={layout?.closeButton} aria-label={t('nav_close', 'Close')} />
          <div data-testid="mobile-navigation-panel" className="mobile-navigation-panel overflow-y-auto overscroll-contain motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
            <nav aria-label={label} className="space-y-1">
              {onSearch && (
                <button type="button" className="mobile-navigation-item" data-testid="button-search-mobile-menu" onClick={() => {
                  handingOffFocus.current = true;
                  onSearch();
                }}>
                  <span className="mobile-navigation-icon" aria-hidden="true"><NavigationGlyph asset="search-normal" /></span>
                  <span className={labelClass}>{t('general_search', 'Search')}</span>
                </button>
              )}
              {links.map(renderLink)}
              {onRequestStation && <button type="button" className="mobile-navigation-item" aria-haspopup="dialog" onClick={() => {
                handingOffFocus.current = true;
                onRequestStation();
              }}>
                <span className="mobile-navigation-icon" aria-hidden="true"><NavigationGlyph asset="profile/feedback" /></span>
                <span className={labelClass}>{t('modal_request_station_title', language === 'tr' ? 'İstasyon Talep Et' : 'Request a Station')}</span>
              </button>}
              <button type="button" aria-haspopup="dialog" onClick={onAddStation} className="mobile-navigation-item">
                <span className="mobile-navigation-icon" aria-hidden="true">
                  <NavigationGlyph asset="profile/discover" />
                  <span className="mobile-navigation-add">+</span>
                </span>
                <span className={labelClass}>{t('nav_add_your_station', language === 'tr' ? 'Radyonu Ekle' : 'Add Your Radio')}</span>
              </button>
            </nav>
            <div className="mt-2 border-t border-white/10 pt-2">
              {authLoading ? <div role="status" aria-label={t('loading', 'Loading')} className="h-[45px] rounded-[5px] bg-white/5 motion-safe:animate-pulse" /> : isAuthenticated ? (
                <nav aria-label={t('nav_profile_menu', 'Profile menu')} className="space-y-1">{personalLinks.map(renderLink)}</nav>
              ) : (
                <div className="grid grid-cols-2 gap-2 font-ubuntu text-[15px] font-bold [overflow-wrap:anywhere]">
                  <Link href={`${getLocalizedUrl('/login')}?returnTo=${encodeURIComponent(location)}`} onClick={() => onOpenChange(false)} className="mobile-navigation-auth mobile-navigation-login">{t('nav_login', 'Log in')}</Link>
                  <Link href={getLocalizedUrl('/signup')} onClick={() => onOpenChange(false)} className="mobile-navigation-auth mobile-navigation-signup">{t('nav_signup', 'Sign up')}</Link>
                </div>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function NavigationGlyph({ asset }: { asset: string }) {
  const maskImage = `url("${import.meta.env.BASE_URL}icons/${asset}.svg")`;
  return <span className="mobile-navigation-glyph" style={{ maskImage, WebkitMaskImage: maskImage }} />;
}
