import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'wouter';
import { RouteBreadcrumbs } from '@/components/RouteBreadcrumbs';
import StationCard from '@/components/ui/station-card';
import { StationViewIcon } from '@/components/ui/station-view-icon';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { getProfileNavCopy } from '@/lib/profile-nav-copy';
import { publicProfileActionLabels, publicProfileLabels, publicProfilePreferenceLabels } from '@/lib/public-profile-labels';
import { stationQueryFreshness } from '@/lib/station-query-policy';
import { availableStations } from '@/utils/station-availability';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';

type Sort = 'newest' | 'oldest' | 'name' | 'name-desc';
const PAGE_SIZE = 24;
const viewButton = 'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[#868686] aria-pressed:text-[#FF4199] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199]';

export default function Favorites() {
  const [sort, setSort] = useState<Sort>('newest');
  const [listView, setListView] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const { t, language, localeTranslations } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const actions = publicProfileActionLabels(language, '');
  const labels = publicProfileLabels(language, localeTranslations);
  const { sort: sortLabel } = publicProfilePreferenceLabels(language);
  const { data, isLoading, isPlaceholderData, error, refetch } = useQuery<Station[]>({
    queryKey: ['/api/user/favorites', { sort: sort === 'name-desc' ? 'name' : sort }],
    placeholderData: keepPreviousData,
    retry: false,
    ...stationQueryFreshness,
  });
  const stations = availableStations(Array.isArray(data) ? data : []);
  if (sort === 'name' || sort === 'name-desc') {
    const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
    const direction = sort === 'name' ? 1 : -1;
    stations.sort((first, second) => direction * collator.compare(first.name, second.name));
  }
  const sortOptions: Array<{ value: Sort; label: string }> = [
    { value: 'newest', label: actions.newest },
    { value: 'oldest', label: t('sort_oldest_first', language === 'tr' ? 'Eskiden yeniye' : 'Oldest first') },
    { value: 'name', label: 'A–Z' },
    { value: 'name-desc', label: 'Z–A' },
  ];
  const fallbackTitle = getProfileNavCopy(language).favorites;
  const translatedTitle = localeTranslations?.your_favorites?.trim();
  const title = translatedTitle && (language === 'en' || translatedTitle !== 'Your Favorites') ? translatedTitle : fallbackTitle;

  return (
    <div>
      <header className="flex min-h-11 items-center justify-between gap-2 md:h-8 md:min-h-8">
        <h1 className="flex min-w-0 items-center gap-2 text-sm font-bold leading-5 md:text-2xl md:leading-7">
          <span>{title}</span>
          <span className="inline-flex h-[25px] min-w-[34px] shrink-0 items-center justify-center rounded-[5px] bg-[#222] px-2 text-sm font-medium text-[#a3a3a3] md:h-8 md:min-w-[46px]">
            {new Intl.NumberFormat(language).format(stations.length)}
          </span>
        </h1>
        {stations.length > 0 && (
          <div className="flex shrink-0 items-center gap-1">
            <Select value={sort} onValueChange={(value: Sort) => { setSort(value); setVisibleCount(PAGE_SIZE); }}>
              <SelectTrigger aria-label={sortLabel} className="size-11 justify-center gap-1 border-0 bg-transparent p-0 text-white ring-offset-0 [&>svg]:hidden md:w-auto md:justify-end md:px-2">
                <span className="hidden text-base font-medium md:inline"><SelectValue /></span>
                <img src="/icons/profile/favorites-sort.svg" width={24} height={24} alt="" className="shrink-0 md:hidden" />
                <img src="/icons/profile/sort-arrow.svg" width={24} height={24} alt="" className="hidden shrink-0 md:block" />
              </SelectTrigger>
              <SelectContent align="end" className="min-w-[136px] rounded-lg border-white/10 bg-black text-white">
                {sortOptions.map(option => <SelectItem key={option.value} value={option.value} className="focus:bg-white/10 focus:text-white">{option.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="hidden items-center md:flex">
              <button type="button" className={viewButton} aria-label={actions.grid} aria-pressed={!listView} onClick={() => setListView(false)}><StationViewIcon /></button>
              <button type="button" className={viewButton} aria-label={actions.list} aria-pressed={listView} onClick={() => setListView(true)}><StationViewIcon list /></button>
            </div>
          </div>
        )}
      </header>
      <RouteBreadcrumbs placement="content" compact />

      {error ? (
        <section role="alert" className="flex min-h-[146px] flex-col items-center justify-center gap-3 rounded-[10px] bg-[#2f2f2f] p-5 text-center md:min-h-64">
          <p>{t('favorites_load_error', language === 'tr' ? 'Favori istasyonlar yüklenemedi.' : 'Could not load favorite stations.')}</p>
          <button type="button" className="min-h-11 text-[#ff4199]" onClick={() => void refetch()}>{labels.retry}</button>
        </section>
      ) : !isLoading && stations.length === 0 ? (
        <section className="flex min-h-[146px] flex-col items-center justify-center gap-3 rounded-[10px] bg-[#2f2f2f] px-4 py-6 text-center text-xs font-medium md:min-h-64 md:gap-6 md:text-base">
          <picture>
            <source media="(min-width: 768px)" srcSet="/icons/profile/favorites-empty.svg" width={69} height={61} />
            <img src="/icons/profile/favorites-empty-mobile.svg" alt="" width={27} height={24} className="block h-auto w-auto" />
          </picture>
          <div>
            <p>{labels.empty}</p>
            <Link href={getLocalizedUrl('/profile/discover')} className="inline-block text-[#ff4199] hover:underline">{labels.discover}</Link>
          </div>
        </section>
      ) : (
        <>
          <div className={`grid grid-cols-1 gap-4 md:gap-5 ${listView ? '' : 'md:grid-cols-2 xl:grid-cols-3'}`} aria-busy={isLoading || isPlaceholderData || undefined}>
            {isLoading ? Array.from({ length: 6 }, (_, index) => <div key={index} aria-hidden="true" className="h-[102px] animate-pulse rounded-[10px] bg-[#2f2f2f] lg:h-[130px]" />)
              : stations.slice(0, visibleCount).map(station => <StationCard key={station._id} station={station} variant="favorites" playlistName="favorites" headingLevel={2} showVotes />)}
          </div>
          {stations.length > visibleCount && (
            <div className="mt-8 flex justify-center">
              <button type="button" className="min-h-11 rounded-[25px] bg-white/20 px-[21px] text-sm font-bold hover:bg-white/30" onClick={() => setVisibleCount(count => count + PAGE_SIZE)}>
                {t('btn_load_more', language === 'tr' ? 'Daha fazla göster' : 'See more')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
