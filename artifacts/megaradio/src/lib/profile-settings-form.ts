import { z } from 'zod';
import type { User } from '@/hooks/useAuth';
import type { ProfileSettingsCopy } from './profile-settings-copy';
import { ACTIVE_SITEMAP_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { normalizeProfileSocialLink, parseProfileSocial, profileSocialPlatforms, type ProfileSocialPlatform } from '@workspace/seo-shared/profile-social-links';

export function profileSettingsSchema(copy: ProfileSettingsCopy, invalidSocialLink = 'Enter a profile link for this platform.') {
  return z.object({
    name: z.string().trim().min(1, copy.nameInvalid).max(200, copy.nameInvalid),
    email: z.string().trim().email(copy.emailInvalid).max(254, copy.emailInvalid),
    bio: z.string().trim(),
    country: z.string().optional(), language: z.string().optional(),
    is_public_profile: z.boolean(), is_autoplay_at_login: z.boolean(),
    play_at_login: z.enum(['LAST_PLAYED', 'RANDOM', 'FAVORITE']),
    profileSocial: z.object({
      enabled: z.boolean(),
      links: z.record(z.custom<ProfileSocialPlatform>(value => typeof value === 'string' && Object.hasOwn(profileSocialPlatforms, value)), z.string()),
    }).superRefine(({ links }, context) => {
      for (const [platform, link] of Object.entries(links)) {
        if (link.trim() && !normalizeProfileSocialLink(platform as ProfileSocialPlatform, link)) {
          context.addIssue({ code: 'custom', path: ['links', platform], message: invalidSocialLink });
        }
      }
    }),
  });
}
export type ProfileSettingsData = z.infer<ReturnType<typeof profileSettingsSchema>>;
export type SettingsUser = User & {
  isPublicProfile?: boolean;
  preferences?: { language?: string; autoplay?: boolean; playAtLogin?: string };
};

export function profileSettingsDefaults(user: SettingsUser | null | undefined, activeLanguage?: string): ProfileSettingsData {
  const playAtLogin = user?.preferences?.playAtLogin;
  const preferredLanguage = (activeLanguage || user?.preferences?.language)?.toLowerCase().split('-')[0];
  return {
    name: user?.fullName || '', email: user?.email || '', country: user?.location || '', bio: user?.bio || '',
    language: ACTIVE_SITEMAP_LANGUAGES.some(code => code === preferredLanguage) ? preferredLanguage : 'en', is_public_profile: user?.isPublicProfile || false,
    is_autoplay_at_login: user?.preferences?.autoplay || false,
    play_at_login: playAtLogin === 'RANDOM' || playAtLogin === 'FAVORITE' ? playAtLogin : 'LAST_PLAYED',
    profileSocial: parseProfileSocial(user?.profileSocial) ?? { enabled: true, links: {} },
  };
}

export function profileSettingsPayload(data: ProfileSettingsData, includeLanguage = true, includeSocial = true, includeBio = false) {
  return {
    fullName: data.name, email: data.email, location: data.country, isPublicProfile: data.is_public_profile,
    preferences: { ...(includeLanguage ? { language: data.language } : {}), autoplay: data.is_autoplay_at_login, playAtLogin: data.play_at_login },
    ...(includeSocial && { profileSocial: parseProfileSocial(data.profileSocial) }),
    ...(includeBio && { bio: data.bio }),
  };
}
