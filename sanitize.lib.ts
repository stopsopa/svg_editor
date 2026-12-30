/**
 * Security gate: every SVG goes through it before it touches the page.
 *
 * The document arrives in the url, so a link sent by somebody is an input controlled by an attacker, and SVG can carry
 * scripts, handlers of events, html and links to other servers. Rule: everything what is safe is kept, also elements
 * the editor has no tools for, removed is only what can run code or reach outside of the document.
 *
 *   text -> DOMParser (detached document, nothing runs, errors of XML are caught here)
 *        -> DOMPurify with the list below -> addresses in css -> clean tree, still detached
 *
 * Second line of defence is Content-Security-Policy, see pagehead.ts.
 * Browser only, tested by sanitize.e2e.ts with fixtures/attacks.
 */
import DOMPurify from "dompurify";
import { parseXmlError, type Problem } from "./problems.lib.ts";

export type Removed = { kind: "element" | "attribute" | "css"; name: string; from: string };

export type SanitizeResult = {
  /** detached, null when the text is not an svg */
  root: SVGSVGElement | null;
  removed: Removed[];
  error: Omit<Problem, "severity"> | null;
};

/** Safe here, but left out by DOMPurify: links are checked below, script targets of animations are cut by DOMPurify */
const EXTRA_TAGS = [
  "#comment",
  "a",
  "animate",
  "animatemotion",
  "animatetransform",
  "marker",
  "metadata",
  "mpath",
  "set",
  "switch",
  "symbol",
  "use",
];

/** Address staying inside of the document, or picture written directly in it */
const SAFE_LINK = /^\s*(#|data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,])/i;

const SAFE_ANCHOR = /^\s*(#|https?:|mailto:)/i;

const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;

const isLink = (name: string): boolean => /^(xlink:)?href$|^src$/i.test(name);

/** The editor should work also with fragments copied from html, where namespaces are not needed */
function withNamespaces(text: string): string {
  return text.replace(/<svg\b[^>]*>/i, (tag) => {
    const missing = [
      /\sxmlns\s*=/.test(tag) ? "" : ' xmlns="http://www.w3.org/2000/svg"',
      /xlink:/.test(text) && !/\sxmlns:xlink\s*=/.test(tag) ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : "",
    ].join("");

    return tag.replace(/^<svg/i, (start) => start + missing);
  });
}

function parse(text: string): { root: Element | null; error: SanitizeResult["error"] } {
  if (text.trim() === "") {
    return { root: null, error: { message: "the document is empty" } };
  }

  const parsed = new DOMParser().parseFromString(withNamespaces(text), "image/svg+xml");

  const broken = parsed.querySelector("parsererror");

  if (broken) {
    return { root: null, error: parseXmlError(broken.textContent || "") };
  }

  const root = parsed.documentElement;

  return root.localName === "svg" && root.namespaceURI === "http://www.w3.org/2000/svg"
    ? { root, error: null }
    : { root: null, error: { message: `the main element is <${root.nodeName}>, it should be <svg>` } };
}

/** Removes loading of anything from outside, the rest of the style stays as it was */
function cleanCss(css: string, report: (name: string) => void): string {
  return css
    .replace(/@import\b[^;]*;?/gi, (found) => {
      report(found.trim());

      return "";
    })
    .replace(CSS_URL, (found, _quote, address: string) => {
      if (SAFE_LINK.test(address)) {
        return found;
      }

      report(found);

      return "none";
    });
}

// own instance: hooks must not affect anybody else using DOMPurify on the page
const purify = DOMPurify(window);

purify.addHook("uponSanitizeAttribute", (node, data) => {
  // animation which would change a link or a handler of an event
  if (/^attributename$/i.test(data.attrName) && /^\s*(on|(xlink:)?href\s*$)/i.test(data.attrValue)) {
    data.keepAttr = false;
  }

  if (isLink(data.attrName)) {
    const allowed = node.nodeName.toLowerCase() === "a" ? SAFE_ANCHOR : SAFE_LINK;

    if (allowed.test(data.attrValue)) {
      data.forceKeepAttr = true;
    } else {
      data.keepAttr = false;
    }
  }
});

export function sanitizeSvg(text: string): SanitizeResult {
  const { root, error } = parse(text);

  if (root === null) {
    return { root: null, removed: [], error };
  }

  purify.sanitize(root, {
    IN_PLACE: true,
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: EXTRA_TAGS,
    ADD_ATTR: (name: string) => !/^on|:/i.test(name) || /^xml:(space|lang)$/i.test(name),
    // protects document.title and similar from elements with such ids. The artwork lives in a shadow root,
    // it can't shadow anything, and id="title" is a common name in icons
    SANITIZE_DOM: false,
  });

  const removed = purify.removed.map((entry): Removed => {
    const record = entry as { element?: Node; attribute?: Attr | null; from?: Node };

    return record.element
      ? { kind: "element", name: record.element.nodeName, from: "" }
      : { kind: "attribute", name: record.attribute?.name || "?", from: record.from?.nodeName || "" };
  });

  for (const element of [root, ...root.querySelectorAll("*")]) {
    const report = (name: string): void => void removed.push({ kind: "css", name, from: element.nodeName });

    if (element.localName === "style" && element.textContent) {
      const css = cleanCss(element.textContent, report);

      if (css !== element.textContent) {
        element.textContent = css;
      }
    }

    for (const attribute of [...element.attributes]) {
      if (/url\(/i.test(attribute.value)) {
        const css = cleanCss(attribute.value, report);

        if (css !== attribute.value) {
          attribute.value = css;
        }
      }
    }
  }

  // declarations of namespaces of programs are not interesting for the user, their attributes neither one by one
  return {
    root: root as unknown as SVGSVGElement,
    removed: removed.filter((r) => !/^xmlns:/.test(r.name)),
    error: null,
  };
}

/** What was removed as entries for problems.lib.ts, data of programs like Inkscape in one line */
export function describeRemoved(removed: Removed[]): Problem[] {
  const foreign = removed.filter((r) => r.name.includes(":") && !/^xlink:/.test(r.name) && r.kind !== "css");

  const rest = removed.filter((r) => !foreign.includes(r));

  const lines = rest.map(({ kind, name, from }): Problem => ({
    severity: "warning",
    message:
      kind === "element"
        ? `removed <${name}>`
        : kind === "attribute"
          ? `removed attribute ${name} of <${from}>`
          : `removed ${name.slice(0, 80)} in <${from}>, it loads from outside`,
  }));

  if (foreign.length > 0) {
    lines.push({
      severity: "info",
      message: `removed ${foreign.length} attributes or elements used only by the program which exported the file`,
    });
  }

  return lines;
}
