export const PLAYBACK_SUBTITLE_TRACK_MS=10000;
export const PLAYBACK_SUBTITLE_STATUS_MS=4000;
const copy:Record<string,[string,string,string]>={
 hi:['लाइव रेडियो','रुका हुआ','कनेक्ट हो रहा है…'],he:['שידור חי','מושהה','מתחבר…'],
 en:['Live radio','Paused','Connecting…'],tr:['Canlı yayın','Duraklatıldı','Bağlanıyor…'],de:['Live-Radio','Pausiert','Verbindung wird hergestellt…'],
 fr:['Radio en direct','En pause','Connexion…'],es:['Radio en directo','En pausa','Conectando…'],it:['Radio in diretta','In pausa','Connessione…'],
 pt:['Rádio ao vivo','Em pausa','A ligar…'],nl:['Live radio','Gepauzeerd','Verbinden…'],pl:['Radio na żywo','Wstrzymano','Łączenie…'],
 ru:['Прямой эфир','Приостановлено','Подключение…'],ja:['ライブ放送','一時停止中','接続中…'],ko:['실시간 방송','일시 중지됨','연결 중…'],zh:['直播电台','已暂停','连接中…'],ar:['بث مباشر','متوقف مؤقتًا','جارٍ الاتصال…'],
};
export function playbackSubtitle({language,metadata,playing,buffering,error,playingLabel,errorLabel}:{language:string;metadata?:string;playing:boolean;buffering:boolean;error:boolean;playingLabel:string;errorLabel:string}){
 const [live,paused,connecting]=copy[language.toLowerCase().split(/[-_]/)[0]]||copy.en;
 if(error)return [errorLabel];
 if(buffering)return [connecting];
 if(!playing)return [paused];
 const track=metadata?.trim();
 return [...new Set(track?[track,playingLabel]:[playingLabel,live])];
}

const playingCopy:Record<string,string>={en:'Now playing',tr:'Şu An Çalıyor',de:'Wird gespielt',fr:'En cours de lecture',es:'Reproduciendo',it:'In riproduzione',pt:'Em reprodução',nl:'Nu aan het afspelen',pl:'Teraz odtwarzane',ru:'Сейчас играет',ja:'再生中',ko:'재생 중',zh:'正在播放',ar:'يُشغّل الآن',hi:'अभी चल रहा है',he:'מתנגן כעת'};
const errorCopy:Record<string,string>={en:'Station unavailable',tr:'Yayın açılamadı',de:'Sender nicht verfügbar',fr:'Station indisponible',es:'Emisora no disponible',it:'Stazione non disponibile',pt:'Estação indisponível',nl:'Zender niet beschikbaar',pl:'Stacja niedostępna',ru:'Станция недоступна',ja:'放送を再生できません',ko:'방송을 재생할 수 없습니다',zh:'电台暂不可用',ar:'المحطة غير متاحة',hi:'स्टेशन उपलब्ध नहीं है',he:'התחנה אינה זמינה'};
export function playbackSubtitleDefaults(language:string){const key=language.toLowerCase().split(/[-_]/)[0];return {playing:playingCopy[key]||playingCopy.en,error:errorCopy[key]||errorCopy.en};}
