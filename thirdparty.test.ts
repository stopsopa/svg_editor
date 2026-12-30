/**
 * Guards the way npm packages reach the browser without a bundler (PLAN.md section 2):
 * every html page carries the same head pieces by hand (static pages, no templating), so this test
 * keeps them in sync with thirdparty.json:
 *   1. every file listed in thirdparty.json exists in node_modules
 *   2. importmap of every html page equals thirdparty.json "importmap"
 *   3. Content-Security-Policy of every page contains the sha256 hash of exactly that importmap text
 *      (an inline importmap is blocked by CSP otherwise - e.g. after a formatter touched it)
 *   4. every classic script from thirdparty.json "scripts" is loaded by every page
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test thirdparty.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = import.meta.dirname;

// files: loaded on demand by some pages (ace and its modes / themes), only deployed and checked for existence
type ThirdParty = { importmap: Record<string, string>; scripts: string[]; files?: string[] };

const thirdparty: ThirdParty = JSON.parse(fs.readFileSync(path.join(root, "thirdparty.json"), "utf8"));

const pages = fs.readdirSync(root).filter((file) => file.endsWith(".html"));

describe("thirdparty.test.ts", () => {
  it("listed files exist", () => {
    for (const file of [...Object.values(thirdparty.importmap), ...thirdparty.scripts, ...(thirdparty.files || [])]) {
      assert.ok(fs.existsSync(path.join(root, file)), `missing ${file}, run: pnpm install`);
    }
  });

  it("there are pages to check", () => {
    assert.ok(pages.length >= 3);
  });

  for (const page of pages) {
    it(`${page}: importmap, CSP hash and classic scripts`, () => {
      const html = fs.readFileSync(path.join(root, page), "utf8");

      const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);

      assert.ok(match, `${page}: no importmap`);

      const text = match[1];

      assert.deepStrictEqual(JSON.parse(text), { imports: thirdparty.importmap });

      const hash = crypto.createHash("sha256").update(text).digest("base64");

      assert.ok(
        html.includes(`'sha256-${hash}'`),
        `${page}: Content-Security-Policy should contain 'sha256-${hash}' (hash of the importmap as it is written in the page)`,
      );

      for (const script of thirdparty.scripts) {
        assert.ok(html.includes(`<script src="${script}"></script>`), `${page}: classic script ${script} not loaded`);
      }

      assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"'), `${page}: importmap has to be before modules`);
    });
  }
});
