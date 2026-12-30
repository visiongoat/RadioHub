/**
 * Multilingual SEO templates for the homepage (`/`, `/xx`).
 *
 * Mirrors STATIC_PAGE_SEO_TEMPLATES / LEGAL_SEO_TEMPLATES: DB keys win when
 * present in the requested language, otherwise the per-language template is
 * used so a non-English homepage NEVER serves the English <title>/<meta>.
 * Before this registry the home page sourced title/description only from DB
 * keys (meta_title / hero_worlds_best_radio / meta_description /
 * home_page_description) and fell back to ENGLISH whenever a language's
 * Translation rows were missing — duplicate English title+meta across all 14
 * locales on the single most important page. See SEO re-audit 2026-06-20,
 * Item 2.
 *
 * `hero` is the bare localized H1 phrase (no brand suffix) so the <h1> stays
 * distinct from the branded <title> AND is localized per language (deriving
 * the H1 from the title would yield the brand name "Mega Radio" identically
 * across every language).
 */
export interface HomeSeoEntry {
  /** Complete localized title phrase, without the brand suffix. */
  title: string;
  /** ~150-160 char localized meta description. */
  description: string;
  /** Bare localized hero phrase used as the page <h1>. */
  hero: string;
}

export const HOME_SEO_TEMPLATES: Record<string, HomeSeoEntry> = {
  en: {
    title: 'Free Live Radio Online',
    description:
      'Listen to live radio from around the world for free on Mega Radio. Find stations by country or genre and tune in to music, news, sports and talk shows.',
    hero: 'Free Live Radio from Around the World',
  },
  es: {
    title: 'Radio en vivo gratis online',
    description:
      'Escucha gratis la radio en directo de todo el mundo en Mega Radio. Busca emisoras por país o género y disfruta de música, noticias y deportes.',
    hero: 'Radio en Vivo Gratis de Todo el Mundo',
  },
  fr: {
    title: 'Radio en direct gratuite',
    description:
      'Écoutez gratuitement les radios du monde entier en direct sur Mega Radio. Trouvez des stations de musique, d’actualité et de sport par pays ou par genre.',
    hero: 'Radio en Direct Gratuite du Monde Entier',
  },
  de: {
    title: 'Kostenlos Radio online hören',
    description:
      'Höre auf Mega Radio kostenlos Live-Radio aus aller Welt. Finde Sender nach Land oder Genre und entdecke Musik, Nachrichten, Sport und Gesprächssendungen.',
    hero: 'Kostenloses Live-Radio aus aller Welt',
  },
  pt: {
    title: 'Rádio ao vivo grátis online',
    description:
      'Ouça rádios do mundo inteiro ao vivo e de graça na Mega Radio. Encontre estações por país ou gênero e acompanhe músicas, notícias e esportes.',
    hero: 'Rádio ao Vivo Grátis do Mundo Todo',
  },
  it: {
    title: 'Radio online gratis in diretta',
    description:
      'Ascolta gratis le radio di tutto il mondo in diretta su Mega Radio. Cerca le stazioni per paese o genere e scopri musica, notizie e sport.',
    hero: 'Radio in Diretta Gratis da Tutto il Mondo',
  },
  ru: {
    title: 'Бесплатное радио онлайн',
    description:
      'Слушайте радиостанции со всего мира в прямом эфире бесплатно на Mega Radio. Выбирайте музыку, новости и спортивные передачи по стране или жанру.',
    hero: 'Бесплатное живое радио со всего мира',
  },
  ar: {
    title: 'راديو مباشر مجانًا عبر الإنترنت',
    description:
      'استمع مجانًا إلى محطات الراديو من حول العالم مباشرةً على Mega Radio. ابحث حسب البلد أو النوع واستمتع بالموسيقى والأخبار والرياضة وبرامج الحوار.',
    hero: 'راديو مباشر مجاني من حول العالم',
  },
  zh: {
    title: '免费在线收听直播电台',
    description:
      '在 Mega Radio 免费收听世界各地的电台直播。按国家或类型查找电台，随时收听音乐、新闻、体育和谈话节目。',
    hero: '来自世界各地的免费在线直播电台',
  },
  tr: {
    title: 'Ücretsiz Canlı Radyo Dinle',
    description:
      'Mega Radio ile dünyanın dört bir yanından canlı radyo yayınlarını ücretsiz dinleyin. Ülkeye veya türe göre müzik, haber ve spor kanallarını keşfedin.',
    hero: 'Dünyanın Her Yerinden Ücretsiz Canlı Radyo',
  },
  ja: {
    title: '無料で聴くインターネットラジオ',
    description:
      'Mega Radio で世界各地のラジオを無料でライブ視聴。国やジャンルから放送局を探して、音楽、ニュース、スポーツ、トーク番組を楽しめます。',
    hero: '世界中の無料ライブラジオ',
  },
  ko: {
    title: '무료 실시간 온라인 라디오',
    description:
      'Mega Radio에서 전 세계 라디오를 실시간으로 무료로 들어 보세요. 국가나 장르별로 방송국을 찾고 음악, 뉴스, 스포츠와 토크 프로그램을 즐겨 보세요.',
    hero: '전 세계 무료 실시간 라디오',
  },
  hi: {
    title: 'मुफ़्त ऑनलाइन लाइव रेडियो',
    description:
      'Mega Radio पर दुनिया भर के रेडियो स्टेशन मुफ़्त में लाइव सुनें। देश या शैली के अनुसार स्टेशन खोजें और संगीत, समाचार, खेल और बातचीत के कार्यक्रम सुनें।',
    hero: 'दुनिया भर से मुफ्त लाइव रेडियो',
  },
  he: {
    title: 'רדיו חי בחינם באינטרנט',
    description:
      'האזינו בחינם לתחנות רדיו מכל העולם בשידור חי ב־Mega Radio. חפשו תחנות לפי מדינה או סגנון ותיהנו ממוזיקה, חדשות, ספורט ותוכניות אירוח.',
    hero: 'רדיו חי בחינם מכל העולם',
  },
};

