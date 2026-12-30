/**
 * Text tool: creating and editing <text> on the canvas (PLAN.md section 4.15).
 *
 * What makes svg text awkward:
 *   - x / y is the position of the baseline of the first character, not the corner of a box
 *   - there is no line wrapping: several lines exist only as separate <tspan> pieces, each moved down
 *   - the browser gives no way to type into svg text: the editor provides a box to type in, attached to
 *     the text, and updates the real text on every keystroke, so what is seen is the true rendering
 *   - letters are drawn with whatever font the viewer's machine has
 *
 * Simple and complex text. Text made here is always simple: plain characters, optionally in lines.
 * Pasted files hold much more: every letter placed separately (x="1 5 9", rotate), text on a curve
 * (<textPath>), words of different styles in one line. Rewriting that from a box would silently flatten
 * it, so such text is not opened: it stays a sealed box, and "simplify text" is an explicit one-way action.
 *
 * What goes wrong (gallery of text.html; ids as in the plan):
 *   X1  typed <, & and " break the xml or are read as markup
 *   X2  leading, trailing and double spaces vanish
 *   X3  Enter does nothing useful: svg has no line breaks
 *   X4  editing complex text flattens its layout
 *   X5  the box to type in appears away from the text (zoom, rotated group)
 *   X6  changing the alignment makes the text jump
 *   X7  empty <text> elements are left behind
 *   X8  half typed characters of input methods are committed too early
 *   X9  every keystroke becomes a step of history
 *
 * Two layers:
 *   pure core  - lines <-> description of <text> / <tspan> nodes, classifyText, the whitespace rule, the
 *                new x for another alignment. Tested in node (text.lib.test.ts)
 *   controller - mountTextTool(): click to create, the box to type in, live update, keep / cancel.
 *                mountTextPanel(): font, size, weight, style, alignment. Tested by text.e2e.ts
 *
 * Usage:
 *
 *   const tool = mountTextTool(canvas, { parent, create, pick, commit, enabled, lineHeight, precision, testId: "text" });
 *   tool.edit(element);   tool.finish();   tool.cancel();   tool.editing()
 */
import { precisionOf, screenMatrix, screenToLocalPoint } from "./coords.lib.ts";
import { formatNumber } from "./geometry.lib.ts";
import { resolveProp, resetProp, writeProp } from "./styleprop.lib.ts";

// a plain description of an element, as the pure core sees it
export type TextDesc = { tag: string; attributes: Record<string, string>; children: (TextDesc | string)[] };

export type Anchor = "start" | "middle" | "end";

const number = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?(px)?$/;

/**
 * Can the tool edit this text without losing anything? "" when it is simple, else what makes it complex (X4).
 * Simple: one position, plain characters, optionally split into lines which are <tspan x dy> pieces.
 */
export function complexity(text: TextDesc): string {
  if (text.tag !== "text") {
    return `<${text.tag}> is not a text`;
  }

  for (const name of ["x", "y"]) {
    const value = (text.attributes[name] || "0").trim();

    if (!number.test(value)) {
      return `${name}="${value}" places letters one by one`;
    }
  }

  for (const name of ["dx", "dy", "rotate", "textLength"]) {
    if (name in text.attributes) {
      return `it has ${name}`;
    }
  }

  const elements = text.children.filter((child): child is TextDesc => typeof child !== "string");

  const loose = text.children.filter((child): child is string => typeof child === "string").some((child) => child.trim() !== "");

  if (elements.length === 0) {
    return "";
  }

  if (loose) {
    return "words of different styles stand in one line";
  }

  for (const child of elements) {
    if (child.tag !== "tspan") {
      return `it holds <${child.tag}>`;
    }

    if (child.children.some((inner) => typeof inner !== "string")) {
      return "pieces are nested in pieces";
    }

    for (const name of Object.keys(child.attributes)) {
      if (name !== "x" && name !== "dy") {
        return `a piece of it has ${name}`;
      }
    }

    // a line starts where the text starts, moved down
    if ((child.attributes.x || text.attributes.x || "0").trim() !== (text.attributes.x || "0").trim()) {
      return "its pieces start at different places";
    }

    if (!/^[+-]?(\d+\.?\d*|\.\d+)(em)?$/.test((child.attributes.dy || "0").trim())) {
      return `a piece is moved by dy="${child.attributes.dy}"`;
    }
  }

  return "";
}

export function classifyText(text: TextDesc): "simple" | "complex" {
  return complexity(text) === "" ? "simple" : "complex";
}

/**
 * The lines of a simple text.
 */
