import { z } from 'zod';
import { publicFeedbackInput } from './public-feedback';

export const stationRequestKind = z.enum(['claim', 'update', 'remove', 'rights']);
export const stationCaseStatus = z.enum(['pending', 'review', 'approved', 'rejected', 'revoked']);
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
      .min(12)
      .max(3000)
      .refine((v) => !v.includes('\0')),
    attested: z.literal(true),
  })
  .strict()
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
