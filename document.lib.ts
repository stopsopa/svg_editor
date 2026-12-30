/**
 * The live document: the tree on the canvas is the truth, text is its projection.
 *
 *   setText()   text -> sanitize -> morph into the live tree. Only what differs is touched, elements keep their
 *               identity, so selection and handles survive an edit of the source
 *   changed()   a tool has modified the tree, everybody gets the new text
 *
 * Every change carries its origin, listeners use it to not answer to themselves (source -> tree -> source...).
 * Browser only, tested by document.e2e.ts.
 */
import { Idiomorph } from "idiomorph";
import type { Problems } from "./problems.lib.ts";
import { describeRemoved, sanitizeSvg } from "./sanitize.lib.ts";

/** preview: in the middle of a drag, not a step of the history yet */
export type Origin = "canvas" | "text" | "history" | "url" | "import";

export type Change = { origin: Origin; text: string; preview: boolean };

export type LiveDocument = {
  root: () => SVGSVGElement;
  text: () => string;
  /** returns false when the text is not a valid svg: the tree stays as it was, the reason is in problems */
  setText: (text: string, origin: Origin) => boolean;
  changed: (origin?: Origin, preview?: boolean) => void;
  subscribe: (listener: (change: Change) => void) => () => void;
};

/**
 * Morphing makes trees equal, but not their text: attributes which come back are added at the end, and those with a
 * prefix are set without a namespace (xlink:href is then ignored by the browser). Undo has to give the same text,
 * so the result is compared with what was wanted and corrected where it differs.
 */
function align(live: Node, wanted: Node): void {
  if (live.nodeName !== wanted.nodeName || live.childNodes.length !== wanted.childNodes.length) {
    live.parentNode?.replaceChild(document.importNode(wanted, true), live);

    return;
  }

  if (live instanceof Element && wanted instanceof Element) {
    const [now, next] = [[...live.attributes], [...wanted.attributes]];

    const same =
      now.length === next.length &&
      now.every(
        (a, i) => a.name === next[i].name && a.value === next[i].value && a.namespaceURI === next[i].namespaceURI,
      );

    if (!same) {
      now.forEach((a) => live.removeAttributeNode(a));

      next.forEach((a) => live.setAttributeNS(a.namespaceURI, a.name, a.value));
    }
  } else if (live.nodeValue !== wanted.nodeValue) {
    live.nodeValue = wanted.nodeValue;
  }

  [...live.childNodes].forEach((child, i) => align(child, wanted.childNodes[i]));
}

/** The new tree is given to the morphing as nodes: a string would be parsed as html and not sanitised */
export function morphInto(live: SVGSVGElement, next: SVGSVGElement): void {
  // nodes of "next" are used during morphing
  const wanted = next.cloneNode(true);

  Idiomorph.morph(live, next, { morphStyle: "outerHTML" });

  align(live, wanted);
}

export function createDocument(host: Element | ShadowRoot, problems: Problems, initial: string): LiveDocument {
  const listeners = new Set<(change: Change) => void>();

  let root: SVGSVGElement;

  const text = (): string => new XMLSerializer().serializeToString(root);

  function setText(value: string, origin: Origin): boolean {
    const { root: clean, removed, error } = sanitizeSvg(value);

    problems.set("source", error ? [{ severity: "error", ...error }] : []);

    if (clean === null) {
      return false;
    }

    problems.set("sanitiser", describeRemoved(removed));

    if (root) {
      morphInto(root, clean);
    } else {
      root = document.importNode(clean, true);

      host.append(root);
    }

    changed(origin);

    return true;
  }

  function changed(origin: Origin = "canvas", preview = false): void {
    const change = { origin, text: text(), preview };

    listeners.forEach((listener) => listener(change));
  }

  if (!setText(initial, "import")) {
    throw new Error("the initial document is not a valid svg");
  }

  return {
    root: () => root,
    text,
    setText,
    changed,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}
