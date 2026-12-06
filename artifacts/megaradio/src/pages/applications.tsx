import { useQuery } from '@tanstack/react-query';
import { getApplicationsDesktopDescription, getApplicationsTvDescription } from '@workspace/seo-shared/static-page-seo-templates';
import type { ReactNode } from 'react';
import { AppDownloadLink } from '@/components/links/AppDownloadLink';
import { SeoHead } from '@/components/SeoHead';
import { useTranslation } from '@/hooks/useTranslation';
import {
  ANDROID_APP_LISTING, APPLE_APP_LISTING, applicationDownloadCopy, applicationStoreUrl, desktopInstallerUrl,
} from '@/lib/application-downloads';
import { resolveApiUrl } from '@/lib/queryClient';

const artwork = '/images/applications/';

function StoreBadge({ store, href, label, unavailableLabel }: {
  store: 'apple' | 'play';
  href?: string;
  label: string;
  unavailableLabel: string;
}) {
  return (
    <AppDownloadLink className="applications-badge" link={href} unavailableLabel={unavailableLabel}>
      <span className={`applications-badge__art applications-badge__art--${store}`} aria-hidden="true">
        <img className="applications-badge__mark" src={`${artwork}${store}-mark.svg`} alt="" />
        <span className="applications-badge__wordmark">
          <img src={`${artwork}${store}-download.svg`} alt="" />
          <img src={`${artwork}${store}-store.svg`} alt="" />
        </span>
      </span>
      <span className="sr-only">{label}</span>
    </AppDownloadLink>
  );
}

function TvStoreBadge({ name, store, icon, href, unavailableLabel }: {
  name: string;
  store: string;
  icon: string;
  href?: string;
  unavailableLabel: string;
}) {
  return (
    <AppDownloadLink className="applications-badge applications-badge--tv" link={href} unavailableLabel={unavailableLabel}>
      <img src={icon} width="24" height="24" alt="" />
      <span className="applications-badge__tv-label"><small>{store}</small><strong>{name}</strong></span>
    </AppDownloadLink>
  );
}

function ApplicationDetails({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="applications-copy">
      <h2>{title}</h2>
      <p>{description}</p>
      <div className="applications-downloads">{children}</div>
    </section>
  );
}

export function Applications() {
  const { t, language } = useTranslation();
  const { data: manifest } = useQuery({
    queryKey: ['/api/tv/version'],
    queryFn: async ({ signal }) => {
      const response = await fetch(resolveApiUrl('/api/tv/version'), { signal, credentials: 'omit' });
      if (!response.ok) throw new Error('App download configuration unavailable');
      return response.json();
    },
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const copy = applicationDownloadCopy(language);
  const unavailableLabel = t('application_download_unavailable', copy.unavailable);
  const appleLabel = t('application_download_on', copy.appStore);
  const playLabel = t('application_get_it_on', copy.playStore);
  const android = applicationStoreUrl(manifest, 'android');
  const androidTv = applicationStoreUrl(manifest, 'androidtv');
  const samsungGuide = language === 'tr'
    ? 'https://www.samsung.com/tr/support/tv-audio-video/how-can-i-download-apps-to-samsung-tv/'
    : 'https://www.samsung.com/uk/support/tv-audio-video/how-do-i-manage-apps-on-my-smart-tv/';
  const ios = applicationStoreUrl(manifest, 'ios') ?? `${APPLE_APP_LISTING}?platform=iphone`;
  const mac = applicationStoreUrl(manifest, 'macos') ?? `${APPLE_APP_LISTING}?platform=mac`;
  const windowsStore = applicationStoreUrl(manifest, 'windows');
  const windows = windowsStore ?? desktopInstallerUrl(manifest, 'windows');

  return (
    <div className="applications-page">
      <SeoHead pageType="applications" />
      <div className="applications-intro">
        <div className="applications-intro__devices" aria-hidden="true" />
        <h1>{t('applications_page_title') || 'Applications'}</h1>
        <p>{t('applications_description') || 'Listen to your favorite stations on your phone, watch, TV and computer.'}</p>
      </div>

      <div className="applications-art applications-art--tv">
        <img src="/images/tv-app.webp" alt="" width={1307} height={841} decoding="async" />
      </div>
      <ApplicationDetails title={t('applications_tv_title', 'Smart TV Apps')} description={getApplicationsTvDescription(language, t)}>
        <TvStoreBadge name="Samsung TV" store="Smart Hub" icon="/images/about-applications/samsung.svg" href={samsungGuide} unavailableLabel={unavailableLabel} />
        <TvStoreBadge name="LG TV" store="Content Store" icon="/images/about-applications/lg.svg" href="https://www.lgappstv.com/" unavailableLabel={unavailableLabel} />
        <TvStoreBadge name="Android TV" store="Google Play" icon={`${artwork}play-mark.svg`} href={androidTv && new URL(androidTv).searchParams.get('id') !== 'com.themegaradio.tv' ? androidTv : undefined} unavailableLabel={unavailableLabel} />
      </ApplicationDetails>

      <div className="applications-art applications-art--mobile">
        <img className="applications-art__phone" src={`${artwork}phone.webp`} alt="" width={1423} height={1848} loading="lazy" decoding="async" />
        <img className="applications-art__watch" src={`${artwork}watch.webp`} alt="" width={1283} height={1491} loading="lazy" decoding="async" />
      </div>
      <ApplicationDetails title={t('applications_mobile_title') || 'Mobile App'} description={t('applications_mobile_description') || 'Download Mega Radio for iPhone, iPad and Android.'}>
        <StoreBadge store="apple" href={ios} label={`${appleLabel} App Store`} unavailableLabel={unavailableLabel} />
        <StoreBadge store="play" href={android && new URL(android).searchParams.get('id') !== 'com.themegaradio' ? android : ANDROID_APP_LISTING} label={`${playLabel} Google Play`} unavailableLabel={unavailableLabel} />
      </ApplicationDetails>

      <div className="applications-art applications-art--desktop">
        <img src="/images/app-on-mac.webp" alt="" width={1506} height={888} loading="lazy" decoding="async" />
      </div>
      <ApplicationDetails title={t('applications_desktop_title') || 'Desktop App'} description={getApplicationsDesktopDescription(language, t)}>
        <StoreBadge store="apple" href={mac} label={`${appleLabel} macOS · App Store`} unavailableLabel={unavailableLabel} />
        <AppDownloadLink className="applications-badge applications-badge--windows" link={windows} unavailableLabel={unavailableLabel}>
          <img src="/images/about-applications/windows.svg" width="19" height="19" alt="" />
          <span><strong>Windows</strong>{windows && <small>{windowsStore ? 'Microsoft Store' : t('applications_installer_download', language === 'tr' ? 'Doğrudan indir' : 'Direct download')}</small>}</span>
        </AppDownloadLink>
      </ApplicationDetails>
    </div>
  );
}
