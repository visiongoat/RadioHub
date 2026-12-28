const invite: Record<string, string> = {
  "tr": "MegaRadio’da canlı dinle",
  "en": "Listen live on MegaRadio",
  "de": "Jetzt live auf MegaRadio hören",
  "fr": "Écoute en direct sur MegaRadio",
  "es": "Escucha en directo en MegaRadio",
  "it": "Ascolta in diretta su MegaRadio",
  "pt": "Ouça ao vivo no MegaRadio",
  "ru": "Слушай в прямом эфире на MegaRadio",
  "hi": "MegaRadio पर लाइव सुनें",
  "he": "האזינו בשידור חי ב־MegaRadio",
  "ja": "MegaRadioで今すぐ聴こう",
  "ko": "MegaRadio에서 실시간으로 들어보세요",
  "zh": "在 MegaRadio 收听直播",
  "ar": "استمع مباشرة على MegaRadio"
};

// Keep share copy, title prefixes and commercial breaks consistent with the mobile player.
const playingPrefix = /^(?:[şs](?:u an(?:da)?|[iİı]md[iİı])\s+[çc]al[iİı]yor|[çc]alan [şs]ark[iİı]|now playing|on air|ahora (?:suena|sonando|escuchas)|est[áa]s escuchando|tocando agora|jetzt l[äa]uft|en ce moment)\s*[:：–—-]\s*/i;
const placeholder = /^(?:[şs](?:u an(?:da)?|[iİı]md[iİı])\s+[çc]al[iİı]yor|[şs]ark[iİı]\s+(?:ad[iİı]|bilgisi(?: yok)?)|bilinmeyen (?:sanatçı|şarkı)|canl[iİı]\s+yay[iİı]n|now playing|on air|auto\s*dj|track title|stream title|artist name|nonstop music|[-_·.]+)$/i;
const broadcastBreak = /(?:\bverbraucherinformation(?:en)?\b|(?:^|[\s–—|:-])(?:werbung|werbeblock|reklam(?:lar| kuşağı| arası)?|advertisement|commercial break|ad break|publicidad|pausa publicitaria|corte comercial|publicidade|jingle|laut\.?fm)(?:$|\s*[-–—|:]|[ _-]*\d+$))/i;

const clean = (text: string) => text.replace(/https?:\/\/\S+|www\.\S+/gi, '').replace(/\s+/g, ' ').trim();

export function stationInvitation(station: { name: string }, language: string, song?: string) {
  const name = clean(station.name);
  const title = clean(song || '').replace(playingPrefix, '');
  const includeTrack = title && title.toLowerCase() !== name.toLowerCase()
    && !placeholder.test(title) && !broadcastBreak.test(title);
  const track = includeTrack ? ' · ' + title : '';
  return { name, text: '🎶 ' + name + track + '\n' + (invite[language] || invite.en) };
}
