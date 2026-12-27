// Same controls and errors as RecentStationSongs on mobile.
const labels: Record<string, [string, string, string]> = {
  en: ["Play preview", "Stop preview", "Could not play this preview."],
  tr: ["Önizlemeyi dinle", "Önizlemeyi durdur", "Şarkı önizlemesi çalınamadı."],
  de: ["Hörprobe abspielen", "Hörprobe stoppen", "Hörprobe konnte nicht abgespielt werden."],
  fr: ["Écouter un extrait", "Arrêter l’extrait", "Impossible de lire cet extrait."],
  es: ["Escuchar avance", "Detener avance", "No se pudo reproducir el avance."],
  it: ["Ascolta anteprima", "Interrompi anteprima", "Impossibile riprodurre l’anteprima."],
  pt: ["Ouvir prévia", "Parar prévia", "Não foi possível reproduzir a prévia."],
  hi: ["झलक सुनें", "झलक रोकें", "गाने की झलक नहीं चल सकी।"],
  he: ["השמעת קטע", "עצירת הקטע", "לא ניתן להשמיע את הקטע."],
  ru: ["Послушать фрагмент", "Остановить фрагмент", "Не удалось воспроизвести фрагмент."],
  ja: ["試聴する", "試聴を停止", "試聴できませんでした。"],
  ko: ["미리 듣기", "미리 듣기 중지", "미리 듣기를 재생할 수 없습니다."],
  zh: ["试听", "停止试听", "无法试听此曲。"],
  ar: ["استمع إلى مقطع", "أوقف المقطع", "تعذر تشغيل المقطع."],
};

export function previewCopy(language: string) {
  const [play, stop, error] = labels[language.split(/[-_]/)[0]] || labels.en;
  return { play, stop, error };
}
