import { isBlogLocale, wasBlogArticle } from './blog/manifest';
import { getRetiredLocaleFromPath } from './seo-config';
import { COUNTRY_TO_LANGUAGE, SEO_LANGUAGES } from './seo-config';
import { URL_TRANSLATIONS } from './url-translations';

// Keep translations as historical aliases. An identical station or genre slug
// belongs to a different namespace and must continue to resolve normally.
const prefixes = new Set([...SEO_LANGUAGES.map((l) => l.code), ...Object.keys(COUNTRY_TO_LANGUAGE)]);
const roots = new Set(['search', 'recommendations']);
for (const locale of Object.values(URL_TRANSLATIONS)) {
  for (const key of ['search', 'recommendations']) {
    if (locale[key]) roots.add(locale[key].toLowerCase());
  }
}

// Handle only URLs that actually had an edition. Other locale/slug
// combinations must still resolve to a genuine 404.
export function isWithdrawnBlogPath(path: string) {
  const match = /^\/(?:([a-z]{2})\/)?blog\/([^/?#]+)\/?$/.exec(path.split(/[?#]/, 1)[0]);
  if (!match) return false;
  const locale = !match[1] || getRetiredLocaleFromPath(path) ? 'en' : match[1];
  try {
    return isBlogLocale(locale) && wasBlogArticle(decodeURIComponent(match[2]), locale);
  } catch {
    return false;
  }
}

export function isRetiredDiscoveryPage(path: string) {
  if (isWithdrawnBlogPath(path)) return true;
  const match = /^\/(?:([a-z]{2})\/)?([^/?#]+)\/?$/i.exec(path.split(/[?#]/, 1)[0]);
  if (!match || (match[1] && !prefixes.has(match[1].toLowerCase()))) return false;
  try {
    return roots.has(decodeURIComponent(match[2]).toLowerCase());
  } catch {
    return false;
  }
}

// Only values from this dictionary enter the static HTTP error document.
// Never reflect the original URL, query string or a provider's station title.
const removedCopy = {
  en: ['This page has been removed', 'Find your favourite stations and explore new genres on the home page.', 'Back to home'],
  tr: ['Bu sayfa kaldırıldı', 'Ana sayfadan sevdiğin radyolara ulaşabilir, yeni türler keşfedebilirsin.', 'Ana sayfaya dön'],
  de: ['Diese Seite wurde entfernt', 'Auf der Startseite findest du deine Lieblingssender und kannst neue Genres entdecken.', 'Zur Startseite'],
  es: ['Esta página se ha eliminado', 'Encuentra tus emisoras favoritas y descubre nuevos géneros en la página de inicio.', 'Volver al inicio'],
  fr: ['Cette page a été supprimée', 'Retrouvez vos radios préférées et découvrez de nouveaux genres sur la page d’accueil.', 'Retour à l’accueil'],
  it: ['Questa pagina è stata rimossa', 'Trova le tue radio preferite e scopri nuovi generi nella pagina iniziale.', 'Torna alla home'],
  pt: ['Esta página foi removida', 'Encontre suas rádios favoritas e descubra novos gêneros na página inicial.', 'Voltar ao início'],
  ru: ['Эта страница удалена', 'На главной странице вы найдёте любимые радиостанции и откроете для себя новые жанры.', 'На главную'],
  ar: ['تمت إزالة هذه الصفحة', 'اعثر على محطاتك المفضلة واكتشف أنواعًا موسيقية جديدة على الصفحة الرئيسية.', 'العودة إلى الصفحة الرئيسية'],
  he: ['הדף הזה הוסר', 'בדף הבית אפשר למצוא את תחנות הרדיו האהובות עליך ולגלות סגנונות חדשים.', 'חזרה לדף הבית'],
  hi: ['यह पेज हटा दिया गया है', 'होम पेज पर अपने पसंदीदा रेडियो स्टेशन ढूँढें और संगीत की नई शैलियाँ खोजें।', 'होम पेज पर लौटें'],
  zh: ['此页面已移除', '返回首页，查找喜欢的电台，探索更多音乐类型。', '返回首页'],
  ja: ['このページは削除されました', 'ホームでお気に入りのラジオ局を探したり、新しいジャンルを見つけたりできます。', 'ホームに戻る'],
  ko: ['이 페이지는 삭제되었습니다', '홈에서 즐겨 듣는 방송국을 찾고 새로운 장르를 만나 보세요.', '홈으로 돌아가기'],
} as const;

const notFoundTitles: Record<keyof typeof removedCopy, string> = {
  en: 'Page not found', tr: 'Sayfa bulunamadı', de: 'Seite nicht gefunden',
  es: 'Página no encontrada', fr: 'Page introuvable', it: 'Pagina non trovata',
  pt: 'Página não encontrada', ru: 'Страница не найдена', ar: 'الصفحة غير موجودة',
  he: 'הדף לא נמצא', hi: 'पेज नहीं मिला', zh: '未找到页面', ja: 'ページが見つかりません', ko: '페이지를 찾을 수 없습니다',
};

export function removedPageCopy(path: string, status: 404 | 410 = 410) {
  const prefix = /^\/([a-z]{2})\//i.exec(path)?.[1].toLowerCase();
  const lang = prefix && Object.hasOwn(removedCopy, prefix) ? prefix as keyof typeof removedCopy : 'en';
  const [removedTitle, description, back] = removedCopy[lang];
  const title = status === 404 ? notFoundTitles[lang] : removedTitle;
  return { lang, dir: lang === 'ar' || lang === 'he' ? 'rtl' : 'ltr', title, description, back, home: `/${lang}` };
}
