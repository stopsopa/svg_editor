/**
 * Shortcuts: the one list of keyboard shortcuts of the editor (PLAN.md section 6).
 *
 * Why it exists: a shortcut handled in one place and described in another drifts apart. Here every shortcut
 * is one entry of a registry, and both things come out of that single list:
 *   1. the keyboard is handled:  key pressed -> entry with those keys, active in the current context -> its run()
 *   2. the Shortcuts tab is drawn: loop over the same entries -> keys + description
 * So the tab cannot show a shortcut which does not work, nor miss one which does.
 *
 * Three parts of one entry live in three places, each written once:
 *   catalog (this file)   what the action is: description, explanation, context, does it override the browser
 *   the config file       which keys trigger it ("shortcuts": { "undo": ["Mod+Z"] }), so any key can be remapped
 *   the module            what it does: registry.register("undo", () => history.undo())
 *
 * No other module adds its own "keydown" listener (checked by shortcuts.lib.test.ts).
 *
 * Two layers:
 *   pure core  - key syntax, translation for the platform, contexts, conflicts, the registry. Tested in node
 *   controller - mountShortcuts(): the only keydown listener; mountShortcutsTab(): the list. Tested by shortcuts.e2e.ts
 *
 * Usage:
 *
 *   const registry = createShortcuts({ bindings: config.shortcuts, platform: detectPlatform(navigator.platform) });
 *   registry.register("undo", () => history.undo());
 *   const keys = mountShortcuts(window, registry, { canvas, tool: () => "select" });
 *   const tab = mountShortcutsTab(panel, registry, { state: keys.state });
 *   keys.subscribe(tab.render);
 */

export type Context = "everywhere" | "canvas" | "select" | "node" | "draw" | "text";

export type Platform = "mac" | "other";

// where the keyboard focus is: decides which contexts are active (PLAN.md 6.3, rule 1)
// "text": typing into the box of the text tool, which has its own two shortcuts and no others
export type Focus = "canvas" | "ace" | "field" | "text" | "other";

export type Tool = "select" | "node" | "draw";

export type State = { focus: Focus; tool: Tool };

// one concrete combination of keys, already translated for the platform (Mod is gone)
export type Combo = { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean; key: string };

export type Definition = {
  // short name of the action
  description: string;
  // one sentence: what exactly happens
  explanation: string;
  context: Context;
  // the browser has its own meaning for these keys, suppressed while in the context
  overridesBrowser?: boolean;
  // not a key handler: a mouse gesture with modifiers, or keys handled by browser events (copy / paste).
  // Listed with the shortcuts because it depends on the same keys. Written like keys: "Alt+click anchor"
  gesture?: string;
};

// return false = "nothing to do this time", the key is then left to the browser
export type Run = (event: KeyLike) => void | boolean;

export type Entry = Definition & {
  id: string;
  // as written in the config file
  keys: string[];
  combos: Combo[];
  run: Run | null;
};

// the parts of KeyboardEvent the pure core reads
export type KeyLike = { key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };

export type Section = { context: Context; title: string; active: boolean; entries: Entry[] };

export type Filter = { text?: string; combo?: Combo | null };

export type Shortcuts = {
  platform: Platform;
  // gives the action of a catalog entry; returns function removing it again
  register: (id: string, run?: Run) => () => void;
  // registered entries, in the order of the catalog
  list: () => Entry[];
  // entry which should run for that key press, or null
  resolve: (event: KeyLike, state: State) => Entry | null;
  // what is wrong with the bindings: conflicts, keys the browser never gives away, unknown actions, bad syntax
  problems: () => string[];
  // registered entries grouped by context, active contexts first
  sections: (state: State, filter?: Filter) => Section[];
  subscribe: (listener: () => void) => () => void;
};

/**
 * The initial content of the list (PLAN.md 6.4). Order = order in the tab.
 */
