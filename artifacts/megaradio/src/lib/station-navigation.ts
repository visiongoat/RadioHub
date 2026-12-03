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
