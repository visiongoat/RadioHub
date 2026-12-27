import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import ProfileLayout from '../src/components/layout/ProfileLayout';

const route = vi.hoisted(() => ({ path: '/profile/messages' }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { _id: 'user' } }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: 'tr' }) }));
vi.mock('@/hooks/useUnreadMessageCount', () => ({ useUnreadMessageCount: () => 4 }));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({
  englishPath: route.path, getLocalizedUrl: (path: string) => '/tr' + path,
}) }));
afterEach(cleanup);

it('places the toggle before Favorites only in Messages and keeps the selected chat mounted', () => {
  const client = new QueryClient();
  vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  const tree = <QueryClientProvider client={client}><ProfileLayout><input aria-label="draft" /></ProfileLayout></QueryClientProvider>;
  const page = render(tree);
  const nav = screen.getByRole('navigation');
  const menu = within(nav);
  const toggle = menu.getByRole('button', { name: 'Sol menüyü genişlet' });
  expect(toggle).toHaveAttribute('aria-controls', nav.id);
  expect(toggle.nextElementSibling).toBe(menu.getByRole('link', { name: 'Favorilerin' }));
  expect(nav).toHaveClass('lg:w-[72px]');
  const draft = screen.getByRole('textbox');
  fireEvent.change(draft, { target: { value: 'Merhaba' } });
  fireEvent.click(toggle);
  expect(nav).toHaveClass('lg:w-[250px]');
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(menu.getByRole('button', { name: 'Sol menüyü daralt' }));
  expect(screen.getByRole('textbox')).toHaveValue('Merhaba');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  route.path = '/profile/favorites';
  page.rerender(React.cloneElement(tree, {}, <ProfileLayout><div /></ProfileLayout>));
  expect(menu.queryByRole('button', { name: /Sol menüyü/ })).toBeNull();
  expect(nav).toHaveClass('lg:w-[250px]');
});
