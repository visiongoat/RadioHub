import type { Express, Request, RequestHandler, Response } from 'express';
import { directPairBlocked, withAllowedDirectPair } from '../data/direct-chat-safety';
import { chatService } from '../services/chat-service';
import { getRequestState, respondToRequest } from '../services/social-requests';
import { respondSocialError } from '../services/social-usage';
import { logger } from '../utils/logger';

export function registerSocialUsageRoutes(app: Express, requireAuth: RequestHandler) {
  const route = (run: (actor: string, req: Request, res: Response) => Promise<void>): RequestHandler =>
    async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      const session = (req as any).session;
      const actor = session?.user?.userId || session?.userId;
      if (!actor) return void res.status(401).json({ error: 'Not authenticated' });
      try { await run(actor, req, res); }
      catch (error: any) {
        if (respondSocialError(res, error)) return;
        if (error?.status === 403) return void res.status(403).json({ error: 'Conversation unavailable' });
        logger.error('Unable to access social usage:', error);
        res.status(500).json({ error: 'Social usage unavailable' });
      }
    };
  const request = route(async (actor, req, res) => {
    const partner = String(req.params.partnerId).toLowerCase();
    if (!/^[a-f0-9]{24}$/.test(partner) || actor === partner) {
      return void res.status(400).json({ error: 'Invalid partner' });
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (await directPairBlocked(actor, partner)) return void res.status(403).json({ error: 'Conversation unavailable' });
      return void res.json({ state: await getRequestState(actor, partner) });
    }
    const action = req.body?.action;
    if (action !== 'accept' && action !== 'decline') return void res.status(400).json({ error: 'Invalid action' });
    const state = await withAllowedDirectPair(actor, partner, db => respondToRequest(db, actor, partner, action));
    chatService.sendToUser(actor, { type: 'chat:permissions', partnerId: partner });
    chatService.sendToUser(partner, { type: 'chat:permissions', partnerId: actor });
    res.json({ state });
  });
  app.get('/api/social/request/:partnerId', requireAuth, request);
  app.post('/api/social/request/:partnerId', requireAuth, request);
}
