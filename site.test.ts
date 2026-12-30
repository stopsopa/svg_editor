/**
 * Guards what gets published to GitHub Pages: runs the listing of site.sh (controlled by .deployignore)
 * and checks that everything needed is in and nothing private is.
 * Needs generated *.js to exist: run the build first (xx build) - the pipeline does.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test site.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { withPage } from "./casestudies.ts";

const root = import.meta.dirname;

const output = execFileSync("/bin/bash", ["site.sh", "--list"], { cwd: root, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } });

const files = output.split("\n").filter(Boolean);

describe("site.test.ts: list of deployed files", () => {
  it("pages, config and shared files are deployed", () => {
    for (const file of ["index.html", "index.js", "dashboard.html", "dashboard.js", "config.json", "common.css", "gcp-css.css"]) {
      assert.ok(files.includes(file), `${file} should be deployed`);
    }
  });

  it("every started case study has its page and scripts deployed", () => {
    for (const item of withPage()) {
      for (const suffix of [".html", ".js", ".lib.js"]) {
        assert.ok(files.includes(`${item.slug}${suffix}`), `${item.slug}${suffix} should be deployed`);
      }
    }
  });

  it("third party files are deployed and exist", () => {
    const thirdparty = JSON.parse(fs.readFileSync(path.join(root, "thirdparty.json"), "utf8"));

    for (const file of [...Object.values(thirdparty.importmap), ...thirdparty.scripts, ...(thirdparty.files || [])] as string[]) {
      const relative = file.replace(/^\.\//, "");

      assert.ok(files.includes(relative), `${relative} should be deployed`);

      assert.ok(fs.existsSync(path.join(root, relative)), `${relative} should exist`);
    }
  });

  it("nothing private is deployed", () => {
    for (const file of files) {
      const fromNodeModules = file.startsWith("node_modules/");

      assert.strictEqual(/\.(ts|md|sh|yml|yaml|lock)$/.test(file), false, `${file} should not be deployed`);

      assert.strictEqual(/\.(test|e2e|config)\.js$/.test(file), false, `${file} should not be deployed`);

      assert.strictEqual(file.split("/").some((part) => part.startsWith(".")), false, `${file}: dotfile should not be deployed`);

      if (file.endsWith(".json") && !fromNodeModules) {
        assert.strictEqual(file, "config.json", `${file}: only config.json may be deployed`);
      }

      assert.strictEqual(["gitignore.js", "server.js", "xx.js"].includes(file), false, `${file} should not be deployed`);
    }
  });
});
