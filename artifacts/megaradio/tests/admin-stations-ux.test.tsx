import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFile } from 'node:fs/promises';
import { adminStationDescriptionCount, adminStationHealth, adminStationPageWindow } from '../src/lib/admin-station-list';
import StationTable from '../src/components/stations/station-table';
import Filters from '../src/components/stations/filters';
import AdminStationPagination from '../src/components/stations/admin-station-pagination';

const mocks = vi.hoisted(() => ({
  options: vi.fn(), stations: vi.fn(), request: vi.fn(), fetch: vi.fn(), toast: vi.fn(), play: vi.fn(), pause: vi.fn(),
  player: { currentStation: null as any, isPlaying: false, isLoading: false },
  stallInvalidation: false,
  translations: {} as Record<string, string>,
}));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string, fallback: string) => mocks.translations[key] || fallback }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => ({ ...mocks.player, playStation: mocks.play, pause: mocks.pause }) }));
vi.mock('@/hooks/useAdminAuth', () => ({ useAdminAuth: () => ({ isAuthenticated: true, isAdmin: true, user: { username: 'test-admin', role: 'admin' } }) }));
vi.mock('@/lib/api', () => ({ api: { getAdminStationFilterOptions: mocks.options, getAdminStations: mocks.stations, getStationsTagsStatusSummary: async () => ({ neverChecked: 0, emptyCooldown: 0 }) } }));
vi.mock('@/lib/queryClient', async () => {
  const { QueryClient } = await import('@tanstack/react-query');
  const client = new QueryClient();
  client.invalidateQueries = vi.fn(() => mocks.stallInvalidation ? new Promise<void>(() => {}) : Promise.resolve());
  return { queryClient: client, apiRequest: mocks.request, apiFetch: mocks.fetch };
});
vi.mock('@/components/stations/station-form', () => ({ default: ({ open }: { open: boolean }) => open ? <div role="dialog">Station editor</div> : null }));
import Stations from '../src/pages/stations';

const station = { _id: 'one', name: 'Example Radio', country: 'Austria', url: 'https://stream.example/live', availabilityStatus: 'unverified', lastCheckOk: false, isListVisible: true, descriptions: { en: { full: 'Article' }, de: { full: '' } } };
const tableProps = { stations: [station], onEdit: vi.fn(), onDelete: vi.fn(), onSort: vi.fn(), onPlay: vi.fn(), sortBy: 'name', sortOrder: 'asc' as const };
function wrapper(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  mocks.translations = {};
  mocks.stallInvalidation = false;
  mocks.player.currentStation = null; mocks.player.isPlaying = false; mocks.player.isLoading = false;
  mocks.options.mockResolvedValue({ countries: [{ name: 'Austria', code: 'AT' }], languages: ['German'], genres: Array.from({ length: 70 }, (_, index) => 'Genre ' + index), codecs: ['AAC', 'MP3'] });
  mocks.stations.mockImplementation(async filters => ({ stations: [station], total: filters.healthStatus === 'unavailable' ? 1 : 1000 }));
  mocks.request.mockResolvedValue({ json: async () => ({ duplicates: [], stations: [], pagination: { page: 1, total: 0, totalPages: 0 } }) });
});

