/**
 * Unit tests of style.lib.ts (pure core): validation of paint values, stepping of the stroke width,
 * the common value of several shapes, comparing of dash patterns.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test style.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { common, sameDashes, stepWidth, styleBlocker } from "./style.lib.ts";

describe("style.lib.test.ts", () => {
  it("Y3: width is a number, 0 or more", () => {
    for (const value of ["0", "1", "1.5", ".5", " 2 "]) {
      assert.strictEqual(styleBlocker("stroke-width", value), "", value);
    }

    for (const value of ["-1", "abc", "", "1px", "1e3", "1,5"]) {
      assert.strictEqual(styleBlocker("stroke-width", value), "width is a number, 0 or more", value);
    }
  });

  it("Y3: opacity is from 0 to 1", () => {
    for (const name of ["opacity", "fill-opacity", "stroke-opacity"]) {
      assert.strictEqual(styleBlocker(name, "0"), "");

      assert.strictEqual(styleBlocker(name, "0.35"), "");

      assert.strictEqual(styleBlocker(name, "1"), "");

      assert.strictEqual(styleBlocker(name, "5"), "opacity is a number from 0 to 1");

      assert.strictEqual(styleBlocker(name, "-0.1"), "opacity is a number from 0 to 1");

      assert.strictEqual(styleBlocker(name, "50%"), "opacity is a number from 0 to 1");
    }
  });

  it("dashes: numbers; nothing and none mean a solid line", () => {
    assert.strictEqual(styleBlocker("stroke-dasharray", "4 2"), "");

    assert.strictEqual(styleBlocker("stroke-dasharray", "8,4,2,4"), "");

    assert.strictEqual(styleBlocker("stroke-dasharray", ""), "");

    assert.strictEqual(styleBlocker("stroke-dasharray", "none"), "");

    assert.strictEqual(styleBlocker("stroke-dasharray", "4 x"), "dashes are numbers: lengths of dash and gap");

    assert.strictEqual(styleBlocker("stroke-dasharray", "0 0"), "dashes of no length draw nothing");
  });

  it("keywords: only the ones the property has", () => {
    assert.strictEqual(styleBlocker("stroke-linecap", "round"), "");

    assert.strictEqual(styleBlocker("stroke-linecap", "bevel"), "stroke-linecap is one of: butt, round, square");

    assert.strictEqual(styleBlocker("stroke-linejoin", "bevel"), "");

    assert.strictEqual(styleBlocker("fill-rule", "evenodd"), "");

    assert.strictEqual(styleBlocker("fill-rule", "odd"), "fill-rule is one of: nonzero, evenodd");
  });

  it("colours are checked by the picker, not here", () => {
    assert.strictEqual(styleBlocker("fill", "anything"), "");
  });

  it("Y4: stepping the width stays on whole steps, without floating point noise, never below zero", () => {
    assert.strictEqual(stepWidth(1, 0.5, 1), "1.5");

    assert.strictEqual(stepWidth(1.5, 0.5, -1), "1");

    // 0.1 + 0.2 is not 0.30000000000000004
    assert.strictEqual(stepWidth(0.2, 0.1, 1), "0.3");

    assert.strictEqual(stepWidth(0.7, 0.1, 1), "0.8");

    // off the grid: to the next line of it
    assert.strictEqual(stepWidth(1.2, 0.5, 1), "1.5");

    assert.strictEqual(stepWidth(1.2, 0.5, -1), "1");

    assert.strictEqual(stepWidth(0.5, 0.5, -1), "0");

    assert.strictEqual(stepWidth(0, 0.5, -1), "0");

    assert.strictEqual(stepWidth(0.2, 0.5, -1), "0");

    assert.strictEqual(stepWidth(Number.NaN, 0.5, 1), "0.5");
  });

  it("Y1: the value several shapes share, or none", () => {
    assert.strictEqual(common(["2px", "2px", "2px"]), "2px");

    assert.strictEqual(common(["2px", "3px"]), null);

    assert.strictEqual(common(["round"]), "round");

    assert.strictEqual(common([]), null);
  });

  it("dash presets are compared as numbers, however the browser reports them", () => {
    assert.strictEqual(sameDashes("4 2", "4px, 2px"), true);

    assert.strictEqual(sameDashes("4 2", "4, 2"), true);

    assert.strictEqual(sameDashes("", "none"), true);

    assert.strictEqual(sameDashes("", ""), true);

    assert.strictEqual(sameDashes("4 2", "none"), false);

    assert.strictEqual(sameDashes("1 3", "4px, 2px"), false);
  });
});