export const catalog: Record<string, Definition> = {
  undo: { context: "everywhere", description: "Undo", explanation: "One shared history for canvas and source. A whole drag or a burst of typing is one step." },
  redo: { context: "everywhere", description: "Redo", explanation: "Re-applies the undone step. Any new edit clears what could be redone." },

  showShortcuts: { context: "canvas", description: "Show shortcuts", explanation: "Opens the Shortcuts tab. In the source editor ? is just a character." },
  toolSelect: { context: "canvas", description: "Select tool", explanation: "Pick, move and transform whole objects." },
  toolNode: { context: "canvas", description: "Node tool", explanation: "Edit anchors and handles of the selected path." },
  toolPen: { context: "canvas", description: "Pen tool", explanation: "Draw a new path point by point." },
  toolText: { context: "canvas", description: "Text tool", explanation: "Click to place text and type." },
  toolRect: { context: "canvas", description: "Rectangle tool", explanation: "Draw a rectangle by dragging." },
  toolEllipse: { context: "canvas", description: "Ellipse tool", explanation: "Draw an ellipse by dragging." },
  toolLine: { context: "canvas", description: "Line tool", explanation: "Draw a line by dragging." },
  stepBack: { context: "canvas", description: "Step back", explanation: "Cancels a drag or a shape being drawn; else leaves node editing or the group; else clears the selection." },
  fitView: { context: "canvas", description: "Fit drawing to view", explanation: "Zoom and pan so the whole frame is visible.", overridesBrowser: true },
  nudgeLeft: { context: "canvas", description: "Nudge left", explanation: "Moves the selection by the small step. The page does not scroll." },
  nudgeRight: { context: "canvas", description: "Nudge right", explanation: "Moves the selection by the small step. The page does not scroll." },
  nudgeUp: { context: "canvas", description: "Nudge up", explanation: "Moves the selection by the small step. The page does not scroll." },
  nudgeDown: { context: "canvas", description: "Nudge down", explanation: "Moves the selection by the small step. The page does not scroll." },
  nudgeBigLeft: { context: "canvas", description: "Big nudge left", explanation: "Moves the selection by the big step." },
  nudgeBigRight: { context: "canvas", description: "Big nudge right", explanation: "Moves the selection by the big step." },
  nudgeBigUp: { context: "canvas", description: "Big nudge up", explanation: "Moves the selection by the big step." },
  nudgeBigDown: { context: "canvas", description: "Big nudge down", explanation: "Moves the selection by the big step." },
  zoomWheel: { context: "canvas", description: "Zoom at cursor", explanation: "Page zoom is suppressed over the canvas only.", overridesBrowser: true, gesture: "Mod+wheel" },
  panWheel: { context: "canvas", description: "Pan", explanation: "The wheel moves the view, the page does not scroll.", overridesBrowser: true, gesture: "wheel" },
  copy: { context: "canvas", description: "Copy", explanation: "Through the clipboard of the system: the selection travels as SVG text.", gesture: "Mod+C" },
  cut: { context: "canvas", description: "Cut", explanation: "Copy, then delete the selection.", gesture: "Mod+X" },
  paste: { context: "canvas", description: "Paste", explanation: "A whole document replaces the current one, a fragment is added to it.", gesture: "Mod+V" },

  selectClick: { context: "select", description: "Select object", explanation: "Replaces the current selection.", gesture: "click" },
  selectToggle: { context: "select", description: "Add / remove from selection", explanation: "Toggles that one object.", gesture: "Shift+click" },
  selectMarquee: { context: "select", description: "Marquee select", explanation: "Selects everything the rectangle touches; with Shift adds to the selection.", gesture: "drag on empty canvas" },
  selectInside: { context: "select", description: "Go inside", explanation: "On a group: enter it. On a path: switch to the node tool.", gesture: "double click" },
  selectAll: { context: "select", description: "Select all", explanation: "All objects of the current group level, not the text of the page.", overridesBrowser: true },
  duplicate: { context: "select", description: "Duplicate", explanation: "The copy is placed slightly offset and becomes the selection.", overridesBrowser: true },
  group: { context: "select", description: "Group", explanation: "Wraps the selection in a group.", overridesBrowser: true },
  ungroup: { context: "select", description: "Ungroup", explanation: "Removes the group, its transform is pushed to the children.", overridesBrowser: true },
  bringForward: { context: "select", description: "Bring forward", explanation: "Moves the object one step up in drawing order.", overridesBrowser: true },
  sendBackward: { context: "select", description: "Send backward", explanation: "Moves the object one step down in drawing order.", overridesBrowser: true },
  deleteSelection: { context: "select", description: "Delete selection", explanation: "Removes the selected objects." },
  selectConstrain: { context: "select", description: "Constrain", explanation: "Move along 45 degree steps; while scaling keeps proportions.", gesture: "Shift+drag" },

  nodeSelect: { context: "node", description: "Select anchor", explanation: "With Shift adds to the selection.", gesture: "click" },
  nodeMove: { context: "node", description: "Move anchor or handle", explanation: "The handle of a symmetric or smooth anchor moves its partner by the rule.", gesture: "drag" },
  nodeInsert: { context: "node", description: "Add anchor", explanation: "The shape stays the same, a new anchor appears under the cursor.", gesture: "double click segment" },
  deleteNode: { context: "node", description: "Delete anchor / handle", explanation: "A selected anchor is removed; a selected handle is removed and its side becomes straight." },
  nodeDeleteClick: { context: "node", description: "Delete anchor", explanation: "Mouse way of deleting an anchor.", gesture: "Alt+click anchor" },
  nodeToggleSharp: { context: "node", description: "Toggle sharp / curved", explanation: "No handles, or symmetric handles.", gesture: "double click anchor" },
  nodeSymmetric: { context: "node", description: "Node type: symmetric", explanation: "Applied to all selected anchors; handles are repositioned to match the type." },
  nodeSmooth: { context: "node", description: "Node type: smooth", explanation: "Applied to all selected anchors; handles are repositioned to match the type." },
  nodeCorner: { context: "node", description: "Node type: corner", explanation: "Applied to all selected anchors; handles move independently." },
  nodeBreak: { context: "node", description: "Move one handle alone", explanation: "Breaks the link, the anchor becomes a corner.", gesture: "Alt+drag handle" },
  nodePull: { context: "node", description: "Pull out a missing handle", explanation: "For an anchor with a straight side.", gesture: "Alt+drag from anchor" },
  nodeConstrain: { context: "node", description: "Constrain to 45 degree steps", explanation: "The angle is measured on screen.", gesture: "Shift+drag" },
  selectAllNodes: { context: "node", description: "Select all anchors", explanation: "All anchors of the edited path.", overridesBrowser: true },

  penCorner: { context: "draw", description: "Add corner anchor", explanation: "Pen: straight segment to the new point.", gesture: "click" },
  penCurve: { context: "draw", description: "Add curved anchor", explanation: "Pen: the drag pulls symmetric handles out.", gesture: "click + drag" },
  penClose: { context: "draw", description: "Close the path", explanation: "Pen: click the first anchor.", gesture: "click first anchor" },
  penFinish: { context: "draw", description: "Finish path open", explanation: "Pen: ends drawing without closing." },
  penBackspace: { context: "draw", description: "Remove last anchor", explanation: "Pen: step back one point while drawing." },
  drawConstrain: { context: "draw", description: "Constrain", explanation: "Square, circle, 45 degree line; pen: 45 degree steps.", gesture: "Shift+drag" },
  drawCentre: { context: "draw", description: "Draw from centre", explanation: "Rectangle and ellipse grow around the starting point.", gesture: "Alt+drag" },

  textFinish: { context: "text", description: "Finish typing", explanation: "Keeps the text. A click outside of the box does the same; text left empty is removed." },
  textCancel: { context: "text", description: "Cancel typing", explanation: "Drops what was typed in this session: the text is as it was before." },
  textNewLine: { context: "text", description: "New line", explanation: "SVG has no line breaks: every line becomes a piece of its own, moved down.", gesture: "Enter" },
};

