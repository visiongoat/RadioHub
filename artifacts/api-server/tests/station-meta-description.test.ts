import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSeoTags, getStationMetaDescription, SITEMAP_PRIORITY_LANGUAGES } from '@workspace/seo-shared/seo-config';

const englishMeta = 'Listen to Fixture Radio live online for music and local news.';
const fullByLanguage: Record<string, string> = {
  en: 'Fixture Radio broadcasts music and local news throughout the day.',
  es: 'Fixture Radio ofrece música y noticias locales durante todo el día.',
  fr: 'Fixture Radio diffuse de la musique et des informations locales toute la journée.',
  de: 'Fixture Radio sendet den ganzen Tag Musik und lokale Nachrichten.',
  pt: 'Fixture Radio transmite música e notícias locais durante todo o dia.',
  it: 'Fixture Radio trasmette musica e notizie locali per tutta la giornata.',
  ru: 'Fixture Radio передаёт музыку и местные новости в течение всего дня.',
  ar: 'تقدم Fixture Radio الموسيقى والأخبار المحلية على مدار اليوم.',
  zh: 'Fixture Radio 全天播放音乐和本地新闻。',
  tr: 'Fixture Radio gün boyunca müzik ve yerel haberler yayınlar.',
  ja: 'Fixture Radio は一日を通して音楽と地域のニュースを放送します。',
  ko: 'Fixture Radio는 하루 종일 음악과 지역 뉴스를 방송합니다.',
  hi: 'Fixture Radio दिन भर संगीत और स्थानीय समाचार प्रसारित करता है।',
  he: 'Fixture Radio משדרת מוזיקה וחדשות מקומיות לאורך כל היום.',
};
const stationWith = (entry: unknown) => ({
  name: 'Fixture Radio', slug: 'fixture-radio', country: 'Germany',
  descriptions: { en: { full: fullByLanguage.en, meta: englishMeta }, de: entry },
});

for (const language of SITEMAP_PRIORITY_LANGUAGES.universal14) {
  test(`${language}: metadata selects localized full copy only when its stored meta repeats English`, () => {
    const station = {
      name: 'Fixture Radio', slug: 'fixture-radio', country: 'Germany',
      descriptions: Object.fromEntries(Object.entries(fullByLanguage).map(([locale, full]) => [locale, { full, meta: englishMeta }])),
    };
    const before = JSON.stringify(station);
    const expected = language === 'en' ? englishMeta : fullByLanguage[language];
    assert.equal(getStationMetaDescription(station, language, {}), expected);
    const tags = generateSeoTags('station', language, {}, '/station/fixture-radio', 'https://themegaradio.com', station);
    assert.equal(tags.description, expected);
    assert.equal(tags.twitterDescription, expected);
    assert.equal(tags.ogDescription, fullByLanguage[language], 'existing full-copy Open Graph content must stay intact');
    assert.equal(JSON.stringify(station), before, 'selection must not mutate source or persist a translation');
  });
}

test('genuine stored locale meta stays intact while English copies ignore case and whitespace', () => {
  assert.equal(getStationMetaDescription(stationWith({ full:fullByLanguage.de,meta:englishMeta.toUpperCase() }), 'de', {}),fullByLanguage.de);
  for (const meta of ['Fixture Radio: Musik und lokale Nachrichten.', 'Custom editorial summary.']) {
    assert.equal(getStationMetaDescription(stationWith({ full: fullByLanguage.de, meta }), 'de', {}), meta);
  }
});

test('marker-cleaned English copies use complete sentences from the localized article', () => {
  const full = Array(5).fill(fullByLanguage.de).join(' ');
  const station = stationWith({ full: `[TRANSLATED FULL DESCRIPTION] ${full}`, meta: `[TRANSLATED META DESCRIPTION] ${englishMeta}` });
  station.descriptions.en.meta = `[SEO META - 155-160 characters] ${englishMeta}`;
  const result = getStationMetaDescription(station, 'de', {});
  assert.equal(result, [fullByLanguage.de, fullByLanguage.de].join(' '));
  assert.ok(result.length <= 145);
});

