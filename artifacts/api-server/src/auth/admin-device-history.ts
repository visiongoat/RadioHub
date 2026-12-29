import { getPostgresPool } from "../postgres-runtime";
import type { Request } from "express";
import { classifyVisitorContext, normalizeVisitorCountry } from "../middleware/visitor-client-context";
import { networkCountry } from './local-country';
export { networkCountry } from './local-country';
import { noteMemberActivity } from './member-presence';
import { visitorAddress } from "../middleware/unique-visitor-tracking";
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

function connectionCountry(req: Request) {
  const address = visitorAddress(req);
  if (!address) return null;
  // Railway supplies the address. The local database avoids accepting an
  // arbitrary country header, even if a client guesses its own public IP.
  if (process.env.RAILWAY_ENVIRONMENT_ID || address.countryCode == null) return networkCountry(address.ip);
  return normalizeVisitorCountry(address.countryCode);
}

function deviceRegion(req: Request) {
  const platform = req.headers["x-megaradio-platform"];
  return platform === "ios" || platform === "android"
    ? normalizeVisitorCountry(req.headers["x-megaradio-region"]) : null;
}

export function loginCountry(req: Request) {
  const region = deviceRegion(req);
  if (region) return { code: region, source: 'device' as const };
  const code = connectionCountry(req);
  return code ? { code, source: 'network' as const } : null;
}

// Called only after creating an identity. A later sign-in, session refresh,
// travel or a changed device region must never replace the signup observation.
export async function recordRegistrationCountry(userId: string, req: Request) {
  try {
    const code = connectionCountry(req);
    if (!code) return;
    await getPostgresPool().query(`INSERT INTO member_country_evidence AS e(user_id,registration_code)
      VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET registration_code=EXCLUDED.registration_code
      WHERE e.registration_code IS NULL`, [userId, code]);
  } catch (error) {
    logger.warn({ err: error }, "Could not record registration country");
  }
}

const recentlyObserved = new Map<string, { at: number; hint: string }>();
export async function observeLoginDevice(userId: string, req: Request, tokenType?: string, platform?: unknown) {
  noteMemberActivity(userId);
  const device = loginDevice(req.headers, tokenType, platform);
  if (!device) return;
  const network = connectionCountry(req);
  const region = deviceRegion(req);
  const key = `${userId}:${device}`;
  const hint = network || region ? `${network}:${region}` : "";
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
    await getPostgresPool().query(`
      WITH seen AS (
        INSERT INTO user_login_devices AS d (user_id,device,last_seen_at) VALUES ($1,$2,now())
        ON CONFLICT (user_id,device) DO UPDATE SET last_seen_at=EXCLUDED.last_seen_at
        WHERE d.last_seen_at < EXCLUDED.last_seen_at - interval '1 hour'
      )
      INSERT INTO member_country_evidence AS e
        (user_id,network_code,network_at,network_source,device_code,device_at)
      SELECT $1,$3,CASE WHEN $3::text IS NOT NULL THEN now() END,
        CASE WHEN $3::text IS NOT NULL THEN 'network' END,
        $4,CASE WHEN $4::text IS NOT NULL THEN now() END
      WHERE $3::text IS NOT NULL OR $4::text IS NOT NULL
      ON CONFLICT (user_id) DO UPDATE SET
        network_code=CASE WHEN e.network_at IS NULL OR EXCLUDED.network_at >= e.network_at
          THEN EXCLUDED.network_code ELSE e.network_code END,
        network_source=CASE WHEN e.network_at IS NULL OR EXCLUDED.network_at >= e.network_at
          THEN EXCLUDED.network_source ELSE e.network_source END,
        network_at=GREATEST(e.network_at,EXCLUDED.network_at),
        device_code=CASE WHEN e.device_at IS NULL OR EXCLUDED.device_at >= e.device_at
          THEN EXCLUDED.device_code ELSE e.device_code END,
        device_at=GREATEST(e.device_at,EXCLUDED.device_at)`, [userId,device,network,region]);
  } catch (error) {
    if (recentlyObserved.get(key) === observation) recentlyObserved.delete(key);
    logger.warn({ err: error }, "Could not record authenticated device");
  }
}
