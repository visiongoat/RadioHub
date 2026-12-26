import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AdSenseUnit from '../src/components/ads/AdSenseUnit';

vi.mock('@/hooks/usePremiumStatus', () => ({ usePremiumStatus: () => ({ isActive: false, isLoading: false }) }));
vi.mock('@/lib/adsense-runtime', () => ({
  ADSENSE_CLIENT: 'test', ensureAdSenseScript: async () => false,
  getAdvertisementLabel: () => 'Reklam', isAdSensePage: () => true,
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('uses an exact cover-height, fluid-width display slot without auto overrides only in the hero', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    { width: 300, height: 224, top: 100, bottom: 324, left: 100, right: 400 } as DOMRect);
  const view = render(<AdSenseUnit creativeHeight={224} />);
  const creative = view.container.querySelector('ins');
  expect(creative).toHaveStyle({ width: '100%', height: '224px' });
  expect(creative).not.toHaveAttribute('data-ad-format');
  expect(creative).not.toHaveAttribute('data-full-width-responsive');
  view.rerender(<AdSenseUnit />);
  expect(view.container.querySelector('ins')).toHaveAttribute('data-ad-format', 'auto');
  expect(view.container.querySelector('ins')).toHaveAttribute('data-full-width-responsive', 'true');
});
