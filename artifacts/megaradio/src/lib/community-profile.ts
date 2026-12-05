import type { QueryClient } from '@tanstack/react-query';
import { getApiProxyUrl, safeBase64Encode } from '@/lib/utils';

/** Public profile endpoints used different aliases before the PostgreSQL move. */
export interface CommunityProfile {
  _id: string;
  slug?: string;
  displayName?: string;
  fullName?: string;
  name?: string;
  username?: string;
  avatar?: string;
  profileImageUrl?: string;
  favoritesCount?: number;
  favoriteStationsCount?: number;
  favoriteCount?: number;
  favorites_count?: number;
  totalListeningMinutes?: number;
  followersCount?: number;
  isPublicProfile?: boolean;
}

export function communityDisplayName(profile: CommunityProfile, fallback = 'User'): string {
  // Never infer a real name from a slug or disclose an email address.
  return [profile.displayName, profile.fullName, profile.name, profile.username]
    .find(value => typeof value === 'string' && value.trim() && !/^user_\d+_[a-z0-9]+$/i.test(value))?.trim() || fallback;
}

export function communityFavoriteCount(profile: CommunityProfile): number {
  for (const value of [profile.favoritesCount, profile.favoriteStationsCount, profile.favoriteCount, profile.favorites_count]) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.floor(value);
  }
  return 0;
}

export function communityAvatarUrl(profile: Pick<CommunityProfile, 'avatar' | 'profileImageUrl'>): string | undefined {
  return communityAvatarUrls(profile)[0];
}

export function communityAvatarUrls(profile: Pick<CommunityProfile, 'avatar' | 'profileImageUrl'>): string[] {
  const candidates: string[] = [];
  for (const value of [profile.avatar, profile.profileImageUrl]) {
    if (typeof value !== 'string') continue;
    const url = value.trim();
    if (/^\/(?!\/)/.test(url) || /^https:\/\//i.test(url)) candidates.push(url);
    else if (/^http:\/\//i.test(url)) candidates.push(getApiProxyUrl(`/api/image/${safeBase64Encode(url)}`));
  }
  return [...new Set(candidates)];
}

const labels: Record<string, readonly [string, string]> = {
  en: ['radios', 'Recently added favorites'], de: ['Radios', 'Zuletzt favorisiert'],
  tr: ['radyo', 'En son favori ekleyenler'], es: ['radios', 'Favoritos recientes'],
  fr: ['radios', 'Favoris récents'], pt: ['rádios', 'Favoritos recentes'],
  it: ['radio', 'Preferiti recenti'], ru: ['радиостанций', 'Недавно добавленные избранные'],
  ar: ['محطات إذاعية', 'المفضلة المضافة حديثًا'], zh: ['个电台', '最近添加的收藏'],
  ja: ['局', '最近追加されたお気に入り'], ko: ['개 라디오', '최근 추가한 즐겨찾기'],
  hi: ['रेडियो', 'हाल में जोड़े गए पसंदीदा'], he: ['תחנות רדיו', 'מועדפים שנוספו לאחרונה'],
};

export function communityLabels(language: string, translations?: Readonly<Record<string, string>>) {
  const fallback = labels[language] || labels.en;
  const radios = translations?.users_radios?.trim();
  return {
    radios: language === 'tr' && radios?.toLocaleLowerCase('tr') === 'radyolar' ? 'radyo' : radios || fallback[0],
    recentFavorites: translations?.users_recent_favorites?.trim() || fallback[1],
  };
}

const listeningLabels: Record<string, readonly [string, string]> = {
  en: ['Most listened', '{time} listened'], tr: ['En çok dinleyenler', '{time} dinleme'],
  de: ['Meiste Hörzeit', '{time} gehört'], fr: ['Durée d’écoute', '{time} d’écoute'],
  es: ['Mayor tiempo de escucha', '{time} de escucha'], it: ['Più tempo di ascolto', '{time} di ascolto'],
  pt: ['Maior tempo de escuta', '{time} de escuta'], ru: ['Больше всего слушают', '{time} прослушивания'],
  ar: ['الأطول استماعًا', '{time} استماع'], he: ['הכי הרבה האזנה', '{time} האזנה'],
  hi: ['सबसे ज़्यादा सुनने वाले', '{time} सुना'], ja: ['聴取時間の長い順', '聴取 {time}'],
  ko: ['청취 시간순', '{time} 청취'], zh: ['收听时间最长', '收听 {time}'],
};

export function communityListeningLabel(language: string) {
  return (listeningLabels[language.split('-')[0]] ?? listeningLabels.en)[0];
}

export function communityListeningDuration(minutes: number | undefined, language: string) {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return '';
  const [unit, value] = minutes < 1 ? ['second', Math.round(minutes * 60)] as const
    : minutes < 60 ? ['minute', Math.floor(minutes)] as const : ['hour', minutes / 60] as const;
  const time = new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 1 }).format(value);
  return (listeningLabels[language.split('-')[0]] ?? listeningLabels.en)[1].replace('{time}', time);
}

export function profileListeningTime(minutes: number | undefined, language: string) {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) return '';
  const format = (value: number, unit: 'hour' | 'minute' | 'second') =>
    new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'short' }).format(value);
  const seconds = minutes > 0 && minutes < 1 ? Math.max(1, Math.floor(minutes * 60)) : 0;
  if (seconds) return format(seconds, 'second');
  const wholeMinutes = Math.floor(minutes);
  const hours = Math.floor(wholeMinutes / 60);
  return [hours ? format(hours, 'hour') : '', format(wholeMinutes % 60, 'minute')].filter(Boolean).join(' ');
}

export function invalidateCommunityProfiles(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: ['/api/public-profiles'] });
  void queryClient.invalidateQueries({ queryKey: ['/api/users/search'] });
  // Identity, privacy and favorites edits also affect an already-open profile.
  // The full endpoint is a string key, so an array-prefix match is insufficient.
  void queryClient.invalidateQueries({ predicate: query => typeof query.queryKey[0] === 'string'
    && query.queryKey[0].startsWith('/api/user-engagement/profile/') });
}
