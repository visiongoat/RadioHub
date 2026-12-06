import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { isStationInformationPage } from '@workspace/seo-shared/station-page-copy';
import FavoriteButton from "@/components/ui/favorite-button";
import VoteButton from "@/components/ui/vote-button";
import { getStationControlLabels, type StationControlLabels } from '@/utils/station-control-labels';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';

// Custom favorite icon from Figma design
import favIcon from "@assets/fav-icon.png";

// Custom Play Icon - 30x30 white triangle pointing right
const PlayIcon = () => (
  <svg width="30" height="30" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M8 5.5V24.5L24 15L8 5.5Z" fill="white"/>
  </svg>
);

// Custom Pause Icon - 30x30 two vertical bars (pause style)
const PauseIcon = () => (
  <svg width="30" height="30" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="7" y="5" width="5" height="20" rx="1" fill="white"/>
    <rect x="18" y="5" width="5" height="20" rx="1" fill="white"/>
  </svg>
);

// Custom Previous Icon - 30x30 back arrow with line (Figma: triangle 16.76x18.35, bar 1.875x17.33)
const PreviousIcon = () => (
  <svg width="30" height="30" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
    {/* Vertical line on left - Figma: 1.875x17.33 */}
    <rect x="4" y="6.34" width="1.875" height="17.33" rx="0.94" fill="white"/>
    {/* Triangle pointing left - rounded corners via stroke */}
    <path 
      d="M24 6.5V23.5L9 15L24 6.5Z" 
      fill="white" 
      stroke="white" 
      strokeWidth="2" 
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  </svg>
);

// Custom Next Icon - 30x30 forward arrow with line (Figma: triangle 16.76x18.35, bar 1.875x17.33)
const NextIcon = () => (
  <svg width="30" height="30" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg">
    {/* Triangle pointing right - rounded corners via stroke */}
    <path 
      d="M6 6.5V23.5L21 15L6 6.5Z" 
      fill="white" 
      stroke="white" 
      strokeWidth="2" 
      strokeLinejoin="round"
      strokeLinecap="round"
    />
    {/* Vertical line on right - Figma: 1.875x17.33 */}
    <rect x="24.125" y="6.34" width="1.875" height="17.33" rx="0.94" fill="white"/>
  </svg>
);

interface StationControlButtonGroupProps {
  className?: string;
  currentPageStation?: any; // Station from the current detail page
  size?: 'default' | 'compact' | 'mobile';
  labels?: StationControlLabels;
  appearance?: 'default' | 'mini-player' | 'playing-section';
  hideVote?: boolean;
  onStationChange?: (station: Station) => void;
}

