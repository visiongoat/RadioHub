import type { Express, RequestHandler } from 'express';
import { getPublicStationByIdentifier } from '../data/station-read-store';
import {
  cancelPushCampaign,
  extendIosCampaign,
  listCampaignAudiences,
  listCampaignTargets,
  listPushCampaigns,
  parseCampaignDraft,
  savePushDraft,
  schedulePushCampaign,
} from '../services/admin-push-campaigns';

const path = '/api/admin/push-campaigns';
const isId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);

const jsonMutation: RequestHandler = (req, res, next) => {
  if (!req.is('application/json')) {
    res.status(415).json({ error: 'JSON content is required.' });
    return;
  }
  next();
};

export function registerAdminPushCampaignRoutes(app: Express, requireAdmin: RequestHandler) {
  app.get(path, requireAdmin, async (_req, res) => {
    const [campaigns, targets, audiences] = await Promise.all([listPushCampaigns(), listCampaignTargets(), listCampaignAudiences()]);
    res.json({ campaigns, targets, audiences });
  });
  const save: RequestHandler = async (req, res) => {
    const id = req.params.id;
    const draft = parseCampaignDraft(req.body);
    if (!draft || (id !== undefined && !isId(id))) {
      res.status(400).json({ error: 'Enter a name and a valid title and message for each language.' });
      return;
    }
    if (draft.stationId && !await getPublicStationByIdentifier(draft.stationId)) {
      res.status(422).json({ error: 'The selected station could not be found.' });
      return;
    }
    const saved = await savePushDraft(draft, id);
    if (!saved) {
      res.status(409).json({ error: 'Only drafts can be edited.' });
      return;
    }
    res.status(id ? 200 : 201).json(saved);
  };
  app.post(path, requireAdmin, jsonMutation, save);
  app.put(`${path}/:id`, requireAdmin, jsonMutation, save);
  app.post(`${path}/:id/schedule`, requireAdmin, jsonMutation, async (req, res) => {
    const id = req.params.id;
    const ids = req.body?.targetDeviceIds;
    const audience = req.body?.audience;
    const when = req.body?.scheduledAt;
    const at = typeof when === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(when)
      ? new Date(when) : new Date(NaN);
    const now = Date.now();
    const validTest = audience === undefined && Array.isArray(ids) && ids.length > 0 && ids.length <= 10
      && new Set(ids).size === ids.length && ids.every(target => typeof target === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(target));
    const validLanguage = typeof audience?.language === 'string' && /^[a-z]{2,3}$/.test(audience.language);
    const validPlatform = ['all', 'ios', 'android'].includes(audience?.platform);
    const validAudience = ids === undefined && audience != null
      && ((validLanguage && audience.platform === undefined) || (validPlatform && (validLanguage || audience.language === null)))
      && (audience.kind === undefined || ['members','guests','all'].includes(audience.kind))
      && (audience.beforeIosBuild === undefined || (audience.platform === 'ios'
        && Number.isSafeInteger(audience.beforeIosBuild) && audience.beforeIosBuild > 0 && audience.beforeIosBuild <= 999999999))
      && Number.isSafeInteger(audience.expectedCount) && audience.expectedCount > 0;
    if (!isId(id) || (!validTest && !validAudience) || !Number.isFinite(at.getTime()) || at.toISOString() !== when
      || at.getTime() < now - 60_000 || at.getTime() > now + 90 * 86_400_000) {
      res.status(400).json({ error: 'Select test devices or a language audience and a valid send time within 90 days.' });
      return;
    }
    const result = await schedulePushCampaign(id, validTest ? ids : audience, at, validTest && req.body.keepDraft === true);
    if (result !== 'scheduled') {
      const errors = {
        conflict: 'Only drafts can be scheduled.',
        'unavailable-target': 'A selected test device is no longer available.',
        'audience-changed': 'The audience has changed. Refresh its device count and try again.',
        'missing-translation': 'Add a message in the audience language before scheduling.',
      };
      res.status(409).json({ error: errors[result] });
      return;
    }
    res.json({ state: result });
  });
  app.post(`${path}/:id/remaining-ios`, requireAdmin, jsonMutation, async (req, res) => {
    const count = req.body?.expectedCount;
    if (!isId(req.params.id) || !Number.isSafeInteger(count) || count < 1) {
      return void res.status(400).json({ error: 'Review the remaining device count.' });
    }
    if (!await extendIosCampaign(req.params.id, count)) {
      return void res.status(409).json({ error: 'Audience changed or campaign expired. Refresh and review the count.' });
    }
    res.json({ state: 'scheduled' });
  });
  app.post(`${path}/:id/cancel`, requireAdmin, jsonMutation, async (req, res) => {
    if (!isId(req.params.id) || !await cancelPushCampaign(req.params.id)) {
      res.status(409).json({ error: 'Only a pending scheduled campaign can be cancelled.' });
      return;
    }
    res.json({ state: 'cancelled' });
  });
}
