/**
 * Layers panel: the document as a tree of its elements (PLAN.md section 4.10).
 *
 * Why it exists: not everything can be reached on the canvas.
 *   T1  a shape completely covered by another cannot be clicked
 *   T2  a click hits a child, the user wants its group (or the other way round): nesting is invisible
 *   T3  things with no visible body cannot be clicked at all: an empty group, fill="none" without stroke,
 *       gradients and clip paths in <defs>
 *   T4  drawing order can be changed only blindly, one step at a time
 *   T5  renaming an id by hand in the text breaks everything pointing to it (url(#id), href="#id")
 *
 * Rows are bound to the live elements and rebuilt from the live tree on every change, so the panel
 * cannot disagree with the document.
 *
 * Saved in the SVG: order of elements (drag a row), ids (rename).
 * NOT saved, editor only: hide (eye) and lock. They never touch an attribute of the element: hiding is done
 * by a style sheet of the editor inside of the shadow root, addressed by position.
 *
 * Two layers:
 *   pure core  - labels, rows to show, validation of a move, validation of an id, rewriting of references
 *                to a renamed id. Works on a plain description of nodes. Tested in node (tree.lib.test.ts)
 *   controller - mountTree(): renders the rows, selection, expand / collapse, drag to reorder, rename,
 *                eye and lock. Tested by tree.e2e.ts
 *
 * Usage:
 *
 *   const tree = mountTree(host, { root: doc.root, shadow: doc.shadow, commit, selected, select, order: "topFirst" });
 *   tree.render();          // after the document or the selection changed
 *   tree.isLocked(element)  // for the canvas: a locked element ignores clicks
 */

export type Desc = { tag: string; attributes: Record<string, string>; children: Desc[]; text?: string };

export type Order = "topFirst" | "fileOrder";

// where a dragged element lands, in terms of the FILE: before / after the target, or as its last child
export type Where = "before" | "after" | "inside";

// path of child indexes from the root: [] is the root, [2, 0] the first child of its third child
export type Path = number[];

export type Row = { path: Path; depth: number; tag: string; id: string | null; label: string; container: boolean; expanded: boolean; definition: boolean };

// elements which hold other objects of the drawing
const containers = ["svg", "g", "a", "switch"];

// content of these is never drawn where it stands: listed apart, as "Definitions"
const definitions = ["defs", "linearGradient", "radialGradient", "pattern", "clipPath", "mask", "marker", "symbol", "filter", "style", "title", "desc", "metadata"];

export function isContainer(tag: string): boolean {
  return containers.includes(tag);
}

export function isDefinition(tag: string): boolean {
  return definitions.includes(tag);
}

function short(value: string | undefined): string {
  const number = Number(value);

  return value === undefined || !Number.isFinite(number) ? value || "?" : String(Math.round(number * 100) / 100);
}

/**
 * What a row says when the element has no id: the tag and the one thing which tells it from its siblings.
 */
export function hintFor(node: Desc): string {
  const a = node.attributes;

  if (node.tag === "path") {
    const anchors = ((a.d || "").match(/[MLHVCSQTAmlhvcsqta]/g) || []).length;

    return `path · ${anchors} ${anchors === 1 ? "anchor" : "anchors"}`;
  }

  if (node.tag === "rect" || node.tag === "image" || node.tag === "foreignObject") {
    return `${node.tag} ${short(a.width)}×${short(a.height)}`;
  }

  if (node.tag === "circle") {
    return `circle r ${short(a.r)}`;
  }

  if (node.tag === "ellipse") {
    return `ellipse ${short(a.rx)}×${short(a.ry)}`;
  }

  if (node.tag === "text") {
    const text = (node.text || "").trim().replace(/\s+/g, " ");

    return text === "" ? "text" : `text "${text.length > 16 ? `${text.slice(0, 16)}…` : text}"`;
  }

  if (node.tag === "use") {
    return `use ${a.href || a["xlink:href"] || "?"}`;
  }

  if (isContainer(node.tag)) {
    return `${node.tag} · ${node.children.length} ${node.children.length === 1 ? "child" : "children"}`;
  }

  return node.tag;
}

