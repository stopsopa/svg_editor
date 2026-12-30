/**
 * Unit tests of bezier.lib.ts: estimation of node types (with tolerance edges), the rule of every node type
 * when a handle is moved, switching of types as a geometry operation, handle operations, inserting and
 * removing anchors, hit testing - and the promises of the plan on thousands of random cases:
 *   - a model built from any path and written back without an edit changes nothing in the text
 *   - after switching to a type, estimation returns that type
 *   - any sequence of edits ends in a valid model which can be written and read back
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test bezier.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import {
  addHandle,
  closeSubpath,
  commit,
  fromPath,
  hitTest,
  inferNodeType,
  insertAnchorAt,
  isValid,
  moveAnchor,
  moveHandle,
  openSubpath,
  removeAnchor,
  removeHandle,
  setNodeType,
  toggleSharp,
} from "./bezier.lib.ts";
import type { Model, NodeType, Ref } from "./bezier.lib.ts";
import { cubicAt, distance } from "./geometry.lib.ts";
import type { Point } from "./geometry.lib.ts";
import { parsePath, serializePath } from "./pathdata.lib.ts";

const tolerance = { angleToleranceDeg: 1, lengthTolerancePct: 1 };

const options = { decimals: 2, tolerance };

const WAVE = "M10 40 C10 20 30 20 40 40 S70 60 70 40";

const TAB = "M10 10 h80 v30 a10 10 0 0 1 -10 10 H10 z";

function createRandom(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296;
  };
}

function model(d: string): Model {
  return fromPath(parsePath(d), tolerance);
}

function write(edited: Model): string {
  return serializePath(commit(edited, options).path);
}

const at = (subpath: number, anchor: number): Ref => ({ subpath, anchor });

describe("bezier.lib.test.ts: inferNodeType", () => {
  const anchor = { x: 0, y: 0 };

  it("missing handle is a corner", () => {
    assert.strictEqual(inferNodeType({ ...anchor, in: null, out: { x: 5, y: 0 } }, tolerance), "corner");

    assert.strictEqual(inferNodeType({ ...anchor, in: null, out: null }, tolerance), "corner");
  });

  it("opposite and equal is symmetric, opposite only is smooth, anything else is a corner", () => {
    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -5, y: 0 }, out: { x: 5, y: 0 } }, tolerance), "symmetric");

    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -5, y: 0 }, out: { x: 9, y: 0 } }, tolerance), "smooth");

    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -5, y: 0 }, out: { x: 5, y: 5 } }, tolerance), "corner");

    assert.strictEqual(inferNodeType({ ...anchor, in: { x: 5, y: 0 }, out: { x: 5, y: 0 } }, tolerance), "corner");
  });

  it("rounding of saved numbers does not flip the type", () => {
    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -20, y: 0 }, out: { x: 20.004, y: 0 } }, tolerance), "symmetric");

    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -20, y: 0.01 }, out: { x: 20, y: 0 } }, tolerance), "symmetric");
  });

  it("tolerance edges", () => {
    // 0.9% difference of lengths is symmetric, 1.5% is smooth
    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -100, y: 0 }, out: { x: 99.1, y: 0 } }, tolerance), "symmetric");

    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -100, y: 0 }, out: { x: 98.5, y: 0 } }, tolerance), "smooth");

    // 0.9 degree off the line is smooth, 1.5 degree is a corner
    const off = (degrees: number): Point => ({ x: 50 * Math.cos((degrees * Math.PI) / 180), y: 50 * Math.sin((degrees * Math.PI) / 180) });

    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -80, y: 0 }, out: off(0.9) }, tolerance), "smooth");

    assert.strictEqual(inferNodeType({ ...anchor, in: { x: -80, y: 0 }, out: off(1.5) }, tolerance), "corner");
  });

  it("handle of zero length is a corner", () => {
    assert.strictEqual(inferNodeType({ ...anchor, in: { x: 0, y: 0 }, out: { x: 5, y: 0 } }, tolerance), "corner");
  });
});

describe("bezier.lib.test.ts: model from path data", () => {
  it("anchors, handles and estimated types of a wave", () => {
    const wave = model(WAVE);

    assert.strictEqual(wave.subpaths.length, 1);

    assert.deepStrictEqual(
      wave.subpaths[0].anchors.map((anchor) => [anchor.x, anchor.y, anchor.in, anchor.out, anchor.type]),
      [
        [10, 40, null, { x: 10, y: 20 }, "corner"],
        [40, 40, { x: 30, y: 20 }, { x: 50, y: 60 }, "symmetric"],
        [70, 40, { x: 70, y: 60 }, null, "corner"],
      ],
    );
  });

  it("lines, an arc and Z", () => {
    const tab = model(TAB);

    const subpath = tab.subpaths[0];

    assert.strictEqual(subpath.closed, true);

    assert.deepStrictEqual(subpath.anchors.map((anchor) => [anchor.x, anchor.y, anchor.via.kind]), [
      [10, 10, "move"],
      [90, 10, "line"],
      [90, 40, "line"],
      [80, 50, "arc"],
      [10, 50, "line"],
    ]);

    assert.ok(subpath.anchors.every((anchor) => anchor.in === null && anchor.out === null && anchor.type === "corner"));
  });

  it("closing segment spelled out before Z: the last anchor is the first one", () => {
    const closed = model("M0 0 L10 0 L10 10 C10 20 0 20 0 0 Z");

    const subpath = closed.subpaths[0];

    assert.strictEqual(subpath.anchors.length, 3);

    assert.deepStrictEqual(subpath.anchors[0].in, { x: 0, y: 20 });

    assert.strictEqual(subpath.closing?.kind, "curve");
  });

  it("several subpaths", () => {
    const two = model("M0 0 L5 5 M10 10 l5 0 l0 5 z");

    assert.deepStrictEqual(two.subpaths.map((subpath) => [subpath.anchors.length, subpath.closed]), [
      [2, false],
      [3, true],
    ]);
  });

  it("quadratic curve is shown with the handles of the equal cubic", () => {
    const quad = model("M0 0 Q30 30 60 0");

    assert.deepStrictEqual(quad.subpaths[0].anchors[0].out, { x: 20, y: 20 });

    assert.deepStrictEqual(quad.subpaths[0].anchors[1].in, { x: 40, y: 20 });
  });
});

function randomPath(random: () => number): string {
  const n = (): string => String(Math.round((random() * 200 - 100) * 100) / 100);

  const flag = (): string => (random() < 0.5 ? "0" : "1");

  const letter = (lower: string): string => (random() < 0.5 ? lower : lower.toUpperCase());

  const parts: string[] = [`${letter("m")}${n()} ${n()}`];

  const count = 2 + Math.floor(random() * 9);

  let closed = false;

  for (let i = 0; i < count; i += 1) {
    const pick = random();

    if (closed && random() < 0.7) {
      parts.push(`${letter("m")}${n()} ${n()}`);

      closed = false;
    } else if (pick < 0.2) {
      parts.push(`${letter("l")}${n()} ${n()}`);

      closed = false;
    } else if (pick < 0.3) {
      parts.push(`${letter("h")}${n()}`);

      closed = false;
    } else if (pick < 0.4) {
      parts.push(`${letter("v")}${n()}`);

      closed = false;
    } else if (pick < 0.55) {
      parts.push(`${letter("c")}${n()} ${n()} ${n()} ${n()} ${n()} ${n()}`);

      closed = false;
    } else if (pick < 0.65) {
      parts.push(`${letter("s")}${n()} ${n()} ${n()} ${n()}`);

      closed = false;
    } else if (pick < 0.75) {
      parts.push(`${letter("q")}${n()} ${n()} ${n()} ${n()}`);

      closed = false;
    } else if (pick < 0.82) {
      parts.push(`${letter("t")}${n()} ${n()}`);

      closed = false;
    } else if (pick < 0.9) {
      parts.push(`${letter("a")}${Math.abs(Number(n())) + 1} ${Math.abs(Number(n())) + 1} ${n()} ${flag()} ${flag()} ${n()} ${n()}`);

      closed = false;
    } else {
      parts.push(letter("z"));

      closed = true;
    }
  }

  return parts.join(random() < 0.5 ? " " : "");
}

describe("bezier.lib.test.ts: writing back", () => {
  it("no edit, no change: fixtures", () => {
    const fixtures = [
      WAVE,
      TAB,
      "M0 0 L10 0 L10 10 C10 20 0 20 0 0 Z",
      "M0 0 L5 5 M10 10 l5 0 l0 5 z",
      "M0 0 Q30 30 60 0 T120 0",
      "M0 0 q5 10 10 0 t10 0 t10 0",
      "M0 0 C0 0 10 10 10 10",
      "M0 0 L10 0 L10 10 L0 0 Z",
      "M0 0 l10 0 l0 10 z l-5 -5 l3 0",
      "M535.6 85.7c-21.9-21.9-57.3-21.9-79.2 0L432 110.1l97.9 97.9l24.4-24.4c21.9-21.9 21.9-57.3 0-79.2zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L496 241.9L398.1 144zM160 128c-53 0-96 43-96 96v256c0 53 43 96 96 96h256c53 0 96-43 96-96v-96c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H160c-17.7 0-32-14.3-32-32V224c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32z",
    ];

    for (const d of fixtures) {
      const result = commit(model(d), options);

      assert.strictEqual(serializePath(result.path), d);

      assert.deepStrictEqual(result.changes, []);
    }
  });

  it("no edit, no change: 3000 random paths", () => {
    const random = createRandom(5);

    for (let i = 0; i < 3000; i += 1) {
      const d = randomPath(random);

      const result = commit(model(d), options);

      assert.strictEqual(serializePath(result.path), d, d);
    }
  });

  it("moving an anchor goes through pathdata: original commands are kept", () => {
    assert.strictEqual(write(moveAnchor(model(TAB), at(0, 1), { x: 95, y: 10 })), "M10 10 h85 l-5 30 a10 10 0 0 1 -10 10 H10 z");
  });

  it("moving an anchor takes its handles along", () => {
    assert.strictEqual(write(moveAnchor(model(WAVE), at(0, 1), { x: 42, y: 45 })), "M10 40 C10 20 32 25 42 45 S70 60 70 40");
  });

  it("node types survive a commit, also where the geometry alone would say something else", () => {
    // handles in one line with equal lengths: estimated symmetric, the user wants a corner
    const corner = setNodeType(model(WAVE), at(0, 1), "corner");

    const moved = moveAnchor(corner, at(0, 0), { x: 12, y: 40 });

    const result = commit(moved, options);

    assert.strictEqual(result.model.subpaths[0].anchors[1].type, "corner");

    // a model built from the text alone estimates again
    assert.strictEqual(model(serializePath(result.path)).subpaths[0].anchors[1].type, "symmetric");
  });
});

describe("bezier.lib.test.ts: moving a handle follows the node type", () => {
  it("symmetric: the other handle mirrors direction and length", () => {
    const moved = moveHandle(model(WAVE), at(0, 1), "out", { x: 55, y: 50 });

    assert.deepStrictEqual(moved.subpaths[0].anchors[1].in, { x: 25, y: 30 });

    // S still fits: its borrowed handle is the mirror by definition
    assert.strictEqual(write(moved), "M10 40 C10 20 25 30 40 40 S70 60 70 40".replace("S70 60 70 40", "C55 50 70 60 70 40").replace("C55 50 70 60 70 40", "S70 60 70 40"));
  });

  it("smooth: the other handle turns, keeps its own length", () => {
    const smooth = setNodeType(model("M0 0 C0 10 10 20 20 20 C40 20 50 10 50 0"), at(0, 1), "smooth");

    const anchor = smooth.subpaths[0].anchors[1];

    const lengthIn = distance(anchor, anchor.in as Point);

    const moved = moveHandle(smooth, at(0, 1), "out", { x: 20, y: 40 });

    const after = moved.subpaths[0].anchors[1];

    assert.deepStrictEqual(after.out, { x: 20, y: 40 });

    assert.ok(Math.abs(distance(after, after.in as Point) - lengthIn) < 1e-9);

    assert.ok(Math.abs((after.in as Point).x - 20) < 1e-9);

    assert.ok((after.in as Point).y < 20);
  });

  it("corner: the other handle does not move", () => {
    const corner = setNodeType(model(WAVE), at(0, 1), "corner");

    const moved = moveHandle(corner, at(0, 1), "out", { x: 55, y: 50 });

    assert.deepStrictEqual(moved.subpaths[0].anchors[1].in, { x: 30, y: 20 });

    assert.strictEqual(write(moved), "M10 40 C10 20 30 20 40 40 C55 50 70 60 70 40");
  });

  it("alone: moves one handle and turns the anchor into a corner", () => {
    const moved = moveHandle(model(WAVE), at(0, 1), "out", { x: 55, y: 50 }, { alone: true });

    const anchor = moved.subpaths[0].anchors[1];

    assert.deepStrictEqual(anchor.in, { x: 30, y: 20 });

    assert.strictEqual(anchor.type, "corner");
  });

  it("values are rounded to given decimals", () => {
    const moved = moveHandle(model(WAVE), at(0, 1), "out", { x: 53.33333, y: 47.77777 }, { decimals: 1 });

    const anchor = moved.subpaths[0].anchors[1];

    assert.deepStrictEqual(anchor.out, { x: 53.3, y: 47.8 });

    assert.deepStrictEqual(anchor.in, { x: 26.7, y: 32.2 });
  });

  it("the given model is not modified", () => {
    const wave = model(WAVE);

    const before = JSON.stringify(wave.subpaths);

    moveHandle(wave, at(0, 1), "out", { x: 55, y: 50 });

    moveAnchor(wave, at(0, 1), { x: 1, y: 1 });

    setNodeType(wave, at(0, 1), "corner");

    removeAnchor(wave, at(0, 1));

    assert.strictEqual(JSON.stringify(wave.subpaths), before);
  });
});

describe("bezier.lib.test.ts: switching the type is a geometry operation", () => {
  const BENT = "M0 0 C0 10 10 20 20 20 C40 30 50 10 50 0";

  it("symmetric: one line, equal lengths, reference handle stays", () => {
    const switched = setNodeType(model(BENT), at(0, 1), "symmetric", { reference: "in" });

    const anchor = switched.subpaths[0].anchors[1];

    assert.deepStrictEqual(anchor.in, { x: 10, y: 20 });

    assert.deepStrictEqual(anchor.out, { x: 30, y: 20 });

    assert.strictEqual(anchor.type, "symmetric");
  });

  it("smooth: one line, own lengths kept", () => {
    const before = model(BENT).subpaths[0].anchors[1];

    const switched = setNodeType(model(BENT), at(0, 1), "smooth", { reference: "in" });

    const anchor = switched.subpaths[0].anchors[1];

    assert.deepStrictEqual(anchor.in, before.in);

    assert.ok(Math.abs(distance(anchor, anchor.out as Point) - distance(before, before.out as Point)) < 1e-9);

    assert.ok(Math.abs((anchor.out as Point).y - 20) < 1e-9);
  });

  it("corner: nothing moves", () => {
    const before = model(WAVE).subpaths[0].anchors[1];

    const anchor = setNodeType(model(WAVE), at(0, 1), "corner").subpaths[0].anchors[1];

    assert.deepStrictEqual([anchor.in, anchor.out], [before.in, before.out]);

    assert.strictEqual(anchor.type, "corner");
  });

  it("missing handles are created along the neighbours", () => {
    const switched = setNodeType(model("M0 0 L30 0 L60 0"), at(0, 1), "symmetric");

    const anchor = switched.subpaths[0].anchors[1];

    assert.deepStrictEqual(anchor.in, { x: 20, y: 0 });

    assert.deepStrictEqual(anchor.out, { x: 40, y: 0 });

    assert.strictEqual(write(switched), "M0 0 C0 0 20 0 30 0 C40 0 60 0 60 0");
  });

  it("the anchor next to an arc stays a corner", () => {
    const switched = setNodeType(model(TAB), at(0, 2), "symmetric");

    assert.strictEqual(switched.subpaths[0].anchors[2].type, "corner");

    assert.strictEqual(write(switched), TAB);
  });

  it("1500 random anchors: after a switch estimation returns the chosen type, also after writing", () => {
    const random = createRandom(9);

    const types: NodeType[] = ["symmetric", "smooth", "corner"];

    let checked = 0;

    for (let i = 0; i < 1500; i += 1) {
      const n = (): number => Math.round((random() * 200 - 100) * 100) / 100;

      const d = `M${n()} ${n()} C${n()} ${n()} ${n()} ${n()} ${n()} ${n()} C${n()} ${n()} ${n()} ${n()} ${n()} ${n()}`;

      const type = types[i % 3];

      const decimals = i % 4;

      const switched = setNodeType(model(d), at(0, 1), type, { decimals });

      const anchor = switched.subpaths[0].anchors[1];

      if (distance(anchor, anchor.in as Point) < 5 || distance(anchor, anchor.out as Point) < 5) {
        // handles this short cannot hold a direction after rounding
        continue;
      }

      if (type !== "corner") {
        const loose = { angleToleranceDeg: 1 + (decimals < 2 ? 12 : 0), lengthTolerancePct: 1 + (decimals < 2 ? 25 : 0) };

        const estimated = inferNodeType(anchor, loose);

        // smooth handles which happen to be equally long are estimated as the stricter symmetric: accepted limit
        assert.ok(estimated === type || (type === "smooth" && estimated === "symmetric"), `${d}: wanted ${type}, estimated ${estimated}`);
      }

      const result = commit(switched, { decimals: 2, tolerance });

      assert.strictEqual(result.model.subpaths[0].anchors[1].type, type);

      checked += 1;
    }

    assert.ok(checked > 1000);
  });

  it("accepted limits are documented behaviour", () => {
    // corner chosen while handles lie on one line comes back as smooth / symmetric from the text alone
    const corner = setNodeType(model(WAVE), at(0, 1), "corner");

    assert.strictEqual(model(write(corner)).subpaths[0].anchors[1].type, "symmetric");

    // smooth chosen while lengths are equal comes back as symmetric
    const smooth = setNodeType(model(WAVE), at(0, 1), "smooth");

    assert.strictEqual(model(write(smooth)).subpaths[0].anchors[1].type, "symmetric");
  });
});

describe("bezier.lib.test.ts: handles and anchors", () => {
  it("removeHandle makes the side straight and the anchor a corner", () => {
    const removed = removeHandle(model(WAVE), at(0, 1), "in");

    assert.strictEqual(removed.subpaths[0].anchors[1].type, "corner");

    assert.strictEqual(write(removed), "M10 40 C10 20 40 40 40 40 C50 60 70 60 70 40");
  });

  it("removing both handles of a segment turns it into a line", () => {
    const straight = removeHandle(removeHandle(model("M0 0 C5 5 15 5 20 0"), at(0, 0), "out"), at(0, 1), "in");

    assert.strictEqual(write(straight), "M0 0 L20 0");
  });

  it("addHandle pulls a handle out of a corner, a line becomes a curve", () => {
    const added = addHandle(model("M0 0 L20 0 L40 0"), at(0, 1), "out", { x: 25, y: 10 });

    assert.strictEqual(added.subpaths[0].anchors[1].type, "corner");

    assert.strictEqual(write(added), "M0 0 L20 0 C25 10 40 0 40 0");
  });

  it("an open end has no outer side to bend", () => {
    const tried = addHandle(model("M0 0 L20 0"), at(0, 1), "out", { x: 25, y: 10 });

    assert.strictEqual(tried.subpaths[0].anchors[1].out, null);
  });

  it("toggleSharp: curved to sharp and back", () => {
    const sharp = toggleSharp(model(WAVE), at(0, 1));

    assert.deepStrictEqual([sharp.subpaths[0].anchors[1].in, sharp.subpaths[0].anchors[1].out], [null, null]);

    const curved = toggleSharp(sharp, at(0, 1));

    assert.strictEqual(curved.subpaths[0].anchors[1].type, "symmetric");

    assert.ok(curved.subpaths[0].anchors[1].in !== null && curved.subpaths[0].anchors[1].out !== null);
  });

  it("insertAnchorAt on a line", () => {
    const inserted = insertAnchorAt(model("M0 0 L10 0 L10 10"), { subpath: 0, segment: 0 }, 0.5, tolerance);

    assert.strictEqual(inserted.subpaths[0].anchors.length, 4);

    assert.strictEqual(write(inserted), "M0 0 L5 0 L10 0 L10 10");
  });

  it("insertAnchorAt on a curve keeps the shape", () => {
    const before = model(WAVE);

    const inserted = insertAnchorAt(before, { subpath: 0, segment: 0 }, 0.4, tolerance);

    const anchors = inserted.subpaths[0].anchors;

    assert.strictEqual(anchors.length, 4);

    assert.strictEqual(anchors[1].type, "smooth");

    const original: [Point, Point, Point, Point] = [{ x: 10, y: 40 }, { x: 10, y: 20 }, { x: 30, y: 20 }, { x: 40, y: 40 }];

    const left: [Point, Point, Point, Point] = [anchors[0], anchors[0].out as Point, anchors[1].in as Point, anchors[1]];

    const right: [Point, Point, Point, Point] = [anchors[1], anchors[1].out as Point, anchors[2].in as Point, anchors[2]];

    for (const s of [0.1, 0.5, 0.9]) {
      const a = cubicAt(left, s);

      const b = cubicAt(original, s * 0.4);

      assert.ok(distance(a, b) < 1e-9);

      const c = cubicAt(right, s);

      const e = cubicAt(original, 0.4 + s * 0.6);

      assert.ok(distance(c, e) < 1e-9);
    }

    // the next anchor was symmetric: its incoming handle got shorter, so it is smooth now
    assert.strictEqual(anchors[2].type, "smooth");
  });

  it("insertAnchorAt on the closing side of a closed path", () => {
    const inserted = insertAnchorAt(model("M0 0 L10 0 L10 10 Z"), { subpath: 0, segment: 2 }, 0.5, tolerance);

    assert.strictEqual(write(inserted), "M0 0 L10 0 L10 10 L5 5 Z");
  });

  it("an arc is left alone", () => {
    const tried = insertAnchorAt(model(TAB), { subpath: 0, segment: 2 }, 0.5, tolerance);

    assert.strictEqual(write(tried), TAB);
  });

  it("removeAnchor connects the neighbours", () => {
    assert.strictEqual(write(removeAnchor(model("M0 0 L10 0 L10 10 L0 10"), at(0, 1))), "M0 0 L10 10 L0 10");

    assert.strictEqual(write(removeAnchor(model("M0 0 L10 0 L10 10 L0 10"), at(0, 0))), "M10 0 L10 10 L0 10");

    assert.strictEqual(write(removeAnchor(model("M0 0 L10 0 L10 10 L0 10"), at(0, 3))), "M0 0 L10 0 L10 10");
  });

  it("removeAnchor of a curve keeps the outer handles", () => {
    assert.strictEqual(write(removeAnchor(model(WAVE), at(0, 1))), "M10 40 C10 20 70 60 70 40");
  });

  it("a closed path of three anchors opens when one is removed", () => {
    const removed = removeAnchor(model("M0 0 L10 0 L10 10 Z"), at(0, 2));

    assert.strictEqual(removed.subpaths[0].closed, false);

    assert.strictEqual(write(removed), "M0 0 L10 0");
  });

  it("removing the only anchor removes the subpath", () => {
    const removed = removeAnchor(removeAnchor(model("M0 0 L10 0 M20 20 L30 30"), at(0, 1)), at(0, 0));

    assert.strictEqual(removed.subpaths.length, 1);

    // the M which is first now keeps the space it had in front of it
    assert.strictEqual(write(removed), " M20 20 L30 30");
  });

  it("close and open a subpath", () => {
    assert.strictEqual(write(closeSubpath(model("M0 0 L10 0 L10 10"), 0)), "M0 0 L10 0 L10 10 Z");

    assert.strictEqual(write(openSubpath(model("M0 0 L10 0 L10 10 Z"), 0)), "M0 0 L10 0 L10 10");

    assert.strictEqual(closeSubpath(model("M0 0 L10 0"), 0).subpaths[0].closed, false);
  });
});

describe("bezier.lib.test.ts: hit test", () => {
  const wave = model(WAVE);

  // screen = local scaled by 4 and shifted
  const toScreen = (local: Point): Point => ({ x: local.x * 4 + 100, y: local.y * 4 + 50 });

  it("handle wins over anchor, anchor over segment", () => {
    assert.deepStrictEqual(hitTest(wave, toScreen({ x: 50, y: 60 }), toScreen, 6), { kind: "handle", subpath: 0, anchor: 1, side: "out" });

    assert.deepStrictEqual(hitTest(wave, toScreen({ x: 40, y: 40 }), toScreen, 6), { kind: "anchor", subpath: 0, anchor: 1 });
  });

  it("segment with the parameter of the nearest point", () => {
    const onCurve = cubicAt([{ x: 10, y: 40 }, { x: 10, y: 20 }, { x: 30, y: 20 }, { x: 40, y: 40 }], 0.5);

    const hit = hitTest(wave, toScreen(onCurve), toScreen, 6);

    assert.ok(hit !== null && hit.kind === "segment");

    assert.strictEqual(hit.segment, 0);

    assert.ok(Math.abs(hit.t - 0.5) < 0.01);
  });

  it("tolerance is in screen pixels", () => {
    const anchor = toScreen({ x: 40, y: 40 });

    assert.ok(hitTest(wave, { x: anchor.x + 5, y: anchor.y }, toScreen, 6) !== null);

    assert.strictEqual(hitTest(wave, { x: anchor.x + 300, y: anchor.y + 300 }, toScreen, 6), null);
  });

  it("not convertible points are skipped", () => {
    assert.strictEqual(hitTest(wave, { x: 0, y: 0 }, () => null, 6), null);
  });
});

describe("bezier.lib.test.ts: random sequences of edits", () => {
  it("2000 sequences: the model stays valid, can be written, and reads back to the same text", () => {
    const random = createRandom(77);

    const types: NodeType[] = ["symmetric", "smooth", "corner"];

    for (let i = 0; i < 2000; i += 1) {
      let current = model(randomPath(random));

      const steps = 1 + Math.floor(random() * 6);

      for (let step = 0; step < steps; step += 1) {
        if (current.subpaths.length === 0) {
          break;
        }

        const s = Math.floor(random() * current.subpaths.length);

        const a = Math.floor(random() * current.subpaths[s].anchors.length);

        const ref = at(s, a);

        const point = { x: random() * 200 - 100, y: random() * 200 - 100 };

        const side = random() < 0.5 ? "in" : "out";

        const pick = Math.floor(random() * 9);

        if (pick === 0) {
          current = moveAnchor(current, ref, point, { decimals: 2 });
        } else if (pick === 1) {
          current = moveHandle(current, ref, side, point, { decimals: 2, alone: random() < 0.3 });
        } else if (pick === 2) {
          current = setNodeType(current, ref, types[Math.floor(random() * 3)], { decimals: 2 });
        } else if (pick === 3) {
          current = removeHandle(current, ref, side);
        } else if (pick === 4) {
          current = addHandle(current, ref, side, point, { decimals: 2 });
        } else if (pick === 5) {
          current = toggleSharp(current, ref, { decimals: 2 });
        } else if (pick === 6) {
          current = insertAnchorAt(current, { subpath: s, segment: a }, 0.2 + random() * 0.6, tolerance, { decimals: 2 });
        } else if (pick === 7) {
          current = removeAnchor(current, ref);
        } else {
          current = random() < 0.5 ? closeSubpath(current, s) : openSubpath(current, s);
        }

        assert.ok(isValid(current), "model has to stay valid");

        // every step is written like in the editor: the next one starts from what is in the file
        const written = commit(current, options);

        assert.ok(isValid(written.model));

        const text = serializePath(written.path);

        assert.strictEqual(serializePath(parsePath(text)), text);

        // writing the same model again changes nothing
        const again = commit(written.model, options);

        assert.strictEqual(serializePath(again.path), text, text);

        current = written.model;
      }
    }
  });
});
