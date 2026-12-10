import { getPostgresPool } from "../postgres-runtime";
import { classifyVisitorContext } from "../middleware/visitor-client-context";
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

// Record coarse platform families only. Throttle repeated session checks and
// keep telemetry failure independent of authentication.
const recentlyObserved = new Map<string, number>();
export function observeLoginDevice(userId: string, headers: Record<string, unknown>, tokenType?: string, platform?: unknown) {
  const device = loginDevice(headers, tokenType, platform);
  if (!device) return;
  const key = `${userId}:${device}`;
  const now = Date.now();
  if ((recentlyObserved.get(key) || 0) > now - 60 * 60 * 1000) return;
  if (recentlyObserved.size >= 10000) {
    const oldest = recentlyObserved.keys().next().value;
    if (oldest) recentlyObserved.delete(oldest);
  }
  recentlyObserved.delete(key);
  recentlyObserved.set(key, now);
  void getPostgresPool().query(`INSERT INTO user_login_devices(user_id, device, last_seen_at)
    VALUES ($1,$2,now())
    ON CONFLICT (user_id,device) DO UPDATE SET last_seen_at=EXCLUDED.last_seen_at
    WHERE user_login_devices.last_seen_at < EXCLUDED.last_seen_at - interval '1 hour'`, [userId, device])
    .catch((error: unknown) => {
      recentlyObserved.delete(key);
      logger.warn({ err: error }, "Could not record authenticated device");
    });
}
