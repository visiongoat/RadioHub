import { firstCatalogDescription } from './home-seo-templates';
/**
 * Multilingual SEO templates for the "community" surface pages — the
 * Users community page (`/xx/users`), the personalised Recommendations
 * page (`/xx/recommendations`) and the global Stations directory
 * (`/xx/stations`).
 *
 * 2026-05-12 SEO audit prompted this template:
 *   • `/tr/kullanicilar` and `/tr/tavsiyeler` were both rendering the
 *     hardcoded English `<title>` "Mega Radio - Listen to Free Live
 *     Radio Online" because seo-renderer.ts had no `pageType` branch
 *     for them — they fell through to the home page bucket and reused
 *     `meta_title`, producing duplicate-title audit errors across every
 *     locale.
 *   • `/tr/istasyon` produced a duplicate `<meta description>` with
 *     `/tr` for the same reason — the `stations` bucket relied entirely
 *     on the DB key `stations_page_description`, which is empty for
 *     most non-English locales, so the home description leaked through.
 *
 * This template gives every locale a distinct, idiomatic title and
 * description for all three pages with English as the structural
 * fallback. Mirrors STATIC_PAGE_SEO_TEMPLATES exactly so future
 * additions stay consistent. Used by:
 *   - artifacts/api-server/src/seo-renderer.ts (`pageType === 'users' |
 *     'recommendations' | 'stations'` branches in
 *     `generateEnhancedSeoTags`).
 *
 * Database translation keys take precedence when present in the
 * requested language — otherwise we'd serve a Turkish page with an
 * English `<title>`.
 *   - users:           `users_page_title`,           `users_page_description`
 *   - recommendations: `recommendations_page_title`, `recommendations_page_description`
 *   - stations:        `stations_page_title`,        `stations_page_description`
 *
 * Descriptions kept under ~155 chars (Bing META DESCRIPTION LENGTH
 * RULE), titles under ~70 chars where possible.
 */

export interface CommunityPageSeoEntry {
  title: string;
  description: string;
  keywords?: string;
}

export interface CommunityPageSeoTemplate {
  users: CommunityPageSeoEntry;
  recommendations: CommunityPageSeoEntry;
  stations: CommunityPageSeoEntry;
}

export type CommunityPageKind = 'users' | 'recommendations' | 'stations';

