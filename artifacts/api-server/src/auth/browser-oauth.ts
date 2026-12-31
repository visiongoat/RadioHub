import { PostgresSessionStore } from '../data/postgres-session-store';
import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { safeOAuthReturnTo } from './oauth-redirect';

type Provider = 'google' | 'apple';
type OAuthAttempt = {
  state: string;
  returnTo: string;
  language: string;
  expiresAt: number;
};
type OAuthSession = Request['session'] & { browserOAuth?: Partial<Record<Provider, OAuthAttempt>> };
type BrowserUser = { _id: string; email?: string; role?: string; status?: string; isActive?: boolean };
type AppleForm = { state?: unknown; code?: unknown; error?: unknown; id_token?: unknown; user?: unknown; browser_retry?: unknown };

function saveSession(req: Request) {
  return new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
}

const lifetime = 10 * 60_000;
const proofName = (state: string, secure: boolean) =>
  (secure ? '__Host-' : '') + 'mr-google-' + state.slice(4, 20);
const attemptKey = (state: string, proof: string) =>
  createHash('sha256').update('google:' + state + ':' + proof).digest('hex');

export async function beginBrowserOAuth(req: Request, provider: Provider, language: string) {
  const session = req.session as OAuthSession;
  const attempt = {
    state: 'web.' + randomBytes(32).toString('base64url'),
    returnTo: safeOAuthReturnTo(req.query.returnTo) || (language ? '/' + language : '/'),
    language: language || 'en',
    expiresAt: Date.now() + lifetime,
  };
  // Google returns by top-level GET. Bind each tab to its own host-only
  // proof, independent of connect.sid rotations or parallel sign-in attempts.
  if (provider === 'google' && req.sessionStore instanceof PostgresSessionStore && req.res) {
    const secure = !!session.cookie.secure || process.env.NODE_ENV === 'production';
    const proof = randomBytes(32).toString('base64url');
    await req.sessionStore.saveBrowserAttempt(attemptKey(attempt.state, proof), attempt, attempt.expiresAt);
    req.res.cookie(proofName(attempt.state, secure), proof, {
      secure, httpOnly: true, sameSite: 'lax', path: '/', maxAge: lifetime,
    });
    return attempt;
  }
  session.browserOAuth = { ...session.browserOAuth, [provider]: attempt };
  await saveSession(req);
  return attempt;
}

export function isBrowserOAuthState(value: unknown): value is string {
  return typeof value === 'string' && /^web\.[A-Za-z0-9_-]{43}$/.test(value);
}

export function browserOAuthAttempt(req: Request, provider: Provider) {
  return (req.session as OAuthSession | undefined)?.browserOAuth?.[provider];
}

export async function consumeBrowserOAuth(req: Request, provider: Provider, state: unknown) {
  if (provider === 'google' && isBrowserOAuthState(state) && req.sessionStore instanceof PostgresSessionStore) {
    const secure = !!req.session.cookie.secure || process.env.NODE_ENV === 'production';
    const name = proofName(state, secure);
    const proof = req.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(name + '='))?.slice(name.length + 1);
    if (proof && /^[A-Za-z0-9_-]{43}$/.test(proof)) {
      const match = await req.sessionStore.takeBrowserAttempt<OAuthAttempt>(attemptKey(state, proof));
      if (!match || match.state !== state || match.expiresAt <= Date.now()) return undefined;
      req.res?.clearCookie(name, { secure, httpOnly: true, sameSite: 'lax', path: '/' });
      return match;
    }
  }
  // Also honor session-bound attempts started before a rolling deployment.
  const attempt = browserOAuthAttempt(req, provider);
  if (!attempt || attempt.state !== state || attempt.expiresAt <= Date.now()) return undefined;
  delete (req.session as OAuthSession).browserOAuth?.[provider];
  await saveSession(req);
  return attempt;
}

export function browserOAuthFailure(res: Response, provider: Provider, attempt: OAuthAttempt | undefined, reason: 'failed' | 'cancelled' = 'failed') {
  const params = new URLSearchParams({ error: provider + '_auth_' + reason });
  if (attempt) params.set('returnTo', attempt.returnTo);
  res.redirect(303, `/${attempt?.language || 'en'}/login?${params}`);
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, character => {
    const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return entities[character];
  });
}

function sendBrowserPage(res: Response, language: string, title: string, body: string, script: string) {
  const nonce = randomBytes(18).toString('base64url');
  res.set({
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'Cache-Control': 'no-store',
  }).type('html').send(`<!doctype html><html lang="${escapeHtml(language)}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><main><p>${title}</p>${body}</main><script nonce="${nonce}">${script}</script></html>`);
}

/**
 * Apple's cross-site POST may arrive without the session cookie. Submitting once
 * from a top-level page on our origin allows the original cookie to be read.
 * The second request still needs the initiating browser's state and session.
 */
export function retryAppleFormInBrowser(res: Response, body: AppleForm) {
  if (body.browser_retry || !isBrowserOAuthState(body.state)) return false;
  const fields: Record<string, unknown> = {
    state: body.state, code: body.code, id_token: body.id_token, user: body.user, error: body.error,
    browser_retry: '1',
  };
  const inputs = Object.entries(fields).filter((pair): pair is [string, string] =>
    typeof pair[1] === 'string' && pair[1].length <= 16_384)
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`).join('');
  sendBrowserPage(res, 'en', 'Continue to MegaRadio',
    `<form id="continue" method="post" action="/api/auth/apple/callback">${inputs}<noscript><button>Continue</button></noscript></form>`,
    "document.getElementById('continue').submit();");
  return true;
}

export async function finishBrowserOAuth(req: Request, res: Response, user: BrowserUser, attempt: OAuthAttempt) {
  if ((user.status && user.status !== 'active') || user.isActive === false) throw new Error('Inactive OAuth account');
  await new Promise<void>((resolve, reject) => req.login(user, error => error ? reject(error) : resolve()));
  req.session.user = { userId: String(user._id), email: user.email || '', role: user.role || 'user', rememberMe: false };
  req.session.cookie.sameSite = 'lax';
  await saveSession(req);
  const destination = safeOAuthReturnTo(attempt.returnTo) || '/' + attempt.language;
  const label = attempt.language === 'tr' ? 'MegaRadio’ya devam et' : 'Continue to MegaRadio';
  // Complete on a browser-only URL before visiting a path also claimed by the app.
  sendBrowserPage(res, attempt.language, label, `<a id="destination" href="${escapeHtml(destination)}">${label}</a>`,
    "location.replace(document.getElementById('destination').href);");
}
