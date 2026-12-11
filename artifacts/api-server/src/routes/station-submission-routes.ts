import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import sharp from 'sharp';
import { stationRequestInput, stationSubmissionInput } from '@workspace/api-zod';
import { pgSaveFeedback } from '../data/postgres-content-store';
import { deleteFromS3, uploadToS3 } from '../services/s3-storage';
import { logger } from '../utils/logger';
import { feedbackRateLimitKey } from './public-feedback-routes';

const maxLogoBytes = 500_000;
const maxLogoSide = 300;
const logoFormats = new Set(['png', 'jpeg', 'webp', 'gif']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxLogoBytes, files: 1, fields: 7, fieldSize: 8 * 1024 },
}).single('logo');

export function registerStationSubmissionRoutes(app: Express) {
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: feedbackRateLimitKey,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many submissions. Please try again later.' },
  });

  app.post('/api/station-requests', limiter, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.is('application/json')) return void res.status(415).json({ success: false });
    const parsed = stationRequestInput.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ success: false });
    const { name, email, stream_url, country, description } = parsed.data;
    const message = [`Station URL: ${stream_url}`, country && `Country: ${country}`, description].filter(Boolean).join('\n');
    try {
      await pgSaveFeedback(null, { type: 'general', subject: `Station request: ${name}`, message, email, status: 'open' });
      res.status(201).json({ success: true });
    } catch (error) {
      logger.error('[station-requests] Submission persistence failed');
      res.status(503).json({ success: false });
    }
  });

  app.post('/api/station-submissions', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  }, limiter, (req, res, next) => {
    if (!req.is('multipart/form-data')) {
      return void res.status(415).json({ success: false, error: 'Multipart form data is required' });
    }
    upload(req, res, error => {
      if (!error) return next();
      if (error instanceof multer.MulterError && error.field === 'logo') {
        return void res.status(400).json({ success: false, errors: { logo: 'Invalid logo' } });
      }
      return void res.status(400).json({ success: false, error: 'Invalid submission' });
    });
  }, async (req, res) => {
    const parsed = stationSubmissionInput.safeParse(req.body);
    if (!parsed.success) {
      const errors = Object.fromEntries(parsed.error.issues.map(issue => [String(issue.path[0] || 'form'), issue.message]));
      return void res.status(400).json({ success: false, errors });
    }

    let logo: Buffer | undefined;
    if (req.file) {
      try {
        const image = sharp(req.file.buffer, { limitInputPixels: maxLogoSide ** 2, failOn: 'warning' });
        const { format, width, height } = await image.metadata();
        if (!format || !logoFormats.has(format) || !width || !height || width > maxLogoSide || height > maxLogoSide) {
          throw new Error('Logo outside accepted image limits');
        }
        logo = await image.webp().toBuffer();
      } catch {
        return void res.status(400).json({ success: false, errors: { logo: 'Invalid logo' } });
      }
    }

    const station = parsed.data;
    let logoKey: string | undefined;
    try {
      const details = [`Stream URL: ${station.stream_url}`];
      if (station.genre) details.push(`Genre: ${station.genre}`);
      if (station.website) details.push(`Website: ${station.website}`);
      if (station.country) details.push(`Country: ${station.country}`);
      if (station.state) details.push(`City: ${station.state}`);
      if (logo) {
        logoKey = `station-logos/submission-${randomUUID()}/logo.webp`;
        details.push(`Logo: ${await uploadToS3(logoKey, logo)}`);
      }
      await pgSaveFeedback(null, {
        type: 'general',
        subject: `Station submission: ${station.name}`,
        email: station.email,
        message: details.join('\n'),
        status: 'open',
      });
      return void res.status(201).json({ success: true });
    } catch {
      if (logoKey) await deleteFromS3(logoKey);
      logger.error('[station-submissions] Submission persistence failed');
      return void res.status(503).json({ success: false, error: 'Station submissions are temporarily unavailable.' });
    }
  });
}
