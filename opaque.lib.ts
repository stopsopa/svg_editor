/**
 * Opaque elements: everything the editor has no tool for (PLAN.md section 4.16).
 *
 * A pasted svg holds far more kinds of elements than an editor of icons can edit: images, <use>, text
 * with per-letter positions, markers, <switch>, animations... Refusing them, or flattening them into
 * something editable, would destroy the file. Instead every element falls into exactly one class:
 *   known       an element a tool can edit (the list of tools decides, so a new tool moves its
 *               elements here by registering them)
 *   opaque      everything else which is drawn: kept exactly as it is, a sealed box. It can be selected,
 *               moved, scaled, reordered, grouped and removed - all from the outside, through the
 *               transform attribute and its place in the tree. No tool ever writes inside of it
 *   definition  what is not drawn where it stands (<defs>, <style>, gradients...): no box, listed apart
 *
 * "Opaque" is the default: there is no list of unsupported things, so a kind of element nobody thought
 * of is handled like the others.
 *
 * What goes wrong (gallery of opaque.html):
 *   Q1  an element the editor does not know is lost on the way in
 *   Q2  a tool writes inside of an opaque element (a paint panel adding fill to an <image>)
 *   Q3  moving one changes its inner markup instead of its transform
 *   Q4  the transform it already had is destroyed by the move instead of combined with it
 *   Q5  an element with nothing to draw gets a box of no size which catches the marquee
 *   Q6  an animated element drifts away from its box
 *
 * Two layers:
 *   pure core  - classification and what each class allows. Tested in node (opaque.lib.test.ts)
 *   controller - freeze(): animations are paused on the canvas while editing (view only, the file is
 *                not touched, they play again in the downloaded svg). Tested by opaque.e2e.ts
 *
 * Usage:
 *
 *   classify("image")                      // "opaque"
 *   classify("text", [...baseTools, "text"])   // "known" once the text tool is registered
 *   allows("opaque", "paint")              // false
 *   freeze(doc.shadow());
 */

export type ElementClass = "known" | "opaque" | "definition";

// what a tool may want to do with an element
export type Action = "select" | "transform" | "remove" | "reorder" | "group" | "duplicate" | "paint" | "geometry" | "nodes" | "text";

// the kinds offered as chips in the Layers panel
export type Kind = "shapes" | "text" | "opaque" | "groups" | "definitions";

// elements the editor can edit from the start; a tool built later adds its tags to the list it passes
export const baseTools = ["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon"];

// never drawn where they stand: no box, nothing to drag
const definitions = ["defs", "style", "title", "desc", "metadata", "linearGradient", "radialGradient", "pattern", "clipPath", "mask", "marker", "symbol", "filter", "script", "stop"];

// they act on their parent and draw nothing themselves
const animations = ["animate", "animateTransform", "animateMotion", "set"];

const texts = ["text", "tspan", "textPath", "tref"];

export function classify(tag: string, tools: string[] = baseTools): ElementClass {
  if (definitions.includes(tag) || animations.includes(tag)) {
    return "definition";
  }

  return tools.includes(tag) ? "known" : "opaque";
}

/**
 * Which chip of the Layers panel an element belongs to.
 */
export function kindOf(tag: string, tools: string[] = baseTools): Kind {
  const group = classify(tag, tools);

  if (group === "definition") {
    return "definitions";
  }

  if (texts.includes(tag)) {
    return "text";
  }

  if (group === "opaque") {
    return "opaque";
  }

  return tag === "g" || tag === "svg" ? "groups" : "shapes";
}

// what is done from the outside: possible for anything which is drawn
const outside: Action[] = ["select", "transform", "remove", "reorder", "group", "duplicate"];

/**
 * May a tool do that with an element of that class. For a known element the answer is yes: its own
 * tool decides the details. An opaque one allows only what is done from the outside (Q2, Q3).
 * A definition has no box: it can be selected in the Layers panel and removed, nothing else.
 */
export function allows(group: ElementClass, action: Action): boolean {
  if (group === "known") {
    return true;
  }

  if (group === "opaque") {
    return outside.includes(action);
  }

  return action === "select" || action === "remove";
}

/**
 * What the Properties panel says about a selected opaque element.
 */
export function opaqueNote(tag: string): string {
  return `No editing tools for <${tag}>: move, scale, reorder or remove it here, change anything else in the source.`;
}

// ---- controller -----------------------------------------------------------------------------------------

let frozen: CSSStyleSheet | null = null;

/**
 * Pauses everything which moves on its own inside of the artwork: SMIL animations (animate, set...) and
 * CSS animations and transitions. Shapes then stay under their boxes and handles (Q6).
 * It is a state of the view: nothing is written into the document. Call again after the tree changed.
 */
export function freeze(shadow: ShadowRoot): void {
  for (const svg of shadow.querySelectorAll("svg")) {
    const timed = svg as SVGSVGElement;

    // back to the first moment, and held there
    timed.pauseAnimations();

    timed.setCurrentTime(0);
  }

  if (frozen === null) {
    frozen = new CSSStyleSheet();

    frozen.replaceSync("*, *::before, *::after { animation-play-state: paused !important; animation-delay: 0s !important; transition: none !important; }");
  }

  if (!shadow.adoptedStyleSheets.includes(frozen)) {
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, frozen];
  }
}
