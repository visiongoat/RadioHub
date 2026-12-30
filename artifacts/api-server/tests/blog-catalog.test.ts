import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BLOG_IDS, BLOG_LOCALES, MARKET_BLOG_MANIFEST, BLOG_ARTICLE_IDS,
  blogAvailable, blogIdsForLocale, parseBlogPath,
} from "@workspace/seo-shared/blog-manifest";
import { isRetiredDiscoveryPage } from "@workspace/seo-shared/retired-pages";
import { loadBlogContent } from "@workspace/seo-shared/blog";

test("the 188 former editions are gone, with unknown translations still missing", async () => {
  let total = 0;
  assert.deepEqual(BLOG_ARTICLE_IDS, []);
  for (const locale of BLOG_LOCALES) {
    assert.deepEqual(blogIdsForLocale(locale), []);
    assert.deepEqual((await loadBlogContent(locale)).articles, []);
    assert.deepEqual(parseBlogPath(`/${locale}/blog`), {locale});
    for (const id of [...BLOG_IDS, ...Object.keys(MARKET_BLOG_MANIFEST)]) {
      const expected = BLOG_IDS.some(old => old === id) ||
        Object.entries(MARKET_BLOG_MANIFEST).some(([slug, info]) => slug === id && info.locale === locale);
      const path = `/${locale}/blog/${id}`;
      assert.equal(blogAvailable(id, locale), false);
      assert.equal(parseBlogPath(path), null);
      assert.equal(isRetiredDiscoveryPage(path), expected, path);
      assert.equal(isRetiredDiscoveryPage(path + "/?utm_source=old"), expected);
      if (expected) total++;
    }
  }
  assert.equal(total, 188);
});

test("article retirement is restricted to the old public namespaces", () => {
  for (const path of ["/en/blog", "/en/blog/not-real", "/en/blog/%", "/en/blog/constructor",
    "/en/blog/__proto__", "/en/station/radio-data-usage", "/blog.css", "/admin/blog/radio-data-usage",
    "/en/blog/radio-data-usage/extra", "/en/blog/abc%2Fdef"]) {
    assert.equal(isRetiredDiscoveryPage(path), false, path);
  }
  for (const path of ["/en/blog/radio%2Ddata-usage", "/nl/blog/radio-data-usage", "/blog/radio-data-usage"]) {
    assert.equal(isRetiredDiscoveryPage(path), true, path);
  }
});
