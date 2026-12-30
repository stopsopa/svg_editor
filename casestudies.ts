/**
 * Registry of all modules of the svg editor - the single list from which are generated:
 *   - dashboard.html (cards of case studies)
 *   - shared header of every case study page (back to dashboard, previous / next) - see common.ts
 *   - tests guarding that no page is orphaned and no card is dead - see casestudies.test.ts
 *
 * Why: number of case study pages grows with every module. Hand written links would drift,
 * so nothing links to a case study by hand - everything loops over this list.
 *
 * Order of the list = build order from PLAN.md section 9 (vertical slices).
 *
 * To add a module: add an entry here. For kind "case study" with status other than "todo"
 * the files [slug].html, [slug].ts, [slug].lib.ts and [slug].e2e.ts have to exist (test checks it).
 */

export type CaseStudyGroup = "foundation" | "editing" | "path operations";

export type CaseStudyStatus = "todo" | "in progress" | "done";

export type CaseStudy = {
  // "coords" -> coords.html, coords.lib.ts, coords.e2e.ts
  slug: string;
  title: string;
  group: CaseStudyGroup;
  // P1...P10 from PLAN.md section 9
  phase: number;
  // one or two sentences: what problem it solves
  description: string;
  kind: "case study" | "lib-only";
  // for lib-only: slug of the case study which demonstrates it
  shownIn?: string;
  status: CaseStudyStatus;
  // entries of the error gallery of the page: element with that id exists on the page
  errors: { id: string; title: string }[];
};

