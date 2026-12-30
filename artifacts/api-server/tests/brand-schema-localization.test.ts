import { buildCommunityPageSeo } from '@workspace/seo-shared/community-page-seo-templates';
import { buildHomeSeo } from '@workspace/seo-shared/home-seo-templates';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ACTIVE_SITEMAP_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { getSchemaCountry, generateOrganizationSchema, generateWebSiteSchema, generateDeveloperOrganizationSchema } from '@workspace/seo-shared/structured-data';
import { getStationPageCopy } from '@workspace/seo-shared/station-page-copy';

for (const code of ACTIVE_SITEMAP_LANGUAGES) {
  test(code + ': stale catalog sizes never override localized website or brand descriptions', () => {
    const stale = { faq_seo_intro: '60.000+', meta_description: '60,000+', home_page_description: '60 000+' };
    const home = buildHomeSeo(code, stale);
    const directory = buildCommunityPageSeo('stations', code, {
      stations_page_title: stale.meta_description, stations_page_description: stale.faq_seo_intro,
    });
    assert.doesNotMatch(directory.title + directory.description, /60[., ]?000/);
    assert.equal(home.description, buildHomeSeo(code).description);
    assert.doesNotMatch(home.description, /60[., ]?000/);
    assert.equal(generateWebSiteSchema('themegaradio.com', code, stale).description, home.description);
    assert.equal(generateOrganizationSchema('themegaradio.com', code, stale).description, home.description);
  });
  test(`${code}: schema country follows ISO source and never invents an Unknown country`, () => {
    const actual = getSchemaCountry({country:'The United States Of America',countryCode:'US'},code);
    assert.equal(actual?.name,new Intl.DisplayNames([code],{type:'region'}).of('US'));
    assert.equal(actual?.code,'US');
    assert.equal(getSchemaCountry({country:'Unknown',countryCode:'ZZ'},code),undefined);
    assert.equal(getSchemaCountry({},code),undefined);
  });
  test(`${code}: station SSR auxiliary prose has a same-language fallback`, () => {
    const copy = getStationPageCopy(code);
    assert.match(copy.intro, /\{station_name\}/);
    const { outro, ...labels } = copy;
    assert.equal(outro, '', 'do not append the general homepage description to every station');
    for (const value of Object.values(labels)) assert.ok(value.trim());
    const legacy = getStationPageCopy(code, {
      seo_station_intro_sentence: 'Listen to {STATION_NAME} in 120+ countries.',
      default_station_about: '{station_name} online in HD',
      seo_station_outro_sentence: '{STATION} and 60,000+ stations',
      station_additional_info: 'Play games on Mega Radio.',
    });
    assert.equal(legacy.intro, copy.intro);
    assert.equal(legacy.outro, '');
    assert.equal(getStationPageCopy(code, {seo_station_outro_sentence: '{STATION} · {COUNTRY}'}).outro,
      '{STATION} · {COUNTRY}');
    if (code !== 'en') {
      assert.notEqual(copy.about, getStationPageCopy('en').about);
      assert.notEqual(copy.information, getStationPageCopy('en').information);
      assert.notEqual(copy.intro, getStationPageCopy('en').intro);
    }
  });
  test(`${code}: global schema prose is localized even without database translation rows`, () => {
    const org = generateOrganizationSchema('themegaradio.com', code);
    const website = generateWebSiteSchema('themegaradio.com', code);
    const developer = generateDeveloperOrganizationSchema(code);
    assert.equal(org['@id'], 'https://themegaradio.com/#organization');
    assert.equal(org.name, 'Mega Radio');
    assert.equal(org.alternateName, 'MegaRadio');
    assert.equal(developer.name, 'Vision GO');
    assert.equal(developer['@id'], 'https://visiongo.at/#organization');
    assert.equal(website.inLanguage, code);
    assert.equal(website.potentialAction, undefined, 'no search action to a retired URL');
    assert.deepEqual(org.contactPoint.availableLanguage, [...ACTIVE_SITEMAP_LANGUAGES]);
    assert.equal(org.address.addressCountry, 'AT');
    assert.equal(org.address.streetAddress, 'Bäckerstraße 7');
    assert.equal(org.inLanguage, undefined); // Not a schema.org Organization property.
    assert.equal(org.logo.width, 194);
    assert.equal(org.logo.height, 180);
    assert.ok(org.description.length > 25);
    assert.equal(website.description, org.description);
    if (code !== 'en') {
      assert.notEqual(org.description, generateOrganizationSchema('themegaradio.com','en').description);
      assert.notEqual(developer.description, generateDeveloperOrganizationSchema('en').description);
      assert.doesNotMatch(JSON.stringify([org, website, developer]), /Free Online Radio|Customer [Ss]ervice|Vienna-based/);
    }
  });
}

test('Turkish values remain Turkish and same-locale admin descriptions are preserved', () => {
  const station = getStationPageCopy('tr', {station_about_station:'İstasyon hakkında özel başlık',default_station_about:'{station_name} dinle.'});
  assert.equal(station.about, 'İstasyon hakkında özel başlık');
  assert.equal(station.intro.replace(/\{STATION(?:_NAME)?\}/gi,'KRAL FM'), 'KRAL FM dinle.');
  const org = generateOrganizationSchema('themegaradio.com', 'tr', {faq_seo_intro:'Türkçe özel kuruluş açıklaması'});
  assert.equal(org.description, 'Türkçe özel kuruluş açıklaması');
  assert.equal(org.contactPoint.contactType, 'Müşteri hizmetleri');
  assert.equal(org.address.addressLocality, 'Viyana');
  assert.match(generateDeveloperOrganizationSchema('tr').description, /yazılım stüdyosu/);
  assert.equal(generateDeveloperOrganizationSchema('de-AT').address.addressLocality, 'Wien');
});

test('server HTML and client page-data use the same global schema builders', () => {
  const source = readFileSync(new URL('../src/seo-renderer.ts', import.meta.url), 'utf8');
  assert.match(source, /const schemaLanguage = additionalData\?\.blog\?\.locale \|\| language;/);
  assert.match(source, /generateOrganizationSchema\(schemaDomain, schemaLanguage, translations\)/);
  assert.match(source, /generateWebSiteSchema\(schemaDomain, schemaLanguage, translations\)/);
  assert.match(source, /generateDeveloperOrganizationSchema\(schemaLanguage\)/);
  assert.doesNotMatch(source, /Vienna-based software studio|"alternateName": "Mega Radio - Free Online Radio"/);
});
