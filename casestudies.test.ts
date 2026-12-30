/**
 * Unit tests of the registry casestudies.ts and of the promise it makes:
 * no orphan pages (html not in the registry) and no dead cards (registry entry without its files).
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test casestudies.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";

import { caseStudies, filterCaseStudies, findBySlug, neighbours, withPage } from "./casestudies.ts";

const root = import.meta.dirname;

// pages which are not case studies
const specialPages = ["index.html", "dashboard.html"];

describe("casestudies.test.ts: registry", () => {
  it("slugs are unique", () => {
    const slugs = caseStudies.map((item) => item.slug);

    assert.deepStrictEqual(slugs, [...new Set(slugs)]);
  });

  it("phases are in build order", () => {
    const phases = caseStudies.map((item) => item.phase);

    assert.deepStrictEqual(phases, [...phases].sort((a, b) => a - b));
  });

  it("lib-only points to an existing case study", () => {
    for (const item of caseStudies) {
      if (item.kind === "lib-only") {
        const target = findBySlug(item.shownIn || "");

        assert.ok(target, `${item.slug}: shownIn >${item.shownIn}< not found`);

        assert.strictEqual(target.kind, "case study");
      } else {
        assert.strictEqual(item.shownIn, undefined, `${item.slug}: only lib-only has shownIn`);
      }
    }
  });

  it("error ids are unique within a case study", () => {
    for (const item of caseStudies) {
      const ids = item.errors.map((error) => error.id);

      assert.deepStrictEqual(ids, [...new Set(ids)], item.slug);
    }
  });

  it("every started case study has its files (no dead cards)", () => {
    for (const item of withPage()) {
      for (const suffix of [".html", ".ts", ".lib.ts", ".e2e.ts"]) {
        const file = `${item.slug}${suffix}`;

        assert.ok(fs.existsSync(path.join(root, file)), `missing file ${file} of case study ${item.slug}`);
      }
    }
  });

  it("every started lib-only module has lib and test", () => {
    for (const item of caseStudies) {
      if (item.kind === "lib-only" && item.status !== "todo") {
        for (const suffix of [".lib.ts", ".lib.test.ts"]) {
          const file = `${item.slug}${suffix}`;

          assert.ok(fs.existsSync(path.join(root, file)), `missing file ${file} of lib-only module ${item.slug}`);
        }
      }
    }
  });

  it("every html page in the root is registered (no orphan pages)", () => {
    const pages = fs.readdirSync(root).filter((file) => file.endsWith(".html"));

    for (const page of pages) {
      if (!specialPages.includes(page)) {
        const slug = page.replace(/\.html$/, "");

        const entry = findBySlug(slug);

        assert.ok(entry, `page ${page} is not in casestudies.ts`);

        assert.strictEqual(entry.kind, "case study", `${page}: lib-only module should not have a page`);
      }
    }
  });
});

describe("casestudies.test.ts: helpers", () => {
  const list = caseStudies.map((item) => ({ ...item }));

  it("neighbours skip entries without a page", () => {
    const pages = withPage(list);

    const first = pages[0];

    assert.strictEqual(neighbours(first.slug, list).previous, undefined);

    assert.deepStrictEqual(neighbours("does-not-exist", list), { previous: undefined, next: undefined });
  });

  it("filter by text, group and status", () => {
    const all = filterCaseStudies(list, { text: "", group: "all", status: "all" });

    assert.strictEqual(all.length, list.length);

    const text = filterCaseStudies(list, { text: "  BEZIER ", group: "all", status: "all" });

    assert.ok(text.some((item) => item.slug === "bezier"));

    assert.ok(text.length < list.length);

    const group = filterCaseStudies(list, { text: "", group: "path operations", status: "all" });

    assert.ok(group.length > 0);

    assert.ok(group.every((item) => item.group === "path operations"));

    const none = filterCaseStudies(list, { text: "zzzz-nothing", group: "all", status: "all" });

    assert.strictEqual(none.length, 0);
  });
});
