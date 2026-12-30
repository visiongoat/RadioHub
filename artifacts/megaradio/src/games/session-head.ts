import { createContext, useContext, useLayoutEffect, useState } from 'react'

export const GameSessionTitle = createContext<(title: string) => void>(() => {})

export function useGameSessionTitle(name?: string) {
  const setTitle = useContext(GameSessionTitle)
  useLayoutEffect(() => {
    if (!name) return
    setTitle(name + ' | Mega Radio')
    return () => setTitle('')
  }, [name, setTitle])
}

// Keep table IDs, player names and invites off public URLs. Suspend the
// normal SPA head while playing, even if a page-data request finishes late.
export function useSessionHead() {
  const [title, setTitle] = useState('')
  useLayoutEffect(() => {
    if (!title) return
    const previous = document.title
    const existing = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')
    const robots = existing ?? document.createElement('meta')
    const content = robots.content
    robots.name = 'robots'
    robots.content = 'noindex, follow'
    if (!existing) document.head.appendChild(robots)
    document.title = title
    return () => {
      if (document.title === title) document.title = previous
      if (existing) robots.content = content
      else robots.remove()
    }
  }, [title])
  return { inSession: !!title, setTitle }
}
