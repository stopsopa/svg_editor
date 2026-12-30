/**
 * Fixtures of the sanitize case study: hostile documents (one per attack vector) and harmless documents
 * (one per kind of element which has to survive). Shared by the page (sanitize.ts, as presets to try)
 * and by sanitize.e2e.ts (which pins the allowlist with them).
 *
 * Every attack tries two things: to show a dialog and to set window.__pwned. The test asserts neither happened.
 * The payloads are inert text here; they only matter when a page renders them without cleaning.
 */

export type Attack = {
  id: string;
  label: string;
  svg: string;
  // pieces of text which must not appear in the cleaned document
  gone: string[];
  // what has to be reported as removed (at least)
  removed: { kind: "element" | "attribute"; name: string }[];
};

export type Harmless = {
  id: string;
  label: string;
  svg: string;
  // css selectors which must match in the cleaned, rendered document
  kept: string[];
  // pieces of text which have to stay in the cleaned document
  stays: string[];
};

const open = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 60">';

const shape = '<path d="M10 10 L90 10 L90 50 Z" fill="#1a73e8"/>';

const payload = "window.__pwned=true;alert(1)";

export const attacks: Attack[] = [
  {
    id: "script",
    label: "<script> element",
    svg: `${open}<script>${payload}</script>${shape}</svg>`,
    gone: ["<script", "__pwned"],
    removed: [{ kind: "element", name: "script" }],
  },
  {
    id: "onload",
    label: "onload on the root",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60" onload="${payload}">${shape}</svg>`,
    gone: ["onload", "__pwned"],
    removed: [{ kind: "attribute", name: "onload" }],
  },
  {
    id: "onclick",
    label: "onclick on a shape",
    svg: `${open}<path d="M10 10 L90 10 L90 50 Z" onclick="${payload}" onmouseover="${payload}"/></svg>`,
    gone: ["onclick", "onmouseover", "__pwned"],
    removed: [
      { kind: "attribute", name: "onclick" },
      { kind: "attribute", name: "onmouseover" },
    ],
  },
  {
    id: "javascript-href",
    label: "javascript: link",
    svg: `${open}<a href="javascript:${payload}">${shape}</a><a xlink:href="javascript:${payload}">${shape}</a></svg>`,
    gone: ["javascript:", "__pwned"],
    removed: [{ kind: "attribute", name: "href" }],
  },
  {
    id: "foreignobject",
    label: "<foreignObject> with html",
    svg: `${open}<foreignObject width="100" height="60"><body xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="${payload}"/><iframe src="javascript:${payload}"></iframe></body></foreignObject>${shape}</svg>`,
    gone: ["foreignObject", "iframe", "onerror", "__pwned"],
    removed: [{ kind: "element", name: "foreignObject" }],
  },
  {
    id: "external-use",
    label: "<use> of another file",
    svg: `${open}<use href="https://example.invalid/evil.svg#x"/><use xlink:href="//example.invalid/evil.svg#y"/>${shape}</svg>`,
    gone: ["example.invalid"],
    removed: [{ kind: "attribute", name: "href" }],
  },
  {
    id: "external-image",
    label: "<image> from a web address",
    svg: `${open}<image href="https://example.invalid/track.png" width="10" height="10"/>${shape}</svg>`,
    gone: ["example.invalid"],
    removed: [{ kind: "attribute", name: "href" }],
  },
  {
    id: "animate-href",
    label: "animation writing into a link",
    svg: `${open}<a href="#ok"><animate attributeName="href" values="javascript:${payload}" dur="1s"/><set attributeName="xlink:href" to="javascript:${payload}"/>${shape}</a></svg>`,
    gone: ["javascript:", "__pwned"],
    removed: [{ kind: "element", name: "animate" }],
  },
  {
    id: "animate-onclick",
    label: "animation writing into an event handler",
    svg: `${open}<path d="M10 10 L90 50"><set attributeName="onclick" to="${payload}"/></path></svg>`,
    gone: ["onclick", "__pwned"],
    removed: [{ kind: "element", name: "set" }],
  },
  {
    id: "data-html-image",
    label: "<image> with an html data url",
    svg: `${open}<image href="data:text/html,&lt;script&gt;${payload}&lt;/script&gt;" width="10" height="10"/>${shape}</svg>`,
    gone: ["data:text/html", "__pwned"],
    removed: [{ kind: "attribute", name: "href" }],
  },
  {
    id: "nested-svg-script",
    label: "script hidden in a nested svg and a handler in mixed case",
    svg: `${open}<g><svg><script xlink:href="data:text/javascript,${payload}"/></svg></g><path d="M0 0" OnClick="${payload}"/></svg>`,
    gone: ["<script", "__pwned", "OnClick"],
    removed: [{ kind: "element", name: "script" }],
  },
];

