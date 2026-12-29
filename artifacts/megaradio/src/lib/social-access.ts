export type ChatRequestState = 'none' | 'incoming' | 'outgoing' | 'accepted' | 'declined';
const keys = ['incoming','accept','decline','outgoing','declined','unavailable','start','message','follow','following'] as const;
type Copy = Record<(typeof keys)[number], string>;
const rows: Record<string, string[]> = {
  en: ['Message request. Replying also accepts.', 'Accept', 'Decline', 'Request sent. Wait for a reply.', 'Request declined.', 'Messaging unavailable.', 'Daily limit for new chats reached.', 'Daily message limit reached.', 'Daily follow limit reached.', 'Following limit reached.'],
  tr: ['Mesaj isteği. Yanıt verirsen kabul etmiş olursun.', 'Kabul et', 'Reddet', 'İstek gönderildi. Yanıt bekleniyor.', 'İstek reddedildi.', 'Bu sohbette mesaj gönderilemiyor.', 'Bugünkü yeni sohbet hakkın doldu.', 'Bugünkü mesaj hakkın doldu.', 'Bugünkü takip hakkın doldu.', 'Takip edebileceğin kişi sınırına ulaştın.'],
  de: ['Nachrichtenanfrage. Eine Antwort nimmt sie ebenfalls an.', 'Annehmen', 'Ablehnen', 'Anfrage gesendet. Warte auf eine Antwort.', 'Anfrage abgelehnt.', 'Nachrichten nicht verfügbar.', 'Tageslimit für neue Chats erreicht.', 'Nachrichtenlimit für heute erreicht.', 'Tageslimit für neue Abos erreicht.', 'Du folgst bereits der maximalen Anzahl an Personen.'],
  es: ['Solicitud de mensaje. Responder también la acepta.', 'Aceptar', 'Rechazar', 'Solicitud enviada. Espera una respuesta.', 'Solicitud rechazada.', 'Mensajes no disponibles.', 'Límite diario de chats nuevos alcanzado.', 'Límite diario de mensajes alcanzado.', 'Límite diario de seguimientos alcanzado.', 'Has alcanzado el límite de personas que puedes seguir.'],
  fr: ['Demande de message. Répondre vaut acceptation.', 'Accepter', 'Refuser', 'Demande envoyée. En attente de réponse.', 'Demande refusée.', 'Messagerie indisponible.', 'Limite de nouvelles conversations atteinte pour aujourd’hui.', 'Limite de messages atteinte pour aujourd’hui.', 'Limite de nouveaux abonnements atteinte pour aujourd’hui.', 'Nombre maximal de personnes suivies atteint.'],
  it: ['Richiesta di messaggio. Rispondendo la accetti.', 'Accetta', 'Rifiuta', 'Richiesta inviata. In attesa di risposta.', 'Richiesta rifiutata.', 'Messaggi non disponibili.', 'Limite giornaliero di nuove chat raggiunto.', 'Limite giornaliero di messaggi raggiunto.', 'Limite giornaliero di nuovi profili seguiti raggiunto.', 'Hai raggiunto il limite di persone che puoi seguire.'],
  pt: ['Pedido de mensagem. Responder também aceita.', 'Aceitar', 'Recusar', 'Pedido enviado. Aguarde uma resposta.', 'Pedido recusado.', 'Mensagens indisponíveis.', 'Limite diário de novas conversas atingido.', 'Limite diário de mensagens atingido.', 'Limite diário de novos perfis seguidos atingido.', 'Atingiu o limite de pessoas que pode seguir.'],
  nl: ['Berichtverzoek. Een antwoord accepteert het ook.', 'Accepteren', 'Weigeren', 'Verzoek verstuurd. Wacht op antwoord.', 'Verzoek geweigerd.', 'Berichten niet beschikbaar.', 'Daglimiet voor nieuwe chats bereikt.', 'Daglimiet voor berichten bereikt.', 'Daglimiet voor nieuwe contacten bereikt.', 'Je volgt het maximale aantal personen.'],
  pl: ['Prośba o wiadomość. Odpowiedź oznacza akceptację.', 'Akceptuj', 'Odrzuć', 'Wysłano prośbę. Poczekaj na odpowiedź.', 'Prośba odrzucona.', 'Wiadomości niedostępne.', 'Dzienny limit nowych rozmów został osiągnięty.', 'Dzienny limit wiadomości został osiągnięty.', 'Dzienny limit obserwacji został osiągnięty.', 'Obserwujesz już maksymalną liczbę osób.'],
  ru: ['Запрос на переписку. Ответ означает согласие.', 'Принять', 'Отклонить', 'Запрос отправлен. Подождите ответа.', 'Запрос отклонён.', 'Сообщения недоступны.', 'Достигнут дневной лимит новых чатов.', 'Достигнут дневной лимит сообщений.', 'Достигнут дневной лимит подписок.', 'Достигнут лимит подписок.'],
  ro: ['Cerere de mesaj. Un răspuns înseamnă acceptare.', 'Acceptă', 'Refuză', 'Cerere trimisă. Așteaptă un răspuns.', 'Cerere refuzată.', 'Mesaje indisponibile.', 'Ai atins limita zilnică de conversații noi.', 'Ai atins limita zilnică de mesaje.', 'Ai atins limita zilnică de urmăriri.', 'Urmărești deja numărul maxim de persoane.'],
  el: ['Αίτημα μηνύματος. Η απάντηση σημαίνει αποδοχή.', 'Αποδοχή', 'Απόρριψη', 'Το αίτημα στάλθηκε. Αναμονή απάντησης.', 'Το αίτημα απορρίφθηκε.', 'Μηνύματα μη διαθέσιμα.', 'Έφτασες το ημερήσιο όριο νέων συνομιλιών.', 'Έφτασες το ημερήσιο όριο μηνυμάτων.', 'Έφτασες το ημερήσιο όριο ακολουθήσεων.', 'Ακολουθείς τον μέγιστο αριθμό ατόμων.'],
  ar: ['طلب مراسلة. الرد يعني القبول.', 'قبول', 'رفض', 'أُرسل الطلب. في انتظار الرد.', 'رُفض الطلب.', 'المراسلة غير متاحة.', 'بلغت الحد اليومي للمحادثات الجديدة.', 'بلغت الحد اليومي للرسائل.', 'بلغت الحد اليومي للمتابعات.', 'بلغت الحد الأقصى لعدد الأشخاص الذين تتابعهم.'],
  zh: ['消息请求。回复即表示接受。', '接受', '拒绝', '请求已发送，等待回复。', '请求已拒绝。', '无法发送消息。', '今日新聊天次数已达上限。', '今日消息数量已达上限。', '今日关注次数已达上限。', '关注人数已达上限。'],
  ja: ['メッセージリクエストです。返信すると承認されます。', '承認', '拒否', '送信済み。返信をお待ちください。', 'リクエストは拒否されました。', 'メッセージを送信できません。', '本日の新規チャット数が上限に達しました。', '本日のメッセージ数が上限に達しました。', '本日のフォロー数が上限に達しました。', 'フォロー数が上限に達しました。'],
  ko: ['메시지 요청입니다. 답장하면 수락됩니다.', '수락', '거절', '요청을 보냈습니다. 답장을 기다려 주세요.', '요청이 거절되었습니다.', '메시지를 보낼 수 없습니다.', '오늘의 새 채팅 한도에 도달했습니다.', '오늘의 메시지 한도에 도달했습니다.', '오늘의 팔로우 한도에 도달했습니다.', '팔로우 한도에 도달했습니다.'],
  hi: ['संदेश का अनुरोध। जवाब देने पर स्वीकार हो जाएगा।', 'स्वीकार करें', 'अस्वीकार करें', 'अनुरोध भेजा गया। जवाब की प्रतीक्षा करें।', 'अनुरोध अस्वीकार हुआ।', 'संदेश उपलब्ध नहीं हैं।', 'आज की नई चैट की सीमा पूरी हुई।', 'आज की संदेश सीमा पूरी हुई।', 'आज की फ़ॉलो सीमा पूरी हुई।', 'फ़ॉलो करने की सीमा पूरी हुई।'],
  he: ['בקשת הודעה. מענה מאשר את הבקשה.', 'אישור', 'דחייה', 'הבקשה נשלחה. ממתינים לתשובה.', 'הבקשה נדחתה.', 'אין אפשרות לשלוח הודעות.', 'הגעת למגבלה היומית לשיחות חדשות.', 'הגעת למגבלת ההודעות היומית.', 'הגעת למגבלת המעקבים היומית.', 'הגעת למספר המעקבים המרבי.'],
};

export function socialCopy(language: string): Copy {
  const values = rows[language.split('-')[0]] ?? rows.en;
  return Object.fromEntries(keys.map((key, index) => [key, values[index]])) as Copy;
}

// apiRequest preserves the HTTP status and response body in its Error message.
// Never display arbitrary server text or link to a purchase for a safety decision.
export function socialError(error: unknown, language: string) {
  if (!(error instanceof Error) || !error.message.startsWith('403: ')) return;
  const copy = socialCopy(language);
  try {
    const { code, feature, usage } = JSON.parse(error.message.slice(5));
    if (code === 'SOCIAL_LIMIT' && ['follow','following','start','message'].includes(feature)) {
      return { text: copy[feature as keyof Copy], showPremium: usage?.premium === false };
    }
    if (code === 'REQUEST_PENDING' || code === 'REQUEST_DECLINED') {
      const state = code === 'REQUEST_PENDING' ? 'outgoing' as const : 'declined' as const;
      return { text: copy[state], state, showPremium: false };
    }
    if (code === 'CONTACT_UNAVAILABLE') return { text: copy.unavailable, showPremium: false };
  } catch { /* Generic non-JSON errors use the existing localized failure. */ }
  return undefined;
}
