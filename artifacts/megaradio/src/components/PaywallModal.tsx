import { useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Check, Crown, Loader2, X } from "lucide-react";
import { useAuth } from '@/hooks/useAuth';
import { useSubscriptionCheckout } from "@/hooks/useSubscriptionCheckout";
import { fmtPrice, isAdFreeSubscription } from "@/lib/premium";
import { useSubscriptionPlans } from '@/hooks/useSubscriptionPlans';
import { useTranslation } from '@/hooks/useTranslation';
import { subscriptionCopy } from '@/lib/subscription-copy';
import { premiumInvitationCopy } from '@/lib/listener-invitation';
import { premiumPlans, type PremiumPlan } from '@/lib/subscription-offers';
import { ManageSubscriptionButton } from './ManageSubscriptionButton';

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
  const { user, isLoading, error: accountError } = useAuth();
  const active = isAdFreeSubscription(user?.subscription);
  const { loading, error, checkout } = useSubscriptionCheckout({ onUnauthenticated: onClose });
  const catalog = useSubscriptionPlans(open && !isLoading && !active && !accountError);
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
        className="block max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[410px] overflow-y-auto overscroll-contain rounded-2xl outline-none sm:rounded-2xl border-white/10 bg-[#131418] p-0 text-white">
        <div className="relative flex justify-center bg-gradient-to-b from-[#ff4199]/20 to-transparent pt-7 pb-4">
          <div className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-[#dd54dc] to-[#ff4199] shadow-lg shadow-[#ff4199]/20">
            <Crown aria-hidden="true" className="size-6" />
          </div>
          <button type="button" aria-label={t('close', 'Close')} onClick={onClose}
            className="absolute top-3 end-3 grid size-9 place-items-center rounded-full bg-white/10 hover:bg-white/20">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-5 px-6 pb-6 text-center">
          <div>
            <DialogTitle className="text-2xl font-bold">MegaRadio Premium</DialogTitle>
            <DialogDescription className="mt-2 text-sm leading-5 text-gray-300">
              {active ? copy.active : premiumInvitationCopy(language).description}
            </DialogDescription>
          </div>
          {active ? <ManageSubscriptionButton /> : pending ? (
            <div role="status" className="flex justify-center"><Loader2 className="animate-spin" aria-label={copy.checking} /></div>
          ) : <>
            <div className="space-y-2">
              {plans.map(({ id, label, price }) => {
                const checked = selected === id;
                return <button key={id} type="button" aria-pressed={checked} disabled={!price || !!accountError}
                  onClick={() => select(id)}
                  className={`flex min-h-14 w-full items-center gap-3 rounded-xl border p-3.5 text-start font-medium transition-colors disabled:opacity-50 ${checked
                    ? 'border-[#ff4199] bg-[#ff4199]/10' : 'border-white/10 bg-white/5 hover:border-white/30'}`}>
                  <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${checked ? 'border-[#ff4199] bg-[#ff4199]' : 'border-white/30'}`}>
                    {checked && <Check aria-hidden="true" size={14} strokeWidth={3} />}
                  </span>
                  <span>{label}</span>
                  <bdi className="ms-auto font-bold tabular-nums">{price || '—'}</bdi>
                </button>;
              })}
            </div>
            {!ready && <p role="status" className="text-sm text-amber-300">{copy.unavailable}</p>}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <Button className="h-12 w-full rounded-xl border-0 bg-[#ff4199] text-base font-bold text-white hover:bg-[#e93588]"
              onClick={() => checkout(selected)} disabled={!ready}>
              {user ? copy.continuePayment : copy.signIn}
            </Button>
            <p className="text-xs leading-5 text-gray-400">
              {t('premium_secure_checkout', secureCheckout[language] ?? secureCheckout.en)}
            </p>
          </>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
