// Unit tests of pen.lib.ts. Run only this file: node --test pen.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { toAbsoluteSegments } from "./bezier.lib.ts";
import { writePath } from "./pathdata.lib.ts";
import { penReduce, penStart, type PenEvent, type PenState } from "./pen.lib.ts";
import { randomFrom } from "./testing.helpers.ts";

const play = (...events: PenEvent[]): PenState => events.reduce(penReduce, penStart());

const press = (x: number, y: number, onFirst = false): PenEvent => ({ type: "press", at: { x, y }, onFirst });

const release: PenEvent = { type: "release" };

const drag = (x: number, y: number, alone = false): PenEvent => ({ type: "drag", at: { x, y }, alone });

const d = ({ done }: PenState): string | null => (done ? writePath(toAbsoluteSegments(done), 2).d : null);

describe("pen", () => {
  it("triangle: three clicks and closing", () => {
    const state = play(press(0, 0), release, press(9, 0), release, press(9, 9), release, press(0, 0, true), release);
    assert.strictEqual(d(state), "M0 0L9 0L9 9Z");
  });

  it("curves by dragging, open path finished with enter", () => {
    const state = play(press(0, 0), drag(0, 5), release, press(10, 0), drag(10, -5), release, { type: "enter" });
    // the last handle leads nowhere
    assert.strictEqual(d(state), "M0 0C0 5 10 5 10 0");
  });

  it("alt breaks the pair", () => {
    const state = play(
      press(0, 0),
      release,
      press(9, 0),
      drag(9, 5),
      drag(20, 0, true),
      release,
      press(30, 0),
      release,
      {
        type: "enter",
      },
    );
    assert.strictEqual(d(state), "M0 0C0 0 9 -5 9 0C20 0 30 0 30 0");
  });

  it("closing with a drag bends only the last segment", () => {
    const before = play(press(0, 0), drag(3, 3), release, press(9, 0), release, press(5, 9), release);
    const { out } = before.anchors[0];
    const state = [press(0, 0, true), drag(-2, 4), release].reduce(penReduce, before);
    assert.deepStrictEqual(state.done?.[0].anchors[0].out, out);
    assert.deepStrictEqual(state.done?.[0].anchors[0].in, { x: 2, y: -4 });
  });

  it("backspace, escape, double click, too short", () => {
    assert.strictEqual(
      d(
        play(
          press(0, 0),
          release,
          press(5, 5),
          release,
          press(9, 9),
          release,
          { type: "backspace" },
          { type: "enter" },
        ),
      ),
      "M0 0L5 5",
    );
    assert.strictEqual(play(press(0, 0), release, press(1, 1), { type: "escape" }).done, null);
    assert.strictEqual(play(press(0, 0), release, { type: "enter" }).done, null);
    assert.strictEqual(play(press(0, 0), release, press(0, 0), release).anchors.length, 1);
  });

  it("any sequence of events ends in a valid state", () => {
    const random = randomFrom(100);
    for (let n = 0; n < 2000; n += 1) {
      let state = penStart();
      for (let k = 0; k < 20; k += 1) {
        const event = random.pick<PenEvent>([
          { type: "press", at: random.point(9), onFirst: random.next() < 0.1 },
          { type: "drag", at: random.point(9), alone: random.next() < 0.3 },
          release,
          release,
          { type: "backspace" },
          { type: "enter" },
          { type: "escape" },
        ]);
        if (state.done !== undefined) {
          state = penStart();
        }
        state = penReduce(state, event);
        for (const a of [...state.anchors, ...(state.done?.[0].anchors || [])]) {
          assert.ok(a.type === "corner" || (a.in && a.out));
        }
        if (state.done) {
          assert.ok(state.done[0].anchors.length > 1);
        }
      }
    }
  });
});
