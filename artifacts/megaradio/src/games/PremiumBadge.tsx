import { OfferLink } from '@/components/OfferLink';
import { createContext, useContext } from 'react'

// The offer opens in place so the current seat and its socket stay connected.
export const PremiumOffer = createContext<string | null>(null)

export function PremiumBadge({ active }: { active?: boolean }) {
  const href = useContext(PremiumOffer)
  if (!active) return null
  const badge = <img src="/images/premium/profile-badge.svg" alt="Premium" width={53} height={16} />
  return href ? (
    <OfferLink
      className="mg-premium"
      href={href}
      aria-label="Premium paketlerini gör"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {badge}
    </OfferLink>
  ) : (
    <span className="mg-premium">{badge}</span>
  )
}
