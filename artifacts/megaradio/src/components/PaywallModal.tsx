import { useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Check, Loader2, X } from "lucide-react";
import { useAuth } from '@/hooks/useAuth';
import { useSubscriptionCheckout } from "@/hooks/useSubscriptionCheckout";
import { fmtPrice, isAdFreeSubscription } from "@/lib/premium";
import { useSubscriptionPlans } from '@/hooks/useSubscriptionPlans';
import { useTranslation } from '@/hooks/useTranslation';
import { subscriptionCopy } from '@/lib/subscription-copy';
import { premiumInvitationCopy } from '@/lib/listener-invitation';
import { offerUrl, premiumPlans, type PremiumPlan } from '@/lib/subscription-offers';
import { ManageSubscriptionButton } from './ManageSubscriptionButton';

import { Link } from 'wouter';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { withAuthReturnTo } from '@/lib/safe-auth-return';
import './premium-offer.css';

const benefits: Record<string, readonly [string, string, string, string, string, string]> = {
  en: ['No MegaRadio banner ads', 'Follow up to 2,000 listeners', 'Up to 50 new follows a day', 'Premium badge in games', 'Cancel anytime', 'Already paid?'],
  tr: ['MegaRadio’da reklam bantları kalkar', '2.000 kişiye kadar takip', 'Günde 50 yeni takip hakkı', 'Oyunlarda Premium rozeti', 'İstediğin an iptal et', 'Daha önce satın aldın mı?'],
  de: ['Keine MegaRadio-Werbebanner', 'Bis zu 2.000 Personen folgen', 'Bis zu 50 neue Kontakte pro Tag', 'Premium-Abzeichen in Spielen', 'Jederzeit kündbar', 'Schon bezahlt?'],
  es: ['Sin banners de MegaRadio', 'Sigue a 2.000 oyentes', 'Sigue hasta 50 personas nuevas al día', 'Insignia Premium en juegos', 'Cancela cuando quieras', '¿Ya pagaste?'],
  fr: ['Sans bannières MegaRadio', 'Suivez jusqu’à 2 000 auditeurs', 'Jusqu’à 50 nouveaux suivis par jour', 'Badge Premium dans les jeux', 'Résiliable à tout moment', 'Déjà payé ?'],
  it: ['Niente banner su MegaRadio', 'Segui fino a 2.000 ascoltatori', 'Segui fino a 50 nuove persone al giorno', 'Badge Premium nei giochi', 'Disdici quando vuoi', 'Hai già pagato?'],
  pt: ['Sem banners no MegaRadio', 'Segue até 2.000 ouvintes', 'Até 50 novos perfis por dia', 'Distintivo Premium nos jogos', 'Cancela quando quiseres', 'Já pagaste?'],
  ru: ['Без баннеров MegaRadio', 'До 2 000 подписок на слушателей', 'До 50 новых подписок в день', 'Значок Premium в играх', 'Отмена в любое время', 'Уже оплатили?'],
  ar: ['بلا إعلانات بانر على MegaRadio', 'تابع حتى ٢٬٠٠٠ مستمع', 'تابع حتى ٥٠ شخصًا جديدًا يوميًا', 'شارة Premium في الألعاب', 'ألغِ في أي وقت', 'هل دفعت بالفعل؟'],
  he: ['ללא באנרים ב־MegaRadio', 'מעקב אחרי עד 2,000 מאזינים', 'עד 50 מעקבים חדשים ביום', 'תג Premium במשחקים', 'אפשר לבטל בכל עת', 'כבר שילמת?'],
  hi: ['MegaRadio पर बैनर विज्ञापन नहीं', '2,000 श्रोताओं तक को फ़ॉलो करें', 'हर दिन 50 नए लोगों तक को फ़ॉलो करें', 'गेम में Premium बैज', 'कभी भी रद्द करें', 'पहले ही भुगतान किया है?'],
  ja: ['MegaRadio のバナー広告を非表示', '最大2,000人をフォロー', '毎日最大50人を新たにフォロー', 'ゲームでの Premium バッジ', 'いつでも解約可能', 'お支払い済みですか？'],
  ko: ['MegaRadio 배너 광고 제거', '최대 2,000명 팔로우', '매일 최대 50명 새로 팔로우', '게임 내 Premium 배지', '언제든지 취소 가능', '이미 결제하셨나요?'],
  zh: ['移除 MegaRadio 横幅广告', '最多关注 2,000 位听众', '每天最多新增 50 个关注', '游戏内 Premium 徽章', '可随时取消', '已经付款？'],
};