export const contextTitles: Record<Context, string> = {
  everywhere: "Everywhere",
  canvas: "Canvas: any tool",
  select: "Select tool: whole objects",
  node: "Node tool: anchors and handles",
  draw: "Draw tools: pen and shapes",
  text: "Text: while typing",
};

const contextOrder: Context[] = ["everywhere", "canvas", "select", "node", "draw", "text"];

const modifierNames = ["Mod", "Ctrl", "Alt", "Shift", "Meta"];

// other spellings accepted in the config file -> the one name used inside
const keyAliases: Record<string, string> = {
  escape: "Esc",
  esc: "Esc",
  del: "Delete",
  delete: "Delete",
  backspace: "Backspace",
  enter: "Enter",
  return: "Enter",
  tab: "Tab",
  space: "Space",
  left: "Left",
  arrowleft: "Left",
  right: "Right",
  arrowright: "Right",
  up: "Up",
  arrowup: "Up",
  down: "Down",
  arrowdown: "Down",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  plus: "+",
};

// physical keys whose character depends on Shift / Alt: read from the position of the key
const codeKeys: Record<string, string> = {
  Slash: "/",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Comma: ",",
  Period: ".",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Space: "Space",
};

const keyLabels: Record<string, string> = { Left: "←", Right: "→", Up: "↑", Down: "↓" };

