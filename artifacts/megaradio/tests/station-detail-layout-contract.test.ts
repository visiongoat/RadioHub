import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import React, { Suspense } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { AD_SLOTS, DIRECT_AD_ROTATION_MS } from '../src/lib/advertising-placements';

const station = readFileSync(path.resolve(process.cwd(), 'src/pages/stations/[id].tsx'), 'utf8');
const carousel = readFileSync(path.resolve(process.cwd(), 'src/components/ad-carousel.tsx'), 'utf8');

// Exercise the actual page's small JSX block without booting station queries,
// the audio player or any advertising SDK in a layout regression test.
const parsed = ts.createSourceFile('station.tsx', station, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let frameNode: ts.JsxElement | undefined;
function findFrame(node: ts.Node) {
  if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(attribute =>
    ts.isJsxAttribute(attribute) && attribute.name.getText(parsed) === 'data-testid' &&
    attribute.initializer && ts.isStringLiteral(attribute.initializer) && attribute.initializer.text === 'station-desktop-ad-frame')) frameNode = node;
  ts.forEachChild(node, findFrame);
}
findFrame(parsed);
if (!frameNode) throw new Error('Station desktop reservation frame is missing');
const compiled = ts.transpileModule(`export const Fixture = ({isAdFree, showAdvertisements, advertisements}) => (${frameNode.getText(parsed)});`, {
  compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

it.each(['auth-loading', 'auth-error', 'google', 'manual', 'failed-manual', 'lazy-loading', 'premium', 'one-time-ad-free'])
  ('keeps one desktop frame during %s, including SDK dimension resets, without weakening the advertisement gate', state => {
    const suspended = new Promise(() => {});
    const exports: { Fixture?: React.ComponentType<any> } = {};
    const unit = () => React.createElement('div', { 'data-ad': 'google', style: { minHeight: '90px' } });
    const manual = ({ fallback }: { fallback: React.ReactNode }) => {
      if (state === 'lazy-loading') throw suspended;
      return state === 'failed-manual' ? fallback : React.createElement('div', { 'data-ad': 'manual', style: { width: '218px', height: '218px' } });
    };
    new Function('exports', 'React', 'Suspense', 'AdCarousel', 'AdSenseUnit', 't', 'AD_SLOTS', 'DIRECT_AD_ROTATION_MS', compiled)(
      exports, React, Suspense, manual, unit, (_key: string, fallback: string) => fallback,
      AD_SLOTS, DIRECT_AD_ROTATION_MS,
    );
    const isAdFree = state === 'premium' || state === 'one-time-ad-free';
    const showAdvertisements = !isAdFree && !state.startsWith('auth-');
    const advertisements = ['manual', 'failed-manual', 'lazy-loading'].includes(state)
      ? [{ position: 'desktop_sidebar', isActive: true }] : [];
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(React.createElement(exports.Fixture!, { isAdFree, showAdvertisements, advertisements }));
    const frame = container.querySelector<HTMLElement>('[data-testid="station-desktop-ad-frame"]')!;
    expect(frame.className).toContain(isAdFree ? 'hidden lg:block' : 'hidden lg:grid');
    expect(frame.style.width).toBe(isAdFree ? '' : 'clamp(224px, 25%, 300px)');
    expect(frame.style.flexShrink).toBe(isAdFree ? '' : '0');
    expect(frame.style.gridTemplateRows).toBe(isAdFree ? '' : 'minmax(224px, auto)');
    const inner = frame.firstElementChild as HTMLElement;
    expect(inner.style.minHeight).toBe(isAdFree ? '' : '224px');
    if (!showAdvertisements || state === 'lazy-loading') expect(frame.querySelector('[data-ad]')).toBeNull();
    else expect(frame.querySelector('[data-ad]')?.getAttribute('data-ad')).toBe(state === 'manual' ? 'manual' : 'google');
    if (state === 'manual') expect((frame.querySelector('[data-ad]') as HTMLElement).style.height).toBe('218px');
    if (!isAdFree) {
      // Replay the exact responsive-AdSense ancestor mutations seen in a real
      // filled slot. Height/min-height alone are not a durable reservation.
      // jsdom checks the independent CSS contract; live browser QA checks pixels.
      frame.style.setProperty('height', 'auto', 'important');
      inner.style.setProperty('min-height', '0px', 'important');
      inner.style.setProperty('height', 'auto', 'important');
      expect(frame.style.getPropertyPriority('height')).toBe('important');
      expect(inner.style.minHeight).toBe('0px');
      expect(inner.style.getPropertyPriority('min-height')).toBe('important');
      expect(frame.style.gridTemplateRows).toBe('minmax(224px, auto)');
      expect(frame.className).toContain('hidden lg:grid');
      expect(frame.style.width).toBe('clamp(224px, 25%, 300px)');
    }
  });

it('desktop ad placeholders match the existing resolved carousel and AdSense minimum heights', () => {
  const desktop = station.slice(station.indexOf('data-testid="station-desktop-ad-frame"'), station.indexOf('<section className="station-about"'));
  expect(carousel).toMatch(/case 'desktop_sidebar':\s*return 'w-\[218px\] h-\[218px\]/);
  expect(desktop).toMatch(/fallback=\{<div className="[^"]*w-\[218px\] h-\[218px\][^"]*" \/>\}[\s\S]*?<AdCarousel/);
  expect(desktop).toMatch(/fallback=\{<div className="[^"]*w-full h-\[224px\][^"]*" \/>\}[\s\S]*?<AdSenseUnit[^>]*creativeHeight=\{224\}/);
  expect(desktop).not.toMatch(/aspect-square h-56/);
  expect(station).toContain("text-center sm:mt-0 hidden lg:block");
  expect(station).toContain("text-center sm:mt-0 hidden lg:grid");
  expect(desktop).toContain('showAdvertisements &&');
  expect(station).toContain('const showAdvertisements = !isAdFree && !premiumLoading && !premiumError');
  expect(station).toContain("getAdSensePageType(window.location.pathname + window.location.search) === 'station'");
  expect(desktop).toContain('autoSwitchInterval={DIRECT_AD_ROTATION_MS}');
  expect(desktop).toContain('adSlot={AD_SLOTS.stationSidebar}');
  expect(DIRECT_AD_ROTATION_MS).toBe(30_000);
});

it('keeps mobile and desktop content ad blocks mutually exclusive and gives the content its own unit', () => {
  const desktop = station.match(/<div className="([^"]+)" data-ad-section="station-content-desktop">/)?.[1];
  const mobile = station.match(/<div className="([^"]+)" data-ad-section="station-content-mobile">/)?.[1];
  expect(desktop).toContain('hidden md:block');
  expect(mobile).toContain('md:hidden');
  expect(station.match(/data-ad-section="station-content-/g)).toHaveLength(2);
  expect(AD_SLOTS.stationContent).not.toBe(AD_SLOTS.stationSidebar);
  expect(AD_SLOTS.catalogFooter).not.toBe(AD_SLOTS.stationContent);
});

for (const variable of ['similarStation', 'countryStation']) {
  it(`${variable} title follows its H2 section with an H3 and retains the existing visual classes`, () => {
    const title = station.match(new RegExp(`<h([1-6])\\b([^>]*)>\\s*\\{${variable}\\.name\\}\\s*</h([1-6])>`));
    expect(title).not.toBeNull();
    expect(title![1]).toBe('3'); expect(title![3]).toBe('3');
    expect(title![2]).toContain('className="text-[16px] font-medium text-white truncate"');
    expect(title![2]).toContain('fontWeight: 500');
  });
}
