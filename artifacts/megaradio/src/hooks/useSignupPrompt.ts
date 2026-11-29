import { useCallback, useEffect, useRef, useState } from 'react';

export const SIGNUP_PROMPT_STORAGE_KEY = 'megaradio:signup-prompt:next-eligible-at:v1';
export const SIGNUP_PROMPT_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const SIGNUP_PROMPT_SNOOZE_MS = 7 * SIGNUP_PROMPT_INTERVAL_MS;
export const SIGNUP_MODAL_DELAY_MS = 2 * 60 * 1000;
export const SIGNUP_IDLE_MS = 15 * 1000;
const PROMPT_RECHECK_MS = 1000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll'] as const;
const BLOCKING_SURFACES = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], dialog[open], [data-country-dropdown], [data-testid="hero-search-backdrop"]';
const PREFERENCE_EVENT = 'megaradio:signup-prompt-preference';

// Remounts must respect Later even when private-mode storage is unavailable.
let memoryNextEligibleAt = 0;

function nextEligibleAt(): number {
  try {
    const stored = Number(window.localStorage.getItem(SIGNUP_PROMPT_STORAGE_KEY));
    return Math.max(memoryNextEligibleAt, Number.isFinite(stored) && stored > 0 ? stored : 0);
  } catch {
    return memoryNextEligibleAt;
  }
}

function suppressUntil(until: number, owner: symbol) {
  const next = Math.max(nextEligibleAt(), until);
  memoryNextEligibleAt = next;
  try {
    window.localStorage.setItem(SIGNUP_PROMPT_STORAGE_KEY, String(next));
  } catch {
    // The in-memory cooldown above also covers read-only/blocked storage.
  }
  // The native storage event covers other tabs; this covers other mounted players.
  window.dispatchEvent(new CustomEvent(PREFERENCE_EVENT, { detail: owner }));
}

interface SignupPromptOptions {
  eligible: boolean;
  delayMs: number;
}

export function useSignupPrompt({ eligible, delayMs }: SignupPromptOptions) {
  const [isOpen, setIsOpen] = useState(false);
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const [preferenceVersion, setPreferenceVersion] = useState(0);
  const owner = useRef(Symbol('signup-prompt'));

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === 'visible');
    const onPreference = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === owner.current) return;
      if (event instanceof StorageEvent && event.key !== null && event.key !== SIGNUP_PROMPT_STORAGE_KEY) return;
      setIsOpen(false);
      setPreferenceVersion(version => version + 1);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('storage', onPreference);
    window.addEventListener(PREFERENCE_EVENT, onPreference);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('storage', onPreference);
      window.removeEventListener(PREFERENCE_EVENT, onPreference);
    };
  }, []);

  useEffect(() => {
    setIsOpen(false);
    if (!eligible || !visible || Date.now() < nextEligibleAt()) return;

    let lastInteraction = 0;
    const recordInteraction = () => { lastInteraction = Date.now(); };
    for (const event of ACTIVITY_EVENTS) document.addEventListener(event, recordInteraction, { capture: true, passive: true });
    let timer: number;
    const tryShowing = () => {
      // Recheck at delivery: another tab may have shown/dismissed an invitation.
      if (document.visibilityState !== 'visible' || Date.now() < nextEligibleAt()) return;
      const idleRemaining = lastInteraction + SIGNUP_IDLE_MS - Date.now();
      const consentDialog = document.querySelector('.fc-consent-root .fc-dialog');
      const openSurface = document.querySelector(BLOCKING_SURFACES) || consentDialog?.getClientRects().length;
      const editing = document.activeElement?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
      if (idleRemaining > 0 || openSurface || editing) {
        timer = window.setTimeout(tryShowing, Math.max(idleRemaining, PROMPT_RECHECK_MS));
        return;
      }
      suppressUntil(Date.now() + SIGNUP_PROMPT_INTERVAL_MS, owner.current);
      setIsOpen(true);
    };
    timer = window.setTimeout(tryShowing, delayMs);
    return () => {
      window.clearTimeout(timer);
      for (const event of ACTIVITY_EVENTS) document.removeEventListener(event, recordInteraction, true);
    };
  }, [eligible, visible, delayMs, preferenceVersion]);

  const dismiss = useCallback(() => {
    suppressUntil(Date.now() + SIGNUP_PROMPT_SNOOZE_MS, owner.current);
    setIsOpen(false);
  }, []);

  return { isOpen: isOpen && eligible && visible, dismiss };
}
