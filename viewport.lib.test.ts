/**
 * Unit tests of the pure core of viewport.lib.ts: parsing of viewBox and lengths, where the frame
 * of a document is for every way a file may declare it, and zoom / pan / fit maths.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test viewport.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { clampZoom, fitView, frameLabel, hostViewBox, panBy, parseLength, parseViewBox, resolveFrame, zoomAt } from "./viewport.lib.ts";

const limits = { zoomMin: 0.1, zoomMax: 64 };

function near(actual: number, expected: number, epsilon: number = 1e-9): void {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${expected}, got ${actual}`);
}

describe("viewport.lib.test.ts: parsing", () => {
  it("viewBox", () => {
    assert.deepStrictEqual(parseViewBox("0 0 24 24"), { x: 0, y: 0, width: 24, height: 24 });

    assert.deepStrictEqual(parseViewBox(" -50,-20 , 200 120 "), { x: -50, y: -20, width: 200, height: 120 });

    assert.strictEqual(parseViewBox(null), null);

    assert.strictEqual(parseViewBox("0 0 24"), null);

    assert.strictEqual(parseViewBox("0 0 0 24"), null);

    assert.strictEqual(parseViewBox("0 0 a 24"), null);
  });

  it("lengths in absolute units are pixels", () => {
    assert.strictEqual(parseLength("24"), 24);

    assert.strictEqual(parseLength("24px"), 24);

    assert.strictEqual(parseLength("1in"), 96);

    near(parseLength("25.4mm") as number, 96);

    near(parseLength("2.54cm") as number, 96);

    assert.strictEqual(parseLength("72pt"), 96);

    assert.strictEqual(parseLength(" 1.5e1PX "), 15);
  });

  it("percentages, font relative units and garbage give no size", () => {
    for (const value of ["100%", "2em", "3rem", "1ex", "abc", "", "0", "-5", null]) {
      assert.strictEqual(parseLength(value), null, String(value));
    }
  });
});

describe("viewport.lib.test.ts: frame", () => {
  const content = { x: 5, y: 7, width: 30, height: 20 };

  it("V1 viewBox only", () => {
    assert.deepStrictEqual(resolveFrame({ viewBox: "0 0 24 24", width: null, height: null }, content), { x: 0, y: 0, width: 24, height: 24, source: "viewBox" });
  });

  it("V2 width and height only", () => {
    assert.deepStrictEqual(resolveFrame({ viewBox: null, width: "640", height: "480" }, content), { x: 0, y: 0, width: 640, height: 480, source: "size" });
  });

  it("V3 both, with different proportions: the box the browser allocates", () => {
    assert.deepStrictEqual(resolveFrame({ viewBox: "0 0 100 100", width: "300", height: "100" }, content), { x: 0, y: 0, width: 300, height: 100, source: "size" });
  });

  it("V4 percentages count as not declared", () => {
    assert.deepStrictEqual(resolveFrame({ viewBox: "0 0 24 24", width: "100%", height: "100%" }, content).source, "viewBox");

    assert.deepStrictEqual(resolveFrame({ viewBox: null, width: "100%", height: "50%" }, content), { ...content, source: "content" });
  });

  it("V5 physical units", () => {
    const frame = resolveFrame({ viewBox: "0 0 10 10", width: "1in", height: "0.5in" }, content);

    assert.deepStrictEqual(frame, { x: 0, y: 0, width: 96, height: 48, source: "size" });
  });

  it("V6 nothing declared: estimated from content", () => {
    assert.deepStrictEqual(resolveFrame({ viewBox: null, width: null, height: null }, content), { ...content, source: "content" });

    assert.deepStrictEqual(resolveFrame({ viewBox: null, width: null, height: null }, null), { x: 0, y: 0, width: 100, height: 100, source: "content" });
  });

  it("V7 viewBox not starting at 0 0 still gives a box at 0 0 of its size", () => {
    assert.deepStrictEqual(resolveFrame({ viewBox: "-50 -20 200 120", width: null, height: null }, content), { x: 0, y: 0, width: 200, height: 120, source: "viewBox" });
  });

  it("only one of width / height with a viewBox: the other follows its proportions", () => {
    assert.deepStrictEqual(resolveFrame({ viewBox: "0 0 200 100", width: "50", height: null }, content), { x: 0, y: 0, width: 50, height: 25, source: "viewBox" });

    assert.deepStrictEqual(resolveFrame({ viewBox: "0 0 200 100", width: null, height: "50" }, content), { x: 0, y: 0, width: 100, height: 50, source: "viewBox" });
  });

  it("label says where the frame comes from", () => {
    assert.strictEqual(frameLabel({ x: 0, y: 0, width: 24, height: 24, source: "viewBox" }, { viewBox: "0,0  24 24" }), "0 0 24 24 · from viewBox");

    assert.strictEqual(frameLabel({ x: 0, y: 0, width: 640, height: 480, source: "size" }, { viewBox: null }), "640 × 480 · from width / height");

    assert.strictEqual(frameLabel({ x: 5, y: 7, width: 30.126, height: 20, source: "content" }, { viewBox: null }), "30.13 × 20 · estimated from content, the svg declares no frame");
  });
});

describe("viewport.lib.test.ts: view", () => {
  const canvas = { width: 400, height: 300 };

  it("host viewBox of a view", () => {
    assert.strictEqual(hostViewBox({ zoom: 1, x: 0, y: 0 }, canvas), "0 0 400 300");

    assert.strictEqual(hostViewBox({ zoom: 2, x: 10, y: -5 }, canvas), "10 -5 200 150");
  });

  it("zoom keeps the point under the cursor, for many random cases", () => {
    let state = 11;

    const random = (): number => {
      state = (state * 1664525 + 1013904223) % 4294967296;

      return state / 4294967296;
    };

    for (let i = 0; i < 2000; i += 1) {
      const view = { zoom: 0.2 + random() * 10, x: random() * 500 - 250, y: random() * 500 - 250 };

      const at = { x: random() * 400, y: random() * 300 };

      const before = { x: view.x + at.x / view.zoom, y: view.y + at.y / view.zoom };

      const next = zoomAt(view, 0.5 + random() * 2, at, limits);

      near(next.x + at.x / next.zoom, before.x, 1e-9);

      near(next.y + at.y / next.zoom, before.y, 1e-9);
    }
  });

  it("zoom stays inside the limits", () => {
    assert.strictEqual(zoomAt({ zoom: 60, x: 0, y: 0 }, 10, { x: 0, y: 0 }, limits).zoom, 64);

    assert.strictEqual(zoomAt({ zoom: 0.2, x: 0, y: 0 }, 0.01, { x: 0, y: 0 }, limits).zoom, 0.1);

    assert.strictEqual(clampZoom(5, limits), 5);
  });

  it("pan moves by screen pixels whatever the zoom", () => {
    assert.deepStrictEqual(panBy({ zoom: 2, x: 10, y: 10 }, 20, -40), { zoom: 2, x: 0, y: 30 });
  });

  it("fit centres the frame with padding", () => {
    const view = fitView({ x: 0, y: 0, width: 24, height: 24, source: "viewBox" }, canvas, 30, limits);

    // 240px of height available for 24 units
    assert.strictEqual(view.zoom, 10);

    // frame is 240px wide in a 400px canvas: 80px, that is 8 units, on each side
    near(view.x, -8);

    near(view.y, -3);
  });

  it("fit of a frame which does not start at 0 0", () => {
    const view = fitView({ x: 50, y: 20, width: 100, height: 100, source: "content" }, canvas, 0, limits);

    assert.strictEqual(view.zoom, 3);

    near(view.x, 50 - (400 / 3 - 100) / 2);

    near(view.y, 20);
  });
});
