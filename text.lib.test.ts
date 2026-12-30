/**
 * Unit tests of text.lib.ts (pure core): which text is simple, lines to nodes and back, the whitespace
 * rule, blank text, the x of another alignment.
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test text.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { classifyText, complexity, isBlank, linesOf, needsPreserve, nodesFor, xForAnchor } from "./text.lib.ts";
import type { TextDesc } from "./text.lib.ts";

const text = (attributes: Record<string, string>, children: (TextDesc | string)[]): TextDesc => ({ tag: "text", attributes, children });

const tspan = (attributes: Record<string, string>, children: (TextDesc | string)[]): TextDesc => ({ tag: "tspan", attributes, children });

describe("text.lib.test.ts: simple or complex", () => {
  it("plain characters are simple", () => {
    assert.strictEqual(classifyText(text({ x: "4", y: "20", "font-size": "6" }, ["NEW"])), "simple");

    assert.strictEqual(classifyText(text({}, [])), "simple");

    assert.strictEqual(classifyText(text({ x: "4px", y: "-2.5" }, ["a"])), "simple");
  });

  it("lines made of tspans starting at x and moved down are simple", () => {
    const lines = text({ x: "4", y: "20" }, ["\n  ", tspan({ x: "4", dy: "0" }, ["one"]), "\n  ", tspan({ x: "4", dy: "1.2em" }, ["two"]), "\n"]);

    assert.strictEqual(complexity(lines), "");

    assert.deepStrictEqual(linesOf(lines), ["one", "two"]);
  });

  it("X4: letters placed one by one, rotated, on a curve, styled pieces are complex, with the reason", () => {
    assert.strictEqual(complexity(text({ x: "1 5 9", y: "20" }, ["abc"])), 'x="1 5 9" places letters one by one');

    assert.strictEqual(complexity(text({ x: "1", y: "2", rotate: "10 20" }, ["ab"])), "it has rotate");

    assert.strictEqual(complexity(text({ dy: "3" }, ["ab"])), "it has dy");

    assert.strictEqual(complexity(text({}, [{ tag: "textPath", attributes: { href: "#p" }, children: ["on a curve"] }])), "it holds <textPath>");

    assert.strictEqual(complexity(text({}, ["Hel", tspan({ dy: "-4" }, ["lo"])])), "words of different styles stand in one line");

    assert.strictEqual(complexity(text({}, [tspan({ fill: "red" }, ["red"])])), "a piece of it has fill");

    assert.strictEqual(complexity(text({ x: "4" }, [tspan({ x: "10", dy: "0" }, ["a"])])), "its pieces start at different places");

    assert.strictEqual(complexity(text({}, [tspan({}, [tspan({}, ["deep"])])])), "pieces are nested in pieces");

    assert.strictEqual(complexity(text({}, [tspan({ dy: "1 2 3" }, ["a"])])), 'a piece is moved by dy="1 2 3"');

    assert.strictEqual(complexity({ tag: "rect", attributes: {}, children: [] }), "<rect> is not a text");
  });
});

describe("text.lib.test.ts: lines", () => {
  it("one line is plain characters, nothing is nothing", () => {
    assert.deepStrictEqual(nodesFor(["NEW"], "4", 1.2), ["NEW"]);

    assert.deepStrictEqual(nodesFor([""], "4", 1.2), []);

    assert.deepStrictEqual(nodesFor([], "4", 1.2), []);
  });

  it("X3: more lines are tspans starting at x, each moved down by the line height", () => {
    assert.deepStrictEqual(nodesFor(["one", "two", "three"], "4", 1.2), [tspan({ x: "4", dy: "0" }, ["one"]), tspan({ x: "4", dy: "1.2em" }, ["two"]), tspan({ x: "4", dy: "1.2em" }, ["three"])]);
  });

  it("an empty line in the middle keeps its height", () => {
    assert.deepStrictEqual(nodesFor(["one", "", "three"], "0", 1.5)[1], tspan({ x: "0", dy: "1.5em" }, []));
  });

  it("lines -> nodes -> lines gives the lines back", () => {
    for (const lines of [["one"], ["one", "two"], ["a <b> & \"c\"", ""], ["  spaced  ", "x  y"]]) {
      assert.deepStrictEqual(linesOf(text({ x: "4" }, nodesFor(lines, "4", 1.2))), lines);
    }
  });

  it("what was made is simple", () => {
    assert.strictEqual(classifyText(text({ x: "4", y: "9" }, nodesFor(["one", "two"], "4", 1.2))), "simple");
  });

  it("X2: spaces xml would drop need xml:space", () => {
    assert.strictEqual(needsPreserve(["plain text"]), false);

    assert.strictEqual(needsPreserve([" leading"]), true);

    assert.strictEqual(needsPreserve(["trailing "]), true);

    assert.strictEqual(needsPreserve(["two  spaces"]), true);

    assert.strictEqual(needsPreserve(["fine", "x  y"]), true);
  });

  it("X7: nothing to show", () => {
    assert.strictEqual(isBlank([""]), true);

    assert.strictEqual(isBlank(["  ", ""]), true);

    assert.strictEqual(isBlank(["", "a"]), false);
  });
});

describe("text.lib.test.ts: alignment", () => {
  it("X6: the x which keeps the text where it is", () => {
    // 40 units wide, starting at 10: it covers 10..50
    assert.strictEqual(xForAnchor(10, "start", "middle", 40), 30);

    assert.strictEqual(xForAnchor(10, "start", "end", 40), 50);

    assert.strictEqual(xForAnchor(30, "middle", "start", 40), 10);

    assert.strictEqual(xForAnchor(50, "end", "middle", 40), 30);

    assert.strictEqual(xForAnchor(10, "start", "start", 40), 10);
  });
});