// Old translation rows also contain the retired 60,000-station claim.
export function firstCatalogDescription(...values: (string | undefined)[]): string | undefined {
  return values.map(value => value?.trim()).find(value =>
    value && !/(?:^|\D)(?:60[.,،٬\s]?000|٦٠[٬\s]?٠٠٠|६०[,\s]?०००|6[万萬만])(?=\D|$)/u.test(value));
}

export function getHomeSeoTemplate(language: string): HomeSeoEntry {
  return HOME_SEO_TEMPLATES[language] || HOME_SEO_TEMPLATES.en;
}

/** Brand homepage metadata once, without shortening meaningful custom copy. */
export function buildHomeSeoTitle(language: string, rawTitle?: string): string {
  let title = rawTitle?.trim() || '';
  // Only recognize the exact Latin brand at separated edges, not in prose.
  title = title.replace(/(?:\s*\|\s*Mega\s+Radio)+\s*$/i, '').trim();
  const prefix = /^Mega\s+Radio\s*(?:[:\uFF1A|]|\s[-–—])\s*/i;
  while (prefix.test(title)) title = title.replace(prefix, '').trim();
  if (/^Mega\s+Radio$/i.test(title)) title = '';
  return `${title || getHomeSeoTemplate(language).title} | Mega Radio`;
}

/**
 * DB keys take precedence (admin override) when present in the requested
 * language; else the per-language template; else the English template.
 * Returns `{ title, description, hero }` with a single brand suffix on `title`.
 */
export function buildHomeSeo(
  language: string,
  dbTranslations?: Record<string, string>,
): { title: string; description: string; hero: string } {
  const tpl = getHomeSeoTemplate(language);
  const dbTitle =
    dbTranslations?.['meta_title']?.trim() ||
    dbTranslations?.['hero_worlds_best_radio']?.trim();
  const dbDescription = firstCatalogDescription(dbTranslations?.meta_description, dbTranslations?.home_page_description);
  const dbHero = dbTranslations?.['hero_worlds_best_radio']?.trim();

  let description = dbDescription || tpl.description;
  if (description.length > 160) {
    const cutoff = description.lastIndexOf(' ', 157);
    description =
      cutoff > 110 ? description.slice(0, cutoff) + '…' : description.slice(0, 157) + '…';
  }

  return {
    title: buildHomeSeoTitle(language, dbTitle),
    description,
    hero: dbHero || tpl.hero,
  };
}
