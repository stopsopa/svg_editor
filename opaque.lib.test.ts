/**
 * Unit tests of opaque.lib.ts (pure core): the class of every kind of element, how a new tool moves its
 * elements to "known", and what each class allows.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test opaque.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { allows, baseTools, classify, kindOf, opaqueNote } from "./opaque.lib.ts";

describe("opaque.lib.test.ts", () => {
  it("elements with a tool are known", () => {
    for (const tag of ["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]) {
      assert.strictEqual(classify(tag), "known", tag);
    }
  });

  it("everything else which is drawn is opaque, also what nobody thought of", () => {
    for (const tag of ["image", "use", "text", "switch", "a", "foreignObject", "madeup", "video"]) {
      assert.strictEqual(classify(tag), "opaque", tag);
    }
  });

  it("what is not drawn where it stands is a definition", () => {
    for (const tag of ["defs", "style", "title", "desc", "metadata", "linearGradient", "radialGradient", "pattern", "clipPath", "mask", "marker", "symbol", "filter", "stop", "animate", "animateTransform", "set"]) {
      assert.strictEqual(classify(tag), "definition", tag);
    }
  });

  it("a tool built later moves its elements to known by registering them", () => {
    assert.strictEqual(classify("text"), "opaque");

    assert.strictEqual(classify("text", [...baseTools, "text"]), "known");

    // registering a tool for something does not make a definition drawable
    assert.strictEqual(classify("linearGradient", [...baseTools, "linearGradient"]), "definition");
  });

  it("kinds for the chips of the Layers panel", () => {
    assert.strictEqual(kindOf("rect"), "shapes");

    assert.strictEqual(kindOf("path"), "shapes");

    assert.strictEqual(kindOf("g"), "groups");

    assert.strictEqual(kindOf("image"), "opaque");

    assert.strictEqual(kindOf("use"), "opaque");

    assert.strictEqual(kindOf("text"), "text");

    assert.strictEqual(kindOf("text", [...baseTools, "text"]), "text");

    assert.strictEqual(kindOf("filter"), "definitions");
  });

  it("opaque: only what is done from the outside", () => {
    for (const action of ["select", "transform", "remove", "reorder", "group", "duplicate"] as const) {
      assert.strictEqual(allows("opaque", action), true, action);
    }

    for (const action of ["paint", "geometry", "nodes", "text"] as const) {
      assert.strictEqual(allows("opaque", action), false, action);
    }
  });

  it("known: everything; definition: select and remove", () => {
    assert.strictEqual(allows("known", "paint"), true);

    assert.strictEqual(allows("known", "nodes"), true);

    assert.strictEqual(allows("definition", "select"), true);

    assert.strictEqual(allows("definition", "remove"), true);

    assert.strictEqual(allows("definition", "transform"), false);

    assert.strictEqual(allows("definition", "paint"), false);
  });

  it("the note names the element", () => {
    assert.match(opaqueNote("image"), /No editing tools for <image>/);
  });
});
