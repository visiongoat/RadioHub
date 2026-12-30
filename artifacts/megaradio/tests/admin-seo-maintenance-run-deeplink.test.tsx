import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const RUN_ID = "run_xyz789";

vi.mock("wouter", () => ({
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
  useRoute: (pattern: string) => {
    if (pattern === "/admin/catalog-history/runs/:id") {
      return [true, { id: RUN_ID }] as const;
    }
    return [false, null] as const;
  },
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
  resolveApiUrl: (p: string) => p,
  API_BASE: "",
}));

import CatalogRunPage from "../src/pages/admin/catalog-run";
import { apiRequest } from "../src/lib/queryClient";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: Infinity },
    },
  });
}

describe("Admin /admin/catalog-history/runs/:id deep link", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the runId from the route, fetches the matching run, and renders the run summary + per-country tables", async () => {
    const qc = makeQueryClient();
    qc.setQueryData(
      [`/api/admin/maintenance/scheduled-backfill/runs/${RUN_ID}`],
      {
        run: {
          _id: RUN_ID,
          trigger: "cron:weekly",
          status: "completed" as const,
          topN: 30,
          startedAt: "2026-05-04T04:00:00.000Z",
          finishedAt: "2026-05-04T04:05:00.000Z",
          durationMs: 5 * 60 * 1000,
          logos: [
            {
              countryCode: "TR",
              candidates: 10,
              enqueued: 7,
              durationMs: 1234,
            },
            {
              countryCode: "DE",
              candidates: 4,
              enqueued: 3,
              durationMs: 567,
            },
          ],
          tags: [
            {
              countryCode: "TR",
              processed: 20,
              hydrated: 18,
              emptyUpstream: 1,
              failed: 1,
              durationMs: 2500,
            },
          ],
          attempts: [
            {
              attempt: 1,
              error: "upstream timeout",
              failedAt: "2026-05-04T04:01:00.000Z",
            },
          ],
        },
      },
    );

    render(
      <QueryClientProvider client={qc}>
        <CatalogRunPage />
      </QueryClientProvider>,
    );

    // Header echoes the route id (so we know useRoute was wired up).
    expect(await screen.findByText(RUN_ID)).toBeInTheDocument();

    // Status badge from the fetched run.
    expect(screen.getByText("COMPLETED")).toBeInTheDocument();

    // Per-country logos table with the seeded countries + summed enqueued.
    const logos = screen.getByTestId("table-run-logos");
    expect(within(logos).getByText("TR")).toBeInTheDocument();
    expect(within(logos).getByText("DE")).toBeInTheDocument();
    expect(within(logos).getByText("7")).toBeInTheDocument();

    // Per-country tags table with the seeded row.
    const tags = screen.getByTestId("table-run-tags");
    expect(within(tags).getByText("18")).toBeInTheDocument();

    // Failed attempts section is rendered when attempts are present.
    expect(screen.getByText(/Başarısız denemeler \(1\)/)).toBeInTheDocument();
    expect(screen.getByText("upstream timeout")).toBeInTheDocument();
  });

  it("recovers a failed run request through the refresh control", async () => {
    const fetchRun = vi.fn()
      .mockRejectedValueOnce(new Error("503: temporarily unavailable"))
      .mockResolvedValue({ run: { _id: RUN_ID, trigger: "admin:manual", status: "completed", topN: 5,
        startedAt: "2026-09-15T00:00:00.000Z", logos: [], tags: [] } });
    const qc = new QueryClient({ defaultOptions: { queries: { queryFn: fetchRun, retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={qc}><CatalogRunPage /></QueryClientProvider>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Çalışma kaydı yüklenemedi");
    fireEvent.click(screen.getByRole("button", { name: "Yenile" }));
    expect(await screen.findByText("COMPLETED")).toBeInTheDocument();
    expect(fetchRun).toHaveBeenCalledTimes(2);
    qc.clear();
  });

  it("surfaces a failed logo-status request and lets the admin retry it", async () => {
    const data = { run: { _id: RUN_ID, trigger: "admin:manual", status: "completed", topN: 5,
      startedAt: "2026-09-15T00:00:00.000Z", tags: [],
      logos: [{ countryCode: "TR", candidates: 1, enqueued: 1, sampleStations: [{ _id: "station-1", slug: "sample", name: "Sample station" }] }] } };
    const qc = new QueryClient({ defaultOptions: { queries: { queryFn: async () => data, retry: false, gcTime: 0 } } });
    qc.setQueryData([`/api/admin/maintenance/scheduled-backfill/runs/${RUN_ID}`], data);
    vi.mocked(apiRequest).mockRejectedValueOnce(new Error("503: temporary"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ statuses: { "station-1": "completed" } })));
    render(<QueryClientProvider client={qc}><CatalogRunPage /></QueryClientProvider>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Logo durumları güncellenemedi");
    fireEvent.click(screen.getByRole("button", { name: "Yenile" }));
    fireEvent.click(screen.getByTestId("button-toggle-logos-TR"));
    expect(await screen.findByText("İndirildi")).toBeInTheDocument();
    qc.clear();
  });
});
