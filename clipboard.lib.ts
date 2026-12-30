/**
 * Clipboard: copy, cut, paste and duplicate of the selection (PLAN.md section 4, "Editing"; 6.3 rule 4).
 *
 * What travels is SVG text: a small complete svg document holding the selected elements, so it can be
 * pasted into another editor, into a text file, or back into this one. Copy / cut / paste are handled on
 * the browser's own clipboard events (no permission prompt, the Edit menu of the browser works too, and
 * text fields keep their own copy and paste).
 *
 * What goes wrong (gallery of clipboard.html):
 *   C1  a copied shape arrives without its gradient / clip path: what it points to was not copied
 *   C2  a pasted element brings an id which already exists: two elements share it, references go wrong
 *   C3  the copy lands exactly on top of the original and looks like nothing happened
 *   C4  what comes from the clipboard is untrusted like any other input and has to be cleaned
 *   C5  paste while typing in a field is taken by the canvas
 *   C6  a whole pasted document and a pasted fragment are confused: one replaces the drawing, the other
 *       is added to it
 *
 * Two layers:
 *   pure core  - text of a fragment, which definitions an element needs, new ids for clashing ones.
 *                Tested in node (clipboard.lib.test.ts)
 *   controller - mountClipboard(): the clipboard events, paste into the drawing, duplicate.
 *                Tested by clipboard.e2e.ts
 *
 * Usage:
 *
 *   const clipboard = mountClipboard({ selected, select, root, scope, clean, commit, enabled, offset });
 *   clipboard.duplicate();   clipboard.text();   clipboard.paste(text);
 */
import { screenMatrix, precisionOf } from "./coords.lib.ts";
import { translate } from "./geometry.lib.ts";
import { prependTransform } from "./transform.lib.ts";
import { rewriteAttribute, rewriteStyleSheet } from "./tree.lib.ts";

const SVG = "http://www.w3.org/2000/svg";

// marks a fragment made by this editor: pasted back, its content is added instead of replacing the drawing
export const FRAGMENT = "data-svg-editor-fragment";

/**
 * Ids an attribute value points to: url(#id) anywhere in it, or href / xlink:href equal to #id.
 */
export function referencesIn(name: string, value: string): string[] {
  const ids: string[] = [];

  if ((name === "href" || name === "xlink:href") && value.trim().startsWith("#")) {
    ids.push(value.trim().slice(1));
  }

  for (const match of value.matchAll(/url\(\s*["']?#([^"')\s]+)["']?\s*\)/g)) {
    ids.push(match[1]);
  }

  return ids;
}

/**
 * A free id made from a taken one: "star" -> "star-2" -> "star-3". The number at the end is counted on.
 */
export function freeId(id: string, taken: string[]): string {
  if (!taken.includes(id)) {
    return id;
  }

  const match = /^(.*?)-(\d+)$/.exec(id);

  const base = match === null ? id : match[1];

  let number = match === null ? 2 : Number(match[2]) + 1;

  while (taken.includes(`${base}-${number}`)) {
    number += 1;
  }

  return `${base}-${number}`;
}

/**
 * New names for the ids of incoming elements which are already used in the drawing (C2).
 * incoming: ids of what is pasted. taken: ids of the drawing. Returns only the ones which change.
 */
export function renames(incoming: string[], taken: string[]): Record<string, string> {
  const result: Record<string, string> = {};

  const used = [...taken];

  for (const id of incoming) {
    if (used.includes(id)) {
      result[id] = freeId(id, [...used, ...incoming]);

      used.push(result[id]);
    } else {
      used.push(id);
    }
  }

  return result;
}

/**
 * The text put on the clipboard: a complete svg document, so that it means something anywhere.
 * definitions: markup of what the elements point to (gradients, clip paths...), elements: their own markup.
 */
export function fragmentText(elements: string[], definitions: string[]): string {
  const defs = definitions.length === 0 ? "" : `<defs>${definitions.join("")}</defs>`;

  return `<svg xmlns="${SVG}" ${FRAGMENT}="1">${defs}${elements.join("")}</svg>`;
}

/**
 * What kind of text came from the clipboard:
 *   "fragment"  made by this editor, or a piece of svg without a root: added to the drawing
 *   "document"  a whole svg from somewhere else: it replaces the drawing (the import module does that)
 *   "other"     not svg: not ours to handle
 */
