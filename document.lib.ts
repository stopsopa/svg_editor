/**
 * The document of the editor: owns the LIVE TREE, which is the working truth (PLAN.md section 1, "Sync").
 * The svg text shown in the source editor is only a projection of that tree.
 *
 *                 text edit (rare)
 *   text ──▶ sanitize ──▶ clean detached tree ──morph──▶ LIVE TREE ◀── tools mutate it directly
 *     ▲                                                     │
 *     └──────────────── serialise (XMLSerializer) ──────────┘──▶ listeners (history, url, source editor)
 *
 * Two directions:
 *   canvas -> text : a tool changes attributes / nodes of the live tree, then calls commit(). The tree is
 *                    serialised and listeners get the new text (the source editor shows it as it is).
 *   text -> canvas : setText() cleans the text (sanitize.lib.ts) and MORPHS the clean tree into the live one
 *                    (idiomorph): only what differs is touched, unchanged elements keep their identity.
 *                    Selection, handles and anything holding a reference to an element survive a text edit.
 *                    Text which is not valid xml changes nothing: the last good tree stays.
 *
 * Echo guard: every change carries its origin. A listener showing the text does not write back what came
 * from "text", and setText() with origin "text" does not make the document overwrite the editor.
 *
 * The live tree is hosted in a shadow root (overlay.lib.ts createArtworkRoot), so style sheets of the drawing
 * stay inside. Nothing but the user's content is ever inserted into it: no ids, no markers, no editor graphics.
 *
 * Browser only lib (DOMParser, XMLSerializer, idiomorph): tested by document.e2e.ts.
 *
 * Usage:
 *
 *   const doc = createDocument(host);
 *   doc.subscribe((change) => { if (change.origin !== "text") sourceEditor.setValue(change.text); });
 *   doc.setText(textFromUrl, "url");
 *   ...
 *   path.setAttribute("d", newD);      // a tool edits the live tree
 *   doc.commit("canvas");              // everybody learns about it
 */
import { Idiomorph } from "idiomorph";

import { createArtworkRoot } from "./overlay.lib.ts";
import { sanitizeSvg } from "./sanitize.lib.ts";
import type { Removed } from "./sanitize.lib.ts";

export type Origin = "canvas" | "text" | "history" | "url" | "import";

export type DocumentChange = {
  // the serialised live tree after the change
  text: string;
  origin: Origin;
  // what the sanitiser removed from the text which caused this change (empty for canvas edits)
  removed: Removed[];
};

export type SetTextResult = { ok: boolean; error: string | null; removed: Removed[] };

export type SvgDocument = {
  // root of the live tree, null before the first valid text was set
  root: () => SVGSVGElement | null;
  // the shadow root hosting the live tree
  shadow: () => ShadowRoot;
  // serialised live tree, "" when there is none
  text: () => string;
  // cleans the text and morphs it into the live tree. Invalid text changes nothing and returns the error
  setText: (text: string, origin: Origin) => SetTextResult;
  // call after a tool mutated the live tree
  commit: (origin: Origin) => void;
  // returns function which removes the listener
  subscribe: (listener: (change: DocumentChange) => void) => () => void;
};

/**
 * Creates the document with its live tree inside host (the artwork box under the overlay).
 * mount: where in the shadow root the live tree is placed. By default directly in the shadow root;
 * the viewport gives its own svg here, so that zoom and pan never touch the user's element.
 */
/**
 * Names of attributes of every element of a tree, in document order.
 */
function attributeOrder(root: Element): string[][] {
  return [root, ...root.querySelectorAll("*")].map((element) => [...element.attributes].map((attribute) => attribute.name));
}

/**
 * A morph changes values in place and adds a missing attribute at the end, so an attribute which was
 * removed and comes back (undo) would land in another position than in the text. The picture is the same,
 * the text is not - and undo has to give back the identical text. Elements whose attributes are in another
 * order than wanted get them re-added in that order. Nothing is touched where the order already matches.
 */
function restoreAttributeOrder(root: Element, wanted: string[][]): void {
  const elements = [root, ...root.querySelectorAll("*")];

  // the morph did not give the same tree: leave it, the order of attributes is the smaller problem
  if (elements.length !== wanted.length) {
    return;
  }

  for (const [index, element] of elements.entries()) {
    const names = wanted[index];

    const current = [...element.attributes];

    const same = current.length === names.length && current.every((attribute, position) => attribute.name === names[position]);

    if (!same && current.length === names.length && names.every((name) => element.hasAttribute(name))) {
      const nodes = names.map((name) => element.getAttributeNode(name) as Attr);

      for (const node of nodes) {
        element.removeAttributeNode(node);
      }

      for (const node of nodes) {
        element.setAttributeNodeNS(node);
      }
    }
  }
}

export function createDocument(host: HTMLElement, mount?: (shadow: ShadowRoot) => ParentNode): SvgDocument {
  const shadow = createArtworkRoot(host);

  const parent: ParentNode = mount === undefined ? shadow : mount(shadow);

  const listeners = new Set<(change: DocumentChange) => void>();

  const serializer = new XMLSerializer();

  let live: SVGSVGElement | null = null;

  function text(): string {
    return live === null ? "" : serializer.serializeToString(live);
  }

  function notify(origin: Origin, removed: Removed[]): void {
    const change: DocumentChange = { text: text(), origin, removed };

    for (const listener of [...listeners]) {
      listener(change);
    }
  }

  return {
    root: () => live,
    shadow: () => shadow,
    text,
    setText: (source, origin) => {
      const result = sanitizeSvg(source);

      if (result.root === null) {
        return { ok: false, error: result.error, removed: [] };
      }

      // the clean tree is passed as a NODE: a string would be parsed as html (wrong namespace)
      // and would not have gone through the sanitiser
      const clean = document.importNode(result.root, true);

      let wanted: string[][] | null = null;

      if (live === null) {
        live = clean;

        parent.replaceChildren(live);
      } else {
        // read before morphing: the morph may move nodes out of the clean tree
        wanted = attributeOrder(clean);

        Idiomorph.morph(live, clean, { morphStyle: "outerHTML" });

        // the root is morphed in place, but be safe if a future version replaces it
        const current = parent.firstElementChild;

        if (current !== null && current !== live) {
          live = current as SVGSVGElement;
        }
      }

      if (live !== null && wanted !== null) {
        restoreAttributeOrder(live, wanted);
      }

      notify(origin, result.removed);

      return { ok: true, error: null, removed: result.removed };
    },
    commit: (origin) => notify(origin, []),
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}
