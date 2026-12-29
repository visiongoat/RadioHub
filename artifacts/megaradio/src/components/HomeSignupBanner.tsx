import { OfferLink } from '@/components/OfferLink';
import { offerUrl } from '@/lib/subscription-offers';
import { Link } from 'wouter';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { premiumInvitationCopy, type Invitation } from '@/lib/listener-invitation';
import './home-signup-banner.css';

const signupSubtitles: Record<string, string> = {
  en: 'Favorites, listening stats and more', tr: 'Favoriler, dinleme istatistikleri ve daha fazlası',
  de: 'Favoriten, Hörstatistiken und mehr', es: 'Favoritos, estadísticas de escucha y más',
  fr: 'Favoris, statistiques d’écoute et plus encore', it: 'Preferiti, statistiche di ascolto e altro',
  pt: 'Favoritos, estatísticas de escuta e muito mais', ru: 'Избранное, статистика прослушиваний и многое другое',
  ar: 'المفضلة وإحصاءات الاستماع والمزيد', he: 'מועדפים, נתוני האזנה ועוד',
  hi: 'पसंदीदा स्टेशन, सुनने के आँकड़े और बहुत कुछ', ja: 'お気に入り、聴取データなど',
  ko: '즐겨찾기, 청취 통계 등', zh: '收藏、收听统计等更多功能',
};

export default function HomeSignupBanner({ invitation = 'signup' }: { invitation?: Invitation }) {
  const { t, language } = useTranslation();
  const premium = invitation === 'premium' ? premiumInvitationCopy(language) : null;
  const { getLocalizedUrl } = useSeoRouting();

  return (
    <div className={premium ? 'home-signup-banner home-signup-banner--member' : 'home-signup-banner'} data-testid={premium ? 'premium-banner' : 'signup-banner'}>
      <div className="home-signup-banner__copy">
        <h2 className="home-signup-banner__title">{premium ? 'MegaRadio Premium' : (language === 'tr' ? 'Daha fazla özellik için kaydol' : t('sign_up_for_more_features', 'Sign up for more features'))}</h2>
        <p>{premium?.description ?? t('favorites_listening_stats_and_more', signupSubtitles[language] ?? signupSubtitles.en)}</p>
        {premium ? <>
          <OfferLink href={offerUrl(language)} className="home-signup-banner__button" data-testid="premium-banner-button">
            {premium.action}
          </OfferLink>
          <OfferLink href={offerUrl(language, 'remove_ads')} offer="remove_ads" className="home-signup-banner__ad-free">
            {premium.title}
          </OfferLink>
        </> : <Link href={getLocalizedUrl('/signup')} className="home-signup-banner__button" data-testid="signup-banner-button">
          {t('sign_up', language === 'tr' ? 'Kayıt ol' : 'Sign Up')}
        </Link>}
      </div>
      <picture>
        <source
          type="image/webp"
          srcSet="/images/signup-listener-420w.webp 420w, /images/signup-listener-840w.webp 840w, /images/signup-listener-1312w.webp 1312w"
          sizes="(max-width: 639px) min(46vw, 190px), (max-width: 767px) calc(36vw - 17.28px), (max-width: 1023px) calc(36vw - 23.04px), (max-width: 1279px) calc(30.8458vw - 29.612px), (max-width: 1511px) calc(30.8458vw - 49.353px), 372px"
        />
        <img
          src="/images/signup-listener.png"
          width={1312}
          height={1592}
          alt=""
          loading="lazy"
          decoding="async"
          className="home-signup-banner__image"
        />
      </picture>
    </div>
  );
}