export function labelFor(node: Desc): string {
  const id = (node.attributes.id || "").trim();

  return id === "" ? hintFor(node) : id;
}

export function nodeAt(root: Desc, path: Path): Desc | null {
  let current: Desc | undefined = root;

  for (const index of path) {
    current = current === undefined ? undefined : current.children[index];
  }

  return current === undefined ? null : current;
}

const key = (path: Path): string => path.join(".");

/**
 * The rows to show, top to bottom. The root itself is not a row.
 *   objects:     children of the root which are drawn, in the chosen order, a container followed by its
 *                children when it is expanded
 *   definitions: everything which is not drawn where it stands (<defs> and its content...), in file order
 * collapsed: keys ("2.0") of containers which are closed. Everything else is open.
 */
export function rowsOf(root: Desc, collapsed: Set<string>, order: Order): { objects: Row[]; definitions: Row[] } {
  const objects: Row[] = [];

  const defs: Row[] = [];

  function walk(node: Desc, path: Path, depth: number, inDefinitions: boolean): void {
    const indexes = node.children.map((_child, index) => index);

    // top of the list = drawn on top = last in the file
    const ordered = order === "topFirst" && !inDefinitions ? [...indexes].reverse() : indexes;

    for (const index of ordered) {
      const child = node.children[index];

      const childPath = [...path, index];

      const definition = inDefinitions || isDefinition(child.tag);

      // the first level of definitions starts at depth 0 of its own list
      const childDepth = definition && !inDefinitions ? 0 : depth;

      const container = child.children.length > 0 && (isContainer(child.tag) || definition);

      const expanded = container && !collapsed.has(key(childPath));

      const row: Row = { path: childPath, depth: childDepth, tag: child.tag, id: (child.attributes.id || "").trim() || null, label: labelFor(child), container, expanded, definition };

      (definition ? defs : objects).push(row);

      if (expanded) {
        walk(child, childPath, childDepth + 1, definition);
      }
    }
  }

  walk(root, [], 0, false);

  return { objects, definitions: defs };
}

function startsWith(path: Path, prefix: Path): boolean {
  return prefix.length <= path.length && prefix.every((index, position) => path[position] === index);
}

/**
 * Why the element at "moving" cannot be put before / after / inside of the element at "target";
 * "" when it can.
 */
export function moveBlocker(root: Desc, moving: Path, target: Path, where: Where): string {
  const node = nodeAt(root, moving);

  const destination = nodeAt(root, target);

  if (node === null || destination === null || moving.length === 0) {
    return "nothing to move";
  }

  if (key(moving) === key(target)) {
    return "it is the same element";
  }

  if (startsWith(target, moving)) {
    return "an element cannot be moved into itself";
  }

  if (where === "inside") {
    return isContainer(destination.tag) ? "" : `<${destination.tag}> cannot hold other elements`;
  }

  if (target.length === 0) {
    return "nothing can stand next to the root";
  }

  return "";
}

/**
 * Why the text cannot be the id of an element; "" when it can. others: ids already used in the document.
 */
