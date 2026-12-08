import {PlaybackSubtitle} from './playback-subtitle';
import { useState, useMemo, useRef } from "react";
import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import StationControlButtonGroup from "@/components/ui/station-control-button-group";
import { getStationControlLabels } from '@/utils/station-control-labels';
import { StationLogo } from "@/components/ui/station-logo";
import MetaActionsButtonGroup from "@/components/ui/meta-actions-button-group";
import { Link } from "wouter";
import { useTranslation } from "@/hooks/useTranslation";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import AskToSignupModal from "@/components/modals/AskToSignupModal";
import { useIsMobile } from '@/hooks/use-mobile';
import { useSignupPrompt, SIGNUP_MODAL_DELAY_MS } from '@/hooks/useSignupPrompt';
import { PlaybackVolumeControl } from '@/components/ui/playback-volume-control';
import { StationPlaybackReportButton } from '@/components/stations/station-playback-report';
import { countryFlagUrl } from '@/utils/country-flag';
import { usePlayerViewportClearance } from '@/hooks/use-player-viewport-clearance';
import './global-player.css';

export default function GlobalPlayer({ docked = false }: { docked?: boolean } = {}) {
  const { currentStation, isPlaying, stationMeta, isLoading: playbackLoading, hasError, stopStation } = useGlobalPlayer();
  const { isAuthenticated, isLoading: authLoading, error: authError } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const isMobile = useIsMobile();
  const { t, language, localeTranslations } = useTranslation();
  const controlLabels = useMemo(() => getStationControlLabels(language, localeTranslations), [language, localeTranslations]);
  const { englishPath } = useSeoRouting();

  // Use englishPath (language-stripped) so /tr/profile/..., /de/profile/...
  // and other localized profile routes are also detected. Without this the
  // player would overlap the sidebar on every non-English profile page.
  const isProfilePage = englishPath === '/profile' || englishPath.startsWith('/profile/');

  // Hide mini-player on station detail page (it has its own player)
  const isStationDetailPage = englishPath.startsWith('/station/') || englishPath.startsWith('/stations/');
  const playerRef = useRef<HTMLDivElement>(null);
  usePlayerViewportClearance(playerRef, !docked && !!currentStation && !isStationDetailPage, collapsed && !hasError);
  const isBrowsingCatalog = englishPath === '/' || /^\/(?:radios|genres)(?:\/|$)/.test(englishPath);
  const { isOpen: showSignupPrompt, dismiss: dismissSignupPrompt } = useSignupPrompt({
    eligible: isBrowsingCatalog && !isAuthenticated && !authLoading && !authError
      && Boolean(currentStation) && isPlaying && !playbackLoading && !hasError,
    delayMs: SIGNUP_MODAL_DELAY_MS,
  });

  const getCurrentLanguage = () => {
    const path = window.location.pathname;
    const match = path.match(/^\/([a-z]{2})(?:\/|$)/);
    return match ? match[1] : '';
  };
  
  const currentLanguage = getCurrentLanguage();
  const langPrefix = currentLanguage ? `/${currentLanguage}` : '';
  const currentStationPlayerUrl = `${langPrefix}/station/${currentStation?.slug || currentStation?._id}`;
  
  const countryCode = currentStation?.countryCode || (currentStation as { countrycode?: string } | null)?.countrycode;
  const stationFlag = countryFlagUrl(countryCode);

  const togglePlayerView = () => {
    setCollapsed(!collapsed);
  };

  if (!currentStation || isStationDetailPage) return null;

  return (
    <div className={docked ? 'shrink-0' : undefined}>
      <div
        ref={playerRef}
        className={cn('mini-player z-20',
          docked ? 'relative lg:ml-[250px]' : 'mini-player--fixed fixed right-0 left-0',
          !docked && isProfilePage && 'lg:left-[250px]',
          collapsed && !hasError && 'mini-player--collapsed')}
        data-testid="global-player-wrapper"
      >
        <div className={cn('container mini-player-inner', isProfilePage && 'mini-player-inner--profile', hasError && 'mini-player-inner--behind-error')} inert={hasError || undefined} data-testid="global-player">
          <div className="mini-player-station">
            <div className="mini-player-artwork">
              <StationLogo station={currentStation} className="mini-player-logo" sizes="72px" alt={`${currentStation.name} radio station logo`} />
              {stationFlag && <img
                src={stationFlag} alt={`${currentStation.country || countryCode} flag`}
                className="mini-player-flag" width={isMobile ? 18 : 24} height={isMobile ? 18 : 24}
                onError={event => { event.currentTarget.style.display = 'none'; }}
              />}
            </div>
            <div className="mini-player-copy">
              {!collapsed && <div className={cn('mini-player-equalizer', isPlaying && 'mini-player-equalizer--playing')} aria-hidden="true"><i /><i /><i /></div>}
              <Link to={currentStationPlayerUrl} className="mini-player-name" title={currentStation.name}>
                {currentStation.name}
              </Link>
              <div className="mini-player-track-row">
                <PlaybackSubtitle className="mini-player-track" stationId={currentStation._id} stationName={currentStation.name} metadata={stationMeta} playing={isPlaying} buffering={playbackLoading} error={hasError}/>
                {!collapsed && <MetaActionsButtonGroup className="mini-player-meta" iconSize={26} hideChromecast />}
              </div>
            </div>
          </div>
          {!collapsed && <div className="mini-player-controls">
            <StationControlButtonGroup currentPageStation={currentStation} size={isMobile ? 'mobile' : 'default'} labels={controlLabels} appearance="mini-player" />
            <PlaybackVolumeControl className="mini-player-volume" />
          </div>}
          <button type="button" className="mini-player-toggle" onClick={togglePlayerView}
            data-testid={isMobile ? (collapsed ? 'mobile-player-expand' : 'mobile-player-collapse') : 'desktop-player-toggle'}
            aria-label={collapsed ? t('player_expand', 'Expand player') : t('player_collapse', 'Collapse player')}
            aria-expanded={!collapsed}>
            {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
        {hasError && <div className="mini-player-failure" data-testid="mini-player-failure">
          <div className="mini-player-failure__card">
            <div className="mini-player-failure__icon"><img src="/icons/mini-player/signal-error.svg" alt="" width="28" height="38" /></div>
            <div className="mini-player-failure__body">
              <div role="status">
                <strong>{t('player_error_oops', language === 'tr' ? 'Eyvah!' : 'Oops!')}</strong>
                <p>{t('player_error_connection_failed', language === 'tr' ? 'Bağlantı kurulamadı. Tekrar dene veya başka bir radyo seç.' : 'Connection failed. Try again or play another station.')}</p>
              </div>
              <StationPlaybackReportButton compact stationId={currentStation._id} stationName={currentStation.name} />
            </div>
            <button type="button" className="mini-player-failure__close" onClick={stopStation} aria-label={controlLabels.close}>
              <img src="/icons/mini-player/close-error.svg" alt="" width="24" height="24" />
            </button>
          </div>
        </div>}
      </div>

      <AskToSignupModal isOpen={showSignupPrompt} onClose={dismissSignupPrompt} />
    </div>
  );
}
