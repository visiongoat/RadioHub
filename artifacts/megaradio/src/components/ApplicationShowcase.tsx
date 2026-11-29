import { getApplicationShowcaseCopy } from '@workspace/seo-shared/static-page-seo-templates';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Download } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { apiFetch } from '@/lib/queryClient';
import { applicationStoreUrl, desktopInstallerUrl } from '@/lib/application-downloads';
import './application-showcase.css';

const artworkPath = '/images/about-applications/';
const appleListing = 'https://apps.apple.com/app/id6759302561';
const androidListing = 'https://play.google.com/store/apps/details?id=com.megaradio';

type Platform = {
  id: string;
  title: string;
  logo: string;
  listing?: string;
  directory?: string;
};

function PlatformMark({ logo }: { logo: Platform['logo'] }) {
  return <img className={`app-store-badge__mark app-store-badge__mark--${logo}`} src={artworkPath + logo + '.svg'} alt="" width="24" height="24" />;
}

type StoreOption = {
  platform: Platform;
  label?: string;
  description?: string;
  href?: string;
  download?: boolean;
};

function StoreBadge({ platform, label = platform.title, description, href, download = false }: StoreOption) {
  const attributes = download ? { 'data-installer': platform.id } : { 'data-store-platform': platform.id };
  const content = <>
    <span className="app-store-badge__icon">{download ? <Download size={18} aria-hidden="true" /> : <PlatformMark logo={platform.logo} />}</span>
    <span className="app-store-badge__copy"><strong>{label}</strong>{description && <small>{description}</small>}</span>
    {href && !download && <ArrowUpRight className="app-store-badge__arrow" size={12} aria-hidden="true" />}
  </>;
  if (!href) return <div className="app-store-badge" {...attributes}>{content}</div>;
  return (
    <a className="app-store-badge" href={href} download={download || undefined} aria-label={download ? `${platform.title} · ${label}` : undefined}
      target={download ? undefined : '_blank'} rel={download ? undefined : 'noopener noreferrer'} {...attributes}>
      {content}
    </a>
  );
}

function StoreOptions({ options, pending, allPending, testId }: {
  options: StoreOption[];
  pending: string;
  allPending: boolean;
  testId?: string;
}) {
  return (
    <div className="application-showcase__option-panel" data-testid={testId}>
      <div className="application-showcase__badges">
        {options.map(option => (
          <StoreBadge key={option.platform.id + (option.download ? '-installer' : '')}
            {...option} description={allPending ? undefined : option.description} />
        ))}
      </div>
      {allPending && <div className="application-showcase__option-status">{pending}</div>}
    </div>
  );
}