export function linesOf(text: TextDesc): string[] {
  const elements = text.children.filter((child): child is TextDesc => typeof child !== "string");

  if (elements.length === 0) {
    return [text.children.filter((child): child is string => typeof child === "string").join("")];
  }

  return elements.map((child) => child.children.filter((inner): inner is string => typeof inner === "string").join(""));
}

/**
 * The children of a <text> holding those lines: plain characters for one line, a <tspan> per line for
 * more, each starting at x and moved down by the line height (X3). An empty line still takes its height.
 */
export function nodesFor(lines: string[], x: string, lineHeight: number): (TextDesc | string)[] {
  if (lines.length <= 1) {
    return lines.length === 0 || lines[0] === "" ? [] : [lines[0]];
  }

  return lines.map((line, index) => ({ tag: "tspan", attributes: { x, dy: index === 0 ? "0" : `${lineHeight}em` }, children: line === "" ? [] : [line] }));
}

/**
 * Would xml drop spaces of these lines: a space at an end, or two in a row (X2).
 */
export function needsPreserve(lines: string[]): boolean {
  return lines.some((line) => /^\s|\s$|\s\s/.test(line));
}

/**
 * Is there nothing to show: such text is removed instead of kept (X7).
 */
export function isBlank(lines: string[]): boolean {
  return lines.every((line) => line.trim() === "");
}

/**
 * The x a text needs under another alignment so that it stays where it is (X6).
 * width: the measured length of the text, in its own units.
 */
export function xForAnchor(x: number, from: Anchor, to: Anchor, width: number): number {
  const part: Record<Anchor, number> = { start: 0, middle: 0.5, end: 1 };

  return x + (part[to] - part[from]) * width;
}

// ---- controller -----------------------------------------------------------------------------------------

const SVG = "http://www.w3.org/2000/svg";

const XML = "http://www.w3.org/XML/1998/namespace";

export function describeText(element: Element): TextDesc {
  const attributes: Record<string, string> = {};

  for (const attribute of [...element.attributes]) {
    attributes[attribute.name] = attribute.value;
  }

  return {
    tag: element.localName,
    attributes,
    children: [...element.childNodes].filter((node) => node.nodeType === 1 || node.nodeType === 3).map((node) => (node.nodeType === 1 ? describeText(node as Element) : node.textContent || "")),
  };
}

/**
 * Puts lines into a <text>. Characters are always set as text, never as markup (X1).
 */
function writeLines(element: Element, lines: string[], lineHeight: number): void {
  const nodes = nodesFor(lines, element.getAttribute("x") || "0", lineHeight);

  element.replaceChildren(
    ...nodes.map((node) => {
      if (typeof node === "string") {
        return document.createTextNode(node);
      }

      const tspan = document.createElementNS(SVG, "tspan");

      for (const [name, value] of Object.entries(node.attributes)) {
        tspan.setAttribute(name, value);
      }

      tspan.textContent = node.children.join("");

      return tspan;
    }),
  );

  if (needsPreserve(lines)) {
    element.setAttributeNS(XML, "xml:space", "preserve");
  } else {
    element.removeAttributeNS(XML, "space");
  }
}

/**
 * Turns a complex text into a simple one: its characters as one line, at the place of its first letter.
 * What made it complex (letters placed one by one, text on a curve, styled pieces) is lost: one-way.
 * Returns "" when done, else why not.
 */
export function simplifyText(element: Element): string {
  if (element.localName !== "text") {
    return "it is not a text";
  }

  if (classifyText(describeText(element)) === "simple") {
    return "it is simple already";
  }

  const content = (element.textContent || "").replace(/\s+/g, " ").trim();

  for (const name of ["x", "y"]) {
    const first = (element.getAttribute(name) || "0").trim().split(/[\s,]+/)[0];

    element.setAttribute(name, number.test(first) ? first : "0");
  }

  for (const name of ["dx", "dy", "rotate", "textLength", "lengthAdjust"]) {
    element.removeAttribute(name);
  }

  element.replaceChildren(document.createTextNode(content));

  return "";
}

export type TextToolOptions = {
  // the element new texts are put into (the root or the entered group); its coordinates are used
  parent: () => SVGGraphicsElement | null;
  // makes the <text> element with the font and paint of a new text
  create: () => SVGTextElement;
  // the text under a point of the window, or null (the page knows what can be picked)
  pick: (client: { x: number; y: number }) => Element | null;
  // a session ended with a change: one step of history (X9)
  commit: () => void;
  enabled: () => boolean;
  lineHeight: number;
  precision: { stepsPerPx: number; max: number };
  // a complex text was clicked: said, not opened
  onRefuse?: (reason: string) => void;
  onChange?: () => void;
  // prefix of data-testid of the box. Default "text"
  testId?: string;
};

