import type { useAuth } from '@/hooks/useAuth';
import type { useTranslation } from '@/hooks/useTranslation';
import { isAdFreeSubscription } from '@/lib/premium';

export type Invitation = 'signup' | 'premium';

export function listenerInvitation({ user, isAuthenticated, isLoading, error }: ReturnType<typeof useAuth>): Invitation | null {
  if (isLoading || error || isAdFreeSubscription(user?.subscription)) return null;
  if (!isAuthenticated) return user ? null : 'signup';
  return user?._id ? 'premium' : null;
}

const premiumCopy: Record<string, [string, string, string]> = {
  tr: ['Reklamları kaldır', 'Premium ile MegaRadio’da reklam bantlarını kaldır. Radyo yayınındaki reklamlar devam edebilir.', 'Premium’a geç'],
  en: ['Remove ads', 'Hide display ads on MegaRadio with Premium. Ads in radio broadcasts may still play.', 'Go Premium'],
  de: ['Werbung entfernen', 'Blende mit Premium Anzeigen auf MegaRadio aus. Werbung im Radioprogramm kann weiterhin laufen.', 'Zu Premium'],
  es: ['Quitar anuncios', 'Oculta los anuncios de MegaRadio con Premium. Las emisoras pueden seguir emitiendo publicidad.', 'Pasar a Premium'],
  fr: ['Supprimer les publicités', 'Masquez les annonces de MegaRadio avec Premium. Les stations peuvent toujours diffuser des publicités.', 'Passer à Premium'],
  it: ['Rimuovi le pubblicità', 'Nascondi gli annunci di MegaRadio con Premium. Le radio possono ancora trasmettere pubblicità.', 'Passa a Premium'],
  pt: ['Remover anúncios', 'Oculte anúncios do MegaRadio com o Premium. As rádios ainda podem transmitir publicidade.', 'Assinar Premium'],
  ru: ['Убрать рекламу', 'С Premium на сайте MegaRadio нет рекламных баннеров. Реклама в эфире может остаться.', 'Перейти на Premium'],
  ar: ['إزالة الإعلانات', 'أخفِ إعلانات MegaRadio مع Premium. قد تستمر إعلانات البث الإذاعي.', 'الترقية إلى Premium'],
  he: ['הסרת פרסומות', 'עם Premium ניתן להסתיר פרסומות באתר MegaRadio. ייתכנו פרסומות בשידורי הרדיו.', 'מעבר ל־Premium'],
  hi: ['विज्ञापन हटाएँ', 'Premium से MegaRadio के विज्ञापन छिपाएँ। रेडियो प्रसारण में विज्ञापन आ सकते हैं।', 'Premium लें'],
  ja: ['広告を非表示に', 'Premium で MegaRadio の表示広告を非表示にできます。放送中の広告は流れる場合があります。', 'Premium に登録'],
  ko: ['광고 제거', 'Premium으로 MegaRadio의 배너 광고를 숨기세요. 방송 중 광고는 계속 나올 수 있습니다.', 'Premium 가입'],
  zh: ['移除广告', '升级到 Premium 可隐藏 MegaRadio 的展示广告。电台节目中仍可能包含广告。', '升级到 Premium'],
};

export function premiumInvitationCopy(language: string) {
  const [title, description, action] = premiumCopy[language] ?? premiumCopy.en;
  return { title, description, action };
}

export function playerInvitationCopy(invitation: Invitation, { language, t }: ReturnType<typeof useTranslation>, modal: boolean) {
  if (invitation === 'premium') return premiumInvitationCopy(language);
  if (language === 'tr') {
    return {
      title: 'MegaRadio’yu sevdin mi?',
      description: 'Ücretsiz kaydol, favorilerine ve dinleme istatistiklerine her yerden eriş.',
      action: 'Kayıt ol',
    };
  }
  return {
    title: modal ? t('signup_modal_title', 'You like MegaRadio?') : t('seems_you_like_megaradio', 'Seems you like MegaRadio!'),
    description: t('signup_modal_description', 'Sign up for free to access your favorites and listening stats anywhere.'),
    action: t('nav_signup', 'Sign Up'),
  };
}
