import type { Request, Response } from 'express';
import { ANDROID_APP_LISTING, APPLE_APP_LISTING } from '@workspace/seo-shared/app-store-listings';
import { ACTIVE_UI_LANGUAGES, DEFAULT_LANGUAGE } from '@workspace/seo-shared/seo-config';
import { buildLocalizedUrl } from '../seo/url-helpers';

const staticTranslations = new Map<string, string>();

export function redirectToAppDownload(req: Request, res: Response): void {
  const agent = req.get('User-Agent') || '';
  const platform = (req.get('Sec-CH-UA-Platform') || '').replace(/^"|"$/g, '').toLowerCase();
  const language = req.acceptsLanguages(...ACTIVE_UI_LANGUAGES) || DEFAULT_LANGUAGE;
  let destination = buildLocalizedUrl('/applications', language, undefined, staticTranslations);

  // iPadOS desktop mode may report Macintosh while retaining a Mobile token.
  if (platform === 'ios' || /\b(?:iPhone|iPad|iPod)\b/i.test(agent) || /Macintosh.*\bMobile\//i.test(agent)) {
    destination = APPLE_APP_LISTING;
  } else if (platform === 'android' || /\bAndroid\b/i.test(agent)) {
    destination = ANDROID_APP_LISTING;
  }

  res.vary('User-Agent').vary('Sec-CH-UA-Platform').vary('Accept-Language')
    .set('Cache-Control', 'private, no-store')
    .redirect(302, destination);
}
