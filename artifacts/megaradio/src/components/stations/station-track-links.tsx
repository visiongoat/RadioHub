import MusicServiceIcon from '@/components/ui/music-service-icon';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useTranslation } from '@/hooks/useTranslation';

const services = [
  { id: 'youtube', label: 'YouTube', searchUrl: 'https://www.youtube.com/results?search_query=' },
  { id: 'spotify', label: 'Spotify', searchUrl: 'https://open.spotify.com/search/' },
  { id: 'deezer', label: 'Deezer', searchUrl: 'https://www.deezer.com/search/' },
] as const;

export function StationTrackLinks({ track }: { track?: string }) {
  const { language, t } = useTranslation();
  return (
    <TooltipProvider delayDuration={220} disableHoverableContent>
      {services.map(({ id, label, searchUrl }) => {
        const english = `Find on ${label}`;
        const description = language === 'en' ? english
          : t(`button_search_${id}`, language === 'tr' ? `${label}’da bul` : english);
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
                className="shrink-0 rounded-full hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                aria-label={description} data-track-service={id}>
                <MusicServiceIcon service={id} />
              </a>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={10}
              className="relative overflow-visible rounded-[5px] after:absolute after:start-1/2 after:top-full after:-translate-x-1/2 after:border-x-[5px] after:border-t-[5px] after:border-x-transparent after:border-t-[#050608] after:content-[''] border-0 bg-[#050608] px-5 py-3 text-xs font-medium text-white dark:bg-[#050608] dark:text-white">
              {description}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </TooltipProvider>
  );
}
