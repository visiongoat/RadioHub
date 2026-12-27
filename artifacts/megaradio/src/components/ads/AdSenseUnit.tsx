import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { usePremiumStatus } from '@/hooks/usePremiumStatus';
import { ADSENSE_CLIENT, ensureAdSenseScript, getAdvertisementLabel, isAdSensePage } from '@/lib/adsense-runtime';

export interface AdSenseUnitProps {
  adSlot?: string;
  adFormat?: 'auto' | 'fluid' | 'rectangle' | 'vertical' | 'horizontal';
  fullWidthResponsive?: boolean;
  /** Responsive width with a reserved creative height (label above the slot). */
  creativeHeight?: number;
  className?: string;
  /** Optional for in-grid units whose space can be returned to nearby items. */
  onUnavailable?: () => void;
}

declare global { interface Window { adsbygoogle: unknown[] } }

export default function AdSenseUnit(props: AdSenseUnitProps) {
  // Google owns a filled <ins>. A new slot/format needs a fresh element.
  return <AdSensePlacement key={JSON.stringify([props.adSlot, props.adFormat, props.fullWidthResponsive, props.creativeHeight])} {...props} />;
}

function AdSensePlacement({ adSlot = '3609188113', adFormat = 'auto', fullWidthResponsive = true, creativeHeight, className = '', onUnavailable }: AdSenseUnitProps) {
  // Subscribe independently of the deferred public router. Its old editorial
  // page can remain mounted while the actual URL is already a private page.
  const [location] = useLocation();
  const search = useSearch();
  const { isActive: isAdFree, isLoading, error } = usePremiumStatus();
  const routeAllowed = isAdSensePage(location + (search ? `?${search}` : '')) && isAdSensePage(window.location.pathname + window.location.search);
  const allowed = !isAdFree && !isLoading && !error && routeAllowed;
  const containerRef = useRef<HTMLDivElement>(null);
  const pushedRef = useRef<HTMLElement | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const [exposed, setExposed] = useState(false);

  useEffect(() => {
    if (!allowed || !visible) return;
    let active = true;
    const stillEligible = () => active && isAdSensePage(window.location.pathname + window.location.search)
      && document.visibilityState !== 'hidden' && (containerRef.current?.getBoundingClientRect().width || 0) > 0;
    const handleReady = (ready: boolean) => {
      if (!stillEligible()) return;
      setSdkReady(ready);
      if (!ready) onUnavailable?.();
    };
    const load = () => {
      if (stillEligible()) void ensureAdSenseScript().then(handleReady);
    };
    const reconnect = () => {
      if (stillEligible()) void ensureAdSenseScript(true).then(handleReady);
    };
    window.addEventListener('online', reconnect);
    // Yield only after an eligible placement actually enters the viewport.
    // A hidden responsive counterpart or a distant footer must not start SDKs.
    const idle = window.requestIdleCallback?.(load, { timeout: 2000 });
    const timer = idle === undefined ? setTimeout(load, 500) : undefined;
    return () => {
      active = false;
      window.removeEventListener('online', reconnect);
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
      clearTimeout(timer);
    };
  }, [allowed, visible, onUnavailable]);

  useEffect(() => {
    const container = containerRef.current;
    if (!allowed || !container) { setVisible(false); setExposed(false); return; }
    const hasIntersectionObserver = typeof IntersectionObserver === 'function';
    let inView = false;
    const check = () => {
      const rect = container.getBoundingClientRect();
      // Legacy webviews still need a real viewport test, not merely a nonzero
      // width: a distant footer has width too. Modern browsers retain IO.
      const intersectsViewport = hasIntersectionObserver ? inView : rect.bottom > 0 && rect.right > 0
        && rect.top < window.innerHeight && rect.left < window.innerWidth && rect.height > 0;
      const visible = intersectsViewport && document.visibilityState !== 'hidden' && rect.width > 0;
      setVisible(visible);
      if (visible) setExposed(true);
    };
    const observer = !hasIntersectionObserver ? undefined : new IntersectionObserver(entries => {
      inView = !!entries[0]?.isIntersecting;
      check();
    }, { rootMargin: '0px' });
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(check);
    observer?.observe(container);
    resize?.observe(container);
    window.addEventListener('resize', check);
    if (!hasIntersectionObserver) window.addEventListener('scroll', check, { passive: true });
    document.addEventListener('visibilitychange', check);
    check();
    return () => {
      observer?.disconnect(); resize?.disconnect(); window.removeEventListener('resize', check);
      if (!hasIntersectionObserver) window.removeEventListener('scroll', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [allowed]);

  useEffect(() => {
    if (!onUnavailable || !allowed || !exposed) return;
    const ins = containerRef.current?.querySelector('ins.adsbygoogle');
    if (!ins) return;
    // A pending or optimized slot can still display content. Only release
    // a confirmed no-fill, even if it arrives after scrolling away.
    const check = () => {
      if (ins.getAttribute('data-ad-status') === 'unfilled') onUnavailable();
    };
    const observer = new MutationObserver(check);
    observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
    check();
    return () => observer.disconnect();
  }, [allowed, exposed, onUnavailable]);

  useEffect(() => {
    if (!allowed || !visible || !sdkReady || !isAdSensePage(window.location.pathname + window.location.search) || document.visibilityState === 'hidden') return;
    const ins = containerRef.current?.querySelector<HTMLElement>('ins.adsbygoogle');
    if (!ins || pushedRef.current === ins || ins.hasAttribute('data-adsbygoogle-status') || ins.getBoundingClientRect().width <= 0) return;
    try {
      // Treat even a throwing SDK call as this element's single attempt: the
      // SDK may have partially handled it before throwing. Scroll is no retry.
      pushedRef.current = ins;
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch { onUnavailable?.(); }
  }, [allowed, visible, sdkReady, onUnavailable]);

  if (isAdFree || !routeAllowed) return null;
  return (
    <div ref={containerRef} className={`adsense-container ${className}`} style={{ minHeight: creativeHeight ?? 90, position: creativeHeight ? 'relative' : undefined }} data-ad-placement={adSlot}>
      {allowed && <div className={`mb-2 text-center text-xs leading-4 text-neutral-400${creativeHeight ? ' absolute inset-x-0 bottom-full' : ''}`}>{getAdvertisementLabel(location.split('/')[1] || 'en')}</div>}
      {/* Keep an initialized element on scroll; never manufacture ad refreshes. */}
      {allowed && exposed && <ins className="adsbygoogle" style={creativeHeight
          ? { display: 'block', width: '100%', height: creativeHeight }
          : { display: 'block', minHeight: '90px' }}
        data-ad-client={ADSENSE_CLIENT} data-ad-slot={adSlot} data-ad-format={creativeHeight ? undefined : adFormat}
        data-full-width-responsive={creativeHeight && fullWidthResponsive ? undefined : fullWidthResponsive.toString()} />}
    </div>
  );
}
