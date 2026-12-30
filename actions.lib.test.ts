/**
 * Unit tests of actions.lib.ts (pure core): registration, running, enabled state, what a one-way action
 * announces and asks, text of tooltips.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test actions.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { createActions, oneWayNote } from "./actions.lib.ts";
import type { Notice } from "./actions.lib.ts";

const flatten = { id: "flatten", label: "flatten", describe: "Turn curves into straight segments", oneWay: { loses: "the curves", done: "Curves flattened" } };

describe("actions.lib.test.ts", () => {
  it("register: twice is refused, unknown id is refused", () => {
    const actions = createActions();

    actions.register({ id: "fit", label: "fit", describe: "Fit", run: () => {} });

    assert.throws(() => actions.register({ id: "fit", label: "fit", describe: "Fit", run: () => {} }), /registered twice/);

    assert.throws(() => actions.get("nope"), /not registered/);

    assert.deepStrictEqual(
      actions.list().map((action) => action.id),
      ["fit"],
    );
  });

  it("a one-way action has to say what is lost and what was done", () => {
    const actions = createActions();

    assert.throws(() => actions.register({ ...flatten, oneWay: { loses: " ", done: "x" }, run: () => {} }), /has to say what is lost/);

    assert.throws(() => actions.register({ ...flatten, oneWay: { loses: "x", done: "" }, run: () => {} }), /has to say what is lost/);
  });

  it("run: only when enabled; false from the action means nothing was done", () => {
    const actions = createActions();

    let allowed = false;

    let calls = 0;

    actions.register({
      id: "undo",
      label: "undo",
      describe: "Undo",
      enabled: () => allowed,
      run: () => {
        calls += 1;
      },
    });

    actions.register({ id: "idle", label: "idle", describe: "Idle", run: () => false });

    assert.strictEqual(actions.isEnabled("undo"), false);

    assert.strictEqual(actions.run("undo"), false);

    allowed = true;

    assert.strictEqual(actions.run("undo"), true);

    assert.strictEqual(calls, 1);

    assert.strictEqual(actions.run("idle"), false);
  });

  it("a one-way action announces itself after it ran, an ordinary one does not", () => {
    const notices: Notice[] = [];

    const actions = createActions({ notify: (notice) => notices.push(notice) });

    let done = true;

    actions.register({ ...flatten, run: () => done });

    actions.register({ id: "fit", label: "fit", describe: "Fit", run: () => {} });

    actions.run("fit");

    assert.deepStrictEqual(notices, []);

    actions.run("flatten");

    assert.deepStrictEqual(notices, [{ action: "flatten", message: "Curves flattened", undo: true }]);

    // nothing done: nothing to announce
    done = false;

    actions.run("flatten");

    assert.strictEqual(notices.length, 1);
  });

  it("confirm is asked only for one-way actions and can cancel", () => {
    const asked: string[] = [];

    let answer = false;

    const actions = createActions({
      confirm: (action) => {
        asked.push(action.id);

        return answer;
      },
    });

    let calls = 0;

    actions.register({
      ...flatten,
      run: () => {
        calls += 1;
      },
    });

    actions.register({ id: "fit", label: "fit", describe: "Fit", run: () => {} });

    actions.run("fit");

    assert.strictEqual(actions.run("flatten"), false);

    assert.strictEqual(calls, 0);

    answer = true;

    assert.strictEqual(actions.run("flatten"), true);

    assert.deepStrictEqual(asked, ["flatten", "flatten"]);
  });

  it("tooltip: description, keys of the shortcut, and for one-way what is lost and the limit of undo", () => {
    const actions = createActions({ keysOf: (shortcut) => (shortcut === "redo" ? ["⇧⌘Z", "⌘Y"] : []) });

    actions.register({ id: "redo", label: "redo", describe: "Redo", shortcut: "redo", run: () => {} });

    actions.register({ id: "fit", label: "fit", describe: "Fit the drawing", shortcut: "unbound", run: () => {} });

    actions.register({ ...flatten, run: () => {} });

    assert.strictEqual(actions.tooltip("redo"), "Redo (⇧⌘Z or ⌘Y)");

    assert.strictEqual(actions.tooltip("fit"), "Fit the drawing");

    assert.strictEqual(actions.tooltip("flatten"), `Turn curves into straight segments\nLost: the curves\n${oneWayNote}`);
  });

  it("listeners hear about register, run and refresh", () => {
    const actions = createActions();

    let calls = 0;

    const stop = actions.subscribe(() => {
      calls += 1;
    });

    actions.register({ id: "fit", label: "fit", describe: "Fit", run: () => {} });

    actions.run("fit");

    actions.refresh();

    stop();

    actions.refresh();

    assert.strictEqual(calls, 3);
  });
});
