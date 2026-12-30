// Unit tests of the registry of modules. Run only this file: node --test casestudies.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { caseStudies } from "./casestudies.ts";

const mainPages = ["index.html", "dashboard.html"];

describe("casestudies", () => {
  it("slugs are unique", () => {
    assert.strictEqual(new Set(caseStudies.map((s) => s.slug)).size, caseStudies.length);
  });

  it("finished modules have all their files", () => {
    for (const { slug, kind, status, code = `${slug}.lib.ts` } of caseStudies) {
      if (status === "done") {
        const files =
          kind === "case study"
            ? [`${slug}.html`, `${slug}.ts`, code, `${slug}.e2e.ts`]
            : [`${slug}.lib.ts`, `${slug}.lib.test.ts`];

        for (const file of files) {
          assert.ok(fs.existsSync(file) && fs.statSync(file).size > 0, `${file} is missing or empty`);
        }
      }
    }
  });

  it("every page is listed", () => {
    const pages = fs.readdirSync(".").filter((f) => f.endsWith(".html") && !mainPages.includes(f));

    for (const page of pages) {
      assert.ok(
        caseStudies.some((s) => `${s.slug}.html` === page),
        `${page} is not in casestudies.ts`,
      );
    }
  });

  it("lib-only modules point to an existing case study", () => {
    for (const { slug, kind, shownIn } of caseStudies) {
      if (kind === "lib-only") {
        assert.ok(
          caseStudies.some((s) => s.slug === shownIn && s.kind === "case study"),
          slug,
        );
      }
    }
  });
});