function StoreDirectory({ title, pending, platforms }: { title: string; pending: string; platforms: Platform[] }) {
  return (
    <section className="application-showcase__directory" aria-labelledby="applications-store-title">
      <h2 id="applications-store-title">{title}</h2>
      <div className="application-showcase__store-scroll" tabIndex={0} role="region" aria-labelledby="applications-store-title">
        <ul className="application-showcase__stores">
          {platforms.map(platform => {
            const href = platform.listing || platform.directory;
            const mark = <><span className="application-showcase__store-mark"><PlatformMark logo={platform.logo} /></span><span>{platform.title}</span></>;
            return (
              <li key={platform.id} data-store-platform={platform.id} data-available={Boolean(platform.listing)}>
                {href
                  ? <a className="application-showcase__store-name" href={href} target="_blank" rel="noopener noreferrer" title={platform.listing ? undefined : pending}>{mark}</a>
                  : <span className="application-showcase__store-name" title={pending}>{mark}<span className="sr-only"> · {pending}</span></span>}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export function ApplicationShowcase() {
  const { t, language } = useTranslation();
  const tr = language === 'tr';
  const copy = getApplicationShowcaseCopy(language, t);
  const { data: manifest } = useQuery({
    queryKey: ['/api/tv/version'],
    queryFn: async ({ signal }) => {
      const response = await apiFetch('/api/tv/version', { signal, credentials: 'omit' });
      if (!response.ok) throw new Error('Application links unavailable');
      return response.json();
    },
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const pending = t('applications_store_pending', tr ? 'Hazırlanıyor' : 'Coming soon');
  const openStore = t('applications_store_open', tr ? 'Mağazada aç' : 'View in store');
  const mobile: Platform[] = [
    { id: 'ios', title: 'iPhone & iPad', logo: 'apple', listing: applicationStoreUrl(manifest, 'ios') || appleListing + '?platform=iphone' },
    { id: 'android', title: 'Google Play', logo: 'google-play', listing: androidListing },
  ];
  const watch: Platform = { id: 'watch', title: 'Apple Watch', logo: 'apple', listing: appleListing + '?platform=watch' };
  const androidTvListing = applicationStoreUrl(manifest, 'androidtv');
  const televisions: Platform[] = [
    { id: 'samsung', title: 'Samsung TV', logo: 'samsung', directory: 'https://www.samsung.com/us/tvs/smart-tv/samsung-tv-apps/' },
    { id: 'lg', title: 'LG TV', logo: 'lg', directory: 'https://www.lgappstv.com/' },
    { id: 'androidtv', title: 'Android TV', logo: 'google-play', listing: androidTvListing?.includes('id=com.themegaradio.tv') ? undefined : androidTvListing, directory: 'https://play.google.com/store/apps?device=tv' },
    { id: 'tvos', title: 'Apple TV', logo: 'apple', listing: applicationStoreUrl(manifest, 'tvos') },
  ];
  const desktops: Array<Platform & { id: 'macos' | 'windows' }> = [
    { id: 'macos', title: 'macOS', logo: 'apple', listing: applicationStoreUrl(manifest, 'macos') },
    { id: 'windows', title: 'Windows', logo: 'windows', directory: 'https://apps.microsoft.com/' },
  ];
  const fireTv: Platform = { id: 'firetv', title: 'Amazon Appstore', logo: 'amazon', directory: 'https://www.amazon.com/gp/browse.html?node=2350149011' };
  const platforms = [...mobile, watch, ...televisions, fireTv, ...desktops];
  const storeOption = (platform: Platform): StoreOption => ({
    platform, href: platform.listing || platform.directory, description: platform.listing ? openStore : pending,
  });
  const installOptions = desktops.map(platform => {
    const href = desktopInstallerUrl(manifest, platform.id);
    return {
      platform, href, download: true, label: t('applications_installer_download', tr ? 'Doğrudan indir' : 'Direct download'),
      description: href ? undefined : pending,
    };
  });

  return (
    <section id="applications" className="application-showcase" aria-labelledby="applications-showcase-title">
      <div className="application-showcase__chapters">
        <div className="application-showcase__intro">
          <div className="application-showcase__intro-mark" aria-hidden="true">
            <img src={artworkPath + 'devices-monitor.svg'} alt="" />
            <img src={artworkPath + 'devices-tablet.svg'} alt="" />
            <img src={artworkPath + 'devices-phone.svg'} alt="" />
          </div>
          <h1 id="applications-showcase-title">{copy.title}</h1>
          <p>{copy.intro}</p>
        </div>

        <div className="application-showcase__row application-showcase__row--mobile">
          <div className="application-showcase__art application-showcase__art--mobile" aria-hidden="true">
            <img className="application-showcase__phone" src={artworkPath + 'phone.webp'} alt="" width="660" height="1742" loading="lazy" decoding="async" />
            <img className="application-showcase__watch" src={artworkPath + 'watch.webp'} alt="" width="700" height="837" loading="lazy" decoding="async" />
          </div>
          <div className="application-showcase__copy">
            <h2>{copy.mobileTitle}</h2>
            <p>{copy.mobile}</p>
            <div className="application-showcase__badges">{mobile.map(platform => <StoreBadge key={platform.id} {...storeOption(platform)} />)}</div>
          </div>
        </div>

        <div className="application-showcase__row application-showcase__row--tv">
          <div className="application-showcase__art">
            <img src={artworkPath + 'tv.webp'} alt="" width="1500" height="1237" loading="lazy" decoding="async" />
          </div>
          <div className="application-showcase__copy">
            <h2>{copy.tvTitle}</h2>
            <p>{copy.tv}</p>
            <StoreOptions options={televisions.map(storeOption)} pending={pending}
              allPending={televisions.every(platform => !platform.listing)} testId="about-tv-platforms" />
          </div>
        </div>

        <div className="application-showcase__row application-showcase__row--desktop">
          <div className="application-showcase__art">
            <img src={artworkPath + 'desktop.webp'} alt="" width="1254" height="739" loading="lazy" decoding="async" />
          </div>
          <div className="application-showcase__copy">
            <h2>{copy.desktopTitle}</h2>
            <p>{copy.desktop}</p>
            <StoreOptions options={[...desktops.map(storeOption), ...installOptions]} pending={pending}
              allPending={desktops.every(platform => !platform.listing) && installOptions.every(option => !option.href)} />
          </div>
        </div>
      </div>
      <div className="container">
        <StoreDirectory title={copy.storeTitle} pending={pending} platforms={platforms} />
      </div>
    </section>
  );
}
