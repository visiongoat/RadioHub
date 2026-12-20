import { visualStorage as AsyncStorage } from './storage';

export const COLOR_FLOW_LIMIT_MS = 10 * 60_000;
const CHECKPOINT_MS = 5_000;
type Usage = { day: number; used: number };

// A fast close/reopen must see the final partial interval, even before disk I/O completes.
const recent = new Map<string, Usage>();
let writes = Promise.resolve();

export function colorFlowKey(userId: string | undefined, preview: boolean) {
  return `megaradio_color_flow_v1:${preview ? 'preview:' : ''}${userId ? 'user:' + userId : 'guest'}`;
}

// Fullscreen magnetic ink has its own allowance. The original key remains
// unchanged so an upgrade never resets today's colour usage.
export function fullInkKey(userId: string | undefined, preview: boolean) {
  return colorFlowKey(userId, preview) + ':fullscreen-ink';
}

function localMidnight(now: number, days = 0) {
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  return date.setHours(0, 0, 0, 0);
}

async function load(key: string): Promise<Usage> {
  let saved: Usage | undefined;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw) saved = JSON.parse(raw);
  } catch { /* Continue with this session's counter when storage is unavailable. */ }
  const day = localMidnight(Date.now());
  const today = (v?: Usage) => v?.day === day && Number.isFinite(v.used) ? v.used : 0;
  return { day, used: Math.min(COLOR_FLOW_LIMIT_MS, Math.max(0, today(saved), today(recent.get(key)))) };
}

function save(key: string, value: Usage) {
  recent.set(key, value);
  writes = writes.then(() => AsyncStorage.setItem(key, JSON.stringify(value))).catch(() => {});
}

// One meter per open player. Wall time determines the calendar day, a monotonic
// clock measures active intervals chosen by the window (including fullscreen touch).
export async function createColorFlowMeter(
  key: string, onLockChange: (locked: boolean) => void, onFirstUse?: () => void,
) {
  let usage = await load(key);
  let hintedDay = usage.used > 0 ? usage.day : null;
  let since: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const locked = () => usage.used >= COLOR_FLOW_LIMIT_MS;

  function update(requested: boolean, closing = false) {
    clearTimeout(timer);
    const now = Date.now();
    const tick = performance.now();
    const day = localMidnight(now);
    const wasLocked = locked();
    if (day !== usage.day || since !== null) {
      const elapsed = since === null ? 0 : Math.max(0, tick - since);
      const used = day === usage.day ? usage.used + elapsed : Math.min(elapsed, now - day);
      usage = { day, used: Math.min(COLOR_FLOW_LIMIT_MS, used) };
      save(key, usage);
    }
    since = requested && !locked() ? tick : null;
    if (closing) return;
    if (since !== null && hintedDay !== day) {
      hintedDay = day;
      onFirstUse?.();
    }
    if (since !== null || locked()) {
      const delay = locked() ? Infinity : Math.min(CHECKPOINT_MS, COLOR_FLOW_LIMIT_MS - usage.used);
      timer = setTimeout(() => update(since !== null), Math.max(1, Math.min(delay, localMidnight(now, 1) - now)));
    }
    if (wasLocked !== locked()) onLockChange(locked());
  }
  return {
    locked() {
      // The OS may have suspended the midnight timer while the app was asleep.
      if (usage.day !== localMidnight(Date.now())) update(since !== null);
      return locked();
    },
    setActive: (active: boolean) => update(active),
    close: () => update(false, true),
  };
}