// the browser does not let a page take these (PLAN.md 6.3, rule 3)
const neverBound = ["W", "T", "N", "Q", "R", "L"];

export function detectPlatform(platform: string): Platform {
  return /mac|iphone|ipad/i.test(platform) ? "mac" : "other";
}

function normalizeKey(token: string): string | null {
  if (token.length === 1) {
    return token.toUpperCase();
  }

  const alias = keyAliases[token.toLowerCase()];

  if (alias !== undefined) {
    return alias;
  }

  if (/^F([1-9]|1[0-2])$/i.test(token)) {
    return token.toUpperCase();
  }

  return null;
}

/**
 * "Mod+Shift+Z" -> combination for the platform. Mod is Command on mac, Ctrl elsewhere.
 * Throws Error describing what is wrong with the text.
 */
export function parseKeys(text: string, platform: Platform): Combo {
  const tokens = text.split("+").map((token) => token.trim());

  if (text.trim() === "" || tokens.some((token) => token === "")) {
    throw new Error(`shortcuts: >${text}< is not a key combination (the plus key is written "Plus")`);
  }

  const combo: Combo = { ctrl: false, alt: false, shift: false, meta: false, key: "" };

  const seen = new Set<string>();

  for (const token of tokens.slice(0, -1)) {
    const name = modifierNames.find((modifier) => modifier.toLowerCase() === token.toLowerCase());

    if (name === undefined) {
      throw new Error(`shortcuts: >${text}<: >${token}< is not a modifier (${modifierNames.join(", ")})`);
    }

    if (seen.has(name)) {
      throw new Error(`shortcuts: >${text}<: modifier >${name}< given twice`);
    }

    seen.add(name);

    if (name === "Ctrl" || (name === "Mod" && platform === "other")) {
      combo.ctrl = true;
    } else if (name === "Meta" || name === "Mod") {
      combo.meta = true;
    } else if (name === "Alt") {
      combo.alt = true;
    } else {
      combo.shift = true;
    }
  }

  const last = tokens[tokens.length - 1];

  const key = normalizeKey(last);

  if (key === null || modifierNames.some((modifier) => modifier.toLowerCase() === last.toLowerCase())) {
    throw new Error(`shortcuts: >${text}<: >${last}< is not a key`);
  }

  combo.key = key;

  return combo;
}

/**
 * One string per combination, for comparing.
 */
export function comboId(combo: Combo): string {
  return `${combo.ctrl ? "ctrl+" : ""}${combo.alt ? "alt+" : ""}${combo.shift ? "shift+" : ""}${combo.meta ? "meta+" : ""}${combo.key}`;
}

/**
 * The combinations a key press may be written as in the config file.
 *   - letters and digits are read from the character (so layouts other than qwerty work)
 *   - other keys from their position, because their character changes with Shift and Alt
 *   - a symbol typed with Shift is also offered as itself: Shift+/ is found as "?" too
 * Empty for a press of a modifier alone.
 */
