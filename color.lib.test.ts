/**
 * Unit tests of color.lib.ts (pure core): hex colours, what the colour dialog can show, and the list of
 * swatches (one per colour, the notation of the file kept, presets only when not used yet).
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test color.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { dialogValue, parseHex, readableOn, swatches, toHex } from "./color.lib.ts";
import type { Used } from "./color.lib.ts";

// stands in for the browser: the forms used in these tests, in the normalised form a canvas reports
const table: Record<string, string> = { red: "#ff0000", "#f00": "#ff0000", "#FF0000": "#ff0000", "#000000": "#000000", "#ffffff": "#ffffff", "#1a73e8": "#1a73e8", none: "none", currentColor: "currentColor" };

const normalize = (text: string): string => table[text] || "";

describe("color.lib.test.ts", () => {
  it("hex in every length", () => {
    assert.deepStrictEqual(parseHex("#f00"), { r: 255, g: 0, b: 0, a: 1 });

    assert.deepStrictEqual(parseHex("#1a73e8"), { r: 26, g: 115, b: 232, a: 1 });

    assert.deepStrictEqual(parseHex("#F008"), { r: 255, g: 0, b: 0, a: 0.533 });

    assert.deepStrictEqual(parseHex(" #00000000 "), { r: 0, g: 0, b: 0, a: 0 });
  });

  it("what is not hex", () => {
    for (const text of ["red", "f00", "#ff", "#12345", "#gggggg", "", "rgb(1,2,3)"]) {
      assert.strictEqual(parseHex(text), null, text);
    }
  });

  it("channels to hex, kept in range", () => {
    assert.strictEqual(toHex({ r: 26, g: 115, b: 232 }), "#1a73e8");

    assert.strictEqual(toHex({ r: 300, g: -5, b: 0.4 }), "#ff0000");
  });

  it("K4: the colour dialog shows only an opaque colour", () => {
    assert.strictEqual(dialogValue("#FF0000"), "#ff0000");

    assert.strictEqual(dialogValue("rgba(255, 0, 0, 0.5)"), null);

    assert.strictEqual(dialogValue("none"), null);

    assert.strictEqual(dialogValue("currentColor"), null);

    assert.strictEqual(dialogValue("url(#sky)"), null);

    assert.strictEqual(dialogValue(""), null);
  });

  it("a readable mark on a light and on a dark colour", () => {
    assert.strictEqual(readableOn("#ffffff"), "#000000");

    assert.strictEqual(readableOn("#fde293"), "#000000");

    assert.strictEqual(readableOn("#000000"), "#ffffff");

    assert.strictEqual(readableOn("#1a73e8"), "#ffffff");

    assert.strictEqual(readableOn("none"), "#000000");
  });

  it("K3: none and currentColor are always offered, first", () => {
    const list = swatches([], [], normalize);

    assert.deepStrictEqual(
      list.map((swatch) => `${swatch.text}:${swatch.kind}:${swatch.from}`),
      ["none:none:special", "currentColor:currentColor:special"],
    );
  });

  it("K1 and K2: colours of the drawing, most used first, in the notation of the file", () => {
    const used: Used[] = [
      { key: "#1a73e8", text: "#1a73e8", count: 1, kind: "color" },
      { key: "#ff0000", text: "red", count: 5, kind: "color" },
      { key: "none", text: "none", count: 3, kind: "none" },
      { key: "url(#sky)", text: "url(#sky)", count: 1, kind: "server" },
    ];

    const list = swatches(used, [], normalize);

    assert.deepStrictEqual(
      list.map((swatch) => `${swatch.text}:${swatch.from}:${swatch.count}`),
      ["none:special:3", "currentColor:special:0", "red:used:5", "#1a73e8:used:1", "url(#sky):used:1"],
    );
  });

  it("presets of the config are added only when the drawing does not use that colour yet", () => {
    const used: Used[] = [{ key: "#ff0000", text: "red", count: 2, kind: "color" }];

    // "#f00" is the red which is there; none and currentColor are there as special choices; "wat" is no colour
    const list = swatches(used, ["#000000", "#f00", "#ffffff", "currentColor", "none", "wat"], normalize);

    assert.deepStrictEqual(
      list.map((swatch) => `${swatch.text}:${swatch.from}`),
      ["none:special", "currentColor:special", "red:used", "#000000:preset", "#ffffff:preset"],
    );
  });
});