const legalLabels: Record<string, readonly [string, string]> = {
  en: ['Terms & Conditions', 'Privacy Policy'], tr: ['Kullanım koşulları', 'Gizlilik politikası'],
  de: ['Nutzungsbedingungen', 'Datenschutz'], es: ['Términos y condiciones', 'Privacidad'],
  fr: ['Conditions d’utilisation', 'Confidentialité'], it: ['Termini e condizioni', 'Privacy'],
  pt: ['Termos e condições', 'Privacidade'], ru: ['Условия использования', 'Конфиденциальность'],
  ar: ['الشروط والأحكام', 'سياسة الخصوصية'], he: ['תנאי שימוש', 'מדיניות פרטיות'],
  hi: ['नियम और शर्तें', 'गोपनीयता नीति'], ja: ['利用規約', 'プライバシーポリシー'],
  ko: ['이용약관', '개인정보 처리방침'], zh: ['使用条款', '隐私政策'],
};

const periods: Record<string, readonly [string, string, string]> = {
  en: ['Annual', 'Every 3 months', 'Monthly'],
  tr: ['Yıllık', '3 aylık', 'Aylık'],
  de: ['Jährlich', 'Alle 3 Monate', 'Monatlich'],
  es: ['Anual', 'Cada 3 meses', 'Mensual'],
  fr: ['Annuel', 'Tous les 3 mois', 'Mensuel'],
  it: ['Annuale', 'Ogni 3 mesi', 'Mensile'],
  pt: ['Anual', 'A cada 3 meses', 'Mensal'],
  ru: ['Ежегодно', 'Каждые 3 месяца', 'Ежемесячно'],
  ar: ['سنويًا', 'كل ٣ أشهر', 'شهريًا'],
  he: ['שנתי', 'כל 3 חודשים', 'חודשי'],
  hi: ['वार्षिक', 'हर 3 महीने', 'मासिक'],
  ja: ['年額', '3か月ごと', '月額'],
  ko: ['매년', '3개월마다', '매월'],
  zh: ['每年', '每 3 个月', '每月'],
};

const secureCheckout: Record<string, string> = {
  "tr": "Güvenli ödeme. Ödemeden önce son fiyatı ve faturalandırma koşullarını kontrol edin.",
  "de": "Sichere Zahlung. Prüfe den Endpreis und die Abrechnungsbedingungen vor dem Bezahlen.",
  "es": "Pago seguro. Revisa el precio final y las condiciones de facturación antes de pagar.",
  "fr": "Paiement sécurisé. Vérifiez le prix final et les conditions de facturation avant de payer.",
  "it": "Pagamento sicuro. Controlla il prezzo finale e le condizioni di fatturazione prima di pagare.",
  "pt": "Pagamento seguro. Confira o preço final e as condições de cobrança antes de pagar.",
  "ru": "Безопасная оплата. Перед оплатой проверьте итоговую цену и условия списания средств.",
  "ar": "دفع آمن. راجع السعر النهائي وشروط الفوترة قبل الدفع.",
  "he": "תשלום מאובטח. בדקו את המחיר הסופי ותנאי החיוב לפני התשלום.",
  "hi": "सुरक्षित भुगतान। भुगतान से पहले अंतिम कीमत और बिलिंग की शर्तें जाँचें।",
  "ja": "安全なお支払い。お支払い前に最終価格と請求条件をご確認ください。",
  "ko": "안전한 결제. 결제 전에 최종 가격과 청구 조건을 확인하세요.",
  "zh": "安全付款。付款前请核对最终价格和计费条款。",
  "en": "Secure checkout. Review the final price and billing terms before paying."
};

interface PaywallModalProps {
  open: boolean;
  onClose: () => void;
  initialPlan?: PremiumPlan;
}

