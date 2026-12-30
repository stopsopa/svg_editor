/**
 * Unit tests of pathdata.lib.ts: exact round trip of the text, absolute view of every command,
 * every edit rule of PLAN.md section 4.2 on a readable example, and the invariant on thousands of random
 * paths and random edits:
 *   geometry - the result has exactly the desired geometry
 *   locality - every segment outside of the touched neighbourhood is textually identical
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test pathdata.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { encode, normalizeAll, parsePath, quadraticToCubic, serializePath, toAbsolute, toDesired } from "./pathdata.lib.ts";
import type { Abs, Desired, PathData } from "./pathdata.lib.ts";
import { cubicAt } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";

const TAB = "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z";

const PENCIL =
  "M535.6 85.7c-21.9-21.9-57.3-21.9-79.2 0L432 110.1l97.9 97.9l24.4-24.4c21.9-21.9 21.9-57.3 0-79.2zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L496 241.9L398.1 144zM160 128c-53 0-96 43-96 96v256c0 53 43 96 96 96h256c53 0 96-43 96-96v-96c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H160c-17.7 0-32-14.3-32-32V224c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32z";

function createRandom(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296;
  };
}

function edit(d: string, change: (desired: Desired[]) => Desired[] | void, decimals: number = 2): { d: string; rules: string[]; path: PathData } {
  const path = parsePath(d);

  const desired = toDesired(path);

  const result = encode(path, change(desired) || desired, { decimals });

  return { d: serializePath(result.path), rules: result.changes.map((item) => `${item.index}:${item.rule}`), path: result.path };
}

function pointsOf(abs: Abs): Point[] {
  if (abs.type === "C") {
    return [abs.c1, abs.c2, abs.to];
  }

  if (abs.type === "Q") {
    return [abs.c, abs.to];
  }

  return [abs.to];
}

describe("pathdata.lib.test.ts: parse and serialise", () => {
  it("round trip is exact for every spelling", () => {
    const samples = [
      TAB,
      PENCIL,
      "M0 0",
      "  M 10,20   L 30 , 40  ",
      "m1 2 3 4 5 6",
      "M1.5.5-3-4",
      "M10-5L.5.5",
      "M0 0a25 25 0 01-50 0a25,25,0,1,0,50,0z",
      "M1e2 2E-1 l+3 -4",
      "M0 0 C 1 2 3 4 5 6 S 7 8 9 10 Q 1 1 2 2 T 3 3 Z",
      "M0,0\n\tL10,10\r\nz M5 5 l1 1",
      "M0 0zm1 1z",
    ];

    for (const sample of samples) {
      assert.strictEqual(serializePath(parsePath(sample)), sample);
    }
  });

  it("segments, implicit commands and arc flags", () => {
    const path = parsePath("M1 2 3 4m5 6 7 8a1 1 0 01 5 5");

    assert.deepStrictEqual(
      path.segments.map((segment) => [segment.command, segment.implicit, segment.args.join(",")]),
      [
        ["M", false, "1,2"],
        ["L", true, "3,4"],
        ["m", false, "5,6"],
        ["l", true, "7,8"],
        ["a", false, "1,1,0,0,1,5,5"],
      ],
    );
  });

  it("numbers glued together are split as svg says", () => {
    assert.deepStrictEqual(parsePath("M1.5.5-3-4").segments.map((segment) => segment.args), [
      ["1.5", ".5"],
      ["-3", "-4"],
    ]);
  });

  it("invalid data is an error with position", () => {
    assert.throws(() => parsePath("L1 2"), /has to start with M/);

    assert.throws(() => parsePath("M1"), /expected a number at position 2/);

    assert.throws(() => parsePath("M1 2 X"), /unexpected >X< at position 5/);

    assert.throws(() => parsePath("M0 0 z 1 2"), /unexpected >1</);

    assert.throws(() => parsePath("M0 0 a1 1 0 2 1 5 5"), /expected arc flag/);
  });

  it("empty path", () => {
    assert.strictEqual(serializePath(parsePath("")), "");

    assert.strictEqual(parsePath("  ").segments.length, 0);
  });
});

describe("pathdata.lib.test.ts: absolute view", () => {
  it("the rounded tab from the plan", () => {
    const abs = toAbsolute(parsePath(TAB));

    assert.deepStrictEqual(
      abs.map((item) => [item.type, item.to.x, item.to.y]),
      [
        ["M", 10, 10],
        ["L", 90, 10],
        ["L", 90, 40],
        ["A", 80, 50],
        ["L", 10, 50],
        ["Z", 10, 10],
      ],
    );
  });

  it("S and T reflect the previous control point, or start from the current point", () => {
    const abs = toAbsolute(parsePath("M0 0 C0 10 10 10 10 0 S20 -10 20 0 S30 5 30 0 Q35 10 40 0 T50 0 L60 0 T70 0"));

    assert.deepStrictEqual((abs[2] as { c1: Point }).c1, { x: 10, y: -10 });

    assert.deepStrictEqual((abs[3] as { c1: Point }).c1, { x: 20, y: 10 });

    assert.deepStrictEqual((abs[5] as { c: Point }).c, { x: 45, y: -10 });

    // T after a line: no control to reflect, it is the current point
    assert.deepStrictEqual((abs[7] as { c: Point }).c, { x: 60, y: 0 });
  });

  it("relative commands after Z start from the start of the subpath", () => {
    const abs = toAbsolute(parsePath("M10 10 l10 0 l0 10 z l-5 -5 m100 100 l1 1"));

    assert.deepStrictEqual(abs[4].to, { x: 5, y: 5 });

    assert.deepStrictEqual(abs[5].to, { x: 105, y: 105 });
  });

  it("quadratic raised to cubic draws the same curve", () => {
    const from = { x: 0, y: 0 };

    const control = { x: 10, y: 20 };

    const to = { x: 30, y: 0 };

    const [c1, c2] = quadraticToCubic(from, control, to);

    for (const t of [0.1, 0.5, 0.9]) {
      const u = 1 - t;

      const expected = { x: u * u * from.x + 2 * u * t * control.x + t * t * to.x, y: u * u * from.y + 2 * u * t * control.y + t * t * to.y };

      const actual = cubicAt([from, c1, c2, to], t);

      assert.ok(Math.abs(actual.x - expected.x) < 1e-9 && Math.abs(actual.y - expected.y) < 1e-9);
    }
  });
});

describe("pathdata.lib.test.ts: edit rules", () => {
  it("nothing desired to change: text is identical", () => {
    for (const sample of [TAB, PENCIL, "m1 2 3 4 5 6", "M1.5.5-3-4"]) {
      const result = edit(sample, () => {});

      assert.strictEqual(result.d, sample);

      assert.deepStrictEqual(result.rules, []);
    }
  });

  it("the example of the plan: locality, keep type, chain compensation", () => {
    const result = edit(TAB, (desired) => {
      desired[1].to = { x: 95, y: 10 };
    });

    assert.strictEqual(result.d, "M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z");

    assert.deepStrictEqual(result.rules, ["1:kept type", "2:upgraded"]);
  });

  it("keep type: v stays v when the anchor above it moves only vertically", () => {
    const result = edit(TAB, (desired) => {
      desired[2].to = { x: 90, y: 45 };
    });

    assert.strictEqual(result.d, "M10 10 h80 v35 a10 10 0 0 1 -10 5 H10 z");

    assert.deepStrictEqual(result.rules, ["2:kept type", "3:compensated"]);
  });

  it("fallback: H which would have to end elsewhere becomes L, in absolute flavour", () => {
    const result = edit("M10 10 H50 V40 H10 Z", (desired) => {
      desired[1].to = { x: 50, y: 15 };
    });

    assert.strictEqual(result.d, "M10 10 L50 15 V40 H10 Z");

    assert.deepStrictEqual(result.rules, ["1:upgraded"]);
  });

  it("absolute commands after a moved point need no compensation", () => {
    const result = edit("M10 10 L50 10 L50 40 L10 40 Z", (desired) => {
      desired[1].to = { x: 55, y: 12 };
    });

    assert.strictEqual(result.d, "M10 10 L55 12 L50 40 L10 40 Z");

    assert.deepStrictEqual(result.rules, ["1:kept type"]);
  });

  it("S dependant is expanded to C when the handle it borrows moves", () => {
    const result = edit("M0 0 C0 10 10 10 10 0 S20 -10 20 0", (desired) => {
      (desired[1] as { c2: Point }).c2 = { x: 12, y: 8 };
    });

    assert.strictEqual(result.d, "M0 0 C0 10 12 8 10 0 C10 -10 20 -10 20 0");

    assert.deepStrictEqual(result.rules, ["1:kept type", "2:expanded"]);
  });

  it("S stays S when its own end moves", () => {
    const result = edit("M0 0 C0 10 10 10 10 0 S20 -10 20 0", (desired) => {
      desired[2].to = { x: 25, y: 3 };
    });

    assert.strictEqual(result.d, "M0 0 C0 10 10 10 10 0 S20 -10 25 3");
  });

  it("T dependant is expanded to Q", () => {
    const result = edit("M0 0 q5 10 10 0 t10 0", (desired) => {
      (desired[1] as { c: Point }).c = { x: 6, y: 12 };
    });

    assert.strictEqual(result.d, "M0 0 q6 12 10 0 q5 -10 10 0");

    assert.deepStrictEqual(result.rules, ["1:kept type", "2:expanded"]);
  });

  it("arc stays an arc when its end point is dragged", () => {
    const result = edit(TAB, (desired) => {
      desired[3].to = { x: 78, y: 52 };
    });

    assert.strictEqual(result.d, "M10 10 h80 v30 a10 10 0 0 1 -12 12 L10 50 z");

    assert.deepStrictEqual(result.rules, ["3:kept type", "4:upgraded"]);
  });

  it("moving the first anchor: Z follows by itself, relative commands are compensated", () => {
    const result = edit("M10 10 l40 0 l0 30 z", (desired) => {
      desired[0].to = { x: 12, y: 14 };
    });

    assert.strictEqual(result.d, "M12 14 l38 -4 l0 30 z");

    assert.deepStrictEqual(result.rules, ["0:kept type", "1:compensated"]);

    assert.deepStrictEqual(toAbsolute(result.path)[3].to, { x: 12, y: 14 });
  });

  it("a relative subpath after Z is compensated when the start of the previous one moves", () => {
    const result = edit("M10 10 l10 0 l0 10 z m30 0 l5 5", (desired) => {
      desired[0].to = { x: 15, y: 10 };
    });

    assert.strictEqual(result.d, "M15 10 l5 0 l0 10 z m25 0 l5 5");

    assert.deepStrictEqual(toAbsolute(result.path)[4].to, { x: 40, y: 10 });
  });

  it("implicit commands stay implicit when they still follow the same command", () => {
    const result = edit("M0 0 10 0 10 10 0 10", (desired) => {
      desired[2].to = { x: 12, y: 11 };
    });

    assert.strictEqual(result.d, "M0 0 10 0 12 11 0 10");
  });

  it("implicit command gets its letter when the one before it changed type", () => {
    const result = edit("M0 0 h10 20 30", (desired) => {
      desired[1].to = { x: 10, y: 5 };
    });

    assert.strictEqual(result.d, "M0 0 l10 5 l20 -5 h30");

    assert.deepStrictEqual(result.rules, ["1:upgraded", "2:upgraded", "3:made explicit"]);
  });

  it("numbers never get glued to the previous token", () => {
    // rewritten implicit segment: a space is put where the source had none
    const rewritten = edit("M1.5.5l1 1.5.5.5", (desired) => {
      desired[1].to = { x: 3, y: 2 };
    });

    assert.strictEqual(rewritten.d, "M1.5.5l1.5 1.5 0 0.5");

    assert.deepStrictEqual(toAbsolute(rewritten.path)[2].to, { x: 3, y: 2.5 });

    // kept implicit segment after a rewritten one: ".5" would glue to "H6" as "H6.5"
    const kept = edit("M0 0H5.5.5", (desired) => {
      desired[1].to = { x: 6, y: 0 };
    });

    assert.strictEqual(kept.d, "M0 0H6 .5");

    assert.deepStrictEqual(kept.rules, ["1:kept type", "2:separator"]);

    assert.deepStrictEqual(toAbsolute(kept.path)[2].to, { x: 0.5, y: 0 });
  });

  it("precision: no more decimals than asked, unless existing numbers need them", () => {
    const coarse = edit("M10 10 l5 5", (desired) => {
      desired[1].to = { x: 20.5, y: 12 };
    }, 1);

    assert.strictEqual(coarse.d, "M10 10 l10.5 2");

    const fine = edit("M10.125 10 l5 5", (desired) => {
      desired[1].to = { x: 20.5, y: 12 };
    }, 1);

    assert.strictEqual(fine.d, "M10.125 10 l10.375 2");
  });

  it("insert and remove segments", () => {
    const inserted = edit("M0 0 l10 0 l0 10", (desired) => [
      desired[0],
      { type: "L", to: { x: 5, y: 0 }, source: 1 },
      { type: "L", to: { x: 10, y: 0 }, source: null, relative: true },
      desired[2],
    ]);

    assert.strictEqual(inserted.d, "M0 0 l5 0 l5 0 l0 10");

    // a path written without spaces gets the new segment without one too
    const compact = edit("M0 0l10 0l0 10", (desired) => [desired[0], { type: "L", to: { x: 5, y: 0 }, source: 1 }, { type: "L", to: { x: 10, y: 0 }, source: null, relative: true }, desired[2]]);

    assert.strictEqual(compact.d, "M0 0l5 0l5 0l0 10");

    assert.deepStrictEqual(inserted.rules, ["1:kept type", "2:inserted"]);

    const removed = edit("M0 0 l10 0 l0 10 l-10 0", (desired) => [desired[0], desired[1], desired[3]]);

    assert.strictEqual(removed.d, "M0 0 l10 0 l-10 10");

    assert.deepStrictEqual(removed.rules, ["2:compensated", "2:removed"]);
  });

  it("wrong desired list is refused", () => {
    const path = parsePath("M0 0 l1 1");

    const desired = toDesired(path);

    assert.throws(() => encode(path, [desired[1]], { decimals: 2 }), /first segment has to be M/);

    assert.throws(() => encode(path, [desired[0], { ...desired[0] }], { decimals: 2 }), /repeated source/);
  });

  it("normalizeAll: the naive rewrite for comparison", () => {
    assert.strictEqual(serializePath(normalizeAll(parsePath(TAB), { decimals: 2 })), "M10 10 L90 10 L90 40 A10 10 0 0 1 80 50 L10 50 Z");

    assert.strictEqual(serializePath(normalizeAll(parsePath("M0 0 q5 10 10 0 t10 0"), { decimals: 2 })), "M0 0 C3.33 6.67 6.67 6.67 10 0 C13.33 -6.67 16.67 -6.67 20 0");
  });
});

describe("pathdata.lib.test.ts: invariant on random paths and edits", () => {
  function randomPath(random: () => number): string {
    const n = (): string => {
      const value = Math.round((random() * 200 - 100) * 100) / 100;

      return String(value);
    };

    const flag = (): string => (random() < 0.5 ? "0" : "1");

    const letter = (lower: string): string => (random() < 0.5 ? lower : lower.toUpperCase());

    const parts: string[] = [`${letter("m")}${n()} ${n()}`];

    const count = 2 + Math.floor(random() * 9);

    let closed = false;

    for (let i = 0; i < count; i += 1) {
      const pick = random();

      if (closed) {
        parts.push(`${letter("m")}${n()} ${n()}`);

        closed = false;
      } else if (pick < 0.18) {
        parts.push(`${letter("l")}${n()} ${n()}`);
      } else if (pick < 0.28) {
        parts.push(`${letter("h")}${n()}`);
      } else if (pick < 0.38) {
        parts.push(`${letter("v")}${n()}`);
      } else if (pick < 0.52) {
        parts.push(`${letter("c")}${n()} ${n()} ${n()} ${n()} ${n()} ${n()}`);
      } else if (pick < 0.62) {
        parts.push(`${letter("s")}${n()} ${n()} ${n()} ${n()}`);
      } else if (pick < 0.72) {
        parts.push(`${letter("q")}${n()} ${n()} ${n()} ${n()}`);
      } else if (pick < 0.8) {
        parts.push(`${letter("t")}${n()} ${n()}`);
      } else if (pick < 0.88) {
        parts.push(`${letter("a")}${Math.abs(Number(n())) + 1} ${Math.abs(Number(n())) + 1} ${n()} ${flag()} ${flag()} ${n()} ${n()}`);
      } else if (pick < 0.94) {
        // a command repeated without its letter
        parts.push(`${letter("l")}${n()} ${n()} ${n()} ${n()}`);
      } else {
        parts.push(letter("z"));

        closed = random() < 0.6;
      }
    }

    return parts.join(random() < 0.5 ? " " : "");
  }

  it("5000 random paths: untouched path is written back identically", () => {
    const random = createRandom(42);

    for (let i = 0; i < 5000; i += 1) {
      const d = randomPath(random);

      const path = parsePath(d);

      assert.strictEqual(serializePath(path), d);

      const result = encode(path, toDesired(path), { decimals: 2 });

      assert.strictEqual(serializePath(result.path), d, d);

      assert.strictEqual(result.changes.length, 0, d);
    }
  });

  it("5000 random edits: geometry is the desired one, the rest of the text is identical", () => {
    const random = createRandom(2026);

    let checked = 0;

    for (let i = 0; i < 5000; i += 1) {
      const d = randomPath(random);

      const path = parsePath(d);

      const desired = toDesired(path);

      const movable = desired.map((item, index) => (item.type === "Z" ? -1 : index)).filter((index) => index !== -1);

      const target = movable[Math.floor(random() * movable.length)];

      const before = desired[target].to;

      desired[target].to = {
        x: Math.round((before.x + random() * 40 - 20) * 100) / 100,
        y: Math.round((before.y + random() * 40 - 20) * 100) / 100,
      };

      const result = encode(path, desired, { decimals: 2 });

      const text = serializePath(result.path);

      // the result is valid path data and reads back to the same structure
      const reparsed = parsePath(text);

      assert.strictEqual(serializePath(reparsed), text);

      assert.strictEqual(reparsed.segments.length, path.segments.length, `${d}  ->  ${text}`);

      // geometry: every point of every segment is where it was desired
      const actual = toAbsolute(reparsed);

      for (const [index, wanted] of desired.entries()) {
        assert.strictEqual(actual[index].type, wanted.type, `${d}  ->  ${text}`);

        if (wanted.type === "Z") {
          // where Z ends is not a wish: it follows the start of its subpath
          continue;
        }

        const got = pointsOf(actual[index]);

        const expected = pointsOf(wanted as unknown as Abs);

        for (const [k, point] of expected.entries()) {
          assert.ok(
            Math.abs(got[k].x - point.x) < 1e-6 && Math.abs(got[k].y - point.y) < 1e-6,
            `segment ${index} of ${d}  ->  ${text}: expected ${JSON.stringify(point)}, got ${JSON.stringify(got[k])}`,
          );
        }
      }

      // locality: only the moved segment, the one after it, and - when the start of a subpath moved -
      // the segment right after the Z closing that subpath may differ. An implicit command directly after
      // a rewritten one may get its letter
      const allowed = new Set<number>([target, target + 1, target + 2]);

      if (desired[target].type === "M") {
        for (let index = target + 1; index < desired.length; index += 1) {
          if (desired[index].type === "Z") {
            allowed.add(index + 1);

            allowed.add(index + 2);
          }

          if (desired[index].type === "M") {
            break;
          }
        }
      }

      for (const [index, segment] of result.path.segments.entries()) {
        if (!allowed.has(index)) {
          assert.strictEqual(segment.lead + segment.text, path.segments[index].lead + path.segments[index].text, `segment ${index} of ${d}  ->  ${text} (moved ${target})`);
        }
      }

      checked += 1;
    }

    assert.strictEqual(checked, 5000);
  });
});
