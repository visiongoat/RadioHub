import type { ProfileSocialPlatform } from '@workspace/seo-shared/profile-social-links';
import MusicServiceIcon from '@/components/ui/music-service-icon';

const socialIcons = {
  instagram: '/icons/footer/instagram.svg',
  facebook: '/icons/footer/facebook.svg',
  x: '/icons/footer/x.svg',
};

const socialMarks = {
  tiktok: { icon: 'tiktok', color: '#262626' },
  threads: { icon: 'threads', color: '#262626' },
  twitch: { icon: 'twitch', color: '#7538df' },
  appleMusic: { icon: 'applemusic', color: '#d92d55' },
  soundcloud: { icon: 'soundcloud', color: '#b63e00' },
};

export function ProfileSocialIcon({ platform }: { platform: ProfileSocialPlatform }) {
  if (platform === 'youtube' || platform === 'spotify' || platform === 'deezer') {
    return <span aria-hidden="true" className="block size-[26px] shrink-0"><MusicServiceIcon service={platform} /></span>;
  }
  if (platform === 'instagram' || platform === 'facebook' || platform === 'x') {
    return <img alt="" src={socialIcons[platform]} className="size-[26px] shrink-0" width={26} height={26} />;
  }
  const { icon, color } = socialMarks[platform];
  return <span aria-hidden="true" className="grid size-[26px] shrink-0 place-items-center rounded-full" style={{ backgroundColor: color }}>
    <img alt="" src={`/icons/profile/${icon}.svg`} width={16} height={16} />
  </span>;
}