// All 57 supported languages with idiomatic native phrasing for the
// languages where we have native-speaker review (top ~25 by audience
// share); the rest extend the English template so we never serve a
// blank title — they will be replaced by translated entries as native
// review lands. Any language not present here falls back to English
// via getCommunityPageSeoTemplate().
export const COMMUNITY_PAGE_SEO_TEMPLATES: Record<string, CommunityPageSeoTemplate> = {
  en: {
    users: {
      title: 'Listener Community | Mega Radio',
      description: 'Find other listeners, follow their profiles and discover new stations through the favorites they share.',
    },
    recommendations: {
      title: 'For You — Personalised Live Radio Recommendations | Mega Radio',
      description: 'Personalised live radio picks based on the stations you love. Discover new music, news and talk radio from 60,000+ stations on Mega Radio.',
      keywords: 'personalised radio, radio recommendations, for you radio, custom radio picks, mega radio for you',
    },
    stations: {
      title: 'All Radio Stations | Mega Radio',
      description: 'Browse the Mega Radio directory by country and genre. Find local stations and listen to music, news and sports from around the world.',
      keywords: 'all radio stations, online radio directory, live radio stations, free radio stations, internet radio',
    },
  },
  tr: {
    users: {
      title: 'Dinleyici Topluluğu | Mega Radio',
      description: 'Mega Radio’da diğer dinleyicileri bul, profillerini takip et ve paylaştıkları favorilerden yeni radyolar keşfet.',
    },
    recommendations: {
      title: 'Sizin İçin — Kişiselleştirilmiş Canlı Radyo Önerileri | Mega Radio',
      description: 'Sevdiğiniz istasyonlara göre kişiselleştirilmiş canlı radyo önerileri. 60.000+ istasyondan yeni müzik, haber ve sohbet radyosu keşfedin.',
      keywords: 'kişiselleştirilmiş radyo, radyo önerileri, sizin için radyo, özel radyo seçimleri, mega radio öneri',
    },
    stations: {
      title: 'Tüm Radyo İstasyonları | Mega Radio',
      description: 'Mega Radio dizininde canlı radyoları ülkeye ve türe göre keşfedin. Yerel istasyonları bulun, dünyadan müzik, haber ve spor yayınlarını dinleyin.',
      keywords: 'tüm radyo istasyonları, online radyo dizini, canlı radyo istasyonları, ücretsiz radyo, internet radyosu',
    },
  },
  es: {
    users: {
      title: 'Comunidad de oyentes | Mega Radio',
      description: 'Encuentra a otros oyentes, sigue sus perfiles y descubre emisoras entre los favoritos que comparten.',
    },
    recommendations: {
      title: 'Para Ti — Recomendaciones Personalizadas de Radio en Vivo | Mega Radio',
      description: 'Recomendaciones de radio en vivo basadas en las emisoras que te gustan. Descubre nueva música, noticias y radio hablada en 60.000+ emisoras.',
      keywords: 'radio personalizada, recomendaciones de radio, radio para ti, selecciones a medida, mega radio para ti',
    },
    stations: {
      title: 'Todas las emisoras | Mega Radio',
      description: 'Explora las emisoras de Mega Radio por país y género. Encuentra radios locales y escucha música, noticias y deportes de todo el mundo.',
      keywords: 'todas las emisoras, directorio radio online, emisoras en vivo, radio gratis, radio por internet',
    },
  },
  fr: {
    users: {
      title: 'Communauté des auditeurs | Mega Radio',
      description: 'Retrouvez d’autres auditeurs, suivez leurs profils et découvrez de nouvelles radios parmi les favoris qu’ils partagent.',
    },
    recommendations: {
      title: 'Pour Vous — Recommandations de Radio Personnalisées | Mega Radio',
      description: 'Sélections de radio en direct personnalisées selon vos stations préférées. Découvrez nouvelle musique, infos et radios parlées sur 60 000+ stations.',
      keywords: 'radio personnalisée, recommandations radio, radio pour vous, sélections sur mesure, mega radio pour vous',
    },
    stations: {
      title: 'Toutes les stations de radio | Mega Radio',
      description: 'Parcourez les radios de Mega Radio par pays et par genre. Retrouvez les radios locales, la musique et les actualités du monde entier.',
      keywords: 'toutes stations radio, annuaire radio en ligne, stations radio en direct, radio gratuite, radio internet',
    },
  },
  de: {
    users: {
      title: 'Radio-Community | Mega Radio',
      description: 'Finde andere Hörer, folge ihren Profilen und entdecke neue Radiosender in ihren öffentlichen Favoriten.',
    },
    recommendations: {
      title: 'Für Sie — Personalisierte Live-Radio-Empfehlungen | Mega Radio',
      description: 'Personalisierte Live-Radio-Empfehlungen basierend auf deinen Lieblingssendern. Entdecke neue Musik, Nachrichten und Talk-Radio auf 60.000+ Sendern.',
      keywords: 'personalisiertes radio, radio empfehlungen, radio für sie, persönliche radio auswahl, mega radio für sie',
    },
    stations: {
      title: 'Alle Radiosender | Mega Radio',
      description: 'Durchsuche das Verzeichnis von Mega Radio nach Land und Genre. Finde lokale Sender und höre Musik, Nachrichten und Sport aus aller Welt.',
      keywords: 'alle radiosender, online radio verzeichnis, live radiosender, kostenloses radio, internetradio',
    },
  },
  it: {
    users: {
      title: 'Community degli ascoltatori | Mega Radio',
      description: 'Cerca altri ascoltatori, segui i loro profili e scopri nuove stazioni tra le radio preferite che condividono.',
    },
    recommendations: {
      title: 'Per Te — Consigli Radio Personalizzati in Diretta | Mega Radio',
      description: 'Consigli radio in diretta personalizzati in base alle stazioni che ami. Scopri musica, news e talk radio da 60.000+ stazioni su Mega Radio.',
      keywords: 'radio personalizzata, consigli radio, radio per te, selezioni su misura, mega radio per te',
    },
    stations: {
      title: 'Tutte le stazioni radio | Mega Radio',
      description: 'Sfoglia le radio su Mega Radio per paese e genere. Trova emittenti locali e ascolta musica, notizie e sport da tutto il mondo.',
      keywords: 'tutte stazioni radio, directory radio online, radio dal vivo, radio gratis, radio internet',
    },
  },
  pt: {
    users: {
      title: 'Comunidade de ouvintes | Mega Radio',
      description: 'Encontre outros ouvintes, siga seus perfis e descubra novas rádios entre as favoritas que eles compartilham.',
    },
    recommendations: {
      title: 'Para Você — Recomendações Personalizadas de Rádio Ao Vivo | Mega Radio',
      description: 'Recomendações de rádio ao vivo baseadas nas estações que você ama. Descubra nova música, notícias e rádio talk em 60.000+ estações.',
      keywords: 'rádio personalizada, recomendações de rádio, rádio para você, seleções sob medida, mega radio para você',
    },
    stations: {
      title: 'Todas as estações de rádio | Mega Radio',
      description: 'Explore as rádios da Mega Radio por país e gênero. Encontre estações locais e ouça música, notícias e esportes do mundo inteiro.',
      keywords: 'todas estações rádio, diretório rádio online, rádio ao vivo, rádio grátis, rádio internet',
    },
  },
  ru: {
    users: {
      title: 'Сообщество слушателей | Mega Radio',
      description: 'Находите слушателей, подписывайтесь на их профили и открывайте для себя новые станции в открытых списках избранного.',
    },
    recommendations: {
      title: 'Для Вас — Персональные Рекомендации Радио в Эфире | Mega Radio',
      description: 'Персональные подборки радио в прямом эфире на основе любимых станций. Открывайте новую музыку, новости и ток-радио из 60 000+ станций.',
      keywords: 'персональное радио, рекомендации радио, радио для вас, индивидуальные подборки, mega radio для вас',
    },
    stations: {
      title: 'Все радиостанции | Mega Radio',
      description: 'Ищите радиостанции в каталоге Mega Radio по стране и жанру. Слушайте местное радио, музыку, новости и спортивные передачи со всего мира.',
      keywords: 'все радиостанции, онлайн радио каталог, прямой эфир радио, бесплатное радио, интернет радио',
    },
  },
  ar: {
    users: {
      title: 'مجتمع المستمعين | Mega Radio',
      description: 'ابحث عن مستمعين آخرين وتابع حساباتهم واكتشف محطات إذاعية جديدة من قوائم المفضلة التي يشاركونها.',
    },
    recommendations: {
      title: 'لك — توصيات راديو مباشرة مخصصة | Mega Radio',
      description: 'توصيات راديو مباشرة مخصصة بناءً على المحطات التي تحبها. اكتشف موسيقى وأخبارًا وبرامج حوارية جديدة من أكثر من 60,000 محطة.',
      keywords: 'راديو مخصص, توصيات راديو, راديو لك, اختيارات مخصصة, ميجا راديو لك',
    },
    stations: {
      title: 'جميع محطات الراديو | Mega Radio',
      description: 'تصفّح دليل Mega Radio حسب البلد والنوع. اكتشف محطات محلية واستمع إلى الموسيقى والأخبار والرياضة من حول العالم.',
      keywords: 'جميع محطات الراديو, دليل راديو إنترنت, راديو مباشر, راديو مجاني, راديو إنترنت',
    },
  },
  zh: {
    users: {
      title: '听众社区 | Mega Radio',
      description: '在 Mega Radio 查找并关注其他听众，从他们公开分享的收藏列表中发现新电台。',
    },
    recommendations: {
      title: '为你推荐 — 个性化现场广播推荐 | Mega Radio',
      description: '基于你喜欢的电台为你推荐现场广播。从 60,000+ 电台中发现新音乐、新闻和谈话电台。',
      keywords: '个性化电台, 电台推荐, 为你推荐, 定制电台精选, mega radio 为你推荐',
    },
    stations: {
      title: '全部电台 | Mega Radio',
      description: '按国家和类型浏览 Mega Radio 电台目录，查找本地电台，收听世界各地的音乐、新闻和体育节目。',
      keywords: '全部电台, 在线电台目录, 现场电台, 免费电台, 网络电台',
    },
  },
  ja: {
    users: {
      title: 'リスナーコミュニティ | Mega Radio',
      description: '気になるリスナーを探してフォローし、公開されているお気に入りリストから新しいラジオ局を見つけましょう。',
    },
    recommendations: {
      title: 'あなたへのおすすめ — パーソナライズされたライブラジオ | Mega Radio',
      description: 'お気に入りの局に基づくパーソナライズされたライブラジオの提案。60,000以上の局から新しい音楽、ニュース、トークを発見。',
      keywords: 'パーソナライズラジオ, ラジオおすすめ, あなたへのラジオ, カスタムラジオ, mega radio おすすめ',
    },
    stations: {
      title: 'すべてのラジオ局 | Mega Radio',
      description: 'Mega Radio の一覧から国やジャンルでラジオ局を探せます。地元の放送局や世界各地の音楽、ニュース、スポーツ番組をお楽しみください。',
      keywords: 'すべてのラジオ局, オンラインラジオディレクトリ, ライブラジオ, 無料ラジオ, インターネットラジオ',
    },
  },
  ko: {
    users: {
      title: '청취자 커뮤니티 | Mega Radio',
      description: '다른 청취자를 찾아 팔로우하고 공개된 즐겨찾기 목록에서 새로운 라디오 방송국을 발견해 보세요.',
    },
    recommendations: {
      title: '당신을 위한 추천 — 맞춤형 라이브 라디오 | Mega Radio',
      description: '좋아하는 방송국 기반 맞춤형 라이브 라디오 추천. 60,000+ 방송국에서 새로운 음악, 뉴스, 토크 라디오를 발견하세요.',
      keywords: '맞춤형 라디오, 라디오 추천, 당신을 위한 라디오, 맞춤 라디오 선택, mega radio 추천',
    },
    stations: {
      title: '모든 라디오 방송국 | Mega Radio',
      description: 'Mega Radio에서 국가와 장르별로 방송국을 찾아보세요. 지역 방송부터 전 세계의 음악, 뉴스, 스포츠 프로그램까지 실시간으로 들을 수 있습니다.',
      keywords: '모든 라디오 방송국, 온라인 라디오 디렉터리, 라이브 라디오, 무료 라디오, 인터넷 라디오',
    },
  },
  nl: {
    users: {
      title: 'Mega Radio Gemeenschap — Ontdek Luisteraars en Curatoren',
      description: 'Word lid van de Mega Radio-gemeenschap: ontdek luisteraars, volg curatoren en verken hun favoriete live radiostations uit 120+ landen.',
      keywords: 'radio gemeenschap, radio luisteraars, mega radio gebruikers, sociale radio, curatoren volgen',
    },
    recommendations: {
      title: 'Voor Jou — Persoonlijke Live Radio Aanbevelingen | Mega Radio',
      description: 'Persoonlijke live radio-aanbevelingen op basis van je favoriete stations. Ontdek nieuwe muziek, nieuws en talkradio op 60.000+ stations.',
      keywords: 'persoonlijke radio, radio aanbevelingen, radio voor jou, op maat radio, mega radio voor jou',
    },
    stations: {
      title: 'Alle Radiostations — Blader door 60.000+ Live Stations | Mega Radio',
      description: 'Blader door de volledige Mega Radio-directory met 60.000+ gratis live radiostations uit 120+ landen. Filter op genre, land en taal.',
      keywords: 'alle radiostations, online radio directory, live radiostations, gratis radio, internetradio',
    },
  },
  pl: {
    users: {
      title: 'Społeczność Mega Radio — Odkrywaj Słuchaczy i Kuratorów',
      description: 'Dołącz do społeczności Mega Radio: odkrywaj słuchaczy, obserwuj kuratorów i poznawaj ulubione stacje radia na żywo z 120+ krajów.',
      keywords: 'społeczność radia, słuchacze radia, użytkownicy mega radio, społeczne radio, obserwuj kuratorów',
    },
    recommendations: {
      title: 'Dla Ciebie — Spersonalizowane Rekomendacje Radia Na Żywo | Mega Radio',
      description: 'Spersonalizowane rekomendacje radia na żywo na podstawie ulubionych stacji. Odkrywaj nową muzykę, wiadomości i radio talk w 60 000+ stacjach.',
      keywords: 'spersonalizowane radio, rekomendacje radia, radio dla ciebie, dopasowane wybory, mega radio dla ciebie',
    },
    stations: {
      title: 'Wszystkie Stacje Radiowe — Przeglądaj 60 000+ Stacji Na Żywo | Mega Radio',
      description: 'Przeglądaj pełny katalog Mega Radio: 60 000+ darmowych stacji radiowych na żywo z 120+ krajów. Filtruj według gatunku, kraju i języka.',
      keywords: 'wszystkie stacje radiowe, katalog radia online, radio na żywo, darmowe radio, radio internetowe',
    },
  },
  hi: {
    users: {
      title: 'श्रोताओं का समुदाय | Mega Radio',
      description: 'दूसरे श्रोताओं को खोजें, उनकी प्रोफ़ाइल फ़ॉलो करें और उनकी साझा की गई पसंदीदा सूची से नए रेडियो स्टेशन ढूँढें।',
    },
    recommendations: {
      title: 'आपके लिए — व्यक्तिगत लाइव रेडियो सुझाव | Mega Radio',
      description: 'आपके पसंदीदा स्टेशनों के आधार पर व्यक्तिगत लाइव रेडियो सुझाव। 60,000+ स्टेशनों से नया संगीत, समाचार और टॉक रेडियो खोजें।',
      keywords: 'व्यक्तिगत रेडियो, रेडियो सुझाव, आपके लिए रेडियो, कस्टम रेडियो, mega radio आपके लिए',
    },
    stations: {
      title: 'सभी रेडियो स्टेशन | Mega Radio',
      description: 'Mega Radio की सूची में देश और शैली के अनुसार रेडियो स्टेशन खोजें। स्थानीय रेडियो के साथ दुनिया भर का संगीत, समाचार और खेल सुनें।',
      keywords: 'सभी रेडियो स्टेशन, ऑनलाइन रेडियो डायरेक्टरी, लाइव रेडियो, मुफ़्त रेडियो, इंटरनेट रेडियो',
    },
  },
  id: {
    users: {
      title: 'Komunitas Mega Radio — Temukan Pendengar dan Kurator',
      description: 'Bergabunglah dengan komunitas Mega Radio: temukan pendengar, ikuti kurator, dan jelajahi stasiun radio langsung favorit dari 120+ negara.',
      keywords: 'komunitas radio, pendengar radio, pengguna mega radio, radio sosial, ikuti kurator',
    },
    recommendations: {
      title: 'Untuk Kamu — Rekomendasi Radio Langsung yang Dipersonalisasi | Mega Radio',
      description: 'Rekomendasi radio langsung yang dipersonalisasi berdasarkan stasiun favorit. Temukan musik, berita, dan radio bincang baru di 60.000+ stasiun.',
      keywords: 'radio personal, rekomendasi radio, radio untuk kamu, pilihan kustom, mega radio untuk kamu',
    },
    stations: {
      title: 'Semua Stasiun Radio — Telusuri 60.000+ Stasiun Langsung | Mega Radio',
      description: 'Telusuri direktori lengkap Mega Radio dengan 60.000+ stasiun radio langsung gratis dari 120+ negara. Filter berdasarkan genre, negara, dan bahasa.',
      keywords: 'semua stasiun radio, direktori radio online, radio langsung, radio gratis, radio internet',
    },
  },
  vi: {
    users: {
      title: 'Cộng Đồng Mega Radio — Khám Phá Người Nghe và Người Tuyển Chọn',
      description: 'Tham gia cộng đồng Mega Radio: khám phá người nghe, theo dõi người tuyển chọn và khám phá các đài phát thanh trực tiếp yêu thích từ hơn 120 quốc gia.',
      keywords: 'cộng đồng radio, người nghe radio, người dùng mega radio, radio xã hội, theo dõi người tuyển chọn',
    },
    recommendations: {
      title: 'Dành Cho Bạn — Đề Xuất Radio Trực Tiếp Cá Nhân Hóa | Mega Radio',
      description: 'Đề xuất radio trực tiếp cá nhân hóa dựa trên các đài bạn yêu thích. Khám phá nhạc mới, tin tức và radio trò chuyện từ hơn 60.000 đài.',
      keywords: 'radio cá nhân hóa, đề xuất radio, radio cho bạn, lựa chọn tùy chỉnh, mega radio cho bạn',
    },
    stations: {
      title: 'Tất Cả Đài Radio — Duyệt Hơn 60.000 Đài Trực Tiếp | Mega Radio',
      description: 'Duyệt thư mục đầy đủ của Mega Radio với hơn 60.000 đài radio trực tiếp miễn phí từ hơn 120 quốc gia. Lọc theo thể loại, quốc gia và ngôn ngữ.',
      keywords: 'tất cả đài radio, thư mục radio trực tuyến, radio trực tiếp, radio miễn phí, radio internet',
    },
  },
  th: {
    users: {
      title: 'ชุมชน Mega Radio — ค้นพบผู้ฟังและผู้คัดสรร',
      description: 'เข้าร่วมชุมชน Mega Radio: ค้นพบผู้ฟัง ติดตามผู้คัดสรร และสำรวจสถานีวิทยุสดที่พวกเขาชื่นชอบจากกว่า 120 ประเทศ',
      keywords: 'ชุมชนวิทยุ, ผู้ฟังวิทยุ, ผู้ใช้ mega radio, วิทยุสังคม, ติดตามผู้คัดสรร',
    },
    recommendations: {
      title: 'สำหรับคุณ — คำแนะนำวิทยุสดส่วนบุคคล | Mega Radio',
      description: 'คำแนะนำวิทยุสดส่วนบุคคลตามสถานีที่คุณชื่นชอบ ค้นพบเพลง ข่าว และวิทยุพูดคุยใหม่จากกว่า 60,000 สถานี',
      keywords: 'วิทยุส่วนบุคคล, คำแนะนำวิทยุ, วิทยุสำหรับคุณ, ตัวเลือกที่ปรับแต่ง, mega radio สำหรับคุณ',
    },
    stations: {
      title: 'สถานีวิทยุทั้งหมด — เลือกดู 60,000+ สถานีสด | Mega Radio',
      description: 'เลือกดูไดเรกทอรีทั้งหมดของ Mega Radio ที่มีสถานีวิทยุสดฟรีกว่า 60,000 สถานีจาก 120+ ประเทศ กรองตามแนวเพลง ประเทศ และภาษา',
      keywords: 'สถานีวิทยุทั้งหมด, ไดเรกทอรีวิทยุออนไลน์, วิทยุสด, วิทยุฟรี, วิทยุอินเทอร์เน็ต',
    },
  },
  el: {
    users: {
      title: 'Κοινότητα Mega Radio — Ανακαλύψτε Ακροατές και Επιμελητές',
      description: 'Συμμετάσχετε στην κοινότητα Mega Radio: ανακαλύψτε ακροατές, ακολουθήστε επιμελητές και εξερευνήστε αγαπημένους ζωντανούς σταθμούς από 120+ χώρες.',
      keywords: 'κοινότητα ραδιοφώνου, ακροατές ραδιοφώνου, χρήστες mega radio, κοινωνικό ραδιόφωνο, παρακολούθηση επιμελητών',
    },
    recommendations: {
      title: 'Για Εσάς — Εξατομικευμένες Προτάσεις Ζωντανού Ραδιοφώνου | Mega Radio',
      description: 'Εξατομικευμένες προτάσεις ζωντανού ραδιοφώνου με βάση τους αγαπημένους σας σταθμούς. Ανακαλύψτε νέα μουσική, ειδήσεις και talk radio από 60.000+ σταθμούς.',
      keywords: 'εξατομικευμένο ραδιόφωνο, προτάσεις ραδιοφώνου, ραδιόφωνο για εσάς, προσαρμοσμένες επιλογές, mega radio για εσάς',
    },
    stations: {
      title: 'Όλοι οι Ραδιοφωνικοί Σταθμοί — Δείτε 60.000+ Ζωντανούς Σταθμούς | Mega Radio',
      description: 'Περιηγηθείτε στον πλήρη κατάλογο του Mega Radio με 60.000+ δωρεάν ζωντανούς ραδιοφωνικούς σταθμούς από 120+ χώρες. Φιλτράρετε ανά είδος, χώρα και γλώσσα.',
      keywords: 'όλοι οι σταθμοί ραδιοφώνου, online κατάλογος ραδιοφώνου, ζωντανό ραδιόφωνο, δωρεάν ραδιόφωνο, ραδιόφωνο internet',
    },
  },
  cs: {
    users: {
      title: 'Komunita Mega Radio — Objevte Posluchače a Kurátory',
      description: 'Připojte se ke komunitě Mega Radio: objevujte posluchače, sledujte kurátory a prozkoumejte jejich oblíbené živé radiové stanice ze 120+ zemí.',
      keywords: 'komunita rádia, posluchači rádia, uživatelé mega radio, sociální rádio, sledovat kurátory',
    },
    recommendations: {
      title: 'Pro Vás — Osobní Doporučení Živého Rádia | Mega Radio',
      description: 'Osobní doporučení živého rádia podle vašich oblíbených stanic. Objevujte novou hudbu, zprávy a talk rádio na 60 000+ stanicích.',
      keywords: 'osobní rádio, doporučení rádia, rádio pro vás, vlastní výběr, mega radio pro vás',
    },
    stations: {
      title: 'Všechny Rádiové Stanice — Procházejte 60 000+ Živých Stanic | Mega Radio',
      description: 'Procházejte kompletní katalog Mega Radio s 60 000+ bezplatnými živými rádiovými stanicemi ze 120+ zemí. Filtrujte podle žánru, země a jazyka.',
      keywords: 'všechny rádiové stanice, online katalog rádia, živé rádio, bezplatné rádio, internetové rádio',
    },
  },
  hu: {
    users: {
      title: 'Mega Radio Közösség — Fedezz fel Hallgatókat és Kurátorokat',
      description: 'Csatlakozz a Mega Radio közösséghez: fedezz fel hallgatókat, kövess kurátorokat és fedezd fel kedvenc élő rádióállomásaikat 120+ országból.',
      keywords: 'rádió közösség, rádió hallgatók, mega radio felhasználók, közösségi rádió, kurátorok követése',
    },
    recommendations: {
      title: 'Neked — Személyre Szabott Élő Rádió Ajánlatok | Mega Radio',
      description: 'Személyre szabott élő rádió ajánlatok kedvenc állomásaid alapján. Fedezz fel új zenét, híreket és talk rádiót 60.000+ állomásból.',
      keywords: 'személyre szabott rádió, rádió ajánlatok, rádió neked, egyedi rádió válogatás, mega radio neked',
    },
    stations: {
      title: 'Összes Rádióállomás — Böngéssz 60.000+ Élő Állomás Között | Mega Radio',
      description: 'Böngéssz a Mega Radio teljes katalógusában: 60.000+ ingyenes élő rádióállomás 120+ országból. Szűrj műfaj, ország és nyelv szerint.',
      keywords: 'összes rádióállomás, online rádió katalógus, élő rádió, ingyenes rádió, internet rádió',
    },
  },
  ro: {
    users: {
      title: 'Comunitatea Mega Radio — Descoperă Ascultători și Curatori',
      description: 'Alătură-te comunității Mega Radio: descoperă ascultători, urmărește curatori și explorează posturile lor de radio live preferate din 120+ țări.',
      keywords: 'comunitate radio, ascultători radio, utilizatori mega radio, radio social, urmărește curatori',
    },
    recommendations: {
      title: 'Pentru Tine — Recomandări Radio Live Personalizate | Mega Radio',
      description: 'Recomandări radio live personalizate pe baza posturilor tale preferate. Descoperă muzică, știri și radio de tip talk pe 60.000+ posturi.',
      keywords: 'radio personalizat, recomandări radio, radio pentru tine, selecții personalizate, mega radio pentru tine',
    },
    stations: {
      title: 'Toate Posturile de Radio — Răsfoiește 60.000+ Posturi Live | Mega Radio',
      description: 'Răsfoiește directorul complet Mega Radio cu 60.000+ posturi de radio live gratuite din 120+ țări. Filtrează după gen, țară și limbă.',
      keywords: 'toate posturile radio, director radio online, radio live, radio gratuit, radio internet',
    },
  },
  sv: {
    users: {
      title: 'Mega Radio Community — Upptäck Lyssnare och Kuratorer',
      description: 'Gå med i Mega Radio-communityn: upptäck lyssnare, följ kuratorer och utforska deras favoritradiokanaler live från 120+ länder.',
      keywords: 'radio community, radiolyssnare, mega radio användare, social radio, följ kuratorer',
    },
    recommendations: {
      title: 'För Dig — Personliga Live Radio-Rekommendationer | Mega Radio',
      description: 'Personliga live radio-rekommendationer baserade på dina favoritkanaler. Upptäck ny musik, nyheter och talkradio på 60 000+ kanaler.',
      keywords: 'personlig radio, radiorekommendationer, radio för dig, anpassade val, mega radio för dig',
    },
    stations: {
      title: 'Alla Radiokanaler — Bläddra Bland 60 000+ Live-Kanaler | Mega Radio',
      description: 'Bläddra i hela Mega Radios katalog med 60 000+ kostnadsfria live radiokanaler från 120+ länder. Filtrera efter genre, land och språk.',
      keywords: 'alla radiokanaler, online radiokatalog, livesändning radio, gratis radio, internetradio',
    },
  },
  he: {
    users: {
      title: 'קהילת המאזינים | Mega Radio',
      description: 'מצאו מאזינים אחרים, עקבו אחרי הפרופילים שלהם וגלו תחנות רדיו חדשות ברשימות המועדפים שהם משתפים.',
    },
    recommendations: {
      title: 'בשבילך — המלצות רדיו חי מותאמות אישית | Mega Radio',
      description: 'המלצות רדיו חי מותאמות אישית על סמך התחנות שאתם אוהבים. גלו מוזיקה, חדשות ורדיו טוק חדשים מ-60,000+ תחנות.',
      keywords: 'רדיו מותאם אישית, המלצות רדיו, רדיו בשבילך, בחירות מותאמות, mega radio בשבילך',
    },
    stations: {
      title: 'כל תחנות הרדיו | Mega Radio',
      description: 'עיינו במדריך התחנות של Mega Radio לפי מדינה וסגנון. מצאו תחנות מקומיות והאזינו למוזיקה, חדשות וספורט מרחבי העולם.',
      keywords: 'כל תחנות הרדיו, מדריך רדיו אונליין, רדיו חי, רדיו חינמי, רדיו אינטרנט',
    },
  },
  uk: {
    users: {
      title: 'Спільнота Mega Radio — Відкрийте Слухачів і Кураторів',
      description: 'Приєднуйтесь до спільноти Mega Radio: відкривайте слухачів, підписуйтесь на кураторів та досліджуйте їх улюблені радіостанції зі 120+ країн.',
      keywords: 'спільнота радіо, слухачі радіо, користувачі mega radio, соціальне радіо, підписатись на кураторів',
    },
    recommendations: {
      title: 'Для Вас — Персональні Рекомендації Живого Радіо | Mega Radio',
      description: 'Персональні рекомендації живого радіо на основі ваших улюблених станцій. Відкривайте нову музику, новини та ток-радіо з 60 000+ станцій.',
      keywords: 'персональне радіо, рекомендації радіо, радіо для вас, індивідуальні підбірки, mega radio для вас',
    },
    stations: {
      title: 'Усі Радіостанції — Огляд 60 000+ Живих Станцій | Mega Radio',
      description: 'Перегляньте повний каталог Mega Radio: 60 000+ безкоштовних радіостанцій у прямому ефірі зі 120+ країн. Фільтруйте за жанром, країною та мовою.',
      keywords: 'усі радіостанції, онлайн каталог радіо, живе радіо, безкоштовне радіо, інтернет радіо',
    },
  },
};

