import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { useChromecast } from "@/hooks/useChromecast";
import { useStationShare } from '@/hooks/useStationShare';
import { useTranslation } from '@/hooks/useTranslation';
import { getStationControlLabels } from '@/utils/station-control-labels';
import { StationCastButton } from '@/components/stations/station-cast-button';
import { StationShareIcon } from "@/components/ui/station-share-icon";
import { StationTrackLinks } from '@/components/stations/station-track-links';

interface MetaActionsButtonGroupProps {
  className?: string;
  iconSize?: number;
  hideChromecast?: boolean;
}

export default function MetaActionsButtonGroup({ className, iconSize = 26, hideChromecast = false }: MetaActionsButtonGroupProps) {
  const { stationMeta, currentStation } = useGlobalPlayer();
  const handleShare = useStationShare(currentStation);
  const { language, localeTranslations } = useTranslation();
  const { share } = getStationControlLabels(language, localeTranslations);
  const { station: casting } = useChromecast();
  if (!currentStation) return null;
  const showCast = !hideChromecast || casting?._id === currentStation._id;
  if (!stationMeta?.title && !showCast) return null;

  return (
    <div className={`flex items-center gap-3 ${className || ''}`}>
      {stationMeta?.title && <StationTrackLinks track={stationMeta.title} iconSize={iconSize} />}
      {showCast && <StationCastButton key={currentStation._id} station={currentStation}
        metadata={stationMeta} iconSize={iconSize} />}

      <button
        onClick={handleShare}
        className="rounded-full hover:opacity-80 transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        type="button"
        title={share}
        aria-label={share}
        data-testid="share-button"
      >
        <StationShareIcon size={iconSize} />
      </button>
    </div>
  );
}
