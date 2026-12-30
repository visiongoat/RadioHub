import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import BlogPage from "../src/pages/blog";
import { BLOG_LOCALES } from "@workspace/seo-shared/blog-manifest";
import { loadBlogContent } from "@workspace/seo-shared/blog";

vi.mock("../src/pages/not-found", () => ({
  default: () => <div>Missing editorial page</div>,
}));
let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});
function mount(path: string) {
  window.history.replaceState({}, "", path);
  return render(
    <QueryClientProvider client={client}>
      <audio data-testid="existing-player" />
      <BlogPage />
    </QueryClientProvider>,
  );
}
for (const locale of BLOG_LOCALES) {
  it(`shows an empty ${locale} listing without links to withdrawn articles`, async () => {
    const content = await loadBlogContent(locale);
    const view = mount(`/${locale}/blog`);
    expect(await view.findByText(content.ui.description)).toBeVisible();
    expect(view.container.querySelector("main")).toHaveAttribute("dir", ["ar", "he"].includes(locale) ? "rtl" : "ltr");
    expect(view.container.querySelectorAll(".radio-journal-languages a")).toHaveLength(14);
    expect(view.container.querySelectorAll('a[href*="/blog/"], article, .radio-journal-card')).toHaveLength(0);
  });
}

it("preserves the player on language change", async () => {
  const view = mount("/en/blog");
  const player = view.getByTestId("existing-player");
  await view.findByText((await loadBlogContent("en")).ui.description);
  fireEvent.click(view.container.querySelector('a[href="/tr/blog"]')!);
  await waitFor(() => expect(window.location.pathname).toBe("/tr/blog"));
  expect(await view.findByText((await loadBlogContent("tr")).ui.description)).toBeVisible();
  expect(view.getByTestId("existing-player")).toBe(player);
});

it.each(["/de/blog/unknown", "/tr/blog/kral-fm-canli-dinle-sorunlari", "/nl/blog/radio-data-usage"])(
  "never renders a fallback post at %s", async path => {
    expect(await mount(path).findByText("Missing editorial page")).toBeVisible();
  },
);
