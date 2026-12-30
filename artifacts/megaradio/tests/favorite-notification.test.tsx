import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { acquireFavoriteMutation, favoriteNotificationText } from '../src/lib/favorite-notification';
import { toast } from '../src/hooks/use-toast';
import { Toaster } from '../src/components/ui/toaster';

describe('favorite notification text', () => {
  it.each(['en', 'de', 'tr', 'fr', 'es', 'it', 'pt', 'ru', 'ko', 'hi', 'he', 'ar', 'zh', 'ja'])('has complete native fallbacks for %s', language => {
    const text = favoriteNotificationText(language);
    expect(Object.values(text).every(value => value.trim().length > 0)).toBe(true);
    if (language !== 'en') expect(text.added).not.toBe(favoriteNotificationText('en').added);
  });
  it('prefers current-language admin translations and uses fallbacks for blank entries', () => {
    expect(favoriteNotificationText('de', { favorites_added_to_favorites: 'Gespeichert', favorites_removed_from_favorites: ' ' })).toMatchObject({ added: 'Gespeichert', removed: 'Aus Favoriten entfernt' });
    expect(favoriteNotificationText('not-supported')).toEqual(favoriteNotificationText('en'));
  });
});

it('locks only the same account/station/client and releases without timers', () => {
  const client = {};
  const release = acquireFavoriteMutation(client, 'a', 'station');
  expect(release).toBeTypeOf('function');
  expect(acquireFavoriteMutation(client, 'a', 'station')).toBeNull();
  expect(acquireFavoriteMutation(client, 'b', 'station')).toBeTypeOf('function');
  expect(acquireFavoriteMutation({}, 'a', 'station')).toBeTypeOf('function');
  release!();
  expect(acquireFavoriteMutation(client, 'a', 'station')).toBeTypeOf('function');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('uses one centered player notice even when favorite actions follow a vote', () => {
  vi.useFakeTimers();
  render(<><button>Keep listening</button><Toaster /></>);
  const focus = screen.getByRole('button', { name: 'Keep listening' });
  focus.focus();
  const text = favoriteNotificationText('tr');
  act(() => { toast({ playerMessage: 'Bu radyoya zaten oy verdin.' }); });
  expect(screen.getByRole('status').querySelector('svg')).toBeNull();
  act(() => { toast({ playerMessage: text.added, favoriteAction: 'added' }); });
  const full = screen.getByRole('status').querySelector('svg');
  expect(full).toHaveAttribute('fill', '#FF4199');
  expect(full).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByRole('status')).toHaveClass('player-feedback');
  expect(screen.getByRole('status').textContent).toBe(text.added);
  expect(screen.queryByText('Bu radyoya zaten oy verdin.')).toBeNull();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(document.activeElement).toBe(focus);
  act(() => { vi.advanceTimersByTime(6000); });
  act(() => { toast({ playerMessage: text.removed, favoriteAction: 'removed' }); });
  const empty = screen.getByRole('status').querySelector('svg');
  expect(empty).toHaveAttribute('fill', 'none');
  expect(empty).toHaveAttribute('stroke', '#c6c6ca');
  expect(empty).toHaveAttribute('aria-hidden', 'true');
  act(() => { vi.advanceTimersByTime(6999); });
  expect(screen.getByRole('status').textContent).toBe(text.removed);
  expect(screen.queryByText(text.added)).toBeNull();
  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.queryByRole('status')).toBeNull();
});

it('keeps failure feedback accessible for nine seconds', () => {
  vi.useFakeTimers();
  render(<Toaster />);
  act(() => { toast({ playerMessage: 'Favorilere eklenemedi.', variant: 'destructive' }); });
  act(() => { vi.advanceTimersByTime(8999); });
  expect(screen.getByRole('alert')).toHaveClass('player-feedback');
  expect(screen.getByRole('alert').querySelector('svg')).toBeNull();
  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.queryByRole('alert')).toBeNull();
});

it('preserves localized RTL text in the same buttonless notice', () => {
  document.documentElement.dir = 'rtl';
  try {
    render(<Toaster />);
    const text = favoriteNotificationText('ar');
    act(() => { toast({ playerMessage: text.removed, favoriteAction: 'removed' }); });
    expect(screen.getByRole('status').textContent).toBe(text.removed);
    expect(screen.queryByRole('button')).toBeNull();
  } finally { document.documentElement.removeAttribute('dir'); }
});
