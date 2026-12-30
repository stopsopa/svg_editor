/**
 * Unit tests of tree.lib.ts (pure core): labels of rows, which rows are shown and in which order,
 * validation of a move, validation of an id, rewriting of references to a renamed id.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test tree.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { hintFor, idBlocker, labelFor, moveBlocker, nodeAt, rewriteAttribute, rewriteStyleSheet, rowsOf } from "./tree.lib.ts";
import type { Desc } from "./tree.lib.ts";

const node = (tag: string, attributes: Record<string, string> = {}, children: Desc[] = [], text = ""): Desc => ({ tag, attributes, children, text });

// svg > [defs > [linearGradient#grad > stop, stop], rect#back, g#badge > [circle, g#mark > [path]], text]
const doc = node("svg", {}, [
  node("defs", {}, [node("linearGradient", { id: "grad" }, [node("stop"), node("stop")])]),
  node("rect", { id: "back", width: "24", height: "24" }),
  node("g", { id: "badge" }, [node("circle", { r: "5" }), node("g", { id: "mark" }, [node("path", { d: "M0 0 L5 5 L10 0 Z" })])]),
  node("text", {}, [], "Hello  world, this is long"),
]);

describe("tree.lib.test.ts: labels", () => {
  it("id when there is one", () => {
    assert.strictEqual(labelFor(node("rect", { id: "back", width: "1", height: "1" })), "back");

    assert.strictEqual(labelFor(node("rect", { id: "  ", width: "1", height: "2" })), "rect 1×2");
  });

  it("otherwise the tag and what tells it from its siblings", () => {
    assert.strictEqual(hintFor(node("path", { d: "M0 0 L5 5 C1 1 2 2 3 3 Z" })), "path · 3 anchors");

    assert.strictEqual(hintFor(node("path", { d: "M0 0" })), "path · 1 anchor");

    assert.strictEqual(hintFor(node("rect", { width: "24", height: "12.3456" })), "rect 24×12.35");

    assert.strictEqual(hintFor(node("rect", { width: "50%" })), "rect 50%×?");

    assert.strictEqual(hintFor(node("circle", { r: "5" })), "circle r 5");

    assert.strictEqual(hintFor(node("ellipse", { rx: "5", ry: "2" })), "ellipse 5×2");

    assert.strictEqual(hintFor(node("g", {}, [node("rect"), node("rect")])), "g · 2 children");

    assert.strictEqual(hintFor(node("g", {}, [node("rect")])), "g · 1 child");

    assert.strictEqual(hintFor(node("text", {}, [], "Hello  world, this is long")), 'text "Hello world, thi…"');

    assert.strictEqual(hintFor(node("use", { href: "#star" })), "use #star");

    assert.strictEqual(hintFor(node("madeup")), "madeup");
  });
});

describe("tree.lib.test.ts: rows", () => {
  const labels = (rows: { label: string; depth: number }[]): string[] => rows.map((row) => `${"  ".repeat(row.depth)}${row.label}`);

  it("top of the list is the top of the drawing; definitions are listed apart in file order", () => {
    const rows = rowsOf(doc, new Set(), "topFirst");

    assert.deepStrictEqual(labels(rows.objects), ['text "Hello world, thi…"', "badge", "  mark", "    path · 3 anchors", "  circle r 5", "back"]);

    assert.deepStrictEqual(labels(rows.definitions), ["defs", "  grad", "    stop", "    stop"]);
  });

  it("file order", () => {
    const rows = rowsOf(doc, new Set(), "fileOrder");

    assert.deepStrictEqual(labels(rows.objects), ["back", "badge", "  circle r 5", "  mark", "    path · 3 anchors", 'text "Hello world, thi…"']);
  });

  it("a collapsed group hides its children, an empty group has nothing to open", () => {
    const rows = rowsOf(doc, new Set(["2"]), "fileOrder");

    assert.deepStrictEqual(labels(rows.objects), ["back", "badge", 'text "Hello world, thi…"']);

    const badge = rows.objects[1];

    assert.strictEqual(badge.container, true);

    assert.strictEqual(badge.expanded, false);

    const empty = rowsOf(node("svg", {}, [node("g")]), new Set(), "fileOrder").objects[0];

    assert.strictEqual(empty.container, false);

    assert.strictEqual(empty.label, "g · 0 children");
  });

  it("rows carry the path to their element", () => {
    const rows = rowsOf(doc, new Set(), "fileOrder");

    assert.deepStrictEqual(rows.objects[4].path, [2, 1, 0]);

    assert.strictEqual((nodeAt(doc, rows.objects[4].path) as Desc).tag, "path");

    assert.strictEqual(nodeAt(doc, [9, 9]), null);

    assert.strictEqual(nodeAt(doc, []), doc);
  });
});

describe("tree.lib.test.ts: move", () => {
  it("next to a sibling, into a group", () => {
    assert.strictEqual(moveBlocker(doc, [1], [3], "after"), "");

    assert.strictEqual(moveBlocker(doc, [1], [2], "inside"), "");

    assert.strictEqual(moveBlocker(doc, [2, 0], [1], "before"), "");
  });

  it("not into itself or its own descendant", () => {
    assert.strictEqual(moveBlocker(doc, [2], [2, 1], "inside"), "an element cannot be moved into itself");

    assert.strictEqual(moveBlocker(doc, [2], [2, 1, 0], "before"), "an element cannot be moved into itself");

    assert.strictEqual(moveBlocker(doc, [2], [2], "after"), "it is the same element");
  });

  it("not into something which cannot hold elements", () => {
    assert.strictEqual(moveBlocker(doc, [3], [1], "inside"), "<rect> cannot hold other elements");
  });

  it("the root does not move and has no neighbours", () => {
    assert.strictEqual(moveBlocker(doc, [], [1], "after"), "nothing to move");

    assert.strictEqual(moveBlocker(doc, [1], [], "before"), "nothing can stand next to the root");

    assert.strictEqual(moveBlocker(doc, [1], [], "inside"), "");

    assert.strictEqual(moveBlocker(doc, [7], [1], "after"), "nothing to move");
  });
});

describe("tree.lib.test.ts: ids", () => {
  it("valid, empty (removes the id), invalid, taken", () => {
    assert.strictEqual(idBlocker("new-name_2.b", ["a"]), "");

    assert.strictEqual(idBlocker("", ["a"]), "");

    assert.match(idBlocker("2fast", []), /starts with a letter/);

    assert.match(idBlocker("has space", []), /starts with a letter/);

    assert.match(idBlocker("a#b", []), /starts with a letter/);

    assert.strictEqual(idBlocker("a", ["a", "b"]), 'the id "a" is already used');
  });

  it("references in attributes follow a renamed id", () => {
    assert.strictEqual(rewriteAttribute("fill", "url(#grad)", "grad", "sky"), "url(#sky)");

    assert.strictEqual(rewriteAttribute("fill", 'url("#grad") red', "grad", "sky"), 'url("#sky") red');

    assert.strictEqual(rewriteAttribute("style", "fill: url( '#grad' ); stroke: url(#grad)", "grad", "sky"), "fill: url('#sky'); stroke: url(#sky)");

    assert.strictEqual(rewriteAttribute("href", "#grad", "grad", "sky"), "#sky");

    assert.strictEqual(rewriteAttribute("xlink:href", " #grad ", "grad", "sky"), "#sky");
  });

  it("what only looks like a reference is left alone", () => {
    // another id starting the same way
    assert.strictEqual(rewriteAttribute("fill", "url(#grad2)", "grad", "sky"), "url(#grad2)");

    assert.strictEqual(rewriteAttribute("href", "#grad2", "grad", "sky"), "#grad2");

    // a link to another document, a colour, plain text
    assert.strictEqual(rewriteAttribute("href", "other.svg#grad", "grad", "sky"), "other.svg#grad");

    assert.strictEqual(rewriteAttribute("fill", "#abc", "abc", "sky"), "#abc");

    assert.strictEqual(rewriteAttribute("id", "grad", "grad", "sky"), "grad");

    // characters of the id are not a pattern
    assert.strictEqual(rewriteAttribute("fill", "url(#aXb)", "a.b", "sky"), "url(#aXb)");

    assert.strictEqual(rewriteAttribute("fill", "url(#a.b)", "a.b", "sky"), "url(#sky)");
  });

  it("style sheet: selectors and url() follow, colours do not", () => {
    const css = "#abc, g #abc:hover > rect { fill: #abc; stroke: url(#abc) }\n#abcd { color: red }\n@media print { #abc { fill: url(#abc) } }";

    assert.strictEqual(rewriteStyleSheet(css, "abc", "sky"), "#sky, g #sky:hover > rect { fill: #abc; stroke: url(#sky) }\n#abcd { color: red }\n@media print { #sky { fill: url(#sky) } }");
  });
});
