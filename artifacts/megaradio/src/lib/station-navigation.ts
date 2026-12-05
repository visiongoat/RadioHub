import { getLanguageFromPath } from '@workspace/seo-shared/seo-config';

const stationPath = /^\/(?:station|stations)\/[^/]+\/?$/;

export function isStationNavigationPath(path: string): boolean {
  return stationPath.test(getLanguageFromPath(path).cleanPath);
}

export function readStationOrigin(state: unknown, destination: string): string | undefined {
  if (!state || typeof state !== 'object' || !('stationOrigin' in state) || typeof state.stationOrigin !== 'string') return;
  const from = state.stationOrigin;
  if (!/^\/(?![\/\\])/.test(from) || /[\\\u0000-\u0020#]/.test(from)) return;
  const pathname = from.split('?')[0];
  const origin = getLanguageFromPath(pathname);
  if (origin.language !== getLanguageFromPath(destination).language || isStationNavigationPath(pathname)) return;
  if (!/^\/(?:$|genres(?:\/|$)|stations$|radios(?:\/|$)|search(?:\/|$)|regions(?:\/|$)|favorites$|profile\/favorites$|recommendations$|trending$|countries(?:\/|$)|users(?:\/|$))/.test(origin.cleanPath)) return;
  return from;
}

export function stationNavigationState(from: URL, to: URL, currentState: unknown, nextState: unknown) {
  if (from.origin !== to.origin || !isStationNavigationPath(to.pathname)) return nextState;
  const origin = isStationNavigationPath(from.pathname)
    ? readStationOrigin(currentState, to.pathname)
    : readStationOrigin({ stationOrigin: from.pathname + from.search }, to.pathname);
  if (!origin) return nextState;
  return { ...(nextState && typeof nextState === 'object' ? nextState : {}), stationOrigin: origin };
}

let selectionSequence = 0;
// In-memory only. A reload or a previously consumed history entry stays silent.
let pendingSelection: { href: string; id: number } | undefined;

export function stationSelectionState(from: URL, to: URL, state: unknown, userActivated: boolean, replace: boolean) {
  const fields = state && typeof state === 'object' ? state : {};
  const sameStation = getLanguageFromPath(from.pathname).cleanPath.replace(/\/$/, '')
    === getLanguageFromPath(to.pathname).cleanPath.replace(/\/$/, '');
  const isSelection = !replace && userActivated && !sameStation;
  const isCanonicalRedirect = replace && pendingSelection?.href === from.href
    && 'stationSelection' in fields && fields.stationSelection === pendingSelection.id;
  if (from.origin !== to.origin || !isStationNavigationPath(to.pathname) || (!isSelection && !isCanonicalRedirect)) {
    pendingSelection = undefined;
    return state;
  }
  pendingSelection = { href: to.href, id: ++selectionSequence };
  return { ...fields, stationSelection: pendingSelection.id };
}

export function consumeStationSelection(href: string, state: unknown): boolean {
  if (pendingSelection?.href !== href || !state || typeof state !== 'object'
    || !('stationSelection' in state) || state.stationSelection !== pendingSelection.id) return false;
  pendingSelection = undefined;
  return true;
}
