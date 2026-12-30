/**
 * Unit tests of pathops.lib.ts: reverse, break apart, combine, open / close, join, flatten, simplify.
 * Geometry is checked by sampling: a flattened or simplified path is compared with points of the
 * original curves.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test pathops.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { cubicAt } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";
import { breakApart, combinePaths, countAnchors, flattenPath, flattenSubpath, joinEnds, reducePoints, reversePath, setClosed, simplifyPath, subpathsOf } from "./pathops.lib.ts";

/**
 * Distance from a point to a line made of straight pieces.
 */
function distanceTo(points: Point[], target: Point): number {
  let best = Number.POSITIVE_INFINITY;

  for (let index = 0; index + 1 < points.length; index += 1) {
    const a = points[index];

    const b = points[index + 1];

    const dx = b.x - a.x;

    const dy = b.y - a.y;

    const length = dx * dx + dy * dy;

    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((target.x - a.x) * dx + (target.y - a.y) * dy) / length));

    best = Math.min(best, Math.hypot(target.x - (a.x + dx * t), target.y - (a.y + dy * t)));
  }

  return best;
}

const pointsOf = (d: string): Point[] => {
  const [subpath] = subpathsOf(d);

  return [subpath.start, ...subpath.pieces.map((piece) => piece.to)];
};

describe("pathops.lib.test.ts: reverse", () => {
  it("lines: the same points, last first", () => {
    assert.strictEqual(reversePath("M0 0 L10 0 L10 10", 2), "M10 10 L10 0 L0 0");
  });

  it("P1: a curve reversed has its handles changed over", () => {
    assert.strictEqual(reversePath("M0 0 C1 2 3 4 5 6", 2), "M5 6 C3 4 1 2 0 0");

    assert.strictEqual(reversePath("M0 0 Q5 10 10 0", 2), "M10 0 Q5 10 0 0");
  });

  it("P2: an arc reversed turns the other way", () => {
    assert.strictEqual(reversePath("M0 0 A5 5 0 0 1 10 0", 2), "M10 0 A5 5 0 0 0 0 0");

    assert.strictEqual(reversePath("M0 0 A5 8 30 1 0 10 0", 2), "M10 0 A5 8 30 1 1 0 0");
  });

  it("relative commands, H, V, S and T are read first", () => {
    assert.strictEqual(reversePath("M10 10 h20 v10 l-5 5", 2), "M25 25 L30 20 L30 10 L10 10");

    assert.strictEqual(reversePath("M0 0 C0 10 10 10 10 0 S20 -10 20 0", 2), "M20 0 C20 -10 10 -10 10 0 C10 10 0 10 0 0");
  });

  it("closed stays closed, every subpath is reversed on its own, their order stays", () => {
    assert.strictEqual(reversePath("M0 0 L10 0 L10 10 Z M20 20 L30 20", 2), "M10 10 L10 0 L0 0 Z M30 20 L20 20");
  });

  it("twice is the path it was (as absolute commands)", () => {
    const d = "M0 0 C1 2 3 4 5 6 Q7 8 9 10 A5 5 0 0 1 20 10 L30 30 Z";

    assert.strictEqual(reversePath(reversePath(d, 2), 2), "M0 0 C1 2 3 4 5 6 Q7 8 9 10 A5 5 0 0 1 20 10 L30 30 Z");
  });
});

