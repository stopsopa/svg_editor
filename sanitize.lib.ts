/**
 * Security gate of the editor: every SVG entering the page goes through here before it touches the live DOM
 * (PLAN.md section 4.1).
 *
 * The threat: the SVG arrives in the url, so a shared link is input controlled by an attacker. SVG can carry
 * <script>, on* handlers, <foreignObject> with html, javascript: links, references to other files.
 * Rendered raw, it would run on the origin of whoever opens the link.
 *
 * The pipeline - the only way SVG gets to the canvas:
 *   1. text is parsed to a DETACHED xml document: nothing executes there, xml errors are caught here
 *   2. DOMPurify (cure53) cleans that tree in place, with its SVG profiles
 *   3. links (href / xlink:href) are allowed only as "#fragment" of the same document, or as an embedded
 *      data:image/... of an <image>. Animations which target a link or an event attribute are removed
 *   4. the caller imports the clean tree into the live document. Raw input is never assigned to innerHTML
 *
 * Allowlist (decided): everything safe is kept - also text, embedded images, <use> of the same document,
 * filters, animations, <style>, markers. Only what can run code or reach outside is removed.
 * Where the default SVG profile of DOMPurify drops something safe (use, animate, set) it is added here.
 * The list is pinned by sanitize.e2e.ts: one fixture per kind which has to survive, one per attack which must not.
 *
 * Browser only (DOMParser, DOMPurify need a DOM): tested by e2e. Only describeRemoved() is pure.
 *
 * Usage:
 *
 *   const result = sanitizeSvg(text);
 *   if (result.root === null) { ... show result.error, keep the last good drawing }
 *   else { host.replaceChildren(document.importNode(result.root, true)); ... report result.removed }
 */
import DOMPurify from "dompurify";

export type Removed = {
  // "comment": an xml comment. The cleaner drops every comment (their text can be used to smuggle markup
  // when a document is read again as html); it does not list them, so they are counted here
  kind: "element" | "attribute" | "comment";
  // name of the removed element, or of the removed attribute; for a comment its first words
  name: string;
  // for an attribute: the element it was on
  on?: string;
};

export type SanitizeResult = {
  // clean root in a detached document, null when the input is not a parsable svg
  root: SVGSVGElement | null;
  removed: Removed[];
  // xml parse error, or why the input is not an svg document
  error: string | null;
};

const SVG = "http://www.w3.org/2000/svg";

// safe elements the default SVG profile of DOMPurify leaves out
const ADD_TAGS = ["use", "animate", "set"];

// attributes of animations, not in the default list
const ADD_ATTR = [
  "attributeName",
  "attributeType",
  "begin",
  "dur",
  "end",
  "repeatCount",
  "repeatDur",
  "from",
  "to",
  "by",
  "values",
  "keyTimes",
  "keySplines",
  "keyPoints",
  "calcMode",
  "additive",
  "accumulate",
  "restart",
  "rotate",
  "href",
  "xlink:href",
];

const ANIMATIONS = "animate, set, animateTransform, animateMotion, animateColor";

/**
 * May this link stay? Only a fragment of the same document, or an embedded picture on <image>.
 */
function linkAllowed(element: Element, value: string): boolean {
  const link = value.trim();

  if (link.startsWith("#")) {
    return true;
  }

  return element.localName === "image" && /^data:image\/(png|jpeg|gif|webp|avif|svg\+xml)[;,]/i.test(link);
}

type Purifier = ReturnType<typeof DOMPurify>;

let purifier: Purifier | null = null;

let pending: Removed[] = [];

function getPurifier(): Purifier {
  if (purifier !== null) {
    return purifier;
  }

  // own instance: hooks registered here do not leak to any other user of DOMPurify
  const instance = DOMPurify(window);

  instance.addHook("uponSanitizeAttribute", (node, data) => {
    const name = data.attrName.toLowerCase();

    if ((name === "href" || name === "xlink:href") && !linkAllowed(node as Element, data.attrValue)) {
      data.keepAttr = false;

      pending.push({ kind: "attribute", name: data.attrName, on: (node as Element).localName });
    }
  });

  purifier = instance;

  return instance;
}

/**
 * Parses and cleans svg text. Never throws: problems are returned in "error".
 */
