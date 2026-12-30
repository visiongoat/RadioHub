import { lazy } from "react";

// Lazy load admin components for better code splitting
export const AdminDashboard = lazy(() => import("@/pages/admin/dashboard"));
export const Stations = lazy(() => import("@/pages/stations"));
export const AdminStationRequests = lazy(() => import("@/pages/admin/station-requests"));
export const AdminDuplicates = lazy(() => import("@/pages/admin/duplicates"));
export const AdminCities = lazy(() => import("@/pages/admin/cities"));
export const AdminPerformance = lazy(() => import("@/pages/admin/performance"));
export const AdminGenresPage = lazy(() => import("@/pages/admin/admin-genres"));
export const AdminGenreWhitelist = lazy(() => import("@/pages/admin/admin-genre-whitelist"));
export const Codecs = lazy(() => import("@/pages/codecs"));
export const SyncStatus = lazy(() => import("@/pages/sync"));
export const RadioBrowser = lazy(() => import("@/pages/radio-browser"));
export const Analytics = lazy(() => import("@/pages/analytics"));
export const AdminFeedback = lazy(() => import("@/pages/admin/feedback"));
export const StatusMonitoring = lazy(() => import("@/pages/status-monitoring"));
export const Settings = lazy(() => import("@/pages/settings"));
export const AdminTranslations = lazy(() => import("@/pages/admin/translations"));
export const AdminTranslationLanguages = lazy(() => import("@/pages/admin/translation-languages"));
export const AdminErrorLogs = lazy(() =>
  import("@/pages/admin-error-logs").then((m) => ({ default: m.AdminErrorLogs })),
);
export const Advertisements = lazy(() => import("@/pages/admin/advertisements"));
export const FooterSocialMedia = lazy(() => import("@/pages/admin/footer-social-media"));
export const AdminOrders = lazy(() => import("@/pages/admin/admin-orders"));
export const AdminGames = lazy(() => import("@/pages/admin/admin-games"));
export const AdminPushCampaigns = lazy(() => import("@/pages/admin/push-campaigns"));
export const AdminInkGallery = lazy(() => import("@/pages/admin/ink-gallery"));
export const AdminUsers = lazy(() => import("@/pages/admin/admin-users"));
export const LogoManagement = lazy(() => import("@/pages/admin/logo-management"));
export const HomeSettings = lazy(() => import("@/pages/admin/home-settings"));
export const DbManagement = lazy(() => import("@/pages/admin/db-management"));
export const AdminIapEvents = lazy(() => import("@/pages/admin/iap-events"));
export const CatalogHistory = lazy(() => import("@/pages/admin/catalog-history"));
export const CatalogRun = lazy(() => import("@/pages/admin/catalog-run"));
export const TvVersion = lazy(() => import("@/pages/admin/tv-version"));
export const AdminCoverage = lazy(() => import("@/pages/admin/coverage"));
export const AdminCoverageCountry = lazy(() => import("@/pages/admin/coverage-country"));
export const AdminCoverageCompare = lazy(() => import("@/pages/admin/coverage-compare"));
export const StripePlans = lazy(() => import("@/pages/admin/stripe-plans"));
export const PaddlePlans = lazy(() => import("@/pages/admin/paddle-plans"));
export const SalesAnalytics = lazy(() => import("@/pages/admin/sales-analytics"));
export const AdminAppLogs = lazy(() => import("@/pages/admin/app-logs"));
export const AdminApiKeys = lazy(() => import("@/pages/admin/api-keys"));

export const TvDiagnostics = lazy(() => import("@/pages/admin/tv-diagnostics"));

export const AdminPages = lazy(() => import("@/pages/admin/pages"));
