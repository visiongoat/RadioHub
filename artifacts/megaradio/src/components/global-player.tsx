import { stationAddress } from '@workspace/seo-shared/station-address';
import { OfferLink } from '@/components/OfferLink';
import { offerUrl } from '@/lib/subscription-offers';
import {PlaybackSubtitle} from './playback-subtitle';
import { useState, useMemo, useRef } from "react";
import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { listenerInvitation, playerInvitationCopy } from '@/lib/listener-invitation';
import { RemoveAdsOffer } from '@/components/modals/RemoveAdsOffer';
import AskToSignupModal from '@/components/modals/AskToSignupModal';
import { cn } from "@/lib/utils";
import StationControlButtonGroup from "@/components/ui/station-control-button-group";
import { getStationControlLabels } from '@/utils/station-control-labels';
import { StationLogo } from "@/components/ui/station-logo";
import MetaActionsButtonGroup from "@/components/ui/meta-actions-button-group";
import { Link } from "wouter";
import { useTranslation } from "@/hooks/useTranslation";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { useIsMobile } from '@/hooks/use-mobile';
import { useSignupPrompt, SIGNUP_MODAL_DELAY_MS } from '@/hooks/useSignupPrompt';
import { PlaybackVolumeControl } from '@/components/ui/playback-volume-control';
import { StationPlaybackReportButton } from '@/components/stations/station-playback-report';
import { countryFlagUrl } from '@/utils/country-flag';
import { usePlayerViewportClearance } from '@/hooks/use-player-viewport-clearance';
import './global-player.css';

