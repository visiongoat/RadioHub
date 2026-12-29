export const homeCatalogControls = {
  listeners: 'home-listeners-all',
  directory: 'home-stations-directory',
  stations: 'home-stations-all',
} as const;

type CatalogControl = keyof typeof homeCatalogControls;
type HomeCatalogReturn = {
  path: string;
  control: CatalogControl;
  top: number;
  offset: number;
  country: string;
  expanded: boolean;
};

export function readHomeCatalogReturn(): HomeCatalogReturn | undefined {
  if (typeof window === 'undefined') return undefined;
  const saved = window.history.state?.homeCatalogReturn as HomeCatalogReturn | undefined;
  if (saved?.path === window.location.pathname
    && (saved.control === 'listeners' || saved.control === 'stations' || saved.control === 'directory')
    && Number.isFinite(saved.top) && Number.isFinite(saved.offset)) return saved;
  return undefined;
}

export function saveHomeCatalogReturn(control: CatalogControl, element: HTMLElement, country: string, expanded: boolean) {
  const { history, location, scrollY } = window;
  const homeCatalogReturn: HomeCatalogReturn = {
    path: location.pathname, control, country, expanded, top: scrollY, offset: element.getBoundingClientRect().top,
  };
  history.replaceState({ ...history.state, homeCatalogReturn }, '');
}

export function restoreHomeCatalogReturn(saved: HomeCatalogReturn) {
  const signals = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
  const id = homeCatalogControls[saved.control];
  let frame = 0;
  let focused = false;

  const restore = () => {
    const control = document.getElementById(id);
    if (!control || control.matches(':disabled')) {
      if (!focused) window.scrollTo({ top: saved.top, behavior: 'instant' });
      return;
    }

    // Keep the control at its old viewport offset as sections above it load.
    const maxOffset = Math.max(0, window.innerHeight - control.getBoundingClientRect().height);
    const correction = control.getBoundingClientRect().top - Math.min(maxOffset, Math.max(0, saved.offset));
    if (Math.abs(correction) > 1) window.scrollBy({ top: correction, behavior: 'instant' });
    if (!focused || document.activeElement === document.body) {
      control.focus({ preventScroll: true });
      focused = document.activeElement === control;
    }
  };

  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(restore);
  };
  const observer = new ResizeObserver(schedule);
  const content = document.querySelector('main') ?? document.body;
  observer.observe(content);
  const mutations = new MutationObserver(schedule);
  mutations.observe(content, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
  // Browsers finish restoring history focus after the first render.
  const settle = window.setTimeout(schedule, 150);
  const timeout = window.setTimeout(stop, 2500);

  function stop() {
    observer.disconnect();
    mutations.disconnect();
    cancelAnimationFrame(frame);
    window.clearTimeout(settle);
    window.clearTimeout(timeout);
    for (const signal of signals) window.removeEventListener(signal, stop, true);
  }
  for (const signal of signals) window.addEventListener(signal, stop, { capture: true, passive: true });
  window.scrollTo({ top: saved.top, behavior: 'instant' });
  schedule();
  return stop;
}
