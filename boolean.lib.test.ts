// Unit tests of boolean.lib.ts: areas are compared with counting of random points. Run: node --test boolean.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import paperModule from "paper/dist/paper-core.js";
import { combine, offsetArea, type Operation, type Paper } from "./boolean.lib.ts";
import { closeTo, randomFrom } from "./testing.helpers.ts";

type Shape = {
  contains: (p: unknown) => boolean;
  area: number;
  getNearestPoint: (p: unknown) => { getDistance: (p: unknown) => number };
};

const paper = paperModule as unknown as Paper;

const { CompoundPath, Point } = paperModule as unknown as {
  CompoundPath: new (d: string) => Shape;
  Point: new (x: number, y: number) => unknown;
};

const SQUARE = "M0 0H20V20H0Z";

const area = (d: string): number => (d === "" ? 0 : Math.round(Math.abs(new CompoundPath(d).area) * 1e6) / 1e6);

const run = (operation: Operation, ...list: string[]) =>
  combine(
    paper,
    operation,
    list.map((d) => ({ d, evenodd: false })),
  );

describe("boolean", () => {
  it("two squares", () => {
    const other = "M10 10H30V30H10Z";
    assert.strictEqual(area(run("unite", SQUARE, other)), 700);
    assert.strictEqual(area(run("subtract", SQUARE, other)), 300);
    assert.strictEqual(area(run("intersect", SQUARE, other)), 100);
    assert.strictEqual(area(run("exclude", SQUARE, other)), 600);
    assert.strictEqual(run("intersect", SQUARE, "M50 50h5v5z"), "");
    assert.strictEqual(area(run("unite", SQUARE, other, "M40 0h5v5h-5z")), 725);
  });

  it("holes follow fill-rule", () => {
    const frame = "M0 0H20V20H0Z M5 5H15V15H5Z";
    assert.strictEqual(
      area(
        combine(paper, "unite", [
          { d: frame, evenodd: true },
          { d: "M100 0h1v1h-1z", evenodd: false },
        ]),
      ),
      301,
    );
    assert.strictEqual(
      area(
        combine(paper, "unite", [
          { d: frame, evenodd: false },
          { d: "M100 0h1v1h-1z", evenodd: false },
        ]),
      ),
      401,
    );
  });

  it("random curved shapes: every point is where the operation says", () => {
    const random = randomFrom(140);
    const blob = () => {
      const [x, y, r] = [random.between(20, 60), random.between(20, 60), random.between(8, 30)];
      return `M${x - r} ${y}C${x - r} ${y - r * 1.4} ${x + r} ${y - r} ${x + r} ${y}S${x} ${y + r * 1.5} ${x - r} ${y}Z`;
    };
    const rules: Record<Operation, (a: boolean, b: boolean) => boolean> = {
      unite: (a, b) => a || b,
      subtract: (a, b) => a && !b,
      intersect: (a, b) => a && b,
      exclude: (a, b) => a !== b,
    };
    for (let i = 0; i < 25; i += 1) {
      const [a, b] = [blob(), blob()];
      const [A, B] = [new CompoundPath(a), new CompoundPath(b)];
      for (const [operation, rule] of Object.entries(rules)) {
        const d = run(operation as Operation, a, b);
        const result = d === "" ? null : new CompoundPath(d);
        for (let k = 0; k < 60; k += 1) {
          const p = new Point(random.between(0, 90), random.between(0, 90));
          const near = [A, B].some((s) => s.getNearestPoint(p).getDistance(p) < 0.05);
          assert.ok(
            near || (result?.contains(p) ?? false) === rule(A.contains(p), B.contains(p)),
            `${operation} ${a} ${b}`,
          );
        }
      }
    }
  });
});

describe("offset", () => {
  it("square bigger with round corners, smaller with sharp ones, too small disappears", () => {
    const one = { d: SQUARE, evenodd: false };
    closeTo(area(offsetArea(paper, one, 5, 0.05)), 400 + 4 * 100 + Math.PI * 25, 0.5);
    closeTo(area(offsetArea(paper, one, -5, 0.05)), 100, 0.01);
    assert.strictEqual(offsetArea(paper, one, -11, 0.05), "");
    closeTo(area(offsetArea(paper, { d: "M0 0H10", evenodd: false }, 2, 0.05, true)), 40 + Math.PI * 4, 0.1);
  });

  it("sharp corners: square stays a square, a very narrow corner stays round, a circle is not changed", () => {
    const sharp = (d: string, by: number) => offsetArea(paper, { d, evenodd: false }, by, 0.01, false, "sharp");
    closeTo(area(sharp(SQUARE, 5)), 900, 0.01);
    closeTo(area(sharp(SQUARE, -5)), 100, 0.01);
    const box = (d: string) => (new CompoundPath(d) as unknown as { bounds: { right: number } }).bounds;
    closeTo(box(sharp("M0 -1L40 0L0 1Z", 2)).right, 42, 0.01);
    const circle = "M0 10A10 10 0 1 1 20 10A10 10 0 1 1 0 10Z";
    closeTo(area(sharp(circle, 5)), area(offsetArea(paper, { d: circle, evenodd: false }, 5, 0.01)), 0.2);
  });

  it("sharp corners of random polygons: every side is moved by the distance", () => {
    const random = randomFrom(7);
    for (let i = 0; i < 40; i += 1) {
      const n = 4 + (i % 4);
      // convex, so the expected result is simple: what is inside of all moved sides
      const points = Array.from({ length: n }, (_, k) => {
        const angle = ((k + random.between(-0.25, 0.25)) / n) * 2 * Math.PI;
        return { x: 50 + 30 * Math.cos(angle), y: 50 + 30 * Math.sin(angle) };
      });
      const by = random.between(2, 8);
      const d = `M${points.map((p) => `${p.x} ${p.y}`).join("L")}Z`;
      const result = new CompoundPath(offsetArea(paper, { d, evenodd: false }, by, 0.05, false, "sharp"));
      for (let k = 0; k < 200; k += 1) {
        const p = { x: random.between(0, 100), y: random.between(0, 100) };
        const outside = points.map((a, j) => {
          const b = points[(j + 1) % n];
          return ((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y) - by;
        });
        const furthest = Math.max(...outside);
        assert.ok(Math.abs(furthest) < 0.05 || result.contains(new Point(p.x, p.y)) === furthest < 0, `${d} ${by}`);
      }
    }
  });

  it("every point of the result lies in the given distance from the shape", () => {
    const d = "M10 40C10 0 60 0 60 40S30 90 10 40Z";
    const shape = new CompoundPath(d);
    for (const by of [6, -6]) {
      const result = offsetArea(paper, { d, evenodd: false }, by, 0.05);
      const points = [...result.matchAll(/[a-z]/gi)].length;
      assert.ok(points > 3);
      const line = new CompoundPath(result) as unknown as {
        length: number;
        children: { length: number; getPointAt: (n: number) => unknown }[];
      };
      for (const child of line.children) {
        for (let k = 0; k < 40; k += 1) {
          const p = child.getPointAt((child.length * k) / 40);
          closeTo(shape.getNearestPoint(p).getDistance(p), 6, 0.12);
        }
      }
    }
  });
});
