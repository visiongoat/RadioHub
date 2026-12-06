export const profileSocialPlatforms = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  threads: 'Threads',
  youtube: 'YouTube',
  twitch: 'Twitch',
  appleMusic: 'Apple Music',
  spotify: 'Spotify',
  deezer: 'Deezer',
  soundcloud: 'SoundCloud',
  x: 'X',
} as const;

export type ProfileSocialPlatform = keyof typeof profileSocialPlatforms;
export const profileSocialPlatformIds = Object.keys(profileSocialPlatforms) as ProfileSocialPlatform[];
export type ProfileSocialLinks = Partial<Record<ProfileSocialPlatform, string>>;
export type ProfileSocial = { enabled: boolean; links: ProfileSocialLinks };

const hosts: Record<ProfileSocialPlatform, string[]> = {
  instagram: ['instagram.com', 'www.instagram.com'],
  tiktok: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com'],
  threads: ['threads.com', 'www.threads.com', 'threads.net', 'www.threads.net'],
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com'],
  twitch: ['twitch.tv', 'www.twitch.tv', 'm.twitch.tv'],
  appleMusic: ['music.apple.com'],
  spotify: ['open.spotify.com'],
  deezer: ['deezer.com', 'www.deezer.com'],
  soundcloud: ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'],
  x: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'],
};

const profilePath: Record<ProfileSocialPlatform, RegExp> = {
  instagram: /^\/(?!accounts\/|about\/|direct\/|explore\/|p\/|reels?\/|stories\/|web\/)[a-z0-9._]{1,30}\/$/i,
  tiktok: /^\/@[a-z0-9._]{1,24}\/$/i,
  facebook: /^\/(?:(?!(?:share|sharer|watch|groups|events|marketplace|help|login|reel|reels|settings|pages|people|photo\.php)\/)[a-z0-9.]+|people\/[\w.-]+\/\d+)\/$/i,
  threads: /^\/@[a-z0-9._]{1,30}\/$/i,
  youtube: /^\/(?:@[^/%\\\s?#]+|(?:channel|c|user)\/[\w.-]+)\/$/i,
  twitch: /^\/(?!(?:directory|downloads|friends|inventory|login|search|settings|signup|subscriptions|videos|wallet)\/)[a-z0-9_]{3,25}\/$/i,
  appleMusic: /^\/(?:[a-z]{2}\/)?profile\/[\w.-]+\/$/i,
  spotify: /^\/user\/[\w.-]+\/$/i,
  deezer: /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?profile\/\d+\/$/i,
  soundcloud: /^\/(?!(?:discover|feed|popular|search|settings|stream|upload)\/)[a-z0-9_-]{3,25}\/$/i,
  x: /^\/(?!home\/|explore\/|search\/|intent\/|share\/|settings\/|messages\/|notifications\/)[a-z0-9_]{1,15}\/$/i,
};

export function normalizeProfileSocialLink(platform: ProfileSocialPlatform, value: string): string | undefined {
  const raw = value.trim();
  if (!raw || raw.length > 512 || /[\s\\]/u.test(raw)) return;
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts[platform].includes(url.hostname)) return;
    const path = url.pathname.replace(/\/$/, '');
    if (platform === 'facebook' && path.toLowerCase() === '/profile.php') {
      const id = url.searchParams.get('id');
      return id && /^\d+$/.test(id) ? `${url.origin}/profile.php?id=${id}` : undefined;
    }
    if (platform === 'youtube' && /%(?:2f|5c|25)/i.test(path)) return;
    const decodedPath = platform === 'youtube' ? decodeURIComponent(path) : path;
    return profilePath[platform].test(`${decodedPath}/`) ? `${url.origin}${path}` : undefined;
  } catch {
    return undefined;
  }
}

export function parseProfileSocial(value: unknown): ProfileSocial | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return;
  const { enabled, links } = value as { enabled?: unknown; links?: unknown };
  if (typeof enabled !== 'boolean' || typeof links !== 'object' || links === null || Array.isArray(links)) return;

  const normalized: ProfileSocialLinks = {};
  for (const [platform, link] of Object.entries(links)) {
    if (!Object.hasOwn(profileSocialPlatforms, platform) || typeof link !== 'string') return;
    if (!link.trim()) continue;
    const key = platform as ProfileSocialPlatform;
    const url = normalizeProfileSocialLink(key, link);
    if (!url) return;
    normalized[key] = url;
  }
  return { enabled, links: normalized };
}
