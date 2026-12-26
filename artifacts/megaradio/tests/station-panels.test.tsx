import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { StationPanels } from '../src/components/stations/station-panels';

const mocks = vi.hoisted(() => ({ request: vi.fn(), recommend: vi.fn(), play: vi.fn() }));
vi.mock('@/lib/queryClient', () => ({ apiRequest: mocks.request }));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({ getLocalizedUrl: (path: string) => '/tr' + path }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: 'tr' }) }));
vi.mock('@/hooks/useMLRecommendations', () => ({ useStationRecommendations: mocks.recommend }));
vi.mock('@/components/ui/station-logo', () => ({ default: () => null }));
vi.mock('@/components/stations/visuals/broadcastCover', () => ({ broadcastCover: async () => null }));

const station = { _id: 'main', name: 'TRT FM', mediaGroupId: 'TRT' };
const siblings = Array.from({ length: 7 }, (_, i) => ({ _id: String(i), name: 'Radio ' + i, slug: 'radio-' + i, genres: ['news'] }));
const tracks = Array.from({ length: 6 }, (_, index) => ({ artist: 'Singer', title: 'Title ' + index, playedAt: 20 - index }));
const reply = (value: unknown) => ({ json: async () => value });
function mount(current = station, showPanels?: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const ui = (active: boolean) => <QueryClientProvider client={client}>
    <StationPanels showPanels={showPanels} key={current._id} station={current} playing={active} track={active ? 'New song' : undefined}
      similar={[siblings[0]]} onPlay={mocks.play} />
  </QueryClientProvider>;
  const view = render(ui(false));
  return () => view.rerender(ui(true));
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.recommend.mockReturnValue({ data: [station, ...siblings] });
  mocks.request.mockImplementation(async (_method, path: string) => path.includes('media-group')
    ? reply({ stations: [station, ...siblings, siblings[3]], nextOffset: null })
    : reply({ recentTracks: [{ title: 'TRT FM' }, tracks[0], ...tracks] }));
});

it('defaults to the group strip alone without any panel data requests, even on playback changes', async () => {
  const play = mount();
  const strip = await screen.findByRole('navigation', { name: 'Medya Grubu Radyoları' });
  expect(within(strip).getAllByRole('link')).toHaveLength(8);
  play();
  expect(screen.queryByRole('region')).toBeNull();
  expect(mocks.request.mock.calls.map(([, path]) => path)).toEqual(['/api/stations/main/media-group?offset=0']);
  expect(mocks.recommend).not.toHaveBeenCalled();
});

it('leaves no band or extra requests on ungrouped stations by default', () => {
  mount({ ...station, mediaGroupId: '' });
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('region')).toBeNull();
  expect(mocks.request).not.toHaveBeenCalled();
  expect(mocks.recommend).not.toHaveBeenCalled();
});

it('limits and refreshes real history, suppressing station IDs and consecutive repeats', async () => {
  const play = mount(station, true);
  const panel = await screen.findByRole('region', { name: /son 5 şarkı/ });
  await waitFor(() => expect(within(panel).getAllByRole('listitem')).toHaveLength(5));
  expect(panel).not.toHaveTextContent('Title 5');
  expect(panel).not.toHaveTextContent('TRT FM');
  expect(mocks.request.mock.calls[0][1]).toBe('/api/now-playing/main?snapshot=1');
  mocks.request.mockResolvedValue(reply({ recentTracks: [{ title: 'New song' }] }));
  play();
  await screen.findByText('New song');
  expect(panel).not.toHaveTextContent('Title 0');
});

it('shows the active station first in the horizontal strip and keeps both panels on the same query', async () => {
  const play = mount(station, true);
  const strip = await screen.findByRole('navigation', { name: 'Medya Grubu Radyoları' });
  const links = within(strip).getAllByRole('link');
  expect(links).toHaveLength(8);
  expect(links[0]).toHaveTextContent('TRT FM');
  expect(links[0]).toHaveAttribute('aria-current', 'page');
  expect(links[1]).toHaveAttribute('href', '/tr/station/radio-0');
  expect(links[1]).toHaveTextContent('Haberler');
  expect(screen.getByRole('region', { name: 'TRT Grubu Radyoları' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: /son 5 şarkı/ })).toBeInTheDocument();
  expect(mocks.request.mock.calls.filter(call => call[1].includes('media-group'))).toHaveLength(1);
  fireEvent.keyDown(links[0], { key: 'ArrowRight' });
  expect(links[1]).toHaveFocus();
  fireEvent.keyDown(links[1], { key: 'End' });
  expect(links[7]).toHaveFocus();
  fireEvent.click(links[7]);
  expect(mocks.play).toHaveBeenCalledWith(siblings[6]);
  play();
  fireEvent.click(links[0]);
  expect(mocks.play).toHaveBeenCalledTimes(1);
});