describe("pathops.lib.test.ts: pieces of a path", () => {
  const two = "M0 0 L10 0 L10 10 Z M2 2 L4 2 L4 4 Z";

  it("break apart gives every subpath as a path", () => {
    assert.deepStrictEqual(breakApart(two, 2), ["M0 0 L10 0 L10 10 Z", "M2 2 L4 2 L4 4 Z"]);

    assert.deepStrictEqual(breakApart("M0 0 L5 5", 2), ["M0 0 L5 5"]);
  });

  it("a subpath started by drawing after Z starts where the closed one started", () => {
    assert.deepStrictEqual(breakApart("M1 1 L5 1 L5 5 Z L9 9", 2), ["M1 1 L5 1 L5 5 Z", "M1 1 L9 9"]);
  });

  it("combine puts paths one after another", () => {
    assert.strictEqual(combinePaths(["M0 0 L10 0", " M2 2 h4 ", ""]), "M0 0 L10 0 M2 2 h4");

    assert.deepStrictEqual(breakApart(combinePaths(breakApart(two, 2)), 2), breakApart(two, 2));
  });

  it("close and open", () => {
    assert.strictEqual(setClosed("M0 0 L10 0 L10 10", true, 2), "M0 0 L10 0 L10 10 Z");

    // the closing line stays as a line: the stroke looks the same
    assert.strictEqual(setClosed("M0 0 L10 0 L10 10 Z", false, 2), "M0 0 L10 0 L10 10 L0 0");

    // already back at the start: no second line
    assert.strictEqual(setClosed("M0 0 L10 0 L0 0 Z", false, 2), "M0 0 L10 0 L0 0");

    assert.strictEqual(setClosed("M0 0 L10 0 L10 10 Z", true, 2), "M0 0 L10 0 L10 10 Z");
  });

  it("anchors are counted without the repeated closing point", () => {
    assert.strictEqual(countAnchors("M0 0 L10 0 L10 10 Z"), 3);

    assert.strictEqual(countAnchors("M0 0 L10 0 L10 10 L0 0 Z"), 3);

    assert.strictEqual(countAnchors("M0 0 L10 0 L10 10"), 3);

    assert.strictEqual(countAnchors("M0 0 L10 0 Z M5 5 L6 6"), 4);
  });
});

describe("pathops.lib.test.ts: join", () => {
  it("ends lying on each other become one line", () => {
    assert.deepStrictEqual(joinEnds("M0 0 L10 0 M10 0 L10 10", 0.01, 2), { d: "M0 0 L10 0 L10 10", joined: 1 });
  });

  it("the second piece is turned when it ends where the first ends", () => {
    assert.deepStrictEqual(joinEnds("M0 0 L10 0 M10 10 C12 8 12 2 10 0", 0.01, 2), { d: "M0 0 L10 0 C12 2 12 8 10 10", joined: 1 });
  });

  it("a line whose two ends meet is closed", () => {
    assert.deepStrictEqual(joinEnds("M0 0 L10 0 L10 10 L0 0.004", 0.01, 2), { d: "M0 0 L10 0 L10 10 L0 0 Z", joined: 1 });
  });

  it("three pieces in a ring join into one closed shape", () => {
    const result = joinEnds("M0 0 L10 0 M10 0 L5 8 M5 8 L0 0", 0.01, 2);

    assert.strictEqual(result.joined, 3);

    // one closed ring through the three corners (which corner it starts at depends on the order of joining)
    assert.match(result.d, /^M[-\d. ]+( L[-\d. ]+){3} Z$/);

    assert.deepStrictEqual(
      [...new Set(pointsOf(result.d).map((point) => `${point.x},${point.y}`))].sort(),
      ["0,0", "10,0", "5,8"],
    );
  });

  it("P6: ends which are apart stay apart", () => {
    assert.deepStrictEqual(joinEnds("M0 0 L10 0 M10.5 0 L20 0", 0.01, 2), { d: "M0 0 L10 0 M10.5 0 L20 0", joined: 0 });

    // within a bigger tolerance they are taken as one point
    assert.strictEqual(joinEnds("M0 0 L10 0 M10.5 0 L20 0", 1, 2).joined, 1);
  });

  it("closed subpaths are left alone", () => {
    assert.deepStrictEqual(joinEnds("M0 0 L10 0 L10 10 Z M0 0 L-5 -5", 0.01, 2), { d: "M0 0 L10 0 L10 10 Z M0 0 L-5 -5", joined: 0 });
  });
});

