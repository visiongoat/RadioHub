import { useTranslation } from '@/hooks/useTranslation';
import { ANDROID_APP_LISTING, APPLE_APP_LISTING, applicationDownloadCopy } from '@/lib/application-downloads';

const playIconParts = [
  { left: '9.43%', top: 0 },
  { left: '3.13%', top: '5.93%' },
  { left: '59.59%', top: '31.5%' },
  { left: '9.23%', top: '52.32%' },
];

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
            {icon === 'apple' ? (
              <span className="station-about__store-icon" aria-hidden="true">
                <img src="/icons/playing-section/store-apple.svg" alt="" />
              </span>
            ) : (
              <span className="station-about__store-icon station-about__google-icon" aria-hidden="true">
                {playIconParts.map((position, index) => (
                  <img key={position.left} src={`/icons/playing-section/store-play-${index + 1}.svg`} alt="" style={position} />
                ))}
              </span>
            )}
            <span><small>{description}</small><strong>{name}</strong></span>
          </a>
        ))}
      </div>
    </aside>
  );
}
