const labels: Record<string, [string, string, string, string, string]> = {
  en: ['Last 5 songs played on this radio', 'Affiliated Stations', 'No recent song information available.', 'For You', 'Media Group Radios'],
  tr: ['Bu radyoda çalan son 5 şarkı', 'Aynı gruptaki radyolar', 'Henüz şarkı bilgisi yok.', 'Sizin İçin', 'Medya Grubu Radyoları'],
  de: ['Die letzten 5 Titel dieses Senders', 'Weitere Sender der Gruppe', 'Noch keine Titelinformationen verfügbar.', 'Für dich', 'Sender der Gruppe'],
  es: ['Últimas 5 canciones de esta emisora', 'Emisoras del grupo', 'Aún no hay información sobre canciones.', 'Para ti', 'Radios del grupo'],
  fr: ['Les 5 derniers titres diffusés', 'Radios du groupe', 'Aucun titre disponible pour le moment.', 'Pour vous', 'Radios du groupe'],
  it: ['Gli ultimi 5 brani trasmessi', 'Radio del gruppo', 'Nessun brano disponibile al momento.', 'Per te', 'Radio del gruppo'],
  pt: ['Últimas 5 músicas desta rádio', 'Rádios do grupo', 'Ainda não há informações sobre as músicas.', 'Para si', 'Rádios do grupo'],
  nl: ['Laatste 5 nummers op deze zender', 'Zenders van deze groep', 'Nog geen nummerinformatie beschikbaar.', 'Voor jou', 'Zenders van de groep'],
  pl: ['Ostatnie 5 utworów tej stacji', 'Stacje z tej grupy', 'Brak informacji o utworach.', 'Dla Ciebie', 'Stacje grupy'],
  ru: ['Последние 5 песен в эфире', 'Станции этой группы', 'Данных о песнях пока нет.', 'Для вас', 'Станции медиагруппы'],
  ar: ['آخر 5 أغانٍ على هذه الإذاعة', 'إذاعات المجموعة', 'لا تتوفر معلومات عن الأغاني حتى الآن.', 'لك', 'إذاعات المجموعة'],
  he: ['5 השירים האחרונים בתחנה', 'תחנות בקבוצה', 'אין עדיין מידע על השירים.', 'בשבילך', 'תחנות הקבוצה'],
  hi: ['इस स्टेशन पर बजे आखिरी 5 गाने', 'समूह के स्टेशन', 'अभी गानों की जानकारी उपलब्ध नहीं है।', 'आपके लिए', 'मीडिया समूह के रेडियो'],
  ja: ['この局で最近流れた5曲', '系列局', '曲の情報はまだありません。', 'おすすめ', 'グループのラジオ局'],
  ko: ['최근 방송된 5곡', '계열 방송국', '아직 곡 정보가 없습니다.', '맞춤 추천', '그룹 라디오 방송국'],
  zh: ['此电台最近播放的5首歌曲', '同组电台', '暂无歌曲信息。', '为你推荐', '集团电台'],
};

export function panelCopy(language: string, translations?: Record<string, string>) {
  const [songs, affiliated, empty, forYou, groupRadios] = labels[language.split(/[-_]/)[0]] || labels.en;
  return {
    songs: translations?.station_last_five_songs || songs,
    affiliated: translations?.station_affiliated_stations || affiliated,
    empty: translations?.station_no_recent_songs || empty,
    groupRadios: translations?.station_media_group_radios || groupRadios,
    forYou: translations?.nav_for_you || forYou,
  };
}
