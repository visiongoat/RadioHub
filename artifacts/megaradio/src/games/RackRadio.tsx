import { MegaNote } from './TableArt'
import { StationLogo } from '@/components/ui/station-logo'
import { GameDialog as DialogContent } from '@/games/GameDialog'
import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Music2, Pause, Play } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { StationWithCountry as Station } from '@workspace/db-shared/schema'
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'

import type { Room, Table } from './connection'

export function RackRadio({ room, table }: { room: Room; table: Table }) {
  const { online, send } = room
  const [share, setShare] = useState(() => {
    try {
      return localStorage.getItem('mega.shareTableRadio') !== 'off'
    } catch {
      return true
    }
  })
  const {
    currentStation,
    isPlaying,
    isLoading,
    isMuted,
    volume,
    hasError,
    playStation,
    pauseStation,
    resumeStation,
  } = useGlobalPlayer()
  const playing = isPlaying && !isLoading && !isMuted && volume > 0 && !hasError
  const id = playing && share ? currentStation?._id : undefined
  useEffect(() => {
    if (!online) return
    const update = () => send('listening', { id: id || null, table: table.id })
    update()
    if (!id) return
    const heartbeat = setInterval(update, 15000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(heartbeat)
      document.removeEventListener('visibilitychange', update)
    }
  }, [online, send, id, table.id])
  const canSuggest = room.member && table.host && table.state.winner === null && online
  // Hiding the panel must keep the player and the listening heartbeat mounted.
  const [hidden, hide] = useState(() => {
    try {
      return localStorage.getItem('mega.hideRackRadio') === '1'
    } catch {
      return false
    }
  })
  const label = hidden ? 'Istaka radyosunu göster' : 'Istaka radyosunu gizle'
  const [open, show] = useState(false)
  const [text, edit] = useState('')
  const [term, search] = useState('')
  useEffect(() => {
    const t = setTimeout(() => search(text.trim()), 280)
    return () => clearTimeout(t)
  }, [text])
  const stations = useQuery({
    queryKey: ['/api/stations/precomputed', 'rack', term],
    enabled: open,
    staleTime: 60000,
    retry: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ search: term, limit: '12', slim: '1' })
      const response = await fetch('/api/stations/precomputed?' + params, { signal })
      if (!response.ok) throw Error()
      const data = await response.json()
      const list: Station[] = data.data ?? data.stations ?? []
      return list.filter((s) => s._id && (s.url || s.urlResolved))
    },
  })
  return (
    <>
      <button
        className="mg-tuner-toggle"
        type="button"
        aria-expanded={!hidden}
        title={label}
        aria-label={label}
        onClick={() => {
          hide(!hidden)
          try {
            localStorage.setItem('mega.hideRackRadio', hidden ? '0' : '1')
          } catch {}
        }}
      >
        {hidden ? <ChevronRight /> : <ChevronLeft />}
      </button>
      <div className="mg-tuner" hidden={hidden}>
        <button onClick={() => show(true)} aria-label="Radyo seç">
          <span>{currentStation?.name || 'Radyo seç'}</span>
          <i>
            <MegaNote />
          </i>
        </button>
        <button
          aria-label={!currentStation ? 'Radyoları aç' : isPlaying ? 'Radyoyu duraklat' : 'Radyoyu dinle'}
          disabled={isLoading}
          onClick={() => (!currentStation ? show(true) : isPlaying ? pauseStation() : resumeStation())}
        >
          <i className={playing ? 'lit' : ''} /> FM
          {isPlaying ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <Dialog
          open={open}
          onOpenChange={(v) => {
            show(v)
            if (!v) edit('')
          }}
        >
          <DialogContent
            className="mg mg-dialog mg-radio-dialog mg-table-panel"
            onOpenAutoFocus={(e) => {
              e.preventDefault()
              ;(e.currentTarget as HTMLElement)
                .querySelector<HTMLButtonElement>('.mg-dismiss')
                ?.focus({ preventScroll: true })
            }}
          >
            <DialogTitle>Istaka radyosu</DialogTitle>
            <DialogDescription className="sr-only">
              Yayını yalnız sen duyarsın. Her oyuncu kendi radyosunu seçer.
            </DialogDescription>
            {currentStation && (
              <button
                className="mg-now"
                disabled={isLoading}
                onClick={isPlaying ? pauseStation : resumeStation}
              >
                <span className="mg-radio-note">
                  <Music2 size={20} />
                </span>
                <strong>
                  {currentStation.name}
                  <small>
                    {isLoading
                      ? 'Bağlanıyor…'
                      : hasError
                        ? 'Yayın açılamadı'
                        : isPlaying
                          ? 'Şimdi çalıyor'
                          : 'Duraklatıldı'}
                  </small>
                </strong>
                {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
              </button>
            )}
            <div className="mg-tuner-search">
              <img src="/icons/home-search/search-normal.svg" width="19" height="19" alt="" />
              <input
                aria-label="Radyo ara"
                placeholder="Radyo ara"
                type="text"
                inputMode="search"
                autoComplete="off"
                value={text}
                onChange={(e) => edit(e.target.value)}
              />
              {text && (
                <button aria-label="Aramayı temizle" onClick={() => edit('')}>
                  <img alt="" width="18" src="/icons/home-search/close-circle.svg" />
                </button>
              )}
            </div>
            {!text && (table.station || (canSuggest && currentStation)) && (
              <div className="mg-suggestion">
                {table.station && (
                  <button onClick={() => edit(table.station!.name)}>
                    Masanın önerisi · {table.station.name}
                  </button>
                )}
                {canSuggest &&
                  (table.station ? (
                    <button onClick={() => room.send('radio', { station: null })}>Öneriyi kaldır</button>
                  ) : (
                    currentStation && (
                      <button onClick={() => room.send('radio', { station: { id: currentStation._id } })}>
                        Bu radyoyu masaya öner
                      </button>
                    )
                  ))}
              </div>
            )}
            <div className="mg-list" aria-live="polite">
              {stations.isPending || term !== text.trim() ? (
                'Radyolar yükleniyor…'
              ) : stations.isError ? (
                <button onClick={() => void stations.refetch()}>
                  Radyo listesine ulaşılamadı. Tekrar dene
                </button>
              ) : stations.data.length ? (
                stations.data.map((s) => (
                  <button
                    key={s._id}
                    className="mg-row"
                    onClick={() => {
                      if (s._id === currentStation?._id && !hasError) {
                        if (!isPlaying) void resumeStation()
                      } else void playStation(s)
                      edit('')
                      show(false)
                    }}
                  >
                    <span className="mg-radio-note">
                      {s.favicon || s.localImagePath ? (
                        <StationLogo station={s} size="xs" className="absolute inset-0" alt="" />
                      ) : (
                        <Music2 size={15} />
                      )}
                    </span>
                    <strong>{s.name}</strong>
                    <Play size={16} />
                  </button>
                ))
              ) : (
                'Radyo bulunamadı.'
              )}
            </div>
            <label className="mg-radio-share">
              <input
                type="checkbox"
                checked={share}
                onChange={(e) => {
                  const yes = e.currentTarget.checked
                  setShare(yes)
                  try {
                    localStorage.setItem('mega.shareTableRadio', yes ? 'on' : 'off')
                  } catch {}
                }}
              />
              Dinlediğim radyoyu masada göster
            </label>
          </DialogContent>
        </Dialog>
      </div>
    </>
  )
}
