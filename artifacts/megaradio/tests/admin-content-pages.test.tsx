import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';

const mocks = vi.hoisted(() => ({ apiRequest: vi.fn(), toast: vi.fn(), client: null as any }));
vi.mock('@/lib/queryClient', () => ({ apiFetch: (url: string, init?: RequestInit) => fetch(url, init), apiRequest: (...args: any[]) => mocks.apiRequest(...args), queryClient: {
  invalidateQueries: (...args: any[]) => mocks.client.invalidateQueries(...args),
  setQueryData: (...args: any[]) => mocks.client.setQueryData(...args),
}, resolveApiUrl: (path: string) => path, API_BASE: '' }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }), toast: (...args: any[]) => mocks.toast(...args) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { _id: 'test-admin', role: 'admin' }, isAuthenticated: true, isLoading: false }) }));
vi.mock('@/hooks/useAdminViewPrefs', async () => {
  const React = await import('react');
  return { useAdminViewPrefs: (_key: string, defaults: any) => {
    const [prefs, setPrefs] = React.useState(defaults);
    return { prefs, setPrefs, clearLocal: () => {}, reset: () => setPrefs(defaults), loaded: true };
  } };
});
// Native select test adapter exercises page state without Radix layout/pointer simulation.
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children, ...props }: any) => <select value={value} onChange={event => onValueChange(event.target.value)} data-testid={props['data-testid']}>{children}</select>,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
  SelectTrigger: () => null, SelectValue: () => null,
}));

import AdminTranslations from '../src/pages/admin/translations';
import AdminTranslationLanguages from '../src/pages/admin/translation-languages';
import AdminGenres from '../src/pages/admin/admin-genres';

let data: Record<string, any>;
let qc: QueryClient;
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
function show(component: React.ReactElement) {
  return render(<QueryClientProvider client={qc}><TooltipProvider>{component}</TooltipProvider></QueryClientProvider>);
}
function selectWith(value: string) {
  return screen.getAllByRole('combobox').find(el => [...(el as HTMLSelectElement).options].some(option => option.value === value))!;
}
beforeEach(() => {
  mocks.apiRequest.mockReset(); mocks.toast.mockClear();
  mocks.apiRequest.mockResolvedValue(json({}));
  sessionStorage.clear(); localStorage.clear(); window.history.replaceState({}, '', '/admin/translations');
  data = {
    '/api/admin/auth/me': { authenticated: true, user: { _id: 'test-admin' } },
    '/api/admin/translation-metadata': { languagesVersion: 0 },
    '/api/admin/ui-language-archives': { checksum: 'a'.repeat(64), languages: [], translations: 0, archives: [] },
    '/api/admin/translation-keys': [{ _id: 'key-a', key: 'hello_key', defaultValue: 'Hello', category: 'general' }],
    '/api/admin/translation-languages': [{ _id: 'de', code: 'de', name: 'German', isEnabled: true, completionPercentage: 100 }, { _id: 'tr', code: 'tr', name: 'Turkish', isEnabled: true, completionPercentage: 0 }],
    '/api/admin/all-translations': [{ _id: 'translation-a', keyId: 'key-a', language: 'de', value: 'Hallo', isCompleted: true }],
    '/api/admin/available-countries': [{ code: 'AT', name: 'Austria' }],
    '/api/admin/available-languages': [{ code: 'de', name: 'German' }, { code: 'tr', name: 'Turkish' }],
  };
  vi.stubGlobal('fetch', vi.fn(async (input: any) => {
    const url = new URL(String(input), 'https://test.invalid');
    let value = data[String(input)] ?? data[url.pathname];
    if (value instanceof Error) return new Response(value.message, { status: 503 });
    if (value === undefined) throw new Error(`Unexpected test fetch ${input}`);
    if (url.pathname === '/api/admin/all-translations') {
      if (url.searchParams.get('view') === 'summary') {
        const enabled = new Set(data['/api/admin/translation-languages'].filter((row: any) => row.isEnabled && row.code !== 'en').map((row: any) => row.code));
        const counts = new Map<string, number>();
        value.forEach((row: any) => { if (enabled.has(row.language) && row.isCompleted && row.value.trim()) counts.set(row.keyId, (counts.get(row.keyId) ?? 0) + 1); });
        value = [...counts].map(([keyId, completedCount]) => ({ keyId, completedCount }));
      } else {
        if (url.searchParams.has('language')) value = value.filter((row: any) => row.language === url.searchParams.get('language'));
        if (url.searchParams.has('keyId')) value = value.filter((row: any) => row.keyId === url.searchParams.get('keyId'));
      }
    }
    return json(value);
  }));
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: 0, queryFn: async ({ queryKey }) => {
    const value = data[String(queryKey[0])];
    if (value instanceof Error) throw value;
    if (value === undefined) throw new Error(`Unexpected query ${queryKey[0]}`);
    return value;
  } }, mutations: { retry: false } } });
  mocks.client = qc;
});
afterEach(() => { qc.clear(); vi.unstubAllGlobals(); });