export function kindOfText(text: string): "fragment" | "document" | "other" {
  const trimmed = text.trim();

  if (!trimmed.startsWith("<")) {
    return "other";
  }

  if (/<svg[\s>]/i.test(trimmed)) {
    return new RegExp(`<svg[^>]*\\s${FRAGMENT}=`).test(trimmed) ? "fragment" : "document";
  }

  return /^<[a-zA-Z]/.test(trimmed) ? "fragment" : "other";
}

/**
 * A piece of svg without a root, made into a document the sanitiser can read.
 */
export function wrapLoose(text: string): string {
  return /<svg[\s>]/i.test(text) ? text : `<svg xmlns="${SVG}" xmlns:xlink="http://www.w3.org/1999/xlink">${text}</svg>`;
}

// ---- controller -----------------------------------------------------------------------------------------

export type ClipboardOptions = {
  selected: () => SVGGraphicsElement[];
  select: (elements: SVGGraphicsElement[]) => void;
  root: () => SVGSVGElement | null;
  // where pasted elements go (the root or the entered group)
  scope: () => SVGElement | null;
  // text from outside -> a cleaned tree, or null when it is not svg (the page passes the sanitiser)
  clean: (text: string) => SVGSVGElement | null;
  commit: () => void;
  // false while another tool owns the canvas
  enabled: () => boolean;
  // how far a copy is put from its original, in the units of the drawing (C3)
  offset: number;
  precision: { stepsPerPx: number; max: number };
  // something was refused, in plain words
  onRefuse?: (reason: string) => void;
};

export type Clipboard = {
  // the text a copy would put on the clipboard; "" with nothing selected
  text: () => string;
  // pastes text as elements. Returns how many were added
  paste: (text: string) => number;
  // copies of the selection next to their originals, selected. Returns how many
  duplicate: () => number;
  destroy: () => void;
};