export type TextTool = {
  // the text being typed into, or null
  editing: () => Element | null;
  // opens a simple text for typing. Returns "" or why not
  edit: (element: Element) => string;
  // keeps what was typed
  finish: () => void;
  // drops what was typed in this session
  cancel: () => void;
  destroy: () => void;
};

export function mountTextTool(canvas: HTMLElement, options: TextToolOptions): TextTool {
  const testId = options.testId || "text";

  // the box to type in. It is the keyboard of the text: the real text on the canvas follows every change
  const box = document.createElement("textarea");

  box.className = "text-input";

  box.setAttribute("data-testid", `${testId}-input`);

  box.setAttribute("data-text-input", "");

  box.setAttribute("aria-label", "text of the selected element");

  box.setAttribute("spellcheck", "false");

  box.rows = 2;

  box.hidden = true;

  canvas.append(box);

  let session: { element: Element; before: Element | null; fresh: boolean } | null = null;

  function place(): void {
    if (session === null) {
      return;
    }

    // under the text as it is really drawn, whatever zoom and transforms it is under (X5)
    const drawn = session.element.getBoundingClientRect();

    const home = canvas.getBoundingClientRect();

    box.style.left = `${Math.max(0, drawn.left - home.left)}px`;

    box.style.top = `${drawn.bottom - home.top + 6}px`;
  }

  function open(element: Element, fresh: boolean): void {
    session = { element, before: fresh ? null : (element.cloneNode(true) as Element), fresh };

    box.value = linesOf(describeText(element)).join("\n");

    box.hidden = false;

    place();

    box.focus();

    box.select();

    if (options.onChange) {
      options.onChange();
    }
  }

  function close(keep: boolean): void {
    const ended = session;

    if (ended === null) {
      return;
    }

    session = null;

    box.hidden = true;

    const lines = box.value.split("\n");

    const before = ended.before;

    let changed: boolean;

    if (!keep) {
      // as it was: a new text was never there, an old one gets its old content back
      if (before === null) {
        ended.element.remove();
      } else {
        ended.element.replaceWith(before);
      }

      changed = false;
    } else if (isBlank(lines)) {
      // nothing to show is nothing to keep (X7)
      ended.element.remove();

      changed = before !== null;
    } else {
      changed = before === null || new XMLSerializer().serializeToString(before) !== new XMLSerializer().serializeToString(ended.element);
    }

    if (changed) {
      options.commit();
    }

    if (options.onChange) {
      options.onChange();
    }
  }

  let composing = false;

  function follow(): void {
    // characters of an input method arrive when they are finished (X8)
    if (session === null || composing) {
      return;
    }

    writeLines(session.element, box.value.split("\n"), options.lineHeight);

    place();

    if (options.onChange) {
      options.onChange();
    }
  }

  box.addEventListener("input", follow);

  box.addEventListener("compositionstart", () => {
    composing = true;
  });

  box.addEventListener("compositionend", () => {
    composing = false;

    follow();
  });

  // leaving the box keeps the text
  box.addEventListener("blur", () => close(true));

  // presses inside of the box are typing, not clicks on the canvas
  box.addEventListener("pointerdown", (event) => event.stopPropagation());

  function edit(element: Element): string {
    const reason = complexity(describeText(element));

    if (reason !== "") {
      if (options.onRefuse) {
        options.onRefuse(`this text is not edited here: ${reason}`);
      }

      return reason;
    }

    close(true);

    open(element, false);

    return "";
  }

  function onPress(event: PointerEvent): void {
    if (!options.enabled() || event.button !== 0 || event.target === box) {
      return;
    }

    // the press would take the focus from the box: decided here what it means
    event.preventDefault();

    const picked = options.pick({ x: event.clientX, y: event.clientY });

    if (session !== null && picked !== session.element) {
      close(true);

      // a click away from the text only ends the typing
      if (picked === null) {
        return;
      }
    }

    if (picked !== null) {
      if (session === null) {
        edit(picked);
      }

      return;
    }

    const parent = options.parent();

    const matrix = parent === null ? null : screenMatrix(parent);

    const at = matrix === null ? null : screenToLocalPoint(matrix, { x: event.clientX, y: event.clientY });

    if (parent === null || matrix === null || at === null) {
      return;
    }

    const decimals = precisionOf(matrix, options.precision);

    const element = options.create();

    // the click is where the baseline of the first letter starts
    element.setAttribute("x", formatNumber(at.x, decimals));

    element.setAttribute("y", formatNumber(at.y, decimals));

    parent.append(element);

    open(element, true);
  }

  canvas.addEventListener("pointerdown", onPress);

  return {
    editing: () => (session === null ? null : session.element),
    edit,
    finish: () => close(true),
    cancel: () => close(false),
    destroy: () => {
      close(true);

      canvas.removeEventListener("pointerdown", onPress);

      box.remove();
    },
  };
}

