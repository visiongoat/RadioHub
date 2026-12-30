import { test } from "node:test";
import assert from "node:assert/strict";
import { loadBlogContent, buildBlogSeo, buildBlogSchema } from "@workspace/seo-shared/blog";
import { renderBlogHtml, blogExplorePath } from "@workspace/seo-shared/blog-html";
import { BLOG_LOCALES, isCoreBlogId } from "@workspace/seo-shared/blog-manifest";

test("empty lists only describe the breadcrumb, without stale social metadata", async () => {
  for (const locale of BLOG_LOCALES) {
    const content = await loadBlogContent(locale);
    const page = { locale, content };
    const meta = buildBlogSeo(page);
    assert.ok(meta.noIndex);
    assert.deepEqual(meta.hreflangs, []);
    assert.equal(meta.ogImage, undefined);
    assert.equal(meta.articlePublishedTime, undefined);
    assert.equal(meta.articleModifiedTime, undefined);
    assert.deepEqual(buildBlogSchema(page).map((obj: any) => obj["@type"]), ["BreadcrumbList"]);
    assert.ok(!renderBlogHtml(page).includes('href="/' + locale + '/blog/'));
  }
});

test("contextual links remain escaped, locale-correct and restricted to registered routes", async () => {
  for (const locale of ["tr", "de", "en"] as const) {
    const content = await loadBlogContent(locale);
    for (const article of content.articles) {
      const html = renderBlogHtml({ locale, content, article });
      if (isCoreBlogId(article.id)) assert.ok(article.sections.some(section => section.links?.some(link => link.route.startsWith("blog:"))));
      for (const section of article.sections) {
        for (const link of section.links || []) {
          const href = blogExplorePath(link.route, locale);
          assert.ok(href, `${locale}/${article.id}: ${link.route}`);
          assert.ok(html.includes(`href="${href}"`));
        }
      }
    }
    const article: import("@workspace/seo-shared/blog").BlogArticle = {
    id: "radio-data-usage", title: "Test article", seoTitle: "Test article",
    description: "Test description", primaryKeyword: "radio", secondaryKeywords: [],
    imageAlt: "Sample cover", intro: "Testing", links: [], faq: [],
    sections: [{ heading: "Heading", paragraphs: ["Test paragraph"] }],
  };
    article.sections[0].links = [
      { route: "station:../admin" as never, label: "invalid" },
      { route: "station:bbc-world-service", label: '<img src=x onerror="alert(1)">' },
    ];
    const html = renderBlogHtml({ locale, content, article });
    assert.ok(!html.includes('href="/admin"'));
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;img src=x'));
  }
});

test("previous sources cannot leak into a localized empty list", async () => {
  for (const locale of BLOG_LOCALES) {
    const content = await loadBlogContent(locale);
    assert.doesNotMatch(renderBlogHtml({ locale, content }), /oe3\.orf\.at|1242\.com|radio-journal-notes/);
  }
});
