import { resolveToDbName } from '../utils/normalize-country';

// Older apps send the translated scope label "Global". Keep these optional
// browse filters separate from required country slugs in public URLs.
export function catalogCountry(value: unknown): string | undefined {
  const country = String(value ?? '').trim();
  if (!country || /^(global|all|null|undefined)$/i.test(country)) return undefined;
  return resolveToDbName(country) || country;
}