describe('content administration regressions', () => {
  it('loads existing translations in the key dialog and saves through the supported bulk endpoint', async () => {
    show(<AdminTranslations />);
    fireEvent.click(await screen.findByRole('button', { name: 'Translate hello_key' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Hallo')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'de' } });
    expect(within(dialog).getByLabelText('Translation')).toHaveValue('Hallo');
    fireEvent.change(within(dialog).getByLabelText('Translation'), { target: { value: 'Guten Tag' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Translation' }));
    await waitFor(() => expect(mocks.apiRequest).toHaveBeenCalledWith('POST', '/api/admin/translations/bulk-upsert', {
      body: { translations: [{ keyId: 'key-a', language: 'de', value: 'Guten Tag', isCompleted: true }] },
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/api/admin/translations/key-a'))).toBe(false);
  });

  it('keeps a failed per-key translation draft available for retry and starts other keys with a clean form', async () => {
    data['/api/admin/translation-keys'].push({ _id: 'key-b', key: 'goodbye_key', defaultValue: 'Goodbye', category: 'general' });
    mocks.apiRequest.mockRejectedValue(new Error('Translation save unavailable'));
    show(<AdminTranslations />);
    fireEvent.click(await screen.findByRole('button', { name: 'Translate hello_key' }));
    let dialog = screen.getByRole('dialog');
    await within(dialog).findByText('Hallo');
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'de' } });
    fireEvent.change(within(dialog).getByLabelText('Translation'), { target: { value: 'Keep this draft' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Translation' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })));
    expect(within(dialog).getByLabelText('Translation')).toHaveValue('Keep this draft');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Translate goodbye_key' }));
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Translation')).toHaveValue('');
    expect(within(dialog).getByRole('button', { name: 'Save Translation' })).toBeDisabled();
  });

  it('loads only completion counts initially and retrieves text for the selected language or key on demand', async () => {
    show(<AdminTranslations />);
    await screen.findByText('50%');
    const translationReads = () => vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter(url => url.startsWith('/api/admin/all-translations'));
    expect(translationReads()).toEqual(['/api/admin/all-translations?view=summary']);
    fireEvent.change(selectWith('de'), { target: { value: 'de' } });
    await screen.findByText('Hallo');
    expect(translationReads()).toContain('/api/admin/all-translations?language=de');
    fireEvent.click(screen.getByRole('button', { name: 'Translate hello_key' }));
    await within(screen.getByRole('dialog')).findByText('Hallo');
    expect(translationReads()).toContain('/api/admin/all-translations?keyId=key-a');
    expect(translationReads()).not.toContain('/api/admin/all-translations');
  });

  it('a failed language read cannot be mistaken for an empty editable translation', async () => {
    data['/api/admin/all-translations?language=de'] = new Error('Language unavailable');
    show(<AdminTranslations />);
    await screen.findByText('50%');
    fireEvent.change(selectWith('de'), { target: { value: 'de' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Translation data could not load');
    expect(screen.queryByText('Click to add translation')).not.toBeInTheDocument();
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    delete data['/api/admin/all-translations?language=de'];
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading translations' }));
    expect(await screen.findByText('Hallo')).toBeInTheDocument();
  });

  it('counts failed HTTP responses from bulk translation instead of reporting zero failures', async () => {
    data['/api/admin/translation-languages/de/translate'] = new Error('Unavailable');
    data['/api/admin/translation-languages/tr/translate'] = new Error('Unavailable');
    show(<AdminTranslations />);
    await screen.findByText('hello_key');
    fireEvent.click(screen.getByRole('button', { name: 'Translate All Languages' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Translated 0 keys, fixed 0, failed 2 across 2 languages' })));
  });

  it('fills only the selected incomplete language and always preserves existing translations', async () => {
    data['/api/admin/translation-languages'][0].completionPercentage = 50;
    data['/api/admin/translation-languages/tr/translate'] = { stats: { translated: 1, failed: 0 } };
    show(<AdminTranslations />);
    await screen.findByText('hello_key');
    fireEvent.change(selectWith('tr'), { target: { value: 'tr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Translate Missing in Selected Language' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
      description: 'Added 1 new translations across 1 languages (0 failed). Existing translations were not modified.',
    })));
    const writes = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe('/api/admin/translation-languages/tr/translate?missingOnly=true');
  });

  it('does not translate other languages when English or a complete language is selected', async () => {
    data['/api/admin/translation-languages'].push({ _id: 'en', code: 'en', name: 'English', isEnabled: true, completionPercentage: 58 });
    show(<AdminTranslations />);
    await screen.findByText('hello_key');
    for (const language of ['en', 'de']) {
      fireEvent.change(selectWith(language), { target: { value: language } });
      fireEvent.click(screen.getByRole('button', { name: 'Translate Missing in Selected Language' }));
      expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No Missing Translations' }));
    }
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('requires confirmation before deleting a language and its translations', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    show(<AdminTranslationLanguages />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete German' }));
    expect(confirm).toHaveBeenCalledWith('Delete German and its translations? This cannot be undone.');
    expect(mocks.apiRequest).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete German' }));
    await waitFor(() => expect(mocks.apiRequest).toHaveBeenCalledWith('DELETE', '/api/admin/translation-languages/de'));
    confirm.mockRestore();
  });

  it('calculates key completion across all translations and saves the original draft language even after switching to all', async () => {
    show(<AdminTranslations />);
    await screen.findByText('hello_key');
    await screen.findByText('50%');
    fireEvent.change(selectWith('de'), { target: { value: 'de' } });
    fireEvent.click(await screen.findByText('Hallo'));
    fireEvent.change(screen.getByPlaceholderText('Enter translation...'), { target: { value: 'Guten Tag' } });
    fireEvent.change(selectWith('tr'), { target: { value: 'tr' } });
    fireEvent.click(await screen.findByText('Click to add translation'));
    fireEvent.change(screen.getByPlaceholderText('Enter translation...'), { target: { value: 'Merhaba' } });
    fireEvent.change(selectWith('de'), { target: { value: 'all' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save All Changes' }));
    await waitFor(() => expect(mocks.apiRequest).toHaveBeenCalledWith('POST', '/api/admin/translations/bulk-upsert', { body: { translations: [
      { keyId: 'key-a', language: 'de', value: 'Guten Tag', isCompleted: true },
      { keyId: 'key-a', language: 'tr', value: 'Merhaba', isCompleted: true },
    ] } }));
  });

  it('parses language sync response statistics instead of treating Response as data', async () => {
    mocks.apiRequest.mockResolvedValue(json({ stats: { created: 3, skipped: 11 } }));
    show(<AdminTranslationLanguages />);
    fireEvent.click(screen.getByRole('button', { name: /Sync 14 Languages/i }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Success', description: 'Synced 3 new languages (11 already existed)' })));
  });

  it('does not navigate to page zero for an empty translation search', async () => {
    show(<AdminTranslations />);
    await screen.findByText('hello_key');
    fireEvent.change(screen.getByPlaceholderText('Search keys or values...'), { target: { value: 'nothing-matches' } });
    expect(screen.getByRole('button', { name: 'Next translation page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous translation page' })).toBeDisabled();
  });

  it('counts enabled English source values without requiring generated English rows', async () => {
    data['/api/admin/translation-languages'].push({ _id: 'en', code: 'en', name: 'English', isEnabled: true, completionPercentage: 100 });
    show(<AdminTranslations />);
    await screen.findByText('67%');
  });

  it('uses the actual frontend scan count and omits the retired FAQ action', async () => {
    mocks.apiRequest.mockImplementation(async (_method: string, path: string) => json(path.includes('scan-frontend') ? { added: 7, existing: 10 } : { added: 4, existing: 8 }));
    show(<AdminTranslations />);
    await screen.findByText('hello_key');
    fireEvent.click(screen.getByRole('button', { name: 'Check New Parameters' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Found 7 new translation keys' })));
    expect(screen.queryByRole('button', { name: /Add FAQ Keys/ })).not.toBeInTheDocument();
  });

  it('parses language translation result and prevents requests for disabled/source languages', async () => {
    data['/api/admin/translation-languages'].push({ _id: 'en', code: 'en', name: 'English', isEnabled: true }, { _id: 'fr', code: 'fr', name: 'French', isEnabled: false });
    mocks.apiRequest.mockResolvedValue(json({ stats: { translated: 4, failed: 0 }, message: 'German' }));
    show(<AdminTranslationLanguages />);
    expect(await screen.findByRole('button', { name: 'Translate English' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Translate French' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Translate German' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Translation Complete', description: 'Translated 4 keys for German. Failed: 0' })));
  });

  it('uses the canonical hidden genre flag and sends discoverable filtering to the server', async () => {
    data['/api/admin/genres'] = { data: [{ _id: 'rock', name: 'Audit Rock', slug: 'rock', stationCount: 2, isDiscoverable: false, discoverable: true }], total: 1, totalPages: 1, currentPage: 1 };
    show(<AdminGenres />);
    await screen.findByText('Audit Rock');
    expect(screen.getByText('Regular Only')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: /Show only discoverable/i }));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('discoverable=true'))).toBe(true));
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });


});
