/**
 * Unit tests of styleprop.lib.ts (pure core): text of an inline style, specificity of selectors, the write
 * policy, labels of sources. Resolving and writing on real elements needs a browser: styleprop.e2e.ts.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test styleprop.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { isInherited, readStyle, removeStyle, sourceLabel, specificity, stronger, targetFor, writeStyle } from "./styleprop.lib.ts";

describe("styleprop.lib.test.ts: inline style", () => {
  it("read one property as written", () => {
    assert.strictEqual(readStyle("fill: red; stroke:#00F", "fill"), "red");

    assert.strictEqual(readStyle("fill: red; stroke:#00F", "stroke"), "#00F");

    assert.strictEqual(readStyle("FILL : Red ;", "fill"), "Red");

    assert.strictEqual(readStyle("fill: red", "stroke"), null);

    assert.strictEqual(readStyle("", "fill"), null);
  });

  it("the last of repeated declarations counts; !important is not part of the value", () => {
    assert.strictEqual(readStyle("fill: red; fill: blue", "fill"), "blue");

    assert.strictEqual(readStyle("fill: red !important", "fill"), "red");
  });

  it("a value with a colon or a url is kept whole", () => {
    assert.strictEqual(readStyle("fill: url(#a); filter: url(data:x)", "filter"), "url(data:x)");
  });

  it("write: changed in place, added at the end, the rest untouched", () => {
    assert.strictEqual(writeStyle("fill: red; stroke: blue", "fill", "#188038"), "fill: #188038; stroke: blue");

    assert.strictEqual(writeStyle("stroke: blue", "fill", "green"), "stroke: blue; fill: green");

    assert.strictEqual(writeStyle("", "fill", "green"), "fill: green");
  });

  it("remove", () => {
    assert.strictEqual(removeStyle("fill: red; stroke: blue", "fill"), "stroke: blue");

    assert.strictEqual(removeStyle("fill: red", "fill"), "");

    assert.strictEqual(removeStyle("fill: red", "stroke"), "fill: red");
  });
});

describe("styleprop.lib.test.ts: rules", () => {
  it("specificity: ids, classes, tags", () => {
    assert.deepStrictEqual(specificity("path"), [0, 0, 1]);

    assert.deepStrictEqual(specificity(".warn"), [0, 1, 0]);

    assert.deepStrictEqual(specificity("#icon"), [1, 0, 0]);

    assert.deepStrictEqual(specificity("g.icons > path.warn"), [0, 2, 2]);

    assert.deepStrictEqual(specificity("#a .b path:hover"), [1, 2, 1]);

    assert.deepStrictEqual(specificity('rect[fill="red"]'), [0, 1, 1]);

    assert.deepStrictEqual(specificity("*"), [0, 0, 0]);
  });

  it("which is stronger; equal ones are not (the later rule wins)", () => {
    assert.strictEqual(stronger([1, 0, 0], [0, 5, 5]), true);

    assert.strictEqual(stronger([0, 1, 0], [0, 0, 9]), true);

    assert.strictEqual(stronger([0, 0, 1], [0, 1, 0]), false);

    assert.strictEqual(stronger([0, 1, 1], [0, 1, 1]), false);
  });

  it("which properties a child takes over from its parent", () => {
    assert.strictEqual(isInherited("fill"), true);

    assert.strictEqual(isInherited("stroke-width"), true);

    assert.strictEqual(isInherited("opacity"), false);

    assert.strictEqual(isInherited("filter"), false);
  });
});

describe("styleprop.lib.test.ts: policy", () => {
  it("the weakest place which still wins, on this shape only", () => {
    assert.strictEqual(targetFor("attribute"), "attribute");

    assert.strictEqual(targetFor("inherited"), "attribute");

    assert.strictEqual(targetFor("default"), "attribute");

    // an attribute would lose to these two
    assert.strictEqual(targetFor("inline"), "inline");

    assert.strictEqual(targetFor("rule"), "inline");
  });

  it("the source in words", () => {
    assert.strictEqual(sourceLabel({ kind: "attribute" }), "own");

    assert.strictEqual(sourceLabel({ kind: "inline" }), "own");

    assert.strictEqual(sourceLabel({ kind: "inherited" }, "<g#icons>"), "inherited from <g#icons>");

    assert.strictEqual(sourceLabel({ kind: "rule", selector: ".warn", sharedBy: 5 }), "from rule .warn (5 shapes)");

    assert.strictEqual(sourceLabel({ kind: "rule", selector: "#one", sharedBy: 1 }), "from rule #one (1 shape)");

    assert.strictEqual(sourceLabel({ kind: "default" }), "default");
  });
});
