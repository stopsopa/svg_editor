/**
 * The single list of modules of the project.
 *
 * dashboard.html, the header of every case study page (previous / next) and tests are generated from it,
 * so there are no links written by hand which could die, and no page can exist without being listed.
 * Order of the list = order of building (PLAN.md, section 9).
 */
export type CaseStudy = {
  slug: string; // "coords" -> coords.html, coords.ts, coords.lib.ts, coords.e2e.ts
  title: string;
  group: "foundation" | "editing" | "path operations";
  phase: number; // P1...P10 from PLAN.md
  description: string;
  kind: "case study" | "lib-only";
  shownIn?: string; // for lib-only: slug of the case study which demonstrates it
  status: "todo" | "in progress" | "done";
  code?: string; // file with the logic, when it isn't [slug].lib.ts
  errors: { id: string; title: string }[]; // entries of the error gallery of the page
};

const study = (
  slug: string,
  title: string,
  group: CaseStudy["group"],
  phase: number,
  description: string,
  status: CaseStudy["status"] = "todo",
  errors: [string, string][] = [],
): CaseStudy => ({
  slug,
  title,
  group,
  phase,
  description,
  kind: "case study",
  status,
  errors: errors.map(([id, text]) => ({ id, title: text })),
});

const libOnly = (
  slug: string,
  title: string,
  phase: number,
  description: string,
  shownIn: string,
  status: CaseStudy["status"] = "todo",
): CaseStudy => ({
  slug,
  title,
  group: "foundation",
  phase,
  description,
  kind: "lib-only",
  shownIn,
  status,
  errors: [],
});

