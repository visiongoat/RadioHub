import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminMemberDetails } from '../src/pages/admin/admin-member-details';
import { MemberCountry, getSubscriptionBadge } from '../src/pages/admin/admin-member-ui';

const member = {
  _id: 'demo', username: 'test', email: 'member@example.invalid', fullName: 'Test Member',
  role: 'user', isActive: true, profileCountryCode: 'TR', deviceCountryCode: 'AT',
  seconds: 123, topStations: [], stations: 1, favorites: 1, followers: 0,
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function mount(overrides = {}) {
  const request = vi.fn(async (url: string) => Response.json(url.endsWith('/details')
    ? { ...member, ...overrides } : { items: [{ name: 'Test FM' }], hasMore: false }));
  vi.stubGlobal('fetch', request);
  render(<QueryClientProvider client={new QueryClient()}>
    <AdminMemberDetails id="demo" onBack={() => {}} />
  </QueryClientProvider>);
  return request;
}

it('prefers the profile flag, labels device fallback and separates active plan badges', () => {
  render(<>
    <MemberCountry user={member} />
    <MemberCountry user={{ ...member, profileCountryCode: null }} />
    {getSubscriptionBadge({ plan: 'remove_ads', platform: 'admin', isActive: true, expiresAt: '2099-01-01' })}
    {getSubscriptionBadge({ plan: 'premium_lifetime', platform: 'admin', isActive: true })}
  </>);
  expect(screen.getByText('TR')).toHaveAttribute('title', expect.stringContaining('Profile'));
  expect(screen.getByText('AT')).toHaveAttribute('title', expect.stringContaining('Mobile device'));
  expect(screen.getByText('No Ads')).toBeVisible();
  expect(screen.getByText('Premium')).toHaveAttribute('title','Premium · Lifetime');
});

it('loads only the selected activity and never writes when a ban is cancelled', async () => {
  const request = mount();
  await screen.findByText('2m 3s');
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Ban' }));
  fireEvent.click(screen.getByText('Cancel'));
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Favorites' }), { button: 0 });
  expect(await screen.findByText('Test FM')).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith('/api/admin/users/demo/details/favorites?page=1', expect.objectContaining({ method: 'GET' }));
});

it('requires explicit product selection and sends no client expiry or billing data', async () => {
  const request = mount();
  fireEvent.click(await screen.findByText('Assign product'));
  const confirm = screen.getByText('Confirm assignment');
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByLabelText('No Ads · Yearly'));
  fireEvent.click(confirm);
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/admin/users/demo/product',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ plan: 'remove_ads' }) })));
});

it('protects existing access from accidental replacement', async () => {
  mount({ subscription: { plan: 'premium_lifetime', isActive: true } });
  fireEvent.click(await screen.findByText('Assign product'));
  expect(screen.getByText(/Check the existing plan/)).toBeVisible();
  expect(screen.queryByText('Confirm assignment')).toBeNull();
});
