import { useEffect, useState } from 'react';
import { Airplay, Cast, ChevronRight, LogIn, Play, Radio, RefreshCw, Tv, X } from 'lucide-react';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import type { GlobalPlayerState } from '@/hooks/useGlobalPlayer.shell';
import type { useAirPlay } from '@/hooks/useAirPlay';
import type { useChromecast } from '@/hooks/useChromecast';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { listTVs, online, onlineTVs, type PairedTV } from '@/lib/paired-tv';
import { withAuthReturnTo } from '@/lib/safe-auth-return';
import { waitForDevicePicker } from '@/lib/device-picker';

interface PickerProps {
  title: string;
  station: Station;
  accountId?: string | null;
  cast: ReturnType<typeof useChromecast>;
  wireless: ReturnType<typeof useAirPlay>;
  player: GlobalPlayerState;
  selected: boolean;
  failure: 'timeout' | 'failed' | null;
  resetError: () => void;
  sendCast: () => void;
  sendTV: (tv: PairedTV) => void;
  close: () => void;
  restoreFocus: () => void;
}

const row = 'flex min-h-[58px] w-full items-center gap-3 border-t border-white/[.13] py-3 text-start text-sm font-medium hover:bg-white/5 focus-visible:outline-white disabled:opacity-55';
const hint = 'block text-xs font-normal leading-[18px] text-[#a5a5ad]';