const list: CaseStudy[] = [
  libOnly("geometry", "Geometry", 2, "Points, curves, splitting, flattening, number precision.", "bezier", "done"),
  study(
    "coords",
    "Coordinates",
    "foundation",
    2,
    "Screen to element-local conversion through all transforms.",
    "done",
    [
      ["E1", "Handles in the wrong place"],
      ["E2", "Drag by the wrong distance"],
      ["E3", "Drag in the wrong direction"],
      ["E4", "Click never hits"],
      ["E5", "Wrong snap angle"],
      ["E6", "Zero scale writes NaN"],
      ["E7", "Float noise in the file"],
      ["E8", "Element which is not rendered"],
    ],
  ),
  study(
    "overlay",
    "Overlay",
    "foundation",
    2,
    "Layer over the artwork where handles and selection are drawn.",
    "done",
    [
      ["O1", "Editor graphics leak into the file"],
      ["O2", "Text edit wipes the handles"],
      ["O3", "Handles change size with zoom"],
      ["O4", "Handles get deformed"],
      ["O5", "Handles are covered"],
      ["O6", "Styles of the document repaint the editor"],
      ["O7", "Drag stops at the edge"],
      ["O8", "Too small to hit"],
      ["O9", "Drift: handles stay behind"],
    ],
  ),
  study(
    "pathdata",
    "Path data",
    "foundation",
    2,
    "Editing the d attribute while keeping commands as written.",
    "done",
    [
      ["R1", "The whole attribute is rewritten"],
      ["R2", "Arc becomes an approximation"],
      ["R3", "Following points jump"],
      ["R4", "Next curve changes silently"],
    ],
  ),
  study("bezier", "Bezier", "editing", 2, "Anchors, handles and node types of a path.", "done", [
    ["B1", "Smooth line gets a kink"],
    ["B2", "New point changes the shape"],
    ["B3", "Rounding flips the type of a node"],
    ["B4", "Click moves the point"],
  ]),
  study("sanitize", "Sanitize", "foundation", 3, "Security gate for every SVG entering the page.", "done", [
    ["S1", "Script"],
    ["S2", "Handler of an event"],
    ["S3", "Html inside of a picture"],
    ["S4", "Picture from another server"],
    ["S5", "Address in a style"],
    ["S6", "Animated link"],
  ]),
  study("document", "Document", "foundation", 3, "The live tree and its sync with the source text.", "done", [
    ["D1", "Edit of the source loses the selection"],
    ["D2", "Broken text wipes the drawing"],
    ["D3", "Cursor jumps while typing"],
  ]),
  study("viewport", "Viewport", "foundation", 3, "Document frame versus view: zoom, pan, grid.", "done", [
    ["V1", "Only viewBox"],
    ["V2", "Size in percents"],
    ["V3", "Physical units"],
    ["V4", "No frame declared"],
    ["V5", "viewBox not from zero"],
  ]),
  study("problems", "Problems", "foundation", 3, "Live list of errors and warnings of the document.", "done", [
    ["P1", "List which only grows"],
  ]),
  libOnly("history", "History", 4, "The only undo / redo, shared by canvas and source.", "document", "done"),
  libOnly("urlstate", "Url state", 4, "The document kept compressed in the url.", "document", "done"),
  study("shortcuts", "Shortcuts", "foundation", 4, "One registry handling the keys and drawing the help.", "done", [
    ["K1", "Typing runs tools"],
    ["K2", "Help tells about old keys"],
  ]),
  study("fileio", "Import / export", "editing", 4, "New, open, drop, download, copy SVG, copy url.", "done", [
    ["F1", "Broken file destroys the work"],
  ]),
  study("selection", "Selection", "editing", 5, "Click, marquee, groups, drawing order.", "done", [
    ["G1", "Ungrouping moves everything"],
    ["G2", "Grouping changes what is on top"],
  ]),
  study("tree", "Layers", "editing", 5, "Element tree with two-way selection sync.", "done", [
    ["T1", "Renaming an id breaks what uses it"],
    ["T2", "Renaming hits a longer id"],
  ]),
  study("pen", "Pen", "editing", 6, "Drawing a new path point by point.", "done", [
    ["N1", "Trembling hand makes tiny curves"],
    ["N2", "Closing bends the first curve"],
    ["N3", "Double click makes an empty segment"],
  ]),
  study("shapes", "Shapes", "editing", 6, "Rectangles, ellipses, lines, polygons.", "done", [
    ["H1", "Round corners are lost"],
    ["H2", "Color and place are lost"],
    ["H3", "Radius bigger than the shape"],
  ]),
  study("transform", "Transform", "editing", 6, "Move, scale, rotate, flip.", "done", [
    ["M1", "Old transform is lost"],
    ["M2", "Scaling throws the shape away"],
    ["M3", "Rounding bends the shape"],
    ["M4", "Line is squashed"],
  ]),
  study("opaque", "Opaque elements", "editing", 6, "Everything without a tool, handled as a sealed box.", "done", [
    ["Q1", "Tool writes inside"],
  ]),
  study("clipboard", "Clipboard", "editing", 6, "Copy, cut, paste, duplicate.", "done", [
    ["C1", "Copy uses the gradient of the original"],
    ["C2", "Gradient stays behind"],
    ["C3", "Pasted icon looks different"],
  ]),
  study(
    "styleprop",
    "Paint properties",
    "foundation",
    7,
    "Where a paint value comes from and where to write it.",
    "done",
    [
      ["S1", "Panel shows a wrong value"],
      ["S2", "Change does nothing"],
      ["S3", "Change hits other shapes"],
      ["S4", "currentColor is destroyed"],
      ["S5", "Palette misses colors"],
      ["S6", "Notation is rewritten"],
    ],
  ),
  study("color", "Color", "editing", 7, "Picker and palette of colors used in the document.", "done", [
    ["P1", "One color many times"],
  ]),
  study("style", "Stroke and fill", "editing", 7, "All plain paint properties of a shape.", "done", [
    ["W1", "Nonsense gets into the file"],
  ]),
  study("paint", "Gradients and patterns", "editing", 7, "Paint servers kept in defs.", "done", [
    ["D1", "One gradient, two shapes"],
    ["D2", "Unused gradients pile up"],
    ["D3", "Dots of a pattern are cut"],
  ]),
  study("text", "Text", "editing", 7, "Creating and editing text.", "done", [
    ["X1", "Characters become markup"],
    ["X2", "Spaces disappear"],
    ["X3", "Lines are glued"],
    ["X4", "Alignment moves the text"],
  ]),
  study("filter", "Filter effects", "editing", 7, "Shadow, glow and blur presets.", "done", [
    ["L1", "Shadow is cut"],
    ["L2", "Effect on a line hides it"],
    ["L3", "Changing one shadow changes two"],
    ["L4", "Somebody's filter is overwritten"],
  ]),
  study("pathops", "Path operations", "path operations", 8, "Split, join, reverse, flatten, simplify.", "done", [
    ["Z1", "Wrong ends are joined"],
    ["Z2", "Circle becomes a polygon"],
    ["Z3", "Splitting loses a side"],
  ]),
  study("intersect", "Intersections", "path operations", 8, "Points where two paths cross.", "done", [
    ["I1", "A crossing is missed"],
    ["I2", "New points bend the line"],
  ]),
  study("clipmask", "Clip and mask", "path operations", 8, "Clip paths and masks.", "done", [
    ["C1", "Window is in a wrong place"],
    ["C2", "Mask cuts too much"],
  ]),
  study("boolean", "Boolean", "path operations", 9, "Union, difference, intersection, exclusion.", "done", [
    ["B1", "Shapes from different groups"],
    ["B2", "Hole is filled"],
  ]),
  study("offset", "Offset", "path operations", 9, "Parallel path.", "done", [
    ["J1", "Offset is not scaling"],
    ["J2", "Sharp corners get round"],
  ]),
];

/** Tools whose rules are shared with others or live together with the mouse */
const CODE: Record<string, string> = {
  clipboard: "clipboard.controller.ts",
  color: "styleprop.lib.ts",
  offset: "boolean.lib.ts",
  style: "paint.panel.ts",
};

export const caseStudies = list.map((s): CaseStudy => (CODE[s.slug] ? { ...s, code: CODE[s.slug] } : s));
