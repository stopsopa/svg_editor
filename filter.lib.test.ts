/**
 * Unit tests of filter.lib.ts (pure core): the filter of each preset, recognising it again (also with
 * random parameters), near misses which have to stay custom, the region an effect needs.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test filter.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { buildFilter, clampParam, recognise, regionFor, startParams } from "./filter.lib.ts";
import type { FilterDefaults, FilterDesc, Params, Preset } from "./filter.lib.ts";

const defaults: FilterDefaults = {
  shadow: { dx: 0.5, dy: 0.5, blur: 0.5, color: "#000000", opacity: 0.4 },
  glow: { blur: 1, color: "#000000", opacity: 0.6 },
  blur: { amount: 0.5 },
  max: { offset: 8, blur: 8 },
};

const box = { x: 10, y: 10, width: 20, height: 10 };

const withId = (filter: FilterDesc): FilterDesc => ({ ...filter, attributes: { id: "shadow", ...filter.attributes } });

describe("filter.lib.test.ts", () => {
  it("presets start with the values of the config", () => {
    assert.deepStrictEqual(startParams("shadow", defaults), { dx: 0.5, dy: 0.5, blur: 0.5, color: "#000000", opacity: 0.4 });

    assert.deepStrictEqual(startParams("glow", defaults), { dx: 0, dy: 0, blur: 1, color: "#000000", opacity: 0.6 });

    assert.deepStrictEqual(startParams("blur", defaults), { dx: 0, dy: 0, blur: 0.5, color: "#000000", opacity: 1 });
  });

  it("L1: the region has room for the blur on every side and for the offset on its side", () => {
    const params: Params = { dx: 4, dy: -2, blur: 2, color: "#000", opacity: 1 };

    // room: 3 * 2 + 1 = 7 on every side; 4 more to the right, 2 more to the top
    assert.deepStrictEqual(regionFor(box, params), { x: 3, y: 1, width: 38, height: 26 });

    // the stroke sticks out of the box by half of its width
    assert.deepStrictEqual(regionFor(box, { ...params, dx: 0, dy: 0 }, 4), { x: 1, y: 1, width: 38, height: 28 });
  });

  it("L2: a line without height still gets a region with a height", () => {
    const region = regionFor({ x: 0, y: 50, width: 100, height: 0 }, { dx: 0, dy: 3, blur: 1, color: "#000", opacity: 1 });

    assert.ok(region.height > 0);

    assert.deepStrictEqual(region, { x: -4, y: 46, width: 108, height: 11 });
  });

  it("what each preset is written as; the region is in absolute units", () => {
    const params: Params = { dx: 1, dy: 2, blur: 0.5, color: "red", opacity: 0.4 };

    const region = { x: 1, y: 2, width: 30, height: 40 };

    assert.deepStrictEqual(buildFilter("shadow", params, region), {
      tag: "filter",
      attributes: { filterUnits: "userSpaceOnUse", x: "1", y: "2", width: "30", height: "40" },
      children: [{ tag: "feDropShadow", attributes: { dx: "1", dy: "2", stdDeviation: "0.5", "flood-color": "red", "flood-opacity": "0.4" }, children: [] }],
    });

    assert.deepStrictEqual(buildFilter("glow", params, region).children[0].attributes, { dx: "0", dy: "0", stdDeviation: "0.5", "flood-color": "red", "flood-opacity": "0.4" });

    assert.deepStrictEqual(buildFilter("blur", params, region).children, [{ tag: "feGaussianBlur", attributes: { stdDeviation: "0.5" }, children: [] }]);
  });

  it("a built filter is recognised again, with its parameters, for every preset and random values", () => {
    let seed = 7;

    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;

      return seed / 2147483648;
    };

    for (let round = 0; round < 200; round += 1) {
      const preset = (["shadow", "glow", "blur"] as Preset[])[Math.floor(random() * 3)];

      const params: Params = {
        // a shadow without any offset is a glow: keep it off zero
        dx: Math.round((random() * 8 + 0.1) * 1000) / 1000,
        dy: Math.round((random() * 16 - 8) * 1000) / 1000,
        blur: Math.round(random() * 8 * 1000) / 1000,
        color: random() < 0.5 ? "#1a73e8" : "currentColor",
        opacity: Math.round(random() * 1000) / 1000,
      };

      const result = recognise(withId(buildFilter(preset, params, regionFor(box, params))));

      assert.notStrictEqual(result, "custom");

      if (result !== "custom") {
        assert.strictEqual(result.preset, preset);

        assert.strictEqual(result.params.blur, params.blur);

        if (preset !== "blur") {
          assert.strictEqual(result.params.color, params.color);

          assert.strictEqual(result.params.opacity, params.opacity);
        }

        if (preset === "shadow") {
          assert.strictEqual(result.params.dx, params.dx);

          assert.strictEqual(result.params.dy, params.dy);
        }
      }
    }
  });

  it("L5: near misses stay custom", () => {
    const shadow = withId(buildFilter("shadow", startParams("shadow", defaults), box));

    const primitive = shadow.children[0];

    const variants: FilterDesc[] = [
      // one more primitive
      { ...shadow, children: [primitive, { tag: "feOffset", attributes: { dx: "1" }, children: [] }] },
      // one more attribute on the primitive
      { ...shadow, children: [{ ...primitive, attributes: { ...primitive.attributes, result: "s" } }] },
      // one more attribute on the filter
      { ...shadow, attributes: { ...shadow.attributes, "color-interpolation-filters": "sRGB" } },
      // a region in percentages
      { ...shadow, attributes: { id: "s", x: "-20%", y: "-20%", width: "140%", height: "140%" } },
      // another primitive
      { ...shadow, children: [{ tag: "feColorMatrix", attributes: { type: "saturate", values: "0" }, children: [] }] },
      // a blur with two numbers
      { ...shadow, children: [{ tag: "feGaussianBlur", attributes: { stdDeviation: "1 3" }, children: [] }] },
      // a blur which names its input
      { ...shadow, children: [{ tag: "feGaussianBlur", attributes: { stdDeviation: "1", in: "SourceAlpha" }, children: [] }] },
      // a shadow without a colour
      { ...shadow, children: [{ tag: "feDropShadow", attributes: { dx: "1", dy: "1", stdDeviation: "1", "flood-opacity": "1" }, children: [] }] },
      // no primitive at all
      { ...shadow, children: [] },
      { tag: "linearGradient", attributes: {}, children: [] },
    ];

    for (const [index, variant] of variants.entries()) {
      assert.strictEqual(recognise(variant), "custom", `variant ${index}`);
    }
  });

  it("slider values stay inside of what the config allows", () => {
    assert.strictEqual(clampParam("dx", 20, defaults.max), 8);

    assert.strictEqual(clampParam("dy", -20, defaults.max), -8);

    assert.strictEqual(clampParam("blur", -1, defaults.max), 0);

    assert.strictEqual(clampParam("blur", 99, defaults.max), 8);

    assert.strictEqual(clampParam("opacity", 3, defaults.max), 1);

    assert.strictEqual(clampParam("opacity", Number.NaN, defaults.max), 0);
  });
});
