// Unit tests of numbers.lib.ts. Run only this file: node --test numbers.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { dragStep } from "./numbers.lib.ts";

describe("numbers", () => {
  it("step is 1 or less, a long move changes the value by about the range", () => {
    assert.deepStrictEqual(dragStep(24), { step: 1, pixels: 8 });
    assert.deepStrictEqual(dragStep(1), { step: 0.01, pixels: 2 });
    assert.deepStrictEqual(dragStep(6), { step: 0.1, pixels: 3 });
    assert.deepStrictEqual(dragStep(100), { step: 1, pixels: 2 });
    assert.deepStrictEqual(dragStep(5000), { step: 1, pixels: 1 });
    for (const range of [0.03, 0.5, 2, 7, 20, 99, 200]) {
      const { step, pixels } = dragStep(range);
      const change = (200 / pixels) * step;
      assert.ok(change > range * 0.6 && change < range * 1.5, `${range}: ${change}`);
    }
    assert.deepStrictEqual(dragStep(0), dragStep(1));
  });
});
