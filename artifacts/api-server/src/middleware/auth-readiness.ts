import type { RequestHandler } from 'express';
import { setTimeout as sleep } from 'node:timers/promises';

// A volume-backed deployment may briefly have no reachable API. Share one
// bounded readiness loop across waiting browsers, never their session data.
export function authReadiness(base: string, budgetMs = 18_000, intervalMs = 650) {
  let pending: Promise<boolean> | undefined;
  async function check() {
    const until = Date.now() + budgetMs;
    do {
      try {
        const response = await fetch(new URL('/readyz', base), {
          signal: AbortSignal.timeout(Math.max(1, Math.min(1400, until - Date.now()))),
          redirect: 'error',
        });
        if (response.ok && (await response.json() as { ready?: boolean }).ready === true) return true;
        await response.body?.cancel();
      } catch { /* Container starting or unreachable. Only poll the public health endpoint. */ }
      if (Date.now() + intervalMs >= until) return false;
      await sleep(intervalMs);
    } while (Date.now() < until);
    return false;
  }
  const wait: RequestHandler = async (req, res, next) => {
    pending ??= check().finally(() => { pending = undefined; });
    const ready = await pending;
    if (res.destroyed || res.writableEnded || req.aborted) return;
    res.set('Cache-Control', 'no-store');
    if (!ready) {
      res.set('Retry-After', '3').status(503).json({ error: 'Sign-in temporarily unavailable' });
    } else {
      next();
    }
  };
  return wait;
}
