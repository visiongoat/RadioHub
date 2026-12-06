import { describe, expect, it } from 'vitest';
import { ACTIVE_SITEMAP_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { getProfileSettingsCopy, profileSettingsCopyCoverage } from '../src/lib/profile-settings-copy';
import { profileAccountCopy } from '../src/lib/profile-account-copy';
import { profileSettingsDefaults, profileSettingsPayload, profileSettingsSchema } from '../src/lib/profile-settings-form';

describe('profile settings localization', () => {
  it.each(ACTIVE_SITEMAP_LANGUAGES)('provides a complete native settings dictionary for %s', language => {
    const english = getProfileSettingsCopy('en');
    const translated = getProfileSettingsCopy(language);
    expect(profileSettingsCopyCoverage[language]).toBe(Object.keys(english).length);
    expect(Object.values(translated).every(text => typeof text === 'string' && text.trim())).toBe(true);
    expect(Object.keys(profileAccountCopy(language)).sort()).toEqual(Object.keys(profileAccountCopy('en')).sort());
    if (language !== 'en') {
      expect(profileAccountCopy(language).managePassword).not.toBe(profileAccountCopy('en').managePassword);
      expect(translated.intro).not.toBe(english.intro);
      expect(translated.playback).not.toBe(english.playback);
      expect(translated.saveFailed).not.toBe(english.saveFailed);
      expect(translated.notificationBlockedHint).not.toBe(english.notificationBlockedHint);
    }
  });
  it('uses current locale dictionary entries and skips untranslated English placeholders', () => {
    const copy = getProfileSettingsCopy('de-DE', { profile_settings_name: 'Dein Name', profile_settings_save: 'Save Changes', profile_settings_intro: '  ' });
    expect(copy.name).toBe('Dein Name');
    expect(copy.save).toBe('Änderungen speichern');
    expect(copy.intro).toBe('Dein Profil. Dein Radio.');
    expect(getProfileSettingsCopy('xx')).toEqual(getProfileSettingsCopy('en'));
  });
  it('ignores stale legacy auth labels and English profile messages in the German dictionary', () => {
    const copy = getProfileSettingsCopy('de', { auth_full_name: 'Auth Vollständiger Name', profile_updated_successfully: 'Profile updated successfully', public_profile: 'Public Profile' });
    expect(copy.name).toBe('Vollständiger Name');
    expect(copy.saved).toBe('Deine Änderungen wurden gespeichert.');
    expect(copy.publicProfile).toBe('Öffentliches Profil');
  });
});

describe('profile settings payload', () => {
  const copy = getProfileSettingsCopy('de');
  const defaults = { ...profileSettingsDefaults(null), name: '  Alice  ', email: ' alice@example.test ' };
  it('keeps passwords out of profile saves, normalizes names and retains the backend preference contract', () => {
    const parsed = profileSettingsSchema(copy).parse({ ...defaults, password: '        ', is_public_profile: true, is_autoplay_at_login: true, play_at_login: 'FAVORITE', language: 'he' });
    expect(profileSettingsPayload(parsed)).toEqual({
      fullName: 'Alice', email: 'alice@example.test', location: '', isPublicProfile: true,
      preferences: { language: 'he', autoplay: true, playAtLogin: 'FAVORITE' },
      profileSocial: { enabled: true, links: {} },
    });
  });
  it('ignores injected password fields even if a stale profile form still supplies one', () => {
    const parsed = profileSettingsSchema(copy).parse({ ...defaults, password: ' unused password ' });
    expect(profileSettingsPayload(parsed)).not.toHaveProperty('password');
  });
  it('normalizes social links and omits the social patch during unrelated saves', () => {
    const data = profileSettingsSchema(copy).parse({
      ...defaults, profileSocial: { enabled: true, links: { instagram: ' instagram.com/megafm/?igsh=tracking ', deezer: '' } },
    });
    expect(profileSettingsPayload(data).profileSocial).toEqual({ enabled: true, links: { instagram: 'https://instagram.com/megafm' } });
    expect(profileSettingsPayload(data, true, false)).not.toHaveProperty('profileSocial');
    expect(profileSettingsSchema(copy).safeParse({
      ...data, profileSocial: { enabled: true, links: { instagram: 'https://instagram.com.example.org/megafm' } },
    }).success).toBe(false);
  });
  it('defaults visibility on only for accounts with no saved social setting', () => {
    expect(profileSettingsDefaults(null).profileSocial).toEqual({ enabled: true, links: {} });
    const saved = { enabled: false, links: { tiktok: 'https://www.tiktok.com/@tiktok' } };
    expect(profileSettingsDefaults({ profileSocial: saved } as any).profileSocial).toEqual(saved);
  });
  it('normalizes an unknown stored playback value to the supported default', () => {
    expect(profileSettingsDefaults({ preferences: { playAtLogin: 'legacy', autoplay: false } } as any).play_at_login).toBe('LAST_PLAYED');
    expect(profileSettingsDefaults({ preferences: { language: 'de-AT' } } as any).language).toBe('de');
    expect(profileSettingsDefaults({ preferences: { language: 'unknown-language' } } as any).language).toBe('en');
  });
  it('displays the current site language without overwriting the account language on unrelated saves', () => {
    expect(profileSettingsDefaults({ preferences: { language: 'en' } } as any, 'tr').language).toBe('tr');
    expect(profileSettingsPayload(defaults, false).preferences).not.toHaveProperty('language');
  });
});
