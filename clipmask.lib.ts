/**
 * Clip and mask: one object cutting others to its outline (clip), or fading them by its brightness (mask)
 * (PLAN.md section 4, "Path operations").
 *
 *   assign    of the selected objects the topmost becomes the clip (or mask) of the others: it is moved
 *             into a <clipPath> / <mask> in <defs>, and the others point to it
 *   release   the clip comes back as an ordinary object above what it clipped (one-way: the link between
 *             them is gone)
 *
 * What goes wrong (gallery of clipmask.html):
 *   M1  the clip jumps: its numbers are read in the coordinates of the object it clips, so a clipped
 *       object with a transform drags the clip along
 *   M2  a released clip lands somewhere else than where it was cutting
 *   M3  a clip used by several objects is released for one and disappears for all
 *   M4  an object which has a clip already gets another: the first is silently dropped
 *   M5  clip paths nobody uses stay in <defs>
 *   M6  the id of a new clip path is one which exists
 *
 * Changing the shape of a clip in place is not built: release, change, assign again.
 *
 * Two layers:
 *   pure core  - the transform a clip needs inside of its <clipPath> and when it comes back. Tested in node
 *   browser    - assign() and release() on elements. Tested by clipmask.e2e.ts
 *
 * Usage:
 *
 *   const reason = assign(selected, "clip", { root, freeId, decimals });   // "" when done
 *   const back = release(element, "clip", { root, decimals });             // elements which came back, or the reason
 */
import { invert, multiply, parseTransform } from "./geometry.lib.ts";
import { matrixToText } from "./transform.lib.ts";

export type Kind = "clip" | "mask";

const tags: Record<Kind, string> = { clip: "clipPath", mask: "mask" };

const attributes: Record<Kind, string> = { clip: "clip-path", mask: "mask" };

/**
 * The transform a clip shape needs inside of <clipPath> so that it cuts where it stands now.
 * The content of a <clipPath> is read in the coordinates of the object pointing to it, that is after
 * the transform of that object: so that transform is taken out of the clip first (M1).
 * Both are transform attributes of siblings. "" = none needed. Throws when the target cannot be undone
 * (a scale of 0).
 */
export function clipTransform(target: string, clip: string, decimals: number): string {
  const back = invert(parseTransform(target));

  if (back === null) {
    throw new Error("the transform of the clipped object cannot be undone");
  }

  return matrixToText(multiply(back, parseTransform(clip)), decimals);
}

/**
 * The transform a clip shape needs when it comes back next to the object it clipped: that object's
 * transform in front of the one it had inside of the <clipPath> (M2).
 */
export function releaseTransform(target: string, inside: string, decimals: number): string {
  return matrixToText(multiply(parseTransform(target), parseTransform(inside)), decimals);
}

/**
 * The id a clip-path / mask value points to, or null.
 */
export function referenceOf(value: string | null): string | null {
  const match = /^\s*url\(\s*["']?#([^"')\s]+)["']?\s*\)\s*$/.exec(value || "");

  return match === null ? null : match[1];
}

// ---- browser ---------------------------------------------------------------------------------------------

const SVG = "http://www.w3.org/2000/svg";

export type ClipOptions = {
  root: SVGSVGElement;
  // an id nobody has, made from the given one
  freeId: (id: string) => string;
  decimals: number;
};

/**
 * Makes the topmost of the given objects the clip (or mask) of the others. One other: it points to the
 * clip itself. Several: they are wrapped in a group which does. Returns "" when done, else why not.
 */
export function assign(elements: Element[], kind: Kind, options: ClipOptions): string {
  const name = kind === "clip" ? "clip" : "mask";

  if (elements.length < 2) {
    return `select the objects and, on top of them, the shape to ${name} them with`;
  }

  const parent = elements[0].parentElement;

  if (parent === null || elements.some((element) => element.parentElement !== parent)) {
    return "the selected objects are not in the same group";
  }

  // in the order of the file: the last is drawn on top
  const ordered = [...parent.children].filter((child) => elements.includes(child));

  const shape = ordered[ordered.length - 1];

  const targets = ordered.slice(0, -1);

  for (const target of targets) {
    // one clip per object: a second one would silently replace the first (M4)
    if ((target.getAttribute(attributes[kind]) || "").trim() !== "") {
      return `${target.getAttribute("id") || `<${target.localName}>`} has a ${name} already: release it first`;
    }
  }

  let holder: Element;

  if (targets.length === 1) {
    [holder] = targets;
  } else {
    holder = document.createElementNS(SVG, "g");

    targets[0].before(holder);

    holder.append(...targets);
  }

  let inside: string;

  try {
    inside = clipTransform(holder.getAttribute("transform") || "", shape.getAttribute("transform") || "", options.decimals);
  } catch (error) {
    return (error as Error).message;
  }

  const container = document.createElementNS(SVG, tags[kind]);

  container.setAttribute("id", options.freeId(name));

  if (inside === "") {
    shape.removeAttribute("transform");
  } else {
    shape.setAttribute("transform", inside);
  }

  container.append(shape);

  let defs = options.root.querySelector(":scope > defs");

  if (defs === null) {
    defs = document.createElementNS(SVG, "defs");

    options.root.prepend(defs);
  }

  defs.append(container);

  holder.setAttribute(attributes[kind], `url(#${container.getAttribute("id")})`);

  return "";
}

/**
 * How many elements point to that clip path / mask.
 */
function usersOf(root: SVGSVGElement, kind: Kind, id: string): number {
  return [...root.querySelectorAll(`[${attributes[kind]}]`)].filter((element) => referenceOf(element.getAttribute(attributes[kind])) === id).length;
}

/**
 * Takes the clip (or mask) off an object: its shapes come back as ordinary objects right above it, where
 * they were cutting. A clip which others still use stays for them and a copy comes back (M3); one which
 * nobody uses any more is removed (M5). Returns the objects which came back, or why nothing was done.
 */
export function release(element: Element, kind: Kind, options: { root: SVGSVGElement; decimals: number; freeId: (id: string) => string }): Element[] | string {
  const id = referenceOf(element.getAttribute(attributes[kind]));

  const container = id === null ? null : options.root.querySelector(`[id="${CSS.escape(id)}"]`);

  if (id === null || container === null || container.localName !== tags[kind]) {
    return `it has no ${kind === "clip" ? "clip" : "mask"} of this drawing`;
  }

  const shared = usersOf(options.root, kind, id) > 1;

  const back: Element[] = [];

  for (const child of [...container.children]) {
    // others still need it: they keep the original, this object gets a copy with ids of its own
    const shape = shared ? (child.cloneNode(true) as Element) : child;

    if (shared) {
      for (const node of [shape, ...shape.querySelectorAll("[id]")]) {
        if (node.hasAttribute("id")) {
          node.setAttribute("id", options.freeId(node.getAttribute("id") || ""));
        }
      }
    }

    const transform = releaseTransform(element.getAttribute("transform") || "", shape.getAttribute("transform") || "", options.decimals);

    if (transform === "") {
      shape.removeAttribute("transform");
    } else {
      shape.setAttribute("transform", transform);
    }

    back.push(shape);
  }

  element.after(...back);

  element.removeAttribute(attributes[kind]);

  if (!shared) {
    const defs = container.parentElement;

    container.remove();

    if (defs !== null && defs.localName === "defs" && defs.children.length === 0) {
      defs.remove();
    }
  }

  // a group which was made only to carry the clip is not needed any more
  if (element.localName === "g" && element.attributes.length === 0 && element.parentElement !== null) {
    element.replaceWith(...element.childNodes);
  }

  return back;
}