test('a known English duplicate without usable local text falls back to station facts', () => {
  for (const full of [undefined, '', '   ', 123, {}, fullByLanguage.en, fullByLanguage.en.toUpperCase(), fullByLanguage.en.replaceAll(' ', '  '), 'Fixture Radio', 'Mega Radio']) {
    const text = getStationMetaDescription(stationWith({ full, meta: englishMeta }), 'de', {});
    assert.match(text, /Fixture Radio/);
    assert.match(text, /Deutschland/);
    assert.notEqual(text, englishMeta);
  }
  const station = stationWith({ full: fullByLanguage.de, meta: englishMeta });
  delete (station.descriptions as Record<string, unknown>).en;
  assert.equal(getStationMetaDescription(station, 'de', {}), englishMeta, 'without matching English metadata, leave a stored locale meta untouched');
});

test('intentional station and product identity-only meta remains valid across languages', () => {
  for (const meta of ['Fixture Radio', 'Fixture Radio — Mega Radio', 'MegaRadio | Fixture Radio', 'Mega Radio']) {
    const station = stationWith({ full: fullByLanguage.de, meta });
    station.descriptions.en.meta = meta;
    assert.equal(getStationMetaDescription(station, 'de', {}), meta);
  }
});

test('empty and malformed meta cannot suppress existing localized full or translation fallbacks', () => {
  for (const meta of ['', '   ', '[SEO META - 155-160 characters]', 123, {}, null]) {
    assert.equal(getStationMetaDescription(stationWith({ full: fullByLanguage.de, meta }), 'de', {}), fullByLanguage.de);
  }
  const fallback = 'Fixture Radio jetzt hören.';
  for (const entry of [{ full: '   ', meta: '   ' }, { full: 123, meta: {} }, '[TRANSLATED FULL DESCRIPTION]', null]) {
    assert.equal(getStationMetaDescription(stationWith(entry), 'de', { default_station_about: '{station_name} jetzt hören.' }), fallback);
  }
});

test('legacy full strings retain compatibility without writing new metadata', () => {
  assert.equal(getStationMetaDescription(stationWith(`[TRANSLATED FULL DESCRIPTION] ${fullByLanguage.de}`), 'de', {}), fullByLanguage.de);
  const station: any = stationWith({ full: fullByLanguage.en, meta: englishMeta });
  station.descriptions.en = `[FULL DESCRIPTION - 200-300 words] ${fullByLanguage.en}`;
  assert.equal(getStationMetaDescription(station, 'de', {}), englishMeta);
});

