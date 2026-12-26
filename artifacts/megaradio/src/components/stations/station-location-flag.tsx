import { ActionTooltip } from '@/components/ui/action-tooltip';

export function StationLocationFlag({ src, country, city }: { src: string; country: string; city?: string }) {
  const place = city?.trim();
  const label = place && place.toLowerCase() !== country.toLowerCase()
    ? [country, place].filter(Boolean).join(', ') : country;

  return (
    <ActionTooltip label={label} openOnPress>
      <button type="button" className="station-about__location" aria-label={label}>
        <img className="station-about__flag" src={src} alt="" width={20} height={20} loading="lazy" decoding="async" />
      </button>
    </ActionTooltip>
  );
}
