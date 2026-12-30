// Unit tests of tree.lib.ts, fileio.lib.ts and actions.lib.ts. Run only this file: node --test tree.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import { createActions } from "./actions.lib.ts";
import { emptyDocument, fileNameFor, refuseFile } from "./fileio.lib.ts";
import { labelOf, refuseId, refuseMove, renameInCss, renameInValue, type NodeLike } from "./tree.lib.ts";

const node = (
  localName: string,
  attributes: Record<string, string> = {},
  parentElement: NodeLike | null = null,
): NodeLike => ({
  localName,
  parentElement,
  getAttribute: (name) => attributes[name] ?? null,
});

describe("tree", () => {
  it("labels", () => {
    assert.deepStrictEqual(labelOf(node("rect", { width: "4", height: "5" })), { name: "rect", hint: "4×5" });
    assert.deepStrictEqual(labelOf(node("path", { id: "tip", d: "M0 0h1z" })), {
      name: "path#tip",
      hint: "3 commands",
    });
  });

  it("where an element can be put", () => {
    const root = node("svg");
    const group = node("g", {}, root);
    const inner = node("g", {}, group);
    assert.strictEqual(refuseMove([node("path")], inner), null);
    assert.match(refuseMove([group], inner) as string, /itself/);
    assert.match(refuseMove([group], group) as string, /itself/);
    assert.match(refuseMove([group], node("path", {}, root)) as string, /can't contain/);
  });

  it("ids and everything pointing to them", () => {
    const taken = (id: string) => id === "a";
    assert.strictEqual(refuseId("ok-1", taken), null);
    for (const bad of ["", "1a", "a b", "a"]) {
      assert.ok(refuseId(bad, taken), bad);
    }
    assert.strictEqual(renameInValue("href", "#a", "a", "b"), "#b");
    assert.strictEqual(renameInValue("href", "#ab", "a", "b"), "#ab");
    assert.strictEqual(renameInValue("fill", "url(#a)", "a", "b"), "url(#b)");
    assert.strictEqual(
      renameInValue("style", "fill: url('#a'); mask: url(#ab)", "a", "b"),
      "fill: url('#b'); mask: url(#ab)",
    );
    assert.strictEqual(renameInValue("begin", "a.click; ba.end", "a", "b"), "b.click; ba.end");
    assert.strictEqual(renameInValue("aria-labelledby", "a title", "a", "b"), "b title");
    assert.strictEqual(renameInValue("d", "M0 0", "a", "b"), "M0 0");
    assert.strictEqual(renameInCss("#a, #ab { fill: url(#a) }", "a", "x"), "#x, #ab { fill: url(#x) }");
  });
});

describe("fileio", () => {
  it("names, refusing, empty document", () => {
    assert.strictEqual(fileNameFor("logo", "My Logo", "icon.svg"), "logo.svg");
    assert.strictEqual(fileNameFor(null, " Żółty / ptak ", "icon.svg"), "Żółty-ptak.svg");
    assert.strictEqual(fileNameFor("", "../..", "icon.svg"), "icon.svg");
    assert.strictEqual(refuseFile({ name: "a.SVG", size: 5, type: "" }, 10), null);
    assert.match(refuseFile({ name: "a.png", size: 5, type: "image/png" }, 10) as string, /not an SVG/);
    assert.match(refuseFile({ name: "a.svg", size: 11, type: "" }, 10) as string, /too big/);
    assert.match(emptyDocument(24, 12.5), /viewBox="0 0 24 12.5"/);
    assert.throws(() => emptyDocument(0, 5));
  });
});

describe("actions", () => {
  it("one commit for one action, message only after one-way ones", () => {
    const log: string[] = [];
    const actions = createActions({ commit: () => log.push("commit"), announce: (m) => log.push(m) });
    actions.register([
      { id: "a", label: "A", explains: "", run: () => log.push("a") },
      { id: "b", label: "B", explains: "", loses: "x is lost", run: () => log.push("b") },
      { id: "c", label: "C", explains: "", disabled: () => "nothing selected", run: () => log.push("c") },
    ]);
    assert.deepStrictEqual([actions.run("a"), actions.run("b"), actions.run("c")], [true, true, false]);
    assert.deepStrictEqual(log, ["a", "commit", "b", "commit", "B: done. x is lost"]);
    assert.throws(() => actions.run("zzz"));
    assert.throws(() => actions.register([{ id: "a", label: "A", explains: "", run: () => {} }]));
  });
});
