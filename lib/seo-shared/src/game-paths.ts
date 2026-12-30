// The locale translates the directory. Only these permanent game identities
// may acquire a public route. Room IDs and invitations stay on the socket.
export const gamePaths = {
  classic: '/games/klasik-okey',
  '101': '/games/101-okey',
  canak: '/games/canak-okey',
  frekans: '/games/mega-frekans',
} as const;

export type GameKind = keyof typeof gamePaths;
const byPath = new Map<string, GameKind>(
  (Object.keys(gamePaths) as GameKind[]).map(kind => [gamePaths[kind], kind]),
);
export function gameKindFromPath(englishPath: string): GameKind | undefined {
  return byPath.get(englishPath.replace(/\/$/, ''));
}

// Public campaign links are equivalent to the clean URL. Treat any other
// parameter as potentially private, including new invitation formats.
export function hasGameSessionParams(url: string): boolean {
  const query = url.split('#', 1)[0].split('?').slice(1).join('?');
  let privateQuery = false;
  new URLSearchParams(query).forEach((_, key) => {
    if (!/^(?:utm_[a-z0-9_]+|gclid|gbraid|wbraid|fbclid|msclkid)$/i.test(key)) privateQuery = true;
  });
  return privateQuery;
}
