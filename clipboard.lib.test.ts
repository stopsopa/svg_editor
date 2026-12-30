/**
 * Unit tests of clipboard.lib.ts (pure core): what an attribute points to, free ids for clashing ones,
 * the text of a copied fragment, what kind of text was pasted.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test clipboard.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { FRAGMENT, fragmentText, freeId, kindOfText, referencesIn, renames, wrapLoose } from "./clipboard.lib.ts";

describe("clipboard.lib.test.ts", () => {
  it("C1: what an attribute points to", () => {
    assert.deepStrictEqual(referencesIn("fill", "url(#sky)"), ["sky"]);

    assert.deepStrictEqual(referencesIn("style", "fill: url('#a'); stroke: url( #b ); clip-path: url(\"#c\")"), ["a", "b", "c"]);

    assert.deepStrictEqual(referencesIn("href", "#star"), ["star"]);

    assert.deepStrictEqual(referencesIn("xlink:href", " #star "), ["star"]);
  });

  it("what points to nothing in this document", () => {
    assert.deepStrictEqual(referencesIn("fill", "#abc"), []);

    assert.deepStrictEqual(referencesIn("href", "other.svg#star"), []);

    assert.deepStrictEqual(referencesIn("fill", "red"), []);

    assert.deepStrictEqual(referencesIn("id", "sky"), []);
  });

  it("a free id counts on from the taken one", () => {
    assert.strictEqual(freeId("star", ["moon"]), "star");

    assert.strictEqual(freeId("star", ["star"]), "star-2");

    assert.strictEqual(freeId("star", ["star", "star-2", "star-3"]), "star-4");

    assert.strictEqual(freeId("star-2", ["star", "star-2"]), "star-3");

    assert.strictEqual(freeId("a-9", ["a-9", "a-10"]), "a-11");
  });

  it("C2: only the clashing ids get a new name, and the new names do not clash with each other", () => {
    assert.deepStrictEqual(renames(["a", "b"], ["x"]), {});

    assert.deepStrictEqual(renames(["a", "b"], ["a"]), { a: "a-2" });

    // a-2 comes in as well: the renamed "a" must not take it
    assert.deepStrictEqual(renames(["a", "a-2"], ["a"]), { a: "a-3" });

    assert.deepStrictEqual(renames(["a", "b"], ["a", "b", "a-2"]), { a: "a-3", b: "b-2" });
  });

  it("the copied text is a complete svg, marked as a fragment, with what the elements need", () => {
    assert.strictEqual(fragmentText(['<rect id="a"/>'], []), `<svg xmlns="http://www.w3.org/2000/svg" ${FRAGMENT}="1"><rect id="a"/></svg>`);

    assert.strictEqual(
      fragmentText(['<rect fill="url(#g)"/>', "<circle/>"], ['<linearGradient id="g"/>']),
      `<svg xmlns="http://www.w3.org/2000/svg" ${FRAGMENT}="1"><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><circle/></svg>`,
    );
  });

  it("C6: a fragment is added, a document replaces, anything else is not ours", () => {
    assert.strictEqual(kindOfText(fragmentText(["<rect/>"], [])), "fragment");

    assert.strictEqual(kindOfText('<path d="M0 0 L5 5"/>'), "fragment");

    assert.strictEqual(kindOfText('  <g><rect/></g><circle r="2"/>'), "fragment");

    assert.strictEqual(kindOfText('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect/></svg>'), "document");

    assert.strictEqual(kindOfText('<?xml version="1.0"?><svg><rect/></svg>'), "document");

    assert.strictEqual(kindOfText("hello"), "other");

    assert.strictEqual(kindOfText("M0 0 L5 5"), "other");

    assert.strictEqual(kindOfText("< not a tag"), "other");

    assert.strictEqual(kindOfText(""), "other");
  });

  it("a loose piece gets a root, a document is left as it is", () => {
    assert.strictEqual(wrapLoose("<rect/>"), '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><rect/></svg>');

    assert.strictEqual(wrapLoose("<svg><rect/></svg>"), "<svg><rect/></svg>");
  });
});