export const caseStudies: CaseStudy[] = [
  {
    slug: "smoke",
    title: "Setup smoke test",
    group: "foundation",
    phase: 1,
    description:
      "Proves the whole toolchain end to end: ts importing ts, npm packages through importmap, LZString classic script, config loaded with fetch, CSP.",
    kind: "case study",
    status: "done",
    errors: [],
  },
  {
    slug: "geometry",
    title: "Geometry",
    group: "foundation",
    phase: 2,
    description: "Points, vectors, matrices, bezier maths, number precision. Pure calculation used by other modules.",
    kind: "lib-only",
    shownIn: "bezier",
    status: "done",
    errors: [],
  },
  {
    slug: "coords",
    title: "Coordinates",
    group: "foundation",
    phase: 2,
    description:
      "Conversion between screen pixels and local coordinates of an element through viewBox, zoom and all nested transforms.",
    kind: "case study",
    status: "done",
    errors: [
      { id: "E1", title: "handles in the wrong place" },
      { id: "E2", title: "drag by the wrong distance" },
      { id: "E3", title: "drag in the wrong direction" },
      { id: "E4", title: "hit test never matches" },
      { id: "E5", title: "wrong snap angle" },
      { id: "E6", title: "zero scale" },
      { id: "E7", title: "float noise" },
      { id: "E8", title: "element not rendered" },
    ],
  },
  {
    slug: "overlay",
    title: "Overlay",
    group: "foundation",
    phase: 2,
    description:
      "Separate layer over the artwork, in screen pixels, where all editor graphics live: handles, selection, border, guides.",
    kind: "case study",
    status: "done",
    errors: [
      { id: "O1", title: "editor graphics leak into the file" },
      { id: "O2", title: "text edit wipes the handles" },
      { id: "O3", title: "handles change size with zoom" },
      { id: "O4", title: "handles get deformed" },
      { id: "O5", title: "handles hidden" },
      { id: "O6", title: "user's styles repaint editor" },
      { id: "O7", title: "drag stops at the edge" },
      { id: "O8", title: "hit area too small" },
      { id: "O9", title: "drift" },
    ],
  },
  {
    slug: "pathdata",
    title: "Path data",
    group: "foundation",
    phase: 2,
    description:
      "Parses and writes the d attribute keeping every segment as written; an edit rewrites only the touched segments.",
    kind: "case study",
    status: "done",
    errors: [],
  },
  {
    slug: "bezier",
    title: "Bezier",
    group: "editing",
    phase: 2,
    description:
      "Editing anchors and handles of a path: move, add, remove, node types symmetric / smooth / corner.",
    kind: "case study",
    status: "done",
    errors: [],
  },
  {
    slug: "sanitize",
    title: "Sanitize",
    group: "foundation",
    phase: 3,
    description: "Security gate: every SVG entering the page is cleaned with DOMPurify before it touches the live DOM.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "document",
    title: "Document",
    group: "foundation",
    phase: 3,
    description:
      "Owns the live tree: text is sanitised and morphed into it, tree is serialised back to text, with echo guard.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "viewport",
    title: "Document frame and view",
    group: "foundation",
    phase: 3,
    description: "Where the drawing area is (part of the SVG) versus zoom, pan, grid and background (editor only).",
    kind: "case study",
    status: "todo",
    errors: [
      { id: "V1", title: "viewBox only" },
      { id: "V2", title: "width / height only" },
      { id: "V3", title: "both with different proportions" },
      { id: "V4", title: "percentages" },
      { id: "V5", title: "physical units" },
      { id: "V6", title: "nothing declared" },
      { id: "V7", title: "viewBox not starting at 0 0" },
      { id: "V8", title: "content outside the frame" },
    ],
  },
  {
    slug: "problems",
    title: "Problems",
    group: "foundation",
    phase: 3,
    description: "Live list of errors and warnings of the current document, with error icon in the tab label.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "history",
    title: "History",
    group: "foundation",
    phase: 4,
    description: "The only undo / redo of the document, shared by canvas and source editor.",
    kind: "lib-only",
    shownIn: "document",
    status: "todo",
    errors: [],
  },
  {
    slug: "urlstate",
    title: "URL state",
    group: "foundation",
    phase: 4,
    description: "Keeps the SVG in the url, compressed with lz-string, so the link is always a backup.",
    kind: "lib-only",
    shownIn: "document",
    status: "todo",
    errors: [],
  },
  {
    slug: "shortcuts",
    title: "Shortcuts",
    group: "foundation",
    phase: 4,
    description: "One registry of shortcuts: handles the keyboard and renders the Shortcuts tab from the same list.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "fileio",
    title: "Import / export",
    group: "editing",
    phase: 4,
    description: "New document, open file, drag and drop, download, copy SVG, copy URL - every way in through sanitize.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "selection",
    title: "Selection",
    group: "editing",
    phase: 5,
    description: "Click, shift click, marquee, selecting inside groups, group and ungroup, drawing order.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "tree",
    title: "Layers panel",
    group: "editing",
    phase: 5,
    description: "Element tree with two way selection sync, reorder by drag, rename id with reference update.",
    kind: "case study",
    status: "todo",
    errors: [
      { id: "T1", title: "covered shape cannot be clicked" },
      { id: "T2", title: "nesting is invisible" },
      { id: "T3", title: "elements without body cannot be selected" },
      { id: "T4", title: "drawing order changed blindly" },
      { id: "T5", title: "renaming id breaks references" },
    ],
  },
  {
    slug: "pen",
    title: "Pen tool",
    group: "editing",
    phase: 6,
    description: "Drawing a new path point by point: click = corner, drag = curve, close on the first anchor.",
    kind: "case study",
    status: "todo",
    errors: [
      { id: "N1", title: "tremor creates microscopic handles" },
      { id: "N2", title: "closing distorts the first anchor" },
      { id: "N3", title: "drawing inside transformed group" },
      { id: "N4", title: "half made path left behind" },
      { id: "N5", title: "zero length segment" },
    ],
  },
  {
    slug: "shapes",
    title: "Shapes",
    group: "editing",
    phase: 6,
    description: "Create and edit line, polyline, polygon, rect, circle, ellipse; convert to path.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "transform",
    title: "Transform",
    group: "editing",
    phase: 6,
    description: "Move, scale, rotate, flip with bounding box handles; apply transform into coordinates.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "opaque",
    title: "Opaque elements",
    group: "editing",
    phase: 6,
    description: "Everything the editor has no tool for: kept sealed, shown as a box, only moved, scaled or removed.",
    kind: "case study",
    status: "todo",
    errors: [
      { id: "Q1", title: "element lost on paste" },
      { id: "Q2", title: "a tool writes inside" },
      { id: "Q3", title: "move changes inner markup" },
      { id: "Q4", title: "existing transform destroyed" },
      { id: "Q5", title: "zero size box" },
      { id: "Q6", title: "animated element drifts" },
    ],
  },
  {
    slug: "clipboard",
    title: "Clipboard",
    group: "editing",
    phase: 6,
    description: "Copy, cut, paste and duplicate of selection as SVG fragment, also through system clipboard.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "styleprop",
    title: "Paint property resolver",
    group: "editing",
    phase: 7,
    description:
      "What value is in effect, where it comes from (attribute, inline style, style rule, inherited) and one write policy.",
    kind: "case study",
    status: "todo",
    errors: [
      { id: "S1", title: "panel shows the wrong value" },
      { id: "S2", title: "change has no effect" },
      { id: "S3", title: "change hits other shapes" },
      { id: "S4", title: "currentColor shown as a colour" },
      { id: "S5", title: "palette incomplete" },
      { id: "S6", title: "notation rewritten" },
    ],
  },
  {
    slug: "color",
    title: "Color",
    group: "editing",
    phase: 7,
    description: "Colour picker and palette of distinct colours used in the current SVG.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "style",
    title: "Stroke and fill",
    group: "editing",
    phase: 7,
    description: "All plain paint properties of a shape: stroke, width presets, caps, joins, dashes, fill, opacity.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "paint",
    title: "Gradients and patterns",
    group: "editing",
    phase: 7,
    description: "Paint servers in defs: linear gradient, radial gradient, pattern.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "text",
    title: "Text tool",
    group: "editing",
    phase: 7,
    description: "Create and edit text on canvas, lines as tspan, font, size, alignment; complex text kept untouched.",
    kind: "case study",
    status: "todo",
    errors: [
      { id: "X1", title: "special characters break XML" },
      { id: "X2", title: "spaces vanish" },
      { id: "X3", title: "no line breaks" },
      { id: "X4", title: "complex text flattened" },
      { id: "X5", title: "input box misplaced" },
      { id: "X6", title: "alignment makes text jump" },
      { id: "X7", title: "empty text left behind" },
      { id: "X8", title: "composition committed too early" },
      { id: "X9", title: "every keystroke is an undo step" },
    ],
  },
  {
    slug: "filter",
    title: "Filter effects",
    group: "editing",
    phase: 7,
    description: "Preset effects with sliders: drop shadow, glow, blur. Custom filters are left untouched.",
    kind: "case study",
    status: "todo",
    errors: [
      { id: "L1", title: "effect cut off" },
      { id: "L2", title: "effect vanishes on a straight line" },
      { id: "L3", title: "shared filter changes another shape" },
      { id: "L4", title: "unused filters pile up" },
      { id: "L5", title: "custom filter rewritten" },
      { id: "L6", title: "id collision" },
    ],
  },
  {
    slug: "pathops",
    title: "Path operations",
    group: "path operations",
    phase: 8,
    description: "Split, join, close, reverse, trim, extend, flatten curve, simplify path.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "intersect",
    title: "Intersections",
    group: "path operations",
    phase: 8,
    description: "Calculates intersections of paths.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "clipmask",
    title: "Clip path and mask",
    group: "path operations",
    phase: 8,
    description: "Assign, edit and release clipPath and mask.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "boolean",
    title: "Boolean operations",
    group: "path operations",
    phase: 9,
    description: "Union, difference, intersection, exclusion.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
  {
    slug: "offset",
    title: "Offset path",
    group: "path operations",
    phase: 9,
    description: "Creates a parallel displaced path.",
    kind: "case study",
    status: "todo",
    errors: [],
  },
];

export const groups: CaseStudyGroup[] = ["foundation", "editing", "path operations"];

export const statuses: CaseStudyStatus[] = ["todo", "in progress", "done"];

/**
 * Case studies having a page already (kind "case study" and work on it started), in build order.
 * Used for previous / next navigation.
 */
export function withPage(list: CaseStudy[] = caseStudies): CaseStudy[] {
  return list.filter((item) => item.kind === "case study" && item.status !== "todo");
}

export function findBySlug(slug: string, list: CaseStudy[] = caseStudies): CaseStudy | undefined {
  return list.find((item) => item.slug === slug);
}

/**
 * Neighbours of given case study among those which have a page.
 */
export function neighbours(
  slug: string,
  list: CaseStudy[] = caseStudies,
): { previous: CaseStudy | undefined; next: CaseStudy | undefined } {
  const pages = withPage(list);

  const index = pages.findIndex((item) => item.slug === slug);

  if (index === -1) {
    return { previous: undefined, next: undefined };
  }

  return { previous: pages[index - 1], next: pages[index + 1] };
}

export type DashboardFilter = { text: string; group: CaseStudyGroup | "all"; status: CaseStudyStatus | "all" };

/**
 * Pure filtering used by dashboard: text is searched in slug, title and description, case insensitive.
 */
export function filterCaseStudies(list: CaseStudy[], filter: DashboardFilter): CaseStudy[] {
  const needle = filter.text.trim().toLowerCase();

  return list.filter((item) => {
    if (filter.group !== "all" && item.group !== filter.group) {
      return false;
    }

    if (filter.status !== "all" && item.status !== filter.status) {
      return false;
    }

    if (needle === "") {
      return true;
    }

    const haystack = `${item.slug} ${item.title} ${item.description}`.toLowerCase();

    return haystack.includes(needle);
  });
}
