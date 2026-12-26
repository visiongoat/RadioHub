import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { useChromecast } from "@/hooks/useChromecast";
import { useToast } from "@/hooks/use-toast";
import { StationCastButton } from '@/components/stations/station-cast-button';
import shareIcon from "@assets/sharebutton.png";
import { StationTrackLinks } from '@/components/stations/station-track-links';

interface MetaActionsButtonGroupProps {
  className?: string;
  iconSize?: number;
  hideChromecast?: boolean;
}

export default function MetaActionsButtonGroup({ className, iconSize = 26, hideChromecast = false }: MetaActionsButtonGroupProps) {
  const { stationMeta, currentStation } = useGlobalPlayer();
  const { toast } = useToast();
  const { station: casting } = useChromecast();
  if (!currentStation) return null;
  const showCast = !hideChromecast || casting?._id === currentStation._id;
  if (!stationMeta?.title && !showCast) return null;

  const handleShare = async () => {
    const shareUrl = window.location.href;
    const shareTitle = `${currentStation.name} - Mega Radio`;
    const shareText = stationMeta?.title 
      ? `Listening to ${stationMeta.title} on ${currentStation.name}`
      : `Listen to ${currentStation.name} on Mega Radio`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          console.error('Share failed:', error);
        }
      }
    } else {
      await navigator.clipboard.writeText(shareUrl);
      toast({
        title: "Link Copied",
        description: "Station link copied to clipboard!",
      });
    }
  };

  return (
    <div className={`flex items-center gap-3 ${className || ''}`}>
      {stationMeta?.title && <StationTrackLinks track={stationMeta.title} iconSize={iconSize} />}
      {showCast && <StationCastButton key={currentStation._id} station={currentStation}
        metadata={stationMeta} iconSize={iconSize} />}

      <button
        onClick={handleShare}
        className="hover:opacity-80 transition-opacity"
        title="Share"
        data-testid="share-button"
      >
        <img src={shareIcon} alt="Share" style={{ width: iconSize, height: iconSize }} />
      </button>
    </div>
  );
}
