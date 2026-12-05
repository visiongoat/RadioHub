import { Arrow, Portal } from '@radix-ui/react-tooltip';
import MusicServiceIcon from '@/components/ui/music-service-icon';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useTranslation } from '@/hooks/useTranslation';

const services = [
  { id: 'youtube', label: 'YouTube', searchUrl: 'https://www.youtube.com/results?search_query=' },
  { id: 'spotify', label: 'Spotify', searchUrl: 'https://open.spotify.com/search/' },
  { id: 'deezer', label: 'Deezer', searchUrl: 'https://www.deezer.com/search/' },
] as const;

export function StationTrackLinks({ track, iconSize = 26 }: { track?: string; iconSize?: number }) {
  const { language, t } = useTranslation();
  return (
    <TooltipProvider delayDuration={220} disableHoverableContent>
      {services.map(({ id, label, searchUrl }) => {
        const english = `Find on ${label}`;
        const description = language === 'en' ? english
          : t(`button_search_${id}`, language === 'tr' ? `${label}’da bul` : language === 'de' ? `Auf ${label} suchen` : english);
        if (!track) {
          return <span key={id} className="shrink-0 opacity-50" role="img"
            aria-label={label} data-track-service={id} data-unavailable>
            <MusicServiceIcon service={id} />
          </span>;
        }
        return (
          <Tooltip key={id}>
            <TooltipTrigger asChild>
              <a href={searchUrl + encodeURIComponent(track)} target="_blank" rel="noopener noreferrer"
                className="inline-grid shrink-0 place-items-center rounded-full hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                style={{ width: iconSize, height: iconSize }}
                aria-label={description} data-track-service={id} data-testid={`${id}-search-button`}>
                <MusicServiceIcon service={id} />
              </a>
            </TooltipTrigger>
            <Portal>
              <TooltipContent side="top" sideOffset={5} collisionPadding={12}
                className="z-[100] grid min-h-[42px] min-w-[140px] max-w-[calc(100vw-24px)] place-items-center overflow-visible rounded-[5px] border-0 bg-black px-4 py-2 text-center text-xs font-medium text-white dark:bg-black dark:text-white motion-reduce:animate-none">
                {description}
                <Arrow width={18} height={10} className="fill-black" aria-hidden="true" />
              </TooltipContent>
            </Portal>
          </Tooltip>
        );
      })}
    </TooltipProvider>
  );
}
