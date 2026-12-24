import { createContext, useContext } from 'react'

// Opening the offer in a separate tab keeps an active seat and its socket.
export const PremiumOffer = createContext<string | null>(null)

export function PremiumBadge({ active }: { active?: boolean }) {
  const href = useContext(PremiumOffer)
  if (!active) return null
  const badge = <img src="/images/premium/profile-badge.svg" alt="Premium" width={53} height={16} />
  return href ? (
    <a
      className="mg-premium"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Premium paketlerini gör (yeni sekme)"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {badge}
    </a>
  ) : (
    <span className="mg-premium">{badge}</span>
  )
}
