import { useCallback, useEffect, useRef, useState } from 'react';

export const SIGNUP_PROMPT_STORAGE_KEY = 'megaradio:signup-prompt:next-eligible-at:v1';
export const SIGNUP_PROMPT_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const SIGNUP_PROMPT_SNOOZE_MS = 3 * SIGNUP_PROMPT_INTERVAL_MS;
export const SIGNUP_MODAL_DELAY_MS = 90 * 1000;
export const SIGNUP_IDLE_MS = 6 * 1000;
const PROMPT_RECHECK_MS = 1000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll'] as const;
const BLOCKING_SURFACES = [
  '[role="dialog"][data-state="open"]', '[role="alertdialog"][data-state="open"]', 'dialog[open]',
  '[data-country-dropdown]', '[data-testid="hero-search-backdrop"]', '#station-live-chat:not([data-docked])',
  // Desktop rooms now open automatically. Only an active conversation blocks the guest offer.
  '#station-live-chat[data-docked]:is(:focus-within, :hover)',
  '[aria-controls="station-live-chat"][aria-expanded="true"]:not(.station-chat-handle)', '.web-chat-dock[data-expanded="true"]:not([hidden])',
].join(',');
const PREFERENCE_EVENT = 'megaradio:signup-prompt-preference';

// Preserve the guest cooldown from the previous release, and isolate shared-device accounts.
const memory = new Map<string, number>();
function timestamp(key: string) {
  const local = memory.get(key) ?? 0;
  try {
    const stored = Number(window.localStorage.getItem(key));
    return Number.isFinite(stored) ? Math.max(local, stored) : local;
  } catch {
    return local;
  }
}

function remember(key: string, value: number) {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // The in-memory cooldown also covers read-only/blocked storage.
  }
}

interface SignupPromptOptions {
  eligible: boolean;
  delayMs: number;
  accountId?: string;
  stationPage?: boolean;
}

export function useSignupPrompt({ eligible, delayMs, accountId, stationPage = false }: SignupPromptOptions) {
  const key = accountId ? `megaradio:premium-prompt:v1:${accountId}` : SIGNUP_PROMPT_STORAGE_KEY;
  const modalKey = key + ':modal';
  const [shown, setShown] = useState<{ key: string; modal: boolean } | null>(null);
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const owner = useRef(Symbol('listener-prompt'));

  const suppressUntil = useCallback((until: number) => {
    remember(key, Math.max(timestamp(key), until));
    window.dispatchEvent(new CustomEvent(PREFERENCE_EVENT, { detail: { owner: owner.current, key } }));
  }, [key]);

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === 'visible');
    const onPreference = (event: Event) => {
      if (event instanceof CustomEvent && (event.detail.owner === owner.current || event.detail.key !== key)) return;
      if (event instanceof StorageEvent && event.key !== null && event.key !== key) return;
      setShown(null);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('storage', onPreference);
    window.addEventListener(PREFERENCE_EVENT, onPreference);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('storage', onPreference);
      window.removeEventListener(PREFERENCE_EVENT, onPreference);
    };
  }, [key]);

  useEffect(() => {
    setShown(null);
    if (!eligible || !visible || Date.now() < timestamp(key)) return;
    if (stationPage && Date.now() < timestamp(modalKey)) return;

    let lastInteraction = 0;
    const recordInteraction = () => { lastInteraction = Date.now(); };
    for (const event of ACTIVITY_EVENTS) document.addEventListener(event, recordInteraction, { capture: true, passive: true });
    let timer: number;
    const tryShowing = () => {
      const now = Date.now();
      const lastLimit = timestamp(key);
      if (document.visibilityState !== 'visible' || now < lastLimit) return;
      const idleRemaining = lastInteraction + SIGNUP_IDLE_MS - now;
      const consentDialog = document.querySelector('.fc-consent-root .fc-dialog');
      const openSurface = document.querySelector(BLOCKING_SURFACES) || consentDialog?.getClientRects().length;
      const editing = document.activeElement?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
      const banner = document.querySelector('.home-signup-banner')?.getBoundingClientRect();
      if (idleRemaining > 0 || openSurface || editing || (banner && banner.bottom > 0 && banner.top < window.innerHeight)) {
        timer = window.setTimeout(tryShowing, Math.max(idleRemaining, PROMPT_RECHECK_MS));
        return;
      }
      // Detail pages have no mini-player. Elsewhere start guests with the lighter banner.
      const modal = now >= timestamp(modalKey) && (stationPage || !!accountId || lastLimit > 0);
      if (stationPage && !modal) return;
      if (modal) remember(modalKey, now + SIGNUP_PROMPT_SNOOZE_MS);
      suppressUntil(now + SIGNUP_PROMPT_INTERVAL_MS);
      setShown({ key, modal });
    };
    timer = window.setTimeout(tryShowing, delayMs);
    return () => {
      window.clearTimeout(timer);
      for (const event of ACTIVITY_EVENTS) document.removeEventListener(event, recordInteraction, true);
    };
  }, [eligible, visible, delayMs, key, modalKey, accountId, stationPage, suppressUntil]);

  const dismiss = useCallback(() => {
    suppressUntil(Date.now() + SIGNUP_PROMPT_SNOOZE_MS);
    setShown(null);
  }, [suppressUntil]);

  const isOpen = eligible && visible && shown?.key === key && (!stationPage || shown.modal);
  return { isOpen, modal: isOpen && shown.modal, dismiss };
}