it('extends both views on horizontal scroll without adding duplicate stations', async () => {
  mocks.request.mockImplementation(async (_method, path: string) => !path.includes('media-group')
    ? reply({}) : path.endsWith('offset=0') ? reply({ stations: siblings.slice(0,6), nextOffset: 6 })
    : reply({ stations: siblings.slice(5), nextOffset: null }));
  mount(station, true);
  const strip = await screen.findByRole('navigation');
  const track = strip.querySelector('.station-strip__track')!;
  Object.defineProperties(track, { scrollWidth: { value: 1200 }, clientWidth: { value: 500 } });
  fireEvent.scroll(track, { target: { scrollLeft: 120 } });
  expect(track).toHaveAttribute('data-before');
  expect(track).toHaveAttribute('data-after');
  expect(mocks.request).toHaveBeenCalledTimes(2);
  fireEvent.scroll(track, { target: { scrollLeft: 700 } });
  expect(track).not.toHaveAttribute('data-after');
  await within(strip).findByText('Radio 6');
  expect(within(strip).getAllByRole('link')).toHaveLength(8);
  expect(within(screen.getByRole('region', { name: 'TRT Grubu Radyoları' })).getAllByRole('link')).toHaveLength(7);
  expect(mocks.request).toHaveBeenCalledTimes(3);
});

it('keeps siblings in the same keyboard-scrollable list and plays a station', async () => {
  mount(station, true);
  const group = await screen.findByRole('region', { name: 'TRT Grubu Radyoları' });
  expect(within(group).getByRole('list')).toHaveAttribute('tabindex', '0');
  expect(group).not.toHaveTextContent('TRT FM');
  expect(mocks.recommend).not.toHaveBeenCalledWith(true);
  expect(within(group).queryByRole('button')).toBeNull();
  expect(within(group).getAllByRole('link')).toHaveLength(7);
  const list = within(group).getByRole('list');
  expect(group).toHaveTextContent('1–5 / 7');
  Object.defineProperty(list, 'clientHeight', { value: 210 });
  fireEvent.scroll(list, { target: { scrollTop: 84 } });
  expect(group).toHaveTextContent('3–7 / 7');
  const link = within(group).getByRole('link', { name: /Radio 6 - Haberler/ });
  expect(link).toHaveAttribute('href', '/tr/station/radio-6');
  fireEvent.click(link);
  expect(mocks.play).toHaveBeenCalledWith(siblings[6]);
});

it('loads the next group page near the bottom, retaining position and ignoring repeated scrolls', async () => {
  mocks.request.mockImplementation(async (_method, path: string) => !path.includes('media-group')
    ? reply({}) : path.endsWith('offset=0') ? reply({ stations: siblings.slice(0,6), nextOffset: 6 })
    : reply({ stations: siblings.slice(5), nextOffset: null }));
  mount(station, true);
  const list = await screen.findByRole('list', { name: 'TRT Grubu Radyoları' });
  Object.defineProperties(list, { scrollHeight: { value: 720 }, clientHeight: { value: 210 } });
  fireEvent.scroll(list, { target: { scrollTop: 100 } });
  expect(mocks.request).toHaveBeenCalledTimes(2);
  fireEvent.scroll(list, { target: { scrollTop: 500 } });
  fireEvent.scroll(list);
  await within(list).findByText('Radio 6');
  expect(within(list).getAllByRole('link')).toHaveLength(7);
  expect(list.scrollTop).toBe(500);
  expect(mocks.request.mock.calls.map(call => call[1]).filter(path => path.endsWith('offset=6'))).toHaveLength(1);
});

it('uses suggestions only without siblings and excludes the active station and similar list', async () => {
  mocks.request.mockResolvedValue(reply({}));
  mount({ ...station, mediaGroupId: '' }, true);
  const panel = await screen.findByRole('region', { name: 'Sizin İçin' });
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(panel).not.toHaveTextContent('TRT FM');
  expect(panel).not.toHaveTextContent('Radio 0');
  expect(within(panel).getAllByRole('link')).toHaveLength(5);
  expect(mocks.request.mock.calls.some(([, path]) => path.includes('media-group'))).toBe(false);
  expect(screen.getByText('Henüz şarkı bilgisi yok.')).toBeInTheDocument();
});