export default function GlobalPlayer({ docked = false }: { docked?: boolean } = {}) {
  const { currentStation, isPlaying, stationMeta, isLoading: playbackLoading, hasError, stopStation } = useGlobalPlayer();
  const auth = useAuth();
  const invitation = listenerInvitation(auth);

  const [collapsed, setCollapsed] = useState(false);
  const isMobile = useIsMobile();
  const translation = useTranslation();
  const { t, language, localeTranslations } = translation;
  const premium = invitation === 'premium';
  const controlLabels = useMemo(() => getStationControlLabels(language, localeTranslations), [language, localeTranslations]);
  const { englishPath, getLocalizedUrl } = useSeoRouting();
  const toggleButton = useRef<HTMLButtonElement>(null);

  // Use englishPath (language-stripped) so /tr/profile/..., /de/profile/...
  // and other localized profile routes are also detected. Without this the
  // player would overlap the sidebar on every non-English profile page.
  const isProfilePage = englishPath === '/profile' || englishPath.startsWith('/profile/');

  // Hide mini-player on station detail page (it has its own player)
  const isStationDetailPage = englishPath.startsWith('/station/') || englishPath.startsWith('/stations/');
  const playerRef = useRef<HTMLDivElement>(null);
  usePlayerViewportClearance(playerRef, !docked && !!currentStation && !isStationDetailPage);
  const isBrowsingCatalog = englishPath === '/' || englishPath === '/stations' || /^\/(?:radios|genres)(?:\/|$)/.test(englishPath);
  const { isOpen, modal, dismiss } = useSignupPrompt({
    accountId: premium ? auth.user?._id : undefined,
    stationPage: isStationDetailPage,
    eligible: (isBrowsingCatalog || isStationDetailPage) && !!invitation
      && Boolean(currentStation) && isPlaying && !playbackLoading && !hasError,
    delayMs: SIGNUP_MODAL_DELAY_MS,
  });

  const banner = isOpen && !modal && invitation ? playerInvitationCopy(invitation, translation, false) : null;
  // Keep checkout mounted when the user switches tabs to authenticate a payment.
  const invitationDialog = premium
    ? <RemoveAdsOffer key={auth.user?._id} open={modal} onClose={dismiss} />
    : modal && invitation ? <AskToSignupModal isOpen onClose={dismiss} /> : null;
  if (!currentStation || isStationDetailPage) return invitationDialog;

  const currentStationPlayerUrl = getLocalizedUrl(`/station/${encodeURIComponent(stationAddress(currentStation.slug, currentStation._id))}`);
  const compact = collapsed && !hasError;
  const playing = isPlaying && !playbackLoading && !hasError;
  const countryCode = currentStation?.countryCode || (currentStation as { countrycode?: string } | null)?.countrycode;
  const stationFlag = countryFlagUrl(countryCode);

  return (
    <div
      className={cn('z-20', docked ? 'relative shrink-0 lg:ml-[250px]' : 'mini-player--fixed fixed inset-x-0',
        !docked && isProfilePage && 'lg:left-[250px]')}
      ref={playerRef} data-testid="global-player-wrapper"
    >
      {invitationDialog}
      {banner && (
        <aside className="mini-player-signup" aria-labelledby="mini-player-signup-title" data-testid={premium ? 'player-premium-banner' : 'player-signup-banner'}>
          <div className="container mini-player-signup-inner">
            <div className="mini-player-signup-copy">
              <p id="mini-player-signup-title">{banner.title}</p>
              <p>{banner.description}</p>
            </div>
            <div className="mini-player-signup-actions">
              <button type="button" className="mini-player-signup-dismiss"
                onClick={() => {
                  dismiss();
                  toggleButton.current?.focus({ preventScroll: true });
                }}>
                {t('later', language === 'tr' ? 'Sonra' : 'Later')}
              </button>
              {premium ? <OfferLink href={offerUrl(language)} className="mini-player-signup-action" onOpen={dismiss}>
                {banner.action}
              </OfferLink> : <Link href={getLocalizedUrl('/signup')} className="mini-player-signup-action" onClick={dismiss}>
                {banner.action}
              </Link>}
            </div>
          </div>
        </aside>
      )}
      <div className={cn('mini-player relative', compact && 'mini-player--collapsed')}>
        <div className={cn('container mini-player-inner', isProfilePage && 'mini-player-inner--profile', hasError && 'mini-player-inner--behind-error')} inert={hasError || undefined} data-testid="global-player">
          <div className="mini-player-station">
            <div className="mini-player-artwork">
              <StationLogo station={currentStation} className="mini-player-logo" sizes={compact ? '(max-width: 767px) 24px, 46px' : '72px'} alt={`${currentStation.name} radio station logo`} />
              {stationFlag && <img
                src={stationFlag} alt={`${currentStation.country || countryCode} flag`}
                className="mini-player-flag" width={isMobile ? 18 : 24} height={isMobile ? 18 : 24}
                onError={event => { event.currentTarget.style.display = 'none'; }}
              />}
            </div>
            <div className="mini-player-copy">
              <div className="mini-player-name-row">
                <span className={cn('mini-player-equalizer', playing && 'mini-player-equalizer--playing')} aria-hidden="true"><i /><i /><i /></span>
                <Link to={currentStationPlayerUrl} className="mini-player-name" title={currentStation.name}>
                  {currentStation.name}
                </Link>
              </div>
              <div className="mini-player-track-row">
                <PlaybackSubtitle className="mini-player-track" stationId={currentStation._id} stationName={currentStation.name} metadata={stationMeta} playing={isPlaying} buffering={playbackLoading} error={hasError}/>
                {!compact && <MetaActionsButtonGroup className="mini-player-meta" iconSize={26} hideChromecast />}
              </div>
            </div>
          </div>
          {!compact && <div className="mini-player-controls">
            <StationControlButtonGroup currentPageStation={currentStation} size={isMobile ? 'mobile' : 'default'} labels={controlLabels} appearance="mini-player" />
            <PlaybackVolumeControl className="mini-player-volume" />
          </div>}
          <button ref={toggleButton} type="button" className="mini-player-toggle" onClick={() => setCollapsed(value => !value)}
            data-testid={isMobile ? (compact ? 'mobile-player-expand' : 'mobile-player-collapse') : 'desktop-player-toggle'}
            aria-label={compact ? t('player_expand', 'Expand player') : t('player_collapse', 'Collapse player')}
            aria-expanded={!compact}>
            {compact ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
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
    </div>
  );
}
