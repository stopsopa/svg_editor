/**
 * Unit tests of config.ts (validation of config.json) and of the rules around config:
 *   - shipped config.json passes validation and equals built-in defaults for every key except shortcuts
 *   - every kind of broken config gives an error naming the key
 *   - missing keys are filled with defaults
 *   - no *.lib.ts imports or fetches config.json itself (libs get values as options)
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test config.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs/promises";
import path from "node:path";

import { validateConfig, defaults } from "./config.ts";

const root = import.meta.dirname;

describe("config.test.ts: validateConfig", () => {
  it("shipped config.json is valid and matches defaults", async () => {
    const text = await fs.readFile(path.join(root, "config.json"), "utf8");

    const config = validateConfig(JSON.parse(text));

    const { shortcuts, ...rest } = config;

    const { shortcuts: _ignored, ...expected } = defaults;

    assert.deepStrictEqual(rest, expected);

    assert.deepStrictEqual(shortcuts.undo, ["Mod+Z"]);
  });

  it("empty object gives all defaults", () => {
    const config = validateConfig({});

    assert.strictEqual(config.precision.max, 3);

    assert.deepStrictEqual(config.shortcuts, {});
  });

  it("missing nested key is filled with default, given one is kept", () => {
    const config = validateConfig({ precision: { max: 5 } });

    assert.strictEqual(config.precision.max, 5);

    assert.strictEqual(config.precision.stepsPerPx, 10);
  });

  it("result does not share objects with defaults", () => {
    const config = validateConfig({});

    config.stroke.widths.push(99);

    assert.strictEqual(defaults.stroke.widths.includes(99), false);
  });

  it("unknown top level key", () => {
    assert.throws(() => validateConfig({ nope: 1 }), /unknown key >nope</);
  });

  it("unknown nested key", () => {
    assert.throws(() => validateConfig({ precision: { maxx: 1 } }), /unknown key >precision\.maxx</);
  });

  it("wrong type of value", () => {
    assert.throws(() => validateConfig({ precision: { max: "3" } }), />precision\.max< should be number, it is string/);
  });

  it("wrong type of array element", () => {
    assert.throws(() => validateConfig({ stroke: { widths: [1, "2"] } }), />stroke\.widths\[1\]< should be number/);
  });

  it("object instead of array", () => {
    assert.throws(() => validateConfig({ stroke: { widths: {} } }), />stroke\.widths< should be array, it is object/);
  });

  it("not an object at all", () => {
    assert.throws(() => validateConfig([]), /content should be an object, it is array/);
  });

  it("shortcuts have to be lists of strings", () => {
    assert.throws(() => validateConfig({ shortcuts: { undo: "Mod+Z" } }), />shortcuts\.undo< should be an array/);

    assert.throws(() => validateConfig({ shortcuts: { undo: [1] } }), />shortcuts\.undo< should contain only strings/);
  });
});

describe("config.test.ts: rules", () => {
  it("no *.lib.ts touches config.json", async () => {
    const files = await fs.readdir(root);

    const libs = files.filter((file) => file.endsWith(".lib.ts"));

    for (const lib of libs) {
      const text = await fs.readFile(path.join(root, lib), "utf8");

      assert.strictEqual(text.includes("config.json"), false, `${lib} should not mention config.json`);
    }
  });
});
