import { getPostgresPool } from "../postgres-runtime";
import type { Request } from "express";
import { classifyVisitorContext, normalizeVisitorCountry } from "../middleware/visitor-client-context";
import { isIPv4 } from 'node:net';
import ip3country from 'ip3country';
import { noteMemberActivity } from './member-presence';
import { normalizeVisitorIp, visitorAddress } from "../middleware/unique-visitor-tracking";
import { logger } from "../utils/logger";

export function loginDevice(headers: Record<string, unknown>, tokenType?: string, platform?: unknown): string | null {
  const agent = typeof headers["user-agent"] === "string" ? headers["user-agent"] : "";
  const declared = String(headers["x-megaradio-platform"] || platform || "").toLowerCase();
  const family = headers["x-megaradio-device"];
  if (declared === "ios" && (family === "ipad" || family === "iphone" || family === "tvos")) return family;
  if (declared === "android" && (family === "android-tablet" || family === "androidtv" || family === "android")) return family;
  const context = classifyVisitorContext({ userAgent: agent, platformHeader: declared });
  if (declared === "firetv" || /\bAFT\w+\b/i.test(agent)) return "firetv";
  if (["tizen", "webos", "tvos", "androidtv"].includes(context.platform)) return context.platform;
  if (tokenType === "tv" || context.channel === "tv" || declared === "tv") return "tv";
  if (declared === "macos" || declared === "mac" || context.platform === "desktop" && context.os === "macOS") return "macos";
  if (declared === "windows" || context.platform === "desktop" && context.os === "Windows") return "windows";
  if (declared === "ipad" || /iPad/i.test(agent) && context.channel === "app") return "ipad";
  if (declared === "iphone" || /iPhone/i.test(agent) && context.channel === "app") return "iphone";
  if (declared === "android-tablet" || context.platform === "android" && context.deviceType === "tablet") return "android-tablet";
  if (context.platform === "android" || context.platform === "ios") return context.platform;
  if (tokenType === "desktop" || context.platform === "desktop") return "desktop";
  if (tokenType === "web" || context.channel === "web") return "web";
  return tokenType === "mobile" ? "mobile" : null;
}

let lookupWarningLogged = false;

// Local IP2Location LITE lookup. No address is sent to a geolocation API.
// Never treat a private, documentation or carrier NAT address as a country.
export function networkCountry(value: unknown): string | null {
  const ip = normalizeVisitorIp(value);
  if (!ip || !isIPv4(ip)) return null;
  const [a, b, c] = ip.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)) return null;
  try {
    ip3country.init();
    return normalizeVisitorCountry(ip3country.lookupStr(ip));
  } catch {
    // An optional location hint must never reject a background login observation.
    if (!lookupWarningLogged) {
      lookupWarningLogged = true;
      logger.warn("Local country lookup unavailable. Skipping network country hint.");
    }
    return null;
  }
}

// The app reports an OS region, not GPS or a confirmed residence. Older
// clients and browsers can use the same validated edge as visitor reporting.
export function loginCountry(req: Request) {
  const platform = req.headers["x-megaradio-platform"];
  if (platform === "ios" || platform === "android") {
    const region = normalizeVisitorCountry(req.headers["x-megaradio-region"]);
    if (region) return { code: region, source: "device" as const };
  }
  const address = visitorAddress(req);
  const code = address?.countryCode == null
    ? networkCountry(address?.ip) : normalizeVisitorCountry(address.countryCode);
  return code ? { code, source: "network" as const } : null;
}

// Throttle repeated session checks without suppressing a newly available
// country. Keep observation failures independent of authentication.
const recentlyObserved = new Map<string, { at: number; hint: string }>();
export async function observeLoginDevice(userId: string, req: Request, tokenType?: string, platform?: unknown) {
  noteMemberActivity(userId);
  const device = loginDevice(req.headers, tokenType, platform);
  if (!device) return;
  const country = loginCountry(req);
  const key = `${userId}:${device}`;
  const hint = country ? `${country.source}:${country.code}` : "";
  const now = Date.now();
  const last = recentlyObserved.get(key);
  if (last && last.at > now - 60 * 60 * 1000 && (!hint || last.hint === hint)) return;
  if (recentlyObserved.size >= 10000) {
    const oldest = recentlyObserved.keys().next().value;
    if (oldest) recentlyObserved.delete(oldest);
  }
  recentlyObserved.delete(key);
  const observation = { at: now, hint };
  recentlyObserved.set(key, observation);
  try {
    await getPostgresPool().query(`INSERT INTO user_login_devices AS d
      (user_id,device,last_seen_at,country_code,country_source,country_seen_at)
    VALUES ($1,$2,now(),$3,$4,CASE WHEN $3::text IS NOT NULL THEN now() END)
    ON CONFLICT (user_id,device) DO UPDATE SET
      last_seen_at=EXCLUDED.last_seen_at,
      country_code=COALESCE(EXCLUDED.country_code,d.country_code),
      country_source=COALESCE(EXCLUDED.country_source,d.country_source),
      country_seen_at=COALESCE(EXCLUDED.country_seen_at,d.country_seen_at)
    WHERE d.last_seen_at < EXCLUDED.last_seen_at - interval '1 hour'
       OR (EXCLUDED.country_code IS NOT NULL AND (d.country_code,d.country_source)
           IS DISTINCT FROM (EXCLUDED.country_code,EXCLUDED.country_source))`,
    [userId, device, country?.code ?? null, country?.source ?? null]);
  } catch (error) {
    if (recentlyObserved.get(key) === observation) recentlyObserved.delete(key);
    logger.warn({ err: error }, "Could not record authenticated device");
  }
}
