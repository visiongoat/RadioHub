import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: 'en', t: (key: string, fallback?: string) => key.startsWith('applications_') ? (fallback || key) : key }) }));
vi.mock('@/components/SeoHead', () => ({ SeoHead: () => null }));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: () => ({ data: undefined }),
}));
import { About } from '../src/pages/about';
import { Contact } from '../src/pages/contact';

it('About starts with one localized About heading and has one Watch store link', () => {
  const { container } = render(<About />);
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.getByRole('heading', { level: 1, name: 'About Mega Radio' })).toBeInTheDocument();
  expect(screen.getByText(/chat with other listeners and play Okey/)).toBeInTheDocument();
  expect(container.querySelector('h1,h2,h3')?.tagName).toBe('H1');
  expect(container.querySelector('img[src="/images/about-frame.png"]')).toBeNull();
  expect(screen.getAllByRole('link', { name: 'Apple Watch' })).toHaveLength(1);
  expect(screen.getByTestId('about-tv-platforms').querySelectorAll('[data-store-platform]')).toHaveLength(4);
});
it('Contact keeps the live form interactive with accessible translated labels', () => {
  render(<Contact />);
  expect(screen.getByRole('textbox',{name:'contact_email_placeholder'})).toBeEnabled();
  expect(screen.getByRole('textbox',{name:'contact_message_placeholder'})).toBeEnabled();
  expect(screen.getByRole('button',{name:'contact_send_button'})).toBeEnabled();
  expect(screen.getAllByRole('heading',{level:1})).toHaveLength(1);
});
