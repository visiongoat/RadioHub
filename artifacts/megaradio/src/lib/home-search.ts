export const OPEN_HOME_SEARCH = 'megaradio:open-home-search';

export type HomeSearchOpenEvent = CustomEvent<{ returnFocusTo: HTMLElement | null }>;

export function homeSearchUsesMobileOverlay() {
  return window.innerWidth < 640 || window.matchMedia?.('(hover: none) and (pointer: coarse)').matches === true;
}

// A mounted home page claims the request; other routes (or a still-loading
// home page) can keep the header's standalone search as a fallback.
export function requestHomeSearch(returnFocusTo: HTMLElement | null): boolean {
  return !window.dispatchEvent(new CustomEvent(OPEN_HOME_SEARCH, {
    cancelable: true,
    detail: { returnFocusTo },
  }));
}

/** Keyboard selection should move the results viewport only. */
export function revealSearchResult(option: HTMLElement | null | undefined) {
  if (!option) return;
  const viewport = option.closest<HTMLElement>('[data-radix-scroll-area-viewport]');
  if (!viewport) return;
  const row = option.getBoundingClientRect();
  const visible = viewport.getBoundingClientRect();
  if (row.top < visible.top) viewport.scrollTop += row.top - visible.top;
  else if (row.bottom > visible.bottom) viewport.scrollTop += row.bottom - visible.bottom;
}
