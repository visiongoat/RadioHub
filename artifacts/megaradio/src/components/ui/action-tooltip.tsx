import { Arrow, Portal } from '@radix-ui/react-tooltip';
import { Arrow as PopoverArrow } from '@radix-ui/react-popover';
import type { ReactElement } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const bubbleClass = 'z-[100] grid min-h-[42px] min-w-[140px] max-w-[calc(100vw-24px)] place-items-center overflow-visible rounded-[5px] border-0 bg-black px-4 py-2 text-center text-xs font-medium text-white dark:bg-black dark:text-white motion-reduce:animate-none';

export function ActionTooltip({ label, children, openOnPress = false }: { label: string; children: ReactElement; openOnPress?: boolean }) {
  if (openOnPress) return <Popover>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent role="tooltip" side="top" sideOffset={5} collisionPadding={12}
      className={cn(bubbleClass, 'w-max max-w-[min(200px,calc(100vw-24px))]')}
      onOpenAutoFocus={event => event.preventDefault()}>
      {label}
      <PopoverArrow width={18} height={10} className="fill-black" aria-hidden="true" />
    </PopoverContent>
  </Popover>;
  return <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <Portal>
      <TooltipContent side="top" sideOffset={5} collisionPadding={12}
        className={bubbleClass}>
        {label}
        <Arrow width={18} height={10} className="fill-black" aria-hidden="true" />
      </TooltipContent>
    </Portal>
  </Tooltip>;
}