// 1x1 transparent png
const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export const harmless: Harmless[] = [
  {
    id: "pencil",
    label: "the pencil icon",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="640" height="640" viewBox="0 0 640 640"><path fill="currentColor" d="M535.6 85.7c-21.9-21.9-57.3-21.9-79.2 0L432 110.1l97.9 97.9l24.4-24.4c21.9-21.9 21.9-57.3 0-79.2zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L496 241.9L398.1 144zM160 128c-53 0-96 43-96 96v256c0 53 43 96 96 96h256c53 0 96-43 96-96v-96c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H160c-17.7 0-32-14.3-32-32V224c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32z"/></svg>',
    kept: ["svg[viewBox='0 0 640 640']", "path[fill='currentColor']"],
    stays: ["M535.6 85.7c-21.9-21.9", "currentColor"],
  },
  {
    id: "shapes",
    label: "every basic shape, group and transform",
    svg: `${open}<g transform="translate(5,5) scale(0.9)" id="all"><rect x="1" y="1" width="20" height="10" rx="2"/><circle cx="40" cy="10" r="5"/><ellipse cx="60" cy="10" rx="8" ry="4"/><line x1="1" y1="30" x2="20" y2="40" stroke="black" stroke-width="2" stroke-linecap="round" stroke-dasharray="4 2"/><polyline points="30,30 40,40 50,30" fill="none" stroke="black"/><polygon points="60,30 70,40 80,30" fill-rule="evenodd" opacity="0.5"/></g></svg>`,
    kept: ["g#all[transform]", "rect[rx]", "circle", "ellipse", "line[stroke-dasharray]", "polyline", "polygon[fill-rule]"],
    stays: ["translate(5,5) scale(0.9)", 'stroke-linecap="round"'],
  },
  {
    id: "text",
    label: "text, tspan and textPath",
    svg: `${open}<path id="curve" d="M10 40 Q50 10 90 40" fill="none"/><text x="4" y="20" font-family="Inter" font-size="6" text-anchor="start">NEW <tspan dy="8" x="4" font-weight="bold">line</tspan></text><text><textPath href="#curve">on a curve</textPath></text></svg>`,
    kept: ["text[font-family]", "tspan[dy]", "textPath"],
    stays: ["NEW", "on a curve", 'href="#curve"'],
  },
  {
    id: "paint-servers",
    label: "gradients, pattern, clip path, mask",
    svg: `${open}<defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f" stop-opacity="0.5"/></linearGradient><radialGradient id="rg"><stop offset="0" stop-color="white"/></radialGradient><pattern id="pt" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1"/></pattern><clipPath id="cp"><rect width="50" height="50"/></clipPath><mask id="mk"><rect width="100" height="60" fill="white"/></mask></defs><rect width="40" height="30" fill="url(#lg)" clip-path="url(#cp)" mask="url(#mk)"/><rect x="50" width="40" height="30" fill="url(#pt)" stroke="url(#rg)"/></svg>`,
    kept: ["linearGradient#lg stop[stop-color]", "radialGradient#rg", "pattern#pt", "clipPath#cp", "mask#mk", "rect[clip-path][mask]"],
    stays: ["url(#lg)", "url(#cp)", "url(#mk)", "url(#pt)"],
  },
  {
    id: "use-symbol",
    label: "<use> and <symbol> of the same document",
    svg: `${open}<defs><symbol id="dot" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></symbol></defs><use href="#dot" x="10" y="10" width="20" height="20"/><use xlink:href="#dot" x="40" y="10" width="20" height="20"/></svg>`,
    kept: ["symbol#dot circle", "use[x='10']", "use[x='40']"],
    stays: ['href="#dot"'],
  },
  {
    id: "image",
    label: "embedded <image>",
    svg: `${open}<image href="${pixel}" x="10" y="10" width="20" height="20"/></svg>`,
    kept: ["image[width='20']"],
    stays: ["data:image/png;base64"],
  },
  {
    id: "filter",
    label: "filters",
    svg: `${open}<defs><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="1" dy="1" stdDeviation="1" flood-color="#000" flood-opacity="0.4"/></filter><filter id="blur"><feGaussianBlur stdDeviation="2"/></filter></defs><rect width="30" height="20" filter="url(#shadow)"/><circle cx="60" cy="20" r="8" filter="url(#blur)"/></svg>`,
    kept: ["filter#shadow feDropShadow[stdDeviation]", "filter#blur feGaussianBlur", "rect[filter]"],
    stays: ["url(#shadow)", "url(#blur)"],
  },
  {
    id: "animation",
    label: "harmless animations",
    svg: `${open}<circle cx="20" cy="20" r="5"><animate attributeName="r" values="5;8;5" dur="2s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="rotate" from="0 20 20" to="360 20 20" dur="4s" repeatCount="indefinite"/><set attributeName="fill" to="red" begin="1s"/></circle><path d="M10 50 H90" fill="none"><animateMotion dur="3s" path="M0 0 L10 0"/></path></svg>`,
    kept: ["animate[attributeName='r']", "animateTransform[type='rotate']", "set[attributeName='fill']", "animateMotion"],
    stays: ['repeatCount="indefinite"'],
  },
  {
    id: "style-marker-meta",
    label: "<style>, marker, title, description, link inside the document",
    svg: `${open}<title>An icon</title><desc>Shows nothing much</desc><style>.warn { fill: red; }</style><defs><marker id="arrow" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6 Z"/></marker></defs><a href="#target"><path class="warn" id="target" d="M10 30 L80 30" stroke="black" marker-end="url(#arrow)"/></a></svg>`,
    kept: ["title", "desc", "style", "marker#arrow", "a[href='#target']", "path.warn[marker-end]"],
    stays: [".warn { fill: red; }", "An icon"],
  },
];
