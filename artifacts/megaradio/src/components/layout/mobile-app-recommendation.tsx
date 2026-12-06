import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useTranslation } from '@/hooks/useTranslation';
import { ANDROID_APP_LISTING } from '@/lib/application-downloads';

const DISMISSED_KEY = 'megaradio:android-app-recommendation-dismissed';
const ANDROID_PACKAGE = new URL(ANDROID_APP_LISTING).searchParams.get('id');
// Existing Android releases need the reciprocal asset statement before enabling this in production.
const recommendationEnabled = import.meta.env.DEV || import.meta.env.VITE_ANDROID_APP_RECOMMENDATION === 'true';
const labels: Record<string, [string, string]> = {
  en: ['Install', 'Dismiss app recommendation'],
  tr: ['İndir', 'Uygulama önerisini kapat'],
  de: ['Installieren', 'App-Empfehlung schließen'],
  es: ['Instalar', 'Cerrar la recomendación de la aplicación'],
  fr: ['Installer', 'Fermer la suggestion d’application'],
  it: ['Installa', 'Chiudi il suggerimento dell’app'],
  pt: ['Instalar', 'Fechar a sugestão de aplicação'],
  ru: ['Установить', 'Закрыть рекомендацию приложения'],
  ar: ['تثبيت', 'إغلاق اقتراح التطبيق'],
  zh: ['安装', '关闭应用推荐'],
  ja: ['インストール', 'アプリのおすすめを閉じる'],
  ko: ['설치', '앱 추천 닫기'],
  hi: ['इंस्टॉल करें', 'ऐप का सुझाव बंद करें'],
  he: ['התקנה', 'סגירת ההמלצה על האפליקציה'],
};

type RelatedAppsNavigator = Navigator & {
  getInstalledRelatedApps?: () => Promise<{ id?: string; platform?: string }[]>;
};

function isDismissed(): boolean {
  try { return localStorage.getItem(DISMISSED_KEY) === '1'; }
  catch { return false; }
}

export function useMobileAppRecommendation(enabled: boolean) {
  const isMobile = useIsMobile();
  // The live preview lets a physical device test the banner before general rollout.
  const preview = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('app-banner') === 'preview';
  const canRecommend = enabled && (recommendationEnabled || preview);
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(isDismissed);

  useEffect(() => {
    const browser = navigator as RelatedAppsNavigator;
    if (!canRecommend || !isMobile || dismissed || !/Android.+Mobile/i.test(browser.userAgent) ||
      typeof browser.getInstalledRelatedApps !== 'function' || !document.querySelector('link[rel="manifest"]') ||
      window.matchMedia('(display-mode: standalone)').matches) {
      setVisible(false);
      return;
    }

    let revision = 0;
    async function check() {
      if (document.visibilityState === 'hidden') return;
      const current = ++revision;
      try {
        const apps = await browser.getInstalledRelatedApps!();
        if (current === revision) {
          const installed = apps.some(app => app.platform === 'play' && app.id === ANDROID_PACKAGE);
          setVisible(!installed && !isDismissed());
        }
      } catch {
        if (current === revision) setVisible(false);
      }
    }

    function syncDismissal(event: StorageEvent) {
      if (event.key === DISMISSED_KEY && event.newValue === '1') setDismissed(true);
    }

    void check();
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('storage', syncDismissal);
    return () => {
      revision++;
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('storage', syncDismissal);
    };
  }, [canRecommend, dismissed, isMobile]);

  function dismiss() {
    setDismissed(true);
    try { localStorage.setItem(DISMISSED_KEY, '1'); }
    catch { /* The recommendation stays closed during this visit. */ }
  }

  return { visible: canRecommend && isMobile && visible && !dismissed, dismiss };
}

export function MobileAppRecommendation({ onDismiss }: { onDismiss: () => void }) {
  const { language } = useTranslation();
  const [install, close] = labels[language.split('-')[0]] ?? labels.en;

  return <aside aria-label="MegaRadio · Google Play" className="fixed inset-x-0 top-0 z-40 h-[var(--app-recommendation-inset)] bg-[#0E0E0E] md:hidden" dir={language === 'ar' || language === 'he' ? 'rtl' : 'ltr'}>
    <div className="mx-5 mt-2 flex h-[calc(var(--app-recommendation-inset)-8px)] items-center gap-2 rounded-[6px] border border-[#292929] bg-black p-1.5 ps-2.5">
      <img src="/apple-touch-icon.png" alt="" width={36} height={36} className="shrink-0 rounded-[8px]" />
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-sm font-bold text-white">MegaRadio</p>
        <p className="mt-0.5 truncate text-xs text-[#a3a3a3]">Google Play</p>
      </div>
      <a href={ANDROID_APP_LISTING} target="_blank" rel="noopener noreferrer"
        className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[4px] bg-[#ff4199] px-2.5 text-center text-xs font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">{install}</a>
      <button type="button" onClick={onDismiss} aria-label={close}
        className="inline-grid size-11 shrink-0 place-items-center rounded-full text-[#c2c2c2] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ff4199]">
        <X aria-hidden="true" className="size-5" />
      </button>
    </div>
  </aside>;
}
