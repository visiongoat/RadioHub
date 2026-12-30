import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, mock, test } from 'node:test';
import { renderStaticInformationBody } from '../src/seo/static-information-body';
import { buildStaticPageSeo } from '@workspace/seo-shared/static-page-seo-templates';
import { buildHomeSeo } from '@workspace/seo-shared/home-seo-templates';

mock.module(new URL('../src/performance-cache.ts', import.meta.url).href, { namedExports: {
  performanceCache: { getTranslations: () => null, setTranslations: () => {}, getPageData: () => null, setPageData: () => {}, getUrlTranslations: async () => new Map(), getStats: () => ({ hits: 0, misses: 0 }) },
  PerformanceCache: class {}, deepFreeze: <T,>(value: T) => value,
} });
let renderer: { generateHtmlBody(input: any): string };
before(async () => { const { SeoRenderer } = await import('../src/seo-renderer'); renderer = new SeoRenderer(); });
const locales = ['en','de','tr','es','fr','pt','it','ru','ar','zh','ja','ko','hi','he'];
const source = (page: string) => readFileSync(new URL(`../../megaradio/src/pages/${page}.tsx`, import.meta.url), 'utf8');
const keys = (page: string) => [...new Set([...source(page).matchAll(/\bt\(['"]([^'"]+)/g)].map(m => m[1]))];

for (const language of locales) {
  test(`${language} Applications SSR retains every existing localized content section`, () => {
    const applicationKeys = ['applications_page_title', 'applications_description',
      'applications_tv_title', 'applications_tv_store_description', 'applications_mobile_title',
      'applications_mobile_description', 'applications_desktop_title', 'applications_showcase_desktop',
      'applications_carplay_description', 'applications_firetv_description'];
    const translations = { ...Object.fromEntries(applicationKeys.map(key => [key, `${language}:${key}`])),
      applications_desktop_description: 'Old offline support claims', applications_tv_description: 'Old Apple TV claims' };
    const body = renderer.generateHtmlBody({ pageType: 'applications', language, translations });
    for (const key of applicationKeys) assert.ok(body.includes(`${language}:${key}`), key);
    assert.equal((body.match(/<h1\b/g) || []).length, 1);
    assert.equal((body.match(/<h2\b/g) || []).length, 5);
    assert.equal((body.match(/<p\b/g) || []).length, 6);
    assert.match(body, /<h2>[^<]+applications_desktop_title<\/h2>[\s\S]*<h2>Apple CarPlay \/ Android Auto<\/h2>[\s\S]*<h2>Amazon Fire TV<\/h2>/);
    assert.doesNotMatch(body, /href="#"|SoftwareApplication|aggregateRating|Old offline support claims|Old Apple TV claims/);
    const empty = renderStaticInformationBody('applications', language, {});
    assert.ok(empty.includes(buildStaticPageSeo('applications', language).description));
    assert.doesNotMatch(empty, /applications_/);
    assert.match(empty, /<h2>Apple CarPlay \/ Android Auto<\/h2>[\s\S]*<h2>Amazon Fire TV<\/h2>/);
  });
  test(`${language} home missing intro key uses localized copy and canonical navigation segments`, () => {
    const translations = { nav_for_you: 'LOCAL_FOR_YOU', nav_users: 'LOCAL_USERS', footer_about_us: 'LOCAL_ABOUT' };
    const body = renderer.generateHtmlBody({ pageType: 'home', language, translations,
      urlTranslations: new Map([[`${language}:recommendations`, 'localized-recommendations'], [`${language}:users`, 'localized-users'], [`${language}:applications`, 'localized-applications']]) });
    const intro = body.match(/<section class="intro-section">([\s\S]*?)<\/section>/)?.[1];
    assert.ok(intro?.includes(buildHomeSeo(language, translations).description));
    assert.doesNotMatch(intro || '', /your gateway to unlimited/);
    assert.ok(!body.includes(`href="/${language}/localized-recommendations"`));
    assert.ok(body.includes(`href="/${language}/localized-users"`));
    assert.ok(body.includes(`<a href="/${language}/localized-applications">LOCAL_ABOUT</a>`));
    assert.match(body, /<a href="\/[a-z]+\/blog">Blog<\/a>/);
  });
  test(`${language} About SSR mirrors the applications showcase without the former hero or landing copy`, () => {
    const about = buildStaticPageSeo('about', language);
    const defaultBody = renderStaticInformationBody('about', language, { applications_page_title: 'Downloads' });
    assert.ok(defaultBody.includes('<h1>' + about.title + '</h1>'));
    assert.ok(defaultBody.includes(about.description));
    const copyKeys = ['applications_showcase_title', 'applications_showcase_intro', 'applications_phone_watch',
      'applications_showcase_mobile', 'applications_tv_title', 'applications_showcase_tv',
      'applications_desktop_title', 'applications_showcase_desktop', 'applications_all_platforms'];
    const translations = Object.fromEntries(copyKeys.map(key => [key, `${language}:${key}`]));
    const body = renderer.generateHtmlBody({ pageType: 'about', language, translations });
    for (const key of copyKeys) assert.ok(body.includes(`${language}:${key}`), key);
    assert.equal((body.match(/<h1\b/g) || []).length, 1);
    assert.equal((body.match(/<h2\b/g) || []).length, 4);
    assert.match(body, /id="applications"/);
    const localized = renderStaticInformationBody('about', language, translations,
      new Map([[`${language}:stations`, 'station-list'], [`${language}:genres`, 'genre-list']]));
    for (const suffix of ['', '/station-list', '/genre-list']) {
      assert.ok(localized.includes(`href="/${language}${suffix}"`));
    }
    assert.doesNotMatch(body, /about-bg|about-frame|about_intro_paragraph/);
  });
  test(`${language} Contact SSR exposes localized labels, without pre-boot submissions`, () => {
    const translations = Object.fromEntries(keys('contact').map(key => [key, `${language}:${key}`]));
    const body = renderer.generateHtmlBody({ pageType: 'contact', language, translations });
    for (const key of ['contact_page_title','contact_happy_to_hear','contact_email_placeholder','contact_message_placeholder','contact_send_button']) assert.ok(body.includes(`${language}:${key}`), key);
    assert.equal((body.match(/<h1\b/g) || []).length, 1);
    assert.match(body, /<form aria-busy="true"/);
    assert.match(body, /<input disabled type="email" aria-label=/);
    assert.match(body, /<textarea disabled rows="6" aria-label=/);
    assert.match(body, /<button disabled type="button"/);
    assert.doesNotMatch(body, /contact_mail_sent|contact_error_message|action=/);
  });
}
test('database values are escaped and missing dictionaries use localized safe copy', () => {
  const malicious = '<script>alert("x")</script>';
  const body = renderStaticInformationBody('about','de',{ applications_showcase_intro: malicious, applications_showcase_title: malicious });
  assert.ok(body.includes('&lt;script&gt;'));
  assert.doesNotMatch(body, /<script>/);
  const empty = renderStaticInformationBody('contact','tr',{});
  assert.ok(empty.includes(buildStaticPageSeo('contact','tr').description));
  assert.doesNotMatch(empty, /<form|<h2|contact_/);
  const applications = renderStaticInformationBody('applications', 'de', {
    applications_page_title: malicious, applications_description: malicious,
    applications_tv_title: malicious, applications_tv_description: malicious,
  });
  assert.ok(applications.includes('&lt;script&gt;'));
  assert.doesNotMatch(applications, /<script>/);
});