export default function StationDevicePicker({ title, station, accountId, cast, wireless, player, selected,
  failure, resetError, sendCast, sendTV, close, restoreFocus }: PickerProps) {
  const { t, language } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const copy = (key: string, tr: string, de: string, en: string) =>
    t(key, language === 'tr' ? tr : language === 'de' ? de : en);
  const [devices, setDevices] = useState<PairedTV[]>([]);
  const targets = onlineTVs(devices);
  const [loading, setLoading] = useState(!!accountId);
  const [listError, setListError] = useState(false);
  const [pickerError, setPickerError] = useState<'empty' | 'failed' | 'timeout' | null>(null);
  const [picker, setPicker] = useState<AbortController | null>(null);
  useEffect(() => () => picker?.abort(), [picker]);
  const [revision, setRevision] = useState(0);
  const [checking, setChecking] = useState(false);
  const native = wireless.airPlay || (!cast.supported && wireless.supported) || wireless.connected;
  const ready = selected && player.isPlaying;
  const needsPlayback = !ready && !wireless.connected;
  const canLoadCast = window.isSecureContext && 'presentation' in navigator;
  const nativeName = wireless.airPlay ? 'AirPlay' : copy('cast_system', 'Cihaz seç', 'Gerät auswählen', 'Select a device');

  useEffect(() => {
    if (native || cast.supported || !canLoadCast) {
      setChecking(false);
      return;
    }
    setChecking(true);
    const done = () => setChecking(false);
    const timer = setTimeout(done, 4000);
    window.addEventListener('mega:cast-unavailable', done);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mega:cast-unavailable', done);
    };
  }, [native, cast.supported, canLoadCast, revision]);

  const showTVs = !!accountId && !cast.station && !cast.busy && !picker && !wireless.connected;
  useEffect(() => {
    if (!showTVs) return;
    let pending: AbortController | undefined;
    let timeout: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      if (document.hidden || pending) return;
      const request = new AbortController();
      pending = request;
      timeout = setTimeout(() => request.abort(), 6500);
      try {
        const result = await listTVs(request.signal);
        if (pending) {
          setDevices(result);
          setListError(false);
        }
      } catch {
        if (pending) { setDevices([]); setListError(true); }
      } finally {
        clearTimeout(timeout);
        if (pending) setLoading(false);
        pending = undefined;
      }
    };
    setLoading(true);
    setListError(false);
    void refresh();
    // Let a TV opened while the dialog is visible appear without resetting focus.
    const interval = setInterval(refresh, 8000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      clearTimeout(timeout);
      pending?.abort();
      pending = undefined;
    };
  }, [accountId, revision, showTVs]);

  async function pickWireless() {
    setPickerError(null);
    resetError();
    // AirPlay and Remote Playback apply to the existing media element. Never
    // route a previous station, or start sound on opening the dialog.
    try {
      if (needsPlayback) {
        await player.playStation(station);
        return;
      }
      const choice = wireless.showPicker();
      if (choice) {
        const request = new AbortController();
        setPicker(request);
        await waitForDevicePicker(choice, request.signal, 30_000);
      }
      close();
    } catch (error) {
      const name = (error as Error)?.name;
      if (name !== 'AbortError') setPickerError(name === 'NotFoundError' ? 'empty' : name === 'TimeoutError' ? 'timeout' : 'failed');
    } finally {
      setPicker(null);
    }
  }

  const retry = () => {
    resetError();
    setPickerError(null);
    cast.refresh();
    setRevision(n => n + 1);
  };
  const cancel = copy('general_cancel', 'İptal', 'Abbrechen', 'Cancel');
  return <DialogContent overlayClassName="bg-black/55 backdrop-blur-none"
    className="radio-theme block max-h-[calc(100dvh-40px)] w-[calc(100%-40px)] max-w-[320px] overflow-y-auto overscroll-contain rounded-[6px] border-[#292929] bg-black p-4 text-white shadow-none sm:rounded-[6px]"
    onCloseAutoFocus={event => { event.preventDefault(); restoreFocus(); }}
    dismiss={<DialogClose aria-label={copy('general_close', 'Kapat', 'Schließen', 'Close')}
      className="absolute end-3 top-3 grid size-11 place-items-center rounded-full text-[#ccc] hover:text-white"><X size={19} /></DialogClose>}>
    <DialogTitle className="flex min-h-[38px] items-center pe-10 text-[17px] font-bold leading-5 tracking-normal">{title}</DialogTitle>
    <DialogDescription className="mb-3 break-words text-sm text-[#bcbcc2]">{station.name}</DialogDescription>
    {cast.busy || picker ? <>
      <div className={row} role="status"><Spinner />{copy('cast_connecting', 'Bağlanıyor…', 'Verbinden…', 'Connecting…')}</div>
      <button type="button" className={row} onClick={picker ? () => picker.abort() : cast.cancelTransfer}>{cancel}</button>
    </> : cast.station ? <>
      <div className={row}><Radio size={20} />{cast.deviceName || 'Google Cast'}</div>
      {!selected && <button type="button" className={row} onClick={sendCast}>
        {copy('cast_this_station', 'Bu radyoyu aktar', 'Diesen Sender übertragen', 'Cast this station')}
      </button>}
      <button type="button" className={row + ' text-[#ff65ac]'} onClick={() => { cast.stopCasting(); close(); }}>
        {copy('cast_stop', 'Aktarımı durdur', 'Übertragung beenden', 'Stop casting')}
      </button>
    </> : <>
      {native && <button type="button" onClick={pickWireless} className={row} disabled={player.isLoading && !wireless.connected}>
        {needsPlayback ? <Play size={21} /> : wireless.airPlay ? <Airplay size={22} /> : <Cast size={22} />}
        <span className="flex-1">{needsPlayback ? copy('cast_start_radio', 'Radyoyu çal', 'Sender abspielen', 'Play station') : nativeName}
          <span className={hint}>{wireless.connected
            ? copy('cast_change', 'Bağlı · Çıkışı değiştir', 'Verbunden · Ausgabe ändern', 'Connected · Change output')
            : ready ? copy('cast_choose_device', 'Cihazları göster', 'Geräte anzeigen', 'Show devices')
            : wireless.airPlay
              ? copy('cast_play_airplay', 'Ardından AirPlay cihazını seç', 'Danach AirPlay-Gerät auswählen', 'Then choose an AirPlay device')
              : copy('cast_play_first', 'Ardından aktarılacak cihazı seç', 'Danach Gerät auswählen', 'Then choose a device')}</span>
        </span><ChevronRight size={16} />
      </button>}
      {cast.supported && !wireless.connected && <button type="button" className={row} onClick={sendCast}>
        <Cast size={22} /><span className="flex-1">Google Cast
          <span className={hint}>{cast.isAvailable
            ? copy('cast_choose_device', 'Cihazları göster', 'Geräte anzeigen', 'Show devices')
            : copy('cast_find', 'Yakındaki cihazları ara', 'Geräte in der Nähe suchen', 'Search for nearby devices')}</span>
        </span><ChevronRight size={16} />
      </button>}
      {!native && !cast.supported && (checking ? <div className={row} role="status"><Spinner />
        {copy('cast_check', 'Cihazlar aranıyor…', 'Suche nach Geräten…', 'Looking for devices…')}</div>
        : <p className={hint + ' mb-3'}>{copy('cast_no_browser', 'Bu tarayıcı cihaz seçiciyi açamıyor. AirPlay için Safari’yi, Google Cast için bilgisayarda veya Android’de Chrome’u kullanın.',
          'Für AirPlay bitte Safari und für Google Cast Chrome auf Android oder dem Computer verwenden.',
          'This browser cannot open a device picker. Try Safari for AirPlay or Chrome on Android or desktop for Google Cast.')}</p>)}
      {!wireless.connected && <>
        <h3 className="border-t border-white/[.13] py-3 text-[13px] font-medium text-[#a5a5ad]">MegaRadio TV</h3>
        {loading ? <div className={row} role="status"><Spinner />{copy('cast_search_tv', 'TV’ler aranıyor…', 'Suche nach TVs…', 'Looking for TVs…')}</div>
        : !accountId ? <a className={row} href={withAuthReturnTo(getLocalizedUrl('/login'), window.location.pathname)}>
          <LogIn size={20} /><span className="flex-1">{copy('cast_account', 'TV’lerini görmek için giriş yap', 'Anmelden, um gekoppelte TVs zu sehen', 'Sign in to see paired TVs')}</span><ChevronRight size={16} /></a>
        : <>
          {targets.map(tv => <button key={tv.deviceId} className={row} type="button"
            onClick={() => online(tv) ? sendTV(tv) : retry()}>
            <Tv className="shrink-0" size={21} /><span className="flex-1 break-words">{tv.deviceName}</span><ChevronRight size={16} />
          </button>)}
          {!targets.length && <p className={hint + ' mb-3'} role="status">{listError
            ? copy('cast_list_error', 'TV listesi alınamadı.', 'TV-Liste nicht verfügbar.', 'Could not load TVs.')
            : devices.length
            ? copy('cast_tv_none_online', 'Çevrimiçi TV yok. TV’de MegaRadio’yu aç.', 'Kein TV online. Öffne MegaRadio auf dem TV.', 'No TVs online. Open MegaRadio on your TV.')
            : copy('cast_tv_empty', 'Hesabında eşleşmiş TV yok.', 'Keine TVs gekoppelt.', 'No TVs paired with your account.')}</p>}
          <a className={row} href={getLocalizedUrl('/tv')}><Tv size={20} />
            {copy('cast_connect_tv', 'TV koduyla eşleştir', 'Mit TV-Code koppeln', 'Pair with TV code')}</a>
        </>}
      </>}
      {!wireless.connected && (accountId || (!native && !cast.supported && canLoadCast)) &&
      <button className={row} type="button" onClick={retry} disabled={loading || checking}>
        <RefreshCw size={17} />{copy('cast_refresh', 'Yeniden ara', 'Erneut suchen', 'Search again')}
      </button>}
    </>}
    {!cast.busy && !picker && (failure || pickerError) && <p className="text-xs leading-[18px] text-[#ffa9ce]" role="alert">
      {failure === 'timeout' || pickerError === 'timeout'
        ? copy('cast_timeout', 'Cihazdan yanıt gelmedi. Tekrar deneyin.', 'Keine Antwort vom Gerät. Bitte erneut versuchen.', 'No response from the device. Try again.')
        : pickerError === 'empty'
        ? copy('cast_empty', 'Uyumlu cihaz bulunamadı.', 'Kein passendes Gerät gefunden.', 'No compatible device found.')
        : copy('cast_connection_failed', 'Yayın aktarılamadı. Lütfen tekrar deneyin.', 'Übertragung fehlgeschlagen. Versuche es erneut.', 'Unable to cast. Please try again.')}
    </p>}
  </DialogContent>;
}
