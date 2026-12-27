import { readMemberCampaignConsent, setMemberCampaignConsent } from '../data/member-campaign-consent';
import { rateLimit } from 'express-rate-limit';
import type { Express, Request, RequestHandler } from 'express';
import { findActiveAuthToken } from '../data/auth-token-store';
import { savePushToken, deactivatePushToken } from '../data/postgres-tv-store';
import { installationHash, iosPushBuild, releaseMobilePush } from '../data/mobile-push-registration';
import { normalizePushLocale, recordCampaignOpen } from '../services/admin-push-campaigns';

async function pushRegistrationOwner(req: Request): Promise<string | null | undefined> {
  const authorization = req.get('authorization');
  if (authorization !== undefined) {
    const bearer = authorization.match(/^Bearer (\S+)$/i)?.[1];
    return bearer ? (await findActiveAuthToken(bearer))?.userId : undefined;
  }
  const session = req.session as typeof req.session & { userId?: string; passport?: { user?: string } };
  return session?.userId || session?.passport?.user || null;
}

export function registerMobilePushRoutes(app: Express, requireAuth: RequestHandler) {
  // ==================== Push Notification Token Management ====================

  // Member preferences are never inferred from guest installs or profile updates.
  app.get('/api/user/campaign-push', requireAuth, async (req, res) => {
    const owner = (req.session as typeof req.session & {userId?: string})?.userId;
    if (!owner) return void res.sendStatus(401);
    const consent = await readMemberCampaignConsent(owner);
    if (!consent) return void res.sendStatus(404);
    res.set('Cache-Control', 'private, no-store').json(consent);
  });

  app.patch('/api/user/campaign-push', requireAuth, async (req, res) => {
    const owner = (req.session as typeof req.session & {userId?: string})?.userId;
    if (!owner) return void res.sendStatus(401);
    const { enabled, previous } = req.body ?? {};
    if (!req.is('application/json') || typeof enabled !== 'boolean' ||
        (previous !== null && typeof previous !== 'boolean') || Object.keys(req.body).length !== 2) {
      return void res.sendStatus(400);
    }
    const consent = await setMemberCampaignConsent(owner, enabled, previous);
    if (!consent) return void res.sendStatus(409);
    res.set('Cache-Control', 'private, no-store').json(consent);
  });

  // These endpoints never infer an owner from cookies and cannot subscribe a member.
  const guestLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
  app.post('/api/mobile/guest-push', guestLimit, async (req, res) => {
    const { installKey, token, platform, language, consent } = req.body ?? {};
    const installation = installationHash(installKey);
    if (!req.is('application/json') || req.get('authorization') || !installation || consent !== true ||
        !['ios','android'].includes(platform) || typeof token !== 'string' || token.length > 256 ||
        !/^(?:ExponentPushToken|ExpoPushToken)\[[a-zA-Z0-9_-]+\]$/.test(token)) {
      return void res.sendStatus(400);
    }
    const saved = await savePushToken({ token, platform, iosBuild: iosPushBuild(platform, req.get('user-agent')), language: normalizePushLocale(language),
      tokenType: 'expo', userId: null, installation, guestOptIn: true });
    res.sendStatus(saved ? 204 : 409);
  });
  app.post('/api/mobile/push-release', async (req, res) => {
    const installation = installationHash(req.body?.installKey);
    const owner = req.body?.owner ?? null;
    if (!req.is('application/json') || !installation ||
        (owner !== null && (typeof owner !== 'string' || !owner || owner.length > 128))) return void res.sendStatus(400);
    const reason = req.body.reason ?? 'logout';
    if (!['logout', 'permission', owner ? 'account-off' : 'guest-off'].includes(reason)) return void res.sendStatus(400);
    await releaseMobilePush(installation, owner, reason);
    res.sendStatus(204);
  });
  app.post('/api/mobile/guest-push-open', guestLimit, async (req, res) => {
    const installation = installationHash(req.body?.installKey);
    if (!req.is('application/json') || !installation ||
        !await recordCampaignOpen(req.body?.campaignId, req.body?.deliveryId, null, installation)) {
      return void res.sendStatus(400);
    }
    res.sendStatus(204);
  });

  app.post("/api/user/push-token", async (req, res) => {
    try {
      const { token, platform, deviceName, country, language, tokenType } = req.body;

      if (typeof token !== 'string' || !token || !platform) {
        return void res.status(400).json({ success: false, message: "token and platform are required" });
      }

      if (!['ios', 'android'].includes(platform)) {
        return void res.status(400).json({ success: false, message: "platform must be 'ios' or 'android'" });
      }

      const resolvedUserId = await pushRegistrationOwner(req);
      if (resolvedUserId === undefined) {
        return void res.status(401).json({ success: false, message: 'Sign in again to register notifications.' });
      }

      let detectedTokenType = tokenType || 'expo';
      if (!tokenType) {
        if (token.startsWith('ExponentPushToken[') || token.startsWith('ExpoPushToken[')) {
          detectedTokenType = 'expo';
        } else if (platform === 'ios') {
          detectedTokenType = 'apns';
        } else {
          detectedTokenType = 'fcm';
        }
      }

      const installation = installationHash(req.body.installKey);
      if (req.body.installKey !== undefined && (!installation || !resolvedUserId)) return void res.sendStatus(400);
      const saved = await savePushToken({ token, userId: resolvedUserId, installation, platform, tokenType: detectedTokenType, deviceName, country,
        iosBuild: iosPushBuild(platform, req.get('user-agent')), language: normalizePushLocale(language) });
      if (!saved) return void res.status(401).json({ success: false, message: 'Sign in to update this notification registration.' });

      res.json({ success: true, message: "Push token saved successfully" });
    } catch (error) {
      console.warn("[push] Could not update installation");
      res.status(500).json({ success: false, message: "Failed to save push token" });
    }
  });

  app.post('/api/user/push-campaign-open', requireAuth, async (req, res) => {
    const userId = (req.session as any).userId;
    if (!req.is('application/json') || !await recordCampaignOpen(req.body?.campaignId, req.body?.deliveryId, userId)) {
      return void res.status(400).json({ error: 'A valid campaign and delivery ID are required.' });
    }
    res.sendStatus(204);
  });

  app.delete("/api/user/push-token", async (req, res) => {
    try {
      const { token } = req.body;

      if (typeof token !== 'string' || !token) {
        return void res.status(400).json({ success: false, message: "token is required" });
      }

      const resolvedUserId = await pushRegistrationOwner(req);
      if (resolvedUserId === undefined) {
        return void res.status(401).json({ success: false, message: 'Sign in again to update notifications.' });
      }

      const result = await deactivatePushToken(token, resolvedUserId, req.body.logout === true);

      if (!result) {
        return void res.status(404).json({ success: false, message: "Push token not found" });
      }

      res.json({ success: true, message: "Push token deactivated" });
    } catch (error) {
      console.warn("[push] Could not deactivate installation");
      res.status(500).json({ success: false, message: "Failed to deactivate push token" });
    }
  });
}
