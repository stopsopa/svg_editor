/**
 * Unit tests of shortcuts.lib.ts (pure core): key syntax, translation for the platform, reading of key presses,
 * contexts, conflicts and the registry. Also two rules of the project:
 *   - the shipped config.json gives no problem (no conflict, no key of the browser, no unknown action)
 *   - no module except shortcuts.lib.ts listens to "keydown"
 *
 * Run only this file:
 *   NODE_OPTIONS= node --test shortcuts.lib.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs/promises";
import path from "node:path";

import { validateConfig } from "./config.ts";
import { catalog, comboId, contextActive, contextsOverlap, createShortcuts, detectPlatform, eventCombos, formatCombo, formatGesture, parseKeys, spellCombo } from "./shortcuts.lib.ts";
import type { KeyLike, State } from "./shortcuts.lib.ts";

const root = import.meta.dirname;

function press(key: string, code: string, modifiers: Partial<KeyLike> = {}): KeyLike {
  return { key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...modifiers };
}

const onCanvas = (tool: State["tool"]): State => ({ focus: "canvas", tool });

describe("shortcuts.lib.test.ts: keys", () => {
  it("platform is read from the name of the system", () => {
    assert.strictEqual(detectPlatform("MacIntel"), "mac");

    assert.strictEqual(detectPlatform("Win32"), "other");

    assert.strictEqual(detectPlatform("Linux x86_64"), "other");
  });

  it("Mod is Command on mac and Ctrl elsewhere", () => {
    assert.deepStrictEqual(parseKeys("Mod+Shift+Z", "mac"), { ctrl: false, alt: false, shift: true, meta: true, key: "Z" });

    assert.deepStrictEqual(parseKeys("Mod+Shift+Z", "other"), { ctrl: true, alt: false, shift: true, meta: false, key: "Z" });
  });

  it("case and spelling of names do not matter", () => {
    assert.strictEqual(comboId(parseKeys("mod + shift + z", "mac")), comboId(parseKeys("Mod+Shift+Z", "mac")));

    assert.strictEqual(parseKeys("Escape", "mac").key, "Esc");

    assert.strictEqual(parseKeys("ArrowLeft", "mac").key, "Left");

    assert.strictEqual(parseKeys("Del", "mac").key, "Delete");

    assert.strictEqual(parseKeys("Mod+Plus", "mac").key, "+");

    assert.strictEqual(parseKeys("f5", "mac").key, "F5");

    assert.strictEqual(parseKeys("?", "mac").key, "?");
  });

  it("bad syntax is refused with the reason", () => {
    assert.throws(() => parseKeys("", "mac"), /not a key combination/);

    assert.throws(() => parseKeys("Mod+", "mac"), /not a key combination/);

    assert.throws(() => parseKeys("Hyper+Z", "mac"), />Hyper< is not a modifier/);

    assert.throws(() => parseKeys("Mod+Mod+Z", "mac"), /given twice/);

    assert.throws(() => parseKeys("Mod+Banana", "mac"), />Banana< is not a key/);

    assert.throws(() => parseKeys("Mod+Shift", "mac"), />Shift< is not a key/);
  });

  it("symbols for the platform", () => {
    assert.strictEqual(formatCombo(parseKeys("Mod+Shift+Z", "mac"), "mac"), "⇧⌘Z");

    assert.strictEqual(formatCombo(parseKeys("Mod+Shift+Z", "other"), "other"), "⌃⇧Z");

    assert.strictEqual(formatCombo(parseKeys("Alt+Left", "mac"), "mac"), "⌥←");

    assert.strictEqual(formatCombo(parseKeys("Esc", "mac"), "mac"), "Esc");
  });

  it("keys in words", () => {
    assert.strictEqual(spellCombo(parseKeys("Mod+Shift+Z", "mac"), "mac"), "Shift + Command + Z");

    assert.strictEqual(spellCombo(parseKeys("Mod+Alt+Z", "other"), "other"), "Ctrl + Alt + Z");

    assert.strictEqual(spellCombo(parseKeys("Alt+Z", "mac"), "mac"), "Option + Z");
  });

  it("gestures", () => {
    assert.strictEqual(formatGesture("Alt+click anchor", "mac"), "⌥+click anchor");

    assert.strictEqual(formatGesture("Mod+wheel", "other"), "⌃+wheel");

    assert.strictEqual(formatGesture("Mod+C", "mac"), "⌘C");

    assert.strictEqual(formatGesture("double click", "mac"), "double click");

    assert.strictEqual(formatGesture("click + drag", "mac"), "click + drag");
  });
});

describe("shortcuts.lib.test.ts: key presses", () => {
  const ids = (event: KeyLike): string[] => eventCombos(event).map(comboId);

  it("letter with modifiers", () => {
    assert.deepStrictEqual(ids(press("z", "KeyZ", { metaKey: true })), ["meta+Z"]);

    assert.deepStrictEqual(ids(press("Z", "KeyZ", { metaKey: true, shiftKey: true })), ["shift+meta+Z"]);
  });

  it("letter comes from the character, not from the position of the key (azerty: A sits on KeyQ)", () => {
    assert.deepStrictEqual(ids(press("a", "KeyQ")), ["A"]);
  });

  it("option on mac changes the character: the key is read from its position", () => {
    assert.deepStrictEqual(ids(press("Ω", "KeyZ", { altKey: true })), ["alt+Z", "alt+Ω"]);
  });

  it("a symbol typed with shift is found both ways", () => {
    assert.deepStrictEqual(ids(press("?", "Slash", { shiftKey: true })), ["shift+/", "?"]);

    assert.deepStrictEqual(ids(press("!", "Digit1", { shiftKey: true })), ["shift+1", "!"]);
  });

  it("named keys", () => {
    assert.deepStrictEqual(ids(press("Escape", "Escape")), ["Esc"]);

    assert.deepStrictEqual(ids(press("ArrowLeft", "ArrowLeft", { shiftKey: true })), ["shift+Left"]);

    assert.deepStrictEqual(ids(press(" ", "Space")), ["Space"]);

    assert.deepStrictEqual(ids(press("]", "BracketRight", { metaKey: true })), ["meta+]"]);
  });

  it("a modifier pressed alone is nothing", () => {
    assert.deepStrictEqual(ids(press("Shift", "ShiftLeft", { shiftKey: true })), []);

    assert.deepStrictEqual(ids(press("Meta", "MetaLeft", { metaKey: true })), []);
  });
});

describe("shortcuts.lib.test.ts: contexts", () => {
  it("nothing is active while typing in a field", () => {
    for (const context of ["everywhere", "canvas", "select", "node", "draw", "text"] as const) {
      assert.strictEqual(contextActive(context, { focus: "field", tool: "select" }), false);
    }
  });

  it("typing a text: only the shortcuts of typing, and they work nowhere else", () => {
    for (const context of ["everywhere", "canvas", "select", "node", "draw"] as const) {
      assert.strictEqual(contextActive(context, { focus: "text", tool: "select" }), false);
    }

    assert.strictEqual(contextActive("text", { focus: "text", tool: "select" }), true);

    assert.strictEqual(contextActive("text", onCanvas("select")), false);

    assert.strictEqual(contextActive("text", { focus: "ace", tool: "select" }), false);

    // Esc can end the typing and step back on the canvas without a conflict
    assert.strictEqual(contextsOverlap("text", "canvas"), false);

    assert.strictEqual(contextsOverlap("everywhere", "text"), false);

    assert.strictEqual(contextsOverlap("text", "text"), true);
  });

  it("in the source editor only everywhere is active", () => {
    assert.strictEqual(contextActive("everywhere", { focus: "ace", tool: "select" }), true);

    assert.strictEqual(contextActive("canvas", { focus: "ace", tool: "select" }), false);

    assert.strictEqual(contextActive("select", { focus: "ace", tool: "select" }), false);
  });

  it("on the canvas: canvas and the context of the tool", () => {
    assert.strictEqual(contextActive("canvas", onCanvas("node")), true);

    assert.strictEqual(contextActive("node", onCanvas("node")), true);

    assert.strictEqual(contextActive("select", onCanvas("node")), false);

    assert.strictEqual(contextActive("draw", onCanvas("node")), false);

    assert.strictEqual(contextActive("canvas", { focus: "other", tool: "node" }), false);
  });

  it("overlap: tools exclude each other, canvas and everywhere meet all", () => {
    assert.strictEqual(contextsOverlap("select", "node"), false);

    assert.strictEqual(contextsOverlap("node", "draw"), false);

    assert.strictEqual(contextsOverlap("select", "select"), true);

    assert.strictEqual(contextsOverlap("canvas", "draw"), true);

    assert.strictEqual(contextsOverlap("everywhere", "node"), true);
  });
});

describe("shortcuts.lib.test.ts: registry", () => {
  const bindings = { undo: ["Mod+Z"], redo: ["Mod+Shift+Z", "Mod+Y"], toolSelect: ["V"], deleteSelection: ["Delete", "Backspace"], deleteNode: ["Delete", "Backspace"], showShortcuts: ["?"] };

  it("register: unknown action, twice, missing function", () => {
    const registry = createShortcuts({ bindings, platform: "mac" });

    assert.throws(() => registry.register("nope", () => {}), /not in the catalog/);

    registry.register("undo", () => {});

    assert.throws(() => registry.register("undo", () => {}), /registered twice/);

    assert.throws(() => registry.register("redo"), /needs a function/);

    // a gesture is only listed
    registry.register("zoomWheel");

    assert.deepStrictEqual(
      registry.list().map((entry) => entry.id),
      ["undo", "zoomWheel"],
    );
  });

  it("only registered entries are listed, in the order of the catalog; unregister removes", () => {
    const registry = createShortcuts({ bindings, platform: "mac" });

    registry.register("toolSelect", () => {});

    const remove = registry.register("undo", () => {});

    assert.deepStrictEqual(
      registry.list().map((entry) => entry.id),
      ["undo", "toolSelect"],
    );

    remove();

    assert.deepStrictEqual(
      registry.list().map((entry) => entry.id),
      ["toolSelect"],
    );
  });

  it("resolve: the same keys mean different things in different contexts", () => {
    const registry = createShortcuts({ bindings, platform: "mac" });

    for (const id of ["undo", "redo", "toolSelect", "deleteSelection", "deleteNode", "showShortcuts"]) {
      registry.register(id, () => {});
    }

    const id = (event: KeyLike, state: State): string | null => registry.resolve(event, state)?.id || null;

    assert.strictEqual(id(press("Backspace", "Backspace"), onCanvas("select")), "deleteSelection");

    assert.strictEqual(id(press("Backspace", "Backspace"), onCanvas("node")), "deleteNode");

    assert.strictEqual(id(press("Backspace", "Backspace"), onCanvas("draw")), null);

    assert.strictEqual(id(press("Backspace", "Backspace"), { focus: "ace", tool: "select" }), null);

    assert.strictEqual(id(press("z", "KeyZ", { metaKey: true }), { focus: "ace", tool: "select" }), "undo");

    assert.strictEqual(id(press("z", "KeyZ", { metaKey: true }), { focus: "field", tool: "select" }), null);

    assert.strictEqual(id(press("y", "KeyY", { metaKey: true }), { focus: "other", tool: "select" }), "redo");

    assert.strictEqual(id(press("z", "KeyZ", { ctrlKey: true }), onCanvas("select")), null);

    assert.strictEqual(id(press("v", "KeyV"), onCanvas("node")), "toolSelect");

    assert.strictEqual(id(press("v", "KeyV", { metaKey: true }), onCanvas("node")), null);

    assert.strictEqual(id(press("?", "Slash", { shiftKey: true }), onCanvas("node")), "showShortcuts");

    assert.strictEqual(id(press("Shift", "ShiftLeft", { shiftKey: true }), onCanvas("node")), null);
  });

  it("on other platforms Mod is Ctrl", () => {
    const registry = createShortcuts({ bindings, platform: "other" });

    registry.register("undo", () => {});

    assert.strictEqual(registry.resolve(press("z", "KeyZ", { ctrlKey: true }), onCanvas("select"))?.id, "undo");

    assert.strictEqual(registry.resolve(press("z", "KeyZ", { metaKey: true }), onCanvas("select")), null);
  });

  it("problems: conflict in overlapping contexts, not in exclusive ones", () => {
    const fine = createShortcuts({ bindings: { deleteSelection: ["Delete"], deleteNode: ["Delete"] }, platform: "mac" });

    assert.deepStrictEqual(fine.problems(), []);

    const clash = createShortcuts({ bindings: { toolSelect: ["V"], deleteNode: ["V"], undo: ["Mod+Z"], selectAll: ["Mod+Z"] }, platform: "mac" });

    assert.strictEqual(clash.problems().length, 2);

    assert.match(clash.problems()[0], /V is given to both >toolSelect< and >deleteNode</);

    assert.match(clash.problems()[1], /⌘Z is given to both >undo< and >selectAll</);
  });

  it("problems: keys of the browser, unknown action, bad syntax", () => {
    const registry = createShortcuts({ bindings: { duplicate: ["Mod+W", "Mod+D"], nope: ["X"], group: ["Mod+Banana"] }, platform: "mac" });

    const problems = registry.problems();

    assert.strictEqual(problems.length, 3);

    assert.ok(problems.some((problem) => />nope<, which is not an action/.test(problem)));

    assert.ok(problems.some((problem) => />duplicate<: ⌘W belongs to the browser/.test(problem)));

    assert.ok(problems.some((problem) => />group<: >Mod\+Banana<: >Banana< is not a key/.test(problem)));

    // the good key of the same action still works
    registry.register("duplicate", () => {});

    assert.strictEqual(registry.resolve(press("d", "KeyD", { metaKey: true }), onCanvas("select"))?.id, "duplicate");

    assert.strictEqual(registry.resolve(press("w", "KeyW", { metaKey: true }), onCanvas("select")), null);
  });

  it("sections: active contexts first, the tool on top", () => {
    const registry = createShortcuts({ bindings, platform: "mac" });

    for (const id of ["undo", "toolSelect", "deleteSelection", "deleteNode"]) {
      registry.register(id, () => {});
    }

    const order = (state: State): string[] => registry.sections(state).map((section) => `${section.context}:${section.active}`);

    assert.deepStrictEqual(order(onCanvas("node")), ["node:true", "canvas:true", "everywhere:true", "select:false"]);

    assert.deepStrictEqual(order(onCanvas("select")), ["select:true", "canvas:true", "everywhere:true", "node:false"]);

    assert.deepStrictEqual(order({ focus: "ace", tool: "node" }), ["everywhere:true", "canvas:false", "select:false", "node:false"]);
  });

  it("sections: filter by text and by pressed keys", () => {
    const registry = createShortcuts({ bindings, platform: "mac" });

    for (const id of ["undo", "redo", "toolSelect", "deleteSelection", "deleteNode"]) {
      registry.register(id, () => {});
    }

    const found = (filter: { text?: string; combo?: ReturnType<typeof parseKeys> }): string[] =>
      registry
        .sections(onCanvas("select"), filter)
        .flatMap((section) => section.entries)
        .map((entry) => entry.id);

    assert.deepStrictEqual(found({ text: "delete" }), ["deleteSelection", "deleteNode"]);

    assert.deepStrictEqual(found({ text: "command" }), ["undo", "redo"]);

    assert.deepStrictEqual(found({ combo: parseKeys("Mod+Y", "mac") }), ["redo"]);

    assert.deepStrictEqual(found({ combo: parseKeys("Mod+K", "mac") }), []);
  });

  it("listeners hear about register and unregister", () => {
    const registry = createShortcuts({ bindings, platform: "mac" });

    let calls = 0;

    registry.subscribe(() => {
      calls += 1;
    });

    const remove = registry.register("undo", () => {});

    remove();

    assert.strictEqual(calls, 2);
  });
});

describe("shortcuts.lib.test.ts: rules of the project", () => {
  it("shipped config.json: every binding is fine on both platforms", async () => {
    const text = await fs.readFile(path.join(root, "config.json"), "utf8");

    const config = validateConfig(JSON.parse(text));

    for (const platform of ["mac", "other"] as const) {
      assert.deepStrictEqual(createShortcuts({ bindings: config.shortcuts, platform }).problems(), []);
    }
  });

  it("every action of the catalog has keys in config.json or is a gesture", async () => {
    const text = await fs.readFile(path.join(root, "config.json"), "utf8");

    const config = validateConfig(JSON.parse(text));

    for (const [id, definition] of Object.entries(catalog)) {
      const keys = config.shortcuts[id] || [];

      assert.ok(definition.gesture !== undefined || keys.length > 0, `>${id}< has no keys in config.json`);

      assert.ok(definition.gesture === undefined || keys.length === 0, `>${id}< is a gesture, keys in config.json do nothing`);
    }
  });

  it("no module except shortcuts.lib.ts listens to keydown", async () => {
    const files = await fs.readdir(root);

    // copies of code from outside of the project are not ours to change
    const foreign = ["vanilla-tabs.ts", "gitignore.ts", "modal.ts", "toast.ts"];

    const offenders: string[] = [];

    for (const file of files) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts") || file.endsWith(".e2e.ts") || file === "shortcuts.lib.ts" || foreign.includes(file)) {
        continue;
      }

      const content = await fs.readFile(path.join(root, file), "utf8");

      if (/addEventListener\(\s*["'`]key(down|up|press)["'`]/.test(content)) {
        offenders.push(file);
      }
    }

    assert.deepStrictEqual(offenders, []);
  });
});
