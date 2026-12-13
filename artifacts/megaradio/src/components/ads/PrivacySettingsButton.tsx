import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isGoogleMeasurementConfigured, isGoogleMeasurementLocked, pauseGoogleMeasurementForCmp } from '@/lib/google-tag-manager';
import { getWebAnalyticsConsent, subscribeWebAnalyticsConsent } from '@/lib/web-analytics-consent';
import { getWebAnalyticsCopy, WEB_ANALYTICS_COPY } from '@/lib/web-analytics-copy';
import './privacy-appearance.css';

const PrivacySettingsDialog = lazy(() => import('./PrivacySettingsDialog'));
const getServerConsent = () => 'unknown' as const;
const settingsClass = 'inline-flex min-w-0 items-center min-h-[44px] md:min-h-[30px] text-start bg-transparent border-0 p-0 m-0 cursor-pointer text-xs sm:text-sm text-gray-100 hover:text-[#FF4199] transition-colors [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4199] rounded-sm';
export const PRIVACY_SETTINGS_LABELS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(WEB_ANALYTICS_COPY).map(([language, copy]) => [language, copy.privacySettings])),
);

interface ConsentApi {
  callbackQueue?: { push(callback: (() => void) | { CONSENT_API_READY: () => void } | { CONSENT_DATA_READY: () => void }): unknown };
  showRevocationMessage?: () => void;
}
type ConsentWindow = Window & { googlefc?: ConsentApi };

function useConsentApiReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    const host = window as ConsentWindow;
    const api = host.googlefc ||= {};
    api.callbackQueue ||= [];
    const updateReady = () => {
      if (mounted) setReady(typeof host.googlefc?.showRevocationMessage === 'function');
    };
    // Google can register revocation after its framework API becomes callable.
    // Check both documented lifecycle phases, including an already-loaded SDK.
    updateReady();
    api.callbackQueue.push({ CONSENT_API_READY: updateReady });
    api.callbackQueue.push({ CONSENT_DATA_READY: updateReady });
    return () => { mounted = false; };
  }, []);
  return ready;
}

function openAdvertisingSettings() {
  const api = (window as ConsentWindow).googlefc;
  // Preserve Google's supported queue and suspend before the explicit action.
  if (typeof api?.showRevocationMessage === 'function') {
    pauseGoogleMeasurementForCmp();
    api.callbackQueue?.push({ CONSENT_API_READY: () => (window as ConsentWindow).googlefc?.showRevocationMessage?.() });
  }
}

/** Expose preferences when analytics is enabled or the advertising CMP is ready. */
export default function PrivacySettingsButton({ language }: { language: string }) {
  const ready = useConsentApiReady();
  const choice = useSyncExternalStore(subscribeWebAnalyticsConsent, getWebAnalyticsConsent, getServerConsent);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const copy = getWebAnalyticsCopy(language);
  const configured = isGoogleMeasurementConfigured();

  if (!configured && !ready) return null;
  return <>
    <button type="button" ref={triggerRef} data-testid="privacy-settings" id="footer-privacy-settings"
      lang={language} dir={copy.direction} className={settingsClass}
      aria-haspopup="dialog" aria-expanded={configured ? open : undefined}
      onClick={() => configured ? setOpen(true) : openAdvertisingSettings()}>
      {copy.privacySettings}
    </button>
    {configured && choice === 'granted' && isGoogleMeasurementLocked() && (
      <p role="status" lang={language} dir={copy.direction} className="text-start text-xs leading-5 text-[#c5c5cb] [overflow-wrap:anywhere]">{copy.nextLoad}</p>
    )}
    {open && <Suspense fallback={null}>
      <PrivacySettingsDialog language={language} onOpenChange={setOpen}
        onCloseAutoFocus={() => triggerRef.current?.focus()}
        onAdvertisingSettings={ready ? openAdvertisingSettings : undefined} />
    </Suspense>}
  </>;
}