/**
 * Returns the per-language template for the requested language. Falls
 * back to English when the language is not yet covered. Mirrors
 * getStaticPageSeoTemplate exactly.
 */
export function getCommunityPageSeoTemplate(language: string): CommunityPageSeoTemplate {
  return COMMUNITY_PAGE_SEO_TEMPLATES[language] || COMMUNITY_PAGE_SEO_TEMPLATES.en;
}

// Word-boundary safe truncation. Mirrors static-page-seo-templates clampGraphemes.
function clampGraphemes(text: string, maxChars: number): string {
  if (typeof Intl !== 'undefined' && (Intl as any).Segmenter) {
    const seg = new (Intl as any).Segmenter(undefined, { granularity: 'grapheme' });
    let out = '';
    for (const { segment } of seg.segment(text) as Iterable<{ segment: string }>) {
      if (out.length + segment.length > maxChars) break;
      out += segment;
    }
    return out;
  }
  let out = '';
  for (const ch of Array.from(text)) {
    if (out.length + ch.length > maxChars) break;
    out += ch;
  }
  return out;
}

const DB_KEYS: Record<CommunityPageKind, { title: string; description: string }> = {
  users: {
    title: 'users_page_title',
    description: 'users_page_description',
  },
  recommendations: {
    title: 'recommendations_page_title',
    description: 'recommendations_page_description',
  },
  stations: {
    title: 'stations_page_title',
    description: 'stations_page_description',
  },
};

