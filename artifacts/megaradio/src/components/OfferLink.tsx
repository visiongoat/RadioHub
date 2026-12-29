import { createContext, useContext, type ComponentPropsWithoutRef } from 'react';
import { type Offer } from '@/lib/subscription-offers';

export const OpenOffer = createContext<((offer: Offer) => void) | null>(null);

// The href is for copied links and explicit new tabs. Normal clicks preserve the
// current station, scroll position, message draft or active game seat.
export function OfferLink({ offer = 'premium_yearly', onClick, onOpen, ...props }:
  ComponentPropsWithoutRef<'a'> & { offer?: Offer; onOpen?: () => void }) {
  const open = useContext(OpenOffer);
  return <a {...props} onClick={event => {
    onClick?.(event);
    if (!open || event.defaultPrevented || event.button !== 0 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    onOpen?.();
    open(offer);
  }} />;
}
