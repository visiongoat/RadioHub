import { useRef } from 'react';
import { Link } from 'wouter';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/useAuth';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useSubscriptionCheckout } from '@/hooks/useSubscriptionCheckout';
import { useSubscriptionPlans } from '@/hooks/useSubscriptionPlans';
import { useTranslation } from '@/hooks/useTranslation';
import { fmtPrice, isAdFreeSubscription, type PlanInfo } from '@/lib/premium';
import { premiumInvitationCopy } from '@/lib/listener-invitation';
import { subscriptionCopy } from '@/lib/subscription-copy';
import { withAuthReturnTo } from '@/lib/safe-auth-return';
import hero from '@/assets/remove-ads-hero.png';
import './remove-ads-offer.css';

const PLAN = 'remove_ads';
const text: Record<string, [string, string, string, string]> = {
  tr: ['Reklamlardan sıkıldın mı?', 'Premium almadan MegaRadio’daki reklam bantlarını kaldır.', 'Tek seferlik ödeme', 'Daha önce satın aldın mı?'],
  en: ['Tired of seeing ads?', 'Remove MegaRadio banner ads without a Premium subscription.', 'One-time payment', 'Already paid?'],
  de: ['Genug von Werbung?', 'Entferne die Werbebanner von MegaRadio ohne Premium-Abo.', 'Einmalige Zahlung', 'Schon bezahlt?'],
  es: ['¿Te cansan los anuncios?', 'Quita los anuncios de MegaRadio sin suscribirte a Premium.', 'Pago único', '¿Ya pagaste?'],
  fr: ['Assez des publicités ?', 'Retire les bannières MegaRadio sans abonnement Premium.', 'Paiement unique', 'Déjà payé ?'],
  it: ['Stanco della pubblicità?', 'Rimuovi i banner di MegaRadio senza abbonarti a Premium.', 'Pagamento unico', 'Hai già pagato?'],
  pt: ['Cansado de anúncios?', 'Remova os banners do MegaRadio sem assinar o Premium.', 'Pagamento único', 'Já pagou?'],
  ru: ['Надоела реклама?', 'Уберите баннеры MegaRadio без подписки Premium.', 'Разовый платёж', 'Уже оплатили?'],
  ar: ['مللت من الإعلانات؟', 'أزل إعلانات البانر على MegaRadio دون اشتراك Premium.', 'دفعة واحدة', 'دفعت من قبل؟'],
  he: ['נמאס מהפרסומות?', 'הסרת באנרים ב־MegaRadio ללא מנוי Premium.', 'תשלום חד־פעמי', 'כבר שילמת?'],
  hi: ['विज्ञापनों से परेशान हैं?', 'Premium सदस्यता के बिना MegaRadio के बैनर विज्ञापन हटाएँ।', 'एक बार भुगतान', 'पहले ही भुगतान किया है?'],
  ja: ['広告が気になりますか？', 'Premiumに加入せずにMegaRadioのバナー広告を削除できます。', '一括払い', 'お支払い済みですか？'],
  ko: ['광고가 불편하신가요?', 'Premium 구독 없이 MegaRadio 배너 광고를 제거하세요.', '일회성 결제', '이미 결제하셨나요?'],
  zh: ['不想看到广告？', '无需订阅 Premium，即可移除 MegaRadio 的横幅广告。', '一次性付款', '已经付款？'],
};

function billingLabel(plan: PlanInfo, language: string, once: string) {
  const { billingInterval: unit, billingFrequency: frequency } = plan;
  if (unit === null && frequency === null) return once;
  if ((unit === 'month' || unit === 'year') && frequency && Number.isSafeInteger(frequency) && frequency > 0) {
    return '/ ' + new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'long' }).format(frequency);
  }
  return '';
}

export function RemoveAdsOffer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { language, t } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const { user, isLoading, error: accountError } = useAuth();
  const active = isAdFreeSubscription(user?.subscription);
  const premiumUrl = getLocalizedUrl('/premium');
  const returnTo = premiumUrl + '?plan=' + PLAN;
  const catalog = useSubscriptionPlans(open && !isLoading && !active && !accountError);
  const { checkout, loading, error } = useSubscriptionCheckout({ returnTo });
  const content = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  if (isLoading || active || (!open && !loading)) return null;

  const [headline, description, once, paid] = text[language] ?? text.en;
  const copy = subscriptionCopy(language);
  const { title, action } = premiumInvitationCopy(language);
  const plan = catalog.plans.find(item => item.planId === PLAN);
  const label = plan && billingLabel(plan, language, once);
  const price = plan && fmtPrice(plan.amount, plan.currency, language);
  const available = !accountError && !!price && !!label && plan?.checkoutAvailable === true && catalog.canCheckout(PLAN);
  const login = withAuthReturnTo(getLocalizedUrl('/login'), returnTo);
  // Release the focus trap and document pointer lock while Paddle owns the payment overlay.
  if (loading) return <div role="status" className="fixed inset-0 z-50 grid place-items-center bg-black/70"><Loader2 className="animate-spin text-white" aria-label={copy.continuePayment}/></div>;

  return (
    <Dialog open onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent ref={content} dismiss={false} className="remove-ads-offer" data-testid="remove-ads-offer"
        onOpenAutoFocus={event => {
          event.preventDefault();
          origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          content.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          if (!origin.current?.isConnected) return;
          event.preventDefault();
          origin.current.focus({ preventScroll: true });
        }}>
        <div className="remove-ads-offer__art">
          <img src={hero} width="375" height="436" alt="" />
          <button type="button" aria-label={t('close', 'Close')} onClick={onClose} />
        </div>
        <div className="remove-ads-offer__body">
          <div className="remove-ads-offer__brand">
            <img src="/apple-touch-icon.png" width="50" height="50" alt="" />
            <div>MegaRadio<DialogTitle>{title}</DialogTitle></div>
          </div>
          <p className="remove-ads-offer__headline">{headline}</p>
          <DialogDescription className="remove-ads-offer__description">{description}</DialogDescription>
          <div className="remove-ads-offer__price" role="status">
            {available ? <><strong>{price}</strong> {label}</> : catalog.isPending && !accountError ? '…' : copy.unavailable}
          </div>
          <button type="button" disabled={!available} className="remove-ads-offer__buy"
            onClick={() => checkout(PLAN)}>{user ? title : copy.signIn}</button>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <p className="remove-ads-offer__notice">{copy.broadcastAds}</p>
          <Link className="remove-ads-offer__premium" href={premiumUrl}>{action}</Link>
          <div className="remove-ads-offer__footer">
            <Link href={user ? getLocalizedUrl('/premium/success') : login}>{paid}</Link>
            <div>
              <Link href={getLocalizedUrl('/terms-and-conditions')}>{t('terms_conditions', 'Terms & Conditions')}</Link>
              <Link href={getLocalizedUrl('/privacy-policy')}>{t('privacy_policy', 'Privacy Policy')}</Link>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
