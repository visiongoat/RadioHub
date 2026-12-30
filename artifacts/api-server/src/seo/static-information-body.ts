import {
  buildStaticPageSeo, getApplicationShowcaseCopy, getApplicationsCarPlayDescription,
  getApplicationsDesktopDescription, getApplicationsFireTvDescription, getApplicationsTvDescription,
} from '@workspace/seo-shared/static-page-seo-templates';

import { buildLocalizedUrl } from './url-helpers';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** Mirror the existing public About/Contact/Applications copy before client boot. No new
 * claims, operator details or network reads; values come from the same locale
 * dictionary used by React. Missing body copy is omitted, never a raw key. */
export function renderStaticInformationBody(pageType: 'about' | 'contact' | 'applications', language: string, translations: Record<string, string>, urlTranslations = new Map<string, string>()): string {
  const seo = buildStaticPageSeo(pageType, language, translations);
  const text = (key: string, fallback = '') => escapeHtml(translations[key]?.trim() || fallback);
  const p = (key: string, cls = 'text-lg leading-relaxed') => translations[key]?.trim() ? `<p class="${cls}">${text(key)}</p>` : '';
  if (pageType === 'applications') {
    // Same public copy as applications.tsx. Download actions stay with React,
    // which resolves the operator's current store URLs; never emit placeholder
    // href="#" links or invent availability for a platform without a URL.
    const artwork = {
      tv: '<div class="applications-art__frame"><img class="applications-art__device" src="/images/tv-app.webp" alt="" width="1307" height="841" decoding="async"><img class="applications-art__screen" src="/images/applications/tv-screen-720w.webp" srcset="/images/applications/tv-screen-720w.webp 720w, /images/applications/tv-screen-1920w.webp 1920w" sizes="(max-width: 767px) 50vw, 43vw" alt="" width="1920" height="1080" decoding="async"></div>',
      mobile: '<img class="applications-art__phone" src="/images/applications/phone.webp" alt="" width="1423" height="1848" loading="lazy" decoding="async"><img class="applications-art__watch" src="/images/applications/watch.webp" alt="" width="1283" height="1491" loading="lazy" decoding="async">',
      desktop: '<div class="applications-art__frame"><img class="applications-art__device" src="/images/app-on-mac.webp" alt="" width="1506" height="888" loading="lazy" decoding="async"><img class="applications-art__screen" src="/images/applications/desktop-screen-720w.webp" srcset="/images/applications/desktop-screen-720w.webp 720w, /images/applications/desktop-screen-2160w.webp 2160w" sizes="(max-width: 767px) 58vw, 47vw" alt="" width="2160" height="1350" loading="lazy" decoding="async"></div>',
    };
    const localizedDescriptions = {
      tv: getApplicationsTvDescription(language, text),
      mobile: text('applications_mobile_description'),
      desktop: getApplicationsDesktopDescription(language, text),
    };
    const sections = (['tv', 'mobile', 'desktop'] as const).map(platform => {
      const descriptionKey = `applications_${platform}_description`;
      const titleKey = `applications_${platform}_title`;
      const description = localizedDescriptions[platform];
      const hasCopy = description && (translations[titleKey]?.trim() || translations[descriptionKey]?.trim());
      const details = hasCopy ? `<section class="applications-copy">
      ${translations[titleKey]?.trim() ? `<h2>${text(titleKey)}</h2>` : ''}
      <p>${description}</p>
      <div class="applications-downloads" aria-hidden="true"></div>
    </section>` : '';
      return `<div class="applications-art applications-art--${platform}">${artwork[platform]}</div>${details}`;
    }).join('');
    const newPlatforms = [
      { platform: 'carplay', title: 'Apple CarPlay / Android Auto', description: getApplicationsCarPlayDescription(language, text) },
      { platform: 'fire-tv', title: 'Amazon Fire TV', description: getApplicationsFireTvDescription(language, text) },
    ].map(({ platform, title, description }) => `<div class="applications-art applications-art--feature applications-art--${platform}">
      <img class="applications-art__scene" src="/images/applications/${platform}-scene-720w.webp" srcset="/images/applications/${platform}-scene-720w.webp 720w, /images/applications/${platform}-scene-1600w.webp 1600w" sizes="100vw" alt="" width="1600" height="900" loading="lazy" decoding="async">
      <img class="applications-art__screen" src="/images/applications/${platform}-screen.webp" alt="" loading="lazy" decoding="async">
      ${platform === 'fire-tv'
        ? '<img class="applications-art__fire-tv-logo" src="/images/applications/fire-tv-logo.webp" alt="" width="332" height="125" loading="lazy" decoding="async">'
        : '<span class="applications-art__browser-compatibility" lang="en">Tesla Browser Compatible</span>'}
    </div><section class="applications-copy">
      <h2>${title}</h2><p>${description}</p>${platform === 'fire-tv' ? '<div class="applications-downloads" aria-hidden="true"></div>' : ''}
    </section>`).join('');
    return `<main class="applications-page">
      <div class="applications-intro">
        <div class="applications-intro__devices" aria-hidden="true"></div>
        <h1>${text('applications_page_title', seo.title)}</h1>
        <p>${text('applications_description', seo.description)}</p>
      </div>${sections}${newPlatforms}
    </main>`;
  }
  if (pageType === 'about') {
    const copy = getApplicationShowcaseCopy(language, text);
    const link = (path: string, key: string, fallback: string) => {
      const href = buildLocalizedUrl(path, language, undefined, urlTranslations);
      return `<li><a href="${escapeHtml(href)}">${text(key, fallback)}</a></li>`;
    };
    return `<main id="applications" class="application-showcase"><div class="container">
      <div class="application-showcase__intro"><h1>${copy.title}</h1><p>${copy.intro}</p></div>
      <section><h2>${copy.mobileTitle}</h2><p>${copy.mobile}</p></section>
      <section><h2>${copy.tvTitle}</h2><p>${copy.tv}</p></section>
      <section><h2>${copy.desktopTitle}</h2><p>${copy.desktop}</p></section>
      <section><h2>${copy.storeTitle}</h2></section>
      <nav><ul>
        <li><a href="/${escapeHtml(language)}">${text('nav_home', 'Home')}</a></li>
        ${link('/stations', 'nav_stations', 'All Stations')}
        ${link('/genres', 'nav_genres', 'Radio Genres')}
      </ul></nav>
    </div></main>`;
  }
  if (!translations.contact_happy_to_hear?.trim()) {
    return `<main><h1>${escapeHtml(seo.title)}</h1><p>${escapeHtml(seo.description)}</p></main>`;
  }

  // These controls are deliberately disabled only in the non-hydrated shell:
  // the existing React mutation owns validation/submission. Never let a
  // pre-boot form issue an accidental GET containing a visitor's message.
  return `<main>
    <div class="bg-[#151515] py-7"><div class="container mx-auto"><h1 class="text-2xl font-bold text-white md:text-3xl">${text('contact_page_title', seo.title)}</h1></div></div>
    <div class="container mx-auto pb-10 text-white"><div class="w-sm mx-auto max-w-sm">
      <h2 class="py-8 text-center text-2xl font-medium">${text('contact_happy_to_hear', seo.description)}</h2>
      <form aria-busy="true" class="flex flex-col justify-center gap-6 pt-8">
        <div><div class="relative"><div class="absolute left-3 top-1/2 -translate-y-1/2"><svg aria-hidden="true" viewBox="0 0 24 24" class="h-6 w-6 fill-[#7D7D7D]"><path d="M1.5 8.67v8.58A3 3 0 0 0 4.5 20.25h15a3 3 0 0 0 3-3V8.67l-8.93 5.49a3 3 0 0 1-3.14 0L1.5 8.67Z M22.5 6.91v-.16a3 3 0 0 0-3-3h-15a3 3 0 0 0-3 3v.16l9.71 5.97a1.5 1.5 0 0 0 1.58 0l9.71-5.97Z"/></svg></div><input disabled type="email" aria-label="${text('contact_email_placeholder')}" placeholder="${text('contact_email_placeholder')}" class="w-full rounded-md bg-[#2F2F2F] px-12 py-3 text-white placeholder:text-[#7D7D7D] focus:outline-none focus:ring-2 focus:ring-[#FF4199]"></div></div>
        <div><textarea disabled rows="6" aria-label="${text('contact_message_placeholder')}" placeholder="${text('contact_message_placeholder')}" class="w-full rounded-md bg-[#2F2F2F] px-4 py-3 text-white placeholder:text-[#7D7D7D] focus:outline-none focus:ring-2 focus:ring-[#FF4199]"></textarea></div>
        <div class="mb-6 flex h-[50px] overflow-hidden rounded bg-[#FF4199] px-4 sm:h-[60px]"><button disabled type="button" class="w-full cursor-pointer border-0 bg-transparent text-xl font-medium focus:outline-none focus:ring-0">${text('contact_send_button')}</button></div>
      </form>
    </div></div>
  </main>`;
}
