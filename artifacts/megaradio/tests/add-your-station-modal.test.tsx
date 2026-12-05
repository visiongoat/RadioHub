import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AddYourStationModal from '@/components/modals/AddYourStationModal';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({ language: 'en', t: (_key: string, fallback: string) => fallback }),
}));

function setup() {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const trigger = document.createElement('button');
  const onClose = vi.fn();
  render(<QueryClientProvider client={client}>
    <AddYourStationModal isOpen onClose={onClose} returnFocusTo={trigger} />
  </QueryClientProvider>);
  return { user, onClose };
}

function fillRequired() {
  fireEvent.change(screen.getByRole('textbox', { name: 'Station name' }), { target: { value: 'Demo Radio' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'E-mail' }), { target: { value: 'demo@example.invalid' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Stream URL' }), { target: { value: 'https://example.invalid/live' } });
}

afterEach(() => vi.unstubAllGlobals());

describe('Add Your Radio Station', () => {
  it('shows only the applicable validation state and sends the manually entered city', async () => {
    const fetchMock = vi.fn(async (_url: string, options?: RequestInit) => {
      if (options?.method === 'POST') return Response.json({ success: true }, { status: 201 });
      return Response.json({ data: { cities: [{ name: 'Ankara' }] } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { user, onClose } = setup();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please fill in the required fields.');
    expect(screen.getByRole('textbox', { name: 'Station name' })).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();

    fillRequired();
    const country = screen.getByRole('button', { name: 'Country', exact: true });
    await user.click(country);
    expect(country).toHaveAttribute('aria-expanded', 'true');
    expect(country.querySelector('[data-expanded]')).toHaveAttribute('data-expanded', 'true');
    await user.type(screen.getByPlaceholderText('Search countries'), 'turk');
    await user.click(await screen.findByRole('option', { name: /Turkey|Türkiye/ }));
    expect(country).toHaveAttribute('aria-expanded', 'false');
    const city = screen.getByRole('combobox', { name: 'City' });
    await user.click(city);
    expect(await screen.findByRole('option', { name: 'Ankara' })).toBeInTheDocument();
    await user.type(city, 'Sivrihisar');
    expect(city).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('status')).toHaveTextContent('We got your request. Thank you!');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const [url, options] = fetchMock.mock.calls.find(([, request]) => request?.method === 'POST')!;
    expect(url).toBe('/api/station-submissions');
    expect(Object.fromEntries(options!.body as FormData)).toMatchObject({
      name: 'Demo Radio', email: 'demo@example.invalid', country: 'Turkey', state: 'Sivrihisar',
    });
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('uses custom keyboard selection, keeps the form open on Escape, and scopes city suggestions to the chosen country', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const country = new URL(url, 'http://localhost').searchParams.get('country');
      return Response.json({ data: { cities: [{ name: country === 'Germany' ? 'München' : 'Ankara' }] } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { user, onClose } = setup();
    const genre = screen.getByRole('button', { name: 'Genres', exact: true });
    genre.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByPlaceholderText('Search genres')).toHaveFocus();
    await user.type(screen.getByPlaceholderText('Search genres'), 'Jazz');
    await user.keyboard('{Enter}');
    expect(genre).toHaveTextContent('Jazz');
    expect(genre).toHaveAttribute('aria-expanded', 'false');

    const country = screen.getByRole('button', { name: 'Country', exact: true });
    await user.click(country);
    await user.keyboard('{Escape}');
    expect(country).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(country);
    await user.type(screen.getByPlaceholderText('Search countries'), 'Germany');
    await user.click(screen.getByRole('option', { name: 'Germany', exact: true }));
    const city = screen.getByRole('combobox', { name: 'City' });
    await user.type(city, 'mun');
    expect(await screen.findByRole('option', { name: 'München' })).toBeVisible();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(city).toHaveValue('München');
    expect(city).toHaveAttribute('aria-expanded', 'false');
    await user.click(country);
    await user.type(screen.getByPlaceholderText('Search countries'), 'turk');
    await user.click(screen.getByRole('option', { name: /Turkey|Türkiye/ }));
    const updatedCity = screen.getByRole('combobox', { name: 'City' });
    expect(updatedCity).toHaveValue('');
    await user.click(updatedCity);
    expect(await screen.findByRole('option', { name: 'Ankara' })).toBeVisible();
    expect(screen.queryByRole('option', { name: 'München' })).not.toBeInTheDocument();
  });

  it('shows logo errors and keeps a failed draft available for retry', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('<html>Unavailable</html>', { status: 503 }))
      .mockResolvedValueOnce(Response.json({ success: true }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const { user } = setup();
    const upload = screen.getByRole('button', { name: 'Logo' });
    fireEvent.drop(upload, { dataTransfer: { files: [new File(['test'], 'invalid.svg', { type: 'image/svg+xml' })] } });
    await waitFor(() => expect(upload).toHaveAttribute('aria-invalid', 'true'));
    expect(await screen.findByText(/Choose a PNG/)).toBeVisible();

    fillRequired();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Please check the highlighted fields.');

    vi.stubGlobal('URL', Object.assign(class extends URL {}, {
      createObjectURL: vi.fn(() => 'blob:logo'),
      revokeObjectURL: vi.fn(),
    }));
    vi.stubGlobal('Image', class {
      naturalWidth = 250;
      naturalHeight = 250;
      decode = async () => {};
    });
    fireEvent.drop(upload, { dataTransfer: { files: [new File(['test'], 'logo.png', { type: 'image/png' })] } });
    expect(await screen.findByText('logo.png')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
    expect(screen.getByRole('textbox', { name: 'Station name' })).toHaveValue('Demo Radio');
    expect((fetchMock.mock.calls[0][1].body as FormData).get('logo')).toBeInstanceOf(File);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('status')).toHaveTextContent('We got your request. Thank you!');
  });
});
