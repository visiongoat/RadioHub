import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { getWebAnalyticsConsent, subscribeWebAnalyticsConsent } from "@/lib/web-analytics-consent";

const STORAGE_KEY = "megaradio:acquisition-source";
const campaignSources: Record<string, string> = {
  facebook: "facebook", instagram: "instagram", tiktok: "tiktok", youtube: "youtube",
  newsletter: "newsletter", partner: "partner", referral: "referral", bing: "bing-search",
};

function initialSource(): string | null {
  const params = new URLSearchParams(location.search);
  const campaign = params.get("utm_source")?.toLowerCase();
  const medium = params.get("utm_medium")?.toLowerCase();
  if (params.has("gclid") || campaign === "google" && ["cpc","ppc","paid","paid_search"].includes(medium || "")) return "google-ads";
  if (campaign && Object.hasOwn(campaignSources, campaign)) return campaignSources[campaign];
  try {
    const host = new URL(document.referrer).hostname.toLowerCase();
    if (host === "themegaradio.com" || host.endsWith(".themegaradio.com") ||
        ["accounts.google.com", "appleid.apple.com", "account.apple.com"].includes(host)) return null;
    if (/^(?:www\.)?google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/.test(host)) return "google-search";
    for (const [domain, source] of Object.entries({
      "bing.com": "bing-search", "facebook.com": "facebook", "instagram.com": "instagram",
      "youtube.com": "youtube", "youtu.be": "youtube", "tiktok.com": "tiktok",
    })) if (host === domain || host.endsWith(`.${domain}`)) return source;
    return "referral";
  } catch {
    return null;
  }
}

export function AccountAcquisitionBridge() {
  const [path] = useLocation();
  const { user, isAuthenticated } = useAuth();
  const observed = useRef<string | null | undefined>(undefined);
  const sent = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (path.startsWith("/admin") || typeof window === "undefined") return;
    if (observed.current === undefined) observed.current = initialSource();
    const update = () => {
      const consent = getWebAnalyticsConsent();
      if (consent === "unknown") return;
      let source: string | null = null;
      try {
        if (consent === "denied") {
          sessionStorage.removeItem(STORAGE_KEY);
        } else {
          source = sessionStorage.getItem(STORAGE_KEY) || observed.current || null;
          if (source) sessionStorage.setItem(STORAGE_KEY, source);
        }
      } catch {
        return;
      }
      if (!user?._id || !isAuthenticated || consent === "granted" && !source) return;
      const request = `${user._id}:${String(source)}`;
      if (sent.current === request) return;
      sent.current = request;
      void apiRequest("POST", "/api/account/acquisition", { body: { source } })
        .then(() => { if (source && sessionStorage.getItem(STORAGE_KEY) === source) sessionStorage.removeItem(STORAGE_KEY); })
        .catch(() => { if (sent.current === request) sent.current = undefined; });
    };
    update();
    return subscribeWebAnalyticsConsent(update);
  }, [path, user?._id, isAuthenticated]);
  return null;
}
