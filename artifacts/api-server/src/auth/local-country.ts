import { readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { createRequire } from 'node:module';
import { normalizeVisitorIp } from '../middleware/unique-visitor-tracking';
import { normalizeVisitorCountry } from '../middleware/visitor-client-context';
import { logger } from '../utils/logger';

const resolve = createRequire(import.meta.url).resolve;
const tables = new Map<number, Buffer>();
let warned = false;

// DB-IP Lite numeric ranges are sorted. Search by byte offset without allocating
// a JS object per range. Keep each family lazy and outside the server bundle.
function lookup(family: number, ip: bigint) {
  let data = tables.get(family);
  if (!data) {
    data = readFileSync(resolve(`@ip-location-db/dbip-country/dbip-country-ipv${family}-num.csv`));
    tables.set(family, data);
  }
  let lo = 0, hi = data.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const start = mid === 0 ? 0 : data.lastIndexOf(10, mid - 1) + 1;
    const newline = data.indexOf(10, start);
    const end = newline < 0 ? data.length : newline;
    const [from, to, country] = data.toString('ascii', start, end).trim().split(',');
    if (ip < BigInt(from)) hi = start;
    else if (ip > BigInt(to)) lo = end + 1;
    else return normalizeVisitorCountry(country);
  }
  return null;
}

export function networkCountry(value: unknown): string | null {
  const ip = normalizeVisitorIp(value);
  if (!ip) return null;
  try {
    if (isIPv4(ip)) {
      const [a,b,c,d] = ip.split('.').map(Number);
      if (a === 0 || a === 10 || a === 127 || a >= 224 ||
          (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
          (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) ||
          (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
          (a === 203 && b === 0 && c === 113)) return null;
      return lookup(4, BigInt(((a * 256 + b) * 256 + c) * 256 + d));
    }
    if (!/^[23]/.test(ip) || /^(2001:db8|2002|3fff):/.test(ip)) return null;
    const [left, right] = ip.split('::');
    const head = left.split(':'), tail = right ? right.split(':') : [];
    const words = [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail];
    return lookup(6, BigInt('0x' + words.map(word => word.padStart(4, '0')).join('')));
  } catch {
    if (!warned) logger.warn('Local country lookup unavailable. Skipping network country hint.');
    warned = true;
    return null;
  }
}