export function eventCombos(event: KeyLike): Combo[] {
  if (["Shift", "Control", "Alt", "Meta", "CapsLock", "Dead", "Process", "Unidentified"].includes(event.key)) {
    return [];
  }

  const modifiers = { ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey };

  let key: string | null = null;

  if (/^[a-z0-9]$/i.test(event.key)) {
    key = event.key.toUpperCase();
  } else if (/^Key[A-Z]$/.test(event.code)) {
    key = event.code.slice(3);
  } else if (/^(Digit|Numpad)[0-9]$/.test(event.code)) {
    key = event.code.slice(-1);
  } else if (event.code in codeKeys) {
    key = codeKeys[event.code];
  } else {
    key = normalizeKey(event.key === " " ? "Space" : event.key);
  }

  const combos: Combo[] = [];

  if (key !== null) {
    combos.push({ ...modifiers, key });
  }

  if (event.key.length === 1 && event.key !== " " && !/^[a-z0-9]$/i.test(event.key) && event.key !== key) {
    combos.push({ ...modifiers, shift: false, key: event.key });
  }

  return combos;
}

/**
 * Keys as shown in the UI: symbols, already for the platform. mac: ⇧⌘Z, elsewhere: ⌃⇧Z
 */
export function formatCombo(combo: Combo, platform: Platform): string {
  const key = keyLabels[combo.key] || combo.key;

  if (platform === "mac") {
    return `${combo.ctrl ? "⌃" : ""}${combo.alt ? "⌥" : ""}${combo.shift ? "⇧" : ""}${combo.meta ? "⌘" : ""}${key}`;
  }

  return `${combo.ctrl ? "⌃" : ""}${combo.alt ? "⌥" : ""}${combo.shift ? "⇧" : ""}${combo.meta ? "Meta+" : ""}${key}`;
}

/**
 * Keys in words, for people who do not know the symbols: "Shift + Command + Z"
 */
export function spellCombo(combo: Combo, platform: Platform): string {
  const words: string[] = [];

  if (combo.ctrl) {
    words.push(platform === "mac" ? "Control" : "Ctrl");
  }

  if (combo.alt) {
    words.push(platform === "mac" ? "Option" : "Alt");
  }

  if (combo.shift) {
    words.push("Shift");
  }

  if (combo.meta) {
    words.push(platform === "mac" ? "Command" : "Meta");
  }

  words.push(combo.key);

  return words.join(" + ");
}

/**
 * A gesture as shown in the UI. "Alt+click anchor" -> "⌥+click anchor", "Mod+C" -> "⌘C", "wheel" -> "wheel"
 */
export function formatGesture(gesture: string, platform: Platform): string {
  const tokens = gesture.split("+").map((token) => token.trim());

  let count = 0;

  while (count < tokens.length - 1 && modifierNames.some((modifier) => modifier.toLowerCase() === tokens[count].toLowerCase())) {
    count += 1;
  }

  const rest = tokens.slice(count).join(" + ");

  if (count === 0) {
    return rest;
  }

  // the part after the modifiers is a key: shown like a shortcut. Else it is a mouse action
  if (tokens.length - count === 1 && normalizeKey(rest) !== null) {
    return formatCombo(parseKeys(gesture, platform), platform);
  }

  const modifiers = formatCombo(parseKeys(`${tokens.slice(0, count).join("+")}+X`, platform), platform).slice(0, -1);

  return `${modifiers}+${rest}`;
}

/**
 * Is a shortcut of that context alive in that state. Nothing fires while typing in a field;
 * in the source editor only "everywhere" does; the rest needs focus on the canvas (PLAN.md 6.2, 6.3).
 */
export function contextActive(context: Context, state: State): boolean {
  if (state.focus === "field") {
    return false;
  }

  // while typing a text every key belongs to the text, except the two which end the typing
  if (state.focus === "text" || context === "text") {
    return state.focus === "text" && context === "text";
  }

  if (context === "everywhere") {
    return true;
  }

  if (state.focus !== "canvas") {
    return false;
  }

  return context === "canvas" || context === state.tool;
}

/**
 * Can two contexts be active at the same moment: the same keys in both would fight.
 */
