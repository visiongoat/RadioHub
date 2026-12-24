import { useEffect, useRef, useState } from 'react'
import { Link } from 'wouter'
import { ChevronRight, Trophy } from 'lucide-react'
import { CODE_TO_COUNTRY } from '@workspace/seo-shared/seo-config'
import { apiRequest, queryClient } from '@/lib/queryClient'
import type { Room } from './connection'

function countryOptions() {
  const regions = new Intl.DisplayNames(['tr'], { type: 'region' })
  return Object.keys(CODE_TO_COUNTRY)
    .map((code) => code.toUpperCase())
    .filter((code) => /^[A-Z]{2}$/.test(code) && code !== 'ZZ')
    .map((code) => ({ code, name: regions.of(code) || CODE_TO_COUNTRY[code.toLowerCase()] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
}

type Props = {
  room: Pick<Room, 'account' | 'league' | 'online' | 'send'>
  settings: string
  start: () => void
}

export function LeagueEntry({ room, settings, start }: Props) {
  const { account, league, online, send } = room
  const viewer = league?.people.find((person) => person.id === league.me)
  const trophy = <Trophy color="#ffcf73" />
  if (viewer?.private)
    return (
      <Link href={settings} className="mg-row">
        {trophy}
        <strong>
          Lig maçı<small>Profilini herkese açık yap</small>
        </strong>
        <ChevronRight />
      </Link>
    )
  const ready = online && !!account && viewer?.id === account
  if (ready && !viewer.country) {
    return <LeagueCountry key={account} account={account} refresh={() => send('graph')} />
  }
  return (
    <button className="mg-row" disabled={!ready} onClick={start}>
      {trophy}
      <strong>
        Lig maçı bul
        <small>
          {league?.openLeague
            ? 'Serbest oyun ve arkadaş masaları da lige sayılır.'
            : league?.mixedLeague
              ? '2–4 üye · En çok 3 dk · +4 / +8 / +12'
              : '4 kişi · En çok 3 dk · +12 / −4'}
        </small>
      </strong>
      <ChevronRight />
    </button>
  )
}

function LeagueCountry({ account, refresh }: { account: string; refresh: () => void }) {
  const [options] = useState(countryOptions)
  const [country, select] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  async function save() {
    if (!country || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setFailed(false)
    try {
      // As on mobile, the league uses an explicit profile choice, never the radio catalog's region.
      const res = await apiRequest('PUT', '/api/auth/profile', {
        body: { preferences: { profileCountryCode: country } },
        signal: controller.signal,
      })
      const { user } = await res.json()
      if (user?._id !== account || user.preferences?.profileCountryCode !== country)
        throw new Error('Unconfirmed profile country')
      if (controller.signal.aborted) return
      void queryClient.invalidateQueries({ queryKey: ['/api/auth/me'] })
      refresh()
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <form
      className="mg-row mg-league-country"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <label htmlFor="mg-league-region">
        <Trophy color="#ffcf73" /> Lig için ülkeni seç
      </label>
      <small id="mg-region-info">Seçimin profiline kaydedilir. Bayrağın ligde görünür.</small>
      <select
        id="mg-league-region"
        aria-describedby="mg-region-info"
        required
        value={country}
        disabled={busy}
        onChange={(event) => {
          select(event.target.value)
          setFailed(false)
        }}
      >
        <option value="" disabled>
          Ülke seç
        </option>
        {options.map(({ code, name }) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
      <button className="mg-pill" disabled={!country || busy}>
        {busy ? 'Kaydediliyor…' : 'Kaydet'}
      </button>
      {failed && <small role="alert">Ülken kaydedilemedi. Tekrar dene.</small>}
    </form>
  )
}