/**
 * Builds title/description/keywords for the Users, Recommendations or
 * Stations directory page in the given language.
 *
 * If `dbTranslations` provides the corresponding DB keys IN THE
 * REQUESTED LANGUAGE, they take precedence — otherwise we fall back to
 * the per-language template so we never serve a Turkish page with an
 * English `<title>` (the Site Audit duplicate-meta regression that
 * triggered this template).
 *
 * Defensive: enforces a 145-character maximum description length.
 */
export function buildCommunityPageSeo(
  pageType: CommunityPageKind,
  language: string,
  dbTranslations?: Record<string, string>,
): { title: string; description: string; keywords: string } {
  const tpl = getCommunityPageSeoTemplate(language)[pageType];

  const keys = DB_KEYS[pageType];
  const dbTitle = firstCatalogDescription(dbTranslations?.[keys.title]);
  const dbDescription = firstCatalogDescription(dbTranslations?.[keys.description]);

  const title = dbTitle || tpl.title;
  let description = dbDescription || tpl.description;

  if (description.length > 145) {
    const cutoff = description.lastIndexOf(' ', 142);
    if (cutoff > 100) {
      description = description.slice(0, cutoff) + '...';
    } else {
      description = clampGraphemes(description, 142) + '...';
    }
  }

  return { title, description, keywords: tpl.keywords || '' };
}