export default function StationControlButtonGroup({ className, currentPageStation, size = 'default', labels = getStationControlLabels(), appearance = 'default', hideVote = false, onStationChange }: StationControlButtonGroupProps) {
  const miniPlayer = appearance === 'mini-player';
  const playingSection = appearance === 'playing-section';
  const useFigmaIcons = miniPlayer || playingSection;
  const compact = size === 'compact';
  const compactStationControls = playingSection && compact;
  const controlSize = size === 'mobile' ? 'mobile' : 'default';
  const iconSuffix = controlSize === 'mobile' ? '-mobile' : '';
  const transportIcon = (name: string) => <img
    src={compactStationControls ? `/icons/playing-section/${name}-mobile.svg` : `/icons/mini-player/${name}${iconSuffix}.svg`}
    width={compact && !compactStationControls ? 23 : undefined}
    height={compact && !compactStationControls ? 23 : undefined} alt="" aria-hidden="true" />;
  const buttonSize = { mobile: '33.46px', compact: '38px', default: '50px' }[size];
  const surfaceSize = { mobile: 'size-[33.46px]', compact: 'size-[38px]', default: 'size-[50px]' }[size];
  const iconScale = { mobile: 0.67, compact: 0.78, default: 1 }[size];
  const gap = miniPlayer ? 'var(--mini-player-control-gap, 12px)' : size === 'mobile' ? '6px' : playingSection ? 'var(--station-transport-gap, 12px)' : '10px';
  const { 
    currentStation, 
    isPlaying, 
    pauseStation, 
    resumeStation, 
    stopStation, 
    playStation, 
    nextStation, 
    previousStation,
    canGoToPreviousStation,
    audioElement
  } = useGlobalPlayer();
  const displayStation = currentPageStation || currentStation;
  const isDisplayStationPlaying = isPlaying && currentStation?._id === displayStation?._id;
  const playbackDisabled = isStationInformationPage(displayStation) && !isDisplayStationPlaying;
  // Keep manual retry available on direct station pages; health is advisory here.
  const handlePlayPause = async () => {
    if (playbackDisabled) return;
    // If there's a current page station and either no current station or different station, play the page station
    if (currentPageStation && (!currentStation || currentStation._id !== currentPageStation._id)) {
      try {
        await playStation(currentPageStation);
      } catch (error) {
        // Failed to play station
      }
    } else if (isPlaying) {
      pauseStation(); // Kill station completely (live radio doesn't pause)
    } else if (currentPageStation) {
      // Start fresh stream of page station
      await playStation(currentPageStation);
    } else if (currentStation) {
      // Resume the currently paused station
      resumeStation();
    }
  };


  const playPreviousStation = async () => {
    const station = await previousStation(currentPageStation);
    if (station) onStationChange?.(station);
  };

  const playNextStation = async () => {
    const station = await nextStation(currentPageStation);
    if (station) onStationChange?.(station);
  };

  // Show controls if we have either a current playing station or a current page station
  if (!currentStation && !currentPageStation) return null;
  
  // Use current page station for favorite button if no current station or if they're different

  return (
    <div className={`flex items-center w-fit ${className || ''}`} style={{ height: buttonSize, gap }}>
      {/* Previous Station Button */}
      <button 
        className="flex items-center justify-center bg-black hover:opacity-80 transition-opacity disabled:opacity-45"
        style={{ width: buttonSize, height: buttonSize, borderRadius: '50%' }}
        onClick={playPreviousStation}
        disabled={canGoToPreviousStation ? !canGoToPreviousStation(currentPageStation) : undefined}
        aria-label={labels.previous}
        title={labels.previous}
        data-testid="button-previous-station"
      >
        {useFigmaIcons ? transportIcon('previous') : <div style={{ transform: `scale(${iconScale})` }}><PreviousIcon /></div>}
      </button>

      {/* Play/Stop Button */}
      <button
        onClick={handlePlayPause}
        disabled={playbackDisabled}
        aria-describedby={currentPageStation?.isListVisible === false || isStationInformationPage(currentPageStation) ? 'station-stream-unavailable' : undefined}
        className="flex items-center justify-center bg-black hover:opacity-80 transition-opacity"
        style={{ width: buttonSize, height: buttonSize, borderRadius: '50%' }}
        aria-label={isDisplayStationPlaying ? labels.stop : labels.play}
        title={isDisplayStationPlaying ? labels.stop : labels.play}
        data-testid="button-play-stop"
      >
        {useFigmaIcons && isDisplayStationPlaying ? transportIcon('pause') : <div style={{ transform: `scale(${iconScale})` }}>{isDisplayStationPlaying ? <PauseIcon /> : playingSection ? <img src="/icons/playing-section/play.svg" alt="" aria-hidden="true" /> : <PlayIcon />}</div>}
      </button>

      {/* Next Station Button */}
      <button 
        className="flex items-center justify-center bg-black hover:opacity-80 transition-opacity"
        style={{ width: buttonSize, height: buttonSize, borderRadius: '50%' }}
        onClick={playNextStation}
        aria-label={labels.next}
        title={labels.next}
        data-testid="button-next-station"
      >
        {useFigmaIcons ? transportIcon('next') : <div style={{ transform: `scale(${iconScale})` }}><NextIcon /></div>}
      </button>

      {/* Vote Button */}
      {!hideVote && <VoteButton
        stationId={displayStation._id} 
        label={labels.vote}
        className={surfaceSize}
        size={controlSize}
      />}

      {/* Favorite Button - Figma: 50x50 container, 34x34 icon (desktop), 33.46x33.46 container, 22px icon (mobile) */}
      <FavoriteButton 
        stationId={displayStation._id} 
        className={surfaceSize}
        customIcon={compactStationControls ? '/icons/playing-section/heart-mobile.svg' : useFigmaIcons ? `/icons/mini-player/heart${iconSuffix}.svg` : favIcon}
        appearance={useFigmaIcons ? 'mini-player' : 'default'}
        size={controlSize}
        iconSizeOverride={useFigmaIcons ? undefined : size === 'mobile' ? '28px' : '40px'}
        borderWidth={compactStationControls ? '1.52px' : size === 'mobile' ? (useFigmaIcons ? '1.338px' : '1.5px') : '2px'}
      />
    </div>
  );
}
