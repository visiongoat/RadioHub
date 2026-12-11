import { z } from 'zod';

const singleLine = (max: number) => z.string().trim().max(max).regex(/^[^\x00-\x1f\x7f]*$/);
const webUrl = singleLine(2048).pipe(z.string().url().regex(/^https?:\/\/[^/@?#]+(?:[/?#]|$)/i));

export const stationSubmissionInput = z.object({
  name: singleLine(160).pipe(z.string().min(1)),
  email: z.string().trim().max(254).email(),
  stream_url: webUrl,
  genre: singleLine(100).optional(),
  website: z.union([z.literal(''), webUrl]).optional(),
  country: singleLine(100).optional(),
  state: singleLine(120).optional(),
}).strict();

export const stationRequestInput = stationSubmissionInput.pick({ name: true, stream_url: true, country: true }).extend({
  email: stationSubmissionInput.shape.email.optional(),
  description: z.string().trim().max(2000).refine(value => !value.includes('\0'), 'Invalid description').optional(),
});
