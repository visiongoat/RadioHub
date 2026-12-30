import { test } from "node:test";
import assert from "node:assert/strict";
import { blogExplorePath } from "@workspace/seo-shared/blog-html";

test("editorial station routes accept only exact verified identities", () => {
  for (const [locale, slug, expected] of [
    ["de", "orf-radio-vorarlberg", "/de/sender/orf-radio-vorarlberg"],
    ["de", "orf-hitradio-o3", "/de/sender/orf-hitradio-o3"],
    ["de", "deutschlandfunk", "/de/sender/deutschlandfunk"],
    ["de", "wdr-2-rheinland", "/de/sender/wdr-2-rheinland"],
    ["fr", "france-inter", "/fr/station/france-inter"],
    ["en", "bbc-radio-4", "/en/station/bbc-radio-4"],
    ["en", "espn-radio", "/en/station/espn-radio"],
    ["tr", "kral-fm", "/tr/istasyon/kral-fm"],
  ] as const) assert.equal(blogExplorePath(`station:${slug}`, locale), expected);
  for (const route of ["station:", "station:other", "station:../admin", "station:%2fadmin", "station:bbc-radio-4/extra", "station:bbc-radio-4?x=1", "station:bbc-radio-4#play", "station://example.org", "station:bbc-radio-4-extra"]) {
    assert.equal(blogExplorePath(route as never, "en"), null, route);
  }
});
