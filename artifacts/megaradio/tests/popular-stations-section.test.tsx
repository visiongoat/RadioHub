import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render as renderComponent, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const state = vi.hoisted(() => ({ inView: true, language: 'en', translations: {} as Record<string, string> }));
vi.mock('@/components/ui/in-view', () => ({ InView: ({ children, className }: { children: (visible: boolean) => React.ReactNode; className?: string }) =>
  <div data-testid="in-view" className={className}>{children(state.inView)}</div> }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: state.language,
  t: (key: string, fallback: string) => state.translations[key] ?? fallback }) }));
vi.mock('@/components/ui/station-card', () => ({ default: ({ station, onPlay, showVotes }: any) =>
  <button onClick={() => onPlay(station, 'random')} data-votes={showVotes}>{station.name}</button> }));
import PopularStationsSection from '../src/components/PopularStationsSection';
function render(view: React.ReactElement, client = new QueryClient()) {
  const wrap = (child: React.ReactElement) => <QueryClientProvider client={client}>{child}</QueryClientProvider>;
  const result = renderComponent(wrap(view));
  return { ...result, rerender: (child: React.ReactElement) => result.rerender(wrap(child)) };
}
const stations = [{ _id: 'one', name: 'Radio One' }, { _id: 'two', name: 'Radio Two' }];
beforeEach(() => { sessionStorage.clear(); state.inView = true; state.language = 'en'; state.translations = {}; });

describe('popular section bounded loading reservation', () => {
  it('releases its mobile height entirely when a pending query settles empty or fails', () => {
    const props = { stations: [], country: 'all', pageCount: 1, onPlay: vi.fn() };
    const { container, rerender } = render(<PopularStationsSection {...props} isPending />);
    expect(container.querySelectorAll('[class*=animate-pulse]')).toHaveLength(18);
    rerender(<PopularStationsSection {...props} isPending={false} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('shows only actual rows without a persistent minimum height and preserves playback and votes', () => {
    const onPlay = vi.fn();
    render(<PopularStationsSection stations={stations} isPending={false} country="Austria" pageCount={1} onPlay={onPlay} />);
    expect(screen.getByTestId('in-view')).not.toHaveAttribute('class');
    expect(screen.getAllByRole('button', {name:/^Radio /})).toHaveLength(2); expect(screen.queryByText('from Austria')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Radio One' }));
    expect(onPlay).toHaveBeenCalledWith(stations[0], 'random');
    expect(screen.getByRole('button', { name: 'Radio One' })).toHaveAttribute('data-votes', 'true');
  });
  it('retains lazy content mounting with the real row count rather than a full placeholder set', () => {
    state.inView = false;
    const props = { stations, isPending: false, country: 'all', pageCount: 1, onPlay: vi.fn() };
    const { container, rerender } = render(<PopularStationsSection {...props} />);
    expect(screen.queryByRole('button', {name:/^Radio /})).toBeNull(); expect(container.querySelectorAll('[class*=animate-pulse]')).toHaveLength(2);
    state.inView = true; rerender(<PopularStationsSection {...props} />);
    expect(screen.getAllByRole('button', {name:/^Radio /})).toHaveLength(2); expect(container.querySelectorAll('[class*=animate-pulse]')).toHaveLength(0);
  });
  it('renders eighteen cards in the same grid', () => {
    const { container } = render(<PopularStationsSection stations={Array.from({ length: 18 }, (_, i) => ({ _id: i, name: `Radio ${i}` }))}
      isPending={false} country="all" pageCount={1} onPlay={vi.fn()} />);
    expect(screen.getAllByRole('button', {name:/^Radio /})).toHaveLength(18);
    expect(container.querySelector('.home-station-grid')).toBeInTheDocument();
  });
  it('loads the next shared catalog page on request and restores it when returning Home', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const first = Array.from({ length: 18 }, (_, i) => ({ _id: String(i), name: `Radio ${i}` }));
    const second = Array.from({ length: 18 }, (_, i) => ({ _id: String(i + 18), name: `Radio ${i + 18}` }));
    client.setQueryData(['/api/stations/precomputed', 'all', 2], { stations: second, pagination: { total: 36, pages: 2 } });
    const props = { stations: first, isPending: false, country: 'all', pageCount: 2, onPlay: vi.fn() };
    const { unmount } = render(<PopularStationsSection {...props} />, client);
    expect(screen.getByRole('button', { name: 'Radio 0' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change stations' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Radio 18' })).toBeInTheDocument());
    unmount();
    render(<PopularStationsSection {...props} />, client);
    expect(screen.getByRole('button', { name: 'Radio 18' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change stations' }));
    expect(screen.getByRole('button', { name: 'Radio 0' })).toBeInTheDocument();
  });
  it('uses the translated heading without repeating the selected country', () => {
    state.language = 'de'; state.translations = { from: 'aus', homepage_popular_stations: 'Beliebte Sender' };
    render(<PopularStationsSection stations={stations} isPending={false} country="Austria" pageCount={1} onPlay={vi.fn()} />);
    expect(screen.queryByText('aus Österreich')).toBeNull();
    expect(screen.getByRole('heading')).toHaveTextContent('Beliebte Sender');
  });
});
