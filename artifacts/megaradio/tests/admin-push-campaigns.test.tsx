import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import PushCampaigns from "../src/pages/admin/push-campaigns";

const request = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/queryClient", () => ({ apiRequest: request }));
afterEach(() => { cleanup(); request.mockReset(); });

it("keeps test sends separate and requires review of guest count, language and platform", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const campaigns = [{ name: "Radio", state: "draft", createdAt: new Date().toISOString(), id: "draft",
    fallbackLanguage: "en", translations: { tr: { title: "Merhaba", body: "Radyo" }, en: { title: "Hi", body: "Radio" } },
    targetDeviceIds: [], stationId: null, acceptedCount: 0 }];
  const segments = [
    { platform: "ios", kind: "members", language: null, devices: 4, status: "eligible" },
    { platform: "ios", kind: "members", language: "en", devices: 6, status: "member-unconfirmed" },
    { platform: "android", kind: "members", language: "fr", devices: 9, status: "member-off" },
    { platform: "android", kind: "guests", language: "tr", devices: 2, status: "eligible" },
    { platform: "android", kind: "guests", language: null, devices: 1, status: "eligible" },
    { platform: "android", kind: "guests", language: "tr", devices: 7, status: "unconfirmed" },
    { platform: "android", kind: "members", language: "tr", devices: 5, status: "disabled" },
  ];
  request.mockImplementation(async () => Response.json({ campaigns, targets: [], audiences: { platforms: [], segments } }));
  render(<QueryClientProvider client={client}><PushCampaigns /></QueryClientProvider>);
  await screen.findByText("7 eligible");
  screen.getByText("No member consent");
  screen.getByText("Campaigns off");
  fireEvent.click(screen.getByText("Schedule or test"));
  const audience = screen.getByLabelText(/^Audience/);
  expect((audience as HTMLSelectElement).value).toBe("test");
  fireEvent.change(audience, { target: { value: "all" } });
  screen.getByText("7 devices match");
  fireEvent.change(audience, { target: { value: "members" } });
  screen.getByText("4 devices match");
  fireEvent.change(audience, { target: { value: "guests" } });
  screen.getByText("3 devices match");
  fireEvent.change(screen.getByLabelText(/^Platform/), { target: { value: "android" } });
  fireEvent.change(screen.getByLabelText(/^App language/), { target: { value: "tr" } });
  fireEvent.click(screen.getByText("Send now to 2 devices"));
  expect(request.mock.calls.filter(call => call[0] === "POST")).toHaveLength(0);
  fireEvent.click(screen.getByText("Send campaign"));
  await waitFor(() => expect(request).toHaveBeenCalledWith("POST", "/api/admin/push-campaigns/draft/schedule",
    { body: { audience: { kind: "guests", platform: "android", language: "tr", expectedCount: 2 }, scheduledAt: expect.any(String) } }));
  client.clear();
});

it("excludes unknown, current and Android builds from the older iOS version audience", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const campaigns = [{ name: "Update", state: "draft", createdAt: new Date().toISOString(), id: "update",
    fallbackLanguage: "en", translations: { en: { title: "Hi", body: "Radio" } },
    targetDeviceIds: [], stationId: null, acceptedCount: 0 }];
  const segments = [null, 51, 52, 60].map(iosBuild => ({
    platform: "ios", kind: "members", language: "en", devices: 1, status: "eligible", iosBuild,
  }));
  segments.push({ platform: "android", kind: "guests", language: "en", devices: 10, status: "eligible", iosBuild: null });
  request.mockImplementation(async () => Response.json({ campaigns, targets: [], audiences: { platforms: [], segments } }));
  render(<QueryClientProvider client={client}><PushCampaigns /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("Schedule or test"));
  const select = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  select(/^Audience/, "all");
  select(/^Platform/, "ios");
  screen.getByText("4 devices match");
  select(/^iOS app version/, "custom");
  expect(screen.getByText("Send now to 0 devices").hasAttribute("disabled")).toBe(true);
  select(/^iOS build/, "60");
  screen.getByText("2 devices match");
  select(/^iOS app version/, "older");
  screen.getByText("Unknown builds excluded: 1. Uses the last registered build.");
  fireEvent.click(screen.getByText("Send now to 1 device"));
  screen.getByText(/1 device · Members and guests · iOS · any app language · Earlier than 1.0.81/);
  fireEvent.click(screen.getByText("Send campaign"));
  await waitFor(() => expect(request).toHaveBeenCalledWith("POST", "/api/admin/push-campaigns/update/schedule",
    { body: { audience: { kind: "all", platform: "ios", language: null, beforeIosBuild: 52, expectedCount: 1 }, scheduledAt: expect.any(String) } }));
  client.clear();
});

it("requires a separate review before extending an iOS send to new devices", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const campaigns = [{ name: "Update", state: "sent", createdAt: new Date().toISOString(), id: "original",
    fallbackLanguage: "en", translations: { en: { title: "Hi", body: "Radio" } },
    targetDeviceIds: [], targetCount: 57, audiencePlatform: "ios", stationId: null, acceptedCount: 57, remainingIos: 3 }];
  request.mockImplementation(async () => Response.json({ campaigns, targets: [] }));
  render(<QueryClientProvider client={client}><PushCampaigns /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("3 new iOS devices"));
  expect(request.mock.calls.filter(call => call[0] === "POST")).toHaveLength(0);
  fireEvent.click(screen.getByText("Send to remaining devices"));
  await waitFor(() => expect(request).toHaveBeenCalledWith("POST", "/api/admin/push-campaigns/original/remaining-ios",
    { body: { expectedCount: 3 } }));
  client.clear();
});
