// Presence is transient. A request can indicate recent activity even without
// a socket (e.g. on mobile). Never use this signal for access control.
const recent = new Map<string, number>();
const windowMs = 90_000;
const maxEntries = 10_000;

export function noteMemberActivity(id: string, now = Date.now()) {
  recent.delete(id);
  for (const [key, at] of recent) {
    if (at > now - windowMs && recent.size < maxEntries) break;
    recent.delete(key);
  }
  recent.set(id, now);
}

export function memberPresence(ids: string[], connected: (id: string) => boolean, now = Date.now()) {
  const online: string[] = [];
  const active: string[] = [];
  for (const id of new Set(ids)) {
    if (connected(id)) online.push(id);
    else if ((recent.get(id) ?? -Infinity) > now - windowMs) active.push(id);
  }
  return { online, active };
}
