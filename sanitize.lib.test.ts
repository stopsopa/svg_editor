/**
 * Unit tests of the only pure part of sanitize.lib.ts: wording of what was removed.
 * The cleaning itself needs a real browser and is tested by sanitize.e2e.ts.
 * Importing the lib here also proves it touches no DOM at import time.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test sanitize.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { describeRemoved } from "./sanitize.lib.ts";

describe("sanitize.lib.test.ts: describeRemoved", () => {
  it("nothing removed, nothing said", () => {
    assert.deepStrictEqual(describeRemoved([]), []);
  });

  it("elements and attributes in plain words", () => {
    assert.deepStrictEqual(
      describeRemoved([
        { kind: "element", name: "script" },
        { kind: "attribute", name: "onclick", on: "path" },
        { kind: "attribute", name: "href" },
      ]),
      ["removed <script>", "removed attribute onclick on <path>", "removed attribute href"],
    );
  });

  it("the same thing several times is counted", () => {
    assert.deepStrictEqual(
      describeRemoved([
        { kind: "attribute", name: "onclick", on: "path" },
        { kind: "attribute", name: "onclick", on: "path" },
        { kind: "element", name: "script" },
      ]),
      ["removed attribute onclick on <path> (2×)", "removed <script>"],
    );
  });

  it("program specific attributes are summed up in one line", () => {
    assert.deepStrictEqual(
      describeRemoved([
        { kind: "attribute", name: "inkscape:label", on: "g" },
        { kind: "attribute", name: "sodipodi:nodetypes", on: "path" },
        { kind: "attribute", name: "xmlns:inkscape", on: "svg" },
        { kind: "attribute", name: "onload", on: "svg" },
      ]),
      ["removed attribute onload on <svg>", "removed 3 program specific attributes (Inkscape, Sketch, …)"],
    );

    assert.deepStrictEqual(describeRemoved([{ kind: "attribute", name: "sketch:type", on: "g" }]), ["removed 1 program specific attribute (Inkscape, Sketch, …)"]);
  });
});
