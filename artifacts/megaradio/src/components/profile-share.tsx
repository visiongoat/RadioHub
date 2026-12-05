import * as PopoverPrimitive from '@radix-ui/react-popover';
import { useEffect, useRef, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useToast } from '@/hooks/use-toast';
import type { publicProfileLabels } from '@/lib/public-profile-labels';
import shareIcon from '@assets/sharebutton.png';

type ShareLabels = Pick<ReturnType<typeof publicProfileLabels>, 'share' | 'copy' | 'copied' | 'copyFailed'>;

export function ProfileShare({ url, labels, triggerClass }: { url: string; labels: ShareLabels; triggerClass: string }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const [copying, setCopying] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const encoded = encodeURIComponent(url);
  const networks = [
    { name: 'Facebook', url: `https://www.facebook.com/sharer/sharer.php?u=${encoded}`, icon: '/icons/Facebook.svg', size: 29 },
    { name: 'X', url: `https://x.com/intent/tweet?url=${encoded}`, icon: '/icons/footer/x.svg', size: 48 },
    { name: 'WhatsApp', url: `https://wa.me/?text=${encoded}`, icon: '/icons/WhatsApp.svg', size: 29 },
  ];

  async function copy() {
    if (copying) return;
    setCopying(true);
    try {
      await navigator.clipboard.writeText(url);
      if (!active.current) return;
      setOpen(false);
      setManualCopy(false);
      toast({ title: labels.copied });
    } catch {
      if (!active.current) return;
      setManualCopy(true);
      toast({ title: labels.copyFailed, variant: 'destructive' });
    } finally {
      if (active.current) setCopying(false);
    }
  }

  return <Popover open={open} onOpenChange={value => { setOpen(value); setManualCopy(false); }}>
    <PopoverTrigger className={triggerClass} type="button" title={labels.share} aria-label={labels.share}>
      <img src={shareIcon} alt="" width={26} height={26} className="size-[18px] lg:size-[26px]" />
    </PopoverTrigger>
    <PopoverContent side="top" sideOffset={4} collisionPadding={12} aria-label={labels.share}
      className="w-max max-w-[calc(100vw-24px)] rounded-[5px] border-0 bg-black p-1 text-white shadow-lg">
      <PopoverPrimitive.Arrow width={18} height={10} className="fill-black" aria-hidden="true" />
      <div className="flex items-center">
        {networks.map(item => <a key={item.name} href={item.url} target="_blank" rel="noopener noreferrer" title={item.name} aria-label={item.name}
          className="flex size-11 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-[#FF4199]">
          <img src={item.icon} alt="" width={item.size} height={item.size} className={item.name === 'X' ? 'max-w-none shrink-0 scale-[.604]' : ''} />
        </a>)}
        <button type="button" title={labels.copy} aria-label={labels.copy} disabled={copying} onClick={() => void copy()}
          className="relative flex size-11 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-[#FF4199]">
          <img src="/icons/profile/share-circle.svg" width={29} height={29} alt="" />
          <img src="/icons/profile/share-copy.svg" width={15} height={15} alt="" className="absolute -scale-x-100" />
        </button>
      </div>
      {manualCopy && <label className="mb-1 block px-2 text-sm">{labels.copy}<input readOnly value={url} autoFocus onFocus={event => event.currentTarget.select()}
        className="mt-1 h-10 w-full rounded border border-white/20 bg-[#151515] px-2 text-white focus:outline focus:outline-[#FF4199]" /></label>}
    </PopoverContent>
  </Popover>;
}
