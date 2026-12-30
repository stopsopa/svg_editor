/**
 * Unit tests of selection.lib.ts (pure core): which element of a level a click means, leaving entered
 * groups, toggling, boxes of the marquee, new order of siblings, what ungrouping does with attributes.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test selection.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { boxFrom, boxOf, boxesTouch, isObjectTag, moveBackward, moveForward, pickAtLevel, pushDown, scopeFor, toggle, ungroupBlocker } from "./selection.lib.ts";

describe("selection.lib.test.ts: levels", () => {
  // root > group > inner > path
  const chain = ["root", "group", "inner", "path"];

  it("a click means the child of the current level on the way to the thing hit", () => {
    assert.strictEqual(pickAtLevel(chain, "root"), "group");

    assert.strictEqual(pickAtLevel(chain, "group"), "inner");

    assert.strictEqual(pickAtLevel(chain, "inner"), "path");
  });

  it("nothing is picked when the hit is the level itself or outside of it", () => {
    assert.strictEqual(pickAtLevel(chain, "path"), null);

    assert.strictEqual(pickAtLevel(chain, "other"), null);

    assert.strictEqual(pickAtLevel([], "root"), null);
  });

  it("a click inside of the entered group stays in it", () => {
    assert.strictEqual(scopeFor(chain, ["root", "group", "inner"]), "inner");

    assert.strictEqual(scopeFor(chain, ["root", "group"]), "group");
  });

  it("a click outside of the entered group leaves it, level by level", () => {
    // sibling of "inner" inside "group"
    assert.strictEqual(scopeFor(["root", "group", "rect"], ["root", "group", "inner"]), "group");

    // something at the root
    assert.strictEqual(scopeFor(["root", "circle"], ["root", "group", "inner"]), "root");
  });

  it("toggle adds and removes", () => {
    assert.deepStrictEqual(toggle(["a"], "b"), ["a", "b"]);

    assert.deepStrictEqual(toggle(["a", "b"], "a"), ["b"]);

    assert.deepStrictEqual(toggle([], "a"), ["a"]);
  });

  it("what is an object of the drawing", () => {
    for (const tag of ["path", "g", "rect", "text", "image", "use", "foreignObject", "madeup"]) {
      assert.strictEqual(isObjectTag(tag), true, tag);
    }

    for (const tag of ["defs", "style", "title", "linearGradient", "clipPath", "filter", "script"]) {
      assert.strictEqual(isObjectTag(tag), false, tag);
    }
  });
});

describe("selection.lib.test.ts: boxes", () => {
  it("box from two points in any order", () => {
    assert.deepStrictEqual(boxFrom({ x: 10, y: 2 }, { x: 4, y: 8 }), { left: 4, top: 2, right: 10, bottom: 8 });
  });

  it("box around the corners of a rotated outline", () => {
    assert.deepStrictEqual(
      boxOf([
        { x: 5, y: 0 },
        { x: 10, y: 5 },
        { x: 5, y: 10 },
        { x: 0, y: 5 },
      ]),
      { left: 0, top: 0, right: 10, bottom: 10 },
    );

    assert.strictEqual(boxOf([]), null);
  });

  it("touching: overlap, containment, shared edge; not apart", () => {
    const box = { left: 0, top: 0, right: 10, bottom: 10 };

    assert.strictEqual(boxesTouch(box, { left: 5, top: 5, right: 15, bottom: 15 }), true);

    assert.strictEqual(boxesTouch(box, { left: 2, top: 2, right: 3, bottom: 3 }), true);

    assert.strictEqual(boxesTouch({ left: 2, top: 2, right: 3, bottom: 3 }, box), true);

    assert.strictEqual(boxesTouch(box, { left: 10, top: 0, right: 20, bottom: 10 }), true);

    assert.strictEqual(boxesTouch(box, { left: 11, top: 0, right: 20, bottom: 10 }), false);

    assert.strictEqual(boxesTouch(box, { left: 0, top: 12, right: 10, bottom: 20 }), false);
  });
});

describe("selection.lib.test.ts: drawing order", () => {
  const order = ["a", "b", "c", "d"];

  it("forward: one step towards the top", () => {
    assert.deepStrictEqual(moveForward(order, ["b"]), ["a", "c", "b", "d"]);

    assert.deepStrictEqual(moveForward(order, ["a"]), ["b", "a", "c", "d"]);
  });

  it("the topmost stays", () => {
    assert.deepStrictEqual(moveForward(order, ["d"]), order);

    assert.deepStrictEqual(moveBackward(order, ["a"]), order);
  });

  it("several selected move together and keep their order", () => {
    assert.deepStrictEqual(moveForward(order, ["a", "b"]), ["c", "a", "b", "d"]);

    assert.deepStrictEqual(moveForward(order, ["a", "c"]), ["b", "a", "d", "c"]);

    // the upper one is at the top already: the lower one does not jump over it
    assert.deepStrictEqual(moveForward(order, ["c", "d"]), order);

    assert.deepStrictEqual(moveForward(order, ["b", "d"]), ["a", "c", "b", "d"]);
  });

  it("backward mirrors forward", () => {
    assert.deepStrictEqual(moveBackward(order, ["c"]), ["a", "c", "b", "d"]);

    assert.deepStrictEqual(moveBackward(order, ["c", "d"]), ["a", "c", "d", "b"]);

    assert.deepStrictEqual(moveBackward(order, ["a", "b"]), order);
  });

  it("the given order is not changed", () => {
    moveForward(order, ["a"]);

    assert.deepStrictEqual(order, ["a", "b", "c", "d"]);
  });
});

describe("selection.lib.test.ts: ungroup", () => {
  it("transform of the group goes in front of the child's own", () => {
    assert.deepStrictEqual(pushDown({ transform: "translate(5,5)" }, { transform: "rotate(10)" }), { transform: "translate(5,5) rotate(10)" });

    assert.deepStrictEqual(pushDown({ transform: "translate(5,5)" }, {}), { transform: "translate(5,5)" });

    assert.deepStrictEqual(pushDown({ transform: " " }, { transform: "rotate(10)" }), {});
  });

  it("an inherited attribute is copied, an overridden one stays", () => {
    assert.deepStrictEqual(pushDown({ fill: "red", stroke: "black" }, { fill: "blue" }), { stroke: "black" });
  });

  it("id and class of the group are not passed on", () => {
    assert.deepStrictEqual(pushDown({ id: "g1", class: "icon", fill: "red" }, {}), { fill: "red" });
  });

  it("style of the group goes first, so the child's declarations still win", () => {
    assert.deepStrictEqual(pushDown({ style: "fill: red" }, { style: "fill: blue" }), { style: "fill: red; fill: blue" });

    assert.deepStrictEqual(pushDown({ style: "fill: red;" }, {}), { style: "fill: red;" });
  });

  it("effects of the whole group block ungrouping, with the reason", () => {
    assert.strictEqual(ungroupBlocker({ fill: "red", transform: "scale(2)" }), "");

    assert.match(ungroupBlocker({ opacity: "0.5" }), /the group has opacity/);

    assert.match(ungroupBlocker({ filter: "url(#f)", mask: "url(#m)" }), /the group has filter, mask/);

    assert.match(ungroupBlocker({ style: "fill: red; opacity: .5" }), /the group has opacity/);

    // fill-opacity is inherited normally, it is not the opacity of the group
    assert.strictEqual(ungroupBlocker({ "fill-opacity": "0.5", style: "stroke-opacity: 1" }), "");
  });
});
