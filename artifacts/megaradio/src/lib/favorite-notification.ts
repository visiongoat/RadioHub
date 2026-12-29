/** Explicit fallbacks keep favorite feedback localized while dictionaries load. */
const messages: Record<string, readonly [string, string]> = {
  en: ['Added to favorites', 'Removed from favorites'],
  de: ['Zu Favoriten hinzugefügt', 'Aus Favoriten entfernt'],
  tr: ['Favorilere eklendi', 'Favorilerden kaldırıldı'],
  fr: ['Ajouté aux favoris', 'Retiré des favoris'],
  es: ['Añadido a favoritos', 'Eliminado de favoritos'],
  it: ['Aggiunto ai preferiti', 'Rimosso dai preferiti'],
  pt: ['Adicionado aos favoritos', 'Removido dos favoritos'],
  ru: ['Добавлено в избранное', 'Удалено из избранного'],
  ko: ['즐겨찾기에 추가됨', '즐겨찾기에서 삭제됨'],
  hi: ['पसंदीदा में जोड़ा गया', 'पसंदीदा से हटाया गया'],
  he: ['נוסף למועדפים', 'הוסר מהמועדפים'],
  ar: ['تمت الإضافة إلى المفضلة', 'تمت الإزالة من المفضلة'],
  zh: ['已添加到收藏', '已从收藏中移除'],
  ja: ['お気に入りに追加しました', 'お気に入りから削除しました'],
};

export function favoriteNotificationText(language: string | undefined, translations?: Record<string, string>) {
  const text = messages[language ?? 'en'] ?? messages.en;
  const translated = (key: string, fallback: string) => translations?.[key]?.trim() || fallback;
  return {
    added: translated('favorites_added_to_favorites', text[0]),
    removed: translated('favorites_removed_from_favorites', text[1]),
  };
}

// A station may have a heart in the list, detail view, and global player. Keep
// rapid concurrent clicks from issuing duplicate writes/announcements. No
// per-card observers, timers, persistent storage, or global account state.
const pendingFavorites = new WeakMap<object, Set<string>>();
export function acquireFavoriteMutation(client: object, userId: string, stationId: string): (() => void) | null {
  let pending = pendingFavorites.get(client);
  if (!pending) { pending = new Set(); pendingFavorites.set(client, pending); }
  const key = JSON.stringify([userId, stationId]);
  if (pending.has(key)) return null;
  pending.add(key);
  let released = false;
  return () => { if (!released) { pending.delete(key); released = true; } };
}
