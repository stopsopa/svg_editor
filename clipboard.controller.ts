/**
 * Copying through events of the browser (copy, cut, paste), not through keys: this way the system clipboard works
 * without asking for permission, also from the menu of the browser, and fields with text keep their own copying.
 *
 * On the clipboard there is a complete small SVG document, so it can be pasted to any other program. Everything pasted
 * goes through sanitize, like every other way into the document.
 */
import type { Problems } from "./problems.lib.ts";
import { describeRemoved, sanitizeSvg } from "./sanitize.lib.ts";
import { cloneWithNewIds, isGraphics, type Selection } from "./selection.lib.ts";
import { isDefinition } from "./tree.lib.ts";

export type ClipboardHost = {
  /** the canvas has focus */
  active: () => boolean;
  root: () => SVGSVGElement;
  selection: Selection;
  problems: Problems;
  changed: () => void;
  /** elements of a drawing from outside were added, the user could have meant the whole document */
  foreign?: (text: string) => void;
};

const NS = "http://www.w3.org/2000/svg";

/**
 * Attributes of <svg> which its content inherits, with values they have when nobody writes them. Many icons keep all
 * their look there: without them an icon drawn with lines would be pasted as black spots.
 */
const INHERITED: Record<string, string> = {
  fill: "#000",
  "fill-opacity": "1",
  "fill-rule": "nonzero",
  stroke: "none",
  "stroke-width": "1",
  "stroke-opacity": "1",
  "stroke-linecap": "butt",
  "stroke-linejoin": "miter",
  "stroke-miterlimit": "4",
  "stroke-dasharray": "none",
  "stroke-dashoffset": "0",
  "font-family": "serif",
  "font-size": "16",
  "font-weight": "normal",
  "text-anchor": "start",
};

const FRAGMENT = /^\s*<(path|g|rect|circle|ellipse|line|polyline|polygon|text|image|use|defs)[\s>/]/;

/** Elements without <svg> around them get one, so they can be read. null: the text is not a drawing */
export function asDocument(text: string): { text: string; whole: boolean } | null {
  if (/<svg[\s>]/i.test(text)) {
    return { text, whole: true };
  }

  return FRAGMENT.test(text)
    ? { text: `<svg xmlns="${NS}" xmlns:xlink="http://www.w3.org/1999/xlink">${text}</svg>`, whole: false }
    : null;
}

/** Group which gives elements the look they had in their document. null: it is the same here */
export function lookOf(pasted: Element, root: Element): SVGElement | null {
  const group = document.createElementNS(NS, "g");

  for (const [name, initial] of Object.entries(INHERITED)) {
    const value = pasted.getAttribute(name) ?? initial;

    if (value !== (root.getAttribute(name) ?? initial)) {
      group.setAttribute(name, value);
    }
  }

  return group.attributes.length > 0 ? group : null;
}

/** Definitions used by elements, also indirectly */
function definitionsOf(elements: Element[], root: Element): Element[] {
  const found = new Set<Element>();

  const visit = (element: Element): void => {
    for (const e of [element, ...element.querySelectorAll("*")]) {
      for (const { name, value } of e.attributes) {
        const id = value.match(/url\(\s*['"]?#([^'")]+)/)?.[1] || (/href$/.test(name) && value.match(/^#(.+)/)?.[1]);

        const target = id ? root.querySelector(`#${CSS.escape(id)}`) : null;

        if (target && !found.has(target) && !elements.some((copied) => copied.contains(target))) {
          found.add(target);

          visit(target);
        }
      }
    }
  };

  elements.forEach(visit);

  return [...found];
}

/** Selected elements as a document of its own, with the same frame */
export function toClipboardText(elements: Element[], root: SVGSVGElement): string {
  const svg = document.createElementNS(NS, "svg");

  for (const name of ["viewBox", "width", "height", ...Object.keys(INHERITED)]) {
    if (root.hasAttribute(name)) {
      svg.setAttribute(name, root.getAttribute(name) as string);
    }
  }

  const definitions = definitionsOf(elements, root);

  if (definitions.length > 0) {
    const defs = document.createElementNS(NS, "defs");

    defs.append(...definitions.map((e) => e.cloneNode(true)));

    svg.append(defs);
  }

  svg.append(...elements.map((e) => e.cloneNode(true)));

  return new XMLSerializer().serializeToString(svg);
}

/** Puts elements of a document into the current one. null: the text is not an svg */
export function insertFromText(source: string, host: ClipboardHost): Element[] | null {
  const drawing = asDocument(source);

  if (drawing === null) {
    return null;
  }

  const { root: pasted, removed } = sanitizeSvg(drawing.text);

  if (pasted === null) {
    return null;
  }

  host.problems.set("clipboard", describeRemoved(removed));

  const root = host.root();

  const taken = (id: string): boolean => root.querySelector(`#${CSS.escape(id)}`) !== null;

  const children = [...pasted.children];

  // a definition which is already here with the same content is the same definition
  const definitions = children
    .flatMap((e) => (e.localName === "defs" ? [...e.children] : isDefinition(e) ? [e] : []))
    .filter((e) => !(e.id && taken(e.id) && root.querySelector(`#${CSS.escape(e.id)}`)?.isEqualNode(e)));

  const graphics = children.filter((e) => !isDefinition(e));

  const copies = cloneWithNewIds([...definitions, ...graphics], taken).map((e) => document.adoptNode(e));

  const newDefinitions = copies.slice(0, definitions.length);

  const elements = copies.slice(definitions.length);

  const look = drawing.whole && elements.length > 0 ? lookOf(pasted, root) : null;

  look?.append(...elements);

  const newGraphics = look ? [look] : elements;

  if (newDefinitions.length > 0) {
    let defs = [...root.children].find((e) => e.localName === "defs");

    if (!defs) {
      defs = document.createElementNS(NS, "defs");

      root.prepend(defs);
    }

    defs.append(...newDefinitions);
  }

  host.selection.scope().append(...newGraphics);

  host.selection.set(newGraphics.filter(isGraphics));

  return newGraphics;
}

export function mountClipboard(host: ClipboardHost): () => void {
  const controller = new AbortController();

  const { signal } = controller;

  const { active, root, selection, changed } = host;

  /** what was copied here last, it is not a drawing from outside */
  let own = "";

  // the clipboard of Windows changes ends of lines
  const plain = (text: string): string => text.replaceAll("\r\n", "\n");

  function copy(event: ClipboardEvent): boolean {
    const elements = selection.elements();

    if (!active() || elements.length === 0) {
      return false;
    }

    event.preventDefault();

    own = plain(toClipboardText(elements, root()));

    event.clipboardData?.setData("text/plain", own);

    return true;
  }

  document.addEventListener("copy", copy, { signal });

  document.addEventListener(
    "cut",
    (event) => {
      if (copy(event)) {
        selection.elements().forEach((e) => e.remove());

        selection.clear();

        changed();
      }
    },
    { signal },
  );

  document.addEventListener(
    "paste",
    (event) => {
      const text = event.clipboardData?.getData("text/plain") || "";

      const drawing = asDocument(text);

      if (active() && drawing) {
        event.preventDefault();

        if (insertFromText(text, host)) {
          changed();

          if (drawing.whole && plain(text) !== own) {
            host.foreign?.(text);
          }
        }
      }
    },
    { signal },
  );

  return () => controller.abort();
}
