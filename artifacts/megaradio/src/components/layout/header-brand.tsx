import { Link } from 'wouter';
import './header-brand.css';

interface HeaderBrandProps {
  href: string;
  variant?: 'public' | 'profile' | 'footer';
}

/** Shared Figma brand mark for the header and footer. */
export function HeaderBrand({ href, variant = 'public' }: HeaderBrandProps) {
  return (
    <Link href={href} aria-label="MegaRadio" className={`not-active header-brand${variant === 'profile' ? ' header-brand--profile' : variant === 'footer' ? ' footer-brand' : ''}`}>
      <span className="header-brand__mark" aria-hidden="true">
        <img
          src="/icons/megaradio-brand.svg"
          width={50}
          height={50}
          loading={variant === "footer" ? "lazy" : "eager"}
          decoding="async"
          alt=""
          title={variant === "footer" ? "MegaRadio" : undefined}
          className="header-brand__image"
        />
      </span>
      <span className="header-brand__wordmark font-ubuntu" aria-hidden="true">
        <span className="header-brand__mega">mega</span><span>radio</span>
      </span>
    </Link>
  );
}
