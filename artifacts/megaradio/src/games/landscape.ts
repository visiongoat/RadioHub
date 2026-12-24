export const phone = '(max-width: 760px), (max-height: 560px), (pointer: coarse) and (max-width: 1366px)'
type OrientationLock = ScreenOrientation & { lock?: (direction: 'landscape') => Promise<void> }
let owned = false
let requested = false
let timeout: number | undefined

function lock() {
  const orientation = screen.orientation as OrientationLock | undefined
  try {
    void orientation?.lock?.('landscape').catch(() => {})
  } catch {
    /* The stage also works without device rotation. */
  }
}

// Fullscreen needs the original tap. Waiting for the room snapshot loses
// transient activation in some browsers. A failed join must release the lock.
export function prepareLandscape(force = false) {
  if (!force && !window.matchMedia(phone).matches) return
  if (requested) return
  const root = document.documentElement
  requested = true
  // The optional casual fallback can take 15s before a seat is assigned.
  timeout = window.setTimeout(releaseLandscape, 20_000)
  if (document.fullscreenEnabled && !document.fullscreenElement && root.requestFullscreen) {
    try {
      void root.requestFullscreen({ navigationUI: 'hide' }).then(
        () => {
          owned = document.fullscreenElement === root
          if (requested) lock()
          else exitOwned()
        },
        () => {
          if (requested) lock()
        },
      )
      return
    } catch {
      /* iOS may expose only part of the API. */
    }
  }
  lock()
}
export function enterLandscape() {
  if (!requested) prepareLandscape(true)
  clearTimeout(timeout)
}
function exitOwned() {
  if (owned && document.fullscreenElement === document.documentElement) {
    void document.exitFullscreen().catch(() => {})
  }
  owned = false
}
export function exitedFullscreen() {
  if (!owned || document.fullscreenElement) return false
  releaseLandscape()
  return true
}
export function releaseLandscape() {
  clearTimeout(timeout)
  if (requested) {
    requested = false
    try {
      screen.orientation?.unlock?.()
    } catch {
      /* Unsupported */
    }
  }
  exitOwned()
}