export function idBlocker(id: string, others: string[]): string {
  if (id === "") {
    return "";
  }

  if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(id)) {
    return "an id starts with a letter or _ and holds only letters, digits, _ . -";
  }

  if (others.includes(id)) {
    return `the id "${id}" is already used`;
  }

  return "";
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * New value of an attribute after an id was renamed; the same text when it does not point to the id.
 * Covers url(#old) anywhere in a value (fill, stroke, filter, clip-path, mask, marker-*, style)
 * and href / xlink:href equal to #old.
 */
export function rewriteAttribute(name: string, value: string, oldId: string, newId: string): string {
  if ((name === "href" || name === "xlink:href") && value.trim() === `#${oldId}`) {
    return `#${newId}`;
  }

  return value.replace(new RegExp(`url\\(\\s*(["']?)#${escape(oldId)}\\1\\s*\\)`, "g"), (_match, quote: string) => `url(${quote}#${newId}${quote})`);
}

/**
 * Text of a <style> element after an id was renamed: url(#old) inside of declarations and #old in
 * selectors. A colour like #abc inside of a declaration is never taken for an id.
 */
export function rewriteStyleSheet(text: string, oldId: string, newId: string): string {
  const selector = new RegExp(`#${escape(oldId)}(?![A-Za-z0-9_-])`, "g");

  const parts = text.split(/([{}])/);

  return parts
    .map((part, index) => {
      if (part === "{" || part === "}") {
        return part;
      }

      // what stands right before "{" is a selector (also inside of @media, also a nested rule);
      // declarations before it end with the last ";"
      if (parts[index + 1] === "{") {
        const cut = part.lastIndexOf(";") + 1;

        return rewriteAttribute("style", part.slice(0, cut), oldId, newId) + part.slice(cut).replace(selector, `#${newId}`);
      }

      return rewriteAttribute("style", part, oldId, newId);
    })
    .join("");
}

// ---- controller -----------------------------------------------------------------------------------------

export type TreeOptions = {
  root: () => SVGSVGElement | null;
  shadow: () => ShadowRoot;
  // the tree was changed (order, id): text, history and everybody else follow
  commit: () => void;
  selected: () => Element[];
  select: (elements: Element[]) => void;
  order: Order;
  // the row under the mouse: the page marks that element on the canvas
  onHover?: (element: Element | null) => void;
  // an action was refused
  onRefuse?: (reason: string) => void;
  // prefix of data-testid of the pieces. Default "tree"
  testId?: string;
  // kinds of elements offered as chips above the list ("shapes", "text", "opaque"): picking one lists
  // every element of that kind, whatever group it is in, and "select all shown" selects exactly those
  // sealed: the element has no tool (it gets the "opaque" badge, whatever chip it is listed under)
  kinds?: { names: string[]; of: (tag: string) => string; sealed: (element: Element) => boolean };
};

export type Tree = {
  render: () => void;
  isLocked: (element: Element) => boolean;
  isHidden: (element: Element) => boolean;
  // renames an id and everything pointing to it. Returns "" or why not
  rename: (element: Element, id: string) => string;
  // moves an element in the file. Returns "" or why not
  move: (element: Element, target: Element, where: Where) => string;
};

function describe(element: Element): Desc {
  const attributes: Record<string, string> = {};

  for (const attribute of [...element.attributes]) {
    attributes[attribute.name] = attribute.value;
  }

  return { tag: element.localName, attributes, children: [...element.children].map(describe), text: element.children.length === 0 ? element.textContent || "" : "" };
}

function elementAt(root: Element, path: Path): Element | null {
  let current: Element | undefined = root;

  for (const index of path) {
    current = current === undefined ? undefined : current.children[index];
  }

  return current === undefined ? null : current;
}

function pathOf(root: Element, element: Element): Path | null {
  const path: Path = [];

  let current: Element = element;

  while (current !== root) {
    const parent: Element | null = current.parentElement;

    if (parent === null) {
      return null;
    }

    path.unshift([...parent.children].indexOf(current));

    current = parent;
  }

  return path;
}

function make(tag: string, attributes: Record<string, string> = {}, children: (Node | string)[] = []): HTMLElement {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  node.append(...children);

  return node;
}

export function mountTree(host: HTMLElement, options: TreeOptions): Tree {
  const testId = options.testId || "tree";

  // closed containers. By element, so the state survives reordering and text edits (morph keeps elements)
  const collapsed = new WeakSet<Element>();

  const hidden = new Set<Element>();

  const locked = new WeakSet<Element>();

  const sheet = new CSSStyleSheet();

  let adopted: ShadowRoot | null = null;

  let dragged: Element | null = null;

  let renaming: Element | null = null;

  // the chip picked above the list; "all" = the tree as it is
  let kind = "all";

  host.classList.add("tree");

  const refuse = (reason: string): string => {
    if (reason !== "" && options.onRefuse) {
      options.onRefuse(reason);
    }

    return reason;
  };

  /**
   * Hiding without touching the element: a rule of the editor's own style sheet in the shadow root,
   * addressing the element by its position from the top of the shadow tree.
   */
  function applyHidden(): void {
    const shadow = options.shadow();

    if (adopted !== shadow) {
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];

      adopted = shadow;
    }

    const rules: string[] = [];

    for (const element of [...hidden]) {
      if (!element.isConnected) {
        hidden.delete(element);

        continue;
      }

      const steps: string[] = [];

      let current: Element | null = element;

      while (current !== null) {
        const parent: Element | null = current.parentElement;

        const siblings: Element[] = parent === null ? [...shadow.children] : [...parent.children];

        steps.unshift(`:nth-child(${siblings.indexOf(current) + 1})`);

        current = parent;
      }

      rules.push(`:host > ${steps.join(" > ")} { display: none !important; }`);
    }

    sheet.replaceSync(rules.join("\n"));
  }

  function rename(element: Element, id: string): string {
    const root = options.root();

    if (root === null) {
      return "no document";
    }

    const wanted = id.trim();

    const old = element.getAttribute("id") || "";

    if (wanted === old) {
      return "";
    }

    const others = [...root.querySelectorAll("[id]"), root].filter((other) => other !== element).map((other) => other.getAttribute("id") || "");

    const blocker = idBlocker(wanted, others);

    if (blocker !== "") {
      return refuse(blocker);
    }

    if (wanted === "") {
      element.removeAttribute("id");
    } else {
      element.setAttribute("id", wanted);
    }

    // everything pointing to the old id follows in the same step
    if (old !== "" && wanted !== "") {
      for (const other of [root, ...root.querySelectorAll("*")]) {
        for (const attribute of [...other.attributes]) {
          const value = rewriteAttribute(attribute.name, attribute.value, old, wanted);

          if (value !== attribute.value) {
            attribute.value = value;
          }
        }

        if (other.localName === "style" && other.textContent !== null) {
          const text = rewriteStyleSheet(other.textContent, old, wanted);

          if (text !== other.textContent) {
            other.textContent = text;
          }
        }
      }
    }

    options.commit();

    return "";
  }

  function move(element: Element, target: Element, where: Where): string {
    const root = options.root();

    const from = root === null ? null : pathOf(root, element);

    const to = root === null ? null : pathOf(root, target);

    if (root === null || from === null || to === null) {
      return refuse("nothing to move");
    }

    const blocker = moveBlocker(describe(root), from, to, where);

    if (blocker !== "") {
      return refuse(blocker);
    }

    if (where === "inside") {
      target.append(element);
    } else if (where === "before") {
      target.before(element);
    } else {
      target.after(element);
    }

    options.commit();

    return "";
  }

  function rowElement(root: Element, row: Row, selected: Element[]): HTMLElement {
    const element = elementAt(root, row.path) as Element;

    const name = row.id || row.path.join("-");

    const attributes: Record<string, string> = {
      class: "tree-row",
      role: "treeitem",
      draggable: "true",
      "data-testid": `${testId}-row-${name}`,
      "data-path": row.path.join("."),
      "data-tag": row.tag,
      "data-depth": String(row.depth),
      "data-selected": String(selected.includes(element)),
      "data-hidden": String(hidden.has(element)),
      "data-locked": String(locked.has(element)),
      style: `padding-left: ${8 + row.depth * 14}px`,
    };

    const toggle = make("button", { type: "button", class: "tree-toggle", "data-testid": `${testId}-toggle-${name}`, "aria-label": row.expanded ? "collapse" : "expand" }, [row.container ? (row.expanded ? "▾" : "▸") : ""]);

    toggle.toggleAttribute("disabled", !row.container);

    toggle.addEventListener("click", (event) => {
      event.stopPropagation();

      if (collapsed.has(element)) {
        collapsed.delete(element);
      } else {
        collapsed.add(element);
      }

      render();
    });

    let label: HTMLElement;

    if (renaming === element) {
      const input = make("input", { type: "text", class: "tree-rename", value: row.id || "", "data-testid": `${testId}-rename`, "aria-label": "id of the element" }) as HTMLInputElement;

      const finish = (apply: boolean): void => {
        if (renaming !== element) {
          return;
        }

        renaming = null;

        // a refused or unchanged name leaves the document alone: only the row is drawn again
        if (!apply || rename(element, input.value) !== "" || (element.getAttribute("id") || "") === (row.id || "")) {
          render();
        }
      };

      input.addEventListener("change", () => finish(true));

      input.addEventListener("blur", () => finish(false));

      input.addEventListener("click", (event) => event.stopPropagation());

      label = input;

      window.setTimeout(() => {
        input.focus();

        input.select();
      }, 0);
    } else {
      label = make("span", { class: "tree-label", "data-testid": `${testId}-label-${name}` }, [row.label]);

      label.classList.toggle("tree-label-id", row.id !== null);

      label.addEventListener("dblclick", (event) => {
        event.stopPropagation();

        renaming = element;

        render();
      });
    }

    const buttons: HTMLElement[] = [];

    if (isContainer(row.tag) && row.container && !row.definition) {
      const all = make("button", { type: "button", class: "tree-button", "data-testid": `${testId}-children-${name}`, "aria-label": "select everything in this group" }, ["all"]);

      all.addEventListener("click", (event) => {
        event.stopPropagation();

        options.select([...element.children].filter((child) => !isDefinition(child.localName) && !locked.has(child)));
      });

      buttons.push(all);
    }

    if (!row.definition) {
      const eye = make("button", { type: "button", class: "tree-button", "data-testid": `${testId}-eye-${name}`, "aria-pressed": String(hidden.has(element)), "aria-label": "hide while working, not saved" }, [hidden.has(element) ? "hidden" : "hide"]);

      eye.addEventListener("click", (event) => {
        event.stopPropagation();

        if (hidden.has(element)) {
          hidden.delete(element);
        } else {
          hidden.add(element);
        }

        render();
      });

      const lock = make("button", { type: "button", class: "tree-button", "data-testid": `${testId}-lock-${name}`, "aria-pressed": String(locked.has(element)), "aria-label": "lock while working, not saved" }, [locked.has(element) ? "locked" : "lock"]);

      lock.addEventListener("click", (event) => {
        event.stopPropagation();

        if (locked.has(element)) {
          locked.delete(element);
        } else {
          locked.add(element);

          // what is locked is not worked on
          options.select(options.selected().filter((other) => other !== element));
        }

        render();
      });

      buttons.push(eye, lock);
    }

    const badges: HTMLElement[] = [];

    if (options.kinds !== undefined && options.kinds.sealed(element)) {
      attributes["data-kind"] = "opaque";

      badges.push(make("span", { class: "tree-badge", "data-testid": `${testId}-opaque-${name}` }, ["opaque"]));
    }

    const item = make("li", attributes, [toggle, make("span", { class: "tree-tag" }, [row.id === null ? "" : row.tag]), label, ...badges, make("span", { class: "tree-spacer" }), ...buttons]);

    item.addEventListener("click", (event) => {
      const current = options.selected();

      if (event.shiftKey || event.metaKey || event.ctrlKey) {
        options.select(current.includes(element) ? current.filter((other) => other !== element) : [...current, element]);
      } else {
        options.select([element]);
      }
    });

    item.addEventListener("mouseenter", () => {
      if (options.onHover) {
        options.onHover(element);
      }
    });

    item.addEventListener("mouseleave", () => {
      if (options.onHover) {
        options.onHover(null);
      }
    });

    // ---- drag a row onto another: before / after it, or into a group ---------------------------------
    item.addEventListener("dragstart", (event) => {
      dragged = element;

      if (event.dataTransfer !== null) {
        event.dataTransfer.effectAllowed = "move";

        event.dataTransfer.setData("text/plain", row.label);
      }
    });

    item.addEventListener("dragend", () => {
      dragged = null;
    });

    // where the pointer is on the row: upper part, lower part, or the middle of a group
    const zone = (event: DragEvent): "above" | "below" | "inside" => {
      const box = item.getBoundingClientRect();

      const part = (event.clientY - box.top) / box.height;

      if (isContainer(row.tag) && !row.definition && part > 0.3 && part < 0.7) {
        return "inside";
      }

      return part < 0.5 ? "above" : "below";
    };

    item.addEventListener("dragover", (event) => {
      if (dragged === null || dragged === element) {
        return;
      }

      event.preventDefault();

      item.setAttribute("data-drop", zone(event));
    });

    item.addEventListener("dragleave", () => item.removeAttribute("data-drop"));

    item.addEventListener("drop", (event) => {
      event.preventDefault();

      item.removeAttribute("data-drop");

      const moving = dragged;

      dragged = null;

      if (moving === null || moving === element) {
        return;
      }

      const place = zone(event);

      // above in the list is later in the file when the top of the list is the top of the drawing
      const flipped = options.order === "topFirst" && !row.definition;

      const where: Where = place === "inside" ? "inside" : (place === "above") === flipped ? "after" : "before";

      move(moving, element, where);
    });

    return item;
  }

  function render(): void {
    const root = options.root();

    if (root === null) {
      host.replaceChildren(make("p", { class: "tree-empty", "data-testid": `${testId}-empty` }, ["No document."]));

      return;
    }

    applyHidden();

    const description = describe(root);

    const closed = new Set<string>();

    for (const element of root.querySelectorAll("*")) {
      if (collapsed.has(element)) {
        closed.add((pathOf(root, element) as Path).join("."));
      }
    }

    // a kind is picked: every element of that kind, from all groups, as a flat list
    const everything = kind === "all" || options.kinds === undefined ? null : rowsOf(description, new Set(), options.order).objects.filter((row) => (options.kinds as { of: (tag: string) => string }).of(row.tag) === kind);

    const rows = everything === null ? rowsOf(description, closed, options.order) : { objects: everything.map((row) => ({ ...row, depth: 0, container: false, expanded: false })), definitions: [] };

    const selected = options.selected();

    const chips: HTMLElement[] = [];

    if (options.kinds !== undefined) {
      const buttons = ["all", ...options.kinds.names].map((name) => {
        const chip = make("button", { type: "button", class: "tree-chip", "data-testid": `${testId}-chip-${name}`, "aria-pressed": String(kind === name) }, [name]);

        chip.addEventListener("click", () => {
          kind = name;

          render();
        });

        return chip;
      });

      if (everything !== null) {
        const all = make("button", { type: "button", class: "tree-chip tree-chip-action", "data-testid": `${testId}-select-shown` }, [`select all shown (${everything.length})`]);

        all.addEventListener("click", () => {
          options.select(everything.map((row) => elementAt(root, row.path) as Element).filter((element) => !locked.has(element)));
        });

        buttons.push(all);
      }

      chips.push(make("div", { class: "tree-chips", "data-testid": `${testId}-chips` }, buttons));
    }

    const pieces: HTMLElement[] = [
      ...chips,
      make("p", { class: "tree-note", "data-testid": `${testId}-note` }, ["hide / lock: editor only, not saved in the SVG. Drag a row to reorder, double click a name to change the id."]),
      make(
        "ul",
        { class: "tree-rows", role: "tree", "data-testid": `${testId}-rows` },
        rows.objects.length === 0 ? [make("li", { class: "tree-empty", "data-testid": `${testId}-empty` }, [everything === null ? "Nothing drawn yet." : `No ${kind} in this drawing.`])] : rows.objects.map((row) => rowElement(root, row, selected)),
      ),
    ];

    if (rows.definitions.length > 0) {
      const details = make("details", { class: "tree-definitions", "data-testid": `${testId}-definitions` }, [
        make("summary", {}, [`Definitions (${rows.definitions.filter((row) => row.depth === 0).length})`]),
        make(
          "ul",
          { class: "tree-rows", role: "tree" },
          rows.definitions.map((row) => rowElement(root, row, selected)),
        ),
      ]) as HTMLDetailsElement;

      const before = host.querySelector("details");

      details.open = before !== null && (before as HTMLDetailsElement).open;

      pieces.push(details);
    }

    host.replaceChildren(...pieces);

    const marked = host.querySelector('[data-selected="true"]');

    if (marked !== null && renaming === null) {
      marked.scrollIntoView({ block: "nearest" });
    }
  }

  return {
    render,
    isLocked: (element) => {
      let current: Element | null = element;

      while (current !== null) {
        if (locked.has(current)) {
          return true;
        }

        current = current.parentElement;
      }

      return false;
    },
    isHidden: (element) => hidden.has(element),
    rename,
    move,
  };
}
