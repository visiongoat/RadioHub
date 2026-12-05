import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ChangePassword from '../src/pages/change-password';
import { ManageSubscriptionButton } from '../src/components/ManageSubscriptionButton';

const fixture = vi.hoisted(() => ({ request: vi.fn(), passwordState: { hasPassword: true, canSetPassword: false } }));
vi.mock('@/components/auth/ProtectedRoute', () => ({ ProtectedRoute: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { _id: 'settings-test' } }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: 'tr', localeTranslations: {}, t: (_key: string, value: string) => value }) }));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({ getLocalizedUrl: (path: string) => `/tr${path}` }) }));
vi.mock('@/lib/queryClient', () => ({ apiFetch: fixture.request }));

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  fixture.passwordState = { hasPassword: true, canSetPassword: false };
  fixture.request.mockReset().mockImplementation(async (path: string) => {
    if (path === '/api/auth/password') return Response.json(fixture.passwordState);
    if (path === '/api/auth/password/setup') return Response.json({ sent: true });
    if (path === '/api/auth/change-password') return Response.json({ code: 'INVALID_CURRENT_PASSWORD' }, { status: 403 });
    return Response.json({}, { status: 404 });
  });
});
afterEach(() => { cleanup(); client.clear(); });
const mountPassword = () => render(<QueryClientProvider client={client}><ChangePassword /></QueryClientProvider>);

it('checks the current password and the new password before changing credentials', async () => {
  mountPassword();
  fireEvent.change(await screen.findByLabelText('Mevcut şifre'), { target: { value: 'wrong-current' } });
  fireEvent.change(screen.getByLabelText('Yeni şifre'), { target: { value: 'different-new-password' } });
  fireEvent.change(screen.getByLabelText('Yeni şifreyi doğrula'), { target: { value: 'mismatch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Şifreyi değiştir' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Yeni şifreler eşleşmiyor.');
  expect(fixture.request).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('Yeni şifreyi doğrula'), { target: { value: 'different-new-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Şifreyi değiştir' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Mevcut şifreni doğru gir.'));
  expect(fixture.request).toHaveBeenLastCalledWith('/api/auth/change-password', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ currentPassword: 'wrong-current', newPassword: 'different-new-password' }),
  }));
});

it('requests a verified-inbox link for a social-only account and never asks for a current password', async () => {
  fixture.passwordState = { hasPassword: false, canSetPassword: true };
  mountPassword();
  const send = await screen.findByRole('button', { name: 'Şifre bağlantısı gönder' });
  expect(screen.queryByLabelText('Mevcut şifre')).not.toBeInTheDocument();
  fireEvent.click(send);
  expect(await screen.findByRole('status')).toHaveTextContent('e-postanı kontrol et');
  expect(fixture.request).toHaveBeenLastCalledWith('/api/auth/password/setup', expect.objectContaining({ body: '{"language":"tr"}' }));
});

it('waits for verified email before offering password setup', async () => {
  fixture.passwordState = { hasPassword: false, canSetPassword: false };
  mountPassword();
  expect(await screen.findByText(/önce hesap e-postanı doğrula/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Şifre bağlantısı gönder' })).toBeNull();
  expect(fixture.request).toHaveBeenCalledTimes(1);
});

it.each([
  ['amazon', 'https://www.amazon.com/yourmembershipsandsubscriptions'],
  ['ios', 'https://apps.apple.com/account/subscriptions'],
  ['android', 'https://play.google.com/store/account/subscriptions'],
])('links %s subscriptions to the purchasing store instead of the web portal', (platform, href) => {
  render(<ManageSubscriptionButton subscription={{ platform, plan: 'premium_yearly' }} />);
  expect(screen.getByRole('link', { name: 'Aboneliği yönet' })).toHaveAttribute('href', href);
  expect(fixture.request).not.toHaveBeenCalled();
});

it('reports an unlinked web billing account separately from an unavailable portal', async () => {
  render(<ManageSubscriptionButton subscription={{ platform: 'paddle', plan: 'premium_yearly' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Aboneliği yönet' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('bağlı bir web ödeme hesabı bulunamadı');
});
