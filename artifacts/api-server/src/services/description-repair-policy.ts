import { descriptionLocaleProtected } from './description-manual-policy';
export { descriptionLocaleProtected };

export function descriptionRepairIdentity(station: Record<string, any>) {
  return {
    id: station.id ?? station._id, name: station.name ?? null, slug: station.slug ?? null,
    country: station.country ?? null, countryCode: station.countryCode ?? null,
    stationuuid: station.stationuuid ?? null, url: station.url ?? null,
    urlResolved: station.urlResolved || null, slugAliases: station.slugAliases || [],
    noIndex: station.noIndex, redirectToSlug: station.redirectToSlug || null,
    manualEditFields: station.manualEditFields ?? null,
  };
}