// Only the public lobby has page metadata. Never include a table, invite or player.
export const GAMES_SEO_TEMPLATES: Record<string, CommunityPageSeoEntry> = {
  en: {
    title: 'Online Okey Games | Mega Radio',
    description: 'Play Classic Okey, 101 Okey or Çanak Okey. Join a table, invite friends and check the league standings while you listen to the radio.',
  },
  tr: {
    title: 'Online Okey Oyunları | Mega Radio',
    description: 'Radyo dinlerken Klasik Okey, 101 Okey veya Çanak Okey oyna. Bir masaya katıl, arkadaşlarını davet et ve lig sıralamasına bak.',
  },
  de: {
    title: 'Okey online spielen | Mega Radio',
    description: 'Spiele klassisches Okey, 101 Okey oder Çanak Okey. Setz dich an einen Tisch, lade Freunde ein und sieh dir die Rangliste an.',
  },
  es: {
    title: 'Juegos de Okey en línea | Mega Radio',
    description: 'Juega al Okey clásico, 101 Okey o Çanak Okey. Únete a una mesa, invita a tus amigos y consulta la clasificación de la liga.',
  },
  fr: {
    title: 'Jeux d’Okey en ligne | Mega Radio',
    description: 'Jouez à l’Okey classique, au 101 Okey ou au Çanak Okey. Rejoignez une table, invitez vos amis et consultez le classement de la ligue.',
  },
  it: {
    title: 'Giochi di Okey online | Mega Radio',
    description: 'Gioca a Okey classico, 101 Okey o Çanak Okey. Siediti a un tavolo, invita gli amici e consulta la classifica del campionato.',
  },
  pt: {
    title: 'Jogos de Okey online | Mega Radio',
    description: 'Jogue Okey clássico, 101 Okey ou Çanak Okey. Entre em uma mesa, convide amigos e veja a classificação da liga.',
  },
  ru: {
    title: 'Играть в Okey онлайн | Mega Radio',
    description: 'Выберите классический Okey, 101 Okey или Çanak Okey. Садитесь за стол, приглашайте друзей и следите за рейтингом лиги.',
  },
  ar: {
    title: 'ألعاب أوكي عبر الإنترنت | Mega Radio',
    description: 'اختر أوكي الكلاسيكية أو 101 Okey أو Çanak Okey. انضم إلى طاولة وادعُ أصدقاءك وتابع ترتيب الدوري.',
  },
  zh: {
    title: '在线玩 Okey | Mega Radio',
    description: '选择经典 Okey、101 Okey 或 Çanak Okey。加入牌桌、邀请好友，随时查看联赛排名。',
  },
  ja: {
    title: 'オンラインで遊べる Okey | Mega Radio',
    description: 'クラシック Okey、101 Okey、Çanak Okey から選んでテーブルに参加。友達を招待したり、リーグの順位を確認したりできます。',
  },
  ko: {
    title: '온라인 Okey 게임 | Mega Radio',
    description: '클래식 Okey, 101 Okey, Çanak Okey 중 하나를 골라 테이블에 참여하세요. 친구를 초대하고 리그 순위도 확인할 수 있어요.',
  },
  hi: {
    title: 'ऑनलाइन Okey गेम | Mega Radio',
    description: 'क्लासिक Okey, 101 Okey या Çanak Okey चुनें। किसी टेबल पर खेलें, दोस्तों को बुलाएँ और लीग की रैंकिंग देखें।',
  },
  he: {
    title: 'משחקי Okey ברשת | Mega Radio',
    description: 'בחרו בין Okey קלאסי, 101 Okey ו־Çanak Okey. הצטרפו לשולחן, הזמינו חברים ובדקו את הדירוג בליגה.',
  },
};

export function buildGamesSeo(language: string, translations: Record<string, string> = {}) {
  const copy = GAMES_SEO_TEMPLATES[language] || GAMES_SEO_TEMPLATES.en;
  return {
    title: translations.games_page_seo_title?.trim() || copy.title,
    description: translations.games_page_seo_description?.trim() || copy.description,
  };
}

export { gameLobbyCopy, gameLobbyKinds } from './game-lobby-copy';

export { gameDetailCopy } from './game-lobby-copy';
