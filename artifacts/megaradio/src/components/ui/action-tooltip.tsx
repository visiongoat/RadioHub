import { Arrow, Portal } from '@radix-ui/react-tooltip';
import type { ReactElement } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function ActionTooltip({ label, children }: { label: string; children: ReactElement }) {
  return <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <Portal>
      <TooltipContent side="top" sideOffset={5} collisionPadding={12}
        className="z-[100] grid min-h-[42px] min-w-[140px] max-w-[calc(100vw-24px)] place-items-center overflow-visible rounded-[5px] border-0 bg-black px-4 py-2 text-center text-xs font-medium text-white dark:bg-black dark:text-white motion-reduce:animate-none">
        {label}
        <Arrow width={18} height={10} className="fill-black" aria-hidden="true" />
      </TooltipContent>
    </Portal>
  </Tooltip>;
}
