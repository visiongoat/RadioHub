import { afterEach, expect, it, vi } from 'vitest';
import { homeCatalogControls, readHomeCatalogReturn, restoreHomeCatalogReturn, saveHomeCatalogReturn } from '../src/lib/home-catalog-return';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

it.each(['directory', 'listeners', 'stations'] as const)('restores %s on its original entry and stops on user scroll', control => {
  vi.useFakeTimers();
  const element = document.createElement('button');
  element.id = homeCatalogControls[control];
  document.body.appendChild(element);
  let top = 120;
  element.getBoundingClientRect = () => ({ top, height: 40 } as DOMRect);
  vi.stubGlobal('scrollY', 800);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('scrollBy', vi.fn());
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  window.history.replaceState({ other: 1 }, '', '/tr');
  saveHomeCatalogReturn(control, element, 'Türkiye', true);
  expect(window.history.state.other).toBe(1);
  const saved = readHomeCatalogReturn()!;
  expect(saved).toMatchObject({ control, top: 800, country: 'Türkiye', expanded: true, offset: 120 });
  top = 210;
  const stop = restoreHomeCatalogReturn(saved);
  vi.advanceTimersByTime(35);
  expect(document.activeElement).toBe(element);
  expect(window.scrollBy).toHaveBeenCalledWith({ top: 90, behavior: 'instant' });
  window.dispatchEvent(new Event('wheel'));
  vi.advanceTimersByTime(300);
  expect(window.scrollBy).toHaveBeenCalledTimes(1);
  stop();
  window.history.replaceState(window.history.state, '', '/en');
  expect(readHomeCatalogReturn()).toBeUndefined();
});
