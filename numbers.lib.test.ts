// Unit tests of numbers.lib.ts. Run only this file: node --test numbers.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { dragStep } from "./numbers.lib.ts";

describe("numbers", () => {
  it("step fits the range and is never bigger than 1", () => {
    const steps = [5000, 100, 24, 6, 1, 0.03, 0].map(dragStep);
    assert.deepStrictEqual(steps, [1, 1, 1, 0.1, 0.01, 0.001, 0.01]);
  });
});
