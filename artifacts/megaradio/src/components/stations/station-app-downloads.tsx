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
  return (
    <aside className="station-about__apps" aria-labelledby="station-app-downloads-title">
      <h3 id="station-app-downloads-title">{t('applications_download_app', language === 'tr' ? 'Uygulamayı indir' : 'Download App')}</h3>
      <StoreBadges />
    </aside>
  );
}

function StoreBadges() {
  const { language } = useTranslation();
  const copy = applicationDownloadCopy(language);
  const stores = [
    { name: 'App Store', icon: 'apple', description: copy.appStore, href: APPLE_APP_LISTING + '?platform=iphone' },
    { name: 'Google Play', icon: 'google-play', description: copy.playStore, href: ANDROID_APP_LISTING },
  ];

  return (
    <div className="station-about__badges">
      {stores.map(({ name, icon, description, href }) => (
        <a key={name} href={href} target="_blank" rel="noopener noreferrer">
          {icon === 'apple' ? (
            <span className="station-about__store-icon" aria-hidden="true">
              <picture>
                <source media="(min-width: 768px)" srcSet="/icons/playing-section/store-apple-desktop.svg" />
                <img src="/icons/playing-section/store-apple.svg" alt="" />
              </picture>
            </span>
          ) : (
            <span className="station-about__store-icon station-about__google-icon" aria-hidden="true">
              {playIconParts.map((position, index) => (
                <picture key={position.left} style={position}>
                  <source media="(min-width: 768px)" srcSet={`/icons/playing-section/store-play-${index + 1}-desktop.svg`} />
                  <img src={`/icons/playing-section/store-play-${index + 1}.svg`} alt="" />
                </picture>
              ))}
            </span>
          )}
          <span><small>{description}</small><strong>{name}</strong></span>
        </a>
      ))}
    </div>
  );
}

const appBannerCopy: Record<string, [string, string, string, string]> = {
  en: ['For More ', 'Freedom', 'Download The App', 'Apple Watch support'],
  tr: ['Daha ', 'özgür dinle', 'Uygulamayı indir', 'Apple Watch desteği'],
  de: ['Mehr ', 'Freiheit', 'App herunterladen', 'Auch für Apple Watch'],
  es: ['Más ', 'libertad', 'Descarga la app', 'También en Apple Watch'],
  it: ['Più ', 'libertà', 'Scarica l’app', 'Anche su Apple Watch'],
  fr: ['Plus de ', 'liberté', 'Téléchargez l’appli', 'Aussi sur Apple Watch'],
  pt: ['Mais ', 'liberdade', 'Baixe o app', 'Também no Apple Watch'],
  ru: ['Больше ', 'свободы', 'Скачайте приложение', 'Поддержка Apple Watch'],
  ar: ['المزيد من ', 'الحرية', 'نزّل التطبيق', 'يدعم Apple Watch'],
  he: ['יותר ', 'חופש', 'הורידו את האפליקציה', 'תמיכה ב־Apple Watch'],
  ja: ['もっと', '自由に', 'アプリをダウンロード', 'Apple Watch 対応'],
  zh: ['畅享更多', '自由', '下载应用', '支持 Apple Watch'],
  ko: ['더 큰 ', '자유', '앱 다운로드', 'Apple Watch 지원'],
  hi: ['और ', 'आज़ादी', 'ऐप डाउनलोड करें', 'Apple Watch का समर्थन'],
};

export function StationAppBanner() {
  const { language } = useTranslation();
  const [lead, accent, action, watch] = appBannerCopy[language] ?? appBannerCopy.en;
  return (
    <div className="container hidden md:block">
      <aside className="station-app-banner" aria-labelledby="station-app-banner-title">
        <div className="station-app-banner__content">
          <h2 id="station-app-banner-title">{lead}<span>{accent}</span><br />{action}</h2>
          <StoreBadges />
        </div>
        <img className="station-app-banner__devices" src="/images/devices.webp" width="481" height="648"
          loading="lazy" decoding="async" alt="" />
        <a className="station-app-banner__watch" href={APPLE_APP_LISTING + '?platform=watch'}
          target="_blank" rel="noopener noreferrer">{watch}</a>
      </aside>
    </div>
  );
}
