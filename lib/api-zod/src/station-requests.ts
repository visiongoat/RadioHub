import { z } from 'zod';
import { publicFeedbackInput } from './public-feedback';

export const stationRequestKind = z.enum(['claim', 'update', 'remove', 'rights']);
export const stationCaseStatus = z.enum(['pending', 'review', 'approved', 'rejected', 'revoked']);
const proposedText = (limit: number) => z.string().trim().min(1).max(limit).regex(/^[^\x00-\x1f\x7f]+$/);
const proposedUrl = proposedText(2048).url().regex(/^https?:\/\/[^\s/@?#\\]+(?:[/?#][^\s\\]*)?$/i);

// Listener suggestions are evidence for review. Only public descriptive fields belong here.
export const stationChanges = z.object({
  name: proposedText(160),
  genres: z.array(proposedText(100)).min(1).max(24).refine(tags => new Set(tags).size === tags.length),
  logoUrl: proposedUrl,
  streamUrl: proposedUrl,
  website: proposedUrl,
  country: proposedText(100),
  city: proposedText(100),
  language: proposedText(100),
  description: z.string().trim().min(1).max(2000).refine(value => !value.includes('\0')),
  frequency: proposedText(60),
  codec: proposedText(40),
  bitrate: z.number().int().positive().max(9999),
  mediaGroup: proposedText(160),
  socialUrl: proposedUrl,
  other: proposedText(500),
  sourceUrl: proposedUrl,
}).partial().strict().refine(fields => Object.entries(fields).some(([key, value]) => key !== 'sourceUrl' && value !== undefined));

export const stationCaseInput = z
  .object({
    stationId: z
      .string()
      .max(128)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
    contentUrl: z
      .string()
      .trim()
      .max(2048)
      .url()
      .regex(/^https?:\/\/[^\s/@?#\\]+(?:[/?#][^\s\\]*)?$/i)
      .optional(),
    kind: stationRequestKind,
    changes: stationChanges.optional(),
    name: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[^\x00-\x1f\x7f]+$/),
    email: publicFeedbackInput.shape.email.toLowerCase(),
    details: z
      .string()
      .trim()
      .max(3000)
      .refine((v) => !v.includes('\0')),
    attested: z.literal(true),
  })
  .strict()
  .refine(input => input.changes ? input.kind === 'update' : input.details.length >= 12)
  .refine((input) => (input.stationId ? !input.contentUrl : input.kind === 'rights' && !!input.contentUrl));

export const stationCaseStart = z
  .object({
    input: stationCaseInput,
    challenge: z.string().max(200),
    answer: z.string().regex(/^\d{1,2}$/),
    language: z.enum(['tr', 'de', 'en']).default('en'),
  })
  .strict();

export const stationCaseVerify = z
  .object({
    input: stationCaseInput,
    id: z.string().uuid(),
    code: z.string().regex(/^\d{6}$/),
  })
  .strict();

export const stationCaseReview = z
  .object({
    status: stationCaseStatus.exclude(['pending']),
    version: z.number().int().nonnegative(),
    note: z
      .string()
      .trim()
      .min(5)
      .max(1500)
      .refine((v) => !v.includes('\0')),
    authorityChecked: z.boolean(),
    publicReason: z
      .string()
      .trim()
      .min(5)
      .max(900)
      .regex(/^[^\x00-\x08\x0b-\x1f\x7f]+$/)
      .optional(),
  })
  .strict()
  .refine((input) => (input.status === 'review' ? !input.publicReason : !!input.publicReason));
