// Shared navigation stays independent of the private chat dictionaries.
const profileKeys = ['favorites', 'discover', 'profile', 'messages', 'feedback', 'logout', 'expand', 'collapse'] as const;
const profileRows: Record<string, string[]> = {
  en: ['Your Favorites', 'Discover', 'Profile', 'Messages', 'Feedback', 'Logout', 'Expand sidebar', 'Collapse sidebar'],
  de: ['Deine Favoriten', 'Entdecken', 'Profil', 'Nachrichten', 'Feedback', 'Abmelden', 'Seitenleiste erweitern', 'Seitenleiste einklappen'],
  tr: ['Favorilerin', 'Keşfet', 'Profil', 'Mesajlar', 'Geri bildirim', 'Çıkış yap', 'Sol menüyü genişlet', 'Sol menüyü daralt'],
  es: ['Tus favoritos', 'Descubrir', 'Perfil', 'Mensajes', 'Comentarios', 'Cerrar sesión', 'Ampliar la barra lateral', 'Contraer la barra lateral'],
  fr: ['Vos favoris', 'Découvrir', 'Profil', 'Messages', 'Commentaires', 'Déconnexion', 'Développer le menu latéral', 'Réduire le menu latéral'],
  pt: ['Seus favoritos', 'Descobrir', 'Perfil', 'Mensagens', 'Comentários', 'Sair', 'Expandir a barra lateral', 'Recolher a barra lateral'],
  it: ['I tuoi preferiti', 'Scopri', 'Profilo', 'Messaggi', 'Feedback', 'Esci', 'Espandi il menu laterale', 'Comprimi il menu laterale'],
  ru: ['Избранное', 'Обзор', 'Профиль', 'Сообщения', 'Обратная связь', 'Выйти', 'Развернуть боковое меню', 'Свернуть боковое меню'],
  ar: ['مفضلاتك', 'اكتشف', 'الملف الشخصي', 'الرسائل', 'الملاحظات', 'تسجيل الخروج', 'توسيع القائمة الجانبية', 'طي القائمة الجانبية'],
  zh: ['你的收藏', '发现', '个人资料', '消息', '反馈', '退出登录', '展开侧栏', '收起侧栏'],
  ja: ['お気に入り', '見つける', 'プロフィール', 'メッセージ', 'フィードバック', 'ログアウト', 'サイドバーを開く', 'サイドバーを折りたたむ'],
  ko: ['즐겨찾기', '둘러보기', '프로필', '메시지', '피드백', '로그아웃', '사이드바 펼치기', '사이드바 접기'],
  hi: ['आपके पसंदीदा', 'खोजें', 'प्रोफ़ाइल', 'संदेश', 'प्रतिक्रिया', 'लॉग आउट', 'साइडबार फैलाएँ', 'साइडबार समेटें'],
  he: ['המועדפים שלך', 'גילוי', 'פרופיל', 'הודעות', 'משוב', 'התנתקות', 'הרחבת סרגל הצד', 'צמצום סרגל הצד'],
};

export function getProfileNavCopy(language: string): Record<typeof profileKeys[number], string> {
  const row = profileRows[language.split('-')[0]] || profileRows.en;
  return Object.fromEntries(profileKeys.map((key, index) => [key, row[index]])) as Record<typeof profileKeys[number], string>;
}
