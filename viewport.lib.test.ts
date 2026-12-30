// Unit tests of the pure part of viewport.lib.ts. Run only this file: node --test viewport.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import {
  fitView,
  gridStep,
  panView,
  parseLength,
  parseViewBox,
  resizeBox,
  resolveFrame,
  zoomView,
} from "./viewport.lib.ts";
import { closeTo, randomFrom } from "./testing.helpers.ts";

const LIMITS = { zoomMin: 0.1, zoomMax: 64 };

describe("viewport", () => {
  it("lengths and viewBox", () => {
    assert.strictEqual(parseLength("24"), 24);
    assert.strictEqual(parseLength(" 1in "), 96);
    closeTo(parseLength("25.4mm") as number, 96);
    assert.strictEqual(parseLength("2em"), 32);
    for (const none of ["100%", "auto", "", null, "-5", "0", "5 px"]) {
      assert.strictEqual(parseLength(none), null, String(none));
    }
    assert.deepStrictEqual(parseViewBox("-1, 2 3  4"), { x: -1, y: 2, width: 3, height: 4 });
    for (const none of ["0 0 0 5", "0 0 5", "a b c d", null]) {
      assert.strictEqual(parseViewBox(none), null, String(none));
    }
  });

  it("order of looking for the frame", () => {
    const content = { x: 5, y: 6, width: 7, height: 8 };
    const frame = (viewBox: string | null, width: string | null, height: string | null) => {
      const { source, rect } = resolveFrame({ viewBox, width, height, content });
      return [source, rect.x, rect.y, rect.width, rect.height];
    };
    assert.deepStrictEqual(frame("0 0 24 12", null, null), ["viewBox", 0, 0, 24, 12]);
    assert.deepStrictEqual(frame("0 0 24 12", "48", null), ["viewBox", 0, 0, 48, 24]);
    assert.deepStrictEqual(frame("0 0 24 12", "100%", "100%"), ["viewBox", 0, 0, 24, 12]);
    assert.deepStrictEqual(frame("0 0 24 12", "50", "50"), ["viewBox", 0, 0, 50, 50]);
    assert.deepStrictEqual(frame(null, "1in", "20"), ["size", 0, 0, 96, 20]);
    assert.deepStrictEqual(frame(null, "50%", "20"), ["content", 5, 6, 7, 8]);
    assert.deepStrictEqual(resolveFrame({ viewBox: null, width: null, height: null, content: null }).rect.width, 100);
  });

  it("zoom keeps the point under the cursor, pan follows the mouse", () => {
    const random = randomFrom(70);
    for (let i = 0; i < 1000; i += 1) {
      const view = { x: random.between(-50, 50), y: random.between(-50, 50), zoom: random.between(0.1, 60) };
      const at = { x: random.between(0, 900), y: random.between(0, 600) };
      const next = zoomView(view, at, random.between(0.1, 60));
      closeTo(next.x + at.x / next.zoom, view.x + at.x / view.zoom, 1e-6);
      closeTo(next.y + at.y / next.zoom, view.y + at.y / view.zoom, 1e-6);
      const moved = panView(view, { x: 10, y: -20 });
      closeTo((view.x - moved.x) * view.zoom, 10, 1e-6);
    }
  });

  it("fit", () => {
    const view = fitView({ x: 0, y: 0, width: 24, height: 24 }, { width: 500, height: 300 }, 30, LIMITS);
    assert.strictEqual(view.zoom, 10);
    assert.deepStrictEqual([view.x, view.y], [12 - 25, 12 - 15]);
    assert.strictEqual(fitView({ x: 0, y: 0, width: 1, height: 1 }, { width: 500, height: 500 }, 0, LIMITS).zoom, 64);
  });

  it("frame resized by its edges, the opposite one stays", () => {
    const box = { x: 0, y: 0, width: 24, height: 20 };
    const to = (edge: Parameters<typeof resizeBox>[1], x: number, y: number) =>
      resizeBox(box, edge, { x, y }, Math.round);
    assert.deepStrictEqual(to("se", 3.4, -2.2), { x: 0, y: 0, width: 27, height: 18 });
    assert.deepStrictEqual(to("w", -5, 9), { x: -5, y: 0, width: 29, height: 20 });
    assert.deepStrictEqual(to("n", 5, 100), { x: 0, y: 19, width: 24, height: 1 });
  });

  it("grid never gets too dense", () => {
    assert.strictEqual(gridStep(20), 1);
    assert.strictEqual(gridStep(4), 2);
    assert.strictEqual(gridStep(1.7), 5);
    assert.ok(gridStep(0.01) * 0.01 >= 8);
  });
});
