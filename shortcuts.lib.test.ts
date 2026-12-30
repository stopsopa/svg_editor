// Unit tests of shortcuts.lib.ts. Run only this file: node --test shortcuts.lib.test.ts
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { createShortcuts, display, matches, overlap, type KeyLike, type Shortcut } from "./shortcuts.lib.ts";

const press = (key: string, change: Partial<KeyLike> = {}): KeyLike => ({
  key,
  code: `Key${key.toUpperCase()}`,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...change,
});

const entry = (id: string, keys: string[], context: Shortcut["context"]): Shortcut => ({
  id,
  keys,
  context,
  action: id,
  run: () => {},
});

describe("shortcuts", () => {
  it("matches keys on both platforms", () => {
    assert.ok(matches("Mod+Z", press("z", { metaKey: true }), true));
    assert.ok(!matches("Mod+Z", press("z", { ctrlKey: true }), true));
    assert.ok(matches("Mod+Z", press("z", { ctrlKey: true }), false));
    assert.ok(!matches("Mod+Z", press("Z", { metaKey: true, shiftKey: true }), true));
    assert.ok(matches("Mod+Shift+Z", press("Z", { metaKey: true, shiftKey: true }), true));
    assert.ok(!matches("V", press("v", { metaKey: true }), true));
    assert.ok(matches("?", press("?", { shiftKey: true }), true));
    assert.ok(matches("Alt+P", press("π", { altKey: true, code: "KeyP" }), true));
    assert.ok(!matches("Delete", press("Backspace"), true));
  });

  it("displays symbols", () => {
    assert.strictEqual(display("Mod+Shift+Z", true), "⇧⌘Z");
    assert.strictEqual(display("Mod+Shift+Z", false), "⌃⇧Z");
    assert.strictEqual(display("Alt+click anchor", true), "⌥ click anchor");
    assert.strictEqual(display("Shift+ArrowUp", true), "⇧↑");
    assert.strictEqual(display("Delete", true), "Delete");
  });

  it("reports conflicts", () => {
    assert.ok(overlap("canvas", "node"));
    assert.ok(!overlap("select", "node"));
    const registry = createShortcuts({ mac: true, active: () => [] });
    registry.register([entry("a", ["Mod+A"], "select"), entry("b", ["Mod+A"], "node")]);
    assert.throws(() => registry.register([entry("c", ["Mod+A"], "canvas")]), /already used by "a"/);
    assert.throws(() => registry.register([entry("a", ["X"], "canvas")]), /registered twice/);
    assert.throws(() => registry.register([entry("d", ["Mod+W"], "canvas")]), /never gives/);
    assert.throws(() => registry.register([entry("e", ["Hyper+W"], "canvas")]), /cannot understand/);
  });

  it("keys from config win, conflicts and unknown ids are found", () => {
    const create = (keys: Record<string, string[]>) => createShortcuts({ mac: true, active: () => [], keys });
    const registry = create({ a: ["U"], off: [], typo: ["Q"] });
    registry.register([
      entry("a", ["Mod+A"], "select"),
      entry("b", ["Mod+A"], "select"),
      entry("off", ["X"], "canvas"),
    ]);
    assert.deepStrictEqual(
      registry.list().map((s) => s.keys),
      [["U"], ["Mod+A"], []],
    );
    assert.deepStrictEqual(registry.unknown(), ["typo"]);
    assert.throws(
      () => create({ b: ["X"] }).register([entry("off", ["X"], "canvas"), entry("b", ["Y"], "node")]),
      /already used by "off"/,
    );
  });

  it("nobody else listens to the keyboard", () => {
    for (const file of fs.readdirSync(".").filter((f) => /\.ts$/.test(f) && !/\.(test|e2e)\.ts$/.test(f))) {
      if (!["shortcuts.lib.ts", "gitignore.ts"].includes(file)) {
        assert.ok(!/addEventListener\(\s*"key(down|up|press)"/.test(fs.readFileSync(file, "utf8")), file);
      }
    }
  });
});
