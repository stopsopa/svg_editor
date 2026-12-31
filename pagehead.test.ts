// Every page has the current shared <head>. Run only this file: node --test pagehead.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { buildHead, updatePage } from "./pagehead.ts";

describe("pagehead", () => {
  it("all pages are up to date", () => {
    for (const file of fs.readdirSync(".").filter((name) => name.endsWith(".html"))) {
      const html = fs.readFileSync(file, "utf8");

      assert.strictEqual(html, updatePage(html, buildHead(file)), `${file} is out of date, run: node pagehead.ts`);
    }
  });

  it("scripts from other servers: only on the listed page, with a checksum", () => {
    const { remote } = JSON.parse(fs.readFileSync("thirdparty.json", "utf8"));

    for (const file of fs.readdirSync(".").filter((name) => name.endsWith(".html"))) {
      const used = [...fs.readFileSync(file, "utf8").matchAll(/<script[^>]*src="(https:[^"]+)"[^>]*>/g)];

      assert.deepStrictEqual(
        used.map(([, src]) => src),
        remote[file] || [],
        file,
      );

      used.forEach(([tag]) => assert.match(tag, /integrity="sha384-/));
    }
  });

  it("files from thirdparty.json exist", () => {
    const { importmap, scripts } = JSON.parse(fs.readFileSync("thirdparty.json", "utf8"));

    for (const file of [...Object.values<string>(importmap), ...scripts]) {
      assert.ok(fs.existsSync(file), file);
    }
  });
});
