// Unit tests of history.lib.ts. Run only this file: node --test history.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { createHistory } from "./history.lib.ts";
import { randomFrom } from "./testing.helpers.ts";

const OPTIONS = { limit: 3, pauseMs: 600 };

describe("history", () => {
  it("undo, redo, new action drops what could be redone", () => {
    const h = createHistory("a", OPTIONS);
    assert.strictEqual(h.undo(), null);
    h.push("b", "action", 0);
    h.push("c", "action", 0);
    assert.strictEqual(h.undo(), "b");
    assert.strictEqual(h.redo(), "c");
    assert.strictEqual(h.redo(), null);
    h.undo();
    h.push("d", "action", 0);
    assert.strictEqual(h.canRedo(), false);
    assert.strictEqual(h.undo(), "b");
  });

  it("burst of typing is one step, closed by a pause, an action or by hand", () => {
    const h = createHistory("", { ...OPTIONS, limit: 100 });
    h.push("a", "typing", 0);
    h.push("ab", "typing", 500);
    h.push("abc", "typing", 1000);
    assert.strictEqual(h.size(), 1);
    h.push("abcd", "typing", 1700);
    assert.strictEqual(h.size(), 2);
    h.push("moved", "action", 1750);
    h.push("moved!", "typing", 1800);
    assert.strictEqual(h.size(), 4);
    h.close();
    h.push("moved!!", "typing", 1810);
    assert.strictEqual(h.size(), 5);
    assert.strictEqual(h.undo(), "moved!");
    // typing right after undo must not overwrite the restored step
    h.push("x", "typing", 1820);
    assert.strictEqual(h.undo(), "moved!");
  });

  it("the same state is not a step, limit drops the oldest", () => {
    const h = createHistory("0", OPTIONS);
    h.push("0", "action", 0);
    assert.strictEqual(h.canUndo(), false);
    for (const s of "123456") {
      h.push(s, "action", 0);
    }
    assert.deepStrictEqual([h.undo(), h.undo(), h.undo(), h.undo()], ["5", "4", "3", null]);
  });

  it("behaves like a simple list for random operations", () => {
    const random = randomFrom(80);
    const h = createHistory(0, { limit: 1000, pauseMs: 600 });
    const list = [0];
    let at = 0;
    for (let i = 1; i < 5000; i += 1) {
      const action = random.pick(["push", "undo", "redo"]);
      if (action === "push") {
        h.push(i, "action", i);
        list.splice(at + 1);
        list.push(i);
        at += 1;
        if (list.length > 1001) {
          list.shift();
          at -= 1;
        }
      } else if (action === "undo") {
        assert.strictEqual(h.undo(), at > 0 ? list[--at] : null);
      } else {
        assert.strictEqual(h.redo(), at < list.length - 1 ? list[++at] : null);
      }
      assert.strictEqual(h.current(), list[at]);
    }
  });
});
