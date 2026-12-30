// Unit tests of config.ts. Run only this file: node --test config.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { defaults, validateConfig } from "./config.ts";

describe("config", () => {
  it("shipped config.json is valid", () => {
    const raw = JSON.parse(fs.readFileSync("config.json", "utf8"));

    assert.deepStrictEqual(validateConfig(raw), raw);
  });

  it("missing keys are filled with defaults", () => {
    const config = validateConfig({ nudge: { small: 2 } });

    assert.deepStrictEqual(config.nudge, { small: 2, big: 10 });
    assert.deepStrictEqual(config.stroke, defaults.stroke);
  });

  it("errors name the broken key", () => {
    assert.throws(() => validateConfig({ nudge: { smal: 2 } }), /unknown key "nudge\.smal"/);
    assert.throws(() => validateConfig({ nudge: { small: "2" } }), /"nudge\.small" should be number, it is string/);
    assert.throws(
      () => validateConfig({ document: { sizePresets: [1, "a"] } }),
      /"document\.sizePresets\[1\]" should be number/,
    );
    assert.throws(
      () => validateConfig({ document: { sizePresets: [1, -1] } }),
      /"document\.sizePresets\[1\]" should be greater/,
    );
    assert.throws(() => validateConfig({ precision: { max: 1.5 } }), /precision\.max/);
    assert.throws(() => validateConfig({ viewport: { zoomMin: 100 } }), /zoomMin/);
    assert.throws(() => validateConfig({ shortcuts: { undo: "Mod+Z" } }), /"shortcuts\.undo" should be a list of keys/);
    assert.throws(() => validateConfig([]), /should be object, it is array/);
  });

  it("no lib reads config.json on its own", () => {
    for (const file of fs.readdirSync(".").filter((name) => name.endsWith(".lib.ts"))) {
      const code = fs.readFileSync(file, "utf8");

      assert.ok(!/from "\.\/config\.ts"|fetch\(/.test(code.replace(/import type .*/g, "")), file);
    }
  });
});