export function PaywallModal({ open, onClose, initialPlan = 'premium_yearly' }: PaywallModalProps) {
  const [selected, select] = useState(initialPlan);
  const { language, t } = useTranslation();
  const copy = subscriptionCopy(language);
  const { getLocalizedUrl } = useSeoRouting();
  const features = benefits[language] ?? benefits.en;
  const { user, isLoading, error: accountError } = useAuth();
  const active = isAdFreeSubscription(user?.subscription);
  const { loading, error, checkout } = useSubscriptionCheckout({ onUnauthenticated: onClose });
  const catalog = useSubscriptionPlans(open && !isLoading && !active && !accountError);
  const [terms, privacy] = legalLabels[language] ?? legalLabels.en;
  const labels = periods[language] ?? periods.en;
  const plans = premiumPlans.map((id, index) => {
    const plan = catalog.plans.find(item => item.planId === id);
    const price = plan && fmtPrice(plan.amount, plan.currency, language);
    return { id, label: labels[index], price: price && catalog.canCheckout(id) ? price : null };
  });
  const pending = !accountError && catalog.isPending;
  const ready = !accountError && plans.some(plan => plan.id === selected && plan.price);

  if (!open || isLoading) return null;
  // Paddle must own keyboard focus and pointer events while its overlay is open.
  if (loading) return <div role="status" className="fixed inset-0 z-50 grid place-items-center bg-black/70">
    <Loader2 className="animate-spin text-white" aria-label={copy.continuePayment} />
  </div>;

  return (
    <Dialog open onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent dismiss={false} data-testid="premium-offer"
        onOpenAutoFocus={event => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus({ preventScroll: true });
        }}
        dir={language === 'ar' || language === 'he' ? 'rtl' : 'ltr'}
        className="premium-offer">
        <button type="button" className="premium-offer__close" aria-label={t('close', 'Close')} onClick={onClose}>
          <X aria-hidden size={21} />
        </button>
        <DialogTitle className="premium-offer__brand">
          <img src="/images/premium/premium-brand.svg" width="52" height="52" alt="" />
          <span>MegaRadio <strong>Premium</strong></span>
        </DialogTitle>
        <DialogDescription className={active ? 'my-5' : 'sr-only'}>
          {active ? copy.active : premiumInvitationCopy(language).description}
        </DialogDescription>
        {active ? <ManageSubscriptionButton /> : <>
          <ul className="premium-offer__benefits">
            {features.slice(0, 4).map(feature => (
              <li key={feature}><Check size={17} aria-hidden />{feature}</li>
            ))}
          </ul>
          {pending ? <div role="status" className="flex justify-center"><Loader2 className="animate-spin" aria-label={copy.checking} /></div> : <>
            <div className="premium-offer__plans">
              {plans.map(({ id, label, price }) => (
                <button key={id} type="button" aria-pressed={selected === id} disabled={!price || !!accountError}
                  aria-label={label + ' ' + (price || '—') + ', ' + features[4]} onClick={() => select(id)}>
                  <span className="premium-offer__radio" />
                  <span><bdi>{price || '—'}</bdi> / {label}<small> · {features[4]}</small></span>
                </button>
              ))}
            </div>
            {!ready && <p role="status" className="text-sm text-amber-300">{copy.unavailable}</p>}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <Button className="premium-offer__buy" onClick={() => checkout(selected)} disabled={!ready}>
              {user ? copy.continuePayment : copy.signIn}
            </Button>
            <div className="premium-offer__fine">
              <p>{copy.broadcastAds}</p>
              <p>{t('premium_secure_checkout', secureCheckout[language] ?? secureCheckout.en)}</p>
              <Link href={user ? getLocalizedUrl('/premium/success') : withAuthReturnTo(getLocalizedUrl('/login'), offerUrl(language, selected))} onClick={onClose}>
                {features[5]}
              </Link>
              <div>
                <Link href={getLocalizedUrl('/terms-and-conditions')} onClick={onClose}>{t('terms_conditions', terms)}</Link>
                <Link href={getLocalizedUrl('/privacy-policy')} onClick={onClose}>{t('privacy_policy', privacy)}</Link>
              </div>
            </div>
          </>}
        </>}
      </DialogContent>
    </Dialog>
  );
}
