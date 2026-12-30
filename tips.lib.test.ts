// Unit tests of tips.lib.ts. Run only this file: node --test tips.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { cutAngle, isCut, TIP_CHOICES, tipLength, tipOptions } from "./tips.lib.ts";

describe("tips", () => {
  it("length of a tip and the angle are the same thing said in two ways", () => {
    assert.ok(Math.abs(tipLength(60) - 2) < 1e-9);
    assert.ok(Math.abs(tipLength(90) - Math.SQRT2) < 1e-9);
    for (const angle of [5, 15, 29, 90, 170]) {
      assert.ok(Math.abs(cutAngle(tipLength(angle)) - angle) < 1e-6);
    }
    assert.strictEqual(cutAngle(1), 180);
  });

  it("every choice does what its label says", () => {
    for (const { limit, label } of TIP_CHOICES) {
      const angle = parseInt(label, 10);
      if (Number.isNaN(angle)) {
        assert.ok(!isCut(2, limit));
      } else {
        assert.ok(isCut(angle - 0.1, limit), label);
        assert.ok(!isCut(angle + 1, limit), label);
      }
    }
  });

  it("number from a file stays, known ones are not doubled", () => {
    assert.strictEqual(tipOptions(4).length, TIP_CHOICES.length);
    assert.deepStrictEqual(tipOptions(10)[0], ["10", "11.5° and sharper (from the file)"]);
    assert.deepStrictEqual(tipOptions(1)[0], ["1", "all corners"]);
  });
});
