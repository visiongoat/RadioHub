export interface HomeSeoEntry {
  /** Complete localized title phrase, without the brand suffix. */
  title: string;
  /** Complete, localized description of the platform. */
  description: string;
  /** Bare localized hero phrase used as the page <h1>. */
  hero: string;
}

export const HOME_SEO_TEMPLATES: Record<string, HomeSeoEntry> = {
  en: {
    title: 'Live Radio, Chat & Games',
    description:
      'Listen to live radio from around the world, chat with other listeners and play Okey with friends on Mega Radio.',
    hero: 'Free Live Radio from Around the World',
  },
  es: {
    title: 'Radio en vivo, chat y juegos',
    description:
      'Escucha en directo emisoras de todo el mundo, charla con otros oyentes y juega al Okey con tus amigos en Mega Radio.',
    hero: 'Radio en Vivo Gratis de Todo el Mundo',
  },
  fr: {
    title: 'Radio en direct, chat et jeux',
    description:
      'Écoutez les radios du monde entier en direct, discutez avec les autres auditeurs et jouez à l’Okey entre amis sur Mega Radio.',
    hero: 'Radio en Direct Gratuite du Monde Entier',
  },
  de: {
    title: 'Live-Radio, Chat und Spiele',
    description:
      'Höre Radiosender aus aller Welt live, chatte mit anderen Hörern und spiele mit Freunden Okey auf Mega Radio.',
    hero: 'Kostenloses Live-Radio aus aller Welt',
  },
  pt: {
    title: 'Rádio ao vivo, bate-papo e jogos',
    description:
      'Ouça rádios do mundo todo ao vivo, converse com outros ouvintes e jogue Okey com seus amigos na Mega Radio.',
    hero: 'Rádio ao Vivo Grátis do Mundo Todo',
  },
  it: {
    title: 'Radio in diretta, chat e giochi',
    description:
      'Ascolta in diretta le radio di tutto il mondo, chatta con gli altri ascoltatori e gioca a Okey con gli amici su Mega Radio.',
    hero: 'Radio in Diretta Gratis da Tutto il Mondo',
  },
  ru: {
    title: 'Радио в прямом эфире, чат и игры',
    description:
      'Слушайте радиостанции со всего мира, общайтесь в чате с другими слушателями и играйте в Okey с друзьями на Mega Radio.',
    hero: 'Бесплатное живое радио со всего мира',
  },
  ar: {
    title: 'راديو مباشر ودردشة وألعاب',
    description:
      'استمع إلى محطات إذاعية من حول العالم وتحدث مع مستمعين آخرين والعب أوكي مع أصدقائك على Mega Radio.',
    hero: 'راديو مباشر مجاني من حول العالم',
  },
  zh: {
    title: '在线电台直播、聊天与游戏',
    description:
      '在 Mega Radio 收听世界各地的电台直播，与收听同一节目的听众聊天，还能和朋友一起玩 Okey。',
    hero: '来自世界各地的免费在线直播电台',
  },
  tr: {
    title: 'Canlı Radyo, Sohbet ve Oyunlar',
    description:
      'Dünyanın dört bir yanından canlı radyo dinle, aynı yayını dinleyenlerle sohbet et ve arkadaşlarınla Okey oyna.',
    hero: 'Dünyanın Her Yerinden Ücretsiz Canlı Radyo',
  },
  ja: {
    title: 'ラジオの生放送・チャット・ゲーム',
    description:
      'Mega Radio で世界中のラジオを聴きながら、同じ番組のリスナーとチャットしたり、友達と Okey を楽しんだりできます。',
    hero: '世界中の無料ライブラジオ',
  },
  ko: {
    title: '실시간 라디오, 채팅과 게임',
    description:
      'Mega Radio에서 전 세계 라디오를 실시간으로 들으며 같은 방송을 듣는 사람들과 채팅하고 친구들과 Okey를 즐겨 보세요.',
    hero: '전 세계 무료 실시간 라디오',
  },
  hi: {
    title: 'लाइव रेडियो, चैट और गेम',
    description:
      'Mega Radio पर दुनिया भर के रेडियो स्टेशन लाइव सुनें, दूसरे श्रोताओं से चैट करें और दोस्तों के साथ Okey खेलें।',
    hero: 'दुनिया भर से मुफ्त लाइव रेडियो',
  },
  he: {
    title: 'רדיו בשידור חי, צ׳אט ומשחקים',
    description:
      'האזינו לתחנות רדיו מכל העולם, שוחחו עם מאזינים אחרים ושחקו Okey עם חברים ב־Mega Radio.',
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

// These exact legacy UI labels are still delivered by the translation API.
// Preserve custom titles from older installations without reviving the seeds.
const legacyHomeLabels = new Set([
  'راديو مباشر مجانًا عبر الإنترنت',
  'Kostenlos Radio online hören',
  'Free Live Radio Online',
  'Radio en vivo gratis online',
  'Radio en direct gratuite',
  'רדיו חי בחינם באינטרנט',
  'मुफ़्त ऑनलाइन लाइव रेडियो',
  'Radio online gratis in diretta',
  '無料で聴くインターネットラジオ',
  '무료 실시간 온라인 라디오',
  'Rádio ao vivo grátis online',
  'Бесплатное радио онлайн',
  'Ücretsiz Canlı Radyo Dinle',
  '免费在线收听直播电台',
]);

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
  const dbHero = dbTranslations?.hero_worlds_best_radio?.trim();
  const customHero = dbHero && !legacyHomeLabels.has(dbHero) && !/\b120\b/u.test(dbHero) ? dbHero : undefined;
  const dbTitle = dbTranslations?.meta_title?.trim() || customHero;
  const dbDescription = firstCatalogDescription(dbTranslations?.meta_description, dbTranslations?.home_page_description);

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
