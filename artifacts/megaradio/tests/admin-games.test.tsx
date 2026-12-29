import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  within,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import AdminGames from "../src/pages/admin/admin-games";

vi.mock("@/lib/queryClient", () => ({ apiRequest: vi.fn() }));
const mock = vi.mocked(apiRequest);
function show() {
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <AdminGames />
    </QueryClientProvider>,
  );
}
const row = {
  mode: "classic",
  starts: 12,
  completed: 8,
  abandoned: 3,
  playing: 4,
  guests: 1,
  tables: 1,
  lastDay: 5,
  lastWeek: 11,
  duration: 82,
  league: 2,
  radio: 7,
};
const response = () =>
  Response.json({
    source: "network",
    asOf: "2026-12-01T10:00:00Z",
    games: [row],
  });
afterEach(() => {
  cleanup();
  mock.mockReset();
});
it("counts a shared game once and keeps seats and period totals separate", async () => {
  mock.mockResolvedValueOnce(response());
  show();
  const detail = within(
    await screen.findByRole("row", { name: /Klasik Okey/ }),
  );
  expect(detail.getAllByRole("cell").map((c) => c.textContent)).toEqual([
    "Klasik Okey",
    "4",
    "1",
    "1",
    "12",
    "8",
    "3",
    "1m 22s",
    "2",
    "7",
  ]);
  expect(screen.getByText("5")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "7 days" }));
  expect(screen.getByText("11")).toBeInTheDocument();
  expect(screen.queryByText("5")).toBeNull();
  expect(mock).toHaveBeenCalledWith(
    "GET",
    "/api/admin/games",
    expect.objectContaining({ signal: expect.anything() }),
  );
});
it("only opens the report queue on demand and refreshes it after a review", async () => {
  mock
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(
      Response.json([
        {
          id: "r1",
          mode: "101",
          reason: "spam",
          playerName: "Test player",
          reporterGuest: true,
          created: "2026-12-01T10:00:00Z",
        },
      ]),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json([]));
  show();
  fireEvent.click(await screen.findByText("View reports"));
  expect(await screen.findByText("Test player")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Mark reviewed"));
  expect(await screen.findByText("No open reports.")).toBeInTheDocument();
  expect(mock).toHaveBeenCalledWith(
    "POST",
    "/api/admin/games/reports/r1/review",
  );
});
it("reports a failed refresh instead of substituting zero players and lets an admin retry", async () => {
  mock.mockRejectedValue(new Error("offline"));
  show();
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByText("Playing now")).toBeNull();
  mock.mockResolvedValueOnce(response());
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByText("Playing now")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows current occupancy by game and counts only tables with 2 or more people as shared", async () => {
  mock.mockResolvedValueOnce(
    Response.json({
      source: "network",
      asOf: "2026-12-01T10:00:00Z",
      games: [
        { ...row, occupancy: [0, 0, 0, 1] },
        { ...row, mode: "101", playing: 6, tables: 4, occupancy: [2, 2, 0, 0] },
      ],
    }),
  );
  show();
  expect(await screen.findByText("3 with multiple people")).toBeInTheDocument();
  const totals = within(screen.getByRole("row", { name: /All games/ }));
  expect(totals.getAllByRole("cell").map((c) => c.textContent)).toEqual([
    "All games",
    "2",
    "2",
    "0",
    "1",
  ]);
});