describe("pathops.lib.test.ts: flatten", () => {
  const curve = "M0 0 C0 40 60 40 60 0";

  it("only straight pieces come out, the ends stay", () => {
    const flat = flattenPath(curve, 0.25, 2);

    assert.match(flat, /^M0 0( L[-\d.]+ [-\d.]+)+$/);

    assert.ok(flat.endsWith("L60 0"));
  });

  it("P3: no point of the curve is further from the result than the tolerance", () => {
    for (const tolerance of [2, 0.5, 0.1]) {
      const points = flattenSubpath(subpathsOf(curve)[0], tolerance);

      let worst = 0;

      for (let step = 0; step <= 400; step += 1) {
        worst = Math.max(worst, distanceTo(points, cubicAt([{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 0 }], step / 400)));
      }

      assert.ok(worst <= tolerance, `tolerance ${tolerance}: off by ${worst}`);
    }
  });

  it("P3: a rougher tolerance gives fewer points, and never thousands", () => {
    const fine = flattenSubpath(subpathsOf(curve)[0], 0.01).length;

    const rough = flattenSubpath(subpathsOf(curve)[0], 2).length;

    assert.ok(rough < fine);

    assert.ok(rough >= 3);

    assert.ok(fine < 300, `${fine} points`);
  });

  it("a straight curve is one line", () => {
    assert.strictEqual(flattenPath("M0 0 C10 0 20 0 30 0", 0.1, 2), "M0 0 L30 0");
  });

  it("a half circle as an arc: every point is on the circle within the tolerance", () => {
    const points = flattenSubpath(subpathsOf("M0 0 A10 10 0 0 1 20 0")[0], 0.1);

    assert.ok(points.length > 6);

    for (const point of points) {
      assert.ok(Math.abs(Math.hypot(point.x - 10, point.y) - 10) < 1e-6);
    }

    // sweep 1 goes through the top (smaller y)
    assert.ok(points[Math.floor(points.length / 2)].y < -9);

    // the other sweep through the bottom
    const other = flattenSubpath(subpathsOf("M0 0 A10 10 0 0 0 20 0")[0], 0.1);

    assert.ok(other[Math.floor(other.length / 2)].y > 9);
  });

  it("an arc with radii too small to reach is still an arc, scaled up", () => {
    const points = flattenSubpath(subpathsOf("M0 0 A1 1 0 0 1 20 0")[0], 0.1);

    assert.ok(points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y)));

    assert.ok(Math.abs(Math.min(...points.map((point) => point.y)) + 10) < 0.2);
  });

  it("closed stays closed, lines stay as they are", () => {
    assert.strictEqual(flattenPath("M0 0 L10 0 L10 10 Z", 0.25, 2), "M0 0 L10 0 L10 10 Z");
  });
});

describe("pathops.lib.test.ts: simplify", () => {
  it("points on a straight line are not needed", () => {
    assert.deepStrictEqual(
      reducePoints(
        [
          { x: 0, y: 0 },
          { x: 5, y: 0.01 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        0.1,
      ),
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
    );
  });

  it("P4: a corner which sticks out more than the tolerance stays", () => {
    assert.strictEqual(simplifyPath("M0 0 L5 0.05 L10 0 L10 3 L10 10", 0.5, 2), "M0 0 L10 0 L10 10");

    // the same with a small bump of 2: it is kept
    assert.strictEqual(simplifyPath("M0 0 L5 2 L10 0 L10 10", 0.5, 2), "M0 0 L5 2 L10 0 L10 10");
  });

  it("P4: an open path keeps its ends, a closed one stays closed and at least a triangle", () => {
    assert.strictEqual(simplifyPath("M0 0 L1 0 L2 0 L3 0", 0.5, 2), "M0 0 L3 0");

    const square = simplifyPath("M0 0 L5 0 L10 0 L10 5 L10 10 L5 10 L0 10 L0 5 Z", 0.5, 2);

    assert.strictEqual(square, "M0 0 L10 0 L10 10 L0 10 Z");

    assert.match(simplifyPath("M0 0 L1 0.01 L2 0 Z", 5, 2), /^M[-\d. ]+ L[-\d. ]+ L[-\d. ]+ Z$/);
  });

  it("a curve becomes a few points which stay within the tolerance of it", () => {
    const simple = simplifyPath("M0 0 C0 40 60 40 60 0", 1, 2);

    const points = pointsOf(simple);

    assert.ok(points.length >= 4 && points.length <= 12, `${points.length} points`);

    for (let step = 0; step <= 200; step += 1) {
      const on = cubicAt([{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 0 }], step / 200);

      assert.ok(distanceTo(points, on) <= 1.3, `off by ${distanceTo(points, on)}`);
    }
  });

  it("a bigger tolerance never gives more points", () => {
    const wave = "M0 0 C10 20 20 -20 30 0 S50 20 60 0 S80 -20 90 0";

    let before = Number.POSITIVE_INFINITY;

    for (const tolerance of [0.1, 0.5, 2, 8]) {
      const count = countAnchors(simplifyPath(wave, tolerance, 2));

      assert.ok(count <= before, `tolerance ${tolerance}: ${count} after ${before}`);

      before = count;
    }
  });
});