export function sanitizeSvg(text: string): SanitizeResult {
  if (text.trim() === "") {
    return { root: null, removed: [], error: "the document is empty" };
  }

  const parsed = new DOMParser().parseFromString(text, "image/svg+xml");

  const failure = parsed.querySelector("parsererror");

  if (failure !== null) {
    return { root: null, removed: [], error: (failure.textContent || "the text is not well formed xml").trim() };
  }

  const root = parsed.documentElement;

  if (root.localName !== "svg" || root.namespaceURI !== SVG) {
    return { root: null, removed: [], error: `the root element has to be <svg> in the svg namespace, found <${root.nodeName}>` };
  }

  const instance = getPurifier();

  pending = [];

  // comments of the drawing, to tell afterwards which of them are gone
  const commentsOf = (): Comment[] => {
    const walker = parsed.createTreeWalker(root, NodeFilter.SHOW_COMMENT);

    const found: Comment[] = [];

    while (walker.nextNode() !== null) {
      found.push(walker.currentNode as Comment);
    }

    return found;
  };

  const comments = commentsOf();

  const removed: Removed[] = [];

  // an animation may write into an attribute while it runs: one aimed at a link or at an event handler
  // is an attack. Removed first, as whole elements, before anything else looks at them
  for (const animation of root.querySelectorAll(ANIMATIONS)) {
    const target = (animation.getAttribute("attributeName") || "").trim().toLowerCase();

    if (target === "href" || target === "xlink:href" || target.startsWith("on")) {
      removed.push({ kind: "element", name: animation.nodeName });

      animation.remove();
    }
  }

  try {
    instance.sanitize(root, {
      IN_PLACE: true,
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS,
      ADD_ATTR,
      // off on purpose. This protection removes id / name values which are also names of properties of the
      // html document (id="blur", id="all", id="target"...), to stop markup from shadowing them. In a drawing
      // such ids are ordinary and other elements point at them (filter="url(#blur)"): removing them breaks
      // the picture. The editor hosts the artwork in a shadow root, where ids are not exposed on window
      // or document, and never looks things up by name.
      SANITIZE_DOM: false,
    });
  } catch (error) {
    return { root: null, removed: [], error: `the document cannot be cleaned: ${error instanceof Error ? error.message : String(error)}` };
  }

  for (const entry of instance.removed as { element?: Node; attribute?: Attr | null; from?: Node }[]) {
    if (entry.element !== undefined && entry.element.nodeType === 1) {
      removed.push({ kind: "element", name: (entry.element as Element).nodeName });
    } else if (entry.attribute !== undefined && entry.attribute !== null) {
      const on = entry.from === undefined ? undefined : (entry.from as Element).localName;

      // links refused by the hook are reported once, from "pending"
      if (!pending.some((item) => item.name === (entry.attribute as Attr).name && item.on === on)) {
        removed.push({ kind: "attribute", name: entry.attribute.name, on });
      }
    }
  }

  removed.push(...pending);

  const kept = commentsOf();

  for (const comment of comments) {
    if (!kept.includes(comment)) {
      removed.push({ kind: "comment", name: (comment.data || "").trim().replace(/\s+/g, " ").slice(0, 40) });
    }
  }

  return { root: root as unknown as SVGSVGElement, removed, error: null };
}

/**
 * Pure: turns the list of removed things into lines for the user (Problems tab).
 * Program specific attributes (inkscape:..., sodipodi:..., sketch:...) are summed up in one line.
 */
export function describeRemoved(removed: Removed[]): string[] {
  const lines: string[] = [];

  const counts = new Map<string, number>();

  let programSpecific = 0;

  const comments = removed.filter((item) => item.kind === "comment");

  for (const item of removed) {
    if (item.kind === "comment") {
      continue;
    }

    if (item.kind === "attribute" && /^(inkscape|sodipodi|sketch|serif|figma|xmlns:(inkscape|sodipodi|sketch|serif|figma|dc|cc|rdf))[:=]?/i.test(item.name)) {
      programSpecific += 1;

      continue;
    }

    const line = item.kind === "element" ? `removed <${item.name}>` : `removed attribute ${item.name}${item.on === undefined ? "" : ` on <${item.on}>`}`;

    counts.set(line, (counts.get(line) || 0) + 1);
  }

  for (const [line, count] of counts) {
    lines.push(count === 1 ? line : `${line} (${count}×)`);
  }

  // comments carry no drawing, but they may carry a licence: said, with the words of the first one
  if (comments.length > 0) {
    lines.push(`removed ${comments.length === 1 ? "a comment" : `${comments.length} comments`} ("${comments[0].name}"${comments.length === 1 ? "" : ", …"}): comments are not kept`);
  }

  if (programSpecific > 0) {
    lines.push(`removed ${programSpecific} program specific attribute${programSpecific === 1 ? "" : "s"} (Inkscape, Sketch, …)`);
  }

  return lines;
}
