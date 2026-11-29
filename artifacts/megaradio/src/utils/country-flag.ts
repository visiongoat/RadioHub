import { CODE_TO_COUNTRY, getCountryCodeFromName } from '@workspace/seo-shared/seo-config';

export function knownCountryCode(name: string): string | undefined {
  return getCountryCodeFromName(name) ?? Object.entries(CODE_TO_COUNTRY).find(([, country]) => country === name)?.[0];
}

export function countryFlagUrl(code: string | null | undefined): string | undefined {
  return code && /^[a-z]{2}$/i.test(code) ? `https://flagcdn.com/${code.toLowerCase()}.svg` : undefined;
}