describe('truthful health and content labels', () => {
  it('does not label source false, old true, or missing evidence as a confirmed outage', () => {
    expect(adminStationHealth({ lastCheckOk: false }).label).toBe('Not checked');
    expect(adminStationHealth({ lastCheckOk: true }).label).toBe('Not checked');
    expect(adminStationHealth({ availabilityStatus: 'unavailable', isListVisible: true }).tone).toBe('unverified');
    expect(adminStationHealth({ availabilityStatus: 'unavailable', isListVisible: false }).label).toBe('Hidden');
    expect(adminStationHealth({ availabilityStatus: 'working', lastCheckOk: false }).tone).toBe('working');
  });
  it('counts only supported nonempty full descriptions, not empty objects or metadata keys', () => {
    expect(adminStationDescriptionCount({ en: { full: 'x' }, de: { meta: 'meta only' }, tr: {}, es: { full: '   ' }, xx: { full: 'unsupported' }, fr: 'legacy' })).toBe(1);
    expect(adminStationDescriptionCount(null)).toBe(0);
  });
  it('renders source warnings with a working preview rather than disabling the station', () => {
    render(<StationTable {...tableProps} />);
    expect(screen.getAllByText('Not checked')).toHaveLength(2);
    expect(screen.queryByText(/^Offline$/)).not.toBeInTheDocument();
    expect(screen.getAllByTitle('1 of 14 languages have About text')).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Play Example Radio' })[0]);
    expect(tableProps.onPlay).toHaveBeenCalledOnce(); expect(tableProps.onPlay).toHaveBeenCalledWith(station);
  });
  it('explains the stream result separately from language coverage', () => {
    render(<StationTable {...tableProps} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Stream · Not checked/ })[0]);
    expect(screen.getByText('Offline')).toBeVisible();
    expect(screen.getByText(/Only a successful MegaRadio check within 24 hours/)).toBeVisible();
    expect(adminStationHealth({ availabilityCheckedAt: '2021-01-03', availabilityOutcome: 'healthy' }).label).toBe('Check expired');
    expect(adminStationHealth({ availabilityCheckedAt: '2021-01-03', availabilityOutcome: 'timeout' }).label).toBe('Inconclusive');
  });
  it('does not create a second audio instance and observes global player state', () => {
    const audio = vi.spyOn(window, 'Audio');
    render(<StationTable {...tableProps} playingStationId="one" />);
    expect(screen.getAllByRole('button', { name: 'Pause Example Radio' })).toHaveLength(2);
    expect(audio).not.toHaveBeenCalled(); audio.mockRestore();
  });
  it('preserves selections outside the current page when selecting or deselecting a page', () => {
    const change = vi.fn();
    const { rerender } = render(<StationTable {...tableProps} selectedStations={new Set(['other'])} onSelectedStationsChange={change} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all stations on this page' }));
    expect(change).toHaveBeenLastCalledWith(new Set(['other', 'one']));
    rerender(<StationTable {...tableProps} selectedStations={new Set(['other', 'one'])} onSelectedStationsChange={change} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all stations on this page' }));
    expect(change).toHaveBeenLastCalledWith(new Set(['other']));
  });
  it('keeps full stream, genre, and timestamp details available on demand', () => {
    render(<StationTable {...tableProps} stations={[{ ...station, tags: 'jazz, soul', urlResolved: 'https://stream.example/final', tagsCheckedAt: '2026-09-10T10:00:00Z' }]} />);
    expect(screen.queryByText(station.url)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Details for Example Radio' })[0]);
    expect(screen.getAllByText(station.url)).toHaveLength(2);
    expect(screen.getAllByText('jazz, soul')).toHaveLength(2);
    expect(screen.getAllByText(/Source-local check:/)).toHaveLength(2);
  });
});

describe('scannable, scoped filters and page navigation', () => {
  const filterProps = { search: '', country: '', language: '', genre: '', healthStatus: 'all' as const, onSearchChange: vi.fn(), onCountryChange: vi.fn(), onLanguageChange: vi.fn(), onGenreChange: vi.fn(), onHealthStatusChange: vi.fn(), onCodecChange: vi.fn() };
  it('preserves the existing runtime translation keys in the searchable layout', async () => {
    mocks.translations = { filter_search_placeholder: 'Sender suchen...', filter_all_countries: 'Alle Länder', filter_all_languages: 'Alle Sprachen', filter_all_genres: 'Alle Genres' };
    wrapper(<Filters {...filterProps} />);
    expect(screen.getByPlaceholderText('Sender suchen...')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Alle Länder')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Advanced filters' }));
    expect(screen.getByPlaceholderText('Alle Sprachen')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Alle Genres')).toBeInTheDocument();
    const source = await readFile('src/components/stations/filters.tsx', 'utf8');
    for (const key of ['filter_search_placeholder', 'filter_all_countries', 'filter_all_languages', 'filter_all_genres', 'filter_loading_countries', 'filter_loading_languages', 'filter_loading_genres', 'filter_error_loading_countries', 'filter_error_loading_languages', 'filter_error_loading_genres']) {
      expect(source).toContain(`t('${key}',`);
    }
  });
  it('shows health at the top and keeps advanced filters closed without losing any genres', async () => {
    wrapper(<Filters {...filterProps} />);
    expect(screen.getByRole('combobox', { name: 'Broadcast health' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Genres')).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.options).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'Advanced filters' }));
    const genres = screen.getByLabelText('Genres');
    expect(document.getElementById(genres.getAttribute('list')!)?.querySelectorAll('option')).toHaveLength(70);
    fireEvent.change(genres, { target: { value: 'Genre 69' } });
    expect(filterProps.onGenreChange).toHaveBeenCalledWith('Genre 69');
  });
  it('does not show ineffective health/country filters in the deleted view', () => {
    wrapper(<Filters {...filterProps} mode="blacklist" />);
    expect(screen.queryByLabelText('Broadcast health')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Countries')).not.toBeInTheDocument();
    expect(mocks.options).not.toHaveBeenCalled();
  });
  it('exposes active advanced filter counts and a one-click reset', () => {
    const reset = vi.fn(); wrapper(<Filters {...filterProps} genre="Jazz" healthStatus="source-offline" onReset={reset} />);
    expect(screen.getByRole('button', { name: 'Advanced filters (1 active)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters (2)' })); expect(reset).toHaveBeenCalledOnce();
    expect(screen.getByText(/A source warning is not proof/)).toBeInTheDocument();
  });
  it.each([[1, 20, [1, 2, 3, 4, 5]], [12, 20, [10, 11, 12, 13, 14]], [20, 20, [16, 17, 18, 19, 20]], [1, 0, []]])('keeps page %s in its pagination window', (page, total, expected) => {
    expect(adminStationPageWindow(page as number, total as number)).toEqual(expected);
  });
  it('uses real keyboard-accessible buttons, disables edges and never reports 1–0 for an empty result', () => {
    const change = vi.fn(); const { rerender } = render(<AdminStationPagination page={12} limit={50} total={1000} onPageChange={change} onLimitChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Page 12' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Next' })); expect(change).toHaveBeenCalledWith(13);
    rerender(<AdminStationPagination page={20} limit={50} total={1000} onPageChange={change} onLimitChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    rerender(<AdminStationPagination page={1} limit={50} total={0} onPageChange={change} onLimitChange={vi.fn()} />);
    expect(screen.getByText('0 results')).toBeInTheDocument(); expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});

describe('station management integration', () => {
  it.each([true, false, 'stalled-refresh'])('reviews the alternate duplicate screen before applying (result: %s)', async result => {
    const success = result !== false;
    mocks.stallInvalidation = result === 'stalled-refresh';
    const ids = ['1'.padStart(24, '0'), '2'.padStart(24, '0')];
    const records = ids.map((_id, index) => ({ ...station, _id, name: `Review ${index}`, votes: index }));
    mocks.request.mockResolvedValue({ json: async () => ({ duplicates: [{ _id: { name: 'Review candidate', country: 'Austria' }, count: 2, stations: records }] }) });
    mocks.fetch.mockImplementation(async (url, options) => {
      const body = JSON.parse(options.body);
      const data = url.endsWith('/merge-preview') ? { success: true, preview: {
        ...body, primaryStation: records[1], duplicateStations: [records[0]], fingerprint: 'b'.repeat(64),
        identity: { eligible: false, reason: 'Different names' }, requiresIdentityConfirmation: true, changes: {}, warnings: [],
      } } : success ? { success: true, deletedCount: 1, cacheInvalidated: false } : { error: 'Selected records changed' };
      return { ok: url.endsWith('/merge-preview') || success, status: success ? 200 : 409, json: async () => data };
    });
    wrapper(<Stations />);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicates' }));
    fireEvent.click(await screen.findByText('"Review candidate" - Austria'));
    fireEvent.click(screen.getByRole('checkbox', { name: `Select duplicate Review 1 (${ids[1]})` }));
    fireEvent.click(screen.getByRole('checkbox', { name: `Select duplicate Review 0 (${ids[0]})` }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge 2 stations' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mocks.fetch.mock.calls[0][1].body)).toEqual({ primaryStationId: ids[1], duplicateStationIds: [ids[0]] });
    const confirm = within(dialog).getByRole('button', { name: 'Confirm manual merge' });
    expect(confirm).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2));
    expect(JSON.parse(mocks.fetch.mock.calls[1][1].body)).toEqual({ primaryStationId: ids[1], duplicateStationIds: [ids[0]],
      mergeData: {}, expectedFingerprint: 'b'.repeat(64), confirm: true, confirmIdentityOverride: true });
    if (success) {
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Stations Merged', description: '1 duplicate record(s) merged. Some cached responses may remain briefly.' }));
      expect(screen.queryByRole('button', { name: 'Processing...' })).not.toBeInTheDocument();
    } else {
      await within(dialog).findByText(/do not retry this review/);
      expect(confirm).toBeDisabled(); fireEvent.click(confirm);
      expect(mocks.fetch).toHaveBeenCalledTimes(2);
    }
  });
  it('does not call a completed repair fully successful when sitemap publishing failed', async () => {
    localStorage.setItem('bulkAiJobId', 'bulk-desc-repair');
    mocks.request.mockResolvedValue({ json: async () => ({ jobId: 'bulk-desc-repair', status: 'completed', total: 1, processed: 1, successful: 1, failed: 0, skipped: 0, publishStatus: 'failed', error: 'Descriptions saved; sitemap refresh needs retry from SEO maintenance.' }) });
    wrapper(<Stations />);
    expect(await screen.findByText('Descriptions processed; sitemap refresh needs attention.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('sitemap refresh needs retry');
    expect(screen.queryByText('AI generation completed successfully!')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
  });
  it('cancels the previous list request when the filter changes', async () => {
    mocks.stations.mockImplementation(() => new Promise(() => {}));
    wrapper(<Stations />);
    await waitFor(() => expect(mocks.stations).toHaveBeenCalledTimes(1));
    const previousSignal = mocks.stations.mock.calls[0][1] as AbortSignal;
    expect(previousSignal.aborted).toBe(false);
    fireEvent.change(screen.getByLabelText('Countries'), { target: { value: 'Austria' } });
    await waitFor(() => expect(mocks.stations).toHaveBeenCalledTimes(2));
    expect(previousSignal.aborted).toBe(true);
    expect(mocks.stations.mock.lastCall?.[0].country).toBe('Austria');
  });
  it('collapses maintenance tools, keeps primary actions available and resets page on view changes', async () => {
    wrapper(<Stations />);
    await screen.findAllByText('Example Radio');
    expect(screen.getByTestId('station-maintenance-tools')).not.toHaveAttribute('open');
    expect(screen.getByRole('button', { name: 'Add station' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(mocks.stations.mock.lastCall?.[0].page).toBe(2));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicates' }));
    await screen.findByText(/No Duplicate Stations|No Duplicates Found|No duplicates/i);
    expect(screen.queryByRole('navigation', { name: 'Station pages' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Catalogue' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page'));
  });
  it('uses one shared play/pause path for a station, including a flagged one', async () => {
    wrapper(<Stations />); await screen.findAllByText('Example Radio');
    fireEvent.click(screen.getAllByRole('button', { name: 'Play Example Radio' })[0]);
    expect(mocks.play).toHaveBeenCalledOnce(); expect(mocks.play).toHaveBeenCalledWith(station, [station]);
  });
  it('shows failed deleted-station requests as errors instead of an empty success', async () => {
    mocks.request.mockRejectedValue(new Error('403: Admin session required'));
    wrapper(<Stations />); await screen.findAllByText('Example Radio');
    fireEvent.click(screen.getByRole('button', { name: 'Deleted' }));
    expect(await screen.findByText('Failed to load stations')).toBeInTheDocument();
    expect(screen.queryByText('No Deleted Stations')).not.toBeInTheDocument();
  });
  it('opens a functional single-station generation preflight without starting a paid job', async () => {
    wrapper(<Stations />); await screen.findAllByText('Example Radio');
    fireEvent.keyDown(screen.getAllByRole('button', { name: 'More actions for Example Radio' })[0], { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Generate AI description' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/No generation has started/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Review and start generation' })).toBeEnabled();
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it('explains expired saved jobs and stops offering a broken status retry or a new generation', async () => {
    localStorage.setItem('bulkAiJobId', 'fix-en-expired'); mocks.request.mockRejectedValue(new Error('404: Job not found'));
    wrapper(<Stations />);
    expect(await screen.findByText(/This saved AI job no longer exists on the server/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review and start generation' })).not.toBeInTheDocument();
    expect(localStorage.getItem('bulkAiJobId')).toBeNull();
    expect(localStorage.getItem('admin:station-description-job:v2:test-admin')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close expired job' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('retains existing mutation paths and does not silently strip functional actions', async () => {
    const page = await readFile('src/pages/stations.tsx', 'utf8');
    const table = await readFile('src/components/stations/station-table.tsx', 'utf8');
    for (const callback of ['onGenerateAi', 'onTranslate', 'onRecheckTags', 'onEdit', 'onDelete', 'onPlay']) expect(table).toContain(callback);
    expect(table).not.toContain('new Audio'); expect(table).toContain('StationLogo');
    expect(page).toContain('No generation has started.'); expect(page).toContain('Review and start generation');
    expect(page).toContain('skipExisting: true'); expect(page).not.toContain('staleTime: 86400000');
  });
});

describe('English About review', () => {
  const pilot = {
    ...station, slug: 'example',
    aboutDraft: { state: 'draft', sources: ['https://example.com/', 'javascript:alert(1)'],
      checkedOn: '2026-12-30', full: 'New article', meta: 'New summary', baseline: station.descriptions.en },
  };
  it('compares in the existing list and saves only EN after confirmation', async () => {
    mocks.request.mockResolvedValueOnce({ json: async () => ({ success: true }) });
    wrapper(<StationTable {...tableProps} stations={[pilot]} />);
    fireEvent.click(screen.getAllByRole('button', { name: /English · Draft ready/ })[0]);
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getAllByText('Article').some(node => !node.closest('details'))).toBe(true);
    expect(dialog.getAllByRole('link')).toHaveLength(1);
    expect(dialog.getByLabelText('About the station')).toHaveValue('New article');
    fireEvent.change(dialog.getByLabelText('SEO description'), { target: { value: 'Edited summary' } });
    fireEvent.click(dialog.getByText('Save English'));
    expect(mocks.request).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByText('Confirm save'));
    await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(1));
    expect(mocks.request).toHaveBeenCalledWith('PATCH', '/api/admin/stations/one/descriptions', { body: {
      slug: 'example', changes: [
        { locale: 'en', field: 'full', value: 'New article', expectedLocaleObject: { full: 'Article' }, expectedCurrentValue: 'Article' },
        { locale: 'en', field: 'meta', value: 'Edited summary', expectedLocaleObject: { full: 'Article' }, expectedCurrentValue: null },
      ],
    } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('shows the computed public summary and flags incompatible replacement copy', () => {
    const row = { ...pilot, descriptions: { en: { full: 'A programme about books.', meta: 'Example | MP3 128k' } } };
    wrapper(<StationTable {...tableProps} stations={[row]} />);
    fireEvent.click(screen.getAllByRole('button', { name: /English · Draft ready/ })[0]);
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(/contains a technical stream label/)).toBeVisible();
    expect(dialog.getByText('Stored catalogue text')).toBeVisible();
    fireEvent.change(dialog.getByLabelText('SEO description'), { target: { value: 'Example | MP3 256k' } });
    expect(dialog.getByText('Save English')).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('SEO description'), { target: { value: 'Weekly music news. '.repeat(11) } });
    expect(dialog.getByText('Save English')).toBeEnabled();
  });
  it('never pre-fills a stale draft when the station has changed', () => {
    wrapper(<StationTable {...tableProps} stations={[{ ...pilot, aboutDraft: { ...pilot.aboutDraft, state: 'changed' } }]} />);
    fireEvent.click(screen.getAllByRole('button', { name: /English · Changed/ })[0]);
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText('About the station')).toHaveValue('Article');
    expect(dialog.getByText('Save English')).toBeDisabled();
    expect(mocks.request).not.toHaveBeenCalled();
  });
});
