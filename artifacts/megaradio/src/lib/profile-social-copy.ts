type SocialCopy = {
  title: string;
  show: string;
  private: string;
  add: string;
  remove: string;
  invalid: string;
  link: string;
};

const translations: Record<string, SocialCopy> = {
  en: {
    title: 'Social accounts', show: 'Show social accounts on my profile',
    private: 'Your profile must be public to show these links.',
    add: 'Add a social account', remove: 'Remove {platform}',
    invalid: 'Enter a profile link for this platform.', link: '{platform} profile',
  },
  tr: {
    title: 'Sosyal hesaplar', show: 'Sosyal hesaplarımı profilimde göster',
    private: 'Bu bağlantıları göstermek için profilini herkese aç.',
    add: 'Sosyal hesap ekle', remove: '{platform} bağlantısını kaldır',
    invalid: 'Bu platformdaki profilinin bağlantısını gir.', link: '{platform} profili',
  },
  de: {
    title: 'Soziale Profile', show: 'Soziale Profile auf meinem Profil anzeigen',
    private: 'Diese Links sind nur in einem öffentlichen Profil sichtbar.',
    add: 'Soziales Profil hinzufügen', remove: '{platform} entfernen',
    invalid: 'Gib einen Profillink für diese Plattform ein.', link: '{platform}-Profil',
  },
  fr: {
    title: 'Comptes sociaux', show: 'Afficher mes comptes sociaux sur mon profil',
    private: 'Rends ton profil public pour afficher ces liens.',
    add: 'Ajouter un compte social', remove: 'Supprimer {platform}',
    invalid: 'Saisis un lien de profil pour cette plateforme.', link: 'Profil {platform}',
  },
  es: {
    title: 'Cuentas sociales', show: 'Mostrar mis cuentas sociales en mi perfil',
    private: 'Haz público tu perfil para mostrar estos enlaces.',
    add: 'Añadir una cuenta social', remove: 'Quitar {platform}',
    invalid: 'Introduce un enlace de perfil de esta plataforma.', link: 'Perfil de {platform}',
  },
  it: {
    title: 'Account social', show: 'Mostra i miei account social sul mio profilo',
    private: 'Rendi pubblico il tuo profilo per mostrare questi link.',
    add: 'Aggiungi un account social', remove: 'Rimuovi {platform}',
    invalid: 'Inserisci un link al profilo su questa piattaforma.', link: 'Profilo {platform}',
  },
  pt: {
    title: 'Contas sociais', show: 'Mostrar as minhas contas sociais no meu perfil',
    private: 'Torna o teu perfil público para mostrar estes links.',
    add: 'Adicionar uma conta social', remove: 'Remover {platform}',
    invalid: 'Introduz um link para o perfil nesta plataforma.', link: 'Perfil no {platform}',
  },
  ar: {
    title: 'الحسابات الاجتماعية', show: 'عرض حساباتي الاجتماعية في ملفي الشخصي',
    private: 'اجعل ملفك الشخصي عامًا لعرض هذه الروابط.',
    add: 'إضافة حساب اجتماعي', remove: 'إزالة {platform}',
    invalid: 'أدخل رابط ملفك الشخصي على هذه المنصة.', link: 'الملف الشخصي على {platform}',
  },
  ru: {
    title: 'Социальные аккаунты', show: 'Показывать мои социальные аккаунты в профиле',
    private: 'Сделайте профиль общедоступным, чтобы показать эти ссылки.',
    add: 'Добавить социальный аккаунт', remove: 'Удалить {platform}',
    invalid: 'Введите ссылку на профиль на этой платформе.', link: 'Профиль в {platform}',
  },
  zh: {
    title: '社交账号', show: '在个人资料中显示我的社交账号',
    private: '公开个人资料后即可显示这些链接。',
    add: '添加社交账号', remove: '移除 {platform}',
    invalid: '请输入该平台的个人资料链接。', link: '{platform} 个人资料',
  },
  ja: {
    title: 'ソーシャルアカウント', show: 'プロフィールにソーシャルアカウントを表示',
    private: 'リンクを表示するにはプロフィールを公開してください。',
    add: 'ソーシャルアカウントを追加', remove: '{platform} を削除',
    invalid: 'このサービスのプロフィールリンクを入力してください。', link: '{platform} のプロフィール',
  },
  ko: {
    title: '소셜 계정', show: '프로필에 내 소셜 계정 표시',
    private: '링크를 표시하려면 프로필을 공개하세요.',
    add: '소셜 계정 추가', remove: '{platform} 삭제',
    invalid: '이 플랫폼의 프로필 링크를 입력하세요.', link: '{platform} 프로필',
  },
  hi: {
    title: 'सोशल खाते', show: 'मेरी प्रोफ़ाइल पर मेरे सोशल खाते दिखाएँ',
    private: 'इन लिंक को दिखाने के लिए अपनी प्रोफ़ाइल सार्वजनिक करें।',
    add: 'सोशल खाता जोड़ें', remove: '{platform} हटाएँ',
    invalid: 'इस प्लेटफ़ॉर्म की प्रोफ़ाइल का लिंक डालें।', link: '{platform} प्रोफ़ाइल',
  },
  he: {
    title: 'חשבונות חברתיים', show: 'הצגת החשבונות החברתיים שלי בפרופיל',
    private: 'כדי להציג את הקישורים האלה, יש להפוך את הפרופיל לציבורי.',
    add: 'הוספת חשבון חברתי', remove: 'הסרת {platform}',
    invalid: 'יש להזין קישור לפרופיל בפלטפורמה הזו.', link: 'פרופיל ב־{platform}',
  },
};

export function profileSocialCopy(language: string): SocialCopy {
  return translations[language.split('-')[0]] ?? translations.en;
}
