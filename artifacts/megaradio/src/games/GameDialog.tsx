import type { ComponentProps } from 'react'
import { DialogClose, DialogContent } from '@/components/ui/dialog'

export function GameDialog(props: ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent
      {...props}
      dismiss={
        <DialogClose aria-label="Kapat" className="mg-dismiss">
          <img src="/icons/home-search/close-circle.svg" alt="" width="24" height="24" />
        </DialogClose>
      }
    />
  )
}