const inField = (target: EventTarget | null): boolean => target instanceof Element && target.closest('ace-editor, input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null;

export function mountClipboard(options: ClipboardOptions): Clipboard {
  const serializer = new XMLSerializer();

  const markup = (element: Element): string => serializer.serializeToString(element).replace(` xmlns="${SVG}"`, "");

  /**
   * Everything the elements point to, and what that points to in turn (a gradient with href to another).
   */
  function definitionsFor(elements: Element[]): Element[] {
    const root = options.root();

    const found: Element[] = [];

    const queue = [...elements];

    while (queue.length > 0 && root !== null) {
      const element = queue.shift() as Element;

      for (const node of [element, ...element.querySelectorAll("*")]) {
        for (const attribute of [...node.attributes]) {
          for (const id of referencesIn(attribute.name, attribute.value)) {
            const target = root.querySelector(`[id="${CSS.escape(id)}"]`);

            // what is inside of the copied elements travels with them anyway
            const inside = target !== null && elements.some((copied) => copied.contains(target));

            if (target !== null && !inside && !found.includes(target)) {
              found.push(target);

              queue.push(target);
            }
          }
        }
      }
    }

    return found;
  }

  function text(): string {
    const selected = options.selected();

    if (selected.length === 0) {
      return "";
    }

    return fragmentText(selected.map(markup), definitionsFor(selected).map(markup));
  }

  /**
   * Gives ids which are already taken in the drawing a new name, in the nodes and in everything
   * of them pointing to those ids.
   */
  function makeIdsFree(nodes: Element[], taken: string[]): void {
    const all = nodes.flatMap((node) => [node, ...node.querySelectorAll("*")]);

    const incoming = all.map((node) => node.getAttribute("id") || "").filter((id) => id !== "");

    const changes = renames(incoming, taken);

    for (const node of all) {
      for (const attribute of [...node.attributes]) {
        let value = attribute.value;

        for (const [from, to] of Object.entries(changes)) {
          value = attribute.name === "id" ? (value === from ? to : value) : rewriteAttribute(attribute.name, value, from, to);
        }

        if (value !== attribute.value) {
          attribute.value = value;
        }
      }

      if (node.localName === "style" && node.textContent !== null) {
        let css = node.textContent;

        for (const [from, to] of Object.entries(changes)) {
          css = rewriteStyleSheet(css, from, to);
        }

        node.textContent = css;
      }
    }
  }

  /**
   * Moves an element by the offset of a copy, through its transform, in the units of its parent.
   */
  function shift(element: SVGGraphicsElement): void {
    const parent = element.parentElement as SVGGraphicsElement | null;

    const matrix = parent === null ? null : screenMatrix(parent);

    const decimals = matrix === null ? options.precision.max : precisionOf(matrix, options.precision);

    const value = prependTransform(element.getAttribute("transform") || "", translate(options.offset, options.offset), decimals);

    if (value === "") {
      element.removeAttribute("transform");
    } else {
      element.setAttribute("transform", value);
    }
  }

  function paste(pasted: string): number {
    const root = options.root();

    const scope = options.scope();

    if (root === null || scope === null || kindOfText(pasted) !== "fragment") {
      return 0;
    }

    // untrusted like any other input (C4)
    const clean = options.clean(wrapLoose(pasted));

    if (clean === null) {
      if (options.onRefuse) {
        options.onRefuse("what was pasted is not SVG");
      }

      return 0;
    }

    const taken = [root, ...root.querySelectorAll("[id]")].map((element) => element.getAttribute("id") || "").filter((id) => id !== "");

    const incoming = [...clean.children].map((child) => document.importNode(child, true));

    const definitions = incoming.filter((child) => child.localName === "defs").flatMap((defs) => [...defs.children]);

    const elements = incoming.filter((child) => child.localName !== "defs") as SVGGraphicsElement[];

    if (elements.length === 0) {
      return 0;
    }

    // a definition which is already in the drawing, character for character, is not brought twice
    const fresh = definitions.filter((definition) => {
      const id = definition.getAttribute("id") || "";

      const own = id === "" ? null : root.querySelector(`[id="${CSS.escape(id)}"]`);

      return own === null || markup(own) !== markup(definition);
    });

    const known = definitions.filter((definition) => !fresh.includes(definition)).map((definition) => definition.getAttribute("id") || "");

    // ids of reused definitions stay as they are: the pasted elements go on pointing to them
    makeIdsFree([...fresh, ...elements], taken.filter((id) => !known.includes(id)));

    if (fresh.length > 0) {
      let defs = root.querySelector(":scope > defs");

      if (defs === null) {
        defs = document.createElementNS(SVG, "defs");

        root.prepend(defs);
      }

      defs.append(...fresh);
    }

    scope.append(...elements);

    for (const element of elements) {
      shift(element);
    }

    options.select(elements);

    options.commit();

    return elements.length;
  }

  function duplicate(): number {
    const root = options.root();

    const selected = options.selected();

    if (root === null || selected.length === 0) {
      return 0;
    }

    const taken = [root, ...root.querySelectorAll("[id]")].map((element) => element.getAttribute("id") || "").filter((id) => id !== "");

    const copies = selected.map((element) => element.cloneNode(true) as SVGGraphicsElement);

    makeIdsFree(copies, taken);

    for (const [index, copy] of copies.entries()) {
      // right above its original
      selected[index].after(copy);

      shift(copy);
    }

    options.select(copies);

    options.commit();

    return copies.length;
  }

  function onCopy(event: ClipboardEvent): void {
    if (!options.enabled() || inField(event.target) || event.clipboardData === null) {
      return;
    }

    const fragment = text();

    if (fragment === "") {
      return;
    }

    event.clipboardData.setData("text/plain", fragment);

    event.preventDefault();
  }

  function onCut(event: ClipboardEvent): void {
    if (!options.enabled() || inField(event.target) || event.clipboardData === null) {
      return;
    }

    const fragment = text();

    if (fragment === "") {
      return;
    }

    event.clipboardData.setData("text/plain", fragment);

    event.preventDefault();

    for (const element of options.selected()) {
      element.remove();
    }

    options.select([]);

    options.commit();
  }

  function onPaste(event: ClipboardEvent): void {
    // a field keeps its own paste (C5)
    if (!options.enabled() || inField(event.target) || event.clipboardData === null) {
      return;
    }

    const pasted = event.clipboardData.getData("text/plain");

    // a whole document is for the import module (C6)
    if (kindOfText(pasted) === "fragment") {
      event.preventDefault();

      paste(pasted);
    }
  }

  document.addEventListener("copy", onCopy);

  document.addEventListener("cut", onCut);

  document.addEventListener("paste", onPaste);

  return {
    text,
    paste,
    duplicate,
    destroy: () => {
      document.removeEventListener("copy", onCopy);

      document.removeEventListener("cut", onCut);

      document.removeEventListener("paste", onPaste);
    },
  };
}
