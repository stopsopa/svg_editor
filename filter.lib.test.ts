// Unit tests of filter.lib.ts. Run only this file: node --test filter.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { buildFilter, recogniseFilter, regionFor, type Effect, type FilterNode } from "./filter.lib.ts";
import { randomFrom } from "./testing.helpers.ts";

const BOX = { x: 10, y: 10, width: 20, height: 0 };

describe("filter", () => {
  it("what was built is recognised", () => {
    const random = randomFrom(110);
    const number = () => Math.round(random.between(0.1, 9) * 100) / 100;
    for (let i = 0; i < 500; i += 1) {
      const common = { blur: number(), color: "#abcdef", opacity: Math.round(random.next() * 100) / 100 };
      const effect: Effect = random.pick<Effect>([
        { preset: "shadow", dx: number(), dy: -number(), ...common },
        { preset: "glow", ...common },
        { preset: "blur", amount: number() },
      ]);
      assert.deepStrictEqual(recogniseFilter(buildFilter("f", effect, BOX, 1)), effect);
    }
  });

  it("anything similar but not the same is custom", () => {
    const good = buildFilter("f", { preset: "blur", amount: 1 }, BOX, 0);
    const change = (edit: (f: FilterNode) => void) => {
      const copy = structuredClone(good);
      edit(copy);
      return recogniseFilter(copy);
    };
    assert.notStrictEqual(recogniseFilter(good), "custom");
    assert.strictEqual(
      change((f) => f.children.push(f.children[0])),
      "custom",
    );
    assert.strictEqual(
      change((f) => (f.children[0].attributes.in = "SourceAlpha")),
      "custom",
    );
    assert.strictEqual(
      change((f) => (f.children[0].attributes.stdDeviation = "1 2")),
      "custom",
    );
    assert.strictEqual(
      change((f) => (f.attributes.primitiveUnits = "userSpaceOnUse")),
      "custom",
    );
    assert.strictEqual(
      change((f) => delete f.attributes.filterUnits),
      "custom",
    );
    assert.strictEqual(
      change((f) => (f.children = [])),
      "custom",
    );
  });

  it("region contains the shape and its far shadow, also for a line without height", () => {
    const r = regionFor({ preset: "shadow", dx: 8, dy: -6, blur: 2, color: "red", opacity: 1 }, BOX, 1);
    assert.deepStrictEqual(r, { x: 3, y: -3, width: 42, height: 20 });
  });
});
