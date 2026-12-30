/**
 * Unit tests of pen.lib.ts (pure core): sequences of events give the expected path, every rule of the
 * state machine (click / drag / alt / close / Enter / Esc / Backspace), the failure modes N1, N2, N5,
 * and random sequences of events never give a broken state.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test pen.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { penKeeps, penPath, penReduce, penStart } from "./pen.lib.ts";
import type { PenEvent, PenState } from "./pen.lib.ts";

const run = (events: PenEvent[], from: PenState = penStart): PenState => events.reduce(penReduce, from);

const press = (x: number, y: number, on: { first?: boolean; last?: boolean } = {}): PenEvent => ({ type: "press", point: { x, y }, onFirst: on.first === true, onLast: on.last === true });

const drag = (x: number, y: number, options: { moved?: boolean; alt?: boolean } = {}): PenEvent => ({ type: "drag", point: { x, y }, moved: options.moved !== false, alt: options.alt === true });

const release: PenEvent = { type: "release" };

const click = (x: number, y: number, on: { first?: boolean; last?: boolean } = {}): PenEvent[] => [press(x, y, on), release];

describe("pen.lib.test.ts: drawing", () => {
  it("three clicks and a click on the first anchor: a closed triangle of lines", () => {
    const state = run([...click(10, 10), ...click(50, 10), ...click(30, 40), ...click(10, 10, { first: true })]);

    assert.strictEqual(state.status, "finished");

    assert.strictEqual(state.closed, true);

    assert.strictEqual(penPath(state, 0), "M10 10 L50 10 L30 40 Z");
  });

  it("two drags: an S curve with symmetric handles", () => {
    const state = run([press(10, 50), drag(30, 20), release, press(90, 50), drag(110, 80), release, { type: "enter" }]);

    assert.strictEqual(state.status, "finished");

    assert.deepStrictEqual(state.anchors[0], { x: 10, y: 50, in: { x: -10, y: 80 }, out: { x: 30, y: 20 } });

    // the incoming handle of the second anchor is the mirror of where the drag ended
    assert.strictEqual(penPath(state, 0), "M10 50 C30 20 70 20 90 50");
  });

  it("a click after a drag: curve on one side only", () => {
    const state = run([press(0, 0), drag(10, 0), release, ...click(30, 30)]);

    assert.strictEqual(penPath(state, 0), "M0 0 C10 0 30 30 30 30");
  });

  it("alt while dragging: only the outgoing handle follows, the incoming one stays", () => {
    const state = run([...click(0, 0), press(40, 0), drag(40, 20), drag(60, 0, { alt: true }), release]);

    assert.deepStrictEqual(state.anchors[1], { x: 40, y: 0, in: { x: 40, y: -20 }, out: { x: 60, y: 0 } });
  });

  it("numbers are written with the given precision", () => {
    const state = run([...click(1.23456, 2.5), ...click(10.004, 3)]);

    assert.strictEqual(penPath(state, 2), "M1.23 2.5 L10 3");

    assert.strictEqual(penPath(state, 0), "M1 3 L10 3");
  });

  it("nothing drawn: no path", () => {
    assert.strictEqual(penPath(penStart, 2), "");

    assert.strictEqual(penKeeps(penStart), false);
  });
});

describe("pen.lib.test.ts: finishing", () => {
  it("Enter keeps an open path", () => {
    const state = run([...click(0, 0), ...click(10, 0), { type: "enter" }]);

    assert.strictEqual(state.status, "finished");

    assert.strictEqual(state.closed, false);
  });

  it("Enter with a single anchor has nothing to keep", () => {
    assert.strictEqual(run([...click(0, 0), { type: "enter" }]).status, "cancelled");
  });

  it("Esc throws the path away", () => {
    assert.strictEqual(run([...click(0, 0), ...click(10, 0), ...click(10, 10), { type: "escape" }]).status, "cancelled");
  });

  it("Backspace removes the last anchor and drawing goes on", () => {
    const state = run([...click(0, 0), ...click(10, 0), ...click(10, 10), { type: "backspace" }, ...click(20, 20)]);

    assert.strictEqual(state.status, "drawing");

    assert.strictEqual(penPath(state, 0), "M0 0 L10 0 L20 20");

    // down to nothing, and on from there
    const empty = run([...click(0, 0), { type: "backspace" }, { type: "backspace" }]);

    assert.deepStrictEqual(empty.anchors, []);

    assert.strictEqual(empty.status, "drawing");
  });

  it("Backspace while the button is down drops the anchor being placed", () => {
    const state = run([...click(0, 0), press(10, 0), drag(10, 10), { type: "backspace" }, release]);

    assert.strictEqual(state.anchors.length, 1);

    assert.strictEqual(state.pressed, null);
  });

  it("after the end nothing changes the state", () => {
    const finished = run([...click(0, 0), ...click(10, 0), { type: "enter" }]);

    assert.strictEqual(run([...click(50, 50), { type: "escape" }, { type: "backspace" }], finished), finished);
  });

  it("the first anchor closes only when there is something to close", () => {
    // the second press lands on the first anchor, which is also the last one
    const state = run([...click(0, 0), ...click(0, 0, { first: true, last: true })]);

    assert.strictEqual(state.anchors.length, 1);

    assert.strictEqual(state.status, "drawing");

    const two = run([...click(0, 0), ...click(10, 0), ...click(0, 0, { first: true })]);

    assert.strictEqual(two.closed, true);

    assert.strictEqual(penPath(two, 0), "M0 0 L10 0 Z");
  });

  it("the cursor is remembered for the rubber band", () => {
    const state = run([...click(0, 0), { type: "move", point: { x: 7, y: 9 } }]);

    assert.deepStrictEqual(state.cursor, { x: 7, y: 9 });
  });
});

describe("pen.lib.test.ts: failure modes", () => {
  it("N1: a tremor during a click does not make a curved anchor", () => {
    const state = run([press(10, 10), drag(10.4, 10.3, { moved: false }), release, ...click(50, 10)]);

    assert.deepStrictEqual(state.anchors[0], { x: 10, y: 10, in: null, out: null });

    assert.strictEqual(penPath(state, 0), "M10 10 L50 10");
  });

  it("N2: closing with a drag shapes the closing curve and keeps the first handle", () => {
    const state = run([press(0, 0), drag(10, -10), release, ...click(40, 0), ...click(20, 30), press(0, 0, { first: true }), drag(8, -6), release]);

    assert.strictEqual(state.closed, true);

    // the handle drawn at the very beginning is untouched
    assert.deepStrictEqual(state.anchors[0].out, { x: 10, y: -10 });

    // the incoming one is the mirror of the closing drag
    assert.deepStrictEqual(state.anchors[0].in, { x: -8, y: 6 });

    assert.strictEqual(penPath(state, 0), "M0 0 C10 -10 40 0 40 0 L20 30 C20 30 -8 6 0 0 Z");
  });

  it("N2: closing with a plain click keeps both handles of the first anchor", () => {
    const state = run([press(0, 0), drag(10, -10), release, ...click(40, 0), ...click(0, 0, { first: true })]);

    assert.deepStrictEqual(state.anchors[0], { x: 0, y: 0, in: { x: -10, y: 10 }, out: { x: 10, y: -10 } });

    assert.strictEqual(penPath(state, 0), "M0 0 C10 -10 40 0 40 0 C40 0 -10 10 0 0 Z");
  });

  it("N5: a press on the last anchor again adds nothing", () => {
    const state = run([...click(0, 0), ...click(10, 0), ...click(10, 0, { last: true }), ...click(10, 0, { last: true })]);

    assert.strictEqual(state.anchors.length, 2);

    assert.strictEqual(penPath(state, 0), "M0 0 L10 0");
  });

  it("a second button press while one is down is ignored", () => {
    const state = run([press(0, 0), press(5, 5), release]);

    assert.strictEqual(state.anchors.length, 1);
  });

  it("random sequences of events always leave a sound state", () => {
    let seed = 12345;

    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;

      return seed / 2147483648;
    };

    const pick = (): PenEvent => {
      const roll = random();

      const point = { x: Math.round(random() * 100), y: Math.round(random() * 100) };

      if (roll < 0.3) {
        return { type: "press", point, onFirst: random() < 0.2, onLast: random() < 0.2 };
      }

      if (roll < 0.55) {
        return { type: "drag", point, moved: random() < 0.8, alt: random() < 0.3 };
      }

      if (roll < 0.8) {
        return { type: "release" };
      }

      if (roll < 0.88) {
        return { type: "move", point };
      }

      if (roll < 0.93) {
        return { type: "backspace" };
      }

      return roll < 0.97 ? { type: "enter" } : { type: "escape" };
    };

    for (let round = 0; round < 300; round += 1) {
      let state = penStart;

      for (let step = 0; step < 40; step += 1) {
        state = penReduce(state, pick());

        assert.ok(state.pressed === null || state.pressed.index < state.anchors.length, "pressed anchor exists");

        assert.ok(!state.closed || state.status === "finished", "only a finished path is closed");

        assert.ok(state.status !== "finished" || penKeeps(state), "a finished path has a segment");

        const d = penPath(state, 2);

        assert.ok(!/NaN|undefined|Infinity/.test(d), `path is made of numbers: ${d}`);

        assert.ok(d === "" || d.startsWith("M"), "path starts with M");
      }
    }
  });
});