export type TextPanelOptions = {
  // the simple text which is selected, or null
  target: () => SVGTextElement | null;
  commit: () => void;
  fonts: string[];
  sizes: number[];
  // prefix of data-testid of the pieces
  testId: string;
};

function make(tag: string, attributes: Record<string, string> = {}, children: (Node | string)[] = []): HTMLElement {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  node.append(...children);

  return node;
}

/**
 * Font, size, weight, style and alignment of a text, written through the paint property resolver.
 */
export function mountTextPanel(host: HTMLElement, options: TextPanelOptions): { render: () => void } {
  const testId = options.testId;

  host.classList.add("text-panel");

  function set(name: string, value: string | null): void {
    const target = options.target();

    if (target === null) {
      return;
    }

    if (value === null) {
      resetProp(target, name);
    } else {
      writeProp(target, name, value);
    }

    options.commit();
  }

  function render(): void {
    const target = options.target();

    if (target === null) {
      host.replaceChildren();

      return;
    }

    const family = resolveProp(target, "font-family");

    const written = family.declared === null ? "" : family.declared;

    // a font of a pasted text which is not in the list stays offered
    const fonts = written === "" || options.fonts.includes(written) ? options.fonts : [written, ...options.fonts];

    const select = make("select", { id: `${testId}-family`, "data-testid": `${testId}-family` }) as HTMLSelectElement;

    select.append(make("option", { value: "" }, [""]), ...fonts.map((font) => make("option", { value: font }, [font])));

    select.value = written;

    select.addEventListener("change", () => set("font-family", select.value === "" ? null : select.value));

    const size = make("input", { type: "text", id: `${testId}-size`, placeholder: " ", "data-testid": `${testId}-size` }) as HTMLInputElement;

    size.value = resolveProp(target, "font-size").effective.replace(/px$/, "");

    size.addEventListener("change", () => {
      if (/^(\d+\.?\d*|\.\d+)$/.test(size.value.trim()) && Number(size.value) > 0) {
        set("font-size", size.value.trim());
      } else {
        render();
      }
    });

    const toggle = (name: string, on: string, label: string, key: string): HTMLElement => {
      const active = resolveProp(target, name).effective === (name === "font-weight" ? "700" : on);

      const button = make("button", { type: "button", class: "text-choice", "data-testid": `${testId}-${key}`, "aria-pressed": String(active) }, [label]);

      button.addEventListener("click", () => set(name, active ? null : on));

      return button;
    };

    const anchorNow = (resolveProp(target, "text-anchor").effective || "start") as Anchor;

    const anchors = (["start", "middle", "end"] as Anchor[]).map((anchor) => {
      const button = make("button", { type: "button", class: "text-choice", "data-testid": `${testId}-anchor-${anchor}`, "aria-pressed": String(anchor === anchorNow) }, [anchor]);

      button.addEventListener("click", () => {
        if (anchor === anchorNow) {
          return;
        }

        // the text stays where it is: x moves to the point the new alignment counts from (X6)
        const box = target.getBBox();

        const x = xForAnchor(Number(target.getAttribute("x") || 0), anchorNow, anchor, box.width);

        const matrix = screenMatrix(target);

        const text = formatNumber(x, matrix === null ? 3 : precisionOf(matrix, { stepsPerPx: 10, max: 3 }));

        target.setAttribute("x", text);

        for (const tspan of target.querySelectorAll("tspan")) {
          tspan.setAttribute("x", text);
        }

        set("text-anchor", anchor);
      });

      return button;
    });

    host.replaceChildren(
      make("div", { class: "input-wrapper" }, [select, make("label", { for: select.id }, ["font"])]),
      make("p", { class: "text-note", "data-testid": `${testId}-note` }, ["The font is not embedded: the text looks the same only where this font is installed."]),
      make("div", { class: "text-row" }, [
        make("div", { class: "input-wrapper text-size" }, [size, make("label", { for: size.id }, ["size"])]),
        make(
          "div",
          { class: "text-buttons" },
          options.sizes.map((value) => {
            const button = make("button", { type: "button", class: "text-choice", "data-testid": `${testId}-size-${value}`, "aria-pressed": String(Number(size.value) === value) }, [String(value)]);

            button.addEventListener("click", () => set("font-size", String(value)));

            return button;
          }),
        ),
      ]),
      make("div", { class: "text-buttons" }, [toggle("font-weight", "bold", "bold", "bold"), toggle("font-style", "italic", "italic", "italic"), ...anchors]),
    );
  }

  render();

  return { render };
}
