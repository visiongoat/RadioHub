import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminMemberDetails } from '../src/pages/admin/admin-member-details';
import { MemberAvatar, MemberCountry, signInLabel, getSubscriptionBadge } from '../src/pages/admin/admin-member-ui';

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

it('distinguishes OS region, login network and historical hints from residence', () => {
  render(<>
    <MemberCountry user={{ ...member, profileCountryCode: null, loginCountryCode: 'NL', loginCountrySource: 'device' }} />
    <MemberCountry user={{ ...member, loginCountryCode: 'DE', loginCountrySource: 'network' }} full />
    <MemberCountry user={{ _id: 'older', loginCountryCode: 'BE', loginCountrySource: 'history' }} />
    <MemberCountry user={{ _id: 'missing' }} />
  </>);
  expect(screen.getByText('NL')).toHaveAttribute('title', 'Netherlands · Device region');
  expect(screen.getByText('Germany')).toHaveTextContent('Germany · Login network');
  expect(screen.getByText('BE')).toHaveAttribute('title', 'Belgium · Past login network');
  expect(screen.getByLabelText('Country unknown')).toHaveTextContent('—');
});

it('prefers the profile flag, labels device fallback and separates active plan badges', () => {
  render(<>
    <MemberCountry user={member} />
    <MemberCountry user={{ ...member, profileCountryCode: null }} />
    {getSubscriptionBadge({ plan: 'remove_ads', platform: 'admin', isActive: true, expiresAt: '2099-01-01' })}
    {getSubscriptionBadge({ plan: 'premium_lifetime', platform: 'admin', isActive: true })}
  </>);
  expect(screen.getByText('TR')).toHaveAttribute('title', expect.stringContaining('Profile'));
  expect(screen.getByText('AT')).toHaveAttribute('title', expect.stringContaining('Device region'));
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

it('pairs the sign-in channel and method without guessing from a provider or mixed history', () => {
  expect(signInLabel({ devices: ['iphone'], authProvider: 'Apple' })).toBe('mobile - apple');
  expect(signInLabel({ devices: ['web'], authProvider: 'email' })).toBe('web - mail');
  expect(signInLabel({ devices: ['iphone', 'web'], signInChannel: 'web', authProvider: 'apple' })).toBe('web - apple');
  expect(signInLabel({ devices: ['iphone', 'web'], authProvider: 'apple' })).toBe('apple');
  expect(signInLabel({ devices: ['android', 'ipad'], authProvider: 'google' })).toBe('mobile - google');
});

it('distinguishes online, recent and inactive accounts without showing a stale dot', () => {
  const { rerender } = render(<MemberAvatar user={member} />);
  expect(screen.queryByTitle('Online now')).toBeNull();
  rerender(<MemberAvatar user={member} presence="online" />);
  expect(screen.getByLabelText('Online now')).toBeVisible();
  rerender(<MemberAvatar user={member} presence="active" />);
  expect(screen.getByLabelText('Active in the last 90 seconds')).toBeVisible();
  rerender(<MemberAvatar user={{ ...member, banned: true }} presence="online" />);
  expect(screen.queryByTitle('Online now')).toBeNull();
});

it('keeps the registration estimate separate from the most recent network and the device', () => {
  render(<>
    <MemberCountry user={{ ...member, registrationCountryCode: 'DE', networkCountryCode: 'BE' }} />
    <MemberCountry user={{ ...member, networkCountryCode: 'BE' }} />
  </>);
  expect(screen.getByText('DE')).toHaveAttribute('title', 'Germany · Registration network estimate');
  expect(screen.getByText('BE')).toHaveAttribute('title', 'Belgium · Last observed network estimate');
});
