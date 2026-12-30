/**
 * Unit tests of history.lib.ts: steps, undo / redo, dropping of the redo branch, merging of typing bursts,
 * size limit.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test history.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { createHistory } from "./history.lib.ts";

const options = { limit: 200, typingPauseMs: 600 };

describe("history.lib.test.ts", () => {
  it("empty history", () => {
    const history = createHistory(options);

    assert.strictEqual(history.current(), null);

    assert.strictEqual(history.undo(), null);

    assert.strictEqual(history.redo(), null);

    assert.strictEqual(history.canUndo(), false);

    assert.strictEqual(history.canRedo(), false);
  });

  it("undo and redo walk the steps", () => {
    const history = createHistory(options);

    history.reset("a");

    history.record("b");

    history.record("c");

    assert.strictEqual(history.undo(), "b");

    assert.strictEqual(history.undo(), "a");

    assert.strictEqual(history.undo(), null);

    assert.strictEqual(history.current(), "a");

    assert.strictEqual(history.redo(), "b");

    assert.strictEqual(history.redo(), "c");

    assert.strictEqual(history.redo(), null);

    assert.deepStrictEqual([history.canUndo(), history.canRedo()], [true, false]);
  });

  it("recording the current text again is not a step", () => {
    const history = createHistory(options);

    history.reset("a");

    assert.strictEqual(history.record("a"), false);

    assert.strictEqual(history.record("b"), true);

    assert.strictEqual(history.record("b"), false);

    assert.strictEqual(history.size(), 2);
  });

  it("a new edit after undo drops what could be redone", () => {
    const history = createHistory(options);

    history.reset("a");

    history.record("b");

    history.record("c");

    history.undo();

    history.record("x");

    assert.strictEqual(history.redo(), null);

    assert.strictEqual(history.undo(), "b");

    assert.strictEqual(history.redo(), "x");

    assert.strictEqual(history.size(), 3);
  });

  it("a burst of typing is one step", () => {
    const history = createHistory(options);

    history.reset("a");

    history.record("ab", { group: "typing", time: 1000 });

    history.record("abc", { group: "typing", time: 1300 });

    history.record("abcd", { group: "typing", time: 1800 });

    assert.strictEqual(history.size(), 2);

    assert.strictEqual(history.undo(), "a");

    assert.strictEqual(history.redo(), "abcd");
  });

  it("a pause closes the burst, another kind of edit closes it too", () => {
    const history = createHistory(options);

    history.reset("a");

    history.record("ab", { group: "typing", time: 1000 });

    history.record("abc", { group: "typing", time: 1601 });

    assert.strictEqual(history.size(), 3);

    history.record("moved");

    history.record("moved!", { group: "typing", time: 1700 });

    assert.strictEqual(history.size(), 5);

    assert.strictEqual(history.undo(), "moved");
  });

  it("typing right after undo starts a step of its own", () => {
    const history = createHistory(options);

    history.reset("a");

    history.record("ab", { group: "typing", time: 1000 });

    history.record("abc", { group: "typing", time: 1100 });

    history.undo();

    history.record("a!", { group: "typing", time: 1200 });

    history.record("a!?", { group: "typing", time: 1300 });

    assert.strictEqual(history.undo(), "a");

    assert.strictEqual(history.redo(), "a!?");
  });

  it("the first state is never overwritten by typing", () => {
    const history = createHistory(options);

    history.reset("a");

    history.record("b", { group: "typing", time: 10 });

    history.record("c", { group: "typing", time: 20 });

    assert.strictEqual(history.undo(), "a");
  });

  it("the limit drops the oldest steps", () => {
    const history = createHistory({ limit: 3, typingPauseMs: 600 });

    history.reset("0");

    for (const text of ["1", "2", "3", "4"]) {
      history.record(text);
    }

    assert.strictEqual(history.size(), 3);

    assert.strictEqual(history.undo(), "3");

    assert.strictEqual(history.undo(), "2");

    assert.strictEqual(history.undo(), null);
  });

  it("reset forgets everything", () => {
    const history = createHistory(options);

    history.reset("a");

    history.record("b");

    history.reset("x");

    assert.strictEqual(history.undo(), null);

    assert.strictEqual(history.current(), "x");
  });
});
