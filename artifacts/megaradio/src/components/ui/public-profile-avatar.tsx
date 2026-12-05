import { useState } from 'react';
import { X } from 'lucide-react';
import { communityAvatarUrls, type CommunityProfile } from '@/lib/community-profile';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

interface PublicProfileAvatarProps {
  profile: Pick<CommunityProfile, 'avatar' | 'profileImageUrl'>;
  name: string;
  className: string;
  size?: number;
  figmaFallback?: boolean;
  preview?: { view: string; close: string };
}

/** Fixed circular crop; missing/broken photos use a neutral, request-free avatar. */
export function PublicProfileAvatar({ profile, name, className, size = 56, figmaFallback = false, preview }: PublicProfileAvatarProps) {
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const src = communityAvatarUrls(profile).find(url => !failedUrls.includes(url));
  const imageFailed = (url: string) => setFailedUrls(urls => urls.includes(url) ? urls : [...urls, url]);
  const avatar = <span className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#29232b] text-[#ff9aca] ring-1 ring-inset ring-white/10 ${className}`}>
    {src ? <img key={src} width={size} height={size} src={src} alt={name}
      className="block h-full w-full object-cover" loading="lazy" decoding="async"
      onError={() => imageFailed(src)}
    /> : figmaFallback ? <span role="img" aria-label={name} className="absolute inset-0 bg-[url('/icons/tv-connect/empty-avatar.svg')] bg-cover bg-center" />
      : <svg role="img" aria-label={name} viewBox="0 0 32 32" fill="currentColor"
      className="h-[68%] w-[68%] text-[#baacb6]" focusable="false">
      <circle cx="16" cy="10" r="6" />
      <path d="M5 30v-3a11 11 0 0 1 22 0v3Z" />
    </svg>}
  </span>;
  if (!preview || !src) return avatar;

  return <Dialog>
    <DialogTrigger asChild>
      <button type="button" title={preview.view} aria-label={`${preview.view} · ${name}`} className="inline-flex shrink-0 cursor-zoom-in rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF4199]">
        {avatar}
      </button>
    </DialogTrigger>
    <DialogContent aria-describedby={undefined}
      className="flex w-max max-w-[calc(100vw-2rem)] flex-col items-center gap-4 border-0 bg-transparent p-0 text-white shadow-none motion-reduce:animate-none"
      dismiss={<DialogClose type="button" aria-label={preview.close} title={preview.close}
        className="fixed end-3 top-3 flex size-11 items-center justify-center rounded-full bg-black/70 text-white focus-visible:outline focus-visible:outline-[#FF4199]">
        <X aria-hidden="true" className="size-6" />
      </DialogClose>}>
      <img key={src} src={src} alt={name} onError={() => imageFailed(src)}
        className="size-[min(420px,calc(100vw-3rem),calc(100dvh-8rem))] rounded-full border border-[#FF4199]/60 bg-[#151515] object-cover" />
      <DialogTitle dir="auto" className="max-w-[90vw] text-center text-lg font-medium [overflow-wrap:anywhere]">{name}</DialogTitle>
    </DialogContent>
  </Dialog>;
}
