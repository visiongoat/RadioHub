import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import RemovedPage from "../src/pages/removed-page";

it("replaces a station head and localizes the way back on client navigation", () => {
  document.head.insertAdjacentHTML("beforeend", `
    <link rel="canonical" href="https://themegaradio.com/en/station/kral-fm">
    <link rel="alternate" hreflang="en" href="/en/station/kral-fm">
    <script type="application/ld+json" data-managed="seo-structured-data" data-schema-scope="page">{}</script>
  `);
  const page = render(<RemovedPage path="/tr/tavsiyeler" />);
  expect(screen.getByRole("heading").textContent).toBe("Bu sayfa kaldırıldı");
  expect(screen.getByRole("link").getAttribute("href")).toBe("/tr");
  expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, follow");
  expect(document.head.querySelector('link[rel="canonical"],link[hreflang],script[data-schema-scope="page"]')).toBeNull();
  page.rerender(<RemovedPage path="/ar/search" />);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/ar");
  expect(screen.getByRole("heading").closest("section")?.dir).toBe("rtl");
});
