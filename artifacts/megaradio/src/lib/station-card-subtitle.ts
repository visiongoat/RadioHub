import { genreDisplayName } from '@workspace/seo-shared/genre-localization';
import { getStationCountryIdentity } from '@workspace/seo-shared/seo-config';
import { stationGenres, type RelatedStation } from './similar-stations';

// Some catalogue tags describe the broadcaster or transmission, not the programme.
const nonGenreTags = new Set(['orf', 'bbc', 'trt', 'dab', 'dab+', 'dab-plus']);

export function stationCardCity(station: RelatedStation): string | undefined {
  return [station.city, station.state].find((value): value is string => typeof value === 'string' && !!value.trim())?.trim();
}

/** Leave every fourth country card for a city, and every other similar card.
 * A missing city or genre lets the other piece of information take its place. */
export function stationCardGenre(station: RelatedStation, index: number, language: string, similarGenres?: string[]) {
  const citySlot = index % (similarGenres ? 2 : 4) === 1;
  if (citySlot && stationCardCity(station)) return;

  const genres = stationGenres(station).filter(tag => !nonGenreTags.has(tag));
  const shared = similarGenres?.filter(genre => genres.includes(genre));
  const slug = shared?.length ? shared[Math.floor(index / 2) % shared.length] : genres[0];
  if (!slug) return;

  // Slim catalogue rows only have slugs. Keep niche genres readable too.
  const name = slug.replace(/-/g, ' ').trim();
  return genreDisplayName({ slug, name: name.charAt(0).toUpperCase() + name.slice(1) }, language);
}

export function homeStationGenreFor(country: string, language: string) {
  const scope = getStationCountryIdentity({ country });
  return (station: RelatedStation, index: number) => {
    if (!scope) return;
    if (scope.code && country !== station.country) {
      const origin = getStationCountryIdentity(station);
      if (origin?.code && scope.code !== origin.code) return;
    }
    return stationCardGenre(station, index, language);
  };
}
