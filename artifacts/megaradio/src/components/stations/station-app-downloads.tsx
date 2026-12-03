import { useTranslation } from '@/hooks/useTranslation';
import { ANDROID_APP_LISTING, APPLE_APP_LISTING, applicationDownloadCopy } from '@/lib/application-downloads';

export function StationAppDownloads() {
  const { language, t } = useTranslation();
  const copy = applicationDownloadCopy(language);
  const stores = [
    { name: 'App Store', icon: 'apple', description: copy.appStore, href: APPLE_APP_LISTING + '?platform=iphone' },
    { name: 'Google Play', icon: 'google-play', description: copy.playStore, href: ANDROID_APP_LISTING },
  ];

  return (
    <aside className="station-about__apps" aria-labelledby="station-app-downloads-title">
      <h3 id="station-app-downloads-title">{t('applications_download_app', language === 'tr' ? 'Uygulamayı indir' : 'Download App')}</h3>
      <div className="station-about__badges">
        {stores.map(({ name, icon, description, href }) => (
          <a key={name} href={href} target="_blank" rel="noopener noreferrer">
            <img src={`/images/about-applications/${icon}.svg`} alt="" width={24} height={24} />
            <span><small>{description}</small><strong>{name}</strong></span>
          </a>
        ))}
      </div>
    </aside>
  );
}
