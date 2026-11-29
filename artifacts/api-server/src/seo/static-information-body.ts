import { buildStaticPageSeo, getApplicationShowcaseCopy } from '@workspace/seo-shared/static-page-seo-templates';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** Mirror the existing public About/Contact/Applications copy before client boot. No new
 * claims, operator details or network reads; values come from the same locale
 * dictionary used by React. Missing body copy is omitted, never a raw key. */
export function renderStaticInformationBody(pageType: 'about' | 'contact' | 'applications', language: string, translations: Record<string, string>): string {
  const seo = buildStaticPageSeo(pageType, language, translations);
  const text = (key: string, fallback = '') => escapeHtml(translations[key]?.trim() || fallback);
  const p = (key: string, cls = 'text-lg leading-relaxed') => translations[key]?.trim() ? `<p class="${cls}">${text(key)}</p>` : '';
  if (pageType === 'applications') {
    // Same public copy as applications.tsx. Download actions stay with React,
    // which resolves the operator's current store URLs; never emit placeholder
    // href="#" links or invent availability for a platform without a URL.
    const sections = ['tv', 'mobile', 'desktop'].filter(platform =>
      translations[`applications_${platform}_description`]?.trim(),
    ).map(platform => `<section class="flex flex-col justify-between items-center px-5 md:px-0 py-10 gap-5 md:gap-8 bg-[#1B1B1B]">
      ${translations[`applications_${platform}_title`]?.trim() ? `<h2 class="text-2xl font-bold text-center">${text(`applications_${platform}_title`)}</h2>` : ''}
      ${p(`applications_${platform}_description`, 'max-w-xl text-center md:leading-loose')}
    </section>`).join('');
    return `<main class="text-white flex flex-col">
      <div class="py-7 md:py-12 bg-gradient-to-bl from-[#FF55A4] from-0% to-[#BD52FF] to-100%"><div class="container flex justify-center items-center flex-col gap-3">
        <h1 class="md:text-2xl font-bold">${text('applications_page_title', seo.title)}</h1>
        <p class="max-w-xl text-sm md:text-base text-center md:leading-loose">${text('applications_description', seo.description)}</p>
      </div></div>${sections}
    </main>`;
  }
  if (pageType === 'about') {
    const copy = getApplicationShowcaseCopy(language, text);
    return `<main id="applications" class="application-showcase"><div class="container">
      <div class="application-showcase__intro"><h1>${copy.title}</h1><p>${copy.intro}</p></div>
      <section><h2>${copy.mobileTitle}</h2><p>${copy.mobile}</p></section>
      <section><h2>${copy.tvTitle}</h2><p>${copy.tv}</p></section>
      <section><h2>${copy.desktopTitle}</h2><p>${copy.desktop}</p></section>
      <section><h2>${copy.storeTitle}</h2></section>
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
