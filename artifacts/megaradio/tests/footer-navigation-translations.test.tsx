import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { blogPath } from '@workspace/seo-shared/blog-manifest';
const state = vi.hoisted(() => ({ language: 'de', values: {} as Record<string, string>, changeLanguage: vi.fn() }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string, fallback: string) => state.values[key] ?? fallback, localeTranslations: state.values, isLoading: false }) }));
vi.mock('@/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => ({ currentStation: null }) }));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({ getLocalizedUrl: (path: string) => `/${state.language}${path}`, currentLanguage: state.language, changeLanguage: state.changeLanguage }) }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [] }) }));
vi.mock('@/components/ads/DeferredAdSenseUnit', () => ({ default: () => null }));
vi.mock('wouter', () => ({ Link: ({ children, to, href, ...props }: any) => <a {...props} href={to || href}>{children}</a>, useLocation: () => ['/de', vi.fn()], useSearch: () => '' }));
import Footer from '../src/components/layout/footer';
beforeEach(() => { state.language = 'de'; state.values = { nav_for_you: 'Für Sie', users: 'Nutzer' }; state.changeLanguage.mockClear(); });

it('omits retired navigation and keeps a localized broadcaster action', () => {
  state.values = { nav_for_you: 'Für Sie', footer_faq: 'Unsere Antworten', nav_add_your_station: 'Deinen Sender hinzufügen' };
  render(<Footer />);
  expect(screen.getByRole('button', { name: 'Deinen Sender hinzufügen' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Für Sie' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Unsere Antworten' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Request a Station' })).not.toBeInTheDocument();
});

it('brand link opens the localized home with one language-neutral accessible name', () => {
  render(<Footer />);
  const brand = screen.getByRole('link', { name: 'MegaRadio', exact: true });
  expect(brand).toHaveAttribute('href', '/de/');
  expect(brand.querySelector('img')).toHaveAttribute('alt', '');
  expect(brand.querySelector('img')).toHaveAttribute('title', 'MegaRadio');
});

it('links the localized About label to Applications and keeps Blog in the main navigation', () => {
  state.language = 'tr';
  state.values = { footer_about_us: 'Hakkımızda', footer_applications: 'Uygulamalar' };
  render(<Footer />);

  const links = within(screen.getByRole('navigation', { name: 'Company' }));
  expect(links.getByRole('link', { name: 'Hakkımızda' })).toHaveAttribute('href', '/tr/applications');
  expect(links.getByRole('link', { name: 'Blog' })).toHaveAttribute('href', blogPath('tr'));
  expect(screen.getAllByRole('link', { name: 'Blog', exact: true })).toHaveLength(1);
  expect(links.queryByRole('link', { name: 'Uygulamalar' })).not.toBeInTheDocument();
});

it('offers exactly the 14 supported public locales, not legacy redirect-only choices', () => {
  render(<Footer />);
  fireEvent.click(screen.getByTestId('footer-language-selector'));
  const codes=screen.getAllByTestId(/^language-option-/).map(el=>el.getAttribute('data-testid')!.replace('language-option-','')).sort();
  expect(codes).toEqual(['en','es','fr','de','pt','it','ru','ar','zh','tr','ja','ko','hi','he'].sort());
  expect(screen.queryByTestId('language-option-nl')).toBeNull();
});

it('preserves supported language switching and closes the picker', () => {
  render(<Footer />);
  fireEvent.click(screen.getByTestId('footer-language-selector'));
  fireEvent.click(screen.getByTestId('language-option-tr'));
  expect(state.changeLanguage).toHaveBeenCalledTimes(1);
  expect(state.changeLanguage).toHaveBeenCalledWith('tr');
  expect(screen.queryByTestId('language-option-tr')).toBeNull();
});

it('searches supported languages by native name and code without reintroducing legacy ones', () => {
  render(<Footer />);
  fireEvent.click(screen.getByTestId('footer-language-selector'));
  const search=screen.getByTestId('language-search-input');
  fireEvent.change(search,{target:{value:'Español'}});
  expect(screen.getAllByTestId(/^language-option-/)).toHaveLength(1);
  expect(screen.getByTestId('language-option-es')).toBeVisible();
  fireEvent.change(search,{target:{value:'nl'}});
  expect(screen.queryAllByTestId(/^language-option-/)).toHaveLength(0);
});
