/**
 * Unit tests of clipmask.lib.ts (pure core): the transform a clip shape gets inside of its <clipPath> and
 * when it comes back, and reading of a reference.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test clipmask.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { clipTransform, referenceOf, releaseTransform } from "./clipmask.lib.ts";
import { apply, multiply, parseTransform } from "./geometry.lib.ts";

describe("clipmask.lib.test.ts", () => {
  it("no transforms: nothing to write", () => {
    assert.strictEqual(clipTransform("", "", 2), "");

    assert.strictEqual(releaseTransform("", "", 2), "");
  });

  it("M1: the transform of the clipped object is taken out of the clip", () => {
    // the target is moved by (10,5); the clip stands still: inside of the clip path it has to step back
    assert.strictEqual(clipTransform("translate(10,5)", "", 2), "translate(-10,-5)");

    assert.strictEqual(clipTransform("scale(2)", "", 2), "scale(0.5)");

    assert.strictEqual(clipTransform("translate(10,5)", "translate(10,5)", 2), "");
  });

  it("M1: a point of the clip is on screen where it was (target transform after the new one)", () => {
    const target = "translate(30,10) rotate(20) scale(1.5)";

    const clip = "rotate(-10 5 5)";

    const inside = clipTransform(target, clip, 6);

    const point = { x: 7, y: 3 };

    const before = apply(parseTransform(clip), point);

    const after = apply(multiply(parseTransform(target), parseTransform(inside)), point);

    assert.ok(Math.abs(before.x - after.x) < 1e-3 && Math.abs(before.y - after.y) < 1e-3, `${JSON.stringify(before)} != ${JSON.stringify(after)}`);
  });

  it("M2: released, the clip gets the transform of the object in front of its own: back where it was", () => {
    assert.strictEqual(releaseTransform("translate(10,5)", "translate(-10,-5)", 2), "");

    assert.strictEqual(releaseTransform("translate(10,5)", "", 2), "translate(10,5)");

    for (const [target, clip] of [
      ["translate(30,10) rotate(20) scale(1.5)", "rotate(-10 5 5)"],
      ["scale(2,0.5)", "translate(3,4)"],
      ["", "rotate(45)"],
    ]) {
      const back = releaseTransform(target, clipTransform(target, clip, 8), 8);

      const point = { x: 7, y: 3 };

      const expected = apply(parseTransform(clip), point);

      const actual = apply(parseTransform(back), point);

      assert.ok(Math.abs(expected.x - actual.x) < 1e-3 && Math.abs(expected.y - actual.y) < 1e-3, `${target} | ${clip}`);
    }
  });

  it("an object squashed to nothing cannot carry a clip", () => {
    assert.throws(() => clipTransform("scale(0)", "", 2), /cannot be undone/);
  });

  it("what a clip-path value points to", () => {
    assert.strictEqual(referenceOf("url(#clip)"), "clip");

    assert.strictEqual(referenceOf(' url( "#clip-2" ) '), "clip-2");

    assert.strictEqual(referenceOf("none"), null);

    assert.strictEqual(referenceOf("circle(50%)"), null);

    assert.strictEqual(referenceOf("url(other.svg#clip)"), null);

    assert.strictEqual(referenceOf(null), null);
  });
});