test('language fallbacks never use an empty results message or English padding', () => {
  for (const language of Object.keys(fullByLanguage)) {
    const name = 'FM $&';
    const result = getStationMetaDescription({ name, countryCode: 'AT' }, language, {
      trending_no_stations_message: 'Nothing here', default_station_about: 'No station',
    });
    assert.ok(result.includes(name), result);
    assert.doesNotMatch(result, /Nothing here|No station|60,000|24\/7|desktop and mobile|\{station/);
    if (language !== 'en') assert.doesNotMatch(result, /Listen live|Free live streaming/);
  }
});

for (const language of Object.keys(fullByLanguage)) {
  test(language + ': missing social copy never falls back to English fragments', () => {
    const station = { name:'Radio Alpen', countryCode:'DE', tags:'music', votes:7500, bitrate:128 };
    const path = '/' + language + '/station/radio-alpen-de';
    const tags = generateSeoTags('station',language,{},'/station/radio-alpen-de',
      'https://themegaradio.com',station,path,path);
    if (language !== 'en') assert.equal(tags.ogDescription,tags.description);
    assert.equal(tags.twitterDescription,tags.description);
    assert.doesNotMatch(tags.ogDescription!, /Featuring|top rated|high quality audio|free online/);
    const saved = {...station,descriptions:{[language]:{meta:fullByLanguage[language]}}};
    const card = generateSeoTags('station',language,{},'/station/radio-alpen-de',
      'https://themegaradio.com',saved,path,path);
    assert.equal(card.ogDescription,fullByLanguage[language]);
  });
}

test('real place labels distinguish stations without exposing import debris or changing URLs', () => {
  const row = { ...stationWith({}), name:'Radio Alpen', countryCode:'DE', state:'Berlin', tags:'news,rock',
    descriptions: { tr:{ meta:'Radio Alpen | MP3 128k', full:'[SEO META] {{name}}' } } };
  const path = '/tr/istasyon/radio-alpen-de';
  const tags = generateSeoTags('station','tr',{},'/station/radio-alpen-de','https://themegaradio.com',row,path,path);
  assert.match(tags.title, /Radio Alpen \(Berlin, Almanya\)/);
  assert.match(tags.description, /Berlin, Almanya/);
  assert.match(tags.description, /Haberler/);
  assert.doesNotMatch(tags.description, /MP3|SEO META|\{\{/);
  assert.equal(tags.canonical, 'https://themegaradio.com' + path);
  for (const state of ['Germany','DE','Unknown','https://example.org','global']) {
    assert.equal(generateSeoTags('station','tr',{},'/station/radio-alpen-de','https://themegaradio.com',
      {...row,state},path,path).title, 'Radio Alpen (Almanya) — Canlı Dinle');
  }
});

test('directory keys never replace an exact station identity', async () => {
  const { stationAddress } = await import('@workspace/seo-shared/station-address');
  for (const slug of ['a','o','m','k','r','0-9','',null,'..']) assert.equal(stationAddress(slug, 'stored-id'),'stored-id');
  for (const slug of ['kral-fm','1','radio-a']) assert.equal(stationAddress(slug, 'stored-id'),slug);
});

test('long articles use a complete local summary on social cards and never leak a missing location', () => {
  const en = { meta: 'Fixture Radio plays soul in an undefined location.', full: 'From an unknown location, listen now.' };
  const tr = { meta: 'Fixture Radio müzik ve haber yayını yapar.', full: fullByLanguage.tr.repeat(9) };
  const station = { name:'Fixture Radio', countryCode:'DE', state:'Berlin', descriptions: { en, tr } };
  for (const lang of ['en', 'tr']) {
    const tags = generateSeoTags('station', lang, {}, '/station/fixture-radio', 'https://themegaradio.com', station);
    assert.equal(tags.ogDescription, tags.description);
    assert.equal(tags.twitterDescription, tags.description);
    if (lang === 'tr') assert.equal(tags.description, tr.meta);
    else assert.match(tags.description, /Berlin, Germany/);
  }
  assert.equal(tr.full, fullByLanguage.tr.repeat(9));
});

test('article excerpts stop at complete sentences including Japanese text', () => {
  for (const language of ['tr', 'de', 'ja']) {
    const first = fullByLanguage[language];
    const full = first + (language === 'ja' ? '' : ' ') + 'FM 99.1 ' + 'music '.repeat(40);
    const station = { name:'Fixture Radio', descriptions: { [language]: { full } } };
    assert.equal(getStationMetaDescription(station, language, {}), first);
  }
});

test('a long opening without a complete sentence uses facts instead of a fragment', () => {
  const full = 'An article about the history of the station '.repeat(8);
  const station = { name:'Fixture Radio', countryCode:'DE', state:'Berlin', descriptions:{ en:{full} } };
  const tags = generateSeoTags('station', 'en', {}, '/station/fixture-radio', 'https://themegaradio.com', station);
  assert.match(tags.description, /Fixture Radio .Berlin, Germany/);
  assert.equal(tags.ogDescription, tags.description);
  assert.equal(station.descriptions.en.full, full);
});

test('catalogue summaries keep short endings including programme names without modifying source data', () => {
  const opening = 'Örnek FM, İstanbul’dan Türkçe pop ve akustik şarkılar yayınlar.';
  const stored = opening + ' Eğlence için';
  const station = { name:'Örnek FM', descriptions:{ tr:{ meta:stored, full:stored } } };
  const tags = generateSeoTags('station', 'tr', {}, '/station/ornek-fm', 'https://themegaradio.com', station);
  assert.equal(tags.description, stored);
  assert.equal(tags.twitterDescription, stored);
  assert.equal(tags.ogDescription, opening);
  assert.equal(station.descriptions.tr.meta, stored);
  for (const meta of [opening + ' Canlı dinle!', opening + ' FM 99.1', opening + ' Pop · Rock', 'Radyo FM']) {
    assert.equal(getStationMetaDescription({ ...station, descriptions:{tr:{meta}} }, 'tr', {}), meta);
  }
});

test('an accepted station summary is not clipped at 160 and unrelated output keeps its presentation limit', async () => {
  const { formatPageDescription } = await import('@workspace/seo-shared/seo-config');
  const meta = 'Tune in for music from local bands, studio interviews, and news from independent venues. '.repeat(2).trim();
  assert.ok(meta.length > 160);
  assert.equal(formatPageDescription(meta, meta), meta);
  assert.ok(formatPageDescription(meta).length <= 160);
  assert.ok(formatPageDescription(meta, 'A different summary').length <= 160);
  assert.ok(formatPageDescription(meta.repeat(10), meta.repeat(10)).length <= 160);
});
