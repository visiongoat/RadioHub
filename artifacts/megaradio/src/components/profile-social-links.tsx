import { ActionTooltip } from '@/components/ui/action-tooltip';
import { ProfileSocialIcon } from '@/components/ui/profile-social-icon';
import { TooltipProvider } from '@/components/ui/tooltip';
import { profileSocialCopy } from '@/lib/profile-social-copy';
import { normalizeProfileSocialLink, profileSocialPlatformIds, profileSocialPlatforms, type ProfileSocialLinks } from '@workspace/seo-shared/profile-social-links';

export function ProfileSocialLinksRow({ links, language }: { links: ProfileSocialLinks; language: string }) {
  const copy = profileSocialCopy(language);
  const accounts = profileSocialPlatformIds.flatMap(platform => {
    const link = links[platform];
    const url = typeof link === 'string' ? normalizeProfileSocialLink(platform, link) : undefined;
    return url ? [{ platform, url }] : [];
  });
  if (!accounts.length) return null;

  return <section aria-label={copy.title} className="mt-2 flex flex-wrap items-center gap-x-1.5 lg:mt-3 lg:gap-x-2">
    <h2 className="text-xs font-medium text-[#a3a3a3] sm:text-sm">{copy.title}</h2>
    <div className="flex flex-wrap items-center">
      <TooltipProvider delayDuration={220} disableHoverableContent>
        {accounts.map(({ platform, url }) => {
          const label = copy.link.replace('{platform}', profileSocialPlatforms[platform]);
          return <ActionTooltip key={platform} label={label}>
            <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label}
              className="inline-grid h-11 w-[30px] shrink-0 touch-manipulation place-items-center rounded-full hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white lg:size-9 [@media(pointer:coarse)]:h-11">
              <ProfileSocialIcon platform={platform} />
            </a>
          </ActionTooltip>;
        })}
      </TooltipProvider>
    </div>
  </section>;
}
