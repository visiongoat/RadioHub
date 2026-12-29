// Likes count toward discovery. The separate heart saves a station to favorites.
const copy: Record<string, [unit: string, hint: string, singular?: string]> = {
  tr: ['beğeni', 'Beğeniler bu radyonun keşfedilmesine yardımcı olur.'],
  en: ['likes', 'Likes help other listeners discover this station.', 'like'],
  de: ['Likes', 'Likes helfen anderen, diesen Sender zu entdecken.', 'Like'],
  ar: ['إعجاب', 'تساعد الإعجابات المستمعين على اكتشاف هذه المحطة.'],
  es: ['Me gusta', 'Los Me gusta ayudan a otras personas a descubrir esta emisora.'],
  fr: ['J’aime', 'Les mentions J’aime aident à faire découvrir cette station.'],
  he: ['לייקים', 'לייקים עוזרים למאזינים אחרים לגלות את התחנה הזו.', 'לייק'],
  hi: ['लाइक', 'लाइक से दूसरे श्रोताओं को यह स्टेशन खोजने में मदद मिलती है।'],
  it: ['Mi piace', 'I Mi piace aiutano altri ascoltatori a scoprire questa radio.'],
  ja: ['いいね', 'いいねすると、他のリスナーがこの局を見つけやすくなります。'],
  ko: ['좋아요', '좋아요는 다른 청취자가 이 방송국을 발견하는 데 도움이 됩니다.'],
  pt: ['curtidas', 'As curtidas ajudam outros ouvintes a descobrir esta estação.', 'curtida'],
  ru: ['лайков', 'Отметки «Нравится» помогают другим слушателям найти эту станцию.', 'лайк'],
  zh: ['赞', '点赞可以帮助其他听众发现这个电台。'],
};

export function stationVoteLabels(language: string, count: number) {
  const locale = Object.hasOwn(copy, language) ? language : 'en';
  const [plural, hint, singular] = copy[locale];
  const rule = new Intl.PluralRules(locale).select(count);
  let unit = rule === 'one' && singular ? singular : plural;
  if (locale === 'ru' && rule === 'few') unit = 'лайка';
  if (locale === 'ar' && rule === 'few') unit = 'إعجابات';
  const number = count.toLocaleString(locale);
  return { number, unit, hint };
}
