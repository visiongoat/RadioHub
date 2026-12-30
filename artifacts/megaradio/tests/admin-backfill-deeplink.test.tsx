import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

vi.mock("wouter", () => ({
  Redirect: ({to}: {to: string}) => <a href={to}>Redirect</a>,
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiFetch: (url: string, options?: RequestInit) => fetch(url, options),
  apiRequest: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
  resolveApiUrl: (p: string) => p,
  API_BASE: "",
}));

import AdminDashboard from "../src/pages/admin/dashboard";
import CatalogHistory from "../src/pages/admin/catalog-history";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: Infinity },
    },
  });
}

const RUN_ID = "run_abc123";

function makeRun(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    _id: RUN_ID,
    trigger: "cron:weekly",
    status: "completed" as const,
    topN: 30,
    startedAt: "2026-05-04T04:00:00.000Z",
    finishedAt: "2026-05-04T04:05:00.000Z",
    durationMs: 5 * 60 * 1000,
    logos: [{ countryCode: "TR", candidates: 10, enqueued: 5 }],
    tags: [
      { countryCode: "TR", processed: 20, hydrated: 18, emptyUpstream: 0, failed: 0 },
    ],
    ...overrides,
  };
}

function seedDashboard(qc: QueryClient, run: ReturnType<typeof makeRun> | null) {
  qc.setQueryData(["/api/dashboard/stats"], {
    totalStations: 0,
    totalCountries: 0,
    totalLanguages: 0,
    totalGenres: 0,
    totalCodecs: 0,
    workingStations: 0,
    offlineStations: 0,
    workingPercentage: 0,
    recentlyUpdated: 0,
    unresolvedErrors: 0,
    totalUsers: 0,
    activeRegisteredUsers: 0,
    openFeedback: 0,
    stationsWithFavicon: 0,
    faviconPercentage: 0,
    stationsWithDesc: 0,
    descriptionPercentage: 0,
    activeVisitors: 0,
    todayVisitors: 0,
    weekVisitors: 0,
    topCountries: [],
    topGenres: [],
    codecDistribution: [],
    syncStatus: {
      isRunning: false,
      lastSync: null,
      lastSyncStatus: "ok",
      isHealthy: true,
    },
  });
  qc.setQueryData(["/api/admin/translation-languages"], []);
  qc.setQueryData(["/api/admin/sync/auto-flagged-report"], {
    last: null,
    lastCompleted: null,
  });
  qc.setQueryData(["/api/admin/maintenance/scheduled-backfill/status"], {
    status: {
      isRunning: false,
      lastRunAt: run?.finishedAt ?? null,
      lastRunId: run?._id ?? null,
    },
    lastRun: run,
  });
}

describe("Admin dashboard → Catalog history run deep link", () => {
  beforeEach(() => {
    // jsdom doesn't implement scrollIntoView (also polyfilled in setup.ts but
    // we re-spy here so we can assert against it in the maintenance test).
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a 'View details' button on the weekly-backfill card with the runId-scoped deep-link href", async () => {
    const qc = makeQueryClient();
    seedDashboard(qc, makeRun());

    render(
      <QueryClientProvider client={qc}>
        <AdminDashboard />
      </QueryClientProvider>,
    );

    const btn = await screen.findByTestId("button-view-backfill-run-details");
    expect(btn).toHaveTextContent(/view details/i);
    const link = btn.closest("a");
    expect(link).not.toBeNull();
    const expected = `/admin/catalog-history/runs/${encodeURIComponent(RUN_ID)}`;
    expect(link).toHaveAttribute("href", expected);
  });

  it("renders the prominent 'View failed run details' button when the last run failed, pointing at the same deep link", async () => {
    const qc = makeQueryClient();
    seedDashboard(
      qc,
      makeRun({
        status: "failed",
        errorMessage: "upstream timeout",
        attempts: [
          { attempt: 1, error: "timeout", failedAt: "2026-05-04T04:01:00.000Z" },
        ],
      }),
    );

    render(
      <QueryClientProvider client={qc}>
        <AdminDashboard />
      </QueryClientProvider>,
    );

    const failedBtn = await screen.findByTestId("button-view-failed-backfill-run");
    expect(failedBtn).toHaveTextContent(/view failed run details/i);
    const link = failedBtn.closest("a");
    expect(link).not.toBeNull();
    const expected = `/admin/catalog-history/runs/${encodeURIComponent(RUN_ID)}`;
    expect(link).toHaveAttribute("href", expected);
  });

  it("preserves bookmarked run identifiers when opening the read-only history", () => {
    const originalHref = window.location.href;
    try {
      window.history.replaceState({}, "", "/admin/catalog-history?runId=" + RUN_ID);
      render(<QueryClientProvider client={makeQueryClient()}><CatalogHistory /></QueryClientProvider>);
      expect(screen.getByText('Redirect')).toHaveAttribute('href', '/admin/catalog-history/runs/' + RUN_ID);
    } finally {
      window.history.replaceState({}, "", originalHref);
    }
  });
});
