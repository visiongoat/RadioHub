import { memberPresence } from '../auth/member-presence';
import { chatService } from '../services/chat-service';
import type { Express, Request, Response } from 'express';
import type { MiddlewareFn } from '../middleware/auth';
import { pgAdminMemberDetails, pgAdminMemberSection } from '../data/admin-member-details';
import { pgSetMemberBan } from '../data/admin-member-access';
import { pgAssignMemberProduct } from '../data/postgres-billing-store';
import { adminMemberProduct } from '../utils/admin-member-product';

export function registerAdminMemberRoutes(app: Express, requireAdmin: MiddlewareFn) {
  app.post('/api/admin/users/presence', requireAdmin, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 200 ||
        ids.some(id => typeof id !== 'string' || !id || id.length > 128))
      return void res.status(400).json({ error: 'Invalid member list' });
    res.json(memberPresence(ids, id => chatService.isOnline(id)));
  });

  const root = '/api/admin/users/:id';
  app.get(root + '/details', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const data = await pgAdminMemberDetails(String(req.params.id));
    if (!data) return void res.status(404).json({ error: 'Member not found' });
    res.json(data);
  });

  app.get(root + '/details/:section', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const page = Number(req.query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000)
      return void res.status(400).json({ error: 'Invalid page' });
    const data = await pgAdminMemberSection(String(req.params.id), String(req.params.section), page);
    if (!data) return void res.status(404).json({ error: 'Unknown section' });
    res.json(data);
  });

  async function change(req: Request, res: Response, action: 'ban' | 'product') {
    const id = String(req.params.id);
    const session = req.session as { adminAuth?: { username?: string; id?: string };
      userId?: string; user?: { userId?: string } } | undefined;
    const actor = session?.adminAuth?.username;
    if (!actor || [session?.userId, session?.user?.userId, session?.adminAuth?.id].includes(id))
      return void res.status(403).json({ error: 'Cannot modify this account' });
    const { banned, plan } = req.body ?? {};
    if (action === 'ban' ? typeof banned !== 'boolean' : !adminMemberProduct(plan))
      return void res.status(400).json({ error: 'Invalid member action' });
    const changed = action === 'ban'
      ? await pgSetMemberBan(id, banned, actor)
      : await pgAssignMemberProduct(id, plan, actor);
    if (!changed) return void res.status(409).json({ error: 'Check the current account and subscription status' });
    res.json({ success: true });
  }
  app.post(root + '/ban', requireAdmin, (req, res) => change(req, res, 'ban'));
  app.post(root + '/product', requireAdmin, (req, res) => change(req, res, 'product'));
}