export function contextsOverlap(a: Context, b: Context): boolean {
  // typing a text shares the keyboard with nothing
  if (a === "text" || b === "text") {
    return a === b;
  }

  if (a === b || a === "everywhere" || b === "everywhere") {
    return true;
  }

  return a === "canvas" || b === "canvas";
}

export function createShortcuts(options: { bindings: Record<string, string[]>; platform: Platform; catalog?: Record<string, Definition> }): Shortcuts {
  const definitions = options.catalog || catalog;

  const platform = options.platform;

  const issues: string[] = [];

  const combosOf = new Map<string, Combo[]>();

  for (const [id, keys] of Object.entries(options.bindings)) {
    if (!(id in definitions)) {
      issues.push(`keys given for >${id}<, which is not an action`);

      continue;
    }

    const combos: Combo[] = [];

    for (const text of keys) {
      try {
        const combo = parseKeys(text, platform);

        const commandOnly = (platform === "mac" ? combo.meta && !combo.ctrl : combo.ctrl && !combo.meta) && !combo.alt && !combo.shift;

        if (commandOnly && neverBound.includes(combo.key)) {
          issues.push(`>${id}<: ${formatCombo(combo, platform)} belongs to the browser and cannot be taken by a page`);
        } else {
          combos.push(combo);
        }
      } catch (error) {
        issues.push(`>${id}<: ${(error as Error).message.replace("shortcuts: ", "")}`);
      }
    }

    combosOf.set(id, combos);
  }

  const bound = [...combosOf.entries()];

  for (const [index, [idA, combosA]] of bound.entries()) {
    for (const [idB, combosB] of bound.slice(index + 1)) {
      if (contextsOverlap(definitions[idA].context, definitions[idB].context)) {
        for (const combo of combosA) {
          if (combosB.some((other) => comboId(other) === comboId(combo))) {
            issues.push(`${formatCombo(combo, platform)} is given to both >${idA}< and >${idB}<, which can be active together`);
          }
        }
      }
    }
  }

  const runs = new Map<string, Run | null>();

  const listeners = new Set<() => void>();

  function notify(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function list(): Entry[] {
    return Object.keys(definitions)
      .filter((id) => runs.has(id))
      .map((id) => ({ ...definitions[id], id, keys: [...(options.bindings[id] || [])], combos: combosOf.get(id) || [], run: runs.get(id) || null }));
  }

  function matches(entry: Entry, filter: Filter): boolean {
    if (filter.combo) {
      const wanted = comboId(filter.combo);

      return entry.combos.some((combo) => comboId(combo) === wanted);
    }

    const text = (filter.text || "").trim().toLowerCase();

    if (text === "") {
      return true;
    }

    const shown = entry.combos.map((combo) => `${formatCombo(combo, platform)} ${spellCombo(combo, platform)}`).join(" ");

    return `${entry.id} ${entry.description} ${entry.explanation} ${shown} ${entry.gesture || ""}`.toLowerCase().includes(text);
  }

  return {
    platform,
    register: (id, run) => {
      if (!(id in definitions)) {
        throw new Error(`shortcuts: >${id}< is not in the catalog of shortcuts`);
      }

      if (runs.has(id)) {
        throw new Error(`shortcuts: >${id}< is registered twice`);
      }

      if (run === undefined && definitions[id].gesture === undefined) {
        throw new Error(`shortcuts: >${id}< needs a function to run, only gestures are registered without one`);
      }

      runs.set(id, run || null);

      notify();

      return () => {
        runs.delete(id);

        notify();
      };
    },
    list,
    resolve: (event, state) => {
      const pressed = eventCombos(event).map(comboId);

      if (pressed.length === 0) {
        return null;
      }

      for (const entry of list()) {
        if (entry.run !== null && contextActive(entry.context, state) && entry.combos.some((combo) => pressed.includes(comboId(combo)))) {
          return entry;
        }
      }

      return null;
    },
    problems: () => [...issues],
    sections: (state, filter = {}) => {
      const entries = list().filter((entry) => matches(entry, filter));

      const sections = contextOrder.map((context) => ({
        context,
        title: contextTitles[context],
        active: contextActive(context, state),
        entries: entries.filter((entry) => entry.context === context),
      }));

      // active first: the tool on top, then the canvas, then everywhere. The sort is stable for the rest
      const rank = (section: Section): number => {
        if (!section.active) {
          return 3;
        }

        return section.context === "everywhere" ? 2 : section.context === "canvas" ? 1 : 0;
      };

      return sections.filter((section) => section.entries.length > 0).sort((a, b) => rank(a) - rank(b));
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}

// ---- controller -----------------------------------------------------------------------------------------

export type Keys = {
  state: () => State;
  // called after the focus or the tool changed
  subscribe: (listener: () => void) => () => void;
  // the tool changed: tell the listeners
  refresh: () => void;
  destroy: () => void;
};

export type KeysOptions = {
  canvas: Element;
  tool: () => Tool;
  // after a shortcut ran (for logs and tests)
  onFire?: (entry: Entry, event: KeyboardEvent) => void;
};

/**
 * Where the focus is, from the element holding it.
 */
export function focusOf(target: Element | null, canvas: Element): Focus {
  if (target === null) {
    return "other";
  }

  if (target.closest("[data-text-input]") !== null) {
    return "text";
  }

  if (target.closest("ace-editor") !== null) {
    return "ace";
  }

  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null) {
    return "field";
  }

  return canvas.contains(target) ? "canvas" : "other";
}

/**
 * The only keydown listener of the editor. It listens in the capture phase: a key which is a shortcut
 * is taken before the element under the focus (the source editor included) sees it, so nothing runs twice.
 * A key which is not a shortcut in the current state is left alone completely.
 */
export function mountShortcuts(target: Window | HTMLElement, registry: Shortcuts, options: KeysOptions): Keys {
  const listeners = new Set<() => void>();

  let focus: Focus = focusOf(document.activeElement, options.canvas);

  const state = (): State => ({ focus, tool: options.tool() });

  function notify(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function onKey(event: Event): void {
    const key = event as KeyboardEvent;

    if (key.isComposing) {
      return;
    }

    const entry = registry.resolve(key, { focus: focusOf(key.target as Element | null, options.canvas), tool: options.tool() });

    if (entry === null || entry.run === null) {
      return;
    }

    if (entry.run(key) === false) {
      return;
    }

    key.preventDefault();

    key.stopPropagation();

    if (options.onFire) {
      options.onFire(entry, key);
    }
  }

  function onFocus(event: Event): void {
    const element = event.target as Element | null;

    // looking at the list of shortcuts is not leaving the place the shortcuts are listed for
    if (element !== null && element.closest("[data-shortcuts-tab]") !== null) {
      return;
    }

    const next = focusOf(element, options.canvas);

    if (next !== focus) {
      focus = next;

      notify();
    }
  }

  function onBlur(event: Event): void {
    if ((event as FocusEvent).relatedTarget === null && focus !== "other") {
      focus = "other";

      notify();
    }
  }

  target.addEventListener("keydown", onKey, true);

  document.addEventListener("focusin", onFocus);

  document.addEventListener("focusout", onBlur);

  return {
    state,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    refresh: notify,
    destroy: () => {
      target.removeEventListener("keydown", onKey, true);

      document.removeEventListener("focusin", onFocus);

      document.removeEventListener("focusout", onBlur);
    },
  };
}

function make(tag: string, attributes: Record<string, string> = {}, children: (Node | string)[] = []): HTMLElement {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  node.append(...children);

  return node;
}

export type TabOptions = {
  state: () => State;
  // prefix of data-testid of the pieces: rows are `${testId}-row-${id}`
  testId?: string;
  // show only these contexts (a case study page lists the shortcuts of its module)
  contexts?: Context[];
};

function noteFor(state: State): string {
  if (state.focus === "ace") {
    return "Typing in the source: only undo and redo are active.";
  }

  if (state.focus === "field") {
    return "Typing in a field: shortcuts are off, keys go to the field.";
  }

  if (state.focus === "text") {
    return "Typing a text: keys go to the text, except the ones which end the typing.";
  }

  if (state.focus === "canvas") {
    return `Focus on the canvas, ${state.tool} tool: its shortcuts are on top.`;
  }

  return "Click the canvas to use its shortcuts. Undo and redo work everywhere.";
}

/**
 * The list of shortcuts, drawn from the registry: sections per context (active ones on top and marked),
 * keys in symbols of the platform, a filter by name or by pressing a combination.
 */
export function mountShortcutsTab(host: HTMLElement, registry: Shortcuts, options: TabOptions): { render: () => void } {
  const testId = options.testId || "shortcut";

  const filter: Filter = { text: "", combo: null };

  host.setAttribute("data-shortcuts-tab", "");

  host.classList.add("shortcuts");

  const note = make("p", { class: "shortcuts-note", "data-testid": `${testId}-note` });

  const inputId = `${testId}-filter-input`;

  const input = make("input", { type: "text", id: inputId, placeholder: " ", autocomplete: "off", "data-testid": `${testId}-filter` }) as HTMLInputElement;

  const form = make("form", { class: "gcp-css shortcuts-filter" }, [
    make("div", { class: "input-wrapper" }, [input, make("label", { for: inputId }, ["Find by name, or press a combination"])]),
  ]);

  const body = make("div", { class: "shortcuts-list", "data-testid": `${testId}-list` });

  host.replaceChildren(note, form, body);

  function render(): void {
    const state = options.state();

    host.setAttribute("data-focus", state.focus);

    host.setAttribute("data-tool", state.tool);

    note.textContent = noteFor(state);

    const sections = registry.sections(state, filter).filter((section) => options.contexts === undefined || options.contexts.includes(section.context));

    if (sections.length === 0) {
      body.replaceChildren(make("p", { class: "shortcuts-empty", "data-testid": `${testId}-empty` }, ["Nothing is bound to that."]));

      return;
    }

    body.replaceChildren(
      ...sections.map((section) => {
        const rows = section.entries.map((entry) => {
          const keys: (Node | string)[] = [];

          for (const combo of entry.combos) {
            keys.push(make("kbd", { "aria-label": spellCombo(combo, registry.platform) }, [formatCombo(combo, registry.platform)]));
          }

          if (entry.gesture !== undefined) {
            keys.push(make("span", { class: "shortcuts-gesture" }, [formatGesture(entry.gesture, registry.platform)]));
          }

          const action: (Node | string)[] = [entry.description];

          if (entry.overridesBrowser) {
            action.push(make("span", { class: "shortcuts-badge", "data-testid": `${testId}-overrides-${entry.id}` }, ["overrides browser"]));
          }

          return make(
            "tr",
            {
              "data-testid": `${testId}-row-${entry.id}`,
              "data-id": entry.id,
              "data-context": entry.context,
              "data-keys": entry.keys.join(" "),
              "data-kind": entry.run === null ? "gesture" : "keys",
            },
            [make("td", { class: "shortcuts-keys" }, keys), make("td", {}, [make("div", { class: "shortcuts-action" }, action), make("div", { class: "shortcuts-explanation" }, [entry.explanation])])],
          );
        });

        const heading: (Node | string)[] = [section.title];

        if (section.active) {
          heading.push(make("span", { class: "shortcuts-active" }, ["active"]));
        }

        return make("section", { class: "shortcuts-section", "data-testid": `${testId}-section-${section.context}`, "data-context": section.context, "data-active": String(section.active) }, [
          make("h3", {}, heading),
          make("table", {}, [make("tbody", {}, rows)]),
        ]);
      }),
    );
  }

  input.addEventListener("input", () => {
    filter.text = input.value;

    filter.combo = null;

    render();
  });

  // a combination pressed in the filter is the question "what is this bound to"
  input.addEventListener("keydown", (event) => {
    const combos = eventCombos(event);

    if (combos.length === 0 || !(event.ctrlKey || event.metaKey || event.altKey)) {
      return;
    }

    event.preventDefault();

    event.stopPropagation();

    filter.combo = combos[0];

    filter.text = "";

    input.value = formatCombo(combos[0], registry.platform);

    input.setAttribute("data-combo", comboId(combos[0]));

    render();
  });

  form.addEventListener("submit", (event) => event.preventDefault());

  registry.subscribe(render);

  render();

  return { render };
}
