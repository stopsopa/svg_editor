// Every page has the current shared <head>. Run only this file: node --test pagehead.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { buildHead, updatePage } from "./pagehead.ts";

describe("pagehead", () => {
  it("all pages are up to date", () => {
    const head = buildHead();

    for (const file of fs.readdirSync(".").filter((name) => name.endsWith(".html"))) {
      const html = fs.readFileSync(file, "utf8");

      assert.strictEqual(html, updatePage(html, head), `${file} is out of date, run: node pagehead.ts`);
    }
  });

  it("files from thirdparty.json exist", () => {
    const { importmap, scripts } = JSON.parse(fs.readFileSync("thirdparty.json", "utf8"));

    for (const file of [...Object.values<string>(importmap), ...scripts]) {
      assert.ok(fs.existsSync(file), file);
    }
  });
});
