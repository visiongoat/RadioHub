import { visualStorage as AsyncStorage } from './storage';

// The deck size identifies old draws even after newer IDs were appended.
// Keep the intro, signature and reed clocks in memory across remounts only.
export type InkHistory = { snapshot?: string; remember: (state: string) => void };
const runs = new Map<string, Promise<InkHistory>>();

export function openInkHistory(userId: string | undefined, preview: boolean) {
  const key = 'megaradio_ink_v1:' + (preview ? 'preview:' : '') + (userId ? 'user:' + userId : 'guest');
  let run = runs.get(key);
  if (!run) {
    run = readHistory(key);
    runs.set(key, run);
  }
  return run;
}

async function readHistory(key: string): Promise<InkHistory> {
  let deck: string | undefined;
  try {
    const saved = await AsyncStorage.getItem(key);
    if (saved && saved.length <= 360) deck = saved;
  } catch { /* The in-memory deck also works with storage disabled. */ }
  const run: InkHistory = {
    snapshot: deck,
    remember(state) {
      if (state.length > 360) return;
      try {
        const [ids, index, , , size] = JSON.parse(state);
        if (!Array.isArray(ids) || !Number.isInteger(index)) return;
        run.snapshot = state;
        const next = JSON.stringify(Number.isInteger(size) ? [ids, index, null, false, size] : [ids, index]);
        if (next === deck || !ids.length) return;
        deck = next;
        void AsyncStorage.setItem(key, next).catch(() => {});
      } catch { /* Ignore incomplete renderer messages. */ }
    },
  };
  return run;
}
