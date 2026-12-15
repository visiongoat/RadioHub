import { useState, type CSSProperties } from 'react';
import { Globe } from 'lucide-react';
import { ActionTooltip } from '@/components/ui/action-tooltip';
import { countryFlagUrl, knownCountryCode } from '@/utils/country-flag';
import { getLocalizedCountryDisplayName } from '@/utils/localized-country';
import type { DiscoveryStation } from '@/lib/chat-group-discovery';

const centers = [-50, 63, 113, 188, 263, 312, 425];
const sizes = [66, 96, 126, 150, 126, 96, 66];

export function carouselIndex(position: number, count: number) {
  return ((Math.round(position) % count) + count) % count;
}

function sample(values: number[], offset: number) {
  const x = Math.max(0, Math.min(6, offset + 3));
  const index = Math.min(5, Math.floor(x));
  const progress = x - index;
  const a = values[Math.max(0, index - 1)];
  const b = values[index];
  const c = values[index + 1];
  const d = values[Math.min(6, index + 2)];
  return .5 * (2 * b + (-a + c) * progress + (2 * a - 5 * b + 4 * c - d) * progress ** 2 + (-a + 3 * b - 3 * c + d) * progress ** 3);
}

function CarouselArtwork({ station }: { station: DiscoveryStation }) {
  const [failedArtwork, setFailedArtwork] = useState('');
  if (failedArtwork === station.artwork) return null;
  return <span className="frequency-carousel-plate">
    <img src={station.artwork} alt="" draggable={false} onError={() => setFailedArtwork(station.artwork)} />
  </span>;
}

export function FrequencyCountryBadge({ station, language }: { station: DiscoveryStation; language: string }) {
  const [failedSource, setFailedSource] = useState('');
  const code = (station.countrycode || station.countryCode || knownCountryCode(station.country ?? '') || '').trim().toLowerCase();
  const flag = countryFlagUrl(code);
  const country = getLocalizedCountryDisplayName(flag ? code : station.country ?? '', language);
  const city = (station.city || station.state || '').trim();
  const label = [country, city && city.localeCompare(country, language, { sensitivity: 'base' }) !== 0 ? city : '']
    .filter(Boolean).join(' · ');
  if (!label) return null;
  return <span className="frequency-country-anchor">
    <ActionTooltip label={label} openOnPress>
      <button type="button" className="frequency-carousel-flag" aria-label={label}>
        <span className="frequency-carousel-flag-face">
          {flag && failedSource !== flag ? <img src={flag} width="28" height="28" alt="" draggable={false}
            onError={() => setFailedSource(flag)} /> : <Globe size={18} aria-hidden="true" />}
        </span>
      </button>
    </ActionTooltip>
  </span>;
}

export function ChatFrequencyCarousel({ deck, position }: { deck: DiscoveryStation[]; position: number }) {
  if (!deck.length) return null;
  const center = Math.round(position);
  const slots = deck.length === 1 ? [center] : Array.from({ length: 7 }, (_, index) => center - 3 + index);
  return <span className="frequency-carousel-track" aria-hidden="true">
    {slots.map(slot => {
      const offset = slot - position;
      const distance = Math.abs(offset);
      const station = deck[carouselIndex(slot, deck.length)];
      const centered = distance < .42;
      const opacity = Math.max(0, Math.min(1, (3.15 - distance) * .78));
      return <span key={slot + ':' + station._id}
        className="frequency-carousel-card" data-centered={centered || undefined}
        style={{
          '--card-offset': (sample(centers, offset) - 188) + 'px',
          '--card-scale': sample(sizes, offset) / 150,
          '--card-lean': Math.max(.56, 1 - distance * .16),
          zIndex: Math.round(100 - distance * 10),
          opacity,
        } as CSSProperties}>
        <CarouselArtwork station={station} />
      </span>;
    })}
  </span>;
}
