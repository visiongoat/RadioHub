import { useLayoutEffect, type RefObject } from 'react';

const GAP = 12;
const TOOLBAR = '#ft-floating-toolbar';
const INLINE_LINK = '.ipr-container, .google-revocation-link-placeholder';
const FLOATING_CONTROLS = '.ft-reg-button, .ft-reg-bubble';

export function usePlayerViewportClearance(playerRef: RefObject<HTMLDivElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const player = playerRef.current;
    if (!active || !player) return;

    const html = document.documentElement;
    const viewport = window.visualViewport;
    let frame: number | undefined;
    let offset = 0;
    let toolbar: Element | null = null;
    let inlineLink: Element | null = null;

    const update = () => {
      frame = undefined;
      const dock = player.getBoundingClientRect();
      const dockBottom = dock.bottom + offset;
      const dockTop = dock.top + offset;
      const viewportTop = viewport?.offsetTop ?? 0;
      const overlayRects: DOMRect[] = [];
      let inlineAtPageEnd = false;

      if (toolbar && !toolbar.classList.contains('ft-hidden') && getComputedStyle(toolbar).visibility === 'visible') {
        // The open message can extend past the toolbar's own bounding box.
        for (const element of toolbar.querySelectorAll(FLOATING_CONTROLS)) {
          if (getComputedStyle(element).visibility === 'visible') overlayRects.push(element.getBoundingClientRect());
        }
      }
      if (inlineLink) {
        const root = inlineLink.getRootNode();
        const host = root instanceof ShadowRoot ? root.host : inlineLink;
        const rect = inlineLink.getBoundingClientRect();
        if (rect.height > 0 && getComputedStyle(inlineLink).visibility === 'visible') {
          if (getComputedStyle(host).position === 'fixed' || getComputedStyle(inlineLink).position === 'fixed') {
            overlayRects.push(rect);
          } else {
            inlineAtPageEnd = host.parentElement === document.body;
          }
        }
      }

      let nextOffset = 0;
      for (const rect of overlayRects) {
        if (rect.width <= 0 || rect.height <= 0 || rect.left >= dock.right || rect.right <= dock.left ||
            rect.bottom + GAP <= dockTop || rect.top >= dockBottom) continue;
        nextOffset = Math.max(nextOffset, Math.ceil(dockBottom - rect.top + GAP));
      }
      // Keep the dock on screen in short landscape/zoomed viewports as well.
      offset = Math.min(nextOffset, Math.max(0, Math.floor(dockTop - viewportTop - GAP)));
      const dockHeight = Math.ceil(dock.height);
      html.style.setProperty('--mini-player-bottom-offset', `${offset}px`);
      html.style.setProperty('--mini-player-stack-height', `${dock.height + offset}px`);
      html.style.setProperty('--mini-player-scroll-clearance', `${dockHeight + offset + GAP}px`);
      const pageEndSpace = inlineAtPageEnd ? dockHeight + offset + GAP : offset;
      html.style.setProperty('--mini-player-page-end-space', `${pageEndSpace}px`);
    };

    const schedule = () => {
      if (frame === undefined) frame = requestAnimationFrame(update);
    };
    const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : undefined;
    const onVendorChange = () => { discover(); schedule(); };
    const vendorChanges = new MutationObserver(onVendorChange);
    const bodyChanges = new MutationObserver(onVendorChange);
    const discover = () => {
      // AdSense can use an open shadow root directly under body, outside React's root.
      const shadowRoots = Array.from(document.body.children, element => element.shadowRoot)
        .filter((root): root is ShadowRoot => root !== null);
      const roots = [document, ...shadowRoots];
      toolbar = roots.map(root => root.querySelector(TOOLBAR)).find(Boolean) ?? null;
      inlineLink = roots.map(root => root.querySelector(INLINE_LINK)).find(Boolean) ?? null;
      vendorChanges.disconnect();
      resized?.disconnect();
      resized?.observe(player);
      for (const element of [toolbar, inlineLink]) {
        if (!element) continue;
        const root = element.getRootNode();
        const options = { attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-expanded'], childList: true, subtree: true };
        vendorChanges.observe(root instanceof ShadowRoot ? root : element, options);
        if (root instanceof ShadowRoot) vendorChanges.observe(root.host, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
        resized?.observe(element);
      }
      toolbar?.querySelectorAll(FLOATING_CONTROLS).forEach(element => resized?.observe(element));
    };

    bodyChanges.observe(document.body, { childList: true });
    window.addEventListener('resize', schedule);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    discover();
    update();

    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      resized?.disconnect();
      bodyChanges.disconnect();
      vendorChanges.disconnect();
      window.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      html.style.removeProperty('--mini-player-bottom-offset');
      html.style.removeProperty('--mini-player-stack-height');
      html.style.removeProperty('--mini-player-scroll-clearance');
      html.style.removeProperty('--mini-player-page-end-space');
    };
  }, [playerRef, active]);
}
